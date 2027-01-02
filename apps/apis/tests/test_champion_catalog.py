from fastapi.testclient import TestClient

from api.main import app
from api.routers.champions import get_champion_catalog_provider
from api.schemas.planner import ChampionCatalogItem, ChampionCatalogResponse
from api.services.champion_catalog import SupabaseChampionCatalogProvider


def test_catalog_lists_database_champions(monkeypatch) -> None:
    provider = SupabaseChampionCatalogProvider("unused")
    monkeypatch.setattr(
        provider,
        "_query",
        lambda sql: [{"id": "c1", "name": "One", "roles": ["top", "mid"]}],
    )

    response = provider.get_catalog()

    assert response.status == "available"
    assert [(c.id, c.name) for c in response.champions] == [("c1", "One")]
    assert response.champions[0].roles == ["Top", "Mid"]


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
                "roles": [],
            }
        ],
        "error_code": None,
        "message": None,
    }


def test_champion_roles_are_passed_through_and_normalized() -> None:
    champion = ChampionCatalogItem(
        id="champion-1",
        name="Champion One",
        roles=["Top", "jungle", "Support", "Unknown", "top"],
    )

    assert champion.roles == ["Top", "Jungle", "Support"]


def test_champion_roles_normalize_delimited_strings_and_aliases() -> None:
    champion = ChampionCatalogItem(
        id="champion-1",
        name="Champion One",
        roles="top/jg|middle,adc,sup,unrecognized",
    )

    assert champion.roles == ["Top", "Jungle", "Mid", "Bot", "Support"]


def test_champion_roles_fall_back_to_legacy_role() -> None:
    champion = ChampionCatalogItem(
        id="champion-1", name="Champion One", role="jungler"
    )

    assert champion.roles == ["Jungle"]


def test_champion_roles_default_to_empty_when_missing_or_unknown() -> None:
    missing = ChampionCatalogItem(id="champion-1", name="Champion One")
    unknown = ChampionCatalogItem(
        id="champion-2", name="Champion Two", roles=["unknown"]
    )

    assert missing.roles == []
    assert unknown.roles == []


class _StubProvider:
    def __init__(self, response: ChampionCatalogResponse):
        self.response = response

    def get_catalog(self) -> ChampionCatalogResponse:
        return self.response
