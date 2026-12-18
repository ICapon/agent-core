"""Langfuse (trazas): apagado por defecto, mask de PII y metadata de sesion/usuario/tenant sin contenido."""

import pytest

from agent_core.core import observability as obs
from agent_core.core.config import Settings, get_settings
from agent_core.core.observability import langfuse_active, langfuse_config, mask_for_langfuse, turn_context


def _enable(monkeypatch: pytest.MonkeyPatch, **extra: str) -> None:
    for k, v in {
        "AGENT_CORE_LANGFUSE_ENABLED": "true",
        "AGENT_CORE_LANGFUSE_PUBLIC_KEY": "pk-lf-test",
        "AGENT_CORE_LANGFUSE_SECRET_KEY": "sk-lf-test",
        "AGENT_CORE_LLM_PROVIDER": "anthropic",
        **extra,
    }.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def _reset(monkeypatch):
    # Hermetico: un .env local con Langfuse activo no debe afectar a los tests (el entorno gana al .env).
    monkeypatch.setenv("AGENT_CORE_LANGFUSE_ENABLED", "false")
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_off_by_default():
    assert Settings().langfuse_enabled is False
    assert langfuse_active() is False
    assert langfuse_config(name="x") == {}


def test_needs_both_keys_and_never_with_fake_llm(monkeypatch):
    _enable(monkeypatch, AGENT_CORE_LANGFUSE_SECRET_KEY="")
    assert langfuse_active() is False
    _enable(monkeypatch, AGENT_CORE_LANGFUSE_SECRET_KEY="sk-lf-test", AGENT_CORE_LLM_PROVIDER="fake")
    assert langfuse_active() is False


def test_mask_redacts_pii_recursively():
    out = mask_for_langfuse(
        data={
            "messages": ["secret"],
            "query": "q",
            "note": "escribe a ana@example.com o al +52 55 1234 5678",
            "nested": [{"email": "a@b.co", "ok": 1}],
            "content": "mi correo es ana@example.com",
        }
    )
    assert out["messages"] == "[redacted]" and out["query"] == "[redacted]"
    assert "ana@example.com" not in out["note"] and "[email]" in out["note"] and "[phone]" in out["note"]
    assert out["nested"] == [{"email": "[redacted]", "ok": 1}]
    assert out["content"] == "mi correo es [email]"  # el contenido se conserva pero sin PII


def test_mask_passthrough_with_log_pii(monkeypatch):
    monkeypatch.setenv("AGENT_CORE_LOG_PII", "true")
    get_settings.cache_clear()
    assert mask_for_langfuse(data={"query": "q", "t": "a@b.co"}) == {"query": "q", "t": "a@b.co"}


def test_config_carries_session_user_tenant_without_content(monkeypatch):
    _enable(monkeypatch)
    monkeypatch.setattr(obs, "_langfuse_client", lambda: object())
    pytest.importorskip("langfuse")
    with turn_context(tenant_id="t1", conversation_id="c1", user_id="u1"):
        cfg = langfuse_config(name="chat_turn", extra_tags=["graph:1"])
    assert cfg["run_name"] == "chat_turn" and len(cfg["callbacks"]) == 1
    assert cfg["metadata"] == {
        "langfuse_tags": ["agent-core-agent", "graph:1"],
        "langfuse_session_id": "c1",
        "langfuse_user_id": "u1",
        "tenant_id": "t1",
    }


def test_init_failure_never_breaks_a_turn(monkeypatch):
    _enable(monkeypatch)

    def boom():
        raise RuntimeError("bad keys")

    monkeypatch.setattr(obs, "_langfuse_client", boom)
    assert langfuse_config(name="x") == {}


def test_reads_standard_langfuse_env_names(monkeypatch):
    for k in ("AGENT_CORE_LANGFUSE_PUBLIC_KEY", "AGENT_CORE_LANGFUSE_SECRET_KEY", "AGENT_CORE_LANGFUSE_HOST"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("LANGFUSE_PUBLIC_KEY", "pk-lf-a")
    monkeypatch.setenv("LANGFUSE_SECRET_KEY", "sk-lf-b")
    monkeypatch.setenv("LANGFUSE_BASE_URL", "https://us.cloud.langfuse.com")
    s = Settings()
    assert (s.langfuse_public_key, s.langfuse_secret_key) == ("pk-lf-a", "sk-lf-b")
    assert s.langfuse_host == "https://us.cloud.langfuse.com"
