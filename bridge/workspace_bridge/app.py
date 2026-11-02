"""The workspace bridge.

The agent records its sandbox's name in the conversation's ``workspace``
state; the web app checks that the conversation is the user's, then asks this
service for a listing, a preview or a file by that name. It runs next to the
web app on 127.0.0.1 and answers only requests carrying INTERNAL_API_TOKEN.
Read-only: nothing here writes to a sandbox.

    uv run --env-file .env uvicorn --app-dir bridge workspace_bridge.app:app --port 2025
"""

from __future__ import annotations

import hmac
import os
import posixpath
import re
from typing import Annotated, Any, Protocol

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response

from workspace_bridge import previews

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
    """The real thing: LangSmith's async sandbox client (LANGSMITH_API_KEY)."""

    def __init__(self) -> None:
        from langsmith.sandbox import AsyncSandboxClient  # noqa: PLC0415

        self.client = AsyncSandboxClient()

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
