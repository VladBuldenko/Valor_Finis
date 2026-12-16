-- Read-only identity facts of the connected database (VF-MIGRATION-SAFETY R-04/R-02). Included with \ir by
-- create_target_pin.sh, take_backup.sh and run_guarded_migration.sh; never run on its own. Prints KEY=VALUE lines with
-- no row content: ids are only ever hashed.
-- SYSTEM_IDENTIFIER is the cluster's unique initdb identifier. A role that may not read it cannot identify the server, so
-- the statement fails and every caller stops (there is deliberately no "unavailable" fallback).
SELECT 'DATABASE=' || current_database();
SELECT 'DBOID=' || oid FROM pg_database WHERE datname = current_database();
SELECT 'SERVER_MAJOR=' || current_setting('server_version_num')::int / 10000;
SELECT 'SYSTEM_IDENTIFIER=' || system_identifier FROM pg_control_system();
-- Data anchors: a hash of the (id, user_id) of the 20 oldest records. They tell two databases with the same shape apart
-- ('none' for an absent or empty table, which gives no evidence either way).
SELECT 'ANCHOR_income=' || CASE WHEN to_regclass('public.income') IS NULL THEN 'none' ELSE coalesce((xpath('/row/a/text()', query_to_xml(
    'SELECT md5(string_agg(k, '','' ORDER BY k)) AS a FROM (SELECT id::text || ''|'' || user_id::text AS k FROM public.income ORDER BY created_at, id LIMIT 20) AS s',
    false, true, '')))[1]::text, 'none') END;
SELECT 'ANCHOR_expenses=' || CASE WHEN to_regclass('public.expenses') IS NULL THEN 'none' ELSE coalesce((xpath('/row/a/text()', query_to_xml(
    'SELECT md5(string_agg(k, '','' ORDER BY k)) AS a FROM (SELECT id::text || ''|'' || user_id::text AS k FROM public.expenses ORDER BY created_at, id LIMIT 20) AS s',
    false, true, '')))[1]::text, 'none') END;
