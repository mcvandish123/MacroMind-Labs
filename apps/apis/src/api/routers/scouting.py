from typing import Annotated

from fastapi import APIRouter, Depends, Query

from api.schemas.scouting import (
    ScoutingGameSummary,
    ScoutingMatchup,
    ScoutingReport,
    ScoutingSide,
    ScoutingSituations,
    ScoutingSummaryNormalizeRequest,
    ScoutingTeamsResponse,
)
from api.services.data_loader import GridDataLoader
from api.services.scouting_stats import ScoutingStatsService

router = APIRouter(prefix="/scouting", tags=["scouting"])
stats_service = ScoutingStatsService(GridDataLoader())


def get_scouting_stats_service() -> ScoutingStatsService:
    return stats_service


@router.get("/teams", response_model=ScoutingTeamsResponse)
def get_scouting_teams(
    service: Annotated[ScoutingStatsService, Depends(get_scouting_stats_service)],
) -> ScoutingTeamsResponse:
    """List name-labeled GRID teams available for historical report selection."""
    return service.get_teams()


@router.get("/report", response_model=ScoutingReport)
def get_scouting_report(
    team_id: Annotated[str, Query(min_length=1, max_length=128, pattern=r".*\S.*")],
    *,
    side: ScoutingSide | None = None,
    game_number: Annotated[int | None, Query(ge=1)] = None,
    score_before: Annotated[str | None, Query(pattern=r"^\d{1,3}-\d{1,3}$")] = None,
    service: Annotated[ScoutingStatsService, Depends(get_scouting_stats_service)],
) -> ScoutingReport:
    """Return sample-aware historical observations for one GRID team identifier."""
    return service.get_report(
        team_id,
        side=side,
        game_number=game_number,
        score_before=score_before,
    )


@router.get("/situations", response_model=ScoutingSituations)
def get_scouting_situations(
    team_id: Annotated[str, Query(min_length=1, max_length=128, pattern=r".*\S.*")],
    *,
    limit: Annotated[int, Query(ge=1, le=10)] = 5,
    service: Annotated[ScoutingStatsService, Depends(get_scouting_stats_service)],
) -> ScoutingSituations:
    """Return one team's top picks and bans split by side, game number and series standing."""
    return service.get_situations(team_id, limit=limit)


@router.get("/matchup", response_model=ScoutingMatchup)
def get_scouting_matchup(
    team_a_id: Annotated[str, Query(min_length=1, max_length=128, pattern=r".*\S.*")],
    team_b_id: Annotated[str, Query(min_length=1, max_length=128, pattern=r".*\S.*")],
    *,
    game_number: Annotated[int | None, Query(ge=1)] = None,
    team_a_side: ScoutingSide | None = None,
    service: Annotated[ScoutingStatsService, Depends(get_scouting_stats_service)],
) -> ScoutingMatchup:
    """Return historical draft tendencies and sample confidence for a matchup."""
    return service.get_matchup(
        team_a_id,
        team_b_id,
        game_number=game_number,
        team_a_side=team_a_side,
    )


@router.post("/summaries/normalize", response_model=ScoutingGameSummary)
def normalize_game_summary(request: ScoutingSummaryNormalizeRequest) -> ScoutingGameSummary:
    """Validate the shape of an official Planner completion for browser-local storage."""
    return ScoutingGameSummary(
        series_id=request.series_id,
        game_number=request.completed_game.game_number,
        completed_game=request.completed_game,
        score=request.score,
        confidence=request.confidence,
    )