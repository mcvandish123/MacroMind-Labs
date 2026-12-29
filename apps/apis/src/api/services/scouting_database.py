"""Scouting data for the AI Coach, read from Supabase instead of the GRID files."""

from collections import Counter, defaultdict
from threading import Lock
from typing import Any

from api.schemas.scouting import (
    DraftCoverage,
    ScoutingDraftAction,
    ScoutingGame,
    ScoutingSeriesData,
    ScoutingTeam,
)
from api.services.data_loader import BANS_PER_TEAM, PICKS_PER_TEAM
from api.services.grid_database import GridDatabase

# A series without a valid game still gets one row, with an empty game_id.
GAMES_SQL = """
select s.series_id, s.event, s.stage, s.scheduled_start,
       g.game_id, g.game_number, g.started_at, g.winner_team_id,
       g.blue_team_id, blue.name as blue_name,
       g.red_team_id, red.name as red_name
from grid.series s
left join grid.games g on g.series_id = s.series_id and g.valid
left join grid.teams blue on blue.team_id = g.blue_team_id
left join grid.teams red on red.team_id = g.red_team_id
order by s.series_id, g.game_number, g.game_id
"""
ACTIONS_SQL = """
select a.game_id, a.seq, a.team_id, a.action, a.champion_id, c.name as champion_name
from grid.draft_actions a
left join grid.champions c on c.champion_id = a.champion_id
order by a.game_id, a.seq
"""


class ScoutingDatabaseProvider(GridDatabase):
    """A ScoutingDataProvider that loads every series at once and keeps it in memory.

    Restart the backend after reloading GRID data.
    """

    def __init__(self, database_url: str | None):
        super().__init__(database_url)
        self._series: dict[str, ScoutingSeriesData] = {}
        self._lock = Lock()

    def list_series_ids(self) -> list[str]:
        return list(self._load())

    def load_series(self, series_id: str) -> ScoutingSeriesData:
        series = self._load().get(series_id.strip())
        return series or _build_one_series({"series_id": series_id}, [])

    def invalidate(self, series_id: str | None = None) -> None:
        """Everything is loaded together, so one series can't be dropped on its own."""
        with self._lock:
            self._series = {}

    def _load(self) -> dict[str, ScoutingSeriesData]:
        # The lock makes requests that arrive together share one load.
        # A failed or empty load is not kept, so the next request tries again.
        with self._lock:
            if not self._series:
                self._series = build_series(
                    self._query(GAMES_SQL), self._query(ACTIONS_SQL)
                )
            return self._series


def build_series(
    games: list[dict[str, Any]], actions: list[dict[str, Any]]
) -> dict[str, ScoutingSeriesData]:
    """Database rows to the same records GridDataLoader builds from the GRID files."""
    actions_by_game: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in actions:
        actions_by_game[row["game_id"]].append(row)

    series_rows: dict[str, dict[str, Any]] = {}
    games_by_series: dict[str, list[ScoutingGame]] = defaultdict(list)
    for row in games:
        series_rows.setdefault(row["series_id"], row)
        if row["game_id"] is None:
            continue
        game = _build_game(row, actions_by_game[row["game_id"]])
        if game is not None:
            games_by_series[row["series_id"]].append(game)
    return {
        series_id: _build_one_series(row, games_by_series[series_id])
        for series_id, row in series_rows.items()
    }


def _build_one_series(
    row: dict[str, Any], games: list[ScoutingGame]
) -> ScoutingSeriesData:
    has_gaps = any(
        game.draft_coverage != "complete"
        or any(team.side is None for team in game.teams)
        for game in games
    )
    # Only the first feed session of a series is stored in the database.
    sessions = 1 if games else 0
    return ScoutingSeriesData(
        series_id=row["series_id"],
        status="unavailable" if not games else "partial" if has_gaps else "available",
        event=row.get("event"),
        stage=row.get("stage"),
        scheduled_start=row.get("scheduled_start"),
        metadata_available=True,
        session_count=sessions,
        valid_session_count=sessions,
        games=games,
    )


def _build_game(
    row: dict[str, Any], action_rows: list[dict[str, Any]]
) -> ScoutingGame | None:
    """One game, or None when its two teams are not known."""
    teams = {
        row[f"{side}_team_id"]: ScoutingTeam(
            team_id=row[f"{side}_team_id"], name=row[f"{side}_name"], side=side
        )
        for side in ("blue", "red")
        if row[f"{side}_team_id"]
    }
    if len(teams) < 2:
        # A side was not recorded: the draft still says which teams played.
        for action in action_rows:
            team_id = action["team_id"]
            teams.setdefault(team_id, ScoutingTeam(team_id=team_id))
    if len(teams) != 2:
        return None

    actions = [
        ScoutingDraftAction(
            action_id=f"{action['game_id']}:{action['seq']}",
            sequence_number=action["seq"],
            kind=action["action"],
            team_id=action["team_id"],
            champion_id=action["champion_id"],
            champion_name=action["champion_name"],
        )
        for action in action_rows
        # A missed ban has no champion, so the draft counts as partial, as in the files.
        if action["champion_id"] and action["team_id"] in teams
    ]
    winner = row["winner_team_id"]
    return ScoutingGame(
        series_id=row["series_id"],
        session_number=1,
        game_id=row["game_id"],
        game_number=row["game_number"],
        started_at=row["started_at"],
        winner_team_id=winner if winner in teams else None,
        teams=list(teams.values()),
        draft_actions=actions,
        draft_coverage=_coverage(actions, len(action_rows), teams),
    )


def _coverage(
    actions: list[ScoutingDraftAction], recorded: int, team_ids: dict[str, ScoutingTeam]
) -> DraftCoverage:
    """The same rule as GridDataLoader: five picks and five bans for each team."""
    if not actions:
        return "missing"
    counts = Counter((action.team_id, action.kind) for action in actions)
    full = {
        (team_id, kind): size
        for team_id in team_ids
        for kind, size in (("pick", PICKS_PER_TEAM), ("ban", BANS_PER_TEAM))
    }
    return "complete" if len(actions) == recorded and counts == full else "partial"
