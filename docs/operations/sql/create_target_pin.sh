#!/usr/bin/env bash
# Creates the AUTHORIZED TARGET PIN of one database (VF-MIGRATION-SAFETY R-04). READ ONLY.
#
# Usage:   create_target_pin.sh <expected_database_name> <pin_out>
#
# The OWNER runs this once, against the database they intend to authorize, after checking in the provider's dashboard that
# PGHOST is that project's direct endpoint, and quotes the printed PIN_ID in the written authorization. take_backup.sh and
# run_guarded_migration.sh then require AUTHORIZED_TARGET_PIN=<pin_out> and AUTHORIZED_TARGET_PIN_ID=<PIN_ID>.
# This step is the human act of choosing the target: the tool records what it is connected to and cannot know by itself that
# this is "production". There is no override flag.
#
# Exit: 0 = pin written; 1 = the database could not be identified; 64 = refused to start.
set -u
set -o pipefail
umask 077

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
refuse() { echo "REFUSED: $1" >&2; exit 64; }
fail() { echo "FAILED: $1" >&2; exit 1; }

[ "$#" -eq 2 ] || refuse "usage: create_target_pin.sh <expected_database_name> <pin_out>"
EXPECTED_DB="$1"; PIN_OUT="$2"
case "$PIN_OUT" in /*) ;; *) refuse "the pin path must be absolute" ;; esac
[ ! -e "$PIN_OUT" ] || refuse "the pin path already exists"
. "$DIR/target_env.sh"
require_source_environment

FACTS="$(mktemp)" || fail "cannot create a private temporary file"
trap 'rm -f "$FACTS"' EXIT
export PGAPPNAME="vf-create-target-pin" PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=2000"
psql -X -q -At -v ON_ERROR_STOP=1 -f "$DIR/identity_facts.sql" </dev/null >"$FACTS" 2>/dev/null \
    || fail "the database identity could not be read (connection, or no EXECUTE on pg_control_system)"
python3 "$DIR/source_evidence.py" pin-write "$FACTS" "$EXPECTED_DB" "$PIN_OUT" || fail "the pin was not written"
