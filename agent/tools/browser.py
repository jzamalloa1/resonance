"""The access inspector's browser: public formulary and preferred-drug-list pages,
read step by step, with a screenshot per step and a recording of the session.

The browser runs in the web app (web/src/lib/server/browser.ts: the installed
Chrome, headless), not in MDA's hosted browser, whose LangSmith sandbox can't
reach the web for this org (docs/STACK-NOTES.md). The tools are the same shape
either way: open, click, fill, read, hand the page to the user, finish. It
only goes to public websites. Each step is a ``resonance.browser`` event, so
the chat shows the page while the inspector works; ``finish_browsing`` closes
the session and records it in the ``browser`` canvas key.

Sign-ins are the user's: ``hand_off`` opens the page in a visible Chrome
window on the user's machine and waits (an interrupt) until they continue or
skip; their cookies then come back to the agent's page.
"""

from __future__ import annotations

import json
import time
from typing import Annotated, Any

from agent_core import app_api
from agent_core.context import current_task_call
from agent_core.events import emit
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.types import Command, interrupt
from managed_deepagents import ManagedToolRuntime

BROWSER = "resonance.browser"
#: The interrupt the browser renders as "your turn in the browser".
HANDOFF = "browser_handoff"


def _thread(runtime: ManagedToolRuntime) -> str:
    thread = getattr(getattr(runtime, "thread", None), "id", None)
    if not thread:
        raise RuntimeError("This run has no conversation, so it has no browser.")
    return str(thread)


async def _step(runtime: ManagedToolRuntime, action: str, **fields: Any) -> str:
    page = await app_api.browser(_thread(runtime), action, **fields)
    await emit(
        BROWSER,
        {
            "call": runtime.tool_call_id,
            "session": page.get("session"),
            "step": page.get("step"),
            "url": page.get("url"),
            "title": page.get("title"),
            "action": action,
            "at": int(time.time() * 1000),
        },
    )
    return json.dumps(page)


@tool
async def open_page(url: Annotated[str, "A public http(s) address"], runtime: ManagedToolRuntime) -> str:
    """Open a public web page in the browser. Returns what the page shows: its
    address and title, its main text (cut), its links, its form fields (with
    their options) and its buttons, and the step number of its screenshot."""
    return await _step(runtime, "open", url=url)


@tool
async def click(
    target: Annotated[str, "The visible text of the link or button, as read_page lists it"],
    runtime: ManagedToolRuntime,
) -> str:
    """Click a link or button by its visible text. Returns the page after."""
    return await _step(runtime, "click", target=target)


@tool
async def fill_field(
    field: Annotated[str, "The field's label or placeholder, as read_page lists it"],
    value: Annotated[str, "Text to type, an option to pick, or yes/no for a checkbox"],
    runtime: ManagedToolRuntime,
    submit: Annotated[bool, "Press Enter after, to submit the form"] = False,
) -> str:
    """Type into a form field, pick an option, or tick a box; with submit, send
    the form. Never for passwords or sign-ins: hand_off instead. Returns the
    page after."""
    return await _step(runtime, "fill", field=field, value=value, submit=submit)


@tool
async def read_page(
    runtime: ManagedToolRuntime,
    find: Annotated[str | None, "Show only the lines around this text (e.g. a drug name)"] = None,
) -> str:
    """Read the current page again, or with ``find`` only the lines around a
    word: for long result tables."""
    return await _step(runtime, "read", **({"find": find} if find else {}))


@tool
async def hand_off(
    message: Annotated[str, "What the user should do, e.g. 'Sign in to the payer portal, then continue'"],
    runtime: ManagedToolRuntime,
) -> str:
    """Hand the current page to the user: a Chrome window opens on their
    machine, and you wait until they continue (signed in, a captcha solved) or
    skip. Use it for sign-ins and anything that needs a person; never type
    credentials yourself. Returns the page after, with their session."""
    thread = _thread(runtime)
    # On resume the tool runs again from the top: the window is already open
    # then, and the web app says so instead of opening another.
    opened = await app_api.browser(thread, "handoff", message=message)
    answer = interrupt(
        {"type": HANDOFF, "message": message, "url": opened.get("url"), "session": opened.get("session")}
    )
    skipped = isinstance(answer, dict) and answer.get("skipped") is True
    return await _step(runtime, "take_back", outcome="skipped" if skipped else "continued")


@tool
async def finish_browsing(runtime: ManagedToolRuntime) -> Command:
    """Close the browser when you're done: the session's recording is saved and
    the user can replay it. Returns the session id, its steps and whether it
    was recorded, for your report."""
    info = await app_api.browser(_thread(runtime), "close")
    steps = info.get("steps") or []
    last = steps[-1] if steps else {}
    summary = {
        "id": info.get("id"),
        "task": current_task_call(),
        "steps": len(steps),
        "pages": sorted({s.get("url") for s in steps if s.get("url", "").startswith("http")})[:12],
        "last": {"url": last.get("url"), "title": last.get("title"), "step": last.get("n")},
        "recording": bool(info.get("recording")),
        "handoffs": len(info.get("handoffs") or []),
        "started_at": info.get("startedAt"),
        "ended_at": info.get("endedAt"),
    }
    message = ToolMessage(json.dumps(summary), tool_call_id=runtime.tool_call_id, name="finish_browsing")
    return Command(update={"browser": [summary], "messages": [message]})


BROWSER_TOOLS = [open_page, click, fill_field, read_page, hand_off, finish_browsing]
