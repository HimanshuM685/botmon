"use client";

import { useActionState, useState } from "react";
import { ChevronDown, Ellipsis, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { edgeQuote, saveFact, type ActionState } from "@/app/actions";
import { syncModel } from "@/lib/model-sync";
import { MemoryMap, type MapEdge, type MapFinding, type MapLink, type MapRelation } from "./memory-map";
import { Button, Segmented } from "./ui/controls";
import { Dialog } from "./ui/dialog";
import { Menu } from "./ui/menu";
import { LocalDate } from "./ui/local-date";
import { useOptimisticList } from "./use-optimistic-list";

/** After the timeline changes, bring the read up to date in the background (no chat re-read). */
function updateRead(personId: string) {
  void syncModel(personId).then((r) => {
    if (r.status === "updated" || r.status === "created") toast.success(r.status === "created" ? "Read created from the timeline" : "Read updated", { description: r.whatChanged });
  });
}

type Fact = { id: string; kind: string; text: string; source: string; entities: string[]; feeling: string | null; valence: number | null; happenedAt: string | null; createdAt: string };

const KINDS = { EVENT: "Event", FACT: "Fact", PREFERENCE: "Preference", DATE: "Date" } as const;
const SOURCE = { ANALYSIS: "from a read", COACH: "from coach", USER: "added by you" } as const;
const FELT = { "-2": "Very bad", "-1": "Bad", "0": "Neutral", "1": "Good", "2": "Very good" } as const;
const DOT: Record<string, string> = { EVENT: "bg-accent", FACT: "bg-dim", PREFERENCE: "bg-good", DATE: "bg-warn" };

/** Facts come newest first, undated ones last: one group per month. */
function byMonth(facts: Fact[]) {
  const groups: { month: string; facts: Fact[] }[] = [];
  for (const f of facts) {
    const month = f.happenedAt?.slice(0, 7) ?? "";
    if (groups.at(-1)?.month !== month) groups.push({ month, facts: [] });
    groups.at(-1)!.facts.push(f);
  }
  return groups;
}

export function Timeline({ personId, personName, facts, links, relations = [], edges = [], findings = [], replaced = {} }: {
  personId: string; personName: string; facts: Fact[]; links: MapLink[];
  /** Graph edges between two topics, e.g. cheese IS_A milk product. */
  relations?: MapRelation[];
  /** Typed edges from the person or the user to a topic, and the stored findings, for the map. */
  edges?: MapEdge[];
  findings?: MapFinding[];
  /** memory id -> text of the older memory it corrected (that one is in the trash) */
  replaced?: Record<string, string>;
}) {
  const [filter, setFilter] = useState<string>("ALL");
  const [editing, setEditing] = useState<Fact | null>(null);
  const [view, setView] = useState<"list" | "map">("list");
  // A person, place or topic picked on the map (or by clicking a tag): only memories about it are listed.
  const [entity, setEntity] = useState<string | null>(null);
  const { shown: kept, trash } = useOptimisticList(facts);
  const shown = kept.filter((f) => (filter === "ALL" || f.kind === filter) && (!entity || f.entities.includes(entity)));

  return (
    <div className="arrive space-y-5">
      <FactForm personId={personId} placeholder={`Something about ${personName}, or what happened`} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented label="Filter" name="filter" value={filter} onChange={setFilter} options={[["ALL", `All ${kept.length}`], ["EVENT", "Events"], ["FACT", "Facts"], ["PREFERENCE", "Preferences"], ["DATE", "Dates"]]} />
        <Segmented label="View" name="view" value={view} onChange={setView} options={[["list", "List"], ["map", "Map"]]} />
      </div>

      {view === "map" && <MemoryMap name={personName} facts={kept} links={links} relations={relations} edges={edges} findings={findings} loadQuote={edgeQuote} selected={entity} onSelect={setEntity} />}

      {entity && (
        <button type="button" className="btn-ghost" onClick={() => setEntity(null)}><span className="text-muted">About</span> {entity} <X className="size-4 text-muted" aria-label="Show all" /></button>
      )}

      {shown.length === 0 ? (
        <div className="card px-5 py-12 text-center">
          <h2 className="text-base font-semibold">{facts.length ? "Nothing matches" : "Nothing here yet"}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-muted">{facts.length ? "Pick another type, or show all." : "It fills in from reads and from what you tell the coach. You can also add things yourself, above."}</p>
        </div>
      ) : byMonth(shown).map((g) => (
        <section key={g.month}>
          <h2 className="mb-2 text-[13px] font-semibold text-muted">{g.month ? <LocalDate at={g.month} options={{ month: "long", year: "numeric", timeZone: "UTC" }} /> : "No date"}</h2>
          <ul className="card divide-y divide-line">
            {g.facts.map((f) => (
              <li key={f.id} className="flex items-start gap-3 py-3 pr-2 pl-4 sm:pl-5">
                <span className={`mt-[7px] size-2 shrink-0 rounded-full ${DOT[f.kind]}`} />
                <div className="min-w-0 flex-1">
                  <p>{f.text}</p>
                  {replaced[f.id] && <p className="mt-0.5 text-[13px] text-dim">Replaces: <s>{replaced[f.id]}</s></p>}
                  <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-dim">
                    <span>
                      {KINDS[f.kind as keyof typeof KINDS]}
                      {f.happenedAt && <> · <LocalDate at={f.happenedAt} options={{ dateStyle: "medium", timeZone: "UTC" }} /></>}
                      {` · ${SOURCE[f.source as keyof typeof SOURCE]}`}
                      {f.feeling && <> · <span className={f.valence ? (f.valence > 0 ? "text-good" : "text-warn") : undefined}>felt {f.feeling}</span></>}
                    </span>
                    {f.entities.map((e) => (
                      <button key={e} type="button" onClick={() => setEntity(entity === e ? null : e)} aria-pressed={entity === e}
                        className={`chip transition-[background-color,color,scale] duration-100 hover:text-fg active:scale-95 pointer-coarse:h-8 ${entity === e ? "bg-fg text-bg hover:text-bg" : ""}`}>
                        {e}
                      </button>
                    ))}
                  </p>
                </div>
                <div className="-my-1.5">
                  <Menu label="Options" trigger={<Ellipsis className="size-4" />}>
                    <button type="button" className="row" onClick={() => setEditing(f)}><Pencil className="size-4" />Edit</button>
                    <button
                      type="button" className="row text-danger hover:text-danger"
                      onClick={() => trash("fact", f.id, { said: "Moved to trash", note: "Reads and the coach won't add it back, even if it comes up again.", after: () => updateRead(personId) })}
                    >
                      <Trash2 className="size-4" />Delete
                    </button>
                  </Menu>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {editing && (
        <Dialog title="Edit" onClose={() => setEditing(null)}>
          <FactForm personId={personId} fact={editing} onDone={() => setEditing(null)} />
        </Dialog>
      )}
    </div>
  );
}

/** Adding is one line, with the rest a click away; editing shows every field. */
function FactForm({ personId, fact, placeholder, onDone }: { personId: string; fact?: Fact; placeholder?: string; onDone?: () => void }) {
  const [text, setText] = useState(fact?.text ?? "");
  const [more, setMore] = useState(!!fact);
  const [, action, pending] = useActionState<ActionState, FormData>(async (prev, form) => {
    const r = await saveFact(prev, form).catch(() => ({ error: "Couldn't save it. Try again." }));
    if (r?.error) toast.error(r.error); // what was typed stays in the box
    else {
      toast.success(fact ? "Saved" : "Added");
      if (!fact) setText("");
      onDone?.();
      updateRead(personId);
    }
    return r;
  }, undefined);
  const id = fact?.id ?? "new";

  const details = more && (
    <div className="arrive grid gap-4 sm:grid-cols-2">
      <div>
        <label className="label" htmlFor={`kind-${id}`}>Type</label>
        <select id={`kind-${id}`} name="kind" className="select" defaultValue={fact?.kind ?? "EVENT"}>
          {Object.entries(KINDS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor={`date-${id}`}>When</label>
        <input id={`date-${id}`} name="happenedAt" type="date" className="input" defaultValue={fact?.happenedAt ?? ""} />
      </div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor={`about-${id}`}>About</label>
        <input id={`about-${id}`} name="entities" className="input" maxLength={300} defaultValue={fact?.entities.join(", ") ?? ""} placeholder="sister, job" aria-describedby={`about-hint-${id}`} />
        <p id={`about-hint-${id}`} className="mt-1.5 text-xs text-dim">Tags, separated by commas. Things with the same tag are connected.</p>
      </div>
      <div>
        <label className="label" htmlFor={`feeling-${id}`}>How they felt</label>
        <input id={`feeling-${id}`} name="feeling" className="input" maxLength={24} defaultValue={fact?.feeling ?? ""} placeholder="hurt, excited" />
      </div>
      <div>
        <label className="label" htmlFor={`valence-${id}`}>For them it was</label>
        <select id={`valence-${id}`} name="valence" className="select" defaultValue={String(fact?.valence ?? 0)} title="Only saved together with a feeling.">
          {Object.entries(FELT).sort((a, b) => Number(a[0]) - Number(b[0])).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
    </div>
  );

  return (
    <form action={action} className={fact ? "mt-5 space-y-4" : "space-y-3"}>
      <input type="hidden" name="personId" value={personId} />
      {fact && <input type="hidden" name="id" value={fact.id} />}
      {fact ? (
        <>
          <div>
            <label className="label" htmlFor={`text-${id}`}>What</label>
            <textarea id={`text-${id}`} name="text" className="input h-auto resize-y py-2" rows={2} required maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          {details}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onDone}>Cancel</button>
            <Button pending={pending}>Save</Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex gap-2">
            <input name="text" aria-label="Add to the timeline" className="input" required maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} autoComplete="off" />
            <Button pending={pending}>Add</Button>
          </div>
          <button type="button" aria-expanded={more} className="flex items-center gap-1 text-[13px] text-muted transition-colors hover:text-fg h-6 pointer-coarse:h-11" onClick={() => setMore((v) => !v)}>
            {more ? "Fewer details" : "Add a date, tags or how they felt"}<ChevronDown className={`size-3.5 transition-transform duration-150 ${more ? "rotate-180" : ""}`} />
          </button>
          {details ? <div className="card p-4 sm:p-5">{details}</div> : <input type="hidden" name="kind" value="EVENT" />}
        </>
      )}
    </form>
  );
}
