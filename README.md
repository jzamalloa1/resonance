# Resonance

**Where else should we focus patient outreach?** Resonance is an agent and an
app for a pharma brand team. It takes in the team's current data and field
insights, finds where the brand resonates with patients and doctors and *why*,
then finds high-need places and doctors where it doesn't yet — and turns that
into an approved, costed outreach plan. Every step is visible while it runs:
subagents, progress, the files the agent writes in its sandbox, its commands.

Built on **Managed Deep Agents 0.11.6** (LangChain) and **CopilotKit 1.93**
(its v2 API), local first. Demo data: type 2 diabetes, a fictional brand
("Velarin") with synthetic brand data built from real public data (CMS, CDC,
Census). Not medical advice.

What it does, in the order a demo shows it ([docs/DEMO-SCRIPT.md](docs/DEMO-SCRIPT.md)):

- **Data room:** the brand team's files pass a PHI shield (patient identifiers
  blocked, small cells flagged); a data steward maps their columns, with your
  approval.
- **Map stage:** where the brand resonates by ZIP area, prescribers, drive
  times to endocrinologists, weights you move to re-score the map in the
  browser, and a brief on any area that the agent writes into the map panel.
- **Why, and where next:** a driver model (gradient boosting + SHAP) in the
  sandbox, look-alike whitespace, focus areas you approve on a Focus board, a
  channel plan with response curves and a budget optimizer, a target list.
- **Rules that hold:** memories and hard constraints (the label, a 45-minute
  drive) enforced in scoring; LabelGuard on replies; an MLR gate on drafts.
- **Dashboards and reports** built live: every number cited to its dataset and
  vintage, every version kept, PDF and PowerPoint exports.
- **Background work:** other states scanned by async subagents in a jobs tray;
  an access inspector that checks formularies in a recorded browser and hands
  you the window when a page needs you.
- **Run Theater:** Mission Control shows every run as it happens (graph,
  lanes, plan, sandbox files, console, reasoning), replays any past turn, and
  traces any layer or chart back to the question that made it. How it works
  and Skills show the architecture and the method the agent follows.

## Quickstart

Prerequisites: [uv](https://docs.astral.sh/uv/) ≥ 0.13, Node ≥ 22, Google Chrome
(for headless checks, PDF export and the access inspector's browser;
`make install` adds the video encoder its recordings need).

```bash
make install            # uv workspace (Python 3.14) + web dependencies
cp .env.example .env    # then fill in the keys — see the file for each one
make dev                # agent :2024, web http://localhost:3000, bridge 127.0.0.1:2025
```

`agent/.env` and `web/.env.local` are symlinks to the root `.env`.

Open **http://localhost:3000** (localhost, not 127.0.0.1: passkeys are bound
to the host), create an account, and add a passkey when asked. Then, in the
**Data room**, load the Velarin demo pack (its patient-level trap file is
blocked by the PHI shield, by design) and press **Analyze in Explore**.

The first run that needs public data downloads it (a minute or two for a
state's Part D prescribers) into `data/cache/` (gitignored); later runs are
instant. The demo pack is committed; `make demo-pack` regenerates it,
byte-identical, from the same public data. The design system, with a gallery
of every chart kind, is at `/styleboard`. Try "Build a brand performance
dashboard for Velarin in Texas" once the demo pack is mapped, and "Write the
outreach focus plan for the brand team" once you've approved focus areas and a
channel plan. Reports are at `/reports`.

## How it fits together

Start with the diagrams — each is kept current on every merge to `dev`:

- [System overview](docs/architecture/system-overview.md) — processes, ports, stores
- [Agent workflow](docs/architecture/agent-workflow.md) — lead, middleware, tools, subagents, skills
- [UI workflow](docs/architecture/ui-workflow.md) — pages, providers, hooks, data flow
- [Query lifecycle](docs/architecture/query-lifecycle.md) — one question, end to end

**Building something like this on MDA and CopilotKit?** Start with
[docs/MDA-COPILOTKIT-PLAYBOOK.md](docs/MDA-COPILOTKIT-PLAYBOOK.md): the
complete playbook, everything learned across the Intelligence Workbench,
T-Minus and Resonance (rules, bootstrap, every feature pattern, debugging).
The dated evidence behind it: [docs/STACK-NOTES.md](docs/STACK-NOTES.md). The public datasets, their
vintages and caveats, and how the demo pack is made:
[docs/DATA-SOURCES.md](docs/DATA-SOURCES.md). The design system (tokens,
validated chart palette, map ramps): [docs/DESIGN.md](docs/DESIGN.md).

```
agent/   Managed Deep Agent: agent.py (factory), instructions.md, agent_core/, middleware/,
         tools/ (data room, public data, map, charts, dashboard, modeling, report), skills/,
         publicdata/ (fetch + cache),
         analytics/ (area features, opportunity score, ChartSpec), compliance/ (PHI shield, small-cell
         suppression), genui/ (the UI catalog prompt, generated), trusted/, sandbox/
bridge/  workspace bridge (FastAPI, 127.0.0.1): PHI shield for uploads, sandbox previews,
         map shapes and drive times
web/     Next.js 16 app + CopilotKit runtime route, accounts, data room, map stage, charts,
         dashboards, Focus board, reports (reader, print page, PDF/PPTX export), generated UI
         catalog, SQLite (data/resonance.sqlite)
data/    demo/ (Velarin pack generator + pack), cache/, uploads/ and artifacts/ (gitignored)
docs/    architecture diagrams, stack notes, spikes, data sources
```

## Checks

```bash
make check     # zero model calls: ruff, pytest (agent, PHI shield, map, charts, dashboards, bridge),
               # mda build, tsc, Biome, adapter replay, route/ownership/artifact/dashboard checks,
               # Run Theater derivations, map checks (scorer parity, ramps), chart checks (spec
               # parity, mark rules), plan (optimizer parity), reports (the agent's doc, markdown,
               # live preview, deck), generated files up to date, one @ag-ui/client
make generated # rewrite generated files (the agent's UI catalog prompt, the web's source list)
make live-check # after a stack bump: sandbox write and read-back, regenerate, leave and return,
               # a message sent while an approval waits, a generative UI card, a background scan
               # (a few model calls; servers running; LIVE_EMAIL and LIVE_PASSWORD set)
make demo-pack # regenerate the synthetic Velarin pack
make build     # production Next build
make mermaid   # render and validate every diagram
```

## Workflow

- `dev` is the development branch (and the GitHub default). Releases are merged
  `dev` → `main` and tagged `vX.Y.Z`.
- New work happens on `feat/<name>` cut from `dev`, merged back into `dev`.
- Every feature merge updates the diagrams in `docs/architecture/`.

## Roadmap

0. Scaffold + spikes
1. Platform shell: accounts (passkeys), Midnight Aurora design system, Mission Control v1 → **v0.1.0**
2. Data room, PHI shield, public data, specialists, sandbox workspace explorer and live console
3. Map stage: artifacts, layers, weights with client-side scoring, inspector, drive times, demo mask → **v0.2.0**
4. Generative UI (native a2ui catalog), charts (ECharts), quadrant cross-filter, dashboards
5. Memories, feedback, compliance
6. Modeling: drivers, look-alikes, focus board, outreach plan → **v0.3.0**
7. Reports: written live, cited, versioned; PDF and PowerPoint
8. Showcase: background region scans, browser formulary checks, lineage, replay, Skills, How it works
9. Polish, demo script → **v1.0.0**

v1.0.1: the stack moved to CopilotKit 1.89 and MDA 0.10.5 (what changed is in the
playbook's §15.1).
v1.0.2: CopilotKit 1.90 and Next.js 16.4.6; regenerate and edit work again (playbook §15.2).
v1.0.3: MDA 0.10.7; each conversation stays bound to its own sandbox (playbook §15.3).
v1.0.4: CopilotKit 1.91, deepagents 0.7.44, MapLibre 5.24.1 (a critical XSS fix);
`make live-check` for the live pass after a stack bump (playbook §15.4).
v1.0.5: deepagents 0.7.46 with langchain-core 1.9; Better Auth 1.7.30 and security patches
under CopilotKit's runtime (playbook §15.5).
v1.0.6: MDA 0.11.1, CopilotKit 1.92.1, deepagents 0.7.49 with langchain 1.6 and langgraph 1.3;
a message sent while an approval waits is held and sent after it (playbook §15.6–15.7).
v1.0.7: Next.js 16.5.3 and other security patches, CopilotKit 1.93, MDA 0.11.4, langsmith 0.18;
`make live-check` also covers a generated card and a background scan (playbook §15.8).
v1.0.8: the session is read at request time, so Next.js 16.5's prefetch prerender no longer
flags signed-in pages; `make live-check` also fails on Next dev overlay issues (playbook §7.14).

After v1.0: NPPES specialties, Open Payments and Overture venues in the
prescriber and area views; the MDA hosted browser in place of the local one
once the LangSmith sandbox can reach the web (an egress exemption).
