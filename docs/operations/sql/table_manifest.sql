-- Per-table row count and full-row digest of every ordinary table of schema public (VF-MIGRATION-SAFETY R-01/R-02).
-- Included with \ir inside a transaction by take_backup.sh (on the source, in the snapshot the dump uses) and by
-- verify_backup_restore.sh (on the restored copy). The two outputs must be identical.
-- Line format:  TABLE:<name>=<rows>/<digest>  ; the digest is an order-independent sum of a 64-bit hash of each WHOLE row
-- (every column), so a missing, added or altered value changes it. Aggregates only: no row content leaves the database.
-- The session settings below make the text form of a row independent of the server's and the operator's configuration.
SET LOCAL timezone = 'UTC';
SET LOCAL datestyle = 'ISO, YMD';
SET LOCAL intervalstyle = 'postgres';
SET LOCAL extra_float_digits = 1;
SET LOCAL bytea_output = 'hex';
-- A role subject to row level security would silently count a subset: make that an error instead (fail closed).
SET LOCAL row_security = off;
SELECT 'TABLE:' || c.relname || '=' || (xpath('/row/n/text()', x.doc))[1]::text || '/' || (xpath('/row/h/text()', x.doc))[1]::text
FROM pg_class c
CROSS JOIN LATERAL (SELECT query_to_xml(format(
    'SELECT count(*) AS n, coalesce(sum(hashtextextended(t::text, 0)::numeric), 0) AS h FROM ONLY public.%I AS t', c.relname),
    false, true, '') AS doc) AS x
WHERE c.relnamespace = to_regnamespace('public') AND c.relkind = 'r'
ORDER BY c.relname COLLATE "C";
