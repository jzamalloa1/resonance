"""Resonance — Managed Deep Agent entry point (a factory).

``agent`` is a function MDA calls on every invocation with the server runtime.
It varies what may vary per run — the lead's model (Quick/Deep), the prompt
(the user's memories and constraints) and which tools are visible — and nothing
else: MDA also calls it for schema lookups and state reads, with no context,
and every call must return the same graph shape (same nodes, same subagents).

Fields the managed runtime owns and that must NOT be set here:
    backend, store, checkpointer, memory, skills, system_prompt
The system prompt is instructions.md, the sandbox is sandbox/.
"""

from __future__ import annotations

from agent_core.context import depth_of, factory_context
from agent_core.models import active_provider, describe, model_for
from agent_core.subagents import region_scanner, subagents
from copilotkit import CopilotKitMiddleware
from deepagents import SubAgent
from langchain.agents.middleware import TodoListMiddleware
from langgraph_sdk.runtime import ServerRuntime
from managed_deepagents import DeepAgentDefinition, define_deep_agent
from middleware.app_context import AppContextMiddleware
from middleware.canvas import CanvasStateMiddleware
from middleware.errors import FriendlyErrorMiddleware
from middleware.genui import GenerativeUIPromptMiddleware
from middleware.guards import call_limit
from middleware.label_guard import LabelGuardMiddleware
from middleware.memories import MemoryPromptMiddleware
from middleware.provider_prompt import ProviderPromptMiddleware
from middleware.provider_switch import ProviderSwitchMiddleware
from middleware.run_context import RunContextMiddleware
from middleware.tool_errors import ToolErrorMiddleware
from middleware.workspace import WorkspaceMiddleware
from tools.charts import CHART_TOOLS
from tools.dashboard import DASHBOARD_TOOLS
from tools.datasets import DATA_ROOM_TOOLS, DATASET_WRITING_TOOLS, INTERRUPT_ON, record_themes
from tools.map import MAP_TOOLS, MAP_WRITING_TOOLS
from tools.materials import MATERIAL_INTERRUPTS, MATERIAL_TOOLS
from tools.modeling import MODEL_INTERRUPTS, MODEL_TOOLS, MODEL_WRITING_TOOLS
from tools.publicdata import PUBLIC_DATA_TOOLS, WRITING_TOOLS
from tools.regions import REGION_TOOLS
from tools.report import REPORT_TOOLS

#: LangGraph assistant id == CopilotKit agentId. The `name=` below must repeat it
#: as a literal: `mda build` rejects anything but a static string there.
GRAPH_ID = "resonance"

print(f"[resonance] {describe()}")


def agent(runtime: ServerRuntime) -> DeepAgentDefinition:
    context = factory_context(runtime)
    role = "quick" if depth_of(context) == "quick" else "lead"
    # A name annotated as sync subagents: `mda build` reads `subagents=[...]`
    # without running it, to find async ones.
    specialists: list[SubAgent] = subagents()
    return define_deep_agent(
        name="resonance",
        # The default provider's model; ProviderSwitchMiddleware swaps in the
        # conversation's provider per call.
        model=model_for(active_provider(), role, True),
        # The lead can fetch on its own (Quick mode rarely delegates); in Deep
        # mode it hands pulls to the specialists, in parallel. It owns the map,
        # the charts in the chat, the dashboard, the focus plan, outreach
        # drafts and the report (it writes the report itself, so the preview
        # streams: subagents don't stream); it can fit the driver model itself
        # or hand modeling to the outcomes analyst, and review to the writer.
        tools=[
            *PUBLIC_DATA_TOOLS,
            *DATA_ROOM_TOOLS,
            record_themes,
            *MAP_TOOLS,
            *CHART_TOOLS,
            *DASHBOARD_TOOLS,
            *MATERIAL_TOOLS,
            *MODEL_TOOLS,
            *REPORT_TOOLS,
            *REGION_TOOLS,
        ],
        # The region scanner runs in the background (its own graph and thread,
        # the same sandbox): the lead starts one per state with
        # start_async_task and is woken when each is done.
        subagents=[*specialists, {**region_scanner(), "name": "region-scanner", "async": True}],
        # Approvals are per tool call: the schema mapper, the Focus board and
        # the MLR gate wait for the user.
        interrupt_on={**INTERRUPT_ON, **MODEL_INTERRUPTS, **MATERIAL_INTERRUPTS},
        # Order is explicit, outermost first:
        #   0. Run context     — carries the run's context into subagents.
        #   1. CopilotKit      — shared state and frontend tools before anything
        #                        else inspects the request.
        #   2. Todo list       — `write_todos` + `todos` state (the Plan board).
        #                        Neither MDA nor deepagents' default adds it.
        #   3. Canvas state    — declares what agents publish for the UI (themes,
        #                        map, weights, dashboard, drivers, focus, report).
        #      App context     — what the user sees on the map and dashboard, on
        #                        the latest user message (not the system prompt:
        #                        caching).
        #      LabelGuard      — checks outreach drafts and reports against the
        #                        user's label before they run, and flags
        #                        off-label replies.
        #      Tool errors     — a failing tool becomes its result, not a dead run.
        #   4. Workspace       — the sandbox file index and Console events, around
        #                        every tool call that can touch files.
        #   5. Generative UI   — appends the a2ui catalog (static: cached).
        #      Provider prompt — appends the provider's steering block.
        #      Memories        — appends the user's saved facts and constraints
        #                        (per user, so after the static blocks).
        #   6. Friendly errors — outside the model call it protects, so provider
        #                        failures become a readable message.
        #   7. Call limit      — the ceiling on a run (MDA removed its own).
        #   8. Provider switch — innermost of ours: the conversation's provider,
        #                        per call, still inside Friendly errors.
        # deepagents appends its own tail (skills, caching, memory, approvals).
        middleware=[
            RunContextMiddleware(),
            CopilotKitMiddleware(),
            TodoListMiddleware(),
            CanvasStateMiddleware(),
            AppContextMiddleware(),
            LabelGuardMiddleware(),
            ToolErrorMiddleware(),
            WorkspaceMiddleware(
                "resonance", WRITING_TOOLS | DATASET_WRITING_TOOLS | MAP_WRITING_TOOLS | MODEL_WRITING_TOOLS
            ),
            GenerativeUIPromptMiddleware(),
            ProviderPromptMiddleware(),
            MemoryPromptMiddleware(),
            FriendlyErrorMiddleware(),
            call_limit(),
            ProviderSwitchMiddleware(role),
        ],
    )
