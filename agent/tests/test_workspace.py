"""Fetch tools, the workspace index and Run Theater events, offline: a fake
sandbox backend and captured events stand in for the managed runtime."""

import json
from types import SimpleNamespace

import pandas as pd
import pytest
from agent_core import events, sandbox
from langchain_core.messages import ToolMessage
from langgraph.types import Command
from middleware.workspace import WorkspaceMiddleware, diff, merge_workspace
from tools import publicdata as tools


class FakeBackend:
    def __init__(self, listing=""):
        self.id = "mda-dev-test--abc"
        self.listing = listing
        self.uploads: list[tuple[str, bytes]] = []
        self.commands: list[str] = []

    async def aupload_files(self, files):
        self.uploads.extend(files)
        return [SimpleNamespace(path=p, error=None) for p, _ in files]

    async def aexecute(self, command, timeout=None):
        self.commands.append(command)
        return SimpleNamespace(output=self.listing, exit_code=0)


@pytest.fixture
def emitted(monkeypatch):
    seen: list[tuple[str, dict]] = []

    async def capture(name, payload):
        seen.append((name, payload))

    monkeypatch.setattr(events, "emit", capture)
    return seen


async def test_fetch_tool_writes_files_and_reports_progress(monkeypatch, emitted):
    async def fake_places(state, report):
        await report("CDC PLACES", 0.5, "halfway")
        return pd.DataFrame(
            {"zcta": ["75001", "75002"], "diabetes_pct": [7.3, 9.6], "diabetic_adults": [1059, 4893]}
        ).assign(obesity_pct=30.0, checkup_pct=75.0, uninsured_18_64_pct=10.0)

    monkeypatch.setattr(tools.places, "for_state", fake_places)
    backend = FakeBackend()
    runtime = SimpleNamespace(tool_call_id="call-1", backend=backend)

    result = json.loads(await tools.fetch_health_burden.coroutine(state="tx", runtime=runtime))

    assert result["files"] == ["/workspace/data/public/places_zcta_tx.csv"]
    assert result["rows"] == 2 and result["total_diabetic_adults"] == 5952
    assert result["sources"][0]["publisher"] == "CDC"
    path, data = backend.uploads[0]
    assert path == result["files"][0] and data.decode().startswith("zcta,")
    progress = [p for name, p in emitted if name == events.PROGRESS]
    assert progress[0]["call"] == "call-1" and progress[0]["detail"] == "halfway"
    assert progress[-1]["step"] == "done" and progress[-1]["pct"] == 1


def test_listing_parses_find_output():
    output = "1730500000.5\t120\t/workspace/out/a.csv\n1730400000.25\t9\t/workspace/b.json\nnoise\n"
    assert sandbox.parse_listing(output) == {
        "/workspace/out/a.csv": {"mtime": 1730500000.5, "size": 120},
        "/workspace/b.json": {"mtime": 1730400000.25, "size": 9},
    }


def test_diff_attributes_exact_window_and_removal():
    before = {
        "/workspace/old.csv": {"mtime": 1.0, "size": 1},
        "/workspace/kept.csv": {"mtime": 5.0, "size": 2, "by": {"agent": "a"}},
    }
    now = {
        "/workspace/kept.csv": {"mtime": 5.0, "size": 2},
        "/workspace/mine.csv": {"mtime": 100.0, "size": 3},
        "/workspace/theirs.csv": {"mtime": 50.0, "size": 4},
    }
    changes = diff(before, now, by={"agent": "b", "tool": "execute", "call": "c"}, exact=set(), window=(90, 110))
    assert "/workspace/kept.csv" not in changes
    assert changes["/workspace/mine.csv"]["by"]["agent"] == "b"
    assert "by" not in changes["/workspace/theirs.csv"]  # outside this call's window
    assert changes["/workspace/old.csv"]["removed"] is True


def test_merge_prefers_exact_claims_and_newer_files():
    exact = {"mtime": 10.0, "size": 1, "by": {"agent": "hcp-scout", "exact": True}}
    window = {"mtime": 10.0, "size": 1, "by": {"agent": "epidemiologist"}}
    a = merge_workspace(None, {"sandbox": "s", "files": {"/workspace/x": exact}})
    b = merge_workspace(a, {"files": {"/workspace/x": window}})
    assert b["files"]["/workspace/x"]["by"]["agent"] == "hcp-scout"
    assert b["sandbox"] == "s"
    newer = merge_workspace(b, {"files": {"/workspace/x": {"mtime": 11.0, "size": 2}}})
    assert newer["files"]["/workspace/x"]["size"] == 2
    gone = merge_workspace(newer, {"files": {"/workspace/x": {"removed": True, "mtime": 12.0}}})
    assert gone["files"] == {}


async def test_middleware_indexes_after_execute_and_brackets_the_console(emitted):
    backend = FakeBackend(listing="9999999999.0\t42\t/workspace/out/result.csv\n")
    middleware = WorkspaceMiddleware("epidemiologist")
    request = SimpleNamespace(
        tool_call={"name": "execute", "id": "call-9", "args": {"command": "python3 x.py"}},
        runtime=SimpleNamespace(backend=backend),
        state={"workspace": {"sandbox": None, "files": {}}},
    )

    async def handler(_request):
        return ToolMessage(
            content="done\n[Command succeeded with exit code 0]", tool_call_id="call-9", artifact={"exit_code": 0}
        )

    result = await middleware.awrap_tool_call(request, handler)

    assert isinstance(result, Command)
    update = result.update["workspace"]
    assert update["sandbox"] == "mda-dev-test--abc"
    assert update["files"]["/workspace/out/result.csv"]["size"] == 42
    assert isinstance(result.update["messages"][0], ToolMessage)
    kinds = [p["kind"] for name, p in emitted if name == events.CONSOLE]
    assert kinds == ["start", "end"]
    end = next(p for name, p in emitted if name == events.CONSOLE and p["kind"] == "end")
    assert end["exit_code"] == 0 and end["call"] == "call-9"
    assert any(name == events.WORKSPACE for name, _ in emitted)


async def test_middleware_ignores_tools_that_cannot_touch_files(emitted):
    middleware = WorkspaceMiddleware("resonance")
    request = SimpleNamespace(tool_call={"name": "write_todos", "id": "t"}, runtime=None, state={})
    message = ToolMessage(content="ok", tool_call_id="t")

    async def handler(_request):
        return message

    assert await middleware.awrap_tool_call(request, handler) is message
    assert emitted == []


def test_subagents_see_the_carried_run_context():
    from agent_core.context import carry_run_context, run_context

    assert run_context() == {}
    with carry_run_context({"user_id": "u1", "provider": "anthropic"}):
        assert run_context()["user_id"] == "u1"
    assert run_context() == {}


async def test_a_failing_tool_becomes_its_result():
    from langgraph.errors import GraphInterrupt
    from middleware.tool_errors import ToolErrorMiddleware

    middleware = ToolErrorMiddleware()
    request = SimpleNamespace(tool_call={"name": "list_datasets", "id": "t1"})

    async def boom(_request):
        raise RuntimeError("data room unreachable")

    message = await middleware.awrap_tool_call(request, boom)
    assert message.status == "error" and "data room unreachable" in message.content

    async def approval(_request):
        raise GraphInterrupt(())

    with pytest.raises(GraphInterrupt):
        await middleware.awrap_tool_call(request, approval)


async def test_events_inside_a_subagent_name_the_delegation(monkeypatch):
    from agent_core.context import TASK_CALL, carry_run_context

    seen = []

    async def capture(name, payload):
        seen.append(payload)

    monkeypatch.setattr(events, "adispatch_custom_event", capture)
    await events.emit(events.PROGRESS, {"call": "c1"})
    with carry_run_context({"user_id": "u", TASK_CALL: "task-9"}):
        await events.emit(events.PROGRESS, {"call": "c2"})
    assert seen == [{"call": "c1"}, {"call": "c2", "task": "task-9"}]


# ---------------------------------------------------------------- a lost exit


class MarkerBackend:
    """Answers `cat <marker>` with the exit code once the command has "finished"."""

    def __init__(self, code: str = ""):
        self.code = code

    async def aexecute(self, command, timeout=None):
        return SimpleNamespace(output=self.code, exit_code=0)


@pytest.fixture
def quick_watch(monkeypatch):
    monkeypatch.setattr(sandbox, "MARKER_POLL", 0.02)
    monkeypatch.setattr(sandbox, "MARKER_GRACE", 0.02)


async def test_the_stream_reports_the_exit(quick_watch):
    import asyncio

    async def finish():
        return SimpleNamespace(exit_code=3)

    stream = asyncio.create_task(finish())
    assert await sandbox._await_exit(stream, MarkerBackend(), "/tmp/m", 10) == 3


async def test_a_lost_exit_comes_from_the_marker(quick_watch):
    import asyncio

    stream = asyncio.create_task(asyncio.sleep(3600))
    assert await sandbox._await_exit(stream, MarkerBackend("0\n"), "/tmp/m", 10) == 0
    await asyncio.sleep(0)
    assert stream.cancelled()


async def test_a_broken_stream_falls_back_to_the_marker(quick_watch):
    import asyncio

    async def broken():
        raise RuntimeError("Command not found")

    assert await sandbox._await_exit(asyncio.create_task(broken()), MarkerBackend("2"), "/tmp/m", 10) == 2
    with pytest.raises(RuntimeError, match="Command not found"):
        await sandbox._await_exit(asyncio.create_task(broken()), MarkerBackend(""), "/tmp/m", 10)


async def test_a_command_that_never_ends_times_out(quick_watch):
    import asyncio

    stream = asyncio.create_task(asyncio.sleep(3600))
    with pytest.raises(TimeoutError):
        await sandbox._await_exit(stream, MarkerBackend(""), "/tmp/m", -14.9)
