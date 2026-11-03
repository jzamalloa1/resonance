# Query lifecycle: from a question to an answer

One message, end to end, as the code runs it today: here, "get my data
ready", which uploads, delegates, streams the sandbox, and pauses for an
approval. The planned steps are listed under the diagram.

_Last updated: 2026-11-02 — Phase 2 (data room, specialists, approvals, live events)._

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

## Coming in later phases

1. `publish_layer` stores a map layer as an artifact and writes its id into
   `map` state; the browser fetches it, owner-checked (Phase 3).
2. Approvals for focus areas (on the Focus board) and model-written code
   (Phase 6).
3. Background jobs (`start_async_task`) run on their own threads; when one
   finishes, MDA starts a run on the conversation's thread by itself. The web
   server watches the thread (`GET /threads/{id}/stream`) and refreshes the
   chat (Phase 8).
