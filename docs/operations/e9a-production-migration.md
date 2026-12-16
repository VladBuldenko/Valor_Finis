# E9A production migration runbook (`a7c3e91d5b24`, `rule_alerts`)

Status: **prepared, never executed.** Every step needs the separate written authorization named in
[financial-rules-production-release.md](financial-rules-production-release.md). Nothing here may be run against
production on the strength of this document alone. The scripts were validated only on disposable local
databases (see "Validation evidence").

## 1. Facts about the migration (from the merged code, not assumed)

| Item | Value |
|---|---|
| Revision / parent | `a7c3e91d5b24` / `e0503e9ca9d3` (E6 execution schema) |
| Creates | table `public.rule_alerts` (11 columns), 9 constraints (pkey, composite FK to `financial_rules(id, user_id)` with `ON DELETE SET NULL (rule_id)`, `uq_rule_alerts_alert_key`, 6 CHECKs), 4 indexes besides the pkey index (see post-check), nothing else |
| PostgreSQL requirement | 15 or newer (`SET NULL (column list)`); production is 17.x |
| Lock on existing tables | `LOCK TABLE financial_rules IN SHARE ROW EXCLUSIVE MODE` for the whole (sub-second) transaction. Reads continue; INSERT/UPDATE/DELETE on `financial_rules` wait. Through the guarded runner `env.py` sets the 5 s lock timeout and the data guard additionally blocks writes to every existing `public` table until the commit (section 5). |
| Existing data | not changed, no backfill (the data guard reads it to prove that) |
| Data API privileges | `REVOKE ALL PRIVILEGES ON TABLE rule_alerts` from `anon`, `authenticated`, `service_role`, guarded by a `pg_roles` existence check |
| Transactions | one transaction (transactional DDL): a failure or a lock timeout commits nothing |
| Downgrade | locks `financial_rules` and `rule_alerts` in ACCESS EXCLUSIVE mode, **refuses if any alert row exists**, drops the indexes and the table. It re-grants nothing. |

Why the lock timeout matters: a pending `SHARE ROW EXCLUSIVE` request queues behind running writers and every
newer writer then queues behind it. An unbounded wait can therefore stall the application. A short
`lock_timeout` turns "busy table" into a clean, retryable failure.

## 2. Operator conventions (all gates)

- Credentials come only from the libpq environment (`PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, and `PGPASSWORD`
  or `PGPASSFILE`) loaded from the owner's approved secret store into the operator's own shell.
  `PGSERVICE`, `PGSERVICEFILE` and `PGHOSTADDR` must not be set: libpq lets them override the host, TLS mode and
  options that the runner validates (the runner refuses to start with any of them).
  Never put a secret in an argument, a command line, a file inside the repository, a chat message, a ticket or a
  log. Do not enable shell tracing. Do not paste raw error output that may contain a host name.
- Use the **direct or session-mode** database endpoint (port 5432) for the checks and for Alembic. A transaction
  pooler (typically port 6543) rejects the startup options these procedures rely on and is not suitable for DDL.
  Which endpoint the Render service uses is a Gate A finding. Prefer `PGSSLMODE=verify-full` with the provider's CA
  certificate (`PGSSLROOTCERT`) over `require`, which does not verify the server.
- The read-only runner is [`sql/run_readonly_check.sh`](sql/run_readonly_check.sh). Set `APP_ROLE` to the role in
  the production `DATABASE_URL` (the API and dispatcher role: the database **role name**, for example `postgres`, not a pooler login such as `postgres.<project>`). Leave `REQUIRE_DATA_API_ROLES` at its default
  (`yes`): the Data API roles must exist in production, otherwise a privilege check would be vacuous.
- Save every runner output. Counts only appear in it; there are no customer rows.

## 3. Step 1 - read-only preflight (authorization A)

```bash
cd docs/operations/sql
./run_readonly_check.sh e9a_preflight <production_database_name>
```

**GO only if** the last line is `RESULT: PASS (e9a_preflight)`. The PASS means, all at once: read-only session;
the expected database; PostgreSQL >= 15; exactly one `alembic_version` row equal to `e0503e9ca9d3`; every
prerequisite table and `uq_financial_rules_id_user_id` present; **no** `rule_alerts` object, partial object,
constraint or type in any schema; `CREATE` right on `public`; no idle-in-transaction session, no transaction older
than 5 minutes, no prepared transaction, no ungranted lock, and no session holding a lock on `financial_rules`
that would conflict with the migration; the Data API roles exist.

Keep the `row_count:*` rows: they are compared with the post-check.

**STOP** on any `FAIL` row or a non-PASS result. That includes `runner_can_see_all_sessions`: if the connected
role cannot see other users' sessions the concurrency rows would be blind, so the check fails closed. Fix it by
using a role that may read all session statistics (membership in `pg_read_all_stats`, which needs the owner's
authorization); there is no override.
`STOP` with revision `a7c3e91d5b24` means E9A is already applied: do not migrate, go to the post-check (Gate D).

## 4. Step 2 - authorized target, backup and restore verification (authorization B)

Backup requirement: a **logical dump taken now by `take_backup.sh`, verified by an actual restore**. Provider snapshots or
PITR are additional protection only; their state is UNKNOWN until checked in the Supabase dashboard and they do not
replace this step. This section applies to **every** gate; only the revision argument and the file names change.

### 4.1 Authorized target pin (once per database, by the owner)

Agreement between `PG*` and `DATABASE_URL` authorizes nothing: both can point at the same wrong database. The owner
records the one database that may be backed up and migrated. Before running it, check in the provider's dashboard that
`PGHOST` is that project's endpoint (that check is the human part; no tool can know which database "production" is).
Use the **same host and port** later in `PG*` and in `DATABASE_URL`.

```bash
cd docs/operations/sql
env -u DATABASE_URL ./create_target_pin.sh <production_database_name> "$BACKUP_DIR/vf_production.pin"
```

It prints `PIN_ID=<16 hex>`. The owner quotes that id in the written authorization. Every later step needs
`AUTHORIZED_TARGET_PIN=<pin file>` and `AUTHORIZED_TARGET_PIN_ID=<that id>`; there is no override flag. The pin records:
a hash of host and port, database name and oid, the cluster's system identifier (`pg_control_system()`; a role that may
not execute it cannot create or check a pin), the server major version and a hash of the ids of the 20 oldest income and
expense records. A restored, cloned or recreated database, another project or another endpoint is refused. If one of
those oldest records is deleted on purpose, a new pin and a new authorization are required.

### 4.2 Backup and source manifest (one snapshot)

```bash
umask 077
BACKUP_DIR=<encrypted location outside the repository>
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/vf_e9a_pre_${STAMP}_rev_e0503e9ca9d3.dump"
MANIFEST="$FILE.manifest"
export AUTHORIZED_TARGET_PIN="$BACKUP_DIR/vf_production.pin" AUTHORIZED_TARGET_PIN_ID=<id quoted in the authorization>
env -u DATABASE_URL ./take_backup.sh a7c3e91d5b24 <production_database_name> "$FILE" "$MANIFEST"
```

It checks the pin before reading any table, then, in one `REPEATABLE READ READ ONLY` transaction, exports a snapshot, runs
`pg_dump --snapshot` on it and computes a row count and a full-row digest of **every table of schema `public`**. Dump and
manifest therefore describe the same instant even while users keep writing. The manifest also records the source
revision, the pin id, the **server's** time of the snapshot and the dump's SHA-256. It holds counts and digests only, no
record content. A dump taken any other way (including a hand-typed `pg_dump`) has no manifest and cannot be verified.

`pg_dump` and `psql` must be at least as new as the server (production 17.x). The dump holds customer data: encrypt it at
rest, restrict access, never commit, attach or upload it, and delete it according to the owner's retention rule.

### 4.3 Verified restore and receipt

Do not type a receipt. Run the verifier on your LOCAL machine against a LOCAL disposable PostgreSQL server (never
production); it performs the restore, the data comparison and the read-only preflight itself and writes the sealed receipt
only when everything passed:

```bash
RECEIPT="$BACKUP_DIR/vf_e9a_pre_${STAMP}.receipt.env"
RESTORE_PGHOST=<local Unix socket directory, e.g. /tmp> RESTORE_PGDATA=<that local server's data directory> \
RESTORE_PGUSER=<local role allowed to CREATE DATABASE> \
  ./verify_backup_restore.sh a7c3e91d5b24 <production_database_name> "$FILE" "$MANIFEST" "$RECEIPT"
```

It (1) inspects the dump (archive database name, `alembic_version` data equal to `e0503e9ca9d3`, required tables,
SHA-256) and the manifest (seal, gate, revision, exact archive, snapshot younger than 24 hours); (2) creates a throwaway
`vf_restore_*_test` database on the local server, using only `RESTORE_PG*` (every `PG*` and `DATABASE_URL` variable of
your shell is dropped, so production cannot be reached by accident); (3) restores into it with
`pg_restore --clean --if-exists --exit-on-error`; (4) reads the restored revision back and requires **every `public` table
to have exactly the row count and digest of the source manifest** (an omitted, truncated or altered table is named and
rejected; an empty table matches as 0 rows); (5) runs `e9a_preflight` on the restored copy, which must PASS; (6) writes the
receipt to a pending file, drops the throwaway database **and checks that the drop succeeded**, and only then moves the
receipt into place (mode 600): if the drop fails there is no receipt, the exit status is 1 and the message names the
database for manual investigation. The verifier drops a database only if **it created it**, and also cleans up on
interruption (INT, TERM, HUP).

The local server must be at least as new as the dump's server major version (a PG 17 dump can fail to restore on PG 16).

**Local-server proof (before anything is created).** "localhost" can be an SSH tunnel to a remote server and scrubbing the
environment does not prove where a server is, so the verifier requires a Unix socket directory by default (TCP to
localhost/127.0.0.1 needs `RESTORE_ALLOW_LOOPBACK_TCP=1`) and proves that the server it reached is the postmaster of the
local `RESTORE_PGDATA`: its `postmaster.pid` must name a running local process, the same data directory and port, and a start
time equal (±2 s) to the start time the reached server reports. A tunnel to a remote server fails this. **Limit that cannot be
removed automatically:** a remote server forwarded onto this machine's socket whose start time matches a local postmaster
to the second would pass; the operator remains responsible for using a genuinely local disposable server.

**Age.** The 24-hour limit is measured from the server time of the snapshot, recorded in the sealed manifest. File
modification times are never consulted: copying or touching a file does not make a backup newer, and verifying an old
backup again does not either.

### 4.4 Residual risks the owner must accept in writing

Machine-verified: the connected database matched the authorized pin when the snapshot was taken and again immediately
before the upgrade; the archive restores; every `public` table of the restored copy equals the snapshot; the evidence is
bound to one gate and is younger than 24 hours. **Not** guaranteed, and the written authorization for Gate B/E must accept
it explicitly (until it does, the release stays BLOCKED):

- **The seals are checksums, not signatures.** Pin, manifest and receipt can be forged or regenerated, including their
  times, by anyone who controls the operator's machine. They catch mistakes and mismatched files, not a dishonest operator.
- **Creating the pin is a human decision.** A pin created against the wrong database authorizes the wrong database. When
  `income` and `expenses` are empty the data anchors add no evidence.
- **Records written after the migration are not in the backup.** The migration stops if **any** `public` table differs
  from the snapshot, so writes between the backup and the gate cannot go unnoticed; `auth` and `storage` are not compared.
  Run the gate in the maintenance window of
  [financial-rules-production-release.md](financial-rules-production-release.md) section 15.
- **Digests are 64-bit hash sums**, designed to detect accidents, not deliberate collisions. Sequence values, views,
  functions, grants and other schema objects are not part of the data comparison.
- **Scope.** `--schema=public` covers the application tables and `alembic_version`; it does **not** contain the `auth` and
  `storage` schemas (accounts, receipt files) or roles, and `--no-acl` on restore drops the ACLs, so a real disaster
  recovery needs those from the provider's own backups. This is a verified application-data backup, not a full-project
  backup.
- **Local-server proof** limits as stated in 4.3. The operator's clock and the server's must agree within 5 minutes.

**PASS:** `take_backup.sh` and the verifier both exit 0 and the receipt exists.
**STOP:** any other result. Never edit or regenerate evidence to get past a STOP.

## 5. Step 3 - the exact upgrade (authorization C, naming `a7c3e91d5b24`)

Use **only** the fail-closed runner. Do not type `alembic upgrade` by hand and do not assemble the steps yourself.
With the libpq `PG*` variables (the same ones the preflight used) and `DATABASE_URL` loaded from the secret store
into the operator's shell (no echo), from `docs/operations/sql`:

```bash
BACKUP_EVIDENCE_FILE="$RECEIPT" AUTHORIZED_TARGET_PIN="$BACKUP_DIR/vf_production.pin" \
AUTHORIZED_TARGET_PIN_ID=<id quoted in the authorization> \
  ./run_guarded_migration.sh a7c3e91d5b24 <production_database_name>
```

The runner moves one existing database between two exact revisions; it is **never a bootstrap** (an empty or unmigrated
database is refused) and staging databases are built by the separate staging-only procedure
(`docs/mvp/mvp-ops03-and-staging-prerequisites.md` section 2.5). The runner applies exactly the named revision and **never reaches `alembic upgrade` unless every guard passed**.
There is no override flag. In this order it requires:

1. a valid environment (`PGSERVICE`, `PGSERVICEFILE`, `PGHOSTADDR` refused; `PGDATABASE` equal to the expected name; `psql`, `pg_restore`, `BACKUP_EVIDENCE_FILE`, `AUTHORIZED_TARGET_PIN` and `AUTHORIZED_TARGET_PIN_ID` present; TLS required for both connection paths, so a `DATABASE_URL` with `sslmode` disable, allow or prefer is refused; `MIGRATION_PYTHON` and weakened TLS are refused unless every test-mode condition holds: `ALLOW_INSECURE_LOCAL_TEST=1`, local `PGHOST` and `DATABASE_URL` hosts, and an expected database whose name ends in `_test`: a real database never qualifies);
2. **backup evidence** (section 4): a receipt produced by `verify_backup_restore.sh` (seal valid, bound to this target,
   database, source revision and authorized pin id), the dump re-inspected (archive database name, `alembic_version` data,
   required tables, SHA-256), the source manifest unchanged, snapshot and restore verification younger than 24 hours, and
   the dump's server major version equal to the live server's (no database is contacted for the file checks). Right after
   the endpoint proof below, and again immediately before the upgrade, the connected database must match the **authorized
   target pin** (section 4.1);
3. an **endpoint proof**: the `PG*` path and the `DATABASE_URL` path must return the identical fingerprint (database
   oid, postmaster start time, database name, role) and both must report `lock_timeout = 5s` and
   `statement_timeout = 1min`. A different server or database, or an endpoint that dropped the startup options (some
   poolers do), stops the run;
4. `alembic current` reporting exactly the parent revision `e0503e9ca9d3` (the target already applied, a database
   ahead of it, or no output all stop the run);
5. the read-only `e9a_preflight` returning PASS (so every prerequisite, absence, lock and session check passed);
   a **concurrency lock**: one session-level PostgreSQL advisory lock, taken (never waited for) right after the first
   endpoint proof and held until the runner exits, so a second run against the same database stops with exit 11 before
   any check that could lead to an upgrade; PostgreSQL releases the lock when the holder's connection closes, and the
   holder has **no time cap** (a long migration never outlives its lock) and exits when the runner dies (also after `kill -9`).
   The holder re-verifies about once a second that its own backend still holds the lock; if the connection is lost, the
   backend is terminated, or the lock is not held by the answering backend, it exits and the runner **terminates the
   running upgrade** (a single transaction, so it rolls back) and exits 14 instead of continuing without the lock. Session-level
   locks do not work behind a transaction-mode pooler, so ports 6543 and pgbouncer hosts are refused (the run-time check
   also catches an undetected pooler): use the direct or session-mode endpoint for both `PG*` and `DATABASE_URL`;
6. the endpoint proof and `alembic current` **repeated immediately before the upgrade**: the proof must equal the first
   one (same server instance) and the revision must still be exactly the parent (this narrows, but cannot remove, the
   window between check and change; the upgrade is a single transaction);
7. only then `alembic upgrade a7c3e91d5b24` under `lock_timeout` 5 s and `statement_timeout` 60 s. **The real mutual
   exclusion is database-level:** the runner sets `VF_GUARDED_MIGRATION_FROM` for this one command, and `alembic/env.py`
   then takes a **transaction-scoped advisory lock on the migration's own connection** and re-checks, under that lock, that the
   database is still at `e0503e9ca9d3`. The lock lives exactly as long as the migration transaction, so it survives a `kill -9`
   of the runner (the shell, its trap and the session-lock holder are not what protects the migration). A second migration
   gets `VF_MIGRATION_LOCK_BUSY` (exit 12 with a fixed cause) and one that lost the race gets `VF_MIGRATION_REVISION_CHANGED`.
   **After a runner was killed**, an orphaned Alembic may still be finishing: before anything else check `pg_stat_activity`
   for the migration session and run the read-only preflight/post-check; do not start another run until it has ended.
   Ordinary Alembic commands (without the variable) are unchanged. Hand-run Alembic is not serialized: it is forbidden;
8. the read-only `e9a_postcheck` returning PASS.

**Data guard inside the migration transaction** (`app/db/migration_integrity.py`, all gates). Before the DDL every existing
`public` table is locked against writes until the commit (reads continue, except on tables the revision alters) and must
equal the backup snapshot (`VF_MIGRATION_BACKUP_STALE`: confirm the write pause and take a new backup), and every
pre-existing column of every pre-existing row is digested; after the DDL the digests must be identical
(`VF_MIGRATION_DATA_CHANGED`: rolled back, stop and investigate). Consequences: **application writes wait while a gate
runs** (bounded by the 60 s statement timeout), a writer that holds a lock on any table for more than 5 s makes the gate
fail without a change, and a deadlock with a multi-table application transaction could abort that request or the
migration. Run every gate in a quiet window.

**The migration connection verifies the target and the backup again** (`app/db/migration_trust.py`, all gates). Alembic opens
its own connection after the runner's checks, so before the advisory lock, any state capture or any DDL, `env.py` proves on
**that** connection, inside the migration transaction, that it reached the database the owner authorized: the endpoint it
really uses (host and port; `PGHOSTADDR`, `PGSERVICE`, `PGSERVICEFILE` and a `hostaddr` in the URL are refused), database
name and oid, cluster system identifier, server major version and the data anchors of the pin
(`VF_MIGRATION_TARGET_MISMATCH <fields>`; an unreadable pin or handoff, or an identity the role cannot read, also stops the
gate: `VF_MIGRATION_TARGET_PIN_INVALID`, `..._HANDOFF_INVALID`, `..._UNVERIFIABLE`; there is no weaker fallback). It then
reads the backup manifest **once**, requires its SHA-256 to equal the digest recorded in the sealed receipt (and the receipt to
be bound to this gate, database, source revision and pin), and parses only those bytes
(`VF_MIGRATION_BACKUP_MANIFEST_MISSING`, `VF_MIGRATION_BACKUP_MANIFEST_INVALID`). The values come from the runner's own
command line for this one command (`VF_GUARDED_EXPECTED_DATABASE`, `VF_GUARDED_TARGET_PIN`, `VF_GUARDED_TARGET_PIN_ID`,
`VF_GUARDED_BACKUP_RECEIPT`, `VF_GUARDED_BACKUP_MANIFEST`, `VF_GUARDED_BACKUP_MANIFEST_SHA256`); `AUTHORIZED_TARGET_PIN*` is
never read there. The seals remain checksums, not signatures: this defends against a target that changed after the shell
checks and against a replaced or edited file, not against a dishonest operator.

| Exit | Meaning | Action |
|---|---|---|
| 0 | migrated and verified | continue with Gate D evidence |
| 11 | **stopped before any migration; nothing changed** (a guard failed, the cause is printed) | fix the cause, re-run from the preflight |
| 12 | `alembic upgrade` failed and the revision was read back as the parent (nothing committed); the runner prints only a fixed cause (lock timeout, statement timeout, permission, already exists, connection, a target that is not the authorized one, a manifest that does not match the receipt, or unclassified), never Alembic's own message | verify with the preflight, report, stop |
| 13 | migrated, and a post-check reported a failed check | report; do not retry; see section 8 |
| 14 | the migration lock was lost during the upgrade and the upgrade process was terminated (nothing is committed unless it had already finished) | verify with the preflight before anything else; do not retry blindly |
| 15 | inconclusive: a post-check could not run, the upgrade reported a failure although the database is at the target, or the revision cannot be read | not a confirmed violation and not a rollback; see [financial-rules-production-release.md](financial-rules-production-release.md) section 15.4 |
| 64 | refused to start (usage or unsafe environment) | fix the invocation |

Never retry in a loop and never raise a timeout to make a step pass. Do not interrupt the process after it started
the DDL; it is one transaction. Do not paste Alembic or runner output that may contain connection details (the
runner prints none). Whether a given Supabase endpoint honours startup options is not verified here: the endpoint
proof is what decides, per endpoint. Use the direct or session-mode endpoint for both `PG*` and `DATABASE_URL`.

## 6. Step 4 - post-migration verification (Gate D)

```bash
./run_readonly_check.sh e9a_postcheck <production_database_name>
```

PASS means: revision `a7c3e91d5b24` (or the later `c4d8a2f6e193`, which this check also accepts so `rule_alerts` stays verifiable after E10); `rule_alerts` is an ordinary permanent table with exactly the 11
columns, types, nullability and defaults; exactly the 9 expected validated constraints; the foreign key nulls
only `rule_id`; exactly the 5 expected valid indexes; no `rule_alert*` sequence; the owner is not a Data API
role; the application role can SELECT/INSERT/UPDATE/DELETE; **no effective** privilege for `anon`,
`authenticated`, `service_role` (table, columns, superuser flag, inherited through role membership) and none for
`PUBLIC`. Direct grants are not the criterion: effective privileges are. The exposure check does not rely on a list of
privilege names: any ACL entry held by a Data API role, or by a role it is a member of (with or without INHERIT),
fails, so privilege types added by newer PostgreSQL versions (such as `MAINTAIN` in 17) are covered. Constraint
comparison ignores parentheses, so drift that changes only AND/OR grouping inside a CHECK would not be seen. Compare the `row_count:*` rows with the
preflight (they must be equal; `rule_alerts` is 0 before the E9B runtime writes any alert).

Application validation (authenticated, by the operator): `GET /health`, `GET /api/v1/accounts`,
`GET /api/v1/financial-rules`, and, if the deployed build contains E9B, `GET /api/v1/rule-alerts`. The first
unauthenticated external check: a request to the Supabase Data API for the table with the public key must not
return data (expect 401/403/404, never a 200 JSON list).

## 7. Stop conditions (any one halts the procedure)

A preflight or post-check that does not PASS; a revision other than the documented one or more than one
`alembic_version` row; PostgreSQL older than 15; any pre-existing `rule_alerts` object; open long transactions or
waiters on `financial_rules`; a failed or unverified backup or restore; a lock timeout; any output that would
reveal a credential or host (stop and do not paste it).

## 8. Recovery and rollback limits

- **Failed or timed-out upgrade:** rolled back as one transaction. Verify revision and absence with the
  preflight, then stop and report.
- **Succeeded but the post-check fails:** the table is additive and only the E9B runtime reads it. Leave it in
  place, report, and decide separately. Do not restore the backup for a table-only problem.
- **Privilege exposure found:** a guarded `REVOKE` for the named role on `public.rule_alerts` in one transaction,
  after separate approval, then repeat the post-check.
- **Downgrade** (`alembic downgrade e0503e9ca9d3`) is **not** a universally safe lever:
  1. It takes `ACCESS EXCLUSIVE` on `financial_rules`, which blocks every read and write on that table until it
     finishes; run it only under the same `PGOPTIONS` timeout, in a quiet window.
  2. It refuses (by design) once any alert exists: alert history is never destroyed silently. Once the E9B
     runtime has written alerts, downgrade is unavailable without a separate, explicit data decision.
  3. While the web service or the dispatcher is running E9B code, the missing table is tolerated (the alert
     phase reports `alerts_unavailable`), but a run that started before the drop can fail mid-run. Stop or
     disable the dispatcher and let any active run finish first.
- A restore from backup is only for catastrophic data loss, discards all writes since the dump, and needs its
  own explicit decision.

## 9. Validation evidence (local, disposable databases only)

`services/api/tests/integration/financial_rules/test_release_verification_sql.py` runs the real Alembic chain on
throwaway `*_test` databases and checks: the preflight passes at `e0503e9ca9d3` and stops on a wrong revision,
duplicate revision rows, a partial object (including another schema), a missing prerequisite, a conflicting lock
and a wrong database; the post-check passes after the real migration and detects a dropped constraint, a wrong
foreign-key action, a dropped index and four kinds of effective Data API exposure (direct, inherited through role
membership, `PUBLIC`, column-level); the scripts contain no write statement, run in a read-only rolled-back
transaction and leave the schema, rows, ACLs and sequence values unchanged; the guarded runner (see section 5) stops with exit 11 and **never invokes `alembic upgrade`** on a `PG*`/`DATABASE_URL`
mismatch, a dropped lock timeout, an unexpected current revision, a failed preflight prerequisite, a conflicting
lock or an unreachable server, leaving schema and revision unchanged; it exits 12 when the upgrade fails with the revision
unchanged, 13 when a post-check reports a failed check and 15 when the outcome is inconclusive; it refuses unsafe invocations before running anything. The restore-verification block above was executed as written against a locally made dump (restore, preflight PASS,
throwaway database removed).

**PostgreSQL 17** (the Supabase image 17.11, connected as its non-superuser `postgres` role, containerized) was run with the
whole backend suite on 2026-12-13: 4103 passed, 69 skipped and **6 failed**; these are not passes.
- Four failures are limits of that image and role: three e10 post-check tests need a superuser to build their fixture (the
  same tests passed as the image's superuser), and `test_the_wrapper_defaults_demand_the_supabase_data_api_roles` needs a
  server without the Data API roles.
- Two lock tests (`test_sr07_losing_the_lock_holder_terminates_the_upgrade_instead_of_continuing[process_killed]` and
  `test_sr03_the_test_mode_announces_itself_and_a_local_test_database_still_works`) failed while a second full suite ran on
  the same machine; they passed alone three times and in a rerun of their module. Treat them as intermittent under load.

Other runs, all local on macOS:
- **PostgreSQL 16** (containerized), whole backend suite, 2026-12-13: 4108 passed, 70 skipped, 0 failed.
- **PostgreSQL 18.1**, release verification modules, 2026-12-14: 535 passed, 4 skipped (three cases have no parent by
  design, one needs a Unix socket).
- **PostgreSQL 17** (the same Supabase image), the cases changed on 2026-12-14: 47 passed, 2 skipped.

The 66 tests that run a real restore are skipped on a containerized server. The `release-verification` job of
`backend-ci.yml` runs them on a PostgreSQL 17 cluster local to the CI runner and fails if any of them is skipped.
