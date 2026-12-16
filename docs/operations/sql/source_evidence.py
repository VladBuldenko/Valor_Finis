#!/usr/bin/env python3
"""Authorized-target pin and source-snapshot manifest (VF-MIGRATION-SAFETY R-01 to R-04). Standard library only.

TARGET PIN (create_target_pin.sh): identifies the ONE database the owner authorizes: endpoint (host:port, hashed), database
name and oid, cluster system identifier, server major version and data anchors. PIN_ID (first 16 hex of the seal) is what
the written authorization quotes; the tools require the pin file AND that id, so neither a different file nor a different
database passes.

SNAPSHOT MANIFEST (take_backup.sh): written by the one session that exported the snapshot pg_dump used: gate, source
revision, pin id, server time of the snapshot, dump SHA-256 and a row count and full-row digest for every public table.

What the seals are and are not: they are SHA-256 checksums over the fields and a fixed context. They catch a hand-typed,
edited or mismatched file. They are NOT signatures: someone who reads this file can recompute them, so they do not defend
against a deliberately dishonest operator.

Nothing here prints a host, credential or row.
"""
import hashlib
import os
import re
import stat
import sys
import time
from datetime import datetime, timezone
from urllib.parse import unquote, urlsplit

STAMP = "%Y%m%dT%H%M%SZ"
PIN_CONTEXT = "vf-target-pin-v1\n"
MANIFEST_CONTEXT = "vf-source-manifest-v1\n"
PIN_KEYS = ("PIN_VERSION", "DATABASE", "ENDPOINT_SHA256", "DBOID", "SYSTEM_IDENTIFIER", "SERVER_MAJOR", "ANCHOR_income",
            "ANCHOR_expenses", "CREATED_AT_UTC", "PIN_SEAL")
IDENTITY_KEYS = ("DATABASE", "DBOID", "SERVER_MAJOR", "SYSTEM_IDENTIFIER", "ANCHOR_income", "ANCHOR_expenses")
MANIFEST_KEYS = ("MANIFEST_VERSION", "GATE_TARGET", "DATABASE", "SOURCE_REVISION", "PIN_ID", "SNAPSHOT_AT_UTC",
                 "SERVER_MAJOR", "DUMP_FILE", "DUMP_SHA256", "MANIFEST_SEAL")
TABLE_LINE = re.compile(r"^TABLE:([a-z_][a-z0-9_]*)=([0-9]+)/(-?[0-9]+)$")


class EvidenceError(Exception):
    pass


def stamp(epoch):
    return datetime.fromtimestamp(int(epoch), tz=timezone.utc).strftime(STAMP)


def parse_stamp(value, name):
    try:
        return datetime.strptime(value, STAMP).replace(tzinfo=timezone.utc).timestamp()
    except ValueError:
        raise EvidenceError("%s is not a UTC timestamp like 20261028T101500Z" % name)


def sha256_file(path):
    digest = hashlib.sha256()
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def endpoint_hash(host, port):
    return hashlib.sha256(("vf-endpoint-v1\n%s:%s" % (host.lower(), port or "5432")).encode("utf-8")).hexdigest()


def endpoint_of_environment(environ):
    return endpoint_hash(environ.get("PGHOST", ""), environ.get("PGPORT", "5432"))


def endpoint_of_url(url):
    parts = urlsplit(url)
    if "host=" in (parts.query or "") or "hostaddr=" in (parts.query or "") or "port=" in (parts.query or "") or "service=" in (parts.query or ""):
        raise EvidenceError("DATABASE_URL must not redirect the connection through query parameters")
    return endpoint_hash(unquote(parts.hostname or ""), str(parts.port or 5432))


def seal(context, fields, seal_key):
    body = "\n".join("%s=%s" % (key, fields[key]) for key in sorted(fields) if key != seal_key)
    return hashlib.sha256((context + body).encode("utf-8")).hexdigest()


def read_lines(path, what):
    try:
        info = os.lstat(path)
    except OSError:
        raise EvidenceError("%s is missing or unreadable" % what)
    if not os.path.isfile(path) or os.path.islink(path):
        raise EvidenceError("%s is not a regular file" % what)
    if info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise EvidenceError("%s has unsafe permissions (need mode 600, owned by you)" % what)
    if not 0 < info.st_size <= 65536:
        raise EvidenceError("%s is empty or too large" % what)
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "r", encoding="utf-8") as handle:
        return handle.read().splitlines()


def read_private_bytes(path, what, private=True, limit=65536):
    """The content of an evidence file, read through ONE descriptor that is also the one that was checked.

    No symlink (O_NOFOLLOW), a regular file owned by the operator, no group/other access (`private`) or at least no
    group/other write, not empty, not larger than `limit`. Because the checks use fstat on the open descriptor, the file
    cannot be swapped between "is it safe" and "read it"."""
    try:
        descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    except OSError:
        raise EvidenceError("%s is missing, unreadable or a symlink" % what)
    with os.fdopen(descriptor, "rb") as handle:
        info = os.fstat(handle.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid():
            raise EvidenceError("%s must be a regular file owned by the operator" % what)
        if info.st_mode & (0o077 if private else 0o022):
            raise EvidenceError("%s has unsafe permissions" % what)
        if not 0 < info.st_size <= limit:
            raise EvidenceError("%s is empty or too large" % what)
        data = handle.read(limit + 1)
    if len(data) != info.st_size:
        raise EvidenceError("%s changed while it was read" % what)
    return data


def private_lines(data):
    try:
        return data.decode("utf-8").splitlines()
    except UnicodeDecodeError:
        raise EvidenceError("an evidence file is not valid UTF-8")


def parse_fields(lines, what, keys, allow_tables=False):
    fields, tables = {}, {}
    for line in lines:
        if not line.strip():
            continue
        table = TABLE_LINE.match(line) if allow_tables else None
        if table:
            if table.group(1) in tables:
                raise EvidenceError("%s lists a table twice" % what)
            tables[table.group(1)] = (int(table.group(2)), int(table.group(3)))
            continue
        key, separator, value = line.partition("=")
        if not separator or key not in keys or key in fields or value != value.strip() or not value:
            raise EvidenceError("%s has an unknown, duplicate or malformed line" % what)
        fields[key] = value
    if sorted(fields) != sorted(keys):
        raise EvidenceError("%s does not contain exactly the required fields" % what)
    return fields, tables


def write_private(path, text):
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        handle.write(text)


# ------------------------------------------------------------------ facts printed by psql


def facts_from_output(text):
    facts, tables = {}, {}
    for line in text.splitlines():
        table = TABLE_LINE.match(line)
        if table:
            tables[table.group(1)] = (int(table.group(2)), int(table.group(3)))
            continue
        key, separator, value = line.partition("=")
        if separator and key in IDENTITY_KEYS + ("SNAPSHOT_AT", "REVISION"):
            if key in facts:
                raise EvidenceError("the database reported %s twice" % key)
            facts[key] = value
    return facts, tables


def require_identity(facts):
    missing = [key for key in IDENTITY_KEYS if not facts.get(key)]
    if missing:
        raise EvidenceError("the database identity could not be read completely: " + ",".join(missing))


# ------------------------------------------------------------------ target pin


def write_pin(path, facts, endpoint):
    require_identity(facts)
    fields = {key: facts[key] for key in IDENTITY_KEYS}
    fields.update({"PIN_VERSION": "1", "ENDPOINT_SHA256": endpoint, "CREATED_AT_UTC": stamp(time.time())})
    fields["PIN_SEAL"] = seal(PIN_CONTEXT, fields, "PIN_SEAL")
    write_private(path, "".join("%s=%s\n" % (key, fields[key]) for key in PIN_KEYS))
    return fields["PIN_SEAL"][:16]


def read_pin(path, authorized_id):
    if not re.fullmatch(r"[0-9a-f]{16}", authorized_id or ""):
        raise EvidenceError("AUTHORIZED_TARGET_PIN_ID must be the 16 hex characters quoted in the authorization")
    fields, _tables = parse_fields(read_lines(path, "the target pin"), "the target pin", PIN_KEYS)
    if fields["PIN_VERSION"] != "1" or seal(PIN_CONTEXT, fields, "PIN_SEAL") != fields["PIN_SEAL"]:
        raise EvidenceError("the target pin was edited or not produced by create_target_pin.sh (seal mismatch)")
    if fields["PIN_SEAL"][:16] != authorized_id:
        raise EvidenceError("the target pin is not the authorized one (AUTHORIZED_TARGET_PIN_ID differs)")
    return fields


def pin_differences(pin, expected_db, facts, endpoints):
    """Names of the pinned facts the connected database does not match, in the order check_pin reports them.

    Shared by the shell tools (check_pin) and by the in-transaction guard of the migration (app/db/migration_trust.py), so
    both decide "is this the authorized target" with the same rule. `facts` must be complete (require_identity)."""
    different = []
    if pin["DATABASE"] != expected_db or facts["DATABASE"] != expected_db:
        different.append("DATABASE")
    if any(endpoint != pin["ENDPOINT_SHA256"] for endpoint in endpoints):
        different.append("ENDPOINT")
    for key in ("DBOID", "SYSTEM_IDENTIFIER", "SERVER_MAJOR"):
        if facts[key] != pin[key]:
            different.append(key)
    for key in ("ANCHOR_income", "ANCHOR_expenses"):
        if pin[key] != "none" and facts[key] != pin[key]:
            different.append(key)
    return different


def check_pin(path, authorized_id, expected_db, facts, endpoints):
    pin = read_pin(path, authorized_id)
    require_identity(facts)
    different = pin_differences(pin, expected_db, facts, endpoints)
    if different:
        first = different[0]
        if first == "DATABASE":
            raise EvidenceError("the authorized target is a different database")
        if first == "ENDPOINT":
            raise EvidenceError("the host and port in use are not the authorized endpoint")
        if first in ("DBOID", "SYSTEM_IDENTIFIER", "SERVER_MAJOR"):
            raise EvidenceError("the connected server is not the authorized one (%s differs)" % first)
        raise EvidenceError("the connected database does not hold the authorized data (%s differs): create and authorize a new pin if the oldest records were removed on purpose" % first)
    return pin


# ------------------------------------------------------------------ snapshot manifest


def write_manifest(path, gate, source_revision, pin_id, dump, facts, tables):
    require_identity(facts)
    if facts.get("REVISION") != source_revision:
        raise EvidenceError("the source database is not at the source revision of this gate")
    if not tables or "alembic_version" not in tables:
        raise EvidenceError("the source manifest is incomplete")
    parse_stamp(facts.get("SNAPSHOT_AT", ""), "SNAPSHOT_AT")
    fields = {"MANIFEST_VERSION": "1", "GATE_TARGET": gate, "DATABASE": facts["DATABASE"], "SOURCE_REVISION": source_revision,
              "PIN_ID": pin_id, "SNAPSHOT_AT_UTC": facts["SNAPSHOT_AT"], "SERVER_MAJOR": facts["SERVER_MAJOR"],
              "DUMP_FILE": dump, "DUMP_SHA256": sha256_file(dump)}
    sealed = dict(fields)
    sealed.update({"TABLE:%s" % name: "%d/%d" % value for name, value in tables.items()})
    fields["MANIFEST_SEAL"] = seal(MANIFEST_CONTEXT, sealed, "MANIFEST_SEAL")
    lines = ["%s=%s\n" % (key, fields[key]) for key in MANIFEST_KEYS]
    lines += ["TABLE:%s=%d/%d\n" % (name, rows, digest) for name, (rows, digest) in sorted(tables.items())]
    write_private(path, "".join(lines))


def read_manifest(path):
    return manifest_from_lines(read_lines(path, "the source manifest"))


def manifest_from_lines(lines):
    """Parses and seal-checks manifest lines that were already read (so the caller can hash and parse the SAME bytes)."""
    fields, tables = parse_fields(lines, "the source manifest", MANIFEST_KEYS, allow_tables=True)
    sealed = dict(fields)
    sealed.update({"TABLE:%s" % name: "%d/%d" % value for name, value in tables.items()})
    if fields["MANIFEST_VERSION"] != "1" or seal(MANIFEST_CONTEXT, sealed, "MANIFEST_SEAL") != fields["MANIFEST_SEAL"]:
        raise EvidenceError("the source manifest was edited or not produced by take_backup.sh (seal mismatch)")
    if not tables:
        raise EvidenceError("the source manifest lists no table")
    return fields, tables


def differing_tables(expected, actual):
    return sorted(name for name in set(expected) | set(actual) if expected.get(name) != actual.get(name))


# ------------------------------------------------------------------ command line


def main(argv):
    command = argv[1] if len(argv) > 1 else ""
    try:
        if command == "pin-write" and len(argv) == 5:
            # pin-write <psql output> <expected_db> <pin_out>
            facts, _tables = facts_from_output(open(argv[2]).read())
            if facts.get("DATABASE") != argv[3]:
                raise EvidenceError("connected database is not the expected one")
            print("PIN_ID=%s" % write_pin(argv[4], facts, endpoint_of_environment(os.environ)))
        elif command == "pin-check" and len(argv) == 4:
            # pin-check <psql output> <expected_db>   (pin file and id come from the environment)
            facts, _tables = facts_from_output(open(argv[2]).read())
            endpoints = [endpoint_of_environment(os.environ)]
            if os.environ.get("DATABASE_URL"):
                endpoints.append(endpoint_of_url(os.environ["DATABASE_URL"]))
            check_pin(os.environ.get("AUTHORIZED_TARGET_PIN", ""), os.environ.get("AUTHORIZED_TARGET_PIN_ID", ""),
                      argv[3], facts, endpoints)
        elif command == "manifest-write" and len(argv) == 8:
            # manifest-write <psql output> <gate> <source revision> <expected_db> <dump> <manifest_out>
            facts, tables = facts_from_output(open(argv[2]).read())
            pin_id = os.environ.get("AUTHORIZED_TARGET_PIN_ID", "")
            check_pin(os.environ.get("AUTHORIZED_TARGET_PIN", ""), pin_id, argv[5], facts, [endpoint_of_environment(os.environ)])
            write_manifest(argv[7], argv[3], argv[4], pin_id, argv[6], facts, tables)
        elif command == "manifest-compare" and len(argv) == 4:
            # manifest-compare <manifest> <psql output of table_manifest.sql on the restored copy>
            _fields, expected = read_manifest(argv[2])
            _facts, actual = facts_from_output(open(argv[3]).read())
            different = differing_tables(expected, actual)
            if different:
                raise EvidenceError("the restored data differs from the source snapshot in: " + ",".join(different))
            print("TABLES_VERIFIED=%d" % len(expected))
        else:
            raise EvidenceError("usage: source_evidence.py pin-write|pin-check|manifest-write|manifest-compare ...")
    except EvidenceError as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
    except Exception:
        print("unexpected error while handling the evidence", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main(sys.argv)
