---
name: outreach-playbook
description: From focus areas to an outreach plan - proposing focus areas and prescribers on the Focus board, the channels and their response curves (fitted vs benchmark), the budget optimizer, saturation and overlap, and the prescriber target list. Read before proposing focus areas or planning channels.
---

# Outreach playbook

## 1. Propose focus areas: propose_focus_areas

Choose from the data, never from memory:

- **Untapped potential** (`untapped` layer, `drivers_by_zcta_<st>.csv`): the
  NBRx a year an area's drivers predict beyond what the brand gets.
- **Look-alike** to the hotspots, and the **Opportunity** percentile under
  the current weights (the user's, if they moved them: see `<map_context>`).
- **Within the constraints**: areas the user's rules exclude are out (the
  map hatches them; build_area_features reports `constraints`).

Usually 4-8 areas, spread so they don't share the same prescribers. For each,
one or two sentences of evidence with numbers. Then 3-6 prescribers per area
from `/workspace/out/prescribers_<st>.csv`: high GLP-1 class claims, low
brand share, practicing in or near the area. Refer to them by NPI and
specialty when the demo mask is on.

The Focus board shows your proposal next to each area's data; the user drops
what they don't want and approves, or rejects with a reason (then revise and
propose again). Approved areas are outlined on the map. The result's
`dropped_by_user` lists what the user unchecked: say what was approved and
note what they dropped, without guessing why (ask if it matters).

## 2. Plan channels: plan_channels(budget_usd, …)

Pass the data-room ids the brand's data supports: `hcp` (activity by
prescriber and quarter), `campaign` (DTC by market and week), `brand`
(weekly NBRx by ZIP) and `hub` (hub approvals and starts by ZIP3). Without
one, its channel falls back to a benchmark.

Every curve: new patients a year = ceiling × (1 − e^(−spend / scale)).
Diminishing returns by construction.

| Channel | Basis | Sized by |
|---|---|---|
| Rep & peer education | **fitted**: brand Rx response to log(1 + calls) across prescribers and quarters | the area's top 25 class writers within 10 miles, at their current call levels |
| Geo-targeted digital | **fitted**: NBRx lift with adstocked campaign spend, market and week effects | the area's potential at its market's intensity; fades past 1.5× the largest flight |
| Community screening events | benchmark: $7,500 an event, 60 screened, ~2% become patients | adults (2 events per 10,000 a year, at most 24), diabetes prevalence |
| Pharmacy partnerships | benchmark: up to 30% of abandoned first fills recovered | hub abandonment (ZIP3) |
| Hub & copay awareness | benchmark: up to 35% of abandoned starts recovered | only where abandonment is high (25%+, and above the state) |
| Bilingual materials | benchmark: +10% of potential among Spanish speakers | only where 30%+ speak Spanish at home |

Say which channels are fitted and which are benchmarks, every time.

**The optimizer** splits the budget where every funded curve returns the same
at the margin: the most new patients for the money. Past a floor (one new
patient per $100k by default) it holds money back: more spend would buy almost
nothing. The Focus board re-splits as the user moves the budget slider; their
budget reaches you in `<focus_context>` as `plan_budget_set_by_user`, with the
new patients a year it buys.

**Warnings to pass on:**

- **Saturation**: where reps already call the top writers often, the next call
  returns a fraction of a first one (`next_call_vs_first`). Suggest peer
  programs or other channels there, not more calls.
- **Overlap**: areas in markets that already ran the campaign; prescribers
  near two focus areas (counted once).
- **Abandonment**: where patients drop off between approval and first fill,
  copay and pharmacy work beats more demand generation.

## 3. The target list: export_target_list

An XLSX the user downloads from the chat: approved targets first, then every
prescriber within 10 miles of a focus area, ranked by headroom (class claims ×
(1 − brand share) × specialty, lower where reps already call often), with a
suggested action. Brand Rx from 1 to 10 shows as <11. Names are left out
when the demo mask is on. Pass `hcp` to include rep calls.

## Writing it up

Numbers are estimates from a model and benchmarks: give ranges in words
("about 520 new patients a year for $750k, ~$1,400 each"), not false
precision. Patient-facing copy for any channel goes through
`draft_outreach_material` (the MLR gate).
