import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { month, plan } from "./planning-fixtures.test-support.ts";
import {
  OBLIGATION_ROW_LIMIT,
  goalViews,
  historyAdjustmentNote,
  historyRows,
  isPlanEmpty,
  limitationNotices,
  monthLabel,
  monthViews,
  obligationViews,
  planningHeadline,
} from "./planning-view.ts";
import type { IntegratedPlanning } from "./planning.types.ts";

const unavailable = (): IntegratedPlanning =>
  plan({
    status: "insufficient_data",
    history: { ...plan().history, months_used: 0, average_monthly_income: null, average_recorded_expenses: null, average_identified_linked_expenses: null, average_adjusted_expenses: null, average_recorded_net_flow: null, average_adjusted_net_flow: null, identified_linked_expense_count: 0 },
    months: Array.from({ length: 12 }, (_, index) => month(index, { projected_remainder: null, remainder_direction: null })),
  });

describe("monthLabel", () => {
  it("reads the month from the date string", () => {
    assert.equal(monthLabel("2026-12-01"), "Dec 2026");
    assert.equal(monthLabel("2027-01-01"), "Jan 2027");
    assert.equal(monthLabel("nonsense"), "nonsense");
  });
});

describe("historical overview", () => {
  it("shows the recorded figures beside the adjusted base, exactly as the backend sent them", () => {
    assert.deepEqual(historyRows(plan()), [
      { label: "Average income", value: "3000.00 EUR" },
      { label: "Average recorded expenses", value: "2000.00 EUR" },
      { label: "Of which paid bills you linked", value: "800.00 EUR" },
      { label: "Average ordinary expenses", value: "1200.00 EUR" },
      { label: "Average result as recorded", value: "1000.00 EUR" },
      { label: "Average result without linked bills", value: "1800.00 EUR" },
    ]);
  });

  it("has no rows, and says so in the headline, when the history is not usable", () => {
    assert.deepEqual(historyRows(unavailable()), []);
    assert.match(planningHeadline(unavailable()), /not enough recorded history/);
    assert.equal(historyAdjustmentNote(unavailable()), null);
  });

  it("explains how many linked expenses were taken out, or that none were", () => {
    assert.match(historyAdjustmentNote(plan()) ?? "", /^3 linked expenses were taken out/);
    assert.match(historyAdjustmentNote(plan({ history: { ...plan().history, identified_linked_expense_count: 1 } })) ?? "", /^1 linked expense was taken out/);
    assert.match(historyAdjustmentNote(plan({ history: { ...plan().history, identified_linked_expense_count: 0 } })) ?? "", /nothing was taken out/);
  });
});

describe("monthly plan", () => {
  it("shows a surplus, labels the current month and keeps the month order", () => {
    const views = monthViews(plan());

    assert.equal(views.length, 12);
    assert.equal(views[0].label, "Nov 2026");
    assert.equal(views[0].isCurrent, true);
    assert.equal(views[1].remainderLabel, "Expected remainder");
    assert.equal(views[1].remainderValue, "400.00 EUR");
    assert.equal(views[1].tone, "surplus");
    assert.ok(views[0].details.includes("This month is not over yet, so this is not an exact forecast."));
    assert.ok(views[1].details.includes("Savings for Goals: 600.00 EUR"));
  });

  it("shows a deficit as a shortfall without a minus sign", () => {
    const [first] = monthViews(plan({ months: [month(0, { projected_remainder: "-400.00", remainder_direction: "shortfall" })] }));

    assert.equal(first.remainderLabel, "Expected shortfall");
    assert.equal(first.remainderValue, "400.00 EUR");
    assert.equal(first.tone, "shortfall");
  });

  it("shows an unavailable remainder as Not available, never as zero", () => {
    const [first] = monthViews(unavailable());

    assert.equal(first.remainderValue, "Not available");
    assert.equal(first.tone, "unavailable");
  });

  it("shows a zero remainder as equal", () => {
    const [first] = monthViews(plan({ months: [month(0, { projected_remainder: "0.00", remainder_direction: "equal" })] }));

    assert.equal(first.remainderValue, "0.00 EUR");
    assert.equal(first.tone, "equal");
  });
});

describe("goals breakdown", () => {
  it("shows the priority, the remaining amount, the monthly need and the target date", () => {
    assert.deepEqual(goalViews(plan()), [
      {
        key: "g1",
        name: "Fund",
        priority: "Priority #1",
        lines: ["Still needed: 3600.00 EUR", "Savings needed: 600.00 EUR a month, 6 instalments", "Target date: 2027-04-30"],
      },
    ]);
  });
});

describe("upcoming bills", () => {
  it("lists a bill with its date, amount and whether it is counted", () => {
    const { rows } = obligationViews(plan());

    assert.equal(rows[0].name, "Rent");
    assert.equal(rows[0].when, "2026-11-28");
    assert.equal(rows[0].amount, "800.00 EUR");
    assert.equal(rows[0].status, "Counted in the plan");
  });

  it("says a linked bill is not counted again, with the expense date", () => {
    const linked = month(0, {
      occurrences: [{ ...month(0).occurrences[0], linked_expense_id: "e1", linked_expense_date: "2026-11-10", counted_in_forecast: false }],
    });

    assert.equal(obligationViews(plan({ months: [linked] })).rows[0].status, "Already linked to an expense recorded on 2026-11-10, not counted again");
  });

  it("marks another currency as not counted", () => {
    const usd = month(0, { occurrences: [{ ...month(0).occurrences[0], currency: "USD", counted_in_forecast: false }] });

    assert.equal(obligationViews(plan({ months: [usd] })).rows[0].status, "Another currency, not counted");
  });

  it("caps the list and reports how many more there are", () => {
    const { rows, hiddenCount } = obligationViews(plan());

    assert.equal(rows.length, OBLIGATION_ROW_LIMIT);
    assert.equal(hiddenCount, 0);
    assert.equal(obligationViews(plan({ months: [...plan().months, ...plan().months] })).hiddenCount, 12);
  });
});

describe("limits of the plan", () => {
  it("has a sentence for every code, with the backend's counts", () => {
    const codes = [
      "unresolved_currency_data", "fewer_than_two_active_months", "months_without_activity_excluded",
      "unlinked_historical_obligations", "linked_to_archived_obligations", "linked_other_currency_not_adjusted",
      "other_currency_obligations_excluded", "other_currency_goals_excluded", "goals_without_target_date",
      "goals_with_passed_target_date", "current_month_incomplete", "budgets_not_modelled", "smart_rules_not_modelled",
    ] as const;
    const full = plan({
      limitations: [...codes],
      history: { ...plan().history, unlinked_historical_occurrence_count: 3 },
      excluded_obligation_currencies: ["USD", "GBP"],
      goal_exclusions: { ...plan().goal_exclusions, no_target_date: 2, target_date_passed: 1, other_currency: 1, other_currencies: ["USD"] },
    });
    const notices = limitationNotices(full);

    assert.equal(notices.length, codes.length);
    assert.equal(new Set(notices).size, codes.length, "no two codes share a sentence");
    assert.match(notices[3], /^3 scheduled bills in those months have no linked expense\./);
    assert.match(notices[3], /count it twice/);
    assert.match(notices[6], /USD, GBP/);
    assert.match(notices[8], /^2 Goals have no target date/);
    assert.match(notices[9], /^1 Goal has a target date that has passed/);
  });

  it("uses the singular for one unlinked bill", () => {
    const [notice] = limitationNotices(plan({ limitations: ["unlinked_historical_obligations"], history: { ...plan().history, unlinked_historical_occurrence_count: 1 } }));

    assert.match(notice, /^1 scheduled bill in those months has no linked expense\. If you paid it,/);
  });
});

describe("an empty plan", () => {
  it("is recognised only when there is no history, Goal or bill", () => {
    const empty = plan({ ...unavailable(), planned_goals: [], active_obligation_count: 0 });

    assert.equal(isPlanEmpty(empty), true);
    assert.equal(isPlanEmpty(plan()), false);
    assert.equal(isPlanEmpty(plan({ ...empty, active_obligation_count: 1 })), false);
    assert.equal(isPlanEmpty(plan({ ...empty, goal_exclusions: { ...empty.goal_exclusions, no_target_date: 1 } })), false);
  });
});
