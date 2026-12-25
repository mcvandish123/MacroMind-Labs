from typing import Annotated

from fastapi import APIRouter, Depends, Query

from api.routers.scouting import get_scouting_stats_service
from api.routers.teams import get_player_pools_provider
from api.schemas.ai_coach import CritiqueRequest, CritiqueResult, OpponentTendencies
from api.services.ai_coach_critique import critique_draft
from api.services.ai_coach_tendencies import get_opponent_tendencies
from api.services.player_pools import PlayerPoolsProvider
from api.services.scouting_stats import ScoutingStatsService

router = APIRouter(prefix="/ai-coach", tags=["ai-coach"])

ScoutingService = Annotated[ScoutingStatsService, Depends(get_scouting_stats_service)]
PoolsProvider = Annotated[PlayerPoolsProvider, Depends(get_player_pools_provider)]


@router.get("/tendencies", response_model=OpponentTendencies)
def get_tendencies(
    team_id: Annotated[str, Query(min_length=1, max_length=128, pattern=r".*\S.*")],
    service: ScoutingService,
) -> OpponentTendencies:
    """Comfort-pick usage by game number for one team for the Opponent Tendencies Chart"""
    return get_opponent_tendencies(team_id, service)


@router.post("/critique", response_model=CritiqueResult)
def post_critique(
    request: CritiqueRequest,
    scouting: ScoutingService,
    pools: PoolsProvider,
) -> CritiqueResult:
    """Critique a finished practice draft. Every point cites facts from GRID data."""
    return critique_draft(request, pools, scouting)
