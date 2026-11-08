"""The access inspector's browser tools: each step goes to the web app's browser
and out as a live event; a hand-off waits on the user; finishing records the
session in the canvas. No browser: the web app is a fake."""

import json
from types import SimpleNamespace

import pytest
from agent_core import app_api
from middleware.canvas import merge_browser
from tools import browser


@pytest.fixture
def web(monkeypatch):
    calls: list[tuple[str, str, dict]] = []
    events: list[tuple[str, dict]] = []

    async def fake_browser(thread_id, action, **fields):
        calls.append((thread_id, action, fields))
        if action == "close":
            return {
                "id": "brw_1",
                "steps": [{"n": 1, "url": "https://www.txvendordrug.com/x", "title": "Search"}],
                "recording": True,
                "handoffs": [],
                "startedAt": 1,
                "endedAt": 2,
            }
        if action == "handoff":
            return {"session": "brw_1", "url": "https://portal.example.com/login", "opened": True}
        return {"session": "brw_1", "step": len(calls), "url": fields.get("url", "https://x.gov/"), "title": "T"}

    async def fake_emit(name, payload):
        events.append((name, payload))

    monkeypatch.setattr(app_api, "browser", fake_browser)
    monkeypatch.setattr(browser, "emit", fake_emit)
    return SimpleNamespace(calls=calls, events=events)


def runtime(call="call-1"):
    return SimpleNamespace(tool_call_id=call, thread=SimpleNamespace(id="t-1"))


async def test_each_step_goes_to_the_web_apps_browser_and_out_as_an_event(web):
    page = json.loads(await browser.open_page.coroutine(url="https://www.txvendordrug.com/", runtime=runtime()))
    await browser.fill_field.coroutine(field="Name", value="semaglutide", submit=True, runtime=runtime("call-2"))
    assert page["session"] == "brw_1"
    assert web.calls[0] == ("t-1", "open", {"url": "https://www.txvendordrug.com/"})
    assert web.calls[1] == ("t-1", "fill", {"field": "Name", "value": "semaglutide", "submit": True})
    assert [e[1]["call"] for e in web.events] == ["call-1", "call-2"]
    assert all(name == browser.BROWSER and e["session"] == "brw_1" for name, e in web.events)


async def test_hand_off_waits_for_the_user_then_takes_the_page_back(web, monkeypatch):
    asked = []

    def fake_interrupt(value):
        asked.append(value)
        return {"skipped": True}

    monkeypatch.setattr(browser, "interrupt", fake_interrupt)
    await browser.hand_off.coroutine(message="Sign in, then continue", runtime=runtime())
    assert asked[0]["type"] == browser.HANDOFF and asked[0]["url"] == "https://portal.example.com/login"
    assert [c[1] for c in web.calls] == ["handoff", "take_back"]
    assert web.calls[1][2] == {"outcome": "skipped"}


async def test_finish_records_the_session_in_the_canvas(web):
    command = await browser.finish_browsing.coroutine(runtime=runtime())
    (summary,) = command.update["browser"]
    assert summary["id"] == "brw_1" and summary["recording"] and summary["steps"] == 1
    assert json.loads(command.update["messages"][0].content)["pages"] == ["https://www.txvendordrug.com/x"]


def test_browser_sessions_merge_by_id():
    merged = merge_browser([{"id": "a", "steps": 1}, {"id": "b"}], [{"id": "a", "steps": 4, "recording": True}])
    assert merged == [{"id": "a", "steps": 4, "recording": True}, {"id": "b"}]
    assert len(merge_browser([{"id": str(i)} for i in range(30)], None)) == 20
