"""Why the brand resonates where it does: the driver model. A trusted script:
Resonance's tools run it in the sandbox (no approval needed), and its output
streams to the Console.

    python3 drivers.py <area features csv> <summary json> <per-area csv>

The input is the map's area table (build_area_features writes it to
/workspace/out/), small cells already blanked. The outcome is the log of each
area's resonance index (brand NBRx per diabetic adult, state = 100), over the
areas with one (11+ NBRx); areas are weighted by their diabetic adults.

1. Gradient boosting (shallow trees), scored by 5-fold cross-validation next to
   a ridge regression on the same features: how much of the map the drivers
   explain, and whether the shape is more than linear.
2. SHAP values from the full fit: each feature's share of the explanation, its
   direction, and the change one standard deviation makes.
3. Expected resonance for every area (out-of-fold where the area was fitted),
   the gap to what the brand achieves there, and the NBRx that gap is worth.
4. Look-alikes: how closely each area's drivers match the top-resonating areas
   (percentiles in driver space, weighted by importance).
5. Opportunity weights proportional to the drivers, for the map's sliders.

Associations, not causes: the summary says so, and so must anyone quoting it.
"""

from __future__ import annotations

import json
import sys
import time

import numpy as np
import pandas as pd

#: Candidate drivers: the area table's columns that could explain resonance.
#: Obesity, Spanish at home and social vulnerability are here on purpose: they
#: travel with the real drivers, and the model has to tell them apart.
CANDIDATES = {
    "diabetes_pct": "Diabetes prevalence",
    "obesity_pct": "Obesity",
    "age_45_64_pct": "Aged 45–64",
    "age_65_plus_pct": "Aged 65+",
    "spanish_at_home_pct": "Spanish at home",
    "median_income": "Median income",
    "uninsured_pct": "Uninsured",
    "medicaid_pct": "On Medicaid",
    "hpsa_designated": "Primary-care shortage area",
    "svi_overall": "Social vulnerability",
    "endos_within_30mi": "Endocrinologists within 30 mi",
    "nearest_endo_mi": "Nearest endocrinologist",
    "class_openness": "GLP-1 class openness",
}

#: The same, as they read mid-sentence.
PHRASES = {
    "diabetes_pct": "diabetes prevalence",
    "obesity_pct": "obesity",
    "age_45_64_pct": "the share aged 45–64",
    "age_65_plus_pct": "the share aged 65+",
    "spanish_at_home_pct": "Spanish spoken at home",
    "median_income": "income",
    "uninsured_pct": "the uninsured share",
    "medicaid_pct": "Medicaid coverage",
    "hpsa_designated": "primary-care shortage",
    "svi_overall": "social vulnerability",
    "endos_within_30mi": "endocrinologist access",
    "nearest_endo_mi": "distance to an endocrinologist",
    "class_openness": "GLP-1 class openness",
}

#: The Opportunity score's features (analytics/features.py FEATURES) a driver can move.
SCORE_FEATURES = {
    "diabetes_pct",
    "age_45_64_pct",
    "endos_within_30mi",
    "class_openness",
    "hpsa_designated",
    "uninsured_pct",
    "svi_overall",
}
#: Kept from the defaults when the model proposes weights: size, and whitespace.
FIXED_WEIGHTS = {"diabetic_adults": 0.2, "resonance_index": -0.4}
MAX_WEIGHT = 0.6

HOTSPOT_QUANTILE = 0.9
SMALL_CELL = 11
FOLDS = 5
SEED = 7
GBM = {"n_estimators": 400, "max_depth": 3, "learning_rate": 0.03, "subsample": 0.8, "min_samples_leaf": 20}


class DriverError(ValueError):
    """The input can't support a driver model (no brand data, too few areas)."""


def say(text: str) -> None:
    print(text, flush=True)


def _weighted_r2(y: np.ndarray, pred: np.ndarray, w: np.ndarray) -> float:
    mean = np.average(y, weights=w)
    return float(1 - np.average((y - pred) ** 2, weights=w) / np.average((y - mean) ** 2, weights=w))


def _strength(share: float) -> str:
    if share >= 0.15:
        return "strong"
    if share >= 0.07:
        return "moderate"
    if share >= 0.03:
        return "weak"
    return "none"


def _percentiles(frame: pd.DataFrame) -> pd.DataFrame:
    return frame.rank(pct=True, method="average").fillna(0.5)


def fit(areas: pd.DataFrame, log=say) -> tuple[dict, pd.DataFrame]:
    """The model's summary and its per-area table (zcta, expected, gap, untapped, look-alike, SHAP)."""
    from sklearn.ensemble import GradientBoostingRegressor  # noqa: PLC0415 - heavy, sandbox-only
    from sklearn.linear_model import RidgeCV  # noqa: PLC0415
    from sklearn.model_selection import KFold, cross_val_predict  # noqa: PLC0415
    from sklearn.pipeline import make_pipeline  # noqa: PLC0415
    from sklearn.preprocessing import StandardScaler  # noqa: PLC0415

    if "resonance_index" not in areas or areas["resonance_index"].notna().sum() == 0:
        raise DriverError("No resonance index in the area table: build the map with the brand's NBRx first.")
    keys = [k for k in CANDIDATES if k in areas.columns and areas[k].notna().sum() > 0]
    areas = areas.reset_index(drop=True)
    areas["zcta"] = areas["zcta"].astype(str).str.zfill(5)
    index = pd.to_numeric(areas["resonance_index"], errors="coerce")
    fitted = (index > 0).to_numpy()
    if fitted.sum() < 100:
        raise DriverError(f"Only {int(fitted.sum())} areas have a resonance index; a driver model needs 100+.")

    X_all = areas[keys].astype(float)
    X_all = X_all.fillna(X_all.median())
    weight_all = pd.to_numeric(areas["diabetic_adults"], errors="coerce")
    weight_all = weight_all.fillna(weight_all.median()).clip(lower=1).to_numpy()
    X, w = X_all[fitted], weight_all[fitted]
    y = np.log(index[fitted].to_numpy() / 100)
    log(f"Areas: {len(areas):,}; with a resonance index: {int(fitted.sum()):,} (the rest have <11 NBRx or none)")
    log(f"Candidate drivers: {len(keys)}")

    folds = KFold(FOLDS, shuffle=True, random_state=SEED)
    gbm = GradientBoostingRegressor(random_state=SEED, **GBM)
    log(f"{FOLDS}-fold cross-validation: gradient boosting ({GBM['n_estimators']} trees, depth {GBM['max_depth']})…")
    oof = cross_val_predict(gbm, X, y, cv=folds, params={"sample_weight": w})
    r2 = _weighted_r2(y, oof, w)
    ridge = make_pipeline(StandardScaler(), RidgeCV(alphas=np.logspace(-2, 3, 20)))
    oof_linear = cross_val_predict(ridge, X, y, cv=folds, params={"ridgecv__sample_weight": w})
    r2_linear = _weighted_r2(y, oof_linear, w)
    log(f"  cross-validated R²: {r2:.2f} (gradient boosting), {r2_linear:.2f} (ridge, linear)")

    log("Fitting on every area with an index, then SHAP values…")
    gbm.fit(X, y, sample_weight=w)
    ridge.fit(X, y, ridgecv__sample_weight=w)
    import shap  # noqa: PLC0415

    explainer = shap.TreeExplainer(gbm)
    shap_all = np.asarray(explainer.shap_values(X_all))
    shap_fit = shap_all[fitted]

    importance = np.average(np.abs(shap_fit), axis=0, weights=w)
    shares = importance / importance.sum()
    coefs = ridge[-1].coef_
    drivers = []
    for i, key in enumerate(keys):
        x = X[key].to_numpy()
        sd = float(np.sqrt(np.cov(x, aweights=w))) if x.std() > 0 else 0.0
        corr = float(np.corrcoef(x, shap_fit[:, i])[0, 1]) if x.std() > 0 and shap_fit[:, i].std() > 0 else 0.0
        # Change in the log index per SD of the feature: SHAP's slope on it.
        slope = float(np.polyfit(x, shap_fit[:, i], 1, w=np.sqrt(w))[0] * sd) if sd else 0.0
        direction = "up" if corr >= 0.3 else "down" if corr <= -0.3 else "mixed"
        drivers.append(
            {
                "key": key,
                "label": CANDIDATES[key],
                "importance": round(float(importance[i]), 4),
                "share": round(float(shares[i]), 4),
                "strength": _strength(float(shares[i])),
                "direction": direction,
                "per_sd_pct": round(100 * (np.exp(slope) - 1), 1),
                "linear_coef": round(float(coefs[i]), 4),
            }
        )
    drivers.sort(key=lambda d: d["importance"], reverse=True)
    for d in drivers[:6]:
        sign = "+" if d["per_sd_pct"] >= 0 else ""
        log(f"  {d['label']:<32} {d['share']:>5.0%}  {d['direction']:<5} {sign}{d['per_sd_pct']}% per SD")

    # Expected resonance: out-of-fold where fitted (honest), the full model elsewhere.
    pred = gbm.predict(X_all)
    pred[fitted] = oof
    expected_index = 100 * np.exp(pred)
    per_1k = pd.to_numeric(areas.get("brand_per_1k"), errors="coerce")
    state_per_1k = float((per_1k[fitted] / index[fitted] * 100).median())
    # Missing (or blanked) diabetic adults: no NBRx to expect there.
    diabetic = np.nan_to_num(pd.to_numeric(areas["diabetic_adults"], errors="coerce").to_numpy(dtype=float))
    expected_nbrx = expected_index / 100 * state_per_1k * diabetic / 1000
    nbrx = pd.to_numeric(areas.get("brand_nbrx"), errors="coerce").to_numpy(dtype=float)
    # Blank NBRx means 1-10 (suppressed): count it as 10, so the gap is a floor.
    actual = np.where(np.isnan(nbrx), SMALL_CELL - 1, nbrx)
    untapped = np.clip(expected_nbrx - actual, 0, None)
    gap = np.where(fitted, expected_index - index.fillna(0).to_numpy(), np.nan)

    # Look-alikes: distance to the hotspots' profile in driver percentiles.
    cut = float(np.quantile(index[fitted], HOTSPOT_QUANTILE))
    hot = fitted & (index.fillna(0).to_numpy() >= cut)
    pct = _percentiles(X_all)
    profile = pct[hot].mean()
    weights_by_key = pd.Series(shares, index=keys)
    distance = np.sqrt(((pct - profile) ** 2 * weights_by_key).sum(axis=1))
    lookalike = 100 * (1 - distance.rank(pct=True, method="average")) + 100 / len(distance) / 2
    log(f"Hotspots: {int(hot.sum())} areas with a resonance index of {cut:.0f}+ (top {1 - HOTSPOT_QUANTILE:.0%})")

    per_area = pd.DataFrame(
        {
            "zcta": areas["zcta"],
            "expected_index": np.round(expected_index, 1),
            "resonance_index": index.round(1),
            "gap_index": np.round(gap, 1),
            "expected_nbrx": np.round(expected_nbrx, 1),
            "untapped_nbrx": np.round(untapped).astype(int),
            "lookalike_pct": np.round(lookalike, 1),
            "fitted": fitted,
        }
    )
    for i, key in enumerate(keys):
        per_area[f"shap_{key}"] = np.round(shap_all[:, i], 4)

    by_key = {d["key"]: d for d in drivers}
    top = max(d["share"] for d in drivers if d["key"] in SCORE_FEATURES)
    weights = {}
    for key in sorted(SCORE_FEATURES):
        d = by_key.get(key)
        if not d or d["strength"] == "none" or d["direction"] == "mixed":
            weights[key] = 0.0
            continue
        sign = 1 if d["direction"] == "up" else -1
        weights[key] = round(sign * round(d["share"] / top * MAX_WEIGHT / 0.05) * 0.05, 2)
    weights |= FIXED_WEIGHTS

    up = [PHRASES[d["key"]] for d in drivers if d["direction"] == "up" and d["strength"] in ("strong", "moderate")]
    down = [PHRASES[d["key"]] for d in drivers if d["direction"] == "down" and d["strength"] != "none"]
    rationale = (
        f"From the driver model (cross-validated R² {r2:.2f}, {int(fitted.sum()):,} areas): resonance "
        + (f"rises with {_join(up)}" if up else "has no strong positive driver")
        + (f", and falls with {_join(down)}" if down else "")
        + ". Size is kept, and today's resonance weighs against an area, to find whitespace."
    )
    county = areas.get("county_name")
    ranked = per_area.assign(county_name=county if county is not None else "").sort_values(
        "untapped_nbrx", ascending=False
    )
    summary = {
        "outcome": "log resonance index (brand NBRx per diabetic adult, state = 100)",
        "n_areas": len(areas),
        "n_fitted": int(fitted.sum()),
        "r2_cv": round(r2, 3),
        "r2_cv_linear": round(r2_linear, 3),
        "drivers": drivers,
        "state_per_1k": round(state_per_1k, 3),
        "hotspots": {
            "rule": f"resonance index ≥ {cut:.0f} (top {1 - HOTSPOT_QUANTILE:.0%} of areas with an index)",
            "count": int(hot.sum()),
            "profile": {k: round(float(v), 3) for k, v in profile.items()},
        },
        "suggested_weights": weights,
        "rationale": rationale,
        "untapped_total": int(per_area["untapped_nbrx"].sum()),
        "top_untapped": [
            {
                "zcta": r.zcta,
                "county_name": r.county_name,
                "untapped_nbrx": int(r.untapped_nbrx),
                "expected_index": float(r.expected_index),
                "resonance_index": None if pd.isna(r.resonance_index) else float(r.resonance_index),
                "lookalike_pct": float(r.lookalike_pct),
            }
            for r in ranked.head(10).itertuples()
        ],
        "method": {
            "model": "sklearn GradientBoostingRegressor",
            "params": GBM,
            "validation": f"{FOLDS}-fold cross-validation, weighted by diabetic adults",
            "explanation": "SHAP TreeExplainer (mean |SHAP|, weighted)",
            "baseline": "RidgeCV on standardized features",
            "caveat": "Associations across areas, not causal effects.",
        },
    }
    return summary, per_area


def _join(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 2
    started = time.monotonic()
    try:
        areas = pd.read_csv(argv[1], dtype={"zcta": str})
    except FileNotFoundError:
        print(f"No area table at {argv[1]}: build the map first (build_area_features).", file=sys.stderr)
        return 3
    try:
        summary, per_area = fit(areas)
    except DriverError as error:
        print(str(error), file=sys.stderr)
        return 4
    summary["seconds"] = round(time.monotonic() - started, 1)
    with open(argv[2], "w") as f:
        json.dump(summary, f, indent=1)
    per_area.to_csv(argv[3], index=False)
    say(f"Wrote {argv[2]} and {argv[3]} in {summary['seconds']} s")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
