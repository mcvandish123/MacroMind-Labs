from fastapi.testclient import TestClient

from api.main import app
from api.routers.champions import get_champion_catalog_provider
from api.schemas.planner import ChampionCatalogResponse
from api.services.champion_catalog import SupabaseChampionCatalogProvider


def test_catalog_lists_database_champions(monkeypatch) -> None:
    provider = SupabaseChampionCatalogProvider("unused")
    monkeypatch.setattr(provider, "_query", lambda sql: [{"id": "c1", "name": "One"}])

    response = provider.get_catalog()

    assert response.status == "available"
    assert [(c.id, c.name) for c in response.champions] == [("c1", "One")]


def test_catalog_reports_an_empty_table(monkeypatch) -> None:
    provider = SupabaseChampionCatalogProvider("unused")
    monkeypatch.setattr(provider, "_query", lambda sql: [])

    assert provider.get_catalog().status == "empty"


def test_catalog_reports_a_missing_database() -> None:
    response = SupabaseChampionCatalogProvider(None).get_catalog()

    assert response.status == "unavailable"
    assert response.error_code == "missing_metadata"
    assert response.champions == []


def test_champion_endpoint_returns_typed_provider_response() -> None:
    expected = ChampionCatalogResponse(
        status="available",
        champions=[{"id": "champion-1", "name": "Champion One"}],
    )
    app.dependency_overrides[get_champion_catalog_provider] = lambda: _StubProvider(
        expected
    )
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
