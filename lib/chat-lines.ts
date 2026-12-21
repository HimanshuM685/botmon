import type { Msg } from "@/lib/parsers/types";
import { toLocal } from "@/lib/stats";

/** Indexes of the messages containing any of the query's words, best first: more words matched, then newer. */
export function rankMessages(msgs: Msg[], query: string) {
  const words = [...new Set(query.toLowerCase().split(/\s+/).filter(Boolean))];
  const hits: { i: number; score: number }[] = [];
  msgs.forEach((m, i) => {
    const t = m.text.toLowerCase();
    const score = words.filter((w) => t.includes(w)).length;
    if (score) hits.push({ i, score });
  });
  return hits.sort((a, b) => b.score - a.score || b.i - a.i).map((h) => h.i);
}

export const chatLine = (m: Msg, tz: number) => `[${toLocal(m.ts, tz).toISOString().slice(0, 16).replace("T", " ")}] ${m.sender}: ${m.text}`;

export type Pair = { mine: string; theirs: string; at: number; gapMin: number };

/**
 * Real exchanges, as examples of how they actually answer: each of the user's turns that got a reply, with that
 * reply. The ones most like what the user just said come first in the choosing (words shared, then recency),
 * and are returned oldest first. With nothing alike, the most recent ones.
 */
export function exchangePairs(msgs: Msg[], myName: string, query: string, n = 15): Pair[] {
  const pairs: Pair[] = [];
  for (let i = 0; i < msgs.length; ) {
    if (msgs[i].sender !== myName) {
      i++;
      continue;
    }
    let j = i;
    while (j < msgs.length && msgs[j].sender === myName) j++;
    let k = j;
    while (k < msgs.length && msgs[k].sender !== myName && k - j < 3) k++;
    if (k > j) pairs.push({ mine: msgs.slice(Math.max(i, j - 3), j).map((m) => m.text).join("\n"), theirs: msgs.slice(j, k).map((m) => m.text).join("\n"), at: msgs[j].ts, gapMin: Math.round((msgs[j].ts - msgs[j - 1].ts) / 60_000) });
    i = Math.max(k, j);
  }
  const words = [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3))];
  const score = (p: Pair) => words.filter((w) => p.mine.toLowerCase().includes(w)).length;
  return pairs
    .map((p, i) => ({ p, i, s: score(p) }))
    .sort((a, b) => b.s - a.s || b.i - a.i)
    .slice(0, n)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.p);
}
