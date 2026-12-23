"use client";

import { useActionState, useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { Ellipsis, EyeOff, Pencil, Pin, PinOff } from "lucide-react";
import { toast } from "sonner";
import { pinTrait, saveTrait, type ActionState } from "@/app/actions";
import { Button } from "./ui/controls";
import { Dialog } from "./ui/dialog";
import { Menu } from "./ui/menu";
import { useOptimisticList } from "./use-optimistic-list";

type Trait = { id: string; kind: string; text: string; scope: string; relation: string | null; confidence: number; support: number; people: number; source: string; edited: boolean; pinned: boolean; noEvidence: boolean };
type VoiceSummary = { count: number; medianWords: number; lowerStart: number; emojiShare: number; topEmoji: string[]; words: string[]; burst: number; questionMark: number };

const KINDS: [string, string][] = [
  ["INTEREST", "Interests"], ["HOBBY", "Hobbies"], ["VALUE", "What you value"], ["HABIT", "Habits"], ["TEXTING", "How you text"],
  ["AFFECTION", "How you show care"], ["STRENGTH", "Strengths"], ["BLIND_SPOT", "Blind spots"], ["PATTERN", "Patterns"], ["FACT", "Facts"],
];
const LABEL = Object.fromEntries(KINDS);
const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The user's own profile: what every person's coach knows about them, and theirs to correct. */
export function SelfProfileView({ summary, traits, voice, people }: { summary: string | null; traits: Trait[]; voice: VoiceSummary | null; people: number }) {
  const { shown, trash } = useOptimisticList(traits);
  const [editing, setEditing] = useState<Trait | null>(null);
  const grouped = KINDS.map(([k, label]) => ({ k, label, items: shown.filter((t) => t.kind === k) })).filter((g) => g.items.length);
  return (
    <div className="arrive space-y-6">
      <header>
        <div className="flex items-center justify-between gap-4">
          <h1 className="title">You</h1>
          <Link href="/me/coach" className="btn-primary">Coach me</Link>
        </div>
        <p className="mt-2 max-w-prose text-muted">
          What botmon has learned about you from your own side of your chats, and what you told the coach. Every person&apos;s coach uses it. It stays when you delete a person, and nothing here is about them.
        </p>
      </header>

      {summary && <p className="card p-5 text-[15px] leading-relaxed sm:p-6">{summary}</p>}

      {voice && (
        <section className="card p-5 sm:p-6">
          <h2 className="text-sm font-semibold">How you text</h2>
          <p className="mt-0.5 text-[13px] text-dim">Measured from {voice.count.toLocaleString("en")} of your own messages{people > 1 ? " across your chats" : ""}. Drafts for a person with no chat use this.</p>
          <dl className="mt-4 grid gap-x-10 gap-y-2.5 sm:grid-cols-2">
            <Habit label="Typical message" value={`${voice.medianWords} word${voice.medianWords === 1 ? "" : "s"}`} />
            <Habit label="Start in lowercase" value={pct(voice.lowerStart)} />
            <Habit label="With emoji" value={voice.emojiShare < 0.02 ? "Almost none" : `${pct(voice.emojiShare)}${voice.topEmoji.length ? `, mostly ${voice.topEmoji.slice(0, 4).join(" ")}` : ""}`} />
            <Habit label="Messages in a row" value={voice.burst >= 1.8 ? `Often ${Math.round(voice.burst)}` : "Usually one"} />
          </dl>
          {voice.words.length > 0 && <p className="mt-4 flex flex-wrap items-center gap-1.5"><span className="mr-1 text-muted">Your words</span>{voice.words.map((w) => <span key={w} className="chip">{w}</span>)}</p>}
        </section>
      )}

      <TraitForm />

      {grouped.length === 0 ? (
        <div className="card px-5 py-12 text-center">
          <h2 className="text-base font-semibold">Nothing learned yet</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted">It fills in as your chats are read and as you tell the coach about yourself. You can also add something above.</p>
        </div>
      ) : (
        grouped.map((g) => (
          <section key={g.k}>
            <h2 className="mb-2 text-[13px] font-semibold text-muted">{g.label}</h2>
            <ul className="card divide-y divide-line">
              {g.items.map((t) => (
                <TraitRow
                  key={t.id} t={t} onEdit={() => setEditing(t)}
                  onHide={() => trash("trait", t.id, { said: "Hidden from your profile", note: "No coach uses it, and reads won't bring it back." })}
                />
              ))}
            </ul>
          </section>
        ))
      )}
      {editing && <Dialog title="Edit" onClose={() => setEditing(null)}><TraitForm trait={editing} onDone={() => setEditing(null)} /></Dialog>}
    </div>
  );
}

const Habit = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="text-right font-medium tabular-nums">{value}</dd></div>
);

function TraitRow({ t, onEdit, onHide }: { t: Trait; onEdit: () => void; onHide: () => void }) {
  // The pin shows at once and goes back if it didn't save.
  const [pinned, setPinned] = useOptimistic(t.pinned);
  const [, start] = useTransition();
  const pin = () =>
    start(async () => {
      setPinned(!t.pinned);
      const r = await pinTrait(t.id, !t.pinned).catch(() => ({ error: "Couldn't save that. Try again." }));
      if (r?.error) toast.error(r.error);
    });
  const where = t.source === "USER" ? "You said so" : t.noEvidence ? "Seen before; its chats are gone" : t.scope === "GLOBAL" ? `With ${t.people} people` : `With your ${(t.relation ?? "").toLowerCase()}`;
  return (
    <li className="flex items-start gap-3 py-3 pr-2 pl-4 sm:pl-5">
      <div className="min-w-0 flex-1">
        <p>{t.text}{pinned && <Pin className="ml-1.5 inline size-3.5 -translate-y-px fill-current text-dim" aria-label="Pinned" />}</p>
        <p className="mt-0.5 text-xs text-dim">
          {where}
          {t.support > 0 && ` · ${t.support} time${t.support === 1 ? "" : "s"}`}
          {t.source !== "USER" && ` · ${t.confidence >= 0.7 ? "sure" : t.confidence >= 0.45 ? "fairly sure" : "a hint"}`}
          {t.edited && " · edited by you"}
        </p>
      </div>
      <div className="-my-1.5">
        <Menu label="Options" trigger={<Ellipsis className="size-4" />}>
          <button type="button" className="row" onClick={pin}>{pinned ? <><PinOff className="size-4" />Unpin</> : <><Pin className="size-4" />Pin</>}</button>
          <button type="button" className="row" onClick={onEdit}><Pencil className="size-4" />Edit</button>
          <button type="button" className="row text-danger hover:text-danger" onClick={onHide}><EyeOff className="size-4" />Hide</button>
        </Menu>
      </div>
    </li>
  );
}

function TraitForm({ trait, onDone }: { trait?: Trait; onDone?: () => void }) {
  const [text, setText] = useState(trait?.text ?? "");
  const [kind, setKind] = useState(trait?.kind ?? "INTEREST");
  const [, action, pending] = useActionState<ActionState, FormData>(async (prev, form) => {
    const r = await saveTrait(prev, form).catch(() => ({ error: "Couldn't save it. Try again." }));
    if (r?.error) toast.error(r.error); // what was typed stays in the box
    else {
      toast.success(trait ? "Saved" : "Added");
      if (!trait) setText("");
      onDone?.();
    }
    return r;
  }, undefined);
  return (
    <form action={action} className={`flex flex-wrap gap-2 ${trait ? "mt-5" : ""}`}>
      {trait && <input type="hidden" name="id" value={trait.id} />}
      <select name="kind" aria-label="Kind" className={`select ${trait ? "" : "sm:w-44"}`} value={kind} onChange={(e) => setKind(e.target.value)}>
        {KINDS.map(([k]) => <option key={k} value={k}>{LABEL[k]}</option>)}
      </select>
      <input name="text" aria-label="About you" className="input min-w-0 flex-1" required maxLength={200} value={text} onChange={(e) => setText(e.target.value)} placeholder="Plays football on Sundays" autoComplete="off" />
      <Button pending={pending}>{trait ? "Save" : "Add"}</Button>
    </form>
  );
}
