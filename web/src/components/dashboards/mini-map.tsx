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

/**
 * A dashboard's map tile: one state's ZIP areas colored by opportunity,
 * resonance or prevalence, with the main map's classes. Still (no pan or
 * zoom). On Explore, for the conversation's own features, it follows the
 * live weights and the charts' selection.
 */
export function MiniMap({ features: artifactId, state, layer }: { features: string; state: string; layer: string }) {
  const theme = useTheme();
  const artifact = useArtifact(artifactId).data;
  const shapes = useResource<Shapes>(zctaUrl(state)).data;
  const stage = useOptionalMapStage();
  const live = stage?.features?.id === artifactId ? stage : null;
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [loaded, setLoaded] = useState(0);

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
        const weights = Object.fromEntries(meta.map((f) => [f.key, f.weight]));
        const transforms = Object.fromEntries(meta.map((f) => [f.key, f.transform]));
        values = score(columns, weights, transforms).percentile;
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
  }, [artifact, layer, live, theme]);

  useEffect(() => {
    let cancelled = false;
    let m: MapLibreMap | null = null;
    void (async () => {
      const maplibre = (await import("maplibre-gl")).default;
      const style = await loadStyle(theme);
      if (cancelled || !box.current) return;
      m = new maplibre.Map({ container: box.current, style, interactive: false, attributionControl: false });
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
        setLoaded((n) => n + 1);
      });
      setMap(m);
    })();
    return () => {
      cancelled = true;
      m?.remove();
      setMap(null);
    };
  }, [theme]);

  // Keep the camera on the state as the tile resizes.
  useEffect(() => {
    if (!map || !box.current) return;
    const observer = new ResizeObserver(() => {
      map.resize();
      const b = shapes ? union(boundsById(shapes).values()) : null;
      if (b) map.fitBounds(b, { padding: 12, duration: 0 });
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [map, shapes]);

  useEffect(() => {
    if (!map || !loaded || !shapes || !colored) return;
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
    // Measure first: right after load the container may not have settled (see map-canvas).
    const b = union(boundsById(shapes).values());
    const fitState = () => {
      if (!b) return;
      map.resize();
      map.fitBounds(b, { padding: 12, duration: 0 });
    };
    fitState();
    const again = setTimeout(fitState, 400);
    return () => clearTimeout(again);
  }, [map, loaded, shapes, colored, live?.crossfilter]);

  const meta = LAYERS[layer] ?? LAYERS.opportunity;
  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div
        ref={box}
        role="img"
        className="min-h-0 flex-1 overflow-hidden rounded-lg"
        aria-label={`Map of ${state}: ${meta.title}`}
      />
      {colored ? <Legend title={meta.title} classes={colored.classes} unit={meta.unit} /> : null}
    </div>
  );
}
