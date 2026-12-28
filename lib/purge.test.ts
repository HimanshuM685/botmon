import { expect, it, vi } from "vitest";

/** The sweep's two questions to the database: what still stands behind a vector, and what to embed again. */

const h = vi.hoisted(() => ({ sql: [] as string[], kinds: [] as unknown[] }));
vi.mock("server-only", () => ({}));
vi.mock("./graph-store", () => ({}));
vi.mock("./self/store", () => ({}));
vi.mock("./vector-store", () => ({
  vectorsOn: () => true,
  sweepVectors: async (existing: (k: string, ids: string[]) => Promise<Set<string>>, erased: (k: string, ids: string[]) => Promise<unknown>) => {
    h.kinds.push([...(await existing("memory", ["a", "edited"]))], [...(await existing("constructor", ["x"]))]);
    await erased("memory", ["edited"]);
    return 1;
  },
}));
vi.mock("./db", () => {
  const text = (sql: TemplateStringsArray, v: { sql?: string }[]) => sql.reduce((out, s, i) => out + s + (i < v.length ? (v[i]?.sql ?? "?") : ""), "");
  const none = { findMany: async () => [], deleteMany: async () => ({ count: 0 }) };
  return {
    db: {
      personFact: none, person: none, chatUpload: none, coachThread: none, analysis: none, selfTrait: none, user: none,
      $transaction: (all: Promise<unknown>[]) => Promise.all(all),
      $queryRaw: async (sql: TemplateStringsArray, ...v: { sql?: string }[]) => (h.sql.push(text(sql, v)), [{ id: "a" }]),
      $executeRaw: async (sql: TemplateStringsArray, ...v: { sql?: string }[]) => h.sql.push(text(sql, v)),
    },
  };
});
const { purgeExpired } = await import("./purge");

it("an edited memory no longer stands behind its old vector; an unknown kind is left alone", async () => {
  expect(await purgeExpired()).toMatchObject({ vectors: 1, failed: [] });
  expect(h.kinds).toEqual([["a"], ["x"]]);
  expect(h.sql).toHaveLength(2);
  expect(h.sql[0]).toMatch(/FROM "PersonFact" WHERE .*"vectorSpace" IS NOT NULL/);
  expect(h.sql[1]).toMatch(/UPDATE "PersonFact" SET "vectorSpace" = NULL/);
});
