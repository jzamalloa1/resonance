/**
 * Map color: Midnight Aurora ramps and how values become classes.
 *
 * Generated in OKLCH so lightness moves evenly (web/scripts/verify-map.ts
 * checks it's monotonic), one ramp per job (the dataviz method):
 * - sequential (magnitude): one cyan hue; on the dark map the low end recedes
 *   into the background and the high end glows; flipped in light mode.
 * - diverging (above/below a reference): amber below, cyan above, a neutral
 *   gray midpoint, equal steps per arm.
 * - points (prescribers by brand share): violet, the second sequential
 *   context on screen, so it never reads as the choropleth's scale.
 */

export type Theme = "dark" | "light";

export const SEQUENTIAL: Record<Theme, string[]> = {
  dark: ["#123240", "#094c61", "#006981", "#008aa3", "#00acc3", "#34d1e0", "#7af4fb"],
  light: ["#d8f5f6", "#a6e0e7", "#6cc7d7", "#2ba9c2", "#0089a9", "#006888", "#004a67"],
};

export const DIVERGING: Record<Theme, string[]> = {
  dark: ["#f7b56a", "#cb8b55", "#996845", "#424242", "#328092", "#3eacbc", "#65d9df"],
  light: ["#a14f09", "#c38148", "#e1b98c", "#e8e8e6", "#93cdd3", "#44a1b2", "#057490"],
};

export const POINTS: Record<Theme, string[]> = {
  dark: ["#634d99", "#8063cf", "#9b81f8", "#b5a7ff", "#d2ceff"],
  light: ["#c1b4ec", "#9e85e6", "#7f59db", "#6335be", "#491e98"],
};

/** A prescriber dot without brand data, and the dots' outline. */
export const POINT_PLAIN: Record<Theme, string> = { dark: "#b5a7ff", light: "#6335be" };
/** With brand data: a prescriber whose share is suppressed (under 11) or unknown. */
export const POINT_UNKNOWN: Record<Theme, string> = { dark: "#5b5f70", light: "#b8bccb" };
export const POINT_STROKE: Record<Theme, string> = { dark: "#07080d", light: "#ffffff" };

export interface Classes {
  /** Upper bounds between classes: `breaks.length === colors.length - 1`. */
  breaks: number[];
  colors: string[];
  labels: string[];
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return Number.NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function formatValue(value: number, unit = ""): string {
  const abs = Math.abs(value);
  const text =
    abs >= 10_000
      ? `${Math.round(value / 1000)}k`
      : abs >= 1000
        ? value.toLocaleString("en-US", { maximumFractionDigits: 0 })
        : abs >= 100
          ? value.toFixed(0)
          : abs >= 10
            ? value.toFixed(1).replace(/\.0$/, "")
            : abs >= 1
              ? value.toFixed(1)
              : value.toFixed(2);
  return unit.startsWith("%") ? `${text}%` : unit === "$" ? `$${text}` : text;
}

function labels(breaks: number[], unit: string): string[] {
  const out: string[] = [];
  for (let i = 0; i <= breaks.length; i++) {
    if (i === 0) out.push(`< ${formatValue(breaks[0], unit)}`);
    else if (i === breaks.length) out.push(`≥ ${formatValue(breaks[i - 1], unit)}`);
    else out.push(`${formatValue(breaks[i - 1], unit)}–${formatValue(breaks[i], unit)}`);
  }
  return out;
}

/**
 * Seven quantile classes: each holds about a seventh of the areas. When the
 * lowest value is that common (most areas at 0 untapped, say), it gets the
 * first class to itself and the rest split the other six, so the quantiles
 * don't collapse onto it.
 */
export function sequentialClasses(values: ReadonlyArray<number | null>, theme: Theme, unit = ""): Classes {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  const colors = SEQUENTIAL[theme];
  const atFloor = sorted.findIndex((v) => v > sorted[0]);
  const above = atFloor < 0 ? [] : sorted.slice(atFloor);
  const breaks =
    atFloor >= sorted.length / colors.length && above.length >= colors.length - 1
      ? [
          above[0],
          ...Array.from({ length: colors.length - 2 }, (_, i) => quantile(above, (i + 1) / (colors.length - 1))),
        ]
      : Array.from({ length: colors.length - 1 }, (_, i) => quantile(sorted, (i + 1) / colors.length));
  return { breaks, colors, labels: labels(breaks, unit) };
}

/** Percentiles 0-100 in seven equal bands (already quantiles by construction). */
export function percentileClasses(theme: Theme): Classes {
  const colors = SEQUENTIAL[theme];
  const edges = Array.from({ length: colors.length + 1 }, (_, i) => Math.round((i * 100) / colors.length));
  return {
    breaks: edges.slice(1, -1),
    colors,
    labels: colors.map((_, i) => `${edges[i]}–${edges[i + 1]}`),
  };
}

/**
 * Three classes each side of `midpoint`, symmetric. An index around 100 is
 * split by ratio (½, ¾, 0.9 | 1.1, 4/3, 2); anything else by the quantiles of
 * the distance from the midpoint.
 */
export function divergingClasses(
  values: ReadonlyArray<number | null>,
  midpoint: number,
  theme: Theme,
  unit = "",
): Classes {
  const colors = DIVERGING[theme];
  let breaks: number[];
  if (midpoint > 0 && unit === "index") {
    breaks = [0.5, 0.75, 0.9, 1.1, 4 / 3, 2].map((r) => Math.round(midpoint * r * 1000) / 1000);
  } else {
    const gaps = values
      .filter((v): v is number => v !== null && Number.isFinite(v))
      .map((v) => Math.abs(v - midpoint))
      .sort((a, b) => a - b);
    const [a, b, c] = [0.33, 0.66, 0.9].map((q) => quantile(gaps, q) || 1);
    breaks = [midpoint - c, midpoint - b, midpoint - a, midpoint + a, midpoint + b, midpoint + c];
  }
  return { breaks, colors, labels: labels(breaks, unit) };
}

/** The class index of a value, or -1 when it has none (missing or suppressed). */
export function classOf(value: number | null | undefined, breaks: number[]): number {
  if (value === null || value === undefined || !Number.isFinite(value)) return -1;
  let i = 0;
  while (i < breaks.length && value >= breaks[i]) i++;
  return i;
}

/** Brand share → one of the five violet steps (0, <10%, <20%, <35%, more). */
export const SHARE_BREAKS = [0.0001, 0.1, 0.2, 0.35];
