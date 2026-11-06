/**
 * Zero-cost checks for the focus plan's browser code:
 * - the budget optimizer matches the Python one on the shared fixture
 *   (agent/tests/fixtures/optimizer-parity.json);
 * - focus and driver state readers, the plan artifact helpers.
 *
 *   npm run verify:plan
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { Artifact } from "../src/lib/geo/types";
import { allocate, response, spendAt } from "../src/lib/plan/optimizer";
import { channelColor, planCurves, readDrivers, readFocus, usd } from "../src/lib/plan/types";

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};
const close = (a: number, b: number, rel = 1e-9, abs = 1e-9) => Math.abs(a - b) <= Math.max(abs, rel * Math.abs(b));

// ---------------------------------------------------------------- optimizer parity
interface Case {
  curves: { ceiling: number; scale: number }[];
  budget: number;
  min_return: number;
  expected: { spend: number[]; nbrx: number[]; marginal: number; spent: number; held_back: number; total_nbrx: number };
}
const fixture = JSON.parse(
  readFileSync(path.resolve(__dirname, "../../agent/tests/fixtures/optimizer-parity.json"), "utf8"),
) as { cases: Case[] };

let worst = 0;
let mismatches = 0;
for (const c of fixture.cases) {
  const a = allocate(c.curves, c.budget, c.min_return);
  const pairs: [number, number][] = [
    ...a.spend.map((s, i): [number, number] => [s, c.expected.spend[i]]),
    ...a.nbrx.map((v, i): [number, number] => [v, c.expected.nbrx[i]]),
    [a.spent, c.expected.spent],
    [a.heldBack, c.expected.held_back],
    [a.totalNbrx, c.expected.total_nbrx],
  ];
  for (const [mine, theirs] of pairs) {
    const err = Math.abs(mine - theirs) / Math.max(1, Math.abs(theirs));
    worst = Math.max(worst, err);
    if (!close(mine, theirs)) mismatches++;
  }
}
check(
  mismatches === 0,
  `optimizer matches Python on ${fixture.cases.length} cases (worst relative error ${worst.toExponential(1)})`,
);

const curves = fixture.cases[0].curves;
const a = allocate(curves, 750_000);
check(close(a.spent, 750_000, 1e-9), "the budget is spent");
const funded = curves.map((c, i) => [c, a.spend[i]] as const).filter(([, s]) => s > 0);
check(
  funded.every(([c, s]) => close((c.ceiling / c.scale) * Math.exp(-s / c.scale), a.marginal, 1e-6)),
  "every funded curve ends at the same marginal return",
);
const capped = allocate(curves, 1e8, 1e-5);
check(capped.heldBack > 0 && close(capped.marginal, 1e-5), "past the floor, money is held back");
check(
  close(
    capped.spent,
    curves.reduce((s, c) => s + spendAt(c, 1e-5), 0),
    1e-9,
  ),
  "held-back plan spends to the floor exactly",
);
check(
  response({ ceiling: 10, scale: 1000 }, 1e9) <= 10 && response({ ceiling: 10, scale: 1000 }, 0) === 0,
  "curves saturate at their ceiling",
);
check(allocate([], 1e6).spent === 0 && allocate(curves, 0).totalNbrx === 0, "nothing to split, nothing spent");

// ---------------------------------------------------------------- state and artifacts
check(readFocus({ focus: { status: "approved", areas: [] } }) === null, "a focus without areas reads as none");
check(readFocus({ focus: { status: "approved", areas: [{ zcta: "78501" }] } })?.areas.length === 1, "focus reads");
check(readDrivers({ drivers: { artifact: "art_1", r2: 0.8 } })?.artifact === "art_1", "drivers ref reads");
check(readDrivers({}) === null, "no drivers, no ref");
const plan = {
  kind: "plan",
  data: {
    columns: ["id", "zcta", "channel", "ceiling", "scale", "basis", "why"],
    data: [["78501:rep", "78501", "rep", 100, 50000, "fitted", "25 writers"]],
  },
} as unknown as Artifact;
const parsed = planCurves(plan);
check(parsed.length === 1 && parsed[0].channel === "rep" && parsed[0].basis === "fitted", "plan curves parse");
check(
  channelColor("rep") === "var(--rs-series-1)" && channelColor("bilingual") === "var(--rs-series-6)",
  "channel colors keep their slot",
);
check(
  usd(750_000) === "$750k" && usd(2_000_000) === "$2M" && usd(1_500_000) === "$1.5M" && usd(950) === "$950",
  "money reads short",
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nAll plan checks passed.");
