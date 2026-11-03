# System overview

How the pieces of Resonance run and talk to each other locally. Solid boxes
exist in the code today; **dashed boxes are planned** (the phase that adds them
is in the label). Updated on every merge to `dev`.

_Last updated: 2026-11-02 — Phase 2 (data room, workspace bridge, public data)._

```mermaid
flowchart LR
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef ext fill:#1b1d29,stroke:#5b6075,color:#e8eaf2

  U["Browser<br/>Next 16 + CopilotKit v2 (1.83)<br/>shell, chat dock, Mission Control, data room, basemap"]
  PX["proxy.ts<br/>no session cookie → /login"]
  R["Next route /api/copilotkit<br/>session → user · per-endpoint policy ·<br/>thread claim + ownership (404) · stamps user, depth, provider"]
  A["Next APIs (session)<br/>/api/auth · /api/threads<br/>/api/datasets (upload, demo pack, files)<br/>/api/workspace/[thread] (index, previews, downloads)"]
  IA["Internal API (token + run's user)<br/>/api/internal/datasets"]
  HR["HistoryRunner<br/>Local runner + saved snapshots"]
  DB[("SQLite data/resonance.sqlite<br/>accounts · passkeys · threads · audit · datasets")]
  UP[("data/uploads/<br/>shield-checked files")]
  M["mda dev :2024<br/>LangGraph server · graph resonance<br/>lead + 5 specialists"]
  WB["workspace bridge 127.0.0.1:2025<br/>PHI shield /scan · catalog ·<br/>sandbox ls / preview / file"]
  CACHE[("data/cache/public<br/>public data, cached")]
  LLM["Anthropic"]:::ext
  SB["LangSmith sandbox<br/>per thread, cloned from the setup.sh recipe<br/>egress: package registries only"]:::ext
  LS["LangSmith<br/>traces"]:::ext
  CK["CopilotKit Intelligence<br/>(optional runner)"]:::ext
  OFM["OpenFreeMap tiles"]:::ext
  PUB["CDC PLACES · Census ACS · CMS Part D ·<br/>HRSA HPSA · CDC SVI · Census geography"]:::ext

  U --> PX
  U -->|"AG-UI over SSE"| R
  U -->|"REST"| A
  U -->|"vector tiles"| OFM
  R --> HR
  R -.->|"Intelligence engine, when INTELLIGENCE_API_KEY is set"| CK
  R --> DB
  A --> DB
  A --> UP
  A -->|"scan each upload"| WB
  A -->|"owner-checked: sandbox name from thread state"| WB
  HR --> DB
  HR -->|"LangGraph API"| M
  M --> LLM
  M -->|"files, execute, streamed runs"| SB
  M -->|"fetch in the agent process, then upload into the sandbox"| PUB
  M --> CACHE
  M -->|"data-room files, profiles, mappings"| IA
  IA --> DB
  IA --> UP
  WB --> SB
  M -.-> LS

  BR["LangSmith browser<br/>Stagehand + recordings (Phase 8)"]:::planned
  ART["Artifacts (layers), memories, feedback,<br/>reports APIs (Phase 3-7)"]:::planned
  MORE["NPPES, Open Payments, Overture, Valhalla (Phase 3+)"]:::planned
  A -.-> ART
  M -.-> BR
  M -.-> MORE
```

## Processes

| Process | Port | Started by | What it is |
|---|---|---|---|
| Agent server | 2024 | `make agent` (`mda dev`, MDA 0.10.0 via uvx) | An ordinary LangGraph server MDA compiles and runs from `agent/` (a copy in `agent/.mda/dev/`) |
| Web app | 3000 | `make web` (`next dev`) | React UI **and** the CopilotKit runtime (a library in the API route) |
| Workspace bridge | 2025 (127.0.0.1) | `make bridge` (uvicorn) | The PHI shield for uploads, the public-data catalog, and read-only access to a thread's sandbox |

`make dev` starts all three (`Procfile`, via honcho).

## Who can see what

- Every page but `/login` and `/signup` needs a session (proxy redirect, then
  a server-side check). Every API route answers 401 without one.
- A conversation belongs to the user whose first run claimed it. Run, connect,
  stop and annotate on someone else's thread answer **404**, and the attempt
  is audited. So do its workspace index, previews and downloads.
- Datasets belong to their uploader: someone else's answers 404.
- The user id the agent sees comes from the session, never from the browser:
  the route deletes any client copy of the run headers and stamps its own. The
  agent reaches the data room only as that user (internal token + stamped id).
- The bridge binds 127.0.0.1 and wants the internal token; the sandbox name it
  reads comes from the thread's server-side state, never the browser, and
  paths are confined to `/workspace`.
- Patient identifiers never get stored: blocked files keep only the shield's
  report; redacted files are stored redacted.

## Where secrets live

One `.env` at the repo root (gitignored); `agent/.env` and `web/.env.local` are
symlinks to it, and `make bridge` reads it with `--env-file`. Model keys are
read by the agent process (and the bridge, for the shield's classifier).
