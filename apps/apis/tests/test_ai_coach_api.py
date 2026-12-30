"""Tests for the AI Rival Coach endpoints.

Synthetic data only: no GRID files, no database, no Groq.
"""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers import ai_coach as ai_coach_router
from api.routers.ai_coach import get_matches_provider
from api.routers.scouting import get_scouting_stats_service
from api.routers.teams import get_player_pools_provider
from api.schemas.ai_coach import (
    ChatEvidence,
    ChatRequest,
    ChatResponse,
    CritiqueItem,
    CritiqueRequest,
    CritiqueResult,
    GameNumberUsage,
    OpponentTendencies,
    PracticeGame,
    PracticeSeries,
    PracticeTeam,
)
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
from api.services import ai_coach_chat as ai_coach_chat_service
from api.services import ai_coach_critique as ai_coach_critique_service
from api.services import llm as llm_service
from api.services.grid_database import GridDatabaseError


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


def _critique_body():
    return {
        "game_id": "game-1",
        "game_number": 3,
        "coach_team_id": "coach",
        "opponent_team_id": "opponent",
        "coach_picks": [
            {"champion_id": f"coach-{index}", "role": role}
            for index, role in enumerate(
                ("Top", "Jungle", "Mid", "Bot", "Support"), start=1
            )
        ],
        "coach_bans": ["coach-ban"],
        "opponent_picks": [
            {"champion_id": f"opponent-{index}", "role": role}
            for index, role in enumerate(
                ("Top", "Jungle", "Mid", "Bot", "Support"), start=1
            )
        ],
        "opponent_bans": ["opponent-ban"],
        "fearless_locked": [],
    }


class _StubPools:
    """Stands in for PlayerPoolsProvider and records its calls."""

    def __init__(self, pools=None):
        self.pools = pools
        self.calls: list[str] = []

    def get_pools(self, team_id):
        self.calls.append(team_id)
        return self.pools


class _StubMatches:
    """Stands in for AiCoachMatchesProvider and records its calls."""

    def __init__(self, *, series=None, games=None, error_on=None):
        self.series = [] if series is None else series
        self.games = [] if games is None else games
        self.error_on = error_on
        self.series_calls: list[str | None] = []
        self.game_calls: list[str] = []

    def list_series(self, team_id=None):
        self.series_calls.append(team_id)
        if self.error_on == "series":
            raise GridDatabaseError("Synthetic database failure")
        return self.series

    def list_games(self, series_id):
        self.game_calls.append(series_id)
        if self.error_on == "games":
            raise GridDatabaseError("Synthetic database failure")
        return self.games


def _practice_series(series_id="s1"):
    return PracticeSeries(
        series_id=series_id,
        event="Synthetic Cup",
        stage=None,
        scheduled_start=None,
        best_of=3,
        games_played=2,
        team_a=PracticeTeam(team_id="t1", name="Alpha"),
        team_b=PracticeTeam(team_id="t2", name="Beta"),
    )


def _practice_game(game_id, game_number):
    return PracticeGame(
        game_id=game_id,
        game_number=game_number,
        blue=PracticeTeam(team_id="t1", name="Alpha"),
        red=PracticeTeam(team_id="t2", name="Beta"),
        winner_team_id="t1",
        started_at=None,
    )


def _override_matches_provider(provider):
    app.dependency_overrides[get_matches_provider] = lambda: provider


def _override_critique_dependencies(scouting, pools):
    app.dependency_overrides[get_scouting_stats_service] = lambda: scouting
    app.dependency_overrides[get_player_pools_provider] = lambda: pools


def _chat_body():
    return {
        "question": "What do they favor?",
        "opponent_team_id": "opponent",
        "current_draft": [
            {
                "kind": "pick",
                "team_id": "team_a",
                "champion_id": "draft-pick",
                "role": "Mid",
            }
        ],
    }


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
    pools = object()
    app.dependency_overrides[get_scouting_stats_service] = lambda: stub
    app.dependency_overrides[get_player_pools_provider] = lambda: pools
    calls = []

    def fake_tendencies(team_id, scouting_service, pools_provider):
        calls.append((team_id, scouting_service, pools_provider))
        return _ok_tendencies(team_id)

    monkeypatch.setattr(ai_coach_router, "get_opponent_tendencies", fake_tendencies)

    response = client.get("/ai-coach/tendencies", params={"team_id": "opponent"})

    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert [bar["game_number"] for bar in body["by_game"]] == [1, 2, 3, 4, 5]
    assert body["by_game"][0]["usage"] == 0.5
    assert calls == [("opponent", stub, pools)]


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


def test_critique_passes_result_through_with_parsed_request_and_dependencies(
    client, monkeypatch
):
    scouting = _StubScouting(_report())
    pools = _StubPools()
    _override_critique_dependencies(scouting, pools)
    body = _critique_body()
    request = CritiqueRequest.model_validate(body)
    result = CritiqueResult(
        status="ok",
        strengths=[
            CritiqueItem(
                point="Strong opening draft.",
                evidence=["A mid pick matches the recorded pool."],
                confidence="low",
            )
        ],
        problems=[
            CritiqueItem(
                point="The opponent has a repeated pick.",
                evidence=["The opponent picked it in four games."],
                confidence="medium",
            )
        ],
        takeaway="Keep the draft focused.",
    )
    calls = []

    def fake_critique_draft(*args):
        calls.append(args)
        return result

    monkeypatch.setattr(ai_coach_router, "critique_draft", fake_critique_draft)

    response = client.post("/ai-coach/critique", json=body)

    assert response.status_code == 200
    assert response.json() == result.model_dump(mode="json")
    assert calls == [(request, pools, scouting)]


@pytest.mark.parametrize("status", ["insufficient_data", "unavailable"])
def test_critique_passes_non_ok_statuses_through_as_200(client, monkeypatch, status):
    scouting = _StubScouting(_report())
    pools = _StubPools()
    _override_critique_dependencies(scouting, pools)
    result = CritiqueResult(status=status, message="Shown to the coach.")
    monkeypatch.setattr(ai_coach_router, "critique_draft", lambda *args: result)

    response = client.post("/ai-coach/critique", json=_critique_body())

    assert response.status_code == 200
    assert response.json()["status"] == status
    assert response.json()["message"] == "Shown to the coach."


def test_critique_real_wiring_short_circuits_without_sufficient_scouting_data(
    client, monkeypatch
):
    scouting = _StubScouting(_report(tier="insufficient_data"))
    pools = _StubPools()
    _override_critique_dependencies(scouting, pools)

    def fail_if_chat_called(*args, **kwargs):
        raise AssertionError("chat must not be called for insufficient data")

    monkeypatch.setattr(llm_service, "chat", fail_if_chat_called)
    monkeypatch.setattr(ai_coach_critique_service, "chat", fail_if_chat_called)
    monkeypatch.setattr(
        ai_coach_critique_service.critique_draft,
        "__defaults__",
        (fail_if_chat_called, None),
    )

    response = client.post("/ai-coach/critique", json=_critique_body())

    assert response.status_code == 200
    assert response.json()["status"] == "insufficient_data"
    assert pools.calls == ["coach"]
    # Too few Game 3s, so all of the opponent's games are tried before giving up.
    assert scouting.calls == [("opponent", {"game_number": 3}), ("opponent", {})]


@pytest.mark.parametrize(
    "invalid_draft",
    ["missing_body", "four_coach_picks", "invalid_role", "game_number_six"],
)
def test_critique_rejects_invalid_drafts_with_422(client, invalid_draft):
    scouting = _StubScouting(_report())
    pools = _StubPools()
    _override_critique_dependencies(scouting, pools)
    body = _critique_body()
    request_kwargs = {"json": body}
    if invalid_draft == "missing_body":
        request_kwargs = {}
    elif invalid_draft == "four_coach_picks":
        body["coach_picks"] = body["coach_picks"][:-1]
    elif invalid_draft == "invalid_role":
        body["coach_picks"][0]["role"] = "ADC"
    else:
        body["game_number"] = 6

    response = client.post("/ai-coach/critique", **request_kwargs)

    assert response.status_code == 422


def test_critique_is_documented_in_openapi(client):
    scouting = _StubScouting(_report())
    pools = _StubPools()
    _override_critique_dependencies(scouting, pools)

    operation = app.openapi()["paths"]["/ai-coach/critique"]["post"]

    assert "ai-coach" in operation["tags"]
    assert operation["requestBody"]["required"] is True
    assert "application/json" in operation["requestBody"]["content"]


def test_chat_passes_parsed_request_and_scouting_dependency(client, monkeypatch):
    scouting = _StubScouting(_report())
    app.dependency_overrides[get_scouting_stats_service] = lambda: scouting
    result = ChatResponse(
        status="ok",
        answer="They often pick Champion comfort.",
        evidence=[
            ChatEvidence(
                id="F1",
                statement="The opponent picked Champion comfort in 6 of 8 eligible games.",
                sample_size=8,
                confidence="low",
            )
        ],
    )
    calls = []

    def fake_chat_with_opponent(request, scouting_service):
        calls.append((request, scouting_service))
        return result

    monkeypatch.setattr(ai_coach_router, "chat_with_opponent", fake_chat_with_opponent)
    body = _chat_body()

    response = client.post("/ai-coach/chat", json=body)

    assert response.status_code == 200
    assert response.json() == result.model_dump(mode="json")
    assert calls == [(ChatRequest.model_validate(body), scouting)]


def test_chat_real_service_uses_scouting_and_fake_llm(client, monkeypatch):
    report = _report(
        tier="low",
        picks=[
            ChampionObservation(
                champion_id="comfort",
                champion_name="Champion comfort",
                count=6,
                denominator=8,
                rate=0.75,
                sample_size=8,
                confidence="low",
            )
        ],
    )
    scouting = _StubScouting(report)
    app.dependency_overrides[get_scouting_stats_service] = lambda: scouting
    llm_calls = []

    def fake_chat(messages):
        llm_calls.append(messages)
        return '{"answer":"They favor Champion comfort.","evidence_ids":["F1"]}'

    monkeypatch.setattr(ai_coach_chat_service, "chat", fake_chat)

    response = client.post("/ai-coach/chat", json=_chat_body())

    assert response.status_code == 200
    assert response.json()["status"] == "ok"
    assert response.json()["evidence"][0]["id"] == "F1"
    assert scouting.calls == [("opponent", {})]
    assert len(llm_calls) == 1


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"question": "   ", "opponent_team_id": "opponent"},
        {"question": "x" * 501, "opponent_team_id": "opponent"},
        {"question": "help", "opponent_team_id": " "},
        {
            "question": "help",
            "opponent_team_id": "opponent",
            "current_draft": [
                {
                    "kind": "pick",
                    "team_id": "team_a",
                    "champion_id": f"c{index}",
                }
                for index in range(21)
            ],
        },
    ],
    ids=[
        "missing-fields",
        "blank-question",
        "long-question",
        "blank-team",
        "too-many-actions",
    ],
)
def test_chat_rejects_invalid_requests(client, body):
    scouting = _StubScouting(_report())
    app.dependency_overrides[get_scouting_stats_service] = lambda: scouting

    response = client.post("/ai-coach/chat", json=body)

    assert response.status_code == 422
    assert scouting.calls == []


def test_chat_maps_grid_database_errors_to_503(client):
    class FailingScouting:
        def get_report(self, team_id):
            raise GridDatabaseError("Synthetic database failure")

    app.dependency_overrides[get_scouting_stats_service] = FailingScouting

    response = client.post("/ai-coach/chat", json=_chat_body())

    assert response.status_code == 503
    assert response.json()["detail"] == "Synthetic database failure"


def test_chat_is_documented_in_openapi(client):
    operation = app.openapi()["paths"]["/ai-coach/chat"]["post"]

    assert "ai-coach" in operation["tags"]
    assert operation["requestBody"]["required"] is True
    assert "application/json" in operation["requestBody"]["content"]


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


@pytest.mark.parametrize(
    ("team_id", "query"),
    [(None, {}), ("47351", {"team_id": "47351"})],
    ids=["without-team-filter", "with-team-filter"],
)
def test_series_returns_stubbed_series_and_forwards_team_id(client, team_id, query):
    series = [_practice_series()]
    stub = _StubMatches(series=series)
    _override_matches_provider(stub)

    response = client.get("/ai-coach/series", params=query)

    assert response.status_code == 200
    assert response.json() == [item.model_dump(mode="json") for item in series]
    assert stub.series_calls == [team_id]


def test_series_returns_empty_list(client):
    stub = _StubMatches()
    _override_matches_provider(stub)

    response = client.get("/ai-coach/series")

    assert response.status_code == 200
    assert response.json() == []
    assert stub.series_calls == [None]


@pytest.mark.parametrize("team_id", ["   ", "x" * 129], ids=["blank", "too-long"])
def test_series_rejects_invalid_team_id(client, team_id):
    stub = _StubMatches()
    _override_matches_provider(stub)

    response = client.get("/ai-coach/series", params={"team_id": team_id})

    assert response.status_code == 422
    assert stub.series_calls == []


def test_series_games_returns_games_in_order_and_forwards_series_id(client):
    games = [_practice_game("g1", 1), _practice_game("g2", 2)]
    stub = _StubMatches(games=games)
    _override_matches_provider(stub)

    response = client.get("/ai-coach/series/s1/games")

    assert response.status_code == 200
    assert response.json() == [item.model_dump(mode="json") for item in games]
    assert stub.game_calls == ["s1"]


def test_series_games_returns_404_when_no_games_exist(client):
    stub = _StubMatches()
    _override_matches_provider(stub)

    response = client.get("/ai-coach/series/s1/games")

    assert response.status_code == 404
    assert response.json()["detail"] == "No valid games found for this series"
    assert stub.game_calls == ["s1"]


@pytest.mark.parametrize(
    ("path", "error_on", "expected_call"),
    [
        ("/ai-coach/series", "series", "series"),
        ("/ai-coach/series/s1/games", "games", "games"),
    ],
    ids=["series", "games"],
)
def test_match_routes_return_503_for_grid_database_errors(
    client, path, error_on, expected_call
):
    stub = _StubMatches(error_on=error_on)
    _override_matches_provider(stub)

    response = client.get(path)

    assert response.status_code == 503
    assert response.json()["detail"] == "Synthetic database failure"
    if expected_call == "series":
        assert stub.series_calls == [None]
        assert stub.game_calls == []
    else:
        assert stub.series_calls == []
        assert stub.game_calls == ["s1"]


def test_match_routes_are_documented_in_openapi(client):
    _override_matches_provider(_StubMatches())
    paths = app.openapi()["paths"]

    series = paths["/ai-coach/series"]["get"]
    games = paths["/ai-coach/series/{series_id}/games"]["get"]

    assert "ai-coach" in series["tags"]
    assert "ai-coach" in games["tags"]
