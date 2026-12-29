from typing import Literal

from pydantic import BaseModel, Field

from api.schemas.planner import ActionKind, CompletedGame, DraftRole, DraftState, TeamId
from api.schemas.series import SeriesCreate


class OpponentActionRequest(BaseModel):
    series: SeriesCreate
    completed_games: list[CompletedGame] = Field(default_factory=list)
    draft: DraftState
    team_id: TeamId  # the side the engine plays
    kind: ActionKind
    team_grid_id: str  # GRID team the engine imitates
    user_grid_id: str  # GRID team of the person practicing
    before_game_id: str | None = None  # GRID game being practiced; hides later ones
    seed: int | None = None


class OpponentOption(BaseModel):
    champion_id: str
    name: str
    score: float
    reasons: list[str]
    estimated_role: DraftRole | None = None


class OpponentActionResponse(BaseModel):
    status: Literal["ok", "limited", "rejected"]
    choice: OpponentOption | None = None
    options: list[OpponentOption] = Field(default_factory=list)
    message: str | None = None
