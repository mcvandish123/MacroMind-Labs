from fastapi import APIRouter

from api.schemas.planner import (
    ActionValidationRequest,
    ActionValidationResult,
    GameCompletionRequest,
    GameCompletionResult,
)
from api.services.draft_rules import complete_game, validate_action

router = APIRouter(prefix="/planner", tags=["planner"])


@router.post("/validate-action", response_model=ActionValidationResult)
def validate_draft_action(request: ActionValidationRequest) -> ActionValidationResult:
    return validate_action(request)


@router.post("/complete-game", response_model=GameCompletionResult)
def complete_draft_game(request: GameCompletionRequest) -> GameCompletionResult:
    return complete_game(request)
