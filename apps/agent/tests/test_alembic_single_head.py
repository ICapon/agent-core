"""Puerta de merge: la cadena de migraciones Alembic del agente tiene UNA sola cabeza (y una sola base).

Si dos ramas crean migraciones con el mismo `down_revision`, `alembic heads` devuelve dos y esto falla: el
orquestador encadena el `down_revision` de la nueva (plan Confluence 1933376, seccion 3.3).
"""

from alembic.script import ScriptDirectory
from conftest import alembic_config


def _script() -> ScriptDirectory:
    return ScriptDirectory.from_config(alembic_config("postgresql+asyncpg://unused/unused"))


def test_alembic_has_single_head():
    heads = _script().get_heads()
    assert len(heads) == 1, f"Alembic tiene {len(heads)} cabezas {heads}: encadena down_revision de la nueva"


def test_alembic_has_single_base_and_linear_history():
    script = _script()
    assert len(script.get_bases()) == 1
    for rev in script.walk_revisions():
        down = rev.down_revision
        assert down is None or isinstance(down, str), f"{rev.revision} es un merge ({down}); la cadena debe ser lineal"
