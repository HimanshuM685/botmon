import { beforeEach, expect, it, vi } from "vitest";

/** What a background run does when embedding is slow or fails: the hourly runs and the user's profile must not pay for it. */

const h = vi.hoisted(() => ({ log: [] as string[], release: {} as Record<string, unknown>, embedFails: false }));
vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: () => undefined }));
vi.mock("../crypto", () => ({ encrypt: (s: string) => s }));
vi.mock("../data", () => ({ currentChat: () => ({}), getActiveKey: async () => null, chatMessages: async () => [] }));
vi.mock("../ai/cheap", () => ({ cheapAsk: () => async () => ({ items: [] }) }));
vi.mock("../graph-store", () => ({ linkMemories: vi.fn(), loadGraphRows: async () => ({ nodes: [], edges: [] }), mergeNodes: vi.fn(), syncGraph: vi.fn() }));
vi.mock("../self/store", () => ({ promoteMeEdges: async () => h.log.push("promote") }));
vi.mock("../self/job", () => ({ consolidateSelf: vi.fn() }));
vi.mock("../vector-store", () => ({ vectorsReady: async () => true }));
vi.mock("./vectors", () => ({ labelSpace: () => "s", unindexedNodes: () => ({ unnamed: true }), embedMissing: async () => { h.log.push("names"); if (h.embedFails) throw new Error("quota"); } }));
vi.mock("../memory/episodes", () => ({ textSpace: () => "s", unindexedMemories: () => ({ unsaid: true }), embedMemories: async (_p: string, _k: unknown, deadline: number) => void h.log.push(`memories ${deadline - Date.now() <= 20_000}`) }));
vi.mock("../db", () => ({
  db: {
    person: { findUnique: async () => ({ userId: "u1", graphFactsAt: new Date(), graphThroughAt: new Date() }), update: async ({ data }: { data: Record<string, unknown> }) => { if ("graphLockUntil" in data) h.release = data; } },
    personFact: { count: async ({ where }: { where: object }) => ("unsaid" in where ? 5 : 0), findMany: async () => [] },
    memoryNode: { count: async () => 0, findMany: async () => [], updateMany: async () => undefined },
    memoryEdge: { count: async () => 0, findMany: async () => [] },
    chatUpload: { findFirst: async () => null },
    $executeRaw: async () => 1,
  },
}));
const { runGraphJob } = await import("./job");
const run = () => runGraphJob({ id: "p1", name: "Riya" }, { provider: "GEMINI", model: "m", apiKey: "k" });
beforeEach(() => {
  Object.assign(h, { log: [], release: {}, embedFails: false });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

it("the user's profile comes before the slow embedding", async () => {
  await run();
  expect(h.log).toEqual(["promote", "names", "memories true"]);
  expect(h.release).toEqual({ graphLockUntil: null });
});

it("a run that only failed to embed is given back; memories are tried even when names fail", async () => {
  h.embedFails = true;
  await run();
  expect(h.log).toEqual(["promote", "names", "memories true"]);
  expect(h.release).toEqual({ graphLockUntil: null, graphRuns: { decrement: 1 } });
});
