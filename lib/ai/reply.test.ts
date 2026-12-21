import { convertToModelMessages, tool, type UIMessage } from "ai";
import { MockLanguageModelV4, simulateReadableStream } from "ai/test";
import { beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";

const state = vi.hoisted(() => ({ model: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("./provider", () => ({ getModel: () => state.model, providerError: (e: unknown) => `friendly: ${(e as Error).message}` }));
import { replyResponse } from "./reply";

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
const step = (parts: object[], reason: string) => ({ stream: simulateReadableStream({ chunks: [{ type: "stream-start", warnings: [] }, ...parts, { type: "finish", finishReason: { unified: reason, raw: reason }, usage }] as never[] }) });
const text = (t: string) => [{ type: "text-start", id: "1" }, { type: "text-delta", id: "1", delta: t }, { type: "text-end", id: "1" }];
const call = { type: "tool-call", toolCallId: "c1", toolName: "remember", input: '{"text":"has a cat"}' };
const tools = { remember: tool({ inputSchema: z.object({ text: z.string() }), execute: async ({ text }) => ({ saved: true, text }) }) };
const original: UIMessage[] = [{ id: "u1", role: "user", parts: [{ type: "text", text: "she got a cat" }] }];
const key = { provider: "GEMINI" as const, model: "m", apiKey: "k" };

let saved: { reply: UIMessage; trace?: Record<string, unknown> }[];
beforeEach(() => void (saved = []));

const run = async (steps: ReturnType<typeof step>[], speak = async () => ({ bubbles: ["aww", "what's its name"], trace: { notes: "n" } })) => {
  let i = 0;
  const model = new MockLanguageModelV4({ doStream: (async () => steps[i++]) as never });
  state.model = model;
  const res = replyResponse({ key, threadId: "t1", original, system: "s", messages: await convertToModelMessages(original), tools, steps: 3, speak, save: async (p) => void saved.push(p) });
  return { res, body: await res.text(), model };
};

it("the brain's text never leaves the server; tool calls and each text do, and are saved", async () => {
  const heard: string[] = [];
  const { res, body } = await run([step([...text("PRIVATE first look"), call], "tool-calls"), step(text("PRIVATE notes"), "stop")], (async (t: string) => (heard.push(t), { bubbles: ["aww", "what's its name"], trace: { notes: t } })) as never);
  expect(res.headers.get("x-thread-id")).toBe("t1");
  expect(body).not.toContain("PRIVATE");
  expect(heard).toEqual(["PRIVATE notes"]); // the last step only
  expect(saved).toHaveLength(1);
  const { reply, trace } = saved[0];
  expect(reply.id).toMatch(/^msg-/);
  expect(reply.role).toBe("assistant");
  expect(body).toContain(reply.id); // the browser and the database agree on the id
  expect(reply.parts.map((p) => p.type)).toEqual(["step-start", "tool-remember", "step-start", "text", "text"]);
  expect(reply.parts.flatMap((p) => (p.type === "text" ? [p.text] : []))).toEqual(["aww", "what's its name"]);
  expect(trace).toEqual({ notes: "PRIVATE notes" });
  // The stored reply goes back to the model next turn: a tool call, its result, then what was said.
  expect((await convertToModelMessages([...original, reply])).map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
});

it("a failure reaches the user in plain words; nothing is saved unless a tool already ran", async () => {
  const first = await run([step([{ type: "error", error: new Error("quota") }], "error")]);
  expect(first.body).toContain("friendly: quota");
  expect(saved).toHaveLength(0);
  const later = await run([step([call], "tool-calls"), step(text("notes"), "stop")], async () => {
    throw new Error("voice down");
  });
  expect(later.body).toContain("friendly: voice down");
  expect(saved).toHaveLength(1); // the memory was written, so the turn is kept
});

it("the last step may not call tools, so a long look-up still ends in an answer", async () => {
  const { model } = await run([step([call], "tool-calls"), step([{ ...call, toolCallId: "c2" }], "tool-calls"), step(text("notes"), "stop")]);
  expect(model.doStreamCalls.map((c) => c.toolChoice?.type)).toEqual(["auto", "auto", "none"]);
});
