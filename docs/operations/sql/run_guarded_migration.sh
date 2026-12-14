#!/usr/bin/env bash
# Fail-closed production migration runner (VF-020E10 OPS-02 corrections).
#
# Usage:   BACKUP_EVIDENCE_FILE=<receipt> AUTHORIZED_TARGET_PIN=<pin> AUTHORIZED_TARGET_PIN_ID=<id quoted in the authorization> \
#          run_guarded_migration.sh <revision> <expected_database_name>
#          <revision> is exactly one of a7c3e91d5b24 c4d8a2f6e193 b8e2c5d1f739 e4a8c2d91b36 a3f9d7c25e84; each gate has its own
#          parent, preflight and post-checks (table below) and needs its own freshly verified backup receipt.
#
# This runner moves ONE existing database between two exact revisions. It is never a bootstrap: an empty or
# unmigrated database (no `alembic current`) is refused. Building a new staging database is a separate,
# staging-only procedure (docs/mvp/mvp-ops03-and-staging-prerequisites.md section 2.5).
#
# Run it ONLY for a migration gate the owner authorized in writing, naming that exact revision.
# It applies EXACTLY the named revision (never `head`) and refuses to call `alembic upgrade`
# unless EVERY prerequisite below succeeded. There is no override flag.
#
#   1. input and environment validation (libpq PG* variables for the checks, DATABASE_URL for
#      Alembic; PGSERVICE / PGSERVICEFILE / PGHOSTADDR refused);
#   1b. backup evidence: BACKUP_EVIDENCE_FILE must be a receipt SEALED by verify_backup_restore.sh (which performed a real
#      restore and the read-only preflight on a disposable database), bound to THIS target, database and source
#      revision; backup_evidence.py re-inspects the dump (archive database name, alembic_version data, required tables,
#      SHA-256, age < 24 h by the server time of the snapshot, taken from the authorized target, restored data equal to the
#      source manifest, server major equals the live server's);
#   2. endpoint proof: the PG* path and the DATABASE_URL path must reach the SAME database
#      server (same database oid, same postmaster start time, same database name = the expected
#      one, same role) and BOTH must honour lock_timeout = 5s and statement_timeout = 1min;
#   2a. AUTHORIZED TARGET: agreement of PG* and DATABASE_URL authorizes nothing by itself. The database must match the pin
#      the owner authorized (create_target_pin.sh): endpoint of BOTH paths, database name and oid, cluster system
#      identifier, server major and data anchors. A missing, edited, foreign or unreadable pin stops the run;
#   3. `alembic current` must report exactly the parent revision;
#   4. the read-only preflight of the target must PASS. For revisions b8e2c5d1f739, e4a8c2d91b36 and a3f9d7c25e84 it also
#      prints a history baseline (INFO row history_baseline: aggregate counts and digests of the historical rows, the
#      column specification and the owner/ACL/RLS state of the tables the gate touches or depends on); the runner keeps it
#      and refuses a missing or malformed one BEFORE any migration;
#   2b. a session-level advisory lock (never waited for) serializes concurrent runs; held until this process exits;
#   4b. immediately before the upgrade the endpoint proof is repeated and must be identical to the first one
#      (same server instance), and `alembic current` is read again (narrows the time-of-check window);
#   5. only then: `alembic upgrade <revision>` under lock_timeout 5s / statement_timeout 60s. The real mutual exclusion is
#      DATABASE-LEVEL: with VF_GUARDED_MIGRATION_FROM set, alembic/env.py takes a transaction-scoped advisory lock on the
#      migration's own connection and re-checks the source revision under it (SR-09), so it survives SIGKILL of this shell;
#      under write locks it also requires every public table to be identical to the backup snapshot, and after the DDL
#      every pre-existing row of every table to be unchanged (app/db/migration_integrity.py), otherwise it rolls back;
#   6. the read-only post-check(s) must PASS; the gate's own post-check receives the baseline and fails if a historical row
#      is gone or changed, or if the owner, ACL, RLS state or pre-existing columns of a touched table differ.
#
# Exit status:
#   0  = migrated and verified;
#   11 = STOPPED BEFORE any migration (nothing changed);
#   12 = `alembic upgrade` failed AND the revision was read back as the parent: nothing was committed;
#   13 = migrated, and a post-check REPORTED A FAILED CHECK (report; do not retry);
#   14 = the migration lock was lost during the upgrade and the upgrade process was terminated (the message states the
#        revision read back);
#   15 = INCONCLUSIVE, not a confirmed violation: a post-check could not run; or the upgrade reported a failure although
#        the database is at the target revision; or the revision cannot be read, so the outcome is unknown;
#   64 = refused to start (usage or unsafe environment).
# Exit 130/143 (interrupted) during the upgrade also leaves the outcome to be read from the database.
#
# Credentials come only from the environment (never arguments); nothing here prints a URL.
# MIGRATION_PYTHON (the interpreter used for the proof and for Alembic) exists for the disposable-database tests only
# and is refused unless the whole local test mode holds (flag, local hosts, a *_test database); production leaves it unset.
set -u
set -o pipefail
umask 077

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_DIR="$(cd "$DIR/../../../services/api" && pwd)"
PY="${MIGRATION_PYTHON:-$API_DIR/.venv/bin/python}"

LOCK_PID=""; ERR_FILE=""; LOCK_STATUS=""; UPG_PID=""; FACTS_FILE=""
cleanup() {
    if [ -n "$UPG_PID" ]; then
        kill "$UPG_PID" >/dev/null 2>&1   # a still running upgrade is one transaction: it rolls back
        echo "INTERRUPTED during the upgrade: the outcome is not confirmed. Read the revision (preflight) before anything else." >&2
    fi

    # Stopping the holder closes its connection, which releases the advisory lock; wait so the lock is gone at exit.
    [ -z "$LOCK_PID" ] || { kill "$LOCK_PID" >/dev/null 2>&1; wait "$LOCK_PID" >/dev/null 2>&1; }
    [ -z "$ERR_FILE" ] || rm -f "$ERR_FILE"
    [ -z "$FACTS_FILE" ] || rm -f "$FACTS_FILE"
    [ -z "$LOCK_STATUS" ] || rm -f "$LOCK_STATUS" "$LOCK_STATUS.tmp"
}
trap cleanup EXIT
trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP

refuse() { echo "REFUSED: $1" >&2; exit 64; }
stop() { echo "STOP (before any migration): $1" >&2; exit 11; }

[ "$#" -eq 2 ] || refuse "usage: run_guarded_migration.sh <a7c3e91d5b24|c4d8a2f6e193|b8e2c5d1f739|e4a8c2d91b36|a3f9d7c25e84> <expected_database_name>"
TARGET="$1"
EXPECTED_DB="$2"

case "$TARGET" in
    a7c3e91d5b24) PARENT="e0503e9ca9d3"; PREFLIGHT="e9a_preflight"; POSTCHECKS="e9a_postcheck" ;;
    c4d8a2f6e193) PARENT="a7c3e91d5b24"; PREFLIGHT="e10_preflight"; POSTCHECKS="e10_postcheck e9a_postcheck" ;;
    b8e2c5d1f739) PARENT="c4d8a2f6e193"; PREFLIGHT="c002_preflight"; POSTCHECKS="c002_postcheck e10_postcheck e9a_postcheck" ;;
    e4a8c2d91b36) PARENT="b8e2c5d1f739"; PREFLIGHT="g002c1_preflight"; POSTCHECKS="g002c1_postcheck c002_postcheck e10_postcheck e9a_postcheck" ;;
    a3f9d7c25e84) PARENT="e4a8c2d91b36"; PREFLIGHT="g002c2_preflight"; POSTCHECKS="g002c2_postcheck g002c1_postcheck c002_postcheck e10_postcheck e9a_postcheck" ;;
    *) refuse "only revisions a7c3e91d5b24, c4d8a2f6e193, b8e2c5d1f739, e4a8c2d91b36 and a3f9d7c25e84 may be applied with this runner" ;;
esac

[[ "$EXPECTED_DB" =~ ^[A-Za-z0-9_]+$ ]] || refuse "expected database name must match [A-Za-z0-9_]+"
[ -n "${PGHOST:-}" ] && [ -n "${PGUSER:-}" ] && [ -n "${PGDATABASE:-}" ] || refuse "PGHOST, PGUSER and PGDATABASE must be set"
[ "$PGDATABASE" = "$EXPECTED_DB" ] || refuse "PGDATABASE does not equal the expected database name"
[ -n "${DATABASE_URL:-}" ] || refuse "DATABASE_URL must be set (Alembic uses it)"
for forbidden in PGSERVICE PGSERVICEFILE PGHOSTADDR; do
    [ -z "${!forbidden:-}" ] || refuse "unset $forbidden: it can override the validated connection settings"
done
# Session-level advisory locks (SR-04/SR-07) need a direct or session-mode connection. Supabase's transaction-mode pooler
# (port 6543) and any pgbouncer-style endpoint cannot hold them reliably, so they are refused outright; the lock holder
# additionally verifies at run time that the answering backend still holds the lock.
URL_AUTHORITY="${DATABASE_URL#*://}"; URL_AUTHORITY="${URL_AUTHORITY#*@}"; URL_AUTHORITY="${URL_AUTHORITY%%[/?]*}"
URL_PORT=""; case "$URL_AUTHORITY" in *:*) URL_PORT="${URL_AUTHORITY##*:}" ;; esac
if [ "${PGPORT:-5432}" = "6543" ] || [ "$URL_PORT" = "6543" ] || [[ "$PGHOST $URL_AUTHORITY" == *pgbouncer* ]]; then
    refuse "a transaction-mode pooler (port 6543 / pgbouncer) cannot hold the migration lock: use the direct or session-mode endpoint for both PG* and DATABASE_URL"
fi

# Disposable local test mode (it relaxes TLS and allows the MIGRATION_PYTHON test double). EVERY condition must hold:
# the explicit flag, a local PG* host, a local DATABASE_URL host, and an expected database whose name ends in `_test`.
# Merely being on localhost is never enough (SR-03).
LOCAL_TEST_MODE=no
URL_HOST="${DATABASE_URL#*://}"; URL_HOST="${URL_HOST#*@}"; URL_HOST="${URL_HOST%%[/?:]*}"
if [ "${ALLOW_INSECURE_LOCAL_TEST:-}" = "1" ] \
   && { [ "$PGHOST" = "localhost" ] || [ "$PGHOST" = "127.0.0.1" ]; } \
   && { [ "$URL_HOST" = "localhost" ] || [ "$URL_HOST" = "127.0.0.1" ]; } \
   && [[ "$EXPECTED_DB" =~ ^[A-Za-z0-9_]*_test$ ]]; then
    LOCAL_TEST_MODE=yes
    echo "WARNING: disposable local TEST MODE (relaxed TLS, interpreter override allowed). Never use for a real database." >&2
fi
[ -z "${MIGRATION_PYTHON:-}" ] || [ "$LOCAL_TEST_MODE" = "yes" ] || refuse "MIGRATION_PYTHON is only accepted in the disposable local test mode (local hosts and a *_test database)"
case "$DATABASE_URL" in
    *[Ss][Ss][Ll][Mm][Oo][Dd][Ee]=disable*|*[Ss][Ss][Ll][Mm][Oo][Dd][Ee]=allow*|*[Ss][Ss][Ll][Mm][Oo][Dd][Ee]=prefer*)
        [ "$LOCAL_TEST_MODE" = "yes" ] || refuse "DATABASE_URL must not weaken TLS (sslmode disable, allow or prefer)" ;;
esac
[ -x "$PY" ] || refuse "python interpreter not found (expected $API_DIR/.venv/bin/python)"
command -v psql >/dev/null 2>&1 || refuse "psql is required"
command -v pg_restore >/dev/null 2>&1 || refuse "pg_restore is required (it verifies the backup file)"
[ -n "${BACKUP_EVIDENCE_FILE:-}" ] || refuse "BACKUP_EVIDENCE_FILE must name the backup and restore-verification receipt"
[ -n "${AUTHORIZED_TARGET_PIN:-}" ] && [ -n "${AUTHORIZED_TARGET_PIN_ID:-}" ] \
    || refuse "AUTHORIZED_TARGET_PIN and AUTHORIZED_TARGET_PIN_ID must name the authorized target (create_target_pin.sh)"

# TLS for BOTH connection paths (libpq's PGSSLMODE also governs the Alembic connection when the URL
# names no sslmode). A plain connection is accepted only to localhost, for the disposable test databases.
case "${PGSSLMODE:-require}" in
    require|verify-ca|verify-full) ;;
    *)
        [ "$LOCAL_TEST_MODE" = "yes" ] || refuse "PGSSLMODE must be require, verify-ca or verify-full (relaxed TLS only in the disposable local test mode)"
        ;;
esac
export PGSSLMODE="${PGSSLMODE:-require}"

export PGCONNECT_TIMEOUT=10
export PGAPPNAME="vf-guarded-migration-$TARGET"
export PGOPTIONS="-c lock_timeout=5000 -c statement_timeout=60000"

# --- 1b. backup evidence (local files only; no database is contacted) --------------------------
# The receipt must have been produced by verify_backup_restore.sh (sealed, performed restore + preflight on a
# disposable database) and backup_evidence.py re-inspects the dump itself: archive header database, alembic_version
# data, required tables, SHA-256, age. It prints DUMP_SERVER_MAJOR on success.
case "$TARGET" in
    a7c3e91d5b24) REQUIRED_TABLES="alembic_version,financial_rules,rule_executions" ;;
    c4d8a2f6e193) REQUIRED_TABLES="alembic_version,financial_rules,rule_executions,rule_alerts" ;;
    b8e2c5d1f739|e4a8c2d91b36) REQUIRED_TABLES="alembic_version,financial_rules,rule_executions,rule_alerts,alert_dispatch_progress,income,expenses" ;;
    a3f9d7c25e84) REQUIRED_TABLES="alembic_version,financial_rules,rule_executions,rule_alerts,alert_dispatch_progress,income,expenses,future_obligations" ;;
esac
ERR_FILE="$(mktemp)" || stop "cannot create a private temporary file"
EVIDENCE_OUT="$("$PY" "$DIR/backup_evidence.py" check-receipt "$BACKUP_EVIDENCE_FILE" "$TARGET" "$EXPECTED_DB" "$PARENT" "$REQUIRED_TABLES" "$AUTHORIZED_TARGET_PIN_ID" 2>"$ERR_FILE")" \
    || stop "backup evidence rejected: $(head -c 200 "$ERR_FILE" | head -n 1)"
DUMP_MAJOR="$(printf '%s\n' "$EVIDENCE_OUT" | sed -n 's/^DUMP_SERVER_MAJOR=//p')"
[[ "$DUMP_MAJOR" =~ ^[0-9]+$ ]] || stop "backup evidence rejected: unreadable server version"
BACKUP_MANIFEST="$(printf '%s\n' "$EVIDENCE_OUT" | sed -n 's/^MANIFEST_FILE=//p')"
[ -n "$BACKUP_MANIFEST" ] || stop "backup evidence rejected: no source manifest"
# F-07: the digest the receipt records for the manifest and the receipt's own absolute path. The migration process verifies the
# manifest bytes against that digest, and the digest against the receipt, when it opens the manifest.
BACKUP_MANIFEST_SHA256="$(printf '%s\n' "$EVIDENCE_OUT" | sed -n 's/^MANIFEST_SHA256=//p')"
[[ "$BACKUP_MANIFEST_SHA256" =~ ^[0-9a-f]{64}$ ]] || stop "backup evidence rejected: unreadable manifest digest"
BACKUP_RECEIPT="$(printf '%s\n' "$EVIDENCE_OUT" | sed -n 's/^RECEIPT_FILE=//p')"
[[ "$BACKUP_RECEIPT" == /* ]] || stop "backup evidence rejected: unreadable receipt path"
# F-02: the migration process runs in another directory, so the pin it re-verifies needs an absolute path.
case "$AUTHORIZED_TARGET_PIN" in
    /*) TARGET_PIN_FILE="$AUTHORIZED_TARGET_PIN" ;;
    *)  TARGET_PIN_FILE="$PWD/$AUTHORIZED_TARGET_PIN" ;;
esac
FACTS_FILE="$(mktemp)" || stop "cannot create a private temporary file"

# The connected database must be the one the owner authorized (identity read through PG*; the DATABASE_URL path is tied to
# it by the endpoint proof, and its host and port must be the authorized endpoint as well).
check_target() {
    psql -X -q -At -v ON_ERROR_STOP=1 -f "$DIR/identity_facts.sql" </dev/null >"$FACTS_FILE" 2>/dev/null \
        || stop "the identity of the target database could not be read"
    "$PY" "$DIR/source_evidence.py" pin-check "$FACTS_FILE" "$EXPECTED_DB" 2>"$ERR_FILE" \
        || stop "authorized target check failed: $(head -c 300 "$ERR_FILE" | head -n 1)"
}

# --- 2. endpoint proof -------------------------------------------------------------------------
FP_SQL="SELECT (SELECT oid FROM pg_database WHERE datname = current_database()), extract(epoch FROM pg_postmaster_start_time())::bigint, current_database(), current_user, current_setting('lock_timeout'), current_setting('statement_timeout')"

# Both connection paths must reach the same server instance and honour the timeouts. Sets VIA_URL;
# calls stop() (exit 11) itself, so it must not be used inside a command substitution.
take_proof() {
    VIA_PG="$(psql -X -q -At -v ON_ERROR_STOP=1 -c "$FP_SQL" </dev/null 2>/dev/null)" || stop "cannot query the server through the PG* variables"
    VIA_URL="$(cd "$API_DIR" && "$PY" - "$FP_SQL" <<'PY' 2>/dev/null
import os, sys
from sqlalchemy import create_engine, text
with create_engine(os.environ["DATABASE_URL"]).connect() as connection:
    print("|".join(str(value) for value in connection.execute(text(sys.argv[1])).one()))
PY
)" || stop "cannot query the server through DATABASE_URL"

    [ -n "$VIA_PG" ] && [ "$VIA_PG" = "$VIA_URL" ] || stop "the PG* variables and DATABASE_URL do not reach the same server and database"
    IFS='|' read -r _oid _start FP_DB _role FP_LOCK FP_STATEMENT <<<"$VIA_URL"
    [ "$FP_DB" = "$EXPECTED_DB" ] || stop "connected database is not the expected one"
    [ "$FP_LOCK" = "5s" ] || stop "lock_timeout is not 5s on this endpoint (a pooler may have dropped the startup options)"
    [ "$FP_STATEMENT" = "1min" ] || stop "statement_timeout is not 1min on this endpoint (a pooler may have dropped the startup options)"
}

# --- 3. current revision -----------------------------------------------------------------------
check_current() {
    CURRENT="$(cd "$API_DIR" && "$PY" -m alembic current 2>/dev/null)" || stop "alembic current failed"
    CURRENT_REVISIONS="$(printf '%s\n' "$CURRENT" | grep -Eo '^[0-9a-f]{12}' || true)"
    [ "$CURRENT_REVISIONS" = "$PARENT" ] || stop "alembic current is not exactly the parent revision $PARENT"
}

take_proof
FIRST_PROOF="$VIA_URL"
check_target

# The dump must come from a server of the same major version as the live one (a cheap server-identity cross-check).
LIVE_MAJOR="$(psql -X -q -At -v ON_ERROR_STOP=1 -c "SELECT current_setting('server_version_num')::int / 10000" </dev/null 2>/dev/null)" || stop "cannot read the server version"
[ "$LIVE_MAJOR" = "$DUMP_MAJOR" ] || stop "the dump was taken from a different PostgreSQL major version than this server"

# --- 2b. serialize concurrent runs (SR-04): one session-level advisory lock held until this process exits ----------
LOCK_STATUS="$(mktemp)" || stop "cannot create a private temporary file"
rm -f "$LOCK_STATUS"
( cd "$API_DIR" && exec "$PY" "$DIR/hold_migration_lock.py" "$LOCK_STATUS" ) >/dev/null 2>&1 &
LOCK_PID=$!
for _wait in $(seq 1 75); do [ -s "$LOCK_STATUS" ] && break; sleep 0.2; done
case "$(cat "$LOCK_STATUS" 2>/dev/null)" in
    LOCKED) ;;
    BUSY)   stop "another guarded migration run holds the lock on this database" ;;
    *)      stop "cannot take or verify the migration lock (is this a transaction-mode pooler? use the direct or session-mode endpoint)" ;;
esac
check_current

# --- 4. read-only preflight (the runner refuses DATABASE_URL, so it is removed for the checks only) ---
PREFLIGHT_OUT="$(env -u DATABASE_URL "$DIR/run_readonly_check.sh" "$PREFLIGHT" "$EXPECTED_DB")"; PREFLIGHT_STATUS=$?
printf '%s\n' "$PREFLIGHT_OUT"
[ "$PREFLIGHT_STATUS" -eq 0 ] || stop "the $PREFLIGHT did not PASS"
# The history baseline is validated here, BEFORE the upgrade: a post-check that refused it afterwards would leave a migrated
# database without its preservation proof.
HISTORY_BASELINE=""
case "$TARGET" in
    a7c3e91d5b24|c4d8a2f6e193) ;;
    *)
        HISTORY_BASELINE="$(printf '%s\n' "$PREFLIGHT_OUT" | awk -F'|' '/^ history_baseline /{gsub(/^ +| +$/, "", $4); print $4}')"
        [[ "$HISTORY_BASELINE" =~ ^v2\;cutoff=[0-9]+(\;[a-z_]+=[0-9]+/-?[0-9]+/-?[0-9]+/[0-9a-f]{32}/[0-9a-f]{32})+$ ]] \
            || stop "the $PREFLIGHT did not report a well-formed history baseline"
        ;;
esac

# --- 4b. repeat the identity and revision proof right before the upgrade (time-of-check window) ----
take_proof
[ "$VIA_URL" = "$FIRST_PROOF" ] || stop "the endpoint changed between the checks and the upgrade (different server instance)"
check_target
check_current
kill -0 "$LOCK_PID" 2>/dev/null || stop "the migration lock holder is gone"

# --- 5. the exact upgrade ----------------------------------------------------------------------
echo "applying exactly $TARGET"
# The upgrade runs as a child that is watched: if the lock holder disappears (connection lost, backend terminated, pooler
# surprise) the upgrade is terminated instead of continuing without the lock (one transaction: it rolls back).
# The trusted handoff to the migration process is set HERE, on its command line, from the values this script validated; an
# inherited variable of the same name is overridden. env.py re-verifies the target identity and the manifest bytes on its own
# connection from exactly these values and never consults AUTHORIZED_TARGET_PIN* (F-02, F-07).
( cd "$API_DIR" && VF_GUARDED_MIGRATION_FROM="$PARENT" VF_GUARDED_EXPECTED_DATABASE="$EXPECTED_DB" \
    VF_GUARDED_TARGET_PIN="$TARGET_PIN_FILE" VF_GUARDED_TARGET_PIN_ID="$AUTHORIZED_TARGET_PIN_ID" \
    VF_GUARDED_BACKUP_RECEIPT="$BACKUP_RECEIPT" VF_GUARDED_BACKUP_MANIFEST="$BACKUP_MANIFEST" \
    VF_GUARDED_BACKUP_MANIFEST_SHA256="$BACKUP_MANIFEST_SHA256" exec "$PY" -m alembic upgrade "$TARGET" ) >/dev/null 2>"$ERR_FILE" &
UPG_PID=$!
LOCK_LOST=no
while kill -0 "$UPG_PID" 2>/dev/null; do
    if ! kill -0 "$LOCK_PID" 2>/dev/null; then LOCK_LOST=yes; kill "$UPG_PID" 2>/dev/null; break; fi
    sleep 0.5
done
wait "$UPG_PID"; UPGRADE_STATUS=$?
UPG_PID=""
# What the database says now, on a new connection. A failed client does not prove a rolled back transaction: the connection
# can be lost after COMMIT. Prints "parent", "target" or "unknown".
revision_state() {
    local found
    found="$( (cd "$API_DIR" && "$PY" -m alembic current 2>/dev/null) | grep -Eo '^[0-9a-f]{12}' || true)"
    case "$found" in "$PARENT") echo parent ;; "$TARGET") echo target ;; *) echo unknown ;; esac
}
if [ "$LOCK_LOST" = yes ]; then
    case "$(revision_state)" in
        parent) STATE_TEXT="the revision reads as the parent $PARENT" ;;
        target) STATE_TEXT="the database IS at $TARGET: the migration was applied and is NOT verified" ;;
        *)      STATE_TEXT="the revision cannot be read: the outcome is unknown" ;;
    esac
    echo "STOP: the migration lock was lost during the upgrade and the upgrade process was terminated; $STATE_TEXT. Verify with the preflight and pg_stat_activity; do not retry blindly." >&2
    exit 14
fi
APPLIED_WITH_FAILURE=no
if [ "$UPGRADE_STATUS" -ne 0 ]; then
    # Only FIXED text is printed: Alembic/SQLAlchemy messages can contain hosts, roles, databases or a full URL, so
    # the captured stderr is classified by keyword and never echoed.
    if grep -q 'VF_MIGRATION_LOCK_BUSY' "$ERR_FILE"; then CAUSE="a database-level migration lock held by another migration (an earlier run may still be finishing: check the preflight and pg_stat_activity before any retry)"
    elif grep -q 'VF_MIGRATION_REVISION_CHANGED' "$ERR_FILE"; then CAUSE="a revision that changed after the checks (another migration finished first)"
    elif grep -q 'VF_MIGRATION_BACKUP_STALE' "$ERR_FILE"; then CAUSE="a stale backup (a public table changed after the snapshot: confirm that application writes are paused, then take and verify a new backup)"
    elif grep -q 'VF_MIGRATION_TARGET_MISMATCH' "$ERR_FILE"; then CAUSE="a migration connection that is not the authorized target (database, endpoint, oid, cluster or data differ from the pin: the target changed after the checks)"
    elif grep -qE 'VF_MIGRATION_TARGET_(HANDOFF_INVALID|PIN_INVALID|UNVERIFIABLE)|VF_MIGRATION_EVIDENCE_TOOLING_MISSING' "$ERR_FILE"; then CAUSE="a target identity that the migration connection could not verify (fail closed)"
    elif grep -q 'VF_MIGRATION_BACKUP_MANIFEST_MISSING' "$ERR_FILE"; then CAUSE="a missing source manifest"
    elif grep -q 'VF_MIGRATION_BACKUP_MANIFEST_INVALID' "$ERR_FILE"; then CAUSE="a source manifest that does not match the verified receipt (replaced, edited or mis-bound after the runner's checks)"
    elif grep -q 'VF_MIGRATION_DATA_CHANGED' "$ERR_FILE"; then CAUSE="the migration would have changed existing records (rolled back: stop and investigate)"
    elif grep -qiE 'transaction timeout' "$ERR_FILE"; then CAUSE="the total time limit of the migration transaction"
    elif grep -qiE 'lock timeout' "$ERR_FILE"; then CAUSE="a lock timeout (the table was busy)"
    elif grep -qiE 'statement timeout' "$ERR_FILE"; then CAUSE="a statement timeout"
    elif grep -qiE 'permission denied' "$ERR_FILE"; then CAUSE="a permission error"
    elif grep -qiE 'already exists' "$ERR_FILE"; then CAUSE="an object that already exists"
    elif grep -qiE 'could not (connect|translate)|connection (refused|reset|timed out)|server closed' "$ERR_FILE"; then CAUSE="a connection failure"
    else CAUSE="an unclassified error"; fi
    case "$(revision_state)" in
        parent)
            echo "alembic upgrade failed (exit $UPGRADE_STATUS): $CAUSE. The revision is still $PARENT: nothing was committed. Verify with the preflight." >&2
            exit 12 ;;
        target)
            echo "alembic upgrade failed (exit $UPGRADE_STATUS): $CAUSE. BUT the database IS at $TARGET: the migration was applied. Do not rerun. Running the post-checks." >&2
            APPLIED_WITH_FAILURE=yes ;;
        *)
            echo "alembic upgrade failed (exit $UPGRADE_STATUS): $CAUSE. OUTCOME UNKNOWN: the revision cannot be read. Do not rerun and do not assume a rollback; read the revision first." >&2
            exit 15 ;;
    esac
fi

# --- 6. post-checks ----------------------------------------------------------------------------
# Every post-check runs. A check that ran and reported a failed row is a CONFIRMED failure; one that could not be run or
# evaluated (connection, timeout, SQL error, refusal) is INCONCLUSIVE and says nothing about the data either way.
CONFIRMED=""; INCONCLUSIVE=""
for CHECK in $POSTCHECKS; do
    # Only the gate's own post-check compares against the baseline; the older gates' post-checks verify their own objects.
    CHECK_BASELINE=""
    [ "$CHECK" != "${PREFLIGHT%_preflight}_postcheck" ] || CHECK_BASELINE="$HISTORY_BASELINE"
    CHECK_OUT="$(env -u DATABASE_URL HISTORY_BASELINE="$CHECK_BASELINE" "$DIR/run_readonly_check.sh" "$CHECK" "$EXPECTED_DB")"; CHECK_STATUS=$?
    printf '%s\n' "$CHECK_OUT"
    [ "$CHECK_STATUS" -ne 0 ] || continue
    if [ "$CHECK_STATUS" -eq 10 ] && ! printf '%s\n' "$CHECK_OUT" | grep -q 'the run did not complete'; then
        CONFIRMED="$CONFIRMED $CHECK"
    else
        INCONCLUSIVE="$INCONCLUSIVE $CHECK"
    fi
done

if [ -n "$CONFIRMED" ]; then
    echo "MIGRATED to $TARGET, but these post-checks did not PASS:$CONFIRMED. Report, do not retry." >&2
    exit 13
fi
if [ -n "$INCONCLUSIVE" ]; then
    echo "MIGRATED to $TARGET; VERIFICATION INCONCLUSIVE: these post-checks could not run:$INCONCLUSIVE. This is not a confirmed violation. Keep writes paused and run them by hand; do not rerun the migration." >&2
    exit 15
fi
if [ "$APPLIED_WITH_FAILURE" = yes ]; then
    echo "MIGRATED to $TARGET and the post-checks passed, but the upgrade process reported a failure: report it before the next gate." >&2
    exit 15
fi

echo "RESULT: MIGRATED AND VERIFIED ($TARGET)"
exit 0
