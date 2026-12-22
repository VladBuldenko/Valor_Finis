from dataclasses import dataclass
from datetime import date
from decimal import ROUND_HALF_EVEN, Decimal
from typing import Mapping, Optional, Sequence
from uuid import UUID

from app.modules.analytics.analytics_schemas import IncomeExpenseTrendBucket
from app.modules.future_obligations.future_obligation_models import FutureObligationModel
from app.modules.future_obligations.future_obligation_projection import build_upcoming_obligations
from app.modules.future_obligations.future_obligation_schedule import due_date_in_month
from app.modules.goals.goal_history_calculator import difference_direction_of, summarize_history
from app.modules.goals.goal_integrated_planning_schemas import (
    IntegratedHistory,
    IntegratedHistoryMonth,
    IntegratedOccurrence,
    IntegratedPlanningLimitation,
    IntegratedPlanningMonth,
    IntegratedPlanningResponse,
)
from app.modules.goals.goal_savings_overview_calculator import HORIZON_MONTHS, build_goal_savings_overview
from app.modules.goals.goal_schemas import GoalResponse

# Integrated financial planning (VF-GOALS-PLANNING-002C3): pure, deterministic
# arithmetic with no database, clock or HTTP access.
#
# THE RULES
# - Nothing is calculated twice. The completed months and their averages come from
#   the Goal history summary (002A), the Goal installments from the Goal savings
#   overview (002B) and the obligation occurrences from the Upcoming Bills
#   projection (002C1). This module only joins them and applies the double-count rule.
# - DOUBLE COUNT. A recorded Expense can already hold the payment of an obligation.
#   Only an EXPLICIT link (002C2) says so. An Expense that has a link, is in the
#   base currency, has a resolved base amount and is dated (by its OWN expense_date,
#   never by the occurrence's due date) in a completed month is "identified": its
#   base amount is taken out of that month's ordinary expenses. Each Expense has at
#   most one link, so it is removed at most once. Nothing else is removed, and the
#   recorded figures are kept beside the adjusted ones.
#     adjusted expenses = recorded expenses - identified linked expenses
#     adjusted net flow = recorded income - adjusted expenses
#   The averages are exact Decimal sums / months_used, rounded half-even to the cent
#   once (no rounding of an intermediate figure).
# - The obligation itself is forecast separately: an occurrence in the base currency
#   with NO linked Expense is "remaining". One that already has a linked Expense (an
#   early payment, for instance) is shown but not forecast again.
# - projected remainder = average adjusted net flow - remaining obligations - Goal
#   installments. It is None, never zero, when the history is not usable.
# - Archived and one-time obligations: a link is the user's statement that the
#   Expense paid that obligation, so the Expense leaves the ordinary base whatever
#   the obligation's status. An archived obligation is not forecast, and a one-time
#   payment does not recur, so neither comes back. Both are disclosed.
# - Other currencies are never converted or added; they are reported as excluded.

_CENT = Decimal("0.01")
_ZERO = Decimal("0.00")
BASE_AMOUNT_ONLY_LIMITATIONS = (
    "other_currency_goals_excluded",
    "goals_without_target_date",
    "goals_with_passed_target_date",
)


# An Expense that has a link to an obligation occurrence, as the calculator needs it.
@dataclass(frozen=True)
class LinkedHistoricalExpense:
    expense_id: UUID
    expense_date: date
    currency: str
    base_amount: Optional[Decimal]
    base_currency: Optional[str]
    obligation_status: str


# The Expense linked to one scheduled occurrence.
@dataclass(frozen=True)
class OccurrenceLinkInfo:
    expense_id: UUID
    expense_date: date


def _average(total: Decimal, count: int) -> Decimal:
    return (total / Decimal(count)).quantize(_CENT, rounding=ROUND_HALF_EVEN)


def _month_start(value: date) -> date:
    return date(value.year, value.month, 1)


# Builds the integrated plan.
# Parameters:
# - goals: the user's Goals with their ledger-derived amounts (as for 002B).
# - base_currency: the currency of every total.
# - history_buckets: the completed months, oldest first (at least one).
# - linked_expenses: Expenses that have a link and are dated in the analysed months.
# - obligations: the user's ACTIVE obligations that can fall due in the analysed
#   months or the window.
# - occurrence_links: (obligation id, due date) -> the linked Expense, for every
#   link whose due date is in the analysed months or the window.
# - as_of: the server date.
# Returns:
# - IntegratedPlanningResponse.
def build_integrated_planning(
    goals: Sequence[GoalResponse],
    base_currency: str,
    history_buckets: Sequence[IncomeExpenseTrendBucket],
    linked_expenses: Sequence[LinkedHistoricalExpense],
    obligations: Sequence[FutureObligationModel],
    occurrence_links: Mapping[tuple[UUID, date], OccurrenceLinkInfo],
    as_of: date,
) -> IntegratedPlanningResponse:
    overview = build_goal_savings_overview(goals, base_currency, history_buckets, as_of)
    summary = summarize_history(history_buckets)
    upcoming = build_upcoming_obligations(obligations, base_currency, as_of)

    # --- history: identified linked Expenses per completed month ---
    month_keys = [bucket.period_start for bucket in history_buckets]
    linked_total: dict[date, Decimal] = {key: _ZERO for key in month_keys}
    linked_count: dict[date, int] = {key: 0 for key in month_keys}
    other_currency_count: dict[date, int] = {key: 0 for key in month_keys}
    archived_count: dict[date, int] = {key: 0 for key in month_keys}
    seen: set[UUID] = set()

    for item in linked_expenses:
        key = _month_start(item.expense_date)

        if key not in linked_total or item.expense_id in seen:
            continue

        seen.add(item.expense_id)

        if item.currency != base_currency:
            other_currency_count[key] += 1
            continue

        if item.base_amount is None or item.base_currency != base_currency:
            # Unresolved: the month is unresolved too, so the history is not usable.
            continue

        linked_total[key] += item.base_amount
        linked_count[key] += 1

        if item.obligation_status == "archived":
            archived_count[key] += 1

    months: list[IntegratedHistoryMonth] = []

    for month in summary.months:
        identified = linked_total[month.period_start].quantize(_CENT, rounding=ROUND_HALF_EVEN)

        months.append(
            IntegratedHistoryMonth(
                period_start=month.period_start,
                period_end=month.period_end,
                income_total=month.income_total,
                recorded_expense_total=month.expense_total,
                identified_linked_expense_total=identified,
                adjusted_expense_total=month.expense_total - identified,
                recorded_net_flow=month.net_flow,
                adjusted_net_flow=month.income_total - (month.expense_total - identified),
                income_count=month.income_count,
                expense_count=month.expense_count,
                linked_expense_count=linked_count[month.period_start],
                unresolved_income_count=month.unresolved_income_count,
                unresolved_expense_count=month.unresolved_expense_count,
                has_activity=month.has_activity,
                included_in_average=month.included_in_average,
            )
        )

    included = [month for month in months if month.included_in_average]
    average_linked: Optional[Decimal] = None
    average_adjusted_expenses: Optional[Decimal] = None
    average_adjusted_net: Optional[Decimal] = None

    if included:
        count = len(included)
        average_linked = _average(sum((m.identified_linked_expense_total for m in included), _ZERO), count)
        average_adjusted_expenses = _average(sum((m.adjusted_expense_total for m in included), _ZERO), count)
        average_adjusted_net = _average(sum((m.adjusted_net_flow for m in included), _ZERO), count)

    included_keys = {month.period_start for month in included}

    # --- history: obligations that should have a link and have none ---
    unlinked = 0

    for month in included:
        for obligation in obligations:
            if obligation.currency != base_currency:
                continue

            due = due_date_in_month(
                obligation.schedule,
                obligation.first_due_date,
                obligation.final_due_date,
                month.period_start.year,
                month.period_start.month,
            )

            if due is not None and (obligation.id, due) not in occurrence_links:
                unlinked += 1

    history = IntegratedHistory(
        analysis_period_start=summary.analysis_period_start,
        analysis_period_end=summary.analysis_period_end,
        months=months,
        months_used=summary.months_used,
        average_monthly_income=summary.average_income,
        average_recorded_expenses=summary.average_expenses,
        average_identified_linked_expenses=average_linked,
        average_adjusted_expenses=average_adjusted_expenses,
        average_recorded_net_flow=summary.average_net,
        average_adjusted_net_flow=average_adjusted_net,
        identified_linked_expense_count=sum(linked_count[key] for key in included_keys),
        unlinked_historical_occurrence_count=unlinked,
        linked_other_currency_count=sum(other_currency_count[key] for key in included_keys),
        linked_archived_obligation_count=sum(archived_count[key] for key in included_keys),
    )

    # --- forecast months ---
    planning_months: list[IntegratedPlanningMonth] = []

    for index in range(HORIZON_MONTHS):
        upcoming_month = upcoming.months[index]
        goal_month = overview.months[index]

        if upcoming_month.period_start != goal_month.period_start:
            raise ValueError("The obligation projection and the Goal overview must use the same months.")

        occurrences: list[IntegratedOccurrence] = []
        linked_obligations = _ZERO

        for occurrence in upcoming_month.occurrences:
            link = occurrence_links.get((occurrence.obligation_id, occurrence.due_date))
            in_base = occurrence.currency == base_currency

            if link is not None and in_base:
                linked_obligations += occurrence.amount

            occurrences.append(
                IntegratedOccurrence(
                    obligation_id=occurrence.obligation_id,
                    name=occurrence.name,
                    schedule=occurrence.schedule,
                    due_date=occurrence.due_date,
                    amount=occurrence.amount,
                    currency=occurrence.currency,
                    linked_expense_id=None if link is None else link.expense_id,
                    linked_expense_date=None if link is None else link.expense_date,
                    counted_in_forecast=in_base and link is None,
                )
            )

        scheduled = upcoming_month.base_currency_total
        remaining = scheduled - linked_obligations
        remainder: Optional[Decimal] = None

        if average_adjusted_net is not None:
            remainder = average_adjusted_net - remaining - goal_month.total_required

        planning_months.append(
            IntegratedPlanningMonth(
                period_start=upcoming_month.period_start,
                period_end=upcoming_month.period_end,
                is_current_incomplete_month=index == 0,
                scheduled_obligations_total=scheduled,
                linked_obligations_total=linked_obligations,
                remaining_obligations_total=remaining,
                goal_contributions_total=goal_month.total_required,
                planned_goal_count=goal_month.planned_goal_count,
                projected_remainder=remainder,
                remainder_direction=None if remainder is None else difference_direction_of(remainder),
                occurrences=occurrences,
            )
        )

    # --- limitations ---
    limitations: list[IntegratedPlanningLimitation] = list(summary.data_limitations)

    if summary.usable and unlinked > 0:
        limitations.append("unlinked_historical_obligations")

    if history.linked_archived_obligation_count > 0:
        limitations.append("linked_to_archived_obligations")

    if history.linked_other_currency_count > 0:
        limitations.append("linked_other_currency_not_adjusted")

    if upcoming.excluded_currencies:
        limitations.append("other_currency_obligations_excluded")

    limitations.extend(code for code in overview.limitations if code in BASE_AMOUNT_ONLY_LIMITATIONS)
    limitations.extend(["current_month_incomplete", "budgets_not_modelled", "smart_rules_not_modelled"])

    return IntegratedPlanningResponse(
        as_of=as_of,
        base_currency=base_currency,
        horizon_months=HORIZON_MONTHS,
        status="comparable" if average_adjusted_net is not None else "insufficient_data",
        limitations=limitations,
        history=history,
        months=planning_months,
        planned_goals=overview.planned_goals,
        goal_exclusions=overview.exclusions,
        is_goal_total_complete=overview.is_total_complete,
        active_obligation_count=len(obligations),
        excluded_obligation_currencies=upcoming.excluded_currencies,
        is_obligation_total_complete=upcoming.is_base_total_complete,
    )
