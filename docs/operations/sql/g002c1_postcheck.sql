-- VF-GOALS-PLANNING-002C1 (migration e4a8c2d91b36) READ-ONLY post-migration verification.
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
roles AS (
    SELECT rolname, rolsuper FROM pg_roles WHERE rolname = ANY (string_to_array(:'data_api_roles', ','))
),
tbls AS (SELECT oid FROM (VALUES (to_regclass('public.future_obligations'))) AS v(oid) WHERE oid IS NOT NULL),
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
cut AS (SELECT nullif(split_part(split_part(:'history_baseline', 'cutoff=', 2), ';', 1), '')::bigint AS c),
hist_income AS (SELECT CASE WHEN to_regclass('public.income') IS NOT NULL THEN ((xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.income WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::bigint ELSE 0 END AS n, CASE WHEN to_regclass('public.income') IS NOT NULL THEN ((xpath('/row/h/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(id::text || ''|'' || user_id::text || ''|'' || extract(epoch FROM created_at)::text, 0)::numeric), 0) AS h FROM public.income WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS h),
val_income AS (SELECT CASE WHEN to_regclass('public.income') IS NOT NULL THEN ((xpath('/row/v/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(ROW(%s)::text, 0)::numeric), 0) AS v FROM public.income WHERE created_at < to_timestamp(%s)', (SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = to_regclass('public.income') AND attnum > 0 AND NOT attisdropped), coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS v),
snap_income AS (SELECT (SELECT n FROM hist_income) AS n, (SELECT h FROM hist_income) AS h, (SELECT v FROM val_income) AS v, md5(coalesce((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.income') AND a.attnum > 0 AND NOT a.attisdropped), '')) AS cols, (SELECT md5(coalesce(c.relacl::text, '-') || '|' || pg_get_userbyid(c.relowner) || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || coalesce((SELECT string_agg(a.attname || '=' || a.attacl::text, '|' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL), '-')) FROM pg_class c WHERE c.oid = to_regclass('public.income')) AS acl),
hist_expenses AS (SELECT CASE WHEN to_regclass('public.expenses') IS NOT NULL THEN ((xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.expenses WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::bigint ELSE 0 END AS n, CASE WHEN to_regclass('public.expenses') IS NOT NULL THEN ((xpath('/row/h/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(id::text || ''|'' || user_id::text || ''|'' || extract(epoch FROM created_at)::text, 0)::numeric), 0) AS h FROM public.expenses WHERE created_at < to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS h),
val_expenses AS (SELECT CASE WHEN to_regclass('public.expenses') IS NOT NULL THEN ((xpath('/row/v/text()', query_to_xml(format('SELECT coalesce(sum(hashtextextended(ROW(%s)::text, 0)::numeric), 0) AS v FROM public.expenses WHERE created_at < to_timestamp(%s)', (SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = to_regclass('public.expenses') AND attnum > 0 AND NOT attisdropped), coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text)::numeric ELSE 0 END AS v),
snap_expenses AS (SELECT (SELECT n FROM hist_expenses) AS n, (SELECT h FROM hist_expenses) AS h, (SELECT v FROM val_expenses) AS v, md5(coalesce((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.expenses') AND a.attnum > 0 AND NOT a.attisdropped), '')) AS cols, (SELECT md5(coalesce(c.relacl::text, '-') || '|' || pg_get_userbyid(c.relowner) || '|' || c.relrowsecurity::text || '|' || c.relforcerowsecurity::text || '|' || coalesce((SELECT string_agg(a.attname || '=' || a.attacl::text, '|' ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL), '-')) FROM pg_class c WHERE c.oid = to_regclass('public.expenses')) AS acl),
bl_income AS (SELECT split_part(e, '=', 2) AS v FROM unnest(string_to_array(:'history_baseline', ';')) e WHERE e LIKE 'income=%'),
bl_expenses AS (SELECT split_part(e, '=', 2) AS v FROM unnest(string_to_array(:'history_baseline', ';')) e WHERE e LIKE 'expenses=%'),
checks(ord, check_name, gating, ok, expected, actual) AS (
    VALUES
    (1, 'transaction_read_only', true,
        current_setting('transaction_read_only') = 'on', 'on', current_setting('transaction_read_only')),
    (2, 'database_name', true,
        current_database() = :'expected_db', :'expected_db', current_database()),
    (3, 'alembic_version_rows', true,
        (SELECT count(*) FROM alembic_version) = 1, '1', (SELECT count(*)::text FROM alembic_version)),
    (4, 'alembic_revision_is_e4a8_or_later', true,
        (SELECT min(version_num) FROM alembic_version) IN ('e4a8c2d91b36', 'a3f9d7c25e84'), 'e4a8c2d91b36 or a3f9d7c25e84', coalesce((SELECT min(version_num) FROM alembic_version), '<none>')),
    (5, 'future_obligations_is_an_ordinary_permanent_table', true,
        (SELECT count(*) FROM pg_class WHERE oid = to_regclass('public.future_obligations') AND relkind = 'r' AND relpersistence = 'p') = 1, 'ordinary permanent table', coalesce((SELECT relkind::text || relpersistence::text FROM pg_class WHERE oid = to_regclass('public.future_obligations')), '<missing>')),
    (6, 'exactly_fourteen_columns_with_types_nullability_defaults', true,
        (SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.future_obligations') AND a.attnum > 0 AND NOT a.attisdropped) = 'id:uuid:NOT NULL:|user_id:uuid:NOT NULL:|name:character varying(100):NOT NULL:|description:character varying(500):NULL:|schedule:character varying(10):NOT NULL:|amount:numeric(12,2):NOT NULL:|currency:character varying(3):NOT NULL:|first_due_date:date:NOT NULL:|final_due_date:date:NULL:|status:character varying(10):NOT NULL:''active''::character varying|client_request_id:uuid:NULL:|client_request_fingerprint:character varying(64):NULL:|created_at:timestamp with time zone:NOT NULL:now()|updated_at:timestamp with time zone:NOT NULL:now()', '14 columns as migrated', coalesce((SELECT string_agg(a.attname || ':' || format_type(a.atttypid, a.atttypmod) || ':' || CASE WHEN a.attnotnull THEN 'NOT NULL' ELSE 'NULL' END || ':' || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum WHERE a.attrelid = to_regclass('public.future_obligations') AND a.attnum > 0 AND NOT a.attisdropped), '<none>')),
    (7, 'constraints_pk_unique_and_ten_checks_all_validated_no_foreign_keys', true,
        (SELECT string_agg(conname || ':' || contype::text || ':' || convalidated::text || ':' || regexp_replace(pg_get_constraintdef(oid), '[()[:space:]]', '', 'g'), '|' ORDER BY conname) FROM pg_constraint WHERE conrelid = to_regclass('public.future_obligations') AND contype IN ('p', 'u', 'c', 'f', 'x') AND (conname <> 'uq_future_obligations_id_user_id')) = 'ck_future_obligations_amount_positive:c:true:CHECKamount>0::numeric|ck_future_obligations_client_request_all_or_none:c:true:CHECKclient_request_idISNULL=client_request_fingerprintISNULL|ck_future_obligations_currency_format:c:true:CHECKcurrency::text~''^[A-Z]{3}$''::text|ck_future_obligations_final_due_date_range:c:true:CHECKfinal_due_dateISNULLORfinal_due_date>=''2000-01-01''::dateANDfinal_due_date<=''2100-12-31''::date|ck_future_obligations_final_not_before_first:c:true:CHECKfinal_due_dateISNULLORfinal_due_date>=first_due_date|ck_future_obligations_first_due_date_range:c:true:CHECKfirst_due_date>=''2000-01-01''::dateANDfirst_due_date<=''2100-12-31''::date|ck_future_obligations_name_not_blank:c:true:CHECKlengthbtrimname::text>0|ck_future_obligations_one_time_has_no_final:c:true:CHECKschedule::text<>''one_time''::textORfinal_due_dateISNULL|ck_future_obligations_schedule_valid:c:true:CHECKschedule::text=ANYARRAY[''one_time''::charactervarying,''monthly''::charactervarying]::text[]|ck_future_obligations_status_valid:c:true:CHECKstatus::text=ANYARRAY[''active''::charactervarying,''archived''::charactervarying]::text[]|future_obligations_pkey:p:true:PRIMARYKEYid|uq_future_obligations_user_id_client_request_id:u:true:UNIQUEuser_id,client_request_id', '12 validated constraints', coalesce((SELECT string_agg(conname || ':' || contype::text || ':' || convalidated::text || ':' || regexp_replace(pg_get_constraintdef(oid), '[()[:space:]]', '', 'g'), '|' ORDER BY conname) FROM pg_constraint WHERE conrelid = to_regclass('public.future_obligations') AND contype IN ('p', 'u', 'c', 'f', 'x') AND (conname <> 'uq_future_obligations_id_user_id')), '<none>')),
    (8, 'indexes_pk_unique_and_status_all_valid', true,
        (SELECT string_agg(i.indexname || ':' || split_part(i.indexdef, ' USING ', 2) || ':' || x.indisvalid::text || ':' || x.indisready::text, '|' ORDER BY i.indexname) FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname AND c.relnamespace = 'public'::regnamespace JOIN pg_index x ON x.indexrelid = c.oid WHERE i.schemaname = 'public' AND i.tablename = 'future_obligations' AND (i.indexname <> 'uq_future_obligations_id_user_id')) = 'future_obligations_pkey:btree (id):true:true|ix_future_obligations_user_id_status:btree (user_id, status):true:true|uq_future_obligations_user_id_client_request_id:btree (user_id, client_request_id):true:true', '3 valid btree indexes', coalesce((SELECT string_agg(i.indexname || ':' || split_part(i.indexdef, ' USING ', 2) || ':' || x.indisvalid::text || ':' || x.indisready::text, '|' ORDER BY i.indexname) FROM pg_indexes i JOIN pg_class c ON c.relname = i.indexname AND c.relnamespace = 'public'::regnamespace JOIN pg_index x ON x.indexrelid = c.oid WHERE i.schemaname = 'public' AND i.tablename = 'future_obligations' AND (i.indexname <> 'uq_future_obligations_id_user_id')), '<none>')),
    (9, 'owner_is_not_a_data_api_role', true,
        NOT EXISTS (SELECT 1 FROM pg_class c JOIN roles r ON r.rolname = pg_get_userbyid(c.relowner) WHERE c.oid = to_regclass('public.future_obligations')), 'false', EXISTS (SELECT 1 FROM pg_class c JOIN roles r ON r.rolname = pg_get_userbyid(c.relowner) WHERE c.oid = to_regclass('public.future_obligations'))::text),
    (10, 'application_role_exists', true,
        EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role'), 'true', EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role')::text),
    (11, 'application_role_can_read_write_future_obligations', true,
        coalesce(has_table_privilege(:'app_role', to_regclass('public.future_obligations'), 'SELECT') AND has_table_privilege(:'app_role', to_regclass('public.future_obligations'), 'INSERT') AND has_table_privilege(:'app_role', to_regclass('public.future_obligations'), 'UPDATE') AND has_table_privilege(:'app_role', to_regclass('public.future_obligations'), 'DELETE'), false), 'SELECT,INSERT,UPDATE,DELETE', 'checked'),
    (12, 'data_api_roles_resolved', :'require_roles' = 'yes',
        (SELECT count(*) FROM roles) = cardinality(string_to_array(:'data_api_roles', ',')), cardinality(string_to_array(:'data_api_roles', ','))::text, (SELECT count(*)::text FROM roles)),
    (13, 'no_effective_data_api_access_on_gate_tables', true,
        NOT EXISTS (SELECT 1 FROM role_access), '0', (SELECT count(*)::text FROM role_access)),
    (14, 'no_public_access_on_gate_tables', true,
        NOT EXISTS (SELECT 1 FROM public_access), '0', (SELECT count(*)::text FROM public_access)),
    (15, 'ungranted_locks', true,
        (SELECT count(*) FROM pg_locks WHERE NOT granted) = 0, '0', (SELECT count(*)::text FROM pg_locks WHERE NOT granted)),
    (16, 'history_baseline_well_formed', :'history_baseline' <> '', :'history_baseline' ~ '^v2;cutoff=[0-9]+(;[a-z_]+=[0-9]+/-?[0-9]+/-?[0-9]+/[0-9a-f]{32}/[0-9a-f]{32})+$', 'v2 baseline from the preflight of this gate', CASE WHEN :'history_baseline' = '' THEN 'not supplied (run through run_guarded_migration.sh)' WHEN :'history_baseline' ~ '^v2;cutoff=[0-9]+(;[a-z_]+=[0-9]+/-?[0-9]+/-?[0-9]+/[0-9a-f]{32}/[0-9a-f]{32})+$' THEN 'ok' ELSE 'malformed' END),
    (17, 'historical_rows_preserved:income', :'history_baseline' <> '', (SELECT split_part(v, '/', 1) || '/' || split_part(v, '/', 2) FROM bl_income) = (SELECT n || '/' || h FROM snap_income), 'same count and digest as the preflight', coalesce((SELECT n || '/' || h FROM snap_income), '<none>') || ' vs ' || coalesce((SELECT split_part(v, '/', 1) || '/' || split_part(v, '/', 2) FROM bl_income), '<none>')),
    (18, 'historical_values_preserved:income', :'history_baseline' <> '', (SELECT split_part(v, '/', 3) FROM bl_income) = (SELECT v::text FROM snap_income), 'every column of every older row as in the preflight (a user edit or delete in the window also fails this)', CASE WHEN (SELECT split_part(v, '/', 3) FROM bl_income) = (SELECT v::text FROM snap_income) THEN 'same' ELSE 'changed' END),
    (19, 'records_written_since_the_cutoff:income', false, false, '-', CASE WHEN :'history_baseline' <> '' AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.income') AND attname = 'updated_at' AND NOT attisdropped) THEN (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.income WHERE updated_at >= to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text ELSE '-' END),
    (20, 'existing_columns_unchanged:income', :'history_baseline' <> '', (SELECT split_part(v, '/', 4) FROM bl_income) = (SELECT cols FROM snap_income), 'same column specification as the preflight', CASE WHEN (SELECT split_part(v, '/', 4) FROM bl_income) = (SELECT cols FROM snap_income) THEN 'same' ELSE 'changed' END),
    (21, 'owner_acl_and_rls_unchanged:income', :'history_baseline' <> '', (SELECT split_part(v, '/', 5) FROM bl_income) = (SELECT acl FROM snap_income), 'same owner, ACL (table and column) and RLS flags as the preflight', CASE WHEN (SELECT split_part(v, '/', 5) FROM bl_income) = (SELECT acl FROM snap_income) THEN 'same' ELSE 'changed' END),
    (22, 'historical_rows_preserved:expenses', :'history_baseline' <> '', (SELECT split_part(v, '/', 1) || '/' || split_part(v, '/', 2) FROM bl_expenses) = (SELECT n || '/' || h FROM snap_expenses), 'same count and digest as the preflight', coalesce((SELECT n || '/' || h FROM snap_expenses), '<none>') || ' vs ' || coalesce((SELECT split_part(v, '/', 1) || '/' || split_part(v, '/', 2) FROM bl_expenses), '<none>')),
    (23, 'historical_values_preserved:expenses', :'history_baseline' <> '', (SELECT split_part(v, '/', 3) FROM bl_expenses) = (SELECT v::text FROM snap_expenses), 'every column of every older row as in the preflight (a user edit or delete in the window also fails this)', CASE WHEN (SELECT split_part(v, '/', 3) FROM bl_expenses) = (SELECT v::text FROM snap_expenses) THEN 'same' ELSE 'changed' END),
    (24, 'records_written_since_the_cutoff:expenses', false, false, '-', CASE WHEN :'history_baseline' <> '' AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('public.expenses') AND attname = 'updated_at' AND NOT attisdropped) THEN (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.expenses WHERE updated_at >= to_timestamp(%s)', coalesce((SELECT c FROM cut), 0)), false, true, '')))[1]::text ELSE '-' END),
    (25, 'existing_columns_unchanged:expenses', :'history_baseline' <> '', (SELECT split_part(v, '/', 4) FROM bl_expenses) = (SELECT cols FROM snap_expenses), 'same column specification as the preflight', CASE WHEN (SELECT split_part(v, '/', 4) FROM bl_expenses) = (SELECT cols FROM snap_expenses) THEN 'same' ELSE 'changed' END),
    (26, 'owner_acl_and_rls_unchanged:expenses', :'history_baseline' <> '', (SELECT split_part(v, '/', 5) FROM bl_expenses) = (SELECT acl FROM snap_expenses), 'same owner, ACL (table and column) and RLS flags as the preflight', CASE WHEN (SELECT split_part(v, '/', 5) FROM bl_expenses) = (SELECT acl FROM snap_expenses) THEN 'same' ELSE 'changed' END),
    (27, 'row_level_security_state:future_obligations', false, false, '-', coalesce((SELECT relrowsecurity::text FROM pg_class WHERE oid = to_regclass('public.future_obligations')), '<missing>')),
    (28, 'acl_grantees_names_only', false, false, '-', coalesce((SELECT names FROM grantees), '<none>')),
    (29, 'row_count:future_obligations', false, false, '-', CASE WHEN to_regclass('public.future_obligations') IS NULL THEN '<missing>' ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.future_obligations', false, true, '')))[1]::text END),
    (30, 'server_version', false, false, '-', split_part(version(), ' on ', 1))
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
