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
    kda: float | None = None


class PlayerPool(BaseModel):
    player_id: str
    name: str
    role: str | None
    games: int
    kda: float
    kill_participation: float | None
    gold_per_minute: float | None
    gold_diff_at_15: float | None
    cs_lead_at_15_rate: float | None
    first_blood_rate: float | None
    confidence: ScoutingConfidenceTier
    champions: list[ChampionRecord]


class TeamPools(BaseModel):
    """Champions each player of the team's latest GRID lineup has played, for any team."""

    team_id: str
    name: str
    lineup_date: date
    players: list[PlayerPool]


class FirstPick(BaseModel):
    champion_id: str
    name: str
    games: int


class TeamFirstPicks(BaseModel):
    """The team's own first pick in each of its latest 20 valid games, on either side."""

    team_id: str
    name: str
    games: int
    confidence: ScoutingConfidenceTier
    champions: list[FirstPick]
