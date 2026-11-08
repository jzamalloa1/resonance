"use client";

import type { Message } from "@ag-ui/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { readUsage, summarize, type UsageSummary } from "@/lib/agent/pricing";
import { UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { AGENT_ID, useShell } from "@/lib/shell";
import { commandsFromMessages, mergeConsole } from "./console";
import { leadCalls, readReasoning, readTodos } from "./derive";
import { deriveLanes, isSubagentMessage } from "./lanes";
import { useLiveRun } from "./live";
import { todosUpTo } from "./replay";
import type { ToolCallLike } from "./tools";
import { mergeWorkspace, readWorkspace } from "./workspace";

export type { Progress } from "./live";

export interface Timing {
  start: number;
  end?: number;
}

/**
 * Everything the Run Theater shows, derived from the agent's messages and
 * state, plus what only the live stream knows: when each call started and
 * finished (first seen in this browser) and the latest progress per lane.
 *
 * With `upTo` (a replay), as it stood after the first `upTo` messages: the
 * plan from the last `write_todos` call by then, and still "running" until the
 * turn's end.
 */
export function useRun(replay?: { upTo: number; ending: number } | null) {
  const { agent } = useAgent({
    agentId: AGENT_ID,
    updates: [UseAgentUpdate.OnMessagesChanged, UseAgentUpdate.OnStateChanged, UseAgentUpdate.OnRunStatusChanged],
  });
  const all = (agent?.messages ?? []) as Message[];
  const upTo = replay?.upTo;
  const messages = useMemo(() => (upTo === undefined ? all : all.slice(0, upTo)), [all, upTo]);
  const state = agent?.state;
  const running = replay ? replay.upTo < replay.ending : (agent?.isRunning ?? false);

  const lanes = useMemo(() => deriveLanes(messages), [messages]);
  const todos = useMemo(() => (upTo === undefined ? readTodos(state) : todosUpTo(messages)), [state, messages, upTo]);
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

  // What only the live stream carries (progress, console output, a working
  // subagent's files), collected once for the app by LiveRunProvider.
  const { threadId } = useShell();
  const { progress, files: liveFiles, console: liveConsole } = useLiveRun();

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
    /** Every message, also during a replay. */
    all,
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
