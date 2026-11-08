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
    case "build_area_features":
    case "fit_driver_model":
      return str(args.state) ?? "";
    case "propose_focus_areas":
      return str((args.proposal as Record<string, unknown> | undefined)?.title) ?? "";
    case "plan_channels":
      return typeof args.budget_usd === "number" ? `$${Math.round(args.budget_usd / 1000)}k a year` : "";
    case "publish_layer":
      return str(args.title) ?? "";
    case "set_map_view": {
      const zctas = Array.isArray(args.zctas) ? args.zctas.length : 0;
      return (
        str(args.label) ??
        (str(args.select)
          ? `ZIP ${str(args.select)}`
          : zctas
            ? `${zctas} ZIP areas`
            : (str(args.state) ?? str(args.layer) ?? ""))
      );
    }
    case "set_weights":
      return str(args.rationale) ?? "";
    case "render_chart":
      return str((args.spec as Record<string, unknown> | undefined)?.title) ?? "";
    case "update_dashboard": {
      const update = (args.update ?? {}) as Record<string, unknown>;
      const tiles = Array.isArray(update.tiles) ? update.tiles.length : 0;
      return str(update.title) ?? (tiles ? `${tiles} tiles` : "");
    }
    case "write_report": {
      const update = (args.update ?? {}) as Record<string, unknown>;
      const sections = Array.isArray(update.sections) ? update.sections.length : 0;
      return str(update.title) ?? (sections ? `${sections} sections` : "");
    }
    case "export_report":
      return Array.isArray(args.formats) ? args.formats.join(" + ").toUpperCase() : "PDF + PPTX";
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
  build_area_features: "Build the map",
  publish_layer: "Publish layer",
  set_map_view: "Point the map",
  set_weights: "Propose weights",
  render_chart: "Chart",
  update_dashboard: "Dashboard",
  fit_driver_model: "Driver model",
  propose_focus_areas: "Focus areas",
  plan_channels: "Channel plan",
  export_target_list: "Target list",
  draft_outreach_material: "Outreach draft",
  write_report: "Report",
  read_report: "Read the report",
  export_report: "Export the report",
};

/** A fetch or map tool's result (tools/publicdata.py, tools/map.py), in one line. */
export function summarizeResult(tool: string, result: string): string | undefined {
  if (!result.startsWith("{")) return undefined;
  if (tool === "build_area_features" || tool === "publish_layer") {
    try {
      const r = JSON.parse(result) as {
        error?: string;
        areas?: number;
        prescribers?: { prescribers?: number };
        brand?: { brand?: string } | null;
        title?: string;
      };
      if (r.error) return r.error;
      if (tool === "publish_layer") return `${r.title} · ${r.areas?.toLocaleString()} ZIP areas on the map`;
      const who = r.prescribers?.prescribers ? ` · ${r.prescribers.prescribers.toLocaleString()} prescribers` : "";
      return `${r.areas?.toLocaleString()} ZIP areas${who}${r.brand ? ` · ${r.brand.brand} resonance` : ""} on the map`;
    } catch {
      return undefined;
    }
  }
  if (tool === "render_chart" || tool === "update_dashboard") {
    try {
      const r = JSON.parse(result) as { error?: string; title?: string; rows?: number; tiles?: unknown[] };
      if (r.error) return r.error;
      return tool === "render_chart"
        ? `${r.title} · ${r.rows?.toLocaleString()} rows`
        : `${r.title} · ${r.tiles?.length} tiles`;
    } catch {
      return undefined;
    }
  }
  if (!tool.startsWith("fetch_")) return undefined;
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
