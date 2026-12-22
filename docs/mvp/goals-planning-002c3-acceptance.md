# VF-GOALS-PLANNING-002C3: integrated financial planning

Date: 2026-12-22. Base: `main` at `90071a5`. No migration, no new table, no change to any existing endpoint contract.

## 1. What was built

- **Backend:** `GET /api/v1/goals/integrated-planning`. Contract, formulas and invariants: `docs/api-contract.md`, section
  "Integrated financial planning". It reuses the Goal history summary (002A), the Goal savings overview (002B) and the Upcoming
  Bills projection (002C1), and reads explicit Expense-to-obligation links (002C2). No second calculation engine.
- **Mobile:** one screen, "Financial planning", opened from the Goals screen. Route `(app)/goals/planning.tsx`, source
  `features/planning/`. Every figure and every choice of sentence comes from the backend; the app contains no formula.
- **Cache:** the plan query is `["goals", userId, "integrated-planning"]`. It refreshes after Income and Expense changes, Goal and
  saving changes (the Goals prefix), priority saves, bill create/edit/archive, link create/delete.
  A base-currency change has no API or screen at all today, so there is nothing to wire; the plan reads the base currency on every request.

## 2. The rule that prevents double counting

Past bill payments are already inside the recorded Expenses, so the bills cannot simply be subtracted again. Only an Expense the
user **explicitly linked** to a bill occurrence is taken out of the history, once, by its own `expense_date`, and only in the base
currency. An unlinked payment stays in the ordinary expenses and the screen says so ("Limits of this plan"). A name, date or amount
that looks the same is never treated as a link. A link is the user's statement, not a verified bank payment.

Scenario A (the one to check by hand): income 3 000, ordinary expenses 1 200, linked rent 800, recorded net 1 000.
Adjusted average result 1 800, rent 800, Goal savings 600, expected remainder 400.

## 3. Decisions the task left open

| Case | Behaviour |
|---|---|
| Payment made early or late | Counted in the month of its own `expense_date`. A link to a November occurrence recorded in the current month does not leave the completed history. |
| Occurrence already linked to an Expense | Listed, not forecast again (`counted_in_forecast: false`). |
| Archived bill | Never forecast. Its linked past payments still leave the ordinary base and are counted in `linked_archived_obligation_count`, with a limitation. |
| One-time bill | Occurs once in the window. A linked past payment leaves the base and does not recur. |
| Linked Expense in another currency | Stays in the base, nothing converted, limitation `linked_other_currency_not_adjusted`. |
| Bill or Goal in another currency | Left out of the totals, listed, `is_*_total_complete` false. |
| Unusable history | `projected_remainder` is `null` (shown as "Not available"), never zero. |
| Current month | Flagged as not complete. Only occurrences on or after today are forecast in it. |
| Budgets, future Smart Rules | Not modelled, stated as always-present limitations. Reservations are not subtracted again: a Goal's remaining amount already contains them. |

## 4. Verification

| Check | Result |
|---|---|
| Calculator unit tests | 22 passed (`tests/unit/goals/test_goal_integrated_planning_calculator.py`) |
| Router integration tests on a controlled local database | 15 passed (`tests/integration/goals/test_goal_integrated_planning_router.py`): scenarios A, B, C, early and late payments, link removed, archived, one-time, other currency, goal without a date, no data, user isolation, no authentication, no row change after GET |
| Neighbouring backend tests | goals, future obligations, links, savings overview: 545 passed together with the above |
| Mobile | unit suite, `tsc --noEmit` and `expo lint`: see the PR report |
| CI, production, staging | not run, not touched |

## 5. Owner acceptance through Expo Go (not yet done)

Use test data, not real accounts. The backend must be this branch's code: the screen needs the new endpoint.

1. Create a monthly bill "Rent", 800 EUR, with its first date in the past.
2. Record income 3 000 and, for each of the last three completed months, an expense of 1 200 EUR "Groceries" and an
   expense of 800 EUR "Rent".
3. Create a Goal of 3 600 EUR with a target date about six months ahead (priority #1).
4. Open Goals, then "Financial planning" **before linking anything**. Expect the average result as recorded 1 000, and in "Limits of this plan"
   "3 scheduled bills in those months have no linked expense…". The expected remainder next month is a **shortfall** (400).
5. In Bills, open each of the three past Rent dates and link the matching 800 EUR expense.
6. Return to "Financial planning" (pull to refresh if needed). Expect "Of which paid bills you linked" 800, "Average result without
   linked bills" 1 800, Goal savings 600, bills 800, **expected remainder 400**, and the unlinked-bills limitation gone.
7. Link next month's Rent occurrence to an expense recorded earlier: it moves to "Already linked to an expense… not counted again".
8. Remove one link: the history figure and the limitation return, the expense itself is unchanged.
9. A new user with no data sees the empty state, not zeros. A Goal without a date appears in the limits, not as "0 needed".
10. Change a Goal's priority: the Goals section reorders.

### Running it locally

Backend (a disposable database, never production):

```bash
cd services/api
export DATABASE_URL=postgresql://postgres@127.0.0.1:5432/valor_acceptance AUTH_MODE=supabase
alembic upgrade head
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`AUTH_MODE=supabase` needs the local Auth stack in `tools/local-auth` (see its README), as in `local-acceptance-002.md`. Mobile:
set `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the local stack (a phone needs
the Mac's LAN address, not 127.0.0.1), then `npx expo start` in `apps/mobile` and open it in Expo Go.
