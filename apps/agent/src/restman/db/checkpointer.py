from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool


@asynccontextmanager
async def open_checkpointer(conninfo: str) -> AsyncIterator[AsyncPostgresSaver]:
    """Checkpointer de LangGraph sobre Postgres. Conecta como `agent_rw`, cuyo search_path es `agent`,
    asi que `setup()` crea checkpoints/checkpoint_blobs/checkpoint_writes en ese esquema."""
    pool = AsyncConnectionPool(
        conninfo,
        max_size=10,
        kwargs={"autocommit": True, "prepare_threshold": 0, "row_factory": dict_row},
        open=False,
    )
    await pool.open()
    try:
        saver = AsyncPostgresSaver(pool)  # type: ignore[arg-type]
        await saver.setup()
        yield saver
    finally:
        await pool.close()
