// Embed the stored chats that have no vectors from the embedding server yet (lib/ai/embed.ts), newest people first.
//   npm run embed              embed; run it again after a failure, it goes on where it stopped
//   npm run embed -- --dry-run count what is left, change nothing
// Needs EMBED_URL (and EMBED_KEY), DATABASE_URL and the ENCRYPTION_KEY the chats were stored with.
import "dotenv/config";
import { meaningOn } from "@/lib/ai/embed";
import { db } from "@/lib/db";
import { embedEpisodes, memoryWork } from "@/lib/memory/episodes";
import { alive } from "@/lib/trash";

if (!meaningOn()) {
  console.error("embed: set EMBED_URL to an https address first");
  process.exit(1);
}
const dry = process.argv.includes("--dry-run");
const chats = await db.chatUpload.findMany({ where: { ...alive, person: { ...alive, user: alive } }, orderBy: { person: { createdAt: "desc" } }, select: { id: true } });

let total = 0, failed = false;
for (const [i, { id }] of chats.entries()) {
  const { embedLeft } = await memoryWork(id, null);
  if (!embedLeft) continue;
  let done = 0;
  // One failure in a row is retried after a pause; a second stops the run: the server is down, not busy.
  for (let tries = 0; !dry; ) {
    try {
      const n = await embedEpisodes(id, null);
      if (!n) break;
      done += n;
      tries = 0;
    } catch (e) {
      console.error(`embed: ${(e as Error)?.message}`);
      if (++tries > 1) {
        failed = true;
        break;
      }
      await new Promise((ok) => setTimeout(ok, 5_000));
    }
  }
  total += dry ? embedLeft : done;
  console.log(`chat ${i + 1}/${chats.length}: ${dry ? `${embedLeft} sittings to embed` : `${done} sittings embedded`}`);
  if (failed) break;
}
console.log(`${dry ? "Would embed" : "Embedded"} ${total} sittings${failed ? ". Stopped early: run it again once the server answers" : ""}`);
await db.$disconnect();
process.exit(failed ? 1 : 0);
