"""File previews: what the Workspace tab shows for each kind of file.

Tables come back as a JSON head (columns and up to PREVIEW_ROWS rows), text
and code as text, JSON as a value; images, PDFs and video are only typed here
(the browser fetches their bytes from ``/file``).
"""

from __future__ import annotations

import io
import json
import math
from pathlib import PurePosixPath
from typing import Any

import pandas as pd

PREVIEW_ROWS = 200
TEXT_LIMIT = 200_000
JSON_LIMIT = 2_000_000
JSON_ITEMS = 200

TABLES = {".csv", ".tsv", ".parquet", ".xlsx"}
IMAGES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp"}
MEDIA = {".svg": "image/svg+xml", ".pdf": "application/pdf", ".mp4": "video/mp4", ".webm": "video/webm"}
CODE = {
    ".py": "python",
    ".sql": "sql",
    ".sh": "bash",
    ".r": "r",
    ".md": "markdown",
    ".txt": "text",
    ".log": "text",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".toml": "toml",
    ".html": "html",
}
TYPES = {
    **IMAGES,
    **MEDIA,
    ".csv": "text/csv",
    ".tsv": "text/tab-separated-values",
    ".json": "application/json",
    ".geojson": "application/geo+json",
    ".parquet": "application/vnd.apache.parquet",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    **{ext: "text/plain" for ext in CODE},
}


def suffix(path: str) -> str:
    return PurePosixPath(path).suffix.lower()


def content_type(path: str) -> str:
    return TYPES.get(suffix(path), "application/octet-stream")


def kind(path: str) -> str:
    ext = suffix(path)
    if ext in TABLES:
        return "table"
    if ext in (".json", ".geojson"):
        return "json"
    if ext in CODE:
        return "text"
    if ext in IMAGES or ext == ".svg":
        return "image"
    if ext == ".pdf":
        return "pdf"
    if ext in (".mp4", ".webm"):
        return "video"
    return "binary"


def _cell(value: Any) -> Any:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    if isinstance(value, (int, float, str, bool)):
        return value
    if hasattr(value, "item"):
        try:
            return value.item()
        except ValueError, AttributeError:
            pass
    return str(value)


def _table(frame: pd.DataFrame, total: int | None) -> dict[str, Any]:
    head = frame.head(PREVIEW_ROWS)
    return {
        "kind": "table",
        "columns": [{"name": str(c), "dtype": str(head[c].dtype)} for c in head.columns],
        "rows": [[_cell(v) for v in row] for row in head.itertuples(index=False, name=None)],
        "total_rows": total,
    }


def table(path: str, data: bytes) -> dict[str, Any]:
    ext = suffix(path)
    if ext == ".parquet":
        import pyarrow.parquet as pq  # noqa: PLC0415

        parquet = pq.ParquetFile(io.BytesIO(data))
        batch = next(parquet.iter_batches(batch_size=PREVIEW_ROWS), None)
        frame = batch.to_pandas() if batch is not None else pd.DataFrame()
        return _table(frame, parquet.metadata.num_rows)
    if ext == ".xlsx":
        sheets = pd.read_excel(io.BytesIO(data), sheet_name=None, nrows=PREVIEW_ROWS, engine="openpyxl")
        name, frame = next(iter(sheets.items()))
        return {**_table(frame, None), "sheet": name, "sheets": list(sheets)}
    sep = "\t" if ext == ".tsv" else ","
    frame = pd.read_csv(io.BytesIO(data), sep=sep, nrows=PREVIEW_ROWS, dtype=str, keep_default_na=False)
    lines = data.count(b"\n")
    total = max(lines - 1 + (0 if data.endswith(b"\n") else 1), 0)
    return _table(frame, total)


def _trim(value: Any, depth: int = 0) -> Any:
    if isinstance(value, list):
        items = [_trim(v, depth + 1) for v in value[:JSON_ITEMS]]
        return items + [f"… {len(value) - JSON_ITEMS} more"] if len(value) > JSON_ITEMS else items
    if isinstance(value, dict):
        return {k: _trim(v, depth + 1) for k, v in value.items()}
    return value


def preview(path: str, data: bytes, size: int) -> dict[str, Any]:
    """The preview payload for one file (``data`` may be a prefix for text kinds)."""
    what = kind(path)
    base: dict[str, Any] = {"path": path, "size": size, "content_type": content_type(path)}
    if what == "table":
        return {**base, **table(path, data)}
    if what == "json":
        if size <= JSON_LIMIT:
            try:
                return {**base, "kind": "json", "value": _trim(json.loads(data))}
            except ValueError:
                pass
        return {**base, "kind": "text", "language": "json", "text": data[:TEXT_LIMIT].decode(errors="replace")}
    if what == "text":
        return {
            **base,
            "kind": "text",
            "language": CODE.get(suffix(path), "text"),
            "text": data[:TEXT_LIMIT].decode(errors="replace"),
            "truncated": size > TEXT_LIMIT,
        }
    return {**base, "kind": what}
