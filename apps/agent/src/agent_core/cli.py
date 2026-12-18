"""Comandos de mantenimiento: `python -m agent_core.cli cleanup-checkpoints [--days N]`."""

import argparse
import asyncio
import sys

from agent_core.core.config import get_settings
from agent_core.db.maintenance import cleanup_old_checkpoints
from agent_core.db.session import create_engine, create_session_factory


async def run_cleanup(days: int) -> int:
    engine = create_engine(get_settings().database_url)
    try:
        async with create_session_factory(engine)() as session, session.begin():
            return await cleanup_old_checkpoints(session, days)
    finally:
        await engine.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="agent_core.cli")
    sub = parser.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("cleanup-checkpoints", help="borra checkpoints de hilos inactivos (messages se conserva)")
    c.add_argument(
        "--days", type=int, default=None, help="antiguedad en dias (default: AGENT_CORE_CHECKPOINT_RETENTION_DAYS)"
    )
    args = parser.parse_args(argv)
    days = args.days if args.days is not None else get_settings().checkpoint_retention_days
    n = asyncio.run(run_cleanup(days))
    print(f"checkpoints limpiados en {n} hilo(s) con mas de {days} dia(s) de inactividad")
    return 0


if __name__ == "__main__":
    sys.exit(main())
