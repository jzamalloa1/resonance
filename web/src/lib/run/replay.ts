import type { Message } from "@ag-ui/core";
import { agentName } from "./agents";
import { readTodos, type Todo } from "./derive";
import { isSubagentMessage } from "./lanes";
import { type ToolCallLike, toolLabel, toolResultText } from "./tools";

/**
 * Replay: a turn of the conversation (a question and everything up to the
 * next one) as steps, one per message, so Mission Control can show the run as
 * it stood after any of them. The order is the order the messages arrived;
 * a past run keeps no clock.
 */

export interface Turn {
  /** Index of the question in the messages. */
  start: number;
  /** One past its last message. */
  end: number;
  question: string;
}

type MessageLike = Message & { toolCalls?: ToolCallLike[]; toolCallId?: string; subagentRunId?: string };

function text(m: Message): string {
  return toolResultText((m as { content?: unknown }).content)
    .replace(/\s+/g, " ")
    .trim();
}

/** The conversation's turns, oldest first. A background job's notification doesn't start one. */
export function turnsOf(messages: readonly Message[]): Turn[] {
  const starts = messages.flatMap((m, i) => (m.role === "user" && !text(m).includes("<task-notification>") ? [i] : []));
  return starts.map((start, i) => ({ start, end: starts[i + 1] ?? messages.length, question: text(messages[start]) }));
}

/** The plan as the last `write_todos` call up to here left it. */
export function todosUpTo(messages: readonly Message[]): Todo[] {
  for (let i = messages.length - 1; i >= 0; i--) {
    const call = (messages[i] as MessageLike).toolCalls?.findLast((c) => c.function?.name === "write_todos");
    if (!call) continue;
    try {
      return readTodos(JSON.parse(call.function?.arguments || "{}"));
    } catch {
      return [];
    }
  }
  return [];
}

/** One step of a replay, in a few words: who did what. */
export function describeStep(messages: readonly Message[], index: number): string {
  const m = messages[index] as MessageLike | undefined;
  if (!m) return "";
  const who = isSubagentMessage(m) ? agentName(subagentOf(messages, m)) : "Resonance";
  if (m.role === "user")
    return text(m).includes("<task-notification>") ? "A background job reported back" : "You asked";
  if (m.role === "reasoning") return `${who} thought it through`;
  if (m.role === "tool") {
    const name = callName(messages, m.toolCallId);
    return name === "task" ? "A specialist reported back" : `${toolLabel(name ?? "tool")} returned`;
  }
  if (m.role === "assistant") {
    const calls = m.toolCalls ?? [];
    if (!calls.length) return `${who} replied`;
    const names = calls.map((c) =>
      c.function?.name === "task"
        ? `asked the ${agentName(argsOf(c).subagent_type ?? "")}`
        : toolLabel(c.function?.name ?? "tool"),
    );
    return `${who}: ${[...new Set(names)].join(", ")}`;
  }
  return "";
}

function argsOf(call: ToolCallLike): Record<string, string | undefined> {
  try {
    return JSON.parse(call.function?.arguments || "{}") as Record<string, string | undefined>;
  } catch {
    return {};
  }
}

function callName(messages: readonly Message[], id: string | undefined): string | undefined {
  if (!id) return undefined;
  for (const m of messages as MessageLike[]) {
    const call = m.toolCalls?.find((c) => c.id === id);
    if (call) return call.function?.name;
  }
  return undefined;
}

/** The specialist a subagent row belongs to, from the lead's `task` call it runs under. */
function subagentOf(messages: readonly Message[], m: MessageLike): string {
  const task = m.subagentRunId;
  for (const x of messages as MessageLike[]) {
    const call = x.toolCalls?.find((c) => c.id === task);
    if (call) return argsOf(call).subagent_type ?? "subagent";
  }
  return "subagent";
}
