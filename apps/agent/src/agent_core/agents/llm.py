from langchain_core.language_models import BaseChatModel

from agent_core.core.config import get_settings


def get_llm() -> BaseChatModel:
    s = get_settings()
    if s.llm_provider == "fake":  # determinista, solo e2e/CI
        from agent_core.agents.fake_llm import DeterministicChatModel

        return DeterministicChatModel()
    if s.llm_provider == "openai":
        from langchain_openai import ChatOpenAI

        return ChatOpenAI(model=s.llm_model, api_key=s.openai_api_key, max_tokens=s.turn_max_output_tokens)
    from langchain_anthropic import ChatAnthropic

    return ChatAnthropic(model=s.llm_model, api_key=s.anthropic_api_key, max_tokens=s.turn_max_output_tokens)
