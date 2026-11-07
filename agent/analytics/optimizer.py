"""The budget optimizer: split a budget across response curves for the most new patients.

Each curve is one channel in one focus area, saturating:

    nbrx(spend) = ceiling × (1 − exp(−spend / scale))

so every extra dollar buys less than the one before (diminishing returns), and
the first dollar buys ``ceiling / scale``. For curves like these the best split
spends where every funded curve returns the same at the margin: for a marginal
return λ (NBRx per dollar), a curve gets ``scale × ln(ceiling / (scale × λ))``,
or nothing when even its first dollar returns less than λ. Bisection finds the
λ that spends the budget.

Past a floor (``min_return``, NBRx per dollar), money isn't spent: the
remainder is reported as held back, because the curves are saturated.

The browser runs the same arithmetic in ``web/src/lib/plan/optimizer.ts`` as
the budget slider moves; plain Python with the same operation order (no numpy)
keeps both sides equal, and ``optimizer-parity.json`` holds them to it
(agent/tests/test_plan.py and web/scripts/verify-plan.ts).
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

ITERATIONS = 100


@dataclass(frozen=True)
class Curve:
    ceiling: float
    scale: float


def response(curve: Curve, spend: float) -> float:
    if spend <= 0 or curve.ceiling <= 0 or curve.scale <= 0:
        return 0.0
    return curve.ceiling * (1 - math.exp(-spend / curve.scale))


def first_return(curve: Curve) -> float:
    """NBRx per dollar for the first dollar."""
    if curve.ceiling <= 0 or curve.scale <= 0:
        return 0.0
    return curve.ceiling / curve.scale


def spend_at(curve: Curve, lam: float) -> float:
    """The spend at which this curve's marginal return falls to ``lam``."""
    m0 = first_return(curve)
    if lam <= 0 or lam >= m0:
        return 0.0
    return curve.scale * math.log(m0 / lam)


def _total(curves: Sequence[Curve], lam: float) -> float:
    total = 0.0
    for c in curves:
        total += spend_at(c, lam)
    return total


@dataclass(frozen=True)
class Allocation:
    spend: list[float]
    nbrx: list[float]
    #: The marginal return every funded curve ends at (NBRx per dollar).
    marginal: float
    spent: float
    held_back: float
    total_nbrx: float


def allocate(curves: Sequence[Curve], budget: float, min_return: float = 0.0) -> Allocation:
    """The best split of ``budget`` over ``curves`` (spend and NBRx per curve)."""
    n = len(curves)
    top = 0.0
    for c in curves:
        top = max(top, first_return(c))
    if n == 0 or budget <= 0 or top <= min_return:
        return Allocation([0.0] * n, [0.0] * n, top, 0.0, max(budget, 0.0), 0.0)

    if min_return > 0 and _total(curves, min_return) <= budget:
        lam = min_return
    else:
        # λ between ``low`` (spends too much) and ``high`` (spends nothing), in logs.
        low = math.log(min_return if min_return > 0 else top * 1e-12)
        high = math.log(top)
        for _ in range(ITERATIONS):
            mid = (low + high) / 2
            if _total(curves, math.exp(mid)) > budget:
                low = mid
            else:
                high = mid
        lam = math.exp(high)

    spend = [spend_at(c, lam) for c in curves]
    nbrx = [response(c, s) for c, s in zip(curves, spend, strict=True)]
    spent = 0.0
    for s in spend:
        spent += s
    total = 0.0
    for v in nbrx:
        total += v
    return Allocation(spend, nbrx, lam, spent, max(budget - spent, 0.0), total)
