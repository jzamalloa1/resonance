import "server-only";

import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import {
  type Dashboard,
  type DashboardVersion,
  place,
  type Tile,
  TilesSchema,
  type VersionPreview,
} from "@/lib/dashboards/types";
import { getArtifact } from "./artifacts";
import { recordAudit } from "./audit";
import { db } from "./db";
import { dashboards, dashboardVersions, threads } from "./db/schema";
import { ownerOf } from "./threads";

/**
 * Dashboards: one per conversation, saved by the agent (update_dashboard,
 * through the internal API) and by the user (layout, rename, remove, pin,
 * restore). Every save is a new version. A user save names the version it
 * started from; if the agent saved in between, it is refused (409) with the
 * current dashboard, and the canvas re-applies the edit on top of it.
 */

export class DashboardError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly current?: Dashboard,
  ) {
    super(message);
  }
}

type Row = typeof dashboards.$inferSelect;

function toDashboard(row: Row): Dashboard {
  return {
    id: row.id,
    threadId: row.threadId,
    title: row.title,
    description: row.description,
    tiles: row.tiles as Tile[],
    version: row.version,
    editedBy: row.editedBy as Dashboard["editedBy"],
    updatedAt: row.updatedAt.getTime(),
  };
}

export function getDashboard(id: string, userId: string): Dashboard | null {
  const row = db()
    .select()
    .from(dashboards)
    .where(and(eq(dashboards.id, id), eq(dashboards.userId, userId)))
    .get();
  return row ? toDashboard(row) : null;
}

export function dashboardForThread(userId: string, threadId: string): Dashboard | null {
  const row = db()
    .select()
    .from(dashboards)
    .where(and(eq(dashboards.userId, userId), eq(dashboards.threadId, threadId)))
    .get();
  return row ? toDashboard(row) : null;
}

export interface DashboardSummary {
  id: string;
  threadId: string | null;
  threadTitle: string | null;
  title: string;
  description: string | null;
  tiles: number;
  kinds: Record<string, number>;
  version: number;
  editedBy: string;
  updatedAt: number;
}

export function listDashboards(userId: string): DashboardSummary[] {
  return db()
    .select({ d: dashboards, threadTitle: threads.title })
    .from(dashboards)
    .leftJoin(threads, eq(threads.id, dashboards.threadId))
    .where(eq(dashboards.userId, userId))
    .orderBy(desc(dashboards.updatedAt))
    .all()
    .map(({ d, threadTitle }) => {
      const tiles = d.tiles as Tile[];
      const kinds: Record<string, number> = {};
      for (const t of tiles) kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
      return {
        id: d.id,
        threadId: d.threadId,
        threadTitle: threadTitle ?? null,
        title: d.title,
        description: d.description,
        tiles: tiles.length,
        kinds,
        version: d.version,
        editedBy: d.editedBy,
        updatedAt: d.updatedAt.getTime(),
      };
    });
}

/** Tiles from outside (agent or browser), checked: shape, unique ids, the user's own artifacts. */
function checkTiles(userId: string, input: unknown): Tile[] {
  const parsed = TilesSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new DashboardError(400, `tiles.${issue.path.join(".")}: ${issue.message}`);
  }
  const tiles = parsed.data;
  const ids = new Set<string>();
  for (const t of tiles) {
    if (ids.has(t.id)) throw new DashboardError(400, `tile id ${t.id} is used twice`);
    ids.add(t.id);
    if (t.kind === "chart") {
      const chart = t.chart ? getArtifact(t.chart, userId) : null;
      if (!chart || chart.kind !== "chart") throw new DashboardError(400, `tile ${t.id}: no chart ${t.chart ?? ""}`);
    }
    if (t.kind === "stat" && !t.stat) throw new DashboardError(400, `tile ${t.id}: a stat tile needs "stat"`);
    if (t.kind === "text" && !t.text) throw new DashboardError(400, `tile ${t.id}: a text tile needs "text"`);
    if (t.kind === "map") {
      const features = t.map ? getArtifact(t.map.features, userId) : null;
      if (!features || features.kind !== "features") throw new DashboardError(400, `tile ${t.id}: no area features`);
    }
  }
  return tiles;
}

export interface SaveInput {
  threadId?: unknown;
  id?: unknown;
  title?: unknown;
  description?: unknown;
  tiles?: unknown;
  note?: unknown;
  /** User saves: the version the edit started from. */
  baseVersion?: unknown;
}

/** Saves a new version (creating the thread's dashboard on first save). */
export function saveDashboard(userId: string, author: "agent" | "user", input: SaveInput): Dashboard {
  const tiles = checkTiles(userId, input.tiles ?? []);
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) || null : null;
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 120) : "";
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 400) : undefined;

  let existing: Dashboard | null = null;
  let threadId: string | null = null;
  if (typeof input.id === "string") {
    existing = getDashboard(input.id, userId);
    if (!existing) throw new DashboardError(404, "no such dashboard");
    threadId = existing.threadId;
  } else if (typeof input.threadId === "string" && input.threadId) {
    threadId = input.threadId;
    const owner = ownerOf(threadId);
    if (owner && owner !== userId) throw new DashboardError(403, "not this user's conversation");
    existing = dashboardForThread(userId, threadId);
  } else {
    throw new DashboardError(400, "id or threadId is required");
  }

  if (
    existing &&
    author === "user" &&
    typeof input.baseVersion === "number" &&
    input.baseVersion !== existing.version
  ) {
    throw new DashboardError(409, "the dashboard changed since you loaded it", existing);
  }

  const now = new Date();
  const saved = db().transaction((tx) => {
    let row: Row;
    if (existing) {
      row = tx
        .update(dashboards)
        .set({
          title: title || existing.title,
          ...(description !== undefined ? { description } : {}),
          tiles,
          version: existing.version + 1,
          editedBy: author,
          updatedAt: now,
        })
        .where(and(eq(dashboards.id, existing.id), eq(dashboards.userId, userId)))
        .returning()
        .get();
    } else {
      row = tx
        .insert(dashboards)
        .values({
          id: `dsh_${randomUUID().replaceAll("-", "").slice(0, 16)}`,
          userId,
          threadId,
          title: title || "Dashboard",
          description: description ?? null,
          tiles,
          version: 1,
          editedBy: author,
        })
        .returning()
        .get();
    }
    tx.insert(dashboardVersions)
      .values({ dashboardId: row.id, version: row.version, author, title: row.title, note, tiles })
      .run();
    return row;
  });
  recordAudit({
    userId,
    action: "dashboard.save",
    target: saved.id,
    detail: { version: saved.version, author, tiles: tiles.length, threadId, note },
  });
  return toDashboard(saved);
}

export function dashboardVersionsOf(id: string, userId: string): DashboardVersion[] | null {
  if (!getDashboard(id, userId)) return null;
  return db()
    .select()
    .from(dashboardVersions)
    .where(eq(dashboardVersions.dashboardId, id))
    .orderBy(desc(dashboardVersions.version))
    .limit(100)
    .all()
    .map((v) => ({
      version: v.version,
      author: v.author as DashboardVersion["author"],
      title: v.title,
      note: v.note,
      tiles: (v.tiles as unknown[]).length,
      createdAt: v.createdAt.getTime(),
    }));
}

/** The dashboard as one saved version left it: what History shows before a restore. */
export function dashboardAtVersion(id: string, userId: string, version: number): VersionPreview | null {
  const current = getDashboard(id, userId);
  if (!current) return null;
  const old = db()
    .select()
    .from(dashboardVersions)
    .where(and(eq(dashboardVersions.dashboardId, id), eq(dashboardVersions.version, version)))
    .get();
  if (!old) return null;
  return {
    dashboard: {
      ...current,
      title: old.title,
      tiles: old.tiles as Tile[],
      version: old.version,
      editedBy: old.author as Dashboard["editedBy"],
      updatedAt: old.createdAt.getTime(),
    },
    note: old.note,
  };
}

/** Brings an old version back, as a new version by the user. */
export function restoreDashboard(id: string, userId: string, version: number): Dashboard {
  const current = getDashboard(id, userId);
  if (!current) throw new DashboardError(404, "no such dashboard");
  const old = db()
    .select()
    .from(dashboardVersions)
    .where(and(eq(dashboardVersions.dashboardId, id), eq(dashboardVersions.version, version)))
    .get();
  if (!old) throw new DashboardError(404, `no version ${version}`);
  return saveDashboard(userId, "user", { id, title: old.title, tiles: old.tiles, note: `Restored version ${version}` });
}

/** Adds a chart the agent drew in the chat to the conversation's dashboard. */
export function pinChart(userId: string, threadId: string, chartId: string): Dashboard {
  const chart = getArtifact(chartId, userId);
  if (!chart || chart.kind !== "chart") throw new DashboardError(404, "no such chart");
  const current = dashboardForThread(userId, threadId);
  const tiles = current?.tiles ?? [];
  if (tiles.some((t) => t.chart === chartId)) return current as Dashboard;
  const tile: Tile = {
    id: `t_${randomUUID().slice(0, 8)}`,
    kind: "chart",
    title: chart.title,
    chart: chartId,
    layout: place(tiles, 6, 5),
    by: "user",
  };
  return saveDashboard(userId, "user", {
    threadId,
    title: current?.title ?? "Dashboard",
    tiles: [...tiles, tile],
    note: `Pinned “${chart.title}”`,
  });
}

export function deleteDashboard(id: string, userId: string): boolean {
  const done = db()
    .delete(dashboards)
    .where(and(eq(dashboards.id, id), eq(dashboards.userId, userId)))
    .run().changes;
  if (done) recordAudit({ userId, action: "dashboard.delete", target: id });
  return done > 0;
}
