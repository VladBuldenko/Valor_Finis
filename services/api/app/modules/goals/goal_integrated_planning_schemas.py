from datetime import date
from decimal import Decimal
from typing import Literal, Optional
from uuid import UUID

from pydantic import BaseModel, Field

from app.modules.goals.goal_history_schemas import GoalHistoryDifferenceDirection
from app.modules.goals.goal_savings_overview_schemas import (
    GoalSavingsExclusions,
    GoalSavingsPlannedGoal,
)


# Integrated financial planning (VF-GOALS-PLANNING-002C3): read-only and advisory.
# It puts the recorded history of the last completed months, the user's future
# obligations and the Goal savings overview into ONE month-by-month plan, without
# a second calculation of any of them: the history comes from the Goal history
# summary (002A), the Goal installments from the Goal savings overview (002B) and
# the obligation occurrences from the Upcoming Bills projection (002C1).
#
# The one new rule is the double-count rule. A recorded Expense that the user has
# explicitly linked to an obligation occurrence (002C2) is a payment of that
# obligation, so it is taken out of the ORDINARY historical expenses and the
# obligation is forecast separately instead. Nothing else is ever taken out:
# a name, a date or an amount that merely looks alike is not a link.

# The status of the whole plan.
# - comparable: the recorded history is usable, so every month has a projected
#   remainder.
# - insufficient_data: the history is too thin or unresolved to average safely;
#   no month has a projected remainder (never a zero).
IntegratedPlanningStatus = Literal["comparable", "insufficient_data"]

# Why the plan should be read with care. current_month_incomplete, budgets_not_modelled and
# smart_rules_not_modelled are always present; the others describe this particular situation.
# - unresolved_currency_data / fewer_than_two_active_months /
#   months_without_activity_excluded: history data quality (as in 002A).
# - unlinked_historical_obligations: an active obligation had a scheduled
#   occurrence in an included month that has no linked Expense. The payment may
#   still sit inside the ordinary expenses and be counted again by the forecast.
# - linked_to_archived_obligations: some removed Expenses belong to an archived
#   obligation. It is no longer forecast, so its payments leave the base and are
#   not expected to recur.
# - linked_other_currency_not_adjusted: a linked Expense in a currency other than
#   the base currency stays in the ordinary expenses (and its obligation is not
#   forecast), because nothing is converted.
# - other_currency_obligations_excluded: obligations in another currency are not
#   in the monthly totals.
# - other_currency_goals_excluded / goals_without_target_date /
#   goals_with_passed_target_date: Goals that are not in the numeric totals (002B).
# - current_month_incomplete: the first month is still in progress; its figure is
#   not an exact forecast of the money left at its end.
# - budgets_not_modelled: Budget limits are not treated as spending.
# - smart_rules_not_modelled: future executions of Smart Rules are not counted, and
#   existing reservations are neither subtracted nor added (the Goal remaining
#   amount already contains them).
IntegratedPlanningLimitation = Literal[
    "unresolved_currency_data",
    "fewer_than_two_active_months",
    "months_without_activity_excluded",
    "unlinked_historical_obligations",
    "linked_to_archived_obligations",
    "linked_other_currency_not_adjusted",
    "other_currency_obligations_excluded",
    "other_currency_goals_excluded",
    "goals_without_target_date",
    "goals_with_passed_target_date",
    "current_month_incomplete",
    "budgets_not_modelled",
    "smart_rules_not_modelled",
]


class IntegratedHistoryMonth(BaseModel):
    """One completed calendar month, as recorded and as adjusted for the forecast."""

    period_start: date
    period_end: date
    income_total: Decimal = Field(description="Resolved Income in the base currency.")
    recorded_expense_total: Decimal = Field(description="Resolved Expenses in the base currency, exactly as recorded.")
    identified_linked_expense_total: Decimal = Field(
        description=(
            "Base-currency Expenses dated in this month that the user linked to an obligation occurrence. "
            "Counted by the Expense's own date, never by the occurrence's due date."
        ),
    )
    adjusted_expense_total: Decimal = Field(description="recorded_expense_total - identified_linked_expense_total.")
    recorded_net_flow: Decimal = Field(description="income_total - recorded_expense_total; may be negative.")
    adjusted_net_flow: Decimal = Field(description="income_total - adjusted_expense_total; may be negative.")
    income_count: int = Field(ge=0)
    expense_count: int = Field(ge=0)
    linked_expense_count: int = Field(ge=0, description="Expenses counted in identified_linked_expense_total.")
    unresolved_income_count: int = Field(ge=0)
    unresolved_expense_count: int = Field(ge=0)
    has_activity: bool
    included_in_average: bool


class IntegratedHistory(BaseModel):
    """The recorded history and the base the forecast uses, kept side by side."""

    analysis_period_start: date
    analysis_period_end: date
    months: list[IntegratedHistoryMonth] = Field(description="The completed months, oldest first.")
    months_used: int = Field(ge=0)
    average_monthly_income: Optional[Decimal] = None
    average_recorded_expenses: Optional[Decimal] = Field(default=None, description="Before any adjustment.")
    average_identified_linked_expenses: Optional[Decimal] = None
    average_adjusted_expenses: Optional[Decimal] = None
    average_recorded_net_flow: Optional[Decimal] = Field(default=None, description="Before any adjustment.")
    average_adjusted_net_flow: Optional[Decimal] = Field(
        default=None,
        description=(
            "Sum of the included months' adjusted net flow / months_used, rounded half-even to the cent once. "
            "The base every projected remainder starts from. Null when the history is not usable."
        ),
    )
    identified_linked_expense_count: int = Field(ge=0, description="Linked Expenses removed from the included months.")
    unlinked_historical_occurrence_count: int = Field(
        ge=0,
        description="Scheduled occurrences of active base-currency obligations in the included months with no linked Expense.",
    )
    linked_other_currency_count: int = Field(ge=0, description="Linked Expenses kept because their currency is not the base currency.")
    linked_archived_obligation_count: int = Field(ge=0, description="Removed Expenses whose obligation is archived.")


class IntegratedOccurrence(BaseModel):
    """One scheduled due date inside the forecast window."""

    obligation_id: UUID
    name: str
    schedule: Literal["one_time", "monthly"]
    due_date: date
    amount: Decimal
    currency: str
    linked_expense_id: Optional[UUID] = Field(
        default=None,
        description="The Expense the user linked to this occurrence. A link is the user's statement, not a verified bank payment.",
    )
    linked_expense_date: Optional[date] = None
    counted_in_forecast: bool = Field(
        description="True when the amount is part of remaining_obligations_total: base currency and no linked Expense.",
    )


class IntegratedPlanningMonth(BaseModel):
    """One calendar month of the 12-month plan, current month first."""

    period_start: date
    period_end: date
    is_current_incomplete_month: bool = Field(description="True for the first month, which is still in progress.")
    scheduled_obligations_total: Decimal = Field(description="Base-currency obligations due in the month (current month: on or after as_of).")
    linked_obligations_total: Decimal = Field(description="Part of the scheduled total whose occurrence already has a linked Expense.")
    remaining_obligations_total: Decimal = Field(description="scheduled_obligations_total - linked_obligations_total.")
    goal_contributions_total: Decimal = Field(description="Sum of the planned Goals' required installments (002B).")
    planned_goal_count: int = Field(ge=0)
    projected_remainder: Optional[Decimal] = Field(
        default=None,
        description=(
            "average_adjusted_net_flow - remaining_obligations_total - goal_contributions_total. "
            "Positive: expected remainder; negative: expected deficit. Null (never zero) when the history is not usable."
        ),
    )
    remainder_direction: Optional[GoalHistoryDifferenceDirection] = None
    occurrences: list[IntegratedOccurrence] = Field(description="Itemized due dates, all currencies, ordered by due date, name, id.")


class IntegratedPlanningResponse(BaseModel):
    """
    Read-only integrated financial plan.

    What:
        HORIZON months starting with the current one, one server date as_of, the
        user's base currency. Nothing is stored, scheduled, paid or reserved, and
        no amount in another currency is converted or added.

    Why:
        Different currencies are never added together: Goals and obligations in
        another currency are listed as excluded and the matching *_complete flag is
        false. The projected remainder is advisory arithmetic on recorded history,
        not a guarantee of the money left.
    """

    as_of: date
    base_currency: str
    horizon_months: int
    status: IntegratedPlanningStatus
    limitations: list[IntegratedPlanningLimitation]
    history: IntegratedHistory
    months: list[IntegratedPlanningMonth] = Field(description="Exactly horizon_months months, current month first.")
    planned_goals: list[GoalSavingsPlannedGoal] = Field(description="The Goals in the totals, by priority (002B).")
    goal_exclusions: GoalSavingsExclusions
    is_goal_total_complete: bool = Field(description="False when a Goal in another currency is left out.")
    active_obligation_count: int = Field(ge=0, description="Active obligations that can fall due in the history or the window.")
    excluded_obligation_currencies: list[str] = Field(description="Currencies other than the base currency with an occurrence in the window, sorted.")
    is_obligation_total_complete: bool = Field(description="False when occurrences in another currency are left out.")
