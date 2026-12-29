"""Tests for the AI Coach match-picker service.

Synthetic data only: no GRID files, no database, no Groq.
"""

from datetime import datetime

from api.schemas.ai_coach import (
    PracticeDraftAction,
    PracticeGame,
    PracticeSeries,
    PracticeTeam,
)
from api.services.ai_coach_matches import (
    DRAFTS_SQL,
    GAMES_SQL,
    SERIES_SQL,
    AiCoachMatchesProvider,
    build_game,
    build_series,
)


def _series_row(**overrides):
    row = {
        "series_id": "s1",
        "event": "Synthetic Cup",
        "stage": None,
        "scheduled_start": None,
        "best_of": None,
        "games_played": 2,
        "team_a_id": "t1",
        "team_a_name": "Alpha",
        "team_b_id": "t2",
        "team_b_name": "Beta",
    }
    row.update(overrides)
    return row


def _game_row(**overrides):
    row = {
        "game_id": "g1",
        "game_number": 1,
        "winner_team_id": "t1",
        "started_at": datetime(2025, 1, 2, 3, 4),
        "blue_team_id": "t1",
        "blue_name": "Alpha",
        "red_team_id": "t2",
        "red_name": "Beta",
    }
    row.update(overrides)
    return row


def _action_row(**overrides):
    row = {
        "game_id": "g1",
        "team_id": "t1",
        "action": "ban",
        "champion_id": "c1",
        "champion_name": "Champion One",
    }
    row.update(overrides)
    return row


class _RecordingMatchesProvider(AiCoachMatchesProvider):
    def __init__(self, series_rows=None, game_rows=None, action_rows=None):
        super().__init__(None)
        self.series_rows = [_series_row()] if series_rows is None else series_rows
        self.game_rows = [_game_row()] if game_rows is None else game_rows
        self.action_rows = [] if action_rows is None else action_rows
        self.calls = []

    def _query(self, sql, params=None):
        self.calls.append((sql, params))
        if sql == SERIES_SQL:
            return self.series_rows
        if sql == DRAFTS_SQL:
            return self.action_rows
        return self.game_rows


def test_build_series_maps_row_fields_and_optional_none_values():
    result = build_series(_series_row())

    assert result == PracticeSeries(
        series_id="s1",
        event="Synthetic Cup",
        stage=None,
        scheduled_start=None,
        best_of=None,
        games_played=2,
        team_a=PracticeTeam(team_id="t1", name="Alpha"),
        team_b=PracticeTeam(team_id="t2", name="Beta"),
    )


def test_build_series_preserves_present_optional_values():
    start = datetime(2025, 1, 2, 3, 4)
    result = build_series(_series_row(stage="Final", scheduled_start=start, best_of=5))

    assert result.stage == "Final"
    assert result.scheduled_start == start
    assert result.best_of == 5


def test_build_game_maps_both_teams():
    result = build_game(_game_row())

    assert result == PracticeGame(
        game_id="g1",
        game_number=1,
        blue=PracticeTeam(team_id="t1", name="Alpha"),
        red=PracticeTeam(team_id="t2", name="Beta"),
        winner_team_id="t1",
        started_at=datetime(2025, 1, 2, 3, 4),
    )


def test_build_game_returns_none_for_missing_blue_team():
    result = build_game(_game_row(blue_team_id=None, blue_name=None))

    assert result.blue is None
    assert result.red == PracticeTeam(team_id="t2", name="Beta")


def test_build_game_uses_team_id_when_name_is_missing():
    result = build_game(_game_row(red_name=None))

    assert result.red == PracticeTeam(team_id="t2", name="t2")


def test_provider_sends_expected_sql_parameters_and_builds_rows():
    provider = _RecordingMatchesProvider()

    default_series = provider.list_series()
    limited_series = provider.list_series("t1", limit=5)
    games = provider.list_games("s1")

    assert default_series == [build_series(_series_row())]
    assert limited_series == [build_series(_series_row())]
    assert games == [build_game(_game_row())]
    assert provider.calls == [
        (SERIES_SQL, {"team_id": None, "limit": 100}),
        (SERIES_SQL, {"team_id": "t1", "limit": 5}),
        (GAMES_SQL, {"series_id": "s1"}),
        (DRAFTS_SQL, {"series_id": "s1"}),
    ]


def test_list_games_gives_each_game_its_own_draft_in_order():
    provider = _RecordingMatchesProvider(
        game_rows=[_game_row(), _game_row(game_id="g2", game_number=2)],
        action_rows=[
            _action_row(),
            _action_row(team_id="t2", action="pick", champion_id="c2"),
            _action_row(game_id="g2", champion_id="c3"),
            _action_row(game_id="g2", team_id="t2", champion_id="c1"),
        ],
    )

    first, second = provider.list_games("s1")

    assert [(a.kind, a.team_id, a.champion_id) for a in first.draft] == [
        ("ban", "t1", "c1"),
        ("pick", "t2", "c2"),
    ]
    assert [a.champion_id for a in second.draft] == ["c3", "c1"]
    assert first.draft[0].champion_name == "Champion One"


def test_a_missed_ban_stays_in_the_draft_without_a_champion():
    provider = _RecordingMatchesProvider(
        action_rows=[
            _action_row(),
            _action_row(team_id="t2", champion_id=None, champion_name=None),
            _action_row(champion_id="c3"),
        ]
    )

    [game] = provider.list_games("s1")

    assert game.draft[1] == PracticeDraftAction(kind="ban", team_id="t2")
    assert [a.champion_id for a in game.draft] == ["c1", None, "c3"]


def test_a_game_without_a_recorded_draft_has_an_empty_one():
    provider = _RecordingMatchesProvider(
        game_rows=[_game_row(), _game_row(game_id="g2", game_number=2)],
        action_rows=[_action_row(game_id="g2")],
    )

    first, second = provider.list_games("s1")

    assert first.draft == []
    assert len(second.draft) == 1


def test_a_series_without_games_does_not_ask_for_drafts():
    provider = _RecordingMatchesProvider(game_rows=[])

    assert provider.list_games("s1") == []
    assert provider.calls == [(GAMES_SQL, {"series_id": "s1"})]
