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
- ``drivers``: the latest driver model (artifact id, state, fit), set by
  fit_driver_model; the Area panel and the Focus board read its artifact.
- ``focus``: the focus areas and prescribers the user approved on the Focus
  board (propose_focus_areas), and the channel plan for them (``plan``: the
  plan artifact and the budget, set by plan_channels). Updates merge by key.
- ``report``: a pointer to the conversation's current report (id, version,
  title), set by write_report; the browser fetches that version. Like the
  dashboard, the report lives in the web app with the user's edits. Calls in
  the same step (the model sent several) merge: the newest save wins.
- ``browser``: the access inspector's browser sessions (id, delegation,
  steps, last page, whether recorded), merged by id; the screenshots and the
  recording live in the web app.
"""

from __future__ import annotations

from typing import Annotated, Any, NotRequired

from langchain.agents.middleware import AgentMiddleware, AgentState


def merge_map(left: dict[str, Any] | None, right: dict[str, Any] | None) -> dict[str, Any]:
    """Reducer: keys from the newer update win; layers merge by id, keeping their order.

    A map of another state starts its layers over: the last state's layers
    color areas this map doesn't have.
    """
    left, right = left or {}, right or {}
    if right.get("state") and left.get("state") and right["state"] != left["state"]:
        left = {k: v for k, v in left.items() if k != "layers"}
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


def merge_focus(left: dict[str, Any] | None, right: dict[str, Any] | None) -> dict[str, Any]:
    """Reducer: a new approval replaces the focus; a plan update keeps the areas."""
    left, right = left or {}, right or {}
    if right.get("status") == "approved" and right.get("areas") is not None:
        return dict(right)
    return {**left, **right}


def merge_report(left: dict[str, Any] | None, right: dict[str, Any] | None) -> dict[str, Any]:
    """Reducer: the newest pointer (latest save) wins."""
    if not left or not right:
        return dict(right or left or {})
    return dict(right) if right.get("at", 0) >= left.get("at", 0) else dict(left)


def merge_browser(left: list[dict[str, Any]] | None, right: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Reducer: sessions by id, a later summary of the same session replacing the earlier; the last 20."""
    merged: dict[str, dict[str, Any]] = {}
    for session in [*(left or []), *(right or [])]:
        if isinstance(session, dict) and session.get("id"):
            merged[session["id"]] = {**merged.get(session["id"], {}), **session}
    return list(merged.values())[-20:]


class CanvasState(AgentState):
    themes: NotRequired[list[dict[str, Any]]]
    map: NotRequired[Annotated[dict[str, Any], merge_map]]
    weights: NotRequired[dict[str, Any]]
    dashboard: NotRequired[dict[str, Any]]
    drivers: NotRequired[dict[str, Any]]
    focus: NotRequired[Annotated[dict[str, Any], merge_focus]]
    report: NotRequired[Annotated[dict[str, Any], merge_report]]
    browser: NotRequired[Annotated[list[dict[str, Any]], merge_browser]]


class CanvasStateMiddleware(AgentMiddleware):
    """No hooks: declares the canvas keys in the graph's state."""

    name = "CanvasStateMiddleware"
    state_schema = CanvasState
