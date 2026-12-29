"""Create appointments and their attendees

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-29
"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Targets of the foreign keys that include the account.
    op.create_unique_constraint(op.f("uq_clients_id"), "clients", ["id", "account_id"])
    op.create_unique_constraint(op.f("uq_services_id"), "services", ["id", "account_id"])
    op.create_table(
        "appointments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("service_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=100), nullable=True),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('scheduled', 'cancelled')",
            name=op.f("ck_appointments_status_valid"),
        ),
        sa.CheckConstraint(
            "(status = 'cancelled') = (cancelled_at IS NOT NULL)",
            name=op.f("ck_appointments_cancelled_at_matches_status"),
        ),
        sa.CheckConstraint(
            "ends_at > starts_at", name=op.f("ck_appointments_ends_after_start")
        ),
        sa.CheckConstraint(
            "ends_at - starts_at <= interval '24 hours'",
            name=op.f("ck_appointments_duration_max"),
        ),
        sa.ForeignKeyConstraint(
            ["account_id"],
            ["accounts.id"],
            name=op.f("fk_appointments_account_id_accounts"),
        ),
        sa.ForeignKeyConstraint(
            ["service_id", "account_id"],
            ["services.id", "services.account_id"],
            name=op.f("fk_appointments_service_id_services"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_appointments")),
        sa.UniqueConstraint("id", "account_id", name=op.f("uq_appointments_id")),
    )
    op.create_index(
        "ix_appointments_account_id_starts_at", "appointments", ["account_id", "starts_at"]
    )
    op.create_table(
        "appointment_attendees",
        sa.Column("appointment_id", sa.Uuid(), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("account_id", sa.Uuid(), nullable=False),
        sa.Column("attendance", sa.String(length=20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "attendance IN ('expected', 'present', 'absent')",
            name=op.f("ck_appointment_attendees_attendance_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["appointment_id", "account_id"],
            ["appointments.id", "appointments.account_id"],
            name=op.f("fk_appointment_attendees_appointment_id_appointments"),
        ),
        sa.ForeignKeyConstraint(
            ["client_id", "account_id"],
            ["clients.id", "clients.account_id"],
            name=op.f("fk_appointment_attendees_client_id_clients"),
        ),
        sa.PrimaryKeyConstraint(
            "appointment_id", "client_id", name=op.f("pk_appointment_attendees")
        ),
    )


def downgrade() -> None:
    op.drop_table("appointment_attendees")
    op.drop_index("ix_appointments_account_id_starts_at", table_name="appointments")
    op.drop_table("appointments")
    op.drop_constraint(op.f("uq_services_id"), "services", type_="unique")
    op.drop_constraint(op.f("uq_clients_id"), "clients", type_="unique")
