"""Outreach materials, behind the MLR gate.

``draft_outreach_material`` writes copy for a channel and an audience (a
leave-behind for endocrinologists, a bilingual screening-event flyer). It pauses
for the user first (``interrupt_on``): the approval card shows the draft with
LabelGuard's findings, and the user approves, edits or rejects it. Approval
means "save this draft for MLR review", never "approved for use": the material
is stored with a DRAFT watermark and a pending-review status, and every view
of it carries both.

LabelGuard (middleware/label_guard.py) checks the text again before the tool
runs, so an off-label draft can't be saved even with approval. Claims MLR would
question are kept with the draft as warnings.
"""

from __future__ import annotations

import json
import time
from typing import Literal

from agent_core import app_api
from compliance.label import check_fields
from langchain_core.tools import tool
from managed_deepagents import ManagedToolRuntime
from middleware.label_guard import MATERIAL_FIELDS, run_labels
from pydantic import BaseModel, Field

WATERMARK = "DRAFT · For MLR review · Not for distribution"

Channel = Literal[
    "leave_behind", "email", "flyer", "event_invite", "social_post", "pharmacy_poster", "letter", "talking_points"
]


class OutreachMaterial(BaseModel):
    """One piece of outreach copy for MLR review."""

    title: str = Field(description="Internal name, e.g. 'Hidalgo endocrinologist leave-behind'", max_length=120)
    channel: Channel
    audience: Literal["hcp", "patient", "pharmacist", "community"]
    language: Literal["en", "es", "en+es"] = "en"
    areas: list[str] = Field(default_factory=list, description="ZIP areas or places it is for", max_length=50)
    headline: str = Field(max_length=200)
    body: str = Field(description="The copy, short markdown paragraphs or bullets", max_length=4000)
    call_to_action: str | None = Field(default=None, max_length=300)
    fair_balance: str | None = Field(
        default=None,
        description="Indication and important safety information as the label states them",
        max_length=2000,
    )
    audience_note: str | None = Field(default=None, description="Who receives it and how", max_length=300)
    references: list[str] = Field(default_factory=list, description="Sources for every claim", max_length=20)
    rationale: str | None = Field(
        default=None, description="Why this message for this audience and place (internal)", max_length=1000
    )


def _thread(runtime: ManagedToolRuntime) -> str | None:
    return getattr(getattr(runtime, "thread", None), "id", None)


@tool
async def draft_outreach_material(material: OutreachMaterial, runtime: ManagedToolRuntime) -> str:
    """Draft patient-, HCP- or community-facing outreach copy (a leave-behind, an
    email, a screening-event flyer, talking points). It goes through the MLR gate:
    the user reviews the draft first and may edit or reject it, and it is saved as
    a watermarked DRAFT for medical, legal and regulatory review, never as approved
    for use. Keep to the label: adults and the approved indication only, no claims
    the label doesn't support, fair balance included. In Spanish or bilingual when
    the audience calls for it. The chat shows the saved draft as a card: describe
    it, don't quote its id."""
    labels = run_labels()
    fields = material.model_dump()
    findings = check_fields({k: fields.get(k) for k in MATERIAL_FIELDS}, labels)
    claims = [f.as_dict() for f in findings if f.severity == "warn"]
    printed = ["headline", "body", "call_to_action", "fair_balance"]
    data = {
        "columns": ["field", "text"],
        "data": [[k, fields[k]] for k in printed if fields.get(k)],
    }
    meta = {
        "status": "draft",
        "watermark": WATERMARK,
        "channel": material.channel,
        "audience": material.audience,
        "language": material.language,
        "areas": material.areas,
        "audience_note": material.audience_note,
        "references": material.references,
        "rationale": material.rationale,
        "claims": claims,
        "label": "; ".join(label.summary() for label in labels) or None,
        "gate": {"decision": "approved for MLR review", "at": int(time.time() * 1000)},
    }
    thread = _thread(runtime)
    artifact = await app_api.publish_artifact("material", material.title, meta, data, thread)
    await app_api.audit(
        "material.draft",
        artifact["id"],
        {"title": material.title, "channel": material.channel, "audience": material.audience, "threadId": thread},
    )
    return json.dumps(
        {
            "material": artifact["id"],
            "title": material.title,
            "status": "Saved as a DRAFT for MLR review; not approved for use.",
            "claims_to_substantiate": [{"term": c["term"], "reason": c["reason"]} for c in claims],
            "label": meta["label"] or "No label saved: LabelGuard had nothing to check against.",
        }
    )


MATERIAL_TOOLS = [draft_outreach_material]

#: The MLR gate: the user sees the draft (and LabelGuard's findings) before it is saved.
MATERIAL_INTERRUPTS = {
    "draft_outreach_material": {
        "allowed_decisions": ["approve", "edit", "reject"],
        "description": "MLR gate: review this draft. Approving saves it as a watermarked DRAFT for MLR review,"
        " not as approved for use.",
    }
}
