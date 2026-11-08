import "server-only";

import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { recordAudit } from "./audit";
import { db } from "./db";
import { exports } from "./db/schema";
import { ownerOf } from "./threads";

/**
 * Exports: files made for the user to download. The prescriber target list
 * comes from the agent through the internal API; a report's PDF and deck are
 * made here (report-export.ts). The row describes the file,
 * data/exports/<user>/ holds it. Downloads are owner-checked and audited.
 */

export const EXPORT_KINDS = ["target_list", "report_pdf", "report_pptx"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const MAX_EXPORT_BYTES = 25 * 1024 * 1024;

const MIME: Record<string, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
  pdf: "application/pdf",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

// Runtime data, outside the app: the fs calls below opt out of build tracing.
const ROOT = process.env.RESONANCE_EXPORTS ?? path.resolve(process.cwd(), "..", "data", "exports");

export interface ExportSummary {
  id: string;
  kind: ExportKind;
  title: string;
  filename: string;
  mime: string;
  size: number;
  threadId: string | null;
  meta: Record<string, unknown>;
  createdAt: number;
}

export class ExportError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function summary(row: typeof exports.$inferSelect): ExportSummary {
  return {
    id: row.id,
    kind: row.kind as ExportKind,
    title: row.title,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    threadId: row.threadId,
    meta: row.meta,
    createdAt: row.createdAt.getTime(),
  };
}

/** A safe download name: letters, digits, dot, dash and underscore, with a known extension. */
function cleanName(name: unknown): { filename: string; mime: string } {
  const raw = typeof name === "string" ? name : "";
  const filename = raw
    .replace(/[^\w.-]+/g, "_")
    .replace(/^\.+/, "")
    .slice(0, 120);
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (!filename || !MIME[ext]) throw new ExportError(400, `filename must end in ${Object.keys(MIME).join(", ")}`);
  return { filename, mime: MIME[ext] };
}

/** Stores one file for `userId`: `{kind, title, filename, threadId, meta, content (base64 or bytes)}`. */
export async function saveExport(
  userId: string,
  input: { kind?: unknown; title?: unknown; filename?: unknown; threadId?: unknown; meta?: unknown; content?: unknown },
): Promise<ExportSummary> {
  const kind = input.kind as ExportKind;
  if (!EXPORT_KINDS.includes(kind)) throw new ExportError(400, `kind must be one of ${EXPORT_KINDS.join(", ")}`);
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 200) : "";
  if (!title) throw new ExportError(400, "title is required");
  const { filename, mime } = cleanName(input.filename);
  const bytes = Buffer.isBuffer(input.content)
    ? input.content
    : typeof input.content === "string"
      ? Buffer.from(input.content, "base64")
      : null;
  if (!bytes) throw new ExportError(400, "content (base64) is required");
  if (!bytes.length) throw new ExportError(400, "content is empty");
  if (bytes.length > MAX_EXPORT_BYTES) throw new ExportError(413, "export is too large");
  const meta = input.meta && typeof input.meta === "object" ? (input.meta as Record<string, unknown>) : {};
  const threadId = typeof input.threadId === "string" && input.threadId ? input.threadId : null;
  if (threadId) {
    const owner = ownerOf(threadId);
    if (owner && owner !== userId) throw new ExportError(403, "not this user's conversation");
  }

  const id = `exp_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const storagePath = path.join(userId, `${id}.${filename.split(".").pop()}`);
  await fs.mkdir(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, userId), { recursive: true });
  await fs.writeFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, storagePath), bytes);
  const row = db()
    .insert(exports)
    .values({ id, userId, threadId, kind, title, filename, mime, size: bytes.length, meta, storagePath })
    .returning()
    .get();
  recordAudit({ userId, action: "export.create", target: id, detail: { kind, title, filename, threadId, ...meta } });
  return summary(row);
}

/** The file and its description, if it is the user's (audited as a download). */
export async function readExport(
  id: string,
  userId: string,
  ip?: string | null,
): Promise<{ summary: ExportSummary; bytes: Buffer } | null> {
  const row = db()
    .select()
    .from(exports)
    .where(and(eq(exports.id, id), eq(exports.userId, userId)))
    .get();
  if (!row) return null;
  const bytes = await fs.readFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, row.storagePath));
  recordAudit({
    userId,
    action: "export.download",
    target: id,
    detail: { kind: row.kind, filename: row.filename, threadId: row.threadId },
    ip,
  });
  return { summary: summary(row), bytes };
}
