-- One session, one snapshot (VF-MIGRATION-SAFETY R-01/R-02/R-03): the identity facts, the dump and the per-table manifest
-- all see exactly the same data. Run only by take_backup.sh, which sets VF_DUMP_OUT and VF_DUMP_OK in the environment.
-- pg_dump inherits the same libpq environment and imports the exported snapshot, which stays valid while this
-- transaction is open. SNAPSHOT_AT is the SERVER's clock: it is what "backup age" is measured from, never a file time.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '5min';
SET LOCAL lock_timeout = '5s';
SET LOCAL idle_in_transaction_session_timeout = 0;
SELECT pg_export_snapshot() AS snapshot_id \gset
SELECT 'SNAPSHOT_AT=' || to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYYMMDD"T"HH24MISS"Z"');
SELECT 'REVISION=' || string_agg(version_num, ',') FROM alembic_version;
\ir identity_facts.sql
\setenv VF_SNAPSHOT :snapshot_id
\! pg_dump --format=custom --schema=public --snapshot="$VF_SNAPSHOT" --file="$VF_DUMP_OUT" >/dev/null 2>&1 && : > "$VF_DUMP_OK"
\ir table_manifest.sql
ROLLBACK;
