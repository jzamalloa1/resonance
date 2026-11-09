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

## Patterns (Phase 4)

- **Charts** (ECharts 6, `web/src/lib/charts/option.ts`) follow the dataviz
  method: bars at most 24 px with a 4 px rounded data end, 2 px lines with an
  8 px end dot ringed in the surface color, area washes at 10 %, hairline
  solid grids, one value axis, a legend only for two or more series (line keys
  in tooltips, values first), series in the validated categorical order. A
  quadrant colors only its focus corner (slot 1) and mutes the rest; a long
  tail is capped near the 98th percentile and drawn as edge triangles. Once
  anything is selected, the selection takes over: selected points in slot 1,
  the rest (focus corner included) muted, the corner shading off and the
  legend reading "Selected". A brush looks the same while it's dragged. Every
  chart has a table view; the gallery is on `/styleboard` (account menu or ⌘K).
- **Cross-filtering**: a brush or a pick in any chart over ZIP areas sets one
  selection on the map stage. The map fades everything else (fill opacity 0.1)
  and outlines the selection; a chip or the quadrant's footer says how many
  and offers Zoom and Clear.
- **Dashboards** are glass tiles on a 12-column grid (56 px rows): a title row
  that is also the drag handle, a menu (ask, rename, remove), and a body. Stat
  tiles follow the stat-tile contract (proportional figures, a signed delta
  with an arrow and words, colored by whether the direction is good, a
  sparkline in the de-emphasis ink with the latest point lit). Tiles the agent
  is still writing are ghosts with a shimmer. Phones stack one column, small
  tiles two to a row. A stat tile is three rows at any width (number and
  sparkline; label; change and source), truncating rather than clipping.
  History opens an old version read-only under a banner (restore it, or go
  back); only Restore saves, as a new version.
- **Generated UI** (a2ui fences) wears our tokens through the `--a2ui-*`
  variables (`lib/genui/catalog.tsx`), so the standard components match the
  app in both themes; our own components (area and prescriber cards, the area
  table) use the same quiet card as the chat's tool results.

## Patterns (Phase 5)

- **Ratings** are a pair of quiet thumbs (subtle ink, a soft good or danger
  fill once chosen) wherever the agent made something: under each settled
  reply, on the area and each prescriber in the Area panel, on the agent's
  dashboard tiles, on drafts. A thumb saves at once; the popover offers reason
  chips, a comment, and says where the rating went ("On this run's LangSmith
  trace"). An excluding reason on an area turns into "Leave ZIP … out of future
  plans?".
- **Remember this?** is an accent card: the memory in quotes, the enforced
  rule in a bordered line with a scale icon and what it will do, then Save /
  Not now, or Saved · Undo · Manage. Facts and hard constraints differ by badge
  only.
- **Hard constraints on the map** use the texture fill, not a color: thin 45°
  hatching over ruled-out areas, on top of any layer, so it never reads as a
  value. The Layers panel counts them with the same hatch as the key; the
  tooltip and the Area panel say which rule ruled the area out.
- **LabelGuard** speaks in warning (a flag under a reply, with the phrases
  marked in their sentences) and danger (off-label copy in a draft, which
  can't be saved). Claims MLR will ask about are warnings.
- **Drafts** always carry the watermark: a faint diagonal DRAFT behind the
  copy and an amber "DRAFT · For MLR review · Not for distribution" band, in
  the MLR card, the chat card and the full page (which prints).
- **Memories, Feedback, Audit**: glass panels on the page frame. Feedback keeps
  one measure per chart (ratings per week, stacked good / not good; the share
  rated good on a fixed 0-100% axis) and splits as single bars with a 2 px gap.
  The Audit log filters with pills and exports what the filter shows.

## Patterns (Phase 6)

- **The Focus board** is the map panel's third tab. A proposal waits there as
  a list of area cards (a checkbox, the place, the agent's one-line why, and
  four numbers from the data: untapped NBRx, expected vs actual resonance,
  look-alike and opportunity percentiles), each with its prescribers indented
  under it. Unchecking dims the card and its outline leaves the map. A sticky
  footer approves what's left ("Approve 4 areas · 8 prescribers") or asks what
  should change before rejecting. A dot on the tab and on the folded panel
  button says something is waiting; the chat card mirrors it.
- **Focus areas on the map** are outlines, never fills, so they sit on top of
  any layer: dashed violet while proposed, solid cyan once approved.
- **Drivers** read like the weight sliders: up in cyan with an up-right arrow,
  down in warning with a down-right arrow, a sign on every number, bar length
  for the share of the explanation, and "+21%/SD" for size. Per area, the
  pushes are a diverging bar around a center line. Decoys that came out near
  zero are named in one muted line, not drawn.
- **The channel plan**: a hero number (new patients a year, estimated), the
  budget slider (it re-splits as it moves; "Agent's $750k" brings the
  agent's budget back), one stacked bar per area in the channels' fixed color
  slots with a 2 px gap and a legend, a by-channel table with fitted /
  benchmark badges, the response curves (one line per channel, diminishing
  returns), "Watch for" notes with an icon per kind (saturation, overlap,
  abandonment) and a "How the curves were made" disclosure.
- **The Area panel's "Why here"**: four small tiles (expected, actual,
  untapped, look-alike), the area's driver pushes, and a radar of the strongest
  drivers against the hotspots' average, in state percentiles.
- **Code to approve** (the outcomes analyst's own scripts) shows the command
  and each script it runs, read from the sandbox, with line numbers.
- **Downloads** are a card with a file-type tile and the file's facts (rows,
  what was suppressed or masked) beside a primary XLSX button.

## Patterns (Phase 7)

- **The report** is a document column (860 px) for every place it's read: on
  Explore's stage (a third view beside Map and Dashboard), on its own page,
  and on paper. A cover card with the aurora hairline, a cyan kicker
  ("Outreach focus plan · TX · version 3"), the title, the subtitle and up to
  four highlight stats; the executive summary in a violet-ruled callout;
  numbered sections ("01" in mono violet beside the heading); figures in
  framed cards with "Figure 3 · Opportunity, percentile" above and the caption
  and its source numbers below; numbered references; compliance notes last.
- **Citations** are superscript violet numbers linking to the reference; a
  citation the tool couldn't resolve yet (still streaming) is a muted dot.
  References name publisher, title (italic), vintage, the note and the URL,
  with "model" and "your data" badges.
- **Writing live**: the stage keeps the caret in view (it jumps, a few times
  a second; smooth scrolling per update judders) unless the reader scrolls
  away from it; the section being written has a faint violet ring and a
  blinking caret at the end of its text; figures not yet resolved are a soft
  placeholder ("Drawn when the section is saved"). The chat card says which
  part is streaming ("Writing “Channel plan and budget”…").
- **Editing and rating**: each section has a pencil (heading and markdown in
  place, saved as a new version, then badged "Edited by you") and thumbs that
  go to the run that wrote it. The page leads with "Back to the
  conversation" (a button; "All reports" beside it is the quieter way up)
  and adds a sticky contents list that
  follows the reading position, versions, Print, PDF and PowerPoint, and the
  conversation's target list as an attachment.
- **Paper** is light only: a full cover page, the summary on page two,
  figures never split across pages, headings kept with their text, a footer
  with the title, the disclaimer and "page / pages". The deck: a dark cover
  in the app's colors with an aurora strip, light content slides with a thin
  aurora rule, text left and the figure right, a references slide.
- **The gallery** (`/reports`): a card per report with the kicker, title,
  subtitle, three headline numbers, two lines of the summary, figure counts
  and PDF/PPTX badges.

## Patterns (Phase 8)

- **Background jobs** live in the command bar, before the run meter: a pill
  with a radar icon that spins in cyan while jobs work ("3 running", then
  "3 done"); hidden until a conversation has one. Its popover lists jobs
  newest first: the title ("Florida scan"), elapsed time, a status badge
  (Queued, Running with a spinner, Needs you, Done, Failed, Cancelled, Lost),
  the task in one muted line, a 4 px cyan progress bar with the current step
  ("CDC PLACES · 948 ZIP areas"; "Writing its report…" once its calls are
  done), the calls with check marks, then three lines of the report with
  "The full report" and "Put Florida on the map". In the chat, starting a job
  is one quiet row and its notification a centered chip ("Florida scan
  finished"); both open the job in the tray. While the lead answers a job by
  itself, a glass pill above the input says so.
- **The inspector's browser** sits under its delegation card: while it works,
  a small frame with the site's host and "step 3" over the latest screenshot
  (cross-fading between steps); when it's done, "Browser session · 8 steps"
  with a horizontal filmstrip of 104 px thumbnails ("2. fill") and "Watch the
  recording", which opens the WebM in a large dialog. A hand-off is an amber
  card, "Your turn in the browser", with what to do, where the window opened,
  that it isn't recorded, and "I'm done, continue" / "Skip this step".
- **How this was made** says so in words, with its own waypoints icon (the
  rail's workflow icon is How it works): a violet link under each map layer's
  description, a bordered chip in a chart's header, and the bare icon only in
  a dashboard tile's crowded footer. Its popover is a vertical chain with connecting rules: the
  question (violet), the delegation, the command or trusted script (mono),
  the file (mono, with its size), the call that drew it; each with who did it.
- **Replay**: a history button in Mission Control's header (pressed while
  replaying); a bar under the tabs with the turn picker, back / play / forward,
  a scrubber and "2/21 Access Inspector: Open page". The run state reads
  "replay" instead of "idle".
- **Skills** is a two-column page: the skill list (mono names, read counts,
  two lines of description) and the selected skill's text with its tables.
  **How it works** has a tab per architecture doc; both pages carry a
  "How it works | Skills" switcher in the header, so each is a tab from the
  other; diagrams sit in framed
  panels in the app's colors (violet borders, muted lines) and open full size.
  Both are in the rail's footer.

## Patterns (Phase 9)

- **Forms check themselves.** Sign-in and sign-up are `noValidate`: each
  field has its own line under it (the hint, or the error in danger red with
  a red border and `aria-invalid`), the first field with a problem takes the
  focus, and a field's error clears as you type. The browser's bubbles never
  show.
- **Every responsive grid names its phone column** (`grid-cols-1`, which is
  `minmax(0, 1fr)`). Left implicit, the column grows to its longest
  unbreakable line (a truncated title) and pushes cards off the screen.
- **Charts under 480 px wide** show every category label only up to six
  categories; past that ECharts drops the ones that would collide.
- **A report figure that fails says so in place** ("This figure couldn't be
  drawn"); the rest of the report stays.

## Gotchas

See [STACK-NOTES.md](STACK-NOTES.md#styling): `backdrop-filter` must go
through a variable, CopilotKit's input pill needs an override, SVG gradient
ids must be per instance.
