"""Fetch tools: public data into the conversation's sandbox.

Each tool downloads in the agent process (the sandbox can't reach these hosts),
reports progress to the browser as it goes, writes CSV files under
``/workspace/data/public/`` and returns a short JSON summary: what was fetched,
its columns, a few statistics and the sources with vintage. The rows themselves
never pass through the model; analysis happens in the sandbox.
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import Annotated, Any

import pandas as pd
from agent_core import sandbox
from agent_core.events import Progress
from langchain_core.tools import tool
from managed_deepagents import ManagedToolRuntime
from publicdata import access, acs, partd, places
from publicdata.catalog import cite
from publicdata.states import state as resolve_state

#: Tools here write files: the workspace middleware re-lists after them.
WRITING_TOOLS = {"fetch_health_burden", "fetch_demographics", "fetch_prescribers", "fetch_access"}

State = Annotated[str, "Two-letter state abbreviation, e.g. TX"]

DEMOGRAPHIC_STATS = [
    "age_45_64_pct",
    "age_65_plus_pct",
    "median_income",
    "spanish_at_home_pct",
    "uninsured_pct",
    "medicaid_pct",
]


def _csv(frame: pd.DataFrame) -> bytes:
    return frame.to_csv(index=False).encode()


def _stats(frame: pd.DataFrame, columns: list[str]) -> dict[str, dict[str, float | None]]:
    out: dict[str, dict[str, float | None]] = {}
    for column in columns:
        values = pd.to_numeric(frame[column], errors="coerce")
        if values.notna().any():
            out[column] = {
                "min": round(float(values.min()), 2),
                "median": round(float(values.median()), 2),
                "max": round(float(values.max()), 2),
                "missing_pct": round(float(values.isna().mean() * 100), 1),
            }
    return out


async def _write(runtime: ManagedToolRuntime, files: dict[str, pd.DataFrame]) -> list[str]:
    payload = [(path, await asyncio.to_thread(_csv, frame)) for path, frame in files.items()]
    await sandbox.upload(runtime, payload)
    return list(files)


def _result(**fields: Any) -> str:
    return json.dumps(fields, default=str)


def _path(name: str) -> str:
    return f"{sandbox.PUBLIC}/{name}"


@tool
async def fetch_health_burden(state: State, runtime: ManagedToolRuntime) -> str:
    """Disease burden per ZIP area (ZCTA) for a state, from CDC PLACES (2025 release).

    Writes /workspace/data/public/places_zcta_<st>.csv with adult population,
    diagnosed diabetes %, obesity %, routine checkup %, uninsured 18-64 % and
    high blood pressure %, plus diabetic_adults (adults x diabetes %).
    """
    st = resolve_state(state)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"CDC PLACES · {st.abbr}")
    frame = await places.for_state(st.abbr, report)
    path = _path(f"places_zcta_{st.abbr.lower()}.csv")
    await report("Writing to the sandbox", 0.95, path)
    files = await _write(runtime, {path: frame})
    await report.done(f"{len(frame):,} ZIP areas")
    return _result(
        dataset="Disease burden by ZIP area",
        state=st.abbr,
        rows=len(frame),
        files=files,
        columns=list(frame.columns),
        stats=_stats(frame, ["diabetes_pct", "obesity_pct", "checkup_pct", "uninsured_18_64_pct", "diabetic_adults"]),
        total_diabetic_adults=int(frame["diabetic_adults"].sum()),
        sources=cite("places"),
        seconds=round(time.monotonic() - started, 1),
    )


@tool
async def fetch_demographics(state: State, runtime: ManagedToolRuntime) -> str:
    """Demographics per ZIP area (ZCTA) for a state, from the Census ACS 5-year (2020-2024).

    Writes /workspace/data/public/acs_zcta_<st>.csv with population, % aged
    45-64 and 65+, median household income, % speaking Spanish at home,
    % uninsured and % on Medicaid.
    """
    st = resolve_state(state)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Census ACS · {st.abbr}")
    frame = await acs.for_state(st.abbr, report)
    path = _path(f"acs_zcta_{st.abbr.lower()}.csv")
    await report("Writing to the sandbox", 0.95, path)
    files = await _write(runtime, {path: frame})
    await report.done(f"{len(frame):,} ZIP areas")
    return _result(
        dataset="Demographics by ZIP area",
        state=st.abbr,
        rows=len(frame),
        files=files,
        columns=list(frame.columns),
        stats=_stats(frame, DEMOGRAPHIC_STATS),
        sources=cite("acs"),
        seconds=round(time.monotonic() - started, 1),
    )


@tool
async def fetch_prescribers(
    state: State,
    runtime: ManagedToolRuntime,
    drug_class: Annotated[str, "glp1, sglt2 or dpp4"] = "glp1",
) -> str:
    """Who prescribes a diabetes drug class in a state, from CMS Medicare Part D (2024).

    Writes two files under /workspace/data/public/: partd_<class>_<st>.csv (one
    row per prescriber x drug: NPI, name, specialty, city, ZIP, brand, generic,
    claims, beneficiaries) and prescribers_<class>_<st>.csv (one row per
    prescriber with class totals). Part D covers Medicare only; CMS leaves out
    rows under 11 claims and blanks beneficiary counts under 11.
    """
    st = resolve_state(state)
    cls = partd.drug_class(drug_class)
    key = next(k for k, v in partd.CLASSES.items() if v is cls)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Part D {cls.label} · {st.abbr}")
    long = await partd.prescribers(st.abbr, key, report)
    per = await asyncio.to_thread(partd.by_prescriber, long)
    paths = {
        _path(f"partd_{key}_{st.abbr.lower()}.csv"): long,
        _path(f"prescribers_{key}_{st.abbr.lower()}.csv"): per,
    }
    await report("Writing to the sandbox", 0.95, f"{len(per):,} prescribers")
    files = await _write(runtime, paths)
    await report.done(f"{len(per):,} prescribers · {int(long['claims'].sum()):,} claims")

    specialties = (
        per.groupby("specialty")
        .agg(prescribers=("npi", "size"), claims=("class_claims", "sum"))
        .sort_values("claims", ascending=False)
        .head(8)
    )
    brands = long.groupby("brand")["claims"].sum().sort_values(ascending=False).head(8)
    return _result(
        dataset=f"Part D prescribers: {cls.label}",
        state=st.abbr,
        rows=len(long),
        prescribers=len(per),
        total_claims=int(long["claims"].sum()),
        files=files,
        columns={"long": list(long.columns), "per_prescriber": list(per.columns)},
        by_specialty=specialties.reset_index().to_dict(orient="records"),
        claims_by_brand={k: int(v) for k, v in brands.items()},
        sources=cite("partd", "partd_provider"),
        seconds=round(time.monotonic() - started, 1),
    )


@tool
async def fetch_access(state: State, runtime: ManagedToolRuntime) -> str:
    """Access to care per ZIP area (ZCTA): county, location, shortage areas, vulnerability.

    Writes /workspace/data/public/access_zcta_<st>.csv: county, internal point
    (lat/lon), land area, whether the county has a designated primary-care
    shortage area (HRSA HPSA) and its highest score, and the county's CDC
    Social Vulnerability Index (overall and socioeconomic percentile, % limited
    English, % without a vehicle).
    """
    st = resolve_state(state)
    started = time.monotonic()
    report = Progress(runtime.tool_call_id, f"Access to care · {st.abbr}")
    frame = await access.for_state(st.abbr, report)
    path = _path(f"access_zcta_{st.abbr.lower()}.csv")
    await report("Writing to the sandbox", 0.95, path)
    files = await _write(runtime, {path: frame})
    await report.done(f"{len(frame):,} ZIP areas")
    return _result(
        dataset="Access to care by ZIP area",
        state=st.abbr,
        rows=len(frame),
        files=files,
        columns=list(frame.columns),
        zctas_in_shortage_counties_pct=round(float(frame["hpsa_designated"].mean() * 100), 1),
        stats=_stats(frame, ["svi_overall", "limited_english_pct", "no_vehicle_pct", "land_sqmi"]),
        sources=cite("hpsa", "svi", "gazetteer", "zcta_county"),
        seconds=round(time.monotonic() - started, 1),
    )


PUBLIC_DATA_TOOLS = [fetch_health_burden, fetch_demographics, fetch_prescribers, fetch_access]
