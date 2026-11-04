"""Small-cell suppression for anything the app publishes: counts under 11 go blank.

The PHI shield only flags small cells in uploads (phi.py); this blanks them in
what leaves the agent: map layers, and later charts and exports. Zero stays
zero (an absence reveals no one). A column is treated as a count when it is
declared one, or when its name says so and its values are whole numbers.
"""

from __future__ import annotations

import re

import pandas as pd

SMALL_CELL = 11

_COUNT_NAME = re.compile(
    r"(^|_)(n|count|counts|num|patients|people|persons|adults|members|cases|nbrx|trx|nrx|rx|scripts|claims|"
    r"fills|enrollments|enrolled|starts|approvals|beneficiaries|benes|visits|calls|samples)($|_)",
    re.IGNORECASE,
)


def looks_like_count(frame: pd.DataFrame, column: str) -> bool:
    if not _COUNT_NAME.search(column):
        return False
    values = pd.to_numeric(frame[column], errors="coerce").dropna()
    return not values.empty and bool((values == values.round()).all())


def count_columns(frame: pd.DataFrame, declared: list[str] | None = None) -> list[str]:
    """Declared count columns that exist, plus columns whose name and values say count."""
    out = [c for c in declared or [] if c in frame.columns]
    return out + [c for c in frame.columns if c not in out and looks_like_count(frame, str(c))]


def suppress(frame: pd.DataFrame, columns: list[str]) -> tuple[pd.DataFrame, dict[str, int]]:
    """Blank values 1-10 in ``columns``; returns the frame and how many per column."""
    out = frame.copy()
    hidden: dict[str, int] = {}
    for column in columns:
        values = pd.to_numeric(out[column], errors="coerce")
        small = values.between(1, SMALL_CELL - 1)
        if small.any():
            out[column] = values.where(~small)
            hidden[column] = int(small.sum())
    return out, hidden
