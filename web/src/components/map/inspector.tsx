"use client";

import { Car, Loader2, MessageSquareText, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { RateButtons } from "@/components/feedback/rate";
import { WhyHere } from "@/components/focus/area-why";
import { Badge } from "@/components/ui/badge";
import { contains, load, miles, type Shapes } from "@/lib/geo/data";
import { formatValue } from "@/lib/geo/ramps";
import { useMapStage } from "@/lib/geo/stage";
import { type Artifact, type ColumnMeta, cell, numbers, strings } from "@/lib/geo/types";
import { maskName } from "@/lib/mask";
import { driveMinutes } from "@/lib/memories/rules";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

const SECTIONS: { title: string; keys: string[] }[] = [
  { title: "Need", keys: ["diabetes_pct", "diabetic_adults", "obesity_pct", "age_45_64_pct", "age_65_plus_pct"] },
  { title: "People", keys: ["spanish_at_home_pct", "median_income", "uninsured_pct", "medicaid_pct"] },
  {
    title: "Access",
    keys: ["endos_within_30mi", "nearest_endo_mi", "class_openness", "hpsa_designated", "svi_overall"],
  },
];

function median(values: (number | null)[]): number | null {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}

function show(value: unknown, column: ColumnMeta | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  if (column?.unit === "flag") return value ? "Yes" : "No";
  if (typeof value !== "number") return String(value);
  if (column?.unit === "people" || column?.unit === "prescribers") return Math.round(value).toLocaleString();
  if (column?.unit === "miles") return value < 0.05 ? "in this ZIP" : `${value.toFixed(1)} mi`;
  if (column?.unit === "percentile") return value.toFixed(2);
  return formatValue(value, column?.unit ?? "");
}

interface Prescriber {
  row: number;
  npi: string;
  name: string;
  specialty: string;
  claims: number;
  share: number | null;
  miles: number;
}

/** Prescribers practicing in or near the area, most class claims first. */
function nearby(points: Artifact, zcta: string, lat: number, lon: number): Prescriber[] {
  const zips = strings(points, "zip5");
  const plat = numbers(points, "lat");
  const plon = numbers(points, "lon");
  const claims = numbers(points, "class_claims");
  const share = points.data.columns.includes("brand_share") ? numbers(points, "brand_share") : null;
  const out: Prescriber[] = [];
  for (let i = 0; i < zips.length; i++) {
    const d = zips[i] === zcta ? 0 : miles(lat, lon, plat[i] ?? 0, plon[i] ?? 0);
    if (d > 10) continue;
    out.push({
      row: i,
      npi: String(cell(points, i, "npi")),
      name: String(cell(points, i, "name") ?? ""),
      specialty: String(cell(points, i, "specialty") ?? ""),
      claims: claims[i] ?? 0,
      share: share ? share[i] : null,
      miles: d,
    });
  }
  return out.sort((a, b) => b.claims - a.claims).slice(0, 6);
}

/** The nearest endocrinologists by straight line: candidates for drive times. */
function nearestEndos(points: Artifact, lat: number, lon: number, n = 8) {
  const spec = strings(points, "specialty");
  const plat = numbers(points, "lat");
  const plon = numbers(points, "lon");
  const out: { id: string; lat: number; lon: number; miles: number }[] = [];
  for (let i = 0; i < spec.length; i++) {
    if (spec[i] !== "Endocrinology" || plat[i] === null || plon[i] === null) continue;
    out.push({
      id: String(i),
      lat: plat[i] as number,
      lon: plon[i] as number,
      miles: miles(lat, lon, plat[i] as number, plon[i] as number),
    });
  }
  return out.sort((a, b) => a.miles - b.miles).slice(0, n);
}

/** Drive-time areas and the nearest endocrinologist by car, from Valhalla (cached server-side). */
function DriveTimes({ zcta, lat, lon }: { zcta: string; lat: number; lon: number }) {
  const stage = useMapStage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nearest, setNearest] = useState<number | null | undefined>(undefined);
  const on = stage.drive?.zcta === zcta;

  // A new area: drop the previous answer (the rings follow the selection).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per area
  useEffect(() => {
    setNearest(undefined);
    setError(null);
  }, [zcta]);

  const reachable = useMemo(() => {
    if (!on || !stage.drive || !stage.points) return null;
    const endos = nearestEndos(stage.points, lat, lon, 400);
    const bands: Record<number, number> = {};
    for (const f of stage.drive.shapes.features) {
      const minutes = Number(f.properties.minutes);
      bands[minutes] = endos.filter((e) => contains(f.geometry, e.lon, e.lat)).length;
    }
    return bands;
  }, [on, stage.drive, stage.points, lat, lon]);

  async function toggle() {
    if (on) {
      stage.setDrive(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const shapes = await load<Shapes>(`/api/geo/isochrone?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`);
      stage.setDrive({ zcta, shapes });
      const targets = stage.points ? nearestEndos(stage.points, lat, lon) : [];
      if (targets.length) {
        const res = await fetch("/api/geo/drive-times", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            origin: { lat, lon },
            targets: targets.map(({ id, lat, lon }) => ({ id, lat, lon })),
          }),
        });
        const body = (await res.json()) as { minutes?: Record<string, number | null>; error?: string };
        if (!res.ok) throw new Error(body.error ?? "Drive times failed");
        const times = Object.values(body.minutes ?? {}).filter((m): m is number => m !== null);
        setNearest(times.length ? Math.min(...times) : null);
      } else setNearest(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={toggle}
        disabled={busy}
        className={cn(
          "flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[12px] transition-colors",
          on
            ? "border-accent-2/40 bg-accent-2-soft text-ink"
            : "border-line text-muted hover:border-line-strong hover:text-ink",
        )}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Car className="size-3.5" />}
        {on ? "Hide drive times" : "Show drive times (15–60 min by car)"}
      </button>
      {on && nearest !== undefined ? (
        <p className="text-[12px] text-ink">
          Nearest endocrinologist:{" "}
          <span className="font-semibold tabular-nums">
            {nearest === null ? "over 90 miles" : `${Math.round(nearest)} min`}
          </span>{" "}
          by car
        </p>
      ) : null}
      {reachable ? (
        <p className="text-[11.5px] text-muted tabular-nums">
          Endocrinologists within {[30, 45, 60].map((m) => `${m} min: ${reachable[m] ?? 0}`).join(" · ")}
        </p>
      ) : null}
      {error ? <p className="text-[11.5px] text-danger">{error}</p> : null}
      {on ? (
        <p className="text-[10.5px] text-subtle">
          Valhalla routing on OpenStreetMap; endocrinologists placed at their practice ZIP.
        </p>
      ) : null}
    </div>
  );
}

/** One area, in detail: scores, burden, people, access, prescribers, sources. */
export function Inspector() {
  const stage = useMapStage();
  const shell = useShell();
  const zcta = stage.selected;
  const features = stage.features;
  const row = zcta ? stage.rowOf.get(zcta) : undefined;
  const columns = useMemo(
    () => new Map(((features?.meta.columns ?? []) as ColumnMeta[]).map((c) => [c.key, c] as const)),
    [features],
  );
  const medians = useMemo(() => {
    const out = new Map<string, number | null>();
    if (!features) return out;
    for (const s of SECTIONS) for (const k of s.keys) out.set(k, median(numbers(features, k)));
    return out;
  }, [features]);

  if (!zcta) {
    return (
      <p className="px-1 py-6 text-center text-[12.5px] text-subtle">
        Click a ZIP area on the map (or a prescriber) to see it in detail.
      </p>
    );
  }
  if (!features || row === undefined) {
    return (
      <div className="space-y-2 py-4 text-center text-[12.5px] text-subtle">
        <p className="font-semibold text-ink">ZIP {zcta}</p>
        <p>Not scored: fewer than 300 adults live here, or it lies outside the analyzed state.</p>
        <button type="button" onClick={() => stage.select(null)} className="text-accent hover:underline">
          Clear
        </button>
      </div>
    );
  }

  const get = (key: string) => cell(features, row, key);
  const county = String(get("county_name") ?? "");
  const lat = Number(get("lat"));
  const lon = Number(get("lon"));
  const pct = stage.opportunity.get(zcta);
  const ruledOut = stage.excluded.get(zcta);
  const nearestMi = get("nearest_endo_mi");
  const driveMin = typeof nearestMi === "number" ? driveMinutes(nearestMi) : null;
  const resonance = get("resonance_index");
  const people = stage.points ? nearby(stage.points, zcta, lat, lon) : [];
  const sources = features.meta.sources ?? [];

  return (
    <div className="space-y-4">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold tracking-tight text-ink">ZIP {zcta}</h3>
          <p className="truncate text-[12px] text-muted">
            {county}, {stage.map?.state}
          </p>
        </div>
        <RateButtons
          threadId={shell.threadId}
          kind="area"
          id={zcta}
          label={`ZIP ${zcta}${county ? ` · ${county}` : ""}`}
          size="sm"
        />
        <button
          type="button"
          aria-label="Close area"
          onClick={() => {
            stage.select(null);
            stage.setDrive(null);
            stage.setTab("layers");
          }}
          className="grid size-7 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink"
        >
          <X className="size-4" />
        </button>
      </header>

      {ruledOut ? (
        <div
          className="rounded-xl border border-line-strong px-3 py-2 text-[12px] leading-snug text-muted"
          style={{
            backgroundImage: "repeating-linear-gradient(135deg, var(--rs-hover) 0 2px, transparent 2px 7px)",
          }}
        >
          <p className="font-medium text-ink">Ruled out by your constraints</p>
          <ul className="mt-0.5">
            {ruledOut.map((why) => (
              <li key={why}>{why}</li>
            ))}
          </ul>
          <p className="mt-1 text-[11px] text-subtle">
            No opportunity score; left out of every ranking.{" "}
            <Link href="/memories" className="text-accent hover:underline">
              Memories
            </Link>
          </p>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-xl border border-line bg-hover px-3 py-2">
          <div className="text-[10.5px] tracking-wide text-subtle uppercase">Opportunity</div>
          <div className="text-[22px] leading-7 font-semibold text-ink tabular-nums">
            {pct === undefined ? "—" : Math.round(pct)}
            <span className="ml-0.5 text-[11px] font-normal text-subtle">{ruledOut ? "ruled out" : "pctl"}</span>
          </div>
        </div>
        <div className="rounded-xl border border-line bg-hover px-3 py-2">
          <div className="text-[10.5px] tracking-wide text-subtle uppercase">Resonance</div>
          <div className="text-[22px] leading-7 font-semibold text-ink tabular-nums">
            {typeof resonance === "number" ? Math.round(resonance) : "—"}
            <span className="ml-0.5 text-[11px] font-normal text-subtle">
              {typeof resonance === "number"
                ? "state = 100"
                : columns.has("resonance_index")
                  ? "suppressed"
                  : "no brand data"}
            </span>
          </div>
        </div>
      </div>

      <WhyHere zcta={zcta} />

      {SECTIONS.map((section) => (
        <section key={section.title} className="space-y-1">
          <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">{section.title}</h4>
          <dl className="space-y-0.5">
            {section.keys
              .filter((k) => columns.has(k))
              .map((key) => {
                const column = columns.get(key);
                const m = medians.get(key);
                return (
                  <div key={key} className="flex items-baseline gap-2 text-[12px]" title={column?.description}>
                    <dt className="min-w-0 flex-1 truncate text-muted">{column?.label}</dt>
                    <dd className="font-medium text-ink tabular-nums">{show(get(key), column)}</dd>
                    {m !== null && m !== undefined && column?.unit !== "flag" ? (
                      <dd className="w-[68px] shrink-0 text-right text-[10.5px] text-subtle tabular-nums">
                        med {show(m, column)}
                      </dd>
                    ) : (
                      <dd className="w-[68px] shrink-0" />
                    )}
                  </div>
                );
              })}
          </dl>
          {section.title === "Access" && driveMin !== null ? (
            <div
              className="flex items-baseline gap-2 text-[12px]"
              title="Straight-line miles × 1.3 road factor at 45 mph: a planning estimate. Drive times below are real."
            >
              <span className="min-w-0 flex-1 truncate text-muted">Est. drive to nearest endocrinologist</span>
              <span className="font-medium text-ink tabular-nums">~{Math.round(driveMin)} min</span>
              <span className="w-[68px] shrink-0" />
            </div>
          ) : null}
          {section.title === "Access" ? (
            <div className="pt-1.5">
              <DriveTimes zcta={zcta} lat={lat} lon={lon} />
            </div>
          ) : null}
        </section>
      ))}

      <section className="space-y-1.5">
        <h4 className="text-[10.5px] font-medium tracking-wide text-subtle uppercase">
          GLP-1 prescribers within 10 mi
        </h4>
        {people.length ? (
          <ul className="space-y-1">
            {people.map((p) => (
              <li key={p.row} className="flex items-center gap-2 text-[12px]">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-ink">{maskName(p.name, p.npi, shell.mask)}</div>
                  <div className="truncate text-[11px] text-subtle">
                    {p.specialty}
                    {p.miles ? ` · ${p.miles.toFixed(0)} mi` : ""}
                  </div>
                </div>
                <span className="shrink-0 text-[11px] text-muted tabular-nums">
                  {Math.round(p.claims).toLocaleString()} claims
                </span>
                {p.share !== null && p.share < 0.05 && p.claims >= 100 ? <Badge tone="cyan">untapped</Badge> : null}
                <RateButtons
                  threadId={shell.threadId}
                  kind="prescriber"
                  id={p.npi}
                  label={`${maskName(p.name, p.npi, true)} · ${p.specialty}`}
                  size="xs"
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12px] text-subtle">None within 10 miles in Part D.</p>
        )}
      </section>

      <button
        type="button"
        onClick={() =>
          shell.ask(
            `Tell me about ZIP ${zcta} (${county}): why does it score where it does on opportunity, and who should we reach there?`,
          )
        }
        className="bg-aurora flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-[12.5px] font-medium text-white shadow-sm"
      >
        <MessageSquareText className="size-4" />
        Ask about this area
      </button>

      {sources.length ? (
        <footer className="flex flex-wrap gap-1 border-t border-line pt-2">
          {sources.map((s) => (
            <span key={s.id} className="rounded-full bg-hover px-2 py-0.5 text-[10px] text-subtle" title={s.name}>
              {s.publisher} · {s.vintage}
            </span>
          ))}
        </footer>
      ) : null}
    </div>
  );
}
