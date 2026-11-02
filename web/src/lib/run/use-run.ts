"use client";

import type { Message } from "@ag-ui/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { readUsage, summarize, type UsageSummary } from "@/lib/agent/pricing";
import { UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { AGENT_ID, useShell } from "@/lib/shell";
import {
  applyConsoleEvent,
  type ConsoleCommand,
  type ConsoleEvent,
  commandsFromMessages,
  mergeConsole,
} from "./console";
import { leadCalls, readReasoning, readTodos } from "./derive";
import { deriveLanes, isSubagentMessage } from "./lanes";
import type { ToolCallLike } from "./tools";
import { mergeWorkspace, readWorkspace, type Workspace } from "./workspace";

/** A `resonance.progress` event (agent_core/events.py): one tool call's progress. */
export interface Progress {
  /** The tool call reporting it. */
  call?: string;
  label?: string;
  step?: string;
  /** 0..1, or null while the total is unknown. */
  pct?: number | null;
  detail?: string | null;
  at?: number;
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

  // What only the live stream carries: progress per tool call, sandbox file
  // changes from subagents still at work, and console output. Per conversation.
  const { threadId } = useShell();
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [liveFiles, setLiveFiles] = useState<Partial<Workspace>>({});
  const [liveConsole, setLiveConsole] = useState<ConsoleCommand[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a conversation switch
  useEffect(() => {
    setProgress({});
    setLiveFiles({});
    setLiveConsole([]);
  }, [threadId]);
  useEffect(() => {
    if (!agent) return;
    const sub = agent.subscribe({
      onCustomEvent: ({ event }) => {
        const value = (event.value ?? {}) as Record<string, unknown>;
        if (event.name === "resonance.progress") {
          const p = value as Progress;
          if (p.call) setProgress((prev) => ({ ...prev, [p.call as string]: p }));
        } else if (event.name === "resonance.workspace") {
          setLiveFiles((prev) => mergeWorkspace(prev, value as Partial<Workspace>));
        } else if (event.name === "resonance.console") {
          setLiveConsole((prev) => applyConsoleEvent(prev, value as unknown as ConsoleEvent));
        }
      },
    });
    return () => sub.unsubscribe();
  }, [agent]);

  const workspace = useMemo(() => mergeWorkspace(liveFiles, readWorkspace(state)), [liveFiles, state]);
  const consoleLog = useMemo(() => {
    const owner = new Map<string, string>();
    for (const lane of lanes) for (const step of lane.steps) owner.set(step.id, lane.subagentType);
    return mergeConsole(
      liveConsole,
      commandsFromMessages(messages, (id) => owner.get(id) ?? "resonance"),
    );
  }, [liveConsole, messages, lanes]);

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
    workspace,
    console: consoleLog,
    threadId,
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
