"""Background region scans: the scan, the look-alike match, the comparison, and
the job progress that goes to the web app. No network: public data, the app API
and the sandbox are fakes."""

import json

import pandas as pd
import pytest
from agent_core import app_api, events
from analytics import features as F
from tests.test_map import FakeBackend, areas_frame, published, runtime, rx_frame  # noqa: F401  (fixture)
from tools import regions
from tools.modeling import paths


def scan_areas():
    return areas_frame().assign(
        obesity_pct=40.0,
        age_45_64_pct=[22.0, 24.0, 26.0, 28.0],
        spanish_at_home_pct=[80.0, 70.0, 10.0, 5.0],
        median_income=50_000,
        uninsured_pct=[30.0, 25.0, 10.0, 8.0],
        medicaid_pct=20.0,
        hpsa_designated=[1, 1, 0, 0],
        svi_overall=[0.9, 0.8, 0.3, 0.2],
        land_sqmi=4.0,
    )


@pytest.fixture
def public(monkeypatch):
    rx = rx_frame().assign(
        last_name="X", first_name="Y", city="Z", brand="B", generic="g", beneficiaries=20, fills_30d=1.0
    )

    async def public_frame(state, report):
        return scan_areas(), rx

    monkeypatch.setattr(F, "public_frame", public_frame)


MODEL = {
    "drivers": [
        {"key": "diabetes_pct", "share": 0.6},
        {"key": "age_45_64_pct", "share": 0.4},
        {"key": "obesity_pct", "share": 0.0},
    ],
    "hotspots": {"profile": {"diabetes_pct": 0.9, "age_45_64_pct": 0.2, "obesity_pct": 0.5}},
    "suggested_weights": {"diabetes_pct": 0.6, "age_45_64_pct": 0.3, "diabetic_adults": 0.2, "resonance_index": -0.4},
}


def test_lookalike_matches_the_hotspot_profile_by_driver_share():
    areas = pd.DataFrame({"diabetes_pct": [20.0, 10.0, 15.0], "age_45_64_pct": [10.0, 30.0, 20.0]})
    match = regions.lookalike(areas, MODEL)
    # High diabetes, young-ish: closest to a profile of (0.9, 0.2).
    assert match.idxmax() == 0 and match.idxmin() == 1
    assert match.between(0, 100).all()
    assert regions.lookalike(areas, {"drivers": [], "hotspots": {"profile": {}}}) is None


async def test_scan_region_ranks_the_state_and_writes_its_files(published, public):  # noqa: F811
    backend = FakeBackend()
    result = json.loads(await regions.scan_region.coroutine(state="fl", runtime=runtime(backend)))
    assert result["state"] == "FL" and result["areas"] == 4 and result["areas_scored"] == 4
    assert result["weighed_by"] == "the default weights" and "resonance_index" not in result["weights"]
    assert len(result["top_opportunity"]) == 4 and "lookalikes" not in result
    assert set(backend.files) == {"/workspace/out/scan_fl.csv", "/workspace/out/scan_fl.json"}
    assert json.loads(backend.files["/workspace/out/scan_fl.json"])["state"] == "FL"


async def test_scan_region_matches_the_home_states_hotspots(published, public):  # noqa: F811
    backend = FakeBackend({paths("TX")["drivers_json"]: json.dumps(MODEL).encode()})
    result = json.loads(await regions.scan_region.coroutine(state="FL", runtime=runtime(backend), like="TX"))
    assert result["weighed_by"] == "the driver model's suggested weights"
    assert result["weights"] == {"diabetes_pct": 0.6, "age_45_64_pct": 0.3, "diabetic_adults": 0.2}
    assert result["lookalikes"]["like"] == "TX"
    assert all("lookalike" in row for row in result["top_opportunity"])


async def test_compare_regions_tables_the_scans_and_names_the_missing(published, public):  # noqa: F811
    backend = FakeBackend()
    await regions.scan_region.coroutine(state="FL", runtime=runtime(backend))
    out = json.loads(await regions.compare_regions.coroutine(states=["FL", "GA"], runtime=runtime(backend)))
    assert [row["state"] for row in out["comparison"]] == ["FL"] and out["not_scanned"] == ["GA"]
    assert out["file"] == "/workspace/out/region_comparison.csv" and out["file"] in backend.files


async def test_job_progress_goes_to_the_web_app_only_inside_a_job(monkeypatch):
    sent = []

    async def job_event(job, parent, name, payload):
        sent.append((job, parent, name, payload["step"]))

    async def no_dispatch(name, payload):
        return None

    monkeypatch.setattr(app_api, "job_event", job_event)
    monkeypatch.setattr(events, "adispatch_custom_event", no_dispatch)
    monkeypatch.setattr(events, "current_job", lambda: None)
    await events.Progress("c1", "Scan · FL")("PLACES", 0.1)
    monkeypatch.setattr(events, "current_job", lambda: ("job-1", "lead-1"))
    await events.Progress("c1", "Scan · FL")("ACS", 0.2)
    await events.console("c1", "cmd", "start")
    for task in list(events._PUSHES):
        await task
    assert sent == [("job-1", "lead-1", events.PROGRESS, "ACS")]
