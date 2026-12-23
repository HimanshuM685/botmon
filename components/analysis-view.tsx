"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useObject } from "@ai-sdk/react";
import type { DeepPartial } from "ai";
import { toast } from "sonner";
import { modelPatchSchema, type Analysis, type ModelPatch } from "@/lib/ai/schema";
import { loadRead, stopRead, trashItem } from "@/app/actions";
import { PROVIDERS, type ProviderId } from "@/lib/ai/models";
import { Ellipsis, RotateCcw, Trash2 } from "lucide-react";
import { ConfirmButton } from "./confirm-button";
import { Numbers, Report, type AdviceStatus, type ChatNumber, type GoalRow } from "./report";
import { ReportSkeleton } from "./skeletons";
import { Button } from "./ui/controls";
import { Menu } from "./ui/menu";
import { DATE_TIME, LocalDate, useDateFormat } from "./ui/local-date";

/** `result` comes with the newest read only; older ones are fetched when picked. */
type Saved = { id: string; createdAt: string; model: string; mode: string; result?: Analysis };
/** "none": no read yet; "update": new messages since the last read; "current": nothing new; "changed": chat replaced since. */
export type ReadState = "none" | "update" | "current" | "changed";

/** Lay a streaming model update over the saved read: sections the update left null keep their saved value. */
function overlay(saved: DeepPartial<Analysis> | undefined, patch: DeepPartial<ModelPatch>): DeepPartial<Analysis> {
  const out: Record<string, unknown> = { ...saved };
  for (const [k, v] of Object.entries(patch)) {
    if (v == null) continue;
    out[k] = k === "status" ? { ...saved?.status, ...(v as object) } : v; // keep the score until the server recomputes it
  }
  return out as DeepPartial<Analysis>;
}

/** Why a background read is waiting (lib/read/job.ts readWait). */
const WAIT_TEXT = {
  rate: "Waiting for your AI provider's rate limit",
  busy: "Your AI model is busy, trying again",
  slow: "Your AI model answered too slowly, trying again",
  output: "Your AI model's answer couldn't be read, asking again",
  hourly: "Hourly read limit reached, carrying on",
  history: "The chat changed, planning its history again",
} as const;

export function AnalysisView({ personId, history, hasChat, readingInBackground = false, readFailed = null, canRun, canSync, state, advice, chatNumbers, compareWith, goals = [] }: {
  /** An earlier read to measure the scores' growth against (lib/goals.ts pickBaseline), as ISO date + scores. */
  compareWith?: { at: string; signals: Analysis["signals"] | null };
  /** Scores the user is working on ("Improve this"), dates as ISO strings. */
  goals?: GoalRow[];
  /** Counted from the chat itself (who starts, reply times); shown with the score's breakdown. */
  chatNumbers?: ChatNumber[];
  personId: string;
  hasChat: boolean;
  /** A long read is running on the server (lib/read/job.ts): show its progress. */
  readingInBackground?: boolean;
  /** Why the last background read stopped, if it did. */
  readFailed?: string | null;
  history: Saved[];
  /** A chat and an AI key: reads of the chat can run. */
  canRun: boolean;
  /** An AI key: the read can update itself from notes and memory. */
  canSync: boolean;
  state: ReadState;
  /** Whether the read still matches what is known now (`key` changes whenever notes or the timeline do). With no read yet, stale means enough has been told to build one. */
  advice: { stale: boolean; key: string; at?: string };
}) {
  const router = useRouter();
  // null = follow the newest saved analysis
  const [selected, setSelected] = useState<string | null>(null);
  const [older, setOlder] = useState<Record<string, Analysis>>({});
  const [picking, setPicking] = useState<string | null>(null);
  // Bumped by every pick and every run: an older read that finishes loading after that must not take over the view.
  const pickSeq = useRef(0);
  async function pick(id: string) {
    const seq = ++pickSeq.current;
    if (id === history[0]?.id) return setSelected(null);
    if (!older[id]) {
      setPicking(id);
      const r = await loadRead(id).catch(() => null);
      setPicking(null);
      if (!r) return toast.error("Couldn't load that read. Try again.");
      setOlder((o) => ({ ...o, [id]: r }));
      if (seq !== pickSeq.current) return;
    }
    setSelected(id);
  }
  // Every read runs on the server (lib/read/job.ts): long chats part by part, overloaded models and rate limits
  // retried with waits. It goes on when this page is closed; here it is only followed.
  type Reading = { done: number; total: number; nextAt: string | null; tries: number; wait: "rate" | "busy" | "slow" | "output" | "hourly" | "history" | null };
  const idle: Reading = { done: 0, total: 0, nextAt: null, tries: 0, wait: null };
  const [reading, setReading] = useState<Reading | null>(readingInBackground ? idle : null);
  const [failed, setFailed] = useState<string | null>(readFailed);
  const [ask, setAsk] = useState<{ mode: "auto" | "full"; todo: number; chars: number; provider: ProviderId } | null>(null);
  const historyUrl = `/api/people/${personId}/history`;
  const following = !!reading;

  useEffect(() => {
    if (!following) return;
    let live = true;
    async function poll() {
      const res = await fetch(`${historyUrl}?job=1`).catch(() => null);
      const s = res && (await res.json().catch(() => null));
      if (!live || !res || !s || res.status >= 500) return; // offline or a hiccup: ask again next time
      if (res.status === 401) {
        // Signed out here; the read itself goes on, and this page picks it up again after signing in.
        setReading(null);
        return toast.info("You're signed out. The read keeps going; sign in again to follow it.");
      }
      if (s.job) {
        // Only a wait worth mentioning: a step that's simply due now isn't one.
        const nextAt = s.job.nextAt && new Date(s.job.nextAt).getTime() > Date.now() + 5_000 ? s.job.nextAt : null;
        return setReading({ done: s.job.done ?? 0, total: s.job.parts ?? 0, nextAt, tries: s.job.tries, wait: s.job.wait });
      }
      // Done, stopped, or gone (chat removed, person deleted): stop following either way.
      setReading(null);
      setFailed(s.failed ?? s.error ?? null);
      router.refresh(); // the read is saved (or the job stopped: the page shows why)
    }
    void poll();
    const t = setInterval(poll, 5_000);
    return () => {
      live = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [following, historyUrl]);

  async function stopBackground() {
    await stopRead(personId).catch(() => null);
    setReading(null);
    toast.info("Stopped. Everything read so far is kept; it carries on from there next time.");
  }

  const [starting, setStarting] = useState(false);
  /** The button spins until the read is under way, or a question or an error took its place. */
  async function run(mode: "auto" | "full", confirmed = false) {
    setStarting(true);
    try {
      await start(mode, confirmed);
    } finally {
      setStarting(false);
    }
  }

  async function start(mode: "auto" | "full", confirmed: boolean) {
    setAsk(null);
    setFailed(null);
    if (hasChat && !confirmed) {
      const s = await fetch(historyUrl).then((r) => r.json()).catch(() => null);
      if (s?.error) return toast.error(s.error);
      // A long first run: say what it costs before spending the user's quota.
      if (s?.todo > 3 && s.todo === s.total) return setAsk({ mode, todo: s.todo, chars: s.chars, provider: s.provider });
    }
    const res = await fetch(`/api/people/${personId}/analyze`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode }) }).catch(() => null);
    if (!res?.ok) return toast.error((await res?.json().catch(() => null))?.error ?? "Couldn't start the read. Try again.");
    adv.stop();
    adv.clear();
    pickSeq.current++;
    setSelected(null);
    setReading(idle);
  }

  // Live advice: rewritten on its own when notes, the timeline or the date change. No chat re-read.
  const [adviceFailed, setAdviceFailed] = useState(false);
  const adviceNoop = useRef(false);
  // First read being built from memory alone (no chat): shown as a placeholder, then loaded by refresh.
  const [building, setBuilding] = useState(false);
  const adv = useObject({
    api: `/api/people/${personId}/model`,
    schema: modelPatchSchema,
    fetch: async (input, init) => {
      const res = await fetch(input, init);
      adviceNoop.current = res.status === 204; // already current (the coach or another tab updated it)
      if (res.ok && res.headers.get("x-model-mode") === "create") {
        // A whole new read, not a patch: wait for it to finish and be saved, then load it.
        adviceNoop.current = true;
        setBuilding(true);
        await res.text().catch(() => null);
        setBuilding(false);
        router.refresh();
      }
      return adviceNoop.current ? new Response("{}") : res;
    },
    onError: () => setAdviceFailed(true),
    onFinish: ({ error }) => {
      if (adviceNoop.current) return;
      if (error) return setAdviceFailed(true);
      router.refresh();
    },
  });
  function refreshAdvice() {
    setAdviceFailed(false);
    adv.submit({});
  }
  // The saved update has arrived (refresh brought a new adviceAt): show it, not the raw stream. The server drops
  // repeats and applies the user's typing to the saved messages, so the streamed ones must not stay on top.
  useEffect(() => {
    if (!adv.isLoading) adv.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advice.at]);
  // Start by itself, once per context change.
  const triedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!advice.stale || !canSync || reading || triedFor.current === advice.key) return;
    triedFor.current = advice.key;
    refreshAdvice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advice.stale, advice.key, canSync, reading]);

  const latest = history[0];
  const viewingLatest = !selected && !reading;
  const saved = selected ? older[selected] : latest?.result;
  const shown: DeepPartial<Analysis> | undefined = viewingLatest && adv.object ? overlay(saved, adv.object) : saved;
  const adviceStatus: AdviceStatus | undefined = viewingLatest && latest
    ? { state: adv.isLoading ? "updating" : adviceFailed && advice.stale ? "failed" : "idle", at: advice.at, refresh: refreshAdvice }
    : undefined;

  const date = useDateFormat(); // an <option> holds plain text only
  const viewed = history.find((h) => h.id === (selected ?? latest?.id));
  return (
    <section aria-label="The read" className="space-y-4">
      <div className="flex min-h-ctl flex-wrap items-center gap-2">
        <p className="mr-auto text-[13px] text-muted">
          {viewed && !reading && <>{selected ? "Earlier read, " : state === "current" ? "Up to date. Read " : "Read "}<LocalDate at={viewed.createdAt} options={DATE_TIME} /></>}
        </p>
        {selected && !reading && <button type="button" className="btn-ghost" onClick={() => setSelected(null)}>Back to the newest</button>}
        {reading ? (
          <button type="button" className="btn-ghost" onClick={() => void stopBackground()}>Stop</button>
        ) : !hasChat ? (
          <Link href={`/people/${personId}/coach`} className="btn-primary">Tell the coach more</Link>
        ) : state !== "current" && (
          <Button type="button" pending={starting} disabled={!canRun} onClick={() => void run("auto")}>{state === "update" ? "Add new messages" : "Read the chat"}</Button>
        )}
        {!reading && latest && (
          <Menu label="Options for this read" trigger={<Ellipsis className="size-4" />}>
            {history.length > 1 && (
              <label className="block px-2.5 pt-1.5 pb-2 text-xs text-dim">
                Show an earlier read
                <select className="select mt-1.5" value={picking ?? selected ?? latest.id} disabled={!!picking} onChange={(e) => pick(e.target.value)}>
                  {history.map((h) => <option key={h.id} value={h.id}>{date(h.createdAt, DATE_TIME)}{h.mode === "incremental" ? " · update" : ""}</option>)}
                </select>
              </label>
            )}
            {state !== "none" && <button type="button" className="row" disabled={!canRun} onClick={() => void run("full")}><RotateCcw className="size-4" />Read the whole chat again</button>}
            <ConfirmButton
              className="row text-danger hover:text-danger"
              action={() => trashItem("analysis", selected ?? latest.id)}
              title="Delete this read?"
              description="It moves to the trash; restore it from Trash within 30 days. Facts it added to the timeline stay."
              confirmLabel="Move to trash"
              onDone={() => {
                toast.success("Read moved to trash");
                setSelected(null); // trashItem already revalidated this page
              }}
            >
              <Trash2 className="size-4" />Delete this read
            </ConfirmButton>
          </Menu>
        )}
      </div>

      {ask && (
        <div className="card p-5 sm:p-6">
          <h2 className="text-base font-semibold">This chat is long</h2>
          <p className="mt-2 max-w-prose text-muted">
            To read all of it, nothing skipped, it&apos;s read in {ask.todo} parts, oldest first. That&apos;s about{" "}
            {Math.round(ask.chars / 4 / 100_000) / 10}M tokens on your {PROVIDERS[ask.provider]?.label ?? ask.provider} key, once: each part is kept, and later reads only add what&apos;s new.
          </p>
          <div className="mt-5 flex gap-2">
            <Button type="button" pending={starting} onClick={() => run(ask.mode, true)}>Read all of it</Button>
            <button type="button" className="btn-ghost" onClick={() => setAsk(null)}>Cancel</button>
          </div>
        </div>
      )}
      {reading && (
        <div className="card p-5 sm:p-6" aria-live="polite">
          <div className="flex items-baseline justify-between gap-4">
            <p className="font-medium">Reading your chat</p>
            {reading.total > 0 && <p className="text-[13px] tabular-nums text-muted">{reading.done} of {reading.total} parts</p>}
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-fill" role="progressbar" aria-label="Reading your chat" aria-valuemin={0} aria-valuemax={reading.total || undefined} aria-valuenow={reading.total ? reading.done : undefined}>
            <div className={`h-full origin-left rounded-full bg-good transition-transform duration-500 ${reading.total ? "" : "animate-pulse"}`} style={{ transform: `scaleX(${reading.total ? Math.max(0.02, reading.done / reading.total) : 0.15})` }} />
          </div>
          {reading.nextAt && (
            <p className="mt-3 text-[13px] text-warn">
              {WAIT_TEXT[reading.wait ?? "busy"]}{reading.tries ? ` (attempt ${reading.tries + 1})` : ""}, around{" "}
              {new Date(reading.nextAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
            </p>
          )}
          <p className="mt-3 max-w-prose text-[13px] text-dim">
            Usually a minute; a long chat or a busy free model can take much longer. You can close this window: it keeps going, and the read shows up here when it&apos;s done.
          </p>
        </div>
      )}
      {failed && !reading && (
        <div className="card flex flex-wrap items-center gap-3 px-5 py-3.5" role="alert">
          <p className="mr-auto text-danger">The read stopped: {failed}</p>
          <Button type="button" className="btn-ghost" pending={starting} disabled={!canRun} onClick={() => void run("auto")}>Try again</Button>
        </div>
      )}
      {building && !shown && <p role="status" className="flex items-center gap-2 text-good"><span className="size-1.5 animate-pulse rounded-full bg-current" />Building the read from what you&apos;ve told the coach</p>}
      {/* The first read is on its way: its shape, so the page is already the page it will be. */}
      {!shown && (reading || building) && <ReportSkeleton />}
      {!shown && !reading && !building && !ask && !failed && (
        <div className="card px-5 py-12 text-center">
          <h2 className="text-base font-semibold">No read yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted">
            {canRun ? "Start it above. It runs in the background and shows up here when it's done."
              : hasChat ? <>Your chat is saved. <Link href="/settings" className="link">Add an AI key</Link> to read it.</>
              : <>You don&apos;t need a chat to start. <Link href={`/people/${personId}/coach`} className="link">Tell the coach</Link> what&apos;s happened between you two, and the read builds itself here. A chat makes it sharper later.</>}
          </p>
        </div>
      )}
      {/* No read yet: the chat's own numbers need no AI, so they show straight away. */}
      {!shown && !!chatNumbers?.length && <div className="card max-w-md p-5"><h3 className="mb-3 text-sm font-semibold">Counted from the chat</h3><Numbers items={chatNumbers} /></div>}
      {shown && (
        <div className={`transition-opacity ${picking ? "opacity-50" : ""}`} aria-busy={!!picking}>
          <Report a={shown} advice={adviceStatus} personId={personId} chatNumbers={chatNumbers} progress={selected ? undefined : { baseline: compareWith, goals }} />
        </div>
      )}
    </section>
  );
}
