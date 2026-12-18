import pytest
from langchain_core.messages import HumanMessage

from agent_core.agents.fake_llm import DeterministicChatModel
from agent_core.agents.llm import get_llm
from agent_core.core.config import get_settings


async def test_streams_deterministic_reply_echoing_user():
    llm = DeterministicChatModel()
    chunks = [c.content async for c in llm.astream([HumanMessage(content="hola mundo")])]
    assert len(chunks) > 1
    assert "".join(chunks) == "Hola, soy el agente e2e. Dijiste: hola mundo"


def test_invoke_matches_stream():
    out = DeterministicChatModel().invoke([HumanMessage(content="x")])
    assert out.content == "Hola, soy el agente e2e. Dijiste: x"


def test_get_llm_fake_provider(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("AGENT_CORE_LLM_PROVIDER", "fake")
    get_settings.cache_clear()
    try:
        assert isinstance(get_llm(), DeterministicChatModel)
    finally:
        monkeypatch.delenv("AGENT_CORE_LLM_PROVIDER")
        get_settings.cache_clear()
