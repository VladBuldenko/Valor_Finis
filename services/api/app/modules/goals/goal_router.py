from uuid import UUID

from fastapi import APIRouter, Body, Depends, Response, status
from sqlalchemy.orm import Session

from app.db.database_session import get_db_session
from app.modules.auth.auth_dependencies import get_current_user
from app.modules.auth.auth_schemas import CurrentUser
from app.modules.goals import goal_integrated_planning_service, goal_service
from app.modules.goals.goal_integrated_planning_schemas import IntegratedPlanningResponse
from app.modules.goals.goal_history_schemas import GoalHistoryComparisonResponse
from app.modules.goals.goal_plan_schemas import GoalPlanRequest, GoalPlanResponse
from app.modules.goals.goal_savings_overview_schemas import GoalSavingsOverviewResponse
from app.modules.goals.goal_schemas import (
    GoalCreate,
    GoalPriorityReorderRequest,
    GoalResponse,
    GoalUpdate,
)
from app.modules.goals.goal_transaction_schemas import (
    GoalTransactionCreate,
    GoalTransactionCreatedResponse,
    GoalTransactionResponse,
)


router = APIRouter(
    prefix="/goals",
    tags=["Goals"],
)


# Creates a new financial goal through the API.
# This function exists to receive validated HTTP input
# and delegate goal creation to the service layer.
# Parameters:
# - goal_data: validated request body containing financial goal data.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - GoalResponse containing the saved financial goal.
# Raises:
# - Domain exceptions propagated to the global exception handlers.
# Declared BEFORE every dynamic "/{goal_id}" route so the static path
# "/goals/priorities" can never be captured as a goal id (VF-020D3).
@router.put(
    "/priorities",
    response_model=list[GoalResponse],
    status_code=status.HTTP_200_OK,
)
def reorder_goal_priorities(
    reorder_data: GoalPriorityReorderRequest,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> list[GoalResponse]:
    return goal_service.reorder_goal_priorities(
        db_session=db_session,
        goal_ids=reorder_data.goal_ids,
        user_id=current_user.id,
    )


# Returns the combined Goal savings overview (VF-GOALS-PLANNING-002B).
# Read-only and advisory: hypothetical required installments month by month,
# compared with recorded history. Declared before every dynamic "/{goal_id}"
# route so the static path can never be captured as a Goal id.
# Parameters:
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - GoalSavingsOverviewResponse for the authenticated user's Goals only.
@router.get(
    "/savings-overview",
    response_model=GoalSavingsOverviewResponse,
    status_code=status.HTTP_200_OK,
)
def get_goal_savings_overview(
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> GoalSavingsOverviewResponse:
    return goal_service.get_goal_savings_overview(
        db_session=db_session,
        user_id=current_user.id,
    )


# Returns the integrated financial plan (VF-GOALS-PLANNING-002C3).
# Read-only and advisory: recorded history, future obligations and Goal
# installments in one month-by-month plan, without counting a linked payment
# twice. Declared before every dynamic "/{goal_id}" route so the static path can
# never be captured as a Goal id.
# Parameters:
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - IntegratedPlanningResponse for the authenticated user's data only.
@router.get(
    "/integrated-planning",
    response_model=IntegratedPlanningResponse,
    status_code=status.HTTP_200_OK,
)
def get_integrated_planning(
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> IntegratedPlanningResponse:
    return goal_integrated_planning_service.get_integrated_planning(
        db_session=db_session,
        user_id=current_user.id,
    )


@router.post(
    "",
    response_model=GoalResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_goal(
    goal_data: GoalCreate,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> GoalResponse:
    return goal_service.create_goal(
        db_session=db_session,
        goal_data=goal_data,
        user_id=current_user.id,
    )


# Returns financial goals through the API.
# This function exists to receive authenticated HTTP requests
# and delegate goal retrieval to the service layer.
# Parameters:
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - List of GoalResponse objects that belong to the authenticated user.
@router.get(
    "",
    response_model=list[GoalResponse],
    status_code=status.HTTP_200_OK,
)
def get_goals(
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> list[GoalResponse]:
    return goal_service.get_goals(
        db_session=db_session,
        user_id=current_user.id,
    )


# Updates an existing financial goal through the API.
# This function exists to receive partial HTTP update input
# and delegate goal update logic to the service layer.
# Parameters:
# - goal_id: financial goal identifier from the URL path.
# - goal_data: validated partial request body containing updated goal data.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - GoalResponse containing the updated financial goal.
# Raises:
# - Domain exceptions propagated to the global exception handlers.
@router.patch(
    "/{goal_id}",
    response_model=GoalResponse,
    status_code=status.HTTP_200_OK,
)
def update_goal(
    goal_id: UUID,
    goal_data: GoalUpdate,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> GoalResponse:
    return goal_service.update_goal(
        db_session=db_session,
        goal_id=goal_id,
        goal_data=goal_data,
        user_id=current_user.id,
    )


# Deletes an existing financial goal through the API.
# This function exists to receive authenticated delete requests
# and delegate goal deletion to the service layer.
# Parameters:
# - goal_id: financial goal identifier from the URL path.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - None.
# Raises:
# - Domain exceptions propagated to the global exception handlers.
@router.delete(
    "/{goal_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_goal(
    goal_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> None:
    goal_service.delete_goal(
        db_session=db_session,
        goal_id=goal_id,
        user_id=current_user.id,
    )


# Creates a contribution or withdrawal transaction for a goal through the
# API, idempotently when client_request_id is sent.
# This function exists to receive validated HTTP input, delegate the
# atomic ledger write to the service layer, and translate the service's
# create-or-replay outcome into the HTTP status (VF-020B3): 201 when this
# request created the transaction, 200 when client_request_id identifies a
# transaction already created from the same payload (it is returned
# unchanged). The same key with a different payload (409) and a future
# effective_date (422) are raised by the service and mapped centrally.
# opening_balance is unreachable here - GoalTransactionCreate's type
# Literal only allows contribution and withdrawal.
# Parameters:
# - goal_id: financial goal identifier from the URL path.
# - transaction_data: validated request body containing transaction data.
# - response: FastAPI response, used only to downgrade 201 to 200 on replay.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - GoalTransactionResponse containing the saved transaction.
# Raises:
# - Domain exceptions propagated to the global exception handlers.
@router.post(
    "/{goal_id}/transactions",
    response_model=GoalTransactionCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        status.HTTP_201_CREATED: {
            "description": "A new goal transaction was created.",
        },
        status.HTTP_200_OK: {
            "model": GoalTransactionCreatedResponse,
            "description": (
                "Idempotent replay: client_request_id already identifies a "
                "goal transaction created from the same payload; it is "
                "returned and nothing new is created."
            ),
        },
    },
)
def create_goal_transaction(
    goal_id: UUID,
    transaction_data: GoalTransactionCreate,
    response: Response,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> GoalTransactionCreatedResponse:
    result = goal_service.create_or_replay_goal_transaction(
        db_session=db_session,
        goal_id=goal_id,
        transaction_data=transaction_data,
        user_id=current_user.id,
    )

    if not result.created:
        response.status_code = status.HTTP_200_OK

    # The warnings list is advisory: it is computed for this response only and
    # never stored (on a replay it is recomputed from the current state).
    return GoalTransactionCreatedResponse(
        **result.transaction.model_dump(),
        warnings=result.warnings,
    )


# Returns a goal's full transaction history through the API.
# This function exists to receive authenticated HTTP requests and delegate
# transaction history retrieval to the service layer. Another user's Goal
# behaves as not found, never leaking whether it exists.
# Parameters:
# - goal_id: financial goal identifier from the URL path.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - List of GoalTransactionResponse objects, newest first.
# Raises:
# - Domain exceptions propagated to the global exception handlers.
@router.get(
    "/{goal_id}/transactions",
    response_model=list[GoalTransactionResponse],
    status_code=status.HTTP_200_OK,
)
def get_goal_transactions(
    goal_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> list[GoalTransactionResponse]:
    return goal_service.get_goal_transactions(
        db_session=db_session,
        goal_id=goal_id,
        user_id=current_user.id,
    )


# Returns a read-only planning preview of one Goal (VF-GOALS-PLANNING-001).
# POST only because a hypothetical monthly_contribution may be supplied in the
# body; the handler performs no persistent write. Advisory, not a guarantee.
# Parameters:
# - goal_id: financial goal identifier from the URL path.
# - plan_request: optional body with a hypothetical monthly_contribution.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - GoalPlanResponse.
# Raises:
# - GoalNotFoundError (404) for a missing or foreign Goal.
@router.post(
    "/{goal_id}/plan",
    response_model=GoalPlanResponse,
    status_code=status.HTTP_200_OK,
)
def get_goal_plan(
    goal_id: UUID,
    plan_request: GoalPlanRequest = Body(default_factory=GoalPlanRequest),
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> GoalPlanResponse:
    return goal_service.get_goal_plan(
        db_session=db_session,
        goal_id=goal_id,
        user_id=current_user.id,
        plan_request=plan_request,
    )


# Compares a Goal's required installment with recorded history
# (VF-GOALS-PLANNING-002A).
# GET because it takes no input and performs no write. Advisory: recorded past
# activity, not a guarantee that a contribution is affordable.
# Parameters:
# - goal_id: financial goal identifier from the URL path.
# - current_user: authenticated user resolved from request authentication data.
# - db_session: active SQLAlchemy session injected by FastAPI.
# Returns:
# - GoalHistoryComparisonResponse.
# Raises:
# - GoalNotFoundError (404) for a missing or foreign Goal.
@router.get(
    "/{goal_id}/plan/history-comparison",
    response_model=GoalHistoryComparisonResponse,
    status_code=status.HTTP_200_OK,
)
def get_goal_history_comparison(
    goal_id: UUID,
    current_user: CurrentUser = Depends(get_current_user),
    db_session: Session = Depends(get_db_session),
) -> GoalHistoryComparisonResponse:
    return goal_service.get_goal_history_comparison(
        db_session=db_session,
        goal_id=goal_id,
        user_id=current_user.id,
    )
