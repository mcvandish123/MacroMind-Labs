from datetime import date

from pydantic import BaseModel

from api.schemas.scouting import ScoutingConfidenceTier


class GridTeam(BaseModel):
    team_id: str
    name: str


class ChampionRecord(BaseModel):
    champion_id: str
    name: str
    games: int
    wins: int
    last_played: date


class PlayerPool(BaseModel):
    player_id: str
    name: str
    role: str | None
    games: int
    kda: float
    kill_participation: float | None
    confidence: ScoutingConfidenceTier
    champions: list[ChampionRecord]


class TeamPools(BaseModel):
    """Champions each player of the team's latest GRID lineup has played, for any team."""

    team_id: str
    name: str
    lineup_date: date
    players: list[PlayerPool]
