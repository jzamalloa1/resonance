"use client";

import { type Classes, formatValue } from "@/lib/geo/ramps";
import { cn } from "@/lib/utils";

/**
 * A choropleth's key: one swatch per class, low to high, with the break
 * values between them (ranges don't fit seven across a narrow panel). Text
 * stays in ink colors; only the swatches carry the ramp.
 */
export function Legend({
  classes,
  title,
  unit = "",
  note,
  className,
}: {
  classes: Classes;
  title: string;
  unit?: string;
  note?: string;
  className?: string;
}) {
  const n = classes.colors.length;
  return (
    <figure className={cn("space-y-1.5", className)} aria-label={`Legend: ${title}`}>
      <figcaption className="text-[11.5px] font-medium text-muted">{title}</figcaption>
      <div className="flex gap-[2px]" role="img" aria-label={classes.labels.join(", ")}>
        {classes.colors.map((color) => (
          <div key={color} className="h-2.5 min-w-0 flex-1 rounded-[3px]" style={{ background: color }} />
        ))}
      </div>
      <div className="relative h-3.5 text-[10px] text-subtle tabular-nums">
        {classes.breaks.map((b, i) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: breaks are positional and may repeat
            key={i}
            className="absolute -translate-x-1/2 whitespace-nowrap"
            style={{ left: `${((i + 1) / n) * 100}%` }}
          >
            {formatValue(b, unit)}
          </span>
        ))}
      </div>
      {note ? <p className="text-[10.5px] leading-snug text-subtle">{note}</p> : null}
    </figure>
  );
}
