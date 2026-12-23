-- VF-MVP-STAGING-001: creates the staging application database and the API's runtime role.
-- Run ONCE, as the `postgres` role of the STAGING Supabase project, connected to its default database, with psql:
--     psql -v ON_ERROR_STOP=1 -f create_staging_database.sql      (never with --single-transaction)
-- then set the role's password interactively (nothing is written to a file or to the shell history):
--     psql -c '\password valor_app'
-- It refuses to run on a project whose default database already holds application tables (for example production).
\set ON_ERROR_STOP on
SELECT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('alembic_version', 'expenses', 'income'))
       AS holds_application_tables \gset
\if :holds_application_tables
    DO $$ BEGIN RAISE EXCEPTION 'STOP: this database already holds application tables; not an empty staging project'; END $$;
\endif

CREATE DATABASE valor_staging;

-- Runtime role: no superuser, no RLS bypass, no role or database creation. It runs the API, never the migrations:
-- migration edcfdf3f7114 changes default privileges of `postgres`, so migrations must run as `postgres`.
CREATE ROLE valor_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
