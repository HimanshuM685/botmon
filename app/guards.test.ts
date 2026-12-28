import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { isId } from "@/lib/ids";

/**
 * Every way into the app checks who is asking. The database has no row-level security, so an entry point that forgets
 * would expose everyone's data: a new one fails here until it has its check.
 */
const root = import.meta.dirname;
const read = (p: string) => readFileSync(join(root, p), "utf8");
const files = (name: string) => readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(name)).map((f) => f.replaceAll("\\", "/"));

const actions = read("actions.ts").split(/^(?=export async function )/m).slice(1).map((src) => ({
  name: src.match(/function (\w+)/)![1],
  params: src.slice(src.indexOf("(") + 1, src.indexOf(")")),
  body: src.slice(src.indexOf("{\n") + 2),
}));

it("every server action signs the user in before anything else", () => {
  expect(actions.length).toBeGreaterThan(15);
  // A deleted account restores itself: requireUser would send it away, so it reads its own session.
  for (const a of actions) expect(a.body.trimStart(), a.name).toMatch(a.name === "restoreAccount" ? /^const \{ data \} = await getSession\(\);/ : /^(const user = )?await requireUser\(\);/);
});

it("every id an action takes is checked to be a plain string", () => {
  const ids = actions.flatMap((a) => [...a.params.matchAll(/\b(id|\w+Id): string/g)].map((m) => ({ ...a, id: m[1] })));
  expect(ids.length).toBeGreaterThan(10);
  for (const { name, body, id } of ids) expect(body.split("\n").slice(0, 2).join("\n"), `${name}(${id})`).toContain(`!isId(${id})`);
});

it("every API route checks the session, or the secret it is called with", () => {
  const own: Record<string, RegExp> = {
    "api/auth/[...path]/route.ts": /auth\.handler\(/, // Neon Auth itself
    "api/sign-out/route.ts": /./, // only clears the caller's own cookies
    "api/jobs/purge/route.ts": /timingSafeEqual\(got, want\)\) return Response\.json\(\{ error: "Unauthorized" \}/,
    "api/jobs/read/route.ts": /!isId\(chatId\) \|\| !validToken\(/,
    "api/people/[id]/coach/route.ts": /await beginTurn\(req/, // getUserId and getPerson, lib/ai/turn.ts
  };
  const routes = files("route.ts").filter((f) => f.startsWith("api/"));
  expect(routes.length).toBeGreaterThan(8);
  for (const f of routes) expect(read(f), f).toMatch(own[f] ?? /if \(!userId\) return Response\.json\(\{ error: "Not signed in" \}, \{ status: 401 \}\)/);
  // One person's routes also check whose person it is.
  for (const f of routes.filter((r) => r.startsWith("api/people/") && !own[r])) expect(read(f), f).toContain("await getPerson(userId,");
});

it("every signed-in page checks the session, and a person's pages whose person it is", () => {
  const pages = files("page.tsx").filter((f) => f.startsWith("(app)/"));
  expect(pages.length).toBeGreaterThan(6);
  for (const f of pages) expect(read(f), f).toContain("await requireUser()");
  for (const f of pages.filter((p) => p.includes("people/[id]"))) expect(read(f), f).toContain("await getPerson(user.id,");
});

it("isId takes ids and nothing Prisma could read as a filter", () => {
  for (const ok of ["cmhz0abcd0000xyz", crypto.randomUUID(), "msg-abcdefgh12345678"]) expect(isId(ok)).toBe(true);
  for (const bad of ["", "x".repeat(65), null, undefined, 5, ["a"], { not: "" }, { contains: "a" }]) expect(isId(bad)).toBe(false);
});
