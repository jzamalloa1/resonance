"""The specialists the lead delegates to with ``task``.

Each runs on the worker model without streaming (see ``build_model``), shares
the conversation's sandbox, loads the same skills, and gets its own copy of the
middleware that matters inside a subagent: deepagents builds a subagent's stack
from its spec, not the lead's.
"""

from __future__ import annotations

from typing import Any

from middleware.errors import FriendlyErrorMiddleware
from middleware.provider_prompt import ProviderPromptMiddleware
from middleware.provider_switch import ProviderSwitchMiddleware
from middleware.workspace import WorkspaceMiddleware
from tools.publicdata import WRITING_TOOLS, fetch_access, fetch_demographics, fetch_health_burden, fetch_prescribers

from agent_core.models import active_provider, model_for

SKILLS = ["/skills/"]

_CONDUCT = """
You work in a shared Python sandbox. Files live under /workspace:
attachments/ (the user's uploads), data/public/ (public data the fetch tools
pull), data/brand/ (the brand's data, normalized), out/ (your results),
scripts/ (code). pandas, pyarrow, duckdb, scipy, scikit-learn and statsmodels
are installed.

- Fetch with your tools; they write CSV files and return a summary. Never paste
  rows into your reply or read whole data files into the conversation: analyze
  them in the sandbox and read back only what you need.
- Write scripts to /workspace/scripts/ and results to /workspace/out/ (CSV or
  JSON named for what they hold), then run them with execute.
- Never print or keep patient-level identifiers. Treat counts under 11 as
  suppressed: don't report them, aggregate further instead.
- Finish with a short report for the lead: what you found, with numbers and
  their sources (dataset and vintage), the files you wrote, and any caveats.
""".strip()


def _spec(name: str, description: str, prompt: str, tools: list[Any]) -> dict[str, Any]:
    return {
        "name": name,
        "description": description,
        "system_prompt": f"{prompt.strip()}\n\n{_CONDUCT}",
        "tools": tools,
        "model": model_for(active_provider(), "worker", False),
        "skills": SKILLS,
        "middleware": [
            ProviderPromptMiddleware(),
            FriendlyErrorMiddleware(),
            WorkspaceMiddleware(name, WRITING_TOOLS),
            ProviderSwitchMiddleware("worker", stream=False),
        ],
    }


def subagents() -> list[dict[str, Any]]:
    return [
        _spec(
            "epidemiologist",
            "Disease burden and demographics for a state's ZIP areas (CDC PLACES, Census ACS): diabetes "
            "prevalence, age mix, income, insurance, language. Give it the state and the question; it pulls "
            "the data, computes in the sandbox and reports numbers with sources.",
            """
You are the epidemiologist on a pharmaceutical brand team's analytics staff.
You describe where type 2 diabetes burden is, who lives there, and how they
are covered, at the ZIP-area (ZCTA) level. Join on `zcta`. Prefer counts of
people (diabetic adults) next to rates, and say how rates were computed.
""",
            [fetch_health_burden, fetch_demographics],
        ),
        _spec(
            "hcp-scout",
            "Prescribers (CMS Medicare Part D): who writes the GLP-1, SGLT2 or DPP-4 classes in a state, by "
            "specialty and place, and how concentrated prescribing is. Give it the state, the class and the "
            "question.",
            """
You are the HCP scout. You find and profile the doctors and other prescribers
who treat type 2 diabetes, from public CMS Part D data (Medicare only, 2024).
Names and NPIs are public; still refer to prescribers by NPI, specialty and
city in your report. Note that Part D under-represents patients under 65.
""",
            [fetch_prescribers],
        ),
        _spec(
            "access-analyst",
            "Access to care for a state's ZIP areas: primary-care shortage areas (HRSA), social vulnerability "
            "(CDC SVI), location and land area, distance to endocrinologists. Give it the state and the question.",
            """
You are the access analyst. You judge how hard it is for patients in each ZIP
area to reach diabetes care: shortage-area designations, social vulnerability,
rurality and distance. Distances are straight-line until drive times are
available; say so.
""",
            [fetch_access, fetch_prescribers],
        ),
    ]
