import sys
from datetime import datetime, timedelta

import pytest

from api.services import ai_coach_opponent as engine
from scripts import opponent_backtest


def _game(game_id, started_at, actions=(), series_id="series"):
    return engine.Game(
        game_id=game_id,
        series_id=series_id,
        started_at=started_at,
        team_ids=("A", "B"),
        actions=list(actions),
    )


def test_backtest_context_contains_only_games_before_each_prediction(monkeypatch):
    start = datetime(2026, 1, 1)
    history = engine.History(
        games=[
            _game("g1", start),
            _game("g2", start + timedelta(days=1)),
            _game("g3", start + timedelta(days=1)),
            _game("g4", start + timedelta(days=2)),
        ],
        names={},
    )
    observed_context_game_ids = []
    build_context = opponent_backtest.build_context

    def record_context(games, team_id, user_id):
        observed_context_game_ids.append(tuple(game.game_id for game in games))
        return build_context(games, team_id, user_id)

    monkeypatch.setattr(opponent_backtest, "build_context", record_context)

    opponent_backtest.backtest(history, holdout=3, fearless_series_ids={"series"})

    assert observed_context_game_ids == [
        ("g1",),
        ("g1",),
        ("g1",),
        ("g1",),
        ("g1", "g2", "g3"),
        ("g1", "g2", "g3"),
    ]


def test_future_repeated_pick_does_not_change_earlier_fearless_locks(monkeypatch):
    start = datetime(2026, 1, 1)
    observed = []

    def record_rank(context, names, kind, taken, team_picks, user_picks, team_kind_count):
        observed.append((context.team.games, set(taken)))
        return []

    monkeypatch.setattr(opponent_backtest, "rank", record_rank)

    def run_backtest(future_pick):
        observed.clear()
        history = engine.History(
            games=[
                _game("g1", start, [("A", "pick", "c1")]),
                _game("g2", start + timedelta(days=1), [("A", "pick", "c2")]),
                _game("g3", start + timedelta(days=2), [("A", "pick", future_pick)]),
            ],
            names={"c1": "One", "c2": "Two", "c3": "Three"},
        )
        opponent_backtest.backtest(history, holdout=2, fearless_series_ids={"series"})
        return observed.copy()

    unique_future_pick = run_backtest("c3")
    later_repeated_pick = run_backtest("c1")

    assert unique_future_pick[0] == later_repeated_pick[0] == (1, {"c1"})


def test_unverified_series_is_context_but_never_an_evaluation_target(monkeypatch):
    start = datetime(2026, 1, 1)
    observed = []

    def record_rank(context, names, kind, taken, team_picks, user_picks, team_kind_count):
        observed.append((context.team.games, set(taken)))
        return []

    monkeypatch.setattr(opponent_backtest, "rank", record_rank)
    history = engine.History(
        games=[
            _game("g1", start, [("A", "pick", "c1")], series_id="regular"),
            _game(
                "g2", start + timedelta(days=1), [("A", "pick", "c2")], series_id="fearless"
            ),
            _game("g3", start + timedelta(days=2), [("A", "pick", "c3")], series_id="regular"),
        ],
        names={"c1": "One", "c2": "Two", "c3": "Three"},
    )

    opponent_backtest.backtest(history, holdout=1, fearless_series_ids={"fearless"})

    assert observed == [(1, set())]


def test_holdout_selects_latest_verified_games_and_ignores_later_unverified_game(monkeypatch):
    start = datetime(2026, 1, 1)
    observed_context_game_ids = []
    build_context = opponent_backtest.build_context

    def record_context(games, team_id, user_id):
        observed_context_game_ids.append(tuple(game.game_id for game in games))
        return build_context(games, team_id, user_id)

    monkeypatch.setattr(opponent_backtest, "build_context", record_context)
    history = engine.History(
        games=[
            _game("g1", start, [("A", "pick", "c1")], series_id="verified-old"),
            _game(
                "g2",
                start + timedelta(days=1),
                [("A", "pick", "c2")],
                series_id="verified-new",
            ),
            _game(
                "g3",
                start + timedelta(days=2),
                [("A", "pick", "c3")],
                series_id="regular",
            ),
        ],
        names={"c1": "One", "c2": "Two", "c3": "Three"},
    )

    opponent_backtest.backtest(
        history,
        holdout=1,
        fearless_series_ids={"verified-old", "verified-new"},
    )

    assert observed_context_game_ids == [("g1",), ("g1",)]


def test_repeated_picks_in_verified_fearless_series_remain_locked(monkeypatch):
    start = datetime(2026, 1, 1)
    observed_taken = []

    def record_rank(context, names, kind, taken, team_picks, user_picks, team_kind_count):
        observed_taken.append(set(taken))
        return []

    monkeypatch.setattr(opponent_backtest, "rank", record_rank)
    history = engine.History(
        games=[
            _game("g1", start, [("A", "pick", "c1")]),
            _game("g2", start + timedelta(days=1), [("B", "pick", "c1")]),
            _game("g3", start + timedelta(days=2), [("A", "pick", "c2")]),
        ],
        names={"c1": "One", "c2": "Two"},
    )

    opponent_backtest.backtest(history, holdout=1, fearless_series_ids={"series"})

    assert observed_taken == [{"c1"}]


@pytest.mark.parametrize(
    ("holdout", "fearless_series_ids", "message"),
    [
        (0, {"series"}, "positive"),
        (1, set(), "non-empty"),
        (1, {" "}, "non-empty"),
        (1, {"unknown"}, "Unknown Fearless series"),
    ],
)
def test_backtest_rejects_invalid_holdout_or_series_ids(holdout, fearless_series_ids, message):
    history = engine.History(games=[_game("g1", datetime(2026, 1, 1))], names={})

    with pytest.raises(ValueError, match=message):
        opponent_backtest.backtest(history, holdout, fearless_series_ids)


@pytest.mark.parametrize(
    "argv",
    [
        ["opponent_backtest.py"],
        ["opponent_backtest.py", "--fearless-series", "series", "--games", "0"],
        ["opponent_backtest.py", "--fearless-series", "   "],
    ],
)
def test_cli_rejects_missing_or_invalid_arguments_before_loading_history(monkeypatch, argv):
    monkeypatch.setattr(sys, "argv", argv)

    def fail_if_loaded(database_url):
        pytest.fail("invalid arguments must be rejected before loading history")

    monkeypatch.setattr(engine, "DraftHistoryProvider", fail_if_loaded)

    with pytest.raises(SystemExit):
        opponent_backtest.main()