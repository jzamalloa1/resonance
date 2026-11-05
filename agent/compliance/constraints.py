"""Hard constraints: the user's memories that the app enforces, not just reads.

A constraint memory carries a rule. Its twin is web/src/lib/memories/rules.ts;
``fixtures/constraints-parity.json`` holds both sides to the same exclusions
(agent/tests/test_constraints.py, web/scripts/verify-map.ts).

- ``label``: the product's approved use ({indication, min_age, product}).
  LabelGuard checks outreach text against it (compliance/label.py).
- ``area``: a test every ZIP area must pass ({column, op, value}), e.g. the
  estimated drive to the nearest endocrinologist at most 45 minutes. Areas
  that fail, or have no value to test, are excluded: no Opportunity score, no
  place in a ranking or a focus list, hatched on the map.
- ``exclude_areas``: ZIP areas the user ruled out by hand ({zctas, reason}),
  e.g. from a "Not a fit" rating.

The rows come from the run's context (the web route adds the user's memories
server-side), so a rule saved mid-conversation applies from the next run; the
browser applies it at once.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from typing import Annotated, Any, Literal

from pydantic import BaseModel, Field, TypeAdapter, ValidationError, field_validator

#: Straight-line miles to an estimated drive: a road-network detour factor at an
#: average speed. A planning estimate (the Area panel shows real drive times).
ROAD_FACTOR = 1.3
SPEED_MPH = 45.0

#: Columns an area rule may test: the feature matrix's numbers, plus derived ones.
AREA_COLUMNS: dict[str, tuple[str, str]] = {
    "endo_drive_min": ("Est. drive to the nearest endocrinologist", "min"),
    "nearest_endo_mi": ("Nearest endocrinologist", "mi"),
    "endos_within_30mi": ("Endocrinologists within 30 mi", "prescribers"),
    "diabetes_pct": ("Diabetes prevalence", "% of adults"),
    "diabetic_adults": ("Adults with diabetes", "people"),
    "adults": ("Adults", "people"),
    "obesity_pct": ("Obesity", "% of adults"),
    "age_45_64_pct": ("Aged 45–64", "%"),
    "age_65_plus_pct": ("Aged 65+", "%"),
    "uninsured_pct": ("Uninsured", "%"),
    "medicaid_pct": ("On Medicaid", "%"),
    "median_income": ("Median household income", "$"),
    "svi_overall": ("Social vulnerability", "0–1"),
    "hpsa_designated": ("Primary-care shortage area", "flag"),
    "class_openness": ("GLP-1 class openness", "per 1k 65+"),
    "resonance_index": ("Resonance index", "state = 100"),
}

Op = Literal["<=", "<", ">=", ">", "=="]
SYMBOL = {"<=": "≤", "<": "<", ">=": "≥", ">": ">", "==": "="}


class LabelRule(BaseModel):
    type: Literal["label"]
    indication: str = Field(min_length=3, max_length=120)
    min_age: int | None = Field(default=18, ge=0, le=99)
    product: str | None = Field(default=None, max_length=60)


class AreaRule(BaseModel):
    type: Literal["area"]
    column: str
    op: Op
    value: float

    @field_validator("column")
    @classmethod
    def _known(cls, column: str) -> str:
        if column not in AREA_COLUMNS:
            raise ValueError(f"unknown column {column!r}; use one of {', '.join(AREA_COLUMNS)}")
        return column


class ExcludeRule(BaseModel):
    type: Literal["exclude_areas"]
    zctas: list[Annotated[str, Field(pattern=r"^\d{5}$")]] = Field(min_length=1, max_length=500)
    reason: str | None = Field(default=None, max_length=120)


Rule = Annotated[LabelRule | AreaRule | ExcludeRule, Field(discriminator="type")]
_RULE = TypeAdapter(Rule)


def parse_rule(raw: Any) -> LabelRule | AreaRule | ExcludeRule | None:
    try:
        return _RULE.validate_python(raw)
    except ValidationError:
        return None


def rules_of(memories: Iterable[Mapping[str, Any]]) -> list[LabelRule | AreaRule | ExcludeRule]:
    """The valid rules among a user's memories (constraints only)."""
    out = []
    for memory in memories:
        if memory.get("kind") == "constraint" and (rule := parse_rule(memory.get("rule"))):
            out.append(rule)
    return out


def describe(rule: LabelRule | AreaRule | ExcludeRule) -> str:
    """One line for prompts, reasons and the Memories page (rules.ts says the same)."""
    if isinstance(rule, LabelRule):
        who = f"adults {rule.min_age}+" if rule.min_age else "patients"
        return f"Label: {rule.product + ', ' if rule.product else ''}{who} with {rule.indication}"
    if isinstance(rule, AreaRule):
        label, unit = AREA_COLUMNS[rule.column]
        value = f"{rule.value:g}"
        return f"{label} {SYMBOL[rule.op]} {value}{'' if unit in ('flag', '0–1') else ' ' + unit}"
    n = len(rule.zctas)
    what = f"ZIP {rule.zctas[0]}" if n == 1 else f"{n} ZIP areas"
    return f"Excluded by hand: {what}" + (f" ({rule.reason})" if rule.reason else "")


def drive_minutes(miles: float | None) -> float | None:
    if miles is None or (isinstance(miles, float) and math.isnan(miles)):
        return None
    return miles * ROAD_FACTOR / SPEED_MPH * 60


def _column(rows: Mapping[str, Sequence[Any]], key: str) -> Sequence[Any] | None:
    if key == "endo_drive_min" and key not in rows:
        miles = rows.get("nearest_endo_mi")
        return None if miles is None else [drive_minutes(_number(v)) for v in miles]
    return rows.get(key)


def _number(value: Any) -> float | None:
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, int | float) and not (isinstance(value, float) and math.isnan(value)):
        return float(value)
    return None


def _passes(value: float, op: str, target: float) -> bool:
    return {
        "<=": value <= target,
        "<": value < target,
        ">=": value >= target,
        ">": value > target,
        "==": value == target,
    }[op]


def excluded(
    rows: Mapping[str, Sequence[Any]], rules: Iterable[LabelRule | AreaRule | ExcludeRule]
) -> dict[str, list[str]]:
    """ZCTA → why it is excluded, for the areas some rule rules out.

    ``rows`` is the feature matrix by column (``zcta`` and the tested columns).
    An area rule on a column the matrix lacks excludes nothing: the rule can't
    be tested there, and saying so is the caller's job (``untestable``).
    """
    zctas = [str(z) for z in rows.get("zcta", [])]
    out: dict[str, list[str]] = {}
    for rule in rules:
        if isinstance(rule, ExcludeRule):
            mine = set(rule.zctas)
            for z in zctas:
                if z in mine:
                    out.setdefault(z, []).append(describe(rule))
        elif isinstance(rule, AreaRule):
            column = _column(rows, rule.column)
            if column is None:
                continue
            for z, raw in zip(zctas, column, strict=False):
                value = _number(raw)
                if value is None or not _passes(value, rule.op, rule.value):
                    out.setdefault(z, []).append(describe(rule))
    return out


def untestable(rows: Mapping[str, Sequence[Any]], rules: Iterable[LabelRule | AreaRule | ExcludeRule]) -> list[str]:
    """Area rules the matrix has no column for."""
    return [describe(r) for r in rules if isinstance(r, AreaRule) and _column(rows, r.column) is None]
