"""Reintentos con backoff exponencial para llamadas de LECTURA (KAN-100). Nunca envolver escrituras/propuestas."""

import asyncio
from collections.abc import Awaitable, Callable

from agent_core.core.config import get_settings


async def retry_read[T](
    fn: Callable[[], Awaitable[T]],
    *,
    retries: int | None = None,
    backoff: float | None = None,
    retry_on: tuple[type[BaseException], ...] = (TimeoutError, ConnectionError),
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> T:
    s = get_settings()
    attempts = s.tool_read_max_retries if retries is None else retries
    base = s.tool_read_backoff_seconds if backoff is None else backoff
    for i in range(attempts + 1):
        try:
            return await fn()
        except retry_on:
            if i == attempts:
                raise
            await sleep(base * (2**i))
    raise AssertionError("unreachable")
