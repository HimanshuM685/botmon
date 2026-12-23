import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Which vectors a recall searches: the server's once they cover the chat as well as the older ones, words always. */

const h = vi.hoisted(() => ({ now: 0, before: 0, searched: [] as string[], server: true }));
const line = (id: string) => ({ id, cipher: JSON.stringify([{ sender: "Riya", text: `line of ${id}`, ts: Date.UTC(2026, 10, 1) }]) });

vi.mock("server-only", () => ({}));
vi.mock("../crypto", () => ({ decrypt: (s: string) => s, encrypt: (s: string) => s }));
vi.mock("../graph/vectors", () => ({ embed: vi.fn(async () => [[1, 2]]) }));
vi.mock("../graph-store", () => ({}));
vi.mock("../ai/embed", () => ({ MEANING_MODEL: "fixed", meaningOn: () => h.server, embedMeaning: vi.fn(async () => [[3, 4]]) }));
vi.mock("../db", () => ({
  db: {
    chatUpload: { findFirst: async () => ({ id: "c1" }) },
    chatEpisode: { findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.map(line) },
    $queryRaw: async (sql: TemplateStringsArray) => {
      const text = sql.join("?");
      if (text.includes("FILTER")) return [{ now: h.now, before: h.before }];
      if (text.includes('"PersonFact"')) return [];
      const kind = text.includes("halfvec") ? "server" : text.includes("::vector") ? "key" : "words";
      h.searched.push(kind);
      return [{ id: kind }];
    },
  },
}));

const { recallMemory } = await import("./recall");
const { embedMeaning } = await import("../ai/embed");
const gemini = { provider: "GEMINI" as const, apiKey: "k" }, groq = { provider: "GROQ" as const, apiKey: "k" };
const recall = async (key: typeof gemini | typeof groq | null) => {
  const text = await recallMemory("p1", "what food does she like", key, 0);
  return { text, searched: [...h.searched].sort() };
};

beforeEach(() => Object.assign(h, { now: 0, before: 0, searched: [], server: true }));
afterEach(() => vi.clearAllMocks());

it("no server: the key's vectors, as before; a key that can't embed searches words", async () => {
  h.server = false;
  expect((await recall(gemini)).searched).toEqual(["key", "words"]);
  h.searched = [];
  expect((await recall(groq)).searched).toEqual(["words"]);
});

it("the older vectors until the server's cover as many sittings", async () => {
  Object.assign(h, { now: 9, before: 10 });
  expect((await recall(gemini)).searched).toEqual(["key", "words"]);
  Object.assign(h, { now: 10, searched: [] });
  expect((await recall(gemini)).searched).toEqual(["server", "words"]);
});

it("with a server, keys that can't embed and no key at all search by meaning too", async () => {
  h.now = 1;
  expect((await recall(groq)).searched).toEqual(["server", "words"]);
  h.searched = [];
  const { text, searched } = await recall(null);
  expect(searched).toEqual(["server", "words"]);
  expect(text).toContain("by meaning and words");
});

it("server down: words still answer", async () => {
  h.now = 1;
  vi.mocked(embedMeaning).mockResolvedValueOnce(null);
  const { text, searched } = await recall(groq);
  expect(searched).toEqual(["words"]);
  expect(text).toContain("line of words");
});
