import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from api.core.config import settings
from api.schemas.pools import GridTeam, TeamFirstPicks, TeamPools
from api.services.grid_database import GridDatabaseError
from api.services.player_pools import PlayerPoolsProvider

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/teams", tags=["teams"])


def get_player_pools_provider() -> PlayerPoolsProvider:
    return PlayerPoolsProvider(settings.database_url)


Provider = Annotated[PlayerPoolsProvider, Depends(get_player_pools_provider)]


@router.get("", response_model=list[GridTeam])
def get_teams(provider: Provider) -> list[GridTeam]:
    """List GRID League of Legends teams with at least one valid game."""
    try:
        return provider.get_teams()
    except GridDatabaseError as error:
        raise _unavailable(error) from error


@router.get("/{team_id}/pools", response_model=TeamPools)
def get_team_pools(team_id: str, provider: Provider) -> TeamPools:
    """Return each current player's champions observed in GRID games."""
    try:
        pools = provider.get_pools(team_id)
    except GridDatabaseError as error:
        raise _unavailable(error) from error
    if pools is None:
        raise HTTPException(status_code=404, detail="No GRID games found for this team")
    return pools


@router.get("/{team_id}/first-picks", response_model=TeamFirstPicks)
def get_team_first_picks(team_id: str, provider: Provider) -> TeamFirstPicks:
    """Return the team's first picks in its latest valid GRID games."""
    try:
        first_picks = provider.get_first_picks(team_id)
    except GridDatabaseError as error:
        raise _unavailable(error) from error
    if first_picks is None:
        raise HTTPException(status_code=404, detail="No GRID drafts found for this team")
    return first_picks


def _unavailable(error: GridDatabaseError) -> HTTPException:
    logger.warning("Player pools unavailable: %s", error, exc_info=error.__cause__)
    return HTTPException(status_code=503, detail=str(error))
