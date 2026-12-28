import { expect, it } from "vitest";
import { appOrigin } from "./origin";

const forged = "https://evil.example";
const prod = { NODE_ENV: "production" };

it("a self-hosted deployment never sends the job token to the address a request claims", () => {
  expect(appOrigin(forged, prod)).toBeNull();
  expect(appOrigin(forged, { ...prod, APP_URL: "https://botmon.example/" })).toBe("https://botmon.example");
});

it("Netlify: the site's own previews call themselves, everything else goes to the site's URL", () => {
  const netlify = { ...prod, SITE_NAME: "botmon", URL: "https://botmon.example" };
  expect(appOrigin("https://deploy-preview-1--botmon.netlify.app", netlify)).toBe("https://deploy-preview-1--botmon.netlify.app");
  for (const bad of [forged, "https://x--botmon.netlify.app.evil.example", "https://x--other.netlify.app", "http://x--botmon.netlify.app", "https://x--botmon.netlify.app:8443", "http://null", "nonsense"])
    expect(appOrigin(bad, netlify)).toBe("https://botmon.example");
});

it("Vercel and development use the request's own origin", () => {
  expect(appOrigin("https://pr-1.vercel.app", { ...prod, VERCEL: "1" })).toBe("https://pr-1.vercel.app");
  expect(appOrigin("http://localhost:3000", { NODE_ENV: "development" })).toBe("http://localhost:3000");
});
