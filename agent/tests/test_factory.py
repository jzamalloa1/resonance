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


def test_specialists_are_declared_with_their_tools():
    config = _definition({CONTEXT_KEY: {"depth": "deep"}}).config
    specs = {s["name"]: s for s in config["subagents"] if not s.get("async")}
    assert set(specs) == {
        "epidemiologist",
        "hcp-scout",
        "access-analyst",
        "outcomes-analyst",
        "data-steward",
        "insights-miner",
        "access-inspector",
        "writer",
    }
    assert [t.name for t in specs["hcp-scout"]["tools"]] == ["fetch_prescribers"]
    for spec in specs.values():
        assert spec["skills"] == ["/skills/"]
        assert spec["model"].model == "claude-sonnet-5-5"
        assert "WorkspaceMiddleware" in [m.name for m in spec["middleware"]]
    # The schema mapper pauses for the user, in the steward and on the lead.
    assert "confirm_schema_mapping" in specs["data-steward"]["interrupt_on"]
    assert "confirm_schema_mapping" in config["interrupt_on"]
    # The insights miner reads; it has no shell.
    access = next(m for m in specs["insights-miner"]["middleware"] if m.name == "ToolAccessMiddleware")
    assert "execute" in access.deny
    lead_tools = {t.name for t in config["tools"]}
    assert {"fetch_prescribers", "load_datasets", "confirm_schema_mapping", "record_themes"} <= lead_tools
    # The access inspector browses; it has no shell and no file writes.
    assert {t.name for t in specs["access-inspector"]["tools"]} >= {"open_page", "hand_off", "finish_browsing"}
    access = next(m for m in specs["access-inspector"]["middleware"] if m.name == "ToolAccessMiddleware")
    assert {"execute", "write_file"} <= access.deny
    # One background job: the region scanner, with its own tools, model and no approvals.
    (scanner,) = [s for s in config["subagents"] if s.get("async")]
    assert scanner["name"] == "region-scanner" and [t.name for t in scanner["tools"]] == ["scan_region"]
    assert scanner["interrupt_on"] == {} and scanner["model"].model == "claude-sonnet-5-5"
    assert "compare_regions" in lead_tools
    # The lead owns the map; two specialists can publish their own layers.
    assert {"build_area_features", "publish_layer", "set_map_view", "set_weights"} <= lead_tools
    assert "publish_layer" in [t.name for t in specs["epidemiologist"]["tools"]]
    assert "AppContextMiddleware" in [type(m).__name__ for m in config["middleware"]]
    # It draws charts in the chat and builds the dashboard; it knows the UI catalog.
    assert {"render_chart", "update_dashboard"} <= lead_tools
    assert "GenerativeUIPromptMiddleware" in [type(m).__name__ for m in config["middleware"]]
    # Modeling: the lead and the outcomes analyst fit the driver model; the lead
    # owns the focus plan, and the Focus board waits for the user.
    assert {"fit_driver_model", "propose_focus_areas", "plan_channels", "export_target_list"} <= lead_tools
    assert "propose_focus_areas" in config["interrupt_on"]
    assert "fit_driver_model" in [t.name for t in specs["outcomes-analyst"]["tools"]]
    # The analyst's own code waits for the user; the trusted model doesn't.
    assert "execute" in specs["outcomes-analyst"]["interrupt_on"]
    assert "fit_driver_model" not in specs["outcomes-analyst"]["interrupt_on"]
    # The lead writes and exports the report (so the preview streams); the writer only reads it.
    assert {"write_report", "read_report", "export_report"} <= lead_tools
    assert [t.name for t in specs["writer"]["tools"]] == ["read_report"]
    access = next(m for m in specs["writer"]["middleware"] if m.name == "ToolAccessMiddleware")
    assert {"execute", "write_file", "edit_file"} <= set(access.deny)
