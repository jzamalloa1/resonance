import "server-only";

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { checkSpec, parseSpec } from "@/lib/charts/spec";
import { recordAudit } from "./audit";
import { db } from "./db";
import { artifacts } from "./db/schema";
import { ownerOf } from "./threads";

/**
 * Artifacts: what an agent publishes for the browser to fetch by id (map
 * layers, charts, outreach drafts, the driver model, channel plans; report
 * figures later). The agent sends the table
 * through the internal API with its small cells already blanked; the row
 * holds the description, the file under data/artifacts/<user>/ the rows.
 * Artifacts never change: publishing the same content again returns the
 * existing one.
 */

export const KINDS = ["features", "area", "points", "chart", "material", "drivers", "plan"] as const;
export type ArtifactKind = (typeof KINDS)[number];
export const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;

// Runtime data, outside the app: the fs calls below opt out of build tracing.
const ROOT = process.env.RESONANCE_ARTIFACTS ?? path.resolve(process.cwd(), "..", "data", "artifacts");

/** Row-major table: what pandas' `to_json(orient="split")` writes. */
export interface ArtifactTable {
  columns: string[];
  data: unknown[][];
}

export interface ArtifactSummary {
  id: string;
  kind: ArtifactKind;
  title: string;
  threadId: string | null;
  size: number;
  meta: Record<string, unknown>;
  createdAt: number;
}

export class ArtifactError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function summary(row: typeof artifacts.$inferSelect): ArtifactSummary {
  return {
    id: row.id,
    kind: row.kind as ArtifactKind,
    title: row.title,
    threadId: row.threadId,
    size: row.size,
    meta: row.meta,
    createdAt: row.createdAt.getTime(),
  };
}

function isTable(value: unknown): value is ArtifactTable {
  const v = value as ArtifactTable;
  return (
    !!v &&
    Array.isArray(v.columns) &&
    v.columns.every((c) => typeof c === "string") &&
    Array.isArray(v.data) &&
    v.data.every((row) => Array.isArray(row) && row.length === v.columns.length)
  );
}

/** Validates and stores one artifact for `userId`; returns it (or its identical twin). */
export async function publishArtifact(
  userId: string,
  input: { kind?: unknown; title?: unknown; threadId?: unknown; meta?: unknown; data?: unknown },
): Promise<ArtifactSummary> {
  const kind = input.kind as ArtifactKind;
  if (!KINDS.includes(kind)) throw new ArtifactError(400, `kind must be one of ${KINDS.join(", ")}`);
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 200) : "";
  if (!title) throw new ArtifactError(400, "title is required");
  const meta = input.meta && typeof input.meta === "object" ? (input.meta as Record<string, unknown>) : {};
  if (!isTable(input.data)) throw new ArtifactError(400, "data must be {columns, data} with one array per row");
  if (kind === "chart") {
    const parsed = parseSpec(meta.spec);
    if ("error" in parsed) throw new ArtifactError(400, `meta.spec: ${parsed.error}`);
    const problems = checkSpec(parsed.spec, { columns: input.data.columns, rows: input.data.data });
    if (problems.length) throw new ArtifactError(400, `meta.spec: ${problems.join("; ")}`);
  }
  const threadId = typeof input.threadId === "string" && input.threadId ? input.threadId : null;
  if (threadId) {
    const owner = ownerOf(threadId);
    if (owner && owner !== userId) throw new ArtifactError(403, "not this user's conversation");
  }

  const body = JSON.stringify(input.data);
  if (body.length > MAX_ARTIFACT_BYTES) throw new ArtifactError(413, "artifact is too large");
  const sha256 = createHash("sha256")
    .update(JSON.stringify([kind, title, meta, threadId]))
    .update(body)
    .digest("hex");
  const twin = db()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.userId, userId), eq(artifacts.sha256, sha256)))
    .get();
  if (twin) return summary(twin);

  const id = `art_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
  const storagePath = path.join(userId, `${id}.json`);
  await fs.mkdir(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, userId), { recursive: true });
  await fs.writeFile(/*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, storagePath), body);
  const row = db()
    .insert(artifacts)
    .values({ id, userId, threadId, kind, title, size: body.length, sha256, meta, storagePath })
    .returning()
    .get();
  recordAudit({
    userId,
    action: "artifact.publish",
    target: id,
    detail: { kind, title, threadId, rows: (input.data as ArtifactTable).data.length },
  });
  return summary(row);
}

/** The artifact's description, if it is the user's. */
export function getArtifact(id: string, userId: string): ArtifactSummary | null {
  const row = db()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, id), eq(artifacts.userId, userId)))
    .get();
  return row ? summary(row) : null;
}

/** The artifact as JSON text: its description plus `data`, without re-parsing the rows. */
export async function artifactJson(id: string, userId: string): Promise<string | null> {
  const row = db()
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.id, id), eq(artifacts.userId, userId)))
    .get();
  if (!row) return null;
  const data = await fs.readFile(
    /*turbopackIgnore: true*/ path.join(/*turbopackIgnore: true*/ ROOT, row.storagePath),
    "utf8",
  );
  const head = JSON.stringify(summary(row));
  return `${head.slice(0, -1)},"data":${data}}`;
}
