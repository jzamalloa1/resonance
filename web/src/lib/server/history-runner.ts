import "server-only";

import { type BaseEvent, EventType } from "@ag-ui/client";
import { Observable } from "rxjs";
import {
  type AgentRunnerConnectRequest,
  type AgentRunnerRunRequest,
  InMemoryAgentRunner,
} from "@/lib/copilotkit/runtime";
import { historyEvents, pendingInterruptsOf, snapshotFromLangGraph, uiState } from "./history-events";
import { getThreadState } from "./langgraph";
import { getSnapshot, ownerOf, saveSnapshot } from "./threads";

/**
 * The Local runner, plus durable history.
 *
 * `InMemoryAgentRunner` keeps a thread's events only in this process: a Next
 * restart forgets every conversation, and reopening one it doesn't hold
 * yields an empty chat. This subclass:
 *
 *  - on `run`: once the run ends, saves its last message and state snapshots
 *    (subagent work and reasoning included) into the thread's row;
 *  - on `connect`: serves the in-memory replay when there is one, and
 *    otherwise rebuilds the conversation from the saved snapshot (the agent
 *    server's thread only when there is none yet).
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
      const sub = source.subscribe({
        next: (event) => {
          replayed += 1;
          subscriber.next(event);
        },
        error: (err) => subscriber.error(err),
        complete: () => {
          if (replayed > 0) return subscriber.complete();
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
  const snap = stored ?? (live?.values.messages?.length ? snapshotFromLangGraph(live) : undefined);
  return snap ? historyEvents(threadId, snap, pendingInterruptsOf(live)) : [];
}
