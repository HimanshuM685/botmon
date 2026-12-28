import { beforeEach, expect, it, vi } from "vitest";

/** What may reach Qdrant and what a search may see (docs/ARCHITECTURE.md). The client is faked: nothing goes out. */

const h = vi.hoisted(() => ({ client: {} as Record<string, ReturnType<typeof import("vitest").vi.fn>> }));
vi.mock("server-only", () => ({}));
vi.mock("@qdrant/js-client-rest", () => ({ QdrantClient: class { constructor() { return new Proxy({}, { get: (_t, k: string) => h.client[k] }); } } })); // the store keeps its client: each test swaps what is behind it

const { collectionName, deleteVectors, endpoint, ensureCollection, otherCollections, pointId, searchVectors, spaceName, sweepVectors, upsertVectors, vectorsOn, vectorsReady } = await import("./vector-store");
const { embedModelFor } = await import("./ai/models");

const where = { userId: "u1", kind: "memory" as const, scope: "p1" };
const space = spaceName("text-embedding-3-small", 256), vector = Array(256).fill(0.1);

beforeEach(() => {
  vi.stubEnv("QDRANT_URL", "https://q.test");
  vi.stubEnv("DATABASE_URL", "postgres://u:p@ep-a-pooler.x.neon.tech/db");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  h.client = {
    upsert: vi.fn(async () => ({})),
    query: vi.fn(async () => ({ points: [{ payload: { ref: "f1" } }] })),
    delete: vi.fn(async () => ({})),
    collectionExists: vi.fn(async () => ({ exists: true })),
    createCollection: vi.fn(async () => true),
    createPayloadIndex: vi.fn(async () => ({})),
    createVectorName: vi.fn(async () => ({})),
    getCollection: vi.fn(async () => ({ config: { params: { vectors: { [space]: {} } } } })),
  };
});

it("sends ids and numbers only, never text", async () => {
  // Rows often carry more than is needed: nothing extra may slip through.
  await upsertVectors(where, space, [{ id: "f1", vector, text: "she loves wonton" } as { id: string; vector: number[] }]);
  const [, body] = h.client.upsert.mock.calls[0];
  expect(body.points).toEqual([{ id: pointId("memory", "f1"), vector: { [space]: vector }, payload: { userId: "u1", kind: "memory", scope: "p1", ref: "f1" } }]);
  expect(body.wait).toBe(true);
});

it("refuses a vector of the wrong size before sending anything", async () => {
  await expect(upsertVectors(where, space, [{ id: "f1", vector: [1, 2] }])).rejects.toThrow(/size/);
  expect(h.client.upsert).not.toHaveBeenCalled();
});

it("every search is held to one owner, kind and scope", async () => {
  expect(await searchVectors(where, space, vector, { limit: 3 })).toEqual(["f1"]);
  expect(h.client.query.mock.calls[0][1].filter.must).toEqual([
    { key: "userId", match: { value: "u1" } }, { key: "kind", match: { value: "memory" } }, { key: "scope", match: { value: "p1" } },
  ]);
  for (const missing of ["userId", "scope"]) await expect(searchVectors({ ...where, [missing]: "" }, space, vector, { limit: 3 })).rejects.toThrow(/owner/);
  expect(h.client.query).toHaveBeenCalledTimes(1);
});

it("sweeps only points whose row is gone, page by page", async () => {
  const page = (refs: string[]) => refs.map((ref) => ({ id: pointId("memory", ref), payload: { kind: "memory", ref } }));
  h.client.scroll = vi.fn().mockResolvedValueOnce({ points: page(["a", "gone"]), next_page_offset: "x" }).mockResolvedValueOnce({ points: page(["b"]), next_page_offset: null });
  const erased = vi.fn(async () => undefined);
  expect(await sweepVectors(async (_kind, ids) => new Set(ids.filter((id) => id !== "gone")), erased)).toBe(1);
  expect(erased.mock.calls).toEqual([["memory", ["gone"]]]);
  expect(h.client.delete.mock.calls.map((c) => c[1].points)).toEqual([[pointId("memory", "gone")]]);
  expect(h.client.scroll.mock.calls[1][1].offset).toBe("x");
});

it("a sweep that can't read the database erases nothing", async () => {
  h.client.scroll = vi.fn(async () => ({ points: [{ id: "1", payload: { kind: "node", ref: "a" } }], next_page_offset: null }));
  await expect(sweepVectors(() => Promise.reject(new Error("db down")), async () => undefined)).rejects.toThrow("db down");
  expect(h.client.delete).not.toHaveBeenCalled();
});

it("one collection per database: pooled and direct addresses share it, a branch doesn't", () => {
  const name = collectionName();
  expect(collectionName("postgres://other:pw@ep-a.x.neon.tech/db?sslmode=require")).toBe(name);
  expect(collectionName("postgres://u:p@ep-b.x.neon.tech/db")).not.toBe(name);
  expect(collectionName("postgres://ep-a.x.neon.tech:5432/db")).toBe(name);
  expect(collectionName("postgres://localhost:5433/db")).not.toBe(collectionName("postgres://localhost:5434/db"));
  expect(name).toMatch(/^botmon_[0-9a-f]{12}$/);
  vi.stubEnv("QDRANT_COLLECTION", "botmon_mine");
  expect(collectionName()).toBe("botmon_mine");
  vi.stubEnv("QDRANT_COLLECTION", "");
});

it("localhost is another database on every machine", async () => {
  const at = async (name: string) => {
    vi.resetModules();
    vi.doMock("node:os", () => ({ hostname: () => name }));
    const { collectionName: of } = await import("./vector-store");
    return [of("postgres://localhost/botmon"), of("postgres://ep-a.x.neon.tech/db")];
  };
  const [a, b] = [await at("mac-a"), await at("mac-b")];
  vi.doUnmock("node:os");
  expect(a[0]).not.toBe(b[0]);
  expect(a[1]).toBe(b[1]); // a hosted one has the same name from everywhere
});

it.each([
  ["https://id.eu.aws.cloud.qdrant.io", "https://id.eu.aws.cloud.qdrant.io:6333"],
  ["https://q.example.com", "https://q.example.com"],
  ["https://q.example.com:443/", "https://q.example.com"],
  ["https://q.example.com:6333", "https://q.example.com:6333"],
  ["https://example.com/qdrant/", "https://example.com/qdrant"],
  ["http://localhost:7000", "http://localhost:7000"],
  ["http://qdrant.internal", "http://qdrant.internal:6333"],
])("%s is reached at %s", async (raw, want) => {
  const { QdrantClient } = await vi.importActual<typeof import("@qdrant/js-client-rest")>("@qdrant/js-client-rest");
  const uri = (new QdrantClient({ ...endpoint(raw), checkCompatibility: false }) as unknown as { _restUri: string })._restUri;
  expect(uri.replace(/^(https:.*):443(?=\/|$)/, "$1")).toBe(want);
});

it("creates the collection with the owner as tenant, and adds what an older one lacks", async () => {
  h.client.collectionExists.mockResolvedValueOnce({ exists: false });
  expect(await ensureCollection()).toBe(true);
  expect(h.client.createPayloadIndex.mock.calls.map((c) => c[1].field_name)).toEqual(["userId", "kind", "scope"]);
  expect(h.client.createPayloadIndex.mock.calls[0][1].field_schema).toMatchObject({ is_tenant: true });
  const all = Object.keys(h.client.createCollection.mock.calls[0][1].vectors);
  expect(await ensureCollection()).toBe(false);
  expect(h.client.createVectorName.mock.calls.map((c) => c[1])).toEqual(all.filter((s) => s !== space));
});

it("every space the app writes to exists", async () => {
  const { labelSpace } = await import("./graph/vectors");
  const { textSpace } = await import("./memory/episodes");
  h.client.collectionExists.mockResolvedValueOnce({ exists: false });
  await ensureCollection();
  const all = Object.keys(h.client.createCollection.mock.calls[0][1].vectors);
  for (const provider of ["GEMINI", "OPENAI", "NIM"] as const) {
    expect(embedModelFor(provider)).toBeTruthy();
    expect(all).toContain(labelSpace(provider));
    expect(all).toContain(textSpace({ provider }));
  }
  vi.stubEnv("EMBED_URL", "https://embed.test/v1");
  expect(all).toContain(textSpace(null));
  vi.stubEnv("EMBED_URL", "");
});

it.each([["", false], ["http://q.test", false], ["https://q.test", true], ["http://localhost:6333", true]])("QDRANT_URL %s: on is %s", (url, on) => {
  vi.stubEnv("QDRANT_URL", url);
  expect(vectorsOn()).toBe(on);
});

it("not ready when the collection is missing or Qdrant is down", async () => {
  expect(await vectorsReady()).toBe(true);
  h.client.collectionExists.mockResolvedValueOnce({ exists: false });
  expect(await vectorsReady()).toBe(false);
  h.client.collectionExists.mockRejectedValueOnce(new Error("fetch failed"));
  expect(await vectorsReady()).toBe(false);
});

it("an edited row's point is erased by the id it was stored under", async () => {
  await deleteVectors("memory", ["f1"]);
  expect(h.client.delete.mock.calls[0]).toEqual([collectionName(), { wait: true, points: [pointId("memory", "f1")] }]);
});

it("reports other botmon collections, never its own or someone else's", async () => {
  h.client.getCollections = vi.fn(async () => ({ collections: ["botmon_old", collectionName(), "shop"].map((name) => ({ name })) }));
  expect(await otherCollections()).toEqual(["botmon_old"]);
});
