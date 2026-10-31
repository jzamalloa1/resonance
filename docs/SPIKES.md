# Phase 0 spikes

Each new or version-dependent feature is proved here before anything is built
on it: the smallest check, its result, and the date. Live checks use Quick mode
and the smallest possible model call.

| # | Question | Status | Result |
|---|---|---|---|
| a | Does a message stream end to end on MDA 0.10 + CopilotKit (patched adapter, context only)? | pending keys | 2.0 RC is uninstallable (STACK-NOTES); running on 1.83.0 |
| b | Does CopilotKit's native gen-UI markdown transport render ` ```a2ui ` fences from a LangGraph agent, with no follow-up run? | pending keys | |
| c | How do async subagent runs surface through the adapter and our trackers? | pending keys | Tool names known: `start/check/update/cancel_async_task`, `list_async_tasks`; a second graph `resonance--general-purpose` is served |
| d | Is MDA's hosted browser available under `mda dev` for this org? | pending keys | |
| e | Is the LangSmith sandbox enabled, and do `setup.sh` geo wheels install? | pending keys | |
| f | Does `mda dev` run with `agent/` as a uv workspace member? | **pass** 2026-10-31 | Serves `resonance` and `resonance--general-purpose`; `mda build` copies only `agent/` |
| g | How long do Part D, PLACES and Overture pulls take from the sandbox? | pending keys | Endpoints answer keyless from this machine (2026-10-30) |
| h | Voice transcription and markdown node renderers | moved | Both were 2.0 features; revisit when 2.0 installs |
| i | Can a thread's sandbox be listed and read from outside the agent? | pending keys | SDK has `get_sandbox` / `ls` / `read`; MDA names sandboxes deterministically from deployment + thread |
| j | Do custom progress events reach the browser as AG-UI `CUSTOM` (also from a subagent)? Live stdout? | pending keys | The adapter forwards `on_custom_event` as `CUSTOM` (read in 0.0.44 source); sandbox `run(on_stdout=…)` exists |
| k | Can Next join an async subagent's run stream? | pending keys | |

Zero-cost checks already green (`make check`): factory offline tests, `mda build`,
no pre-releases in `uv.lock`, `tsc` (TS 7), adapter replay incl. context shaping
through a clone, one copy of `@ag-ui/client`, `next build`, all diagrams render.
