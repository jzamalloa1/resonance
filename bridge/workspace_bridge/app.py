"""The workspace bridge: the web app's Python sidecar.

- **Sandboxes.** The agent records its sandbox's name in the conversation's
  ``workspace`` state; the web app checks that the conversation is the user's,
  then asks for a listing, a preview or a file by that name. Read-only.
- **The PHI shield.** Every upload to the data room is scanned here
  (``/scan``) before it is stored, with the same code the agent uses
  (agent/compliance), so there is one set of rules.
- **The public-data catalog** (``/catalog``), from agent/publicdata.
- **Map geometry** (``/geo/...``): ZIP-area and county shapes, drive-time
  areas and drive times (geo.py).

It runs next to the web app on 127.0.0.1 and answers only requests carrying
INTERNAL_API_TOKEN.

    uv run --env-file .env uvicorn --app-dir bridge workspace_bridge.app:app --port 2025
"""

from __future__ import annotations

import asyncio
import base64
import hmac
import os
import posixpath
import re
import sys
from pathlib import Path
from typing import Annotated, Any, Protocol

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from workspace_bridge import previews

# The shield and the catalog live with the agent (it must stay self-contained
# for `mda build`); the uv workspace shares one environment, so import by path.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "agent"))

from compliance import label as label_guard  # noqa: E402
from compliance import phi  # noqa: E402
from compliance.constraints import parse_rule  # noqa: E402
from publicdata.catalog import SOURCES  # noqa: E402
from publicdata.states import state as resolve_state  # noqa: E402

from workspace_bridge import geo  # noqa: E402

MAX_UPLOAD = 25 * 1024 * 1024

ROOT = "/workspace"
MAX_BYTES = 25 * 1024 * 1024
MAX_FILES = 400
NAME = re.compile(r"^[a-z0-9][a-z0-9-]{2,96}$")

_LIST = (
    f"find {ROOT} -xdev -type f -not -path '*/.*' -not -path '*/__pycache__/*' "
    f"-printf '%T@\\t%s\\t%p\\n' 2>/dev/null | sort -rn | head -n {MAX_FILES}"
)


class Sandbox(Protocol):
    status: str

    async def start(self) -> None: ...
    async def run(self, command: str, *, timeout: int) -> Any: ...
    async def read(self, path: str) -> bytes: ...
    async def stat(self, path: str) -> Any: ...


class Sandboxes(Protocol):
    async def get(self, name: str) -> Sandbox: ...


class LangSmithSandboxes:
    """The real thing: LangSmith's async client's sandboxes (LANGSMITH_API_KEY).

    `langsmith.sandbox.AsyncSandboxClient` is deprecated since langsmith 0.18.
    """

    def __init__(self) -> None:
        from langsmith import AsyncClient  # noqa: PLC0415

        self.client = AsyncClient().sandboxes

    async def get(self, name: str) -> Sandbox:
        return await self.client.get_sandbox(name)


app = FastAPI(title="Resonance workspace bridge", docs_url=None, redoc_url=None, openapi_url=None)
_sandboxes: Sandboxes | None = None


def sandboxes() -> Sandboxes:
    global _sandboxes
    if _sandboxes is None:
        _sandboxes = LangSmithSandboxes()
    return _sandboxes


def authorized(authorization: Annotated[str | None, Header()] = None) -> None:
    token = os.environ.get("INTERNAL_API_TOKEN", "")
    given = (authorization or "").removeprefix("Bearer ").strip()
    if not token or not hmac.compare_digest(given.encode(), token.encode()):
        raise HTTPException(status_code=401, detail="unauthorized")


def safe_path(path: str) -> str:
    """A normalized absolute path inside /workspace, or 400."""
    normalized = posixpath.normpath("/" + path.lstrip("/"))
    if normalized != ROOT and not normalized.startswith(ROOT + "/"):
        raise HTTPException(status_code=400, detail="path must be inside /workspace")
    return normalized


async def open_sandbox(name: str, wake: bool) -> Sandbox | None:
    if not NAME.match(name):
        raise HTTPException(status_code=400, detail="bad sandbox name")
    try:
        sandbox = await sandboxes().get(name)
    except Exception as error:  # noqa: BLE001 - the client raises its own not-found type
        if "not found" in str(error).lower():
            raise HTTPException(status_code=404, detail="sandbox not found") from error
        raise HTTPException(status_code=502, detail="sandbox service unavailable") from error
    if getattr(sandbox, "status", "ready") != "ready":
        if not wake:
            return None
        await sandbox.start()
    return sandbox


Auth = Depends(authorized)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/sandboxes/{name}/files", dependencies=[Auth])
async def files(name: str, wake: bool = False) -> dict[str, Any]:
    sandbox = await open_sandbox(name, wake)
    if sandbox is None:
        return {"status": "stopped", "files": []}
    result = await sandbox.run(_LIST, timeout=30)
    listing = []
    for line in (result.stdout or "").splitlines():
        parts = line.split("\t", 2)
        if len(parts) == 3 and parts[2].startswith(ROOT + "/"):
            listing.append({"path": parts[2], "mtime": float(parts[0]), "size": int(parts[1])})
    return {"status": "ready", "files": listing}


def _size(stat: Any) -> int:
    return int(getattr(stat, "size_bytes", 0) or 0)


async def _read(name: str, path: str) -> tuple[bytes, int]:
    path = safe_path(path)
    sandbox = await open_sandbox(name, wake=True)
    assert sandbox is not None
    try:
        size = _size(await sandbox.stat(path))
    except Exception as error:  # noqa: BLE001
        raise HTTPException(status_code=404, detail="file not found") from error
    if size > MAX_BYTES:
        raise HTTPException(status_code=413, detail=f"file is larger than {MAX_BYTES >> 20} MB")
    return await sandbox.read(path), size


@app.get("/sandboxes/{name}/file", dependencies=[Auth])
async def file(name: str, path: Annotated[str, Query(min_length=2)]) -> Response:
    data, _ = await _read(name, path)
    return Response(content=data, media_type=previews.content_type(path), headers={"cache-control": "no-store"})


@app.get("/sandboxes/{name}/preview", dependencies=[Auth])
async def preview(name: str, path: Annotated[str, Query(min_length=2)]) -> dict[str, Any]:
    clean = safe_path(path)
    if previews.kind(clean) in ("image", "pdf", "video", "binary"):
        sandbox = await open_sandbox(name, wake=True)
        assert sandbox is not None
        try:
            size = _size(await sandbox.stat(clean))
        except Exception as error:  # noqa: BLE001
            raise HTTPException(status_code=404, detail="file not found") from error
        return previews.preview(clean, b"", size)
    data, size = await _read(name, clean)
    try:
        return previews.preview(clean, data, size)
    except Exception as error:  # noqa: BLE001 - a malformed file still gets a reply
        return {"path": clean, "size": size, "kind": "error", "error": f"Can't preview this file: {error}"}


def _classifier() -> phi.Classifier | None:
    if not os.environ.get("ANTHROPIC_API_KEY"):
        return None
    from compliance.classifier import classify  # noqa: PLC0415

    return classify


@app.post("/scan", dependencies=[Auth])
async def scan(request: Request, name: Annotated[str, Query(min_length=1, max_length=200)]) -> dict[str, Any]:
    """Scan one upload (the raw bytes as the body). Returns the report and, when
    something was redacted, the bytes to store instead."""
    data = await request.body()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(status_code=413, detail=f"file is larger than {MAX_UPLOAD >> 20} MB")
    result = await asyncio.to_thread(phi.scan, name, data, _classifier())
    return {
        "report": result.report(),
        "sanitized": base64.b64encode(result.sanitized).decode() if result.sanitized is not None else None,
    }


class LabelCheck(BaseModel):
    #: Named text fields (a draft's headline, body, …).
    fields: dict[str, str | list[str] | None] = Field(max_length=20)
    #: The user's constraint rules; only label rules are used.
    rules: list[dict[str, Any]] = Field(default_factory=list, max_length=100)
    mode: str = "material"


@app.post("/label-check", dependencies=[Auth])
async def label_check(body: LabelCheck) -> dict[str, Any]:
    """LabelGuard's check (compliance/label.py) for the MLR card: the same lexicon
    the agent runs, over the draft as the user is editing it."""
    if sum(len(v) if isinstance(v, str) else len(" ".join(v or [])) for v in body.fields.values()) > 40_000:
        raise HTTPException(status_code=413, detail="too much text to check")
    rules = [r.model_dump() for r in (parse_rule(raw) for raw in body.rules) if r is not None]
    labels = label_guard.labels_from(rules)
    mode = "prose" if body.mode == "prose" else "material"
    findings = label_guard.check_fields(body.fields, labels, mode=mode)
    return {
        "label": "; ".join(lb.summary() for lb in labels) or None,
        "findings": [f.as_dict() for f in findings],
    }


@app.get("/catalog", dependencies=[Auth])
async def catalog() -> list[dict[str, str]]:
    return [source.as_dict() for source in SOURCES.values()]


# ---------------------------------------------------------------- geometry

GEOJSON = "application/geo+json"


def _geojson(data: bytes) -> Response:
    return Response(content=data, media_type=GEOJSON)


async def _upstream[T](work: Any) -> T:
    """Runs a geometry call, turning a public server's failure into a 502."""
    try:
        return await work
    except httpx.HTTPError as error:
        raise HTTPException(status_code=502, detail=f"upstream map service failed: {error}") from error


@app.get("/geo/zcta/{state}", dependencies=[Auth])
async def zcta_shapes(state: str) -> Response:
    try:
        st = resolve_state(state)
    except ValueError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    return _geojson(await _upstream(geo.zcta_shapes(st.abbr)))


@app.get("/geo/counties", dependencies=[Auth])
async def counties() -> Response:
    return _geojson(await _upstream(geo.county_shapes()))


@app.get("/geo/isochrone", dependencies=[Auth])
async def isochrone(
    lat: Annotated[float, Query(ge=17, le=72)], lon: Annotated[float, Query(ge=-180, le=-60)]
) -> Response:
    return _geojson(await _upstream(geo.isochrones(lat, lon)))


class Point(BaseModel):
    lat: float = Field(ge=17, le=72)
    lon: float = Field(ge=-180, le=-60)


class Target(Point):
    id: str = Field(max_length=40)


class DriveTimes(BaseModel):
    origin: Point
    targets: list[Target] = Field(max_length=geo.MAX_TARGETS)


@app.post("/geo/drive-times", dependencies=[Auth])
async def drive_times(body: DriveTimes) -> dict[str, Any]:
    minutes = await _upstream(geo.drive_times(body.origin.model_dump(), [t.model_dump() for t in body.targets]))
    return {"minutes": minutes, "source": SOURCES["valhalla"].cite()}
