"use client";

import { Download, FileText, Loader2, Presentation } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { downloadUrl, exportFiles } from "@/lib/reports/client";
import type { ReportExportRef } from "@/lib/reports/types";
import { useShell } from "@/lib/shell";
import { cn, timeAgo } from "@/lib/utils";

/**
 * The report's PDF and deck: made on request (a headless browser prints the
 * report's print page, about 10-30 seconds) and kept, so each version's files
 * can be downloaded again. The demo mask carries into the files.
 */

const FORMATS = {
  pdf: { label: "PDF", icon: FileText, kind: "report_pdf" },
  pptx: { label: "PowerPoint", icon: Presentation, kind: "report_pptx" },
} as const;

function download(id: string, filename: string) {
  const a = document.createElement("a");
  a.href = downloadUrl(id);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function ExportButtons({
  reportId,
  version,
  exports,
  onExported,
  size = "xs",
  className,
}: {
  reportId: string;
  version: number;
  exports: ReportExportRef[];
  onExported?: (list: ReportExportRef[]) => void;
  size?: "xs" | "sm";
  className?: string;
}) {
  const { mask } = useShell();
  const [busy, setBusy] = useState<keyof typeof FORMATS | null>(null);

  async function make(format: keyof typeof FORMATS) {
    const ready = exports.find((e) => e.kind === FORMATS[format].kind && e.version === version && e.mask === mask);
    if (ready) {
      download(ready.id, ready.filename);
      return;
    }
    setBusy(format);
    const id = toast.loading(format === "pdf" ? "Printing the PDF…" : "Building the deck…");
    try {
      const made = await exportFiles(reportId, [format], mask);
      const list = made.map((e) => ({
        id: e.id,
        kind: e.kind,
        filename: e.filename,
        size: e.size,
        version: typeof e.meta.version === "number" ? e.meta.version : version,
        mask,
        createdAt: e.createdAt,
      }));
      onExported?.(list);
      const file = list[0];
      toast.success(`${FORMATS[format].label} ready`, {
        id,
        description: String(made[0]?.meta.detail ?? file?.filename ?? ""),
        action: file ? { label: "Download", onClick: () => download(file.id, file.filename) } : undefined,
      });
      if (file) download(file.id, file.filename);
    } catch (e) {
      toast.error(`Couldn’t export: ${(e as Error).message}`, { id });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={cn("flex items-center gap-1", className)}>
      {(Object.keys(FORMATS) as (keyof typeof FORMATS)[]).map((f) => {
        const { label, icon: Icon } = FORMATS[f];
        const last = exports.find((e) => e.kind === FORMATS[f].kind && e.version === version && e.mask === mask);
        return (
          <Tooltip
            key={f}
            content={last ? `Version ${version}, made ${timeAgo(last.createdAt)}: download` : `Make the ${label}`}
            side="bottom"
          >
            <Button size={size} variant="outline" disabled={!!busy} onClick={() => void make(f)}>
              {busy === f ? <Loader2 className="animate-spin" /> : last ? <Download /> : <Icon />}
              {label}
            </Button>
          </Tooltip>
        );
      })}
    </div>
  );
}
