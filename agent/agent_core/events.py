"""Live events for the Run Theater: progress, console output, workspace changes.

Each is a LangChain custom event; the AG-UI adapter forwards it to the browser
as a ``CUSTOM`` event with the same name and payload (verify-adapter checks the
mapping). Events are keyed by the tool call that produced them, so the browser
can place them on the right lane and graph node, also from inside a subagent.

Nothing here may fail a run: outside a run (tests, scripts) there is no parent
run to attach to, and the events are dropped.
"""

from __future__ import annotations

import time
from typing import Any

from langchain_core.callbacks import adispatch_custom_event

from agent_core.context import current_task_call

PROGRESS = "resonance.progress"
CONSOLE = "resonance.console"
WORKSPACE = "resonance.workspace"


async def emit(name: str, payload: dict[str, Any]) -> None:
    # Inside a subagent, name the delegation: its tool calls reach the browser
    # only when they finish, so the lane is the only place to show live work.
    task = current_task_call()
    if task:
        payload = {**payload, "task": task}
    try:
        await adispatch_custom_event(name, payload)
    except Exception:  # noqa: BLE001 - no run to attach to (tests, scripts)
        pass


def _now_ms() -> int:
    return int(time.time() * 1000)


class Progress:
    """Progress for one tool call, as ``resonance.progress`` events.

    Callable with ``(step, pct, detail)``, the ``publicdata.http.Report``
    signature, so it can be handed straight to the fetch functions.
    """

    #: Updates closer together than this are dropped, except a step's first and last.
    MIN_INTERVAL = 0.15

    def __init__(self, call_id: str | None, label: str) -> None:
        self.call_id = call_id
        self.label = label
        self._last_step: str | None = None
        self._last_at = 0.0

    async def __call__(self, step: str, pct: float | None = None, detail: str | None = None) -> None:
        now = time.monotonic()
        boundary = step != self._last_step or (pct is not None and pct >= 1)
        if not boundary and now - self._last_at < self.MIN_INTERVAL:
            return
        self._last_step, self._last_at = step, now
        await emit(
            PROGRESS,
            {
                "call": self.call_id,
                "label": self.label,
                "step": step,
                "pct": None if pct is None else round(min(max(pct, 0.0), 1.0), 3),
                "detail": detail,
                "at": _now_ms(),
            },
        )

    async def done(self, detail: str | None = None) -> None:
        await emit(
            PROGRESS,
            {"call": self.call_id, "label": self.label, "step": "done", "pct": 1, "detail": detail, "at": _now_ms()},
        )


async def console(call_id: str | None, command_id: str, kind: str, **fields: Any) -> None:
    """One console event: ``start`` (command), ``out`` (stream + text) or ``end`` (exit code)."""
    await emit(CONSOLE, {"call": call_id, "id": command_id, "kind": kind, "at": _now_ms(), **fields})


async def workspace(update: dict[str, Any]) -> None:
    """Files that appeared, changed or went away in the conversation's sandbox."""
    await emit(WORKSPACE, update)
