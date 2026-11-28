import "server-only";

import { type BaseEvent, EventType } from "@ag-ui/client";
import { Observable } from "rxjs";
import {
  type AgentRunnerConnectRequest,
  type AgentRunnerRunRequest,
  InMemoryAgentRunner,
} from "@/lib/copilotkit/runtime";
import { historyEvents, langchainToAgui, pendingInterruptsOf, snapshotFromLangGraph, uiState } from "./history-events";
import { getThreadState, type LangGraphThreadState } from "./langgraph";
import { getSnapshot, ownerOf, saveSnapshot, type ThreadSnapshot } from "./threads";

/**
 * The Local runner, plus durable history.
 *
 * `InMemoryAgentRunner` keeps a thread's events only in this process: a Next
 * restart forgets every conversation, and reopening one it doesn't hold
 * yields an empty chat. This subclass:
 *
 *  - on `run`: once the run ends, saves its last message and state snapshots
 *    (subagent work and reasoning included) into the thread's row;
 *  - on `connect`: serves the in-memory replay when there is one (without
 *    the retained-history snapshot CopilotKit 1.90.1 adds to it), and
 *    otherwise rebuilds the conversation from the saved snapshot (the agent
 *    server's thread only when there is none yet);
 *  - either way, adds what the agent server did without the browser: a
 *    background job that finishes wakes the lead with a run of its own.
 *
 * The route claims the thread for its user and checks ownership before
 * either is reached; a thread without an owner row is never restored.
 */
export class HistoryRunner extends InMemoryAgentRunner {
  override run(request: AgentRunnerRunRequest): Observable<BaseEvent> {
    const threadId = request.threadId;
    let messages: unknown[] | undefined;
    let state: Record<string, unknown> | undefined;
    // Fire and forget: history is a convenience and must never fail a run.
    const save = () => void snapshot(threadId, messages, state);

    const source = super.run(request);
    return new Observable<BaseEvent>((subscriber) => {
      const sub = source.subscribe({
        next: (event) => {
          const e = event as BaseEvent & { messages?: unknown[]; snapshot?: Record<string, unknown> };
          if (e.type === EventType.MESSAGES_SNAPSHOT && e.messages) messages = e.messages;
          if (e.type === EventType.STATE_SNAPSHOT && e.snapshot) state = uiState(e.snapshot);
          subscriber.next(event);
        },
        error: (err) => {
          save();
          subscriber.error(err);
        },
        complete: () => {
          save();
          subscriber.complete();
        },
      });
      return () => sub.unsubscribe();
    });
  }

  override connect(request: AgentRunnerConnectRequest): Observable<BaseEvent> {
    const source = super.connect(request);
    return new Observable<BaseEvent>((subscriber) => {
      let replayed = 0;
      let known: ThreadSnapshot | undefined;
      const replay = new RetainedSnapshotFilter((event) => {
        replayed += 1;
        const e = event as BaseEvent & { messages?: unknown[]; snapshot?: Record<string, unknown> };
        if (e.type === EventType.MESSAGES_SNAPSHOT && e.messages)
          known = { messages: e.messages, state: known?.state ?? {} };
        if (e.type === EventType.STATE_SNAPSHOT && e.snapshot && known) known.state = uiState(e.snapshot);
        subscriber.next(event);
      });
      const sub = source.subscribe({
        next: (event) => replay.push(event),
        error: (err) => {
          replay.flush();
          subscriber.error(err);
        },
        complete: () => {
          replay.flush();
          if (replayed > 0) {
            if (!known) return subscriber.complete();
            const base = known;
            caughtUp(request.threadId, base)
              .then((snap) => {
                if (snap !== base) for (const event of catchUpEvents(request.threadId, snap)) subscriber.next(event);
                subscriber.complete();
              })
              .catch(() => subscriber.complete());
            return;
          }
          restore(request.threadId)
            .then((events) => {
              for (const event of events) subscriber.next(event);
              subscriber.complete();
            })
            .catch((err) => subscriber.error(err));
        },
      });
      return () => sub.unsubscribe();
    });
  }
}

/**
 * Drops the history the in-memory runner adds to a replay. Since CopilotKit
 * 1.90.1 the replay ends with the thread's retained messages, an empty
 * MESSAGES_SNAPSHOT and then their merged copy, just before the last
 * RUN_FINISHED or RUN_ERROR. That merge keeps what a rewind replaced: a
 * regenerated or edited turn reopened with the old wording, the old replies
 * and the new one. The agent's own last snapshot (LangGraph's thread, plus our
 * subagent rows) is the history, as before 1.90.1. An agent never sends an
 * empty snapshot straight before another and a run's end, so the pair is told
 * apart by its shape; `verify:routes` replays a rewind to keep it honest.
 */
export class RetainedSnapshotFilter {
  private held: BaseEvent[] = [];

  constructor(private readonly emit: (event: BaseEvent) => void) {}

  push(event: BaseEvent): void {
    const isSnapshot = event.type === EventType.MESSAGES_SNAPSHOT;
    if (!this.held.length) {
      if (isSnapshot && (event as { messages?: unknown[] }).messages?.length === 0) this.held.push(event);
      else this.emit(event);
      return;
    }
    if (this.held.length === 1 && isSnapshot) {
      this.held.push(event);
      return;
    }
    if (this.held.length === 2 && (event.type === EventType.RUN_FINISHED || event.type === EventType.RUN_ERROR)) {
      this.held = [];
      this.emit(event);
      return;
    }
    this.flush();
    this.push(event);
  }

  flush(): void {
    const held = this.held;
    this.held = [];
    for (const event of held) this.emit(event);
  }
}

async function snapshot(threadId: string, messages: unknown[] | undefined, state: Record<string, unknown> | undefined) {
  try {
    if (messages) return saveSnapshot(threadId, { messages, state: state ?? {} });
    // No snapshot came through (a run that failed early): fall back to the
    // agent server's thread, which has the lead's messages only.
    const live = await getThreadState(threadId);
    if (live) saveSnapshot(threadId, snapshotFromLangGraph(live));
  } catch (error) {
    console.error("[history] snapshot failed", threadId, error);
  }
}

/**
 * Reopening a thread this process no longer holds. The stored snapshot comes
 * first: it is the only copy that includes subagent work. The agent server is
 * still asked, for a pending approval to re-raise, and as the source when
 * there is no snapshot yet. Threads nobody owns are never read back.
 */
async function restore(threadId: string): Promise<BaseEvent[]> {
  if (!ownerOf(threadId)) return [];
  const live = await getThreadState(threadId);
  const stored = getSnapshot(threadId);
  const snap = stored
    ? withLater(threadId, stored, live)
    : live?.values.messages?.length
      ? snapshotFromLangGraph(live)
      : undefined;
  return snap ? historyEvents(threadId, snap, pendingInterruptsOf(live)) : [];
}

/**
 * `known` plus what the agent server added to the lead's thread since (the
 * replies to background jobs): its messages that `known` doesn't hold, after
 * the others, and its state. Saved when anything was added, so the next
 * reopen has them. Returns `known` itself when nothing was.
 */
export function withLater(threadId: string, known: ThreadSnapshot, live: LangGraphThreadState | undefined) {
  if (!live?.values.messages?.length) return known;
  const ids = new Set(known.messages.map((m) => (m as { id?: string }).id));
  const added = langchainToAgui(live.values.messages).filter((m) => !ids.has(m.id));
  if (!added.length) return known;
  const snap: ThreadSnapshot = {
    messages: [...known.messages, ...added],
    state: { ...known.state, ...uiState(live.values) },
  };
  saveSnapshot(threadId, snap);
  return snap;
}

export async function caughtUp(threadId: string, known: ThreadSnapshot): Promise<ThreadSnapshot> {
  return withLater(threadId, known, await getThreadState(threadId));
}

/** A run that only brings the conversation up to date, after the in-memory replay. */
function catchUpEvents(threadId: string, snap: ThreadSnapshot): BaseEvent[] {
  const runId = `catch-up-${threadId}-${Date.now()}`;
  return [
    { type: EventType.RUN_STARTED, threadId, runId } as BaseEvent,
    { type: EventType.MESSAGES_SNAPSHOT, messages: snap.messages } as BaseEvent,
    { type: EventType.STATE_SNAPSHOT, snapshot: snap.state } as BaseEvent,
    { type: EventType.RUN_FINISHED, threadId, runId } as BaseEvent,
  ];
}
