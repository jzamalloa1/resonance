import "server-only";

import { and, desc, eq, inArray, like, lt, or, type SQL } from "drizzle-orm";
import { db } from "./db";
import { audit as auditTable } from "./db/schema";

/**
 * The audit log: one row per thing worth answering "who did that, and when?"
 * for. Writes never throw — a failed audit row must not fail the action it
 * records — but they do log.
 */

export type AuditAction =
  | "auth.sign_up"
  | "auth.sign_in"
  | "auth.sign_in_failed"
  | "auth.sign_out"
  | "passkey.add"
  | "passkey.delete"
  | "thread.create"
  | "thread.run"
  | "thread.denied"
  | "thread.rename"
  | "thread.delete"
  | "workspace.download"
  | "dataset.upload"
  | "dataset.blocked"
  | "dataset.delete"
  | "dataset.download"
  | "dataset.mapping"
  | "artifact.publish"
  | "dashboard.save"
  | "dashboard.delete"
  | "report.save"
  | "report.restore"
  | "report.delete"
  | "report.export"
  | "agent.tool"
  | "memory.save"
  | "memory.update"
  | "memory.delete"
  | "feedback.rate"
  | "feedback.remove"
  | "compliance.flag"
  | "compliance.block"
  | "material.draft"
  | "material.decision"
  | "focus.decision"
  | "export.create"
  | "export.download"
  | "browser.session"
  | "browser.handoff";

export interface AuditEntry {
  userId?: string | null;
  action: AuditAction;
  target?: string | null;
  detail?: Record<string, unknown>;
  ip?: string | null;
}

export function recordAudit(entry: AuditEntry): void {
  try {
    db()
      .insert(auditTable)
      .values({
        userId: entry.userId ?? null,
        action: entry.action,
        target: entry.target ?? null,
        detail: entry.detail,
        ip: entry.ip ?? null,
      })
      .run();
  } catch (error) {
    console.error("[audit] write failed", entry.action, error);
  }
}

export interface AuditRow {
  id: number;
  at: number;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
}

/** A user's own events, newest first; `before` pages backwards by id, `prefixes` filters by action. */
export function listAudit(
  userId: string,
  { limit = 100, before, prefixes }: { limit?: number; before?: number; prefixes?: string[] } = {},
): AuditRow[] {
  const parts: (SQL | undefined)[] = [eq(auditTable.userId, userId)];
  if (before) parts.push(lt(auditTable.id, before));
  if (prefixes?.length) {
    const exact = prefixes.filter((p) => !p.endsWith("."));
    const families = prefixes.filter((p) => p.endsWith("."));
    parts.push(
      or(
        ...(exact.length ? [inArray(auditTable.action, exact)] : []),
        ...families.map((f) => like(auditTable.action, `${f}%`)),
      ),
    );
  }
  const where = and(...parts);
  return db()
    .select()
    .from(auditTable)
    .where(where)
    .orderBy(desc(auditTable.id))
    .limit(limit)
    .all()
    .map((r) => ({
      id: r.id,
      at: r.at.getTime(),
      action: r.action,
      target: r.target,
      detail: r.detail ?? null,
      ip: r.ip,
    }));
}

/** The client address as the proxy chain reports it (local dev: none). */
export function clientIp(headers: Headers): string | null {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || null;
}
