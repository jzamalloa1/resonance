"use client";

import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { useAgent } from "@/lib/copilotkit/react";
import { AGENT_ID, useShell } from "@/lib/shell";
import { applyConsoleEvent, type ConsoleCommand, type ConsoleEvent } from "./console";
import { mergeWorkspace, type Workspace } from "./workspace";

/**
 * What only the live stream carries, collected once for the whole app: the
 * agent's custom events (agent_core/events.py) — progress per tool call and
 * per delegation, the access inspector's browser, console output, and sandbox
 * file changes from subagents still at work. Reset when the conversation changes.
 *
 * One subscription, here, because a second one inside CopilotChat doesn't
 * hear them: there `useAgent` resolves to a different agent instance than the
 * one the chat dock runs.
 */

/** A `resonance.progress` event: one tool call's progress. */
export interface Progress {
  /** The tool call reporting it. */
  call?: string;
  /** Inside a subagent: the delegation (`task` call) it works for. */
  task?: string;
  label?: string;
  step?: string;
  /** 0..1, or null while the total is unknown. */
  pct?: number | null;
  detail?: string | null;
  at?: number;
}

/** A `resonance.browser` event: the page the access inspector's browser shows after a step. */
export interface BrowserShot {
  call?: string;
  task?: string;
  session?: string;
  step?: number;
  url?: string;
  title?: string;
  action?: string;
  at?: number;
}

export interface LiveRun {
  /** Latest progress by tool call id and by delegation (task call) id. */
  progress: Record<string, Progress>;
  /** The browser's latest page by delegation (task call) id and by tool call id. */
  browser: Record<string, BrowserShot>;
  files: Partial<Workspace>;
  console: ConsoleCommand[];
}

const EMPTY: LiveRun = { progress: {}, browser: {}, files: {}, console: [] };
const LiveRunContext = createContext<LiveRun>(EMPTY);

export function LiveRunProvider({ children }: { children: ReactNode }) {
  const { threadId } = useShell();
  const { agent } = useAgent({ agentId: AGENT_ID, updates: [] });
  const [live, setLive] = useState<LiveRun>(EMPTY);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a conversation switch
  useEffect(() => setLive(EMPTY), [threadId]);

  useEffect(() => {
    if (!agent) return;
    const sub = agent.subscribe({
      onCustomEvent: ({ event }) => {
        const value = (event.value ?? {}) as Record<string, unknown>;
        if (event.name === "resonance.progress") {
          const p = value as Progress;
          if (!p.call) return;
          setLive((prev) => ({
            ...prev,
            progress: { ...prev.progress, [p.call as string]: p, ...(p.task ? { [p.task]: p } : {}) },
          }));
        } else if (event.name === "resonance.browser") {
          const b = value as BrowserShot;
          if (!b.session) return;
          setLive((prev) => ({
            ...prev,
            browser: { ...prev.browser, ...(b.call ? { [b.call]: b } : {}), ...(b.task ? { [b.task]: b } : {}) },
          }));
        } else if (event.name === "resonance.workspace") {
          setLive((prev) => ({ ...prev, files: mergeWorkspace(prev.files, value as Partial<Workspace>) }));
        } else if (event.name === "resonance.console") {
          setLive((prev) => ({ ...prev, console: applyConsoleEvent(prev.console, value as unknown as ConsoleEvent) }));
        }
      },
    });
    return () => sub.unsubscribe();
  }, [agent]);

  return <LiveRunContext.Provider value={live}>{children}</LiveRunContext.Provider>;
}

export function useLiveRun(): LiveRun {
  return useContext(LiveRunContext);
}

/** The latest progress for one tool call, or for a delegation's subagent; undefined once it's done. */
export function useToolProgress(callId: string | undefined): Progress | undefined {
  const { progress } = useLiveRun();
  return useMemo(() => (callId ? progress[callId] : undefined), [progress, callId]);
}
