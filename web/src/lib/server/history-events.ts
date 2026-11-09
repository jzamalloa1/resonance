import "server-only";

import { type BaseEvent, EventType, type Message } from "@ag-ui/client";
import { USAGE_STATE_KEY } from "@/lib/agent/usage-tracker";
import type { LangGraphThreadState } from "./langgraph";
import type { ThreadSnapshot } from "./threads";

/**
 * Turns a stored conversation back into the AG-UI events a client expects from
 * `connect`: one synthetic run carrying a MESSAGES_SNAPSHOT and a
 * STATE_SNAPSHOT (plus a pending approval, if the thread is paused on one).
 * The client's event verifier requires a run envelope, hence RUN_STARTED /
 * RUN_FINISHED around the snapshots.
 */

type LcMessage = {
  id?: string;
  type?: string;
  content?: unknown;
  tool_calls?: { id?: string; name?: string; args?: unknown }[];
  tool_call_id?: string;
};

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((b) =>
        b && typeof b === "object" && (b as { type?: string }).type === "text"
          ? ((b as { text?: string }).text ?? "")
          : "",
      )
      .join("");
  }
  return "";
}

/**
 * LangChain messages (as LangGraph returns them) → AG-UI messages. Mirrors the
 * adapter's own converter, which @ag-ui/langgraph does not export. Reasoning
 * blocks and system messages are dropped — the UI never showed them.
 */
export function langchainToAgui(messages: unknown[]): Message[] {
  const out: Message[] = [];
  for (const raw of messages as LcMessage[]) {
    if (!raw?.id) continue;
    switch (raw.type) {
      case "human":
        out.push({ id: raw.id, role: "user", content: textOf(raw.content) });
        break;
      case "ai":
        out.push({
          id: raw.id,
          role: "assistant",
          content: textOf(raw.content),
          ...(raw.tool_calls?.length
            ? {
                toolCalls: raw.tool_calls
                  .filter((c) => c.id && c.name)
                  .map((c) => ({
                    id: c.id as string,
                    type: "function" as const,
                    function: { name: c.name as string, arguments: JSON.stringify(c.args ?? {}) },
                  })),
              }
            : {}),
        });
        break;
      case "tool":
        if (raw.tool_call_id) {
          out.push({ id: raw.id, role: "tool", content: textOf(raw.content), toolCallId: raw.tool_call_id });
        }
        break;
    }
  }
  return out;
}

/**
 * What the UI's panels read from agent state; everything else stays
 * server-side. `async_tasks` is MDA's record of background subagent jobs.
 * Every canvas key (agent/middleware/canvas.py) and LabelGuard's flags must be
 * here, or a conversation reopened after the agent server restarts comes back
 * without them (and the agent loses them too: the browser sends this state
 * with its next run). verify-routes checks the list against canvas.py.
 */
export const UI_STATE_KEYS = [
  "todos",
  USAGE_STATE_KEY,
  "async_tasks",
  "workspace",
  "themes",
  "map",
  "weights",
  "dashboard",
  "drivers",
  "focus",
  "report",
  "browser",
  "compliance",
];

export function uiState(values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of UI_STATE_KEYS) if (key in values) out[key] = values[key];
  return out;
}

export function snapshotFromLangGraph(state: LangGraphThreadState): ThreadSnapshot {
  return { messages: langchainToAgui(state.values.messages ?? []), state: uiState(state.values) };
}

/**
 * Replies written before CopilotKit 1.84 gave their generative UI operations
 * "version":"v1.0", which 1.84 and later reject: rewrite them to "1.0" so old
 * conversations keep their surfaces.
 */
const OLD_GENUI_VERSION = /"version"(\s*):(\s*)"v1\.0"/g;

function withCurrentGenUI(message: unknown): unknown {
  const m = message as { role?: string; content?: unknown };
  if (m?.role !== "assistant" || typeof m.content !== "string" || !m.content.includes('"v1.0"')) return message;
  return { ...m, content: m.content.replace(OLD_GENUI_VERSION, '"version"$1:$2"1.0"') };
}

export function historyEvents(
  threadId: string,
  snapshot: ThreadSnapshot,
  pendingInterrupts: PendingInterrupt[] = [],
): BaseEvent[] {
  const runId = `history-${threadId}`;
  const events: BaseEvent[] = [
    { type: EventType.RUN_STARTED, threadId, runId } as BaseEvent,
    { type: EventType.MESSAGES_SNAPSHOT, messages: snapshot.messages.map(withCurrentGenUI) } as BaseEvent,
    { type: EventType.STATE_SNAPSHOT, snapshot: snapshot.state } as BaseEvent,
  ];
  // A thread paused on approvals: re-raise them the way @ag-ui/langgraph does
  // with emitInterruptOutcome — the legacy events, then RUN_FINISHED carrying
  // every open interrupt with its id — so all the cards reappear (several when
  // parallel researchers each paused) and the answers still resume the run.
  for (const { value } of pendingInterrupts) {
    events.push({
      type: EventType.CUSTOM,
      name: "on_interrupt",
      value: typeof value === "string" ? value : JSON.stringify(value),
    } as BaseEvent);
  }
  const withIds = pendingInterrupts.filter((i): i is Required<PendingInterrupt> => typeof i.id === "string");
  events.push({
    type: EventType.RUN_FINISHED,
    threadId,
    runId,
    ...(withIds.length
      ? {
          outcome: {
            type: "interrupt",
            interrupts: withIds.map((i) => ({
              id: i.id,
              reason: "langgraph:interrupt",
              metadata: { langgraph: { raw: i.value } },
            })),
          },
        }
      : {}),
  } as BaseEvent);
  return events;
}

export interface PendingInterrupt {
  id?: string;
  value: unknown;
}

export function pendingInterruptsOf(state: LangGraphThreadState | undefined): PendingInterrupt[] {
  return (state?.tasks ?? []).flatMap((t) => (t.interrupts ?? []).map((i) => ({ id: i.id, value: i.value })));
}
