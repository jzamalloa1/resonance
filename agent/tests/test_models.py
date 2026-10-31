"""Provider selection: a disabled provider is never used, whatever a run asks for."""

import pytest

from agent_core import models


@pytest.fixture
def run(monkeypatch):
    def _run(provider, *, enabled=None, default=None):
        for key, value in (("ENABLED_PROVIDERS", enabled), ("LLM_PROVIDER", default)):
            if value is None:
                monkeypatch.delenv(key, raising=False)
            else:
                monkeypatch.setenv(key, value)
        block = {"provider": provider} if provider else {}
        monkeypatch.setattr("agent_core.context.run_context", lambda: block)
        return models.run_provider()

    return _run


def test_only_anthropic_is_enabled_by_default(run):
    assert run("openai") == "anthropic"


def test_a_disabled_default_falls_back_to_an_enabled_provider(run):
    assert run(None, enabled="anthropic", default="openai") == "anthropic"


def test_openai_when_enabled(run):
    assert run("openai", enabled="anthropic,openai") == "openai"


def test_unknown_values_are_ignored(run):
    assert run("gemini", enabled="anthropic,openai") == "anthropic"
