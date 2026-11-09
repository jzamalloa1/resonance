"use client";

import { ArrowLeft, FileSpreadsheet, Printer } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RateButtons } from "@/components/feedback/rate";
import { Button } from "@/components/ui/button";
import { LinkIcon } from "@/components/ui/link-pending";
import { type DocEdit, getReport, restoreVersion, saveEdit } from "@/lib/reports/client";
import { shown } from "@/lib/reports/draft";
import type { Report, ReportExportRef } from "@/lib/reports/types";
import { useShell } from "@/lib/shell";
import { cn, timeAgo } from "@/lib/utils";
import { ExportButtons } from "./export-buttons";
import { ReportDocument } from "./report-document";
import { ReportHistory, ReportVersionBanner, useReportVersion } from "./report-history";

export interface Attachment {
  id: string;
  filename: string;
  title: string;
  size: number;
  createdAt: number;
}

/**
 * The report page: the document with its contents beside it, every version,
 * the PDF and the deck, ratings on the report and each section, and edits
 * (each saved as a version the agent sees next time). It picks up the agent's
 * newer versions when the tab comes back into focus.
 */
export function ReportReader({
  initial,
  initialExports,
  attachments,
}: {
  initial: Report;
  initialExports: ReportExportRef[];
  attachments: Attachment[];
}) {
  const shell = useShell();
  const [report, setReport] = useState(initial);
  const [exports, setExports] = useState(initialExports);
  const current = useRef(report);
  current.current = report;
  const { preview, show } = useReportVersion(report.id);
  const [active, setActive] = useState<string | null>(null);

  const adopt = useCallback((next: Report) => {
    if (next.version >= current.current.version) setReport(next);
  }, []);

  // The agent may have written a newer version from the conversation.
  useEffect(() => {
    const refresh = () =>
      void getReport(current.current.id)
        .then((r) => {
          adopt(r.report);
          setExports(r.exports);
        })
        .catch(() => {});
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [adopt]);

  // Contents: the section in view.
  useEffect(() => {
    const els = report.doc.sections.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e);
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setActive(top.target.id);
      },
      { rootMargin: "-80px 0px -60% 0px" },
    );
    for (const el of els) observer.observe(el);
    return () => observer.disconnect();
  }, [report.doc.sections]);

  async function edit(fn: DocEdit, note: string) {
    const base = current.current;
    setReport({ ...base, doc: fn(base.doc) });
    try {
      adopt(await saveEdit(base, fn, note));
      toast.success("Saved as a new version");
    } catch (e) {
      setReport(base);
      toast.error(`Couldn’t save: ${(e as Error).message}`);
    }
  }

  const viewing = preview ?? report;
  return (
    <div className="absolute inset-0 overflow-y-auto pt-[52px] pb-24 md:pb-10">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px] overflow-hidden opacity-60 [mask-image:linear-gradient(to_bottom,black_40%,transparent)]">
        <div className="aurora-backdrop">
          <span />
        </div>
      </div>
      <div className="relative mx-auto max-w-6xl px-4 pt-6 md:px-8">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          {/* The way back is the conversation (map, chat and the report beside them); the gallery is one step up. */}
          {report.threadId ? (
            <Button size="sm" variant="secondary" asChild>
              <Link href={`/explore/${report.threadId}`}>
                <LinkIcon>
                  <ArrowLeft className="size-3.5" />
                </LinkIcon>
                Back to the conversation
              </Link>
            </Button>
          ) : null}
          <Link
            href="/reports"
            className="flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12.5px] text-muted hover:bg-hover hover:text-ink"
          >
            {report.threadId ? null : (
              <LinkIcon>
                <ArrowLeft className="size-3.5" />
              </LinkIcon>
            )}
            All reports
          </Link>
          <span className="min-w-0 flex-1 truncate text-[12px] text-subtle">
            v{report.version} · {report.editedBy === "agent" ? "written by the agent" : "edited by you"}{" "}
            {timeAgo(report.updatedAt)}
          </span>
          {report.threadId ? (
            <span className="flex items-center gap-1 text-[12px] text-subtle">
              Rate it
              <RateButtons threadId={report.threadId} kind="report" id={report.id} label={report.title} size="xs" />
            </span>
          ) : null}
          <ReportHistory id={report.id} current={report.version} viewing={preview?.version ?? null} onView={show} />
          <Button size="xs" variant="ghost" asChild>
            <a
              href={`/reports/${report.id}/print?print=1${shell.mask ? "&mask=1" : ""}`}
              target="_blank"
              rel="noreferrer"
            >
              <Printer /> Print
            </a>
          </Button>
          <ExportButtons
            reportId={report.id}
            version={report.version}
            exports={exports}
            onExported={(list) => setExports((old) => [...list, ...old])}
          />
        </div>

        <div className="grid gap-8 lg:grid-cols-[200px_minmax(0,1fr)]">
          <nav aria-label="Contents" className="hidden lg:block">
            <div className="sticky top-6 space-y-4 text-[12.5px]">
              <div>
                <p className="mb-2 text-[10.5px] font-semibold tracking-[0.14em] text-subtle uppercase">Contents</p>
                <ol className="space-y-0.5">
                  {viewing.doc.summary ? (
                    <li>
                      <a
                        href="#rs-summary"
                        className="block rounded-md px-2 py-1 text-muted hover:bg-hover hover:text-ink"
                      >
                        Executive summary
                      </a>
                    </li>
                  ) : null}
                  {viewing.doc.sections.map((s, i) => (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        className={cn(
                          "flex gap-2 rounded-md px-2 py-1 hover:bg-hover hover:text-ink",
                          active === s.id ? "bg-accent-soft text-accent-strong" : "text-muted",
                        )}
                      >
                        <span className="font-mono text-[11px] tabular-nums opacity-70">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0 leading-snug">{s.heading}</span>
                      </a>
                    </li>
                  ))}
                  {viewing.doc.sources.length ? (
                    <li>
                      <a
                        href="#references"
                        className="block rounded-md px-2 py-1 text-muted hover:bg-hover hover:text-ink"
                      >
                        References
                      </a>
                    </li>
                  ) : null}
                </ol>
              </div>
              {attachments.length ? (
                <div>
                  <p className="mb-2 text-[10.5px] font-semibold tracking-[0.14em] text-subtle uppercase">Attached</p>
                  <ul className="space-y-1">
                    {attachments.map((a) => (
                      <li key={a.id}>
                        <a
                          href={`/api/exports/${a.id}`}
                          download={a.filename}
                          className="flex items-center gap-2 rounded-md px-2 py-1 text-muted hover:bg-hover hover:text-ink"
                          title={`${a.title} · ${timeAgo(a.createdAt)}`}
                        >
                          <FileSpreadsheet className="size-3.5 shrink-0 text-good" />
                          <span className="truncate">{a.filename}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </nav>
          <div className="min-w-0 pb-10">
            <ReportDocument
              report={shown(viewing)}
              mask={shell.mask}
              threadId={report.threadId}
              editable={!preview}
              banner={
                preview ? (
                  <ReportVersionBanner
                    preview={preview}
                    current={report.version}
                    onClose={() => show(null)}
                    onRestore={() =>
                      void restoreVersion(report.id, preview.version)
                        .then((r) => {
                          adopt(r);
                          show(null);
                          toast.success(`Restored version ${preview.version} as version ${r.version}`);
                        })
                        .catch((e: Error) => toast.error(`Couldn’t restore: ${e.message}`))
                    }
                  />
                ) : null
              }
              onEditSection={(id, patch) =>
                edit(
                  (doc) => ({
                    ...doc,
                    sections: doc.sections.map((s) => (s.id === id ? { ...s, ...patch, by: "user" as const } : s)),
                  }),
                  `Edited “${patch.heading}”`,
                )
              }
              onRemoveSection={(id) =>
                void edit((doc) => ({ ...doc, sections: doc.sections.filter((s) => s.id !== id) }), "Removed a section")
              }
            />
          </div>
        </div>
      </div>
    </div>
  );
}
