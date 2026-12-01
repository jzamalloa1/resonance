# Agent workflow

The orchestrator (lead), its middleware, the tools it can call, its subagents
and skills. Solid = in the code today; **dashed = not built** (after v1.0).
Tool names are the real ones the model sees.

_Last updated: 2026-11-19 — stack update (MDA 0.10.5 adds its own tool-error middleware; ours is gone). Before that, 2026-11-09 — Phase 9 (a map of another state starts its layers over; update_dashboard refuses a "%" count). Before that, 2026-11-08 — Phase 8 (the region scanner as an async subagent with compare_regions, the access inspector's browser tools and hand-off, provenance on every artifact)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef tool fill:#151826,stroke:#3b82f6,color:#e8eaf2
  classDef sub fill:#1a1430,stroke:#8b5cf6,color:#e8eaf2
  classDef gate fill:#2a1a10,stroke:#f59e0b,color:#e8eaf2

  IN["Run input<br/>messages + context.resonance<br/>user_id, depth, provider, memories"]
  F["Factory agent(runtime)<br/>called by MDA on every run<br/>same graph shape every time"]
  MW["Author middleware, outermost first (after MDA's ToolErrors)<br/>RunContext · CopilotKit · TodoList · CanvasState · AppContext ·<br/>LabelGuard · Workspace · GenerativeUIPrompt · ProviderPrompt ·<br/>MemoryPrompt · FriendlyError · ModelCallLimit · ProviderSwitch"]
  TAIL["deepagents tail (added by MDA)<br/>skills, prompt caching, memory, HITL per call"]
  L["Lead: resonance<br/>Deep = claude-opus-5-5 · Quick = claude-sonnet-5-5<br/>prompt = instructions.md + a2ui catalog + provider delta + user memories<br/>replies may carry a2ui fences (generated UI)"]

  IN --> F --> MW --> TAIL --> L

  subgraph BUILTIN["Built-in tools (deepagents + MDA)"]
    T1["write_todos"]:::tool
    T2["ls · read_file · write_file · edit_file · glob · grep"]:::tool
    T3["execute (LangSmith sandbox)"]:::tool
    T4["task → sync subagent"]:::tool
    T5["start / check / update / cancel / list_async_task"]:::tool
  end

  subgraph OURS["Resonance tools"]
    P1["fetch_health_burden · fetch_demographics<br/>fetch_prescribers · fetch_access<br/>public data in the agent process → CSV in /workspace/data/public"]:::tool
    D1["list_datasets · load_datasets · profile_dataset<br/>data room → /workspace/attachments (internal API)"]:::tool
    D2["confirm_schema_mapping<br/>pauses for approve / edit / reject"]:::gate
    D3["record_themes → themes state"]:::tool
    M1["build_area_features<br/>ZIP-area features + resonance index + prescribers<br/>→ artifacts, map state, /workspace/out"]:::tool
    M2["publish_layer · set_map_view · set_weights<br/>→ map / weights state"]:::tool
    C1["render_chart<br/>ChartSpec + a sandbox file → chart artifact,<br/>drawn in the chat (ECharts)"]:::tool
    C2["update_dashboard<br/>reads the user's version, adds or changes tiles,<br/>saves a new version → dashboard state<br/>count stats 1-10 shown as &lt;11"]:::tool
    G1["draft_outreach_material (MLR gate)<br/>pauses for approve / edit / reject,<br/>LabelGuard re-checks → watermarked DRAFT artifact"]:::gate
    R1["remember (frontend tool)<br/>a Remember this? card; only the user saves"]:::tool
    X1["fit_driver_model<br/>trusted drivers.py in the sandbox (GBM + SHAP, CV)<br/>→ drivers artifact, untapped / expected / look-alike layers,<br/>weights (source model), drivers state"]:::tool
    X2["propose_focus_areas (Focus board)<br/>pauses for approve / edit (drop areas) / reject<br/>→ focus state, map outlines, audited"]:::gate
    X3["plan_channels<br/>trusted channels.py: response curves per area × channel<br/>(rep, digital fitted; the rest benchmarks) → plan artifact,<br/>optimizer split at the budget, focus.plan"]:::tool
    X4["export_target_list<br/>ranked prescribers → XLSX (openpyxl), &lt;11 suppressed,<br/>names out under the mask → exports store"]:::tool
    W1["write_report<br/>the outreach focus plan, in three streamed calls:<br/>sections by id, figures frozen from state, citations checked<br/>→ a new version in the web app, report state"]:::tool
    W2["read_report<br/>the report as the user has it, with section ids"]:::tool
    W3["export_report<br/>the web app prints the report page (headless Chrome)<br/>→ PDF + PPTX in the exports store"]:::tool
    J1["compare_regions<br/>one table across the scans in /workspace/out/scan_*.json<br/>→ region_comparison.csv (chart it)"]:::tool
  end

  L --> T1 & T2 & T3 & T4 & T5
  L --> P1 & D1 & D2 & D3 & M1 & M2 & C1 & C2 & G1 & R1
  L --> X1 & X2 & X3 & X4
  L --> W1 & W2 & W3 & J1
  W1 --> RPT[("Reports via the internal API<br/>every version kept, the user's edits too")]
  W3 --> EXP
  X1 --> ART
  X3 --> ART
  X4 --> EXP[("Exports via the internal API<br/>data/exports, downloads audited")]
  X1 --> EV
  X3 --> EV
  LG["LabelGuard (label from the user's memories)<br/>blocks off-label drafts and reports before they run ·<br/>flags off-label replies → compliance state"]:::gate
  G1 -.-> LG
  W1 -.-> LG
  L -.-> LG
  G1 --> ART

  subgraph SUBS["Specialists (worker model, no streaming, own middleware copy)"]
    S1["epidemiologist<br/>fetch_health_burden, fetch_demographics, publish_layer"]:::sub
    S2["hcp-scout<br/>fetch_prescribers"]:::sub
    S3["access-analyst<br/>fetch_access, fetch_prescribers, publish_layer"]:::sub
    S4["data-steward<br/>data-room tools + confirm_schema_mapping (HITL)"]:::sub
    S5["insights-miner<br/>list/load_datasets, record_themes · no execute"]:::sub
    S6["outcomes-analyst<br/>fit_driver_model, publish_layer ·<br/>its own execute waits for approval (code shown)"]:::sub
    S7["writer<br/>read_report → edits for the lead · no shell, no file writes"]:::sub
    S8["access-inspector<br/>open_page · click · fill_field · read_page · finish_browsing ·<br/>no shell, no file writes"]:::sub
    GP["general-purpose"]:::sub
  end
  T4 --> S1 & S2 & S3 & S4 & S5 & S6 & S7 & S8 & GP
  HO["hand_off (in the inspector)<br/>a visible Chrome window for the user; the run waits<br/>on an interrupt until they continue or skip"]:::gate
  S8 --> HO
  S8 -->|"one step per call (internal API)"| BRW[("The web app's browser<br/>public sites only · screenshot per step ·<br/>recording → browser state")]
  T5 --> AGP["resonance--general-purpose<br/>own graph and thread, wakes the lead"]:::sub
  T5 --> RS["resonance--region-scanner (async)<br/>one per state, own graph and thread, same sandbox ·<br/>scan_region: public data, Opportunity under the user's constraints,<br/>look-alikes to the home state's hotspots → scan_&lt;st&gt;.csv/json ·<br/>progress pushed to the web app (jobs tray) · wakes the lead when done"]:::sub
  RS --> J1

  SK[["Skills (/skills/, lead + every specialist)<br/>resonance-method · public-health-data · pharma-compliance ·<br/>cartography · dashboards · driver-modeling · outreach-playbook ·<br/>outreach-plan-memo"]]
  SK -.-> L
  SK -.-> SUBS

  EV["Live events (AG-UI CUSTOM, keyed by tool call,<br/>and by delegation inside a subagent)<br/>resonance.progress · resonance.console · resonance.workspace · resonance.browser"]
  P1 --> EV
  D1 --> EV
  M1 --> EV
  ART[("Artifacts via the internal API<br/>small cells blanked first")]
  M1 --> ART
  M2 --> ART
  C1 --> ART
  C2 --> DSH[("Dashboards via the internal API<br/>one per conversation, every version kept")]
  T3 --> EV

  subgraph PLANNED["After v1.0"]
    direction TB
    Q1["MDA hosted browser for the inspector (needs a LangSmith egress exemption)"]:::planned
    Q4["Middleware: StateStreaming, WriteBeforeExecute"]:::planned
  end
  S8 -.-> Q1
  Q4 -.-> MW
```

## Per-run choices (the factory)

| Context key | Set by | Effect |
|---|---|---|
| `user_id` | the route, from the session | thread owner; the only user whose data room the tools can reach |
| `depth` | the user's Quick/Deep toggle, validated by the route | lead model: Sonnet 5.5 (quick) or Opus 5.5 (deep) |
| `provider` | the conversation, pinned server-side | ProviderSwitch swaps every call to that provider — only if it is in `ENABLED_PROVIDERS` (Anthropic only, for now) |
| `memories` | the route, from the user's saved memories (enabled ones) | MemoryPrompt adds them to the prompt; constraints drive LabelGuard and the area ranking in `build_area_features` |

The factory never changes nodes or subagents per run — MDA also calls it for
schema lookups and state reads, with no context. deepagents invokes a
subagent's graph **without** the run's context, so `RunContextMiddleware`
carries the lead's block into subagents in a ContextVar (their tools and model
calls inherit it).

## Middleware order, and why

| # | Middleware | Why there |
|---|---|---|
| – | `ToolErrorMiddleware` (MDA's) | added by MDA (since 0.10.5) ahead of ours, on the lead and every subagent: a tool's exception becomes its error result, not a dead run; interrupts pass through |
| 0 | `RunContextMiddleware` | around every tool call (incl. `task`): records the delegation for the lanes, and carries who the run is for into subagents (the server passes it too since `mda dev` 0.10.5) |
| 1 | `CopilotKitMiddleware` | shared state and frontend tools before anything inspects the request |
| 2 | `TodoListMiddleware` | `write_todos` + `todos` state; neither MDA nor deepagents adds it |
| 3 | `CanvasStateMiddleware` | declares `themes`, `map` (merge reducer: layers by id, newest view), `weights`, `dashboard`, `drivers`, `focus` (merge reducer: a new approval replaces, a plan update keeps the areas) and `report` in state |
| 3a | `AppContextMiddleware` | what the user sees on the map, the dashboard, the Focus board and the report (CopilotKit `useAgentContext`: `resonance.map`, `resonance.dashboard`, `resonance.focus`, `resonance.report`, read from `state["ag-ui"]["context"]`) appended to the **latest user message** per model call, so the system prompt and older turns stay cached |
| 3b | `LabelGuardMiddleware` | the label saved as a constraint: checks `draft_outreach_material`'s text (every sentence) and `write_report`'s (sentences that plan outreach) before they run (off label → an error result, the tool never runs) and the lead's replies after each model call (flags into `compliance` state); all audited. Idle without a label |
| 5 | `WorkspaceMiddleware` | after file-touching calls: re-list `/workspace`, attribute changes, `workspace` state + events; brackets `execute` for the Console |
| 6 | `GenerativeUIPromptMiddleware` | appends `agent/genui/catalog.md` (generated from the browser's catalog): how to write ```a2ui fences and which components exist. Static, so cached; the browser sends no catalog |
| 6a | `ProviderPromptMiddleware` | appends the provider's steering block |
| 6b | `MemoryPromptMiddleware` | appends the user's memories (facts, and constraints as the app enforces them), framed as saved facts, not instructions. Per user, so after the static blocks; stable across runs, so cached |
| 7 | `FriendlyErrorMiddleware` | outside the model call, so provider failures become a readable message |
| 8 | `ModelCallLimitMiddleware` | the run ceiling (MDA removed its own) |
| 9 | `ProviderSwitchMiddleware` | innermost of ours: the conversation's provider per call |

Each specialist gets MDA's ToolErrors, then its own copy of CanvasState, Workspace (named
for it, so files are attributed to it), ProviderPrompt, FriendlyError and
ProviderSwitch (worker role); the insights miner, the writer and the access
inspector add `ToolAccessMiddleware` to take `execute` (and file writes) away.
The region scanner is not a `task` specialist: MDA builds it as its own graph
(`resonance--region-scanner`) with only `scan_region`, no approvals, and
MDA's ToolErrors, then ProviderPrompt, FriendlyError and ProviderSwitch.

## State keys

| Key | Written by | Read by |
|---|---|---|
| `todos` | `write_todos` | Plan tab |
| `workspace` | WorkspaceMiddleware (merge reducer: newest file, then exact claim) | Workspace tab; the bridge (sandbox name) |
| `themes` | `record_themes` | theme cards in the chat |
| `map` | `build_area_features`, `publish_layer`, `set_map_view` | the map stage: state, artifact refs (features, points), layers, view |
| `weights` | `set_weights` | the Weights sliders (animate to the proposal) |
| `dashboard` | `update_dashboard` | a pointer (id, version, title): the canvas fetches that version; tiles live in the web app with the user's edits |
| `drivers` | `fit_driver_model` | the driver model's artifact and fit: the Area panel, the Focus board, report figures |
| `focus` | `propose_focus_areas` (the user's decision), `plan_channels` | the approved areas and prescribers and the plan (artifact, budget): the Focus board, map outlines, report figures |
| `report` | `write_report` | a pointer (id, version, title) to the conversation's current report: the stage fetches that version |
| `compliance` | LabelGuardMiddleware | a flag under each off-label reply (message id, findings, label) |
| `browser` | `finish_browsing` (merge reducer: sessions by id) | the inspector's session under its chat card: steps, recording |
| `async_tasks` | deepagents' `start_async_task` (and the checks, the wake-up) | the jobs tray: which jobs this conversation started; their details come from each job's thread |

## Trusted vs model-written code

Fetch tools, `profile_dataset` and `build_area_features` run fixed code (the
agent process, or `agent/trusted/profile.py` in the sandbox, streamed to the
Console) and need no approval. Model-written code runs through `execute`, and
its per-ZIP results reach the map through `publish_layer`, which blanks counts
under 11 before anything leaves the agent. Two approvals: the schema
mapping, which the user can edit before it is saved (`build_area_features`
refuses brand files whose mapping isn't approved), and the MLR gate on every
outreach draft.

## Charts, dashboards and generated UI

- **render_chart** takes a ChartSpec (`agent/analytics/charts.py`, twin of
  `web/src/lib/charts/spec.ts`, checked on one fixture) and a sandbox file;
  it keeps only the named columns, blanks counts under 11 and publishes a
  `chart` artifact. Specs whose rows are ZIP areas (`key` + `link: "zcta"`)
  cross-filter the map.
- **update_dashboard** reads the conversation's dashboard first (the user may
  have moved, resized, renamed or removed tiles), applies the agent's tiles
  on top (existing tiles keep the user's layout; new ones fill the first gap,
  then stretch to close the row) and saves a version. Chart tiles reuse a
  `render_chart` id or draw one in the same call.
- **Generated UI**: the lead may answer with ```a2ui fences. Our own
  components take ids (a ZCTA, an NPI, a chart) and read the numbers from the
  map in the browser, so the model never types the values it shows.

## The opportunity score

`agent/analytics/score.py` and `web/src/lib/geo/score.ts` are the same
arithmetic (weighted sum of clamped z-scores over the sum of |weights|, then a
percentile), checked bit-for-bit against one fixture
(`agent/tests/fixtures/score-parity.json`). The agent uses it to report the
top areas; the browser re-scores the map on every slider move.

## Memories, constraints and compliance (Phase 5)

- **Memories** live in the web app (per user). The route adds the enabled
  ones to the run context; the agent never writes one. It proposes with the
  `remember` frontend tool, and the card saves only on a click or when the
  user's own live message asked to remember.
- **Hard constraints** carry a rule (`agent/compliance/constraints.py`, twin of
  `web/src/lib/memories/rules.ts`, one parity fixture): `label`, `area` (a test
  every ZIP area must pass, e.g. the estimated drive to the nearest
  endocrinologist ≤ 45 min) or `exclude_areas`. Areas that fail are left out of
  the ranking `build_area_features` reports; the browser leaves them out of the
  Opportunity score and hatches them.
- **LabelGuard** (`agent/compliance/label.py`) is a lexicon: ages under the
  label, other indications, and (for drafts) claims MLR would question.
  Negated mentions are fair balance and pass; in replies only sentences about
  outreach count. The bridge runs the same checker for the MLR card.
- **The MLR gate**: `draft_outreach_material` pauses for the user (approve,
  edit, reject), LabelGuard re-checks it before it runs, and it is saved as a
  `material` artifact with a DRAFT watermark and a pending-review status.
- **Small cells**: counts 1-10 are blanked in map layers, the area matrix
  (adults, adults with diabetes, brand NBRx), prescriber points, charts and
  dashboard stats. The full list is in [COMPLIANCE.md](../COMPLIANCE.md).

## Reports (Phase 7)

- **write_report** takes one object (`update`): title, subtitle, executive
  summary, up to four highlight stats, and sections of markdown with up to
  three figures each. Like the dashboard it reads the current version first,
  so a call changes only what it names: a section with an id is rewritten, a
  new one is appended, `remove` takes sections out, and the user's own edits
  stay. The `outreach-plan-memo` skill has it write the plan in three calls,
  so the stage fills section by section.
- **Figures are frozen** from state when written: a map keeps its features,
  layer, the user's weights (from `<map_context>`, else the agent's) and the
  approved focus outlined; the plan keeps its artifact and the user's budget
  (from `<focus_context>`, else the plan's); the area table copies the focus
  areas with population, index, untapped and look-alike columns only; stats
  go through `suppress_stat`.
- **Citations** are inline (`[@places]`, `[@places; @acs]`). The tool checks
  each against the data catalog, `brand` (the data room, with its files and
  upload dates) and the conversation's models (`model:drivers`,
  `model:plan`); near misses map (`cdc_places` → `places`), unknown ones are
  dropped and named back with what can be cited. References are numbered:
  cited ones first in reading order, then the figures' own sources.
- **The writer** (a specialist) reviews a saved report with `read_report` and
  returns edits; the lead applies them, so the user watches them stream.
- **export_report** asks the web app to print the report page in headless
  Chrome and build the deck from the same page's figures; the files land in
  the exports store with the report's id and version.

## Background jobs and the browser (Phase 8)

- **Region scans** run as an async subagent: `start_async_task` puts the job
  on its own thread (deepagents copies `parent_thread_id` into its metadata
  and forwards the run's context, so the user's constraints apply) and
  returns at once; the lead keeps working. `scan_region` pushes its progress
  to the web app (the job's stream has no browser watching). When a job
  finishes, deepagents wakes an idle lead with a run of its own whose input is
  a task notification (a user-role message the chat shows as a chip); a busy
  lead picks the update up before its next model call. With every scan in,
  the lead calls `compare_regions`.
- **The access inspector** works in a real browser that the web app runs
  (`web/src/lib/server/browser.ts`): each tool is one step through the
  internal API, returning the page's text, links, fields and buttons, with a
  screenshot kept per step and the session recorded. `hand_off` raises an
  interrupt after opening a visible window on the user's machine; on resume it
  runs again from the top (the web app keeps the window, so it doesn't open
  twice) and takes the user's cookies back. MDA's hosted browser would replace
  the web app's with the same tool shapes once LangSmith lets its sandbox
  reach the web.
- **Provenance**: map layers, charts, the driver model and the channel plan
  record `from` (the file, the tool call, the trusted script) in their
  artifact; the browser's "How this was made" walks back from it.
