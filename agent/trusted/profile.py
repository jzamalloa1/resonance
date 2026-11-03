"""Profile a brand data file. A trusted script: Resonance's tools run it in the
sandbox (no approval needed), and its output streams to the Console.

    python3 profile.py <input file> <output json>

For each table (each sheet of a workbook): rows, columns, and per column its
type, completeness, distinct values, range, a few value shapes, and a hint of
the role it could play (geography, time, entity, metric, attribute). Counts
from 1 to 10 are reported as small cells, never listed.
"""

import json
import re
import sys
from pathlib import Path

import pandas as pd

GEO = {
    "zip5": re.compile(r"^(zip|zip5|zip_code|zipcode|zcta|zcta5|postal)$"),
    "zip3": re.compile(r"^zip3$"),
    "county": re.compile(r"(^|_)(county|county_fips|fips)$"),
    "dma": re.compile(r"(^|_)(dma|market)$"),
    "state": re.compile(r"^(state|st)$"),
    "territory": re.compile(r"(^|_)territory$"),
}
TIME = re.compile(r"(^|_)(date|day|week|week_start|month|quarter|year|period)($|_)")
ENTITY = re.compile(r"(^|_)(npi|hcp|prescriber|account|note_id|id)($|_)")
COUNT = re.compile(r"(nbrx|trx|nrx|rx|claims|patients|enrollments|approvals|starts|calls|samples|impressions|clicks)")
MONEY = re.compile(r"(spend|cost|usd|revenue|price)")


def shape(value: str) -> str:
    out = re.sub(r"[A-Z]", "A", value[:20])
    out = re.sub(r"[a-z]", "a", out)
    return re.sub(r"[0-9]", "9", out)


def role(name: str, series: pd.Series) -> tuple[str, str]:
    key = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")
    for kind, pattern in GEO.items():
        if pattern.search(key):
            return "geography", kind
    if TIME.search(key):
        grain = next((g for g in ("quarter", "month", "week") if g in key), "date")
        return "time", grain
    if ENTITY.search(key):
        return "entity", "npi" if "npi" in key else "id"
    numeric = pd.to_numeric(series, errors="coerce")
    if numeric.notna().mean() > 0.95:
        if MONEY.search(key):
            return "metric", "currency"
        if "rate" in key or "pct" in key or "share" in key:
            return "metric", "rate"
        return "metric", "count" if COUNT.search(key) or (numeric.dropna() % 1 == 0).all() else "number"
    text = series.dropna().astype(str)
    if len(text) and text.str.len().mean() > 40:
        return "attribute", "text"
    return "attribute", "category"


def column_profile(name: str, series: pd.Series) -> dict:
    values = series.dropna().astype(str)
    hint_role, hint_type = role(name, series)
    out = {
        "name": name,
        "role_hint": hint_role,
        "type_hint": hint_type,
        "non_null_pct": round(float(series.notna().mean() * 100), 1),
        "distinct": int(values.nunique()),
        "shapes": sorted({shape(v) for v in values.head(200)})[:4],
    }
    numeric = pd.to_numeric(series, errors="coerce")
    if numeric.notna().mean() > 0.95 and hint_role == "metric":
        out.update(
            min=float(numeric.min()),
            median=float(numeric.median()),
            max=float(numeric.max()),
            sum=float(numeric.sum()),
            small_cells=int(numeric.between(1, 10).sum()),
        )
    elif hint_role == "time":
        out.update(min=str(values.min()), max=str(values.max()))
    elif hint_role == "attribute" and hint_type == "category" and out["distinct"] <= 12:
        out["top"] = {str(k): int(v) for k, v in values.value_counts().head(8).items()}
    return out


def profile_table(name: str, frame: pd.DataFrame) -> dict:
    print(f"  {name}: {len(frame):,} rows × {len(frame.columns)} columns", flush=True)
    columns = []
    for column in frame.columns:
        p = column_profile(str(column), frame[column])
        columns.append(p)
        print(f"    {p['name']:<24} {p['role_hint']:<10} {p['type_hint']:<9} {p['distinct']:>8,} distinct", flush=True)
    return {"name": name, "rows": int(len(frame)), "columns": columns}


def main(source: str, target: str) -> None:
    path = Path(source)
    ext = path.suffix.lower()
    print(f"profiling {path.name} ({path.stat().st_size / 1024:,.0f} KB)", flush=True)
    if ext == ".xlsx":
        sheets = pd.read_excel(path, sheet_name=None, dtype=str)
        tables = [profile_table(sheet, frame) for sheet, frame in sheets.items()]
    elif ext in (".csv", ".tsv"):
        frame = pd.read_csv(path, sep="\t" if ext == ".tsv" else ",", dtype=str)
        tables = [profile_table(path.name, frame)]
    else:
        text = path.read_text(errors="replace")
        print(f"  text: {len(text):,} characters, {len(text.split()):,} words", flush=True)
        tables = []
    result = {"file": path.name, "tables": tables}
    Path(target).parent.mkdir(parents=True, exist_ok=True)
    Path(target).write_text(json.dumps(result, indent=1))
    print(f"wrote {target}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
