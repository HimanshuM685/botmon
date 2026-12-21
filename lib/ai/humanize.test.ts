import { expect, it } from "vitest";
import { asDraft, checkQuotes, draftOf, finishReply, MAX_BUBBLES, plain, takeDraft, toBubbles } from "./humanize";

it("Markdown in, plain text out", () => {
  expect(plain("## What's going on\n\n**She's tired**, not _cold_.\n\n- she said *ok*\n1. wait\n> quoted\n---\n`code` and [a link](https://x.y)")).toBe("What's going on\n\nShe's tired, not cold.\n\nshe said ok\nwait\nquoted\n\ncode and a link");
  expect(plain("she said no [q:abc123] back then [2026-03-02 10:04] (2026-03-02)")).toBe("she said no back then");
  expect(plain("she's fine — just tired")).toBe("she's fine, just tired");
  // Ordinary texting is left alone.
  for (const s of ["2 * 3 * 4", "snake_case_name", "ok :) lol", "7.30 works", "i'm 21. she's 22", "well-known", "-_-"]) expect(plain(s)).toBe(s);
});

it("splits into texts, and drops assistant openers and closers", () => {
  expect(toBubbles("It sounds like she's just busy.\n\nText her tonight. Let me know if she replies!")).toEqual(["She's just busy.", "Text her tonight."]);
  expect(toBubbles("i hear you. that sucks\n\nHope this helps!")).toEqual(["that sucks"]);
  expect(toBubbles("absolutely not")).toEqual(["absolutely not"]);
  expect(toBubbles("ok wait\nshe said that??")).toEqual(["ok wait", "she said that??"]);
  expect(toBubbles("")).toEqual([]);
});

it("caps the count and the length, joining short texts before dropping any", () => {
  const six = toBubbles("one\n\ntwo\n\nthree\n\nfour\n\nfive\n\nsix");
  expect(six).toHaveLength(MAX_BUBBLES);
  expect(six.join("\n").split("\n")).toEqual(["one", "two", "three", "four", "five", "six"]);
  const wall = Array.from({ length: 40 }, (_, i) => `this is sentence number ${i} of it.`).join(" ");
  const cut = toBubbles(wall);
  expect(cut).toHaveLength(MAX_BUBBLES);
  for (const b of cut) {
    expect(b.split(/\s+/).length).toBeLessThanOrEqual(60);
    expect(b).toMatch(/\.$/); // never mid-sentence
  }
  expect(toBubbles(wall, false)).toEqual([wall]); // uncapped keeps every word
});

it("quotation marks survive only around words somebody typed", () => {
  const chat = ["Paneer bhi nhi khati main 🙈", "k"];
  expect(checkQuotes('she literally said "paneer bhi nhi khati main" in march', chat)).toContain('"paneer bhi nhi khati main"');
  expect(checkQuotes('she said "i hate paneer" once', chat)).toBe("she said i hate paneer once");
  expect(checkQuotes("just a “k”", chat)).toBe("just a “k”");
  expect(checkQuotes('"kha"', chat)).toBe("kha"); // part of a word is not a quote
});

it("drafts are pulled out whole and put where the reply points", () => {
  const { draft, rest } = takeDraft("notes <send>sry yaar\nmy bad</send> more <send>other</send>", "[DRAFT]");
  expect(draft).toBe("sry yaar\nmy bad");
  expect(rest).toBe("notes [DRAFT] more ");
  expect(finishReply("send this\n\n[DRAFT]\n\nthen wait", { draft, sources: [] })).toEqual(["send this", asDraft("sry yaar\nmy bad"), "then wait"]);
  expect(finishReply("just say sorry", { draft, sources: [] })).toEqual(["just say sorry", asDraft("sry yaar\nmy bad")]);
  expect(finishReply("nothing to send [DRAFT]", { draft: null, sources: [] })).toEqual(["nothing to send"]);
  expect(draftOf(asDraft("hey"))).toBe("hey");
  expect(draftOf("hey")).toBeNull();
});

it("asking whether a draft sounds like the user is not an assistant opener", () => {
  expect(finishReply("just this\n\n[DRAFT]\n\nsounds like you?", { draft: "hi", sources: [] })).toEqual(["just this", "<send>hi</send>", "sounds like you?"]);
  expect(toBubbles("It sounds like she's upset.")).toEqual(["She's upset."]);
});
