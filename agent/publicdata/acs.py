"""Census ACS 5-year: demographics per ZCTA (needs ``CENSUS_API_KEY``).

ZCTAs are not nested in states in the ACS API, so the national table is
fetched once (two requests, ~34,000 rows) and cached; a state is a filter.
"""

from __future__ import annotations

import asyncio
import os

import pandas as pd

from . import cache
from .catalog import SOURCES
from .geo import state_zctas
from .http import Report, client, get, no_report

ZCTA_GEO = "zip code tabulation area"

# B01001 sex by age: men 45-64 are cells 015-019, women 039-043; 65+ are 020-025 and 044-049.
AGE_45_64 = [f"B01001_{n:03d}E" for n in [*range(15, 20), *range(39, 44)]]
AGE_65_PLUS = [f"B01001_{n:03d}E" for n in [*range(20, 26), *range(44, 50)]]
DETAILED = [
    "B01001_001E",  # total population
    *AGE_45_64,
    *AGE_65_PLUS,
    "B19013_001E",  # median household income
    "C16001_001E",  # population 5+
    "C16001_003E",  # ... who speak Spanish at home
]
SUBJECT = [
    "S2701_C05_001E",  # % uninsured
    "S2704_C03_006E",  # % with Medicaid / means-tested coverage
]


def _key() -> str:
    key = os.environ.get("CENSUS_API_KEY")
    if not key:
        raise RuntimeError("CENSUS_API_KEY is not set: the Census API refuses requests without a key.")
    return key


def _table(payload: list[list[str]]) -> pd.DataFrame:
    header, *rows = payload
    return pd.DataFrame(rows, columns=header)


def _number(series: pd.Series) -> pd.Series:
    # The API marks unavailable estimates with large negative sentinels (-666666666).
    values = pd.to_numeric(series, errors="coerce")
    return values.where(values >= 0)


def _shape(detailed: list[list[str]], subject: list[list[str]]) -> pd.DataFrame:
    d = _table(detailed)
    s = _table(subject)
    out = pd.DataFrame({"zcta": d[ZCTA_GEO]})
    population = _number(d["B01001_001E"])
    out["population"] = population.astype("Int64")
    out["age_45_64_pct"] = (sum(_number(d[c]) for c in AGE_45_64) / population * 100).round(1)
    out["age_65_plus_pct"] = (sum(_number(d[c]) for c in AGE_65_PLUS) / population * 100).round(1)
    out["median_income"] = _number(d["B19013_001E"]).astype("Int64")
    out["spanish_at_home_pct"] = (_number(d["C16001_003E"]) / _number(d["C16001_001E"]) * 100).round(1)
    s = s.rename(columns={ZCTA_GEO: "zcta"})
    s["uninsured_pct"] = _number(s["S2701_C05_001E"])
    s["medicaid_pct"] = _number(s["S2704_C03_006E"])
    return out.merge(s[["zcta", "uninsured_pct", "medicaid_pct"]], on="zcta", how="left")


async def national(report: Report = no_report) -> pd.DataFrame:
    """Every ZCTA's ACS measures (cached after the first call)."""

    async def build() -> pd.DataFrame:
        key = _key()
        base = SOURCES["acs"].url
        async with client() as http:
            await report("Census ACS", 0.1, "age, income, language")
            detailed = await get(http, base, params={"get": ",".join(DETAILED), "for": f"{ZCTA_GEO}:*", "key": key})
            await report("Census ACS", 0.6, "insurance coverage")
            subject = await get(
                http, f"{base}/subject", params={"get": ",".join(SUBJECT), "for": f"{ZCTA_GEO}:*", "key": key}
            )
        return await asyncio.to_thread(_shape, detailed.json(), subject.json())

    frame, _ = await cache.frame("census-acs5-zcta-2024", build)
    return frame


async def for_state(state: str, report: Report = no_report) -> pd.DataFrame:
    zctas = await state_zctas(state, report)
    measures = await national(report)
    frame = zctas[["zcta", "county_fips", "county_name"]].merge(measures, on="zcta", how="inner")
    return frame.sort_values("zcta").reset_index(drop=True)
