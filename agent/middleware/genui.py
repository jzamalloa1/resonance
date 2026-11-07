"""Teaches the lead to show UI in its replies: the generative UI catalog in its system prompt.

The browser renders ```a2ui fences against a catalog of components
(web/src/lib/genui/definition.ts) and, by design, sends no catalog with a run
(CopilotKit's markdown transport with ``sendContext: false``): per-run context
would change the prompt every turn. Instead web/scripts/export-genui.ts writes
the guideline and a compact listing to ``genui/catalog.md``, and this appends it
to the lead's system prompt, once, where prompt caching keeps it cheap.
Subagents don't get it: their words never reach the chat.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from functools import lru_cache
from pathlib import Path

from langchain.agents.middleware import AgentMiddleware, ModelRequest, ModelResponse

CATALOG = Path(__file__).resolve().parent.parent / "genui" / "catalog.md"


@lru_cache(maxsize=1)
def catalog() -> str:
    """The generated block, without its do-not-edit comment ("" if the file is missing)."""
    if not CATALOG.exists():
        return ""
    lines = CATALOG.read_text(encoding="utf-8").splitlines()
    return "\n".join(line for line in lines if not line.startswith("<!--")).strip()


class GenerativeUIPromptMiddleware(AgentMiddleware):
    name = "GenerativeUIPromptMiddleware"

    @staticmethod
    def _merge(request: ModelRequest) -> ModelRequest:
        block = catalog()
        base = request.system_prompt
        if not block or (base and block in base):
            return request
        return request.override(system_prompt=f"{base}\n\n{block}" if base else block)

    def wrap_model_call(self, request: ModelRequest, handler: Callable[[ModelRequest], ModelResponse]) -> ModelResponse:
        return handler(self._merge(request))

    async def awrap_model_call(
        self, request: ModelRequest, handler: Callable[[ModelRequest], Awaitable[ModelResponse]]
    ) -> ModelResponse:
        return await handler(self._merge(request))
