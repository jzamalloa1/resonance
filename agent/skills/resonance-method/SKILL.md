---
name: resonance-method
description: How Resonance answers "where else should I focus patient outreach?" - the resonance index, the steps from data to focus areas, and the sandbox layout. Read before planning an analysis.
---

# The Resonance method

The question: **where is the brand resonating with patients and doctors, why,
and which other places and doctors look like the places it resonates but
haven't caught on yet?**

## Resonance index

The unit is the ZIP area (ZCTA). The brand's demand is measured against the
need it could serve:

    resonance = new-to-brand Rx (NBRx) per 1,000 diabetic adults, over a period

- NBRx comes from the brand team's data (`nbrx_by_zip_weekly.csv` in the demo).
  Brand ZIP5 joins to ZCTA directly; treat a ZIP5 with no ZCTA as unplaced.
- Diabetic adults = adults × diagnosed-diabetes % (CDC PLACES, `diabetic_adults`
  from `fetch_health_burden`).
- Use at least a quarter of data per ZIP area, and drop or pool areas with
  fewer than 11 NBRx in the period (small cells).
- Report the index next to its numerator and denominator, never alone.

## Steps

1. **Understand the brand data.** Profile each file, map its columns
   (geography, time, metric, entity), confirm the mapping with the user.
2. **Pull public context in parallel**: disease burden and demographics
   (epidemiologist), prescribers (hcp-scout), access (access-analyst).
3. **Where it resonates**: compute the index per ZIP area; find the hotspots.
4. **Why**: relate resonance to drivers (diabetes prevalence, age 45-64,
   endocrinologist access, GLP-1 class openness, shortage areas, coverage,
   copay friction from hub data). Correlation first; a model when asked.
5. **Where else**: high need, low resonance, and similar on the drivers to the
   hotspots (look-alikes). Then the doctors there: high class prescribing, low
   brand share.
6. **What to do**: channels per area, within the label and the user's
   constraints, with the evidence for each.

## Sandbox layout

    /workspace/attachments/   the user's uploads (read-only by convention)
    /workspace/data/public/   fetch-tool outputs (CSV)
    /workspace/data/brand/    normalized brand data (Parquet or CSV)
    /workspace/out/           results: tables, JSON for layers and charts
    /workspace/scripts/       analysis code

Name outputs for what they hold (`out/resonance_by_zcta_tx.csv`), keep one
row per entity, and keep the keys (`zcta`, `npi`, `week_start`) as columns.
