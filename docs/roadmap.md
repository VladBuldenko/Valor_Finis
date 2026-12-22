🗺 Roadmap — Valor Finis

This document describes the current project state and the current development direction for Valor Finis.

It focuses on major product milestones rather than small implementation tasks. The direction below reflects today's priorities; it is not an immutable long-term promise.

1. Current Status

Reconciled on 2026-12-13 against `main` @ `803b489` (merged code and history). This section is the authoritative status
record; where older documents (including the MVP gap matrix and readiness gate "Today" columns) disagree, this one is newer.

Four statuses are kept apart. **Implemented** = merged on `main`. **Locally verified** = automated tests and, where noted, a
recorded local iOS Simulator run. **Staging verified** = nothing: no staging environment exists. **Production
operational** = nothing is verified: production, Render and Supabase were not accessed for this record.

| Capability | Implemented | Locally verified | Staging | Production |
|---|---|---|---|---|
| Accounts, Income, Expenses, Categories, Budgets, Transfers, Receipts, Analytics, Financial Overview | yes | tests; simulator for J02-J05, J10-J12 | no | not verified |
| Goals, reservations, priorities | yes | tests; simulator J06-J09 | no | not verified |
| Financial Rules mobile, AUTO and CONFIRM, rule preview | yes | tests; simulator J13, J14 | no | not verified |
| Proposals, Inbox, alerts, execution history | yes | tests; simulator J15-J18 | no | not verified |
| Registration and password recovery | yes | tests; simulator J19, J20 against a local Auth stack | no | not verified; provider settings unknown |
| Income and Expense pagination | yes | automated tests only (merged after the last simulator run) | no | not verified |
| Goal Planning, historical comparisons, combined savings overview | yes | automated tests only; no recorded acceptance | no | not verified |
| Future Obligations and Expense-to-obligation linking | yes | automated tests only; no recorded acceptance | no | not verified |
| Unattended execution (dispatcher) | CLI merged | tests | no | no cron job is documented as created; not claimed |

Simulator evidence: [mvp/local-acceptance-002.md](mvp/local-acceptance-002.md) and
[mvp/local-preflight-mobile-acceptance-001.md](mvp/local-preflight-mobile-acceptance-001.md). It is not staging, not a
physical device and not Android.

**Production update, 2026-12-20 (owner-reported):** the five pending revisions (`a7c3e91d5b24`, `c4d8a2f6e193`,
`b8e2c5d1f739`, `e4a8c2d91b36`, `a3f9d7c25e84`) were applied to production and the production schema is at `a3f9d7c25e84`,
the head of `main`. After the migrations the owner confirmed that financial data is displayed again in the mobile app (Expo
Go on a physical device). Both facts are the owner's statement; the migration outputs and receipts are not part of this
repository and this record did not re-verify them. The earlier cause of the missing data was an inactive production Supabase
project (Auth and Storage unavailable, backend answering `503`), compounded by the schema gap that returned `500` on Income,
Expenses, analytics and future obligations. No provider backups existed. Staging is still not provisioned, so the Staging column above is
unchanged, and the Production column cells that say "needs pending migrations" no longer carry that qualifier (they stay "not
verified" by the project's own acceptance journeys).

2. Implemented Foundation

2.1 Backend Platform

FastAPI modular monolith (Router → Service → Repository → SQLAlchemy → PostgreSQL)

PostgreSQL + SQLAlchemy 2 + Alembic (every schema change is a versioned migration)

Supabase Auth integration (Authorization: Bearer <token>); AUTH_MODE is required and fails closed; development X-User-Id auth is local/test-only

Production deployment: the backend runs on Render, with Supabase-hosted PostgreSQL, Auth, and receipt Storage; production schema changes are applied through Alembic

Security hardening: Supabase Data API (PostgREST) access to application tables is revoked (VF-SEC-01); FastAPI is the only business-data gateway

Centralized domain-error → HTTP mapping

Historical FX snapshots and base-currency analytics (ECB / NBU providers)

API/database validation parity: request schemas reject values the storage columns cannot hold exactly (e.g. amounts beyond NUMERIC(12,2), descriptions over 500 characters) with 422 instead of silent rounding or a 500

2.2 Quality and CI

GitHub Actions backend CI: PostgreSQL 16 → Python 3.9 → Alembic upgrade head → pytest

Test database safety: pytest refuses to run unless the database name ends with _test (e.g. valor_test), because the suite deletes application data

Deterministic tests: business tests never depend on live ECB/NBU availability (the FX resolution boundary is replaced where FX is not under test; provider tests use mocked HTTP)

Concurrency tests for ledger and lifecycle races (row locking)

2.3 Finance Domain

Expenses — CRUD, categories, historical FX snapshot, optional Account link (debit projection)

Categories — CRUD, case-insensitive uniqueness, protected defaults, hide instead of delete when referenced by a budget

Budgets v2 — weekly/monthly/yearly periods, versioned history (BudgetVersion), calendar-aware budget status, pace/projection/risk metrics

Goals v2 — GoalTransaction ledger (opening balance, contributions, withdrawals); balance is ledger-derived and never negative; overfunding allowed; archive instead of delete once history exists

Accounts — checking/savings/cash; AccountTransaction ledger (opening balance, manual adjustments, income, expense, and transfer projections); balance is ledger-derived and may be negative; archive instead of delete once history exists

Account Transfers — same-currency moves between the user's own Accounts; planned (no ledger effect) or posted (a source debit and a destination credit); manual posting of planned transfers; create idempotency; hard delete; a transfer is neither Income nor an Expense

Income — salary/freelance/refund/gift/other, historical FX snapshot, optional Account link (credit projection)

Receipts — upload, storage (local or Supabase Storage), OCR, parsing, confirmation into an Expense with an optional Account link; confirmation is atomic and serialized per receipt

2.4 Analytics v2

Monthly and category summaries in the user's base currency

Spending trend and category trend

Current-month spending forecast (expense-only)

Budget status with period metrics (pace, projection, risk)

Goal progress

Financial Overview (VF-019B) — monthly Income, Expenses, Net (Income - Expenses), and savings rate, plus a monthly income-expense trend, from canonical Income and Expense records only (never Account ledger rows, Transfers, or Goal transactions)

Income feeds analytics only through the Financial Overview. Net is recorded income minus recorded expenses; there is still no bank-reconciled or true cash-flow analytics.

2.5 Mobile Client (apps/mobile)

Expo SDK 58, Expo Router, TanStack Query, TypeScript (strict)

Supabase email/password sign-in; protected routes

Dashboard

Expenses — create/edit/delete, currency, optional Account link

Categories and Budgets management

Goals — funding (contributions/withdrawals), transaction history, archived goals

Analytics

Accounts — active/archived lists, create with optional opening balance, detail with transaction history, manual adjustments, edit, archive/reactivate, delete when no history

Income — list/create/edit/delete with optional Account link

Receipts — upload, review, and confirmation with an optional Account link

Account Transfers — list (planned and posted), create, manual post with an explicit effective date, delete; transfer rows with their counterparty Account in Account history

Financial Overview — month navigation, Income/Expenses/Net/savings rate for the selected month, 6-month history, and an income/expenses/Net card on the Dashboard

Financial Rules (list, editor, preview, history), Inbox with proposals and alerts

Goal priorities, Goal plan, history comparison, savings overview; upcoming bills with Expense linking

Public sign-up and password recovery; paged Income and Expense lists

2.6 Receipts Status

Receipt upload, OCR, and confirmation are implemented and remain available. Further Receipt/OCR expansion is deferred for now and is not the next product milestone. This is a prioritization decision, not a technical deprecation.

3. Financial Model

These distinctions are part of the product and must be preserved:

ACCOUNT
= a real-world place where money exists (checking, savings, cash)
= balance derived from its AccountTransaction ledger
= balance may be negative

INCOME
= money received
= may optionally project a credit into an Account

EXPENSE
= money spent
= may optionally project a debit into an Account

TRANSFER
= money moved between two of the user's own Accounts (same currency)
= NOT Income and NOT an Expense
= posted: a debit on the source and a credit on the destination Account
= planned: no ledger effect until posted

BUDGET
= a spending allocation / limit
= NOT stored cash

GOAL
= an aspirational savings target
= has its own GoalTransaction ledger
= may be linked to an Account through reservations (VF-020C): a reservation earmarks money and never moves it; a Goal is not stored cash and is not connected to any other cash source

Income and Expense are the canonical records; their AccountTransaction rows are synchronized projections. GoalTransaction and AccountTransaction are separate ledgers.

The Financial Overview's Net (Income - Expenses) is recorded income minus recorded expenses. It is not a bank reconciliation, a true cash flow, an Account balance, or net worth.

4. Current Product Phase

MVP completion. The product features of [MVP scope v1.1](mvp/mvp-scope-v1.1.md) are implemented. **Integrated financial
planning is also part of the MVP and is not implemented yet.** Scope v1.1 does not describe it; its
acceptance criteria still have to be added. The agreed development sequence is:

| Stage | What this record can attach to it |
|---|---|
| 1. VF-MVP-FINAL-001 | migration release closure: items 1 to 3 below and the CI item 10; items 1 to 3 closed (owner-reported, section 1) |
| 2. VF-MVP-STAGING-001 | proposed mapping: item 7 |
| 3. VF-MVP-MOBILE-FINAL (current) | proposed mapping: items 5, 6, 8 and 9; Expo SDK 58 upgrade done (VF-MVP-MOBILE-FINAL-001, PR #142), defects D-02 to D-06 fixed (VF-MVP-MOBILE-FINAL-002, PR #143), standalone-build configuration prepared (VF-MVP-MOBILE-FINAL-003); the installable build itself is **not made** |
| 4. VF-GOALS-FINAL | audited and closed (PR open, not merged): the Goals backend and screens were already complete; five mobile gaps fixed, see [mvp/goals-final-acceptance.md](mvp/goals-final-acceptance.md). **Owner acceptance through Expo Go is pending** |
| 5. VF-GOALS-PLANNING-FINAL | integrated financial planning, including VF-GOALS-PLANNING-002C3 (section 8): implemented and tested locally (PR open, not merged), see [mvp/goals-planning-002c3-acceptance.md](mvp/goals-planning-002c3-acceptance.md). **Owner acceptance through Expo Go is pending** |
| 6. VF-MVP-RELEASE-001 | proposed mapping: item 4, release gates, acceptance of the final build |

The stage names and their order are the owner's. The item mapping is engineering's proposal, not an approved scope.

4.1 Open release items

**R** = blocks the release.

| # | Item | Kind |
|---|---|---|
| 1 | ~~**R** Read-only production check: deployed SHA, auto-deploy setting, schema revision, provider backups~~ done, gate A passed (owner-reported) | owner, gate A |
| 2 | ~~**R** Publish the guarded migration tooling~~ done, merged (PR #138) | engineering |
| 3 | ~~**R** Apply the five pending revisions, one authorization per gate~~ done, production at `a3f9d7c25e84` (owner-reported, section 1) | owner + engineering |
| 4 | **R** Production Supabase Auth settings for sign-up and recovery: redirect `valorfinis://auth/callback`, SMTP, confirmation | owner |
| 5 | **R** Installable build: **configuration prepared** in VF-MVP-MOBILE-FINAL-003 (identifier `com.vladbuldenko.valorfinis`, `eas.json` profiles, `expo-dev-client`; see [operations/mobile-standalone-build.md](operations/mobile-standalone-build.md)). **BLOCKED on the owner:** confirm the identifier, create the EAS project, set the three public `EXPO_PUBLIC_*` values in EAS, Apple Developer account and iPhone registration. No build exists and nothing is installed on a device | engineering + owner |
| 6 | **R** Acceptance of J01-J20 and of planning, bills and linking on a physical device against the released backend | QA |
| 7 | **R** Staging environment (gate BR-5 requires acceptance against staging) | owner + engineering |
| 8 | Server-date labels beyond the rule preview (M18); accessibility pass (M20) | P1 |
| 9 | Minor defects D-01 to D-06 of local acceptance 002: D-02 to D-06 fixed in VF-MVP-MOBILE-FINAL-002 (merged, PR #143; tests; D-06 also seen in the simulator); D-01 (first tap under an open keyboard): every form `ScrollView` already sets `keyboardShouldPersistTaps="handled"` and a test now keeps it so, no other code cause was found, **owner device acceptance of D-01 and of the visual fixes is still pending** (planned as one short check on the installed build, [operations/mobile-standalone-build.md](operations/mobile-standalone-build.md) section 4) | P1 |
| 10 | Real backup-restore tests skip in the containerized CI job; the release branch adds a PostgreSQL 17 job that runs them (closed when it is green and merged). Hosted Supabase itself is not exercised | P1 |

4.2 Release gates: proposed simplifications (none is in effect)

The gates in [mvp/mvp-readiness-gates.md](mvp/mvp-readiness-gates.md) stay as approved until the owner changes them. For an
owner-run beta, engineering proposes:

1. Gates H and I (cron activation and observed runs) are not beta conditions: rules are evaluated when the user opens or
   refreshes the app (decision Q2), and no unattended claim is made.
2. BR-9 performance budgets: replace the p95 budgets with a recorded smoke measurement, and restore them before wider use.
3. BR-8 full screen-reader pass: defer under a recorded P1 waiver.
4. BR-5: iOS first, Android later (needs an explicit decision, Q12).
5. BR-5/BR-7 and item 7 above: if the owner accepts testing with dedicated test accounts against production, the separate
   staging environment can be deferred. Engineering does not recommend this while real financial data is in that database.

5. Completed Milestones — Account Transfers and Financial Overview

Account Transfers (VF-018): approved contract (VF-018A, PR #61), schema foundation (VF-018B, PR #62), API with create idempotency (VF-018C, PR #63), manual posting (VF-018D, PR #64), and mobile (VF-018E, PR #65). Same-currency only. The contract and decision record are in docs/modules/account-transfers.md.

Financial Overview (VF-019): discovery (VF-019A), backend (VF-019B, PR #67), mobile (VF-019C, PR #68), and final integration/documentation (VF-019D). The contract and decision record are in docs/modules/financial-overview.md. Physical-device acceptance of the automatic refresh after Income/Expense create/update/delete and Receipt confirmation is pending verification on the first suitable real transaction. Supporting evidence, none of which is device acceptance: static inspection of the mutation call-site wiring, two backend integration tests covering specific Income and Expense mutation sequences, and a one-off local check of the invalidation helpers against a real TanStack QueryClient (scratch script not committed; not an automated regression test). Details are in docs/modules/financial-overview.md section 11.

6. VF-020 Smart Goals & Rules — implemented

VF-020A to VF-020F are merged: Goals hardening, Goal-Account reservations, priorities, the rules engine (outbox, rules,
execution, AUTO, CONFIRM with holds, alerts, dispatcher CLI) and the mobile screens (PR #105-#111). The contract and the stage
history are in [modules/smart-goals-rules.md](modules/smart-goals-rules.md); its stage table predates the merges. The
dispatcher is not scheduled anywhere, and the pending revisions were applied to production on the owner's report (section 1).

Planning work on top of it is also merged: Goal Planning (VF-GOALS-PLANNING-001), history comparison (002A), combined
savings overview (002B), Future Obligations (002C1) and manual Expense-to-obligation linking (002C2).

VF-021 — Financial Connections & Import is a separate strategic stream: consent-driven, read-only bank/application
connections, import, reconciliation and statistics. Implementation is gated by provider, security, privacy and legal
readiness.

7. Later Capabilities

These are product opportunities, not current commitments:

true cash-flow analytics (bank-reconciled; distinct from the implemented Net (Income - Expenses) and savings rate)

consolidated account activity

recurring transactions

notifications

web client

advanced receipt automation

Push notifications and scheduled (calendar-based) rules are not part of the first VF-020 release; each requires its own prerequisites (see docs/modules/smart-goals-rules.md).

8. Current Development Direction

The sequence of section 4. Within VF-GOALS-PLANNING-FINAL, inside the MVP:

- **VF-GOALS-PLANNING-002C3** (implemented, PR open) — one read-only planning view that brings together Goal plans, the history comparison and
  future obligations. Today the combined overview reports `future_obligations_not_modelled`, the bills projection is shown
  next to it and is deliberately not subtracted from historical net flow. 002C3 adds that step without counting a bill
  twice: historical Expenses already contain past bill payments, so only payments linked to an obligation can be removed
  from the history, and unlinked ones must be reported as a limitation. Backend-owned Decimal arithmetic; no new ledger,
  planner or rules engine.

After the MVP:

1. VF-021 Financial Connections & Import.
2. Mobile financial message ingestion and reconciliation.
3. Read-only AI Financial Assistant over existing backend tools, later planning simulations and rule suggestions.
4. Investment management and portfolio analytics.
5. Controlled AI-assisted financial automation.

9. Known Follow-ups

Production is deployed and has received hardening, while additional operational and security hardening remains ongoing, for example:

credential rotation

additional production hardening

authentication/password security settings where applicable

Receipt/OCR edge-case handling (deferred together with further Receipt work)

User timezone semantics: "today" is the server date, so the device and the server can disagree around midnight (planned transfers, effective dates, Financial Overview month state)

Financial Overview known limitations (Dashboard refresh after midnight, non-atomic reads, monthly-summary calendar semantics, pending device refresh acceptance) are listed in docs/modules/financial-overview.md

10. Engineering Principles

Keep the modular monolith until a concrete requirement justifies extracting a component:

Modular Monolith
        ↓
Production usage
        ↓
Measure bottlenecks
        ↓
Identify operational need
        ↓
Extract only necessary components

Possible future extraction candidates (OCR workers, notification processing, heavy analytics) are considered only when independent scaling, failure isolation, or operational needs provide a concrete reason.

Build the next layer only when the current layer is working in real usage.
