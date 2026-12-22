// VF-GOALS-PLANNING-002C3: mirrors backend IntegratedPlanningResponse
// (services/api/app/modules/goals/goal_integrated_planning_schemas.py), the read-only,
// advisory plan from GET /api/v1/goals/integrated-planning. Every amount is the backend's
// decimal string and every date its ISO date: the app never adds, subtracts, rounds or
// compares money for the plan, it only shows what the backend returned. The status,
// direction and limitation codes decide every sentence. Nothing here is stored, scheduled,
// paid or reserved.
import type { GoalHistoryDifferenceDirection, GoalSavingsExclusions, GoalSavingsPlannedGoal } from "../goals/goal.types";

export type IntegratedPlanningStatus = "comparable" | "insufficient_data";

export type IntegratedPlanningLimitation =
  | "unresolved_currency_data"
  | "fewer_than_two_active_months"
  | "months_without_activity_excluded"
  | "unlinked_historical_obligations"
  | "linked_to_archived_obligations"
  | "linked_other_currency_not_adjusted"
  | "other_currency_obligations_excluded"
  | "other_currency_goals_excluded"
  | "goals_without_target_date"
  | "goals_with_passed_target_date"
  | "current_month_incomplete"
  | "budgets_not_modelled"
  | "smart_rules_not_modelled";

export type IntegratedHistoryMonth = {
  period_start: string;
  period_end: string;
  income_total: string;
  recorded_expense_total: string;
  identified_linked_expense_total: string;
  adjusted_expense_total: string;
  recorded_net_flow: string;
  adjusted_net_flow: string;
  income_count: number;
  expense_count: number;
  linked_expense_count: number;
  unresolved_income_count: number;
  unresolved_expense_count: number;
  has_activity: boolean;
  included_in_average: boolean;
};

export type IntegratedHistory = {
  analysis_period_start: string;
  analysis_period_end: string;
  months: IntegratedHistoryMonth[];
  months_used: number;
  average_monthly_income: string | null;
  average_recorded_expenses: string | null;
  average_identified_linked_expenses: string | null;
  average_adjusted_expenses: string | null;
  average_recorded_net_flow: string | null;
  average_adjusted_net_flow: string | null;
  identified_linked_expense_count: number;
  unlinked_historical_occurrence_count: number;
  linked_other_currency_count: number;
  linked_archived_obligation_count: number;
};

export type IntegratedOccurrence = {
  obligation_id: string;
  name: string;
  schedule: "one_time" | "monthly";
  due_date: string;
  amount: string;
  currency: string;
  linked_expense_id: string | null;
  linked_expense_date: string | null;
  counted_in_forecast: boolean;
};

export type IntegratedPlanningMonth = {
  period_start: string;
  period_end: string;
  is_current_incomplete_month: boolean;
  scheduled_obligations_total: string;
  linked_obligations_total: string;
  remaining_obligations_total: string;
  goal_contributions_total: string;
  planned_goal_count: number;
  projected_remainder: string | null;
  remainder_direction: GoalHistoryDifferenceDirection | null;
  occurrences: IntegratedOccurrence[];
};

export type IntegratedPlanning = {
  as_of: string;
  base_currency: string;
  horizon_months: number;
  status: IntegratedPlanningStatus;
  limitations: IntegratedPlanningLimitation[];
  history: IntegratedHistory;
  months: IntegratedPlanningMonth[];
  planned_goals: GoalSavingsPlannedGoal[];
  goal_exclusions: GoalSavingsExclusions;
  is_goal_total_complete: boolean;
  active_obligation_count: number;
  excluded_obligation_currencies: string[];
  is_obligation_total_complete: boolean;
};
