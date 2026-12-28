# VF-UX-ARCHITECTURE-001 — 04 Critical user journeys

Twenty acceptance scenarios for the target navigation ([03](03-navigation-architecture.md)) and screens ([01](01-information-architecture.md), [05](05-ux-requirements.md)).
They extend, and do not replace, the functional journeys J01–J20 in `docs/mvp/mvp-user-journeys.md`; the column "Builds on" gives the mapping. Financial effects are the
**existing, approved backend behaviour** (`docs/api-contract.md`); no scenario introduces a new financial rule, formula or conversion.

## 0. Test taxonomy used in this file

| Code | Kind | What it can prove | What it cannot prove |
|---|---|---|---|
| **U** | Unit test (`node:test`, pure functions, real `QueryClient`) | formatting, validation, view-models, cache invalidation sets, guards, route sanitising | any rendered screen or gesture |
| **I** | Backend integration test (pytest on a `*_test` PostgreSQL) | financial effects, idempotency, ownership, concurrency, error codes | anything on the device |
| **S** | Structural test (reads source or the file system) | a route is registered, titled, covered by the checklist; a screen imports a guard | **that a user can complete the interaction**. Never cited as proof of behaviour below. |
| **M** | Manual script on a **physical device** (`docs/mvp/qa-device-acceptance-template.md`) | real navigation, gestures, keyboard, accessibility, OS behaviour | repeatability |
| **E** | Automated end-to-end on a simulator/device | the whole flow against a real local backend | not available today: the repository has no UI test runner and CLAUDE.md defers automated mobile E2E until the product is functionally complete. Proposed for after F10, **owner decision D-09** |

The existing screens cannot be mounted by the Node runner, so today **no automated test exercises a tap**. Every "expected navigation" below is therefore verified by **M**
until E exists. Evidence from a simulator run is "LOCAL SIMULATOR SMOKE", not acceptance (see `docs/mvp/local-acceptance-002.md`).

Shared test data (disposable local database, EUR base currency): user `tester@example.com`; Accounts **Main Checking** (EUR, opening 1,000.00) and **Savings** (EUR, opening 200.00);
Categories Groceries, Rent; today = server date.

Notation: *Start* = screen the user is on; *Nav* = expected navigation; *Fin* = financial effects; *Err* = error handling; *End* = final state.

## UX-01 Registration and email confirmation (builds on J19)
* **Pre:** signed out, no account. **Start:** `/sign-in` → "Create account".
* **Actions:** enter `tester@example.com` and a valid password → Create account → open the confirmation mail → follow the link.
* **Nav:** `/sign-up` → `/check-email` (replace) → mail link → `valorfinis://auth/callback` handled by `+native-intent` (never a route) → signed in on Home. Expo Go cannot open the scheme: use the documented simulator delivery.
* **Fin:** none. **Err:** an address that already exists shows the **same** neutral message (C6); weak password and rate limit show field/form text; expired or reused link shows "Link not valid… Request a new link".
* **End:** session established, empty-state Home ("Add your first account").
* **Coverage:** U auth state and link handling (exists: `auth-*`, `pkce-*`); S sign-up wiring; M both platforms with real mail (local Mailpit or staging) — Expo Go limitation noted; E later.
* **Device:** deep-link return on iOS and Android, cold start and warm; keyboard overlap on small phones; screen reader on the form.

## UX-02 First Account creation (J02)
* **Pre:** new user, no Accounts. **Start:** Home empty state. **Actions:** "Add your first account" → name `Main Checking`, type checking, currency EUR, opening balance `1000.00`, date today → Save.
* **Nav:** Home → `/accounts/new` (modal) → back to Home; Home now shows the Account row. **Fin:** one immutable credit opening-balance transaction 1,000.00; `current_balance` 1,000.00, reserved 0.00, available to reserve 1,000.00.
* **Err:** invalid name/amount shown under the field, nothing created; double tap creates one Account; currency conflict explained. **End:** one Account; Home shows it with "Reserved 0.00 · Available to reserve 1,000.00 EUR".
* **Coverage:** I opening-balance and balance fields (exist); U account validation and presentation (exist); M flow; **Device:** decimal keypad and comma input on a German-locale device.

## UX-03 Income creation and balance update (J03)
* **Pre:** Main Checking exists. **Start:** Home "+" → Quick add. **Actions:** Add income → amount `3000.00`, EUR, date today, source Salary, account Main Checking → Save.
* **Nav:** Home → `/quick-add` sheet → `/income/new` (replace) → back to Home; snackbar "Income added". **Fin:** Income row; Account credit 3,000.00 → balance 4,000.00; Home "This month" Income 3,000.00 and Net updated after refetch; rule evaluation fires after an income save (M10).
* **Err:** currency different from the Account's is refused with a plain message; offline → error with Retry, form kept. **End:** Activity › Income lists the record; Account detail history shows the credit.
* **Coverage:** I income linked-to-account credit, FX snapshot, idempotent create (exist); U cache invalidation of overview/goal-history (exists); M; **Device:** the rule-evaluation request after save (log), keyboard.

## UX-04 Expense creation and budget update (J04, J05)
* **Pre:** Budget "Groceries" 300.00 monthly exists; Main Checking 4,000.00. **Start:** Activity › Expenses. **Actions:** "+" → Add expense → `Groceries`, `45.00`, category Groceries, account Main Checking → Save.
* **Nav:** Activity → `/expenses/new` (modal) → back to the Expenses segment, scroll position kept, new row at top. **Fin:** Account debit 45.00 → 3,955.00; budget-status spent 45.00, remaining 255.00 (backend values); Home "This month" Expenses +45.00.
* **Err:** unresolved FX → the expense is saved and flagged "unresolved" in totals, never hidden; double tap → one expense. **End:** budget progress on Home and in Budgets agree.
* **Coverage:** I expense create/budget status/idempotency (exist); U budget-status presentation (exists); M.

## UX-05 Transaction editing and deletion (J04)
* **Pre:** the expense above. **Start:** Activity › Expenses → tap the row. **Actions:** change amount to `50.00` → Save; then Delete → confirm.
* **Nav:** list → `/expenses/[id]` (push) → back; delete → back to the list, row gone. **Fin:** edit: Account debit adjusts to 50.00 and budget spent 50.00; delete: the projection is removed, Account balance returns to 4,000.00 (cascade in one transaction).
* **Err:** deleting an expense **linked to a bill date** is refused (409); the message must tell the user to remove the link first and offer a path to the bill date (wording to be written in F4); a concurrent update/delete never gives a 500 (PR #146 fix); unsaved edit + Back → "Discard changes?".
* **End:** consistent balances in Accounts, Home and Activity. **Coverage:** I update/delete projection, concurrency race (exist, `test_expense_update_delete_race`); U discard-guard logic (new); M; **Device:** iOS swipe-back and Android back with a dirty form.

## UX-06 Account transfer (J10)
* **Pre:** Main Checking 4,000.00, Savings 200.00 (EUR). **Start:** Quick add → Transfer. **Actions:** from Main Checking to Savings, `150.00`, date today → Save → confirm "this updates both balances".
* **Nav:** sheet → `/transfers/new` → Activity › Transfers with the posted transfer. **Fin:** Main 3,850.00, Savings 350.00, total unchanged, Income and Expenses unchanged; a **future-dated** transfer stays *planned* with no ledger effect until "Post transfer".
* **Err:** same Account, currency mismatch, archived Account refused with messages; "Blocked" badge explained. **End:** both Account detail histories show the pair. **Coverage:** I transfer posting/planned/currency (exist); U transfer presentation (exists); M.

## UX-07 Receipt scanning and expense confirmation (J11)
* **Pre:** Main Checking; categories exist. **Start:** Quick add → Scan receipt. **Actions:** choose a photo → Upload → Process → review parsed fields (merchant `Lidl`, amount `23.40`, date) → choose Main Checking and Groceries → Confirm.
* **Nav:** `/receipts/upload` (full-screen modal) → `/receipts/[id]` → `/expenses/[id]` (replace). **Fin:** one Expense 23.40 (debit on Main Checking). A repeat confirm (lost response) is refused with 409 and creates **no** second Expense; the user can read the outcome from the receipt.
* **Err:** OCR failure/unreadable photo → plain message with Retry (adding the expense by hand stays available from Quick add); file too large/type refused; leaving the review with edits asks to discard. **End:** the expense is visible in Activity. **Coverage:** I receipt confirm idempotency/409 (exist); U receipt view-models (exist); M with real photos; **Device:** camera/photo permission denial, large images, low memory.

## UX-08 Budget creation and spending progress (J05)
* **Pre:** categories exist. **Start:** Planning › Budgets → "Add". **Actions:** Groceries, monthly, `300.00`, EUR → Save.
* **Nav:** Planning → `/budgets` → `/budgets/new` (modal) → back to the list. **Fin:** budget with spent 0.00; after UX-04, spent/remaining/risk from the backend; edit creates a new budget version, history kept; a budget referenced by a rule cannot be deleted (message).
* **Err:** invalid amount/period under the field; duplicate category message. **End:** Home "Budgets" shows the status; "Partial period" noted when applicable. **Coverage:** I budget versions/status (exist); U status presentation (exists); M.

## UX-09 Goal creation, contribution and withdrawal (J06)
* **Pre:** none. **Start:** Planning › Goals → "Add". **Actions:** `Emergency Fund`, `3600.00`, EUR, target date +6 months → Save; open the goal → add `300.00` as **Saved outside accounts** → later remove `100.00`.
* **Nav:** `/goals/new` (modal) → Goals list → `/goals/[id]` (push). **Fin:** tracked amount 300.00 then 200.00; no Account balance changes; progress and remaining are backend values; currency is fixed after history exists.
* **Err:** withdrawal above the tracked amount refused with the existing message; empty amount under the field. **End:** goal shows saved amount split into "outside accounts" and "reserved in accounts" (D-05 wording). **Coverage:** I goal transactions/idempotency (exist); U goal presentation/validation (exist); M.

## UX-10 Goal reservation and release (J07, J08)
* **Pre:** the goal; Main Checking available to reserve 3,000.00. **Start:** `/goals/[id]` → "Set aside". **Actions:** from Main Checking `500.00` → Save; later "Release back" `100.00`.
* **Nav:** goal detail → form in place → back to detail with a refreshed history. **Fin:** reservation is an **earmark** (C2): balance unchanged, reserved +500.00, available to reserve −500.00, **no Transfer, no ledger row**; release: reserved 400.00, still no Transfer. A reservation that would drop the Account below its safety floor shows the warning "Reserved, below your minimum…"; one exceeding capacity is refused (409).
* **Err:** over-capacity, over-release (409 `goal_partition_insufficient_funds`), archived Account partition. **End:** Accounts and Goal agree on reserved amounts. **Coverage:** I reservation/release/capacity (exist); U floor-warning presentation (exists); M; **Device:** the wording "Your account balance does not change." is visible without scrolling.

## UX-11 Recurring bill creation (002C1)
* **Pre:** none. **Start:** Planning › Bills → "Add a monthly bill". **Actions:** `Rent`, `800.00`, EUR, first due date the 28th of a recent month → Save.
* **Nav:** `/bills` → `/bills/new?schedule=monthly` (modal) → back to Bills; Home "Upcoming payments" shows the next dates. **Fin:** **no Expense, payment, transfer or reservation is created**; the Upcoming projection lists the next occurrences in EUR; an active-bill limit message when reached.
* **Err:** invalid date/schedule; one-time vs monthly validation. **End:** bill listed as active; archive and restore work. **Coverage:** I schedule/projection/limits (exist); U bill view/validation (exist); M.

## UX-12 Expense linking and financial plan recalculation (002C2, 002C3)
* **Pre:** UX-11 plus three past months of income 3000.00, Groceries 1200.00 and Rent 800.00 (28th), goal 3600.00 over 6 monthly instalments (600.00). **Start:** Planning › Financial plan.
* **Actions:** note "Average result as recorded 1,000.00", limitation "3 scheduled bills … no linked expense", next full month "Expected shortfall 400.00"; open Bills › Linked expenses → each past Rent date → pick the matching 800.00 expense → Link; return to Financial plan and pull to refresh.
* **Nav:** Planning → `/financial-plan` → `/bills/links` → `/bills/[id]/date/[dueDate]` (push) → back ×2 → plan. **Fin (backend values):** after three links: linked bills 800.00 per month, "Result without linked bills" 1,800.00, goal savings 600.00, bills 800.00 → **expected remainder 400.00**; the unlinked-bills limitation disappears; removing one link returns the figure and the limitation; the expense itself is never changed; an Expense is counted at most once.
* **Err:** a candidate with another amount/currency or a future date is not offered/refused; another user's data never appears. **End:** plan matches the figures above. **Coverage:** I integrated planning, links, double-count rules, isolation (exist: 22 + 15 tests); U planning view-model and cache invalidation (exist); M (the local acceptance in `docs/mvp/goals-planning-002c3-acceptance.md` §5); **Device:** pull-to-refresh and cache refresh after returning.

## UX-13 Financial rule creation and preview (J13, J14)
* **Pre:** Main Checking, goal `Emergency Fund`. **Start:** Planning › Rules → "New rule". **Actions:** type "Reserve from income" → mode "Ask me first" (CONFIRM, preselected) → Goal and percentage → Save (draft) → Turn on; for an AUTOMATIC rule: "Show example" first.
* **Nav:** `/rules` → `/rules/new` (modal) → `/rules/[id]` (replace) → `/rules/[id]/preview` → back. **Fin:** the preview is hypothetical (C8): it writes nothing (0 executions), labelled "Example only" with the server date and the rule version; turning AUTO on requires an example for the **current** version; wording follows C1 ("checked when you open or refresh the app and after you record income").
* **Err:** no Goal selected → "Choose at least one Goal"; editing a rule invalidates its example; duplicate rule 409. **End:** rule on, listed with its status. **Coverage:** I preview no-write, versioning, limits (exist); U rule view-models and forbidden-copy tests (exist); M; **Device:** copy compliance reading on the screen.

## UX-14 Proposal approval and rejection (J15)
* **Pre:** a CONFIRM rule on; an income recorded produces "Waiting for you". **Start:** Home bell → Inbox. **Actions:** open a Suggestion → Confirm; open a second → Decline.
* **Nav:** Home → `/inbox` → `/inbox/proposals/[id]` → back to Inbox (list refreshed). **Fin:** confirm reserves the planned amount (earmark; balance unchanged, no Transfer); decline reserves nothing. The result shown is read from the returned `status`, not the HTTP code (C5); a terminal proposal repeated returns the stored status with no second effect.
* **Err:** expired/stale proposal explained; capacity shortfall → skipped with a reason. **End:** Inbox indicator returns to "clear" (never a count, C7). **Coverage:** I proposals confirm/reject/idempotent (exist); U inbox indicator and result mapping (exist); M.

## UX-15 Analytics and period comparison (J12)
* **Pre:** two months of data. **Start:** Insights. **Actions:** Overview segment → read income/expenses/net per month; Spending segment → spending trend and category trend; compare this month with last month **by reading the two backend values side by side**.
* **Nav:** tab switch keeps the chosen segment and scroll; no push needed. **Fin:** all figures are backend values in the base currency; incomplete data is flagged; **no percentage change is computed on the device** (a computed delta needs a backend contract, D-06). Labelled "Net (Income − Expenses)", not "cash flow".
* **Err:** failed section shows its own Retry; empty history shows the empty state. **End:** Home "This month" equals the Insights figure for the same month. **Coverage:** I analytics endpoints (exist); U analytics presentation (exists); M.

## UX-16 Network failure and recovery
* **Pre:** signed in. **Start:** Home. **Actions:** enable airplane mode → pull to refresh → open Activity → try to add an expense → disable airplane mode → Retry.
* **Nav:** none changes; no screen loses its place. **Fin:** nothing is created while offline; after recovery the same attempt succeeds **once** (reused `client_request_id`).
* **Err:** plain "No connection" text, cached data still visible when present, **Retry** on every failed load, the form keeps its input; no raw HTTP text. **End:** consistent data, no duplicates. **Coverage:** U query-view/retry/refresh (exist: `query-view`, `screen-refresh`), U create-attempt reuse (exists); I idempotent replay (exists); M; **Device:** real radio loss mid-request, background → foreground refetch.

## UX-17 Duplicate submission protection
* **Pre:** any create form. **Actions:** double-tap Save quickly; tap Save, lose the response, tap again; submit from two devices.
* **Nav:** one close of the modal. **Fin:** exactly one record for Income, Expense, bill, goal transaction (idempotency keys); receipt confirm refuses a repeat (409); Account, Budget, Goal, Category and Transfer creates are protected by the in-flight guard only (verify per form in F9); a changed payload under the same key is refused (409).
* **Err:** the second tap is ignored with visible progress. **End:** no duplicate rows. **Coverage:** I replay and conflict (exist); U attempt guards (exist: `create-attempts`, goal transaction attempts); M for the real double-tap; E later.

## UX-18 Logout and login (J01)
* **Pre:** signed in with data, caches warm. **Start:** Home → Settings. **Actions:** Log out → sign in as the same user, then as a different user.
* **Nav:** `/settings` → sign-in (guard) → Home. No confirmation. **Fin:** none. **Cache:** a different user must never see the previous user's data (`SessionScope` remounts and clears caches, covered by `cache-isolation` and `session-scope`).
* **Err:** sign-out failure shows an alert and keeps the session. **Session expiry:** a 401 returns to sign-in and, after re-authentication of the **same** user, restores the last sanitised screen (form paths excluded). **End:** Home on login. **Coverage:** U cache isolation, navigation-intent (exist; extend for form paths); M; **Device:** expiry while a form is open, app killed in background.

## UX-19 Password recovery (J20)
* **Pre:** existing account. **Start:** `/sign-in` → "Forgot password". **Actions:** request link → open the mail → deliver the link → choose a new password → sign in with it.
* **Nav:** `/forgot-password` → mail → `/reset-password` (only reachable in recovery state) → sign-in. **Fin:** none. **Err:** an unknown address shows the same neutral message (C6); a used or expired link shows "Link not valid"; leaving recovery ends the session; no API request is made before the password is saved.
* **End:** the new password works and the old one does not. **Coverage:** U recovery state, auth-link handling (exist); M; Expo Go cannot receive the scheme, so a development or standalone build is required for the real deep-link return (blocked until EAS prerequisites are met).

## UX-20 Tab navigation and back behaviour
* **Pre:** signed in with data in all tabs. **Actions:** scroll Activity › Expenses down, open an expense, edit nothing, Back; switch to Insights, switch back; open Quick add, choose Add expense, enter text, press hardware Back (Android) / swipe (iOS); on Planning open Budgets → Edit → Back; use the Android back from Insights.
* **Nav:** Back from a detail returns to the same tab, same scroll offset and segment; switching tabs keeps each tab's state; a dirty form asks "Discard changes?"; Android back from any non-Home tab goes to Home, then exits; tab re-press scrolls to top; the tab bar is visible on hubs and hidden on pushed screens (D-01).
* **Fin:** none. **Err:** unknown deep link → "Go to start". **End:** no duplicated screens in the history (`router.dismissTo`, no stacked copies of one detail).
* **Coverage:** S route-manifest and registered titles (new) — **registration only**; U dirty-state logic and intent sanitising (new); **M is the only proof** of the interaction; E later. **Device:** both platforms, small phone and large text, predictive back, gesture bars.

## Coverage matrix

| Scenario | U | I | S | M | E (later) |
|---|:-:|:-:|:-:|:-:|:-:|
| UX-01 … UX-19 | as listed | as listed | as listed | **required** | proposed |
| UX-20 | dirty-state, intent | – | route-manifest | **required** | proposed |

Release criterion: every scenario has a recorded **M** result on one physical iPhone and one Android device (matrix in `docs/mvp/qa-device-matrix.md`) before the beta gate; **U** and **I** suites stay green.
