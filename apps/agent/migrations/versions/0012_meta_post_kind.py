"""Nuevo tipo de propuesta `meta_post` (publicar un post de texto en la Pagina de Facebook)."""

from collections.abc import Sequence

from alembic import op

revision: str = "0012_meta_post_kind"
down_revision: str | None = "0011_document_usage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "change_proposals"
CK = "ck_change_proposals_kind"
OLD = "kind IN ('holiday_hours', 'closure', 'price_change', 'pause')"
NEW = "kind IN ('holiday_hours', 'closure', 'price_change', 'pause', 'meta_post')"


def upgrade() -> None:
    op.drop_constraint(op.f(CK), TABLE, schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f(CK), TABLE, NEW, schema=SCHEMA)


def downgrade() -> None:
    op.execute(f"DELETE FROM {SCHEMA}.{TABLE} WHERE kind = 'meta_post'")
    op.drop_constraint(op.f(CK), TABLE, schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f(CK), TABLE, OLD, schema=SCHEMA)
