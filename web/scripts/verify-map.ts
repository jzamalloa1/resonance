/**
 * Zero-cost checks for the map stage's browser code:
 * - the opportunity scorer matches the Python one on the shared fixture
 *   (agent/tests/fixtures/score-parity.json);
 * - the ramps' lightness moves one way (sequential) or out from a neutral
 *   middle (diverging), and classes and legends behave;
 * - map state and artifact helpers, and the demo mask.
 *
 *   npm run verify:map
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { contains, featureBounds, miles } from "../src/lib/geo/data";
import {
  classOf,
  DIVERGING,
  divergingClasses,
  POINTS,
  percentileClasses,
  SEQUENTIAL,
  sequentialClasses,
} from "../src/lib/geo/ramps";
import { percentiles, score, standardize } from "../src/lib/geo/score";
import { type Artifact, numbers, readMap, readWeights, strings } from "../src/lib/geo/types";
import { maskName, maskText } from "../src/lib/mask";
import { memoryBlock } from "../src/lib/memories/prompt";
import { describe, driveMinutes, excluded, parseRule, type Rule, untestable } from "../src/lib/memories/rules";
import type { ContextMemory } from "../src/lib/memories/types";

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};

// ---------------------------------------------------------------- scorer parity
interface Fixture {
  columns: Record<string, (number | null)[]>;
  transforms: Record<string, string>;
  cases: { weights: Record<string, number>; raw: number[]; percentile: number[] }[];
}
const fixture = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "..", "agent", "tests", "fixtures", "score-parity.json"), "utf8"),
) as Fixture;
fixture.cases.forEach((c, i) => {
  const out = score(fixture.columns, c.weights, fixture.transforms);
  const rawGap = Math.max(...out.raw.map((v, j) => Math.abs(v - c.raw[j])));
  const pctSame = out.percentile.every((v, j) => Math.abs(v - c.percentile[j]) < 1e-9);
  check(rawGap < 1e-12, `parity case ${i}: raw scores match Python (max gap ${rawGap.toExponential(1)})`);
  check(pctSame, `parity case ${i}: percentiles match Python`);
});
check(standardize([5, 5, null]) === null, "a flat column is skipped");
check(JSON.stringify(percentiles([3, 1, 2])) === "[100,0,50]", "percentiles rank");

// ---------------------------------------------------------------- ramps
function oklabL(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
}
const monotonic = (xs: number[], up: boolean) => xs.every((x, i) => i === 0 || (up ? x > xs[i - 1] : x < xs[i - 1]));
check(monotonic(SEQUENTIAL.dark.map(oklabL), true), "sequential (dark) brightens toward high values");
check(monotonic(SEQUENTIAL.light.map(oklabL), false), "sequential (light) darkens toward high values");
check(
  monotonic(POINTS.dark.map(oklabL), true) && monotonic(POINTS.light.map(oklabL), false),
  "point ramps are monotonic",
);
for (const theme of ["dark", "light"] as const) {
  const L = DIVERGING[theme].map(oklabL);
  const away = theme === "dark" ? (a: number, b: number) => a > b : (a: number, b: number) => a < b;
  const ok =
    away(L[2], L[3]) &&
    away(L[1], L[2]) &&
    away(L[0], L[1]) &&
    away(L[4], L[3]) &&
    away(L[5], L[4]) &&
    away(L[6], L[5]);
  check(ok, `diverging (${theme}) moves away from a neutral middle on both arms`);
}
const seq = sequentialClasses([1, 2, 3, 4, 5, 6, 7, null, 8, 9, 10, 11, 12, 13, 14], "dark", "%");
check(
  seq.breaks.length === 6 && seq.labels[0].startsWith("<") && seq.labels[0].endsWith("%"),
  "sequential classes and labels",
);
check(classOf(null, seq.breaks) === -1 && classOf(0, seq.breaks) === 0 && classOf(99, seq.breaks) === 6, "classOf");
// Mostly zeros (untapped potential): zero is the first class, the rest split the other six.
const zeros = sequentialClasses([...Array(60).fill(0), ...Array.from({ length: 40 }, (_, i) => i + 1)], "dark");
check(
  zeros.breaks[0] === 1 &&
    zeros.breaks.every((b, i) => i === 0 || b > zeros.breaks[i - 1]) &&
    classOf(0, zeros.breaks) === 0 &&
    classOf(1, zeros.breaks) === 1 &&
    classOf(40, zeros.breaks) === 6,
  "sequential classes: a common floor gets its own class",
);
const div = divergingClasses([50, 100, 150], 100, "dark", "index");
check(
  div.breaks[2] === 90 && div.breaks[3] === 110 && classOf(100, div.breaks) === 3,
  "an index diverges by ratio around 100",
);
check(percentileClasses("light").labels.at(-1) === "86–100", "percentile legend");

// ---------------------------------------------------------------- state and artifacts
const map = readMap({
  map: { state: "TX", layers: [{ id: "opportunity", kind: "score", artifact: "a", title: "O" }] },
});
check(map?.state === "TX" && map.layers.length === 1, "readMap");
check(readMap({}) === null && readWeights({ weights: { values: { a: 1 }, at: 1 } })?.values.a === 1, "readWeights");
const artifact = {
  data: {
    columns: ["zcta", "v", "s"],
    data: [
      ["78501", 1.5, "x"],
      ["78502", null, null],
    ],
  },
} as unknown as Artifact;
check(JSON.stringify(numbers(artifact, "v")) === "[1.5,null]" && strings(artifact, "s")[1] === "", "artifact columns");

// ---------------------------------------------------------------- geometry
const square: GeoJSON.Polygon = {
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ],
  ],
};
check(contains(square, 0.5, 0.5) && !contains(square, 1.5, 0.5), "point in polygon");
check(JSON.stringify(featureBounds({ type: "Feature", properties: {}, geometry: square })) === "[0,0,1,1]", "bounds");
check(Math.abs(miles(26.2, -98.2, 26.2, -97.2) - 62) < 1, "great-circle miles");

// ---------------------------------------------------------------- mask
check(maskName("Ana Smith", "1234567890", true) === "NPI ···7890", "mask: names become NPI labels");
check(maskName("Ana Smith", "1234567890", false) === "Ana Smith", "mask off: names stay");
check(
  maskText("Dr. Smith says patients balk; Dr Lee agrees.", true) === "Dr. ▒▒▒▒ says patients balk; Dr. ▒▒▒▒ agrees.",
  "mask: doctor names in free text",
);

// ---------------------------------------------------------------- hard constraints
// agent/tests/fixtures/constraints-parity.json: Python's exclusions and prompt block.
const constraintFixture = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "..", "agent", "tests", "fixtures", "constraints-parity.json"), "utf8"),
) as {
  rows: Record<string, (number | string | null)[]>;
  cases: { rules: unknown[]; excluded: Record<string, string[]> }[];
  prompt: { memories: ContextMemory[]; block: string };
};
const rows = constraintFixture.rows;
const zctas = rows.zcta as string[];
const columnsOf = (name: string) => (name in rows ? (rows[name] as (number | null)[]) : null);
constraintFixture.cases.forEach(({ rules, excluded: expected }, i) => {
  const parsed = rules.map(parseRule).filter((r): r is Rule => r !== null);
  const mine = Object.fromEntries(excluded(zctas, columnsOf, parsed));
  check(JSON.stringify(mine) === JSON.stringify(expected), `constraints case ${i}: exclusions match Python`);
});
check(
  memoryBlock(constraintFixture.prompt.memories) === constraintFixture.prompt.block,
  "memories: the prompt block matches Python's, line for line",
);
check(memoryBlock([]) === "", "memories: no block without memories");
check(
  parseRule({ type: "area", column: "favourite_colour", op: "<=", value: 1 }) === null &&
    parseRule({ type: "exclude_areas", zctas: ["7850"] }) === null,
  "constraints: unknown columns and bad ZIPs are refused",
);
const drive = parseRule({ type: "area", column: "endo_drive_min", op: "<=", value: 45 }) as Rule;
check(describe(drive) === "Est. drive to the nearest endocrinologist ≤ 45 min", "constraints: describe matches Python");
check(Math.abs((driveMinutes(30) ?? 0) - 52) < 1e-9, "constraints: drive minutes estimate");
check(
  JSON.stringify(
    untestable(columnsOf, [parseRule({ type: "area", column: "class_openness", op: ">=", value: 5 }) as Rule]),
  ) === '["GLP-1 class openness ≥ 5 per 1k 65+"]',
  "constraints: a rule the matrix can't test is reported",
);

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nAll map checks passed.");
