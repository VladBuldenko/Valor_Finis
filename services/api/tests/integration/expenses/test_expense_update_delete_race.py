from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any, Callable, Optional
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db.database_session import SessionLocal
from app.main import app
from app.modules.expenses import expenses_service
from app.modules.expenses.expenses_schemas import ExpenseUpdate
from app.modules.income import income_service
from app.modules.income.income_schemas import IncomeUpdate
from tests.helpers import auth_headers, create_account

# CI blocker found on VF-GOALS-PLANNING-002C3 (it also exists on main): an Expense or Income
# update committed and THEN refreshed its ORM instance. The refresh starts a new transaction
# after the row lock is gone, so a concurrent DELETE that committed in that gap made it raise
# InvalidRequestError ("Could not refresh instance"), an HTTP 500. The update must build its
# response while it still holds the row lock and report only what it committed.
#
# The first two tests are deterministic: the other session's DELETE is run inside the update
# session's own commit(), right after the real commit and before control returns to the service.
# That is the exact interleaving of the failure; no sleeps, no scheduling luck.


def _delete_other_session(table: str, row_id: UUID) -> Callable[[], None]:
    def run() -> None:
        with SessionLocal() as other:
            other.execute(text(f"DELETE FROM {table} WHERE id = :id"), {"id": row_id})
            other.commit()

    return run


def _commit_then(session: Any, action: Callable[[], None]) -> None:
    real_commit = session.commit

    def commit() -> None:
        real_commit()
        session.commit = real_commit
        action()

    session.commit = commit


def _count(table: str, row_id: str) -> int:
    with SessionLocal() as session:
        return session.execute(text(f"SELECT count(*) FROM {table} WHERE id = :id"), {"id": row_id}).scalar_one()


def _expense(client: TestClient, user: str, **over: Any) -> dict[str, Any]:
    body: dict[str, Any] = {"title": "Rent", "amount": "800.00", "currency": "EUR", "expense_date": "2026-11-10", "source": "manual"}
    body.update(over)
    response = client.post("/api/v1/expenses", headers=auth_headers(user), json=body)

    assert response.status_code == 201, response.text

    return response.json()


class TestDeleteCommitsRightAfterTheUpdate:
    def test_an_expense_update_that_committed_is_reported_even_if_the_row_is_then_deleted(
        self, client: TestClient, clean_database: None
    ) -> None:
        user = str(uuid4())
        expense = _expense(client, user)

        with SessionLocal() as session:
            _commit_then(session, _delete_other_session("expenses", UUID(expense["id"])))

            result = expenses_service.update_expense(
                db_session=session, expense_id=UUID(expense["id"]), expense_data=ExpenseUpdate(title="Renamed"), user_id=UUID(user)
            )

        assert result.title == "Renamed" and str(result.id) == expense["id"]
        assert result.updated_at >= result.created_at
        assert _count("expenses", expense["id"]) == 0

    def test_the_same_for_an_account_linked_expense_and_no_projection_is_left(
        self, client: TestClient, clean_database: None
    ) -> None:
        user = str(uuid4())
        account = create_account(client, user, opening_balance="1000.00", opening_balance_date="2026-01-01")
        expense = _expense(client, user, account_id=account["id"])

        with SessionLocal() as session:
            _commit_then(session, _delete_other_session("expenses", UUID(expense["id"])))

            result = expenses_service.update_expense(
                db_session=session,
                expense_id=UUID(expense["id"]),
                expense_data=ExpenseUpdate(title="Renamed", amount="750.00"),
                user_id=UUID(user),
            )

        assert str(result.amount) == "750.00" and str(result.account_id) == account["id"]

        with SessionLocal() as other:
            orphans = other.execute(
                text("SELECT count(*) FROM account_transactions WHERE expense_id = :id"), {"id": expense["id"]}
            ).scalar_one()

        assert orphans == 0

    def test_an_income_update_has_the_same_guarantee(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        created = client.post(
            "/api/v1/income",
            headers=auth_headers(user),
            json={"amount": "2500.00", "currency": "EUR", "received_at": "2026-11-05", "source": "salary"},
        )
        assert created.status_code == 201, created.text
        income = created.json()

        with SessionLocal() as session:
            _commit_then(session, _delete_other_session("income", UUID(income["id"])))

            result = income_service.update_income(
                db_session=session, income_id=UUID(income["id"]), income_data=IncomeUpdate(source="gift"), user_id=UUID(user)
            )

        assert result.source == "gift" and str(result.id) == income["id"]
        assert _count("income", income["id"]) == 0


class TestSerialisedOutcomes:
    def test_a_delete_that_wins_first_gives_the_documented_404_to_the_update(
        self, client: TestClient, clean_database: None
    ) -> None:
        user = str(uuid4())
        expense = _expense(client, user)

        assert client.delete(f"/api/v1/expenses/{expense['id']}", headers=auth_headers(user)).status_code == 204

        patch = client.patch(f"/api/v1/expenses/{expense['id']}", headers=auth_headers(user), json={"title": "Late"})

        assert patch.status_code == 404, patch.text

    def test_a_failed_commit_is_never_reported_as_success(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        expense = _expense(client, user)

        class CommitFailed(Exception):
            pass

        with SessionLocal() as session:
            def broken() -> None:
                raise CommitFailed()

            session.commit = broken  # type: ignore[method-assign]

            with pytest.raises(CommitFailed):
                expenses_service.update_expense(
                    db_session=session, expense_id=UUID(expense["id"]), expense_data=ExpenseUpdate(title="Never"), user_id=UUID(user)
                )

            session.rollback()

        stored = client.get(f"/api/v1/expenses/{expense['id']}", headers=auth_headers(user)).json()

        assert stored["title"] == "Rent"

    def test_update_and_delete_racing_over_the_api_never_give_a_500(self, client: TestClient, clean_database: None) -> None:
        user = str(uuid4())
        rounds = 8
        expenses = [_expense(client, user, title=f"Race {index}") for index in range(rounds)]

        for expense in expenses:
            barrier = Barrier(2)

            def run(call: Callable[[TestClient], Any]) -> Any:
                with TestClient(app) as thread_client:
                    barrier.wait(timeout=15)
                    return call(thread_client)

            with ThreadPoolExecutor(max_workers=2) as pool:
                patch_future = pool.submit(
                    run, lambda c, e=expense: c.patch(f"/api/v1/expenses/{e['id']}", headers=auth_headers(user), json={"title": "Raced"})
                )
                delete_future = pool.submit(run, lambda c, e=expense: c.delete(f"/api/v1/expenses/{e['id']}", headers=auth_headers(user)))
                patch, delete = patch_future.result(timeout=60), delete_future.result(timeout=60)

            assert delete.status_code == 204, delete.text
            assert patch.status_code in (200, 404), patch.text
            assert _count("expenses", expense["id"]) == 0

