"""The dashboard: tiles the agent builds on a grid canvas, and the user rearranges.

One dashboard per conversation, stored by the web app with every version.
``update_dashboard`` reads the current version first (the user may have
dragged, resized, renamed or removed tiles), applies the agent's changes on
top, and saves. Existing tiles keep the user's layout; new ones go into the
first gap. The ``dashboard`` state key points the browser at the new version.
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Any, Literal

from agent_core import app_api
from analytics.charts import ChartSpec
from compliance.suppression import suppress_stat
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.types import Command
from managed_deepagents import ManagedToolRuntime
from pydantic import BaseModel, Field, model_validator

from tools.charts import publish_chart

COLS = 12
#: Tile widths by size, in grid columns.
WIDTHS = {"s": 3, "m": 6, "l": 8, "xl": 12}
#: Heights by kind, in grid rows (56px each).
HEIGHTS = {"chart": 5, "stat": 3, "text": 3, "map": 5}
DEFAULT_SIZE = {"chart": "m", "stat": "s", "text": "m", "map": "m"}
MAP_LAYERS = ("opportunity", "resonance", "prevalence")


class StatIn(BaseModel):
    value: float | str = Field(description="The number (or a short value)")
    unit: str | None = Field(
        default=None,
        description='The value\'s unit: "%", "share" (0-1), "$", "index" or a short unit; omit for a count',
    )
    label: str | None = Field(default=None, description="What the number is, sentence case")
    delta: float | None = Field(default=None, description="Signed change against delta_label's period")
    delta_unit: Literal["%", "pts"] | None = Field(
        default=None,
        description='"%" for a relative change (6 means +6%), "pts" for points; omit for the value\'s unit',
    )
    delta_label: str | None = Field(default=None, description='e.g. "vs. previous 13 weeks"')
    good: Literal["up", "down"] | None = Field(default=None, description="Which direction is good news")
    sparkline: list[float] | None = Field(default=None, max_length=52, description="Up to 52 recent values")
    source: str | None = Field(default=None, description="Catalog id of the data, e.g. brand, places")

    @model_validator(mode="after")
    def _percent_is_a_percent(self) -> StatIn:
        if self.unit == "%" and isinstance(self.value, int | float) and abs(self.value) > 1000:
            raise ValueError(
                f'unit "%" is the value\'s unit, and {self.value:,.0f}% is not a percent: omit unit for a count, '
                'and put a relative change in delta with delta_unit "%"'
            )
        return self


class TileIn(BaseModel):
    id: str | None = Field(default=None, description="An existing tile's id, to change that tile; omit for a new one")
    kind: Literal["chart", "stat", "text", "map"]
    title: str = Field(max_length=120)
    size: Literal["s", "m", "l", "xl"] | None = Field(
        default=None, description="Width: s (quarter), m (half), l (two thirds), xl (full). Default by kind"
    )
    chart_id: str | None = Field(default=None, description="chart: a chart id from render_chart")
    path: str | None = Field(default=None, description="chart: or draw one now from this sandbox file…")
    spec: ChartSpec | None = Field(default=None, description="…with this spec")
    count_columns: list[str] | None = Field(default=None, description="chart: count columns to suppress under 11")
    stat: StatIn | None = Field(default=None, description="stat: one headline number")
    text: str | None = Field(default=None, max_length=4000, description="text: a short markdown note")
    layer: Literal["opportunity", "resonance", "prevalence"] | None = Field(
        default=None, description="map: which layer the mini-map shows (the map must be built)"
    )


class DashboardUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=120, description="The dashboard's title (first call)")
    description: str | None = Field(default=None, max_length=400)
    tiles: list[TileIn] = Field(default_factory=list, description="Tiles to add, or to change (with their id)")
    remove: list[str] = Field(default_factory=list, description="Ids of tiles to take off")
    note: str | None = Field(default=None, max_length=200, description="One line: what changed, for the history")


def widen(tiles: list[dict[str, Any]], ids: set[str]) -> None:
    """Stretch the agent's new tiles into empty columns on their right, so rows end flush."""

    def free(x: int, y: int, h: int, me: str) -> bool:
        for t in tiles:
            lay = t["layout"]
            if t["id"] != me and lay["x"] <= x < lay["x"] + lay["w"] and y < lay["y"] + lay["h"] and y + h > lay["y"]:
                return False
        return True

    for t in sorted((t for t in tiles if t["id"] in ids), key=lambda t: (t["layout"]["y"], t["layout"]["x"])):
        lay = t["layout"]
        while lay["x"] + lay["w"] < COLS and free(lay["x"] + lay["w"], lay["y"], lay["h"], t["id"]):
            lay["w"] += 1


def place(tiles: list[dict[str, Any]], w: int, h: int) -> dict[str, int]:
    """The first gap for a ``w × h`` tile, scanning rows top to bottom (web/src/lib/dashboards/types.ts)."""
    w = max(1, min(w, COLS))

    def taken(x: int, y: int) -> bool:
        for t in tiles:
            lay = t["layout"]
            if x < lay["x"] + lay["w"] and x + w > lay["x"] and y < lay["y"] + lay["h"] and y + h > lay["y"]:
                return True
        return False

    for y in range(500):
        for x in range(COLS - w + 1):
            if not taken(x, y):
                return {"x": x, "y": y, "w": w, "h": h}
    return {"x": 0, "y": 500 - h, "w": w, "h": h}


async def build_tile(
    runtime: ManagedToolRuntime, spec: TileIn, old: dict[str, Any] | None, state: dict[str, Any]
) -> dict[str, Any] | str:
    """The stored tile for one requested tile, or an error message."""
    tile: dict[str, Any] = {"id": old["id"] if old else f"t_{uuid.uuid4().hex[:8]}", "kind": spec.kind}
    tile["title"] = spec.title
    tile["by"] = old.get("by", "agent") if old else "agent"
    if spec.kind == "chart":
        chart = spec.chart_id
        if not chart and spec.path and spec.spec:
            published = await publish_chart(runtime, spec.path, spec.spec, spec.count_columns)
            if "error" in published:
                return f"{spec.title}: {published['error']}"
            chart = published["chart"]
        if not chart:
            return f"{spec.title}: a chart tile needs chart_id, or path and spec"
        tile["chart"] = chart
    elif spec.kind == "stat":
        if not spec.stat:
            return f"{spec.title}: a stat tile needs stat"
        tile["stat"], _ = suppress_stat(spec.stat.model_dump(exclude_none=True))
    elif spec.kind == "text":
        if not spec.text:
            return f"{spec.title}: a text tile needs text"
        tile["text"] = spec.text
    else:
        features = ((state.get("map") or {}).get("features") or {}).get("artifact")
        if not features:
            return f"{spec.title}: build the map first (build_area_features)"
        tile["map"] = {
            "features": features,
            "state": (state.get("map") or {}).get("state", ""),
            "layer": spec.layer or "opportunity",
        }
    return tile


@tool
async def update_dashboard(update: DashboardUpdate, runtime: ManagedToolRuntime) -> Command:
    """Build or change the conversation's dashboard: a grid of tiles the user can drag,
    resize and keep. Tiles: chart (a chart_id from render_chart, or path + spec to
    draw one here), stat (one headline number with an optional delta and
    sparkline), text (a short markdown note), map (a mini-map of opportunity,
    resonance or prevalence). Change a tile by passing its id; take tiles off with
    remove. The user's own layout and edits are kept. Lead with 3-4 stat tiles,
    then the charts that answer the question."""
    thread = getattr(getattr(runtime, "thread", None), "id", None)

    def reply(**fields: Any) -> Command:
        content = json.dumps(fields, default=str)
        message = ToolMessage(content, tool_call_id=runtime.tool_call_id or "", name="update_dashboard")
        return Command(update={"messages": [message]})

    if not thread:
        return reply(error="This run has no conversation to keep a dashboard in.")
    current = await app_api.dashboard(thread)
    removed = set(update.remove)
    tiles: list[dict[str, Any]] = [t for t in (current or {}).get("tiles", []) if t["id"] not in removed]
    by_id = {t["id"]: t for t in tiles}
    state = dict(getattr(runtime, "state", None) or {})

    errors: list[str] = []
    added: list[str] = []
    for spec in update.tiles:
        old = by_id.get(spec.id) if spec.id else None
        built = await build_tile(runtime, spec, old, state)
        if isinstance(built, str):
            errors.append(built)
            continue
        if old:
            built["layout"] = old["layout"]
            tiles[tiles.index(old)] = built
        else:
            size = spec.size or DEFAULT_SIZE[spec.kind]
            built["layout"] = place(tiles, WIDTHS[size], HEIGHTS[spec.kind])
            tiles.append(built)
            added.append(built["id"])
        by_id[built["id"]] = built

    widen(tiles, set(added))
    if not update.tiles and not removed and not update.title:
        return reply(error="Nothing to change: give tiles, remove or a title.")
    saved = await app_api.save_dashboard(
        {
            "threadId": thread,
            "title": update.title or (current or {}).get("title") or "Dashboard",
            "description": update.description,
            "tiles": tiles,
            "note": update.note or (f"Added {len(added)} tiles" if added else "Updated tiles"),
        }
    )
    result: dict[str, Any] = {
        "dashboard": saved["id"],
        "version": saved["version"],
        "title": saved["title"],
        "tiles": [{"id": t["id"], "kind": t["kind"], "title": t["title"]} for t in saved["tiles"]],
        "added": len(added),
    }
    if errors:
        result["errors"] = errors
    pointer = {"id": saved["id"], "version": saved["version"], "title": saved["title"], "at": int(time.time() * 1000)}
    message = ToolMessage(json.dumps(result), tool_call_id=runtime.tool_call_id or "", name="update_dashboard")
    return Command(update={"dashboard": pointer, "messages": [message]})


DASHBOARD_TOOLS = [update_dashboard]
