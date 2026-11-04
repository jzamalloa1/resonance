# Midnight Aurora — design system

Resonance's look, as code. Every value lives in
[`web/src/app/globals.css`](../web/src/app/globals.css) as a CSS variable
(`--rs-*`), mapped into Tailwind (`bg-panel`, `text-muted`, `bg-series-3`…)
and into CopilotKit's chat. The live reference is the in-app **style board**
at `/styleboard`.

## Principles

- **Dark-first, light fully designed.** The theme is `data-theme` on `<html>`,
  applied before first paint from the `rs-theme` cookie (dark | light |
  system). Dark is the default.
- **The map is the canvas.** Panels are frosted glass floating over it:
  translucent fill, backdrop blur, 1px border, a 1px inner top highlight.
- **Aurora is for emphasis only:** the primary action, the active nav bar, the
  logo, a heading's key word. Never for data.
- **Text never wears a series color.** Ink comes in three steps: `ink`,
  `muted`, `subtle`.
- **Motion is springy and short** (`motion`, stiffness 340–500). The aurora
  drifts slowly; everything stops under `prefers-reduced-motion`.

## Tokens

| Role | Dark | Light |
|---|---|---|
| Base | `#07080d` | `#f4f5fa` |
| Elevated | `#0c0e16` | `#ffffff` |
| Glass panel / strong | white 4.5% / `#0f111b` 86% | white 74% / 86% |
| Ink / muted / subtle | `#e8eaf2` / `#a3a9bd` / `#737a91` | `#0d1020` / `#4a5068` / `#6e748a` |
| Accent (violet) / accent 2 (cyan) | `#8b5cf6` / `#22d3ee` | `#6d3fe0` / `#0a8ca3` |
| Aurora gradient | violet → indigo → cyan | same, deeper |
| Good / warning / danger | `#34d399` / `#fbbf24` / `#f87171` | `#0c8a3e` / `#a86400` / `#c8323a` |

Type: Geist Sans everywhere, Geist Mono for code, ids and paths. Display
sizes use tight tracking; tabular figures only where columns align.

## Data colors

Validated with the data-viz palette checker (OKLab ΔE ×100,
Machado 2009 CVD simulation) against our chart surfaces (`#fcfcfe` light,
`#10121b` dark).

**Categorical, fixed order — never cycled or re-ordered:**

| Slot | Hue | Light | Dark | Used for |
|---|---|---|---|---|
| 1 | violet | `#6250d6` | `#9085e9` | epidemiologist |
| 2 | orange | `#eb6834` | `#d95926` | hcp-scout |
| 3 | aqua | `#1baf7a` | `#199e70` | access-analyst |
| 4 | yellow | `#eda100` | `#c98500` | outcomes-analyst |
| 5 | magenta | `#e87ba4` | `#d55181` | insights-miner |
| 6 | green | `#008300` | `#008300` | data-steward |
| 7 | blue | `#2a78d6` | `#3987e5` | writer |
| 8 | red | `#e34948` | `#e66767` | region-scanner |

- Adjacent pairs: worst CVD ΔE **9.1** light / **8.4** dark (target ≥ 8);
  normal vision ≥ 19 (floor 15). All gates pass in both modes.
- The first three also pass **all-pairs** — they're the only ones used side by
  side where marks aren't adjacent (maps, scatter). Past three: fold to
  "Other" or facet.
- Order chosen from the 118 violet-first orderings that pass both modes, for
  its opening colors. Light aqua, yellow and magenta sit below 3:1 on the
  light surface: they always ship with direct labels or a table view.
- Color follows the entity: each subagent keeps its slot everywhere (lanes,
  graph, chat). Unlisted agents are neutral gray, always labeled.

**Map ramps** (`web/src/lib/geo/ramps.ts`; generated in OKLCH, lightness
checked monotonic by `npm run verify:map`), seven classes each:

| Job | Ramp | Dark map | Light map |
|---|---|---|---|
| Magnitude (Opportunity percentile, prevalence, any rate) | cyan, one hue | dark → glow (`#123240` → `#7af4fb`): low recedes into the night | light → deep (`#d8f5f6` → `#004a67`) |
| Above/below a reference (resonance index around 100) | amber ↔ gray ↔ cyan, equal arms | gray `#424242` middle, arms brighten outward | light gray `#e8e8e6` middle, arms deepen outward |
| Prescribers by brand share (second sequential on screen) | violet, five steps | `#634d99` → `#d2ceff` | `#c1b4ec` → `#491e98` |

- Sequential layers are classed by **quantiles** (each class holds about a
  seventh of the areas); an index diverges by **ratio** (½, ¾, 0.9 | 1.1,
  4⁄3, 2 × the midpoint); other diverging layers by quantiles of the distance
  from the midpoint.
- Blank means no value: fewer than 300 adults, suppressed (under 11) or
  missing. A gray prescriber dot means its brand share is suppressed or
  unknown.
- Fills sit at 60 % (dark) / 66 % (light) opacity so roads and labels read
  through; hover raises one area to 90 %. Labels stay above our layers.

**Status colors** are reserved for state and always come with an icon and a
label (PHI blocked, small cell, on-label…).

## Components

shadcn-style, hand-written on Radix (`web/src/components/ui/`): Button
(primary = aurora, secondary = glass, outline, ghost, danger, link), Input,
Badge (tones), Panel, Tooltip, DropdownMenu, Tabs, Segmented (sliding thumb),
Switch, Dialog, Kbd, Skeleton, Toaster (sonner). The command palette is cmdk;
the run graph is React Flow.

## Patterns (Phase 2)

- **PHI shield verdicts** are status colors with an icon and a word, never
  color alone: Clean (good, shield-check), Redacted · n (warning,
  shield-alert), Blocked (danger, shield-x). Small cells are warning text with
  the column and share.
- **Approval cards** wear an accent border, a "waiting for you" badge and a
  primary button that counts edits ("Approve with 1 edit"). Editable roles
  keep their entity color (geography, time, entity, metric) from the series
  palette; "ignore" is struck through.
- **Console**: a darker terminal panel; stdout in muted ink, stderr in
  warning; exit codes as a green check or a red "exit n" chip. **Workspace**:
  files grouped by folder in a fixed order (uploads, brand, public, out,
  scripts), each with its maker's agent color dot, and a cyan "new" badge for
  90 seconds after it lands.
- **Live progress** is a 2 px aurora bar under the tool card, with the step's
  detail ("page 4/7 · 18k claims") in place of the arguments.

## Patterns (Phase 3)

- **The map panel** is one glass column (Layers | Area) rather than several
  floating cards: the map keeps the middle of the screen, and the camera pads
  by the panel, the chat and Mission Control so the fitted area is the
  visible one.
- **Weights** are centered sliders (zero in the middle, a tick there): cyan
  numbers drive, amber numbers hold back, gray is off. The source badge says
  whose weights they are (default, the agent's with its rationale, yours).
- **Inspector rows** put the area's value next to the state median in subtle
  text; the two headline numbers (opportunity percentile, resonance index)
  get tiles.
- **Legends** show swatches with the break values between them (ranges don't
  fit seven across); the title carries the unit.

## Gotchas

See [STACK-NOTES.md](STACK-NOTES.md#styling): `backdrop-filter` must go
through a variable, CopilotKit's input pill needs an override, SVG gradient
ids must be per instance.
