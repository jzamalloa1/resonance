"use client";

import { ExternalLink, FileText, Loader2, ShieldX } from "lucide-react";
import Link from "next/link";
import { RateButtons } from "@/components/feedback/rate";
import { Badge } from "@/components/ui/badge";
import { type MaterialArgs, materialOf } from "@/lib/compliance/types";
import { useArtifact } from "@/lib/geo/data";
import { toolResultText } from "@/lib/run/tools";
import { useShell } from "@/lib/shell";
import { MaterialChips, MaterialPaper } from "./material";

function parse(result: unknown): Record<string, unknown> | null {
  const text = result == null ? "" : toolResultText(result);
  try {
    return text.startsWith("{") ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** `draft_outreach_material` in the chat: the saved draft, or why LabelGuard stopped it. */
export function MaterialCall({ args, status, result }: { args?: unknown; status?: string; result?: unknown }) {
  const shell = useShell();
  const r = status === "complete" ? parse(result) : null;
  const id = typeof r?.material === "string" ? r.material : null;
  const artifact = useArtifact(id).data;
  const draft = ((args as { material?: MaterialArgs } | undefined)?.material ?? {}) as MaterialArgs;

  if (r?.error) {
    const findings = (r.findings as { field: string; term: string; reason: string }[] | undefined) ?? [];
    const rejected = /rejected/i.test(String(r.error));
    return (
      <div className="my-2 rounded-xl border border-danger/35 bg-danger-soft px-3 py-2.5 text-[12.5px]">
        <p className="flex items-center gap-1.5 font-medium text-ink">
          <ShieldX className="size-4 text-danger" />
          {rejected ? "Rejected at the MLR gate" : "LabelGuard blocked this draft"}
          {draft.title ? <span className="truncate font-normal text-muted">· {draft.title}</span> : null}
        </p>
        {findings.length ? (
          <ul className="mt-1 space-y-0.5 text-muted">
            {findings.map((f) => (
              <li key={`${f.field}-${f.term}`}>
                {f.field}: {f.reason}
              </li>
            ))}
          </ul>
        ) : null}
        <p className="mt-1 text-[11.5px] text-subtle">The agent revises it to the label.</p>
      </div>
    );
  }

  if (!id) {
    return (
      <div className="my-2 flex items-center gap-2 rounded-xl border border-line bg-panel-solid/70 px-3 py-2 text-[12.5px] text-muted">
        <Loader2 className="size-3.5 animate-spin text-accent" />
        Drafting {draft.title ? `“${draft.title}”` : "outreach copy"}…
      </div>
    );
  }

  const m = artifact ? materialOf(artifact as never) : draft;
  return (
    <div className="my-2 space-y-2 rounded-xl border border-line bg-panel-solid/70 p-3">
      <div className="flex items-center gap-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-warning-soft text-warning">
          <FileText className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{m.title ?? draft.title}</span>
        <Badge tone="warning">Draft · pending MLR</Badge>
      </div>
      <MaterialChips m={m} />
      <MaterialPaper m={m} className="max-h-72 overflow-y-auto" />
      <div className="flex items-center gap-2">
        <Link
          href={`/materials/${id}`}
          target="_blank"
          className="inline-flex items-center gap-1 text-[12px] text-accent hover:underline"
        >
          Open the draft <ExternalLink className="size-3" />
        </Link>
        <RateButtons
          threadId={shell.threadId}
          kind="material"
          id={id}
          label={m.title ?? undefined}
          size="xs"
          className="ml-auto"
        />
      </div>
    </div>
  );
}
