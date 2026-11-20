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

from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Literal

CONTEXT_KEY = "resonance"

#: Inside a subagent: the id of the lead's ``task`` call running it.
TASK_CALL = "_task_call"

#: The lead's context block, carried into subagents (middleware/run_context.py).
_CARRIED: ContextVar[dict[str, Any] | None] = ContextVar("resonance_run_context", default=None)


@contextmanager
def carry_run_context(block: dict[str, Any]) -> Iterator[None]:
    """Make ``block`` the run context for everything awaited inside (subagents included)."""
    token = _CARRIED.set(block or None)
    try:
        yield
    finally:
        _CARRIED.reset(token)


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

    Read from the runtime's context: the lead's, and since `mda dev` 0.10.5
    (langgraph-api 0.19.0rc1) a subagent's too. Under langgraph-api 0.18 a
    subagent got none and read the block the lead carried in, still the
    fallback. Outside a run (imports, unit tests) it is ``{}``.
    """
    try:
        from langgraph.runtime import get_runtime  # noqa: PLC0415

        block = from_mapping(get_runtime().context)
        if block:
            return block
    except Exception:  # noqa: BLE001 - no runtime outside a run
        pass
    carried = _CARRIED.get()
    if carried:
        return dict(carried)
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


def current_task_call() -> str | None:
    """The delegation (lead ``task`` call) the current code runs under, if any."""
    carried = _CARRIED.get()
    return str(carried.get(TASK_CALL)) if carried and carried.get(TASK_CALL) else None
