"""CMS Medicare Part D prescribers: who prescribes a drug class, and how much.

The "by Provider and Drug" table has one row per prescriber × drug (rows under
11 claims are suppressed by CMS); a state's GLP-1 class is ~32,000 rows, paged
5,000 at a time. Practice ZIP codes come from the "by Provider" table, fetched
with only the columns we need.
"""

from __future__ import annotations

import asyncio
import contextlib
import math
import time
from typing import NamedTuple

import pandas as pd

from . import cache
from .catalog import SOURCES
from .http import Report, client, get, no_report
from .states import state as resolve_state

PAGE = 5_000
CONCURRENCY = 3
#: CMS's API sometimes takes a minute per request: say so every few seconds.
HEARTBEAT = 5.0


class DrugClass(NamedTuple):
    label: str
    generics: tuple[str, ...]


#: Generic names exactly as CMS spells them (checked against the 2024 data).
CLASSES: dict[str, DrugClass] = {
    "glp1": DrugClass(
        "GLP-1 receptor agonists",
        (
            "Semaglutide",
            "Dulaglutide",
            "Tirzepatide",
            "Liraglutide",
            "Exenatide",
            "Exenatide Microspheres",
            "Insulin Degludec/Liraglutide",
            "Insulin Glargine/Lixisenatide",
        ),
    ),
    "sglt2": DrugClass(
        "SGLT2 inhibitors",
        (
            "Empagliflozin",
            "Empagliflozin/Linagliptin",
            "Empagliflozin/Metformin Hcl",
            "Dapagliflozin Propanediol",
            "Dapagliflozin/Saxagliptin Hcl",
            "Canagliflozin",
            "Canagliflozin/Metformin Hcl",
            "Ertugliflozin Pidolate",
            "Ertugliflozin/Metformin",
            "Ertugliflozin/Sitagliptin Phos",
            "Sotagliflozin",
        ),
    ),
    "dpp4": DrugClass(
        "DPP-4 inhibitors",
        (
            "Sitagliptin Phosphate",
            "Sitagliptin",
            "Sitagliptin Phos/Metformin Hcl",
            "Linagliptin",
            "Linagliptin/Metformin Hcl",
            "Saxagliptin Hcl",
            "Saxagliptin Hcl/Metformin Hcl",
            "Alogliptin Benzoate",
            "Alogliptin Benz/Metformin Hcl",
            "Alogliptin Benz/Pioglitazone",
        ),
    ),
}


def drug_class(name: str) -> DrugClass:
    key = name.strip().lower().replace("-", "").replace(" ", "")
    if key not in CLASSES:
        raise ValueError(f"Unknown drug class {name!r}. Use one of: {', '.join(CLASSES)}.")
    return CLASSES[key]


def _filters(state: str, generics: tuple[str, ...]) -> list[tuple[str, str]]:
    params = [
        ("filter[st][condition][path]", "Prscrbr_State_Abrvtn"),
        ("filter[st][condition][operator]", "="),
        ("filter[st][condition][value]", state),
        ("filter[g][condition][path]", "Gnrc_Name"),
        ("filter[g][condition][operator]", "IN"),
    ]
    params += [("filter[g][condition][value][]", g) for g in generics]
    return params


async def _paged(url: str, params: list[tuple[str, str]], step: str, report: Report, count_claims: bool) -> list[dict]:
    """Every row of a filtered CMS data-api query, CONCURRENCY pages at a time."""
    status: dict = {"pct": None, "detail": "asking CMS how many rows"}
    since = time.monotonic()

    async def say(pct: float | None, detail: str) -> None:
        nonlocal since
        status.update(pct=pct, detail=detail)
        since = time.monotonic()
        await report(step, pct, detail)

    async def heartbeat() -> None:
        while True:
            await asyncio.sleep(HEARTBEAT)
            waited = time.monotonic() - since
            if waited >= HEARTBEAT:
                await report(step, status["pct"], f"{status['detail']} · waiting on CMS {waited:.0f}s")

    beat = asyncio.create_task(heartbeat())
    try:
        async with client() as http:
            await say(None, status["detail"])
            stats = await get(http, f"{url}/stats", params=params)
            total = int(stats.json().get("found_rows") or 0)
            pages = max(1, math.ceil(total / PAGE))
            done = 0
            claims = 0
            gate = asyncio.Semaphore(CONCURRENCY)
            await say(0.0, f"{total:,} rows in {pages} page{'s' if pages > 1 else ''}")

            async def page(i: int) -> list[dict]:
                nonlocal done, claims
                async with gate:
                    response = await get(http, url, params=[*params, ("size", str(PAGE)), ("offset", str(i * PAGE))])
                rows = response.json()
                done += 1
                detail = f"page {done}/{pages}"
                if count_claims:
                    claims += sum(int(float(r.get("Tot_Clms") or 0)) for r in rows)
                    detail += f" · {claims / 1000:.0f}k claims"
                await say(done / pages, detail)
                return rows

            results = await asyncio.gather(*(page(i) for i in range(pages)))
    finally:
        beat.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await beat
    return [row for rows in results for row in rows]


def _shape_claims(rows: list[dict]) -> pd.DataFrame:
    frame = pd.DataFrame(rows)
    if frame.empty:
        return pd.DataFrame(
            columns=["npi", "last_name", "first_name", "city", "specialty", "brand", "generic", "claims", "fills_30d"]
        )
    number = lambda c: pd.to_numeric(frame[c], errors="coerce")  # noqa: E731
    return pd.DataFrame(
        {
            "npi": frame["Prscrbr_NPI"],
            "last_name": frame["Prscrbr_Last_Org_Name"],
            "first_name": frame["Prscrbr_First_Name"],
            "city": frame["Prscrbr_City"],
            "specialty": frame["Prscrbr_Type"],
            "brand": frame["Brnd_Name"],
            "generic": frame["Gnrc_Name"],
            "claims": number("Tot_Clms").astype("Int64"),
            "fills_30d": number("Tot_30day_Fills").round(1),
            "cost_usd": number("Tot_Drug_Cst").round(2),
            # Blank when CMS suppressed it (fewer than 11 beneficiaries).
            "beneficiaries": number("Tot_Benes").astype("Int64"),
            "claims_65_plus": number("GE65_Tot_Clms").astype("Int64"),
        }
    )


def _shape_providers(rows: list[dict]) -> pd.DataFrame:
    frame = pd.DataFrame(rows)
    return pd.DataFrame(
        {
            "npi": frame["Prscrbr_NPI"],
            "zip5": frame["Prscrbr_Zip5"].astype(str).str.zfill(5),
            "ruca": pd.to_numeric(frame["Prscrbr_RUCA"], errors="coerce"),
        }
    ).drop_duplicates("npi")


async def class_claims(state: str, class_name: str, report: Report = no_report) -> pd.DataFrame:
    """One row per prescriber × drug in the class, for prescribers in the state."""
    st = resolve_state(state)
    cls = drug_class(class_name)
    key = next(k for k, v in CLASSES.items() if v is cls)

    async def build() -> pd.DataFrame:
        rows = await _paged(
            SOURCES["partd"].url, _filters(st.abbr, cls.generics), f"Part D {cls.label}", report, count_claims=True
        )
        return await asyncio.to_thread(_shape_claims, rows)

    frame, _ = await cache.frame(f"cms-partd-2024-{key}-{st.abbr}", build)
    return frame


async def provider_zips(state: str, report: Report = no_report) -> pd.DataFrame:
    """Practice ZIP and RUCA code for every Part D prescriber in the state."""
    st = resolve_state(state)

    async def build() -> pd.DataFrame:
        params = [
            ("filter[Prscrbr_State_Abrvtn]", st.abbr),
            ("column", "Prscrbr_NPI,Prscrbr_Zip5,Prscrbr_RUCA"),
        ]
        rows = await _paged(SOURCES["partd_provider"].url, params, "Prescriber ZIP codes", report, count_claims=False)
        return await asyncio.to_thread(_shape_providers, rows)

    frame, _ = await cache.frame(f"cms-partd-provider-2024-{st.abbr}", build)
    return frame


async def prescribers(state: str, class_name: str, report: Report = no_report) -> pd.DataFrame:
    """Class claims per prescriber × drug, with each prescriber's practice ZIP."""
    claims = await class_claims(state, class_name, report)
    zips = await provider_zips(state, report)
    return claims.merge(zips, on="npi", how="left")


def by_prescriber(long: pd.DataFrame) -> pd.DataFrame:
    """One row per prescriber: class claims, beneficiaries, top brand, molecules."""
    if long.empty:
        return long
    ordered = long.sort_values("claims", ascending=False)
    first = ordered.drop_duplicates("npi").set_index("npi")
    grouped = long.groupby("npi")
    out = pd.DataFrame(
        {
            "last_name": first["last_name"],
            "first_name": first["first_name"],
            "specialty": first["specialty"],
            "city": first["city"],
            "zip5": first["zip5"],
            "class_claims": grouped["claims"].sum(),
            "class_beneficiaries": grouped["beneficiaries"].sum(min_count=1),
            "top_brand": first["brand"],
            "molecules": grouped["generic"].nunique(),
        }
    )
    return out.reset_index().sort_values("class_claims", ascending=False).reset_index(drop=True)
