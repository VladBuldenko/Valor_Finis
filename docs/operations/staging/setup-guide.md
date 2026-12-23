# Staging Setup Guide (VF-MVP-STAGING-001)

What the owner does, in order, to get a working staging environment. Values are typed into dashboards or the operator's
shell and never into this repository. Background: [architecture and runbook](staging-architecture-and-runbook.md).

## 0. Layout

| Part | Choice | Cost |
|---|---|---|
| Auth and receipt storage | A **separate** Supabase project (not the production one) | Free plan |
| Application database | A second database, `valor_staging`, on that project | none |
| API | A separate Render web service, `valor-api-staging` | Free plan |
| Mobile | Local build or development server with staging `EXPO_PUBLIC_*` values | none |

This changes one point of the runbook's selected architecture: the application database is a second database of the staging
Supabase project instead of a dedicated PostgreSQL server. It adds no infrastructure and keeps the `_staging` guard as is.
The Data API serves only a project's default database, so the application tables are not exposed; parity with the production
Data API hardening stays `NOT VERIFIED`. **Owner decision OI-04: confirm this layout**, or provide a separate PostgreSQL
server instead (the same tools work against it).

**Why that server cannot simply be a managed Render PostgreSQL.** Migration `edcfdf3f7114` runs
`ALTER DEFAULT PRIVILEGES FOR ROLE postgres` unconditionally, so the migrating role must be `postgres` or a member of it. A
non-superuser database owner is refused and nothing is created (checked locally). A managed database whose user is not a
member of `postgres` therefore cannot be migrated; a dedicated server needs a PostgreSQL 17 on which you control that role.

Limits of the free plans: two active Supabase projects per account (production is one), pausing after about a week without
activity, and a Render instance that sleeps after 15 minutes idle (first request up to about a minute).

## 1. Supabase project (owner, dashboard)

1. New project, free plan, the region closest to the Render region (Frankfurt). Database password: `openssl rand -hex 24`
   (hex needs no URL encoding).
2. Note: project ref, publishable key, secret key.
3. Connect → **Session pooler**: note host and user. Port **5432** (never 6543). Render cannot reach the direct IPv6 endpoint.
4. Database settings → SSL: download the CA certificate. On the operator machine save it as `~/.postgresql/root.crt`
   (or append it there); it is also uploaded to Render in step 4.
5. Storage → new bucket `receipts-staging`, **private**. No policies: only the backend writes, with the secret key.

## 2. Database (operator, `psql`)

Connect with `PGHOST`, `PGPORT=5432`, `PGUSER=postgres.<project-ref>`, `PGSSLMODE=verify-full`, from
`docs/operations/staging/sql/`. These two steps have been rehearsed on a local copy of the Supabase PostgreSQL 17 image, **not**
on a hosted project; if `CREATE DATABASE` or the pooler connection to the new database is refused, stop and report.

```bash
PGDATABASE=postgres psql -v ON_ERROR_STOP=1 -f create_staging_database.sql
```

```bash
PGDATABASE=postgres psql -c '\password valor_app'
```

`postgres` builds the schema; `valor_app` only runs the API. Migrations cannot run as `valor_app`: one of them changes the
default privileges of `postgres`.

## 3. Schema, grants, users, seed (operator)

Create the [approved-targets file](approved-targets-spec.md) outside the repository and edit it:

```bash
mkdir -p ~/valor-staging && cp ../../docs/operations/staging/approved-targets.example.json ~/valor-staging/targets.json && chmod 600 ~/valor-staging/targets.json
```

- Staging entry: `host` = session pooler host, `port` 5432, `name` `valor_staging`, `supabase_project_ref` = staging ref,
  `oid` `null` for now, your name and today's date.
- `production_denylist`: the production project ref, database name `postgres`, and the production database host. If
  production's pooler host is **the same** as staging's (same region), do not list it (the file is then refused as
  contradictory): list `db.<production-ref>.supabase.co`. The project ref is what tells the two apart.

In a shell that holds only staging values, in `services/api`:

```bash
export AUTH_MODE=supabase SUPABASE_URL=https://<project-ref>.supabase.co SUPABASE_PUBLISHABLE_KEY=<staging publishable key>
export DATABASE_URL='postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/valor_staging?sslmode=verify-full'
T="--environment staging --staging STG-1 --approved-targets <file>"
python -m staging_ops identify $=T        # zsh; in bash: $T. Copy the printed oid into the file, then:
python -m staging_ops bootstrap $=T --evidence-dir <dir>
```

Then grant the runtime role its access:

```bash
PGDATABASE=valor_staging psql -f ../../docs/operations/staging/sql/grant_application_role.sql
```

In the Supabase dashboard → Authentication → Users, add two synthetic users with **Auto Confirm User** on. Write
`{"QA-A": "<user id>", "QA-B": "<user id>"}` to a file outside the repository, then seed **as the runtime role** and run the
two checks:

```bash
export DATABASE_URL='postgresql://valor_app.<project-ref>:<password>@<pooler-host>:5432/valor_staging?sslmode=verify-full'
python -m staging_ops seed $=T --evidence-dir <dir> --users-file <users file>
```

```bash
PGDATABASE=valor_staging PGUSER=valor_app.<project-ref> APP_ROLE=valor_app EXPECTED_ALEMBIC_REVISION=a3f9d7c25e84 \
  ../../docs/operations/staging/sql/run_staging_check.sh app_database_security valor_staging
```

```bash
PGDATABASE=postgres ../../docs/operations/staging/sql/run_staging_check.sh supabase_project_exposure postgres
```

Both must end `RESULT: PASS`. Later migrations: `identify`, then `alembic upgrade head` with the `postgres` URL.

## 4. API on Render (owner, dashboard)

Requires this change on `main`. **Check the production service first:** with auto-deploy on, any merge deploys production.

1. New → Blueprint → this repository → **Blueprint Path** `docs/operations/staging/render.staging.yaml`.
2. Fill the `sync: false` values with staging values. `STAGING_PROJECT_REF` is the staging project ref. `DATABASE_URL`:
   `postgresql://valor_app.<project-ref>:<password>@<pooler-host>:5432/valor_staging?sslmode=verify-full&sslrootcert=/etc/secrets/supabase-ca.crt`
3. Environment → Secret Files: `supabase-ca.crt` with the certificate of step 1.4.
4. Manual Deploy. A service that stops with `Staging isolation check failed: ...` has a wrong or non-staging value.

No pre-deploy or start command runs migrations.

## 5. Authentication settings (owner, staging project)

| Setting | Value | Checklist item |
|---|---|---|
| Email sign-up | on; every other provider off | A-01, A-12 |
| Confirm email | on | A-02 |
| Redirect URL allow list | exactly `valorfinis://auth/callback`; no wildcard, no production URL | A-05 |
| Email sender | the built-in sender delivers only to members of your Supabase organisation; registration and recovery drills with other addresses need your own SMTP | A-03 |

Record observed values in the [Auth checklist](supabase-auth-checklist.md). Confirmation and recovery links open the app only
in a build that registers the `valorfinis` scheme (a development build, not Expo Go).

## 6. Smoke test and mobile

Fill the [QA-0 register](../../mvp/qa-evidence/staging-register.md) (or a copy outside the repository) with fingerprints:
`node tools/qa/staging-fingerprint.mjs --register <register> --staging STG-1` prints the fingerprint of each URL in the
environment; run it once with staging and once with production URLs (for the denylist). The register needs an `ACTIVE`
entry and a denylist entry before anything is accepted.

With the three `EXPO_PUBLIC_*` staging values and `QA_A_EMAIL`, `QA_A_PASSWORD`, `QA_B_EMAIL`, `QA_B_PASSWORD` in the shell:

```bash
node tools/qa/staging-smoke.mjs --register docs/mvp/qa-evidence/staging-register.md --staging STG-1
```

It checks health, that unauthenticated and development-header requests are refused, sign-in of both users, an account and
expense round trip with balance changes, the financial overview, that one user cannot read the other's records, and a receipt
upload and removal. It ends `SMOKE: PASS`, removes its expense and receipt and leaves one archived account named `SMOKE …`.

Mobile: copy `apps/mobile/.env.example` to `apps/mobile/.env.staging.local`, fill it, verify with the fingerprint helper and
start as described at the top of that file.

## 7. Environment variables

| Name | Where | Secret |
|---|---|---|
| `DATABASE_URL` | Render; operator shell | yes |
| `SUPABASE_URL` | Render; operator shell | no |
| `SUPABASE_PUBLISHABLE_KEY` | Render; operator shell | no (client key) |
| `SUPABASE_SECRET_KEY` | Render only | yes |
| `STAGING_PROJECT_REF` | Render only | no |
| `AUTH_MODE`, `RECEIPT_STORAGE_DRIVER`, `RECEIPT_STORAGE_BUCKET`, `RECEIPT_OCR_DRIVER` | set by the Blueprint | no |
| `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | mobile and smoke shell | no |
| `QA_A_EMAIL`, `QA_A_PASSWORD`, `QA_B_EMAIL`, `QA_B_PASSWORD` | smoke shell only | yes |
| `PGPASSWORD` or `PGPASSFILE` | operator `psql` shell | yes |
