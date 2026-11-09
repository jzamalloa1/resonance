"""The outreach focus plan: a report the agent writes and the user reads, rates and exports.

``write_report`` writes or revises the conversation's report: a title, an
executive summary with headline numbers, and sections of markdown with figures
(the map, the driver model, the channel plan, the focus areas, charts,
stats). The browser renders the arguments as they stream, so the user watches
the report take shape; the web app keeps every version. Like the dashboard, a
call changes only what it names: a section with an id is rewritten, new ones
are appended, ``remove`` takes some off, and the user's own edits stay.

Figures are frozen when they are written: a map keeps the weights and the
focus areas of the moment, the plan its budget (the user's, if they moved the
slider), so the report doesn't shift under the reader as the analysis moves
on. Every number cites its source inline, ``[@places]``; citations are checked
against the data catalog, the brand's data room and the models fitted in this
conversation, and the report lists them as numbered references.

``export_report`` has the web app print the report to PDF and build a
PowerPoint deck from the same page (a headless browser renders it).
"""

from __future__ import annotations

import asyncio
import json
import re
import time
import uuid
from typing import Any, Literal

from agent_core import app_api
from compliance.suppression import suppress_stat
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.types import Command
from managed_deepagents import ManagedToolRuntime
from middleware.app_context import FOCUS, read_map_context
from publicdata.catalog import SOURCES
from pydantic import BaseModel, Field

from tools.dashboard import StatIn

#: ``[@places]`` or ``[@places; @acs]``.
CITE = re.compile(r"\[@([\w:-]+(?:\s*[;,]\s*@?[\w:-]+)*)\]")
HUG = re.compile(r"[ \t]*" + CITE.pattern)
#: What each map layer is computed from.
MAP_SOURCES = {
    "opportunity": ["places", "acs", "partd", "hpsa", "svi", "brand"],
    "resonance": ["brand", "places", "acs"],
    "prevalence": ["places"],
}
FIGURE_SOURCES = {"drivers": ["model:drivers", "brand"], "plan": ["model:plan", "brand"], "areas": ["model:drivers"]}
#: What the focus-area table shows (no raw brand counts: they can be small cells).
AREA_METRICS = ("county_name", "diabetic_adults", "resonance_index", "untapped_nbrx", "lookalike_pct")
MAX_SECTIONS = 12
#: One write at a time per conversation: calls the model sends together each
#: merge onto the version the previous one saved, instead of racing.
_LOCKS: dict[str, asyncio.Lock] = {}


class FigureIn(BaseModel):
    kind: Literal["map", "drivers", "plan", "areas", "chart", "stats"] = Field(
        description="map: a layer with the approved focus areas outlined; drivers: the driver model's bars; "
        "plan: the channel mix and budget split; areas: the approved focus areas as a table; chart: a chart "
        "from render_chart; stats: up to 4 headline numbers"
    )
    caption: str | None = Field(default=None, max_length=300, description="One sentence: what to see in it")
    layer: Literal["opportunity", "resonance", "prevalence"] | None = Field(default=None, description="map only")
    chart_id: str | None = Field(default=None, description="chart only: a chart id from render_chart")
    stats: list[StatIn] | None = Field(default=None, max_length=4, description="stats only")


class SectionIn(BaseModel):
    id: str | None = Field(default=None, description="An existing section's id, to rewrite it; omit for a new one")
    heading: str = Field(max_length=120)
    body: str = Field(
        max_length=6000,
        description="Markdown: short paragraphs, bullets, **bold**. Cite each number's source inline, [@source_id]",
    )
    figures: list[FigureIn] = Field(default_factory=list, max_length=3)


class ReportUpdate(BaseModel):
    title: str | None = Field(default=None, max_length=140, description="The report's title (first call)")
    subtitle: str | None = Field(default=None, max_length=200, description="Brand, state, audience and date line")
    summary: str | None = Field(
        default=None, max_length=2400, description="The executive summary: markdown, cited, 4-6 sentences or bullets"
    )
    highlights: list[StatIn] | None = Field(default=None, max_length=4, description="Headline numbers for the cover")
    sections: list[SectionIn] = Field(default_factory=list, description="Sections to add, or rewrite (with their id)")
    remove: list[str] = Field(default_factory=list, description="Ids of sections to take out")
    new_report: bool = Field(
        default=False, description="True to start a separate report; otherwise this revises the current one"
    )
    note: str | None = Field(default=None, max_length=200, description="One line: what changed, for the history")


# ---------------------------------------------------------------- helpers


def _state(runtime: ManagedToolRuntime) -> dict[str, Any]:
    state = getattr(runtime, "state", None) or {}
    return state if isinstance(state, dict) else {}


def _thread(runtime: ManagedToolRuntime) -> str | None:
    return getattr(getattr(runtime, "thread", None), "id", None)


def _run_id(runtime: ManagedToolRuntime) -> str | None:
    """The LangGraph run writing this (= the LangSmith trace a section's rating goes to)."""
    config = getattr(runtime, "config", None) or {}
    run = (config.get("configurable") or {}).get("run_id") or (config.get("metadata") or {}).get("run_id")
    return str(run) if run else None


def _date(ms: Any) -> str:
    try:
        return time.strftime("%Y-%m-%d", time.gmtime(float(ms) / 1000))
    except TypeError, ValueError:
        return "this conversation"


def _reply(runtime: ManagedToolRuntime, name: str, update: dict[str, Any] | None = None, **fields: Any) -> Command:
    message = ToolMessage(json.dumps(fields, default=str), tool_call_id=runtime.tool_call_id or "", name=name)
    return Command(update={**(update or {}), "messages": [message]})


def cited(text: str | None) -> list[str]:
    """Source ids cited in ``text``, in order of first appearance."""
    out: list[str] = []
    for match in CITE.finditer(text or ""):
        for part in re.split(r"\s*[;,]\s*", match.group(1)):
            key = part.lstrip("@").strip()
            if key and key not in out:
                out.append(key)
    return out


def resolve_citations(text: str | None, known: set[str]) -> tuple[str | None, list[str]]:
    """Citations mapped to known ids (``cdc_places`` → ``places``); unknown ones are dropped and listed."""
    if text is None:
        return None, []
    unknown: list[str] = []

    def one(key: str) -> str | None:
        key = key.lstrip("@").strip().lower()
        if key in known:
            return key
        near = [k for k in known if ":" not in k and (k in key or key in k)]
        if len(near) == 1:
            return near[0]
        if key not in unknown:
            unknown.append(key)
        return None

    def swap(match: re.Match[str]) -> str:
        keys = [k for k in (one(p) for p in re.split(r"\s*[;,]\s*", match.group(1))) if k]
        keys = list(dict.fromkeys(keys))
        return f"[{'; '.join('@' + k for k in keys)}]" if keys else ""

    # A citation hugs the word before it, so a dropped one leaves no gap before the period.
    return HUG.sub(swap, text), unknown


async def _brand_source() -> dict[str, Any]:
    entry = {
        "id": "brand",
        "name": "Brand data from your data room",
        "publisher": "Your team",
        "vintage": "latest upload",
        "kind": "brand",
        "note": "Synthetic demo data for the fictional brand Velarin.",
    }
    try:
        datasets = [d for d in await app_api.datasets() if d.get("status") != "blocked"]
    except app_api.AppApiError:
        return entry
    if datasets:
        latest = max(d.get("createdAt") or 0 for d in datasets)
        entry["vintage"] = f"uploaded {_date(latest)}"
        files = [f"{d['name']} (v{d.get('version', 1)})" for d in datasets[:8]]
        entry["note"] = "Files: " + ", ".join(files) + (f" and {len(datasets) - 8} more" if len(datasets) > 8 else "")
    return entry


async def available_sources(state: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Everything a report may cite: the public catalog, the brand's data, and this conversation's models."""
    out = {key: {**s.as_dict(), "kind": "public"} for key, s in SOURCES.items()}
    out["brand"] = await _brand_source()
    drivers = state.get("drivers")
    if isinstance(drivers, dict) and drivers.get("artifact"):
        out["model:drivers"] = {
            "id": "model:drivers",
            "name": "Driver model: gradient boosting with SHAP attributions",
            "publisher": "Resonance",
            "vintage": f"fitted {_date(drivers.get('at'))}",
            "kind": "method",
            "note": f"5-fold cross-validated R² {float(drivers.get('r2') or 0):.2f} across {drivers.get('state', '')}"
            " ZIP areas. Associations across areas, not causal effects.",
        }
    plan = (state.get("focus") or {}).get("plan") if isinstance(state.get("focus"), dict) else None
    if isinstance(plan, dict) and plan.get("artifact"):
        out["model:plan"] = {
            "id": "model:plan",
            "name": "Channel plan: response curves and a budget optimizer",
            "publisher": "Resonance",
            "vintage": f"planned {_date(plan.get('at'))}",
            "kind": "method",
            "note": "Curves fitted to the brand's rep activity and campaign data where it allowed, published "
            "benchmarks elsewhere; the budget is split at equal marginal return.",
        }
    return out


def _context(state: dict[str, Any], description: str) -> dict[str, Any]:
    return read_map_context(state, description) or {}


def build_figure(spec: FigureIn, state: dict[str, Any]) -> dict[str, Any] | str:
    """A stored figure, frozen from the conversation's state, or why it can't be drawn."""
    figure: dict[str, Any] = {"id": f"f_{uuid.uuid4().hex[:8]}", "kind": spec.kind}
    if spec.caption:
        figure["caption"] = spec.caption
    focus = state.get("focus") if isinstance(state.get("focus"), dict) else {}
    areas = [a for a in (focus or {}).get("areas") or [] if isinstance(a, dict) and a.get("zcta")]
    if spec.kind == "map":
        map_ = state.get("map") or {}
        features = (map_.get("features") or {}).get("artifact")
        if not features:
            return "map: there is no map yet (build_area_features first)"
        layer = spec.layer or "opportunity"
        user = _context(state, "resonance.map").get("weights_set_by_user")
        agent = (state.get("weights") or {}).get("values")
        weights = user if isinstance(user, dict) and user else agent if isinstance(agent, dict) else None
        figure["map"] = {
            "features": features,
            "state": map_.get("state", ""),
            "layer": layer,
            "focus": [a["zcta"] for a in areas],
            **({"weights": weights} if weights and layer == "opportunity" else {}),
        }
        figure["sources"] = MAP_SOURCES[layer]
    elif spec.kind == "drivers":
        drivers = state.get("drivers") or {}
        if not drivers.get("artifact"):
            return "drivers: the driver model hasn't been fitted in this conversation"
        figure["drivers"] = drivers["artifact"]
        figure["sources"] = FIGURE_SOURCES["drivers"]
    elif spec.kind == "plan":
        plan = (focus or {}).get("plan") or {}
        if not plan.get("artifact"):
            return "plan: there is no channel plan yet"
        user = _context(state, FOCUS).get("plan_budget_set_by_user")
        budget = float(user) if isinstance(user, int | float) and user > 0 else float(plan.get("budget") or 0)
        figure["plan"] = {"artifact": plan["artifact"], "budget": budget}
        figure["sources"] = FIGURE_SOURCES["plan"]
    elif spec.kind == "areas":
        if not areas:
            return "areas: no focus areas are approved yet"
        figure["areas"] = [
            {
                **{k: a[k] for k in ("zcta", "name", "why") if a.get(k) is not None},
                "metrics": {k: v for k, v in (a.get("metrics") or {}).items() if k in AREA_METRICS and v is not None},
            }
            for a in areas
        ]
        figure["sources"] = FIGURE_SOURCES["areas"] if state.get("drivers") else []
    elif spec.kind == "chart":
        if not spec.chart_id:
            return "chart: give chart_id (draw it with render_chart first)"
        figure["chart"] = spec.chart_id
    else:
        if not spec.stats:
            return "stats: give up to 4 stats"
        figure["stats"] = [suppress_stat(s.model_dump(exclude_none=True))[0] for s in spec.stats]
    return figure


def _sources_of(doc: dict[str, Any], available: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """The references, numbered in order: cited in the text first (as they appear), then figures' own."""
    order: list[str] = cited(doc.get("summary"))
    for section in doc.get("sections") or []:
        order += [k for k in cited(section.get("body")) if k not in order]
    for section in doc.get("sections") or []:
        for figure in section.get("figures") or []:
            order += [k for k in figure.get("sources") or [] if k not in order]
    old = {s["id"]: s for s in doc.get("sources") or [] if isinstance(s, dict) and s.get("id")}
    return [available.get(k) or old[k] for k in order if k in available or k in old]


def outline(report: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        {
            "id": s["id"],
            "heading": s["heading"],
            "figures": [f["kind"] for f in s.get("figures") or []],
            **({"edited_by": "user"} if s.get("by") == "user" else {}),
        }
        for s in report.get("doc", {}).get("sections") or []
    ]


async def _current(runtime: ManagedToolRuntime) -> dict[str, Any] | None:
    thread = _thread(runtime)
    pointer = _state(runtime).get("report") or {}
    return await app_api.report(thread, pointer.get("id")) if thread else None


# ---------------------------------------------------------------- tools


@tool
async def write_report(update: ReportUpdate, runtime: ManagedToolRuntime) -> Command:
    """Write or revise the conversation's report, the outreach focus plan: title,
    executive summary with headline numbers, and sections of markdown with
    figures (map, drivers, plan, areas, chart, stats). The user watches it
    stream onto the stage. Cite every number inline as [@source_id] (catalog
    ids such as places, acs, partd; brand for the team's data; model:drivers,
    model:plan for this conversation's models). Rewrite a section by passing
    its id; the user's own edits are kept. One call at a time: wait for each
    result before the next. Read outreach-plan-memo first."""
    name = "write_report"
    thread = _thread(runtime)
    if not thread:
        return _reply(runtime, name, error="This run has no conversation to keep a report in.")
    async with _LOCKS.setdefault(thread, asyncio.Lock()):
        return await _write(update, runtime, thread)


async def _write(update: ReportUpdate, runtime: ManagedToolRuntime, thread: str) -> Command:
    name = "write_report"
    state = _state(runtime)
    current = None if update.new_report else await _current(runtime)
    doc: dict[str, Any] = json.loads(json.dumps((current or {}).get("doc") or {}))
    available = await available_sources(state)
    known = set(available) | {s["id"] for s in doc.get("sources") or [] if isinstance(s, dict)}
    run = _run_id(runtime)
    errors: list[str] = []
    unknown: list[str] = []

    def text(value: str | None) -> str | None:
        out, missing = resolve_citations(value, known)
        unknown.extend(k for k in missing if k not in unknown)
        return out

    for key in ("subtitle", "summary"):
        value = getattr(update, key)
        if value is not None:
            doc[key] = text(value)
    if update.highlights is not None:
        doc["highlights"] = [suppress_stat(s.model_dump(exclude_none=True))[0] for s in update.highlights]

    removed = set(update.remove)
    sections: list[dict[str, Any]] = [s for s in doc.get("sections") or [] if s.get("id") not in removed]
    by_id = {s["id"]: s for s in sections}
    added, rewritten = [], []
    for spec in update.sections:
        figures = []
        for f in spec.figures:
            built = build_figure(f, state)
            if isinstance(built, str):
                errors.append(f"{spec.heading}: {built}")
            else:
                figures.append(built)
        section = {
            "id": spec.id if spec.id in by_id else f"s_{uuid.uuid4().hex[:8]}",
            "heading": spec.heading,
            "body": text(spec.body) or "",
            "figures": figures,
            "by": "agent",
            **({"run": run} if run else {}),
        }
        if spec.id in by_id:
            sections[sections.index(by_id[spec.id])] = section
            rewritten.append(section["id"])
        else:
            if spec.id:
                errors.append(f"No section {spec.id}: “{spec.heading}” was added as a new section.")
            sections.append(section)
            added.append(section["id"])
        by_id[section["id"]] = section
    if len(sections) > MAX_SECTIONS:
        errors.append(f"A report holds {MAX_SECTIONS} sections; the last {len(sections) - MAX_SECTIONS} were left out.")
        sections = sections[:MAX_SECTIONS]
    doc["sections"] = sections
    doc["sources"] = _sources_of(doc, available)
    doc["state"] = (state.get("map") or {}).get("state") or doc.get("state")
    title = update.title or (current or {}).get("title") or ""
    if not title:
        return _reply(runtime, name, error="Give the report a title on the first call.")
    if not (update.sections or removed or update.summary or update.title or update.subtitle or update.highlights):
        return _reply(runtime, name, error="Nothing to change: give sections, a summary, a title or remove.")

    saved = await app_api.save_report(
        {
            "threadId": thread,
            "id": None if update.new_report or not current else current["id"],
            "title": title,
            "doc": doc,
            "note": update.note or (f"Added {len(added)} sections" if added else "Revised the report"),
            "runId": run,
        }
    )
    result: dict[str, Any] = {
        "report": saved["id"],
        "version": saved["version"],
        "title": saved["title"],
        "sections": outline(saved),
        "references": [s["id"] for s in saved["doc"].get("sources") or []],
        "next": "The user reads it on the stage as you write. When it's done, offer the PDF and the PowerPoint "
        "deck (don't name tools).",
    }
    if unknown:
        result["dropped_citations"] = unknown
        result["citable"] = sorted(available)
    if errors:
        result["errors"] = errors
    pointer = {"id": saved["id"], "version": saved["version"], "title": saved["title"], "at": int(time.time() * 1000)}
    return _reply(runtime, name, {"report": pointer}, **result)


def as_markdown(report: dict[str, Any], limit: int = 24000) -> str:
    """The report as one markdown text with section ids, for reading back."""
    doc = report.get("doc") or {}
    lines = [f"# {report.get('title', '')}  (report {report.get('id')}, version {report.get('version')})"]
    if doc.get("subtitle"):
        lines.append(f"_{doc['subtitle']}_")
    if doc.get("highlights"):
        lines.append(
            "Highlights: "
            + "; ".join(f"{h.get('label', '')}: {h.get('value')}{h.get('unit') or ''}" for h in doc["highlights"])
        )
    lines += ["", "## Executive summary", doc.get("summary") or "(none)"]
    for s in doc.get("sections") or []:
        who = " — edited by the user" if s.get("by") == "user" else ""
        lines += ["", f"## {s.get('heading')}  [id {s.get('id')}{who}]", s.get("body") or ""]
        for f in s.get("figures") or []:
            what = f" {f['map']['layer']}" if f["kind"] == "map" else ""
            caption = f" — {f['caption']}" if f.get("caption") else ""
            lines.append(f"Figure: {f['kind']}{what}{caption}")
    lines += ["", "## References"]
    for ref in doc.get("sources") or []:
        lines.append(f"[@{ref['id']}] {ref.get('publisher', '')}, {ref.get('name', '')} ({ref.get('vintage', '')})")
    text = "\n".join(lines)
    return text if len(text) <= limit else text[:limit] + "\n…(truncated)"


@tool
async def read_report(runtime: ManagedToolRuntime) -> str:
    """Read the conversation's current report (the outreach focus plan) as the
    user has it now, their edits included: markdown with each section's id,
    figures and references."""
    try:
        report = await _current(runtime)
    except app_api.AppApiError as error:
        return json.dumps({"error": str(error)})
    if not report:
        return json.dumps({"error": "This conversation has no report yet."})
    return as_markdown(report)


@tool
async def export_report(
    runtime: ManagedToolRuntime,
    formats: list[Literal["pdf", "pptx"]] | None = None,
) -> str:
    """Export the conversation's report for the brand team: a PDF (cover,
    sections, figures, references, compliance notes) and a PowerPoint deck.
    Takes up to a minute. The chat shows download buttons: don't paste links
    or ids."""
    thread = _thread(runtime)
    pointer = _state(runtime).get("report") or {}
    try:
        report = await app_api.report(thread, pointer.get("id")) if thread else None
        if not report:
            return json.dumps({"error": "There is no report to export yet: write it first."})
        mask = bool((read_map_context(_state(runtime)) or {}).get("mask"))
        exports = await app_api.export_report(report["id"], formats or ["pdf", "pptx"], mask)
    except app_api.AppApiError as error:
        return json.dumps({"error": str(error)})
    return json.dumps(
        {
            "report": report["id"],
            "title": report["title"],
            "version": report["version"],
            "mask": mask,
            "exports": [
                {k: e.get(k) for k in ("id", "kind", "filename", "size")} | {"detail": e.get("meta", {}).get("detail")}
                for e in exports
            ],
        }
    )


REPORT_TOOLS = [write_report, read_report, export_report]
