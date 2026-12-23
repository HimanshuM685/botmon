"use client";

import Link from "next/link";
import type { DeepPartial } from "ai";
import { ChevronRight, Minus, TrendingDown, TrendingUp } from "lucide-react";
import type { Analysis } from "@/lib/ai/schema";
import { signalGrowth, type Goal } from "@/lib/goals";
import { Signals, type Signal } from "./signals";
import { CopyButton } from "./ui/controls";
import { DATE_TIME, LocalDate } from "./ui/local-date";

const count = (n = 0, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

export type AdviceStatus = { state: "idle" | "updating" | "failed"; at?: string; refresh: () => void };
export type ChatNumber = { label: string; value: string; hint: string };
export type GoalRow = { id: string; signal: string; fromLevel: number; fromAt: string; toLevel: number | null; achievedAt: string | null };

const TREND = {
  warming: { text: "Warming", icon: TrendingUp, tone: "text-good" },
  steady: { text: "Steady", icon: Minus, tone: "text-muted" },
  cooling: { text: "Cooling", icon: TrendingDown, tone: "text-warn" },
} as const;
const pad = "p-5 sm:p-6";

/** Several lists as one: empty entries and case-insensitive repeats dropped. */
function merged(...lists: ((string | undefined)[] | undefined)[]): string[] {
  const seen = new Set<string>();
  return lists.flatMap((l) => l ?? []).filter((t): t is string => {
    const k = t?.trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Answer first: where things stand, what to do, what to send, with what the score is made of beside it.
 * Everything else is grouped by the question it answers and folded until wanted.
 */
export function Report({ a, advice, personId, chatNumbers, progress }: {
  a: DeepPartial<Analysis>; advice?: AdviceStatus; personId: string; chatNumbers?: ChatNumber[];
  /** Only for the newest read: growth and goals are measured up to now, so an older read picked from history shows none. */
  progress?: { baseline?: { at: string; signals: Analysis["signals"] | null }; goals: GoalRow[] };
}) {
  // Computed server-side after the read finishes, so it is blank while streaming.
  const score = a.status?.score == null ? undefined : Math.round(a.status.score);
  const moves = a.nextMoves?.filter((m) => m?.action) ?? [];
  // The model writes 6; the saved read keeps the best 4 that aren't repeats (lib/suggest.ts). Mid-stream, the first 4.
  const sends = a.messageSuggestions?.filter((s): s is string => !!s).slice(0, 4) ?? [];
  // Why these: the moment they were written for (reads before it existed have none).
  const covered = a.moment?.alreadyCovered?.filter(Boolean) ?? [];
  const moment = [
    a.moment?.theirMood,
    a.moment?.waitingOn === "them" ? "waiting on their reply" : a.moment?.waitingOn === "user" ? "your turn to reply" : "",
    covered.length ? `already covered: ${covered.slice(0, 3).join(", ")}` : "",
  ].filter(Boolean).join(" · ");
  const dos = merged(a.thingsToCareAbout, a.emotional?.comforts);
  const donts = merged(a.avoid, a.emotional?.triggers);
  const unfinished = merged(a.openThreads);
  const rated = Object.values(a.signals ?? {}).some((s) => typeof s?.level === "number");
  const goals: Goal[] = (progress?.goals ?? []).map((g) => ({ ...g, fromAt: new Date(g.fromAt), achievedAt: g.achievedAt ? new Date(g.achievedAt) : null }));
  const growth = progress ? signalGrowth(a.signals as Analysis["signals"], progress.baseline ? { at: new Date(progress.baseline.at), signals: progress.baseline.signals } : undefined, goals) : {};
  const openConflicts = a.conflicts?.filter((c) => c && !c.resolved).length ?? 0;
  const trend = a.status?.trend ? TREND[a.status.trend] : null;
  const beside = rated || !!chatNumbers?.length;

  return (
    <div className={`grid grid-cols-1 items-start gap-4 ${beside ? "xl:grid-cols-[minmax(0,1fr)_320px]" : ""}`} aria-live="polite">
      <div className="space-y-4">
        <div className="card divide-y divide-line">
          <section className={pad}>
            {a.status && (
              <>
                <div className="flex items-center gap-4">
                  <p className="text-5xl font-semibold tracking-tight tabular-nums text-accent" aria-label={score == null ? "Score pending" : `Score ${score} of 100`}>
                    {score ?? <span className="skel block h-11 w-16" />}
                  </p>
                  <div className="min-w-0">
                    <h2 className="text-xl leading-tight font-semibold tracking-tight text-balance">{a.status.label}</h2>
                    <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[13px] text-muted">
                      {trend && <span className={`inline-flex items-center gap-1 font-medium ${trend.tone}`}><trend.icon className="size-4" />{trend.text}</span>}
                      {a.status.confidence && <span>{a.status.confidence[0].toUpperCase() + a.status.confidence.slice(1)} confidence</span>}
                    </p>
                  </div>
                </div>
                <p className="mt-4 text-[15px] leading-relaxed">{a.status.explanation}</p>
              </>
            )}
            {advice && (advice.state !== "idle" || a.whatChanged || advice.at) && (
              <p className="mt-4 text-[13px] text-dim">
                {advice.state === "updating" ? (
                  <span className="inline-flex items-center gap-2 text-good"><span className="size-1.5 animate-pulse rounded-full bg-current" />Updating with what&apos;s new</span>
                ) : advice.state === "failed" ? (
                  <><span className="text-warn">Something new isn&apos;t in this read yet.</span> <button type="button" className="link" onClick={advice.refresh}>Update now</button></>
                ) : (
                  <>{advice.at && <>Updated <LocalDate at={advice.at} options={DATE_TIME} />. </>}{a.whatChanged}</>
                )}
              </p>
            )}
          </section>

          {moves.length > 0 && (
            <section className={pad}>
              <Heading>Do this next</Heading>
              <ol className="space-y-4">
                {moves.map((m, i) => (
                  <li key={i}>
                    <p className="text-[15px] leading-snug font-medium">{m!.action}</p>
                    {m!.why && <p className="mt-1 text-muted">{m!.why}</p>}
                    {m!.when && <p className="mt-1 text-[13px] text-dim">When: {m!.when}</p>}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {sends.length > 0 && (
            <section className={pad}>
              <Heading>Send one of these</Heading>
              {moment && <p className="-mt-1.5 mb-3 text-[13px] text-dim">{moment}</p>}
              <ul className="space-y-3">
                {sends.map((s, i) => (
                  <li key={i} className="flex items-center gap-1.5">
                    {/* Each line is its own message, the way the user sends them. */}
                    <div className="flex min-w-0 flex-col items-start gap-1">
                      {s.split("\n").filter(Boolean).map((line, j) => <span key={j} className="bubble max-w-full bg-accent/10">{line}</span>)}
                    </div>
                    <CopyButton text={s} />
                  </li>
                ))}
              </ul>
              {!!a.voiceFrom && <p className="mt-3 text-[13px] text-dim">Written the way you type, learned from {a.voiceFrom.toLocaleString("en")} of your own messages.</p>}
            </section>
          )}
        </div>

        {(dos.length > 0 || donts.length > 0 || unfinished.length > 0) && (
          <div className={`card grid gap-6 sm:grid-cols-2 ${pad}`}>
            <Bullets title="Do" items={dos} dot="bg-good" />
            <Bullets title="Don't" items={donts} dot="bg-danger" />
            <Bullets title="Unfinished between you" items={unfinished} dot="bg-warn" />
          </div>
        )}

        <div className="card divide-y divide-line">
          {(a.mind || a.emotional?.currentMood) && (
            <Fold title="How they think" preview={a.mind?.howTheySeeYou?.view ?? a.emotional?.currentMood}>
              {a.mind && (
                <dl className="grid gap-5 md:grid-cols-2">
                  {a.mind.howTheySeeYou?.view && <Mind label="How they see you" text={a.mind.howTheySeeYou.view} evidence={a.mind.howTheySeeYou.evidence} />}
                  {a.mind.whatTheyWant?.want && <Mind label="What they want from this" text={a.mind.whatTheyWant.want} evidence={a.mind.whatTheyWant.evidence} />}
                  {a.mind.investment && <Mind label="How much they put in" text={a.mind.investment} />}
                  {a.mind.emotionalPattern && <Mind label="How they show feelings" text={a.mind.emotionalPattern} />}
                </dl>
              )}
              {a.emotional?.currentMood && <Block title="Their mood lately"><p className="text-muted">{a.emotional.currentMood}</p></Block>}
              <Bullets title="Not clear yet" items={a.mind?.unknowns} dot="bg-dim" />
            </Fold>
          )}

          {(a.personality || a.communicationStyle || !!a.likes?.length || !!a.interests?.length || !!a.loveLanguages?.length || !!a.dislikes?.length) && (
            <Fold title="Who they are" preview={merged(a.personality?.traits?.map((t) => t?.trait)).join(", ") || a.personality?.summary}>
              {a.personality && (
                <Block title="Personality">
                  <p className="text-muted">{a.personality.summary}</p>
                  <Evidence items={a.personality.traits} k="trait" />
                </Block>
              )}
              {a.communicationStyle && <Block title="How they text"><p className="text-muted">{a.communicationStyle}</p></Block>}
              {(!!a.likes?.length || !!a.interests?.length) && (
                <Block title="What they like">
                  <Bullets items={a.likes} dot="bg-good" />
                  <Evidence items={a.interests} k="topic" />
                </Block>
              )}
              {!!a.loveLanguages?.length && <Block title="How they give and want affection"><Evidence items={a.loveLanguages} k="language" /></Block>}
              <Bullets title="What they don't" items={a.dislikes} dot="bg-dim" />
            </Fold>
          )}

          {(!!a.timeline?.length || a.conflicts) && (
            <Fold title="Your story" preview={`${count(a.timeline?.length, "phase")}, ${openConflicts ? `${openConflicts} open conflict${openConflicts === 1 ? "" : "s"}` : "no open conflicts"}`}>
              {!!a.timeline?.length && (
                <Block title="Phases">
                  <ol className="space-y-4 border-l border-line pl-4">
                    {a.timeline.map((t, i) => t?.phase && (
                      <li key={i}>
                        <p className="text-xs text-dim">{t.period}</p>
                        <p className="font-medium">{t.phase}</p>
                        <p className="mt-0.5 text-muted">{t.summary}</p>
                      </li>
                    ))}
                  </ol>
                </Block>
              )}
              {a.conflicts && (
                <Block title="Conflicts">
                  {a.conflicts.length ? (
                    <ul className="space-y-4">
                      {a.conflicts.map((c, i) => c?.about && (
                        <li key={i}>
                          <p><span className="font-medium">{c.about}</span> <span className="text-dim">{c.when}</span> <span className={`text-[13px] font-medium ${c.resolved ? "text-good" : "text-warn"}`}>{c.resolved ? "Resolved" : "Open"}</span></p>
                          {c.lesson && <p className="mt-0.5 text-muted">{c.lesson}</p>}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-muted">No real conflicts so far.</p>}
                </Block>
              )}
            </Fold>
          )}

          {(a.yourSide || !!a.greenFlags?.length || !!a.redFlags?.length || !!a.conversationStarters?.length) && (
            <Fold title="Your side" preview={a.yourSide?.blindSpots?.[0] ? `Watch: ${a.yourSide.blindSpots[0]}` : undefined}>
              <div className="grid gap-6 md:grid-cols-2">
                <Bullets title="What you do well" items={a.yourSide?.strengths} dot="bg-good" />
                <Bullets title="Blind spots" items={a.yourSide?.blindSpots} dot="bg-warn" />
                <Bullets title="Green flags" items={a.greenFlags} dot="bg-good" />
                <Bullets title="Red flags" items={a.redFlags} dot="bg-warn" empty="None spotted." />
              </div>
              <Bullets title="Things to talk about" items={a.conversationStarters} dot="bg-dim" />
            </Fold>
          )}

          {(!!a.keyFacts?.length || !!a.importantDates?.length) && (
            <Fold title="Remembered details" preview={`${count(a.keyFacts?.length, "detail")}, ${count(a.importantDates?.length, "date")}`}>
              {!!a.importantDates?.length && (
                <Block title="Important dates">
                  <ul className="space-y-1.5">
                    {a.importantDates.map((d, i) => d?.what && <li key={i} className="flex gap-3"><span className="w-24 shrink-0 tabular-nums text-muted">{d.date}</span>{d.what}</li>)}
                  </ul>
                </Block>
              )}
              <p className="text-muted">Everything this read picked up about them is on the <Link href={`/people/${personId}/timeline`} className="link">Timeline</Link>, where you can edit or remove it.</p>
            </Fold>
          )}

          {!!a.observations?.length && (
            <Fold title="Evidence" preview={`${count(a.observations.length, "moment")} from the chat this read is built on`}>
              <ul className="space-y-4">
                {a.observations.map((o, i) => o?.quote && (
                  <li key={i}>
                    <p className="text-xs text-dim">{o.when}{o.signal ? ` · ${o.signal}` : ""}</p>
                    <blockquote className="mt-1 text-[15px]">&ldquo;{o.quote}&rdquo;</blockquote>
                    {o.reading && <p className="mt-1 text-muted">{o.reading}</p>}
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </div>
      </div>

      {beside && (
        <aside className="card divide-y divide-line">
          {rated && (
            <section className="p-5">
              <Heading>What the score is made of</Heading>
              <Signals
                signals={a.signals as Record<string, Signal>} growth={growth}
                goalOf={(k) => goals.filter((g) => g.signal === k).sort((x, y) => y.fromAt.getTime() - x.fromAt.getTime())[0]}
                improveHref={(k) => `/people/${personId}/coach?improve=${k}`}
              />
            </section>
          )}
          {!!chatNumbers?.length && <section className="p-5"><Heading>Counted from the chat</Heading><Numbers items={chatNumbers} /></section>}
        </aside>
      )}
    </div>
  );
}

const Heading = ({ children }: { children: React.ReactNode }) => <h3 className="mb-3 text-sm font-semibold">{children}</h3>;

/** The numbers counted from the chat itself: who starts, the split, reply times, recent activity. */
export function Numbers({ items }: { items: ChatNumber[] }) {
  return (
    <dl className="space-y-2.5">
      {items.map((n) => (
        <div key={n.label} className="flex items-baseline gap-2">
          <dt className="mr-auto text-muted">{n.label}</dt>
          <dd className="text-right"><span className="font-medium tabular-nums">{n.value}</span> <span className="text-[13px] text-dim">{n.hint}</span></dd>
        </div>
      ))}
    </dl>
  );
}

/** One folded section: a title, a one-line taste of what's inside, and the content on demand. */
function Fold({ title, preview, children }: { title: string; preview?: string; children: React.ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-12 list-none items-center gap-4 px-5 transition-colors group-first:rounded-t-xl hover:bg-fill/60 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="shrink-0 font-medium">{title}</span>
        <span className="min-w-0 flex-1 truncate text-right text-[13px] text-dim group-open:invisible">{preview}</span>
        <ChevronRight className="size-4 shrink-0 text-dim transition-transform duration-150 group-open:rotate-90" />
      </summary>
      <div className="arrive space-y-6 px-5 pt-2 pb-6 sm:px-6">{children}</div>
    </details>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return <div><h4 className="mb-2 text-[13px] font-semibold">{title}</h4>{children}</div>;
}

function Bullets({ title, items, dot, empty }: { title?: string; items?: (string | undefined)[]; dot: string; empty?: string }) {
  if (!items?.length && !empty) return null;
  const list = items?.length
    ? <ul className="space-y-1.5">{items.map((t, i) => t && <li key={i} className="flex gap-2.5"><span className={`mt-[7px] size-1.5 shrink-0 rounded-full ${dot}`} />{t}</li>)}</ul>
    : <p className="text-muted">{empty}</p>;
  return title ? <Block title={title}>{list}</Block> : list;
}

function Evidence({ items, k }: { items?: (Record<string, string | undefined> | undefined)[]; k: string }) {
  if (!items?.length) return null;
  return (
    <ul className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {items.map((it, i) => it?.[k] && (
        <li key={i}>
          <p className="font-medium">{it[k]}</p>
          {it.evidence && <p className="text-[13px] text-muted">&ldquo;{it.evidence}&rdquo;</p>}
        </li>
      ))}
    </ul>
  );
}

function Mind({ label, text, evidence }: { label: string; text: string; evidence?: string }) {
  return (
    <div>
      <dt className="mb-1 text-[13px] font-semibold">{label}</dt>
      <dd>{text}</dd>
      {evidence && <dd className="mt-1 text-[13px] text-muted">&ldquo;{evidence}&rdquo;</dd>}
    </div>
  );
}
