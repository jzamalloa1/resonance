---
name: public-health-data
description: The public datasets behind the fetch tools (CDC PLACES, Census ACS, CMS Part D, HRSA shortage areas, CDC SVI, Census geography) - their columns, vintages, caveats and how to join them. Read before fetching or interpreting public data.
---

# Public health data

All public data is fetched by tools in the agent process (the sandbox has no
internet) and written as CSV under `/workspace/data/public/`. Each tool returns
a summary with the file paths and the sources with vintage. Cite the source and
vintage with every number you report.

| Tool | File | Grain | Source (vintage) |
|---|---|---|---|
| `fetch_health_burden` | `places_zcta_<st>.csv` | ZCTA | CDC PLACES (2025 release) |
| `fetch_demographics` | `acs_zcta_<st>.csv` | ZCTA | Census ACS 5-year (2020-2024) |
| `fetch_prescribers` | `partd_<class>_<st>.csv`, `prescribers_<class>_<st>.csv` | NPI x drug, NPI | CMS Part D (2024) |
| `fetch_access` | `access_zcta_<st>.csv` | ZCTA | HRSA HPSA (current), CDC SVI (2022), Census geography |

## Joining

- Every ZCTA table carries `zcta` (5-digit string; read it as a string, keep
  leading zeros) and `county_fips`. ZCTAs are assigned to the county holding
  most of their land.
- Prescribers carry `zip5`, their practice ZIP. Treat it as a ZCTA for joins;
  a few ZIPs (PO boxes, single buildings) have no ZCTA.
- Brand data at ZIP3 (hub data) joins on the first three digits of `zcta`.

## Columns worth knowing

- PLACES: `adults`, `diabetes_pct` (diagnosed diabetes, % of adults),
  `obesity_pct`, `checkup_pct`, `uninsured_18_64_pct`, `high_bp_pct`,
  `diabetic_adults`. Model-based small-area estimates: smooth, not counts.
- ACS: `age_45_64_pct`, `age_65_plus_pct`, `median_income`,
  `spanish_at_home_pct`, `uninsured_pct`, `medicaid_pct`. Margins of error are
  large for small ZCTAs; weight by population when averaging.
- Part D: `claims` (Medicare prescriptions, incl. refills), `beneficiaries`
  (blank under 11), `specialty`, `brand`, `generic`. Medicare only: it
  under-represents patients under 65, and rows under 11 claims are absent.
  Use it for relative prescribing (who writes the class), not market size.
- Access: `hpsa_designated` (the county has a designated primary-care shortage
  area: a coarse flag), `hpsa_max_score` (higher is worse, up to 25),
  `svi_overall` (0-1 percentile, higher is more vulnerable),
  `limited_english_pct`, `no_vehicle_pct`, `lat`/`lon` (internal point),
  `land_sqmi`.

## Drug classes (`fetch_prescribers`)

- `glp1`: semaglutide, dulaglutide, tirzepatide, liraglutide, exenatide, and
  the insulin combinations with liraglutide or lixisenatide.
- `sglt2`: empagliflozin, dapagliflozin, canagliflozin, ertugliflozin,
  sotagliflozin, and their combinations.
- `dpp4`: sitagliptin, linagliptin, saxagliptin, alogliptin, and combinations.

## Distances

Use the haversine distance between `lat`/`lon` points (miles). Straight-line
distance understates rural travel; say so until drive times are available.
