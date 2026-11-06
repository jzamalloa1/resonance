"""Media markets (Nielsen DMAs), approximately: each area goes to the nearest
market center. Close to, not the same as, Nielsen's county-based definitions,
which are licensed. Texas only for now: the demo pack's DTC campaign ran there.

The demo-pack generator assigns markets with the same table, so a DMA in the
brand's campaign file joins to the areas it was simulated on.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

#: Approximate market centers (lat, lon) by state. Order matters for ties.
CENTERS: dict[str, dict[str, tuple[float, float]]] = {
    "TX": {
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
}


def assign(state: str, lat: pd.Series | np.ndarray, lon: pd.Series | np.ndarray) -> np.ndarray | None:
    """The nearest market for each point, or None when the state has no table."""
    from analytics.features import miles  # noqa: PLC0415 - analytics imports publicdata

    centers = CENTERS.get(state.upper())
    if not centers:
        return None
    points = np.array(list(centers.values()))
    d = miles(np.asarray(lat, dtype=float), np.asarray(lon, dtype=float), points[:, 0], points[:, 1])
    return np.array(list(centers))[d.argmin(axis=1)]
