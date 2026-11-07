"""Modeling tools: why the brand resonates, where else to focus, what outreach buys there.

- ``fit_driver_model`` runs the driver model (trusted/drivers.py) in the
  sandbox, streamed to the Console: gradient boosting + SHAP on the map's area
  table. It publishes each area's expected resonance, untapped potential and
  look-alike score as map layers, and moves the Opportunity weights to the
  drivers (the sliders animate; the user can move them again).
- ``propose_focus_areas`` waits for the user (``interrupt_on``): the Focus
  board shows the proposed areas and prescribers next to their data, the user
  drops any and approves. Approved areas go into the ``focus`` state key.
- ``plan_channels`` fits response curves for the approved areas
  (trusted/channels.py), splits the budget across channels and areas for the
  most new patients (analytics/optimizer.py; the browser re-splits as the
  budget slider moves), and flags saturation and overlap.
- ``export_target_list`` writes the prescriber target list as an XLSX the user
  downloads from the chat (and finds in the Workspace).

Rows stay out of the model: the tools return summaries, the browser fetches
artifacts by id.
"""

from __future__ import annotations

import asyncio
import io
import json
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

import numpy as np
import pandas as pd
from agent_core import app_api, sandbox
from agent_core.events import Progress
from analytics import features as F
from analytics.optimizer import Curve, allocate
from compliance.suppression import SMALL_CELL
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.types import Command
from managed_deepagents import ManagedToolRuntime
from middleware.app_context import read_map_context
from publicdata import markets
from publicdata.catalog import cite
from publicdata.states import state as resolve_state
from pydantic import BaseModel, Field

from tools.map import BrandRx, _approved_table, _mapped, _require, constrained, zip5

TRUSTED = Path(__file__).resolve().parents[1] / "trusted"
SANDBOX_SCRIPTS = f"{sandbox.SCRIPTS}/resonance"

#: Tools here write sandbox files: the workspace middleware re-lists after them.
MODEL_WRITING_TOOLS = {"fit_driver_model", "plan_channels", "export_target_list"}

#: Default floor for the optimizer: past one new patient per $100k, hold money back.
MIN_RETURN_PER_100K = 1.0


def _result(**fields: Any) -> str:
    return json.dumps(fields, default=str)


def _message(runtime: ManagedToolRuntime, name: str, **fields: Any) -> ToolMessage:
    return ToolMessage(content=_result(**fields), tool_call_id=runtime.tool_call_id or "", name=name)


def _error(runtime: ManagedToolRuntime, name: str, error: str, **fields: Any) -> Command:
    return Command(update={"messages": [_message(runtime, name, error=error, **fields)]})


def _thread(runtime: ManagedToolRuntime) -> str | None:
    return getattr(getattr(runtime, "thread", None), "id", None)


def _now() -> int:
    return int(time.time() * 1000)


def paths(st: str) -> dict[str, str]:
    s = st.lower()
    return {
        "areas": f"{sandbox.OUT}/area_features_{s}.csv",
        "prescribers": f"{sandbox.OUT}/prescribers_{s}.csv",
        "drivers_json": f"{sandbox.OUT}/drivers_{s}.json",
        "drivers_csv": f"{sandbox.OUT}/drivers_by_zcta_{s}.csv",
        "plan_inputs": f"{sandbox.ROOT}/data/brand/plan_{s}",
        "plan_json": f"{sandbox.OUT}/channel_plan_{s}.json",
        "targets": f"{sandbox.OUT}/target_list_{s}.xlsx",
    }


async def _download(runtime: ManagedToolRuntime, path: str) -> bytes | None:
    files = await sandbox.backend_of(runtime).adownload_files([path])
    return getattr(files[0], "content", None) if files else None


async def _csv(runtime: ManagedToolRuntime, path: str, **kw: Any) -> pd.DataFrame | None:
    raw = await _download(runtime, path)
    if not raw:
        return None
    return await asyncio.to_thread(pd.read_csv, io.BytesIO(raw), **kw)


async def _run_trusted(runtime: ManagedToolRuntime, script: str, args: list[str], label: str, timeout: int = 240):
    target = f"{SANDBOX_SCRIPTS}/{script}"
    source = await asyncio.to_thread((TRUSTED / script).read_bytes)
    await sandbox.upload(runtime, [(target, source)])
    return await sandbox.run(
        runtime, sandbox.python(target, *args), call_id=runtime.tool_call_id, label=label, timeout=timeout
    )


def _map_state(runtime: ManagedToolRuntime) -> str | None:
    state = getattr(runtime, "state", None) or {}
    return ((state.get("map") or {}) if isinstance(state, dict) else {}).get("state")


def _focus(runtime: ManagedToolRuntime) -> dict[str, Any] | None:
    state = getattr(runtime, "state", None) or {}
    focus = state.get("focus") if isinstance(state, dict) else None
    return focus if isinstance(focus, dict) and focus.get("areas") else None


def _proposed(runtime: ManagedToolRuntime) -> dict[str, Any] | None:
    """The model's own arguments for this call, before the user edited them on the board."""
    state = getattr(runtime, "state", None) or {}
    for message in reversed(state.get("messages") or [] if isinstance(state, dict) else []):
        for call in getattr(message, "tool_calls", None) or []:
            if call.get("id") == runtime.tool_call_id:
                return call.get("args") or {}
    return None


def _masked(runtime: ManagedToolRuntime) -> bool:
    context = read_map_context(getattr(runtime, "state", None) or {})
    return bool(context and context.get("mask"))


# ---------------------------------------------------------------- the driver model


@tool
async def fit_driver_model(
    state: Annotated[str, "Two-letter state abbreviation, e.g. TX (the map must be built with brand data)"],
    runtime: ManagedToolRuntime,
) -> Command:
    """Explain where the brand resonates: fit the driver model (gradient boosting +
    SHAP, cross-validated) on the map's ZIP areas in the sandbox, streamed to the
    Console. Publishes three layers (untapped potential: the NBRx a year an area's
    drivers predict beyond what the brand gets; expected resonance; look-alike to
    the hotspots), moves the Opportunity weights to the drivers, and returns the
    drivers with their direction and size, the fit, and the top untapped areas.
    Needs build_area_features with the brand's data first. Associations, not causes."""
    st = resolve_state(state).abbr
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Driver model · {st}")
    p = paths(st)
    await report("Fitting in the sandbox", 0.1, "gradient boosting + SHAP")
    run = await _run_trusted(
        runtime, "drivers.py", [p["areas"], p["drivers_json"], p["drivers_csv"]], f"driver model {st}"
    )
    if not run.ok:
        why = run.stderr.strip().splitlines()[-1] if run.stderr.strip() else f"exit {run.exit_code}"
        return _error(runtime, "fit_driver_model", f"The driver model didn't run: {why}")

    await report("Reading the results", 0.75)
    summary = json.loads(await _download(runtime, p["drivers_json"]) or b"{}")
    per_area = await _csv(runtime, p["drivers_csv"], dtype={"zcta": str})
    if per_area is None or not summary:
        return _error(runtime, "fit_driver_model", "The driver model wrote no results.")

    await report("Publishing", 0.85, "layers and weights")
    columns = [
        {"key": "expected_index", "label": "Expected resonance", "unit": "state = 100"},
        {"key": "gap_index", "label": "Expected − actual", "unit": "index points"},
        {"key": "expected_nbrx", "label": "Expected NBRx", "unit": "NBRx"},
        {"key": "untapped_nbrx", "label": "Untapped potential", "unit": "NBRx"},
        {"key": "lookalike_pct", "label": "Look-alike to hotspots", "unit": "percentile"},
    ]
    published = per_area.drop(columns=["fitted"]).astype({"zcta": str})
    artifact = await app_api.publish_artifact(
        "drivers",
        f"Driver model · {st}",
        {
            "state": st,
            "key": "zcta",
            "columns": columns,
            "summary": {k: v for k, v in summary.items() if k != "top_untapped"},
            "sources": cite("places", "acs", "partd", "partd_provider", "hpsa", "svi"),
            "from": {"path": p["drivers_csv"], "call": runtime.tool_call_id, "script": f"{SANDBOX_SCRIPTS}/drivers.py"},
        },
        json.loads(published.to_json(orient="split", index=False)),
        _thread(runtime),
    )
    now = _now()
    layers = [
        {
            "id": "untapped",
            "kind": "area",
            "artifact": artifact["id"],
            "column": "untapped_nbrx",
            "title": "Untapped potential",
            "description": "New patients a year the area's drivers predict beyond what the brand gets there "
            "(driver model; an estimate).",
            "ramp": "sequential",
            "unit": "NBRx",
            "visible": True,
        },
        {
            "id": "expected",
            "kind": "area",
            "artifact": artifact["id"],
            "column": "expected_index",
            "title": "Expected resonance",
            "description": "The resonance index the drivers predict (state = 100).",
            "ramp": "diverging",
            "midpoint": 100,
            "unit": "index",
            "visible": False,
        },
        {
            "id": "lookalike",
            "kind": "area",
            "artifact": artifact["id"],
            "column": "lookalike_pct",
            "title": "Look-alike to hotspots",
            "description": "How closely the area's drivers match the top-resonating areas (percentile).",
            "ramp": "sequential",
            "unit": "percentile",
            "visible": False,
        },
    ]
    weights = {
        "values": summary["suggested_weights"],
        "source": "model",
        "rationale": summary["rationale"],
        "at": now,
    }
    drivers = summary["drivers"]
    await report.done(f"R² {summary['r2_cv']:.2f} · {summary['n_fitted']:,} areas")
    message = _message(
        runtime,
        "fit_driver_model",
        drivers_artifact=artifact["id"],
        fit={
            "r2_cv": summary["r2_cv"],
            "r2_cv_linear": summary["r2_cv_linear"],
            "areas_fitted": summary["n_fitted"],
            "areas": summary["n_areas"],
        },
        drivers=[
            {k: d[k] for k in ("label", "share", "strength", "direction", "per_sd_pct")}
            for d in drivers
            if d["strength"] != "none"
        ],
        not_drivers=[d["label"] for d in drivers if d["strength"] == "none"],
        hotspots=summary["hotspots"]["rule"],
        untapped_total_nbrx=summary["untapped_total"],
        top_untapped=summary["top_untapped"][:8],
        weights_proposed=summary["suggested_weights"],
        layers=[layer["id"] for layer in layers],
        files=[p["drivers_json"], p["drivers_csv"]],
        caveat="Associations across areas, not causal effects.",
        seconds=round(time.monotonic() - started, 1),
    )
    update = {
        "map": {"layers": layers, "view": {"layer": "untapped", "at": now}},
        "weights": weights,
        "drivers": {"artifact": artifact["id"], "state": st, "r2": summary["r2_cv"], "at": now},
        "messages": [message],
    }
    return Command(update=update)


# ---------------------------------------------------------------- focus areas


class FocusArea(BaseModel):
    zcta: str = Field(description="5-digit ZCTA")
    name: str = Field(description="Short place label, e.g. 'New Braunfels'", max_length=60)
    why: str = Field(description="One or two sentences: the evidence for focusing here", max_length=400)


class FocusPrescriber(BaseModel):
    npi: str = Field(description="The prescriber's NPI (from the prescribers file)")
    zcta: str = Field(description="The focus area they serve")
    why: str = Field(description="Why them, in a few words (e.g. 'high class volume, no brand Rx')", max_length=200)


class FocusProposal(BaseModel):
    title: str = Field(description="e.g. 'Texas: six whitespace areas'", max_length=80)
    summary: str = Field(description="Two or three sentences: how these were chosen", max_length=800)
    areas: list[FocusArea] = Field(min_length=1, max_length=12)
    prescribers: list[FocusPrescriber] = Field(default_factory=list, max_length=60)


def _area_facts(areas: pd.DataFrame | None, drivers: pd.DataFrame | None) -> pd.DataFrame:
    if areas is None:
        return pd.DataFrame(columns=["zcta"])
    keep = [
        c
        for c in ("zcta", "county_name", "diabetic_adults", "resonance_index", "brand_nbrx", "lat", "lon")
        if c in areas
    ]
    facts = areas[keep].copy()
    if drivers is not None:
        extra = [c for c in ("expected_index", "untapped_nbrx", "lookalike_pct") if c in drivers]
        facts = facts.merge(drivers[["zcta", *extra]], on="zcta", how="left")
    return facts.set_index("zcta")


def _clean(value: Any) -> Any:
    if value is None or (isinstance(value, float) and np.isnan(value)) or value is pd.NA:
        return None
    if isinstance(value, np.generic):
        return value.item()
    return value


@tool
async def propose_focus_areas(proposal: FocusProposal, runtime: ManagedToolRuntime) -> Command:
    """Propose the focus areas (and the prescribers to reach there) for the user to
    approve on the Focus board, next to each area's data. The user can drop areas
    or prescribers before approving, or reject with a reason: what you receive is
    their decision, and approved areas become the plan's focus (shown on the map).
    Choose from the data (untapped potential, look-alike, opportunity) and within
    the user's constraints; prescribers from the prescribers file (high class
    volume, low brand share)."""
    st = _map_state(runtime) or "TX"
    p = paths(st)
    areas = await _csv(runtime, p["areas"], dtype={"zcta": str})
    drivers = await _csv(runtime, p["drivers_csv"], dtype={"zcta": str})
    points = await _csv(runtime, p["prescribers"], dtype={"npi": str, "zip5": str})
    facts = _area_facts(areas, drivers)
    unknown = [a.zcta for a in proposal.areas if not facts.empty and a.zcta.zfill(5) not in facts.index]

    focus_areas = []
    for a in proposal.areas:
        z = a.zcta.zfill(5)
        if z in unknown:
            continue
        row = facts.loc[z] if z in facts.index else None
        metrics = {k: _clean(row[k]) for k in row.index if k not in ("lat", "lon")} if row is not None else {}
        focus_areas.append({"zcta": z, "name": a.name, "why": a.why, **({"metrics": metrics} if metrics else {})})
    kept = {a["zcta"] for a in focus_areas}

    who = points.set_index("npi") if points is not None else None
    focus_prescribers = []
    for r in proposal.prescribers:
        if r.zcta.zfill(5) not in kept:
            continue
        facts_r: dict[str, Any] = {}
        if who is not None and r.npi in who.index:
            row = who.loc[r.npi]
            row = row.iloc[0] if isinstance(row, pd.DataFrame) else row
            keys = ("name", "specialty", "city", "zip5", "class_claims", "brand_rx", "brand_share")
            facts_r = {k: _clean(row[k]) for k in keys if k in row.index}
        focus_prescribers.append({"npi": r.npi, "zcta": r.zcta.zfill(5), "why": r.why, **facts_r})

    # What the user dropped on the Focus board: the model's call against what ran.
    original = (_proposed(runtime) or {}).get("proposal") or {}
    names = {a.get("zcta"): a.get("name") for a in original.get("areas") or [] if isinstance(a, dict)}
    # The user's hard constraints still apply: say if an approved area breaks one.
    ruled_out: list[str] = []
    if areas is not None:
        allowed, applied = constrained(areas)
        if applied:
            ruled_out = sorted(kept - set(allowed["zcta"].astype(str).str.zfill(5)))

    left_out = kept | {z.zfill(5) for z in unknown}
    dropped_areas = [f"{z} {names[z]}".strip() for z in names if z and z.zfill(5) not in left_out]
    approved_npis = {r["npi"] for r in focus_prescribers}
    dropped_prescribers = [
        r.get("npi")
        for r in original.get("prescribers") or []
        if isinstance(r, dict) and r.get("npi") not in approved_npis and (r.get("zcta") or "").zfill(5) in kept
    ]

    now = _now()
    focus = {
        "status": "approved",
        "state": st,
        "title": proposal.title,
        "summary": proposal.summary,
        "areas": focus_areas,
        "prescribers": focus_prescribers,
        "at": now,
        "plan": None,
    }
    await app_api.audit(
        "focus.decision",
        proposal.title,
        {
            "areas": [a["zcta"] for a in focus_areas],
            "prescribers": len(focus_prescribers),
            "threadId": _thread(runtime),
        },
    )
    message = _message(
        runtime,
        "propose_focus_areas",
        approved=True,
        areas=[f"{a['zcta']} {a['name']}" for a in focus_areas],
        prescribers=len(focus_prescribers),
        dropped_by_user=(
            {"areas": dropped_areas, "prescribers": dropped_prescribers}
            if dropped_areas or dropped_prescribers
            else None
        ),
        dropped_unknown_areas=unknown or None,
        ruled_out_by_constraints=ruled_out or None,
        next="Offer a channel plan with a budget, and the prescriber target list (don't name tools).",
    )
    view = {"zctas": sorted(kept), "label": proposal.title, "at": now}
    return Command(update={"focus": focus, "map": {"view": view}, "messages": [message]})


# ---------------------------------------------------------------- channel plan


class RepActivity(BaseModel):
    dataset_id: str = Field(description="Data-room id of the brand's activity by prescriber and quarter")
    brand_metric: str = "brand_rx"
    class_metric: str = "class_rx"
    calls_metric: str = "rep_calls"


class Campaign(BaseModel):
    dataset_id: str = Field(description="Data-room id of the DTC/digital campaign by market and week")
    spend_metric: str = "spend_usd"


class HubData(BaseModel):
    dataset_id: str = Field(description="Data-room id of hub services by ZIP3 (approvals and starts)")
    approvals_metric: str = "pa_approvals"
    starts_metric: str = "starts"


async def rep_table(spec: RepActivity) -> pd.DataFrame:
    frame, dataset = await _approved_table(spec.dataset_id)
    npi = _require(frame, _mapped(dataset, "entity", ("npi",), ("npi",)), "NPI", dataset)
    when = _require(frame, _mapped(dataset, "time", ("quarter", "month", "week"), ("quarter",)), "period", dataset)
    out = pd.DataFrame(
        {
            "npi": pd.to_numeric(frame[npi], errors="coerce").astype("Int64").astype(str),
            "quarter": frame[when].astype(str),
        }
    )
    for name, column in (
        ("brand_rx", spec.brand_metric),
        ("class_rx", spec.class_metric),
        ("rep_calls", spec.calls_metric),
    ):
        out[name] = pd.to_numeric(frame[_require(frame, column, name, dataset)], errors="coerce")
    return out


async def campaign_table(spec: Campaign) -> pd.DataFrame:
    frame, dataset = await _approved_table(spec.dataset_id)
    market = _require(frame, _mapped(dataset, "geography", ("dma",), ("dma", "market")), "market", dataset)
    when = _require(frame, _mapped(dataset, "time", ("week",), ("week_start", "week")), "week", dataset)
    return pd.DataFrame(
        {
            "dma": frame[market].astype(str),
            "week_start": pd.to_datetime(frame[when]).dt.strftime("%Y-%m-%d"),
            "spend_usd": pd.to_numeric(frame[_require(frame, spec.spend_metric, "spend", dataset)], errors="coerce"),
        }
    )


async def hub_table(spec: HubData) -> pd.DataFrame:
    frame, dataset = await _approved_table(spec.dataset_id)
    geo = _require(frame, _mapped(dataset, "geography", ("zip3",), ("zip3",)), "ZIP3", dataset)
    g = pd.DataFrame(
        {
            "zip3": frame[geo].astype(str).str.extract(r"(\d+)", expand=False).str.zfill(3),
            "approvals": pd.to_numeric(frame[_require(frame, spec.approvals_metric, "approvals", dataset)]),
            "starts": pd.to_numeric(frame[_require(frame, spec.starts_metric, "starts", dataset)]),
        }
    )
    return g.groupby("zip3", as_index=False).sum()


async def weekly_by_market(spec: BrandRx, areas: pd.DataFrame, st: str) -> tuple[pd.DataFrame, float | None]:
    """The brand's weekly NBRx by market, and its NBRx per TRx (when the file has TRx)."""
    frame, dataset = await _approved_table(spec.dataset_id)
    geo = _require(frame, _mapped(dataset, "geography", ("zip5", "zip", "zcta"), ("zip5", "zcta")), "ZIP", dataset)
    when = _require(frame, _mapped(dataset, "time", ("week", "date"), ("week_start", "week")), "week", dataset)
    metric = _require(frame, spec.metric, "metric", dataset)
    dma = markets.assign(st, areas["lat"], areas["lon"])
    by_zip = pd.Series(dma, index=areas["zcta"]) if dma is not None else pd.Series(dtype=str)
    w = pd.DataFrame(
        {
            "dma": zip5(frame[geo]).map(by_zip),
            "week_start": pd.to_datetime(frame[when]).dt.strftime("%Y-%m-%d"),
            "nbrx": pd.to_numeric(frame[metric], errors="coerce"),
        }
    ).dropna(subset=["dma"])
    trx = next((c for c in frame.columns if str(c).lower() == "trx"), None)
    ratio = None
    if trx:
        total = pd.to_numeric(frame[trx], errors="coerce").sum()
        ratio = float(pd.to_numeric(frame[metric], errors="coerce").sum() / total) if total else None
    return w.groupby(["dma", "week_start"], as_index=False)["nbrx"].sum(), ratio


def focus_inputs(focus: dict[str, Any], areas: pd.DataFrame, drivers: pd.DataFrame | None, st: str) -> pd.DataFrame:
    """One row per focus area with what the channel curves are sized by."""
    a = areas.copy()
    dma = markets.assign(st, a["lat"], a["lon"])
    a["dma"] = dma if dma is not None else None
    if dma is not None:
        a["dma_adults"] = a.groupby("dma")["adults"].transform("sum")
    else:
        a["dma_adults"] = np.nan
    if drivers is not None and "expected_nbrx" in drivers:
        a = a.merge(drivers[["zcta", "expected_nbrx"]], on="zcta", how="left")
    else:
        a["expected_nbrx"] = np.nan
    actual = pd.to_numeric(a.get("brand_nbrx"), errors="coerce").fillna(SMALL_CELL - 1)
    a["potential_nbrx"] = np.fmax(pd.to_numeric(a["expected_nbrx"], errors="coerce"), actual)
    names = {x["zcta"]: x.get("name") or x["zcta"] for x in focus["areas"]}
    out = a[a["zcta"].isin(names)].copy()
    out["name"] = out["zcta"].map(names)
    out["zip3"] = out["zcta"].str[:3]
    keep = [
        "zcta", "name", "lat", "lon", "adults", "diabetic_adults", "diabetes_pct", "spanish_at_home_pct",
        "potential_nbrx", "dma", "dma_adults", "zip3",
    ]  # fmt: skip
    return out[[c for c in keep if c in out]]


def summarize_plan(plan: dict[str, Any], budget: float, min_return: float) -> dict[str, Any]:
    """The plan at ``budget``: spend and NBRx per area and channel, totals and warnings."""
    curves = plan["curves"]
    result = allocate([Curve(c["ceiling"], c["scale"]) for c in curves], budget, min_return)
    by_area: dict[str, dict[str, Any]] = {}
    by_channel: dict[str, dict[str, float]] = {}
    for c, s, n in zip(curves, result.spend, result.nbrx, strict=True):
        area = by_area.setdefault(c["zcta"], {"spend": 0.0, "nbrx": 0.0, "channels": {}})
        area["spend"] += s
        area["nbrx"] += n
        if s >= 1:
            area["channels"][c["channel"]] = {"spend": round(s, -2), "nbrx": round(n, 1)}
        channel = by_channel.setdefault(c["channel"], {"spend": 0.0, "nbrx": 0.0})
        channel["spend"] += s
        channel["nbrx"] += n
    names = {a["zcta"]: a["name"] for a in plan["areas"]}
    warnings = [f"{names.get(a['zcta'], a['zcta'])}: {n}" for a in plan["areas"] for n in a["notes"]]
    return {
        "budget": budget,
        "spent": round(result.spent, -2),
        "held_back": round(result.held_back, -2),
        "new_patients_a_year": round(result.total_nbrx, 1),
        "cost_per_new_patient": round(result.spent / result.total_nbrx) if result.total_nbrx else None,
        "marginal_per_100k": round(result.marginal * 1e5, 2),
        "by_channel": {
            k: {"spend": round(v["spend"], -2), "nbrx": round(v["nbrx"], 1)}
            for k, v in sorted(by_channel.items(), key=lambda kv: -kv[1]["spend"])
        },
        "by_area": {
            f"{z} {names.get(z, '')}".strip(): {
                "spend": round(v["spend"], -2),
                "nbrx": round(v["nbrx"], 1),
                "channels": v["channels"],
            }
            for z, v in by_area.items()
        },
        "warnings": warnings,
    }


@tool
async def plan_channels(
    budget_usd: Annotated[float, "Annual outreach budget to split, in USD (e.g. 750000)"],
    runtime: ManagedToolRuntime,
    hcp: RepActivity | None = None,
    campaign: Campaign | None = None,
    brand: BrandRx | None = None,
    hub: HubData | None = None,
    min_return_per_100k: Annotated[
        float, "Hold money back once an extra $100k buys fewer new patients than this"
    ] = MIN_RETURN_PER_100K,
) -> Command:
    """Plan the channel mix for the approved focus areas: response curves per channel
    and area (rep & peer education and geo-targeted digital fitted to the brand's
    history; screening events, pharmacy partnerships, copay awareness and bilingual
    materials from benchmarks), the budget split for the most new patients a year,
    and saturation and overlap warnings. The Focus board shows the plan with a
    budget slider the user moves. Pass the data-room ids of the brand's activity
    by prescriber (`hcp`), campaign (`campaign`), weekly NBRx (`brand`) and hub
    data (`hub`) to fit what they support. Needs approved focus areas."""
    focus = _focus(runtime)
    if not focus:
        return _error(runtime, "plan_channels", "No approved focus areas: propose_focus_areas first.")
    st = focus.get("state") or _map_state(runtime) or "TX"
    p = paths(st)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Channel plan · {st}")

    await report("Gathering inputs", 0.05, "focus areas and brand data")
    areas = await _csv(runtime, p["areas"], dtype={"zcta": str})
    if areas is None:
        return _error(runtime, "plan_channels", f"No area table at {p['areas']}: build the map first.")
    drivers = await _csv(runtime, p["drivers_csv"], dtype={"zcta": str})
    inputs = focus_inputs(focus, areas, drivers, st)
    adults = pd.to_numeric(areas["adults"], errors="coerce")
    config: dict[str, Any] = {
        "state": st,
        "state_diabetes_pct": float(
            np.average(areas["diabetes_pct"].fillna(areas["diabetes_pct"].median()), weights=adults.fillna(0))
        ),
        "brand_share_of_class": 0.08,
        "nbrx_per_trx": 0.3,
        "files": {"prescribers": p["prescribers"]},
    }
    files: dict[str, pd.DataFrame] = {"focus.csv": inputs}
    if hcp:
        activity = await rep_table(hcp)
        files["hcp.csv"] = activity
        config["brand_share_of_class"] = float(activity["brand_rx"].sum() / max(activity["class_rx"].sum(), 1))
    if campaign:
        files["dtc.csv"] = await campaign_table(campaign)
    if brand:
        files["nbrx_dma.csv"], ratio = await weekly_by_market(brand, areas, st)
        if ratio:
            config["nbrx_per_trx"] = ratio
    if hub:
        files["hub.csv"] = await hub_table(hub)

    payload = [(f"{p['plan_inputs']}/{name}", frame.to_csv(index=False).encode()) for name, frame in files.items()]
    payload.append((f"{p['plan_inputs']}/config.json", json.dumps(config).encode()))
    await sandbox.upload(runtime, payload)

    await report("Fitting response curves", 0.3, "in the sandbox")
    run = await _run_trusted(runtime, "channels.py", [p["plan_inputs"], p["plan_json"]], f"channel plan {st}")
    if not run.ok:
        why = run.stderr.strip().splitlines()[-1] if run.stderr.strip() else f"exit {run.exit_code}"
        return _error(runtime, "plan_channels", f"The channel plan didn't run: {why}")
    plan = json.loads(await _download(runtime, p["plan_json"]) or b"{}")

    await report("Splitting the budget", 0.8)
    min_return = max(min_return_per_100k, 0.0) / 1e5
    summary = summarize_plan(plan, budget_usd, min_return)
    curves = plan["curves"]
    artifact = await app_api.publish_artifact(
        "plan",
        f"Channel plan · {focus.get('title') or st}",
        {
            "state": st,
            "channels": plan["channels"],
            "fits": plan["fits"],
            "areas": plan["areas"],
            "assumptions": plan["assumptions"],
            "shared_prescribers": plan["shared_prescribers"],
            "state_abandonment": plan["state_abandonment"],
            "budget": budget_usd,
            "min_return": min_return,
            "from": {"path": p["plan_json"], "call": runtime.tool_call_id, "script": f"{SANDBOX_SCRIPTS}/channels.py"},
        },
        {
            "columns": ["id", "zcta", "channel", "ceiling", "scale", "basis", "why"],
            "data": [[c[k] for k in ("id", "zcta", "channel", "ceiling", "scale", "basis", "why")] for c in curves],
        },
        _thread(runtime),
    )
    await report.done(f"{summary['new_patients_a_year']:.0f} NBRx a year for ${summary['spent']:,.0f}")
    message = _message(
        runtime,
        "plan_channels",
        plan_artifact=artifact["id"],
        fits={
            "rep": {k: plan["fits"]["rep"].get(k) for k in ("gamma", "se", "n")},
            "digital": {k: (plan["fits"]["digital"] or {}).get(k) for k in ("beta", "se", "markets", "weeks")}
            if plan["fits"]["digital"]
            else "benchmark (no campaign data)",
        },
        plan=summary,
        assumed_channels=sorted({c["channel"] for c in curves if c["basis"] == "assumed"}),
        files=[p["plan_json"]],
        note="The Focus board re-splits the budget as the user moves its slider; the plan's numbers are estimates.",
        seconds=round(time.monotonic() - started, 1),
    )
    plan_ref = {"artifact": artifact["id"], "budget": budget_usd, "at": _now()}
    return Command(update={"focus": {"plan": plan_ref}, "messages": [message]})


# ---------------------------------------------------------------- target list

SPECIALTY_AFFINITY = {"Endocrinology": 1.6, "Internal Medicine": 1.0, "Family Practice": 1.0, "Family Medicine": 1.0}


def target_list(
    focus: dict[str, Any],
    points: pd.DataFrame,
    areas: pd.DataFrame,
    calls: pd.Series | None = None,
    radius_mi: float = 10.0,
) -> pd.DataFrame:
    """Prescribers serving the focus areas, approved targets first, then by headroom."""
    centers = areas[areas["zcta"].isin([a["zcta"] for a in focus["areas"]])][["zcta", "lat", "lon"]]
    pts = points.dropna(subset=["lat", "lon"]).copy()
    d = F.miles(pts["lat"].to_numpy(), pts["lon"].to_numpy(), centers["lat"].to_numpy(), centers["lon"].to_numpy())
    pts["focus_zcta"] = np.where(d.min(axis=1) <= radius_mi, centers["zcta"].to_numpy()[d.argmin(axis=1)], None)
    pts["miles"] = d.min(axis=1).round(1)
    pts = pts[pts["focus_zcta"].notna()].copy()
    approved = {r["npi"]: r.get("why") for r in focus.get("prescribers") or []}
    names = {a["zcta"]: a.get("name") or a["zcta"] for a in focus["areas"]}

    share = pd.to_numeric(pts["brand_share"], errors="coerce") if "brand_share" in pts else pd.Series(np.nan, pts.index)
    claims = pd.to_numeric(pts["class_claims"], errors="coerce").fillna(0)
    affinity = pts["specialty"].map(SPECIALTY_AFFINITY).fillna(0.75)
    pts["rep_calls_per_quarter"] = pts["npi"].map(calls).round(1) if calls is not None else np.nan
    # Prescribers reps already call often have answered: they rank lower.
    coverage = 1 / (1 + pts["rep_calls_per_quarter"].fillna(0) / 4)
    pts["headroom"] = claims * (1 - share.fillna(0).clip(0, 1)) * affinity * coverage
    pts["approved"] = pts["npi"].isin(approved)
    pts = pts.sort_values(["approved", "headroom"], ascending=[False, False]).reset_index(drop=True)

    def action(r: pd.Series) -> str:
        c = r["rep_calls_per_quarter"]
        if pd.notna(c) and c >= 4:
            return "Well covered by reps: a peer program, not more calls"
        if r["specialty"] == "Endocrinology":
            return "Peer education: speaker program or endo-to-PCP referral"
        s = r.get("brand_share")
        if r["class_claims"] >= 100 and (pd.isna(s) or s < 0.05):
            return "Priority detail: high class volume, little brand use"
        return "Detail with samples and copay support"

    out = pd.DataFrame(
        {
            "rank": range(1, len(pts) + 1),
            "approved_target": np.where(pts["approved"], "Yes", ""),
            "npi": pts["npi"],
            "name": pts.get("name", ""),
            "specialty": pts["specialty"],
            "city": pts.get("city", ""),
            "practice_zip": pts.get("zip5", ""),
            "focus_area": pts["focus_zcta"].map(lambda z: f"{z} {names.get(z, '')}".strip()),
            "miles_to_area": pts["miles"],
            "class_claims_part_d": pts["class_claims"],
            "brand_rx": pts.get("brand_rx"),
            "brand_share": pts.get("brand_share"),
            "rep_calls_per_quarter": pts["rep_calls_per_quarter"],
            "suggested_action": pts.apply(action, axis=1),
            "why": pts["npi"].map(lambda n: approved.get(n) or ""),
        }
    )
    return out


COLUMN_TITLES = {
    "rank": "Rank",
    "approved_target": "Approved target",
    "npi": "NPI",
    "name": "Name",
    "specialty": "Specialty",
    "city": "City",
    "practice_zip": "Practice ZIP",
    "focus_area": "Focus area",
    "miles_to_area": "Miles to area",
    "class_claims_part_d": "GLP-1 class claims (Part D 2024)",
    "brand_rx": "Brand Rx (period)",
    "brand_share": "Brand share of class",
    "rep_calls_per_quarter": "Rep calls a quarter",
    "suggested_action": "Suggested action",
    "why": "Why (approved targets)",
}


def workbook(targets: pd.DataFrame, focus: dict[str, Any], about: list[tuple[str, str]]) -> bytes:
    """The target list as an XLSX: Targets, Focus areas, About."""
    from openpyxl import Workbook  # noqa: PLC0415
    from openpyxl.styles import Font, PatternFill  # noqa: PLC0415
    from openpyxl.utils import get_column_letter  # noqa: PLC0415

    book = Workbook()
    sheet = book.active
    sheet.title = "Targets"
    head = Font(bold=True, color="FFFFFF")
    fill = PatternFill("solid", fgColor="5B3FD6")

    def write(ws, frame: pd.DataFrame, titles: dict[str, str]) -> None:
        ws.append([titles.get(c, c) for c in frame.columns])
        for cell in ws[1]:
            cell.font, cell.fill = head, fill
        for row in frame.itertuples(index=False):
            ws.append([None if (v is None or v is pd.NA or (isinstance(v, float) and np.isnan(v))) else v for v in row])
        for i, c in enumerate(frame.columns, start=1):
            width = max([len(str(titles.get(c, c)))] + [len(str(v)) for v in frame[c].head(200)]) + 2
            ws.column_dimensions[get_column_letter(i)].width = min(width, 48)
        ws.freeze_panes = "A2"

    write(sheet, targets, COLUMN_TITLES)
    areas = pd.DataFrame(
        [
            {
                "zcta": a["zcta"],
                "name": a.get("name"),
                "why": a.get("why"),
                **{k: v for k, v in (a.get("metrics") or {}).items() if k in ("county_name", "untapped_nbrx")},
            }
            for a in focus["areas"]
        ]
    )
    area_titles = {
        "zcta": "ZIP area",
        "name": "Name",
        "why": "Why",
        "county_name": "County",
        "untapped_nbrx": "Untapped NBRx a year (estimate)",
    }
    write(book.create_sheet("Focus areas"), areas, area_titles)
    info = book.create_sheet("About")
    for k, v in about:
        info.append([k, v])
        info.cell(info.max_row, 1).font = Font(bold=True)
    info.column_dimensions["A"].width = 26
    info.column_dimensions["B"].width = 110
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def suppress_targets(targets: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """Brand Rx from 1 to 10 becomes "<11", its share blank."""
    out = targets.copy()
    rx = pd.to_numeric(out["brand_rx"], errors="coerce")
    small = (rx > 0) & (rx < SMALL_CELL)
    out["brand_rx"] = rx.astype("Int64").astype(object).where(~small, "<11")
    out.loc[small, "brand_share"] = None
    return out, int(small.sum())


@tool
async def export_target_list(
    runtime: ManagedToolRuntime,
    hcp: RepActivity | None = None,
    title: Annotated[str | None, "The file's title, e.g. 'Texas whitespace targets'"] = None,
) -> Command:
    """Export the prescriber target list for the approved focus areas as an XLSX the
    user downloads from the chat: approved targets first, then every prescriber
    within 10 miles ranked by headroom (class volume × low brand share × specialty),
    with a suggested action each. Pass `hcp` (activity by prescriber) to include
    rep calls and spot saturation. Small counts are shown as <11; names are left
    out when the demo mask is on."""
    focus = _focus(runtime)
    if not focus:
        return _error(runtime, "export_target_list", "No approved focus areas: propose_focus_areas first.")
    st = focus.get("state") or "TX"
    p = paths(st)
    report = Progress(runtime.tool_call_id, f"Target list · {st}")
    await report("Ranking prescribers", 0.2)
    areas = await _csv(runtime, p["areas"], dtype={"zcta": str})
    points = await _csv(runtime, p["prescribers"], dtype={"npi": str, "zip5": str})
    if areas is None or points is None:
        return _error(runtime, "export_target_list", "No area or prescriber table in the sandbox: build the map first.")
    calls = None
    if hcp:
        activity = await rep_table(hcp)
        calls = activity.groupby("npi")["rep_calls"].mean()
        # The map's prescriber table blanks brand Rx 1-10, so a small count and
        # "no brand data" look alike there; from the activity file they don't.
        per = activity.groupby("npi")[["brand_rx", "class_rx"]].sum()
        points = points.assign(
            brand_rx=points["npi"].map(per["brand_rx"]),
            brand_share=points["npi"].map(per["brand_rx"] / per["class_rx"].where(per["class_rx"] > 0)).round(3),
        )
    targets = await asyncio.to_thread(target_list, focus, points, areas, calls)
    targets, suppressed = suppress_targets(targets)
    masked = _masked(runtime)
    if masked:
        targets = targets.drop(columns=["name"])
    if calls is None:
        targets = targets.drop(columns=["rep_calls_per_quarter"])

    name = title or f"{focus.get('title') or st} · target list"
    about = [
        ("Title", name),
        ("Generated", datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")),
        ("Focus areas", ", ".join(f"{a['zcta']} {a.get('name', '')}".strip() for a in focus["areas"])),
        (
            "Who is listed",
            "Prescribers practicing within 10 miles of a focus area's center (CMS Part D 2024, GLP-1 class).",
        ),
        (
            "Order",
            "Approved targets first, then by headroom: class claims × (1 − brand share) × specialty affinity, "
            "lower where reps already call often.",
        ),
        ("Small cells", f"Brand Rx from 1 to 10 shown as <11 ({suppressed} prescribers); its share left blank."),
        ("Names", "Left out: the demo mask was on." if masked else "Public CMS data (NPPES, Part D)."),
        ("Brand data", "Synthetic demo data for a fictional brand. Not medical advice."),
    ]
    await report("Writing the workbook", 0.6, f"{len(targets):,} prescribers")
    data = await asyncio.to_thread(workbook, targets, focus, about)
    await sandbox.upload(runtime, [(p["targets"], data)])
    filename = f"target_list_{st.lower()}_{datetime.now(UTC).strftime('%Y%m%d')}.xlsx"
    export = await app_api.publish_export(
        "target_list",
        name,
        filename,
        data,
        {"rows": len(targets), "approved": int((targets["approved_target"] == "Yes").sum()), "masked": masked},
        _thread(runtime),
    )
    await report.done(f"{len(targets):,} prescribers")
    message = _message(
        runtime,
        "export_target_list",
        export=export["id"],
        title=name,
        filename=filename,
        rows=len(targets),
        approved_targets=int((targets["approved_target"] == "Yes").sum()),
        suppressed_brand_rx=suppressed,
        names_left_out=masked,
        file=p["targets"],
        note="The chat shows a download card: don't paste a link.",
    )
    return Command(update={"messages": [message]})


MODEL_TOOLS = [fit_driver_model, propose_focus_areas, plan_channels, export_target_list]

#: The Focus board waits for the user: approve (possibly with areas dropped) or reject.
MODEL_INTERRUPTS = {
    "propose_focus_areas": {
        "allowed_decisions": ["approve", "edit", "reject"],
        "description": "Review the proposed focus areas and prescribers on the Focus board.",
    }
}
