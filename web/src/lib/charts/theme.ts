import { POINT_UNKNOWN, SEQUENTIAL, type Theme } from "@/lib/geo/ramps";

/**
 * Chart colors and type, read from the Midnight Aurora tokens (globals.css)
 * so charts follow the theme. Series slots are the validated categorical
 * order: assigned by entity order, never cycled past eight.
 */
export interface ChartTheme {
  mode: Theme;
  surface: string;
  text: string;
  muted: string;
  subtle: string;
  grid: string;
  axis: string;
  accent: string;
  accentSoft: string;
  /** De-emphasized marks: the other areas, the unselected. */
  mute: string;
  series: string[];
  /** Magnitude (heatmap cells): the map's sequential ramp. */
  sequential: string[];
  font: string;
  tooltipBg: string;
  tooltipBorder: string;
}

const FALLBACK: Record<Theme, Omit<ChartTheme, "mode" | "mute" | "sequential" | "font">> = {
  dark: {
    surface: "#10121b",
    text: "#e8eaf2",
    muted: "#a3a9bd",
    subtle: "#737a91",
    grid: "#23263a",
    axis: "#3a3e55",
    accent: "#8b5cf6",
    accentSoft: "rgba(139, 92, 246, 0.16)",
    series: ["#9085e9", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#3987e5", "#e66767"],
    tooltipBg: "#10121b",
    tooltipBorder: "rgba(255, 255, 255, 0.15)",
  },
  light: {
    surface: "#fcfcfe",
    text: "#0d1020",
    muted: "#4a5068",
    subtle: "#6e748a",
    grid: "#e3e4ec",
    axis: "#c3c5d2",
    accent: "#6d3fe0",
    accentSoft: "rgba(109, 63, 224, 0.1)",
    series: ["#6250d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#2a78d6", "#e34948"],
    tooltipBg: "#ffffff",
    tooltipBorder: "rgba(15, 18, 34, 0.16)",
  },
};

/** The theme for `mode` without a DOM (scripts, tests). */
export function fallbackTheme(mode: Theme): ChartTheme {
  return {
    mode,
    ...FALLBACK[mode],
    mute: POINT_UNKNOWN[mode],
    sequential: SEQUENTIAL[mode],
    font: "Geist, ui-sans-serif, system-ui, sans-serif",
  };
}

/** The live theme, from the CSS variables on <html>. */
export function readChartTheme(): ChartTheme {
  if (typeof document === "undefined") return fallbackTheme("dark");
  const root = document.documentElement;
  const mode: Theme = root.getAttribute("data-theme") === "light" ? "light" : "dark";
  const base = fallbackTheme(mode);
  const css = getComputedStyle(root);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    ...base,
    surface: read("--rs-chart-surface", base.surface),
    text: read("--rs-text", base.text),
    muted: read("--rs-text-muted", base.muted),
    subtle: read("--rs-text-subtle", base.subtle),
    grid: read("--rs-grid", base.grid),
    axis: read("--rs-axis", base.axis),
    accent: read("--rs-accent", base.accent),
    accentSoft: read("--rs-accent-soft", base.accentSoft),
    series: base.series.map((c, i) => read(`--rs-series-${i + 1}`, c)),
    tooltipBg: read("--rs-panel-solid", base.tooltipBg),
    tooltipBorder: read("--rs-border-strong", base.tooltipBorder),
    font: getComputedStyle(document.body).fontFamily || base.font,
  };
}

/** White or near-black text for a label set inside a colored fill, by the fill's luminance. */
export function inkOn(fill: string): string {
  const hex = fill.replace("#", "");
  if (hex.length !== 6) return "#ffffff";
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#0d1020" : "#ffffff";
}
