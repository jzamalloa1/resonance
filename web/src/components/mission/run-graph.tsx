"use client";

import {
  Background,
  type Edge,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Box, Brain, MessageCircleQuestion, Network, Wrench } from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { LeadCall } from "@/lib/run/derive";
import { buildGraph, type CardData, type Status } from "@/lib/run/graph";
import type { Lane } from "@/lib/run/lanes";
import type { Progress } from "@/lib/run/live";
import { cn } from "@/lib/utils";
import { EmptyTab } from "./empty-tab";

const ICONS: Record<CardData["kind"], ReactNode> = {
  question: <MessageCircleQuestion />,
  lead: <Brain />,
  agent: <Network />,
  tools: <Wrench />,
  sandbox: <Box />,
};

function CardNode({ data }: NodeProps<Node<CardData>>) {
  return (
    <div
      className={cn(
        "glass-strong w-[200px] rounded-xl px-3 py-2.5 transition-shadow",
        data.status === "running" && "shadow-[0_0_0_1px_var(--rs-accent-2),0_0_24px_-4px_var(--rs-accent-2)]",
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-1.5 !border-0 !bg-line-strong" />
      <div className="flex items-center gap-2">
        <span
          className="grid size-6 shrink-0 place-items-center rounded-md text-white [&_svg]:size-3.5"
          style={{ background: data.color ?? "var(--rs-aurora)" }}
        >
          {ICONS[data.kind]}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink">{data.title}</span>
        <StatusDot status={data.status} />
      </div>
      {data.subtitle ? <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-muted">{data.subtitle}</p> : null}
      <Handle type="source" position={Position.Right} className="!size-1.5 !border-0 !bg-line-strong" />
    </div>
  );
}

function StatusDot({ status }: { status: Status }) {
  if (status === "running")
    return (
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent-2 opacity-70" />
        <span className="relative inline-flex size-2 rounded-full bg-accent-2" />
      </span>
    );
  return <span className={cn("size-2 rounded-full", status === "done" ? "bg-good" : "bg-line-strong")} />;
}

const nodeTypes = { card: CardNode };
function Graph({ nodes, edges }: { nodes: Node<CardData>[]; edges: Edge[] }) {
  const flow = useReactFlow();
  // React Flow 12 keeps a node's measured size on the node object. The graph
  // is rebuilt on every update, so carry sizes across rebuilds and apply its
  // measurement changes; without both, rebuilt nodes stay hidden.
  const [rfNodes, setRfNodes, onNodesChange] = useNodesState<Node<CardData>>(nodes);
  useEffect(() => {
    setRfNodes((prev) => {
      const sizes = new Map(prev.map((n) => [n.id, n.measured]));
      return nodes.map((n) => ({ ...n, measured: sizes.get(n.id) }));
    });
  }, [nodes, setRfNodes]);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  useEffect(() => {
    setTheme(document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark");
    const on = (e: Event) => setTheme((e as CustomEvent<"dark" | "light">).detail);
    window.addEventListener("rs-theme", on);
    return () => window.removeEventListener("rs-theme", on);
  }, []);
  // Refit when the graph's shape changes (not on every status tick), once
  // the new nodes have been measured, and whenever the sheet resizes. A fit
  // before measurement is a no-op, which left the graph empty mid-run.
  const shape = nodes.map((n) => n.id).join("|");
  const measured = useNodesInitialized();
  const box = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refit on shape and measurement only
  useEffect(() => {
    if (!measured) return;
    const id = requestAnimationFrame(() => void flow.fitView({ padding: 0.2, duration: 300, maxZoom: 1 }));
    return () => cancelAnimationFrame(id);
  }, [shape, measured]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => void flow.fitView({ padding: 0.2, maxZoom: 1 }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [flow]);
  return (
    <div ref={box} className="h-full">
      <ReactFlow
        nodes={rfNodes}
        onNodesChange={onNodesChange}
        edges={edges}
        nodeTypes={nodeTypes}
        colorMode={theme}
        fitView
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        minZoom={0.3}
        proOptions={{ hideAttribution: false }}
        style={{ background: "transparent" }}
      >
        <Background gap={18} size={1} color="var(--rs-border-strong)" />
      </ReactFlow>
    </div>
  );
}

export function RunGraph({
  question,
  running,
  calls,
  lanes,
  progress,
}: {
  question: string;
  running: boolean;
  calls: LeadCall[];
  lanes: Lane[];
  progress?: Record<string, Progress>;
}) {
  const { nodes, edges } = useMemo(
    () => buildGraph(question, running, calls, lanes, progress),
    [question, running, calls, lanes, progress],
  );
  if (!question) {
    return (
      <EmptyTab
        icon={<Network />}
        title="Nothing running"
        body="Ask a question and watch it flow: the lead, every specialist it delegates to, their tools, and the sandbox."
      />
    );
  }
  return (
    <div className="h-full">
      <ReactFlowProvider>
        <Graph nodes={nodes} edges={edges} />
      </ReactFlowProvider>
    </div>
  );
}
