"""Access to care: primary-care shortage areas (HRSA) and social vulnerability (CDC).

Both are county-level here; each ZCTA inherits its dominant county's values
(geo.py). HRSA publishes one national file (~50 MB), downloaded once.
"""

from __future__ import annotations

import asyncio
import io

import pandas as pd

from . import cache
from .catalog import SOURCES
from .geo import state_zctas
from .http import Report, client, download, no_report
from .states import state as resolve_state

#: Area designations; facility designations (clinics, FQHCs) describe a site, not a place.
AREA_TYPES = {"Geographic HPSA", "High Needs Geographic HPSA", "HPSA Population"}


def _parse_hpsa(raw: bytes) -> pd.DataFrame:
    frame = pd.read_csv(
        io.BytesIO(raw),
        dtype=str,
        encoding="utf-8-sig",
        usecols=[
            "HPSA Status",
            "Designation Type",
            "HPSA Score",
            "HPSA Component Type Description",
            "Common State County FIPS Code",
        ],
    )
    frame = frame[(frame["HPSA Status"] == "Designated") & frame["Designation Type"].isin(AREA_TYPES)].copy()
    frame["county_fips"] = frame["Common State County FIPS Code"].str.zfill(5)
    frame["score"] = pd.to_numeric(frame["HPSA Score"], errors="coerce")
    frame["whole"] = frame["HPSA Component Type Description"] == "Single County"
    grouped = frame.groupby("county_fips")
    return pd.DataFrame(
        {
            "hpsa_designated": True,
            "hpsa_whole_county": grouped["whole"].any(),
            "hpsa_max_score": grouped["score"].max(),
        }
    ).reset_index()


async def hpsa_counties(report: Report = no_report) -> pd.DataFrame:
    """Counties with a designated primary-care shortage area (national)."""

    async def build() -> pd.DataFrame:
        async with client() as http:
            raw = await cache.blob(
                "hrsa-hpsa-pc", lambda: download(http, SOURCES["hpsa"].url, report, "HRSA shortage areas")
            )
        return await asyncio.to_thread(_parse_hpsa, raw)

    frame, _ = await cache.frame("hrsa-hpsa-pc-counties", build)
    return frame


def _parse_svi(raw: bytes) -> pd.DataFrame:
    frame = pd.read_csv(io.BytesIO(raw), dtype={"FIPS": str}, encoding="utf-8-sig")

    def rank(column: str) -> pd.Series:
        values = pd.to_numeric(frame[column], errors="coerce")
        return values.where(values >= 0).round(3)

    def pct(column: str) -> pd.Series:
        values = pd.to_numeric(frame[column], errors="coerce")
        return values.where(values >= 0).round(1)

    return pd.DataFrame(
        {
            "county_fips": frame["FIPS"].str.zfill(5),
            "svi_overall": rank("RPL_THEMES"),
            "svi_socioeconomic": rank("RPL_THEME1"),
            "limited_english_pct": pct("EP_LIMENG"),
            "no_vehicle_pct": pct("EP_NOVEH"),
        }
    )


async def svi_counties(state: str, report: Report = no_report) -> pd.DataFrame:
    st = resolve_state(state)
    url = f"{SOURCES['svi'].url}{st.name.replace(' ', '_')}_COUNTY.csv"

    async def build() -> pd.DataFrame:
        async with client() as http:
            raw = await download(http, url, report, "CDC social vulnerability")
        return await asyncio.to_thread(_parse_svi, raw)

    frame, _ = await cache.frame(f"cdc-svi-2022-county-{st.abbr}", build)
    return frame


async def for_state(state: str, report: Report = no_report) -> pd.DataFrame:
    """Per ZCTA: county, centroid, land area, shortage-area flags and vulnerability."""
    zctas = await state_zctas(state, report)
    hpsa = await hpsa_counties(report)
    svi = await svi_counties(state, report)
    frame = zctas.merge(hpsa, on="county_fips", how="left").merge(svi, on="county_fips", how="left")
    frame["hpsa_designated"] = frame["hpsa_designated"].astype("boolean").fillna(False)
    frame["hpsa_whole_county"] = frame["hpsa_whole_county"].astype("boolean").fillna(False)
    return frame.sort_values("zcta").reset_index(drop=True)
