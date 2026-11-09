import type { Message } from "@ag-ui/core";
import { agentName } from "./agents";
import type { ConsoleCommand } from "./console";
import type { Lane } from "./lanes";
import { isSubagentMessage } from "./lanes";
import { summarizeTool, toolLabel, toolResultText } from "./tools";
import type { Workspace } from "./workspace";

/**
 * "How this was made": from a map layer, chart or figure back to the question
 * that started it. Artifacts carry `from` (agent tools set it: the file they
 * drew, the tool call that drew it, the trusted script if one ran); the rest
 * comes from the conversation — which agent made that call and for which
 * delegation, which command or call wrote the file (the workspace index), and
 * the user's question before it.
 */

export interface Provenance {
  path?: string;
  call?: string;
  script?: string;
}

export type LineageKind = "question" | "delegation" | "command" | "script" | "file" | "call";

export interface LineageStep {
  kind: LineageKind;
  label: string;
  detail?: string;
  /** Who did it: "Resonance" (the lead) or a specialist's name. */
  by?: string;
}

type ToolCallLike = { id: string; function?: { name?: string; arguments?: string } };
type MessageLike = Message & { toolCalls?: ToolCallLike[] };

export function readProvenance(value: unknown): Provenance | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const out: Provenance = {};
  for (const key of ["path", "call", "script"] as const) if (typeof v[key] === "string") out[key] = v[key];
  return out.path || out.call ? out : null;
}

function args(call: ToolCallLike): Record<string, unknown> {
  try {
    return JSON.parse(call.function?.arguments || "{}") as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Where a tool call sits: its message index, the call, and the lane it ran in (if a specialist's). */
function locate(messages: readonly MessageLike[], lanes: readonly Lane[], id: string) {
  for (const [index, m] of messages.entries()) {
    const call = m.toolCalls?.find((c) => c.id === id);
    if (call) {
      const lane = isSubagentMessage(m) ? lanes.find((l) => l.steps.some((s) => s.id === id)) : undefined;
      return { index, call, lane };
    }
  }
  return null;
}

function questionBefore(messages: readonly MessageLike[], index: number): string | null {
  for (let i = Math.min(index, messages.length - 1); i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    const text = toolResultText((m as { content?: unknown }).content)
      .replace(/\s+/g, " ")
      .trim();
    // A background job's notification isn't the user's question.
    if (text && !text.includes("<task-notification>")) return text;
  }
  return null;
}

function relative(path: string): string {
  return path.replace(/^\/workspace\//, "");
}

function size(bytes: number | undefined): string | undefined {
  if (bytes === undefined) return undefined;
  return bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 ** 2
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

/** The chain, oldest first: question → delegation → command or script → file → the call that drew it. */
export function lineage(
  from: Provenance,
  messages: readonly Message[],
  lanes: readonly Lane[],
  workspace: Workspace,
  commands: readonly ConsoleCommand[],
): LineageStep[] {
  const list = messages as MessageLike[];
  const drawn = from.call ? locate(list, lanes, from.call) : null;
  const file = from.path ? workspace.files[from.path] : undefined;
  // The call that wrote the file, when it isn't the one that drew it.
  const makerId = file?.by?.call && file.by.call !== from.call ? file.by.call : undefined;
  const made = makerId ? locate(list, lanes, makerId) : null;
  const lane = made?.lane ?? drawn?.lane;
  const first = Math.min(made?.index ?? Number.POSITIVE_INFINITY, drawn?.index ?? Number.POSITIVE_INFINITY);
  const steps: LineageStep[] = [];

  const question = Number.isFinite(first) ? questionBefore(list, first) : null;
  if (question)
    steps.push({ kind: "question", label: question.length > 160 ? `${question.slice(0, 159)}…` : question });
  if (lane) {
    steps.push({
      kind: "delegation",
      label: `Resonance asked the ${agentName(lane.subagentType)}`,
      detail: lane.description,
      by: agentName(lane.subagentType),
    });
  }
  const by = (l: Lane | undefined) => (l ? agentName(l.subagentType) : "Resonance");

  if (from.script) {
    steps.push({
      kind: "script",
      label: `Ran the trusted script ${relative(from.script)}`,
      detail: "Fixed pipeline code, no approval needed",
      by: by(drawn?.lane),
    });
  } else if (made) {
    const command = commands.find((c) => c.call === makerId);
    const tool = made.call.function?.name ?? "tool";
    if (tool === "execute" || command) {
      steps.push({
        kind: "command",
        label: command?.command ?? String(args(made.call).command ?? "A command in the sandbox"),
        detail: command?.exitCode != null ? `exit ${command.exitCode}` : undefined,
        by: by(made.lane),
      });
    } else {
      steps.push({
        kind: "call",
        label: toolLabel(tool),
        detail: summarizeTool(tool, args(made.call)) || undefined,
        by: by(made.lane),
      });
    }
  }
  if (from.path) {
    steps.push({ kind: "file", label: relative(from.path), detail: size(file?.size) });
  }
  if (drawn) {
    const tool = drawn.call.function?.name ?? "tool";
    steps.push({
      kind: "call",
      label: toolLabel(tool),
      detail: summarizeTool(tool, args(drawn.call)) || undefined,
      by: by(drawn.lane),
    });
  }
  return steps;
}
