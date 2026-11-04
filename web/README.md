# web/ — the Resonance app

Next.js 16 (App Router, Cache Components) with the CopilotKit runtime in
`src/app/api/copilotkit/[[...slug]]/route.ts`. The patched LangGraph adapter is
`src/lib/agent/resonance-agent.ts`; all CopilotKit imports go through
`src/lib/copilotkit/`.

```bash
npm run dev                  # :3000 (or `make dev` from the root)
npm run typecheck            # route types regenerated, then TS 7 from scratch
npm run lint                 # Biome
npm run verify:adapter       # adapter replay checks — run on every @ag-ui bump
npm run verify:routes        # runtime-path matcher + thread ownership, throwaway DB
npm run verify:run-theater   # lanes, plan, graph, cost from a synthetic run
npm run verify:map           # scorer parity with Python, ramps, map helpers, the demo mask
npm run verify:charts        # ChartSpec parity with Python, mark rules per chart kind, tiles, UI catalog
npm run genui:export         # rewrite agent/genui/catalog.md from src/lib/genui (genui:check: stale?)
npm run db:generate          # after a schema change: write the next migration
npm run db:auth-schema       # after changing auth plugins: regenerate Better Auth's tables
```

```
src/app/(auth)/            login, signup (passkey first, password fallback)
src/app/(app)/             the signed-in app: explore, data (data room), dashboards, settings, audit, styleboard,
                           placeholders
src/app/api/               auth (Better Auth), copilotkit (runtime + ownership), threads,
                           datasets (uploads through the PHI shield, demo pack), workspace (sandbox
                           index, previews, downloads), artifacts/[id] (map layers, owner only),
                           geo (shapes, drive times via the bridge), dashboards (versions, restore, pin),
                           internal/{datasets,artifacts,dashboards} (the agent's way in: token + user)
src/components/            ui (shadcn-style on Radix), shell, explore (chat, cards, drop target),
                           map (canvas, Layers/Area panel, weights, inspector, legend, quadrant lens),
                           charts (ECharts chart, frame, table view, sources), dashboards (canvas, tiles,
                           mini-map, history), genui (our generated-UI components),
                           mission (graph, lanes, plan, workspace, console…), approvals, data-room, settings, brand
src/lib/run/               the Run Theater model: lanes, plan, reasoning, graph, workspace, console, useRun()
src/lib/geo/               the map stage: MapStageProvider (incl. the charts' cross-filter), score.ts
                           (= agent/analytics/score.py), ramps, artifact and shape loading; src/lib/mask.ts
src/lib/charts/            ChartSpec (= agent/analytics/charts.py), spec → ECharts option, theme, formats, samples
src/lib/dashboards/        tile schema and placement, DashboardStageProvider, browser calls
src/lib/genui/             the generated-UI catalog (definition: props without React; catalog: bound, themed)
src/lib/server/            db (Drizzle + migrations), auth, identity, threads, history runner, audit,
                           datasets, artifacts, dashboards, workspace and geo (bridge clients), internal
src/lib/generated/         files made from the agent's code (sources.json): `make generated`
src/proxy.ts               no session cookie → /login
drizzle/                   SQL migrations, applied when the database opens
```

Read `node_modules/next/dist/docs/` before writing route code: Next 16 differs
from older versions (see AGENTS.md).
