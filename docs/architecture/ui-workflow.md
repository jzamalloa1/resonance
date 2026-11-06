# UI workflow

Pages, providers, hooks and how data flows from the agent stream into the
screen. Solid = in the code today; **dashed = planned** (phase in the label).

_Last updated: 2026-11-04 — Phase 5 (memories, ratings, LabelGuard flags, the MLR gate, Feedback and Audit pages)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6

  subgraph AUTH["(auth) — no session needed"]
    LG["/login<br/>passkey (autofill) or password"]
    SU["/signup<br/>account, then 'add a passkey'"]
  end

  subgraph APP["(app) layout — session read behind Suspense"]
    SH["AppShell<br/>thread id, depth, engine, provider, demo mask,<br/>chat + Mission Control open state, ask()"]
    CKP["CopilotKit provider<br/>key = engine:user · threadId · headers() per request ·<br/>generativeUI: our catalog, markdown transport, no context sent"]
    RAIL["Rail · TopBar · ⌘K palette<br/>thread switcher, Quick/Deep, run meter, demo mask, theme, account"]
    EX["/explore/[[threadId]]<br/>MapStage + DashboardStage: MapCanvas, MapPanel, quadrant lens,<br/>Map ⇄ Dashboard switch, dashboard canvas · ChatDock ·<br/>MissionControl · DropTarget"]
    DR["/data — data room<br/>drop zone, demo pack, PHI reports,<br/>profiles, approved mappings, public sources"]
    PG["/settings · /styleboard (incl. the chart gallery)"]
    MEMP["/memories<br/>facts and hard constraints: add, edit, switch off, forget ·<br/>LabelGuard status · what the agent reads"]
    FBP["/feedback<br/>ratings per week, share rated good, by target and depth,<br/>reasons, latest ratings with LangSmith trace links"]
    AUD["/audit<br/>filters (agent, data, compliance, memories, account),<br/>paging, CSV export"]
    MAT["/materials/[id]<br/>a draft as saved at the MLR gate: watermarked, printable"]
    DBP["/dashboards · /dashboards/[id]<br/>list, full-page canvas, version preview, restore"]
    SOON["/reports · /how-it-works (placeholders)"]
  end

  LIVE["LiveRunProvider<br/>one subscription to CUSTOM events:<br/>progress (by call and delegation), console, workspace"]
  RUNH["useRun()<br/>useAgent → messages + state, + LiveRunProvider<br/>→ lanes · plan · workspace · console · reasoning · cost · graph"]
  INT["useInterrupt (ChatDock)<br/>ApprovalCard: schema mapper (edit roles), MLR gate<br/>(draft + live LabelGuard check, edit copy) → decisions"]
  REM["useRememberTool (frontend tool 'remember')<br/>Remember this? card · saves on a click, or once<br/>when the user's own live message said 'remember'"]
  RATE["RateButtons + rating popover<br/>replies (our assistant message), areas, prescribers,<br/>tiles, drafts · reason + comment · Not a fit → remember"]
  FLAG["ChatExtrasProvider<br/>compliance state → LabelGuard flag under a reply"]
  MEMS["memories store (useMemories)<br/>one list for the cards, the map and /memories"]
  CHECK["/api/compliance/check<br/>the user's label → bridge /label-check"]
  FAPI["/api/feedback · /api/memories"]
  CARDS["Tool cards<br/>live progress bar · fetch summaries · delegation ·<br/>theme cards · chart cards (render_chart, pin) ·<br/>dashboard card (streams draft tiles)"]
  GENUI["Generated UI (a2ui fences in replies)<br/>CopilotKit renders our catalog: standard layout, text, inputs +<br/>AreaCard, AreaTable, HcpCard, Stat, Chart, ThemeQuote,<br/>ComplianceFlag, Sources · functions showOnMap, openDashboard"]
  RT["/api/copilotkit<br/>ownership + stamped headers"]
  TH["/api/threads"]
  DS["/api/datasets<br/>PHI shield via the bridge"]
  WS["/api/workspace/[thread]<br/>index · preview · raw · download"]
  STAGE["MapStageProvider<br/>map + weights state → artifacts by id ·<br/>shown layer, selection, user weights ·<br/>constraints exclude areas (rules.ts), hatched ·<br/>score.ts re-scores the rest on every slider move"]
  CTX["useAgentContext('resonance.map', 'resonance.dashboard')<br/>layer, selected area, user weights, chart selection, mask ·<br/>the dashboard's tiles as the user arranged them"]
  BOARD["DashboardStageProvider<br/>dashboard state pointer → fetch the version ·<br/>draft tiles from the streaming call · Map/Dashboard view ·<br/>user edits saved with baseVersion (409 → re-apply)"]
  DAPI["/api/dashboards<br/>list, by thread, PATCH, versions + one version, restore, pin"]
  XF["Cross-filter<br/>a chart's brush or pick → map stage selection →<br/>the map fades the rest; chip: zoom, clear"]
  ART["/api/artifacts/[id]<br/>owner only, immutable"]
  GEO["/api/geo/*<br/>ZIP and county shapes, drive-time areas, drive times"]

  LG --> SH
  SU --> SH
  SH --> CKP --> RAIL
  CKP --> EX
  CKP --> DR
  CKP --> PG
  CKP --> DBP
  CKP --> SOON
  CKP --> MEMP & FBP & AUD & MAT
  RT -->|"remember tool call"| REM
  REM --> MEMS
  MEMP --> MEMS
  MEMS --> FAPI
  MEMS -->|"constraint rules"| STAGE
  RATE --> FAPI
  CARDS --> RATE
  INT --> CHECK
  RUNH -->|"compliance state"| FLAG
  EX -->|"CopilotChat run / connect / resume"| RT
  RAIL -->|"list, rename, delete"| TH
  DR -->|"upload, load demo pack, delete"| DS
  EX -->|"files dropped → upload → ask()"| DS
  DR -->|"Analyze in Explore (?ask=)"| EX
  RT -->|"AG-UI events"| RUNH
  RT -->|"CUSTOM events"| LIVE
  LIVE --> RUNH
  LIVE --> CARDS
  RT -->|"interrupt outcome"| INT
  INT -->|"resolve({decisions})"| RT
  RUNH --> EX
  RUNH --> RAIL
  RUNH --> CARDS
  EX -->|"Workspace tab previews"| WS
  RUNH -->|"map, weights state"| STAGE
  STAGE --> ART
  STAGE --> GEO
  STAGE --> EX
  STAGE --> CTX
  CTX -->|"with the next run"| RT
  RUNH -->|"dashboard state"| BOARD
  CARDS -->|"draft tiles"| BOARD
  BOARD --> DAPI
  DBP --> DAPI
  BOARD --> CTX
  RT -->|"assistant text with a2ui fences"| GENUI
  GENUI --> STAGE
  CARDS --> XF
  XF --> STAGE

  FOCUS["Focus board, look-alikes (Phase 6)"]:::planned
  DASH["Reports (Phase 7)"]:::planned
  EX -.-> FOCUS
  EX -.-> DASH
```

## Explore

- **Chat dock** (right, full screen on a phone): CopilotChat with our tool,
  reasoning and theme cards, approval cards in the transcript, a welcome hero
  with starters (one sets up the data room), regenerate forking from the user
  message's checkpoint.
- **Drop target**: files dropped anywhere on Explore are uploaded to the data
  room (PHI shield first), a toast says what happened to each, and the agent
  is told which files arrived and which were blocked.
- **Mission Control** (bottom sheet; opens itself on a run's first
  delegation): Graph, Lanes (with each lane's live step and progress), Plan,
  **Workspace** (every sandbox file by folder, which agent and tool made it,
  "new" badges, previews of tables, JSON, code, images, PDFs and video, and
  downloads), **Console** (every sandbox command with its output — streamed
  for trusted scripts, at the end for the model's `execute` — and exit code),
  Reasoning, Cost.

## Map stage

- **MapCanvas**: OpenFreeMap tiles recolored to Midnight Aurora; the US
  county backdrop (diabetes, CDC PLACES) on landing, faint outside an
  analyzed state; the state's ZIP areas colored by the shown layer through
  **feature state** (one update per area, so re-scoring never rebuilds a
  source), a glow on the top class, prescriber dots (sized by class claims,
  violet by brand share, gray when suppressed), drive-time rings, hover
  tooltips, click to inspect. The camera fits the agent's newest view.
- **MapPanel** (left column; a bottom sheet on phones): **Layers** (one
  choropleth at a time, prescribers on/off, legend, and on Opportunity the
  **Weights** sliders, grouped need / receptivity / barriers / today) and
  **Area** (the inspector: opportunity percentile, resonance index, need,
  people and access against the state median, drive times and the nearest
  endocrinologist by car, prescribers within 10 miles with an "untapped"
  flag, ask-about-this-area, provenance chips).
- **Weights**: the agent's proposal (`set_weights`) animates the sliders;
  the user's own moves win until the next proposal and ride along with the
  next message as app context.
- **Demo mask**: prescriber names become `NPI ···1234` in the inspector,
  tooltips and theme quotes, and the agent is told to do the same.

## Charts and dashboards

- **Charts** (ECharts 6, one renderer for every place): the agent's
  `render_chart` cards in the chat (table view, pin to the dashboard), small
  inline charts in generated UI, dashboard tiles and the **quadrant lens**
  (need × resonance for every scored ZIP area, built in the browser from the
  area features, so it follows the weights). Charts over ZIP areas
  cross-filter: brushing selects areas on the map; "Select the high-need,
  low-resonance areas" does it in one click.
- **Dashboard** (`Map ⇄ Dashboard` on Explore, and `/dashboards/[id]`): stat,
  chart, map and note tiles on a 12-column grid. Tiles stream in as ghosts
  while the agent writes its `update_dashboard` call; the user drags, resizes,
  renames and removes; every change is a version (History opens one read-only; Restore saves it as the newest). The
  agent sees the layout as app context and keeps it.
- **Generated UI**: the agent's replies can carry ```a2ui fences, rendered
  in place by CopilotKit from our catalog (`web/src/lib/genui`). Our
  components take ids and read the values from the map stage.

## Data room

`/data` lists the user's files (latest version of each), with the PHI shield's
verdict (clean, redacted with counts, blocked with the columns and reasons),
small-cell flags, the data steward's profile and the approved mapping. The
Velarin demo pack loads through the same path as an upload.

## Data flow rules

- **Panels are pure functions of `agent.messages` and `agent.state`**, plus
  what only the live stream carries (progress, console output, a working
  subagent's file changes), collected once by `LiveRunProvider` and reset per
  conversation.
- **Rich UI is a tool call, agent state or reply text**, so it survives
  reopening a conversation (`workspace`, `themes`, `map`, `weights` and
  `dashboard` are kept in the saved snapshot; the Console rebuilds `execute`
  calls from the messages; layers and charts are artifacts fetched by id;
  generated UI is rebuilt from the reply's fences).
- **Approvals render where they are answered**: the schema mapper and the MLR
  gate in the chat; decisions go back by interrupt id.
- **Only the user saves a memory.** The agent's `remember` call renders a card;
  it saves on a click, or once by itself when the user's own message, sent
  live from this page, said "remember" (a reopened conversation never saves).
- **Constraints apply at once**: the memories store feeds the map stage, so a
  saved rule hatches its areas and re-scores the rest without a run.

## Memories, ratings and compliance

- **Remember this?** cards in the chat (the `remember` frontend tool): the
  memory in the user's words, the rule the app will enforce, Save / Not now,
  then Saved · Undo · Manage.
- **Ratings**: thumbs on every settled reply (our assistant message wraps
  CopilotKit's and adds them to its toolbar), on the area and each nearby
  prescriber in the Area panel, on the agent's dashboard tiles and on drafts.
  A thumb saves at once; the popover takes a reason and a comment. "Not a fit:
  rural access" (and other excluding reasons) on an area offers to remember it.
- **LabelGuard flags** under a reply that pointed outreach outside the label,
  with the phrases and their sentences.
- **The MLR gate**: the draft as it would print, under a DRAFT watermark, with
  LabelGuard's findings re-checked as the user edits; off-label copy can't be
  saved. Saved drafts show as cards (open full page, rate).
- **Map**: areas a constraint rules out are hatched, get no Opportunity score,
  and say why in the tooltip and the Area panel; the Layers panel counts them.
