import "server-only";

import { randomUUID } from "node:crypto";
import { and, asc, count as countRows, eq } from "drizzle-orm";
import { parseRule } from "@/lib/memories/rules";
import { type ContextMemory, MAX_MEMORIES, MAX_MEMORY_TEXT, type Memory } from "@/lib/memories/types";
import { recordAudit } from "./audit";
import { db } from "./db";
import { memories } from "./db/schema";
import { ownerOf } from "./threads";

/**
 * Memories: what a user asked Resonance to remember. Facts the agent reads,
 * constraints the app enforces. Only the user's own actions save one; the
 * agent can propose (the `remember` card) but never write. The enabled ones
 * go into every run's context, server-side (contextMemories).
 */

export class MemoryError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Row = typeof memories.$inferSelect;

function toMemory(row: Row): Memory {
  return {
    id: row.id,
    kind: row.kind as Memory["kind"],
    text: row.text,
    rule: row.rule ? parseRule(row.rule) : null,
    enabled: row.enabled,
    source: row.source as Memory["source"],
    threadId: row.threadId,
    toolCallId: row.toolCallId,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

export function listMemories(userId: string): Memory[] {
  return db()
    .select()
    .from(memories)
    .where(eq(memories.userId, userId))
    .orderBy(asc(memories.createdAt))
    .all()
    .map(toMemory);
}

/** The enabled memories, as the agent's run context carries them. */
export function contextMemories(userId: string): ContextMemory[] {
  return listMemories(userId)
    .filter((m) => m.enabled)
    .map((m) => ({ id: m.id, kind: m.kind, text: m.text, ...(m.rule ? { rule: m.rule } : {}) }));
}

export interface MemoryInput {
  kind?: unknown;
  text?: unknown;
  rule?: unknown;
  enabled?: unknown;
  source?: unknown;
  threadId?: unknown;
  toolCallId?: unknown;
}

function checked(input: MemoryInput, partial: boolean) {
  const out: Partial<Pick<Row, "kind" | "text" | "rule" | "enabled">> = {};
  if (input.kind !== undefined || !partial) {
    if (input.kind !== "fact" && input.kind !== "constraint")
      throw new MemoryError(400, 'kind must be "fact" or "constraint"');
    out.kind = input.kind;
  }
  if (input.text !== undefined || !partial) {
    const text = typeof input.text === "string" ? input.text.trim() : "";
    if (!text) throw new MemoryError(400, "text is required");
    out.text = text.slice(0, MAX_MEMORY_TEXT);
  }
  if (input.rule !== undefined) {
    if (input.rule === null) out.rule = null;
    else {
      const rule = parseRule(input.rule);
      if (!rule) throw new MemoryError(400, "rule is not a valid label, area or exclude_areas rule");
      out.rule = rule as Record<string, unknown>;
    }
  }
  if (input.enabled !== undefined) out.enabled = Boolean(input.enabled);
  return out;
}

export function createMemory(userId: string, input: MemoryInput): Memory {
  const values = checked(input, false);
  if (values.kind === "constraint" && !values.rule)
    throw new MemoryError(400, "a constraint needs a rule the app can enforce");
  if (values.kind === "fact") values.rule = null;
  const toolCallId = typeof input.toolCallId === "string" && input.toolCallId ? input.toolCallId.slice(0, 120) : null;
  if (toolCallId) {
    const twin = db()
      .select()
      .from(memories)
      .where(and(eq(memories.userId, userId), eq(memories.toolCallId, toolCallId)))
      .get();
    if (twin) return toMemory(twin);
  }
  const { n } = db().select({ n: countRows() }).from(memories).where(eq(memories.userId, userId)).get() ?? { n: 0 };
  if (n >= MAX_MEMORIES) throw new MemoryError(409, `you can keep up to ${MAX_MEMORIES} memories`);
  const threadId = typeof input.threadId === "string" && input.threadId ? input.threadId : null;
  if (threadId && ownerOf(threadId) && ownerOf(threadId) !== userId)
    throw new MemoryError(403, "not this user's conversation");
  const source = input.source === "chat" || input.source === "feedback" ? input.source : "page";
  const row = db()
    .insert(memories)
    .values({
      id: `mem_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
      userId,
      kind: values.kind as string,
      text: values.text as string,
      rule: values.rule ?? null,
      enabled: values.enabled ?? true,
      source,
      threadId,
      toolCallId,
    })
    .returning()
    .get();
  recordAudit({
    userId,
    action: "memory.save",
    target: row.id,
    detail: { kind: row.kind, source, text: row.text.slice(0, 120), threadId },
  });
  return toMemory(row);
}

export function updateMemory(userId: string, id: string, input: MemoryInput): Memory {
  const current = db()
    .select()
    .from(memories)
    .where(and(eq(memories.id, id), eq(memories.userId, userId)))
    .get();
  if (!current) throw new MemoryError(404, "no such memory");
  const values = checked(input, true);
  const kind = values.kind ?? current.kind;
  const rule = values.rule !== undefined ? values.rule : current.rule;
  if (kind === "constraint" && !rule) throw new MemoryError(400, "a constraint needs a rule the app can enforce");
  const row = db()
    .update(memories)
    .set({ ...values, rule: kind === "fact" ? null : rule, updatedAt: new Date() })
    .where(and(eq(memories.id, id), eq(memories.userId, userId)))
    .returning()
    .get();
  recordAudit({ userId, action: "memory.update", target: id, detail: { changed: Object.keys(values) } });
  return toMemory(row);
}

export function deleteMemory(userId: string, id: string): boolean {
  const gone = db()
    .delete(memories)
    .where(and(eq(memories.id, id), eq(memories.userId, userId)))
    .run().changes;
  if (gone) recordAudit({ userId, action: "memory.delete", target: id });
  return gone > 0;
}
