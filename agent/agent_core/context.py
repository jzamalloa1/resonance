"""The run's context: what the web server decided for this run.

The Next route builds it server-side (session user, the conversation's provider,
Quick/Deep depth, the user's memories and constraints, app context) and sends it
as LangGraph ``context`` under one key, ``resonance``. It never travels as
``configurable``: langgraph-api refuses a run that carries both (playbook §6.7),
and a factory entrypoint only sees ``context``. Nothing the browser sends can
reach it — the route overwrites the key.

Two readers:
- the factory, which gets the context on its runtime argument (MDA 0.10 adapts
  the server runtime: ``runtime.context``; 0.9 had ``runtime.execution_runtime``);
- code running inside the graph (middleware, tools), which reads the current
  run's context through LangGraph.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any, Literal

CONTEXT_KEY = "resonance"

Depth = Literal["quick", "deep"]


def from_mapping(context: object) -> dict[str, Any]:
    """Our namespaced block out of a raw run context, or ``{}``."""
    if isinstance(context, Mapping):
        block = context.get(CONTEXT_KEY)
        if isinstance(block, Mapping):
            return dict(block)
    return {}


def factory_context(runtime: object) -> dict[str, Any]:
    """The context MDA hands the factory, on either runtime shape.

    Schema lookups and state reads call the factory with no run, and so no
    context: the result is ``{}`` and the factory must still return the same
    graph shape.
    """
    context = getattr(runtime, "context", None)
    if context is None:
        execution = getattr(runtime, "execution_runtime", None)
        context = getattr(execution, "context", None)
    return from_mapping(context)


def run_context() -> dict[str, Any]:
    """The current run's context block, from inside a running graph.

    Outside a run (imports, unit tests) it is ``{}``.
    """
    try:
        from langgraph.runtime import get_runtime  # noqa: PLC0415

        block = from_mapping(get_runtime().context)
        if block:
            return block
    except Exception:  # noqa: BLE001 - no runtime outside a run
        pass
    try:
        from langgraph.config import get_config  # noqa: PLC0415

        configurable = get_config().get("configurable") or {}
    except RuntimeError:
        return {}
    # Given only `context`, langgraph-api copies it into `configurable` for the
    # run (verified on 0.16; re-checked on 0.18 in docs/SPIKES.md).
    return from_mapping(configurable)


def depth_of(block: Mapping[str, Any]) -> Depth:
    return "quick" if block.get("depth") == "quick" else "deep"
