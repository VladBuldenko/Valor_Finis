from datetime import date
from typing import Optional
from uuid import UUID

from sqlalchemy.orm import Session

from app.modules.analytics import analytics_service
from app.modules.financial_settings import financial_settings_service
from app.modules.future_obligations import (
    future_obligation_link_repository as link_repository,
    future_obligation_repository,
)
from app.modules.future_obligations.future_obligation_projection import window_end_for
from app.modules.goals import goal_service
from app.modules.goals.goal_integrated_planning_calculator import (
    LinkedHistoricalExpense,
    OccurrenceLinkInfo,
    build_integrated_planning,
)
from app.modules.goals.goal_integrated_planning_schemas import IntegratedPlanningResponse

# Integrated financial planning (VF-GOALS-PLANNING-002C3): the read-only service.
# It reads the user's Goals, recorded history, active obligations and explicit
# Expense links, hands them to the pure calculator and writes nothing: no Expense,
# link, reservation, Goal or setting is created or changed, and the base currency
# is read without the first-use bootstrap write.


# Builds the plan as of one server date (resolved once).
# Parameters:
# - db_session: active SQLAlchemy session.
# - user_id: authenticated user; every query is scoped to it.
# - as_of: optional reference "today"; defaults to date.today().
# Returns:
# - IntegratedPlanningResponse.
def get_integrated_planning(
    db_session: Session,
    user_id: UUID,
    as_of: Optional[date] = None,
) -> IntegratedPlanningResponse:
    today = as_of if as_of is not None else date.today()

    goals = goal_service.get_goals(db_session=db_session, user_id=user_id)
    base_currency = financial_settings_service.get_base_currency_read_only(
        db_session=db_session,
        user_id=user_id,
    )
    trend = analytics_service.get_income_expense_trend(
        db_session=db_session,
        user_id=user_id,
        count=goal_service.HISTORY_COMPARISON_MONTHS + 1,
        as_of=today,
        base_currency=base_currency,
    )
    completed_months = [bucket for bucket in trend.buckets if bucket.is_complete]
    history_start = completed_months[0].period_start
    history_end = completed_months[-1].period_end
    window_end = window_end_for(today)

    # Expenses are counted by their OWN date in the analysed months; occurrences by
    # their due date across the analysed months and the forecast window.
    linked_expenses = [
        LinkedHistoricalExpense(
            expense_id=expense.id,
            expense_date=expense.expense_date,
            currency=expense.currency,
            base_amount=expense.base_amount,
            base_currency=expense.base_currency,
            obligation_status=obligation_status,
        )
        for expense, obligation_status in link_repository.list_linked_expenses_in_date_range(
            db_session, user_id, history_start, history_end
        )
    ]
    occurrence_links = {
        (link.obligation_id, link.due_date): OccurrenceLinkInfo(
            expense_id=expense.id,
            expense_date=expense.expense_date,
        )
        for link, expense in link_repository.list_in_window_with_expenses(
            db_session, user_id, history_start, window_end
        )
    }
    obligations = future_obligation_repository.list_active_for_window(
        db_session, user_id, history_start, window_end
    )

    return build_integrated_planning(
        goals=goals,
        base_currency=base_currency,
        history_buckets=completed_months,
        linked_expenses=linked_expenses,
        obligations=obligations,
        occurrence_links=occurrence_links,
        as_of=today,
    )
