import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, expect, it, vi } from "vitest";
import { voiceProfile } from "@/lib/voice";

const state = vi.hoisted(() => ({ calls: [] as { model: string; prompt: string; temperature?: number }[], answer: (model: string): string => model }));
vi.mock("server-only", () => ({}));
vi.mock("./provider", () => ({
  providerError: String,
  getModel: (_p: string, _k: string, model: string) =>
    new MockLanguageModelV4({
      doGenerate: (async (o: { prompt: unknown; temperature?: number }) => {
        state.calls.push({ model, prompt: JSON.stringify(o.prompt), temperature: o.temperature });
        return { content: [{ type: "text", text: state.answer(model) }], finishReason: { unified: "stop", raw: "stop" }, usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }, warnings: [] };
      }) as never,
    }),
}));
import { CHEAP_MODEL } from "./models";
import { BANNED } from "./humanize";
import { inDanger, parseNotes, speak } from "./voice-pass";
import { VOICE_EXAMPLES } from "./voice-examples";

const key = { provider: "GEMINI" as const, model: "own-model", apiKey: "k" };
const base = { said: "she's been dry since yesterday", turns: [], voice: null, sources: ["mera exam h friday ko"] };
beforeEach(() => void (state.calls = []));

it("notes: the mode line and the draft come apart; no line means an ordinary chat", () => {
  expect(parseNotes("**MODE: heart**\nHe misses her. <send>i miss you</send>")).toEqual({ mode: "heart", draft: "i miss you", notes: "He misses her. [DRAFT]" });
  expect(parseNotes("MODE: heart\n\nMODE: chat\nHe is sorry.")).toMatchObject({ mode: "heart", notes: "He is sorry." });
  expect(parseNotes("She's busy.")).toEqual({ mode: "chat", draft: null, notes: "She's busy." });
});

it("texts back on the cheap model, warm; the notes stay in the trace and quotes are checked", async () => {
  state.answer = () => 'It sounds like she\'s stressed\n\nshe said "mera exam h friday ko"\n\nand "i hate you" too';
  const out = await speak(key, "MODE: chat\nExam on friday.", base);
  expect(out.bubbles).toEqual(["She's stressed", 'she said "mera exam h friday ko"', "and i hate you too"]);
  expect(out.trace).toEqual({ notes: "MODE: chat\nExam on friday.", mode: "chat" });
  expect(state.calls).toHaveLength(1);
  expect(state.calls[0]).toMatchObject({ model: CHEAP_MODEL.GEMINI, temperature: 0.8 });
});

it("the message to send is the brain's checked text, in the user's typing, whatever the voice does with it", async () => {
  const voice = voiceProfile(Array.from({ length: 30 }, (_, i) => ({ sender: "Me", text: i % 2 ? "kya kr rhi h" : "acha thik h", ts: i * 60_000 })), "Me");
  state.answer = () => "send her this\n\n[DRAFT]\n\nthen wait";
  const out = await speak(key, "MODE: chat\nSay sorry. <send>Sorry yaar!</send>", { ...base, voice });
  expect(out.bubbles).toEqual(["send her this", "<send>sorry yaar</send>", "then wait"]);
  expect(state.calls[0].prompt).not.toContain("Sorry yaar!"); // it can't reword what it never sees
  expect(state.calls[0].prompt).not.toContain("kya kr rhi h"); // nor credit the user's own lines to the other person
  state.answer = () => "try <send>my own idea</send>";
  expect((await speak(key, "MODE: chat\nNo message needed.", base)).bubbles).toEqual(["try my own idea"]); // unchecked: never a draft
});

it("a cheap model that fails or says nothing is retried once on the user's own", async () => {
  for (const bad of [() => { throw new Error("overloaded"); }, () => " "]) {
    state.calls = [];
    state.answer = (m) => (m === "own-model" ? "hey" : bad());
    expect((await speak(key, "MODE: chat\nx", base)).bubbles).toEqual(["hey"]);
    expect(state.calls.at(-1)!.model).toBe("own-model");
  }
});

it("danger: the safety voice, real help always included, nothing cut", async () => {
  const long = Array.from({ length: 6 }, (_, i) => `text number ${i}`).join("\n\n");
  state.answer = () => long;
  const out = await speak(key, "MODE: chat\nShe is dry.", { ...base, said: "i don’t want to live anymore" }); // the notes missed it
  expect(out.trace).toMatchObject({ mode: "safety" });
  expect(out.bubbles).toHaveLength(7);
  expect(out.bubbles.at(-1)).toContain("14416");
  expect(state.calls[0].prompt).toContain("may be in danger");
  expect((await speak(key, "MODE: safety\nHe is being hit.", base)).bubbles.at(-1)).toContain("112");
  for (const s of ["i want to kill myself", "marna chahta hu", "he slapped me yesterday", "thinking about suicide"]) expect(inDanger(s), s).toBe(true);
  for (const s of ["i'm dead 😂", "she hit me up last night", "this exam will kill me", "mar gya yaar", "he hits me up every friday"]) expect(inDanger(s), s).toBe(false);
});

it("from the heart: the first text is for them, and only this mode is told so", async () => {
  state.answer = () => "man. four years";
  expect((await speak(key, "MODE: heart\nHe only told you.", base)).trace).toMatchObject({ mode: "heart" });
  expect(state.calls[0].prompt).toContain("The first text responds to them");
  await speak(key, "MODE: chat\nx", base);
  expect(state.calls[1].prompt).not.toContain("The first text responds to them");
});

it("the examples follow the rules they teach", () => {
  for (const e of VOICE_EXAMPLES) {
    const texts = e.reply.split("\n\n");
    expect(texts.length, e.user).toBeLessThanOrEqual(4);
    expect(e.reply, e.user).not.toMatch(BANNED);
    for (const t of texts) expect(t.split(/\s+/).length, t).toBeLessThanOrEqual(30);
    for (const [, q] of e.reply.matchAll(/"([^"]+)"/g)) expect(e.notes, e.user).toContain(q);
  }
});
