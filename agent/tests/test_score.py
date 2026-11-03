"""The opportunity scorer, and the fixture the browser's scorer must match.

``fixtures/score-parity.json`` holds inputs and this module's outputs; the web
side (web/scripts/verify-score.ts) checks score.ts against the same file. After
changing the scorer on purpose, regenerate it:

    PYTHONPATH=agent uv run python agent/tests/test_score.py
"""

import json
import math
import random
from pathlib import Path

import pytest
from analytics.score import CLAMP, percentiles, raw_scores, score, standardize

FIXTURE = Path(__file__).parent / "fixtures" / "score-parity.json"
REGENERATE = "regenerate: PYTHONPATH=agent uv run python agent/tests/test_score.py"


def parity_inputs() -> dict:
    rng = random.Random(20261102)
    n = 60
    columns = {
        "diabetes_pct": [round(rng.uniform(6, 22), 1) for _ in range(n)],
        "diabetic_adults": [rng.choice([None, *[rng.randint(40, 40_000) for _ in range(9)]]) for _ in range(n)],
        "age_45_64_pct": [round(rng.gauss(25, 4), 2) for _ in range(n)],
        "hpsa_designated": [rng.choice([0, 1]) for _ in range(n)],
        "flat": [3.0] * n,
        "resonance_index": [None if i % 7 == 0 else round(rng.lognormvariate(4.5, 0.5), 1) for i in range(n)],
    }
    columns["age_45_64_pct"][5] = 400.0  # an outlier the clamp must catch
    columns["diabetes_pct"][10] = columns["diabetes_pct"][11]  # a tie
    transforms = {"diabetic_adults": "log1p"}
    weight_sets = [
        {"diabetes_pct": 0.3, "diabetic_adults": 0.2, "age_45_64_pct": 0.15, "hpsa_designated": -0.15},
        {"resonance_index": -0.25, "diabetes_pct": 0.5, "flat": 0.4, "missing_feature": 0.9},
        {"diabetes_pct": 0.0, "hpsa_designated": 0.0},
    ]
    return {"columns": columns, "transforms": transforms, "weight_sets": weight_sets}


def build_fixture() -> dict:
    inputs = parity_inputs()
    cases = []
    for weights in inputs["weight_sets"]:
        raw, pct = score(inputs["columns"], weights, inputs["transforms"])
        cases.append({"weights": weights, "raw": raw, "percentile": pct})
    return {"columns": inputs["columns"], "transforms": inputs["transforms"], "cases": cases}


def test_fixture_matches_the_scorer():
    fixture = json.loads(FIXTURE.read_text())
    assert fixture == json.loads(json.dumps(build_fixture())), REGENERATE


def test_standardize_clamps_skips_missing_and_flat_columns():
    z = standardize([1.0, 2.0, 3.0, None, 1000.0])
    assert z is not None
    assert z[3] == 0.0
    assert max(z) <= CLAMP
    assert standardize([5.0, 5.0, None]) is None
    assert standardize([None, 2.0]) is None
    assert standardize([0.0, math.e - 1], "log1p") == pytest.approx([-1.0, 1.0])


def test_raw_scores_are_in_sd_units_whatever_the_weights():
    columns = {"a": [1.0, 2.0, 3.0], "b": [3.0, 2.0, 1.0]}
    assert raw_scores(columns, {"a": 1.0}) == pytest.approx(raw_scores(columns, {"a": 0.2}))
    assert raw_scores(columns, {"a": 1.0, "b": 1.0}) == pytest.approx([0.0, 0.0, 0.0])
    assert raw_scores(columns, {"a": 0.5, "b": -0.5}) == pytest.approx(raw_scores(columns, {"a": 1.0}))
    assert raw_scores(columns, {}) == [0.0, 0.0, 0.0]
    assert raw_scores(columns, {"nope": 1.0}) == [0.0, 0.0, 0.0]


def test_percentiles_rank_and_share_ties():
    assert percentiles([3.0, 1.0, 2.0]) == [100.0, 0.0, 50.0]
    assert percentiles([1.0, 1.0, 2.0, 0.0]) == pytest.approx([50.0, 50.0, 100.0, 0.0])
    assert percentiles([7.0]) == [50.0]
    assert percentiles([]) == []


if __name__ == "__main__":
    FIXTURE.parent.mkdir(exist_ok=True)
    FIXTURE.write_text(json.dumps(build_fixture(), indent=1) + "\n")
    print(f"wrote {FIXTURE}")
