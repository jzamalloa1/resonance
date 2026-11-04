"""The shared canvas's state keys: what agents publish for the UI to draw.

Declared once, on the lead and on every subagent that writes them, so a
subagent's update reaches the lead when its task returns.

- ``themes``: insights-miner's themes (Phase 2).
- ``map``: the map stage. ``state`` (two-letter), ``features`` and ``points``
  (artifact refs: the area feature matrix and the prescribers), ``layers``
  (refs the Layers panel lists, merged by id), ``view`` (where to look, newest
  wins).
- ``weights``: the opportunity score's weights the agent proposed, with its
  rationale. The user's own slider moves stay in the browser and reach the
  agent as app context (middleware/app_context.py).
- ``dashboard``: a pointer to the conversation's dashboard (id, version,
  title), set by update_dashboard; the browser fetches that version. The
  tiles live in the web app, where the user's edits are saved too.
"""

from __future__ import annotations

from typing import Annotated, Any, NotRequired

from langchain.agents.middleware import AgentMiddleware, AgentState


def merge_map(left: dict[str, Any] | None, right: dict[str, Any] | None) -> dict[str, Any]:
    """Reducer: keys from the newer update win; layers merge by id, keeping their order."""
    left, right = left or {}, right or {}
    out = {**left, **{k: v for k, v in right.items() if k != "layers"}}
    if "layers" in right or "layers" in left:
        layers = {layer["id"]: layer for layer in left.get("layers") or []}
        order = list(layers)
        for layer in right.get("layers") or []:
            if layer["id"] not in layers:
                order.append(layer["id"])
            layers[layer["id"]] = layer
        out["layers"] = [layers[i] for i in order]
    view_left, view_right = left.get("view"), right.get("view")
    if view_left and view_right and view_left.get("at", 0) > view_right.get("at", 0):
        out["view"] = view_left
    return out


class CanvasState(AgentState):
    themes: NotRequired[list[dict[str, Any]]]
    map: NotRequired[Annotated[dict[str, Any], merge_map]]
    weights: NotRequired[dict[str, Any]]
    dashboard: NotRequired[dict[str, Any]]


class CanvasStateMiddleware(AgentMiddleware):
    """No hooks: declares the canvas keys in the graph's state."""

    name = "CanvasStateMiddleware"
    state_schema = CanvasState
