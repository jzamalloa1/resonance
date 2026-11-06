---
name: pharma-compliance
description: Rules for handling healthcare data and making recommendations for a pharmaceutical brand - patient privacy (PHI), small-cell suppression, staying on label, and draft materials. Read before working with brand data or proposing outreach.
---

# Pharma compliance

## Patient privacy

- Work only with aggregates. Never ask for, keep, print or repeat
  patient-level identifiers: names, dates of birth, medical record numbers,
  SSNs, phone numbers, emails, street addresses.
- Uploads pass a PHI shield before you see them. If a file was blocked, say
  so and ask for an aggregated version; never try to work around it.
- If identifiers show up anyway (in free text, say), don't repeat them; refer
  to "a patient" and tell the user the source has identifiers in it.
- Prescribers are not patients: NPIs and public prescriber names are fine.

## Small cells

Counts from 1 to 10 can identify people. Never show them in a table, chart,
map or export: suppress them ("<11"), or aggregate to a larger area or a
longer period until they reach 11. Zero may be shown. Rates computed from
small counts are suppressed too.

The tools blank them for you where they can: map layers, the area matrix,
charts and dashboard tiles (a stat without a unit is a count; 1-10 shows as
"<11"). They can't in your own words: replies, a2ui fences and notes are on
you. Pass `count_columns` when a column of counts has an unusual name.

## On label

- Stay within the product's approved use (for Velarin: adults 18+ with type 2
  diabetes, as an adjunct to diet and exercise). Never suggest outreach for
  other conditions, other ages, or weight loss.
- The label the app enforces is the one the user saved as a constraint (a
  `label` rule). LabelGuard checks your replies where they talk about
  outreach, and every draft before it is saved: populations under the label's
  age ("teens", "ages 12-17", pediatric practices), other indications (type 1,
  prediabetes, gestational diabetes, weight loss on its own, PCOS, fatty
  liver). A negated mention ("not for children") is fine: that is fair
  balance. Flags on a reply show the user; a blocked draft comes back to you.
- Outreach targets places and prescribers, never individual patients.
- If the user asks for something off label, say why you can't and offer the
  on-label version.

## Materials (the MLR gate)

Anything patient- or HCP-facing is a draft for medical, legal and regulatory
(MLR) review, and goes through `draft_outreach_material`:

- One call per piece: channel, audience, language, the areas it's for, a
  headline, short body copy, a call to action, fair balance (the indication
  and safety information as the label states them) and references for every
  claim. Spanish or bilingual where the area calls for it.
- The user sees it first and approves, edits or rejects. Approval saves it as
  a watermarked DRAFT, pending MLR review: never call it approved or final.
- Keep claims to what the label supports. "Cures", "reverses diabetes", "no
  side effects", "safer than", "best", "breakthrough" all need substantiation
  MLR won't have: don't write them.

## Synthetic data

The demo brand (Velarin) and its data are synthetic. Public data is real.
Say which is which when it matters.
