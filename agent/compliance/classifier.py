"""The PHI shield's model check, for columns the rules can't settle.

The model sees a column's name, the other column names, and the *shapes* of a
few values ("Aaaa Aaaa", "AA-99999"), never a value itself: a classifier that
read the data would itself be a model seeing PHI. Cheap tier, one call per
file at most.
"""

from __future__ import annotations

import json
import re

from agent_core.models import build_model

from compliance.phi import Ambiguous

PROMPT = """You check spreadsheet columns for patient-level identifiers (HIPAA PHI) before a file
is accepted. You never see values, only each column's name and the shapes of a few values
(A = uppercase letter, a = lowercase, 9 = digit, other characters as they are).

Prescriber (doctor) names and NPIs are NOT patient identifiers. Record keys of business
objects (call notes, campaigns, orders) are not patient identifiers. Patient names, medical
record numbers, member or insurance IDs, dates of birth, phone numbers and addresses ARE.

All columns in the file: {all_columns}

Columns to judge:
{columns}

Answer with JSON only, one entry per column to judge:
{{"<column>": {{"identifier": true|false, "reason": "<8 words or fewer>"}}}}"""


def classify(columns: list[Ambiguous], all_columns: list[str]) -> dict[str, tuple[bool, str]]:
    listing = "\n".join(f"- {c.column}: shapes {c.shapes}, {c.unique_ratio:.0%} distinct" for c in columns)
    model = build_model("cheap", stream=False)
    reply = model.invoke(PROMPT.format(all_columns=", ".join(all_columns), columns=listing))
    text = reply.text if hasattr(reply, "text") else str(reply.content)
    match = re.search(r"\{.*\}", text if isinstance(text, str) else str(text), re.S)
    verdicts = json.loads(match.group(0)) if match else {}
    out: dict[str, tuple[bool, str]] = {}
    for column in columns:
        verdict = verdicts.get(column.column) or {}
        out[column.column] = (bool(verdict.get("identifier")), str(verdict.get("reason") or "model verdict"))
    return out
