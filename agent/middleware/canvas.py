"""The shared canvas's state keys: what agents publish for the UI to draw.

Declared once, on the lead and on every subagent that writes them, so a
subagent's update reaches the lead when its task returns. Phase 2 has
``themes`` (insights-miner); the map, weights and dashboard join later.
"""

from __future__ import annotations

from typing import Any, NotRequired

from langchain.agents.middleware import AgentMiddleware, AgentState


class CanvasState(AgentState):
    themes: NotRequired[list[dict[str, Any]]]


class CanvasStateMiddleware(AgentMiddleware):
    """No hooks: declares the canvas keys in the graph's state."""

    name = "CanvasStateMiddleware"
    state_schema = CanvasState
