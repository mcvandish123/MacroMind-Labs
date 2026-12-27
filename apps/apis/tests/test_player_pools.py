from collections.abc import Iterator
from datetime import date

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers.teams import get_player_pools_provider
from api.services.player_pools import (
    FIRST_PICKS_SQL,
    TEAMS_SQL,
    PlayerPoolsProvider,
    build_team_pools,
)

# Synthetic players and champions only.
LINEUP = [
    ("sup", "Support"),
    ("top", "Top"),
    ("mid", "Mid"),
    ("jg", "Jungle"),
    ("bot", "Bot"),
]


def _row(
    player_id: str,
    main_role: str | None,
    latest_role: str | None,
    champion: str = "c1",
    games: int = 4,
    kills: int = 0,
    deaths: int = 0,
    assists: int = 0,
    team_kills: int = 0,
    gold_earned_for_gpm: int = 0,
    duration_seconds_for_gpm: int = 0,
    gold_games_for_gpm: int = 0,
    gold_diffs_at_15_sum: int = 0,
    gold_diffs_at_15_games: int = 0,
    cs_leads_at_15: int = 0,
    cs_games_at_15: int = 0,
    first_bloods: int = 0,
    first_blood_games: int = 0,
) -> dict:
    return {
        "team_name": "Alpha",
        "lineup_date": date(2026, 1, 2),
        "player_id": player_id,
        "player_name": player_id.upper(),
        "main_role": main_role,
        "latest_role": latest_role,
        "champion_id": champion,
        "champion_name": champion.upper(),
        "games": games,
        "wins": 1,
        "last_played": date(2026, 1, 1),
        "kills": kills,
        "deaths": deaths,
        "assists": assists,
        "team_kills": team_kills,
        "gold_earned_for_gpm": gold_earned_for_gpm,
        "duration_seconds_for_gpm": duration_seconds_for_gpm,
        "gold_games_for_gpm": gold_games_for_gpm,
        "gold_diffs_at_15_sum": gold_diffs_at_15_sum,
        "gold_diffs_at_15_games": gold_diffs_at_15_games,
        "cs_leads_at_15": cs_leads_at_15,
        "cs_games_at_15": cs_games_at_15,
        "first_bloods": first_bloods,
        "first_blood_games": first_blood_games,
    }


class _StubProvider(PlayerPoolsProvider):
    def __init__(self, rows: list[dict], first_picks_rows: list[dict] | None = None):
        super().__init__("unused")
        self.rows = rows
        self.first_picks_rows = first_picks_rows or []

    def _query(self, sql, params=None):
        if sql == TEAMS_SQL:
            return [{"team_id": "1", "name": "Alpha"}]
        if sql == FIRST_PICKS_SQL:
            return self.first_picks_rows if params == {"team_id": "1"} else []
        return self.rows if params == {"team_id": "1"} else []


@pytest.fixture
def client() -> Iterator[TestClient]:
    yield TestClient(app)
    app.dependency_overrides.pop(get_player_pools_provider, None)


def test_players_are_in_role_order_with_grouped_champions() -> None:
    rows = [_row("top", "Top", "Top", "c2", games=20)] + [
        _row(p, role, role) for p, role in LINEUP
    ]

    pools = build_team_pools("1", rows)

    assert [player.player_id for player in pools.players] == [
        "top",
        "jg",
        "mid",
        "bot",
        "sup",
    ]
    assert [(c.champion_id, c.games) for c in pools.players[0].champions] == [
        ("c2", 20),
        ("c1", 4),
    ]
    assert (pools.players[0].games, pools.players[0].confidence) == (24, "medium")
    assert (pools.players[1].games, pools.players[1].confidence) == (
        4,
        "insufficient_data",
    )


def test_main_role_wins_over_a_misread_latest_game() -> None:
    misread = {"top": "Bot", "bot": "Top"}
    pools = build_team_pools(
        "1", [_row(p, role, misread.get(p, role)) for p, role in LINEUP]
    )

    assert {player.player_id: player.role for player in pools.players} == dict(LINEUP)


def test_latest_role_is_used_when_a_player_changed_role() -> None:
    # "sup" was a jungler before, so main roles alone would leave the team without a support.
    pools = build_team_pools(
        "1", [_row(p, "Jungle" if p == "sup" else role, role) for p, role in LINEUP]
    )

    assert {player.player_id: player.role for player in pools.players} == dict(LINEUP)


def test_unknown_role_is_kept_last() -> None:
    pools = build_team_pools("1", [_row("x", None, None), _row("top", "Top", "Top")])

    assert [(player.player_id, player.role) for player in pools.players] == [
        ("top", "Top"),
        ("x", None),
    ]


def test_kda_and_kill_participation_use_totals_across_champions() -> None:
    rows = [
        _row("top", "Top", "Top", "c1", kills=10, deaths=10, assists=0, team_kills=20),
        _row("top", "Top", "Top", "c2", kills=0, deaths=1, assists=9, team_kills=10),
    ]

    player = build_team_pools("1", rows).players[0]

    assert player.kda == 1.73
    assert [(champion.champion_id, champion.kda) for champion in player.champions] == [
        ("c1", 1.0),
        ("c2", 9.0),
    ]
    assert player.kill_participation == 0.633


def test_kda_uses_one_as_the_minimum_death_denominator() -> None:
    player = build_team_pools(
        "1", [_row("top", "Top", "Top", kills=4, deaths=0, assists=1, team_kills=10)]
    ).players[0]

    assert player.kda == 5.0
    assert player.champions[0].kda == 5.0


def test_kill_participation_is_none_when_team_has_no_kills() -> None:
    player = build_team_pools(
        "1", [_row("top", "Top", "Top", kills=0, deaths=1, assists=0, team_kills=0)]
    ).players[0]

    assert player.kill_participation is None


def test_early_game_stats_use_totals_across_champions() -> None:
    rows = [
        _row(
            "top",
            "Top",
            "Top",
            "c1",
            games=2,
            gold_earned_for_gpm=6_000,
            duration_seconds_for_gpm=1_200,
            gold_games_for_gpm=2,
            gold_diffs_at_15_sum=-40,
            gold_diffs_at_15_games=2,
            cs_leads_at_15=1,
            cs_games_at_15=2,
            first_bloods=1,
            first_blood_games=2,
        ),
        _row(
            "top",
            "Top",
            "Top",
            "c2",
            games=6,
            gold_earned_for_gpm=36_000,
            duration_seconds_for_gpm=3_600,
            gold_games_for_gpm=6,
            gold_diffs_at_15_sum=24,
            gold_diffs_at_15_games=6,
            cs_leads_at_15=5,
            cs_games_at_15=6,
            first_bloods=1,
            first_blood_games=6,
        ),
    ]

    player = build_team_pools("1", rows).players[0]

    assert player.gold_per_minute == 525.0
    assert player.gold_diff_at_15 == -2.0
    assert player.cs_lead_at_15_rate == 0.75
    assert player.first_blood_rate == 0.25


def test_early_game_stats_are_none_without_usable_games() -> None:
    player = build_team_pools("1", [_row("top", "Top", "Top")]).players[0]

    assert player.gold_per_minute is None
    assert player.gold_diff_at_15 is None
    assert player.cs_lead_at_15_rate is None
    assert player.first_blood_rate is None


def test_endpoints_return_teams_and_pools(client: TestClient) -> None:
    app.dependency_overrides[get_player_pools_provider] = lambda: _StubProvider(
        [
            _row(p, r, r, kills=1, deaths=1, assists=2, team_kills=5)
            for p, r in LINEUP
        ]
    )

    assert client.get("/teams").json() == [{"team_id": "1", "name": "Alpha"}]
    body = client.get("/teams/1/pools").json()
    assert (body["name"], body["lineup_date"], len(body["players"])) == (
        "Alpha",
        "2026-01-02",
        5,
    )
    assert all(
        (player["kda"], player["kill_participation"]) == (3.0, 0.6)
        for player in body["players"]
    )
    assert client.get("/teams/unknown/pools").status_code == 404


def test_first_picks_endpoint_returns_order_games_and_confidence(client: TestClient) -> None:
    first_picks_rows = [
        {"team_name": "Alpha", "champion_id": "c2", "champion_name": "C2", "games": 15},
        {"team_name": "Alpha", "champion_id": "c1", "champion_name": "C1", "games": 9},
    ]
    app.dependency_overrides[get_player_pools_provider] = lambda: _StubProvider(
        [], first_picks_rows
    )

    response = client.get("/teams/1/first-picks")

    assert response.status_code == 200
    assert response.json() == {
        "team_id": "1",
        "name": "Alpha",
        "games": 24,
        "confidence": "medium",
        "champions": [
            {"champion_id": "c2", "name": "C2", "games": 15},
            {"champion_id": "c1", "name": "C1", "games": 9},
        ],
    }


def test_first_picks_endpoint_returns_404_for_unknown_team(client: TestClient) -> None:
    app.dependency_overrides[get_player_pools_provider] = lambda: _StubProvider([])

    response = client.get("/teams/unknown/first-picks")

    assert response.status_code == 404
    assert response.json()["detail"] == "No GRID drafts found for this team"


def test_endpoints_report_a_missing_database(client: TestClient) -> None:
    app.dependency_overrides[get_player_pools_provider] = lambda: PlayerPoolsProvider(
        None
    )

    assert client.get("/teams").status_code == 503
    assert client.get("/teams/1/pools").status_code == 503
    assert client.get("/teams/1/first-picks").status_code == 503
