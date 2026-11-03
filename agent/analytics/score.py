"""The opportunity score: a weighted sum of standardized area features.

The browser runs the same arithmetic in ``web/src/lib/geo/score.ts`` every
time a weight slider moves, so this module is plain Python with the same
operation order (no numpy): both sides then agree to the last few bits, and
``score-parity.json`` holds them to it (agent/tests/test_score.py and
web/scripts/verify-score.ts read the same fixture).

For each feature with a non-zero weight:

1. transform (``log1p`` for counts), skipping missing values;
2. standardize over the areas that have a value (population SD);
3. clamp to ±3 SD, and give missing values 0 (the state average).

The raw score is the weighted sum divided by the sum of absolute weights, so
it stays in standard-deviation units whatever the weights. The percentile
ranks areas against each other (0 = lowest, 100 = highest; ties share).
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence

CLAMP = 3.0

Column = Sequence[float | None]


def _transform(value: float | None, transform: str) -> float | None:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    if transform == "log1p":
        return math.log1p(max(value, 0.0))
    return float(value)


def standardize(values: Column, transform: str = "none") -> list[float] | None:
    """z-scores clamped to ±3 (missing → 0), or None when the column can't be scaled."""
    xs = [_transform(v, transform) for v in values]
    present = [x for x in xs if x is not None]
    if len(present) < 2:
        return None
    total = 0.0
    for x in present:
        total += x
    mean = total / len(present)
    square = 0.0
    for x in present:
        square += (x - mean) * (x - mean)
    sd = math.sqrt(square / len(present))
    if sd == 0:
        return None
    out: list[float] = []
    for x in xs:
        if x is None:
            out.append(0.0)
        else:
            out.append(min(CLAMP, max(-CLAMP, (x - mean) / sd)))
    return out


def raw_scores(
    columns: Mapping[str, Column],
    weights: Mapping[str, float],
    transforms: Mapping[str, str] | None = None,
) -> list[float]:
    """Each area's weighted score in SD units; features are taken in weight order."""
    n = len(next(iter(columns.values()))) if columns else 0
    totals = [0.0] * n
    norm = 0.0
    for key, weight in weights.items():
        if not weight or key not in columns:
            continue
        z = standardize(columns[key], (transforms or {}).get(key, "none"))
        if z is None:
            continue
        norm += abs(weight)
        for i in range(n):
            totals[i] += weight * z[i]
    if norm == 0:
        return [0.0] * n
    return [t / norm for t in totals]


def percentiles(scores: Sequence[float]) -> list[float]:
    """Percentile rank of each score among all of them, 0-100 (ties share the midpoint)."""
    n = len(scores)
    if n == 0:
        return []
    if n == 1:
        return [50.0]
    order = sorted(range(n), key=lambda i: scores[i])
    out = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and scores[order[j + 1]] == scores[order[i]]:
            j += 1
        # Areas i..j tie: each has i below it and (j - i) equals besides itself.
        rank = (i + (j - i) / 2) / (n - 1) * 100
        for k in range(i, j + 1):
            out[order[k]] = rank
        i = j + 1
    return out


def score(
    columns: Mapping[str, Column],
    weights: Mapping[str, float],
    transforms: Mapping[str, str] | None = None,
) -> tuple[list[float], list[float]]:
    """``(raw, percentile)`` per area."""
    raw = raw_scores(columns, weights, transforms)
    return raw, percentiles(raw)
