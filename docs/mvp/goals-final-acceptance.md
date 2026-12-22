# VF-GOALS-FINAL: audit and owner acceptance

Date: 2026-12-22. Base: `main` at `46d0f69`. No backend, API, migration or financial-logic change.

## 1. Requirement matrix (audit result)

| Requirement | State | Where |
|---|---|---|
| Create a Goal: name, amount, date | implemented | `goal-create-screen.tsx` |
| Choose the Goal currency | **was missing, added** (EUR by default, 3 letters, fixed afterwards) | `goal-create-screen.tsx`, `goal-validation.ts` |
| Edit name, amount, date; currency read-only | implemented | `goal-edit-screen.tsx` |
| Status change and archive | implemented (Edit goal, Status) | `goal-edit-screen.tsx` |
| Delete only when allowed (409 for a Goal with history) | implemented | `goals-screen.tsx` |
| Lists: Current (active and completed, each labelled) and Archived | implemented | `goals-screen.tsx` |
| Target, saved, remaining, progress %, target date, status on the Goal | list complete; **detail lacked remaining and progress, added** | `goal-detail-screen.tsx` |
| Priority shown on the Goal | **was missing, added** (list and detail; backend `priority_rank`) | `goal-summary-view.ts` |
| Monthly estimate | implemented (plan section) | `goal-plan-section.tsx` |
| Tracked contribution / withdrawal | implemented | `goal-detail-screen.tsx` |
| Reserve from / release to an Account, allocation per Account | implemented; the release button now says "Release reservation" | `goal-detail-screen.tsx` |
| Currency-matched Accounts, reservable amount, floor warning | implemented | `goal-partitions.ts`, `goal-transaction-warning.ts` |
| Idempotency, double-submit guard, error mapping | implemented | `goal-transaction-attempts.ts`, `goal-transaction-errors.ts` |
| Priorities: order, save, stale list (409) | implemented (`PUT /goals/priorities`); **rows now numbered; rule list and previews are refreshed after a save (contract section 21), which was missing** | `goal-priorities-screen.tsx`, `financial-rule-invalidation.ts` |
| History of GoalTransaction (type, date, amount, Account) | implemented | `goal-detail-screen.tsx` |
| Rules linked to a Goal | **was missing on the Goal, added** ("Rules for this goal", read-only, opens the rule) | `goal-rules-section.tsx` |
| AUTO and CONFIRM, proposals, results | implemented (VF-020F, Inbox and Rules) | `financial-rules/` |
| Cache refresh after changes | implemented; see section 3 | `goal-cache.ts` |

Backend invariants (a reservation writes no ledger row and does not change the Account balance; a release is not Income; no
withdrawal above the selected partition; no automatic use of another partition) are already covered by
`services/api/tests/integration/core_flows/test_transfers_goals_journey.py` and the Goals integration tests. They were not re-run.

## 2. Not done, on purpose

- **Rule link inside history rows.** `GoalTransactionResponse` has no rule or execution field, so a rule-created row cannot be
  labelled without a backend contract change (owner decision needed).
- **Previews and proposals after a manual Goal transaction.** The approved table in `smart-goals-rules.md` section 21 does not
  invalidate them, and `goal-cache.test.mjs` pins that set, so it was left alone. A rule preview kept open while you add funds by
  hand can show older figures until it is reloaded.
- **A separate "Completed" list.** Current deliberately shows active and completed Goals, each with its status.

## 3. Cache rules used

Tracked transaction: Goals, this Goal's history, Goal Progress. Linked transaction: also Accounts. Priority save: the Goal list
is replaced by the response, then the rule list and previews are refreshed. Income, Expenses and Financial Overview are not touched.

## 4. Owner acceptance through Expo Go (not yet done)

Use test data, not real production accounts.

1. Create an Account of 2 000 EUR.
2. Create a Goal of 3 000 EUR (the currency field shows EUR). Check name, target and "Priority #1" on the card.
3. Open "Manage funds" and add 300 EUR as Tracked.
4. Reserve 500 EUR from the Account.
5. The Goal shows 800 EUR saved, Tracked 300, Reserved 500, the Account line, and Remaining 2 200 and Progress about 26.67% (both values come from the backend).
6. Accounts: balance 2 000, reserved 500, unallocated 1 500.
7. Withdraw from "Reserved in <Account>": the button reads "Release reservation". Release 100 EUR.
8. The Goal shows 700, reserved 400; the Account shows unallocated 1 600; the balance is still 2 000.
9. The history shows the opening/tracked contribution, the reservation and the release, each with its date and the Account.
10. Create a second Goal. Open Priorities, move it up, Save order. Reopen Goals: the new order and "Priority #" labels persist.
11. Open the Goal detail again: "Rules for this goal" lists any income rule that targets it, or says there is none.
12. Negative or zero amount, an amount above the reservable or partition amount, and a withdrawal from an empty partition are refused with a message and change nothing.
