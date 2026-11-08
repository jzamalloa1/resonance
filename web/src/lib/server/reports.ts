import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  DocSchema,
  type Figure,
  type Report,
  type ReportDoc,
  type ReportExportRef,
  type ReportSummary,
  type ReportVersion,
} from "@/lib/reports/types";
import { getArtifact } from "./artifacts";
import { recordAudit } from "./audit";
import { db } from "./db";
import { exports, reports, reportVersions, threads } from "./db/schema";
import { ownerOf } from "./threads";

/**
 * Reports: written by the agent (write_report, through the internal API) and
 * edited by the user (a section's text, the title, a restore). Every save is a
 * new version. A user save names the version it started from; if the agent
 * saved in between it is refused (409) with the current report, and the reader
 * re-applies the edit on top, as the dashboard does.
 */

export class ReportError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly current?: Report,
  ) {
    super(message);
  }
}

type Row = typeof reports.$inferSelect;

function toReport(row: Row): Report {
  const parsed = DocSchema.safeParse(row.doc);
  return {
    id: row.id,
    threadId: row.threadId,
    title: row.title,
    doc: parsed.success ? parsed.data : { sections: [], sources: [] },
    version: row.version,
    editedBy: row.editedBy as Report["editedBy"],
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

export function getReport(id: string, userId: string): Report | null {
  const row = db()
    .select()
    .from(reports)
    .where(and(eq(reports.id, id), eq(reports.userId, userId)))
    .get();
  return row ? toReport(row) : null;
}

/** The conversation's most recently saved report. */
export function latestReport(userId: string, threadId: string): Report | null {
  const row = db()
    .select()
    .from(reports)
    .where(and(eq(reports.userId, userId), eq(reports.threadId, threadId)))
    .orderBy(desc(reports.updatedAt))
    .get();
  return row ? toReport(row) : null;
}

export function reportsForThread(userId: string, threadId: string): { id: string; title: string; version: number }[] {
  return db()
    .select({ id: reports.id, title: reports.title, version: reports.version })
    .from(reports)
    .where(and(eq(reports.userId, userId), eq(reports.threadId, threadId)))
    .orderBy(desc(reports.updatedAt))
    .all();
}

/** The PDFs and decks made of a report, newest first. */
export function reportExports(userId: string, reportId: string): ReportExportRef[] {
  return db()
    .select()
    .from(exports)
    .where(and(eq(exports.userId, userId), sql`json_extract(${exports.meta}, '$.report') = ${reportId}`))
    .orderBy(desc(exports.createdAt))
    .limit(40)
    .all()
    .map((e) => ({
      id: e.id,
      kind: e.kind,
      filename: e.filename,
      size: e.size,
      version: typeof e.meta.version === "number" ? e.meta.version : null,
      mask: e.meta.mask === true,
      createdAt: e.createdAt.getTime(),
    }));
}

/** Files from the same conversation that go with a report: the prescriber target lists. */
export function threadAttachments(
  userId: string,
  threadId: string | null,
): { id: string; filename: string; title: string; size: number; createdAt: number }[] {
  if (!threadId) return [];
  return db()
    .select()
    .from(exports)
    .where(and(eq(exports.userId, userId), eq(exports.threadId, threadId), eq(exports.kind, "target_list")))
    .orderBy(desc(exports.createdAt))
    .limit(3)
    .all()
    .map((e) => ({ id: e.id, filename: e.filename, title: e.title, size: e.size, createdAt: e.createdAt.getTime() }));
}

export function listReports(userId: string): ReportSummary[] {
  return db()
    .select({ r: reports, threadTitle: threads.title })
    .from(reports)
    .leftJoin(threads, eq(threads.id, reports.threadId))
    .where(eq(reports.userId, userId))
    .orderBy(desc(reports.updatedAt))
    .all()
    .map(({ r, threadTitle }) => {
      const report = toReport(r);
      const figures: Record<string, number> = {};
      for (const s of report.doc.sections) for (const f of s.figures) figures[f.kind] = (figures[f.kind] ?? 0) + 1;
      return {
        id: report.id,
        threadId: report.threadId,
        threadTitle: threadTitle ?? null,
        title: report.title,
        subtitle: report.doc.subtitle ?? null,
        summary: report.doc.summary ?? null,
        highlights: report.doc.highlights ?? [],
        sections: report.doc.sections.length,
        figures,
        version: report.version,
        editedBy: report.editedBy,
        updatedAt: report.updatedAt,
        exports: reportExports(userId, report.id),
      };
    });
}

const FIGURE_ARTIFACTS: Partial<Record<Figure["kind"], (f: Figure) => [string, string]>> = {
  map: (f) => [(f as Extract<Figure, { kind: "map" }>).map.features, "features"],
  drivers: (f) => [(f as Extract<Figure, { kind: "drivers" }>).drivers, "drivers"],
  plan: (f) => [(f as Extract<Figure, { kind: "plan" }>).plan.artifact, "plan"],
  chart: (f) => [(f as Extract<Figure, { kind: "chart" }>).chart, "chart"],
};

/** A doc from outside (agent or browser), checked: shape, unique ids, the user's own artifacts. */
function checkDoc(userId: string, input: unknown): ReportDoc {
  const parsed = DocSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ReportError(400, `doc.${issue.path.join(".")}: ${issue.message}`);
  }
  const doc = parsed.data;
  const ids = new Set<string>();
  for (const s of doc.sections) {
    if (ids.has(s.id)) throw new ReportError(400, `section id ${s.id} is used twice`);
    ids.add(s.id);
    for (const f of s.figures) {
      if (ids.has(f.id)) throw new ReportError(400, `figure id ${f.id} is used twice`);
      ids.add(f.id);
      const ref = FIGURE_ARTIFACTS[f.kind]?.(f);
      if (!ref) continue;
      const artifact = getArtifact(ref[0], userId);
      if (!artifact || artifact.kind !== ref[1]) throw new ReportError(400, `figure ${f.id}: no ${ref[1]} ${ref[0]}`);
    }
  }
  return doc;
}

export interface SaveInput {
  threadId?: unknown;
  /** The report to save a version of; absent (or null) for a new one. */
  id?: unknown;
  title?: unknown;
  doc?: unknown;
  note?: unknown;
  runId?: unknown;
  /** User saves: the version the edit started from. */
  baseVersion?: unknown;
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Saves a new version (creating the report on its first save). */
export function saveReport(userId: string, author: "agent" | "user", input: SaveInput): Report {
  const note = str(input.note, 200) || null;
  const title = str(input.title, 160);
  const runId = str(input.runId, 80) || null;

  let existing: Report | null = null;
  let threadId: string | null = null;
  if (typeof input.id === "string" && input.id) {
    existing = getReport(input.id, userId);
    if (!existing) throw new ReportError(404, "no such report");
    threadId = existing.threadId;
  } else if (author === "agent" && typeof input.threadId === "string" && input.threadId) {
    threadId = input.threadId;
    const owner = ownerOf(threadId);
    if (owner && owner !== userId) throw new ReportError(403, "not this user's conversation");
  } else {
    throw new ReportError(400, "id or threadId is required");
  }
  if (!existing && !title) throw new ReportError(400, "title is required");
  const doc = checkDoc(userId, input.doc ?? {});
  if (
    existing &&
    author === "user" &&
    typeof input.baseVersion === "number" &&
    input.baseVersion !== existing.version
  ) {
    throw new ReportError(409, "the report changed since you loaded it", existing);
  }

  const now = new Date();
  const saved = db().transaction((tx) => {
    const row = existing
      ? tx
          .update(reports)
          .set({ title: title || existing.title, doc, version: existing.version + 1, editedBy: author, updatedAt: now })
          .where(and(eq(reports.id, existing.id), eq(reports.userId, userId)))
          .returning()
          .get()
      : tx
          .insert(reports)
          .values({
            id: `rpt_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
            userId,
            threadId,
            title,
            doc,
            version: 1,
            editedBy: author,
          })
          .returning()
          .get();
    tx.insert(reportVersions)
      .values({ reportId: row.id, version: row.version, author, title: row.title, note, doc, runId })
      .run();
    return row;
  });
  recordAudit({
    userId,
    action: "report.save",
    target: saved.id,
    detail: { version: saved.version, author, sections: doc.sections.length, threadId, note },
  });
  return toReport(saved);
}

export function reportVersionsOf(id: string, userId: string): ReportVersion[] | null {
  if (!getReport(id, userId)) return null;
  return db()
    .select()
    .from(reportVersions)
    .where(eq(reportVersions.reportId, id))
    .orderBy(desc(reportVersions.version))
    .limit(100)
    .all()
    .map((v) => ({
      version: v.version,
      author: v.author as ReportVersion["author"],
      title: v.title,
      note: v.note,
      sections: Array.isArray(v.doc.sections) ? v.doc.sections.length : 0,
      createdAt: v.createdAt.getTime(),
    }));
}

/** The report as one saved version left it. */
export function reportAtVersion(id: string, userId: string, version: number): Report | null {
  const current = getReport(id, userId);
  if (!current) return null;
  const old = db()
    .select()
    .from(reportVersions)
    .where(and(eq(reportVersions.reportId, id), eq(reportVersions.version, version)))
    .get();
  if (!old) return null;
  const parsed = DocSchema.safeParse(old.doc);
  return {
    ...current,
    title: old.title,
    doc: parsed.success ? parsed.data : { sections: [], sources: [] },
    version: old.version,
    editedBy: old.author as Report["editedBy"],
    updatedAt: old.createdAt.getTime(),
  };
}

/** Brings an old version back, as a new version by the user. */
export function restoreReport(id: string, userId: string, version: number): Report {
  const old = reportAtVersion(id, userId, version);
  if (!old) throw new ReportError(404, `no version ${version}`);
  const saved = saveReport(userId, "user", { id, title: old.title, doc: old.doc, note: `Restored version ${version}` });
  recordAudit({ userId, action: "report.restore", target: id, detail: { from: version, to: saved.version } });
  return saved;
}

export function deleteReport(id: string, userId: string): boolean {
  const done = db()
    .delete(reports)
    .where(and(eq(reports.id, id), eq(reports.userId, userId)))
    .run().changes;
  if (done) recordAudit({ userId, action: "report.delete", target: id });
  return done > 0;
}
