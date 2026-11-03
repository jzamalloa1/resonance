/**
 * Uploading to the data room from the browser, shared by the Data room page
 * and the drop target on Explore. Every file goes through the PHI shield on
 * the server; the results say what happened to each one.
 */

export interface DatasetView {
  id: string;
  name: string;
  family: string;
  version: number;
  kind: string;
  size: number;
  status: "clean" | "redacted" | "blocked" | string;
  source: string;
  phi: {
    rows: number | null;
    columns: string[];
    identifiers: { column: string; kind: string; reason: string; by: string }[];
    redactions: Record<string, number>;
    redacted_columns: string[];
    small_cells: { column: string; cells: number; share: number }[];
    checked_by_model: string[];
    notes: string[];
  };
  profile: { file?: string; tables?: ProfileTable[] } | null;
  mapping: { grain?: string; columns?: { column: string; role: string; type: string; meaning: string }[] } | null;
  mappingStatus: string;
  createdAt: number;
}

export interface ProfileTable {
  name: string;
  rows: number;
  columns: { name: string; role_hint: string; type_hint: string; distinct: number; non_null_pct: number }[];
}

export type UploadResult = { dataset: DatasetView } | { name: string; error: string };

export const ACCEPT = ".csv,.tsv,.xlsx,.pdf,.txt,.md,.json,.geojson";

export async function uploadFiles(files: File[]): Promise<UploadResult[]> {
  const form = new FormData();
  for (const f of files) form.append("files", f);
  const res = await fetch("/api/datasets", { method: "POST", body: form });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Upload failed (${res.status})`);
  return (await res.json()).results as UploadResult[];
}

export async function loadDemoPack(): Promise<UploadResult[]> {
  const res = await fetch("/api/datasets/demo", { method: "POST" });
  if (!res.ok)
    throw new Error((await res.json().catch(() => ({}))).error ?? `Couldn't load the demo pack (${res.status})`);
  return (await res.json()).results as UploadResult[];
}

/** One line per upload outcome, for a toast. */
export function summarize(results: UploadResult[]): string {
  const count = (s: string) => results.filter((r) => "dataset" in r && r.dataset.status === s).length;
  const failed = results.filter((r) => "error" in r).length;
  return [
    count("clean") && `${count("clean")} clean`,
    count("redacted") && `${count("redacted")} redacted`,
    count("blocked") && `${count("blocked")} blocked by the PHI shield`,
    failed && `${failed} refused`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What to tell the agent after an upload: the usable files, and the ones it can't have. */
export function analysisPrompt(datasets: DatasetView[]): string {
  const usable = datasets.filter((d) => d.status !== "blocked").map((d) => d.name);
  const blocked = datasets.filter((d) => d.status === "blocked").map((d) => d.name);
  return [
    `I've added ${usable.length} file${usable.length === 1 ? "" : "s"} to the data room: ${usable.join(", ")}.`,
    blocked.length ? `The PHI shield blocked ${blocked.join(", ")}.` : "",
    "Have the data steward load, profile and map the tables, and the insights miner pull the themes from the notes and documents. Then tell me what we have to work with.",
  ]
    .filter(Boolean)
    .join(" ");
}
