"""Regression tests of VF-MIGRATION-SAFETY-REMEDIATION-001, findings R-01 to R-05.

R-01  a dump that omits or alters records never gets a receipt;
R-02  the backup is one snapshot of the authorized source, and a changed source stops the migration;
R-03  backup age comes from the sealed server-side snapshot time, never from a file time;
R-04  only the pinned, authorized database is read for a backup or migrated;
R-05  a changed amount, date or any other value of an existing record is detected, and rolled back inside the migration.

Everything runs the production scripts on throwaway *_test databases with synthetic rows. The verifier tests need a local
PostgreSQL server (they are skipped, not passed, otherwise). No hosted or production database is involved.
"""
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, Optional, Tuple

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from tests.integration.financial_rules import test_release_verification_sql as base
from tests.integration.financial_rules.test_financial_rules_schema_migration import (
    _admin_engine,
    _create_database,
    _drop_database,
    _revision,
    _url_of,
)
from tests.integration.financial_rules.test_release_gates_revisions_3_to_5 import (
    R_A3F9,
    R_B8E2,
    R_E10,
    R_E4A8,
    _Gates,
    _Held,
    _count,
    _execute,
    _failing,
    _migrate,
    _prepared,
    _run,
    _seed,
    _verdict,
    at,  # noqa: F401  (fixtures)
    gates,  # noqa: F401
    plain_login,  # noqa: F401
    templates,  # noqa: F401
)
from tests.integration.financial_rules.test_release_verification_sql import SQL_DIR

import source_evidence  # noqa: E402  (importable because `base` put SQL_DIR on sys.path)

pytestmark = pytest.mark.skipif(
    subprocess.run(["which", "psql"], capture_output=True).returncode != 0, reason="psql is not installed",
)

OLDEST_FIRST = "ORDER BY created_at DESC, id LIMIT 1"   # the NEWEST row: changing it leaves the pin's anchors (20 oldest) alone


def _row(table: str) -> str:
    return f"(SELECT id FROM {table} {OLDEST_FIRST})"


def _obligation(database_engine: Engine) -> None:
    _execute(database_engine, "INSERT INTO future_obligations (id, user_id, name, schedule, amount, currency, first_due_date, "
                              "created_at, updated_at) VALUES (gen_random_uuid(), gen_random_uuid(), 'synthetic obligation', "
                              "'one_time', 10, 'EUR', date '2026-06-01', now() - interval '3 days', now() - interval '3 days')")


class _Flow:
    """The operator's real sequence: pin -> take_backup -> verify_backup_restore -> run_guarded_migration."""

    def __init__(self, gates_runner: _Gates) -> None:
        self.gates = gates_runner
        self.dir = gates_runner.dir
        self.count = 0

    def pin(self, database: str) -> Dict[str, str]:
        path = self.dir / f"authorized-{database}.pin"
        if not path.exists():
            result = subprocess.run([str(SQL_DIR / "create_target_pin.sh"), database, str(path)], env=base._libpq_env(database),
                                    capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
            assert result.returncode == 0, result.stderr
        return {"AUTHORIZED_TARGET_PIN": str(path), "AUTHORIZED_TARGET_PIN_ID": base._receipt_fields(path)["PIN_SEAL"][:16]}

    def backup(self, gate: str, database: str, env: Optional[Dict[str, str]] = None,
               pg_dump_body: Optional[str] = None) -> Tuple[subprocess.CompletedProcess, Path, Path]:
        self.count += 1
        dump, manifest = self.dir / f"backup-{self.count}.dump", self.dir / f"backup-{self.count}.manifest"
        environment = base._libpq_env(database)
        environment.update(self.pin(database))
        environment.update(env or {})
        if pg_dump_body is not None:   # a PATH shim around the real pg_dump (REAL), used to damage or race the backup
            shim = self.dir / f"pg-dump-shim-{self.count}"
            shim.mkdir()
            (shim / "pg_dump").write_text(f'#!/bin/sh\nREAL="{shutil.which("pg_dump")}"\n{pg_dump_body}\n')
            (shim / "pg_dump").chmod(0o755)
            environment["PATH"] = f"{shim}:{environment['PATH']}"
        result = subprocess.run([str(SQL_DIR / "take_backup.sh"), gate, database, str(dump), str(manifest)], env=environment,
                                capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL)
        return result, dump, manifest

    def verify(self, gate: str, database: str, dump: Path, manifest: Path,
               shims: Optional[Path] = None) -> Tuple[subprocess.CompletedProcess, Path]:
        self.count += 1
        receipt = self.dir / f"verified-{self.count}.receipt"
        result = subprocess.run(
            [str(base.VERIFIER), gate, database, str(dump), str(manifest), str(receipt)],
            env=base._verifier_environment(self.dir, shims=shims), capture_output=True, text=True, timeout=240,
            stdin=subprocess.DEVNULL)
        return result, receipt

    def receipt(self, gate: str, database: str) -> Path:
        taken, dump, manifest = self.backup(gate, database)
        assert taken.returncode == 0, taken.stderr
        verified, receipt = self.verify(gate, database, dump, manifest)
        assert verified.returncode == 0, verified.stderr
        return receipt

    def migrate(self, gate: str, database: str, database_engine: Engine, receipt: Optional[Path] = None,
                env: Optional[Dict[str, str]] = None) -> subprocess.CompletedProcess:
        environment: Dict[str, str] = dict(self.pin(database))
        if receipt is not None:
            environment["BACKUP_EVIDENCE_FILE"] = str(receipt)
        environment.update(env or {})
        return self.gates.run((gate, database), database, database_engine, env=environment)


@pytest.fixture
def flow(gates: _Gates) -> _Flow:  # noqa: F811
    return _Flow(gates)


def _tamper_script(directory: Path) -> Path:
    """Real Alembic whose migration additionally runs STUB_TAMPER_SQL inside the migration transaction, after the DDL."""
    script = directory / "tampering-migration.py"
    script.write_text(
        "import os, sys\n"
        "from alembic.runtime import migration\n"
        "from sqlalchemy import text\n"
        "original = migration.MigrationContext.run_migrations\n"
        "def tampering(self, **kw):\n"
        "    original(self, **kw)\n"
        "    self.connection.execute(text(os.environ['STUB_TAMPER_SQL']))\n"
        "migration.MigrationContext.run_migrations = tampering\n"
        "from alembic.config import main\n"
        "main(argv=['upgrade', sys.argv[1]])\n"
    )
    return script


def _guarded_upgrade(directory: Path, database_engine: Engine, source: str, target: str, receipt: Optional[Path] = None,
                     tamper: Optional[str] = None, env: Optional[Dict[str, Optional[str]]] = None,
                     command: Optional[list] = None) -> subprocess.CompletedProcess:
    """The runner's upgrade step on its own, WITHOUT PGOPTIONS: every bound must come from env.py. The trusted handoff is
    built exactly as run_guarded_migration.sh builds it (the authorized pin; the manifest path and digest of the receipt);
    `env` then overrides or removes single variables, `command` replaces the Alembic command line."""
    environment = {key: value for key, value in os.environ.items()
                   if key != "PGOPTIONS" and not key.startswith("VF_GUARDED_") and not key.startswith("AUTHORIZED_TARGET_PIN")}
    environment.update({"DATABASE_URL": _url_of(database_engine).render_as_string(hide_password=False),
                        "VF_GUARDED_MIGRATION_FROM": source})
    environment.update(base._guarded_handoff(directory, str(_url_of(database_engine).database), receipt))
    for key, value in (env or {}).items():
        if value is None:
            environment.pop(key, None)
        else:
            environment[key] = value
    command = command or [sys.executable, "-m", "alembic", "upgrade", target]
    if tamper is not None:
        environment["STUB_TAMPER_SQL"] = tamper
        command = [sys.executable, str(_tamper_script(directory)), target]
    return subprocess.run(command, cwd=str(base.API_DIR), env=environment, capture_output=True, text=True, timeout=240)


def _evidence(directory: Path, database: str, gate: str) -> Path:
    """Receipt, manifest and dump of the database as it is now (for tests of the migration step alone; no dump is restored)."""
    return base._make_evidence(directory, database, gate, database)


def _age(manifest: Path, seconds: float) -> None:
    """Rewrites a genuine manifest as if its snapshot had been taken `seconds` ago, re-sealed with the production seal
    (the manifest of a really old backup is indistinguishable from this)."""
    fields, tables = source_evidence.read_manifest(str(manifest))
    fields["SNAPSHOT_AT_UTC"] = base._utc(seconds)
    sealed = dict(fields)
    sealed.update({f"TABLE:{name}": "%d/%d" % value for name, value in tables.items()})
    fields["MANIFEST_SEAL"] = source_evidence.seal(source_evidence.MANIFEST_CONTEXT, sealed, "MANIFEST_SEAL")
    lines = [f"{key}={fields[key]}\n" for key in source_evidence.MANIFEST_KEYS]
    lines += ["TABLE:%s=%d/%d\n" % (name, rows, digest) for name, (rows, digest) in sorted(tables.items())]
    manifest.write_text("".join(lines))


# ------------------------------------------------------------------ R-01 backup completeness


@pytest.mark.parametrize("gate,source,table", [
    (R_B8E2, R_E10, "income"), (R_B8E2, R_E10, "expenses"), (R_A3F9, R_E4A8, "future_obligations"),
])
def test_r01_a_dump_that_omits_the_rows_of_a_financial_table_gets_no_receipt(
    flow: _Flow, at, gate: str, source: str, table: str,  # noqa: F811
) -> None:
    database, database_engine = at(source)
    _seed(database_engine)
    if table == "future_obligations":
        _obligation(database_engine)

    taken, dump, manifest = flow.backup(gate, database, pg_dump_body=f'exec "$REAL" --exclude-table-data=public.{table} "$@"')
    assert taken.returncode == 0, taken.stderr
    verified, receipt = flow.verify(gate, database, dump, manifest)

    assert verified.returncode == 1 and not receipt.exists()
    assert f"differs from the source snapshot in: {table}" in verified.stderr, verified.stderr


@pytest.mark.parametrize("statement,table", [
    (f"UPDATE expenses SET amount = amount + 0.01 WHERE id = {_row('expenses')}", "expenses"),
    (f"UPDATE expenses SET expense_date = expense_date - 1 WHERE id = {_row('expenses')}", "expenses"),
    (f"UPDATE income SET amount = amount * 10 WHERE id = {_row('income')}", "income"),
    (f"UPDATE income SET received_at = received_at + 1 WHERE id = {_row('income')}", "income"),
    (f"DELETE FROM expenses WHERE id = {_row('expenses')}", "expenses"),
])
def test_r01_a_restored_copy_with_a_changed_amount_date_or_row_gets_no_receipt(
    flow: _Flow, at, statement: str, table: str,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    _seed(database_engine)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    # The restore itself delivers different data (here: forced right after the real pg_restore).
    shims = base._shims(flow.dir, pg_restore=(
        '"$REAL" "$@" || exit 1\n'
        'for a; do case "$a" in --dbname=*) '
        f'psql -X -q -v ON_ERROR_STOP=1 -d "${{a#--dbname=}}" -c "{statement}" || exit 1 ;; esac; done\nexit 0'))

    verified, receipt = flow.verify(R_B8E2, database, dump, manifest, shims=shims)

    assert verified.returncode == 1 and not receipt.exists()
    assert f"differs from the source snapshot in: {table}" in verified.stderr, verified.stderr


def test_r01_legitimately_empty_tables_verify_as_zero_rows(flow: _Flow, at) -> None:  # noqa: F811
    database, _engine = at(R_E10)

    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)

    assert verified.returncode == 0 and receipt.exists(), verified.stderr
    assert "TABLE:income=0/0" in manifest.read_text() and "TABLE:expenses=0/0" in manifest.read_text()


def test_r01_a_failing_pg_dump_leaves_neither_dump_nor_manifest(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)

    taken, dump, manifest = flow.backup(R_B8E2, database, pg_dump_body='"$REAL" "$@"; exit 1')

    assert taken.returncode == 1 and "pg_dump did not complete" in taken.stderr
    assert not dump.exists() and not manifest.exists()


def test_r01_a_manifest_cannot_be_paired_with_another_archive(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    dump.unlink()
    subprocess.run(["pg_dump", "-Fc", "--schema=public", "--exclude-table-data=public.expenses", f"--file={dump}"],
                   env=base._libpq_env(database), check=True, capture_output=True, timeout=120)
    dump.chmod(0o600)

    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)

    assert verified.returncode == 1 and not receipt.exists() and "another archive" in verified.stderr


def test_r01_the_evidence_files_hold_no_record_content_identity_or_connection_detail(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)
    assert verified.returncode == 0, verified.stderr
    pin = Path(flow.pin(database)["AUTHORIZED_TARGET_PIN"])
    url = _url_of(database_engine)

    everything = "".join(path.read_text() for path in (pin, manifest, receipt)) + taken.stdout + verified.stdout
    outside_paths = everything.replace(str(flow.dir), "")

    for secret in ("synthetic expense", "synthetic income", "00000000-0000-4000-8000", "postgresql://", str(url.host)):
        assert secret not in outside_paths, secret
    assert url.password is None or str(url.password) not in outside_paths
    assert all(path.stat().st_mode & 0o077 == 0 for path in (pin, dump, manifest, receipt))


def test_r01_row_level_security_makes_the_manifest_fail_instead_of_counting_a_subset(
    plain_login: Dict[str, str], at,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    _seed(database_engine)
    role = f'"{plain_login["name"]}"'
    _execute(database_engine, f"GRANT USAGE ON SCHEMA public TO {role}", f"GRANT SELECT ON ALL TABLES IN SCHEMA public TO {role}",
             "ALTER TABLE expenses ENABLE ROW LEVEL SECURITY")

    result = subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-1", "-f", str(SQL_DIR / "table_manifest.sql")],
                            env=base._libpq_env(database, plain_login["name"], plain_login["password"]),
                            capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)

    assert result.returncode != 0 and "row-level security" in result.stderr, (result.stdout, result.stderr)


# ------------------------------------------------------------------ R-02 backup source and consistency


def test_r02_dump_and_manifest_describe_one_snapshot_while_users_keep_writing(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine, income=5, expenses=40)
    write = ("INSERT INTO expenses (id, user_id, title, amount, currency, expense_date, source) VALUES "
             "(gen_random_uuid(), gen_random_uuid(), 'written during the backup', 1, 'EUR', date '2026-12-01', 'manual')")

    taken, dump, manifest = flow.backup(R_B8E2, database, pg_dump_body=(
        f'PGOPTIONS= psql -X -q -v ON_ERROR_STOP=1 -c "{write}" >/dev/null || exit 1\nexec "$REAL" "$@"'))

    assert taken.returncode == 0, taken.stderr
    assert _count(database_engine, "expenses") == 41 and "TABLE:expenses=40/" in manifest.read_text()
    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)
    assert verified.returncode == 0 and receipt.exists(), verified.stderr


@pytest.mark.parametrize("gate,source,statement,table", [
    (R_B8E2, R_E10, f"UPDATE expenses SET amount = amount + 1 WHERE id = {_row('expenses')}", "expenses"),
    (R_B8E2, R_E10, f"UPDATE income SET received_at = received_at - 1 WHERE id = {_row('income')}", "income"),
    (R_B8E2, R_E10, f"DELETE FROM expenses WHERE id = {_row('expenses')}", "expenses"),
    (R_A3F9, R_E4A8, "UPDATE future_obligations SET amount = amount + 1", "future_obligations"),
])
def test_r02_records_changed_after_the_snapshot_stop_a_migration_that_alters_their_table(
    flow: _Flow, at, gate: str, source: str, statement: str, table: str,  # noqa: F811
) -> None:
    database, database_engine = at(source)
    _seed(database_engine)
    if table == "future_obligations":
        _obligation(database_engine)
    receipt = flow.receipt(gate, database)
    _execute(database_engine, statement)
    before = base._database_fingerprint(database, database_engine)

    result = flow.migrate(gate, database, database_engine, receipt)

    assert result.returncode == 12 and "stale backup" in result.stderr, (result.returncode, result.stderr)
    assert _revision(database_engine) == source and base._database_fingerprint(database, database_engine) == before


@pytest.mark.parametrize("gate,source,change,named", [
    # gates that alter nothing, or alter other tables than the one that changed
    (R_A3F9, R_E4A8, f"UPDATE expenses SET amount = amount + 1 WHERE id = {_row('expenses')}", "expenses"),   # only referenced
    (R_E4A8, R_B8E2, f"DELETE FROM income WHERE id = {_row('income')}", "income"),
    (R_B8E2, R_E10, "CREATE TABLE public.vf_added_after_the_backup (id integer)", "vf_added_after_the_backup"),
    (R_B8E2, R_E10, "DROP TABLE public.alert_dispatch_progress", "alert_dispatch_progress"),
])
def test_f01_a_change_in_any_public_table_after_the_snapshot_stops_every_gate(
    flow: _Flow, at, gate: str, source: str, change: str, named: str,  # noqa: F811
) -> None:
    database, database_engine = at(source)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, gate)
    _execute(database_engine, change)
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, source, gate, receipt)

    assert result.returncode != 0 and f"VF_MIGRATION_BACKUP_STALE {named}" in result.stderr, result.stderr[-600:]
    assert _revision(database_engine) == source and base._database_fingerprint(database, database_engine) == before


def test_r02_a_revision_that_alters_tables_refuses_to_run_guarded_without_the_manifest(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_MISSING" in result.stderr
    assert _revision(database_engine) == R_E10


def test_r02_no_backup_is_written_when_the_source_is_not_at_the_gates_revision(flow: _Flow, at) -> None:  # noqa: F811
    database, _engine = at(R_B8E2)

    taken, dump, manifest = flow.backup(R_B8E2, database)

    assert taken.returncode == 1 and "not at the source revision" in taken.stderr
    assert not dump.exists() and not manifest.exists()


def test_r02_a_manifest_of_another_gate_is_refused_by_the_verifier(flow: _Flow, at) -> None:  # noqa: F811
    database, _engine = at(R_E10)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr

    verified, receipt = flow.verify(R_E4A8, database, dump, manifest)

    assert verified.returncode == 1 and not receipt.exists()


# ------------------------------------------------------------------ R-03 freshness


@pytest.mark.parametrize("seconds", [25 * 3600, 72 * 3600])
def test_r03_an_old_backup_stays_old_however_new_its_files_look(flow: _Flow, at, seconds: int) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    _age(manifest, seconds)
    os.utime(dump, None)      # touch
    os.utime(manifest, None)

    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)

    assert verified.returncode == 1 and not receipt.exists() and "older than 24 hours" in verified.stderr


def test_r03_the_file_time_is_not_evidence_in_either_direction(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    long_ago = time.time() - 30 * 24 * 3600
    for path in (dump, manifest):
        os.utime(path, (long_ago, long_ago))

    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)

    assert verified.returncode == 0 and receipt.exists(), verified.stderr
    assert "st_mtime" not in (SQL_DIR / "backup_evidence.py").read_text()


def test_r03_a_snapshot_time_edited_by_hand_breaks_the_seal(flow: _Flow, at) -> None:  # noqa: F811
    database, _engine = at(R_E10)
    taken, dump, manifest = flow.backup(R_B8E2, database)
    assert taken.returncode == 0, taken.stderr
    recorded = base._receipt_fields(manifest)["SNAPSHOT_AT_UTC"]
    manifest.write_text(manifest.read_text().replace(recorded, base._utc(-60)))

    verified, receipt = flow.verify(R_B8E2, database, dump, manifest)

    assert verified.returncode == 1 and not receipt.exists() and "seal mismatch" in verified.stderr


# ------------------------------------------------------------------ R-04 authorized target


def _refused_target(result: subprocess.CompletedProcess, flow: _Flow, database_engine: Engine, revision: str, message: str) -> None:
    assert result.returncode == 11, (result.returncode, result.stdout, result.stderr)
    assert message in result.stderr, result.stderr
    assert flow.gates.upgrade_calls() == [] and _revision(database_engine) == revision


def test_r04_a_recreated_database_with_the_same_name_and_data_is_not_the_authorized_one(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)
    database_engine.dispose()
    aside = database[:-5] + "_aside_test"
    admin = _admin_engine()
    try:
        with admin.connect() as connection:
            connection.execute(text(f'ALTER DATABASE "{database}" RENAME TO "{aside}"'))
        _create_database(database, template=aside)   # same name, same rows, same revision: another database

        result = flow.migrate(R_B8E2, database, database_engine, receipt)

        _refused_target(result, flow, database_engine, R_E10, "DBOID differs")
    finally:
        database_engine.dispose()
        admin.dispose()
        _drop_database(aside)


@pytest.mark.parametrize("where", ["both", "url_only"])
def test_r04_another_endpoint_of_the_same_server_is_not_authorized(flow: _Flow, at, where: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = flow.receipt(R_B8E2, database)
    url = _url_of(database_engine)
    if url.host not in ("localhost", "127.0.0.1"):
        pytest.skip("needs a loopback test server")
    other_host = "localhost" if url.host == "127.0.0.1" else "127.0.0.1"
    env = {"DATABASE_URL": url.set(host=other_host).render_as_string(hide_password=False)}
    if where == "both":
        env["PGHOST"] = other_host

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env=env)

    _refused_target(result, flow, database_engine, R_E10, "not the authorized endpoint")


def test_r04_a_database_url_may_not_redirect_the_connection_with_query_parameters(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = flow.receipt(R_B8E2, database)
    url = _url_of(database_engine)
    redirected = url.render_as_string(hide_password=False) + f"?host={url.host}&port={url.port or 5432}"

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={"DATABASE_URL": redirected})

    _refused_target(result, flow, database_engine, R_E10, "authorized target check failed")


@pytest.mark.parametrize("damage,message", [
    ("edited", "seal mismatch"), ("missing", "missing or unreadable"), ("readable", "unsafe permissions"),
])
def test_r04_a_damaged_or_missing_pin_stops_before_any_migration(
    flow: _Flow, at, damage: str, message: str,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    receipt = flow.receipt(R_B8E2, database)
    pin = Path(flow.pin(database)["AUTHORIZED_TARGET_PIN"])
    env: Dict[str, str] = {}
    if damage == "edited":
        pin.write_text(pin.read_text().replace("SERVER_MAJOR=", "SERVER_MAJOR=9"))
    elif damage == "missing":
        env["AUTHORIZED_TARGET_PIN"] = str(flow.dir / "absent.pin")
    else:
        pin.chmod(0o644)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env=env)

    _refused_target(result, flow, database_engine, R_E10, message)


def test_r04_an_authorization_id_for_another_target_rejects_the_whole_evidence(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    other, _other_engine = at(R_E10)
    receipt = flow.receipt(R_B8E2, database)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env=flow.pin(other))

    _refused_target(result, flow, database_engine, R_E10, "authorized target")


def test_r04_no_backup_is_read_from_a_database_the_pin_does_not_authorize(flow: _Flow, at) -> None:  # noqa: F811
    database, _engine = at(R_E10)
    other, _other_engine = at(R_E10)

    taken, dump, manifest = flow.backup(R_B8E2, other, env=flow.pin(database))

    assert taken.returncode == 1 and "different database" in taken.stderr
    assert not dump.exists() and not manifest.exists()


def test_r04_a_database_whose_oldest_records_differ_is_refused(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    flow.pin(database)
    _execute(database_engine, "DELETE FROM income WHERE id = (SELECT id FROM income ORDER BY created_at, id LIMIT 1)")

    taken, dump, manifest = flow.backup(R_B8E2, database)

    assert taken.returncode == 1 and "ANCHOR_income differs" in taken.stderr
    assert not dump.exists() and not manifest.exists()


def test_r04_a_server_that_cannot_be_identified_gets_no_pin(plain_login: Dict[str, str], flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _execute(database_engine, "REVOKE EXECUTE ON FUNCTION pg_control_system() FROM PUBLIC")
    pin = flow.dir / "unidentified.pin"

    result = subprocess.run([str(SQL_DIR / "create_target_pin.sh"), database, str(pin)],
                            env=base._libpq_env(database, plain_login["name"], plain_login["password"]),
                            capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)

    assert result.returncode == 1 and "identity could not be read" in result.stderr and not pin.exists()


# ------------------------------------------------------------------ R-05 financial integrity


@pytest.mark.parametrize("name,table,change", [
    ("c002", "income", "amount = amount + 1"),
    ("c002", "income", "received_at = received_at - 1"),
    ("c002", "expenses", "amount = amount + 0.01"),
    ("c002", "expenses", "expense_date = date '2001-01-01'"),
    ("c002", "expenses", "currency = 'USD'"),
    ("c002", "expenses", "title = 'changed'"),
    ("g002c1", "income", "amount = amount + 1"),
    ("g002c2", "expenses", "expense_date = expense_date + 1"),
    ("g002c2", "future_obligations", "amount = amount + 1"),
    ("g002c2", "future_obligations", "first_due_date = first_due_date + 1"),
])
def test_r05_the_postcheck_detects_a_changed_value_of_a_historical_record(at, name: str, table: str, change: str) -> None:  # noqa: F811
    database, database_engine, baseline = _prepared(at, name)
    gate = {"c002": (R_B8E2, "c002_preflight", "c002_postcheck"), "g002c1": (R_E4A8, "g002c1_preflight", "g002c1_postcheck"),
            "g002c2": (R_A3F9, "g002c2_preflight", "g002c2_postcheck")}[name]
    if table == "future_obligations":
        _obligation(database_engine)
        baseline = _run(database, gate[1])["history_baseline"][1]
    _migrate(database, gate[0])
    assert _verdict(_run(database, gate[2], baseline)) == "PASS"
    # updated_at is deliberately left alone: the check may not depend on the application recording the change
    _execute(database_engine, f"UPDATE {table} SET {change} WHERE id = (SELECT id FROM {table} ORDER BY id LIMIT 1)")

    report = _run(database, gate[2], baseline)

    assert _verdict(report) == "STOP" and _failing(report) == [f"historical_values_preserved:{table}"], _failing(report)


def test_r05_the_comparison_does_not_depend_on_the_databases_time_zone_or_date_style(at) -> None:  # noqa: F811
    database, database_engine, baseline = _prepared(at, "c002")
    _migrate(database, R_B8E2)
    _execute(database_engine, f'ALTER DATABASE "{database}" SET timezone = \'Asia/Kolkata\'',
             f'ALTER DATABASE "{database}" SET datestyle = \'German, DMY\'')

    report = _run(database, "c002_postcheck", baseline)

    assert _verdict(report) == "PASS", _failing(report)


@pytest.mark.parametrize("gate,source,tamper,table", [
    (R_B8E2, R_E10, "UPDATE expenses SET amount = amount + 1", "expenses"),
    (R_B8E2, R_E10, "UPDATE expenses SET expense_date = expense_date - 1", "expenses"),
    (R_B8E2, R_E10, "UPDATE income SET amount = 0.01", "income"),
    (R_B8E2, R_E10, f"DELETE FROM income WHERE id = {_row('income')}", "income"),
    (R_B8E2, R_E10, "ALTER TABLE expenses DROP COLUMN title", "expenses"),
    (R_E4A8, R_B8E2, "UPDATE income SET received_at = received_at - 1", "income"),
    (R_A3F9, R_E4A8, "UPDATE expenses SET amount = amount + 1", "expenses"),
])
def test_r05_a_migration_that_changes_an_existing_record_is_rolled_back(
    flow: _Flow, at, gate: str, source: str, tamper: str, table: str,  # noqa: F811
) -> None:
    database, database_engine = at(source)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, gate)
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, source, gate, receipt, tamper=tamper)

    assert result.returncode != 0 and f"VF_MIGRATION_DATA_CHANGED {table}" in result.stderr, result.stderr[-600:]
    assert _revision(database_engine) == source and base._database_fingerprint(database, database_engine) == before


def test_r05_the_runner_reports_a_rolled_back_data_change(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)
    before = base._database_fingerprint(database, database_engine)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={
        "STUB_PAUSE_IN_TXN_DIR": str(flow.dir), "STUB_PATCH_SCRIPT": str(_tamper_script(flow.dir)),
        "STUB_TAMPER_SQL": "UPDATE expenses SET amount = amount + 1"})

    assert result.returncode == 12 and "would have changed existing records" in result.stderr, result.stderr
    assert _revision(database_engine) == R_E10 and base._database_fingerprint(database, database_engine) == before


# ------------------------------------------------------------------ the guarded migration's bounds and URL handling


def test_a_writer_on_any_public_table_stops_the_guarded_upgrade_within_the_lock_timeout(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    held = _Held(database, "LOCK TABLE goals IN ROW EXCLUSIVE MODE")   # not touched by the revision: locked by the guard
    started = time.time()
    try:
        result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt)
    finally:
        held.release()

    assert result.returncode != 0 and "lock timeout" in result.stderr, result.stderr[-600:]
    assert time.time() - started < 40 and _revision(database_engine) == R_E10


def test_the_guarded_upgrade_cancels_a_statement_that_runs_longer_than_one_minute(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    started = time.time()

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, tamper="SELECT pg_sleep(120)")

    assert result.returncode != 0 and "statement timeout" in result.stderr, result.stderr[-600:]
    assert 55 < time.time() - started < 110 and _revision(database_engine) == R_E10


def test_the_guarded_upgrade_bounds_the_whole_transaction_where_the_server_can(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    # Fails the upgrade on PostgreSQL 17+ unless the total bound is in force inside the migration transaction.
    check = ("SELECT 1 / (current_setting('server_version_num')::int < 170000 "
             "OR current_setting('transaction_timeout', true) = '10min')::int")

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, tamper=check)

    assert result.returncode == 0, result.stderr[-600:]
    assert _revision(database_engine) == R_B8E2


def _recovery_block(name: str) -> str:
    runbook = (SQL_DIR.parent / "financial-rules-production-release.md").read_text()
    return re.search(f"<!-- recovery:{name} -->\\n```bash\\n(.*?)\\n```", runbook, re.DOTALL).group(1)


def _linked_rows(database_engine: Engine) -> None:
    """Rows that reference each other, so that a plain data-only load would break on foreign key order."""
    user, category, account, goal = (f"00000000-0000-4000-{group}-000000000001" for group in ("8000", "9001", "9002", "9003"))
    _execute(
        database_engine,
        f"INSERT INTO categories (id, user_id, name) VALUES ('{category}', '{user}', 'synthetic category')",
        f"UPDATE expenses SET category_id = '{category}' WHERE user_id = '{user}'",
        f"INSERT INTO accounts (id, user_id, name, type) VALUES ('{account}', '{user}', 'synthetic account', 'checking')",
        "INSERT INTO account_transactions (id, account_id, user_id, kind, direction, amount, transaction_date, expense_id) "
        f"SELECT gen_random_uuid(), '{account}', user_id, 'expense', 'debit', amount, expense_date, id "
        f"FROM expenses WHERE user_id = '{user}'",
        f"INSERT INTO goals (id, user_id, name, target_amount, priority_rank) VALUES ('{goal}', '{user}', 'synthetic goal', 1000, 1)",
        "INSERT INTO goal_transactions (id, goal_id, user_id, type, amount, currency) "
        f"VALUES (gen_random_uuid(), '{goal}', '{user}', 'opening_balance', 50, 'EUR')",
    )


def test_the_documented_recovery_restores_the_rows_and_keeps_the_schema(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E4A8)
    _seed(database_engine)
    _linked_rows(database_engine)
    taken, dump, _manifest = flow.backup(R_A3F9, database)
    assert taken.returncode == 0, taken.stderr
    _migrate(database, R_A3F9)

    def state() -> list:
        with database_engine.connect() as connection:
            return [connection.execute(text(query)).fetchall() for query in (
                "SELECT count(*), sum(amount) FROM income", "SELECT count(*), sum(amount) FROM expenses",
                "SELECT count(*), sum(amount) FROM account_transactions",
                "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2",
                "SELECT relname, relacl::text FROM pg_class WHERE relnamespace = 'public'::regnamespace ORDER BY 1",
                "SELECT version_num FROM alembic_version")]

    before = state()
    _execute(database_engine, "DELETE FROM expenses WHERE amount > 20", "UPDATE income SET amount = amount * 2")
    assert state() != before
    directory = flow.dir / "recovery"
    directory.mkdir(mode=0o700)
    environment = dict(base._libpq_env(database), DUMP=str(dump))

    def block(name: str) -> subprocess.CompletedProcess:
        return subprocess.run(["bash", "-eu", "-o", "pipefail", "-c", _recovery_block(name)], cwd=directory,
                              env=environment, capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL)

    restored = block("restore")
    assert restored.returncode == 0, restored.stderr[-600:]
    assert state() == before
    checked = block("verify")
    assert checked.returncode == 0 and "DIFFERS" not in checked.stdout, (checked.stdout, checked.stderr)
    _execute(database_engine, "UPDATE income SET amount = amount + 1")
    assert "DIFFERS: public.income" in block("verify").stdout


def test_the_whole_runner_handles_a_percent_encoded_database_url(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)
    url = _url_of(database_engine).render_as_string(hide_password=False) + "?application_name=vf%25gate%20%40three"

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={"DATABASE_URL": url})

    assert result.returncode == 0 and "MIGRATED AND VERIFIED" in result.stdout, (result.stdout, result.stderr)
    assert _revision(database_engine) == R_B8E2 and "vf%25gate" not in result.stdout + result.stderr
