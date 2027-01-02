import re
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from api.schemas.series import SeriesCreate


def _normalize_catalog_roles(value: object) -> list[str]:
    if isinstance(value, str):
        values = re.split(r"[,/|]", value)
    elif isinstance(value, (list, tuple)):
        values = value
    else:
        return []

    aliases = {
        "top": "Top",
        "jungle": "Jungle",
        "jg": "Jungle",
        "jungler": "Jungle",
        "mid": "Mid",
        "middle": "Mid",
        "bot": "Bot",
        "bottom": "Bot",
        "adc": "Bot",
        "carry": "Bot",
        "support": "Support",
        "sup": "Support",
        "utility": "Support",
    }
    normalized: list[str] = []
    for role in values:
        if not isinstance(role, str):
            continue
        canonical = aliases.get(role.strip().casefold())
        if canonical is not None and canonical not in normalized:
            normalized.append(canonical)
    return normalized


class ChampionCatalogItem(BaseModel):
    id: str
    name: str
    portrait_url: str | None = None
    role: str | None = None
    roles: list[str] = Field(default_factory=list)

    @field_validator("roles", mode="before")
    @classmethod
    def roles_must_be_normalized(cls, value: object) -> list[str]:
        return _normalize_catalog_roles(value)

    @model_validator(mode="after")
    def use_legacy_role_when_roles_are_missing(self) -> ChampionCatalogItem:
        if not self.roles and self.role:
            self.roles = _normalize_catalog_roles(self.role)
        return self


class ChampionCatalogResponse(BaseModel):
    status: Literal["available", "empty", "unavailable"]
    champions: list[ChampionCatalogItem] = Field(default_factory=list)
    error_code: Literal["missing_metadata"] | None = None
    message: str | None = None


TeamId = Literal["team_a", "team_b"]
DraftRole = Literal["Top", "Jungle", "Mid", "Bot", "Support"]
GameSide = Literal["blue", "red"]
ActionKind = Literal["pick", "ban"]
DraftBranch = Literal["main", "scenario_a", "scenario_b", "scenario_c"]
TeamSideAssignments = dict[TeamId, GameSide]


class DraftAction(BaseModel):
    kind: ActionKind
    team_id: TeamId
    champion_id: str | None = None
    role: str | None = None
    player_id: str | None = None
    slot: int | None = Field(default=None, ge=0, le=4, exclude_if=lambda value: value is None)

    @field_validator("champion_id")
    @classmethod
    def champion_id_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip()
        if not value:
            raise ValueError("champion_id must not be blank")
        return value

    @model_validator(mode="after")
    def only_bans_may_skip_a_champion(self) -> DraftAction:
        if self.kind == "pick" and self.champion_id is None:
            raise ValueError("a pick must include a champion_id")
        if self.kind == "pick" and self.slot is not None:
            raise ValueError("a pick cannot include a slot")
        return self


def _validate_team_sides(team_sides: TeamSideAssignments | None) -> TeamSideAssignments | None:
    if team_sides is not None and (
        set(team_sides) != {"team_a", "team_b"}
        or set(team_sides.values()) != {"blue", "red"}
    ):
        raise ValueError("team_sides must assign one team to blue and the other to red")
    return team_sides


class DraftState(BaseModel):
    game_number: int = Field(ge=1)
    branch: DraftBranch = "main"
    actions: list[DraftAction] = Field(default_factory=list)
    team_sides: TeamSideAssignments | None = None

    @field_validator("team_sides")
    @classmethod
    def team_sides_must_be_complete(
        cls, value: TeamSideAssignments | None
    ) -> TeamSideAssignments | None:
        return _validate_team_sides(value)


class CompletedGame(BaseModel):
    game_number: int = Field(ge=1)
    winner: TeamId
    actions: list[DraftAction]
    team_sides: TeamSideAssignments | None = None

    @field_validator("team_sides")
    @classmethod
    def team_sides_must_be_complete(
        cls, value: TeamSideAssignments | None
    ) -> TeamSideAssignments | None:
        return _validate_team_sides(value)


class PlannerSnapshot(BaseModel):
    completed_games: list[CompletedGame] = Field(default_factory=list)
    draft: DraftState


class PlannerDraft(BaseModel):
    main: PlannerSnapshot
    scenario_a: PlannerSnapshot | None = None
    scenario_b: PlannerSnapshot | None = None
    scenario_c: PlannerSnapshot | None = None
    # One IGL per team, kept for the whole series.
    igl_roles: dict[TeamId, DraftRole | None] = Field(default_factory=dict)

    @model_validator(mode="after")
    def branches_must_match_fields(self) -> PlannerDraft:
        for field_name in ("main", "scenario_a", "scenario_b", "scenario_c"):
            snapshot = getattr(self, field_name)
            if snapshot is not None and snapshot.draft.branch != field_name:
                raise ValueError(f"{field_name} draft branch must be '{field_name}'.")
        return self


class ActionValidationRequest(BaseModel):
    series: SeriesCreate
    completed_games: list[CompletedGame] = Field(default_factory=list)
    draft: DraftState
    action: DraftAction


class GameCompletionRequest(BaseModel):
    series: SeriesCreate
    completed_games: list[CompletedGame] = Field(default_factory=list)
    draft: DraftState
    winner: TeamId


DraftRejectionCode = Literal[
        "invalid_history",
        "invalid_draft",
        "series_finished",
        "champion_banned",
        "champion_picked",
        "fearless_locked",
        "duplicate_ban",
        "pick_limit_reached",
        "ban_limit_reached",
        "draft_complete",
        "scenario_completion",
]


class DraftRejection(BaseModel):
    code: DraftRejectionCode
    message: str


class ActionValidationAccepted(BaseModel):
    status: Literal["accepted"]
    draft: DraftState


class ActionValidationRejected(BaseModel):
    status: Literal["rejected"]
    rejection: DraftRejection


ActionValidationResult = Annotated[
    ActionValidationAccepted | ActionValidationRejected,
    Field(discriminator="status"),
]


class SeriesScore(BaseModel):
    team_a: int
    team_b: int


class GameCompletionAccepted(BaseModel):
    status: Literal["completed"]
    completed_game: CompletedGame
    score: SeriesScore
    fearless_locks: list[str]
    next_game_number: int | None
    series_finished: bool


class GameCompletionRejected(BaseModel):
    status: Literal["rejected"]
    rejection: DraftRejection


GameCompletionResult = Annotated[
    GameCompletionAccepted | GameCompletionRejected,
    Field(discriminator="status"),
]
