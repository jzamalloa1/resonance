"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { UseAgentUpdate, useAgent, useAgentContext } from "@/lib/copilotkit/react";
import { useConstraintRules } from "@/lib/memories/client";
import { describe, excluded as excludedBy, untestable } from "@/lib/memories/rules";
import { AGENT_ID, useShell } from "@/lib/shell";
import { type Shapes, useArtifact } from "./data";
import { type Classes, classOf, divergingClasses, percentileClasses, sequentialClasses, type Theme } from "./ramps";
import { score } from "./score";
import {
  type AgentWeights,
  type Artifact,
  hasColumn,
  type LayerRef,
  type MapState,
  type MapView,
  numbers,
  readMap,
  readWeights,
  strings,
} from "./types";

/**
 * The map stage's shared state: what the agent published (the `map` and
 * `weights` state keys, artifacts fetched by id) and what the user is doing
 * with it (the shown layer, the selected area, their own weights). The map
 * canvas, the Layers and Area panels and the agent's app context all read it.
 *
 * Weights: the agent's proposal (or the features' defaults) until the user
 * moves a slider; a new proposal from the agent wins again and the sliders
 * animate to it. Scores are recomputed in the browser (score.ts) on every
 * change.
 */

export interface ShownLayer {
  layer: LayerRef;
  artifact: Artifact | null;
  /** Class index per ZCTA (-1: no value). */
  bins: Map<string, number>;
  /** Value per ZCTA (the percentile for the score). */
  values: Map<string, number | null>;
  classes: Classes;
}

export type WeightSource = "default" | "agent" | "model" | "user";

/** The map panel's tabs: what's colored, one area, the focus plan. */
export type MapTab = "layers" | "area" | "focus";

/** ZIP areas picked out by a chart (a brush, a quadrant): the map dims the rest. */
export interface Crossfilter {
  keys: ReadonlySet<string>;
  /** Where the selection came from, e.g. the chart's title. */
  label: string;
  at: number;
}

export interface MapStage {
  theme: Theme;
  map: MapState | null;
  /** Newest agent view: the canvas fits it once per `at`. */
  view: MapView | null;
  features: Artifact | null;
  points: Artifact | null;
  loading: boolean;
  error: string | null;
  layers: LayerRef[];
  areaLayers: LayerRef[];
  shown: ShownLayer | null;
  setShown: (id: string) => void;
  pointsOn: boolean;
  setPointsOn: (on: boolean) => void;
  selected: string | null;
  select: (zcta: string | null) => void;
  /** Row of each ZCTA in the features table. */
  rowOf: Map<string, number>;
  /** Opportunity percentile per ZCTA under the current weights (areas the constraints leave in). */
  opportunity: Map<string, number>;
  /** Areas the user's hard constraints rule out, and why. */
  excluded: Map<string, string[]>;
  /** The area rules in force (descriptions), and those the matrix can't test. */
  constraints: { applied: string[]; untestable: string[] };
  weights: Record<string, number>;
  weightSource: WeightSource;
  agentWeights: AgentWeights | null;
  defaults: Record<string, number>;
  setWeight: (key: string, value: number) => void;
  resetWeights: (to: "agent" | "default") => void;
  tab: MapTab;
  setTab: (tab: MapTab) => void;
  panelOpen: boolean;
  setPanelOpen: (open: boolean) => void;
  /** Drive-time areas around the selected area's center, when shown. */
  drive: { zcta: string; shapes: Shapes } | null;
  setDrive: (drive: { zcta: string; shapes: Shapes } | null) => void;
  crossfilter: Crossfilter | null;
  /** Select ZIP areas from a chart (null clears). */
  setCrossfilter: (keys: string[] | null, label?: string) => void;
  /** Fit the camera to these ZIP areas (a local view; the agent's views still win when newer). */
  flyTo: (zctas: string[], label?: string) => void;
  /** The need × resonance quadrant over the map. */
  lensOpen: boolean;
  setLensOpen: (open: boolean) => void;
}

const MapStageContext = createContext<MapStage | null>(null);

export function useMapStage(): MapStage {
  const ctx = useContext(MapStageContext);
  if (!ctx) throw new Error("useMapStage must be used inside MapStageProvider");
  return ctx;
}

/** The map stage when there is one (charts also render outside Explore). */
export function useOptionalMapStage(): MapStage | null {
  return useContext(MapStageContext);
}

function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => {
    const read = () => setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
    read();
    window.addEventListener("rs-theme", read);
    return () => window.removeEventListener("rs-theme", read);
  }, []);
  return theme;
}

function round(weights: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(weights).map(([k, v]) => [k, Math.round(v * 100) / 100]));
}

export function MapStageProvider({ children }: { children: ReactNode }) {
  const shell = useShell();
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [UseAgentUpdate.OnStateChanged] });
  const state = agent?.state;
  const map = useMemo(() => readMap(state), [state]);
  const agentWeights = useMemo(() => readWeights(state), [state]);
  const theme = useTheme();

  const featuresRes = useArtifact(map?.features?.artifact);
  const pointsRes = useArtifact(map?.points?.artifact);
  const features = featuresRes.data;
  const points = pointsRes.data;

  const [shownId, setShownId] = useState<string | null>(null);
  const [pointsOn, setPointsOn] = useState(true);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<MapTab>("layers");
  const [panelOpen, setPanelOpen] = useState(true);
  const [drive, setDrive] = useState<{ zcta: string; shapes: Shapes } | null>(null);
  const [crossfilter, setCrossfilterState] = useState<Crossfilter | null>(null);
  const [localView, setLocalView] = useState<MapView | null>(null);
  const [lensOpen, setLensOpen] = useState(false);
  const setCrossfilter = useCallback((keys: string[] | null, label = "Chart selection") => {
    setCrossfilterState(keys?.length ? { keys: new Set(keys), label, at: Date.now() } : null);
  }, []);
  const flyTo = useCallback((zctas: string[], label?: string) => {
    if (zctas.length) setLocalView({ zctas: zctas.slice(0, 400), label, at: Date.now() });
  }, []);

  // Phones start with the panel folded: the map comes first there.
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setPanelOpen(false);
  }, []);

  // The agent's newest view: switch layer, open an area. The canvas moves the camera.
  const seenView = useRef(0);
  useEffect(() => {
    const view = map?.view;
    if (!view || view.at <= seenView.current) return;
    seenView.current = view.at;
    if (view.layer) setShownId(view.layer);
    if (view.select) {
      setSelected(view.select);
      setTab("area");
    }
  }, [map?.view]);

  const layers = map?.layers ?? [];
  const areaLayers = useMemo(() => layers.filter((l) => l.kind !== "points"), [layers]);
  const shownRef =
    areaLayers.find((l) => l.id === shownId) ??
    areaLayers.find((l) => l.visible) ??
    areaLayers.find((l) => l.id === "opportunity") ??
    areaLayers[0] ??
    null;

  // ------------------------------------------------------------ weights
  const defaults = useMemo(
    () => Object.fromEntries((features?.meta.features ?? []).map((f) => [f.key, f.weight])),
    [features],
  );
  const base = useMemo(() => {
    if (!agentWeights) return defaults;
    return Object.fromEntries(Object.keys(defaults).map((k) => [k, agentWeights.values[k] ?? defaults[k]]));
  }, [agentWeights, defaults]);
  const [userWeights, setUserWeights] = useState<Record<string, number> | null>(null);
  const [display, setDisplay] = useState<Record<string, number>>({});
  const displayRef = useRef(display);
  displayRef.current = display;
  const frame = useRef<number | null>(null);

  const animateTo = useCallback((target: Record<string, number>) => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    const from = { ...displayRef.current };
    if (!Object.keys(from).length) {
      setDisplay(target);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 700);
      const ease = 1 - (1 - k) ** 3;
      setDisplay(
        Object.fromEntries(
          Object.keys(target).map((key) => [key, (from[key] ?? 0) + (target[key] - (from[key] ?? 0)) * ease]),
        ),
      );
      frame.current = k < 1 ? requestAnimationFrame(step) : null;
    };
    frame.current = requestAnimationFrame(step);
  }, []);

  // A new proposal from the agent (or the first features) supersedes the user's moves.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the proposal's time
  useEffect(() => {
    if (!Object.keys(base).length) return;
    setUserWeights(null);
    animateTo(base);
  }, [agentWeights?.at, defaults, animateTo]);

  const setWeight = useCallback((key: string, value: number) => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    const next = { ...displayRef.current, [key]: value };
    setUserWeights(next);
    setDisplay(next);
  }, []);
  const resetWeights = useCallback(
    (to: "agent" | "default") => {
      setUserWeights(null);
      animateTo(to === "agent" ? base : defaults);
    },
    [animateTo, base, defaults],
  );

  // ------------------------------------------------------------ scores
  const zctas = useMemo(() => (features ? strings(features, "zcta") : []), [features]);
  const rowOf = useMemo(() => new Map(zctas.map((z, i) => [z, i])), [zctas]);
  const scoring = useMemo(() => {
    if (!features) return null;
    const meta = features.meta.features ?? [];
    return {
      columns: Object.fromEntries(meta.map((f) => [f.key, numbers(features, f.key)])),
      transforms: Object.fromEntries(meta.map((f) => [f.key, f.transform])),
    };
  }, [features]);
  // Hard constraints (memories): areas that fail one get no score and leave
  // every ranking; the Python side does the same (tools/map.py `constrained`).
  const rules = useConstraintRules();
  const areaRules = useMemo(() => rules.filter((r) => r.type !== "label"), [rules]);
  const { excluded, constraints } = useMemo(() => {
    const columns = (name: string) => (features && hasColumn(features, name) ? numbers(features, name) : null);
    return {
      excluded: features ? excludedBy(zctas, columns, areaRules) : new Map<string, string[]>(),
      constraints: { applied: areaRules.map(describe), untestable: features ? untestable(columns, areaRules) : [] },
    };
  }, [features, zctas, areaRules]);
  const opportunity = useMemo(() => {
    const out = new Map<string, number>();
    if (!scoring || !Object.keys(display).length) return out;
    const weights = Object.fromEntries(Object.entries(display).filter(([k]) => k in scoring.columns));
    const keep = zctas.map((z, i) => (excluded.has(z) ? -1 : i)).filter((i) => i >= 0);
    const columns = excluded.size
      ? Object.fromEntries(Object.entries(scoring.columns).map(([k, v]) => [k, keep.map((i) => v[i])]))
      : scoring.columns;
    const { percentile } = score(columns, weights, scoring.transforms);
    keep.forEach((row, i) => {
      out.set(zctas[row], percentile[i]);
    });
    return out;
  }, [scoring, display, zctas, excluded]);

  // ------------------------------------------------------------ the shown layer
  const ownArtifact = useArtifact(
    shownRef && shownRef.kind === "area" && shownRef.artifact !== features?.id ? shownRef.artifact : null,
  ).data;
  const shown = useMemo<ShownLayer | null>(() => {
    if (!shownRef) return null;
    if (shownRef.kind === "score") {
      const classes = percentileClasses(theme);
      const bins = new Map<string, number>();
      for (const [z, p] of opportunity) bins.set(z, classOf(p, classes.breaks));
      return { layer: shownRef, artifact: features, bins, values: new Map(opportunity), classes };
    }
    const artifact = shownRef.artifact === features?.id ? features : ownArtifact;
    if (!artifact || !shownRef.column)
      return { layer: shownRef, artifact: null, bins: new Map(), values: new Map(), classes: percentileClasses(theme) };
    const keys = strings(artifact, artifact.meta.key ?? "zcta");
    const vals = numbers(artifact, shownRef.column);
    const unit = shownRef.unit ?? "";
    const classes =
      shownRef.ramp === "diverging"
        ? divergingClasses(vals, shownRef.midpoint ?? 0, theme, unit)
        : sequentialClasses(vals, theme, unit);
    const bins = new Map<string, number>();
    const values = new Map<string, number | null>();
    keys.forEach((z, i) => {
      values.set(z, vals[i]);
      bins.set(z, classOf(vals[i], classes.breaks));
    });
    return { layer: shownRef, artifact, bins, values, classes };
  }, [shownRef, opportunity, features, ownArtifact, theme]);

  // ------------------------------------------------------------ app context for the agent
  const weightSource: WeightSource = userWeights
    ? "user"
    : agentWeights
      ? (agentWeights.source as WeightSource)
      : "default";
  const selectedRow = selected ? rowOf.get(selected) : undefined;
  const context = useMemo(() => {
    const value: Record<string, string | number | boolean | Record<string, string | number | null> | null> = {};
    // Keys are snake_case: they are read by the agent (middleware/app_context.py).
    if (!map?.features) value.map = "nothing mapped yet: no state's ZIP areas are on the map, so none can be selected";
    if (map?.state) value.state = map.state;
    if (shownRef) value.layer = shownRef.title;
    if (selected) {
      value.selected_area = {
        zcta: selected,
        county:
          selectedRow !== undefined && features
            ? String(features.data.data[selectedRow][features.data.columns.indexOf("county_name")] ?? "")
            : null,
        opportunity_pct: opportunity.has(selected) ? Math.round(opportunity.get(selected) ?? 0) : null,
      };
    }
    if (userWeights) value.weights_set_by_user = round(userWeights);
    if (crossfilter) {
      const keys = [...crossfilter.keys];
      value.chart_selection = { from: crossfilter.label, count: keys.length, zctas: keys.slice(0, 30).join(" ") };
    }
    if (excluded.size) value.excluded_by_constraints = excluded.size;
    if (selected && excluded.has(selected)) value.selected_area_excluded_by = (excluded.get(selected) ?? []).join("; ");
    if (shell.mask) value.mask = true;
    return value;
  }, [
    map?.features,
    map?.state,
    shownRef,
    selected,
    selectedRow,
    features,
    opportunity,
    userWeights,
    crossfilter,
    excluded,
    shell.mask,
  ]);
  useAgentContext({ description: "resonance.map", value: context });

  const agentView = map?.view ?? null;
  const value: MapStage = {
    theme,
    map,
    view: localView && (!agentView || localView.at > agentView.at) ? localView : agentView,
    features,
    points,
    loading: featuresRes.loading || pointsRes.loading,
    error: featuresRes.error ?? pointsRes.error,
    layers,
    areaLayers,
    shown,
    setShown: setShownId,
    pointsOn,
    setPointsOn,
    selected,
    select: (zcta) => {
      setSelected(zcta);
      if (zcta) {
        setTab("area");
        setPanelOpen(true);
      }
    },
    rowOf,
    opportunity,
    excluded,
    constraints,
    weights: display,
    weightSource,
    agentWeights,
    defaults,
    setWeight,
    resetWeights,
    tab,
    setTab,
    panelOpen,
    setPanelOpen,
    drive,
    setDrive,
    crossfilter,
    setCrossfilter,
    flyTo,
    lensOpen,
    setLensOpen: (open) => {
      setLensOpen(open);
      if (!open) setCrossfilterState(null);
    },
  };
  return <MapStageContext.Provider value={value}>{children}</MapStageContext.Provider>;
}
