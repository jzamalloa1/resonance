# UI workflow

Pages, providers, hooks and how data flows from the agent stream into the
screen. Solid = in the code today; **dashed = planned** (phase in the label).

_Last updated: 2026-11-01 — Phase 1 (platform shell)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6

  subgraph AUTH["(auth) — no session needed"]
    LG["/login<br/>passkey (autofill) or password"]
    SU["/signup<br/>account, then 'add a passkey'"]
  end

  subgraph APP["(app) layout — session read behind Suspense"]
    SH["AppShell<br/>thread id, depth, engine, provider,<br/>chat + Mission Control open state"]
    CKP["CopilotKit provider<br/>key = engine:user · threadId · headers() per request"]
    RAIL["Rail · TopBar · ⌘K palette<br/>thread switcher, Quick/Deep, run meter, theme, account"]
    EX["/explore/[[threadId]]<br/>Basemap · ChatDock · MissionControl"]
    PG["/settings (passkeys, preferences) · /audit · /styleboard"]
    SOON["/data · /dashboards · /reports · /memories ·<br/>/feedback · /how-it-works (designed placeholders)"]
  end

  RUNH["useRun()<br/>useAgent → messages + state + CUSTOM progress<br/>→ lanes · plan · reasoning · cost · graph · timings"]
  RT["/api/copilotkit<br/>ownership + stamped headers"]
  TH["/api/threads"]

  LG --> SH
  SU --> SH
  SH --> CKP --> RAIL
  CKP --> EX
  CKP --> PG
  CKP --> SOON
  EX -->|"CopilotChat run / connect"| RT
  RAIL -->|"list, rename, delete"| TH
  RT -->|"AG-UI events"| RUNH
  RUNH --> EX
  RUNH --> RAIL

  MC2["Mission Control: Workspace + Console tabs (Phase 2)"]:::planned
  MAP["Map layers, weights, inspector, Focus board (Phase 3-6)"]:::planned
  RUNH -.-> MC2
  EX -.-> MAP
```

## Explore

- **Chat dock** (right, full screen on a phone): CopilotChat with our tool and
  reasoning cards, a welcome hero (CopilotChat hides its own when the thread id
  is explicit), regenerate forking from the user message's checkpoint, and the
  URL switching to `/explore/<thread>` once a new conversation runs.
- **Mission Control** (bottom sheet; opens itself on a run's first
  delegation): Graph (React Flow: question → lead → tools and subagents →
  sandbox), Lanes (waterfall, one per delegation, colored by subagent),
  Plan (todos + progress ring), Reasoning (thinking summaries), Cost (by model
  and role, lead context meter).
- **Run meter** in the top bar: elapsed time, live subagents, cost.

## Data flow rules

- **Panels are pure functions of `agent.messages` and `agent.state`**
  (`useAgent` with `OnMessagesChanged`, `OnStateChanged`, `OnRunStatusChanged`),
  never hand-kept event bookkeeping.
- **Rich UI is a tool call or agent state**, so it survives reopening a
  conversation.
- **Approvals render where they belong** (one headless `useInterrupt` publishes
  every open interrupt).
