/** Neon Auth's session cookie. Without it nobody is signed in, so the landing page is served as is. */
const SESSION_COOKIE = "__Secure-neon-auth.session_token";
/** Where the check below sends signed-out visitors. Never served: it only tells the two answers apart. */
export const SIGNED_OUT = "/signed-out";

/**
 * Where "/" goes for someone who is signed in, so the page itself can be static. `check` is the same middleware that
 * guards /dashboard, so a session that is good here is good there and an expired one can't bounce between the two.
 * Null: show the landing page.
 */
export async function signedInHome(req: { url: string; cookies: { has(name: string): boolean } }, check: () => Promise<Response>): Promise<Response | null> {
  if (!req.cookies.has(SESSION_COOKIE)) return null;
  const res = await check().catch(() => null);
  if (!res || res.headers.get("location")) return null;
  const headers = new Headers({ location: new URL("/dashboard", req.url).toString() });
  for (const c of res.headers.getSetCookie()) headers.append("set-cookie", c); // a refreshed session travels along
  return new Response(null, { status: 307, headers });
}
