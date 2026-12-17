-- VF-MVP-STAGING-001: data access for the API's runtime role. Run as `postgres`, connected to `valor_staging`,
-- AFTER the schema was built (bootstrap). Safe to run again.
\set ON_ERROR_STOP on
SELECT current_database() LIKE '%\_staging' AS is_staging \gset
\if :is_staging
\else
    DO $$ BEGIN RAISE EXCEPTION 'STOP: connect to the staging application database (its name ends _staging)'; END $$;
\endif

BEGIN;
GRANT USAGE ON SCHEMA public TO valor_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO valor_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO valor_app;
-- Objects added by later migrations (run as `postgres`) get the same access.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO valor_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO valor_app;
COMMIT;
