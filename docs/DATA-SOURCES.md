# Data sources

Resonance combines the brand team's own data (uploaded, synthetic in the demo)
with public data. Every public source is fetched by a tool **in the agent
process** — the LangSmith sandbox can reach package registries only — cached
on disk in `data/cache/public/` (gitignored), and handed to the sandbox as CSV
files. Results cite the source and vintage. Probed and verified 2026-11-01.

The catalog the agent and the data room use is `agent/publicdata/catalog.py`.

## Public data

| Source | Publisher | Vintage | Grain | Access | Fetch tool → file |
|---|---|---|---|---|---|
| PLACES: Local Data for Better Health | CDC | 2025 release | ZCTA | Socrata `kee5-23sr`, keyless | `fetch_health_burden` → `places_zcta_<st>.csv` |
| American Community Survey 5-year | Census | 2020–2024 | ZCTA | api.census.gov, free key (`CENSUS_API_KEY`) | `fetch_demographics` → `acs_zcta_<st>.csv` |
| Medicare Part D Prescribers by Provider and Drug | CMS | 2024 | NPI × drug | data.cms.gov data-api, keyless | `fetch_prescribers` → `partd_<class>_<st>.csv` |
| Medicare Part D Prescribers by Provider | CMS | 2024 | NPI | data.cms.gov data-api (column selection) | practice ZIP + RUCA for the above |
| Health Professional Shortage Areas: Primary Care | HRSA | current designations | county / tract | national CSV (~50 MB) | `fetch_access` → `access_zcta_<st>.csv` |
| Social Vulnerability Index | CDC/ATSDR | 2022 | county | per-state CSV | `fetch_access` |
| ZCTA Gazetteer | Census | 2024 | ZCTA | zip | internal point, land area |
| ZCTA to County Relationship File | Census | 2020 | ZCTA × county | text file | ZCTA → dominant county → state |

### What each gives, and the caveats

- **PLACES** — model-based small-area estimates (% of adults): diagnosed
  diabetes, obesity, routine checkup, uninsured 18–64, high blood pressure.
  `diabetic_adults` = adults × diabetes %. Smooth estimates, not counts.
  Transportation and food insecurity are blank at ZCTA level in this release.
- **ACS** — % aged 45–64 and 65+ (sex-by-age table), median household income,
  % speaking Spanish at home, % uninsured, % on Medicaid. ZCTAs aren't nested
  in states in the API: the national table is fetched once and filtered.
  Margins of error are large for small ZCTAs.
- **Part D** — Medicare only, so it under-represents patients under 65. Rows
  under 11 claims are absent; beneficiary counts under 11 are blank. Use it
  for relative prescribing (who writes a class), not market size. Classes are
  defined by CMS generic names (GLP-1 includes the insulin combinations with
  liraglutide and lixisenatide; teduglutide, a GLP-2, is excluded).
- **HRSA HPSA** — only *Designated* area designations (geographic, high-needs
  geographic, population); facility designations describe a site, not a
  place. Summarized per county: any designation, whole-county, highest score.
- **SVI** — county percentile ranks (0 least, 1 most vulnerable), plus %
  limited English and % without a vehicle.
- **Geography** — each ZCTA belongs to the county holding most of its land,
  and through it to a state.

## For the map (Phase 3)

Fetched by the workspace bridge (`bridge/workspace_bridge/geo.py`), cached in
the same folder, served to signed-in users through `/api/geo/*`.

| Source | Publisher | Vintage | Grain | Used for |
|---|---|---|---|---|
| Cartographic Boundary Files: ZCTAs, 1:500,000 | Census | 2020 | ZCTA | ZIP-area shapes per state (66 MB once; a state's slice simplified to ~3 MB, ~0.8 MB gzipped) |
| Cartographic Boundary Files: Counties, 1:20,000,000 | Census | 2024 | county | the national backdrop, state outlines |
| PLACES: County Data | CDC | 2025 release | county | diagnosed diabetes (crude %) behind the map on landing |
| Valhalla on OpenStreetMap | FOSSGIS e.V. | live | road network | drive-time areas (15/30/45/60 min) and minutes to the nearest endocrinologists |

- **Shapes** are simplified as a *coverage* (shapely 2.2 `coverage_simplify`,
  ~300 m), so neighboring ZIP areas keep sharing edges: no slivers or
  overlaps. Coordinates are rounded to 4 decimals (~11 m).
- **Valhalla's public server** is a fair-use demo service: each question is
  asked once and cached; matrix legs over 150 km are refused, so only
  endocrinologists within 140 km (straight line) are asked about. Override
  with `VALHALLA_URL` for your own instance.
- **Endocrinologists** are placed at their practice ZIP's internal point (Part
  D gives the ZIP, not the street address), so drive times are ZIP-to-ZIP.

### Derived per ZIP area (`agent/analytics/features.py`)

`build_area_features` joins the sources above into one row per ZCTA with at
least 300 adults (1,646 in Texas):

| Column | From | How |
|---|---|---|
| `endos_within_30mi`, `nearest_endo_mi` | Part D + gazetteer | Part D endocrinologists within 30 miles (straight line), and the nearest |
| `class_openness` | Part D | GLP-1 class claims written within 15 miles per 1,000 residents 65+ |
| `brand_nbrx`, `brand_per_1k`, `resonance_index` | brand data + PLACES | NBRx over the period; per 1,000 diabetic adults; against the state rate (100). 1–10 NBRx: all three blank |
| prescriber `brand_share` | brand HCP activity | brand Rx / class Rx per NPI; 1–10 brand Rx: blank |

The demo-pack generator computes its drivers with the same functions, so the
map shows the features the synthetic brand was built from.

### Planned (Phase 6+)

NPPES (prescriber details), CMS Open Payments (industry payments by product),
Overture Maps places (pharmacies, clinics, community centers) via DuckDB,
openFDA.

## The brand's data: the Velarin demo pack

Velarin is a **fictional** once-weekly GLP-1 receptor agonist for adults with
type 2 diabetes. openFDA has no product of that name (labels, Drugs@FDA, NDC;
checked 2026-11-01). The pack (`data/demo/velarin/`) is a year of synthetic
brand data for Texas, generated by `data/demo/generate.py` from the real
public features above:

| File | Grain | Holds |
|---|---|---|
| `nbrx_by_zip_weekly.csv` | ZIP × week | new-to-brand and total prescriptions, Oct 2025 – Sep 2026 |
| `hcp_activity.xlsx` | NPI × quarter | brand Rx, GLP-1 class Rx, rep calls, samples (real NPIs, simulated activity) |
| `hub_enrollments.csv` | ZIP3 × month | enrollments → PA approvals → starts, abandonment |
| `dtc_campaign.csv` | DMA × week | impressions, clicks, spend (flight weeks) |
| `call_notes.csv` | call | rep notes; three contain patient identifiers on purpose |
| `field_insights.pdf` | document | Q3 field insights memo |
| `pharmacy_followups.csv` | patient | a patient-level file (fictional people) the PHI shield must block |

Weekly NBRx per ZIP area follow a known model, written to
`data/demo/ground_truth.json` (never part of the pack): diabetes prevalence,
age 45–64, endocrinologist access and GLP-1 class openness push resonance up;
shortage areas, copay friction (high in the Rio Grande Valley, Laredo and El
Paso) and uninsurance pull it down; obesity and Spanish spoken at home are
correlated but not causes. Plain least squares on the pack recovers every
driver's sign and rough size, and hub abandonment is 49% in the Rio Grande
Valley against 19% statewide. DMAs are approximate (nearest market center).
Counts under 11 are left in so the shield can flag them.

Regenerate with `make demo-pack` (byte-identical; the first run needs
`CENSUS_API_KEY` and fetches the public data).

## Uploads and the PHI shield

Every upload passes `agent/compliance/phi.py` (via the workspace bridge)
before it's stored: patient-level tables are blocked, free text is redacted
in place (SSNs, dates of birth with a cue, record numbers, phones, emails,
street addresses, names after "patient"/"Pt"), small cells are flagged.
Ambiguous columns go to a cheap model that sees only the column names and
value *shapes*, never values. Prescriber names and NPIs are public and pass.
