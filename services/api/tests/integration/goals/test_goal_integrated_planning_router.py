from datetime import date
from typing import Any, Optional
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.database_session import SessionLocal
from app.modules.expenses import expenses_service
from app.modules.future_obligations import future_obligation_link_service, future_obligation_service
from app.modules.goals import goal_integrated_planning_service, goal_service
from tests.helpers import auth_headers

# VF-GOALS-PLANNING-002C3: GET /api/v1/goals/integrated-planning. The arithmetic is
# covered by the calculator unit tests; these tests prove the wiring against a real
# database: the explicit links decide what leaves the history, other users' data is
# never read, and a GET writes nothing. "Today" is frozen at 2026-11-16, so the
# completed months are August, September and October 2026.

TODAY = date(2026, 11, 16)
PLAN = "/api/v1/goals/integrated-planning"
OBLIGATIONS = "/api/v1/future-obligations"


def _freeze(monkeypatch: pytest.MonkeyPatch, day: date) -> None:
    class FrozenDate(date):
        @classmethod
        def today(cls) -> "FrozenDate":
            return cls(day.year, day.month, day.day)

    for module in (
        goal_integrated_planning_service,
        goal_service,
        future_obligation_service,
        future_obligation_link_service,
        expenses_service,
    ):
        monkeypatch.setattr(module, "date", FrozenDate)


@pytest.fixture(autouse=True)
def frozen_today(monkeypatch: pytest.MonkeyPatch) -> None:
    _freeze(monkeypatch, TODAY)


def _post(client: TestClient, user: str, path: str, body: dict[str, Any], status: int = 201) -> dict[str, Any]:
    response = client.post(path, headers=auth_headers(user), json=body)

    assert response.status_code == status, response.text

    return response.json()


def _income(client: TestClient, user: str, received_at: str, amount: str = "3000.00") -> None:
    _post(client, user, "/api/v1/income", {"amount": amount, "currency": "EUR", "received_at": received_at, "source": "salary"})


def _expense(client: TestClient, user: str, expense_date: str, amount: str, title: str = "Spend") -> dict[str, Any]:
    return _post(client, user, "/api/v1/expenses", {"title": title, "amount": amount, "currency": "EUR", "expense_date": expense_date, "source": "manual"})


def _rent(client: TestClient, user: str, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"name": "Rent", "schedule": "monthly", "amount": "800.00", "currency": "EUR", "first_due_date": "2026-01-28"}
    body.update(over)

    return _post(client, user, OBLIGATIONS, body)


def _link(client: TestClient, user: str, obligation_id: str, due_date: str, expense_id: str) -> dict[str, Any]:
    return _post(client, user, f"{OBLIGATIONS}/{obligation_id}/occurrence-links", {"due_date": due_date, "expense_id": expense_id})


def _goal(client: TestClient, user: str, name: str = "Fund", target: str = "3600.00", target_date: Optional[str] = "2027-04-30") -> dict[str, Any]:
    body: dict[str, Any] = {"name": name, "target_amount": target, "currency": "EUR", "status": "active"}

    if target_date is not None:
        body["target_date"] = target_date

    return _post(client, user, "/api/v1/goals", body)


def _history(client: TestClient, user: str, rent_expenses: bool = True) -> list[dict[str, Any]]:
    # Income 3000, ordinary spending 1200 and (optionally) a rent payment of 800 per month.
    paid: list[dict[str, Any]] = []

    for month in ("2026-08", "2026-09", "2026-10"):
        _income(client, user, f"{month}-05")
        _expense(client, user, f"{month}-15", "1200.00", "Groceries")

        if rent_expenses:
            paid.append(_expense(client, user, f"{month}-28", "800.00", "Rent"))

    return paid


def _plan(client: TestClient, user: str) -> dict[str, Any]:
    response = client.get(PLAN, headers=auth_headers(user))

    assert response.status_code == 200, response.text

    return response.json()


def _row_counts() -> dict[str, int]:
    tables = (
        "expenses", "income", "goals", "goal_transactions", "future_obligations",
        "future_obligation_expense_links", "user_financial_settings", "accounts",
    )

    with SessionLocal() as session:
        return {table: session.execute(text(f"SELECT count(*) FROM {table}")).scalar_one() for table in tables}


class TestDoubleCountRule:
    def test_linked_rent_is_removed_from_history_and_forecast_once(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        rent = _rent(client, user)
        paid = _history(client, user)
        _goal(client, user)  # 3600.00 over six installments: 600.00 a month

        for expense, due in zip(paid, ("2026-08-28", "2026-09-28", "2026-10-28")):
            _link(client, user, rent["id"], due, expense["id"])

        body = _plan(client, user)
        history, december = body["history"], body["months"][1]

        assert body["status"] == "comparable"
        assert body["as_of"] == "2026-11-16" and body["base_currency"] == "EUR" and body["horizon_months"] == 12
        assert history["average_recorded_net_flow"] == "1000.00"
        assert history["average_identified_linked_expenses"] == "800.00"
        assert history["average_adjusted_net_flow"] == "1800.00"
        assert history["identified_linked_expense_count"] == 3
        assert history["unlinked_historical_occurrence_count"] == 0
        assert december["scheduled_obligations_total"] == "800.00"
        assert december["goal_contributions_total"] == "600.00"
        assert december["projected_remainder"] == "400.00"
        assert december["remainder_direction"] == "surplus"
        assert "unlinked_historical_obligations" not in body["limitations"]
        assert body["months"][0]["is_current_incomplete_month"] is True

    def test_without_links_nothing_is_removed_and_the_limitation_is_shown(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        _rent(client, user)
        _history(client, user)
        _goal(client, user)

        body = _plan(client, user)

        assert body["history"]["average_adjusted_net_flow"] == "1000.00"
        assert body["history"]["identified_linked_expense_count"] == 0
        assert body["history"]["unlinked_historical_occurrence_count"] == 3
        assert "unlinked_historical_obligations" in body["limitations"]
        assert body["months"][1]["projected_remainder"] == "-400.00"
        assert body["months"][1]["remainder_direction"] == "shortfall"

    def test_a_removed_link_returns_the_payment_to_the_ordinary_expenses(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        rent = _rent(client, user)
        paid = _history(client, user)
        links = [_link(client, user, rent["id"], due, expense["id"]) for expense, due in zip(paid, ("2026-08-28", "2026-09-28", "2026-10-28"))]

        assert _plan(client, user)["history"]["average_adjusted_net_flow"] == "1800.00"

        response = client.delete(f"{OBLIGATIONS}/{rent['id']}/occurrence-links/{links[2]['id']}", headers=auth_headers(user))
        assert response.status_code == 204, response.text

        body = _plan(client, user)
        assert body["history"]["average_adjusted_net_flow"] == "1533.33"
        assert body["history"]["unlinked_historical_occurrence_count"] == 1
        assert client.get(f"/api/v1/expenses/{paid[2]['id']}", headers=auth_headers(user)).json()["amount"] == "800.00"

    def test_an_occurrence_already_paid_early_is_not_forecast_again(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        rent = _rent(client, user)
        paid = _history(client, user)

        for expense, due in zip(paid, ("2026-08-28", "2026-09-28", "2026-10-28")):
            _link(client, user, rent["id"], due, expense["id"])

        early = _expense(client, user, "2026-11-10", "800.00", "Rent (early)")
        _link(client, user, rent["id"], "2026-11-28", early["id"])

        november = _plan(client, user)["months"][0]

        assert november["scheduled_obligations_total"] == "800.00"
        assert november["linked_obligations_total"] == "800.00"
        assert november["remaining_obligations_total"] == "0.00"
        assert november["occurrences"][0]["linked_expense_id"] == early["id"]
        assert november["occurrences"][0]["counted_in_forecast"] is False

    def test_a_payment_after_the_due_date_is_counted_in_the_month_it_was_recorded(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        rent = _rent(client, user)
        _history(client, user, rent_expenses=False)
        late = _expense(client, user, "2026-11-02", "800.00", "Rent (late)")
        _link(client, user, rent["id"], "2026-10-28", late["id"])

        body = _plan(client, user)

        # Recorded on 2 November: not a completed month, so nothing leaves August-October.
        assert body["history"]["identified_linked_expense_count"] == 0
        assert [m["identified_linked_expense_total"] for m in body["history"]["months"]] == ["0.00", "0.00", "0.00"]

    def test_a_one_time_payment_and_an_archived_obligation(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        _history(client, user, rent_expenses=False)
        _rent(client, user, name="Deposit", schedule="one_time", amount="500.00", first_due_date="2027-01-15")
        old = _rent(client, user, name="Old gym", amount="50.00", first_due_date="2026-01-10")
        paid = _expense(client, user, "2026-10-10", "50.00", "Gym")
        _link(client, user, old["id"], "2026-10-10", paid["id"])
        assert client.patch(f"{OBLIGATIONS}/{old['id']}", headers=auth_headers(user), json={"status": "archived"}).status_code == 200

        body = _plan(client, user)

        assert [m["scheduled_obligations_total"] for m in body["months"][:4]] == ["0.00", "0.00", "500.00", "0.00"]
        assert body["active_obligation_count"] == 1
        assert body["history"]["linked_archived_obligation_count"] == 1
        assert "linked_to_archived_obligations" in body["limitations"]


class TestStatesAndLimits:
    def test_no_data_at_all_gives_an_unavailable_plan_not_zeros(self, client: TestClient, clean_database: None) -> None:
        body = _plan(client, str(uuid4()))

        assert body["status"] == "insufficient_data"
        assert len(body["months"]) == 12
        assert all(m["projected_remainder"] is None for m in body["months"])
        assert body["history"]["average_adjusted_net_flow"] is None
        assert "fewer_than_two_active_months" in body["limitations"]
        assert body["planned_goals"] == [] and body["active_obligation_count"] == 0

    def test_no_goals_and_no_obligations_leave_the_adjusted_average(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        _history(client, user, rent_expenses=False)

        body = _plan(client, user)

        assert body["status"] == "comparable"
        assert all(m["projected_remainder"] == "1800.00" for m in body["months"])

    def test_a_goal_without_a_date_and_an_obligation_in_another_currency_are_reported(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        _history(client, user, rent_expenses=False)
        _goal(client, user, "Open", target_date=None)
        _rent(client, user, name="US bill", amount="100.00", currency="USD")

        body = _plan(client, user)

        assert body["goal_exclusions"]["no_target_date"] == 1
        assert "goals_without_target_date" in body["limitations"]
        assert body["is_obligation_total_complete"] is False
        assert body["excluded_obligation_currencies"] == ["USD"]
        assert body["months"][1]["scheduled_obligations_total"] == "0.00"
        assert body["months"][1]["occurrences"][0]["currency"] == "USD"

    def test_the_standing_limitations_are_always_present(self, client: TestClient, clean_database: None) -> None:
        limitations = _plan(client, str(uuid4()))["limitations"]

        assert limitations[-3:] == ["current_month_incomplete", "budgets_not_modelled", "smart_rules_not_modelled"]


class TestSafety:
    def test_a_get_writes_nothing(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        rent = _rent(client, user)
        paid = _history(client, user)
        _link(client, user, rent["id"], "2026-10-28", paid[2]["id"])
        _goal(client, user)
        before = _row_counts()

        for _ in range(2):
            _plan(client, user)

        assert _row_counts() == before

    def test_a_new_user_gets_no_settings_row_from_a_get(self, client: TestClient, clean_database: None) -> None:
        before = _row_counts()["user_financial_settings"]

        _plan(client, str(uuid4()))

        assert _row_counts()["user_financial_settings"] == before

    def test_another_users_data_is_never_read(self, client: TestClient, clean_database: None) -> None:
        owner, other = str(uuid4()), str(uuid4())
        rent = _rent(client, owner)
        paid = _history(client, owner)
        _goal(client, owner)

        for expense, due in zip(paid, ("2026-08-28", "2026-09-28", "2026-10-28")):
            _link(client, owner, rent["id"], due, expense["id"])

        assert _plan(client, owner)["history"]["identified_linked_expense_count"] == 3

        stranger = _plan(client, other)

        assert stranger["status"] == "insufficient_data"
        assert stranger["history"]["identified_linked_expense_count"] == 0
        assert stranger["planned_goals"] == [] and stranger["active_obligation_count"] == 0
        assert all(not m["occurrences"] for m in stranger["months"])

    def test_authentication_is_required(self, client: TestClient, clean_database: None) -> None:
        assert client.get(PLAN).status_code in (401, 403)

    def test_the_static_path_is_not_taken_for_a_goal_id(self, client: TestClient, clean_database: None) -> None:
        assert client.get(PLAN, headers=auth_headers(str(uuid4()))).status_code == 200
