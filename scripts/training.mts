// Build a de-identified training set from users who switched on "Help train botmon" (lib/training/consent.ts).
//   npm run training                  write training-data/*.jsonl, replacing what was there
//   npm run training -- --ai-outputs  also write ai-outputs.jsonl. Check each provider's terms first: several don't
//                                     allow training a competing model on what their models wrote
//   npm run training -- --dry-run     count who and what would go in, write nothing
// The privacy page promises these files are deleted within 30 days. Run this right before a training run, so anyone
// who switched it off or deleted something since is out, and delete the folder when the run is done.
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { decrypt } from "@/lib/crypto";
import { chatMessages } from "@/lib/data";
import { db } from "@/lib/db";
import { untouched } from "@/lib/facts";
import type { Between } from "@/lib/between";
import { consented } from "@/lib/training/consent";
import { scrubber, type Names } from "@/lib/training/scrub";
import { alive } from "@/lib/trash";

const dry = process.argv.includes("--dry-run"), withAi = process.argv.includes("--ai-outputs");
const dir = resolve("training-data");
const counts: Record<string, number> = {};
function write(file: "chats" | "coach" | "signals" | "ai-outputs", row: object) {
  counts[file] = (counts[file] ?? 0) + 1;
  if (!dry) appendFileSync(resolve(dir, `${file}.jsonl`), `${JSON.stringify(row)}\n`, { mode: 0o600 });
}

type Scrub = ReturnType<typeof scrubber>;
type Thread = { messages: { role: string; parts: unknown; trace: unknown; createdAt: Date }[] };
/** What the user wrote goes in `coach`; the whole exchange, replies included, only with the AI outputs. */
function writeThread(id: string, about: string, thread: Thread, scrub: Scrub) {
  const start = thread.messages[0]?.createdAt.getTime() ?? 0;
  const turns = thread.messages.flatMap((m) => {
    const text = (m.parts as { type: string; text?: string }[]).filter((p) => p.type === "text" && p.text).map((p) => p.text).join("\n");
    const { provider = null, model = null } = (m.trace ?? {}) as { provider?: string; model?: string };
    return text ? [{ role: m.role, at: m.createdAt.getTime() - start, text: scrub.text(text), ...(m.role === "user" ? {} : { provider, model }) }] : [];
  });
  const mine = turns.filter((t) => t.role === "user");
  if (mine.length) write("coach", { id, about, messages: mine });
  if (withAi && turns.length > mine.length) write("ai-outputs", { id, type: "coach", about, messages: turns });
}

if (!dry) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o700 });
}

const threadParts = { orderBy: { createdAt: "asc" }, include: { messages: { orderBy: { createdAt: "asc" }, select: { role: true, parts: true, trace: true, createdAt: true } } } } as const;
const users = await db.user.findMany({ where: consented, select: { id: true, name: true, selfNames: true } });
for (const user of users) {
  // Every name we know in this user's life, trashed people too: they may be mentioned in what is kept.
  const [everyone, nodes] = await Promise.all([
    db.person.findMany({ where: { userId: user.id, deletedAt: undefined }, select: { id: true, name: true } }),
    db.memoryNode.findMany({ where: { kind: "person", person: { userId: user.id } }, select: { label: true, aliases: true } }),
  ]);
  const me = [user.name, ...user.selfNames];
  const others = [...everyone.map((p) => p.name), ...nodes.flatMap((n) => [n.label, ...n.aliases])];

  const people = await db.person.findMany({
    where: { userId: user.id, ...alive },
    select: {
      id: true, name: true, relation: true,
      chats: { where: alive, omit: { cipher: true } },
      goals: { where: alive, select: { signal: true, achievedAt: true } },
      facts: { select: { kind: true, text: true, source: true, feeling: true, valence: true, createdAt: true, updatedAt: true, deletedAt: true } },
      analyses: { where: alive, orderBy: { createdAt: "asc" }, select: { provider: true, model: true, mode: true, result: true } },
      threads: { where: alive, ...threadParts },
    },
  });
  for (const p of people) {
    const id = randomUUID(); // never stored: nothing leads from a row back to the account
    const names: Names = { me: [...me], them: [p.name], others };
    for (const c of p.chats) {
      names.me.push(c.myName);
      names.them.push(c.theirName);
      if (!c.betweenCipher) continue;
      const between = JSON.parse(decrypt(c.betweenCipher)) as Between | null;
      names.them.push(...(between?.iCall ?? []));
      names.me.push(...(between?.theyCall ?? []));
    }
    const scrub = scrubber(names);

    for (const c of p.chats) {
      const msgs = dry ? [] : await chatMessages(c.id);
      const start = msgs[0]?.ts ?? 0;
      write("chats", {
        id, source: c.source, relation: p.relation,
        messages: msgs.map((m) => ({ from: m.sender === c.myName ? "me" : m.sender === c.theirName ? "them" : "other", at: m.ts - start, text: scrub.text(m.text) })),
      });
    }
    for (const t of p.threads) writeThread(id, "person", t, scrub);

    const live = p.facts.filter((f) => !f.deletedAt);
    write("signals", {
      id, type: "person", relation: p.relation,
      goals: p.goals.map((g) => ({ signal: g.signal, reached: !!g.achievedAt })),
      memories: {
        added: live.filter((f) => f.source === "USER").map((f) => ({ kind: f.kind, text: scrub.text(f.text) })),
        kept: live.filter((f) => f.source !== "USER" && untouched(f)).length,
        edited: live.filter((f) => f.source !== "USER" && !untouched(f)).length,
        removed: p.facts.length - live.length, // a count only: what was deleted stays out
      },
    });
    if (withAi) {
      for (const a of p.analyses) if (a.result) write("ai-outputs", { id, type: "read", provider: a.provider, model: a.model, mode: a.mode, result: scrub.deep(a.result) });
      const made = live.filter((f) => f.source !== "USER");
      if (made.length) write("ai-outputs", { id, type: "memories", provider: null, memories: made.map((f) => ({ kind: f.kind, text: scrub.text(f.text), feeling: f.feeling, valence: f.valence })) });
    }
  }

  // The user's own profile and "Coach me", under an id of their own.
  const id = randomUUID(), scrub = scrubber({ me, them: [], others });
  const [traits, threads] = await Promise.all([
    db.selfTrait.findMany({ where: { userId: user.id, deletedAt: undefined }, select: { kind: true, text: true, source: true, edited: true, pinned: true, deletedAt: true } }),
    db.coachThread.findMany({ where: { userId: user.id, ...alive }, ...threadParts }),
  ]);
  for (const t of threads) writeThread(id, "self", t, scrub);
  const live = traits.filter((t) => !t.deletedAt);
  if (traits.length)
    write("signals", {
      id, type: "self",
      traits: live.map((t) => ({ kind: t.kind, pinned: t.pinned, edited: t.edited, ...(t.edited || t.source === "USER" ? { text: scrub.text(t.text) } : {}) })),
      hidden: traits.length - live.length,
    });
  const made = live.filter((t) => !t.edited && t.source !== "USER");
  if (withAi && made.length) write("ai-outputs", { id, type: "traits", provider: null, traits: made.map((t) => ({ kind: t.kind, text: scrub.text(t.text) })) });
}

console.log(`${dry ? "Would use" : "Used"} ${users.length} users who agreed:`, JSON.stringify(counts));
if (!dry) console.log(`Written to ${dir}. Delete it within 30 days (by ${new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)}).`);
await db.$disconnect();
