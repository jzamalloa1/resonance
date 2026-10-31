# web/ — the Resonance app

Next.js 16 (App Router, Cache Components) with the CopilotKit runtime in
`src/app/api/copilotkit/[[...slug]]/route.ts`. The patched LangGraph adapter is
`src/lib/agent/resonance-agent.ts`; all CopilotKit imports go through
`src/lib/copilotkit/`.

```bash
npm run dev               # :3000 (or `make dev` from the root)
npm run typecheck         # TS 7, fresh (tsbuildinfo deleted first)
npm run verify:adapter    # adapter replay checks — run on every @ag-ui bump
```

Read `node_modules/next/dist/docs/` before writing route code: Next 16 differs
from older versions (see AGENTS.md).
