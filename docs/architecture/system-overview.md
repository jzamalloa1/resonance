# System overview

How the pieces of Resonance run and talk to each other locally. Solid boxes
exist in the code today; **dashed boxes are planned** (the phase that adds them
is in the label). Updated on every merge to `dev`.

_Last updated: 2026-11-01 — Phase 1 (platform shell)._

```mermaid
flowchart LR
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef ext fill:#1b1d29,stroke:#5b6075,color:#e8eaf2

  U["Browser<br/>Next 16 + CopilotKit v2 (1.83)<br/>app shell, chat dock, Mission Control, MapLibre basemap"]
  PX["proxy.ts<br/>no session cookie → /login"]
  R["Next route /api/copilotkit<br/>session → user · per-endpoint policy ·<br/>thread claim + ownership (404) · stamps user, depth, provider"]
  A["Next APIs<br/>/api/auth (Better Auth: password + passkeys)<br/>/api/threads (list, rename, delete)"]
  HR["HistoryRunner<br/>Local runner + saved snapshots"]
  DB[("SQLite data/resonance.sqlite (Drizzle)<br/>user · session · account · passkey ·<br/>threads (owner + snapshot) · audit")]
  M["mda dev :2024<br/>LangGraph server (langgraph-api 0.18)<br/>graphs resonance + resonance--general-purpose"]
  LLM["Anthropic / OpenAI"]:::ext
  SB["LangSmith sandbox<br/>execute + files<br/>egress: package registries only"]:::ext
  LS["LangSmith<br/>traces"]:::ext
  CK["CopilotKit Intelligence<br/>hosted threads (optional runner)"]:::ext
  OFM["OpenFreeMap tiles<br/>dark / positron basemap"]:::ext

  U --> PX
  U -->|"AG-UI over SSE"| R
  U -->|"REST"| A
  U -->|"vector tiles"| OFM
  R --> HR
  R -.->|"Intelligence engine, when INTELLIGENCE_API_KEY is set"| CK
  R --> DB
  A --> DB
  HR --> DB
  HR -->|"LangGraph API<br/>threads, runs, stream"| M
  M --> LLM
  M --> SB
  M -.-> LS

  WB["workspace-bridge :2025<br/>sandbox ls/read (Phase 2)"]:::planned
  EXT["Public data: CMS Part D, NPPES, Open Payments,<br/>CDC PLACES/SVI, ACS, HRSA, Overture, Valhalla<br/>fetched by the agent process (Phase 2)"]:::planned
  BR["LangSmith browser<br/>Stagehand + recordings (Phase 8)"]:::planned
  ART["Artifacts, datasets, memories, feedback,<br/>reports APIs (Phase 2-7)"]:::planned

  A -.-> ART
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

## Who can see what

- Every page but `/login` and `/signup` needs a session (proxy redirect, then
  a server-side check). Every API route answers 401 without one.
- A conversation belongs to the user whose first run claimed it. Run, connect,
  stop and annotate on someone else's thread answer **404**, and the attempt
  is audited. The Local runner's own thread-list endpoints are closed; the
  app lists threads from SQLite instead.
- The user id the agent sees comes from the session, never from the browser:
  the route deletes any client copy of the run headers and stamps its own.

## Where secrets live

One `.env` at the repo root (gitignored); `agent/.env` and `web/.env.local` are
symlinks to it. Model keys are read only by the agent process.
