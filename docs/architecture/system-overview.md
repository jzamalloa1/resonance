# System overview

How the pieces of Resonance run and talk to each other locally. Solid boxes
exist in the code today; **dashed boxes are planned** (the phase that adds them
is in the label). Updated on every merge to `dev`.

_Last updated: 2026-10-31 — Phase 0 (scaffold)._

```mermaid
flowchart LR
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef ext fill:#1b1d29,stroke:#5b6075,color:#e8eaf2

  U["Browser<br/>Next 16 + CopilotKit v2 (1.83)<br/>CopilotChat"]
  R["Next route /api/copilotkit<br/>CopilotRuntime + ResonanceAgent<br/>stamps user, depth, provider"]
  M["mda dev :2024<br/>LangGraph server (langgraph-api 0.18)<br/>graphs resonance + resonance--general-purpose"]
  LLM["Anthropic / OpenAI"]:::ext
  SB["LangSmith sandbox<br/>execute + files<br/>egress: package registries only"]:::ext
  LS["LangSmith<br/>traces"]:::ext
  CK["CopilotKit Intelligence<br/>hosted threads (optional runner)"]:::ext

  U -->|"AG-UI over SSE"| R
  R -->|"LangGraph API<br/>threads, runs, stream"| M
  R -.->|"when INTELLIGENCE_API_KEY is set"| CK
  M --> LLM
  M --> SB
  M -.-> LS

  A["Next APIs<br/>auth, datasets, memories, feedback,<br/>artifacts, reports, audit (Phase 1-7)"]:::planned
  DB[("SQLite<br/>users, threads, memories, audit (Phase 1)")]:::planned
  WB["workspace-bridge :2025<br/>sandbox ls/read (Phase 2)"]:::planned
  EXT["Public data: CMS Part D, NPPES, Open Payments,<br/>CDC PLACES/SVI, ACS, HRSA, Overture, Valhalla<br/>fetched by the agent process (Phase 2)"]:::planned
  BR["LangSmith browser<br/>Stagehand + recordings (Phase 8)"]:::planned

  U -.-> A
  A -.-> DB
  A -.-> WB
  WB -.-> SB
  M -.->|"fetch, then upload files into the sandbox"| EXT
  M -.-> BR
```

## Processes

| Process | Port | Started by | What it is |
|---|---|---|---|
| Agent server | 2024 | `make agent` (`mda dev`, MDA 0.10.0 via uvx) | An ordinary LangGraph server MDA compiles and runs from `agent/` |
| Web app | 3000 | `make web` (`next dev`) | React UI **and** the CopilotKit runtime (a library in the API route) |
| Workspace bridge | 2025 | Phase 2 | Reads a thread's sandbox files for the Workspace explorer |

`make dev` starts them together (`Procfile`, via honcho).

## Where secrets live

One `.env` at the repo root (gitignored); `agent/.env` and `web/.env.local` are
symlinks to it. Model keys are read only by the agent process.
