import os
from logging.config import fileConfig

from alembic import context
from sqlalchemy import engine_from_config, pool, text

from app.core.app_config import settings
from app.db import migration_integrity, migration_trust
from app.db.database_base import Base
from app.db.database_models import import_database_models


config = context.config


if config.config_file_name is not None:
    fileConfig(config.config_file_name)


# Alembic keeps option values in a ConfigParser that performs "%" interpolation, so a literal "%" (the percent-encoding of
# a reserved character in a user name or password, e.g. "%40" for "@") must be doubled here; reading the option back
# returns the original text. Without this, `alembic current|upgrade` fails with "invalid interpolation syntax" for a
# URL the application's own engine accepts. The value handed to the application engine
# (app/db/database_session.py) is settings.database_url and is NOT changed.
config.set_main_option("sqlalchemy.url", settings.database_url.replace("%", "%%"))


import_database_models()


target_metadata = Base.metadata


def serialize_guarded_migration(connection) -> bool:
    """
    Database-level serialization for the guarded release runner (VF-OPS03-1 SR-09).

    Only active when run_guarded_migration.sh sets VF_GUARDED_MIGRATION_FROM; every other Alembic command is unchanged.
    Inside the migration transaction it first verifies that this connection reached the authorized target (identity and
    endpoint, F-02), then takes a transaction-scoped advisory lock and re-checks that the database is
    still at the expected source revision. The lock belongs to THIS migration connection, so it exists exactly as long as
    the migration transaction does, even if the supervising shell is killed: a second migration can never run in
    parallel, and a run that lost the race refuses instead of re-applying. Fixed messages only (no connection details).

    Returns True when this is a guarded run (the data integrity guard then wraps the migration).
    """

    expected_from = os.environ.get("VF_GUARDED_MIGRATION_FROM")
    if not expected_from:
        return False
    # The runner proves lock_timeout / statement_timeout through libpq startup options, but a pooler can drop those
    # options between the proof and the migration. Setting them again INSIDE the migration transaction makes the bound
    # independent of the endpoint: a table that stays busy fails the upgrade (one transaction: nothing is committed)
    # instead of queueing behind application traffic. Same values the runner proves (5 s / 1 min).
    connection.execute(text("SET LOCAL lock_timeout = '5s'"))
    connection.execute(text("SET LOCAL statement_timeout = '1min'"))
    # The per-statement limit does not bound the whole transaction (the data guard runs statements per table), and every
    # public table stays write-locked until it ends. PostgreSQL 17+ can bound the transaction itself.
    if connection.dialect.server_version_info >= (17,):
        connection.execute(text("SET LOCAL transaction_timeout = '10min'"))
    # F-02: before the advisory lock, the revision check, any state capture or any DDL, THIS connection must prove it reached
    # the database the owner authorized (same connection and transaction as the DDL: nothing can change in between).
    migration_trust.verify_target_identity(connection)
    if not connection.execute(text("SELECT pg_try_advisory_xact_lock(7165, 2)")).scalar():
        raise RuntimeError("VF_MIGRATION_LOCK_BUSY")
    if tuple(context.get_context().get_current_heads()) != (expected_from,):
        raise RuntimeError("VF_MIGRATION_REVISION_CHANGED")
    return True


def bind_staging_identity(connection) -> None:
    """
    Staging bootstrap binding (VF-QA-1).

    Only active when staging_ops sets VF_STAGING_BINDING; every other Alembic command, including the guarded release
    runner, is unchanged. Alembic opens its own connection, so the parent's identity check cannot vouch for it. Inside
    the migration transaction, before any DDL, this verifies that THIS connection reached the database name, oid and
    server start the parent verified (and, for a bootstrap, that the database is still empty). Fixed messages only.
    """

    raw_binding = os.environ.get("VF_STAGING_BINDING")
    if not raw_binding:
        return

    from staging_ops.binding import verify_migration_binding

    verify_migration_binding(connection, raw_binding)


def run_migrations_offline() -> None:
    """
    Run Alembic migrations in offline mode.

    This function configures Alembic using only the database URL.
    It is useful when migrations need to be generated as SQL scripts
    without opening a live database connection.

    Parameters:
    - None.

    Returns:
    - None.
    """

    url = config.get_main_option("sqlalchemy.url")

    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """
    Run Alembic migrations in online mode.

    This function creates a live database connection and applies migrations
    directly to the connected PostgreSQL database.

    Parameters:
    - None.

    Returns:
    - None.
    """

    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
        )

        with context.begin_transaction():
            bind_staging_identity(connection)
            guarded = serialize_guarded_migration(connection)
            # VF-MIGRATION-SAFETY: in a guarded run, write-lock the existing tables and record every row's digest before
            # the DDL, and require the same digests after it - all inside this one transaction.
            state = None
            if guarded:
                # F-07: the manifest is hash-checked against the verified receipt when it is read here, in every guarded run.
                backup_tables = migration_trust.verified_backup_tables(
                    context.get_revision_argument(), os.environ["VF_GUARDED_MIGRATION_FROM"])
                state = migration_integrity.capture(connection, context.get_revision_argument(), backup_tables)
            context.run_migrations()
            if state is not None:
                migration_integrity.verify(connection, state)


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()