"use client";

import { useId } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

/**
 * Native <dialog>: focus trap, Esc and backdrop come with it. Mount it to open it, unmount it to close it, so long
 * lists carry no hidden dialogs. It renders into <body>: inside a closed menu (display: none) it would never show.
 */
export function Dialog({ title, description, locked = false, onClose, children }: {
  title: string;
  description?: React.ReactNode;
  /** Something is running: Esc and the backdrop do nothing. */
  locked?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const id = useId();
  return createPortal(
    <dialog
      ref={(el) => {
        if (el && !el.open) el.showModal();
      }}
      aria-labelledby={`${id}t`} aria-describedby={description ? `${id}d` : undefined}
      onClose={onClose}
      onCancel={(e) => locked && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && !locked && onClose()}
      className="modal float m-auto w-[min(92vw,28rem)] overscroll-contain rounded-xl p-0"
    >
      <div className="p-5 sm:p-6">
        <h2 id={`${id}t`} className="pr-8 text-base font-semibold">{title}</h2>
        {description && <div id={`${id}d`} className="mt-2 text-sm text-muted">{description}</div>}
        {children}
      </div>
      {/* Phones have no Esc key. Last, so that opening focuses the first field and not this. */}
      <button type="button" aria-label="Close" disabled={locked} onClick={onClose} className="btn-icon absolute top-2.5 right-2.5"><X className="size-4" /></button>
    </dialog>,
    document.body,
  );
}
