import { expect, it } from "vitest";
import { acceptBetween, aroundNow, betweenCandidates, betweenForPrompt, needsPick, reactions } from "./between";
import { chatOf, loadScenarios } from "../tests/scenarios";

const H = 3600_000, D = 24 * H, start = Date.UTC(2026, 9, 1, 10);
const m = (sender: string, text: string, ts: number) => ({ sender, text, ts });

// Two weeks: "chai pe charcha" is said by both, "kya kr rha" only by her, "bhondu" is what she calls him.
const chat = Array.from({ length: 14 }, (_, i) => [
  m("Riya", "oye bhondu", start + i * D),
  m("Riya", "kya kr rha", start + i * D + 1),
  m("Me", i % 2 ? "chai pe charcha?" : "tell me about badminton", start + i * D + H),
  m("Riya", i % 2 ? "chai pe charcha 😂" : "omg so today we played doubles and i won both games and then coach said i can join the team next month", start + i * D + 2 * H),
  m("Me", "haha 😂", start + i * D + 3 * H),
]).flat();

it("finds what both repeat, what she calls him, and what gets a long answer", () => {
  const c = betweenCandidates(chat, "Me", "Riya");
  expect(c.phrases).toContain("chai pe charcha");
  expect(c.phrases).not.toContain("chai pe"); // always said as the longer one
  expect(c.phrases).not.toContain("kya kr rha"); // only she says it
  expect(c.theyCall).toContain("bhondu");
  expect(c.iCall).not.toContain("bhondu");
  expect(c.topics).toContain("badminton");
  expect(c.emoji).toEqual(["😂"]);
  // The same words within one week are not a habit yet.
  expect(betweenCandidates(chat.filter((x) => x.ts < start + 6 * D), "Me", "Riya").phrases).toEqual([]);
});

it("the model can only choose from the list", () => {
  const c = betweenCandidates(chat, "Me", "Riya");
  const b = acceptBetween({ phrases: ["Chai pe charcha", "made up joke"], iCall: ["bhondu"], theyCall: ["Bhondu", "jaan"], topics: ["badminton"] }, c);
  expect(b).toEqual({ phrases: ["chai pe charcha"], iCall: [], theyCall: ["bhondu"], topics: ["badminton"], emoji: ["😂"] });
  expect(betweenForPrompt(b, "Riya")).toContain("Riya calls the user: bhondu");
  expect(betweenForPrompt({ phrases: [], iCall: [], theyCall: [], topics: [], emoji: [] }, "Riya")).toBe("");
  expect(betweenForPrompt(null, "Riya")).toBe("");
});

it("a four-message chat has nothing between them yet", () => {
  const s = loadScenarios().find((x) => x.name === "hinglish-paneer-doodh")!;
  const c = betweenCandidates(chatOf(s), s.me, s.person);
  expect(needsPick(c)).toBe(false);
  expect(c.emoji).toEqual([]);
});

it("how she reacted: the last times, with the real lines and how long it took", () => {
  const log = [
    m("Me", "hey", start), m("Me", "hello??", start + 5 * H), m("Me", "ok", start + 5 * H + 60_000), m("Riya", "was busy", start + 5 * H + 60_000 + D),
    m("Me", "sorry yaar meri galti thi", start + 3 * D), m("Riya", "its ok", start + 3 * D + 600_000),
    m("Me", "are you free kal", start + 6 * D), m("Riya", "haan", start + 6 * D + 2 * H),
    m("Me", "u there", start + 7 * D), m("Me", "?", start + 7 * D + 4 * H),
  ];
  const out = reactions(log, "Me", "Riya", 0, 30);
  expect(out).toContain('sent "hello??" 5h after their own unanswered "hey": Riya answered 24h later: "was busy"');
  expect(out).toContain('sent "?" 4h after their own unanswered "u there": no answer from Riya yet');
  expect(out).toContain('"sorry yaar meri galti thi": Riya answered 10 min later: "its ok"');
  expect(out).toContain('"are you free kal": Riya answered 2h later: "haan"');
  expect(out).toContain('left "was busy" for 47h: the user came back first'.replace("47h", "2 days"));
  expect(out).toContain("Riya usually answers in 30 min");
  expect(reactions([], "Me", "Riya", 0, null)).toBe("");
});

it("around now: this week's dates, birthdays every year (over New Year too), open promises", () => {
  const f = (kind: string, text: string, at: string) => ({ kind, text, happenedAt: new Date(at) });
  const out = aroundNow(
    [f("EVENT", "Exam", "2026-12-30"), f("DATE", "Her birthday", "2001-01-02"), f("EVENT", "Trip to Goa", "2025-12-30"), f("EVENT", "Far away", "2026-11-01"), { kind: "FACT", text: "No date", happenedAt: null }],
    [{ kind: "open_promise", text: "Open promise: cook pasta", retiredAt: null }, { kind: "open_promise", text: "Done one", retiredAt: new Date() }],
    Date.UTC(2026, 11, 29, 8), 0,
  );
  expect(out).toContain("- tomorrow: Exam\n- in 4 days: Her birthday\n- Open promise: cook pasta");
  expect(out).not.toMatch(/Goa|Far away|No date|Done one/);
  expect(aroundNow([], [], Date.now(), 0)).toBe("");
});
