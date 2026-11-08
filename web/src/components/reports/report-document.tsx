"use client";

import { Check, PencilLine, ShieldCheck, Trash2, X } from "lucide-react";
import { Fragment, memo, type ReactNode, useMemo, useState } from "react";
import { StatBody } from "@/components/dashboards/tile-bodies";
import { RateButtons } from "@/components/feedback/rate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { maskText } from "@/lib/mask";
import type { ShownReport, ShownSection } from "@/lib/reports/draft";
import { type Block, type Inline, parseBlocks, parseInline, wordCount } from "@/lib/reports/markdown";
import { DISCLAIMER, figureNumbers, type ReportStat, referenceNumbers, type Source } from "@/lib/reports/types";
import { cn } from "@/lib/utils";
import { ReportFigure } from "./figures";

/**
 * The report, as one document for every place it's read: Explore's stage
 * (streaming in as the agent writes), the reader page (where the user edits
 * and rates sections) and the print page (the PDF and the deck's pictures).
 * Citations are superscript reference numbers; figures are numbered in
 * reading order; the references and compliance notes close it.
 */

function Run({ run, refs, mask }: { run: Inline; refs: Map<string, number>; mask?: boolean }) {
  if (run.kind === "cite") {
    return (
      <sup className="ml-px text-[0.72em] font-medium">
        {run.ids.map((id, j) => {
          const n = refs.get(id);
          return (
            <Fragment key={id}>
              {j ? "," : ""}
              {n ? (
                <a href={`#ref-${n}`} className="text-accent no-underline hover:underline" title={id}>
                  {n}
                </a>
              ) : (
                <span className="text-subtle" title={id}>
                  •
                </span>
              )}
            </Fragment>
          );
        })}
      </sup>
    );
  }
  const text = maskText(run.text, !!mask);
  if (run.code) return <code className="rounded bg-hover px-1 font-mono text-[0.9em]">{text}</code>;
  if (run.bold) return <strong className="font-semibold text-ink">{text}</strong>;
  if (run.italic) return <em>{text}</em>;
  return text;
}

function InlineText({ inlines, refs, mask }: { inlines: Inline[]; refs: Map<string, number>; mask?: boolean }) {
  return (
    <>
      {inlines.map((run, k) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: runs of one paragraph, in a fixed order
        <Run key={k} run={run} refs={refs} mask={mask} />
      ))}
    </>
  );
}

export const ReportText = memo(function ReportText({
  markdown,
  refs,
  mask,
  caret,
  className,
}: {
  markdown: string | null | undefined;
  refs: Map<string, number>;
  mask?: boolean;
  /** The agent is still writing this text. */
  caret?: boolean;
  className?: string;
}) {
  const blocks = parseBlocks(markdown);
  const last = blocks.length - 1;
  const tail = (i: number) =>
    caret && i === last ? (
      <span
        data-caret
        className="ml-0.5 inline-block h-[1.05em] w-[2px] translate-y-[2px] animate-pulse bg-accent"
        aria-hidden
      />
    ) : null;
  return (
    <div className={cn("space-y-3 text-[14.5px] leading-[1.65] text-ink/90", className)}>
      {blocks.map((b: Block, i) => {
        const key = `${b.kind}-${i}`;
        if (b.kind === "ul" || b.kind === "ol") {
          const List = b.kind === "ul" ? "ul" : "ol";
          return (
            <List
              key={key}
              className={cn(
                "space-y-1.5 pl-5",
                b.kind === "ul" ? "list-disc marker:text-accent" : "list-decimal marker:text-subtle",
              )}
            >
              {b.items.map((item, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: list items in a fixed order
                <li key={j} className="pl-1">
                  <InlineText inlines={item} refs={refs} mask={mask} />
                  {j === b.items.length - 1 ? tail(i) : null}
                </li>
              ))}
            </List>
          );
        }
        if (b.kind === "h") {
          return (
            <h4 key={key} className="pt-1 text-[14.5px] font-semibold tracking-tight text-ink">
              <InlineText inlines={b.inlines} refs={refs} mask={mask} />
              {tail(i)}
            </h4>
          );
        }
        if (b.kind === "quote") {
          return (
            <blockquote key={key} className="border-l-2 border-line-strong pl-3 text-muted italic">
              <InlineText inlines={b.inlines} refs={refs} mask={mask} />
              {tail(i)}
            </blockquote>
          );
        }
        return (
          <p key={key}>
            <InlineText inlines={b.inlines} refs={refs} mask={mask} />
            {tail(i)}
          </p>
        );
      })}
      {caret && !blocks.length ? tail(-1) : null}
    </div>
  );
});

const date = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

export interface DocumentProps {
  report: ShownReport;
  print?: boolean;
  mask?: boolean;
  threadId?: string | null;
  /** The reader: sections can be edited, removed and rated. */
  editable?: boolean;
  onEditSection?: (id: string, patch: { heading: string; body: string }) => Promise<void> | void;
  onRemoveSection?: (id: string) => void;
  /** Above the cover (a version banner). */
  banner?: ReactNode;
}

export function ReportDocument({
  report,
  print,
  mask,
  threadId,
  editable,
  onEditSection,
  onRemoveSection,
  banner,
}: DocumentProps) {
  const doc = report.doc;
  const refs = useSameMap(referenceNumbers(doc));
  const figs = useSameMap(figureNumbers(doc));
  const words = wordCount(doc.summary) + doc.sections.reduce((n, s) => n + wordCount(s.body), 0);
  const minutes = Math.max(1, Math.round(words / 220));
  const highlights = doc.highlights ?? [];
  return (
    <article className={cn("rs-report mx-auto w-full max-w-[860px]", print && "max-w-none")}>
      {banner}
      <header
        className={cn(
          "rs-cover relative overflow-hidden rounded-2xl border border-line bg-[var(--rs-bg-elevated)] px-5 py-6 sm:px-8 sm:py-8",
          print && "flex min-h-[9.2in] flex-col rounded-none border-0 px-0 py-0",
        )}
      >
        <div aria-hidden className={cn("bg-aurora absolute inset-x-0 top-0 h-1", print && "h-2 rounded-full")} />
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 -right-16 size-72 rounded-full opacity-70 blur-3xl"
          style={{ background: "var(--rs-aurora-glow-1)" }}
        />
        <div className={cn("relative", print && "mt-[1.6in]")}>
          <p className="text-[11px] font-semibold tracking-[0.16em] text-accent-2 uppercase">
            Outreach focus plan{doc.state ? ` · ${doc.state}` : ""}
            {report.version ? ` · version ${report.version}` : ""}
          </p>
          <h1
            className={cn(
              "mt-2 text-[26px] leading-tight font-semibold tracking-[-0.02em] text-balance text-ink sm:text-[32px]",
              print && "text-[40px]",
            )}
          >
            {report.title || <span className="text-subtle">Writing the report…</span>}
          </h1>
          {doc.subtitle ? (
            <p className={cn("mt-2 text-[15px] text-muted", print && "text-[17px]")}>
              <InlineText inlines={parseInline(doc.subtitle)} refs={refs} mask={mask} />
            </p>
          ) : null}
        </div>
        {highlights.length ? <Highlights items={highlights} print={print} /> : null}
        <p className={cn("relative mt-5 text-[12px] text-subtle", print && "mt-auto pt-10")}>
          Prepared by Resonance · {date(report.updatedAt)} · {doc.sections.length}{" "}
          {doc.sections.length === 1 ? "section" : "sections"} · {minutes} min read
          {report.editedBy === "user" ? " · last edited by you" : ""}
        </p>
        {print ? <p className="relative mt-2 text-[11px] text-subtle">{DISCLAIMER}</p> : null}
      </header>

      {doc.summary ? (
        <section aria-labelledby="rs-summary" className={cn("rs-section mt-8", print && "mt-0 break-before-page")}>
          <h2 id="rs-summary" className="mb-3 text-[11px] font-semibold tracking-[0.16em] text-accent uppercase">
            Executive summary
          </h2>
          <div className="rounded-xl border-l-[3px] border-accent bg-accent-soft/50 px-4 py-3.5 sm:px-5">
            <ReportText
              markdown={doc.summary}
              refs={refs}
              mask={mask}
              caret={report.streaming && !doc.sections.some((s) => s.draft)}
              className="text-[15px]"
            />
          </div>
        </section>
      ) : null}

      {doc.sections.map((s, i) => (
        <SectionView
          key={s.id}
          section={s}
          index={i}
          refs={refs}
          figs={figs}
          print={print}
          mask={mask}
          threadId={threadId ?? report.threadId}
          editable={editable && !s.draft && !report.streaming}
          onEdit={onEditSection}
          onRemove={onRemoveSection}
        />
      ))}

      {doc.sources.length ? <References sources={doc.sources} /> : null}

      <footer className="rs-section mt-8 rounded-xl border border-line bg-hover/40 px-4 py-3.5 text-[12px] leading-relaxed text-muted">
        <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.12em] text-subtle uppercase">
          <ShieldCheck className="size-3.5 text-good" aria-hidden /> Compliance notes
        </p>
        <ul className="list-disc space-y-0.5 pl-4 marker:text-subtle">
          <li>
            An internal planning document, not promotional material. Patient- and HCP-facing copy goes through MLR
            review.
          </li>
          <li>Counts from 1 to 10 are shown as “&lt;11”; no patient-level data is used.</li>
          <li>
            Drivers are associations across areas, not causes. Projections assume the fitted response curves hold.
          </li>
          {mask ? <li>Prescriber names are masked (demo mode).</li> : null}
          <li>{DISCLAIMER}.</li>
        </ul>
      </footer>
    </article>
  );
}

// The cover's numbers and the references change only when the agent writes
// them: memoized, they skip the redraws while a section streams in.
const Highlights = memo(function Highlights({ items, print }: { items: ReportStat[]; print?: boolean }) {
  return (
    <div
      className={cn(
        "relative mt-6 grid gap-2.5",
        items.length >= 4 ? "grid-cols-2 sm:grid-cols-4" : items.length === 3 ? "grid-cols-3" : "grid-cols-2",
        print && "mt-10",
      )}
    >
      {items.map((h, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: highlights have no ids; their order is fixed
          key={i}
          className="min-h-[96px] rounded-xl border border-line bg-hover/60 p-3 [&_p]:overflow-visible [&_p]:whitespace-normal"
        >
          <StatBody stat={h} />
        </div>
      ))}
    </div>
  );
});

const References = memo(function References({ sources }: { sources: Source[] }) {
  return (
    <section id="references" aria-labelledby="rs-references" className="rs-section mt-10 border-t border-line pt-6">
      <h2 id="rs-references" className="mb-3 text-[11px] font-semibold tracking-[0.16em] text-accent uppercase">
        References
      </h2>
      <ol className="space-y-2 text-[12.5px] leading-snug">
        {sources.map((s, i) => (
          <li key={s.id} id={`ref-${i + 1}`} className="flex scroll-mt-24 gap-2.5">
            <span className="w-5 shrink-0 text-right font-mono text-[11.5px] text-accent tabular-nums">{i + 1}</span>
            <span className="min-w-0 text-muted">
              {s.publisher ? <span className="text-ink">{s.publisher}. </span> : null}
              <span className="italic">{s.name}</span>
              {s.vintage ? ` (${s.vintage})` : ""}.{s.note ? ` ${s.note}` : ""}
              {s.url ? (
                <>
                  {" "}
                  <a href={s.url} className="break-all text-accent hover:underline" target="_blank" rel="noreferrer">
                    {s.url.replace(/^https?:\/\//, "")}
                  </a>
                </>
              ) : null}
              {s.kind === "method" ? (
                <Badge tone="accent" className="ml-1.5 align-middle">
                  model
                </Badge>
              ) : s.kind === "brand" ? (
                <Badge className="ml-1.5 align-middle">your data</Badge>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
});

/**
 * The same Map for as long as its entries stay the same, so the sections
 * (memoized) skip redrawing while another one streams in.
 */
function useSameMap<K, V>(map: Map<K, V>): Map<K, V> {
  const key = JSON.stringify([...map]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by its entries
  return useMemo(() => map, [key]);
}

/**
 * A section redraws when its content changes. Saved sections keep their
 * objects; the call in flight rebuilds its sections on every update, so
 * those compare by content (the one being written is the only one that changes).
 */
function sameSection(a: ShownSection, b: ShownSection): boolean {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.heading === b.heading &&
    a.body === b.body &&
    a.by === b.by &&
    a.run === b.run &&
    a.draft === b.draft &&
    a.writing === b.writing &&
    (a.figures === b.figures || JSON.stringify(a.figures) === JSON.stringify(b.figures))
  );
}

type SectionProps = {
  section: ShownSection;
  index: number;
  refs: Map<string, number>;
  figs: Map<string, number>;
  print?: boolean;
  mask?: boolean;
  threadId: string | null;
  editable?: boolean;
  onEdit?: (id: string, patch: { heading: string; body: string }) => Promise<void> | void;
  onRemove?: (id: string) => void;
};

const SectionView = memo(
  SectionBody,
  (a: SectionProps, b: SectionProps) =>
    sameSection(a.section, b.section) &&
    a.index === b.index &&
    a.refs === b.refs &&
    a.figs === b.figs &&
    a.print === b.print &&
    a.mask === b.mask &&
    a.threadId === b.threadId &&
    a.editable === b.editable &&
    a.onEdit === b.onEdit &&
    a.onRemove === b.onRemove,
);

function SectionBody({
  section: s,
  index,
  refs,
  figs,
  print,
  mask,
  threadId,
  editable,
  onEdit,
  onRemove,
}: SectionProps) {
  const [editing, setEditing] = useState(false);
  return (
    <section
      id={s.id}
      aria-labelledby={`${s.id}-h`}
      className={cn(
        "rs-section group/section mt-10 scroll-mt-24",
        s.draft && "rounded-2xl ring-1 ring-accent/25 ring-offset-8 ring-offset-transparent",
      )}
    >
      <div className="mb-3 flex items-start gap-3 break-after-avoid">
        <span className="pt-[5px] font-mono text-[12px] font-medium text-accent tabular-nums">
          {String(index + 1).padStart(2, "0")}
        </span>
        <div className="min-w-0 flex-1">
          <h2
            id={`${s.id}-h`}
            className="text-[20px] leading-snug font-semibold tracking-[-0.01em] text-balance text-ink"
          >
            {s.heading || <span className="text-subtle">…</span>}
          </h2>
          {s.by === "user" && !s.draft ? (
            <Badge tone="accent" className="mt-1">
              Edited by you
            </Badge>
          ) : null}
        </div>
        {!print && !s.draft ? (
          <div className="flex shrink-0 items-center gap-0.5 print:hidden">
            {editable && onEdit && !editing ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={`Edit “${s.heading}”`}
                title="Edit this section"
                className="grid size-7 place-items-center rounded-md text-subtle opacity-70 hover:bg-hover hover:text-ink group-hover/section:opacity-100"
              >
                <PencilLine className="size-3.5" />
              </button>
            ) : null}
            {threadId ? (
              <RateButtons threadId={threadId} kind="section" id={s.id} label={s.heading} runId={s.run} size="xs" />
            ) : null}
          </div>
        ) : null}
      </div>
      {editing && onEdit ? (
        <SectionEditor
          section={s}
          onCancel={() => setEditing(false)}
          onSave={async (patch) => {
            await onEdit(s.id, patch);
            setEditing(false);
          }}
          onRemove={
            onRemove
              ? () => {
                  onRemove(s.id);
                  setEditing(false);
                }
              : undefined
          }
        />
      ) : (
        <ReportText markdown={s.body} refs={refs} mask={mask} caret={s.writing} className="sm:pl-[34px]" />
      )}
      {s.figures.length ? (
        <div className="sm:pl-[34px]">
          {s.figures.map((f) => (
            <ReportFigure key={f.id} figure={f} number={figs.get(f.id)} refs={refs} print={print} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

function SectionEditor({
  section,
  onSave,
  onCancel,
  onRemove,
}: {
  section: ShownSection;
  onSave: (patch: { heading: string; body: string }) => Promise<void>;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const [heading, setHeading] = useState(section.heading);
  const [body, setBody] = useState(section.body);
  const [saving, setSaving] = useState(false);
  return (
    <div className="space-y-2 sm:pl-[34px]">
      <input
        value={heading}
        onChange={(e) => setHeading(e.target.value)}
        aria-label="Section heading"
        maxLength={160}
        className="w-full rounded-lg border border-line bg-panel-solid px-3 py-2 text-[14px] font-semibold text-ink outline-none focus:border-accent"
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        aria-label="Section text (markdown)"
        rows={Math.min(22, Math.max(8, body.split("\n").length + 3))}
        maxLength={12000}
        className="w-full resize-y rounded-lg border border-line bg-panel-solid px-3 py-2 font-mono text-[12.5px] leading-relaxed text-ink outline-none focus:border-accent"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="primary"
          disabled={saving || !heading.trim()}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave({ heading: heading.trim(), body });
            } finally {
              setSaving(false);
            }
          }}
        >
          <Check /> Save as a new version
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
          <X /> Cancel
        </Button>
        <span className="text-[11.5px] text-subtle">
          Markdown; keep citations like [@places] to keep the references.
        </span>
        {onRemove ? (
          <Button size="sm" variant="ghost" className="ml-auto text-danger" onClick={onRemove} disabled={saving}>
            <Trash2 /> Remove section
          </Button>
        ) : null}
      </div>
    </div>
  );
}
