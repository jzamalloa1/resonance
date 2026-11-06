"""The driver model (trusted/drivers.py): it must find the demo generator's
drivers (data/demo/ground_truth.json) in the map's area table, not the
look-alikes planted next to them, and publish sane per-area estimates.

The fixture is the Texas area table as build_area_features writes it to the
sandbox (small cells blanked), from the cached public data and the Velarin
pack. No network."""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "agent" / "trusted"))

import drivers  # noqa: E402

TRUTH = json.loads((ROOT / "data" / "demo" / "ground_truth.json").read_text())
#: The generator's driver names, as the area table spells them.
ALIASES = {"endo_access": "endos_within_30mi"}


@pytest.fixture(scope="module")
def areas():
    return pd.read_csv(HERE / "fixtures" / "area_features_tx.csv.gz", dtype={"zcta": str})


@pytest.fixture(scope="module")
def model(areas):
    return drivers.fit(areas, log=lambda _: None)


def test_recovers_the_true_drivers(model):
    summary, _ = model
    true = {ALIASES.get(k, k): b for k, b in TRUTH["drivers"].items()}
    found = summary["drivers"]
    # The five biggest drivers are all true ones.
    assert {d["key"] for d in found[:5]} <= set(true)
    # Each true driver the table holds points the right way (the latent copay
    # friction has no column; HPSA is a weak 0/1 flag here, so only its sign).
    by_key = {d["key"]: d for d in found}
    for key, beta in true.items():
        if key in by_key and by_key[key]["strength"] != "none":
            assert by_key[key]["direction"] == ("up" if beta > 0 else "down"), key
    # The look-alikes the generator planted rank below every strong driver.
    strong = min(d["share"] for d in found if d["strength"] == "strong")
    for decoy in TRUTH["not_drivers"]:
        if decoy in by_key:
            assert by_key[decoy]["share"] < strong, decoy
    assert summary["r2_cv"] > 0.7


def test_per_area_estimates_are_sane(model, areas):
    summary, per_area = model
    assert len(per_area) == len(areas)
    assert (per_area["expected_index"] > 0).all()
    assert (per_area["untapped_nbrx"] >= 0).all()
    assert per_area["lookalike_pct"].between(0, 100).all()
    # Gaps only where there is an index to compare with.
    assert per_area.loc[~per_area["fitted"], "gap_index"].isna().all()
    assert summary["untapped_total"] == int(per_area["untapped_nbrx"].sum())
    # Hotspots look most like themselves.
    hot = per_area["resonance_index"] >= float(summary["hotspots"]["rule"].split("≥ ")[1].split(" ")[0])
    assert per_area.loc[hot, "lookalike_pct"].median() > per_area.loc[~hot, "lookalike_pct"].median()
    assert [c for c in per_area if c.startswith("shap_")]


def test_proposes_weights_the_sliders_take(model):
    summary, _ = model
    weights = summary["suggested_weights"]
    assert set(weights) == drivers.SCORE_FEATURES | set(drivers.FIXED_WEIGHTS)
    assert all(-1 <= w <= 1 for w in weights.values())
    assert weights["endos_within_30mi"] > 0 and weights["class_openness"] > 0
    assert weights["uninsured_pct"] < 0
    assert max(abs(w) for k, w in weights.items() if k in drivers.SCORE_FEATURES) == pytest.approx(drivers.MAX_WEIGHT)
    assert "R² 0." in summary["rationale"] and "endocrinologist access" in summary["rationale"]


def test_needs_brand_data(areas):
    with pytest.raises(drivers.DriverError, match="resonance index"):
        drivers.fit(areas.drop(columns=["resonance_index"]), log=lambda _: None)
    few = areas.assign(resonance_index=np.where(np.arange(len(areas)) < 50, areas["resonance_index"], np.nan))
    with pytest.raises(drivers.DriverError, match="100"):
        drivers.fit(few, log=lambda _: None)


def test_script_writes_its_files(tmp_path, areas):
    source = tmp_path / "areas.csv"
    areas.to_csv(source, index=False)
    summary, per_area = tmp_path / "s.json", tmp_path / "a.csv"
    assert drivers.main(["drivers.py", str(source), str(summary), str(per_area)]) == 0
    assert json.loads(summary.read_text())["n_fitted"] > 100
    assert pd.read_csv(per_area).shape[0] == len(areas)
    assert drivers.main(["drivers.py", str(tmp_path / "missing.csv"), str(summary), str(per_area)]) == 3
