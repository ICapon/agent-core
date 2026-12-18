"""LLM determinista para e2e/CI (AGENT_CORE_LLM_PROVIDER=fake): sin red ni API key, responde por streaming."""

from collections.abc import AsyncIterator
from typing import Any

from langchain_core.callbacks import AsyncCallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, HumanMessage
from langchain_core.outputs import ChatGeneration, ChatGenerationChunk, ChatResult


def _last_user_text(messages: list[BaseMessage]) -> str:
    for m in reversed(messages):
        if isinstance(m, HumanMessage):
            c = m.content
            if isinstance(c, str):
                return c
            return "".join(p.get("text", "") for p in c if isinstance(p, dict))
    return ""


def _tokens(messages: list[BaseMessage]) -> list[str]:
    return ["Hola, ", "soy el ", "agente e2e. ", "Dijiste: ", _last_user_text(messages)]


class DeterministicChatModel(BaseChatModel):
    @property
    def _llm_type(self) -> str:
        return "fake-deterministic"

    def bind_tools(self, tools: Any, **kwargs: Any) -> "DeterministicChatModel":
        return self

    def _generate(self, messages: list[BaseMessage], stop=None, run_manager=None, **kwargs: Any) -> ChatResult:
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content="".join(_tokens(messages))))])

    async def _astream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> AsyncIterator[ChatGenerationChunk]:
        for tok in _tokens(messages):
            yield ChatGenerationChunk(message=AIMessageChunk(content=tok))
