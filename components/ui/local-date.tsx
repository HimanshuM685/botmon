"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/**
 * Formats dates the reader's way. Only the browser knows their language and time zone, so the server writes US English
 * in UTC and the page switches once it is live: formatting straight away makes React throw the server's page away.
 */
export function useDateFormat() {
  const live = useSyncExternalStore(never, () => true, () => false);
  return (at: string | number | Date, options: Intl.DateTimeFormatOptions = { dateStyle: "medium" }) =>
    new Date(at).toLocaleString(live ? undefined : "en-US", live ? options : { timeZone: "UTC", ...options });
}

export const DAY_MONTH = { day: "numeric", month: "short", timeZone: "UTC" } as const;
export const DATE_TIME = { dateStyle: "medium", timeStyle: "short" } as const;

/** Suppressed: Node and the browser may still disagree on a space or a comma. */
export function LocalDate({ at, options }: { at: string | number | Date; options?: Intl.DateTimeFormatOptions }) {
  const format = useDateFormat();
  return <time dateTime={new Date(at).toISOString()} suppressHydrationWarning>{format(at, options)}</time>;
}
