"""The factory, called offline with stub runtimes (no model calls).

An exception inside the factory surfaces from MDA only as "agent factory
failed", so its contract is pinned here: same graph shape with or without a run
context, and the per-run choices (Quick/Deep) land where they should.
"""

from types import SimpleNamespace

from agent_core.context import CONTEXT_KEY

import agent as entry


def _definition(context):
    return entry.agent(SimpleNamespace(context=context))


def _shape(definition):
    config = definition.config
    return (
        config["name"],
        [type(m).__name__ for m in config.get("middleware", ())],
        [s.get("name") for s in config.get("subagents") or ()],
        sorted(getattr(t, "name", str(t)) for t in config.get("tools") or ()),
    )


def test_same_shape_with_and_without_a_run():
    no_run = _definition(None)
    deep = _definition({CONTEXT_KEY: {"depth": "deep"}})
    quick = _definition({CONTEXT_KEY: {"depth": "quick"}})
    assert _shape(no_run) == _shape(deep) == _shape(quick)
    assert no_run.config["name"] == entry.GRAPH_ID == "resonance"


def test_depth_picks_the_lead_model():
    deep = _definition({CONTEXT_KEY: {"depth": "deep"}}).config["model"]
    quick = _definition({CONTEXT_KEY: {"depth": "quick"}}).config["model"]
    assert deep.model == "claude-opus-5-5"
    assert quick.model == "claude-sonnet-5-5"


def test_reads_the_0_9_runtime_shape_too():
    legacy = SimpleNamespace(execution_runtime=SimpleNamespace(context={CONTEXT_KEY: {"depth": "quick"}}))
    assert entry.agent(legacy).config["model"].model == "claude-sonnet-5-5"


def test_browser_values_outside_our_key_are_ignored():
    stray = _definition({"depth": "quick"}).config["model"]
    assert stray.model == "claude-opus-5-5"
