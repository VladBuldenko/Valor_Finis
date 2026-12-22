import type { IntegratedPlanning, IntegratedPlanningMonth } from "./planning.types.ts";

// A comparable plan in the shape the backend returns (scenario A of the task: income 3000,
// ordinary 1200, linked rent 800, Goal savings 600, so December has a 400.00 remainder).
export function month(index: number, over: Partial<IntegratedPlanningMonth> = {}): IntegratedPlanningMonth {
  const start = new Date(Date.UTC(2026, 10 + index, 1));
  const iso = start.toISOString().slice(0, 10);

  return {
    period_start: iso,
    period_end: iso,
    is_current_incomplete_month: index === 0,
    scheduled_obligations_total: "800.00",
    linked_obligations_total: "0.00",
    remaining_obligations_total: "800.00",
    goal_contributions_total: "600.00",
    planned_goal_count: 1,
    projected_remainder: "400.00",
    remainder_direction: "surplus",
    occurrences: [
      {
        obligation_id: "rent",
        name: "Rent",
        schedule: "monthly",
        due_date: `${iso.slice(0, 8)}28`,
        amount: "800.00",
        currency: "EUR",
        linked_expense_id: null,
        linked_expense_date: null,
        counted_in_forecast: true,
      },
    ],
    ...over,
  };
}

export function plan(over: Partial<IntegratedPlanning> = {}): IntegratedPlanning {
  return {
    as_of: "2026-11-16",
    base_currency: "EUR",
    horizon_months: 12,
    status: "comparable",
    limitations: ["current_month_incomplete", "budgets_not_modelled", "smart_rules_not_modelled"],
    history: {
      analysis_period_start: "2026-08-01",
      analysis_period_end: "2026-10-31",
      months: [],
      months_used: 3,
      average_monthly_income: "3000.00",
      average_recorded_expenses: "2000.00",
      average_identified_linked_expenses: "800.00",
      average_adjusted_expenses: "1200.00",
      average_recorded_net_flow: "1000.00",
      average_adjusted_net_flow: "1800.00",
      identified_linked_expense_count: 3,
      unlinked_historical_occurrence_count: 0,
      linked_other_currency_count: 0,
      linked_archived_obligation_count: 0,
    },
    months: Array.from({ length: 12 }, (_, index) => month(index)),
    planned_goals: [
      {
        goal_id: "g1",
        name: "Fund",
        priority_rank: 1,
        target_date: "2027-04-30",
        remaining_amount: "3600.00",
        installment_count: 6,
        required_per_installment: "600.00",
        first_installment_date: "2026-11-16",
        last_installment_date: "2027-04-01",
        continues_after_window: false,
      },
    ],
    goal_exclusions: { archived: 0, completed: 0, already_funded: 0, no_target_date: 0, target_date_passed: 0, other_currency: 0, other_currencies: [] },
    is_goal_total_complete: true,
    active_obligation_count: 1,
    excluded_obligation_currencies: [],
    is_obligation_total_complete: true,
    ...over,
  };
}
