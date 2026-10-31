# UI workflow

Pages, providers, hooks and how data flows from the agent stream into the
screen. Solid = in the code today; **dashed = planned** (phase in the label).

_Last updated: 2026-10-31 — Phase 0 (scaffold)._

```mermaid
flowchart TB
  classDef planned stroke-dasharray: 5 5,color:#8a90a6

  P["app/page.tsx<br/>Suspense boundary (Cache Components)"]
  S["ChatShell<br/>Quick/Deep toggle"]
  AP["AgentProvider<br/>CopilotKit runtimeUrl=/api/copilotkit<br/>headers() = depth per request"]
  C["CopilotChat agentId=resonance"]
  RT["/api/copilotkit route<br/>classify by last segments, close /threads on local,<br/>stamp x-resonance-user, depth, provider"]
  RUN["Runner<br/>InMemory (local) or Intelligence"]
  AG["ResonanceAgent<br/>trackers, keyed resume, rewind,<br/>everything as context"]

  P --> S --> AP --> C
  C -->|"AG-UI run / connect"| RT --> RUN --> AG
  AG -->|"events: text, tool calls, state,<br/>RAW, CUSTOM, reasoning"| RUN --> C

  subgraph PLANNED["Planned screens and panels"]
    direction TB
    X["Explore: map stage, Layers and Weights, Inspector,<br/>Focus board, Themes, chat dock (Phase 1-6)"]:::planned
    MC["Mission Control: Graph, Lanes, Plan, Workspace,<br/>Console, Reasoning (Phase 1-2)"]:::planned
    D["Data room, Dashboards, Reports, Memories,<br/>Feedback, Audit, How it works (Phase 2-8)"]:::planned
  end
  AG -.->|"useAgent: messages + state + RAW usage"| MC
  AG -.-> X
```

## Data flow rules

- **Panels are pure functions of `agent.messages` and `agent.state`**
  (`useAgent` with `OnMessagesChanged`, `OnStateChanged`, `OnRunStatusChanged`),
  never hand-kept event bookkeeping.
- **Rich UI is a tool call or agent state**, so it survives reopening a
  conversation.
- **Approvals render where they belong** (one headless `useInterrupt` publishes
  every open interrupt).
