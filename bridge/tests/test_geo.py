"""Map geometry: shapes from a synthetic shapefile, drive-time plumbing, endpoints."""

import io
import json
import sys
import zipfile
from pathlib import Path

import pytest
import shapefile
import shapely
from shapely.geometry import shape

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient  # noqa: E402
from workspace_bridge import app as bridge  # noqa: E402
from workspace_bridge import geo  # noqa: E402

TOKEN = "test-token"
AUTH = {"authorization": f"Bearer {TOKEN}"}


def _zip(fields: list[tuple], records: list[tuple[list, list]]) -> bytes:
    """A zipped shapefile with polygon records ``(attributes, ring)``."""
    shp, shx, dbf = io.BytesIO(), io.BytesIO(), io.BytesIO()
    with shapefile.Writer(shp=shp, shx=shx, dbf=dbf, shapeType=shapefile.POLYGON) as writer:
        for field in fields:
            writer.field(*field)
        for attrs, ring in records:
            writer.poly([ring])
            writer.record(*attrs)
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as archive:
        for ext, part in (("shp", shp), ("shx", shx), ("dbf", dbf)):
            archive.writestr(f"shapes.{ext}", part.getvalue())
    return out.getvalue()


def test_zcta_shapes_keep_the_state_and_stay_a_coverage():
    left = [[0.0, 0.0], [0.0, 0.01], *[[0.01, 0.01 - i * 0.0001] for i in range(101)], [0.0, 0.0]]
    right = [[0.01, 0.0], *[[0.01, i * 0.0001] for i in range(101)], [0.02, 0.01], [0.02, 0.0], [0.01, 0.0]]
    other = [[5.0, 5.0], [5.0, 5.01], [5.01, 5.01], [5.01, 5.0], [5.0, 5.0]]
    raw = _zip(
        [("ZCTA5CE20", "C", 5)],
        [(["78501"], left), (["78502"], right), (["10001"], other)],
    )
    collection = json.loads(geo.zcta_shapes_from(raw, {"78501", "78502"}))
    features = collection["features"]
    assert [f["id"] for f in features] == ["78501", "78502"]
    assert features[0]["properties"] == {"zcta": "78501"}
    a, b = (shape(f["geometry"]) for f in features)
    # Simplified (the shared edge's extra points go) without a gap or overlap.
    assert shapely.get_num_coordinates(a) < len(left)
    assert a.intersection(b).area == pytest.approx(0, abs=1e-12)
    assert a.union(b).area == pytest.approx(0.0002, rel=1e-3)


def test_county_shapes_carry_names_and_prevalence():
    square = [[-97.0, 30.0], [-97.0, 30.5], [-96.5, 30.5], [-96.5, 30.0], [-97.0, 30.0]]
    raw = _zip(
        [("GEOID", "C", 5), ("NAMELSAD", "C", 40), ("STUSPS", "C", 2)],
        [(["48453", "Travis County", "TX"], square)],
    )
    feature = json.loads(geo.county_shapes_from(raw, {"48453": 9.1}))["features"][0]
    assert feature["properties"] == {"geoid": "48453", "name": "Travis County", "state": "TX", "diabetes_pct": 9.1}


async def test_drive_times_skip_far_targets_and_read_the_matrix(monkeypatch):
    async def blob(key, fetch):
        return json.dumps({"sources_to_targets": [[{"time": 600}, {"time": None}]]}).encode()

    monkeypatch.setattr(geo.cache, "blob", blob)
    origin = {"lat": 26.2, "lon": -98.2}
    targets = [
        {"id": "near", "lat": 26.3, "lon": -98.1},
        {"id": "island", "lat": 26.1, "lon": -97.2},
        {"id": "far", "lat": 29.4, "lon": -98.5},
    ]
    minutes = await geo.drive_times(origin, targets)
    assert minutes == {"near": 10.0, "island": None, "far": None}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("INTERNAL_API_TOKEN", TOKEN)

    async def zcta(state):
        return b'{"type":"FeatureCollection","features":[]}'

    async def iso(lat, lon):
        return json.dumps({"lat": lat, "lon": lon}).encode()

    async def times(origin, targets):
        return {t["id"]: 12.5 for t in targets}

    monkeypatch.setattr(geo, "zcta_shapes", zcta)
    monkeypatch.setattr(geo, "isochrones", iso)
    monkeypatch.setattr(geo, "drive_times", times)
    return TestClient(bridge.app)


def test_geo_endpoints(client):
    assert client.get("/geo/zcta/TX").status_code == 401
    shapes = client.get("/geo/zcta/texas", headers=AUTH)
    assert shapes.status_code == 200 and shapes.headers["content-type"].startswith("application/geo+json")
    assert client.get("/geo/zcta/ZZ", headers=AUTH).status_code == 404
    assert client.get("/geo/isochrone?lat=26.2&lon=-98.2", headers=AUTH).json() == {"lat": 26.2, "lon": -98.2}
    assert client.get("/geo/isochrone?lat=0&lon=-98.2", headers=AUTH).status_code == 422
    body = {"origin": {"lat": 26.2, "lon": -98.2}, "targets": [{"id": "1234567890", "lat": 26.3, "lon": -98.1}]}
    result = client.post("/geo/drive-times", json=body, headers=AUTH).json()
    assert result["minutes"] == {"1234567890": 12.5} and "Valhalla" in result["source"]


def test_upstream_failures_become_502(client, monkeypatch):
    import httpx  # noqa: PLC0415

    async def broken(state):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(geo, "zcta_shapes", broken)
    response = client.get("/geo/zcta/TX", headers=AUTH)
    assert response.status_code == 502 and "upstream" in response.json()["detail"]


def test_label_check_runs_labelguard_for_the_mlr_card(client):
    label = {"type": "label", "indication": "type 2 diabetes", "min_age": 18, "product": "Velarin"}
    body = {"fields": {"headline": "Weekly dosing for teens", "body": "No side effects."}, "rules": [label, {"x": 1}]}
    assert client.post("/label-check", json=body).status_code == 401
    result = client.post("/label-check", json=body, headers=AUTH).json()
    assert result["label"] == "Velarin: adults 18+ with type 2 diabetes"
    assert [(f["field"], f["term"], f["severity"]) for f in result["findings"]] == [
        ("headline", "teens", "block"),
        ("body", "No side effects", "warn"),
    ]
    unlabeled = client.post("/label-check", json={"fields": {"headline": "For teens"}}, headers=AUTH).json()
    assert unlabeled == {"label": None, "findings": []}
