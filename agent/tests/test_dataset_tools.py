"""Data-room tools against a fake app API and sandbox: what goes into the
sandbox, what goes back to the data room, and what the UI receives."""

import json
from types import SimpleNamespace

import pytest
from agent_core import app_api, events
from agent_core import sandbox as sandbox_module
from langgraph.types import Command
from tools import datasets as tools


class FakeBackend:
    def __init__(self):
        self.id = "box"
        self.uploads = {}

    async def aupload_files(self, files):
        self.uploads.update(dict(files))
        return [SimpleNamespace(path=p, error=None) for p, _ in files]

    async def adownload_files(self, paths):
        return [SimpleNamespace(path=p, content=self.uploads.get(p), error=None) for p in paths]


ROWS = [
    {
        "id": "d1",
        "name": "nbrx.csv",
        "family": "nbrx.csv",
        "version": 1,
        "kind": "table",
        "status": "clean",
        "phi": {"rows": 2, "small_cells": [{"column": "nbrx", "cells": 1}], "notes": []},
        "mappingStatus": "none",
    },
    {
        "id": "d2",
        "name": "nbrx.csv",
        "family": "nbrx.csv",
        "version": 2,
        "kind": "table",
        "status": "clean",
        "phi": {"rows": 3, "small_cells": [], "notes": []},
        "mappingStatus": "none",
    },
    {
        "id": "d3",
        "name": "followups.csv",
        "family": "followups.csv",
        "version": 1,
        "kind": "table",
        "status": "blocked",
        "phi": {"rows": 40, "notes": ["Patient-level identifiers (dob, name)"]},
    },
    {
        "id": "d4",
        "name": "memo.pdf",
        "family": "memo.pdf",
        "version": 1,
        "kind": "text",
        "status": "clean",
        "phi": {"notes": []},
    },
]


@pytest.fixture
def app(monkeypatch):
    patched = {}

    async def datasets():
        return ROWS

    async def dataset(dataset_id):
        return next(r for r in ROWS if r["id"] == dataset_id)

    async def dataset_bytes(dataset_id):
        return b"%PDF-memo" if dataset_id == "d4" else b"zip5,nbrx\n78501,40\n"

    async def update_dataset(dataset_id, **patch):
        patched[dataset_id] = patch
        return {"id": dataset_id}

    async def quiet(name, payload):
        return None

    for name, fn in [
        ("datasets", datasets),
        ("dataset", dataset),
        ("dataset_bytes", dataset_bytes),
        ("update_dataset", update_dataset),
    ]:
        monkeypatch.setattr(app_api, name, fn)
    monkeypatch.setattr(events, "emit", quiet)
    monkeypatch.setattr(tools, "pdf_text", lambda data: "Memo text")
    return patched


async def test_list_shows_latest_versions_and_blocked_files(app):
    listed = json.loads(await tools.list_datasets.coroutine())["datasets"]
    assert [(d["name"], d["version"], d["status"]) for d in listed] == [
        ("followups.csv", 1, "blocked"),
        ("memo.pdf", 1, "clean"),
        ("nbrx.csv", 2, "clean"),
    ]


async def test_load_copies_usable_files_and_pdf_text(app):
    backend = FakeBackend()
    runtime = SimpleNamespace(tool_call_id="c1", backend=backend)
    result = json.loads(await tools.load_datasets.coroutine(runtime=runtime))
    assert set(backend.uploads) == {
        "/workspace/attachments/nbrx.csv",
        "/workspace/attachments/memo.pdf",
        "/workspace/attachments/memo.txt",
    }
    assert backend.uploads["/workspace/attachments/memo.txt"] == b"Memo text"
    assert result["blocked"][0]["name"] == "followups.csv"
    assert "/workspace/attachments/memo.txt" in result["files"]


async def test_profile_runs_the_trusted_script_and_saves(app, monkeypatch):
    backend = FakeBackend()
    runtime = SimpleNamespace(tool_call_id="c2", backend=backend)

    async def fake_run(rt, command, *, call_id, label, timeout):
        assert command.startswith("python3 /workspace/scripts/resonance/profile.py /workspace/attachments/nbrx.csv")
        backend.uploads["/workspace/out/profile_nbrx.json"] = json.dumps({"file": "nbrx.csv", "tables": []}).encode()
        return sandbox_module.RunResult(0, "ok", "", 0.1)

    monkeypatch.setattr(sandbox_module, "run", fake_run)
    result = json.loads(await tools.profile_dataset.coroutine(dataset_id="d2", runtime=runtime))
    assert result["profile"]["file"] == "nbrx.csv"
    assert app["d2"] == {"profile": {"file": "nbrx.csv", "tables": []}}
    assert b"pandas" in backend.uploads["/workspace/scripts/resonance/profile.py"]


async def test_approved_mapping_is_saved(app):
    columns = [{"column": "zip5", "role": "geography", "type": "zip5", "meaning": "ZIP code"}]
    result = json.loads(
        await tools.confirm_schema_mapping.coroutine(
            dataset_id="d2",
            dataset_name="nbrx.csv",
            grain="ZIP5 × week",
            columns=columns,
            runtime=SimpleNamespace(tool_call_id="c3"),
        )
    )
    assert result["saved"] and result["roles"] == {"zip5": "geography"}
    assert app["d2"]["mappingStatus"] == "approved" and app["d2"]["mapping"]["grain"] == "ZIP5 × week"


async def test_themes_go_to_state():
    theme = {
        "title": "Copay friction",
        "summary": "s",
        "sentiment": "negative",
        "mentions": 41,
        "regions": ["RGV"],
        "quotes": [{"text": "q", "source": "call_notes.csv CN-1"}],
    }
    command = await tools.record_themes.coroutine(themes=[theme], runtime=SimpleNamespace(tool_call_id="c4"))
    assert isinstance(command, Command)
    assert command.update["themes"][0]["mentions"] == 41
    assert command.update["messages"][0].tool_call_id == "c4"
