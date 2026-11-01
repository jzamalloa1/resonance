import "server-only";

import { and, desc, eq } from "drizzle-orm";
import { db } from "./db";
import { threads } from "./db/schema";

/**
 * Conversations: who owns each one, its title, and (on the Local runner) its
 * latest snapshot.
 *
 * Why the web app keeps its own copy instead of reading the agent server's
 * threads: under `mda dev`, LangGraph's thread store lives inside
 * `agent/.mda/build/`, which every `mda dev` start empties, so a restart
 * erases local history. A deployed MDA agent keeps durable threads; this store
 * is what makes history survive on a laptop. The snapshot is also the only
 * copy that holds subagent work and reasoning (SubagentTracker re-inserts
 * them into what the browser receives; the agent server's thread has the
 * lead's messages only).
 */

export type Runner = "local" | "intelligence";

export interface ThreadSummary {
  id: string;
  title: string;
  provider: string;
  runner: Runner;
  createdAt: number;
  updatedAt: number;
}

export interface ThreadSnapshot {
  messages: unknown[];
  state: Record<string, unknown>;
}

const MAX_TITLE = 80;

export function titleFrom(text: string): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  if (!oneLine) return "New analysis";
  return oneLine.length <= MAX_TITLE ? oneLine : `${oneLine.slice(0, MAX_TITLE - 1).trimEnd()}…`;
}

export function ownerOf(threadId: string): string | undefined {
  return db().select({ userId: threads.userId }).from(threads).where(eq(threads.id, threadId)).get()?.userId;
}

/**
 * Registers a thread to `userId` on its first run, atomically, and reports
 * whose it is afterwards: "claimed" (new, now theirs), "owned" (already
 * theirs), or "denied" (someone else's).
 */
export function claimThread(
  threadId: string,
  userId: string,
  init: { title: string; provider: string; runner: Runner },
): "claimed" | "owned" | "denied" {
  const inserted = db()
    .insert(threads)
    .values({ id: threadId, userId, title: titleFrom(init.title), provider: init.provider, runner: init.runner })
    .onConflictDoNothing()
    .run();
  if (inserted.changes === 1) return "claimed";
  return ownerOf(threadId) === userId ? "owned" : "denied";
}

export function touchThread(threadId: string) {
  db().update(threads).set({ updatedAt: new Date() }).where(eq(threads.id, threadId)).run();
}

export function providerOf(threadId: string): string | undefined {
  return db().select({ provider: threads.provider }).from(threads).where(eq(threads.id, threadId)).get()?.provider;
}

export function saveSnapshot(threadId: string, snapshot: ThreadSnapshot) {
  db()
    .update(threads)
    .set({ messages: snapshot.messages, state: snapshot.state, updatedAt: new Date() })
    .where(eq(threads.id, threadId))
    .run();
}

export function getSnapshot(threadId: string): ThreadSnapshot | undefined {
  const row = db()
    .select({ messages: threads.messages, state: threads.state })
    .from(threads)
    .where(eq(threads.id, threadId))
    .get();
  if (!row?.messages) return undefined;
  return { messages: row.messages, state: row.state ?? {} };
}

export function listThreads(userId: string, limit = 100): ThreadSummary[] {
  return db()
    .select({
      id: threads.id,
      title: threads.title,
      provider: threads.provider,
      runner: threads.runner,
      createdAt: threads.createdAt,
      updatedAt: threads.updatedAt,
    })
    .from(threads)
    .where(eq(threads.userId, userId))
    .orderBy(desc(threads.updatedAt))
    .limit(limit)
    .all()
    .map((r) => ({
      ...r,
      runner: r.runner as Runner,
      createdAt: r.createdAt.getTime(),
      updatedAt: r.updatedAt.getTime(),
    }));
}

/** Renames one of the user's threads; false when it isn't theirs. */
export function renameThread(threadId: string, userId: string, title: string): boolean {
  const res = db()
    .update(threads)
    .set({ title: titleFrom(title) })
    .where(and(eq(threads.id, threadId), eq(threads.userId, userId)))
    .run();
  return res.changes === 1;
}

/** Deletes one of the user's threads; false when it isn't theirs. */
export function deleteThread(threadId: string, userId: string): boolean {
  return (
    db()
      .delete(threads)
      .where(and(eq(threads.id, threadId), eq(threads.userId, userId)))
      .run().changes === 1
  );
}
