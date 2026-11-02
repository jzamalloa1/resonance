"use client";

import {
  ArrowRight,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Trash2,
  Upload,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/run/workspace";
import { cn, timeAgo } from "@/lib/utils";
import {
  ACCEPT,
  analysisPrompt,
  type DatasetView,
  loadDemoPack,
  type ProfileTable,
  summarize,
  type UploadResult,
  uploadFiles,
} from "./upload";

/**
 * The data room: drop the brand team's files, see what the PHI shield did
 * with each, then hand them to the agent. Profiles and approved mappings show
 * up here as the data steward produces them.
 */
export function DataRoom({ initial }: { initial: DatasetView[] }) {
  const router = useRouter();
  const [datasets, setDatasets] = useState(initial);
  const [busy, setBusy] = useState<"upload" | "demo" | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const latest = latestVersions(datasets);
  const count = (s: string) => latest.filter((d) => d.status === s).length;

  async function refresh() {
    const res = await fetch("/api/datasets");
    if (res.ok) setDatasets((await res.json()).datasets);
  }

  async function run(kind: "upload" | "demo", job: () => Promise<UploadResult[]>) {
    setBusy(kind);
    try {
      const results = await job();
      await refresh();
      const errors = results.filter((r): r is { name: string; error: string } => "error" in r);
      toast.success(summarize(results) || "Nothing new", {
        description: errors.map((e) => e.error).join(" ") || undefined,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setBusy(null);
    }
  }

  const onFiles = (files: FileList | File[] | null) => {
    if (files?.length) void run("upload", () => uploadFiles([...files]));
  };

  async function remove(d: DatasetView) {
    const res = await fetch(`/api/datasets/${d.id}`, { method: "DELETE" });
    if (res.ok) setDatasets((all) => all.filter((x) => x.id !== d.id));
  }

  return (
    <div className="space-y-5">
      <section
        aria-label="Upload files"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          onFiles(e.dataTransfer.files);
        }}
        className={cn(
          "glass relative overflow-hidden rounded-panel border-2 border-dashed border-line-strong p-6 transition-colors",
          dragging && "border-accent bg-accent-soft",
        )}
      >
        <div className="flex flex-col items-start gap-4 md:flex-row md:items-center">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-aurora text-white shadow-[0_8px_24px_-8px_var(--rs-accent)]">
            <ShieldCheck className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[15px] font-semibold text-ink">Drop the brand team's files here</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-muted">
              CSV, XLSX, PDF or text, up to 25 MB each. Every file passes the PHI shield before it's stored: patient
              identifiers are blocked, free text is redacted, and counts under 11 are flagged.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                onFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <Button variant="primary" onClick={() => input.current?.click()} disabled={busy !== null}>
              {busy === "upload" ? <Loader2 className="animate-spin" /> : <Upload />}
              Choose files
            </Button>
            <Button onClick={() => run("demo", loadDemoPack)} disabled={busy !== null}>
              {busy === "demo" ? <Loader2 className="animate-spin" /> : <FlaskConical />}
              Load the Velarin demo pack
            </Button>
          </div>
        </div>
      </section>

      {latest.length ? (
        <section className="glass overflow-hidden rounded-panel">
          <header className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
            <h2 className="mr-auto text-[15px] font-semibold tracking-tight text-ink">Files</h2>
            <Badge tone="good">{count("clean")} clean</Badge>
            {count("redacted") ? <Badge tone="warning">{count("redacted")} redacted</Badge> : null}
            {count("blocked") ? <Badge tone="danger">{count("blocked")} blocked</Badge> : null}
            <Button
              size="sm"
              variant="primary"
              className="ml-2"
              onClick={() => router.push(`/explore?ask=${encodeURIComponent(analysisPrompt(latest))}`)}
            >
              Analyze in Explore
              <ArrowRight />
            </Button>
          </header>
          <ul>
            {latest.map((d) => (
              <DatasetRow key={d.id} dataset={d} versions={versionsOf(datasets, d)} onDelete={() => remove(d)} />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function percent(share: number): string {
  return share > 0 && share < 0.01 ? "<1%" : `${Math.round(share * 100)}%`;
}

function latestVersions(all: DatasetView[]): DatasetView[] {
  const newest = new Map<string, DatasetView>();
  for (const d of all) if ((newest.get(d.family)?.version ?? 0) < d.version) newest.set(d.family, d);
  return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function versionsOf(all: DatasetView[], d: DatasetView): number {
  return all.filter((x) => x.family === d.family).length;
}

const SHIELD = {
  clean: { icon: ShieldCheck, tone: "good", label: "Clean" },
  redacted: { icon: ShieldAlert, tone: "warning", label: "Redacted" },
  blocked: { icon: ShieldX, tone: "danger", label: "Blocked" },
} as const;

function DatasetRow({
  dataset: d,
  versions,
  onDelete,
}: {
  dataset: DatasetView;
  versions: number;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const shield = SHIELD[d.status as keyof typeof SHIELD] ?? SHIELD.clean;
  const Kind = d.kind === "table" ? FileSpreadsheet : FileText;
  const redactions = Object.values(d.phi.redactions ?? {}).reduce((a, b) => a + b, 0);
  const small = d.phi.small_cells ?? [];
  return (
    <li className="border-b border-line/70 last:border-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-hover/60"
      >
        <Kind className="size-5 shrink-0 text-subtle" />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate font-mono text-[13px] text-ink">{d.name}</span>
            {versions > 1 ? <Badge tone="outline">v{d.version}</Badge> : null}
            {d.source === "demo" ? <Badge tone="cyan">demo</Badge> : null}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11.5px] text-subtle">
            <span className="tabular-nums">{formatBytes(d.size)}</span>
            {d.phi.rows != null ? <span className="tabular-nums">{d.phi.rows.toLocaleString()} rows</span> : null}
            <span>{timeAgo(d.createdAt)}</span>
            {small.length ? (
              <span className="text-warning">
                small cells in {small.map((s) => `${s.column} (${percent(s.share)})`).join(", ")}
              </span>
            ) : null}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {d.mappingStatus === "approved" ? (
            <Badge tone="accent" className="hidden sm:inline-flex">
              mapped
            </Badge>
          ) : d.profile ? (
            <Badge tone="neutral" className="hidden sm:inline-flex">
              profiled
            </Badge>
          ) : null}
          <Badge tone={shield.tone}>
            <shield.icon />
            {shield.label}
            {d.status === "redacted" && redactions ? ` · ${redactions}` : ""}
          </Badge>
        </span>
        <ChevronRight className={cn("size-4 shrink-0 text-subtle transition-transform", open && "rotate-90")} />
      </button>
      {open ? <DatasetDetail dataset={d} onDelete={onDelete} /> : null}
    </li>
  );
}

function DatasetDetail({ dataset: d, onDelete }: { dataset: DatasetView; onDelete: () => void }) {
  const phi = d.phi;
  return (
    <div className="grid gap-4 border-t border-line/70 bg-hover/40 px-4 py-4 md:grid-cols-2">
      <div className="space-y-3">
        <h3 className="text-[12px] font-semibold tracking-wide text-subtle uppercase">PHI shield</h3>
        {phi.notes?.map((n) => (
          <p key={n} className={cn("text-[12.5px]", d.status === "blocked" ? "text-danger" : "text-muted")}>
            {n}
          </p>
        ))}
        {phi.identifiers?.length ? (
          <ul className="space-y-1 text-[12.5px]">
            {phi.identifiers.map((f) => (
              <li key={f.column} className="flex gap-2">
                <span className="font-mono text-ink">{f.column}</span>
                <span className="text-danger">{f.kind}</span>
                <span className="text-subtle">— {f.reason}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {Object.keys(phi.redactions ?? {}).length ? (
          <p className="text-[12.5px] text-muted">
            Redacted in {phi.redacted_columns?.length ? phi.redacted_columns.join(", ") : "the text"}:{" "}
            {Object.entries(phi.redactions)
              .map(([k, n]) => `${n} ${k}`)
              .join(", ")}
            . The stored copy is the redacted one.
          </p>
        ) : null}
        {phi.small_cells?.length ? (
          <p className="text-[12.5px] text-muted">
            Small cells (1–10): {phi.small_cells.map((s) => `${s.column} ${s.cells.toLocaleString()} cells`).join(", ")}
            . They stay in the file and are suppressed in every score, chart and export.
          </p>
        ) : null}
        {phi.checked_by_model?.length ? (
          <p className="text-[12px] text-subtle">
            Checked by the model (shapes only, never values): {phi.checked_by_model.join(", ")}
          </p>
        ) : null}
        {d.status === "clean" && !phi.small_cells?.length ? (
          <p className="text-[12.5px] text-good">No patient identifiers found.</p>
        ) : null}
        <div className="flex gap-2 pt-1">
          {d.status !== "blocked" ? (
            <Button asChild size="xs" variant="ghost">
              <a href={`/api/datasets/${d.id}/file`}>
                <Download />
                Download
              </a>
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" onClick={onDelete}>
            <Trash2 />
            Delete
          </Button>
        </div>
      </div>
      <div className="space-y-3">
        <h3 className="text-[12px] font-semibold tracking-wide text-subtle uppercase">
          {d.mapping ? "Approved mapping" : d.profile ? "Profile" : "Not profiled yet"}
        </h3>
        {d.mapping ? (
          <MappingTable mapping={d.mapping} />
        ) : d.profile?.tables?.length ? (
          d.profile.tables.map((t) => <ProfileSummary key={t.name} table={t} />)
        ) : (
          <p className="text-[12.5px] text-muted">
            The data steward profiles each file and proposes how its columns map to geography, time, entity and metric.
            You approve or edit the mapping in the chat.
          </p>
        )}
      </div>
    </div>
  );
}

function MappingTable({ mapping }: { mapping: NonNullable<DatasetView["mapping"]> }) {
  return (
    <div>
      {mapping.grain ? <p className="mb-1.5 text-[12px] text-muted">One row per {mapping.grain}</p> : null}
      <table className="w-full text-[12px]">
        <tbody>
          {(mapping.columns ?? []).map((c) => (
            <tr key={c.column} className="border-t border-line/60">
              <td className="py-1 pr-2 font-mono text-ink">{c.column}</td>
              <td className="py-1 pr-2 font-medium text-accent-strong">{c.role}</td>
              <td className="py-1 pr-2 font-mono text-subtle">{c.type}</td>
              <td className="py-1 text-muted">{c.meaning}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProfileSummary({ table }: { table: ProfileTable }) {
  return (
    <div>
      <p className="mb-1 text-[12px] text-muted">
        {table.name}: {table.rows.toLocaleString()} rows × {table.columns.length} columns
      </p>
      <table className="w-full text-[12px]">
        <tbody>
          {table.columns.map((c) => (
            <tr key={c.name} className="border-t border-line/60">
              <td className="py-1 pr-2 font-mono text-ink">{c.name}</td>
              <td className="py-1 pr-2 text-muted">{c.role_hint}</td>
              <td className="py-1 pr-2 font-mono text-subtle">{c.type_hint}</td>
              <td className="py-1 text-right text-subtle tabular-nums">{c.distinct.toLocaleString()} distinct</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
