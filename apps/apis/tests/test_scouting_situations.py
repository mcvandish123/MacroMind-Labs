import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers.scouting import get_scouting_stats_service
from api.schemas.scouting import (
    ScoutingDraftAction,
    ScoutingGame,
    ScoutingSeriesData,
    ScoutingSituations,
    ScoutingTeam,
    SituationGroup,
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
    picks: tuple[str, ...] = (),
    bans: tuple[str, ...] = (),
    coverage: str = "complete",
) -> ScoutingGame:
    opponent_side = {"blue": "red", "red": "blue"}.get(team_side or "")
    actions: list[ScoutingDraftAction] = []
    for kind, preferred in (("pick", picks), ("ban", bans)):
        for team_id in (TEAM_ID, OPPONENT_ID):
            champion_ids = list(preferred) if team_id == TEAM_ID else []
            while len(champion_ids) < 5:
                champion_ids.append(f"filler-{series_id}-{game_number}-{kind}-{team_id}-{len(champion_ids)}")
            for index, champion_id in enumerate(champion_ids):
                actions.append(
                    ScoutingDraftAction(
                        action_id=f"{series_id}-{game_number}-{kind}-{team_id}-{index}",
                        sequence_number=len(actions) + 1,
                        kind=kind,
                        team_id=team_id,
                        champion_id=champion_id,
                        champion_name=champion_id.title(),
                    )
                )
    return ScoutingGame(
        series_id=series_id,
        session_number=1,
        game_id=f"{series_id}-game-{game_number}",
        game_number=game_number,
        winner_team_id=winner,
        teams=[
            ScoutingTeam(team_id=TEAM_ID, name="Cloud9", side=team_side),
            ScoutingTeam(team_id=OPPONENT_ID, name="Opponent", side=opponent_side),
        ],
        draft_actions=actions,
        draft_coverage=coverage,
    )


def make_series(games: list[ScoutingGame], *, series_id: str = "grid-series-1") -> ScoutingSeriesData:
    return ScoutingSeriesData(
        series_id=series_id,
        status="available",
        metadata_available=True,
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


def situations_for(series: list[ScoutingSeriesData], team_id: str = TEAM_ID, **kwargs) -> ScoutingSituations:
    return ScoutingStatsService(FakeProvider(series)).get_situations(team_id, **kwargs)


def slice_by_key(group: SituationGroup, key: str):
    return next(item for item in group.slices if item.key == key)


def standing_counts(situations: ScoutingSituations) -> dict[str, int]:
    return {item.key: item.filter_matched_team_games for item in situations.by_series_standing.slices}


def test_side_and_game_number_slices_count_complete_team_games() -> None:
    games = [
        make_game(1, team_side="blue", picks=("ahri",), bans=("azir",)),
        make_game(2, team_side="red", winner=OPPONENT_ID, picks=("jinx",), bans=("azir",)),
        make_game(3, team_side="blue", picks=("ahri",)),
    ]

    situations = situations_for([make_series(games)])

    blue = slice_by_key(situations.by_side, "blue")
    red = slice_by_key(situations.by_side, "red")
    assert (blue.label, blue.complete_draft_games) == ("Blue side", 2)
    assert (red.label, red.complete_draft_games) == ("Red side", 1)
    blue_ahri = next(item for item in blue.picks if item.champion_id == "ahri")
    red_ahri = next(item for item in red.picks if item.champion_id == "ahri")
    assert (blue_ahri.count, blue_ahri.denominator, blue_ahri.rate) == (2, 2, 1.0)
    assert (red_ahri.count, red_ahri.denominator, red_ahri.rate) == (0, 1, 0)
    assert [item.key for item in situations.by_game_number.slices] == ["1", "2", "3"]
    assert slice_by_key(situations.by_game_number, "2").label == "Game 2"
    game_two_ban = next(item for item in slice_by_key(situations.by_game_number, "2").bans if item.champion_id == "azir")
    assert (game_two_ban.count, game_two_ban.denominator) == (1, 1)
    assert situations.overall.complete_draft_games == 3
    assert situations.status == "available"


def test_series_standing_uses_selected_team_pre_game_score() -> None:
    first_series = [
        make_game(1, winner=TEAM_ID),
        make_game(2, winner=OPPONENT_ID),
        make_game(3, winner=TEAM_ID),
    ]
    second_series = [
        make_game(1, series_id="grid-series-2", winner=OPPONENT_ID),
        make_game(2, series_id="grid-series-2", winner=OPPONENT_ID),
    ]
    series = [make_series(first_series), make_series(second_series, series_id="grid-series-2")]

    team_view = situations_for(series)
    opponent_view = situations_for(series, OPPONENT_ID)

    assert [item.label for item in team_view.by_series_standing.slices] == ["Leading", "Tied", "Trailing"]
    assert standing_counts(team_view) == {"leading": 1, "tied": 3, "trailing": 1}
    assert standing_counts(opponent_view) == {"leading": 1, "tied": 3, "trailing": 1}
    team_leading = slice_by_key(team_view.by_series_standing, "leading")
    opponent_leading = slice_by_key(opponent_view.by_series_standing, "leading")
    assert team_leading.filter_matched_team_games == 1
    assert opponent_leading.filter_matched_team_games == 1
    assert team_view.by_series_standing.unknown_games == 0


def test_standing_from_each_team_perspective_is_mirrored() -> None:
    games = [
        make_game(1, winner=TEAM_ID),
        make_game(2, winner=TEAM_ID),
        make_game(3, winner=TEAM_ID),
    ]

    team_view = situations_for([make_series(games)])
    opponent_view = situations_for([make_series(games)], OPPONENT_ID)

    assert standing_counts(team_view) == {"leading": 2, "tied": 1, "trailing": 0}
    assert standing_counts(opponent_view) == {"leading": 0, "tied": 1, "trailing": 2}


def test_unknown_side_and_score_are_excluded_not_guessed() -> None:
    games = [
        make_game(1, winner=None, picks=("ahri",)),
        make_game(2, team_side=None, picks=("ahri",)),
    ]

    situations = situations_for([make_series(games)])

    assert situations.by_side.unknown_games == 1
    assert slice_by_key(situations.by_side, "blue").filter_matched_team_games == 1
    assert slice_by_key(situations.by_side, "red").filter_matched_team_games == 0
    assert situations.by_series_standing.unknown_games == 1
    assert standing_counts(situations) == {"leading": 0, "tied": 1, "trailing": 0}
    assert situations.status == "partial"


def test_partial_drafts_are_matched_but_excluded_from_denominators() -> None:
    games = [
        make_game(1, picks=("ahri",)),
        make_game(2, picks=("ahri",), coverage="partial"),
    ]

    situations = situations_for([make_series(games)])

    blue = slice_by_key(situations.by_side, "blue")
    assert (blue.filter_matched_team_games, blue.complete_draft_games) == (2, 1)
    ahri = next(item for item in blue.picks if item.champion_id == "ahri")
    assert (ahri.count, ahri.denominator) == (1, 1)
    assert blue.confidence.tier == "insufficient_data"
    assert situations.status == "partial"


def test_limit_restricts_slices_to_overall_top_champions() -> None:
    games = [
        make_game(1, picks=("ahri", "azir")),
        make_game(2, picks=("ahri", "jinx"), winner=OPPONENT_ID),
        make_game(3, picks=("ahri", "azir")),
    ]

    situations = situations_for([make_series(games)], limit=2)

    assert [item.champion_id for item in situations.overall.picks] == ["ahri", "azir"]
    game_two = slice_by_key(situations.by_game_number, "2")
    assert [(item.champion_id, item.count) for item in game_two.picks] == [("ahri", 1), ("azir", 0)]
    assert all(len(item.picks) == 2 for item in situations.by_side.slices)


def test_unknown_team_is_empty_and_missing_data_is_unavailable() -> None:
    empty = situations_for([make_series([make_game(1)])], "unknown-grid-id")
    unavailable = situations_for([])

    assert empty.status == "empty"
    assert empty.overall.confidence.sample_size == 0
    assert empty.by_game_number.slices == []
    assert unavailable.status == "unavailable"
    assert unavailable.by_side.slices == []
    assert unavailable.warnings


def test_situations_endpoint_validates_team_and_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    service = ScoutingStatsService(FakeProvider([make_series([make_game(1, picks=("ahri",))])]))
    monkeypatch.setitem(app.dependency_overrides, get_scouting_stats_service, lambda: service)

    with TestClient(app) as client:
        response = client.get("/scouting/situations", params={"team_id": TEAM_ID, "limit": 3})
        blank_team = client.get("/scouting/situations", params={"team_id": "  "})
        zero_limit = client.get("/scouting/situations", params={"team_id": TEAM_ID, "limit": 0})
        large_limit = client.get("/scouting/situations", params={"team_id": TEAM_ID, "limit": 11})
        report = client.get("/scouting/report", params={"team_id": TEAM_ID})

    assert response.status_code == 200
    body = response.json()
    assert len(body["overall"]["picks"]) == 3
    assert [item["key"] for item in body["by_series_standing"]["slices"]] == ["leading", "tied", "trailing"]
    assert blank_team.status_code == 422
    assert zero_limit.status_code == 422
    assert large_limit.status_code == 422
    assert report.status_code == 200
    assert "by_side" not in report.json()
