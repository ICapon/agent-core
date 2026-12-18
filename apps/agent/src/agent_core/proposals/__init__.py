"""Framework de propuestas con aprobacion humana. Importar el paquete registra los handlers incluidos (meta)."""

from agent_core.proposals.registry import (
    ApplyResult,
    ProposalHandler,
    ProposalInputError,
    ProposalToolkit,
    applicable_kinds,
    get_handler,
    handlers,
    kinds,
    register_handler,
    unregister_handler,
)

__all__ = [
    "ApplyResult",
    "ProposalHandler",
    "ProposalInputError",
    "ProposalToolkit",
    "applicable_kinds",
    "get_handler",
    "handlers",
    "kinds",
    "register_handler",
    "unregister_handler",
]

from agent_core.proposals import meta as _meta  # noqa: F401  (registra meta_post y meta_comment_reply)
