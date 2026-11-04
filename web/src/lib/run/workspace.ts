/**
 * The conversation's sandbox files, as the Workspace tab shows them.
 *
 * Two sources, merged with the agent's own reducer (agent/middleware/
 * workspace.py, `merge_workspace`): the `workspace` state key, and
 * `resonance.workspace` events, which arrive while a subagent is still
 * working (its state only reaches the lead when its task returns).
 */

export interface FileMaker {
  agent?: string;
  tool?: string;
  call?: string;
  exact?: boolean;
}

export interface WorkspaceEntry {
  size: number;
  mtime: number;
  by?: FileMaker | null;
  removed?: boolean;
}

export interface Workspace {
  sandbox: string | null;
  files: Record<string, WorkspaceEntry>;
}

export const EMPTY_WORKSPACE: Workspace = { sandbox: null, files: {} };
export const WORKSPACE_ROOT = "/workspace";

function rank(e: WorkspaceEntry): [number, number] {
  const strength = e.by?.exact ? 2 : e.by ? 1 : 0;
  return [e.mtime ?? 0, strength];
}

function atLeast(a: [number, number], b: [number, number]): boolean {
  return a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]);
}

/** Newest file wins; for the same version, the stronger claim wins. */
export function mergeWorkspace(left: Partial<Workspace> | undefined, right: Partial<Workspace> | undefined): Workspace {
  const files: Record<string, WorkspaceEntry> = { ...(left?.files ?? {}) };
  for (const [path, entry] of Object.entries(right?.files ?? {})) {
    const old = files[path];
    if (entry.removed) {
      if (!old || (entry.mtime ?? 0) >= (old.mtime ?? 0)) delete files[path];
      continue;
    }
    if (!old || atLeast(rank(entry), rank(old))) files[path] = entry;
  }
  return { sandbox: right?.sandbox ?? left?.sandbox ?? null, files };
}

export function readWorkspace(state: unknown): Workspace {
  const w = (state as { workspace?: Partial<Workspace> } | undefined)?.workspace;
  return w ? mergeWorkspace(undefined, w) : EMPTY_WORKSPACE;
}

export interface FileRow {
  path: string;
  name: string;
  folder: string;
  entry: WorkspaceEntry;
}

/** Files grouped by folder (relative to /workspace), folders in a fixed, useful order. */
export function groupFiles(workspace: Workspace): { folder: string; files: FileRow[] }[] {
  const order = ["attachments", "data/brand", "data/public", "out", "scripts"];
  const groups = new Map<string, FileRow[]>();
  for (const [path, entry] of Object.entries(workspace.files)) {
    const rel = path.startsWith(`${WORKSPACE_ROOT}/`) ? path.slice(WORKSPACE_ROOT.length + 1) : path;
    const cut = rel.lastIndexOf("/");
    const folder = cut === -1 ? "" : rel.slice(0, cut);
    const row = { path, name: rel.slice(cut + 1), folder, entry };
    groups.set(folder, [...(groups.get(folder) ?? []), row]);
  }
  const position = (f: string) => {
    const i = order.findIndex((o) => f === o || f.startsWith(`${o}/`));
    return i === -1 ? order.length : i;
  };
  return [...groups.entries()]
    .sort(([a], [b]) => position(a) - position(b) || a.localeCompare(b))
    .map(([folder, files]) => ({ folder, files: files.sort((x, y) => x.name.localeCompare(y.name)) }));
}

export type FileKind = "table" | "json" | "text" | "image" | "pdf" | "video" | "binary";

export function fileKind(path: string): FileKind {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (["csv", "tsv", "parquet", "xlsx"].includes(ext)) return "table";
  if (["json", "geojson"].includes(ext)) return "json";
  if (["py", "sql", "sh", "r", "md", "txt", "log", "yaml", "yml", "toml", "html"].includes(ext)) return "text";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (["mp4", "webm"].includes(ext)) return "video";
  return "binary";
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}
