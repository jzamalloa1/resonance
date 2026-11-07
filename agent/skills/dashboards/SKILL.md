---
name: dashboards
description: How to show numbers in Resonance - charts in the chat (render_chart), dashboards (update_dashboard) and UI in replies (a2ui fences) - which chart form fits which question, and the recipe for a brand performance dashboard. Read before drawing a chart or building a dashboard.
---

# Charts and dashboards

Rows never pass through you: compute in the sandbox, write a small table to
`/workspace/out/`, and let a tool publish it (small counts are blanked first).

## A chart in the chat: `render_chart(path, spec, count_columns?)`

The spec names columns; the file holds the rows (aggregate first: a chart
reads best under ~200 points, a quadrant can take every ZIP area).

| Question | kind | Spec |
|---|---|---|
| Which is bigger? (≤ 15 categories) | `bar` (horizontal for long names) | `x` category, `y` measure, `sort: "desc"`, `highlight` for the ones you discuss |
| How did it change? | `line` / `area` | `x` date (ISO), `y` measure(s); forecast: `band {lower, upper}`, `split` (last actual date), `dashed: ["forecast"]` |
| Where do two measures put each area? | `quadrant` | `x` need, `y` resonance, `size`, `key: "zcta"`, `link: "zcta"`, `label`; `quadrant.y: 100` for an index |
| How does one area compare with a few others? | `radar` (≤ 6 rows, 3–8 dims) | `label`, `dims` |
| Many areas across several drivers | `parallel` | `dims`, `key` + `link: "zcta"` to brush the map |
| Where do patients drop out? | `sankey` | `source`, `target`, `value` (one row per flow) |
| What is the mix? | `treemap` | `series` (group), `label`, `value` |
| Week × region intensity | `heatmap` | `x`, `y`, `value` |

- One measure per axis: never two scales on one chart. Two measures of
  different size are two charts.
- `units`: "%" (already a percent), "share" (0–1), "$", "index". `labels`
  give columns readable names. `sources` are catalog ids (`places`, `acs`,
  `partd`, `hpsa`, `svi`, `brand`).
- With `link: "zcta"` the chart cross-filters the map: the user brushes
  points and sees the areas light up. Use it whenever rows are ZIP areas.
- Pass `count_columns` for counts of people or prescriptions.

## A dashboard: `update_dashboard(update)`

One per conversation; the user drags, resizes, renames and removes tiles, and
their layout is kept (it reaches you as `<dashboard_context>`). Add tiles in
one call per section so they stream in together; change a tile by its id.

- **stat** tiles first (3–4, `size: "s"`): one number each, `delta` with
  `delta_label` and `good`, a 13–26 point `sparkline`, a `source`.
- **chart** tiles: `chart_id` from an earlier render_chart, or `path` + `spec`
  to draw it right there. `size: "l"` for the trend, `"m"` for the rest.
- **map** tile: `layer: "opportunity" | "resonance" | "prevalence"` (needs
  build_area_features first).
- **text** tile: two to four lines of what it means (markdown).
- `note`: one line for the history ("Added the hub funnel").

### Brand performance dashboard (Velarin demo pack)

1. NBRx by week (`nbrx_by_zip_weekly.csv`): sum by `week_start`; the last
   26 weeks plus an 8-week forecast (statsmodels ExponentialSmoothing or a
   linear trend) with an 80% interval → `line` with `band`, `split`, `dashed`.
2. Stats: NBRx in the last 13 weeks vs. the 13 before; ZIP areas with
   resonance above 100; high-need/low-resonance areas (diabetes % above the
   median, resonance under 100); hub abandonment (1 − starts / approvals).
3. Hub funnel (`hub_enrollments.csv`): Enrolled → PA approved → Started, with
   the drop-outs → `sankey`.
4. Share of class by specialty (`hcp_activity.xlsx` joined to the prescribers
   file for specialty) → `bar`, `units: share`.
5. The need × resonance `quadrant` from `area_features_<st>.csv`, and a
   `map` tile of opportunity.
6. A `text` tile: what it says and what to do next.

## UI in a reply (```a2ui fences)

Your prompt's "Showing UI in your replies" section has the components. Use
AreaCard / AreaTable / HcpCard to show places and prescribers you talk about
(ids only: the values come from the map), a Stat for a headline number, a
FollowUp for next steps. Charts of real data still go through render_chart.
