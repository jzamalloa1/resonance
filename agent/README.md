# agent/ — the Resonance Managed Deep Agent

`agent.py` is a factory MDA calls on every run (Quick/Deep model, the user's
context). Graph id: `resonance`. See
[../docs/architecture/agent-workflow.md](../docs/architecture/agent-workflow.md).

```bash
make agent                          # from the repo root: mda dev on :2024
uv run --all-packages pytest -q     # offline tests (no model calls)
```

The MDA CLI runs pinned through `uvx` (see the root Makefile), so the shared
`mda` tool on this machine is never upgraded. Never set `backend`, `store`,
`checkpointer`, `memory`, `skills` or `system_prompt` in `define_deep_agent`:
the runtime owns them. The lead's prompt is `instructions.md`.
