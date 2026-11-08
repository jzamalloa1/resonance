"use client";

import type { Message } from "@ag-ui/core";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { UseAgentUpdate, useAgent } from "@/lib/copilotkit/react";
import { AGENT_ID, useShell } from "@/lib/shell";
import { isDone, type Job, type JobStatus, jobTitle } from "./read";

export * from "./read";

/**
 * Background jobs (the region scans the lead runs as async subagents), for the
 * jobs tray and the chat. The jobs come from the lead's `async_tasks` state;
 * their details from the web server (src/lib/server/jobs.ts), polled while any
 * is at work. A finished job wakes the lead with a run of its own, which the
 * browser doesn't stream: while the lead's thread is busy without us, the
 * chat says so, and once it's idle again its new messages are merged in.
 */

interface JobsView {
  lead: { status: string; lastMessageId: string | null };
  jobs: Job[];
}

export interface Jobs {
  jobs: Job[];
  /** Jobs still at work. */
  active: number;
  /** The lead is answering a finished job, in a run the browser didn't start. */
  waking: boolean;
  /** The job a card or chip asked to open in the tray. */
  opened: string | null;
  open: (jobId: string | null) => void;
}

const POLL_MS = 2000;
const IDLE: Jobs = { jobs: [], active: 0, waking: false, opened: null, open: () => {} };
const JobsContext = createContext<Jobs>(IDLE);

type TaskRecord = { task_id?: string; status?: string };

export function JobsProvider({ children }: { children: ReactNode }) {
  const { threadId } = useShell();
  const { agent } = useAgent({
    agentId: AGENT_ID,
    updates: [UseAgentUpdate.OnStateChanged, UseAgentUpdate.OnRunStatusChanged],
  });
  const tasks = (agent?.state as { async_tasks?: Record<string, TaskRecord> } | undefined)?.async_tasks;
  const taskKey = Object.keys(tasks ?? {})
    .sort()
    .join(",");
  const running = agent?.isRunning ?? false;
  const [view, setView] = useState<JobsView | null>(null);
  const [opened, open] = useState<string | null>(null);
  const seen = useRef(new Map<string, JobStatus>());
  const catching = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on a conversation switch
  useEffect(() => {
    setView(null);
    open(null);
    seen.current = new Map();
  }, [threadId]);

  const waking = !!view && view.lead.status === "busy" && !running;
  const known = useCallback((id: string | null) => !id || !!agent?.messages.some((m) => m.id === id), [agent]);
  // Poll while a job works, while the lead answers one without us, and until
  // the browser holds the lead's last message.
  const pending = !!view && (view.jobs.some((j) => !isDone(j)) || waking || !known(view.lead.lastMessageId));
  const unseen = taskKey.split(",").some((id) => id && !view?.jobs.some((j) => j.id === id));
  const watch = taskKey !== "" && (unseen || pending);

  useEffect(() => {
    if (!watch || !threadId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const res = await fetch(`/api/threads/${threadId}/jobs`, { cache: "no-store" });
        if (res.ok && live) setView((await res.json()) as JobsView);
      } catch {
        // The next tick tries again.
      }
      if (live) timer = setTimeout(tick, POLL_MS);
    };
    void tick();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [watch, threadId]);

  // A job that finishes while we watch gets a toast (not those already done on load).
  useEffect(() => {
    for (const job of view?.jobs ?? []) {
      const before = seen.current.get(job.id);
      seen.current.set(job.id, job.status);
      if (before && !isDone({ status: before }) && isDone(job)) {
        const name = jobTitle(job);
        if (job.status === "success") toast.success(`${name} finished`, { description: "Resonance is reading it." });
        else
          toast.error(
            `${name} ${job.status === "cancelled" ? "was cancelled" : job.status === "lost" ? "was lost" : "failed"}`,
          );
      }
    }
  }, [view]);

  // The lead answered a job without us: merge its new messages and state.
  useEffect(() => {
    if (!agent || !view || running || catching.current) return;
    if (view.lead.status !== "idle" || known(view.lead.lastMessageId)) return;
    catching.current = true;
    fetch(`/api/threads/${threadId}/latest`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((latest: { messages: Message[]; state: Record<string, unknown> } | null) => {
        if (!latest || agent.isRunning) return;
        const have = new Set(agent.messages.map((m) => m.id));
        const added = latest.messages.filter((m) => !have.has(m.id));
        if (added.length) agent.setMessages([...agent.messages, ...added]);
        agent.setState({ ...(agent.state as Record<string, unknown>), ...latest.state });
      })
      .catch(() => {})
      .finally(() => {
        catching.current = false;
      });
  }, [agent, view, running, known, threadId]);

  const value = useMemo<Jobs>(() => {
    const jobs = view?.jobs ?? [];
    return { jobs, active: jobs.filter((j) => !isDone(j)).length, waking, opened, open };
  }, [view, waking, opened]);
  return <JobsContext.Provider value={value}>{children}</JobsContext.Provider>;
}

export function useJobs(): Jobs {
  return useContext(JobsContext);
}
