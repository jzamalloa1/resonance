"""CDC PLACES: adult health measures per ZCTA (crude prevalence, %)."""

from __future__ import annotations

import asyncio

import pandas as pd

from . import cache
from .catalog import SOURCES
from .geo import state_zctas
from .http import Report, client, get, no_report

#: PLACES measure id → our column. All are % of adults.
MEASURES = {
    "diabetes": "diabetes_pct",
    "obesity": "obesity_pct",
    "checkup": "checkup_pct",
    "access2": "uninsured_18_64_pct",
    "bphigh": "high_bp_pct",
}
# Not here: transportation and food insecurity are published for counties and
# tracts but are blank for ZCTAs in the 2025 release.

PAGE = 50_000


def _shape(rows: list[dict]) -> pd.DataFrame:
    frame = pd.DataFrame(rows)
    out = pd.DataFrame({"zcta": frame["zcta5"].str.zfill(5)})
    out["population"] = pd.to_numeric(frame["totalpopulation"], errors="coerce").astype("Int64")
    out["adults"] = pd.to_numeric(frame["totalpop18plus"], errors="coerce").astype("Int64")
    for measure, column in MEASURES.items():
        out[column] = pd.to_numeric(frame.get(f"{measure}_crudeprev"), errors="coerce")
    return out


async def national(report: Report = no_report) -> pd.DataFrame:
    """Every ZCTA's PLACES measures (about 32,000 rows, cached after the first call)."""

    async def build() -> pd.DataFrame:
        select = ",".join(["zcta5", "totalpopulation", "totalpop18plus", *(f"{m}_crudeprev" for m in MEASURES)])
        rows: list[dict] = []
        async with client() as http:
            offset = 0
            while True:
                await report("CDC PLACES", None, f"{len(rows):,} ZCTAs so far")
                page = await get(
                    http,
                    f"{SOURCES['places'].url}.json",
                    params={"$select": select, "$limit": PAGE, "$offset": offset, "$order": "zcta5"},
                )
                batch = page.json()
                rows.extend(batch)
                if len(batch) < PAGE:
                    break
                offset += PAGE
        return await asyncio.to_thread(_shape, rows)

    frame, _ = await cache.frame("cdc-places-zcta-2025", build)
    return frame


async def for_state(state: str, report: Report = no_report) -> pd.DataFrame:
    """PLACES measures for a state's ZCTAs, plus ``diabetic_adults`` (adults × diabetes %)."""
    zctas = await state_zctas(state, report)
    measures = await national(report)
    frame = zctas[["zcta", "county_fips", "county_name"]].merge(measures, on="zcta", how="inner")
    frame["diabetic_adults"] = (frame["adults"].astype(float) * frame["diabetes_pct"] / 100).round().astype("Int64")
    return frame.sort_values("zcta").reset_index(drop=True)
