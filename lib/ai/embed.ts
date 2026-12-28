import "server-only";
import { embedMany } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { safeUrl } from "../safe-url";

/**
 * Embeddings from botmon's own server: one fixed model for everyone, whatever AI key they have. The server speaks
 * the OpenAI /v1/embeddings protocol (Text Embeddings Inference or vLLM). Off until EMBED_URL is set: sittings are
 * then embedded with the user's key where it can (lib/graph/vectors.ts), as before.
 */

/** What the server is asked for. Text Embeddings Inference serves one model and ignores it; vLLM checks it. */
const SERVED_MODEL = "Qwen/Qwen3-Embedding-0.6B";
/** Numbers kept per vector. */
export const MEANING_DIMS = 512;
/** The model behind SERVED_MODEL, as its vector space is named (lib/vector-store.ts). Change it with the model: rows in another space are embedded again. */
export const MEANING_MODEL = "qwen3-embedding-0.6b";
/** Texts per request: what Text Embeddings Inference takes by default. */
export const MEANING_BATCH = 32;

/** On when EMBED_URL is set and safe to send chat text to (lib/safe-url.ts). */
export const meaningOn = () => safeUrl("EMBED_URL", process.env.EMBED_URL) !== null;

/**
 * Embed texts with the fixed model, one vector per text. `query`: these are questions, which the model wants phrased
 * as an instruction; stored text is sent as it is. Null when there is no server or the call failed; `strict` throws
 * the failure instead, so a background job can wait and retry.
 */
export async function embedMeaning(values: string[], opts: { query?: boolean; strict?: boolean; signal?: AbortSignal } = {}): Promise<number[][] | null> {
  if (!meaningOn() || !values.length) return null;
  try {
    const { embeddings } = await embedMany({
      model: createOpenAI({ baseURL: process.env.EMBED_URL, apiKey: process.env.EMBED_KEY || "none" }).embedding(SERVED_MODEL),
      values: opts.query ? values.map((v) => `Instruct: Find chat moments about this\nQuery:${v}`) : values,
      maxRetries: 1,
      abortSignal: opts.signal,
    });
    // The SDK already refuses an answer with a vector missing.
    if (embeddings.some((v) => v.length < MEANING_DIMS)) throw new Error("The embedding server gave vectors that are too short");
    // The model is trained so a vector's first numbers stand on their own. Cut here, not asked of the server: vLLM
    // refuses `dimensions` for this model unless started with a flag. Cosine distance needs no rescaling.
    return embeddings.map((v) => v.slice(0, MEANING_DIMS));
  } catch (e) {
    if (opts.strict) throw e;
    console.error("embedding server failed", (e as Error)?.message);
    return null;
  }
}
