---
name: driver-modeling
description: The driver model behind "why does the brand resonate where it does?" - what fit_driver_model fits, how to read its drivers, R², untapped potential and look-alikes, what it can't say, and how to write your own model code for approval. Read before fitting or explaining a model.
---

# Driver modeling

## fit_driver_model(state)

A trusted script (`/workspace/scripts/resonance/drivers.py`), so it runs
without approval and streams to the Console. It needs the map built with the
brand's data (`build_area_features` with `brand`): it reads
`/workspace/out/area_features_<st>.csv`.

- **Outcome**: log of the resonance index (brand NBRx per diabetic adult,
  state = 100), over areas with one (11+ NBRx). Areas are weighted by their
  diabetic adults.
- **Model**: gradient boosting (400 shallow trees), scored by 5-fold
  cross-validation next to a ridge regression on the same features.
- **Explanation**: SHAP. Each driver's `share` of the explanation, its
  `direction` (up, down, mixed), its `strength` (strong ≥ 15%, moderate ≥ 7%,
  weak ≥ 3%, none) and `per_sd_pct`: how much one standard deviation of the
  feature moves expected resonance.
- **Per area** (`/workspace/out/drivers_by_zcta_<st>.csv`): `expected_index`
  (out-of-fold where the area was fitted), `gap_index` (expected − actual),
  `untapped_nbrx` (the NBRx a year the gap is worth; for areas with 1-10 NBRx
  the actual is taken as 10, so it's a floor), `lookalike_pct` (how closely
  the area's drivers match the hotspots, the top 10% by index), and one
  `shap_<feature>` column per driver.

It publishes three layers (`untapped`, shown; `expected`; `lookalike`) and
moves the Opportunity weights to the drivers (source "model": the sliders
animate, and the user can move them again).

## Reading it out

- Lead with the fit: "the drivers explain 81% of the variation across areas
  (cross-validated)". If the linear model scores about the same, the
  relationships are close to linear; say so.
- Then the strong and moderate drivers, with direction and size: "an area one
  standard deviation higher in endocrinologist access resonates about 21%
  more". Name the decoys that came out near zero (obesity, Spanish at home):
  correlated with the drivers, not drivers themselves.
- Then where it points: the top untapped areas with their expected and actual
  index and untapped NBRx, and their look-alike score.
- Show it: `render_chart` a bar of driver shares or an expected-vs-actual
  scatter from the files above, or a DriverBreakdown in an a2ui fence.

## What it can't say

- **Associations, not causes.** "Areas with more endocrinologists resonate
  more", never "adding endocrinologists would raise resonance".
- Copay friction has no column: coverage and income stand in for it. Hub
  abandonment is a ZIP3 measure and too coarse for the model; it sizes the
  copay channel in the plan instead.
- A 0/1 feature held by most areas (a primary-care shortage designation) can
  read weak even when its effect is real: little variation to learn from.
- Areas with fewer than 11 NBRx were not fitted; their expected index is a
  prediction, and their gap a floor.

## Your own model code

Anything beyond the trusted script is model-written code: it waits for the
user's approval, and they read it first. Keep it short and readable:

1. Write one script to `/workspace/scripts/<name>.py` that reads files under
   `/workspace/out/` or `/workspace/data/`, prints a few summary lines, and
   writes its result to `/workspace/out/` (CSV or JSON).
2. Run it with a single `execute` call: `python3 /workspace/scripts/<name>.py`.
3. Report the numbers, with the file they came from. Never print rows, and
   never print a count from 1 to 10.
