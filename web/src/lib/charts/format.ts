/**
 * Numbers and labels for charts, tiles and tables. Units come from the spec
 * (`units[column]`): "%" (already a percent), "share" (0-1, shown as a
 * percent), "$", "index", or any short unit written after the number.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

export function num(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function trim(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/** 1st, 2nd, 3rd, 11th, 52nd: a percentile's rank. */
export function ordinal(value: number): string {
  const n = Math.round(value);
  const abs = Math.abs(n);
  const suffix = abs % 100 >= 11 && abs % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][abs % 10] ?? "th");
  return `${n}${suffix}`;
}

/** 1.2K, 34K, 1.2M: axis ticks and tile values. */
export function compact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1e9) return `${trim((value / 1e9).toFixed(abs >= 1e10 ? 0 : 1))}B`;
  if (abs >= 1e6) return `${trim((value / 1e6).toFixed(abs >= 1e7 ? 0 : 1))}M`;
  if (abs >= 1e3) return `${trim((value / 1e3).toFixed(abs >= 1e4 ? 0 : 1))}K`;
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 10) return trim(value.toFixed(1));
  if (abs === 0) return "0";
  return trim(value.toFixed(abs >= 1 ? 1 : 2));
}

/** 1,234 or 12.3: tooltips and tables, where the exact value matters. */
export function full(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : 3;
  return value.toLocaleString("en-US", { maximumFractionDigits: digits });
}

function withUnit(text: string, value: number, unit: string | undefined): string {
  if (!unit) return text;
  if (unit === "%") return `${text}%`;
  if (unit === "$") return value < 0 ? `−$${text.replace("-", "")}` : `$${text}`;
  if (unit === "index") return text;
  return `${text} ${unit}`;
}

export function formatValue(value: unknown, unit?: string, mode: "compact" | "full" = "full"): string {
  const n = num(value);
  if (n === null) return value === null || value === undefined || value === "" ? "—" : String(value);
  if (unit === "share") return `${trim((n * 100).toFixed(Math.abs(n) >= 0.1 ? 0 : 1))}%`;
  return withUnit(mode === "compact" ? compact(n) : full(n), n, unit);
}

/** A category label: dates as "Mar 4" (ticks) or "Mar 4, 2026" (tooltips). */
export function formatCategory(value: unknown, long = false): string {
  if (value === null || value === undefined) return "—";
  const text = String(value);
  if (ISO_DATE.test(text)) {
    const date = new Date(`${text.slice(0, 10)}T00:00:00Z`);
    if (!Number.isNaN(date.getTime())) {
      return date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        ...(long ? { year: "numeric" } : {}),
        timeZone: "UTC",
      });
    }
  }
  return text;
}

/** The display name of a column: the spec's label, else the column name made readable. */
export function columnLabel(column: string, labels?: Record<string, string>): string {
  const given = labels?.[column];
  if (given) return given;
  const words = column.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
