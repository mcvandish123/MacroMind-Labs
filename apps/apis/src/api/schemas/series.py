from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

SetupTeamId = Literal["team_a", "team_b"]
ScenarioStyle = Literal[
    "balanced",
    "early_aggression",
    "scaling",
    "objective_control",
    "teamfight",
    "split_push",
    "vision_control",
]
MapElementKind = Literal["champion", "ward", "fight", "drawing", "note"]
MapRole = Literal["top", "jungle", "mid", "bot", "support"]
ObjectiveName = Literal["dragon", "baron"]
GameType = Literal["early_game", "mid_game", "late_game"]

TEAM_NAME_MAX_LENGTH = 40
SCENARIO_NAME_MAX_LENGTH = 60
NOTES_MAX_LENGTH = 5000
MAX_ELEMENTS_PER_SCENARIO = 80
MAX_WAYPOINTS_PER_ELEMENT = 50
MAX_CHAMPIONS_PER_TEAM = 5
MAX_WARDS_PER_TEAM = 10
MAX_FIGHTS_PER_SCENARIO = 10
MAX_DRAWINGS_PER_SCENARIO = 20
MAX_NOTE_PINS_PER_SCENARIO = 15
LABEL_MAX_LENGTH = 40
NOTE_PIN_MAX_LENGTH = 200
CHAMPION_NAME_MAX_LENGTH = 40
MAX_STEPS_PER_SCENARIO = 8
MAX_STEP_TIME_SECONDS = 60 * 60
NOTES_HISTORY_LIMIT = 50
VERSION_LABEL_MAX_LENGTH = 60
MAX_GAMES_PER_SERIES = 5


# --- Series settings ---------------------------------------------------------


class SeriesCreate(BaseModel):
    """Series settings the Series Planner sends with every request.

    Team A plays as ``blue_team`` and Team B as ``red_team``. Keep this model
    unchanged: the planner schemas and frontend depend on these exact fields.
    """

    blue_team: str
    red_team: str
    best_of: Literal[3, 5]
    fearless: bool = True


def _clean_team_name(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("team name must not be blank")
    if len(value) > TEAM_NAME_MAX_LENGTH:
        raise ValueError(f"team name must be at most {TEAM_NAME_MAX_LENGTH} characters")
    return value


class SeriesSetupCreate(SeriesCreate):
    """The Series Setup form: team names, format, Fearless, and a style per team."""

    team_a_style: ScenarioStyle = "balanced"
    team_b_style: ScenarioStyle = "balanced"

    @field_validator("blue_team", "red_team")
    @classmethod
    def team_names_must_be_valid(cls, value: str) -> str:
        return _clean_team_name(value)

    @model_validator(mode="after")
    def team_names_must_differ(self) -> SeriesSetupCreate:
        if self.blue_team.casefold() == self.red_team.casefold():
            raise ValueError("Team A and Team B must have different names")
        return self


class SeriesUpdate(BaseModel):
    """Partial update of the setup form. Omitted fields keep their value."""

    blue_team: str | None = None
    red_team: str | None = None
    best_of: Literal[3, 5] | None = None
    fearless: bool | None = None
    team_a_style: ScenarioStyle | None = None
    team_b_style: ScenarioStyle | None = None


class Series(SeriesSetupCreate):
    id: int
    created_at: datetime
    updated_at: datetime
    scenario_count: int = 0
    team_a_grid_id: str | None = Field(default=None, max_length=128)
    team_b_grid_id: str | None = Field(default=None, max_length=128)

    def planner_config(self) -> SeriesCreate:
        return SeriesCreate(
            blue_team=self.blue_team,
            red_team=self.red_team,
            best_of=self.best_of,
            fearless=self.fearless,
        )


class SeriesGridTeams(BaseModel):
    team_a_grid_id: str | None = Field(default=None, max_length=128)
    team_b_grid_id: str | None = Field(default=None, max_length=128)

    @field_validator("team_a_grid_id", "team_b_grid_id", mode="before")
    @classmethod
    def clean_grid_team_id(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip() or None
        return value

    @model_validator(mode="after")
    def grid_team_ids_must_differ(self) -> SeriesGridTeams:
        if (
            self.team_a_grid_id is not None
            and self.team_b_grid_id is not None
            and self.team_a_grid_id.casefold() == self.team_b_grid_id.casefold()
        ):
            raise ValueError("Team A and Team B must use different GRID teams")
        return self


# --- Map scenarios -----------------------------------------------------------


class MapPoint(BaseModel):
    """A point on the minimap, in percent of its width and height.

    The origin is the top-left corner, so Team A's (blue) base is near the
    bottom-left and Team B's (red) base near the top-right.
    """

    x: float = Field(ge=0, le=100)
    y: float = Field(ge=0, le=100)


class MapElement(BaseModel):
    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    kind: MapElementKind
    team: SetupTeamId | None = None
    role: MapRole | None = None
    # Text on the element. Up to 40 characters, except a note pin, which holds a short note.
    label: str | None = Field(default=None, max_length=NOTE_PIN_MAX_LENGTH)
    # Champion shown on a champion icon (Data Dragon name, e.g. "Ahri"). Optional.
    champion: str | None = Field(
        default=None,
        max_length=CHAMPION_NAME_MAX_LENGTH,
        pattern=r"^[A-Za-z0-9]+$",
        exclude_if=lambda value: value is None,
    )
    position: MapPoint
    path: list[MapPoint] = Field(default_factory=list, max_length=MAX_WAYPOINTS_PER_ELEMENT)

    @model_validator(mode="after")
    def kind_rules(self) -> MapElement:
        if self.kind != "note" and self.label is not None and len(self.label) > LABEL_MAX_LENGTH:
            raise ValueError(f"a label must be at most {LABEL_MAX_LENGTH} characters")
        if self.kind != "champion" and self.champion is not None:
            raise ValueError("only a champion icon can name a champion")
        if self.kind == "champion":
            if self.team is None:
                raise ValueError("a champion element needs a team")
            if self.role is None:
                raise ValueError("a champion element needs a role")
        elif self.kind == "ward":
            if self.team is None:
                raise ValueError("a ward element needs a team")
            if self.role is not None:
                raise ValueError("a ward has no role")
            if self.path:
                raise ValueError("a ward cannot move, so its path must be empty")
        elif self.kind == "note":
            # A note pinned to a spot on the map. ``team`` only picks its colour.
            if not (self.label or "").strip():
                raise ValueError("a note pin needs text")
            if self.role is not None or self.path:
                raise ValueError("a note pin has no role or path")
        elif self.kind == "drawing":
            # A freehand line or arrow the coach draws on the map. ``position`` is the
            # first point and ``path`` the rest; ``team`` only picks its colour.
            if self.role is not None:
                raise ValueError("a drawing has no role")
            if not self.path:
                raise ValueError("a drawing needs at least two points")
        elif self.team is not None or self.role is not None or self.path:
            raise ValueError("a fight marker has no team, role, or path")
        return self


def validate_elements(elements: list[MapElement]) -> list[MapElement]:
    ids = [element.id for element in elements]
    if len(ids) != len(set(ids)):
        raise ValueError("element ids must be unique within a scenario")
    fights = [element for element in elements if element.kind == "fight"]
    if len(fights) > MAX_FIGHTS_PER_SCENARIO:
        raise ValueError(f"a scenario can have at most {MAX_FIGHTS_PER_SCENARIO} fight markers")
    drawings = [element for element in elements if element.kind == "drawing"]
    if len(drawings) > MAX_DRAWINGS_PER_SCENARIO:
        raise ValueError(f"a scenario can have at most {MAX_DRAWINGS_PER_SCENARIO} drawings")
    pins = [element for element in elements if element.kind == "note"]
    if len(pins) > MAX_NOTE_PINS_PER_SCENARIO:
        raise ValueError(f"a scenario can have at most {MAX_NOTE_PINS_PER_SCENARIO} note pins")
    for team in ("team_a", "team_b"):
        champions = [e for e in elements if e.team == team and e.kind == "champion"]
        wards = [e for e in elements if e.team == team and e.kind == "ward"]
        if len(champions) > MAX_CHAMPIONS_PER_TEAM:
            raise ValueError(f"{team} can place at most {MAX_CHAMPIONS_PER_TEAM} champions")
        roles = [e.role for e in champions]
        if len(roles) != len(set(roles)):
            raise ValueError(f"{team} has two champions in the same role")
        if len(wards) > MAX_WARDS_PER_TEAM:
            raise ValueError(f"{team} can place at most {MAX_WARDS_PER_TEAM} wards")
    return elements


class ScenarioStep(BaseModel):
    """A snapshot of the map at a game time, for the scenario's timeline."""

    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    time: int = Field(ge=0, le=MAX_STEP_TIME_SECONDS, description="Game time in seconds")
    label: str = Field(default="", max_length=LABEL_MAX_LENGTH)
    elements: list[MapElement] = Field(default_factory=list, max_length=MAX_ELEMENTS_PER_SCENARIO)

    @field_validator("elements")
    @classmethod
    def elements_must_be_consistent(cls, value: list[MapElement]) -> list[MapElement]:
        return validate_elements(value)


def validate_steps(steps: list[ScenarioStep]) -> list[ScenarioStep]:
    if len(steps) > MAX_STEPS_PER_SCENARIO:
        raise ValueError(f"a scenario can have at most {MAX_STEPS_PER_SCENARIO} timeline steps")
    ids = [step.id for step in steps]
    if len(ids) != len(set(ids)):
        raise ValueError("timeline step ids must be unique within a scenario")
    return sorted(steps, key=lambda step: step.time)


def _clean_scenario_name(value: str) -> str:
    value = value.strip()
    if not value:
        raise ValueError("scenario name must not be blank")
    return value


class ScenarioCreate(BaseModel):
    """Body of "+ Add New Scenario". Everything is optional; the server names it."""

    name: str | None = Field(default=None, max_length=SCENARIO_NAME_MAX_LENGTH)
    elements: list[MapElement] = Field(default_factory=list, max_length=MAX_ELEMENTS_PER_SCENARIO)
    team_a_style: ScenarioStyle | None = None
    team_b_style: ScenarioStyle | None = None
    game_type: GameType = "early_game"
    steps: list[ScenarioStep] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str | None) -> str | None:
        return None if value is None else _clean_scenario_name(value)

    @field_validator("steps")
    @classmethod
    def steps_must_be_consistent(cls, value: list[ScenarioStep]) -> list[ScenarioStep]:
        return validate_steps(value)

    @field_validator("elements")
    @classmethod
    def elements_must_be_consistent(cls, value: list[MapElement]) -> list[MapElement]:
        return validate_elements(value)


class ScenarioSave(BaseModel):
    """Body of "Save scenario": replaces the scenario's map plan."""

    name: str = Field(max_length=SCENARIO_NAME_MAX_LENGTH)
    elements: list[MapElement] = Field(max_length=MAX_ELEMENTS_PER_SCENARIO)
    team_a_style: ScenarioStyle | None = None
    team_b_style: ScenarioStyle | None = None
    game_type: GameType | None = None
    # Leave out to keep the saved timeline.
    steps: list[ScenarioStep] | None = None

    @field_validator("name")
    @classmethod
    def name_must_not_be_blank(cls, value: str) -> str:
        return _clean_scenario_name(value)

    @field_validator("steps")
    @classmethod
    def steps_must_be_consistent(cls, value: list[ScenarioStep] | None) -> list[ScenarioStep] | None:
        return None if value is None else validate_steps(value)

    @field_validator("elements")
    @classmethod
    def elements_must_be_consistent(cls, value: list[MapElement]) -> list[MapElement]:
        return validate_elements(value)


class ScenarioNotesUpdate(BaseModel):
    notes: str = Field(max_length=NOTES_MAX_LENGTH)


class NoteVersion(BaseModel):
    """One saved version of a scenario's coach notes, kept for the notes history."""

    id: int
    scenario_id: int
    notes: str
    label: str | None = None
    saved_at: datetime


class NoteVersionLabelUpdate(BaseModel):
    """Name a saved version, e.g. "Before scrim". Send null or "" to clear it."""

    label: str | None = Field(default=None, max_length=VERSION_LABEL_MAX_LENGTH)

    @field_validator("label")
    @classmethod
    def blank_label_clears(cls, value: str | None) -> str | None:
        return (value or "").strip() or None


class SeriesNotes(BaseModel):
    """Notes for the whole series (game_number 0) or for one game of it (1–5)."""

    series_id: int
    game_number: int = Field(ge=0, le=MAX_GAMES_PER_SERIES)
    notes: str = ""
    updated_at: datetime | None = None


class SeriesNoteVersion(BaseModel):
    id: int
    series_id: int
    game_number: int
    notes: str
    label: str | None = None
    saved_at: datetime


class ScenarioRunRequest(BaseModel):
    """Optional body of "Run Scenario".

    Send ``elements`` to preview unsaved edits; the result is then returned but
    not stored. Leave it out to run the saved plan and store the result.
    """

    elements: list[MapElement] | None = Field(default=None, max_length=MAX_ELEMENTS_PER_SCENARIO)

    @field_validator("elements")
    @classmethod
    def elements_must_be_consistent(
        cls, value: list[MapElement] | None
    ) -> list[MapElement] | None:
        return None if value is None else validate_elements(value)


# --- Run results -------------------------------------------------------------


class ElementFramePosition(BaseModel):
    element_id: str
    x: float
    y: float
    alive: bool


class RunFrame(BaseModel):
    tick: int
    positions: list[ElementFramePosition]


RunEventType = Literal["fight", "standoff", "objective"]


class RunEvent(BaseModel):
    tick: int
    type: RunEventType
    winner: SetupTeamId | None = None
    objective: ObjectiveName | None = None
    participants: list[str] = Field(default_factory=list)
    eliminated: list[str] = Field(default_factory=list)
    position: MapPoint
    description: str


class TeamRunScore(BaseModel):
    kills: int = 0
    objectives: list[ObjectiveName] = Field(default_factory=list)
    points: int = 0


class ScenarioRunResult(BaseModel):
    outcome: Literal["team_a", "team_b", "even", "no_action"]
    headline: str
    summary: str
    team_a: TeamRunScore
    team_b: TeamRunScore
    team_a_style: ScenarioStyle
    team_b_style: ScenarioStyle
    duration_ticks: int
    truncated: bool
    events: list[RunEvent]
    frames: list[RunFrame]
    used_unsaved_elements: bool
    ran_at: datetime
    disclaimer: str = (
        "Rule-based estimate from the planned movements only. "
        "It is not a prediction from match data."
    )


class Scenario(BaseModel):
    id: int
    series_id: int
    name: str
    elements: list[MapElement]
    team_a_style: ScenarioStyle | None
    team_b_style: ScenarioStyle | None
    game_type: GameType = "early_game"
    steps: list[ScenarioStep] = Field(default_factory=list)
    notes: str = ""
    saved_at: datetime | None = None
    last_result: ScenarioRunResult | None = None
    created_at: datetime
    updated_at: datetime


# --- Map layout and planner handoff -------------------------------------------


class MapObjective(BaseModel):
    name: ObjectiveName
    position: MapPoint
    points: int


class MapLayout(BaseModel):
    width: int
    height: int
    origin: Literal["top_left"]
    team_a_base: MapPoint
    team_b_base: MapPoint
    objectives: list[MapObjective]
    engage_radius: float
    ward_radius: float
    objective_radius: float
    speed_per_tick: float
    styles: list[ScenarioStyle]


class PlannerHandoff(BaseModel):
    """What Series Setup passes to the Series Planner."""

    series_id: int
    series: SeriesCreate
    team_names: dict[SetupTeamId, str]
    team_styles: dict[SetupTeamId, ScenarioStyle]
    saved_scenarios: list[Scenario]
