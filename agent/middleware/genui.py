"""Teaches the lead to show UI in its replies: the generative UI catalog in its system prompt.

The browser renders ```a2ui fences against a catalog of components
(web/src/lib/genui/definition.ts) and, by design, sends no catalog with a run
(CopilotKit's markdown transport with ``sendContext: false``): per-run context
would change the prompt every turn. Instead web/scripts/export-genui.ts writes
the guideline and a compact listing to ``genui/catalog.md``, and this appends it
to the lead's system prompt, once, where prompt caching keeps it cheap.
Subagents don't get it: their words never reach the chat.

Replies written before CopilotKit 1.84 gave each operation "version":"v1.0",
which the browser now rejects; the lead's history is rewritten to "1.0" so it
never copies the old form from an earlier reply.
"""

from __future__ import annotations

import re
from collections.abc import Awaitable, Callable
from functools import lru_cache
from pathlib import Path

from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse
from langchain_core.messages import AIMessage, AnyMessage

CATALOG = Path(__file__).resolve().parent.parent / "genui" / "catalog.md"
OLD_VERSION = re.compile(r'"version"(\s*):(\s*)"v1\.0"')


@lru_cache(maxsize=1)
def catalog() -> str:
    """The generated block, without its do-not-edit comment ("" if the file is missing)."""
    if not CATALOG.exists():
        return ""
    lines = CATALOG.read_text(encoding="utf-8").splitlines()
    return "\n".join(line for line in lines if not line.startswith("<!--")).strip()


def _current(text: str) -> str:
    return OLD_VERSION.sub(r'"version"\1:\2"1.0"', text) if '"v1.0"' in text else text


def current_versions(messages: list[AnyMessage]) -> list[AnyMessage]:
    """The messages, with old "v1.0" operations in the lead's replies made "1.0" (the same list if none)."""
    out: list[AnyMessage] = []
    changed = False
    for m in messages:
        if isinstance(m, AIMessage):
            if isinstance(m.content, str):
                content = _current(m.content)
            else:
                content = [
                    {**b, "text": _current(b["text"])}
                    if isinstance(b, dict) and b.get("type") == "text" and isinstance(b.get("text"), str)
                    else b
                    for b in m.content
                ]
            if content != m.content:
                m = m.model_copy(update={"content": content})
                changed = True
        out.append(m)
    return out if changed else messages


class GenerativeUIPromptMiddleware(AgentMiddleware):
    name = "GenerativeUIPromptMiddleware"

    @staticmethod
    def _merge(request: ModelRequest) -> ModelRequest:
        block = catalog()
        base = request.system_prompt
        messages = current_versions(request.messages)
        if messages is not request.messages:
            request = request.override(messages=messages)
        if not block or (base and block in base):
            return request
        return request.override(system_prompt=f"{base}\n\n{block}" if base else block)

    def wrap_model_call(self, request: ModelRequest, handler: Callable[[ModelRequest], ModelResponse]) -> ModelResponse:
        return handler(self._merge(request))

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        return await handler(self._merge(request))
