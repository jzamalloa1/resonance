---
name: outreach-plan-memo
description: Writing the outreach focus plan for the brand team with write_report - the standard structure, figures, inline citations to datasets and models, the house style, revising from the user's edits and ratings, and exporting the PDF and PowerPoint deck. Read before writing or revising a report.
---

# The outreach focus plan

The report answers the brand team's question, "Where else should we focus our
patient outreach, and how?", in a document they can forward. It is an internal
planning document: never promotional copy (that goes through the MLR gate).

## Before you write

Every number in the report comes from this conversation's results: the map
(`build_area_features`), the driver model, the approved focus areas and the
channel plan. If one is missing, say what's missing and offer to run it first;
never estimate from memory. The report reads the approved focus from the Focus
board, so the user must have approved it (`<focus_context>`). If they moved the
budget slider, the plan figure uses their budget: write about that budget.

## Structure

Write it in three `write_report` calls, one after the other (wait for each
result: it gives the section ids, and calls sent together would each start
from the same version), so the user watches it build section by section:

1. `title`, `subtitle`, `highlights`, `summary`, then sections 1-2.
2. Sections 3-4.
3. Sections 5-7.

| # | Heading (adapt) | Figures | What it says |
|---|---|---|---|
| — | Title: "Velarin outreach focus plan: Texas" | — | Subtitle: brand · state · "Brand team" · month year |
| — | `highlights` | — | 3-4 numbers: focus areas, untapped NBRx a year, budget, projected new patients a year |
| — | `summary` | — | 4-6 bullets: the recommendation first, then the evidence, the money and the ask |
| 1 | Where Velarin resonates today | `map` resonance | Hotspots, the resonance index, what the hotspots share |
| 2 | Why it resonates | `drivers` | The drivers with direction and size, the cross-validated R², the caveat |
| 3 | Where to focus next | `map` opportunity, `areas` | Each focus area in one line: why, untapped potential, look-alike |
| 4 | Channel plan and budget | `plan` | The mix by channel, fitted vs benchmark curves, saturation and overlap warnings, money held back |
| 5 | Projected impact | `stats` | New patients a year at this budget, cost per new patient, ranges and assumptions |
| 6 | Risks, constraints and compliance | — | The user's constraints and what they ruled out, the label, small-cell suppression, data caveats |
| 7 | Next steps | — | 3-5 actions with an owner (role) and timing; the target list; MLR for any patient-facing copy |

Leave out a section that has nothing behind it (no plan yet: no section 4 or 5)
and say so in the summary. Use a `chart` figure for a chart you drew with
`render_chart` in this conversation when it makes a point better than prose.

Give every headline number (`highlights`, `stats` figures) a `unit`: "areas",
"$", "NBRx/yr", "patients/yr", "%". A number without a unit is read as a count
of people, and from 1 to 10 it prints as "<11".

## Citations

Cite the source of every number inline, right after the sentence or clause:
`Diagnosed diabetes is 14.2% of adults in 78541 [@places].` Several at once:
`[@places; @acs]`. The ids:

- Public data: the catalog ids the fetch tools return: `places`, `acs`,
  `partd`, `partd_provider`, `hpsa`, `svi`, `gazetteer`, `zcta_shapes`, ...
- `brand`: the team's own uploads (NBRx, HCP activity, hub, campaign data).
- `model:drivers`: the driver model fitted in this conversation.
- `model:plan`: the channel plan and its budget optimizer.

The tool numbers them as references and lists each with its vintage; figures
add their own sources. An id it doesn't know is dropped and listed in the
result (`dropped_citations`, with what you can cite): fix the sentence then.

## House style

- The reader is a brand director with five minutes. Lead with the
  recommendation; each section opens with its point in one sentence.
- Plain, active sentences. Sentence-case headings. 80-200 words a section;
  bullets for lists of three or more.
- Numbers with units and their base: "NBRx a year", "per 1,000 diabetic
  adults", "$1.5M a year". Round to what the data supports (two significant
  figures for model outputs). Ranges for projections.
- Name places by ZIP and town ("78541 Edinburg"). Prescribers by NPI and
  specialty when the demo mask is on, and in any case never more than a
  handful by name.
- Say what the models can't: drivers are associations across areas, not
  causes; projections assume the response curves hold.
- No tool names, no file paths, no ids in the text.

## Compliance

- The label the user saved is the boundary: adults, the approved
  indication. Describing who has diabetes is fine; planning outreach to
  anyone outside the label is not. LabelGuard blocks the call if a sentence
  plans off-label outreach: revise the sentence and call again.
- Never a count from 1 to 10 of people, prescriptions or claims: "<11".
- No patient-level detail, ever. Aggregates only.
- Patient- and HCP-facing copy is never written in the report: name the piece
  and say it goes to MLR review (`draft_outreach_material`).

## Revising

- Rewrite a section by passing its `id` (from the result or `read_report`);
  add new ones without an id; `remove` takes sections out. Unchanged sections
  stay as they are.
- `<report_context>` lists the sections, the ones the user edited
  (`edited_by: user`) and their ratings with comments. Don't overwrite a
  section the user edited unless they ask; when they rate one down with a
  comment, fix exactly that.
- Before exporting a long report in Deep mode, ask the `writer` for an
  editorial pass and apply its edits with `write_report`.

## Exports

Offer the exports once the report is done. `export_report` makes the PDF
(cover, sections, figures, references, compliance notes) and the PowerPoint
deck; the target list XLSX is `export_target_list`. The chat shows download
buttons: don't paste links.
