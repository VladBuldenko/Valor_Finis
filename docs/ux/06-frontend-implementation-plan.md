# VF-UX-ARCHITECTURE-001 — 06 Frontend implementation plan

Finite, ordered plan to move the mobile app from the current hub-and-spoke Stack to the architecture in [01](01-information-architecture.md)–[05](05-ux-requirements.md).
**Nothing in this plan is started by this task.** Each phase is one task, one branch, one pull request; a phase starts only after its predecessor is merged
(repository rule: never stack branches). No phase changes a backend contract, a financial formula, a migration or a dependency unless it says so; the only
backend work named here is the optional class D list in §2.

## 1. Plan at a glance

| Phase | Branch (proposed) | Size | Theme | Depends on |
|---|---|---|---|---|
| F0 | `docs/VF-UX-F0-decisions-spikes` | S | Owner decisions D-01…D-10; navigation spikes S1…S6 | this PR merged |
| F1 | `feat/VF-UX-F1-navigation-shell` | L | Tabs, registered titles, Quick add, `expenses/new` split, route-manifest test | F0 |
| F2 | `feat/VF-UX-F2-primitives-cleanup` | L | UI primitives, formatters, duplicate headings and "Back to …" buttons removed | F1 |
| F3 | `feat/VF-UX-F3-settings-global` | S | Settings screen, Log out, Categories entry, Inbox bell | F2 |
| F4 | `feat/VF-UX-F4-home` | L | Home redesign | F3 |
| F5 | `feat/VF-UX-F5-activity` | M | Activity tab, list rows, detail actions | F2 |
| F6 | `feat/VF-UX-F6-accounts` | S | Accounts tab polish | F2 |
| F7 | `feat/VF-UX-F7-planning` | L | Planning hub, bills move, Goal wording, Financial plan screen | F2, F5 |
| F8 | `feat/VF-UX-F8-insights` | M | Insights tab | F2 |
| F9 | `feat/VF-UX-F9-forms` | L | Modal forms, unsaved-changes guard, validation, confirmations, success feedback | F4–F8 |
| F10 | `chore/VF-UX-F10-accessibility-device-acceptance` | M | Accessibility pass, journeys UX-01…20 on devices, redirect stubs removed, docs updated | F9 |

Order is fixed; F5, F6 and F8 may be done in any order after F2 (the table order is the recommendation), F3 before F4 (Log out must have a new home before the Dashboard
loses it), F7 after F5 (Planning reuses the list rows).

## 2. Feature gap classification

A existing and usable · B existing, needs UX redesign · C backend exists, mobile presentation missing · D needs backend · E optional post-MVP.
The per-capability classes are in [01 §4](01-information-architecture.md#4-capability-register-every-existing-mvp-capability-has-a-destination) (12 A, 17 B, 4 C, 4 D, 2 E).

### 2.1 Class C: mobile presentation only

| ID | Item | User value | Why needed | Reusable today | Minimum change | Blocks functional MVP? |
|---|---|---|---|---|---|---|
| C1 | Settings / profile screen | log out and reach Categories from one predictable place | Log out and Categories are single-entry on the Dashboard, which is being removed | `signOut()`, session e-mail, categories screens | new `settings.tsx` + header gear | **No**, but F4 must not remove Log out before it exists |
| C2 | Upcoming payments on Home | see what is due without opening Goals | brief requires it; 002C1 projection is hidden in Goals | `getUpcomingObligations`, `future-obligation-view` helpers | one Home section | No |
| C3 | Account balance, reserved and available on Home | answer "how much do I have / what is reserved" | Dashboard shows none of it | `getAccounts`, account presentation helpers | one Home section, per Account, no totals (Q10) | No (Accounts tab already shows balances) |
| C4 | Recent activity on Home | see what just happened | brief requires it | `getExpensesPage`, `getIncomePage` | compose two first pages in the view (Transfers omitted, stated) | No |
| C5 | Period comparison (side by side) | compare this month with the last | brief lists it | `income-expense-trend`, `spending-trend`, `category-trend` | presentation of two backend values; **no delta** | No |

### 2.2 Class D: needs backend work

| ID | Item | User value | Why needed | Reusable today | Minimum change | Blocks functional MVP? |
|---|---|---|---|---|---|---|
| D1 | Unified transaction history | one chronological list of everything | "All" in Activity; Home recent activity without gaps | three list endpoints, Account transaction history | read-only endpoint over existing tables (no new table, no ledger); cursor pagination | **No** (three segments work) |
| D2 | Search and filters | find an old expense or income | long lists, no way to find an item | `limit`/`offset` pagination | filter parameters (text, category, date range, account) on expense/income list endpoints | No; becomes a Beta usability risk with large lists |
| D3 | Per-currency totals on Home | one number per currency | Q10 forbids an aggregate across currencies; a per-currency total is not defined anywhere | per-Account figures | owner definition (D-02), then a read endpoint | No |
| D4 | In-app account deletion | required by store policy because sign-up exists | App Store rule for apps with account creation | none | authenticated delete endpoint that removes user data and the identity (needs privileged server-side access to the auth provider: security review) | **No for function; yes for store release** |
| D5 | Computed period change (percentage) | "spending is up 12 %" | nicer comparison | C5 data | backend-computed comparison fields (the app must not calculate) | No |

### 2.3 Class E and the rest

E: receipts list/manage (Q6), change password while signed in, push notifications, data export, home-screen widgets, automated mobile E2E (D-09), multi-currency reporting.
B items (redesign only) are delivered by phases F2–F9; A items are untouched.

## 3. Decisions requiring owner approval

Each has a recommended default. Phases F1–F10 assume the default unless the owner decides otherwise in F0.

| ID | Decision | Recommended default | Affects |
|---|---|---|---|
| D-01 | One Stack above the tabs (tab bar hidden on pushed screens) versus a Stack per tab with shared routes (tab bar always visible) | One Stack above the tabs ([03 §6](03-navigation-architecture.md#6-stacks-and-shared-detail-screens)) | F1, all |
| D-02 | Reopen Q10: add a per-currency total on Home | No; per-Account figures only | F4, D3 |
| D-03 | Quick add: persistent "+" button (Home, Activity, Accounts) versus a header button | Persistent "+" | F1 |
| D-04 | Home "Recent activity" from Expenses + Income (Transfers omitted) versus waiting for the unified feed (D1) | Compose now, say so on the card | F4 |
| D-05 | New wording for goal money: "Saved outside accounts" (today "Tracked"), "Set aside from {Account}", "Release back to {Account}" | Adopt, under rule C2 | F7 |
| D-06 | Period comparison: values side by side only, or a backend-computed change (D5) | Side by side only | F8 |
| D-07 | Dark mode: ship light only (`userInterfaceStyle: "light"`) or implement colour tokens for both | Light only for the MVP | F2 |
| D-08 | Account deletion before store submission (D4) | Plan the backend task before the first store build | release |
| D-09 | Adopt an automated device test tool (for example Maestro flows) after F10 | Yes, after functional completeness per CLAUDE.md | after F10 |
| D-10 | Settings content: e-mail, Categories, Log out (no confirmation), app version; privacy-policy and terms links if they exist | As listed | F3 |

## 4. Phases

Every phase ends with: `tsc --noEmit`, `expo lint`, the mobile unit suite, the `mf3-screen-coverage` test, `node tools/ux/validate-ux-architecture.mjs`, and a recorded manual
pass of the affected journeys on one physical device. These are listed once here and not repeated per phase. No phase edits `services/api`.

### F0 Decisions and spikes
**Scope.** Record owner decisions D-01…D-10 in `docs/ux/` (an amendment table, same style as `mvp-decision-record.md`). Run spikes S1…S6 ([03 §15](03-navigation-architecture.md#15-spikes-must-be-settled-in-f1-on-a-device-before-the-plan-proceeds)) on a **throwaway branch that is never merged**; record the result of each (pass, or the chosen fallback) in 03.
**Dependencies.** This documentation PR merged; one physical iPhone and one Android device.
**Screens affected.** None in the product.
**Acceptance criteria.** All ten decisions have an owner answer or an explicit "default accepted"; each spike has a recorded outcome on a device; the route mapping in 03 §11 is updated if S1 failed.
**Testing.** Manual only; the validator still passes.
**Stopping condition.** The decision table has no open row and every spike is closed. Do not start F1 before that.

### F1 Navigation shell
**Scope.** `(tabs)` layout with Home (existing Dashboard, unchanged), Activity (segmented control hosting the existing Expenses, Income and Transfers screens), Accounts (existing list), Planning (hub of rows to existing routes), Insights (segmented control hosting Analytics and Overview); register a user-facing title for **every** `(app)` route; split the inline Expense form into `/expenses/new`; `quick-add` sheet with four rows; temporary redirect stubs for `/expenses`, `/income`, `/transfers`, `/analytics`, `/overview`; `navigation-intent` skips form paths; `route-manifest.test.ts`; update `mf3-screen-checklist.md` in the same commit.
**Dependencies.** F0.
**Screens affected.** `(app)/_layout.tsx`, new `(tabs)/*`, `quick-add`, `expenses/new`, `expenses/index`, `income/index`, `transfers/index`, `analytics/index`, `overview/index`, `accounts/index` (move), Dashboard (move).
**Acceptance criteria.** All 48 existing routes remain reachable or redirect; no title shows a path or `[id]`; Back from a pushed screen returns to the same tab and scroll offset; Android back from a non-Home tab goes to Home; Quick add opens each of the four destinations and Back from them returns to the originating tab; all existing unit tests pass with only path assertions updated ([03 §14](03-navigation-architecture.md#14-compatibility-tests-documents-links)).
**Testing.** U: intent sanitiser for form paths, tab/segment parameter parsing; S: route-manifest, mf3 coverage (clearly "registration only"); M: UX-20 and the Quick add flows on both platforms.
**Stopping condition.** The tab shell is merged with the old Dashboard still working. No visual redesign in this phase.

### F2 Design primitives and header cleanup
**Scope.** `src/ui/` primitives: `ScreenContainer` (safe-area insets, replaces the deprecated `SafeAreaView`), `Section`, `Card`, `ListRow`, `Button` (primary/secondary/tertiary/destructive), `MoneyText`, `DateText`, `StatusBadge`, `SegmentedControl`, `EmptyState`, `Skeleton`, `Snackbar`, `ConfirmDialog`, `FormField`; string-based money and date formatters ([05 §4](05-ux-requirements.md#4-monetary-values-and-dates)); colour/spacing/type tokens with a contrast table; apply D-07; mechanically remove the 23 duplicate in-body titles and the 11 "Back to …" buttons without changing layout or logic.
**Dependencies.** F1.
**Screens affected.** All 47 screens (titles/back buttons only); primitives are not yet adopted elsewhere.
**Acceptance criteria.** No screen repeats its header title; no "Back to …" button remains; formatters pass the data set in 05 §4; every token pair meets the contrast rule; the safe-area deprecation warning is gone; existing screen tests pass.
**Testing.** U: formatter and token tests (including `0.10`, `-0.01`, very long values); S: no `Back to` strings (registration-level); M: header cleanliness pass on both platforms.
**Stopping condition.** Primitives merged and documented; **no screen is redesigned yet**.

### F3 Settings and global entries
**Scope.** `settings.tsx` (D-10), Log out moved there, Categories entry from Settings and from category pickers, Inbox bell with the C7 indicator in the Home and Planning headers, Settings gear in the Home header.
**Dependencies.** F2.
**Screens affected.** Settings (new), Categories (entry only), Dashboard/Home header, Planning header, Inbox (entry only).
**Acceptance criteria.** Log out works from Settings and ends the session exactly as before (`signOut`); the Dashboard still works; the Inbox indicator keeps its three states and shows no number; user e-mail displayed.
**Testing.** U: indicator presentation (existing) and a settings view-model; I: none; M: UX-18.
**Stopping condition.** Settings and bell merged; the Dashboard's own Log out button is **not** removed until F4.

### F4 Home redesign
**Scope.** Home per [05 Home specification](05-ux-requirements.md#home-specification-referenced-above): Accounts, This month, Upcoming payments, Budgets, Goals, Recent activity, empty state for a new user, independent loading/error/Retry per section; remove the 11-button grid, the "Financial Overview" button and the Log out button.
**Dependencies.** F3.
**Screens affected.** Home only (plus entry rows into existing screens).
**Acceptance criteria.** The seven questions in the brief are answerable on Home; nothing is summed across currencies; no figure is computed on the device; a failed section does not hide the others; a new user sees one welcome card with one primary action; every section drill-down reaches the correct screen; `inbox-indicator.test.ts` re-pointed to the bell.
**Testing.** U: section view-models, per-currency grouping, recent-activity ordering by the records' own dates; I: none; M: UX-02, UX-03, UX-04, UX-16 on a small and a large phone, large text.
**Stopping condition.** Home merged. Do not touch other tabs.

### F5 Activity
**Scope.** Activity tab built from extracted list bodies (Expenses, Income, Transfers) with `ListRow`, month grouping headers, whole-row targets, per-row overflow replaced by detail actions, empty states, pagination footer (existing), Scan receipt in the header; expense and income detail screens given consistent titles and a single primary action each; delete confirmations naming the consequence.
**Dependencies.** F2.
**Screens affected.** Activity, `expenses/[id]`, `income/[id]/edit`, `transfers` content, `receipts/*` titles.
**Acceptance criteria.** Segment and scroll position survive a push/pop and a tab switch; paging works per segment; Post/Delete transfer keep their behaviour; deleting a bill-linked expense shows the written remedy; UX-05 passes.
**Testing.** U: list view-models, pagination (existing `paged-list`); I: existing expense/income/transfer suites unchanged; M: UX-03…UX-07, UX-20.
**Stopping condition.** Activity merged; "All" and search are **not** built (D1, D2).

### F6 Accounts
**Scope.** Accounts tab list (balance, reserved, available to reserve per Account, grouped by currency, archived collapsed), Account detail hierarchy (balance block, history, one primary action "Add adjustment", overflow for archive/delete), add/edit as modal.
**Dependencies.** F2.
**Screens affected.** Accounts tab, `accounts/[id]`, `accounts/new`, `accounts/[id]/edit`.
**Acceptance criteria.** No total across Accounts; C2/C3 wording; floor and holds fields (VF-020F2) still shown where present; UX-02 and UX-06 pass.
**Testing.** U: account presentation (existing); M: UX-02, UX-06.
**Stopping condition.** Accounts merged.

### F7 Planning
**Scope.** Planning hub (Budgets, Goals, Bills, Financial plan, Rules with one-line status each, Inbox bell); MOVE the bills routes to `/bills/*` and `goals/planning` to `/financial-plan` with the occurrence identity in the path; remove the bills card and plan button from Goals; Goal screens: wording per D-05, goal money shown as two parts, one question "Where is this money?"; Goal cards lose per-card buttons; Financial plan screen: three-line summary first, next 3 months, "All 12 months" expandable, explanations collapsed (binding copy stays visible); Budgets list/form hierarchy; Rules list entry.
**Dependencies.** F2, F5.
**Screens affected.** Planning hub, Budgets (3), Goals (6), Bills (5), Financial plan, Rules (entry only).
**Acceptance criteria.** `/goals` contains no bills UI; every old bills path redirects or is updated; UX-08…UX-14 pass; wording matches C1/C2/C8; decision-relevant plan number visible without scrolling; no money calculated on the device; updated tests (`future-obligation-*`, `planning-wiring`, `goal-savings-overview-section`) pass.
**Testing.** U: updated view-models and wiring assertions, plan summary selection (by `remainder_direction`, no arithmetic); I: existing goals, links, planning suites unchanged (backend not touched); M: UX-08…UX-14.
**Stopping condition.** Planning merged. Rules editor internals are not redesigned.

### F8 Insights
**Scope.** Insights tab: Overview and Spending segments built from the existing screens, "This month vs last month" side by side (C5, D-06), budget performance and goal progress sections reusing `budget-status` and `goal-progress`; honest labels ([05 §6](05-ux-requirements.md#6-terminology)).
**Dependencies.** F2.
**Screens affected.** Insights; `analytics` and `overview` become redirect stubs.
**Acceptance criteria.** Home "This month" equals the Insights figure for the same month; incomplete-data notice preserved; no delta computed; UX-15 passes.
**Testing.** U: analytics presentation (existing) plus the comparison view-model; M: UX-15.
**Stopping condition.** Insights merged.

### F9 Forms, guards and feedback
**Scope.** All create/edit forms as modals with Cancel + sticky primary action; `useUnsavedChangesGuard`; inline validation with focus to the first error; decimal keypad and separator handling; destructive confirmations wording; success snackbar with screen-reader announcement; per-form idempotency audit (UX-17).
**Dependencies.** F4–F8.
**Screens affected.** Every `*/new` and `*/edit` screen, the rule editor, `receipts/[id]`.
**Acceptance criteria.** Dirty form + Back/swipe/hardware back asks to discard; a clean form closes silently; no duplicate record from a double tap in any form; validation messages appear under fields; UX-17 and UX-20 pass.
**Testing.** U: dirty-state, separator normalisation, validation; I: existing replay/conflict suites; S: `keyboard-tap-forms`; M: UX-05, UX-17, UX-20.
**Stopping condition.** Forms merged.

### F10 Accessibility, device acceptance and cleanup
**Scope.** Accessibility pass (labels, roles, large text, contrast, targets) on all hubs and the 20 journeys; run UX-01…UX-20 on one iPhone and one Android; delete the redirect stubs and update `mf3-screen-checklist.md`, `screen-state-and-design-requirements.md` and the QA documents; record results in `docs/mvp/qa-device-acceptance-template.md` form.
**Dependencies.** F9.
**Screens affected.** All; no new features.
**Acceptance criteria.** Every journey has a recorded device result; no open accessibility defect of severity "blocker"; old URLs resolve to `+not-found`; documentation matches the code.
**Testing.** M for all 20 journeys; U/I suites green; E proposal documented (D-09).
**Stopping condition.** Acceptance recorded and the stubs removed. **Stop; the next work item is the owner's release decision, not another UX phase.**

## 5. Navigation and delivery risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | `(tabs)/accounts.tsx` next to `accounts/[id]` may not resolve as expected | spike S1; fallback in 03 |
| R2 | Tab bar hidden on pushed screens departs from Apple guidance | explicit decision D-01; alternative documented |
| R3 | `formSheet` behaviour on Android in `react-native-screens` 4.30 | spike S2; transparent-modal fallback |
| R4 | Test churn from path assertions (about 11 test files) | update in the same commit as each move; list in 03 §14 |
| R5 | A restored empty form after session expiry loses input and confuses | intent skips form paths (F1) |
| R6 | Occurrence identity in the query string is dropped by the intent sanitiser | move to path segments (F7) |
| R7 | "+" button overlapping content, keyboard or large text | spike S3, bottom padding on lists |
| R8 | Hidden-mounted segment lists increase memory | only three lists; revisit if profiling shows a problem |
| R9 | Dark mode undefined (`userInterfaceStyle: "automatic"`, no scheme handling) | D-07 |
| R10 | Store policy requires in-app account deletion | D-08 and class D4 |
| R11 | Home sends several requests at once | each section loads independently; reuse existing query keys; measure against the BR-9 budgets in `mvp-readiness-gates.md` |
| R12 | Rule evaluation triggers (foreground, Inbox open, refresh, after income save) must not be lost when entry points move | M10 triggers live in `RulesEvaluationHost` and the Inbox screen, not in the Dashboard; verify in F3 |
| R13 | Expo Go cannot open `valorfinis://`, so UX-01 and UX-19 need a development or standalone build | blocked until EAS prerequisites (owner steps) are met; use the documented simulator delivery meanwhile |

## 6. Explicitly out of scope

Backend changes (class D) · visual identity (logo, brand colours, illustration) · push notifications · receipts list · bank connections · web client · any change to
financial formulas, contracts or migrations · EAS builds and store submission.
