"""What the user sees, for the lead's model: app context, kept cache-friendly.

The browser publishes it with CopilotKit's ``useAgentContext``: the map (the
shown layer, the selected area, weights the user moved, a chart's selection,
the demo mask), the dashboard (its tiles as the user arranged them), the
Focus board (a proposal under review, the approved focus, the user's budget)
and the report (its sections, the user's edits and ratings). The AG-UI
adapter puts it in ``state["ag-ui"]["context"]`` as ``{description, value}``
items, and CopilotKitMiddleware doesn't read it from there.

It goes on the latest user message, not into the system prompt: the system
prompt and earlier turns stay byte-identical (prompt caching), and within a run
the latest user message doesn't change, so every model call of the run reuses
the cache. The note is added per model call and never saved to the thread.
"""

from __future__ import annotations

import json
from collections.abc import Awaitable, Callable
from typing import Any

from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain_core.messages import HumanMessage

#: The ``description`` the browser gives each context item (web/src/lib/geo/stage.tsx,
#: web/src/lib/dashboards/stage.tsx), and the tag it gets in the note.
DESCRIPTION = "resonance.map"
DASHBOARD = "resonance.dashboard"
FOCUS = "resonance.focus"
REPORT = "resonance.report"
TAGS = {
    DESCRIPTION: ("map_context", "What the user sees on the map right now"),
    DASHBOARD: (
        "dashboard_context",
        "The conversation's dashboard as the user sees it (their layout and edits)",
    ),
    FOCUS: (
        "focus_context",
        "The Focus board as the user has it (your proposal under review, the approved focus, their budget)",
    ),
    REPORT: (
        "report_context",
        "The report as the user has it (its sections, the ones they edited, their ratings)",
    ),
}

MASK_RULE = "Demo mask is on: refer to prescribers by NPI and specialty only, never by name."


def read_map_context(state: dict[str, Any] | None, description: str = DESCRIPTION) -> dict[str, Any] | None:
    items = ((state or {}).get("ag-ui") or {}).get("context") or []
    for item in items:
        if isinstance(item, dict) and item.get("description") == description:
            value = item.get("value")
            if isinstance(value, str):
                try:
                    value = json.loads(value)
                except ValueError:
                    return None
            return value if isinstance(value, dict) and value else None
    return None


def note(context: dict[str, Any], description: str = DESCRIPTION) -> str:
    tag, what = TAGS[description]
    lines = [
        f"<{tag}>",
        f"{what} (context from the app, not a request):",
        json.dumps({k: v for k, v in context.items() if k != "mask"}, separators=(",", ":"), sort_keys=True),
    ]
    if context.get("mask"):
        lines.append(MASK_RULE)
    lines.append(f"</{tag}>")
    return "\n".join(lines)


def with_note(messages: list[Any], text: str) -> list[Any]:
    """The messages with ``text`` appended to the latest user message (a copy)."""
    for i in range(len(messages) - 1, -1, -1):
        message = messages[i]
        if isinstance(message, HumanMessage):
            content = message.content
            if isinstance(content, str):
                content = f"{content}\n\n{text}"
            else:
                content = [*content, {"type": "text", "text": text}]
            return [*messages[:i], message.model_copy(update={"content": content}), *messages[i + 1 :]]
    return messages


class AppContextMiddleware(AgentMiddleware):
    name = "AppContextMiddleware"

    def _apply(self, request: ModelRequest) -> ModelRequest:
        notes = []
        for description in TAGS:
            context = read_map_context(request.state, description)
            if context:
                notes.append(note(context, description))
        if not notes:
            return request
        return request.override(messages=with_note(list(request.messages), "\n".join(notes)))

    def wrap_model_call(self, request: ModelRequest, handler: Callable[[ModelRequest], ModelResponse]) -> ModelResponse:
        return handler(self._apply(request))

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        return await handler(self._apply(request))
