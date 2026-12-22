"use client";

import { Check, Crosshair, Download, Loader2, Sparkles, Target, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ordinal } from "@/lib/charts/format";
import { useMapStage } from "@/lib/geo/stage";
import { type Artifact, cell } from "@/lib/geo/types";
import { maskName } from "@/lib/mask";
import { useFocusStage } from "@/lib/plan/stage";
import { useShell } from "@/lib/shell";
import { cn } from "@/lib/utils";
import { DriverBreakdownBody } from "./driver-breakdown";
import { PlanView } from "./plan-view";

/**
 * The Focus board (the map panel's third tab): the agent's proposed focus
 * areas and prescribers next to their data, for the user to trim and approve
 * or reject; then the approved focus, its channel plan and the target list.
 */

const ASK_PROPOSE =
  "Propose focus areas for our outreach: whitespace areas that look like where Velarin resonates, within my constraints, with the prescribers to reach in each.";
const ASK_DRIVERS =
  "Why does Velarin resonate where it does? Fit the driver model and show me the untapped potential on the map.";
const ASK_PLAN =
  "Plan the channel mix for the approved focus areas with a $750k annual budget, using my data room files (HCP activity, the DTC campaign, weekly NBRx and hub data).";
const ASK_EXPORT =
  "Export the prescriber target list for the approved focus areas, with rep calls from my HCP activity file.";

function rowIndex(artifact: Artifact | null | undefined, key: string, id: string): number {
  if (!artifact) return -1;
  const i = artifact.data.columns.indexOf(key);
  return i < 0 ? -1 : artifact.data.data.findIndex((r) => String(r[i]) === id);
}

/** An area's numbers from the map's features and the driver model (never the model's words). */
function useAreaFacts() {
  const map = useMapStage();
  const focus = useFocusStage();
  return useMemo(() => {
    const drivers = focus?.drivers;
    return (zcta: string) => {
      const row = map.rowOf.get(zcta);
      const f = map.features;
      const d = rowIndex(drivers, "zcta", zcta);
      const get = (key: string) => (row !== undefined && f ? cell(f, row, key) : undefined);
      const fromModel = (key: string) => (d >= 0 && drivers ? cell(drivers, d, key) : undefined);
      return {
        county: String(get("county_name") ?? ""),
        diabetic: get("diabetic_adults") as number | null | undefined,
        resonance: get("resonance_index") as number | null | undefined,
        expected: fromModel("expected_index") as number | null | undefined,
        untapped: fromModel("untapped_nbrx") as number | null | undefined,
        lookalike: fromModel("lookalike_pct") as number | null | undefined,
        opportunity: map.opportunity.get(zcta),
        excluded: map.excluded.get(zcta),
        known: row !== undefined,
      };
    };
  }, [map.rowOf, map.features, map.opportunity, map.excluded, focus?.drivers]);
}

function Facts({ zcta }: { zcta: string }) {
  const facts = useAreaFacts()(zcta);
  const items: [string, string][] = [];
  if (typeof facts.untapped === "number") items.push(["Untapped", `${Math.round(facts.untapped)} NBRx/yr`]);
  if (typeof facts.expected === "number")
    items.push([
      "Expected vs actual",
      `${Math.round(facts.expected)} vs ${typeof facts.resonance === "number" ? Math.round(facts.resonance) : "<11"}`,
    ]);
  if (typeof facts.lookalike === "number") items.push(["Look-alike", ordinal(facts.lookalike)]);
  if (facts.opportunity !== undefined) items.push(["Opportunity", ordinal(facts.opportunity)]);
  if (typeof facts.diabetic === "number")
    items.push(["Adults w/ diabetes", Math.round(facts.diabetic).toLocaleString()]);
  return (
    <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="truncate text-[10.5px] text-subtle">{k}</dt>
          <dd className="text-[12px] font-medium text-ink tabular-nums">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A prescriber from the map's points, as the mask allows. */
function usePrescriber() {
  const map = useMapStage();
  const shell = useShell();
  return (npi: string) => {
    const p = map.points;
    const i = rowIndex(p, "npi", npi);
    const get = (k: string) => (i >= 0 && p ? cell(p, i, k) : undefined);
    const share = get("brand_share");
    return {
      name: maskName(get("name") as string | undefined, npi, shell.mask),
      specialty: String(get("specialty") ?? ""),
      claims: get("class_claims") as number | undefined,
      share: typeof share === "number" ? share : null,
    };
  };
}

function Proposal() {
  const stage = useFocusStage();
  const map = useMapStage();
  const prescriber = usePrescriber();
  const facts = useAreaFacts();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const p = stage?.pending;
  if (!stage || !p) return null;
  const areas = p.areas ?? [];
  const kept = areas.filter((a) => !stage.dropped.areas.has(a.zcta));
  const keptZ = new Set(kept.map((a) => a.zcta));
  const people = (p.prescribers ?? []).filter((r) => keptZ.has(r.zcta) && !stage.dropped.prescribers.has(r.npi));
  const conflicts = areas.filter((a) => facts(a.zcta).excluded).length;

  return (
    <section aria-label="Proposed focus areas" className="space-y-3">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Target className="size-4 text-accent" />
          <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink">{p.title ?? "Focus areas"}</h3>
          <Badge tone="accent">waiting for you</Badge>
        </div>
        {p.summary ? <p className="text-[12px] leading-snug text-muted">{p.summary}</p> : null}
        <p className="text-[11px] text-subtle">Uncheck what you don’t want, then approve. Numbers come from the map.</p>
      </header>

      {conflicts ? (
        <p className="rounded-lg bg-warning-soft px-2.5 py-1.5 text-[11.5px] text-warning">
          {conflicts} proposed {conflicts === 1 ? "area is" : "areas are"} ruled out by your constraints.
        </p>
      ) : null}

      <ul className="space-y-2">
        {areas.map((a) => {
          const on = !stage.dropped.areas.has(a.zcta);
          const f = facts(a.zcta);
          const mine = (p.prescribers ?? []).filter((r) => r.zcta === a.zcta);
          return (
            <li
              key={a.zcta}
              className={cn(
                "rounded-xl border px-2.5 py-2 transition-opacity",
                on ? "border-line bg-panel-solid/60" : "border-line/60 opacity-55",
                f.excluded && "border-warning/50",
              )}
            >
              <div className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={stage.deciding}
                  onChange={() => stage.toggleArea(a.zcta)}
                  aria-label={`Include ${a.name} (${a.zcta})`}
                  className="mt-1 accent-[var(--rs-accent)]"
                />
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      map.select(a.zcta);
                      map.setTab("focus");
                      map.flyTo([a.zcta], a.name);
                    }}
                    className="flex max-w-full items-baseline gap-1.5 text-left hover:underline"
                  >
                    <span className="truncate text-[12.5px] font-medium text-ink">{a.name}</span>
                    <span className="shrink-0 text-[11px] text-subtle">
                      {a.zcta}
                      {f.county ? ` · ${f.county}` : ""}
                    </span>
                  </button>
                  <p className="text-[11.5px] leading-snug text-muted">{a.why}</p>
                  {f.excluded ? (
                    <p className="mt-0.5 text-[11px] text-warning">Ruled out: {f.excluded.join("; ")}</p>
                  ) : null}
                  {!f.known ? <p className="mt-0.5 text-[11px] text-warning">Not on the current map.</p> : null}
                  <Facts zcta={a.zcta} />
                  {mine.length ? (
                    <ul className="mt-1.5 space-y-0.5 border-t border-line/60 pt-1.5">
                      {mine.map((r) => {
                        const who = prescriber(r.npi);
                        const keep = on && !stage.dropped.prescribers.has(r.npi);
                        return (
                          <li key={r.npi} className="flex items-start gap-1.5 text-[11.5px]">
                            <input
                              type="checkbox"
                              checked={keep}
                              disabled={!on || stage.deciding}
                              onChange={() => stage.togglePrescriber(r.npi)}
                              aria-label={`Include ${who.name}`}
                              className="mt-0.5 accent-[var(--rs-accent)]"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-ink">
                                {who.name}
                                <span className="text-subtle"> · {who.specialty || "prescriber"}</span>
                              </span>
                              <span className="block truncate text-[10.5px] text-subtle">
                                {typeof who.claims === "number"
                                  ? `${Math.round(who.claims).toLocaleString()} class claims · `
                                  : ""}
                                {who.share === null
                                  ? "brand share <11 or none"
                                  : `${(who.share * 100).toFixed(1)}% brand`}
                                {r.why ? ` · ${r.why}` : ""}
                              </span>
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {rejecting ? (
        <div className="space-y-2 rounded-lg border border-line p-2.5">
          <label htmlFor="focus-reject" className="text-[12px] text-ink">
            What should change?
          </label>
          <textarea
            id="focus-reject"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="e.g. Stay out of Houston; favor areas with an endocrinologist nearby."
            className="w-full resize-none rounded-md border border-line bg-transparent px-2 py-1.5 text-[12px] text-ink outline-none focus:border-accent"
          />
          <div className="flex gap-2">
            <Button size="sm" variant="danger" disabled={stage.deciding} onClick={() => stage.reject(reason)}>
              <X /> Reject
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <footer className="sticky bottom-0 -mx-3 space-y-1.5 border-t border-line bg-panel-solid/95 px-3 py-2 backdrop-blur">
          <p className="text-[11px] text-subtle">
            {stage.deciding
              ? "Sent. The agent continues…"
              : `${kept.length} of ${areas.length} areas · ${people.length} prescribers included`}
          </p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              className="flex-1"
              disabled={!kept.length || stage.deciding}
              onClick={stage.approve}
            >
              {stage.deciding ? <Loader2 className="animate-spin" /> : <Check />}
              Approve {kept.length} {kept.length === 1 ? "area" : "areas"}
            </Button>
            <Button size="sm" variant="ghost" disabled={stage.deciding} onClick={() => setRejecting(true)}>
              <X /> Reject
            </Button>
          </div>
        </footer>
      )}
    </section>
  );
}

function Approved() {
  const stage = useFocusStage();
  const map = useMapStage();
  const shell = useShell();
  const prescriber = usePrescriber();
  const focus = stage?.focus;
  if (!stage || !focus) return null;
  return (
    <section aria-label="Approved focus" className="space-y-3">
      <header className="space-y-1">
        <div className="flex items-center gap-2">
          <Target className="size-4 text-accent-2" />
          <h3 className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-ink">{focus.title}</h3>
          <Badge tone="cyan">approved</Badge>
        </div>
        {focus.summary ? <p className="text-[12px] leading-snug text-muted">{focus.summary}</p> : null}
      </header>
      <ul className="space-y-1">
        {focus.areas.map((a) => {
          const people = focus.prescribers.filter((r) => r.zcta === a.zcta);
          return (
            <li key={a.zcta} className="rounded-lg px-1.5 py-1 hover:bg-hover">
              <button
                type="button"
                onClick={() => {
                  map.select(a.zcta);
                  map.setTab("focus");
                  map.flyTo([a.zcta], a.name);
                }}
                className="flex w-full items-baseline gap-1.5 text-left"
              >
                <Crosshair className="size-3 shrink-0 self-center text-subtle" />
                <span className="truncate text-[12.5px] text-ink">{a.name}</span>
                <span className="shrink-0 text-[11px] text-subtle">{a.zcta}</span>
                <span className="ml-auto shrink-0 text-[11px] text-muted tabular-nums">
                  {typeof a.metrics?.untapped_nbrx === "number"
                    ? `${Math.round(a.metrics.untapped_nbrx)} untapped`
                    : ""}
                </span>
              </button>
              {people.length ? (
                <p className="ml-4.5 truncate text-[11px] text-subtle">
                  {people.map((r) => prescriber(r.npi).name).join(", ")}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
      {stage.plan ? (
        <PlanView />
      ) : (
        <Button size="sm" variant="outline" className="w-full" onClick={() => shell.ask(ASK_PLAN)}>
          <Sparkles className="text-accent" /> Plan channels and budget
        </Button>
      )}
      <Button size="sm" variant="ghost" className="w-full" onClick={() => shell.ask(ASK_EXPORT)}>
        <Download /> Export the prescriber target list
      </Button>
    </section>
  );
}

export function FocusBoard() {
  const stage = useFocusStage();
  const shell = useShell();
  if (!stage) return null;
  if (stage.pending) return <Proposal />;
  if (stage.focus) return <Approved />;
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium text-ink">No focus areas yet</p>
        <p className="text-[12px] leading-relaxed text-muted">
          The agent proposes where to focus next: areas whose drivers look like where the brand resonates but where it
          hasn’t landed, with the prescribers to reach. You approve them here, then plan channels and a budget.
        </p>
      </div>
      {stage.summary ? (
        <div className="space-y-2 rounded-xl border border-line px-3 py-2.5">
          <p className="text-[12px] font-medium text-ink">Why it resonates: the driver model</p>
          <DriverBreakdownBody summary={stage.summary} top={5} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => shell.ask(stage.summary ? ASK_PROPOSE : ASK_DRIVERS)}
        className="flex w-full items-center gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3 py-2 text-left text-[12.5px] text-ink transition-colors hover:border-accent/60"
      >
        <Sparkles className="size-4 shrink-0 text-accent" />
        {stage.summary ? "Propose focus areas" : "Explain why it resonates (driver model)"}
      </button>
    </div>
  );
}
