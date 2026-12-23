import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/server";
import { db } from "@/lib/db";
import { alive } from "@/lib/trash";
import { Prisma } from "@/generated/prisma/client";
import { MAX_PEOPLE } from "@/lib/data";
import { reading, requestOrigin, resumeIfStalled } from "@/lib/read/job";
import { RELATIONS, timeAgo } from "@/lib/labels";
import { AddPerson } from "@/components/add-person";
import { PersonForm } from "@/components/person-form";
import { Avatar } from "@/components/ui/avatar";
import type { Analysis } from "@/lib/ai/schema";
import { TrainingAsk } from "@/components/training-consent";
import { trainingStatus } from "@/lib/training/consent";

export const metadata = { title: "People" };

export default async function Dashboard() {
  const user = await requireUser();
  const [keyCount, me, people] = await Promise.all([
    db.apiKey.count({ where: { userId: user.id } }),
    db.user.findUnique({ where: { id: user.id }, select: { trainingConsentAt: true, trainingAnsweredAt: true, trainingVersion: true } }),
    db.person.findMany({
      where: { userId: user.id, ...alive },
      orderBy: { createdAt: "asc" },
      include: {
        chats: { where: alive, select: { id: true, msgCount: true, lastAt: true, readMode: true, readNextAt: true, historyLockUntil: true }, orderBy: { createdAt: "desc" }, take: 1 },
        analyses: { where: { ...alive, result: { not: Prisma.DbNull } }, select: { result: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 1 },
      },
    }),
  ]);
  if (!keyCount) redirect("/onboarding");
  // A background read whose chain broke (a deploy, a crash) starts again from here too, not only from its person's page.
  if (people.some((p) => p.chats[0]?.readMode)) {
    const origin = await requestOrigin();
    for (const p of people) if (p.chats[0]) resumeIfStalled(origin, p.chats[0]);
  }

  const left = Math.max(0, MAX_PEOPLE - people.length);
  if (!people.length)
    return (
      <div className="arrive mx-auto w-full max-w-md">
        <h1 className="title">Who do you want to understand?</h1>
        <p className="mt-2 text-muted">Add one person to start. You can upload your chat with them next, or just tell the coach what&apos;s going on.</p>
        <div className="card mt-6 p-5 pt-0"><PersonForm /></div>
      </div>
    );

  return (
    <div className="arrive space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="title">People</h1>
        <AddPerson left={left} />
      </div>

      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {people.map((p) => {
          const a = p.analyses[0]?.result as Analysis | undefined;
          const chat = p.chats[0];
          const next = a?.nextMoves?.[0]?.action;
          const score = a?.status.score == null ? undefined : Math.round(a.status.score);
          return (
            <li key={p.id}>
              <Link href={`/people/${p.id}`} className="card flex h-full flex-col p-5 transition-[background-color,border-color,scale] duration-100 hover:border-control hover:bg-fill/50 active:scale-[.985]">
                <div className="flex items-center gap-3">
                  <Avatar name={p.name} className="size-10 text-sm" />
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-semibold">{p.name}</h2>
                    <p className="text-xs text-dim">{RELATIONS[p.relation]}</p>
                  </div>
                  {score !== undefined && <span className="text-3xl font-semibold tracking-tight tabular-nums text-accent" aria-label={`Score ${score} of 100`}>{score}</span>}
                </div>
                <div className="mt-5 flex-1">
                  {reading(chat?.readMode ?? null) ? <p className="flex items-center gap-2 text-good"><span className="size-1.5 animate-pulse rounded-full bg-current" />Reading the chat</p>
                    : a ? <p className="font-medium">{a.status.label}</p>
                    : <p className="text-muted">{chat ? "Chat saved. Ready for the first read." : "No chat yet. Upload one, or talk to the coach."}</p>}
                  {next && <p className="mt-1 text-muted"><span className="text-fg">Next:</span> {next}</p>}
                </div>
                {(chat || p.analyses[0]) && (
                  <p className="mt-5 text-xs tabular-nums text-dim">
                    {[chat && `${chat.msgCount.toLocaleString()} messages`, p.analyses[0] && `read ${timeAgo(p.analyses[0].createdAt)}`].filter(Boolean).join(" · ")}
                  </p>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {!left && <p className="text-xs text-dim">{MAX_PEOPLE} people is the most you can have. Delete one to add someone new.</p>}
      {!trainingStatus(me).answered && <TrainingAsk />}
    </div>
  );
}
