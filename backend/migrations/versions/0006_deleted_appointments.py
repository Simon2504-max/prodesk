"""Mark appointments as deleted, without erasing them

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-31
"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "appointments", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True)
    )
    # Deleting replaces cancelling: what was cancelled is no longer shown.
    op.execute(
        "UPDATE appointments SET deleted_at = cancelled_at WHERE status = 'cancelled'"
    )
    op.create_check_constraint(
        op.f("ck_appointments_deleted_is_cancelled"),
        "appointments",
        "deleted_at IS NULL OR status = 'cancelled'",
    )


def downgrade() -> None:
    # Deleted appointments stay, as cancelled ones.
    op.drop_constraint(
        op.f("ck_appointments_deleted_is_cancelled"), "appointments", type_="check"
    )
    op.drop_column("appointments", "deleted_at")
