"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { ActionState } from "@/app/actions";
import { Button } from "./ui/controls";
import { Dialog } from "./ui/dialog";

/**
 * A button that opens a confirm dialog before a destructive action.
 * `action` errors and failures toast and keep the dialog open; `onDone` runs (awaited) only after success.
 */
export function ConfirmButton({
  action, title, description, confirmLabel = "Delete", children, className = "btn-danger", ariaLabel, onDone,
}: {
  action: () => Promise<ActionState | void>;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  children: React.ReactNode;
  className?: string;
  ariaLabel?: string;
  onDone?: () => void | Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  async function confirm() {
    setPending(true);
    let result: ActionState | void;
    try {
      result = await action();
    } catch {
      setPending(false);
      return toast.error("Something went wrong. Nothing was changed; try again.");
    }
    if (result?.error) {
      setPending(false);
      return toast.error(result.error);
    }
    // The action succeeded. Follow-up UI work failing must not read as "the delete failed".
    try {
      await onDone?.();
    } catch (e) {
      console.error("confirm onDone failed", e);
      toast.info("Done. Reload the page to see the change.");
    }
    setPending(false);
    setOpen(false);
  }

  return (
    <>
      <button type="button" className={className} aria-label={ariaLabel} title={ariaLabel} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <Dialog title={title} description={description} locked={pending} onClose={() => setOpen(false)}>
          <div className="mt-6 flex justify-end gap-2">
            <button type="button" className="btn-ghost" disabled={pending} onClick={() => setOpen(false)} autoFocus>Cancel</button>
            <Button type="button" className="btn-danger" pending={pending} onClick={confirm}>{confirmLabel}</Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
