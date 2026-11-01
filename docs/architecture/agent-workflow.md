# Agent workflow

The orchestrator (lead), its middleware, the tools it can call, its subagents
and skills. Solid = in the code today; **dashed = planned** (phase in the
label). Tool names are the real ones the model sees.

_Last updated: 2026-11-01 — Phase 1 (platform shell; no agent changes — the user id in `context.resonance` now comes from a real session)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6
  classDef tool fill:#151826,stroke:#3b82f6,color:#e8eaf2
  classDef sub fill:#1a1430,stroke:#8b5cf6,color:#e8eaf2

  IN["Run input<br/>messages + context.resonance<br/>user_id, depth, provider"]
  F["Factory agent(runtime)<br/>called by MDA on every run<br/>same graph shape every time"]
  MW["Author middleware, outermost first<br/>1 CopilotKit · 2 TodoList · 3 ProviderPrompt<br/>4 FriendlyError · 5 ModelCallLimit · 6 ProviderSwitch"]
  TAIL["deepagents tail (added by MDA)<br/>skills, prompt caching, memory, approvals"]
  L["Lead: resonance<br/>Deep = claude-opus-5-5 · Quick = claude-sonnet-5-5<br/>prompt = instructions.md + provider delta"]

  IN --> F --> MW --> TAIL --> L

  subgraph BUILTIN["Built-in tools (deepagents + MDA)"]
    T1["write_todos<br/>plan board"]:::tool
    T2["ls · read_file · write_file<br/>edit_file · glob · grep"]:::tool
    T3["execute<br/>LangSmith sandbox"]:::tool
    T4["task<br/>sync subagent"]:::tool
    T5["start_async_task · check_async_task<br/>update_async_task · cancel_async_task<br/>list_async_tasks"]:::tool
  end
  L --> T1 & T2 & T3 & T4 & T5
  T4 --> GP["general-purpose<br/>inline, same run"]:::sub
  T5 --> AGP["resonance--general-purpose<br/>own graph and thread, background,<br/>wakes the lead when done"]:::sub

  subgraph PLANNED["Planned"]
    direction TB
    P1["Subagents: data-steward, insights-miner, epidemiologist,<br/>hcp-scout, access-analyst, outcomes-analyst, writer (Phase 2-7)"]:::planned
    P2["Async: region-scanner (Phase 8)<br/>Browser: access-inspector (Phase 8)"]:::planned
    P3["UI/state tools: publish_layer, set_map_view, set_weights,<br/>confirm_schema_mapping, propose_focus_areas, update_dashboard,<br/>write_report, render_chart, export_target_list (Phase 2-7)"]:::planned
    P4["Skills: resonance-method, public-health-data, driver-modeling,<br/>outreach-playbook, pharma-compliance, cartography, outreach-plan-memo"]:::planned
    P5["Middleware: PHIShield, Attachments, AppContext, LabelGuard,<br/>StateStreaming, WorkspaceIndex, LiveConsole, WriteBeforeExecute, HITL per call"]:::planned
  end
  L -.-> P1 & P2 & P3
  P4 -.-> L
  P5 -.-> MW
```

## Per-run choices (the factory)

| Context key | Set by | Effect |
|---|---|---|
| `user_id` | the route, from the session | thread owner; memories (Phase 5) |
| `depth` | the user's Quick/Deep toggle, validated by the route | lead model: Sonnet 5.5 (quick) or Opus 5.5 (deep) |
| `provider` | the conversation, pinned server-side | ProviderSwitch swaps every call to that provider — only if it is in `ENABLED_PROVIDERS` (Anthropic only, for now; OpenAI is off) |

The factory never changes nodes or subagents per run — MDA also calls it for
schema lookups and state reads, with no context.

## Middleware order, and why

| # | Middleware | Why there |
|---|---|---|
| 1 | `CopilotKitMiddleware` | shared state and frontend tools before anything inspects the request |
| 2 | `TodoListMiddleware` | `write_todos` + `todos` state; neither MDA nor deepagents adds it |
| 3 | `ProviderPromptMiddleware` | appends the provider's steering block to the system prompt |
| 4 | `FriendlyErrorMiddleware` | outside the model call, so provider failures become a readable message |
| 5 | `ModelCallLimitMiddleware` | the run ceiling (MDA removed its own recursion limit) |
| 6 | `ProviderSwitchMiddleware` | innermost of ours: the conversation's provider per call |
