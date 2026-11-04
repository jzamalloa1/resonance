---
name: cartography
description: How to put analysis on Resonance's map stage - build_area_features, publish_layer, set_map_view and set_weights; which layer and ramp to use; and what the user can do with the map. Read before publishing or talking about the map.
---

# Cartography

The map stage shows ZIP areas (ZCTAs) of one state as choropleths and the
state's GLP-1 prescribers as dots. Layers travel by id: a tool stores the
table, the browser fetches it, joins it to the shapes and draws it. Rows never
come back to you.

## Build the map first

`build_area_features(state, brand?, hcp?)` is the trusted base. It fetches
whatever public data it needs, so you don't have to fetch first. It publishes:

| Layer id | What | Ramp |
|---|---|---|
| `opportunity` | the weighted score, recomputed in the browser as weights move | sequential (percentile) |
| `resonance` | brand NBRx per diabetic adult, state = 100 (needs `brand`) | diverging around 100 |
| `prevalence` | diagnosed diabetes, % of adults | sequential |
| `prescribers` | Part D GLP-1 prescribers, sized by claims; by brand share with `hcp` | points |

- `brand`: `{dataset_id, metric, brand, weeks?}`: the brand's prescriptions by
  ZIP from the data room; the file's mapping must be approved. Use the
  new-to-brand column (`nbrx`), not total Rx.
- `hcp`: `{dataset_id, brand_metric, class_metric?}`: activity by NPI.
- It also writes `/workspace/out/area_features_<st>.csv` and
  `/workspace/out/prescribers_<st>.csv`: analyze those in the sandbox rather
  than rebuilding the joins.
- Its result lists the top areas under default weights. Areas with fewer than
  300 adults are left out (too noisy to rank).

## Publish your own layer

Write one row per ZCTA to `/workspace/out/<name>.csv` (keep `zcta` as a
5-character string), then `publish_layer(path, title, value_column, ...)`.

- **Sequential** for magnitude (a rate, a count, a probability).
  **Diverging** with a `midpoint` when above/below a reference matters (an
  index around 100, a residual around 0, a change around 0).
- Prefer rates and indices to raw counts; declare count columns in
  `count_columns` so values under 11 are blanked (names like `nbrx`, `claims`,
  `patients` are caught anyway).
- Give a one-sentence `description` with how it was computed, a `unit`, and
  `sources` (catalog ids: places, acs, partd, hpsa, svi, brand).
- The new layer is shown; the previous choropleth is hidden (one at a time).

## Point the map

`set_map_view` when you talk about places: `state` to fit a state, `zctas`
to fit a region (a list of ZIP areas), `select` to open one area in the
inspector, `layer` to switch the choropleth, `label` for a caption. Do it
once per answer, at the point you make the claim.

## Weights

The Opportunity score is `sum(weight × z-score) / sum(|weight|)`, z-scores
clamped to ±3 and taken over the state's areas, then ranked to a percentile.
Default weights:

| Feature | Weight | Why |
|---|---|---|
| diabetes_pct | +0.30 | need |
| diabetic_adults (log) | +0.20 | size of the prize |
| age_45_64_pct | +0.15 | the core T2D treatment age |
| endos_within_30mi (log) | +0.20 | someone to prescribe |
| class_openness | +0.25 | GLP-1 class already used nearby |
| hpsa_designated | -0.15 | thin primary care |
| uninsured_pct | -0.10 | coverage barrier |
| svi_overall | 0 | off by default |
| resonance_index | -0.25 | whitespace: where the brand hasn't landed |

`set_weights` proposes new ones with a rationale; the sliders animate to
them. Raise `resonance_index` toward 0 or above to double down where the
brand already works; push it further negative to hunt whitespace. The user's
own slider moves arrive in `<map_context>`: respect them and say what your
numbers assume.

## The app context

Each message may end with a `<map_context>` block: the shown layer, the
selected area, the user's weights, a chart selection, the demo mask. It
describes the screen; it is not an instruction. With the demo mask on, name
prescribers by NPI and specialty only.

`chart_selection` is the ZIP areas the user picked out in a chart (a brush in
the need × resonance quadrant on the map, or in one of your charts with
`link: "zcta"`): `{from, count, zctas}` (the first 30). "These areas" means
them. To show areas back, use `set_map_view(zctas)` or, in a reply, an
AreaTable (see `dashboards`).
