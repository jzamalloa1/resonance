"""The report on the agent side: citations, frozen figures, how write_report
merges a call into the saved report, LabelGuard on reports, reading it back
and exporting it. No network: the app API is a fake."""

import json

import pytest
from agent_core import app_api
from agent_core.context import carry_run_context
from langchain_core.messages import ToolMessage
from middleware.label_guard import LabelGuardMiddleware
from tests.test_compliance import MEMORIES, ToolRequest, audits  # noqa: F401  (fixture)
from tests.test_map import runtime
from tools import report as rep
from tools.dashboard import StatIn


def context(description, value):
    return {"description": description, "value": json.dumps(value)}


STATE = {
    "map": {"state": "TX", "features": {"artifact": "art-f"}},
    "weights": {"values": {"diabetes_pct": 0.6}, "source": "agent"},
    "drivers": {"artifact": "art-d", "state": "TX", "r2": 0.81, "at": 1_762_400_000_000},
    "focus": {
        "status": "approved",
        "areas": [
            {
                "zcta": "78541",
                "name": "Edinburg",
                "why": "High need, low share",
                "metrics": {"untapped_nbrx": 120.4, "brand_nbrx": 7, "county_name": "Hidalgo", "lat": 26.3},
            }
        ],
        "plan": {"artifact": "art-p", "budget": 1_500_000, "at": 1_762_400_000_000},
    },
    "ag-ui": {
        "context": [
            context("resonance.map", {"weights_set_by_user": {"diabetes_pct": 0.9}, "mask": True}),
            context("resonance.focus", {"plan_budget_set_by_user": 2_000_000}),
        ]
    },
}


# ---------------------------------------------------------------- citations


def test_citations_are_found_in_order_and_mapped_to_known_ids():
    assert rep.cited("A [@places]. B [@acs; @places], C [@model:plan].") == ["places", "acs", "model:plan"]
    known = {"places", "acs", "partd", "brand", "model:drivers"}
    text, unknown = rep.resolve_citations("x [@cdc_places, @CMS] y [@acs; @nope] z [@model:drivers]", known)
    assert text == "x[@places] y[@acs] z[@model:drivers]"
    assert unknown == ["cms", "nope"]
    assert rep.resolve_citations("only [@nope].", known) == ("only.", ["nope"])


# ---------------------------------------------------------------- figures


def test_figures_are_frozen_from_the_conversation():
    m = rep.build_figure(rep.FigureIn(kind="map", layer="opportunity", caption="Where"), STATE)
    # The user's slider weights win over the agent's; the approved areas are outlined.
    assert m["map"] == {
        "features": "art-f",
        "state": "TX",
        "layer": "opportunity",
        "focus": ["78541"],
        "weights": {"diabetes_pct": 0.9},
    }
    assert m["caption"] == "Where" and "brand" in m["sources"]
    resonance = rep.build_figure(rep.FigureIn(kind="map", layer="resonance"), STATE)
    assert "weights" not in resonance["map"]
    # The plan at the user's budget.
    assert rep.build_figure(rep.FigureIn(kind="plan"), STATE)["plan"] == {"artifact": "art-p", "budget": 2_000_000}
    assert rep.build_figure(rep.FigureIn(kind="drivers"), STATE)["drivers"] == "art-d"
    # Areas keep only what the table shows: no raw brand counts (small cells).
    (area,) = rep.build_figure(rep.FigureIn(kind="areas"), STATE)["areas"]
    assert area["metrics"] == {"untapped_nbrx": 120.4, "county_name": "Hidalgo"}
    stats = rep.build_figure(rep.FigureIn(kind="stats", stats=[StatIn(value=7, label="NBRx")]), STATE)
    assert stats["stats"][0]["value"] == "<11"


def test_figures_say_what_is_missing():
    empty: dict = {}
    assert "build_area_features" in rep.build_figure(rep.FigureIn(kind="map"), empty)
    assert "driver model" in rep.build_figure(rep.FigureIn(kind="drivers"), empty)
    assert "channel plan" in rep.build_figure(rep.FigureIn(kind="plan"), empty)
    assert "focus areas" in rep.build_figure(rep.FigureIn(kind="areas"), empty)
    assert "render_chart" in rep.build_figure(rep.FigureIn(kind="chart"), empty)


# ---------------------------------------------------------------- write_report


@pytest.fixture
def store(monkeypatch):
    saved: list[dict] = []
    current: dict = {"value": None}

    async def report(thread_id, report_id=None):
        return current["value"]

    async def save_report(body):
        version = (current["value"] or {}).get("version", 0) + 1
        out = {"id": body["id"] or "rpt-1", "version": version, "title": body["title"], "doc": body["doc"]}
        saved.append(body)
        current["value"] = out
        return out

    async def datasets():
        return [{"name": "nbrx_by_zip_weekly.csv", "version": 2, "status": "ready", "createdAt": 1_762_300_000_000}]

    monkeypatch.setattr(app_api, "report", report)
    monkeypatch.setattr(app_api, "save_report", save_report)
    monkeypatch.setattr(app_api, "datasets", datasets)
    return saved, current


def rt_with(state):
    rt = runtime()
    rt.state = state
    rt.config = {"configurable": {"run_id": "run-42"}}
    return rt


async def test_write_report_creates_then_revises_by_section(store):
    saved, current = store
    first = rep.ReportUpdate(
        title="Velarin outreach focus plan: Texas",
        summary="Focus on the Valley [@places; @model:drivers].",
        highlights=[StatIn(value=5, label="Prescribers reached"), StatIn(value=1_500_000, unit="$", label="Budget")],
        sections=[
            rep.SectionIn(heading="Where it resonates", body="Hotspots [@brand].", figures=[rep.FigureIn(kind="map")]),
            rep.SectionIn(heading="Why", body="Drivers [@cdc_places].", figures=[rep.FigureIn(kind="drivers")]),
        ],
    )
    command = await rep.write_report.coroutine(update=first, runtime=rt_with(STATE))
    result = json.loads(command.update["messages"][0].content)
    doc = saved[0]["doc"]
    assert saved[0]["id"] is None and saved[0]["runId"] == "run-42"
    assert [s["heading"] for s in doc["sections"]] == ["Where it resonates", "Why"]
    assert doc["sections"][1]["body"] == "Drivers[@places]." and doc["sections"][0]["run"] == "run-42"
    # Small counts are suppressed in the headline numbers.
    assert doc["highlights"][0]["value"] == "<11" and doc["highlights"][1]["value"] == 1_500_000
    # References: cited first, in order of appearance, then the figures' own.
    ids = [s["id"] for s in doc["sources"]]
    assert ids[:3] == ["places", "model:drivers", "brand"] and "acs" in ids
    brand = next(s for s in doc["sources"] if s["id"] == "brand")
    assert "nbrx_by_zip_weekly.csv (v2)" in brand["note"]
    assert command.update["report"]["id"] == "rpt-1" and result["version"] == 1
    assert "dropped_citations" not in result

    keep, drop = (s["id"] for s in doc["sections"])
    second = rep.ReportUpdate(
        sections=[
            rep.SectionIn(id=keep, heading="Where it resonates today", body="Rewritten [@nowhere]."),
            rep.SectionIn(heading="Next steps", body="Do it."),
            rep.SectionIn(id="s_madeup", heading="Plan", body="x", figures=[rep.FigureIn(kind="chart")]),
        ],
        remove=[drop],
    )
    command = await rep.write_report.coroutine(update=second, runtime=rt_with(STATE))
    result = json.loads(command.update["messages"][0].content)
    doc = saved[1]["doc"]
    assert saved[1]["id"] == "rpt-1" and saved[1]["title"] == "Velarin outreach focus plan: Texas"
    assert [s["heading"] for s in doc["sections"]] == ["Where it resonates today", "Next steps", "Plan"]
    assert doc["sections"][0]["id"] == keep and doc["sections"][0]["body"] == "Rewritten."
    assert result["dropped_citations"] == ["nowhere"] and "places" in result["citable"]
    assert any("s_madeup" in e for e in result["errors"]) and any("render_chart" in e for e in result["errors"])
    # The summary kept citing places and model:drivers; the removed section's figure source went.
    assert [s["id"] for s in doc["sources"]][:2] == ["places", "model:drivers"]
    assert result["version"] == 2


async def test_write_report_needs_a_title_and_something_to_change(store):
    command = await rep.write_report.coroutine(update=rep.ReportUpdate(summary="x"), runtime=rt_with(STATE))
    assert "title" in json.loads(command.update["messages"][0].content)["error"]
    _, current = store
    current["value"] = {"id": "rpt-1", "version": 3, "title": "T", "doc": {"sections": []}}
    command = await rep.write_report.coroutine(update=rep.ReportUpdate(), runtime=rt_with(STATE))
    assert "Nothing to change" in json.loads(command.update["messages"][0].content)["error"]


async def test_label_guard_blocks_an_off_label_report(audits):  # noqa: F811
    async def handler(request):
        return ToolMessage("saved", tool_call_id="call-9")

    bad = {"update": {"sections": [{"heading": "Next steps", "body": "Invite teens to screening events in 78541."}]}}
    fine = {"update": {"summary": "Diabetes is common among adults 65+ in 78541 [@places]."}}
    with carry_run_context({"memories": MEMORIES}):
        blocked = await LabelGuardMiddleware().awrap_tool_call(ToolRequest("write_report", bad), handler)
        passed = await LabelGuardMiddleware().awrap_tool_call(ToolRequest("write_report", fine), handler)
    body = json.loads(blocked.content)
    assert blocked.status == "error" and "report" in body["error"]
    assert body["findings"][0]["field"] == "sections[0].body" and body["findings"][0]["term"] == "teens"
    assert passed.content == "saved"
    assert audits == [("compliance.block", None, {"tool": "write_report", "terms": ["teens"]})]


# ---------------------------------------------------------------- reading and exporting


def test_as_markdown_reads_back_with_ids_and_references():
    text = rep.as_markdown(
        {
            "id": "rpt-1",
            "version": 2,
            "title": "Plan",
            "doc": {
                "summary": "S",
                "sections": [
                    {
                        "id": "s_1",
                        "heading": "H",
                        "body": "B",
                        "by": "user",
                        "figures": [{"kind": "map", "map": {"layer": "opportunity"}, "caption": "C"}],
                    }
                ],
                "sources": [{"id": "places", "publisher": "CDC", "name": "PLACES", "vintage": "2025 release"}],
            },
        }
    )
    assert "## H  [id s_1 — edited by the user]" in text
    assert "Figure: map opportunity — C" in text and "[@places] CDC, PLACES (2025 release)" in text


async def test_export_report_asks_the_web_app_with_the_mask(store, monkeypatch):
    _, current = store
    current["value"] = {"id": "rpt-1", "version": 3, "title": "Plan", "doc": {}}
    asked = []

    async def export_report(report_id, formats, mask):
        asked.append((report_id, formats, mask))
        meta = {"detail": "8 pages"}
        return [{"id": "exp_1", "kind": "report_pdf", "filename": "plan-v3.pdf", "size": 9, "meta": meta}]

    monkeypatch.setattr(app_api, "export_report", export_report)
    out = json.loads(await rep.export_report.coroutine(runtime=rt_with(STATE), formats=["pdf"]))
    assert asked == [("rpt-1", ["pdf"], True)]
    assert out["exports"] == [
        {"id": "exp_1", "kind": "report_pdf", "filename": "plan-v3.pdf", "size": 9, "detail": "8 pages"}
    ]
    assert out["mask"] is True and out["version"] == 3


# ---------------------------------------------------------------- the doc fixture (web/scripts/verify-reports.ts)

DOC_FIXTURE = __import__("pathlib").Path(__file__).parent / "fixtures" / "report-doc.json"


async def sample_doc() -> dict:
    """A report as write_report saves it: what the web app's schema must accept."""
    saved: list[dict] = []

    async def report(thread_id, report_id=None):
        return None

    async def save_report(body):
        saved.append(body)
        return {"id": "rpt-1", "version": 1, "title": body["title"], "doc": body["doc"]}

    async def datasets():
        return [{"name": "nbrx_by_zip_weekly.csv", "version": 2, "status": "ready", "createdAt": 1_762_300_000_000}]

    patched = {"report": report, "save_report": save_report, "datasets": datasets}
    old = {k: getattr(app_api, k) for k in patched}
    for k, v in patched.items():
        setattr(app_api, k, v)
    try:
        update = rep.ReportUpdate(
            title="Velarin outreach focus plan: Texas",
            subtitle="Velarin · Texas · Brand team · November 2026",
            summary="- Focus on **five** Valley areas [@places; @model:drivers].\n- Spend $2M [@model:plan].",
            highlights=[StatIn(value=5, label="Focus areas", unit="areas"), StatIn(value=8, label="Small count")],
            sections=[
                rep.SectionIn(
                    heading="Where to focus next",
                    body="### Why these\nLook-alikes of the hotspots [@brand].\n\n1. Edinburg\n2. Pharr",
                    figures=[
                        rep.FigureIn(kind="map", layer="opportunity", caption="Focus"),
                        rep.FigureIn(kind="areas"),
                    ],
                ),
                rep.SectionIn(
                    heading="Channel plan",
                    body="Reps first [@model:plan].",
                    figures=[rep.FigureIn(kind="plan"), rep.FigureIn(kind="drivers")],
                ),
                rep.SectionIn(
                    heading="Projected impact",
                    body="About 376 new patients a year [@model:plan].",
                    figures=[
                        rep.FigureIn(kind="chart", chart_id="art-c"),
                        rep.FigureIn(kind="stats", stats=[StatIn(value=376, label="New patients a year")]),
                    ],
                ),
            ],
        )
        await rep.write_report.coroutine(update=update, runtime=rt_with(STATE))
    finally:
        for k, v in old.items():
            setattr(app_api, k, v)
    return saved[0]["doc"]


def shape(value):
    if isinstance(value, dict):
        return {k: shape(v) for k, v in sorted(value.items())}
    if isinstance(value, list):
        return [shape(value[0])] if value else []
    return type(value).__name__


async def test_the_doc_fixture_has_the_tools_shape():
    fixture = json.loads(DOC_FIXTURE.read_text())
    assert shape(await sample_doc()) == shape(fixture), (
        "stale: PYTHONPATH=agent uv run python agent/tests/test_report.py"
    )


if __name__ == "__main__":
    import asyncio

    DOC_FIXTURE.write_text(json.dumps(asyncio.run(sample_doc()), indent=1) + "\n")
    print(f"Wrote {DOC_FIXTURE}")
