import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth/neon";
import { signedInHome, SIGNED_OUT } from "@/lib/auth/landing";

const guard = auth.middleware({
  loginUrl: "/",
  publicRoutes: ["/", "/privacy"],
});
const session = auth.middleware({ loginUrl: SIGNED_OUT });

export default async function proxy(req: NextRequest) {
  return (req.nextUrl.pathname === "/" && (await signedInHome(req, () => session(req)))) || guard(req);
}

export const config = {
  // API routes check the session themselves and answer 401 JSON. Icons and the share image are public.
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|icon.svg|opengraph-image).*)"],
};
