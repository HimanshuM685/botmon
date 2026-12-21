/**
 * Everything between what a model wrote and what is shown: plain text only, split into short texts, no assistant
 * phrases, and nothing in quotation marks that nobody typed. Pure, and safe in the browser: old replies stored as
 * Markdown go through the same stripping when they are shown.
 */

export const MAX_BUBBLES = 4;
export const MAX_WORDS = 60;

const wordsIn = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Markdown, internal ids and dated citations out; em dashes to commas. Words are never changed. */
export function plain(text: string) {
  return text
    .replace(/\r/g, "")
    .replace(/^\s*(```.*|([-*_])(\s*\2){2,})\s*$/gm, "")
    .replace(/^[ \t]*(?:>[ \t]?)*(?:#{1,6}[ \t]+|[-*•][ \t]+(?:\[[ x]\][ \t]+)?|\d{1,2}[.)][ \t]+)?/gm, "")
    .replace(/!?\[([^\]\n]+)\]\((?:https?:|mailto:|\/)[^)\s]*\)/g, "$1")
    .replace(/(\*\*|__)(?=\S)([^\n]+?)\1/g, "$2")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]*[^\s*])\*(?![\w*])/gm, "$1$2")
    .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*[^\s_])_(?!\w)/gm, "$1$2")
    .replace(/`+([^`\n]+)`+/g, "$1")
    .replace(/[ \t]*\[q:[^\]\n]*\]/g, "")
    .replace(/[ \t]*[[(][^\])\n]{0,20}\d{4}-\d{2}-\d{2}[^\])\n]{0,20}[\])]/g, "")
    .replace(/[ \t]*—[ \t]*|[ \t]+(?:–|--)[ \t]+/g, ", ")
    .replace(/^[ \t]*,[ \t]*/gm, "")
    .replace(/,[ \t]*([,.!?])/g, "$1")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** How an assistant starts a reply. The first group only goes when it stands on its own ("absolutely not" stays); a question stays too ("sounds like you?" is asked about every draft). */
const OPENERS = [
  /^(?:absolutely|certainly|of course|great question|good question|i hear you|i understand|here(?:'|’)?s what i think)\s*[,.!:]+\s*/i,
  /^(?:it )?sounds like (?!.*\?\s*$)(?=(?:you|your|she|he|they|her|his|their|the|this|that|things|there|we)\b)/i,
  /^(?:it )?sounds like (?!.*\?\s*$)(?=(?:you|she|he|they|it|that|there)(?:'|’))/i,
];
/** How one ends it. */
const CLOSER = /^(?:(?:please )?let me know (?:if|how|what)|(?:i )?hope (?:this|that|it) helps|feel free to|i(?:'|’)?m (?:always )?here (?:if|for|whenever))\b/i;
const sentences = (s: string) => s.split(/(?<=[.!?…])\s+/);

/** Phrases a friend would not text. The filter removes the ones that open or close a reply; evals check for them all. */
export const BANNED = /\b(?:it sounds like|i hear you|great question|absolutely|here(?:'|’)?s what i think|let me know if|hope this helps|valid|navigate|communicate openly|as an ai)\b|—/i;

function stripOpeners(s: string) {
  let out = s;
  for (let again = true; again; ) {
    again = false;
    for (const re of OPENERS) {
      const next = out.replace(re, "");
      if (next !== out) [out, again] = [next, true];
    }
  }
  // "It sounds like she's upset" starts a sentence, so what is left does too.
  return out !== s && /^[A-Z]/.test(s) ? out.charAt(0).toUpperCase() + out.slice(1) : out;
}

/** A text over the word limit, cut into several at sentence ends. One endless sentence stays whole. */
function cutLong(text: string) {
  if (wordsIn(text) <= MAX_WORDS) return [text];
  const out: string[] = [];
  for (const s of sentences(text)) {
    const last = out.at(-1);
    if (last !== undefined && wordsIn(last) + wordsIn(s) <= MAX_WORDS) out[out.length - 1] = `${last} ${s}`;
    else out.push(s);
  }
  return out;
}

/**
 * A reply as separate texts. `cap`: at most MAX_BUBBLES of about MAX_WORDS; the shortest neighbours are joined before
 * anything is dropped. Without it (replies written before the cap, and safety replies) every word is kept.
 */
export function toBubbles(text: string, cap = true): string[] {
  let out = plain(text).split(cap ? /\n+/ : /\n{2,}/).map((s) => s.trim()).filter(Boolean);
  if (!cap) return out;
  out = out.map(stripOpeners).filter(Boolean);
  while (out.length) {
    const s = sentences(out[out.length - 1]);
    if (!CLOSER.test(s[s.length - 1])) break;
    s.pop();
    if (s.length) out[out.length - 1] = s.join(" ");
    else out.pop();
  }
  out = out.flatMap(cutLong);
  while (out.length > MAX_BUBBLES) {
    const size = (i: number) => wordsIn(out[i]) + wordsIn(out[i + 1]);
    let best = 0;
    for (let i = 1; i < out.length - 1; i++) if (size(i) < size(best)) best = i;
    if (size(best) > MAX_WORDS) break;
    out.splice(best, 2, `${out[best]}\n${out[best + 1]}`);
  }
  return out.slice(0, MAX_BUBBLES);
}

const norm = (s: string) => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/** Quotation marks mean somebody typed it. Quoted words found in none of `sources` keep the words and lose the marks. */
export function checkQuotes(text: string, sources: string[]) {
  return text.replace(/["“”]([^"“”\n]+)["“”]/g, (whole, said: string) => {
    const want = norm(said);
    if (!want.trim()) return said;
    const longest = want.trim().split(" ").reduce((a, b) => (b.length > a.length ? b : a)); // cheap first look: chats can be huge
    return sources.some((s) => s.toLowerCase().includes(longest) && norm(s).includes(want)) ? whole : said;
  });
}

/** A message for the user to send, inside a reply: its own text part, so later turns still see it. */
const SEND = /<send>([\s\S]*?)<\/send>/i;
export const draftOf = (part: string) => part.trim().match(/^<send>([\s\S]*)<\/send>$/i)?.[1].trim() ?? null;
export const asDraft = (text: string) => `<send>${text.trim()}</send>`;

/** The first draft in a model's text, and the text with every draft taken out (the first leaves `mark` in its place). */
export function takeDraft(text: string, mark = "") {
  const draft = text.match(SEND)?.[1].trim() || null;
  return { draft, rest: text.replace(SEND, mark).replace(/<send>[\s\S]*?<\/send>/gi, "").replace(/<\/?send>/gi, "") };
}

export const DRAFT_MARK = "[DRAFT]";

/** The finished texts of one reply, in order. The draft goes where the mark is, or last when there is none. */
export function finishReply(text: string, p: { draft: string | null; sources: string[]; cap?: boolean }): string[] {
  const at = text.indexOf(DRAFT_MARK);
  const clean = (s: string) => checkQuotes(s.replaceAll(DRAFT_MARK, ""), p.draft ? [...p.sources, p.draft] : p.sources);
  const all = toBubbles(clean(text), p.cap ?? true);
  if (!p.draft) return all;
  const before = at < 0 ? all.length : Math.min(all.length, toBubbles(clean(text.slice(0, at)), p.cap ?? true).length);
  return [...all.slice(0, before), asDraft(plain(p.draft)), ...all.slice(before)];
}
