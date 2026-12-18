"""Regresion: OpenAI rechaza con 400 el modo estricto de salida estructurada para `ClassificationResult`
(campo libre `fields: dict[str, Any]`), asi que con ChatOpenAI hay que usar `function_calling`."""

from typing import Any

from agent_core.documents.classifier import _structured_runnable


class _Runnable:
    def with_config(self, _config: dict[str, Any]) -> "_Runnable":
        return self


def _fake_llm(name: str) -> Any:
    calls: list[dict[str, Any]] = []

    def with_structured_output(self: Any, schema: Any, **kwargs: Any) -> _Runnable:
        calls.append(kwargs)
        return _Runnable()

    cls = type(name, (), {"with_structured_output": with_structured_output, "calls": calls})
    return cls()


def test_openai_uses_function_calling_not_strict_json_schema() -> None:
    llm = _fake_llm("ChatOpenAI")
    _structured_runnable(llm)
    assert llm.calls == [{"method": "function_calling"}]


def test_other_providers_keep_the_default_method() -> None:
    llm = _fake_llm("ChatAnthropic")
    _structured_runnable(llm)
    assert llm.calls == [{}]
