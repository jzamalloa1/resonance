import { z } from "zod";

/**
 * A dashboard: tiles on a 12-column grid, one dashboard per conversation.
 * The agent adds and changes tiles (update_dashboard); the user drags,
 * resizes, renames, removes and pins. Every save is a version. Shared by the
 * server (validation), the canvas and the agent's tool (agent/tools/dashboard.py
 * writes the same shape).
 */

export const COLS = 12;
export const ROW_HEIGHT = 56;
export const MARGIN = 12;

export const LayoutSchema = z.object({
  x: z
    .number()
    .int()
    .min(0)
    .max(COLS - 1),
  y: z.number().int().min(0).max(500),
  w: z.number().int().min(1).max(COLS),
  h: z.number().int().min(1).max(16),
});

export const StatSchema = z.object({
  value: z.union([z.number(), z.string().max(40)]),
  unit: z.string().max(20).optional(),
  label: z.string().max(80).optional(),
  delta: z.number().optional(),
  /** "%": a relative change; "pts": points; absent: the value's own unit. */
  delta_unit: z.enum(["%", "pts"]).optional(),
  /** What the delta compares against, e.g. "vs. last quarter". */
  delta_label: z.string().max(60).optional(),
  /** Which direction is good news (colors the delta). */
  good: z.enum(["up", "down"]).optional(),
  sparkline: z.array(z.number()).max(52).optional(),
  source: z.string().max(40).optional(),
});

export const MapTileSchema = z.object({
  /** The area features artifact the tile colors. */
  features: z.string().max(80),
  state: z.string().max(2),
  /** opportunity, resonance, prevalence. */
  layer: z.string().max(80),
});

export const TileSchema = z.object({
  id: z.string().min(1).max(40),
  kind: z.enum(["chart", "stat", "text", "map"]),
  title: z.string().min(1).max(120),
  layout: LayoutSchema,
  chart: z.string().max(80).optional(),
  stat: StatSchema.optional(),
  text: z.string().max(4000).optional(),
  map: MapTileSchema.optional(),
  /** Who added it. */
  by: z.enum(["agent", "user"]).optional(),
});

export const TilesSchema = z.array(TileSchema).max(40);

export type Layout = z.infer<typeof LayoutSchema>;
export type Stat = z.infer<typeof StatSchema>;
export type Tile = z.infer<typeof TileSchema>;

export interface Dashboard {
  id: string;
  threadId: string | null;
  title: string;
  description: string | null;
  tiles: Tile[];
  version: number;
  editedBy: "agent" | "user";
  updatedAt: number;
}

export interface DashboardVersion {
  version: number;
  author: "agent" | "user";
  title: string;
  note: string | null;
  tiles: number;
  createdAt: number;
}

/** An old version, opened from History to look at before restoring it. */
export interface VersionPreview {
  dashboard: Dashboard;
  note: string | null;
}

/** The `dashboard` state key the agent writes: a pointer the canvas refetches by. */
export interface DashboardRef {
  id: string;
  version: number;
  title: string;
  at: number;
}

export function readDashboardRef(state: unknown): DashboardRef | null {
  const v = (state as { dashboard?: unknown } | undefined)?.dashboard as DashboardRef | undefined;
  return v && typeof v === "object" && typeof v.id === "string" ? v : null;
}

/** Tile sizes the agent asks for, as grid cells (w × h). Stats are short. */
export const SIZES: Record<"s" | "m" | "l" | "xl", Layout["w"]> = { s: 3, m: 6, l: 8, xl: 12 };

/** Where a new tile of `w × h` goes: the first gap scanning rows top to bottom. */
export function place(tiles: Pick<Tile, "layout">[], w: number, h: number): Layout {
  const width = Math.min(Math.max(1, w), COLS);
  const taken = (x: number, y: number) =>
    tiles.some(({ layout: l }) => x < l.x + l.w && x + width > l.x && y < l.y + l.h && y + h > l.y);
  for (let y = 0; y < 500; y++) {
    for (let x = 0; x + width <= COLS; x++) {
      if (!taken(x, y)) return { x, y, w: width, h };
    }
  }
  return { x: 0, y: 500 - h, w: width, h };
}
