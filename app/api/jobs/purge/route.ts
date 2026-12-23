import { timingSafeEqual } from "node:crypto";
import { purgeExpired } from "@/lib/purge";

export const maxDuration = 300;

/** Daily (vercel.json): erase what has been in the trash for over 30 days, as the privacy page promises. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) console.error("purge: CRON_SECRET is not set, so nothing is erased");
  const want = Buffer.from(`Bearer ${secret}`), got = Buffer.from(req.headers.get("authorization") ?? "");
  if (!secret || got.length !== want.length || !timingSafeEqual(got, want)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { failed, ...erased } = await purgeExpired();
  console.info("purge:", JSON.stringify({ ...erased, failed: failed.length }));
  return Response.json({ ...erased, failed: failed.length }, { status: failed.length ? 500 : 200 });
}
