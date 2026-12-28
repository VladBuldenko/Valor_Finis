# VF-UX-ARCHITECTURE-001 — 01 Information architecture

Status: **proposal for owner approval; nothing here is implemented.** Baseline: `origin/main` at `0236d1b6b2fbee96d085717acf2eec6f3379cd62`
(contains PR #146, Integrated Financial Planning). Date: 2026-12-28. Branch `docs/VF-UX-ARCHITECTURE-001`.

Reading order: this file → [02 screen inventory](02-screen-inventory.md) → [03 navigation architecture](03-navigation-architecture.md) →
[04 user journeys](04-user-journeys.md) → [05 UX requirements](05-ux-requirements.md) → [06 implementation plan](06-frontend-implementation-plan.md).

Binding inputs that this proposal does **not** override: `docs/mvp/mvp-decision-record.md` (Q1–Q12, rules C1–C8), `docs/mvp/mvp-scope-v1.1.md`,
`CLAUDE.md`, and `docs/api-contract.md`. Where the brief and those documents disagree, this file says so and lists an owner decision
([06 §3](06-frontend-implementation-plan.md#3-decisions-requiring-owner-approval)).

## 1. Facts from the code that shape the architecture

All verified in one bounded inventory pass of `apps/mobile/app`, `apps/mobile/src/features` and `docs/` at the baseline commit.

| # | Fact | Consequence |
|---|---|---|
| F1 | 48 route files (`*.tsx`, layouts excluded): 42 in the `(app)` group, 5 public auth routes, 1 `+not-found`. 47 distinct screen implementations (`rules/new` and `rules/[id]/edit` share `rule-editor-screen`). | One inventory, [02](02-screen-inventory.md). |
| F2 | There is **no tab navigator**. `(app)/_layout.tsx` is one flat `Stack`; the Dashboard (`/`) is a hub of 11 outlined navigation buttons plus "Financial Overview" and "Log out". | Navigation is a hub-and-spoke list, not a structure. |
| F3 | The Dashboard shows this month's spending, income/expenses/net, category spending, budget status, goal progress and an Inbox entry. It shows **no account balance, no reserved/available figure, no upcoming bills and no recent transactions**. | Three of the seven questions the Home must answer are not answered today. |
| F4 | Upcoming Bills live under `/goals/bills/*` and are reachable only through a card inside the Goals screen. Categories are reachable only from the Dashboard. | Features hidden behind unrelated parents. |
| F5 | Four routes have no `Stack.Screen` entry, so the native header shows the route name: `goals/planning`, `expenses/[id]`, `receipts/upload`, `receipts/[id]`. | Known problem "technical route names as titles". |
| F6 | 23 screens repeat the header title as an in-screen title; the Dashboard shows "Valor Finis" twice and "Dashboard". 11 screens add a "Back to …" button below a header that already has a back control. | Duplicate headings and redundant navigation. |
| F7 | Expense creation is an inline form inside the Expenses list; Income, Transfer, Account, Budget, Goal, Bill, Category and Rule creation are separate routes. | Inconsistent creation model. |
| F8 | Lists: Expenses and Income are paginated (BE-3); Transfers are not; there are **no filters or search** on any list; there is **no unified transaction feed** (separate lists per type, per-Account history only on the Account detail). | "Transaction history", "search and filters" in the brief are gaps (class D). |
| F9 | There is no Profile or Settings screen. Log out exists only on the Dashboard. No in-app account deletion exists (no endpoint). | Settings is a new mobile surface; account deletion is a store-release risk ([01 §6](#6-existing-capabilities-versus-proposed-work)). |
| F10 | No shared UI primitives exist beyond `components/query-states.tsx` and `components/paged-list-footer.tsx`; each feature owns its styles. No `usePreventRemove`/`BackHandler` anywhere: forms have no unsaved-changes protection. | A primitives phase must precede any redesign. |
| F11 | Binding decisions: **Q10** no aggregate "total across accounts" on the Dashboard; **C3** no "total balance", "safe to spend" or "available cash" (`reservable_amount` is "available to reserve"); **Q6** no receipts list; **Q9/C7** Inbox indicator is attention/clear/unknown, never a count; **C2** a reservation is an earmark, never a transfer. | The Home proposal below is per Account and per currency; it never sums currencies. |
| F12 | Installed stack: Expo SDK 58, `expo-router` 58.0.33 (ships `Tabs`, `Stack.Protected`, `usePreventRemove`, `router.dismissTo`, `formSheet` via `react-native-screens` 4.30), `react-native` 0.88. Typed routes are on (`app.json`). | Everything proposed in [03](03-navigation-architecture.md) uses APIs that are present. `NativeTabs` is still `unstable-` and is not used. |

## 2. Target primary navigation

Five bottom tabs, as proposed in the brief. The brief's structure is confirmed; the deviations are listed in §3 with their reasons.

```mermaid
flowchart TB
  subgraph TABS["Bottom tabs (5)"]
    H["Home"]
    A["Activity"]
    AC["Accounts"]
    P["Planning"]
    I["Insights"]
  end
  Q(["Quick add (+)\nExpense / Income / Transfer / Scan receipt"])
  G1["Inbox (bell, header)"]
  G2["Settings (gear, header)"]
  H --- Q
  A --- Q
  AC --- Q
  H --> G1
  H --> G2
  P --> G1
  G2 --> CAT["Categories"]
  G2 --> OUT["Log out"]
  P --> BUD["Budgets"]
  P --> GOA["Goals + priorities"]
  P --> BIL["Bills + links"]
  P --> PLAN["Financial plan"]
  P --> RUL["Rules + history + preview"]
  A --> SEG["Segments: Expenses / Income / Transfers"]
  I --> INS["Overview / Spending"]
```

## 3. Evaluation of the proposed structure against the code

"Confirmed" = placed as proposed. "Adjusted" = a different placement, supported by a concrete reason.

| Proposed item | Verdict | Reason (code or decision) |
|---|---|---|
| HOME: financial overview, monthly summary, budget progress, goal progress | Confirmed | Data and screens exist (`monthly-summary`, `financial-overview`, `budget-status`, `goal-progress`). Needs hierarchy work only. |
| HOME: available funds, reserved funds | **Adjusted: per Account, never summed** | `Account` already carries `current_balance`, `reserved_amount`, `unallocated_amount`, `reservable_amount`. Q10 and C3 forbid an aggregate and the wording "available funds/cash". Shown as "Balance", "Reserved" and "Available to reserve" per Account. A per-currency subtotal needs owner decision D-02 and a backend definition (class D). |
| HOME: upcoming payments | Confirmed (class C) | `GET /future-obligations/upcoming` exists and is already used by the Goals screen card. Not shown on the Dashboard today. |
| HOME: recent transactions | **Adjusted: "Recent activity" from Expenses and Income only** | No unified feed (fact F8 above). First page of each of the two paginated lists is composed in the view and sorted by their own dates; Transfers are omitted and the section says which kinds it shows. A real feed is class D (gap D1 in [06 §2.2](06-frontend-implementation-plan.md#22-class-d-needs-backend-work)); composing the interim list is owner decision D-04. |
| HOME: quick actions | Confirmed, but **not as a button grid** | One persistent "+" opening a sheet (see [03 §8](03-navigation-architecture.md)); the 11-button hub is removed. |
| ACTIVITY: income, expenses, transfers | Confirmed as **three segments** | Three separate backend lists. Transfers keep their own "Post transfer" and "Delete" actions. |
| ACTIVITY: transaction history (all kinds) | Not available in MVP (class D) | No endpoint. Per-Account history stays on Account detail. |
| ACTIVITY: receipts and OCR | Confirmed as an **action**, not a list | Q6: no receipts list. "Scan receipt" is in Quick add and in the Activity header. |
| ACTIVITY: search and filters | Not available in MVP (class D) | List endpoints take only `limit`/`offset`. Not blocking; pagination keeps lists usable. |
| ACTIVITY: transaction detail and editing | Confirmed | `expenses/[id]` (view, edit, delete) and `income/[id]/edit` (edit, delete) remain shared detail screens. |
| ACCOUNTS: list, detail, balances, available/reserved, history, create/edit | Confirmed | All exist. Detail already has history, adjustments, goal reservations, archive. |
| PLANNING: budgets, goals, priorities | Confirmed | Existing screens, entered from a Planning hub. |
| PLANNING: upcoming bills, expense-to-obligation links | **Adjusted: bills leave the Goals subtree** | Bills are not a kind of goal (F4). Routes move from `/goals/bills/*` to `/bills/*`. |
| PLANNING: Integrated Financial Planning | Confirmed, **entered from the Planning hub**, not from the Goals screen | It combines history, bills and goals; its parent is Planning. |
| PLANNING: Financial Rules, history, previews | Confirmed | Routes unchanged. |
| INSIGHTS: income and expense analysis, cash flow, category breakdown, period comparison, budget performance, goal analytics | Confirmed with **honest labels** | "Cash flow" is the existing "Net (Income − Expenses)" (the roadmap lists bank-reconciled cash flow as later). "Period comparison" shows two periods' backend values side by side; a computed percentage change is class D. Budget and goal analytics reuse `budget-status` and `goal-progress`. `analytics` and `overview` screens merge into one tab. |
| GLOBAL: Profile and Settings | New surface (class C, mobile only) | Email from the session, link to Categories, Log out, app version. Change-password and account deletion are not in scope (E / D). |
| GLOBAL: Categories management | **Adjusted: under Settings** | Categories are configuration, not an insight; entry also from the category picker in forms ("Manage categories"). |
| GLOBAL: Inbox, Alerts, Rule proposals | Confirmed as global destinations | Bell in the Home and Planning headers; indicator follows C7 (no count). |
| GLOBAL: Authentication, password recovery | Confirmed, **unchanged** | Already guarded by `Stack.Protected` and `useRootRoute`; public paths stay at the root. |
| GLOBAL QUICK ACTIONS: expense, income, transfer, scan | Confirmed | Presented as a form sheet; all four target existing screens. |

No sixth tab is proposed. Inbox is a header icon because it is an attention surface, not a place the user browses by default.

## 4. Capability register: every existing MVP capability has a destination

Class: A existing and usable, B existing and needs UX redesign, C backend exists and mobile presentation is missing, D needs backend,
E post-MVP. Detailed definitions in [06 §2](06-frontend-implementation-plan.md#2-feature-gap-classification).

| # | Capability | Today | Target destination | Class |
|---|---|---|---|---|
| 1 | Sign in, sign up, confirm email, forgot and reset password | root auth routes | unchanged (public routes) | A |
| 2 | Session expiry and return to the last screen | `navigationIntent` | unchanged | A |
| 3 | Account list, balances, reserved, reservable | `/accounts` | **Accounts** tab | B |
| 4 | Account detail, history, adjustment, archive, delete | `/accounts/[id]` | shared stack screen (from Home, Accounts, Quick add) | B |
| 5 | Create and edit Account | `/accounts/new`, `/accounts/[id]/edit` | modal forms | A |
| 6 | Add Expense | inline in `/expenses` | **Quick add** and `/expenses/new` (modal) | B |
| 7 | Expense list (paginated) | `/expenses` | **Activity › Expenses** | B |
| 8 | Expense detail, edit, delete | `/expenses/[id]` | shared stack screen | B |
| 9 | Add Income | `/income/new` | **Quick add** (modal) | A |
| 10 | Income list (paginated) | `/income` | **Activity › Income** | B |
| 11 | Income edit, delete | `/income/[id]/edit` | shared stack screen | A |
| 12 | Create, post, delete Transfer | `/transfers`, `/transfers/new` | **Quick add**; list in **Activity › Transfers** | B |
| 13 | Scan receipt, review, confirm | `/receipts/upload`, `/receipts/[id]` | **Quick add** and Activity header; stack screens | A |
| 14 | Receipts list/manage | missing | deferred by Q6 | E |
| 15 | Categories list, add, edit, delete | `/categories/*` | **Settings › Categories** and picker link | B |
| 16 | Budgets list, add, edit, delete, status | `/budgets/*` | **Planning › Budgets**; progress on Home | B |
| 17 | Goals list, add, edit, delete | `/goals/*` | **Planning › Goals**; progress on Home | B |
| 18 | Goal funds: tracked, reserve, withdraw, release | `/goals/[id]` | shared stack screen (wording per [05 §7](05-ux-requirements.md#7-known-problems-and-recommendations)) | B |
| 19 | Goal priorities | `/goals/priorities` | **Planning › Goals** (header action) | A |
| 20 | Upcoming bills, add, edit, archive | `/goals/bills/*` | **Planning › Bills** (`/bills/*`) | B |
| 21 | Link expenses to bill dates | `/goals/bills/links`, `/occurrence` | **Planning › Bills › Linked expenses** (`/bills/links`, `/bills/[id]/date/[dueDate]`) | A |
| 22 | Integrated financial plan | `/goals/planning` | **Planning › Financial plan** (`/financial-plan`) | B |
| 23 | Savings plans overview (Goals) | Goals screen section | stays on **Goals**, collapsed by default | B |
| 24 | Rules list, create, edit, lifecycle | `/rules/*` | **Planning › Rules** | A |
| 25 | Rule preview (example) | `/rules/[id]/preview` | unchanged | A |
| 26 | Rule execution history | `/rules/history` | **Planning › Rules › History** | A |
| 27 | Inbox, proposals, alerts | `/inbox/*` | global, header bell | A |
| 28 | Monthly summary, category spending, net flow | Dashboard, `/overview` | **Home** (summary), **Insights** (detail) | B |
| 29 | Spending trend, category trend, spending forecast | `/analytics` | **Insights › Spending** | B |
| 30 | Log out | Dashboard button | **Settings** | B |
| 31 | Settings / profile | missing | **Settings** (new) | C |
| 32 | Upcoming payments on Home | missing on Dashboard | **Home** | C |
| 33 | Per-Account balance, reserved, available on Home | missing on Dashboard | **Home** | C |
| 34 | Recent activity on Home | missing | **Home** (Expenses + Income) | C |
| 35 | Unified transaction history | missing | Activity "All" segment | D |
| 36 | Search and filters | missing | Activity | D |
| 37 | Per-currency totals on Home | missing, forbidden by Q10 as an aggregate | Home | D (decision D-02) |
| 38 | In-app account deletion | missing | Settings | D (store policy, see §6) |
| 39 | Change password while signed in | missing | Settings | E |

## 5. Wording that must stay consistent across tabs

Binding rules C1–C8 apply to every new label. In addition ([05 §6](05-ux-requirements.md#6-terminology)):

| Use | Not | Why |
|---|---|---|
| Balance | Total balance | C3 |
| Available to reserve | Available funds, available cash, safe to spend | C3 |
| Reserved for goals | Allocated, moved, transferred | C2 |
| Bills | Obligations, future obligations | users' vocabulary; the API name stays internal |
| Financial plan | Integrated planning, goals/planning | internal names must not reach the screen |
| Net (Income − Expenses) | Cash flow (alone) | not bank-reconciled |

## 6. Existing capabilities versus proposed work

* **Existing and reused as is:** items marked A above (12 of 39); 17 are class B, 4 class C, 4 class D, 2 class E.
* **Existing and reorganised or redesigned (no new backend):** items marked B.
* **New mobile presentation over existing endpoints:** items 31–34 (class C).
* **Needs backend work, none of it blocks the functional MVP:** items 35–38. Item 38 is the exception for **store release**: Apple requires apps that
  offer account creation to offer in-app account deletion
  ([Apple: offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app/)).
  Public sign-up is in the MVP (Q5), so this is a release gate, recorded as owner decision D-08.
* **Numbering:** this register has 39 rows (A–E counts above). [06 §2](06-frontend-implementation-plan.md#2-feature-gap-classification) names gaps C1–C5 and D1–D5; they are the rows 31–34 and 35–38 plus two sub-items of the class-B analytics rows (C5 side-by-side period comparison, D5 backend-computed change), listed separately because they need their own value/blocker analysis. Fact IDs F1–F10 in §1 are unrelated to implementation phases F0–F10 in 06.
* **Post-MVP (class E):** receipts list, change password, push notifications, export, widgets.
