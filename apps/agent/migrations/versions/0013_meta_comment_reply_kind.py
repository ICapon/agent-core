"""Nuevo tipo de propuesta `meta_comment_reply` (responder un comentario como la Pagina de Facebook)."""

from collections.abc import Sequence

from alembic import op

revision: str = "0013_meta_comment_reply_kind"
down_revision: str | None = "0012_meta_post_kind"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "change_proposals"
CK = "ck_change_proposals_kind"
OLD = "kind IN ('holiday_hours', 'closure', 'price_change', 'pause', 'meta_post')"
NEW = "kind IN ('holiday_hours', 'closure', 'price_change', 'pause', 'meta_post', 'meta_comment_reply')"


def upgrade() -> None:
    op.drop_constraint(op.f(CK), TABLE, schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f(CK), TABLE, NEW, schema=SCHEMA)


def downgrade() -> None:
    op.execute(f"DELETE FROM {SCHEMA}.{TABLE} WHERE kind = 'meta_comment_reply'")
    op.drop_constraint(op.f(CK), TABLE, schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f(CK), TABLE, OLD, schema=SCHEMA)
