"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { toast } from "sonner";
import { loadTrace, renameThread, trashItem } from "@/app/actions";
import { syncModel, type ModelSync } from "@/lib/model-sync";
import { chatHeight } from "@/lib/chat-height";
import { draftOf, toBubbles } from "@/lib/ai/humanize";
import { ConfirmButton } from "./confirm-button";
import { useReplyDetails } from "./reply-details";

type Thread = { id: string; title: string; updatedAt: string };

const selfStarters = ["why do i always overthink texts", "how do i come across over text", "what do i keep getting wrong with people"];

const starters = (name: string) => [`${name}'s been dry since yesterday`, "we fought, idk what to say", "should i text first", "what do i plan for our next date"];

function errorText(e: Error) {
  try {
    return JSON.parse(e.message).error as string;
  } catch {
    return e.message || "Something went wrong";
  }
}

export function CoachChat({ personId, personName, threadId, initialMessages, threads, canChat, mode = "coach", improve }: {
  personId: string; personName: string; threadId: string | null; initialMessages: UIMessage[]; threads: Thread[]; canChat: boolean;
  mode?: "coach" | "self";
  /** Opened from "Improve this" on the read: a new conversation about raising one score, and its first message. */
  improve?: { signal: string; ask: string };
}) {
  const [current, setCurrent] = useState(threadId);
  const [list, setList] = useState(threads);
  const [renaming, setRenaming] = useState<string | null>(null);
  // Rename is finished (saved or cancelled); stops the unmount blur from submitting again.
  const renameSettled = useRef(false);
  const startRename = (id: string) => {
    renameSettled.current = false;
    setRenaming(id);
  };
  const lastSent = useRef("");
  const [input, setInput] = useState("");
  // "Coach me" threads are the user's own, on /me, with no person.
  const self = mode === "self";
  const base = self ? "/me/coach" : `/people/${personId}/coach`;

  // Created once; the thread id travels per message via sendMessage's body.
  const [transport] = useState(
    () =>
      new DefaultChatTransport({
        api: self ? "/api/me/coach" : `/api/people/${personId}/coach`,
        prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, message: messages.at(-1) } }),
        fetch: async (url, init) => {
          const res = await fetch(url, init);
          const id = res.headers.get("x-thread-id");
          if (id) {
            setCurrent(id);
            // New conversation: show it in the list right away (no page refresh, which would remount mid-save).
            setList((l) => (l.some((t) => t.id === id) ? l : [{ id, title: lastSent.current.slice(0, 60), updatedAt: new Date().toISOString() }, ...l]));
            window.history.replaceState(null, "", `${base}?t=${id}`); // keep the URL in sync without remounting
          }
          return res;
        },
      }),
  );

  const { messages, sendMessage, setMessages, status, stop, error } = useChat({
    id: threadId ?? undefined,
    messages: initialMessages,
    transport,
    onError: (e) => toast.error(errorText(e)),
    // The coach saved or corrected a memory: bring the read up to date in the background, no re-read.
    onFinish: async ({ message }) => {
      if (!changedMemory(message)) return;
      setProfile({ status: "running" });
      setProfile(await syncModel(personId));
    },
  });
  const [profile, setProfile] = useState<ModelSync | { status: "running" } | null>(null);

  const busy = status === "submitted" || status === "streaming";

  // The card is sized to the screen so only the message list scrolls, never the page.
  const wrap = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLElement>(null);
  const card = useRef<HTMLElement>(null);
  const [showThreads, setShowThreads] = useState(false);
  useEffect(() => {
    const fit = () => {
      if (!wrap.current || !card.current) return;
      // visualViewport shrinks when a phone keyboard opens, keeping the message box on screen.
      const viewport = window.visualViewport?.height ?? window.innerHeight;
      wrap.current.style.setProperty("--chat-h", `${chatHeight(viewport, card.current.getBoundingClientRect().top + window.scrollY)}px`);
    };
    fit();
    // Anything above the card changing height moves it: the conversation list on phones, the person's name
    // wrapping after a rename, a font loading. The body covers all of them.
    const ro = new ResizeObserver(fit);
    ro.observe(document.body);
    if (side.current) ro.observe(side.current);
    window.addEventListener("resize", fit);
    window.visualViewport?.addEventListener("resize", fit);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", fit);
      window.visualViewport?.removeEventListener("resize", fit);
    };
  }, []);

  // Follow new messages, unless the user scrolled up to read older ones.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const follow = useCallback(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(follow, [follow, messages, status, profile]);

  // Replies that were already there when the page opened are shown whole; new ones arrive text by text.
  const [opened] = useState(() => new Set(initialMessages.map((m) => m.id)));
  const last = messages.at(-1);
  const waiting = busy && !(last?.role === "assistant" && last.parts.some((p) => p.type === "text" && p.text));

  function send(text: string, extra?: { improve: string }) {
    const t = text.trim();
    if (!t || busy) return;
    lastSent.current = t;
    stick.current = true;
    sendMessage({ text: t }, { body: { threadId: current, ...extra } });
    setInput("");
  }

  // Opened from a score's "Improve this": ask once, straight away. The ref survives a dev double-mount.
  const asked = useRef(false);
  useEffect(() => {
    if (!improve || asked.current || !canChat) return;
    asked.current = true;
    send(improve.ask, { improve: improve.signal });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  return (
    <div ref={wrap} className="grid gap-4 lg:grid-cols-[240px_1fr] lg:gap-6">
      <aside ref={side} className="space-y-2 lg:max-h-[var(--chat-h,70dvh)] lg:overflow-y-auto lg:overscroll-contain">
        <div className="flex gap-2">
          <Link href={base} className="btn-ghost h-9 flex-1">+ New conversation</Link>
          {list.length > 0 && (
            <button type="button" className="btn-ghost h-9 px-4 lg:hidden" aria-expanded={showThreads} aria-controls="coach-threads" onClick={() => setShowThreads((v) => !v)}>
              Conversations ({list.length})
            </button>
          )}
        </div>
        <ul id="coach-threads" className={`space-y-1 lg:block ${showThreads ? "" : "hidden"}`}>
          {list.map((t) => (
            <li key={t.id} className="group flex items-center gap-1">
              {renaming === t.id ? (
                <form
                  className="min-w-0 flex-1"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (renameSettled.current) return;
                    renameSettled.current = true;
                    const title = String(new FormData(e.currentTarget).get("title") ?? "").trim();
                    setRenaming(null);
                    if (!title || title === t.title) return;
                    const r = await renameThread(t.id, title);
                    if (r?.error) toast.error(r.error);
                    else setList((l) => l.map((x) => (x.id === t.id ? { ...x, title: title.slice(0, 80) } : x)));
                  }}
                >
                  <input
                    name="title" defaultValue={t.title} maxLength={80} autoFocus aria-label="Conversation name"
                    onKeyDown={(e) => {
                      if (e.key !== "Escape") return;
                      renameSettled.current = true; // cancel: the blur from unmounting must not save
                      setRenaming(null);
                    }}
                    onBlur={(e) => !renameSettled.current && e.currentTarget.form?.requestSubmit()}
                    className="input h-9 px-3"
                  />
                </form>
              ) : (
                <Link
                  href={`${base}?t=${t.id}`}
                  className={`min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-sm transition ${t.id === current ? "bg-ink-3 text-paper" : "text-muted hover:bg-ink-2 hover:text-paper"}`}
                >
                  {t.title}
                </Link>
              )}
              <button
                aria-label={`Rename ${t.title}`} className="px-1 text-xs text-dim hover:text-paper sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                onClick={() => startRename(t.id)}
              >
                ✎
              </button>
              <ConfirmButton
                ariaLabel={`Delete ${t.title}`}
                className="px-1 text-xs text-dim hover:text-heart sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                action={() => trashItem("thread", t.id)}
                title="Delete this conversation?"
                description={<>&ldquo;{t.title}&rdquo; moves to the trash; restore it from Trash within 30 days. Facts it saved to the timeline stay.</>}
                confirmLabel="Move to trash"
                onDone={() => {
                  toast.success("Conversation moved to trash");
                  setList((l) => l.filter((x) => x.id !== t.id));
                  if (t.id === current) {
                    // Deleted the open conversation: start fresh so the next message can't go to a trashed thread.
                    stop();
                    setCurrent(null);
                    setMessages([]);
                    window.history.replaceState(null, "", base);
                  }
                }}
              >
                ✕
              </ConfirmButton>
            </li>
          ))}
        </ul>
      </aside>

      <section ref={card} className="card flex h-[var(--chat-h,70dvh)] flex-col overflow-hidden">
        <div
          ref={scroller}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 sm:p-6" aria-live="polite"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {messages.length === 0 && (
            <div className="grid h-full place-items-center py-10 text-center">
              <div>
                <p className="display text-2xl">{self ? "About you." : "Talk it through."}</p>
                <p className="mx-auto mt-2 max-w-sm text-sm text-muted">
                  {self
                    ? "Talk about yourself: your patterns, what you're like over text, what you care about. What you tell me here goes to your profile, which every person's coach uses."
                    : `Tell me what happened with ${personName}. I remember what you tell me and keep their read up to date, with or without a chat.`}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {(self ? selfStarters : starters(personName.split(" ")[0].toLowerCase())).map((s) => (
                    <button key={s} className="chip hover:border-heart/50 hover:text-paper" disabled={!canChat} onClick={() => send(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
          {messages.map((m) => <Message key={m.id} m={m} live={!opened.has(m.id)} onGrow={follow} />)}
          {waiting && <Typing />}
          {profile && profile.status !== "current" && (
            <p className="text-xs text-dim" aria-live="polite">
              {profile.status === "running" ? (
                <span className="animate-pulse">Updating {personName}&apos;s read with this…</span>
              ) : profile.status === "failed" ? (
                <>Couldn&apos;t update the read{profile.error ? `: ${profile.error}` : ""}. It will catch up when you open it.</>
              ) : (
                <>
                  <span className="text-mint">{profile.status === "created" ? "Read created from what you've told me." : "Read updated."}</span>{" "}
                  {profile.whatChanged} <Link href={`/people/${personId}`} className="text-heart underline-offset-4 hover:underline">Open the read</Link>
                </>
              )}
            </p>
          )}
          {error && !busy && <p className="text-sm text-heart">{errorText(error)}</p>}
        </div>

        <form
          className="flex items-end gap-2 border-t border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <textarea
            value={input} onChange={(e) => setInput(e.target.value)} rows={2} maxLength={4000}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder={!canChat ? "Add an AI key in Settings to chat" : self ? "Ask about yourself, or tell me something about you" : `What happened with ${personName}?`}
            disabled={!canChat}
            aria-label="Message"
            className="input h-auto min-h-11 flex-1 resize-none py-3"
          />
          {busy ? (
            <button type="button" className="btn-ghost" onClick={stop}>Stop</button>
          ) : (
            <button className="btn-primary" disabled={!canChat || !input.trim()}>Send</button>
          )}
        </form>
      </section>
    </div>
  );
}

/** Did this assistant turn save or correct a memory? */
function changedMemory(m: UIMessage) {
  return m.parts.some((p) => {
    if (!("state" in p) || p.state !== "output-available") return false;
    const out = p.output as { saved?: boolean; updated?: boolean } | undefined;
    return (p.type === "tool-remember" && !!out?.saved) || (p.type === "tool-correct" && !!out?.updated);
  });
}

const bubble = "w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm leading-relaxed";

function Typing() {
  return (
    <div role="status" className={`${bubble} flex gap-1 rounded-bl-md bg-ink-3 py-3.5`}>
      <span className="sr-only">Typing…</span>
      {[0, 150, 300].map((ms) => <span key={ms} aria-hidden className="size-1.5 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${ms}ms` }} />)}
    </div>
  );
}

/** What this reply saved or corrected in memory, for the quiet "noted" under it. */
const noted = (m: UIMessage) =>
  m.parts.flatMap((p) => {
    if (!("state" in p) || p.state !== "output-available") return [];
    const out = p.output as { saved?: boolean | string; updated?: boolean; text?: string; retired?: string } | undefined;
    if ((p.type === "tool-remember" || p.type === "tool-rememberMe") && out?.saved) return [out.text ?? ""];
    if (p.type === "tool-correct" && out?.updated) return [typeof out.saved === "string" ? out.saved : `removed: ${out.retired}`];
    return [];
  });

function Message({ m, live, onGrow }: { m: UIMessage; /** Arrived on this page: its texts appear one by one. */ live: boolean; onGrow: () => void }) {
  const mine = m.role === "user";
  // Replies stored before texts were split are Markdown: the same stripping makes them readable.
  const texts = m.parts.flatMap((p) => (p.type !== "text" || !p.text ? [] : mine || draftOf(p.text) !== null ? [p.text] : toBubbles(p.text, false)));
  const [shown, setShown] = useState(live && !mine ? 0 : Infinity);
  const next = texts[shown];
  useEffect(() => {
    onGrow();
    if (next === undefined) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => setShown((n) => n + 1), still ? 0 : Math.min(1_500, next.length * 25));
    return () => clearTimeout(t);
  }, [next, shown, onGrow]);
  const details = useReplyDetails();
  if (!texts.length) return null;

  if (mine) return <div className="flex flex-col items-end gap-1.5">{texts.map((t, i) => <p key={i} className={`${bubble} rounded-br-md bg-heart text-ink`}>{t}</p>)}</div>;
  const saved = noted(m);
  return (
    <div className="flex flex-col items-start gap-1.5">
      {texts.slice(0, shown).map((t, i) => {
        const draft = draftOf(t);
        return draft === null ? <p key={i} className={`${bubble} rounded-bl-md bg-ink-3`}>{t}</p> : <Draft key={i} text={draft} />;
      })}
      {next !== undefined ? <Typing /> : (
        <>
          {saved.length > 0 && <p className="px-1 text-[11px] text-dim" title={saved.join("\n")}>noted</p>}
          {details && <Why id={m.id} />}
        </>
      )}
    </div>
  );
}

/** A message for the user to send: in their own colour, with a way to take it. */
function Draft({ text }: { text: string }) {
  return (
    <div className="flex w-full items-end gap-2">
      <p className={`${bubble} rounded-br-md bg-heart text-ink`}><span className="sr-only">Message to send: </span>{text}</p>
      <button
        type="button" className="chip shrink-0 hover:border-heart/50 hover:text-paper"
        onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select the text instead."))}
      >
        Copy
      </button>
    </div>
  );
}

type Trace = {
  provider?: string; model?: string; steps?: number; focus?: string[]; edges?: number; memories?: number;
  findings?: { kind: string; isNew?: boolean }[]; tools?: { name: string; chars: number }[];
  notes?: string; mode?: string; history?: { messages: number; summarised: boolean }; chars?: { context: number; budget: number };
};

/** What this reply was built from (Settings, "Show reply details"): loaded when opened, so nothing extra travels with every message. */
function Why({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [trace, setTrace] = useState<Trace | null | "loading">(null);
  const toggle = async () => {
    setOpen((v) => !v);
    if (trace) return;
    setTrace("loading");
    setTrace(((await loadTrace(id).catch(() => null)) as Trace | null) ?? {});
  };
  const t = trace && trace !== "loading" ? trace : null;
  return (
    <div className="max-w-full px-1 text-xs text-dim">
      <button type="button" className="underline-offset-4 hover:text-paper hover:underline" aria-expanded={open} onClick={toggle}>why?</button>
      {open && (
        trace === "loading" ? <p className="mt-1">Loading…</p> : !t?.model ? <p className="mt-1">No details were kept for this reply.</p> : (
          <ul className="mt-1 space-y-0.5">
            <li>About: {t.focus?.length ? t.focus.join(", ") : "nothing named in memory"}</li>
            <li>From memory: {t.memories ?? 0} memories, {t.edges ?? 0} links{t.findings?.length ? `, findings: ${t.findings.map((f) => `${f.kind.replace("_", " ")}${f.isNew ? " (new)" : ""}`).join(", ")}` : ""}</li>
            <li>Looked up: {t.tools?.length ? t.tools.map((x) => `${x.name.replace("_", " ")} (${x.chars} chars)`).join(", ") : "nothing more"}, in {t.steps} step{t.steps === 1 ? "" : "s"}</li>
            <li>Conversation: {t.history?.messages ?? 0} messages{t.history?.summarised ? " plus a summary of the earlier part" : ""}</li>
            <li>{t.provider} {t.model}{t.chars ? `; context ${t.chars.context.toLocaleString()} of ${t.chars.budget.toLocaleString()} chars` : ""}</li>
            {t.notes && <li className="whitespace-pre-wrap">Notes{t.mode ? ` (${t.mode})` : ""}: {t.notes}</li>}
          </ul>
        )
      )}
    </div>
  );
}
