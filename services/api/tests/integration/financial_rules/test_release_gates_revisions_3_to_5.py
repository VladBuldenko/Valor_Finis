"""Release gates for revisions b8e2c5d1f739, e4a8c2d91b36 and a3f9d7c25e84 (migration safety hardening).

Covers the read-only preflight / postcheck scripts (c002_*, g002c1_*, g002c2_*), the history baseline, the extended read-only
wrapper, the guarded runner (exact revision, receipts bound to one gate, lock timeout inside the migration transaction)
and the backup verifier -- all on throwaway *_test databases created from the real Alembic chain, with synthetic rows and
synthetic roles. No hosted database, production database, credential or backup is involved.
"""
import os
import re
import subprocess
import tempfile
import time
from pathlib import Path
from typing import Dict, Generator, List, Optional, Tuple
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from tests.integration.financial_rules import test_release_verification_sql as base
from tests.integration.financial_rules.test_financial_rules_schema_migration import (
    _admin_engine,
    _alembic,
    _create_database,
    _drop_database,
    _revision,
    _url_of,
)
from tests.integration.financial_rules.test_release_verification_sql import (
    GUARDED,
    SQL_DIR,
    _database_fingerprint,
    _direct_guarded_alembic,
    _dump_of,
    _executable_sql,
    _libpq_env,
    _make_evidence,
    _receipt_fields,
    _throwaway_databases,
    _utc,
    _verify,
    _Guarded,
    _clone,
    _template,
    roles,  # noqa: F401  (fixture: three disposable Data API roles plus an application role)
)

R_E10 = "c4d8a2f6e193"
R_B8E2 = "b8e2c5d1f739"
R_E4A8 = "e4a8c2d91b36"
R_A3F9 = "a3f9d7c25e84"

# gate -> parent revision, target revision, scripts, the tables its baseline covers
GATES: Dict[str, Dict[str, object]] = {
    "c002": {"parent": R_E10, "target": R_B8E2, "pre": "c002_preflight", "post": "c002_postcheck",
             "tables": ("income", "expenses")},
    "g002c1": {"parent": R_B8E2, "target": R_E4A8, "pre": "g002c1_preflight", "post": "g002c1_postcheck",
               "tables": ("income", "expenses")},
    "g002c2": {"parent": R_E4A8, "target": R_A3F9, "pre": "g002c2_preflight", "post": "g002c2_postcheck",
               "tables": ("expenses", "future_obligations")},
}
NEW_SCRIPTS = tuple(str(GATES[g][key]) for g in GATES for key in ("pre", "post"))
ALL_REVISIONS = (R_E10, R_B8E2, R_E4A8, R_A3F9)

# The extended runner uses the same helpers as the existing tests: teach them the new gates.
base._PARENT_OF.update({R_B8E2: R_E10, R_E4A8: R_B8E2, R_A3F9: R_E4A8})

pytestmark = pytest.mark.skipif(
    subprocess.run(["which", "psql"], capture_output=True).returncode != 0, reason="psql is not installed",
)


# ------------------------------------------------------------------ infrastructure


@pytest.fixture(scope="module")
def templates() -> Generator[Dict[str, str], None, None]:
    built: Dict[str, str] = {}
    generators = []
    try:
        for revision in ALL_REVISIONS:
            generator = _template(revision)
            built[revision] = next(generator)
            generators.append(generator)
        yield built
    finally:
        for generator in generators:
            try:
                next(generator)
            except StopIteration:
                pass


@pytest.fixture
def at(templates: Dict[str, str]):
    """at(revision) -> (database name, engine) of a fresh clone at that revision; all clones are dropped afterwards."""
    clones: List[Generator[Tuple[str, Engine], None, None]] = []

    def make(revision: str) -> Tuple[str, Engine]:
        generator = _clone(templates[revision])
        clones.append(generator)
        return next(generator)

    yield make
    for generator in clones:
        try:
            next(generator)
        except StopIteration:
            pass


@pytest.fixture
def plain_login() -> Generator[Dict[str, str], None, None]:
    """A synthetic login role that owns nothing. Request it BEFORE `at`: the role must outlive the databases."""
    suffix = uuid4().hex[:8]
    details = {"name": f"vfgate_plain_{suffix}", "password": f"synthetic-{suffix}"}
    admin = _admin_engine()
    try:
        with admin.connect() as connection:
            connection.execute(text(f'CREATE ROLE "{details["name"]}" LOGIN PASSWORD \'{details["password"]}\''))
        yield details
    finally:
        with admin.connect() as connection:
            connection.execute(text(f'DROP ROLE IF EXISTS "{details["name"]}"'))
        admin.dispose()


def _run(database: str, script: str, baseline: str = "", app_role: str = "postgres",
         data_api_roles: str = "anon,authenticated,service_role", require_roles: str = "no",
         user: Optional[str] = None, password: Optional[str] = None) -> Dict[str, Tuple[str, str]]:
    """One gate script exactly as the wrapper runs it (read-only session options), plus the history_baseline variable."""
    environment = _libpq_env(database, user, password)
    environment["PGOPTIONS"] = "-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000"
    result = subprocess.run(
        ["psql", "-X", "-q", "-A", "-t", "-F", "|", "-v", "ON_ERROR_STOP=1",
         "-v", f"expected_db={database}", "-v", f"app_role={app_role}", "-v", f"data_api_roles={data_api_roles}",
         "-v", f"require_roles={require_roles}", "-v", f"history_baseline={baseline}",
         "-f", str(SQL_DIR / f"{script}.sql")],
        env=environment, capture_output=True, text=True, timeout=120, stdin=subprocess.DEVNULL,
    )
    assert result.returncode == 0, result.stderr
    report: Dict[str, Tuple[str, str]] = {}
    for line in result.stdout.splitlines():
        parts = line.split("|")
        if len(parts) >= 4:
            report[parts[0]] = (parts[1], parts[3])
    assert "CLASSIFICATION" in report, result.stdout
    return report


def _verdict(report: Dict[str, Tuple[str, str]]) -> str:
    return report["CLASSIFICATION"][0]


def _failing(report: Dict[str, Tuple[str, str]]) -> List[str]:
    return sorted(name for name, (status, _actual) in report.items() if status == "FAIL")


def _execute(database_engine: Engine, *statements: str) -> None:
    with database_engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement))


def _seed(database_engine: Engine, income: int = 30, expenses: int = 40) -> None:
    """Synthetic historical rows, three users, all older than the baseline cutoff (one minute)."""
    _execute(
        database_engine,
        f"""INSERT INTO income (id, user_id, amount, currency, received_at, source, description, created_at, updated_at)
            SELECT gen_random_uuid(), ('00000000-0000-4000-8000-00000000000' || (1 + g % 3))::uuid, 100 + g, 'EUR',
                   date '2026-01-01' + g, 'salary', 'synthetic income ' || g,
                   now() - interval '3 days' - (g || ' minutes')::interval, now() - interval '3 days'
            FROM generate_series(1, {income}) g""",
        f"""INSERT INTO expenses (id, user_id, title, amount, currency, expense_date, source, created_at, updated_at)
            SELECT gen_random_uuid(), ('00000000-0000-4000-8000-00000000000' || (1 + g % 3))::uuid, 'synthetic expense ' || g,
                   10 + g, 'EUR', date '2026-01-01' + g, 'manual',
                   now() - interval '3 days' - (g || ' minutes')::interval, now() - interval '3 days'
            FROM generate_series(1, {expenses}) g""",
    )


def _count(database_engine: Engine, table: str) -> int:
    with database_engine.connect() as connection:
        return connection.execute(text(f"SELECT count(*) FROM {table}")).scalar_one()


def _migrate(database: str, target: str, command: str = "upgrade") -> None:
    admin = _admin_engine()
    try:
        result = _alembic(admin.url.set(database=database), command, target)
    finally:
        admin.dispose()
    assert result.returncode == 0, result.stderr


def _move(database: str, database_engine: Engine, revision: str) -> None:
    """Moves a (data-free) database to `revision` in whichever direction that is."""
    current = _revision(database_engine)
    if current == revision:
        return
    _migrate(database, revision, "upgrade" if ALL_REVISIONS.index(revision) > ALL_REVISIONS.index(current) else "downgrade")


class _Held:
    """A second session that holds a lock or an open transaction until released."""

    def __init__(self, database: str, *statements: str) -> None:
        self.engine = create_engine(_admin_engine().url.set(database=database))
        self.connection = self.engine.connect()
        self.transaction = self.connection.begin()
        for statement in statements:
            self.connection.execute(text(statement))

    def release(self) -> None:
        self.transaction.rollback()
        self.connection.close()
        self.engine.dispose()


def _gate(name: str) -> Dict[str, object]:
    return GATES[name]


def _prepared(at, name: str, seed: bool = True) -> Tuple[str, Engine, str]:
    """A database at the gate's parent with synthetic rows, plus the baseline its preflight reports."""
    parent = str(_gate(name)["parent"])
    database, database_engine = at(parent)
    if seed:
        _seed(database_engine)
    report = _run(database, str(_gate(name)["pre"]))
    assert _verdict(report) == "PASS", _failing(report)
    return database, database_engine, report["history_baseline"][1]


def _migrated(at, name: str) -> Tuple[str, Engine, str]:
    database, database_engine, baseline = _prepared(at, name)
    _migrate(database, str(_gate(name)["target"]))
    return database, database_engine, baseline


# ------------------------------------------------------------------ preflight


@pytest.mark.parametrize("name", list(GATES))
def test_the_preflight_passes_at_the_expected_parent_and_reports_a_well_formed_baseline(at, name: str) -> None:
    database, _engine, baseline = _prepared(at, name)

    assert re.fullmatch(r"v2;cutoff=\d+(;[a-z_]+=\d+/-?\d+/-?\d+/[0-9a-f]{32}/[0-9a-f]{32})+", baseline), baseline
    for table in _gate(name)["tables"]:
        assert f";{table}=" in baseline
    assert _run(database, str(_gate(name)["pre"]))["history_baseline"][0] == "INFO"


@pytest.mark.parametrize("name", list(GATES))
@pytest.mark.parametrize("revision", ALL_REVISIONS)
def test_the_preflight_stops_at_every_revision_that_is_not_its_exact_parent(at, name: str, revision: str) -> None:
    if revision == _gate(name)["parent"]:
        pytest.skip("that is the expected parent")
    database, _engine = at(revision)

    report = _run(database, str(_gate(name)["pre"]))

    assert _verdict(report) == "STOP"
    assert any(check.startswith("alembic_revision_is_") for check in _failing(report))


@pytest.mark.parametrize("name", list(GATES))
def test_the_preflight_stops_on_an_unexpected_or_duplicated_revision_row(at, name: str) -> None:
    database, database_engine = at(str(_gate(name)["parent"]))
    _execute(database_engine, "INSERT INTO alembic_version (version_num) VALUES ('aaaaaaaaaaaa')")

    report = _run(database, str(_gate(name)["pre"]))

    assert _verdict(report) == "STOP" and "alembic_version_rows" in _failing(report)


@pytest.mark.parametrize("name", list(GATES))
def test_the_preflight_stops_when_the_wrong_database_is_connected(at, name: str) -> None:
    database, _engine = at(str(_gate(name)["parent"]))

    environment = _libpq_env(database)
    result = subprocess.run(
        ["psql", "-X", "-q", "-A", "-t", "-F", "|", "-v", "ON_ERROR_STOP=1", "-v", "expected_db=some_other_test",
         "-v", "app_role=postgres", "-v", "data_api_roles=anon", "-v", "require_roles=no", "-v", "history_baseline=",
         "-f", str(SQL_DIR / f"{_gate(name)['pre']}.sql")],
        env=environment, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL,
    )

    assert result.returncode == 0 and "database_name|FAIL" in result.stdout and "CLASSIFICATION|STOP" in result.stdout


@pytest.mark.parametrize("name", list(GATES))
def test_the_preflight_stops_when_the_gate_is_already_applied(at, name: str) -> None:
    database, _engine = at(str(_gate(name)["target"]))

    report = _run(database, str(_gate(name)["pre"]))

    assert _verdict(report) == "STOP"


PARTIAL_OBJECTS = [
    ("c002", "ALTER TABLE income ADD COLUMN client_request_id uuid"),
    ("c002", "ALTER TABLE expenses ADD COLUMN client_request_fingerprint varchar(64)"),
    ("c002", "CREATE INDEX uq_income_user_id_client_request_id ON income (user_id)"),
    ("c002", "ALTER TABLE expenses ADD CONSTRAINT ck_expenses_client_request_all_or_none CHECK (true)"),
    ("g002c1", "CREATE TABLE future_obligations (id int)"),
    ("g002c1", "CREATE TABLE public.zz_future_obligation_scratch (id int)"),
    ("g002c1", "CREATE SCHEMA other_schema_test; CREATE TABLE other_schema_test.future_obligations (id int)"),
    ("g002c2", "CREATE TABLE future_obligation_expense_links (id int)"),
    ("g002c2", "ALTER TABLE future_obligations ADD CONSTRAINT uq_future_obligations_id_user_id UNIQUE (id, user_id)"),
    ("g002c2", "CREATE TABLE zz_future_obligation_links_scratch (id int)"),
]


@pytest.mark.parametrize("name,statement", PARTIAL_OBJECTS)
def test_the_preflight_stops_on_a_partially_existing_object(at, name: str, statement: str) -> None:
    database, database_engine = at(str(_gate(name)["parent"]))
    _execute(database_engine, *[part for part in statement.split("; ") if part])

    report = _run(database, str(_gate(name)["pre"]))

    assert _verdict(report) == "STOP", report


def test_g002c2_preflight_stops_when_the_expense_owner_key_is_missing(at) -> None:
    database, database_engine = at(R_E4A8)
    # The composite foreign key of revision 5 needs UNIQUE (expenses.id, expenses.user_id): a database without it would
    # abort inside the migration. The preflight must name that reason first.
    _execute(database_engine, "ALTER TABLE expenses DROP CONSTRAINT uq_expenses_id_user_id CASCADE")

    report = _run(database, "g002c2_preflight")

    assert _verdict(report) == "STOP" and "expenses_unique_id_user_id_exists_and_is_valid" in _failing(report)


@pytest.mark.parametrize("name", ["c002", "g002c1"])
def test_the_preflight_stops_when_a_previous_gates_objects_are_missing(at, name: str) -> None:
    database, database_engine = at(str(_gate(name)["parent"]))
    _execute(database_engine, "ALTER TABLE income RENAME TO income_renamed_test")

    report = _run(database, str(_gate(name)["pre"]))

    assert _verdict(report) == "STOP"


@pytest.mark.parametrize("name", ["c002", "g002c2"])
def test_the_preflight_stops_when_the_runner_does_not_own_the_tables(plain_login: Dict[str, str], at, name: str) -> None:
    database, database_engine = at(str(_gate(name)["parent"]))
    _execute(database_engine, f'GRANT SELECT ON ALL TABLES IN SCHEMA public TO "{plain_login["name"]}"',
             f'GRANT CONNECT ON DATABASE "{database}" TO "{plain_login["name"]}"')

    report = _run(database, str(_gate(name)["pre"]), user=plain_login["name"], password=plain_login["password"])

    assert _verdict(report) == "STOP"
    assert any(check.startswith("runner_owns_") or check == "runner_may_reference_expenses_and_future_obligations"
               or check == "runner_can_see_all_sessions" for check in _failing(report)), _failing(report)


@pytest.mark.parametrize("name,table", [("c002", "income"), ("c002", "expenses"), ("g002c2", "expenses"),
                                        ("g002c2", "future_obligations")])
def test_the_preflight_stops_while_a_conflicting_lock_is_held_on_a_gate_table(at, name: str, table: str) -> None:
    database, _engine = at(str(_gate(name)["parent"]))
    held = _Held(database, f"LOCK TABLE {table} IN ROW EXCLUSIVE MODE")
    try:
        report = _run(database, str(_gate(name)["pre"]))
    finally:
        held.release()

    assert _verdict(report) == "STOP" and "locks_on_gate_tables_that_conflict_with_the_migration" in _failing(report)


@pytest.mark.parametrize("name", list(GATES))
def test_the_preflight_stops_on_an_idle_in_transaction_session(at, name: str) -> None:
    database, _engine = at(str(_gate(name)["parent"]))
    held = _Held(database, "SELECT 1")
    try:
        report = _run(database, str(_gate(name)["pre"]))
    finally:
        held.release()

    assert _verdict(report) == "STOP" and "sessions_idle_in_transaction" in _failing(report)


@pytest.mark.parametrize("name", list(GATES))
def test_the_preflight_requires_the_data_api_roles_when_asked_and_is_never_vacuous(at, name: str) -> None:
    database, _engine = at(str(_gate(name)["parent"]))

    report = _run(database, str(_gate(name)["pre"]), data_api_roles="no_such_role_a,no_such_role_b", require_roles="yes")

    assert _verdict(report) == "STOP" and "data_api_roles_present" in _failing(report)


@pytest.mark.parametrize("name,table", [("c002", "income"), ("c002", "expenses"), ("g002c2", "future_obligations")])
def test_the_preflight_stops_when_a_data_api_role_already_has_access_to_a_gate_table(
    roles: Dict[str, str], at, name: str, table: str,
) -> None:
    database, database_engine = at(str(_gate(name)["parent"]))
    _execute(database_engine, f'GRANT SELECT ON {table} TO "{roles["anon"]}"')

    report = _run(database, str(_gate(name)["pre"]), data_api_roles=",".join((roles["anon"], roles["authenticated"], roles["service"])),
                  require_roles="yes")

    assert _verdict(report) == "STOP" and "no_effective_data_api_access_on_gate_tables" in _failing(report)


# ------------------------------------------------------------------ postcheck


@pytest.mark.parametrize("name", list(GATES))
def test_the_postcheck_passes_after_the_real_migration_with_the_preflight_baseline(at, name: str) -> None:
    database, _engine, baseline = _migrated(at, name)

    report = _run(database, str(_gate(name)["post"]), baseline)

    assert _verdict(report) == "PASS", _failing(report)
    for table in _gate(name)["tables"]:
        assert report[f"historical_rows_preserved:{table}"][0] == "OK"
        assert report[f"existing_columns_unchanged:{table}"][0] == "OK"
        assert report[f"owner_acl_and_rls_unchanged:{table}"][0] == "OK"
    assert report["history_baseline_well_formed"][0] == "OK"


@pytest.mark.parametrize("name", list(GATES))
def test_a_bare_postcheck_without_a_baseline_still_verifies_the_schema_and_reports_the_comparison_as_info(
    at, name: str,
) -> None:
    database, _engine, _baseline = _migrated(at, name)

    report = _run(database, str(_gate(name)["post"]))

    assert _verdict(report) == "PASS"
    assert report["history_baseline_well_formed"][0] == "INFO"
    for table in _gate(name)["tables"]:
        assert report[f"historical_rows_preserved:{table}"][0] == "INFO"


@pytest.mark.parametrize("name", list(GATES))
def test_the_postcheck_stops_before_the_migration(at, name: str) -> None:
    database, _engine, baseline = _prepared(at, name)

    report = _run(database, str(_gate(name)["post"]), baseline)

    assert _verdict(report) == "STOP"
    assert any(check.startswith("alembic_revision_is_") for check in _failing(report))


@pytest.mark.parametrize("name", list(GATES))
def test_the_postcheck_stops_on_a_malformed_baseline(at, name: str) -> None:
    database, _engine, _baseline = _migrated(at, name)

    report = _run(database, str(_gate(name)["post"]), "v2;cutoff=1;income=not-a-digest")

    assert _verdict(report) == "STOP" and "history_baseline_well_formed" in _failing(report)


def test_the_older_gates_postchecks_stay_valid_after_the_later_gates(at) -> None:
    database, _engine, _baseline = _migrated(at, "g002c2")   # the database is now at head

    assert _verdict(_run(database, "e9a_postcheck")) == "PASS"
    assert _verdict(_run(database, "e10_postcheck")) == "PASS"
    assert _verdict(_run(database, "c002_postcheck")) == "PASS"
    assert _verdict(_run(database, "g002c1_postcheck")) == "PASS"


@pytest.mark.parametrize("name,statement,expected_failure", [
    ("c002", "ALTER TABLE income DROP CONSTRAINT ck_income_client_request_all_or_none", "income_new_constraints_validated"),
    ("c002", "ALTER TABLE expenses DROP CONSTRAINT uq_expenses_user_id_client_request_id", "expenses_new_constraints_validated"),
    ("c002", "ALTER TABLE income DROP CONSTRAINT ck_income_client_request_all_or_none; "
             "ALTER TABLE income ADD CONSTRAINT ck_income_client_request_all_or_none "
             "CHECK ((client_request_id IS NULL) = (client_request_fingerprint IS NULL)) NOT VALID",
     "income_new_constraints_validated"),
    ("c002", "ALTER TABLE expenses DROP COLUMN client_request_fingerprint", "expenses_new_columns_types_nullability_defaults"),
    ("c002", "ALTER TABLE income ALTER COLUMN client_request_fingerprint TYPE varchar(80)",
     "income_new_columns_types_nullability_defaults"),
    ("c002", "ALTER TABLE expenses ALTER COLUMN client_request_id SET DEFAULT gen_random_uuid()",
     "expenses_new_columns_types_nullability_defaults"),
    ("g002c1", "ALTER TABLE future_obligations DROP CONSTRAINT ck_future_obligations_status_valid",
     "constraints_pk_unique_and_ten_checks_all_validated_no_foreign_keys"),
    ("g002c1", "ALTER TABLE future_obligations ADD CONSTRAINT zz_extra_check CHECK (true)",
     "constraints_pk_unique_and_ten_checks_all_validated_no_foreign_keys"),
    ("g002c1", "DROP INDEX ix_future_obligations_user_id_status", "indexes_pk_unique_and_status_all_valid"),
    ("g002c1", "ALTER TABLE future_obligations ADD COLUMN zz_extra int", "exactly_fourteen_columns_with_types_nullability_defaults"),
    ("g002c2", "ALTER TABLE future_obligation_expense_links DROP CONSTRAINT fk_future_obligation_links_expense_owner",
     "links_constraints_pk_two_composite_restrict_foreign_keys_two_unique_one_check_all_validated"),
    ("g002c2", "ALTER TABLE future_obligation_expense_links DROP CONSTRAINT fk_future_obligation_links_expense_owner; "
              "ALTER TABLE future_obligation_expense_links ADD CONSTRAINT fk_future_obligation_links_expense_owner "
              "FOREIGN KEY (expense_id, user_id) REFERENCES expenses (id, user_id) ON DELETE CASCADE",
     "links_constraints_pk_two_composite_restrict_foreign_keys_two_unique_one_check_all_validated"),
    ("g002c2", "ALTER TABLE future_obligation_expense_links DROP CONSTRAINT uq_future_obligation_links_expense_id",
     "links_constraints_pk_two_composite_restrict_foreign_keys_two_unique_one_check_all_validated"),
    ("g002c2", "DROP INDEX ix_future_obligation_links_user_id_due_date", "links_indexes_all_valid"),
    ("g002c2", "ALTER TABLE future_obligation_expense_links DROP CONSTRAINT fk_future_obligation_links_obligation_owner; "
              "ALTER TABLE future_obligations DROP CONSTRAINT uq_future_obligations_id_user_id",
     "obligation_owner_unique_key_exists_and_is_valid"),
])
def test_the_postcheck_detects_schema_drift(at, name: str, statement: str, expected_failure: str) -> None:
    database, database_engine, baseline = _migrated(at, name)
    _execute(database_engine, *[part for part in statement.split("; ") if part])

    report = _run(database, str(_gate(name)["post"]), baseline)

    assert _verdict(report) == "STOP" and expected_failure in _failing(report), _failing(report)


def test_the_postcheck_detects_a_row_that_breaks_the_all_or_none_rule(at) -> None:
    database, database_engine, baseline = _migrated(at, "c002")
    _execute(
        database_engine,
        "ALTER TABLE income DROP CONSTRAINT ck_income_client_request_all_or_none",
        "UPDATE income SET client_request_id = gen_random_uuid() WHERE id = (SELECT id FROM income LIMIT 1)",
    )

    report = _run(database, "c002_postcheck", baseline)

    assert _verdict(report) == "STOP"
    assert "every_row_satisfies_the_all_or_none_rule" in _failing(report)


@pytest.mark.parametrize("name,table", [("c002", "income"), ("c002", "expenses"), ("g002c2", "expenses"),
                                        ("g002c2", "future_obligations")])
def test_the_postcheck_detects_a_lost_historical_row(at, name: str, table: str) -> None:
    database, database_engine, baseline = _prepared(at, name)
    if table == "future_obligations":
        _execute(database_engine, "INSERT INTO future_obligations (id, user_id, name, schedule, amount, currency, first_due_date, "
                                  "created_at, updated_at) VALUES (gen_random_uuid(), gen_random_uuid(), 'synthetic', 'one_time', "
                                  "10, 'EUR', date '2026-06-01', now() - interval '3 days', now() - interval '3 days')")
        report = _run(database, str(_gate(name)["pre"]))
        baseline = report["history_baseline"][1]
    _migrate(database, str(_gate(name)["target"]))
    _execute(database_engine, f"DELETE FROM {table} WHERE id = (SELECT id FROM {table} ORDER BY id LIMIT 1)")

    report = _run(database, str(_gate(name)["post"]), baseline)

    assert _verdict(report) == "STOP" and f"historical_rows_preserved:{table}" in _failing(report)


def test_the_postcheck_ignores_rows_created_after_the_preflight(at) -> None:
    database, database_engine, baseline = _prepared(at, "c002")
    _migrate(database, R_B8E2)
    # A user keeps working while the gate runs: a new record is legitimate. (An edit or delete of an OLD record cannot be
    # told apart from damage here, so it stops: see the R-05 tests and the runbook's limitation.)
    _execute(
        database_engine,
        "INSERT INTO expenses (id, user_id, title, amount, currency, expense_date, source) "
        "VALUES (gen_random_uuid(), gen_random_uuid(), 'created after the preflight', 5, 'EUR', date '2026-12-01', 'manual')",
    )

    report = _run(database, "c002_postcheck", baseline)

    assert _verdict(report) == "PASS", _failing(report)


@pytest.mark.parametrize("statement,expected_failure", [
    ("GRANT SELECT ON income TO {plain}", "owner_acl_and_rls_unchanged:income"),
    ("ALTER TABLE income ENABLE ROW LEVEL SECURITY", "owner_acl_and_rls_unchanged:income"),
    ("GRANT SELECT (description) ON expenses TO {plain}", "owner_acl_and_rls_unchanged:expenses"),
    ("ALTER TABLE expenses ADD COLUMN zz_extra int", "existing_columns_unchanged:expenses"),
    ("ALTER TABLE income ALTER COLUMN description TYPE varchar(300)", "existing_columns_unchanged:income"),
])
def test_the_postcheck_detects_a_change_of_owner_acl_rls_or_pre_existing_columns(
    plain_login: Dict[str, str], at, statement: str, expected_failure: str,
) -> None:
    database, database_engine, baseline = _prepared(at, "c002")
    _migrate(database, R_B8E2)
    _execute(database_engine, statement.format(plain=f'"{plain_login["name"]}"'))

    report = _run(database, "c002_postcheck", baseline)

    assert _verdict(report) == "STOP" and expected_failure in _failing(report), _failing(report)


@pytest.mark.parametrize("name,table,column_grant", [
    ("c002", "income", "GRANT SELECT (client_request_id) ON income TO {role}"),
    ("c002", "expenses", "GRANT SELECT ON expenses TO {role}"),
    ("g002c1", "future_obligations", "GRANT SELECT ON future_obligations TO {role}"),
    ("g002c1", "future_obligations", "GRANT INSERT (name) ON future_obligations TO {role}"),
    ("g002c2", "future_obligation_expense_links", "GRANT SELECT ON future_obligation_expense_links TO {role}"),
    ("g002c2", "future_obligation_expense_links", "GRANT UPDATE (due_date) ON future_obligation_expense_links TO {role}"),
])
def test_the_postcheck_detects_effective_data_api_access_on_the_new_objects(
    roles: Dict[str, str], at, name: str, table: str, column_grant: str,
) -> None:
    database, database_engine, baseline = _migrated(at, name)
    _execute(database_engine, column_grant.format(role=f'"{roles["authenticated"]}"'))

    report = _run(database, str(_gate(name)["post"]), baseline,
                  data_api_roles=",".join((roles["anon"], roles["authenticated"], roles["service"])), require_roles="yes")

    assert _verdict(report) == "STOP" and "no_effective_data_api_access_on_gate_tables" in _failing(report)


@pytest.mark.parametrize("name,exposure", [
    ("g002c1", "GRANT SELECT ON future_obligations TO PUBLIC"),
    ("g002c2", "GRANT SELECT ON future_obligation_expense_links TO PUBLIC"),
    ("c002", "GRANT SELECT ON income TO PUBLIC"),
])
def test_the_postcheck_detects_public_access(roles: Dict[str, str], at, name: str, exposure: str) -> None:
    database, database_engine, baseline = _migrated(at, name)
    _execute(database_engine, exposure)

    report = _run(database, str(_gate(name)["post"]), baseline,
                  data_api_roles=",".join((roles["anon"], roles["authenticated"], roles["service"])), require_roles="yes")

    assert _verdict(report) == "STOP" and "no_public_access_on_gate_tables" in _failing(report)


@pytest.mark.parametrize("name", list(GATES))
def test_the_postcheck_is_never_vacuous_when_the_data_api_roles_are_missing(at, name: str) -> None:
    database, _engine, baseline = _migrated(at, name)

    report = _run(database, str(_gate(name)["post"]), baseline, data_api_roles="no_such_role_a,no_such_role_b", require_roles="yes")

    assert _verdict(report) == "STOP" and "data_api_roles_resolved" in _failing(report)


@pytest.mark.parametrize("name", list(GATES))
def test_the_postcheck_requires_the_application_role_to_have_access(roles: Dict[str, str], at, name: str) -> None:
    database, _engine, baseline = _migrated(at, name)

    report = _run(database, str(_gate(name)["post"]), baseline, app_role=roles["viewer"])

    assert _verdict(report) == "STOP"
    assert any(check.startswith("application_role_can") for check in _failing(report)), _failing(report)


@pytest.mark.parametrize("name,statement", [
    ("g002c1", "ALTER TABLE future_obligations OWNER TO {anon}"),
    ("g002c2", "ALTER TABLE future_obligation_expense_links OWNER TO {anon}"),
])
def test_the_postcheck_detects_a_data_api_role_that_owns_a_new_table(roles: Dict[str, str], at, name: str, statement: str) -> None:
    database, database_engine, baseline = _migrated(at, name)
    # A non-superuser test role (the hosted setup) may only hand ownership to a role it can SET ROLE to.
    _execute(database_engine, f'GRANT "{roles["anon"]}" TO CURRENT_USER', f'GRANT CREATE ON SCHEMA public TO "{roles["anon"]}"',
             statement.format(anon=f'"{roles["anon"]}"'))

    report = _run(database, str(_gate(name)["post"]), baseline,
                  data_api_roles=",".join((roles["anon"], roles["authenticated"], roles["service"])), require_roles="yes")

    assert _verdict(report) == "STOP" and "owner_is_not_a_data_api_role" in _failing(report)


# ------------------------------------------------------------------ the scripts are read-only


WRITE_KEYWORDS = base.WRITE_KEYWORDS


@pytest.mark.parametrize("script", NEW_SCRIPTS)
def test_the_new_scripts_contain_no_write_statement_and_are_a_single_rolled_back_read_only_transaction(script: str) -> None:
    executable = _executable_sql(script)

    assert not WRITE_KEYWORDS.search(executable), script
    assert executable.count("BEGIN READ ONLY") == 1 and executable.rstrip().endswith("ROLLBACK;")
    assert "COMMIT" not in executable.upper()


@pytest.mark.parametrize("script", NEW_SCRIPTS)
def test_the_new_scripts_set_bounded_timeouts(script: str) -> None:
    source = (SQL_DIR / f"{script}.sql").read_text()

    for setting in ("statement_timeout", "lock_timeout", "idle_in_transaction_session_timeout"):
        assert re.search(rf"SET LOCAL {setting} = '\d+s';", source), (script, setting)


@pytest.mark.parametrize("name", list(GATES))
def test_running_the_scripts_changes_neither_schema_nor_rows_nor_locks(at, name: str) -> None:
    database, database_engine, baseline = _migrated(at, name)
    before = _database_fingerprint(database, database_engine)

    _run(database, str(_gate(name)["pre"]))
    _run(database, str(_gate(name)["post"]), baseline)

    assert _database_fingerprint(database, database_engine) == before
    with database_engine.connect() as connection:
        assert connection.execute(text("SELECT count(*) FROM pg_locks WHERE NOT granted")).scalar_one() == 0


# ------------------------------------------------------------------ the wrapper


def _wrapper(check: str, database: str, extra: Optional[Dict[str, Optional[str]]] = None,
             args: Optional[Tuple[str, ...]] = None) -> subprocess.CompletedProcess:
    environment = _libpq_env(database)
    environment.update({"REQUIRE_DATA_API_ROLES": "no"})
    for key, value in (extra or {}).items():
        if value is None:
            environment.pop(key, None)
        else:
            environment[key] = value
    return subprocess.run([str(SQL_DIR / "run_readonly_check.sh"), *(args or (check, database))], env=environment,
                          capture_output=True, text=True, timeout=120, stdin=subprocess.DEVNULL)


@pytest.mark.parametrize("name", list(GATES))
def test_the_wrapper_runs_every_new_check_and_reports_the_baseline_row(at, name: str) -> None:
    database, _engine, baseline = _migrated(at, name)

    post = _wrapper(str(_gate(name)["post"]), database, {"HISTORY_BASELINE": baseline})

    assert post.returncode == 0 and f"RESULT: PASS ({_gate(name)['post']})" in post.stdout, (post.stdout, post.stderr)
    assert "historical_rows_preserved" in post.stdout


def test_the_wrapper_prints_the_baseline_row_of_a_preflight(at) -> None:
    database, _engine = at(R_E10)

    result = _wrapper("c002_preflight", database)

    assert result.returncode == 0 and re.search(r"^ history_baseline +\| INFO +\| -\s+\| v2;cutoff=\d+;", result.stdout, re.M)


@pytest.mark.parametrize("baseline,check", [
    ("not-a-baseline", "c002_postcheck"),
    ("v2;cutoff=1;income=1/1/1/abc/def", "c002_postcheck"),
    ("v2;cutoff=1;income=1/1/1/" + "a" * 32 + "/" + "b" * 32, "c002_preflight"),                    # a preflight takes none
    ("v2;cutoff=1;income=1/1/1/" + "a" * 32 + "/" + "b" * 32 + "'; DROP TABLE income; --", "c002_postcheck"),
    ("v1;cutoff=1;income=1/1/" + "a" * 32 + "/" + "b" * 32, "c002_postcheck"),                       # the format without values
])
def test_the_wrapper_refuses_a_malformed_baseline_or_one_given_to_a_preflight(at, baseline: str, check: str) -> None:
    database, _engine = at(R_B8E2)

    result = _wrapper(check, database, {"HISTORY_BASELINE": baseline})

    assert result.returncode == 64 and "REFUSED" in result.stderr


def test_the_wrapper_refuses_a_check_it_does_not_know(at) -> None:
    database, _engine = at(R_E10)

    assert _wrapper("c003_preflight", database).returncode == 64


# ------------------------------------------------------------------ the guarded runner


class _Gates(_Guarded):
    """The existing runner harness, taught to build a receipt for the three new gates."""

    def environment(self, args, pg_database, url_engine, env=None, evidence=None, evidence_dump_from=None):
        environment = super().environment(args, pg_database, url_engine, env, evidence, evidence_dump_from)
        if len(args) == 2 and args[0] in (R_B8E2, R_E4A8, R_A3F9) and not (env or {}).get("BACKUP_EVIDENCE_FILE"):
            environment["BACKUP_EVIDENCE_FILE"] = str(_make_evidence(
                self.dir, evidence_dump_from or pg_database, args[0], args[1], pin_database=pg_database, **(evidence or {})))
        return environment


@pytest.fixture
def gates(tmp_path: Path) -> _Gates:
    return _Gates(tmp_path)


def _stopped(result: subprocess.CompletedProcess, gates: _Gates, database: str, database_engine: Engine,
             revision: str, before: str) -> None:
    assert result.returncode == 11, (result.returncode, result.stdout, result.stderr)
    assert gates.upgrade_calls() == []
    assert _revision(database_engine) == revision and _database_fingerprint(database, database_engine) == before
    assert "postgresql://" not in result.stdout + result.stderr


def test_the_runner_applies_revisions_3_4_and_5_in_order_each_with_its_own_receipt_and_preserves_the_history(
    gates: _Gates, at,
) -> None:
    database, database_engine = at(R_E10)
    _seed(database_engine, income=25, expenses=35)
    counts = (_count(database_engine, "income"), _count(database_engine, "expenses"))

    for revision in (R_B8E2, R_E4A8, R_A3F9):
        result = gates.run((revision, database), database, database_engine)
        assert result.returncode == 0, (revision, result.stdout, result.stderr)
        assert _revision(database_engine) == revision and "MIGRATED AND VERIFIED" in result.stdout
        assert "history_baseline" in result.stdout

    assert (_count(database_engine, "income"), _count(database_engine, "expenses")) == counts
    calls = gates.upgrade_calls()
    assert [call.rsplit(" ", 1)[1] for call in calls] == [R_B8E2, R_E4A8, R_A3F9]
    assert not any("head" in call for call in calls)
    # The deployed code can read the migrated schema: the failing endpoints of a database that was missing these revisions.
    with database_engine.connect() as connection:
        assert connection.execute(text("SELECT count(client_request_id) FROM expenses")).scalar_one() == 0
        assert connection.execute(text("SELECT count(*) FROM future_obligations")).scalar_one() == 0


@pytest.mark.parametrize("revision,database_revision", [
    (R_E4A8, R_E10), (R_A3F9, R_B8E2), (R_B8E2, R_E4A8), (R_B8E2, R_A3F9), (R_A3F9, R_A3F9),
])
def test_the_runner_stops_before_any_migration_when_the_database_is_not_at_the_exact_parent(
    gates: _Gates, at, revision: str, database_revision: str,
) -> None:
    # A VALID backup of this very database was taken at the gate's source revision; the database has since moved to a
    # different revision. Only the `alembic current` guard can (and must) stop this run.
    parent = str(base._PARENT_OF[revision])
    database, database_engine = at(parent)
    receipt = _make_evidence(gates.dir, database, revision, database)
    _move(database, database_engine, database_revision)
    before = _database_fingerprint(database, database_engine)

    result = gates.run((revision, database), database, database_engine, env={"BACKUP_EVIDENCE_FILE": str(receipt)})

    _stopped(result, gates, database, database_engine, database_revision, before)
    assert "alembic current" in result.stderr


def test_the_runner_refuses_a_receipt_that_belongs_to_another_gate(gates: _Gates, at) -> None:
    database, database_engine = at(R_E10)
    before = _database_fingerprint(database, database_engine)

    result = gates.run((R_B8E2, database), database, database_engine, evidence={"GATE_TARGET": R_E4A8})

    _stopped(result, gates, database, database_engine, R_E10, before)
    assert "not bound to this target" in result.stderr


def test_the_runner_refuses_a_receipt_older_than_24_hours(gates: _Gates, at) -> None:
    database, database_engine = at(R_E10)
    before = _database_fingerprint(database, database_engine)

    result = gates.run((R_B8E2, database), database, database_engine,
                       evidence={"SNAPSHOT_AT_UTC": _utc(90000), "RESTORE_VERIFIED_AT_UTC": _utc(89000)})

    _stopped(result, gates, database, database_engine, R_E10, before)
    assert "older than 24 hours" in result.stderr


@pytest.mark.parametrize("revision,dump_revision", [(R_E4A8, R_E10), (R_A3F9, R_B8E2), (R_B8E2, R_E4A8)])
def test_the_runner_refuses_a_backup_taken_at_another_revision(gates: _Gates, at, revision: str, dump_revision: str) -> None:
    parent = str(base._PARENT_OF[revision])
    database, database_engine = at(dump_revision)
    # The dump is of THIS database but of another revision; the receipt claims the gate's source revision.
    receipt = _make_evidence(gates.dir, database, revision, database)
    _move(database, database_engine, parent)
    before = _database_fingerprint(database, database_engine)

    result = gates.run((revision, database), database, database_engine, env={"BACKUP_EVIDENCE_FILE": str(receipt)})

    _stopped(result, gates, database, database_engine, parent, before)
    assert "backup evidence rejected" in result.stderr


def test_the_runner_refuses_a_dump_that_lacks_a_required_table(gates: _Gates, at) -> None:
    database, database_engine = at(R_E4A8)
    _execute(database_engine, "DROP TABLE future_obligations CASCADE")   # still stamped e4a8: only the dump content can tell
    before = _database_fingerprint(database, database_engine)

    result = gates.run((R_A3F9, database), database, database_engine)

    _stopped(result, gates, database, database_engine, R_E4A8, before)
    assert "backup evidence rejected" in result.stderr and "required tables" in result.stderr


@pytest.mark.parametrize("revision,table", [(R_B8E2, "income"), (R_B8E2, "expenses"), (R_A3F9, "expenses")])
def test_the_runner_stops_before_any_migration_while_a_conflicting_lock_is_held(
    gates: _Gates, at, revision: str, table: str,
) -> None:
    database, database_engine = at(str(base._PARENT_OF[revision]))
    before = _database_fingerprint(database, database_engine)
    held = _Held(database, f"LOCK TABLE {table} IN ROW EXCLUSIVE MODE")
    try:
        result = gates.run((revision, database), database, database_engine)
    finally:
        held.release()

    _stopped(result, gates, database, database_engine, str(base._PARENT_OF[revision]), before)


@pytest.mark.parametrize("revision", [R_B8E2, R_E4A8, R_A3F9])
def test_a_failing_upgrade_exits_12_and_leaves_the_database_unchanged(gates: _Gates, at, revision: str) -> None:
    database, database_engine = at(str(base._PARENT_OF[revision]))
    before = _database_fingerprint(database, database_engine)

    result = gates.run((revision, database), database, database_engine, env={"STUB_FAIL_UPGRADE": "1"})

    assert result.returncode == 12, (result.stdout, result.stderr)
    assert _revision(database_engine) == str(base._PARENT_OF[revision])
    assert _database_fingerprint(database, database_engine) == before


def test_the_runner_still_refuses_every_other_revision_and_head(gates: _Gates, at) -> None:
    database, database_engine = at(R_E10)

    for target in ("head", "9a09da6421ec", "0123456789ab"):
        result = gates.run((target, database), database, database_engine)
        assert result.returncode == 64, (target, result.stderr)
    assert gates.upgrade_calls() == []


def test_the_runner_source_validates_the_baseline_before_the_upgrade_and_never_uses_head() -> None:
    source = GUARDED.read_text()
    upgrade = source.index('alembic upgrade "$TARGET"')

    assert source.index("did not report a well-formed history baseline") < upgrade
    assert source.index('HISTORY_BASELINE="$(printf') < upgrade
    assert "upgrade head" not in source and source.count('"$PY" -m alembic upgrade') == 1
    for revision in (R_B8E2, R_E4A8, R_A3F9):
        assert f"{revision})" in source


# ------------------------------------------------------------------ the lock timeout inside the migration transaction


@pytest.mark.parametrize("revision,table", [(R_B8E2, "income"), (R_B8E2, "expenses")])
def test_a_busy_table_fails_the_guarded_upgrade_within_the_lock_timeout_and_commits_nothing(at, revision: str, table: str) -> None:
    database, database_engine = at(str(base._PARENT_OF[revision]))
    _seed(database_engine, income=5, expenses=5)
    before = _database_fingerprint(database, database_engine)
    scratch = tempfile.TemporaryDirectory()
    handoff = base._guarded_handoff(Path(scratch.name), database, base._make_evidence(Path(scratch.name), database, revision, database))
    held = _Held(database, f"LOCK TABLE {table} IN ACCESS SHARE MODE")   # conflicts with the migration's ACCESS EXCLUSIVE
    started = time.time()
    try:
        # No PGOPTIONS: the bound must come from env.py, not from the endpoint (a pooler can drop startup options).
        environment = {key: value for key, value in os.environ.items() if key != "PGOPTIONS"}
        environment.update({"DATABASE_URL": _url_of(database_engine).render_as_string(hide_password=False),
                            "VF_GUARDED_MIGRATION_FROM": str(base._PARENT_OF[revision]), **handoff})
        result = subprocess.run([base.sys.executable, "-m", "alembic", "upgrade", revision], cwd=str(base.API_DIR), env=environment,
                                capture_output=True, text=True, timeout=60)
    finally:
        held.release()
        scratch.cleanup()
    elapsed = time.time() - started

    assert result.returncode != 0 and re.search(r"lock timeout|canceling statement due to lock", result.stderr, re.I), result.stderr[-400:]
    assert elapsed < 30, elapsed
    assert _revision(database_engine) == str(base._PARENT_OF[revision])
    assert _database_fingerprint(database, database_engine) == before


def test_without_the_guard_variable_the_upgrade_is_unchanged_by_the_timeout_hardening(at) -> None:
    database, database_engine = at(R_E10)

    result = _alembic(_url_of(database_engine), "upgrade", R_B8E2)

    assert result.returncode == 0, result.stderr
    assert _revision(database_engine) == R_B8E2


# ------------------------------------------------------------------ backup and restore (local, disposable)


def _verified_receipt(directory: Path, database: str, gate: str) -> Tuple[subprocess.CompletedProcess, Path]:
    dump = _dump_of(directory, database)
    receipt = directory / f"receipt-{gate}.env"
    return _verify(directory, dump, gate, database, receipt), receipt


@pytest.mark.parametrize("gate", [R_B8E2, R_E4A8, R_A3F9])
def test_the_verifier_restores_only_into_a_throwaway_and_its_receipt_is_bound_to_the_gate(gates: _Gates, at, gate: str) -> None:
    database, database_engine = at(str(base._PARENT_OF[gate]))
    _seed(database_engine, income=10, expenses=10)
    leftovers = _throwaway_databases()

    verified, receipt = _verified_receipt(gates.dir, database, gate)

    assert verified.returncode == 0, (verified.stdout, verified.stderr)
    fields = _receipt_fields(receipt)
    assert fields["GATE_TARGET"] == gate and fields["SOURCE_REVISION"] == base._PARENT_OF[gate]
    assert fields["RESTORE_PREFLIGHT"] == "PASS" and re.fullmatch(r"vf_restore_\d+_\d+_test", fields["RESTORE_DATABASE"])
    assert fields["RESTORE_DATABASE"] != database and _throwaway_databases() == leftovers
    # The production database (here: the source database) was only read: still at its revision, rows intact.
    assert _revision(database_engine) == base._PARENT_OF[gate] and _count(database_engine, "income") == 10

    result = gates.run((gate, database), database, database_engine, env={"BACKUP_EVIDENCE_FILE": str(receipt)})
    assert result.returncode == 0, (result.stdout, result.stderr)
    assert _revision(database_engine) == gate


def test_a_receipt_verified_for_one_gate_is_refused_by_the_runner_for_another(gates: _Gates, at) -> None:
    database, database_engine = at(R_E10)
    verified, receipt = _verified_receipt(gates.dir, database, R_B8E2)
    assert verified.returncode == 0, (verified.stdout, verified.stderr)
    before = _database_fingerprint(database, database_engine)

    result = gates.run((R_E4A8, database), database, database_engine, env={"BACKUP_EVIDENCE_FILE": str(receipt)})

    _stopped(result, gates, database, database_engine, R_E10, before)


@pytest.mark.parametrize("gate,source_revision", [(R_B8E2, R_B8E2), (R_E4A8, R_E10), (R_A3F9, R_B8E2)])
def test_the_verifier_rejects_a_dump_at_the_wrong_source_revision_and_writes_no_receipt(
    gates: _Gates, at, gate: str, source_revision: str,
) -> None:
    database, _engine = at(source_revision)
    leftovers = _throwaway_databases()

    verified, receipt = _verified_receipt(gates.dir, database, gate)

    # Either guard may fire first (the required-table check precedes the revision check); both must refuse.
    assert verified.returncode == 1 and re.search(r"different alembic revision|required tables", verified.stderr), verified.stderr
    assert not receipt.exists() and _throwaway_databases() == leftovers


def test_the_verifier_rejects_a_dump_that_lacks_a_required_table(gates: _Gates, at) -> None:
    database, database_engine = at(R_E4A8)
    _execute(database_engine, "DROP TABLE future_obligations CASCADE")

    verified, receipt = _verified_receipt(gates.dir, database, R_A3F9)

    assert verified.returncode == 1 and not receipt.exists()


def test_the_verifier_fails_when_the_restored_copy_does_not_pass_the_gates_preflight(gates: _Gates, at) -> None:
    database, database_engine = at(R_E4A8)
    _execute(database_engine, "CREATE TABLE future_obligation_expense_links (id int)")   # a partial object of the gate
    leftovers = _throwaway_databases()

    verified, receipt = _verified_receipt(gates.dir, database, R_A3F9)

    assert verified.returncode == 1 and "did not PASS" in verified.stderr
    assert not receipt.exists() and _throwaway_databases() == leftovers


def test_the_verifier_and_the_runner_document_that_the_public_schema_backup_does_not_cover_auth() -> None:
    text_of_verifier = (SQL_DIR / "verify_backup_restore.sh").read_text()

    assert "--schema=public" in text_of_verifier and "auth" in text_of_verifier and "NOT contain Supabase-managed services" in text_of_verifier
    assert "storage" in text_of_verifier and "never a full-project backup" in text_of_verifier
    assert "restores over" not in text_of_verifier.lower().replace("no code path that restores over", "")
