// Embed the stored chats (and their people's timelines) that have no vectors from the embedding server yet (lib/ai/embed.ts), newest people first.
//   npm run embed              embed; run it again after a failure, it goes on where it stopped
//   npm run embed -- --dry-run count what is left, change nothing
// Needs EMBED_URL (and EMBED_KEY), QDRANT_URL (and QDRANT_API_KEY), DATABASE_URL and the ENCRYPTION_KEY the chats were stored with.
import "dotenv/config";
import { meaningOn } from "@/lib/ai/embed";
import { db } from "@/lib/db";
import { embedEpisodes, embedMemories, memoryWork } from "@/lib/memory/episodes";
import { alive } from "@/lib/trash";
import { vectorsReady } from "@/lib/vector-store";

if (!meaningOn()) {
  console.error("embed: set EMBED_URL to an https address first");
  process.exit(1);
}
if (!(await vectorsReady())) {
  console.error("embed: Qdrant holds the vectors; set QDRANT_URL and run `npm run vectors` first");
  process.exit(1);
}
const dry = process.argv.includes("--dry-run");
const chats = await db.chatUpload.findMany({ where: { ...alive, person: { ...alive, user: alive } }, orderBy: { person: { createdAt: "desc" } }, select: { id: true, personId: true } });

let total = 0, failed = false;
for (const [i, { id, personId }] of chats.entries()) {
  const { embedLeft } = await memoryWork(id, null);
  let done = 0;
  // One failure in a row is retried after a pause; a second stops the run: the server is down, not busy.
  for (let tries = 0; !dry; ) {
    try {
      const n = (await embedEpisodes(id, null)) + (await embedMemories(personId, null));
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
  if (!(dry ? embedLeft : done) && !failed) continue;
  console.log(`chat ${i + 1}/${chats.length}: ${dry ? `${embedLeft} sittings to embed` : `${done} sittings and memories embedded`}`);
  if (failed) break;
}
console.log(`${dry ? "Would embed" : "Embedded"} ${total} sittings${dry ? "" : " and memories"}${failed ? ". Stopped early: run it again once the server answers" : ""}`);
await db.$disconnect();
process.exit(failed ? 1 : 0);
