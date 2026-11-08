import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, gte } from "drizzle-orm";
import { FEEDBACK_KEYS, type Rating, TARGET_KINDS, type TargetKind } from "@/lib/feedback/types";
import { recordAudit } from "./audit";
import { db } from "./db";
import { feedback, threads } from "./db/schema";
import { langsmithOn, sendFeedback } from "./langsmith";
import { runById, runFor } from "./runs";
import { ownerOf } from "./threads";

/**
 * Ratings: one thumb per user and target (a reply, an area, a prescriber, a
 * tile, a draft), with an optional reason and comment. Rating again updates
 * it; a rating of 0 takes it back. Each is sent to LangSmith as feedback on
 * the trace of the run it is about (the reply's own run, else the
 * conversation's latest), in the background.
 */

export class FeedbackError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Row = typeof feedback.$inferSelect;

function toRating(row: Row): Rating {
  return {
    id: row.id,
    threadId: row.threadId,
    runId: row.runId,
    targetKind: row.targetKind as TargetKind,
    targetId: row.targetId,
    targetLabel: row.targetLabel,
    score: row.score as 1 | -1,
    reason: row.reason,
    comment: row.comment,
    depth: row.depth,
    langsmith: row.langsmith as Rating["langsmith"],
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

export interface RatingInput {
  threadId?: unknown;
  targetKind?: unknown;
  targetId?: unknown;
  targetLabel?: unknown;
  /** The message a reply rating is about (its id is also the target id). */
  messageId?: unknown;
  /** The run that wrote the target (a report section), checked against the conversation's runs. */
  runId?: unknown;
  score?: unknown;
  reason?: unknown;
  comment?: unknown;
}

const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Saves (or, with score 0, removes) a rating. Returns it, or null once removed. */
export function rate(userId: string, input: RatingInput): Rating | null {
  const targetKind = input.targetKind as TargetKind;
  if (!TARGET_KINDS.includes(targetKind)) throw new FeedbackError(400, `targetKind must be ${TARGET_KINDS.join(", ")}`);
  const targetId = text(input.targetId, 200);
  if (!targetId) throw new FeedbackError(400, "targetId is required");
  const score = input.score;
  if (score !== 1 && score !== -1 && score !== 0) throw new FeedbackError(400, "score must be 1, -1 or 0");
  const threadId = text(input.threadId, 100);
  if (threadId) {
    const owner = ownerOf(threadId);
    if (owner && owner !== userId) throw new FeedbackError(403, "not this user's conversation");
  }
  const mine = and(eq(feedback.userId, userId), eq(feedback.targetKind, targetKind), eq(feedback.targetId, targetId));
  const existing = db().select().from(feedback).where(mine).get();

  if (score === 0) {
    if (existing) {
      db().delete(feedback).where(mine).run();
      recordAudit({ userId, action: "feedback.remove", target: targetId, detail: { kind: targetKind } });
      if (existing.runId && existing.langsmith === "sent") {
        void sendFeedback(
          { id: existing.id, runId: existing.runId, key: FEEDBACK_KEYS[targetKind], score: 0, comment: "withdrawn" },
          true,
        );
      }
    }
    return null;
  }

  const named = threadId ? runById(userId, threadId, text(input.runId, 80)) : null;
  const run = named ?? (threadId ? runFor(userId, threadId, text(input.messageId, 200) ?? targetId) : null);
  const values = {
    threadId,
    runId: run?.runId ?? null,
    targetLabel: text(input.targetLabel, 200),
    score,
    reason: text(input.reason, 120),
    comment: text(input.comment, 2000),
    depth: run?.depth ?? null,
    langsmith: !langsmithOn() ? "off" : run?.runId ? "pending" : "no_run",
    updatedAt: new Date(),
  };
  const row = existing
    ? db().update(feedback).set(values).where(mine).returning().get()
    : db()
        .insert(feedback)
        .values({ id: randomUUID(), userId, targetKind, targetId, ...values })
        .returning()
        .get();
  recordAudit({
    userId,
    action: "feedback.rate",
    target: targetId,
    detail: { kind: targetKind, score, reason: values.reason, threadId },
  });

  if (values.langsmith === "pending" && row.runId) {
    const runId = row.runId;
    void sendFeedback(
      {
        id: row.id,
        runId,
        key: FEEDBACK_KEYS[targetKind],
        score: score === 1 ? 1 : 0,
        value: values.reason,
        comment: [values.reason, values.comment].filter(Boolean).join(" — ") || null,
        metadata: { target_kind: targetKind, target_id: targetId, label: values.targetLabel, thread_id: threadId },
      },
      !!existing && existing.langsmith === "sent",
    ).then((status) => {
      db().update(feedback).set({ langsmith: status }).where(eq(feedback.id, row.id)).run();
    });
  }
  return toRating(row);
}

/** A user's ratings: in one conversation, or everything since `since`. */
export function listRatings(userId: string, { threadId, since }: { threadId?: string; since?: number } = {}): Rating[] {
  const where = [eq(feedback.userId, userId)];
  if (threadId) where.push(eq(feedback.threadId, threadId));
  if (since) where.push(gte(feedback.updatedAt, new Date(since)));
  return db()
    .select()
    .from(feedback)
    .where(and(...where))
    .orderBy(desc(feedback.updatedAt))
    .limit(2000)
    .all()
    .map(toRating);
}

/** Ratings with their conversation's title, for the Feedback page. */
export function ratingsWithThreads(userId: string, since: number): (Rating & { threadTitle: string | null })[] {
  return db()
    .select({ f: feedback, threadTitle: threads.title })
    .from(feedback)
    .leftJoin(threads, eq(threads.id, feedback.threadId))
    .where(and(eq(feedback.userId, userId), gte(feedback.updatedAt, new Date(since))))
    .orderBy(desc(feedback.updatedAt))
    .limit(2000)
    .all()
    .map(({ f, threadTitle }) => ({ ...toRating(f), threadTitle: threadTitle ?? null }));
}
