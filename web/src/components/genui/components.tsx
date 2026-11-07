"use client";

import { AlertTriangle, Crosshair, Info, MapPin, OctagonAlert, Quote, ScanSearch, Stethoscope } from "lucide-react";
import type { z } from "zod";
import { ChartArtifact } from "@/components/charts/chart-artifact";
import { ChartFrame } from "@/components/charts/chart-frame";
import { SourceChips } from "@/components/charts/source-chips";
import { StatBody } from "@/components/dashboards/tile-bodies";
import { MixBars, mixRows } from "@/components/focus/channel-mix";
import { AreaWhy, DriverBreakdownBody } from "@/components/focus/driver-breakdown";
import { Badge } from "@/components/ui/badge";
import { columnLabel, formatValue, num } from "@/lib/charts/format";
import { normalizeData, parseSpec } from "@/lib/charts/spec";
import type { PROPS } from "@/lib/genui/definition";
import { useOptionalMapStage } from "@/lib/geo/stage";
import { type ColumnMeta, cell } from "@/lib/geo/types";
import { maskName, maskText } from "@/lib/mask";
import { useFocusStage } from "@/lib/plan/stage";
import { usd } from "@/lib/plan/types";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";

/**
 * Resonance's own generative UI components (lib/genui/definition.ts holds
 * their props). The model names a ZIP area, a prescriber or a chart; the
 * values come from the map's data here, so they are never typed by the model.
 */

type Props<K extends keyof typeof PROPS> = z.infer<(typeof PROPS)[K]>;

const shell = "rounded-xl border border-line bg-panel-solid/60 p-3";

/** A feature's label and unit from the features' column descriptions. */
function useColumns() {
  const stage = useOptionalMapStage();
  const meta = (stage?.features?.meta.columns ?? []) as ColumnMeta[];
  return (key: string) => {
    if (key === "opportunity") return { label: "Opportunity", unit: "percentile" };
    const c = meta.find((m) => m.key === key);
    return { label: c?.label ?? columnLabel(key), unit: c?.unit ?? "" };
  };
}

function display(value: unknown, unit: string): string {
  if (num(value) === null) return "—";
  if (unit.startsWith("%")) return formatValue(value, "%");
  if (unit === "$") return formatValue(value, "$");
  if (unit === "percentile") return `${Math.round(num(value) ?? 0)}th`;
  if (unit === "flag") return value ? "Yes" : "No";
  if (unit === "miles") return `${formatValue(value)} mi`;
  return formatValue(value);
}

function NotOnMap({ what, note }: { what: string; note?: string }) {
  return (
    <div className={cn(shell, "text-[12.5px]")}>
      <p className="font-medium text-ink">{what}</p>
      {note ? <p className="mt-0.5 text-muted">{note}</p> : null}
      <p className="mt-1 text-[11.5px] text-subtle">Not on the current map.</p>
    </div>
  );
}

export function AreaCard({ zcta, note }: Props<"AreaCard">) {
  const stage = useOptionalMapStage();
  const col = useColumns();
  const features = stage?.features;
  const row = stage?.rowOf.get(zcta);
  if (!stage || !features || row === undefined) return <NotOnMap what={`ZIP ${zcta}`} note={note} />;
  const value = (key: string) =>
    key === "opportunity" ? (stage.opportunity.get(zcta) ?? null) : cell(features, row, key);
  const county = String(cell(features, row, "county_name") ?? "");
  const pct = stage.opportunity.get(zcta);
  const tiles = ["resonance_index", "diabetes_pct", "diabetic_adults", "nearest_endo_mi"];
  return (
    <article className={shell} aria-label={`ZIP ${zcta}`}>
      <header className="flex items-start gap-2">
        <MapPin className="mt-0.5 size-4 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <h4 className="text-[13px] font-semibold text-ink">
            ZIP {zcta}
            {county ? <span className="font-normal text-muted"> · {county}</span> : null}
          </h4>
          {note ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{note}</p> : null}
        </div>
        {pct !== undefined ? (
          <Badge tone={pct >= 80 ? "accent" : "neutral"} title="Opportunity percentile under the current weights">
            {Math.round(pct)}th pct
          </Badge>
        ) : null}
      </header>
      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2">
        {tiles.map((key) => {
          const { label, unit } = col(key);
          return (
            <div key={key} className="min-w-0">
              <dt className="truncate text-[11px] text-subtle">{label}</dt>
              <dd className="text-[14px] font-semibold text-ink">{display(value(key), unit)}</dd>
            </div>
          );
        })}
      </dl>
      <footer className="mt-2.5 flex gap-3 text-[12px]">
        <button
          type="button"
          onClick={() => {
            stage.select(zcta);
            stage.flyTo([zcta], `ZIP ${zcta}`);
          }}
          className="flex items-center gap-1 text-accent hover:underline"
        >
          <Crosshair className="size-3.5" /> Show on map
        </button>
        <button
          type="button"
          onClick={() => stage.select(zcta)}
          className="flex items-center gap-1 text-muted hover:text-ink"
        >
          <ScanSearch className="size-3.5" /> Inspect
        </button>
      </footer>
    </article>
  );
}

const DEFAULT_COLUMNS = ["opportunity", "resonance_index", "diabetes_pct", "diabetic_adults"];

/** Column heads short enough for four values in the chat's width (full names on hover). */
const SHORT: Record<string, string> = {
  opportunity: "Opp.",
  resonance_index: "Resonance",
  diabetes_pct: "Diabetes",
  diabetic_adults: "Patients",
  obesity_pct: "Obesity",
  age_45_64_pct: "45–64",
  spanish_at_home_pct: "Spanish",
  median_income: "Income",
  uninsured_pct: "Uninsured",
  medicaid_pct: "Medicaid",
  svi_overall: "SVI",
  endos_within_30mi: "Endos",
  nearest_endo_mi: "Endo mi",
  class_openness: "Openness",
  brand_nbrx: "NBRx",
};

export function AreaTable({ zctas, columns, title }: Props<"AreaTable">) {
  const stage = useOptionalMapStage();
  const col = useColumns();
  const features = stage?.features;
  const keys = columns?.length ? columns : DEFAULT_COLUMNS;
  if (!stage || !features) return <NotOnMap what={title ?? `${zctas.length} ZIP areas`} />;
  const found = zctas.filter((z) => stage.rowOf.has(z));
  return (
    <figure className={cn(shell, "p-0")} aria-label={title ?? "ZIP areas"}>
      {title ? <figcaption className="px-3 pt-2.5 text-[13px] font-semibold text-ink">{title}</figcaption> : null}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[11.5px]">
          <thead>
            <tr className="text-subtle">
              <th scope="col" className="px-3 py-1.5 text-left font-medium">
                ZIP area
              </th>
              {keys.map((k) => (
                <th
                  key={k}
                  scope="col"
                  title={col(k).label}
                  className="px-2 py-1.5 text-right font-medium whitespace-nowrap"
                >
                  {SHORT[k] ?? col(k).label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {found.map((z) => {
              const row = stage.rowOf.get(z) as number;
              return (
                <tr
                  key={z}
                  onClick={() => {
                    stage.select(z);
                    stage.flyTo([z], `ZIP ${z}`);
                  }}
                  className={cn(
                    "cursor-pointer border-t border-line/70 hover:bg-hover",
                    stage.selected === z && "bg-accent-soft",
                  )}
                >
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    <span className="block font-medium text-ink">{z}</span>
                    <span className="block text-[11px] text-subtle">
                      {String(cell(features, row, "county_name") ?? "").replace(/ County$/, "")}
                    </span>
                  </td>
                  {keys.map((k) => (
                    <td key={k} className="px-2 py-1.5 text-right whitespace-nowrap text-ink tabular-nums">
                      {display(
                        k === "opportunity" ? (stage.opportunity.get(z) ?? null) : cell(features, row, k),
                        col(k).unit,
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <footer className="flex items-center gap-3 border-t border-line/70 px-3 py-2 text-[12px]">
        <button
          type="button"
          onClick={() => {
            stage.setCrossfilter(found, title ?? "The agent's list");
            stage.flyTo(found, title);
          }}
          className="flex items-center gap-1 text-accent hover:underline"
        >
          <Crosshair className="size-3.5" /> Show all {found.length} on the map
        </button>
        {found.length < zctas.length ? (
          <span className="ml-auto text-subtle">{zctas.length - found.length} not on this map</span>
        ) : null}
      </footer>
    </figure>
  );
}

export function HcpCard({ npi, note }: Props<"HcpCard">) {
  const stage = useOptionalMapStage();
  const { mask } = useShell();
  const points = stage?.points;
  const i = points ? points.data.data.findIndex((r) => String(r[points.data.columns.indexOf("npi")]) === npi) : -1;
  if (!stage || !points || i < 0) return <NotOnMap what={`NPI ${npi}`} note={note} />;
  const get = (k: string) => cell(points, i, k);
  const share = num(get("brand_share"));
  const zip = String(get("zip5") ?? "");
  return (
    <article className={shell} aria-label={`Prescriber ${npi}`}>
      <header className="flex items-start gap-2">
        <Stethoscope className="mt-0.5 size-4 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          <h4 className="text-[13px] font-semibold text-ink">{maskName(String(get("name") ?? ""), npi, mask)}</h4>
          <p className="text-[12px] text-muted">
            {String(get("specialty") ?? "")} · {String(get("city") ?? "")} {zip}
          </p>
          {note ? <p className="mt-1 text-[12px] leading-snug text-muted">{maskText(note, mask)}</p> : null}
        </div>
      </header>
      <dl className="mt-2.5 grid grid-cols-3 gap-2">
        <div>
          <dt className="text-[11px] text-subtle">GLP-1 class claims</dt>
          <dd className="text-[14px] font-semibold text-ink">{formatValue(get("class_claims"))}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-subtle">Brand share</dt>
          <dd className="text-[14px] font-semibold text-ink">
            {share === null ? "under 11" : formatValue(share, "share")}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[11px] text-subtle">Top brand</dt>
          <dd className="truncate text-[13px] font-medium text-ink">{String(get("top_brand") ?? "—")}</dd>
        </div>
      </dl>
      {zip ? (
        <footer className="mt-2.5 text-[12px]">
          <button
            type="button"
            onClick={() => {
              stage.select(zip);
              stage.flyTo([zip]);
            }}
            className="flex items-center gap-1 text-accent hover:underline"
          >
            <Crosshair className="size-3.5" /> Show on map
          </button>
        </footer>
      ) : null}
    </article>
  );
}

export function Stat({ label, ...stat }: Props<"Stat">) {
  return (
    <div className={shell}>
      <p className="mb-1.5 text-[12px] font-medium text-muted">{label}</p>
      <StatBody stat={stat} />
    </div>
  );
}

export function Chart({ chart, data, ...rest }: Props<"Chart">) {
  if (chart) return <ChartArtifact id={chart} className={shell} />;
  const parsed = parseSpec(rest);
  const rows = normalizeData(data ?? []);
  if ("error" in parsed || !rows) {
    return (
      <p className="text-[12px] text-danger">
        This chart can’t be drawn: {"error" in parsed ? parsed.error : "no rows"}.
      </p>
    );
  }
  return <ChartFrame spec={parsed.spec} data={rows} height={220} className={shell} />;
}

export function ThemeQuote({ quote, theme, source, place }: Props<"ThemeQuote">) {
  const { mask } = useShell();
  return (
    <blockquote className={cn(shell, "border-l-2 border-l-accent/60")}>
      <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-accent-strong">
        <Quote className="size-3.5" /> {theme}
      </p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink italic">“{maskText(quote, mask)}”</p>
      {source || place ? (
        <footer className="mt-1 text-[11.5px] text-subtle">{[place, source].filter(Boolean).join(" · ")}</footer>
      ) : null}
    </blockquote>
  );
}

const FLAG = {
  info: { icon: Info, tone: "border-accent-2/30 bg-accent-2-soft text-accent-2" },
  caution: { icon: AlertTriangle, tone: "border-warning/30 bg-warning-soft text-warning" },
  stop: { icon: OctagonAlert, tone: "border-danger/30 bg-danger-soft text-danger" },
} as const;

export function ComplianceFlag({ level, title, detail }: Props<"ComplianceFlag">) {
  const { icon: Icon, tone } = FLAG[level];
  return (
    <aside role={level === "stop" ? "alert" : "note"} className={cn("flex gap-2 rounded-xl border p-2.5", tone)}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="text-[12.5px] font-semibold">{title}</p>
        {detail ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{detail}</p> : null}
      </div>
    </aside>
  );
}

export function Sources({ sources }: Props<"Sources">) {
  return <SourceChips sources={sources} />;
}

export function DriverBreakdown({ zcta, top, note }: Props<"DriverBreakdown">) {
  const focus = useFocusStage();
  const summary = focus?.summary;
  if (!summary) return <NotOnMap what="Driver model" note={note ?? "Fit the driver model first."} />;
  return (
    <article className={shell} aria-label={zcta ? `Why ZIP ${zcta}` : "The driver model"}>
      <h4 className="text-[13px] font-semibold text-ink">
        {zcta ? `What moves ZIP ${zcta}` : "Why the brand resonates where it does"}
      </h4>
      {note ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{note}</p> : null}
      <div className="mt-2">
        {zcta ? <AreaWhy zcta={zcta} top={top ?? 6} /> : <DriverBreakdownBody summary={summary} top={top ?? 6} />}
      </div>
    </article>
  );
}

export function ChannelMix({ zcta, note }: Props<"ChannelMix">) {
  const focus = useFocusStage();
  if (!focus?.allocation || !focus.focus) return <NotOnMap what="Channel plan" note={note ?? "Plan channels first."} />;
  const names = new Map(focus.focus.areas.map((a) => [a.zcta, a.name] as const));
  const rows = mixRows(
    focus.curves,
    focus.allocation,
    names,
    focus.focus.areas.map((a) => a.zcta),
  ).filter((r) => !zcta || r.zcta === zcta);
  return (
    <article className={shell} aria-label="Channel mix">
      <header className="flex items-baseline gap-2">
        <h4 className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
          {zcta ? `Channel mix · ${names.get(zcta) ?? zcta}` : "Channel mix by focus area"}
        </h4>
        <Badge tone={focus.budgetSource === "user" ? "neutral" : "accent"}>
          {usd(focus.budget ?? 0)}
          {focus.budgetSource === "user" ? " · yours" : ""}
        </Badge>
      </header>
      {note ? <p className="mt-0.5 text-[12px] leading-snug text-muted">{note}</p> : null}
      <div className="mt-2">
        {rows.length ? <MixBars rows={rows} /> : <p className="text-[12px] text-subtle">Not a focus area.</p>}
      </div>
      <button type="button" onClick={focus.openBoard} className="mt-2 text-[12px] text-accent hover:underline">
        Change the budget on the Focus board
      </button>
    </article>
  );
}
