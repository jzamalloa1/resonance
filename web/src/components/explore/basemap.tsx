"use client";

import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import { cn } from "@/lib/utils";

/**
 * The map stage's basemap: OpenFreeMap vector tiles (no key), recolored to
 * Midnight Aurora: navy water, violet borders, quiet roads and labels.
 * Data layers (resonance, opportunity, doctors) arrive with Phase 3.
 */

const STYLES = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  light: "https://tiles.openfreemap.org/styles/positron",
} as const;

type Theme = keyof typeof STYLES;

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

async function loadStyle(theme: Theme): Promise<StyleSpecification> {
  const res = await fetch(STYLES[theme]);
  return recolor((await res.json()) as StyleSpecification, theme);
}

function currentTheme(): Theme {
  return document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
}

/** `padRight`: room the chat dock takes, so the country centres in what's visible. */
export function Basemap({ className, padRight = 0 }: { className?: string; padRight?: number }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const [ready, setReady] = useState(false);
  const padRef = useRef(padRight);

  useEffect(() => {
    padRef.current = padRight;
    map.current?.easeTo({ padding: { top: 52, right: padRight, bottom: 0, left: 0 }, duration: 450 });
  }, [padRight]);

  useEffect(() => {
    let cancelled = false;
    let onTheme: ((e: Event) => void) | undefined;
    void (async () => {
      const maplibre = (await import("maplibre-gl")).default;
      const style = await loadStyle(currentTheme());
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
      m.setPadding({ top: 52, right: padRef.current, bottom: 0, left: 0 });
      m.on("load", () => {
        setReady(true);
        // Compact attribution starts expanded on wide screens; start it folded.
        container.current?.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      });
      map.current = m;
      onTheme = (e: Event) => {
        const theme = (e as CustomEvent<Theme>).detail;
        void loadStyle(theme).then((s) => map.current?.setStyle(s));
      };
      window.addEventListener("rs-theme", onTheme);
    })();
    return () => {
      cancelled = true;
      if (onTheme) window.removeEventListener("rs-theme", onTheme);
      map.current?.remove();
      map.current = null;
    };
  }, []);

  return (
    <div className={cn("absolute inset-0", className)}>
      <div
        ref={container}
        className={cn("absolute inset-0 transition-opacity duration-700", ready ? "opacity-100" : "opacity-0")}
      />
      {/* Vignette: keeps glass panels legible over busy tiles. */}
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,var(--rs-bg)_100%)] opacity-70" />
    </div>
  );
}
