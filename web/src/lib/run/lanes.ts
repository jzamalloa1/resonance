import type { Message } from "@ag-ui/core";
import { parseArgs, summarizeTool, type ToolCallLike, toolResultText } from "./tools";

/**
 * One delegation (a `task` call) and the work its subagent did: a lane.
 *
 * SubagentTracker (server) tags every subagent tool call with the id of the
 * `task` call that started it, so lanes are a pure function of the message
 * list and survive reloads. A run whose namespace couldn't be matched to a
 * task is tagged with the namespace instead; those pair with the first lane
 * that has no work yet, in order of appearance.
 */

export interface LaneStep {
  id: string;
  tool: string;
  label: string;
  done: boolean;
}

export type LaneStatus = "queued" | "working" | "done";

export interface Lane {
  taskId: string;
  /** Position among all lanes in the conversation. */
  index: number;
  description: string;
  subagentType: string;
  status: LaneStatus;
  steps: LaneStep[];
  files: string[];
  /** The subagent's final answer, once the task has returned. */
  result?: string;
}

type MessageLike = Message & {
  toolCalls?: ToolCallLike[];
  toolCallId?: string;
  content?: unknown;
  subagentRunId?: string | null;
};

export const SUBAGENT_ID_PREFIX = "subagent:";

export function isSubagentMessage(m: Message): boolean {
  const x = m as MessageLike;
  return typeof x.subagentRunId === "string" || x.id.startsWith(SUBAGENT_ID_PREFIX);
}

export function deriveLanes(messages: readonly Message[]): Lane[] {
  const list = messages as MessageLike[];
  const results = new Map<string, string>();
  for (const m of list) if (m.role === "tool" && m.toolCallId) results.set(m.toolCallId, toolResultText(m.content));

  const lanes = new Map<string, Lane>();
  for (const m of list) {
    if (m.role !== "assistant" || isSubagentMessage(m)) continue;
    for (const c of m.toolCalls ?? []) {
      if (c.function?.name !== "task") continue;
      const a = parseArgs(c.function.arguments);
      lanes.set(c.id, {
        taskId: c.id,
        index: lanes.size,
        description: typeof a.description === "string" ? a.description : "",
        subagentType: typeof a.subagent_type === "string" ? a.subagent_type : "general-purpose",
        status: results.has(c.id) ? "done" : "queued",
        steps: [],
        files: [],
        result: results.get(c.id),
      });
    }
  }

  const orphans = new Map<string, string>();
  for (const m of list) {
    if (m.role !== "assistant" || !isSubagentMessage(m) || typeof m.subagentRunId !== "string") continue;
    let lane = lanes.get(m.subagentRunId);
    if (!lane) {
      const paired = orphans.get(m.subagentRunId);
      lane = paired
        ? lanes.get(paired)
        : [...lanes.values()].find((l) => l.steps.length === 0 && ![...orphans.values()].includes(l.taskId));
      if (!lane) continue;
      orphans.set(m.subagentRunId, lane.taskId);
    }
    for (const c of m.toolCalls ?? []) {
      const tool = c.function?.name ?? "tool";
      const a = parseArgs(c.function?.arguments);
      lane.steps.push({ id: c.id, tool, label: summarizeTool(tool, a), done: results.has(c.id) });
      const path = a.file_path;
      if ((tool === "write_file" || tool === "edit_file") && typeof path === "string" && !lane.files.includes(path)) {
        lane.files.push(path);
      }
    }
  }

  for (const lane of lanes.values()) if (lane.status !== "done" && lane.steps.length > 0) lane.status = "working";
  return [...lanes.values()];
}

/**
 * The chat shows the lead's conversation; subagent tool calls and their
 * results live in Mission Control's lanes instead.
 */
export function withoutSubagentRows(messages: Message[]): Message[] {
  const list = messages as MessageLike[];
  const subCalls = new Set(list.filter(isSubagentMessage).flatMap((m) => (m.toolCalls ?? []).map((c) => c.id)));
  return list.filter(
    (m) => !isSubagentMessage(m) && !(m.role === "tool" && m.toolCallId && subCalls.has(m.toolCallId)),
  );
}
