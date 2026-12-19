from collections.abc import Iterator
from datetime import date

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.routers.teams import get_player_pools_provider
from api.services.player_pools import TEAMS_SQL, PlayerPoolsProvider, build_team_pools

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
    }


class _StubProvider(PlayerPoolsProvider):
    def __init__(self, rows: list[dict]):
        super().__init__("unused")
        self.rows = rows

    def _query(self, sql, params=None):
        if sql == TEAMS_SQL:
            return [{"team_id": "1", "name": "Alpha"}]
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


def test_endpoints_return_teams_and_pools(client: TestClient) -> None:
    app.dependency_overrides[get_player_pools_provider] = lambda: _StubProvider(
        [_row(p, r, r) for p, r in LINEUP]
    )

    assert client.get("/teams").json() == [{"team_id": "1", "name": "Alpha"}]
    body = client.get("/teams/1/pools").json()
    assert (body["name"], body["lineup_date"], len(body["players"])) == (
        "Alpha",
        "2026-01-02",
        5,
    )
    assert client.get("/teams/unknown/pools").status_code == 404


def test_endpoints_report_a_missing_database(client: TestClient) -> None:
    app.dependency_overrides[get_player_pools_provider] = lambda: PlayerPoolsProvider(
        None
    )

    assert client.get("/teams").status_code == 503
    assert client.get("/teams/1/pools").status_code == 503
