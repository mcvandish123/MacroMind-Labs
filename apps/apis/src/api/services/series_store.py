"""In-memory storage for Series Setup: series settings and their map scenarios.

Used by tests and when DATABASE_URL is not set; otherwise see supabase_series_store.py.

Nothing is persisted: a server restart clears everything. A lock guards the
dictionaries because FastAPI runs sync endpoints in a thread pool.
"""

from datetime import UTC, datetime
from itertools import count
from threading import Lock

from api.schemas.planner import PlannerDraft
from api.schemas.series import (
    Scenario,
    ScenarioCreate,
    ScenarioRunResult,
    ScenarioSave,
    Series,
    SeriesSetupCreate,
    SeriesUpdate,
)

MAX_SCENARIOS_PER_SERIES = 20


class SeriesNotFoundError(Exception):
    pass


class ScenarioNotFoundError(Exception):
    pass


class ScenarioLimitError(Exception):
    pass


def _now() -> datetime:
    return datetime.now(UTC)


class SeriesStore:
    def __init__(self) -> None:
        self._lock = Lock()
        self.reset()

    def reset(self) -> None:
        """Clear everything. Used by tests."""
        with self._lock:
            self._series: dict[int, Series] = {}
            self._scenarios: dict[int, dict[int, Scenario]] = {}
            self._planner_drafts: dict[int, PlannerDraft] = {}
            self._series_ids = count(1)
            self._scenario_ids = count(1)

    # --- series -------------------------------------------------------------

    def create_series(self, body: SeriesSetupCreate) -> Series:
        with self._lock:
            now = _now()
            series = Series(
                id=next(self._series_ids),
                created_at=now,
                updated_at=now,
                **body.model_dump(),
            )
            self._series[series.id] = series
            self._scenarios[series.id] = {}
            return series

    def list_series(self) -> list[Series]:
        with self._lock:
            return [self._with_count(s) for s in self._series.values()]

    def get_series(self, series_id: int) -> Series:
        with self._lock:
            return self._with_count(self._require_series(series_id))

    def update_series(self, series_id: int, body: SeriesUpdate) -> Series:
        """Apply a partial update; raises pydantic.ValidationError if the result is invalid."""
        with self._lock:
            current = self._require_series(series_id)
            merged = {
                **current.model_dump(include=set(SeriesSetupCreate.model_fields)),
                **body.model_dump(exclude_unset=True),
            }
            settings = SeriesSetupCreate.model_validate(merged)
            updated = current.model_copy(
                update={
                    **settings.model_dump(),
                    "team_a_grid_id": (
                        None
                        if current.blue_team != settings.blue_team
                        else current.team_a_grid_id
                    ),
                    "team_b_grid_id": (
                        None
                        if current.red_team != settings.red_team
                        else current.team_b_grid_id
                    ),
                    "updated_at": _now(),
                }
            )
            self._series[series_id] = updated
            return self._with_count(updated)

    def set_grid_teams(
        self,
        series_id: int,
        team_a_grid_id: str | None,
        team_b_grid_id: str | None,
    ) -> Series:
        with self._lock:
            current = self._require_series(series_id)
            updated = current.model_copy(
                update={
                    "team_a_grid_id": team_a_grid_id,
                    "team_b_grid_id": team_b_grid_id,
                    "updated_at": _now(),
                }
            )
            self._series[series_id] = updated
            return self._with_count(updated)

    def delete_series(self, series_id: int) -> None:
        with self._lock:
            self._require_series(series_id)
            del self._series[series_id]
            del self._scenarios[series_id]
            self._planner_drafts.pop(series_id, None)

    def get_planner_draft(self, series_id: int) -> PlannerDraft | None:
        with self._lock:
            self._require_series(series_id)
            draft = self._planner_drafts.get(series_id)
            return draft.model_copy(deep=True) if draft is not None else None

    def save_planner_draft(self, series_id: int, draft: PlannerDraft) -> PlannerDraft:
        with self._lock:
            self._require_series(series_id)
            saved = draft.model_copy(deep=True)
            self._planner_drafts[series_id] = saved
            return saved.model_copy(deep=True)

    # --- scenarios ----------------------------------------------------------

    def create_scenario(self, series_id: int, body: ScenarioCreate) -> Scenario:
        with self._lock:
            self._require_series(series_id)
            scenarios = self._scenarios[series_id]
            if len(scenarios) >= MAX_SCENARIOS_PER_SERIES:
                raise ScenarioLimitError(
                    f"A series can have at most {MAX_SCENARIOS_PER_SERIES} scenarios."
                )
            now = _now()
            scenario = Scenario(
                id=next(self._scenario_ids),
                series_id=series_id,
                name=body.name or f"Scenario {len(scenarios) + 1}",
                elements=body.elements,
                team_a_style=body.team_a_style,
                team_b_style=body.team_b_style,
                created_at=now,
                updated_at=now,
            )
            scenarios[scenario.id] = scenario
            return scenario

    def list_scenarios(self, series_id: int) -> list[Scenario]:
        with self._lock:
            self._require_series(series_id)
            return list(self._scenarios[series_id].values())

    def get_scenario(self, series_id: int, scenario_id: int) -> Scenario:
        with self._lock:
            return self._require_scenario(series_id, scenario_id)

    def save_scenario(
        self, series_id: int, scenario_id: int, body: ScenarioSave
    ) -> Scenario:
        with self._lock:
            current = self._require_scenario(series_id, scenario_id)
            now = _now()
            plan_changed = (
                current.elements != body.elements
                or current.team_a_style != body.team_a_style
                or current.team_b_style != body.team_b_style
            )
            updated = current.model_copy(
                update={
                    **body.model_dump(),
                    "elements": body.elements,
                    "saved_at": now,
                    "updated_at": now,
                    # A stored result describes the old plan, so drop it when the plan changes.
                    "last_result": None if plan_changed else current.last_result,
                }
            )
            self._scenarios[series_id][scenario_id] = updated
            return updated

    def update_notes(self, series_id: int, scenario_id: int, notes: str) -> Scenario:
        with self._lock:
            current = self._require_scenario(series_id, scenario_id)
            updated = current.model_copy(update={"notes": notes, "updated_at": _now()})
            self._scenarios[series_id][scenario_id] = updated
            return updated

    def store_result(
        self, series_id: int, scenario_id: int, result: ScenarioRunResult
    ) -> Scenario:
        with self._lock:
            current = self._require_scenario(series_id, scenario_id)
            updated = current.model_copy(
                update={"last_result": result, "updated_at": _now()}
            )
            self._scenarios[series_id][scenario_id] = updated
            return updated

    def delete_scenario(self, series_id: int, scenario_id: int) -> None:
        with self._lock:
            self._require_scenario(series_id, scenario_id)
            del self._scenarios[series_id][scenario_id]

    # --- helpers (call with the lock held) ----------------------------------

    def _require_series(self, series_id: int) -> Series:
        series = self._series.get(series_id)
        if series is None:
            raise SeriesNotFoundError
        return series

    def _require_scenario(self, series_id: int, scenario_id: int) -> Scenario:
        self._require_series(series_id)
        scenario = self._scenarios[series_id].get(scenario_id)
        if scenario is None:
            raise ScenarioNotFoundError
        return scenario

    def _with_count(self, series: Series) -> Series:
        return series.model_copy(
            update={"scenario_count": len(self._scenarios[series.id])}
        )


store = SeriesStore()
