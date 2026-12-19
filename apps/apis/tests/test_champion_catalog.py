from pathlib import Path

from fastapi.testclient import TestClient

from api.main import app
from api.routers.champions import get_champion_catalog_provider
from api.schemas.planner import ChampionCatalogResponse
from api.services.grid_champion_catalog import GridChampionCatalogProvider


def _write_csv(path: Path, contents: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(contents, encoding="utf-8")


def test_grid_catalog_includes_only_champions_in_lol_series(tmp_path: Path) -> None:
    _write_csv(
        tmp_path / "meta" / "characters.csv",
        "character_id,name,games_played\nlol-1,Champion One,5\nval-1,Agent One,3\n",
    )
    _write_csv(tmp_path / "lol" / "series.csv", "series_id\nlol-series\n")
    _write_csv(
        tmp_path / "meta" / "rosters.csv",
        "series_id,character_id\nlol-series,lol-1\nlol-series,\nval-series,val-1\n",
    )

    response = GridChampionCatalogProvider(tmp_path).get_catalog()

    assert response.status == "available"
    assert [champion.model_dump() for champion in response.champions] == [
        {
            "id": "lol-1",
            "name": "Champion One",
            "portrait_url": None,
            "role": None,
        }
    ]


def test_grid_catalog_reports_missing_metadata(tmp_path: Path) -> None:
    response = GridChampionCatalogProvider(tmp_path).get_catalog()

    assert response.status == "unavailable"
    assert response.error_code == "missing_metadata"
    assert response.champions == []


def test_grid_catalog_reports_invalid_metadata(tmp_path: Path) -> None:
    _write_csv(tmp_path / "meta" / "characters.csv", "id,name\nchampion-1,Champion One\n")
    _write_csv(tmp_path / "lol" / "series.csv", "series_id\nlol-series\n")
    _write_csv(tmp_path / "meta" / "rosters.csv", "series_id,character_id\nlol-series,champion-1\n")

    response = GridChampionCatalogProvider(tmp_path).get_catalog()

    assert response.status == "unavailable"
    assert response.error_code == "invalid_metadata"
    assert response.champions == []


def test_champion_endpoint_returns_typed_provider_response() -> None:
    expected = ChampionCatalogResponse(
        status="available",
        champions=[{"id": "champion-1", "name": "Champion One"}],
    )
    app.dependency_overrides[get_champion_catalog_provider] = lambda: _StubProvider(expected)
    try:
        response = TestClient(app).get("/champions")
    finally:
        app.dependency_overrides.pop(get_champion_catalog_provider, None)

    assert response.status_code == 200
    assert response.json() == {
        "status": "available",
        "champions": [
            {
                "id": "champion-1",
                "name": "Champion One",
                "portrait_url": None,
                "role": None,
            }
        ],
        "error_code": None,
        "message": None,
    }


class _StubProvider:
    def __init__(self, response: ChampionCatalogResponse):
        self.response = response

    def get_catalog(self) -> ChampionCatalogResponse:
        return self.response
