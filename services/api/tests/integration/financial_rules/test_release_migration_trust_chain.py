"""Regression and negative tests of VF-MIGRATION-HARDENING-F02-F07.

F-02  the DDL connection itself proves it reached the authorized target (pin: endpoint, database name and oid, cluster system
      identifier, server major version, data anchors) before any state is captured or any DDL runs;
F-07  the backup manifest is hash-checked against the digest of the sealed receipt at the moment the migration opens it.

Tests named `..._guard_...` start Alembic directly with the handoff that run_guarded_migration.sh builds, so each can break one
link of the chain; tests named `..._runner_...` go through the whole runner, with a stub that changes the world AFTER the
runner's own shell checks. Everything runs on throwaway *_test databases with synthetic rows; no hosted database is involved.
"""
import hashlib
import os
import stat
import subprocess
import sys
from pathlib import Path
from typing import Dict, Optional

import pytest
from sqlalchemy.engine import Engine

from app.db import migration_trust
from tests.integration.financial_rules import test_release_verification_sql as base
from tests.integration.financial_rules.test_financial_rules_schema_migration import _revision, _url_of
from tests.integration.financial_rules.test_release_gates_revisions_3_to_5 import (
    R_B8E2,
    R_E4A8,
    R_E10,
    _execute,
    _seed,
    at,  # noqa: F401  (fixtures)
    gates,  # noqa: F401
    plain_login,  # noqa: F401
    templates,  # noqa: F401
)
from tests.integration.financial_rules.test_release_migration_safety_remediation import (
    _Flow,
    _age,
    _evidence,
    _guarded_upgrade,
    flow,  # noqa: F401
)

import backup_evidence  # noqa: E402  (importable because `base` put SQL_DIR on sys.path)
import source_evidence  # noqa: E402

pytestmark = pytest.mark.skipif(
    subprocess.run(["which", "psql"], capture_output=True).returncode != 0, reason="psql is not installed",
)


def _unchanged(database: str, database_engine: Engine, revision: str, fingerprint: str) -> None:
    assert _revision(database_engine) == revision
    assert base._database_fingerprint(database, database_engine) == fingerprint


def _sealed_pin(directory: Path, database: str, name: str, endpoint: Optional[str] = None, **facts_changed: str) -> Dict[str, str]:
    """A genuine, validly sealed pin whose facts differ from the live database in the named fields (a pin the owner could
    have authorized for ANOTHER server): the runner's shell checks would reject it, so it is handed to Alembic directly."""
    facts, _tables = base._psql_facts(database, "identity_facts.sql")
    facts.update(facts_changed)
    path = directory / f"{name}.pin"
    pin_id = source_evidence.write_pin(str(path), facts, endpoint or source_evidence.endpoint_of_environment(base._libpq_env(database)))
    return {"VF_GUARDED_TARGET_PIN": str(path), "VF_GUARDED_TARGET_PIN_ID": pin_id}


def _rewrite_receipt(receipt: Path, **changes: str) -> None:
    """Re-seals a receipt with the production seal, as someone who can read the code could."""
    fields = base._receipt_fields(receipt)
    fields.update(changes)
    fields["RECEIPT_SEAL"] = ""
    fields["RECEIPT_SEAL"] = backup_evidence.seal_of(fields)
    receipt.write_text("".join(f"{key}={fields[key]}\n" for key in backup_evidence.KEYS))
    receipt.chmod(0o600)


def _reseal_manifest(manifest: Path, **table_lines: str) -> None:
    """Replaces table lines of a manifest and re-seals it with the production seal, keeping EVERY other field (gate, database,
    revision, pin, dump, snapshot time) equal to the original: a forgery that agrees with the receipt on everything but its
    content, so that only the receipt's digest can tell it from the genuine file."""
    fields, tables = source_evidence.read_manifest(str(manifest))
    for name, line in table_lines.items():
        rows, digest = line.split("/")
        tables[name] = (int(rows), int(digest))
    sealed = dict(fields)
    sealed.update({f"TABLE:{name}": "%d/%d" % value for name, value in tables.items()})
    fields["MANIFEST_SEAL"] = source_evidence.seal(source_evidence.MANIFEST_CONTEXT, sealed, "MANIFEST_SEAL")
    lines = [f"{key}={fields[key]}\n" for key in source_evidence.MANIFEST_KEYS]
    lines += ["TABLE:%s=%d/%d\n" % (name, rows, digest) for name, (rows, digest) in sorted(tables.items())]
    manifest.write_text("".join(lines))


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _manifest_of(receipt: Path) -> Path:
    return Path(base._receipt_fields(receipt)["MANIFEST_FILE"])


# ------------------------------------------------------------------ F-02: the DDL connection proves the target


def test_f02_the_correct_identity_lets_the_guarded_upgrade_through(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt)

    assert result.returncode == 0, result.stderr[-600:]
    assert _revision(database_engine) == R_B8E2


def test_f02_the_guard_reads_the_same_identity_as_the_shell_tools(at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    shell, _tables = base._psql_facts(database, "identity_facts.sql")

    with database_engine.connect() as connection:
        guard = migration_trust.read_identity(connection)
        endpoint = migration_trust._endpoint(connection, {}, source_evidence)

    assert shell["ANCHOR_income"] != "none" and shell["ANCHOR_expenses"] != "none"
    assert {key: guard[key] for key in shell} == shell
    assert endpoint == source_evidence.endpoint_of_environment(base._libpq_env(database))


@pytest.mark.parametrize("field", ["DBOID", "SYSTEM_IDENTIFIER", "SERVER_MAJOR", "ANCHOR_income", "ANCHOR_expenses"])
def test_f02_a_different_server_database_or_data_than_the_pin_stops_the_guard_before_any_change(
    flow: _Flow, at, field: str,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    facts, _tables = base._psql_facts(database, "identity_facts.sql")
    other = "0" * 32 if field.startswith("ANCHOR_") else str(int(facts[field]) + 1)
    pin = _sealed_pin(flow.dir, database, "other-" + field, **{field: other})
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=pin)

    assert result.returncode != 0 and f"VF_MIGRATION_TARGET_MISMATCH {field}" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f02_a_different_endpoint_than_the_pin_stops_the_guard_before_any_change(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    pin = _sealed_pin(flow.dir, database, "other-endpoint", endpoint=source_evidence.endpoint_hash("db.example.invalid", "5432"))
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=pin)

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_MISMATCH ENDPOINT" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f02_a_different_database_name_than_the_runners_expected_one_stops_the_guard(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={"VF_GUARDED_EXPECTED_DATABASE": "another_database_test"})

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_MISMATCH DATABASE" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("variable", ["PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE"])
def test_f02_libpq_settings_that_redirect_the_connection_are_refused(flow: _Flow, at, variable: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    service_file = flow.dir / "pg_service.conf"          # a real service file, so libpq itself would accept the setting
    service_file.write_text("[vf_redirect]\nhost=127.0.0.1\n")
    environment = {"PGHOSTADDR": {"PGHOSTADDR": "127.0.0.1"},
                   "PGSERVICE": {"PGSERVICEFILE": str(service_file), "PGSERVICE": "vf_redirect"},
                   "PGSERVICEFILE": {"PGSERVICEFILE": str(service_file)}}[variable]
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=environment)

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_MISMATCH ENDPOINT" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f02_a_hostaddr_in_the_database_url_is_refused(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    url = _url_of(database_engine).render_as_string(hide_password=False) + "?hostaddr=127.0.0.1"
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={"DATABASE_URL": url})

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_MISMATCH ENDPOINT" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("variable,value,code", [
    ("VF_GUARDED_EXPECTED_DATABASE", None, "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
    ("VF_GUARDED_TARGET_PIN", None, "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
    ("VF_GUARDED_TARGET_PIN_ID", None, "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
    ("VF_GUARDED_TARGET_PIN_ID", "XYZ", "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
    ("VF_GUARDED_TARGET_PIN_ID", "0123456789ABCDEF", "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
    ("VF_GUARDED_TARGET_PIN_ID", "0123456789abcdef", "VF_MIGRATION_TARGET_PIN_INVALID"),   # well formed, but not this pin's seal
    ("VF_GUARDED_TARGET_PIN", "relative/authorized.pin", "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
    ("VF_GUARDED_TARGET_PIN", "/nonexistent/authorized.pin", "VF_MIGRATION_TARGET_PIN_INVALID"),
    ("VF_GUARDED_EXPECTED_DATABASE", "bad name;drop", "VF_MIGRATION_TARGET_HANDOFF_INVALID"),
])
def test_f02_a_missing_or_malformed_pin_handoff_fails_closed_before_any_change(
    flow: _Flow, at, variable: str, value: Optional[str], code: str,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={variable: value})

    assert result.returncode != 0 and code in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("damage", ["edited", "group_readable", "symlink", "empty", "extra_line"])
def test_f02_a_damaged_pin_file_fails_closed_before_any_change(flow: _Flow, at, damage: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    authorized = base._pin_for(flow.dir, database)
    pin = flow.dir / "damaged.pin"                       # the authorized pin itself stays intact (the handoff helper reads it)
    pin.write_bytes(Path(authorized["AUTHORIZED_TARGET_PIN"]).read_bytes())
    pin.chmod(0o600)
    env = {"VF_GUARDED_TARGET_PIN": str(pin), "VF_GUARDED_TARGET_PIN_ID": authorized["AUTHORIZED_TARGET_PIN_ID"]}
    if damage == "edited":
        pin.write_text(pin.read_text().replace("DBOID=", "DBOID=9"))
    elif damage == "group_readable":
        pin.chmod(0o644)
    elif damage == "symlink":
        copy = flow.dir / "pin-copy"
        copy.write_bytes(pin.read_bytes())
        copy.chmod(0o600)
        link = flow.dir / "pin-link"
        link.symlink_to(copy)
        env["VF_GUARDED_TARGET_PIN"] = str(link)
    elif damage == "empty":
        pin.write_text("")
    else:
        pin.write_text(pin.read_text() + "EXTRA=1\n")
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=env)

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_PIN_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f02_the_authorized_pin_variables_of_the_environment_are_never_a_fallback(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    authorized = base._pin_for(flow.dir, database)        # a perfectly valid pin, in the variables the shell tools use
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt,
                              env={**authorized, "VF_GUARDED_TARGET_PIN": None, "VF_GUARDED_TARGET_PIN_ID": None})

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_HANDOFF_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f02_a_server_whose_identity_cannot_be_read_is_not_verified_with_less(plain_login: Dict[str, str], flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    pin = base._pin_for(flow.dir, database)
    _execute(database_engine, "REVOKE EXECUTE ON FUNCTION pg_control_system() FROM PUBLIC")
    url = _url_of(database_engine).set(username=plain_login["name"], password=plain_login["password"]).render_as_string(hide_password=False)
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={"DATABASE_URL": url, **{
        "VF_GUARDED_TARGET_PIN": pin["AUTHORIZED_TARGET_PIN"], "VF_GUARDED_TARGET_PIN_ID": pin["AUTHORIZED_TARGET_PIN_ID"]}})

    assert result.returncode != 0 and "VF_MIGRATION_TARGET_UNVERIFIABLE" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f02_identity_is_decided_before_the_revision_check_the_backup_check_and_any_ddl(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    _execute(database_engine, "UPDATE expenses SET amount = amount + 1")      # the backup is now stale for this gate
    wrong = _sealed_pin(flow.dir, database, "wrong-oid", DBOID="1")
    before = base._database_fingerprint(database, database_engine)

    wrong_target = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=wrong)
    wrong_source = _guarded_upgrade(flow.dir, database_engine, R_B8E2, R_B8E2, receipt, env=wrong)
    right_target = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt)

    assert "VF_MIGRATION_TARGET_MISMATCH DBOID" in wrong_target.stderr and "VF_MIGRATION_BACKUP_STALE" not in wrong_target.stderr
    assert "VF_MIGRATION_TARGET_MISMATCH DBOID" in wrong_source.stderr and "VF_MIGRATION_REVISION_CHANGED" not in wrong_source.stderr
    assert "VF_MIGRATION_BACKUP_STALE expenses" in right_target.stderr           # with the right identity the guard goes on
    _unchanged(database, database_engine, R_E10, before)


# ------------------------------------------------------------------ F-02: the target changes after the runner's own checks


def _swapping_python(directory: Path, name: str, url: str) -> Path:
    """A MIGRATION_PYTHON double: real Python for every runner step, but the `alembic upgrade` it is asked to run connects to
    `url` instead of the DATABASE_URL the runner verified, exactly as a routing change after the shell checks would."""
    script = directory / f"swap-{name}.sh"
    script.write_text(f'#!/bin/sh\ncase "$*" in *"alembic upgrade"*) DATABASE_URL="{url}"; export DATABASE_URL;; esac\nexec "{sys.executable}" "$@"\n')
    script.chmod(0o755)
    return script


def test_f02_runner_a_target_that_changes_after_the_shell_checks_is_refused_by_the_ddl_connection(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    other, other_engine = at(R_E10)                                           # same server, same shape, another database
    _seed(database_engine)
    _seed(other_engine)
    receipt = flow.receipt(R_B8E2, database)
    for engine in (database_engine, other_engine):
        assert _revision(engine) == R_E10
    fingerprints = (base._database_fingerprint(database, database_engine), base._database_fingerprint(other, other_engine))
    original = _url_of(database_engine)

    swaps = {"database": original.set(database=other), "endpoint": original.set(host="localhost")}
    for name, url in swaps.items():
        result = flow.migrate(R_B8E2, database, database_engine, receipt, env={
            "MIGRATION_PYTHON": str(_swapping_python(flow.dir, name, url.render_as_string(hide_password=False)))})

        assert result.returncode == 12 and "not the authorized target" in result.stderr, (name, result.returncode, result.stderr)
        assert _revision(database_engine) == R_E10 and _revision(other_engine) == R_E10
        assert (base._database_fingerprint(database, database_engine), base._database_fingerprint(other, other_engine)) == fingerprints


def test_f02_runner_inherited_handoff_variables_cannot_override_what_the_runner_validated(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={
        "VF_GUARDED_EXPECTED_DATABASE": "bogus_test", "VF_GUARDED_TARGET_PIN": "/nonexistent.pin",
        "VF_GUARDED_TARGET_PIN_ID": "0" * 16, "VF_GUARDED_BACKUP_RECEIPT": "/nonexistent.receipt",
        "VF_GUARDED_BACKUP_MANIFEST": "/nonexistent.manifest", "VF_GUARDED_BACKUP_MANIFEST_SHA256": "0" * 64})

    assert result.returncode == 0 and "MIGRATED AND VERIFIED" in result.stdout, (result.stdout, result.stderr)
    assert _revision(database_engine) == R_B8E2


def test_f02_runner_a_relative_pin_path_is_handed_over_as_an_absolute_one(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)
    pin = flow.pin(database)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={
        "AUTHORIZED_TARGET_PIN": os.path.relpath(pin["AUTHORIZED_TARGET_PIN"], os.getcwd())})

    assert result.returncode == 0 and _revision(database_engine) == R_B8E2, (result.stdout, result.stderr)


# ------------------------------------------------------------------ F-07: the manifest is hash-checked where it is opened


def test_f07_a_manifest_that_matches_the_digest_of_the_receipt_is_accepted(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    assert base._receipt_fields(receipt)["MANIFEST_SHA256"] == _sha(_manifest_of(receipt))

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt)

    assert result.returncode == 0, result.stderr[-600:]
    assert _revision(database_engine) == R_B8E2


def test_f07_the_guard_returns_exactly_the_tables_of_the_verified_manifest(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    handoff = base._guarded_handoff(flow.dir, database, receipt)

    tables = migration_trust.verified_backup_tables(R_B8E2, R_E10, handoff)

    _fields, expected = source_evidence.read_manifest(str(_manifest_of(receipt)))
    assert tables == expected and "expenses" in tables


@pytest.mark.parametrize("change", ["trailing_newline", "resealed_other_snapshot_time", "one_table_line_edited"])
def test_f07_a_manifest_modified_after_the_runner_verified_it_is_refused(flow: _Flow, at, change: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    manifest = _manifest_of(receipt)
    if change == "trailing_newline":            # still parses, still sealed: only the bytes differ
        manifest.write_text(manifest.read_text() + "\n")
    elif change == "resealed_other_snapshot_time":
        _age(manifest, 3600)                    # a valid, correctly sealed manifest with another time
    else:
        manifest.write_text(manifest.read_text().replace("TABLE:expenses=", "TABLE:expenses=1"))
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("also_supply_matching_digest", [False, True])
def test_f07_a_manifest_replaced_at_the_same_path_is_refused_even_with_a_matching_digest_supplied(
    flow: _Flow, at, also_supply_matching_digest: bool,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    other = _manifest_of(_evidence(flow.dir, database, R_B8E2))          # another genuine, sealed manifest of the same gate
    manifest = _manifest_of(receipt)
    manifest.write_bytes(other.read_bytes())
    env = {"VF_GUARDED_BACKUP_MANIFEST_SHA256": _sha(manifest)} if also_supply_matching_digest else {}
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=env)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("also_supply_matching_digest", [False, True])
def test_f07_a_forged_but_correctly_sealed_manifest_is_refused_because_the_receipts_digest_differs(
    flow: _Flow, at, also_supply_matching_digest: bool,  # noqa: F811
) -> None:
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    manifest = _manifest_of(receipt)
    genuine = _sha(manifest)
    _reseal_manifest(manifest, alembic_version="1/0")       # same fields as the receipt records, other content, valid seal
    assert _sha(manifest) != genuine and source_evidence.read_manifest(str(manifest))
    env = {"VF_GUARDED_BACKUP_MANIFEST_SHA256": _sha(manifest)} if also_supply_matching_digest else {}
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=env)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f07_the_digest_is_checked_in_every_guarded_gate_even_when_no_manifest_table_is_compared(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_B8E2)       # gate e4a8 alters no existing table: the manifest tables are not even needed
    receipt = _evidence(flow.dir, database, R_E4A8)
    _manifest_of(receipt).write_text(_manifest_of(receipt).read_text() + "\n")
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_B8E2, R_E4A8, receipt)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_B8E2, before)


def test_f07_a_missing_digest_is_refused(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={"VF_GUARDED_BACKUP_MANIFEST_SHA256": None})

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_MISSING" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("digest", ["", "abc", "0" * 63, "0" * 65, "G" * 64, "A" * 64, "z" * 64, " " + "0" * 63, "0" * 64 + "\n", "0" * 64])
def test_f07_a_malformed_or_incorrect_digest_is_refused(flow: _Flow, at, digest: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    before = base._database_fingerprint(database, database_engine)
    code = "VF_MIGRATION_BACKUP_MANIFEST_MISSING" if digest == "" else "VF_MIGRATION_BACKUP_MANIFEST_INVALID"

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={"VF_GUARDED_BACKUP_MANIFEST_SHA256": digest})

    assert result.returncode != 0 and code in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f07_the_digest_must_be_the_receipts_not_just_the_files(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    receipt = _evidence(flow.dir, database, R_B8E2)
    replacement = _manifest_of(_evidence(flow.dir, database, R_B8E2))
    before = base._database_fingerprint(database, database_engine)

    # Path and digest both name a genuine, sealed manifest of this gate; only the receipt (which names the first) disagrees.
    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env={
        "VF_GUARDED_BACKUP_MANIFEST": str(replacement), "VF_GUARDED_BACKUP_MANIFEST_SHA256": _sha(replacement)})

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("damage", [
    "receipt_seal_broken", "receipt_other_gate", "receipt_other_pin", "receipt_other_database", "receipt_world_writable",
    "receipt_missing", "receipt_relative", "manifest_world_readable", "manifest_symlink", "manifest_relative",
])
def test_f07_an_invalid_trust_chain_handoff_is_refused_before_any_change(flow: _Flow, at, damage: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    manifest = _manifest_of(receipt)
    env: Dict[str, Optional[str]] = {}
    if damage == "receipt_seal_broken":
        receipt.write_text(receipt.read_text().replace("RECEIPT_SEAL=", "RECEIPT_SEAL=0"))
    elif damage == "receipt_other_gate":
        receipt = _evidence(flow.dir, database, R_E4A8)
        env = {"VF_GUARDED_BACKUP_MANIFEST": str(_manifest_of(receipt))}
    elif damage == "receipt_other_pin":
        _rewrite_receipt(receipt, PIN_ID="0123456789abcdef")
    elif damage == "receipt_other_database":
        _rewrite_receipt(receipt, DATABASE="another_database_test")
    elif damage == "receipt_world_writable":
        receipt.chmod(0o666)
    elif damage == "receipt_missing":
        env = {"VF_GUARDED_BACKUP_RECEIPT": str(flow.dir / "no-such.receipt")}
    elif damage == "receipt_relative":
        env = {"VF_GUARDED_BACKUP_RECEIPT": os.path.relpath(str(receipt), os.getcwd())}
    elif damage == "manifest_world_readable":
        manifest.chmod(0o644)
    elif damage == "manifest_symlink":
        moved = manifest.with_name(manifest.name + ".real")
        manifest.rename(moved)
        manifest.symlink_to(moved)
    else:
        env = {"VF_GUARDED_BACKUP_MANIFEST": os.path.relpath(str(manifest), os.getcwd())}
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt, env=env)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


@pytest.mark.parametrize("flaw", ["manifest_edited_not_resealed", "manifest_older_than_24_hours"])
def test_f07_the_existing_manifest_validation_still_applies_when_digest_and_receipt_are_consistent(flow: _Flow, at, flaw: str) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = _evidence(flow.dir, database, R_B8E2)
    manifest = _manifest_of(receipt)
    if flaw == "manifest_edited_not_resealed":
        manifest.write_text(manifest.read_text().replace("TABLE:expenses=", "TABLE:expenses=1"))
        _rewrite_receipt(receipt, MANIFEST_SHA256=_sha(manifest))
    else:
        _age(manifest, 25 * 3600)
        _rewrite_receipt(receipt, MANIFEST_SHA256=_sha(manifest), SNAPSHOT_AT_UTC=source_evidence.read_manifest(str(manifest))[0]["SNAPSHOT_AT_UTC"])
    before = base._database_fingerprint(database, database_engine)

    result = _guarded_upgrade(flow.dir, database_engine, R_E10, R_B8E2, receipt)

    assert result.returncode != 0 and "VF_MIGRATION_BACKUP_MANIFEST_INVALID" in result.stderr, result.stderr[-500:]
    _unchanged(database, database_engine, R_E10, before)


def test_f07_the_manifest_is_read_through_one_descriptor_after_the_safety_checks(tmp_path: Path) -> None:
    path = tmp_path / "evidence"
    path.write_bytes(b"A=1\n")
    path.chmod(0o600)
    assert source_evidence.read_private_bytes(str(path), "x") == b"A=1\n"
    for mode, private in ((0o644, True), (0o666, False)):
        path.chmod(mode)
        with pytest.raises(source_evidence.EvidenceError):
            source_evidence.read_private_bytes(str(path), "x", private=private)
    path.chmod(0o640)
    assert source_evidence.read_private_bytes(str(path), "x", private=False) == b"A=1\n"
    path.chmod(0o600)
    for refused in (b"", b"x" * 70000):
        path.write_bytes(refused)
        with pytest.raises(source_evidence.EvidenceError):
            source_evidence.read_private_bytes(str(path), "x")
    link = tmp_path / "link"
    link.symlink_to(path)
    with pytest.raises(source_evidence.EvidenceError):
        source_evidence.read_private_bytes(str(link), "x")
    assert not stat.S_ISLNK(os.lstat(path).st_mode)


# ------------------------------------------------------------------ F-07: through the whole runner


def test_f07_runner_a_manifest_replaced_after_the_runners_checks_stops_the_upgrade_and_commits_nothing(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)
    manifest = _manifest_of(receipt)
    replacement = _manifest_of(_evidence(flow.dir, database, R_B8E2))
    swap = flow.dir / "replace-manifest.sh"
    swap.write_text(f'#!/bin/sh\ncase "$*" in *"alembic upgrade"*) cat "{replacement}" > "{manifest}";; esac\nexec "{sys.executable}" "$@"\n')
    swap.chmod(0o755)
    before = base._database_fingerprint(database, database_engine)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={"MIGRATION_PYTHON": str(swap)})

    assert result.returncode == 12 and "does not match the verified receipt" in result.stderr, (result.returncode, result.stderr)
    _unchanged(database, database_engine, R_E10, before)


def test_f07_runner_the_digest_handed_over_is_the_one_recorded_in_the_receipt(flow: _Flow, at) -> None:  # noqa: F811
    database, database_engine = at(R_E10)
    _seed(database_engine)
    receipt = flow.receipt(R_B8E2, database)
    probe = flow.dir / "record-handoff.sh"
    log = flow.dir / "handoff.log"
    probe.write_text('#!/bin/sh\ncase "$*" in *"alembic upgrade"*) env | grep "^VF_GUARDED_" | sed -e "s/^VF_GUARDED_TARGET_PIN=.*/VF_GUARDED_TARGET_PIN=<path>/" '
                     f'-e "s#^VF_GUARDED_BACKUP_[A-Z]*=/.*#&#" >> "{log}";; esac\nexec "{sys.executable}" "$@"\n')
    probe.chmod(0o755)

    result = flow.migrate(R_B8E2, database, database_engine, receipt, env={"MIGRATION_PYTHON": str(probe)})

    recorded = dict(line.split("=", 1) for line in log.read_text().splitlines())
    fields = base._receipt_fields(receipt)
    assert result.returncode == 0, result.stderr
    assert recorded["VF_GUARDED_BACKUP_MANIFEST_SHA256"] == fields["MANIFEST_SHA256"] == _sha(_manifest_of(receipt))
    assert recorded["VF_GUARDED_BACKUP_MANIFEST"] == fields["MANIFEST_FILE"] and recorded["VF_GUARDED_BACKUP_RECEIPT"] == str(receipt)
    assert recorded["VF_GUARDED_EXPECTED_DATABASE"] == database and recorded["VF_GUARDED_TARGET_PIN_ID"] == flow.pin(database)["AUTHORIZED_TARGET_PIN_ID"]
