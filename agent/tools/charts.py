"""Charts: put a table from the sandbox in front of the user as an interactive chart.

The agent writes the rows to a file and describes the chart (a ChartSpec:
kind, title, which column plays which part). ``render_chart`` checks the spec
against the file, keeps only the columns it names, blanks small counts and
publishes it as an artifact; the chat card fetches it by id and draws it with
ECharts. Rows never pass through the model.
"""

from __future__ import annotations

import asyncio
import json
from typing import Annotated, Any

import pandas as pd
from agent_core import app_api, sandbox
from analytics.charts import ChartSpec, check_spec, columns_of, ys
from compliance.suppression import count_columns as find_counts
from compliance.suppression import suppress
from langchain_core.tools import tool
from managed_deepagents import ManagedToolRuntime
from publicdata.catalog import SOURCES

from tools.map import read_table, table_json, zip5

MAX_CHART_ROWS = 5000
MAX_TABLE_COLUMNS = 12

#: The team's uploads, cited like a catalog source.
BRAND_SOURCE = {
    "id": "brand",
    "name": "Brand data from your data room",
    "publisher": "Your team",
    "vintage": "latest upload",
}


def _thread(runtime: ManagedToolRuntime) -> str | None:
    return getattr(getattr(runtime, "thread", None), "id", None)


def cite_sources(ids: list[str] | None) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for i in ids or []:
        if i in SOURCES:
            s = SOURCES[i].as_dict()
            out.append({k: s[k] for k in ("id", "name", "publisher", "vintage")})
        elif i == "brand":
            out.append(BRAND_SOURCE)
    return out


def chart_table(frame: pd.DataFrame, spec: ChartSpec, declared_counts: list[str] | None):
    """The rows the chart draws: its columns only, sorted and cut, keys tidied, small counts blanked.

    Returns ``(table, suppressed, truncated)``.
    """
    named = columns_of(spec)
    if spec.kind == "table" and not named:
        named = [str(c) for c in frame.columns[:MAX_TABLE_COLUMNS]]
    out = frame[named].copy()
    by = (ys(spec) or [spec.value or spec.size or ""])[0]
    if spec.sort and by in out.columns:
        out = out.sort_values(by, ascending=spec.sort == "asc", na_position="last", kind="stable")
    if spec.limit:
        out = out.head(spec.limit)
    truncated = len(out) > MAX_CHART_ROWS
    out = out.head(MAX_CHART_ROWS)
    if spec.key and spec.link == "zcta":
        out[spec.key] = zip5(out[spec.key])
    elif spec.key:
        out[spec.key] = out[spec.key].astype(str)
    out, hidden = suppress(out, find_counts(out, declared_counts))
    return out, hidden, truncated


async def publish_chart(
    runtime: ManagedToolRuntime, path: str, spec: ChartSpec, count_columns: list[str] | None
) -> dict[str, Any]:
    """Read, check, suppress and publish one chart; the tool result (``error`` on failure)."""
    downloaded = await sandbox.backend_of(runtime).adownload_files([path])
    content = getattr(downloaded[0], "content", None) if downloaded else None
    if not content:
        return {"error": f"No file at {path}."}
    frame = await asyncio.to_thread(read_table, path, content)
    problems = check_spec(spec, [str(c) for c in frame.columns])
    if problems:
        return {"error": "; ".join(problems), "columns": [str(c) for c in frame.columns][:40]}

    table, hidden, truncated = chart_table(frame, spec, count_columns)
    meta: dict[str, Any] = {
        "spec": spec.model_dump(exclude_none=True),
        "sources": cite_sources(spec.sources),
        "suppressed": hidden,
        "rows": len(table),
        "from": {"path": path, "call": runtime.tool_call_id},
    }
    artifact = await app_api.publish_artifact("chart", spec.title, meta, table_json(table), _thread(runtime))
    result: dict[str, Any] = {"chart": artifact["id"], "title": spec.title, "kind": spec.kind, "rows": len(table)}
    if hidden:
        result["suppressed"] = hidden
    if truncated:
        result["note"] = f"Only the first {MAX_CHART_ROWS:,} rows are drawn; aggregate or set limit."
    return result


@tool
async def render_chart(
    path: Annotated[str, "A CSV, Parquet or JSON file in the sandbox with the chart's rows (aggregate first)"],
    spec: ChartSpec,
    runtime: ManagedToolRuntime,
    count_columns: Annotated[
        list[str] | None, "Columns holding counts of people or prescriptions (values under 11 are blanked)"
    ] = None,
) -> str:
    """Show an interactive chart in the conversation, drawn from a file you wrote (call
    it after the command that writes the file has finished, not alongside it). Pick
    the form by the job: bar to compare, line/area for change over time (band +
    split for a forecast), quadrant for two measures (need vs. resonance), scatter,
    radar for a few entities, parallel for many, sankey for flows (a hub funnel),
    treemap for part-to-whole, heatmap, table. Give `key` + `link: "zcta"` when
    rows are ZIP areas: brushing the chart then highlights them on the map. The
    user can switch any chart to a table and pin it to their dashboard. Returns
    the chart id (use it with update_dashboard)."""
    return json.dumps(await publish_chart(runtime, path, spec, count_columns))


CHART_TOOLS = [render_chart]
