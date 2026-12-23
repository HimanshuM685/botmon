"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowDown, ArrowUp, Ellipsis, MessagesSquare, Pencil, Square, SquarePen, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { loadTrace, renameThread, trashItem } from "@/app/actions";
import { syncModel, type ModelSync } from "@/lib/model-sync";
import { draftOf, toBubbles } from "@/lib/ai/humanize";
import { ConfirmButton } from "./confirm-button";
import { useReplyDetails } from "./reply-details";
import { CopyButton } from "./ui/controls";
import { Menu } from "./ui/menu";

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
    // The coach saved or corrected a memory: bring the read up to date in the background, no re-read.
    onFinish: async ({ message }) => {
      if (!changedMemory(message)) return;
      setProfile({ status: "running" });
      setProfile(await syncModel(personId));
    },
  });
  const [profile, setProfile] = useState<ModelSync | { status: "running" } | null>(null);

  const busy = status === "submitted" || status === "streaming";

  // Follow new messages, unless the user scrolled up to read older ones.
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const follow = useCallback(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);
  useEffect(follow, [follow, messages, status, profile]);
  // Scrolled up: offer the way back down.
  const [away, setAway] = useState(false);

  // The box grows with what is typed, up to its max height, then scrolls.
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
    follow(); // a taller box leaves less room for the messages
  }, [input, follow]);

  // iPhone: Safari slides the page until the cursor's line shows, which can leave Send under its own bar, where taps are lost.
  // This page is one screen tall, so while typing its end belongs at the end of what is visible.
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    let timer: ReturnType<typeof setTimeout>;
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const page = document.activeElement === box.current && view.scale === 1 && box.current?.closest("main");
        if (page) window.scrollBy({ top: page.getBoundingClientRect().bottom - view.height, behavior: "smooth" });
      }, 100); // once Safari's own slide has stopped
    };
    view.addEventListener("resize", settle);
    view.addEventListener("scroll", settle);
    return () => {
      clearTimeout(timer);
      view.removeEventListener("resize", settle);
      view.removeEventListener("scroll", settle);
    };
  }, []);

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

  const intro = self
    ? { title: "Talk about you", text: "Your patterns, what you're like over text, what you care about. What you say here goes to your profile, which every person's coach uses." }
    : { title: `What's going on with ${personName}?`, text: "Tell me what happened. I remember what you tell me and keep their read up to date, with or without a chat." };

  return (
    <div data-fill className="arrive flex min-h-0 flex-1 gap-8">
      <aside id="threads" popover="auto" aria-label="Conversations" className="drawer flex-col gap-0.5 lg:w-56 lg:shrink-0">
        <Link href={base} className="btn-ghost mb-2" onClick={closeDrawer}><SquarePen className="size-4" />New conversation</Link>
        {list.map((t) => (
          <div key={t.id} className={`group flex shrink-0 items-center rounded-lg transition-colors hover:bg-fill ${t.id === current ? "bg-fill" : ""}`}>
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
                  // Shown at once, put back if it didn't save.
                  const named = (name: string) => setList((l) => l.map((x) => (x.id === t.id ? { ...x, title: name } : x)));
                  named(title.slice(0, 80));
                  const r = await renameThread(t.id, title).catch(() => ({ error: "Couldn't rename it. Try again." }));
                  if (r?.error) {
                    named(t.title);
                    toast.error(r.error);
                  }
                }}
              >
                <input
                  name="title" defaultValue={t.title} maxLength={80} autoFocus aria-label="Conversation name"
                  onKeyDown={(e) => {
                    if (e.key !== "Escape") return;
                    e.preventDefault(); // keeps the drawer open on phones
                    renameSettled.current = true; // cancel: the blur from unmounting must not save
                    setRenaming(null);
                  }}
                  onBlur={(e) => !renameSettled.current && e.currentTarget.form?.requestSubmit()}
                  className="input"
                />
              </form>
            ) : (
              <>
                <Link
                  href={`${base}?t=${t.id}`} aria-current={t.id === current ? "page" : undefined} onClick={closeDrawer}
                  className={`flex h-ctl min-w-0 flex-1 items-center pl-2.5 ${t.id === current ? "font-medium" : "text-muted group-hover:text-fg"}`}
                >
                  <span className="truncate">{t.title}</span>
                </Link>
                <Menu
                  label={`Options for ${t.title}`} trigger={<Ellipsis className="size-4" />}
                  className="btn-icon pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100 pointer-fine:aria-expanded:opacity-100"
                >
                  <button type="button" className="row" onClick={() => startRename(t.id)}><Pencil className="size-4" />Rename</button>
                  <ConfirmButton
                    className="row text-danger hover:text-danger"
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
                    <Trash2 className="size-4" />Delete
                  </ConfirmButton>
                </Menu>
              </>
            )}
          </div>
        ))}
      </aside>

      <section aria-label="Conversation" className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col">
        <div className="-mt-3 mb-1 flex shrink-0 items-center justify-between lg:hidden">
          <button type="button" popoverTarget="threads" className="btn -ml-2 px-2 text-muted"><MessagesSquare className="size-4" />Conversations{list.length > 0 && ` (${list.length})`}</button>
          {messages.length > 0 && <Link href={base} className="btn-icon" aria-label="New conversation"><SquarePen className="size-4" /></Link>}
        </div>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={scroller} aria-live="polite"
            // A short conversation sits at the bottom, by the box: the top is off screen while a phone keyboard is open.
            // Always 1px to scroll on touch: a list too short to scroll would hand the drag to the page (app/(app)/layout.tsx).
            className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain pb-5 pointer-coarse:before:absolute pointer-coarse:before:top-0 pointer-coarse:before:h-[calc(100%+1px)] pointer-coarse:before:w-px *:first:mt-auto"
            onScroll={(e) => {
              const el = e.currentTarget, gap = el.scrollHeight - el.scrollTop - el.clientHeight;
              stick.current = gap < 80;
              setAway(gap > 240);
            }}
          >
            {messages.length === 0 && (
              <div className="flex min-h-full flex-col justify-end">
                <h2 className="text-xl font-semibold tracking-tight text-balance">{intro.title}</h2>
                <p className="mt-1.5 max-w-lg text-muted">{intro.text}</p>
                <div className="mt-5 flex flex-wrap gap-2">
                  {(self ? selfStarters : starters(personName.split(" ")[0].toLowerCase())).map((s) => (
                    <button key={s} type="button" className="btn-ghost font-normal" disabled={!canChat} onClick={() => send(s)}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => <Message key={m.id} m={m} live={!opened.has(m.id)} onGrow={follow} />)}
            {waiting && <Typing />}
            {profile && profile.status !== "current" && (
              <p className="text-[13px] text-dim">
                {profile.status === "running" ? (
                  <span className="inline-flex items-center gap-2"><span className="size-1.5 animate-pulse rounded-full bg-good" />Updating {personName}&apos;s read with this</span>
                ) : profile.status === "failed" ? (
                  <>Couldn&apos;t update the read{profile.error ? `: ${profile.error}` : ""}. It will catch up when you open it.</>
                ) : (
                  <>
                    <span className="text-good">{profile.status === "created" ? "Read created from what you've told me." : "Read updated."}</span>{" "}
                    {profile.whatChanged} <Link href={`/people/${personId}`} className="link">Open the read</Link>
                  </>
                )}
              </p>
            )}
            {error && !busy && <p role="alert" className="text-danger">{errorText(error)}</p>}
          </div>
          {away && (
            <button
              type="button" aria-label="Jump to the latest message" title="Jump to the latest message"
              className="float btn arrive absolute bottom-3 left-1/2 w-ctl -translate-x-1/2 rounded-full px-0"
              onClick={() => {
                stick.current = true;
                scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
              }}
            >
              <ArrowDown className="size-4" />
            </button>
          )}
        </div>

        {canChat ? (
          <form
            className="flex shrink-0 items-end gap-2 rounded-2xl border border-control bg-surface p-2 transition-[border-color,box-shadow] duration-100 focus-within:border-fg focus-within:ring-3 focus-within:ring-fg/10"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <textarea
              ref={box} value={input} onChange={(e) => setInput(e.target.value)} rows={1} maxLength={4000}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(input);
                }
              }}
              placeholder={self ? "Tell me something about you" : `What happened with ${personName}?`}
              aria-label="Message"
              className="max-h-44 min-w-0 flex-1 resize-none overscroll-contain bg-transparent px-2 py-[calc((var(--ctl)-24px)/2)] text-base leading-6 outline-none placeholder:text-dim sm:pointer-fine:text-[15px]"
            />
            {busy ? (
              <button type="button" className="btn-ghost w-ctl rounded-xl px-0" aria-label="Stop" title="Stop" onMouseDown={keepFocus} onClick={stop}><Square className="size-3.5 fill-current" /></button>
            ) : (
              <button className="btn-primary w-ctl rounded-xl px-0" aria-label="Send" title="Send" disabled={!input.trim()} onMouseDown={keepFocus}><ArrowUp className="size-4.5" /></button>
            )}
          </form>
        ) : (
          <p className="card shrink-0 px-5 py-3.5 text-muted">The coach runs on your own AI key. <Link href="/settings" className="link">Add one in Settings</Link></p>
        )}
      </section>
    </div>
  );
}

/** On Send and Stop: focus stays in the box, so a phone keyboard stays open between messages. */
const keepFocus = (e: React.MouseEvent) => e.preventDefault();

const closeDrawer = (e: React.MouseEvent) => e.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();

/** Did this assistant turn save or correct a memory? */
function changedMemory(m: UIMessage) {
  return m.parts.some((p) => {
    if (!("state" in p) || p.state !== "output-available") return false;
    const out = p.output as { saved?: boolean; updated?: boolean } | undefined;
    return (p.type === "tool-remember" && !!out?.saved) || (p.type === "tool-correct" && !!out?.updated);
  });
}

function Typing() {
  return (
    <div role="status" className="bubble-them flex self-start gap-1 py-3.5">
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

  if (mine) return <div className="flex flex-col items-end gap-1.5">{texts.map((t, i) => <p key={i} className="bubble-me arrive">{t}</p>)}</div>;
  const saved = noted(m);
  return (
    <div className="flex flex-col items-start gap-1.5">
      {texts.slice(0, shown).map((t, i) => {
        const draft = draftOf(t);
        return draft === null ? <p key={i} className="bubble-them arrive">{t}</p> : <Draft key={i} text={draft} />;
      })}
      {next !== undefined ? <Typing /> : (
        <>
          {saved.length > 0 && <p className="px-1 text-xs text-dim" title={saved.join("\n")}>Noted</p>}
          {details && <Why id={m.id} />}
        </>
      )}
    </div>
  );
}

/** A message for the user to send: in their own colour, with a way to take it. */
function Draft({ text }: { text: string }) {
  return (
    <div className="flex w-full items-center gap-1.5">
      <p className="bubble-me arrive"><span className="sr-only">Message to send: </span>{text}</p>
      <CopyButton text={text} />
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
      <button type="button" className="underline-offset-4 hover:text-fg hover:underline pointer-coarse:py-2" aria-expanded={open} onClick={toggle}>Why this reply?</button>
      {open && (
        trace === "loading" ? <span role="status" className="mt-2 block space-y-2"><span className="sr-only">Loading</span><span className="skel block h-3 w-56" /><span className="skel block h-3 w-40" /></span> : !t?.model ? <p className="mt-1">No details were kept for this reply.</p> : (
          <ul className="mt-1 space-y-0.5">
            <li>About: {t.focus?.length ? t.focus.join(", ") : "nothing named in memory"}</li>
            <li>From memory: {t.memories ?? 0} memories, {t.edges ?? 0} links{t.findings?.length ? `, findings: ${t.findings.map((f) => `${f.kind.replace("_", " ")}${f.isNew ? " (new)" : ""}`).join(", ")}` : ""}</li>
            <li>Looked up: {t.tools?.length ? t.tools.map((x) => `${x.name.replace("_", " ")} (${x.chars} chars)`).join(", ") : "nothing more"}, in {t.steps} step{t.steps === 1 ? "" : "s"}</li>
            <li>Conversation: {t.history?.messages ?? 0} messages{t.history?.summarised ? " plus a summary of the earlier part" : ""}</li>
            <li>{t.provider} {t.model}{t.chars ? `; context ${t.chars.context.toLocaleString("en")} of ${t.chars.budget.toLocaleString("en")} chars` : ""}</li>
            {t.notes && <li className="whitespace-pre-wrap">Notes{t.mode ? ` (${t.mode})` : ""}: {t.notes}</li>}
          </ul>
        )
      )}
    </div>
  );
}
