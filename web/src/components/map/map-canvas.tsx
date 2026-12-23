"use client";

import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent, StyleSpecification } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { toast } from "@/components/ui/toaster";
import { boundsById, COUNTIES_URL, type Shapes, union, useResource, zctaUrl } from "@/lib/geo/data";
import {
  classOf,
  formatValue,
  POINT_PLAIN,
  POINT_STROKE,
  POINT_UNKNOWN,
  POINTS,
  SEQUENTIAL,
  SHARE_BREAKS,
  sequentialClasses,
  type Theme,
} from "@/lib/geo/ramps";
import { useMapStage } from "@/lib/geo/stage";
import { cell, numbers, strings } from "@/lib/geo/types";
import { maskName } from "@/lib/mask";
import { useFocusStage } from "@/lib/plan/stage";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * The map stage: OpenFreeMap vector tiles recolored to Midnight Aurora, and
 * on top, the agent's layers.
 *
 * - The US county backdrop (diabetes prevalence, CDC PLACES), faint, outside
 *   the state being analyzed.
 * - The state's ZIP areas, colored by the shown layer's class through feature
 *   state (one `setFeatureState` per area, so a weight slider re-colors the
 *   map without rebuilding anything), with a glow on the top class.
 * - Prescribers as dots sized by class claims, colored by brand share.
 * - Drive-time rings around the selected area.
 *
 * MapLibre's own layers, not deck.gl: a few thousand polygons and fifteen
 * thousand points are well within it, and feature state makes re-scoring a
 * per-area update.
 */

const STYLES = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/positron",
} as const;

const PALETTE: Record<Theme, Record<string, string>> = {
  dark: {
    background: "#07080d",
    water: "#0a1222",
    land: "#0b0d15",
    built: "#0d0f18",
    state: "rgba(139, 92, 246, 0.32)",
    country: "rgba(139, 92, 246, 0.5)",
    road: "rgba(130, 140, 180, 0.16)",
    label: "#737a91",
    halo: "#07080d",
    outline: "rgba(7, 8, 13, 0.55)",
    hover: "#e8eaf2",
    selected: "#f5f3ff",
    ring: "rgba(232, 234, 242, 0.7)",
    focus: "#22d3ee",
    proposed: "#a78bfa",
  },
  light: {
    background: "#eef0f6",
    water: "#d6dfef",
    land: "#e8ebf2",
    built: "#e3e6ee",
    state: "rgba(109, 63, 224, 0.28)",
    country: "rgba(109, 63, 224, 0.45)",
    road: "rgba(60, 70, 110, 0.14)",
    label: "#6e748a",
    halo: "#f4f5fa",
    outline: "rgba(255, 255, 255, 0.7)",
    hover: "#0b0d15",
    selected: "#2e1065",
    ring: "rgba(11, 13, 21, 0.6)",
    focus: "#0e7490",
    proposed: "#6d3fe0",
  },
};

/** Recolors a fetched style by layer id and type, before MapLibre sees it. */
export function recolor(style: StyleSpecification, theme: Theme): StyleSpecification {
  const c = PALETTE[theme];
  const layers = style.layers.map((layer) => {
    const l = { ...layer, paint: { ...(layer as { paint?: Record<string, unknown> }).paint } } as typeof layer & {
      paint: Record<string, unknown>;
    };
    const id = l.id;
    if (l.type === "background") l.paint["background-color"] = c.background;
    else if (l.type === "fill" && /water|ocean/.test(id)) l.paint["fill-color"] = c.water;
    else if (l.type === "line" && /waterway/.test(id)) l.paint["line-color"] = c.water;
    else if (l.type === "fill" && /landcover|landuse|park|wood|grass/.test(id)) l.paint["fill-color"] = c.land;
    else if (l.type === "fill" && /building|aeroway/.test(id)) l.paint["fill-color"] = c.built;
    else if (l.type === "line" && /boundary_state|admin_sub|boundary.*(3|4)/.test(id)) l.paint["line-color"] = c.state;
    else if (l.type === "line" && /boundary|admin/.test(id)) l.paint["line-color"] = c.country;
    else if (l.type === "line" && /highway|road|tunnel|bridge|railway/.test(id)) l.paint["line-color"] = c.road;
    else if (l.type === "symbol") {
      l.paint["text-color"] = c.label;
      l.paint["text-halo-color"] = c.halo;
    }
    return l;
  });
  return { ...style, layers } as StyleSpecification;
}

export async function loadStyle(theme: Theme): Promise<StyleSpecification> {
  const res = await fetch(STYLES[theme]);
  return recolor((await res.json()) as StyleSpecification, theme);
}

const EMPTY: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
type FitOptions = Parameters<MapLibreMap["fitBounds"]>[1];
type Box = [number, number, number, number];

/** Fits a box with the current padding, measuring the container first (it may have settled since). */
function fit(m: MapLibreMap, box: Box, options: FitOptions, padding: Padding) {
  m.resize();
  m.setPadding(padding);
  m.fitBounds(box, options);
  return { box, options, at: Date.now() };
}
const TRANSPARENT = "rgba(0,0,0,0)";

export function binColor(colors: string[]): unknown {
  return ["match", ["coalesce", ["feature-state", "bin"], -1], ...colors.flatMap((c, i) => [i, c]), TRANSPARENT];
}

/** The texture for areas a constraint rules out: thin 45° lines, the dataviz method's texture fill. */
const HATCH: Record<Theme, [number, number, number, number]> = {
  dark: [200, 204, 222, 120],
  light: [60, 64, 84, 110],
};

function hatch(theme: Theme) {
  const size = 8;
  const data = new Uint8Array(size * size * 4);
  const [r, g, b, a] = HATCH[theme];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = (x + y) % size;
      const alpha = d === 0 ? a : d === 1 || d === size - 1 ? a / 3 : 0;
      data.set([r, g, b, alpha], (y * size + x) * 4);
    }
  }
  return { width: size, height: size, data };
}

function source(map: MapLibreMap, id: string): GeoJSONSource | undefined {
  return map.getSource(id) as GeoJSONSource | undefined;
}

/** Adds our sources and layers to a freshly loaded style, below its labels. */
function install(map: MapLibreMap, theme: Theme) {
  const c = PALETTE[theme];
  const labels = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  const add = (layer: Parameters<MapLibreMap["addLayer"]>[0]) => {
    if (!map.getLayer(layer.id)) map.addLayer(layer, labels);
  };
  for (const id of ["counties", "zcta", "glow", "iso", "prescribers"]) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: "geojson", data: EMPTY, ...(id === "zcta" ? { promoteId: "zcta" } : {}) });
    }
  }
  add({
    id: "county-fill",
    type: "fill",
    source: "counties",
    paint: { "fill-color": TRANSPARENT, "fill-opacity": theme === "dark" ? 0.42 : 0.5 },
  });
  add({
    id: "county-line",
    type: "line",
    source: "counties",
    paint: { "line-color": c.outline, "line-width": 0.3, "line-opacity": 0.6 },
  });
  add({
    id: "zcta-fill",
    type: "fill",
    source: "zcta",
    paint: {
      "fill-color": TRANSPARENT,
      // Hovered areas brighten; areas outside a chart's selection (xf 0) fade back.
      "fill-opacity": [
        "case",
        ["boolean", ["feature-state", "hover"], false],
        0.9,
        ["==", ["feature-state", "xf"], 0],
        theme === "dark" ? 0.1 : 0.14,
        theme === "dark" ? 0.6 : 0.66,
      ],
    },
  });
  // Areas a hard constraint rules out (feature-state x = 1): hatched over any layer.
  if (map.hasImage("rs-hatch")) map.removeImage("rs-hatch");
  map.addImage("rs-hatch", hatch(theme), { pixelRatio: 2 });
  add({
    id: "zcta-excluded",
    type: "fill",
    source: "zcta",
    paint: {
      "fill-pattern": "rs-hatch",
      "fill-opacity": ["case", ["==", ["feature-state", "x"], 1], 1, 0],
    },
  });
  add({
    id: "zcta-line",
    type: "line",
    source: "zcta",
    paint: {
      "line-color": c.outline,
      "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.15, 10, 0.8],
    },
  });
  add({
    id: "glow",
    type: "circle",
    source: "glow",
    paint: {
      "circle-color": SEQUENTIAL[theme][6],
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 9, 9, 26, 12, 60],
      "circle-blur": 1,
      "circle-opacity": theme === "dark" ? 0.32 : 0.18,
    },
  });
  add({
    id: "zcta-hover",
    type: "line",
    source: "zcta",
    paint: {
      "line-color": c.hover,
      "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 1.6, 0],
    },
  });
  add({
    id: "zcta-xf",
    type: "line",
    source: "zcta",
    paint: {
      "line-color": c.hover,
      "line-width": ["case", ["==", ["feature-state", "xf"], 1], 1, 0],
      "line-opacity": 0.85,
    },
  });
  // Focus areas: proposed (dashed, while the user reviews them) and approved (solid).
  add({
    id: "zcta-proposed",
    type: "line",
    source: "zcta",
    filter: ["in", ["get", "zcta"], ["literal", []]],
    paint: { "line-color": c.proposed, "line-width": 2, "line-dasharray": [1.5, 1] },
  });
  add({
    id: "zcta-focus",
    type: "line",
    source: "zcta",
    filter: ["in", ["get", "zcta"], ["literal", []]],
    paint: { "line-color": c.focus, "line-width": 2.2 },
  });
  add({
    id: "zcta-selected",
    type: "line",
    source: "zcta",
    filter: ["==", ["get", "zcta"], ""],
    paint: { "line-color": c.selected, "line-width": 2.6 },
  });
  add({
    id: "iso-fill",
    type: "fill",
    source: "iso",
    paint: { "fill-color": c.ring, "fill-opacity": 0.05 },
  });
  add({
    id: "iso-line",
    type: "line",
    source: "iso",
    paint: {
      "line-color": c.ring,
      "line-width": ["match", ["get", "minutes"], 15, 1.6, 30, 1.3, 45, 1, 0.8],
      "line-dasharray": [2, 2],
    },
  });
  add({
    id: "prescribers",
    type: "circle",
    source: "prescribers",
    paint: {
      "circle-color": POINT_PLAIN[theme],
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        5,
        ["max", 1, ["*", 0.09, ["get", "r"]]],
        9,
        ["max", 2, ["*", 0.25, ["get", "r"]]],
        13,
        ["max", 3, ["*", 0.6, ["get", "r"]]],
      ],
      "circle-stroke-color": POINT_STROKE[theme],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 5, 0, 9, 0.6],
      "circle-opacity": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 0.9],
      "circle-stroke-opacity": 0.8,
    },
  });
}

interface Tip {
  x: number;
  y: number;
  title: string;
  lines: string[];
}

export interface Padding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export function MapCanvas({ padding, className }: { padding: Padding; className?: string }) {
  const stage = useMapStage();
  const shell = useShell();
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  /** Bumped on every style load: sources come back empty and must be refilled. */
  const [revision, setRevision] = useState(0);
  const [tip, setTip] = useState<Tip | null>(null);
  /** The camera fit last made (its key), and the last fit itself (re-fit when the panels move). */
  const fitted = useRef<string | null>(null);
  const lastFit = useRef<{ box: Box; options: FitOptions; at: number } | null>(null);
  const paddingRef = useRef(padding);
  paddingRef.current = padding;
  const theme = stage.theme;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const counties = useResource<Shapes>(COUNTIES_URL).data;
  const shapes = useResource<Shapes>(zctaUrl(stage.map?.state)).data;
  const zctaBounds = useMemo(() => (shapes ? boundsById(shapes) : null), [shapes]);
  const countyBounds = useMemo(() => (counties ? boundsById(counties) : null), [counties]);

  // ------------------------------------------------------------ the map
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const maplibre = (await import("maplibre-gl")).default;
      const style = await loadStyle(themeRef.current);
      if (cancelled || !container.current) return;
      const narrow = container.current.clientWidth < 700;
      const m = new maplibre.Map({
        container: container.current,
        style,
        center: [-97.5, 38.6],
        zoom: narrow ? 2.4 : 3.8,
        minZoom: 2,
        maxZoom: 14,
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
      });
      m.touchZoomRotate.disableRotation();
      m.addControl(new maplibre.AttributionControl({ compact: true }), "bottom-left");
      m.setPadding(paddingRef.current);
      m.on("style.load", () => {
        install(m, themeRef.current);
        setRevision((r) => r + 1);
      });
      m.on("load", () => {
        setReady(true);
        // Compact attribution starts expanded on wide screens; start it folded.
        container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      });
      mapRef.current = m;
      // Dev builds expose the map for scripted checks (web/scripts, screenshots).
      if (process.env.NODE_ENV !== "production") (window as unknown as { __rsMap?: MapLibreMap }).__rsMap = m;
    })();
    // Leaving Explore keeps the page (Next keeps the last routes in a hidden
    // <Activity>): the map goes but state stays, so forget everything tied to
    // this map, or the next one would be painted before its style loads.
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      fitted.current = null;
      lastFit.current = null;
      setReady(false);
      setRevision(0);
      setTip(null);
    };
  }, []);

  // A theme switch reloads the style (our layers are re-added on style.load).
  const loadedTheme = useRef(theme);
  useEffect(() => {
    if (loadedTheme.current === theme) return;
    loadedTheme.current = theme;
    void loadStyle(theme).then((s) => mapRef.current?.setStyle(s));
  }, [theme]);

  // The panels' room changed: re-fit a recent fit (its zoom depends on the
  // padding), otherwise just slide the view over.
  useEffect(() => {
    const m = mapRef.current;
    if (!m) return;
    const recent = lastFit.current;
    if (recent && Date.now() - recent.at < 3000) {
      m.setPadding(padding);
      m.fitBounds(recent.box, { ...recent.options, duration: 600 });
    } else m.easeTo({ padding, duration: 450 });
  }, [padding]);

  // ------------------------------------------------------------ the county backdrop
  const activeState = stage.map?.state;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision || !counties) return;
    source(m, "counties")?.setData(counties);
    const values = counties.features.map((f) => (f.properties.diabetes_pct as number | null) ?? null);
    const classes = sequentialClasses(values, theme, "%");
    const steps: unknown[] = ["step", ["get", "diabetes_pct"], classes.colors[0]];
    classes.breaks.forEach((b, i) => {
      steps.push(b, classes.colors[i + 1]);
    });
    m.setPaintProperty("county-fill", "fill-color", [
      "case",
      ["==", ["get", "diabetes_pct"], null],
      TRANSPARENT,
      steps,
    ]);
    m.setFilter("county-fill", activeState ? ["!=", ["get", "state"], activeState] : null);
    m.setPaintProperty(
      "county-fill",
      "fill-opacity",
      activeState ? (theme === "dark" ? 0.16 : 0.22) : theme === "dark" ? 0.42 : 0.5,
    );
  }, [counties, revision, theme, activeState]);

  // ------------------------------------------------------------ ZIP areas
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision) return;
    source(m, "zcta")?.setData(shapes ?? EMPTY);
  }, [shapes, revision]);

  const shown = stage.shown;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision || !shapes) return;
    const bins = shown?.bins;
    m.setPaintProperty("zcta-fill", "fill-color", shown ? binColor(shown.classes.colors) : TRANSPARENT);
    for (const f of shapes.features) {
      const id = String(f.id);
      m.setFeatureState({ source: "zcta", id }, { bin: bins?.get(id) ?? -1 });
    }
    // A glow on the top class.
    const top = shown ? shown.classes.colors.length - 1 : -1;
    const features = stage.features;
    const glow: GeoJSON.Feature[] = [];
    if (features && bins) {
      const lat = numbers(features, "lat");
      const lon = numbers(features, "lon");
      for (const [z, row] of stage.rowOf) {
        if (bins.get(z) === top && lat[row] !== null && lon[row] !== null) {
          glow.push({
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: [lon[row] as number, lat[row] as number] },
          });
        }
      }
    }
    source(m, "glow")?.setData({ type: "FeatureCollection", features: glow });
    m.setPaintProperty("glow", "circle-color", shown?.classes.colors.at(-1) ?? SEQUENTIAL[theme][6]);
  }, [shapes, shown, revision, stage.features, stage.rowOf, theme]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision) return;
    m.setFilter("zcta-selected", ["==", ["get", "zcta"], stage.selected ?? ""]);
  }, [stage.selected, revision]);

  // Focus areas: the proposal under review (dashed) and the approved focus (solid).
  const focusStage = useFocusStage();
  const focusZctas = focusStage?.focusZctas;
  const proposedZctas = focusStage?.proposedZctas;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision) return;
    m.setFilter("zcta-focus", ["in", ["get", "zcta"], ["literal", focusZctas ?? []]]);
    m.setFilter("zcta-proposed", ["in", ["get", "zcta"], ["literal", proposedZctas ?? []]]);
  }, [focusZctas, proposedZctas, revision]);

  // Hard constraints: excluded areas carry x = 1 (the hatch layer shows them).
  const excluded = stage.excluded;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision || !shapes) return;
    for (const f of shapes.features) {
      const id = String(f.id);
      m.setFeatureState({ source: "zcta", id }, { x: excluded.has(id) ? 1 : 0 });
    }
  }, [shapes, excluded, revision]);

  // A chart's selection: in (1) or out (0); -1 when nothing is selected.
  const crossfilter = stage.crossfilter;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision || !shapes) return;
    for (const f of shapes.features) {
      const id = String(f.id);
      m.setFeatureState({ source: "zcta", id }, { xf: crossfilter ? (crossfilter.keys.has(id) ? 1 : 0) : -1 });
    }
  }, [shapes, crossfilter, revision]);

  // ------------------------------------------------------------ prescribers
  const points = stage.points;
  const pointData = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!points) return EMPTY;
    const lat = numbers(points, "lat");
    const lon = numbers(points, "lon");
    const claims = numbers(points, "class_claims");
    const share = points.data.columns.includes("brand_share") ? numbers(points, "brand_share") : null;
    const features: GeoJSON.Feature[] = [];
    for (let i = 0; i < lat.length; i++) {
      if (lat[i] === null || lon[i] === null) continue;
      features.push({
        type: "Feature",
        properties: { i, r: Math.sqrt(claims[i] ?? 11), c: share ? classOf(share[i], SHARE_BREAKS) : -1 },
        geometry: { type: "Point", coordinates: [lon[i] as number, lat[i] as number] },
      });
    }
    return { type: "FeatureCollection", features };
  }, [points]);

  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision) return;
    source(m, "prescribers")?.setData(stage.pointsOn ? pointData : EMPTY);
    const hasShare = points?.data.columns.includes("brand_share");
    m.setPaintProperty(
      "prescribers",
      "circle-color",
      hasShare
        ? ["match", ["get", "c"], ...POINTS[theme].flatMap((c, i) => [i, c]), POINT_UNKNOWN[theme]]
        : POINT_PLAIN[theme],
    );
  }, [pointData, stage.pointsOn, revision, theme, points]);

  // ------------------------------------------------------------ drive times
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !revision) return;
    source(m, "iso")?.setData(stage.drive?.shapes ?? EMPTY);
  }, [stage.drive, revision]);

  // ------------------------------------------------------------ camera
  const view = stage.view;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready || !zctaBounds) return;
    const key = view ? `${view.at}` : `state:${activeState}`;
    if (fitted.current === key) return;
    let box = null;
    if (view?.zctas?.length) box = union(view.zctas.map((z) => zctaBounds.get(z)));
    else if (view?.select && zctaBounds.get(view.select)) box = union([zctaBounds.get(view.select)]);
    if (!box) box = union(zctaBounds.values());
    if (!box) return;
    fitted.current = key;
    const zoomedIn = view?.select && !view.zctas?.length;
    lastFit.current = fit(
      m,
      box,
      { padding: zoomedIn ? 120 : 28, duration: 1600, maxZoom: zoomedIn ? 10.5 : 11, essential: true },
      paddingRef.current,
    );
  }, [view, ready, zctaBounds, activeState]);

  // Fit the state's counties while its ZIP shapes are still loading.
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready || !countyBounds || !activeState || zctaBounds) return;
    if (fitted.current === `county:${activeState}`) return;
    const ids = counties?.features.filter((f) => f.properties.state === activeState).map((f) => String(f.id)) ?? [];
    const box = union(ids.map((id) => countyBounds.get(id)));
    if (!box) return;
    fitted.current = `county:${activeState}`;
    lastFit.current = fit(m, box, { padding: 28, duration: 1400 }, paddingRef.current);
  }, [ready, countyBounds, counties, activeState, zctaBounds]);

  // ------------------------------------------------------------ pointer
  const stageRef = useRef(stage);
  stageRef.current = stage;
  const maskRef = useRef(shell.mask);
  maskRef.current = shell.mask;
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    let hovered: string | null = null;
    const clearHover = () => {
      if (hovered !== null && m.getSource("zcta")) m.setFeatureState({ source: "zcta", id: hovered }, { hover: false });
      hovered = null;
    };
    const onMove = (e: MapMouseEvent) => {
      const s = stageRef.current;
      const hits = m.queryRenderedFeatures(e.point, { layers: ["prescribers", "zcta-fill"] });
      const dot = hits.find((h) => h.layer.id === "prescribers");
      const area = hits.find((h) => h.layer.id === "zcta-fill");
      m.getCanvas().style.cursor = dot || area ? "pointer" : "";
      if (dot && s.points) {
        clearHover();
        const i = dot.properties.i as number;
        const p = s.points;
        const share = cell(p, i, "brand_share");
        setTip({
          x: e.point.x,
          y: e.point.y,
          title: maskName(cell(p, i, "name") as string, cell(p, i, "npi") as string, maskRef.current),
          lines: [
            `${cell(p, i, "specialty")} · ${cell(p, i, "city")}`,
            `${Number(cell(p, i, "class_claims")).toLocaleString()} GLP-1 class claims (Part D)`,
            ...(typeof share === "number" ? [`Brand share ${Math.round(share * 100)}%`] : []),
          ],
        });
        return;
      }
      if (area) {
        const id = String(area.id);
        if (hovered !== id) {
          clearHover();
          hovered = id;
          m.setFeatureState({ source: "zcta", id }, { hover: true });
        }
        const row = s.rowOf.get(id);
        const county = row !== undefined && s.features ? (cell(s.features, row, "county_name") as string) : "";
        const value = s.shown?.values.get(id);
        const ruledOut = s.excluded.get(id);
        const unit = s.shown?.layer.kind === "score" ? "" : (s.shown?.layer.unit ?? "");
        const label = s.shown?.layer.kind === "score" ? "percentile" : unit;
        setTip({
          x: e.point.x,
          y: e.point.y,
          title: `ZIP ${id}${county ? ` · ${county}` : ""}`,
          lines: [
            ...(s.shown
              ? [
                  `${s.shown.layer.title}: ${
                    value === null || value === undefined
                      ? ruledOut && s.shown.layer.kind === "score"
                        ? "no score (ruled out)"
                        : row === undefined
                          ? "not scored (under 300 adults)"
                          : "suppressed or missing"
                      : `${formatValue(value, unit)}${label && !unit.startsWith("%") ? ` ${label}` : ""}`
                  }`,
                ]
              : []),
            ...(ruledOut ? [`Ruled out by your constraint: ${ruledOut[0]}`] : []),
          ],
        });
        return;
      }
      clearHover();
      setTip(null);
    };
    const onLeave = () => {
      clearHover();
      setTip(null);
      m.getCanvas().style.cursor = "";
    };
    const onClick = (e: MapMouseEvent) => {
      const s = stageRef.current;
      // The county backdrop isn't selectable: say why a click does nothing.
      if (!s.map?.features) {
        toast("Nothing to select yet", {
          id: "map-nothing-to-select",
          description: "ZIP areas appear once the agent maps a state. Ask about one, or start from the map panel.",
        });
        return;
      }
      const hits = m.queryRenderedFeatures(e.point, { layers: ["prescribers", "zcta-fill"] });
      const dot = hits.find((h) => h.layer.id === "prescribers");
      if (dot && s.points) {
        s.select(String(cell(s.points, dot.properties.i as number, "zip5")));
        return;
      }
      const area = hits.find((h) => h.layer.id === "zcta-fill");
      s.select(area ? String(area.id) : null);
    };
    m.on("mousemove", onMove);
    m.on("mouseout", onLeave);
    m.on("click", onClick);
    return () => {
      m.off("mousemove", onMove);
      m.off("mouseout", onLeave);
      m.off("click", onClick);
    };
  }, [ready]);

  const zctaLabels = useMemo(() => (stage.features ? strings(stage.features, "zcta").length : 0), [stage.features]);

  return (
    <div className={cn("absolute inset-0", className)} data-areas={zctaLabels}>
      <div
        ref={container}
        className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")}
      />
      {/* Vignette: keeps glass panels legible over busy tiles. */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,var(--rs-bg)_100%)] opacity-70" />
      {tip ? (
        <div
          role="tooltip"
          className="glass-strong pointer-events-none absolute z-20 max-w-[260px] rounded-lg px-2.5 py-1.5 text-[12px] shadow-lg"
          style={{ left: tip.x + 14, top: tip.y + 14 }}
        >
          <div className="font-semibold text-ink">{tip.title}</div>
          {tip.lines.map((line) => (
            <div key={line} className="text-muted">
              {line}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
