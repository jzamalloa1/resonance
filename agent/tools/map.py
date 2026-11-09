"""Map tools: put analysis on the map stage, point the camera, propose weights.

Layers travel by id. A tool stores the table as an artifact through the web
app's internal API (small cells blanked first) and writes a reference into the
``map`` state; the browser fetches the artifact, joins it to ZIP-area shapes
and draws it. Rows never pass through the model, and the opportunity score is
recomputed in the browser whenever a weight moves (analytics/score.py and
web/src/lib/geo/score.ts agree).
"""

from __future__ import annotations

import asyncio
import io
import json
import time
from pathlib import PurePosixPath
from typing import Annotated, Any, Literal

import pandas as pd
from agent_core import app_api, sandbox
from agent_core.context import run_context
from agent_core.events import Progress
from analytics import features as F
from analytics.score import score
from compliance.constraints import describe, excluded, rules_of, untestable
from compliance.suppression import count_columns as find_counts
from compliance.suppression import suppress
from langchain_core.messages import ToolMessage
from langchain_core.tools import tool
from langgraph.types import Command
from managed_deepagents import ManagedToolRuntime
from middleware.memories import memories_of
from publicdata import partd
from publicdata.catalog import SOURCES, cite
from publicdata.states import state as resolve_state
from pydantic import BaseModel, Field

#: Tools here write sandbox files: the workspace middleware re-lists after them.
MAP_WRITING_TOOLS = {"build_area_features"}

ZIP_COLUMNS = ("zcta", "zcta5", "zip5", "zip", "zip_code", "zipcode", "geoid")
MAX_LAYER_ROWS = 40_000
MAX_EXTRA_COLUMNS = 8

State = Annotated[str, "Two-letter state abbreviation, e.g. TX"]


def _result(**fields: Any) -> str:
    return json.dumps(fields, default=str)


def _message(runtime: ManagedToolRuntime, name: str, **fields: Any) -> ToolMessage:
    return ToolMessage(content=_result(**fields), tool_call_id=runtime.tool_call_id or "", name=name)


def _thread(runtime: ManagedToolRuntime) -> str | None:
    return getattr(getattr(runtime, "thread", None), "id", None)


def _now() -> int:
    return int(time.time() * 1000)


def table_json(frame: pd.DataFrame) -> dict[str, Any]:
    """``{columns, rows}`` (row-major, nulls for missing): what the browser reads."""
    return json.loads(frame.to_json(orient="split", index=False))


def values(column: pd.Series) -> list[float | None]:
    """A numeric column as plain floats, None where missing (the scorer's input)."""
    return [None if pd.isna(v) else float(v) for v in column]


def read_table(name: str, raw: bytes) -> pd.DataFrame:
    suffix = PurePosixPath(name).suffix.lower()
    if suffix in (".parquet", ".pq"):
        return pd.read_parquet(io.BytesIO(raw))
    if suffix in (".xlsx", ".xls"):
        return pd.read_excel(io.BytesIO(raw))
    if suffix == ".json":
        return pd.read_json(io.BytesIO(raw))
    return pd.read_csv(io.BytesIO(raw), sep="\t" if suffix == ".tsv" else ",", dtype={c: str for c in ZIP_COLUMNS})


def zip5(values: pd.Series) -> pd.Series:
    digits = values.astype(str).str.extract(r"(\d+)", expand=False)
    return digits.str.zfill(5).str[:5]


# ---------------------------------------------------------------- brand data


class BrandRx(BaseModel):
    dataset_id: str = Field(description="Data-room id of the brand's prescriptions by ZIP (mapping approved)")
    metric: str = Field(description="The column with the brand's new prescriptions, e.g. nbrx")
    brand: str = Field(default="Brand", description="The brand's name, for layer titles")
    weeks: int | None = Field(default=None, description="Only the latest N weeks (needs a time column); omit for all")


class HcpActivity(BaseModel):
    dataset_id: str = Field(description="Data-room id of the brand's activity by prescriber (NPI; mapping approved)")
    brand_metric: str = Field(description="The column with the brand's prescriptions, e.g. brand_rx")
    class_metric: str | None = Field(default=None, description="The column with the class's prescriptions, if any")


def _mapped(dataset: dict[str, Any], role: str, types: tuple[str, ...], names: tuple[str, ...]) -> str | None:
    columns = (dataset.get("mapping") or {}).get("columns") or []
    for c in columns:
        if c.get("role") == role and str(c.get("type", "")).lower() in types:
            return c["column"]
    for c in columns:
        if str(c.get("column", "")).lower() in names:
            return c["column"]
    return None


async def _approved_table(dataset_id: str) -> tuple[pd.DataFrame, dict[str, Any]]:
    dataset = await app_api.dataset(dataset_id)
    if dataset.get("status") == "blocked":
        raise ValueError(f"{dataset['name']} was blocked by the PHI shield and can't be used.")
    if dataset.get("mappingStatus") != "approved":
        raise ValueError(f"{dataset['name']} has no approved mapping yet: propose one with confirm_schema_mapping.")
    raw = await app_api.dataset_bytes(dataset_id)
    return await asyncio.to_thread(read_table, dataset["name"], raw), dataset


def _require(frame: pd.DataFrame, column: str | None, what: str, dataset: dict[str, Any]) -> str:
    if not column or column not in frame.columns:
        raise ValueError(f"{dataset['name']}: no {what} column ({column or 'none mapped'}); columns are {list(frame)}")
    return column


async def brand_by_zip(spec: BrandRx) -> tuple[pd.Series, dict[str, Any]]:
    frame, dataset = await _approved_table(spec.dataset_id)
    geo = _require(frame, _mapped(dataset, "geography", ("zip5", "zip", "zcta"), ZIP_COLUMNS), "ZIP", dataset)
    metric = _require(frame, spec.metric, "metric", dataset)
    period = None
    when = _mapped(dataset, "time", ("week", "date", "day", "month"), ("week_start", "week", "date", "month"))
    if when and when in frame.columns:
        dates = pd.to_datetime(frame[when], errors="coerce")
        if spec.weeks:
            frame = frame[dates > dates.max() - pd.Timedelta(weeks=spec.weeks)]
            dates = dates.loc[frame.index]
        period = [str(dates.min().date()), str(dates.max().date())]
    sums = pd.to_numeric(frame[metric], errors="coerce").groupby(zip5(frame[geo])).sum()
    return sums, {"dataset": dataset["name"], "metric": metric, "period": period, "weeks": spec.weeks}


async def hcp_by_npi(spec: HcpActivity) -> tuple[pd.DataFrame, dict[str, Any]]:
    frame, dataset = await _approved_table(spec.dataset_id)
    npi = _require(frame, _mapped(dataset, "entity", ("npi",), ("npi",)), "NPI", dataset)
    brand_rx = frame[_require(frame, spec.brand_metric, "brand metric", dataset)]
    out = pd.DataFrame(
        {
            "npi": pd.to_numeric(frame[npi], errors="coerce").astype("Int64").astype(str),
            "brand_rx": pd.to_numeric(brand_rx, errors="coerce"),
        }
    )
    if spec.class_metric:
        class_rx = frame[_require(frame, spec.class_metric, "class metric", dataset)]
        out["class_rx"] = pd.to_numeric(class_rx, errors="coerce")
    return out, {"dataset": dataset["name"], "brand_metric": spec.brand_metric, "class_metric": spec.class_metric}


# ---------------------------------------------------------------- tools


def _column_meta(frame: pd.DataFrame) -> list[dict[str, Any]]:
    return [F.COLUMNS[c].as_dict() for c in frame.columns if c in F.COLUMNS]


def constrained(areas: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, Any] | None]:
    """The areas the user's hard constraints leave in, and what they ruled out.

    Scores and rankings use only the areas left in (the browser does the same
    with web/src/lib/memories/rules.ts), so a ruled-out area never tops a list.
    """
    rules = [r for r in rules_of(memories_of(run_context())) if r.type != "label"]
    if not rules:
        return areas, None
    rows = {c: areas[c].tolist() for c in areas.columns}
    out = excluded(rows, rules)
    kept = areas[~areas["zcta"].astype(str).isin(out)]
    return kept, {
        "applied": [describe(r) for r in rules],
        "excluded_areas": len(out),
        "kept_areas": len(kept),
        "cannot_test": untestable(rows, rules),
    }


def _top(areas: pd.DataFrame, pct: list[float], n: int = 8) -> list[dict[str, Any]]:
    ranked = areas.assign(opportunity_pct=[round(p, 1) for p in pct]).sort_values("opportunity_pct", ascending=False)
    keep = ["zcta", "county_name", "opportunity_pct", "diabetes_pct", "diabetic_adults", "resonance_index"]
    return json.loads(ranked[[k for k in keep if k in ranked]].head(n).to_json(orient="records"))


@tool
async def build_area_features(
    state: State,
    runtime: ManagedToolRuntime,
    brand: BrandRx | None = None,
    hcp: HcpActivity | None = None,
) -> Command:
    """Build the map: one row per ZIP area (ZCTA, 300+ adults) with need, access,
    barriers and, given the brand's data, its resonance; plus every GLP-1
    prescriber as a point. Publishes both to the map stage (the Opportunity score,
    the brand's resonance, diabetes prevalence and the prescribers) and writes
    them to /workspace/out/ for analysis. Public data is fetched as needed.

    `brand`: the brand's prescriptions by ZIP (an approved data-room file) for
    the resonance index (NBRx per diabetic adult, state = 100). `hcp`: the
    brand's activity by prescriber, to color prescribers by brand share. Returns
    the columns, the brand's coverage and the top areas under default weights."""
    st = resolve_state(state)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Area features · {st.abbr}")

    frame, rx = await F.public_frame(st.abbr, report)
    await report("Access and class openness", 0.55, f"{len(frame):,} ZIP areas")
    frame = await asyncio.to_thread(F.access_features, frame, rx)

    brand_info: dict[str, Any] | None = None
    if brand:
        await report("Brand prescriptions", 0.65, brand.metric)
        sums, brand_info = await brand_by_zip(brand)
        frame, stats = await asyncio.to_thread(F.add_brand, frame, sums)
        brand_info |= stats | {"brand": brand.brand}

    hcp_frame, hcp_info = (await hcp_by_npi(hcp)) if hcp else (None, None)
    await report("Prescribers", 0.75, "placing at practice ZIPs")
    per = await asyncio.to_thread(partd.by_prescriber, rx)
    zctas = await F.located_zctas(st.abbr, report)
    points, point_stats = await asyncio.to_thread(F.prescriber_points, per, zctas, hcp_frame)
    # Counts of people go out with 1-10 blanked, like every other published count.
    areas, _ = suppress(F.area_table(frame), [c.key for c in F.COLUMNS.values() if c.count and c.key in frame])

    await report("Writing to the sandbox", 0.85, "/workspace/out/")
    paths = {
        f"{sandbox.OUT}/area_features_{st.abbr.lower()}.csv": areas,
        f"{sandbox.OUT}/prescribers_{st.abbr.lower()}.csv": points,
    }
    await sandbox.upload(runtime, [(p, f.to_csv(index=False).encode()) for p, f in paths.items()])

    await report("Publishing to the map", 0.92, "areas and prescribers")
    present = [f for f in F.FEATURES if f.key in areas.columns]
    source_ids = ["places", "acs", "partd", "partd_provider", "hpsa", "svi", "gazetteer", "zcta_county"]
    thread = _thread(runtime)
    features = await app_api.publish_artifact(
        "features",
        f"ZIP areas · {st.abbr}",
        {
            "state": st.abbr,
            "key": "zcta",
            "columns": _column_meta(areas),
            "features": [f.as_dict() for f in present],
            "sources": cite(*source_ids),
            "brand": brand_info,
            "min_adults": F.MIN_ADULTS,
            "from": {"path": f"{sandbox.OUT}/area_features_{st.abbr.lower()}.csv", "call": runtime.tool_call_id},
        },
        table_json(areas),
        thread,
    )
    prescribers = await app_api.publish_artifact(
        "points",
        f"GLP-1 prescribers · {st.abbr}",
        {
            "state": st.abbr,
            "size": "class_claims",
            "color": "brand_share" if "brand_share" in points else "specialty",
            "sources": cite("partd", "partd_provider"),
            "brand": hcp_info,
            "from": {"path": f"{sandbox.OUT}/prescribers_{st.abbr.lower()}.csv", "call": runtime.tool_call_id},
        },
        table_json(points),
        thread,
    )

    brand_name = brand.brand if brand else "Brand"
    now = _now()
    layers: list[dict[str, Any]] = [
        {
            "id": "opportunity",
            "kind": "score",
            "artifact": features["id"],
            "title": "Opportunity",
            "description": "Weighted need, access and whitespace; re-scored as you move the weights.",
            "unit": "percentile",
            "visible": not brand,
        },
        *(
            [
                {
                    "id": "resonance",
                    "kind": "area",
                    "artifact": features["id"],
                    "column": "resonance_index",
                    "title": f"{brand_name} resonance",
                    "description": f"{brand_name} NBRx per diabetic adult, state = 100.",
                    "ramp": "diverging",
                    "midpoint": 100,
                    "unit": "index",
                    "visible": True,
                }
            ]
            if brand
            else []
        ),
        {
            "id": "prevalence",
            "kind": "area",
            "artifact": features["id"],
            "column": "diabetes_pct",
            "title": "Diabetes prevalence",
            "description": "Diagnosed diabetes, % of adults (CDC PLACES 2025).",
            "ramp": "sequential",
            "unit": "% of adults",
            "visible": False,
        },
        {
            "id": "prescribers",
            "kind": "points",
            "artifact": prescribers["id"],
            "title": "GLP-1 prescribers",
            "description": "Part D prescribers of the class, sized by claims"
            + (f", colored by {brand_name} share." if hcp else "."),
            "visible": True,
        },
    ]
    map_update = {
        "state": st.abbr,
        "features": {"artifact": features["id"], "rows": len(areas), "at": now},
        "points": {"artifact": prescribers["id"], "rows": len(points), "at": now},
        "layers": layers,
        "view": {"state": st.abbr, "layer": "resonance" if brand else "prevalence", "at": now},
    }
    weights = {f.key: f.weight for f in present}
    eligible, constraints = constrained(areas)
    _, pct = await asyncio.to_thread(
        score, {k: values(eligible[k]) for k in weights}, weights, {f.key: f.transform for f in present}
    )
    await report.done(f"{len(areas):,} areas · {len(points):,} prescribers")
    message = _message(
        runtime,
        "build_area_features",
        state=st.abbr,
        areas=len(areas),
        prescribers=point_stats,
        files=list(paths),
        columns=list(areas.columns),
        brand=brand_info,
        layers=[layer["id"] for layer in layers],
        default_weights=weights,
        constraints=constraints,
        top_opportunity=_top(eligible, pct),
        sources=[SOURCES[s].cite() for s in source_ids],
        seconds=round(time.monotonic() - started, 1),
    )
    return Command(update={"map": map_update, "messages": [message]})


@tool
async def publish_layer(
    path: Annotated[str, "A CSV, Parquet or JSON file in the sandbox, one row per ZIP area"],
    title: Annotated[str, "The layer's name in the Layers panel, e.g. 'Hub abandonment'"],
    value_column: Annotated[str, "The numeric column to color the map by"],
    runtime: ManagedToolRuntime,
    description: Annotated[str, "One sentence: what the value means and how it was computed"] = "",
    unit: Annotated[str, "e.g. '% of adults', 'per 1,000', 'index'"] = "",
    ramp: Annotated[
        Literal["sequential", "diverging"], "sequential for magnitude; diverging around a midpoint"
    ] = "sequential",
    midpoint: Annotated[float | None, "For a diverging ramp: the neutral value (e.g. 100 for an index, 0)"] = None,
    count_columns: Annotated[
        list[str] | None, "Columns holding counts of people or prescriptions (values under 11 are blanked)"
    ] = None,
    extra_columns: Annotated[list[str] | None, "Up to 8 more columns to show when an area is inspected"] = None,
    sources: Annotated[list[str] | None, "Catalog ids of the data behind it, e.g. ['places', 'brand']"] = None,
) -> Command:
    """Publish your own analysis as a choropleth on the map stage. The file needs a
    ZIP/ZCTA column and one row per area (aggregate first). Counts under 11 are
    blanked before anything leaves the sandbox. The layer appears in the Layers
    panel and is shown; the rows never come back to you."""
    report = Progress(runtime.tool_call_id, f"Layer · {title}")
    await report("Reading", 0.1, path)
    downloaded = await sandbox.backend_of(runtime).adownload_files([path])
    content = getattr(downloaded[0], "content", None) if downloaded else None
    if not content:
        return Command(update={"messages": [_message(runtime, "publish_layer", error=f"No file at {path}.")]})
    frame = await asyncio.to_thread(read_table, path, content)

    key = next((c for c in frame.columns if str(c).lower() in ZIP_COLUMNS), None)
    problems = []
    if key is None:
        problems.append(f"no ZIP/ZCTA column (one of {', '.join(ZIP_COLUMNS)}); columns are {list(frame.columns)}")
    if value_column not in frame.columns:
        problems.append(f"no column {value_column!r}")
    elif pd.to_numeric(frame[value_column], errors="coerce").notna().sum() == 0:
        problems.append(f"{value_column!r} has no numbers")
    if problems:
        return Command(update={"messages": [_message(runtime, "publish_layer", error="; ".join(problems))]})

    extras = [c for c in (extra_columns or []) if c in frame.columns and c not in (key, value_column)]
    out = frame[[key, value_column, *extras[:MAX_EXTRA_COLUMNS]]].rename(columns={key: "zcta"})
    out["zcta"] = zip5(out["zcta"])
    if out["zcta"].duplicated().any():
        error = "More than one row per ZIP area: aggregate to one row per ZCTA first."
        return Command(update={"messages": [_message(runtime, "publish_layer", error=error)]})
    if len(out) > MAX_LAYER_ROWS:
        out = out.head(MAX_LAYER_ROWS)
    out[value_column] = pd.to_numeric(out[value_column], errors="coerce")
    out, hidden = suppress(out, find_counts(out, count_columns))

    await report("Publishing", 0.6, f"{len(out):,} areas")
    artifact = await app_api.publish_artifact(
        "area",
        title,
        {
            "key": "zcta",
            "value": value_column,
            "unit": unit,
            "ramp": ramp,
            "midpoint": midpoint,
            "description": description,
            "columns": [{"key": c, "label": c.replace("_", " ")} for c in out.columns if c != "zcta"],
            "sources": cite(*[s for s in sources or [] if s in SOURCES]),
            "suppressed": hidden,
            "from": {"path": path, "call": runtime.tool_call_id},
        },
        table_json(out),
        _thread(runtime),
    )
    layer = {
        "id": f"layer-{artifact['id']}",
        "kind": "area",
        "artifact": artifact["id"],
        "column": value_column,
        "title": title,
        "description": description,
        "ramp": ramp,
        "midpoint": midpoint,
        "unit": unit,
        "visible": True,
    }
    values = out[value_column].dropna()
    await report.done(f"{len(out):,} areas")
    message = _message(
        runtime,
        "publish_layer",
        layer=layer["id"],
        title=title,
        areas=len(out),
        with_value=int(values.size),
        range=[round(float(values.min()), 3), round(float(values.max()), 3)] if values.size else None,
        suppressed=hidden,
    )
    view = {"layer": layer["id"], "at": _now()}
    return Command(update={"map": {"layers": [layer], "view": view}, "messages": [message]})


@tool
async def set_map_view(
    runtime: ManagedToolRuntime,
    state: Annotated[str | None, "Fit a whole state, e.g. TX"] = None,
    zctas: Annotated[list[str] | None, "Fit these ZIP areas (5-digit ZCTAs)"] = None,
    select: Annotated[str | None, "Open this ZIP area in the inspector"] = None,
    layer: Annotated[str | None, "Show this layer id (opportunity, resonance, prevalence, or a published one)"] = None,
    label: Annotated[str | None, "A caption for the view, e.g. 'Rio Grande Valley'"] = None,
) -> Command:
    """Point the map: fit a state or a set of ZIP areas, switch the shown layer, and
    open an area in the inspector. Use it when you talk about specific places."""
    view: dict[str, Any] = {"at": _now()}
    if state:
        view["state"] = resolve_state(state).abbr
    if zctas:
        view["zctas"] = [z.zfill(5)[:5] for z in zctas][:400]
    if select:
        view["select"] = select.zfill(5)[:5]
    if layer:
        view["layer"] = layer
    if label:
        view["label"] = label
    message = _message(runtime, "set_map_view", **{k: v for k, v in view.items() if k != "at"})
    return Command(update={"map": {"view": view}, "messages": [message]})


@tool
async def set_weights(
    weights: Annotated[dict[str, float], "Feature key → weight from -1 (holds back) to 1 (drives)"],
    rationale: Annotated[str, "One or two sentences: why these weights"],
    runtime: ManagedToolRuntime,
) -> Command:
    """Propose the Opportunity score's weights: the sliders move to them and the map
    re-scores. Keys: diabetes_pct, diabetic_adults, age_45_64_pct, endos_within_30mi,
    class_openness, hpsa_designated, uninsured_pct, svi_overall, resonance_index.
    Features you leave out keep their default weight; 0 turns one off."""
    known = {f.key: f.weight for f in F.FEATURES}
    unknown = sorted(set(weights) - set(known))
    if unknown:
        error = f"Unknown features {unknown}; use {sorted(known)}."
        return Command(update={"messages": [_message(runtime, "set_weights", error=error)]})
    values = {k: round(max(-1.0, min(1.0, float(weights.get(k, v)))), 3) for k, v in known.items()}
    update = {"values": values, "source": "agent", "rationale": rationale, "at": _now()}
    message = _message(runtime, "set_weights", weights=values, rationale=rationale)
    return Command(update={"weights": update, "messages": [message]})


MAP_TOOLS = [build_area_features, publish_layer, set_map_view, set_weights]
