/**
 * The map stage's shapes: what the agent writes into the `map` and `weights`
 * state keys (agent/middleware/canvas.py, agent/tools/map.py) and what an
 * artifact looks like when the browser fetches it (/api/artifacts/[id]).
 */

export type LayerKind = "score" | "area" | "points";
export type Ramp = "sequential" | "diverging";

export interface LayerRef {
  id: string;
  kind: LayerKind;
  artifact: string;
  title: string;
  /** For an area layer: the column to color by. */
  column?: string;
  description?: string;
  ramp?: Ramp;
  midpoint?: number | null;
  unit?: string;
  visible?: boolean;
}

export interface MapView {
  state?: string;
  zctas?: string[];
  select?: string;
  layer?: string;
  label?: string;
  at: number;
}

export interface MapState {
  state?: string;
  features?: { artifact: string; rows: number; at: number };
  points?: { artifact: string; rows: number; at: number };
  layers: LayerRef[];
  view?: MapView;
}

export interface AgentWeights {
  values: Record<string, number>;
  source: "agent" | "model" | "default";
  rationale?: string;
  at: number;
}

export interface ColumnMeta {
  key: string;
  label: string;
  unit: string;
  group: string;
  sources: string[];
  description?: string;
  count?: boolean;
}

export interface FeatureMeta {
  key: string;
  weight: number;
  transform: string;
}

export interface SourceMeta {
  id: string;
  name: string;
  publisher: string;
  vintage: string;
}

export interface Artifact {
  id: string;
  kind: "features" | "area" | "points" | "chart" | "material" | "drivers" | "plan";
  title: string;
  threadId: string | null;
  meta: {
    state?: string;
    key?: string;
    value?: string;
    unit?: string;
    ramp?: Ramp;
    midpoint?: number | null;
    description?: string;
    columns?: ColumnMeta[] | { key: string; label: string }[];
    features?: FeatureMeta[];
    sources?: SourceMeta[];
    brand?: Record<string, unknown> | null;
    size?: string;
    color?: string;
    suppressed?: Record<string, number>;
    min_adults?: number;
    /** A chart's spec (kind "chart"). */
    spec?: unknown;
    /** What made it (agent tools): the file, the tool call, the trusted script. */
    from?: { path?: string; call?: string; script?: string };
  };
  data: { columns: string[]; data: unknown[][] };
  createdAt: number;
}

export function readMap(state: unknown): MapState | null {
  const value = (state as { map?: unknown } | undefined)?.map as Partial<MapState> | undefined;
  if (!value || typeof value !== "object") return null;
  return { ...value, layers: Array.isArray(value.layers) ? value.layers : [] } as MapState;
}

export function readWeights(state: unknown): AgentWeights | null {
  const value = (state as { weights?: unknown } | undefined)?.weights as AgentWeights | undefined;
  return value && typeof value === "object" && value.values ? value : null;
}

/** One column of an artifact's table as numbers (null where missing or not a number). */
export function numbers(artifact: Artifact, column: string): (number | null)[] {
  const i = artifact.data.columns.indexOf(column);
  if (i < 0) return [];
  return artifact.data.data.map((row) => (typeof row[i] === "number" ? (row[i] as number) : null));
}

export function strings(artifact: Artifact, column: string): string[] {
  const i = artifact.data.columns.indexOf(column);
  if (i < 0) return [];
  return artifact.data.data.map((row) => (row[i] === null || row[i] === undefined ? "" : String(row[i])));
}

export function cell(artifact: Artifact, row: number, column: string): unknown {
  const i = artifact.data.columns.indexOf(column);
  return i < 0 ? undefined : artifact.data.data[row]?.[i];
}

export function hasColumn(artifact: Artifact | null | undefined, column: string): boolean {
  return !!artifact && artifact.data.columns.includes(column);
}
