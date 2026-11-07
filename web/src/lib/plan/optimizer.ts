/**
 * The budget optimizer, as the budget slider moves: the twin of
 * agent/analytics/optimizer.py, same arithmetic in the same order, held equal
 * by agent/tests/fixtures/optimizer-parity.json (scripts/verify-plan.ts).
 *
 * Each curve is one channel in one focus area: nbrx(spend) = ceiling × (1 −
 * exp(−spend / scale)). The best split spends where every funded curve
 * returns the same at the margin (λ, new patients per dollar); bisection finds
 * the λ that spends the budget. Past `minReturn` money is held back.
 */

export interface Curve {
  ceiling: number;
  scale: number;
}

export interface Allocation {
  spend: number[];
  nbrx: number[];
  /** The marginal return every funded curve ends at (NBRx per dollar). */
  marginal: number;
  spent: number;
  heldBack: number;
  totalNbrx: number;
}

const ITERATIONS = 100;

export function response(curve: Curve, spend: number): number {
  if (spend <= 0 || curve.ceiling <= 0 || curve.scale <= 0) return 0;
  return curve.ceiling * (1 - Math.exp(-spend / curve.scale));
}

/** NBRx per dollar for the first dollar. */
export function firstReturn(curve: Curve): number {
  if (curve.ceiling <= 0 || curve.scale <= 0) return 0;
  return curve.ceiling / curve.scale;
}

/** The spend at which this curve's marginal return falls to `lam`. */
export function spendAt(curve: Curve, lam: number): number {
  const m0 = firstReturn(curve);
  if (lam <= 0 || lam >= m0) return 0;
  return curve.scale * Math.log(m0 / lam);
}

function total(curves: readonly Curve[], lam: number): number {
  let sum = 0;
  for (const c of curves) sum += spendAt(c, lam);
  return sum;
}

export function allocate(curves: readonly Curve[], budget: number, minReturn = 0): Allocation {
  const n = curves.length;
  let top = 0;
  for (const c of curves) top = Math.max(top, firstReturn(c));
  if (n === 0 || budget <= 0 || top <= minReturn) {
    return {
      spend: new Array(n).fill(0),
      nbrx: new Array(n).fill(0),
      marginal: top,
      spent: 0,
      heldBack: Math.max(budget, 0),
      totalNbrx: 0,
    };
  }

  let lam: number;
  if (minReturn > 0 && total(curves, minReturn) <= budget) {
    lam = minReturn;
  } else {
    let low = Math.log(minReturn > 0 ? minReturn : top * 1e-12);
    let high = Math.log(top);
    for (let i = 0; i < ITERATIONS; i++) {
      const mid = (low + high) / 2;
      if (total(curves, Math.exp(mid)) > budget) low = mid;
      else high = mid;
    }
    lam = Math.exp(high);
  }

  const spend = curves.map((c) => spendAt(c, lam));
  const nbrx = curves.map((c, i) => response(c, spend[i]));
  let spent = 0;
  for (const s of spend) spent += s;
  let sum = 0;
  for (const v of nbrx) sum += v;
  return { spend, nbrx, marginal: lam, spent, heldBack: Math.max(budget - spent, 0), totalNbrx: sum };
}
