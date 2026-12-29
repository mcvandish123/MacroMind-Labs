from collections.abc import Iterable
from typing import Any

from api.schemas.ai_coach import (
    PracticeDraftAction,
    PracticeGame,
    PracticeSeries,
    PracticeTeam,
)
from api.services.grid_database import GridDatabase

SERIES_LIMIT = 100  # Most recent series shown in the dropdown.

SERIES_SQL = """
with series_teams as (
    select g.series_id,
           count(*) as games_played,
           min(least(g.blue_team_id, g.red_team_id)) as team_a_id,
           max(greatest(g.blue_team_id, g.red_team_id)) as team_b_id
    from grid.games g
    where g.valid
      and g.blue_team_id is not null
      and g.red_team_id is not null
    group by g.series_id
    having %(team_id)s::text is null
        or bool_or(%(team_id)s::text in (g.blue_team_id, g.red_team_id))
)
select s.series_id, s.event, s.stage, s.scheduled_start, s.best_of,
       st.games_played,
       st.team_a_id, ta.name as team_a_name,
       st.team_b_id, tb.name as team_b_name
from series_teams st
join grid.series s on s.series_id = st.series_id
join grid.teams ta on ta.team_id = st.team_a_id
join grid.teams tb on tb.team_id = st.team_b_id
order by s.scheduled_start desc nulls last, s.series_id
limit %(limit)s
"""

GAMES_SQL = """
select g.game_id, g.game_number, g.winner_team_id, g.started_at,
       g.blue_team_id, blue.name as blue_name,
       g.red_team_id, red.name as red_name
from grid.games g
left join grid.teams blue on blue.team_id = g.blue_team_id
left join grid.teams red on red.team_id = g.red_team_id
where g.series_id = %(series_id)s and g.valid
order by g.game_number
"""

# Left join: a missed ban has no champion, and must stay in the draft.
DRAFTS_SQL = """
select a.game_id, a.team_id, a.action, a.champion_id, c.name as champion_name
from grid.draft_actions a
join grid.games g on g.game_id = a.game_id
left join grid.champions c on c.champion_id = a.champion_id
where g.series_id = %(series_id)s and g.valid
order by a.game_id, a.seq
"""


class AiCoachMatchesProvider(GridDatabase):
    """Series and games for the AI Rival Coach match picker, from Supabase."""

    def list_series(
        self, team_id: str | None = None, limit: int = SERIES_LIMIT
    ) -> list[PracticeSeries]:
        rows = self._query(SERIES_SQL, {"team_id": team_id, "limit": limit})
        return [build_series(row) for row in rows]

    def list_games(self, series_id: str) -> list[PracticeGame]:
        rows = self._query(GAMES_SQL, {"series_id": series_id})
        if not rows:
            return []
        actions = self._query(DRAFTS_SQL, {"series_id": series_id})
        return [
            build_game(row, [a for a in actions if a["game_id"] == row["game_id"]])
            for row in rows
        ]


def build_series(row: dict[str, Any]) -> PracticeSeries:
    """One database row to one dropdown entry."""
    return PracticeSeries(
        series_id=row["series_id"],
        event=row["event"],
        stage=row["stage"],
        scheduled_start=row["scheduled_start"],
        best_of=row["best_of"],
        games_played=row["games_played"],
        team_a=PracticeTeam(team_id=row["team_a_id"], name=row["team_a_name"]),
        team_b=PracticeTeam(team_id=row["team_b_id"], name=row["team_b_name"]),
    )


def build_game(
    row: dict[str, Any], actions: Iterable[dict[str, Any]] = ()
) -> PracticeGame:
    """One database row to one game, with its draft and the team names when known."""
    return PracticeGame(
        game_id=row["game_id"],
        game_number=row["game_number"],
        blue=_team(row["blue_team_id"], row["blue_name"]),
        red=_team(row["red_team_id"], row["red_name"]),
        winner_team_id=row["winner_team_id"],
        started_at=row["started_at"],
        draft=[
            PracticeDraftAction(
                kind=action["action"],
                team_id=action["team_id"],
                champion_id=action["champion_id"],
                champion_name=action["champion_name"],
            )
            for action in actions
        ],
    )


def _team(team_id: str | None, name: str | None) -> PracticeTeam | None:
    if not team_id:
        return None
    return PracticeTeam(team_id=team_id, name=name or team_id)
