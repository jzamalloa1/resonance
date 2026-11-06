import type { ChartData } from "@/lib/charts/spec";
import { type Rating, TARGET_KINDS, type TargetKind } from "./types";

/**
 * Agent quality from the user's ratings: totals, the thumbs-up share over
 * time, by target and by depth, and the reasons given. Pure, so the Feedback
 * page computes it on the server and scripts can check it.
 */

export interface Split {
  up: number;
  down: number;
  /** Share of thumbs up, 0-100 (null without ratings). */
  share: number | null;
}

export interface FeedbackStats {
  total: number;
  up: number;
  share: number | null;
  comments: number;
  onTrace: number;
  byKind: Record<TargetKind, Split>;
  byDepth: Record<"quick" | "deep", Split>;
  reasons: { reason: string; score: 1 | -1; count: number }[];
  /** Weekly counts and share (0-1), oldest first: [week, Good, Not good] and [week, share]. */
  weekly: ChartData;
  weeklyShare: ChartData;
}

function split(up: number, down: number): Split {
  return { up, down, share: up + down ? Math.round((up / (up + down)) * 100) : null };
}

const DAY = 86_400_000;

/** Monday 00:00 UTC of the week holding `t`. */
export function weekOf(t: number): number {
  const d = new Date(t);
  const monday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY;
  return monday;
}

function weekLabel(t: number): string {
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function feedbackStats(ratings: Rating[], now: number, weeks = 12): FeedbackStats {
  const up = ratings.filter((r) => r.score === 1).length;
  const kind = (k: TargetKind) => {
    const mine = ratings.filter((r) => r.targetKind === k);
    return split(mine.filter((r) => r.score === 1).length, mine.filter((r) => r.score === -1).length);
  };
  const depth = (d: string) => {
    const mine = ratings.filter((r) => r.depth === d);
    return split(mine.filter((r) => r.score === 1).length, mine.filter((r) => r.score === -1).length);
  };
  const reasons = new Map<string, { reason: string; score: 1 | -1; count: number }>();
  for (const r of ratings) {
    if (!r.reason) continue;
    const key = `${r.score}:${r.reason}`;
    const hit = reasons.get(key) ?? { reason: r.reason, score: r.score, count: 0 };
    hit.count += 1;
    reasons.set(key, hit);
  }
  const first = weekOf(now) - (weeks - 1) * 7 * DAY;
  const buckets = Array.from({ length: weeks }, (_, i) => ({ at: first + i * 7 * DAY, up: 0, down: 0 }));
  for (const r of ratings) {
    const i = Math.round((weekOf(r.updatedAt) - first) / (7 * DAY));
    if (i >= 0 && i < weeks) buckets[i][r.score === 1 ? "up" : "down"] += 1;
  }
  return {
    total: ratings.length,
    up,
    share: split(up, ratings.length - up).share,
    comments: ratings.filter((r) => r.comment).length,
    onTrace: ratings.filter((r) => r.langsmith === "sent").length,
    byKind: Object.fromEntries(TARGET_KINDS.map((k) => [k, kind(k)])) as Record<TargetKind, Split>,
    byDepth: { quick: depth("quick"), deep: depth("deep") },
    reasons: [...reasons.values()].sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    weekly: {
      columns: ["week", "Good", "Not good"],
      rows: buckets.map((b) => [weekLabel(b.at), b.up, b.down]),
    },
    weeklyShare: {
      columns: ["week", "share"],
      rows: buckets.map((b) => [weekLabel(b.at), b.up + b.down ? b.up / (b.up + b.down) : null]),
    },
  };
}
