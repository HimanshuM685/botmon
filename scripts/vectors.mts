// Set up Qdrant for this database (lib/vector-store.ts) and copy in the vectors still in Postgres. No AI calls.
//   npm run vectors               create what is missing, copy what isn't there yet; safe to repeat
//   npm run vectors -- --dry-run  count, change nothing
//   npm run vectors -- --rebuild  forget what is indexed first (a cluster was lost or wiped): copied or embedded again
// Needs QDRANT_URL, QDRANT_API_KEY and DATABASE_URL, with migrations applied.
import "dotenv/config";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { MEANING_MODEL, meaningOn } from "@/lib/ai/embed";
import { collectionName, ensureCollection, hasCollection, isSpace, otherCollections, spaceName, upsertVectors, vectorsOn, type Kind } from "@/lib/vector-store";

if (!vectorsOn()) {
  console.error("vectors: set QDRANT_URL to an https address first");
  process.exit(1);
}
if (process.env.QDRANT_URL!.startsWith("https:") && !process.env.QDRANT_API_KEY) {
  console.error("vectors: QDRANT_API_KEY is missing from .env; Qdrant Cloud refuses requests without it (403 Forbidden)");
  process.exit(1);
}
const dry = process.argv.includes("--dry-run");
const TABLES = ["ChatEpisode", "MemoryNode", "PersonFact"].map((t) => Prisma.raw(`"${t}"`));
console.log(`Collection ${collectionName()}, database ${new URL(process.env.DATABASE_URL!).hostname}`);

if (!dry) {
  // A new collection is empty, whatever the rows say. Before it is made, not after: if making it fails halfway, the
  // next run finds it there and would leave the rows marked as indexed.
  if (!(await hasCollection()) || process.argv.includes("--rebuild"))
    for (const t of TABLES) await db.$executeRaw`UPDATE ${t} SET "vectorSpace" = NULL WHERE "vectorSpace" IS NOT NULL`;
  console.log((await ensureCollection()) ? "Created" : "Already there");
}

type Row = { id: string; userId: string; scope: string; model: string; vector: string };
const PAGE = 500;
/** With the embedding server off, a sitting that also has a vector of its user's key keeps that one: it is what recall can search. */
const server = meaningOn();
const useServer = Prisma.sql`(e."meaning" IS NOT NULL AND (${server}::boolean OR e."embedding" IS NULL OR e."embedModel" IS NULL))`;
/** The older vectors of one column, a page at a time in id order. */
const SOURCES: { kind: Kind; page: (after: string) => Promise<Row[]> }[] = [
  {
    // The embedding server's where it is on, else the user's key's.
    kind: "sitting",
    page: (after) => db.$queryRaw<Row[]>`
      SELECT e."id", p."userId", e."chatId" AS "scope",
        CASE WHEN ${useServer} THEN ${MEANING_MODEL} ELSE e."embedModel" END AS "model",
        CASE WHEN ${useServer} THEN e."meaning"::text ELSE e."embedding"::text END AS "vector"
      FROM "ChatEpisode" e JOIN "ChatUpload" c ON c."id" = e."chatId" JOIN "Person" p ON p."id" = c."personId"
      WHERE e."id" > ${after} AND e."vectorSpace" IS NULL AND (e."meaning" IS NOT NULL OR (e."embedding" IS NOT NULL AND e."embedModel" IS NOT NULL))
      ORDER BY e."id" LIMIT ${PAGE}`,
  },
  {
    kind: "node",
    page: (after) => db.$queryRaw<Row[]>`
      SELECT n."id", p."userId", n."personId" AS "scope", n."embedModel" AS "model", n."embedding"::text AS "vector"
      FROM "MemoryNode" n JOIN "Person" p ON p."id" = n."personId"
      WHERE n."id" > ${after} AND n."vectorSpace" IS NULL AND n."embedding" IS NOT NULL AND n."embedModel" IS NOT NULL
      ORDER BY n."id" LIMIT ${PAGE}`,
  },
];

for (const { kind, page } of SOURCES) {
  let copied = 0, skipped = 0;
  for (let rows = await page(""); rows.length; rows = await page(rows.at(-1)!.id)) {
    const groups = Map.groupBy(
      rows.map((r) => ({ ...r, vector: JSON.parse(r.vector) as number[] })),
      (r) => JSON.stringify([r.userId, r.scope, spaceName(r.model, r.vector.length)]),
    );
    for (const [group, points] of groups) {
      const [userId, scope, space] = JSON.parse(group) as string[];
      // A model botmon no longer uses: left out, embedded again by the background job.
      if (!isSpace(space)) {
        skipped += points.length;
        continue;
      }
      if (!dry) {
        await upsertVectors({ userId, kind, scope }, space, points);
        const ids = points.map((r) => r.id);
        await db.$executeRaw`UPDATE ${kind === "node" ? TABLES[1] : TABLES[0]} SET "vectorSpace" = ${space} WHERE "id" = ANY(${ids}::text[])`;
      }
      copied += points.length;
    }
  }
  console.log(`${kind}s: ${copied} ${dry ? "to copy" : "copied"}${skipped ? `, ${skipped} of an older model left to be embedded again` : ""}`);
}
// A key limited to one collection may not list them: that is fine.
const others = await otherCollections().catch(() => []);
if (others.length) console.log(`Other botmon collections on this cluster: ${others.join(", ")}. If one belonged to a database you moved away from, delete it in the Qdrant console: nothing cleans it up. Another environment may still use it, so check first.`);
console.log("Rows without a vector get one in the background: names and memories after the next coach message or read, sittings with the chat's next read.");
await db.$disconnect();
