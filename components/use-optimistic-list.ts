"use client";

import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { restoreItem, trashItem } from "@/app/actions";

const failed = () => ({ error: "Something went wrong. Nothing was changed; try again." });

/** A list whose rows leave the moment they are deleted (or restored); one that didn't go through comes back. */
export function useOptimisticList<T extends { id: string }>(items: T[]) {
  const [shown, hide] = useOptimistic(items, (list, id: string) => list.filter((x) => x.id !== id));
  const [, start] = useTransition();

  /** Straight to the trash with an Undo, instead of a question first: nothing is lost for 30 days. */
  const trash = (kind: string, id: string, { said, note, after }: { said: string; note?: string; after?: () => void }) =>
    start(async () => {
      hide(id);
      const r = await trashItem(kind, id).catch(failed);
      if (r?.error) return void toast.error(r.error);
      after?.();
      toast.success(said, {
        description: note,
        action: {
          label: "Undo",
          onClick: () => void restoreItem(kind, id).catch(failed).then((u) => {
            if (u?.error) return void toast.error(u.error);
            after?.();
          }),
        },
      });
    });

  const restore = (kind: string, id: string) =>
    start(async () => {
      hide(id);
      const r = await restoreItem(kind, id).catch(failed);
      if (r?.error) toast.error(r.error);
      else toast.success("Restored");
    });

  return { shown, trash, restore };
}
