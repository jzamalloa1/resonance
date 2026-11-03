import "server-only";

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, desc, eq } from "drizzle-orm";
import { recordAudit } from "./audit";
import { db } from "./db";
import { datasets } from "./db/schema";

/**
 * The data room's files. Every upload goes through the PHI shield (the
 * workspace bridge's /scan, agent/compliance/phi.py) before anything is
 * stored: a blocked file keeps only its report; a redacted one is stored
 * redacted. Files live under data/uploads/<user>/<dataset>/ (gitignored); the
 * agent pulls them into a conversation's sandbox through the internal API.
 */

export const ACCEPTED = [".csv", ".tsv", ".xlsx", ".pdf", ".txt", ".md", ".json", ".geojson"];
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

// Runtime data, outside the app: the fs calls below opt out of build tracing.
const UPLOADS = process.env.RESONANCE_UPLOADS ?? path.resolve(process.cwd(), "..", "data", "uploads");
const BRIDGE = process.env.WORKSPACE_BRIDGE_URL ?? "http://127.0.0.1:2025";

type Row = typeof datasets.$inferSelect;

export interface PhiReport {
  status: "clean" | "redacted" | "blocked";
  kind: "table" | "text" | "other";
  rows: number | null;
  columns: string[];
  identifiers: { column: string; kind: string; reason: string; by: string }[];
  redactions: Record<string, number>;
  redacted_columns: string[];
  small_cells: { column: string; cells: number; share: number }[];
  checked_by_model: string[];
  notes: string[];
  sanitized_name: string | null;
}

/** A dataset as the browser and the agent see it (no storage path, no owner). */
export interface Dataset {
  id: string;
  name: string;
  family: string;
  version: number;
  kind: string;
  size: number;
  status: string;
  source: string;
  phi: PhiReport;
  profile: Record<string, unknown> | null;
  mapping: Record<string, unknown> | null;
  mappingStatus: string;
  createdAt: number;
  updatedAt: number;
}

export class UploadError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function toDataset(row: Row): Dataset {
  return {
    id: row.id,
    name: row.name,
    family: row.family,
    version: row.version,
    kind: row.kind,
    size: row.size,
    status: row.status,
    source: row.source,
    phi: row.phi as unknown as PhiReport,
    profile: row.profile ?? null,
    mapping: row.mapping ?? null,
    mappingStatus: row.mappingStatus,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

async function scan(name: string, bytes: Buffer): Promise<{ report: PhiReport; sanitized: Buffer | null }> {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) throw new UploadError(503, "Uploads need the workspace bridge (INTERNAL_API_TOKEN is not set).");
  let res: Response;
  try {
    res = await fetch(`${BRIDGE}/scan?${new URLSearchParams({ name })}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/octet-stream" },
      body: new Uint8Array(bytes),
      cache: "no-store",
    });
  } catch {
    throw new UploadError(503, "The PHI shield isn't running (start the workspace bridge: make bridge).");
  }
  if (!res.ok) throw new UploadError(res.status, `The PHI shield refused the file (${res.status}).`);
  const body = (await res.json()) as { report: PhiReport; sanitized: string | null };
  return { report: body.report, sanitized: body.sanitized ? Buffer.from(body.sanitized, "base64") : null };
}

/** Scan, version and store one upload. Duplicates (same file, same bytes) return the existing row. */
export async function ingest(
  userId: string,
  fileName: string,
  bytes: Buffer,
  source: "upload" | "demo" = "upload",
  ip: string | null = null,
): Promise<Dataset> {
  const name = path.basename(fileName).replace(/[^\w.\- ()]+/g, "_");
  const ext = path.extname(name).toLowerCase();
  if (!ACCEPTED.includes(ext)) throw new UploadError(415, `${name}: ${ext || "this type"} isn't accepted.`);
  if (bytes.length > MAX_UPLOAD_BYTES) throw new UploadError(413, `${name} is larger than 25 MB.`);

  const family = name.toLowerCase();
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const versions = db()
    .select()
    .from(datasets)
    .where(and(eq(datasets.userId, userId), eq(datasets.family, family)))
    .orderBy(desc(datasets.version))
    .all();
  const same = versions.find((v) => v.sha256 === sha256);
  if (same) return toDataset(same);

  const { report, sanitized } = await scan(name, bytes);
  const id = randomUUID();
  const stored = report.sanitized_name ?? name;
  let storagePath: string | null = null;
  if (report.status !== "blocked") {
    storagePath = path.join(userId, id, stored);
    await fs.mkdir(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ UPLOADS, userId, id), {
      recursive: true,
    });
    await fs.writeFile(
      /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ UPLOADS, storagePath),
      sanitized ?? bytes,
    );
  }
  const row = db()
    .insert(datasets)
    .values({
      id,
      userId,
      name: stored,
      family,
      version: (versions[0]?.version ?? 0) + 1,
      kind: report.kind,
      size: (sanitized ?? bytes).length,
      sha256,
      status: report.status,
      source,
      phi: report as unknown as Record<string, unknown>,
      storagePath,
    })
    .returning()
    .get();
  recordAudit({
    userId,
    action: report.status === "blocked" ? "dataset.blocked" : "dataset.upload",
    target: id,
    detail: { name, status: report.status, version: row.version, source },
    ip,
  });
  return toDataset(row);
}

export function listDatasets(userId: string): Dataset[] {
  return db()
    .select()
    .from(datasets)
    .where(eq(datasets.userId, userId))
    .orderBy(desc(datasets.createdAt))
    .all()
    .map(toDataset);
}

function owned(id: string, userId: string): Row | undefined {
  return db()
    .select()
    .from(datasets)
    .where(and(eq(datasets.id, id), eq(datasets.userId, userId)))
    .get();
}

export function getDataset(id: string, userId: string): Dataset | undefined {
  const row = owned(id, userId);
  return row ? toDataset(row) : undefined;
}

/** The stored (sanitized) bytes, or undefined for someone else's or a blocked file. */
export async function readDataset(id: string, userId: string): Promise<{ row: Dataset; bytes: Buffer } | undefined> {
  const row = owned(id, userId);
  if (!row?.storagePath) return undefined;
  return {
    row: toDataset(row),
    bytes: await fs.readFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ UPLOADS, row.storagePath)),
  };
}

export async function deleteDataset(id: string, userId: string): Promise<boolean> {
  const row = owned(id, userId);
  if (!row) return false;
  db().delete(datasets).where(eq(datasets.id, id)).run();
  await fs.rm(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ UPLOADS, userId, id), {
    recursive: true,
    force: true,
  });
  return true;
}

export function updateDataset(
  id: string,
  userId: string,
  patch: { profile?: Record<string, unknown>; mapping?: Record<string, unknown>; mappingStatus?: string },
): Dataset | undefined {
  if (!owned(id, userId)) return undefined;
  const row = db()
    .update(datasets)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(datasets.id, id))
    .returning()
    .get();
  return toDataset(row);
}

/** The Velarin demo pack (data/demo/velarin), every file but the README. */
export async function demoPackFiles(): Promise<{ name: string; bytes: Buffer }[]> {
  const dir = path.resolve(process.cwd(), "..", "data", "demo", "velarin");
  const names = (await fs.readdir(/*turbopackIgnore: true*/ dir)).filter((n) => n !== "README.md").sort();
  return Promise.all(
    names.map(async (name) => ({ name, bytes: await fs.readFile(/*turbopackIgnore: true*/ path.join(dir, name)) })),
  );
}

export interface PublicSource {
  id: string;
  name: string;
  publisher: string;
  vintage: string;
  geography: string;
  url: string;
  note: string;
}

/** The public datasets the agent's fetch tools use (agent/publicdata/catalog.py, via the bridge). */
export async function publicSources(): Promise<PublicSource[]> {
  const token = process.env.INTERNAL_API_TOKEN;
  if (!token) return [];
  try {
    const res = await fetch(`${BRIDGE}/catalog`, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
    return res.ok ? ((await res.json()) as PublicSource[]) : [];
  } catch {
    return [];
  }
}
