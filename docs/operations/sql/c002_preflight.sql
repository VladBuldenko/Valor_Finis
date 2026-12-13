-- VF-MVP-CORE-002 (migration b8e2c5d1f739, income/expenses create idempotency) READ-ONLY production preflight.
--
-- Run it ONLY through run_readonly_check.sh, and only after the separate written authorization for this gate.
-- Required psql variables (the wrapper supplies them): expected_db, app_role, data_api_roles, require_roles,
-- history_baseline (empty unless the guarded runner passes the baseline taken by this gate's preflight).
--
-- Guarantees: the transaction is READ ONLY and is rolled back; no row content is selected (catalog metadata, counts and
-- aggregate digests only); every timeout is bounded. A failing statement aborts the run (ON_ERROR_STOP), which the
-- wrapper reports as STOP.
--
-- Output: one row per check (status OK / FAIL / INFO) and a final CLASSIFICATION row. INFO rows never gate.
-- Constraint definitions are compared with parentheses and whitespace removed (independent of how a PostgreSQL version
-- parenthesizes them); only constraint types p, u, c, f, x are compared (PostgreSQL 18 also lists NOT NULL as type n).
BEGIN READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '60s';
-- The text form of a row (used by the value digests) must not depend on server or operator configuration.
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';
SET LOCAL intervalstyle = 'postgres';
SET LOCAL extra_float_digits = 1;
SET LOCAL bytea_output = 'hex';
SET LOCAL row_security = off;

WITH
activity AS (
    SELECT * FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()
),
roles AS (
    SELECT rolname, rolsuper FROM pg_roles WHERE rolname = ANY (string_to_array(:'data_api_roles', ','))
),
tbls AS (SELECT oid FROM (VALUES (to_regclass('public.income')), (to_regclass('public.expenses'))) AS v(oid) WHERE oid IS NOT NULL),
-- Every (role, privilege) a Data API role holds EFFECTIVELY on a gate table or its columns: has_*_privilege resolves
-- role membership (INHERIT), PUBLIC, ownership, column grants and superuser; the ACL branch is privilege-list independent
-- (any ACL entry, including privilege types a newer PostgreSQL adds, such as MAINTAIN in 17).
role_access AS (
    SELECT r.rolname, 'table ' || p || ' ' || t.oid::regclass::text AS privilege
    FROM roles r CROSS JOIN tbls t, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
    WHERE has_table_privilege(r.rolname, t.oid, p)
    UNION ALL
    SELECT r.rolname, 'column ' || p || ' ' || t.oid::regclass::text
    FROM roles r CROSS JOIN tbls t, unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
    WHERE has_any_column_privilege(r.rolname, t.oid, p)
    UNION ALL
    SELECT r.rolname, 'acl ' || c.relname || ' ' || a.privilege_type
    FROM roles r, pg_class c,
         aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
    WHERE c.oid IN (SELECT oid FROM tbls) AND a.grantee <> 0 AND pg_has_role(r.rolname, a.grantee, 'MEMBER')
    UNION ALL
    SELECT r.rolname, 'superuser' FROM roles r WHERE r.rolsuper
),
public_access AS (
    SELECT c.relname, a.privilege_type
    FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
    WHERE c.oid IN (SELECT oid FROM tbls) AND a.grantee = 0
),
grantees AS (
    SELECT string_agg(DISTINCT CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(a.grantee) END, ',') AS names
    FROM pg_class c, aclexplode(coalesce(c.relacl, acldefault('r'::"char", c.relowner))) a
    WHERE c.oid IN (SELECT oid FROM tbls)
),
-- HISTORY BASELINE (aggregates only, never row content). Per table, over the rows older than the cutoff: their number,
-- an order-independent digest of their identity (id, user_id, created_at) and one of EVERY pre-existing column
-- (amounts, dates, currencies, descriptions...); plus the MD5 of the column specification and of owner + table/column
-- ACL + RLS flags. A user who edits or deletes an old record between preflight and postcheck also makes the postcheck
-- STOP: it cannot tell that apart from damage (the migration's own effect is proven separately, inside its
-- transaction, by app/db/migration_integrity.py). The preflight emits the baseline as the INFO row
-- history_baseline; the guarded runner hands it to this gate's postcheck, which recomputes the same values with the
-- cutoff taken from the baseline. The cutoff is one minute in the past so a row still being committed is excluded.
cut AS (SELECT floor(extract(epoch FROM now()))::bigint - 60 AS c),
hist_income AS (SELECT CASE WHEN to_regclass('public.income') IS NOT NULL THEN ((xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.income WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::bigint ELSE 0 END AS n, CASE WHEN to_regclass('public.income') IS NOT NULL THEN ((xpath('/row/h/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(id::text || ''|'' || user_id::text || ''|'' || extract(epoch FROM created_at)::text, 0)::numeric), 0) AS h FROM public.income WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS h),
val_income AS (SELECT CASE WHEN to_regclass('public.income') IS NOT NULL THEN ((xpath('/row/v/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(ROW(%s)::text, 0)::numeric), 0) AS v FROM public.income WHERE created_at < to_timestamp(%s)', (SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = to_regclass('public.income') AND attnum > 0 AND NOT attisdropped AND attname NOT LIKE 'client\_request%'), coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS v),
snap_income AS (SELECT (SELECT n FROM hist_income) AS n, (SELECT h FROM hist_income) AS h, (SELECT v FROM val_income) AS v, md5(coalesce((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.income') AND a.attnum > 0 AND NOT a.attisdropped AND a.attname NOT LIKE 'client\_request%'), '')) AS cols, (SELECT md5(coalesce(c.relacl::text, '-') || '|' || pg_get_userbyid(c.relowner) || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || coalesce((SELECT string_agg(a.attname || '=' || a.attacl::text, '|' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL), '-')) FROM pg_class c WHERE c.oid = to_regclass('public.income')) AS acl),
hist_expenses AS (SELECT CASE WHEN to_regclass('public.expenses') IS NOT NULL THEN ((xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.expenses WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::bigint ELSE 0 END AS n, CASE WHEN to_regclass('public.expenses') IS NOT NULL THEN ((xpath('/row/h/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(id::text || ''|'' || user_id::text || ''|'' || extract(epoch FROM created_at)::text, 0)::numeric), 0) AS h FROM public.expenses WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS h),
val_expenses AS (SELECT CASE WHEN to_regclass('public.expenses') IS NOT NULL THEN ((xpath('/row/v/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(ROW(%s)::text, 0)::numeric), 0) AS v FROM public.expenses WHERE created_at < to_timestamp(%s)', (SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = to_regclass('public.expenses') AND attnum > 0 AND NOT attisdropped AND attname NOT LIKE 'client\_request%'), coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS v),
snap_expenses AS (SELECT (SELECT n FROM hist_expenses) AS n, (SELECT h FROM hist_expenses) AS h, (SELECT v FROM val_expenses) AS v, md5(coalesce((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.expenses') AND a.attnum > 0 AND NOT a.attisdropped AND a.attname NOT LIKE 'client\_request%'), '')) AS cols, (SELECT md5(coalesce(c.relacl::text, '-') || '|' || pg_get_userbyid(c.relowner) || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || coalesce((SELECT string_agg(a.attname || '=' || a.attacl::text, '|' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL), '-')) FROM pg_class c WHERE c.oid = to_regclass('public.expenses')) AS acl),
checks(ord, check_name, gating, ok, expected, actual) AS (
    VALUES
    (1, 'transaction_read_only', true,
        current_setting('transaction_read_only') = 'on', 'on', current_setting('transaction_read_only')),
    (2, 'database_name', true,
        current_database() = :'expected_db', :'expected_db', current_database()),
    (3, 'server_version_num_ge_150000', true,
        current_setting('server_version_num')::int >= 150000, '>= 150000', current_setting('server_version_num')),
    (4, 'alembic_version_rows', true,
        (SELECT count(*) FROM alembic_version) = 1, '1', (SELECT count(*)::text FROM alembic_version)),
    (5, 'alembic_revision_is_c4d8_parent', true,
        (SELECT min(version_num) FROM alembic_version) IN ('c4d8a2f6e193'), 'c4d8a2f6e193', coalesce((SELECT min(version_num) FROM alembic_version), '<none>')),
    (6, 'income_is_an_ordinary_permanent_table', true,
        (SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.income') AND relkind = 'r' AND relpersistence = 'p') = 1, 'ordinary permanent table', coalesce((SELECT relkind::text || relpersistence::text FROM pg_class WHERE oid = to_regclass('public.income')), '<missing>')),
    (7, 'expenses_is_an_ordinary_permanent_table', true,
        (SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.expenses') AND relkind = 'r' AND relpersistence = 'p') = 1, 'ordinary permanent table', coalesce((SELECT relkind::text || relpersistence::text FROM pg_class WHERE oid = to_regclass('public.expenses')), '<missing>')),
    (8, 'income_and_expenses_have_the_key_columns', true,
        (SELECT count(*) FROM pg_attribute WHERE attrelid IN (to_regclass('public.income'), to_regclass('public.expenses')) AND attname IN ('id', 'user_id', 'created_at') AND NOT attisdropped) = 6, '6', (SELECT count(*)::text FROM pg_attribute WHERE attrelid IN (to_regclass('public.income'), to_regclass('public.expenses')) AND attname IN ('id', 'user_id', 'created_at') AND NOT attisdropped)),
    (9, 'previous_gates_objects_exist', true,
        to_regclass('public.rule_alerts') IS NOT NULL AND to_regclass('public.alert_dispatch_progress') IS NOT NULL, 'true', (to_regclass('public.rule_alerts') IS NOT NULL AND to_regclass('public.alert_dispatch_progress') IS NOT NULL)::text),
    (10, 'new_columns_absent_on_income_and_expenses', true,
        (SELECT count(*) FROM pg_attribute WHERE attrelid IN (to_regclass('public.income'), to_regclass('public.expenses')) AND attname LIKE 'client\_request%' AND NOT attisdropped) = 0, '0', (SELECT count(*)::text FROM pg_attribute WHERE attrelid IN (to_regclass('public.income'), to_regclass('public.expenses')) AND attname LIKE 'client\_request%' AND NOT attisdropped)),
    (11, 'no_partial_constraints_or_indexes_any_schema', true,
        (SELECT count(*) FROM pg_constraint WHERE conname IN ('uq_income_user_id_client_request_id', 'ck_income_client_request_all_or_none', 'uq_expenses_user_id_client_request_id', 'ck_expenses_client_request_all_or_none')) + (SELECT count(*) FROM pg_class WHERE relname IN ('uq_income_user_id_client_request_id', 'uq_expenses_user_id_client_request_id')) = 0, '0', ((SELECT count(*) FROM pg_constraint WHERE conname IN ('uq_income_user_id_client_request_id', 'ck_income_client_request_all_or_none', 'uq_expenses_user_id_client_request_id', 'ck_expenses_client_request_all_or_none')) + (SELECT count(*) FROM pg_class WHERE relname IN ('uq_income_user_id_client_request_id', 'uq_expenses_user_id_client_request_id')))::text),
    (12, 'runner_owns_income_and_expenses', true,
        coalesce((SELECT pg_has_role(current_user, relowner, 'USAGE') FROM pg_class WHERE oid = to_regclass('public.income')), false) AND coalesce((SELECT pg_has_role(current_user, relowner, 'USAGE') FROM pg_class WHERE oid = to_regclass('public.expenses')), false), 'true', (coalesce((SELECT pg_has_role(current_user, relowner, 'USAGE') FROM pg_class WHERE oid = to_regclass('public.income')), false) AND coalesce((SELECT pg_has_role(current_user, relowner, 'USAGE') FROM pg_class WHERE oid = to_regclass('public.expenses')), false))::text),
    (13, 'sessions_idle_in_transaction', true,
        (SELECT count(*) FROM activity WHERE state LIKE 'idle in transaction%') = 0, '0', (SELECT count(*)::text FROM activity WHERE state LIKE 'idle in transaction%')),
    (14, 'transactions_older_than_5_minutes', true,
        (SELECT count(*) FROM activity WHERE xact_start < now() - interval '5 minutes') = 0, '0', (SELECT count(*)::text FROM activity WHERE xact_start < now() - interval '5 minutes')),
    (15, 'prepared_transactions', true,
        (SELECT count(*) FROM pg_prepared_xacts WHERE database = current_database()) = 0, '0', (SELECT count(*)::text FROM pg_prepared_xacts WHERE database = current_database())),
    (16, 'ungranted_locks', true,
        (SELECT count(*) FROM pg_locks WHERE NOT granted) = 0, '0', (SELECT count(*)::text FROM pg_locks WHERE NOT granted)),
    (17, 'locks_on_gate_tables_that_conflict_with_the_migration', true,
        (SELECT count(*) FROM pg_locks l WHERE l.locktype = 'relation' AND (l.relation = to_regclass('public.income') OR l.relation = to_regclass('public.expenses')) AND l.pid <> pg_backend_pid() AND l.mode IN ('RowExclusiveLock','ShareUpdateExclusiveLock','ShareLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock')) = 0, '0', (SELECT count(*) FROM pg_locks l WHERE l.locktype = 'relation' AND (l.relation = to_regclass('public.income') OR l.relation = to_regclass('public.expenses')) AND l.pid <> pg_backend_pid() AND l.mode IN ('RowExclusiveLock','ShareUpdateExclusiveLock','ShareLock','ShareRowExclusiveLock','ExclusiveLock','AccessExclusiveLock'))::text),
    (18, 'runner_can_see_all_sessions', true,
        coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) OR pg_has_role(current_user, 'pg_read_all_stats', 'USAGE'), 'superuser or pg_read_all_stats', CASE WHEN coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = current_user), false) OR pg_has_role(current_user, 'pg_read_all_stats', 'USAGE') THEN 'yes' ELSE 'no' END),
    (19, 'data_api_roles_present', :'require_roles' = 'yes',
        (SELECT count(*) FROM pg_roles WHERE rolname = ANY (string_to_array(:'data_api_roles', ','))) = cardinality(string_to_array(:'data_api_roles', ',')), cardinality(string_to_array(:'data_api_roles', ','))::text, (SELECT count(*)::text FROM pg_roles WHERE rolname = ANY (string_to_array(:'data_api_roles', ',')))),
    (20, 'no_effective_data_api_access_on_gate_tables', true,
        NOT EXISTS (SELECT 1 FROM role_access), '0', (SELECT count(*)::text FROM role_access)),
    (21, 'no_public_access_on_gate_tables', true,
        NOT EXISTS (SELECT 1 FROM public_access), '0', (SELECT count(*)::text FROM public_access)),
    (22, 'server_version', false, false, '-', split_part(version(), ' on ', 1)),
    (23, 'connected_role', false, false, '-', current_user::text),
    (24, 'database_size', false, false, '-', pg_size_pretty(pg_database_size(current_database()))),
    (25, 'row_level_security_state:income', false, false, '-', coalesce((SELECT relrowsecurity::text FROM pg_class WHERE oid = to_regclass('public.income')), '<absent>')),
    (26, 'row_level_security_state:expenses', false, false, '-', coalesce((SELECT relrowsecurity::text FROM pg_class WHERE oid = to_regclass('public.expenses')), '<absent>')),
    (27, 'table_size:income', false, false, '-', coalesce((SELECT pg_size_pretty(pg_total_relation_size(to_regclass('public.income')))), '<absent>')),
    (28, 'table_size:expenses', false, false, '-', coalesce((SELECT pg_size_pretty(pg_total_relation_size(to_regclass('public.expenses')))), '<absent>')),
    (29, 'row_count:income', false, false, '-', CASE WHEN to_regclass('public.income') IS NULL THEN '<missing>' ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.income', false, true, '')))[1]::text END),
    (30, 'row_count:expenses', false, false, '-', CASE WHEN to_regclass('public.expenses') IS NULL THEN '<missing>' ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.expenses', false, true, '')))[1]::text END),
    (31, 'history_baseline', false, false, '-', 'v2;cutoff=' || (SELECT c FROM cut) || ';income=' || (SELECT n || '/' || h || '/' || v || '/' || cols || '/' || acl FROM snap_income) || ';expenses=' || (SELECT n || '/' || h || '/' || v || '/' || cols || '/' || acl FROM snap_expenses))
)
SELECT check_name, status, expected, actual FROM (
    SELECT ord, check_name,
           CASE WHEN coalesce(ok, false) THEN 'OK' WHEN gating THEN 'FAIL' ELSE 'INFO' END AS status,
           expected, actual
    FROM checks
    UNION ALL
    SELECT 999, 'CLASSIFICATION',
           CASE WHEN bool_and(coalesce(ok, false) OR NOT gating) THEN 'PASS' ELSE 'STOP' END,
           'every gating check OK', count(*) FILTER (WHERE gating AND NOT coalesce(ok, false)) || ' gating failure(s)'
    FROM checks
) AS report
ORDER BY ord;

ROLLBACK;
