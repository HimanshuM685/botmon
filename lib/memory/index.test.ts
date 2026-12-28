import { beforeEach, expect, it, vi } from "vitest";

/** The order that keeps rows and vectors in step: ready, embed, store, and only then mark. */

const h = vi.hoisted(() => ({ log: [] as string[], ready: true, storeFails: false }));
vi.mock("server-only", () => ({}));
vi.mock("../crypto", () => ({ decrypt: (s: string) => s, encrypt: (s: string) => s }));
vi.mock("../graph-store", () => ({}));
vi.mock("../graph/vectors", () => ({ ownerOf: async () => "u1", embed: async (_k: unknown, t: string[]) => (h.log.push("embed"), t.map(() => [1])) }));
vi.mock("../vector-store", () => ({
  vectorsOn: () => true,
  vectorsReady: async () => h.ready,
  spaceName: (m: string, d: number) => `${m}-${d}`,
  upsertVectors: async (where: unknown) => {
    if (h.storeFails) throw new Error("Qdrant down");
    h.log.push(`store ${JSON.stringify(where)}`);
  },
}));
vi.mock("../db", () => ({
  db: {
    chatUpload: { findUniqueOrThrow: async () => ({ person: { userId: "u1" } }) },
    chatEpisode: { findMany: async () => [{ id: "e1", cipher: "[]" }], updateMany: async () => h.log.push("mark sitting") },
    personFact: { findMany: async () => [{ id: "f1", text: "loves wonton" }] },
    $executeRaw: async (sql: TemplateStringsArray, ...v: unknown[]) => h.log.push(`mark ${sql.join("?").includes('f."text" = v.txt') ? "if unchanged" : "always"} ${JSON.stringify(v.slice(1))}`),
  },
}));
const { embedEpisodes, embedMemories } = await import("./episodes");
const key = { provider: "GEMINI" as const, apiKey: "k" };
beforeEach(() => Object.assign(h, { log: [], ready: true, storeFails: false }));

it("stores, then marks; a memory is only marked while its text is what was embedded", async () => {
  expect(await embedEpisodes("c1", key)).toBe(1);
  expect(await embedMemories("p1", key)).toBe(1);
  expect(h.log).toEqual([
    "embed", 'store {"userId":"u1","kind":"sitting","scope":"c1"}', "mark sitting",
    "embed", 'store {"userId":"u1","kind":"memory","scope":"p1"}', 'mark if unchanged [["f1"],["loves wonton"]]',
  ]);
});

it("a failed store marks nothing", async () => {
  h.storeFails = true;
  await expect(embedMemories("p1", key)).rejects.toThrow("Qdrant down");
  expect(h.log).toEqual(["embed"]);
});

it("an outage spends no AI quota", async () => {
  h.ready = false;
  await expect(embedEpisodes("c1", key)).rejects.toThrow(/ready/);
  expect(h.log).toEqual([]);
});
