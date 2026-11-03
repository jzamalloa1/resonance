/**
 * The opportunity score, in the browser: a port of agent/analytics/score.py
 * with the same operation order, so both sides agree to the last bits
 * (web/scripts/verify-score.ts checks this file against the Python fixture).
 * Runs on every slider move: about 2,000 areas × 9 features.
 *
 * Per weighted feature: transform (log1p for counts), standardize over the
 * areas that have a value (population SD), clamp to ±3, missing → 0. The raw
 * score is the weighted sum over the sum of |weights|; the percentile ranks
 * areas 0-100, ties sharing the midpoint.
 */

export const CLAMP = 3;

export type Column = ReadonlyArray<number | null>;

function transformed(value: number | null, transform: string): number | null {
  if (value === null || Number.isNaN(value)) return null;
  if (transform === "log1p") return Math.log1p(Math.max(value, 0));
  return value;
}

/** z-scores clamped to ±3 (missing → 0), or null when the column can't be scaled. */
export function standardize(values: Column, transform = "none"): number[] | null {
  const xs = values.map((v) => transformed(v, transform));
  const present = xs.filter((x): x is number => x !== null);
  if (present.length < 2) return null;
  let total = 0;
  for (const x of present) total += x;
  const mean = total / present.length;
  let square = 0;
  for (const x of present) square += (x - mean) * (x - mean);
  const sd = Math.sqrt(square / present.length);
  if (sd === 0) return null;
  return xs.map((x) => (x === null ? 0 : Math.min(CLAMP, Math.max(-CLAMP, (x - mean) / sd))));
}

/** Each area's weighted score in SD units; features are taken in weight order. */
export function rawScores(
  columns: Record<string, Column>,
  weights: Record<string, number>,
  transforms: Record<string, string> = {},
): number[] {
  const first = Object.values(columns)[0];
  const n = first ? first.length : 0;
  const totals = new Array<number>(n).fill(0);
  let norm = 0;
  for (const [key, weight] of Object.entries(weights)) {
    if (!weight || !(key in columns)) continue;
    const z = standardize(columns[key], transforms[key] ?? "none");
    if (z === null) continue;
    norm += Math.abs(weight);
    for (let i = 0; i < n; i++) totals[i] += weight * z[i];
  }
  if (norm === 0) return new Array<number>(n).fill(0);
  return totals.map((t) => t / norm);
}

/** Percentile rank of each score among all of them, 0-100 (ties share the midpoint). */
export function percentiles(scores: ReadonlyArray<number>): number[] {
  const n = scores.length;
  if (n === 0) return [];
  if (n === 1) return [50];
  const order = scores.map((_, i) => i).sort((a, b) => scores[a] - scores[b]);
  const out = new Array<number>(n).fill(0);
  let i = 0;
  while (i < n) {
    let j = i;
    while (j + 1 < n && scores[order[j + 1]] === scores[order[i]]) j++;
    const rank = ((i + (j - i) / 2) / (n - 1)) * 100;
    for (let k = i; k <= j; k++) out[order[k]] = rank;
    i = j + 1;
  }
  return out;
}

export function score(
  columns: Record<string, Column>,
  weights: Record<string, number>,
  transforms: Record<string, string> = {},
): { raw: number[]; percentile: number[] } {
  const raw = rawScores(columns, weights, transforms);
  return { raw, percentile: percentiles(raw) };
}
