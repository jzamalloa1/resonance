"use client";

import { ChevronLeft, Layers, Loader2, MapPin, ScanSearch, Sparkles } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useState } from "react";
import { type DatasetView, loadDemoPack, summarize } from "@/components/data-room/upload";
import { FocusBoard } from "@/components/focus/focus-board";
import { HowMade } from "@/components/mission/how-made";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toaster";
import { useResource } from "@/lib/geo/data";
import { percentileClasses, sequentialClasses } from "@/lib/geo/ramps";
import { useMapStage } from "@/lib/geo/stage";
import { hasColumn } from "@/lib/geo/types";
import { useFocusStage } from "@/lib/plan/stage";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { AreaBrief } from "./area-brief";
import { Inspector } from "./inspector";
import { Legend } from "./legend";
import { Weights } from "./weights";

/** Desktop width of the panel; the map pads its camera by it. */
export const PANEL_WIDTH = 320;

const START =
  "Load the Velarin demo pack from my data room, map its files, and show me on the map where Velarin resonates in Texas.";

function Backdrop() {
  const stage = useMapStage();
  const counties = useResource<GeoJSON.FeatureCollection>("/api/geo/counties").data;
  if (!counties) return null;
  const values = counties.features.map((f) => (f.properties?.diabetes_pct as number | null) ?? null);
  return (
    <Legend
      title="US counties · diagnosed diabetes, % of adults"
      classes={sequentialClasses(values, stage.theme, "%")}
      unit="%"
      note="CDC PLACES 2025 (county). Faint behind a state once it is analyzed."
    />
  );
}

/** The demo pack in the user's data room (loaded through the PHI shield if it isn't yet), then the first ask. */
async function startDemo(ask: (text: string) => void) {
  const res = await fetch("/api/datasets");
  if (!res.ok) throw new Error(`Couldn't read your data room (${res.status})`);
  const { datasets } = (await res.json()) as { datasets: DatasetView[] };
  if (!datasets.some((d) => d.source === "demo")) {
    const results = await loadDemoPack();
    toast.success("The Velarin demo pack is in your data room", { description: summarize(results) });
  }
  ask(START);
}

function EmptyState() {
  const shell = useShell();
  const [busy, setBusy] = useState(false);
  const start = () => {
    setBusy(true);
    startDemo(shell.ask)
      .catch((e: Error) => toast.error("Couldn't start the demo", { description: e.message }))
      .finally(() => setBusy(false));
  };
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-ink">Nothing on the map yet</p>
        <p className="text-[12px] leading-relaxed text-muted">
          Ask about a state and the agent builds the map: diabetes burden, access and prescribers for every ZIP area,
          and where your brand resonates. Then click an area to inspect it, or weigh what matters and re-score it here.
        </p>
      </div>
      <button
        type="button"
        onClick={start}
        disabled={busy}
        className="flex w-full items-center gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3 py-2 text-left text-[12.5px] text-ink transition-colors hover:border-accent/60 disabled:opacity-70"
      >
        {busy ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-accent" />
        ) : (
          <Sparkles className="size-4 shrink-0 text-accent" />
        )}
        {busy ? "Loading the demo pack…" : "Map Velarin in Texas with the demo pack"}
      </button>
      <Backdrop />
    </div>
  );
}

function LayersTab() {
  const stage = useMapStage();
  const shown = stage.shown;
  const pointsLayer = stage.layers.find((l) => l.kind === "points");
  const brand = stage.features?.meta.brand as { brand?: string; period?: string[] } | null | undefined;
  const scored = stage.features?.data.data.length ?? 0;

  return (
    <div className="space-y-4">
      <fieldset className="space-y-1">
        <legend className="mb-1 text-[10.5px] font-medium tracking-wide text-subtle uppercase">
          Color ZIP areas by
        </legend>
        {stage.areaLayers.map((layer) => {
          const on = shown?.layer.id === layer.id;
          return (
            <label
              key={layer.id}
              className={cn(
                "flex cursor-pointer items-start gap-2.5 rounded-lg border px-2.5 py-2 transition-colors",
                on ? "border-accent/45 bg-accent-soft" : "border-transparent hover:bg-hover",
              )}
            >
              <input
                type="radio"
                name="area-layer"
                checked={on}
                onChange={() => stage.setShown(layer.id)}
                className="mt-0.5 accent-[var(--rs-accent)]"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-medium text-ink">{layer.title}</span>
                {layer.description ? (
                  <span className="block text-[11px] leading-snug text-subtle">{layer.description}</span>
                ) : null}
                {layer.artifact ? <HowMade artifact={layer.artifact} variant="link" className="mt-1" /> : null}
              </span>
            </label>
          );
        })}
      </fieldset>

      {pointsLayer ? (
        <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 hover:bg-hover">
          <MapPin className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-medium text-ink">{pointsLayer.title}</span>
            <span className="block text-[11px] text-subtle">
              {(stage.points?.data.data.length ?? 0).toLocaleString()} prescribers, sized by class claims
              {stage.points?.data.columns.includes("brand_share")
                ? "; brighter violet = higher brand share, gray = under 11 or no data"
                : ""}
            </span>
            {pointsLayer.artifact ? <HowMade artifact={pointsLayer.artifact} variant="link" className="mt-1" /> : null}
          </span>
          <Switch checked={stage.pointsOn} onCheckedChange={stage.setPointsOn} aria-label="Show prescribers" />
        </div>
      ) : null}

      {hasColumn(stage.features, "resonance_index") ? (
        <button
          type="button"
          aria-pressed={stage.lensOpen}
          onClick={() => stage.setLensOpen(!stage.lensOpen)}
          className={cn(
            "flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors",
            stage.lensOpen ? "border-accent/45 bg-accent-soft" : "border-line hover:bg-hover",
          )}
        >
          <ScanSearch className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block text-[12.5px] font-medium text-ink">Need × resonance quadrant</span>
            <span className="block text-[11px] text-subtle">Brush high-need areas where the brand isn’t landing</span>
          </span>
        </button>
      ) : null}

      {shown ? (
        <Legend
          title={
            shown.layer.kind === "score"
              ? "Opportunity, percentile among the state's ZIP areas"
              : `${shown.layer.title}${shown.layer.unit ? ` · ${shown.layer.unit}` : ""}`
          }
          classes={shown.layer.kind === "score" ? percentileClasses(stage.theme) : shown.classes}
          unit={shown.layer.kind === "score" ? "" : (shown.layer.unit ?? "")}
          note={`${scored.toLocaleString()} ZIP areas with 300+ adults are scored; blank areas are smaller, suppressed (under 11) or missing.${
            brand?.period ? ` Brand data ${brand.period[0]} to ${brand.period[1]}.` : ""
          }`}
        />
      ) : null}

      <ConstraintsNote />
      {shown?.layer.kind === "score" ? <Weights /> : null}
      {shown && shown.layer.kind !== "score" && stage.areaLayers.some((l) => l.kind === "score") ? (
        <button
          type="button"
          onClick={() => stage.setShown("opportunity")}
          className="text-[12px] text-accent hover:underline"
        >
          Weigh the Opportunity score →
        </button>
      ) : null}
    </div>
  );
}

/** Hard constraints from the user's memories: what they rule out, with the hatch as the key. */
function ConstraintsNote() {
  const stage = useMapStage();
  const { applied, untestable } = stage.constraints;
  if (!applied.length) return null;
  const n = stage.excluded.size;
  return (
    <div className="rounded-lg border border-line px-2.5 py-2">
      <p className="flex items-center gap-2 text-[12px] font-medium text-ink">
        <span
          aria-hidden
          className="size-3.5 shrink-0 rounded-[3px] border border-line-strong"
          style={{
            backgroundImage: "repeating-linear-gradient(135deg, var(--rs-text-subtle) 0 1px, transparent 1px 4px)",
          }}
        />
        {n.toLocaleString()} {n === 1 ? "area" : "areas"} ruled out by your constraints
      </p>
      <ul className="mt-1 space-y-0.5 pl-5.5 text-[11px] leading-snug text-subtle">
        {applied.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
        {untestable.map((rule) => (
          <li key={rule} className="text-warning">
            Can’t test here: {rule}
          </li>
        ))}
      </ul>
      <Link href="/memories" className="mt-1 ml-5.5 inline-block text-[11px] text-accent hover:underline">
        Manage in Memories
      </Link>
    </div>
  );
}

/**
 * The map's glass panel: Layers (what's colored, the legend, the weights),
 * Area (the agent's brief, if it wrote one, and the inspector) and Focus (the Focus board: proposals to approve, the
 * approved focus and its plan). A column on the left from md up; a bottom
 * sheet on phones. Folds to a button.
 */
export function MapPanel({ bottom }: { bottom: number }) {
  const stage = useMapStage();
  const focus = useFocusStage();
  const { chatOpen } = useShell();
  const hasMap = !!stage.map?.features;
  const waiting = !!focus?.pending;

  return (
    <>
      <AnimatePresence>
        {stage.panelOpen ? (
          <motion.section
            aria-label="Map layers and area"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ type: "spring", stiffness: 380, damping: 34 }}
            style={{ "--panel-bottom": `${bottom}px` } as React.CSSProperties}
            className={cn(
              // Phones: a sheet over the Ask button, out of the way while the chat is open.
              "glass-strong absolute right-3 bottom-[84px] left-3 z-[21] flex max-h-[62dvh] flex-col overflow-hidden rounded-2xl md:top-[64px] md:right-auto md:bottom-auto md:z-10 md:w-[320px] md:max-h-[calc(100%-76px-var(--panel-bottom))]",
              chatOpen && "max-md:hidden",
            )}
          >
            <header className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
              <Layers className="size-4 text-subtle" />
              <h2 className="text-[13px] font-semibold tracking-tight">Map</h2>
              {stage.map?.state ? (
                <span className="rounded-full bg-hover px-2 py-0.5 text-[11px] text-muted">{stage.map.state}</span>
              ) : null}
              {stage.loading ? <Loader2 className="size-3.5 animate-spin text-subtle" /> : null}
              {hasMap ? (
                <div role="tablist" className="ml-auto flex rounded-lg bg-hover p-0.5 text-[11.5px]">
                  {(["layers", "area", "focus"] as const).map((t) => (
                    <button
                      key={t}
                      role="tab"
                      type="button"
                      aria-selected={stage.tab === t}
                      onClick={() => stage.setTab(t)}
                      className={cn(
                        "relative rounded-md px-2 py-0.5 capitalize transition-colors",
                        stage.tab === t ? "bg-bg-elevated text-ink shadow-sm" : "text-muted hover:text-ink",
                      )}
                    >
                      {t}
                      {t === "focus" && waiting ? (
                        <span
                          className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-accent ring-2 ring-[var(--rs-panel-solid)]"
                          title="A proposal is waiting for you"
                        />
                      ) : null}
                    </button>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                aria-label="Fold the map panel"
                onClick={() => stage.setPanelOpen(false)}
                className={cn(
                  "grid size-7 place-items-center rounded-md text-subtle hover:bg-hover hover:text-ink",
                  !hasMap && "ml-auto",
                )}
              >
                <ChevronLeft className="size-4 max-md:rotate-[-90deg]" />
              </button>
            </header>
            <div data-panel-body className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              {stage.error ? (
                <p className="mb-3 text-[12px] text-danger">Couldn’t load the map data: {stage.error}</p>
              ) : null}
              {!hasMap ? (
                <EmptyState />
              ) : stage.tab === "area" ? (
                <>
                  <AreaBrief />
                  <Inspector />
                </>
              ) : stage.tab === "focus" ? (
                <FocusBoard />
              ) : (
                <LayersTab />
              )}
            </div>
          </motion.section>
        ) : null}
      </AnimatePresence>
      {!stage.panelOpen ? (
        <button
          type="button"
          onClick={() => stage.setPanelOpen(true)}
          className="glass-strong absolute bottom-[84px] left-3 z-10 flex h-9 items-center gap-2 rounded-xl px-3 text-[12.5px] font-medium text-ink shadow-md md:top-[64px] md:bottom-auto"
        >
          <Layers className="size-4 text-accent" />
          {waiting ? "Focus areas to review" : stage.selected ? `Map · ZIP ${stage.selected}` : "Map layers"}
          {waiting ? <span className="size-2 rounded-full bg-accent" aria-hidden /> : null}
        </button>
      ) : null}
    </>
  );
}
