# Query lifecycle: from a question to an answer

One message, end to end, as the code runs it today. The planned steps (data
tools, layers, approvals, Run Theater events) are listed under the diagram.

_Last updated: 2026-11-01 — Phase 1 (platform shell)._

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant Chat as Chat dock (browser)
  participant Route as /api/copilotkit (Next)
  participant DB as SQLite
  participant Agent as ResonanceAgent (Next)
  participant MDA as mda dev :2024
  participant Lead as Lead agent (factory + middleware)
  participant LLM as Claude / GPT

  User->>Chat: types a question
  Chat->>Route: POST /agent/resonance/run (AG-UI RunAgentInput)
  Route->>Route: user from the Better Auth session (401 without one)
  Route->>DB: claim the thread for this user, or 404 if it's someone else's
  Route->>DB: audit thread.create / thread.run
  Route->>Route: keep the thread's provider, validate depth, stamp headers
  Route->>Agent: HistoryRunner hands the run to a per-request clone
  Agent->>Agent: strip re-inserted subagent messages and usage from the input
  Agent->>MDA: runs.stream(thread, input, context.resonance)
  MDA->>Lead: factory(runtime) picks the model, builds the middleware
  loop until the lead answers
    Lead->>LLM: model call (provider prompt, ceiling, provider switch)
    LLM-->>Lead: tokens, tool calls
    Lead->>Lead: tools (write_todos, files, execute, task, async tasks)
  end
  MDA-->>Agent: LangGraph events
  Agent-->>Route: AG-UI events (text, tool calls, state, RAW, usage per call)
  Route-->>Chat: SSE stream
  Chat-->>User: streamed answer, Mission Control live
  Route->>DB: on run end, save the final messages + state snapshot
```

Reopening `/explore/<thread>` later: `connect` replays from memory if this
server still holds the thread, else from the saved snapshot (the only copy
with subagent work and reasoning), plus any approval still pending on the
agent server.

## Coming in later phases

1. Data tools fetch public data **in the agent process** (the sandbox can reach
   package registries only), upload the raw files into the conversation's
   sandbox, and return summaries only (Phase 2).
2. `publish_layer` stores a map layer as an artifact and writes its id into
   `map` state; the browser fetches it, owner-checked (Phase 3).
3. Gated tools pause the run per call for approval cards (Phase 2-6).
4. Progress and console lines stream as AG-UI `CUSTOM` events into Mission
   Control. The browser side listens already (`resonance.progress` in
   `useRun`); tools start emitting them in Phase 2.
5. Background jobs (`start_async_task`) run on their own threads; when one
   finishes, MDA starts a run on the conversation's thread by itself. The web
   server watches the thread (`GET /threads/{id}/stream`) and refreshes the
   chat (Phase 8).
