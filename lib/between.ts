import { z } from "zod";
import type { Msg } from "./parsers/types";
import { exchangePairs } from "./chat-lines";
import { COMMON, NOT_TYPED } from "./voice";
import { toLocal } from "./stats";

/**
 * What two people have between them, the way a friend would remember it: what they call each other, phrases they
 * both use, what gets a long answer, how the other one reacted last time. Pure. Counting finds the candidates; one
 * cheap-model call (lib/graph/job.ts) says which are really nicknames and in-jokes, and can only pick from the list.
 */

const DAY = 86_400_000;
const EMOJI = /\p{Extended_Pictographic}/gu;
/** ponytail: the newest messages only, so counting word runs stays small in memory; raise it if old jokes get missed. */
const MAX_READ = 100_000;
const MIN_TIMES = 4, MIN_SPAN = 7 * DAY;

const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : 0);

type Seen = { n: number; mine: number; first: number; last: number };
const often = (s: Seen) => s.n >= MIN_TIMES && s.last - s.first > MIN_SPAN;
function count(map: Map<string, Seen>, key: string, mine: boolean, ts: number) {
  const s = map.get(key);
  if (!s) map.set(key, { n: 1, mine: Number(mine), first: ts, last: ts });
  else {
    s.n++;
    s.mine += Number(mine);
    s.last = ts;
  }
}

export type Candidates = {
  phrases: string[];
  /** Words said to the other person at the start or end of short messages: where nicknames are. */
  iCall: string[];
  theyCall: string[];
  topics: string[];
  emoji: string[];
};
export type Between = Candidates;

export function betweenCandidates(all: Msg[], me: string, them: string): Candidates {
  const msgs = all.slice(-MAX_READ).filter((m) => m.text.trim() && !NOT_TYPED.test(m.text.trim()));
  const said = msgs.map((m) => ({ mine: m.sender === me, ts: m.ts, words: wordsOf(m.text) }));

  // Runs of 2 words first; a longer run is only counted when the shorter one it starts with is already frequent.
  const phrases = new Map<string, Seen>();
  let frequent = new Set<string>();
  for (const size of [2, 3, 4]) {
    const runs = new Map<string, Seen>();
    for (const m of said) {
      const once = new Set<string>();
      for (let i = 0; i + size <= m.words.length; i++) {
        if (size > 2 && !frequent.has(m.words.slice(i, i + size - 1).join(" "))) continue;
        once.add(m.words.slice(i, i + size).join(" "));
      }
      for (const k of once) count(runs, k, m.mine, m.ts);
    }
    frequent = new Set([...runs].filter(([, s]) => s.n >= MIN_TIMES).map(([k]) => k));
    for (const [k, s] of runs) if (often(s) && s.mine && s.mine < s.n && !k.split(" ").every((w) => COMMON.has(w))) phrases.set(k, s);
  }
  // "kya kr" inside "kya kr rha" adds nothing when it is nearly always said as the longer one.
  const list = [...phrases].filter(([k, s]) => ![...phrases].some(([l, t]) => l !== k && ` ${l} `.includes(` ${k} `) && t.n >= s.n * 0.8));

  const names = new Set([...wordsOf(me), ...wordsOf(them)]);
  const calls = { mine: new Map<string, Seen>(), theirs: new Map<string, Seen>() };
  for (const m of said) {
    if (!m.words.length || m.words.length > 6) continue;
    for (const w of new Set([m.words[0], m.words[m.words.length - 1]])) if (w.length > 2 && !COMMON.has(w) && !names.has(w)) count(m.mine ? calls.mine : calls.theirs, w, m.mine, m.ts);
  }

  const byEmoji = new Map<string, Seen>();
  for (const m of msgs) for (const e of new Set(m.text.match(EMOJI) ?? [])) count(byEmoji, e, m.sender === me, m.ts);

  const pairs = exchangePairs(msgs, me, "", Infinity).map((p) => ({ about: new Set(wordsOf(p.mine)), long: wordsOf(p.theirs).length }));
  const usual = median(pairs.map((p) => p.long));
  const answers = new Map<string, number[]>();
  for (const p of pairs) for (const w of p.about) if (w.length > 3 && !COMMON.has(w)) answers.set(w, [...(answers.get(w) ?? []), p.long]);

  const top = (m: Iterable<[string, Seen]>, n: number) => [...m].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0])).slice(0, n).map(([k]) => k);
  return {
    phrases: top(list, 40),
    iCall: top([...calls.mine].filter(([, s]) => often(s)), 25),
    theyCall: top([...calls.theirs].filter(([, s]) => often(s)), 25),
    topics: [...answers].filter(([, a]) => a.length >= 3 && median(a) >= Math.max(8, usual * 2)).sort((a, b) => median(b[1]) - median(a[1]) || a[0].localeCompare(b[0])).slice(0, 20).map(([k]) => k),
    emoji: top([...byEmoji].filter(([, s]) => s.mine >= 3 && s.n - s.mine >= 3), 5),
  };
}

export const needsPick = (c: Candidates) => c.phrases.length + c.iCall.length + c.theyCall.length + c.topics.length > 0;

export const betweenAnswerSchema = z.object({
  phrases: z.array(z.string()).describe("In-jokes and catchphrases of theirs, copied from the phrase list. Usually few or none."),
  iCall: z.array(z.string()).describe("Nicknames or pet names from the first name list"),
  theyCall: z.array(z.string()).describe("Nicknames or pet names from the second name list"),
  topics: z.array(z.string()).describe("Real subjects (a person, hobby, show, place, plan) from the topic list"),
});

export function betweenPrompt(c: Candidates) {
  const list = (xs: string[]) => xs.join(", ") || "none";
  return `Two people text each other, in any language, often Hinglish. These are words and phrases counted in their chat. Pick only the ones that are special to them, copied exactly as given. Never add one that is not listed.
- phrases: an in-joke, a catchphrase, a private way of saying something. Not ordinary talk ("kya kr rha", "good night", "i know", "ho gya", "mujhe bhi"). When unsure, leave it out.
- iCall and theyCall: words used as a name for the other person ("bhondu", "motu", "cutie", "panda"). Not general address or filler ("yaar", "bro", "hmm", "acha", "haan"), not verbs, not names of other people.
- topics: a subject someone can talk about. Not verbs, filler or question words.

Phrases both use: ${list(c.phrases)}
Words the first person may call the second: ${list(c.iCall)}
Words the second may call the first: ${list(c.theyCall)}
Subjects that got long answers: ${list(c.topics)}`;
}

/** Only what was really counted gets through, whatever the model answered. */
export function acceptBetween(answer: z.infer<typeof betweenAnswerSchema>, c: Candidates): Between {
  const keep = (picked: string[], from: string[], max: number) => {
    const want = new Set(picked.map((x) => wordsOf(x).join(" ")));
    return from.filter((x) => want.has(x)).slice(0, max);
  };
  return { phrases: keep(answer.phrases, c.phrases, 8), iCall: keep(answer.iCall, c.iCall, 4), theyCall: keep(answer.theyCall, c.theyCall, 4), topics: keep(answer.topics, c.topics, 8), emoji: c.emoji };
}

/** The block both passes get. Empty when there is nothing special to know. */
export function betweenForPrompt(b: Between | null, name: string) {
  if (!b) return "";
  const lines = [
    b.iCall.length ? `The user calls ${name}: ${b.iCall.join(", ")}` : "",
    b.theyCall.length ? `${name} calls the user: ${b.theyCall.join(", ")}` : "",
    b.phrases.length ? `Things both of them say: ${b.phrases.map((p) => `"${p}"`).join(", ")}` : "",
    b.emoji.length ? `Emoji both use: ${b.emoji.join(" ")}` : "",
    b.topics.length ? `Gets a long answer from ${name}: ${b.topics.join(", ")}` : "",
  ].filter(Boolean);
  return lines.length ? `<between_you note="the private language of the user and ${name}, counted in their chat. Use one where it fits naturally, never several at once">\n${lines.join("\n")}\n</between_you>` : "";
}

/* ---------- How they reacted last time ---------- */

const SORRY = /\b(?:sorry|sry|sorryy+|maaf|maafi|my bad|galti)\b/i;
const PLAN = /\b(?:let'?s (?:meet|go|do|get)|wanna (?:meet|go|come|get)|want to (?:meet|go|get)|milte|milna|miloge|milogi|chalein|chalte|chalogi|chaloge|are you free|u free|free (?:tomorrow|tonight|this|on|kal|h|ho)|kal free)\b/i;
const DOUBLE_GAP = 2 * 3600_000;

const after = (ms: number) => (ms >= 1.5 * DAY ? `${Math.round(ms / DAY)} days` : ms >= 5_400_000 ? `${Math.round(ms / 3600_000)}h` : `${Math.max(1, Math.round(ms / 60_000))} min`);
const short = (s: string) => (s.length > 160 ? `${s.slice(0, 160)}…` : s).replace(/\s*\n\s*/g, " / ");

/**
 * What happened the last few times the user did one of these, with the real lines. What followed, not why: the
 * coach judges that. ponytail: apologies and plans are found by a few words in English and Hinglish.
 */
export function reactions(all: Msg[], me: string, name: string, tz: number, usualReplyMin: number | null, last = 3) {
  const msgs = all.slice(-MAX_READ);
  const at = (ts: number) => toLocal(ts, tz).toISOString().slice(0, 10);
  const doubled: string[] = [], quiet: string[] = [];
  for (let i = 1; i < msgs.length; i++) {
    const was = msgs[i - 1], now = msgs[i], gap = now.ts - was.ts;
    if (was.sender === me && now.sender === me && gap >= DOUBLE_GAP) {
      let j = i;
      while (j < msgs.length && msgs[j].sender === me) j++;
      const reply = msgs[j];
      doubled.push(`- [${at(now.ts)}] sent "${short(now.text)}" ${after(gap)} after their own unanswered "${short(was.text)}": ${reply ? `${name} answered ${after(reply.ts - msgs[j - 1].ts)} later: "${short(reply.text)}"` : `no answer from ${name} yet`}`);
      i = j - 1; // one entry per unanswered run
    } else if (was.sender !== me && gap >= DAY) quiet.push(`- [${at(was.ts)}] left "${short(was.text)}" for ${after(gap)}: ${now.sender === me ? "the user came back first" : `${name} wrote again`}: "${short(now.text)}"`);
  }
  const pairs = exchangePairs(msgs, me, "", Infinity);
  const answered = (re: RegExp) => pairs.filter((p) => re.test(p.mine)).map((p) => `- [${at(p.at)}] "${short(p.mine)}": ${name} answered ${after(p.gapMin * 60_000)} later: "${short(p.theirs)}"`);
  const blocks = ([["texted again before getting an answer", doubled], ["apologised", answered(SORRY)], ["went quiet for a day or more", quiet], ["suggested a plan", answered(PLAN)]] as [string, string[]][])
    .filter(([, xs]) => xs.length)
    .map(([what, xs]) => `The last ${Math.min(last, xs.length)} time${Math.min(last, xs.length) === 1 ? "" : "s"} the user ${what}:\n${xs.slice(-last).join("\n")}`);
  return blocks.length ? `<how_they_react note="what followed, with the real lines${usualReplyMin === null ? "" : `; ${name} usually answers in ${after(usualReplyMin * 60_000)}`}. A pattern only if it repeats">\n${blocks.join("\n")}\n</how_they_react>` : "";
}

/* ---------- What is coming up ---------- */

/** Dated memories within a week of today (dates like birthdays every year), and promises nobody has come back to. */
export function aroundNow(facts: { kind: string; text: string; happenedAt: Date | null }[], findings: { kind: string; text: string; retiredAt: Date | null }[], now: number, tz: number) {
  const today = Math.floor(toLocal(now, tz).getTime() / DAY);
  const near = facts.flatMap((f) => {
    if (!f.happenedAt) return [];
    const d = f.happenedAt, y = toLocal(now, tz).getUTCFullYear();
    // Dates are stored without a time. A yearly one is tried in the years around now, so New Year is no edge.
    const days = f.kind === "DATE" ? [y - 1, y, y + 1].map((yr) => Date.UTC(yr, d.getUTCMonth(), d.getUTCDate())) : [d.getTime()];
    const off = days.map((t) => Math.floor(t / DAY) - today).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    return Math.abs(off) <= 7 ? [{ off, text: f.text }] : [];
  });
  const when = (off: number) => (off === 0 ? "today" : off === 1 ? "tomorrow" : off === -1 ? "yesterday" : off > 0 ? `in ${off} days` : `${-off} days ago`);
  const lines = [
    ...near.sort((a, b) => a.off - b.off).slice(0, 8).map((x) => `- ${when(x.off)}: ${x.text}`),
    ...findings.filter((f) => f.kind === "open_promise" && !f.retiredAt).slice(0, 3).map((f) => `- ${f.text}`),
  ];
  return lines.length ? `<around_now note="worth bringing up if it fits what the user is asking">\n${lines.join("\n")}\n</around_now>` : "";
}

