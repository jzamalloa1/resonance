import { columnLabel, escapeHtml, formatCategory, formatValue, num } from "./format";
import { type ChartData, type ChartSpec, ys } from "./spec";
import { type ChartTheme, inkOn } from "./theme";

/**
 * ChartSpec + table + theme → an ECharts option. Pure, so scripts can check
 * every kind without a browser (scripts/verify-charts.ts).
 *
 * The marks follow the dataviz method: bars at most 24px with a 4px rounded
 * data end, 2px lines, 8px markers with a surface ring, area washes at 10%,
 * hairline solid grids, one value axis (never two), a legend only for two or
 * more series, text in ink tokens (never the series color), values first in
 * tooltips. Series take the categorical slots in entity order and never cycle.
 */

type Obj = Record<string, unknown>;

export interface BuildInput {
  spec: ChartSpec;
  data: ChartData;
  theme: ChartTheme;
  /** Keys selected elsewhere (the map, another chart): the rest fade. */
  selected?: ReadonlySet<string> | null;
  /** One key to call out (the area open in the inspector). */
  focus?: string | null;
  /** A small tile: fewer labels, no corner text. */
  dense?: boolean;
  /** Drawn under 480 px wide (a phone): only a few category labels fit. */
  narrow?: boolean;
}

export interface Built {
  option: Obj;
  /** The row key behind each [seriesIndex][dataIndex], for brushing and picking. */
  keys: (string | null)[][];
  /** The chart can brush a selection (it has keys and points or lines). */
  brushable: boolean;
  /** Series that didn't fit the eight slots (folded out, listed in the note). */
  dropped: string[];
}

const MAX_SERIES = 8;
const BAR_MAX = 24;

class Frame {
  private readonly index: Map<string, number>;
  constructor(readonly data: ChartData) {
    this.index = new Map(data.columns.map((c, i) => [c, i]));
  }
  cell(row: number, column: string | undefined): unknown {
    if (!column) return undefined;
    const i = this.index.get(column);
    return i === undefined ? undefined : this.data.rows[row]?.[i];
  }
  num(row: number, column: string | undefined): number | null {
    return num(this.cell(row, column));
  }
  text(row: number, column: string | undefined): string | null {
    const v = this.cell(row, column);
    return v === null || v === undefined || v === "" ? null : String(v);
  }
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  return sorted[lo] + (sorted[Math.ceil(pos)] - sorted[lo]) * (pos - lo);
}

/**
 * A ceiling for a long-tailed measure (a few areas far above the rest), so
 * the bulk isn't squashed against the axis: points above it sit on the edge
 * as triangles and keep their true value in the tooltip. Null when the tail
 * is ordinary.
 */
function ceilingOf(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const p95 = quantile(sorted, 0.95);
  const max = sorted.at(-1) ?? 0;
  return p95 > 0 && max > 3 * p95 ? quantile(sorted, 0.98) * 1.1 : null;
}

/** Axis bounds a little wider than the data, on round ticks: [min, max, interval]. */
function niceExtent(values: number[]): [number, number, number] {
  if (!values.length) return [0, 1, 0.2];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.03;
  const raw = (hi - lo + 2 * pad) / 5;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
  const min = Math.floor((lo - pad) / step) * step;
  const max = Math.ceil((hi + pad) / step) * step;
  return [lo >= 0 && min < 0 ? 0 : min, max, step];
}

function unique<T>(values: Iterable<T>): T[] {
  return [...new Set(values)];
}

/** Rows in display order: sorted by the first measure, then cut to `limit`. */
function orderRows(spec: ChartSpec, frame: Frame): number[] {
  let rows = frame.data.rows.map((_, i) => i);
  const by = ys(spec)[0] ?? spec.value ?? spec.size;
  if (spec.sort && by) {
    const sign = spec.sort === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      const va = frame.num(a, by);
      const vb = frame.num(b, by);
      if (va === null) return vb === null ? 0 : 1;
      if (vb === null) return -1;
      return (va - vb) * sign;
    });
  }
  if (spec.limit) rows = rows.slice(0, spec.limit);
  return rows;
}

// ---------------------------------------------------------------- chrome

function tooltipBase(theme: ChartTheme): Obj {
  return {
    confine: true,
    backgroundColor: theme.tooltipBg,
    borderColor: theme.tooltipBorder,
    borderWidth: 1,
    padding: [8, 10],
    textStyle: { color: theme.text, fontSize: 12, fontFamily: theme.font },
    extraCssText: "border-radius:10px;box-shadow:0 12px 32px -10px rgba(0,0,0,.4);",
    transitionDuration: 0.12,
  };
}

/** One tooltip line: the value strong, then a line key and the series name in muted ink. */
function tipRow(theme: ChartTheme, color: string | null, label: string, value: string, mark: "line" | "dot" = "line") {
  const key = color
    ? `<span style="display:inline-block;width:10px;height:${mark === "line" ? 2 : 8}px;border-radius:${
        mark === "line" ? 1 : 4
      }px;background:${color};margin-right:6px;vertical-align:middle"></span>`
    : "";
  return `<div style="display:flex;align-items:baseline;gap:8px;line-height:1.55"><strong style="font-weight:600;font-variant-numeric:tabular-nums">${escapeHtml(
    value,
  )}</strong><span style="color:${theme.muted};font-size:11.5px">${key}${escapeHtml(label)}</span></div>`;
}

function tipHead(theme: ChartTheme, text: string) {
  return `<div style="color:${theme.subtle};font-size:11px;margin-bottom:3px">${escapeHtml(text)}</div>`;
}

function base(input: BuildInput): Obj {
  const { spec, theme } = input;
  return {
    backgroundColor: "transparent",
    color: theme.series,
    textStyle: { fontFamily: theme.font, color: theme.muted, fontSize: 11 },
    animationDuration: 450,
    animationDurationUpdate: 300,
    animationEasing: "cubicOut",
    aria: { enabled: true, label: { description: [spec.title, spec.subtitle].filter(Boolean).join(". ") } },
    tooltip: tooltipBase(theme),
  };
}

function grid(top: number, right = 12, bottom = 4): Obj {
  return { top, right, bottom, left: 4, outerBoundsMode: "same", outerBoundsContain: "all" };
}

function legend(theme: ChartTheme, names: string[], line = false): Obj {
  return {
    show: true,
    type: "scroll",
    top: 0,
    left: 0,
    right: 0,
    itemWidth: 14,
    itemHeight: line ? 3 : 8,
    itemGap: 14,
    icon: "roundRect",
    data: names,
    textStyle: { color: theme.muted, fontSize: 11 },
    inactiveColor: theme.axis,
    pageIconColor: theme.muted,
    pageTextStyle: { color: theme.subtle },
  };
}

function categoryAxis(theme: ChartTheme, data: string[], extra: Obj = {}): Obj {
  return {
    type: "category",
    data,
    axisLine: { show: true, lineStyle: { color: theme.axis, width: 1 } },
    axisTick: { show: false },
    axisLabel: { color: theme.subtle, fontSize: 11, hideOverlap: true, formatter: (v: string) => formatCategory(v) },
    splitLine: { show: false },
    ...extra,
  };
}

/**
 * A value axis. Given the values it shows: a share (0-1) keeps the whole
 * 0-100% range, and whole numbers (counts) tick only at whole numbers.
 */
function valueAxis(theme: ChartTheme, unit: string | undefined, extra: Obj = {}, values?: (number | null)[]): Obj {
  const shown = (values ?? []).filter((v): v is number => v !== null && Number.isFinite(v));
  const fit: Obj = {};
  if (unit === "share" && shown.length && shown.every((v) => v >= 0 && v <= 1))
    Object.assign(fit, { min: 0, max: 1, scale: false });
  else if (shown.length && shown.every(Number.isInteger)) fit.minInterval = 1;
  return {
    type: "value",
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { show: true, lineStyle: { color: theme.grid, width: 1, type: "solid" } },
    axisLabel: { color: theme.subtle, fontSize: 11, formatter: (v: number) => formatValue(v, unit, "compact") },
    nameTextStyle: { color: theme.subtle, fontSize: 11 },
    ...extra,
    ...fit,
  };
}

// ---------------------------------------------------------------- series layout

interface SeriesDef {
  name: string;
  column: string;
  /** Value per category. */
  values: (number | null)[];
  /** Row behind each category (for keys). */
  rows: (number | null)[];
}

/** Categories on x and one series per measure (wide) or per `series` value (long), at most eight. */
function layoutSeries(spec: ChartSpec, frame: Frame, rows: number[]) {
  const categories = unique(rows.map((r) => frame.text(r, spec.x) ?? "—"));
  const at = new Map(categories.map((c, i) => [c, i]));
  let defs: SeriesDef[];
  if (spec.series) {
    const measure = ys(spec)[0];
    const names = unique(rows.map((r) => frame.text(r, spec.series) ?? "—"));
    defs = names.map((name) => ({
      name,
      column: measure,
      values: categories.map(() => null),
      rows: categories.map(() => null),
    }));
    const byName = new Map(defs.map((d) => [d.name, d]));
    for (const r of rows) {
      const d = byName.get(frame.text(r, spec.series) ?? "—");
      const i = at.get(frame.text(r, spec.x) ?? "—");
      if (!d || i === undefined) continue;
      d.values[i] = (d.values[i] ?? 0) + (frame.num(r, measure) ?? 0);
      d.rows[i] = r;
    }
  } else {
    defs = ys(spec).map((column) => {
      const values: (number | null)[] = categories.map(() => null);
      const rowsAt: (number | null)[] = categories.map(() => null);
      for (const r of rows) {
        const i = at.get(frame.text(r, spec.x) ?? "—");
        if (i === undefined) continue;
        values[i] = frame.num(r, column);
        rowsAt[i] = r;
      }
      return { name: columnLabel(column, spec.labels), column, values, rows: rowsAt };
    });
  }
  const dropped = defs.slice(MAX_SERIES).map((d) => d.name);
  return { categories, defs: defs.slice(0, MAX_SERIES), dropped };
}

function unitOf(spec: ChartSpec, column: string | undefined): string | undefined {
  return column ? spec.units?.[column] : undefined;
}

function rowKey(spec: ChartSpec, frame: Frame, row: number | null): string | null {
  if (row === null) return null;
  return frame.text(row, spec.key ?? spec.x);
}

// ---------------------------------------------------------------- bar

function bar(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme, selected } = input;
  const horizontal = spec.orientation === "horizontal";
  const { categories, defs, dropped } = layoutSeries(spec, frame, rows);
  const single = defs.length === 1;
  const highlight = spec.highlight?.length ? new Set(spec.highlight) : null;
  const unit = unitOf(spec, defs[0]?.column);
  const stacked = !!spec.stacked && defs.length > 1;
  const keys = defs.map((d) => d.rows.map((r) => rowKey(spec, frame, r)));

  const series = defs.map((d, si) => {
    const color = single ? theme.series[0] : theme.series[si];
    const top = !stacked || si === defs.length - 1;
    return {
      type: "bar",
      name: d.name,
      stack: stacked ? "total" : undefined,
      barMaxWidth: BAR_MAX,
      barGap: "10%",
      barCategoryGap: "28%",
      itemStyle: { color, borderColor: stacked ? theme.surface : undefined, borderWidth: stacked ? 1 : 0 },
      emphasis: { focus: "none", itemStyle: { opacity: 0.85 } },
      label: {
        show: single && !input.dense && categories.length <= 12,
        position: horizontal ? "right" : "top",
        color: theme.muted,
        fontSize: 11,
        formatter: (p: { value: number }) => formatValue(p.value, unit, "compact"),
      },
      data: d.values.map((v, i) => {
        const key = keys[si][i];
        const muted =
          (highlight && !highlight.has(categories[i]) && !(key && highlight.has(key))) ||
          (selected && selected.size > 0 && !(key && selected.has(key)));
        const negative = (v ?? 0) < 0;
        const radius = !top
          ? 0
          : horizontal
            ? negative
              ? [4, 0, 0, 4]
              : [0, 4, 4, 0]
            : negative
              ? [0, 0, 4, 4]
              : [4, 4, 0, 0];
        return { value: v, itemStyle: { borderRadius: radius, ...(muted ? { color: theme.mute } : {}) } };
      }),
    };
  });

  const cat = categoryAxis(
    theme,
    categories,
    horizontal
      ? { inverse: true, axisLabel: barLabels(theme, true) }
      : categories.length <= (input.narrow ? 6 : 12)
        ? { axisLabel: { ...barLabels(theme, false), interval: 0, width: 84, overflow: "break", hideOverlap: false } }
        : {},
  );
  const val = valueAxis(
    theme,
    unit,
    {},
    defs.flatMap((d) => d.values),
  );
  return {
    option: {
      ...base(input),
      grid: grid(defs.length > 1 ? 30 : 10, horizontal ? 36 : 12),
      legend:
        defs.length > 1
          ? legend(
              theme,
              defs.map((d) => d.name),
            )
          : { show: false },
      tooltip: {
        ...tooltipBase(theme),
        trigger: "axis",
        axisPointer: {
          type: "shadow",
          shadowStyle: { color: theme.mode === "dark" ? "rgba(255,255,255,.04)" : "rgba(15,18,34,.04)" },
        },
        formatter: (params: { axisValue: string; seriesName: string; value: number; color: string }[]) => {
          const list = Array.isArray(params) ? params : [params];
          return (
            tipHead(theme, formatCategory(list[0]?.axisValue, true)) +
            list.map((p) => tipRow(theme, single ? null : p.color, p.seriesName, formatValue(p.value, unit))).join("")
          );
        },
      },
      xAxis: horizontal ? val : cat,
      yAxis: horizontal ? cat : val,
      series,
    },
    keys,
    brushable: false,
    dropped,
  };
}

function barLabels(theme: ChartTheme, horizontal: boolean): Obj {
  return {
    color: theme.subtle,
    fontSize: 11,
    width: horizontal ? 132 : undefined,
    overflow: "truncate",
    formatter: (v: string) => formatCategory(v),
  };
}

// ---------------------------------------------------------------- line / area

function line(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme } = input;
  const { categories, defs, dropped } = layoutSeries(spec, frame, rows);
  const unit = unitOf(spec, defs[0]?.column);
  const dashed = new Set(spec.dashed ?? []);
  const area = spec.kind === "area";
  const endLabels = !input.dense && defs.length <= 4;
  const lastIndex = (values: (number | null)[]) => values.reduce<number>((at, v, i) => (v === null ? at : i), -1);
  const keys = defs.map((d) => d.rows.map((r) => rowKey(spec, frame, r)));

  const series: Obj[] = defs.map((d, si) => {
    const color = theme.series[si];
    const last = lastIndex(d.values);
    return {
      type: "line",
      name: d.name,
      stack: area && spec.stacked ? "total" : undefined,
      showSymbol: true,
      symbol: "circle",
      connectNulls: false,
      lineStyle: { width: 2, cap: "round", join: "round", color, type: dashed.has(d.column) ? "dashed" : "solid" },
      itemStyle: { color, borderColor: theme.surface, borderWidth: 2 },
      areaStyle: area ? { color, opacity: 0.1 } : undefined,
      emphasis: { focus: "none", scale: false },
      endLabel: {
        show: endLabels && last === categories.length - 1,
        color: theme.muted,
        fontSize: 11,
        distance: 6,
        formatter: (p: { value: number }) => formatValue(p.value, unit, "compact"),
      },
      data: d.values.map((v, i) => ({ value: v, symbolSize: i === last ? 8 : 0 })),
    };
  });

  const legendNames = defs.map((d) => d.name);
  if (spec.band) {
    const { lower, upper } = spec.band;
    const banded = defs.findIndex((d) => dashed.has(d.column));
    const color = theme.series[Math.max(0, banded)];
    const byCat = new Map<string, { lo: number | null; hi: number | null }>();
    for (const r of rows) {
      byCat.set(frame.text(r, spec.x) ?? "—", { lo: frame.num(r, lower), hi: frame.num(r, upper) });
    }
    const loVals = categories.map((c) => byCat.get(c)?.lo ?? null);
    const span = categories.map((c) => {
      const b = byCat.get(c);
      return b && b.lo !== null && b.hi !== null ? b.hi - b.lo : null;
    });
    const name = spec.band.label ?? "Interval";
    legendNames.push(name);
    series.push(
      {
        type: "line",
        name: `${name} (lower)`,
        stack: "band",
        silent: true,
        symbol: "none",
        lineStyle: { opacity: 0 },
        tooltip: { show: false },
        data: loVals,
      },
      {
        type: "line",
        name,
        stack: "band",
        silent: true,
        symbol: "none",
        lineStyle: { opacity: 0 },
        itemStyle: { color },
        areaStyle: { color, opacity: 0.14 },
        data: span,
      },
    );
  }
  if (spec.split !== undefined && series[0]) {
    (series[0] as Obj).markLine = {
      silent: true,
      symbol: "none",
      lineStyle: { color: theme.axis, width: 1, type: "solid" },
      label: {
        formatter: "Forecast →",
        color: theme.subtle,
        fontSize: 10.5,
        position: "insideEndTop",
        rotate: 0,
        align: "left",
        offset: [4, 0],
      },
      data: [{ xAxis: String(spec.split) }],
    };
  }

  const bandName = spec.band?.label ?? "Interval";
  return {
    option: {
      ...base(input),
      grid: grid(legendNames.length > 1 ? 30 : 10, endLabels ? 44 : 12),
      legend: legendNames.length > 1 ? legend(theme, legendNames, !spec.band) : { show: false },
      tooltip: {
        ...tooltipBase(theme),
        trigger: "axis",
        axisPointer: { type: "line", snap: true, lineStyle: { color: theme.axis, width: 1 } },
        formatter: (
          params: { axisValue: string; seriesName: string; value: number; color: string; dataIndex: number }[],
        ) => {
          const list = Array.isArray(params) ? params : [params];
          const head = tipHead(theme, formatCategory(list[0]?.axisValue, true));
          const lines = list
            .filter((p) => !p.seriesName.startsWith(bandName))
            .filter((p) => p.value !== null && p.value !== undefined)
            .map((p) => tipRow(theme, p.color, p.seriesName, formatValue(p.value, unit)));
          if (spec.band && list[0]) {
            const i = list[0].dataIndex;
            const r = rows.find((row) => (frame.text(row, spec.x) ?? "—") === categories[i]);
            const lo = r === undefined ? null : frame.num(r, spec.band.lower);
            const hi = r === undefined ? null : frame.num(r, spec.band.upper);
            if (lo !== null && hi !== null) {
              lines.push(tipRow(theme, null, bandName, `${formatValue(lo, unit)} – ${formatValue(hi, unit)}`));
            }
          }
          return head + lines.join("");
        },
      },
      xAxis: categoryAxis(theme, categories, { boundaryGap: false }),
      yAxis: valueAxis(
        theme,
        unit,
        { scale: !area },
        defs.flatMap((d) => d.values),
      ),
      series,
    },
    keys,
    brushable: false,
    dropped,
  };
}

// ---------------------------------------------------------------- scatter / quadrant

type Corner = "tl" | "tr" | "bl" | "br";

function cornerOf(x: number, y: number, sx: number, sy: number): Corner {
  return `${y >= sy ? "t" : "b"}${x >= sx ? "r" : "l"}` as Corner;
}

function shortLabel(spec: ChartSpec, column: string | undefined): string {
  return columnLabel(column ?? "", spec.labels).toLowerCase();
}

function scatter(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme, selected, focus } = input;
  const quadrant = spec.kind === "quadrant";
  const xUnit = unitOf(spec, spec.x);
  const yUnit = unitOf(spec, spec.y as string);
  const yCol = ys(spec)[0];
  const points = rows
    .map((r) => ({ r, x: frame.num(r, spec.x), y: frame.num(r, yCol), s: frame.num(r, spec.size) }))
    .filter((p): p is { r: number; x: number; y: number; s: number | null } => p.x !== null && p.y !== null);

  const sizes = points.map((p) => p.s).filter((s): s is number => s !== null && s > 0);
  const maxSize = sizes.length ? Math.max(...sizes) : 0;
  const many = points.length > 200;
  const sizeOf = (s: number | null) =>
    spec.size && maxSize > 0 && s !== null && s > 0
      ? (many ? 5 : 7) + (many ? 11 : 17) * Math.sqrt(s / maxSize)
      : many
        ? 7
        : 9;
  const xCeil = ceilingOf(points.map((p) => p.x));
  const yCeil = ceilingOf(points.map((p) => p.y));
  const [x0, x1, xStep] = niceExtent(points.map((p) => (xCeil === null ? p.x : Math.min(p.x, xCeil))));
  const [y0, y1, yStep] = niceExtent(points.map((p) => (yCeil === null ? p.y : Math.min(p.y, yCeil))));
  /** Position on the plot: a capped value sits on the edge. */
  const at = (p: { x: number; y: number; s: number | null; r: number }) => {
    const out = (xCeil !== null && p.x > x1) || (yCeil !== null && p.y > y1);
    return { value: [Math.min(p.x, x1), Math.min(p.y, y1), p.s, p.r, p.x, p.y], out };
  };

  const sx = spec.quadrant?.x ?? median(points.map((p) => p.x));
  const sy = spec.quadrant?.y ?? median(points.map((p) => p.y));
  const focusCorner: Corner = spec.quadrant?.focus ?? "br";

  // Groups: quadrant → focus corner vs the rest, or with a selection the selected
  // areas vs the rest (so the focus corner doesn't read as selected); scatter →
  // the `series` column (≤ 8) or one group.
  const anySelected = !!selected && selected.size > 0;
  const groups = new Map<string, typeof points>();
  const groupName = (p: (typeof points)[number]) => {
    if (quadrant && anySelected) return selected?.has(frame.text(p.r, spec.key) ?? "") ? "selected" : "other";
    if (quadrant) return cornerOf(p.x, p.y, sx, sy) === focusCorner ? "focus" : "other";
    return spec.series ? (frame.text(p.r, spec.series) ?? "—") : "all";
  };
  for (const p of points) {
    const g = groupName(p);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)?.push(p);
  }
  let names = [...groups.keys()];
  if (quadrant) names = ["selected", "focus", "other"].filter((n) => groups.has(n));
  const dropped = names.slice(MAX_SERIES);
  names = names.slice(0, MAX_SERIES);

  const xl = shortLabel(spec, spec.x);
  const yl = shortLabel(spec, yCol);
  const cornerText: Record<Corner, string> = spec.quadrant?.labels
    ? {
        tl: spec.quadrant.labels[0],
        tr: spec.quadrant.labels[1],
        bl: spec.quadrant.labels[2],
        br: spec.quadrant.labels[3],
      }
    : {
        tl: `Low ${xl} · high ${yl}`,
        tr: `High ${xl} · high ${yl}`,
        bl: `Low ${xl} · low ${yl}`,
        br: `High ${xl} · low ${yl}`,
      };
  const displayName = (g: string) =>
    quadrant
      ? g === "focus"
        ? cornerText[focusCorner]
        : g === "selected"
          ? "Selected"
          : "Other areas"
      : g === "all"
        ? spec.title
        : g;
  const colorOf = (g: string, i: number) =>
    quadrant ? (g === "other" ? theme.mute : theme.series[0]) : theme.series[i];

  const keys: (string | null)[][] = [];
  const series: Obj[] = names.map((g, i) => {
    const color = colorOf(g, i);
    const list = groups.get(g) ?? [];
    keys.push(list.map((p) => frame.text(p.r, spec.key)));
    return {
      type: "scatter",
      name: displayName(g),
      large: false,
      symbolSize: (v: number[]) => sizeOf(v[2]),
      itemStyle: {
        color,
        opacity: quadrant && g === "other" ? (anySelected ? 0.2 : 0.5) : 0.85,
        borderColor: theme.surface,
        borderWidth: many ? 0.75 : 1.5,
      },
      emphasis: { scale: 1.6, itemStyle: { opacity: 1, borderColor: theme.text, borderWidth: 1.5 } },
      data: list.map((p) => {
        const key = frame.text(p.r, spec.key);
        const faded = anySelected && !(key && selected?.has(key));
        const { value, out } = at(p);
        return {
          value,
          ...(out ? { symbol: "triangle" } : {}),
          ...(faded ? { itemStyle: { color: theme.mute, opacity: 0.18 } } : {}),
        };
      }),
    };
  });

  if (quadrant && series[0]) {
    // The focus corner is shaded until there's a selection, which then carries the emphasis.
    const area = (corner: Corner, a: Obj, b: Obj, position: string) => [
      {
        ...a,
        itemStyle: { color: corner === focusCorner && !anySelected ? theme.accentSoft : "transparent" },
        label:
          input.dense || (corner !== focusCorner && !spec.quadrant?.labels)
            ? { show: false }
            : {
                show: true,
                position,
                color: corner === focusCorner && !anySelected ? theme.text : theme.subtle,
                fontSize: 10.5,
                fontWeight: corner === focusCorner && !anySelected ? 600 : 400,
                backgroundColor: theme.surface,
                borderRadius: 4,
                padding: [2, 5],
                formatter: cornerText[corner],
              },
      },
      b,
    ];
    series[0].markArea = {
      silent: true,
      data: [
        area("tl", { xAxis: x0, yAxis: sy }, { xAxis: sx, yAxis: y1 }, "insideTopLeft"),
        area("tr", { xAxis: sx, yAxis: sy }, { xAxis: x1, yAxis: y1 }, "insideTopRight"),
        area("bl", { xAxis: x0, yAxis: y0 }, { xAxis: sx, yAxis: sy }, "insideBottomLeft"),
        area("br", { xAxis: sx, yAxis: y0 }, { xAxis: x1, yAxis: sy }, "insideBottomRight"),
      ],
    };
    series[0].markLine = {
      silent: true,
      symbol: "none",
      label: { show: false },
      lineStyle: { color: theme.axis, width: 1, type: "solid" },
      data: [{ xAxis: sx }, { yAxis: sy }],
    };
  }

  const focused = focus ? points.find((p) => frame.text(p.r, spec.key) === focus) : undefined;
  if (focused) {
    const name = frame.text(focused.r, spec.label) ?? focus ?? "";
    series.push({
      type: "scatter",
      name: "__focus",
      silent: true,
      z: 10,
      symbolSize: Math.max(13, sizeOf(focused.s) + 4),
      itemStyle: { color: theme.series[0], borderColor: theme.text, borderWidth: 2 },
      label: {
        show: true,
        position: "top",
        distance: 6,
        color: theme.text,
        fontSize: 11,
        fontWeight: 600,
        formatter: name,
      },
      tooltip: { show: false },
      data: [{ value: at(focused).value }],
    });
    keys.push([focus ?? null]);
  }

  const showLegend = names.length > 1;
  return {
    option: {
      ...base(input),
      animation: points.length <= 800,
      grid: grid(showLegend ? 30 : 10, 16, 4),
      legend: showLegend ? { ...legend(theme, names.map(displayName)), icon: "circle", itemWidth: 8 } : { show: false },
      tooltip: {
        ...tooltipBase(theme),
        trigger: "item",
        formatter: (p: { value: number[]; color: string }) => {
          const r = p.value[3];
          const title = frame.text(r, spec.label) ?? frame.text(r, spec.key) ?? "";
          const sub = spec.label && spec.key ? frame.text(r, spec.key) : null;
          return (
            (title
              ? `<div style="font-weight:600;margin-bottom:2px">${escapeHtml(title)}${sub ? ` <span style="color:${theme.subtle};font-weight:400">${escapeHtml(sub)}</span>` : ""}</div>`
              : "") +
            tipRow(theme, null, columnLabel(spec.x ?? "", spec.labels), formatValue(p.value[4], xUnit)) +
            tipRow(theme, null, columnLabel(yCol ?? "", spec.labels), formatValue(p.value[5], yUnit)) +
            (spec.size && p.value[2] !== null
              ? tipRow(
                  theme,
                  null,
                  columnLabel(spec.size, spec.labels),
                  formatValue(p.value[2], unitOf(spec, spec.size)),
                )
              : "")
          );
        },
      },
      xAxis: valueAxis(theme, xUnit, {
        min: x0,
        max: x1,
        interval: xStep,
        name: columnLabel(spec.x ?? "", spec.labels),
        nameLocation: "middle",
        nameGap: 26,
        splitLine: { show: false },
        axisLine: { show: true, lineStyle: { color: theme.axis, width: 1 } },
      }),
      yAxis: valueAxis(theme, yUnit, {
        min: y0,
        max: y1,
        interval: yStep,
        name: columnLabel(yCol ?? "", spec.labels),
        nameLocation: "middle",
        nameGap: 38,
        nameRotate: 90,
      }),
      brush: spec.key
        ? {
            toolbox: ["rect", "polygon", "clear"],
            xAxisIndex: 0,
            yAxisIndex: 0,
            seriesIndex: names.map((_, i) => i),
            brushStyle: { borderWidth: 1, color: theme.accentSoft, borderColor: theme.accent },
            // While dragging, look as the selection will once it's made.
            inBrush: quadrant ? { color: theme.series[0], opacity: 0.85 } : {},
            outOfBrush: { color: theme.mute, opacity: 0.2 },
          }
        : undefined,
      toolbox: spec.key ? { show: false, feature: { brush: { type: ["rect", "polygon", "clear"] } } } : undefined,
      series,
    },
    keys,
    brushable: !!spec.key,
    dropped,
  };
}

// ---------------------------------------------------------------- radar

function radar(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme } = input;
  const dims = spec.dims ?? [];
  const entities = rows.slice(0, 6);
  const maxOf = (d: string) => {
    const vals = rows.map((r) => frame.num(r, d)).filter((v): v is number => v !== null);
    const m = vals.length ? Math.max(...vals) : 1;
    return m > 0 ? m * 1.05 : 1;
  };
  const names = entities.map((r) => frame.text(r, spec.label) ?? "—");
  return {
    option: {
      ...base(input),
      legend: names.length > 1 ? { ...legend(theme, names), bottom: 0, top: "auto" } : { show: false },
      tooltip: {
        ...tooltipBase(theme),
        trigger: "item",
        formatter: (p: { name: string; value: number[]; color: string }) =>
          tipHead(theme, p.name) +
          dims
            .map((d, i) => tipRow(theme, null, columnLabel(d, spec.labels), formatValue(p.value[i], unitOf(spec, d))))
            .join(""),
      },
      radar: {
        // A narrow panel needs room beside the radar for the axis names.
        radius: input.dense ? "56%" : "66%",
        center: ["50%", names.length > 1 ? "48%" : "52%"],
        indicator: dims.map((d) => ({ name: columnLabel(d, spec.labels), max: maxOf(d), min: 0 })),
        axisName: { color: theme.muted, fontSize: 11 },
        axisLine: { lineStyle: { color: theme.grid } },
        splitLine: { lineStyle: { color: theme.grid } },
        splitArea: { show: false },
      },
      series: [
        {
          type: "radar",
          symbol: "circle",
          symbolSize: 8,
          data: entities.map((r, i) => ({
            name: names[i],
            value: dims.map((d) => frame.num(r, d) ?? 0),
            lineStyle: { width: 2, color: theme.series[i] },
            itemStyle: { color: theme.series[i], borderColor: theme.surface, borderWidth: 2 },
            areaStyle: { color: theme.series[i], opacity: 0.1 },
          })),
        },
      ],
    },
    keys: [entities.map((r) => frame.text(r, spec.key ?? spec.label))],
    brushable: false,
    dropped: rows.slice(6).map((r) => frame.text(r, spec.label) ?? "—"),
  };
}

// ---------------------------------------------------------------- parallel

function parallel(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme, selected } = input;
  const dims = spec.dims ?? [];
  const anySelected = !!selected && selected.size > 0;
  const highlight = new Set(spec.highlight ?? []);
  const keys = rows.map((r) => frame.text(r, spec.key ?? spec.label));
  const many = rows.length > 60;
  return {
    option: {
      ...base(input),
      tooltip: {
        ...tooltipBase(theme),
        trigger: "item",
        formatter: (p: { dataIndex: number }) => {
          const r = rows[p.dataIndex];
          return (
            tipHead(theme, frame.text(r, spec.label) ?? keys[p.dataIndex] ?? "") +
            dims
              .map((d) =>
                tipRow(theme, null, columnLabel(d, spec.labels), formatValue(frame.cell(r, d), unitOf(spec, d))),
              )
              .join("")
          );
        },
      },
      parallel: { left: 28, right: 44, top: 28, bottom: 18 },
      parallelAxis: dims.map((d, dim) => ({
        dim,
        name: columnLabel(d, spec.labels),
        nameTextStyle: { color: theme.muted, fontSize: 11 },
        nameLocation: "end",
        nameGap: 10,
        axisLine: { lineStyle: { color: theme.axis } },
        axisTick: { show: false },
        axisLabel: {
          color: theme.subtle,
          fontSize: 10.5,
          backgroundColor: theme.surface,
          padding: [1, 3],
          formatter: (v: number) => formatValue(v, unitOf(spec, d), "compact"),
        },
        splitLine: { show: false },
        areaSelectStyle: { width: 14, borderWidth: 1, color: theme.accent, borderColor: theme.accent, opacity: 0.18 },
      })),
      series: [
        {
          type: "parallel",
          smooth: false,
          inactiveOpacity: 0.06,
          activeOpacity: 1,
          lineStyle: { width: many ? 1 : 1.5, opacity: many ? 0.3 : 0.6, color: theme.series[0] },
          emphasis: { lineStyle: { width: 2.5, opacity: 1 } },
          data: rows.map((r, i) => {
            const key = keys[i];
            const lit = highlight.has(key ?? "") || (anySelected && key && selected?.has(key));
            const faded = anySelected && !lit;
            return {
              value: dims.map((d) => frame.num(r, d)),
              lineStyle: lit
                ? { color: theme.series[1], width: 2, opacity: 1 }
                : faded
                  ? { color: theme.mute, opacity: 0.12 }
                  : undefined,
            };
          }),
        },
      ],
    },
    keys: [keys],
    brushable: !!spec.key,
    dropped: [],
  };
}

// ---------------------------------------------------------------- sankey

function sankey(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme } = input;
  const nodes = unique(rows.flatMap((r) => [frame.text(r, spec.source) ?? "—", frame.text(r, spec.target) ?? "—"]));
  const unit = unitOf(spec, spec.value);
  const links = rows
    .map((r) => ({
      source: frame.text(r, spec.source) ?? "—",
      target: frame.text(r, spec.target) ?? "—",
      value: frame.num(r, spec.value) ?? 0,
    }))
    .filter((l) => l.value > 0 && l.source !== l.target);
  return {
    option: {
      ...base(input),
      tooltip: {
        ...tooltipBase(theme),
        trigger: "item",
        formatter: (p: {
          dataType: string;
          name: string;
          value: number;
          data: { source?: string; target?: string };
        }) =>
          p.dataType === "edge"
            ? tipHead(theme, `${p.data.source} → ${p.data.target}`) +
              tipRow(theme, null, columnLabel(spec.value ?? "", spec.labels), formatValue(p.value, unit))
            : tipHead(theme, p.name) + tipRow(theme, null, "Total", formatValue(p.value, unit)),
      },
      series: [
        {
          type: "sankey",
          left: 4,
          right: 96,
          top: 8,
          bottom: 8,
          nodeWidth: 10,
          nodeGap: 12,
          nodeAlign: "left",
          draggable: false,
          emphasis: { focus: "adjacency" },
          label: { color: theme.muted, fontSize: 11 },
          lineStyle: { color: "gradient", opacity: 0.24, curveness: 0.5 },
          itemStyle: { borderWidth: 0 },
          data: nodes.map((name, i) => ({ name, itemStyle: { color: theme.series[i] ?? theme.mute } })),
          links,
        },
      ],
    },
    keys: [nodes],
    brushable: false,
    dropped: [],
  };
}

// ---------------------------------------------------------------- treemap

function treemap(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme } = input;
  const unit = unitOf(spec, spec.value);
  const leaf = (r: number) => ({
    name: frame.text(r, spec.label) ?? "—",
    value: Math.max(0, frame.num(r, spec.value) ?? 0),
  });
  let data: Obj[];
  if (spec.series) {
    const groups = unique(rows.map((r) => frame.text(r, spec.series) ?? "—")).slice(0, MAX_SERIES);
    data = groups.map((g, i) => ({
      name: g,
      itemStyle: { color: theme.series[i] },
      upperLabel: { show: !input.dense, height: 20, color: theme.text, fontSize: 11, fontWeight: 600 },
      children: rows
        .filter((r) => (frame.text(r, spec.series) ?? "—") === g)
        .map((r) => ({ ...leaf(r), label: { color: inkOn(theme.series[i]) } })),
    }));
  } else {
    data = rows.map((r) => ({
      ...leaf(r),
      itemStyle: { color: theme.series[0] },
      label: { color: inkOn(theme.series[0]) },
    }));
  }
  return {
    option: {
      ...base(input),
      tooltip: {
        ...tooltipBase(theme),
        trigger: "item",
        formatter: (p: { name: string; value: number; treePathInfo: { name: string }[] }) =>
          tipHead(
            theme,
            p.treePathInfo
              .map((t) => t.name)
              .filter(Boolean)
              .join(" › "),
          ) + tipRow(theme, null, columnLabel(spec.value ?? "", spec.labels), formatValue(p.value, unit)),
      },
      series: [
        {
          type: "treemap",
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          label: { show: !input.dense, fontSize: 11, overflow: "truncate" },
          itemStyle: { borderColor: theme.surface, borderWidth: 2, gapWidth: 2, borderRadius: 4 },
          levels: [
            { itemStyle: { borderColor: theme.surface, borderWidth: 0, gapWidth: 3 } },
            {
              upperLabel: { show: !!spec.series && !input.dense, height: 20, fontSize: 11, fontWeight: 600 },
              itemStyle: { borderColor: theme.surface, borderWidth: 2, gapWidth: 2, borderRadius: 4 },
            },
            { itemStyle: { borderColor: theme.surface, borderWidth: 2, gapWidth: 2, borderRadius: 3 } },
          ],
          data,
        },
      ],
    },
    keys: [],
    brushable: false,
    dropped: [],
  };
}

// ---------------------------------------------------------------- heatmap

function heatmap(input: BuildInput, frame: Frame, rows: number[]): Built {
  const { spec, theme } = input;
  const yCol = ys(spec)[0];
  const xs = unique(rows.map((r) => frame.text(r, spec.x) ?? "—"));
  const yv = unique(rows.map((r) => frame.text(r, yCol) ?? "—"));
  const unit = unitOf(spec, spec.value);
  const cells = rows.map((r) => [
    xs.indexOf(frame.text(r, spec.x) ?? "—"),
    yv.indexOf(frame.text(r, yCol) ?? "—"),
    frame.num(r, spec.value),
  ]);
  const vals = cells.map((c) => c[2]).filter((v): v is number => v !== null);
  return {
    option: {
      ...base(input),
      grid: grid(8, 12, 40),
      tooltip: {
        ...tooltipBase(theme),
        trigger: "item",
        formatter: (p: { value: [number, number, number] }) =>
          tipHead(theme, `${formatCategory(xs[p.value[0]], true)} · ${yv[p.value[1]]}`) +
          tipRow(theme, null, columnLabel(spec.value ?? "", spec.labels), formatValue(p.value[2], unit)),
      },
      xAxis: categoryAxis(theme, xs, { splitArea: { show: false } }),
      yAxis: categoryAxis(theme, yv, { axisLine: { show: false } }),
      visualMap: {
        type: "continuous",
        min: vals.length ? Math.min(...vals) : 0,
        max: vals.length ? Math.max(...vals) : 1,
        calculable: false,
        orient: "horizontal",
        left: "center",
        bottom: 0,
        itemWidth: 10,
        itemHeight: 140,
        inRange: { color: theme.sequential },
        text: [
          formatValue(vals.length ? Math.max(...vals) : 1, unit, "compact"),
          formatValue(vals.length ? Math.min(...vals) : 0, unit, "compact"),
        ],
        textGap: 8,
        textStyle: { color: theme.subtle, fontSize: 10.5 },
        formatter: (v: number) => formatValue(v, unit, "compact"),
      },
      series: [
        {
          type: "heatmap",
          data: cells,
          itemStyle: { borderColor: theme.surface, borderWidth: 2, borderRadius: 3 },
          emphasis: { itemStyle: { borderColor: theme.text, borderWidth: 1 } },
        },
      ],
    },
    keys: [],
    brushable: false,
    dropped: [],
  };
}

/** The ECharts option for a spec (null for a table, which is drawn as HTML). */
/** A brush area as ECharts reports it at the end of a brush, in data coordinates. */
export interface BrushArea {
  brushType?: string;
  coordRange?: unknown;
}

function inArea(area: BrushArea, x: number, y: number): boolean {
  const c = area.coordRange as number[][] | number[] | undefined;
  if (!Array.isArray(c)) return false;
  const within = (v: number, [a, b]: number[]) => v >= Math.min(a, b) && v <= Math.max(a, b);
  if (area.brushType === "rect") return within(x, c[0] as number[]) && within(y, c[1] as number[]);
  if (area.brushType === "lineX") return within(x, c as number[]);
  if (area.brushType === "lineY") return within(y, c as number[]);
  if (area.brushType !== "polygon") return false;
  // Even-odd ray cast.
  const poly = c as number[][];
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The keys of the points inside the brush areas, where they are drawn (a capped point sits on the edge). */
export function keysInAreas(built: Built, areas: BrushArea[]): string[] {
  const out = new Set<string>();
  const series = asArray(built.option.series);
  series.forEach((s, i) => {
    if (s.silent) return; // the focus callout repeats a point
    const data = Array.isArray(s.data) ? (s.data as { value?: unknown }[]) : [];
    data.forEach((d, j) => {
      const key = built.keys[i]?.[j];
      const [x, y] = Array.isArray(d?.value) ? (d.value as unknown[]) : [];
      if (key && typeof x === "number" && typeof y === "number" && areas.some((a) => inArea(a, x, y))) out.add(key);
    });
  });
  return [...out];
}

function asArray(v: unknown): Obj[] {
  return Array.isArray(v) ? (v as Obj[]) : v ? [v as Obj] : [];
}

export function buildOption(input: BuildInput): Built | null {
  const frame = new Frame(input.data);
  const rows = orderRows(input.spec, frame);
  switch (input.spec.kind) {
    case "bar":
      return bar(input, frame, rows);
    case "line":
    case "area":
      return line(input, frame, rows);
    case "scatter":
    case "quadrant":
      return scatter(input, frame, rows);
    case "radar":
      return radar(input, frame, rows);
    case "parallel":
      return parallel(input, frame, rows);
    case "sankey":
      return sankey(input, frame, rows);
    case "treemap":
      return treemap(input, frame, rows);
    case "heatmap":
      return heatmap(input, frame, rows);
    case "table":
      return null;
  }
}

/** Rows a table view shows: the spec's columns (or all), in display order. */
export function tableView(spec: ChartSpec, data: ChartData): { columns: string[]; rows: unknown[][] } {
  const frame = new Frame(data);
  const order = orderRows(spec, frame);
  const named = spec.kind === "table" && spec.dims?.length ? spec.dims : null;
  const columns = (named ?? data.columns).filter((c) => data.columns.includes(c));
  return { columns, rows: order.map((r) => columns.map((c) => frame.cell(r, c))) };
}
