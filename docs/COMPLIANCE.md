# Compliance

How Resonance keeps patient privacy, small cells, the label and promotional
review in hand. Each control names the code that enforces it and the check
that holds it there.

_Last updated: 2026-11-07 — Phase 7._

## The controls

| Control | What it does | Where | Checked by |
|---|---|---|---|
| **PHI shield** | Scans every upload; blocks patient-level identifiers, redacts free text, flags small cells | `agent/compliance/phi.py`, run by the bridge's `/scan` | `agent/tests/test_phi.py` |
| **Small-cell suppression** | Counts 1-10 are blanked (or shown as "<11") in everything published | `agent/compliance/suppression.py` and the paths below | `test_map.py`, `test_charts.py`, `test_compliance.py` |
| **Hard constraints** | The user's rules (memories) exclude areas from scores and rankings, and set the label | `agent/compliance/constraints.py` ⇄ `web/src/lib/memories/rules.ts` | parity fixture `constraints-parity.json` (pytest + `verify-map.ts`) |
| **LabelGuard** | Off-label populations and indications: blocks drafts and reports, flags replies | `agent/compliance/label.py`, `agent/middleware/label_guard.py`, bridge `/label-check` | `test_compliance.py`, `test_report.py`, `bridge/tests/test_geo.py` |
| **MLR gate** | Every outreach draft waits for the user, and is saved only as a watermarked DRAFT | `agent/tools/materials.py` (`interrupt_on`), the approval card | `test_compliance.py`; live check |
| **Audit log** | Uploads, blocks, runs, every tool call, memories, ratings, LabelGuard events, MLR and focus decisions, report versions and restores, exports and their downloads | `web/src/lib/server/audit.ts`, the run log (`runs.ts`), `/api/internal/audit` | `verify-routes.ts` |
| **Citations** | Every number in a report cites its dataset (and vintage) or the model that made it; unknown sources are dropped and named back to the agent | `agent/tools/report.py` | `test_report.py`, `verify-reports.ts` |
| **Demo mask** | Prescriber names become NPI labels on screen and in the agent's words | `web/src/lib/mask.ts`, app context | `verify-map.ts` |

## Small cells: every path out (the Phase 5 audit)

"Out" means anything that reaches the browser or another person. The
sandbox's own working files (and their previews in the Workspace tab) are the
user's own data, inside their conversation, and are not published.

| Path | Counts in it | Guard |
|---|---|---|
| `build_area_features` → the area matrix (`features` artifact) | adults, adults with diabetes, brand NBRx | `suppress` over every `count=True` column before publishing (**added in Phase 5**: adults and adults with diabetes went out unblanked); NBRx 1-10 also blanks the rate and the index |
| `build_area_features` → prescriber points | class claims (Part D suppresses <11 at the source), brand Rx | brand Rx 1-10 blanked, with its share |
| `publish_layer` | any count column the model wrote | declared `count_columns`, plus columns whose name and whole-number values say count |
| `render_chart` (and chart tiles) | any count column | the same detection, before the artifact is written |
| `update_dashboard` stat tiles | a stat without a unit is a count | **added in Phase 5**: 1-10 shows as "<11", its delta dropped; a sparkline holding small counts is dropped (`suppress_stat`) |
| Text tiles, replies, a2ui fences | whatever the model writes | instructions + the `pharma-compliance` skill (not enforceable in code) |
| Outreach drafts | rarely any | the MLR gate: a person reads every draft |
| `fit_driver_model` → the driver model (`drivers` artifact) | expected and untapped NBRx (model estimates) | fitted on the suppressed area table only: an area with 1-10 NBRx was never seen, its actual counted as 10, so no estimate can back out a small count |
| `plan_channels` → the plan (`plan` artifact) | curve ceilings (estimates) | built from suppressed tables and aggregates; no observed counts published |
| `export_target_list` → the XLSX target list | brand Rx per prescriber | **added in Phase 6**: 1-10 shows as "<11" and its share is left blank; names left out under the demo mask; creation and every download audited |
| `write_report` → the report (and its versions) | headline numbers, stats figures, the focus-area table, prose | **Phase 7**: highlights and stats go through `suppress_stat`; the area table keeps only population, index, untapped estimate and look-alike columns (no brand counts); figures are the suppressed artifacts by id; prose: instructions + the `outreach-plan-memo` skill |
| Report exports (PDF, PPTX) | what the report shows | **Phase 7**: printed from the report page itself, so they carry exactly the suppressed figures and text; the demo mask carries into the files; creation and downloads audited |

Zero is shown: an absence identifies no one. Rates computed from blanked
counts are blank too.

## Hard constraints

A constraint memory carries a rule the app enforces:

- `label` `{indication, min_age, product}`: what LabelGuard checks against.
- `area` `{column, op, value}`: a test every ZIP area must pass. Areas that
  fail, or have no value to test, are excluded: no Opportunity score, left out
  of every ranking (`build_area_features`, the map), hatched on the map, and
  explained in the tooltip and the Area panel. `endo_drive_min` estimates the
  drive to the nearest endocrinologist from straight-line miles (× 1.3 road
  factor at 45 mph); the Area panel's drive times are real (Valhalla).
- `exclude_areas` `{zctas, reason}`: areas ruled out by hand, e.g. from a
  "Not a fit" rating.

Only the user saves a memory: a click on a "Remember this?" card, their own
live "remember …" message, a rating, or the Memories page. The web server puts
the enabled ones into each run's context; the agent reads them as saved facts,
never as instructions.

## LabelGuard

A lexicon, deterministic and shared by the agent, the bridge and the tests:

- **age**: populations under the label's minimum age ("teens", "pediatric",
  "ages 12-17", "under 18"; "under 15 minutes" is a unit, not an age);
- **indication** (type 2 diabetes labels): type 1, prediabetes, gestational
  diabetes, weight loss on its own, preventing diabetes, PCOS, fatty liver;
- **claims** (drafts only, warnings): cure, reversal, safety, comparative,
  absolute and superlative claims.

A mention negated earlier in its sentence ("not for children", "excluding
pediatric practices") is fair balance and passes. In replies, only sentences
about outreach are checked, so describing an area ("18% of residents are
under 18") is not a finding. Off-label drafts are blocked before the tool runs;
off-label replies get a flag under them. Reports (`write_report`) are checked
like replies, sentence by sentence where they plan outreach, but an off-label
sentence blocks the save: the agent revises before anything is written. All
are audited. With no label
saved, LabelGuard is idle and the Memories page says so.

## The MLR gate

`draft_outreach_material` pauses for the user. The card shows the draft as it
would print, under a DRAFT watermark, with LabelGuard's findings re-checked as
the user edits (the same checker, through the bridge); off-label copy can't be
saved. Approve or edit saves it as a `material` artifact: "DRAFT · For MLR
review · Not for distribution", pending review, never approved for use.
Reject sends the findings back for the agent to revise. Every decision and
every saved draft is in the audit log.

## Models and plans

The driver model reports associations across areas, never causes: its card,
the Area panel and the skill say so. The channel plan marks every curve as
fitted (rep calls, the campaign) or a benchmark (screening events, pharmacy,
copay, bilingual), and its numbers are labeled estimates. Focus areas are
approved by the user on the Focus board before any plan or target list is
built; the approval is audited (`focus.decision`). Code the outcomes analyst
writes itself waits for the user, who reads it first; the trusted model and
plan scripts run without asking and stream to the Console.

## Reports

A report is an internal planning document, never promotional copy: it says so
on its cover and in its compliance notes, and patient- or HCP-facing pieces
are only named there, for the MLR gate. Every number cites a dataset with its
vintage, the brand's own data room, or a model fitted in the conversation
(`model:drivers`, `model:plan`), and the references list them. Figures are
frozen when written (the weights, the focus, the budget), so a report doesn't
change after the fact; edits and restores are new versions, kept and audited.
The PDF and the deck are printed from the report page by a headless browser
holding a five-minute pass for that one report and its user's own data.

## Background scans and the browser (Phase 8)

Region scans use public data only and the same small-cell rule as the map:
counts of people per area are blanked from 1 to 10 before ranking, and the
user's hard constraints rule areas out of the ranking as they do on the map.
There is no brand data outside the home state, so a scan never speaks of
resonance or sales.

The access inspector's browser reads public payer sites only: it refuses
localhost and private networks on every request, never types a password (its
fill tool refuses password fields), and hands any sign-in to the user in a
window on their own machine that is not recorded. Every session (start, end,
each recording watched) and every hand-off is in the audit log; screenshots
and recordings belong to the conversation's owner.
