"""Create charges and payments

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-30
"""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "charges",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("service_id", sa.Uuid(), nullable=True),
        sa.Column("appointment_id", sa.Uuid(), nullable=True),
        sa.Column("description", sa.String(length=200), nullable=False),
        sa.Column("amount_agorot", sa.Integer(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("period_start", sa.Date(), nullable=True),
        sa.Column("period_end", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "amount_agorot BETWEEN 1 AND 10000000", name=op.f("ck_charges_amount_range")
        ),
        sa.CheckConstraint(
            "status IN ('active', 'void')", name=op.f("ck_charges_status_valid")
        ),
        sa.CheckConstraint(
            "(status = 'void') = (voided_at IS NOT NULL)",
            name=op.f("ck_charges_voided_at_matches_status"),
        ),
        sa.CheckConstraint(
            "(period_start IS NULL) = (period_end IS NULL)",
            name=op.f("ck_charges_period_complete"),
        ),
        sa.CheckConstraint(
            "period_end >= period_start", name=op.f("ck_charges_period_order")
        ),
        sa.ForeignKeyConstraint(
            ["account_id"], ["accounts.id"], name=op.f("fk_charges_account_id_accounts")
        ),
        sa.ForeignKeyConstraint(
            ["client_id", "account_id"],
            ["clients.id", "clients.account_id"],
            name=op.f("fk_charges_client_id_clients"),
        ),
        sa.ForeignKeyConstraint(
            ["service_id", "account_id"],
            ["services.id", "services.account_id"],
            name=op.f("fk_charges_service_id_services"),
        ),
        sa.ForeignKeyConstraint(
            ["appointment_id", "account_id"],
            ["appointments.id", "appointments.account_id"],
            name=op.f("fk_charges_appointment_id_appointments"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_charges")),
        sa.UniqueConstraint("id", "account_id", name=op.f("uq_charges_id")),
    )
    op.create_index(
        "ix_charges_account_id_due_date", "charges", ["account_id", "due_date"]
    )
    op.create_index(
        "ix_charges_account_id_client_id", "charges", ["account_id", "client_id"]
    )
    op.create_table(
        "payments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("charge_id", sa.Uuid(), nullable=False),
        sa.Column("amount_agorot", sa.Integer(), nullable=False),
        sa.Column("paid_on", sa.Date(), nullable=False),
        sa.Column("method", sa.String(length=30), nullable=True),
        sa.Column("note", sa.String(length=200), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("voided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "amount_agorot BETWEEN 1 AND 10000000", name=op.f("ck_payments_amount_range")
        ),
        sa.CheckConstraint(
            "status IN ('active', 'void')", name=op.f("ck_payments_status_valid")
        ),
        sa.CheckConstraint(
            "(status = 'void') = (voided_at IS NOT NULL)",
            name=op.f("ck_payments_voided_at_matches_status"),
        ),
        sa.ForeignKeyConstraint(
            ["account_id"], ["accounts.id"], name=op.f("fk_payments_account_id_accounts")
        ),
        sa.ForeignKeyConstraint(
            ["charge_id", "account_id"],
            ["charges.id", "charges.account_id"],
            name=op.f("fk_payments_charge_id_charges"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payments")),
    )
    op.create_index(
        "ix_payments_account_id_charge_id", "payments", ["account_id", "charge_id"]
    )


def downgrade() -> None:
    op.drop_index("ix_payments_account_id_charge_id", table_name="payments")
    op.drop_table("payments")
    op.drop_index("ix_charges_account_id_client_id", table_name="charges")
    op.drop_index("ix_charges_account_id_due_date", table_name="charges")
    op.drop_table("charges")
