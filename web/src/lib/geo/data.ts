"use client";

import { useEffect, useState } from "react";
import type { Artifact } from "./types";

/**
 * The map's data, fetched once per page load: artifacts by id (immutable),
 * a state's ZIP-area shapes, the county backdrop, drive-time areas. Failures
 * aren't cached, so the next render retries.
 */

export type Feature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, Record<string, unknown>>;
export type Shapes = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, Record<string, unknown>>;
export type Bounds = [number, number, number, number];

const cache = new Map<string, Promise<unknown>>();

/** The print page's pass, for the export browser's reads (it has no session). */
let pass: string | null = null;
export function setPrintPass(token: string | null) {
  pass = token;
}

async function getJson<T>(url: string): Promise<T> {
  const signed = pass && url.startsWith("/api/") ? `${url}${url.includes("?") ? "&" : "?"}print=${pass}` : url;
  const res = await fetch(signed, { credentials: "same-origin" });
  if (!res.ok) {
    const error = ((await res.json().catch(() => ({}))) as { error?: string }).error;
    throw new Error(error ?? `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export function load<T>(url: string): Promise<T> {
  let hit = cache.get(url) as Promise<T> | undefined;
  if (!hit) {
    hit = getJson<T>(url);
    cache.set(url, hit);
    hit.catch(() => cache.delete(url));
  }
  return hit;
}

export interface Resource<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** A cached GET as React state; `url` null means "nothing to load". */
export function useResource<T>(url: string | null): Resource<T> {
  const [state, setState] = useState<Resource<T>>({ data: null, error: null, loading: !!url });
  useEffect(() => {
    if (!url) {
      setState({ data: null, error: null, loading: false });
      return;
    }
    let live = true;
    setState((s) => ({ data: s.data, error: null, loading: true }));
    load<T>(url)
      .then((data) => live && setState({ data, error: null, loading: false }))
      .catch((e: Error) => live && setState({ data: null, error: e.message, loading: false }));
    return () => {
      live = false;
    };
  }, [url]);
  return state;
}

export const artifactUrl = (id: string | undefined | null) => (id ? `/api/artifacts/${encodeURIComponent(id)}` : null);
export const zctaUrl = (state: string | undefined | null) => (state ? `/api/geo/zcta/${state}` : null);
export const COUNTIES_URL = "/api/geo/counties";

export function useArtifact(id: string | undefined | null): Resource<Artifact> {
  return useResource<Artifact>(artifactUrl(id));
}

// ---------------------------------------------------------------- bounds

function extend(b: Bounds, coords: unknown): void {
  if (typeof (coords as number[])[0] === "number") {
    const [x, y] = coords as number[];
    if (x < b[0]) b[0] = x;
    if (y < b[1]) b[1] = y;
    if (x > b[2]) b[2] = x;
    if (y > b[3]) b[3] = y;
    return;
  }
  for (const c of coords as unknown[]) extend(b, c);
}

export function featureBounds(feature: Feature): Bounds {
  const b: Bounds = [180, 90, -180, -90];
  extend(b, feature.geometry.coordinates);
  return b;
}

const boundsCache = new WeakMap<Shapes, Map<string, Bounds>>();

/** Each feature's bounding box by id, computed once per collection. */
export function boundsById(shapes: Shapes): Map<string, Bounds> {
  let out = boundsCache.get(shapes);
  if (!out) {
    out = new Map();
    for (const f of shapes.features) out.set(String(f.id ?? f.properties.zcta ?? f.properties.geoid), featureBounds(f));
    boundsCache.set(shapes, out);
  }
  return out;
}

export function union(boxes: Iterable<Bounds | undefined>): Bounds | null {
  let out: Bounds | null = null;
  for (const b of boxes) {
    if (!b) continue;
    out = out
      ? [Math.min(out[0], b[0]), Math.min(out[1], b[1]), Math.max(out[2], b[2]), Math.max(out[3], b[3])]
      : [...b];
  }
  return out;
}

// ---------------------------------------------------------------- distance

const EARTH_MILES = 3958.8;

export function miles(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const a =
    Math.sin(((lat2 - lat1) * r) / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * EARTH_MILES * Math.asin(Math.sqrt(Math.min(1, a)));
}

/** Point-in-polygon (even-odd), for "which prescribers fall inside this drive-time area". */
export function contains(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon, lon: number, lat: number): boolean {
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  let inside = false;
  for (const rings of polygons) {
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}
