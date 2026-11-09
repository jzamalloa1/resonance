"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { UseAgentUpdate, useAgent, useAgentContext } from "@/lib/copilotkit/react";
import { AGENT_ID, useShell } from "@/lib/shell";
import { type Edit, getDashboardById, getThreadDashboard, pinChart, restoreVersion, saveEdit } from "./client";
import { type Dashboard, place, readDashboardRef, type Tile } from "./types";

export type { Edit } from "./client";

/**
 * Explore's dashboard: the conversation's dashboard as saved (the agent's
 * versions and the user's), the tiles the agent is writing right now (its
 * update_dashboard call, while the arguments stream), which view is on stage
 * (map, dashboard or report), and the user's edits. The agent sees the layout
 * as app context.
 */

/** Tile widths and heights the agent's tool uses (agent/tools/dashboard.py). */
const WIDTHS = { s: 3, m: 6, l: 8, xl: 12 } as const;
const HEIGHTS = { chart: 5, stat: 3, text: 3, map: 5 } as const;
const DEFAULT_SIZE = { chart: "m", stat: "s", text: "m", map: "m" } as const;

/** A tile the agent hasn't saved yet: what its streaming arguments say so far. */
export interface DraftTile {
  key: string;
  kind: Tile["kind"];
  title: string;
  layout: Tile["layout"];
  stat?: Tile["stat"];
  text?: string;
}

/** What's on Explore's stage: the map, the dashboard or the report. */
export type StageView = "map" | "dashboard" | "report";

export interface DashboardStage {
  dashboard: Dashboard | null;
  draft: DraftTile[];
  view: StageView;
  /** The user picks a view (the agent no longer switches it this run). */
  setView: (view: StageView) => void;
  /** The agent's work brings a view forward, unless the user picked one this run. */
  bring: (view: StageView) => void;
  /** Applies an edit and saves it as the user's version (re-applied on a newer version if the agent saved meanwhile). */
  edit: (fn: Edit, note: string) => Promise<void>;
  rename: (title: string) => Promise<void>;
  pin: (chartId: string) => Promise<void>;
  restore: (version: number) => Promise<void>;
  /** The streaming arguments of an update_dashboard call (null once it is done). */
  setDraft: (callId: string, args: unknown) => void;
}

const DashboardContext = createContext<DashboardStage | null>(null);

export function useDashboardStage(): DashboardStage | null {
  return useContext(DashboardContext);
}

/** Draft tiles from partial update_dashboard arguments, placed after the saved ones. */
function draftTiles(callId: string, args: unknown, saved: Tile[]): DraftTile[] {
  const update = (args as { update?: { tiles?: unknown[]; remove?: unknown[] } } | null)?.update;
  const list = Array.isArray(update?.tiles) ? update.tiles : [];
  const placed: Pick<Tile, "layout">[] = [...saved];
  const out: DraftTile[] = [];
  list.forEach((raw, i) => {
    const t = raw as {
      id?: string;
      kind?: Tile["kind"];
      title?: string;
      size?: keyof typeof WIDTHS;
      stat?: Tile["stat"];
      text?: string;
    };
    if (!t?.kind || !(t.kind in HEIGHTS) || !t.title) return;
    if (t.id && saved.some((s) => s.id === t.id)) return;
    const layout = place(placed, WIDTHS[t.size ?? DEFAULT_SIZE[t.kind]], HEIGHTS[t.kind]);
    placed.push({ layout });
    out.push({ key: `${callId}:${i}`, kind: t.kind, title: t.title, layout, stat: t.stat, text: t.text });
  });
  return out;
}

export function DashboardStageProvider({ children }: { children: ReactNode }) {
  const shell = useShell();
  const threadId = shell.threadId;
  const { agent } = useAgent({
    agentId: AGENT_ID,
    updates: [UseAgentUpdate.OnStateChanged, UseAgentUpdate.OnRunStatusChanged],
  });
  const pointer = readDashboardRef(agent?.state);
  const running = agent?.isRunning ?? false;
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const current = useRef<Dashboard | null>(null);
  current.current = dashboard;
  const [view, setViewState] = useState<StageView>("map");
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  /** The user picked a view during this run: the agent no longer switches it. */
  const chosen = useRef(false);

  const adopt = useCallback((next: Dashboard | null) => {
    if (!next) return;
    if (current.current && current.current.id === next.id && current.current.version > next.version) return;
    setDashboard(next);
  }, []);

  // The conversation's dashboard, once per thread.
  useEffect(() => {
    let live = true;
    getThreadDashboard(threadId)
      .then((d) => live && d && adopt(d))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [threadId, adopt]);

  // The agent saved a newer version: fetch it.
  useEffect(() => {
    if (!pointer || (current.current?.id === pointer.id && current.current.version >= pointer.version)) return;
    getDashboardById(pointer.id)
      .then(adopt)
      .catch(() => {});
  }, [pointer, adopt]);

  // A new run: the agent may bring the dashboard forward again.
  useEffect(() => {
    if (running) chosen.current = false;
  }, [running]);

  const setView = useCallback((v: StageView) => {
    chosen.current = true;
    setViewState(v);
  }, []);
  const bring = useCallback((v: StageView) => {
    if (!chosen.current) setViewState(v);
  }, []);

  const setDraft = useCallback((callId: string, args: unknown) => {
    setDrafts((d) => {
      if (args === null) {
        if (!(callId in d)) return d;
        const { [callId]: _, ...rest } = d;
        return rest;
      }
      return { ...d, [callId]: args };
    });
    // The agent started building: bring the canvas forward unless the user chose a view this run.
    if (args !== null && !chosen.current) setViewState("dashboard");
  }, []);

  const draft = useMemo(() => {
    const saved = dashboard?.tiles ?? [];
    return Object.entries(drafts).flatMap(([id, args]) => draftTiles(id, args, saved));
  }, [drafts, dashboard]);

  const save = useCallback(
    async (fn: Edit, note: string, title?: string) => {
      const base = current.current;
      if (!base) return;
      setDashboard({ ...base, tiles: fn(base.tiles), title: title ?? base.title });
      try {
        adopt(await saveEdit(base, fn, note, title));
      } catch (e) {
        setDashboard(base);
        toast.error(`Couldn’t save the dashboard: ${(e as Error).message}`);
      }
    },
    [adopt],
  );

  const pin = useCallback(
    async (chartId: string) => {
      try {
        adopt(await pinChart(threadId, chartId));
        toast.success("Pinned to the dashboard", { action: { label: "Open", onClick: () => setView("dashboard") } });
      } catch (e) {
        toast.error(`Couldn’t pin the chart: ${(e as Error).message}`);
      }
    },
    [threadId, adopt, setView],
  );

  const restore = useCallback(
    async (version: number) => {
      const d = current.current;
      if (!d) return;
      try {
        const restored = await restoreVersion(d.id, version);
        adopt(restored);
        toast.success(`Restored version ${version} as version ${restored.version}`);
      } catch (e) {
        toast.error(`Couldn’t restore: ${(e as Error).message}`);
      }
    },
    [adopt],
  );

  // What the agent sees: the layout as the user has it, and whether they changed it.
  const context = useMemo(() => {
    const value: Record<string, string | number | Record<string, string>[]> = {};
    if (!dashboard) return value;
    value.title = dashboard.title;
    value.version = dashboard.version;
    value.last_edited_by = dashboard.editedBy;
    value.showing = view;
    value.tiles = dashboard.tiles.map((t) => {
      const tile: Record<string, string> = {
        id: t.id,
        kind: t.kind,
        title: t.title,
        at: `${t.layout.x},${t.layout.y} ${t.layout.w}x${t.layout.h}`,
      };
      if (t.by === "user") tile.added_by = "user";
      return tile;
    });
    return value;
  }, [dashboard, view]);
  useAgentContext({ description: "resonance.dashboard", value: context });

  const value: DashboardStage = {
    dashboard,
    draft,
    view,
    setView,
    bring,
    edit: (fn, note) => save(fn, note),
    rename: (title) => save((t) => t, `Renamed to “${title}”`, title),
    pin,
    restore,
    setDraft,
  };
  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}
