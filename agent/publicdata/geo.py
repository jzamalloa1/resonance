"""ZCTA geography: which ZCTAs belong to a state, their county, centroid and area.

ZIP Code Tabulation Areas don't nest in states or counties. Each ZCTA is
assigned to the county holding most of its land (Census 2020 relationship
file), and through that county to a state. The Gazetteer gives each ZCTA's
internal point and land area.
"""

from __future__ import annotations

import asyncio
import io
import zipfile

import pandas as pd

from . import cache
from .catalog import SOURCES
from .http import Report, client, download, no_report
from .states import state as resolve_state

SQ_METERS_PER_SQ_MILE = 2_589_988.11


def _parse_crosswalk(raw: bytes) -> pd.DataFrame:
    frame = pd.read_csv(
        io.BytesIO(raw),
        sep="|",
        dtype=str,
        usecols=["GEOID_ZCTA5_20", "GEOID_COUNTY_20", "NAMELSAD_COUNTY_20", "AREALAND_PART"],
        encoding="utf-8-sig",
    )
    frame = frame.dropna(subset=["GEOID_ZCTA5_20", "GEOID_COUNTY_20"])
    frame["AREALAND_PART"] = pd.to_numeric(frame["AREALAND_PART"], errors="coerce").fillna(0)
    total = frame.groupby("GEOID_ZCTA5_20")["AREALAND_PART"].transform("sum")
    frame["county_share"] = (frame["AREALAND_PART"] / total.where(total > 0)).fillna(0).round(4)
    dominant = frame.sort_values("AREALAND_PART", ascending=False).drop_duplicates("GEOID_ZCTA5_20")
    out = dominant.rename(
        columns={"GEOID_ZCTA5_20": "zcta", "GEOID_COUNTY_20": "county_fips", "NAMELSAD_COUNTY_20": "county_name"}
    )[["zcta", "county_fips", "county_name", "county_share"]]
    out["state_fips"] = out["county_fips"].str[:2]
    return out.sort_values("zcta").reset_index(drop=True)


def _parse_gazetteer(raw: bytes) -> pd.DataFrame:
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        name = next(n for n in archive.namelist() if n.endswith(".txt"))
        frame = pd.read_csv(archive.open(name), sep="\t", dtype={"GEOID": str})
    frame.columns = [c.strip() for c in frame.columns]
    return pd.DataFrame(
        {
            "zcta": frame["GEOID"].str.zfill(5),
            "lat": frame["INTPTLAT"].astype(float).round(5),
            "lon": frame["INTPTLONG"].astype(float).round(5),
            "land_sqmi": (frame["ALAND"].astype(float) / SQ_METERS_PER_SQ_MILE).round(3),
        }
    )


async def zcta_counties(report: Report = no_report) -> pd.DataFrame:
    """Every ZCTA with its dominant county and state (national)."""

    async def build() -> pd.DataFrame:
        async with client() as http:
            raw = await cache.blob(
                "census-zcta-county-2020",
                lambda: download(http, SOURCES["zcta_county"].url, report, "ZCTA to county file"),
            )
        return await asyncio.to_thread(_parse_crosswalk, raw)

    frame, _ = await cache.frame("zcta-county-2020", build)
    return frame


async def zcta_points(report: Report = no_report) -> pd.DataFrame:
    """Every ZCTA's internal point and land area (national)."""

    async def build() -> pd.DataFrame:
        async with client() as http:
            raw = await cache.blob(
                "census-gazetteer-zcta-2024",
                lambda: download(http, SOURCES["gazetteer"].url, report, "ZCTA gazetteer"),
            )
        return await asyncio.to_thread(_parse_gazetteer, raw)

    frame, _ = await cache.frame("zcta-points-2024", build)
    return frame


async def state_zctas(state: str, report: Report = no_report) -> pd.DataFrame:
    """The state's ZCTAs: zcta, county_fips, county_name, county_share, lat, lon, land_sqmi."""
    st = resolve_state(state)
    counties = await zcta_counties(report)
    points = await zcta_points(report)
    mine = counties[counties["state_fips"] == st.fips].drop(columns=["state_fips"])
    return mine.merge(points, on="zcta", how="left").reset_index(drop=True)
