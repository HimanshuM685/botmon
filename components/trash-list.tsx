"use client";

import { DATE_TIME, LocalDate } from "./ui/local-date";
import { useOptimisticList } from "./use-optimistic-list";

type Row = { kind: string; id: string; label: string; at?: string; sub: string; left: number; final?: boolean };

export function TrashList({ rows }: { rows: Row[] }) {
  const { shown, restore } = useOptimisticList(rows);
  if (!shown.length)
    return (
      <div className="card px-5 py-12 text-center">
        <h2 className="text-base font-semibold">Trash is empty</h2>
        <p className="mt-1.5 text-muted">Anything you delete can be brought back from here.</p>
      </div>
    );
  return (
    <ul className="card divide-y divide-line">
      {shown.map((r) => (
        <li key={`${r.kind}-${r.id}`} className="flex items-center gap-4 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{r.label}{r.at && <> <LocalDate at={r.at} options={r.kind === "analysis" ? DATE_TIME : undefined} /></>}</p>
            <p className="text-xs text-dim">{r.sub} · <span className={`tabular-nums ${r.left <= 3 ? "text-warn" : ""}`}>{r.left} {r.left === 1 ? "day" : "days"} left</span></p>
          </div>
          {!r.final && <button type="button" className="btn-ghost" onClick={() => restore(r.kind, r.id)}>Restore</button>}
        </li>
      ))}
    </ul>
  );
}
