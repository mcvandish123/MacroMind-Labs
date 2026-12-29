import json
import sys
from datetime import UTC, date, datetime, timedelta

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


# Choosing matches by tournament. Every name, date and match below is made up.

EVENTS = [
    opponent_backtest.FearlessEvent(
        "LCK Cup 2025", ("LCK", "Champions Korea"), date(2025, 1, 15), date(2025, 3, 9)
    ),
    opponent_backtest.FearlessEvent(
        "MSI 2025", ("MSI", "Mid-Season Invitational"), date(2025, 6, 27), date(2025, 7, 12)
    ),
]


def _series_row(series_id, event, day, best_of=3):
    return {
        "series_id": series_id,
        "event": event,
        "scheduled_start": day and datetime(*day, 12, tzinfo=UTC),
        "best_of": best_of,
    }


def _history_of(rows, day=(2025, 2, 1)):
    games = [
        _game(
            f"{row['series_id']}-1",
            row["scheduled_start"] or datetime(*day),
            series_id=row["series_id"],
        )
        for row in rows
    ]
    return engine.History(games=games, names={})


def _select(rows, events=EVENTS, numbers=None):
    return opponent_backtest.select_series(_history_of(rows), events, rows, numbers or {})


def test_the_event_list_is_complete_and_uses_official_sources():
    events = opponent_backtest.load_events()
    rows = json.loads(
        opponent_backtest.EVENTS_FILE.read_text(encoding="utf-8")
    )["events"]

    assert len({e.name for e in events}) == len(events) == len(rows)
    assert all(e.start < e.end and e.event_names for e in events)
    official = ("https://lolesports.com/", "https://cdn.sanity.io/files/dsfx7636/")
    assert all(row["source"].startswith(official) for row in rows)
    # Two entries for one league must not overlap, or a match could get the wrong name.
    for a in events:
        for b in events:
            if a is not b and a.event_names == b.event_names:
                assert a.end < b.start or b.end < a.start


def test_event_names_written_differently_match_but_other_leagues_do_not():
    rows = [
        _series_row("plain", "LCK Cup 2025", (2025, 2, 1)),
        _series_row("dashes", "lck - split_1 (2025)", (2025, 2, 1)),
        _series_row("long", "League of Legends CHAMPIONS KOREA", (2025, 2, 1)),
        _series_row("accent", "Mid\u2013S\u00e9ason Invitational", (2025, 7, 1)),
        _series_row("second-tier", "LCK Challengers League", (2025, 2, 1)),
        _series_row("short-second-tier", "LCK CL 2025", (2025, 2, 1)),
        _series_row("inside-a-word", "SLCKX Open", (2025, 2, 1)),
    ]

    selection = _select(rows)

    assert selection.series == {
        "plain": "LCK Cup 2025",
        "dashes": "LCK Cup 2025",
        "long": "LCK Cup 2025",
        "accent": "MSI 2025",
    }
    assert selection.unmatched.total() == 3


def test_events_only_match_inside_their_dates_and_without_a_schedule_use_the_first_game():
    rows = [
        _series_row("before", "LCK", (2025, 1, 14)),
        _series_row("first-day", "LCK", (2025, 1, 15)),
        _series_row("last-day", "LCK", (2025, 3, 9)),
        _series_row("after", "LCK", (2025, 3, 10)),
        _series_row("unscheduled", "LCK", None),
    ]

    assert set(_select(rows).series) == {"first-day", "last-day", "unscheduled"}


def test_best_of_one_matches_are_left_out_and_counted():
    rows = [
        _series_row("bo1", "LCK", (2025, 2, 1), best_of=1),
        _series_row("unknown", "LCK", (2025, 2, 1), best_of=None),
        _series_row("second-game", "LCK", (2025, 2, 1), best_of=None),
        _series_row("bo3", "LCK", (2025, 2, 1)),
    ]

    selection = _select(rows, numbers={"second-game-1": 2})

    assert set(selection.series) == {"second-game", "bo3"}
    assert selection.single_game == 2


def test_tournaments_are_chosen_by_words_and_cut_to_the_dates():
    choose = opponent_backtest.choose_events

    assert choose(EVENTS) == EVENTS
    assert [e.name for e in choose(EVENTS, ["2025 lck", "LCK"])] == ["LCK Cup 2025"]
    [event] = choose(EVENTS, None, date(2025, 3, 1), date(2025, 6, 1))
    assert (event.name, event.start, event.end) == (
        "LCK Cup 2025",
        date(2025, 3, 1),
        date(2025, 3, 9),
    )
    with pytest.raises(ValueError, match="No tournament"):
        choose(EVENTS, ["Unknown Cup"])
    with pytest.raises(ValueError, match="No tournament"):
        choose(EVENTS, ["  "])


@pytest.mark.parametrize(
    "options",
    [
        ["--fearless-event", "Unknown Cup"],
        ["--all-fearless-events", "--from", "2031-01-01"],
        ["--all-fearless-events", "--from", "2025-06-01", "--to", "2025-05-01"],
        ["--all-fearless-events", "--from", "soon"],
        ["--from", "2025-01-01"],
        ["--fearless-series", "series", "--to", "2025-01-01"],
    ],
)
def test_cli_refuses_an_empty_choice_before_loading_history(monkeypatch, options):
    monkeypatch.setattr(sys, "argv", ["opponent_backtest.py", *options])
    monkeypatch.setattr(
        engine, "DraftHistoryProvider", lambda url: pytest.fail("nothing may be loaded")
    )

    with pytest.raises(SystemExit) as stopped:
        opponent_backtest.main()

    assert stopped.value.code == 2


# Results


def _choice(series_id, rival_hit, popular_hit, kind="pick", game_number=1, offered=True):
    return opponent_backtest.Choice(
        series_id, kind, game_number, rival_hit, popular_hit, offered
    )


def test_game_numbers_come_from_the_data_when_a_game_is_missing():
    start = datetime(2026, 1, 1)
    history = engine.History(
        games=[
            _game("g1", start, [("A", "pick", "c1")]),
            _game("g3", start + timedelta(days=1), [("A", "pick", "c2"), ("B", "ban", "c3")]),
        ],
        names={"c1": "One", "c2": "Two", "c3": "Three"},
    )
    numbers = {"g1": 1, "g3": 3}

    choices = opponent_backtest.backtest(history, 5, {"series"}, numbers)

    assert [(c.kind, c.game_number) for c in choices] == [("pick", 1), ("pick", 3), ("ban", 3)]
    assert opponent_backtest.games_with_missing_locks(history, history.games, numbers) == 1
    text = opponent_backtest.summary(choices, {"series": "Made-up Cup"}, set(), 1)
    assert "Game 3: 1 choices" in text
    assert "Game 2" not in text
    assert "1 tested games come after a game that is missing" in text


def test_choices_missing_from_the_full_ranked_list_are_counted_as_never_offered():
    start = datetime(2026, 1, 1)
    history = engine.History(
        games=[
            _game("g1", start, [("A", "pick", "c1")], series_id="earlier"),
            _game("g2", start + timedelta(days=1), [("A", "pick", "c1"), ("B", "pick", "c2")]),
        ],
        names={"c1": "One", "c2": "Two"},
    )

    seen, unseen = opponent_backtest.backtest(history, 1, {"series"}, {"g2": 1})

    assert (seen.offered, seen.rival_hit, seen.popular_hit) == (True, True, True)
    assert (unseen.offered, unseen.rival_hit, unseen.popular_hit) == (False, False, False)
    text = opponent_backtest.summary([seen, unseen], {"series": "Made-up Cup"}, set())
    assert "never offered 1 (50.0%)" in text


def test_margin_of_error_on_known_examples():
    # Every match has the same result, so resampling matches can't change the difference.
    same = [_choice(f"m{i}", hit, False) for i in range(10) for hit in (True, False)]
    assert opponent_backtest.margin_of_error(same) == (0.5, 0.5)

    # 100 matches of one choice, half +1 and half 0: 0.5 +/- 1.96 * sqrt(0.25 / 100).
    half = [_choice(f"m{i}", i % 2 == 0, False) for i in range(100)]
    low, high = opponent_backtest.margin_of_error(half)
    assert low == pytest.approx(0.402, abs=0.02)
    assert high == pytest.approx(0.598, abs=0.02)

    # The same choices in 10 matches that go all one way are less certain.
    grouped = [_choice(f"m{i % 10}", i % 2 == 0, False) for i in range(100)]
    low, high = opponent_backtest.margin_of_error(grouped)
    assert high - low > 0.4


def test_margin_is_the_same_with_the_same_seed_and_absent_with_few_matches():
    choices = [_choice(f"m{i}", i % 3 == 0, i % 4 == 0) for i in range(30)]
    margin = opponent_backtest.margin_of_error

    assert margin(choices) == margin(choices)
    assert margin(choices, seed=1) != margin(choices, seed=2)
    assert margin(choices[:9]) is None


def test_summary_says_when_there_is_no_clear_difference():
    names = {f"m{i}": "Made-up Cup" for i in range(20)}
    even = [_choice(f"m{i}", i % 2 == 0, i % 2 == 1) for i in range(20)]
    ahead = [_choice(f"m{i}", True, False, kind="ban") for i in range(20)]

    picks, bans = opponent_backtest.summary(even + ahead, names, set()).split("Bans,")

    assert "rival 50.0%, popular 50.0%, difference +0.0 points" in picks
    assert "no clear difference" in picks
    assert "difference +100.0 points (95% margin +100.0 to +100.0)" in bans
    assert "no clear difference" not in bans


def test_repeated_champion_is_found_in_any_game_of_the_match():
    start = datetime(2026, 1, 1)
    history = engine.History(
        games=[
            _game("g1", start, [("A", "pick", "c1"), ("B", "ban", "c2")], "repeat"),
            _game("g2", start, [("B", "pick", "c1")], "repeat"),
            _game("g3", start, [("A", "pick", "c1"), ("B", "ban", "c2")], "fine"),
            _game("g4", start, [("A", "pick", "c2"), ("B", "ban", "c1")], "fine"),
            _game("g5", start, [("A", "pick", "c1")], "other"),
            _game("g6", start, [("A", "pick", "c1")], "other"),
        ],
        names={},
    )

    assert opponent_backtest.repeated_pick_series(history, {"repeat", "fine"}) == {"repeat"}


class _MadeUpProvider:
    def __init__(self, history, series_rows, numbers):
        self.history = history
        self.rows = {
            opponent_backtest.SERIES_SQL: series_rows,
            opponent_backtest.NUMBERS_SQL: [
                {"game_id": g, "series_id": "", "game_number": n} for g, n in numbers.items()
            ],
        }

    def load(self):
        return self.history

    def _query(self, sql):
        return self.rows[sql]


def _run_main(monkeypatch, provider, *options):
    monkeypatch.setattr(engine, "DraftHistoryProvider", lambda url: provider)
    monkeypatch.setattr(opponent_backtest, "load_events", lambda: EVENTS)
    monkeypatch.setattr(sys, "argv", ["opponent_backtest.py", *options])
    opponent_backtest.main()


def test_run_combines_tournaments_with_ids_and_keeps_the_summary_safe(monkeypatch, capsys):
    start = datetime(2025, 2, 1, 12, tzinfo=UTC)
    rows = [
        _series_row("secret-listed", "LCK - Secret Stage", (2025, 2, 1)),
        _series_row("secret-by-id", "Secret Cup", (2025, 2, 2)),
    ]
    history = engine.History(
        games=[
            _game("game-x", start, [("A", "pick", "c1")], "secret-listed"),
            _game("game-y", start + timedelta(hours=1), [("B", "pick", "c1")], "secret-listed"),
            _game("game-z", start + timedelta(days=1), [("A", "ban", "c2")], "secret-by-id"),
        ],
        names={"c1": "One", "c2": "Two"},
    )
    provider = _MadeUpProvider(history, rows, {"game-x": 1, "game-y": 2, "game-z": 1})

    _run_main(
        monkeypatch, provider, "--all-fearless-events", "--fearless-series", "secret-by-id"
    )

    output = capsys.readouterr()
    check, shared = output.out.split("SUMMARY, SAFE TO SHARE")
    assert "LCK Cup 2025 <- LCK - Secret Stage: 1 matches" in check
    assert "  LCK Cup 2025: 1\n" in shared
    assert "  Chosen by ID: 1\n" in shared
    assert "WARNING: LCK Cup 2025: 1 of 1" in shared
    assert "Secret" not in shared and "secret" not in shared and "game-" not in shared
    assert "3 of 3 games" in output.err


def test_run_stops_when_no_match_belongs_to_the_tournaments(monkeypatch, capsys):
    rows = [_series_row("s", "Another League", (2025, 2, 1))]
    provider = _MadeUpProvider(_history_of(rows), rows, {})

    with pytest.raises(SystemExit, match="No match"):
        _run_main(monkeypatch, provider, "--all-fearless-events")

    assert "Another League: 1 matches" in capsys.readouterr().out
