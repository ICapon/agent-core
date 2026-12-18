"""Consumo diario del pipeline de documentos por tenant (`agent.document_usage_daily`). Dueno: KAN-324.

Cuotas atomicas entre instancias: el tope se aplica en la propia sentencia (`INSERT ... ON CONFLICT DO UPDATE ... WHERE
contador < tope`), asi dos workers concurrentes nunca superan el limite. El dia es UTC. `limit <= 0` = sin tope.
Solo contadores: nunca contenido de documentos.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Any, Protocol

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from agent_core.db import models_document_usage as _models  # noqa: F401  (registra la tabla en Base.metadata)

COUNTER_COLUMNS = ("documents", "vision_pages", "llm_input_tokens", "llm_output_tokens", "embedding_tokens")
QUOTA_COUNTERS = ("documents", "vision_pages")


def utc_today() -> date:
    return datetime.now(UTC).date()


@dataclass(frozen=True)
class DailyUsage:
    documents: int = 0
    vision_pages: int = 0
    llm_input_tokens: int = 0
    llm_output_tokens: int = 0
    embedding_tokens: int = 0


class UsageStore(Protocol):
    """Lo que el worker necesita de la cuota; `DbUsageStore` (BD) y `MemoryUsageStore` (tests) la implementan."""

    async def get(self, tenant_id: uuid.UUID) -> DailyUsage: ...

    async def try_consume(self, tenant_id: uuid.UUID, counter: str, limit: int) -> bool:
        """+1 a `counter` ('documents' | 'vision_pages') si no supera `limit` (<=0 = sin tope). False = tope alcanzado."""
        ...

    async def add_tokens(
        self, tenant_id: uuid.UUID, *, llm_input: int = 0, llm_output: int = 0, embedding: int = 0
    ) -> None: ...


def _check_counter(counter: str) -> str:
    if counter not in QUOTA_COUNTERS:
        raise ValueError(f"contador sin cuota: {counter}")
    return counter


class DbUsageStore:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sf = session_factory

    async def get(self, tenant_id: uuid.UUID) -> DailyUsage:
        sql = f"SELECT {', '.join(COUNTER_COLUMNS)} FROM agent.document_usage_daily WHERE tenant_id = :t AND day = :d"
        async with self._sf() as session:
            row = (await session.execute(text(sql), {"t": tenant_id, "d": utc_today()})).one_or_none()
        return DailyUsage(*row) if row else DailyUsage()

    async def try_consume(self, tenant_id: uuid.UUID, counter: str, limit: int) -> bool:
        col = _check_counter(counter)
        params: dict[str, Any] = {"t": tenant_id, "d": utc_today()}
        guard = ""
        if limit > 0:
            guard = f"WHERE u.{col} < :lim"
            params["lim"] = limit
        sql = (
            f"INSERT INTO agent.document_usage_daily AS u (tenant_id, day, {col}) VALUES (:t, :d, 1) "
            f"ON CONFLICT (tenant_id, day) DO UPDATE SET {col} = u.{col} + 1, updated_at = now() {guard} "
            f"RETURNING u.{col}"
        )
        async with self._sf() as session, session.begin():
            got = (await session.execute(text(sql), params)).first()
        return got is not None

    async def add_tokens(
        self, tenant_id: uuid.UUID, *, llm_input: int = 0, llm_output: int = 0, embedding: int = 0
    ) -> None:
        if not (llm_input or llm_output or embedding):
            return
        sql = (
            "INSERT INTO agent.document_usage_daily AS u (tenant_id, day, llm_input_tokens, llm_output_tokens, "
            "embedding_tokens) VALUES (:t, :d, :i, :o, :e) ON CONFLICT (tenant_id, day) DO UPDATE SET "
            "llm_input_tokens = u.llm_input_tokens + :i, llm_output_tokens = u.llm_output_tokens + :o, "
            "embedding_tokens = u.embedding_tokens + :e, updated_at = now()"
        )
        async with self._sf() as session, session.begin():
            await session.execute(
                text(sql), {"t": tenant_id, "d": utc_today(), "i": llm_input, "o": llm_output, "e": embedding}
            )


class MemoryUsageStore:
    """En memoria (tests y fallback sin BD)."""

    def __init__(self, **initial: int) -> None:
        self.counters: dict[tuple[uuid.UUID, str], int] = {}
        self._initial = initial

    def _get(self, tenant_id: uuid.UUID, col: str) -> int:
        return self.counters.get((tenant_id, col), self._initial.get(col, 0))

    async def get(self, tenant_id: uuid.UUID) -> DailyUsage:
        return DailyUsage(**{c: self._get(tenant_id, c) for c in COUNTER_COLUMNS})

    async def try_consume(self, tenant_id: uuid.UUID, counter: str, limit: int) -> bool:
        col = _check_counter(counter)
        current = self._get(tenant_id, col)
        if limit > 0 and current >= limit:
            return False
        self.counters[(tenant_id, col)] = current + 1
        return True

    async def add_tokens(
        self, tenant_id: uuid.UUID, *, llm_input: int = 0, llm_output: int = 0, embedding: int = 0
    ) -> None:
        for col, n in (
            ("llm_input_tokens", llm_input),
            ("llm_output_tokens", llm_output),
            ("embedding_tokens", embedding),
        ):
            self.counters[(tenant_id, col)] = self._get(tenant_id, col) + n
