from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers.scouting import get_scouting_stats_service
from api.schemas.scouting import (
    ScoutingDraftAction,
    ScoutingGame,
    ScoutingSeriesData,
    ScoutingTeam,
)
from api.services.scouting_stats import ScoutingStatsService

TEAM_ID = "grid-team-a"
OPPONENT_ID = "grid-team-b"


def make_game(
    game_number: int,
    *,
    series_id: str = "grid-series-1",
    team_side: str | None = "blue",
    winner: str | None = TEAM_ID,
    pick: str | None = None,
    ban: str | None = None,
    coverage: str = "complete",
    started_at: datetime | None = None,
) -> ScoutingGame:
    opponent_side = "red" if team_side == "blue" else "blue" if team_side == "red" else None
    teams = [
        ScoutingTeam(team_id=TEAM_ID, name="Cloud9", side=team_side),
        ScoutingTeam(team_id=OPPONENT_ID, name="Opponent", side=opponent_side),
    ]
    actions: list[ScoutingDraftAction] = []
    sequence_number = 1
    for kind, preferred in (("pick", pick), ("ban", ban)):
        for team_id in (TEAM_ID, OPPONENT_ID):
            champion_ids = [preferred] if team_id == TEAM_ID and preferred else []
            while len(champion_ids) < 5:
                champion_ids.append(
                    f"filler-{series_id}-{game_number}-{kind}-{team_id}-{len(champion_ids)}"
                )
            for index, champion_id in enumerate(champion_ids):
                actions.append(
                    ScoutingDraftAction(
                        action_id=f"{series_id}-{game_number}-{kind}-{team_id}-{index}",
                        sequence_number=sequence_number,
                        kind=kind,
                        team_id=team_id,
                        champion_id=champion_id,
                        champion_name=champion_id.title(),
                    )
                )
                sequence_number += 1
    return ScoutingGame(
        series_id=series_id,
        session_number=1,
        game_id=f"{series_id}-game-{game_number}",
        game_number=game_number,
        started_at=started_at,
        winner_team_id=winner,
        teams=teams,
        draft_actions=actions,
        draft_coverage=coverage,
    )


def make_series(
    games: list[ScoutingGame],
    *,
    series_id: str = "grid-series-1",
    status: str = "available",
) -> ScoutingSeriesData:
    return ScoutingSeriesData(
        series_id=series_id,
        status=status,
        metadata_available=status == "available",
        session_count=1,
        valid_session_count=1,
        games=games,
    )


class FakeProvider:
    def __init__(self, series: list[ScoutingSeriesData]):
        self.series = {item.series_id: item for item in series}

    def list_series_ids(self) -> list[str]:
        return sorted(self.series)

    def load_series(self, series_id: str) -> ScoutingSeriesData:
        return self.series[series_id]

    def invalidate(self, series_id: str | None = None) -> None:
        return None


def test_counts_rates_and_denominators_exclude_incomplete_drafts() -> None:
    games = [
        make_game(1, pick="shared-pick", ban="priority-ban"),
        make_game(2, pick="shared-pick", ban="priority-ban", coverage="partial"),
        make_game(3, pick="other-pick", ban="priority-ban"),
    ]
    report = ScoutingStatsService(FakeProvider([make_series(games)])).get_report(TEAM_ID)

    assert report.samples.team_games_considered == 3
    assert report.samples.pick_denominator == 2
    assert report.samples.ban_denominator == 2
    assert report.coverage.partial_draft_games == 1
    pick = next(item for item in report.picks if item.champion_id == "shared-pick")
    ban = next(item for item in report.bans if item.champion_id == "priority-ban")
    assert (pick.count, pick.denominator, pick.rate) == (1, 2, 0.5)
    assert (ban.count, ban.denominator, ban.rate) == (2, 2, 1.0)
    assert report.status == "partial"


def test_side_game_number_and_pre_game_score_filters_use_team_viewpoint() -> None:
    games = [
        make_game(1, team_side="blue", winner=TEAM_ID, pick="first-game"),
        make_game(2, team_side="red", winner=OPPONENT_ID, pick="second-game"),
        make_game(3, team_side="blue", winner=TEAM_ID, pick="third-game"),
    ]
    report = ScoutingStatsService(FakeProvider([make_series(games)])).get_report(
        TEAM_ID,
        side="blue",
        game_number=3,
        score_before="1-1",
    )

    assert report.samples.filter_matched_team_games == 1
    assert report.samples.pick_denominator == 1
    assert next(item for item in report.picks if item.champion_id == "third-game").count == 1
    assert report.filters.score_before == "1-1"


def test_unknown_prior_result_does_not_fabricate_score_match() -> None:
    games = [
        make_game(1, winner=None, pick="first-game"),
        make_game(2, winner=OPPONENT_ID, pick="second-game"),
    ]
    report = ScoutingStatsService(FakeProvider([make_series(games)])).get_report(
        TEAM_ID,
        score_before="0-0",
    )

    assert report.samples.filter_matched_team_games == 1
    assert report.coverage.games_without_pre_game_score == 1
    assert "score_before" in report.unsupported_fields
    assert next(item for item in report.picks if item.champion_id == "first-game").count == 1


def test_confidence_tiers_are_sample_descriptors() -> None:
    expected = {
        0: "insufficient_data",
        4: "insufficient_data",
        5: "low",
        19: "low",
        20: "medium",
        49: "medium",
        50: "high",
    }

    for sample_size, tier in expected.items():
        confidence = ScoutingStatsService._confidence(sample_size)
        assert confidence.tier == tier
        assert "not a calibrated" in confidence.methodology


def test_recent_changes_compare_latest_and_previous_ten_eligible_games() -> None:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    games = [
        make_game(
            game_number,
            pick="new-priority" if game_number > 10 else "old-priority",
            started_at=start + timedelta(days=game_number),
        )
        for game_number in range(1, 21)
    ]
    report = ScoutingStatsService(FakeProvider([make_series(games)])).get_report(TEAM_ID)

    comparison = report.recent_changes
    assert comparison.status == "available"
    assert (comparison.recent_games, comparison.previous_games) == (10, 10)
    increased = next(
        item
        for item in comparison.items
        if item.kind == "pick" and item.champion_id == "new-priority"
    )
    decreased = next(
        item
        for item in comparison.items
        if item.kind == "pick" and item.champion_id == "old-priority"
    )
    assert increased.rate_delta == 1
    assert decreased.rate_delta == -1


def test_recent_changes_are_suppressed_when_either_period_is_too_small() -> None:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    games = [
        make_game(
            game_number,
            pick="recent-priority" if game_number > 4 else "older-priority",
            started_at=start + timedelta(days=game_number),
        )
        for game_number in range(1, 15)
    ]
    report = ScoutingStatsService(FakeProvider([make_series(games)])).get_report(TEAM_ID)

    assert report.recent_changes.status == "insufficient_data"
    assert report.recent_changes.recent_games == 10
    assert report.recent_changes.previous_games == 4
    assert report.recent_changes.items == []


def test_fearless_fallback_is_explicitly_unsupported_without_evidence() -> None:
    report = ScoutingStatsService(
        FakeProvider([make_series([make_game(1)])])
    ).get_report(TEAM_ID)

    assert report.fearless_fallback.status == "unsupported"
    assert "no fallback is inferred" in report.fearless_fallback.message
    assert "fearless_fallback" in report.unsupported_fields


def test_scouting_endpoint_validates_filters_and_returns_report(monkeypatch: pytest.MonkeyPatch) -> None:
    service = ScoutingStatsService(FakeProvider([make_series([make_game(1)])]))
    monkeypatch.setitem(app.dependency_overrides, get_scouting_stats_service, lambda: service)

    with TestClient(app) as client:
        response = client.get(
            "/scouting/report",
            params={"team_id": TEAM_ID, "side": "blue", "game_number": 1, "score_before": "0-0"},
        )
        invalid_side = client.get("/scouting/report", params={"team_id": TEAM_ID, "side": "purple"})
        invalid_game_number = client.get(
            "/scouting/report", params={"team_id": TEAM_ID, "game_number": 0}
        )
        invalid_score = client.get("/scouting/report", params={"team_id": TEAM_ID, "score_before": "one-zero"})

    assert response.status_code == 200
    assert response.json()["samples"]["pick_denominator"] == 1
    assert invalid_side.status_code == 422
    assert invalid_game_number.status_code == 422
    assert invalid_score.status_code == 422


def test_team_directory_aggregates_teams_and_marks_partial_feed_coverage() -> None:
    partial_series = make_series(
        [make_game(1), make_game(2)],
        status="partial",
    )
    second_series = make_series(
        [make_game(1, series_id="grid-series-2")],
        series_id="grid-series-2",
    )
    service = ScoutingStatsService(FakeProvider([partial_series, second_series]))

    response = service.get_teams()

    assert response.status == "partial"
    assert response.indexed_series == 2
    assert response.series_with_valid_sessions == 2
    assert response.partial_series == 1
    cloud9 = next(team for team in response.teams if team.team_id == TEAM_ID)
    assert (cloud9.name, cloud9.series_count) == ("Cloud9", 2)


def test_team_directory_omits_ambiguous_team_names() -> None:
    first_game = make_game(1)
    conflicting_game = make_game(2, series_id="grid-series-2").model_copy(
        update={
            "teams": [
                ScoutingTeam(team_id=TEAM_ID, name="Cloud 9", side="blue"),
                ScoutingTeam(team_id=OPPONENT_ID, name="Opponent", side="red"),
            ]
        }
    )
    service = ScoutingStatsService(
        FakeProvider(
            [
                make_series([first_game]),
                make_series([conflicting_game], series_id="grid-series-2"),
            ]
        )
    )

    response = service.get_teams()

    cloud9 = next(team for team in response.teams if team.team_id == TEAM_ID)
    assert cloud9.name is None
    assert cloud9.series_count == 2


def test_team_directory_endpoint_returns_provider_choices(monkeypatch: pytest.MonkeyPatch) -> None:
    service = ScoutingStatsService(FakeProvider([make_series([make_game(1)])]))
    monkeypatch.setitem(app.dependency_overrides, get_scouting_stats_service, lambda: service)

    with TestClient(app) as client:
        response = client.get("/scouting/teams")

    assert response.status_code == 200
    assert response.json()["teams"][0]["team_id"] in {TEAM_ID, OPPONENT_ID}
