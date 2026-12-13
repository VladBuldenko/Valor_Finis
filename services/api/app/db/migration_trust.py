"""
Trust chain of the guarded release migrations, verified on the connection that executes the DDL (VF-MIGRATION-SAFETY F-02, F-07).

Used only by alembic/env.py and only when run_guarded_migration.sh sets VF_GUARDED_MIGRATION_FROM.

Why this exists:
    The runner proves the target and the backup in OTHER processes. Alembic then opens a NEW connection, so none of those
    proofs vouches for it. Everything below is therefore checked again, inside the migration transaction, before any state is
    captured and before any DDL runs:

    F-02  target identity   the endpoint this connection really uses, the database name and oid, the cluster system
                            identifier and the server major version must equal the owner's authorized pin.
    F-07  manifest bytes    the backup manifest is read ONCE, its SHA-256 must equal the digest recorded in the sealed receipt
                            the runner verified, and only those bytes are parsed.

The handoff (set explicitly by run_guarded_migration.sh on the Alembic command line; there is no fallback to any other
variable, in particular none to AUTHORIZED_TARGET_PIN*):

    VF_GUARDED_MIGRATION_FROM              source revision of the gate (read by env.py)
    VF_GUARDED_EXPECTED_DATABASE           database name the runner verified
    VF_GUARDED_TARGET_PIN                  absolute path of the authorized pin file the runner verified
    VF_GUARDED_TARGET_PIN_ID               the 16 hex characters the written authorization quotes
    VF_GUARDED_BACKUP_RECEIPT              absolute path of the receipt the runner verified
    VF_GUARDED_BACKUP_MANIFEST             absolute path of the manifest that receipt names
    VF_GUARDED_BACKUP_MANIFEST_SHA256      SHA-256 of that manifest, as recorded in the receipt

What this does not claim: the pin, receipt and manifest seals are SHA-256 checksums, not signatures (see
docs/operations/sql/source_evidence.py), and whoever controls this process's environment and files controls the handoff. The
chain defends against a changed target, a replaced or edited file and a mistyped or stale value, not against a dishonest
operator. The identity check and the DDL share one connection and one transaction, so the server identity cannot change
between them (the runner refuses transaction-mode poolers, which could answer statements from different backends).

Errors carry fixed codes and field names only: never values, hosts, paths or credentials.
"""
import hashlib
import importlib.util
import os
import re
import sys
import time
from pathlib import Path
from typing import Any, Dict, List, Mapping, Optional, Tuple

from sqlalchemy import text
from sqlalchemy.engine import Connection

EVIDENCE_DIR = Path(__file__).resolve().parents[4] / "docs" / "operations" / "sql"
PIN_ID = re.compile(r"[0-9a-f]{16}")
DIGEST = re.compile(r"[0-9a-f]{64}")
DATABASE_NAME = re.compile(r"[A-Za-z0-9_]+")
ANCHOR_TABLES = ("income", "expenses")
# libpq settings that can send the connection somewhere other than the host and port the endpoint hash was taken from.
REDIRECTING_ENVIRONMENT = ("PGHOSTADDR", "PGSERVICE", "PGSERVICEFILE")


def _tools() -> Tuple[Any, Any]:
    """The repository's own evidence tools, loaded from their fixed location (never from an environment-supplied path)."""
    modules = []
    for name in ("source_evidence", "backup_evidence"):
        if name not in sys.modules:
            path = EVIDENCE_DIR / (name + ".py")
            if not path.is_file():
                raise RuntimeError("VF_MIGRATION_EVIDENCE_TOOLING_MISSING")
            spec = importlib.util.spec_from_file_location(name, str(path))
            if spec is None or spec.loader is None:
                raise RuntimeError("VF_MIGRATION_EVIDENCE_TOOLING_MISSING")
            module = importlib.util.module_from_spec(spec)
            sys.modules[name] = module
            try:
                spec.loader.exec_module(module)
            except Exception:
                sys.modules.pop(name, None)
                raise RuntimeError("VF_MIGRATION_EVIDENCE_TOOLING_MISSING")
        modules.append(sys.modules[name])
    return modules[0], modules[1]


def _handoff_value(environ: Mapping[str, str], name: str, code: str, pattern: Optional["re.Pattern[str]"] = None,
                   absolute_path: bool = False) -> str:
    value = environ.get(name, "")
    if not value or value != value.strip() or "\n" in value or "\x00" in value:
        raise RuntimeError(code)
    if pattern is not None and not pattern.fullmatch(value):
        raise RuntimeError(code)
    if absolute_path and not os.path.isabs(value):
        raise RuntimeError(code)
    return value


def _target_handoff(environ: Mapping[str, str]) -> Tuple[str, str, str]:
    code = "VF_MIGRATION_TARGET_HANDOFF_INVALID"
    return (_handoff_value(environ, "VF_GUARDED_EXPECTED_DATABASE", code, DATABASE_NAME),
            _handoff_value(environ, "VF_GUARDED_TARGET_PIN", code, absolute_path=True),
            _handoff_value(environ, "VF_GUARDED_TARGET_PIN_ID", code, PIN_ID))


def _endpoint(connection: Connection, environ: Mapping[str, str], source_evidence: Any) -> str:
    """Hash of the host and port this very connection was opened with (the pin hashes the same two values)."""
    if any(environ.get(name) for name in REDIRECTING_ENVIRONMENT):
        raise RuntimeError("VF_MIGRATION_TARGET_MISMATCH ENDPOINT")
    try:
        info = connection.connection.driver_connection.info
        host, port, parameters = info.host, info.port, info.dsn_parameters
    except Exception:
        raise RuntimeError("VF_MIGRATION_TARGET_UNVERIFIABLE")
    if parameters.get("hostaddr") or parameters.get("service"):
        raise RuntimeError("VF_MIGRATION_TARGET_MISMATCH ENDPOINT")
    if not host or str(host).startswith("/") or not port:
        raise RuntimeError("VF_MIGRATION_TARGET_UNVERIFIABLE")
    return source_evidence.endpoint_hash(str(host), str(port))


def _anchor(connection: Connection, table: str) -> str:
    """Same value as docs/operations/sql/identity_facts.sql: md5 of the (id, user_id) of the 20 oldest rows, or 'none'."""
    if connection.execute(text("SELECT to_regclass(:name) IS NULL"), {"name": "public." + table}).scalar():
        return "none"
    value = connection.execute(text(
        "SELECT md5(string_agg(k, ',' ORDER BY k)) FROM (SELECT id::text || '|' || user_id::text AS k FROM public.%s "
        "ORDER BY created_at, id LIMIT 20) AS s" % table)).scalar()
    return value or "none"


def read_identity(connection: Connection) -> Dict[str, str]:
    """The identity facts of identity_facts.sql, read on this connection. No fallback when one cannot be read."""
    try:
        row = connection.execute(text(
            "SELECT current_database(), (SELECT oid::text FROM pg_database WHERE datname = current_database()), "
            "(current_setting('server_version_num')::int / 10000)::text, (SELECT system_identifier::text FROM pg_control_system())")).one()
        facts = {"DATABASE": row[0], "DBOID": row[1], "SERVER_MAJOR": row[2], "SYSTEM_IDENTIFIER": row[3]}
        for table in ANCHOR_TABLES:
            facts["ANCHOR_" + table] = _anchor(connection, table)
    except Exception:
        raise RuntimeError("VF_MIGRATION_TARGET_UNVERIFIABLE")
    if any(not value for value in facts.values()):
        raise RuntimeError("VF_MIGRATION_TARGET_UNVERIFIABLE")
    return facts


def verify_target_identity(connection: Connection, environ: Optional[Mapping[str, str]] = None) -> None:
    """
    Fails unless THIS connection reached the database the owner authorized. Call it first inside the migration transaction.

    Raises RuntimeError with one of: VF_MIGRATION_TARGET_HANDOFF_INVALID (the runner's handoff is missing or malformed),
    VF_MIGRATION_TARGET_PIN_INVALID (the pin is unreadable, edited or not the authorized one),
    VF_MIGRATION_TARGET_UNVERIFIABLE (the identity could not be read completely), or
    VF_MIGRATION_TARGET_MISMATCH <FIELDS> (DATABASE, ENDPOINT, DBOID, SYSTEM_IDENTIFIER, SERVER_MAJOR, ANCHOR_*).
    """
    environ = os.environ if environ is None else environ
    source_evidence, _backup_evidence = _tools()
    expected_database, pin_path, pin_id = _target_handoff(environ)
    try:
        pin = source_evidence.read_pin(pin_path, pin_id)
    except source_evidence.EvidenceError:
        raise RuntimeError("VF_MIGRATION_TARGET_PIN_INVALID")
    facts = read_identity(connection)
    different = source_evidence.pin_differences(pin, expected_database, facts, [_endpoint(connection, environ, source_evidence)])
    if different:
        raise RuntimeError("VF_MIGRATION_TARGET_MISMATCH " + ",".join(different))


def _stamp(source_evidence: Any, value: str) -> float:
    try:
        return source_evidence.parse_stamp(value, "SNAPSHOT_AT_UTC")
    except source_evidence.EvidenceError:
        raise RuntimeError("VF_MIGRATION_BACKUP_MANIFEST_INVALID")


def verified_backup_tables(target: str, source_revision: str, environ: Optional[Mapping[str, str]] = None) -> Dict[str, Tuple[int, int]]:
    """
    The tables of the backup's source manifest, after the whole chain was checked on the bytes read now:

        authorized PIN_ID  ->  sealed receipt (bound to this gate, database, revision and PIN_ID)
                           ->  MANIFEST_FILE and MANIFEST_SHA256 recorded in that receipt
                           ->  SHA-256 of the manifest bytes read here  ->  only then are those bytes parsed.

    The digest supplied in VF_GUARDED_BACKUP_MANIFEST_SHA256 must ALSO equal the receipt's: a replaced manifest with an
    independently supplied matching digest still fails against the receipt.

    Raises RuntimeError: VF_MIGRATION_BACKUP_MANIFEST_MISSING (handoff absent) or VF_MIGRATION_BACKUP_MANIFEST_INVALID.
    """
    environ = os.environ if environ is None else environ
    source_evidence, backup_evidence = _tools()
    missing, invalid = "VF_MIGRATION_BACKUP_MANIFEST_MISSING", "VF_MIGRATION_BACKUP_MANIFEST_INVALID"
    if not all(environ.get(name) for name in ("VF_GUARDED_BACKUP_RECEIPT", "VF_GUARDED_BACKUP_MANIFEST", "VF_GUARDED_BACKUP_MANIFEST_SHA256")):
        raise RuntimeError(missing)
    receipt_path = _handoff_value(environ, "VF_GUARDED_BACKUP_RECEIPT", invalid, absolute_path=True)
    manifest_path = _handoff_value(environ, "VF_GUARDED_BACKUP_MANIFEST", invalid, absolute_path=True)
    digest = _handoff_value(environ, "VF_GUARDED_BACKUP_MANIFEST_SHA256", invalid, DIGEST)
    expected_database, _pin_path, pin_id = _target_handoff(environ)

    try:
        receipt, _tables = source_evidence.parse_fields(
            source_evidence.private_lines(source_evidence.read_private_bytes(receipt_path, "the evidence receipt", private=False, limit=4096)),
            "the evidence receipt", backup_evidence.KEYS)
    except source_evidence.EvidenceError:
        raise RuntimeError(invalid)
    if receipt["RECEIPT_VERSION"] != "3" or backup_evidence.seal_of(receipt) != receipt["RECEIPT_SEAL"]:
        raise RuntimeError(invalid)
    if (receipt["GATE_TARGET"], receipt["DATABASE"], receipt["SOURCE_REVISION"], receipt["PIN_ID"]) != (target, expected_database, source_revision, pin_id):
        raise RuntimeError(invalid)
    if receipt["MANIFEST_FILE"] != manifest_path or receipt["MANIFEST_SHA256"] != digest:
        raise RuntimeError(invalid)

    try:
        data = source_evidence.read_private_bytes(manifest_path, "the source manifest", private=True)
    except source_evidence.EvidenceError:
        raise RuntimeError(invalid)
    if hashlib.sha256(data).hexdigest() != digest:
        raise RuntimeError(invalid)
    try:
        manifest, tables = source_evidence.manifest_from_lines(source_evidence.private_lines(data))
    except source_evidence.EvidenceError:
        raise RuntimeError(invalid)
    if (manifest["GATE_TARGET"], manifest["DATABASE"], manifest["SOURCE_REVISION"], manifest["PIN_ID"]) != (target, expected_database, source_revision, pin_id):
        raise RuntimeError(invalid)
    if (manifest["SNAPSHOT_AT_UTC"], manifest["DUMP_FILE"], manifest["DUMP_SHA256"]) != (receipt["SNAPSHOT_AT_UTC"], receipt["DUMP_FILE"], receipt["DUMP_SHA256"]):
        raise RuntimeError(invalid)
    snapshot, now = _stamp(source_evidence, manifest["SNAPSHOT_AT_UTC"]), time.time()
    if snapshot > now + backup_evidence.SKEW or now - snapshot > backup_evidence.MAX_AGE:
        raise RuntimeError(invalid)
    return tables
