import "server-only";
import { embedMany } from "ai";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { db } from "../db";
import { embedModelFor, type ProviderId } from "../ai/models";
import type { Graph, GNode } from "../graph";
import { searchVectors, spaceName, upsertVectors, vectorsOn, vectorsReady } from "../vector-store";
import { contentWords, COSINE_MIN } from "./resolve";

/**
 * Embeddings for the graph: node labels only, never chat lines. Stored in Qdrant (lib/vector-store.ts) and compared
 * within one person and one embedding model. Providers that can't embed (Grok, Groq, OpenRouter)
 * simply have no vectors: resolution then stops at spelling (lib/graph/resolve.ts), and everything else is the same.
 * Every call here is best-effort: a failed embedding never fails the write or the reply it was helping.
 */

type Key = { provider: ProviderId; apiKey: string };


/**
 * Embed short texts with the user's key. Null when the provider can't, or the call failed.
 * NIM is called directly: its embedding models take an `input_type` the SDK doesn't send.
 * `dims`: fewer numbers per vector where the model allows it (Gemini, OpenAI); `strict`: throw instead of null, so a
 * background job can tell a rate limit from a broken key.
 */
export async function embed(key: Key, values: string[], opts: { dims?: number; strict?: boolean; signal?: AbortSignal } = {}): Promise<number[][] | null> {
  const model = embedModelFor(key.provider);
  if (!model || !values.length) return null;
  try {
    if (key.provider === "NIM") {
      const res = await fetch("https://integrate.api.nvidia.com/v1/embeddings", {
        method: "POST",
        headers: { authorization: `Bearer ${key.apiKey}`, "content-type": "application/json" },
        // One input_type for labels and for looked-up words: they must land in the same space.
        body: JSON.stringify({ model, input: values, input_type: "passage", encoding_format: "float" }),
        signal: opts.signal ? AbortSignal.any([AbortSignal.timeout(15_000), opts.signal]) : AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { data: { index: number; embedding: number[] }[] };
      return body.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
    }
    const { embeddings } = await embedMany({
      model: key.provider === "GEMINI" ? createGoogle({ apiKey: key.apiKey }).embedding(model) : createOpenAI({ apiKey: key.apiKey }).embedding(model),
      values,
      maxRetries: 1,
      abortSignal: opts.signal,
      // Gemini's default is 3072 numbers a label; 768 is plenty for names.
      ...(key.provider === "GEMINI" ? { providerOptions: { google: { outputDimensionality: opts.dims ?? 768 } } } : {}),
      ...(key.provider === "OPENAI" && opts.dims ? { providerOptions: { openai: { dimensions: opts.dims } } } : {}),
    });
    return embeddings;
  } catch (e) {
    if (opts.strict) throw e;
    console.error("embedding failed", key.provider, (e as Error)?.message);
    return null;
  }
}

/** Numbers per name vector: Gemini's 768 (asked for in embed), the others' own size. */
const LABEL_DIMS: Partial<Record<ProviderId, number>> = { GEMINI: 768, OPENAI: 1536, NIM: 1024 };
/** The vector space names are in with this key. Null: it can't embed, or there is no vector store. */
export function labelSpace(provider: ProviderId) {
  const model = embedModelFor(provider);
  return model && vectorsOn() ? spaceName(model, LABEL_DIMS[provider]!) : null;
}

/** Whose person this is: the owner every point is filed under. */
export const ownerOf = async (personId: string) => (await db.person.findUniqueOrThrow({ where: { id: personId }, select: { userId: true } })).userId;

const nodesOf = (userId: string, personId: string) => ({ userId, kind: "node" as const, scope: personId });

/**
 * For each vector, the person's closest node of the same vector space, when it is close enough. `live`: the nodes that
 * exist now. More are asked for, because the closest may be ones that were merged or removed since.
 */
export async function nearestNodes(userId: string, personId: string, space: string, vectors: number[][], live: Set<string>, min = COSINE_MIN): Promise<(string | null)[]> {
  return Promise.all(vectors.map(async (v) => (await searchVectors(nodesOf(userId, personId), space, v, { limit: 20, min })).find((id) => live.has(id)) ?? null));
}

export async function storeEmbeddings(userId: string, personId: string, space: string, rows: { id: string; vector: number[] }[], quick = false) {
  if (!rows.length) return;
  await upsertVectors(nodesOf(userId, personId), space, rows, quick);
  await db.memoryNode.updateMany({ where: { personId, id: { in: rows.map((r) => r.id) } }, data: { vectorSpace: space } });
}

/**
 * Before new nodes are created: which of them an existing node (`live`) already means ("curd" when there is "dahi").
 * Returns the matches (node key -> existing node id), and a way to store the vectors of the rest once they exist.
 */
export async function resolveByMeaning(personId: string, key: Key | undefined, fresh: GNode[], live: Set<string>) {
  const none = { same: new Map<string, string>(), store: (async () => undefined) as (created: GNode[]) => Promise<void> };
  const space = key && fresh.length ? labelSpace(key.provider) : null;
  if (!key || !space || !(await vectorsReady())) return none;
  const vectors = await embed(key, fresh.map((n) => n.label));
  if (!vectors) return none;
  try {
    const userId = await ownerOf(personId);
    const hits = await nearestNodes(userId, personId, space, vectors, live);
    const same = new Map(fresh.flatMap((n, i) => (hits[i] ? [[n.key, hits[i]!] as const] : [])));
    const rest = new Map(fresh.flatMap((n, i) => (hits[i] ? [] : [[n.key, vectors[i]] as const])));
    // Quick, because the user waits for this save. Not stored: the background job embeds them (embedMissing).
    const store = (created: GNode[]) =>
      storeEmbeddings(userId, personId, space, created.flatMap((n) => (rest.has(n.key) ? [{ id: n.id, vector: rest.get(n.key)! }] : [])), true).catch((e) => console.error("vectors: names not stored", (e as Error)?.message));
    return { same, store };
  } catch (e) {
    console.error("vectors: names not searched", (e as Error)?.message);
    return none;
  }
}

/** The person's nodes without a vector in that space. */
export const unindexedNodes = (personId: string, space: string) => ({ personId, kind: { notIn: ["them", "me"] }, OR: [{ vectorSpace: null }, { vectorSpace: { not: space } }] });

/** Background: nodes that have no vector of this key's model yet get one. Throws when they can't be embedded or stored. */
export async function embedMissing(personId: string, key: Key, signal?: AbortSignal, batch = 100) {
  const space = labelSpace(key.provider);
  if (!space) return;
  const todo = await db.memoryNode.findMany({ where: unindexedNodes(personId, space), take: batch, select: { id: true, label: true } });
  if (!todo.length || !(await vectorsReady())) return;
  const vectors = await embed(key, todo.map((n) => n.label), { strict: true, signal });
  if (vectors) await storeEmbeddings(await ownerOf(personId), personId, space, todo.map((n, i) => ({ id: n.id, vector: vectors[i] })));
}

/**
 * What a message is about: the nodes it names (lib/graph.ts mentioned), plus the ones its other words mean.
 * Only those words are embedded, and only when the graph has vectors of this key's model.
 */
export async function focusNodes(graph: Graph, userId: string, personId: string, key: Key, text: string): Promise<GNode[]> {
  const named = graph.mentioned(text);
  const space = labelSpace(key.provider);
  if (!space || !graph.nodes.some((n) => n.vectorSpace === space)) return named;
  const words = contentWords(text, named.flatMap((n) => [n.key, ...n.aliases]));
  const vectors = await embed(key, words);
  if (!vectors) return named;
  const found = await nearestNodes(userId, personId, space, vectors, new Set(graph.nodes.map((n) => n.id))).catch((e) => (console.error("vectors: names not searched", (e as Error)?.message), []));
  const ids = new Set(found);
  return [...named, ...graph.nodes.filter((n) => ids.has(n.id) && !named.includes(n))];
}
