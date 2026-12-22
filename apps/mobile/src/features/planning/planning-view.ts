// VF-GOALS-PLANNING-002C3: wording for the Financial planning screen. Pure and
// Node-testable. Every amount, count and status here is the backend's own answer from
// GET /goals/integrated-planning: nothing is added, subtracted, rounded or compared as
// money on the device. The sign of a remainder is read from the backend's
// remainder_direction (a leading "-" is only dropped for display), and counts are
// integers the backend sent or array lengths.
import type {
  IntegratedOccurrence,
  IntegratedPlanning,
  IntegratedPlanningLimitation,
  IntegratedPlanningMonth,
} from "./planning.types.ts";

export const PLANNING_TITLE = "Financial planning";

export const PLANNING_INTRO =
  "Your recorded income and expenses, your upcoming bills and the savings your Goals need, in one monthly plan. It is advisory: nothing here is scheduled, paid or set aside.";

export const PLANNING_LINK_NOTE =
  "A link between an expense and a bill is your own statement that the expense paid it. It is not a verified bank payment.";

export const PLANNING_DISCLAIMER =
  "This is based on recorded past activity and the bills and Goals you entered. It is not a promise of the money you will have left.";

export const PLANNING_EMPTY =
  "Nothing to plan yet. Add income and expenses, bills with due dates and Goals with target dates, and the plan appears here.";

export const OBLIGATION_ROW_LIMIT = 12;

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type PlanningRow = { label: string; value: string };

const money = (amount: string, currency: string): string => `${amount} ${currency}`;
const withoutSign = (amount: string): string => amount.replace(/^-/, "");
const plural = (count: number, singular: string, pluralForm: string): string => (count === 1 ? singular : pluralForm);

// "2026-12-01" -> "Dec 2026", read from the string so the device time zone cannot move it.
export function monthLabel(isoDate: string): string {
  const [year, month] = isoDate.split("-");
  const name = MONTH_NAMES[Number(month) - 1];

  return name === undefined ? isoDate : `${name} ${year}`;
}

// The one sentence at the top: whether a forecast exists.
export function planningHeadline(plan: IntegratedPlanning): string {
  return plan.status === "comparable"
    ? `Based on your last ${plan.history.months_used} completed ${plan.history.months_used === 1 ? "month" : "months"}.`
    : "There is not enough recorded history for a forecast yet. The bills and Goal savings below are still shown.";
}

// True when there is nothing at all to show: no usable history, no Goal, no bill.
export function isPlanEmpty(plan: IntegratedPlanning): boolean {
  const { no_target_date, target_date_passed, other_currency } = plan.goal_exclusions;

  return (
    plan.status === "insufficient_data" &&
    plan.history.months.every((month) => month.income_count === 0 && month.expense_count === 0) &&
    plan.planned_goals.length === 0 &&
    no_target_date + target_date_passed + other_currency === 0 &&
    plan.active_obligation_count === 0
  );
}

// Historical overview: recorded figures beside the adjusted base. Only when usable.
export function historyRows(plan: IntegratedPlanning): PlanningRow[] {
  const { history, base_currency: currency } = plan;

  if (
    history.average_monthly_income === null ||
    history.average_recorded_expenses === null ||
    history.average_identified_linked_expenses === null ||
    history.average_adjusted_expenses === null ||
    history.average_recorded_net_flow === null ||
    history.average_adjusted_net_flow === null
  ) {
    return [];
  }

  return [
    { label: "Average income", value: money(history.average_monthly_income, currency) },
    { label: "Average recorded expenses", value: money(history.average_recorded_expenses, currency) },
    { label: "Of which paid bills you linked", value: money(history.average_identified_linked_expenses, currency) },
    { label: "Average ordinary expenses", value: money(history.average_adjusted_expenses, currency) },
    { label: "Average result as recorded", value: money(history.average_recorded_net_flow, currency) },
    { label: "Average result without linked bills", value: money(history.average_adjusted_net_flow, currency) },
  ];
}

// One line under the history explaining the adjustment, from the counts.
export function historyAdjustmentNote(plan: IntegratedPlanning): string | null {
  const count = plan.history.identified_linked_expense_count;

  if (plan.status !== "comparable") {
    return null;
  }

  return count === 0
    ? "No expense is linked to a bill, so nothing was taken out of your recorded expenses."
    : `${count} linked ${plural(count, "expense was", "expenses were")} taken out of your ordinary expenses, because the bills are planned separately.`;
}

export type RemainderTone = "surplus" | "equal" | "shortfall" | "unavailable";

export type MonthView = {
  key: string;
  label: string;
  isCurrent: boolean;
  remainderLabel: string;
  remainderValue: string;
  tone: RemainderTone;
  details: string[];
};

function remainder(month: IntegratedPlanningMonth, currency: string): Pick<MonthView, "remainderLabel" | "remainderValue" | "tone"> {
  if (month.projected_remainder === null || month.remainder_direction === null) {
    return { remainderLabel: "Expected remainder", remainderValue: "Not available", tone: "unavailable" };
  }

  if (month.remainder_direction === "shortfall") {
    return { remainderLabel: "Expected shortfall", remainderValue: money(withoutSign(month.projected_remainder), currency), tone: "shortfall" };
  }

  return {
    remainderLabel: "Expected remainder",
    remainderValue: money(month.projected_remainder, currency),
    tone: month.remainder_direction,
  };
}

// Monthly plan: one view per month, current month first.
export function monthViews(plan: IntegratedPlanning): MonthView[] {
  const currency = plan.base_currency;

  return plan.months.map((month) => {
    const details = [
      `Bills still to pay: ${money(month.remaining_obligations_total, currency)}`,
      `Savings for Goals: ${money(month.goal_contributions_total, currency)}`,
    ];

    if (month.occurrences.length > 0) {
      details.push(`Bills due: ${money(month.scheduled_obligations_total, currency)}, already linked to an expense: ${money(month.linked_obligations_total, currency)}`);
    }

    if (month.is_current_incomplete_month) {
      details.push("This month is not over yet, so this is not an exact forecast.");
    }

    return { key: month.period_start, label: monthLabel(month.period_start), isCurrent: month.is_current_incomplete_month, ...remainder(month, currency), details };
  });
}

export type GoalView = { key: string; name: string; priority: string; lines: string[] };

// Goals breakdown: the planned Goals, in priority order as the backend sent them.
export function goalViews(plan: IntegratedPlanning): GoalView[] {
  return plan.planned_goals.map((goal) => ({
    key: goal.goal_id,
    name: goal.name,
    priority: goal.priority_rank === null ? "No priority set" : `Priority #${goal.priority_rank}`,
    lines: [
      `Still needed: ${money(goal.remaining_amount, plan.base_currency)}`,
      `Savings needed: ${money(goal.required_per_installment, plan.base_currency)} a month, ${goal.installment_count} ${plural(goal.installment_count, "instalment", "instalments")}`,
      `Target date: ${goal.target_date}`,
    ],
  }));
}

export type ObligationView = { key: string; name: string; when: string; amount: string; status: string };

function obligationStatus(occurrence: IntegratedOccurrence): string {
  if (occurrence.linked_expense_id !== null) {
    return occurrence.linked_expense_date === null
      ? "Already linked to an expense, not counted again"
      : `Already linked to an expense recorded on ${occurrence.linked_expense_date}, not counted again`;
  }

  return occurrence.counted_in_forecast ? "Counted in the plan" : "Another currency, not counted";
}

// Upcoming obligations: the next due dates across the window, capped for the screen.
export function obligationViews(plan: IntegratedPlanning): { rows: ObligationView[]; hiddenCount: number } {
  const all = plan.months.flatMap((month) => month.occurrences);
  const rows = all.slice(0, OBLIGATION_ROW_LIMIT).map((occurrence) => ({
    key: `${occurrence.obligation_id}:${occurrence.due_date}`,
    name: occurrence.name,
    when: occurrence.due_date,
    amount: money(occurrence.amount, occurrence.currency),
    status: obligationStatus(occurrence),
  }));

  return { rows, hiddenCount: all.length - rows.length };
}

// The sentence for each limitation code, with the counts the backend sent.
export function limitationSentence(code: IntegratedPlanningLimitation, plan: IntegratedPlanning): string {
  switch (code) {
    case "unresolved_currency_data":
      return "Some records have no amount in your base currency yet, so no averages are shown.";
    case "fewer_than_two_active_months":
      return "Fewer than two completed months have both income and expenses, so no forecast is made.";
    case "months_without_activity_excluded":
      return "Months without recorded income and expenses are left out of the averages, not counted as zero.";
    case "unlinked_historical_obligations": {
      const count = plan.history.unlinked_historical_occurrence_count;

      return `${count} scheduled ${plural(count, "bill", "bills")} in those months ${plural(count, "has", "have")} no linked expense. If you paid ${plural(count, "it", "them")}, the payment is still inside your recorded expenses and the forecast may count it twice. Link each payment to its expense to fix this.`;
    }
    case "linked_to_archived_obligations":
      return "Some linked payments belong to archived bills. They are taken out of your ordinary expenses and are not expected again.";
    case "linked_other_currency_not_adjusted":
      return "Linked expenses in another currency stay in your recorded expenses. Nothing is converted.";
    case "other_currency_obligations_excluded":
      return `Bills in ${plan.excluded_obligation_currencies.join(", ")} are listed but not added to the totals.`;
    case "other_currency_goals_excluded":
      return `${plan.goal_exclusions.other_currency} ${plural(plan.goal_exclusions.other_currency, "Goal", "Goals")} in another currency ${plural(plan.goal_exclusions.other_currency, "is", "are")} left out of the totals.`;
    case "goals_without_target_date":
      return `${plan.goal_exclusions.no_target_date} ${plural(plan.goal_exclusions.no_target_date, "Goal has", "Goals have")} no target date, so no savings are planned for ${plural(plan.goal_exclusions.no_target_date, "it", "them")}.`;
    case "goals_with_passed_target_date":
      return `${plan.goal_exclusions.target_date_passed} ${plural(plan.goal_exclusions.target_date_passed, "Goal has", "Goals have")} a target date that has passed, so no savings are planned for ${plural(plan.goal_exclusions.target_date_passed, "it", "them")}.`;
    case "current_month_incomplete":
      return "The current month is not over. Comparing its remaining bills with a monthly average is not an exact forecast of what will be left.";
    case "budgets_not_modelled":
      return "Budget limits are not treated as spending.";
    case "smart_rules_not_modelled":
      return "Future Smart Rule runs are not counted. Money already reserved for a Goal is already part of its remaining amount.";
    default: {
      const unreachable: never = code;

      return unreachable;
    }
  }
}

// What to show under "Limits of this plan", in the backend's order.
export function limitationNotices(plan: IntegratedPlanning): string[] {
  return plan.limitations.map((code) => limitationSentence(code, plan));
}
