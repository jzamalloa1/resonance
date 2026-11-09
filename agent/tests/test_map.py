"""The map stage's agent side: features, suppression, the map tools, the map
state reducer and the app-context note. No network: public data, the app API
and the sandbox are fakes."""

import json
from types import SimpleNamespace

import pandas as pd
import pytest
from agent_core import app_api, events
from analytics import features as F
from compliance.suppression import count_columns, suppress
from langchain_core.messages import AIMessage, HumanMessage
from middleware.app_context import DESCRIPTION, read_map_context, with_note
from middleware.app_context import note as context_note
from middleware.canvas import merge_map
from tools import map as tools


class FakeBackend:
    def __init__(self, files=None):
        self.id = "box"
        self.files = dict(files or {})

    async def aupload_files(self, files):
        self.files.update(dict(files))
        return [SimpleNamespace(path=p, error=None) for p, _ in files]

    async def adownload_files(self, paths):
        return [SimpleNamespace(path=p, content=self.files.get(p), error=None) for p in paths]


def runtime(backend=None, call="call-1"):
    return SimpleNamespace(tool_call_id=call, backend=backend or FakeBackend(), thread=SimpleNamespace(id="t-1"))


@pytest.fixture
def published(monkeypatch):
    store: list[dict] = []

    async def publish_artifact(kind, title, meta, data, thread_id):
        store.append({"kind": kind, "title": title, "meta": meta, "data": data, "thread": thread_id})
        return {"id": f"art-{len(store)}", "kind": kind, "title": title}

    async def quiet(name, payload):
        return None

    monkeypatch.setattr(app_api, "publish_artifact", publish_artifact)
    monkeypatch.setattr(events, "emit", quiet)
    return store


def update_of(command):
    message = next(m for m in command.update["messages"])
    return command.update, json.loads(message.content)


# ---------------------------------------------------------------- features


def areas_frame():
    return pd.DataFrame(
        {
            "zcta": ["78501", "78502", "75001", "75002"],
            "county_name": ["Hidalgo County", "Hidalgo County", "Dallas County", "Dallas County"],
            "lat": [26.2, 26.25, 32.95, 33.0],
            "lon": [-98.23, -98.2, -96.84, -96.6],
            "adults": [30_000, 20_000, 10_000, 8_000],
            "age_65_plus_pct": [12.0, 14.0, 10.0, 16.0],
            "diabetic_adults": pd.array([5_000, 3_000, 1_000, 800], dtype="Int64"),
            "diabetes_pct": [16.7, 15.0, 10.0, 10.0],
        }
    )


def rx_frame():
    return pd.DataFrame(
        {
            "npi": ["1", "2", "3"],
            "zip5": ["78501", "75001", "99999"],
            "specialty": ["Endocrinology", "Family Practice", "Endocrinology"],
            "claims": [500, 200, 50],
        }
    )


def test_access_features_count_endocrinologists_and_class_claims():
    frame = F.access_features(areas_frame(), rx_frame())
    assert frame["endos_within_30mi"].tolist() == [1, 1, 0, 0]
    assert frame.loc[0, "nearest_endo_mi"] == 0.0
    # Class claims within 15 miles: the two McAllen ZIPs share 500; Dallas 200.
    assert frame["class_claims_15mi"].tolist() == [500, 500, 200, 200]


def test_add_brand_suppresses_small_counts_and_indexes_to_the_state():
    frame, stats = F.add_brand(areas_frame(), pd.Series({"78501": 100, "78502": 5, "75001": 0, "75002": 40}))
    assert pd.isna(frame.loc[1, "brand_nbrx"]) and pd.isna(frame.loc[1, "resonance_index"])
    assert frame.loc[2, "brand_nbrx"] == 0 and frame.loc[2, "resonance_index"] == 0
    state_rate = 145 / 9_800 * 1000
    assert frame.loc[0, "resonance_index"] == round(100 / 5_000 * 1000 / state_rate * 100, 1)
    assert stats["areas_suppressed"] == 1 and stats["brand_nbrx_total"] == 145


def test_prescriber_points_are_stable_and_carry_brand_share():
    per = pd.DataFrame(
        {
            "npi": ["1111111111", "2222222222", "3333333333"],
            "last_name": ["SMITH", "LEE", "NOWHERE"],
            "first_name": ["ANA", "BO", "X"],
            "specialty": ["Endocrinology", "Family Practice", "Internal Medicine"],
            "city": ["MCALLEN", "MCALLEN", "NOWHERE"],
            "zip5": ["78501", "78501", "00000"],
            "class_claims": [400, 90, 30],
            "top_brand": ["Ozempic", "Trulicity", "Ozempic"],
        }
    )
    zctas = pd.DataFrame({"zcta": ["78501"], "lat": [26.2], "lon": [-98.23], "land_sqmi": [9.0]})
    hcp = pd.DataFrame({"npi": ["1111111111", "2222222222"], "brand_rx": [60, 4], "class_rx": [300, 80]})
    points, stats = F.prescriber_points(per, zctas, hcp)
    again, _ = F.prescriber_points(per, zctas, hcp)
    assert points.equals(again)
    assert list(points["name"]) == ["Ana Smith", "Bo Lee"]
    assert points.loc[0, "brand_share"] == 0.2
    assert pd.isna(points.loc[1, "brand_rx"]) and pd.isna(points.loc[1, "brand_share"])
    assert abs(points.loc[0, "lat"] - 26.2) < 0.05 and points.loc[0, "lat"] != points.loc[1, "lat"]
    assert stats["prescribers"] == 2 and stats["brand_rx_suppressed"] == 1


def test_suppression_blanks_small_counts_but_not_zero_or_rates():
    frame = pd.DataFrame({"zcta": ["1", "2", "3"], "nbrx": [0, 4, 30], "rate": [0.5, 3.0, 9.0]})
    assert count_columns(frame) == ["nbrx"]
    out, hidden = suppress(frame, count_columns(frame))
    assert out["nbrx"].tolist()[0] == 0 and pd.isna(out["nbrx"][1]) and out["rate"].tolist() == [0.5, 3.0, 9.0]
    assert hidden == {"nbrx": 1}


# ---------------------------------------------------------------- tools


async def test_publish_layer_suppresses_and_adds_a_layer(published):
    csv = b"zip5,hub_abandon_pct,enrollments,label\n78501,0.49,40,a\n78502,0.2,7,b\n75001,0.1,0,c\n"
    rt = runtime(FakeBackend({"/workspace/out/hub.csv": csv}))
    command = await tools.publish_layer.coroutine(
        path="/workspace/out/hub.csv",
        title="Hub abandonment",
        value_column="hub_abandon_pct",
        runtime=rt,
        unit="share",
        extra_columns=["enrollments", "missing"],
        sources=["brand", "places"],
    )
    update, result = update_of(command)
    artifact = published[0]
    assert artifact["kind"] == "area" and artifact["thread"] == "t-1"
    assert artifact["data"]["columns"] == ["zcta", "hub_abandon_pct", "enrollments"]
    assert artifact["data"]["data"][1] == ["78502", 0.2, None]
    assert artifact["meta"]["suppressed"] == {"enrollments": 1}
    assert [s["id"] for s in artifact["meta"]["sources"]] == ["places"]
    layer = update["map"]["layers"][0]
    assert layer["id"] == "layer-art-1" and layer["visible"] and update["map"]["view"]["layer"] == "layer-art-1"
    assert result["areas"] == 3 and result["suppressed"] == {"enrollments": 1}


async def test_publish_layer_explains_what_is_wrong(published):
    rt = runtime(
        FakeBackend({"/workspace/out/x.csv": b"county,v\nA,1\n", "/workspace/out/d.csv": b"zcta,v\n1,1\n1,2\n"})
    )
    _, result = update_of(await tools.publish_layer.coroutine("/workspace/out/x.csv", "X", "v", rt))
    assert "no ZIP/ZCTA column" in result["error"]
    _, result = update_of(await tools.publish_layer.coroutine("/workspace/out/d.csv", "D", "v", rt))
    assert "aggregate" in result["error"]
    _, result = update_of(await tools.publish_layer.coroutine("/workspace/out/none.csv", "N", "v", rt))
    assert "No file" in result["error"]
    assert not published


async def test_set_weights_validates_and_fills_defaults():
    rt = runtime()
    update, result = update_of(await tools.set_weights.coroutine({"nope": 1.0}, "why", rt))
    assert "Unknown features" in result["error"] and "weights" not in update
    update, result = update_of(
        await tools.set_weights.coroutine({"resonance_index": -2, "svi_overall": 0.2}, "why", rt)
    )
    values = update["weights"]["values"]
    assert values["resonance_index"] == -1.0 and values["svi_overall"] == 0.2 and values["diabetes_pct"] == 0.3
    assert update["weights"]["source"] == "agent"


async def test_set_map_view_normalizes_places():
    update, _ = update_of(
        await tools.set_map_view.coroutine(
            runtime(), state="texas", zctas=["8501"], select="78501", layer="opportunity"
        )
    )
    view = update["map"]["view"]
    assert view["state"] == "TX" and view["zctas"] == ["08501"] and view["select"] == "78501"


async def test_build_area_features_publishes_areas_and_prescribers(published, monkeypatch):
    areas = areas_frame().assign(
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
    rx = rx_frame().assign(
        last_name="X", first_name="Y", city="Z", brand="B", generic="g", beneficiaries=20, fills_30d=1.0
    )

    async def public_frame(state, report):
        return areas.copy(), rx

    async def located(state, report):
        return areas[["zcta", "lat", "lon", "land_sqmi"]]

    async def dataset(dataset_id):
        mapping = {"columns": [{"column": "zip5", "role": "geography", "type": "zip5"}]}
        mapping["columns"].append({"column": "week_start", "role": "time", "type": "week"})
        return {
            "id": dataset_id,
            "name": "nbrx.csv",
            "status": "clean",
            "mappingStatus": "approved",
            "mapping": mapping,
        }

    async def dataset_bytes(dataset_id):
        return b"week_start,zip5,nbrx\n2026-01-05,78501,80\n2026-01-05,78502,3\n2026-01-12,75001,40\n"

    monkeypatch.setattr(F, "public_frame", public_frame)
    monkeypatch.setattr(F, "located_zctas", located)
    monkeypatch.setattr(app_api, "dataset", dataset)
    monkeypatch.setattr(app_api, "dataset_bytes", dataset_bytes)
    backend = FakeBackend()
    command = await tools.build_area_features.coroutine(
        state="TX", runtime=runtime(backend), brand=tools.BrandRx(dataset_id="d1", metric="nbrx", brand="Velarin")
    )
    update, result = update_of(command)
    features, points = published
    assert features["kind"] == "features" and points["kind"] == "points"
    assert "resonance_index" in features["data"]["columns"]
    assert {f["key"] for f in features["meta"]["features"]} >= {"diabetes_pct", "resonance_index"}
    assert features["meta"]["brand"]["period"] == ["2026-01-05", "2026-01-12"]
    assert [layer["id"] for layer in update["map"]["layers"]] == [
        "opportunity",
        "resonance",
        "prevalence",
        "prescribers",
    ]
    assert update["map"]["view"]["layer"] == "resonance"
    assert set(backend.files) == {"/workspace/out/area_features_tx.csv", "/workspace/out/prescribers_tx.csv"}
    assert result["files"] == sorted(backend.files) and len(result["top_opportunity"]) == 4
    assert result["brand"]["areas_suppressed"] == 1


async def test_brand_data_needs_an_approved_mapping(monkeypatch):
    async def dataset(dataset_id):
        return {"id": dataset_id, "name": "nbrx.csv", "status": "clean", "mappingStatus": "none"}

    monkeypatch.setattr(app_api, "dataset", dataset)
    with pytest.raises(ValueError, match="approved mapping"):
        await tools.brand_by_zip(tools.BrandRx(dataset_id="d1", metric="nbrx"))


# ---------------------------------------------------------------- state and context


def test_merge_map_merges_layers_by_id_and_keeps_the_newest_view():
    left = {"state": "TX", "layers": [{"id": "a", "v": 1}, {"id": "b"}], "view": {"at": 5, "state": "TX"}}
    merged = merge_map(left, {"layers": [{"id": "a", "v": 2}, {"id": "c"}], "view": {"at": 3}})
    assert [layer["id"] for layer in merged["layers"]] == ["a", "b", "c"] and merged["layers"][0]["v"] == 2
    assert merged["view"] == {"at": 5, "state": "TX"} and merged["state"] == "TX"
    assert merge_map(None, {"view": {"at": 1}}) == {"view": {"at": 1}}


def test_merge_map_starts_the_layers_over_for_another_state():
    texas = {"state": "TX", "layers": [{"id": "resonance"}, {"id": "prevalence"}, {"id": "layer-x"}]}
    louisiana = merge_map(texas, {"state": "LA", "layers": [{"id": "prevalence"}, {"id": "prescribers"}]})
    assert [layer["id"] for layer in louisiana["layers"]] == ["prevalence", "prescribers"]
    assert louisiana["state"] == "LA"
    published = merge_map(louisiana, {"layers": [{"id": "layer-y"}]})
    assert [layer["id"] for layer in published["layers"]] == ["prevalence", "prescribers", "layer-y"]


def test_app_context_goes_on_the_latest_user_message():
    value = {"layer": "opportunity", "selected": "78501", "mask": True}
    state = {
        "ag-ui": {
            "context": [
                {"description": "other", "value": "x"},
                {"description": DESCRIPTION, "value": json.dumps(value)},
            ]
        }
    }
    context = read_map_context(state)
    assert context == value
    text = context_note(context)
    assert "78501" in text and "NPI" in text and '"mask"' not in text
    messages = [
        HumanMessage("first"),
        AIMessage("ok"),
        HumanMessage([{"type": "text", "text": "second"}]),
        AIMessage(""),
    ]
    noted = with_note(messages, text)
    assert noted[0].content == "first" and messages[2].content == [{"type": "text", "text": "second"}]
    assert noted[2].content[-1]["text"] == text and noted[3] is messages[3]
    assert read_map_context({}) is None
    assert read_map_context({"ag-ui": {"context": [{"description": DESCRIPTION, "value": "{bad"}]}}) is None
