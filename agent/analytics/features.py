"""The ZIP-area feature matrix behind the map: need, receptivity, barriers, resonance.

One row per ZCTA in a state with at least ``MIN_ADULTS`` adults, built from
public data (CDC PLACES, Census ACS, CMS Part D, HRSA, CDC SVI) and, when the
brand's data is in the data room, its new prescriptions by ZIP. The demo-pack
generator (data/demo/generate.py) computes its drivers with the same functions,
so the features the app shows are the ones the synthetic brand was built from.

The scorer (score.py) weighs the columns in ``FEATURES``; ``COLUMNS`` labels
every column for the inspector and layer legends.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass

import numpy as np
import pandas as pd
from publicdata import access, acs, partd, places
from publicdata.geo import state_zctas
from publicdata.http import Report, no_report

#: Smaller areas are left out: their rates are too noisy to rank.
MIN_ADULTS = 300
#: Counts under this are suppressed wherever they are shown (CMS cell-size rule).
SMALL_CELL = 11

EARTH_MILES = 3958.8
ENDO_RADIUS_MI = 30
CLASS_RADIUS_MI = 15


@dataclass(frozen=True)
class Column:
    key: str
    label: str
    unit: str
    group: str
    sources: tuple[str, ...]
    description: str = ""
    #: Holds a count of people or prescriptions: values under 11 are suppressed.
    count: bool = False

    def as_dict(self) -> dict:
        return {**asdict(self), "sources": list(self.sources)}


@dataclass(frozen=True)
class Feature:
    """A column the opportunity score can weigh. Weights run -1..1."""

    key: str
    weight: float
    transform: str = "none"

    def as_dict(self) -> dict:
        return asdict(self)


COLUMNS: dict[str, Column] = {
    c.key: c
    for c in [
        Column("zcta", "ZIP area", "", "place", ("gazetteer",)),
        Column("county_name", "County", "", "place", ("zcta_county",)),
        Column("lat", "Latitude", "°", "place", ("gazetteer",)),
        Column("lon", "Longitude", "°", "place", ("gazetteer",)),
        Column("adults", "Adults", "people", "need", ("places",), "Residents 18 and over", count=True),
        Column(
            "diabetic_adults",
            "Adults with diabetes",
            "people",
            "need",
            ("places",),
            "Adults × diagnosed diabetes %",
            count=True,
        ),
        Column("diabetes_pct", "Diabetes prevalence", "% of adults", "need", ("places",), "Diagnosed diabetes, crude"),
        Column("obesity_pct", "Obesity", "% of adults", "need", ("places",)),
        Column("age_45_64_pct", "Aged 45–64", "% of residents", "need", ("acs",)),
        Column("age_65_plus_pct", "Aged 65+", "% of residents", "need", ("acs",)),
        Column("spanish_at_home_pct", "Spanish at home", "% of residents", "people", ("acs",)),
        Column("median_income", "Median household income", "$", "people", ("acs",)),
        Column("uninsured_pct", "Uninsured", "% of residents", "barrier", ("acs",)),
        Column("medicaid_pct", "On Medicaid", "% of residents", "barrier", ("acs",)),
        Column(
            "hpsa_designated",
            "Primary-care shortage area",
            "flag",
            "barrier",
            ("hpsa",),
            "The county holds a designated primary-care HPSA",
        ),
        Column("svi_overall", "Social vulnerability", "percentile", "barrier", ("svi",), "County SVI, 0 to 1 (most)"),
        Column(
            "endos_within_30mi",
            "Endocrinologists within 30 mi",
            "prescribers",
            "receptivity",
            ("partd", "partd_provider"),
            "Part D endocrinologists practicing within 30 miles (straight line)",
        ),
        Column(
            "nearest_endo_mi",
            "Nearest endocrinologist",
            "miles",
            "receptivity",
            ("partd", "partd_provider"),
            "Straight-line miles to the nearest Part D endocrinologist",
        ),
        Column(
            "class_openness",
            "GLP-1 class openness",
            "claims per 1k aged 65+",
            "receptivity",
            ("partd", "partd_provider"),
            "GLP-1 class Part D claims written within 15 miles, per 1,000 residents 65+",
        ),
        Column(
            "brand_nbrx",
            "Brand new prescriptions",
            "NBRx",
            "current",
            ("brand",),
            "The brand's new-to-brand prescriptions over the period",
            count=True,
        ),
        Column(
            "brand_per_1k",
            "Brand NBRx per 1k diabetic adults",
            "per 1,000",
            "current",
            ("brand", "places"),
        ),
        Column(
            "resonance_index",
            "Resonance index",
            "state = 100",
            "current",
            ("brand", "places"),
            "Brand NBRx per diabetic adult, against the state's rate (100 = state average)",
        ),
    ]
}

#: What the opportunity score weighs by default: need and receptivity up,
#: barriers down, and today's resonance down (whitespace: high need where the
#: brand hasn't landed yet). The user moves the sliders; the agent can propose
#: weights (set_weights), and the driver model will in Phase 6.
FEATURES: list[Feature] = [
    Feature("diabetes_pct", 0.30),
    Feature("diabetic_adults", 0.20, "log1p"),
    Feature("age_45_64_pct", 0.15),
    Feature("endos_within_30mi", 0.20, "log1p"),
    Feature("class_openness", 0.25),
    Feature("hpsa_designated", -0.15),
    Feature("uninsured_pct", -0.10),
    Feature("svi_overall", 0.0),
    Feature("resonance_index", -0.25),
]


# ---------------------------------------------------------------- geometry


def miles(lat1: np.ndarray, lon1: np.ndarray, lat2: np.ndarray, lon2: np.ndarray) -> np.ndarray:
    """Great-circle miles between every point of set 1 (rows) and set 2 (columns)."""
    p1, p2 = np.radians(lat1)[:, None], np.radians(lat2)[None, :]
    dp = p2 - p1
    dl = np.radians(lon2)[None, :] - np.radians(lon1)[:, None]
    a = np.sin(dp / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * EARTH_MILES * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


# ---------------------------------------------------------------- features


def access_features(frame: pd.DataFrame, rx: pd.DataFrame) -> pd.DataFrame:
    """Endocrinologist access and GLP-1 class openness per area.

    ``frame`` has zcta, lat, lon, adults, age_65_plus_pct; ``rx`` is Part D
    prescriber × drug rows with zip5, npi, specialty and claims. Prescribers
    are placed at their practice ZIP's internal point.
    """
    points = frame[["zcta", "lat", "lon"]].rename(columns={"zcta": "zip5"})
    located = rx.merge(points, on="zip5", how="inner")

    # Endocrinologists: how many practice within 30 miles, and the nearest.
    endos = located[located["specialty"] == "Endocrinology"].drop_duplicates("npi")
    d_endo = miles(frame["lat"].to_numpy(), frame["lon"].to_numpy(), endos["lat"].to_numpy(), endos["lon"].to_numpy())
    frame["endos_within_30mi"] = (d_endo <= ENDO_RADIUS_MI).sum(axis=1)
    frame["nearest_endo_mi"] = d_endo.min(axis=1).round(1)
    frame["endo_access"] = np.log1p(frame["endos_within_30mi"])

    # GLP-1 class openness: class claims written within 15 miles per 1,000
    # residents 65+ there (Part D is Medicare). Local adoption of the class.
    claims_by_zip = located.groupby("zip5")["claims"].sum()
    claims = frame["zcta"].map(claims_by_zip).fillna(0).to_numpy()
    seniors = (frame["adults"] * frame["age_65_plus_pct"].fillna(15) / 100).to_numpy()
    near = miles(*(frame[c].to_numpy() for c in ("lat", "lon", "lat", "lon"))) <= CLASS_RADIUS_MI
    frame["class_claims_15mi"] = near @ claims
    frame["class_openness"] = (frame["class_claims_15mi"] / np.maximum(near @ seniors, 200) * 1000).round(1)
    return frame


async def public_frame(state: str, report: Report = no_report) -> tuple[pd.DataFrame, pd.DataFrame]:
    """The state's areas with public features, and its GLP-1 Part D rows (prescriber × drug)."""
    health = await places.for_state(state, report)
    people = await acs.for_state(state, report)
    reach = await access.for_state(state, report)
    rx = await partd.prescribers(state, "glp1", report)
    frame = (
        health.drop(columns=["county_name"])
        .merge(people.drop(columns=["county_fips", "county_name", "population"]), on="zcta")
        .merge(reach.drop(columns=["county_fips"]), on="zcta")
    )
    frame = frame[(frame["adults"] >= MIN_ADULTS) & frame["lat"].notna()].reset_index(drop=True)
    return frame, rx


def add_brand(frame: pd.DataFrame, nbrx_by_zip: pd.Series) -> tuple[pd.DataFrame, dict]:
    """The brand's NBRx per area, its rate per 1,000 diabetic adults and the resonance index.

    Areas with 1-10 NBRx are suppressed (count, rate and index left blank);
    zero stays zero. The index compares each area's rate with the state's.
    """
    counts = frame["zcta"].map(nbrx_by_zip).fillna(0).astype(float)
    small = (counts > 0) & (counts < SMALL_CELL)
    base = frame["diabetic_adults"].astype(float)
    rate = (counts / base.where(base > 0)) * 1000
    state_rate = counts.sum() / base[base > 0].sum() * 1000 if base.sum() else float("nan")
    frame["brand_nbrx"] = counts.where(~small).round().astype("Int64")
    frame["brand_per_1k"] = rate.where(~small).round(2)
    frame["resonance_index"] = (rate / state_rate * 100).where(~small).round(1)
    stats = {
        "brand_nbrx_total": int(counts.sum()),
        "areas_with_brand": int((counts > 0).sum()),
        "areas_suppressed": int(small.sum()),
        "state_per_1k": round(float(state_rate), 2),
    }
    return frame, stats


def area_table(frame: pd.DataFrame) -> pd.DataFrame:
    """The published columns, in COLUMNS order (those present)."""
    return frame[[k for k in COLUMNS if k in frame.columns]].copy()


# ---------------------------------------------------------------- prescribers


def _jitter(npi: pd.Series, spread: pd.Series) -> tuple[np.ndarray, np.ndarray]:
    """A stable offset per prescriber, so those sharing a ZIP don't stack."""
    key = pd.to_numeric(npi, errors="coerce").fillna(0).astype("int64").to_numpy()
    u = (key * 2654435761 % 2**32) / 2**32
    v = (key * 40503 % 65521) / 65521
    angle = 2 * np.pi * u
    radius = np.sqrt(v) * spread.to_numpy()
    return radius * np.sin(angle), radius * np.cos(angle)


def prescriber_points(
    per: pd.DataFrame, zctas: pd.DataFrame, hcp: pd.DataFrame | None = None
) -> tuple[pd.DataFrame, dict]:
    """One point per prescriber at their practice ZIP's internal point (jittered).

    ``per`` is partd.by_prescriber; ``zctas`` has zcta, lat, lon, land_sqmi.
    ``hcp`` (optional, the brand's activity) has npi, brand_rx and maybe
    class_rx: adds the brand's prescriptions and its share of the class.
    """
    where = zctas[["zcta", "lat", "lon", "land_sqmi"]].rename(columns={"zcta": "zip5"})
    out = per.merge(where, on="zip5", how="inner")
    # Within about half the ZIP's width, at most ~2 miles.
    spread = (np.sqrt(out["land_sqmi"].fillna(1).clip(lower=0.2)) / 2 / 69).clip(upper=0.03)
    dlat, dlon = _jitter(out["npi"], spread)
    out["lon"] = (out["lon"] + dlon / np.cos(np.radians(out["lat"]))).round(5)
    out["lat"] = (out["lat"] + dlat).round(5)
    out["name"] = (out["first_name"].fillna("").str.title() + " " + out["last_name"].fillna("").str.title()).str.strip()
    stats: dict = {"prescribers": len(out), "located_pct": round(len(out) / max(len(per), 1) * 100, 1)}

    columns = ["npi", "name", "specialty", "city", "zip5", "lat", "lon", "class_claims", "top_brand"]
    if hcp is not None and not hcp.empty:
        mine = hcp.groupby("npi").sum(numeric_only=True)
        out["brand_rx"] = out["npi"].map(mine["brand_rx"]).astype("Float64")
        if "class_rx" in mine:
            share = mine["brand_rx"] / mine["class_rx"].where(mine["class_rx"] > 0)
            out["brand_share"] = out["npi"].map(share).astype("Float64").round(3)
        small = (out["brand_rx"] > 0) & (out["brand_rx"] < SMALL_CELL)
        out["brand_rx"] = out["brand_rx"].where(~small).round().astype("Int64")
        if "brand_share" in out:
            out["brand_share"] = out["brand_share"].where(~small)
            columns.append("brand_share")
        columns.insert(columns.index("top_brand"), "brand_rx")
        stats |= {
            "with_brand_rx": int((out["brand_rx"].fillna(1) > 0).sum()),
            "brand_rx_suppressed": int(small.sum()),
        }
    out["city"] = out["city"].fillna("").str.title()
    return out[columns].sort_values("class_claims", ascending=False).reset_index(drop=True), stats


async def located_zctas(state: str, report: Report = no_report) -> pd.DataFrame:
    """Every ZCTA in the state with its internal point and land area (no population filter)."""
    return await state_zctas(state, report)
