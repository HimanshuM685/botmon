/**
 * May user data be sent to this address? https, or http to this machine or a private `.internal` host. Anything else
 * counts as unset, so nothing ever crosses the internet unencrypted.
 */
export function safeUrl(name: string, raw: string | undefined): string | null {
  if (!raw) return null;
  const url = URL.canParse(raw) ? new URL(raw) : null;
  if (url?.protocol === "https:" || (url?.protocol === "http:" && /^(localhost|127\.0\.0\.1|\[::1\]|.+\.internal)$/.test(url.hostname))) return raw;
  console.error(`${name} is ignored: it must be an https address`);
  return null;
}
