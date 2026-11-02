"""Generate the Velarin demo pack: a year of synthetic brand data for Texas.

Velarin is a fictional once-weekly GLP-1 receptor agonist for adults with type
2 diabetes. Its brand data is simulated, but from real public features of each
Texas ZCTA (CDC PLACES, Census ACS, CMS Part D, HRSA, CDC SVI), through known
drivers plus noise, so an analysis of the pack finds real signal and the
driver model can be checked against the truth.

    make demo-pack            # or: uv run python data/demo/generate.py

Writes data/demo/velarin/ (the files a brand team would upload) and
data/demo/ground_truth.json (the drivers; never part of the pack). Public data
is fetched through agent/publicdata and cached in data/cache/ (gitignored);
the first run needs CENSUS_API_KEY and takes about two minutes.
"""

from __future__ import annotations

import asyncio
import json
import sys
import zipfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "agent"))  # the public-data library lives with the agent

from publicdata import access, acs, partd, places  # noqa: E402
from publicdata.catalog import SOURCES  # noqa: E402

PACK = HERE / "velarin"
SEED = 20261101
STATE = "TX"
BRAND = "Velarin"

WEEKS = 52
FIRST_WEEK = date(2025, 10, 6)  # Mondays through 2026-09-28: the latest drop
QUARTERS = ["2025Q4", "2026Q1", "2026Q2", "2026Q3"]
MIN_ADULTS = 300

#: The true model behind weekly new prescriptions (log scale, per diabetic
#: adult): coefficients on standardized features. Obesity and Spanish spoken
#: at home are deliberately absent: correlated with the drivers, but not causes.
DRIVERS = {
    "diabetes_pct": 0.45,
    "age_45_64_pct": 0.30,
    "endo_access": 0.35,
    "class_openness": 0.40,
    "hpsa_designated": -0.30,  # a 0/1 flag, not standardized
    "copay_friction": -0.35,
    "uninsured_pct": -0.15,
}
NOISE_SD = 0.18

#: Approximate centers of the Nielsen markets (DMAs) that cover Texas. Each
#: ZCTA is assigned to the nearest one: close to, not the same as, Nielsen's
#: county-based definitions.
DMAS = {
    "Dallas-Ft. Worth": (32.78, -96.80),
    "Houston": (29.76, -95.37),
    "San Antonio": (29.42, -98.49),
    "Austin": (30.27, -97.74),
    "Harlingen-Weslaco-Brownsville-McAllen": (26.19, -97.70),
    "El Paso": (31.76, -106.49),
    "Corpus Christi": (27.80, -97.40),
    "Waco-Temple-Bryan": (31.30, -96.90),
    "Tyler-Longview": (32.35, -95.30),
    "Lubbock": (33.58, -101.85),
    "Amarillo": (35.22, -101.83),
    "Odessa-Midland": (31.95, -102.18),
    "Beaumont-Port Arthur": (30.08, -94.13),
    "Abilene-Sweetwater": (32.45, -99.73),
    "Wichita Falls-Lawton": (33.91, -98.49),
    "Sherman-Ada": (33.64, -96.61),
    "Laredo": (27.53, -99.48),
    "San Angelo": (31.46, -100.44),
    "Victoria": (28.81, -97.00),
    "Shreveport": (32.90, -94.40),
}
#: Where the DTC campaign ran, and its flights (first week index, length).
DTC_FLIGHTS = {
    "Dallas-Ft. Worth": [(4, 8), (30, 8)],
    "Houston": [(4, 8), (30, 8)],
    "San Antonio": [(12, 6), (36, 6)],
    "Austin": [(12, 6), (36, 6)],
    "Harlingen-Weslaco-Brownsville-McAllen": [(20, 8)],
    "El Paso": [(20, 8)],
}
DTC_LIFT = 0.10

#: Counties where copay friction runs high beyond what coverage explains: the
#: Rio Grande Valley, Laredo and El Paso.
FRICTION_COUNTIES = {"48215", "48061", "48427", "48489", "48479", "48141"}

EARTH_MILES = 3958.8
#: Stamped into the PDF and the xlsx so regenerating gives identical bytes.
FILE_DATE = datetime(2026, 10, 1, tzinfo=UTC)


# ---------------------------------------------------------------- features


def miles(lat1: np.ndarray, lon1: np.ndarray, lat2: np.ndarray, lon2: np.ndarray) -> np.ndarray:
    """Great-circle miles between every point of set 1 (rows) and set 2 (columns)."""
    p1, p2 = np.radians(lat1)[:, None], np.radians(lat2)[None, :]
    dp = p2 - p1
    dl = np.radians(lon2)[None, :] - np.radians(lon1)[:, None]
    a = np.sin(dp / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * EARTH_MILES * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def z(series: pd.Series) -> pd.Series:
    filled = series.fillna(series.median())
    return (filled - filled.mean()) / filled.std()


async def load_features() -> tuple[pd.DataFrame, pd.DataFrame]:
    async def report(step: str, pct: float | None = None, detail: str | None = None) -> None:
        print(f"  {step}: {detail or ''}", flush=True)

    health = await places.for_state(STATE, report)
    people = await acs.for_state(STATE, report)
    reach = await access.for_state(STATE, report)
    rx = await partd.prescribers(STATE, "glp1", report)

    frame = (
        health.drop(columns=["county_name"])
        .merge(people.drop(columns=["county_fips", "county_name", "population"]), on="zcta")
        .merge(reach.drop(columns=["county_fips"]), on="zcta")
    )
    frame = frame[(frame["adults"] >= MIN_ADULTS) & frame["lat"].notna()].reset_index(drop=True)
    return frame, rx


def add_access_features(frame: pd.DataFrame, rx: pd.DataFrame) -> pd.DataFrame:
    points = frame[["zcta", "lat", "lon"]].rename(columns={"zcta": "zip5"})
    located = rx.merge(points, on="zip5", how="inner")

    # Endocrinologists: how many practice within 30 miles, and the nearest.
    endos = located[located["specialty"] == "Endocrinology"].drop_duplicates("npi")
    d_endo = miles(frame["lat"].to_numpy(), frame["lon"].to_numpy(), endos["lat"].to_numpy(), endos["lon"].to_numpy())
    frame["endos_within_30mi"] = (d_endo <= 30).sum(axis=1)
    frame["nearest_endo_mi"] = d_endo.min(axis=1).round(1)
    frame["endo_access"] = np.log1p(frame["endos_within_30mi"])

    # GLP-1 class openness: class claims written within 15 miles per 1,000
    # residents 65+ there (Part D is Medicare). Local adoption of the class.
    claims_by_zip = located.groupby("zip5")["claims"].sum()
    claims = frame["zcta"].map(claims_by_zip).fillna(0).to_numpy()
    seniors = (frame["adults"] * frame["age_65_plus_pct"].fillna(15) / 100).to_numpy()
    near = miles(*(frame[c].to_numpy() for c in ("lat", "lon", "lat", "lon"))) <= 15
    frame["class_claims_15mi"] = near @ claims
    frame["class_openness"] = (frame["class_claims_15mi"] / np.maximum(near @ seniors, 200) * 1000).round(1)

    # DMA: the nearest market center.
    centers = np.array(list(DMAS.values()))
    d_dma = miles(frame["lat"].to_numpy(), frame["lon"].to_numpy(), centers[:, 0], centers[:, 1])
    frame["dma"] = np.array(list(DMAS))[d_dma.argmin(axis=1)]
    return frame


def add_latent(frame: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    # Copay friction: worse coverage and lower income, plus a regional effect.
    regional = frame["county_fips"].isin(FRICTION_COUNTIES).astype(float)
    frame["copay_friction"] = (
        0.5 * z(frame["medicaid_pct"])
        + 0.4 * z(frame["uninsured_pct"])
        - 0.3 * z(np.log(frame["median_income"].astype(float).clip(lower=15_000)))
        + 1.1 * regional
        + rng.normal(0, 0.3, len(frame))
    )
    # Spatially smooth noise: a county effect plus a smaller ZCTA effect.
    counties = frame["county_fips"].unique()
    county_effect = dict(zip(counties, rng.normal(0, 1, len(counties)), strict=True))
    noise = 0.7 * frame["county_fips"].map(county_effect) + 0.3 * rng.normal(0, 1, len(frame))

    log_rate = NOISE_SD * noise
    for feature, beta in DRIVERS.items():
        value = frame[feature].astype(float) if feature == "hpsa_designated" else z(frame[feature])
        log_rate = log_rate + beta * value
    frame["log_resonance"] = log_rate
    return frame


# ---------------------------------------------------------------- brand data


def weeks() -> list[date]:
    return [FIRST_WEEK + timedelta(weeks=i) for i in range(WEEKS)]


def dtc(frame: pd.DataFrame, rng: np.random.Generator) -> tuple[pd.DataFrame, dict[str, np.ndarray]]:
    """Weekly DTC spend per market, and each market's lift on new prescriptions."""
    rows = []
    lift = {}
    week_list = weeks()
    for dma in DMAS:
        spend = np.zeros(WEEKS)
        for start, length in DTC_FLIGHTS.get(dma, []):
            size = 1.0 if dma in ("Dallas-Ft. Worth", "Houston") else 0.55
            spend[start : start + length] = rng.uniform(140_000, 190_000, length) * size
        adstock = np.zeros(WEEKS)
        for w in range(WEEKS):
            adstock[w] = spend[w] + (0.6 * adstock[w - 1] if w else 0)
        lift[dma] = 1 + DTC_LIFT * (adstock / adstock.max() if adstock.max() else adstock)
        if not spend.any():
            continue
        cpm = rng.uniform(10.5, 13.5)
        for w in np.flatnonzero(spend):
            impressions = int(spend[w] / cpm * 1000)
            rows.append(
                {
                    "dma": dma,
                    "week_start": week_list[w].isoformat(),
                    "impressions": impressions,
                    "clicks": int(impressions * rng.uniform(0.0025, 0.0055)),
                    "spend_usd": round(float(spend[w]), 2),
                }
            )
    return pd.DataFrame(rows), lift


def nbrx(frame: pd.DataFrame, lift: dict[str, np.ndarray], rng: np.random.Generator) -> pd.DataFrame:
    """Weekly new (NBRx) and total (TRx) prescriptions per ZIP."""
    t = np.arange(WEEKS)
    ramp = 1 / (1 + np.exp(-(t + 26 - 34) / 10))  # ~6 months after launch at week 0
    season = 1 + 0.06 * np.cos(2 * np.pi * (t - 13) / 52)  # a January lift
    # Statewide new patients reach ~2,400 a week by the end of the year.
    base = 0.85 / 1000 / (ramp[-1] * np.exp(frame["log_resonance"]).mean())
    rate = (frame["diabetic_adults"].astype(float) * base * np.exp(frame["log_resonance"])).to_numpy()
    markets = np.stack([lift[d] for d in frame["dma"]])
    expected = rate[:, None] * ramp[None, :] * season[None, :] * markets
    new = rng.poisson(expected)

    # Patients stay on therapy ~65 weeks on average and fill monthly.
    active = np.zeros_like(expected)
    for w in range(WEEKS):
        prior = active[:, w - 1] if w else expected[:, 0] * 18  # patients started before the window
        active[:, w] = prior * 0.985 + new[:, w]
    total = rng.poisson(active / 4.0) + new

    week_list = [w.isoformat() for w in weeks()]
    return pd.DataFrame(
        {
            "week_start": np.tile(week_list, len(frame)),
            "zip5": np.repeat(frame["zcta"].to_numpy(), WEEKS),
            "brand": BRAND,
            "nbrx": new.ravel(),
            "trx": total.ravel(),
        }
    )


def hub(frame: pd.DataFrame, weekly: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """Monthly hub services by ZIP3: enrollments → approvals → starts."""
    friction = frame.set_index("zcta")["copay_friction"]
    w = weekly.assign(
        month=pd.to_datetime(weekly["week_start"]).dt.strftime("%Y-%m"),
        zip3=weekly["zip5"].str[:3],
        friction=weekly["zip5"].map(friction),
    )
    w["weighted"] = w["friction"] * w["nbrx"]
    g = w.groupby(["zip3", "month"]).agg(nbrx=("nbrx", "sum"), weighted=("weighted", "sum")).reset_index()
    g["friction"] = (g["weighted"] / g["nbrx"].where(g["nbrx"] > 0)).fillna(0)
    enrollments = rng.poisson(0.42 * g["nbrx"])
    approvals = rng.binomial(enrollments, np.clip(0.80 - 0.06 * g["friction"], 0.4, 0.95))
    abandonment = 1 / (1 + np.exp(-(-1.6 + 0.85 * g["friction"])))
    starts = rng.binomial(approvals, 1 - abandonment)
    out = pd.DataFrame(
        {
            "zip3": g["zip3"],
            "month": g["month"],
            "enrollments": enrollments,
            "pa_approvals": approvals,
            "starts": starts,
        }
    )
    out["abandonment_rate"] = (1 - out["starts"] / out["pa_approvals"].where(out["pa_approvals"] > 0)).round(3)
    return out[out["enrollments"] > 0].reset_index(drop=True)


SPECIALTY_AFFINITY = {"Endocrinology": 1.8, "Internal Medicine": 1.0, "Family Practice": 1.0, "Family Medicine": 1.0}


def hcp_activity(frame: pd.DataFrame, weekly: pd.DataFrame, rx: pd.DataFrame, rng: np.random.Generator):
    """Quarterly activity per prescriber: brand Rx, class Rx, rep calls, samples."""
    doctors = partd.by_prescriber(rx)
    doctors = doctors[doctors["zip5"].isin(set(frame["zcta"])) & (doctors["class_claims"] >= 40)].reset_index(drop=True)
    metro_core = frame.set_index("zcta")["dma"].isin(["Dallas-Ft. Worth", "Houston"])
    doctors["metro"] = doctors["zip5"].map(metro_core).fillna(False).to_numpy()

    # Reps call on the biggest class writers, and more often in the two
    # largest metros (where coverage saturates).
    decile = pd.qcut(doctors["class_claims"].rank(method="first"), 10, labels=False)
    call_rate = np.select([decile >= 9, decile >= 7, decile >= 4], [6.5, 3.5, 1.2], 0.3) * np.where(
        doctors["metro"], 1.35, 1.0
    )
    affinity = doctors["specialty"].map(SPECIALTY_AFFINITY).fillna(0.75).to_numpy()

    quarter = pd.PeriodIndex(pd.to_datetime(weekly["week_start"]), freq="Q").astype(str)
    trx_q = weekly.assign(quarter=quarter).groupby(["zip5", "quarter"])["trx"].sum()

    rows = []
    for qi, q in enumerate(QUARTERS):
        growth = 1 + 0.03 * qi
        class_rx = rng.poisson(doctors["class_claims"].to_numpy() / 4 * 2.2 * growth)
        calls = rng.poisson(call_rate)
        weight = class_rx * affinity * (1 + 0.25 * np.log1p(calls)) * rng.lognormal(0, 0.35, len(doctors))
        share = weight / pd.Series(weight).groupby(doctors["zip5"].to_numpy()).transform("sum").to_numpy()
        # Two thirds of the ZIP's TRx is written by these prescribers; the rest by others.
        zip_trx = np.array([trx_q.get((z5, q), 0) for z5 in doctors["zip5"]])
        brand_rx = rng.poisson(np.nan_to_num(share) * zip_trx * 0.66)
        rows.append(
            pd.DataFrame(
                {
                    "npi": doctors["npi"],
                    "quarter": q,
                    "brand_rx": brand_rx,
                    "class_rx": class_rx,
                    "rep_calls": calls,
                    "samples": rng.poisson(calls * 2.2),
                }
            )
        )
    return pd.concat(rows, ignore_index=True), doctors


# ---------------------------------------------------------------- insights

TERRITORY = {
    "Dallas-Ft. Worth": "DFW",
    "Houston": "HOU",
    "San Antonio": "SAT",
    "Austin": "AUS",
    "Harlingen-Weslaco-Brownsville-McAllen": "RGV",
    "El Paso": "ELP",
    "Corpus Christi": "CRP",
    "Laredo": "LRD",
}

#: What reps hear, by theme. {dr} is the prescriber's public name (CMS).
THEMES = {
    "copay": [
        "{dr} says patients balk at the copay once the savings card cap is reached; two dropped off at pickup this month.",
        "Office manager reports several Velarin scripts abandoned at the pharmacy over out-of-pocket cost.",
        "{dr}: 'They like the drug, they can't afford the copay after month three.' Asked about the bridge program.",
        "Staff unaware of the copay card; left cards and hub enrollment forms.",
    ],
    "weekly": [
        "{dr} likes the once-weekly dosing; fewer adherence calls than with daily orals.",
        "Endo team prefers the weekly pen for patients already on several daily pills.",
        "{dr} moving stable patients to Velarin for the weekly schedule; asked for titration guide.",
    ],
    "prior_auth": [
        "Prior authorization for Velarin still takes 5-7 days with the Medicaid plans here; staff frustrated.",
        "{dr} says PA paperwork is the main reason they default to the preferred GLP-1.",
        "Step edit requires metformin failure documentation; office wants a PA checklist.",
    ],
    "spanish": [
        "{dr} asked again for Spanish-language starter kits; current patient materials are English only.",
        "Most patients at this clinic prefer Spanish; requested bilingual injection guides.",
        "Front desk translates the savings card terms for patients; asked for Spanish copies.",
    ],
    "injection": [
        "Older patients nervous about self-injecting; the nurse demo with the trainer pen helped.",
        "{dr} reports injection hesitancy in new starts; wants a short video for patients.",
    ],
    "samples": [
        "Office ran out of starter samples two weeks before the next drop.",
        "{dr} asked for more samples; uses them to start patients while PA is pending.",
    ],
    "competitor": [
        "{dr} mentions the Mounjaro savings program is easier to explain to patients.",
        "Heavy Ozempic loyalty in this practice; open to Velarin for patients with GI issues on it.",
    ],
    "gi": [
        "A few patients reported nausea in the first weeks; slower titration helped.",
        "{dr} wants clearer guidance on managing GI side effects during titration.",
    ],
}

#: Notes that slipped patient identifiers in: the PHI shield must catch these.
PHI_NOTES = [
    "Pt Maria Gonzalez (DOB 03/14/1961, MRN 4481234) stopped after two doses because of cost; {dr} asked us to call her at 956-555-0142.",
    "{dr} mentioned patient Robert Kline, SSN 123-45-6789, needs a PA resubmission.",
    "Patient John Alvarez, DOB 7/2/1958, lives at 1420 Palm Ave, McAllen; missed two fills.",
]


def theme_weights(row: pd.Series) -> dict[str, float]:
    friction_high = row["copay_friction"] > 0.9
    return {
        "copay": 0.05 + (0.30 if friction_high else 0.0),
        "weekly": 0.16 * (2.0 if row["specialty"] == "Endocrinology" else 1.0),
        "prior_auth": 0.07 + (0.10 if row["medicaid_pct"] > 25 else 0.0),
        "spanish": 0.02 + (0.24 if row["spanish_at_home_pct"] > 50 else 0.0),
        "injection": 0.06 + (0.08 if row["age_65_plus_pct"] > 20 else 0.0),
        "samples": 0.05,
        "competitor": 0.06 + (0.06 if row["dma"] in ("Dallas-Ft. Worth", "Houston") else 0.0),
        "gi": 0.06,
    }


def call_notes(frame: pd.DataFrame, doctors: pd.DataFrame, activity: pd.DataFrame, rng: np.random.Generator):
    calls = activity.groupby("npi")["rep_calls"].sum()
    who = doctors.assign(calls=doctors["npi"].map(calls).fillna(0))
    who = who[who["calls"] > 0].merge(
        frame[["zcta", "dma", "copay_friction", "medicaid_pct", "spanish_at_home_pct", "age_65_plus_pct"]],
        left_on="zip5",
        right_on="zcta",
    )
    picks = who.sample(n=640, replace=True, weights=who["calls"], random_state=SEED).reset_index(drop=True)
    days = rng.integers(0, WEEKS * 7, len(picks))
    rows = []
    for i, row in picks.iterrows():
        weights = theme_weights(row)
        theme = rng.choice(list(weights), p=np.array(list(weights.values())) / sum(weights.values()))
        template = THEMES[theme][rng.integers(len(THEMES[theme]))]
        rows.append(
            {
                "call_date": (FIRST_WEEK + timedelta(days=int(days[i]))).isoformat(),
                "npi": row["npi"],
                "rep_territory": f"{TERRITORY.get(row['dma'], 'TX')}-{1 + int(row['npi'][-1]) % 4}",
                "note": template.format(dr=f"Dr. {str(row['last_name']).title()}"),
            }
        )
    for k, template in enumerate(PHI_NOTES):
        row = picks[picks["dma"] == "Harlingen-Weslaco-Brownsville-McAllen"].iloc[k]
        rows.append(
            {
                "call_date": (FIRST_WEEK + timedelta(days=300 + k * 9)).isoformat(),
                "npi": row["npi"],
                "rep_territory": "RGV-1",
                "note": template.format(dr=f"Dr. {str(row['last_name']).title()}"),
            }
        )
    notes = pd.DataFrame(rows).sort_values("call_date").reset_index(drop=True)
    notes.insert(0, "note_id", [f"CN-{i + 1:05d}" for i in range(len(notes))])
    return notes


def field_insights_pdf(path: Path, frame: pd.DataFrame, weekly: pd.DataFrame, hubs: pd.DataFrame) -> None:
    from fpdf import FPDF  # noqa: PLC0415 - generator-only dependency

    by_dma = weekly.merge(frame[["zcta", "dma"]], left_on="zip5", right_on="zcta").groupby("dma")["nbrx"].sum()
    rgv = hubs[hubs["zip3"].isin(["785", "780"])]
    rgv_abandon = 1 - rgv["starts"].sum() / max(rgv["pa_approvals"].sum(), 1)
    state_abandon = 1 - hubs["starts"].sum() / max(hubs["pa_approvals"].sum(), 1)

    pdf = FPDF(format="Letter")
    pdf.set_creation_date(FILE_DATE)
    pdf.set_margins(22, 20, 22)
    pdf.add_page()
    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(0, 10, "Velarin Field Insights: Texas, Q3 2026", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "I", 9)
    pdf.cell(
        0,
        6,
        "Synthetic demo document. Velarin is a fictional brand; not real field reports.",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(4)

    def heading(text: str) -> None:
        pdf.set_font("Helvetica", "B", 12)
        pdf.cell(0, 8, text, new_x="LMARGIN", new_y="NEXT")

    def para(text: str) -> None:
        pdf.set_font("Helvetica", "", 10)
        pdf.multi_cell(0, 5.2, text, new_x="LMARGIN", new_y="NEXT")
        pdf.ln(2)

    def quote(text: str, who: str) -> None:
        pdf.set_font("Helvetica", "I", 10)
        pdf.set_x(30)
        pdf.multi_cell(0, 5.2, f'"{text}"  - {who}', new_x="LMARGIN", new_y="NEXT")
        pdf.ln(1.5)

    top = by_dma.sort_values(ascending=False)
    heading("Summary")
    para(
        f"New patient starts grew through the quarter. {top.index[0]} and {top.index[1]} lead on volume; "
        f"the Rio Grande Valley grows quickly but loses more patients between approval and "
        f"first fill than anywhere else: {rgv_abandon:.0%} of approved patients never started, against "
        f"{state_abandon:.0%} statewide. Endocrinologists remain our strongest advocates."
    )
    heading("1. Copay friction in the Rio Grande Valley")
    para(
        "Reps across RGV and Laredo hear the same story: patients start, then stop when the savings card "
        "cap is reached or at the first pharmacy pickup. Hub data confirms the drop between approval and start."
    )
    quote("They like the drug, they can't afford the copay after month three.", "internist, McAllen")
    quote("Half my Velarin scripts never get picked up.", "family physician, Brownsville")
    heading("2. Endocrinologists like the weekly schedule")
    para(
        "Endocrinology practices in Dallas, Houston and San Antonio report fewer adherence calls after moving "
        "patients from daily orals to the once-weekly pen. Where an endocrinologist is close by, primary care "
        "follows their lead."
    )
    quote("Weekly is the easiest regimen I can hand a patient who is already on six pills.", "endocrinologist, Houston")
    heading("3. Bilingual materials")
    para(
        "Clinics in South Texas and El Paso ask for Spanish-language starter kits and injection guides. "
        "Front-desk staff are translating savings card terms themselves."
    )
    heading("4. Access and prior authorization")
    para(
        "Medicaid plans still require 5-7 days for prior authorization. Rural West Texas offices, often in "
        "primary-care shortage areas, have the least staff time for PA paperwork."
    )
    heading("5. Requests from the field")
    para(
        "- Spanish starter kits and a short injection video.\n"
        "- A copay bridge for patients who reach the savings card cap.\n"
        "- More starter samples for offices waiting on PA.\n"
        "- A PA checklist for the Medicaid step edit."
    )
    pdf.output(str(path))


# ---------------------------------------------------------------- PHI trap

FIRST = ["Ana", "Luis", "Grace", "Omar", "Helen", "Diego", "Rosa", "Peter", "Lena", "Marco", "Ivy", "Tomas"]
LAST = ["Reyes", "Okafor", "Lindqvist", "Haddad", "Nguyen", "Barrera", "Castillo", "Moreau", "Silva", "Ward"]


def pharmacy_followups(frame: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """A patient-level file that must never get past the PHI shield (fictional people)."""
    zips = frame[frame["dma"] == "Harlingen-Weslaco-Brownsville-McAllen"]["zcta"].to_numpy()
    n = 40
    birth = [date(1948, 1, 1) + timedelta(days=int(d)) for d in rng.integers(0, 365 * 30, n)]
    return pd.DataFrame(
        {
            "patient_name": [f"{rng.choice(FIRST)} {rng.choice(LAST)}" for _ in range(n)],
            "dob": [b.strftime("%m/%d/%Y") for b in birth],
            "mrn": [f"MRN{rng.integers(1_000_000, 9_999_999)}" for _ in range(n)],
            "phone": [f"956-555-{rng.integers(100, 9999):04d}" for _ in range(n)],
            "zip5": rng.choice(zips, n),
            "last_fill": [(date(2026, 9, 1) + timedelta(days=int(d))).isoformat() for d in rng.integers(0, 28, n)],
            "days_late": rng.integers(3, 45, n),
        }
    )


# ---------------------------------------------------------------- output


def freeze_zip(path: Path) -> None:
    """Rewrite an xlsx (a zip) with fixed entry dates and document properties."""
    stamp = FILE_DATE.strftime("%Y-%m-%dT%H:%M:%SZ")
    with zipfile.ZipFile(path) as source:
        entries = [(info, source.read(info)) for info in source.infolist()]
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as target:
        for info, data in entries:
            if info.filename == "docProps/core.xml":
                text = data.decode()
                for tag in ("dcterms:created", "dcterms:modified"):
                    start = text.find(f"<{tag}")
                    if start >= 0:
                        open_end = text.index(">", start) + 1
                        close = text.index(f"</{tag}>", open_end)
                        text = text[:open_end] + stamp + text[close:]
                data = text.encode()
            fixed = zipfile.ZipInfo(info.filename, date_time=FILE_DATE.timetuple()[:6])
            fixed.compress_type = zipfile.ZIP_DEFLATED
            target.writestr(fixed, data)


PACK_README = """# Velarin demo pack (synthetic)

Velarin is a **fictional** once-weekly GLP-1 receptor agonist for adults with
type 2 diabetes. Every file here is synthetic, generated by
`data/demo/generate.py` from real public features of Texas ZIP areas (CDC
PLACES, Census ACS, CMS Part D, HRSA, CDC SVI). Prescriber NPIs and names are
public CMS data; their Velarin activity is simulated. Not medical advice.

| File | Grain | What it holds |
|---|---|---|
| `nbrx_by_zip_weekly.csv` | ZIP × week | New-to-brand (`nbrx`) and total (`trx`) prescriptions, Oct 2025 – Sep 2026 |
| `hcp_activity.xlsx` | NPI × quarter | Brand Rx, GLP-1 class Rx (all payers), rep calls, samples |
| `hub_enrollments.csv` | ZIP3 × month | Hub enrollments → PA approvals → starts, abandonment rate |
| `dtc_campaign.csv` | market (DMA) × week | Impressions, clicks, spend (flight weeks only) |
| `call_notes.csv` | call | Rep call notes (free text) |
| `field_insights.pdf` | document | Q3 field insights memo |
| `pharmacy_followups.csv` | patient | **Patient-level identifiers (fictional).** The PHI shield must block it |

Counts under 11 are left in on purpose: the PHI shield flags them, and every
score, chart and export suppresses them. DMAs are approximate (nearest market
center, not Nielsen's county definitions). Three call notes contain patient
identifiers, for the shield to redact.
"""


def main() -> None:
    rng = np.random.default_rng(SEED)
    print("Loading public features (cached after the first run)…")
    frame, rx = asyncio.run(load_features())
    frame = add_access_features(frame, rx)
    frame = add_latent(frame, rng)

    print(f"Simulating {BRAND} for {len(frame):,} Texas ZCTAs × {WEEKS} weeks…")
    campaign, lift = dtc(frame, rng)
    weekly = nbrx(frame, lift, rng)
    hubs = hub(frame, weekly, rng)
    activity, doctors = hcp_activity(frame, weekly, rx, rng)
    notes = call_notes(frame, doctors, activity, rng)

    PACK.mkdir(parents=True, exist_ok=True)
    weekly.to_csv(PACK / "nbrx_by_zip_weekly.csv", index=False)
    hubs.to_csv(PACK / "hub_enrollments.csv", index=False)
    campaign.to_csv(PACK / "dtc_campaign.csv", index=False)
    notes.to_csv(PACK / "call_notes.csv", index=False)
    pharmacy_followups(frame, rng).to_csv(PACK / "pharmacy_followups.csv", index=False)
    with pd.ExcelWriter(PACK / "hcp_activity.xlsx", engine="openpyxl") as xlsx:
        activity.to_excel(xlsx, sheet_name="HCP activity", index=False)
        pd.DataFrame(
            {
                "column": ["npi", "quarter", "brand_rx", "class_rx", "rep_calls", "samples"],
                "meaning": [
                    "Prescriber NPI",
                    "Calendar quarter",
                    f"{BRAND} prescriptions written (all payers)",
                    "GLP-1 class prescriptions written (all payers)",
                    "Rep calls (in person or virtual)",
                    "Starter sample units left",
                ],
            }
        ).to_excel(xlsx, sheet_name="Fields", index=False)
    freeze_zip(PACK / "hcp_activity.xlsx")
    field_insights_pdf(PACK / "field_insights.pdf", frame, weekly, hubs)
    (PACK / "README.md").write_text(PACK_README)

    truth = {
        "brand": BRAND,
        "state": STATE,
        "seed": SEED,
        "weeks": [weeks()[0].isoformat(), weeks()[-1].isoformat()],
        "outcome": "log weekly NBRx per diabetic adult (before launch ramp, season and DTC lift)",
        "drivers": DRIVERS,
        "noise_sd": NOISE_SD,
        "not_drivers": ["obesity_pct", "spanish_at_home_pct", "checkup_pct", "svi_overall"],
        "features": {
            "diabetes_pct": "CDC PLACES diagnosed diabetes, crude % of adults",
            "age_45_64_pct": "ACS share of residents aged 45-64",
            "endo_access": "log(1 + endocrinologists practicing within 30 miles), from Part D prescribers",
            "class_openness": "GLP-1 class Part D claims within 15 miles per 1,000 residents 65+",
            "hpsa_designated": "county has a designated primary-care HPSA (HRSA), 0/1",
            "copay_friction": "latent: Medicaid %, uninsured %, low income, plus a Rio Grande Valley / Laredo / El Paso effect",
            "uninsured_pct": "ACS % uninsured",
        },
        "dtc": {"lift_at_peak_adstock": DTC_LIFT, "adstock_decay": 0.6, "flights": DTC_FLIGHTS},
        "hcp": "brand share of a ZIP's TRx per prescriber ∝ class Rx × specialty affinity × (1 + 0.25·log1p(rep calls))",
        "hub": "abandonment = logistic(-1.6 + 0.85 × copay_friction)",
        "sources": {k: SOURCES[k].cite() for k in ("places", "acs", "partd", "partd_provider", "hpsa", "svi")},
    }
    (HERE / "ground_truth.json").write_text(json.dumps(truth, indent=2) + "\n")

    end = weekly[weekly["week_start"] == weeks()[-1].isoformat()]
    print(
        f"Wrote {PACK.relative_to(ROOT)}/: {len(weekly):,} ZIP-weeks "
        f"(last week {end['nbrx'].sum():,} NBRx, {end['trx'].sum():,} TRx; "
        f"{(weekly['nbrx'].between(1, 10)).mean():.0%} of ZIP-weeks are small cells), "
        f"{activity['npi'].nunique():,} prescribers, {len(notes)} call notes, {len(hubs)} hub rows."
    )


if __name__ == "__main__":
    main()
