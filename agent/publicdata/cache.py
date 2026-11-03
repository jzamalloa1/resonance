"""A disk cache for public data, so each source is downloaded once.

Every source here is published once a year or less, so entries never expire:
delete the cache folder to fetch again. The folder is ``RESONANCE_CACHE_DIR``,
else the repo's ``data/cache/public`` (gitignored), else a temp folder (a
deployed agent has no repo around it).

All disk work runs in a worker thread: the agent server refuses blocking calls
on its event loop.
"""

from __future__ import annotations

import asyncio
import os
import re
import tempfile
from collections.abc import Awaitable, Callable
from pathlib import Path

import pandas as pd


def _repo() -> Path | None:
    # `mda dev` runs a copy of agent/ from agent/.mda/dev/, so walk up to the
    # folder holding both agent/ and data/ rather than counting parents.
    for parent in Path(__file__).resolve().parents:
        if (parent / "agent").is_dir() and (parent / "data").is_dir():
            return parent
    return None


def _root() -> Path:
    configured = os.environ.get("RESONANCE_CACHE_DIR")
    if configured:
        root = Path(configured)
    else:
        repo = _repo()
        root = repo / "data" / "cache" / "public" if repo else Path(tempfile.gettempdir()) / "resonance-cache"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _path(key: str, suffix: str) -> Path:
    name = re.sub(r"[^a-z0-9._-]+", "-", key.lower()).strip("-")
    return _root() / f"{name}{suffix}"


def _read_frame(key: str) -> pd.DataFrame | None:
    path = _path(key, ".parquet")
    return pd.read_parquet(path) if path.exists() else None


def _write_frame(key: str, frame: pd.DataFrame) -> None:
    path = _path(key, ".parquet")
    tmp = path.with_suffix(".tmp")
    frame.to_parquet(tmp, index=False)
    tmp.replace(path)


def _read_bytes(key: str) -> bytes | None:
    path = _path(key, ".bin")
    return path.read_bytes() if path.exists() else None


def _write_bytes(key: str, data: bytes) -> None:
    path = _path(key, ".bin")
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


async def frame(key: str, build: Callable[[], Awaitable[pd.DataFrame]]) -> tuple[pd.DataFrame, bool]:
    """The cached table for ``key``, building and storing it on a miss. Returns ``(frame, hit)``."""
    cached = await asyncio.to_thread(_read_frame, key)
    if cached is not None:
        return cached, True
    built = await build()
    await asyncio.to_thread(_write_frame, key, built)
    return built, False


async def blob(key: str, fetch: Callable[[], Awaitable[bytes]]) -> bytes:
    """The cached raw download for ``key``, fetching it on a miss."""
    cached = await asyncio.to_thread(_read_bytes, key)
    if cached is not None:
        return cached
    data = await fetch()
    await asyncio.to_thread(_write_bytes, key, data)
    return data
