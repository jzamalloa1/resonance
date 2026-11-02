"""The PHI shield on fixtures: identifiers blocked or redacted, aggregates pass,
the classifier never sees a value, and the demo pack behaves as designed."""

from pathlib import Path

import pytest
from compliance import phi

PACK = Path(__file__).resolve().parents[2] / "data" / "demo" / "velarin"


def csv(*rows: str) -> bytes:
    return ("\n".join(rows) + "\n").encode()


def test_patient_level_file_is_blocked():
    data = csv(
        "patient_name,dob,mrn,ssn,phone,zip5",
        "Ana Reyes,03/14/1961,MRN4481234,123-45-6789,956-555-0142,78501",
        "Luis Okafor,07/02/1958,MRN5512345,987-65-4321,956-555-0199,78502",
    )
    scan = phi.scan("followups.csv", data)
    assert scan.status == "blocked"
    assert {f.kind for f in scan.identifiers} == {"name", "dob", "mrn", "ssn", "phone"}
    assert scan.sanitized is None


def test_identifiers_found_by_value_when_the_name_says_nothing():
    data = csv("col_a,col_b", "123-45-6789,x", "987-65-4321,y", "111-22-3333,z")
    scan = phi.scan("mystery.csv", data)
    assert scan.status == "blocked"
    assert scan.identifiers[0].kind == "ssn" and scan.identifiers[0].by == "values"


def test_aggregates_pass_and_small_cells_are_flagged():
    data = csv("zip5,week_start,nbrx,trx", "78501,2026-09-28,4,31", "75001,2026-09-28,22,140")
    scan = phi.scan("nbrx.csv", data)
    assert scan.status == "clean" and scan.rows == 2
    small = {s.column: s.cells for s in scan.small_cells}
    assert small == {"nbrx": 1}


def test_prescriber_listings_are_not_patients():
    data = csv(
        "npi,last_name,first_name,phone,address,specialty",
        "1003004201,Philbrick,Natalie,361-555-0100,100 Main St,Internal Medicine",
    )
    assert phi.scan("hcps.csv", data).status == "clean"


def test_free_text_is_redacted_in_place():
    data = csv(
        "note_id,npi,note",
        'CN-1,1003004201,"Pt Maria Gonzalez (DOB 03/14/1961, MRN 4481234) stopped; '
        'Dr. Hernandez will call 956-555-0142."',
        'CN-2,1003004201,"Dr. Hernandez likes the once-weekly dosing for patients already on several pills."',
    )
    scan = phi.scan("notes.csv", data)
    assert scan.status == "redacted" and scan.redacted_columns == ["note"]
    text = scan.sanitized.decode()
    assert "Maria" not in text and "4481234" not in text and "956-555" not in text
    assert "Dr. Hernandez" in text and "Pt [NAME]" in text
    assert scan.redactions == {"dob": 1, "mrn": 1, "phone": 1, "name": 1}


def test_text_files_are_redacted():
    scan = phi.scan("memo.txt", b"Patient John Alvarez, SSN 123-45-6789, lives at 1420 Palm Ave, McAllen.")
    assert scan.status == "redacted"
    assert scan.sanitized.decode() == "Patient [NAME], SSN [SSN], lives at [ADDRESS], McAllen."


def test_the_classifier_sees_shapes_never_values():
    data = csv("contact,zip5", *(f"{n},7850{i % 10}" for i, n in enumerate(["Ana Reyes", "Luis Okafor", "Grace Ward"])))
    seen = {}

    def classify(columns, all_columns):
        seen["columns"] = columns
        return {c.column: (True, "patient names") for c in columns}

    scan = phi.scan("contacts.csv", data, classify)
    assert scan.status == "blocked" and scan.identifiers[0].by == "model"
    payload = repr(seen["columns"])
    assert "Reyes" not in payload and "Aaa Aaaaa" in payload
    assert scan.checked_by_model == ["contact"]


def test_unsupported_and_unreadable_files_are_blocked():
    assert phi.scan("archive.zip", b"PK").status == "blocked"
    assert phi.scan("broken.xlsx", b"not a workbook").status == "blocked"


@pytest.mark.skipif(not PACK.exists(), reason="demo pack not generated")
def test_demo_pack():
    status = {f.name: phi.scan(f.name, f.read_bytes()).status for f in PACK.iterdir() if f.name != "README.md"}
    assert status == {
        "call_notes.csv": "redacted",
        "dtc_campaign.csv": "clean",
        "field_insights.pdf": "clean",
        "hcp_activity.xlsx": "clean",
        "hub_enrollments.csv": "clean",
        "nbrx_by_zip_weekly.csv": "clean",
        "pharmacy_followups.csv": "blocked",
    }
