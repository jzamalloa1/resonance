# Resonance

**Where else should we focus patient outreach?** Resonance is an agent and an
app for a pharma brand team. It takes in the team's current data and field
insights, finds where the brand resonates with patients and doctors and *why*,
then finds high-need places and doctors where it doesn't yet — and turns that
into an approved, costed outreach plan. Every step is visible while it runs:
subagents, progress, the files the agent writes in its sandbox, its commands.

Built on **Managed Deep Agents 0.10** (LangChain) and **CopilotKit v2**, local
first. Demo data: type 2 diabetes, a fictional brand ("Velarin") with synthetic
brand data built from real public data (CMS, CDC, Census). Not medical advice.

> Status: **Phase 3 — the map stage** (on `dev`; last release v0.1.0, v0.2.0
> after testing). The agent builds every ZIP area's need, access and the
> brand's resonance from public data and the approved brand files, and puts
> them on the map; weight sliders re-score it in the browser; an inspector
> shows any area in detail with drive times; a demo mask hides prescriber
> names. Before that: uploads through a PHI shield, five specialists, a
> sandbox file explorer and console. See [the roadmap](#roadmap).

## Quickstart

Prerequisites: [uv](https://docs.astral.sh/uv/) ≥ 0.13, Node ≥ 22, Google Chrome
(for headless checks and PDF export).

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
byte-identical, from the same public data. The design system is at
`/styleboard`.

## How it fits together

Start with the diagrams — each is kept current on every merge to `dev`:

- [System overview](docs/architecture/system-overview.md) — processes, ports, stores
- [Agent workflow](docs/architecture/agent-workflow.md) — lead, middleware, tools, subagents, skills
- [UI workflow](docs/architecture/ui-workflow.md) — pages, providers, hooks, data flow
- [Query lifecycle](docs/architecture/query-lifecycle.md) — one question, end to end

What changed in the stack versus the playbook this builds on:
[docs/STACK-NOTES.md](docs/STACK-NOTES.md). The public datasets, their
vintages and caveats, and how the demo pack is made:
[docs/DATA-SOURCES.md](docs/DATA-SOURCES.md). The design system (tokens,
validated chart palette, map ramps): [docs/DESIGN.md](docs/DESIGN.md).

```
agent/   Managed Deep Agent: agent.py (factory), instructions.md, agent_core/, middleware/,
         tools/, skills/, publicdata/ (fetch + cache), analytics/ (area features, opportunity score),
         compliance/ (PHI shield, small-cell suppression), trusted/, sandbox/
bridge/  workspace bridge (FastAPI, 127.0.0.1): PHI shield for uploads, sandbox previews,
         map shapes and drive times
web/     Next.js 16 app + CopilotKit runtime route, accounts, data room, map stage,
         SQLite (data/resonance.sqlite)
data/    demo/ (Velarin pack generator + pack), cache/, uploads/ and artifacts/ (gitignored)
docs/    architecture diagrams, stack notes, spikes, data sources
```

## Checks

```bash
make check     # zero model calls: ruff, pytest (agent, PHI shield, map tools, bridge), mda build,
               # tsc, Biome, adapter replay, route/ownership/artifact checks, Run Theater
               # derivations, map checks (scorer parity with Python, ramps), one @ag-ui/client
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

0. Scaffold + spikes — done
1. Platform shell: accounts (passkeys), Midnight Aurora design system, Mission Control v1 → **v0.1.0**
2. Data room, PHI shield, public data, specialists, sandbox workspace explorer and live console — done
3. Map stage: artifacts, layers, weights with client-side scoring, inspector, drive times, demo mask — on `dev` → v0.2.0
4. Generative UI, charts, dashboards
5. Memories, feedback, compliance
6. Modeling: drivers, look-alikes, focus board, outreach plan → v0.3.0
7. Reports (PDF, PPTX, XLSX)
8. Newest-feature showcase: background region scans, browser formulary checks, lineage, replay
9. Polish → v1.0.0
