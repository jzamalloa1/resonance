"use client";

import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { SourceChips } from "@/components/charts/source-chips";
import { compact, formatValue, num } from "@/lib/charts/format";
import type { Stat } from "@/lib/dashboards/types";
import { cn } from "@/lib/utils";

/** The delta: a relative change ("%"), points, or the value's unit (percents change by points). */
function formatDelta(delta: number, unit?: string, deltaUnit?: "%" | "pts"): string {
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "±";
  const abs = Math.abs(delta);
  if (deltaUnit === "%") return `${sign}${compact(abs)}%`;
  if (deltaUnit === "pts") return `${sign}${compact(abs)} pts`;
  if (unit === "%") return `${sign}${compact(abs)} pts`;
  if (unit === "share") return `${sign}${compact(abs * 100)} pts`;
  return `${sign}${formatValue(abs, unit, "compact")}`;
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const points = values.map((v, i) => [(i / (values.length - 1)) * 100, 28 - ((v - lo) / span) * 24] as const);
  const [lx, ly] = points[points.length - 1];
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-8 w-full overflow-visible" aria-hidden="true">
      <polyline
        points={points.map(([x, y]) => `${x},${y}`).join(" ")}
        fill="none"
        stroke="var(--rs-text-subtle)"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={lx} cy={ly} r={2.5} fill="var(--rs-accent)" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/**
 * A stat tile (the dataviz contract): the value in proportional figures,
 * auto-compacted; a signed delta against a named period, colored by whether
 * its direction is good news, with an arrow and words (never color alone);
 * an optional sparkline in the de-emphasis ink with the latest point lit.
 */
export function StatBody({ stat }: { stat: Stat }) {
  const value = num(stat.value);
  const delta = stat.delta;
  const direction = delta === undefined || delta === 0 ? 0 : delta > 0 ? 1 : -1;
  const good = !stat.good || direction === 0 ? null : direction > 0 === (stat.good === "up");
  const Arrow = direction > 0 ? ArrowUpRight : direction < 0 ? ArrowDownRight : Minus;
  // Three rows that fit the smallest stat tile at any width: number and
  // sparkline, the label, then the change and the source on one line.
  return (
    <div className="flex h-full min-h-0 flex-col justify-between gap-1">
      <div className="flex items-end gap-3">
        <div className="flex shrink-0 items-baseline gap-1.5">
          <span className="text-[30px] leading-none font-semibold tracking-[-0.02em] text-ink">
            {value === null
              ? String(stat.value)
              : // Its own units ("NBRx/yr") go small beside the number, not into it.
                formatValue(value, ["%", "$", "share"].includes(stat.unit ?? "") ? stat.unit : undefined, "compact")}
          </span>
          {stat.unit && !["%", "$", "share"].includes(stat.unit) ? (
            <span className="text-[12px] text-muted">{stat.unit}</span>
          ) : null}
        </div>
        {stat.sparkline?.length ? (
          <div className="ml-auto min-w-0 max-w-[160px] flex-1">
            <Sparkline values={stat.sparkline} />
          </div>
        ) : null}
      </div>
      {stat.label ? (
        <p className="truncate text-[11.5px] leading-snug text-muted" title={stat.label}>
          {stat.label}
        </p>
      ) : null}
      {delta !== undefined || stat.source ? (
        <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
          {delta !== undefined ? (
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap",
                good === null
                  ? "bg-hover text-muted"
                  : good
                    ? "bg-good-soft text-good"
                    : "bg-warning-soft text-warning",
              )}
            >
              <Arrow className="size-3" />
              {formatDelta(delta, stat.unit, stat.delta_unit)}
              {stat.delta_label ? <span className="font-normal opacity-80">&nbsp;{stat.delta_label}</span> : null}
            </span>
          ) : null}
          {stat.source ? (
            <SourceChips sources={[stat.source]} className="min-w-0 flex-nowrap [&>span]:min-w-0 [&>span]:truncate" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** **bold** and `code` inside a line, as elements (never HTML). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    const key = `${i}-${part.slice(0, 8)}`;
    if (part.startsWith("**") && part.endsWith("**"))
      return (
        <strong key={key} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    if (part.startsWith("`") && part.endsWith("`"))
      return (
        <code key={key} className="rounded bg-hover px-1 font-mono text-[11.5px]">
          {part.slice(1, -1)}
        </code>
      );
    return <Fragment key={key}>{part}</Fragment>;
  });
}

/** A note tile: paragraphs, bullet lists, bold and code. */
export function TextBody({ text }: { text: string }) {
  const blocks = text.trim().split(/\n\s*\n/);
  return (
    <div className="h-full space-y-2 overflow-y-auto text-[12.5px] leading-relaxed text-muted">
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim());
        const key = `${i}-${block.slice(0, 12)}`;
        if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
          return (
            <ul key={key} className="list-disc space-y-0.5 pl-4 marker:text-subtle">
              {lines.map((l) => (
                <li key={l}>{inline(l.replace(/^\s*[-*]\s+/, ""))}</li>
              ))}
            </ul>
          );
        }
        return <p key={key}>{inline(lines.join(" "))}</p>;
      })}
    </div>
  );
}
