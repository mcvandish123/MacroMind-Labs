"""Tests for the AI Coach's scouting data from the database.

Made-up teams and champions only. The provider's real SQL runs on an in-memory SQLite
copy of the grid tables, filled by the same build_rows that fills Supabase.
"""

import csv
import json
import random
import sqlite3
import time
from collections.abc import Iterator
from compression import zstd
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers import ai_coach as ai_coach_router
from api.routers.scouting import get_scouting_stats_service
from api.routers.teams import get_player_pools_provider
from api.schemas.ai_coach import CritiqueResult
from api.services.ai_coach_tendencies import get_opponent_tendencies
from api.services.data_loader import GridDataLoader
from api.services.grid_database import GridDatabase, GridDatabaseError
from api.services.scouting_database import ScoutingDatabaseProvider, build_series
from api.services.scouting_stats import ScoutingStatsService
from scripts.load_grid import COLUMNS, build_rows

TEAMS = {"t1": "Alpha", "t2": "Bravo", "t3": "Charlie"}
CHAMPIONS = {f"c{n:02}": f"Champion {n:02}" for n in range(40)}
DATABASE_DOWN = "The GRID database could not be read."

# --- Made-up GRID files -------------------------------------------------------


def _game(game_id, blue="t1", red="t2", *, winner="blue", date=None, sides=True):
    """A finished game with a full draft. The game ID decides the champions."""
    champions = random.Random(game_id).sample(sorted(CHAMPIONS), 20)
    draft = [
        {
            "id": f"{game_id}-{seq}",
            "sequenceNumber": seq,
            "type": "ban" if seq <= 10 else "pick",
            "drafter": {"id": red if seq % 2 else blue, "type": "team"},
            "draftable": {"id": c, "name": CHAMPIONS[c], "type": "character"},
        }
        for seq, c in enumerate(champions, start=1)
    ]
    return {
        "id": game_id,
        "finished": True,
        "startedAt": date,
        "teams": [
            {
                "id": team_id,
                "name": TEAMS[team_id],
                "side": side if sides else None,
                "won": winner == side,
                "players": [],
            }
            for side, team_id in (("blue", blue), ("red", red))
        ],
        "draftActions": draft,
    }


def _miss_ban(game, seq, draftable):
    game["draftActions"][seq - 1]["draftable"] = draftable
    return game


def _write_csv(path, header, rows):
    path.parent.mkdir(exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as file:
        csv.writer(file).writerows([header, *rows])


def _write_grid_files(data_dir: Path, series: dict[str, list[tuple[bool, list]]]):
    """series: ID -> its feed sessions, each as (valid, games)."""
    game_rows = []
    for series_id, sessions in series.items():
        envelopes = []
        for number, (valid, games) in enumerate(sessions, start=1):
            state = {"id": series_id, "valid": valid, "games": games}
            events = [
                {"type": "grid-started-feed"},
                {"type": "x", "includesFullState": True, "seriesState": state},
                {"type": "grid-ended-feed"},
            ]
            envelopes += [
                {"seriesId": series_id, "sequenceNumber": seq, "events": [event]}
                for seq, event in enumerate(events, start=1)
            ]
            for game_number, game in enumerate(games, start=1):
                winner = next((t["id"] for t in game["teams"] if t["won"]), "")
                teams = [t[key] for t in game["teams"] for key in ("id", "name", "side")]
                game_rows.append(
                    ["lol", series_id, game["id"], game_number, "16.1"]
                    + [game["startedAt"], winner, *teams, number, valid]
                )
        (data_dir / "lol").mkdir(exist_ok=True)
        with zstd.open(data_dir / "lol" / f"{series_id}.zst", "wt") as feed:
            feed.writelines(json.dumps(envelope) + "\n" for envelope in envelopes)

    _write_csv(
        data_dir / "lol" / "series.csv",
        ["series_id", "event", "stage", "scheduled_start", "teams", "file"],
        [[s, "Cup", "", "2026-01-01T00:00:00Z", "", f"lol/{s}.zst"] for s in series],
    )
    meta = data_dir / "meta"
    _write_csv(
        meta / "teams.csv",
        ["title", "team_id", "name"],
        [["lol", *team] for team in TEAMS.items()],
    )
    _write_csv(
        meta / "characters.csv",
        ["title", "character_id", "name"],
        [["lol", *champion] for champion in CHAMPIONS.items()],
    )
    _write_csv(
        meta / "players.csv", ["title", "player_id", "name", "latest_team_id"], []
    )
    _write_csv(meta / "rosters.csv", ["title"], [])
    _write_csv(
        meta / "games.csv",
        ["title", "series_id", "game_id", "game_number", "patch", "started_at"]
        + ["winner_team_id", "team1_id", "team1_name", "team1_side"]
        + ["team2_id", "team2_name", "team2_side", "session", "session_valid"],
        game_rows,
    )


class _SqliteProvider(ScoutingDatabaseProvider):
    """Runs the real queries on SQLite. It can count, slow down and fail them."""

    def __init__(self, rows=None):
        super().__init__("made-up")
        self.queries = 0
        self.failures = 0
        self.delay = 0.0
        self.connection = sqlite3.connect(":memory:", check_same_thread=False)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("attach ':memory:' as grid")
        for table, columns in COLUMNS.items():
            self.connection.execute(f"create table grid.{table} ({columns})")
            self.add(table, (rows or {}).get(table, []))

    def add(self, table, rows):
        marks = ", ".join("?" * len(COLUMNS[table].split(",")))
        self.connection.executemany(f"insert into grid.{table} values ({marks})", rows)

    def _query(self, sql, params=None):
        self.queries += 1
        time.sleep(self.delay)
        if self.failures:
            self.failures -= 1
            raise GridDatabaseError(DATABASE_DOWN)
        return [dict(row) for row in self.connection.execute(sql, params or {})]


def _both_services(data_dir, series):
    """The same made-up files, read directly and through the database."""
    _write_grid_files(data_dir, series)
    return (
        ScoutingStatsService(GridDataLoader(data_dir)),
        ScoutingStatsService(_SqliteProvider(build_rows(data_dir))),
    )


def _full_series(prefix="full", count=1, games=3):
    """Series between Alpha and Bravo without any gaps."""
    return {
        f"{prefix}{n:02}": [
            (
                True,
                [
                    _game(
                        f"{prefix}{n:02}-{number}",
                        *(("t1", "t2") if (n + number) % 2 else ("t2", "t1")),
                        winner="blue" if (n * number) % 3 else "red",
                        date=f"2026-02-{n + 1:02}T1{number}:00:00Z",
                    )
                    for number in range(1, games + 1)
                ],
            )
        ]
        for n in range(count)
    }


# --- The same numbers as the GRID files ----------------------------------------


@pytest.fixture(scope="module")
def services(tmp_path_factory):
    no_draft = _game("gaps-2")
    no_draft["draftActions"] = []
    half_draft = _game("gaps-3")
    del half_draft["draftActions"][12:]
    series = {
        **_full_series(count=8),
        "gaps": [
            (
                True,
                [
                    _miss_ban(_game("gaps-1"), 3, None),
                    no_draft,
                    half_draft,
                    _miss_ban(_game("gaps-4"), 4, {"id": "", "type": "character"}),
                ],
            )
        ],
        "invalid": [(False, [_game("invalid-1")])],
        "no-games": [(True, [])],
        "no-winner-or-date": [
            (
                True,
                [
                    _game("unknown-1", "t3", "t2", winner=None),
                    _game("unknown-2", "t3"),
                ],
            )
        ],
        "no-sides": [(True, [_game("no-sides-1", "t3", "t1", sides=False)])],
        # A short second session that GRID marks as not valid.
        "fragment": [(True, [_game("fragment-1")]), (False, [_game("junk-1")])],
    }
    return _both_services(tmp_path_factory.mktemp("grid"), series)


@pytest.mark.parametrize(
    "filters",
    [
        {},
        *[{"game_number": number} for number in range(1, 6)],
        {"side": "blue"},
        {"side": "red", "game_number": 2},
        {"score_before": "1-0"},
    ],
    ids=str,
)
@pytest.mark.parametrize("team_id", [*TEAMS, "unknown"])
def test_reports_match_the_grid_files(services, team_id, filters):
    from_files, from_database = (
        service.get_report(team_id, **filters).model_dump() for service in services
    )
    # Warnings and series counts describe the feed files. The AI Coach shows neither.
    for report in (from_files, from_database):
        del report["warnings"]
        del report["coverage"]["partial_series"]
        del report["coverage"]["unavailable_series"]
        del report["coverage"]["series_with_valid_sessions"]

    assert from_database == from_files


def test_comparison_covers_every_kind_of_gap(services):
    coverage = services[1].get_report("t1").coverage

    assert coverage.complete_draft_games == 24 + 1 + 1 + 2  # full, no-sides, fragment and skipped bans
    assert coverage.partial_draft_games == 1
    assert coverage.missing_draft_games == 1
    assert coverage.games_without_side == 1
    assert services[1].get_report("t3").coverage.games_without_dates == 3


@pytest.mark.parametrize("team_id", TEAMS)
def test_tendencies_match_the_grid_files(services, team_id):
    from_files, from_database = (
        get_opponent_tendencies(team_id, service) for service in services
    )

    assert from_database == from_files


def test_known_differences_from_the_grid_files(tmp_path):
    unfinished = _game("unfinished-1")
    unfinished["finished"] = False
    series = {
        # load_grid.py stores the first feed session only.
        "two-sessions": [(True, [_game("first-1")]), (True, [_game("second-1")])],
        # The database has no column that says a game was not finished.
        "unfinished": [(True, [unfinished])],
    }

    def game_ids(service):
        provider = service.provider
        return {
            game.game_id
            for series_id in provider.list_series_ids()
            for game in provider.load_series(series_id).games
        }

    files, database = _both_services(tmp_path, series)

    assert game_ids(files) == {"first-1", "second-1"}
    assert game_ids(database) == {"first-1", "unfinished-1"}


# --- Building records ------------------------------------------------------------


def _game_row(**changes):
    return {
        "series_id": "s1",
        "event": "Cup",
        "stage": None,
        "scheduled_start": None,
        "game_id": "g1",
        "game_number": 1,
        "started_at": None,
        "winner_team_id": "t1",
        "blue_team_id": "t1",
        "blue_name": "Alpha",
        "red_team_id": "t2",
        "red_name": "Bravo",
        **changes,
    }


def _action_row(seq, team_id, champion_id="c01", action="ban"):
    return {
        "game_id": "g1",
        "seq": seq,
        "team_id": team_id,
        "action": action,
        "champion_id": champion_id,
        "champion_name": CHAMPIONS.get(champion_id),
    }


def test_build_series_keeps_a_series_without_valid_games_as_unavailable():
    series = build_series([_game_row(game_id=None)], [])["s1"]

    assert (series.status, series.valid_session_count, series.games) == (
        "unavailable",
        0,
        [],
    )


def test_build_series_leaves_out_a_game_with_unknown_teams():
    row = _game_row(red_team_id=None, red_name=None)

    assert build_series([row], [_action_row(1, "t1")])["s1"].games == []


def test_build_series_ignores_a_winner_and_actions_from_another_team():
    actions = [_action_row(1, "t1"), _action_row(2, "t9")]

    game = build_series([_game_row(winner_team_id="t9")], actions)["s1"].games[0]

    assert game.winner_team_id is None
    assert [action.team_id for action in game.draft_actions] == ["t1"]
    assert game.draft_coverage == "partial"


def test_a_draft_with_only_missed_bans_counts_as_missing():
    game = build_series([_game_row()], [_action_row(1, "t1", None)])["s1"].games[0]

    assert game.draft_coverage == "missing"


def test_a_missed_ban_row_does_not_make_an_otherwise_complete_draft_partial():
    action_rows = []
    sequence = 1
    for team_id in ("t1", "t2"):
        for index in range(5):
            champion_id = None if team_id == "t1" and index == 0 else f"ban-{team_id}-{index}"
            action_rows.append(_action_row(sequence, team_id, champion_id))
            sequence += 1
    for team_id in ("t1", "t2"):
        for index in range(5):
            action_rows.append(_action_row(sequence, team_id, f"pick-{team_id}-{index}", "pick"))
            sequence += 1

    game = build_series([_game_row()], action_rows)["s1"].games[0]

    assert len(game.draft_actions) == 19
    assert game.draft_coverage == "complete"


# --- Loading once ------------------------------------------------------------------


@pytest.fixture
def provider(tmp_path):
    _write_grid_files(tmp_path, _full_series(count=2))
    return _SqliteProvider(build_rows(tmp_path))


def test_requests_that_arrive_together_share_one_load(provider):
    provider.delay = 0.05

    with ThreadPoolExecutor(max_workers=8) as executor:
        results = list(executor.map(lambda _: provider.load_series("full00"), range(8)))

    assert provider.queries == 2  # one for the games, one for the drafts
    assert all(result is results[0] for result in results)
    assert provider.list_series_ids() == ["full00", "full01"]


def test_unknown_series_is_unavailable(provider):
    assert provider.load_series("nope").status == "unavailable"


def test_a_failed_load_is_not_remembered(provider):
    provider.failures = 1

    with pytest.raises(GridDatabaseError):
        provider.list_series_ids()

    assert provider.list_series_ids() == ["full00", "full01"]


def test_an_empty_database_is_not_remembered():
    provider = _SqliteProvider()
    service = ScoutingStatsService(provider)
    assert get_opponent_tendencies("t1", service).status == "unavailable"

    provider.add("series", [("s1", "Cup", None, None, 3)])

    assert provider.list_series_ids() == ["s1"]


def test_invalidate_loads_the_data_again(provider):
    provider.list_series_ids()
    provider.invalidate("full00")
    provider.list_series_ids()

    assert provider.queries == 4


# --- The endpoints -------------------------------------------------------------------

CRITIQUE_BODY = {
    "game_id": "g",
    "game_number": 1,
    "coach_team_id": "t1",
    "opponent_team_id": "t2",
    "coach_picks": [
        {"champion_id": f"c0{n}", "role": role}
        for n, role in enumerate(("Top", "Jungle", "Mid", "Bot", "Support"))
    ],
    "opponent_picks": [
        {"champion_id": f"c1{n}", "role": role}
        for n, role in enumerate(("Top", "Jungle", "Mid", "Bot", "Support"))
    ],
}


class _NoPools:
    def get_pools(self, team_id):
        return None


class _NoFiles:
    def get_report(self, *args, **kwargs):
        raise AssertionError("The GRID files must not be read.")


@pytest.fixture
def client(monkeypatch) -> Iterator[TestClient]:
    def critique_from_report(request, pools, scouting):
        # Only the data matters here, so no critique is written and no AI is called.
        report = scouting.get_report(request.opponent_team_id)
        return CritiqueResult(
            status="ok", takeaway=f"{report.samples.pick_denominator} games"
        )

    monkeypatch.setattr(ai_coach_router, "critique_draft", critique_from_report)
    monkeypatch.setitem(app.dependency_overrides, get_player_pools_provider, _NoPools)
    ai_coach_router.get_database_scouting_service.cache_clear()
    try:
        yield TestClient(app)
    finally:
        ai_coach_router.get_database_scouting_service.cache_clear()


def _ask(client, endpoint):
    if endpoint == "tendencies":
        return client.get("/ai-coach/tendencies", params={"team_id": "t2"})
    return client.post("/ai-coach/critique", json=CRITIQUE_BODY)


def _use_database(monkeypatch, provider):
    monkeypatch.setattr(ai_coach_router.settings, "database_url", "made-up")
    monkeypatch.setitem(app.dependency_overrides, get_scouting_stats_service, _NoFiles)
    monkeypatch.setattr(
        GridDatabase, "_query", lambda _, sql, params=None: provider._query(sql, params)
    )


@pytest.mark.parametrize("endpoint", ["tendencies", "critique"])
def test_endpoints_read_the_database_once_when_there_is_one(
    client, monkeypatch, provider, endpoint
):
    _use_database(monkeypatch, provider)

    responses = [_ask(client, endpoint) for _ in range(2)]

    assert [response.status_code for response in responses] == [200, 200]
    body = responses[0].json()
    assert body["status"] == "ok"
    assert body.get("sample_size") == 6 or body.get("takeaway") == "6 games"
    assert provider.queries == 2


@pytest.mark.parametrize("endpoint", ["tendencies", "critique"])
def test_endpoints_read_the_grid_files_without_a_database(
    client, monkeypatch, tmp_path, endpoint
):
    _write_grid_files(tmp_path, _full_series(count=2))
    files = ScoutingStatsService(GridDataLoader(tmp_path))
    monkeypatch.setitem(
        app.dependency_overrides, get_scouting_stats_service, lambda: files
    )

    response = _ask(client, endpoint)

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


@pytest.mark.parametrize("endpoint", ["tendencies", "critique"])
def test_a_failing_database_is_a_503_and_the_next_request_recovers(
    client, monkeypatch, provider, endpoint
):
    provider.failures = 1
    _use_database(monkeypatch, provider)

    failed = _ask(client, endpoint)
    recovered = _ask(client, endpoint)

    assert (failed.status_code, failed.json()) == (503, {"detail": DATABASE_DOWN})
    assert recovered.status_code == 200


def test_scout_report_pages_keep_using_the_grid_files(client, monkeypatch, tmp_path):
    _write_grid_files(tmp_path, _full_series(count=2))
    files = ScoutingStatsService(GridDataLoader(tmp_path))
    monkeypatch.setattr(ai_coach_router.settings, "database_url", "made-up")
    monkeypatch.setitem(
        app.dependency_overrides, get_scouting_stats_service, lambda: files
    )

    def fail(*args, **kwargs):
        raise AssertionError("The Scout Report must not read the database.")

    monkeypatch.setattr(GridDatabase, "_query", fail)

    response = client.get("/scouting/report", params={"team_id": "t1"})

    assert response.json()["samples"]["pick_denominator"] == 6
