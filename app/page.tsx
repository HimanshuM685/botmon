import Link from "next/link";
import { Copy, TrendingUp } from "lucide-react";
import { GoogleButton } from "@/components/google-button";
import { Signals } from "@/components/signals";
import type { SignalKey } from "@/lib/goals";
import { computeScore, type ChatStats } from "@/lib/stats";
import type { Analysis } from "@/lib/ai/schema";

// Static: someone already signed in is sent to their people by proxy.ts before this page is served.

/** An invented chat, run through the same panel and the same score formula as a real read. */
const EXAMPLE: Record<SignalKey, { level: number; evidence: string; tip: string }> = {
  reciprocity: { level: 3, evidence: "She asks back almost every time you ask her something.", tip: "" },
  warmth: { level: 4, evidence: "“okay that's actually so cute”, and she keeps bringing it up.", tip: "" },
  curiosityAboutUser: { level: 3, evidence: "Remembered your interview and asked how it went.", tip: "" },
  effort: { level: 4, evidence: "Long replies, even on busy days.", tip: "" },
  consistency: { level: 3, evidence: "Quiet on weekdays, back every evening.", tip: "" },
  selfDisclosure: { level: 3, evidence: "Told you about the fight with her sister.", tip: "" },
  futureTalk: { level: 2, evidence: "“we should go sometime”, but no day yet.", tip: "Name a place and a day, so it's easy to say yes." },
};
/** Half the conversations started by her, quick replies, more messages this month than last. */
const DAY = 86_400_000, NOW = Date.UTC(2026, 11, 10);
const CHAT = {
  total: 4200, days: 210, theyInitiatePct: 48, myMedianReplyMin: 6, theirMedianReplyMin: 9, lastMessageAt: NOW - DAY,
  recentTheirTs: Array.from({ length: 50 }, (_, i) => NOW - (i < 28 ? 10 : 40) * DAY),
} as ChatStats;
const score = computeScore(EXAMPLE as unknown as Analysis["signals"], CHAT, NOW);

const TIMELINE = [
  { dot: "bg-accent", text: "Fought with her sister about moving out", meta: "9 Nov · told the coach", tag: "sister" },
  { dot: "bg-good", text: "Loves the café near the lake, hates crowded places", meta: "2 Nov · from a read", tag: "cafés" },
  { dot: "bg-warn", text: "Her final exam is on 14 December", meta: "28 Oct · from a read", tag: "exams" },
];

export default function Landing() {
  return (
    <>
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
        <span className="text-lg font-semibold tracking-tight">botmon</span>
        <Link href="/privacy" className="btn -mr-3 text-muted hover:bg-fill hover:text-fg">Privacy</Link>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-8">
        <section className="pt-14 pb-12 sm:pt-24 sm:pb-16">
          <h1 className="text-5xl leading-none font-semibold tracking-[-0.035em] sm:text-7xl lg:text-8xl">Stop guessing.<br />Read the room.</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted">
            Upload your chat with someone you care about. Get an honest read on where things stand, what to do next, and what to say.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-3">
            <GoogleButton label="Start with Google" />
            <span className="text-muted">Free. Runs on your own AI key.</span>
          </div>
        </section>

        <figure>
          <div className="grid grid-cols-1 items-start gap-4 rounded-2xl bg-fill p-3 sm:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="card divide-y divide-line">
              <div className="p-5 sm:p-6">
                <div className="flex items-center gap-4">
                  <span className="text-5xl font-semibold tracking-tight tabular-nums text-accent" aria-label={`Score ${score} of 100`}>{score}</span>
                  <div>
                    <p className="text-xl leading-tight font-semibold tracking-tight">She likes you. Nobody has said it.</p>
                    <p className="mt-1 flex flex-wrap gap-x-3 text-[13px] text-muted"><span className="inline-flex items-center gap-1 font-medium text-good"><TrendingUp className="size-4" />Warming</span>Medium confidence</p>
                  </div>
                </div>
                <p className="mt-4 text-[15px] leading-relaxed">She starts about half your conversations and remembers small things about you. What&apos;s missing is a plan: you both say &ldquo;sometime&rdquo; and leave it there.</p>
              </div>
              <div className="p-5 sm:p-6">
                <h2 className="mb-3 text-sm font-semibold">Do this next</h2>
                <p className="text-[15px] font-medium">Ask her to the café by the lake, and name the day.</p>
                <p className="mt-1 text-muted">She brought it up twice. Her exam ends on the 14th, so the weekend after is easy to say yes to.</p>
                <p className="mt-4 text-[15px] font-medium">Then send the playlist you promised.</p>
                <p className="mt-1 text-muted">She asked for it on Sunday and hasn&apos;t mentioned it since.</p>
              </div>
              <div className="p-5 sm:p-6">
                <h2 className="mb-3 text-sm font-semibold">Send one of these</h2>
                <ul className="space-y-3">
                  {["lake café this saturday? you've earned it after that exam", "ok so when are we actually going to that café", "playlist is done btw. it's mostly your fault"].map((s) => (
                    <li key={s} className="flex items-center gap-3"><span className="bubble max-w-full bg-accent/10">{s}</span><Copy aria-hidden className="size-4 shrink-0 text-muted" /></li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="card p-5">
              <h2 className="mb-3 text-sm font-semibold">What the score is made of</h2>
              <Signals signals={EXAMPLE} />
            </div>
          </div>
          <figcaption className="mt-3 text-[13px] text-dim">An example read. The people and the messages are made up.</figcaption>
        </figure>

        <section className="grid items-center gap-8 py-20 sm:py-32 lg:grid-cols-2 lg:gap-20">
          <div>
            <h2 className={h2}>Talk it through before you text</h2>
            <p className={lead}>Every person has their own coach. It knows the chat and what you&apos;ve told it, answers like a friend would, and writes drafts the way you type.</p>
          </div>
          <figure className="space-y-2.5" aria-label="Example coach conversation">
            <p className="bubble-me ml-auto">she&apos;s been dry since yesterday, did i mess up</p>
            <p className="bubble-them">i don&apos;t think so. she went quiet right after the exam timetable came out</p>
            <p className="bubble-them">she did the same thing before her midterms and was back in two days</p>
            <p className="bubble-me ml-auto">so do i say something or leave it</p>
            <p className="bubble-them">one light text, no question she has to answer:</p>
            <p className="bubble-me ml-auto">good luck with the studying, i&apos;ll be here with memes when you surface</p>
          </figure>
        </section>

        <section className="grid items-center gap-8 pb-20 sm:pb-32 lg:grid-cols-2 lg:gap-20">
          <div className="lg:order-2">
            <h2 className={h2}>It remembers the small things</h2>
            <p className={lead}>Exams, siblings, the café she mentioned once. Details from the chat and the coach land on one timeline. Fix or delete any of them, and the read follows.</p>
          </div>
          <ul className="card divide-y divide-line" aria-label="Example timeline">
            {TIMELINE.map((t) => (
              <li key={t.text} className="flex gap-3 px-5 py-4">
                <span className={`mt-[7px] size-2 shrink-0 rounded-full ${t.dot}`} />
                <div><p>{t.text}</p><p className="mt-1.5 flex items-center gap-2 text-xs text-dim">{t.meta}<span className="chip">{t.tag}</span></p></div>
              </li>
            ))}
          </ul>
        </section>

        <section className="border-t border-line py-20 sm:py-28">
          <h2 className={h2}>Your chats stay yours</h2>
          <dl className="mt-10 grid gap-x-16 gap-y-8 sm:grid-cols-2">
            {[
              ["Encrypted before it is stored", "Chats and keys are locked with AES-256 before they reach the database. We train our own models on your data only if you switch that on."],
              ["Your key, your provider", "Bring a key from Gemini, Groq, OpenAI, xAI, NVIDIA or OpenRouter. Gemini and Groq have free ones. That provider is who reads the chat, under its own terms."],
              ["Delete anything, any time", "It waits 30 days in the trash in case you change your mind, then it is erased for good. Export everything whenever you like."],
              ["Advice that respects both of you", "No tricks and no pressure. If interest looks low, it says so kindly."],
            ].map(([t, d]) => <div key={t}><dt className="text-base font-semibold">{t}</dt><dd className="mt-1.5 max-w-md text-[15px] leading-relaxed text-muted">{d}</dd></div>)}
          </dl>
        </section>

        <section className="flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-fill p-6 sm:p-10">
          <h2 className={h2}>Find out where you stand</h2>
          <GoogleButton label="Start with Google" />
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl items-center justify-between px-4 py-10 text-[13px] text-muted sm:px-8">
        <span>© {new Date().getFullYear()} botmon</span>
        <Link href="/privacy" className="py-0.5 hover:text-fg pointer-coarse:py-3">Privacy</Link>
      </footer>
    </>
  );
}

const h2 = "text-3xl font-semibold tracking-[-0.025em] text-balance sm:text-4xl";
const lead = "mt-4 max-w-md text-[17px] leading-relaxed text-muted";
