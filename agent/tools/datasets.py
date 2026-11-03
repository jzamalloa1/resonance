"""Data-room tools: the user's uploaded brand data, in the conversation's sandbox.

Uploads were scanned by the PHI shield before they were stored (blocked files
never reach an agent; redacted ones arrive redacted). These tools list them,
copy them into ``/workspace/attachments/``, profile them with a trusted script
(streamed to the Console), and save the column mapping the user approved.
``confirm_schema_mapping`` pauses for the user's approval and edits first.
"""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path, PurePosixPath
from typing import Annotated, Any, Literal

from agent_core import app_api, sandbox
from agent_core.events import Progress
from compliance.phi import pdf_text
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.types import Command
from managed_deepagents import ManagedToolRuntime
from pydantic import BaseModel, Field

PROFILE_SCRIPT = Path(__file__).resolve().parents[1] / "trusted" / "profile.py"
SANDBOX_PROFILE_SCRIPT = f"{sandbox.SCRIPTS}/resonance/profile.py"

#: Tools here write files: the workspace middleware re-lists after them.
DATASET_WRITING_TOOLS = {"load_datasets", "profile_dataset"}


def _result(**fields: Any) -> str:
    return json.dumps(fields, default=str)


def _brief(d: dict[str, Any]) -> dict[str, Any]:
    phi = d.get("phi") or {}
    return {
        "id": d["id"],
        "name": d["name"],
        "version": d["version"],
        "kind": d["kind"],
        "status": d["status"],
        "rows": phi.get("rows"),
        "redactions": phi.get("redactions") or {},
        "small_cells": [f"{c['column']}: {c['cells']}" for c in phi.get("small_cells") or []],
        "blocked_because": phi.get("notes")[:1] if d["status"] == "blocked" else None,
        "profiled": bool(d.get("profile")),
        "mapping": d.get("mappingStatus"),
    }


def _latest(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    newest: dict[str, dict[str, Any]] = {}
    for d in items:
        if d["family"] not in newest or d["version"] > newest[d["family"]]["version"]:
            newest[d["family"]] = d
    return sorted(newest.values(), key=lambda d: d["name"])


def attachment_path(name: str) -> str:
    return f"{sandbox.ATTACHMENTS}/{name}"


@tool
async def list_datasets() -> str:
    """The user's data room: every uploaded file (latest version of each) with its PHI
    shield status (clean, redacted or blocked), rows, small cells, and whether it has
    been profiled and mapped. Blocked files can't be used: they held patient identifiers."""
    items = _latest(await app_api.datasets())
    return _result(datasets=[_brief(d) for d in items])


@tool
async def load_datasets(
    runtime: ManagedToolRuntime,
    dataset_ids: Annotated[list[str] | None, "Dataset ids to load; omit for every usable file"] = None,
) -> str:
    """Copy data-room files into the sandbox under /workspace/attachments/. A PDF also
    gets its text as <name>.txt next to it, for reading. Returns each file's path."""
    report = Progress(runtime.tool_call_id, "Data room → sandbox")
    items = _latest(await app_api.datasets())
    if dataset_ids:
        wanted = set(dataset_ids)
        items = [d for d in await app_api.datasets() if d["id"] in wanted]
    usable = [d for d in items if d["status"] != "blocked"]
    blocked = [
        {"name": d["name"], "reason": ((d.get("phi") or {}).get("notes") or [""])[0]}
        for d in items
        if d["status"] == "blocked"
    ]

    loaded: list[dict[str, Any]] = []
    files: list[str] = []
    for i, d in enumerate(usable):
        await report("Copying files", i / max(len(usable), 1), d["name"])
        data = await app_api.dataset_bytes(d["id"])
        path = attachment_path(d["name"])
        payload = [(path, data)]
        text_path = None
        if PurePosixPath(d["name"]).suffix.lower() == ".pdf":
            text_path = attachment_path(f"{PurePosixPath(d['name']).stem}.txt")
            payload.append((text_path, (await asyncio.to_thread(pdf_text, data)).encode()))
        await sandbox.upload(runtime, payload)
        files += [p for p, _ in payload]
        loaded.append({**_brief(d), "path": path, **({"text_path": text_path} if text_path else {})})
    await report.done(f"{len(loaded)} files")
    return _result(loaded=loaded, blocked=blocked, files=files)


@tool
async def profile_dataset(dataset_id: str, runtime: ManagedToolRuntime) -> str:
    """Profile one loaded data-room file in the sandbox (a trusted script; its output
    streams to the Console): per table its rows and, per column, type, completeness,
    distinct values, range and a suggested role (geography, time, entity, metric,
    attribute). Saves the profile to the data room. Load the file first."""
    started = time.monotonic()
    d = await app_api.dataset(dataset_id)
    path = attachment_path(d["name"])
    out = f"{sandbox.OUT}/profile_{PurePosixPath(d['name']).stem}.json"
    script = await asyncio.to_thread(PROFILE_SCRIPT.read_bytes)
    await sandbox.upload(runtime, [(SANDBOX_PROFILE_SCRIPT, script)])
    run = await sandbox.run(
        runtime,
        sandbox.python(SANDBOX_PROFILE_SCRIPT, path, out),
        call_id=runtime.tool_call_id,
        label=f"profile {d['name']}",
        timeout=300,
    )
    if not run.ok:
        failure = f"Profiling failed (exit {run.exit_code}). Is the file loaded at {path}?"
        return _result(error=failure, output=run.stderr[-1500:])
    downloaded = await sandbox.backend_of(runtime).adownload_files([out])
    profile = json.loads(downloaded[0].content)
    await app_api.update_dataset(dataset_id, profile=profile)
    return _result(dataset_id=dataset_id, files=[out], profile=profile, seconds=round(time.monotonic() - started, 1))


class ColumnMapping(BaseModel):
    column: str = Field(description="The column name exactly as in the file")
    role: Literal["geography", "time", "entity", "metric", "attribute", "ignore"]
    type: str = Field(
        description="zip5, zip3, county, dma, territory, week, month, quarter, npi, count, currency, rate, "
        "category, text, id"
    )
    meaning: str = Field(description="What the column measures, in a few words")


@tool
async def confirm_schema_mapping(
    dataset_id: str,
    dataset_name: str,
    grain: Annotated[str, "One row per … (e.g. 'ZIP5 × week')"],
    columns: list[ColumnMapping],
    runtime: ManagedToolRuntime,
    notes: Annotated[str, "Anything the user should check"] = "",
) -> str:
    """Propose how a tabular data-room file maps onto the analysis model (geography,
    time, entity, metric, attribute per column). The user reviews it, can edit any
    column's role, and approves or rejects before this runs: what you receive back is
    their decision. Call it once per file; several files in one turn are reviewed
    together. The approved mapping is saved to the data room."""
    mapping = {
        "dataset_name": dataset_name,
        "grain": grain,
        "columns": [c.model_dump() if isinstance(c, BaseModel) else dict(c) for c in columns],
        "notes": notes,
        "approved_at": int(time.time() * 1000),
    }
    await app_api.update_dataset(dataset_id, mapping=mapping, mappingStatus="approved")
    roles = {c["column"]: c["role"] for c in mapping["columns"]}
    return _result(dataset_id=dataset_id, saved=True, grain=grain, roles=roles)


class Quote(BaseModel):
    text: str = Field(description="Verbatim, as redacted in the source; never add identifiers")
    source: str = Field(description="File and row or note id, e.g. call_notes.csv CN-00412")
    territory: str | None = Field(default=None, description="Rep territory or region, if known")


class Theme(BaseModel):
    title: str = Field(description="A short headline, e.g. 'Copay friction in the Rio Grande Valley'")
    summary: str = Field(description="Two sentences: what is said, by whom, where")
    sentiment: Literal["positive", "negative", "mixed"]
    mentions: int = Field(description="How many notes or passages raise it")
    regions: list[str] = Field(description="Territories, markets or regions where it concentrates")
    quotes: list[Quote] = Field(description="Two or three representative quotes")


@tool
async def record_themes(themes: list[Theme], runtime: ManagedToolRuntime) -> Command:
    """Publish the themes found in field insights and call notes: they appear as cards
    for the user (and later as a map layer). Call once, with every theme."""
    data = [t.model_dump() if isinstance(t, BaseModel) else dict(t) for t in themes]
    message = ToolMessage(
        content=_result(recorded=len(data), titles=[t["title"] for t in data]),
        tool_call_id=runtime.tool_call_id or "",
        name="record_themes",
    )
    return Command(update={"themes": data, "messages": [message]})


DATA_ROOM_TOOLS = [list_datasets, load_datasets, profile_dataset, confirm_schema_mapping]

#: Approvals: the user sees the proposed mapping, edits it if needed, then approves.
INTERRUPT_ON = {
    "confirm_schema_mapping": {
        "allowed_decisions": ["approve", "edit", "reject"],
        "description": "Review how this file's columns map to the analysis model.",
    }
}
