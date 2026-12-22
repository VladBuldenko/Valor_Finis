import calendar
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional
from uuid import UUID, uuid4

from app.modules.analytics.analytics_schemas import IncomeExpenseTrendBucket
from app.modules.future_obligations.future_obligation_models import FutureObligationModel
from app.modules.goals.goal_integrated_planning_calculator import (
    LinkedHistoricalExpense,
    OccurrenceLinkInfo,
    build_integrated_planning,
)
from app.modules.goals.goal_schemas import GoalResponse

# VF-GOALS-PLANNING-002C3: the pure integrated plan. History buckets, Goals,
# obligations and links are built directly (the shapes the service hands in); the
# database path, isolation and "nothing is written" are covered by the integration
# tests. "Today" is 2026-11-16, so the completed months are Aug, Sep and Oct 2026.

AS_OF = date(2026, 11, 16)
NOW = datetime(2026, 1, 1, tzinfo=timezone.utc)
RENT_ANCHOR = date(2026, 1, 28)


def _goal(name: str = "Goal", *, target: str = "3600.00", target_date: Optional[date] = date(2027, 4, 30), currency: str = "EUR", rank: Optional[int] = 1) -> GoalResponse:
    return GoalResponse(
        id=uuid4(), user_id=uuid4(), name=name, target_amount=Decimal(target), current_amount=Decimal("0.00"),
        priority_rank=rank, tracked_amount=Decimal("0.00"), linked_amount=Decimal("0.00"), allocations=[],
        currency=currency, target_date=target_date, status="active", created_at=NOW, updated_at=NOW,
    )


def _bucket(year: int, month: int, income: str = "3000.00", expense: str = "2000.00", unresolved_expense: int = 0) -> IncomeExpenseTrendBucket:
    income_total, expense_total = Decimal(income), Decimal(expense)
    end = date(year, month, calendar.monthrange(year, month)[1])

    return IncomeExpenseTrendBucket(
        income_total=income_total, expense_total=expense_total, net_flow=income_total - expense_total,
        savings_rate_percent=None, income_count=1 if income_total else 0, expense_count=1 if expense_total else 0,
        unresolved_income_count=0, unresolved_expense_count=unresolved_expense,
        period_start=date(year, month, 1), period_end=end, effective_end=end, is_complete=True,
    )


# Income 3000, recorded expenses 2000 (1200 ordinary + 800 rent), recorded net 1000.
HISTORY = [_bucket(2026, 8), _bucket(2026, 9), _bucket(2026, 10)]


def _ob(name: str = "Rent", *, schedule: str = "monthly", amount: str = "800.00", currency: str = "EUR", first: date = RENT_ANCHOR, final: Optional[date] = None) -> FutureObligationModel:
    return FutureObligationModel(
        id=uuid4(), user_id=uuid4(), name=name, schedule=schedule, amount=Decimal(amount), currency=currency,
        first_due_date=first, final_due_date=final, status="active",
    )


def _paid(day: date, amount: str = "800.00", currency: str = "EUR", status: str = "active", expense_id: Optional[UUID] = None) -> LinkedHistoricalExpense:
    return LinkedHistoricalExpense(
        expense_id=expense_id or uuid4(), expense_date=day, currency=currency,
        base_amount=Decimal(amount), base_currency=currency, obligation_status=status,
    )


def _links(obligation: FutureObligationModel, *due_dates: date) -> dict:
    return {(obligation.id, due): OccurrenceLinkInfo(expense_id=uuid4(), expense_date=due) for due in due_dates}


def _plan(goals=(), history=HISTORY, linked=(), obligations=(), links=None, base: str = "EUR"):
    return build_integrated_planning(
        goals=list(goals), base_currency=base, history_buckets=history, linked_expenses=list(linked),
        obligations=list(obligations), occurrence_links=links or {}, as_of=AS_OF,
    )


def _history_paid_rent(rent: FutureObligationModel):
    days = [date(2026, 8, 28), date(2026, 9, 28), date(2026, 10, 28)]

    return [_paid(day) for day in days], _links(rent, *days)


class TestScenarioA:
    """Income 3000, ordinary 1200, linked rent 800: the rent is counted once."""

    def test_a_full_future_month_has_a_projected_remainder_of_400(self) -> None:
        rent = _ob()
        linked, links = _history_paid_rent(rent)
        plan = _plan([_goal()], linked=linked, obligations=[rent], links=links)

        assert plan.status == "comparable"
        assert plan.history.average_recorded_net_flow == Decimal("1000.00")
        assert plan.history.average_identified_linked_expenses == Decimal("800.00")
        assert plan.history.average_adjusted_expenses == Decimal("1200.00")
        assert plan.history.average_adjusted_net_flow == Decimal("1800.00")

        december = plan.months[1]
        assert december.period_start == date(2026, 12, 1)
        assert december.scheduled_obligations_total == Decimal("800.00")
        assert december.remaining_obligations_total == Decimal("800.00")
        assert december.goal_contributions_total == Decimal("600.00")
        assert december.projected_remainder == Decimal("400.00")
        assert december.remainder_direction == "surplus"
        assert "unlinked_historical_obligations" not in plan.limitations

    def test_the_recorded_months_are_kept_beside_the_adjusted_ones(self) -> None:
        rent = _ob()
        linked, links = _history_paid_rent(rent)
        month = _plan(linked=linked, obligations=[rent], links=links).history.months[0]

        assert (month.income_total, month.recorded_expense_total, month.recorded_net_flow) == (Decimal("3000.00"), Decimal("2000.00"), Decimal("1000.00"))
        assert (month.identified_linked_expense_total, month.adjusted_expense_total, month.adjusted_net_flow) == (Decimal("800.00"), Decimal("1200.00"), Decimal("1800.00"))
        assert month.linked_expense_count == 1


class TestScenarioB:
    def test_an_unlinked_history_is_not_adjusted_and_the_limitation_is_shown(self) -> None:
        rent = _ob()
        plan = _plan([_goal()], obligations=[rent])

        assert plan.history.average_adjusted_net_flow == Decimal("1000.00")
        assert plan.history.identified_linked_expense_count == 0
        assert plan.history.unlinked_historical_occurrence_count == 3
        assert "unlinked_historical_obligations" in plan.limitations
        assert plan.months[1].projected_remainder == Decimal("-400.00")
        assert plan.months[1].remainder_direction == "shortfall"

    def test_one_linked_of_three_is_removed_and_the_other_two_still_warn(self) -> None:
        rent = _ob()
        day = date(2026, 10, 28)
        plan = _plan(linked=[_paid(day)], obligations=[rent], links=_links(rent, day))

        assert plan.history.months[2].identified_linked_expense_total == Decimal("800.00")
        assert plan.history.months[0].identified_linked_expense_total == Decimal("0.00")
        assert plan.history.unlinked_historical_occurrence_count == 2
        # (1000 + 1000 + 1800) / 3 = 1266.666... rounded once.
        assert plan.history.average_adjusted_net_flow == Decimal("1266.67")


class TestScenarioC:
    def test_an_occurrence_already_linked_to_an_expense_is_not_forecast_again(self) -> None:
        rent = _ob()
        linked, links = _history_paid_rent(rent)
        links[(rent.id, date(2026, 11, 28))] = OccurrenceLinkInfo(expense_id=uuid4(), expense_date=date(2026, 11, 20))
        plan = _plan(linked=linked, obligations=[rent], links=links)

        november = plan.months[0]
        assert november.is_current_incomplete_month is True
        assert november.scheduled_obligations_total == Decimal("800.00")
        assert november.linked_obligations_total == Decimal("800.00")
        assert november.remaining_obligations_total == Decimal("0.00")
        assert november.projected_remainder == Decimal("1800.00")
        assert [o.counted_in_forecast for o in november.occurrences] == [False]
        assert november.occurrences[0].linked_expense_date == date(2026, 11, 20)
        assert plan.months[1].remaining_obligations_total == Decimal("800.00")

    def test_a_payment_after_the_due_date_stays_in_its_own_month(self) -> None:
        rent = _ob()
        october_due = date(2026, 10, 28)
        # Paid on 2 November: the Expense is dated in the CURRENT (incomplete) month, so it is
        # not in a completed month and is not removed from any of them.
        plan = _plan(linked=[_paid(date(2026, 11, 2))], obligations=[rent], links=_links(rent, october_due))

        assert plan.history.identified_linked_expense_count == 0
        assert plan.history.months[2].identified_linked_expense_total == Decimal("0.00")
        # The October occurrence has a link, so it is not "unlinked".
        assert plan.history.unlinked_historical_occurrence_count == 2

    def test_a_payment_on_the_last_day_of_the_month_belongs_to_that_month(self) -> None:
        rent = _ob(first=date(2026, 1, 31))
        plan = _plan(linked=[_paid(date(2026, 10, 31)), _paid(date(2026, 11, 1))], obligations=[rent], links=_links(rent, date(2026, 10, 31)))

        assert plan.history.months[2].identified_linked_expense_total == Decimal("800.00")
        assert plan.history.identified_linked_expense_count == 1


class TestEachExpenseOnce:
    def test_the_same_expense_is_removed_once(self) -> None:
        shared = uuid4()
        day = date(2026, 10, 28)
        plan = _plan(linked=[_paid(day, expense_id=shared), _paid(day, expense_id=shared)])

        assert plan.history.months[2].identified_linked_expense_total == Decimal("800.00")
        assert plan.history.months[2].linked_expense_count == 1


class TestAveragesRoundOnce:
    def test_the_average_is_one_half_even_rounding_of_the_exact_sum(self) -> None:
        # Adjusted nets 1000.01 / 1000.00 / 1000.00: 3000.01 / 3 = 1000.00333 -> 1000.00.
        plan = _plan(linked=[_paid(date(2026, 10, 3), amount="0.01")])
        assert plan.history.average_adjusted_net_flow == Decimal("1000.00")

        # Two cents: 3000.02 / 3 = 1000.00667 -> 1000.01.
        plan = _plan(linked=[_paid(date(2026, 10, 3), amount="0.01"), _paid(date(2026, 9, 3), amount="0.01")])
        assert plan.history.average_adjusted_net_flow == Decimal("1000.01")


class TestUnavailable:
    def test_too_little_history_gives_no_remainder_not_zero(self) -> None:
        thin = [_bucket(2026, 8, income="0.00", expense="0.00"), _bucket(2026, 9, income="0.00", expense="0.00"), _bucket(2026, 10)]
        plan = _plan([_goal()], history=thin)

        assert plan.status == "insufficient_data"
        assert plan.history.average_adjusted_net_flow is None
        assert all(month.projected_remainder is None and month.remainder_direction is None for month in plan.months)
        assert "fewer_than_two_active_months" in plan.limitations
        # The obligations and the Goal installments are still shown.
        assert plan.months[1].goal_contributions_total == Decimal("600.00")

    def test_unresolved_currency_data_makes_the_history_unusable(self) -> None:
        plan = _plan(history=[HISTORY[0], HISTORY[1], _bucket(2026, 10, unresolved_expense=1)])

        assert plan.status == "insufficient_data"
        assert "unresolved_currency_data" in plan.limitations


class TestNothingToPlan:
    def test_no_goals_and_no_obligations_leave_the_adjusted_average(self) -> None:
        plan = _plan()

        assert plan.status == "comparable"
        assert plan.planned_goals == []
        assert plan.active_obligation_count == 0
        assert all(month.projected_remainder == Decimal("1000.00") for month in plan.months)
        assert all(month.occurrences == [] for month in plan.months)

    def test_a_negative_remainder_is_a_deficit_not_zero(self) -> None:
        plan = _plan([_goal(target="12000.00")])  # 2000.00 a month against a 1000.00 average

        assert plan.months[1].projected_remainder == Decimal("-1000.00")
        assert plan.months[1].remainder_direction == "shortfall"


class TestGoals:
    def test_a_goal_without_a_target_date_is_listed_as_unplanned(self) -> None:
        plan = _plan([_goal(target_date=None)])

        assert plan.planned_goals == []
        assert plan.goal_exclusions.no_target_date == 1
        assert "goals_without_target_date" in plan.limitations
        assert plan.months[1].goal_contributions_total == Decimal("0.00")

    def test_a_goal_in_another_currency_is_excluded_and_the_total_incomplete(self) -> None:
        plan = _plan([_goal(currency="USD")])

        assert plan.is_goal_total_complete is False
        assert plan.goal_exclusions.other_currencies == ["USD"]
        assert "other_currency_goals_excluded" in plan.limitations


class TestObligations:
    def test_a_one_time_payment_appears_once(self) -> None:
        deposit = _ob("Deposit", schedule="one_time", amount="500.00", first=date(2027, 1, 15))
        plan = _plan(obligations=[deposit])

        assert [str(month.scheduled_obligations_total) for month in plan.months[:4]] == ["0.00", "0.00", "500.00", "0.00"]
        assert plan.months[2].occurrences[0].schedule == "one_time"
        assert plan.months[2].projected_remainder == Decimal("500.00")

    def test_a_clamped_month_end_due_date_is_forecast_on_the_last_day(self) -> None:
        rent = _ob(first=date(2026, 10, 31))
        plan = _plan(obligations=[rent])

        assert [o.due_date for o in plan.months[3].occurrences] == [date(2027, 2, 28)]

    def test_an_obligation_in_another_currency_is_listed_but_not_added(self) -> None:
        usd = _ob("US bill", amount="100.00", currency="USD")
        plan = _plan(obligations=[usd])

        assert plan.is_obligation_total_complete is False
        assert plan.excluded_obligation_currencies == ["USD"]
        assert "other_currency_obligations_excluded" in plan.limitations
        assert plan.months[1].scheduled_obligations_total == Decimal("0.00")
        assert plan.months[1].occurrences[0].counted_in_forecast is False
        assert plan.months[1].projected_remainder == Decimal("1000.00")

    def test_a_linked_expense_in_another_currency_stays_in_the_ordinary_base(self) -> None:
        usd = _ob("US bill", amount="100.00", currency="USD")
        day = date(2026, 10, 28)
        plan = _plan(linked=[_paid(day, amount="100.00", currency="USD")], obligations=[usd], links=_links(usd, day))

        assert plan.history.months[2].identified_linked_expense_total == Decimal("0.00")
        assert plan.history.linked_other_currency_count == 1
        assert "linked_other_currency_not_adjusted" in plan.limitations

    def test_a_payment_of_an_archived_obligation_leaves_the_base_and_is_disclosed(self) -> None:
        plan = _plan(linked=[_paid(date(2026, 10, 28), status="archived")])

        assert plan.history.months[2].identified_linked_expense_total == Decimal("800.00")
        assert plan.history.linked_archived_obligation_count == 1
        assert "linked_to_archived_obligations" in plan.limitations
        assert plan.active_obligation_count == 0  # an archived obligation is never forecast

    def test_a_link_removed_makes_the_payment_ordinary_spending_again(self) -> None:
        rent = _ob()
        day = date(2026, 10, 28)
        with_link = _plan(linked=[_paid(day)], obligations=[rent], links=_links(rent, day))
        without_link = _plan(obligations=[rent])

        assert with_link.history.average_adjusted_net_flow == Decimal("1266.67")
        assert without_link.history.average_adjusted_net_flow == Decimal("1000.00")


class TestAlwaysPresent:
    def test_the_standing_limitations_and_the_current_month_flag(self) -> None:
        plan = _plan()

        assert plan.limitations[-3:] == ["current_month_incomplete", "budgets_not_modelled", "smart_rules_not_modelled"]
        assert [month.is_current_incomplete_month for month in plan.months] == [True] + [False] * 11
        assert plan.horizon_months == len(plan.months) == 12
