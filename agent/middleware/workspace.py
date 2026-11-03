"""The workspace index: which files are in the sandbox, and who made them.

After every tool call that can touch files, this re-lists ``/workspace`` and
records what changed in the ``workspace`` state key: ``{sandbox, files: {path:
{size, mtime, by}}}``, ``by`` naming the agent, tool and call that produced the
file. The browser's Workspace tab renders it, and the workspace bridge reads
files back by the sandbox name recorded here. Changes also go out live as
``resonance.workspace`` events: a subagent's state reaches the lead only when
its task returns.

Attribution: a tool that names its outputs (``write_file``/``edit_file`` by
argument, our fetch tools in their result's ``files``) claims exactly those.
``execute`` claims files changed while it ran. Parallel subagents share one
sandbox, so a listing can include another agent's fresh files; the reducer
keeps an exact claim over a time-window claim over none.

The same hook brackets every ``execute`` with Console events (command, then
output and exit code): the model's own commands don't stream, so the Console
shows a running timer until they finish. Trusted scripts stream through
``agent_core.sandbox.run``.
"""

from __future__ import annotations

import json
import time
import uuid
from collections.abc import Awaitable, Callable
from typing import Annotated, Any, NotRequired

from agent_core import events
from agent_core.sandbox import list_workspace, resolved_name
from langchain.agents.middleware import AgentMiddleware, AgentState
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import ToolMessage
from langgraph.types import Command

FILE_TOOLS = {"write_file", "edit_file", "execute"}
#: Seconds of clock slack between this process and the sandbox.
SLACK = 2.0
_EXACT, _WINDOW, _NONE = 2, 1, 0


def merge_workspace(left: dict[str, Any] | None, right: dict[str, Any] | None) -> dict[str, Any]:
    """Reducer: newest file wins; for the same version, the stronger claim wins."""
    left, right = left or {}, right or {}
    files = dict(left.get("files") or {})
    for path, entry in (right.get("files") or {}).items():
        old = files.get(path)
        if entry.get("removed"):
            if old is None or entry.get("mtime", 0) >= old.get("mtime", 0):
                files.pop(path, None)
            continue
        if old is None or _rank(entry) >= _rank(old):
            files[path] = entry
    return {"sandbox": right.get("sandbox") or left.get("sandbox"), "files": files}


def _rank(entry: dict[str, Any]) -> tuple[float, int]:
    by = entry.get("by") or {}
    strength = _EXACT if by.get("exact") else _WINDOW if by else _NONE
    return (float(entry.get("mtime", 0)), strength)


class WorkspaceState(AgentState):
    workspace: NotRequired[Annotated[dict[str, Any], merge_workspace]]


def diff(
    before: dict[str, dict[str, Any]],
    now: dict[str, dict[str, Any]],
    *,
    by: dict[str, Any],
    exact: set[str],
    window: tuple[float, float] | None,
) -> dict[str, dict[str, Any]]:
    """What changed between two listings, attributed. Unchanged files are left out."""
    changes: dict[str, dict[str, Any]] = {}
    for path, info in now.items():
        old = before.get(path)
        if old and old.get("mtime") == info["mtime"] and old.get("size") == info["size"]:
            continue
        entry: dict[str, Any] = {"size": info["size"], "mtime": info["mtime"]}
        if path in exact:
            entry["by"] = {**by, "exact": True}
        elif window and window[0] <= info["mtime"] <= window[1]:
            entry["by"] = by
        elif old and old.get("by"):
            entry["by"] = old["by"]  # touched by someone else: keep the maker
        changes[path] = entry
    stamp = round(time.time(), 3)
    for path in before.keys() - now.keys():
        changes[path] = {"removed": True, "mtime": stamp}
    return changes


def _named_outputs(name: str, args: dict[str, Any], result: Any) -> set[str]:
    if name in ("write_file", "edit_file"):
        path = args.get("file_path") or args.get("path")
        return {str(path)} if path else set()
    if isinstance(result, Command) and isinstance(result.update, dict):
        # A tool that also updates state (the map tools): read its message.
        result = next((m for m in result.update.get("messages") or [] if isinstance(m, ToolMessage)), None)
    content = getattr(result, "content", None)
    if isinstance(content, str) and content.startswith("{"):
        try:
            files = json.loads(content).get("files")
        except ValueError, AttributeError:
            return set()
        if isinstance(files, list):
            return {str(f) for f in files}
    return set()


def _with_update(result: ToolMessage | Command, update: dict[str, Any]) -> ToolMessage | Command:
    if isinstance(result, Command):
        merged = dict(result.update or {}) if isinstance(result.update, dict) else {}
        merged.update(update)
        return Command(graph=result.graph, update=merged, resume=result.resume, goto=result.goto)
    return Command(update={"messages": [result], **update})


class WorkspaceMiddleware(AgentMiddleware):
    """Keeps the ``workspace`` index current and brackets ``execute`` for the Console."""

    name = "WorkspaceMiddleware"
    state_schema = WorkspaceState

    def __init__(self, agent: str, writing_tools: set[str] | frozenset[str] = frozenset()) -> None:
        super().__init__()
        self.agent = agent
        self.watched = FILE_TOOLS | set(writing_tools)

    def wrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], ToolMessage | Command]
    ) -> ToolMessage | Command:
        return handler(request)  # the server runs async; the index is async-only

    async def awrap_tool_call(
        self,
        request: ToolCallRequest,
        handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]],
    ) -> ToolMessage | Command:
        call = request.tool_call
        name = call.get("name", "")
        if name not in self.watched:
            return await handler(request)

        call_id = call.get("id")
        args = call.get("args") or {}
        started = time.time()
        command_id = None
        if name == "execute":
            command_id = uuid.uuid4().hex[:12]
            await events.console(call_id, command_id, "start", command=args.get("command", ""), label=self.agent)

        result = await handler(request)

        if command_id:
            message = result if isinstance(result, ToolMessage) else None
            artifact = getattr(message, "artifact", None) or {}
            await events.console(
                call_id,
                command_id,
                "end",
                exit_code=artifact.get("exit_code") if isinstance(artifact, dict) else None,
                seconds=round(time.time() - started, 2),
                text=str(getattr(message, "content", "") or "")[-20_000:],
            )

        backend = getattr(request.runtime, "backend", None)
        if backend is None:
            return result
        try:
            listing = await list_workspace(backend)
        except Exception:  # noqa: BLE001 - the index is a convenience; never fail the tool
            return result
        current = (request.state or {}).get("workspace") or {}
        changes = diff(
            current.get("files") or {},
            listing,
            by={"agent": self.agent, "tool": name, "call": call_id},
            exact=_named_outputs(name, args, result),
            window=(started - SLACK, time.time() + SLACK) if name == "execute" else None,
        )
        sandbox = resolved_name(backend)
        if not changes and current.get("sandbox") == sandbox:
            return result
        update = {"sandbox": sandbox, "files": changes}
        await events.workspace({**update, "agent": self.agent, "call": call_id})
        return _with_update(result, {"workspace": update})
