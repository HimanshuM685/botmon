import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { embedMeaning, MEANING_DIMS } = await import("./embed");

const fetched = vi.fn();
/** A server giving each text a full-size vector, unless told otherwise. */
const answer = (vectors: (input: string[]) => number[][]) =>
  fetched.mockImplementation(async (_url: string, init: RequestInit) => {
    const { input } = JSON.parse(String(init.body)) as { input: string[] };
    return Response.json({ data: vectors(input).map((embedding, index) => ({ index, embedding })), usage: { prompt_tokens: 1 } });
  });
const full = (n = 1024) => Array.from({ length: n }, (_, i) => i);
const sent = () => JSON.parse(String(fetched.mock.calls[0][1].body));

beforeEach(() => {
  vi.stubGlobal("fetch", fetched);
  vi.stubEnv("EMBED_URL", "https://embed.test/v1");
  vi.stubEnv("EMBED_KEY", "secret");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  answer((input) => input.map(() => full()));
});
afterEach(() => {
  fetched.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("does nothing without a server", async () => {
  vi.stubEnv("EMBED_URL", "");
  expect(await embedMeaning(["hi"])).toBeNull();
  expect(fetched).not.toHaveBeenCalled();
});

it.each([
  ["https://embed.test/v1", true],
  ["http://localhost:8080/v1", true],
  ["http://embed.railway.internal:80/v1", true],
  ["http://embed.test/v1", false],
  ["http://localhost.evil.test/v1", false],
  ["embed.test/v1", false],
])("chat text may go to %s: %s", async (url, ok) => {
  vi.stubEnv("EMBED_URL", url);
  await embedMeaning(["hi"]);
  expect(fetched).toHaveBeenCalledTimes(ok ? 1 : 0);
});

it("sends stored text as it is, with the key, and keeps the first 512 numbers", async () => {
  const out = await embedMeaning(["Riya: i love wonton", "Me: ok"]);
  expect(fetched.mock.calls[0][0]).toBe("https://embed.test/v1/embeddings");
  expect(new Headers(fetched.mock.calls[0][1].headers).get("authorization")).toBe("Bearer secret");
  expect(sent().input).toEqual(["Riya: i love wonton", "Me: ok"]);
  expect(sent().dimensions).toBeUndefined(); // vLLM refuses it for this model
  expect(out).toEqual([full(MEANING_DIMS), full(MEANING_DIMS)]);
});

it("phrases a question as an instruction", async () => {
  await embedMeaning(["what food does she like"], { query: true });
  expect(sent().input).toEqual(["Instruct: Find chat moments about this\nQuery:what food does she like"]);
});

it.each([
  ["a vector missing", () => [full()], /Expected 2 embeddings/],
  ["vectors too small", (input: string[]) => input.map(() => full(256)), /too short/],
])("refuses an answer with %s: null, or thrown when strict", async (_, vectors, why) => {
  answer(vectors);
  expect(await embedMeaning(["a", "b"])).toBeNull();
  await expect(embedMeaning(["a", "b"], { strict: true })).rejects.toThrow(why);
});

it("gives up when the caller's time is over", async () => {
  fetched.mockImplementation((_url: string, init: RequestInit) => new Promise((_, no) => init.signal!.addEventListener("abort", () => no(init.signal!.reason))));
  expect(await embedMeaning(["a"], { query: true, signal: AbortSignal.timeout(20) })).toBeNull();
});
