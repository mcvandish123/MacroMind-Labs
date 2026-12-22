from typing import Literal

from pydantic import BaseModel, Field

from api.schemas.scouting import ScoutingConfidenceTier

# --- Critique ---

Role = Literal["Top", "Jungle", "Mid", "Bot", "Support"]
CritiqueStatus = Literal["ok", "insufficient_data", "unavailable"]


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
