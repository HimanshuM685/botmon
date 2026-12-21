"use client";

import { useSyncExternalStore } from "react";

const KEY = "botmon:reply-details";
const CHANGED = "botmon:reply-details-changed";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CHANGED, cb);
  };
}
const read = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false; // storage blocked: the default
  }
};

/** Whether replies show their "why?" toggle. Off by default, kept in this browser. */
export const useReplyDetails = () => useSyncExternalStore(subscribe, read, () => false);

export function ReplyDetailsToggle() {
  const on = useReplyDetails();
  return (
    <label className="card flex cursor-pointer items-center gap-4 p-6">
      <span className="flex-1 text-sm text-muted">Show reply details: adds a &ldquo;why?&rdquo; under each coach reply with what it was based on. Only in this browser.</span>
      <input
        type="checkbox" checked={on} className="size-5 accent-heart"
        onChange={(e) => {
          try {
            localStorage.setItem(KEY, e.target.checked ? "1" : "0");
          } catch {}
          window.dispatchEvent(new Event(CHANGED));
        }}
      />
    </label>
  );
}
