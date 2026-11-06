"""What outreach could buy in each focus area: response curves per channel. A
trusted script: Resonance's tools run it in the sandbox (no approval needed),
and its output streams to the Console.

    python3 channels.py <input dir> <plan json>

The input directory holds what plan_channels wrote: ``focus.csv`` (the
approved areas and their facts) and ``config.json``, plus whichever of these
the brand's data supports: ``hcp.csv`` (activity by prescriber and quarter),
``prescribers.csv`` (where they practice), ``dtc.csv`` and ``nbrx_dma.csv``
(the campaign and new prescriptions by market and week), ``hub.csv`` (hub
approvals and starts by ZIP3).

Every curve has the same saturating shape, ``ceiling × (1 − exp(−spend /
scale))`` in new patients (NBRx) a year, so the optimizer can split a budget
across them (analytics/optimizer.py). Two channels are fitted to the brand's
history; the rest are sized from each area's facts with benchmark assumptions,
and say so:

- rep: rep and peer education. The response of brand Rx to rep calls, fitted
  across prescribers and quarters, applied to the area's top class writers at
  their current call levels: where reps already call often, the next call buys
  little (saturation).
- digital: geo-targeted digital. The lift of weekly NBRx with adstocked
  campaign spend, fitted across markets and weeks, at the area's intensity.
  Returns are assumed to fade past the largest flight seen. Areas whose market
  already ran the campaign overlap with it.
- events, pharmacy, copay, bilingual: benchmarks (ASSUMPTIONS), sized by the
  area's people, hub abandonment and language.
"""

from __future__ import annotations

import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

CHANNELS = {
    "rep": "Rep & peer education",
    "digital": "Geo-targeted digital",
    "events": "Community screening events",
    "pharmacy": "Pharmacy partnerships",
    "copay": "Hub & copay awareness",
    "bilingual": "Bilingual materials",
}

#: Benchmarks for what the brand's data can't fit. Every curve built from one
#: is marked "assumed"; the outreach-playbook skill explains each.
ASSUMPTIONS = {
    "cost_per_call": (220.0, "USD per rep call, fully loaded"),
    "targets_per_area": (25, "prescribers a rep plan covers per area (top class writers)"),
    "extra_calls_max": (8.0, "extra calls per target per quarter, at most"),
    "rep_gamma": (0.15, "brand Rx response to log(1 + calls), when there's no activity data to fit"),
    "adstock_decay": (0.6, "weekly carry-over of campaign spend"),
    "digital_beta": (0.02, "NBRx lift per $100k of market adstock, when there's no campaign to fit"),
    "digital_cap": (1.5, "returns fade past this multiple of the largest flight seen"),
    "digital_overlap": (0.7, "ceiling kept where the market already ran the campaign"),
    "event_cost": (7500.0, "USD per community screening event"),
    "event_screened": (60, "people screened per event"),
    "event_yield": (0.02, "new patients per person screened, at state-average prevalence"),
    "events_per_10k_adults": (2.0, "events an area can host a year, per 10,000 adults"),
    "events_max": (24, "events a year in one area, at most"),
    "pharmacy_recovery": (0.3, "share of abandoned first fills pharmacy partners can recover"),
    "pharmacy_scale": (30000.0, "USD a year to reach ~63% of that"),
    "copay_recovery": (0.35, "share of abandoned starts copay-card awareness can recover"),
    "copay_scale": (20000.0, "USD a year to reach ~63% of that"),
    "copay_min_abandonment": (0.25, "hub abandonment at which copay outreach is worth it"),
    "bilingual_lift": (0.10, "lift on potential among Spanish speakers"),
    "bilingual_scale": (12000.0, "USD a year to reach ~63% of that"),
    "bilingual_min_spanish": (30.0, "% speaking Spanish at home for bilingual materials"),
    "radius_mi": (10.0, "prescribers within this distance serve an area"),
}

QUARTERS_PER_YEAR = 4
WEEKS_PER_YEAR = 52
EARTH_MILES = 3958.8


def say(text: str) -> None:
    print(text, flush=True)


def value(name: str, overrides: dict | None = None) -> float:
    return float((overrides or {}).get(name, ASSUMPTIONS[name][0]))


def miles(lat1, lon1, lat2, lon2) -> np.ndarray:
    p1, p2 = np.radians(np.asarray(lat1, float))[:, None], np.radians(np.asarray(lat2, float))[None, :]
    dl = np.radians(np.asarray(lon2, float))[None, :] - np.radians(np.asarray(lon1, float))[:, None]
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(dl / 2) ** 2
    return 2 * EARTH_MILES * np.arcsin(np.sqrt(np.clip(a, 0, 1)))


def fit_curve(spend: np.ndarray, lift: np.ndarray) -> tuple[float, float]:
    """``(ceiling, scale)`` of the saturating curve closest to these points (least squares).

    The scale stays within the spend modeled, so the curve saturates where the
    points end instead of extrapolating past them.
    """
    spend, lift = np.asarray(spend, float), np.asarray(lift, float)
    if lift.max() <= 0:
        return 0.0, max(float(spend.max()), 1.0)
    best = (math.inf, 0.0, 1.0)
    for scale in np.geomspace(spend.max() / 50, spend.max(), 240):
        f = 1 - np.exp(-spend / scale)
        ceiling = float((f * lift).sum() / (f * f).sum())
        sse = float(((ceiling * f - lift) ** 2).sum())
        if sse < best[0]:
            best = (sse, ceiling, float(scale))
    return best[1], best[2]


# ---------------------------------------------------------------- fits


def fit_rep(hcp: pd.DataFrame) -> dict:
    """log(1 + brand Rx) on log(1 + class Rx), log(1 + rep calls) and the quarter (OLS).

    Class volume is a free covariate: reps call the biggest writers most, and
    forcing brand Rx to scale one-for-one with class Rx would read that as calls
    doing harm.
    """
    d = hcp[(hcp["class_rx"] > 0) & hcp["rep_calls"].notna()]
    quarters = sorted(d["quarter"].astype(str).unique())
    columns = [np.ones(len(d)), np.log1p(d["class_rx"]), np.log1p(d["rep_calls"])]
    columns += [(d["quarter"].astype(str) == q).astype(float).to_numpy() for q in quarters[1:]]
    X = np.column_stack(columns)
    y = np.log1p(d["brand_rx"].to_numpy(float))
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    dof = max(len(y) - X.shape[1], 1)
    cov = np.linalg.pinv(X.T @ X) * (resid @ resid / dof)
    r2 = 1 - (resid @ resid) / ((y - y.mean()) @ (y - y.mean()))
    return {
        "gamma": round(float(beta[2]), 4),
        "se": round(float(np.sqrt(cov[2, 2])), 4),
        "class_elasticity": round(float(beta[1]), 4),
        "r2": round(float(r2), 3),
        "n": int(len(y)),
        "prescribers": int(d["npi"].nunique()),
        "quarters": quarters,
    }


def adstock(spend: np.ndarray, decay: float) -> np.ndarray:
    out = np.zeros(len(spend))
    for i, s in enumerate(spend):
        out[i] = s + (decay * out[i - 1] if i else 0.0)
    return out


def fit_digital(dtc: pd.DataFrame, nbrx: pd.DataFrame, decay: float) -> dict | None:
    """log(1 + weekly NBRx) on adstocked spend ($100k), with market and week effects (OLS)."""
    weekly = nbrx.groupby(["dma", "week_start"], as_index=False)["nbrx"].sum()
    spend = dtc.groupby(["dma", "week_start"], as_index=False)["spend_usd"].sum()
    d = weekly.merge(spend, on=["dma", "week_start"], how="left").fillna({"spend_usd": 0.0})
    d = d[d.groupby("dma")["nbrx"].transform("sum") >= 500].sort_values(["dma", "week_start"])
    if d.empty or d["spend_usd"].sum() == 0:
        return None
    d["adstock"] = np.concatenate([adstock(g["spend_usd"].to_numpy(float), decay) for _, g in d.groupby("dma")])
    effects = pd.get_dummies(d[["dma", "week_start"]].astype(str), drop_first=True).astype(float)
    X = np.column_stack([np.ones(len(d)), d["adstock"].to_numpy() / 1e5, effects.to_numpy()])
    y = np.log1p(d["nbrx"].to_numpy(float))
    beta, *_ = np.linalg.lstsq(X, y, rcond=None)
    resid = y - X @ beta
    dof = max(len(y) - X.shape[1], 1)
    cov = np.linalg.pinv(X.T @ X) * (resid @ resid / dof)
    flights = d[d["spend_usd"] > 0].groupby("dma")["week_start"].count()
    return {
        "beta": round(float(beta[1]), 5),
        "se": round(float(np.sqrt(cov[1, 1])), 5),
        "max_adstock": round(float(d["adstock"].max()), 0),
        "markets": int(d["dma"].nunique()),
        "weeks": int(d["week_start"].nunique()),
        "flight_weeks": {str(k): int(v) for k, v in flights.items()},
    }


# ---------------------------------------------------------------- curves


def rep_targets(focus: pd.DataFrame, prescribers: pd.DataFrame, hcp: pd.DataFrame | None, radius: float):
    """Each prescriber within ``radius`` of an area's center, assigned to the nearest one.

    Returns the per-prescriber table (zcta, calls a quarter, annual brand and
    class Rx) and how many prescribers were near more than one area.
    """
    p = prescribers.dropna(subset=["lat", "lon"]).copy()
    p["npi"] = p["npi"].astype(str)
    d = miles(p["lat"], p["lon"], focus["lat"], focus["lon"])
    near = d <= radius
    p["zcta"] = np.where(near.any(axis=1), focus["zcta"].to_numpy()[d.argmin(axis=1)], None)
    shared = int((near.sum(axis=1) > 1).sum())
    p = p[p["zcta"].notna()]
    if hcp is not None and not hcp.empty:
        h = hcp.assign(npi=hcp["npi"].astype(str)).groupby("npi")
        per = pd.DataFrame(
            {
                "calls": h["rep_calls"].mean(),
                "brand": h["brand_rx"].mean() * QUARTERS_PER_YEAR,
                "class": h["class_rx"].mean() * QUARTERS_PER_YEAR,
            }
        )
        p = p.merge(per, left_on="npi", right_index=True, how="left")
    else:
        p["calls"], p["brand"], p["class"] = np.nan, np.nan, np.nan
    # Prescribers outside the brand's activity file: Part D class claims, no calls yet.
    p["class"] = p["class"].fillna(p.get("class_claims", 0))
    p["calls"] = p["calls"].fillna(0.0)
    p["brand"] = p["brand"].fillna(0.0)
    return p, shared


def rep_curve(targets: pd.DataFrame, gamma: float, share: float, nbrx_per_rx: float, a: dict) -> dict:
    top = targets.nlargest(int(value("targets_per_area", a)), "class")
    if top.empty or gamma <= 0:
        return {"ceiling": 0.0, "scale": 1.0, "targets": 0, "calls_per_target": 0.0, "next_call_vs_first": 1.0}
    base = np.maximum(top["brand"].to_numpy(float), share * top["class"].to_numpy(float))
    calls = top["calls"].to_numpy(float)
    extra = np.linspace(0.25, value("extra_calls_max", a), 32)
    spend = extra * QUARTERS_PER_YEAR * len(top) * value("cost_per_call", a)
    lift = np.array(
        [(base * (np.exp(gamma * (np.log1p(calls + e) - np.log1p(calls))) - 1)).sum() * nbrx_per_rx for e in extra]
    )
    ceiling, scale = fit_curve(spend, lift)
    # Saturation: what the next call returns against a first call (log response),
    # weighted by the prescribers' volume.
    nxt = (np.log1p(calls + 1) - np.log1p(calls)) / np.log(2)
    return {
        "ceiling": ceiling,
        "scale": scale,
        "targets": int(len(top)),
        "calls_per_target": round(float(calls.mean()), 2),
        "next_call_vs_first": round(float(np.average(nxt, weights=np.maximum(base, 1e-9))), 2),
    }


def curves_for(
    focus: pd.DataFrame,
    rep: dict,
    digital: dict | None,
    targets: pd.DataFrame,
    abandonment: dict[str, float],
    state_abandonment: float,
    config: dict,
) -> tuple[list[dict], list[dict]]:
    a = config.get("assumptions") or {}
    curves: list[dict] = []
    areas: list[dict] = []
    share = config["brand_share_of_class"]
    nbrx_per_rx = config["nbrx_per_trx"]
    state_prevalence = config["state_diabetes_pct"]
    beta = digital["beta"] if digital and digital["beta"] > 0 else value("digital_beta", a)
    max_adstock = digital["max_adstock"] if digital else 300_000.0
    flights = (digital or {}).get("flight_weeks", {})
    decay = value("adstock_decay", a)

    for row in focus.itertuples():
        zcta = str(row.zcta)
        potential = float(row.potential_nbrx)
        notes: list[str] = []

        def add(channel: str, ceiling: float, scale: float, basis: str, why: str, zcta: str = zcta) -> None:
            if ceiling > 0 and scale > 0:
                curves.append(
                    {
                        "id": f"{zcta}:{channel}",
                        "zcta": zcta,
                        "channel": channel,
                        "ceiling": round(ceiling, 3),
                        "scale": round(scale, 1),
                        "basis": basis,
                        "why": why,
                    }
                )

        # Rep & peer education.
        mine = targets[targets["zcta"] == zcta]
        r = rep_curve(mine, rep["gamma"], share, nbrx_per_rx, a)
        level = "high" if r["next_call_vs_first"] <= 0.3 else "medium" if r["next_call_vs_first"] <= 0.5 else "low"
        add(
            "rep",
            r["ceiling"],
            r["scale"],
            "fitted" if rep.get("n") else "assumed",
            f"{r['targets']} top class writers, {r['calls_per_target']:g} calls a quarter each today",
        )

        # Geo-targeted digital: the market's response at this area's intensity.
        dma = getattr(row, "dma", None)
        ratio = float(row.dma_adults) / float(row.adults) if dma and row.adults else 10.0
        slope = potential * beta * ratio / (WEEKS_PER_YEAR * 1e5) / (1 - decay) if potential else 0.0
        cap = potential * beta * max_adstock / 1e5 * value("digital_cap", a)
        overlap = flights.get(str(dma), 0) if dma else 0
        if overlap:
            cap *= value("digital_overlap", a)
            notes.append(f"{dma} already ran the campaign ({overlap} weeks): less room for more digital")
        add(
            "digital",
            cap,
            cap / slope if slope else 0.0,
            "fitted" if digital else "assumed",
            f"{dma or 'market unknown'}; campaign lift fitted across markets" if digital else "benchmark lift",
        )

        # Community screening events.
        hosts = round(float(row.adults) / 10_000 * value("events_per_10k_adults", a))
        n_max = min(value("events_max", a), max(2.0, hosts))
        prevalence = float(row.diabetes_pct) / state_prevalence if state_prevalence else 1.0
        per_event = value("event_screened", a) * value("event_yield", a) * prevalence
        add(
            "events",
            n_max * per_event,
            n_max * value("event_cost", a) / 3,
            "assumed",
            f"up to {n_max:g} events a year",
        )

        # Pharmacy partnerships and copay awareness: where patients drop off.
        lost = abandonment.get(str(row.zip3), state_abandonment)
        add(
            "pharmacy",
            potential * lost * value("pharmacy_recovery", a),
            value("pharmacy_scale", a),
            "assumed",
            f"hub abandonment {lost:.0%}",
        )
        if lost >= max(value("copay_min_abandonment", a), state_abandonment + 0.03):
            add(
                "copay",
                potential * lost * value("copay_recovery", a),
                value("copay_scale", a),
                "assumed",
                f"hub abandonment {lost:.0%} (state {state_abandonment:.0%})",
            )
            notes.append(f"Hub abandonment {lost:.0%} against {state_abandonment:.0%} statewide")

        # Bilingual materials.
        spanish = float(row.spanish_at_home_pct) if pd.notna(row.spanish_at_home_pct) else 0.0
        if spanish >= value("bilingual_min_spanish", a):
            add(
                "bilingual",
                potential * value("bilingual_lift", a) * spanish / 100,
                value("bilingual_scale", a),
                "assumed",
                f"{spanish:.0f}% speak Spanish at home",
            )

        if level == "high":
            notes.append(
                f"Reps already call the top writers {r['calls_per_target']:g} times a quarter: the next call "
                f"returns about {r['next_call_vs_first']:.0%} of a first one"
            )
        areas.append(
            {
                "zcta": zcta,
                "name": row.name if isinstance(row.name, str) else zcta,
                "potential_nbrx": round(potential, 1),
                "saturation": {
                    "level": level,
                    **{k: r[k] for k in ("targets", "calls_per_target", "next_call_vs_first")},
                },
                "overlap": {"dma": dma, "campaign_weeks": overlap},
                "abandonment": round(lost, 3),
                "notes": notes,
            }
        )

    return curves, areas


def plan(inputs: Path, log=say) -> dict:
    config = json.loads((inputs / "config.json").read_text())
    a = config.get("assumptions") or {}
    focus = pd.read_csv(inputs / "focus.csv", dtype={"zcta": str, "zip3": str})
    log(f"Focus areas: {len(focus)}")

    def table(name: str, **kw) -> pd.DataFrame | None:
        # A file the plan didn't copy (the map's prescribers) is named in the config.
        path = Path((config.get("files") or {}).get(Path(name).stem) or inputs / name)
        return pd.read_csv(path, **kw) if path.exists() else None

    hcp = table("hcp.csv", dtype={"npi": str})
    prescribers = table("prescribers.csv", dtype={"npi": str})
    dtc, nbrx = table("dtc.csv"), table("nbrx_dma.csv")
    hub = table("hub.csv", dtype={"zip3": str})

    if hcp is not None and len(hcp):
        rep = fit_rep(hcp)
        log(
            f"Rep calls: brand Rx rises {rep['gamma']:.3f} (±{rep['se']:.3f}) per log(1 + calls), "
            f"{rep['n']:,} prescriber-quarters"
        )
    else:
        rep = {"gamma": value("rep_gamma", a), "assumed": True}
        log("Rep calls: no activity data; using the benchmark response")

    decay = value("adstock_decay", a)
    digital = fit_digital(dtc, nbrx, decay) if dtc is not None and nbrx is not None else None
    if digital:
        log(
            f"Digital: NBRx +{digital['beta'] * 100:.1f}% per $100k of adstocked spend (±{digital['se'] * 100:.1f}), "
            f"{digital['markets']} markets × {digital['weeks']} weeks"
        )
    else:
        log("Digital: no campaign history; using the benchmark lift")

    if hub is not None and len(hub):
        g = hub.groupby("zip3")[["approvals", "starts"]].sum()
        state_abandonment = float(1 - g["starts"].sum() / max(g["approvals"].sum(), 1))
        enough = g[g["approvals"] >= 20]
        abandonment = (1 - enough["starts"] / enough["approvals"]).to_dict()
        log(f"Hub: abandonment {state_abandonment:.0%} statewide, {len(abandonment)} ZIP3s with 20+ approvals")
    else:
        state_abandonment, abandonment = 0.2, {}

    targets, shared = (
        rep_targets(focus, prescribers, hcp, value("radius_mi", a))
        if prescribers is not None
        else (pd.DataFrame(columns=["zcta", "calls", "brand", "class"]), 0)
    )
    log(f"Prescribers serving the areas: {len(targets):,} ({shared} near more than one area, counted once)")
    curves, areas = curves_for(focus, rep, digital, targets, abandonment, state_abandonment, config)
    log(f"Curves: {len(curves)} ({sum(c['basis'] == 'fitted' for c in curves)} fitted to the brand's data)")
    return {
        "channels": CHANNELS,
        "fits": {"rep": rep, "digital": digital},
        "curves": curves,
        "areas": areas,
        "shared_prescribers": shared,
        "state_abandonment": round(state_abandonment, 3),
        "assumptions": {k: {"value": value(k, a), "means": v[1]} for k, v in ASSUMPTIONS.items()},
    }


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        print(__doc__, file=sys.stderr)
        return 2
    started = time.monotonic()
    inputs = Path(argv[1])
    if not (inputs / "focus.csv").exists():
        print(f"No focus areas at {inputs}/focus.csv: approve focus areas first.", file=sys.stderr)
        return 3
    result = plan(inputs)
    result["seconds"] = round(time.monotonic() - started, 1)
    Path(argv[2]).write_text(json.dumps(result, indent=1))
    say(f"Wrote {argv[2]} in {result['seconds']} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
