"""Prompts, split into a provider-neutral core and a thin per-provider delta.

Both vendors' 2026 guidance: modern models need less scaffolding, and
over-specification costs quality. Shared behaviour lives in ``instructions.md``
(the lead) and in the subagent prompts; only genuinely provider-specific steering
goes in ``PROVIDER_DELTA``. MDA owns the lead's system prompt, so the delta is
applied at model-call time by ProviderPromptMiddleware.
"""

from __future__ import annotations

from agent_core.models import run_provider

# Anthropic: thinking is adaptive and always on, so asking for step-by-step
# reasoning in prose is redundant. Markdown is understood natively.
_ANTHROPIC_DELTA = """
## Response style

Write in prose. Never emit raw JSON, tool payloads, or code fences as your reply
to the user — the interface renders those from the tool calls themselves.
""".strip()

# OpenAI: reasoning depth is a parameter, not something to request in prose.
# GPT-5.x follows numbered lists more reliably than XML, and without the update
# rules it narrates routine tool calls — noise in a UI that renders every call.
_OPENAI_DELTA = """
## Response style

1. Write in prose. Never emit raw JSON, tool payloads, or code fences as your
   reply to the user — the interface renders those from the tool calls themselves.
2. Send brief updates (1-2 sentences) only when you start a major phase of work,
   or when you discover something that changes the plan.
3. Do not narrate routine tool calls. Each update must carry a concrete outcome.
4. Do not expand the task beyond what was asked.
""".strip()

PROVIDER_DELTA: dict[str, str] = {
    "anthropic": _ANTHROPIC_DELTA,
    "openai": _OPENAI_DELTA,
}


def provider_delta() -> str:
    """The steering block for the run's provider."""
    return PROVIDER_DELTA[run_provider()]
