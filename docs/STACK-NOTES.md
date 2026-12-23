# Stack notes: deltas against the playbook

What we found building Resonance that differs from, or adds to,
[the Workbench's MDA × CopilotKit playbook](https://github.com/jzamalloa1/intelligence-workbench/blob/main/docs/MDA-COPILOTKIT-PLAYBOOK.md)
(verified 2026-10-27 on CopilotKit 1.82.0 and MDA 0.9.5). Every entry is
dated and was checked against installed package source, not docs. Newest first
within each section. **These findings are distilled, with the Workbench's and
T-Minus's, into the complete playbook: [MDA-COPILOTKIT-PLAYBOOK.md](MDA-COPILOTKIT-PLAYBOOK.md).**
This file stays as the dated evidence behind it.

## Versions in use

| Layer | Package | Version |
|---|---|---|
| Agent | `managed-deepagents` (project dep **and** CLI via `uvx`, see Makefile) | 0.11.6 |
| | `deepagents` / `copilotkit` (Python) / `ag-ui-langgraph` | 0.7.54 / 0.1.97 / 0.1.0 |
| | `langchain` / `langchain-core` / `langgraph` / `langsmith` | 1.7.1 / 1.9.6 / 1.3.5 / 0.18.2 |
| | `langchain-anthropic` / `langchain-openai` | 1.9.1 / 1.7.4 |
| | `mda dev` server | langgraph-api 0.21.0rc2 on a Go core (MDA's pin); resolves the agent's packages itself, not from our lock |
| | `pandas` / `pyarrow` / `openpyxl` / `pypdf` (agent process, bridge) | 3.1.1 / 26.0.1 / 3.1.5 / 7.0.0 |
| Bridge | `fastapi` / `uvicorn` | 0.162.2 / 0.54.0 |
| | `shapely` (GEOS 3.14) / `pyshp` (map shapes, no GDAL) | 2.2.0 / 3.1.7 |
| Dev | `fpdf2` (demo-pack PDF) | 2.9.0 |
| Sandbox | Python 3.14.4 + pandas, pyarrow, duckdb, scipy, scikit-learn, statsmodels, shap, geopandas, h3, python-pptx | via `sandbox/setup.sh` |
| | Python / uv | 3.14.8 / 0.13.4 |
| Web | `@copilotkit/react-core`, `runtime` | 1.93.1 (exact) |
| | `@ag-ui/langgraph` / `client`, `core` | 0.0.46 / 1.0.5 (exact; the runtime's pins) |
| | `next` / `react` / `typescript` | 16.5.3 / 19.3.1 / 7.0.2 |
| | `maplibre-gl` / `zod` / `mermaid` | 5.24.2 / 3.25.76 / 11.17.2 |
| | `echarts` / `react-grid-layout` | 6.1.0 / 2.3.0 |
| | `better-auth` + `@better-auth/passkey` / `auth` (CLI) | 1.7.31 / 1.7.31 |
| | `better-sqlite3` / `drizzle-orm` / `drizzle-kit` | 13.0.3 / 0.45.4 / 0.31.11 |
| | `@xyflow/react` / `motion` / `radix-ui` / `cmdk` / `sonner` | 12.12.0 / 14.9.0 / 1.8.1 / 1.1.1 / 2.0.8 |
| | `tailwindcss` / `@biomejs/biome` | 4 / 2.4.2 |

## CopilotKit

- **2026-12-22 — the area brief: a page target (`GenerativeUISurface`).**
  A brief on an area goes to the map panel's Area tab (```` ```a2ui
  target=area-brief ````), not the chat. The model learns the target from
  `catalog.md` (we send no context); an always-mounted watcher registers it
  (so its component list holds while the tab is closed) and opens the tab
  while a brief streams in a live run; the reply gets a link to it. Checked
  with a stubbed stream (18/18: opens mid-stream, newest brief wins, AreaTable
  refused, folds) and two live Quick turns (23 s and 10 s, both rebuilt on a
  reopen). The first live turn called a tool named `a2ui` once; the rule now
  says there is none (playbook §7.6). Also fixed: percentiles read "52th".
  After the user tried it in a conversation with no map (bob, empty data
  room): a click on the bare map now says there is nothing to select, the map
  context says nothing is mapped (the agent offers to map a state instead of
  "click an area"), the panel's demo button loads the pack when it's missing,
  and the agent points to that button rather than asking for uploads. Stub
  7/7, live 6/6.
- **2026-12-22 — 1.93.1 (from 1.93.0).** Pins unchanged (`@ag-ui/*` 1.0.5,
  `@ag-ui/langgraph` 0.0.46, though `@ag-ui/client` 1.0.6 and
  `@ag-ui/langgraph` 0.0.50 are out). The source maps show five changed files
  in `core` (intelligence-agent, memory, threads, join-token refresh, the
  Phoenix observable) and one in `react-core` (`use-memories`): Intelligence's
  realtime reconnects only. The runtime's sources and the in-memory runner
  are byte-identical. `make live-check` 9/9.
- **2026-12-18 — 1.93.0 (from 1.92.1), and security patches under the
  runtime.** Pins unchanged. 1.93.0 only changes the MCP Apps widget sandbox
  (GHSA-5j2v-2w22-xrm3, medium: the relay accepted messages from any document
  in the widget frame and sent host messages with target origin `*`, so a page
  the widget navigated to could call MCP tools with the user's session; the
  sandbox CSP now blocks what `_meta.ui.csp` doesn't list). Resonance has no
  MCP Apps. The runner and the chat are unchanged; the v1 provider still
  registers `CoAgentStateRenderBridge`, so `NoStateRenders` stays. In range:
  hono 4.13.24 → 4.13.27 (five advisories of 12-12 and 12-14: TrieRouter
  middleware bypasses, `app.mount()` with `/*`, `validator()` with a
  multi-type `Content-Type`), ws 8.23.1 → 8.23.3 (two DoS of 12-09; two more
  published 12-18 are fixed in 8.23.4, which shipped later that day and went
  into v1.0.7), semver
  6.3.1 → 6.3.2 (ReDoS), @hono/node-server 1.19.20. `npm audit` is back to the
  38 known entries. `make live-check` 9/9.
- **2026-12-12 — 1.92.1 (from 1.92.0).** Pins unchanged. A security fix: the
  built-in agent's state-delta normalizer drops operations whose `path` or
  `from` reaches a prototype (`__proto__`, `constructor/prototype`); our
  LangGraph path doesn't go through it. `/connect` passes the client's
  `lastSeenEventId` to `AgentRunner.connect` (optional; HistoryRunner ignores
  it) and Intelligence gets `connectReplayRunLimit`; the in-memory runner is
  unchanged. A `render_ui` call whose every operation was rejected now reports
  `status: "error"` with the rejections (the A2UI function-call path, not our
  markdown transport). React: a message sent while the chat waits (an in-flight
  run, a pending connection, an earlier submission) shows at once below the
  conversation, through the `userMessage` slot, until it is sent; the input no
  longer drops characters in fast bursts. Live: `make live-check` passes.
  - **Found while testing it, and the same on 1.92.0, then fixed (2026-12-12):**
    a message sent while a code approval waited was lost. On 1.92.0 it
    appeared and then vanished after Approve; on 1.92.1 it showed as queued and
    then vanished. A traced run showed why: the run that asked for approval had
    ended (paused on its interrupt), so CopilotChat sent the message at once;
    the AG-UI client refused the run ("Thread has 1 pending interrupt(s) not
    addressed by resume", from `agent.pendingInterrupts`); the message stayed
    in the list, rode along on the Approve resume, and the resume's snapshot
    replaced it. CopilotChat counts an in-flight run as something to wait for,
    not an open interrupt. Fix: `DictationInput` checks
    `agent.pendingInterrupts` at send time and holds the message as a "Queued"
    pill inside the input slot (the input overlay is `pointer-events-none`;
    the pills opt back in, and the overlay's measured height pads the
    conversation so they don't cover the card); `ChatDock` sends held
    messages one per run once nothing is open and nothing runs, and its ⌘K and
    link path holds the same way (it ignored a prompt during a run before).
    Live: two queued, one removed with its ×, Approve → only the other sent, as
    its own run after the resume, and answered; on a phone in light theme too.
    `make live-check` gained this case. Also fixed: the approval card listed a
    script twice (duplicate React key) when its command named it twice.
  - Also found, not new, then fixed (2026-12-12): in a fresh conversation
    whose first sandbox use is a subagent that then waits for approval, the
    card couldn't preview the script (`/api/workspace/<id>/file` → 404 "no
    sandbox yet"): the lead's `workspace` state gets the sandbox name only when
    the subagent's task returns. MDA's binding in the thread's metadata
    (`ls_mda_sandbox_binding`: `{v: 1, sandboxes: {<name>: {id, bound_at}}}`,
    written when the sandbox boots) already names it; on live threads its key
    matched the state's name every time both existed. `workspaceIndex` now
    falls back to it (one bound sandbox only; several would be per-user mounts
    and ambiguous). Live: the card showed the script's source, no 404s.
- **2026-12-11 — 1.92.0 (from 1.91.0).** `@ag-ui/*` pins unchanged (langgraph
  0.0.46, client/core 1.0.5), and none of the runtime's, react-core's, core's
  or shared's other dependencies moved. Its one breaking change, a security
  fix: `cors: { credentials: true }` without `cors.origin` now sends no CORS
  headers (it reflected every request's origin with credentials). Resonance
  sets no `cors`; the runtime is same-origin. Diffed the runtime's source maps:
  the in-memory runner is unchanged, so HistoryRunner needs nothing;
  `GenerativeUIMiddleware` follows which tool calls have results from the
  events instead of copying the conversation on every event (`runNext`, not
  `runNextWithState`); `BuiltInAgent` stops keeping each step's request body;
  channels load lazily (Workers). React: the virtualized chat keeps unmeasured
  rows stable, so sending no longer jumps up the history first (we use the
  stock list); tool-hook dependency comparison no longer overflows the stack on
  cyclic values; the drop zone opens only for file drags;
  `completePartialMarkdown` stops adding closers to complete text (`snake_case`,
  `2 * 3`, `arr[0]`). Live: a catalog card over the markdown transport
  rendered, a follow-up turn answered with the card still in place, and
  `make live-check` passes.
- **2026-12-07 — Security patches under the runtime, inside its ranges.**
  `npm update hono @hono/node-server ws cross-spawn`: hono 4.13.14 → 4.13.24
  (a `mount()` path that skipped middleware, and four more), ws 8.22.0 →
  8.23.1 (memory exhaustion through automatic pongs), cross-spawn 7.0.6 →
  7.1.2 (command injection, Windows only), @hono/node-server 1.19.17 →
  1.19.19. All were published in November; the 12-05 pass took only MapLibre
  and DOMPurify and missed them. `npm audit` went from 41 to 38, with no
  critical left. What remains has no fix inside its parent's range: zod 3
  (below), undici 5 and `@fastify/busboy` 2, graphql-scalars, `serveStatic`
  in @hono/node-server (fixed in 2.x; unused here), image-size under
  pptxgenjs (it measures images we render), KaTeX under mermaid, and an
  esbuild dev-server issue under drizzle-kit (a dev tool). `make check` and
  `make live-check` pass after a web restart.
- **2026-12-05 — 1.91.0 (from 1.90.2).** `@ag-ui/*` pins unchanged (langgraph
  0.0.46, client/core 1.0.5). Diffed the source maps of runtime, core and
  react-core: the in-memory runner and the chat are unchanged (`NoStateRenders`
  still needed, and the offline runner repro still replays both branches of
  a rewind, so `HistoryRunner` keeps dropping that snapshot pair); the
  runtime's changes are Intelligence-only (paged
  `GET /threads/:id/messages`, the Node 22 socket retry).
  - **`defaultWebMCPTools`** (core config, provider prop; off by default)
    registers every frontend tool with a handler and a description with
    WebMCP, so any WebMCP-aware browser agent on the page can call it,
    `agentId`-scoped ones included; HITL and render-only tools never are. A
    tool's own `webmcp` wins. The React provider now starts and stops its
    registrations with its lifecycle (`deferWebMCP`, `startWebMCP`). We set
    neither, and none of our tools sets `webmcp`.
  - **`reconcilePendingResults` keeps `TOOL_CALL_RESULT` metadata.** The
    adapter (0.0.46) emits no metadata on tool results, and none of our code
    reads tool-message metadata: no effect.
  - Checks: `make check` and `make build` pass; one `@ag-ui` copy. Live
    (`make live-check`, Quick): sandbox write and read-back through
    data-steward, Regenerate (6 → 6 rows, two prompts, one branch), data room
    and back (3 CopilotKit requests in 15 s, no loop), map and attribution, no
    page errors.

- **2026-11-27 — 1.90.2 (from 1.89.0).** `@ag-ui/*` pins unchanged.
  - **Reopening a rewound conversation showed both branches.** 1.90.1's
    `InMemoryAgentRunner` merges each run's messages into a retained history
    and ends a reconnect replay with it (an empty `MESSAGES_SNAPSHOT`, then the
    merged list, before the last `RUN_FINISHED`). Its merge keeps the stored
    copy of a message the client edited unless the agent emitted events for
    it, and keeps turns the client stopped sending. A script on the real
    runner with a scripted agent (u1 → a1, u2 → a2, u2 edited → a2b), then a
    connect: 1.89.0 replays `u1,a1,u2(edited),a2b`; 1.90.2 replays
    `u1,a1,u2(old),a2,a2b`. `HistoryRunner.connect` now drops that pair
    (`RetainedSnapshotFilter`); `verify:routes` runs the same sequence through
    `HistoryRunner` and fails without it.
  - **`KeepChatSurfaces` removed.** 1.90's markdown source calls
    `manager.forgetSurface` for a fence that's gone (dispose, and clear its
    deleted mark) instead of ingesting a create + delete, so the restore can
    build it again. Without the shim: chat → Memories → chat and A → B → A on
    the 80-message conversation, no "couldn't be shown", no
    `[generativeUI]` errors.
  - `NoStateRenders` stays (`getStateByRun` still deep-copies, the row memo
    still compares JSON). Channels 0.13 share our `@ag-ui/*` copy.
  - Seen while probing, not new: an ECharts Sankey throws
    `Cannot read properties of null (reading '0')` (zrender `copy` in
    `SankeyView._updateViewCoordSys`) during navigation; nothing breaks.

- **2026-11-19 — 1.89.0 (from 1.85.0).** Read in source (1.86–1.89, and
  `@ag-ui/langgraph` 0.0.44 → 0.0.46, `client`/`core` 1.0.2 → 1.0.5 from their
  source maps), then checked live.
  - **The chat virtualizer keys rows by message id (1.88, #8188).** Our
    `messageView.children` all-rows override is removed. Probe: reopen the
    80-message Texas/Florida conversation (first open, revisit, back
    navigation), wheel-scroll it top to bottom, compare row boxes: no rows
    drawn over each other (the same pair touches by 2 px, a toolbar margin,
    invisible). A script must scroll with the mouse wheel: the list stays
    pinned to the bottom and undoes a `scrollTop` a script writes.
  - **Still needed:** `NoStateRenders` (`getStateByRun` still
    `JSON.parse(JSON.stringify(state))` per message, the row memo still
    compares JSON) and `KeepChatSurfaces` (the markdown source still ingests an
    empty `createSurface` + `deleteSurface` for a vanished fence, the manager
    still refuses a deleted surface id; `manager.ingest` unchanged).
  - **Adapter 0.0.46:** the stock adapter still names a Command tool's late
    start `null`, so patch (b) stays; extended to LangChain-serialized
    ToolMessages (`{lc, kwargs}`), which 0.0.46 now reads, with a new
    `verify-adapter` case. Late starts now hang on the assistant message that
    made the call (`toolCallOwners`); `RUN_STARTED` carries `protocolVersion`
    ("1.0" live); interrupts read LangGraph's `response_schema`.
  - **Second `@ag-ui/*` copy:** `@copilotkit/channels-*` 0.12 nest
    `client`/`core` 1.0.2. The runtime reaches them only by a dynamic import
    when Managed Channels are on. `npm ls` still exits 0 with two copies, so
    the `make check` line that printed "one copy" from its exit code now
    counts versions outside the channels packages.
  - **Thread naming (1.88, breaking):** Intelligence's `generateThreadNames`
    no longer runs a clone of the agent (it did, up to three times per new
    thread, with our LangGraph agent's server tools); the title is the first
    user message. We keep our own titles, so the default is fine.
  - The generated A2UI catalog prompt is unchanged (`genui:check`); 1.87's A2UI
    1.0 rendering is for the A2UI middleware path. Live: a Deep run delegated to
    the writer and rendered a card ($0.27); a Quick follow-up continued it.
  - The input's compact one-row layout right after sending (placeholder
    wrapping) is the same code in 1.85: not new.

- **2026-11-08 — 1.85.0 (from 1.83.0).** The AG-UI pins are unchanged
  (`client`/`core` 1.0.2, `@ag-ui/langgraph` 0.0.44), so the adapter patches
  and `verify-adapter` carry over. **1.84.0 is breaking for generative UI:**
  every A2UI operation must say `"version":"1.0"`; the pre-release `"v1.0"`
  our catalog taught is rejected per operation ("unsupported version"), and
  the surface never renders. `make generated` rewrote `agent/genui/catalog.md`
  from 1.85's guideline (also longer: calculators by default, "answer first",
  closing-brace rules). Replies saved before the upgrade still hold `"v1.0"`:
  `historyEvents` rewrites them when a conversation is reopened, and
  `GenerativeUIPromptMiddleware` rewrites them in the lead's own history so it
  never copies the old form. 1.85 moved the engine to
  `@copilotkit/core/generative-ui` (our `/v2/generative-ui` import still
  works) and **still copies state per message** in the v1 `<CopilotKit>`
  bridge, so `NoStateRenders` stays. Checked live: an old conversation
  renders its surfaces, and a new Quick reply on it wrote "1.0" (16 s).
- **2026-11-04 — Native generative UI works in 1.83, under `/v2/generative-ui`**
  (`createGenerativeUI`, `standardUI`, `exportA2UICatalog`,
  `useGenerativeUIFunction`; the provider takes `generativeUI`). We use the
  **markdown transport** with `sendContext: false, includeCatalog: false`:
  the model writes ```a2ui fences and `CopilotChatAssistantMessage` renders
  them itself. The **tool transport** (`render_ui`, validated by the
  runtime's `GenerativeUIMiddleware`) adds a frontend tool and puts its guide
  in run context, which our LangGraph path keeps out of the prompt
  (`state["ag-ui"]["context"]`, below), and a frontend tool ends the graph.
- **2026-11-04 — With `sendContext: false` the backend writes the prompt.**
  The full A2UI catalog export of the standard set is ~210K characters;
  `web/scripts/export-genui.ts` writes a compact listing (types only, shared
  layout props once, a slim cut of components: ~23K characters) plus
  CopilotKit's own `buildGenerativeUIMarkdownGuidelines` to
  `agent/genui/catalog.md`, which the lead's middleware appends to the system
  prompt (static, so cached). `make check` fails if it's stale.
- **2026-11-04 — Agent-side function calls are off in 1.83**
  (`GENERATIVE_UI_AGENT_FUNCTION_CALLS = false` in shared): fences can bind
  app functions to user events (`{"functionCall": …}`), but the agent can't
  call them directly; it drives the app through backend tools as before.
- **2026-11-04 — `standardUI.definitions` is type-only.** At run time the
  components are a `Map` (`ui.components`), and `ui.manifestComponents` is
  exactly what the model sees (props as JSON Schema, events, slots).
  `standardUI.omit([...])` takes names; a component we define with the same
  name (our `Chart`) needs the standard one omitted first.

- **2026-11-03 — `useAgentContext` values reach the graph as
  `state["ag-ui"]["context"]`** (`[{description, value}]`, value a JSON
  string): the 0.0.44 adapter writes them there, and CopilotKitMiddleware
  (Python 0.1.96) doesn't read that key for its prompt note. Our
  `AppContextMiddleware` reads it and appends the map context to the latest
  user message per model call, instead of the system prompt, so the cached
  prefix survives a slider move. Verified by capturing a run request from the
  browser (`resonance.map` item present) and a unit test.
- **2026-11-03 — CopilotKitMiddleware's "App Context" note falls back to the
  whole runtime context** when the run has no CopilotKit context: today that
  is our `{resonance: {user_id, depth, provider}}` block, appended to the
  system prompt. Harmless (stable per conversation), but anything put in
  `context.resonance` lands in the prompt; per-turn UI state goes through
  `useAgentContext` instead.

- **2026-11-02 — Inside `<CopilotChat>`, `useAgent` is a different agent
  instance** from the one the page runs: a custom-event subscription made in a
  tool card hears nothing. Live events are collected once, in
  `LiveRunProvider` (inside the CopilotKit provider), and every panel and card
  reads them from context.
- **2026-11-02 — A non-streaming subagent's tool calls reach the browser only
  when they finish** (@ag-ui/langgraph emits START/ARGS/END from
  `on_tool_end`), so live progress can't be matched to a call the browser
  hasn't seen. Inside a subagent our events also carry `task`, the lead's
  delegation (`task` call) id — the lane, graph node and chat card key on it.
- **2026-11-02 — Approvals use `useInterrupt` on the standard path.** With
  `emitInterruptOutcome: true`, RUN_FINISHED carries AG-UI interrupts whose
  `metadata.langgraph.raw` is deepagents' HITL value `{action_requests,
  review_configs}`; `resolve({decisions})` goes back through
  `buildCommandResumeFromAgui` → `{interrupt_id: decisions}`. Several calls
  needing approval in one model turn arrive as **one** interrupt with several
  action requests (the schema mapper reviews them together). An interrupt
  raised inside a subagent surfaces on the lead's thread and resuming it
  continues the subagent, edited arguments included (verified live).
- **2026-11-02 — `useRenderTool` render props carry `toolCallId`**, so a tool
  card can follow its own `resonance.progress` events.
- **2026-11-02 — A subagent's tool calls never render in the chat** (our
  `transformMessages` drops subagent rows), so whatever a subagent publishes
  for the user is read from state (`themes` under the insights miner's
  delegation card).

- **2026-11-01 — An explicit thread id hides CopilotChat's welcome screen.**
  `CopilotChatView` shows `welcomeScreen` only when `!hasExplicitThreadId`, and
  passing `threadId` to the provider (which we must, for history) makes it
  explicit. The chat dock draws its own welcome above the input
  (`[data-testid="copilot-input-overlay"]` gives the height).
- **2026-11-01 — The input pill hard-codes its colors** (`cpk:bg-white
  cpk:dark:bg-[#303030]`, class `copilotKitInput`); the shadcn-style variables
  don't reach it. globals.css overrides it with `!important`. Everything else
  follows the `[data-copilotkit]` variables (raise specificity above its
  `.dark [data-copilotkit]` rule: we use `html:root [data-copilotkit]`).
- **2026-11-01 — The 1.83 runtime has 20+ endpoints**, matched by *last*
  segments (`fetch-router`): info, transcribe, inspector-*, cpk-debug-events,
  agent/:id/{run,connect,suggest}, agent/:id/stop/:thread,
  trajectory/:id/connect, threads/… (list, subscribe, clear, :id, :id/messages
  |events|state|archive), memories/…, annotate. `lib/server/runtime-routes.ts`
  mirrors that matcher and the route has a policy per kind.
- **2026-11-01 — `suggest` runs the agent outside the runner** on a
  client-chosen `threadId` (handle-suggest: "stateless suggestion run"). With a
  LangGraph agent that still reads and writes that thread on the agent server,
  so it needs the same ownership check as a run. We don't use it yet: 404.
- **2026-10-31 — CopilotKit 2.0 release candidates can't be installed.** Every
  `2.0.0-rc.0` … `rc.7` `@copilotkit/react-core` depends on
  `@copilotkit/markdown-renderer`, which is not on npm (404). We run **1.83.0**
  (the plan's fallback). All CopilotKit imports go through
  `web/src/lib/copilotkit/{runtime,react}.ts`, so the 2.0 move is those two
  files plus `CopilotKit` → `CopilotKitProvider`. What 2.0 changes (from its
  `codemods/v2-migration` mappings): no `/v2` subpaths, styles ship from core
  (no CSS import), chat components move into react-core, Streamdown is replaced
  by `@copilotkit/markdown-renderer` (no mermaid/KaTeX/highlighting), voice goes
  through the runtime's transcription service, Express/Hono adapters removed.
- **2026-10-31 — The local runner guards its thread endpoints itself (1.83).**
  Without `identifyUser`, `GET /threads` and `POST /threads/clear` return 403
  (playbook §8 says they have no user filter). We pass `identifyUser` to both
  runtimes and still close `/threads…` on the local runner.
- **2026-10-31 — Intelligence entitlements (this account):** active
  (`managedOrgSubscription`), `self_learning: true`, `memory: false`,
  `analytics: true`, `managed_channels: true`, `trajectories: false`. Read from
  `GET https://api.intelligence.copilotkit.ai/api/entitlements/runtime` — a free
  way to validate the key. Per-user memory stays in our own store.
- **2026-10-31 — Intelligence runs answer with a join token**, not a stream:
  `{threadId, runId, joinToken, realtime: {clientUrl: wss://realtime.intelligence.copilotkit.ai/client, topic}}`.
  Check success on the agent server (`/threads/<id>/runs`), not in curl.
- **2026-10-31 — `maplibre-gl ^5` is a peer of `@copilotkit/react-core` 1.83**
  (for the native gen-UI Map). We use MapLibre 5.24 so there is one copy.
- **2026-10-31 — zod 3 everywhere.** The runtime depends on `zod ^3.25`; the
  native generative-UI types are zod-3 (`ZodEffects`). The app uses zod 3.25.76,
  which avoids the playbook's zod 3/4 split (§7.6). **2026-11-01:** Better
  Auth's `better-call` declares an optional `zod ^4` peer, which npm refuses
  next to the root zod 3. Its only zod import is its OpenAPI generator (unused
  here), so `package.json` `overrides` points that peer at our zod
  (`"better-call": {"zod": "$zod"}`); Better Auth itself keeps its own zod 4.
- **2026-11-01 — `npm audit` flags the CopilotKit 1.83 tree** (zod < 4.6.6,
  undici, `@fastify/busboy`, graphql-scalars) and MapLibre ≤ 6.4 (an XSS in
  `DOM.sanitize`, used for popups/attribution HTML). None has a fix inside our
  pins (CK peers MapLibre ^5). We pass no untrusted HTML to MapLibre; revisit
  at CopilotKit 2.0.

## MDA

- **2026-12-22 — MDA 0.11.6 (from 0.11.4), deepagents 0.7.54, langchain
  1.7.1, langchain-core 1.9.6, langchain-anthropic 1.9.2, langsmith 0.18.2.**
  `mda dev` still runs langgraph-api 0.21.0rc2 (the binary's
  `MDA_LANGGRAPH_API_VERSION`) and still starts with no threads (2 before a
  restart, 0 after); the conversation re-adopted its sandbox and read the
  stamp back. Its environment matched the lock for every stack package but
  the anthropic SDK (2.24.0 against the lock's 2.6.0): `uv lock
  --upgrade-package anthropic` moved only that. New in MDA: opt-in
  `schedule_tools()` (the agent creates, lists, updates and deletes its own
  schedules through the server's `/runs/crons`; each belongs to the signed-in
  person behind the run, and `mda dev` logs "Starting cron scheduler"), a
  `tool_gateway` namespace for `define_mcp`, Slack Channel Service browser
  handoffs sent privately to the sender, and agent memory read through
  Context Hub. No dependency or `define_deep_agent` parameter changed. deepagents
  0.7.54 turns off its argument shortening for old file writes before a
  summary (`truncate_args_settings: {"trigger": None}`; both ran at 85%).
- **2026-12-18 — MDA 0.11.4 (from 0.11.1), deepagents 0.7.53, langchain
  1.7.0, langchain-core 1.9.5, langgraph 1.3.5, langgraph-prebuilt 1.2.0,
  langgraph-checkpoint 4.4.1, langsmith 0.18.0.** `mda dev` still runs
  langgraph-api 0.21.0rc2 and still starts with no threads; a restarted
  server re-adopted the thread's sandbox and read the stamp back.
  - **`mda dev` doesn't use our lock.** It copies `agent/` into `.mda/dev`,
    rewrites `pyproject.toml` (its runtime as a `file://` path, plus
    deepagents, langchain[mcp], langgraph, langgraph-cli, langgraph-api,
    fastmcp and others) and runs `uv sync` there, which resolves a fresh
    `uv.lock` each start: the newest versions `agent/pyproject.toml` allows.
    Our lock is at the workspace root, so it never sees it. Found when the
    lock held langsmith at 0.16.12 and langgraph at 1.3.4 while the server ran
    0.18.0 and 1.3.5 (and the anthropic SDK 2.22 against the lock's 2.6). The
    earlier "mda dev syncs our lock" was wrong; it only looked right because
    the lock always had the newest. The lock now matches the server for the
    stack packages; holding one back would take a cap in `agent/pyproject.toml`.
  - **langsmith 0.18 deprecates `langsmith.sandbox`'s `SandboxClient` and
    `AsyncSandboxClient`** (a `LangSmithDeprecationWarning` per client; gone in
    a future major). `langsmith.AsyncClient().sandboxes` has the same
    `get_sandbox` (same signature and return type) through the main client.
    The agent's trusted scripts (`agent_core/sandbox.py`) and the bridge use it
    now, with `langsmith>=0.18.0`; no warning from our code. MDA 0.11.4's own
    runtime still constructs the old client (one warning at startup). Live: the
    bridge served the approval card's script and the Florida scan's trusted
    scripts ran (the lead woke after 10 s; `check_async_task` returned
    `success`).
  - 0.11.2–0.11.4 otherwise: a sandbox-deployment mode (each thread as its own
    program, `managed_deepagents.program` and `server`), app installation
    tokens in sandbox proxy headers, static definitions may set `skills` (one
    skill or a folder; a subagent loads only what its own `skills` names, and
    our `["/skills/"]` is all of them), and `mda dev` falls back to a browser
    sign-in token when no `LANGSMITH_API_KEY` is set (ours is). No new
    middleware; `test_mda_compile.py` and `mda build` pass.
  - deepagents 0.7.50–0.7.53: summaries reuse the agent's cached prompt, no
    empty system message, Gateway prompt caching. langgraph 1.3.4 deprecates
    `step_timeout`; checkpoint 4.4.1 applies `allowed_json_modules` to legacy
    `lc=1` constructors; langchain-core 1.9.5 ends a failed run with an error
    event in `astream_events` v2.
  - The scratch scripts for the generative UI card and the background scan
    were purged with /tmp, so both are now checks 6 and 7 of `make live-check`.
- **2026-12-12 — langgraph 1.3.3, langgraph-sdk 0.4.17 and langchain-anthropic
  1.9.1; MDA still 0.11.1.** langgraph: an async run stops once one of its
  saves fails; only finalized AIMessages are projected into `run.messages`; two
  runs on one `TranscriptChannel` thread both finish; v3 event streaming and
  `client.threads.stream()` are deprecated (neither is used here; no warnings
  in `make check`). **langchain-anthropic 1.9.1 requires a finish signal by
  default on Anthropic's own API**: a streamed reply that ends without a
  `stop_reason` raises the retryable `IncompleteStreamError` instead of passing
  as a complete answer. It applies to the lead (workers don't stream), and
  nothing in our stack retries a model call (no `ModelRetryMiddleware`), so
  such a run now ends with an error rather than a cut-off reply. Opt out per
  model with `require_finish_signal=False`. `make check`, `make live-check`
  pass.
- **2026-12-11 — MDA 0.11.1 (from 0.10.7), with deepagents 0.7.49,
  langchain 1.6.0, langchain-core 1.9.4, langgraph 1.3.2, langgraph-sdk 0.4.16
  and langsmith 0.16.12.** 0.11.0 shipped on 12-08 and 0.11.1 on 12-10 (UTC).
  The authoring API we use (`define_deep_agent`, `define_sandbox`,
  `ManagedToolRuntime`, `define_identity`, `compile_managed_agent_async`) is
  unchanged; most of the diff is channels (Slack Channel Service, `reply()`,
  GitHub installation events, channel addresses), which Resonance doesn't use.
  `test_mda_compile.py` and `mda build` pass, so no new middleware clashes with
  ours.
  - **`mda dev` runs langgraph-api 0.21.0rc2** (from 0.19.0rc11; 0.11.0 had
    0.21.0.dev5), plus a separate `langgraph-api-core-bin` for the Go core.
    History still ignores `checkpoint` (a direct probe on a live thread got the
    newest state back), so the `getCheckpointByMessage` override stays. It still
    starts with no threads after a restart. A thread still re-adopts its
    sandbox: the read-back after a restart found the stamp (`sandbox resolve:
    adopted`, same name).
  - **Async subagents open their lead's bound sandbox** when they share its
    scope and name none of their own (a subagent naming a different existing
    sandbox, or a lead bound to several, fails rather than guess), and a lead
    thread with a tenant must match the caller's. Live: a Florida scan woke the
    lead after 20 s and `check_async_task` returned `success`.
  - New options and errors: `define_sandbox(... existing_sandbox=..., recreate_if_missing=True)`
    (open a named sandbox; or accept losing a deleted one instead of
    `SandboxMissingError`); `RunEndingError`, the public base for tool errors
    that end the run rather than reach the model (MDA's own
    `ToolErrorMiddleware` now checks it); `ScheduleExistsError`,
    `ThreadConfig`. Resonance uses none.
  - **Media offload** (experimental, only with
    `MDA_EXPERIMENTAL_FEATURES=media_offload`): screenshots and pasted images
    go to `blobs/` in the thread's sandbox through a `FilesystemMiddleware`
    MDA adds to the lead and each declared sync subagent. `/blobs/` is now a
    reserved route prefix. Off here.
  - MCP server instructions are added to the prompt by a middleware unless
    every server sets `include_instructions: False` (only with an
    `mcp_servers` connector; Resonance has none). The user memory layer's
    default policy now also allows a caller with their own token on a thread no
    channel recorded. Steering takes a queued run only if it has no webhook or
    the active run's. Stagehand 4.5.0 for the hosted browser (we use our own).
  - **MDA closes each invocation's LangSmith trace itself** (`_turn_trace`):
    it swaps the run's tracers for ones that end open spans when the root run
    ends and record why (completed, failed, cancelled, superseded, drained).
    The config's `run_id` is kept, so a LangGraph run id is still its trace id
    (checked: the gen UI run's trace has `trace_id == run_id`, status
    `success`), and feedback still lands on the right trace.
  - deepagents 0.7.47–0.7.49: `grep(ignore_case=...)`, the image `detail`
    setting kept when offloading media, no history download on a new
    summarization session, public hooks for the skills listing, higher
    minimums (langgraph ≥ 1.3.2, langsmith ≥ 0.16.11).
  - langgraph 1.3: input messages without an id get one derived from the run id;
    a message-id index kept across supersteps; `TranscriptChannel`; subgraph
    drains safe to resume; the cancel message forwarded through the v3 run
    stream. langchain 1.6: tool search middleware, `ModelFallbackMiddleware(fallback_on=...)`,
    and only pending tool calls run on `jump_to="tools"`. langchain-core 1.9.3:
    an opt-in `require_finish_signal` raises a retryable `IncompleteStreamError`
    on a stream that ends without a finish reason (langchain-anthropic 1.9.0
    leaves it off).
  - **langsmith 0.16.11 swapped orjson for meteorjson** (Trail of Bits'
    temporary fork of orjson 3.13, one release on 2026-12-09, maintained to
    2027-05-31; it fixes an out-of-bounds write when serializing NumPy arrays).
    Checked before locking: langsmith-python's own commit (`88fd23ca`, "replace
    orjson with meteorjson") and PyPI provenance from `trailofbits/meteorjson`'s
    release workflow. orjson left our lock; nothing of ours imports it.
    langsmith also moved to `langchain-ai/langsmith-python` and deprecates
    `Client.read_run()` and friends (removal after 2027-02-15); we call only
    `langsmith.sandbox`.
  - A live run that hung for 18 minutes and then failed with
    `StreamChunkTimeoutError` was the Mac asleep on battery, not the stack:
    the agent log stops entirely (even its once-a-minute worker stats) and
    `pmset -g log` shows a DarkWake at the second the timeout fired. Rerun
    awake, it passed in seconds.
- **2026-12-07 — deepagents 0.7.46 (from 0.7.44), with langchain-core 1.9.2,
  langchain-anthropic 1.9.0, langgraph 1.2.25 and langsmith 0.16.9; MDA still
  0.10.7.** 0.7.45 and 0.7.46 raised deepagents' minimums (langchain-core
  ≥ 1.9.1, langchain-anthropic ≥ 1.9, langgraph ≥ 1.2.25, langsmith ≥ 0.16.8),
  so `uv lock --upgrade-package deepagents` moved nothing and said nothing: it
  keeps every other pin. `--upgrade-package deepagents==0.7.46` lists the set.
  - **langchain-core 1.9 gives every message an id when it's made**
    (`lc_<uuid4>`; it was `None` until LangGraph's reducer set one), so ids
    hold when a run is replayed. `model_copy()` keeps the id: a copy added to
    state replaces the original. Our three copies (the generative-UI fence
    rewrite, the provider switch's cache-control strip, the app context)
    replace on purpose. The 172 tests, regenerate and the rewind pass
    unchanged. Model replies keep the provider's id or `lc_run-<run id>`.
  - **Async task checks read less of the thread.** `check_async_task` and the
    parent-status check before a wake-up call `threads.search` with
    `select`/`extract` instead of `threads.get`, falling back to `get` when a
    server ignores `extract`. `mda dev`'s langgraph-api 0.19.0rc11 honors both
    (a direct probe returned the status and the last message only). Live: a
    Florida scan woke the lead after 21 s, the jobs tray showed it finished,
    and `check_async_task` returned `success`.
  - Media the model rejects is stripped from any tool result (it was
    `read_file`'s only); summarization reserves at most a quarter of the
    window for output when `max_tokens` fills it; a skill source can be one
    skill; `read_file`'s description drops its paging hint (insights-miner's
    prompt keeps its own).
  - langchain-core 1.9.1 sends cancelled and interrupted run status to
    LangSmith; 1.9.2 ends chat model runs when `ainvoke` is cancelled.
    langchain-anthropic 1.9 adds `stream_chunk_timeout` and respects a custom
    client's timeout (we set neither).
  - Restarted `mda dev` (`agent/.mda/dev/.venv` then held the new set);
    `make live-check` 6/6. Not taken: Next.js 16.5.1 (docs, and the packaging
    of Next's Go tooling).
- **2026-12-05 — deepagents 0.7.44 (from 0.7.43); MDA still 0.10.7.** MDA's
  0.10.8 dev builds require deepagents ≥ 0.7.44, and their binary names
  langgraph-api 0.20.0rc1. `uv lock --upgrade-package deepagents` moved
  nothing else. `mda dev` syncs our lock into `agent/.mda/dev/.venv` when it
  starts, so the running server kept 0.7.43 until restarted (checked by the
  `dist-info` there).
  - **Media offload now covers every tool result**, not just `read_file`'s:
    with `offload_binary_content`, base64 or `data:` URL media moves to
    `blobs/` and the message keeps a reference. It defaults to off and MDA 0.10.7
    doesn't set it; nor do we (browser screenshots come from our own route).
  - `read_file` reads 1,000 lines by default (was 100); the skills loader no
    longer says `limit=1000`. insights-miner's prompt (page long files with
    `offset`/`limit`) still holds.
  - `FilesystemPermission` rejects a bad `mode` or `operations`; we set none.
    Sandbox glob errors are logged as warnings.
  - **History `checkpoint` on newer servers:** the repro (one-node graph,
    three state writes, history from the oldest) still answers with the
    newest state only on langgraph-api 0.19.3 (newest stable) and 0.20.0rc5.
    (`uv run --prerelease allow` pulled a pre-release httpx that broke
    langgraph_sdk; `--prerelease if-necessary-or-explicit` admits only the
    named one.)
  - Not taken: langchain-anthropic 1.8/1.9 (`AnthropicPauseTurnMiddleware`
    for turns paused by server tools, `stream_chunk_timeout`, custom HTTP
    client timeouts respected; 1.9 needs langchain-core 1.9). We use no
    server tools or custom timeouts. langsmith 0.16.8 (sandbox: a ready
    timeout on create, idempotent `command_id`; our calls unchanged),
    langgraph 1.2.25.
  - Live, same pass as CopilotKit 1.91.0; then after restarting `mda dev`
    the conversation read its stamp again (log: `sandbox resolve: created`,
    then `adopted`, same id).

- **2026-11-30 — 0.10.7 (from 0.10.5; 0.10.6 shipped only dev builds),
  deepagents 0.7.43, langsmith 0.16.3.** Upgraded by name only. Offline:
  `make check-agent` (172 tests, `test_mda_compile.py`, `mda build`) passed.
  - **`mda dev` runs langgraph-api 0.19.0rc11 / runtime-inmem 0.39.0rc11**
    (the pin is a string in the bundled `_binaries/mda`; 0.10.5 had rc1). Our
    history repro against a one-node graph: the Go core still ignores
    `checkpoint` on rc11 and on 0.19.2 (newest stable); `FF_INMEM_CORE=false`
    on 0.19.2 honors it. The `getCheckpointByMessage` override stays.
  - **Threads after a restart:** plain `langgraph dev` rc11 kept its thread;
    `mda dev` 0.10.7 came back with none (`agent/.mda/dev/.langgraph_api/
    core.sqlite` had 0 threads). So the wipe is `mda dev`'s.
  - **Sandbox binding.** On first use MDA writes `ls_mda_sandbox_binding`
    (`{sandboxes: {name: {id, bound_at}}}`) into the thread's metadata, under
    `mda dev` too (seen in core.sqlite). A bound sandbox that is gone or
    replaced raises `SandboxMissingError`; MDA no longer recreates it
    (`_recover_managed_sandbox` is removed) and asks LangSmith to keep a
    stopped sandbox 30 days (`delete_after_stop_seconds`). Only our tools and
    `WorkspaceIndexMiddleware` (inside a try) open the sandbox, so the error
    would reach the model as a tool error. Live (Quick): data-steward wrote a
    stamp to `/workspace/out/probe.txt`, the next turn read it back; after
    restarting `mda dev` the same conversation read it again (thread 404 →
    recreated, log `sandbox resolve: adopted` with the same id). Then two
    turns, Regenerate, chat → Memories → chat: three runs, no hang, one branch.
  - Also in 0.10.7, unused here: `define_sandbox(resolve=fn)` (per-run sandbox
    or none, with an `mda-sandbox-resolve` middleware on the lead and sync
    subagents), Stagehand extension repair in the hosted browser (no HiDPI;
    recording needs no extra hosts), Context Hub tags on memory repos, async
    traces tagged `subagent` only for async workers. deepagents 0.7.43:
    permission globs match dotfiles; memory keeps `<!-- -->` inside code.
  - `@ag-ui/langgraph` 0.0.47 (11-21) isn't used: CopilotKit 1.90.2 pins
    0.0.46. It filters the client's `forwardedProps` to `streamSubgraphs` and
    `command.resume`; `getCheckpointByMessage` is unchanged (the repro still
    loops 1000 calls).

- **2026-11-27 — Rewinds never started on 0.10.5 (since the 11-19 update).**
  langgraph-api 0.19.0rc1 ignores `POST /threads/{id}/history`'s `checkpoint`
  (`{checkpoint_id}` answers with the newest state only; `before` pages
  correctly). Reproduced with API calls only (three `POST /threads/{id}/state`
  writes, then history from the oldest): the Go core ignores `checkpoint`;
  the same langgraph-api with `FF_INMEM_CORE=false` (the Python in-memory
  runtime) honors it. @ag-ui/langgraph's `getCheckpointByMessage`
  recurses through `checkpoint` until it finds the state before the message,
  so a regenerate looped forever inside the web server: about 330 history
  reads a minute (each a graph build) until `next dev` restarted, long after
  the browser left. `ResonanceAgent` overrides it to page back with `before`
  (20 per page, at most 100 pages). Live: two Quick turns, Regenerate, chat →
  Memories → chat: three runs in seconds, two replies on screen. The 11-19
  live checks (a delegation, a follow-up) never rewound.
  - Under MDA: deepagents 0.7.42, langchain-core 1.8.5, langchain-anthropic
    1.7.13, langsmith 0.16.2, and `ag-ui-langgraph` 0.1.0 (copilotkit 0.1.97
    takes any ≥ 0.0.42; its imports from it still resolve). Our sandbox calls
    keep their signatures on langsmith 0.16. Only these were upgraded: a
    blanket `uv lock --upgrade` also moved httpx, the provider SDKs and numpy.

- **2026-11-19 — 0.10.5 (from 0.10.2), deepagents 0.7.41, langchain 1.5.2.**
  - **Every run answered HTTP 500 until our `ToolErrorMiddleware` went.** MDA
    0.10.5 prepends langchain 1.5's `ToolErrorMiddleware` to the lead and to
    every declared subagent; ours had the same `name`, and `create_agent`
    refuses two ("Please remove duplicate middleware instances.") while
    building the epidemiologist, inside `GET /assistants/{id}/graph`. The
    offline factory test passed: it never runs MDA's compile. Removed ours
    (`agent/middleware/tool_errors.py`); `tests/test_mda_compile.py` compiles
    the lead and the region scanner through `compile_managed_agent_async`
    offline, fails on a repeated name, and checks MDA's middleware turns a
    tool's exception into its result and lets interrupts through. deepagents'
    general-purpose subagent gets it only when MDA gates MCP credentials.
  - **`mda dev` runs langgraph-api 0.19.0rc1 on a Go core**
    (`.langgraph_api/core.sqlite`, langgraph-runtime-inmem 0.39.0rc1). A
    restart starts with **no threads**: a thread created through the API was
    in `core.sqlite` after the stop and gone after the start (0.10.2 kept the
    lead's). The earlier conversations answer 404 on the agent server. Our
    history store covers it: a follow-up on a conversation the server had lost
    ran fine (the browser resends messages and state). `N_JOBS_PER_WORKER=8`
    still gives 8 workers.
  - **Subagents now get the run's `context` on the server.** A temporary log
    inside `run_context()` printed `native context: True` from the writer
    subagent. Plain LangGraph passed it on 0.7.30/1.2.19 too, so the old gap
    was langgraph-api 0.18's. `RunContextMiddleware` stays: it carries the
    `task` call id the lanes need, and the block is the fallback.
  - deepagents 0.7.41 streams compiled subagents (`values` + `checkpoints`)
    and records their checkpoint namespace on the `task` result. New in MDA,
    unused here: `routes=` backends by path prefix, `define_browser(allow_list=)`,
    an `assistant` memory layer, `credential_template`, per-subagent MCP
    servers the lead doesn't load, `ls_agent_type: subagent` on async runs.
    copilotkit 0.1.97 adds experimental `interrupt_frontend_tools` (React
    can't resume it yet).

- **2026-11-08 — 0.10.2 (from 0.10.0).** Fixes the hosted browser's blocking
  `os.getcwd` under `mda dev` (the project directory is read at import),
  exports `ManagedSandboxBackend`, adds `cached_agent` and steering channels.
  Its `mda dev` runs langgraph-api 0.19.0.dev5. A **static** agent (not ours:
  we use a factory) now needs `name=`, its prompt in `instructions.md`, and no
  `instructions`/`sandbox` arguments. The browser still can't reach the web
  for this org: it runs in a LangSmith sandbox under the org's egress policy
  (registries only for non-Enterprise orgs; only a LangSmith support ticket
  lifts it). Tested 2026-11-07 both with a raw browser sandbox over
  `api_cdp_url` and with a `define_browser` agent under `mda dev`:
  pypi.org loads, example.com and the Texas formulary get
  `ERR_CONNECTION_CLOSED`.
- **2026-11-02 — `mda dev` runs one run at a time** ("Starting 1 background
  workers"): a second conversation's run sits `pending` until the first ends.
  `mda dev` has no flag for it, but it honors `N_JOBS_PER_WORKER` from the
  environment; `make agent` and the Procfile set 8.
- **2026-11-02 — Subagents don't receive the run's `context`.** deepagents'
  `task` invokes the subagent graph with a config only, and langgraph-api 0.18
  doesn't copy `context` into `configurable`, so inside a subagent
  `get_runtime().context` is empty: tools can't tell who the run is for, and
  ProviderSwitch silently falls back to the default provider. Fixed with
  `RunContextMiddleware` (outermost on the lead): it sets the lead's block in a
  ContextVar around every tool call; the subagent runs inside `task` and
  inherits it. Note the block's keys are snake_case (`user_id`).
- **2026-11-02 — A tool exception ends the run** (AG-UI RUN_ERROR) — the
  ToolNode doesn't turn it into a result. `ToolErrorMiddleware` does, and lets
  `GraphBubbleUp` (interrupts) through.
- **2026-11-02 — `mda dev` runs a copy of `agent/` from `agent/.mda/dev/`**
  (rebuilt on save). Paths from `__file__` point into that copy: the public
  data cache walks up to the folder holding both `agent/` and `data/`.
- **2026-11-02 — `sandbox/setup.sh` is baked on save** into a recipe snapshot
  (`dev-<hash>--setup-<hash>`); the log only says "checking for a ready recipe
  snapshot" — confirm with `SandboxClient().list_snapshots()`. The box: Python
  3.14.4, 1 vCPU, 2 GB RAM, 16 GB disk; the system Python is PEP 668
  "externally managed", so `pip install --break-system-packages`.
- **2026-11-02 — Tools reach the sandbox through `runtime.backend`** (MDA's
  lazy per-thread backend: `aupload_files`, `aexecute`, `adownload_files`;
  `.id` is `pending:…` until first use, then the sandbox's name). Authored
  middleware gets it as `request.runtime.backend`.
- **2026-11-02 — Live stdout needs the sandbox client.** deepagents' `execute`
  returns output at the end. `AsyncSandbox.run(on_stdout=, on_stderr=)` streams,
  but the callbacks are **synchronous** (called inside the WebSocket loop):
  buffer and flush from a task. `FileStat` has `size_bytes`, not `size`.
- **2026-11-02 — Subagent state reaches the lead** through `task`'s Command
  update for keys both schemas declare (unchanged keys are skipped). Parallel
  subagents writing the same key need a reducer (`workspace` has one).
- **2026-11-02 — `mda build` reads `subagents=[...]` statically** (to find
  async subagents) and warns on a call there: bind the list to a name
  annotated `list[SubAgent]` and spread it.

- **2026-10-31 — Sandbox egress is limited to package registries** (this
  workspace): `pypi.org` and `github.com` answer; `example.com`, `data.cms.gov`,
  `npiregistry.cms.hhs.gov` and AWS S3 don't (DNS returns a proxy address). A
  per-sandbox `proxy_config={"access_control": {"allow_list": [...]}}` does not
  open them. Anything that needs the web runs in the agent process and uploads
  files into the sandbox (`runtime.backend.aupload_files`).
- **2026-11-01 — Per-sandbox access control can't widen egress.** Re-tested on a
  sandbox created in the LangSmith UI with an allow list of our 20 data hosts,
  and on an SDK sandbox in deny-list mode (`deny_list: ["example.org"]`). In
  both, every data host stays blocked and `github.com` (never listed) opens; a
  blocked plain-HTTP request returns `403 Access denied by access control
  policy` from the proxy (HTTPS fails in the TLS handshake). A policy above the
  sandbox — workspace or plan — allows package registries and GitHub only.
  Widening it is a LangChain/workspace-admin change.
- **2026-10-31 — MDA 0.10's browser fails under `mda dev`:** every browser tool
  raises `BlockingError: Blocking call to os.getcwd` (langgraph dev's
  blockbuster). `browser.py` calls `_managed_deployment_name()`, which under
  `mda dev` falls back to `_local_dev_deployment_name()` → `Path.cwd()` on the
  event loop. Setting `MDA_DEPLOYMENT_NAME` short-circuits it (it only names
  sandboxes and browsers; telemetry is off). `mda dev` has no `--allow-blocking`
  pass-through, and the CLI overwrites `LANGGRAPH_ALLOW_BLOCKING`. Declaring
  `browser.py` also builds a third graph, `mda-browser-handoff` (the watcher
  that waits for the user to hand the window back).
- **2026-10-31 — Async subagents, end to end** (SPIKES c, k): the job runs on its
  own thread (`resonance--general-purpose`, metadata `parent_thread_id`,
  `subagent_name`), shares the lead's sandbox, and when it finishes MDA enqueues
  a server-side run on the lead's thread with a human-role message
  `[SYSTEM NOTIFICATION - NOT USER INPUT] …`. CopilotKit never sees that run:
  watch the thread with `GET /threads/{id}/stream` and refresh the browser.

- **2026-10-31 — `mda dev` 0.10 runs langgraph-api 0.18.0.dev12** (in-memory
  runtime 0.38.0.dev12); the playbook documents 0.16.0rc5. Sending everything as
  `context` (§6.7) still works on 0.18: the factory sees it and a Quick run
  picked the Quick model (SPIKES a).
- **2026-10-31 — Thread ids must be UUIDs.** A run with any other `threadId`
  fails "Failed to create thread: HTTP 422 … must be a UUID" (CopilotChat
  already sends UUIDs; hand-written test runs must too).
- **2026-10-31 — State gains `async_tasks`** (MDA 0.10's async subagent
  bookkeeping) alongside `messages`, `copilotkit`, `ag-ui`.
- **2026-10-31 — A second graph per agent: `<name>--general-purpose`.** For a
  served agent, MDA 0.10 builds a background copy of the general-purpose
  subagent as its own graph, and the lead gets deepagents' async tools:
  `start_async_task`, `check_async_task`, `update_async_task`,
  `cancel_async_task`, `list_async_tasks`. `/assistants/search` lists both.
- **2026-10-31 — The factory gets an adapted runtime.** In 0.10 MDA passes a
  `_ManagedExecutionRuntime` with `.context` (the authored context) and `.thread`
  for a run, or a read runtime without context for schema/state lookups. In 0.9
  it was `runtime.execution_runtime.context`. `agent_core/context.py` reads both.
- **2026-10-31 — `name=` must be a string literal.** `mda build` rejects
  `define_deep_agent(name=GRAPH_ID)`: "must be a static string literal".
- **2026-10-31 — The compiled app mounts a custom HTTP app** (`_mda_http.py`:
  connector routes and channel Events ingress) and declares
  `configurable_headers: ["x-mda-user-id"]`. No file or sandbox endpoints, so
  the workspace bridge stays in the plan.
- **2026-10-31 — `mda dev` works with the agent as a uv workspace member**
  (SPIKES f). The build copies only `agent/`.
- **2026-10-31 — Local dev passes MDA's custom auth without a key.**
  `identity.py` is present (`auth.langsmith_api_key()`), and
  `POST /assistants/search` still answers 200 with no `x-api-key`.
- **2026-10-31 — `mda init` (0.10)** writes `agent/.env` with placeholder keys,
  pins `managed-deepagents==X` and `requires-python >=3.11`. We replace `.env`
  with a symlink to the root file and relax the pins.
- **2026-10-29 — New in 0.10.0** (from the wheel diff): `browser.py` /
  `define_browser` (Stagehand tools, `browser_handoff`, mp4 recordings),
  async subagents (`"async": True`), GitHub/Linear/HTTP channels; `connectors`
  no longer exported.

## Accounts (Better Auth)

- **2026-12-22 — Better Auth 1.7.31 (from 1.7.30).** No advisory. The
  compact cookie cache, which is on here (5 minutes), is now read only when
  its text exactly matches what the server signed; API-key sessions (unused)
  end with their key. Updating `better-auth` alone left the `auth` CLI
  (a dev dependency, pinned 1.7.30) with its own nested `better-auth` 1.7.30:
  move both together. Sign-in passed in the live checks.
- **2026-12-07 — Better Auth 1.7.30 (from 1.7.14).** Better Auth published
  twelve advisories on its own repository on 2026-11-03, fixed in 1.7.16.
  `npm audit` never listed them: the ones that touch us return 404 from the
  global advisory database it reads. One applied here: with the cookie cache
  on (ours keeps 5 minutes), a signed-out session that was still cached could
  register a passkey, and the passkey outlived the sign-out. Checked with curl
  on 1.7.30: after sign-out the stale cookie still gets the user from
  `get-session` (the cache, by design, until `maxAge`), and passkey
  registration answers 401. The passkey advisory (origin taken from the
  request, required user verification not checked) needs `userVerification:
  "required"` or an RP ID covering origins you don't control; ours is
  `localhost` with the default "preferred". The schema didn't change (the
  generator only reorders its imports).
  - Passkey sign-up and sign-in pass with Chrome's virtual authenticator (CDP
    `WebAuthn.addVirtualAuthenticator`). With its user verification off,
    Chrome refuses the request itself, so that proves nothing about the
    server. The login form's autofill request answers on its own with a
    virtual authenticator, and racing it with the button gives a challenge
    mismatch and a 400 before the next try succeeds; a person never sees it.
- **2026-12-06 — `next build` on a fresh clone failed.** The auth config opens
  the database as it loads, so each of the build's page-data workers (nine
  here) opened `data/resonance.sqlite`. With no file yet they raced: drizzle
  reads the applied migrations before its transaction, so the losers hit
  `table audit already exists`. Retrying the migration only moved the failure
  to `journal_mode = WAL` (`database is locked`). Builds in the main checkout
  never showed it because its file was already migrated. The build now opens
  `:memory:` when `NEXT_PHASE` is `phase-production-build` (Next sets it just
  before spawning the workers, which inherit it). Two builds in a fresh
  worktree pass and leave no database file. Found while releasing v1.0.4.
- **2026-11-01 — Better Auth 1.7 + `@better-auth/passkey` on SQLite via the
  Drizzle adapter.** The CLI moved to the `auth` package (`npx auth generate`;
  `@better-auth/cli` is stale at 1.4). It loads the config with jiti, so a
  config that imports `server-only` fails: the schema-shaping options live in
  `auth-options.ts` and `scripts/auth-schema.config.ts` wraps them with a
  placeholder adapter. `generate` overwrites the whole output file (comments
  included). Migrations: `drizzle-kit generate`, applied on connection open.
- **2026-11-01 — Passkeys are bound to the host name.** rpID comes from
  `BETTER_AUTH_URL` (localhost); the app must be opened at
  `http://localhost:3000`, not `127.0.0.1`.
- **2026-11-01 — `hooks.after` sees `ctx.context.newSession`** for sign-up and
  both sign-in paths (`/sign-in/email`, `/passkey/verify-authentication`):
  that's where the audit rows come from.

## Memories, ratings and compliance (Phase 5)

- **2026-11-04 — `useComponent` hides the tool call id**: its render gets only
  the parsed args. A card that must know which call it is (to save once, and
  to find what it saved when the conversation reopens) uses `useFrontendTool`
  with `followUp: false` and a `render` (props: `toolCallId`, `args`,
  `status`, `result`). `useComponent` is that plus a description prefix.
- **2026-11-04 — Telling a live user message from history** (playbook §7.12):
  `agent.addMessage` fires `onNewMessage` with no run `input`; replayed and
  streamed messages carry one, and `setMessages` fires nothing. Our own sends
  (⌘K, `?ask=`, edit) use `setMessages`, so they mark their ids live
  themselves. CopilotChat's input goes through `addMessage`.
- **2026-11-04 — CopilotKit 1.83's reply rating with a comment box** (the
  `feedbackComment` slot) shows only while Automatic Learning records ratings
  (Intelligence). Our thumbs are `additionalToolbarItems` on a wrapped
  `CopilotChatAssistantMessage` (`Object.assign(Mine, CopilotChatAssistantMessage)`)
  with our own popover; the slot component stays one stable function, and what
  it needs (thread id, LabelGuard flags) comes through context.
- **2026-11-04 — `RUN_FINISHED.runId` is the LangGraph run id**, not the
  browser's: the adapter swaps in the server id from the stream's metadata
  (`activeRun.id = metadata.run_id`). langgraph-api traces a run under that
  id, so it is the LangSmith trace id: the run log keeps it per message and a
  rating becomes feedback on that trace (`POST /feedback` with `run_id` and
  `trace_id`). Verified: the first live rating came back `sent`.
- **2026-11-04 — `after_model` hooks run innermost first**, so deepagents'
  human-in-the-loop (appended after our middleware) interrupts before any of
  our `after_model` hooks see the tool call. LabelGuard therefore checks drafts
  in `wrap_tool_call` (after approval, before the tool runs) and the MLR card
  runs the same checker live through the bridge; replies are flagged in
  `after_model` into a `compliance` state key.
- **2026-11-04 — HITL `description` can be a callable** `(tool_call, state,
  runtime) -> str`; not needed here (the card checks live), noted for later.
- **2026-11-04 — Next 16: `params`/`searchParams` must be awaited inside a
  `<Suspense>` boundary** (cacheComponents), or a navigation logs "encountered
  URL data during prerendering". A server page can't call a function exported
  from a `"use client"` module (`materialOf` moved to shared code).
- **2026-11-04 — drizzle `$count` is async** even on better-sqlite3; use
  `select({ n: count() }).get()` in synchronous code.
- **2026-11-04 — MapLibre feature state can drive a pattern layer's opacity**
  (`fill-pattern` itself can't use feature state): the hatch for ruled-out
  areas is its own fill layer, opacity `["case", ["==", ["feature-state", "x"], 1], 1, 0]`,
  with an 8×8 image added on every style load (`addImage` with `pixelRatio: 2`).
- **2026-11-05 — One headless live run left the ZIP fill unpainted** (feature
  state, glow and data all present). Not reproduced in two reloads, a client
  navigation or a second live build; headless WebGL has misbehaved before
  (Phase 3). Watch for it in a real browser.

## Modeling and the focus plan (Phase 6)

- **2026-11-06 — The sandbox's streaming run can lose a command's exit.** Live,
  the driver script finished in the sandbox in seconds (its files were there),
  but `AsyncSandbox.run(..., on_stdout=...)` kept waiting and, half an hour
  later, raised `SandboxOperationError: Command not found [CommandNotFound]`;
  the `timeout` didn't cut it short. `agent_core.sandbox.run` now wraps the
  command to leave its exit code in `/tmp/resonance-<id>.exit`, polls that
  marker every 4 s through the backend's plain `aexecute`, and ends the run
  from it if the stream hasn't closed 6 s later (or raised). Not reproduced
  since; the same script ran in 9 s over the stream when tried directly.
- **2026-11-06 — scikit-learn 1.9 and shap 0.54 on Python 3.14**: wheels for
  both, locally (uv dev group, for the ground-truth tests) and in the sandbox
  (setup.sh). shap's TreeExplainer doesn't need numba. In the sandbox (1 vCPU)
  the driver model takes ~9 s: 5-fold CV of 400 trees on ~1,100 areas plus a
  ridge baseline and SHAP for 1,646 areas.
- **2026-11-06 — `useInterrupt({ renderInChat: false })` returns the element**
  instead of publishing it into `<CopilotChat>`, so an interrupt can live
  outside the chat. The Focus board's proposal (`propose_focus_areas`) is
  owned by a headless hook in the focus stage, which stays mounted while the
  chat closes (the chat unmounts; on a phone the board and the chat take
  turns). The chat's own `useInterrupt` skips it with `enabled`, and the
  tool's chat card mirrors the board. Both resolve the same interrupt.
- **2026-11-06 — HITL edits with the tool's own argument shape**: an edit
  decision is `{type: "edit", edited_action: {name, args}}` where `args` is
  the tool's arguments as the model sent them (here `{proposal: {...}}`), so
  dropping areas on the board is an edit of `proposal.areas`.
- **2026-11-06 — A tool reads graph state through `runtime.state`**
  (`ManagedToolRuntime` extends LangGraph's `ToolRuntime`: `state`, `context`,
  `config`, `store`). `plan_channels` and `export_target_list` read the
  approved `focus` there; the demo mask comes from `state["ag-ui"]["context"]`.
- **2026-11-06 — The optimizer twins agree to ~1e-15**: closed-form spends per
  marginal return and a 100-step bisection in log space, the same operations in
  Python and TypeScript; `optimizer-parity.json` is held at 1e-9.

## Reports (Phase 7)

- **2026-11-07 — The lead writes the report, not a subagent.** Subagents run
  on non-streaming models (parallel subagents' tokens would interleave), and a
  subagent's tool calls reach the browser only as lanes. The live preview
  needs `write_report`'s arguments as they stream, so the lead calls it (in
  three calls, section by section); the `writer` specialist only reviews a
  saved report (`read_report`) and returns edits for the lead to apply.
- **2026-11-07 — Streaming tool arguments drive the preview**, the same way
  the dashboard's tiles do: the chat's tool card gets CopilotKit's partial
  `args` for `write_report` and hands them to the report stage, which lays them
  over the saved report (rewritten sections in place, new ones appended,
  removed ones gone; figures as placeholders until the tool resolves them).
  When the call ends, its draft stays up to 4 s while the saved version is
  fetched, so the stage doesn't flash back to the old one.
- **2026-11-07 — Exports are printed by the web server, not the sandbox.** The
  plan said PPTX in the sandbox, but the sandbox can't reach the web app (its
  egress is package registries only) and the figures are drawn in a browser.
  `report-export.ts` opens `/reports/[id]/print` in headless Chrome
  (`playwright-core`, `channel: "chrome"`), waits for `window.__reportReady`,
  screenshots each `[data-figure-picture]` for the deck (pptxgenjs 4.0.1,
  native text, stat boxes and tables), then `page.pdf()` with a page-number
  footer. One export at a time. `serverExternalPackages` keeps both libraries
  out of the bundle.
- **2026-11-07 — The export browser has no session.** It carries a print pass
  (HMAC with the app secret: report, user, five minutes). The proxy lets
  `/reports/<id>/print?token=` through; the page verifies it; the two reads its
  figures make (`/api/artifacts/[id]`, `/api/geo/zcta/[state]`) accept it as
  `?print=` (the data loader appends it once the page sets it) and stay scoped
  to that user's own artifacts. A signed-in user can open the same page
  (`?print=1` prints at once).
- **2026-11-07 — Maps print as pictures.** A WebGL canvas can come out blank in
  a PDF. On the print page each map is created with
  `canvasContextAttributes: { preserveDrawingBuffer: true }`, and once idle it
  is replaced by `canvas.toDataURL()`; only then does the figure report ready.
  ECharts reports ready on its `finished` event. The print layout is fixed at
  the Letter page's printable width (7.4 in), so nothing reflows between the
  screenshot and the PDF.
- **2026-11-07 — Next 16's dev server refuses dev assets to other origins.**
  The export browser opens the app at `APP_INTERNAL_URL` (127.0.0.1); the dev
  server knows itself as `localhost`, so the print page rendered but never
  hydrated (no figures; the HMR socket failed), and every export waited out
  its 45 s. `allowedDevOrigins: ["127.0.0.1"]` in next.config. Production
  (`next start`) has no such check.
- **2026-11-07 — React's development double effect run released print
  figures.** A figure's effect registers it with the print page and its
  cleanup withdraws it; the development re-run made the page "ready" in the
  gap, before any map drew (a blank map in the PDF, blank pictures in the
  deck). Withdrawals now re-check on the next tick, after the re-run has
  registered the figure again.
- **2026-11-07 — The model may send several `write_report` calls at once.**
  Live, Quick mode sent three in one step: LangGraph refused two values for
  `report` in one step (`INVALID_CONCURRENT_GRAPH_UPDATE`, the run died and
  the thread's state couldn't even be read until the key had a reducer), and
  each call merged onto the same saved version, so the last save dropped the
  others' sections. Now: `report` has a reducer (newest save wins),
  `write_report` holds a per-conversation lock (each call merges onto the
  previous one's save), and the tool and skill say "one call at a time".
- **2026-11-07 — A reopened conversation lost state it hadn't been told to
  keep.** The history runner's snapshot kept only some state keys (todos,
  usage, jobs, workspace, themes, map, weights). After the agent server
  restarted, the browser sent that trimmed state with the next run, so the
  agent lost `dashboard`, `drivers`, `focus` and `compliance` (the Focus board
  and the plan went blank; the report couldn't draw the driver model). The
  list now holds every canvas key plus `compliance`, and `verify-routes`
  checks it against `canvas.py`.
- **2026-11-07 — The live preview stuttered (4 fps) in a long conversation;
  most of the cost wasn't ours.** Measured with a stub server streaming a
  `write_report` call (12 characters per 25 ms) into Explore, 4× CPU
  throttle, dev build:
  - **CopilotKit's v1 `<CopilotKit>` provider always registers a custom
    message renderer** (for `useCoAgentStateRender`, which we don't use).
    With one registered, `CopilotChatMessageView` deep-copies the agent's
    state for every message on every render (`getStateByRun` is
    `JSON.parse(JSON.stringify(state))`), and the memo comparator serializes
    both copies again. With the canvas in state and a long history: about a
    second per few hundred events. Still so in 1.85.0. `NoStateRenders`
    shadows `renderCustomMessages` on the instance with an empty list.
  - **`defaultThrottleMs`** on the provider throttles every `useAgent`
    subscriber (the chat included) with leading and trailing calls; 50 ms.
  - Ours: a smooth scroll per update (each restarting the last), the whole
    report redrawn per update (unstable `refs`/`figs` maps, inline
    handlers, no memo), an update per token. Now: the draft draws at most
    every 120 ms, sections are memoized by content, references and
    highlights are memoized, and the stage jumps to keep the caret in view
    (new sections land above the references, so "follow the end" was
    following the wrong thing).
  - Result: 4 → 16-18 fps at 4× throttle; at normal speed 19 → 58 fps
    (median frame 50 → 17 ms; long tasks 1.3 s → 0.1 s).
- **2026-11-07 — Route groups can share a dynamic segment.**
  `(app)/reports/[id]` (the reader, inside the app shell) and
  `(print)/reports/[id]/print` (bare, root layout only) coexist; the
  generated `PageProps<"/reports/[id]/print">` types both.

## Background jobs, the browser, lineage and replay (Phase 8)

- **2026-11-08 — Declaring an async subagent (MDA 0.10.2).** `mda build`
  reads `define_deep_agent(subagents=[...])` statically: an async one must be
  an inline dict whose `name` and `"async": True` are literals written
  **after** any `**spread` (`{**region_scanner(), "name": "region-scanner",
  "async": True}`), or the build fails. MDA then builds it as its own graph
  (`resonance--region-scanner`) from the lead's definition: `model`, `tools`,
  `permissions`, `interrupt_on` and `mcp` are inherited unless the spec sets
  them (set `tools` and `interrupt_on: {}`, or the job gets the lead's whole
  toolset), `middleware` is the spec's own, `memory` none, the prompt is the
  spec's `system_prompt`. MDA also adds an async `general-purpose` by itself.
- **2026-11-08 — What a job gets.** `start_async_task` (deepagents 0.7.34)
  creates the job's thread with metadata `parent_thread_id`/`subagent_name`
  (the agent server copies it into the run's `config["metadata"]`) and runs it
  **with the lead's run context**, so `run_context()` sees the user and their
  constraints with no carrying. `runtime.thread.id` is the job's own thread;
  the conversation is `parent_thread_id`. The job shares the conversation's
  sandbox.
- **2026-11-08 — How a finished job reaches the lead.** If the lead's thread
  is idle, deepagents starts a run on it (`multitask_strategy="reject"`)
  whose input is a user-role message of text blocks: a note, then
  `<task-notification><task-id>…<agent-name>…<status>…<result>…`. If the lead
  is busy, nothing is started: the lead reads the update before its next
  model call. The browser never streams that wake-up run. The jobs API polls
  the lead's thread status; when it is idle with a last message the browser
  lacks, `/api/threads/[id]/latest` sends the lead's messages and state and
  the browser appends what it lacks. `HistoryRunner.connect` does the same
  after an in-memory replay, and `restore` merges them into the saved
  snapshot (`withLater`). If the browser does run again before catching up,
  `@ag-ui/langgraph` doesn't fork: it rewinds only when the browser's
  non-tool message ids aren't all on the thread and its last user message is,
  and the new message isn't; the run's final MESSAGES_SNAPSHOT brings the
  wake-up messages in.
- **2026-11-08 — A job's thread stream doesn't carry progress.** `GET
  /threads/{id}/stream` (langgraph-api 0.19) replays a run's own stream modes
  (`run_modes`), and the jobs' runs aren't created with `custom`. So the
  tools' progress also goes to the web app (`agent_core/events.py`: when the
  run's metadata has `parent_thread_id`, POST `/api/internal/jobs/[id]/events`)
  and the tray polls. **`mda dev` lost the job threads on a restart** while
  keeping the lead's (they hadn't been saved yet); the tray marks a job whose
  thread answers 404 as lost.
- **2026-11-08 — The access inspector's browser is the web app's.** Headless
  Chrome (`playwright-core`, the installed Chrome) per conversation, behind
  `/api/internal/browser`. Recording needs **Playwright's own ffmpeg**
  (`npx playwright-core install ffmpeg`, a 1.4 MB download into Playwright's
  cache; `make install` does it): Homebrew's ffmpeg isn't used. A function
  passed to `page.evaluate` breaks under tsx (esbuild adds `__name(...)` calls
  that don't exist in the page): the page reader is a script string. The
  hand-off window is a second, visible Chrome seeded with the session's
  `storageState()`; on continue its cookies go back with `addCookies`. A tool
  that calls `interrupt()` runs again from the top on resume, so opening the
  window is idempotent. Every request goes through a route that refuses
  non-public addresses (DNS-resolved, cached per host). Texas's Formulary Drug
  Search works headless: Name field, Enter, a results table with PA columns.
- **2026-11-08 — CopilotKit slots.** `messageView.userMessage` takes our
  component (typed with `Object.assign(View, CopilotChatUserMessage)`, like
  the assistant slot) to show task notifications as chips. A slot given as a
  component receives every prop the default would; given as an object, its
  props are spread **after** the defaults. The `input` slot as a component
  wraps `CopilotChatInput` and can supply `onStartTranscribe` /
  `onFinishTranscribe` itself: CopilotKit shows its voice button only when the
  runtime has a transcription service (`audioFileTranscriptionEnabled`, an
  OpenAI one here, switched off), so dictation uses the browser's speech
  recognition and writes through the input's `onChange`.
- **2026-11-08 — Lineage and replay are derivations.** Artifacts carry `from`
  (file, call, trusted script); the rest (the call's lane, the file's maker
  in the workspace index, the console command, the question) comes from the
  messages already in the browser. Replay slices the messages of a turn and
  derives the plan from the last `write_todos` call by then; there is no clock
  in a saved run, so it steps by message.
- **2026-11-08 — mermaid:** a `;` inside a sequence-diagram message ends the
  statement (parse error); use a comma.
- **2026-11-09 — Reopened threads lose their gen UI (CopilotKit 1.85.0).**
  Reopening a thread (back from another page, or A → B → A) empties the
  agent's messages before restoring them. The markdown transport syncs the
  empty list, sends a removal (empty `createSurface` + `deleteSurface`) for
  every chat surface of the thread, and the restore's fences are then
  rejected: `surface id "x" was used before; use a new surfaceId`, shown as
  "Part of this UI couldn't be shown." `KeepChatSurfaces`
  (`lib/copilotkit/keep-chat-surfaces.tsx`) drops those removals on the
  provider's manager; a chat surface renders only in its own reply's fence,
  so keeping it costs nothing. The dev console prints each rejection as
  `[generativeUI] operation error in <surface>`.
- **2026-11-09 — CopilotKit 1.85 virtualizes the chat past 50 rows, and rows
  overlap.** The virtualizer keeps row heights by position (no item key): when
  a restore or a wake-up run inserts rows, a reply keeps the height of the row
  that used to sit there and is not measured again, so the next one is drawn
  over it (seen at 774 px of content in a 40 px slot). Empty rows also take a
  100 px placeholder. The chat passes `messageView.children` (`AllMessages` in
  `chat-dock.tsx`), which mounts every row and turns the virtualizer off (dev
  logs a warning once); it draws CopilotKit's cursor itself, since that path
  leaves it out.
- **2026-11-09 — A MapLibre map removed in the same commit is still in
  state.** A theme switch removes the old mini-map in its effect's cleanup,
  and in the same commit another effect can run with the removed map
  (`map.getSource` → "reading 'getSource'" of undefined; the report reader
  crashed on a light-theme load). Effects check the map against a ref of the
  live one.
- **2026-11-09 — Performance (production build, cold load, local).** Sign-in
  188 KB of JavaScript (compressed); app pages 1.2–1.75 MB, most of it
  CopilotKit (its core, markdown renderer and KaTeX), which every page needs
  for the chat and jobs. MapLibre, ECharts, Mermaid and xyflow load only where
  they draw. LCP 0.1–1.3 s, main-thread blocking under 150 ms. Better Auth
  rate-limits rapid sign-ins: a script that signs in a context per page lands
  some pages on /login.
- **2026-11-09 — The map's layers belong to one state.** `merge_map` merged
  layers by id across states, so Texas's `resonance` layer stayed listed on
  Louisiana's map (no brand data there). A map update for another state now
  starts the layers over.

## Charts and dashboards

- **2026-11-05 — Value axes fit their values**: a `share` unit (0-1) keeps the
  whole 0-100% range; an axis of whole numbers ticks at whole numbers
  (`minInterval: 1`), so a count never reads "0.4 ratings".
- **2026-11-04 — ECharts 6 replaces `grid.containLabel`** with
  `outerBoundsMode: "same"` + `outerBoundsContain` (`"all"` keeps axis names
  inside the box too).
- **2026-11-04 — A markArea's `"min"`/`"max"` are statistics of its own
  series**, not the axis ends: a quadrant's corner areas drawn on one series
  covered only that series' points. Explicit axis bounds (and `interval`, so
  the top tick lands on the bound) fixed it.
- **2026-11-04 — `setOption(…, {notMerge: true})` clears a brush**, including
  one the user is still dragging. `brushselected` fires mid-drag (after a
  pause, when debounced), so reporting a selection from it redrew the chart
  under the pointer and dropped the box: brushes then only "took" sometimes.
  We report on `brushEnd` only, whose areas carry `coordRange` in data
  coordinates, and hit-test the points ourselves (`keysInAreas`); after the
  redraw the saved areas are re-dispatched. Any new `spec`/`data` object also
  redraws, so callers memoize them per artifact.
- **2026-11-04 — Parallel axes**: the series method is
  `getRawIndicesByActiveState("active")` (not `…WithState`), and
  `axisareaselected` fires throughout the drag with no end event, so we report
  after a 250 ms pause and never redraw for the chart's own selection (an axis
  brush can't be re-dispatched).
- **2026-11-04 — react-grid-layout 2** is a rewrite: `GridLayout` takes
  `width` (from `useContainerWidth`), `gridConfig`, `dragConfig.handle` and
  `resizeConfig`; `onDragStop`/`onResizeStop` hand over the new layout. Its
  stylesheet ships at `react-grid-layout/css/styles.css` (the placeholder is
  red: we restyle it).

## Map (MapLibre)

- **2026-12-18 — 5.24.2 (from 5.24.1)** hardens attribution sanitizing,
  TileJSON validation and `__proto__` handling against untrusted styles
  (#9330; no advisory). The map and its attribution render (`make live-check`).
- **2026-12-05 — 5.24.1 (from 5.24.0) fixes the `DOM.sanitize` XSS**
  (GHSA-jrc7-96c5-q579, critical: removing an attribute from a live
  `NamedNodeMap` skipped the next one, so attribution HTML could keep an
  event handler). 5.24.1 shipped on 2026-11-11 as a 5.x backport; the
  2026-11-01 and 11-27 notes predate it or missed it ("a major version").
  CopilotKit's peer range is `^5`. Live: the map and its OpenFreeMap
  attribution render. Same day, `npm update dompurify` moved mermaid's copy
  3.4.17 → 3.5.1 (GHSA-hrxw-jjj6-2g2j, a `SAFE_FOR_TEMPLATES` bypass, new
  2026-12-03; we render mermaid with `securityLevel: "strict"` on our own
  docs). Still flagged: zod 3.25.76 (fixed only in 4.6.6, and the runtime is
  zod 3) and, through it, Better Auth and CopilotKit.
- **2026-11-03 — MapLibre's own layers, not deck.gl, for Phase 3**: ~2,000
  ZIP polygons and ~15,000 prescriber points render smoothly, and **feature
  state** (`setFeatureState({source, id: zcta}, {bin})` with `promoteId`)
  re-colors the whole state on a slider move without touching the source.
  deck.gl stays an option for arcs and extrusions later.
- **2026-11-03 — A `fitBounds` right after load can land far too wide**
  (zoom 7.2 instead of 9.3 for the same box, intermittently) while the
  container and padding settle. Fix: `resize()` and `setPadding()` just
  before fitting, and re-fit (rather than ease) when the panels' padding
  changes within 3 s of a fit. Checked over repeated loads.
- **2026-11-03 — A style switch (theme) drops custom sources and layers.**
  They are re-added on `style.load`, and a revision counter refills data and
  feature state.
- **2026-11-03 — Headless Chrome needs no flags for WebGL here**; forcing
  SwiftShader (`--use-angle=swiftshader`) left the map canvas black.
- **2026-11-07 — A map made in an effect must reset the state tied to it in
  the cleanup.** Next keeps the last pages in a hidden `<Activity>` (below):
  leaving Explore removes the map but keeps `ready`, `revision` and the fit
  memory, so the next map was painted before its style loaded ("Style is not
  done loading"), its pointer handlers never attached, and the stage stayed
  black. `MapCanvas` and `MiniMap` reset them when their map goes.
  `Map.remove()` does release the WebGL context (`loseContext`).

## Styling

- **2026-11-02 — CopilotChat's input overlay has no background**: once a
  conversation scrolls under it, text shows through the disclaimer. The
  overlay (`[data-testid="copilot-input-overlay"]`) gets a fade into the panel
  color.
- **2026-11-02 — Don't run `next build` while `next dev` is serving**: the dev
  server kept serving stale CSS (new rules missing) until restarted.
- **2026-11-01 — LightningCSS (in Tailwind v4 / Turbopack) drops unprefixed
  `backdrop-filter` with a literal value** and keeps only
  `-webkit-backdrop-filter`, which Chrome ignores: no blur anywhere. Writing
  both doesn't help. Routing the value through a variable
  (`backdrop-filter: var(--rs-blur)`) keeps both, as Tailwind's own
  `backdrop-blur-*` utilities do.
- **2026-11-01 — React Flow 12 keeps a node's measured size on the node
  object.** A graph rebuilt on every update (ours is a pure function of the
  run) must carry `measured` across rebuilds and apply `onNodesChange`, or
  rebuilt nodes stay `visibility: hidden` (they render only after a reload).
- **2026-11-01 — Shared SVG gradient ids break when the defining copy is
  `display:none`** (the logo in the rail, hidden on phones): per-instance ids
  via `useId`.
- **2026-11-01 — OpenFreeMap `dark` / `positron` styles** recolor cleanly by
  layer id and type before MapLibre loads them (`basemap.tsx`). The compact
  attribution starts expanded on wide screens; we fold it on load.

## Next.js

- **2026-12-18 — 16.5 flags the session read during a prefetch prerender.**
  Signing in showed a "Blocking Route" issue in the dev overlay: "encountered
  the unstable value `Date.now()` while prerendering" at Better Auth's
  `getSession`, from the `(app)` layout's `requireUser`. With Partial
  Prefetching, `headers()` can resolve during a runtime prerender (Next's
  `io()` docs, "Synchronous IO after request data"), so the clock read that
  follows is an error even inside `<Suspense>`. 16.4.6 didn't flag it. The
  page worked, `next build` passed, and the browser raised no page error, so
  the update's checks missed it. Fix: `await io()` (from `next/cache`) before
  the session read in `requireUser` and in the sign-in pages' redirect; the
  layout's `crypto.randomUUID()` then also runs at request time. All ten
  signed-in pages and the signed-in `/login` redirect load with no server
  error. `make live-check` now also fails on a dev overlay issue (the count in
  `nextjs-portal`'s shadow root, `[data-issues-count]`).
- **2026-12-18 — 16.5.3 (from 16.4.6).** 16.5.2 fixed eight advisories
  published 12-15, five high, and 16.4 got no backport: an unauthenticated DoS
  through automatic HEAD handling of streaming route handlers (our CopilotKit
  route is one), credential disclosure through Server Action redirect chains,
  build artifacts and Server Action keys exposed by an unsafe `distDir`, two
  image-optimization DoS, an XSS through cross-origin link prefetch, a
  middleware (proxy) auth bypass through duplicate query parameters, and
  Turbopack font fetching trusting compromised CAs. 16.5.3 only backports a
  test. Our `next.config.ts` sets none of the flags 16.5 removed
  (`experimental.lockDistDir`). `next dev` now keeps a second managed block in
  `web/AGENTS.md` (upgrade reminders); committed. A production build from a
  fresh install passed; the run stream still streams (`make live-check`).
- **2026-11-27 — 16.4.6 (from 16.4.3).** 16.4.3 fell under seven moderate
  advisories (16.4.5's security release: `use cache` leaks and poisoning,
  fallback-shell poisoning, response injection when forwarding fetched
  responses, an SVG check bypass, an Edge cookie header). `next build` then
  failed after compiling with `SecurityFatalError`, and `next dev` exited on
  its first start with an upgrade notice. 16.4.6 also gzips route handler
  responses: the run's `text/event-stream` comes back `content-encoding: gzip`
  and still streams (a Quick reply sampled every 250 ms grew in 11 steps over
  4.3 s). The recording route's WebM isn't compressed and `Range: bytes=0-99`
  answers 206 with 100 bytes. All ten main pages load without page errors;
  `make check` and `make build` pass. `npm audit` still lists other packages
  (Better Auth 1.7.28 has a patch; MapLibre's fix is a major version).

- **2026-11-07 — With Cache Components, navigating away keeps the page in a
  hidden React `<Activity>`.** Its effects are cleaned up and run again when
  the user comes back; its state (and refs) stay. Anything an effect creates
  must forget, in its cleanup, the state that described it (see Map).
- **2026-11-01 — Middleware is `proxy.ts` in Next 16** (Node runtime by
  default). Ours only checks the session cookie's presence (Better Auth's
  `getSessionCookie`); pages and routes verify the session themselves.
- **2026-11-01 — Session reads must sit behind `<Suspense>`** under Cache
  Components (reading `headers()` outside one fails the build). The `(app)`
  layout reads the session inside a boundary whose fallback is the static
  shell; `next build` reports every page as partial prerender.
- **2026-11-01 — Route type helpers (`LayoutProps`, `RouteContext`) are
  generated.** Deleting `.next/` breaks `tsc` until `next typegen` runs; the
  `typecheck` script runs it first.
- **2026-11-01 — The dev indicator sits over the left rail**; turned off
  (`devIndicators: false`).
- **2026-10-31 — Next 16.4 turns on Cache Components and Partial Prefetching by
  default.** `CopilotChat` calls `crypto.randomUUID()` while prerendering, which
  fails the build unless it sits under a `<Suspense>` boundary.
- **2026-10-31 — `create-next-app` 16.4.3 still scaffolds TypeScript 5**; we pin
  7.0.2. Biome is the linter (it needs no TypeScript API).

## Data sources

- **2026-11-03 — Valhalla's public server misreads `+` in a GET `json=`
  query** (Python's default JSON separators, URL-encoded): "Failed to parse
  json request". POST the JSON body instead. Matrix legs over 150 km are
  refused (error 154).
- **2026-11-03 — shapely 2.2's `coverage_simplify`** simplifies ZIP areas
  without gaps between neighbors; Texas's 1,989 ZCTAs go from 423k to ~150k
  vertices in about a second. pyshp reads the Census shapefile from memory,
  so the bridge needs no GDAL.
- **2026-11-03 — The demo pack's resonance index blanks ~30 % of Texas ZIP
  areas** (491 of 1,646 have 1–10 NBRx over the year). That is the small-cell
  rule doing its job; pooling or a longer window would fill some in.

- **2026-11-02 — CMS data-api latency swings widely**: the same `/stats` call
  answered in 0.5 s one hour and 66 s the next, and a 5,000-row page in 5–55 s.
  The Part D fetch sends a heartbeat ("waiting on CMS 40s") every 5 s, and the
  disk cache makes every repeat instant.
- **2026-11-02 — CMS data-api:** `column=` selects columns (a page of 5,000
  narrow rows in 0.8 s), `filter[g][condition][operator]=IN` with
  `filter[g][condition][value][]=…` filters a drug class, `/stats` gives
  `found_rows`. Pages of the by-drug table take ~5 s each.
- **2026-11-02 — PLACES ZCTA (2025 release)** has no state column (filter
  through the ZCTA → county file) and leaves transportation and food
  insecurity blank.
- **2026-11-02 — ACS 2024 5-year is the latest** (2025 answers 404); ZCTA
  geography is national-only in the API.
- **2026-11-01 — openFDA has no product named Velarin** (labels, Drugs@FDA,
  NDC).

- **2026-10-29 — The Census ACS API requires a key** (keyless requests redirect
  to `missing_key.html`). Free signup.
- **2026-10-29/30 — Public Overpass endpoints timed out** (40 s, two hosts).
  Points of interest come from Overture Maps (GeoParquet on S3, via DuckDB).
