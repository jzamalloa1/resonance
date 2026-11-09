# Query lifecycle: from a question to an answer

One message, end to end, as the code runs it today: here, "get my data
ready", which uploads, delegates, streams the sandbox, and pauses for an
approval. The planned steps are listed under the diagram.

_Last updated: 2026-11-08 — Phase 8 (background scans and the catch-up, the access inspector's browser and hand-off)._

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (data room, chat, Mission Control)
  participant Next as Next (routes, internal API)
  participant Bridge as Bridge :2025 (PHI shield)
  participant MDA as mda dev :2024 (lead)
  participant Sub as Specialist (data steward)
  participant SB as LangSmith sandbox

  User->>UI: drops the brand files
  UI->>Next: POST /api/datasets (multipart)
  Next->>Bridge: POST /scan per file
  Bridge-->>Next: report (+ redacted bytes)
  Next->>Next: store clean / redacted copies, block the rest, audit
  UI->>Next: POST /api/copilotkit/agent/resonance/run ("I added these files…")
  Next->>Next: session → user, claim thread, stamp user/depth/provider, add the user's memories
  Next->>MDA: runs.stream(thread, input, context.resonance)
  MDA->>MDA: factory picks the model, lead plans (write_todos)
  MDA->>Sub: task(data-steward), run context carried in
  Sub->>Next: internal API: list datasets, fetch files (token + user)
  Sub->>SB: upload into /workspace/attachments
  Sub-->>UI: CUSTOM resonance.progress / resonance.workspace (via MDA, Next)
  Sub->>SB: run trusted profile.py (streamed)
  SB-->>UI: CUSTOM resonance.console lines as they print
  Sub->>Next: save profiles (internal API)
  Sub->>Sub: confirm_schema_mapping × N (one turn)
  MDA-->>UI: RUN_FINISHED with interrupt (action requests)
  User->>UI: edits a role, approves
  UI->>Next: run with resume (decisions)
  Next->>MDA: Command(resume={interrupt id: decisions})
  MDA->>Sub: the subagent resumes, tool runs with edited args
  Sub->>Next: save the approved mapping (internal API)
  Sub-->>MDA: report (+ workspace state)
  MDA-->>UI: answer, state snapshot (workspace, themes)
  Next->>Next: on run end, save messages + state snapshot
```

Reopening `/explore/<thread>` later: `connect` replays from memory if this
server still holds the thread, else from the saved snapshot (subagent work,
reasoning, workspace index, themes), plus any approval still pending.

## Public data (no upload involved)

A fetch tool (`fetch_prescribers`, say) runs in the agent process: it pages
through CMS's API (progress events per page), caches the result in
`data/cache/public/`, writes CSVs into `/workspace/data/public/` with
`aupload_files`, and returns a summary with sources and vintage. The rows
never pass through the model.

## Putting it on the map

"Show me where Velarin resonates in Texas", once the brand files are mapped:

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (map stage, chat)
  participant Next as Next (routes, internal API)
  participant MDA as mda dev :2024 (lead)
  participant Bridge as Bridge :2025 (geo)
  participant SB as LangSmith sandbox

  User->>UI: asks, with the map's app context (layer, selection, weights, mask)
  UI->>Next: run (context item resonance.map)
  Next->>MDA: runs.stream(...): AppContext puts the map on the latest user message
  MDA->>MDA: build_area_features: public data (cached), access features
  MDA->>Next: internal API: the approved NBRx and HCP files
  MDA->>MDA: resonance index, prescriber points, small cells blanked
  MDA->>SB: /workspace/out/area_features_tx.csv, prescribers_tx.csv
  MDA->>Next: POST /api/internal/artifacts × 2 (features, points)
  MDA-->>UI: STATE: map {features, points, layers, view}
  UI->>Next: GET /api/artifacts/[id] × 2 (owner-checked)
  UI->>Next: GET /api/geo/zcta/TX
  Next->>Bridge: /geo/zcta/TX (Census shapes, simplified, cached)
  UI->>UI: score.ts → percentiles → feature state, camera fits the view
  MDA->>MDA: analysis in the sandbox, set_map_view(zctas, select)
  MDA-->>UI: answer, the map flies to the hotspots with the inspector open
  User->>UI: moves a weight: re-scored in the browser, no run
```

## Charts, a dashboard and generated UI

"Build a brand performance dashboard", then a reply with an area table:

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (chat, dashboard canvas, map)
  participant Next as Next (routes, internal API)
  participant MDA as mda dev :2024 (lead)
  participant SB as LangSmith sandbox

  User->>UI: asks for a dashboard (map and dashboard context ride along)
  UI->>Next: run (resonance.map, resonance.dashboard context items)
  Next->>MDA: runs.stream(...): the system prompt carries the a2ui catalog
  MDA->>SB: execute: weekly NBRx + forecast, hub funnel, share by specialty
  MDA->>Next: render_chart × 4 → POST /api/internal/artifacts (kind chart)
  MDA-->>UI: chart cards in the chat (ECharts, table view, pin)
  MDA->>MDA: update_dashboard: arguments stream (stats, charts, map, note)
  MDA-->>UI: TOOL_CALL_ARGS → ghost tiles appear on the canvas as written
  MDA->>Next: GET /api/internal/dashboards (the user's current version)
  MDA->>Next: PUT /api/internal/dashboards (new version, layout kept)
  MDA-->>UI: STATE dashboard {id, version}
  UI->>Next: GET /api/dashboards/[id] → tiles replace the ghosts
  User->>UI: drags and resizes tiles
  UI->>Next: PATCH /api/dashboards/[id] (baseVersion, 409 if the agent saved first)
  User->>UI: asks for the top high-need areas
  MDA-->>UI: reply with an a2ui fence (AreaTable of ZCTAs)
  UI->>UI: CopilotKit renders our AreaTable, values read from the map stage
  User->>UI: brushes a quadrant: the map fades every other area
```

## Remembering a rule, and drafting under it

"Remember: our label is adults 18+, and never plan outreach where there's no
endocrinologist within 45 minutes", then a draft:

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (chat, map, Memories)
  participant Next as Next (routes, internal API)
  participant Bridge as Bridge :2025 (LabelGuard)
  participant MDA as mda dev :2024 (lead)
  participant LS as LangSmith

  User->>UI: types Remember … (a live message from this page)
  UI->>Next: run
  Next->>MDA: runs.stream(...): context.resonance.memories (none yet)
  MDA-->>UI: remember × 2 (frontend tool: label rule, area rule)
  UI->>UI: Remember this? cards (the user's own message said remember)
  UI->>Next: POST /api/memories × 2 (once per call, audited)
  UI->>UI: the map re-scores without the ruled-out areas, hatches them
  User->>UI: asks for a leave-behind for endocrinologists in 78501
  UI->>Next: run
  Next->>MDA: runs.stream(...): memories in context → MemoryPrompt adds them
  MDA-->>UI: draft_outreach_material → interrupt (the MLR gate)
  UI->>Next: POST /api/compliance/check (the draft's text)
  Next->>Bridge: /label-check with the user's label rule
  Bridge-->>UI: findings (off label blocks Approve, claims warn)
  User->>UI: edits the copy, saves it for MLR
  UI->>Next: resume (edit decision) + POST /api/compliance/decision (audit)
  MDA->>MDA: LabelGuard re-checks the text, then the tool runs
  MDA->>Next: POST /api/internal/artifacts (kind material) + audit material.draft
  MDA-->>UI: the watermarked DRAFT card (LabelGuard flags any off-label reply)
  User->>UI: thumbs up with a comment
  UI->>Next: POST /api/feedback (run found from the message)
  Next-->>LS: feedback on the run's trace (user_rating)
```

The run log (`agent_runs`) is written as each run's events pass through the
route: the LangGraph run id from `RUN_FINISHED` (LangSmith traces the run
under the same id), the messages it added, one audit row per tool call, and
its cost.

## Why it resonates, where else, and what to spend

"Why does Velarin resonate where it does?", then focus areas, a plan and the
target list:

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (chat, map, Focus board)
  participant Next as Next (routes, internal API)
  participant MDA as mda dev :2024 (lead)
  participant SB as LangSmith sandbox

  User->>UI: why does it resonate where it does?
  UI->>Next: run
  Next->>MDA: runs.stream(...)
  MDA->>SB: drivers.py on /workspace/out/area_features_tx.csv (Console streams it)
  SB-->>MDA: drivers JSON + per-area CSV (expected, untapped, look-alike, SHAP)
  MDA->>Next: POST /api/internal/artifacts (kind drivers)
  MDA-->>UI: layers untapped / expected / look-alike, weights (source model), drivers state
  UI->>UI: the sliders animate to the drivers, the map re-scores, the driver card shows
  User->>UI: propose focus areas
  UI->>Next: run
  MDA-->>UI: propose_focus_areas → interrupt
  UI->>UI: the Focus board opens: each area with its data, outlined dashed on the map
  User->>UI: drops an area, approves
  UI->>Next: resume (edit decision: the areas kept)
  MDA->>Next: audit focus.decision
  MDA-->>UI: focus state: approved areas outlined solid
  User->>UI: plan channels at $750k
  UI->>Next: run
  MDA->>Next: GET the brand's files (activity, campaign, weekly NBRx, hub)
  MDA->>SB: channels.py: fit rep and digital response, size the rest, saturation, overlap
  MDA->>Next: POST /api/internal/artifacts (kind plan)
  MDA-->>UI: focus.plan: the board shows the mix at $750k
  User->>UI: moves the budget slider
  UI->>UI: optimizer.ts re-splits the plan, the budget reaches the agent as focus context
  User->>UI: export the target list
  UI->>Next: run
  MDA->>Next: POST /api/internal/exports (XLSX, small counts as under 11) → audited
  MDA-->>UI: the download card
  User->>UI: Download
  UI->>Next: GET /api/exports/[id] (owner only, audited)
```

## Writing the plan, and exporting it

"Write the outreach focus plan for the brand team", then the PDF and the deck:

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (chat, report stage)
  participant Next as Next (routes, internal API)
  participant MDA as mda dev :2024 (lead)
  participant Chrome as Headless Chrome (in the web server)

  User->>UI: write the outreach focus plan
  UI->>Next: run (map, focus and report context)
  Next->>MDA: runs.stream(...)
  MDA->>MDA: reads the outreach-plan-memo skill
  MDA-->>UI: write_report arguments stream (title, highlights, summary, sections 1-2)
  UI->>UI: the Report view comes forward and fills as the text arrives
  MDA->>MDA: LabelGuard checks the text against the label (off label blocks the call)
  MDA->>Next: GET the current report, then PUT a new version (figures frozen, citations checked)
  MDA-->>UI: report state: the stage fetches the saved version, figures draw
  MDA-->>UI: two more calls, one after the other: sections 3-4, then 5-7
  User->>UI: rates a section down: too long
  UI->>Next: POST /api/feedback (to the run that wrote it) → LangSmith
  User->>UI: shorten that section, then export it
  UI->>Next: run (the rating and its comment in report context)
  MDA->>Next: PUT a version with that section rewritten
  MDA->>Next: POST /api/internal/reports/[id]/export (pdf, pptx, mask)
  Next->>Chrome: open /reports/[id]/print?token=… (a 5-minute pass)
  Chrome->>Next: the report's artifacts and shapes, with the pass
  Chrome-->>Next: every figure drawn: pictures of the figures, then the PDF
  Next->>Next: build the deck, store both files → audited
  MDA-->>UI: the download card (PDF, PPTX)
```

## Other states, in the background

"Also scan Florida, Georgia and Louisiana": the lead starts a job per state
and answers at once; the jobs run on their own threads, and each finished one
wakes the lead with a run the browser didn't start.

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (chat, jobs tray)
  participant Next as Next (route, jobs API, internal API)
  participant MDA as mda dev (lead)
  participant Job as region-scanner (own thread)
  User->>UI: also scan FL, GA and LA in the background
  UI->>Next: run
  Next->>MDA: runs.stream(thread)
  MDA->>Job: start_async_task × 3 (thread metadata: parent_thread_id, with the run's context)
  MDA-->>UI: "running in the background" · async_tasks in state · run ends
  loop while a job works
    UI->>Next: GET /api/threads/[id]/jobs
    Next->>MDA: each job's thread (status, calls, report) + the lead's status
    Job->>Next: POST /api/internal/jobs/[job]/events (scan_region's progress)
    Next-->>UI: jobs with their latest step
  end
  Job->>Job: scan_region → /workspace/out/scan_fl.csv, .json (the shared sandbox)
  Job->>MDA: done → a run on the lead's thread (it's idle): a task notification
  MDA->>MDA: the next job's notification arrives while busy: read before the next model call
  MDA->>MDA: compare_regions → region_comparison.csv · render_chart
  UI->>Next: GET /api/threads/[id]/jobs (the lead is busy without us: "reading a background result…")
  UI->>Next: lead idle, its last message unknown → GET /api/threads/[id]/latest
  Next->>Next: merge into the saved conversation
  Next-->>UI: messages + state → merged into the chat (notifications as chips)
```

## Checking access in a browser

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as Browser (chat)
  participant MDA as mda dev (lead → access-inspector)
  participant Next as Next (internal API, browser.ts)
  participant Chrome as Headless Chrome (per conversation)
  participant Site as Public payer site
  User->>UI: check Texas Medicaid formulary status
  MDA->>MDA: task(access-inspector)
  loop each step: open_page, fill_field, click, read_page
    MDA->>Next: POST /api/internal/browser (thread, action)
    Next->>Chrome: the action (public addresses only)
    Chrome->>Site: request
    Chrome-->>Next: the page: text, links, fields, buttons · screenshot n
    Next-->>MDA: the page view
    MDA-->>UI: CUSTOM resonance.browser → the page under the card
  end
  opt a sign-in
    MDA->>Next: hand_off → a visible window with the session's cookies
    MDA-->>UI: interrupt browser_handoff → "Your turn in the browser"
    User->>UI: signs in there, presses Continue
    UI->>MDA: resume → hand_off runs again: the window is already open → take_back (cookies)
  end
  MDA->>Next: finish_browsing → the recording saved · browser state
  MDA-->>UI: the table of statuses · filmstrip + "Watch the recording"
```

## Coming in later phases

1. The access inspector on MDA's hosted browser instead of the web app's,
   once LangSmith lets its sandbox reach the web.
