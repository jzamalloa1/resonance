"use client";

import {
  AlertTriangle,
  CheckCircle2,
  Fingerprint,
  Info,
  Moon,
  OctagonAlert,
  Plus,
  Rabbit,
  Sparkles,
  Sun,
  Telescope,
} from "lucide-react";
import { useState } from "react";
import { LogoMark, Wordmark } from "@/components/brand/logo";
import { ChartFrame } from "@/components/charts/chart-frame";
import { ToolCard } from "@/components/explore/chat-cards";
import { ProgressRing } from "@/components/mission/plan-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SAMPLES } from "@/lib/charts/samples";
import { agentColor, agentName } from "@/lib/run/agents";
import { applyTheme } from "@/lib/theme";

function Block({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="mb-1 text-[11.5px] font-semibold tracking-[0.12em] text-accent-2 uppercase">{title}</h2>
      {note ? (
        <p className="mb-4 max-w-3xl text-[13px] leading-relaxed text-muted">{note}</p>
      ) : (
        <div className="mb-4" />
      )}
      {children}
    </section>
  );
}

function Swatch({ name, token, light }: { name: string; token: string; light?: boolean }) {
  return (
    <div className="min-w-0">
      <div
        className="h-14 rounded-xl border border-line"
        style={{ background: `var(${token})`, boxShadow: light ? "inset 0 0 0 1px var(--rs-border)" : undefined }}
      />
      <p className="mt-1.5 truncate text-[12px] font-medium text-ink">{name}</p>
      <p className="truncate font-mono text-[10.5px] text-subtle">{token}</p>
    </div>
  );
}

const SERIES = ["violet", "orange", "aqua", "yellow", "magenta", "green", "blue", "red"];
const RAMP_STEPS = [100, 200, 300, 400, 500, 600, 700];

export function Styleboard() {
  const [seg, setSeg] = useState<"quick" | "deep">("deep");
  const [on, setOn] = useState(true);
  return (
    <div>
      <div className="mb-8 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => applyTheme("dark")}>
          <Moon /> View dark
        </Button>
        <Button size="sm" variant="outline" onClick={() => applyTheme("light")}>
          <Sun /> View light
        </Button>
      </div>

      <Block
        title="Brand"
        note="The mark: a source and three widening arcs, a signal spreading from where the drug resonates. Aurora runs violet → indigo → cyan."
      >
        <div className="relative overflow-hidden rounded-panel border border-line bg-bg-elevated p-8">
          <div className="aurora-backdrop">
            <span />
          </div>
          <div className="relative flex flex-wrap items-center gap-10">
            <LogoMark className="size-20" />
            <div>
              <Wordmark className="[&_span]:text-[22px] [&_svg]:size-9" />
              <p className="mt-4 text-[40px] leading-[1.05] font-semibold tracking-[-0.035em]">
                Find where your brand <span className="text-aurora">resonates</span> next.
              </p>
            </div>
          </div>
          <div className="bg-aurora relative mt-8 h-2 rounded-full" />
        </div>
      </Block>

      <Block
        title="Surfaces & ink"
        note="Dark-first: near-black blue base, frosted glass panels with a 1px top highlight. Text in three steps; series colors never color text."
      >
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
          <Swatch name="Base" token="--rs-bg" />
          <Swatch name="Elevated" token="--rs-bg-elevated" />
          <Swatch name="Panel solid" token="--rs-panel-solid" />
          <Swatch name="Hover" token="--rs-hover" />
          <Swatch name="Border" token="--rs-border-strong" />
          <Swatch name="Grid" token="--rs-grid" />
        </div>
        <div className="mt-4 flex flex-wrap gap-8 text-[15px]">
          <span className="text-ink">Ink — primary</span>
          <span className="text-muted">Muted — secondary</span>
          <span className="text-subtle">Subtle — labels, axes</span>
        </div>
      </Block>

      <Block
        title="Brand & status"
        note="Status colors are reserved for state and always travel with an icon and a label."
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <Swatch name="Accent" token="--rs-accent" />
          <Swatch name="Accent 2" token="--rs-accent-2" />
          <Swatch name="Good" token="--rs-good" />
          <Swatch name="Warning" token="--rs-warning" />
          <Swatch name="Danger" token="--rs-danger" />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge tone="good">
            <CheckCircle2 /> On label
          </Badge>
          <Badge tone="warning">
            <AlertTriangle /> Small cell (&lt;11)
          </Badge>
          <Badge tone="danger">
            <OctagonAlert /> PHI blocked
          </Badge>
          <Badge tone="accent">
            <Sparkles /> Agent
          </Badge>
          <Badge tone="cyan">
            <Info /> Synthetic data
          </Badge>
          <Badge tone="outline">CMS Part D · 2024</Badge>
        </div>
      </Block>

      <Block
        title="Data palette — categorical"
        note="Fixed order, never cycled; each subagent keeps one slot. Validated with the data-viz checker: adjacent colorblind separation ΔE ≥ 9.1 (light) and ≥ 8.4 (dark), normal-vision ≥ 19; the first three also pass all-pairs, so they're the ones used together on maps."
      >
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
          {SERIES.map((name, i) => (
            <div key={name}>
              <div className="h-14 rounded-xl" style={{ background: `var(--rs-series-${i + 1})` }} />
              <p className="mt-1.5 text-[12px] font-medium text-ink">
                {i + 1} · {name}
              </p>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            "epidemiologist",
            "hcp-scout",
            "access-analyst",
            "outcomes-analyst",
            "insights-miner",
            "data-steward",
            "writer",
            "region-scanner",
          ].map((a) => (
            <span
              key={a}
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-hover px-2.5 py-1 text-[12px] text-ink"
            >
              <span className="size-2 rounded-full" style={{ background: agentColor(a) }} />
              {agentName(a)}
            </span>
          ))}
        </div>
      </Block>

      <Block
        title="Map ramps — sequential & diverging"
        note="Single-hue OKLCH ramps with monotonic lightness. Resonance index = violet; opportunity gap = orange ↔ neutral ↔ cyan. On the dark map the scale runs dark → light so magnitude reads as glow."
      >
        {(["violet", "cyan", "orange"] as const).map((hue) => (
          <div key={hue} className="mb-2 flex items-center gap-3">
            <span className="w-14 text-[12px] text-muted">{hue}</span>
            <div className="flex h-8 flex-1 overflow-hidden rounded-lg">
              {RAMP_STEPS.map((s) => (
                <div key={s} className="flex-1" style={{ background: `var(--rs-${hue}-${s})` }} title={`${hue}-${s}`} />
              ))}
            </div>
          </div>
        ))}
        <div className="flex items-center gap-3">
          <span className="w-14 text-[12px] text-muted">gap</span>
          <div className="flex h-8 flex-1 overflow-hidden rounded-lg">
            {[600, 500, 400, 300].map((s) => (
              <div key={`o${s}`} className="flex-1" style={{ background: `var(--rs-orange-${s})` }} />
            ))}
            <div className="flex-1" style={{ background: "var(--rs-neutral-mid)" }} />
            {[300, 400, 500, 600].map((s) => (
              <div key={`c${s}`} className="flex-1" style={{ background: `var(--rs-cyan-${s})` }} />
            ))}
          </div>
        </div>
        <div className="mt-1.5 flex justify-between pl-[68px] text-[11px] text-subtle">
          <span>reaching beyond need</span>
          <span>balanced</span>
          <span>under-served opportunity</span>
        </div>
      </Block>

      <Block
        title="Charts"
        note="One example of every ChartSpec kind, drawn by ECharts from the tokens above: the agent's charts in the chat, dashboard tiles and the Explore quadrant all come from here. Each has a table view; the quadrant brushes (drag a box) and so do the parallel axes (drag along one)."
      >
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {SAMPLES.map((s) => (
            <Panel key={s.spec.title} className="p-4">
              <SampleChart sample={s} />
            </Panel>
          ))}
        </div>
      </Block>

      <Block
        title="Type"
        note="Geist Sans for everything, Geist Mono for code, ids and file paths. Tight tracking on display sizes; tabular figures only where columns align."
      >
        <div className="space-y-3">
          <p className="text-[44px] leading-none font-semibold tracking-[-0.035em]">Display 44</p>
          <p className="text-[26px] font-semibold tracking-[-0.025em]">Page title 26</p>
          <p className="text-[15px] font-semibold tracking-tight">Section 15 semibold</p>
          <p className="text-[14px] text-muted">
            Body 14 — Resonance tracks diabetes prevalence at 45–64, endocrinologist density and GLP-1 class openness.
          </p>
          <p className="text-[12.5px] text-subtle">Caption 12.5 — CDC PLACES 2025 · ZCTA</p>
          <p className="font-mono text-[12px] text-muted">/workspace/out/opportunity.parquet · 48201</p>
        </div>
      </Block>

      <Block title="Controls">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary">
            <Sparkles /> Ask Resonance
          </Button>
          <Button variant="secondary">
            <Plus /> New analysis
          </Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Remove</Button>
          <Button variant="link">Link</Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <Segmented
            aria-label="Depth"
            value={seg}
            onChange={setSeg}
            options={[
              {
                value: "quick",
                label: (
                  <>
                    <Rabbit />
                    Quick
                  </>
                ),
              },
              {
                value: "deep",
                label: (
                  <>
                    <Telescope />
                    Deep
                  </>
                ),
              },
            ]}
          />
          <Switch checked={on} onCheckedChange={setOn} aria-label="Demo mask" />
          <span className="text-[13px] text-muted">Demo mask</span>
          <Kbd>⌘K</Kbd>
          <Tabs defaultValue="graph">
            <TabsList>
              <TabsTrigger value="graph">Graph</TabsTrigger>
              <TabsTrigger value="lanes">Lanes</TabsTrigger>
              <TabsTrigger value="plan">Plan</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <div className="mt-4 grid max-w-md gap-1.5">
          <Label htmlFor="sb-email">Email</Label>
          <Input id="sb-email" placeholder="you@company.com" />
        </div>
      </Block>

      <Block
        title="Glass & Run Theater"
        note="Panels float over the map with blur; live work pulses in cyan; every lane wears its subagent's color."
      >
        <div className="relative overflow-hidden rounded-panel border border-line bg-bg-elevated p-6">
          <div className="aurora-backdrop">
            <span />
          </div>
          <div className="relative grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel strong>
              <PanelHeader title="Lanes" actions={<Badge tone="cyan">3 working</Badge>} />
              <div className="space-y-2 p-3">
                {[
                  ["epidemiologist", "PLACES + ACS joined to 1,935 Texas ZCTAs", 0.8],
                  ["hcp-scout", "Part D: page 7/12 · 41k claims", 0.58],
                  ["access-analyst", "Drive-time isochrones to endocrinologists", 0.3],
                ].map(([a, d, p]) => (
                  <div key={a as string} className="rounded-xl border border-line bg-hover/60 px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="h-8 w-1 rounded-full" style={{ background: agentColor(a as string) }} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-semibold">{agentName(a as string)}</p>
                        <p className="truncate text-[12px] text-muted">{d}</p>
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-hover">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${(p as number) * 100}%`, background: agentColor(a as string) }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel strong>
              <PanelHeader title="In the chat" />
              <div className="space-y-1 p-3">
                <ToolCard name="write_todos" args={{ todos: [1, 2, 3, 4, 5] }} status="complete" result="Plan saved" />
                <ToolCard
                  name="task"
                  args={{
                    subagent_type: "epidemiologist",
                    description: "Profile T2D burden and insurance gaps by ZCTA across Texas",
                  }}
                  status="inProgress"
                />
                <ToolCard
                  name="execute"
                  args={{ command: "python scripts/drivers.py --target nbrx_index" }}
                  status="inProgress"
                />
                <div className="flex items-center gap-4 pt-3">
                  <ProgressRing value={0.6} label="3/5" size={64} />
                  <div className="text-[12.5px] text-muted">
                    <p className="font-medium text-ink">Plan</p>
                    <p>
                      <span className="shimmer font-medium">Fitting the driver model…</span>
                    </p>
                  </div>
                </div>
              </div>
            </Panel>
          </div>
          <div className="relative mt-4 flex items-center gap-3">
            <Button variant="primary" size="lg">
              <Fingerprint /> Sign in with a passkey
            </Button>
          </div>
        </div>
      </Block>
    </div>
  );
}

/** One chart sample; the brushable ones keep their own selection, as the map would. */
function SampleChart({ sample }: { sample: (typeof SAMPLES)[number] }) {
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null);
  const { spec, data } = sample;
  const brushable = spec.kind === "quadrant" || spec.kind === "parallel";
  return (
    <ChartFrame
      spec={spec}
      data={data}
      height={brushable ? 320 : 260}
      brush={spec.kind === "quadrant" ? "rect" : null}
      selected={brushable ? selected : null}
      onBrush={brushable ? (keys) => setSelected(keys ? new Set(keys) : null) : undefined}
    />
  );
}
