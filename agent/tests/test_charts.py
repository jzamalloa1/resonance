"""Charts, dashboards and generative UI on the agent side: the ChartSpec twin,
render_chart, update_dashboard, the dashboard app context and the catalog
prompt. No network: the app API and the sandbox are fakes."""

import json
from pathlib import Path

import pandas as pd
import pytest
from agent_core import app_api
from analytics.charts import ChartSpec, check_spec
from langchain_core.messages import AIMessage, HumanMessage
from middleware import genui
from middleware.app_context import DASHBOARD, AppContextMiddleware
from pydantic import ValidationError
from tests.test_map import FakeBackend, published, runtime  # noqa: F401  (fixture)
from tools import charts as chart_tools
from tools import dashboard as dash

CASES = json.loads((Path(__file__).parent / "fixtures" / "chart-specs.json").read_text())["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_chart_spec_twin_agrees_with_the_fixture(case):
    try:
        spec = ChartSpec.model_validate(case["spec"])
    except ValidationError:
        assert not case["valid"]
        return
    assert case["valid"]
    assert check_spec(spec, case["columns"]) == case["problems"]


def test_chart_table_keeps_named_columns_sorts_cuts_and_suppresses():
    frame = pd.DataFrame(
        {"zcta": [78501, 75001, 75002], "need": [16.7, 10.0, 12.0], "patients": [5, 0, 900], "extra": [1, 2, 3]}
    )
    spec = ChartSpec(
        kind="bar", title="t", x="zcta", y="need", key="zcta", link="zcta", sort="desc", limit=2, size="patients"
    )
    table, hidden, truncated = chart_tools.chart_table(frame, spec, ["patients"])
    assert list(table.columns) == ["zcta", "patients", "need"]
    assert table["zcta"].tolist() == ["78501", "75002"]
    assert table["patients"].isna().tolist() == [True, False]
    assert hidden == {"patients": 1} and not truncated


async def test_render_chart_publishes_a_chart_artifact(published):  # noqa: F811
    csv = b"county,n\nHarris,40\nDallas,7\n"
    rt = runtime(FakeBackend({"/workspace/out/c.csv": csv}))
    spec = ChartSpec(kind="bar", title="By county", x="county", y="n", sources=["places", "brand", "nope"])
    result = json.loads(await chart_tools.render_chart.coroutine(path="/workspace/out/c.csv", spec=spec, runtime=rt))
    artifact = published[0]
    assert artifact["kind"] == "chart" and artifact["thread"] == "t-1"
    assert artifact["meta"]["spec"]["kind"] == "bar" and "subtitle" not in artifact["meta"]["spec"]
    assert [s["id"] for s in artifact["meta"]["sources"]] == ["places", "brand"]
    # "n" holds whole numbers: a count, so Dallas's 7 is blanked before it leaves the sandbox.
    assert artifact["data"]["data"] == [["Harris", 40], ["Dallas", None]]
    assert result == {"chart": "art-1", "title": "By county", "kind": "bar", "rows": 2, "suppressed": {"n": 1}}


async def test_render_chart_explains_a_spec_that_does_not_fit(published):  # noqa: F811
    rt = runtime(FakeBackend({"/workspace/out/c.csv": b"county,n\nHarris,40\n"}))
    spec = ChartSpec(kind="bar", title="x", x="county", y="count")
    result = json.loads(await chart_tools.render_chart.coroutine(path="/workspace/out/c.csv", spec=spec, runtime=rt))
    assert result["error"] == 'no column "count"' and result["columns"] == ["county", "n"]
    missing = json.loads(await chart_tools.render_chart.coroutine(path="/workspace/out/x.csv", spec=spec, runtime=rt))
    assert "No file" in missing["error"] and not published


# ---------------------------------------------------------------- dashboards


def test_place_fills_the_first_gap_and_widen_closes_rows():
    tiles = [{"id": "a", "layout": {"x": 0, "y": 0, "w": 8, "h": 5}}]
    assert dash.place(tiles, 3, 3) == {"x": 8, "y": 0, "w": 3, "h": 3}
    assert dash.place(tiles, 6, 5) == {"x": 0, "y": 5, "w": 6, "h": 5}
    tiles.append({"id": "b", "layout": dash.place(tiles, 6, 5)})
    dash.widen(tiles, {"a", "b"})
    assert tiles[0]["layout"]["w"] == 12 and tiles[1]["layout"]["w"] == 12


@pytest.fixture
def board(monkeypatch):
    saved: list[dict] = []
    current: dict = {"value": None}

    async def dashboard(thread_id):
        return current["value"]

    async def save_dashboard(body):
        version = (current["value"] or {}).get("version", 0) + 1
        current["value"] = {"id": "dsh-1", "version": version, "title": body["title"], "tiles": body["tiles"]}
        saved.append(body)
        return current["value"]

    monkeypatch.setattr(app_api, "dashboard", dashboard)
    monkeypatch.setattr(app_api, "save_dashboard", save_dashboard)
    return saved, current


async def test_update_dashboard_builds_tiles_and_points_the_browser(board):
    saved, _ = board
    rt = runtime()
    rt.state = {"map": {"state": "TX", "features": {"artifact": "art-f"}}}
    update = dash.DashboardUpdate(
        title="Velarin · Texas",
        tiles=[
            dash.TileIn(kind="stat", title="NBRx", stat=dash.StatIn(value=34436, delta=6, delta_unit="%")),
            dash.TileIn(kind="chart", title="Trend", chart_id="art-c", size="l"),
            dash.TileIn(kind="map", title="Opportunity", layer="opportunity"),
            dash.TileIn(kind="text", title="Note"),
        ],
    )
    command = await dash.update_dashboard.coroutine(update=update, runtime=rt)
    result = json.loads(command.update["messages"][0].content)
    tiles = saved[0]["tiles"]
    assert [t["kind"] for t in tiles] == ["stat", "chart", "map"]
    assert tiles[0]["stat"] == {"value": 34436, "delta": 6, "delta_unit": "%"}
    assert tiles[2]["map"] == {"features": "art-f", "state": "TX", "layer": "opportunity"}
    assert result["errors"] == ["Note: a text tile needs text"] and result["added"] == 3
    # Stat (3 wide) and the trend (8) share the top row; the map takes a full row below.
    assert tiles[0]["layout"]["w"] + tiles[1]["layout"]["w"] <= 12 and tiles[2]["layout"]["w"] == 12
    assert command.update["dashboard"]["id"] == "dsh-1" and command.update["dashboard"]["version"] == 1


async def test_update_dashboard_keeps_the_users_layout(board):
    saved, current = board
    current["value"] = {
        "id": "dsh-1",
        "version": 4,
        "title": "Mine",
        "tiles": [
            {"id": "t_a", "kind": "text", "title": "Old", "text": "x", "layout": {"x": 6, "y": 2, "w": 6, "h": 3}},
            {"id": "t_b", "kind": "text", "title": "Gone", "text": "y", "layout": {"x": 0, "y": 0, "w": 6, "h": 3}},
        ],
    }
    update = dash.DashboardUpdate(tiles=[dash.TileIn(id="t_a", kind="text", title="New", text="z")], remove=["t_b"])
    command = await dash.update_dashboard.coroutine(update=update, runtime=runtime())
    (tile,) = saved[0]["tiles"]
    assert tile["id"] == "t_a" and tile["title"] == "New" and tile["layout"] == {"x": 6, "y": 2, "w": 6, "h": 3}
    assert saved[0]["title"] == "Mine" and command.update["dashboard"]["version"] == 5


async def test_a_map_tile_needs_the_map(board):
    update = dash.DashboardUpdate(tiles=[dash.TileIn(kind="map", title="Map", layer="resonance")])
    command = await dash.update_dashboard.coroutine(update=update, runtime=runtime())
    result = json.loads(command.update["messages"][0].content)
    assert result["errors"] == ["Map: build the map first (build_area_features)"]


# ---------------------------------------------------------------- context and prompt


def test_dashboard_context_joins_the_map_context_on_the_user_message():
    value = {"title": "Mine", "tiles": [{"id": "t_a", "kind": "stat", "title": "NBRx", "at": "0,0 3x3"}]}
    state = {"ag-ui": {"context": [{"description": DASHBOARD, "value": json.dumps(value)}]}}

    class Request:
        def __init__(self, messages):
            self.state, self.messages = state, messages

        def override(self, messages):
            return Request(messages)

    out = AppContextMiddleware()._apply(Request([HumanMessage("hi")]))
    text = out.messages[-1].content
    assert "<dashboard_context>" in text and '"title":"NBRx"' in text and "<map_context>" not in text


def test_generative_ui_catalog_goes_into_the_system_prompt_once():
    block = genui.catalog()
    assert block.startswith("# Showing UI in your replies") and "AreaTable" in block and "<!--" not in block

    class Request:
        def __init__(self, system_prompt, messages=()):
            self.system_prompt, self.messages = system_prompt, list(messages)

        def override(self, system_prompt=None, messages=None):
            return Request(system_prompt or self.system_prompt, self.messages if messages is None else messages)

    once = genui.GenerativeUIPromptMiddleware._merge(Request("You are Resonance."))
    twice = genui.GenerativeUIPromptMiddleware._merge(once)
    assert once.system_prompt.startswith("You are Resonance.\n\n# Showing UI")
    assert twice.system_prompt == once.system_prompt
    assert '"version":"1.0"' in block and '"v1.0"' not in block


def test_old_generative_ui_versions_in_the_leads_history_become_current():
    old = '```a2ui\n{"version":"v1.0","createSurface":{"surfaceId":"s"}}\n```'
    history = [
        HumanMessage('say "v1.0"'),
        AIMessage(old, id="a"),
        AIMessage([{"type": "text", "text": old}, {"type": "tool_use", "id": "t", "name": "x", "input": {}}], id="b"),
    ]
    out = genui.current_versions(history)
    assert out[0] is history[0]
    assert out[1].content == old.replace('"v1.0"', '"1.0"') and out[1].id == "a"
    assert out[2].content[0]["text"] == out[1].content and out[2].content[1] == history[2].content[1]
    assert history[1].content == old
    fresh = [AIMessage(old.replace('"v1.0"', '"1.0"'))]
    assert genui.current_versions(fresh) is fresh


def test_a_stat_in_percent_must_be_a_percent():
    with pytest.raises(ValidationError, match="not a percent"):
        dash.StatIn(value=34436, unit="%", delta=6)
    assert dash.StatIn(value=18.6, unit="%").unit == "%"
    assert dash.StatIn(value=34436, delta=6, delta_unit="%").unit is None
