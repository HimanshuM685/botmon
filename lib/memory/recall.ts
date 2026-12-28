import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "../db";
import { embed } from "../graph/vectors";
import { embedMeaning, MEANING_DIMS, MEANING_MODEL, meaningOn } from "../ai/embed";
import { type ProviderId } from "../ai/models";
import { chatLine } from "../chat-lines";
import { alive } from "../trash";
import { searchVectors, spaceName, vectorsOn } from "../vector-store";
import { episodeLines, EMBED_DIMS, keySpace } from "./episodes";
import { askedWords, fuse, queryTerms, wordsOf } from "./split";

/**
 * Total recall, asked: everything remembered about something, however long ago or casually it was said. Three
 * searches at once, fused by rank (lib/memory/split.ts fuse):
 * - by meaning over every sitting of the chat (finds "wonton" for "what food does she like"), once they are embedded;
 * - by words over every sitting (blind keyword index), for exact names, places and things;
 * - the memories on the timeline, by meaning and by the words they mention, strongest (said most often) first.
 * Meaning comes from Qdrant (lib/vector-store.ts), words from Postgres: with Qdrant down, words still answer.
 */

type Key = { provider: ProviderId; apiKey: string };

const SITTINGS = 6;
const FACTS = 12;

/** Memories found by meaning alone: fewer, because the closest there is may still not be close. */
const FACTS_BY_MEANING = 8;
/** The coach is waiting: past this long the embedding server is skipped and words alone are searched. */
const QUERY_MS = 2_000;

async function byWords(chatId: string, query: string): Promise<string[]> {
  const words = queryTerms(query);
  if (!words.length) return [];
  // One point per asked word found (in any of its forms): sittings with more of them first, then newer.
  const hits = Prisma.join(words.map((alts) => Prisma.sql`("terms" && ${alts}::int[])::int`), " + ");
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "ChatEpisode" WHERE "chatId" = ${chatId} AND "terms" && ${words.flat()}::int[]
    ORDER BY (${hits}) DESC, "toTs" DESC LIMIT 20`;
  return rows.map((r) => r.id);
}

type Found = { sittings: string[]; facts: string[] };

/** Sittings and memories closest in meaning to the question: embedded once, both searched with it (lib/vector-store.ts). */
async function byMeaning(userId: string, personId: string, chatId: string | null, query: string, key: Key | null): Promise<Found> {
  const none = { sittings: [], facts: [] };
  if (!vectorsOn()) return none;
  const server = meaningOn() ? spaceName(MEANING_MODEL, MEANING_DIMS) : null, own = keySpace(key);
  // Rows are moved to the server's space bit by bit: until it holds as many as the key's, the key's is searched.
  const [n] = await db.$queryRaw<{ server: number; own: number }[]>`
    SELECT count(*) FILTER (WHERE s = ${server})::int AS "server", count(*) FILTER (WHERE s = ${own})::int AS "own" FROM (
      SELECT "vectorSpace" AS s FROM "ChatEpisode" WHERE "chatId" = ${chatId}
      UNION ALL SELECT "vectorSpace" FROM "PersonFact" WHERE "personId" = ${personId} AND "deletedAt" IS NULL) AS rows`;
  const useServer = n.server > 0 && n.server >= n.own;
  const space = useServer ? server : n.own > 0 ? own : null;
  if (!space) return none;
  const [v] = (useServer ? await embedMeaning([query], { query: true, signal: AbortSignal.timeout(QUERY_MS) }) : await embed(key!, [query], { dims: EMBED_DIMS })) ?? [];
  if (!v) return none;
  const [sittings, facts] = await Promise.all([
    chatId ? searchVectors({ userId, kind: "sitting", scope: chatId }, space, v, { limit: 20 }) : [],
    searchVectors({ userId, kind: "memory", scope: personId }, space, v, { limit: FACTS_BY_MEANING }),
  ]);
  return { sittings, facts };
}

type Fact = { id: string; text: string; kind: string; happenedAt: Date | null; saidAt: Date | null; mentions: number };

/** Timeline memories mentioning the asked words: most of them first, then strongest (said most often), then newest. */
async function memories(personId: string, query: string): Promise<Fact[]> {
  const words = askedWords(query).filter((w) => w.length >= 3).slice(0, 16);
  if (!words.length) return [];
  // Ranked by how many asked words a memory holds in the database itself, so on a big timeline a memory said once
  // that matches well isn't cut before the exact count below. Words are letters and digits only (wordsOf): no LIKE
  // wildcards to escape.
  const matched = Prisma.join(words.map((w) => Prisma.sql`("text" ILIKE ${`%${w.length >= 6 ? w.slice(0, 5) : w}%`})::int`), " + ");
  const found = await db.$queryRaw<Fact[]>`
    SELECT "id", "text", "kind"::text AS "kind", "happenedAt", "saidAt", "mentions" FROM "PersonFact"
    WHERE "personId" = ${personId} AND "deletedAt" IS NULL AND (${matched}) > 0
    ORDER BY (${matched}) DESC, "mentions" DESC, "lastSeenAt" DESC NULLS LAST
    LIMIT 200`;
  const hits = (text: string) => {
    const said = new Set(wordsOf(text).flatMap((w) => [w, w.slice(0, 5)]));
    return words.filter((w) => said.has(w.length >= 6 ? w.slice(0, 5) : w)).length;
  };
  // Stable sort: equal hits keep the database's order (strongest, newest).
  return found.map((f) => ({ f, n: hits(f.text) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, FACTS).map((x) => x.f);
}

/**
 * The recall as text for the model: memories, then the chat sittings behind the answer with their dates. `words`:
 * what the asker thinks may have been typed ("pet" -> cat, dog, billi), so a word search finds it without vectors.
 */
export async function recallMemory(userId: string, personId: string, query: string, key: Key | null, tz: number, words: string[] = []): Promise<string> {
  const asked = [query, ...words].join(" ");
  const chat = await db.chatUpload.findFirst({ where: { personId, ...alive }, orderBy: { createdAt: "desc" }, select: { id: true } });
  const [said, byWord, meaning] = await Promise.all([
    memories(personId, asked),
    chat ? byWords(chat.id, asked) : [],
    byMeaning(userId, personId, chat?.id ?? null, query, key).catch((e): Found => (console.error("recall: words only", (e as Error)?.message), { sittings: [], facts: [] })),
  ]);
  // Hits from the vector store are only ids: the rows come from here, within this person and chat and not in the trash,
  // so one deleted since is simply not found. Twice as many are looked up as shown, to make up for those.
  const top = fuse([meaning.sittings, byWord]).slice(0, SITTINGS * 2).map((x) => x.id);
  const extra = meaning.facts.filter((id) => !said.some((f) => f.id === id));
  const [rows, more] = await Promise.all([
    top.length && chat ? db.chatEpisode.findMany({ where: { id: { in: top }, chatId: chat.id }, select: { id: true, cipher: true } }) : [],
    extra.length ? db.personFact.findMany({ where: { id: { in: extra }, personId, ...alive }, select: { id: true, text: true, kind: true, happenedAt: true, saidAt: true, mentions: true } }) : [],
  ]);
  const byId = new Map<string, Fact>([...said, ...more].map((f) => [f.id, f]));
  const facts = fuse([said.map((f) => f.id), meaning.facts.filter((id) => byId.has(id))]).slice(0, FACTS).map((x) => byId.get(x.id)!);
  const wanted = new Set(askedWords(asked));
  const sittings = top.filter((id) => rows.some((r) => r.id === id)).slice(0, SITTINGS).flatMap((id) => {
    const r = rows.find((x) => x.id === id);
    if (!r) return [];
    const lines = episodeLines(r.cipher);
    // Long sittings: the lines around the words asked about, not all forty.
    const score = lines.map((m) => wordsOf(m.text).filter((w) => wanted.has(w)).length);
    const hit = score.some(Boolean) ? score.indexOf(Math.max(...score)) : -1;
    const from = hit < 0 ? 0 : Math.max(0, hit - 6);
    return [lines.slice(from, from + 14).map((m) => chatLine(m, tz)).join("\n")];
  });
  const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
  const out = [
    facts.length
      ? `Memories:\n${facts.map((f) => `- [${f.kind.toLowerCase()}${f.happenedAt ? ` ${day(f.happenedAt)}` : ""}] ${f.text}${f.saidAt ? ` (said ${day(f.saidAt)}` : " ("}${f.mentions > 1 ? `${f.saidAt ? ", " : ""}came up ${f.mentions} times` : ""})`.replace(" ()", "")).join("\n")}`
      : "",
    sittings.length ? `From the chat (${meaning.sittings.length ? "by meaning and words" : "by words"}):\n${sittings.join("\n--\n")}` : "",
  ].filter(Boolean);
  return out.length ? out.join("\n\n") : "Nothing in memory or the chat about that.";
}
