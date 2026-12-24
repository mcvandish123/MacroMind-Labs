"""Tests for the AI Rival Coach endpoints.

Synthetic data only: no GRID files, no database, no Groq.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers import ai_coach as ai_coach_router
from api.routers.scouting import get_scouting_stats_service
from api.schemas.ai_coach import GameNumberUsage, OpponentTendencies
from api.schemas.scouting import (
    ChampionObservation,
    FearlessFallbackAnalysis,
    RecentChanges,
    ScoutingConfidence,
    ScoutingCoverage,
    ScoutingReport,
    ScoutingReportFilters,
    ScoutingSampleCounts,
)


class _StubScouting:
    """Stands in for ScoutingStatsService and records its calls."""

    def __init__(self, report: ScoutingReport, *, by_game=None):
        self.report = report
        self.by_game = by_game or {}
        self.calls: list[tuple[str, dict]] = []

    def get_report(self, team_id, **filters):
        self.calls.append((team_id, filters))
        return self.by_game.get(filters.get("game_number"), self.report)


def _report(*, tier="insufficient_data", games=2, picks=None) -> ScoutingReport:
    return ScoutingReport(
        status="available",
        team_id="opponent",
        team_name="Beta",
        filters=ScoutingReportFilters(),
        picks=[] if picks is None else picks,
        bans=[],
        samples=ScoutingSampleCounts(
            team_games_considered=games,
            filter_matched_team_games=games,
            pick_denominator=games,
            ban_denominator=games,
        ),
        coverage=ScoutingCoverage(
            indexed_series=1,
            series_with_valid_sessions=1,
            unavailable_series=0,
            partial_series=0,
            complete_draft_games=games,
            partial_draft_games=0,
            missing_draft_games=0,
            games_without_dates=0,
            games_without_side=0,
            games_without_pre_game_score=0,
        ),
        pick_confidence=ScoutingConfidence(
            tier=tier, sample_size=games, methodology="test"
        ),
        ban_confidence=ScoutingConfidence(
            tier=tier, sample_size=games, methodology="test"
        ),
        recent_changes=RecentChanges(
            status="unavailable", recent_games=0, previous_games=0
        ),
        fearless_fallback=FearlessFallbackAnalysis(message="test"),
    )


def _ok_tendencies(team_id="opponent") -> OpponentTendencies:
    return OpponentTendencies(
        status="ok",
        team_id=team_id,
        team_name="Beta",
        by_game=[
            GameNumberUsage(
                game_number=number,
                usage=0.5,
                comfort_picks_used=25,
                total_picks=50,
                sample_size=10,
                confidence="low",
            )
            for number in range(1, 6)
        ],
        sample_size=40,
        confidence="medium",
        insight="Comfort-pick usage is highest in Game 1 (50%) and lowest in Game 2 (50%).",
    )


@pytest.fixture
def client() -> Iterator[TestClient]:
    app.dependency_overrides.clear()
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.clear()


def test_tendencies_is_documented_in_openapi(client):
    operation = app.openapi()["paths"]["/ai-coach/tendencies"]["get"]

    assert "ai-coach" in operation["tags"]
    team_id = next(
        parameter
        for parameter in operation["parameters"]
        if parameter["name"] == "team_id"
    )
    assert team_id["in"] == "query"
    assert team_id["required"] is True


def test_tendencies_returns_the_service_result(client, monkeypatch):
    stub = _StubScouting(_report())
    app.dependency_overrides[get_scouting_stats_service] = lambda: stub
    calls = []

    def fake_tendencies(team_id, scouting_service):
        calls.append((team_id, scouting_service))
        return _ok_tendencies(team_id)

    monkeypatch.setattr(ai_coach_router, "get_opponent_tendencies", fake_tendencies)

    response = client.get("/ai-coach/tendencies", params={"team_id": "opponent"})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert [bar["game_number"] for bar in body["by_game"]] == [1, 2, 3, 4, 5]
    assert body["by_game"][0]["usage"] == 0.5
    assert calls == [("opponent", stub)]


def test_tendencies_uses_the_shared_scouting_service(client):
    stub = _StubScouting(_report(tier="insufficient_data", games=2))
    app.dependency_overrides[get_scouting_stats_service] = lambda: stub

    response = client.get("/ai-coach/tendencies", params={"team_id": "opponent"})

    assert response.status_code == 200
    assert response.json()["status"] == "insufficient_data"
    assert response.json()["message"]
    assert stub.calls[0] == ("opponent", {})


def test_tendencies_passes_whitespace_padded_team_id_unchanged(client):
    stub = _StubScouting(_report())
    app.dependency_overrides[get_scouting_stats_service] = lambda: stub
    team_id = " 47351 "

    response = client.get("/ai-coach/tendencies", params={"team_id": team_id})

    assert response.status_code == 200
    assert stub.calls == [
        (team_id, {}),
        *[(team_id, {"game_number": number}) for number in range(1, 6)],
    ]


def test_tendencies_response_matches_schema_with_null_usage(client):
    overall = _report(
        tier="low",
        games=1,
        picks=[
            ChampionObservation(
                champion_id="comfort",
                champion_name="Comfort Champion",
                count=1,
                denominator=1,
                rate=1,
                sample_size=1,
                confidence="low",
            )
        ],
    )
    no_games = _report(tier="insufficient_data", games=0)
    stub = _StubScouting(overall, by_game={number: no_games for number in range(1, 6)})
    app.dependency_overrides[get_scouting_stats_service] = lambda: stub

    response = client.get("/ai-coach/tendencies", params={"team_id": "opponent"})

    assert response.status_code == 200
    result = OpponentTendencies.model_validate(response.json())
    assert result.model_dump() == response.json()
    assert result.status == "ok"
    assert [bar.usage for bar in result.by_game] == [None] * 5


@pytest.mark.parametrize("status", ["insufficient_data", "unavailable"])
def test_tendencies_passes_non_ok_statuses_through_as_200(client, monkeypatch, status):
    app.dependency_overrides[get_scouting_stats_service] = lambda: _StubScouting(
        _report()
    )
    result = OpponentTendencies(
        status=status,
        team_id="opponent",
        sample_size=0,
        confidence="insufficient_data",
        message="Shown to the coach.",
    )
    monkeypatch.setattr(
        ai_coach_router, "get_opponent_tendencies", lambda *args: result
    )

    response = client.get("/ai-coach/tendencies", params={"team_id": "opponent"})

    assert response.status_code == 200
    assert response.json()["status"] == status
    assert response.json()["message"] == "Shown to the coach."


@pytest.mark.parametrize(
    "params",
    [{}, {"team_id": ""}, {"team_id": "   "}, {"team_id": "x" * 129}],
    ids=["missing", "empty", "blank", "too-long"],
)
def test_tendencies_rejects_invalid_team_id(client, params):
    app.dependency_overrides[get_scouting_stats_service] = lambda: _StubScouting(
        _report()
    )

    response = client.get("/ai-coach/tendencies", params=params)

    assert response.status_code == 422
