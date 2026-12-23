"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { gzipSync, strToU8 } from "fflate";
import { ChevronRight, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { parseFiles, parseWhatsApp, type ParsedChat } from "@/lib/parsers";
import { namesMatch, trimToNew } from "@/lib/merge";
import { capText, uploadParts } from "@/lib/upload";
import { removeChat } from "@/app/actions";
import { Button, Segmented } from "./ui/controls";
import { LocalDate } from "./ui/local-date";

const summary = "flex min-h-11 cursor-pointer list-none items-center font-medium text-muted transition-colors hover:text-fg [&::-webkit-details-marker]:hidden";

type Existing = { myName: string; theirName: string; lastAt: number } | null;
const looksLike = (sender: string, personName: string) => sender.toLowerCase().includes(personName.toLowerCase().split(" ")[0]);
const known = (matches: string[]) => (matches.length === 1 ? matches[0] : undefined);
const fmt = (ts: number) => new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function ChatUploader({ personId, personName, existing, selfNames = [] }: {
  personId: string; personName: string; existing: Existing;
  /** Names the user picked as "me" in earlier uploads (any person): preselected when one is in this chat. */
  selfNames?: string[];
}) {
  const hasChat = !!existing;
  const [open, setOpen] = useState(!hasChat);
  const [chat, setChat] = useState<ParsedChat | null>(null);
  const [me, setMe] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  // Long chats go up in parts: which one is on its way.
  const [part, setPart] = useState<{ at: number; of: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Uncontrolled: a long chat pasted on a phone shouldn't re-render the page on every change.
  const box = useRef<HTMLTextAreaElement>(null);
  // The box unmounts while the "which one is you" step shows; this puts the text back when the user goes Back.
  const [kept, setKept] = useState("");
  const router = useRouter();

  // On a phone, pasting is the main way in: show the box without an extra tap. A ref callback, so it runs
  // each time the box appears (after "Add newer export", after Back), not only on first render.
  const openOnPhone = useCallback((el: HTMLDetailsElement | null) => {
    if (el && (kept || matchMedia("(hover: none)").matches)) el.open = true;
  }, [kept]);

  /** `pasted`: the text the chat was read from, when it came from the paste box. */
  function accept(c: ParsedChat, pasted?: string) {
    if (!c.messages.length)
      return toast.error(
        pasted === undefined
          ? "Couldn't find any messages in that file."
          : `Couldn't find WhatsApp messages in that text. It starts with: "${pasted.trim().slice(0, 60)}". Each message should start with a date and time.`,
        { duration: 10_000 },
      );
    setChat(c);
    // Same chat as before? Reuse who "me" was. Then a name picked as "me" before, in any chat. Otherwise guess the
    // sender whose name doesn't look like the person's.
    const guess =
      (existing && c.senders.includes(existing.myName) ? existing.myName : undefined) ??
      // Only when it settles it: one sender known as "me", and not the person (a wrong pick once must not stick).
      known(c.senders.filter((s) => selfNames.includes(s) && !looksLike(s, personName))) ??
      c.senders.find((s) => !looksLike(s, personName)) ?? c.senders[1] ?? c.senders[0];
    setMe(guess);
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    try {
      accept(await parseFiles([...files]));
    } catch (e) {
      toast.error((e as Error).message || "Couldn't read that file");
    }
  }

  function readPasted() {
    const text = box.current?.value ?? "";
    if (!text.trim()) return toast.error("Paste your WhatsApp messages in the box first.");
    setKept(text);
    accept({ ...parseWhatsApp(text), source: "PASTE" }, text);
  }

  async function fromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (box.current && text) box.current.value = text;
    } catch {
      // No clipboard access (older browser, permission denied): paste by hand.
      toast.info("Press and hold in the box, then tap Paste.");
    }
    box.current?.focus();
  }

  async function upload() {
    if (!chat || !me) return;
    // Group chats: keep only you and the most active other person.
    const theirName = chat.senders.find((s) => s !== me);
    if (!theirName) return toast.error(`This chat only has messages from ${me}. Export a chat with both of you in it.`);
    const pair = chat.messages.filter((m) => m.sender === me || m.sender === theirName);
    const sameChat = existing?.myName === me && existing?.theirName === theirName;
    if (!sameChat && pair.length < 10) return toast.error(`Only ${pair.length} messages between you and ${theirName}. Need at least 10.`);
    // Re-export of a chat we already have: only send what can be new (plus a day of overlap for exact de-dupe).
    const messages = sameChat ? trimToNew(pair, existing.lastAt) : pair;
    if (sameChat && !messages.length) return toast.info(`Nothing new. You already have everything up to ${fmt(existing.lastAt)}.`);
    setBusy(true);
    // Oldest first: the first part creates (or replaces) the chat, the others merge into it.
    const parts = uploadParts(messages.map((m) => ({ ...m, text: capText(m.text) })));
    const send = async (msgs: typeof messages) => {
      const body = gzipSync(strToU8(JSON.stringify({ source: chat.source, myName: me, theirName, messages: msgs, tzOffset: new Date().getTimezoneOffset() })));
      const res = await fetch(`/api/people/${personId}/chat`, { method: "POST", body, headers: { "content-type": "application/octet-stream" } });
      const json = await res.json().catch(() => ({ error: `Upload failed (${res.status})` }));
      if (!res.ok) throw new Error(json.error);
      return json;
    };
    try {
      setPart(parts.length > 1 ? { at: 1, of: parts.length } : null);
      const json = await send(parts[0]);
      for (let i = 1; i < parts.length; i++) {
        setPart({ at: i + 1, of: parts.length });
        try {
          const r = await send(parts[i]);
          json.msgCount = r.msgCount;
          if (json.mode === "merged") {
            json.added = (json.added ?? 0) + (r.added ?? 0);
            json.to = r.to ?? json.to;
            json.from ??= r.from;
          }
        } catch (e) {
          // What is saved stays saved; sending again only adds what is missing (exact de-dupe on merge).
          router.refresh(); // the chat as far as it got
          throw new Error(`Saved ${i} of ${parts.length} parts, then: ${(e as Error).message || "upload failed"}. Save again to add the rest.`);
        }
      }
      if (json.mode !== "merged")
        toast.success(`${json.msgCount.toLocaleString()} messages with ${theirName} saved to ${personName}`, {
          duration: 12_000,
          action: {
            label: "Undo",
            onClick: async () => {
              const r = await removeChat(json.id).catch(() => ({ error: "Couldn't undo. Use “Wrong chat?” on this page." }));
              if (r?.error) toast.error(r.error);
              else toast.success(json.mode === "replaced" ? "Undone. Your previous chat is back." : "Undone. Chat removed.");
            },
          },
        });
      else if (json.added) toast.success(`Added ${json.added.toLocaleString()} new messages (${fmt(json.from)} – ${fmt(json.to)}). Older ones were already saved.`);
      else toast.info(`Nothing new. You already have everything up to ${fmt(existing!.lastAt)}.`);
      setChat(null);
      setOpen(false);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message || "Upload failed");
    } finally {
      setBusy(false);
      setPart(null);
    }
  }

  const them = chat?.senders.find((s) => s !== me);
  const replaces = existing && them && (existing.myName !== me || existing.theirName !== them) ? existing.theirName : null;

  if (!open)
    return <button type="button" className="btn-ghost" onClick={() => setOpen(true)}>Add newer export</button>;

  const senders = chat?.senders.slice(0, 8) ?? [];
  return (
    <section className="card w-full p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <h2 className="mr-auto text-base font-semibold">{hasChat ? "Add a newer export" : `Add your chat with ${personName}`}</h2>
        {hasChat && !busy && <button type="button" className="btn-icon -mt-1.5 -mr-2" aria-label="Close" onClick={() => { setChat(null); setOpen(false); }}><X className="size-4" /></button>}
      </div>
      {existing && (
        <p className="mt-1 max-w-prose text-muted">
          You have messages up to <strong className="font-medium text-fg"><LocalDate at={existing.lastAt} options={{ day: "numeric", month: "short" }} /></strong>. Drop a fresh export of the same chat and only newer messages get added. A chat with different people replaces it.
        </p>
      )}

      {!chat ? (
        <>
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}
            className={`mt-4 flex w-full flex-col items-center rounded-xl border border-dashed px-6 py-10 text-center transition-[background-color,border-color,scale] duration-100 active:scale-[.99] ${drag ? "border-accent bg-accent/5" : "border-control hover:border-dim hover:bg-fill/50"}`}
          >
            <Upload className="size-5 text-muted" />
            <span className="mt-3 font-medium">{drag ? "Drop it here" : "Choose your export, or drop it here"}</span>
            <span className="mt-1 text-[13px] text-dim">A .txt, .zip or .json file. It is read in your browser first.</span>
          </button>
          <input ref={input} type="file" accept=".txt,.zip,.json,text/plain,application/zip,application/json" multiple hidden onChange={(e) => onFiles(e.target.files)} />

          <div className="mt-3 divide-y divide-line border-y border-line">
            <details className="group">
              <summary className={summary}><span className="mr-auto">How to export a chat</span><ChevronRight className="size-4 text-dim transition-transform duration-150 group-open:rotate-90" /></summary>
              <div className="max-w-prose space-y-2 pb-4 text-muted">
                <p><strong className="font-medium text-fg">WhatsApp:</strong> open the chat, tap the contact name or the menu, then Export chat, Without media. Upload the .txt or .zip.</p>
                <p><strong className="font-medium text-fg">Instagram:</strong> Accounts Center, Your information, Download your information, Messages, in JSON format. Upload the <code>message_1.json</code> files from that person&apos;s folder, or the folder zipped.</p>
              </div>
            </details>
            <details ref={openOnPhone} className="group">
              <summary className={summary}><span className="mr-auto">Paste WhatsApp text instead</span><ChevronRight className="size-4 text-dim transition-transform duration-150 group-open:rotate-90" /></summary>
              <div className="pb-4">
                <p className="text-muted">Select messages in the WhatsApp chat and tap Copy, or copy the text of an exported chat. Both work.</p>
                <label className="sr-only" htmlFor="paste-box">WhatsApp text</label>
                <textarea
                  id="paste-box" ref={box} rows={6} defaultValue={kept} autoCapitalize="off" autoCorrect="off" spellCheck={false}
                  className="input mt-3 h-auto resize-y py-2"
                  placeholder={"[14/11, 9:41 pm] Riya: hey\n14/11/26, 9:42 pm - You: hi"}
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className="btn-primary" onClick={readPasted}>Use this text</button>
                  <button type="button" className="btn-ghost" onClick={fromClipboard}>Paste from clipboard</button>
                </div>
              </div>
            </details>
          </div>
        </>
      ) : (
        <div className="mt-4 space-y-5">
          <p className="text-muted">
            Found <strong className="font-medium tabular-nums text-fg">{chat.messages.length.toLocaleString()}</strong> messages from{" "}
            {new Date(chat.messages[0].ts).toLocaleDateString()} to {new Date(chat.messages.at(-1)!.ts).toLocaleDateString()}.
          </p>
          <div>
            <p className="label">Which one is you?</p>
            <Segmented label="Which one is you?" name="me" value={me} options={senders.map((s) => [s, s] as const)} onChange={setMe} />
          </div>
          {them && (
            <div className="space-y-2">
              <p className="text-muted">Chat between <strong className="font-medium text-fg">{me}</strong> and <strong className="font-medium text-fg">{them}</strong>, saving to <strong className="font-medium text-fg">{personName}</strong>.</p>
              {!namesMatch(personName, them) && (
                <p role="alert" className="rounded-lg bg-warn/10 px-3.5 py-2.5 text-warn">
                  This page is for {personName}, but this chat is with {them}. Wrong person? If it&apos;s the same person under another name, carry on.
                </p>
              )}
              {replaces && <p className="text-muted">This replaces the current chat with {replaces}. That one goes to Trash, and comes back if you undo.</p>}
            </div>
          )}
          <label className="flex min-h-ctl cursor-pointer items-center gap-2.5">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="check" />
            I&apos;m part of this conversation and I&apos;ll keep what I learn here private.
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" pending={busy} disabled={!consent || !me} onClick={upload}>Save chat</Button>
            <button type="button" className="btn-ghost" disabled={busy} onClick={() => setChat(null)}>Back</button>
            {busy && <p role="status" className="text-[13px] tabular-nums text-muted">{part ? `Saving part ${part.at} of ${part.of}` : "Encrypting and saving"}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
