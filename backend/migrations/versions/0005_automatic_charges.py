"""Tell automatic charges apart from manual ones

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-31
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # The default fills the existing rows: all of them were created by hand.
    op.add_column(
        "charges",
        sa.Column(
            "source", sa.String(length=20), server_default="manual", nullable=False
        ),
    )
    op.create_check_constraint(
        op.f("ck_charges_source_valid"), "charges", "source IN ('manual', 'auto')"
    )
    op.create_check_constraint(
        op.f("ck_charges_auto_has_appointment"),
        "charges",
        "source <> 'auto' OR appointment_id IS NOT NULL",
    )
    op.create_index(
        "uq_charges_active_auto",
        "charges",
        ["account_id", "appointment_id", "client_id"],
        unique=True,
        postgresql_where=sa.text("source = 'auto' AND status = 'active'"),
    )


def downgrade() -> None:
    # Automatic charges stay, but can no longer be told apart from manual ones.
    op.drop_index("uq_charges_active_auto", table_name="charges")
    op.drop_constraint(op.f("ck_charges_auto_has_appointment"), "charges", type_="check")
    op.drop_constraint(op.f("ck_charges_source_valid"), "charges", type_="check")
    op.drop_column("charges", "source")
