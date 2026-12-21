from typing import Any

from api.schemas.pools import ChampionRecord, GridTeam, PlayerPool, TeamPools
from api.services.grid_database import GridDatabase
from api.services.scouting_stats import ScoutingStatsService

ROLES = ("Top", "Jungle", "Mid", "Bot", "Support")

TEAMS_SQL = """
select team_id, name
from grid.teams t
where exists (
    select 1 from grid.games g where g.valid and t.team_id in (g.blue_team_id, g.red_team_id)
)
order by lower(name), team_id
"""

POOLS_SQL = """
with latest as (
    select game_id, started_at
    from grid.games
    where valid and started_at is not null and %(team_id)s in (blue_team_id, red_team_id)
    order by started_at desc
    limit 1
), team_kills as (
    select game_id, team_id, coalesce(sum(kills), 0)::int as team_kills
    from grid.game_players
    group by game_id, team_id
)
select t.name as team_name, latest.started_at::date as lineup_date,
       p.player_id, p.name as player_name, p.role as main_role, lineup.role as latest_role,
       c.champion_id, c.name as champion_name,
       count(*) as games, count(*) filter (where gp.win) as wins, max(g.started_at)::date as last_played,
       coalesce(sum(gp.kills), 0)::int as kills, coalesce(sum(gp.deaths), 0)::int as deaths,
       coalesce(sum(gp.assists), 0)::int as assists,
       coalesce(sum(team_kills.team_kills), 0)::int as team_kills
from latest
join grid.game_players lineup on lineup.game_id = latest.game_id and lineup.team_id = %(team_id)s
join grid.teams t on t.team_id = lineup.team_id
join grid.players p on p.player_id = lineup.player_id
join grid.game_players gp on gp.player_id = p.player_id
join grid.games g on g.game_id = gp.game_id and g.valid and g.started_at is not null
join team_kills on team_kills.game_id = gp.game_id and team_kills.team_id = gp.team_id
join grid.champions c on c.champion_id = gp.champion_id
group by t.name, latest.started_at, p.player_id, p.name, p.role, lineup.role, c.champion_id, c.name
order by games desc, last_played desc, c.name
"""


class PlayerPoolsProvider(GridDatabase):
    def get_teams(self) -> list[GridTeam]:
        return [GridTeam(**row) for row in self._query(TEAMS_SQL)]

    def get_pools(self, team_id: str) -> TeamPools | None:
        rows = self._query(POOLS_SQL, {"team_id": team_id})
        return build_team_pools(team_id, rows) if rows else None


def build_team_pools(team_id: str, rows: list[dict[str, Any]]) -> TeamPools:
    """Group one row per (player, champion) into pools, players in role order."""
    by_player: dict[str, list[dict[str, Any]]] = {}
    for row in rows:
        by_player.setdefault(row["player_id"], []).append(row)

    # A single game's role can be misread after a lane swap, so prefer each player's main role.
    # Use the latest game's roles when main roles do not fill the lineup (a player changed role).
    main_roles = {records[0]["main_role"] for records in by_player.values()}
    role_key = "main_role" if main_roles == set(ROLES) else "latest_role"

    players = []
    for player_id, records in by_player.items():
        games = sum(record["games"] for record in records)
        kills = sum(record["kills"] for record in records)
        deaths = sum(record["deaths"] for record in records)
        assists = sum(record["assists"] for record in records)
        team_kills = sum(record["team_kills"] for record in records)
        players.append(
            PlayerPool(
                player_id=player_id,
                name=records[0]["player_name"],
                role=records[0][role_key],
                games=games,
                kda=round((kills + assists) / max(deaths, 1), 2),
                kill_participation=round((kills + assists) / team_kills, 3) if team_kills else None,
                confidence=ScoutingStatsService._confidence(games).tier,
                champions=[
                    ChampionRecord(
                        champion_id=record["champion_id"],
                        name=record["champion_name"],
                        games=record["games"],
                        wins=record["wins"],
                        last_played=record["last_played"],
                    )
                    for record in records
                ],
            )
        )
    players.sort(
        key=lambda player: ROLES.index(player.role) if player.role else len(ROLES)
    )
    return TeamPools(
        team_id=team_id,
        name=rows[0]["team_name"],
        lineup_date=rows[0]["lineup_date"],
        players=players,
    )
