/**
 * Takes identity out of text before it goes into a training set (scripts/training.mts). Pure.
 * ponytail: known names and fixed patterns only. A misspelt name, a name nobody told us, a place or a workplace gets
 * through (the privacy page says so); add a name-recognition model here if that has to get better.
 */
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+/gu; // UPI ids (name@bank) too
const LINK = /(?:https?:\/\/|www\.)\S+|(?<![\p{L}\p{N}])(?:[a-z0-9-]+\.)+(?:[a-z]{2,}\/\S+|(?:com|org|net|in|io|co|me|app|dev)(?![\p{L}\p{N}]))/giu;
const HANDLE = /(?<![\p{L}\p{N}])@[\p{L}\p{N}_.]{2,}/gu;
const DATE = /(?<!\p{Nd})(?:\p{Nd}{4}[-/.]\p{Nd}{1,2}[-/.]\p{Nd}{1,2}|\p{Nd}{1,2}[-/.]\p{Nd}{1,2}[-/.]\p{Nd}{4})(?!\p{Nd})/gu;
/** Phone, card, account and id numbers: six digits or more, however they are spaced. */
const NUMBER = /\+?\(?\p{Nd}(?:[\s().-]{0,3}\p{Nd}){5,}/gu;

/** "Priyaaa" is Priya: a name matches with its last letter drawn out. */
const keyOf = (s: string) => s.toLowerCase().replace(/(.)\1+$/u, "$1");
/** What some exports call the sender, or a contact is saved with: taking these out would gut ordinary sentences. */
const NOT_NAMES = new Set(["me", "you", "my", "the", "and"]);
const escape = (s: string) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, "\\$&");

export type Names = { me: (string | null | undefined)[]; them: (string | null | undefined)[]; others?: (string | null | undefined)[] };

export function scrubber({ me, them, others = [] }: Names) {
  const tags = new Map<string, string>(), known = new Set<string>();
  const add = (name: string, tag: string) => {
    if (NOT_NAMES.has(name.toLowerCase())) return;
    known.add(name.toLowerCase());
    if (!tags.has(keyOf(name))) tags.set(keyOf(name), tag);
  };
  const clean = (list: Names["me"]) => [...new Set(list.map((n) => n?.normalize("NFC").trim() ?? "").filter((n) => n.length > 1))];
  const groups = [
    ...clean(me).map((n) => [n, "[ME]"]),
    ...clean(them).map((n) => [n, "[THEM]"]),
    ...clean(others).map((n, i) => [n, `[PERSON_${i + 1}]`]),
  ];
  // Whole names before parts, so a shared surname never decides whose full name it is.
  for (const [n, tag] of groups) add(n, tag);
  for (const [n, tag] of groups) for (const part of n.split(/[^\p{L}\p{N}\p{M}]+/u)) if (part.length > 2) add(part, tag);

  const names = [...known].sort((a, b) => b.length - a.length).map((k) => (/\p{L}$/u.test(k) ? `${escape(k)}(?:${escape([...k].at(-1)!)})*` : escape(k)));
  const NAME = names.length ? new RegExp(`(?<![\\p{L}\\p{N}\\p{M}])(?:${names.join("|")})(?![\\p{L}\\p{N}\\p{M}])`, "giu") : null;

  const text = (s: string) => {
    const t = s.normalize("NFC").replace(EMAIL, "[EMAIL]").replace(LINK, "[LINK]").replace(HANDLE, "[HANDLE]").replace(DATE, "[DATE]").replace(NUMBER, "[NUMBER]");
    return NAME ? t.replace(NAME, (m) => tags.get(keyOf(m)) ?? "[NAME]") : t;
  };
  const deep = (v: unknown): unknown =>
    typeof v === "string" ? text(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v;
  return { text, deep };
}
