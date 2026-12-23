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

/** Whether replies show their "Why this reply?" toggle. Off by default, kept in this browser. */
export const useReplyDetails = () => useSyncExternalStore(subscribe, read, () => false);

export function ReplyDetailsToggle() {
  const on = useReplyDetails();
  return (
    <label className="flex cursor-pointer items-center gap-6 px-5 py-4">
      <span className="flex-1">
        <span className="block font-medium">Show reply details</span>
        <span className="mt-0.5 block text-[13px] text-muted">Adds &ldquo;Why this reply?&rdquo; under each coach reply, with what it was based on. Only in this browser.</span>
      </span>
      <input
        type="checkbox" role="switch" checked={on} className="switch"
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
