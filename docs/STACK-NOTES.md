# Stack notes: deltas against the playbook

What we found building Resonance that differs from, or adds to,
[the MDA × CopilotKit playbook](https://github.com/jzamalloa1/intelligence-workbench/blob/dev/docs/MDA-COPILOTKIT-PLAYBOOK.md)
(last verified 2026-10-27 on CopilotKit 1.82.0 and MDA 0.9.5). Every entry is
dated and was checked against installed package source, not docs. Newest first
within each section.

## Versions in use

| Layer | Package | Version |
|---|---|---|
| Agent | `managed-deepagents` (project dep **and** CLI via `uvx`, see Makefile) | 0.10.0 |
| | `deepagents` / `copilotkit` (Python) / `ag-ui-langgraph` | 0.7.32 / 0.1.96 / 0.0.47 |
| | `langchain` / `langchain-core` / `langgraph` / `langsmith` | 1.4.7 / 1.7.3 / 1.2.19 / 0.14.16 |
| | `langchain-anthropic` / `langchain-openai` | 1.7.7 / 1.7.3 |
| | `mda dev` server | langgraph-api 0.18.0.dev12 (MDA's pin, not in our lock) |
| | Python / uv | 3.14.8 / 0.13.4 |
| Web | `@copilotkit/react-core`, `runtime` | 1.83.0 (exact) |
| | `@ag-ui/langgraph` / `client`, `core` | 0.0.44 / 1.0.2 (exact; the runtime's pins) |
| | `next` / `react` / `typescript` | 16.4.3 / 19.3.1 / 7.0.2 |
| | `maplibre-gl` / `zod` / `mermaid` | 5.24.0 / 3.25.76 / 11.17.2 |
| | `better-auth` + `@better-auth/passkey` / `auth` (CLI) | 1.7.14 / 1.7.14 |
| | `better-sqlite3` / `drizzle-orm` / `drizzle-kit` | 13.0.3 / 0.45.4 / 0.31.11 |
| | `@xyflow/react` / `motion` / `radix-ui` / `cmdk` / `sonner` | 12.12.0 / 14.9.0 / 1.8.1 / 1.1.1 / 2.0.8 |
| | `tailwindcss` / `@biomejs/biome` | 4 / 2.4.2 |

## CopilotKit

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

## Styling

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

- **2026-10-29 — The Census ACS API requires a key** (keyless requests redirect
  to `missing_key.html`). Free signup.
- **2026-10-29/30 — Public Overpass endpoints timed out** (40 s, two hosts).
  Points of interest come from Overture Maps (GeoParquet on S3, via DuckDB).
