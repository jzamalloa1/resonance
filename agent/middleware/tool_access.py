"""Takes tools away from one agent: hidden from its model, refused if called anyway.

deepagents gives every subagent the full filesystem toolset, ``execute``
included. Some shouldn't have all of it: the insights miner reads text and
writes themes, and never needs a shell.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import ToolMessage
from langgraph.types import Command


class ToolAccessMiddleware(AgentMiddleware):
    name = "ToolAccessMiddleware"

    def __init__(self, deny: set[str]) -> None:
        super().__init__()
        self.deny = frozenset(deny)

    def _visible(self, request: ModelRequest) -> ModelRequest:
        tools = [t for t in request.tools or [] if getattr(t, "name", None) not in self.deny]
        return request.override(tools=tools)

    def _refusal(self, request: ToolCallRequest) -> ToolMessage:
        name = request.tool_call.get("name", "")
        return ToolMessage(
            content=f"The tool {name!r} is not available to this agent.",
            tool_call_id=request.tool_call.get("id") or "",
            name=name,
            status="error",
        )

    def wrap_model_call(self, request: ModelRequest, handler: Callable[[ModelRequest], ModelResponse]) -> ModelResponse:
        return handler(self._visible(request))

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        return await handler(self._visible(request))

    def wrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], ToolMessage | Command]
    ) -> ToolMessage | Command:
        return self._refusal(request) if request.tool_call.get("name") in self.deny else handler(request)

    async def awrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]]
    ) -> ToolMessage | Command:
        return self._refusal(request) if request.tool_call.get("name") in self.deny else await handler(request)
