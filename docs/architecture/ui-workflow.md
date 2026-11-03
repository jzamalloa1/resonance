# UI workflow

Pages, providers, hooks and how data flows from the agent stream into the
screen. Solid = in the code today; **dashed = planned** (phase in the label).

_Last updated: 2026-11-02 — Phase 2 (data room, Workspace and Console, approvals, themes)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6

  subgraph AUTH["(auth) — no session needed"]
    LG["/login<br/>passkey (autofill) or password"]
    SU["/signup<br/>account, then 'add a passkey'"]
  end

  subgraph APP["(app) layout — session read behind Suspense"]
    SH["AppShell<br/>thread id, depth, engine, provider,<br/>chat + Mission Control open state, ask()"]
    CKP["CopilotKit provider<br/>key = engine:user · threadId · headers() per request"]
    RAIL["Rail · TopBar · ⌘K palette<br/>thread switcher, Quick/Deep, run meter, theme, account"]
    EX["/explore/[[threadId]]<br/>Basemap · ChatDock · MissionControl · DropTarget"]
    DR["/data — data room<br/>drop zone, demo pack, PHI reports,<br/>profiles, approved mappings, public sources"]
    PG["/settings · /audit · /styleboard"]
    SOON["/dashboards · /reports · /memories ·<br/>/feedback · /how-it-works (placeholders)"]
  end

  LIVE["LiveRunProvider<br/>one subscription to CUSTOM events:<br/>progress (by call and delegation), console, workspace"]
  RUNH["useRun()<br/>useAgent → messages + state, + LiveRunProvider<br/>→ lanes · plan · workspace · console · reasoning · cost · graph"]
  INT["useInterrupt (ChatDock)<br/>ApprovalCard: schema mapper, edit roles → decisions"]
  CARDS["Tool cards<br/>live progress bar · fetch summaries ·<br/>delegation · theme cards (record_themes / state.themes)"]
  RT["/api/copilotkit<br/>ownership + stamped headers"]
  TH["/api/threads"]
  DS["/api/datasets<br/>PHI shield via the bridge"]
  WS["/api/workspace/[thread]<br/>index · preview · raw · download"]

  LG --> SH
  SU --> SH
  SH --> CKP --> RAIL
  CKP --> EX
  CKP --> DR
  CKP --> PG
  CKP --> SOON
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

  MAP["Map layers, weights, inspector, Focus board (Phase 3-6)"]:::planned
  DASH["Dashboards, charts, reports (Phase 4-7)"]:::planned
  EX -.-> MAP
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
- **Rich UI is a tool call or agent state**, so it survives reopening a
  conversation (`workspace` and `themes` are kept in the saved snapshot; the
  Console rebuilds `execute` calls from the messages).
- **Approvals render where they are answered**: the schema mapper in the chat;
  decisions go back by interrupt id.
