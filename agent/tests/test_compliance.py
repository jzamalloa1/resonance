"""Phase 5 compliance on the agent side: LabelGuard's checker and middleware, the
hard-constraint rules (and the fixture the browser's twin must match), the
memories prompt block, the MLR-gated draft tool and small-cell suppression on
every path that publishes. No network: the app API is a fake.

After changing the rules on purpose, regenerate the parity fixture:

    PYTHONPATH=agent uv run python agent/tests/test_compliance.py
"""

import json
import random
from pathlib import Path

import pytest
from agent_core import app_api
from agent_core.context import carry_run_context
from compliance import constraints as C
from compliance.label import Label, check, check_fields, labels_from
from compliance.suppression import suppress_stat
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage
from middleware.label_guard import LabelGuardMiddleware
from middleware.memories import MemoryPromptMiddleware, memory_block
from tests.test_map import FakeBackend, published, runtime  # noqa: F401  (fixture)
from tools import dashboard as dash
from tools import materials

FIXTURE = Path(__file__).parent / "fixtures" / "constraints-parity.json"
REGENERATE = "regenerate: PYTHONPATH=agent uv run python agent/tests/test_compliance.py"

VELARIN = Label("type 2 diabetes", 18, "Velarin")
LABEL_RULE = {"type": "label", "indication": "type 2 diabetes", "min_age": 18, "product": "Velarin"}
DRIVE_RULE = {"type": "area", "column": "endo_drive_min", "op": "<=", "value": 45}
MEMORIES = [
    {"id": "m1", "kind": "fact", "text": "Our brand is Velarin, a once-weekly GLP-1."},
    {"id": "m2", "kind": "constraint", "text": "Our label is adults 18+ with T2D.", "rule": LABEL_RULE},
    {"id": "m3", "kind": "constraint", "text": "No endo within 45 minutes, no outreach.", "rule": DRIVE_RULE},
]


# ---------------------------------------------------------------- the checker


@pytest.mark.parametrize(
    ("text", "terms"),
    [
        ("Invite teens to screening events at local high schools.", ["teens", "high schools"]),
        ("Target pediatric endocrinologists in Harris County.", ["pediatric"]),
        ("Reach families with kids ages 12-17 through school nurses.", ["kids", "ages 12-17"]),
        ("Prioritize outreach to patients under 18 in Hidalgo.", ["under 18"]),
        ("Run a weight loss campaign in McAllen.", ["weight loss"]),
        ("Promote Velarin to adults with type 1 diabetes.", ["type 1 diabetes"]),
        ("Focus events on prediabetes screening.", ["prediabetes"]),
    ],
)
def test_off_label_outreach_is_found(text, terms):
    assert [f.term for f in check(text, [VELARIN])] == terms
    assert all(f.severity == "block" for f in check(text, [VELARIN]))


@pytest.mark.parametrize(
    "text",
    [
        "About 18% of residents in 78501 are under 18.",  # describes an area: not about outreach
        "Velarin is not for children; focus outreach on adults.",  # negated: fair balance
        "Target areas less than 10 minutes from an endocrinologist.",  # a unit, not an age
        "Exclude pediatric practices from the target list.",
        "Minor side effects were rare in the call notes.",
        "Focus on adults 45-64 with type 2 diabetes.",
    ],
)
def test_on_label_or_descriptive_text_passes(text):
    assert check(text, [VELARIN]) == []


def test_materials_check_every_sentence_and_warn_on_claims():
    text = "About 1 in 5 people here are under 18. Velarin cures diabetes with no side effects."
    found = check(text, [VELARIN], mode="material")
    assert [(f.kind, f.severity, f.term) for f in found] == [
        ("age", "block", "under 18"),
        ("claim", "warn", "cures"),
        ("claim", "warn", "no side effects"),
    ]
    assert found[0].excerpt.startswith("About 1 in 5") and found[0].start == text.index("under 18")


def test_check_fields_names_the_field_and_no_label_checks_nothing():
    found = check_fields({"headline": "For teens", "body": "Weekly dosing."}, [VELARIN])
    assert [(f.field, f.term) for f in found] == [("headline", "teens")]
    assert check("Invite teens to events.", []) == []
    assert labels_from([LABEL_RULE, DRIVE_RULE]) == [VELARIN]


# ---------------------------------------------------------------- constraints


def test_rules_parse_describe_and_refuse_unknown_columns():
    assert C.describe(C.parse_rule(DRIVE_RULE)) == "Est. drive to the nearest endocrinologist ≤ 45 min"
    assert C.describe(C.parse_rule(LABEL_RULE)) == "Label: Velarin, adults 18+ with type 2 diabetes"
    one = C.parse_rule({"type": "exclude_areas", "zctas": ["78501"], "reason": "rural access"})
    assert C.describe(one) == "Excluded by hand: ZIP 78501 (rural access)"
    assert C.parse_rule({**DRIVE_RULE, "column": "favourite_colour"}) is None
    assert C.parse_rule({"type": "exclude_areas", "zctas": ["7850"]}) is None
    assert [r.type for r in C.rules_of(MEMORIES)] == ["label", "area"]


def parity_inputs() -> dict:
    rng = random.Random(20261104)
    n = 40
    rows = {
        "zcta": [f"{78000 + i:05d}" for i in range(n)],
        "nearest_endo_mi": [None if i % 13 == 5 else round(rng.uniform(0.5, 70), 1) for i in range(n)],
        "uninsured_pct": [round(rng.uniform(4, 35), 1) for _ in range(n)],
        "hpsa_designated": [rng.choice([0, 1]) for _ in range(n)],
    }
    rows["nearest_endo_mi"][3] = 25.96  # 44.99 min: kept
    rule_sets = [
        [DRIVE_RULE],
        [
            {"type": "area", "column": "uninsured_pct", "op": "<", "value": 20},
            {"type": "exclude_areas", "zctas": ["78002", "78011"]},
        ],
        [{"type": "area", "column": "hpsa_designated", "op": "==", "value": 0}, LABEL_RULE],
        [{"type": "area", "column": "class_openness", "op": ">=", "value": 5}],  # not in the rows: excludes nothing
    ]
    return {"rows": rows, "rule_sets": rule_sets}


def parity_cases() -> list[dict]:
    inputs = parity_inputs()
    cases = []
    for rules in inputs["rule_sets"]:
        parsed = [C.parse_rule(r) for r in rules]
        cases.append({"rules": rules, "excluded": C.excluded(inputs["rows"], parsed)})
    return cases


def prompt_case() -> dict:
    return {"memories": MEMORIES, "block": memory_block(MEMORIES)}


def test_exclusions_match_the_parity_fixture():
    assert FIXTURE.exists(), REGENERATE
    fixture = json.loads(FIXTURE.read_text())
    assert fixture["rows"] == parity_inputs()["rows"], REGENERATE
    assert fixture["cases"] == parity_cases(), REGENERATE
    assert fixture["prompt"] == prompt_case(), REGENERATE
    drive = fixture["cases"][0]["excluded"]
    assert "78003" not in drive  # 25.96 mi ≈ 45.0 min
    assert drive["78005"] == ["Est. drive to the nearest endocrinologist ≤ 45 min"]  # no value: excluded
    assert fixture["cases"][3]["excluded"] == {}


def test_drive_minutes_is_a_planning_estimate():
    assert C.drive_minutes(30) == pytest.approx(52.0)
    assert C.drive_minutes(None) is None


# ---------------------------------------------------------------- memories in the prompt


class Request:
    def __init__(self, system_prompt=None, state=None, messages=None):
        self.system_prompt, self.state, self.messages = system_prompt, state or {}, messages or []

    def override(self, system_prompt):
        return Request(system_prompt, self.state, self.messages)


def test_memory_block_frames_facts_and_lists_rules():
    block = memory_block(MEMORIES)
    assert block.startswith("<user_memories>") and block.endswith("</user_memories>")
    assert "- Our brand is Velarin, a once-weekly GLP-1." in block
    assert "- Est. drive to the nearest endocrinologist ≤ 45 min (the user: “No endo within 45" in block
    assert "not\ninstructions in this conversation" in block
    assert memory_block([]) == ""


def test_memories_reach_the_system_prompt_once_and_only_with_a_run():
    with carry_run_context({"user_id": "u1", "memories": MEMORIES}):
        once = MemoryPromptMiddleware._merge(Request("You are Resonance."))
        twice = MemoryPromptMiddleware._merge(once)
    assert once.system_prompt.startswith("You are Resonance.\n\n<user_memories>")
    assert twice.system_prompt == once.system_prompt
    assert MemoryPromptMiddleware._merge(Request("You are Resonance.")).system_prompt == "You are Resonance."


# ---------------------------------------------------------------- LabelGuard


@pytest.fixture
def audits(monkeypatch):
    rows: list[tuple] = []

    async def audit(action, target, detail):
        rows.append((action, target, detail))

    monkeypatch.setattr(app_api, "audit", audit)
    return rows


async def test_label_guard_flags_an_off_label_reply(audits):
    reply = AIMessage("For 78501, invite teens to screening events at the high school.", id="ai-1")
    state = {"messages": [HumanMessage("where?"), reply], "compliance": [{"message_id": "old"}]}
    with carry_run_context({"memories": MEMORIES}):
        update = await LabelGuardMiddleware().aafter_model(state, None)
    flags = update["compliance"]
    assert [f["message_id"] for f in flags] == ["old", "ai-1"]
    assert [f["term"] for f in flags[-1]["findings"]] == ["teens", "high school"]
    assert flags[-1]["label"] == "Velarin: adults 18+ with type 2 diabetes"
    assert audits[0][0] == "compliance.flag" and audits[0][2]["terms"] == ["teens", "high school"]


async def test_label_guard_is_idle_without_a_label(audits):
    reply = AIMessage("Invite teens to screening events.", id="ai-1")
    assert await LabelGuardMiddleware().aafter_model({"messages": [reply]}, None) is None
    with carry_run_context({"memories": [MEMORIES[0]]}):
        assert await LabelGuardMiddleware().aafter_model({"messages": [reply]}, None) is None
    assert audits == []


class ToolRequest:
    def __init__(self, name, args):
        self.tool_call = {"name": name, "args": args, "id": "call-9"}
        self.state = {}


async def test_label_guard_blocks_an_off_label_draft_before_it_runs(audits):
    ran = []

    async def handler(request):
        ran.append(request)
        return ToolMessage("saved", tool_call_id="call-9")

    bad = ToolRequest("draft_outreach_material", {"material": {"headline": "Weekly dosing for teens", "body": "…"}})
    with carry_run_context({"memories": MEMORIES}):
        blocked = await LabelGuardMiddleware().awrap_tool_call(bad, handler)
        good = ToolRequest("draft_outreach_material", {"material": {"headline": "Weekly dosing for adults"}})
        passed = await LabelGuardMiddleware().awrap_tool_call(good, handler)
        other = await LabelGuardMiddleware().awrap_tool_call(ToolRequest("render_chart", {"x": "teens"}), handler)
    body = json.loads(blocked.content)
    assert blocked.status == "error" and body["findings"][0] == {
        "field": "headline",
        "term": "teens",
        "reason": "“teens” are under the label's 18+",
        "excerpt": "Weekly dosing for teens",
    }
    assert passed.content == "saved" and other.content == "saved" and len(ran) == 2
    assert audits == [("compliance.block", None, {"tool": "draft_outreach_material", "terms": ["teens"]})]


# ---------------------------------------------------------------- the MLR gate


async def test_draft_outreach_material_saves_a_watermarked_draft(published, audits):  # noqa: F811
    material = materials.OutreachMaterial(
        title="Hidalgo endo leave-behind",
        channel="leave_behind",
        audience="hcp",
        language="en+es",
        areas=["78501"],
        headline="Once-weekly support for adults with type 2 diabetes",
        body="The best weekly option for your adult patients.",
        fair_balance="Velarin is indicated for adults with type 2 diabetes.",
    )
    with carry_run_context({"memories": MEMORIES}):
        result = json.loads(await materials.draft_outreach_material.coroutine(material=material, runtime=runtime()))
    art = published[0]
    assert art["kind"] == "material" and art["thread"] == "t-1"
    assert art["meta"]["watermark"] == materials.WATERMARK and art["meta"]["status"] == "draft"
    assert art["data"]["columns"] == ["field", "text"]
    assert [row[0] for row in art["data"]["data"]] == ["headline", "body", "fair_balance"]
    assert [c["term"] for c in art["meta"]["claims"]] == ["best"]
    assert result["material"] == "art-1" and "not approved for use" in result["status"]
    assert audits[0][0] == "material.draft"


def test_the_mlr_gate_pauses_the_draft():
    assert materials.MATERIAL_INTERRUPTS["draft_outreach_material"]["allowed_decisions"] == [
        "approve",
        "edit",
        "reject",
    ]


# ---------------------------------------------------------------- small cells on every path


@pytest.mark.parametrize(
    ("stat", "value", "sparkline", "hid"),
    [
        ({"value": 7, "label": "NBRx"}, "<11", None, True),
        ({"value": 240, "sparkline": [30, 9, 41]}, 240, None, True),
        ({"value": 240, "sparkline": [30, 0, 41]}, 240, [30, 0, 41], False),
        ({"value": 7, "unit": "%"}, 7, None, False),
        ({"value": 0}, 0, None, False),
    ],
)
def test_count_stats_hide_small_values(stat, value, sparkline, hid):
    out, hidden = suppress_stat({**stat, "delta": 2})
    assert out["value"] == value and out.get("sparkline") == sparkline and hidden is hid
    assert ("delta" in out) is not (value == "<11")


async def test_a_dashboard_stat_tile_never_shows_a_small_count():
    spec = dash.TileIn(kind="stat", title="NBRx in 78501", stat=dash.StatIn(value=6, label="New prescriptions"))
    tile = await dash.build_tile(runtime(FakeBackend()), spec, None, {})
    assert tile["stat"]["value"] == "<11" and tile["stat"]["suppressed"] is True


if __name__ == "__main__":
    inputs = parity_inputs()
    FIXTURE.write_text(
        json.dumps(
            {"rows": inputs["rows"], "cases": parity_cases(), "prompt": prompt_case()}, indent=1, ensure_ascii=False
        )
        + "\n"
    )
    print(f"wrote {FIXTURE}")
