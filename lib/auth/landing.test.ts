import { expect, it, vi } from "vitest";
import { signedInHome, SIGNED_OUT } from "./landing";

const req = (...cookies: string[]) => ({ url: "https://b.app/", cookies: { has: (n: string) => cookies.includes(n) } });
const signedIn = "__Secure-neon-auth.session_token";

it("no cookie: the landing page, without asking the auth server", async () => {
  const check = vi.fn();
  expect(await signedInHome(req(), check)).toBeNull();
  expect(check).not.toHaveBeenCalled();
});

it("a good session goes to the dashboard and keeps its refreshed cookie", async () => {
  const res = await signedInHome(req(signedIn), async () => new Response(null, { headers: { "set-cookie": "a=1" } }));
  expect(res?.status).toBe(307);
  expect(res?.headers.get("location")).toBe("https://b.app/dashboard");
  expect(res?.headers.getSetCookie()).toEqual(["a=1"]);
});

it("an expired session, or an auth server that is down, stays on the landing page (no loop)", async () => {
  expect(await signedInHome(req(signedIn), async () => new Response(null, { status: 307, headers: { location: `https://b.app${SIGNED_OUT}` } }))).toBeNull();
  expect(await signedInHome(req(signedIn), () => Promise.reject(new Error("down")))).toBeNull();
});
