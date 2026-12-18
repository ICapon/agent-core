"""LLM falso: cero llamadas reales. Emite `tokens` uno a uno por streaming."""

import asyncio
from collections.abc import AsyncIterator
from typing import Any

from langchain_core.callbacks import AsyncCallbackManagerForLLMRun
from langchain_core.language_models import BaseChatModel
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage
from langchain_core.outputs import ChatGeneration, ChatGenerationChunk, ChatResult
from pydantic import ConfigDict, Field


class FakeChatModel(BaseChatModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    tokens: list[str] = Field(default_factory=lambda: ["Hola, ", "soy el ", "agente."])
    # Si se fija, el stream se bloquea tras el primer token hasta que se libere (simula un turno largo).
    gate: Any = None
    started: Any = None  # asyncio.Event que se activa tras emitir el primer token
    fail_after: int | None = None  # lanza RuntimeError tras N tokens
    calls: list[list[BaseMessage]] = Field(default_factory=list)

    @property
    def _llm_type(self) -> str:
        return "fake"

    def bind_tools(self, tools: Any, **kwargs: Any) -> "FakeChatModel":
        return self

    def reset(self) -> None:
        self.tokens = ["Hola, ", "soy el ", "agente."]
        self.gate = None
        self.started = None
        self.fail_after = None
        self.calls = []

    def _generate(self, messages: list[BaseMessage], stop=None, run_manager=None, **kwargs: Any) -> ChatResult:
        self.calls.append(list(messages))
        return ChatResult(generations=[ChatGeneration(message=AIMessage(content="".join(self.tokens)))])

    async def _astream(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> AsyncIterator[ChatGenerationChunk]:
        self.calls.append(list(messages))
        for i, tok in enumerate(self.tokens):
            if self.fail_after is not None and i >= self.fail_after:
                raise RuntimeError("fallo simulado del LLM")
            yield ChatGenerationChunk(message=AIMessageChunk(content=tok))
            if i == 0:
                if self.started is not None:
                    self.started.set()
                if self.gate is not None:
                    await self.gate.wait()
            await asyncio.sleep(0)
