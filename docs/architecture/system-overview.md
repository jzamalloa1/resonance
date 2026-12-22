# System overview

How the pieces of Resonance run and talk to each other locally. Solid boxes
exist in the code today; **dashed boxes are not built**: what would come after
v1.0, and why. Updated on every merge to `dev`.

_Last updated: 2026-12-22 — MDA 0.11.6 and CopilotKit 1.93.1 (nothing in this picture moved). Before that, 2026-12-18 — MDA 0.11.4, CopilotKit 1.93 and Next.js 16.5; the bridge reads sandboxes through langsmith's main client. Before that, 2026-12-12 — the bridge's sandbox name can also come from MDA's binding in the thread's metadata. Before that, 2026-12-11 — MDA 0.11.1 and CopilotKit 1.92 (nothing in this picture moved; the agent server is langgraph-api 0.21.0rc2). Before that, 2026-12-05 — CopilotKit 1.91. Before that, 2026-11-30 — MDA 0.10.7 (a conversation is bound to its sandbox; the agent server is langgraph-api 0.19.0rc11). Before that, 2026-11-27 — CopilotKit 1.90. Before that, 2026-11-19 — stack update (CopilotKit 1.89, MDA 0.10.5). Before that, 2026-11-09 — Phase 9 (what isn't built is marked "after v1.0"). Before that, 2026-11-08 — Phase 8 (background region scans on their own threads with a jobs tray, the access inspector's recorded browser, lineage and replay, Skills and How it works)._

```mermaid
flowchart LR
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef ext fill:#1b1d29,stroke:#5b6075,color:#e8eaf2

  U["Browser<br/>Next 16 + CopilotKit v2 (1.93) + MapLibre 5 + ECharts 6<br/>shell, chat dock (generated UI from a2ui fences, ratings, Remember cards, MLR gate),<br/>Mission Control, data room, map stage (layers, scoring under constraints,<br/>inspector with Why here, quadrant, Focus board + budget optimizer),<br/>dashboard canvas, the report (streams onto the stage; reader, gallery),<br/>jobs tray (background scans), the inspector's browser (live page, filmstrip, recording),<br/>How this was made, replay, Memories, Feedback, Audit, Skills, How it works"]
  PX["proxy.ts<br/>no session cookie → /login<br/>(except the print page with a pass)"]
  R["Next route /api/copilotkit<br/>session → user · per-endpoint policy ·<br/>thread claim + ownership (404) · stamps user, depth, provider ·<br/>adds the user's memories to the run context · run log (trace id, tool calls, cost)"]
  A["Next APIs (session)<br/>/api/auth · /api/threads<br/>/api/datasets (upload, demo pack, files)<br/>/api/workspace/[thread] (index, previews, downloads)<br/>/api/artifacts/[id] (owner only) · /api/geo/* (shapes, drive times)<br/>/api/dashboards (list, versions, restore, pin)<br/>/api/reports (list, versions, restore, edit, export) ·<br/>/api/memories · /api/feedback · /api/compliance (label check, MLR decision) ·<br/>/api/audit/export · /api/exports/[id] (owner only, audited) ·<br/>/api/threads/[id]/jobs + /latest (background jobs, catch-up) ·<br/>/api/browser/[session] (steps, screenshots, recording; owner only)"]
  IA["Internal API (token + run's user)<br/>/api/internal/datasets · /api/internal/artifacts ·<br/>/api/internal/dashboards · /api/internal/reports (+ export) ·<br/>/api/internal/audit · /api/internal/exports ·<br/>/api/internal/jobs/[id]/events · /api/internal/browser"]
  HR["HistoryRunner<br/>Local runner + saved snapshots<br/>+ what the agent server added since (job wake-ups)"]
  DB[("SQLite data/resonance.sqlite<br/>accounts · passkeys · threads · audit ·<br/>datasets · artifacts · dashboards + versions ·<br/>reports + versions · memories · feedback · agent_runs · exports")]
  UP[("data/uploads/<br/>shield-checked files")]
  AR[("data/artifacts/<br/>layer and chart tables, small cells blanked;<br/>driver model, channel plans")]
  EXF[("data/exports/<br/>target lists (XLSX), report PDFs and decks")]
  PR["Report export (in the web server)<br/>headless Chrome (playwright-core) prints<br/>/reports/[id]/print with a 5-min pass;<br/>figure pictures → pptxgenjs deck"]
  BRW["Access inspector's browser (in the web server)<br/>headless Chrome per conversation · public sites only ·<br/>a screenshot per step + a WebM recording ·<br/>hand-off: a visible window on this machine"]
  BRF[("data/browser/<br/>sessions: steps, screenshots, recordings")]
  WEB["Public payer sites<br/>(Texas Vendor Drug Program formulary…)"]:::ext
  M["mda dev :2024<br/>LangGraph server · graph resonance<br/>lead + 8 specialists<br/>async graphs: resonance--region-scanner (+ general-purpose)<br/>trusted scripts: profile, drivers (GBM + SHAP), channels"]
  WB["workspace bridge 127.0.0.1:2025<br/>PHI shield /scan · LabelGuard /label-check · catalog ·<br/>sandbox ls / preview / file ·<br/>map shapes + drive times /geo"]
  CACHE[("data/cache/public<br/>public data, cached")]
  LLM["Anthropic"]:::ext
  SB["LangSmith sandbox<br/>per thread, cloned from the setup.sh recipe<br/>egress: package registries only"]:::ext
  LS["LangSmith<br/>traces + rating feedback"]:::ext
  CK["CopilotKit Intelligence<br/>(optional runner)"]:::ext
  OFM["OpenFreeMap tiles"]:::ext
  PUB["CDC PLACES · Census ACS · CMS Part D ·<br/>HRSA HPSA · CDC SVI · Census geography"]:::ext
  SHP["Census cartographic boundaries<br/>CDC PLACES (county)"]:::ext
  VAL["Valhalla (FOSSGIS, OSM)<br/>drive-time areas and times"]:::ext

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
  A -->|"owner-checked: sandbox name from thread state<br/>or its MDA binding"| WB
  A -->|"geometry, drive times, label checks"| WB
  A -->|"ratings as feedback on the run's trace"| LS
  A --> AR
  HR --> DB
  HR -->|"LangGraph API"| M
  M --> LLM
  M -->|"files, execute, streamed runs"| SB
  M -->|"fetch in the agent process, then upload into the sandbox"| PUB
  M --> CACHE
  M -->|"data-room files, profiles, mappings"| IA
  M -->|"publish layers, charts, drafts, models and plans,<br/>save dashboards, reports and exports, audit LabelGuard and focus decisions"| IA
  IA --> DB
  IA --> UP
  IA --> AR
  IA --> EXF
  A --> EXF
  A --> BRF
  IA -->|"open, click, fill, read, hand off, close"| BRW
  BRW --> BRF
  BRW --> WEB
  A -->|"jobs: each job's thread, the lead's status and messages"| M
  A --> PR
  IA --> PR
  PR -->|"print page + its reads, with the pass"| A
  PR --> EXF
  WB --> SB
  WB --> SHP
  WB --> VAL
  WB --> CACHE
  M -.-> LS

  BR["MDA hosted browser (LangSmith)<br/>its sandbox can't reach the web for this org;<br/>swaps in for the local one with an egress exemption"]:::planned
  MORE["NPPES, Open Payments, Overture<br/>(after v1.0)"]:::planned
  M -.-> BR
  M -.-> MORE
```

## Processes

| Process | Port | Started by | What it is |
|---|---|---|---|
| Agent server | 2024 | `make agent` (`mda dev`, MDA 0.11.6 via uvx) | An ordinary LangGraph server MDA compiles and runs from `agent/` (a copy in `agent/.mda/dev/`) |
| Web app | 3000 | `make web` (`next dev`) | React UI **and** the CopilotKit runtime (a library in the API route); also the headless Chrome for report exports and the access inspector's browser |
| Workspace bridge | 2025 (127.0.0.1) | `make bridge` (uvicorn) | The PHI shield for uploads, the public-data catalog, read-only access to a thread's sandbox, and map geometry and drive times |

`make dev` starts all three (`Procfile`, via honcho).

## Who can see what

- Every page but `/login` and `/signup` needs a session (proxy redirect, then
  a server-side check). Every API route answers 401 without one.
- A conversation belongs to the user whose first run claimed it. Run, connect,
  stop and annotate on someone else's thread answer **404**, and the attempt
  is audited. So do its workspace index, previews and downloads.
- Datasets belong to their uploader: someone else's answers 404. So do
  artifacts (map layers, charts): the agent publishes them as the run's user,
  into that user's conversation only, and `/api/artifacts/[id]` serves the
  owner. Dashboards too: one per conversation, saved only into the owner's
  conversation, and a tile can only show that user's charts and features.
- Reports belong to their conversation's owner: saved only into the owner's
  conversation, with figures that can only show that user's artifacts. The
  export's headless browser has no session: it carries a pass signed with the
  app secret for one report and one user, valid five minutes, which the print
  page and its two data reads (that user's artifacts, a state's shapes)
  accept and nothing else does.
- Map geometry and drive times are public data, but served to signed-in users
  only, through the bridge, and cached (Census files once; each Valhalla
  question once).
- The user id the agent sees comes from the session, never from the browser:
  the route deletes any client copy of the run headers and stamps its own. The
  agent reaches the data room only as that user (internal token + stamped id).
- The bridge binds 127.0.0.1 and wants the internal token; the sandbox name it
  reads comes from the thread's server-side state (or, before the state names
  it, MDA's sandbox binding in the thread's metadata), never the browser, and
  paths are confined to `/workspace`.
- Patient identifiers never get stored: blocked files keep only the shield's
  report; redacted files are stored redacted.
- Background jobs are served only for a conversation its owner holds, and only
  the jobs its lead started; job progress the agent pushes stays with the
  conversation that first reported it.
- The access inspector's browser goes to public addresses only (no localhost,
  no private networks, checked on every request). Its sessions, screenshots
  and recordings belong to the conversation's owner. A hand-off window opens on
  the machine running the web app (local only) and is not recorded.

## Where secrets live

One `.env` at the repo root (gitignored); `agent/.env` and `web/.env.local` are
symlinks to it, and `make bridge` reads it with `--env-file`. Model keys are
read by the agent process (and the bridge, for the shield's classifier).
