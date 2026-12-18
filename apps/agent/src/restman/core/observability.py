"""Observabilidad minima del agente (KAN-101): contexto de log por turno, redaccion de PII y contadores.

- Contexto: `turn_context(tenant_id=..., conversation_id=..., message_id=...)` liga esos ids a TODOS los logs del
  turno (structlog contextvars). Solo ids; nunca contenido de mensajes.
- PII: `scrub_pii` es un procesador de structlog que redacta claves de contenido (mensajes, args de tools, emails,
  telefonos) salvo `AGENT_CORE_LOG_PII=true` (depuracion local).
- Metricas: contadores en memoria (`metrics.inc`) sin dependencias; exportarlos a Prometheus/OTel es opcional y queda
  detras de `AGENT_CORE_TRACING_ENABLED` (LangSmith/OTel se activan con sus propias variables de entorno; no se añaden
  dependencias aqui).

Cableado (orquestador): llamar `configure_logging()` al arrancar (`main.py`) y envolver el turno en
`turn_context(...)` y `turn_trace_config(...)` (`services/chat.py`).
"""

import contextlib
import logging
import os
import re
import threading
from collections import defaultdict
from collections.abc import Iterator, MutableMapping
from functools import lru_cache
from typing import Any

import structlog
from structlog.contextvars import bound_contextvars, get_contextvars

from agent_core.core.config import get_settings

# Claves cuyo valor puede contener texto del usuario o datos personales.
PII_KEYS = frozenset(
    {"message", "messages", "content", "text", "query", "prompt", "args", "arguments", "result", "email", "phone"}
)
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_PHONE = re.compile(r"(?<!\w)\+?\d[\d\s().-]{8,}\d(?!\w)")
REDACTED = "[redacted]"


def _scrub_text(value: str) -> str:
    return _PHONE.sub("[phone]", _EMAIL.sub("[email]", value))


def scrub_pii(_logger: Any, _method: str, event_dict: MutableMapping[str, Any]) -> MutableMapping[str, Any]:
    """Procesador de structlog: sin PII por defecto."""
    if get_settings().log_pii:
        return event_dict
    for key, value in list(event_dict.items()):
        if key in PII_KEYS:
            event_dict[key] = REDACTED
        elif isinstance(value, str) and key != "event":
            event_dict[key] = _scrub_text(value)
    return event_dict


def configure_logging(level: int = logging.INFO) -> None:
    """Logging estructurado JSON con contexto del turno y sin PII."""
    structlog.configure(
        processors=[
            structlog.contextvars.merge_contextvars,
            structlog.processors.add_log_level,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            structlog.processors.format_exc_info,  # sin esto `exc_info=True` no imprime el traceback
            scrub_pii,
            structlog.processors.JSONRenderer(),
        ],
        wrapper_class=structlog.make_filtering_bound_logger(level),
        cache_logger_on_first_use=True,
    )


@contextlib.contextmanager
def turn_context(
    *, tenant_id: object, conversation_id: object, message_id: object | None = None, user_id: object | None = None
) -> Iterator[None]:
    ctx = {"tenant_id": str(tenant_id), "conversation_id": str(conversation_id)}
    if user_id is not None:
        ctx["user_id"] = str(user_id)
    if message_id is not None:
        ctx["message_id"] = str(message_id)
    with bound_contextvars(**ctx):
        yield


def turn_trace_config(*, tenant_id: object, conversation_id: object, prompt_version: str) -> dict[str, Any]:
    """tags/metadata (solo ids) para el `config` del grafo; los usan LangSmith/OTel si el entorno los activa."""
    return {
        "tags": ["agent-core-agent"],
        "metadata": {
            "tenant_id": str(tenant_id),
            "conversation_id": str(conversation_id),
            "prompt_version": prompt_version,
            "tracing_enabled": get_settings().tracing_enabled,
        },
    }


class Metrics:
    """Contadores en memoria, seguros entre hilos. Etiquetas de baja cardinalidad (nunca ids de usuario)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._counts: defaultdict[tuple[str, tuple[tuple[str, str], ...]], float] = defaultdict(float)

    def inc(self, name: str, **labels: str) -> None:
        self.add(name, 1, **labels)

    def add(self, name: str, amount: float, **labels: str) -> None:
        """Suma `amount` (tokens, segundos, USD...) al contador."""
        key = (name, tuple(sorted((k, str(v)) for k, v in labels.items())))
        with self._lock:
            self._counts[key] += amount

    def observe(self, name: str, seconds: float, **labels: str) -> None:
        """Duracion como `<name>_seconds_sum` + `<name>_seconds_count` (promedio = sum/count); sin histogramas."""
        self.add(f"{name}_seconds_sum", seconds, **labels)
        self.add(f"{name}_seconds_count", 1, **labels)

    def get(self, name: str, **labels: str) -> float:
        key = (name, tuple(sorted((k, str(v)) for k, v in labels.items())))
        with self._lock:
            return self._counts[key]

    def snapshot(self) -> dict[str, float]:
        with self._lock:
            return {
                name + ("{" + ",".join(f"{k}={v}" for k, v in labels) + "}" if labels else ""): n
                for (name, labels), n in self._counts.items()
            }

    def reset(self) -> None:
        with self._lock:
            self._counts.clear()


metrics = Metrics()


# --- Langfuse (Cloud) -------------------------------------------------------------------------------------------
# El `CallbackHandler` de LangChain traza grafo, nodos, LLM (tokens/costo/latencia) y tools sin instrumentar cada uno.
# El SDK exporta en segundo plano (no suma latencia al SSE); `flush_langfuse()` se llama al apagar el servicio.
# Contenido: el handler envia mensajes y args de tools, asi que `mask` redacta emails/telefonos y las claves de PII
# antes de exportar (salvo `AGENT_CORE_LOG_PII=true`, solo depuracion local).


# El SDK de `anthropic` >=2 emite sus propios spans OTel (`anthropic.messages.create`) que Langfuse exporta sin input/output
# y duplican la generacion que ya traza el CallbackHandler de LangChain. Se apaga antes de crear cualquier cliente.
os.environ.setdefault("ANTHROPIC_OPEN_TELEMETRY", "false")


def langfuse_active() -> bool:
    s = get_settings()
    return bool(s.langfuse_enabled and s.langfuse_public_key and s.langfuse_secret_key and s.llm_provider != "fake")


def mask_for_langfuse(*, data: Any, **_: Any) -> Any:
    """`mask` de Langfuse: redacta PII de forma recursiva en input/output/metadata de cada span."""
    if get_settings().log_pii:
        return data
    if isinstance(data, str):
        return _scrub_text(data)
    if isinstance(data, dict):
        return {k: REDACTED if k in PII_KEYS and k != "content" else mask_for_langfuse(data=v) for k, v in data.items()}
    if isinstance(data, list | tuple):
        return [mask_for_langfuse(data=v) for v in data]
    return data


@lru_cache
def _langfuse_client() -> Any:
    from langfuse import Langfuse

    s = get_settings()
    return Langfuse(
        public_key=s.langfuse_public_key,
        secret_key=s.langfuse_secret_key,
        host=s.langfuse_host,
        sample_rate=s.langfuse_sample_rate,
        mask=mask_for_langfuse,
        environment=s.env,
    )


def langfuse_config(*, name: str | None = None, extra_tags: list[str] | None = None) -> dict[str, Any]:
    """Fragmento de `config` (callbacks + metadata) para invocar el grafo o un LLM suelto. `{}` si esta apagado.

    user/session/tenant salen del contexto del turno (`turn_context`); nunca se envia contenido como metadata.
    """
    if not langfuse_active():
        return {}
    try:
        from langfuse.langchain import CallbackHandler

        _langfuse_client()
        handler = CallbackHandler()
    except Exception:
        logging.getLogger(__name__).warning("langfuse_init_failed", exc_info=True)
        return {}
    ctx = get_contextvars()
    metadata: dict[str, Any] = {"langfuse_tags": ["agent-core-agent", *(extra_tags or [])]}
    if ctx.get("conversation_id"):
        metadata["langfuse_session_id"] = ctx["conversation_id"]
    if ctx.get("tenant_id"):
        metadata["tenant_id"] = ctx["tenant_id"]
    if ctx.get("user_id"):
        metadata["langfuse_user_id"] = ctx["user_id"]
    config: dict[str, Any] = {"callbacks": [handler], "metadata": metadata}
    if name:
        config["run_name"] = name
    return config


def flush_langfuse() -> None:
    """Envia lo pendiente al apagar; no hace nada si Langfuse no se uso."""
    if _langfuse_client.cache_info().currsize:
        with contextlib.suppress(Exception):
            _langfuse_client().shutdown()
