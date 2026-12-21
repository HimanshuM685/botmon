import "server-only";
import { createIdGenerator, createUIMessageStream, createUIMessageStreamResponse, stepCountIs, streamText, toUIMessageStream, type ModelMessage, type ToolSet, type UIMessage } from "ai";
import type { Key } from "./cheap";
import { getModel, providerError } from "./provider";

// Assistant ids are minted here; client-sent ids are never trusted as row keys.
const newId = createIdGenerator({ prefix: "msg", size: 16 });

/** What the brain's final text becomes: the texts to show, and anything worth keeping on the reply's trace. */
export type Spoken = { bubbles: string[]; trace?: Record<string, unknown> };

/**
 * One coach turn, for a person's coach and "Coach me" alike. The model works through its tools; its tool calls are
 * sent and stored as they happen, but its own text never leaves the server. `speak` turns that text into the short
 * texts the user sees, each its own text part. They are all sent at once: the browser paces how they appear, so
 * leaving the page loses nothing.
 */
export function replyResponse(p: {
  key: Key;
  threadId: string;
  /** The conversation, ending with the user's new message. */
  original: UIMessage[];
  system: string;
  messages: ModelMessage[];
  tools: ToolSet;
  steps: number;
  temperature?: number;
  /** Stops the model calls when the user stops the reply or leaves. */
  signal?: AbortSignal;
  speak: (text: string) => Promise<Spoken>;
  save: (p: { reply: UIMessage; trace?: Record<string, unknown> }) => Promise<void>;
}) {
  let trace: Record<string, unknown> | undefined;
  return createUIMessageStreamResponse({
    headers: { "x-thread-id": p.threadId },
    stream: createUIMessageStream({
      originalMessages: p.original,
      generateId: newId,
      onError: (e) => {
        console.error("reply failed", p.key.provider, p.key.model, (e as Error)?.message);
        return providerError(e);
      },
      execute: async ({ writer }) => {
        const brain = streamText({
          model: getModel(p.key.provider, p.key.apiKey, p.key.model),
          system: p.system,
          messages: p.messages,
          tools: p.tools,
          temperature: p.temperature,
          stopWhen: stepCountIs(p.steps),
          // The last step has to answer, or a long investigation would end in silence.
          prepareStep: ({ stepNumber }) => (stepNumber === p.steps - 1 ? { toolChoice: "none" } : {}),
          maxRetries: 1,
          abortSignal: p.signal,
        });
        let failure: unknown;
        const chunks = toUIMessageStream({ stream: brain.stream, tools: p.tools, sendReasoning: false, onError: (e) => ((failure ??= e), "failed") }).getReader();
        for (;;) {
          const { done, value: chunk } = await chunks.read();
          if (done) break;
          if (chunk.type === "error") throw failure;
          if (chunk.type === "abort") return;
          if (chunk.type === "finish" || chunk.type.startsWith("text-")) continue;
          writer.write(chunk);
        }
        const spoken = await p.speak(await brain.text);
        if (!spoken.bubbles.length) throw new Error("The model returned nothing");
        trace = spoken.trace;
        spoken.bubbles.forEach((text, i) => {
          const id = `t${i}`;
          writer.write({ type: "text-start", id });
          writer.write({ type: "text-delta", id, delta: text });
          writer.write({ type: "text-end", id });
        });
        writer.write({ type: "finish" });
      },
      onEnd: async ({ responseMessage: reply }) => {
        // A turn that failed before doing anything leaves nothing. One that used its tools is kept: it may have saved a memory.
        if (reply.parts.some((x) => x.type !== "step-start")) await p.save({ reply, trace });
      },
    }),
  });
}
