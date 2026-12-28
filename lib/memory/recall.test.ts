import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Which vectors a recall searches (the server's once they cover as much as the key's), for whom, and that words always answer. */

const h = vi.hoisted(() => ({ server: 0, own: 0, words: 0, on: true, embedder: true, gone: [] as string[], searches: [] as { where: unknown; space: string }[], facts: [] as unknown[] }));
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
    return [`${where.kind}-gone`, `${where.kind}-hit`];
  }),
}));
const present = (where: { id: { in: string[] } }) => where.id.in.filter((id) => !id.endsWith("-gone"));
vi.mock("../db", () => ({
  db: {
    chatUpload: { findFirst: async () => ({ id: "c1" }) },
    chatEpisode: { findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => present(where).map(line)) },
    personFact: { findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) => present(where).map(fact)) },
    $queryRaw: async (sql: TemplateStringsArray) => {
      const text = sql.join("?");
      if (text.includes("FILTER")) return [{ server: h.server, own: h.own }];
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
const recall = async (key: typeof gemini | typeof groq | null) => {
  h.searches = [];
  const text = await recallMemory("u1", "p1", "what food does she like", key, 0);
  return { text, spaces: [...new Set(h.searches.map((s) => s.space))] };
};

beforeEach(() => {
  Object.assign(h, { server: 0, own: 0, words: 0, on: true, embedder: true, facts: [] });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => vi.clearAllMocks());

it("no embedding server: the key's vectors; a key that can't embed searches words", async () => {
  Object.assign(h, { embedder: false, own: 5 });
  expect((await recall(gemini)).spaces).toEqual(["gemini-embedding-001-256"]);
  h.own = 0;
  expect((await recall(groq)).spaces).toEqual([]);
  expect(h.words).toBe(2);
});

it("the key's vectors until the server's cover as much", async () => {
  Object.assign(h, { server: 9, own: 10 });
  expect((await recall(gemini)).spaces).toEqual(["gemini-embedding-001-256"]);
  h.server = 10;
  expect((await recall(gemini)).spaces).toEqual(["fixed-2"]);
});

it("with a server, keys that can't embed and no key at all search by meaning too", async () => {
  h.server = 1;
  expect((await recall(groq)).spaces).toEqual(["fixed-2"]);
  const { text, spaces } = await recall(null);
  expect(spaces).toEqual(["fixed-2"]);
  expect(text).toContain("by meaning and words");
});

it("searches the asker's own sittings and memories, and finds a memory no word matched", async () => {
  h.server = 1;
  const { text } = await recall(gemini);
  expect(h.searches.map((s) => s.where)).toEqual([{ userId: "u1", kind: "sitting", scope: "c1" }, { userId: "u1", kind: "memory", scope: "p1" }]);
  expect(text).toContain("fact memory-hit");
  expect(text).toContain("line of sitting-hit");
});

it("a hit is only a pointer: rows are loaded within the person and chat, alive, and missing ones dropped", async () => {
  h.server = 1;
  const { text } = await recall(gemini);
  expect(text).not.toContain("gone");
  expect(vi.mocked(db.chatEpisode.findMany).mock.calls[0][0]).toMatchObject({ where: { chatId: "c1" } });
  expect(vi.mocked(db.personFact.findMany).mock.calls[0][0]).toMatchObject({ where: { personId: "p1", deletedAt: null } });
});

it("a memory found both ways is told once", async () => {
  Object.assign(h, { server: 1, facts: [{ ...fact("memory-hit"), text: "likes food" }] });
  const { text } = await recall(gemini);
  expect(text.match(/likes food/g)).toHaveLength(1);
});

it.each([
  ["Qdrant is down", () => vi.mocked(searchVectors).mockRejectedValueOnce(new Error("fetch failed"))],
  ["the embedding server is down", () => vi.mocked(embedMeaning).mockResolvedValueOnce(null)],
  ["Qdrant isn't set up", () => void (h.on = false)],
])("%s: words still answer", async (_what, breakIt) => {
  h.server = 1;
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
