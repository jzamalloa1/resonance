# Resonance — local development.
#
# The MDA CLI runs pinned through uvx, so this repo never upgrades the shared
# `mda` uv tool other projects on this machine use. Keep MDA_VERSION in step
# with agent/pyproject.toml.
MDA_VERSION := 0.11.1
MDA := uvx --python 3.14 --from managed-deepagents==$(MDA_VERSION) mda
CHECK_DIR := .verify

.PHONY: help install dev agent web bridge check check-agent check-web live-check build mermaid demo-pack generated

help:
	@echo "make install   — Python workspace + web dependencies"
	@echo "make dev       — agent (:2024) + web (:3000) + bridge (:2025) together"
	@echo "make agent     — mda dev only"
	@echo "make web       — next dev only"
	@echo "make bridge    — workspace bridge only (127.0.0.1:2025)"
	@echo "make check     — every zero-cost check (no model calls)"
	@echo "make live-check — the live pass after a stack bump (model calls; servers running)"
	@echo "make build     — production Next build"
	@echo "make mermaid   — render and validate every diagram in docs/"
	@echo "make demo-pack — regenerate the synthetic Velarin pack (data/demo/)"
	@echo "make generated — rewrite files made from other code (UI catalog prompt, sources)"

install:
	uv sync --all-packages
	cd web && npm ci
	# The access inspector records its browser sessions: Playwright's ffmpeg
	# (a small download into Playwright's cache; Chrome itself is the installed one).
	cd web && npx playwright-core install ffmpeg

dev:
	uv run honcho start

# The dev server runs one run at a time by default, so a second conversation
# waits for the first; N_JOBS_PER_WORKER lets eight run side by side.
agent:
	cd agent && N_JOBS_PER_WORKER=8 $(MDA) dev . --no-browser

web:
	cd web && npm run dev

bridge:
	uv run --env-file .env uvicorn --app-dir bridge workspace_bridge.app:app --host 127.0.0.1 --port 2025

check: check-agent check-web

check-agent:
	uv run ruff check agent bridge data/demo
	uv run --all-packages pytest -q
	cd agent && $(MDA) build . --out ../$(CHECK_DIR)/mda-build > /dev/null 2>&1 && echo "mda build: ok" || { echo "mda build FAILED (rerun without redirect)"; exit 1; }
	@grep -E '^version = "[0-9.]+(a|b|rc|\.dev)[0-9]+"' uv.lock && { echo "pre-release in uv.lock"; exit 1; } || echo "uv.lock: no pre-releases"

check-web:
	cd web && npm run typecheck
	cd web && npm run lint
	cd web && npm run verify:adapter
	cd web && npm run verify:routes
	cd web && npm run verify:run-theater
	cd web && npm run verify:map
	cd web && npm run verify:plan
	cd web && npm run verify:reports
	cd web && npm run verify:charts
	cd web && npm run genui:check
	@cd agent && uv run --quiet python -m publicdata.catalog | diff -q - ../web/src/lib/generated/sources.json > /dev/null && echo "sources.json: up to date" || { echo "web/src/lib/generated/sources.json is stale: make generated"; exit 1; }
	@# One version of each on the app's path. CopilotKit's Managed Channels
	@# packages nest their own; the runtime loads them only when channels are on.
	@cd web && npm ls @ag-ui/client @ag-ui/core --all --parseable --long 2>/dev/null \
	  | grep -v '/@copilotkit/channels-' | sed 's/.*:@/@/' | sort -u \
	  | awk -F@ '{ n[$$2]++ } END { for (p in n) if (n[p] > 1) { print "two versions of @" p ": npm ls @" p; exit 1 } print "@ag-ui/client, core: one copy each" }'

# The live pass after a stack bump: a sandbox write and read-back, a regenerate,
# leave and return (a few Quick-mode model calls; the servers must be running).
# LIVE_EMAIL=… LIVE_PASSWORD=… make live-check
live-check:
	cd web && npm run live:stack

build:
	cd web && npm run build

mermaid:
	@for f in docs/architecture/*.md; do echo "== $$f"; (cd web && OUT_DIR=../$(CHECK_DIR)/mermaid/$$(basename $$f .md) node scripts/render-mermaid.mjs ../$$f) || exit 1; done

demo-pack:
	uv run python data/demo/generate.py

# The agent's generative UI prompt (from the browser's catalog) and the
# browser's copy of the source catalog (from the agent's); `make check` fails
# when either is stale.
generated:
	cd web && npm run genui:export
	cd agent && uv run --quiet python -m publicdata.catalog > ../web/src/lib/generated/sources.json
