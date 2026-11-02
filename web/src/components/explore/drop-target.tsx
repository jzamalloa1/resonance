"use client";

import { Loader2, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { analysisPrompt, type DatasetView, summarize, uploadFiles } from "@/components/data-room/upload";
import { useShell } from "@/lib/shell";

/**
 * Drop files anywhere on Explore: they go to the data room through the PHI
 * shield, then the agent is told what arrived (and what was blocked).
 */
export function DropTarget() {
  const shell = useShell();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const depth = useRef(0);

  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current += 1;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setOver(false);
    };
    const overHandler = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = async (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (!files.length) return;
      setBusy(true);
      try {
        const results = await uploadFiles(files);
        const datasets = results.flatMap((r) => ("dataset" in r ? [r.dataset as DatasetView] : []));
        toast.success(summarize(results) || "Nothing new", {
          description: results.flatMap((r) => ("error" in r ? [r.error] : [])).join(" ") || undefined,
        });
        if (datasets.some((d) => d.status !== "blocked")) shell.ask(analysisPrompt(datasets));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Upload failed");
      } finally {
        setBusy(false);
      }
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", overHandler);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", overHandler);
      window.removeEventListener("drop", drop);
    };
  }, [shell.ask]);

  return (
    <AnimatePresence>
      {over || busy ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="pointer-events-none absolute inset-3 z-30 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-[color-mix(in_oklab,var(--rs-bg)_70%,transparent)] backdrop-blur-sm"
        >
          <div className="glass-strong max-w-sm rounded-2xl p-6 text-center">
            <span className="mx-auto mb-3 grid size-12 place-items-center rounded-xl bg-aurora text-white">
              {busy ? <Loader2 className="size-6 animate-spin" /> : <ShieldCheck className="size-6" />}
            </span>
            <p className="text-[15px] font-semibold text-ink">
              {busy ? "Scanning for patient identifiers…" : "Drop to add to the data room"}
            </p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
              Every file passes the PHI shield first. Then the agent loads, profiles and maps what's usable.
            </p>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
