"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setTraining } from "@/app/actions";

/** What the user agrees to. Changing its meaning needs a new TRAINING_VERSION (lib/training/consent.ts). */
const TERMS = (
  <>
    Let us use your chats (ones already uploaded too), coach conversations, the reads and memories made from them, and what you correct, to train botmon&apos;s own models.
    That includes the other person&apos;s messages. Known names and contact details are replaced first, but that isn&apos;t perfect.
    Only switch it on if the people in your chats would be okay with it. <Link href="/privacy#training" className="link">How it works</Link>
  </>
);

function useTraining() {
  const [pending, start] = useTransition();
  const save = (on: boolean, done?: () => void) =>
    start(async () => {
      try {
        const r = await setTraining(on);
        if (r?.error) throw new Error(r.error);
        done?.();
        toast.success(on ? "Thank you. You can switch this off any time in Settings." : "Your data won't be used for training.");
      } catch {
        toast.error("Couldn't save your choice. Nothing was changed; try again.");
      }
    });
  return { pending, save };
}

/** Asked once on the dashboard. Both answers look the same, and nothing depends on which one is picked. */
export function TrainingAsk() {
  const { pending, save } = useTraining();
  return (
    <section className="card p-5" aria-labelledby="training-ask">
      <h2 id="training-ask" className="text-base font-semibold">Help train botmon?</h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{TERMS}</p>
      <p className="mt-2 text-sm text-muted">It&apos;s optional. botmon works the same either way, and you can change your mind in Settings.</p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button className="btn-ghost" disabled={pending} onClick={() => save(false)}>No thanks</button>
        <button className="btn-ghost" disabled={pending} onClick={() => save(true)}>Yes, contribute</button>
      </div>
    </section>
  );
}

export function TrainingSwitch({ initial }: { initial: boolean }) {
  const { pending, save } = useTraining();
  const [on, setOn] = useState(initial);
  return (
    <div className="card flex items-center gap-4 p-5">
      <div className="flex-1 text-sm">
        <label htmlFor="training" className="font-medium">Help train botmon</label>
        <p id="training-terms" className="mt-1 leading-relaxed text-muted">{TERMS}</p>
      </div>
      <input
        id="training" type="checkbox" role="switch" aria-describedby="training-terms" checked={on} disabled={pending} className="switch"
        onChange={(e) => {
          const next = e.target.checked;
          save(next, () => setOn(next));
        }}
      />
    </div>
  );
}
