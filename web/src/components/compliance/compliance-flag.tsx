"use client";

import { ChevronRight, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { ComplianceFlag, Finding } from "@/lib/compliance/types";
import { cn } from "@/lib/utils";

/** LabelGuard's flag under a reply that pointed outreach outside the label. */
export function ComplianceFlagCard({ flag }: { flag: ComplianceFlag }) {
  const [open, setOpen] = useState(false);
  const terms = [...new Set(flag.findings.map((f) => `“${f.term}”`))];
  return (
    <div className="my-1.5 rounded-xl border border-warning/40 bg-warning-soft px-3 py-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-start gap-2 text-left"
      >
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
        <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-ink">
          <span className="font-medium">LabelGuard:</span> this reply mentions {terms.join(", ")}, outside the label (
          {flag.label}). Don’t use it in outreach as written.
        </span>
        <ChevronRight
          className={cn("mt-0.5 size-3.5 shrink-0 text-subtle transition-transform", open && "rotate-90")}
        />
      </button>
      {open ? (
        <ul className="mt-2 space-y-1.5 border-t border-warning/25 pt-2">
          {flag.findings.map((f) => (
            <li key={`${f.start}-${f.term}`} className="text-[12px] leading-snug">
              <span className="text-muted">{f.reason}</span>
              <Excerpt finding={f} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The sentence around a finding, with the finding marked. */
export function Excerpt({ finding, className }: { finding: Finding; className?: string }) {
  const at = finding.excerpt.toLowerCase().indexOf(finding.term.toLowerCase());
  if (at < 0) return <span className={cn("block text-subtle italic", className)}>{finding.excerpt}</span>;
  return (
    <span className={cn("block text-subtle italic", className)}>
      {finding.excerpt.slice(0, at)}
      <mark
        className={cn(
          "rounded px-0.5 not-italic",
          finding.severity === "block" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning",
        )}
      >
        {finding.excerpt.slice(at, at + finding.term.length)}
      </mark>
      {finding.excerpt.slice(at + finding.term.length)}
    </span>
  );
}
