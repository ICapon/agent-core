"""Resultado de aplicar una propuesta aprobada (KAN-144): `applied_at`, `apply_result` y estado `error`.

`error` = se aprobo pero la plataforma no confirmo el cambio (total o parcialmente); el detalle por producto queda en
`apply_result`. No se marca `applied` si la relectura de la plataforma no lo confirma.

Revision ID: 0009_proposal_apply_result
Revises: 0008_proposal_toolcall_conv
Create Date: 2026-11-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0009_proposal_apply_result"
down_revision: str | None = "0008_proposal_toolcall_conv"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "agent"
TABLE = "change_proposals"
CK = "ck_change_proposals_status"
OLD = "status IN ('pending', 'approved', 'rejected', 'applied', 'expired')"
NEW = "status IN ('pending', 'approved', 'rejected', 'applied', 'expired', 'error')"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("applied_at", sa.DateTime(timezone=True), nullable=True), schema=SCHEMA)
    op.add_column(TABLE, sa.Column("apply_result", postgresql.JSONB(), nullable=True), schema=SCHEMA)
    op.drop_constraint(op.f(CK), TABLE, schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f(CK), TABLE, NEW, schema=SCHEMA)


def downgrade() -> None:
    op.execute(sa.text(f"UPDATE {SCHEMA}.{TABLE} SET status = 'approved' WHERE status = 'error'"))
    op.drop_constraint(op.f(CK), TABLE, schema=SCHEMA, type_="check")
    op.create_check_constraint(op.f(CK), TABLE, OLD, schema=SCHEMA)
    op.drop_column(TABLE, "apply_result", schema=SCHEMA)
    op.drop_column(TABLE, "applied_at", schema=SCHEMA)
