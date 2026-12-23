import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { alive } from "@/lib/trash";
import { Prisma } from "@/generated/prisma/client";
import { currentContextHash, getChatStats, getPerson } from "@/lib/data";
import { adviceStale } from "@/lib/context";
import { enoughMemory } from "@/lib/model";
import { activityWindows } from "@/lib/stats";
import { reading } from "@/lib/read/job";
import { ChatUploader } from "@/components/chat-uploader";
import { LocalDate } from "@/components/ui/local-date";
import { ChatActions } from "@/components/chat-actions";
import { AnalysisView, type ReadState } from "@/components/analysis-view";
import type { Analysis } from "@/lib/ai/schema";
import { pickReads } from "@/lib/goals";

export default async function PersonPage({ params }: PageProps<"/people/[id]">) {
  const user = await requireUser();
  const person = await getPerson(user.id, (await params).id);
  if (!person) notFound();

  const reads = { where: { personId: person.id, ...alive, result: { not: Prisma.DbNull } }, orderBy: { createdAt: "desc" } } as const;
  const [chat, all, others, keyCount, context, factCount, goals, me] = await Promise.all([
    db.chatUpload.findFirst({ where: { personId: person.id, ...alive }, orderBy: { createdAt: "desc" }, omit: { cipher: true } }),
    db.analysis.findMany({ ...reads, select: { id: true, createdAt: true, model: true, mode: true } }),
    db.person.findMany({ where: { userId: user.id, ...alive, NOT: { id: person.id } }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    db.apiKey.count({ where: { userId: user.id } }),
    currentContextHash(person),
    db.personFact.count({ where: { personId: person.id, ...alive } }),
    db.scoreGoal.findMany({ where: { personId: person.id, ...alive }, orderBy: { fromAt: "asc" }, select: { id: true, signal: true, fromLevel: true, fromAt: true, toLevel: true, achievedAt: true } }),
    db.user.findUnique({ where: { id: user.id }, select: { selfNames: true } }),
  ]);
  const selfNames = me?.selfNames ?? [];
  // Only two reads travel in full: the newest, and the earlier one its scores are measured against (about a month
  // back). Older ones load when picked (loadRead in app/actions.ts).
  const { latest, baseline } = pickReads(all);
  const [last, baseRead, stats] = await Promise.all([
    latest ? db.analysis.findFirst({ where: { ...reads.where, id: latest } }) : null,
    baseline ? db.analysis.findFirst({ where: { ...reads.where, id: baseline }, select: { createdAt: true, result: true } }) : null,
    chat ? getChatStats(chat) : null,
  ]);
  const analyses = all.slice(0, 10);
  const recent = stats ? activityWindows(stats) : null;
  const readState: ReadState = !last || !chat
    ? "none"
    : last.chatId !== chat.id || !last.throughAt
      ? "changed"
      : chat.lastAt > last.throughAt ? "update" : "current";
  const pronoun = person.gender === "FEMALE" ? "She" : person.gender === "MALE" ? "He" : "They";

  return (
    <div className="arrive space-y-4">
      {!chat && <ChatUploader selfNames={selfNames} personId={person.id} personName={person.name} existing={null} />}

      {!keyCount && <p className="card px-5 py-3.5 text-warn">Reads and the coach need an AI key. <Link href="/settings" className="link">Add one in Settings</Link></p>}

      <AnalysisView
        personId={person.id}
        state={readState}
        hasChat={!!chat}
        readingInBackground={reading(chat?.readMode ?? null)}
        readFailed={reading(chat?.readMode ?? null) ? null : chat?.readError ?? null}
        canRun={!!chat && keyCount > 0}
        canSync={keyCount > 0}
        advice={{ stale: last ? adviceStale(last, context) : !chat && enoughMemory(factCount, person.notes), key: context, at: last?.adviceAt?.toISOString() }}
        chatNumbers={stats && recent ? [
          { label: `${pronoun} starts`, value: `${stats.theyInitiatePct}%`, hint: "of conversations" },
          { label: "Message split", value: `${Math.round((stats.theirs / Math.max(1, stats.total)) * 100)}%`, hint: `from ${person.name.split(" ")[0]}` },
          { label: `${pronoun} replies in`, value: fmtMin(stats.theirMedianReplyMin), hint: `you: ${fmtMin(stats.myMedianReplyMin)}` },
          recent.daysSinceLast > 30
            ? { label: "Last message", value: `${recent.daysSinceLast}d`, hint: "ago. Add a newer export" }
            : { label: "Last 30 days", value: recent.last30.toLocaleString(), hint: trend(recent.last30, recent.prev30) },
        ] : undefined}
        compareWith={baseRead ? { at: baseRead.createdAt.toISOString(), signals: (baseRead.result as Analysis | null)?.signals ?? null } : undefined}
        goals={goals.map((g) => ({ ...g, fromAt: g.fromAt.toISOString(), achievedAt: g.achievedAt?.toISOString() ?? null }))}
        history={analyses.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), result: a.id === last?.id ? (last.result as Analysis) : undefined }))}
      />

      {chat && (
        <footer className="flex flex-wrap items-center gap-2 pt-4">
          <p className="mr-auto text-[13px] tabular-nums text-muted">
            {chat.source === "INSTAGRAM" ? "Instagram" : "WhatsApp"} chat with <strong className="font-medium text-fg">{chat.theirName}</strong> · {chat.msgCount.toLocaleString()} messages,{" "}
            <LocalDate at={chat.firstAt} /> to <LocalDate at={chat.lastAt} />
          </p>
          <ChatUploader selfNames={selfNames} personId={person.id} personName={person.name} existing={{ myName: chat.myName, theirName: chat.theirName, lastAt: chat.lastAt.getTime() }} />
          <ChatActions chatId={chat.id} chatWith={chat.theirName} personName={person.name} others={others} />
        </footer>
      )}
    </div>
  );
}

const fmtMin = (m: number | null) => (m == null ? "n/a" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`);

function trend(now: number, before: number) {
  if (!before) return "messages from them";
  const pct = Math.round(((now - before) / before) * 100);
  return pct === 0 ? "same as before" : `${pct > 0 ? "up" : "down"} ${Math.abs(pct)}% on the 30 before`;
}
