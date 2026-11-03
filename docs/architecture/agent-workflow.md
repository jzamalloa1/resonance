# Agent workflow

The orchestrator (lead), its middleware, the tools it can call, its subagents
and skills. Solid = in the code today; **dashed = planned** (phase in the
label). Tool names are the real ones the model sees.

_Last updated: 2026-11-02 — Phase 2 (data room, public data, specialists, workspace index)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef tool fill:#151826,stroke:#3b82f6,color:#e8eaf2
  classDef sub fill:#1a1430,stroke:#8b5cf6,color:#e8eaf2
  classDef gate fill:#2a1a10,stroke:#f59e0b,color:#e8eaf2

  IN["Run input<br/>messages + context.resonance<br/>user_id, depth, provider"]
  F["Factory agent(runtime)<br/>called by MDA on every run<br/>same graph shape every time"]
  MW["Author middleware, outermost first<br/>RunContext · CopilotKit · TodoList · CanvasState · ToolErrors ·<br/>Workspace · ProviderPrompt · FriendlyError · ModelCallLimit · ProviderSwitch"]
  TAIL["deepagents tail (added by MDA)<br/>skills, prompt caching, memory, HITL per call"]
  L["Lead: resonance<br/>Deep = claude-opus-5-5 · Quick = claude-sonnet-5-5<br/>prompt = instructions.md + provider delta"]

  IN --> F --> MW --> TAIL --> L

  subgraph BUILTIN["Built-in tools (deepagents + MDA)"]
    T1["write_todos"]:::tool
    T2["ls · read_file · write_file · edit_file · glob · grep"]:::tool
    T3["execute (LangSmith sandbox)"]:::tool
    T4["task → sync subagent"]:::tool
    T5["start / check / update / cancel / list_async_task"]:::tool
  end

  subgraph OURS["Resonance tools"]
    P1["fetch_health_burden · fetch_demographics<br/>fetch_prescribers · fetch_access<br/>public data in the agent process → CSV in /workspace/data/public"]:::tool
    D1["list_datasets · load_datasets · profile_dataset<br/>data room → /workspace/attachments (internal API)"]:::tool
    D2["confirm_schema_mapping<br/>pauses for approve / edit / reject"]:::gate
    D3["record_themes → themes state"]:::tool
  end

  L --> T1 & T2 & T3 & T4 & T5
  L --> P1 & D1 & D2 & D3

  subgraph SUBS["Specialists (worker model, no streaming, own middleware copy)"]
    S1["epidemiologist<br/>fetch_health_burden, fetch_demographics"]:::sub
    S2["hcp-scout<br/>fetch_prescribers"]:::sub
    S3["access-analyst<br/>fetch_access, fetch_prescribers"]:::sub
    S4["data-steward<br/>data-room tools + confirm_schema_mapping (HITL)"]:::sub
    S5["insights-miner<br/>list/load_datasets, record_themes · no execute"]:::sub
    GP["general-purpose"]:::sub
  end
  T4 --> S1 & S2 & S3 & S4 & S5 & GP
  T5 --> AGP["resonance--general-purpose<br/>own graph and thread, wakes the lead"]:::sub

  SK[["Skills (/skills/, lead + every specialist)<br/>resonance-method · public-health-data · pharma-compliance"]]
  SK -.-> L
  SK -.-> SUBS

  EV["Live events (AG-UI CUSTOM, keyed by tool call,<br/>and by delegation inside a subagent)<br/>resonance.progress · resonance.console · resonance.workspace"]
  P1 --> EV
  D1 --> EV
  T3 --> EV

  subgraph PLANNED["Planned"]
    direction TB
    Q1["outcomes-analyst, writer (Phase 6-7)<br/>region-scanner async, access-inspector browser (Phase 8)"]:::planned
    Q2["publish_layer, set_map_view, set_weights, propose_focus_areas,<br/>update_dashboard, write_report, render_chart, export_target_list (Phase 3-7)"]:::planned
    Q3["Skills: driver-modeling, outreach-playbook, cartography, outreach-plan-memo"]:::planned
    Q4["Middleware: AppContext, LabelGuard, StateStreaming, WriteBeforeExecute"]:::planned
  end
  L -.-> Q1 & Q2
  Q3 -.-> L
  Q4 -.-> MW
```

## Per-run choices (the factory)

| Context key | Set by | Effect |
|---|---|---|
| `user_id` | the route, from the session | thread owner; the only user whose data room the tools can reach |
| `depth` | the user's Quick/Deep toggle, validated by the route | lead model: Sonnet 5.5 (quick) or Opus 5.5 (deep) |
| `provider` | the conversation, pinned server-side | ProviderSwitch swaps every call to that provider — only if it is in `ENABLED_PROVIDERS` (Anthropic only, for now) |

The factory never changes nodes or subagents per run — MDA also calls it for
schema lookups and state reads, with no context. deepagents invokes a
subagent's graph **without** the run's context, so `RunContextMiddleware`
carries the lead's block into subagents in a ContextVar (their tools and model
calls inherit it).

## Middleware order, and why

| # | Middleware | Why there |
|---|---|---|
| 0 | `RunContextMiddleware` | around every tool call (incl. `task`), so subagents see who the run is for |
| 1 | `CopilotKitMiddleware` | shared state and frontend tools before anything inspects the request |
| 2 | `TodoListMiddleware` | `write_todos` + `todos` state; neither MDA nor deepagents adds it |
| 3 | `CanvasStateMiddleware` | declares `themes` (and later the map, weights, dashboard) in state |
| 4 | `ToolErrorMiddleware` | a tool's exception becomes its error result, not a dead run; interrupts pass through |
| 5 | `WorkspaceMiddleware` | after file-touching calls: re-list `/workspace`, attribute changes, `workspace` state + events; brackets `execute` for the Console |
| 6 | `ProviderPromptMiddleware` | appends the provider's steering block |
| 7 | `FriendlyErrorMiddleware` | outside the model call, so provider failures become a readable message |
| 8 | `ModelCallLimitMiddleware` | the run ceiling (MDA removed its own) |
| 9 | `ProviderSwitchMiddleware` | innermost of ours: the conversation's provider per call |

Each specialist gets its own copy of CanvasState, ToolErrors, Workspace (named
for it, so files are attributed to it), ProviderPrompt, FriendlyError and
ProviderSwitch (worker role); the insights miner adds `ToolAccessMiddleware`
to take `execute` away.

## State keys

| Key | Written by | Read by |
|---|---|---|
| `todos` | `write_todos` | Plan tab |
| `workspace` | WorkspaceMiddleware (merge reducer: newest file, then exact claim) | Workspace tab; the bridge (sandbox name) |
| `themes` | `record_themes` | theme cards in the chat |
| `async_tasks` | MDA's async subagents | (jobs tray, Phase 8) |

## Trusted vs model-written code

Fetch tools and `profile_dataset` run fixed code (the agent process, or
`agent/trusted/profile.py` in the sandbox, streamed to the Console) and need
no approval. Model-written code runs through `execute`. The only approval in
Phase 2 is the schema mapping, which the user can edit before it is saved.
