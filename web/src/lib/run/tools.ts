import { type ContentPart, contentToText } from "@ag-ui/core";

/**
 * Tool-call helpers shared by the chat, the lanes and the run graph. Tool
 * arguments stream in as partial JSON, so nothing here may throw on them.
 */

export type ToolCallLike = { id: string; function?: { name?: string; arguments?: string } };

export function parseArgs(raw: string | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** A tool result as display text: strings, AG-UI content parts, or JSON. */
export function toolResultText(content: unknown): string {
  if (typeof content === "string" || Array.isArray(content)) return contentToText(content as string | ContentPart[]);
  return JSON.stringify(content ?? "");
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

/** One line on what a call is doing; "" until its arguments have streamed in. */
export function summarizeTool(tool: string, args: Record<string, unknown>): string {
  switch (tool) {
    case "task":
    case "start_async_task":
      return str(args.description) ?? str(args.subagent_type) ?? "";
    case "execute":
      return str(args.command) ?? "";
    case "read_file":
    case "write_file":
    case "edit_file":
      return str(args.file_path) ?? "";
    case "ls":
      return str(args.path) ?? "";
    case "grep":
    case "glob":
      return str(args.pattern) ?? "";
    case "write_todos": {
      const todos = args.todos;
      return Array.isArray(todos) ? `${todos.length} steps` : "";
    }
    case "web_search":
    case "tavily_search":
      return str(args.query) ?? "";
    case "fetch_prescribers":
      return [str(args.state), str(args.drug_class)?.toUpperCase()].filter(Boolean).join(" · ");
    case "fetch_health_burden":
    case "fetch_demographics":
    case "fetch_access":
      return str(args.state) ?? "";
    default:
      return str(args.title) ?? str(args.query) ?? str(args.name) ?? "";
  }
}

/** Human names for the tools the lead and subagents call most. */
export const TOOL_LABELS: Record<string, string> = {
  task: "Delegate",
  start_async_task: "Start background job",
  check_async_task: "Check job",
  write_todos: "Plan",
  execute: "Run in sandbox",
  read_file: "Read file",
  write_file: "Write file",
  edit_file: "Edit file",
  ls: "List files",
  grep: "Search files",
  glob: "Find files",
  fetch_health_burden: "Disease burden",
  fetch_demographics: "Demographics",
  fetch_prescribers: "Prescribers",
  fetch_access: "Access to care",
};

/** A fetch tool's result (tools/publicdata.py), one line: rows and the main file. */
export function summarizeResult(tool: string, result: string): string | undefined {
  if (!tool.startsWith("fetch_") || !result.startsWith("{")) return undefined;
  try {
    const r = JSON.parse(result) as { rows?: number; prescribers?: number; files?: string[] };
    const what =
      r.prescribers != null ? `${r.prescribers.toLocaleString()} prescribers` : `${r.rows?.toLocaleString()} rows`;
    const file = r.files?.at(-1)?.split("/").pop();
    return file ? `${what} → ${file}` : what;
  } catch {
    return undefined;
  }
}

export function toolLabel(tool: string): string {
  return TOOL_LABELS[tool] ?? tool.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}
