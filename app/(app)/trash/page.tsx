import { requireUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { daysLeft, purgeCutoff, TRASH_DAYS } from "@/lib/trash";
import { TrashList } from "@/components/trash-list";

export const metadata = { title: "Trash" };

type Row = { kind: "person" | "chat" | "analysis" | "thread" | "fact" | "trait"; id: string; label: string; at?: string; sub: string; deletedAt: Date; final?: boolean };

export default async function Trash() {
  const user = await requireUser();
  // Past-window items wait for the next `npm run purge`; just don't list them.
  const deleted = { not: null, gte: purgeCutoff() };
  const mine = { person: { userId: user.id } };
  const [people, chats, analyses, threads, facts, traits] = await Promise.all([
    db.person.findMany({ where: { userId: user.id, deletedAt: deleted }, select: { id: true, name: true, deletedAt: true } }),
    db.chatUpload.findMany({ where: { ...mine, deletedAt: deleted }, select: { id: true, msgCount: true, lastAt: true, deletedAt: true, person: { select: { name: true } } } }),
    db.analysis.findMany({ where: { ...mine, deletedAt: deleted }, select: { id: true, createdAt: true, deletedAt: true, person: { select: { name: true } } } }),
    db.coachThread.findMany({ where: { OR: [mine, { userId: user.id }], deletedAt: deleted }, select: { id: true, title: true, mode: true, deletedAt: true, person: { select: { name: true } } } }),
    db.personFact.findMany({ where: { ...mine, deletedAt: deleted }, select: { id: true, text: true, deletedAt: true, person: { select: { name: true } } } }),
    db.selfTrait.findMany({ where: { userId: user.id, deletedAt: deleted }, select: { id: true, text: true, deletedAt: true } }),
  ]);

  const rows: Row[] = [
    ...people.map((p) => ({ kind: "person" as const, id: p.id, label: p.name, sub: "Person, with all their chats, reads, coach talks and timeline", deletedAt: p.deletedAt! })),
    ...chats.map((c) => ({ kind: "chat" as const, id: c.id, label: `${c.msgCount.toLocaleString()} messages up to`, at: c.lastAt.toISOString(), sub: `Chat · ${c.person.name}`, deletedAt: c.deletedAt! })),
    ...analyses.map((a) => ({ kind: "analysis" as const, id: a.id, label: "Read from", at: a.createdAt.toISOString(), sub: `Read · ${a.person.name}`, deletedAt: a.deletedAt! })),
    ...threads.map((t) => ({ kind: "thread" as const, id: t.id, label: t.title, final: t.mode === "rehearsal", sub: t.mode === "rehearsal" ? `Practice (removed)${t.person ? ` · ${t.person.name}` : ""}` : t.person ? `Coach conversation · ${t.person.name}` : "Coach me conversation", deletedAt: t.deletedAt! })),
    ...traits.map((t) => ({ kind: "trait" as const, id: t.id, label: t.text, sub: "About you", deletedAt: t.deletedAt! })),
    ...facts.map((f) => ({ kind: "fact" as const, id: f.id, label: f.text, sub: `Timeline · ${f.person.name}`, deletedAt: f.deletedAt! })),
  ].sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());

  return (
    <div className="arrive space-y-6">
      <div>
        <h1 className="title">Trash</h1>
        <p className="mt-2 text-muted">Deleted things stay here for {TRASH_DAYS} days, then they&apos;re erased for good.</p>
      </div>
      <TrashList rows={rows.map(({ deletedAt, ...r }) => ({ ...r, left: daysLeft(deletedAt) }))} />
    </div>
  );
}
