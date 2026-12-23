import { DAY_MONTH, LocalDate } from "./ui/local-date";
import Link from "next/link";
import { SIGNAL_LABEL, type Goal, type Growth, type SignalKey } from "@/lib/goals";

/** In the order they are shown. */
export const SIGNALS = Object.keys(SIGNAL_LABEL) as SignalKey[];
export type Signal = { level?: number; evidence?: string; tip?: string };

/** "2026-11-03" or an ISO time as "3 Nov". */

/**
 * The seven things the score is made of, each rated 0 to 4: four steps, filled to the level. A step that was reached
 * before and lost is outlined, one gained since is green, so a change shows without reading the numbers.
 */
export function Signals({ signals, growth = {}, goalOf, improveHref }: {
  signals: Partial<Record<SignalKey, Signal>>;
  growth?: Partial<Record<SignalKey, Growth>>;
  goalOf?: (k: SignalKey) => Goal | undefined;
  /** Where "Improve this" goes; without it the panel is only to look at. */
  improveHref?: (k: SignalKey) => string;
}) {
  return (
    <ul className="divide-y divide-line">
      {SIGNALS.map((k) => {
        const s = signals[k];
        const level = s?.level;
        if (typeof level !== "number") return null;
        const g = growth[k], goal = goalOf?.(k);
        return (
          <li key={k} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-center gap-3">
              <span className="mr-auto text-sm font-medium">{SIGNAL_LABEL[k]}</span>
              <span role="meter" aria-label={SIGNAL_LABEL[k]} aria-valuemin={0} aria-valuemax={4} aria-valuenow={level} className="flex gap-0.5">
                {[1, 2, 3, 4].map((n) => (
                  <span
                    key={n}
                    className={`h-2 w-4.5 rounded-[3px] transition-colors duration-300 ${n <= level ? (g && n > g.from ? "bg-good" : "bg-accent") : g && n <= g.from ? "border border-warn" : "bg-fill"}`}
                  />
                ))}
              </span>
              <span className="w-6 text-right text-xs tabular-nums text-dim">{level}/4</span>
            </div>
            {g && (
              <p className={`mt-1 text-xs tabular-nums ${g.to > g.from ? "text-good" : "text-warn"}`}>
                {g.to > g.from ? "Up" : "Down"} from {g.from} since <LocalDate at={g.since} options={DAY_MONTH} />{g.goal && ", when you started working on it"}
              </p>
            )}
            {s?.evidence && <p className="mt-1 text-[13px] leading-snug text-muted">{s.evidence}</p>}
            {s?.tip && level < 4 && <p className="mt-1 text-[13px] leading-snug"><span className="font-medium">Try:</span> {s.tip}</p>}
            {(goal || (improveHref && level < 4)) && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                {improveHref && level < 4 && <Link href={improveHref(k)} className="link py-1 pointer-coarse:py-3">Improve this</Link>}
                {goal && (
                  <span className={goal.achievedAt ? "text-good" : "text-dim"}>
                    {goal.achievedAt ? <>Goal reached <LocalDate at={goal.achievedAt} options={DAY_MONTH} />, {goal.fromLevel} to {goal.toLevel}</> : <>Working on it since <LocalDate at={goal.fromAt} options={DAY_MONTH} /></>}
                  </span>
                )}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
