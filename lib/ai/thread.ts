import "server-only";
import type { UIMessage } from "ai";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { budgetFor } from "./models";
import { cheapText, type Key } from "./cheap";
import { COACH_HISTORY } from "./coach";
import { KEEP_RECENT, needsCompaction, renderForSummary, splitForSummary, summaryPrompt } from "./compact";

/** Most messages loaded for one turn: a compaction leaves KEEP_RECENT and the next one starts past COACH_HISTORY. */
export const COACH_WINDOW = COACH_HISTORY + KEEP_RECENT;

/** The messages after the thread's summary (all of them when there is none), newest first, at most COACH_WINDOW. */
export async function recentMessages(thread: { id: string; summaryThroughId: string | null }) {
  const through = thread.summaryThroughId ? await db.coachMessage.findFirst({ where: { id: thread.summaryThroughId, threadId: thread.id }, select: { createdAt: true } }) : null;
  return db.coachMessage.findMany({ where: { threadId: thread.id, ...(through ? { createdAt: { gt: through.createdAt } } : {}) }, orderBy: { createdAt: "desc" }, take: COACH_WINDOW });
}

/** A message as the voice pass reads it: what was said, no tool calls. */
export const turnOf = (r: { role: string; parts: unknown }) => ({
  role: r.role,
  text: (Array.isArray(r.parts) ? (r.parts as { type?: string; text?: string }[]) : []).flatMap((p) => (p.type === "text" && p.text ? [p.text] : [])).join("\n").slice(0, 1_500),
});

/** Store a finished reply, tool calls included. Nothing is trimmed, and the row is always this thread's. */
export async function saveReply(threadId: string, reply: UIMessage, trace?: Record<string, unknown>) {
  const parts = reply.parts as { type: string; output?: unknown }[];
  const full = {
    ...trace,
    steps: parts.filter((p) => p.type === "step-start").length || 1,
    tools: parts.filter((p) => p.type.startsWith("tool-")).map((p) => ({ name: p.type.slice(5), chars: JSON.stringify(p.output ?? "").length })),
  };
  await db.coachMessage.createMany({ data: [{ id: reply.id, threadId, role: "assistant", parts: reply.parts as Prisma.InputJsonValue, trace: full as Prisma.InputJsonValue }], skipDuplicates: true });
  await db.coachThread.update({ where: { id: threadId }, data: { updatedAt: new Date() } });
}

/**
 * Fold the older part of a long conversation into the thread's summary (run after the response). Nothing is
 * deleted: the summary only replaces what is sent to the model. A failed summary changes nothing and is retried
 * after the next turn.
 */
export async function compactThread(threadId: string, personName: string, key: Key) {
  const thread = await db.coachThread.findUnique({ where: { id: threadId }, select: { id: true, summary: true, summaryThroughId: true } });
  if (!thread) return;
  const rows = (await recentMessages(thread)).reverse();
  if (!needsCompaction(rows, budgetFor(key))) return;
  const { older } = splitForSummary(rows);
  const text = renderForSummary(older);
  if (!older.length || !text) return;
  const summary = (await cheapText(key, summaryPrompt(thread.summary, text.slice(-Math.floor(budgetFor(key) * 0.5)), personName))).trim();
  if (summary) await db.coachThread.update({ where: { id: thread.id }, data: { summary: summary.slice(0, 6_000), summaryThroughId: older.at(-1)!.id } });
}
