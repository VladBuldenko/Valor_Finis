#!/usr/bin/env bash
# Takes the backup of one migration gate together with its source manifest (VF-MIGRATION-SAFETY R-01 to R-04). READ ONLY.
#
# Usage:   AUTHORIZED_TARGET_PIN=<pin> AUTHORIZED_TARGET_PIN_ID=<id> \
#          take_backup.sh <revision> <expected_database_name> <dump_out> <manifest_out>
#          (<revision> is the gate: a7c3e91d5b24 c4d8a2f6e193 b8e2c5d1f739 e4a8c2d91b36 or a3f9d7c25e84)
#
# 1. the connected database must be the authorized target (checked before anything is read from its tables);
# 2. one REPEATABLE READ transaction exports a snapshot; pg_dump uses THAT snapshot and the same transaction computes a row
#    count and full-row digest of every public table, so dump and manifest describe the same instant;
# 3. the source revision must be the gate's; the sealed manifest records the dump's SHA-256 and the server's snapshot time.
# A dump taken any other way has no manifest and cannot be verified. Nothing is written to the database.
#
# Scope: schema public only. Supabase auth, storage, roles and provider settings are NOT included (see
# verify_backup_restore.sh). Exit: 0 = dump and manifest written; 1 = failed (both removed); 64 = refused to start.
set -u
set -o pipefail
umask 077

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
refuse() { echo "REFUSED: $1" >&2; exit 64; }

[ "$#" -eq 4 ] || refuse "usage: take_backup.sh <revision> <expected_database_name> <dump_out> <manifest_out>"
TARGET="$1"; EXPECTED_DB="$2"; DUMP="$3"; MANIFEST="$4"
case "$TARGET" in
    a7c3e91d5b24) SOURCE="e0503e9ca9d3" ;;
    c4d8a2f6e193) SOURCE="a7c3e91d5b24" ;;
    b8e2c5d1f739) SOURCE="c4d8a2f6e193" ;;
    e4a8c2d91b36) SOURCE="b8e2c5d1f739" ;;
    a3f9d7c25e84) SOURCE="e4a8c2d91b36" ;;
    *) refuse "only revisions a7c3e91d5b24, c4d8a2f6e193, b8e2c5d1f739, e4a8c2d91b36 and a3f9d7c25e84 are supported" ;;
esac
for path in "$DUMP" "$MANIFEST"; do
    case "$path" in /*) ;; *) refuse "output paths must be absolute" ;; esac
    case "$path" in *[\"\$\`\\]*) refuse "output paths must not contain quotes, backslashes or dollar signs" ;; esac
    [ ! -e "$path" ] || refuse "an output path already exists"
done
. "$DIR/target_env.sh"
require_source_environment
command -v pg_dump >/dev/null 2>&1 || refuse "pg_dump is required"
[ -n "${AUTHORIZED_TARGET_PIN:-}" ] && [ -n "${AUTHORIZED_TARGET_PIN_ID:-}" ] \
    || refuse "AUTHORIZED_TARGET_PIN and AUTHORIZED_TARGET_PIN_ID must name the authorized target"

WORK="$(mktemp -d)" || refuse "cannot create a private temporary directory"
DONE=no
cleanup() { rm -rf "$WORK"; [ "$DONE" = yes ] || rm -f "$DUMP" "$MANIFEST"; }
trap cleanup EXIT
trap 'exit 130' INT; trap 'exit 143' TERM; trap 'exit 129' HUP
fail() { echo "BACKUP FAILED: $1" >&2; exit 1; }

export PGAPPNAME="vf-take-backup-$TARGET" PGOPTIONS="-c default_transaction_read_only=on"
# 1. authorized target, before any table is read
psql -X -q -At -v ON_ERROR_STOP=1 -f "$DIR/identity_facts.sql" </dev/null >"$WORK/identity" 2>/dev/null \
    || fail "the database identity could not be read"
REASON="$(python3 "$DIR/source_evidence.py" pin-check "$WORK/identity" "$EXPECTED_DB" 2>&1)" || fail "$REASON"
# 2. one snapshot: facts, dump, manifest
VF_DUMP_OUT="$DUMP" VF_DUMP_OK="$WORK/dump-ok" psql -X -q -At -v ON_ERROR_STOP=1 -f "$DIR/snapshot_backup.sql" </dev/null >"$WORK/snapshot" 2>/dev/null \
    || fail "the snapshot session failed"
[ -e "$WORK/dump-ok" ] && [ -s "$DUMP" ] || fail "pg_dump did not complete in the exported snapshot"
chmod 600 "$DUMP"
# 3. sealed manifest (identity re-checked from the snapshot session itself)
REASON="$(python3 "$DIR/source_evidence.py" manifest-write "$WORK/snapshot" "$TARGET" "$SOURCE" "$EXPECTED_DB" "$DUMP" "$MANIFEST" 2>&1)" \
    || fail "$REASON"
DONE=yes
echo "BACKUP WRITTEN: dump and source manifest of one snapshot (verify it with verify_backup_restore.sh)"
