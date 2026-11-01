import type { Message } from "@ag-ui/core";
import { parseArgs, type ToolCallLike, toolResultText } from "./tools";

export type TodoStatus = "pending" | "in_progress" | "completed";
export interface Todo {
  content: string;
  status: TodoStatus;
}

/** The plan, from TodoListMiddleware's `todos` state key. */
export function readTodos(state: unknown): Todo[] {
  const todos = (state as { todos?: unknown } | undefined)?.todos;
  if (!Array.isArray(todos)) return [];
  return todos.flatMap((t) => {
    const r = t as Record<string, unknown>;
    if (typeof r?.content !== "string") return [];
    const status: TodoStatus = r.status === "completed" || r.status === "in_progress" ? r.status : "pending";
    return [{ content: r.content, status }];
  });
}

export interface ReasoningNote {
  id: string;
  text: string;
}

/** The lead's thinking summaries, in order (SubagentTracker keeps them in snapshots). */
export function readReasoning(messages: readonly Message[]): ReasoningNote[] {
  return messages.flatMap((m) => {
    if ((m.role as string) !== "reasoning") return [];
    const text = toolResultText((m as { content?: unknown }).content).trim();
    return text ? [{ id: m.id, text }] : [];
  });
}

export interface LeadCall {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  done: boolean;
}

/** The lead's own tool calls (not subagents'), in order. */
export function leadCalls(messages: readonly Message[], isSubagent: (m: Message) => boolean): LeadCall[] {
  const done = new Set(
    messages.flatMap((m) => (m.role === "tool" ? [(m as { toolCallId?: string }).toolCallId ?? ""] : [])),
  );
  return messages.flatMap((m) => {
    if (m.role !== "assistant" || isSubagent(m)) return [];
    return ((m as { toolCalls?: ToolCallLike[] }).toolCalls ?? []).map((c) => ({
      id: c.id,
      tool: c.function?.name ?? "tool",
      args: parseArgs(c.function?.arguments),
      done: done.has(c.id),
    }));
  });
}

/** The latest question the user asked, for the graph's root node. */
export function lastQuestion(messages: readonly Message[]): string {
  const m = [...messages].reverse().find((x) => x.role === "user");
  return m
    ? toolResultText((m as { content?: unknown }).content)
        .replace(/\s+/g, " ")
        .trim()
    : "";
}
