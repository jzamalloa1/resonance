# UI workflow

Pages, providers, hooks and how data flows from the agent stream into the
screen. Everything here is in the code today.

_Last updated: 2026-12-22 — the area brief: generated UI the agent puts in the map panel's Area tab (a CopilotKit page target), opened while it streams, with a link under the reply. Before that, 2026-12-18 — the session read waits for the request (`io()`), so a prefetch never prerenders it (Next 16.5). Before that, 2026-12-12 — a message sent while the agent waits on the user is held and sent after (DictationInput, ChatDock). Before that, 2026-11-27 — CopilotKit 1.90 (no KeepChatSurfaces; rewinds fixed). Before that, 2026-11-19 — stack update (CopilotKit 1.89: the chat is virtualized again). Before that, 2026-11-09 — Phase 9 (reopened threads keep their gen UI, the chat mounts every message, inline form errors, phone grids). Before that, 2026-11-08 — Phase 8 (the jobs tray and catch-up, the inspector's browser cards and hand-off, How this was made, replay, Skills, How it works, dictation)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6

  subgraph AUTH["(auth) — no session needed"]
    LG["/login<br/>passkey (autofill) or password"]
    SU["/signup<br/>account, then 'add a passkey'"]
  end

  subgraph APP["(app) layout — session read behind Suspense, at request time"]
    SH["AppShell<br/>thread id, depth, engine, provider, demo mask,<br/>chat + Mission Control open state, ask()"]
    CKP["CopilotKit provider<br/>key = engine:user · threadId · headers() per request ·<br/>generativeUI: our catalog, markdown transport, no context sent<br/>(reopened threads keep their gen UI: CopilotKit 1.90)"]
    RAIL["Rail · TopBar · ⌘K palette<br/>thread switcher, Quick/Deep, jobs tray, run meter, demo mask, theme, account ·<br/>⌘K: ask (background scans, a formulary check), jobs, pages"]
    EX["/explore/[[threadId]]<br/>MapStage + DashboardStage + FocusStage + ReportStage: MapCanvas,<br/>MapPanel (Layers · Area + the agent's brief · Focus), quadrant lens, Map ⇄ Dashboard ⇄ Report switch,<br/>dashboard canvas, report · ChatDock · MissionControl · DropTarget"]
    DR["/data — data room<br/>drop zone, demo pack, PHI reports,<br/>profiles, approved mappings, public sources"]
    PG["/settings · /styleboard (incl. the chart gallery)"]
    MEMP["/memories<br/>facts and hard constraints: add, edit, switch off, forget ·<br/>LabelGuard status · what the agent reads"]
    FBP["/feedback<br/>ratings per week, share rated good, by target and depth,<br/>reasons, latest ratings with LangSmith trace links"]
    AUD["/audit<br/>filters (agent, data, compliance, memories, account),<br/>paging, CSV export"]
    MAT["/materials/[id]<br/>a draft as saved at the MLR gate: watermarked, printable"]
    DBP["/dashboards · /dashboards/[id]<br/>list, full-page canvas, version preview, restore"]
    RPG["/reports · /reports/[id]<br/>gallery (headline numbers, figures, PDF/PPTX badges) ·<br/>reader: contents, versions + restore, edit and rate sections,<br/>Print, PDF, PowerPoint, the target list attached"]
    HOW["/how-it-works<br/>docs/architecture/ rendered live: text, tables,<br/>mermaid drawn in the app's colors, full size on click"]
    SKP["/skills<br/>agent/skills/ with how often each was read<br/>in the user's conversations"]
  end

  subgraph PRINT["(print) — root layout only"]
    PRP["/reports/[id]/print<br/>light, Letter width · session or a 5-min pass ·<br/>maps become pictures · window.__reportReady"]
  end

  LIVE["LiveRunProvider<br/>one subscription to CUSTOM events:<br/>progress (by call and delegation), console, workspace"]
  RUNH["useRun()<br/>useAgent → messages + state, + LiveRunProvider<br/>→ lanes · plan · workspace · console · reasoning · cost · graph"]
  INT["useInterrupt (ChatDock)<br/>ApprovalCard: schema mapper (edit roles), MLR gate<br/>(draft + live LabelGuard check, edit copy), code to run<br/>(command + script read from the sandbox) → decisions"]
  FST["FocusStageProvider<br/>drivers + focus state → artifacts by id ·<br/>headless useInterrupt (renderInChat: false) owns the proposal ·<br/>dropped areas / prescribers · approve = edit or approve, reject ·<br/>budget slider → optimizer.ts re-splits the plan"]
  FB["Focus board (MapPanel tab)<br/>proposal with each area's data → approve / reject ·<br/>approved focus · plan: mix by area, by channel, response curves,<br/>warnings, assumptions · ask for the plan or the target list"]
  WHY["Why here (Area panel)<br/>expected vs actual, untapped, look-alike,<br/>the area's SHAP pushes, radar vs the hotspots"]
  EXP["/api/exports/[id]<br/>owner only, download audited"]
  REM["useRememberTool (frontend tool 'remember')<br/>Remember this? card · saves on a click, or once<br/>when the user's own live message said 'remember'"]
  RATE["RateButtons + rating popover<br/>replies (our assistant message), areas, prescribers,<br/>tiles, drafts, reports and sections (to the run that wrote them) ·<br/>reason + comment · Not a fit → remember"]
  FLAG["ChatExtrasProvider<br/>compliance state → LabelGuard flag under a reply"]
  MEMS["memories store (useMemories)<br/>one list for the cards, the map and /memories"]
  CHECK["/api/compliance/check<br/>the user's label → bridge /label-check"]
  FAPI["/api/feedback · /api/memories"]
  CARDS["Tool cards<br/>live progress bar · fetch summaries · delegation ·<br/>theme cards · chart cards (render_chart, pin) ·<br/>dashboard card (streams draft tiles) · driver model ·<br/>focus proposal (mirrors the board) · channel plan · XLSX download ·<br/>report card (streams the draft, names the part being written) · PDF/PPTX downloads"]
  GENUI["Generated UI (a2ui fences in replies)<br/>CopilotKit renders our catalog: standard layout, text, inputs +<br/>AreaCard, AreaTable, HcpCard, Stat, Chart, ThemeQuote,<br/>ComplianceFlag, Sources, DriverBreakdown, ChannelMix ·<br/>functions showOnMap, openDashboard · in the chat, or in a page target"]
  BRIEF["Area brief (MapPanel, Area tab)<br/>GenerativeUISurface target=area-brief: the thread's newest brief,<br/>rebuilt from the messages · AreaBriefWatcher opens the tab while one streams ·<br/>a link under the reply that wrote it"]
  RT["/api/copilotkit<br/>ownership + stamped headers"]
  TH["/api/threads"]
  DS["/api/datasets<br/>PHI shield via the bridge"]
  WS["/api/workspace/[thread]<br/>index · preview · raw · download"]
  STAGE["MapStageProvider<br/>map + weights state → artifacts by id ·<br/>shown layer, selection, user weights ·<br/>constraints exclude areas (rules.ts), hatched ·<br/>score.ts re-scores the rest on every slider move"]
  CTX["useAgentContext('resonance.map', 'resonance.dashboard', 'resonance.focus', 'resonance.report')<br/>layer, selected area, user weights, chart selection, mask ·<br/>the dashboard's tiles as the user arranged them ·<br/>a proposal under review, the approved focus, the user's budget ·<br/>the report's sections, the ones the user edited, their ratings"]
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
  CKP --> HOW & SKP
  CKP --> RPG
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
  GENUI -->|"target=area-brief"| BRIEF
  BRIEF --> STAGE
  CARDS --> XF
  XF --> STAGE

  RUNH -->|"drivers, focus state"| FST
  RT -->|"focus proposal interrupt"| FST
  FST -->|"resolve({decisions})"| RT
  FST --> FB
  FST --> WHY
  FST --> CTX
  FST -->|"focus outlines"| STAGE
  FST --> ART
  CARDS --> FST
  GENUI --> FST
  CARDS -->|"download"| EXP

  RST["ReportStageProvider<br/>report state pointer → fetch the version ·<br/>the streaming write_report call laid over it (draft.ts) ·<br/>user edits saved with baseVersion (409 → re-apply)"]
  RDOC["ReportDocument<br/>cover, summary, sections, figures (map, drivers, plan,<br/>areas, chart, stats), references, compliance notes"]
  RAPI["/api/reports<br/>list, by thread, PATCH, versions + one version, restore, export"]
  PEX["report-export.ts (server)<br/>headless Chrome → print page → figure pictures + PDF ·<br/>pptxgenjs deck → exports store"]
  RUNH -->|"report state"| RST
  CARDS -->|"streaming write_report args"| RST
  RST --> RDOC
  RST --> RAPI
  RST --> CTX
  RPG --> RDOC
  RPG --> RAPI
  PRP --> RDOC
  RAPI --> PEX
  PEX -->|"opens with a pass"| PRP
  PEX --> EXP
  RDOC --> ART
  RDOC --> RATE

  JOBS["JobsProvider (useJobs)<br/>async_tasks state → polls /api/threads/[id]/jobs while a job works<br/>or the lead answers one without us · toast when one finishes ·<br/>lead idle with messages we lack → /latest → merged into the chat"]
  TRAY["Jobs tray (TopBar)<br/>per job: title (state), status, elapsed, progress bar + step,<br/>its calls, its report · Put the state on the map"]
  CHIP["Job chips in the chat<br/>start_async_task card · a task notification (user role) as<br/>'Florida scan finished' · both open the job in the tray"]
  JAPI["/api/threads/[id]/jobs · /latest<br/>owner only: each job's thread + pushed progress, the lead's status ·<br/>the lead's messages and state now"]
  RUNH -->|"async_tasks state"| JOBS
  JOBS --> JAPI
  JOBS --> TRAY
  JOBS --> CHIP
  JOBS -->|"setMessages / setState"| RUNH

  BRC["Browser cards (access inspector)<br/>live: the page after each step (resonance.browser) ·<br/>done: filmstrip of screenshots + the recording (browser state) ·<br/>hand-off interrupt: 'Your turn in the browser' → continue / skip"]
  BAPI["/api/browser/[session]<br/>steps · shots/[n] · recording (byte ranges); owner only"]
  LIVE --> BRC
  RUNH -->|"browser state"| BRC
  RT -->|"browser_handoff interrupt"| BRC
  BRC -->|"resolve({done} or {skipped})"| RT
  BRC --> BAPI

  HOWM["How this was made (charts, map layers)<br/>artifact.from → the call, its lane, the file's maker<br/>(workspace index), the console command → the question"]
  RPL["Replay (Mission Control)<br/>pick a turn, scrub or play: useRun(upTo) derives<br/>lanes, graph, plan, console, reasoning from a prefix"]
  RUNH --> HOWM
  RUNH --> RPL
  DICT["DictationInput (CopilotChat input slot)<br/>CopilotKit's voice button, the browser's speech recognition;<br/>while an interrupt is open, a send is held (Queued pills),<br/>then sent by ChatDock once nothing is open or running"]
  EX --> DICT
```

## Explore

- **Chat dock** (right, full screen on a phone): CopilotChat with our tool,
  reasoning and theme cards, approval cards in the transcript, a welcome hero
  with starters (one sets up the data room), regenerate forking from the user
  message's checkpoint (found by paging the agent server's history back) and
  reopening as the rewound conversation (the runner's retained-history
  snapshot is dropped from the replay). Long conversations use CopilotKit's virtualized list
  (1.88 keys rows by message id; on 1.85 it overlapped rows and v1.0 mounted
  every message instead). A message sent while the agent waits on the user (an
  approval, focus areas, a browser hand-off) is held as a Queued pill above the
  input and sent once nothing is open or running: sent at once, the AG-UI
  client refused the run and the answer's resume wiped the message.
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
  tooltips, click to inspect. The camera fits the agent's newest view. With
  nothing mapped yet, a click says so (only the county backdrop is there), and
  the map context tells the agent the same.
- **MapPanel** (left column; a bottom sheet on phones): before a map, a
  "Map Velarin in Texas" button (it loads the demo pack into the data room
  first if it isn't there); then **Layers** (one
  choropleth at a time, prescribers on/off, legend, and on Opportunity the
  **Weights** sliders, grouped need / receptivity / barriers / today) and
  **Area** (the agent's brief on an area, when it wrote one, above the inspector: opportunity percentile, resonance index, need,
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
  components take ids and read the values from the map stage. A brief on an
  area goes to the **area brief** instead (```` ```a2ui target=area-brief ````):
  the Area tab opens while it streams, the newest brief replaces the last, and
  the reply carries a link to it.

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

## Modeling and the focus plan

- **The driver model** arrives as a card in the chat (fit, drivers with
  direction and size, the decoys near zero) and as three layers (untapped
  potential, shown; expected resonance; look-alike). The weights slide to the
  drivers ("From the driver model", with its rationale); the Area panel gains
  "Why here".
- **The Focus board** is the map panel's third tab, owned by the focus stage
  (`lib/plan/stage.tsx`). A `propose_focus_areas` interrupt opens it: each
  area with its numbers from the data, its prescribers, a checkbox each;
  dropped areas leave the map's dashed outline. Approve sends an edit when
  anything was dropped, a plain approval otherwise; reject asks what should
  change. The chat card mirrors the board and can approve too. Approved areas
  are outlined solid.
- **The plan**: the budget slider re-splits the curves in the browser
  (`lib/plan/optimizer.ts`, the Python twin's arithmetic), so the mix by area,
  by channel and the response curves follow it at once; the agent sees the
  user's budget as `focus_context`.
- **Downloads**: the target list is a card in the chat with an XLSX button
  (`/api/exports/[id]`, owner only, audited).

## Reports

- **On stage**: the report is Explore's third view. When the agent starts
  `write_report`, its chat card hands the streaming arguments to the report
  stage (`lib/reports/stage.tsx`), which lays them over the saved report
  (`lib/reports/draft.ts`) and brings the Report view forward unless the user
  picked a view during the run, redrawing at most every 120 ms. The view
  keeps the caret in view; the section
  being written has a ring and a caret; figures appear when the call's
  version is saved and fetched.
- **The reader** (`/reports/[id]`): "Back to the conversation" first, then
  the same document with contents that
  follow the reading position, versions (look, then restore), section edits
  saved as the user's versions, thumbs on the report and each section (sent
  to the run that wrote it), Print, PDF, PowerPoint and the conversation's
  target list. It picks up the agent's newer versions when the tab regains
  focus.
- **Exports**: the buttons (or the agent's `export_report`) ask the server to
  print `/reports/[id]/print` in headless Chrome. The page waits for every
  figure (maps idle and turned into pictures, charts finished, data loaded),
  then sets `window.__reportReady`; the server pictures each figure for the
  deck and prints the PDF. A file already made for this version and mask is
  downloaded again instead of remade.

## Background jobs, the browser, lineage and replay (Phase 8)

- **Jobs tray** (command bar, hidden until a conversation has a job): one row
  per background job with its state, status, elapsed time, current step and
  progress (pushed by the job's tools), its tool calls and, when done, its
  report and "Put Florida on the map". The browser polls only while a job is
  at work or the lead is answering one. A finished job wakes the lead with a
  run nobody in the browser started: the chat says "Resonance is reading a
  background result…", and once the lead is idle its new messages and state
  are merged in. A reopened conversation gets them from the server (the saved
  snapshot plus what the agent server added since). A job whose thread the
  agent server lost (a restart) shows as lost.
- **The inspector's browser**: under the access inspector's card, the page it
  is on after each step while it works; when it's done, a filmstrip of every
  step's screenshot (click for full size and the page's address) and "Watch
  the recording". A sign-in becomes "Your turn in the browser": a Chrome
  window opens on this computer, and Continue or Skip resumes the run.
- **How this was made**: a button on charts and map layers. It reads the
  artifact's `from` and walks back through the conversation: the tool call
  that drew it and the specialist that made it, the command or call that
  wrote the file (the workspace index), the file, and the question.
- **Replay**: Mission Control's history button picks a turn and plays it, a
  message at a time, or scrubs to any point: graph, lanes, plan, console and
  reasoning show the run as it stood then. A live run ends the replay.
- **Skills** and **How it works** read the repo (agent/skills/, docs/architecture/)
  on the server; diagrams are drawn in the browser.
- **Dictation**: CopilotKit's voice button in the chat input, driven by the
  browser's speech recognition; the words land in the input to edit and send.
