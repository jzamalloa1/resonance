"""HTTP for public data: retries on throttling and server errors, and progress.

Every function here is async: under ``mda dev`` the agent server fails any
blocking call made on its event loop, so network I/O stays on httpx's async
client and parsing goes through ``asyncio.to_thread`` in the callers.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

USER_AGENT = "Resonance/0.2 (public health research)"
TIMEOUT = httpx.Timeout(90.0, connect=15.0)
RETRY_STATUS = {429, 500, 502, 503, 504}

#: ``(step, fraction done 0..1 or None, detail)``. The fetch tools forward each
#: call to the browser as a progress event; the demo generator prints it.
Report = Callable[[str, float | None, str | None], Awaitable[None]]


async def no_report(step: str, pct: float | None = None, detail: str | None = None) -> None:
    return None


def client() -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}, follow_redirects=True)


async def get(http: httpx.AsyncClient, url: str, *, params: Any = None, attempts: int = 4) -> httpx.Response:
    """GET with exponential backoff on 429/5xx and transport errors."""
    delay = 1.0
    for attempt in range(attempts):
        last = attempt == attempts - 1
        try:
            response = await http.get(url, params=params)
        except httpx.TransportError:
            if last:
                raise
        else:
            if response.status_code not in RETRY_STATUS or last:
                response.raise_for_status()
                return response
        await asyncio.sleep(delay)
        delay *= 2
    raise AssertionError("unreachable")


async def download(http: httpx.AsyncClient, url: str, report: Report, step: str) -> bytes:
    """A whole file, reporting megabytes received as it streams."""
    async with http.stream("GET", url) as response:
        response.raise_for_status()
        total = int(response.headers.get("content-length") or 0)
        chunks: list[bytes] = []
        received = 0
        last_mb = -1
        async for chunk in response.aiter_bytes(1 << 16):
            chunks.append(chunk)
            received += len(chunk)
            mb = received >> 20
            if mb != last_mb and mb % 4 == 0:
                last_mb = mb
                detail = f"{mb} of {total >> 20} MB" if total else f"{mb} MB"
                await report(step, received / total if total else None, detail)
        return b"".join(chunks)
