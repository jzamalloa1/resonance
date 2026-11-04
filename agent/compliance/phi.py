"""The PHI shield: patient identifiers never reach a model.

Every upload is scanned before it is stored or shown to an agent:

- **Tables** (CSV, TSV, XLSX): each column is judged by its name, by the shape
  of its values and, for the few that stay ambiguous, by a cheap model that
  sees only the column's name and value *shapes* ("Aaaa Aaaa", "99/99/9999"),
  never a value. A column of patient identifiers blocks the file: ask for an
  aggregate instead. Free-text columns are redacted in place.
- **Text** (PDF, TXT, MD): identifiers are redacted (SSNs, dates of birth with
  a cue, record numbers, phone numbers, emails, street addresses, and names
  after "patient"/"Pt"). A PDF with redactions is kept as redacted text.
- **Small cells**: patient-count columns with values from 1 to 10 are flagged
  (not blocked); every score, chart and export suppresses them later.

Prescribers are not patients: in a table keyed by NPI, names, phones and
addresses are a prescriber's public listing and pass.
"""

from __future__ import annotations

import io
import re
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from pathlib import PurePosixPath
from typing import Any, Literal

import pandas as pd

Status = Literal["clean", "redacted", "blocked"]

TABLE_EXTS = {".csv", ".tsv", ".xlsx"}
TEXT_EXTS = {".txt", ".md", ".pdf"}
JSON_EXTS = {".json", ".geojson"}
SUPPORTED = TABLE_EXTS | TEXT_EXTS | JSON_EXTS

SAMPLE = 1_000
SMALL_CELL_MAX = 10

# ---------------------------------------------------------------- text redaction

#: (kind, pattern, replacement). Order matters: specific before general.
REDACTIONS: list[tuple[str, re.Pattern[str], str]] = [
    ("ssn", re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), "[SSN]"),
    (
        "dob",
        re.compile(r"\b(?:DOB|D\.O\.B\.|date of birth|born(?: on)?)\s*:?\s*\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b", re.I),
        "[DOB]",
    ),
    ("mrn", re.compile(r"\bMRN\s*[:#]?\s*\d{4,}\b", re.I), "[MRN]"),
    ("email", re.compile(r"\b[\w.+-]+@[\w-]+\.[\w.-]+\b"), "[EMAIL]"),
    ("phone", re.compile(r"(?<!\d)\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}(?!\d)"), "[PHONE]"),
    (
        "address",
        re.compile(
            r"\b\d{1,5}\s+(?:[A-Z][a-z]+\s){1,3}"
            r"(?:St|Street|Ave|Avenue|Rd|Road|Blvd|Boulevard|Dr|Drive|Ln|Lane|Way|Ct|Court|Pkwy|Hwy)\b\.?"
        ),
        "[ADDRESS]",
    ),
    (
        "name",
        re.compile(r"\b(Pt\.?|[Pp]atient|Mr\.|Mrs\.|Ms\.)\s+[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+|\s+[A-Z]\.)?"),
        r"\1 [NAME]",
    ),
]


def redact(text: str) -> tuple[str, dict[str, int]]:
    """``text`` with identifiers replaced, and how many of each kind."""
    counts: dict[str, int] = {}
    for kind, pattern, replacement in REDACTIONS:
        text, n = pattern.subn(replacement, text)
        if n:
            counts[kind] = counts.get(kind, 0) + n
    return text, counts


# ---------------------------------------------------------------- columns

_IDENTIFIER_NAMES: list[tuple[str, re.Pattern[str]]] = [
    ("ssn", re.compile(r"(^|_)(ssn|social_security)")),
    ("dob", re.compile(r"(^|_)(dob|birth|birthdate|date_of_birth|birth_date)($|_)")),
    ("mrn", re.compile(r"(^|_)(mrn|medical_record|record_number|chart_number)")),
    (
        "member_id",
        re.compile(r"(^|_)(member_id|subscriber_id|policy_number|insurance_id|medicaid_id|medicare_id|mbi|hicn)"),
    ),
    ("email", re.compile(r"(^|_)(e_?mail)($|_)")),
    ("phone", re.compile(r"(^|_)(phone|telephone|tel|mobile|cell|fax)($|_)")),
    ("address", re.compile(r"(^|_)(address|street|addr|address_?1|address_?2)($|_)")),
    ("name", re.compile(r"(^|_)(name|first_name|last_name|full_name|middle_name|surname|given_name)($|_)")),
]
_PATIENT_CUE = re.compile(r"(^|_)(patient|pt|member|beneficiary|client|subscriber|person)(_|$)")
#: In a prescriber-keyed table these describe the prescriber's public listing.
_PRESCRIBER_PUBLIC = {"name", "phone", "address", "email"}
_PRESCRIBER_KEY = re.compile(r"(^|_)(npi|prscrbr_npi|prescriber_npi|hcp_npi)($|_)")
#: Column names that are never identifiers, whatever their values look like.
_SAFE = re.compile(
    r"^(zip|zip3|zip5|zcta|fips|county|county_fips|state|city|dma|market|territory|rep_territory|region|"
    r"week|week_start|month|quarter|year|date|call_date|brand|generic|drug|product|specialty|channel|"
    r"campaign|theme|npi)$"
)
_COUNT = re.compile(
    r"(^|_)(nbrx|trx|nrx|rx|claims|patients|enrollments|approvals|pa_approvals|starts|benes|beneficiaries|fills|members)($|_)"
)

PERSON = re.compile(r"^[A-Z][a-z'’-]+(?:\s[A-Z]\.?)?(?:\s[A-Z][a-z'’-]+){1,2}$")
VALUE_TESTS: list[tuple[str, re.Pattern[str], float]] = [
    ("ssn", re.compile(r"^\d{3}-\d{2}-\d{4}$"), 0.2),
    ("email", re.compile(r"^[\w.+-]+@[\w-]+\.[\w.-]+$"), 0.2),
    ("phone", re.compile(r"^\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}$"), 0.3),
    ("mrn", re.compile(r"^MRN\s*\d{4,}$", re.I), 0.2),
]


def normalize(column: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", column.strip().lower()).strip("_")


def shape(value: str) -> str:
    """A value's shape, safe to show a model: letters → A/a, digits → 9."""
    out = re.sub(r"[A-Z]", "A", value[:24])
    out = re.sub(r"[a-z]", "a", out)
    return re.sub(r"[0-9]", "9", out)


@dataclass
class ColumnFinding:
    column: str
    kind: str
    reason: str
    by: Literal["name", "values", "model"] = "name"


@dataclass
class Ambiguous:
    """A column the rules can't settle, described without its values."""

    column: str
    shapes: list[str]
    unique_ratio: float
    mean_length: float


@dataclass
class SmallCells:
    column: str
    cells: int
    share: float


@dataclass
class Scan:
    name: str
    status: Status = "clean"
    kind: Literal["table", "text", "other"] = "other"
    rows: int | None = None
    columns: list[str] = field(default_factory=list)
    identifiers: list[ColumnFinding] = field(default_factory=list)
    redactions: dict[str, int] = field(default_factory=dict)
    redacted_columns: list[str] = field(default_factory=list)
    small_cells: list[SmallCells] = field(default_factory=list)
    checked_by_model: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    #: The bytes to store when they differ from the upload (redacted).
    sanitized: bytes | None = None
    sanitized_name: str | None = None

    def report(self) -> dict[str, Any]:
        """Everything but the bytes: what the data room and the agent see."""
        out = asdict(self)
        out.pop("sanitized")
        return out


#: Settles ambiguous columns: ``{column: (is_identifier, reason)}``. Sees shapes only.
Classifier = Callable[[list[Ambiguous], list[str]], dict[str, tuple[bool, str]]]


def _read_table(name: str, data: bytes) -> dict[str, pd.DataFrame]:
    ext = PurePosixPath(name).suffix.lower()
    if ext == ".xlsx":
        return pd.read_excel(io.BytesIO(data), sheet_name=None, dtype=str, engine="openpyxl")
    sep = "\t" if ext == ".tsv" else ","
    return {"": pd.read_csv(io.BytesIO(data), sep=sep, dtype=str, keep_default_na=False, na_values=[""])}


def _values(series: pd.Series) -> list[str]:
    return [v for v in series.dropna().astype(str).head(SAMPLE) if v.strip()]


def _is_free_text(values: list[str]) -> bool:
    if not values:
        return False
    mean = sum(len(v) for v in values) / len(values)
    spaced = sum(1 for v in values if " " in v) / len(values)
    return mean > 40 and spaced > 0.5


def _judge(column: str, values: list[str], prescriber_keyed: bool) -> ColumnFinding | None:
    key = normalize(column)
    if _SAFE.match(key):
        return None
    for kind, pattern in _IDENTIFIER_NAMES:
        if not pattern.search(key):
            continue
        if prescriber_keyed and kind in _PRESCRIBER_PUBLIC and not _PATIENT_CUE.search(key):
            return None
        if kind == "name" and not _PATIENT_CUE.search(key):
            # A bare "name": only people's names count.
            people = sum(1 for v in values if PERSON.match(v)) / max(len(values), 1)
            if people < 0.6:
                return None
        return ColumnFinding(column, kind, f"column name suggests {kind.replace('_', ' ')}")
    if prescriber_keyed:
        return None
    for kind, pattern, threshold in VALUE_TESTS:
        hits = sum(1 for v in values if pattern.match(v.strip())) / max(len(values), 1)
        if hits >= threshold:
            return ColumnFinding(column, kind, f"{hits:.0%} of values look like {kind}", by="values")
    return None


def _ambiguous(column: str, values: list[str]) -> Ambiguous | None:
    key = normalize(column)
    if _SAFE.match(key) or _COUNT.search(key) or not values:
        return None
    numeric = sum(1 for v in values if re.fullmatch(r"-?\d+(\.\d+)?", v.strip())) / len(values)
    if numeric > 0.95:
        return None
    unique = len(set(values)) / len(values)
    looks_like_key = key.endswith("_id") or key == "id" or "contact" in key or "person" in key
    people = sum(1 for v in values if PERSON.match(v)) / len(values)
    if (looks_like_key and unique > 0.9) or people > 0.3:
        return Ambiguous(column, sorted({shape(v) for v in values[:50]})[:6], round(unique, 3), 0.0)
    return None


def _small_cells(frame: pd.DataFrame) -> list[SmallCells]:
    found = []
    for column in frame.columns:
        if not _COUNT.search(normalize(str(column))):
            continue
        values = pd.to_numeric(frame[column], errors="coerce")
        small = int(values.between(1, SMALL_CELL_MAX).sum())
        if small:
            found.append(SmallCells(str(column), small, round(small / max(int(values.notna().sum()), 1), 3)))
    return found


def _scan_table(scan: Scan, data: bytes, classify: Classifier | None) -> None:
    sheets = _read_table(scan.name, data)
    scan.kind = "table"
    scan.rows = sum(len(f) for f in sheets.values())
    redacted_any = False
    for sheet, frame in sheets.items():
        prefix = f"{sheet}: " if sheet else ""
        columns = [str(c) for c in frame.columns]
        scan.columns += [f"{prefix}{c}" for c in columns]
        prescriber_keyed = any(_PRESCRIBER_KEY.search(normalize(c)) for c in columns)
        unsettled: list[Ambiguous] = []
        for column in columns:
            values = _values(frame[column])
            finding = _judge(column, values, prescriber_keyed)
            if finding:
                finding.column = f"{prefix}{column}"
                scan.identifiers.append(finding)
                continue
            if _is_free_text(values):
                if PurePosixPath(scan.name).suffix.lower() == ".xlsx":
                    texts = " ".join(values)
                    if redact(texts)[1]:
                        scan.identifiers.append(
                            ColumnFinding(f"{prefix}{column}", "free text", "identifiers in free text; upload as CSV")
                        )
                    continue
                cleaned = frame[column].fillna("").astype(str).map(redact)
                counts: dict[str, int] = {}
                for _, c in cleaned:
                    for k, n in c.items():
                        counts[k] = counts.get(k, 0) + n
                if counts:
                    frame[column] = [t for t, _ in cleaned]
                    scan.redacted_columns.append(f"{prefix}{column}")
                    for k, n in counts.items():
                        scan.redactions[k] = scan.redactions.get(k, 0) + n
                    redacted_any = True
                continue
            if not prescriber_keyed and (amb := _ambiguous(column, values)):
                unsettled.append(amb)
        if unsettled and classify:
            verdicts = classify(unsettled, columns)
            for amb in unsettled:
                scan.checked_by_model.append(f"{prefix}{amb.column}")
                is_identifier, reason = verdicts.get(amb.column, (False, "no verdict"))
                if is_identifier:
                    scan.identifiers.append(ColumnFinding(f"{prefix}{amb.column}", "identifier", reason, by="model"))
        elif unsettled:
            scan.notes.append(
                "Unchecked (no classifier): " + ", ".join(a.column for a in unsettled) + ". Review before analysis."
            )
        scan.small_cells += [SmallCells(f"{prefix}{s.column}", s.cells, s.share) for s in _small_cells(frame)]
        sheets[sheet] = frame
    if scan.identifiers:
        scan.status = "blocked"
        kinds = sorted({f.kind for f in scan.identifiers})
        scan.notes.insert(0, f"Patient-level identifiers ({', '.join(kinds)}): upload an aggregated version instead.")
    elif redacted_any:
        scan.status = "redacted"
        frame = sheets[""]
        sep = "\t" if PurePosixPath(scan.name).suffix.lower() == ".tsv" else ","
        scan.sanitized = frame.to_csv(index=False, sep=sep).encode()


def _pdf_text(data: bytes) -> str:
    from pypdf import PdfReader  # noqa: PLC0415

    reader = PdfReader(io.BytesIO(data))
    return "\n\n".join((page.extract_text() or "") for page in reader.pages)


def pdf_text(data: bytes) -> str:
    """The text of a PDF (for the agent's text notes)."""
    return _pdf_text(data)


def _scan_text(scan: Scan, data: bytes) -> None:
    ext = PurePosixPath(scan.name).suffix.lower()
    text = _pdf_text(data) if ext == ".pdf" else data.decode("utf-8", errors="replace")
    scan.kind = "text"
    cleaned, counts = redact(text)
    if counts:
        scan.status = "redacted"
        scan.redactions = counts
        scan.sanitized = cleaned.encode()
        if ext == ".pdf":
            scan.sanitized_name = f"{PurePosixPath(scan.name).stem}.txt"
            scan.notes.append("The PDF held identifiers: its redacted text is kept instead of the file.")


def scan(name: str, data: bytes, classify: Classifier | None = None) -> Scan:
    """Scan one upload. Never raises on bad content: an unreadable file is blocked."""
    result = Scan(name=name)
    ext = PurePosixPath(name).suffix.lower()
    if ext not in SUPPORTED:
        result.status = "blocked"
        result.notes.append(f"Unsupported file type {ext or '(none)'}.")
        return result
    try:
        if ext in TABLE_EXTS:
            _scan_table(result, data, classify)
        else:
            # JSON is scanned as text: redaction keeps it valid (strings stay strings).
            _scan_text(result, data)
            if ext in JSON_EXTS:
                result.kind = "other"
    except Exception as error:  # noqa: BLE001 - a file we can't read is a file we don't pass
        result.status = "blocked"
        result.notes.append(f"Couldn't read the file: {error}")
    return result
