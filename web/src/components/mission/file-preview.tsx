"use client";

import { AlertTriangle, ArrowDown, ArrowUp, ChevronRight, Download, FileQuestion } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { fileKind, formatBytes } from "@/lib/run/workspace";
import { cn } from "@/lib/utils";

/**
 * One sandbox file: a table head, a JSON tree, code, an image, a PDF or a
 * video. Previews come through the owner-checked workspace routes; opening
 * one wakes a sleeping sandbox, which can take a few seconds.
 */

type Column = { name: string; dtype: string };
type Preview =
  | { kind: "table"; columns: Column[]; rows: unknown[][]; total_rows: number | null; sheet?: string; size: number }
  | { kind: "json"; value: unknown; size: number }
  | { kind: "text"; text: string; language: string; truncated?: boolean; size: number }
  | { kind: "image" | "pdf" | "video" | "binary"; size: number }
  | { kind: "error"; error: string; size?: number };

function fileUrl(threadId: string, path: string, mode: "preview" | "raw" | "download") {
  return `/api/workspace/${encodeURIComponent(threadId)}/file?${new URLSearchParams({ path, mode })}`;
}

export function FilePreview({ threadId, path, version }: { threadId: string; path: string; version: number }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [slow, setSlow] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refetch when the file changes (version)
  useEffect(() => {
    let live = true;
    setPreview(null);
    setSlow(false);
    const timer = setTimeout(() => live && setSlow(true), 1500);
    const kind = fileKind(path);
    if (kind === "image" || kind === "pdf" || kind === "video") {
      setPreview({ kind, size: 0 });
      clearTimeout(timer);
      return;
    }
    fetch(fileUrl(threadId, path, "preview"))
      .then(async (res) => {
        const body = await res.json();
        if (!live) return;
        setPreview(res.ok ? (body as Preview) : { kind: "error", error: body.error ?? `Error ${res.status}` });
      })
      .catch(() => live && setPreview({ kind: "error", error: "Couldn't reach the server." }))
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [threadId, path, version]);

  const raw = fileUrl(threadId, path, "raw");
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-muted" title={path}>
          {path.replace(/^\/workspace\//, "")}
        </span>
        {preview && "size" in preview && preview.size ? (
          <span className="text-[11px] tabular-nums text-subtle">{formatBytes(preview.size)}</span>
        ) : null}
        <Button asChild variant="ghost" size="xs">
          <a href={fileUrl(threadId, path, "download")} download>
            <Download />
            Download
          </a>
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {!preview ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-3/5" />
            {slow ? <p className="pt-2 text-[12px] text-subtle">Waking the sandbox…</p> : null}
          </div>
        ) : preview.kind === "table" ? (
          <TablePreview preview={preview} />
        ) : preview.kind === "json" ? (
          <div className="p-3 font-mono text-[11.5px]">
            <JsonNode value={preview.value} depth={0} />
          </div>
        ) : preview.kind === "text" ? (
          <CodePreview text={preview.text} truncated={preview.truncated} />
        ) : preview.kind === "image" ? (
          <div className="grid min-h-full place-items-center p-3">
            {/* biome-ignore lint/performance/noImgElement: a private, same-origin file; next/image can't optimize it */}
            <img src={raw} alt={path} className="max-h-full max-w-full rounded-lg" />
          </div>
        ) : preview.kind === "pdf" ? (
          <iframe src={raw} title={path} className="size-full min-h-[320px] bg-white" />
        ) : preview.kind === "video" ? (
          // biome-ignore lint/a11y/useMediaCaption: browser recordings have no speech
          <video src={raw} controls className="max-h-full w-full bg-black" />
        ) : preview.kind === "error" ? (
          <Notice icon={<AlertTriangle />} text={preview.error} tone="danger" />
        ) : (
          <Notice icon={<FileQuestion />} text="No preview for this kind of file. Download it to open it." />
        )}
      </div>
    </div>
  );
}

function Notice({ icon, text, tone }: { icon: React.ReactNode; text: string; tone?: "danger" }) {
  return (
    <div className="flex items-start gap-2 p-4 text-[12.5px] text-muted [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0">
      <span className={cn(tone === "danger" ? "text-danger" : "text-subtle")}>{icon}</span>
      {text}
    </div>
  );
}

const NUMERIC = /^(int|uint|float|double|decimal)/;
const looksNumeric = (v: unknown) => typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v));

function TablePreview({ preview }: { preview: Extract<Preview, { kind: "table" }> }) {
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null);
  const numeric = useMemo(
    () =>
      preview.columns.map(
        (c, i) => NUMERIC.test(c.dtype) || preview.rows.slice(0, 50).every((r) => r[i] == null || looksNumeric(r[i])),
      ),
    [preview],
  );
  const rows = useMemo(() => {
    if (!sort) return preview.rows;
    const { col, dir } = sort;
    return [...preview.rows].sort((a, b) => {
      const x = a[col];
      const y = b[col];
      if (x == null) return 1;
      if (y == null) return -1;
      return numeric[col] ? (Number(x) - Number(y)) * dir : String(x).localeCompare(String(y)) * dir;
    });
  }, [preview.rows, sort, numeric]);

  return (
    <div className="min-w-full">
      <table className="w-max min-w-full border-separate border-spacing-0 text-[11.5px]">
        <thead className="sticky top-0 z-[1] bg-panel-solid">
          <tr>
            {preview.columns.map((c, i) => (
              <th
                key={c.name}
                scope="col"
                aria-sort={sort?.col === i ? (sort.dir === 1 ? "ascending" : "descending") : undefined}
                className={cn("border-b border-line px-2.5 py-1.5 font-medium text-subtle", numeric[i] && "text-right")}
              >
                <button
                  type="button"
                  className="inline-flex items-center gap-1 hover:text-ink"
                  onClick={() =>
                    setSort((s) => (s?.col === i ? { col: i, dir: s.dir === 1 ? -1 : 1 } : { col: i, dir: 1 }))
                  }
                >
                  {c.name}
                  {sort?.col === i ? (
                    sort.dir === 1 ? (
                      <ArrowUp className="size-3" />
                    ) : (
                      <ArrowDown className="size-3" />
                    )
                  ) : null}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="font-mono">
          {rows.map((row, r) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: preview rows have no identity of their own
            <tr key={r} className="hover:bg-hover">
              {row.map((cell, i) => (
                <td
                  // biome-ignore lint/suspicious/noArrayIndexKey: cells are positional
                  key={i}
                  className={cn(
                    "max-w-[260px] truncate border-b border-line/60 px-2.5 py-1 text-muted",
                    numeric[i] && "text-right tabular-nums",
                  )}
                >
                  {cell == null ? <span className="text-subtle">—</span> : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-3 py-2 text-[11px] text-subtle">
        {preview.sheet ? `Sheet “${preview.sheet}” · ` : ""}
        Showing {preview.rows.length.toLocaleString()}
        {preview.total_rows != null ? ` of ${preview.total_rows.toLocaleString()}` : ""} rows
      </p>
    </div>
  );
}

function CodePreview({ text, truncated }: { text: string; truncated?: boolean }) {
  const lines = text.split("\n");
  return (
    <pre className="p-3 font-mono text-[11.5px] leading-[1.6]">
      {lines.map((line, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional
        <div key={i} className="flex">
          <span className="mr-4 inline-block w-8 shrink-0 text-right text-subtle/70 select-none">{i + 1}</span>
          <span className="whitespace-pre-wrap break-all text-muted">{line || " "}</span>
        </div>
      ))}
      {truncated ? <p className="mt-2 text-subtle">… truncated; download for the whole file.</p> : null}
    </pre>
  );
}

function JsonNode({ value, depth, name }: { value: unknown; depth: number; name?: string }) {
  const label = name !== undefined ? <span className="text-accent-2">{name}: </span> : null;
  if (value === null || typeof value !== "object") {
    const tone = typeof value === "string" ? "text-good" : typeof value === "number" ? "text-warning" : "text-accent";
    return (
      <div className="truncate">
        {label}
        <span className={tone}>{typeof value === "string" ? JSON.stringify(value) : String(value)}</span>
      </div>
    );
  }
  const entries = Array.isArray(value) ? value.map((v, i) => [String(i), v] as const) : Object.entries(value);
  const summary = Array.isArray(value) ? `[${value.length}]` : `{${entries.length}}`;
  return (
    <details open={depth < 2} className="group">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-muted marker:hidden">
        <ChevronRight className="size-3 text-subtle transition-transform group-open:rotate-90" />
        {label}
        <span className="text-subtle">{summary}</span>
      </summary>
      <div className="ml-3 border-l border-line pl-3">
        {entries.slice(0, 500).map(([k, v]) => (
          <JsonNode key={k} name={k} value={v} depth={depth + 1} />
        ))}
      </div>
    </details>
  );
}
