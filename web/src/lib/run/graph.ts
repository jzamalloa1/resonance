import type { Edge, Node } from "@xyflow/react";
import { agentColor, agentName } from "./agents";
import type { LeadCall } from "./derive";
import type { Lane } from "./lanes";
import { toolLabel } from "./tools";

export type Status = "idle" | "running" | "done";

export interface CardData extends Record<string, unknown> {
  kind: "question" | "lead" | "agent" | "tools" | "sandbox";
  title: string;
  subtitle?: string;
  status: Status;
  color?: string;
}

const COL = 250;
const ROW = 92;

/**
 * The run as a graph, left to right: the question, the lead, the lead's own
 * tools and each subagent it delegated to, each subagent's tools, and the
 * sandbox where code ran. A pure function of the conversation, so it
 * rebuilds on every update and replays from saved history.
 */
export function buildGraph(
  question: string,
  running: boolean,
  calls: LeadCall[],
  lanes: Lane[],
  /** Live progress by delegation id: a working subagent shows its current step. */
  progress: Record<string, { step?: string; detail?: string | null; pct?: number | null }> = {},
) {
  const nodes: Node<CardData>[] = [];
  const edges: Edge[] = [];
  const column: Node<CardData>[][] = [[], [], [], [], []];
  const add = (col: number, id: string, data: CardData) => {
    const n: Node<CardData> = { id, type: "card", position: { x: col * COL, y: 0 }, data };
    column[col].push(n);
    nodes.push(n);
  };
  const link = (from: string, to: string, live: boolean) =>
    edges.push({
      id: `${from}->${to}`,
      source: from,
      target: to,
      animated: live,
      style: { stroke: live ? "var(--rs-accent-2)" : "var(--rs-border-strong)", strokeWidth: 1.5 },
    });

  add(0, "q", { kind: "question", title: "Question", subtitle: question, status: "done" });
  add(1, "lead", {
    kind: "lead",
    title: "Resonance (lead)",
    subtitle: running ? "planning & delegating" : "idle",
    status: running ? "running" : "done",
  });
  link("q", "lead", running);

  let sandboxLive: boolean | null = null;
  const groups = new Map<string, { n: number; open: number }>();
  for (const c of calls) {
    if (c.tool === "task") continue;
    const g = groups.get(c.tool) ?? { n: 0, open: 0 };
    g.n += 1;
    if (!c.done) g.open += 1;
    groups.set(c.tool, g);
  }
  for (const [tool, g] of groups) {
    const id = `lead-tool-${tool}`;
    add(2, id, {
      kind: "tools",
      title: toolLabel(tool),
      subtitle: `${g.n} call${g.n > 1 ? "s" : ""}`,
      status: g.open ? "running" : "done",
    });
    link("lead", id, g.open > 0);
    if (tool === "execute") sandboxLive = (sandboxLive ?? false) || g.open > 0;
  }

  for (const lane of lanes) {
    const id = `agent-${lane.taskId}`;
    const live = lane.status !== "done";
    add(2, id, {
      kind: "agent",
      title: agentName(lane.subagentType),
      subtitle: liveStep(lane, progress) ?? lane.description,
      status: lane.status === "done" ? "done" : lane.status === "working" ? "running" : "idle",
      color: agentColor(lane.subagentType),
    });
    link("lead", id, live);
    const byTool = new Map<string, { n: number; open: number }>();
    for (const s of lane.steps) {
      const g = byTool.get(s.tool) ?? { n: 0, open: 0 };
      g.n += 1;
      if (!s.done) g.open += 1;
      byTool.set(s.tool, g);
    }
    for (const [tool, g] of byTool) {
      const tid = `${id}-${tool}`;
      add(3, tid, {
        kind: "tools",
        title: toolLabel(tool),
        subtitle: `${g.n} call${g.n > 1 ? "s" : ""}`,
        status: g.open ? "running" : "done",
        color: agentColor(lane.subagentType),
      });
      link(id, tid, g.open > 0);
      if (tool === "execute") {
        sandboxLive = (sandboxLive ?? false) || g.open > 0;
        edges.push({
          id: `${tid}->sandbox`,
          source: tid,
          target: "sandbox",
          animated: g.open > 0,
          style: { stroke: "var(--rs-border-strong)", strokeWidth: 1.5 },
        });
      }
    }
  }
  if (sandboxLive !== null) {
    add(4, "sandbox", {
      kind: "sandbox",
      title: "Sandbox",
      subtitle: "LangSmith VM · Python",
      status: sandboxLive ? "running" : "done",
      color: "var(--rs-series-4)",
    });
    if (groups.has("execute")) link("lead-tool-execute", "sandbox", Boolean(groups.get("execute")?.open));
  }

  // Stack each column around a shared centre line.
  for (const col of column) {
    col.forEach((n, i) => {
      n.position.y = (i - (col.length - 1) / 2) * ROW;
    });
  }
  return { nodes, edges };
}

function liveStep(
  lane: Lane,
  progress: Record<string, { step?: string; detail?: string | null; pct?: number | null }>,
): string | undefined {
  const p = progress[lane.taskId];
  if (lane.status === "done" || !p?.step || p.step === "done") return undefined;
  return [p.step, p.detail].filter(Boolean).join(" · ");
}
