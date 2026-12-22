🔌 API Contract — Valor Finis

This document defines the public HTTP contract of the current Valor Finis backend.

It is intentionally concise. FastAPI Swagger remains the detailed interactive schema reference:

http://localhost:8000/docs

1. Base URL

Local API:

http://localhost:8000

Versioned API prefix:

/api/v1

Example:

GET http://localhost:8000/api/v1/expenses

2. Authentication

All business endpoints require an authenticated user.

Development mode

AUTH_MODE=development

Use:

X-User-Id: <UUID>

Example:

X-User-Id: c78a119f-8f95-4316-88cc-97c555a01e65

Supabase mode

AUTH_MODE=supabase

Use:

Authorization: Bearer <access_token>

The backend resolves the user ID from authentication data. Clients do not provide user_id in resource creation payloads.

3. Common Conventions

Content types

JSON endpoints use:

Content-Type: application/json

Receipt upload uses:

Content-Type: multipart/form-data

Identifiers

Resource identifiers are UUID values.

Ownership

All user-owned resources are scoped to the authenticated user.

A resource that does not exist for the current user is treated as unavailable to that user.

PATCH requests

PATCH endpoints accept partial updates.

Empty update bodies are rejected.

Fields that are required by the resource cannot normally be explicitly changed to null.

Delete responses

Successful deletes return:

204 No Content

4. System Endpoints

GET /

Returns basic API metadata.

Response: 200 OK

Example:

{
  "service": "Valor API",
  "version": "0.1.0",
  "status": "running",
  "docs": "/docs",
  "health": "/health"
}

GET /health

Health check for the API process.

Response: 200 OK

{
  "status": "ok",
  "service": "valor-api",
  "version": "0.1.0"
}

5. Categories

Base path:

/api/v1/categories

Endpoints

Method

Path

Success

POST

/api/v1/categories

201

GET

/api/v1/categories

200

GET

/api/v1/categories/{category_id}

200

PATCH

/api/v1/categories/{category_id}

200

DELETE

/api/v1/categories/{category_id}

204

Create Category

POST /api/v1/categories

Request:

{
  "name": "Food",
  "color": "#22C55E",
  "icon": "shopping-cart"
}

Fields:

Field

Required

Notes

name

yes

1–80 characters; whitespace is normalized

color

no

optional UI value, max 20 characters

icon

no

optional UI value, max 50 characters

is_default is controlled by the backend and is not accepted from the client.

Category names are unique per user case-insensitively.

Update Category

PATCH /api/v1/categories/{category_id}

Example:

{
  "name": "Groceries",
  "color": "#16A34A"
}

At least one editable field is required.

Default categories cannot be modified or deleted.

Category Response

{
  "id": "<uuid>",
  "user_id": "<uuid>",
  "name": "Food",
  "color": "#22C55E",
  "icon": "shopping-cart",
  "is_default": false,
  "created_at": "<datetime>",
  "updated_at": "<datetime>"
}

6. Expenses

Base path:

/api/v1/expenses

Endpoints

Method

Path

Success

POST

/api/v1/expenses

201

GET

/api/v1/expenses

200

GET

/api/v1/expenses/{expense_id}

200

PATCH

/api/v1/expenses/{expense_id}

200

DELETE

/api/v1/expenses/{expense_id}

204

Account linkage (VF-017E): an Expense may optionally be linked to an
Account via `account_id` on POST/PATCH. Expense remains the canonical
record - linking it creates a synchronized AccountTransaction ledger
projection (kind="expense", direction="debit") in the linked Account,
which is how that Account's balance comes to reflect it (Account balance
is always SUM(credits) - SUM(debits) over its account_transactions rows
- see the Accounts section below). `account_id` has NO database column
on expenses at all: the value returned on ExpenseResponse is derived
from that projection at read time, never persisted on the Expense row
itself. Linking is allowed only when Expense.currency exactly matches
Account.currency (after normalization) - there is no FX conversion
between Expense and Account, and the ledger always uses Expense.amount,
never base_amount (base_amount is base-currency analytics truth, not the
amount that actually left an Account). Attaching/detaching/moving an
Expense's Account linkage never resolves or touches the Expense's own FX
snapshot (below) - including for a legacy unresolved Expense, whose
snapshot stays fully NULL through any number of linkage changes; only a
genuine monetary field change (amount, currency, or expense_date, the
pre-existing rule below) can ever trigger FX resolution.

List pagination (VF-MVP-BETA-001, BE-3 / M16)

GET /api/v1/expenses is paginated on request and unchanged otherwise.

Query parameters (both optional):

limit - page size, an integer from 1 to 100. Default 50 when only offset is sent.
offset - number of records to skip, an integer of 0 or more. Default 0 when only limit is sent.

Without limit and offset the response is the complete bare JSON array
exactly as before (backward compatible with every shipped client). With
either of them the response is a page envelope:

{
  "items": [<ExpenseResponse>, ...],
  "total": <integer: all expense records of the authenticated user, not only this page>,
  "limit": <integer applied>,
  "offset": <integer applied>
}

Ordering (both modes, so consecutive pages concatenate to the unpaginated
list): expense_date DESC, created_at DESC, id DESC. The last two keys are tie-breakers
that make the order total: records with the same date never swap places
between requests, and a page neither repeats nor skips a record of an
unchanged data set.

Rules: records are always scoped to the authenticated user, in the page and
in total; the page is cut by the database (LIMIT/OFFSET) and the Account
links are read only for the records of the page; an offset at or beyond the
end returns items [] with the real total (200); limit below 1 or above 100,
a negative offset or a non-integer value is 422 (validation_error), never
silently clamped. Pagination is read-only: it changes no amount, FX
snapshot, ledger row, balance or event. total is a record COUNT; clients
must not derive a money total from the loaded records. Offset paging is not
a snapshot: a record created or deleted between two page requests can move
later records, so a client de-duplicates by id and re-reads from the first
page to refresh.

Read one expense

GET /api/v1/expenses/{expense_id}

Returns the ExpenseResponse of one record of the authenticated user, with
account_id derived from the ledger projection like in the list. A record
that does not exist and a record of another user are both 404, so nothing
about another user's data can be learned; a malformed id is 422. This is
how a client opens a record that is not on any loaded page.

Create Expense

POST /api/v1/expenses

Request:

{
  "category_id": null,
  "title": "Groceries",
  "amount": "35.50",
  "currency": "EUR",
  "expense_date": "2026-08-09",
  "description": "Weekly shopping",
  "source": "manual",
  "account_id": null
}

Fields:

Field

Required

Notes

category_id

no

UUID or null

title

yes

1–120 characters

amount

yes

greater than 0, up to 12 digits with 2 decimal places (NUMERIC(12,2):
at most 9999999999.99); more decimal places or digits are rejected with
422, never rounded

currency

no

3 characters, default EUR. Normalized to uppercase; must be exactly 3
alphabetic characters.

expense_date

yes

date

description

no

optional or null, max 500 characters (longer is rejected with 422)

source

no

max 30 characters, default manual

account_id

no

optional Account to link this Expense to; the Account must belong to the
authenticated user, must not be archived, and its currency must exactly
match this Expense's currency

client_request_id

no

optional UUID create idempotency key (VF-MVP-CORE-002), see "Create
idempotency (Income and Expense)" below. Omitted or null keeps the legacy,
non-idempotent behavior

If category_id is provided, the category must belong to the authenticated user.

VF-014B5C: the server resolves a base-currency FX snapshot for every
create/update from amount/currency/expense_date - see "Expense Response"
below. base_amount, base_currency, fx_rate, fx_rate_date, and fx_source
are never accepted on create or update; the request schema uses
extra="forbid", so submitting any of them is rejected with 422. A
foreign-currency expense (currency different from the user's base
currency) dated in the future is rejected with 422 - no rate exists for
a future date.

Update Expense

PATCH /api/v1/expenses/{expense_id}

Example:

{
  "amount": "42.00",
  "description": "Updated amount"
}

At least one field is required.

amount and description follow the same limits as on create (amount up to
12 digits with 2 decimal places; description max 500 characters);
description may be set to null to clear it.

category_id may be set to null to make the expense uncategorized.

`account_id` has three-state PATCH semantics (VF-017E), matching
category_id's own convention exactly: absent from the request leaves the
current linkage untouched; a UUID attaches (if currently unlinked) or
moves (if already linked elsewhere); explicit `null` detaches. The PATCH
is evaluated against its FINAL resulting state, not field-by-field in
isolation - e.g. changing `currency` and `account_id` together in one
request is validated against the combination that results, so an EUR
Expense on an EUR Account can move to a USD Account while also changing
to USD in the same request, as long as the final currency matches the
final Account. There is no silent auto-detach: a currency change that
would leave the Expense linked to a now-mismatched Account is rejected
outright (422), never resolved by detaching on the client's behalf.

Archived-Account rule: rejected only when the PATCH would add NEW
activity to an Account - attaching, or moving INTO an archived Account
(409, the existing "Archived account cannot receive new transactions."
message). Amount/expense_date corrections to an Expense already linked
to an Account that was archived afterward are allowed (this is
maintaining existing history, not new activity), as is detaching from,
deleting from, or moving OUT of an archived Account.

Expense Response

{
  "id": "<uuid>",
  "user_id": "<uuid>",
  "category_id": null,
  "title": "Groceries",
  "amount": "35.50",
  "currency": "EUR",
  "expense_date": "2026-08-09",
  "description": "Weekly shopping",
  "source": "manual",
  "account_id": null,
  "base_amount": "35.50",
  "base_currency": "EUR",
  "fx_rate": "1.00000000",
  "fx_rate_date": "2026-08-09",
  "fx_source": "identity",
  "created_at": "<datetime>",
  "updated_at": "<datetime>"
}

account_id is read-only and fully derived (VF-017E): Expense has no
account_id database column at all, so this value is resolved from the
AccountTransaction projection at read time - null means unlinked.

FX snapshot fields (VF-014B5C, all read-only, optional, added by the
server - never accepted as input):

Field

Notes

base_amount

amount converted to the user's base currency (VF-014B5B), using the
historical rate for expense_date, quantized to 2 decimal places.

base_currency

the base currency base_amount is denominated in.

fx_rate

units of base_currency per 1 unit of currency:
base_amount = amount * fx_rate.

fx_rate_date

the actual published rate date used. May be earlier than expense_date
(weekends/holidays, bounded lookback); never later than it.

fx_source

"identity" (currency already equals the base currency), "ecb", or
"nbu".

All five fields are null together only for a legacy expense created
before VF-014B5C whose snapshot has not yet been resolved (resolution
happens automatically the next time the expense receives a monetary
update). Every expense created after VF-014B5C always has them
populated.

7. Budgets

Base path:

/api/v1/budgets

Endpoints

Method

Path

Success

POST

/api/v1/budgets

201

GET

/api/v1/budgets

200

PATCH

/api/v1/budgets/{budget_id}

200

DELETE

/api/v1/budgets/{budget_id}

204

Create Budget

POST /api/v1/budgets

Request:

{
  "category_id": null,
  "name": "Monthly groceries",
  "limit_amount": "400.00",
  "currency": "EUR",
  "period": "monthly",
  "start_date": "2026-08-01",
  "end_date": "2026-08-31"
}

Fields:

Field

Required

Notes

category_id

no

UUID or null

name

yes

1–120 characters; trimmed, must not be blank

limit_amount

yes

greater than 0

currency

no

default EUR; normalized to uppercase; exactly 3 letters

period

no

weekly, monthly, or yearly; default monthly

start_date

yes

date

end_date

no

must not be before start_date

Duplicate budgets are rejected for the same user, name, period, and start date.

Budgets are listed newest start date first; budgets with the same start date keep a stable order (creation time).

Update Budget

PATCH /api/v1/budgets/{budget_id}

At least one field is required.

category_id and end_date may be set to null.

Rules (errors carry a stable `code`):

- currency cannot be changed (409 budget_immutable_field).
- period and start_date can be changed only until the budget's first period has completed (409
  budget_immutable_field afterwards). Sending the stored value again is not a change.
- end_date cannot be set before today (409 budget_retroactive_deactivation).
- The resulting end_date must not be before the resulting start_date, including when only one of the two
  is sent (422 budget_date_range_invalid); nothing is saved.
- A limit or category change adds one version to the budget history; it applies from the current period,
  or from the first period for a budget that has not started yet.
- Renaming onto an existing name, period and start date is 409 budget_already_exists.

Budget Response

Returns the create fields plus:

id
user_id
created_at
updated_at

8. Goals

Base path:

/api/v1/goals

Endpoints

Method

Path

Success

POST

/api/v1/goals

201

GET

/api/v1/goals

200

PATCH

/api/v1/goals/{goal_id}

200

DELETE

/api/v1/goals/{goal_id}

204

POST

/api/v1/goals/{goal_id}/transactions

201

GET

/api/v1/goals/{goal_id}/transactions

200

PUT

/api/v1/goals/priorities

200

Funding model (VF-016):

current_amount is READ-ONLY on every Goal endpoint. It is not accepted by
POST /api/v1/goals or PATCH /api/v1/goals/{goal_id} - sending it is
rejected (extra fields are forbidden). A Goal always starts at 0 and can
only be funded or drawn down afterward through
POST /api/v1/goals/{goal_id}/transactions.

Balance source (VF-016D, storage removed in VF-016G): every current_amount
value returned by this API - from POST /api/v1/goals, GET /api/v1/goals,
PATCH /api/v1/goals/{goal_id}, and GET /api/v1/analytics/goal-progress - is
computed directly from the goal_transactions ledger at read time
(opening_balance + contribution - withdrawal). The Goal row has no balance
column at all: goal_transactions is the only persisted source of a Goal's
balance.

Create Goal

POST /api/v1/goals

Request:

{
  "name": "Vacation",
  "target_amount": "2000.00",
  "currency": "EUR",
  "target_date": "2026-12-31",
  "status": "active"
}

Fields:

Field

Required

Notes

name

yes

1–150 characters

target_amount

yes

greater than 0

currency

no

default EUR; trimmed; must contain only ASCII characters; normalized to
uppercase; must then be exactly three ASCII letters A-Z (VF-020B1)

target_date

no

optional date

status

no

active, completed, archived; default active; never auto-derived

Every new Goal is created with current_amount = 0.00. Sending
current_amount in this request is rejected (422).

Goal currency validation (VF-020B1): "eur" is accepted and stored as
"EUR". Any value that is not exactly three ASCII letters after trimming
and uppercasing - for example "EU", "EURO", "12$", "E1R" or "ÉUR" - is
rejected with 422. Input containing any non-ASCII character is rejected
before uppercasing, so values such as "ıNR" or "uſd" are also 422 even
though uppercasing would turn them into "INR" or "USD". A value with surrounding whitespace that is longer
than three characters (for example " EUR") fails the three-character
length check and is also rejected with 422. The same rule applies to
currency in PATCH /api/v1/goals/{goal_id}.

Update Goal

PATCH /api/v1/goals/{goal_id}

At least one field is required.

target_date may be set to null.

Sending current_amount in this request is rejected (422).

Overfunding is allowed: target_amount may be lowered below the Goal's
current ledger-derived balance at any time. There is no amount business
rule to satisfy - the old "current_amount <= target_amount" rule was
removed along with current_amount's client-writability. status is never
auto-changed based on balance/target comparisons; it remains a manual
field.

Currency immutability (VF-016E): currency may be freely changed while the
Goal has no transaction history. As soon as any GoalTransaction exists for
the Goal - opening_balance, contribution, or withdrawal, regardless of the
Goal's current ledger balance - an actual currency change is rejected with
409 Conflict ("Goal currency cannot be changed after transaction history
exists."). Resending the Goal's current currency (normalized, any casing)
is not an actual change and is always allowed, even with history. This
exists because every GoalTransaction amount is expressed in its Goal's
currency (since VF-020B3 each new row also stores a copy of it):
changing Goal.currency after history exists would reinterpret every
historical ledger amount in a different currency, which is invalid. All
other fields - name, target_amount, target_date, status - remain freely
editable regardless of transaction history.

Every balance-changing and metadata-changing write on a Goal (contribution/
withdrawal creation, and now currency-affecting PATCH/DELETE) locks the
owned Goal row with SELECT ... FOR UPDATE before checking transaction
history, so a currency change or deletion can never race against the
Goal's first transaction and see a stale "no history" state.

Goal Response

Returns the goal fields plus:

id
user_id
created_at
updated_at

current_amount is always present in the response (backward compatible),
computed from the goal_transactions ledger as described above and never
persisted on the Goal row itself. It may exceed target_amount -
overfunding is a valid, representable state.

Partitions (VF-020C2), all read-only and ledger-derived:

tracked_amount - net amount of the unlinked partition (rows without an
Account).

linked_amount - net amount reserved against Accounts (linked contributions
minus linked withdrawals, all Accounts). current_amount = tracked_amount +
linked_amount.

allocations - array of { "account_id", "amount" } with the Goal's CURRENT
non-zero Account partitions, ordered by account_id. It is a summary, not an
audit history: released (zero) partitions are not listed. The Goal's
transaction history is the audit trail; each transaction exposes a nullable
account_id. These fields appear on every Goal response (list, create,
PATCH). GET /api/v1/analytics/goal-progress is unchanged and keeps using
current_amount.

Priorities (VF-020D, implemented): every Goal response carries a read-only
priority_rank (integer >= 1, or null). Non-archived Goals (active and
completed) are ranked, 1 = highest; archived Goals have priority_rank null.
POST and PATCH never accept priority_rank (extra fields are forbidden); it is
controlled by the lifecycle (a new non-archived Goal is appended last,
archiving clears it without compaction, reactivating appends it last) and by
PUT /api/v1/goals/priorities. GET /api/v1/goals returns non-archived Goals by
priority_rank ascending, then archived Goals by created_at descending, id
ascending.

PUT /api/v1/goals/priorities

Request: { "goal_ids": [uuid, ...] } - the complete ordered set of the
user's non-archived Goals (extra fields forbidden). Response: 200 with the
complete canonical Goal list (including archived Goals) in the normal Goal
response shape. 422 for a malformed or duplicate id; 404 "Goal not found."
for an unknown Goal or a Goal owned by another user (indistinguishable); 409
when an archived Goal is supplied, when a ranked Goal is missing (stale set -
reload and retry), or for an empty list while the user has ranked Goals; the
exact current order again is an idempotent 200. The call takes the user
advisory lock L0, never writes a money row and needs no client_request_id.

Manual floor warning (VF-020E5, merged; extended additively by VF-020E7): the POST
/api/v1/goals/{goal_id}/transactions response (201 and the 200 replay) gains an
additive warnings list; GET /api/v1/goals/{goal_id}/transactions is unchanged. The list
is empty, or has one object { "code": "minimum_unallocated_floor",
"minimum_unallocated_floor": "1000.00", "projected_reservable_amount": "700.00",
"projected_rule_capacity": "-300.00" },
and only for a successful linked contribution: projected_reservable_amount is
reservable_amount minus the contribution, and the warning appears only when it is
strictly below the Account's enabled floor. It is advisory: not persisted, not part of
the idempotency payload, never blocks (the reservable-capacity 409 is unchanged).
On a replay the warnings are recomputed from the current Account and floor state
(for the stored contribution, already reserved, the projected amount is the current
reservable_amount). Tracked contributions, withdrawals and releases always return [].
projected_rule_capacity (VF-020E7, additive, only inside a triggered warning) is
projected_reservable_amount - minimum_unallocated_floor - active_rule_holds; active holds
alone never trigger the warning, and an occupied-key replay does not subtract the stored
contribution a second time.

Account additive fields (VF-020E5, merged; VF-020E7 adds two): every Account response carries
minimum_unallocated_floor - the floor_amount of the user's ENABLED
MINIMUM_UNALLOCATED_FLOOR rule for that Account, otherwise "0.00". It does not change
reservable_amount, unallocated_amount or any balance. Archived Accounts still return
their configured enabled floor. VF-020E7 adds active_rule_holds (sum of the planned
amounts of unexpired awaiting_confirmation proposals on the Account, "0.00" until CONFIRM
exists) and rule_capacity = reservable_amount - minimum_unallocated_floor -
active_rule_holds (signed, may be negative). Both are derived, read-only and never change
a balance or block a manual operation.

Financial rules (VF-020E5 CRUD, VF-020E7 execution): /api/v1/financial-rules
  POST (201), GET, GET /{id}, PATCH /{id}, DELETE /{id} (204), and
  POST /{id}/enable | /pause | /disable.
Rule types (discriminated by rule_type): INCOME_ALLOCATION, MINIMUM_UNALLOCATED_FLOOR,
OVERCOMMITMENT_ALERT, BUDGET_ALERT. A rule is created as draft, version 1; clients never
send user_id, status, version, active_since or timestamps (422). Status changes use the
action endpoints only. A MINIMUM_UNALLOCATED_FLOOR rule and (since VF-020E7) an
INCOME_ALLOCATION rule with execution_mode AUTO can be enabled / paused / disabled;
enabling re-validates the source Account and target Goals (archived 409, currency 422)
and sets effective_from to the server date of the first activation when it was absent.
Since VF-020E8 CONFIRM allocation rules can be enabled too; alert rules stay drafts (enable returns 409). A material
edit increments version (execution_mode, source_account_id, income_sources, policy,
percent, cap_at_target, allow_partial, effective_from, targets, floor_amount, the alert
subject); name, description, execution_order and target positions do not. A missing or
foreign rule / Account / Goal / Budget is 404; a lifecycle conflict (duplicate floor or
alert subject, archived Account / Goal, invalid transition, delete of an enabled or
paused rule, delete of a rule that has any execution) is 409; a currency mismatch or
inconsistent fields is 422. Deleting a Goal or Budget, or deleting / changing the currency
of an Account, that a rule or an execution item references is a controlled 409 (archiving
is allowed).

POST /api/v1/financial-rules/{rule_id}/preview (VF-BE-2, authenticated): a HYPOTHETICAL, read-only dry run of an
INCOME_ALLOCATION rule in ANY status (draft, enabled, paused, disabled) for a sample income. Body:
{ "sample_income": { "amount": "3000.00", "source": "salary" } } (amount: positive Decimal, at most 12 digits and
2 decimals; source optional, one of the income sources; no other field, the currency is the rule's source Account
currency). Response 200: { hypothetical: true, rule_id, rule_version, rule_status, execution_mode (AUTO | CONFIRM),
policy, as_of_date, computed_at, sample_income { amount, currency, source, source_selected_by_rule (null without a
source) }, capacity { account_id, currency, actual_reservable, assumed_income_credit, hypothetical_reservable,
minimum_unallocated_floor, active_rule_holds, rule_capacity }, predicted_outcome (full | partial | skipped |
blocked), effect (would_apply | would_hold | none), reason_code, items [{ goal_id, position, priority_rank,
planned_amount, selected_amount }], planned_total, selected_total, notices }. All money is a two-decimal string.
Capacity: actual_reservable is the Account's reservable amount today (the sample is not in it);
assumed_income_credit is the sample amount, a NEW hypothetical credit and not a recorded transaction;
hypothetical_reservable = actual_reservable + assumed_income_credit (the sample is counted exactly once, which is
what real execution sees after a real Income is recorded); rule_capacity = hypothetical_reservable -
minimum_unallocated_floor - active_rule_holds.
effect separates the modes: would_apply (AUTO) is a hypothetical INTERNAL Goal reservation, never a bank transfer;
would_hold (CONFIRM) is a hypothetical 168-hour proposal and hold, with nothing reserved until the user confirms;
none for skipped and blocked. The preview itself creates neither: nothing is recorded, credited, reserved or held.
Source selection IS evaluated: when source_selected_by_rule is false the result is predicted_outcome skipped,
reason_code income_source_not_selected, effect none, and no items. Provenance, activation (active_since,
effective_from) and the 7-day window of a real future event are NOT simulated. Archived Account or Goal and
currency mismatch are normal 200 responses with predicted_outcome blocked and the reason code.
notices (fixed machine tokens): hypothetical_snapshot, income_not_recorded, real_event_eligibility_not_simulated,
other_enabled_rules_not_simulated (only the requested rule is simulated, so real execution capacity may differ
when other enabled allocation rules consume it first), and rule_not_enabled for a draft, paused or disabled rule
(the result is hypothetical, not an assertion that the rule would execute while inactive).
Errors: 404 financial_rule_not_found (unknown or foreign rule, the same body), 409
financial_rule_preview_not_available (not an allocation rule), 422 validation_error, 401 auth_*. It runs in its own
PostgreSQL READ ONLY, REPEATABLE READ transaction that is always rolled back, takes no locks, and shares its
allocation decision (rule_allocation_planner.decide) with real AUTO / CONFIRM execution.

POST /api/v1/financial-rules/evaluate (VF-020E7, authenticated): drains at most `limit`
(query, 1-100, default 20) DUE income events of the CALLER ONLY, in strict per-user FIFO
order, and runs their AUTO rules. It is idempotent, creates no new identities and never
scans Income. Response 200: { processed, deferred, failed_retryable, dead, blocked,
outcomes } where blocked means the user's queue head is leased or waiting for a retry and
outcomes counts committed execution statuses. There is no cross-user endpoint. A best-effort
drain also runs after an Income create / update / delete response; it is NOT an unattended
guarantee (that needs the periodic dispatcher of VF-020E10).

GET /api/v1/rule-executions (VF-020E7, authenticated): { items, total, limit, offset },
newest first, filters rule_id and status, limit 1-100 (default 20), offset >= 0. Each item
has id, rule_id, rule_version, status (executed | executed_partial | skipped | blocked;
the CONFIRM states exist from VF-020E8), reason_code, source_* snapshot, capacity_*
snapshot, items (goal_id, account_id, position, planned_amount, applied_amount,
goal_transaction_id) and audit (code, actor, related_event_id, details, created_at).
Amounts are decimal strings. A rule-generated allocation is a contribution GoalTransaction
linked to the source Account with no client_request_id; nothing else is created (no
AccountTransaction, Income or Expense).

CONFIRM proposals (VF-020E8, authenticated, user-scoped; a missing or foreign id is 404):
  GET /api/v1/rule-proposals?limit&offset&status   list, newest hold first (limit 1-100)
  GET /api/v1/rule-proposals/{id}
  POST /api/v1/rule-proposals/{id}/confirm
  POST /api/v1/rule-proposals/{id}/reject
A proposal has id, rule_id, rule_name, rule_version, status (awaiting_confirmation | executed |
executed_partial | rejected | expired | cancelled), reason_code (superseded | stale |
source_changed | source_deleted | rule_inactive), partial, hold_sequence, expires_at (168 h after
creation), source_* snapshot, account_id, currency, planned_total, confirm_capacity (only while
awaiting: reservable - floor - prior holds, own and later holds excluded) and items (goal_id,
goal_name, planned_amount, applied_amount, goal_transaction_id, target_amount, current_amount,
expected_amount). Confirm / reject of a terminal proposal return its stored state (200) with
no second effect; confirm of an expired proposal returns it as expired. A confirm whose
revalidation fails first commits cancelled (stale) and then returns 409. Reads normalize due
proposals to expired. Creating a proposal writes no GoalTransaction or balance; confirming
writes the frozen amounts once.

Rule alerts (VF-020E9B, merged in PR #93; live alerting needs the E9A migration applied):
  GET /api/v1/rule-alerts?limit&offset&acknowledged   newest first, limit 1-100 (default 20), user-scoped
  POST /api/v1/rule-alerts/{id}/acknowledge           idempotent; keeps the first acknowledged_at; 404 when
                                                      missing or foreign
An alert has id, rule_id (null once the rule was deleted), rule_type (MINIMUM_UNALLOCATED_FLOOR |
OVERCOMMITMENT_ALERT | BUDGET_ALERT), subject_type (account | budget), subject_id, subject_name (null once the
subject was deleted), period_key (Budget period start as an ISO date, or the Account episode E1, E2, ...),
level (watch | at_risk | exceeded for a Budget; breached for an Account), created_at, acknowledged_at and
resolved_at (an Account episode ended). The list also returns available=false (and no items) while the
rule_alerts table does not exist. POST /api/v1/financial-rules/evaluate gains alerts_available (false only
when the table is missing), alerts_created, alerts_resolved and alerts_failed (true when the alert evaluation
raised; the drain result is still valid). Alert rules (OVERCOMMITMENT_ALERT, BUDGET_ALERT) can be enabled, paused and
disabled; enabling is a 409 while the alert table does not exist. An alert never blocks an Expense, Transfer or
reservation and moves no money.

Periodic dispatcher (VF-020E10, local branch): a CLI process, NOT an HTTP endpoint - there is no public cross-user
dispatcher API. Planned, NOT implemented: /preview.

Delete Goal

DELETE /api/v1/goals/{goal_id}

Safe deletion (VF-016E): a Goal with no transaction history is hard-
deleted (204). A Goal with any transaction history - opening_balance,
contribution, or withdrawal, regardless of the Goal's current ledger
balance (a fully-withdrawn 0.00-balance Goal still counts) - cannot be
hard-deleted: the request is rejected with 409 Conflict ("Goal with
transaction history cannot be deleted. Archive it instead."), and the Goal
and its full transaction history remain unchanged. There is no separate
archive endpoint: PATCH /api/v1/goals/{goal_id} with
{"status": "archived"} is the mechanism for retiring a history-bearing
Goal a user no longer wants to use, and it continues to work regardless of
transaction history. Status is never changed automatically by either
endpoint.

The 409 is a controlled application-level check (the owned Goal row is
locked and its transaction history checked before any delete is
attempted), not a caught database error - the existing
goal_transactions.goal_id foreign key (ON DELETE RESTRICT) remains in
place underneath purely as defense-in-depth and must never surface to a
client as a raw error or a 500.

Create Goal Transaction

POST /api/v1/goals/{goal_id}/transactions

Request:

{
  "type": "contribution",
  "amount": "100.00",
  "description": "Payday transfer",
  "client_request_id": "5f0c6a8e-3d2b-4c1a-9e7f-2b8d4a6c1e90"
}

Fields:

Field

Required

Notes

type

yes

"contribution" or "withdrawal" only - "opening_balance" is
system/migration-only and is rejected here (422)

amount

yes

greater than 0, up to 12 digits with 2 decimal places

description

no

optional, max 255 characters

effective_date

no

business date of the transaction, a calendar date "YYYY-MM-DD"
(VF-020B3). Omitted or null means the server date. Today and past dates
are accepted; on a new request a future date is rejected with 422 ("Goal
transaction effective date cannot be in the future.") - a replay of an
already used client_request_id is resolved by the Idempotency rules below
instead. Datetime strings, timestamps and other formats are rejected with
422, so no timezone can change the recorded day.

client_request_id

no

UUID create idempotency key (VF-020B3), see Idempotency below. Optional
for tracked requests so older clients keep working; the mobile app always
sends one. Required when account_id is set (VF-020C2).

account_id

no

UUID of an Account of the same user (VF-020C2). Omitted or null: tracked
partition. Set: linked partition of that Account, see Account-linked
operations below. Requires client_request_id.

currency is not a request field: the transaction's currency is always
copied from the Goal and a client-sent currency is rejected (422).

Business rules:

A Goal's balance can never become negative: a withdrawal whose amount
exceeds the Goal's current ledger-derived balance is rejected with 409
Conflict ("Withdrawal exceeds the current goal balance.").

Overfunding above target_amount is allowed for contributions - there is no
upper bound on a Goal's balance.

Account-linked operations (VF-020C2): the optional account_id selects the
partition the operation applies to. Omitted or null means the tracked
partition (everything above applies unchanged: the balance check of a
withdrawal is against the tracked partition only). An Account id means the
Goal's partition linked to that Account: a contribution is a reservation, a
withdrawal is a release. A reservation moves no money and writes no
AccountTransaction; the Account's current_balance does not change. A linked
request (contribution or withdrawal) MUST carry client_request_id (422
otherwise) and its effective_date must be omitted or equal to the server
date today (422 for a past or a future date); the stored date is always
today. Validation order for a NEW request (a key that already identifies a
stored transaction is resolved first, see Idempotency):

- linked contribution: schema (422) -> date (422) -> Goal (404) -> Account
  (404) -> archived Goal (409) -> archived Account (409) -> currency
  mismatch between Goal and Account (422, "Goal and Account currencies must
  match.") -> capacity (409, "Reservation exceeds the Account's reservable
  capacity."): the Account's reservable_amount must be positive and at
  least the amount;
- linked withdrawal: schema (422) -> date (422) -> Goal (404) -> Account
  (404) -> currency mismatch (422) -> amount greater than the Goal's
  partition for that Account (409, "Withdrawal exceeds the goal amount
  reserved against this account."). Archived Goals and Accounts still allow
  releases; no capacity check applies;
- tracked: unchanged (future date 422 -> Goal 404 -> archived contribution
  409 -> tracked-partition shortfall 409 with the existing message).

A missing and another user's Goal or Account are indistinguishable (both
404). Locks are taken in the order Goal -> Account (a linked contribution
locks the Account row; a linked withdrawal only reads it), so concurrent
reservations against one Account can never exceed its capacity, while
reservations against different Accounts do not serialize.

Archived goals (VF-020B1): a contribution to a Goal whose status is
archived is rejected with 409 Conflict ("Archived goal cannot receive
contributions.") and nothing is written. Withdrawals from an archived Goal
remain allowed under the same balance rule (a withdrawal above the balance
is still 409). Active and completed Goals accept both contributions and
withdrawals. Existing transactions of an archived Goal are never changed.

Every write locks the owned Goal row (SELECT ... FOR UPDATE) before
checking the Goal's status and calculating the balance from transaction
history, so two concurrent requests against the same Goal are serialized
and can never both validate against the same stale balance. Archiving a
Goal (PATCH status="archived") takes the same row lock, so a contribution
and a concurrent archive are serialized: either the contribution commits
first and the archive follows, or the archive commits first and the
contribution is rejected with 409.

Transactions are append-only: there is no PATCH or DELETE for an existing
transaction. A correction is represented later by a new, opposite
transaction (a compensating entry), never by editing history.

Every new transaction stores currency = the Goal's currency (read from the
locked Goal row) and an effective_date (the request value, or the server
date when omitted). Rows written before VF-020B3 keep NULL in these
columns; they are never backfilled from created_at.

Idempotency (VF-020B3): client_request_id is unique per user across all of
the user's Goals (the database constraint
uq_goal_transactions_user_id_client_request_id).

- First request with a key: 201, exactly one transaction is created and
  stores the key.
- Exact replay (same key, same payload): 200 with the originally stored
  transaction; nothing new is written.
- Same key, different payload: 409 Conflict ("client_request_id has
  already been used for a different goal transaction."); nothing is
  written and the original is not revealed or changed.
- Payload comparison: goal_id (from the path), type, amount as a decimal
  value ("10" equals "10.00"), and description exactly as stored (it is
  never normalized, so null and "" differ). effective_date is compared
  only when the replay request states one: an omitted (or null)
  effective_date is ignored, so a retry after midnight still replays the
  original transaction with its original date instead of conflicting with
  a recomputed "today".
- A key is resolved before the Goal's current state is checked: an exact
  replay returns 200 even if the Goal has since been archived or its
  balance can no longer cover the original withdrawal. A new key follows
  the normal rules (archived contribution 409, insufficient balance 409).
- The lookup is always scoped to the authenticated user: another user's
  keys are never visible and never match. When the request has no key, or
  the user has not used the key yet, the normal Goal rules apply - a
  missing Goal or another user's Goal is 404. When the user's own key is
  already bound to one of the user's transactions, the request is
  resolved against that transaction before any Goal lookup: a different
  goal_id (including a missing or another user's Goal id) or any other
  payload difference is a 409 conflict. That 409 depends only on the
  user's own stored transaction and reveals nothing about the target
  Goal.
- Concurrent requests with the same key create exactly one transaction:
  the others resolve as replay (200) or conflict (409) - through the
  Goal row lock and, for different Goals, through the unique constraint
  (the losing insert is rolled back and resolved against the winner) -
  never as a raw database error or 500.
- A bound key is resolved first: a replay stating a different
  effective_date is a 409 even when that date is in the future. The
  future-date check (422) applies only to new requests (no key, or a key
  not used yet) and runs before the Goal lookup, so for them it takes
  precedence over 404 and the archived/balance 409s.

Without client_request_id every request creates a new transaction (201)
and the stored key is NULL; no key is generated by the server.

Response: 201 with the created transaction, or 200 with the original
transaction for an idempotent replay (see Goal Transaction Response
below).

List Goal Transactions

GET /api/v1/goals/{goal_id}/transactions

Returns the Goal's full transaction history, newest first
(created_at DESC, id DESC). Includes migration-created opening_balance
entries alongside contribution/withdrawal entries. Another user's Goal
behaves as not found (404), the same as every other Goal endpoint.

Goal Transaction Response

Field

Notes

id

transaction identifier

goal_id

owning Goal identifier

user_id

owner (denormalized, always the Goal's owner)

type

"opening_balance", "contribution", or "withdrawal" - GET history can
return opening_balance even though POST can never create one

amount

always positive; direction is carried by type

description

optional, may be null

created_at

for opening_balance entries created by migration backfill, this is the
original Goal's created_at, not the migration's run time

currency

the Goal's currency, stored with every transaction (NOT NULL in the
database since VF-020B4). The response field is still declared optional so
a server running this code keeps serializing rows correctly before that
migration is applied to its database; once applied it is never null.

effective_date

business date "YYYY-MM-DD" (VF-020B3); null only for history recorded
before VF-020B3 - clients display created_at for it

client_request_id

the create request's idempotency key, or null when none was sent (and for
all earlier history)

Goal plan preview (VF-GOALS-PLANNING-001)

POST /api/v1/goals/{goal_id}/plan

Read-only and advisory: a preview of how much to set aside and, for a
hypothetical monthly amount, roughly when the Goal could be reached. It
performs NO write, takes no row lock, creates no transaction, reservation or
schedule, and does not judge whether the plan is affordable (free cash flow
is not modelled). POST only because the optional hypothetical amount travels
in the body. Authenticated and ownership-scoped: another user's Goal is
404 "Goal not found.", the same as every other Goal endpoint. 200 on success.

Request (the body may be omitted or {}):

{ "monthly_contribution": "150.00" }

monthly_contribution is optional: >= 0, at most 2 decimal places, at most
12 digits, finite. Anything else (negative, more precision, NaN/Infinity,
not a number, unknown fields) is 422 before any calculation. Zero is valid
and answered with outcome "no_contribution".

Schedule (the one documented assumption): the first hypothetical installment
is today (the server date); the following ones are the first day of each next
calendar month; only installments on or before target_date count. All
amounts have 2 decimal places; the required installment is rounded UP to the
cent (exact integer-cent arithmetic).

Response:

Field

Notes

goal_id, currency, goal_status, as_of

as_of is the server date the plan was worked out for

target_amount, current_amount, tracked_amount, linked_amount

current_amount is the Goal's ledger-derived amount (tracked + linked), the
same value every Goal response returns; no second balance source. tracked is
progress with no claim on any Account; linked is money reserved against
Accounts (an earmark, never a bank transfer)

remaining_amount

max(target_amount - current_amount, 0); never negative

overfunded_amount

max(current_amount - target_amount, 0)

target_date

the Goal's target date or null

plan_status

"archived", "already_funded" (remaining is zero, reached or overfunded),
"no_target_date", "target_date_passed", or "ready"

installment_count, required_per_installment, first_installment_date,
last_installment_date

set only when plan_status is "ready"; otherwise null. A target date today or
later this month is one installment (today)

horizon_months

600: the longest what-if projection

what_if

null unless monthly_contribution was sent. Otherwise: monthly_contribution;
outcome "reaches_target", "no_contribution", "not_reachable_within_horizon",
"already_funded" or "not_applicable" (archived Goal); installments_needed and
estimated_completion_date (set only for "reaches_target"); and
on_or_before_target_date (null without a usable target date or estimate). It
is an estimate, never a guarantee


Goal history comparison (VF-GOALS-PLANNING-002A)

GET /api/v1/goals/{goal_id}/plan/history-comparison

Read-only and advisory: sets the Goal plan's required installment next to the
user's RECORDED income and expenses of the last three COMPLETED calendar
months. It performs NO write (the base currency is read without the
first-use settings bootstrap), takes no lock and creates nothing. It is
recorded past activity, not a forecast and not a guarantee that a
contribution is affordable. Authenticated and ownership-scoped: another
user's Goal is 404 "Goal not found.". No request body. 200 on success.

Sources (nothing is recalculated independently): the required installment is
the Goal plan's own (POST /goals/{goal_id}/plan, unchanged); the monthly
figures are the income-expense trend's (GET /analytics/income-expense-trend):
canonical Income and Expense records only, base-currency amounts only.
Account balances, opening balances, adjustments, Account Transfers and Goal
transactions are never read, so none of them is income or an expense and a
linked record is never counted twice. Budget limits are not spending.

Rules:

- The months are the three calendar months before the month containing the
  server date; the current, incomplete month is never included.
- A month "has activity" when it has at least one resolved Income AND one
  resolved Expense. A month without activity is left out of the averages and
  is not counted as zero (missing records are not proof of zero obligations).
- Any unresolved Income/Expense (no base-currency amount) in ANY of the three
  months makes the history unusable: no average is shown.
- The history is usable with at least two active months and no unresolved
  records. average = exact Decimal sum of the included months / months_used,
  rounded half-even to the cent. Income, expenses and net flow are each
  averaged once, so income minus expenses may differ from the net average by
  one cent.
- historical_difference = average_monthly_net_flow - required_per_installment;
  it may be negative, and it is set only when status is "comparable".

Response:

Field

Notes

goal_id, as_of, goal_currency, base_currency

as_of is the server date; base_currency is the currency the history is in

status

"comparable" (average and installment in the same currency);
"insufficient_data" (too little or unresolved history); "currency_mismatch"
(goal_currency is not base_currency; nothing is converted);
"no_required_installment" (the Goal plan has none: no target date, target
date passed, already funded, or archived). Precedence: no_required_installment,
then currency_mismatch, then insufficient_data

limitations

always "budgets_not_modelled" and "goal_commitments_not_modelled" (existing
Goal reservations and active allocation rules are not subtracted); plus, as
they apply, "unresolved_currency_data", "fewer_than_two_active_months",
"months_without_activity_excluded"

analysis_period_start, analysis_period_end

first day of the oldest and last day of the newest analysed month

months

exactly three completed months, oldest first: period_start, period_end,
income_total, expense_total, net_flow, income_count, expense_count,
unresolved_income_count, unresolved_expense_count, has_activity,
included_in_average

months_used

months that contribute to the averages; 0 when none are shown

average_monthly_income, average_monthly_expenses, average_monthly_net_flow

null unless the history is usable (also shown for no_required_installment and
currency_mismatch, in base_currency, never converted)

required_per_installment

the Goal plan's installment in goal_currency, or null

historical_difference, difference_direction

null unless "comparable"; direction is "surplus", "equal" or "shortfall"


Goal savings overview (VF-GOALS-PLANNING-002B)

GET /api/v1/goals/savings-overview

Read-only and advisory: adds up the HYPOTHETICAL required installments of every
planned Goal, month by month for 12 calendar months starting with the current
one, and sets each month next to the user's RECORDED average monthly net flow
of the last three COMPLETED months. It performs NO write (the base currency is
read without the first-use settings bootstrap), takes no lock and creates,
schedules, reserves and transfers nothing. These are required installments the
Goal plan calculates, not scheduled payments, and the overview never says they
are affordable. Authenticated and scoped to the caller's own Goals and records.
No request body or parameters. 200 on success; an empty overview for a user
with no Goals.

Sources (nothing is recalculated independently): each Goal's installment is
its own Goal plan (POST /goals/{goal_id}/plan, unchanged: one installment
today, one on the 1st of each following month, none after the target date,
rounded UP to the cent); the Goals and their tracked/linked amounts are one
grouped read for all Goals (no per-Goal query); the history is the same
analysis as the Goal history comparison (GET /goals/{goal_id}/plan/history-comparison)
and the income-expense trend: Income and Expense records only, base-currency
amounts only.

Rules:

- A Goal is planned only when it is active, expressed in the base currency, has
  something left to fund (remaining_amount > 0) and a target date that is today
  or later. Every other Goal is excluded, with exactly one reason, checked in
  this order: archived, completed, already_funded (reached or overfunded),
  no_target_date, target_date_passed, other_currency. A Goal without a future
  target date is UNPLANNED; it is never counted as "zero savings needed".
- A planned Goal contributes its required_per_installment in window month k
  (0 = the current month) when k < installment_count, so it stops contributing
  after its target date. The same installment is used in every month it
  contributes. Each month's total_required is the exact sum of its
  contributions; nothing is rounded again. The installment is rounded up per
  Goal, so a Goal's installments may add up to a few cents more than its
  remaining_amount.
- Target amounts, tracked progress and linked reservations are never summed
  into monthly totals: tracked_amount and linked_amount only reduce what
  remains, and each is counted once. Existing reservations are not recurring
  expenses.
- Goals in another currency than the user's base currency are NEVER added or
  converted. They are counted in exclusions.other_currency, their currencies are
  listed, and is_total_complete is false (the totals are incomplete).
- Budget limits are not subtracted from income or net flow. Enabled
  income-allocation rules are not counted as future contributions. Future
  recurring bills, Budget commitments and other obligations are not modelled.
- The history uses the Goal history comparison's rules: a month "has activity"
  with at least one resolved Income AND one resolved Expense; a month without
  activity is left out of the averages (never counted as zero); any unresolved
  Income/Expense in any of the three months makes the history unusable; at
  least two active months are needed; averages are the exact Decimal sum /
  months_used, rounded half-even to the cent.
- A month's historical_difference = average_monthly_net_flow - THAT month's
  total_required, set only when history.status is "comparable" and at least one
  Goal has an installment in that month. It may be negative.
- planned_goals (and each month's contributions) are in display order: the
  Goal's priority_rank, 1 first.

Response:

Field

Notes

as_of, base_currency, horizon_months

as_of is the server date; every figure is in base_currency; horizon_months is 12

is_total_complete

false when Goals in another currency were left out of the totals

planned_goals

goal_id, name, priority_rank, target_date, remaining_amount,
installment_count, required_per_installment, first_installment_date,
last_installment_date, continues_after_window (installments go on after the
12-month window)

months

exactly 12, current month first: period_start, period_end, installment_date
(as_of for the current month, else the 1st), total_required,
planned_goal_count, contributions (goal_id, amount), historical_difference,
difference_direction ("surplus", "equal" or "shortfall"; null with the
difference)

exclusions

counts: archived, completed, already_funded, no_target_date,
target_date_passed, other_currency; other_currencies (sorted currency codes)

history

status: "comparable", "insufficient_data" (planned Goals exist but the history
is too thin or unresolved) or "no_planned_goals" (nothing to compare);
analysis_period_start, analysis_period_end, months (three completed months,
oldest first, shaped as in the Goal history comparison), months_used,
average_monthly_income, average_monthly_expenses, average_monthly_net_flow
(null unless usable)

limitations

always, last: "budgets_not_modelled", "goal_commitments_not_modelled",
"future_obligations_not_modelled"; before them, as they apply (in this order):
"unresolved_currency_data", "fewer_than_two_active_months",
"months_without_activity_excluded" (history data quality; only when a Goal is
planned), "other_currency_goals_excluded", "goals_without_target_date",
"goals_with_passed_target_date"


Integrated financial planning (VF-GOALS-PLANNING-002C3)

GET /api/v1/goals/integrated-planning

Read-only and advisory: ONE month-by-month plan for 12 calendar months starting
with the current one, joining the recorded history of the last three COMPLETED
months, the user's future obligations and the Goal savings overview. It performs
NO write (the base currency is read without the first-use settings bootstrap),
takes no lock and creates no Expense, payment, transfer, reservation or link.
Authenticated and scoped to the caller's own data. No body or parameters. 200
on success; a user with no data gets status "insufficient_data". Nothing is
calculated a second time: the history is the Goal history summary (002A), the
Goal installments are the Goal savings overview (002B), the occurrences are the
Upcoming Bills projection (002C1). GET /goals/savings-overview and
GET /future-obligations/upcoming are unchanged.

The double-count rule (the only new rule):

- A recorded Expense may already hold the payment of an obligation, so the
  future obligations are NOT simply subtracted from historical net flow.
- Only an EXPLICIT link (Expense to obligation occurrence, 002C2) identifies such
  an Expense. A matching name, date or amount is never evidence of a link, and a
  link is the user's statement, not a verified bank payment.
- An Expense is "identified" when it has a link, is in the base currency, has a
  resolved base amount and its OWN expense_date is in an analysed month (the
  due date of the occurrence is irrelevant: a payment made early or late is
  counted where it was recorded). Each Expense has at most one link, so it is
  removed at most once. Other users' records are never read.
- For each analysed month: adjusted_expense_total = recorded_expense_total -
  identified_linked_expense_total; adjusted_net_flow = income_total -
  adjusted_expense_total. The recorded figures are returned beside the adjusted
  ones, and no Expense is changed or deleted.
- Averages are the exact Decimal sum over the included months / months_used,
  rounded half-even to the cent ONCE (no intermediate rounding), so an adjusted
  average can differ by one cent from recorded average + linked average.
- Each forecast month: projected_remainder = average_adjusted_net_flow -
  remaining_obligations_total - goal_contributions_total. Positive is an expected
  remainder, negative an expected deficit. It is null (never zero) when the history
  is not usable (status "insufficient_data").
- remaining_obligations_total = scheduled_obligations_total (base-currency
  occurrences of ACTIVE obligations; in the current month only those on or after
  as_of) - linked_obligations_total (occurrences that already have a linked
  Expense, for example paid early: they are listed but not forecast again).
- An unlinked payment stays inside the ordinary expenses. When an active
  base-currency obligation had a scheduled occurrence in an included month with
  no link, the limitation "unlinked_historical_obligations" is returned, because
  the forecast may then count that payment twice.
- Archived obligations are never forecast. Their linked payments still leave the
  ordinary base (the user said that Expense paid that obligation, and it is no
  longer expected) and are counted in linked_archived_obligation_count. A one-time
  obligation occurs once in the window; its linked payment leaves the base and
  does not recur.
- Nothing is converted. A linked Expense in another currency stays in the
  ordinary base, an obligation or Goal in another currency is left out of the
  totals and listed, and the *_complete flag is false.
- Budget limits are not spending, future Smart Rule executions are not counted,
  and existing reservations are neither subtracted nor added: a Goal's remaining
  amount already contains them. The current month is still in progress, so its
  remainder is not an exact forecast of the money left at its end.

Response:

Field

Notes

as_of, base_currency, horizon_months, status

as_of is the server date; every figure is in base_currency; horizon_months is 12;
status is "comparable" or "insufficient_data"

limitations

in this order, as they apply: "unresolved_currency_data",
"fewer_than_two_active_months", "months_without_activity_excluded",
"unlinked_historical_obligations", "linked_to_archived_obligations",
"linked_other_currency_not_adjusted", "other_currency_obligations_excluded",
"other_currency_goals_excluded", "goals_without_target_date",
"goals_with_passed_target_date"; always, last: "current_month_incomplete",
"budgets_not_modelled", "smart_rules_not_modelled"

history

analysis_period_start, analysis_period_end, months (three completed months,
oldest first: period_start, period_end, income_total, recorded_expense_total,
identified_linked_expense_total, adjusted_expense_total, recorded_net_flow,
adjusted_net_flow, income_count, expense_count, linked_expense_count,
unresolved_income_count, unresolved_expense_count, has_activity,
included_in_average), months_used, average_monthly_income,
average_recorded_expenses, average_identified_linked_expenses,
average_adjusted_expenses, average_recorded_net_flow, average_adjusted_net_flow
(all null unless usable), identified_linked_expense_count,
unlinked_historical_occurrence_count, linked_other_currency_count,
linked_archived_obligation_count

months

exactly 12, current month first: period_start, period_end,
is_current_incomplete_month, scheduled_obligations_total,
linked_obligations_total, remaining_obligations_total,
goal_contributions_total, planned_goal_count, projected_remainder,
remainder_direction ("surplus", "equal" or "shortfall"; null with the
remainder), occurrences (obligation_id, name, schedule, due_date, amount,
currency, linked_expense_id, linked_expense_date, counted_in_forecast)

planned_goals, goal_exclusions, is_goal_total_complete

as in the Goal savings overview (priority order; counts per exclusion reason)

active_obligation_count, excluded_obligation_currencies, is_obligation_total_complete

active obligations that can fall due in the analysed months or the window;
other currencies with an occurrence in the window (sorted); false when
occurrences in another currency were left out


9. Receipts

Base path:

/api/v1/receipts

Endpoints

Method

Path

Success

POST

/api/v1/receipts/upload

201

POST

/api/v1/receipts/{receipt_id}/process

200

POST

/api/v1/receipts/{receipt_id}/confirm

200

GET

/api/v1/receipts

200

GET

/api/v1/receipts/{receipt_id}

200

DELETE

/api/v1/receipts/{receipt_id}

204

Receipt Status

uploaded
processing
processed
confirmed
failed

Upload Receipt

Preferred file-upload endpoint:

POST /api/v1/receipts/upload

Request type:

multipart/form-data

Form field:

file

The backend validates the file, stores it, and creates a receipt record.

Accepted: JPEG (.jpg/.jpeg), PNG (.png) and PDF (.pdf), where the declared MIME type and the file extension must belong together (415 otherwise), the file must not be empty (422) and must not exceed the configured size limit (413). A refused or failed upload leaves no receipt row and no stored file.

The file is stored under the uploader's own area (`<upload dir>/<user_id>/<generated name>`); the client's file name never decides where it lands.

OCR reads images only. A PDF is accepted at upload but OCR cannot read it: processing it ends in 422 "Receipt OCR processing failed." and status `failed`. The mobile app offers images only.

Receipt Lifecycle Is Server-Owned

A receipt exists only because POST /api/v1/receipts/upload stored a file, moves forward only through POST .../process and POST .../confirm, and is linked to its Expense only by the atomic confirmation. There is no public route that creates a receipt from client-supplied metadata (`POST /api/v1/receipts`) or edits one (`PATCH /api/v1/receipts/{id}`): both answer 405 (`method_not_allowed`). They were removed in VF-MVP-CORE-005A because a client-writable status, expense_id, OCR result or file location let an authenticated user forge a processed or confirmed receipt, link an unrelated Expense, rewrite OCR evidence, or reset a confirmed receipt and confirm it again (a second Expense and a second Account debit). The mobile app never used either route. OCR processing and confirmation still write these fields internally.

A stored `storage_path` is never trusted when it is used (defense in depth for legacy rows): OCR reads, and receipt deletion removes, only a file inside the requesting user's own storage area (a local path must resolve inside `<upload dir>/<user_id>/`; a `supabase://` path must name the configured bucket and an object under `<user_id>/`). Any other path is treated as a missing file when processing (status `failed`, 404 "Receipt file not found.") and is left untouched when deleting (the receipt row is still deleted).

Process Receipt

POST /api/v1/receipts/{receipt_id}/process

Starts OCR processing for a stored receipt.

Allowed starting states:

uploaded
failed

Typical successful transition:

uploaded
   ↓
processing
   ↓
processed

OCR failure transitions the receipt to:

failed

Any failure after the receipt moved to `processing` (not only an OCR error) leaves it `failed`, so a retry is always possible; a receipt is never left in `processing` by a failed request. The status check and the move to `processing` are one locked step: two simultaneous process requests run OCR once and the second gets 409 "Receipt cannot be processed in its current status.". OCR never creates an Expense or any other financial record.

An amount larger than the storable maximum (9,999,999,999.99) is treated as a misread and left undetected (`total_amount_detected` null) for the user to supply.

Processed data may include:

ocr_text
merchant_detected
total_amount_detected
currency_detected
purchase_date_detected

Confirm Receipt

POST /api/v1/receipts/{receipt_id}/confirm

Request fields are optional corrections to OCR output, plus an optional Account link for the created expense:

{
  "category_id": null,
  "title": "LIDL",
  "amount": "24.99",
  "currency": "EUR",
  "expense_date": "2026-08-09",
  "description": "Created from receipt",
  "account_id": null
}

account_id (optional, create semantics):

omitted or null → the created expense is unlinked
UUID            → the created expense is linked to that account

The account rules are the same as for POST /api/v1/expenses with account_id:

- the account must belong to the authenticated user (otherwise 404 "Account not found.")
- the account must be active (otherwise 409 "Archived account cannot receive new transactions.")
- the account currency must exactly match the expense's final currency (otherwise 422 "Expense currency must match the account's currency to link them.")

A linked confirmation also creates the expense's debit account transaction (kind "expense", direction "debit"). The receipt stores no account reference; the response's expense.account_id reports the link.

For confirmation, the final resolved values must contain:

title
amount
currency
expense_date

Each value can come either from OCR-detected data or from the confirmation request.

Successful confirmation:

processed receipt
      ↓
create expense
      ↓
optional account debit (when account_id is set)
      ↓
link expense to receipt
      ↓
receipt status = confirmed

Expense creation, the optional account debit, and receipt confirmation are one atomic transaction: if any step fails (for example an account or FX error), no expense, no account transaction, and no receipt change are saved, and the receipt stays processed.

Confirmation locks the receipt row before checking its status, so concurrent confirmations of the same receipt are serialized: exactly one succeeds and the other is rejected as already confirmed.

`currency` follows the Expense rule (exactly three letters, otherwise 422 at the request boundary). A stored detected value the Expense rules refuse (for example a malformed currency written through PATCH) is treated as missing: 422 "Required receipt confirmation data is missing." until the user supplies it.

Confirmation has no idempotency key. When the response is lost, the outcome is read back with `GET /api/v1/receipts/{id}` (`status` "confirmed" and `expense_id` mean it was committed); a blind repeat is refused with 409 and cannot create a second Expense.

Response:

{
  "receipt": {
    "...": "ReceiptResponse"
  },
  "expense": {
    "...": "ExpenseResponse"
  }
}

A confirmed receipt cannot be confirmed again.

Receipt Response

Main fields:

{
  "id": "<uuid>",
  "user_id": "<uuid>",
  "expense_id": null,
  "file_url": null,
  "storage_path": "uploads/receipts/...",
  "status": "processed",
  "ocr_text": "...",
  "merchant_detected": "LIDL",
  "total_amount_detected": "24.99",
  "currency_detected": "EUR",
  "purchase_date_detected": "2026-08-09",
  "created_at": "<datetime>",
  "updated_at": "<datetime>"
}

10. Analytics

Base path:

/api/v1/analytics

Analytics endpoints are read-only and scoped to the authenticated user.

Monthly Summary

GET /api/v1/analytics/monthly-summary?year=2026&month=8

Query parameters:

Parameter

Required

Validation

year

yes

2000–2100

month

yes

1–12

Response:

{
  "total_spent": "250.75",
  "expenses_count": 12,
  "base_currency": "EUR",
  "unresolved_expenses_count": 0
}

VF-014B5D: total_spent is BASE-currency spending, summed from each
matching Expense's already-persisted base_amount (VF-014B5C) - never the
original mixed-currency amount, and never recomputed at read time (no
amount * fx_rate here, no ECB/NBU call). base_currency is the user's
authoritative base currency (VF-014B5B), from financial_settings, not
derived from whichever Expense happens to appear first; it is still
returned with zero Expenses. expenses_count counts only resolved
Expenses (base_amount is not null) included in total_spent.
unresolved_expenses_count counts matching legacy Expenses whose FX
snapshot has not been resolved yet (base_amount is null) - these are
excluded from total_spent but are never silently treated as zero-valued;
expenses_count + unresolved_expenses_count is the total number of
matching Expenses for the period.

VF-MVP-CORE-006: every money and percentage value in every Analytics
response is an exact two-place decimal string, including zero ("0.00",
never "0") - an empty month, an untouched Budget (spent), a Budget that is
not exceeded (exceeded_amount) or is exceeded (remaining) and a fully
funded Goal (remaining_amount).

Category Summary

GET /api/v1/analytics/category-summary

Response item:

{
  "category_id": "<uuid-or-null>",
  "category_name": "Food",
  "total_spent": "120.50",
  "expenses_count": 5,
  "base_currency": "EUR",
  "unresolved_expenses_count": 0
}

VF-014B5D: total_spent/expenses_count/base_currency/
unresolved_expenses_count follow the same base-currency rules as Monthly
Summary above, applied per category. A category whose matching Expenses
are all unresolved is still returned (never silently omitted), with
total_spent "0.00", expenses_count 0, and unresolved_expenses_count > 0.

VF-MVP-CORE-006: the list is ordered by category_name (case-insensitive),
then category_id, exactly like the category trend - never by which Expense
is newest or by database row order - so a client list does not reshuffle.
Uncategorized sorts by its name like any other entry.

Spending Trend

GET /api/v1/analytics/spending-trend?period=month&count=6

VF-015B: a bounded historical base-currency spending time series, distinct
from Budget Status (per-Budget, original-currency, current-period-only)
and from Monthly/Category Summary (single period only). Always calculated
against the server's current date - there is no public as_of parameter.

Query parameters:

Parameter

Required

Validation

period

yes

one of "day", "week", "month"

count

no

integer >= 1; defaults to 30/12/6 for day/week/month when omitted;
rejected with 422 if it exceeds the per-period maximum: 366 (day), 104
(week), 24 (month)

Calendar boundaries: day buckets are a single date; week buckets run
Monday through Sunday; month buckets run the 1st through the last day of
the month (leap years handled correctly). The returned series always ends
with the bucket containing today, and always contains exactly `count`
buckets - a period with no Expenses is still emitted as an explicit zero
bucket (total_spent "0.00"), never omitted.

Response:

{
  "base_currency": "EUR",
  "period": "month",
  "count": 6,
  "as_of": "2026-09-17",
  "buckets": [
    {
      "period_start": "2026-04-01",
      "period_end": "2026-04-30",
      "effective_end": "2026-04-30",
      "is_complete": true,
      "total_spent": "100.00",
      "expenses_count": 2,
      "unresolved_expenses_count": 0
    }
  ],
  "period_over_period": {
    "current_period_start": "2026-08-01",
    "current_period_end": "2026-08-31",
    "previous_period_start": "2026-07-01",
    "previous_period_end": "2026-07-31",
    "current_total_spent": "150.00",
    "previous_total_spent": "100.00",
    "absolute_change": "50.00",
    "percent_change": "50.00",
    "direction": "up"
  }
}

- total_spent per bucket is BASE-currency spending, summed from each
  resolved Expense's persisted base_amount (VF-014B5C) - never the
  original mixed-currency amount, never recomputed from fx_rate. The same
  resolved/unresolved rule as Monthly/Category Summary applies per
  bucket: a legacy Expense with no FX snapshot yet, or a resolved Expense
  whose persisted base_currency no longer matches the user's current
  base_currency, is excluded from total_spent and counted in
  unresolved_expenses_count instead - never treated as zero-valued.
- effective_end = min(period_end, as_of). is_complete = period_end <
  as_of. The bucket containing today is therefore always incomplete
  until its calendar period fully elapses; a future-dated Expense can
  never appear in it.
- period_over_period compares the two most recent COMPLETE buckets in
  the returned series - never the current, in-progress bucket against a
  finished one. It is null when fewer than two complete buckets exist in
  the requested range (e.g. count=1, or a brand-new range with only the
  current period so far).
- percent_change is null when previous_total_spent is 0 - percentage
  change is mathematically undefined there, never reported as infinity,
  100, or 0. absolute_change and direction are always populated
  regardless.
- direction is "up" when absolute_change > 0, "down" when < 0,
  "unchanged" when exactly 0. This is a fixed comparison rule, not a
  "stable" threshold band - period_over_period never buckets a small
  change into "unchanged" the way a future trend-direction feature might.
- Never performs an FX/network call - reads only already-persisted
  base_amount, exactly like Monthly/Category Summary.

Category Trend

GET /api/v1/analytics/category-trend?period=month&count=6

VF-015C: bounded historical base-currency spending trends broken down by
category - Spending Trend above, split per category, with each category
getting its own bucket series and its own period_over_period comparison.
Always calculated against the server's current date - there is no public
as_of parameter.

Query parameters:

Parameter

Required

Validation

period

yes

one of "day", "week", "month"

count

no

same defaults/maximums as Spending Trend: 30/12/6 default and 366/104/24
maximum for day/week/month respectively

category_id

no

must be a category owned by the authenticated user; 404 if it does not
exist or belongs to another user (the response never distinguishes the
two cases). Omit to get every category with matching Expenses in range.
There is no separate sentinel value for Uncategorized - it is included
automatically whenever a matching Expense has category_id null.

Response:

{
  "base_currency": "EUR",
  "period": "month",
  "count": 6,
  "as_of": "2026-09-17",
  "categories": [
    {
      "category_id": "<uuid-or-null>",
      "category_name": "Food",
      "buckets": [
        {
          "period_start": "2026-04-01",
          "period_end": "2026-04-30",
          "effective_end": "2026-04-30",
          "is_complete": true,
          "total_spent": "100.00",
          "expenses_count": 2,
          "unresolved_expenses_count": 0
        }
      ],
      "period_over_period": { "...": "same shape as Spending Trend above" }
    }
  ]
}

- Bucket fields, effective_end/is_complete semantics, the resolved/
  unresolved-FX rule, and period_over_period semantics are all identical
  to Spending Trend above, applied per category instead of to the user's
  overall spending.
- categories only includes a category when it has at least one matching
  Expense in the requested range - including when every matching Expense
  is unresolved/incompatible-currency, so a category is never silently
  hidden just because none of its data has resolved yet. A category
  configured by the user but with zero Expenses anywhere in the range is
  not returned, unless category_id explicitly requested it - in that
  case it is always returned, with every bucket at "0.00".
- Uncategorized: any matching Expense with category_id null is grouped
  under category_id: null, category_name: "Uncategorized" - the same
  fallback Category Summary already uses.
- Deleted-category limitation: deleting a Category sets
  Expense.category_id to NULL (the foreign key is ON DELETE SET NULL).
  Expenses that belonged to a since-deleted category therefore appear
  under Uncategorized from that point on - there is no historical record
  of the deleted category's name, and this endpoint does not attempt to
  recover or reconstruct one.
- categories is ordered by category_name case-insensitive ascending, with
  category_id as a deterministic tie-breaker - never by spending amount.
  Ranking categories by spend is a separate, not-yet-built concern.
- Never performs an FX/network call - reads only already-persisted
  base_amount, exactly like Spending Trend.

Spending Forecast

GET /api/v1/analytics/spending-forecast

VF-015D: a deterministic projection of the authenticated user's TOTAL
base-currency spending for the CURRENT calendar month, using a simple
current-pace model. This is CURRENT-MONTH SPENDING PACE PROJECTION only -
it is not a cash-flow, income, savings, or net-worth forecast, and it
does not use previous months, seasonality, or any history at all. Takes
no query parameters - period is always the calendar month containing
today; there is no as_of, history-length, or model-selection parameter.

Response (available):

{
  "base_currency": "EUR",
  "method": "linear_run_rate",
  "forecast_status": "available",
  "period_start": "2026-09-01",
  "period_end": "2026-09-30",
  "as_of": "2026-09-17",
  "days_in_month": 30,
  "days_elapsed": 17,
  "spent_to_date": "500.00",
  "expenses_count": 8,
  "unresolved_expenses_count": 0,
  "average_daily_spending": "29.41",
  "projected_spending": "882.35"
}

Response (incomplete data):

{
  ...,
  "forecast_status": "incomplete_data",
  "average_daily_spending": null,
  "projected_spending": null
}

- method is always "linear_run_rate" today - exposed explicitly so a
  future model (e.g. a historical-baseline average) can be added later as
  an additional, separately-named option without implying today's single
  model is more sophisticated than it is. No historical/rolling-average/
  seasonal/hybrid model is implemented in VF-015D.
- Formula: average_daily_spending = spent_to_date / days_elapsed;
  projected_spending = average_daily_spending * days_in_month. Both use
  full Decimal precision internally and are quantized to money precision
  only once, separately, at the end - projected_spending is never
  computed from the already-rounded average_daily_spending value shown in
  the response (that would introduce real cent-level drift).
- days_elapsed is inclusive of today (the current, still-accumulating
  day) - a day-1-of-the-month projection is intentionally simple and can
  be volatile (a single early purchase extrapolates across the whole
  month); this is not dampened or smoothed. On the last day of the month,
  projected_spending equals spent_to_date exactly, after quantization.
- Only Expenses from the 1st of the current month through today
  (inclusive) are counted - a future-dated Expense (possible only for a
  base-currency expense; a foreign-currency one dated in the future is
  already rejected at creation) never affects the pace, and a previous
  month's Expenses are never included.
- spent_to_date sums each resolved Expense's persisted base_amount
  (VF-014B5C/B5D) directly - never the original mixed-currency amount,
  never recomputed from fx_rate. Never performs an FX/network call.
- forecast_status is "incomplete_data" - with average_daily_spending and
  projected_spending both null - when at least one matching current-month
  Expense is unresolved (base_amount is null) or persisted against an
  incompatible base_currency. A projection is never computed from known-
  incomplete monetary data, and unresolved rows are never silently
  ignored while still presenting a number. spent_to_date/expenses_count/
  unresolved_expenses_count are always populated regardless of
  forecast_status - they reflect resolved data only.
- A month with zero Expenses is "available" with spent_to_date, average_
  daily_spending, and projected_spending all "0.00" - this is a valid,
  meaningful result for a linear pace model, not an error or missing-data
  state.

Financial Overview

GET /api/v1/analytics/financial-overview?year=2026&month=9

VF-019B: Income, Expenses, Net (Income - Expenses), and savings rate for
one calendar month, in the user's base currency. The detailed rules and
decision record are in docs/modules/financial-overview.md.

Query parameters:

year   required integer, 2000..2100
month  required integer, 1..12

Out-of-range, missing, or non-integer values are 422. There is no public
as_of: "today" is always the server date.

Response:

{
  "income_total": "2500.00",
  "expense_total": "1830.40",
  "net_flow": "669.60",
  "savings_rate_percent": "26.78",
  "income_count": 2,
  "expense_count": 41,
  "unresolved_income_count": 0,
  "unresolved_expense_count": 1,
  "base_currency": "EUR",
  "period_start": "2026-09-01",
  "period_end": "2026-09-30",
  "as_of": "2026-10-02",
  "effective_end": "2026-09-30",
  "period_state": "complete",
  "data_status": "incomplete_data"
}

- Sources: only canonical Income and Expense records, Account-linked or
  not. Account ledger rows (opening balances, adjustments, and the
  projections of linked Income/Expenses), Account Transfers (planned or
  posted), and Goal contributions/withdrawals are never included, so a
  linked record is never counted twice. Income with source "refund" is
  income; it is never subtracted from Expenses.
- Dates: period_state "complete" (period_end < as_of) includes the whole
  month; "in_progress" (the month contains as_of, also on its last day)
  includes records through as_of inclusive, effective_end = as_of;
  "future" (period_start > as_of) is a valid 200 with zero totals and
  counts, savings_rate_percent null, and effective_end null.
  Future-dated records are never included. monthly-summary is unchanged
  and still counts its whole calendar month.
- Money: totals sum each resolved record's persisted base_amount snapshot
  (never the original mixed-currency amount, never re-resolved FX - reads
  make no FX/network call). All amounts are strings with two decimal
  places; an empty month is "0.00".
- net_flow = income_total - expense_total; it may be negative or zero.
  It is recorded income minus recorded expenses - NOT a bank-reconciled
  cash flow, an Account balance change, available cash, or net worth.
- savings_rate_percent = net_flow / income_total * 100, rounded to two
  decimal places with ROUND_HALF_EVEN; negative values are returned as-is
  (never clamped), and a rate that rounds to zero is "0.00", never
  "-0.00"; null exactly when income_total is zero. It is unrelated to Goal
  funding.
- A record is unresolved when base_amount is null or its snapshot
  base_currency differs from the user's base currency. It is excluded
  from its sum, counted in unresolved_income_count /
  unresolved_expense_count, and never treated as a known zero.
  data_status is "incomplete_data" when either unresolved count is
  greater than zero, otherwise "complete_data" (also for an empty month).
- income_count / expense_count count only the resolved records included
  in their totals.

Income-Expense Trend

GET /api/v1/analytics/income-expense-trend?count=6

VF-019B: the same figures as Financial Overview for `count` consecutive
calendar months, oldest first, ending with the month containing the
server's current date.

Query parameters:

count  optional integer, default 6, 1..24 (anything else, including a
       non-integer, is 422)

Response:

{
  "base_currency": "EUR",
  "as_of": "2026-10-02",
  "count": 6,
  "buckets": [
    {
      "income_total": "4500.00",
      "expense_total": "2500.00",
      "net_flow": "2000.00",
      "savings_rate_percent": "44.44",
      "income_count": 2,
      "expense_count": 30,
      "unresolved_income_count": 0,
      "unresolved_expense_count": 0,
      "period_start": "2026-05-01",
      "period_end": "2026-05-31",
      "effective_end": "2026-05-31",
      "is_complete": true
    }
  ]
}

(one bucket shown; the response always has exactly `count` buckets)

- Every month in the window is returned, including months with no
  records. No future month is ever returned.
- effective_end = min(period_end, as_of); is_complete = period_end <
  as_of, so the current month - including on its last day - is not
  complete and includes records through as_of only.
- Each bucket's figures are identical to Financial Overview's for the
  same month and date: same sources, money, savings-rate, unresolved,
  and count rules. There is no per-bucket data_status; a bucket with
  unresolved records has a non-zero unresolved count.

Budget Status

GET /api/v1/analytics/budget-status

Always calculated against the server's current date - there is no public
as_of parameter. Historical/arbitrary-date period browsing is intentionally
out of scope for VF-014B3 and belongs to VF-015's own, deliberately
designed API.

Status is calculated against the budget's current calendar period (VF-014B2/
B3): limit_amount and category_id are resolved from the BudgetVersion
applicable to that period, not necessarily the budget's live values, and
spent only counts same-currency expenses within the effective window.

VF-014B4 adds deterministic current-period pace metrics (days_in_period
through risk_status below). These are a simple linear projection over the
CURRENT period only - no previous periods, no moving averages, no
spending-pattern history. A large recurring expense early in a period can
make the projection overreact; improving that with historical data is
deliberately deferred to VF-015 Analytics & Forecasting v2.

- days_remaining includes today for an active budget
  (days_in_period - days_elapsed + 1) - today is both an elapsed day and
  still a day the user may spend on.
- projected_spending = (spent / days_elapsed) * days_in_period for an
  active budget, never capped at limit_amount; equals spent once a period
  has ended; null while not yet started (no observed pace exists yet) -
  projected_surplus/projected_deficit are null exactly when this is null.
- risk_status: "exceeded" whenever spent > limit_amount, regardless of
  lifecycle state; otherwise "healthy" for not_started/ended; for an
  active budget, projected utilization <=90% is "healthy", >90-100% is
  "watch", and >100% is "at_risk" (a fixed product rule, not a
  statistical model - 90.00% exactly is healthy, 100.00% exactly is watch).

Response item:

{
  "budget_id": "<uuid>",
  "budget_name": "Monthly groceries",
  "category_id": "<uuid-or-null>",
  "category_name": "Food",
  "period": "monthly",
  "period_start": "2026-09-01",
  "period_end": "2026-09-30",
  "effective_start": "2026-09-01",
  "effective_end": "2026-09-30",
  "period_state": "active",
  "is_partial_period": false,
  "limit_amount": "400.00",
  "spent": "250.00",
  "remaining": "150.00",
  "exceeded_amount": "0.00",
  "utilization_percent": "62.50",
  "is_exceeded": false,
  "days_in_period": 30,
  "days_elapsed": 16,
  "days_remaining": 15,
  "average_daily_spending": "15.63",
  "daily_spending_allowance": "10.00",
  "projected_spending": "468.75",
  "projected_surplus": "0.00",
  "projected_deficit": "68.75",
  "risk_status": "watch"
}

Goal Progress

GET /api/v1/analytics/goal-progress

current_amount here is ledger-derived (VF-016D), the same as every other
Goal read - see the Goals section's "Balance source" note. remaining_amount
is floored at 0; progress_percent is never capped at 100 - an overfunded
goal (current_amount > target_amount) reports progress_percent above 100.

Response item:

{
  "goal_id": "<uuid>",
  "name": "Vacation",
  "target_amount": "2000.00",
  "current_amount": "500.00",
  "remaining_amount": "1500.00",
  "progress_percent": "25.00",
  "status": "active",
  "target_date": "2026-12-31"
}

11. Accounts

Base path:

/api/v1/accounts

Endpoints

Method

Path

Success

POST

/api/v1/accounts

201

GET

/api/v1/accounts

200

PATCH

/api/v1/accounts/{account_id}

200

DELETE

/api/v1/accounts/{account_id}

204

POST

/api/v1/accounts/{account_id}/transactions

201

GET

/api/v1/accounts/{account_id}/transactions

200

An Account represents where real money is held - checking, savings, or
cash. Credit cards, debt/liability accounts, investment accounts, and
Goal <-> Account movement are not implemented. Income and Expense can
optionally be linked to an Account (VF-017D / VF-017E) - see the Income
and Expenses sections. Moving money between two of the user's Accounts
is a separate resource - see 11.1 Account Transfers. There is no
GET /api/v1/accounts/{account_id} endpoint - mobile detail screens
resolve a single account from the list response, matching the
established Goals pattern.

Account != Budget: a Budget is a spending limit/allocation and has no
relationship to Account cash, now or in any future slice. Whether an
Expense is linked to an Account never changes how it feeds Budget
analytics.

Balance model: current_balance is READ-ONLY on every Account endpoint. It
is not accepted by POST /api/v1/accounts or PATCH
/api/v1/accounts/{account_id} - sending it is rejected (extra fields are
forbidden). current_balance is computed at read time from the
account_transactions ledger (SUM of credit amounts minus debit amounts) -
the Account row has no balance column at all, matching the Goal ledger
architecture. Unlike Goal.current_amount, current_balance has NO floor:
an Account is a descriptive financial record, not a payment-authorization
system, so a debit larger than the current balance is always allowed and
the resulting balance may be negative, zero, or positive.

Opening balance: a real pre-existing account is onboarded by sending an
optional signed opening_balance (and optional opening_balance_date) on
POST /api/v1/accounts. A positive value creates one immutable credit
opening_balance transaction; a negative value creates one immutable debit
opening_balance transaction (the stored ledger amount itself is always
positive - direction carries the sign); omitted or exactly 0 creates no
transaction at all. The Account row and its opening_balance transaction
are created atomically in one database transaction. opening_balance is
create-input only - it is never returned as an Account field, and at most
one opening_balance transaction can ever exist per account.

Manual adjustments: POST /api/v1/accounts/{account_id}/transactions
accepts only direction, amount, transaction_date, and an optional
description - there is no kind field on this request at all. The backend
always creates kind="adjustment"; opening_balance is unreachable through
this endpoint (it is created exactly once, atomically, via
POST /api/v1/accounts). There is no PATCH or DELETE endpoint for an
individual account transaction: every direct transaction (opening_balance
and adjustment) is immutable once created. Corrections are made with a
compensating adjustment, never an edit.

Lifecycle rules:

Currency is editable only while an Account has no transaction history.
Once any AccountTransaction exists, an actual currency change is
rejected with 409 ("Account currency cannot be changed after transaction
history exists."). Resending the account's current currency (any casing)
is a no-op and is always allowed, even with history.

An Account with no transaction history deletes normally (204). An
Account with any transaction history cannot be deleted (409, "Account
with transaction history cannot be deleted. Archive it instead.") -
archive it instead via PATCH status="archived".

An Account referenced by any planned Account Transfer (VF-018C) cannot
be deleted and cannot actually change currency - both are rejected with
409 ("Account is referenced by planned transfers. Delete them first.").
A planned transfer has no ledger rows, so the transaction-history rules
above do not see it. Resending the same currency and archiving remain
allowed. An Account referenced by a posted transfer already has ledger
history, so the history rules above apply to it.

Archiving (PATCH status="archived") remains possible regardless of
transaction history or planned transfers, and an archived account's
balance and full history remain fully readable. A new manual adjustment into an archived account
is rejected with 409 ("Archived account cannot receive new
transactions."). Reactivating (PATCH status="active") allows new
adjustments again.

Create Account

POST /api/v1/accounts

Request:

{
  "name": "Main Checking",
  "type": "checking",
  "currency": "EUR",
  "opening_balance": "1000.00",
  "opening_balance_date": "2026-09-23"
}

Fields:

Field

Required

Notes

name

yes

1-120 characters, trimmed

type

yes

checking, savings, or cash

currency

no

default EUR; normalized to uppercase, 3 alphabetic characters

status

no

active or archived; default active

opening_balance

no

signed Decimal; converted into one immutable opening_balance ledger
transaction, never persisted as a field

opening_balance_date

no

defaults to today when opening_balance is non-zero and this is omitted

Account Response

Returns the account fields plus:

id
user_id
current_balance
created_at
updated_at

current_balance is always ledger-derived, never read from a stored
column, and may be negative.

Goal reservation read model (VF-020C2), read-only, on every Account
response (list, create, PATCH). D is the server date, resolved once per
request; all values are signed Decimal strings with two places and are
derived from SQL aggregates (no floats, no currency conversion):

balance_as_of_today - signed ledger sum of rows with transaction_date <= D.

scheduled_outflows - positive sum of debit rows with transaction_date > D.
Future credits are ignored (money that has not arrived is not reservable).

planned_transfer_outflows - sum of the amounts of planned AccountTransfers
whose source is this Account, whatever their planned_date. Posted transfers
are already in the ledger; planned incoming transfers add nothing.

reserved_amount - linked Goal contributions minus linked withdrawals over
all of the user's Goals (archived included).

unallocated_amount - balance_as_of_today - reserved_amount.

reservable_amount - unallocated_amount - scheduled_outflows -
planned_transfer_outflows (may be negative). A new reservation requires it
to be positive and at least the requested amount.

allocation_status - "overcommitted" when reserved_amount > 0 and
unallocated_amount < 0 (money was spent after it was reserved; existing
reservations are never rewritten), otherwise "normal".

negative_balance - true when balance_as_of_today < 0.

current_balance keeps its meaning (the whole ledger, future rows included).

Account delete and currency change (VF-020C2): an Account that any Goal
transaction was ever linked to cannot be deleted and its currency cannot be
actually changed - 409 "Account is referenced by Goal reservations and
cannot be deleted or have its currency changed." - even when the net
reservation is zero and whether or not the Goal is archived. Existing
errors keep precedence: ledger history first, then linked Goal history,
then planned transfers. A same-currency resend is a no-op. The database
foreign key (RESTRICT) is the backstop and surfaces as the same 409.

Account Transaction Response

{
  "id": "<uuid>",
  "account_id": "<uuid>",
  "user_id": "<uuid>",
  "kind": "adjustment",
  "direction": "credit",
  "amount": "50.00",
  "transaction_date": "2026-09-23",
  "description": null,
  "income_id": null,
  "expense_id": null,
  "transfer_id": null,
  "counterparty_account_id": null,
  "created_at": "2026-09-23T10:00:00Z"
}

`kind` is one of `opening_balance`, `adjustment`, `income`, `expense`,
or `transfer` (VF-017D added `income`, VF-017E `expense`, VF-018B/C
`transfer` - each an additive change to this Literal; clients that
switch exhaustively on `kind` must be updated to tolerate each new
value, it is not claimed to be transparent for every possible client).
`transfer_id` is non-null only on a `kind="transfer"` row - one of the
two projections of a posted Account Transfer (see 11.1) - and
`counterparty_account_id` is non-null only on such a row: the transfer's
destination Account on the source Account's debit row, and its source
Account on the destination Account's credit row. It is derived from the
transfer at read time, never stored. Planned transfers never appear in
Account history. `income_id` is non-null only on
a `kind="income"` row, and identifies the source Income this row is a
synchronized projection of. `expense_id` is non-null only on a
`kind="expense"` row, and identifies the source Expense this row is a
synchronized projection of. Both are null on every direct
`opening_balance`/`adjustment` row, and a row can never have both set at
once. There is still no PATCH/DELETE endpoint for an individual
transaction, for direct, Income-backed, or Expense-backed rows: an
`income`-kind row can be created/updated/deleted ONLY as a side effect
of the corresponding Income create/PATCH/DELETE (see the Income section
below), and an `expense`-kind row ONLY as a side effect of the
corresponding Expense create/PATCH/DELETE (see the Expenses section
above) - direct rows remain immutable exactly as before. A
`transfer`-kind row is created only by posting an Account Transfer and
removed only by deleting that transfer (see 11.1).

Transaction history is returned newest first, ordered by
transaction_date DESC, then created_at DESC, then id DESC for
deterministic output.

11.1 Account Transfers

Base path:

/api/v1/account-transfers

Endpoints

Method

Path

Success

POST

/api/v1/account-transfers

201 (created) or 200 (idempotent replay)

GET

/api/v1/account-transfers

200

DELETE

/api/v1/account-transfers/{transfer_id}

204

POST

/api/v1/account-transfers/{transfer_id}/post

200

An Account Transfer moves the user's own money from one of their
Accounts to another, in the same currency. It is not Income or Expense:
transfers never create Income/Expense rows and never affect expense-based
analytics or budgets. The approved domain contract is
docs/modules/account-transfers.md.

There is no GET /api/v1/account-transfers/{transfer_id} (clients resolve
a transfer from the list) and no PATCH (a correction is delete + create).
There is no automatic scheduler: a planned transfer stays planned until
it is posted manually (see Post Transfer below).

Lifecycle:

planned - an expected future transfer. It has no ledger rows, never
affects current Account balances, and does not appear in Account
history.

posted - a transfer that happened. It has exactly two ledger rows: a
debit on the source Account and a credit on the destination Account,
both dated effective_date (see Account Transaction Response above).

Create Transfer

POST /api/v1/account-transfers

Request:

{
  "client_request_id": "0f8c5f5e-6a38-4a8e-9b0e-2f7d0a6f1c11",
  "source_account_id": "<uuid>",
  "destination_account_id": "<uuid>",
  "amount": "300.00",
  "transfer_date": "2026-10-15",
  "description": "Move to savings"
}

Fields:

Field

Required

Notes

client_request_id

yes

UUID generated by the client; the create idempotency key (see below)

source_account_id

yes

Account the money leaves

destination_account_id

yes

Account the money enters; must differ from source_account_id (422)

amount

yes

Decimal > 0, max 12 digits, 2 decimal places (max 9999999999.99)

transfer_date

yes

date; classified by the server as described below

description

no

max 500 characters; stored as sent (no normalization)

user_id, currency, status, planned_date, effective_date, posted_at, and
kind are server-owned: sending any of them is rejected with 422 (extra
fields are forbidden). currency is derived from the Accounts.

Date classification (server date; not yet user-timezone aware):

transfer_date <= today - created as posted: planned_date = null,
effective_date = transfer_date, posted_at = now, and both ledger rows
are created in the same database transaction.

transfer_date > today - created as planned: planned_date =
transfer_date, effective_date = null, posted_at = null, no ledger rows.

Validation for a new transfer (both Accounts are locked first):

404 "Account not found." - either Account is missing or belongs to
another user (no existence is leaked).

409 "Archived account cannot receive new transactions." - either Account
is archived.

422 "Transfer source and destination accounts must use the same
currency." - the Accounts' currencies differ (no FX transfers).

There is no insufficient-funds check: a posted transfer may make the
source balance negative.

Idempotency:

201 - this request created a new transfer.

200 - client_request_id already identifies a transfer created from the
same payload (source, destination, amount compared as a decimal value so
"300" equals "300.00", original transfer_date, description compared
exactly). The transfer's CURRENT state is returned and nothing new is
created. Current Account state is not re-validated on a replay: if an
Account was archived after the original create, the replay still
returns 200.

409 "client_request_id has already been used for a different
transfer." - the same key with any different payload. The existing
transfer is not revealed.

Concurrent duplicate requests with the same key never create two
transfers: the database enforces UNIQUE(user_id, client_request_id) and
the losing request is resolved as 200 or 409 as above. After a transfer
is hard-deleted its client_request_id is free again, so reusing it
creates a new transfer (accepted MVP behavior).

Response (201 or 200):

{
  "id": "<uuid>",
  "user_id": "<uuid>",
  "client_request_id": "<uuid>",
  "source_account_id": "<uuid>",
  "destination_account_id": "<uuid>",
  "amount": "300.00",
  "currency": "EUR",
  "status": "planned",
  "planned_date": "2026-10-15",
  "effective_date": null,
  "description": "Move to savings",
  "posted_at": null,
  "created_at": "2026-09-29T10:00:00Z",
  "updated_at": "2026-09-29T10:00:00Z"
}

There is no transfer_date response field.

List Transfers

GET /api/v1/account-transfers

Returns the user's planned and posted transfers, ordered by the
transfer's own date - effective_date once posted, otherwise
planned_date - descending, then created_at DESC, then id DESC. No
filters or pagination. A planned transfer whose planned_date has passed
is returned as stored (still planned).

Post Transfer

POST /api/v1/account-transfers/{transfer_id}/post

Manually moves a planned transfer to posted (VF-018D). Success is 200
with the transfer's posted state.

Request body (optional):

{
  "effective_date": "2026-10-18"
}

The body may be omitted entirely, sent as {}, or carry effective_date
(null is treated as omitted). Any other field is rejected with 422.

effective_date is the accounting date on which the money actually moved;
it becomes the transaction_date of both ledger rows. When omitted it is
the server date. It may be before, on, or after the transfer's
planned_date - there is no "not yet due" rule - but never in the future.

Rules, in this order:

422 "Transfer effective date cannot be in the future." - effective_date
is after the server date. This is checked BEFORE the transfer is looked
up, so it takes precedence over 404/409 (even for a missing transfer).

404 "Account transfer not found." - missing or another user's transfer.

409 "Account transfer has already been posted." - the transfer is not
planned. Posting happens at most once and is not idempotent: a retried
post (e.g. after a lost response) gets 409, and the client refetches the
list to see the posted state. There is no client_request_id for posting.

409 "Archived account cannot receive new transactions." - the source or
destination Account is archived. The transfer stays planned with no
ledger rows; it can still be deleted, or posted after the Account is
reactivated.

On success, in one database transaction: status becomes posted,
effective_date and posted_at are set, planned_date keeps its original
value, and exactly two ledger rows are created (debit on the source
Account, credit on the destination Account). There is no insufficient-
funds check. Replaying the original create request of a transfer that was
posted this way returns 200 with its current posted state.

Delete Transfer

DELETE /api/v1/account-transfers/{transfer_id}

Hard delete, 204. A planned transfer is removed with no ledger effect. A
posted transfer is removed together with both of its ledger rows, so its
effect on both Account balances disappears. Archived Accounts never block
deletion. A missing or another user's transfer is 404 ("Account transfer
not found."). There is no reversal entry and no audit record of a
deleted transfer.

12. Income

Base path:

/api/v1/income

Endpoints

Method

Path

Success

POST

/api/v1/income

201

GET

/api/v1/income

200

GET

/api/v1/income/{income_id}

200

PATCH

/api/v1/income/{income_id}

200

DELETE

/api/v1/income/{income_id}

204

Income represents money the user received - salary, freelance payment,
refund, gift, or other. GET /api/v1/income/{income_id} reads one record
(VF-MVP-BETA-001, below). Income does not have its
own category - the `source` field (see below) is the only classification
this domain provides.

List pagination (VF-MVP-BETA-001, BE-3 / M16)

GET /api/v1/income is paginated on request and unchanged otherwise.

Query parameters (both optional):

limit - page size, an integer from 1 to 100. Default 50 when only offset is sent.
offset - number of records to skip, an integer of 0 or more. Default 0 when only limit is sent.

Without limit and offset the response is the complete bare JSON array
exactly as before (backward compatible with every shipped client). With
either of them the response is a page envelope:

{
  "items": [<IncomeResponse>, ...],
  "total": <integer: all income records of the authenticated user, not only this page>,
  "limit": <integer applied>,
  "offset": <integer applied>
}

Ordering (both modes, so consecutive pages concatenate to the unpaginated
list): received_at DESC, created_at DESC, id DESC. The last two keys are tie-breakers
that make the order total: records with the same date never swap places
between requests, and a page neither repeats nor skips a record of an
unchanged data set.

Rules: records are always scoped to the authenticated user, in the page and
in total; the page is cut by the database (LIMIT/OFFSET) and the Account
links are read only for the records of the page; an offset at or beyond the
end returns items [] with the real total (200); limit below 1 or above 100,
a negative offset or a non-integer value is 422 (validation_error), never
silently clamped. Pagination is read-only: it changes no amount, FX
snapshot, ledger row, balance or event. total is a record COUNT; clients
must not derive a money total from the loaded records. Offset paging is not
a snapshot: a record created or deleted between two page requests can move
later records, so a client de-duplicates by id and re-reads from the first
page to refresh.

Read one income

GET /api/v1/income/{income_id}

Returns the IncomeResponse of one record of the authenticated user, with
account_id derived from the ledger projection like in the list. A record
that does not exist and a record of another user are both 404, so nothing
about another user's data can be learned; a malformed id is 422. This is
how a client opens a record that is not on any loaded page.

Account linkage (VF-017D): Income may optionally be linked to an
Account via `account_id` on POST/PATCH. Income remains the canonical
record - linking it creates a synchronized AccountTransaction ledger
projection (kind="income", direction="credit") in the linked Account,
which is how that Account's balance comes to reflect it (Account
balance is always SUM(credits) - SUM(debits) over its
account_transactions rows - see the Accounts section above). `account_id`
has NO database column on income at all: the value returned on
IncomeResponse is derived from that projection at read time, never
persisted on the Income row itself. Linking is allowed only when
Income.currency exactly matches Account.currency (after normalization) -
there is no FX conversion between Income and Account; Income's own
base-currency FX snapshot (below) is a completely separate, unrelated
concern untouched by linking.

Source values (closed set, DB-enforced via CHECK):

salary
freelance
refund
gift
other

FX snapshot model: base_amount, base_currency, fx_rate, fx_rate_date, and
fx_source are READ-ONLY on every Income endpoint - sending any of them on
POST /api/v1/income or PATCH /api/v1/income/{income_id} is rejected
(extra fields are forbidden). They reuse the exact same FX architecture
Expense already established (VF-014B5C): at create/update time, the
service resolves `currency` + `amount` + `received_at` into a historical
FX snapshot via the shared fx_service/financial_settings infrastructure
and persists it - analytics/read paths never recompute FX. When
`currency` equals the user's base currency, this resolves instantly and
deterministically to base_amount = amount, fx_rate = 1, fx_source =
"identity" (no network call). A foreign currency resolves the historical
official rate in effect on received_at, using the same bounded-lookback
provider logic Expense already uses. There is no legacy-unresolved case
for Income (unlike Expense, which has pre-FX rows): every Income row
always has a complete snapshot.

Future-dated foreign income: a foreign-currency Income dated after today
is rejected with 422 and the message "A foreign-currency income cannot be
dated in the future." - a distinct message from Expense's own
"A foreign-currency expense cannot be dated in the future.", both mapped
from their own domain-specific error class even though the underlying FX
resolution logic that detects this condition is fully shared,
unduplicated code. A future-dated identity (base-currency) income is
accepted - the future-date restriction only protects historical rate
lookups, which an identity conversion never needs.

PATCH FX re-resolution rules: when amount, currency, or received_at is
present in the request, the FX snapshot is recomputed - amount alone
reuses the existing resolved rate (only base_amount is recomputed);
currency and/or received_at changing triggers a full fresh resolution.
When only source and/or description change, the existing snapshot is
copied unchanged and the FX provider is never called.

Create Income

POST /api/v1/income

Request:

{
  "amount": "2500.00",
  "currency": "EUR",
  "received_at": "2026-09-23",
  "source": "salary",
  "description": "September salary",
  "account_id": null
}

Fields:

Field

Required

Notes

amount

yes

greater than 0

currency

no

default EUR; normalized to uppercase, 3 alphabetic characters

received_at

yes

date the money was actually received

source

yes

salary, freelance, refund, gift, or other

description

no

optional free-text note, up to 500 characters

account_id

no

optional Account to link this Income to; the Account must belong to the
authenticated user, must not be archived, and its currency must exactly
match this Income's currency

client_request_id

no

optional UUID create idempotency key (VF-MVP-CORE-002), see "Create
idempotency (Income and Expense)" below. Omitted or null keeps the legacy,
non-idempotent behavior

Update Income

PATCH /api/v1/income/{income_id}

`account_id` has three-state PATCH semantics, matching the existing
Expense.category_id convention exactly: absent from the request leaves
the current linkage untouched; a UUID attaches (if currently unlinked)
or moves (if already linked elsewhere); explicit `null` detaches. The
PATCH is evaluated against its FINAL resulting state, not field-by-field
in isolation - e.g. changing `currency` and `account_id` together in one
request is validated against the combination that results, so an
EUR Income on an EUR Account can move to a USD Account while also
changing to USD in the same request, as long as the final currency
matches the final Account. There is no silent auto-detach: a currency
change that would leave the Income linked to a now-mismatched Account is
rejected outright (422), never resolved by detaching on the client's
behalf.

Archived-Account rule: rejected only when the PATCH would add NEW
activity to an Account - attaching, or moving INTO an archived Account
(409, the existing "Archived account cannot receive new transactions."
message). Amount/received_at corrections to an Income already linked to
an Account that was archived afterward are allowed (this is maintaining
existing history, not new activity), as is detaching from, deleting from,
or moving OUT of an archived Account.

Income Response

Returns the income fields plus:

id
user_id
account_id
base_amount
base_currency
fx_rate
fx_rate_date
fx_source
created_at
updated_at

account_id is read-only and fully derived (VF-017D): Income has no
account_id database column at all, so this value is resolved from the
AccountTransaction projection at read time - null means unlinked.

base_amount/base_currency/fx_rate/fx_rate_date/fx_source are backend-
derived from the persisted historical FX snapshot at write time,
read-only, and never accepted as input. They are resolved and persisted
once at create/update time; read paths (GET /income, GET /income/{id}
equivalents) never recompute FX. This snapshot is unrelated to Account
linkage - "ledger-derived" describes Goal/Account balances (computed by
summing many rows); Income's own amount/currency are never revalued
through the Account link, only through this independent FX mechanism.

Income feeds analytics only through the dedicated VF-019B endpoints
GET /api/v1/analytics/financial-overview and
GET /api/v1/analytics/income-expense-trend (see Analytics), which sum the
persisted base_amount snapshots described above. Every pre-existing
analytics endpoint - including the Spending Forecast, which remains
expense-only and "never a cash-flow/income/savings/net-worth forecast" -
is unchanged: income-aware analytics were added as new endpoints, not as
a silent change to what any existing endpoint's numbers mean. There is
still no cash-flow reconciliation or net-worth surface.

Create idempotency (Income and Expense)

VF-MVP-CORE-002. POST /api/v1/income and POST /api/v1/expenses accept the
optional client_request_id (UUID), following the AccountTransfer and Goal
transaction pattern. The client generates one UUID per logical create and
reuses it when that same create is retried (for example after a lost
response); a new, intentionally separate create gets a new UUID.

With a client_request_id, the key is unique PER USER and per resource (the
same UUID may be used by different users, and for an Income and an Expense):

- First request: 201 Created. The record, its FX snapshot, its Account ledger
  projection and (Income) its income.created event are written atomically,
  together with the key.
- Same key, same request: 200 OK with the existing record's CURRENT state
  (including an edit made since). Nothing is created: no record, no FX
  resolution, no ledger entry, no event and no event dispatch. A replay is not
  new Account activity, so it still succeeds when the Account was archived
  since, and an Expense replay does not validate the category again.
- Same key, materially different request: 409 with code
  income_idempotency_conflict / expense_idempotency_conflict. Nothing is
  created; the message never echoes either request.
- Concurrent requests with the same key create exactly one record: they are
  serialized by a per-key advisory lock, with the unique constraint as the
  backstop (a loser is answered like a replay, never with a 500).
- A request refused by validation or by an Account rule (422/404/409) does not
  consume the key.

"Same request" means the same amount, currency, date, source, description and
account_id (Income) or category_id, title, amount, currency, date,
description, source and account_id (Expense), after schema normalization
("100" equals "100.00", "eur" equals "EUR"). description is compared as sent:
null and "" are different requests. The request is remembered as a SHA-256
fingerprint at create time, so a later edit of the record never turns a
retry into a false conflict. The key and fingerprint are never exposed except
that the response carries client_request_id.

Deleting a record releases its key (there is no tombstone): the same key sent
afterwards creates a new record. Clients clear their key after a success, so
this only matters for a retry that arrives after the record was deleted.

Legacy behavior (no client_request_id, or null): unchanged and NOT
idempotent. Every request creates a new record, even an identical one sent
twice. Existing clients keep working; a client that wants duplicate
protection must send a key. Receipt confirmation creates its Expense without
a key.

The response (Income and Expense) gains client_request_id: the key the record
was created with, or null.

Account create is not idempotent in this stage.

12A. Future Obligations (VF-GOALS-PLANNING-002C1)

Base path:

/api/v1/future-obligations

Endpoints

Method

Path

Success

POST

/api/v1/future-obligations

201 (200 on an idempotent replay)

GET

/api/v1/future-obligations

200

GET

/api/v1/future-obligations/upcoming

200

GET

/api/v1/future-obligations/{obligation_id}

200

PATCH

/api/v1/future-obligations/{obligation_id}

200

A future obligation is a bill the user EXPECTS to owe and has entered by hand:
a one-time one (an insurance renewal, a planned tax payment) or a monthly one
(rent, a subscription, a loan installment). It is a forecast input, NOT a
transaction. Recording, editing or archiving one never pays it, reserves money,
or creates an Expense, an Account transaction, a Goal transaction or a financial
event, and it never changes an Account balance or a Goal reservation. It is
never inferred from past Expenses or Budget limits, and no Expense is ever
marked as paying it. It is a separate domain with no foreign key to Expenses,
Accounts, Goals or Budgets. All routes are authenticated and scoped to the
caller: another user's obligation is 404 "Future obligation not found." exactly
like a missing one. There is no DELETE: archive instead (an archived obligation
stays stored but contributes no occurrences).

Create (POST) body (unknown fields, including status, user_id and ids, are 422):

- name: 1-100 characters after trimming.
- schedule: "one_time" or "monthly". Fixed for the life of the obligation.
- amount: positive, at most 12 digits with 2 decimal places (sent and returned as
  a string).
- currency: optional 3-letter code. When omitted it is the user's BASE currency,
  read without creating a settings row. It is stored explicitly and never
  converted.
- first_due_date: the due date (one-time) or the first due date (monthly), between
  2000-01-01 and 2100-12-31. A past date is accepted.
- final_due_date: optional last due date of a MONTHLY obligation (inclusive); a
  one-time obligation must not have one, and it cannot be before first_due_date.
- description: optional, up to 500 characters (blank is stored as none).
- client_request_id: optional UUID. Same key and same request: 200 with the
  existing record, nothing created. Same key, different request: 409
  future_obligation_idempotency_conflict. No key: every request creates a record.
  "Same request" compares name, description, schedule, amount (to the cent), the
  resolved currency and the dates.

Limits: a user may have at most 200 ACTIVE obligations (archived ones do not
count); beyond that a create, or restoring an archived one, is 409
future_obligation_limit_reached. The limit is applied under a per-user advisory
lock, so concurrent requests cannot exceed it.

Update (PATCH) takes any of name, description (null clears), amount, currency,
first_due_date, final_due_date (null clears) and status ("archived" archives,
"active" restores). The schedule kind is not editable. The schedule fields are
validated as the RESULTING state: a one-time obligation with a final due date, or
a final date before the first, is 422 future_obligation_schedule_invalid. An
archived obligation may still be edited. The change affects the very next
projection.

Response (create, detail, list, update): id, user_id, name, description,
schedule, amount, currency, first_due_date, final_due_date, status,
next_due_date, client_request_id, created_at, updated_at. next_due_date is derived
at read time from the server date: the first due date on or after today, or null
when the obligation is archived or has none left. The list orders active
obligations by next_due_date (those with none left after), then archived ones.

Recurrence (deterministic, calendar based):

- A monthly obligation is due once in every calendar month from the month of
  first_due_date, on the ANCHOR DAY: the day of the month of first_due_date.
- In a month shorter than the anchor day the due date is clamped to that month's
  last day (the 31st becomes the 30th, the 28th, or the 29th in a leap year). The
  anchor is never changed, so the next long month is due on the anchor day again:
  there is no accumulated drift. A due date is always computed directly from the
  anchor, never stepped from the previous one.
- A monthly obligation stops after final_due_date (inclusive).
- A monthly obligation that began earlier produces only the due dates that are
  still upcoming as of the server date.

Upcoming projection (GET /future-obligations/upcoming) is read-only (SELECT only,
the base currency read without the first-use settings write) and bounded: 12
calendar months starting with the current one, from one query over the user's
ACTIVE obligations that can still fall due in the window. In the current month
only due dates on or after today count; later months include every due date in
the month. Archived obligations contribute nothing.

Response: as_of, base_currency, horizon_months (12), window_start, window_end,
is_base_total_complete, excluded_currencies, base_currency_window_total,
totals_by_currency, and months (exactly 12, current month first): period_start,
period_end, occurrence_count, base_currency_total, totals_by_currency, and
occurrences (obligation_id, name, schedule, due_date, amount, currency), ordered by
due_date, then name, then id. Money is exact Decimal with 2 places.

Currencies are NEVER added together or converted. Each month and the whole
window carry a per-currency breakdown; base_currency_total adds the
base-currency occurrences only. When another currency has an occurrence in the
window, excluded_currencies lists it and is_base_total_complete is false, so a
base total is never mistaken for the whole.

Double counting (important): recorded Expenses may already contain earlier
payments of the same bills, so the obligation schedule is an INDEPENDENT forecast
input. It is not subtracted from historical net cash flow, no "free cash" or
affordability figure is derived from it, no historical Expense is matched to an
obligation, Budget limits are not treated as payments, Goal reservations and
Smart Rule allocations are not Expenses, and recording an Expense never marks an
obligation as paid. An Expense can be linked to one occurrence BY HAND (section
12B); a link is metadata and changes none of these figures. The Goal plan, the Goal history comparison
and the Goal savings overview are unchanged by this domain.

12B. Future Obligation Reconciliation (VF-GOALS-PLANNING-002C2)

A link says: "this recorded Expense corresponds to this scheduled bill
occurrence." It is relationship metadata the user chooses. It does NOT mean the
bank payment was verified, that money was transferred, that an Account balance
changed, that the bill was paid by this feature, or that the Expense should be
counted again. Linking creates no Expense and no Account transaction, changes no
balance, Goal progress, reservation, Smart Rule, income/expense analytics or
historical net flow, and never changes the Upcoming Bills schedule or totals
(a linked occurrence still counts in them: nothing is subtracted). Nothing is
matched automatically: no names, amounts, dates or AI suggestions are used to
link records.

Occurrence identity. An occurrence is (obligation_id, due_date). Different months
of a monthly bill are different occurrences, and the dates come from the same
anchored recurrence as the projection (section 12A), so a month-end bill's due
date is its clamped one (anchor 31: 2027-02-28, and 2028-02-29 in a leap year; the
27th is not an occurrence). Occurrences are not stored: only a link is.

All routes are authenticated and scoped to the caller; another user's obligation,
Expense or link is reported exactly like a missing one.

POST /future-obligations/{obligation_id}/occurrence-links
  Body (unknown fields are 422): due_date (an occurrence of the obligation),
  expense_id (the caller's own Expense).
  201 with the new link, or 200 with the existing identical link (idempotent: the
  same occurrence and the same Expense again creates nothing).
  Response: id, obligation_id, due_date, expense_id, created_at.

DELETE /future-obligations/{obligation_id}/occurrence-links/{link_id}
  204. The Expense and the obligation are not changed. A missing or already
  removed link, or a link of another obligation, is 404 future_obligation_link_not_found.

GET /future-obligations/reconciliation
  Read-only, bounded overview of the three completed months before the current
  month, the current month, and the 12-month planning horizon (so window_start is
  the first day of the month three months back and window_end the last day of the
  12th month of the projection window). Response: as_of, window_start, window_end,
  occurrences (ordered by due_date, then name, then obligation id): obligation_id,
  name, schedule, obligation_status ("active" or "archived"), due_date, amount,
  currency, is_past (due_date before as_of) and linked_expense (null, or link_id,
  expense_id, title, expense_date, amount, currency, linked_at). Active
  obligations contribute their scheduled occurrences; an archived obligation
  contributes only occurrences that already have a link. A null linked_expense only
  means no Expense is linked: it is not a statement that the bill is unpaid, due
  or overdue.

GET /future-obligations/{obligation_id}/occurrence-candidates?due_date=YYYY-MM-DD
  Read-only list for the picker. candidates: the caller's Expenses with the same
  currency and exactly the same amount that are not linked and are dated on or
  before today, newest first, at most candidate_limit (50). excluded: counts of
  the caller's other Expenses by the FIRST reason that applies (different_currency,
  different_amount, already_linked, dated_in_future). The list is ordered by date
  only: nothing is ranked, scored or matched by name. An amount match is a
  precondition, never proof that the records correspond.

Link rules (checked under row locks; the first failing rule answers):

- The Expense and the obligation belong to the caller: 404 expense_not_found /
  future_obligation_not_found.
- The occurrence already has a link: the same Expense is the idempotent 200; another
  Expense is 409 future_obligation_link_occurrence_already_linked.
- The Expense is already linked to another occurrence: 409
  future_obligation_link_expense_already_linked. A link is never replaced or
  reassigned: remove it first.
- The obligation is active and due_date is an occurrence of its schedule: else 422
  future_obligation_occurrence_invalid (an archived obligation contributes no
  occurrences, so nothing new is linked to it).
- Identical currency (nothing is converted): else 422
  future_obligation_link_currency_mismatch.
- The Expense amount equals the occurrence amount as an exact Decimal: else 422
  future_obligation_link_amount_mismatch.
- The Expense date is not after the server date: else 422
  future_obligation_link_expense_date_invalid. The Expense date need not equal the
  due date: a bill may be recorded early or late.

Keeping links true (a controlled conflict, never a silent change or deletion):

- A linked Expense: DELETE /expenses/{id}, or a PATCH that changes its amount or
  currency, or sets expense_date after the server date, is 409
  expense_linked_to_future_obligation. Title, description, category, source, an
  earlier or later (not future) date, Account linkage, and a PATCH that repeats the
  current values stay possible. Remove the link first to change the rest.
- A linked obligation: a PATCH that changes its amount or currency, or whose
  resulting dates no longer put every linked due date on the schedule (a different
  anchor day, a final_due_date before a linked date), is 409
  future_obligation_has_linked_occurrences. Name, description, archiving, restoring,
  and dates that keep every linked occurrence valid stay possible. Archiving never
  removes a link.

Concurrency. Every write locks the Expense row FIRST and the obligation row SECOND
(the Expense-before-related-rows order the Expense update and delete already use),
so reconciliation cannot deadlock with them, and the guards above run under those
same locks: a link and a conflicting edit are serialized, and the loser gets 409 or
a 422 mismatch. The unique keys are the final backstop and are answered with the
same 409 codes, never a 500.

13. Error Contract

Every JSON error response has the same shape:

{
  "detail": "Human-readable error message.",
  "code": "stable_snake_case_code"
}

detail is the human-readable message and is unchanged from before codes were
introduced (for request validation it is FastAPI's structured list, see below).
code is a stable, machine-readable identifier. Clients must branch on code (and
status), never on the text of detail.

Where code comes from

- Domain error: a business rule refused the request (a mapped domain exception).
  code is the explicit domain code listed in the registry below.
- Authentication or configuration error: an HTTP 401, 500 or 503 raised while
  resolving the current user. code starts with auth_.
- Router-level error: a request-specific check in a router (analytics). Explicit code.
- Request validation: HTTP 422 from FastAPI/Pydantic. code is validation_error and
  detail is the unchanged list of {type, loc, msg, input, ...} objects. A financial
  rule request with fields that are invalid for its type is a domain 422 with
  code financial_rule_invalid_fields and a plain-text detail.
- Generic HTTP error: raised by the framework (unknown route, unsupported method,
  any HTTPException without an explicit code). code is fixed per status:
  400 bad_request, 401 unauthorized, 403 forbidden, 404 not_found,
  405 method_not_allowed, 409 conflict, 413 payload_too_large,
  415 unsupported_media_type, 422 unprocessable_content, 429 too_many_requests,
  500 internal_server_error, 503 service_unavailable; any other status http_error.
  not_found (no such route) is distinct from the resource codes such as goal_not_found.
- Unexpected server error: HTTP 500, detail "Internal server error.", code
  internal_server_error. The body never contains exception text, SQL, a
  traceback or configuration.

HTTP headers set on an error (for example WWW-Authenticate, Allow) are preserved.

Stability guarantees and compatibility policy

- Adding code is additive: status, detail and the success responses are unchanged,
  so existing clients keep working.
- A published code is never renamed, reused for a different meaning, or removed.
  A changed meaning gets a new code; the old one stays documented.
- New codes may appear at any time; clients must treat an unknown code as the
  generic error for its status.
- Codes are lowercase ASCII snake_case, written out explicitly in
  services/api/app/core/exception_handlers.py (domain errors) and
  services/api/app/core/api_errors.py (generic and HTTP errors); they are never
  generated from class names or messages. A committed snapshot
  (tests/unit/core/error_code_registry_snapshot.json) and a registry test fail the
  build on any removal, rename or undocumented addition.
- detail text may be reworded; it is not part of the machine contract.

Authentication

Typical authentication responses:

Status

Meaning

401

missing, invalid, or expired authentication

500

Supabase authentication configuration is missing

503

Supabase Auth is unavailable or returned an invalid response

Resource and Business Errors

Status

Typical Meaning

400

invalid business state/value

404

requested user-owned resource not found

409

duplicate resource or forbidden state transition

413

receipt file too large

415

unsupported receipt file type

422

request validation or receipt processing/confirmation data error

500

receipt file storage failure

Important current domain mappings include:

404  Category not found.
404  Expense not found.
404  Budget not found.
404  Goal not found.
404  Account not found.
404  Account transfer not found.
404  Income not found.
404  Receipt not found.
404  Linked expense not found.
404  Receipt file not found.

409  Category with this name already exists for this user.
409  Default category cannot be modified.
409  Default category cannot be deleted.
409  Budget with this name, period, and start date already exists for this user.
409  Account currency cannot be changed after transaction history exists.
409  Account with transaction history cannot be deleted. Archive it instead.
409  Archived account cannot receive new transactions.
409  Account is referenced by planned transfers. Delete them first.
409  client_request_id has already been used for a different transfer.
409  Account transfer has already been posted.
409  Receipt cannot be processed in its current status.
409  Receipt cannot be confirmed in its current status.
409  Receipt has already been confirmed.

413  Receipt file is too large.
415  Receipt file type is not supported.

422  A foreign-currency income cannot be dated in the future.
422  Income currency must match the account's currency to link them.
422  Expense currency must match the account's currency to link them.
422  Transfer source and destination accounts must use the same currency.
422  Transfer effective date cannot be in the future.
422  Receipt file is empty.
422  Receipt OCR processing failed.
422  Required receipt confirmation data is missing.

500  Receipt file could not be stored.

Pydantic/FastAPI request validation errors also return HTTP 422 with code validation_error.

Authentication and router error codes

401  auth_invalid_authorization_header  -  Invalid Authorization header.
401  auth_missing_bearer_token  -  Missing bearer token.
401  auth_invalid_token  -  Invalid or expired authentication token.
401  auth_invalid_user_payload  -  Invalid authentication user payload.
401  auth_invalid_user_identifier  -  Invalid authentication user identifier.
401  auth_missing_credentials  -  Missing authentication credentials.
401  auth_bearer_token_required  -  Authorization bearer token is required.
500  auth_not_configured  -  Supabase authentication is not configured.
503  auth_service_unavailable  -  Supabase authentication service is unavailable.
503  auth_invalid_service_response  -  Invalid Supabase authentication response.
422  analytics_trend_count_exceeded  -  count must not exceed <maximum> for period '<period>'.
422  analytics_year_month_required_together  -  Year and month must be provided together.

Domain error codes (status, code, current detail)

409  account_archived  -  Archived account cannot receive new transactions.
409  account_currency_immutable  -  Account currency cannot be changed after transaction history exists.
409  account_deletion_not_allowed  -  Account with transaction history cannot be deleted. Archive it instead.
404  account_not_found  -  Account not found.
409  account_referenced_by_goal_allocation  -  Account is referenced by Goal reservations and cannot be deleted or have its currency changed.
409  account_referenced_by_planned_transfer  -  Account is referenced by planned transfers. Delete them first.
409  account_referenced_by_rule  -  Account is referenced by a financial rule and cannot be deleted or have its currency changed.
409  account_transfer_already_posted  -  Account transfer has already been posted.
422  account_transfer_currency_mismatch  -  Transfer source and destination accounts must use the same currency.
422  account_transfer_effective_date_in_future  -  Transfer effective date cannot be in the future.
409  account_transfer_idempotency_conflict  -  client_request_id has already been used for a different transfer.
404  account_transfer_not_found  -  Account transfer not found.
409  budget_already_exists  -  Budget with this name, period, and start date already exists for this user.
409  budget_immutable_field  -  Budget currency cannot be changed. Period and start date cannot be changed after the first period completes.
404  budget_not_found  -  Budget not found.
409  budget_referenced_by_rule  -  Budget is referenced by a financial rule and cannot be deleted.
409  budget_retroactive_deactivation  -  Budget end date cannot be set to a date before today.
409  category_already_exists  -  Category with this name already exists for this user.
409  category_default_deletion_not_allowed  -  Default category cannot be deleted.
409  category_default_modification_not_allowed  -  Default category cannot be modified.
409  category_in_use_by_budget  -  Category is referenced by a budget and cannot be deleted. Hide it instead.
404  category_not_found  -  Category not found.
422  expense_account_currency_mismatch  -  Expense currency must match the account's currency to link them.
409  expense_idempotency_conflict  -  client_request_id has already been used for a different expense.
404  expense_not_found  -  Expense not found.
409  financial_rule_activation_not_available  -  This rule type cannot be enabled yet.
409  financial_rule_already_exists  -  A rule of this type already exists for this subject.
422  financial_rule_currency_mismatch  -  The source Account and every target Goal must use the same currency.
409  financial_rule_deletion_not_allowed  -  Only draft or disabled rules can be deleted.
409  financial_rule_invalid_transition  -  This status change is not allowed from the rule's current status.
404  financial_rule_not_found  -  Financial rule not found.
409  financial_rule_preview_not_available  -  Only income allocation rules can be previewed.
409  financial_rule_subject_archived  -  The rule's Account or Goal is archived.
422  fx_future_dated_not_supported  -  A foreign-currency expense cannot be dated in the future.
503  fx_provider_unavailable  -  Currency conversion is temporarily unavailable. Please try again shortly.
422  fx_rate_unavailable  -  This currency cannot be converted for the given date.
422  goal_account_currency_mismatch  -  Goal and Account currencies must match.
409  goal_archived  -  Archived goal cannot receive contributions.
409  goal_currency_immutable  -  Goal currency cannot be changed after transaction history exists.
409  goal_deletion_not_allowed  -  Goal with transaction history cannot be deleted. Archive it instead.
409  goal_insufficient_funds  -  Withdrawal exceeds the current goal balance.
422  goal_linked_transaction_date_invalid  -  Linked goal transactions are dated today; effective_date must be omitted or equal to today.
404  goal_not_found  -  Goal not found.
409  goal_partition_insufficient_funds  -  Withdrawal exceeds the goal amount reserved against this account.
409  goal_priority_goal_archived  -  Archived goals cannot be ranked.
409  goal_priority_set_stale  -  Goal list is out of date. Reload goals and try again.
409  goal_referenced_by_rule  -  Goal is referenced by a financial rule and cannot be deleted or have its currency changed.
409  goal_reservation_capacity_exceeded  -  Reservation exceeds the Account's reservable capacity.
422  goal_transaction_effective_date_in_future  -  Goal transaction effective date cannot be in the future.
409  goal_transaction_idempotency_conflict  -  client_request_id has already been used for a different goal transaction.
409  future_obligation_idempotency_conflict  -  client_request_id has already been used for a different future obligation.
409  future_obligation_limit_reached  -  You have reached the maximum number of active future obligations. Archive one to add another.
404  future_obligation_not_found  -  Future obligation not found.
422  future_obligation_schedule_invalid  -  A one-time obligation cannot have a final due date, and a final due date cannot be before the first due date.
422  future_obligation_occurrence_invalid  -  That date is not an occurrence of this bill, or the bill is archived.
422  future_obligation_link_currency_mismatch  -  The expense must be in the same currency as the bill to be linked.
422  future_obligation_link_amount_mismatch  -  The expense amount must be exactly the bill amount to be linked.
422  future_obligation_link_expense_date_invalid  -  An expense recorded after today cannot be linked to a bill.
409  future_obligation_link_expense_already_linked  -  This expense is already linked to a bill occurrence. Remove that link first.
409  future_obligation_link_occurrence_already_linked  -  This bill occurrence already has a linked expense. Remove that link first.
404  future_obligation_link_not_found  -  Link not found.
409  expense_linked_to_future_obligation  -  This expense is linked to a bill. Remove the link before deleting it or changing its amount, currency or date.
409  future_obligation_has_linked_occurrences  -  This bill has linked expenses. Remove the affected links before changing its amount, currency or dates.
422  income_account_currency_mismatch  -  Income currency must match the account's currency to link them.
422  income_future_dated_not_supported  -  A foreign-currency income cannot be dated in the future.
409  income_idempotency_conflict  -  client_request_id has already been used for a different income.
404  income_not_found  -  Income not found.
409  receipt_already_confirmed  -  Receipt has already been confirmed.
422  receipt_confirmation_data_missing  -  Required receipt confirmation data is missing.
409  receipt_confirmation_not_allowed  -  Receipt cannot be confirmed in its current status.
404  receipt_expense_not_found  -  Linked expense not found.
422  receipt_file_empty  -  Receipt file is empty.
500  receipt_file_storage_failed  -  Receipt file could not be stored.
413  receipt_file_too_large  -  Receipt file is too large.
415  receipt_file_type_not_allowed  -  Receipt file type is not supported.
404  receipt_not_found  -  Receipt not found.
404  receipt_ocr_file_not_found  -  Receipt file not found.
422  receipt_ocr_processing_failed  -  Receipt OCR processing failed.
409  receipt_processing_not_allowed  -  Receipt cannot be processed in its current status.
404  rule_alert_not_found  -  Rule alert not found.
404  rule_proposal_not_found  -  Rule proposal not found.
409  rule_proposal_stale  -  The proposal can no longer be confirmed and was cancelled (stale). Nothing was written.
422  financial_rule_invalid_fields  -  (message describing the invalid rule fields)

Generic and framework codes: validation_error (422), not_found (404),
method_not_allowed (405), internal_server_error (500), and the per-status codes above.


14. Client Integration Rules

Web and mobile clients should follow these rules:

Authenticate first and send authentication data on protected requests.

Never send or trust client-controlled user_id.

Treat UUIDs as opaque identifiers.

Use PATCH for partial resource updates.

Handle 401, 404, 409, and 422 explicitly in the UI.

Do not assume OCR output is final; confirmation may correct detected values.

Do not create a second expense after successful receipt confirmation.

Use /docs as the detailed runtime schema reference.

15. Contract Source of Truth

The public contract is defined by:

FastAPI routers
        +
Pydantic schemas
        +
domain error mappings

Interactive generated documentation:

/docs

OpenAPI schema:

/openapi.json

When an endpoint, request schema, response schema, or public error changes, this document should be updated in the same feature change.