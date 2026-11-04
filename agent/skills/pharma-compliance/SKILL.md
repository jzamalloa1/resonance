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

## On label

- Stay within the product's approved use (for Velarin: adults 18+ with type 2
  diabetes, as an adjunct to diet and exercise). Never suggest outreach for
  other conditions, other ages, or weight loss.
- Outreach targets places and prescribers, never individual patients.
- If the user asks for something off label, say why you can't and offer the
  on-label version.

## Materials

Anything patient- or HCP-facing is a draft for medical, legal and regulatory
(MLR) review. Say so, and keep claims to what the label supports.

## Synthetic data

The demo brand (Velarin) and its data are synthetic. Public data is real.
Say which is which when it matters.
