import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Which vectors a recall searches (every space that holds some), for whom, and that words always answer. */

const h = vi.hoisted(() => ({ server: [] as string[], own: [] as string[], words: 0, on: true, embedder: true, hits: null as null | ((kind: string, space: string) => string[]), searches: [] as { where: unknown; space: string }[], facts: [] as unknown[] }));
const line = (id: string) => ({ id, cipher: JSON.stringify([{ sender: "Riya", text: `line of ${id}`, ts: Date.UTC(2026, 10, 1) }]) });
const fact = (id: string) => ({ id, text: `fact ${id}`, kind: "FACT", happenedAt: null, saidAt: null, mentions: 1 });

vi.mock("server-only", () => ({}));
vi.mock("../crypto", () => ({ decrypt: (s: string) => s, encrypt: (s: string) => s }));
vi.mock("../graph/vectors", () => ({ embed: vi.fn(async () => [[1, 2]]) }));
vi.mock("../graph-store", () => ({}));
vi.mock("../ai/embed", () => ({ MEANING_MODEL: "fixed", MEANING_DIMS: 2, meaningOn: () => h.embedder, embedMeaning: vi.fn(async () => [[3, 4]]) }));
vi.mock("../vector-store", () => ({
  vectorsOn: () => h.on,
  spaceName: (model: string, dims: number) => `${model}-${dims}`,
  searchVectors: vi.fn(async (where: { kind: string }, space: string) => {
    h.searches.push({ where, space });
    return h.hits?.(where.kind, space) ?? [`${where.kind}-gone`, `${where.kind}-hit`];
  }),
}));
const present = (where: { id: { in: string[] } }) => where.id.in.filter((id) => !id.endsWith("-gone"));
vi.mock("../db", () => ({
  db: {
    chatUpload: { findFirst: async () => ({ id: "c1" }) },
    chatEpisode: { findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => present(where).map(line)) },
    personFact: { findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => present(where).map(fact)) },
    $queryRaw: async (sql: TemplateStringsArray, ...v: unknown[]) => {
      const text = sql.join("?");
      // h.server and h.own: the kinds of row each space holds.
      if (text.includes("DISTINCT")) return [...h.server.map((kind) => ({ kind, space: "fixed-2" })), ...h.own.map((kind) => ({ kind, space: "gemini-embedding-001-256" }))].filter((r) => (v[1] as string[]).includes(r.space));
      if (text.includes('"PersonFact"')) return h.facts;
      h.words++;
      return [{ id: "words" }];
    },
  },
}));

const { recallMemory } = await import("./recall");
const { embedMeaning } = await import("../ai/embed");
const { embed } = await import("../graph/vectors");
const { searchVectors } = await import("../vector-store");
const { db } = await import("../db");
const gemini = { provider: "GEMINI" as const, apiKey: "k" }, groq = { provider: "GROQ" as const, apiKey: "k" };
const both = ["sitting", "memory"];
const recall = async (key: typeof gemini | typeof groq | null) => {
  h.searches = [];
  const text = await recallMemory("u1", "p1", "what food does she like", key, 0);
  return { text, spaces: [...new Set(h.searches.map((s) => s.space))] };
};

beforeEach(() => {
  Object.assign(h, { server: [], own: [], words: 0, on: true, embedder: true, facts: [], hits: null });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.clearAllMocks());

it("no embedding server: the key's vectors; a key that can't embed searches words", async () => {
  Object.assign(h, { embedder: false, own: both });
  expect((await recall(gemini)).spaces).toEqual(["gemini-embedding-001-256"]);
  expect((await recall(groq)).spaces).toEqual([]);
  expect(h.words).toBe(2);
});

it("while rows move to the server, both spaces are searched, each only for the kinds it holds", async () => {
  // The memories have moved, the sittings have not: neither may go missing.
  Object.assign(h, { server: ["memory"], own: ["sitting"], hits: (kind: string, space: string) => [`${kind}-in-${space}`] });
  const { text } = await recall(gemini);
  expect(h.searches.map((s) => [(s.where as { kind: string }).kind, s.space])).toEqual(expect.arrayContaining([["memory", "fixed-2"], ["sitting", "gemini-embedding-001-256"]]));
  expect(h.searches).toHaveLength(2);
  expect(text).toContain("line of sitting-in-gemini");
  // Half of the sittings moved: both halves are found.
  Object.assign(h, { server: both, own: ["sitting"] });
  const half = (await recall(gemini)).text;
  expect(half).toContain("line of sitting-in-fixed-2");
  expect(half).toContain("line of sitting-in-gemini");
});

it("one space failing doesn't lose the other", async () => {
  Object.assign(h, { server: both, own: both });
  vi.mocked(embedMeaning).mockResolvedValueOnce(null);
  expect((await recall(gemini)).text).toContain("line of sitting-hit");
});

it("memories with the asked words are never pushed out by close ones", async () => {
  Object.assign(h, { server: both, facts: Array.from({ length: 12 }, (_, i) => ({ ...fact(`w${i}`), text: `food number ${i}` })), hits: (kind: string) => Array.from({ length: 40 }, (_, i) => `${kind}-${i}`) });
  const { text } = await recall(gemini);
  expect(text.match(/food number/g)).toHaveLength(12);
  expect(text.match(/fact memory-/g)).toHaveLength(4);
});

it("deleted memories don't use up the places of live ones; an edited one's old vector doesn't count", async () => {
  Object.assign(h, { server: both, hits: (kind: string) => [...Array.from({ length: 20 }, (_, i) => `${i}-gone`), `${kind}-live`] });
  expect((await recall(gemini)).text).toContain("fact memory-live");
  expect(vi.mocked(searchVectors).mock.calls.find(([w]) => w.kind === "memory")![3].limit).toBeGreaterThan(20);
  expect(vi.mocked(db.personFact.findMany).mock.calls[0][0]).toMatchObject({ where: { vectorSpace: { not: null } } });
});

it("with a server, keys that can't embed and no key at all search by meaning too", async () => {
  h.server = both;
  expect((await recall(groq)).spaces).toEqual(["fixed-2"]);
  const { text, spaces } = await recall(null);
  expect(spaces).toEqual(["fixed-2"]);
  expect(text).toContain("by meaning and words");
});

it("searches the asker's own sittings and memories, and finds a memory no word matched", async () => {
  h.server = both;
  const { text } = await recall(gemini);
  expect(h.searches.map((s) => s.where)).toEqual([{ userId: "u1", kind: "sitting", scope: "c1" }, { userId: "u1", kind: "memory", scope: "p1" }]);
  expect(text).toContain("fact memory-hit");
  expect(text).toContain("line of sitting-hit");
});

it("a hit is only a pointer: rows are loaded within the person and chat, alive, and missing ones dropped", async () => {
  h.server = both;
  const { text } = await recall(gemini);
  expect(text).not.toContain("gone");
  expect(vi.mocked(db.chatEpisode.findMany).mock.calls[0][0]).toMatchObject({ where: { chatId: "c1" } });
  expect(vi.mocked(db.personFact.findMany).mock.calls[0][0]).toMatchObject({ where: { personId: "p1", deletedAt: null } });
});

it("a memory found both ways is told once", async () => {
  Object.assign(h, { server: both, facts: [{ ...fact("memory-hit"), text: "likes food" }] });
  const { text } = await recall(gemini);
  expect(text.match(/likes food/g)).toHaveLength(1);
});

it.each([
  ["Qdrant is down", () => vi.mocked(searchVectors).mockRejectedValueOnce(new Error("fetch failed"))],
  ["the embedding server is down", () => vi.mocked(embedMeaning).mockResolvedValueOnce(null)],
  ["Qdrant isn't set up", () => void (h.on = false)],
])("%s: words still answer", async (_what, breakIt) => {
  h.server = both;
  breakIt();
  const { text } = await recall(groq);
  expect(text).toContain("line of words");
  expect(text).toContain("(by words)");
});

it("nothing indexed yet: no AI call is spent on the question", async () => {
  await recall(gemini);
  expect(embed).not.toHaveBeenCalled();
  expect(embedMeaning).not.toHaveBeenCalled();
});
