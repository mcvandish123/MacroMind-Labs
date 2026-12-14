from typing import Annotated

from fastapi import APIRouter, Depends

from api.core.config import settings
from api.schemas.planner import ChampionCatalogResponse
from api.services.champion_catalog import ChampionCatalogProvider
from api.services.grid_champion_catalog import GridChampionCatalogProvider

router = APIRouter(tags=["champions"])


def get_champion_catalog_provider() -> ChampionCatalogProvider:
    return GridChampionCatalogProvider(settings.stl_data_dir)


@router.get("/champions", response_model=ChampionCatalogResponse)
def get_champions(
    provider: Annotated[ChampionCatalogProvider, Depends(get_champion_catalog_provider)],
) -> ChampionCatalogResponse:
    return provider.get_catalog()
