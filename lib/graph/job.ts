import "server-only";
import { after } from "next/server";
import { db } from "../db";
import { chatMessages, currentChat, getActiveKey } from "../data";
import { encrypt } from "../crypto";
import { alive } from "../trash";
import { budgetFor } from "../ai/models";
import { cheapAsk, type Ask, type Key } from "../ai/cheap";
import { buildGraph, HUBS, UP } from "../graph";
import { linkMemories, loadGraphRows, mergeNodes, syncGraph } from "../graph-store";
import { acceptCategories, categoryAnswerSchema, categoryPrompt, needsCategory } from "./categories";
import { acceptTriples, backfillAnswerSchema, backfillPrompt, needsTriples } from "./backfill";
import { embedMissing, labelSpace, unindexedNodes } from "./vectors";
import { embedMemories, textSpace, unindexedMemories } from "../memory/episodes";
import { vectorsReady } from "../vector-store";
import { promoteMeEdges } from "../self/store";
import { consolidateSelf } from "../self/job";
import { acceptBetween, betweenAnswerSchema, betweenCandidates, betweenPrompt, needsPick } from "../between";
import { acceptEvidence, chunk, evidenceAnswerSchema, evidenceItem, evidencePrompt, renderItem } from "./evidence";

/**
 * Background graph work, run after a response with Next `after()`: categories for new things, typed edges for
 * old memories, and the chat line (with its tone and date) behind each edge. One run per person at a time, capped per hour, always on the user's own key with the provider's
 * cheapest model. Every step is incremental and safe to cut off: what is not reached now is picked up next run.
 */

type Person = { id: string; name: string };

/** A crashed run frees the lock after this long. */
export const GRAPH_LOCK_MS = 90_000;
/** Cost cap: background graph runs per person per hour (each is a few cheap-model calls). */
export const GRAPH_RUNS_PER_HOUR = 20;
/** A run stops starting new steps after this long: `after()` shares the route's maxDuration. */
const JOB_MS = 45_000;
/** Longest the memories are embedded for in one run; the rest is picked up next run. */
const EMBED_MS = 20_000;
/** Embedding stops this long after JOB_MS at the latest: its last write (up to 15 s) must still end within the lock. */
const EMBED_OVER_MS = 15_000;
const CATEGORY_BATCH = 25, BACKFILL_BATCH = 15, EVIDENCE_BATCH = 30, EVIDENCE_RETRY = 60;

/** Same shape as claimModelRun (lib/model-lock.ts), on the graph columns. */
export async function claimGraphRun(personId: string, now = new Date()): Promise<boolean> {
  const until = new Date(now.getTime() + GRAPH_LOCK_MS);
  const hourAgo = new Date(now.getTime() - 3600_000);
  const won = await db.$executeRaw`
    UPDATE "Person" SET
      "graphLockUntil" = ${until},
      "graphRuns" = CASE WHEN "graphRunsSince" > ${hourAgo} THEN "graphRuns" + 1 ELSE 1 END,
      "graphRunsSince" = CASE WHEN "graphRunsSince" > ${hourAgo} THEN "graphRunsSince" ELSE ${now} END
    WHERE id = ${personId}
      AND ("graphLockUntil" IS NULL OR "graphLockUntil" < ${now})
      AND NOT ("graphRunsSince" > ${hourAgo} AND "graphRuns" >= ${GRAPH_RUNS_PER_HOUR})`;
  return won > 0;
}

export const rssMb = () => Math.round(process.memoryUsage().rss / 1e6);

/** `until`: when the run stops starting steps. */
type Step = (person: Person, ask: Ask, key: Key, until: number) => Promise<void>;

/** New things with nothing above them get up to two narrow parents. Each node is asked about once. */
async function categorize(person: Person, ask: Ask) {
  const [{ nodes, edges }, pending] = await Promise.all([
    loadGraphRows(person.id),
    db.memoryNode.findMany({ where: { personId: person.id, kind: "thing", categorizedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } }),
  ]);
  const open = new Set(pending.map((n) => n.id));
  const todo = needsCategory(nodes, edges, new Set(nodes.filter((n) => !open.has(n.id)).map((n) => n.id))).slice(0, CATEGORY_BATCH);
  if (!todo.length) return;
  const known = buildGraph(nodes, edges, []).known();
  const { items } = await ask(categoryAnswerSchema, categoryPrompt(todo.map((n) => n.label), known));
  // Answers come back by label; the nodes were asked by label.
  const byLabel = items.map((a) => ({ ...a, name: todo.find((n) => n.label.toLowerCase() === a.name.trim().toLowerCase())?.key ?? a.name }));
  const plan = acceptCategories(byLabel, todo, nodes, edges);
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const merges = plan.merges.flatMap((m) => {
    const from = byKey.get(m.fromKey), to = byKey.get(m.toKey);
    return from && to ? [{ fromId: from.id, toId: to.id }] : [];
  });
  if (merges.length) await mergeNodes(person.id, merges); // sameAs: one node, the asked key kept as an alias
  if (plan.triples.length) await linkMemories(person, [{ factId: "", triples: plan.triples }]); // IS_A edges carry no memory
  const gone = new Set(merges.map((m) => m.fromId));
  const asked = todo.map((n) => n.id).filter((id) => !gone.has(id));
  if (asked.length) await db.memoryNode.updateMany({ where: { personId: person.id, id: { in: asked } }, data: { categorizedAt: new Date() } });
}

/** Older memories that only have MENTIONS edges gain typed ones. Walks forward from `graphFactsAt`. */
async function backfillTriples(person: Person, ask: Ask, key: Key) {
  const p = await db.person.findUnique({ where: { id: person.id }, select: { graphFactsAt: true } });
  const facts = await db.personFact.findMany({
    where: { personId: person.id, ...alive, ...(p?.graphFactsAt ? { createdAt: { gt: p.graphFactsAt } } : {}) },
    orderBy: { createdAt: "asc" },
    take: 200,
    select: { id: true, text: true, entities: true, createdAt: true, updatedAt: true },
  });
  if (!facts.length) return;
  const { nodes, edges } = await loadGraphRows(person.id);
  const open = needsTriples(facts, edges);
  // A batch ends on a createdAt boundary, so memories saved together are never split by the cursor.
  let n = Math.min(BACKFILL_BATCH, open.length);
  while (n > 0 && n < open.length && open[n].createdAt.getTime() === open[n - 1].createdAt.getTime()) n++;
  const todo = open.slice(0, n);
  const through = n < open.length ? todo[n - 1].createdAt : facts[facts.length - 1].createdAt;
  if (todo.length) {
    const { items } = await ask(backfillAnswerSchema, backfillPrompt(todo, person.name, buildGraph(nodes, edges, []).known()));
    const links = acceptTriples(items, todo);
    const { entities: linked } = await linkMemories(person, links, key);
    // The tag list cached on each memory follows the graph; updatedAt kept, since this is not an edit.
    const byId = new Map(todo.map((f) => [f.id, f]));
    const retag = links.filter((l) => (linked.get(l.factId) ?? l.tags).join("|") !== l.tags.join("|"));
    if (retag.length)
      await db.$transaction(retag.map((l) => db.personFact.update({ where: { id: l.factId }, data: { entities: linked.get(l.factId)!, updatedAt: byId.get(l.factId)!.updatedAt } })));
  }
  await db.person.update({ where: { id: person.id }, data: { graphFactsAt: through } });
}

/** The user's own edges (me LIKES x) join their profile, with any line just mined for them (lib/self). */
const promoteSelf: Step = async (person) => {
  const owner = await db.person.findUnique({ where: { id: person.id }, select: { userId: true } });
  if (owner) await promoteMeEdges(owner.userId, person);
};

/** Names and memories without a vector get one (nothing to do where neither the key nor a server can embed). */
const embedLabels: Step = async (person, _ask, key, until) => {
  // Names failing doesn't stop the memories: they may come from the embedding server, not the key.
  const failure: unknown = await embedMissing(person.id, key, AbortSignal.timeout(10_000)).then(() => null, (e) => e);
  await embedMemories(person.id, key, Math.min(Date.now() + EMBED_MS, until + EMBED_OVER_MS));
  if (failure) throw failure;
};

/**
 * Find the chat line behind each memory-backed edge, and how it was said. New edges are searched in the whole
 * chat, newest first; once none are left, edges still without a line are tried again in whatever the chat gained
 * since `graphThroughAt`. Prompts are cut to the provider's budget.
 */
async function mineEvidence(person: Person, ask: Ask, key: Key) {
  const [chat, p] = await Promise.all([db.chatUpload.findFirst({ ...currentChat(person.id), select: { id: true, lastAt: true, myName: true, theirName: true, tzOffset: true } }), db.person.findUnique({ where: { id: person.id }, select: { graphThroughAt: true } })]);
  if (!chat) return;
  const open = await db.memoryEdge.findMany({
    where: { personId: person.id, quoteCipher: null, fact: { ...alive } },
    orderBy: { createdAt: "desc" },
    select: { id: true, fromId: true, toId: true, rel: true, label: true, factId: true, minedAt: true, fact: { select: { text: true } } },
  });
  const typedFirst = <T extends { rel: string }>(list: T[]) => [...list.filter((e) => e.rel !== "MENTIONS"), ...list.filter((e) => e.rel === "MENTIONS")];
  const fresh = typedFirst(open.filter((e) => !e.minedAt));
  const grown = !p?.graphThroughAt || chat.lastAt > p.graphThroughAt;
  const todo = fresh.length ? fresh.slice(0, EVIDENCE_BATCH) : grown && p?.graphThroughAt ? typedFirst(open).slice(0, EVIDENCE_RETRY) : [];
  if (todo.length) {
    const [msgs, nodes] = await Promise.all([chatMessages(chat.id), db.memoryNode.findMany({ where: { personId: person.id }, select: { id: true, key: true, label: true, kind: true, aliases: true } })]);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const name = (id: string) => (byId.get(id)?.key === "them" ? chat.theirName : byId.get(id)?.key === "me" ? chat.myName : byId.get(id)?.label ?? "?");
    const after = fresh.length ? 0 : p!.graphThroughAt!.getTime();
    const items = todo.flatMap((e) => evidenceItem(e, `${name(e.fromId)} ${e.rel}${e.label ? ` (${e.label})` : ""} ${name(e.toId)}. Memory: "${e.fact!.text.slice(0, 200)}"`, byId, msgs, after) ?? []);
    const found = [];
    // ponytail: a claim's block is rendered twice (once to size it); cache it if the batches ever get big.
    for (const group of chunk(items, (it) => renderItem(it, 1, msgs, chat.tzOffset).length, Math.min(24_000, budgetFor(key) * 0.4))) {
      const { items: answer } = await ask(evidenceAnswerSchema, evidencePrompt(group.map((it, i) => renderItem(it, i + 1, msgs, chat.tzOffset)), { me: chat.myName, them: chat.theirName }));
      found.push(...acceptEvidence(answer, group, msgs, chat.myName));
    }
    const now = new Date();
    await db.$transaction([
      ...found.map((f) => db.memoryEdge.update({ where: { id: f.edgeId }, data: { quoteCipher: encrypt(f.text), quoteTs: BigInt(f.ts), quoteSender: f.sender, at: new Date(f.ts), tone: f.tone, polarity: f.polarity, confidence: f.confidence } })),
      db.memoryEdge.updateMany({ where: { personId: person.id, id: { in: todo.map((e) => e.id) } }, data: { minedAt: now } }),
    ]);
    // Dates and tones just landed: what has been overtaken may have changed.
    await syncGraph(person);
  }
  // Only once no new edge is waiting: everything has now seen the chat up to its last message.
  if (fresh.length <= EVIDENCE_BATCH && grown) await db.person.update({ where: { id: person.id }, data: { graphThroughAt: chat.lastAt } });
}

/** Once per chat (and again after it grows): which counted words are nicknames, in-jokes and real topics. */
async function findBetween(person: Person, ask: Ask) {
  const chat = await db.chatUpload.findFirst({ ...currentChat(person.id), select: { id: true, betweenCipher: true, msgCount: true, myName: true, theirName: true } });
  if (!chat || chat.betweenCipher) return;
  const found = betweenCandidates(await chatMessages(chat.id), chat.myName, chat.theirName);
  const kept = needsPick(found) ? acceptBetween(await ask(betweenAnswerSchema, betweenPrompt(found)), found) : found;
  // Not if messages were merged in meanwhile: the next run reads those too.
  await db.chatUpload.updateMany({ where: { id: chat.id, msgCount: chat.msgCount }, data: { betweenCipher: encrypt(JSON.stringify(kept)) } });
}

/** Anything to do? Asked before claiming, so idle runs don't use up the hourly cap. */
async function hasWork(personId: string, key: Key) {
  const p = await db.person.findUnique({ where: { id: personId }, select: { graphFactsAt: true, graphThroughAt: true } });
  // Vectors only count as work while they can be stored: an outage must not use up the hourly runs.
  const ready = await vectorsReady();
  const names = ready ? labelSpace(key.provider) : null, texts = ready ? textSpace(key) : null;
  const [nodes, facts, chat, unmined, unnamed, unsaid] = await Promise.all([
    // Same nodes needsCategory picks (lib/graph/categories.ts): ones already in a category tree aren't work, or every
    // scheduled run would start for nothing. Not marked done either: if they lose that link, they're asked then.
    db.memoryNode.count({ where: { personId, kind: "thing", categorizedAt: null, key: { notIn: [...HUBS] }, edgesOut: { none: { rel: { in: [...UP] } } }, edgesIn: { none: { rel: { in: [...UP] } } } } }),
    db.personFact.count({ where: { personId, ...alive, ...(p?.graphFactsAt ? { createdAt: { gt: p.graphFactsAt } } : {}) } }),
    db.chatUpload.findFirst({ ...currentChat(personId), select: { lastAt: true, betweenCipher: true } }), // not the chat itself: tens of MB
    db.memoryEdge.count({ where: { personId, quoteCipher: null, minedAt: null, fact: { ...alive } } }),
    names ? db.memoryNode.count({ where: unindexedNodes(personId, names) }) : 0,
    texts ? db.personFact.count({ where: unindexedMemories(personId, texts) }) : 0,
  ]);
  const evidence = !!chat && (unmined > 0 || !p?.graphThroughAt || chat.lastAt > p.graphThroughAt);
  return nodes + facts + unnamed + unsaid > 0 || evidence || (!!chat && !chat.betweenCipher);
}

export async function runGraphJob(person: Person, key: Key) {
  if (!(await hasWork(person.id, key)) || !(await claimGraphRun(person.id))) return;
  const startedAt = Date.now(), until = startedAt + JOB_MS;
  let calls = 0;
  const counted = cheapAsk(key);
  const ask: Ask = (schema, prompt) => (calls++, counted(schema, prompt));
  const failed: string[] = [];
  let notEmbedded = false;
  try {
    // Typed edges first, so the evidence step has them to work on in the same run.
    for (const step of [backfillTriples, categorize, mineEvidence, findBetween, promoteSelf, embedLabels] as Step[]) {
      // promoteSelf always runs: a few quick queries, and nothing would start a run for it alone.
      if (Date.now() > until && step !== promoteSelf) continue;
      // One step failing (a malformed answer, a rate limit) must not stop the others.
      await step(person, ask, key, until).catch((e) => ((notEmbedded ||= step === embedLabels), failed.push(step.name), console.error(`graph job: ${step.name} failed`, key.provider, (e as Error)?.message)));
    }
    console.info(`graph job: ${calls} cheap-model calls (embeddings not counted) in ${Math.round((Date.now() - startedAt) / 1000)}s${failed.length ? `, failed: ${failed.join(", ")}` : ""} (rss ${rssMb()}MB)`);
  } finally {
    // Only embedding was left and it failed (quota used up, server down): the run is given back, so new memories
    // later this hour still get their links.
    await db.person.update({ where: { id: person.id }, data: { graphLockUntil: null, ...(notEmbedded && !calls ? { graphRuns: { decrement: 1 } } : {}) } }).catch(() => undefined);
  }
}

/** Run the graph job once the response has been sent. Call from a route handler or server action. */
export function scheduleGraphJob(userId: string, person: Person) {
  after(async () => {
    const key = await getActiveKey(userId);
    if (key) await runGraphJob({ id: person.id, name: person.name }, key);
    // The user's own profile next: whatever this person's reads and graph added to it is merged and summarised.
    await consolidateSelf(userId).catch((e) => console.error("self consolidation failed", (e as Error)?.message));
  });
}
