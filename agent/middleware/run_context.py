"""Carries the run's context into subagents.

deepagents invokes a subagent's graph without the run's ``context`` (only its
config), so code inside a subagent can't see who the run is for or which
provider the conversation uses. This sets the lead's context block in a
ContextVar around every tool call; a subagent runs inside its ``task`` call,
so its model calls and tools inherit it (``agent_core.context.run_context``
reads it). Around a ``task`` call it also records that call's id
(``TASK_CALL``): a subagent's tool calls reach the browser only when they
finish, so its live events name the delegation (the lane) they belong to.
Outermost on the lead.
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
