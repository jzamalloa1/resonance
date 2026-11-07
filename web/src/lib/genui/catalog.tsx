"use client";

import * as C from "@/components/genui/components";
import { type GenerativeUITheme, useGenerativeUIFunction } from "@/lib/copilotkit/genui";
import { useDashboardStage } from "@/lib/dashboards/stage";
import { useOptionalMapStage } from "@/lib/geo/stage";
import { buildResonanceUI } from "./definition";

/** The catalog the browser renders the agent's ```a2ui fences with. */
export const resonanceUI = buildResonanceUI({
  AreaCard: C.AreaCard,
  AreaTable: C.AreaTable,
  HcpCard: C.HcpCard,
  Stat: C.Stat,
  Chart: C.Chart,
  ThemeQuote: C.ThemeQuote,
  ComplianceFlag: C.ComplianceFlag,
  Sources: C.Sources,
  DriverBreakdown: C.DriverBreakdown,
  ChannelMix: C.ChannelMix,
});

/**
 * The standard components' `--a2ui-*` variables, pointed at our tokens: one
 * set for both themes, since the tokens themselves switch with data-theme.
 */
export const GENUI_THEME: GenerativeUITheme = {
  "--a2ui-font-family": "var(--font-sans)",
  "--a2ui-color-accent": "var(--rs-accent)",
  "--a2ui-color-on-accent": "var(--rs-text-on-accent)",
  "--a2ui-color-focus": "var(--rs-ring)",
  "--a2ui-color-panel": "var(--rs-panel-solid)",
  "--a2ui-color-control": "var(--rs-hover)",
  "--a2ui-color-slider-track": "var(--rs-active)",
  "--a2ui-color-shimmer": "var(--rs-hover)",
  "--a2ui-color-text-default": "var(--rs-text)",
  "--a2ui-color-text-prose": "var(--rs-text)",
  "--a2ui-color-text-primary": "var(--rs-text)",
  "--a2ui-color-text-emphasis": "var(--rs-text)",
  "--a2ui-color-text-secondary": "var(--rs-text-muted)",
  "--a2ui-color-text-tertiary": "var(--rs-text-subtle)",
  "--a2ui-color-text-success": "var(--rs-good)",
  "--a2ui-color-text-warning": "var(--rs-warning)",
  "--a2ui-color-text-caution": "var(--rs-warning)",
  "--a2ui-color-text-danger": "var(--rs-danger)",
  "--a2ui-color-text-info": "var(--rs-accent-2)",
  "--a2ui-color-text-discovery": "var(--rs-accent-strong)",
  "--a2ui-color-surface": "var(--rs-panel-solid)",
  "--a2ui-color-surface-secondary": "var(--rs-hover)",
  "--a2ui-color-surface-tertiary": "var(--rs-active)",
  "--a2ui-color-surface-elevated": "var(--rs-bg-elevated)",
  "--a2ui-color-surface-soft": "var(--rs-hover)",
  "--a2ui-color-border-default": "var(--rs-border)",
  "--a2ui-color-border-subtle": "var(--rs-border)",
  "--a2ui-color-border-strong": "var(--rs-border-strong)",
  "--a2ui-color-border-control": "var(--rs-border-strong)",
  "--a2ui-color-info-soft": "var(--rs-accent-2-soft)",
  "--a2ui-color-success-soft": "var(--rs-good-soft)",
  "--a2ui-color-warning-soft": "var(--rs-warning-soft)",
  "--a2ui-color-caution-soft": "var(--rs-warning-soft)",
  "--a2ui-color-danger-soft": "var(--rs-danger-soft)",
  "--a2ui-color-discovery-soft": "var(--rs-accent-soft)",
  "--a2ui-color-badge-secondary": "var(--rs-hover)",
};

/** The app functions generated UI can call (one handler each, mounted on Explore). */
export function GenUIFunctions() {
  const stage = useOptionalMapStage();
  const board = useDashboardStage();
  useGenerativeUIFunction(resonanceUI, "showOnMap", ({ zctas, label }) => {
    if (!stage) return { shown: 0 };
    board?.setView("map");
    stage.setCrossfilter(zctas, label ?? "The agent's selection");
    stage.flyTo(zctas, label);
    return { shown: zctas.length };
  });
  useGenerativeUIFunction(resonanceUI, "openDashboard", () => {
    board?.setView("dashboard");
    return { open: !!board?.dashboard };
  });
  return null;
}
