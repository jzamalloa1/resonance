import type { Figure, FigureKind, Report, ReportDoc, ReportStat, Section } from "./types";

/**
 * The report as it streams: write_report's partial arguments laid over the
 * saved report, the way the tool will apply them (agent/tools/report.py).
 * Rewritten sections stay in place, new ones are appended, removed ones go.
 * Figures the tool hasn't resolved yet are placeholders by kind; stats are
 * shown as written.
 */

export interface DraftFigure {
  id: string;
  kind: FigureKind;
  caption?: string;
  layer?: string;
  stats?: ReportStat[];
  draft: true;
}

export type ShownFigure = Figure | DraftFigure;

export interface ShownSection extends Omit<Section, "figures"> {
  figures: ShownFigure[];
  /** Streaming now: the arguments are still arriving. */
  writing?: boolean;
  /** Part of the call in flight (rewritten or new). */
  draft?: boolean;
}

export interface ShownReport {
  id: string | null;
  threadId: string | null;
  title: string;
  doc: Omit<ReportDoc, "sections"> & { sections: ShownSection[] };
  version: number;
  editedBy: Report["editedBy"];
  updatedAt: number;
  /** The agent is writing it. */
  streaming: boolean;
}

interface PartialFigure {
  kind?: FigureKind;
  caption?: string;
  layer?: string;
  stats?: ReportStat[];
}
interface PartialSection {
  id?: string;
  heading?: string;
  body?: string;
  figures?: PartialFigure[];
}
interface PartialUpdate {
  title?: string;
  subtitle?: string;
  summary?: string;
  highlights?: ReportStat[];
  sections?: PartialSection[];
  remove?: string[];
  new_report?: boolean;
}

const KINDS = new Set<FigureKind>(["map", "drivers", "plan", "areas", "chart", "stats"]);

export function shown(report: Report): ShownReport {
  return { ...report, doc: { ...report.doc, sections: report.doc.sections }, streaming: false };
}

/** The saved report with a write_report call's (partial) arguments applied. */
export function withDraft(saved: Report | null, args: unknown, callId: string): ShownReport {
  const update = ((args as { update?: PartialUpdate } | null)?.update ?? {}) as PartialUpdate;
  const base = update.new_report ? null : saved;
  const doc = base?.doc ?? { sections: [], sources: [] };
  const removed = new Set(Array.isArray(update.remove) ? update.remove : []);
  const sections: ShownSection[] = doc.sections.filter((s) => !removed.has(s.id));
  const list = Array.isArray(update.sections) ? update.sections : [];
  list.forEach((raw, i) => {
    if (!raw || (!raw.heading && !raw.body)) return;
    const figures: ShownFigure[] = (Array.isArray(raw.figures) ? raw.figures : [])
      .filter((f): f is PartialFigure & { kind: FigureKind } => !!f?.kind && KINDS.has(f.kind))
      .map((f, j) => ({
        id: `${callId}:${i}:${j}`,
        kind: f.kind,
        caption: f.caption,
        layer: f.layer,
        stats: Array.isArray(f.stats) ? f.stats.filter((s) => s && s.value !== undefined) : undefined,
        draft: true as const,
      }));
    const section: ShownSection = {
      id: raw.id ?? `${callId}:${i}`,
      heading: raw.heading ?? "",
      body: raw.body ?? "",
      figures,
      by: "agent",
      draft: true,
      writing: i === list.length - 1,
    };
    const at = raw.id ? sections.findIndex((s) => s.id === raw.id) : -1;
    if (at >= 0) sections[at] = section;
    else sections.push(section);
  });
  return {
    id: base?.id ?? null,
    threadId: base?.threadId ?? null,
    title: update.title ?? base?.title ?? "",
    doc: {
      ...doc,
      subtitle: update.subtitle ?? doc.subtitle,
      summary: update.summary ?? doc.summary,
      highlights: Array.isArray(update.highlights)
        ? update.highlights.filter((h) => h && h.value !== undefined)
        : doc.highlights,
      sections,
    },
    version: base?.version ?? 0,
    editedBy: "agent",
    updatedAt: Date.now(),
    streaming: true,
  };
}

/** Which part is streaming now, for the chat card: "summary", a section heading, or null. */
export function writingNow(args: unknown): string | null {
  const update = (args as { update?: PartialUpdate } | null)?.update;
  if (!update) return null;
  const list = Array.isArray(update.sections) ? update.sections : [];
  const last = list[list.length - 1];
  if (last?.heading) return last.heading;
  if (update.summary !== undefined) return "Executive summary";
  return update.title ?? null;
}

export function isDraftFigure(f: ShownFigure): f is DraftFigure {
  return (f as DraftFigure).draft === true;
}
