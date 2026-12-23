"use client";

import { useId, useRef } from "react";

/**
 * A button that opens a small panel of actions (native popover: closes on Esc, on a click outside, and when another
 * opens). Placed from the button's position each time it opens, above it when there is no room below.
 */
export function Menu({ label, className = "btn-icon", align = "end", trigger, children }: {
  /** Names the button for screen readers; also its tooltip. */
  label: string;
  className?: string;
  align?: "start" | "end";
  trigger: React.ReactNode;
  children: React.ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  function place(opening: boolean) {
    const el = panel.current, b = button.current?.getBoundingClientRect();
    button.current?.setAttribute("aria-expanded", String(opening));
    if (!el || !b || !opening) return;
    const up = b.bottom + 260 > window.innerHeight && b.top > window.innerHeight - b.bottom;
    Object.assign(el.style, {
      top: up ? "auto" : `${b.bottom + 4}px`, bottom: up ? `${window.innerHeight - b.top + 4}px` : "auto",
      left: align === "start" ? `${b.left}px` : "auto", right: align === "end" ? `${document.documentElement.clientWidth - b.right}px` : "auto",
    });
    // It is fixed to the screen, so it would stay behind when what it belongs to scrolls away.
    window.addEventListener("scroll", () => el.matches(":popover-open") && el.hidePopover(), { once: true, capture: true });
  }

  return (
    <>
      <button
        ref={button} type="button" popoverTarget={id} aria-expanded="false" aria-label={label} title={label} className={className}
        onKeyDown={(e) => {
          // Down goes into the menu, as in any menu. Left alone it would scroll the page, which closes it.
          if (e.key !== "ArrowDown" || !panel.current) return;
          e.preventDefault();
          if (!panel.current.matches(":popover-open")) panel.current.showPopover();
          panel.current.querySelector<HTMLElement>("button:enabled, a, select")?.focus();
        }}
      >
        {trigger}
      </button>
      <div
        ref={panel} id={id} popover="auto"
        onBeforeToggle={(e) => place(e.newState === "open")}
        onClick={(e) => (e.target as Element).closest("button, a") && panel.current?.matches(":popover-open") && panel.current.hidePopover()}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          if ((e.target as Element).tagName === "SELECT") return;
          e.preventDefault();
          const items = [...e.currentTarget.querySelectorAll<HTMLElement>("button:enabled, a, select")];
          const at = items.indexOf(document.activeElement as HTMLElement);
          items.at((at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1)) % items.length)?.focus();
        }}
        className="menu float fixed inset-auto m-0 w-56 rounded-xl p-1"
      >
        {children}
      </div>
    </>
  );
}
