"""Other states, in the background: the region scanner's scan and the lead's comparison.

"Also scan Florida, Georgia and Louisiana" starts one ``region-scanner`` per
state: an async subagent, which MDA builds as its own graph and runs on its own
thread, sharing the conversation's sandbox. Each calls ``scan_region``: the
state's ZIP areas from public data, scored for Opportunity under the user's
constraints, and matched to the hotspots of the conversation's driver model when
there is one. There is no brand data outside the home state, so a scan ranks
need, access and resemblance to where the brand works, not resonance. Once the
scans are in, the lead calls ``compare_regions`` for one table across states.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Annotated, Any

import numpy as np
import pandas as pd
from agent_core import sandbox
from agent_core.events import Progress
from analytics import features as F
from analytics.score import score
from compliance.constraints import drive_minutes
from compliance.suppression import suppress
from langchain_core.tools import tool
from managed_deepagents import ManagedToolRuntime
from publicdata import partd
from publicdata.catalog import SOURCES, cite
from publicdata.states import state as resolve_state

from tools.map import constrained, values
from tools.modeling import paths

#: A match to the hotspots' profile at least this close (0-100) counts as a look-alike.
LOOKALIKE_AT = 80.0
#: An estimated drive to the nearest endocrinologist longer than this is far from care.
FAR_MINUTES = 45
#: Sources a scan draws on.
SCAN_SOURCES = ["places", "acs", "partd", "partd_provider", "hpsa", "svi", "gazetteer", "zcta_county"]


def scan_paths(st: str) -> dict[str, str]:
    s = st.lower()
    return {"areas": f"{sandbox.OUT}/scan_{s}.csv", "summary": f"{sandbox.OUT}/scan_{s}.json"}


def _result(**fields: Any) -> str:
    return json.dumps(fields, default=str)


def lookalike(areas: pd.DataFrame, model: dict[str, Any]) -> pd.Series | None:
    """How closely each area matches the driver model's hotspots, 0-100 (100 = the profile itself).

    The profile is the hotspots' mean percentile per driver in the home state;
    each area's percentiles are taken within its own state, and the distance is
    weighted by each driver's share of the explanation, as in drivers.py.
    """
    profile = (model.get("hotspots") or {}).get("profile") or {}
    shares = {d["key"]: float(d.get("share") or 0) for d in model.get("drivers") or [] if "key" in d}
    keys = [k for k in profile if k in areas.columns and shares.get(k, 0) > 0]
    if not keys:
        return None
    weights = pd.Series({k: shares[k] for k in keys})
    weights /= weights.sum()
    pct = areas[keys].apply(pd.to_numeric, errors="coerce").rank(pct=True, method="average").fillna(0.5)
    distance = np.sqrt(((pct - pd.Series({k: float(profile[k]) for k in keys})) ** 2 * weights).sum(axis=1))
    return (100 * (1 - distance)).round(1)


async def _driver_model(runtime: ManagedToolRuntime, like: str) -> dict[str, Any] | None:
    files = await sandbox.backend_of(runtime).adownload_files([paths(like)["drivers_json"]])
    raw = getattr(files[0], "content", None) if files else None
    return json.loads(raw) if raw else None


def _weights(model: dict[str, Any] | None, columns: pd.Index) -> tuple[dict[str, float], str]:
    """The Opportunity weights: the driver model's when there is one, else the defaults (brand terms dropped)."""
    suggested = (model or {}).get("suggested_weights") or {}
    if suggested:
        weights = {k: float(w) for k, w in suggested.items() if k in columns and w}
        if weights:
            return weights, "the driver model's suggested weights"
    return {f.key: f.weight for f in F.FEATURES if f.key in columns and f.weight}, "the default weights"


@tool
async def scan_region(
    state: Annotated[str, "Two-letter state abbreviation to scan, e.g. FL"],
    runtime: ManagedToolRuntime,
    like: Annotated[
        str | None, "The home state whose driver model's hotspots to match (e.g. TX), if one was fitted"
    ] = None,
) -> str:
    """Scan one state's ZIP areas from public data: diabetes burden, people, access
    to endocrinologists, GLP-1 class prescribing, shortage areas and vulnerability,
    scored for Opportunity under the user's constraints and, with ``like``, matched
    to that state's resonance hotspots (look-alikes, 0-100). Writes the ranked
    areas to /workspace/out/scan_<st>.csv and a summary to scan_<st>.json, and
    returns the summary: the top areas, the look-alikes and the sources."""
    st = resolve_state(state)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Scan · {st.abbr}")

    frame, rx = await F.public_frame(st.abbr, report)
    await report("Access and class openness", 0.6, f"{len(frame):,} ZIP areas")
    frame = await asyncio.to_thread(F.access_features, frame, rx)
    areas, _ = suppress(F.area_table(frame), [c.key for c in F.COLUMNS.values() if c.count and c.key in frame])

    model = None
    if like and resolve_state(like).abbr != st.abbr:
        await report("Driver model", 0.7, f"hotspots of {resolve_state(like).abbr}")
        model = await _driver_model(runtime, resolve_state(like).abbr)

    await report("Scoring", 0.8, "Opportunity under your constraints")
    eligible, constraints = constrained(areas)
    weights, weighed_by = _weights(model, eligible.columns)
    transforms = {f.key: f.transform for f in F.FEATURES}
    _, pct = await asyncio.to_thread(score, {k: values(eligible[k]) for k in weights}, weights, transforms)
    ranked = eligible.assign(opportunity_pct=np.round(pct, 1))
    match = lookalike(ranked, model) if model else None
    if match is not None:
        ranked = ranked.assign(lookalike=match)
    ranked = ranked.sort_values("opportunity_pct", ascending=False)

    prescribers = await asyncio.to_thread(partd.by_prescriber, rx)
    keep = [
        "zcta",
        "county_name",
        "opportunity_pct",
        "lookalike",
        "diabetes_pct",
        "diabetic_adults",
        "nearest_endo_mi",
        "class_openness",
    ]
    top = json.loads(ranked[[k for k in keep if k in ranked]].head(8).to_json(orient="records"))
    adults = pd.to_numeric(areas["diabetic_adults"], errors="coerce")
    summary: dict[str, Any] = {
        "state": st.abbr,
        "state_name": st.name,
        "areas": len(areas),
        "areas_scored": len(ranked),
        "diabetic_adults": int(adults.sum()),
        "glp1_prescribers": len(prescribers),
        # The same drive estimate as the user's access rules, so the counts agree.
        "far_from_endo_areas": int(
            sum((m or 0) > FAR_MINUTES for m in map(drive_minutes, values(areas["nearest_endo_mi"])))
        ),
        "far_from_endo_rule": f"estimated drive to the nearest endocrinologist over {FAR_MINUTES} min, all areas",
        "high_opportunity_areas": int((ranked["opportunity_pct"] >= 90).sum()),
        "weighed_by": weighed_by,
        "weights": weights,
        "constraints": constraints,
        "top_opportunity": top,
        "sources": [SOURCES[s].cite() for s in SCAN_SOURCES],
    }
    if match is not None:
        close = ranked[ranked["lookalike"] >= LOOKALIKE_AT]
        summary["lookalikes"] = {
            "like": resolve_state(like).abbr,
            "rule": f"match ≥ {LOOKALIKE_AT:.0f} to the hotspot profile (driver percentiles within each state)",
            "count": len(close),
            "diabetic_adults": int(pd.to_numeric(close["diabetic_adults"], errors="coerce").sum()),
            "top": json.loads(
                close.sort_values("lookalike", ascending=False)[[k for k in keep if k in close]]
                .head(5)
                .to_json(orient="records")
            ),
        }
    files = scan_paths(st.abbr)
    await report("Writing to the sandbox", 0.95, "/workspace/out/")
    await sandbox.upload(
        runtime,
        [
            (files["areas"], ranked.to_csv(index=False).encode()),
            (files["summary"], json.dumps(summary, default=str, indent=1).encode()),
        ],
    )
    await report.done(f"{len(ranked):,} areas · top {top[0]['zcta'] if top else '—'}")
    return _result(**summary, files=list(files.values()), seconds=round(time.monotonic() - started, 1))


async def _summary(runtime: ManagedToolRuntime, st: str) -> dict[str, Any] | None:
    files = await sandbox.backend_of(runtime).adownload_files([scan_paths(st)["summary"]])
    raw = getattr(files[0], "content", None) if files else None
    return json.loads(raw) if raw else None


@tool
async def compare_regions(
    states: Annotated[list[str], "The scanned states to compare, e.g. ['FL', 'GA', 'LA']"],
    runtime: ManagedToolRuntime,
) -> str:
    """One table across the states the region scanner has scanned (from their
    /workspace/out/scan_<st>.json): areas, diabetic adults, high-opportunity
    areas, look-alikes, areas over 45 minutes from an endocrinologist, GLP-1
    prescribers and the top area. Writes it to /workspace/out/region_comparison.csv (chart it with
    render_chart) and returns it with the states not scanned yet."""
    rows: list[dict[str, Any]] = []
    missing: list[str] = []
    for raw in states:
        st = resolve_state(raw).abbr
        summary = await _summary(runtime, st)
        if not summary:
            missing.append(st)
            continue
        look = summary.get("lookalikes") or {}
        top = (summary.get("top_opportunity") or [{}])[0]
        rows.append(
            {
                "state": st,
                "areas": summary["areas"],
                "diabetic_adults": summary["diabetic_adults"],
                "high_opportunity_areas": summary["high_opportunity_areas"],
                "lookalike_areas": look.get("count"),
                "lookalike_diabetic_adults": look.get("diabetic_adults"),
                "far_from_endo_areas": summary["far_from_endo_areas"],
                "glp1_prescribers": summary["glp1_prescribers"],
                "top_zcta": top.get("zcta"),
                "top_county": top.get("county_name"),
            }
        )
    table = pd.DataFrame(rows)
    path = f"{sandbox.OUT}/region_comparison.csv"
    if rows:
        await sandbox.upload(runtime, [(path, table.to_csv(index=False).encode())])
    return _result(
        comparison=rows,
        file=path if rows else None,
        not_scanned=missing,
        sources=cite(*SCAN_SOURCES),
        note="Need, access and resemblance only: there is no brand data outside the home state.",
    )


REGION_TOOLS = [compare_regions]
