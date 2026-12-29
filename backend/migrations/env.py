from logging.config import fileConfig

from alembic import context
from sqlalchemy import Connection

from app.db import get_engine
from app.models import Base


def run_migrations(connection: Connection) -> None:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()


if context.is_offline_mode():
    raise SystemExit("Offline mode (--sql) is not supported")

# Tests pass their own connection; the command line uses the app settings.
supplied_connection = context.config.attributes.get("connection")
if supplied_connection is not None:
    run_migrations(supplied_connection)
else:
    fileConfig(context.config.config_file_name, disable_existing_loggers=False)
    with get_engine().connect() as new_connection:
        run_migrations(new_connection)
