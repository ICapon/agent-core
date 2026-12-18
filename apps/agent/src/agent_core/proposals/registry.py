"""Registro de handlers de propuestas con aprobacion humana (framework generico).

Una propuesta (`agent.change_proposals`) tiene un `kind` (texto libre, p. ej. `meta_post`). Cada `kind` se registra UNA vez
con un `ProposalHandler` que aporta lo especifico del tipo; el resto (crear la fila `pending`, pausar el grafo con
`interrupt()`, aprobar/rechazar con roles, expirar, reanudar) es comun y vive en `agents/tools/proposals.py` y
`services/proposals.py`.

Como sumar un tipo de propuesta (aditivo; no se edita el nucleo):

1. Escribe un modulo en `agent_core/proposals/` con un `ProposalHandler(kind=..., apply=..., outcome=..., validate=..., tools=...)`.
2. Llama `register_handler(handler)` al importarse y suma el import en `agent_core/proposals/__init__.py`.

Contrato de cada campo:

- `validate(before, after)`: validacion por codigo ANTES de insertar; lanza `ProposalInputError` (el mensaje se le muestra
  al modelo para que corrija). Lo aprobado es siempre `after`, nunca texto libre del modelo.
- `apply(row, client)`: se ejecuta SOLO tras aprobar (y al reintentar un `error`). Devuelve `ApplyResult`. Sin `apply`
  el tipo queda `approved` (solo registro de la decision).
- `outcome(row)`: mensaje que ve el modelo al reanudar para ese tipo; devuelve None para usar el generico.
- `tools(toolkit)`: tools `propose_*` (y auxiliares de lectura) que el grupo `proposals` expone al agente; reciben un
  `ProposalToolkit` con el cliente de negocio y la funcion `propose`.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

from langchain_core.runnables import RunnableConfig
from langchain_core.tools import BaseTool

if TYPE_CHECKING:
    from agent_core.db.models_proposals import ChangeProposal
    from agent_core.services.business_client import BusinessClient


class ProposalInputError(ValueError):
    """Argumentos de la propuesta invalidos; el mensaje se le muestra al modelo para que corrija."""


@dataclass(frozen=True)
class ApplyResult:
    """Resultado de aplicar una propuesta aprobada. `results` es una lista de dicts con `status` y `detail`."""

    applied: bool
    results: list[dict[str, Any]] = field(default_factory=list)
    unsupported: bool = False  # no se pudo publicar por falta de conexion/permiso: queda `approved` sin reintento


# (before, after) o awaitable de (summary, before, after) construidos por el handler/tool.
BuiltProposal = tuple[str, dict[str, Any], dict[str, Any]]
ProposeFn = Callable[[str, RunnableConfig, str, Callable[[Any], Any]], Awaitable[dict[str, Any]]]
ApplyFn = Callable[["ChangeProposal", "BusinessClient"], Awaitable[ApplyResult]]
OutcomeFn = Callable[["ChangeProposal"], dict[str, Any] | None]
ValidateFn = Callable[[dict[str, Any], dict[str, Any]], None]


@dataclass(frozen=True)
class ProposalToolkit:
    """Lo que recibe `ProposalHandler.tools` para armar sus tools."""

    client: "BusinessClient"
    propose: ProposeFn


ToolsFactory = Callable[[ProposalToolkit], list[BaseTool]]


@dataclass(frozen=True)
class ProposalHandler:
    kind: str
    apply: ApplyFn | None = None
    outcome: OutcomeFn | None = None
    validate: ValidateFn | None = None
    tools: ToolsFactory | None = None


_HANDLERS: dict[str, ProposalHandler] = {}


def register_handler(handler: ProposalHandler) -> ProposalHandler:
    if handler.kind in _HANDLERS:
        raise ValueError(f"Ya hay un handler registrado para la propuesta {handler.kind!r}")
    _HANDLERS[handler.kind] = handler
    return handler


def unregister_handler(kind: str) -> None:
    """Para tests."""
    _HANDLERS.pop(kind, None)


def get_handler(kind: str) -> ProposalHandler | None:
    return _HANDLERS.get(kind)


def handlers() -> list[ProposalHandler]:
    return list(_HANDLERS.values())


def kinds() -> tuple[str, ...]:
    return tuple(_HANDLERS)


def applicable_kinds() -> frozenset[str]:
    """Tipos cuya aprobacion dispara `apply` contra la App API."""
    return frozenset(k for k, h in _HANDLERS.items() if h.apply is not None)
