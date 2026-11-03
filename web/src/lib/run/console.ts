import type { Message } from "@ag-ui/core";
import { parseArgs, type ToolCallLike, toolResultText } from "./tools";

/**
 * The Console: every command that ran in the sandbox, with its output.
 *
 * Live, from `resonance.console` events: trusted scripts stream their output
 * as it arrives; the model's own `execute` calls report a start, then their
 * output and exit code at the end. A reopened conversation has no events, so
 * its `execute` calls are rebuilt from the messages.
 */

export interface ConsoleChunk {
  stream: "stdout" | "stderr";
  text: string;
}

export interface ConsoleCommand {
  id: string;
  /** The tool call that ran it: an `execute`, or one of our tools. */
  call?: string;
  command: string;
  /** Who ran it: an agent name, or the trusted step's label. */
  label?: string;
  start: number;
  end?: number;
  exitCode?: number | null;
  out: ConsoleChunk[];
}

export interface ConsoleEvent {
  call?: string | null;
  id: string;
  kind: "start" | "out" | "end";
  at?: number;
  command?: string;
  label?: string;
  stream?: "stdout" | "stderr";
  text?: string;
  exit_code?: number | null;
  seconds?: number;
}

const EXIT_LINE = /\n?\[Command (?:succeeded|failed) with exit code -?\d+\]\s*$/;

export function applyConsoleEvent(commands: ConsoleCommand[], e: ConsoleEvent): ConsoleCommand[] {
  const at = e.at ?? Date.now();
  if (e.kind === "start") {
    if (commands.some((c) => c.id === e.id)) return commands;
    return [
      ...commands,
      { id: e.id, call: e.call ?? undefined, command: e.command ?? "", label: e.label, start: at, out: [] },
    ];
  }
  return commands.map((c) => {
    if (c.id !== e.id) return c;
    if (e.kind === "out" && e.text) return { ...c, out: [...c.out, { stream: e.stream ?? "stdout", text: e.text }] };
    if (e.kind === "end") {
      // `execute` reports its whole output at the end (minus the status line we show as a badge).
      const tail = e.text && !c.out.length ? [{ stream: "stdout" as const, text: e.text.replace(EXIT_LINE, "") }] : [];
      return { ...c, out: [...c.out, ...tail], end: at, exitCode: e.exit_code ?? null };
    }
    return c;
  });
}

type MessageLike = Message & { toolCalls?: ToolCallLike[]; toolCallId?: string; content?: unknown };

/** `execute` calls and their results, for a conversation reopened from history. */
export function commandsFromMessages(
  messages: readonly Message[],
  agentOf: (callId: string) => string | undefined,
): ConsoleCommand[] {
  const results = new Map<string, string>();
  for (const m of messages as MessageLike[]) {
    if (m.role === "tool" && m.toolCallId) results.set(m.toolCallId, toolResultText(m.content));
  }
  const out: ConsoleCommand[] = [];
  for (const m of messages as MessageLike[]) {
    for (const c of m.toolCalls ?? []) {
      if (c.function?.name !== "execute") continue;
      const command = String(parseArgs(c.function.arguments).command ?? "");
      const result = results.get(c.id);
      const code = result?.match(/exit code (-?\d+)\]/)?.[1];
      out.push({
        id: `history:${c.id}`,
        call: c.id,
        command,
        label: agentOf(c.id),
        start: 0,
        end: result === undefined ? undefined : 0,
        exitCode: code === undefined ? null : Number(code),
        out: result ? [{ stream: "stdout", text: result.replace(EXIT_LINE, "") }] : [],
      });
    }
  }
  return out;
}

/** Live commands first-class; history fills in calls the live log never saw. */
export function mergeConsole(live: ConsoleCommand[], history: ConsoleCommand[]): ConsoleCommand[] {
  const seen = new Set(live.map((c) => c.call).filter(Boolean));
  return [...history.filter((h) => !seen.has(h.call)), ...live];
}
