import type { ExportSummary } from "@/lib/server/exports";
import type { Report, ReportDoc, ReportExportRef, ReportVersion } from "./types";

/** Browser calls for reports, shared by Explore's stage, the reader and the gallery. */

export type DocEdit = (doc: ReportDoc) => ReportDoc;

async function json<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? res.statusText);
  return body;
}

function send(url: string, method: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method,
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export async function getReport(id: string): Promise<{ report: Report; exports: ReportExportRef[] }> {
  return json(await fetch(`/api/reports/${id}`, { credentials: "same-origin" }));
}

export async function getThreadReport(threadId: string): Promise<Report | null> {
  const res = await fetch(`/api/reports?threadId=${encodeURIComponent(threadId)}`, { credentials: "same-origin" });
  return (await json<{ report: Report | null }>(res)).report;
}

/**
 * Saves the user's edit on top of `base`. If the agent saved a newer version
 * meanwhile (409), the same edit is applied to that version instead.
 */
export async function saveEdit(base: Report, fn: DocEdit, note: string, title?: string): Promise<Report> {
  const patch = (r: Report) =>
    send(`/api/reports/${r.id}`, "PATCH", { doc: fn(r.doc), title, note, baseVersion: r.version });
  const res = await patch(base);
  if (res.status === 409) {
    const { report: newer } = (await res.json()) as { report: Report };
    return (await json<{ report: Report }>(await patch(newer))).report;
  }
  return (await json<{ report: Report }>(res)).report;
}

export async function listVersions(id: string): Promise<ReportVersion[]> {
  return (await json<{ versions: ReportVersion[] }>(await fetch(`/api/reports/${id}/versions`))).versions;
}

export async function getVersion(id: string, version: number): Promise<Report> {
  return (await json<{ report: Report }>(await fetch(`/api/reports/${id}/versions?version=${version}`))).report;
}

export async function restoreVersion(id: string, version: number): Promise<Report> {
  return (await json<{ report: Report }>(await send(`/api/reports/${id}/versions`, "POST", { version }))).report;
}

export async function exportFiles(id: string, formats: ("pdf" | "pptx")[], mask: boolean): Promise<ExportSummary[]> {
  return (await json<{ exports: ExportSummary[] }>(await send(`/api/reports/${id}/export`, "POST", { formats, mask })))
    .exports;
}

export const downloadUrl = (exportId: string) => `/api/exports/${exportId}`;
