from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from api.schemas.scouting import ScoutingConfidenceTier

# --- Critique ---

Role = Literal["Top", "Jungle", "Mid", "Bot", "Support"]
CritiqueStatus = Literal["ok", "insufficient_data", "unavailable"]
ChatStatus = Literal["ok", "insufficient_data", "unavailable"]


class CritiquePick(BaseModel):
    """One champion a team picked, with the role it was played in."""

    champion_id: str = Field(min_length=1)
    role: Role


class CritiqueRequest(BaseModel):
    """A finished practice draft, sent by the draft board after the last pick."""

    game_id: str = Field(min_length=1)
    game_number: int = Field(ge=1, le=5)
    coach_team_id: str = Field(min_length=1)
    opponent_team_id: str = Field(min_length=1)
    coach_picks: list[CritiquePick] = Field(min_length=5, max_length=5)
    coach_bans: list[str] = Field(default_factory=list, max_length=5)
    opponent_picks: list[CritiquePick] = Field(min_length=5, max_length=5)
    opponent_bans: list[str] = Field(default_factory=list, max_length=5)
    fearless_locked: list[str] = Field(default_factory=list)


class CritiqueFact(BaseModel):
    """One fact computed by code from GRID data. The LLM may only cite these."""

    id: str = Field(pattern=r"^F\d+$")
    statement: str = Field(min_length=1)
    sample_size: int = Field(ge=0)
    confidence: ScoutingConfidenceTier


class CritiqueItem(BaseModel):
    """One strength or problem, with the facts that back it."""

    point: str = Field(min_length=1)
    evidence: list[str] = Field(min_length=1)
    confidence: ScoutingConfidenceTier


class CritiqueResult(BaseModel):
    """What the critique panel shows after the draft."""

    status: CritiqueStatus
    strengths: list[CritiqueItem] = Field(default_factory=list)
    problems: list[CritiqueItem] = Field(default_factory=list)
    takeaway: str | None = None
    message: str | None = None


# --- Opponent chat ------------------------------------------------------------


class ChatDraftAction(BaseModel):
    """One bounded, client-supplied action from the current practice draft."""

    kind: Literal["pick", "ban"]
    team_id: Literal["team_a", "team_b"]
    champion_id: str = Field(min_length=1, max_length=128)
    role: Role | None = None


class ChatRequest(BaseModel):
    """One question about an opponent, optionally with the current draft context."""

    question: str = Field(min_length=1, max_length=500)
    opponent_team_id: str = Field(min_length=1, max_length=128, pattern=r".*\S.*")
    current_draft: list[ChatDraftAction] = Field(default_factory=list, max_length=20)

    @field_validator("question")
    @classmethod
    def question_is_not_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("question must not be blank")
        return value


class ChatEvidence(BaseModel):
    """A server-computed scouting fact used to support a chat answer."""

    id: str = Field(pattern=r"^F\d+$")
    statement: str = Field(min_length=1)
    sample_size: int = Field(ge=0)
    confidence: ScoutingConfidenceTier


class ChatResponse(BaseModel):
    """One grounded answer and the scouting facts the model cited."""

    status: ChatStatus
    answer: str | None = None
    evidence: list[ChatEvidence] = Field(default_factory=list)
    message: str | None = None


# --- Opponent tendencies -----------------------------------------------------

TendenciesStatus = Literal["ok", "insufficient_data", "unavailable"]
ComfortSource = Literal["player_pools", "team_picks"]


class ComfortPick(BaseModel):
    """One of the team's most-picked champions across all their games."""

    champion_id: str = Field(min_length=1)
    champion_name: str | None = None
    games: int = Field(ge=0)
    role: str | None = None
    player_name: str | None = None


class GameNumberUsage(BaseModel):
    """How much the team relied on its comfort picks in one game number (Game 1-5)."""

    game_number: int = Field(ge=1, le=5)
    usage: float | None = Field(default=None, ge=0, le=1)
    comfort_picks_used: int = Field(ge=0)
    total_picks: int = Field(ge=0)
    sample_size: int = Field(ge=0)
    confidence: ScoutingConfidenceTier


class OpponentTendencies(BaseModel):
    """What the Opponent Tendencies chart shows."""

    status: TendenciesStatus
    team_id: str = Field(min_length=1)
    team_name: str | None = None
    comfort_picks: list[ComfortPick] = Field(default_factory=list)
    comfort_source: ComfortSource = "team_picks"
    by_game: list[GameNumberUsage] = Field(default_factory=list)
    sample_size: int = Field(ge=0)
    confidence: ScoutingConfidenceTier
    insight: str | None = None
    message: str | None = None


# --- Match picker --------------------------------------------------------------


class PracticeTeam(BaseModel):
    """A team as shown in the match picker."""

    team_id: str = Field(min_length=1)
    name: str


class PracticeSeries(BaseModel):
    """One series in the "Match to practice" dropdown."""

    series_id: str = Field(min_length=1)
    event: str
    stage: str | None = None
    scheduled_start: datetime | None = None
    best_of: int | None = None
    team_a: PracticeTeam
    team_b: PracticeTeam
    games_played: int = Field(ge=1)


class PracticeDraftAction(BaseModel):
    """One recorded pick or ban. A missed ban has no champion."""

    kind: Literal["pick", "ban"]
    team_id: str = Field(min_length=1)
    champion_id: str | None = None
    champion_name: str | None = None


class PracticeGame(BaseModel):
    """One game in the "Game" dropdown, for the selected series."""

    game_id: str = Field(min_length=1)
    game_number: int = Field(ge=1)
    blue: PracticeTeam | None = None
    red: PracticeTeam | None = None
    winner_team_id: str | None = None
    started_at: datetime | None = None
    # In draft order. Empty when GRID has no draft for this game.
    draft: list[PracticeDraftAction] = Field(default_factory=list)
