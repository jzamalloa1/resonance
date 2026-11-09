import { FileText, Map as MapIcon, Presentation, ScrollText, Sigma, Table2, Wallet } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { PageFrame } from "@/components/page/page-frame";
import { Skeleton } from "@/components/ui/skeleton";
import { formatValue, num } from "@/lib/charts/format";
import { parseBlocks, plainInline } from "@/lib/reports/markdown";
import type { ReportStat, ReportSummary } from "@/lib/reports/types";
import { requireUser } from "@/lib/server/identity";
import { listReports } from "@/lib/server/reports";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Reports" };

const FIGURES = [
  { kind: "map", icon: MapIcon, label: "map" },
  { kind: "drivers", icon: Sigma, label: "driver model" },
  { kind: "plan", icon: Wallet, label: "channel plan" },
  { kind: "areas", icon: Table2, label: "area table" },
] as const;

const ASK = "Write the outreach focus plan for the brand team.";

export default function ReportsPage() {
  return (
    <PageFrame
      wide
      title="Reports"
      description="The outreach focus plan, written live from the analysis: every number cited to its dataset and vintage, every version kept, ready as a PDF or a PowerPoint deck for the brand team."
    >
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-panel" />}>
        <Gallery />
      </Suspense>
    </PageFrame>
  );
}

function excerpt(markdown: string | null): string {
  const first = parseBlocks(markdown).flatMap((b) => (b.kind === "ul" || b.kind === "ol" ? b.items : [b.inlines]));
  return first
    .map((i) => plainInline(i))
    .join(" ")
    .slice(0, 320);
}

function statValue(s: ReportStat): string {
  const v = num(s.value);
  return v === null ? String(s.value) : formatValue(v, s.unit === "index" ? undefined : s.unit, "compact");
}

async function Gallery() {
  const user = await requireUser();
  const reports = listReports(user.id);
  if (!reports.length) {
    return (
      <div className="glass rounded-panel px-6 py-10 text-center">
        <ScrollText className="mx-auto mb-3 size-8 text-accent" />
        <p className="text-[14px] font-medium text-ink">No reports yet</p>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-muted">
          Once you’ve approved focus areas and a channel plan in a conversation, ask “{ASK}” and watch it write itself
          onto the stage, section by section, with the map, the driver model and the plan as figures.
        </p>
        <Link
          href={`/explore?ask=${encodeURIComponent(ASK)}`}
          className="bg-aurora mt-5 inline-flex rounded-lg px-4 py-2 text-[13px] font-medium text-white"
        >
          Write one now
        </Link>
      </div>
    );
  }
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {reports.map((r) => (
        <li key={r.id} className="min-w-0">
          <Card r={r} />
        </li>
      ))}
    </ul>
  );
}

function Card({ r }: { r: ReportSummary }) {
  const pdf = r.exports.find((e) => e.kind === "report_pdf");
  const deck = r.exports.find((e) => e.kind === "report_pptx");
  return (
    <Link
      href={`/reports/${r.id}`}
      className="glass group relative flex h-full flex-col gap-3 overflow-hidden rounded-panel p-5 transition-colors hover:border-accent/40"
    >
      <span aria-hidden className="bg-aurora absolute inset-x-0 top-0 h-[3px] opacity-80" />
      <span className="min-w-0">
        <span className="block text-[10.5px] font-semibold tracking-[0.14em] text-accent-2 uppercase">
          Outreach focus plan · v{r.version}
        </span>
        <span className="mt-1 block text-[16px] leading-snug font-semibold tracking-tight text-ink group-hover:text-accent-strong">
          {r.title}
        </span>
        {r.subtitle ? <span className="mt-0.5 block truncate text-[12.5px] text-muted">{r.subtitle}</span> : null}
      </span>
      {r.highlights.length ? (
        <span className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {r.highlights.slice(0, 3).map((h, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: highlights have no ids; their order is fixed
              key={i}
              className={cn("min-w-0 rounded-lg bg-hover/70 px-2.5 py-2", i === 2 && "max-sm:hidden")}
            >
              <span className="block text-[17px] leading-tight font-semibold text-ink tabular-nums">
                {statValue(h)}
              </span>
              <span className="mt-0.5 line-clamp-2 block text-[11px] leading-snug text-subtle">{h.label}</span>
            </span>
          ))}
        </span>
      ) : null}
      {r.summary ? <p className="line-clamp-3 text-[12.5px] leading-relaxed text-muted">{excerpt(r.summary)}</p> : null}
      <span className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3 text-[11.5px] text-subtle">
        <span>
          {r.sections} {r.sections === 1 ? "section" : "sections"}
        </span>
        {FIGURES.filter((f) => r.figures[f.kind]).map(({ kind, icon: Icon, label }) => (
          <span key={kind} className="flex items-center gap-1" title={`${r.figures[kind]} ${label}`}>
            <Icon className="size-3" /> {r.figures[kind]}
          </span>
        ))}
        {pdf ? (
          <span className="flex items-center gap-1 text-danger" title={`PDF of version ${pdf.version}`}>
            <FileText className="size-3" /> PDF
          </span>
        ) : null}
        {deck ? (
          <span className="flex items-center gap-1 text-warning" title={`Deck of version ${deck.version}`}>
            <Presentation className="size-3" /> PPTX
          </span>
        ) : null}
        <span className="ml-auto">
          {r.editedBy === "agent" ? "agent" : "you"} · {timeAgo(r.updatedAt)}
        </span>
      </span>
      {r.threadTitle ? (
        <span className="-mt-1.5 truncate text-[11.5px] text-subtle">From “{r.threadTitle}”</span>
      ) : null}
    </Link>
  );
}
