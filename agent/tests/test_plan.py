"""Phase 6's plan side: the budget optimizer (and its parity fixture with the
browser), the channel response curves on the Velarin pack, the target list,
and the modeling tools end to end against a fake sandbox that runs the trusted
scripts locally. No network.

Regenerate the optimizer fixture after changing analytics/optimizer.py:

    PYTHONPATH=agent uv run python agent/tests/test_plan.py
"""

import asyncio
import io
import json
import math
import shlex
import subprocess
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PACK = ROOT / "data" / "demo" / "velarin"
PARITY = HERE / "fixtures" / "optimizer-parity.json"
sys.path.insert(0, str(ROOT / "agent"))
sys.path.insert(0, str(ROOT / "agent" / "trusted"))

import channels  # noqa: E402
from agent_core import app_api, events, sandbox  # noqa: E402
from analytics.optimizer import Curve, allocate, response, spend_at  # noqa: E402
from langchain_core.messages import AIMessage  # noqa: E402
from middleware.canvas import merge_focus  # noqa: E402
from publicdata import markets  # noqa: E402
from tools import modeling  # noqa: E402

FOCUS = ["78130", "77511", "78641", "77077", "78539", "78570"]


# ---------------------------------------------------------------- optimizer


def curves_for_parity() -> list[dict]:
    rng = np.random.default_rng(6)
    out = [
        {"ceiling": round(float(c), 3), "scale": round(float(s), 1)}
        for c, s in zip(rng.uniform(1, 300, 30), rng.uniform(5_000, 400_000, 30), strict=True)
    ]
    return [*out, {"ceiling": 0.0, "scale": 10_000.0}, {"ceiling": 12.5, "scale": 12_000.0}]


def parity_cases() -> list[dict]:
    curves = curves_for_parity()
    cases = []
    for budget in (0, 10_000, 100_000, 750_000, 2_000_000, 100_000_000):
        for floor in (0.0, 1e-5, 5e-4):
            cases.append({"curves": curves, "budget": budget, "min_return": floor})
    cases.append({"curves": [], "budget": 500_000, "min_return": 0.0})
    cases.append({"curves": curves[:1], "budget": 50_000, "min_return": 0.0})
    for case in cases:
        a = allocate([Curve(c["ceiling"], c["scale"]) for c in case["curves"]], case["budget"], case["min_return"])
        case["expected"] = {
            "spend": a.spend,
            "nbrx": a.nbrx,
            "marginal": a.marginal,
            "spent": a.spent,
            "held_back": a.held_back,
            "total_nbrx": a.total_nbrx,
        }
    return cases


def test_parity_fixture_is_current():
    stored = json.loads(PARITY.read_text())["cases"]
    fresh = parity_cases()
    assert len(stored) == len(fresh)
    for s, f in zip(stored, fresh, strict=True):
        for key in ("spend", "nbrx"):
            assert s["expected"][key] == pytest.approx(f["expected"][key], rel=1e-12, abs=1e-9)
        assert s["expected"]["spent"] == pytest.approx(f["expected"]["spent"], rel=1e-12)


def test_allocation_spends_the_budget_at_equal_marginal_returns():
    curves = [Curve(c["ceiling"], c["scale"]) for c in curves_for_parity()]
    a = allocate(curves, 750_000)
    assert a.spent == pytest.approx(750_000, rel=1e-9)
    assert a.held_back == pytest.approx(0, abs=1e-3)
    for c, s in zip(curves, a.spend, strict=True):
        marginal = c.ceiling / c.scale * math.exp(-s / c.scale) if c.ceiling else 0
        if s > 0:
            assert marginal == pytest.approx(a.marginal, rel=1e-6)
        else:
            assert marginal <= a.marginal * (1 + 1e-9)
    # No other split of the same money does better (a few random ones).
    rng = np.random.default_rng(1)
    for _ in range(20):
        w = rng.dirichlet(np.ones(len(curves)))
        other = sum(response(c, 750_000 * x) for c, x in zip(curves, w, strict=True))
        assert other <= a.total_nbrx + 1e-9


def test_more_budget_never_buys_less_and_the_floor_holds_money_back():
    curves = [Curve(c["ceiling"], c["scale"]) for c in curves_for_parity()]
    totals = [allocate(curves, b).total_nbrx for b in (1e4, 1e5, 1e6, 1e7)]
    assert totals == sorted(totals)
    capped = allocate(curves, 100_000_000, min_return=1e-5)
    assert capped.held_back > 0 and capped.marginal == pytest.approx(1e-5)
    assert capped.spent == pytest.approx(sum(spend_at(c, 1e-5) for c in curves))
    assert allocate([], 1e6).spent == 0 and allocate(curves, 0).total_nbrx == 0


# ---------------------------------------------------------------- channel curves


@pytest.fixture(scope="module")
def areas():
    return pd.read_csv(HERE / "fixtures" / "area_features_tx.csv.gz", dtype={"zcta": str})


@pytest.fixture(scope="module")
def prescribers():
    return pd.read_csv(HERE / "fixtures" / "prescribers_tx_focus.csv.gz", dtype={"npi": str, "zip5": str})


@pytest.fixture(scope="module")
def hcp():
    return pd.read_excel(PACK / "hcp_activity.xlsx", dtype={"npi": str})


def focus_state() -> dict:
    return {
        "status": "approved",
        "state": "TX",
        "title": "Texas whitespace",
        "areas": [{"zcta": z, "name": f"Area {z}", "why": "untapped"} for z in FOCUS],
        "prescribers": [],
    }


def plan_inputs(tmp: Path, areas, prescribers, hcp) -> Path:
    inputs = tmp / "plan"
    inputs.mkdir()
    modeling.focus_inputs(focus_state(), areas, None, "TX").to_csv(inputs / "focus.csv", index=False)
    hcp.to_csv(inputs / "hcp.csv", index=False)
    prescribers.to_csv(inputs / "prescribers.csv", index=False)
    pd.read_csv(PACK / "dtc_campaign.csv")[["dma", "week_start", "spend_usd"]].to_csv(inputs / "dtc.csv", index=False)
    weekly = pd.read_csv(PACK / "nbrx_by_zip_weekly.csv", dtype={"zip5": str})
    dma = pd.Series(markets.assign("TX", areas["lat"], areas["lon"]), index=areas["zcta"])
    weekly.assign(dma=weekly["zip5"].map(dma)).dropna(subset=["dma"]).groupby(["dma", "week_start"], as_index=False)[
        "nbrx"
    ].sum().to_csv(inputs / "nbrx_dma.csv", index=False)
    hub = pd.read_csv(PACK / "hub_enrollments.csv", dtype={"zip3": str}).rename(columns={"pa_approvals": "approvals"})
    hub.groupby("zip3", as_index=False)[["approvals", "starts"]].sum().to_csv(inputs / "hub.csv", index=False)
    config = {
        "state": "TX",
        "state_diabetes_pct": 12.9,
        "brand_share_of_class": float(hcp["brand_rx"].sum() / hcp["class_rx"].sum()),
        "nbrx_per_trx": float(weekly["nbrx"].sum() / weekly["trx"].sum()),
    }
    (inputs / "config.json").write_text(json.dumps(config))
    return inputs


def test_rep_response_is_recovered(hcp):
    rep = channels.fit_rep(hcp)
    # The generator: brand share ∝ 1 + 0.25·log1p(calls), i.e. ~0.15-0.22 on the log scale.
    assert 0.1 < rep["gamma"] < 0.3 and rep["se"] < 0.03


def test_campaign_lift_is_recovered(areas):
    weekly = pd.read_csv(PACK / "nbrx_by_zip_weekly.csv", dtype={"zip5": str})
    dma = pd.Series(markets.assign("TX", areas["lat"], areas["lon"]), index=areas["zcta"])
    by_market = weekly.assign(dma=weekly["zip5"].map(dma)).dropna(subset=["dma"])
    fit = channels.fit_digital(pd.read_csv(PACK / "dtc_campaign.csv"), by_market, 0.6)
    assert fit and fit["beta"] > 0 and fit["markets"] >= 6
    truth = json.loads((ROOT / "data/demo/ground_truth.json").read_text())
    assert set(fit["flight_weeks"]) == set(truth["dtc"]["flights"])


def test_plan_curves_saturation_and_overlap(tmp_path, areas, prescribers, hcp):
    plan = channels.plan(plan_inputs(tmp_path, areas, prescribers, hcp), log=lambda _: None)
    by = {(c["zcta"], c["channel"]): c for c in plan["curves"]}
    assert all(c["ceiling"] > 0 and c["scale"] > 0 for c in plan["curves"])
    assert {c["channel"] for c in plan["curves"] if c["basis"] == "fitted"} == {"rep", "digital"}
    areas_by = {a["zcta"]: a for a in plan["areas"]}
    # The Valley: heavy abandonment and Spanish at home → copay and bilingual curves.
    for z in ("78539", "78570"):
        assert (z, "copay") in by and (z, "bilingual") in by
        assert areas_by[z]["abandonment"] > 0.4
    assert ("78641", "copay") not in by
    # Saturation: heavy rep coverage returns little on the next call.
    heavy = areas_by["77077"]["saturation"]
    assert heavy["level"] == "high" and heavy["next_call_vs_first"] < 0.3
    assert any("saturat" in n or "next call" in n for n in areas_by["77077"]["notes"])
    # Overlap: every focus market already ran the campaign.
    assert all(a["overlap"]["campaign_weeks"] > 0 for a in plan["areas"])


def test_summary_splits_the_budget(tmp_path, areas, prescribers, hcp):
    plan = channels.plan(plan_inputs(tmp_path, areas, prescribers, hcp), log=lambda _: None)
    s = modeling.summarize_plan(plan, 750_000, 1e-5)
    assert s["spent"] == pytest.approx(750_000, abs=100)
    assert s["new_patients_a_year"] > 0 and s["cost_per_new_patient"] > 0
    assert sum(v["spend"] for v in s["by_channel"].values()) == pytest.approx(750_000, abs=1_000)
    assert len(s["by_area"]) == len(FOCUS) and s["warnings"]


def test_target_list_ranks_and_suppresses(areas, prescribers, hcp):
    calls = hcp.groupby("npi")["rep_calls"].mean()
    tenth = modeling.target_list(focus_state(), prescribers, areas, calls).iloc[10]["npi"]
    focus = focus_state()
    focus["prescribers"] = [{"npi": tenth, "zcta": FOCUS[0], "why": "chosen"}]
    targets = modeling.target_list(focus, prescribers, areas, calls)
    assert targets.iloc[0]["approved_target"] == "Yes" and targets.iloc[0]["why"] == "chosen"
    assert targets["rank"].tolist() == list(range(1, len(targets) + 1))
    assert targets["miles_to_area"].max() <= 10
    small = prescribers.assign(brand_rx=np.where(prescribers["npi"] == tenth, 5, 50))
    shown, n = modeling.suppress_targets(modeling.target_list(focus_state(), small, areas, calls))
    assert n == 1 and (shown["brand_rx"] == "<11").sum() == 1
    assert shown.loc[shown["brand_rx"] == "<11", "brand_share"].isna().all()
    book = modeling.workbook(shown, focus, [("Title", "t")])
    sheets = pd.read_excel(io.BytesIO(book), sheet_name=None)
    assert list(sheets) == ["Targets", "Focus areas", "About"]
    assert "<11" in sheets["Targets"]["Brand Rx (period)"].astype(str).tolist()


def test_focus_reducer_keeps_areas_under_a_plan_update():
    focus = {**focus_state(), "plan": None}
    merged = merge_focus(focus, {"plan": {"artifact": "a1", "budget": 5}})
    assert merged["areas"] == focus["areas"] and merged["plan"]["artifact"] == "a1"
    fresh = merge_focus(merged, {**focus_state(), "title": "new", "plan": None})
    assert fresh["title"] == "new" and fresh["plan"] is None


# ---------------------------------------------------------------- tools, end to end


class LocalSandbox:
    """The fake backend's files on disk, and trusted scripts run with this Python."""

    def __init__(self, tmp: Path):
        self.root = tmp
        self.id = "box"
        self.files: dict[str, bytes] = {}

    def local(self, path: str) -> Path:
        return self.root / path.lstrip("/")

    async def aupload_files(self, files):
        self.files.update(dict(files))
        return [SimpleNamespace(path=p, error=None) for p, _ in files]

    async def adownload_files(self, paths):
        return [SimpleNamespace(path=p, content=self.files.get(p), error=None) for p in paths]

    def run(self, command: str) -> sandbox.RunResult:
        for path, data in self.files.items():
            target = self.local(path)
            target.parent.mkdir(parents=True, exist_ok=True)
            if path.endswith(".json"):
                data = data.replace(b"/workspace", str(self.root / "workspace").encode())
            target.write_bytes(data)
        args = shlex.split(command)
        args = [sys.executable, *(str(self.local(a)) if a.startswith("/workspace") else a for a in args[1:])]
        started = time.monotonic()
        done = subprocess.run(args, capture_output=True, text=True, check=False)
        for file in (self.root / "workspace").rglob("*"):
            if file.is_file():
                key = "/" + str(file.relative_to(self.root))
                if key not in self.files or file.stat().st_mtime >= started:
                    self.files[key] = file.read_bytes()
        return sandbox.RunResult(done.returncode, done.stdout, done.stderr, time.monotonic() - started)


@pytest.fixture
def box(tmp_path, monkeypatch, areas, prescribers):
    local = LocalSandbox(tmp_path)
    p = modeling.paths("TX")
    local.files[p["areas"]] = areas.to_csv(index=False).encode()
    local.files[p["prescribers"]] = prescribers.to_csv(index=False).encode()

    async def run(runtime, command, *, call_id, label, timeout=600):
        return await asyncio.to_thread(local.run, command)

    async def quiet(name, payload):
        return None

    monkeypatch.setattr(sandbox, "run", run)
    monkeypatch.setattr(events, "emit", quiet)
    return local


@pytest.fixture
def app(monkeypatch, hcp):
    store: dict[str, list] = {"artifacts": [], "exports": []}

    async def publish_artifact(kind, title, meta, data, thread_id):
        store["artifacts"].append({"kind": kind, "title": title, "meta": meta, "data": data})
        return {"id": f"art-{len(store['artifacts'])}"}

    async def publish_export(kind, title, filename, content, meta, thread_id):
        store["exports"].append({"kind": kind, "title": title, "filename": filename, "content": content, "meta": meta})
        return {"id": f"exp-{len(store['exports'])}"}

    def mapping(*columns: tuple[str, str, str]) -> dict:
        return {"mapping": {"columns": [{"column": c, "role": r, "type": k} for c, r, k in columns]}}

    weekly = pd.read_csv(PACK / "nbrx_by_zip_weekly.csv", dtype={"zip5": str})
    tables = {
        "hcp": (hcp, mapping(("npi", "entity", "npi"), ("quarter", "time", "quarter"))),
        "dtc": (
            pd.read_csv(PACK / "dtc_campaign.csv"),
            mapping(("dma", "geography", "dma"), ("week_start", "time", "week")),
        ),
        "nbrx": (weekly, mapping(("zip5", "geography", "zip5"), ("week_start", "time", "week"))),
        "hub": (pd.read_csv(PACK / "hub_enrollments.csv", dtype={"zip3": str}), mapping(("zip3", "geography", "zip3"))),
    }

    async def approved(dataset_id):
        frame, dataset = tables[dataset_id]
        return frame.copy(), {"name": f"{dataset_id}.csv", **dataset}

    async def audit(action, target, detail):
        store.setdefault("audit", []).append((action, target, detail))

    monkeypatch.setattr(app_api, "publish_artifact", publish_artifact)
    monkeypatch.setattr(app_api, "publish_export", publish_export)
    monkeypatch.setattr(app_api, "audit", audit)
    monkeypatch.setattr(modeling, "_approved_table", approved)
    return store


def runtime(box, state=None, call="call-1"):
    return SimpleNamespace(tool_call_id=call, backend=box, thread=SimpleNamespace(id="t-1"), state=state or {})


def update_of(command):
    message = command.update["messages"][-1]
    return command.update, json.loads(message.content)


async def test_fit_driver_model_publishes_layers_and_weights(box, app):
    update, result = update_of(await modeling.fit_driver_model.coroutine(state="texas", runtime=runtime(box)))
    assert "error" not in result, result
    assert result["fit"]["r2_cv"] > 0.7 and result["top_untapped"]
    art = app["artifacts"][0]
    assert art["kind"] == "drivers" and art["meta"]["key"] == "zcta"
    assert "untapped_nbrx" in art["data"]["columns"] and "fitted" not in art["data"]["columns"]
    assert [layer["id"] for layer in update["map"]["layers"]] == ["untapped", "expected", "lookalike"]
    assert update["weights"]["source"] == "model" and update["weights"]["values"]["endos_within_30mi"] > 0
    assert update["drivers"]["artifact"] == "art-1"


async def test_fit_driver_model_reports_a_missing_map(box, app):
    del box.files[modeling.paths("TX")["areas"]]
    _, result = update_of(await modeling.fit_driver_model.coroutine(state="TX", runtime=runtime(box)))
    assert "build the map first" in result["error"]


async def test_focus_plan_and_target_list(box, app, areas, prescribers):
    near = modeling.target_list(focus_state(), prescribers, areas).iloc[3]["npi"]
    proposal = modeling.FocusProposal(
        title="Texas whitespace",
        summary="Untapped look-alikes.",
        areas=[modeling.FocusArea(zcta=z, name=f"Area {z}", why="untapped") for z in [*FOCUS, "00000"]],
        prescribers=[modeling.FocusPrescriber(npi=near, zcta=FOCUS[0], why="big writer")],
    )
    # The model proposed one more area and prescriber than the user approved.
    original = proposal.model_dump()
    original["areas"].append({"zcta": "78501", "name": "McAllen", "why": "dropped"})
    original["prescribers"].append({"npi": "9999999999", "zcta": FOCUS[0], "why": "dropped"})
    call = AIMessage(
        content="", tool_calls=[{"id": "call-1", "name": "propose_focus_areas", "args": {"proposal": original}}]
    )
    rt = runtime(box, {"map": {"state": "TX"}, "messages": [call]})
    update, result = update_of(await modeling.propose_focus_areas.coroutine(proposal=proposal, runtime=rt))
    assert result["dropped_by_user"] == {"areas": ["78501 McAllen"], "prescribers": ["9999999999"]}
    focus = update["focus"]
    assert result["dropped_unknown_areas"] == ["00000"]
    assert [a["zcta"] for a in focus["areas"]] == FOCUS and focus["status"] == "approved"
    assert focus["areas"][0]["metrics"]["county_name"]
    assert focus["prescribers"][0]["specialty"]
    assert update["map"]["view"]["zctas"] == sorted(FOCUS)
    decision = {"areas": FOCUS, "prescribers": 1, "threadId": "t-1"}
    assert app["audit"] == [("focus.decision", "Texas whitespace", decision)]

    rt = runtime(box, {"focus": focus})
    update, result = update_of(
        await modeling.plan_channels.coroutine(
            budget_usd=750_000,
            runtime=rt,
            hcp=modeling.RepActivity(dataset_id="hcp"),
            campaign=modeling.Campaign(dataset_id="dtc"),
            brand=modeling.BrandRx(dataset_id="nbrx", metric="nbrx"),
            hub=modeling.HubData(dataset_id="hub"),
        )
    )
    assert "error" not in result, result
    assert result["plan"]["spent"] == pytest.approx(750_000, abs=100)
    assert result["fits"]["rep"]["gamma"] > 0 and result["fits"]["digital"]["beta"] > 0
    plan = app["artifacts"][-1]
    assert plan["kind"] == "plan" and plan["data"]["columns"][:3] == ["id", "zcta", "channel"]
    assert update["focus"]["plan"]["artifact"] == plan_id(app) and update["focus"]["plan"]["budget"] == 750_000

    masked = {"focus": focus, "ag-ui": {"context": [{"description": "resonance.map", "value": {"mask": True}}]}}
    activity = modeling.RepActivity(dataset_id="hcp")
    _, result = update_of(await modeling.export_target_list.coroutine(runtime=runtime(box, masked), hcp=activity))
    export = app["exports"][0]
    assert result["export"] == "exp-1" and result["names_left_out"] is True
    sheet = pd.read_excel(io.BytesIO(export["content"]), sheet_name="Targets")
    assert "Name" not in sheet.columns and sheet.iloc[0]["Approved target"] == "Yes"
    assert "Rep calls a quarter" in sheet.columns
    # Brand Rx comes from the activity file there, so small counts show as <11, not blank.
    rx = sheet["Brand Rx (period)"].astype(str)
    assert (rx == "<11").sum() == result["suppressed_brand_rx"] > 0
    assert box.files[modeling.paths("TX")["targets"]] == export["content"]


def plan_id(app):
    return f"art-{len(app['artifacts'])}"


async def test_plan_needs_approved_focus(box, app):
    _, result = update_of(await modeling.plan_channels.coroutine(budget_usd=1, runtime=runtime(box)))
    assert "propose_focus_areas first" in result["error"]


if __name__ == "__main__":
    PARITY.write_text(json.dumps({"cases": parity_cases()}, indent=1) + "\n")
    print(f"Wrote {PARITY}")
