# VF-UX-ARCHITECTURE-001 — 02 Screen inventory

Baseline `0236d1b6b2fbee96d085717acf2eec6f3379cd62`. One bounded inventory pass over `apps/mobile/app`, the screen modules they import, the mobile
services, `docs/api-contract.md`, `docs/roadmap.md`, `docs/mvp/mf3-screen-checklist.md` and the existing acceptance documents. It is **not a code
audit**: behaviour was not re-tested, and "implementation status" is taken from the MF-3 checklist (every row `done`: loading, empty, error with Retry
and pull-to-refresh) plus the acceptance documents.

Counts: **48 route files** (42 under `(app)`, 5 public auth routes, 1 `+not-found`), **47 distinct screen implementations**, 2 layouts, 1
native-intent hook. Every route file is mapped to a target in [03 §11](03-navigation-architecture.md#11-exact-current-to-target-route-mapping) and checked by
`tools/ux/validate-ux-architecture.mjs`.

Legend: **Status** `IMPL` = implemented with the MF-3 states. Header = native stack title registered in `(app)/_layout.tsx`; "—" = not registered (the
route name is shown). Entry/destination lists are the navigation calls found in the screen source (`Link`, `router.*`), not an exhaustive behaviour list.

## 1. Public routes (signed out) and shared system routes

| Route file | Header / in-screen title | Purpose and actions | Entry → destinations | API | Status / UX problems |
|---|---|---|---|---|---|
| `app/sign-in.tsx` | no header / "Valor Finis" | Email + password sign in. | root when signed out → `/forgot-password`, `/sign-up`; success → app | Supabase Auth | IMPL. Screen is inline in the route file (no feature module). Native `Alert` for errors. |
| `app/sign-up.tsx` | no header | Register (C6 neutral messaging). | sign-in → `/check-email`, `/sign-in` | Supabase Auth | IMPL. |
| `app/check-email.tsx` | no header | "Check your email", resend confirmation. | sign-up → `/sign-in` | Supabase Auth | IMPL. |
| `app/forgot-password.tsx` | no header | Request reset link (neutral message). | sign-in, auth-link notices → `/sign-in` | Supabase Auth | IMPL. |
| `app/reset-password.tsx` | no header | Choose a new password; cancel recovery. | recovery deep link (guard `route === "recovery"`) | Supabase Auth | IMPL. Reachable only in recovery state. |
| `app/+not-found.tsx` | — | "Go to start" (target depends on session state). | any unmatched URL | none | IMPL. Never lands on a guarded path. |
| `app/+native-intent.ts` | n/a | Intercepts auth links before routing; never makes them routes. | OS URL | none | IMPL. |

## 2. Dashboard, Overview, Analytics

| Route file | Header / in-screen title | Purpose and actions | Entry → destinations | API | Status / UX problems |
|---|---|---|---|---|---|
| `(app)/index.tsx` | "Valor Finis" / "Valor Finis", subtitle "Dashboard" | Cards: This month (spent), Income and expenses (net), Spending by category, Budget status, Goal progress; **11 navigation buttons** and "Log out". | app root → accounts, income, transfers, expenses, analytics, budgets, categories, goals, inbox, rules, receipts/upload, overview | `monthly-summary`, `financial-overview`, `category-summary`, `budget-status`, `budgets`, `goals`, `goal-progress`, rule inbox sources | IMPL. Name shown three times; 12 equally weighted outlined buttons; no balances, upcoming bills or recent transactions (F3); Log out sits among navigation buttons; the long page mixes five analytics cards. |
| `(app)/overview/index.tsx` | "Financial Overview" / "Financial Overview" | Income, expenses, net per month; monthly history; incomplete-data notice. | Dashboard button | `financial-overview`, `income-expense-trend` | IMPL. Duplicate heading; overlaps the Dashboard card; "Overview" vs "Analytics" vs "Dashboard" is unclear to a user. |
| `(app)/analytics/index.tsx` | "Analytics" / "Analytics" | Spending trend, category trends, spending forecast. | Dashboard button | `spending-trend`, `category-trend`, `spending-forecast` | IMPL. Duplicate heading; single entry point. |

## 3. Accounts, Income, Expenses, Transfers, Receipts

| Route file | Header / in-screen title | Purpose and actions | Entry → destinations | API | Status / UX problems |
|---|---|---|---|---|---|
| `(app)/accounts/index.tsx` | "Accounts" / "Accounts" | Active and archived Account lists; open, edit, add. | Dashboard → `/accounts/[id]`, `/accounts/[id]/edit`, `/accounts/new` | `GET /accounts` | IMPL. Duplicate heading; balances shown but reserved/available detail only inside detail. |
| `(app)/accounts/new.tsx` | "Add Account" / "Add account" | Name, type, currency, optional opening balance and date. | Accounts list | `POST /accounts` | IMPL. Duplicate heading. |
| `(app)/accounts/[id]/index.tsx` | "Account" / account name | Balance breakdown, transaction history, add adjustment, goal reservations, edit, archive/reactivate, delete. | Accounts list → edit | `GET /accounts`, account transactions, `PATCH /accounts/{id}` | IMPL. "Back to accounts" button duplicates the header back; many equal-weight buttons. |
| `(app)/accounts/[id]/edit.tsx` | "Edit Account" / "Edit account" | Edit name, type and currency (a currency change is refused once the Account has transactions). | list, detail | `PATCH /accounts/{id}` | IMPL. Duplicate heading; "Back to accounts" button. |
| `(app)/expenses/index.tsx` | "Expenses" / "Expenses", "Recent expenses" | Paginated list; **inline Add expense form** (modal inside the screen). | Dashboard → `/expenses/[id]` | `GET/POST /expenses` (paged) | IMPL. Creation form lives inside the list (F7); duplicate heading. |
| `(app)/expenses/[id].tsx` | **—** (shows route name) / expense title | View, edit, delete an expense; account and category pickers. | Expenses list, bill-date screen ("View expense"), receipt confirmation | `GET/PATCH/DELETE /expenses/{id}` | IMPL. Header not registered; "Back to expenses" button; deletion of a bill-linked expense is refused until unlinked (409) and the message must say how. |
| `(app)/income/index.tsx` | "Income" / "Income" | Paginated list; add; open for editing. | Dashboard → `/income/new`, `/income/[id]/edit` | `GET /income` (paged) | IMPL. Duplicate heading. |
| `(app)/income/new.tsx` | "Add Income" / "Add income" | Amount, currency, date, source, account, description. | Income list | `POST /income` | IMPL. Duplicate heading. |
| `(app)/income/[id]/edit.tsx` | "Edit Income" / "Edit income" | Edit and delete one income record. | Income list | `GET/PATCH/DELETE /income/{id}` | IMPL. Duplicate heading; "Back to income" button; edit screen is the only detail view. |
| `(app)/transfers/index.tsx` | "Transfers" / "Transfers" | List, **Post transfer**, delete, "Due"/"Blocked" badges. | Dashboard → `/transfers/new` | `GET/POST/DELETE /account-transfers` | IMPL. Not paginated (deferred, Q7). Duplicate heading. |
| `(app)/transfers/new.tsx` | "New Transfer" / "New transfer" | From/to Account, amount, date, description; confirmation. | Transfers list | `POST /account-transfers` | IMPL. Duplicate heading. |
| `(app)/receipts/upload.tsx` | **—** / "Scan receipt" | Pick an image, upload, process (OCR). | Dashboard → `/receipts/[id]` | `POST /receipts/upload`, `/process`, `GET /receipts/{id}` | IMPL. Header not registered; reachable only from the Dashboard button; no receipts list (Q6). |
| `(app)/receipts/[id].tsx` | **—** / "Review receipt" | Review parsed fields, choose account/category, confirm → creates an Expense. | Upload → `/expenses/[id]` after confirm | `GET /receipts/{id}`, `POST /receipts/{id}/confirm` | IMPL. Header not registered; "Back" buttons. A repeat confirm is refused with 409 (no duplicate Expense). |

## 4. Budgets, Categories

| Route file | Header / in-screen title | Purpose and actions | Entry → destinations | API | Status / UX problems |
|---|---|---|---|---|---|
| `(app)/budgets/index.tsx` | "Budgets" / "Budgets" | List with spent, remaining, risk, partial-period note; add, edit, delete. | Dashboard → `/budgets/new`, `/budgets/[id]/edit` | `GET /budgets`, `budget-status` | IMPL. Duplicate heading. |
| `(app)/budgets/new.tsx` | "Add Budget" / "Create budget" | Category, period, amount, currency, end date. | Budgets list | `POST /budgets` | IMPL. Header says "Add", screen says "Create". |
| `(app)/budgets/[id]/edit.tsx` | "Edit Budget" / "Edit budget" | Edit (creates a new budget version). | Budgets list | `PATCH /budgets/{id}` | IMPL. Duplicate heading; "Back to budgets". |
| `(app)/categories/index.tsx` | "Categories" / "Categories" | List, hide/show, add, edit, delete. | **Dashboard only** | `GET/PATCH/DELETE /categories` | IMPL. Single entry point; duplicate heading. |
| `(app)/categories/new.tsx` | "Add Category" / "Create category" | Name, colour, icon. | Categories list | `POST /categories` | IMPL. |
| `(app)/categories/[id]/edit.tsx` | "Edit Category" / "Edit category" (twice) | Edit name, colour, icon. | Categories list | `GET/PATCH /categories/{id}` | IMPL. Title rendered twice; "Back to categories". |

## 5. Goals, Bills, Financial plan

| Route file | Header / in-screen title | Purpose and actions | Entry → destinations | API | Status / UX problems |
|---|---|---|---|---|---|
| `(app)/goals/index.tsx` | "Goals" / "Goals" | Current and Archived lists; Savings plans overview; **Upcoming bills card**; buttons: Add Goal, Priorities, Financial planning; per Goal: Manage funds, Edit, Delete. | Dashboard → `/goals/[id]`, `/goals/[id]/edit`, `/goals/new`, `/goals/priorities`, `/goals/planning`, `/goals/bills` (card) | `GET /goals`, `goal-progress`, `savings-overview`, `future-obligations/upcoming` | IMPL. 11 button-styled controls in the source; bills and the financial plan are hidden inside Goals (F4); long explanatory text in the overview. |
| `(app)/goals/new.tsx` | "Add Goal" / "Create goal" | Name, target, currency, date. | Goals list | `POST /goals` | IMPL. |
| `(app)/goals/[id]/index.tsx` | "Goal" / goal name | Progress, remaining, add funds (Tracked or Reserve), withdraw / release, history, plan, history comparison, "Rules for this goal". | Goals list | `GET /goals`, `/goals/{id}/transactions`, `/plan`, `/plan/history-comparison`, rules | IMPL. 770-line screen; "Tracked (not tied to an account)" and "Where to record it" confuse users; "Back to goals" button. |
| `(app)/goals/[id]/edit.tsx` | "Edit Goal" / "Edit goal" | Name, target, date, status; currency read-only. | Goals list | `PATCH /goals/{id}` | IMPL. Duplicate heading; "Back to goals". |
| `(app)/goals/priorities.tsx` | "Goal Priorities" / "Priorities" | Reorder with up/down, Save order (stale-set 409 handling). | Goals list | `PUT /goals/priorities` | IMPL. Header and title differ in wording. |
| `(app)/goals/planning.tsx` | **—** ("goals/planning") / "Financial planning" | Integrated plan: history, monthly plan (12 rows), goals, upcoming bills, limits. | Goals list button | `GET /goals/integrated-planning` | IMPL (PR #146). Header not registered (technical title); 12 expanded months make the screen long; many explanatory sentences; lives under Goals. |
| `(app)/goals/bills/index.tsx` | "Upcoming Bills" / — | Active and archived bills, upcoming projection, add monthly or one-time bill, link expenses, edit/archive. | Goals screen card → `/goals/bills/new`, `/goals/bills/[id]/edit`, `/goals/bills/links` | `GET /future-obligations`, `/upcoming` | IMPL. Nested under Goals. |
| `(app)/goals/bills/new.tsx` | "Add Bill" / "Add a bill" | Name, schedule (monthly/one-time), amount, currency, first date. | Bills list, bills card (`schedule` param) | `POST /future-obligations` | IMPL. |
| `(app)/goals/bills/[id]/edit.tsx` | "Edit Bill" / "Edit bill" | Edit, archive, restore (a linked occurrence blocks some edits). | Bills list | `PATCH /future-obligations/{id}` | IMPL. Duplicate heading; "Back to bills". |
| `(app)/goals/bills/links.tsx` | "Linked Expenses" / "Coming up", "Recent" | Occurrences with link state. | Bills list ("Link expenses to bills") → `/goals/bills/occurrence` | `GET /future-obligations/reconciliation` | IMPL. Name differs from the button that opens it. |
| `(app)/goals/bills/occurrence.tsx` | "Bill Date" / bill name | Candidates, link, remove link, view expense. Params `obligationId`, `dueDate`. | Links list → `/expenses/[id]` | `occurrence-candidates`, `occurrence-links` | IMPL. A link is the user's statement, not a bank match. |

## 6. Financial Rules and Inbox

| Route file | Header / in-screen title | Purpose and actions | Entry → destinations | API | Status / UX problems |
|---|---|---|---|---|---|
| `(app)/rules/index.tsx` | "Rules" / "Rules" | List, New rule, History. | Dashboard → `/rules/new`, `/rules/[id]`, `/rules/history` | `GET /financial-rules` | IMPL. Single entry point (Dashboard). |
| `(app)/rules/new.tsx` | "New Rule" / "New rule" | Pick a type, then edit the rule (draft). | Rules list | `POST /financial-rules` | IMPL. Shares the editor with `rules/[id]/edit`. |
| `(app)/rules/[id]/index.tsx` | "Rule" / rule name | Settings, goals, actions: enable/pause/disable, Example, History, edit, delete. | Rules list, Inbox | rules, executions | IMPL. |
| `(app)/rules/[id]/edit.tsx` | "Edit Rule" / editor | Edit a rule. | Rule detail | `PATCH /financial-rules/{id}` | IMPL. Same component as `rules/new`. |
| `(app)/rules/[id]/preview.tsx` | "Example" / "Show example" | Hypothetical dry run; required before AUTO is turned on. | Rule detail → back | `POST /financial-rules/{id}/preview` | IMPL. "Back to the rule" button; "Example" is correct per C8 and must stay. |
| `(app)/rules/history.tsx` | "History" / — | Execution history, filters, load more. Param `rule_id`. | Rules list, Inbox, Rule detail | `GET /rule-executions` | IMPL. "History" alone is ambiguous outside Rules. |
| `(app)/inbox/index.tsx` | "Inbox" / "Inbox" | Waiting for you (proposals), Alerts, Recent activity. | Dashboard (with attention indicator) → alerts, proposals, `/rules/history` | rule proposals, alerts, executions | IMPL. Indicator follows C7. |
| `(app)/inbox/proposals/[id].tsx` | "Suggestion" / "Suggested for your Goals" | Confirm or decline a proposal. | Inbox | rule proposals | IMPL. User text says "Suggestion", docs say "proposal": keep "Suggestion" on screen. |
| `(app)/inbox/alerts.tsx` | "Alerts" / "Alerts" | To review / Reviewed, mark as reviewed, load more. | Inbox | rule alerts | IMPL. Duplicate heading. |

## 7. Findings (one pass, evidence in §§1–6)

### 7.1 Unreachable screens
None. Every route has at least one entry point. **Single-entry** screens: Categories (Dashboard only), Analytics and Overview (Dashboard only), Bills and Financial plan (Goals screen only), Rules and Receipts upload (Dashboard only), Log out (Dashboard only).

### 7.2 Redundant navigation
* The Dashboard's 11 navigation buttons duplicate what a tab bar does.
* 11 screens show a "Back to …" button under a header that already has a back control: `accounts/[id]/index`, `accounts/[id]/edit`, `budgets/[id]/edit`, `categories/[id]/edit`, `expenses/[id]`, `goals/[id]/index`, `goals/[id]/edit`, `goals/bills/[id]/edit`, `income/[id]/edit`, `receipts/[id]`, `rules/[id]/preview`.
* "Overview" and the Dashboard's income/expenses card show the same numbers; "Analytics" and "Overview" are two parents for one topic.

### 7.3 Duplicate headings
23 screens repeat their header title in the body (header text equals the in-screen title, ignoring case): accounts (list, new, edit), analytics, budgets (list, edit), categories (list, edit), goals (list, edit), bills edit, inbox, alerts, income (list, new, edit), overview, rules, expenses, transfers (list, new), and the Dashboard ("Valor Finis" in the header, as a title and again as "Dashboard").

### 7.4 Technical or inconsistent titles
`goals/planning`, `expenses/[id]`, `receipts/upload`, `receipts/[id]` have no registered title. "Add Budget"/"Create budget", "Add Bill"/"Add a bill" and "Goal Priorities"/"Priorities" differ between header and body.

### 7.5 Confusing terminology
"Tracked (not tied to an account)", "Where to record it", "Manage funds", "Upcoming Bills" under Goals, "Linked Expenses" (screen) vs "Link expenses to bills" (button) vs "Bill Date", "History" without a noun, three names for analysis (Dashboard, Overview, Analytics). Proposed wording: [05 §6–7](05-ux-requirements.md#6-terminology).

### 7.6 Missing destinations
Profile/Settings; Log out outside the Dashboard; a place for balances, upcoming payments and recent activity on the first screen; Categories and Rules from anywhere but the Dashboard; any search or filter; any way to leave a form without losing data silently (no unsaved-changes protection).

### 7.7 Structure of the creation flows
Expense: inline form in the list. Income, Transfer, Account, Budget, Goal, Bill, Category, Rule: own routes. Receipt: two-step flow ending in an Expense. There is no single "add something" entry.
