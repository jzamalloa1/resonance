"use client";

import type { Message } from "@ag-ui/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { readUsage, summarize, type UsageSummary } from "@/lib/agent/pricing";
import { UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { AGENT_ID } from "@/lib/shell";
import { leadCalls, readReasoning, readTodos } from "./derive";
import { deriveLanes, isSubagentMessage } from "./lanes";
import type { ToolCallLike } from "./tools";

/** A `resonance.progress` custom event, as tools emit it (Phase 2). */
export interface Progress {
  lane?: string;
  step?: string;
  pct?: number;
  detail?: string;
}

export interface Timing {
  start: number;
  end?: number;
}

/**
 * Everything the Run Theater shows, derived from the agent's messages and
 * state, plus what only the live stream knows: when each call started and
 * finished (first seen in this browser) and the latest progress per lane.
 */
export function useRun() {
  const { agent } = useAgent({
    agentId: AGENT_ID,
    updates: [UseAgentUpdate.OnMessagesChanged, UseAgentUpdate.OnStateChanged, UseAgentUpdate.OnRunStatusChanged],
  });
  const messages = (agent?.messages ?? []) as Message[];
  const state = agent?.state;
  const running = agent?.isRunning ?? false;

  const lanes = useMemo(() => deriveLanes(messages), [messages]);
  const todos = useMemo(() => readTodos(state), [state]);
  const reasoning = useMemo(() => readReasoning(messages), [messages]);
  const usage: UsageSummary = useMemo(() => summarize(readUsage(state)), [state]);
  const calls = useMemo(() => leadCalls(messages, isSubagentMessage), [messages]);

  // Timings: when this browser first saw each call, and its result.
  const timings = useRef(new Map<string, Timing>());
  const now = Date.now();
  const answered = new Set(
    messages.flatMap((m) => (m.role === "tool" ? [(m as { toolCallId?: string }).toolCallId] : [])),
  );
  for (const m of messages) {
    for (const c of ((m as { toolCalls?: ToolCallLike[] }).toolCalls ?? []) as ToolCallLike[]) {
      const t = timings.current.get(c.id);
      if (!t) timings.current.set(c.id, { start: now, end: answered.has(c.id) ? now : undefined });
      else if (!t.end && answered.has(c.id)) t.end = now;
    }
  }

  // The run clock.
  const [runStart, setRunStart] = useState<number | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    setRunStart((s) => s ?? Date.now());
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [running]);
  useEffect(() => {
    if (!running) setRunStart(null);
  }, [running]);

  // Progress events from tools, per lane.
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  useEffect(() => {
    if (!agent) return;
    const sub = agent.subscribe({
      onCustomEvent: ({ event }) => {
        if (event.name !== "resonance.progress") return;
        const p = (event.value ?? {}) as Progress;
        setProgress((prev) => ({ ...prev, [p.lane ?? "lead"]: p }));
      },
    });
    return () => sub.unsubscribe();
  }, [agent]);

  return {
    agent,
    messages,
    running,
    lanes,
    todos,
    reasoning,
    usage,
    calls,
    timings: timings.current,
    progress,
    elapsed: runStart ? Math.max(0, Math.round((Date.now() - runStart) / 1000)) : 0,
    tick,
  };
}

export type RunView = ReturnType<typeof useRun>;

export function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}

export function formatCost(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return "<$0.01";
  return `$${usd.toFixed(usd < 10 ? 2 : 1)}`;
}
