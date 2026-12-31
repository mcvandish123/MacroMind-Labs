import logging
from functools import lru_cache
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query

from api.core.config import settings
from api.routers.scouting import get_scouting_stats_service
from api.routers.teams import get_player_pools_provider
from api.schemas.ai_coach import (
    ChatRequest,
    ChatResponse,
    CritiqueRequest,
    CritiqueResult,
    OpponentTendencies,
    PracticeGame,
    PracticeSeries,
)
from api.schemas.ai_coach_opponent import (
    OpponentActionRequest,
    OpponentActionResponse,
)
from api.services.ai_coach_chat import chat_with_opponent
from api.services.ai_coach_critique import critique_draft
from api.services.ai_coach_matches import AiCoachMatchesProvider
from api.services.ai_coach_opponent import DraftHistoryProvider, choose_action
from api.services.ai_coach_tendencies import get_opponent_tendencies
from api.services.grid_database import GridDatabaseError
from api.services.player_pools import PlayerPoolsProvider
from api.services.scouting_database import ScoutingDatabaseProvider
from api.services.scouting_stats import ScoutingStatsService

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/ai-coach", tags=["ai-coach"])


def get_matches_provider() -> AiCoachMatchesProvider:
    return AiCoachMatchesProvider(settings.database_url)


@lru_cache(maxsize=1)
def get_draft_history_provider() -> DraftHistoryProvider:
    # One shared instance, so the history is loaded once and then reused.
    return DraftHistoryProvider(settings.database_url)


@lru_cache(maxsize=1)
def get_database_scouting_service() -> ScoutingStatsService:
    # One shared instance, so the games are loaded once and then reused.
    return ScoutingStatsService(ScoutingDatabaseProvider(settings.database_url))


def get_coach_scouting_service(
    files_service: Annotated[ScoutingStatsService, Depends(get_scouting_stats_service)],
) -> ScoutingStatsService:
    """The database when there is one, because the GRID files take minutes to load."""
    return get_database_scouting_service() if settings.database_url else files_service


ScoutingService = Annotated[ScoutingStatsService, Depends(get_coach_scouting_service)]
PoolsProvider = Annotated[PlayerPoolsProvider, Depends(get_player_pools_provider)]
MatchesProvider = Annotated[AiCoachMatchesProvider, Depends(get_matches_provider)]
HistoryProvider = Annotated[DraftHistoryProvider, Depends(get_draft_history_provider)]

TeamIdQuery = Annotated[str, Query(min_length=1, max_length=128, pattern=r".*\S.*")]


@router.post("/chat", response_model=ChatResponse)
def post_chat(request: ChatRequest, scouting: ScoutingService) -> ChatResponse:
    """Send the question, draft and scouting facts to the configured LLM.

    Cited evidence links to computed facts but does not prove every generated claim.
    """
    try:
        return chat_with_opponent(request, scouting)
    except GridDatabaseError as error:
        raise _database_unavailable(error) from error


@router.get("/tendencies", response_model=OpponentTendencies)
def get_tendencies(
    team_id: TeamIdQuery, service: ScoutingService, pools: PoolsProvider
) -> OpponentTendencies:
    """Comfort-pick usage by game number for one team for the Opponent Tendencies Chart"""
    try:
        return get_opponent_tendencies(team_id, service, pools)
    except GridDatabaseError as error:
        raise _database_unavailable(error) from error


@router.post("/critique", response_model=CritiqueResult)
def post_critique(
    request: CritiqueRequest,
    scouting: ScoutingService,
    pools: PoolsProvider,
) -> CritiqueResult:
    """Critique a finished practice draft. Every point cites facts from GRID data."""
    try:
        return critique_draft(request, pools, scouting)
    except GridDatabaseError as error:
        raise _database_unavailable(error) from error


@router.post("/opponent-action", response_model=OpponentActionResponse)
def post_opponent_action(
    request: OpponentActionRequest, provider: HistoryProvider
) -> OpponentActionResponse:
    """The practice opponent's next pick or ban, with the numbers behind it."""
    try:
        history = provider.load()
    except GridDatabaseError as error:
        raise _database_unavailable(error) from error
    return choose_action(request, history)


@router.get("/series", response_model=list[PracticeSeries])
def get_series(
    provider: MatchesProvider, team_id: TeamIdQuery | None = None
) -> list[PracticeSeries]:
    """Series for the "Match to practice" dropdown, newest first; optionally one team's."""
    try:
        return provider.list_series(team_id)
    except GridDatabaseError as error:
        raise _database_unavailable(error) from error


@router.get("/series/{series_id}/games", response_model=list[PracticeGame])
def get_series_games(series_id: str, provider: MatchesProvider) -> list[PracticeGame]:
    """The valid games of one series, in order, for the "Game" dropdown."""
    try:
        games = provider.list_games(series_id)
    except GridDatabaseError as error:
        raise _database_unavailable(error) from error
    if not games:
        raise HTTPException(
            status_code=404, detail="No valid games found for this series"
        )
    return games


def _database_unavailable(error: GridDatabaseError) -> HTTPException:
    logger.warning(
        "AI Coach match data unavailable: %s", error, exc_info=error.__cause__
    )
    return HTTPException(status_code=503, detail=str(error))
