"""LabelGuard: keeps outreach on label, using the label the user saved as a constraint.

Two checks, both with the lexicon in compliance/label.py:

- **Before a guarded tool runs**: ``draft_outreach_material``'s text fields
  are checked as a material (every sentence), ``write_report``'s as prose (the
  sentences about outreach: a report may describe who has diabetes, but must
  not plan outreach off label). Anything off label blocks the call; the tool
  never runs, and the model gets the findings back to revise. Claims MLR would
  question only warn (the material tool keeps them with the draft).
- **After each of the lead's replies**: its prose is checked where it talks
  about outreach. A finding doesn't undo what streamed; it is recorded in the
  ``compliance`` state key against the message, and the chat shows a flag
  under that reply.

Both write an audit row. With no label saved, LabelGuard has nothing to check
against and stays idle (the Memories page says so).
"""

from __future__ import annotations

import json
import time
from collections.abc import Awaitable, Callable
from typing import Any, NotRequired

from agent_core import app_api
from agent_core.context import run_context
from compliance.constraints import LabelRule, rules_of
from compliance.label import Label, Mode, blocking, check, check_fields, labels_from
from langchain.agents.middleware import AgentMiddleware, AgentState
from langchain.agents.middleware.types import ToolCallRequest
from langchain_core.messages import AIMessage, ToolMessage
from langgraph.runtime import Runtime
from langgraph.types import Command

from middleware.memories import memories_of

#: Text fields of a material that are checked.
MATERIAL_FIELDS = ("title", "headline", "body", "call_to_action", "fair_balance", "audience_note")
REPORT_FIELDS = ("title", "subtitle", "summary")
MAX_FLAGS = 100


class ComplianceState(AgentState):
    #: LabelGuard's flags on the lead's replies: ``{message_id, findings, label, at}``.
    compliance: NotRequired[list[dict[str, Any]]]


def run_labels() -> list[Label]:
    rules = rules_of(memories_of(run_context()))
    return labels_from(r.model_dump() for r in rules if isinstance(r, LabelRule))


def _text(message: AIMessage) -> str:
    content = message.content
    if isinstance(content, str):
        return content
    return "\n".join(part.get("text", "") for part in content if isinstance(part, dict) and part.get("type") == "text")


def material_fields(args: dict[str, Any]) -> dict[str, Any]:
    material = args.get("material") or {}
    return {k: material.get(k) for k in MATERIAL_FIELDS if isinstance(material, dict)}


def report_fields(args: dict[str, Any]) -> dict[str, Any]:
    update = args.get("update") or {}
    if not isinstance(update, dict):
        return {}
    fields = {k: update.get(k) for k in REPORT_FIELDS}
    for i, section in enumerate(update.get("sections") or []):
        if not isinstance(section, dict):
            continue
        fields[f"sections[{i}].heading"] = section.get("heading")
        fields[f"sections[{i}].body"] = section.get("body")
        for j, figure in enumerate(section.get("figures") or []):
            if isinstance(figure, dict):
                fields[f"sections[{i}].figures[{j}].caption"] = figure.get("caption")
    return fields


#: Guarded tools: how to read their text, how strictly, and what to call it.
GUARDED: dict[str, tuple[Callable[[dict[str, Any]], dict[str, Any]], Mode, str]] = {
    "draft_outreach_material": (material_fields, "material", "draft"),
    "write_report": (report_fields, "prose", "report"),
}


def _thread() -> str | None:
    try:
        from langgraph.config import get_config  # noqa: PLC0415

        return (get_config().get("configurable") or {}).get("thread_id")
    except RuntimeError:
        return None


class LabelGuardMiddleware(AgentMiddleware):
    name = "LabelGuardMiddleware"
    state_schema = ComplianceState

    # ------------------------------------------------------------ replies

    def _flag(self, state: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]] | None:
        labels = run_labels()
        messages = state.get("messages") or []
        if not labels or not messages or not isinstance(messages[-1], AIMessage):
            return None
        message = messages[-1]
        findings = check(_text(message), labels, mode="prose")
        if not findings:
            return None
        flag = {
            "message_id": message.id,
            "findings": [f.as_dict() for f in findings],
            "label": "; ".join(label.summary() for label in labels),
            "at": int(time.time() * 1000),
        }
        flags = [*(state.get("compliance") or []), flag][-MAX_FLAGS:]
        return {"compliance": flags}, flag

    def after_model(self, state: dict[str, Any], runtime: Runtime) -> dict[str, Any] | None:
        out = self._flag(state)
        return out[0] if out else None

    async def aafter_model(self, state: dict[str, Any], runtime: Runtime) -> dict[str, Any] | None:
        out = self._flag(state)
        if not out:
            return None
        update, flag = out
        await app_api.audit(
            "compliance.flag",
            _thread(),
            {"where": "reply", "terms": [f["term"] for f in flag["findings"]], "label": flag["label"]},
        )
        return update

    # ------------------------------------------------------------ guarded tools

    @staticmethod
    def _blocked(request: ToolCallRequest) -> tuple[ToolMessage, list[dict[str, Any]]] | None:
        name = request.tool_call.get("name")
        if name not in GUARDED:
            return None
        fields_of, mode, noun = GUARDED[name]
        labels = run_labels()
        found = blocking(check_fields(fields_of(request.tool_call.get("args") or {}), labels, mode=mode))
        if not found:
            return None
        findings = [f.as_dict() for f in found]
        content = json.dumps(
            {
                "error": f"LabelGuard blocked this {noun}: it reaches outside the product's label. "
                "Revise the wording (or the audience) and call the tool again; don't argue with the label.",
                "label": "; ".join(label.summary() for label in labels),
                "findings": [{k: f[k] for k in ("field", "term", "reason", "excerpt")} for f in findings],
            }
        )
        message = ToolMessage(content=content, tool_call_id=request.tool_call["id"], name=name, status="error")
        return message, findings

    def wrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], ToolMessage | Command]
    ) -> ToolMessage | Command:
        out = self._blocked(request)
        return out[0] if out else handler(request)

    async def awrap_tool_call(
        self, request: ToolCallRequest, handler: Callable[[ToolCallRequest], Awaitable[ToolMessage | Command]]
    ) -> ToolMessage | Command:
        out = self._blocked(request)
        if not out:
            return await handler(request)
        message, findings = out
        await app_api.audit(
            "compliance.block",
            _thread(),
            {"tool": request.tool_call.get("name"), "terms": [f["term"] for f in findings]},
        )
        return message
