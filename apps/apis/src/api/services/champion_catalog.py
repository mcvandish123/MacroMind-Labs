import logging
from typing import Protocol

from api.schemas.planner import ChampionCatalogItem, ChampionCatalogResponse
from api.services.grid_database import GridDatabase, GridDatabaseError

logger = logging.getLogger(__name__)

CHAMPIONS_SQL = "select champion_id as id, name from grid.champions order by lower(name), champion_id"


class ChampionCatalogProvider(Protocol):
    def get_catalog(self) -> ChampionCatalogResponse: ...


class SupabaseChampionCatalogProvider(GridDatabase):
    def get_catalog(self) -> ChampionCatalogResponse:
        try:
            rows = self._query(CHAMPIONS_SQL)
        except GridDatabaseError as error:
            logger.warning(
                "Champion catalog unavailable: %s", error, exc_info=error.__cause__
            )
            return ChampionCatalogResponse(
                status="unavailable",
                error_code="missing_metadata",
                message=f"Champions could not be loaded. {error}",
            )
        if not rows:
            return ChampionCatalogResponse(
                status="empty",
                message="No League of Legends champions were found in the GRID database.",
            )
        return ChampionCatalogResponse(
            status="available", champions=[ChampionCatalogItem(**row) for row in rows]
        )
