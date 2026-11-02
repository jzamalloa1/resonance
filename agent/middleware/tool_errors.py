"""A failing tool becomes an error result the agent can read, not a dead run.

Without this, an exception in a tool (a data source that's down, a data-room
call refused) ends the whole run with an AG-UI RUN_ERROR. With it, the agent
sees "fetch_access failed: …" as the tool's result and can retry, work around
it or tell the user. LangGraph's own control flow (interrupts for approvals,
parent commands) passes through untouched.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable

from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import ToolMessage
from langgraph.errors import GraphBubbleUp
from langgraph.types import Command

logger = logging.getLogger(__name__)


def _error(request: ToolCallRequest, exc: Exception) -> ToolMessage:
    name = request.tool_call.get("name", "tool")
    logger.exception("Tool %s failed: %s", name, exc)
    return ToolMessage(
        content=f"{name} failed: {exc}",
        tool_call_id=request.tool_call.get("id") or "",
        name=name,
        status="error",
    )


class ToolErrorMiddleware(AgentMiddleware):
    name = "ToolErrorMiddleware"

    def wrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], ToolMessage | Command]
    ) -> ToolMessage | Command:
        try:
            return handler(request)
        except GraphBubbleUp:
            raise
        except Exception as exc:  # noqa: BLE001 - any tool failure becomes its result
            return _error(request, exc)

    async def awrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]]
    ) -> ToolMessage | Command:
        try:
            return await handler(request)
        except GraphBubbleUp:
            raise
        except Exception as exc:  # noqa: BLE001
            return _error(request, exc)
