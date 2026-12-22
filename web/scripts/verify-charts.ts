/**
 * Zero-cost checks for charts, dashboards and generative UI in the browser:
 * - ChartSpec parsing and checking agree with the Python twin on the shared
 *   fixture (agent/tests/fixtures/chart-specs.json);
 * - every sample chart builds an ECharts option in both themes, following the
 *   mark rules (bars ≤ 24px, 2px lines, one value axis, a legend only for two
 *   or more series), and tooltips escape the labels they show;
 * - number formats, tile placement and the tile schema;
 * - the generative UI catalog builds, its components parse their props, and
 *   each page target lists only catalog components.
 *
 *   npm run verify:charts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { compact, formatCategory, formatValue, ordinal } from "../src/lib/charts/format";
import { buildOption, keysInAreas } from "../src/lib/charts/option";
import { SAMPLES } from "../src/lib/charts/samples";
import { checkSpec, normalizeData, parseSpec } from "../src/lib/charts/spec";
import { fallbackTheme } from "../src/lib/charts/theme";
import { place, TilesSchema } from "../src/lib/dashboards/types";
import { buildResonanceUI, type Implementations, PROPS, TARGETS } from "../src/lib/genui/definition";

const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} — ${msg}`);
  if (!ok) failures.push(msg);
};

// ---------------------------------------------------------------- spec parity
interface Case {
  name: string;
  spec: unknown;
  columns: string[];
  valid: boolean;
  problems?: string[];
}
const { cases } = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "..", "agent", "tests", "fixtures", "chart-specs.json"), "utf8"),
) as { cases: Case[] };
for (const c of cases) {
  const parsed = parseSpec(c.spec);
  if (!("spec" in parsed)) {
    check(!c.valid, `spec "${c.name}": invalid, as in Python`);
    continue;
  }
  const problems = checkSpec(parsed.spec, { columns: c.columns, rows: [] });
  check(
    c.valid && JSON.stringify(problems) === JSON.stringify(c.problems),
    `spec "${c.name}": ${problems.join("; ") || "draws"}`,
  );
}

// ---------------------------------------------------------------- options
type Obj = Record<string, unknown>;
const asList = (v: unknown): Obj[] => (Array.isArray(v) ? (v as Obj[]) : v ? [v as Obj] : []);
for (const mode of ["dark", "light"] as const) {
  const theme = fallbackTheme(mode);
  for (const sample of SAMPLES) {
    const label = `${mode} ${sample.spec.kind} "${sample.spec.title}"`;
    const built = buildOption({ spec: sample.spec, data: sample.data, theme });
    if (sample.spec.kind === "table") {
      check(built === null, `${label}: a table is HTML`);
      continue;
    }
    if (!built) {
      check(false, `${label}: builds`);
      continue;
    }
    const option = built.option;
    const series = asList(option.series);
    check(series.length > 0, `${label}: has series`);
    check(asList(option.yAxis).length <= 1 && asList(option.xAxis).length <= 1, `${label}: one axis each way`);
    const bars = series.filter((s) => s.type === "bar");
    check(
      bars.every((s) => (s.barMaxWidth as number) <= 24),
      `${label}: bars at most 24px`,
    );
    const lines = series.filter((s) => s.type === "line" && (s.lineStyle as Obj)?.opacity !== 0);
    check(
      lines.every((s) => (s.lineStyle as Obj)?.width === 2),
      `${label}: 2px lines`,
    );
    const named = series.filter((s) => s.type !== "line" || (s.lineStyle as Obj)?.opacity !== 0);
    const legend = option.legend as Obj | undefined;
    if (["bar", "line", "area"].includes(sample.spec.kind)) {
      const many = named.length > 1;
      check(!!legend?.show === many, `${label}: legend ${many ? "shown" : "hidden"} for ${named.length} series`);
    }
    check(
      built.keys.every(
        (k, i) =>
          !series[i] ||
          !Array.isArray(series[i].data) ||
          k.length === (series[i].data as unknown[]).length ||
          k.length === 0,
      ),
      `${label}: one key per mark`,
    );
  }
}

// Tooltips put labels into HTML: they must be escaped.
{
  const theme = fallbackTheme("dark");
  const spec = { kind: "scatter" as const, title: "x", x: "a", y: "b", key: "k", label: "name" };
  const data = { columns: ["k", "name", "a", "b"], rows: [["1", "<img src=x onerror=alert(1)>", 1, 2]] };
  const built = buildOption({ spec, data, theme });
  const formatter = (built?.option.tooltip as Obj).formatter as (p: unknown) => string;
  const html = formatter({ value: [1, 2, null, 0, 1, 2], color: "#fff" });
  check(!html.includes("<img") && html.includes("&#60;img"), "tooltip: labels are escaped");
}

// Quadrant: a long tail is capped, points beyond sit on the edge and keep their value.
{
  const rows = Array.from({ length: 100 }, (_, i) => [String(i), i % 10, i === 99 ? 5000 : 50 + (i % 30)]);
  const built = buildOption({
    spec: { kind: "quadrant", title: "q", x: "x", y: "y", key: "k" },
    data: { columns: ["k", "x", "y"], rows },
    theme: fallbackTheme("dark"),
  });
  const yMax = (built?.option.yAxis as Obj).max as number;
  const all = asList(built?.option.series).flatMap((s) => (s.data as Obj[]) ?? []);
  const tail = all.find((d) => (d.value as number[])[5] === 5000);
  check(
    yMax < 200 && (tail?.value as number[])[1] === yMax && tail?.symbol === "triangle",
    "quadrant: long tail capped",
  );
}

// Quadrant selection: the selected areas vs the rest, and the focus corner no longer shaded.
{
  const rows = Array.from({ length: 40 }, (_, i) => [`z${i}`, i, i % 2 ? 50 : 150]);
  const input = {
    spec: { kind: "quadrant" as const, title: "q", x: "x", y: "y", key: "k", quadrant: { x: 20, y: 100 } },
    data: { columns: ["k", "x", "y"], rows },
    theme: fallbackTheme("dark"),
  };
  const plain = buildOption(input);
  const picked = buildOption({ ...input, selected: new Set(["z1", "z2", "z3"]), focus: "z5" });
  const names = asList(picked?.option.series).map((s) => s.name);
  const fills = (b: typeof plain) =>
    ((asList(b?.option.series)[0]?.markArea as Obj).data as Obj[][]).map(
      (pair) => (pair[0].itemStyle as Obj).color as string,
    );
  check(
    names[0] === "Selected" && names[1] === "Other areas" && (picked?.keys[0] ?? []).length === 3,
    "quadrant: a selection is its own series",
  );
  check(
    fills(plain).some((c) => c !== "transparent") && fills(picked).every((c) => c === "transparent"),
    "quadrant: focus corner shaded only without a selection",
  );
  const brush = picked?.option.brush as Obj;
  check(
    JSON.stringify(brush.seriesIndex) === "[0,1]" && names.includes("__focus"),
    "quadrant: the brush leaves the callout alone",
  );

  // Brush hit-testing, in data coordinates as drawn.
  const built = plain as NonNullable<typeof plain>;
  const rect = keysInAreas(built, [
    {
      brushType: "rect",
      coordRange: [
        [9.5, 20.5],
        [0, 100],
      ],
    },
  ]).sort();
  check(
    rect.join() === ["z11", "z13", "z15", "z17", "z19"].sort().join(),
    `brush: rect picks the points inside (${rect.join()})`,
  );
  const lasso = keysInAreas(built, [
    {
      brushType: "polygon",
      coordRange: [
        [-1, 140],
        [3.5, 140],
        [3.5, 160],
        [-1, 160],
      ],
    },
  ]).sort();
  check(lasso.join() === "z0,z2", `brush: polygon picks the points inside (${lasso.join()})`);
  check(keysInAreas(built, []).length === 0, "brush: no areas, no keys");
}

// ---------------------------------------------------------------- formats
check(compact(1284) === "1.3K" && compact(12900) === "13K" && compact(4_200_000) === "4.2M", "format: compact");
check(
  [1, 2, 3, 4, 11, 12, 13, 21, 52, 63, 100, 101, 111, 99.6].map(ordinal).join(" ") ===
    "1st 2nd 3rd 4th 11th 12th 13th 21st 52nd 63rd 100th 101st 111th 100th",
  "format: ordinal",
);
check(formatValue(0.186, "share") === "19%" && formatValue(12.34, "%") === "12.3%", "format: shares and percents");
check(formatValue(null) === "—" && formatValue(-1200, "$", "compact") === "−$1.2K", "format: missing and money");
check(
  formatCategory("2026-03-04") === "Mar 4" && formatCategory("2026-03-04", true) === "Mar 4, 2026",
  "format: dates",
);
check(
  JSON.stringify(normalizeData([{ a: 1, b: "x" }, { a: 2 }])) ===
    JSON.stringify({
      columns: ["a", "b"],
      rows: [
        [1, "x"],
        [2, null],
      ],
    }),
  "data: records become rows",
);

// ---------------------------------------------------------------- dashboards
{
  const tiles = [{ layout: { x: 0, y: 0, w: 8, h: 5 } }];
  const a = place(tiles, 3, 3);
  const b = place([...tiles, { layout: a }], 6, 5);
  check(a.x === 8 && a.y === 0 && b.x === 0 && b.y === 5, "place: first gap, then the next row");
  const ok = TilesSchema.safeParse([
    { id: "t", kind: "stat", title: "x", layout: { x: 0, y: 0, w: 3, h: 3 }, stat: { value: 1 } },
  ]);
  const bad = TilesSchema.safeParse([{ id: "t", kind: "stat", title: "x", layout: { x: 11, y: 0, w: 30, h: 3 } }]);
  check(ok.success && !bad.success, "tiles: schema accepts a stat and refuses a tile wider than the grid");
}

// ---------------------------------------------------------------- generative UI
{
  const stub = () => null;
  const ui = buildResonanceUI(
    Object.fromEntries(Object.keys(PROPS).map((k) => [k, stub])) as unknown as Implementations,
  );
  const names = Object.keys(ui.manifestComponents);
  check(
    names.includes("AreaTable") && names.includes("Row") && !names.includes("Map") && !names.includes("Image"),
    "genui: our components in, media out",
  );
  check(names.filter((n) => n === "Chart").length === 1, "genui: one Chart (ours)");
  check([...ui.functions.keys()].includes("showOnMap"), "genui: showOnMap is declared");
  for (const [id, target] of Object.entries(TARGETS)) {
    const missing = target.components.filter((c) => !names.includes(c));
    check(
      missing.length === 0 && target.components.includes("AreaCard"),
      `genui: target ${id} lists catalog components only${missing.length ? ` (not ${missing.join(", ")})` : ""}`,
    );
  }
  check(
    PROPS.AreaTable.safeParse({ zctas: ["78501"], columns: ["opportunity"] }).success,
    "genui: AreaTable props parse",
  );
  check(!PROPS.AreaCard.safeParse({ zcta: "785" }).success, "genui: a bad ZCTA is refused");
  check(
    PROPS.Chart.safeParse({ kind: "bar", title: "x", x: "a", y: "b", data: [{ a: "x", b: 1 }] }).success &&
      PROPS.Chart.safeParse({ chart: "art_1" }).success,
    "genui: a Chart takes inline rows or a chart id",
  );
}

// ---------------------------------------------------------------- value axes
{
  const theme = fallbackTheme("dark");
  const counts = buildOption({
    spec: { kind: "bar", title: "Ratings", x: "week", y: ["up", "down"], stacked: true },
    data: {
      columns: ["week", "up", "down"],
      rows: [
        ["a", 1, 0],
        ["b", 0, 0],
      ],
    },
    theme,
  });
  const countAxis = (counts?.option as { yAxis: { minInterval?: number } } | undefined)?.yAxis;
  check(countAxis?.minInterval === 1, "axes: counts tick at whole numbers");
  const share = buildOption({
    spec: { kind: "line", title: "Share", x: "week", y: "s", units: { s: "share" } },
    data: {
      columns: ["week", "s"],
      rows: [
        ["a", 1],
        ["b", null],
        ["c", 0.5],
      ],
    },
    theme,
  });
  const shareAxis = (share?.option as { yAxis: { min?: number; max?: number; scale?: boolean } } | undefined)?.yAxis;
  check(shareAxis?.min === 0 && shareAxis.max === 1 && shareAxis.scale === false, "axes: a share keeps 0-100%");
  const rate = buildOption({
    spec: { kind: "line", title: "Rate", x: "week", y: "r", units: { r: "%" } },
    data: {
      columns: ["week", "r"],
      rows: [
        ["a", 12.5],
        ["b", 14.1],
      ],
    },
    theme,
  });
  const rateAxis = (rate?.option as { yAxis: { min?: number; minInterval?: number } } | undefined)?.yAxis;
  check(
    !!rateAxis && rateAxis.min === undefined && rateAxis.minInterval === undefined,
    "axes: a percent rate keeps its own scale",
  );
}

console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASS");
process.exit(failures.length ? 1 : 0);
