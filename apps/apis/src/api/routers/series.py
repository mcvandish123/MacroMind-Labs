"""Series Setup: series settings, map scenarios, runs, notes and the planner handoff."""

from fastapi import APIRouter, HTTPException, Path, Response, status
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from api.core.config import settings
from api.schemas.planner import PlannerDraft
from api.schemas.series import (
    MAX_GAMES_PER_SERIES,
    MapLayout,
    NoteVersion,
    NoteVersionLabelUpdate,
    PlannerHandoff,
    Scenario,
    ScenarioCreate,
    ScenarioNotesUpdate,
    ScenarioRunRequest,
    ScenarioRunResult,
    ScenarioSave,
    Series,
    SeriesGridTeams,
    SeriesNotes,
    SeriesNoteVersion,
    SeriesSetupCreate,
    SeriesUpdate,
)
from api.services.draft_rules import DraftRuleError, validate_snapshot
from api.services.series_map_simulation import map_layout, run_scenario
from api.services.series_store import (
    NoteVersionNotFoundError,
    ScenarioLimitError,
    ScenarioNotFoundError,
    SeriesNotFoundError,
)
from api.services.series_store import store as memory_store
from api.services.supabase_series_store import SupabaseSeriesStore

router = APIRouter(prefix="/series", tags=["series"])
# Without a database the app still runs, but series are lost on restart.
store = SupabaseSeriesStore(settings.database_url) if settings.database_url else memory_store

SERIES_NOT_FOUND = "Series not found"
SCENARIO_NOT_FOUND = "Scenario not found"


def _series_not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=SERIES_NOT_FOUND)


def _scenario_not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=SCENARIO_NOT_FOUND)


def _version_not_found() -> HTTPException:
    return HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notes version not found.")


def _get_series(series_id: int) -> Series:
    try:
        return store.get_series(series_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None


def _get_scenario(series_id: int, scenario_id: int) -> Scenario:
    try:
        return store.get_scenario(series_id, scenario_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioNotFoundError:
        raise _scenario_not_found() from None


# --- Map layout (declared before /{series_id} routes) -------------------------


@router.get("/map-layout", response_model=MapLayout)
def get_map_layout() -> MapLayout:
    """Coordinates, objectives, radii and styles the map editor and runs use."""
    return map_layout()


# --- Series settings ----------------------------------------------------------


@router.post("", response_model=Series, status_code=status.HTTP_201_CREATED)
def create_series(body: SeriesSetupCreate) -> Series:
    return store.create_series(body)


@router.get("", response_model=list[Series])
def list_series() -> list[Series]:
    return store.list_series()


@router.get("/{series_id}", response_model=Series)
def get_series(series_id: int) -> Series:
    return _get_series(series_id)


@router.patch("/{series_id}", response_model=Series)
def update_series(series_id: int, body: SeriesUpdate) -> Series:
    try:
        return store.update_series(series_id, body)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ValidationError as error:
        raise RequestValidationError(
            error.errors(include_url=False, include_context=False)
        ) from None


@router.put("/{series_id}/grid-teams", response_model=Series)
def set_series_grid_teams(series_id: int, body: SeriesGridTeams) -> Series:
    try:
        return store.set_grid_teams(
            series_id,
            body.team_a_grid_id,
            body.team_b_grid_id,
        )
    except SeriesNotFoundError:
        raise _series_not_found() from None


@router.delete("/{series_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_series(series_id: int) -> Response:
    try:
        store.delete_series(series_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{series_id}/draft", response_model=PlannerDraft | None)
def get_planner_draft(series_id: int) -> PlannerDraft | None:
    try:
        return store.get_planner_draft(series_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None


@router.put("/{series_id}/draft", response_model=PlannerDraft)
def save_planner_draft(series_id: int, body: PlannerDraft) -> PlannerDraft:
    series = _get_series(series_id)
    for snapshot in (body.main, body.scenario_a, body.scenario_b, body.scenario_c):
        if snapshot is not None:
            try:
                validate_snapshot(series.planner_config(), snapshot)
            except DraftRuleError as error:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail=error.message,
                ) from None
    try:
        return store.save_planner_draft(series_id, body)
    except SeriesNotFoundError:
        raise _series_not_found() from None


# --- Map scenarios ------------------------------------------------------------


@router.post(
    "/{series_id}/scenarios",
    response_model=Scenario,
    status_code=status.HTTP_201_CREATED,
)
def create_scenario(series_id: int, body: ScenarioCreate | None = None) -> Scenario:
    try:
        return store.create_scenario(series_id, body or ScenarioCreate())
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioLimitError as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from None


@router.get("/{series_id}/scenarios", response_model=list[Scenario])
def list_scenarios(series_id: int) -> list[Scenario]:
    try:
        return store.list_scenarios(series_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None


@router.get("/{series_id}/scenarios/{scenario_id}", response_model=Scenario)
def get_scenario(series_id: int, scenario_id: int) -> Scenario:
    return _get_scenario(series_id, scenario_id)


@router.put("/{series_id}/scenarios/{scenario_id}", response_model=Scenario)
def save_scenario(series_id: int, scenario_id: int, body: ScenarioSave) -> Scenario:
    """Save the map plan. A changed plan clears the old run result."""
    try:
        return store.save_scenario(series_id, scenario_id, body)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioNotFoundError:
        raise _scenario_not_found() from None


@router.delete(
    "/{series_id}/scenarios/{scenario_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_scenario(series_id: int, scenario_id: int) -> Response:
    try:
        store.delete_scenario(series_id, scenario_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioNotFoundError:
        raise _scenario_not_found() from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{series_id}/scenarios/{scenario_id}/notes", response_model=Scenario)
def update_scenario_notes(
    series_id: int, scenario_id: int, body: ScenarioNotesUpdate
) -> Scenario:
    try:
        return store.update_notes(series_id, scenario_id, body.notes)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioNotFoundError:
        raise _scenario_not_found() from None


@router.get(
    "/{series_id}/scenarios/{scenario_id}/notes/history", response_model=list[NoteVersion]
)
def list_scenario_note_versions(series_id: int, scenario_id: int) -> list[NoteVersion]:
    """Every saved version of the scenario's coach notes, newest first."""
    try:
        return store.list_note_versions(series_id, scenario_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioNotFoundError:
        raise _scenario_not_found() from None


@router.patch(
    "/{series_id}/scenarios/{scenario_id}/notes/history/{version_id}",
    response_model=NoteVersion,
)
def label_scenario_note_version(
    series_id: int, scenario_id: int, version_id: int, body: NoteVersionLabelUpdate
) -> NoteVersion:
    """Name a saved version of the notes, e.g. "Before scrim"."""
    try:
        return store.label_note_version(series_id, scenario_id, version_id, body.label)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except ScenarioNotFoundError:
        raise _scenario_not_found() from None
    except NoteVersionNotFoundError:
        raise _version_not_found() from None


# --- series-wide and per-game notes (game 0 is the whole series) ------------

GameNumber = Path(ge=0, le=MAX_GAMES_PER_SERIES, description="0 for the whole series")


def _check_game(series_id: int, game_number: int) -> None:
    series = _get_series(series_id)
    if game_number > series.best_of:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"This series has only {series.best_of} games.",
        )


@router.get("/{series_id}/notes", response_model=list[SeriesNotes])
def list_series_notes(series_id: int) -> list[SeriesNotes]:
    """Saved series and game notes. A game with no notes yet is left out."""
    try:
        return store.list_series_notes(series_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None


@router.put("/{series_id}/notes/{game_number}", response_model=SeriesNotes)
def update_series_notes(
    series_id: int, body: ScenarioNotesUpdate, game_number: int = GameNumber
) -> SeriesNotes:
    _check_game(series_id, game_number)
    try:
        return store.update_series_notes(series_id, game_number, body.notes)
    except SeriesNotFoundError:
        raise _series_not_found() from None


@router.get("/{series_id}/notes/{game_number}/history", response_model=list[SeriesNoteVersion])
def list_series_note_versions(
    series_id: int, game_number: int = GameNumber
) -> list[SeriesNoteVersion]:
    _check_game(series_id, game_number)
    try:
        return store.list_series_note_versions(series_id, game_number)
    except SeriesNotFoundError:
        raise _series_not_found() from None


@router.patch(
    "/{series_id}/notes/{game_number}/history/{version_id}", response_model=SeriesNoteVersion
)
def label_series_note_version(
    series_id: int,
    version_id: int,
    body: NoteVersionLabelUpdate,
    game_number: int = GameNumber,
) -> SeriesNoteVersion:
    _check_game(series_id, game_number)
    try:
        return store.label_series_note_version(series_id, game_number, version_id, body.label)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    except NoteVersionNotFoundError:
        raise _version_not_found() from None


@router.post(
    "/{series_id}/scenarios/{scenario_id}/run", response_model=ScenarioRunResult
)
def run_map_scenario(
    series_id: int, scenario_id: int, body: ScenarioRunRequest | None = None
) -> ScenarioRunResult:
    """Run the saved plan (result is stored) or, with ``elements``, preview unsaved edits."""
    series = _get_series(series_id)
    scenario = _get_scenario(series_id, scenario_id)
    unsaved = body.elements if body is not None else None
    preview = unsaved is not None
    result = run_scenario(
        series,
        unsaved if unsaved is not None else scenario.elements,
        team_a_style=scenario.team_a_style,
        team_b_style=scenario.team_b_style,
        used_unsaved_elements=preview,
    )
    if not preview:
        try:
            store.store_result(series_id, scenario_id, result)
        except (SeriesNotFoundError, ScenarioNotFoundError):
            raise _scenario_not_found() from None
    return result


# --- Handoff to the Series Planner ----------------------------------------------


@router.get("/{series_id}/planner-handoff", response_model=PlannerHandoff)
def get_planner_handoff(series_id: int) -> PlannerHandoff:
    """Series settings plus saved scenarios, in the shape the planner expects."""
    series = _get_series(series_id)
    try:
        scenarios = store.list_scenarios(series_id)
    except SeriesNotFoundError:
        raise _series_not_found() from None
    return PlannerHandoff(
        series_id=series.id,
        series=series.planner_config(),
        team_names={"team_a": series.blue_team, "team_b": series.red_team},
        team_styles={"team_a": series.team_a_style, "team_b": series.team_b_style},
        saved_scenarios=[s for s in scenarios if s.saved_at is not None],
    )
