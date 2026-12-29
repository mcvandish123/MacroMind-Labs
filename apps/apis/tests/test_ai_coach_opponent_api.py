from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers import ai_coach
from api.routers.ai_coach import get_draft_history_provider
from api.services.ai_coach_opponent import build_history
from api.services.grid_database import GridDatabaseError

URL = "/ai-coach/opponent-action"


def make_history():
    game = {
        "game_id": "g1",
        "series_id": "s1",
        "started_at": datetime(2026, 1, 1),
        "blue_team_id": "A",
        "red_team_id": "B",
    }
    pick = {
        "game_id": "g1",
        "seq": 1,
        "team_id": "A",
        "action": "pick",
        "champion_id": "c1",
    }
    return build_history([game], [pick], [], [{"champion_id": "c1", "name": "One"}])


class StubProvider:
    def __init__(self, error=None):
        self.error = error

    def load(self):
        if self.error:
            raise self.error
        return make_history()


@pytest.fixture(autouse=True)
def clear_overrides():
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()


def client(provider):
    app.dependency_overrides[get_draft_history_provider] = lambda: provider
    return TestClient(app)


def body(**changes):
    return {
        "series": {
            "blue_team": "A",
            "red_team": "B",
            "best_of": 3,
            "fearless": True,
        },
        "draft": {"game_number": 1, "actions": []},
        "team_id": "team_a",
        "kind": "pick",
        "team_grid_id": "A",
        "user_grid_id": "B",
        "seed": 1,
    } | changes


def test_returns_the_engine_choice():
    response = client(StubProvider()).post(URL, json=body())
    assert response.status_code == 200
    assert response.json()["choice"]["champion_id"] == "c1"
    assert response.json()["status"] == "limited"


def test_unknown_user_grid_id_is_accepted():
    response = client(StubProvider()).post(URL, json=body(user_grid_id="unknown-team"))

    assert response.status_code == 200
    assert response.json()["choice"]["champion_id"] == "c1"


def test_database_failure_is_503():
    provider = StubProvider(GridDatabaseError("The database is unavailable."))
    assert client(provider).post(URL, json=body()).status_code == 503


@pytest.mark.parametrize("changes", [{"kind": "swap"}, {"team_id": "team_c"}])
def test_invalid_request_is_422(changes):
    assert client(StubProvider()).post(URL, json=body(**changes)).status_code == 422


def test_route_is_in_openapi():
    assert URL in client(StubProvider()).get("/openapi.json").json()["paths"]


def test_draft_history_provider_dependency_returns_the_cached_instance(monkeypatch):
    constructed = []

    class FakeProvider:
        def __init__(self, database_url):
            constructed.append(database_url)

    get_draft_history_provider.cache_clear()
    monkeypatch.setattr(ai_coach, "DraftHistoryProvider", FakeProvider)
    try:
        first = get_draft_history_provider()
        second = get_draft_history_provider()
    finally:
        get_draft_history_provider.cache_clear()

    assert first is second
    assert len(constructed) == 1


def test_response_includes_null_role_when_history_has_no_role_data():
    response = client(StubProvider()).post(URL, json=body())

    assert response.status_code == 200
    assert response.json()["choice"]["estimated_role"] is None
    assert response.json()["options"][0]["estimated_role"] is None


def test_before_game_id_limits_the_history():
    # g1 is the only recorded game, so nothing is known before it.
    known = client(StubProvider()).post(URL, json=body(before_game_id="g2")).json()
    first = client(StubProvider()).post(URL, json=body(before_game_id="g1")).json()

    assert "1 of 1 recent games" in known["choice"]["reasons"][0]
    assert first["status"] == "limited"
    assert first["choice"]["reasons"] == [
        "No recorded games support this pick. It is a guess."
    ]


def test_gaps_in_earlier_games_are_accepted():
    earlier = {"game_number": 2, "winner": "team_a", "actions": []}

    response = client(StubProvider()).post(
        URL,
        json=body(completed_games=[earlier], draft={"game_number": 4, "actions": []}),
    )

    assert response.json()["choice"]["champion_id"] == "c1"
