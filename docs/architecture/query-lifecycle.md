# Query lifecycle: from a question to an answer

One message, end to end, as the code runs it today: here, "get my data
ready", which uploads, delegates, streams the sandbox, and pauses for an
approval. The planned steps are listed under the diagram.

_Last updated: 2026-11-04 — Phase 4 (charts, dashboards, generated UI)._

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
  Next->>Next: session → user, claim thread, stamp user/depth/provider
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

## Coming in later phases

1. Approvals for focus areas (on the Focus board) and model-written code
   (Phase 6).
2. Background jobs (`start_async_task`) run on their own threads; when one
   finishes, MDA starts a run on the conversation's thread by itself. The web
   server watches the thread (`GET /threads/{id}/stream`) and refreshes the
   chat (Phase 8).
