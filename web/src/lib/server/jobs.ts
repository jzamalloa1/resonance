import "server-only";

import type { Job, JobProgress, JobStatus, JobStep } from "@/lib/jobs/read";
import { getThread, getThreadState } from "./langgraph";

/**
 * A conversation's background jobs: the async subagents its lead started
 * (deepagents' `start_async_task`, one region scan per state). Each runs on
 * its own thread on the agent server, which no browser streams, so the jobs
 * tray polls this: the lead's `async_tasks` record, each job's thread (status,
 * tool calls, final report) and the progress the job's tools push here
 * (agent_core/events.py). Also the lead's own status: a finished job wakes the
 * lead with a run the browser didn't start, and the browser catches up after.
 */

export interface JobsView {
  lead: { status: string; lastMessageId: string | null };
  jobs: Job[];
}

type LcMessage = {
  id?: string;
  type?: string;
  content?: unknown;
  tool_calls?: { id?: string; name?: string; args?: Record<string, unknown> }[];
  tool_call_id?: string;
  status?: string;
};

type AsyncTask = {
  task_id: string;
  agent_name: string;
  status: string;
  created_at?: string;
  last_updated_at?: string;
};

// ---------------------------------------------------------------- progress

interface Stored {
  parent: string;
  user: string;
  calls: Map<string, JobProgress>;
  at: number;
}

const KEEP_MS = 6 * 60 * 60 * 1000;
const MAX_JOBS = 500;

// One store per server process, kept across dev reloads.
const holder = globalThis as { __rsJobProgress?: Map<string, Stored> };
holder.__rsJobProgress ??= new Map();
const store = holder.__rsJobProgress;

/** A job's progress event, from the agent (internal API, for the run's user). */
export function recordJobProgress(jobId: string, parent: string, user: string, raw: Record<string, unknown>) {
  const now = Date.now();
  for (const [id, s] of store) if (now - s.at > KEEP_MS || store.size > MAX_JOBS) store.delete(id);
  const entry = store.get(jobId) ?? { parent, user, calls: new Map(), at: now };
  // A job belongs to the conversation and user that first reported it.
  if (entry.parent !== parent || entry.user !== user) return;
  const progress: JobProgress = {
    call: typeof raw.call === "string" ? raw.call : null,
    label: String(raw.label ?? "").slice(0, 120),
    step: String(raw.step ?? "").slice(0, 120),
    pct: typeof raw.pct === "number" ? raw.pct : null,
    detail: typeof raw.detail === "string" ? raw.detail.slice(0, 200) : null,
    at: typeof raw.at === "number" ? raw.at : now,
  };
  entry.calls.set(progress.call ?? "", progress);
  entry.at = now;
  store.set(jobId, entry);
}

/** A job's latest progress per tool call, oldest first: only for the conversation it reported to. */
export function progressOf(jobId: string, parent: string): JobProgress[] {
  const entry = store.get(jobId);
  return entry && entry.parent === parent ? [...entry.calls.values()].sort((a, b) => a.at - b.at) : [];
}

// ---------------------------------------------------------------- jobs

function text(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((b) =>
      b && typeof b === "object" && (b as { type?: string }).type === "text" ? (b as { text?: string }).text : "",
    )
    .join("");
}

/** A tool call's arguments in a few words. */
export function argsSummary(args: Record<string, unknown> | undefined): string {
  if (!args) return "";
  const parts = Object.entries(args).map(([k, v]) =>
    k === "like" && typeof v === "string" ? `like ${v}` : typeof v === "string" ? v : JSON.stringify(v),
  );
  const out = parts.join(" · ");
  return out.length > 80 ? `${out.slice(0, 79)}…` : out;
}

/** A job's tool calls, its task and its final report, from its thread's messages. */
export function readJobMessages(messages: LcMessage[]): Pick<Job, "task" | "steps" | "result"> {
  const results = new Map(messages.filter((m) => m.type === "tool").map((m) => [m.tool_call_id, m]));
  const steps: JobStep[] = [];
  let result: string | null = null;
  for (const m of messages) {
    if (m.type !== "ai") continue;
    for (const call of m.tool_calls ?? []) {
      if (!call.id || !call.name) continue;
      const done = results.get(call.id);
      steps.push({
        id: call.id,
        name: call.name,
        args: argsSummary(call.args),
        status: !done ? "running" : done.status === "error" ? "error" : "done",
      });
    }
    const words = text(m.content).trim();
    if (!m.tool_calls?.length && words) result = words;
  }
  const task = messages.find((m) => m.type === "human");
  return { task: task ? text(task.content).trim() || null : null, steps, result };
}

/** What the job thread's status says, with the lead's record for what only it knows (cancelled). */
export function jobStatus(record: string, thread: string | undefined, hasResult: boolean): JobStatus {
  if (record === "cancelled" || record === "interrupted") return "cancelled";
  switch (thread) {
    case "busy":
      return "running";
    case "interrupted":
      return "waiting";
    case "error":
      return "error";
    case "idle":
      return hasResult ? "success" : record === "error" ? "error" : "pending";
    default:
      return record === "success" || record === "error" || record === "running" ? record : "pending";
  }
}

async function readJob(task: AsyncTask, parent: string, serverUp: boolean): Promise<Job> {
  const [thread, state] = await Promise.all([getThread(task.task_id), getThreadState(task.task_id)]);
  const read = readJobMessages((state?.values.messages ?? []) as LcMessage[]);
  // The server answers but has no such thread: whatever the lead last heard, it's gone.
  const gone = serverUp && !thread && !state;
  const finished = ["success", "error", "cancelled"].includes(task.status);
  return {
    id: task.task_id,
    agent: task.agent_name,
    status: gone
      ? finished
        ? (task.status as JobStatus)
        : "lost"
      : jobStatus(task.status, thread?.status, !!read.result),
    ...read,
    createdAt: task.created_at ?? null,
    updatedAt: thread?.updated_at ?? task.last_updated_at ?? null,
    progress: progressOf(task.task_id, parent),
  };
}

/** The conversation's jobs, newest last, and the lead's status. The caller checks ownership. */
export async function jobsOf(threadId: string): Promise<JobsView> {
  const [lead, state] = await Promise.all([getThread(threadId), getThreadState(threadId)]);
  const record = (state?.values.async_tasks ?? {}) as Record<string, AsyncTask>;
  const tasks = Object.values(record)
    .filter((t) => t && typeof t.task_id === "string")
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  const messages = (state?.values.messages ?? []) as LcMessage[];
  return {
    lead: { status: lead?.status ?? "unknown", lastMessageId: messages.at(-1)?.id ?? null },
    jobs: await Promise.all(tasks.map((t) => readJob(t, threadId, !!lead))),
  };
}
