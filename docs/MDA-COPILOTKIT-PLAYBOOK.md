# Playbook: building on Managed Deep Agents + CopilotKit

**The complete edition.** A field guide for a coding agent (or a person) starting a new app that
puts a **Managed Deep Agents (MDA)** agent behind a **CopilotKit** frontend. It holds everything
learned across three apps built on this stack: what works, what the docs get wrong, what breaks
silently, and the patterns behind a full-featured app (live run views, a shared canvas,
generative UI, approvals, background jobs, a browser agent, reports, memories, compliance). You
should not have to rediscover any of it.

**Where it comes from:**

| App | Built | Stack | What it taught |
|---|---|---|---|
| Intelligence Workbench ([public](https://github.com/jzamalloa1/intelligence-workbench)) | Oct 2026 | CopilotKit 1.78, MDA 0.9.0 | The core: the adapter subclass, subagent tracking, usage, keyed resumes, history, A2UI and sandboxed widgets |
| T-Minus (private) | Oct 22–27, 2026 | CopilotKit 1.82, MDA 0.9.5 | The factory entrypoint, `context`, the shared canvas, `useComponent`, MCP Apps, Intelligence |
| Resonance (this repo, private) | Oct 29 – Nov 9, 2026; stack updates Nov 19, 27, 30, Dec 5, 7, 11, 12, 18 and 22 | CopilotKit 1.85 → 1.93, MDA 0.10.2 → 0.11.6 | Native generative UI, Run Theater, async subagents, a browser agent, reports and exports, memories, compliance, accounts, a full visual polish |

The Workbench playbook (its `docs/MDA-COPILOTKIT-PLAYBOOK.md`) and T-Minus's addendum
(`docs/PLAYBOOK-ADDENDUM.md`) are the earlier editions; this one supersedes both. File links
below are relative to this repo (Resonance). Patterns that only exist in the Workbench say so.

**Last verified:** 2026-12-22, on MDA 0.11.6 and CopilotKit 1.93.1, the newest stable releases
that day ([§2](#2-versions-and-pinning); what changed since 1.85/0.10.2 is in
[§15.1](#151-what-changed-in-the-2026-11-19-update),
[§15.2](#152-what-changed-in-the-2026-11-27-update),
[§15.3](#153-what-changed-in-the-2026-11-30-update),
[§15.4](#154-what-changed-in-the-2026-12-05-update),
[§15.5](#155-what-changed-in-the-2026-12-07-update),
[§15.6](#156-what-changed-in-the-2026-12-11-update),
[§15.7](#157-what-changed-in-the-2026-12-12-update),
[§15.8](#158-what-changed-in-the-2026-12-18-update) and
[§15.9](#159-what-changed-in-the-2026-12-22-update)). The whole stack is in public beta and ships weekly.
Treat each claim as true on those versions, and re-check it against the **installed package
source** when versions move. The docs run ahead of the code, and sometimes they're simply wrong.
Every claim here was checked in source or live, and the dated evidence is in
[STACK-NOTES.md](STACK-NOTES.md).

---

## How to use this document

1. Read [§0 (the rules)](#0-the-rules) and [§1 (architecture)](#1-architecture--what-runs-where) before writing any code.
2. Follow [§3 (bootstrap)](#3-bootstrap-from-zero-to-a-streamed-answer) in order. Each step ends with a check.
3. Before each feature, read its section in §4–§8. Most features have a trap that costs hours.
   [§8](#8-feature-patterns-the-full-app) is the catalogue of whole features, with the files to copy.
4. When something breaks, start at [§11 (symptom → cause → fix)](#11-debugging-symptom--cause--fix).
5. Build every feature with a zero-cost check first ([§10](#10-testing-without-spending-money)). Then spend
   the smallest possible live model call to confirm it.
6. Work in phases, and keep a dated findings log of your own ([§16](#16-working-method)).

Sections:
[0 Rules](#0-the-rules) ·
[1 Architecture](#1-architecture--what-runs-where) ·
[2 Versions](#2-versions-and-pinning) ·
[3 Bootstrap](#3-bootstrap-from-zero-to-a-streamed-answer) ·
[4 Agent side](#4-agent-side-mda--deepagents) ·
[5 Models](#5-models) ·
[6 The adapter](#6-the-bridge-ag-uilanggraph-adapter) ·
[7 Frontend](#7-frontend-copilotkit) ·
[8 Feature patterns](#8-feature-patterns-the-full-app) ·
[9 Security](#9-security-checklist) ·
[10 Testing](#10-testing-without-spending-money) ·
[11 Debugging](#11-debugging-symptom--cause--fix) ·
[12 Performance](#12-performance) ·
[13 Cost](#13-cost-control) ·
[14 Production](#14-toward-production) ·
[15 Upgrades](#15-upgrading-the-stack) ·
[16 Working method](#16-working-method) ·
[17 File map](#17-reference-file-map)

---

## 0. The rules

Break any of these and you lose hours. Each one is explained further down.

1. **Talk to `mda dev` as a plain LangGraph server.** Use `LangGraphAgent` from
   `@ag-ui/langgraph`, with `graphId` set to `define_deep_agent(name=...)`. Do not add FastAPI or
   `add_langgraph_fastapi_endpoint`. MDA owns the server.
2. **Pin `@ag-ui/langgraph`, `@ag-ui/client` and `@ag-ui/core` to the exact versions
   `@copilotkit/runtime` depends on**, not npm latest. A caret range breaks every route.
3. **Every middleware implements both `wrap_*` and `awrap_*`** (or `before_*` and `abefore_*`). The
   server runs graphs async. A sync-only middleware passes its unit test and raises
   `NotImplementedError` on every real request.
4. **Subagent models get `disable_streaming=True`.** deepagents runs them inline. Their tokens
   surface at the run root, and parallel subagents splice into gibberish in the lead's message.
5. **Make `agent` a factory, and never set `backend`, `store`, `checkpointer`, `memory`, `skills`
   or `system_prompt`.** The runtime injects them; the prompt is `instructions.md`. The factory
   varies models, prompts and visible tools per run, never the graph's shape, and `name=` is a
   string literal.
6. **Send per-run settings as `context`, never `configurable` and `context` together**, and read
   it through one helper that falls back to a block the lead carries into subagents (under
   langgraph-api 0.18 they didn't receive it; on `mda dev` 0.10.5 they do).
7. **No CopilotKit frontend tool that starts a follow-up run.** Make UI actions *backend* tools that
   the browser renders and acts on. A frontend tool with a follow-up run ends the conversation on
   an assistant message, which Claude 5.5 rejects with a prefill 400. The exceptions are
   `useComponent` / `useFrontendTool` with **`followUp: false`**.
8. **Approvals are `interrupt_on` + `useInterrupt` on the standard path** (`emitInterruptOutcome:
   true`), with one headless hook for every kind. Resume with exactly one decision per action
   request, in order.
9. **Add the patched `LangGraphAgent` subclass on day one** (late tool names, keyed resumes,
   `context`), and the subagent tracker before you show subagent work.
10. **Identity is server-side; ownership is checked on every endpoint.** Stamp the user from a
    cookie, 404 anyone else's thread on every runtime path (matched by *last* segments), and
    close CopilotKit's `/threads…` endpoints on the local runner.
11. **Every state key a tool writes has a reducer**, and a tool that reads, changes and saves holds
    a per-thread lock. Models send tool calls in parallel; a plain key kills the run.
12. **Raw data never passes through the model.** Tools fetch in the agent process, upload files into
    the sandbox, and hand the UI artifacts by id. The LangSmith sandbox can reach package
    registries only.
13. **Derive the UI as pure functions of `agent.messages` and `agent.state`**, and save every canvas
    key in your history snapshot. What isn't in state is gone after a restart.
14. **Generative UI goes through CopilotKit's native markdown transport, with the catalog in the
    agent's prompt and nothing in the catalog that loads a URL or acts.** On 1.84+, every A2UI
    operation says `"version":"1.0"`.
15. **Prove each feature for free first** (stubbed runs, offline factory, parity tests), then with
    the smallest live call. A check that needs a scripted agent refuses to start against a real one.

---

## 1. Architecture — what runs where

```mermaid
flowchart LR
  B["Browser<br/>CopilotKit React<br/>map, charts, canvas"] -->|"AG-UI over SSE<br/>/api/copilotkit"| N["Next.js route<br/>CopilotRuntime library<br/>patched LangGraphAgent<br/>identity + ownership"]
  B -->|"REST, owner-checked"| A["Next APIs<br/>artifacts, threads, jobs,<br/>reports, memories, audit"]
  N -->|"LangGraph Server API<br/>threads, runs, stream"| M["mda dev :2024<br/>LangGraph server<br/>factory graph"]
  M -->|"internal token"| A
  A --> D[("SQLite<br/>users, threads, artifacts,<br/>memories, reports, audit")]
  M -->|"tools, runtime.backend"| S["LangSmith sandbox VM<br/>execute, files"]
  M -->|"models"| P["Anthropic / OpenAI"]
  A -->|"owner-checked proxy"| W["workspace bridge :2025<br/>127.0.0.1, token<br/>sandbox ls/read, previews"]
  W --> S
  A -->|"headless Chrome"| H["PDF / deck export<br/>browser agent sessions"]
```

- **Two processes at minimum, four in a full app.** `mda dev .` serves the agent on `:2024` (it
  compiles the project into `.mda/dev`, then runs an ordinary LangGraph server). `next dev` runs
  the UI and CopilotRuntime on `:3000`. A full app adds a small **workspace bridge** (FastAPI on
  127.0.0.1, an internal token) that reads the sandbox for the UI, and uses the web server's
  headless Chrome for exports and the browser agent. Start them together (`honcho` + a
  `Procfile`, `make dev`).
- **CopilotRuntime is an npm library in your API route**, not a service hosted by CopilotKit.
  Model keys live only in the agent process.
- **The agent calls back into the web app** through internal routes guarded by a shared token
  (`INTERNAL_API_TOKEN`): to store artifacts, record job progress, drive the browser. The web
  app owns the database; the agent owns none.
- **`mda dev` needs no beta access and no API key locally.** Only `mda deploy` is gated, on
  public-beta workspace access. `identity.py` gates deployed callers, not dev (a local request
  with no `x-api-key` still answers 200).
- **`CopilotKitMiddleware` (Python package `copilotkit`) composes into an MDA graph** through the
  author-settable `middleware=` field.
- **MDA's own docs say calling a deployed agent from your app "is not documented during beta".**
  That's about *deployed* agents. Local dev is a plain LangGraph server, and CopilotKit supports
  self-hosted LangGraph servers through `deploymentUrl` + `graphId`.
- **Why not FastAPI:** CopilotKit's Deep Agents quickstart serves a graph *you* compiled
  (`add_langgraph_fastapi_endpoint`). With MDA the platform owns the server, so that path means
  not using MDA. Its tricks (`copilotkit_customize_config(emit_tool_calls=…)`) don't apply; filter
  on the frontend instead.
- **CopilotKit Intelligence is optional.** It's a hosted persistence and observability layer
  (threads drawer, Inspector, realtime), reached from the runtime over a websocket. The agent
  never runs there. See [§7.9](#79-runners-local-vs-intelligence-and-history).

---

## 2. Versions and pinning

Verified working together on 2026-12-18 (Resonance; newest stable releases that day):

| Layer | Package | Version |
|---|---|---|
| Agent runtime | `managed-deepagents` (project dep; CLI run with `uvx`) | 0.11.6 (its `mda dev` runs langgraph-api 0.21.0rc2 on a Go core, MDA's own pin, and resolves the agent's packages itself, [§15.8](#158-what-changed-in-the-2026-12-18-update)) |
| | `deepagents` / `copilotkit` (Python) / `ag-ui-langgraph` | 0.7.54 / 0.1.97 / 0.1.0 |
| | `langchain` / `langchain-core` / `langgraph` / `langsmith` | 1.7.1 / 1.9.6 / 1.3.5 / 0.18.2 |
| | `langchain-anthropic` / `langchain-openai` | 1.9.1 / 1.7.4 |
| | Python / uv | 3.14.8 (pinned `3.14`) / 0.13.4 |
| Frontend | `@copilotkit/react-core`, `@copilotkit/runtime` | 1.93.1 (exact) |
| | `@ag-ui/langgraph` / `@ag-ui/client`, `@ag-ui/core` | 0.0.46 / 1.0.5 (exact: what runtime 1.93.1 pins) |
| | `next` / `react` / `typescript` | 16.5.3 / 19.3.1 / 7.0.2 |
| | `zod` | 3.25.76 (the runtime and generative UI are zod 3) |
| | `better-auth` + `@better-auth/passkey`, `better-sqlite3`, `drizzle-orm` | 1.7.31, 13.0.3, 0.45.4 |
| | `maplibre-gl` / `echarts` / `@xyflow/react` / `mermaid` | 5.24.2 / 6.1.0 / 12.12.0 / 11.17.2 |
| | `playwright-core` (installed Chrome) / `pptxgenjs` | exports, the browser agent, every check / 4.0.1 |
| Models | Anthropic | `claude-opus-5-5` lead, `claude-sonnet-5-5` worker and Quick lead, `claude-haiku-5-5` cheap |
| | OpenAI | `gpt-5.6-terra` lead/worker, `gpt-5.6-luna` cheap |

Earlier verified combinations: CopilotKit 1.78.0 + MDA 0.9.0 (Workbench, 2026-10-17); CopilotKit
1.82.0 + MDA 0.9.5 (T-Minus, 2026-10-27); CopilotKit 1.83.0 + MDA 0.10.0 (Resonance, 2026-10-31);
CopilotKit 1.85.0 + MDA 0.10.2 (Resonance v1.0.0, 2026-11-09); CopilotKit 1.89.0 + MDA 0.10.5
(Resonance v1.0.1, 2026-11-19); CopilotKit 1.90.2 + MDA 0.10.5 (Resonance v1.0.2, 2026-11-27);
CopilotKit 1.90.2 + MDA 0.10.7 (Resonance v1.0.3, 2026-11-30); CopilotKit 1.91.0 + MDA 0.10.7
(Resonance v1.0.4 and v1.0.5, 2026-12-06 and 12-07); CopilotKit 1.92.1 + MDA 0.11.1 (Resonance
v1.0.6, 2026-12-12).
Every CopilotKit release from 1.78 to 1.85 pins `@ag-ui/langgraph` 0.0.44 and `client`/`core`
1.0.2; 1.89 moves to 0.0.46 and 1.0.5, and 1.90 through 1.93 keep them. The adapter patches in §6 carry across all of them
(re-checked on 0.0.46 with `verify-adapter.ts`).

**CopilotKit 2.0** is in release candidates (`next` tag, rc.66 on 2026-11-19). Up to at least
rc.7 it couldn't be installed (it depended on `@copilotkit/markdown-renderer`, which wasn't on
npm). rc.66 resolves on npm (a dry-run install, nothing more), pins `@ag-ui/client`/`core` 1.0.5,
and its runtime **no longer depends on `@ag-ui/langgraph`**, so you'd pin that yourself:
**unverified**, try it in a copy of the project. 2.0 drops the `/v2` subpaths (imports from package roots),
renames the provider `CopilotKitProvider` (`agent` → `agentId`), ships styles from core, and
moves voice to the runtime's transcription service. Route every CopilotKit import through two
files of your own (`lib/copilotkit/react.ts`, `lib/copilotkit/runtime.ts`) so the move is small.

**Pinning rules**

- **Prefer releases at least two weeks old.** CopilotKit shipped 1.80, 1.81 and 1.82 in four
  days, and 1.84 broke every generative UI surface. If you take one sooner, run every check first
  ([§15](#15-upgrading-the-stack)).
- **`@ag-ui/*`: match what `@copilotkit/runtime` depends on.** Read
  `node_modules/@copilotkit/runtime/package.json`. A newer `@ag-ui/langgraph` imports exports an
  older `@ag-ui/core` lacks (every route 500s). A second `@ag-ui/client` duplicates `AbstractAgent`
  (`separate declarations of a private property '_debug'`). The app's path must hold one copy
  of each; make it part of `make check`, counting versions rather than trusting `npm ls`'s exit
  code (it exits 0 with two). On 1.89, CopilotKit's Managed Channels packages
  (`@copilotkit/channels-*` 0.12) nested their own `@ag-ui/*` 1.0.2 (loaded only through a dynamic
  import when channels are configured); 1.90's 0.13 share the app's copy. Leave the channels
  packages out of the count either way (Resonance's `make check-web` does both).
- **`LangGraphAgent` comes from `@ag-ui/langgraph`.** `@copilotkit/runtime/langgraph` is the v1
  SDK, deprecated in its own types.
- **zod 3 everywhere** in the web app. The runtime depends on `zod ^3.25` and the native
  generative-UI types are zod 3. If another library brings an optional `zod ^4` peer (Better
  Auth's `better-call`), point it at yours with `overrides` (`"better-call": {"zod": "$zod"}`).
- **Run the MDA CLI with `uvx`, pinned per project**: `uvx --python 3.14 --from
  managed-deepagents==0.11.6 mda dev .` (put it in the Makefile). A shared `uv tool install`
  upgrades every project at once, and the CLI and the project dependency drift apart.
- **Python: never `--prerelease allow`.** uv applies it globally and silently resolved langchain
  to an alpha. If a pre-release creeps in through a dependency, add `[tool.uv]
  constraint-dependencies = ["pkg<X.Y.0a0"]` for that one package. Don't set `prerelease =
  "disallow"`: `mda dev`'s `uv run --with langgraph-cli[inmem]` needs a package that only
  publishes pre-releases. Check: `grep -E '^version = "[0-9.]+(a|b|rc|\.dev)[0-9]+"' uv.lock`
  prints nothing.
- **uv 0.13 defaults to Python 3.15.** Pin with `uv python pin 3.14` until the stack is verified
  on 3.15. `mda` needs Python ≥ 3.11.
- **TypeScript 7 works with Next ≥ 16.3** (`next build` runs the project's `tsc` CLI). TS 7 has no
  JavaScript API, so use a linter that doesn't need one (Biome). `create-next-app` 16.4 still
  scaffolds TypeScript 5: pin 7 yourself.

---

## 3. Bootstrap: from zero to a streamed answer

### 3.1 Repo hygiene first

Commit this `.gitignore` **before** any other file:

```gitignore
.env
.env.*
!.env.example
.mda/
*.sqlite
*.sqlite3
.venv/
node_modules/
.next/
data/artifacts/
data/cache/
data/browser/
```

Keep an `.env.example` with names only. Never echo a key value; check presence with
`[ -n "$(printenv ANTHROPIC_API_KEY)" ] && echo SET || echo unset`. Ask for keys only once the
scaffold is ready to use them. Work on `feat/*` branches from `dev`, merge back to `dev`, and
release `dev` → `main` with a tag ([§16](#16-working-method)).

### 3.2 Python: one uv workspace

A root `pyproject.toml` is the uv workspace (ruff, pytest, honcho), with `agent/` (and
`bridge/`, if you have one) as members. `mda dev` works with the agent as a workspace member;
its build copies only `agent/`.

```bash
uv python pin 3.14
uvx --python 3.14 --from managed-deepagents==0.11.6 mda init agent
# mda init pins managed-deepagents==X and writes agent/.env with placeholders:
# relax the pins, and replace agent/.env with a symlink to the root .env.
ln -sf ../.env agent/.env
cd agent && uv add "managed-deepagents>=0.11.6,<0.12" "copilotkit>=0.1.97" langchain-anthropic langchain-openai
```

A file's **location** decides its role in an MDA project:

| File | Role |
|---|---|
| `agent.py` | `agent = <factory>` returning `define_deep_agent(...)`. Keep it thin. |
| `instructions.md` | The lead's system prompt. You can't set `system_prompt`. |
| `sandbox/__init__.py` | `sandbox = define_sandbox(...)`. Without it, `execute` always fails. |
| `sandbox/setup.sh` | Baked into a sandbox snapshot when `mda dev` starts and on save. |
| `skills/<name>/SKILL.md` | Frontmatter `name` must equal the directory name. Every agent sees the list and reads a skill when a task needs it. |
| `memory.py`, `identity.py` | Durable memory (shared, [§4.8](#48-memory-and-identity)); deployed-caller auth. |
| `browser.py` | `define_browser(...)`: MDA's hosted browser ([§4.14](#414-browser-agents)). |
| `schedules/`, `channels/` | Static literals only. Schedules fire only when deployed. |

### 3.3 The agent: a factory from day one

```python
# agent/agent.py
from copilotkit import CopilotKitMiddleware
from deepagents import SubAgent
from langchain.agents.middleware import TodoListMiddleware
from langgraph_sdk.runtime import ServerRuntime
from managed_deepagents import DeepAgentDefinition, define_deep_agent

def agent(runtime: ServerRuntime) -> DeepAgentDefinition:
    context = factory_context(runtime)          # {} for schema lookups and state reads
    role = "quick" if context.get("depth") == "quick" else "lead"
    specialists: list[SubAgent] = subagents()   # a named, annotated list: mda build reads subagents=[...] statically
    return define_deep_agent(
        name="myagent",                         # a string LITERAL (== graph id == CopilotKit agentId)
        model=model_for(role),                  # an instance, not "provider:model"
        tools=[...],
        subagents=[*specialists],               # same list every call
        interrupt_on={...},                     # approvals, per tool
        middleware=[RunContextMiddleware(), CopilotKitMiddleware(), TodoListMiddleware(), ...],
    )

def factory_context(runtime) -> dict:
    """MDA 0.10 passes .context; 0.9 passed .execution_runtime.context. Read both."""
    context = getattr(runtime, "context", None)
    if context is None:
        context = getattr(getattr(runtime, "execution_runtime", None), "context", None)
    block = context.get("myapp") if isinstance(context, dict) else None
    return dict(block) if isinstance(block, dict) else {}
```

- MDA calls the factory on **every invocation**, and also for schema lookups
  (`assistants.read`) and state reads (`threads.read`) with **no context**. It must return the
  **same graph shape every time**: vary models, prompts and hidden tools, never nodes or
  subagents. Hide a tool with a middleware rather than removing it.
- `name=` must be a static string literal (`mda build`: "must be a static string literal").
- An exception inside it surfaces only as "agent factory failed". Test it offline: call it with
  a stub runtime and inspect the definition and its middleware.
- Cache anything expensive it builds (`@cache` the subagent specs).
- A **static** definition (not a factory) on 0.10.2–0.11.6 needs `name=`, its prompt in
  `instructions.md`, and no `instructions`/`sandbox` arguments; the only author fields are
  `name`, `model`, `tools`, `middleware`, `subagents`, `permissions`, `interrupt_on`,
  `response_format`, `context_schema`, `cache`, `debug`, `metadata`, `disable_memory`, and since
  0.11.4 `skills` (a path to one skill or a folder). Re-read
  `inspect.signature(define_deep_agent)` after every bump.

**Check:** `make agent` (or `uvx … mda dev agent --no-browser`), then
`curl -s -X POST http://127.0.0.1:2024/assistants/search -H 'content-type: application/json' -d '{}'`
lists `myagent` (and, on 0.10, `myagent--general-purpose`: see [§4.4](#44-async-subagents-background-jobs)).

### 3.4 The web app

```bash
npx create-next-app@latest web --ts --tailwind --app     # then pin typescript 7
cd web
npm i -E @copilotkit/react-core@1.93.1 @copilotkit/runtime@1.93.1 \
        @ag-ui/langgraph@0.0.46 @ag-ui/client@1.0.5 @ag-ui/core@1.0.5 zod@3.25.76
npm i -D playwright-core          # zero-cost browser checks, exports, the browser agent (installed Chrome)
ln -sf ../.env .env.local
```

Next 16 differs from what you were trained on: read `node_modules/next/dist/docs/` before
writing route code. 16.4 turns on **Cache Components**: `CopilotChat` calls
`crypto.randomUUID()` while prerendering, so it must sit under a `<Suspense>` boundary, as must
any read of the session, `params` or `searchParams` ([§7.14](#714-nextjs-16)).

`lib/copilotkit/runtime.ts` and `lib/copilotkit/react.ts` re-export everything you use from
`@copilotkit/runtime/v2` and `@copilotkit/react-core/v2`; nothing else imports CopilotKit.

`app/api/copilotkit/[[...slug]]/route.ts` (minimal; hardening in [§9](#9-security-checklist)):

```ts
import { CopilotRuntime, createCopilotRuntimeHandler } from "@/lib/copilotkit/runtime";
import { MyLangGraphAgent } from "@/lib/agent/my-agent";        // the subclass, §6
import { HistoryRunner } from "@/lib/server/history-runner";     // durable history, §7.9

const handler = createCopilotRuntimeHandler({
  runtime: new CopilotRuntime({
    agents: { myagent: new MyLangGraphAgent({ deploymentUrl: process.env.LANGGRAPH_URL ?? "http://127.0.0.1:2024", graphId: "myagent", emitInterruptOutcome: true }) },
    runner: new HistoryRunner(),
    identifyUser,                        // from the stamped user; the local runner's thread endpoints use it
  }),
  basePath: "/api/copilotkit",
});
export const GET = handler, POST = handler, PATCH = handler, DELETE = handler;   // the threads drawer renames and deletes
export const maxDuration = 300;   // runs stream for minutes
```

Provider and chat:

```tsx
import { CopilotKit, CopilotChat } from "@/lib/copilotkit/react";   // CopilotKit = the v1-compatible provider from /v2

<CopilotKit
  key={`${runner}:${user.id}`}           // a new runner or user = a new instance (§7.7)
  runtimeUrl="/api/copilotkit" agent="myagent" threadId={threadId}
  useSingleEndpoint={false} enableInspector={false}
  headers={() => ({ "x-depth": depth })} // evaluated per request
  defaultThrottleMs={50}                 // §12
  generativeUI={GENERATIVE_UI}           // §7.6
>
  <NoStateRenders />                     // §12: drop when CopilotKit stops copying state per message
  <Suspense><CopilotChat agentId="myagent" messageView={MESSAGE_VIEW} /></Suspense>
</CopilotKit>
```

**Check:** a one-line question ("reply OK") streams back. This costs one model call.

### 3.5 Day-one additions (before features)

1. The `LangGraphAgent` subclass ([§6.1](#61-the-subclass-you-need-from-day-one)), sending everything as
   `context` ([§6.7](#67-configurable-and-context-cant-be-combined)).
2. `RunContextMiddleware` outermost ([§4.3](#43-subagents)), a tool-error middleware
   ([§4.10](#410-errors-make-failures-readable); MDA adds its own since 0.10.5, so add none there),
   `FriendlyErrorMiddleware`, and
   `ModelCallLimitMiddleware(run_limit=…)` (MDA removed its own recursion limit, so this is the
   only ceiling on a run).
3. Identity stamping and ownership checks in the route ([§9](#9-security-checklist)), and the history
   runner ([§7.9](#79-runners-local-vs-intelligence-and-history)).
4. A wildcard tool renderer, `useRenderTool({ name: "*" })`, and the Inspector off behind
   `NEXT_PUBLIC_ENABLE_INSPECTOR`.
5. The CopilotKit shims for the version you're on: `NoStateRenders` (still needed on 1.93.1), on
   ≤ 1.89 `KeepChatSurfaces`, and on ≤ 1.87 the non-virtualized message list ([§7.2](#72-the-chat),
   [§12](#12-performance)).
6. `N_JOBS_PER_WORKER=8` in the environment of `mda dev`, or a second conversation's run waits
   for the first to finish.
7. A `Makefile`: `install`, `dev` (all processes via `honcho`), `check` (every zero-cost check,
   [§10](#10-testing-without-spending-money)), `mermaid`, `generated`, `build`. One `verify-*.ts` per
   feature, all run by `make check`.
8. Architecture diagrams in `docs/architecture/` (system, agent, UI, one query end to end), rendered
   by a script in `make check`, updated on every merge.

---

## 4. Agent side (MDA + deepagents)

### 4.1 Middleware

- **Implement both hooks and share the logic** (a private `_merge` used by `wrap_model_call` and
  `awrap_model_call`). For blocking work in an async hook, `await asyncio.to_thread(...)`.
- **Order is explicit; write the reason next to each entry.** Resonance's lead, outermost first:

  | # | Middleware | Why there |
  |---|---|---|
  | – | MDA's `ToolErrorMiddleware` | added by MDA (since 0.10.5) ahead of everything, on the lead and each subagent: a failing tool becomes its result, not a dead run (§4.10) |
  | 0 | `RunContextMiddleware` | records each `task` call id for the lanes, and carries the run's context into subagents (§4.3) |
  | 1 | `CopilotKitMiddleware()` | shared state and frontend tools before anything inspects the request |
  | 2 | `TodoListMiddleware()` | `write_todos` and `todos` state; MDA and deepagents don't add it |
  | 3 | Canvas state | declares every state key the UI reads, with reducers (§4.6) |
  | | App context | the user's view (map, selection, sliders) on the **latest user message**, not the system prompt, so the cached prefix survives a slider move (§6.9) |
  | | LabelGuard | checks drafts in `wrap_tool_call` (after approval, before the tool runs), flags replies in `after_model` |
  | 4 | Workspace | re-lists sandbox files after file-touching tools; forwards console events |
  | 5 | Generative UI prompt | appends the a2ui catalog (static, so cached) |
  | | Provider prompt | appends the provider's steering block |
  | | Memories | appends the user's facts and constraints (per user, so after the static blocks) |
  | 6 | `FriendlyErrorMiddleware` | *outside* the model call it protects |
  | 7 | `ModelCallLimitMiddleware` | the run ceiling |
  | 8 | `ProviderSwitchMiddleware(role)` | innermost of ours: swaps the model per call |

- **deepagents appends its own tail** after all author middleware: skills, prompt caching, memory
  and human-in-the-loop. You can't put yours after it.
- **`after_model` hooks run innermost first**, so deepagents' human-in-the-loop interrupts before
  any of your `after_model` hooks see the tool call. To check a tool call's arguments before it
  runs, use `wrap_tool_call` (it runs after approval).
- **Subagents don't inherit the lead's middleware.** List what each needs in its spec.
- **MDA injects `runtime.backend` into author hooks** (`request.runtime.backend`), as it does
  for tools.
- **Static prompt blocks first, per-user blocks after, per-turn context on the message**: the
  prompt prefix stays cacheable.

### 4.2 `write_todos` / plan board

Neither MDA nor deepagents' default profile includes `TodoListMiddleware`. Add it, and `todos`
appears in state as `[{content, status}]` and streams in `STATE_SNAPSHOT`. A plan board is a pure
render of `state.todos`; a replay derives it from the last `write_todos` call up to a point.

### 4.3 Subagents

```python
{
  "name": "epidemiologist",
  "description": "Pulls disease burden for a state … several can run in parallel.",  # the lead routes on this
  "system_prompt": EPIDEMIOLOGIST,      # not inherited
  "tools": [fetch_places, fetch_acs],   # not inherited; adds to the base filesystem stack
  "model": model_for("worker", stream=False),            # rule 4
  "middleware": [ProviderPromptMiddleware(), FriendlyErrorMiddleware(),   # MDA adds tool errors
                 ProviderSwitchMiddleware("worker", stream=False), HideToolsMiddleware({"execute"})],
}
```

- **Subagents run inline, inside the lead's `task` tool** (`invoke()`; deepagents 0.7.41 streams
  a compiled one, to record where its checkpoints saved), not as a subgraph. Consequences:
  - their LLM token events surface at the run root, so set `disable_streaming=True`;
  - their messages never enter the lead's LangGraph thread ([§6.3](#63-subagent-work-vanishes-unless-you-keep-it));
  - their tool calls show up one graph level deeper (path `tools:<id>|tools:<id>`), and that `|`
    is how you tell them apart;
  - with non-streaming models, **a subagent's tool calls reach the browser only when they
    finish** (the adapter emits START/ARGS/END from `on_tool_end`). Live progress can't be keyed
    to a call the browser hasn't seen, so key it to the delegation: `RunContextMiddleware`
    records the `task` call id, and your progress events carry it as `task`.
- **Whether a subagent sees the run's `context` depends on the server.** Under langgraph-api 0.18
  (`mda dev` 0.10.0–0.10.2) `get_runtime().context` inside a subagent was empty: tools couldn't
  tell whom the run was for, and a provider switch silently fell back to the default. Under
  langgraph-api 0.19.0rc1 (`mda dev` 0.10.5) it holds the lead's block (checked live, 2026-11-19);
  plain LangGraph always passed it. Keep the fix either way: an outermost `RunContextMiddleware`
  sets the lead's context block in a `ContextVar` around every tool call (the subagent runs inside
  `task`, so its model calls and tools inherit it), and one helper reads the runtime first, then
  the ContextVar.
- **Subagent state reaches the lead** through `task`'s `Command` update, for keys both schemas
  declare (unchanged keys are skipped). Parallel subagents writing the same key need a reducer.
- **Every subagent gets the filesystem tools**, plus **`execute` when a sandbox is attached**,
  whatever its `tools` says. To take a tool away, filter it out of every model request and refuse
  a forced call (`HideToolsMiddleware`). Keep `interrupt_on` inherited so removing the middleware
  by mistake fails closed.
- **Subagents inherit the lead's `interrupt_on`.** An interrupt raised inside a subagent surfaces
  on the lead's thread, and resuming it continues the subagent, edited arguments included.
- **`mda build` reads `subagents=[...]` statically** (to find async ones) and warns on a call
  there: bind the list to a name annotated `list[SubAgent]` and spread it.
- **Fan-out multiplies cost.** N subagents × M searches × K results. Bound it in the prompts,
  framed as a cost trade-off. Give a Quick mode no subagents at all (hide `task`).
- **Soft instructions get skipped.** "Write notes as you go" produced zero files; "write exactly
  one `/research/<topic>.md` with findings, numbers and sources" works.
- **Who writes what the user watches stream:** a subagent never streams, so anything with a live
  preview (a report, a dashboard) is written by the lead. A specialist can review and return edits.

### 4.4 Async subagents (background jobs)

MDA 0.10 runs an `"async": True` subagent as **its own graph and thread**: the lead starts it with
`start_async_task`, keeps talking, and is woken when it's done.

- **Declaration (0.10.2–0.11.6):** an inline dict in `define_deep_agent(subagents=[...])` whose `name` and
  `"async": True` are literals written **after** any spread, or `mda build` fails:
  `subagents=[*specialists, {**region_scanner(), "name": "region-scanner", "async": True}]`.
- MDA builds it as `<agent>--<name>` from the **lead's** definition: `model`, `tools`,
  `permissions`, `interrupt_on` and `mcp` are inherited unless the spec sets them. **Set `tools`
  and `interrupt_on: {}`**, or the job gets the lead's whole toolset and approvals. `middleware` is
  the spec's own, `memory` none, the prompt is the spec's `system_prompt`. MDA also adds an async
  `general-purpose` (`<agent>--general-purpose`) by itself, and the lead gets
  `start_async_task`, `check_async_task`, `update_async_task`, `cancel_async_task`,
  `list_async_tasks`. State gains an `async_tasks` key.
- **What a job gets:** its own thread (metadata `parent_thread_id`, `subagent_name`, copied into
  the run's `config["metadata"]`), **the lead's run context** (no carrying needed), and the
  conversation's **sandbox**. `runtime.thread.id` is the job's thread.
- **How it reports back:** if the lead's thread is idle, deepagents starts a run on it
  (`multitask_strategy="reject"`) whose input is a **user-role** message of text blocks: a note,
  then `<task-notification><task-id>…<agent-name>…<status>…<result>…`. If the lead is busy,
  nothing starts; the lead reads the update before its next model call. **The browser never
  streams that wake-up run**: poll the lead's thread status and catch up
  ([§8.9](#89-background-jobs)). Show a notification as a chip, not as a user bubble, and don't
  count it as a new turn.
- **Progress:** a job's thread stream (`GET /threads/{id}/stream`, langgraph-api 0.19) replays only
  the run's own stream modes, and jobs aren't created with `custom`. So tools in a job POST their
  progress to the web app (an internal route), which the jobs tray polls. Detect "I'm in a job"
  from `parent_thread_id` in the run metadata.
- **`mda dev` loses job threads on a restart**: treat a job whose thread answers 404 as lost. On
  0.10.2 it could keep the lead's thread while losing unsaved job threads; on 0.10.5–0.11.6 a
  restart starts with no threads at all ([§15.1](#151-what-changed-in-the-2026-11-19-update)).
  Plain `langgraph dev` on 0.10.7's server version (0.19.0rc11) keeps them, so it's `mda dev`'s doing.

### 4.5 Sandbox

```python
# sandbox/__init__.py
from managed_deepagents import define_sandbox
sandbox = define_sandbox(idle_ttl_seconds=600, default_timeout=600)
```

- **The sandbox makes `execute` real.** Without one, `execute` is listed but every call errors.
  The feature is gated per organization (`SandboxAuthenticationError: Sandbox feature is not
  enabled`, which the UI shows as "An internal error occurred").
- **Egress is limited to package registries and GitHub** (non-Enterprise workspaces): `pypi.org`
  answers, `example.com` and any data API don't (DNS returns a proxy address). A per-sandbox
  `proxy_config` allow list does **not** widen it; only a LangSmith support ticket (an egress
  exemption) does. So **anything that needs the web runs in the agent process**, and the tool
  uploads the files into the sandbox (`await runtime.backend.aupload_files([(path, bytes)])`).
  The same wall applies to MDA's hosted browser ([§4.14](#414-browser-agents)) and to anything the
  sandbox would need from your web app.
- **Tools reach the sandbox through `runtime.backend`**: MDA's lazy per-thread backend
  (`aupload_files`, `aexecute`, `adownload_files`; `.id` is `pending:…` until first use, then the
  sandbox's name, which the UI's file browser needs).
- **Files are not in agent state when a sandbox is attached.** Build a workspace view from a
  middleware that re-lists the sandbox after file-touching tools and writes a `workspace` state key
  (path, size, mtime, which call made it), plus a bridge that reads files for previews
  ([§8.2](#82-workspace-explorer-and-live-console)).
- **Preinstall packages with `sandbox/setup.sh`.** It's baked into a recipe snapshot
  (`dev-<hash>--setup-<hash>`) at startup and on save; confirm with `await Client().sandboxes.list_snapshots()` (langsmith ≥ 0.18).
  The box: Python 3.14, 1 vCPU, 2 GB, 16 GB disk; the system Python is "externally managed", so
  `pip install --break-system-packages`. Existing sandboxes keep their old snapshot.
- **Live stdout needs the sandbox client.** deepagents' `execute` returns output at the end.
  `AsyncSandbox.run(cmd, on_stdout=…, on_stderr=…)` streams, but the callbacks are **synchronous**
  (called in the WebSocket loop): buffer and flush from a task.
- **A streamed run can lose a command's exit.** Live, a script finished in seconds, but
  `AsyncSandbox.run(on_stdout=…)` waited half an hour and then raised `CommandNotFound`; `timeout`
  didn't cut it short. Wrap the command to leave its exit code in a marker file
  (`( cmd ); code=$?; echo $code > /tmp/exit-<id>; exit $code`), poll the marker through the
  backend's plain `aexecute` every few seconds, and end the run from it if the stream hasn't closed
  shortly after. Route every streamed command through that one helper.
- **Same-turn tool calls run concurrently.** A `write_file` and an `execute` in one turn race
  ("No such file or directory"). Make `execute` wait for its turn's unanswered writes in code
  (`WriteBeforeExecuteMiddleware`, Workbench), or keep model-written code to "write one script,
  run it once".
- **Trusted scripts don't need approval; model-written code does.** Fixed pipeline scripts ship
  with the agent (a `trusted/` folder or a skill), and tools run them through the backend; only
  `execute` (the model's own code) is gated.
- **Lifetime:** `idle_ttl_seconds` *stops* the sandbox; the disk survives and restarts on the next
  command. Deletion comes `delete_after_stop_seconds` later: MDA 0.10.7 asks for 30 days (the
  API's maximum); 0.10.5 left the server's 14.
- **A thread is bound to its sandbox (0.10.7).** On first use MDA records the sandbox's name and
  id in the thread's metadata (`ls_mda_sandbox_binding`, under `mda dev` too). If that sandbox is
  later gone, or its name holds a different one, MDA raises `SandboxMissingError` instead of
  quietly creating an empty sandbox. Inside a tool it reaches the model as a tool error (MDA's
  `ToolErrorMiddleware`), and the model can tell the user to start a new conversation; anything
  of yours that opens the sandbox outside a tool must catch it. Under `mda dev` a restart drops
  the thread and its record, so the sandbox is adopted again by its name (checked live).
- **`define_sandbox(resolve=fn)` (0.10.7)** picks each run's sandbox from the factory's runtime,
  once per run, at its first sandbox use. Returning `None` runs it without a sandbox: MDA hides
  `execute` from the model (a middleware named `mda-sandbox-resolve`) and file tools use state.
- **`existing_sandbox` and `recreate_if_missing` (0.11).** `define_sandbox(existing_sandbox=name)`,
  usually on the definition `resolve` returns and on every run of the thread, opens a sandbox you
  name instead of the thread's own; MDA binds the thread to it but never creates it. It reaches any
  sandbox the deployment's key can, another thread's included: take the name from something the
  agent trusts, never from a caller. `recreate_if_missing=True` accepts losing a deleted sandbox:
  MDA creates a fresh one instead of raising `SandboxMissingError` (not with `existing_sandbox`).
- **Async subagents open their lead's bound sandbox (0.11)** when they share its scope and name
  none of their own; one naming a different existing sandbox, or a lead bound to several, fails
  rather than guess.

### 4.6 Tools

- **A tool that changes state returns a `Command`** with the state update and its `ToolMessage`
  (`Command(update={"map": …, "messages": [ToolMessage(…, tool_call_id=runtime.tool_call_id)]})`).
  Keep the message short and factual: the model reads it.
- **`ManagedToolRuntime` extends LangGraph's `ToolRuntime`**: `runtime.state`, `context`,
  `config`, `store`, `tool_call_id`, `backend`, `thread`. A tool reads the approved plan, the
  user's view or the demo mask from `runtime.state`.
- **Models send tool calls in parallel**, including several calls to the same tool. Two values
  for one plain state key in one step is `INVALID_CONCURRENT_GRAPH_UPDATE`: the run dies, and the
  thread's state can't even be read until the key has a reducer. **Every state key a tool writes
  gets a reducer** (merge by id, newest wins, …), and a read-modify-write tool takes a
  per-conversation `asyncio.Lock`. Say "one call at a time" in the tool's description too.
- **A tool exception ends the run** (AG-UI `RUN_ERROR`): the ToolNode doesn't turn it into a
  result. A tool-error middleware does, and lets `GraphBubbleUp` (interrupts) through. MDA 0.10.5
  adds langchain's own ([§4.10](#410-errors-make-failures-readable)); before it, write one.
- **Validate arguments with Pydantic and refuse with an instruction.** A validator that says
  what to do instead ("unit "%" is the value's unit…: omit unit for a count, put a relative change
  in delta with delta_unit "%"") gets fixed on the next call; a vague error gets retried as is.
- **Raw data stays out of the model.** A fetch tool returns a summary (rows, columns, a few
  numbers, where the file is); the data goes into the sandbox or into an **artifact**: the tool
  POSTs it to the web app's internal API (token-guarded), gets an id, and puts the id in state.
  The browser fetches the artifact by id, owner-checked. Artifacts carry their provenance (`from`:
  file, tool call, script) for lineage ([§8.11](#811-lineage-and-replay)).
- **Progress events:** inside a tool, `await adispatch_custom_event("myapp.progress", {...})`. The
  adapter forwards it as an AG-UI `CUSTOM` event, from the lead or a subagent. Carry the tool call
  id and the delegation id (`task`) so the UI can attach it ([§6.10](#610-custom-events)).
- **Heartbeat slow external calls** ("waiting on CMS 40s" every 5 s) and cache their results on
  disk; public data APIs swing from 0.5 s to a minute.
- **`mda dev` runs a copy of `agent/` from `agent/.mda/dev/`.** Paths built from `__file__` point
  into that copy: find shared folders (data, cache) by walking up.

### 4.7 Human-in-the-loop (`interrupt_on`)

```python
interrupt_on={"execute": InterruptOnConfig(allowed_decisions=["approve", "edit", "reject"],
                                           description=describe_execute)}   # callable: (tool_call, state, runtime) -> str
```

- This raises a **LangGraph interrupt** through LangChain's `HumanInTheLoopMiddleware`. It is
  *not* a tool. The payload is `{action_requests, review_configs}`; the resume value is
  `{"decisions": [...]}`, **exactly one per action request, in order**. Decisions:
  `{"type":"approve"}`, `{"type":"reject","message":"…"}`,
  `{"type":"edit","edited_action":{"name":…,"args":{…}}}`, where `args` is **the tool's own
  argument shape** (for `propose_focus_areas(proposal)`, `{"proposal": {...}}`).
- Several calls needing approval in one model turn arrive as **one** interrupt with several action
  requests: review them together (a schema mapper approving every file's mapping at once).
- **Per-call approvals** (each gated call its own interrupt): add
  `HumanInTheLoopMiddleware(interrupt_on=…, interrupt_mode="per_call")` yourself; MDA has no
  switch. Payloads are then `{type: "tool_approval", …}`; the keyed resume answers them.
- **Gate app actions, not just `execute`**: a schema mapping, focus areas, an outreach draft
  (an MLR gate). Render each approval where it belongs (the canvas, the data room, the draft)
  through one headless hook ([§7.4](#74-approvals-useinterrupt)). Gating something the agent calls
  constantly turns every run into a click-fest.
- **A tool that calls `interrupt()` itself runs again from the top on resume.** Make everything
  before the `interrupt()` idempotent (opening a browser window, uploading a file).

### 4.8 Memory and identity

- **MDA's agent memory is shared across the whole deployment** (`/memories/agent/AGENTS.md`, read
  into every run for every caller): treat it as untrusted, never store personal data there, never
  let memory grant authority. The per-user layer mounts only for trusted identities (a Studio user,
  a managed Slack DM), which a browser through CopilotKit is not.
- **Per-user memory is your own store.** Facts and **hard constraints** per user in SQLite, behind
  an API scoped by the cookie user. The server-side agent class adds them to every run's `context`
  (replacing anything the browser sent); a middleware appends them to the prompt framed as facts,
  not instructions. **Constraints are enforced in code** (scoring, filters, a guard middleware), not
  only stated in the prompt.
- **Saving is the user's call.** A fact the agent proposes saves itself only when the user's own
  live message said "remember" ([§7.12](#712-live-run-or-history)); anything else waits for a click,
  so text from a web page can't plant itself in every later prompt. A Memories page lists and edits
  them.
- Restart `mda dev` after adding `memory.py`, `identity.py`, `browser.py`, `skills/`,
  `schedules/` or `channels/`: they're discovered at compile time.

### 4.9 Configuration and environment

- **The project `.env` overrides exported shell variables** (`LLM_PROVIDER=openai mda dev .` does
  nothing). `mda` reads only the agent project's own `.env`: symlink it to the root one.
- `MDA_TELEMETRY_DISABLED=1` stops PostHog telemetry. `N_JOBS_PER_WORKER=8` lets `mda dev` run
  more than one run at a time ("Starting 1 background workers" otherwise; a second conversation
  sits `pending`).
- **Per-run settings travel as `context`** ([§6.7](#67-configurable-and-context-cant-be-combined)):
  the factory sees only `context`, and given only `context` the server copies it into
  `configurable`, so `get_config()` readers keep working. Namespace your block
  (`context = {"myapp": {user_id, depth, provider}}`); keys are snake_case.
- **Anything in the run context can land in the prompt**: CopilotKitMiddleware's "App Context" note
  falls back to the whole runtime context when the run has no CopilotKit context. Keep it small and
  stable per conversation; per-turn UI state goes through `useAgentContext`.
- **Thread ids must be UUIDs** ("Failed to create thread: HTTP 422 … must be a UUID"); hand-written
  test runs too.
- A conda env may set `VIRTUAL_ENV`; uv's "does not match the project environment" warning is
  harmless (`unset VIRTUAL_ENV` in the Makefile).

### 4.10 Errors: make failures readable

- **`FriendlyErrorMiddleware`:** catch provider errors at the model-call boundary and return an
  `AIMessage` that explains the failure (bad key, no credits, rate limit), so the run completes
  with the cause in the transcript. Catch `langchain_core.exceptions.ModelAPIError` **and** each
  SDK's `APIError` (an error inside an accepted stream is the SDK's own class).
- **A hand-built `AIMessage` must carry `response_metadata={"stop_reason": "end_turn"}`**, or the
  run ends `INCOMPLETE_STREAM` ("text messages are still active").
- **HTTP 200 with `stop_reason: "refusal"`** (a Claude 5.5 safety decline) is a case to explain;
  drop any partial tool calls.
- **Tool errors:** a failing tool becomes its `ToolMessage` (status error, a short reason), not a
  dead run; interrupts pass through. **MDA 0.10.5 adds langchain 1.5's `ToolErrorMiddleware`** to
  the lead and every declared subagent, outermost (text `Error: <tool> failed: <Type>: <message>`;
  a connection that needs sign-in still ends the run, on purpose). Don't add your own with the
  same `name`: LangChain refuses two middleware with one name, so the graph never builds and every
  run answers 500, which only a compile through MDA's path catches
  ([agent/tests/test_mda_compile.py](../agent/tests/test_mda_compile.py)). deepagents' own
  general-purpose subagent gets it only when MDA gates MCP credentials. On MDA ≤ 0.10.2, write one
  (Resonance v1.0.0 had `agent/middleware/tool_errors.py`). Since 0.11 the errors that end the run
  share a public base, `RunEndingError`: raise a subclass (`from` the original) from a tool or a
  middleware when no retry can help, and MDA's middleware lets it end the run.

### 4.11 Context growth and summarization

- deepagents' `SummarizationMiddleware` triggers at **85% of `model.profile["max_input_tokens"]`**:
  ~850K on a 1M window, so it never fires while every call re-sends the whole history. Declare a
  smaller window on every model you build (`profile["max_input_tokens"] = min(window, 200_000)`),
  including models swapped in per call, and mirror it in the UI's context meter.
- Prompt caching has a 5-minute TTL: a follow-up hours later re-caches the history at write price.
- The summarizer counts with `count_tokens_approximately`: any non-image block costs
  `len(repr(block))`, so a base64 PDF left in state reads as ~330K tokens. Never leave file bytes
  in state.

### 4.12 File attachments and uploads

- **CopilotChat** `attachments={{ enabled, accept, maxSize, onUpload, onUploadFailed }}` sends AG-UI
  content parts (`image` / `document` with base64 `data`). It has **no error UI** of its own; show
  `onUploadFailed` yourself.
- **The adapter** turns an image into an `image_url` data-URL block, a document into
  `{type:"file", source_type:"base64", mime_type, metadata.filename}`. **Anthropic accepts base64
  documents only as PDF** (a CSV is a 400).
- **What works:** a `before_agent` middleware saves each file into the sandbox
  (`/workspace/attachments/<name>`) and replaces each non-image block with a text note (inline text
  up to ~12K characters, a preview beyond, PDF text via pypdf). Idempotent. Images stay images.
  Cap chat files at ~5 MB (AG-UI caps an SSE frame at 10 MB; base64 adds a third).
- **A data room** for larger files uploads straight to the web app, which stores them and puts them
  in the sandbox when a run needs them. **A PHI shield runs first on every upload**: column-name
  heuristics, patterns (SSN, MRN, DOB, phone) and a cheap-model check on free text; patient-level
  identifiers are blocked, free text redacted, small cells flagged
  ([§8.7](#87-compliance-phi-small-cells-label-guard-mlr-audit)).

### 4.13 Skills

- `skills/<name>/SKILL.md` with frontmatter `name` (equal to the folder) and `description`. The
  lead and every specialist see the list in their prompt and `read_file` a skill when a task needs
  it. Skills hold method (data dictionaries, house rules, the report's structure), not facts about
  the user. Keep `instructions.md` short and put the long how-tos in skills.
- A skill folder can carry trusted scripts the tools run. How often each skill was read is visible
  from the conversation history (`read_file` calls on `/skills/<name>/SKILL.md`): show it on a
  Skills page.

### 4.14 Browser agents

Two ways to give an agent a browser:

- **MDA's hosted browser** (`browser.py`: `browser = define_browser(...)`, 0.10+): Stagehand tools,
  `browser_handoff` (a live-drive URL for the user), mp4 recordings; it also builds a third graph,
  `<agent>-browser-handoff`. **It runs in a LangSmith sandbox under the same egress policy**
  (registries only): pages load from pypi.org and fail with `ERR_CONNECTION_CLOSED` everywhere
  else, unless your org has an egress exemption. MDA 0.10.0's browser also failed under `mda dev`
  (`BlockingError: os.getcwd`); 0.10.2 fixed that (on 0.10.0, set `MDA_DEPLOYMENT_NAME`).
- **A local browser in the web server** (what Resonance ships): headless Chrome through
  `playwright-core` (the installed Chrome), one session per conversation, driven by agent tools that
  POST to an internal route ([§8.10](#810-a-browser-agent)). It reaches the public web, records
  video, and hands the user a visible window when a page needs a sign-in. Swap in the hosted one
  once the sandbox can reach the web.

### 4.15 More MDA facts

- **What 0.10 builds:** a compiled app with a custom HTTP app (`_mda_http.py`: connector routes,
  channel ingress) and `configurable_headers: ["x-mda-user-id"]`; no file or sandbox endpoints (so
  a workspace bridge is yours to write).
- Local schedules (0.9.4): an ephemeral schedule fires, a persistent-thread schedule fails
  provisioning with 403. LangSmith Managed Tools need org access (`403 lmt_not_enabled`): bring
  your own search.
- Author-middleware `state_schema` keys are in the schema `mda dev` serves and in each run's input,
  so the browser's `setState` reaches them on the next run.
- `mda dev` before 0.9.3 emptied `.mda/build/` (and its threads) on every compile; since 0.9.3 it
  builds into `.mda/dev`. Still, run compile checks with `--out <scratch>` (`mda build . --out
  .verify/mda-build`), and keep your own history store.

---

## 5. Models

- **One module owns every model id** and hands out *roles* (`lead`, `quick`, `worker`, `cheap`).
  Tiering by role is the biggest cost lever. Build **instances**, not `"provider:model"` strings,
  because you need constructor arguments.
- **Quick / Deep** is a per-run choice the factory reads from `context`: Quick puts the worker model
  on the lead and hides `task` (no subagents); Deep uses the strong model and delegates. Cheap live
  checks run in Quick.
- **Claude 5.5 specifics** (read Anthropic's migration guide):
  - **Thinking is always on and adaptive; effort is the only dial**, with per-model defaults (Opus
    5.5 `medium`, Sonnet 5.5 `high`). Set it explicitly. `budget_tokens` is a 400.
  - **Thinking is billed but hidden by default** (`display: "omitted"`). Set
    `thinking={"type":"adaptive","display":"summarized"}` on the streaming lead to show reasoning
    cards at no extra cost. Don't set it on hidden, non-streaming subagents.
  - **Thinking blocks are bound to their exact prefix.** Summarization and the memory and skills
    middleware rewrite the prefix, and replaying a bound block is a 400. Send
    `thinking.block_binding = {"prefix_mismatch_behavior": "drop_block"}` with the beta
    `thinking-binding-controls-2026-08-01` on every tier.
  - **No assistant prefill**: a conversation ending on an assistant message is a 400, rejected
    before billing (a free reproduction).
  - **A forced `tool_choice` is a 400** on Opus and Sonnet 5.5.
  - **Leave server-side `fallbacks` off**: a mid-stream fallback adds a block langchain-anthropic
    doesn't handle.
- **OpenAI:** the Responses API (`use_responses_api=True`, `reasoning={"effort": …, "summary":
  "auto"}`). GPT-5.6 effort accepts `none|low|medium|high|xhigh|max` as a pass-through string.
- **Provider per conversation:** a middleware swaps the model per call from the run context (which
  subagents read through the carried ContextVar, §4.3), and strips Anthropic cache marks when
  switching away. **Keep a conversation on its first provider, enforced server-side**: thinking
  blocks from one provider are unreadable to the other. Let an env var
  (`ENABLED_PROVIDERS=anthropic`) switch a provider off entirely, server and UI.
- **Prompts stay lean.** Anthropic: markdown, XML only for real nesting, never ask for
  chain-of-thought in prose. OpenAI: numbered lists and headers; XML underperforms on GPT-5.x. One
  shared core prompt plus a thin per-provider delta appended by middleware.
- **Prices** live in one file with the date and source. Re-fetch the pricing pages rather than
  trusting memory. Match the longest model id first, or `claude-opus-5-5` gets priced as
  `claude-opus-5`.

---

## 6. The bridge (`@ag-ui/langgraph` adapter)

The adapter translates LangGraph stream events into AG-UI events. Most surprises live here.
Override it in **one** subclass ([web/src/lib/agent/resonance-agent.ts](../web/src/lib/agent/resonance-agent.ts)).

### 6.1 The subclass you need from day one

```ts
export class MyLangGraphAgent extends LangGraphAgent {
  override handleSingleEvent(event: any): void {
    if (event && !Array.isArray(event) && event.event === "on_tool_end") nameAnonymousToolMessages(event);
    super.handleSingleEvent(event);
  }
}
function nameAnonymousToolMessages(event: any) {
  const output = event.data?.output;
  if (typeof event.name !== "string" || !output || typeof output !== "object") return;
  for (const m of output.tool_call_id ? [output] : (output.update?.messages ?? []))
    if (m?.type === "tool" || m?.tool_call_id) m.name ??= event.name;
}
```

**Why:** when a tool call's streamed start never arrived (non-streaming subagents, `Command`
tools), the adapter emits a late `TOOL_CALL_START` from `on_tool_end`, named from the
`ToolMessage`. Tools that return a `Command` (`write_todos`, `task`, yours) build that message
**without a name**, so `toolCallName: null` goes out, and AG-UI 1.0's strict checking makes it
fatal: the UI freezes at the plan step while the agent keeps working.

The same subclass carries the subagent tracker (§6.3), the usage tracker (§6.4), the keyed resume
(§6.5), regenerate (§6.6) and the `context` shaping (§6.7). **On every `@ag-ui/langgraph` bump**, run
a replay script that feeds synthetic events through the stock adapter and yours and reports which
patches are still needed ([web/scripts/verify-adapter.ts](../web/scripts/verify-adapter.ts)).

### 6.2 Stream facts

- Default stream modes are `["events","values","updates","messages-tuple"]`; `events`
  (`on_chat_model_stream`) is the primary source. Removing it silences the UI.
- **Don't set `emitRawEvents: false`.** RAW events carry the original LangGraph events; you need
  them for usage and subagent tracking.
- `MESSAGES_SNAPSHOT` is sent on every lead↔subagent switch and at the end of the run. The client
  **keeps only messages whose ids appear in the snapshot**.
- `STATE_SNAPSHOT` **replaces** client state. Anything you add to state must go into every
  snapshot.
- **The final snapshot omits reasoning messages.** Re-insert them if you show reasoning cards.
- **`RUN_FINISHED.runId` is the LangGraph run id**, not the browser's: the adapter swaps in the
  server's id from the stream metadata. langgraph-api traces the run under that id, so **it is the
  LangSmith trace id**: keep it per message, and a rating becomes LangSmith feedback on that trace
  ([§8.6](#86-ratings-to-langsmith)).
- AG-UI 1.0: a tool message's `content` can be a content-part array (flatten it); `THINKING_*` is
  now `REASONING_*`; a `cancelled` run outcome exists (show "Stopped"); unknown fields are stripped
  with a warning; each SSE frame is capped at 10 MB.
- Volume: one long run relayed ~53 MB, mostly full snapshots. The browser copes; trim if long runs
  feel sluggish.

### 6.3 Subagent work vanishes unless you keep it

Subagents' messages never enter the lead's thread, so the next `MESSAGES_SNAPSHOT` deletes their
tool calls from the client, and they're never saved to history.
[web/src/lib/agent/subagent-tracker.ts](../web/src/lib/agent/subagent-tracker.ts):

- **Outbound:** recognise subagent calls by graph path depth (the `|`). Tag them with AG-UI's
  `subagentRunId`, set to the first path segment (one id per `task` call). Re-insert them into every
  `MESSAGES_SNAPSHOT` after the lead message holding the `task` call, with the ids the client already
  has. Seed the tracker with the run's input messages so earlier turns survive.
- **Inbound (critical):** the adapter's `langGraphDefaultMergeState` sends every client message the
  thread doesn't hold as **new input**, which would write the re-inserted subagent messages into the
  lead's thread between a `tool_use` and its result. Strip them, and their tool results, from each
  run's input.
- This lives in the agent subclass, not the runner: the in-memory runner records events before a
  runner subclass sees them, so a reconnect would replay unfixed snapshots.
- In the chat, hide subagent rows (`transformMessages`) and show them in lanes; whatever a subagent
  publishes for the user is read from state.

### 6.4 Usage and cost numbers

- `RUN_FINISHED.usage` comes from streamed chunks only, so it misses non-streaming subagents (54K
  reported where the calls' own reports summed to 1.28M).
- Read each call's `on_chat_model_end` RAW event instead: model, depth, input, output, cache tokens.
  `input_tokens` already **includes** cache reads and writes; the streaming lead reports cache
  writes as `cache_creation`, non-streaming subagents as `ephemeral_5m_input_tokens`.
- Carry the per-call list in state (a STATE_DELTA after each call, in every snapshot, stripped from
  the run input). Apply prices in the browser, so a price change needs no re-run
  ([web/src/lib/agent/usage-tracker.ts](../web/src/lib/agent/usage-tracker.ts)).

### 6.5 Multiple pending interrupts

Parallel subagents can each hit `interrupt_on`, and three layers assume one interrupt:
`useInterrupt`'s legacy path keeps only the last event; CopilotKit resumes with a bare
`forwardedProps.command.resume`; LangGraph then raises "When there are multiple pending interrupts,
you must specify the interrupt id". The adapter's native multi-resume (`__agui_resume_map__`) is
unwrapped only by the Python AG-UI server, not MDA's.

- Set `emitInterruptOutcome: true`, so `RUN_FINISHED` carries every open interrupt with its id; the
  AG-UI interrupt's `metadata.langgraph.raw` is deepagents' `{action_requests, review_configs}`.
- Override `buildCommandResumeFromAgui` to return `{interrupt_id: decision}`.
- In `prepareStream`, read the thread's pending interrupts and address a bare resume to the one the
  card showed ([web/src/lib/agent/interrupt-resume.ts](../web/src/lib/agent/interrupt-resume.ts)).

### 6.6 Regenerate, edit, and runs the browser didn't start

- The adapter can fork from the checkpoint before a message (`prepareRegenerateStream`), but only
  triggers on its own when the browser sends a message the thread doesn't hold. Pass an explicit
  marker in `forwardedProps`, call `prepareRegenerateStream` yourself, and **strip the marker** (the
  adapter spreads `forwardedProps` into the run request). It fails ("Message not found") after the
  agent server lost the thread; say so in the UI.
- **The fork point lookup never ends on langgraph-api's Go core** (0.19.0rc1 through 0.19.3,
  0.20.0rc5 and 0.21.0rc2; `mda dev` 0.10.5–0.11.6; `@ag-ui/langgraph` 0.0.46 and 0.0.47 alike). The adapter's
  `getCheckpointByMessage` pages back with `getHistory(thread, { checkpoint })`, which that server
  ignores (it answers with the newest state only): the walk repeats forever, the run never starts,
  and the web server asks the agent server for history several times a second until it restarts,
  even after the browser goes away. Override it to page with
  `before: { configurable: { checkpoint_id } }`, stop once a page reaches past the message, and
  cap the pages ([web/src/lib/agent/resonance-agent.ts](../web/src/lib/agent/resonance-agent.ts);
  `verify-adapter` replays it against a server that ignores `checkpoint`).
- **Since CopilotKit 1.90.1 the local runner's replay keeps what a rewind replaced**
  ([§7.9](#79-runners-local-vs-intelligence-and-history)).
- **Runs the server starts on its own** (an async job's wake-up, §4.4) add messages the browser
  doesn't have. If the browser runs again before catching up, the adapter doesn't fork: it rewinds
  only when the browser's non-tool message ids aren't all on the thread *and* its last user message
  is, and the new message isn't. The run's final snapshot brings the server's messages in. Still,
  catch up in the UI first ([§8.9](#89-background-jobs)).

### 6.7 `configurable` and `context` can't be combined

langgraph-api (0.16 through 0.19) answers **400 "Cannot specify both configurable and context"**, and
the adapter always puts the forwarded `x-` headers in `config.configurable`. Given only `context`,
the server copies it into `configurable`, so `get_config()` readers keep working. Override the
private `shapePayloadConfig` on the **prototype** (`clone()` builds per-request copies with
`Object.create(prototype)`), and test through a clone:

```ts
const base = (LangGraphAgent.prototype as any).shapePayloadConfig;
function shapeAsContext(this: MyLangGraphAgent, config: unknown) {
  const shaped = base.call(this, config);
  const { configurable, ...rest } = shaped.config ?? {};
  return {
    config: Object.keys(rest).length ? rest : undefined,   // other configurable keys could come from the browser: dropped
    context: { copilotkit_forwarded_headers: configurable?.copilotkit_forwarded_headers ?? {},
               myapp: this.serverContext() },             // user id, depth, provider, memories: decided server-side
  };
}
Object.defineProperty(MyLangGraphAgent.prototype, "shapePayloadConfig", { value: shapeAsContext, writable: true, configurable: true });
```

Its result is spread after `forwardedProps`, so a `context` the browser sends never reaches the
agent: put only server-decided values there (from the stamped user), built per request
([web/src/lib/agent/run-context.ts](../web/src/lib/agent/run-context.ts)).

### 6.8 A shared canvas: one loop through both systems

Agent work that the user also edits lives in **state**, not in messages:

1. **The agent writes** with a backend tool that takes one object argument and returns a `Command`
   writing a state key, declared (with a reducer) in a middleware's `state_schema`.
2. **It streams while the model types.** Two ways:
   - **From the tool's partial arguments** (Resonance): the tool's chat renderer
     (`useRenderTool`) receives CopilotKit's partial `args` as they stream and hands them to the
     canvas, which lays the draft over the saved version (sections rewritten in place, new ones
     appended, figures as placeholders). When the call ends, keep the draft up a few seconds while
     the saved version arrives, so nothing flashes back. No extra middleware.
   - **PredictState** (T-Minus): a `StateItem` in `StateStreamingMiddleware` maps the tool argument to
     the key. Traps: it skips tagging the model call right after one of its own tools (tag every
     call); a `StateItem` must name exactly one argument; `@ag-ui/client` hands listeners the args
     **before** the current delta, so state lags one delta.
3. **The browser renders state**, a pure function of `agent.state.<key>`.
4. **The user edits** with `agent.setState(...)`. The next run carries every input-schema key, so
   the agent sees the edited canvas.
5. **The agent knows what changed**: the browser keeps a list of the user's edits since the last
   turn and sends it with `useAgentContext`; a middleware adds the canvas and that list to the
   prompt, framed as decisions to build on.
6. **Changes the user must approve** go through `interrupt_on` on a dedicated tool, rendered on the
   canvas ([§7.4](#74-approvals-useinterrupt)).

Edits with no message after them aren't persisted until the next run; save versions in your own
store (a dashboard or report table, every version kept) when they matter.

### 6.9 App context: `useAgentContext` reaches the graph, not the prompt

`useAgentContext({description, value})` entries arrive as `state["ag-ui"]["context"]`
(`[{description, value}]`, value a JSON string). `CopilotKitMiddleware` (Python 0.1.96) reads
`state.copilotkit.context` instead, so they never reach the model on their own. Read them in your
own middleware; put them on the **latest user message** (not the system prompt) so prompt caching
survives a UI change. Tools can read them from `runtime.state` too (a demo mask, the selected area).

### 6.10 Custom events

`adispatch_custom_event(name, payload)` inside a tool (lead or subagent) arrives in the browser as an
AG-UI `CUSTOM` event. Use namespaced names (`myapp.progress`, `myapp.console`, `myapp.browser`)
carrying `{call, task, step, pct, detail}`.

- **Collect them once, at the top.** Inside `<CopilotChat>`, `useAgent` returns a **different agent
  instance** from the page's: a subscription made in a tool card hears nothing. A `LiveRunProvider`
  inside the CopilotKit provider subscribes once and exposes the events through context; cards,
  lanes and panels read from it.
- `useRenderTool` render props carry `toolCallId`, so a card can follow its own progress events.
- They're live only: derive anything that must survive a reopen from messages and state.

---

## 7. Frontend (CopilotKit)

On 1.78–1.85, import from `@copilotkit/react-core/v2` (`CopilotKit`, `CopilotChat`, `useAgent`,
`useRenderTool`, `useInterrupt`, `useAgentContext`, `useConfigureSuggestions`, …), generative UI
from `@copilotkit/react-core/v2/generative-ui`, and the runtime from `@copilotkit/runtime/v2`, all
through your own two re-export files.

### 7.1 Reading agent state

```ts
const { agent } = useAgent({ agentId: "myagent",
  updates: [UseAgentUpdate.OnMessagesChanged, UseAgentUpdate.OnStateChanged, UseAgentUpdate.OnRunStatusChanged] });
```

Without `updates`, the hook doesn't subscribe and nothing re-renders. Derive every panel as a
**pure function** over `agent.messages` and `agent.state` (plan from `state.todos`, lanes from tool
calls and their `subagentRunId`, files from the workspace key): no event bookkeeping to get wrong,
and the same function serves a live run, a reopened one and a replay. `defaultThrottleMs` on the
provider throttles every subscriber ([§12](#12-performance)).

### 7.2 The chat

- **`messageView`** takes `transformMessages` (hide rows: subagent calls, internal notifications),
  `groupMessages` (a delegation burst as one block), slot components (`assistantMessage`,
  `userMessage`, `reasoningMessage`) and `children`. Keep the object and its functions **stable**
  (module constants): CopilotChat memoizes on them.
- **Slots:** a slot given as a component receives every prop the default would; given as an
  object, its props are spread **after** the defaults. A replacement component is typed as
  CopilotKit's *with its sub-parts*, and new versions add some (1.80 added `FeedbackComment`): copy
  them all with `Object.assign(Mine, CopilotChatAssistantMessage)` (same for
  `CopilotChatUserMessage`, `CopilotChatInput`). What a slot needs (thread id, flags) comes through
  React context, so the slot stays one stable function.
- **The message list virtualizes past 50 rows; use 1.88 or later.** Through 1.87 the virtualizer
  kept row heights by position: when `transformMessages`/`groupMessages` shifted indexes, or a
  restore or a server-started run inserted rows, a reply kept the height of the row that used to
  sit there, so the next one was drawn over it. 1.88 keys rows by message id (#8188), and 1.89
  gives empty rows 0 px (was 100), overscans at least a viewport and holds scroll corrections while
  the reader scrolls. Resonance reopened 80-message conversations on 1.89 (first open, revisit,
  back navigation) with no overlap. On ≤ 1.87, pass `messageView.children` to turn the virtualizer
  off and mount every row; that path leaves out CopilotKit's running cursor, so draw
  `CopilotChatMessageView.Cursor` yourself.
- **Scripts that scroll the virtualized list must use the mouse wheel.** It stays pinned to the
  bottom and treats a `scrollTop` written by a script as layout, snapping back; `page.mouse.wheel`
  scrolls it the way a reader does.
- **An explicit `threadId` hides the welcome screen** (`CopilotChatView` shows `welcomeScreen` only
  when `!hasExplicitThreadId`), and you must pass one for history. Draw your own welcome (starter
  cards) above the input.
- **Theme through your tokens**: map CopilotKit's shadcn-style variables (`--background`,
  `--foreground`, …) under `html:root [data-copilotkit]` (beats its `.dark [data-copilotkit]`); keep
  a `.dark` class on `<html>`. The input pill hard-codes its colours (`cpk:bg-white
  cpk:dark:bg-[#303030]`, class `copilotKitInput`): override with `!important`. The input overlay
  (`[data-testid="copilot-input-overlay"]`) has no background: give it a fade, or text shows
  through the disclaimer.
- **The input's `disclaimer` slot is `pointer-events: none`**: a control there needs
  `pointer-events-auto`. Nothing in the input's own slot can be clicked either.
- **Thumbs appear only when you pass handlers.** The built-in rating with a comment box needs
  Intelligence Learning; otherwise add your own through `additionalToolbarItems` on a wrapped
  assistant message ([§8.6](#86-ratings-to-langsmith)).
- `onRegenerate` / `onEditMessage` get the message *as displayed*: look up the raw one in
  `agent.messages`. Suggestions: `useConfigureSuggestions({ suggestions, available })`; starter
  cards send on click, so test scripts must stub the run.
- The `flushSync` console errors during runs come from inside react-core (dev noise).
  `CopilotSidebar` is fixed to the viewport and sets a margin on `<body>` from 768 px.

### 7.3 Rendering tool calls

- `useRenderTool({ name: "*", render })` replaces the built-in wildcard row with a card showing the
  tool, its target and an expandable result. Named renderers take `parameters: z.object(...)` with
  **every field optional**: they render while arguments stream. `status` goes `inProgress` →
  `executing` → `complete`; `result` may be a JSON string. Render props include `toolCallId`.
- **Rich UI should be a tool call or state, not an activity message.** Tool calls are in
  `MESSAGES_SNAPSHOT`, so they survive reopening. Activity messages survive since 1.79 (snapshot,
  in-memory replay, Intelligence), but a history store that saves only the snapshot loses them:
  save the browser's final message list.

### 7.4 Approvals: `useInterrupt`

```tsx
const element = useInterrupt({
  renderInChat: false,                                   // returns the element instead of publishing it into the chat
  enabled: (event) => readApproval(event) !== null,      // only payloads you recognise
  render: ({ event, interrupts, resolve }) => <ApprovalCard {...readApproval(event)} onDecide={(decisions) => resolve({ decisions })} />,
});
```

- `useHumanInTheLoop` is the wrong hook: it registers a frontend *tool* answered by a human.
  `interrupt_on` emits the `on_interrupt` custom event.
- On the standard path (`emitInterruptOutcome: true`), `interrupts[]` carries each with its `id`:
  `resolve({decisions}, id)`. On the legacy path `event.value` arrives **JSON-stringified**: parse
  defensively. Hold one decision per action request and resolve when all are made.
- **One headless hook for every kind**, publishing them all: one `useInterrupt` per kind stalls a
  turn that has both (each resumes only when all its open interrupts are answered). Render each
  approval where it belongs (on a canvas, in the data room, at the tool call), from a provider that
  stays mounted while the chat closes (the chat unmounts when its dock closes; on a phone, the
  canvas and the chat take turns). Exclude those from the chat's own hook with `enabled`.
- CopilotKit adds client-side tool results on resume only for interrupts whose `reason` is
  `tool_call`; `interrupt_on` ones arrive as `langgraph:interrupt`, so no duplicate is sent.
- **Hold what the user sends while an interrupt is open.** The run that asked has ended, so
  CopilotChat sends a new message at once (1.92.1 shows it as waiting, but only behind a running
  run); the AG-UI client refuses a run that leaves `agent.pendingInterrupts` unanswered, and the
  answer's resume then replaces the message list, so the message is lost. Check
  `agent.pendingInterrupts` when the user sends (in your input slot's `onSubmitMessage`), keep the
  message, show it, and send it once nothing is open and nothing runs
  ([chat-dock.tsx](../web/src/components/explore/chat-dock.tsx),
  [held-messages.tsx](../web/src/components/explore/held-messages.tsx)).

### 7.5 UI actions by the agent: backend tools, not frontend tools

A frontend tool (`useFrontendTool`) called in the same turn as backend tools goes wrong: the backend
half runs and the agent continues without the frontend result; the browser runs the frontend tool
after the run ends; then it starts a follow-up run that ends on an assistant message, and Claude 5.5
rejects it with a prefill 400.

- **Instead:** a backend tool that returns at once ("Shown to the user: …") or writes state, and a
  renderer that performs the UI action (fly the map, open a panel). Act **once per `toolCallId`**, and
  only when the call is live ([§7.12](#712-live-run-or-history)), so replayed history doesn't re-trigger it.
- **A component the agent shows in the chat** (a choice card, a "remember this?" card):
  `useComponent({ name, parameters, render, followUp: false })`, or, when the card must know its
  own call id (to save once and find what it saved on reopen), **`useFrontendTool({ name,
  parameters, followUp: false, render })`** (render props: `toolCallId`, `args`, `status`, `result`).
  `CopilotKitMiddleware` gives the model a stand-in result and the turn carries on; with
  `followUp: false` no follow-up run starts. A click that answers it sends a plain user message
  (`agent.addMessage` + `copilotkit.runAgent`). `generateSandboxedUi` hard-codes `followUp: true`.

### 7.6 Generative UI

**Native generative UI (CopilotKit 1.83+)** is the path to use: the model writes ```` ```a2ui ````
fences in its reply, and the chat renders them against **your catalog**.

```ts
// lib/genui/definition.ts: the catalog, built from your components
import { createGenerativeUI, standardUI } from "@/lib/copilotkit/genui";
export const myUI = createGenerativeUI({
  id: "myapp/ui@1",
  extends: [standardUI.omit(["Image", "Video", "AudioPlayer", "HtmlView", "LinkCard", "ImageGrid", "Chart" /* ours */])],
  functions: FUNCTIONS,          // app functions a user event may call
  components: { AreaTable: { component: AreaTable, props: AreaTableProps, description: "…" }, /* … */ },
});
// app-shell.tsx
const GENERATIVE_UI = { ui: myUI, transport: "markdown", sendContext: false, includeCatalog: false, agentIds: ["myagent"], theme: GENUI_THEME };
```

- **Markdown transport with `sendContext: false`.** The browser sends no catalog; the agent's prompt
  carries it. A script (`npm run genui:export`) writes a compact listing of your catalog (types
  only, shared props once: ~23–29K characters, versus ~210K for the full export) plus CopilotKit's
  own `buildGenerativeUIMarkdownGuidelines` to `agent/genui/catalog.md`; a lead middleware appends
  it to the system prompt (static, so cached). `make check` fails when it's stale
  ([web/scripts/export-genui.ts](../web/scripts/export-genui.ts),
  [agent/middleware/genui.py](../agent/middleware/genui.py)).
- **The tool transport** (`render_ui`, validated by the runtime's middleware) adds a frontend tool
  and puts its guide in run context, which a LangGraph agent keeps out of the prompt (§6.9), and a
  frontend tool ends the graph. Don't use it with MDA.
- **1.84 is breaking: every A2UI operation must say `"version":"1.0"`.** The pre-release `"v1.0"`
  (what a 1.83 catalog taught) is rejected per operation, and the surface never renders. Regenerate
  the catalog on every CopilotKit bump, and rewrite old fences in saved history (when a conversation
  is reopened) and in the lead's own history (a middleware), so the model never copies the old form.
- **`standardUI.definitions` is type-only.** At run time components are a `Map` (`ui.components`);
  `ui.manifestComponents` is exactly what the model sees. A component of yours with a standard name
  needs the standard one omitted first.
- **Agent-side function calls are off** (`GENERATIVE_UI_AGENT_FUNCTION_CALLS = false`): fences can
  bind app functions to *user* events (`{"functionCall": …}`), but the agent drives the app through
  backend tools as before.
- **Reopened threads lose their surfaces (1.85–1.89; fixed in 1.90).** Reopening a thread (back
  from another page, or A → B → A) empties the agent's messages before restoring them. Through
  1.89 the markdown source synced the empty list, deleted every chat surface of the thread, and
  the restore's fences were rejected: `surface id "x" was used before; use a new surfaceId`,
  shown as **"Part of this UI couldn't be shown."** The fix there was to drop the source's
  removals on the provider's manager (`KeepChatSurfaces`, in Resonance v1.0.1's
  `web/src/lib/copilotkit/keep-chat-surfaces.tsx`). 1.90 *forgets* a vanished surface
  (`forgetSurface`) instead of deleting it, so it can be built again; Resonance reopened its
  conversations (chat → Memories → chat, A → B → A) without the shim. In dev the console prints
  each rejection (`[generativeUI] operation error in <surface>: …`): reproduce with a script that
  logs console warnings.
- **Theme:** the standard components read `--a2ui-*` variables (`--a2ui-color-surface`,
  `--a2ui-color-border`, `--a2ui-color-accent`, `--a2ui-font-family`, …): set them from your tokens
  through the provider's `theme`.
- **The catalog is the security wall.** A2UI renders into your page, not a sandbox. Leave out
  everything that loads a URL or acts (`Image`, `Video`, `AudioPlayer`, `HtmlView`, `LinkCard`,
  `ImageGrid`); custom components take data, not URLs.
- **Interactive components** (a table whose rows fly the map, a "show on map" button) call app
  functions you declare in `functions`, through user events only.

**Page targets: generated UI outside the chat** (experimental; verified on 1.93.1). Resonance's
**area brief** ([web/src/components/map/area-brief.tsx](../web/src/components/map/area-brief.tsx))
puts a brief on an area in the map panel's Area tab, where it stays beside the map:

```tsx
// Where the surface shows. The model writes ```a2ui target=area-brief; the chat renders nothing for that fence.
<GenerativeUISurface id="area-brief" ui={UI} description={DESCRIPTION} components={COMPONENTS} autoScroll={false} />
```

- **Kept per thread, newest wins.** Surfaces are rebuilt from the messages, so a brief survives a
  reopen. `manager.getSurfaceForTarget(id)` returns the newest (a creation counter, no ties); a
  later reply can also revise a target's surface with its surfaceId.
- **With `sendContext: false` the model never sees mounted targets.** List them in the generated
  prompt (`TARGETS` in `definition.ts` → a "Targets" section of `catalog.md`), and say that a brief
  is a fence in the reply. On the first live try Quick mode called a tool named `a2ui` before
  writing the fence; "there is no a2ui tool" in the rule stopped it.
- **`components` limits what a target takes**, and only while something registers it. A refused
  component is dropped, with a console error (`"AreaTable" is not allowed in target "area-brief"`).
  If the surface mounts only in one tab, also register the target from an always-mounted component
  (`runtime.manager.registerTarget(id, {description, components})`).
- **Bring the place forward while a brief streams**: watch `getSurfaceForTarget(id)?.status ===
  "streaming"` (re-render with `useManagerVersion` from `v2/generative-ui/native`), only while
  `agent.isRunning`, so a reopened thread opens nothing. A reply that wrote only to a target needs
  a pointer: a link under the reply, found by matching the fence in `message.content`.
- **`autoScroll` uses `scrollIntoView`**, which also scrolls an `overflow: hidden` app frame. Turn
  it off and scroll your own panel.
- A catalog whose components are cast (`as never`) types their names as `never`: widen the `ui`
  prop (`as GenerativeUI`). The runtime checks the names against the provider's UI anyway.

**Charts:** let the agent send **structured data**, not images: a `render_chart` backend tool whose
argument is a validated `ChartSpec` (kind, encodings, units, sources), with the data as an artifact
id; the browser draws it (ECharts 6 here), interactive and themed, and it survives reopening. Keep
the Python and TypeScript spec definitions as twins with a parity test
([agent/analytics/charts.py](../agent/analytics/charts.py), [web/src/lib/charts/](../web/src/lib/charts/)).

**Older paths** (keep only on CopilotKit ≤ 1.82):

- **A2UI through your own tool** (Workbench, T-Minus): a backend tool whose arguments are the A2UI
  component list, validated server-side; the browser feeds it to `A2UIProvider`
  (`@copilotkit/a2ui-renderer`) with a catalog from `createCatalog`. Don't use the injected
  `generate_a2ui` (it makes its own model call, bound before any provider switch). zod trap: the
  renderer is zod 3; with zod 4 schemas, components export as `type: "unknown"` and `tsc` can hang
  on cross-version generics.
- **Open Generative UI (agent-written HTML widgets)** (Workbench): render
  `OpenGenerativeUIActivityRenderer` yourself with complete html only, and keep **three walls**:
  (1) the iframe is `sandbox="allow-scripts"` only, never `allow-same-origin`; (2) a CSP in your own
  `<head>` (`default-src 'none'; script-src 'unsafe-inline'; …`), with self-hosted chart libraries
  allowlisted by exact URL; (3) close the widget when its frame navigates (a second `load`). Never
  hand the renderer partial html (1.79.1–1.82.0 previewed it with no CSP). Playwright doesn't see a
  websandbox frame's subresource requests: prove "nothing left" with Chrome's NetLog or a local
  leak server.

### 7.7 Provider-level facts

- The client negotiates transport **once per instance** (`GET …/info`). **To switch runners,
  remount**: `key={runner}` (plus the user id, so a different user never inherits agent state).
  Without it: "Unexpected token 'd', "data: {"ty"... is not valid JSON". A message sent while it
  remounts is ignored.
- `headers` can be a function, evaluated per request (Quick/Deep, provider, runner).
- `enableInspector` defaults **on** in development (a launcher and a button on every message):
  default it off.
- `onError` is the only place a runner connection drop becomes visible: show a banner. On
  Intelligence, **a run the route refuses (404) is reported as finished** with no error: surface
  refusals yourself.
- **The v1-compatible `<CopilotKit>` always registers a custom message renderer**, which makes the
  chat deep-copy agent state per message per render ([§12](#12-performance)).

### 7.8 The route

- `CopilotRuntime`'s options are a **union**: the Intelligence variant requires `identifyUser` (or
  `channels`).
- The 1.83+ runtime has **20+ endpoints**, matched by *last* segments: `info`, `transcribe`,
  `inspector-*`, `agent/:id/{run,connect,suggest}`, `agent/:id/stop/:thread`,
  `trajectory/:id/connect`, `threads/…` (list, subscribe, clear, `:id`, `:id/messages|events|state|archive`),
  `memories/…`, `annotate`. Mirror that matcher in your route and give each kind a policy
  ([web/src/lib/server/runtime-routes.ts](../web/src/lib/server/runtime-routes.ts)).
- **`suggest` runs the agent outside the runner** on a client-chosen `threadId`; with a LangGraph
  agent it still reads and writes that thread. Check it like a run, or 404 it.
- On Intelligence, a run returns a `joinToken` plus a `wss://` topic instead of streaming: a curl
  check looks empty even on success. Check the agent server (`/threads/<id>/runs`).
- Export `PATCH` and `DELETE` (the threads drawer renames and deletes; 405 otherwise). Set
  `maxDuration` high.

### 7.9 Runners: Local vs Intelligence, and history

- Exported runners: `InMemoryAgentRunner`, `IntelligenceAgentRunner`. (`@copilotkit/sqlite-runner`
  is separate and has no per-user ownership.)
- **Choosing a runner.** CopilotKit ≤ 1.78's Intelligence gateway gave up after 60 s; 1.79 removed
  that ceiling, and multi-minute runs complete on Intelligence. Local is simpler to own; keep the
  other as a switch.
- **Durable local history is your own store.** `InMemoryAgentRunner` forgets everything on
  restart. Subclass it ([web/src/lib/server/history-runner.ts](../web/src/lib/server/history-runner.ts)):
  - on `run`: claim the thread for the user, and once the run ends save its **last
    `MESSAGES_SNAPSHOT` and `STATE_SNAPSHOT` as the browser received them** (subagent work and
    reasoning included). Saving never fails a run.
  - on `connect`: serve the in-memory replay when there is one, else rebuild from the saved snapshot
    (the agent server's thread only when there's none), and then **add what the agent server did
    without the browser** (a background job's wake-up run, §4.4): merge messages the server has that
    the snapshot lacks.
  - **The snapshot's state keys are an allow-list, and every canvas key must be on it.** After an
    agent-server restart the browser sends that saved state back with the next run, so a key left
    off is lost (the plan and the canvas went blank). Check the list against the agent's state
    schema in `make check`.
  - Rewrite stored content that a library upgrade invalidated (old `"v1.0"` fences) on the way out.
  - **Drop the history 1.90.1 adds to the replay.** `InMemoryAgentRunner` now merges each run's
    messages into a retained history and ends a reconnect replay with it: an empty
    `MESSAGES_SNAPSHOT`, then the merged list, just before the last `RUN_FINISHED`/`RUN_ERROR`. The
    merge keeps the stored copy when the client sends an edited message the agent didn't emit
    events for, and never drops turns the client stopped sending, which is exactly what a rewind
    does: a regenerated or edited conversation reopened (same server process) with the old
    wording, the old replies and the new one. The agent's own last snapshot already is the
    history, so drop that pair by its shape (`RetainedSnapshotFilter` in
    [web/src/lib/server/history-runner.ts](../web/src/lib/server/history-runner.ts); `verify:routes`
    runs the real runner through a rewind and a reconnect). 1.90.1 also stops serving the
    `/cpk-debug-events` feed outside development unless `exposeDebugEvents: true`.
- **Intelligence facts** (free Developer plan): the threads drawer is a web component in its own
  shadow DOM (theme with `--cpk-drawer-*`, 20rem wide); threads are kept 72 hours, 200 at most;
  `memory: false` (keep memories in your store); events carry `organization_id`/`project_id`,
  stripped by `@ag-ui/client` with a harmless warning; **Learning** doesn't reach a LangGraph agent.
  Read entitlements with `GET https://api.intelligence.copilotkit.ai/api/entitlements/runtime` (a
  free key check). Since 1.83 the local runner guards its own thread endpoints with
  `identifyUser` (403 without it); close them anyway.
- **Thread naming on Intelligence.** Through 1.87, `generateThreadNames` (on by default) ran a
  clone of your agent to title each new thread, up to three times, and a LangGraph agent keeps its
  server tools, so it could repeat the user's task. Set `generateThreadNames: false` there. From
  1.88 the default titles a thread with its first user message and runs no model;
  `{ model: "provider/model" }` makes one direct call instead.
- **Intelligence replays old errors as new ones**: a failed run's stored `RUN_ERROR` is replayed on
  every connect and reported by `emitError`. Patch `CopilotKitCore.prototype.emitError` to skip run
  errors whose `metadata.cpki_ingested` (a UUIDv7) is over a minute old (Workbench §7.9).

### 7.10 MCP Apps

`CopilotRuntime({ mcpApps: { servers } })` offers an MCP server's UI tools to the agent and renders
the app's view; the view's own calls come back as runs with `forwardedProps.__proxiedMCPRequest`
(a history runner passes them through). Since 1.80 the view runs with an opaque origin
(`allow-scripts allow-forms`): never set `mcpApps.allowSameOriginFallback` for an app you didn't
write; patch `AppBridge.prototype.sendSandboxResourceReady` to send `sandbox: "allow-scripts"` to
narrow it further. **On Intelligence one unreachable server fails every run**
(`discoveryFailureMode: "throw"`): make `servers` a getter over a quick reachability check. Serve
demo servers on 127.0.0.1 with Host/Origin guards. Only UI tools: a non-UI tool from the same server
in a mixed turn repeats the follow-up 400.

### 7.11 Components as tools

See §7.5: `useComponent` / `useFrontendTool` with `followUp: false`. `useComponent` is
`useFrontendTool` plus a description prefix, and its render gets only the parsed args.

### 7.12 Live run or history?

Something that should happen once, live (auto-save a fact, fly the map, focus a panel), must not
happen again when a conversation reopens. Traps: React's `isRunning` misses a run that starts and
ends between two renders; `onRunInitialized` also fires when a room **opens**, before history
arrives.

What works: a message the user sent from this page is one added with `agent.addMessage`, whose
`onNewMessage` carries no run `input`; replayed and streamed messages carry one, and `setMessages`
fires nothing. Your own sends that use `setMessages` (⌘K, `?ask=`, edit) mark their ids live by
hand. Record those ids and act at most once per call per page.

### 7.13 Voice and dictation

CopilotKit's voice button appears only when the runtime has a transcription service
(`audioFileTranscriptionEnabled`, an OpenAI one by default). Without it, wrap `CopilotChatInput` in
the `input` slot and supply `onStartTranscribe` / `onFinishTranscribe` yourself with the browser's
`SpeechRecognition`, writing through the input's `onChange`.

### 7.14 Next.js 16

- **Cache Components (on by default in 16.4):** reading `headers()`, the session, `params` or
  `searchParams` must sit inside `<Suspense>`, or the build fails ("encountered URL data during
  prerendering"). A server page can't call a function exported from a `"use client"` module.
- **Partial Prefetching (16.5): `await io()` before the session read.** A prefetch's prerender can
  resolve `headers()`, and Better Auth's `getSession` then reads `Date.now()` (session expiry):
  "encountered the unstable value `Date.now()` while prerendering", even inside `<Suspense>`. The
  page still works and `next build` passes; only the dev overlay ("1 Issue") and the dev server log
  show it. Call `io()` (from `next/cache`) first in the helper every server component uses
  (Resonance's `requireUser`) and in the sign-in pages' redirect; it also covers a
  `crypto.randomUUID()` rendered after the read.
- **Navigating away keeps the page in a hidden React `<Activity>`**: its effects are cleaned up and
  run again when the user comes back, its state and refs stay. Anything an effect creates (a map, a
  socket) must reset, in its cleanup, the state that described it (ready flags, revisions), or the
  new instance is used before it loads. Count DOM elements with `:visible` in tests, or you count the
  hidden copy too.
- Middleware is `proxy.ts` (Node runtime). Check only the session cookie's presence there; pages and
  routes verify the session.
- Route type helpers are generated: deleting `.next/` breaks `tsc` until `next typegen` runs (make
  the typecheck script run it first). Delete `tsconfig.tsbuildinfo` before checking after a bump.
- The dev server refuses dev assets to other origins: a headless browser opening the app at
  127.0.0.1 gets HTML but never hydrates. `allowedDevOrigins: ["127.0.0.1"]`.
- `next build` can run beside `next dev` (dev writes `.next/dev`), but don't trust CSS from a dev
  server that was serving during a build: restart it.
- `serverExternalPackages` keeps server-only libraries (Playwright, pptxgenjs) out of the bundle.
  Route groups can share a dynamic segment (`(app)/reports/[id]` and `(print)/reports/[id]/print`).
- **`next build` refuses a version with a published advisory** (`SecurityFatalError: Your version
  of Next.js is affected by a known security vulnerability`), after compiling; `next dev` prints an
  upgrade notice and exits on its first start. Take the fixed release (16.4.3 → 16.4.6 for
  November's advisories; 16.4.6 → 16.5.3 for December's, which 16.4 never got) rather than looking
  for a way around it.
- **Since 16.4.6, route handler responses are compressed**, the CopilotKit run's `text/event-stream`
  included (`content-encoding: gzip`). It still streams (a Quick reply grew in 11 steps over 4 s);
  a proxy in front that buffers gzip would not. Video isn't compressed, and byte ranges still
  answer 206.

---

## 8. Feature patterns (the full app)

Each pattern below is built and working in Resonance. They share three habits: **the agent writes
state or artifacts, the browser derives views from messages and state, and anything heavy moves by
id.** Copy the files; the traps are the ones we hit.

### 8.1 Run Theater: watching the agent work

Mission Control (a bottom sheet) shows every run with tabs: **Graph** (a live DAG: question → lead →
subagents → tool calls → sandbox/browser/APIs; `@xyflow/react`), **Lanes** (one per delegation:
status, the task, streaming tool calls, the summary), **Plan** (`todos`), **Workspace** (sandbox
files), **Console** (commands, live output, exit codes), **Reasoning** (summarized thinking), and a
cost meter.

- Everything is a **pure function of `agent.messages`, `agent.state` and the live custom events**
  ([web/src/lib/run/](../web/src/lib/run/): `graph.ts`, `lanes.ts`, `derive.ts`, `console.ts`,
  `workspace.ts`, `use-run.ts`), so the same code shows a live run, a reopened one and a replay.
- Lanes key on the delegation (`task` call id = `subagentRunId`); a lane closes on the `task`
  ToolMessage; an approval wait shows from open interrupts.
- **React Flow 12 keeps a node's measured size on the node object**: a graph rebuilt on every update
  must carry `measured` across rebuilds and apply `onNodesChange`, or rebuilt nodes stay hidden.
- Chat keeps a compact "delegation" card that opens the matching lane; tool cards follow their own
  progress events by `toolCallId`.

### 8.2 Workspace explorer and live console

- **Index:** a `WorkspaceMiddleware` on the lead re-lists the sandbox after file-touching tools and
  each `task`, writing a `workspace` state key (path, size, mtime, which call made it) with a reducer,
  and records the sandbox's name. A subagent's state reaches the lead only when its `task` returns,
  so in a new conversation a subagent paused on an approval works in a sandbox the lead's state
  doesn't name yet: fall back to MDA's binding in the thread's metadata (`ls_mda_sandbox_binding`,
  keyed by sandbox name, written when the sandbox boots) to read its files
  ([web/src/lib/server/workspace.ts](../web/src/lib/server/workspace.ts)).
- **Reading files:** a small **workspace bridge** (FastAPI, `127.0.0.1:2025`, internal token) uses
  `langsmith.AsyncClient().sandboxes` (`get_sandbox`, then the sandbox's `ls` and `read`; the
  `langsmith.sandbox` clients are deprecated since 0.18) and returns previews: CSV/Parquet heads as
  tables, JSON, code, PDF, images, recordings. The web app checks thread ownership first and proxies
  with a size cap ([bridge/workspace_bridge/app.py](../bridge/workspace_bridge/app.py),
  [web/src/lib/server/workspace.ts](../web/src/lib/server/workspace.ts)). MDA serves no file
  endpoints, so this is yours to write.
- **Console:** trusted pipeline commands run through one helper over
  `AsyncSandbox.run(on_stdout=, on_stderr=)` (buffered, flushed as custom events, with the exit-marker
  fallback, §4.5) ([agent/agent_core/sandbox.py](../agent/agent_core/sandbox.py)). For the model's
  own `execute`, show the command with a live timer, then the full output.

### 8.3 The canvas: a map stage with client-side scoring

- **Layers move by id.** A tool computes a table in the sandbox, reads it through `runtime.backend`,
  applies small-cell suppression, POSTs it as an artifact, and writes a layer reference into the
  `map` state key; the browser fetches the artifact (owner-checked) and joins it to shapes
  ([agent/tools/map.py](../agent/tools/map.py)). `map` has a reducer: layers merge by id, the
  newest view wins, and **a map of another place starts its layers over** (a merge across places
  kept a layer the new place had no data for).
- **Scoring runs in the browser**: weights live in state, sliders re-score instantly, and the
  scorer has Python and TypeScript twins held to a parity test
  ([agent/analytics/score.py](../agent/analytics/score.py), [web/src/lib/geo/score.ts](../web/src/lib/geo/score.ts)).
  The agent sees the weights and the user's view through `useAgentContext` (§6.9).
- **MapLibre facts:** its own layers handle ~2,000 polygons and ~15,000 points smoothly; **feature
  state** (`setFeatureState` with `promoteId`) re-colours everything on a slider move without
  touching the source; a pattern layer's opacity can follow feature state (`fill-pattern` itself
  can't). A `fitBounds` right after load can land far too wide: `resize()` and `setPadding()` just
  before fitting. A style switch (theme) drops custom sources and layers: re-add them on
  `style.load`. **A map removed in an effect cleanup can still be in state for other effects in the
  same commit**: check the map against a ref of the live one before using it.
- Recolour OpenFreeMap's `dark` / `positron` styles by layer id and type before MapLibre loads them.

### 8.4 Dashboards on the fly

`update_dashboard` (one object argument: tiles with kind, size and a spec) writes the `dashboard`
state key; tiles stream in from the tool's partial arguments (§6.8) onto a `react-grid-layout` 2
canvas; the user drags and resizes, and the agent sees the edit as context. Every version is kept in
SQLite per user ([agent/tools/dashboard.py](../agent/tools/dashboard.py),
[web/src/components/dashboards/](../web/src/components/dashboards/)).

- react-grid-layout 2 is a rewrite: `GridLayout` takes `width` (`useContainerWidth`), `gridConfig`,
  `dragConfig.handle`, `resizeConfig`; `onDragStop`/`onResizeStop` hand over the layout.
- **ECharts 6:** `grid.containLabel` is replaced by `outerBoundsMode: "same"` + `outerBoundsContain`.
  A markArea's `"min"`/`"max"` are statistics of its own series, not axis ends: use explicit
  bounds. **`setOption(…, {notMerge: true})` clears a brush, even mid-drag**: report selections only
  on `brushEnd` (hit-test `coordRange` yourself), memoize `spec`/`data` (a new object redraws), and
  re-dispatch saved brush areas after a redraw. Parallel axes: `getRawIndicesByActiveState("active")`,
  and `axisareaselected` has no end event (debounce).
- Charts brush the map and the map selects in charts: one cross-filter in a stage context.
- Validate the agent's numbers at the tool: a percent unit on a count ("34K%") is a refusal with
  instructions, not a tile.

### 8.5 Data room and uploads

Files go to the web app (a drop zone anywhere, or chat attachments), **through the PHI shield**,
into a datasets table (versions per upload) and, when a run needs them, the sandbox. A data-steward
specialist profiles each file and proposes a **schema mapping** (each column as geography, time,
metric or entity), which the user approves or edits in an approval card (a HITL edit decision)
([agent/tools/datasets.py](../agent/tools/datasets.py),
[web/src/components/data-room/](../web/src/components/data-room/)). A dropped file tells the agent
which files arrived and which were blocked.

### 8.6 Ratings to LangSmith

Thumbs (and a reason) on replies, map areas, prescribers, tiles and report sections go to SQLite
**and** to LangSmith as feedback on the run's trace: `POST /feedback` with `run_id` and `trace_id`,
both the `RUN_FINISHED.runId` the adapter reports (§6.2). Keep a run log (`agent_runs`: thread,
message, run id) so any later rating finds its trace. A Feedback page charts quality over time
([web/src/lib/server/feedback.ts](../web/src/lib/server/feedback.ts),
[web/src/lib/server/langsmith.ts](../web/src/lib/server/langsmith.ts)). A "not a fit" reason can
offer to save itself as a memory.

### 8.7 Compliance: PHI, small cells, label guard, MLR, audit

For regulated domains ([COMPLIANCE.md](COMPLIANCE.md)):

- **PHI shield** on every upload, before any model sees it: column heuristics, regexes, a cheap-model
  classifier on free text; block patient-level identifiers, redact free text
  ([agent/compliance/phi.py](../agent/compliance/phi.py), run by the bridge's `/scan`).
- **Small-cell suppression** (< 11) in every score, layer, chart, export and stat, applied in the
  tool before anything is published ([agent/compliance/suppression.py](../agent/compliance/suppression.py)).
- **A label guard**: the user's label constraints (from memories) check drafts in `wrap_tool_call`
  and flag off-label replies in `after_model` into a `compliance` state key; the same checker runs
  live in the approval card through the bridge.
- **An MLR gate**: drafting outreach material is a gated tool; the output is watermarked "DRAFT for
  MLR review".
- **An audit log**: every sign-in, upload, tool call, export, rating and memory change, with user and
  time, filterable and exportable as CSV ([web/src/lib/server/audit.ts](../web/src/lib/server/audit.ts)).
  Better Auth's `hooks.after` sees `ctx.context.newSession` for sign-up and both sign-in paths.
- **Provenance chips**: every number shows its dataset and vintage; a demo mask turns names into ids
  everywhere, exports included.

### 8.8 Reports and exports

- **The lead writes the report** (`write_report`, section by section, one call at a time): the live
  preview needs the tool's arguments as they stream, and subagents don't stream. A `writer`
  specialist reviews a saved report and returns edits ([agent/tools/report.py](../agent/tools/report.py)).
- The preview lays the streaming draft over the saved version (§6.8); draw it at most every ~120 ms,
  memoize sections by content, and keep the caret in view. Versions, user edits and section ratings
  are kept; picking an old version *shows* it, and restoring is a second, explicit step.
- **Exports are printed by the web server**, not the sandbox (it can't reach the app):
  `/reports/[id]/print` in headless Chrome (`playwright-core`, the installed Chrome), wait for
  `window.__reportReady`, screenshot each `[data-figure-picture]` for the deck (pptxgenjs, native text
  and tables), then `page.pdf()` ([web/src/lib/server/report-export.ts](../web/src/lib/server/report-export.ts)).
- **The export browser has no session**: give it a short-lived HMAC print pass (report, user, five
  minutes) that the print page and its two data reads accept, scoped to that user
  ([web/src/lib/server/print-token.ts](../web/src/lib/server/print-token.ts)).
- **Maps print as pictures**: a WebGL canvas can come out blank in a PDF. Create print maps with
  `canvasContextAttributes: { preserveDrawingBuffer: true }`, replace each with `toDataURL()` once
  idle, and only then report the figure ready. ECharts is ready on `finished`. Fix the print layout
  at the page's printable width so nothing reflows.
- **React's development double effect run released print figures early** (cleanup withdrew a
  figure, the page went "ready" in the gap): re-check withdrawals on the next tick.
- Wrap each figure in its own error boundary: one that fails says so in place; the report stays.

### 8.9 Background jobs

The lead starts async subagents (§4.4) and keeps working; a **jobs tray** shows each job's status and
progress, a toast fires when one finishes, and the lead's reply to the wake-up appears in the chat.

- **Progress** comes from the tools (POSTed to `/api/internal/jobs/[id]/events`, kept in memory) plus
  the job thread's status; the tray polls `/api/threads/[id]/jobs` every 2 s while anything runs
  ([web/src/lib/jobs/jobs.tsx](../web/src/lib/jobs/jobs.tsx), [web/src/lib/server/jobs.ts](../web/src/lib/server/jobs.ts)).
- **Catch-up:** when the lead's thread is idle and its last message is one the browser lacks,
  `/api/threads/[id]/latest` returns the lead's messages and state; the browser appends what it
  lacks (`agent.setMessages`, `setState`) and shows "reading a background result…" while the lead
  works. The history runner does the same on connect and restore.
- Name jobs from their arguments ("Florida scan"), show the notification as a chip, mark a job whose
  thread is gone as **lost**, and delete job threads with their conversation.

### 8.10 A browser agent

An `access-inspector` specialist checks public sites (a formulary) with tools that drive a browser
in the web server ([agent/tools/browser.py](../agent/tools/browser.py),
[web/src/lib/server/browser.ts](../web/src/lib/server/browser.ts)):

- One headless Chrome context per conversation (`playwright-core`, `channel: "chrome"`), behind an
  internal route; an idle sweep closes it.
- **Every request goes through a route guard that refuses non-public addresses** (DNS-resolved,
  cached per host), so the agent can't reach your network.
- Tools: `open_page`, `click`, `fill_field` (refuses password fields), `read_page`, `hand_off`,
  `finish_browsing`. Each step saves a screenshot and emits a custom event; the chat shows a live
  peek, then a filmstrip and the recording.
- **Recording needs Playwright's own ffmpeg** (`npx playwright-core install ffmpeg`, in `make
  install`); a system ffmpeg isn't used.
- **`page.evaluate(fn)` breaks under tsx** (esbuild adds `__name(...)` calls that don't exist in the
  page): pass a script string.
- **Hand-off:** open a second, visible Chrome window seeded with the session's `storageState()`, then
  `interrupt({type: "browser_handoff", …})`; on "continue", copy its cookies back with `addCookies`.
  The tool re-runs from the top on resume, so opening the window is idempotent.
- `finish_browsing` writes a session summary into a `browser` state key (by id, last 20), and an
  audit row records it.

### 8.11 Lineage and replay

- **"How this was made"** on every layer, chart and figure: the artifact's `from` (file, call,
  script) joins the message lanes, the workspace index (which call wrote the file), the console
  command, and the question that started it ([web/src/lib/run/lineage.ts](../web/src/lib/run/lineage.ts)).
  Label it in words with its own icon: an unlabeled icon on a row reads as decoration.
- **Replay:** pick a turn and scrub it; the views are derived from the messages up to a step, and
  the plan from the last `write_todos` by then. A saved run keeps no clock, so it steps by message
  ([web/src/lib/run/replay.ts](../web/src/lib/run/replay.ts)).

### 8.12 Accounts

Better Auth 1.7 + `@better-auth/passkey` on SQLite (better-sqlite3 + Drizzle), httpOnly session
([web/src/lib/server/auth.ts](../web/src/lib/server/auth.ts)):

- The CLI moved to the `auth` package (`npx auth generate`). It loads the config with jiti, so a
  config importing `server-only` fails: keep schema-shaping options in their own file. Migrations
  with `drizzle-kit generate`, applied when the connection first opens (restart `next dev` after
  adding one).
- **`next build` opens the database too**, from parallel workers, because the auth config opens
  it as the module loads. On a fresh clone they all create and migrate one new file at once and
  the build fails (`table … already exists`, `database is locked`). The build needs no data: when
  `NEXT_PHASE` is `PHASE_PRODUCTION_BUILD`, open `:memory:` instead
  ([web/src/lib/server/db/index.ts](../web/src/lib/server/db/index.ts)).
- **The session cookie cache trades revocation for speed:** a signed-out session still answers
  `get-session` until the cache's `maxAge`. Before 1.7.16 it could also register a passkey that
  outlived the sign-out; now passkey registration reads the session store. Turn the cache off if
  sign-out must bite at once. Passkey user verification is opt-in
  (`authenticatorSelection.userVerification: "required"`; the default is `"preferred"`).
- **Passkeys are bound to the host name** (rpID from `BETTER_AUTH_URL`): open the app at
  `localhost`, not `127.0.0.1`. A second server on another port needs its own `BETTER_AUTH_URL`.
- Better Auth **rate-limits rapid sign-ins**: a test that signs in a context per page lands some
  pages on the login page.
- Check the form inline (`noValidate`, an error under each field, focus the first): the browser's
  bubbles are inconsistent and untestable.

### 8.13 The shell

- **⌘K** (cmdk): navigation, actions (theme, demo mask, new analysis), and "Ask" items that send
  canned prompts. Pages on a phone's bottom bar are few; the palette reaches the rest.
- **Quick / Deep**, provider, runner and theme as per-conversation or per-user settings, sent as
  headers and read server-side. A **cost meter** from per-call usage (§6.4).
- **Starter cards** and one-click asks on the canvas ("Map Velarin in Texas with the demo pack").
- **Dictation** in the chat input (§7.13).
- A **style board** page with every token, component and chart kind, used as the design review.

### 8.14 How it works and Skills pages

- **How it works** renders the repo's own architecture docs (`docs/architecture/*.md`: markdown,
  tables and mermaid) in the app, so the diagrams people read are the ones the build checks. Mermaid
  in the light theme: strip `classDef` fill/colour so nodes don't turn black.
- **Skills** lists `agent/skills/*/SKILL.md` with how often the agent read each in the user's
  conversations ([web/src/lib/server/skills.ts](../web/src/lib/server/skills.ts)).
- Give the two pages a shared tab switcher: people look for one from the other.

---

## 9. Security checklist

- [ ] **Identity is server-side.** Read the user from an httpOnly session in the route; overwrite any
      client-sent user header before forwarding; never read the user from a body.
- [ ] **Ownership on every runtime path, every runner.** Claim a thread on its first run in your own
      table; return **404** for someone else's thread (the same as a missing one) on `run`,
      `connect`, `stop`, `suggest`, `annotate` and the thread endpoints. Match paths by their **last**
      segments, as the runtime's router does (a first-match regex let
      `/agent/a/connect/agent/b/stop/<thread>` pass as a connect while the runtime ran a stop). On
      Intelligence, reads are scoped per user but a run on another user's thread id still reaches
      the agent.
- [ ] **CopilotKit's `/threads…` endpoints are closed on the local runner**; history goes through
      your own owner-checked `/api/threads`.
- [ ] **Stamp the owner on agent-side threads** (`createThread` metadata `user_id`).
- [ ] **Run `context` is built server-side** from the stamped user (§6.7); the browser's `context`
      never reaches the agent. Memories are added server-side only.
- [ ] **Internal routes** (the agent calling the web app, the bridge) require a shared token and
      listen on localhost; the bridge binds 127.0.0.1.
- [ ] **Every read of an artifact, file, report or recording is owner-checked**; an export browser
      uses a short-lived signed pass scoped to one user and one report.
- [ ] **No shell for agents that read untrusted content**; URL fetchers and browser sessions refuse
      non-public addresses (resolve DNS, check every request; DNS rebinding needs connect-to-resolved-IP
      before you deploy).
- [ ] **Gate `execute`** with `interrupt_on` and a plain-language description; trusted scripts run
      without approval, model-written code never does.
- [ ] **Uploads pass a PHI/PII shield** before any model sees them, when the domain needs it.
- [ ] **Agent memory is shared and untrusted.** Authority lives in code.
- [ ] **The generative-UI catalog has nothing that loads a URL or acts**; agent-written HTML gets three
      walls (§7.6); MCP App views have an opaque origin and their servers listen on localhost.
- [ ] **Secrets:** `.env` ignored before the first commit, `.env.example` names only, never echo a value.
      Never commit `.mda/`, `*.sqlite` or downloaded data.

---

## 10. Testing without spending money

Prove each feature with zero-cost checks, then spend the smallest possible live call ("reply OK",
one tool call, a Quick run on a fresh thread). The human runs the full end-to-end test at the end
of each phase. `make check` runs everything below and must exit 0 (`set -o pipefail`).

### 10.1 Browser checks with a stubbed run (zero model calls)

Drive the real page with `playwright-core` against the installed Chrome
(`chromium.launch({ channel: "chrome" })`). Answer the run endpoint with a synthetic AG-UI stream:

```js
await page.route("**/api/copilotkit/agent/*/run", async (route) => {
  const { threadId, runId } = JSON.parse(route.request().postData() || "{}");
  const ev = [];
  const push = (e) => ev.push(`data: ${JSON.stringify(e)}\n\n`);
  push({ type: "RUN_STARTED", threadId, runId });
  push({ type: "TOOL_CALL_START", toolCallId: "t1", toolCallName: "render_chart", parentMessageId: "m1" });
  push({ type: "TOOL_CALL_ARGS", toolCallId: "t1", delta: JSON.stringify({ /* args */ }) });
  push({ type: "TOOL_CALL_END", toolCallId: "t1" });
  push({ type: "TOOL_CALL_RESULT", toolCallId: "t1", messageId: "r1", role: "tool", content: "{\"ok\":true}" });
  push({ type: "RUN_FINISHED", threadId, runId });
  await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: ev.join("") });
});
```

- **Every script that loads the live page routes the run endpoint** to a stub or aborts it: starter
  cards send a prompt on click. A check that needs a scripted agent **refuses to start** unless
  `/info` reports that agent, or it makes a paid run against a normal dev server.
- Stub the **connect** stream too, to test reopening a room.
- For anything that depends on "seen streaming" vs "replayed", `route.fulfill` delivers everything at
  once: serve the stub from a local HTTP server that writes events with delays, and
  `route.continue({ url: STUB })`. The same server measures UI cost under load (fps, long tasks at
  4× CPU throttle).
- Wait for the outcome you assert, not for "Idle". Assert zero `pageerror`s. Close dialogs with
  their buttons (focus in an iframe swallows Escape).
- Thread ids in hand-written runs are UUIDs.

### 10.2 Derivations and parity, offline

- Feed fixtures through the pure derivations (graph, lanes, plan, console, workspace, lineage,
  replay) and assert mid-stream and after-reopen states (`verify-run-theater.ts`).
- **Twins get parity tests**: anything computed on both sides (a scorer, an optimizer, a chart spec)
  is checked on shared fixtures (ours agree to ~1e-15; the test holds 1e-9).
- **Ground truth for models**: synthetic data with known drivers; the fitted model must recover them.
- Route checks: ownership (another user's thread is 404), endpoint closure, internal-token guards,
  the history snapshot's state keys against the agent's schema (`verify-routes.ts`).
- Replay a recorded `/connect` stream, and feed its RAW events through stock and patched adapters
  (`verify-adapter.ts`).
- Generated files are up to date (`genui:check`), one version of each `@ag-ui/*` on the app's path
  (counted, [§2](#2-versions-and-pinning)), every mermaid block renders (`render-mermaid.mjs`).
- The graph compiles through MDA's own path, with no middleware name twice
  ([agent/tests/test_mda_compile.py](../agent/tests/test_mda_compile.py)).

### 10.3 Agent-side checks without model calls

- `uv run python -c "import agent"`; `mda build . --out <scratch>` (a full compile, safe under a
  running dev server; the CLI validates things the Python package accepts).
- Call the factory with a stub runtime (with and without context) and inspect the definition, its
  tools and its middleware.
- Unit-test middleware by calling its hooks (sync **and** async) with fake requests and handlers,
  tools with a fake backend, reducers with concurrent updates, validators with the model's known
  mistakes. Fixtures for the PHI shield (fake names, DOB, MRN, SSN blocked; aggregates pass) and
  small-cell suppression.
- Requests that fail validation (prefill, bad params) are rejected before billing: free reproductions.

### 10.4 Looking at it

The checks above prove behaviour, not looks. At the end of each phase, screenshot every page in
**both themes at phone (390 px) and desktop (1440 px)**, combine them into one contact sheet per
page, and look:

- Overlaps and clipped content show up only visually. A document-level "no horizontal scroll" check
  misses overflow inside the page's own scroller and anything clipped by `overflow: hidden`.
- A dev-console listener during the sweep catches errors only one theme triggers.
- Charts caught mid-animation look broken: wait for `finished`, or re-shoot before calling it a bug.

### 10.5 Live checks

- Quick mode, a fresh thread UUID, the smallest prompt that exercises the feature; read the agent
  log (`mda dev` stdout: tracebacks, `run_exec_ms`) and LangSmith for subagent spans.
- Right after a `next dev` restart, the first submit can be swallowed while routes compile: wait a
  few seconds after the input appears.
- Inspect the sandbox directly with `langsmith.Client().sandboxes` when you need to know what's
  installed or on disk.
- **After any stack bump, rewind live**: two short turns, Regenerate, leave the conversation and
  come back. It is the only check that caught a broken fork-point lookup (MDA 0.10.5) and a runner
  replaying rewound turns (CopilotKit 1.90.1) ([§15.2](#152-what-changed-in-the-2026-11-27-update)).
  Resonance scripts the whole pass: `LIVE_EMAIL=… LIVE_PASSWORD=… make live-check`
  ([web/scripts/live-stack.mjs](../web/scripts/live-stack.mjs): a subagent writes to the sandbox
  and the next turn reads it back, then a regenerate, leave and return, the map, a message sent
  while a code approval waits, a generative UI card through the next turn, and a background scan
  with its wake-up and `check_async_task`; it fails on any issue in Next's dev overlay too, since a
  server render error leaves the page working and raises no page error), and
  `npm run live:stack -- <conversation URL>` repeats the read-back after restarting `mda dev`.
- **Bound every wait in a live script.** A run that never ends holds `response.finished()`, and a
  stuck page holds `page.evaluate` (it has no timeout): race them against a timer, and read the
  agent log for a loop of history or state reads before blaming the model.

---

## 11. Debugging: symptom → cause → fix

| Symptom | Cause | Fix |
|---|---|---|
| Every route 500s: `Export … doesn't exist in target module` | `@ag-ui/*` mismatch with the runtime | Pin to the runtime's exact deps (§2) |
| `Types have separate declarations of a private property '_debug'` | Two `@ag-ui/client` copies | Exact pins; `npm ls @ag-ui/client` |
| Middleware raises `NotImplementedError` only on real requests | Sync-only hook | Add the async hook (rule 3) |
| UI freezes at the plan step; agent keeps working | `TOOL_CALL_START` with `toolCallName: null` (Command tools) | Subclass patch (§6.1) |
| Transcript garbled during parallel delegation | Subagent tokens stream at the run root | `disable_streaming=True` on subagent models |
| Subagent tool calls appear live, then vanish | `MESSAGES_SNAPSHOT` keeps only thread messages | Subagent tracker (§6.3) |
| Lead thread corrupted with subagent calls | Adapter merges unknown client messages as input | Strip subagent messages from run input |
| Inside a subagent, the user is unknown / the provider falls back | The server doesn't pass the run's `context` into subagents (langgraph-api 0.18) | `RunContextMiddleware` + ContextVar (§4.3) |
| A second conversation's run sits `pending` | `mda dev` runs one run at a time | `N_JOBS_PER_WORKER=8` |
| Run dies `INVALID_CONCURRENT_GRAPH_UPDATE`; thread state unreadable | Parallel tool calls wrote one plain state key | Reducer on the key; per-thread lock (§4.6) |
| One failing tool ends the whole run | ToolNode doesn't catch tool exceptions | MDA's `ToolErrorMiddleware` (since 0.10.5); your own before it (§4.10) |
| Every run 500s; agent log: `GET /assistants/{id}/graph` "Please remove duplicate middleware instances." | Two middleware with one `name` (yours and one MDA adds, e.g. `ToolErrorMiddleware` on 0.10.5) | Remove or rename yours; compile through MDA's path in a test (§15) |
| After restarting `mda dev`, rewind fails / jobs say lost / the server answers 404 for a thread | `mda dev` 0.10.5–0.11.6 starts with no threads | Expected: your history store is the record (§7.9) |
| Every sandbox tool fails with `SandboxMissingError: Sandbox '…' no longer exists, so this thread's workspace is gone` | Since 0.10.7 MDA binds a thread to its sandbox and never replaces it; this one was deleted (30 days after it stopped, or by hand) | Start a new conversation; under `mda dev` a restart also clears the record; on 0.11, `recreate_if_missing=True` accepts a fresh sandbox (§4.5) |
| Run 400 "Cannot specify both configurable and context" | Adapter sends headers in `configurable` | Everything as `context` (§6.7) |
| "agent factory failed" | Exception inside the factory | Call it offline with a stub runtime |
| `mda build`: "must be a static string literal" | `name=` isn't a literal | Write the literal |
| `mda build` fails on an async subagent | `name` / `"async"` not literals after the spread | `{**spec(), "name": "x", "async": True}` (§4.4) |
| A background job uses the lead's tools and approvals | Async specs inherit them | Set `tools` and `interrupt_on: {}` |
| A job finished but the chat never shows the lead's reply | The wake-up run isn't streamed to the browser | Poll and catch up (§8.9) |
| Jobs tray says running forever after an agent restart | `mda dev` lost unsaved job threads (404) | Mark them lost |
| `execute` always fails | No sandbox declared | `sandbox/__init__.py` |
| Every file op: "An internal error occurred" | Sandbox not enabled for the org | Enable sandbox access |
| A fetch in the sandbox (or the MDA browser) can't reach a site | Sandbox egress is registries only | Fetch in the agent process and upload; local browser (§4.14) |
| A streamed sandbox command never returns, then `CommandNotFound` | The stream lost the exit | Exit-marker fallback (§4.5) |
| "No such file or directory" right after writing the file | Same-turn `write_file` / `execute` race | Write-before-execute ordering |
| Agent runs `pip install` repeatedly | Sandbox image lacks packages | `setup.sh`, restart |
| "An internal error occurred" for any provider issue | Unhandled model error | `FriendlyErrorMiddleware` |
| Run ends `INCOMPLETE_STREAM` | Hand-built `AIMessage` without stop reason | `stop_reason: "end_turn"` |
| 400 "does not support assistant message prefill" | A frontend tool's follow-up run | Backend tool, or `followUp: false` (§7.5) |
| 400 on replayed thinking after summarization or memory changes | Thinking bound to an old prefix | `block_binding: drop_block` + beta |
| 400 on a base64 CSV/XLSX | Anthropic base64 documents must be PDF | Attachments → sandbox + text notes |
| Conversation compacts right after attaching a PDF | Summarizer counts base64 by `len(repr)` | No file bytes in state |
| Summarization never runs | Trigger is 85% of a 1M window | Smaller `max_input_tokens` |
| `RuntimeError: … multiple pending interrupts` | Parallel subagents paused; bare resume | Keyed resume (§6.5) |
| Approval card never appears | `useHumanInTheLoop`, or unparsed stringified `event.value` | `useInterrupt`, defensive parse |
| A turn with two approval kinds never resumes | One `useInterrupt` per kind | One headless hook (§7.4) |
| An approval disappears when the chat closes | It lived in the chat, which unmounts | `renderInChat: false` in an always-mounted provider |
| `useAgentContext` values never reach the model | Written to `state["ag-ui"]`, read from `state.copilotkit` | Your own middleware (§6.9) |
| A card's custom-event subscription hears nothing | `useAgent` inside `<CopilotChat>` is another instance | Collect events once in a provider (§6.10) |
| Live progress can't find its tool card | Non-streaming subagent calls arrive at `on_tool_end` | Key progress to the delegation (`task`) |
| A2UI surfaces never render after upgrading to 1.84+ | Operations say `"v1.0"` | `"version":"1.0"`: regenerate the catalog, rewrite history (§7.6) |
| "Part of this UI couldn't be shown." after returning to a chat | 1.85–1.89 delete chat surfaces on the transient empty sync | Upgrade to 1.90; on older versions `KeepChatSurfaces` (§7.6) |
| After a regenerate or edit, the reopened chat shows the old turn, the old reply and the new one | 1.90.1's runner ends the replay with its merged history, which keeps what a rewind replaced | Drop that snapshot pair in your runner subclass (§7.9) |
| Regenerate or edit never starts; the web server asks the agent server for history several times a second | The adapter's fork lookup pages with `checkpoint`, which langgraph-api's Go core ignores (0.19.0rc1 through 0.21.0rc2) | Override `getCheckpointByMessage` to page with `before` (§6.6); restart the web server to stop a running loop |
| Replies drawn over each other in a long chat | ≤ 1.87's virtualizer keeps heights by position | Upgrade to 1.88+; on older versions `messageView.children`, all rows mounted (§7.2) |
| A message sent while an approval waits shows, then vanishes when you answer | The paused run has ended, so the chat sends at once; the AG-UI client refuses a run that leaves `agent.pendingInterrupts` unanswered, and the resume replaces the message list | Hold it while an interrupt is open; send it after the resumed run (§7.4) |
| Chat stutters while a canvas streams in a long conversation | v1 provider copies state per message per render | `NoStateRenders`, `defaultThrottleMs` (§12) |
| No welcome screen in the chat | An explicit `threadId` hides it | Draw your own |
| A "do once" action repeats on reopen | `onRunInitialized` fires on connect | Key on `addMessage` ids (§7.12) |
| A control under the chat input can't be clicked | `disclaimer` slot is `pointer-events: none` | `pointer-events-auto` |
| `next build`: `Property 'FeedbackComment' is missing` | A new slot sub-part | `Object.assign(Mine, CopilotChatAssistantMessage)` |
| A reopened conversation lost its canvas after an agent restart | History snapshot didn't keep that state key | Add every canvas key; check it in `make check` |
| "Unexpected token 'd', "data: {"ty"… is not valid JSON" | Runner switched without a remount | `key={runner}` |
| A run the route refused shows as finished | Intelligence treats the 404 as finished | Surface refusals yourself |
| Every Cloud run fails "MCP tool discovery failed" | An MCP Apps server is down | Offer servers only while listening |
| The same error on every reopen of one room | Intelligence replays the stored `RUN_ERROR` | Filter `emitError` by `cpki_ingested` age |
| Drawer rename or delete: 405 | Route exports only `GET`/`POST` | Export `PATCH`, `DELETE` |
| "View in Inspector" under every message | Inspector on in dev | `enableInspector={false}` |
| Usage meter far below the bill | `RUN_FINISHED.usage` ignores non-streaming subagents | Read `on_chat_model_end` RAW events |
| Build fails: `crypto.randomUUID()` while prerendering | `CopilotChat` outside `<Suspense>` (Cache Components) | Wrap it |
| "encountered URL data during prerendering" | `params`/`searchParams`/session read outside `<Suspense>` | Read inside a boundary |
| Dev overlay "Blocking Route": unstable value `Date.now()` while prerendering, at `getSession` | Next 16.5 Partial Prefetching resolved `headers()` in a prefetch prerender; the session read uses the clock | `await io()` before the session read (§7.14) |
| Black map / "Style is not done loading" after navigating back | Hidden `<Activity>` kept state for a removed map | Reset map state in the effect's cleanup (§7.14) |
| A page crashes with `reading 'getSource'` of undefined | An effect used a map removed in the same commit | Check against a ref of the live map (§8.3) |
| Headless print page renders but never hydrates | Next dev refuses other origins | `allowedDevOrigins: ["127.0.0.1"]` |
| Blank maps in the PDF | WebGL canvas not preserved | `preserveDrawingBuffer` + `toDataURL` (§8.8) |
| Browser recording fails | Playwright's ffmpeg missing | `npx playwright-core install ffmpeg` |
| `page.evaluate` throws `__name is not defined` | tsx rewrote the function | Pass a script string |
| Passkey prompt never appears | App opened at 127.0.0.1 | Use `localhost` |
| ECharts brushes only "take" sometimes | `notMerge` redraw cleared the brush mid-drag | Report on `brushEnd`, memoize spec/data |
| No blur anywhere (Tailwind v4) | LightningCSS drops unprefixed literal `backdrop-filter` | Route the value through a CSS variable |
| React Flow nodes invisible until reload | Rebuilt nodes lost `measured` | Carry `measured`, apply `onNodesChange` |
| Cards run off a phone screen | A grid with no base column grows to its longest nowrap line | `grid-cols-1` |
| `tsc --noEmit` passes, `next build` fails after a bump | Stale `tsconfig.tsbuildinfo` | Delete it first |
| `next build` on a fresh clone: `table … already exists` or `database is locked` | Build workers migrate one new SQLite file at once | In-memory database in the build phase (§8.12) |
| Model pinned to an alpha/beta Python package | `--prerelease allow` or a dependency's pre-release | Scoped `constraint-dependencies` |
| `write_todos` not found / plan board empty | No `TodoListMiddleware` | Add it |
| Specialists raise shell approvals | Subagents get `execute` with a sandbox | `HideToolsMiddleware({"execute"})` |

**Where to look:** the agent server log; LangSmith (subagent spans, the run id from
`RUN_FINISHED`); the dev console (`[generativeUI]` warnings); a recorded `/connect` replay; the
Inspector, when enabled.

---

## 12. Performance

- **The v1-compatible `<CopilotKit>` provider always registers a custom message renderer** (for
  `useCoAgentStateRender`). With one registered, the chat deep-copies the agent's state for every
  message on every render (`JSON.parse(JSON.stringify(state))`) and its memo serializes both copies
  again. With a canvas in state and a long history, a streaming report ran at 4 fps. Shadow
  `renderCustomMessages` on the instance with an empty list
  ([web/src/lib/copilotkit/no-state-renders.tsx](../web/src/lib/copilotkit/no-state-renders.tsx));
  re-check on every upgrade (still needed on 1.93.1: the v1 provider still registers
  `CoAgentStateRenderBridge`, and the chat clones state per message whenever any renderer exists).
- **`defaultThrottleMs={50}`** on the provider throttles every `useAgent` subscriber (leading and
  trailing calls): a token per redraw costs more than the eye gains.
- **Your own redraws:** memoize per-section renders by content, keep maps passed as props stable,
  draw a streaming draft at most every ~120 ms, don't smooth-scroll per update. Measured with a stub
  stream at 4× CPU throttle: 4 → 17 fps; at normal speed 19 → 58 fps, long tasks 1.3 s → 0.1 s.
- **Lazy-load heavy libraries where they draw** (MapLibre, ECharts, Mermaid, xyflow): a page that
  doesn't draw them doesn't load them. CopilotKit itself (core, markdown renderer, KaTeX) is the
  bulk of every page (~1.2 MB compressed) and is needed everywhere the chat or jobs tray is.
- Production numbers to aim for (local, cold): LCP under ~1.3 s, main-thread blocking under 150 ms.
  Measure on `next build` + `next start`, not the dev server.
- Disk-cache public data the agent fetches; the second run of anything should be instant.

---

## 13. Cost control

- Tier by role, set effort per tier, and offer a Quick mode (the worker model on the lead, no
  subagents) for most questions.
- Fan-out is the multiplier: one measured Deep run was 32 calls and $2.09, with Sonnet subagents
  ($1.18) costing more than the Opus lead ($0.91). Bound subagent count and searches in prompts.
- `ModelCallLimitMiddleware(run_limit=…)` is the hard ceiling.
- Summarize earlier (§4.11); keep the prompt prefix cacheable (static blocks first, per-turn context
  on the message).
- Do the work in tools, not tokens: trusted scripts, artifacts by id, summaries back to the model.
- Show cost in the UI from per-call usage, with prices applied in the browser.
- For scale: a Quick conversation with a map build, three background scans, two more maps and a
  browser check came to about $1.

---

## 14. Toward production

None of the three apps is deployed yet. What's known:

- **`mda deploy .`** requires public-beta workspace access and a LangSmith key; US LangSmith Cloud
  only, one agent per project, a 200 MB build archive cap; tail logs with `mda logs .`.
- **Deployed callers authenticate** through `identity.py` (e.g. `auth.langsmith_api_key()`, which
  expects `x-api-key`): pass `langsmithApiKey` to `LangGraphAgent`, server-side. MDA's docs say
  calling a deployed agent from your own app "is not documented during beta": verify the path first.
- **Deployed threads are durable**, but keep an app-side ownership record.
- **Sandbox and browser egress**: ask LangSmith for an exemption if the agent must reach the web
  from the sandbox or the hosted browser; otherwise keep fetching in the agent process.
- **The web app** streams for minutes (`maxDuration`), runs headless Chrome (exports, the browser
  agent), and holds SQLite: plan a host that allows all three, or move the database.
- Per-user memory on a deployment needs a trusted identity path (unverified).
- Fix the open items first: DNS rebinding in URL fetchers, the `/threads…` closure on the runner you
  deploy. Write a deploy checklist and verify each step by running it.

---

## 15. Upgrading the stack

The cadence is fast (MDA once shipped four releases in three days; CopilotKit three in four days).

1. **Read the diff, not the release notes.** Download old and new wheels or tarballs and diff the
   source.
2. **CopilotKit:** move all `@copilotkit/*` together; set `@ag-ui/langgraph`, `client` and `core` to
   the new runtime's exact pins; one version of each `@ag-ui/*` on the app's path (count them,
   [§2](#2-versions-and-pinning)); `verify-adapter` (are the patches still needed?);
   **regenerate the generative-UI catalog** (`genui:export`) and check the A2UI version; re-check
   the shims (`NoStateRenders`, `KeepChatSurfaces`) and drop any that the new version fixed (1.88
   fixed the overlapping rows the non-virtualized list worked around); diff the in-memory runner's
   source (`dist/v2/runtime/runner/in-memory.mjs.map`) when you subclass it, and replay a rewind and
   a reconnect through your subclass (Resonance's `verify:routes`); every `verify-*`, `tsc`
   (delete `tsconfig.tsbuildinfo` first), `next build`. Then one live reply that writes a fence, and open an old conversation.
3. **MDA:** bump the project pin and the Makefile's `uvx --from managed-deepagents==X`; `uv lock
   --upgrade-package managed-deepagents` (name the stack's other packages the same way: deepagents,
   langchain-core, the provider packages, langsmith, copilotkit, `ag-ui-langgraph`; a bare
   `--upgrade` also moves httpx, the provider SDKs, numpy). `--upgrade-package` keeps every other
   pin, so a release that raises a minimum elsewhere quietly stays put (deepagents 0.7.45 needs
   langchain-core 1.9): ask for the version, `--upgrade-package deepagents==0.7.46`, and uv lists
   everything it moves. Then the pre-release grep; re-read
   `inspect.signature(define_deep_agent)` and the factory's runtime shape; `mda build . --out
   <scratch>`; **compile the graph through MDA's own path offline**
   ([agent/tests/test_mda_compile.py](../agent/tests/test_mda_compile.py)): MDA adds middleware of
   its own, and a name clash with yours fails only there, as a 500 on every run; note which
   langgraph-api `mda dev` runs (its startup log, or `grep -aoE '0\.(19|2[0-9])\.[0-9a-z]+'` on the
   bundled `_binaries/mda`: it's MDA's pin, not your lock's); restart `mda dev` (0.10.5–0.11.6 start
   with no threads; your history store keeps them): it builds its environment in `agent/.mda/dev`
   only when it starts, from a fresh lock of its own rather than yours, so a running server keeps
   the old packages and a restarted one gets the newest your ranges allow (compare the `dist-info`
   in `agent/.mda/dev/.venv` with your lock, [§15.8](#158-what-changed-in-the-2026-12-18-update)); `import agent`; one live run that delegates to a subagent and writes a file in the
   sandbox, a next turn that reads it back, and the same after restarting `mda dev`; **and one
   regenerate followed by leaving the conversation and coming back** (the 0.10.5 server broke
   rewinds, and nothing short of a live rewind showed it). `make live-check` does all of it but the
   restart ([§10.5](#105-live-checks)). Async
   subagents, the sandbox and the browser change fastest.
4. **Models:** read the provider's migration guide: changed defaults (effort, thinking display), new
   400s, new stop reasons, prices, and whether `langchain-*` has a profile for the new id.
5. **Test a bump in a copy of the project** (its own `node_modules`, a dev server on another port),
   and record every surprise with its date in your findings log. A "hard constraint" on a beta SDK has
   a shelf life (MCP was removed in MDA 0.6 and came back in 0.7).
6. **Security advisories:** `npm audit` reads the global GitHub advisory database, and an advisory a
   project publishes on its own repository may never reach it (Better Auth's twelve of 2026-11-03
   didn't). For anything that handles sign-in or sessions, also read
   `gh api repos/<owner>/<repo>/security-advisories`. Then take every fix that fits inside its
   parent's range (`npm update <package>`), not just the ones a direct bump brings.

### 15.1 What changed in the 2026-11-19 update

CopilotKit 1.85.0 → 1.89.0 and MDA 0.10.2 → 0.10.5 (with deepagents 0.7.41, langchain 1.5.2,
langgraph 1.2.24), read in source and checked live. What it changed in an app built from this
playbook:

| Change | Effect | What to do |
|---|---|---|
| **MDA 0.10.5 adds langchain 1.5's `ToolErrorMiddleware`** to the lead and every declared subagent, outermost | A middleware of yours named `ToolErrorMiddleware` makes `create_agent` refuse the graph ("Please remove duplicate middleware instances."): `GET /assistants/{id}/graph` and every run answer 500. An offline factory test doesn't see it | Remove yours: MDA's turns a tool's exception into `Error: <tool> failed: <Type>: <message>`, lets interrupts through, and still ends the run on purpose when a connection needs sign-in. Compile through MDA's path in a test ([§15](#15-upgrading-the-stack)) |
| **`mda dev` 0.10.5 runs langgraph-api 0.19.0rc1 on a Go core** (`.langgraph_api/core.sqlite`) | Every restart starts with **no threads** (0.10.2 kept the lead's); data in the older on-disk format is ignored | Nothing new if your history store is the record ([§7.9](#79-runners-local-vs-intelligence-and-history)): a conversation continues after a restart (the browser resends messages and state); rewinding to a turn from before it can't; jobs show as lost |
| **Subagents now see the run's `context`** on that server | `get_runtime().context` inside a subagent holds the lead's block (empty under langgraph-api 0.18) | Keep the carrier middleware for the delegation id the lanes need, and as the fallback ([§4.3](#43-subagents)) |
| **CopilotKit 1.88 keys the chat virtualizer by row, not position** (#8188); 1.89 gives empty rows 0px and overscans a viewport | The overlapping rows after a restore are gone, including with `transformMessages` | Drop the `messageView.children` all-rows override; keep the stock list and its cursor ([§7.2](#72-the-chat)) |
| `NoStateRenders`, `KeepChatSurfaces` | Still needed on 1.89: the chat still copies state per message, and the markdown source still deletes chat surfaces on the transient empty sync | Keep both |
| **`@ag-ui/langgraph` 0.0.46, `@ag-ui/client`/`core` 1.0.5** | A late-announced tool call now hangs on the assistant message that made it; a LangChain-serialized ToolMessage (`{lc, kwargs}`) is read; a tool end without a `tool_call_id` is skipped; `RUN_STARTED` carries `protocolVersion`; interrupts read LangGraph's own `response_schema` (`interrupt(value, response_schema=…)`, langgraph ≥ 1.2.12). The client applies a long replay in one pass, re-pairs tool results with their calls in the run input, and caps one event at 1,000,000 entries (`maxEnforcedEntries`) | The Command-tool naming patch (§6.1) is still needed; extend it to serialized ToolMessages |
| **1.88: Intelligence thread naming no longer runs your agent** | Before 1.88 the default `generateThreadNames` ran a clone of your agent (for LangGraph, with its server tools) up to three times per new thread; now the title is the first user message, or one direct model call with `{ model }` | On ≤ 1.87 with Intelligence, set `generateThreadNames: false` |
| 1.88/1.89 chat details | Trailing reasoning folds into a reply's work summary; a frontend tool that unmounted mid-run is answered "Tool not found" on a clean finish; duplicate copies of a message keep both copies' tool calls; A2UI renderers no longer write form input back into history | Nothing |
| 1.86/1.87 generative UI | Vue and React Native get native generative UI; `A2UIMessageRenderer` (the A2UI *middleware* path) renders 1.0 operations beside v0.9; the a2ui middleware (0.0.16) continues the agent after a render call; `@ag-ui/mcp-apps-middleware` is pinned to 0.1.1 | The native markdown transport is unchanged: the generated catalog prompt came out identical |
| deepagents 0.7.41 | Compiled subagents are streamed, and the `task` result records the namespace their checkpoints saved under (an `artifact` the model doesn't see); a `mode: "fork"` subagent keeps the parent's system prompt and gets its own instructions in the task message, for prompt-cache reuse | Nothing |
| New in MDA 0.10.3–0.10.5 | `define_deep_agent(routes={"/docs/": StoreBackend(...)})` mounts backends at path prefixes (file tools only, not shell); `define_browser(allow_list=[...])` holds the hosted browser and its sandbox to listed hosts (recording needs `pypi.org` and `files.pythonhosted.org`); an `assistant` memory layer beside `agent` and `user`; `credential_template("token {token}", ref)` for sandbox proxy headers; a subagent's `mcp` may name servers the lead doesn't load; async subagent runs are traced as `ls_agent_type: subagent` | Options to know; Resonance uses none |
| `copilotkit` (Python) 0.1.97 | `CopilotKitMiddleware(interrupt_frontend_tools=True)` (experimental) awaits frontend tools through `interrupt()` | Leave it off: the React client can't resume it yet |
| CopilotKit 2.0 rc.66 | Resolves on npm; runtime drops its `@ag-ui/langgraph` dependency | Still unverified ([§2](#2-versions-and-pinning)) |

### 15.2 What changed in the 2026-11-27 update

CopilotKit 1.89.0 → 1.90.2. MDA stayed at 0.10.5; under it deepagents 0.7.42, langchain-core
1.8.5, langchain-anthropic 1.7.13, langsmith 0.16.2, and `ag-ui-langgraph` 0.1.0 (pulled by
`copilotkit`, which accepts any version from 0.0.42). The `@ag-ui/*` pins didn't move.

| Change | Effect | What to do |
|---|---|---|
| **Rewinds hung on MDA 0.10.5** (found now; broken since the 2026-11-19 update) | langgraph-api 0.19.0rc1 ignores `getHistory`'s `checkpoint` option, so the adapter's fork-point walk never ended: regenerate and edit never started, and the web server asked for history about five times a second until restarted | Override `getCheckpointByMessage` to page with `before` ([§6.6](#66-regenerate-edit-and-runs-the-browser-didnt-start)) |
| **1.90.1: the local runner keeps a merged thread history and replays it** (marked breaking) | A replay now ends with that history, which keeps what a rewind replaced: a regenerated conversation reopened with both branches | Drop the runner's snapshot pair in your runner subclass ([§7.9](#79-runners-local-vs-intelligence-and-history)) |
| **1.90 forgets a vanished chat surface instead of deleting it** | Reopened conversations keep their generated UI | Remove `KeepChatSurfaces` ([§7.6](#76-generative-ui)) |
| `NoStateRenders` | The chat still copies state per message | Keep it |
| 1.90.1: `/cpk-debug-events` | Served outside development only with `exposeDebugEvents: true` | Nothing, unless you relied on `debug` in production |
| 1.90.0: telemetry | The runtime reports each agent's framework once per process, unless telemetry is off (`COPILOTKIT_TELEMETRY_DISABLED`) | Nothing |
| 1.90.1: MCP Apps fullscreen | Widgets can ask for fullscreen; `mcpApps={{ hostContext: { availableDisplayModes: ["inline"] } }}` keeps them inline | Nothing for a LangGraph app without MCP Apps |
| Managed Channels 0.13 | Share the app's `@ag-ui/*` copy (0.12 nested 1.0.2) | Nothing |
| `ag-ui-langgraph` 0.1.0, langsmith 0.16.2 | What `copilotkit`'s middleware imports from the first is still there; the sandbox calls (`get_sandbox`, `start`, `run`, `stat`, `read`) keep their signatures | Nothing |
| CopilotKit 2.0 rc.68 | Still a release candidate | Unverified |
| Escape hatch for the Go core | `FF_INMEM_CORE=false` in `mda dev`'s environment runs the Python in-memory runtime under the same langgraph-api; it honors `checkpoint` in history | Use it to tell a Go-core bug from yours |

### 15.3 What changed in the 2026-11-30 update

MDA 0.10.5 → 0.10.7 (0.10.6 shipped only dev builds), with deepagents 0.7.43 and langsmith
0.16.3. CopilotKit had no newer stable release (1.90.2), nor did Next.js (16.4.6). Read in source,
then checked live: delegation with a sandbox write, a read-back, the same after a restart, and a
regenerate with leave and return.

| Change | Effect | What to do |
|---|---|---|
| **`mda dev` 0.10.7 runs langgraph-api 0.19.0rc11** (from rc1) | History still ignores `checkpoint` on the Go core (so does 0.19.2, the newest stable); `mda dev` still starts with no threads after a restart (plain `langgraph dev` rc11 keeps them) | Keep the `getCheckpointByMessage` override ([§6.6](#66-regenerate-edit-and-runs-the-browser-didnt-start)) and the history store as the record |
| **A thread is bound to its sandbox** (`ls_mda_sandbox_binding` in its metadata) | A thread whose sandbox was deleted or replaced gets `SandboxMissingError` instead of a new, empty sandbox | Nothing, if only tools open the sandbox (MDA's `ToolErrorMiddleware` turns it into a tool error); catch it anywhere else ([§4.5](#45-sandbox)) |
| MDA asks for `delete_after_stop_seconds` of 30 days | A stopped sandbox is kept twice as long as before (14 days) | Nothing |
| `define_sandbox(resolve=fn)` | Each run picks its sandbox, or none (then `execute` is hidden by a middleware named `mda-sandbox-resolve`, also given to sync subagents) | An option; Resonance uses none. `test_mda_compile.py` still catches a name clash |
| Async-subagent traces | Only async worker runs are tagged `ls_agent_type: subagent`; other runs launched from a subagent call nest under it untagged | Nothing |
| Hosted browser | If Stagehand rejects the browser's extension, MDA publishes its own build and retries once (Chrome relaunches, closing tabs); windows are no longer HiDPI; recording needs no extra allow-listed hosts | Drop `pypi.org` and `files.pythonhosted.org` from an `allow_list` if you added them for recording |
| Per-user and per-assistant memory repos | Tagged with the agent in LangSmith's Context Hub on their first write | Nothing |
| deepagents 0.7.43 | Permission rules' `*` and `**` now match dotfiles (`/**` covers `/.env`); memory files keep `<!-- -->` inside code spans and fences | Re-read any `deny` or `interrupt` rule that relied on dotfiles slipping past; Resonance sets none |
| `@ag-ui/langgraph` 0.0.47 (2026-11-21; CopilotKit 1.90.2 still pins 0.0.46) | Only `streamSubgraphs` and `command.resume` pass from the client's `forwardedProps` into the run (config, context, checkpoint, durability and the rest are dropped with a warning); a `durability` option; a client can't continue from a node when its input changes state; `getCheckpointByMessage` unchanged | Nothing until CopilotKit moves to it; then run `verify-adapter` and send run settings from `assistantConfig` or your subclass, never through `forwardedProps` |

### 15.4 What changed in the 2026-12-05 update

CopilotKit 1.90.2 → 1.91.0 (the `@ag-ui/*` pins didn't move) and deepagents 0.7.43 → 0.7.44. MDA
had no newer stable release (0.10.7; 0.10.8 exists only as dev builds), nor did Next.js 16.4
(16.5.0 is a new minor, not taken). MapLibre 5.24.0 → 5.24.1 and mermaid's DOMPurify 3.4.17 →
3.5.1 for security advisories. Read in source, then checked live with `make live-check` and the
read-back after restarting `mda dev` (the thread re-adopted its sandbox).

| Change | Effect | What to do |
|---|---|---|
| **1.91: `defaultWebMCPTools`** (off by default) | Turned on, every frontend tool with a handler and a description is registered with WebMCP, so any WebMCP-aware browser agent on the page can call it, `agentId`-scoped tools included (human-in-the-loop and render-only tools never are). A tool's own `webmcp` setting wins. Registrations now end when the provider unmounts | Leave it off; before turning it on, check authorization in every handler |
| 1.91: reconciled tool results keep `metadata` | `reconcilePendingResults` no longer drops a `TOOL_CALL_RESULT`'s metadata | Nothing: the LangGraph adapter (0.0.46) sends none |
| 1.91: paged thread reads, Node 22 socket retry | `GET /threads/:id/messages` passes `after`, `before` and `limit` to Intelligence (the local runner ignores them); the Intelligence socket reconnects after a refused handshake on Node 22 | Nothing on the local runner |
| 1.91: the in-memory runner and the chat | Source unchanged | Keep `NoStateRenders` and the runner subclass as they are |
| deepagents 0.7.44: media offload covers every tool | With `offload_binary_content` on, inline base64 or `data:` URL media in any tool result moves to `blobs/`, and the message keeps a reference | Off by default, and MDA doesn't turn it on. If you do, a UI that reads images out of tool results gets references (Resonance serves browser screenshots from its own route) |
| deepagents 0.7.44: `read_file` reads 1,000 lines by default (was 100) | Fewer calls, bigger results for long files | Nothing; prompts that page with `offset` and `limit` still work |
| deepagents 0.7.44: `FilesystemPermission` checks its values | A wrong `mode` or `operations` raises when the rule is built | Nothing; Resonance sets none |
| langgraph-api 0.19.3 and 0.20.0rc5 | History still ignores `checkpoint` on the Go core; MDA's 0.10.8 dev builds point `mda dev` at 0.20 | Keep the `getCheckpointByMessage` override ([§6.6](#66-regenerate-edit-and-runs-the-browser-didnt-start)) |
| langchain-anthropic 1.8 and 1.9 (not taken) | `AnthropicPauseTurnMiddleware` finishes a turn that server tools paused; `stream_chunk_timeout`; a custom HTTP client's timeout is respected. 1.9 needs langchain-core 1.9 | Take them with Anthropic server tools (web search, code execution) or custom timeouts; Resonance uses neither |
| MapLibre 5.24.1 | Fixes an XSS in `DOM.sanitize`, which cleans attribution HTML (GHSA-jrc7-96c5-q579, critical); 6.x fixed it in 6.4.1 | Upgrade within 5.x (CopilotKit's peer range is `^5`) |
| DOMPurify 3.5 (under mermaid) | Fixes a `SAFE_FOR_TEMPLATES` bypass (GHSA-hrxw-jjj6-2g2j) | `npm update dompurify`; mermaid's range allows it |

Still open: `npm audit` flags zod 3.25.76 (GHSA-mrhx-c7xc-m3w5, fixed only in zod 4.6.6) and, through
it, Better Auth and CopilotKit. The runtime and generative UI still need zod 3 ([§2](#2-versions-and-pinning)).

### 15.5 What changed in the 2026-12-07 update

deepagents 0.7.44 → 0.7.46, which raised its minimums and so brought langchain-core 1.8.5 → 1.9.2,
langchain-anthropic 1.7.13 → 1.9.0, langgraph 1.2.24 → 1.2.25 and langsmith 0.16.3 → 0.16.9 with
it. Better Auth 1.7.14 → 1.7.30, and four security patches under CopilotKit's runtime that fit
its ranges. MDA (0.10.7) and CopilotKit (1.91.0) had no new stable release; Next.js 16.5.1 fixes
only docs and the packaging of Next's Go tooling (not taken). Checked live: `make live-check`, a
background scan with its wake-up and `check_async_task`, passkey sign-up and sign-in with Chrome's
virtual authenticator, and a signed-out session trying to register a passkey.

| Change | Effect | What to do |
|---|---|---|
| **langchain-core 1.9: every message gets an id when it's created** (`lc_<uuid4>`; it was `None` until LangGraph's reducer set one) | Ids hold when a run is replayed. `model_copy()` keeps the id, so a copy added to state replaces the original; `==` ignores automatic ids; tests that assert `id is None` fail. Model replies keep the provider's id or `lc_run-<run id>` | Copy with `update={"id": None}` when you mean a new message. Resonance's three copies replace on purpose; its tests, regenerate and the rewind passed unchanged |
| deepagents 0.7.45: async task checks read less | `check_async_task` and the parent-status check before a wake-up call `threads.search` with `select`/`extract` (only the status and the last message leave the server), falling back to `threads.get` when a server ignores `extract` | Nothing on `mda dev` (langgraph-api 0.19.0rc11 honors both). A background scan woke the lead after 21 s and `check_async_task` returned `success` |
| deepagents 0.7.45: smaller fixes | Media the model rejects is stripped from any tool result, not only `read_file`'s; summarization reserves at most a quarter of the window for output when `max_tokens` fills it; a skill source can be a single skill | Nothing |
| deepagents 0.7.46: `read_file`'s description drops "page with `offset`/`limit`" | Agents aren't told to page long files any more | Keep the hint in the prompt of any subagent that reads long files |
| langchain-anthropic 1.9, langchain-core 1.9.1–1.9.2 | `stream_chunk_timeout`, a custom HTTP client's timeout respected; cancelled and interrupted runs reported as such to LangSmith; a cancelled `ainvoke` ends its chat model run | Nothing to change |
| **Better Auth 1.7.30** (from 1.7.14) | Fixes from 1.7.16 that `npm audit` never showed. The one that applied: with the cookie cache on, a signed-out but still-cached session could register a passkey that outlived the sign-out (now a 401). The passkey one needs `userVerification: "required"` or an RP ID shared with origins you don't control | Upgrade; the schema didn't change. Read the project's own advisories ([§15](#15-upgrading-the-stack), step 6) and see [§8.12](#812-accounts) for the cache |
| hono 4.13.24, ws 8.23.1, cross-spawn 7.1.2, @hono/node-server 1.19.19 (under the runtime) | A `mount()` path that skipped middleware and other Hono fixes, a `ws` memory-exhaustion DoS, a Windows-only command injection. All inside the runtime's ranges since November | `npm update hono @hono/node-server ws cross-spawn` |
| `uv lock --upgrade-package deepagents` moved nothing | It keeps every other pin, and 0.7.45 needs langchain-core 1.9 | Name the version (`deepagents==0.7.46`) to see the whole set |

Still open in `npm audit`, none with a fix inside its parent's range: zod 3.25.76 (the runtime and
generative UI need zod 3), undici 5 and `@fastify/busboy` 2, graphql-scalars, `serveStatic` in
@hono/node-server (2.x; unused), image-size under pptxgenjs, KaTeX under mermaid, and esbuild's dev
server under drizzle-kit.

### 15.6 What changed in the 2026-12-11 update

MDA 0.10.7 → 0.11.1 and CopilotKit 1.91.0 → 1.92.0, with deepagents 0.7.49, langchain 1.6.0,
langchain-core 1.9.4, langgraph 1.3.2 and langsmith 0.16.12 (the `@ag-ui/*` pins didn't move).
Next.js 16.5.1 is still not taken ([§15.5](#155-what-changed-in-the-2026-12-07-update)). Read in
source, then checked live: `make live-check`, the read-back after restarting `mda dev`, a
background scan with its wake-up and `check_async_task`, and a generative UI card with a follow-up turn.

| Change | Effect | What to do |
|---|---|---|
| **CopilotKit 1.92: credentialed CORS needs an explicit origin** (security fix, marked breaking) | `cors: { credentials: true }` without `cors.origin` now sends no CORS headers, where it used to reflect every request's origin with credentials. An empty or `null` origin counts as unset | Set `cors.origin` if the runtime is called cross-origin; a same-origin route (Resonance) needs nothing |
| 1.92: the in-memory runner | Source unchanged | Keep the runner subclass as it is |
| 1.92: `GenerativeUIMiddleware`, `BuiltInAgent` | The generative UI middleware tracks which tool calls have results from the events instead of copying the conversation on every event; `BuiltInAgent` stops keeping each step's request body | Nothing: less memory per long turn. The catalog prompt came out identical |
| 1.92: the chat | The virtualized list keeps unmeasured rows stable, so sending a message no longer jumps up the history first; tool-hook dependency checks no longer overflow on cyclic values; the drop zone opens only for drags that carry files; `completePartialMarkdown` stops closing `snake_case`, `2 * 3` or `arr[0]` | Nothing |
| **`mda dev` 0.11 runs langgraph-api 0.21.0rc2** (from 0.19.0rc11), with the Go core in its own `langgraph-api-core-bin` | History still ignores `checkpoint`; `mda dev` still starts with no threads after a restart; a thread still re-adopts its bound sandbox | Keep the `getCheckpointByMessage` override ([§6.6](#66-regenerate-edit-and-runs-the-browser-didnt-start)) and the history store as the record |
| **MDA 0.11: an async subagent opens its lead's bound sandbox** | A subagent sharing the lead's scope that names no sandbox opens the one the lead is bound to; one naming a different existing sandbox, or a lead bound to several, fails; a lead thread with a tenant must match the caller's | Nothing for a scan that shares the lead's workspace (a scan woke the lead after 20 s; `check_async_task` returned `success`) |
| MDA 0.11: `define_sandbox(existing_sandbox=..., recreate_if_missing=True)` | Open a named sandbox and never create one; or accept a fresh sandbox when the bound one is confirmed gone, instead of `SandboxMissingError` | Options to know ([§4.5](#45-sandbox)) |
| MDA 0.11: `RunEndingError` | The public base class for tool errors that end the run instead of reaching the model; MDA's `ToolErrorMiddleware` checks it, and its own such errors subclass it | Raise a subclass (`from` the original) when a tool hits something no retry can fix |
| MDA 0.11: MDA closes each invocation's LangSmith trace | It swaps the run's tracers for ones that end open spans when the root run ends and record why (completed, failed, cancelled, superseded, drained); the config's `run_id` is kept | Nothing: a run id is still its trace id, so feedback on it still lands ([§8.6](#86-ratings-to-langsmith)) |
| MDA 0.11: media offload (experimental) | With `MDA_EXPERIMENTAL_FEATURES=media_offload`, screenshots and pasted images move to `blobs/` in the thread's sandbox, through a `FilesystemMiddleware` MDA adds to the lead and each declared sync subagent; `/blobs/` is a reserved route prefix | Leave it off unless images bloat your state; a UI that reads images from tool results then gets references |
| MDA 0.11: MCP server instructions, memory, steering | Declared MCP servers' instructions join the prompt unless each sets `include_instructions: False`; the user memory layer's default policy also allows a caller with their own token on a thread no channel recorded; steering takes a queued run only if it has no webhook or the active run's | Re-read your memory `allow` policy if you rely on the default |
| MDA 0.11: channels | Most of the diff: Slack Channel Service, `reply()`, GitHub installation events, channel addresses | Nothing without channels |
| deepagents 0.7.47–0.7.49 | `grep(ignore_case=...)`; offloaded images keep their `detail`; no history download on a new summarization session; public hooks for the skills listing | Nothing |
| langgraph 1.3, langchain 1.6, langchain-core 1.9.3 | Input messages without an id get one derived from the run id; tool search middleware; `ModelFallbackMiddleware(fallback_on=...)`; only pending tool calls run on `jump_to="tools"`; an opt-in `require_finish_signal` raises a retryable `IncompleteStreamError` when a stream ends without a finish reason (langchain-anthropic 1.9.0 leaves it off) | Nothing to change |
| **langsmith 0.16.11 replaces orjson with meteorjson** | Trail of Bits' temporary fork of orjson 3.13, first released 2026-12-09, maintained until 2027-05-31 (it also fixes an out-of-bounds write when serializing NumPy arrays). orjson leaves the lock. langsmith 0.16.12 deprecates `Client.read_run()` and similar calls (removal after 2027-02-15) | Verify a brand-new dependency before locking it: the parent's own commit and the package's PyPI provenance. Replace any `import orjson` of your own |

A live run that hangs for many minutes and then fails with `StreamChunkTimeoutError` (`chunks_received=0`)
may be the machine asleep, not the stack. If the agent log stops entirely, even its once-a-minute
worker stats, check `pmset -g log` (macOS) for a wake at the second the timeout fired, and run the
check again with the machine awake (`caffeinate -i`).

### 15.7 What changed in the 2026-12-12 update

CopilotKit 1.92.0 → 1.92.1 (pins unchanged), langgraph 1.3.2 → 1.3.3, langgraph-sdk 0.4.16 →
0.4.17 and langchain-anthropic 1.9.0 → 1.9.1. MDA, deepagents, langchain-core and langsmith didn't
move. Read in source, then checked live with `make live-check`.

| Change | Effect | What to do |
|---|---|---|
| **CopilotKit 1.92.1: prototype-pollution fix** (security) | The built-in agent's state-delta normalizer drops operations whose `path` or `from` reaches a prototype (`__proto__`, `constructor/prototype`) | Upgrade. A LangGraph app doesn't use that path, but the release also carries other fixes |
| 1.92.1: `/connect` cursor | The client's `lastSeenEventId` reaches `AgentRunner.connect` (optional; ignore it unless your runner can resume); Intelligence gets `connectReplayRunLimit` | Nothing for a runner subclass; the in-memory runner is unchanged |
| 1.92.1: waiting messages show at once | A message sent while the chat waits (an in-flight run, a connection, an earlier submission) renders below the conversation through your `userMessage` slot until it is sent; a custom `messageView` layout gets `queuedMessageElements` to place | Check that your `userMessage` slot renders a message that isn't in `agent.messages` yet |
| 1.92.1: `render_ui` with every operation rejected | Reports `status: "error"` with the rejections instead of `rendered` | Nothing on the markdown transport |
| **langchain-anthropic 1.9.1: a finish signal is required on Anthropic's API** | A streamed reply that ends without a `stop_reason` raises the retryable `IncompleteStreamError` instead of passing as complete. Without `ModelRetryMiddleware` the run ends with that error | Add `ModelRetryMiddleware` if you'd rather retry; opt out with `require_finish_signal=False` |
| langgraph 1.3.3, langgraph-sdk 0.4.17 | An async run stops once a save fails; only finalized AIMessages land in `run.messages`; v3 event streaming and `client.threads.stream()` are deprecated | Nothing, unless you call either |

Found while testing, and the same on 1.92.0: **a message sent while an approval waits was lost.**
The run that asked has ended (paused on its interrupt), so CopilotChat sends at once; the AG-UI
client refuses a run that leaves `agent.pendingInterrupts` unanswered ("Thread has 1 pending
interrupt(s) not addressed by resume"), and the answer's resume then replaces the message list.
Resonance now holds such a message: its input slot checks `agent.pendingInterrupts` when the user
sends, shows the message as a "Queued" pill inside the slot (CopilotKit's input overlay ignores the
pointer, so opt back in with `pointer-events-auto`; the overlay's height pads the conversation),
and the dock sends it once nothing is open and nothing runs
([chat-dock.tsx](../web/src/components/explore/chat-dock.tsx),
[held-messages.tsx](../web/src/components/explore/held-messages.tsx)). `make live-check` covers it.

### 15.8 What changed in the 2026-12-18 update

Next.js 16.4.6 → 16.5.3, CopilotKit 1.92.1 → 1.93.0 and MDA 0.11.1 → 0.11.4, with deepagents
0.7.53, langchain 1.7.0, langchain-core 1.9.5, langgraph 1.3.5 (prebuilt 1.2.0, checkpoint 4.4.1)
and langsmith 0.18.0; security patches for hono, ws, semver and MapLibre. The `@ag-ui/*` pins
didn't move. Checked live with `make live-check` (nine checks), the read-back after restarting
`mda dev`, and a production build from a fresh install.

| Change | Effect | What to do |
|---|---|---|
| **Next.js 16.5.2: eight advisories, five high** (16.4 got no backport) | Among them: an unauthenticated DoS through automatic HEAD handling of streaming route handlers (a CopilotKit route is one), credential disclosure through Server Action redirect chains, build artifacts and Server Action keys exposed by an unsafe `distDir`, two image-optimization DoS, an XSS through cross-origin link prefetch, and a middleware (proxy) auth bypass through duplicate query parameters | Move to 16.5.2 or later (16.5.3 adds only a test); remove `experimental.lockDistDir` if you set it. `next dev` now also keeps an "upgrade reminders" block in `AGENTS.md`: commit it |
| **Next.js 16.5: the clock after `headers()` in a prefetch prerender is an error** (found after the release, on sign-in) | With Partial Prefetching, `headers()` can resolve while a prefetch prerenders, and Better Auth's `getSession` reads `Date.now()`: a "Blocking Route" issue in the dev overlay on every signed-in load. The page works, the build passes, and no page error fires, so neither `make build` nor the live pass saw it | `await io()` before the session read ([§7.14](#714-nextjs-16)). `make live-check` now fails on dev overlay issues |
| CopilotKit 1.93.0: the MCP Apps sandbox (security, marked breaking) | The widget relay accepted messages from any document in the widget frame, so a page the widget navigated to could call MCP tools with the user's session. The sandbox CSP now blocks requests, frames and remote assets the UI resource doesn't list in `_meta.ui.csp` | With MCP Apps, list `connectDomains`, `frameDomains` and `resourceDomains`, and replace form posts with bridge tool calls ([§7.10](#710-mcp-apps)). Without them, nothing |
| **`mda dev` doesn't install your lock** (found now; true since at least 0.10) | It copies `agent/` into `.mda/dev`, rewrites the `pyproject.toml` (its own runtime as a local path, plus its own dependencies) and resolves a fresh `uv.lock` there on every start, so the agent server runs the newest versions your ranges allow. In a uv workspace your lock sits at the root, which it never reads. Here the server ran langsmith 0.18.0, langgraph 1.3.5 and anthropic 2.22 while the lock said 0.16.12, 1.3.4 and 2.6 | After a restart, compare `.mda/dev/.venv`'s `dist-info` with your lock. Hold a version back with a cap in `agent/pyproject.toml`, not in the lock. Keep the stack packages in your lock at what the server runs, so tests and server agree |
| **langsmith 0.18 deprecates `langsmith.sandbox`'s clients** (`SandboxClient`, `AsyncSandboxClient`) | They still work, with a `LangSmithDeprecationWarning` per client, until a future major. `langsmith.AsyncClient().sandboxes` (or `Client().sandboxes`; async on both) has the same methods (`get_sandbox`, `list_snapshots`, …) through the main client's endpoint and key | Move to `AsyncClient().sandboxes` and require langsmith ≥ 0.18. MDA 0.11.4 still uses the old client (one warning at startup) |
| MDA 0.11.2–0.11.4 | Mostly a new sandbox-deployment mode (each thread runs as its own program) and app installation tokens in sandbox proxy headers. A static definition may set `skills` (a path to one skill or a folder), and a subagent loads only the skills its own `skills` names (`["/skills/"]` is all of them). `mda dev` falls back to your browser sign-in when no `LANGSMITH_API_KEY` is set. It still runs langgraph-api 0.21.0rc2 and still starts with no threads | Nothing: no new middleware (`test_mda_compile.py` passes) |
| deepagents 0.7.50–0.7.53 | Summaries reuse the agent's cached prompt (cheaper long runs); no empty system message; prompt caching through LangSmith Gateway | Nothing |
| langgraph 1.3.4–1.3.5, prebuilt 1.2.0, checkpoint 4.4.1; langchain 1.7; langchain-core 1.9.5 | `step_timeout` on `invoke()`/`stream()` is deprecated; a `ToolNode` names the tool call in the config it runs a tool with; checkpoint 4.4.1 applies `allowed_json_modules` to legacy `lc=1` constructors; `PIIMiddleware` redacts before streaming; a failed run ends with an error event in `astream_events` v2 | Nothing |
| hono 4.13.27, ws 8.23.3, semver 6.3.2, @hono/node-server 1.19.20 (under the runtime) | hono: middleware bypasses (TrieRouter, `app.mount()` with `/*`) and `validator()` skipping a multi-type `Content-Type`; ws: two DoS; semver: a ReDoS. Two more ws DoS published 12-18 are fixed in 8.23.4, which shipped later that day | `npm update hono @hono/node-server ws semver` |
| MapLibre 5.24.2 | Hardens attribution sanitizing, TileJSON validation and `__proto__` handling against untrusted styles | Upgrade within 5.x |

Not taken: mermaid 13 (a major) and TypeScript 7.1.

### 15.9 What changed in the 2026-12-22 update

CopilotKit 1.93.0 → 1.93.1, MDA 0.11.4 → 0.11.6, deepagents 0.7.54, langchain 1.7.1, langchain-core
1.9.6, langchain-anthropic 1.9.2, langsmith 0.18.2, the anthropic SDK 2.24.0 (in the lock, to match
what `mda dev` runs) and Better Auth 1.7.31. The `@ag-ui/*` pins didn't move, and `mda dev` still
runs langgraph-api 0.21.0rc2. Read in source, then checked live with `make live-check` (nine
checks), the read-back after restarting `mda dev`, and a production build from a fresh install.

| Change | Effect | What to do |
|---|---|---|
| CopilotKit 1.93.1 | Only Intelligence's realtime path: a fresh join token before every reconnect, retries that survive a gateway deploy, a `"degraded"` memory status, a stalled `/connect` aborted after 15 s. The runtime and the in-memory runner are byte-identical to 1.93.0 | With Intelligence, upgrade (reconnect loops end); a `switch` over `MemoryRealtimeStatus` needs a `"degraded"` case. On the local runner, nothing |
| MDA 0.11.5–0.11.6: `schedule_tools()` (opt-in) | Tools that let the agent schedule its own later runs (`create_schedule`, `list_schedules`, `update_schedule`, `delete_schedule`) through the agent server's crons. A schedule belongs to the signed-in person behind the run; a run from a channel sees only the schedules that post there. `mda dev` starts a cron scheduler | Not adopted here. Before you rely on it, check that your runs carry a person MDA recognizes: identity your own route stamps into `context` isn't it |
| MDA 0.11.5–0.11.6, otherwise | Slack Channel Service runs send a browser handoff's link to the sender privately (a public heads-up, then the link only they see); `tool_gateway` names LangSmith Tool Gateway servers for `define_mcp`; managed memory reads the deployment-shared agent file through Context Hub. `define_deep_agent`'s parameters didn't change, and MDA still uses langsmith's old sandbox client (one deprecation warning at startup) | Nothing (`test_mda_compile.py` passes) |
| deepagents 0.7.54 | Old `write_file`/`edit_file` arguments are no longer shortened before summarizing (it ran at the same 85% trigger as the summary); forked agents keep the lead's async subagent tools; null characters in paths are rejected | Nothing |
| langchain 1.7.1, langchain-core 1.9.6, langchain-anthropic 1.9.2, langsmith 0.18.2 | Performance (a traced run no longer re-sends its inputs when it ends), Python 3.15 support, `PIIMiddleware` checks edited messages and IPv6, refreshed model profiles | Nothing |
| Better Auth 1.7.31 (and its CLI, `auth`) | No advisory. The compact cookie cache is read only when its text exactly matches what the server signed (the cache is on here); API-key sessions end with the key. Keep the `auth` CLI on the same version, or npm nests a second copy of `better-auth` under it | `npm i -E better-auth@1.7.31 @better-auth/passkey@1.7.31` and `npm i -D -E auth@1.7.31` |

Not taken: MapLibre 6 (a major; 5.24.2 is still the newest 5.x).

---

## 16. Working method

How the three apps were built, and what made it work:

- **A plan with phases**, each ending in something the user can test: scaffold and spikes, platform
  shell, data, the canvas, generative UI and charts, memories and compliance, modeling, reports,
  showcase features, polish. Each phase: build → report → the user tests → fix → merge. Release tags
  at milestones (`v0.1.0` … `v1.0.0`).
- **Spikes first** for anything the plan depends on and the docs might get wrong (the adapter end to
  end, generative UI against a LangGraph agent, async subagents, sandbox access, the browser, custom
  events). Record each result, dated, in `docs/SPIKES.md`; plan fallbacks for the ones that fail.
- **A dated findings log** (`docs/STACK-NOTES.md`): every surprise, with the version and how it was
  verified, newest first per area. This playbook is distilled from those logs.
- **Git:** `feat/*` from `dev`, merged back with `--no-ff`; `dev` → `main` releases with an annotated
  tag. **Merge and release in a separate `git worktree`**: checking out an old `main` in the main tree
  deleted files from under a running dev server.
- **Python via uv + `pyproject.toml`**; the MDA CLI through `uvx` pinned in the Makefile; one `.env`
  at the root, symlinked.
- **Diagrams as code** in `docs/architecture/` (system overview, agent workflow, UI workflow, one query
  end to end), validated by a renderer in `make check`, updated in the same merge as the feature, and
  shown in the app.
- **Design system first**: tokens for both themes, a style board page, a validated chart palette;
  every phase ends with screenshots in both themes at phone and desktop widths (§10.4).
- **Keys** are requested only when the scaffold is ready; never echoed; presence checked only.
- **Ask, then act**: confirm outward-facing actions (pushes to shared repos, posting upstream) unless
  already authorized; report results faithfully (a failing check is reported with its output).
- **Report upstream with a standalone repro.** Each workaround gets a script that runs the library
  on its own (a scripted agent, a faked client, or plain HTTP calls, no app code), showing the old
  version right and the new one wrong. It becomes the issue's repro, and a check that keeps failing
  without the workaround tells you when the fix has landed.

---

## 17. Reference file map

Resonance (this repo) unless marked. Workbench paths are in
[intelligence-workbench](https://github.com/jzamalloa1/intelligence-workbench) (public).

| Concern | File |
|---|---|
| Factory entrypoint, middleware order with reasons | [agent/agent.py](../agent/agent.py) |
| Run context: factory, ContextVar, `task` id | [agent/agent_core/context.py](../agent/agent_core/context.py), [agent/middleware/run_context.py](../agent/middleware/run_context.py) |
| Role-based models, Claude 5.5 flags, context budget, provider per run | [agent/agent_core/models.py](../agent/agent_core/models.py) |
| Subagent specs (non-streaming, own middleware, async region scanner) | [agent/agent_core/subagents.py](../agent/agent_core/subagents.py) |
| Progress and console events; job progress to the web app | [agent/agent_core/events.py](../agent/agent_core/events.py), [agent/agent_core/app_api.py](../agent/agent_core/app_api.py) |
| Streamed sandbox commands with the exit-marker fallback | [agent/agent_core/sandbox.py](../agent/agent_core/sandbox.py) |
| Canvas state keys and reducers | [agent/middleware/canvas.py](../agent/middleware/canvas.py) |
| App context on the latest user message | [agent/middleware/app_context.py](../agent/middleware/app_context.py) |
| Generative-UI catalog prompt, old-version rewrite | [agent/middleware/genui.py](../agent/middleware/genui.py), [agent/genui/catalog.md](../agent/genui/catalog.md) |
| Readable provider errors; tool errors as results (MDA's) | [agent/middleware/errors.py](../agent/middleware/errors.py), [agent/tests/test_mda_compile.py](../agent/tests/test_mda_compile.py) |
| Provider prompt delta; per-call model swap; hide a tool | [agent/middleware/provider_prompt.py](../agent/middleware/provider_prompt.py), [agent/middleware/provider_switch.py](../agent/middleware/provider_switch.py), [agent/middleware/tool_access.py](../agent/middleware/tool_access.py) |
| Memories in the prompt; label guard | [agent/middleware/memories.py](../agent/middleware/memories.py), [agent/middleware/label_guard.py](../agent/middleware/label_guard.py) |
| Workspace index and console | [agent/middleware/workspace.py](../agent/middleware/workspace.py) |
| Tools: map, charts, dashboard, report, data room, modeling, regions, browser | [agent/tools/](../agent/tools/) |
| PHI shield, small cells, label rules, constraints | [agent/compliance/](../agent/compliance/) |
| Sandbox declaration + setup; trusted scripts; skills | [agent/sandbox/](../agent/sandbox/), [agent/trusted/](../agent/trusted/), [agent/skills/](../agent/skills/) |
| Workspace bridge (sandbox reads, previews, PHI scan, shapes) | [bridge/workspace_bridge/](../bridge/workspace_bridge/) |
| Route: identity, ownership, endpoint policy, runner choice | [web/src/app/api/copilotkit/[[...slug]]/route.ts](../web/src/app/api/copilotkit/%5B%5B...slug%5D%5D/route.ts), [web/src/lib/server/runtime-routes.ts](../web/src/lib/server/runtime-routes.ts) |
| Patched `LangGraphAgent` (names, context, resume, trackers) | [web/src/lib/agent/](../web/src/lib/agent/) |
| History runner, snapshot state keys, catch-up | [web/src/lib/server/history-runner.ts](../web/src/lib/server/history-runner.ts), [web/src/lib/server/history-events.ts](../web/src/lib/server/history-events.ts) |
| CopilotKit re-exports and shims | [web/src/lib/copilotkit/](../web/src/lib/copilotkit/) |
| Generative-UI catalog and its export | [web/src/lib/genui/](../web/src/lib/genui/), [web/scripts/export-genui.ts](../web/scripts/export-genui.ts) |
| Chat dock (slots, all rows, approvals, dictation) | [web/src/components/explore/](../web/src/components/explore/) |
| Run Theater derivations; live events; lineage; replay | [web/src/lib/run/](../web/src/lib/run/), [web/src/components/mission/](../web/src/components/mission/) |
| Map stage, client scoring | [web/src/lib/geo/](../web/src/lib/geo/), [web/src/components/map/](../web/src/components/map/) |
| Charts (ChartSpec → ECharts), dashboards | [web/src/lib/charts/](../web/src/lib/charts/), [web/src/components/dashboards/](../web/src/components/dashboards/) |
| Reports, print page, exports, print pass | [web/src/components/reports/](../web/src/components/reports/), [web/src/lib/server/report-export.ts](../web/src/lib/server/report-export.ts), [web/src/lib/server/print-token.ts](../web/src/lib/server/print-token.ts) |
| Jobs tray and catch-up | [web/src/lib/jobs/](../web/src/lib/jobs/), [web/src/lib/server/jobs.ts](../web/src/lib/server/jobs.ts), [web/src/components/jobs/](../web/src/components/jobs/) |
| Browser sessions, guard, hand-off | [web/src/lib/server/browser.ts](../web/src/lib/server/browser.ts), [web/src/components/browser/](../web/src/components/browser/) |
| Accounts, audit, feedback to LangSmith | [web/src/lib/server/auth.ts](../web/src/lib/server/auth.ts), [web/src/lib/server/audit.ts](../web/src/lib/server/audit.ts), [web/src/lib/server/feedback.ts](../web/src/lib/server/feedback.ts) |
| Zero-cost checks | [web/scripts/](../web/scripts/), [agent/tests/](../agent/tests/), [Makefile](../Makefile) |
| The live pass after a stack bump (`make live-check`) | [web/scripts/live-stack.mjs](../web/scripts/live-stack.mjs) |
| Findings log, spikes, design system, compliance, data sources | [STACK-NOTES.md](STACK-NOTES.md), [SPIKES.md](SPIKES.md), [DESIGN.md](DESIGN.md), [COMPLIANCE.md](COMPLIANCE.md), [DATA-SOURCES.md](DATA-SOURCES.md) |
| Architecture diagrams; demo script | [architecture/](architecture/), [DEMO-SCRIPT.md](DEMO-SCRIPT.md) |
| Write-before-execute ordering; URL fetch guard; sandboxed widgets; A2UI via own tool | Workbench: `agent/middleware/ordering.py`, `agent/tools/fetch.py`, `web/src/components/WidgetCard.tsx`, `web/src/components/dashboard/` |
| Replayed-error filter; MCP Apps sandboxing (private) | T-Minus: `web/src/lib/replayed-errors.ts`, `web/src/lib/mcp-apps-sandbox.ts`, `web/src/lib/server/mcp-apps.ts` |

### Prompt to hand a new coding agent

Where it lives: <https://github.com/jzamalloa1/resonance/blob/main/docs/MDA-COPILOTKIT-PLAYBOOK.md>
(private: the agent needs `gh` signed in to an account with access, a clone, or the file attached).
Paste this, with the project you want built after it:

> Read the MDA + CopilotKit playbook before writing code. Get it with
> `gh api "repos/jzamalloa1/resonance/contents/docs/MDA-COPILOTKIT-PLAYBOOK.md?ref=main" -H "Accept: application/vnd.github.raw"`
> (or `gh repo clone jzamalloa1/resonance` to read the code it cites). It was last verified on the
> versions in its §2: if newer MDA or CopilotKit releases exist, follow its §15 upgrade steps before
> relying on version-dependent claims, and read the last part of §15 for how the latest update
> went. Follow its rules (§0) and bootstrap order (§3), then build in phases (§16), copying
> patterns from the files in its §17 rather than re-deriving them. Verify every version-dependent
> claim against the installed package source before relying on it, keep a dated findings log of
> your own, and record any new surprise with its date.
