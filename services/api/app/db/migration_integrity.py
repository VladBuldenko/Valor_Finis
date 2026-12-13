"""
In-transaction data integrity guard of the guarded release migrations (VF-MIGRATION-SAFETY R-02/R-05).

Used only by alembic/env.py and only when run_guarded_migration.sh sets VF_GUARDED_MIGRATION_FROM, after
app/db/migration_trust.py verified the target identity and the backup manifest on this same connection.

What:
    Inside the migration transaction, BEFORE any DDL, every existing public table is locked against writes, every one of
    them is compared with the backup's source manifest, and a count and full-row digest of every table is taken. AFTER the migration, still in the same transaction, the digests are taken again over the same columns.

Why:
    The backup is the recovery point of the maintenance window: if any public table changed after its snapshot, restoring it
    would lose that change, so the migration does not start. This turns "application writes are paused" from an operator
    promise into a condition checked under the locks. It says nothing about auth, storage or other schemas.

    A comparison made outside the transaction cannot tell the migration's effect apart from users' own edits and deletes.
    Here nobody else can write between the two readings, so any difference - an amount, a date, any column of any
    pre-existing row, or a missing row - was caused by the migration, and the transaction is rolled back.

Errors carry fixed codes and table names only: never values, hosts or credentials.
"""
from typing import Dict, List, Optional, Tuple

from sqlalchemy import text
from sqlalchemy.engine import Connection


# Tables a revision ALTERs (ACCESS EXCLUSIVE in the migration). They are locked in that mode up front, so there is no lock
# upgrade (and no deadlock with a reader that wants to write).
ALTERED_TABLES = {
    "b8e2c5d1f739": ("expenses", "income"),
    "a3f9d7c25e84": ("future_obligations",),
}
# Tables a revision only references with a new foreign key.
REFERENCED_TABLES = {
    "a7c3e91d5b24": ("financial_rules", "rule_executions"),
    "a3f9d7c25e84": ("expenses",),
}
# The same settings as docs/operations/sql/table_manifest.sql: the text form of a row must not depend on configuration.
SESSION_SETTINGS = (
    "SET LOCAL timezone = 'UTC'",
    "SET LOCAL datestyle = 'ISO, YMD'",
    "SET LOCAL intervalstyle = 'postgres'",
    "SET LOCAL extra_float_digits = 1",
    "SET LOCAL bytea_output = 'hex'",
    # A role subject to row level security would silently digest a subset: make that an error instead (fail closed).
    "SET LOCAL row_security = off",
)

TableState = Tuple[Tuple[str, ...], int, int]


def _quoted(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def _public_tables(connection: Connection) -> List[str]:
    return [row[0] for row in connection.execute(text(
        "SELECT relname FROM pg_class WHERE relnamespace = to_regnamespace('public') AND relkind = 'r' "
        "AND relname <> 'alembic_version' ORDER BY relname COLLATE \"C\""
    ))]


def _columns(connection: Connection, table: str) -> Tuple[str, ...]:
    return tuple(row[0] for row in connection.execute(text(
        "SELECT attname FROM pg_attribute WHERE attrelid = to_regclass(:table) AND attnum > 0 AND NOT attisdropped "
        "ORDER BY attnum"
    ), {"table": "public." + _quoted(table)}))


def _digest(connection: Connection, table: str, columns: Optional[Tuple[str, ...]] = None) -> Tuple[int, int]:
    """Row count and order-independent full-row digest; with `columns`, restricted to those columns."""

    row_text = "t::text" if columns is None else "ROW(%s)::text" % ", ".join("t." + _quoted(c) for c in columns)
    # Identifiers come from the catalog and are quoted; "%" cannot occur in them (they are our own table names).
    statement = "SELECT count(*), coalesce(sum(hashtextextended(%s, 0)::numeric), 0) FROM ONLY public.%s AS t" % (
        row_text, _quoted(table))
    count, total = connection.execute(text(statement)).one()
    return int(count), int(total)


def capture(connection: Connection, target: str, backup_tables: Optional[Dict[str, Tuple[int, int]]]) -> Dict[str, TableState]:
    """
    Locks the existing tables, checks all of them against the backup manifest and records their state.

    Parameters:
    - connection: the migration's own connection, inside its transaction.
    - target: the revision being applied.
    - backup_tables: the tables of the backup's source manifest, as returned by migration_trust.verified_backup_tables (the
      manifest was hash-checked against the receipt when it was read; required).

    Returns:
    - per table: (columns before the migration, row count, digest).
    """

    for statement in SESSION_SETTINGS:
        connection.execute(text(statement))

    tables = _public_tables(connection)
    altered = [t for t in ALTERED_TABLES.get(target, ()) if t in tables]
    referenced = [t for t in REFERENCED_TABLES.get(target, ()) if t in tables and t not in altered]
    others = [t for t in tables if t not in altered and t not in referenced]
    for names, mode in ((altered, "ACCESS EXCLUSIVE"), (referenced, "SHARE ROW EXCLUSIVE"), (others, "SHARE")):
        if names:
            connection.execute(text("LOCK TABLE %s IN %s MODE" % (", ".join("public." + _quoted(t) for t in names), mode)))

    if not backup_tables:
        raise RuntimeError("VF_MIGRATION_BACKUP_MANIFEST_MISSING")
    # alembic_version is in the manifest but not in this comparison: env.py already required the exact source revision.
    expected = {name: value for name, value in backup_tables.items() if name != "alembic_version"}
    current = {name: _digest(connection, name) for name in tables}
    stale = sorted(name for name in set(expected) | set(current) if expected.get(name) != current.get(name))
    if stale:
        raise RuntimeError("VF_MIGRATION_BACKUP_STALE " + ",".join(stale))

    state: Dict[str, TableState] = {}
    for table in tables:
        columns = _columns(connection, table)
        count, total = _digest(connection, table, columns)
        state[table] = (columns, count, total)
    return state


def verify(connection: Connection, state: Dict[str, TableState]) -> None:
    """
    Fails (rolling the migration back) when any pre-existing row or column of any pre-existing table changed.
    """

    present = set(_public_tables(connection))
    changed = []
    for table, (columns, count, total) in state.items():
        if table not in present or not set(columns) <= set(_columns(connection, table)):
            changed.append(table)
        elif _digest(connection, table, columns) != (count, total):
            changed.append(table)
    if changed:
        raise RuntimeError("VF_MIGRATION_DATA_CHANGED " + ",".join(sorted(changed)))
