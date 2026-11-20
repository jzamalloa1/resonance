"""The graph compiled through MDA's own path, as `GET /assistants/{id}/graph` does.

test_factory.py checks our definition; this checks what MDA builds from it. MDA
adds middleware of its own (0.10.5: langchain's ToolErrorMiddleware, on the lead
and every subagent), and LangChain refuses two middleware with one name: the
server then answers every run with a 500. No model calls, no sandbox.
"""

import collections

import pytest
from managed_deepagents.runtime import compile_managed_agent_async

import agent as entry

GRAPHS = (None, "region-scanner")
# What `mda dev` generates for the lead: the graph each async subagent runs as.
ASYNC_GRAPHS = {"region-scanner": "resonance--region-scanner", "general-purpose": "resonance--general-purpose"}


async def compile_graph(async_subagent=None):
    await compile_managed_agent_async(
        entry.agent,
        {"configurable": {}},
        has_skills=True,
        is_run=False,
        report_telemetry=False,
        async_subagent_graphs=None if async_subagent else ASYNC_GRAPHS,
        async_subagent=async_subagent,
    )


@pytest.fixture
def built(monkeypatch):
    """Middleware names of every agent `create_agent` builds, by agent name."""
    import deepagents.graph as graph
    import deepagents.middleware.subagents as subagents

    seen: dict[str, list[str]] = {}

    def recorder(original):
        def create_agent(*args, **kwargs):
            seen[str(kwargs.get("name"))] = [m.name for m in kwargs.get("middleware") or ()]
            return original(*args, **kwargs)

        return create_agent

    monkeypatch.setattr(subagents, "create_agent", recorder(subagents.create_agent))
    monkeypatch.setattr(graph, "create_agent", recorder(graph.create_agent))
    return seen


@pytest.mark.parametrize("async_subagent", GRAPHS)
async def test_mda_compiles_every_graph(built, async_subagent):
    await compile_graph(async_subagent)
    assert built, "nothing was compiled"
    for name, middleware in built.items():
        twice = [n for n, count in collections.Counter(middleware).items() if count > 1]
        assert not twice, f"{name}: {twice} twice"


async def test_tool_errors_come_from_mda(built):
    await compile_graph()
    # deepagents builds its general-purpose subagent itself; MDA adds the
    # middleware there only when it gates MCP credentials (we have none).
    ours = {name: middleware for name, middleware in built.items() if name != "general-purpose"}
    assert "resonance" in ours and "epidemiologist" in ours
    for name, middleware in ours.items():
        assert "ToolErrorMiddleware" in middleware, f"{name} has no tool error middleware"


async def test_a_failing_tool_becomes_its_result():
    from types import SimpleNamespace

    from langgraph.errors import GraphInterrupt
    from managed_deepagents._tool_errors import create_tool_error_middleware

    middleware = create_tool_error_middleware()
    request = SimpleNamespace(tool=None, tool_call={"name": "list_datasets", "id": "t1"})

    async def boom(_request):
        raise RuntimeError("data room unreachable")

    message = await middleware.awrap_tool_call(request, boom)
    assert message.status == "error" and "data room unreachable" in message.content

    async def approval(_request):
        raise GraphInterrupt(())

    with pytest.raises(GraphInterrupt):
        await middleware.awrap_tool_call(request, approval)
