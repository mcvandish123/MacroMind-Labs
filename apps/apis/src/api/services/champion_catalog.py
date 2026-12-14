from typing import Protocol

from api.schemas.planner import ChampionCatalogResponse


class ChampionCatalogProvider(Protocol):
    def get_catalog(self) -> ChampionCatalogResponse: ...
