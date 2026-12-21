import { expect, it } from "vitest";
import { exchangePairs } from "./chat-lines";

const M = 60_000, H = 60 * M;
let t = Date.UTC(2026, 10, 1);
const say = (sender: string, text: string, gap = M) => ({ sender, text, ts: (t += gap) });
// She answers in a few lowercase words, without punctuation, often hours later.
const chat = [
  say("Me", "Good morning! How did the interview go?"), say("Riya", "fine", 5 * H),
  say("Me", "Do you want to get cheese pizza tonight?"), say("Riya", "u know i cant have cheese"), say("Riya", "u get it tho"),
  say("Me", "Are you upset with me?", 26 * H), say("Riya", "no", 9 * H),
  ...Array.from({ length: 36 }, (_, i) => (i % 2 ? say("Riya", `hmm ok ${i}`, 2 * H) : say("Me", `What about plan number ${i}?`))),
];

it("real exchanges: the ones most like what was just said, with her delays; oldest first", () => {
  const pairs = exchangePairs(chat, "Me", "should we get pizza with cheese", 3);
  expect(pairs).toHaveLength(3);
  expect(pairs[0]).toMatchObject({ mine: "Do you want to get cheese pizza tonight?", theirs: "u know i cant have cheese\nu get it tho" });
  expect(pairs.map((p) => p.at)).toEqual([...pairs.map((p) => p.at)].sort((a, b) => a - b));
  expect(exchangePairs(chat, "Me", "zzz qqq", 2).map((p) => p.theirs)).toEqual(["hmm ok 33", "hmm ok 35"]); // nothing alike: the latest
  expect(exchangePairs(chat, "Me", "interview", 1)[0].gapMin).toBe(300);
});
