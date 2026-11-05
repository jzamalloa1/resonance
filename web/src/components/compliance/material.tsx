"use client";

import { Languages, MapPin, PencilLine, ShieldCheck, ShieldX, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
  AUDIENCES,
  CHANNELS,
  CHECKED_FIELDS,
  type Finding,
  LANGUAGES,
  type MaterialArgs,
  WATERMARK,
} from "@/lib/compliance/types";
import { cn } from "@/lib/utils";
import { Excerpt } from "./compliance-flag";

/**
 * Outreach drafts: how one looks (MaterialPaper, with its DRAFT watermark
 * everywhere it appears) and the MLR gate's review of one (MaterialReview:
 * LabelGuard's findings, live as the user edits).
 */

export function MaterialChips({ m }: { m: MaterialArgs }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {m.channel ? <Badge tone="accent">{CHANNELS[m.channel] ?? m.channel}</Badge> : null}
      {m.audience ? (
        <Badge tone="outline">
          <Users /> {AUDIENCES[m.audience] ?? m.audience}
        </Badge>
      ) : null}
      {m.language ? (
        <Badge tone="outline">
          <Languages /> {LANGUAGES[m.language] ?? m.language}
        </Badge>
      ) : null}
      {m.areas?.length ? (
        <Badge tone="outline" title={m.areas.join(", ")}>
          <MapPin /> {m.areas.length === 1 ? m.areas[0] : `${m.areas.length} areas`}
        </Badge>
      ) : null}
    </div>
  );
}

/** `**bold**` inside a line, and nothing else. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/);
  return (
    <>
      {parts.map((part, i) =>
        /^\*\*[^*]+\*\*$/.test(part) ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: static copy
          <strong key={i} className="font-semibold">
            {part.slice(2, -2)}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

const BULLET = /^\s*[-•*]\s+/;

/**
 * Body copy: paragraphs, "- " bullets and **bold**, nothing else (it is a
 * draft, not a page). Runs of bullet lines become a list wherever they sit.
 */
function Copy({ text }: { text: string }) {
  const groups: { bullets: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      groups.push({ bullets: false, lines: [] });
      continue;
    }
    const bullets = BULLET.test(line);
    const last = groups.at(-1);
    if (last && last.bullets === bullets && last.lines.length) last.lines.push(line);
    else groups.push({ bullets, lines: [line] });
  }
  return (
    <div className="space-y-2">
      {groups
        .filter((g) => g.lines.length)
        .map((g, i) =>
          g.bullets ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: static copy
            <ul key={i} className="list-disc space-y-0.5 pl-4">
              {g.lines.map((l, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: static copy
                <li key={j}>
                  <Inline text={l.replace(BULLET, "")} />
                </li>
              ))}
            </ul>
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: static copy
            <p key={i} className="whitespace-pre-wrap">
              <Inline text={g.lines.join("\n")} />
            </p>
          ),
        )}
    </div>
  );
}

/** The draft as a page: headline, copy, call to action, fair balance, under a DRAFT watermark. */
export function MaterialPaper({ m, className }: { m: MaterialArgs; className?: string }) {
  return (
    <article
      className={cn(
        "relative overflow-hidden rounded-lg border border-line bg-[var(--rs-bg-elevated)] text-[13px] leading-relaxed text-ink",
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden select-none"
      >
        <span className="-rotate-[24deg] text-[88px] font-black tracking-[0.2em] text-ink/[0.07]">DRAFT</span>
      </div>
      <div className="relative space-y-3 p-4">
        {m.headline ? <h3 className="text-[16px] leading-snug font-semibold tracking-tight">{m.headline}</h3> : null}
        {m.body ? <Copy text={m.body} /> : null}
        {m.call_to_action ? (
          <p className="inline-block rounded-full bg-accent-soft px-3 py-1 text-[12.5px] font-medium text-accent-strong">
            {m.call_to_action}
          </p>
        ) : null}
        {m.fair_balance ? (
          <div className="rounded-md border border-line px-3 py-2 text-[11.5px] text-muted">
            <p className="mb-0.5 text-[10.5px] font-semibold tracking-wide text-subtle uppercase">
              Important information
            </p>
            <p className="whitespace-pre-wrap">{m.fair_balance}</p>
          </div>
        ) : null}
        {m.references?.length ? (
          <ol className="list-decimal space-y-0.5 pl-4 text-[11px] text-subtle">
            {m.references.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ol>
        ) : null}
      </div>
      <p className="relative border-t border-dashed border-warning/40 bg-warning-soft px-4 py-1.5 text-center text-[10.5px] font-semibold tracking-[0.12em] text-warning uppercase">
        {WATERMARK}
      </p>
    </article>
  );
}

/** LabelGuard over a draft's text, re-run (debounced) as it changes. */
export function useLabelCheck(m: MaterialArgs) {
  const fields = useMemo(
    () => Object.fromEntries(CHECKED_FIELDS.map((k) => [k, m[k] ?? ""])) as Record<string, string>,
    [m],
  );
  const key = JSON.stringify(fields);
  const [state, setState] = useState<{ label: string | null; findings: Finding[]; error?: string } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the text, not the object
  useEffect(() => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/compliance/check", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ fields }),
        signal: ctrl.signal,
      })
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.error ?? r.statusText);
          setState(body);
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") setState({ label: null, findings: [], error: e.message });
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [key]);
  return state;
}

const EDITABLE: { key: keyof MaterialArgs; label: string; rows: number }[] = [
  { key: "headline", label: "Headline", rows: 1 },
  { key: "body", label: "Copy", rows: 6 },
  { key: "call_to_action", label: "Call to action", rows: 1 },
  { key: "fair_balance", label: "Important information (fair balance)", rows: 3 },
];

/**
 * One draft at the MLR gate: the page as it would print, LabelGuard's findings,
 * and the copy to edit. Approving with blocking findings is not possible: the
 * card disables it (`onBlocked`), and the agent's own guard would refuse anyway.
 */
export function MaterialReview({
  material,
  editable,
  onChange,
  onBlocked,
}: {
  material: MaterialArgs;
  editable: boolean;
  onChange: (m: MaterialArgs) => void;
  onBlocked: (findings: Finding[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const check = useLabelCheck(material);
  const blocking = useMemo(() => check?.findings.filter((f) => f.severity === "block") ?? [], [check]);
  const claims = check?.findings.filter((f) => f.severity === "warn") ?? [];
  useEffect(() => onBlocked(blocking), [blocking, onBlocked]);

  return (
    <section className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{material.title ?? "Draft"}</span>
        {editable ? (
          <button
            type="button"
            onClick={() => setEditing(!editing)}
            className="inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline"
          >
            <PencilLine className="size-3" /> {editing ? "Preview" : "Edit copy"}
          </button>
        ) : null}
      </div>
      <MaterialChips m={material} />
      {editing ? (
        <div className="space-y-2">
          {EDITABLE.map(({ key, label, rows }) => (
            <label key={key} className="block">
              <span className="mb-0.5 block text-[11px] text-subtle">{label}</span>
              <textarea
                value={String(material[key] ?? "")}
                rows={rows}
                onChange={(e) => onChange({ ...material, [key]: e.target.value })}
                className="w-full resize-y rounded-lg border border-line bg-panel-solid px-2 py-1.5 text-[12.5px] text-ink outline-none focus:border-accent"
              />
            </label>
          ))}
        </div>
      ) : (
        <MaterialPaper m={material} />
      )}
      <div
        className={cn(
          "rounded-lg border px-2.5 py-2 text-[12px]",
          blocking.length ? "border-danger/40 bg-danger-soft" : "border-good/30 bg-good-soft",
        )}
      >
        <p className="flex items-center gap-1.5 font-medium text-ink">
          {blocking.length ? (
            <ShieldX className="size-3.5 text-danger" />
          ) : (
            <ShieldCheck className="size-3.5 text-good" />
          )}
          {check === null
            ? "LabelGuard is checking…"
            : check.error
              ? `LabelGuard couldn’t check: ${check.error}`
              : !check.label
                ? "LabelGuard: no label saved, so nothing to check against"
                : blocking.length
                  ? `LabelGuard: ${blocking.length} off-label ${blocking.length === 1 ? "phrase" : "phrases"}. Edit or reject.`
                  : `LabelGuard: on label (${check.label})`}
        </p>
        {[...blocking, ...claims].length ? (
          <ul className="mt-1.5 space-y-1">
            {[...blocking, ...claims].map((f) => (
              <li key={`${f.field}-${f.start}`} className="leading-snug">
                <span className={f.severity === "block" ? "text-danger" : "text-warning"}>
                  {f.severity === "block" ? "Off label" : "Claim"} · {f.field}:
                </span>{" "}
                <span className="text-muted">{f.reason}</span>
                <Excerpt finding={f} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
