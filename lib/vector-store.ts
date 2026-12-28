import "server-only";
import { createHash } from "node:crypto";
import { hostname as machine } from "node:os";
import { QdrantClient } from "@qdrant/js-client-rest";
import { safeUrl } from "./safe-url";

/**
 * The vector layer: the only file that talks to Qdrant (docs/ARCHITECTURE.md). A search index and nothing more:
 * Postgres holds the truth, a point holds a vector and the ids that lead back to its row. Losing Qdrant loses no data.
 *
 * Rules every caller relies on:
 * - a search or a write names its owner, kind and scope: there is no way to ask across users;
 * - no text, name or date is ever sent, only vectors and ids;
 * - a hit is a pointer: the caller loads the row from Postgres, checked for owner and trash, before using it.
 */

/** sitting: a stretch of chat (ChatEpisode). node: a name in the graph (MemoryNode). memory: a timeline item (PersonFact). */
export type Kind = "sitting" | "node" | "memory";
/** Whose points, of what kind, within what: a sitting's scope is its chat, a node's and a memory's their person. */
export type Where = { userId: string; kind: Kind; scope: string };

/**
 * A vector space: one model at one size. Vectors are only comparable within one, so each is a named vector of the
 * collection, and a row remembers which one it is in (`vectorSpace`). New model or size: add it here and run
 * `npm run vectors`; rows in another space are embedded again as they are next worked on.
 */
export const spaceName = (model: string, dims: number) => `${model.split("/").pop()!.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${dims}`;
const SPACES: Record<string, number> = Object.fromEntries(
  ([
    ["gemini-embedding-001", 768], // names
    ["gemini-embedding-001", 256], // sittings and memories
    ["text-embedding-3-small", 1536],
    ["text-embedding-3-small", 256],
    ["baai/bge-m3", 1024], // NVIDIA: one size only
    ["qwen3-embedding-0.6b", 512], // botmon's own server (lib/ai/embed.ts)
  ] as const).map(([model, dims]) => [spaceName(model, dims), dims]),
);
export const isSpace = (space: string) => space in SPACES;

export const vectorsOn = () => safeUrl("QDRANT_URL", process.env.QDRANT_URL) !== null;

/**
 * One collection per database, named after it: a dev branch and production can share a cluster, and the sweep of one
 * can't erase the other's points. A database that moves to another host starts a new collection (`npm run vectors`).
 * QDRANT_COLLECTION names it instead, for a local database on a machine whose name changes.
 */
export function collectionName(database = process.env.DATABASE_URL) {
  if (process.env.QDRANT_COLLECTION) return process.env.QDRANT_COLLECTION;
  if (!database) throw new Error("DATABASE_URL is not set");
  const { hostname, port, pathname } = new URL(database);
  // Two databases on one machine differ only in their port. The default one is left out, spelled out or not.
  const at = port && port !== "5432" ? `:${port}` : "";
  // "localhost" is another database on every machine: the machine's name tells them apart.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname) ? `${machine()}/` : "";
  return `botmon_${createHash("sha256").update(local + hostname.replace("-pooler.", ".") + at + pathname).digest("hex").slice(0, 12)}`;
}

/** Someone waits for a search; a write can take longer. */
const SEARCH_MS = 2_000, WRITE_MS = 15_000;
/**
 * Where the client should connect. Left to itself it ignores a path and a written ":443", and takes 6333 when no port
 * is given: right for Qdrant Cloud and plain http, wrong for a server behind an ordinary https address.
 */
export function endpoint(raw: string) {
  const { protocol, hostname, pathname } = new URL(raw);
  const written = raw.match(/^https?:\/\/[^/?#]*:(\d+)(?=[/?#]|$)/i)?.[1];
  const port = written ? Number(written) : protocol === "https:" && !hostname.endsWith(".cloud.qdrant.io") ? 443 : 6333;
  return { url: `${protocol}//${hostname}:${port}`, port, prefix: pathname.replace(/\/+$/, "") || undefined };
}
const clients = new Map<number, QdrantClient>();
function client(timeout: number) {
  const url = safeUrl("QDRANT_URL", process.env.QDRANT_URL);
  if (!url) throw new Error("Qdrant is not set up");
  let c = clients.get(timeout);
  if (!c) clients.set(timeout, (c = new QdrantClient({ ...endpoint(url), apiKey: process.env.QDRANT_API_KEY || undefined, timeout, checkCompatibility: false })));
  return c;
}

/** Whether this database's collection was made. Throws when Qdrant can't answer. */
export const hasCollection = async () => (await client(SEARCH_MS).collectionExists(collectionName())).exists;

/** On, reachable and set up. Asked before embedding, so an outage doesn't spend the user's AI quota on vectors that can't be kept. */
export async function vectorsReady() {
  if (!vectorsOn()) return false;
  try {
    if (await hasCollection()) return true;
    console.error("vectors: no collection for this database yet; run `npm run vectors`");
  } catch (e) {
    console.error("vectors: Qdrant can't be reached", (e as Error)?.message);
  }
  return false;
}

/** The same row always gets the same point, so writing it again replaces it. Row ids are cuids or uuids; Qdrant takes uuids. */
export function pointId(kind: Kind, ref: string) {
  const h = createHash("sha256").update(`${kind}:${ref}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/**
 * Store vectors, returning once they can be searched. Mark the rows (`vectorSpace`) only after this: a crash in
 * between repeats the write, which is harmless; the other order would lose the vector for good.
 * `quick`: someone is waiting, so give up as soon as a search would.
 */
export async function upsertVectors({ userId, kind, scope }: Where, space: string, rows: { id: string; vector: number[] }[], quick = false) {
  if (rows.some((r) => r.vector.length !== SPACES[space])) throw new Error(`Wrong vector size for ${space}`);
  for (let i = 0; i < rows.length; i += 200)
    await client(quick ? SEARCH_MS : WRITE_MS).upsert(collectionName(), {
      wait: true,
      points: rows.slice(i, i + 200).map((r) => ({ id: pointId(kind, r.id), vector: { [space]: r.vector }, payload: { userId, kind, scope, ref: r.id } })),
    });
}

/** Row ids closest in meaning, best first. `min`: the least cosine similarity that counts. Throws when Qdrant can't answer. */
export async function searchVectors({ userId, kind, scope }: Where, space: string, vector: number[], { limit, min }: { limit: number; min?: number }): Promise<string[]> {
  // A filter value left out by mistake must never widen the search.
  if (!userId || !kind || !scope) throw new Error("A vector search needs an owner, a kind and a scope");
  const { points } = await client(SEARCH_MS).query(collectionName(), {
    query: vector,
    using: space,
    filter: { must: [{ key: "userId", match: { value: userId } }, { key: "kind", match: { value: kind } }, { key: "scope", match: { value: scope } }] },
    limit,
    score_threshold: min,
    with_payload: ["ref"],
  });
  return points.map((p) => String(p.payload?.ref));
}

/** Erase rows' points now: what they were made from has changed. If this fails, the daily sweep does it. */
export async function deleteVectors(kind: Kind, ids: string[]) {
  await client(SEARCH_MS).delete(collectionName(), { wait: true, points: ids.map((id) => pointId(kind, id)) });
}

/**
 * Erase the points whose row is gone, or no longer stands behind them (edited since, `vectorSpace` null). Rows vanish in many ways (cascades, merged names, a wrong chat removed, a purge),
 * so instead of a hook on each, the daily purge compares. Until then a leftover point is harmless: hits are looked up.
 * `existing`: which of these rows still stand behind their point, trashed ones included (they can be restored).
 * `erased` is told what went: a row marked in the very moment between the two must be unmarked, to be embedded again.
 * ponytail: reads every point's ids once a day; past a few million points, keep a table of deleted ids instead.
 */
export async function sweepVectors(existing: (kind: Kind, ids: string[]) => Promise<Set<string>>, erased: (kind: Kind, ids: string[]) => Promise<unknown>) {
  const c = client(WRITE_MS), name = collectionName();
  let count = 0, offset: string | number | undefined;
  do {
    const page = await c.scroll(name, { limit: 1_000, offset, with_payload: ["kind", "ref"], with_vector: false });
    const byKind = Map.groupBy(page.points, (p) => p.payload?.kind as Kind);
    for (const [kind, points] of byKind) {
      const alive = await existing(kind, points.map((p) => String(p.payload?.ref)));
      const gone = points.filter((p) => !alive.has(String(p.payload?.ref)));
      if (!gone.length) continue;
      await c.delete(name, { wait: true, points: gone.map((p) => p.id) });
      await erased(kind, gone.map((p) => String(p.payload?.ref)));
      count += gone.length;
    }
    offset = (page.next_page_offset as string | number | null | undefined) ?? undefined;
  } while (offset !== undefined);
  return count;
}

/**
 * Other botmon collections on this cluster: another environment's, or left behind by a database that moved. Only a
 * person can tell which, so they are reported and never deleted.
 */
export async function otherCollections() {
  const { collections } = await client(WRITE_MS).getCollections();
  return collections.map((c) => c.name).filter((n) => n.startsWith("botmon_") && n !== collectionName());
}

/** Create this database's collection, or add what it lacks. Safe to repeat. Returns whether it was new. */
export async function ensureCollection(name = collectionName()) {
  const c = client(60_000);
  const config = (size: number) => ({ size, distance: "Cosine" as const });
  const created = !(await c.collectionExists(name)).exists;
  if (created)
    await c.createCollection(name, {
      vectors: Object.fromEntries(Object.entries(SPACES).map(([space, size]) => [space, config(size)])),
      // Every search is inside one user's data: links are built per user, not across everyone (Qdrant's multitenancy guide).
      hnsw_config: { m: 0, payload_m: 16 },
    });
  else {
    const have = (await c.getCollection(name)).config.params.vectors ?? {};
    for (const [space, size] of Object.entries(SPACES)) if (!(space in have)) await c.createVectorName(name, space, { dense: config(size) }, { wait: true });
  }
  // Qdrant Cloud refuses a filter on a field without an index.
  await c.createPayloadIndex(name, { field_name: "userId", field_schema: { type: "keyword", is_tenant: true }, wait: true });
  for (const field_name of ["kind", "scope"]) await c.createPayloadIndex(name, { field_name, field_schema: "keyword", wait: true });
  return created;
}
