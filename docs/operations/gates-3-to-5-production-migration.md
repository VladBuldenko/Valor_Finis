# Gates 3-5 production migration runbook (`b8e2c5d1f739`, `e4a8c2d91b36`, `a3f9d7c25e84`)

Status: **prepared, never executed against production.** Every step needs the separate written authorization named in
[financial-rules-production-release.md](financial-rules-production-release.md), **one authorization per gate**.
Operator conventions (credentials, endpoint proof, runner variables, exit codes) are in
[e9a-production-migration.md](e9a-production-migration.md) sections 2 and 5 and apply unchanged. This document only adds what is
specific to revisions 3-5 and the new tooling. Gates 1-2 (`a7c3e91d5b24`, `c4d8a2f6e193`) are in the E9A and E10 runbooks.

The chain is `e0503e9ca9d3 -> a7c3e91d5b24 -> c4d8a2f6e193 -> b8e2c5d1f739 -> e4a8c2d91b36 -> a3f9d7c25e84`. The deployed
backend needs the final revision `a3f9d7c25e84`; until then the endpoints that read income, expenses, analytics and
future obligations answer 500 (accounts still answers 200).

## 1. Facts about the three migrations

| Gate | Revision / parent | Creates or changes | Locks and data | Downgrade |
|---|---|---|---|---|
| 3 | `b8e2c5d1f739` / `c4d8a2f6e193` | on **income** and **expenses**: nullable `client_request_id` uuid and `client_request_fingerprint` varchar(64); `UNIQUE (user_id, client_request_id)`; CHECK `(client_request_id IS NULL) = (client_request_fingerprint IS NULL)` | **ACCESS EXCLUSIVE on both tables** for the length of the transaction; the UNIQUE index is built and the CHECK is scanned over **every existing row** (duration grows with the row count). No existing value is rewritten | fix-forward only: it drops the idempotency keys |
| 4 | `e4a8c2d91b36` / `b8e2c5d1f739` | new table `future_obligations` (checks, unique key, indexes, `REVOKE` from `anon`, `authenticated`, `service_role`) | new objects only; no existing relation is locked or read | refuses to downgrade when rows exist |
| 5 | `a3f9d7c25e84` / `e4a8c2d91b36` | new table `future_obligation_expense_links`; adds `uq_future_obligations_id_user_id`; foreign keys to `future_obligations` and to `expenses (id, user_id)` (needs the existing `uq_expenses_id_user_id`) | SHARE ROW EXCLUSIVE on `expenses` and `future_obligations` for the foreign keys | refuses to downgrade when rows exist |

Each upgrade runs in **one transaction** (all or nothing) and, inside it, `env.py` applies `lock_timeout = 5s` and
`statement_timeout = 1min`, first re-verifies on its own connection that it reached the authorized target and that the backup
manifest matches the receipt's digest (F-02/F-07, [e9a-production-migration.md](e9a-production-migration.md) section 5), and
takes the advisory lock that serializes guarded runs. The data guard
([e9a-production-migration.md](e9a-production-migration.md) section 5) additionally **blocks writes to every existing `public`
table** until the commit, for all five gates (this includes gate 4, whose revision touches no existing table). A busy table
therefore fails the upgrade within seconds and commits nothing. While a lock request is pending (at most 5 s) newer queries on
that table queue behind it, and application writes that arrive during the upgrade wait for it. Run each gate in a quiet window.

## 2. What the tooling checks (per gate)

New read-only scripts in `docs/operations/sql/` (each one is a single `BEGIN READ ONLY ... ROLLBACK` script with 10 s statement,
2 s lock and 60 s idle-in-transaction timeouts, run only through `run_readonly_check.sh`):

| Gate | Preflight (STOP unless every check passes) | Postcheck |
|---|---|---|
| 3 | `c002_preflight` | `c002_postcheck` (then `e10_postcheck`, `e9a_postcheck`) |
| 4 | `g002c1_preflight` | `g002c1_postcheck` (then the gate-3 and older postchecks) |
| 5 | `g002c2_preflight` | `g002c2_postcheck` (then the gate-4 and older postchecks) |

Preflight, all at once: read-only session and the expected database; PostgreSQL >= 15; exactly one `alembic_version` row equal to the
**exact parent** (a later revision means the gate is already applied); the previous gates' objects present (gate 5 also requires
`uq_expenses_id_user_id` valid); none of the gate's objects present, **including partial ones** (a column, constraint, index or
table of the target without its siblings is a STOP); the runner owns the tables it will lock; no conflicting lock on a gate table;
no idle-in-transaction session, old transaction, prepared transaction or ungranted lock, and the runner can see all sessions;
the Data API roles exist but have **no effective access** (table, column or ACL level, nor `PUBLIC`) to the gate's tables. It also
prints the **history baseline** row (`history_baseline`): per table the row count and an order-independent digest of every row
older than a 60 s cut-off over its identifying columns, a second digest over **every column** of those rows (amounts, dates,
currency, titles, everything), plus a hash of the column specification and of owner, ACL and RLS flags.

Postcheck, all at once: target revision or a known later one; exact column, constraint and index specifications (indexes valid and
ready); the all-or-none rule holds on every row; the application role can read and write; the owner is not a Data API role; no
Data API or `PUBLIC` access; and, when the runner passes the baseline, **the historical rows, every value in them, the
columns, owner, ACL and RLS of the existing tables are identical to the preflight** (a row lost, an amount or date changed, or
an ACL widened is a STOP). Records created after the cut-off are ignored. A postcheck without a baseline still runs but
reports those comparisons as `INFO` only.

**Limitation of this comparison.** The postcheck runs after the commit and cannot know who changed a row: a user who edits or
deletes a record older than the cut-off between the preflight and the postcheck also produces a STOP (exit 13). That is
deliberate; investigate it, never wave it through. The proof that the *migration itself* changed nothing is the data guard
inside the migration transaction, where no other session can write.

Guarded runner (`run_guarded_migration.sh <revision> <database>`) accepts exactly these five revisions (never `head`), and in
order: backup receipt bound to **this gate** and the authorized pin, endpoint identity proof, authorized target check, advisory
lock, `alembic current` equal to the parent, preflight (whose baseline is validated before anything changes), the proof, target
and revision again, the single upgrade with the data guard, postchecks (the baseline is passed only to the gate's own
postcheck). Exit codes: [financial-rules-production-release.md](financial-rules-production-release.md) section 15.4.

## 3. Backup requirements (each gate, every time)

The procedure, its guarantees and the residual risks the owner must accept are in
[e9a-production-migration.md](e9a-production-migration.md) section 4; they apply unchanged. In short:

1. Take a **fresh** backup immediately before each gate with `env -u DATABASE_URL ./take_backup.sh <target revision>
   <database> <dump_out> <manifest_out>` (file name `vf_<gate>_pre_<UTC>_rev_<source revision>.dump`). A dump taken before
   the previous gate is rejected (wrong source revision) and so is a snapshot older than 24 hours. One dump never covers two
   gates.
2. Produce the receipt only with `./verify_backup_restore.sh <target revision> <database> <dump> <manifest> <receipt_out>`.
   It restores into a throwaway `vf_restore_*_test` database on a **local** PostgreSQL server it has proven to be local,
   compares every `public` table with the source manifest, runs the gate's preflight on the restored copy and writes the
   sealed receipt. There is no code path that restores over an existing database, and **a restore into production is never
   part of this procedure**; a real recovery is a separate, separately authorized decision.
3. **Any change to any `public` table after the snapshot** makes the upgrade fail without a change (`stale backup`),
   on every gate. Run the gates in the maintenance window with writes paused
   ([financial-rules-production-release.md](financial-rules-production-release.md) section 15).
4. **Scope limit.** The dump is the `public` schema only: no `auth`, `storage`, roles, grants, extension schemas or provider
   settings. Recovering a project also needs the provider's own backups or point-in-time recovery, whose state is **UNKNOWN
   until the owner checks it in the provider dashboard**. Do not describe this backup as a full-project backup.

## 4. Sequence and stop rules

For each gate in order (3, then 4, then 5), and only with the gate's own written authorization:

1. read-only preflight with `run_readonly_check.sh <gate preflight> <database>`; STOP on any `FAIL`;
2. fresh dump, verified restore, receipt (section 3);
3. `BACKUP_EVIDENCE_FILE="$RECEIPT" AUTHORIZED_TARGET_PIN="$PIN" AUTHORIZED_TARGET_PIN_ID="$PIN_ID"
   ./run_guarded_migration.sh <revision> <database>`; do not type `alembic upgrade` by hand;
4. read the runner's postcheck output; `MIGRATED AND VERIFIED (<revision>)` is the only success;
5. smoke checks of the application after gate 3 (expenses, income, analytics answer; future obligations still 500) and after gate 5
   (all answer 200) before the next step is authorized.

STOP, do not retry blindly, report (all exit codes: [financial-rules-production-release.md](financial-rules-production-release.md)
section 15.4): exit 11 (nothing changed; read the named check), exit 12 (the single transaction rolled back;
run the gate's preflight again with `run_readonly_check.sh`: it passes only if the revision is still the exact parent),
any `lock timeout` (a busy table: wait for a quiet period, never kill sessions you do not own), an unexpected revision (never
"fix" it with `stamp`). Gate 3 cannot be undone by a downgrade without dropping the idempotency keys: after gate 3 the remedy is
fix-forward.

## 5. Local rehearsal evidence (not production)

The full chain was run on synthetic data (500 income and 800 expense rows) against PostgreSQL 17.11 and 16.14 with the
shipped scripts: authorized target pin, `take_backup.sh`, restores into a throwaway database on a local PostgreSQL 18,
receipts, the guarded runner for each gate and every postcheck; income and expense rows were identical after every gate, the
endpoints that fail in production returned 200 at the final revision, and the negative scenarios stopped without a change
(dump without the expense rows, 30 h old snapshot with freshly touched files, receipt for another gate, unknown revision,
unauthorized endpoint, disagreeing endpoint, conflicting lock, receipt older than 24 h, busy table within the 5 s lock
timeout, partial gate object, amount changed after the snapshot, a migration altering a historical amount or date, the 1 min
statement timeout).

Timing on local hardware, synthetic rows, PostgreSQL 17 (not a production prediction): gate 3 with 1,000,000 expenses and
500,000 income rows held its locks for about 5 s with the data guard (about 1 s without); `take_backup.sh` took about 7 s; the
preflight and postcheck, whose statement timeout is 10 s, took about 5 s and 4 s at 3,000,000 / 1,500,000 rows.

The rehearsal used disposable databases and proves the tooling, **not** production timing or production state (row counts,
the real lock queue, the provider's pooler, role grants).

## 6. Not yet known (needs the owner or a read-only look at production)

- Row counts of `income` and `expenses` in production, which set the length of gate 3's exclusive lock.
- The provider's backup and point-in-time-recovery state.
- Whether the runner connects directly or through a pooler that drops session settings (the in-transaction timeouts above make the
  upgrade independent of that, but the preflight's own timeouts rely on the connection accepting `SET LOCAL`).
- A quiet window agreed for gate 3.
