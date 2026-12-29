"""Tests for the AI Rival Coach tendencies service.

Synthetic teams and champions only: no GRID data, database, or scouting files.
"""

from datetime import date

import pytest

from api.schemas.pools import ChampionRecord, PlayerPool, TeamPools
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
from api.services.grid_database import GridDatabaseError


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
    partial=0,
    missing=0,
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
            partial_draft_games=partial,
            missing_draft_games=missing,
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


def _pool_champion(champion_id, name, games):
    return ChampionRecord(
        champion_id=champion_id,
        name=name,
        games=games,
        wins=0,
        last_played=date(2025, 1, 1),
    )


def _player_pool(player_id, name, role, champions):
    return PlayerPool(
        player_id=player_id,
        name=name,
        role=role,
        games=10,
        kda=2.0,
        kill_participation=None,
        gold_per_minute=None,
        gold_diff_at_15=None,
        cs_lead_at_15_rate=None,
        first_blood_rate=None,
        confidence="high",
        champions=champions,
    )


def _team_pools(players):
    return TeamPools(
        team_id="opponent",
        name="Beta",
        lineup_date=date(2025, 1, 1),
        players=players,
    )


def test_unavailable_overall_report_has_message_and_no_bars():
    pools = _team_pools(
        [
            _player_pool(
                "p1", "Player One", "TOP", [_pool_champion("pool", "Pool Champ", 3)]
            )
        ]
    )
    result = build_tendencies(_report(status="unavailable"), {}, pools)

    assert result.status == "unavailable"
    assert result.message == UNAVAILABLE_MESSAGE
    assert result.by_game == []


def test_insufficient_overall_report_has_message():
    pools = _team_pools(
        [
            _player_pool(
                "p1", "Player One", "TOP", [_pool_champion("pool", "Pool Champ", 3)]
            )
        ]
    )
    result = build_tendencies(_report(tier="insufficient_data"), {}, pools)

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


def test_player_pools_contribute_each_of_five_players_top_two_with_metadata():
    players = [
        _player_pool(
            f"p{index}",
            f"Player {index}",
            role,
            [
                _pool_champion(f"{index}-best", f"Best {index}", 10),
                _pool_champion(f"{index}-second", f"Second {index}", 7),
                _pool_champion(f"{index}-third", f"Third {index}", 2),
            ],
        )
        for index, role in enumerate(
            ("TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"), 1
        )
    ]

    result = build_tendencies(_report(), {}, _team_pools(players))

    assert result.comfort_source == "player_pools"
    assert [
        (pick.champion_id, pick.games, pick.role, pick.player_name)
        for pick in result.comfort_picks
    ] == [
        (f"{index}-{rank}", games, role, f"Player {index}")
        for index, role in enumerate(
            ("TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"), 1
        )
        for rank, games in (("best", 10), ("second", 7))
    ]


def test_player_pool_ties_are_broken_by_champion_name_not_input_order():
    pools = _team_pools(
        [
            _player_pool(
                "p1",
                "Player One",
                "TOP",
                [
                    _pool_champion("z", "Zulu", 5),
                    _pool_champion("a", "Alpha", 5),
                ],
            )
        ]
    )

    result = build_tendencies(_report(), {}, pools)

    assert [
        (pick.champion_id, pick.champion_name) for pick in result.comfort_picks
    ] == [
        ("a", "Alpha"),
        ("z", "Zulu"),
    ]


def test_shared_champion_is_included_once_with_first_players_role():
    pools = _team_pools(
        [
            _player_pool(
                "p1",
                "Player One",
                "TOP",
                [
                    _pool_champion("shared", "Shared", 10),
                    _pool_champion("first-other", "First Other", 8),
                ],
            ),
            _player_pool(
                "p2",
                "Player Two",
                "JUNGLE",
                [
                    _pool_champion("shared", "Shared", 12),
                    _pool_champion("second-other", "Second Other", 6),
                ],
            ),
        ]
    )

    result = build_tendencies(_report(), {}, pools)
    shared = [pick for pick in result.comfort_picks if pick.champion_id == "shared"]

    assert len(shared) == 1
    assert (shared[0].role, shared[0].player_name) == ("TOP", "Player One")


def test_player_with_one_champion_contributes_one_and_empty_player_contributes_none():
    pools = _team_pools(
        [
            _player_pool(
                "p1",
                "Player One",
                "TOP",
                [_pool_champion("only", "Only Champ", 4)],
            ),
            _player_pool("p2", "Player Two", "JUNGLE", []),
        ]
    )

    result = build_tendencies(_report(), {}, pools)

    assert result.comfort_source == "player_pools"
    assert [(pick.champion_id, pick.player_name) for pick in result.comfort_picks] == [
        ("only", "Player One")
    ]


def test_player_pool_comfort_usage_uses_picked_comfort_champions():
    pools = _team_pools(
        [
            _player_pool(
                "p1",
                "Player One",
                "TOP",
                [
                    _pool_champion("pool-a", "Pool A", 10),
                    _pool_champion("pool-b", "Pool B", 8),
                ],
            ),
            _player_pool(
                "p2",
                "Player Two",
                "JUNGLE",
                [
                    _pool_champion("pool-c", "Pool C", 10),
                    _pool_champion("pool-d", "Pool D", 8),
                ],
            ),
            _player_pool(
                "p3",
                "Player Three",
                "MIDDLE",
                [_pool_champion("pool-e", "Pool E", 10)],
            ),
        ]
    )
    game_report = _report(
        picks=[
            *[_observation(f"pool-{letter}", 8) for letter in "abcde"],
        ],
        sample_size=10,
    )

    result = build_tendencies(_report(), {1: game_report}, pools)

    game_one = result.by_game[0]
    assert game_one.usage == 0.8
    assert game_one.comfort_picks_used == 40
    assert game_one.total_picks == 50


@pytest.mark.parametrize(
    "pools",
    [
        None,
        _team_pools([_player_pool("p1", "Player One", "TOP", [])]),
    ],
    ids=["no-provider-pools", "pools-without-champions"],
)
def test_missing_or_empty_player_pools_fall_back_to_top_five_team_picks(pools):
    overall = _report(
        picks=[
            _observation("top", 10, name="Top"),
            _observation("second", 9, name="Second"),
            _observation("third", 8, name="Third"),
            _observation("fourth", 7, name="Fourth"),
            _observation("fifth", 6, name="Fifth"),
            _observation("sixth", 5, name="Sixth"),
        ]
    )

    result = build_tendencies(overall, {}, pools)

    assert result.comfort_source == "team_picks"
    assert [pick.champion_id for pick in result.comfort_picks] == [
        "top",
        "second",
        "third",
        "fourth",
        "fifth",
    ]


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


def test_message_says_how_many_games_were_left_out_next_to_the_insight():
    overall = _report(picks=_comfort_game_picks(8), sample_size=37, partial=2, missing=1)
    by_game = {
        1: _report(picks=_comfort_game_picks(8)),
        2: _report(picks=_comfort_game_picks(4)),
    }

    result = build_tendencies(overall, by_game)

    assert result.status == "ok"
    assert result.message == "3 of 40 games had no full draft and were left out."
    assert result.insight == (
        "Comfort-pick usage is highest in Game 1 (80%) and lowest in Game 2 (40%)."
    )


def test_message_for_one_left_out_game_is_singular():
    result = build_tendencies(_report(sample_size=9, missing=1), {})

    assert result.message == "1 of 10 games had no full draft and was left out."


def test_message_is_empty_when_every_game_counts():
    assert build_tendencies(_report(), {}).message is None


def test_too_few_games_message_also_says_what_was_left_out():
    overall = _report(tier="insufficient_data", sample_size=0, partial=1)

    result = build_tendencies(overall, {})

    assert result.status == "insufficient_data"
    assert result.message == (
        f"{INSUFFICIENT_DATA_MESSAGE} 1 of 1 game had no full draft and was left out."
    )


class _StubScouting:
    def __init__(self, reports):
        self.reports = iter(reports)
        self.calls = []

    def get_report(self, team_id, **filters):
        self.calls.append((team_id, filters))
        return next(self.reports)


class _StubPoolsProvider:
    def __init__(self, pools=None, error=None):
        self.pools = pools
        self.error = error
        self.calls = []

    def get_pools(self, team_id):
        self.calls.append(team_id)
        if self.error is not None:
            raise self.error
        return self.pools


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


def test_get_opponent_tendencies_trims_team_id_and_uses_player_pools():
    overall = _report(picks=[_observation("team-pick", 10)])
    scouting = _StubScouting([overall, *[_report() for _ in range(5)]])
    pools = _team_pools(
        [
            _player_pool(
                "p1",
                "Player One",
                "TOP",
                [_pool_champion("pool-pick", "Pool Pick", 4)],
            )
        ]
    )
    provider = _StubPoolsProvider(pools=pools)

    result = get_opponent_tendencies(" 47351 ", scouting, provider)

    assert provider.calls == ["47351"]
    assert result.comfort_source == "player_pools"
    assert [(pick.champion_id, pick.player_name) for pick in result.comfort_picks] == [
        ("pool-pick", "Player One")
    ]


@pytest.mark.parametrize(
    "provider_mode",
    ["no-provider", "no-pools", "database-error"],
)
def test_get_opponent_tendencies_falls_back_to_team_picks(provider_mode):
    overall = _report(
        picks=[
            _observation("top", 10, name="Top"),
            _observation("second", 9, name="Second"),
            _observation("third", 8, name="Third"),
            _observation("fourth", 7, name="Fourth"),
            _observation("fifth", 6, name="Fifth"),
            _observation("sixth", 5, name="Sixth"),
        ]
    )
    scouting = _StubScouting([overall, *[_report() for _ in range(5)]])
    if provider_mode == "no-provider":
        provider = None
    elif provider_mode == "no-pools":
        provider = _StubPoolsProvider()
    else:
        provider = _StubPoolsProvider(error=GridDatabaseError("Synthetic failure"))

    result = get_opponent_tendencies(" 47351 ", scouting, provider)

    assert result.comfort_source == "team_picks"
    assert [pick.champion_id for pick in result.comfort_picks] == [
        "top",
        "second",
        "third",
        "fourth",
        "fifth",
    ]
    if provider is not None:
        assert provider.calls == ["47351"]
