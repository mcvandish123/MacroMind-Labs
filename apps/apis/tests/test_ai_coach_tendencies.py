"""Tests for the AI Rival Coach tendencies service.

Synthetic teams and champions only: no GRID data, database, or scouting files.
"""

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
from api.services.ai_coach_tendencies import (
    INSUFFICIENT_DATA_MESSAGE,
    UNAVAILABLE_MESSAGE,
    build_tendencies,
    get_opponent_tendencies,
)


def _observation(
    champion_id,
    count,
    *,
    name=None,
    denominator=10,
    confidence="low",
):
    return ChampionObservation(
        champion_id=champion_id,
        champion_name=name or champion_id.title(),
        count=count,
        denominator=denominator,
        rate=count / denominator if denominator else 0,
        sample_size=denominator,
        confidence=confidence,
    )


def _report(
    picks=None,
    *,
    status="available",
    tier="low",
    sample_size=10,
    pick_denominator=None,
    team_id="opponent",
    team_name="Beta",
):
    denominator = sample_size if pick_denominator is None else pick_denominator
    return ScoutingReport(
        status=status,
        team_id=team_id,
        team_name=team_name,
        filters=ScoutingReportFilters(),
        picks=picks if picks is not None else [_observation("comfort", 5)],
        bans=[],
        samples=ScoutingSampleCounts(
            team_games_considered=sample_size,
            filter_matched_team_games=sample_size,
            pick_denominator=denominator,
            ban_denominator=denominator,
        ),
        coverage=ScoutingCoverage(
            indexed_series=1,
            series_with_valid_sessions=1,
            unavailable_series=0,
            partial_series=0,
            complete_draft_games=sample_size,
            partial_draft_games=0,
            missing_draft_games=0,
            games_without_dates=0,
            games_without_side=0,
            games_without_pre_game_score=0,
        ),
        pick_confidence=ScoutingConfidence(
            tier=tier, sample_size=sample_size, methodology="test"
        ),
        ban_confidence=ScoutingConfidence(
            tier=tier, sample_size=sample_size, methodology="test"
        ),
        recent_changes=RecentChanges(
            status="unavailable", recent_games=0, previous_games=0
        ),
        fearless_fallback=FearlessFallbackAnalysis(message="test"),
    )


def _comfort_game_picks(count):
    return [_observation(f"comfort-{index}", count) for index in range(1, 6)]


def test_unavailable_overall_report_has_message_and_no_bars():
    result = build_tendencies(_report(status="unavailable"), {})

    assert result.status == "unavailable"
    assert result.message == UNAVAILABLE_MESSAGE
    assert result.by_game == []


def test_insufficient_overall_report_has_message():
    result = build_tendencies(_report(tier="insufficient_data"), {})

    assert result.status == "insufficient_data"
    assert result.message == INSUFFICIENT_DATA_MESSAGE
    assert result.by_game == []


def test_comfort_picks_are_top_five_sorted_by_count_then_name():
    overall = _report(
        picks=[
            _observation("z", 12, name="Zulu", denominator=20),
            _observation("b", 9, name="Beta", denominator=20),
            _observation("a", 9, name="Alpha", denominator=20),
            _observation("c", 7, name="Charlie", denominator=20),
            _observation("d", 6, name="Delta", denominator=20),
            _observation("e", 5, name="Echo", denominator=20),
            _observation("zero", 0, name="Zero", denominator=20),
        ],
        sample_size=20,
    )

    result = build_tendencies(overall, {})

    assert [(pick.champion_id, pick.games) for pick in result.comfort_picks] == [
        ("z", 12),
        ("a", 9),
        ("b", 9),
        ("c", 7),
        ("d", 6),
    ]
    assert len(result.comfort_picks) == 5


def test_game_usage_counts_comfort_picks_and_copies_sample_metadata():
    comfort_ids = [f"comfort-{index}" for index in range(1, 6)]
    overall = _report(
        picks=[
            _observation(champion_id, 20, denominator=20) for champion_id in comfort_ids
        ],
        sample_size=20,
    )
    game_report = _report(
        picks=[
            *_comfort_game_picks(7),
            *[_observation(f"other-{index}", 5) for index in range(1, 4)],
        ],
        sample_size=10,
        tier="medium",
    )

    result = build_tendencies(overall, {1: game_report})
    game_one = result.by_game[0]

    assert game_one.game_number == 1
    assert game_one.usage == 0.7
    assert game_one.comfort_picks_used == 35
    assert game_one.total_picks == 50
    assert (game_one.sample_size, game_one.confidence) == (10, "medium")


def test_zero_game_and_missing_game_have_none_usage_and_five_bars():
    overall = _report()
    empty_game = _report(
        picks=[], tier="insufficient_data", sample_size=0, pick_denominator=0
    )

    result = build_tendencies(overall, {1: empty_game})

    assert [bar.game_number for bar in result.by_game] == [1, 2, 3, 4, 5]
    assert result.by_game[0].usage is None
    assert result.by_game[0].total_picks == 0
    missing_game = result.by_game[1]
    assert missing_game.usage is None
    assert missing_game.sample_size == 0
    assert missing_game.confidence == "insufficient_data"


def test_insight_formats_reliable_extremes_and_ignores_insufficient_data():
    overall = _report(
        picks=[
            _observation(champion_id, 20, denominator=20)
            for champion_id in (
                "comfort-1",
                "comfort-2",
                "comfort-3",
                "comfort-4",
                "comfort-5",
            )
        ],
        sample_size=20,
    )
    by_game = {
        1: _report(picks=_comfort_game_picks(7), sample_size=10),
        2: _report(
            picks=[
                _observation("comfort-1", 10),
                *[_observation(f"other-{i}", 10) for i in range(1, 5)],
            ],
            sample_size=10,
        ),
        3: _report(
            picks=_comfort_game_picks(10),
            sample_size=10,
            tier="insufficient_data",
        ),
    }

    result = build_tendencies(overall, by_game)

    assert result.insight == (
        "Comfort-pick usage is highest in Game 1 (70%) and lowest in Game 2 (20%)."
    )


def test_insight_is_none_with_fewer_than_two_reliable_bars():
    overall = _report()

    result = build_tendencies(overall, {1: _report()})

    assert result.insight is None


def test_insight_is_none_when_reliable_bars_have_equal_usage():
    overall = _report()
    same_usage = _report(
        picks=[
            _observation("comfort", 10),
            *[_observation(f"other-{i}", 10) for i in range(1, 5)],
        ],
        sample_size=10,
    )

    result = build_tendencies(overall, {1: same_usage, 2: same_usage})

    assert result.insight is None


class _StubScouting:
    def __init__(self, reports):
        self.reports = iter(reports)
        self.calls = []

    def get_report(self, team_id, **filters):
        self.calls.append((team_id, filters))
        return next(self.reports)


def test_get_opponent_tendencies_loads_overall_then_each_game_number():
    overall = _report(team_id="reported-team", team_name="Reported Name")
    scouting = _StubScouting([overall, *[_report() for _ in range(5)]])

    result = get_opponent_tendencies("requested-team", scouting)

    assert scouting.calls == [
        ("requested-team", {}),
        *[("requested-team", {"game_number": number}) for number in range(1, 6)],
    ]
    assert result.team_id == "reported-team"
    assert result.team_name == "Reported Name"
