"""Carries the run's context, and the delegation, into subagents.

This sets the lead's context block in a ContextVar around every tool call; a
subagent runs inside its ``task`` call, so its model calls and tools inherit
it. Around a ``task`` call it also records that call's id (``TASK_CALL``): a
subagent's tool calls reach the browser only when they finish, so its live
events name the delegation (the lane) they belong to. That is what this is for
now. Under langgraph-api 0.18 a subagent also got no ``context`` of its own, and
the carried block was the only way to see who the run is for; since `mda dev`
0.10.5 (langgraph-api 0.19.0rc1) it gets the run's, and the carried block is the
fallback (``agent_core.context.run_context``). Outermost on the lead.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable

from agent_core.context import TASK_CALL, carry_run_context, run_context
from langchain.agents.middleware import AgentMiddleware
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import ToolMessage
from langgraph.types import Command


def _block(request: ToolCallRequest) -> dict:
    block = run_context()
    if request.tool_call.get("name") == "task":
        block = {**block, TASK_CALL: request.tool_call.get("id")}
    return block


class RunContextMiddleware(AgentMiddleware):
    name = "RunContextMiddleware"

    def wrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], ToolMessage | Command]
    ) -> ToolMessage | Command:
        with carry_run_context(_block(request)):
            return handler(request)

    async def awrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]]
    ) -> ToolMessage | Command:
        with carry_run_context(_block(request)):
            return await handler(request)
