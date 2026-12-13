# Shared connection-environment rules of create_target_pin.sh and take_backup.sh (sourced, never executed).
# Same rules as run_readonly_check.sh: libpq PG* only, no override files, TLS required except for a disposable local *_test
# database. The caller sets EXPECTED_DB and defines refuse().
require_source_environment() {
    [[ "$EXPECTED_DB" =~ ^[A-Za-z0-9_]+$ ]] || refuse "expected database name must match [A-Za-z0-9_]+"
    [ -n "${PGHOST:-}" ] && [ -n "${PGUSER:-}" ] && [ -n "${PGDATABASE:-}" ] || refuse "PGHOST, PGUSER and PGDATABASE must be set"
    [ "$PGDATABASE" = "$EXPECTED_DB" ] || refuse "PGDATABASE does not equal the expected database name"
    local forbidden
    for forbidden in PGSERVICE PGSERVICEFILE PGHOSTADDR; do
        [ -z "${!forbidden:-}" ] || refuse "unset $forbidden: it can override the validated connection settings"
    done
    [ -z "${DATABASE_URL:-}" ] || refuse "unset DATABASE_URL: this tool uses the libpq PG* variables only"
    if [ "${PGPORT:-5432}" = "6543" ] || [[ "$PGHOST" == *pgbouncer* ]]; then
        refuse "a transaction-mode pooler cannot hold a snapshot or identify the server: use the direct or session-mode endpoint"
    fi
    case "${PGSSLMODE:-require}" in
        require|verify-ca|verify-full) ;;
        *)
            { [ "${ALLOW_INSECURE_LOCAL_TEST:-}" = "1" ] && { [ "$PGHOST" = "localhost" ] || [ "$PGHOST" = "127.0.0.1" ]; } \
                && [[ "$EXPECTED_DB" =~ ^[A-Za-z0-9_]*_test$ ]]; } || refuse "PGSSLMODE must be require, verify-ca or verify-full"
            ;;
    esac
    export PGSSLMODE="${PGSSLMODE:-require}"
    export PGCONNECT_TIMEOUT=10
    command -v psql >/dev/null 2>&1 || refuse "psql is required"
    command -v python3 >/dev/null 2>&1 || refuse "python3 is required"
}
