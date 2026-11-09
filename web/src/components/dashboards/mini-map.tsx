"use client";

import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { Legend } from "@/components/map/legend";
import { binColor, loadStyle } from "@/components/map/map-canvas";
import { boundsById, type Shapes, union, useArtifact, useResource, zctaUrl } from "@/lib/geo/data";
import {
  type Classes,
  classOf,
  divergingClasses,
  percentileClasses,
  sequentialClasses,
  type Theme,
} from "@/lib/geo/ramps";
import { score } from "@/lib/geo/score";
import { useOptionalMapStage } from "@/lib/geo/stage";
import { numbers, strings } from "@/lib/geo/types";

const LAYERS: Record<string, { title: string; unit: string }> = {
  opportunity: { title: "Opportunity, percentile", unit: "" },
  resonance: { title: "Resonance index (state = 100)", unit: "index" },
  prevalence: { title: "Diagnosed diabetes, % of adults", unit: "%" },
};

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

const FOCUS_LINE: Record<Theme, string> = { dark: "#22d3ee", light: "#0e7490" };

/**
 * A dashboard's map tile, or a report's map figure: one state's ZIP areas
 * colored by opportunity, resonance or prevalence, with the main map's
 * classes. Still (no pan or zoom). On Explore, for the conversation's own
 * features, a tile follows the live weights and the charts' selection; a
 * report's figure is `frozen` at the weights it was written with, outlines
 * its focus areas and frames them, and says when it has drawn (`onReady`).
 */
export function MiniMap({
  features: artifactId,
  state,
  layer,
  weights,
  focus,
  frozen,
  still,
  onReady,
}: {
  features: string;
  state: string;
  layer: string;
  weights?: Record<string, number>;
  focus?: string[];
  frozen?: boolean;
  /** Print: once drawn, the map becomes a picture (a WebGL canvas can print blank). */
  still?: boolean;
  onReady?: () => void;
}) {
  const theme = useTheme();
  const artifact = useArtifact(artifactId).data;
  const shapes = useResource<Shapes>(zctaUrl(state)).data;
  const stage = useOptionalMapStage();
  const live = !frozen && stage?.features?.id === artifactId ? stage : null;
  const readyRef = useRef(onReady);
  readyRef.current = onReady;
  const focusKey = (focus ?? []).join(" ");
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [loaded, setLoaded] = useState(0);
  // The map not yet removed. A theme switch removes the old map in the same
  // commit that may run the effects below with it, still in state.
  const alive = useRef<MapLibreMap | null>(null);
  const [picture, setPicture] = useState<string | null>(null);

  const colored = useMemo<{ bins: Map<string, number>; classes: Classes } | null>(() => {
    if (!artifact) return null;
    const zctas = strings(artifact, "zcta");
    let values: (number | null)[];
    let classes: Classes;
    if (layer === "opportunity") {
      if (live) values = zctas.map((z) => live.opportunity.get(z) ?? null);
      else {
        const meta = artifact.meta.features ?? [];
        const columns = Object.fromEntries(meta.map((f) => [f.key, numbers(artifact, f.key)]));
        const w = Object.fromEntries(meta.map((f) => [f.key, weights?.[f.key] ?? f.weight]));
        const transforms = Object.fromEntries(meta.map((f) => [f.key, f.transform]));
        values = score(columns, w, transforms).percentile;
      }
      classes = percentileClasses(theme);
    } else if (layer === "resonance") {
      values = numbers(artifact, "resonance_index");
      classes = divergingClasses(values, 100, theme, "index");
    } else {
      values = numbers(artifact, "diabetes_pct");
      classes = sequentialClasses(values, theme, "%");
    }
    const bins = new Map<string, number>();
    zctas.forEach((z, i) => {
      bins.set(z, classOf(values[i], classes.breaks));
    });
    return { bins, classes };
  }, [artifact, layer, live, theme, weights]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `still` is fixed for a figure's life
  useEffect(() => {
    let cancelled = false;
    let m: MapLibreMap | null = null;
    void (async () => {
      const maplibre = (await import("maplibre-gl")).default;
      const style = await loadStyle(theme);
      if (cancelled || !box.current) return;
      m = new maplibre.Map({
        container: box.current,
        style,
        interactive: false,
        attributionControl: false,
        ...(still ? { canvasContextAttributes: { preserveDrawingBuffer: true } } : {}),
      });
      m.on("style.load", () => {
        const mm = m as MapLibreMap;
        const labels = mm.getStyle().layers.find((l) => l.type === "symbol")?.id;
        mm.addSource("zcta", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "zcta" });
        mm.addLayer(
          {
            id: "fill",
            type: "fill",
            source: "zcta",
            paint: {
              "fill-color": "rgba(0,0,0,0)",
              "fill-opacity": ["case", ["==", ["feature-state", "xf"], 0], 0.12, theme === "dark" ? 0.72 : 0.78],
            },
          },
          labels,
        );
        mm.addLayer(
          {
            id: "focus",
            type: "line",
            source: "zcta",
            filter: ["in", ["get", "zcta"], ["literal", []]],
            paint: { "line-color": FOCUS_LINE[theme], "line-width": 1.8 },
          },
          labels,
        );
        setLoaded((n) => n + 1);
      });
      alive.current = m;
      setMap(m);
    })();
    // State outlives the map (a theme switch, or a page Next keeps hidden):
    // the next map starts unloaded.
    return () => {
      cancelled = true;
      if (alive.current === m) alive.current = null;
      m?.remove();
      setMap(null);
      setLoaded(0);
      setPicture(null);
    };
  }, [theme]);

  // The frame: the focus areas (with room around them) when there are some, else the state.
  const frame = useMemo(() => {
    if (!shapes) return null;
    const all = boundsById(shapes);
    const zctas = focusKey ? focusKey.split(" ") : [];
    const b = zctas.length ? union(zctas.map((z) => all.get(z))) : null;
    if (!b) return union(all.values());
    const padX = Math.max((b[2] - b[0]) * 0.35, 0.25);
    const padY = Math.max((b[3] - b[1]) * 0.35, 0.2);
    return [b[0] - padX, b[1] - padY, b[2] + padX, b[3] + padY] as typeof b;
  }, [shapes, focusKey]);

  // Keep the camera on the frame as the tile resizes.
  useEffect(() => {
    if (!map || map !== alive.current || !box.current) return;
    const observer = new ResizeObserver(() => {
      map.resize();
      if (frame) map.fitBounds(frame, { padding: 12, duration: 0 });
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [map, frame]);

  useEffect(() => {
    if (!map || map !== alive.current || !loaded || !shapes || !colored) return;
    (map.getSource("zcta") as GeoJSONSource | undefined)?.setData(shapes);
    map.setPaintProperty("fill", "fill-color", binColor(colored.classes.colors));
    const keys = live?.crossfilter?.keys;
    for (const f of shapes.features) {
      const id = String(f.id);
      map.setFeatureState(
        { source: "zcta", id },
        { bin: colored.bins.get(id) ?? -1, xf: keys ? (keys.has(id) ? 1 : 0) : -1 },
      );
    }
    map.setFilter("focus", ["in", ["get", "zcta"], ["literal", focusKey ? focusKey.split(" ") : []]]);
    // Measure first: right after load the container may not have settled (see map-canvas).
    const fitFrame = () => {
      if (!frame || map !== alive.current) return;
      map.resize();
      map.fitBounds(frame, { padding: 12, duration: 0 });
    };
    fitFrame();
    let done = false;
    const again = setTimeout(() => {
      if (map !== alive.current) return;
      fitFrame();
      map.once("idle", () => {
        if (done) return;
        done = true;
        if (still) setPicture(map.getCanvas().toDataURL("image/png"));
        else readyRef.current?.();
      });
      // An unchanged camera wouldn't render again, and "idle" needs a render.
      map.triggerRepaint();
    }, 400);
    return () => {
      done = true;
      clearTimeout(again);
    };
  }, [map, loaded, shapes, colored, live?.crossfilter, frame, focusKey, still]);

  const meta = LAYERS[layer] ?? LAYERS.opportunity;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="relative min-h-0 flex-1">
        <div
          ref={box}
          role="img"
          className="h-full overflow-hidden rounded-lg"
          aria-label={`Map of ${state}: ${meta.title}`}
        />
        {picture ? (
          // biome-ignore lint/performance/noImgElement: a data URL snapshot of the map canvas
          <img
            src={picture}
            alt={`Map of ${state}: ${meta.title}`}
            onLoad={() => readyRef.current?.()}
            className="absolute inset-0 size-full rounded-lg object-cover"
          />
        ) : null}
      </div>
      {colored ? <Legend title={meta.title} classes={colored.classes} unit={meta.unit} /> : null}
    </div>
  );
}
