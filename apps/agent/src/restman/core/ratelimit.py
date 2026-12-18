"""Rate limit del chat (KAN-100, A6): ventana deslizante de 60 s por usuario y por tenant, en memoria del proceso.

Limitacion: el contador vive en cada replica; con N replicas el limite efectivo es N veces mayor. Suficiente para el
MVP de una instancia; para multiples replicas hay que mover `RateLimiter` a Redis (misma interfaz).

Cableado (lo hace el orquestador en `api/v1/chat.py`): `dependencies=[Depends(enforce_chat_rate_limit)]` en el POST
y `**RATE_LIMIT_RESPONSES` dentro de `responses=`.
"""

import math
import time
from collections import defaultdict, deque
from collections.abc import Callable
from typing import Any

from fastapi import HTTPException

from agent_core.api.deps import CurrentPrincipal
from agent_core.core.config import get_settings
from agent_core.core.security import Principal

WINDOW_SECONDS = 60.0


class RateLimitExceeded(Exception):
    def __init__(self, scope: str, retry_after: int) -> None:
        super().__init__(f"rate limit {scope}")
        self.scope = scope  # "user" | "tenant"
        self.retry_after = retry_after


class RateLimiter:
    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._hits: dict[tuple[str, str], deque[float]] = defaultdict(deque)

    def reset(self) -> None:
        self._hits.clear()

    def check(self, user_id: object, tenant_id: object, user_limit: int, tenant_limit: int) -> None:
        """Registra un mensaje o lanza RateLimitExceeded (sin registrarlo). Limite 0 = sin limite."""
        now = self._clock()
        buckets = (("user", str(user_id), user_limit), ("tenant", str(tenant_id), tenant_limit))
        for scope, key, limit in buckets:
            if limit <= 0:
                continue
            q = self._hits[(scope, key)]
            while q and now - q[0] >= WINDOW_SECONDS:
                q.popleft()
            if len(q) >= limit:
                raise RateLimitExceeded(scope, max(1, math.ceil(WINDOW_SECONDS - (now - q[0]))))
        for scope, key, limit in buckets:
            if limit > 0:
                self._hits[(scope, key)].append(now)


_limiter = RateLimiter()


def get_rate_limiter() -> RateLimiter:
    return _limiter


def check_chat_rate_limit(principal: Principal, limiter: RateLimiter | None = None) -> None:
    s = get_settings()
    (limiter or _limiter).check(
        principal.user_id, principal.tenant_id, s.rate_limit_user_per_minute, s.rate_limit_tenant_per_minute
    )


def enforce_chat_rate_limit(principal: CurrentPrincipal) -> None:
    """Dependencia FastAPI: 429 con `Retry-After` si el usuario o el tenant superaron su cuota."""
    try:
        check_chat_rate_limit(principal)
    except RateLimitExceeded as e:
        who = "usuario" if e.scope == "user" else "negocio"
        raise HTTPException(
            status_code=429,
            detail=f"Demasiados mensajes para este {who}. Intenta de nuevo en {e.retry_after} s.",
            headers={"Retry-After": str(e.retry_after)},
        ) from e


RATE_LIMIT_RESPONSES: dict[int | str, dict[str, Any]] = {
    429: {
        "description": "Se supero el limite de mensajes por minuto (usuario o tenant). Incluye `Retry-After`.",
        "headers": {"Retry-After": {"description": "Segundos para reintentar.", "schema": {"type": "integer"}}},
        "content": {
            "application/json": {
                "example": {"detail": "Demasiados mensajes para este usuario. Intenta de nuevo en 12 s."}
            }
        },
    }
}
