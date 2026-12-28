/**
 * Where the background read's job token is sent. Null: this deployment has no address that can be trusted, so nothing
 * is sent. A forged Host or X-Forwarded-Host would otherwise get the server to post a valid token anywhere.
 *
 * `requested` is the request's own origin, used only where a client can't choose it: in development, on Vercel (it sets
 * both headers itself), and for this site's own Netlify previews. Netlify functions get URL and SITE_NAME but not
 * CONTEXT or DEPLOY_PRIME_URL, which exist only while building. Any other host needs APP_URL.
 */
export function appOrigin(requested: string, env: Record<string, string | undefined> = process.env): string | null {
  if (env.APP_URL) return env.APP_URL.replace(/\/+$/, "");
  if (env.NODE_ENV !== "production" || env.VERCEL) return requested;
  if (env.SITE_NAME && URL.canParse(requested)) {
    const { protocol, host } = new URL(requested);
    if (protocol === "https:" && host.endsWith(`--${env.SITE_NAME}.netlify.app`)) return requested;
  }
  return env.URL?.replace(/\/+$/, "") || null;
}
