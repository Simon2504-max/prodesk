import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    MetaData,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

EMAIL_UNIQUE_CONSTRAINT = "uq_users_email"


class Base(DeclarativeBase):
    # Explicit names, so that migrations can refer to every constraint.
    metadata = MetaData(
        naming_convention={
            "ix": "ix_%(table_name)s_%(column_0_name)s",
            "uq": "uq_%(table_name)s_%(column_0_name)s",
            "ck": "ck_%(table_name)s_%(constraint_name)s",
            "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
            "pk": "pk_%(table_name)s",
        }
    )


class Account(Base):
    """One professional's workspace. Every business row belongs to one account."""

    __tablename__ = "accounts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("email = lower(email)", name="email_lowercase"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("accounts.id"), index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    account: Mapped[Account] = relationship(lazy="joined", innerjoin=True)


class AccountRecord(Base):
    """Columns shared by the business tables. Rows are never deleted.

    Timestamps are set by the modules that write these tables, not by the database.
    """

    __abstract__ = True

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("accounts.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ArchivableRecord(AccountRecord):
    __abstract__ = True

    name: Mapped[str] = mapped_column(String(100))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Client(ArchivableRecord):
    """Possibly a minor: do not add personal fields beyond these."""

    __tablename__ = "clients"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        # Target of the foreign keys that include the account.
        UniqueConstraint("id", "account_id"),
    )

    phone: Mapped[str | None] = mapped_column(String(30))
    email: Mapped[str | None] = mapped_column(String(320))
    note: Mapped[str | None] = mapped_column(String(500))


class Service(ArchivableRecord):
    __tablename__ = "services"
    __table_args__ = (
        CheckConstraint(
            "default_price_agorot BETWEEN 0 AND 10000000", name="default_price_range"
        ),
        UniqueConstraint("id", "account_id"),
    )

    # 1 ILS = 100 agorot.
    default_price_agorot: Mapped[int]


class Appointment(AccountRecord):
    __tablename__ = "appointments"
    __table_args__ = (
        # The account is part of the key: the database itself refuses a link between
        # two accounts. Not checked when service_id is null.
        ForeignKeyConstraint(
            ["service_id", "account_id"], ["services.id", "services.account_id"]
        ),
        UniqueConstraint("id", "account_id"),
        CheckConstraint("status IN ('scheduled', 'cancelled')", name="status_valid"),
        CheckConstraint(
            "(status = 'cancelled') = (cancelled_at IS NOT NULL)",
            name="cancelled_at_matches_status",
        ),
        CheckConstraint("ends_at > starts_at", name="ends_after_start"),
        CheckConstraint(
            "ends_at - starts_at <= interval '24 hours'", name="duration_max"
        ),
        Index("ix_appointments_account_id_starts_at", "account_id", "starts_at"),
    )

    # Without its own index: the one above already starts with the account.
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("accounts.id"))
    service_id: Mapped[uuid.UUID | None]
    title: Mapped[str | None] = mapped_column(String(100))
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ends_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    note: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(20), default="scheduled")
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AppointmentAttendee(Base):
    __tablename__ = "appointment_attendees"
    __table_args__ = (
        ForeignKeyConstraint(
            ["appointment_id", "account_id"],
            ["appointments.id", "appointments.account_id"],
        ),
        ForeignKeyConstraint(
            ["client_id", "account_id"], ["clients.id", "clients.account_id"]
        ),
        CheckConstraint(
            "attendance IN ('expected', 'present', 'absent')", name="attendance_valid"
        ),
    )

    appointment_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    client_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    account_id: Mapped[uuid.UUID]
    attendance: Mapped[str] = mapped_column(String(20), default="expected")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    # Read only: the key columns above are always set explicitly.
    client: Mapped[Client] = relationship(lazy="joined", innerjoin=True, viewonly=True)

    @property
    def client_name(self) -> str:
        return self.client.name
