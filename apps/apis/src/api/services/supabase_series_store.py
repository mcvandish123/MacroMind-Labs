"""Series Setup storage in Supabase (`app` schema), with the same methods as SeriesStore.

There is deliberately no reset(): this is the team's shared, saved work.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

import psycopg
from fastapi import HTTPException, status
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from api.schemas.planner import PlannerDraft
from api.schemas.series import (
    NOTES_HISTORY_LIMIT,
    NoteVersion,
    Scenario,
    ScenarioCreate,
    ScenarioRunResult,
    ScenarioSave,
    Series,
    SeriesNotes,
    SeriesNoteVersion,
    SeriesSetupCreate,
    SeriesUpdate,
)
from api.services.series_store import (
    MAX_SCENARIOS_PER_SERIES,
    NoteVersionNotFoundError,
    ScenarioLimitError,
    ScenarioNotFoundError,
    SeriesNotFoundError,
)

MIGRATION_NEEDED = (
    "This needs the latest apps/apis/sql/002_app_schema.sql. Ask whoever manages Supabase to run it."
)

SELECT_SERIES = """
select s.*, (select count(*) from app.scenarios c where c.series_id = s.id) as scenario_count
from app.series s
"""


class SupabaseSeriesStore:
    def __init__(self, database_url: str) -> None:
        self._database_url = database_url

    # --- series -------------------------------------------------------------

    def create_series(self, body: SeriesSetupCreate) -> Series:
        with self._connect() as conn:
            row = conn.execute(
                """
                insert into app.series
                    (blue_team, red_team, best_of, fearless, team_a_style, team_b_style)
                values (%(blue_team)s, %(red_team)s, %(best_of)s, %(fearless)s,
                        %(team_a_style)s, %(team_b_style)s)
                returning *
                """,
                body.model_dump(),
            ).fetchone()
            return Series(**row)

    def list_series(self) -> list[Series]:
        with self._connect() as conn:
            return [Series(**row) for row in conn.execute(SELECT_SERIES + "order by s.id")]

    def get_series(self, series_id: int) -> Series:
        with self._connect() as conn:
            return self._require_series(conn, series_id)

    def update_series(self, series_id: int, body: SeriesUpdate) -> Series:
        """Apply a partial update; raises pydantic.ValidationError if the result is invalid."""
        with self._connect() as conn:
            current = self._require_series(conn, series_id, lock=True)
            settings = SeriesSetupCreate.model_validate(
                {
                    **current.model_dump(include=set(SeriesSetupCreate.model_fields)),
                    **body.model_dump(exclude_unset=True),
                }
            )
            if self._has_grid_team_columns(conn):
                conn.execute(
                    """
                    update app.series
                    set blue_team = %(blue_team)s, red_team = %(red_team)s, best_of = %(best_of)s,
                        fearless = %(fearless)s, team_a_style = %(team_a_style)s,
                        team_b_style = %(team_b_style)s,
                        team_a_grid_id = case
                            when blue_team is distinct from %(blue_team)s then null
                            else team_a_grid_id
                        end,
                        team_b_grid_id = case
                            when red_team is distinct from %(red_team)s then null
                            else team_b_grid_id
                        end,
                        updated_at = now()
                    where id = %(id)s
                    """,
                    {**settings.model_dump(), "id": series_id},
                )
            else:
                conn.execute(
                    """
                    update app.series
                    set blue_team = %(blue_team)s, red_team = %(red_team)s, best_of = %(best_of)s,
                        fearless = %(fearless)s, team_a_style = %(team_a_style)s,
                        team_b_style = %(team_b_style)s, updated_at = now()
                    where id = %(id)s
                    """,
                    {**settings.model_dump(), "id": series_id},
                )
            return self._require_series(conn, series_id)

    def set_grid_teams(
        self,
        series_id: int,
        team_a_grid_id: str | None,
        team_b_grid_id: str | None,
    ) -> Series:
        with self._connect() as conn:
            if not self._has_grid_team_columns(conn):
                raise HTTPException(
                    status.HTTP_503_SERVICE_UNAVAILABLE,
                    "GRID team links require the series schema migration.",
                )
            row = conn.execute(
                """
                update app.series
                set team_a_grid_id = %(team_a_grid_id)s,
                    team_b_grid_id = %(team_b_grid_id)s,
                    updated_at = now()
                where id = %(series_id)s
                returning id
                """,
                {
                    "team_a_grid_id": team_a_grid_id,
                    "team_b_grid_id": team_b_grid_id,
                    "series_id": series_id,
                },
            ).fetchone()
            if row is None:
                raise SeriesNotFoundError
            return self._require_series(conn, series_id)

    def delete_series(self, series_id: int) -> None:
        with self._connect() as conn:
            if not conn.execute("delete from app.series where id = %s", [series_id]).rowcount:
                raise SeriesNotFoundError

    def get_planner_draft(self, series_id: int) -> PlannerDraft | None:
        with self._connect() as conn:
            row = conn.execute(
                "select planner_draft from app.series where id = %s", [series_id]
            ).fetchone()
            if row is None:
                raise SeriesNotFoundError
            planner_draft = row["planner_draft"]
            return PlannerDraft.model_validate(planner_draft) if planner_draft is not None else None

    def save_planner_draft(self, series_id: int, draft: PlannerDraft) -> PlannerDraft:
        with self._connect() as conn:
            row = conn.execute(
                """
                update app.series
                set planner_draft = %(draft)s, updated_at = now()
                where id = %(series_id)s
                returning planner_draft
                """,
                {
                    "draft": Jsonb(draft.model_dump(mode="json")),
                    "series_id": series_id,
                },
            ).fetchone()
            if row is None:
                raise SeriesNotFoundError
            return PlannerDraft.model_validate(row["planner_draft"])

    # --- scenarios ----------------------------------------------------------

    def create_scenario(self, series_id: int, body: ScenarioCreate) -> Scenario:
        with self._connect() as conn:
            # The lock keeps two requests at once from both passing the limit.
            count = self._require_series(conn, series_id, lock=True).scenario_count
            if count >= MAX_SCENARIOS_PER_SERIES:
                raise ScenarioLimitError(
                    f"A series can have at most {MAX_SCENARIOS_PER_SERIES} scenarios."
                )
            # Check the column only when there are steps: an empty timeline uses its default.
            has_steps = bool(body.steps)
            if has_steps and not self._has_column(conn, "scenarios", "steps"):
                raise _migration_needed()
            row = conn.execute(
                """
                insert into app.scenarios
                    (series_id, name, elements, team_a_style, team_b_style, game_type"""
                + (", steps" if has_steps else "")
                + """)
                values (%(series_id)s, %(name)s, %(elements)s, %(team_a_style)s,
                        %(team_b_style)s, %(game_type)s"""
                + (", %(steps)s" if has_steps else "")
                + """)
                returning *
                """,
                {
                    **_plan_params(body),
                    "series_id": series_id,
                    "name": body.name or f"Scenario {count + 1}",
                },
            ).fetchone()
            return Scenario(**row)

    def list_scenarios(self, series_id: int) -> list[Scenario]:
        with self._connect() as conn:
            self._require_series(conn, series_id)
            rows = conn.execute(
                "select * from app.scenarios where series_id = %s order by id", [series_id]
            )
            return [Scenario(**row) for row in rows]

    def get_scenario(self, series_id: int, scenario_id: int) -> Scenario:
        return self._one_scenario("select * from app.scenarios", series_id, scenario_id)

    def save_scenario(self, series_id: int, scenario_id: int, body: ScenarioSave) -> Scenario:
        steps_sql = ""
        if body.steps is not None:
            with self._connect() as conn:
                if self._has_column(conn, "scenarios", "steps"):
                    steps_sql = "steps = %(steps)s, "
                elif body.steps:
                    raise _migration_needed()
        # A stored result describes the old plan, so drop it when the plan changes.
        return self._one_scenario(
            """
            update app.scenarios
            set name = %(name)s, elements = %(elements)s, team_a_style = %(team_a_style)s,
                team_b_style = %(team_b_style)s,
                game_type = coalesce(%(game_type)s::text, game_type), """
            + steps_sql
            + """
                saved_at = now(), updated_at = now(),
                last_result = case
                    when elements = %(elements)s
                        and team_a_style is not distinct from %(team_a_style)s::text
                        and team_b_style is not distinct from %(team_b_style)s::text
                    then last_result
                end
            """,
            series_id,
            scenario_id,
            _plan_params(body),
        )

    def update_notes(self, series_id: int, scenario_id: int, notes: str) -> Scenario:
        with self._connect() as conn:
            current = conn.execute(
                "select notes from app.scenarios"
                " where id = %(scenario_id)s and series_id = %(series_id)s for update",
                {"series_id": series_id, "scenario_id": scenario_id},
            ).fetchone()
            if current is None:
                self._require_series(conn, series_id)
                raise ScenarioNotFoundError
            row = conn.execute(
                "update app.scenarios set notes = %(notes)s, updated_at = now()"
                " where id = %(scenario_id)s returning *",
                {"notes": notes, "scenario_id": scenario_id},
            ).fetchone()
            if current["notes"] != notes and self._has_note_history(conn):
                conn.execute(
                    "insert into app.scenario_note_versions (scenario_id, notes)"
                    " values (%(scenario_id)s, %(notes)s)",
                    {"scenario_id": scenario_id, "notes": notes},
                )
                # Keep only the newest versions.
                conn.execute(
                    """
                    delete from app.scenario_note_versions
                    where scenario_id = %(scenario_id)s and id not in (
                        select id from app.scenario_note_versions
                        where scenario_id = %(scenario_id)s
                        order by id desc limit %(limit)s
                    )
                    """,
                    {"scenario_id": scenario_id, "limit": NOTES_HISTORY_LIMIT},
                )
            return Scenario(**row)

    def list_note_versions(self, series_id: int, scenario_id: int) -> list[NoteVersion]:
        """Saved versions of a scenario's notes, newest first."""
        with self._connect() as conn:
            found = conn.execute(
                "select 1 from app.scenarios"
                " where id = %(scenario_id)s and series_id = %(series_id)s",
                {"series_id": series_id, "scenario_id": scenario_id},
            ).fetchone()
            if found is None:
                self._require_series(conn, series_id)
                raise ScenarioNotFoundError
            if not self._has_note_history(conn):
                return []
            label = (
                "label"
                if self._has_column(conn, "scenario_note_versions", "label")
                else "null as label"
            )
            rows = conn.execute(
                f"select id, scenario_id, notes, {label}, saved_at"
                " from app.scenario_note_versions where scenario_id = %s order by id desc",
                [scenario_id],
            )
            return [NoteVersion(**row) for row in rows]

    def label_note_version(
        self, series_id: int, scenario_id: int, version_id: int, label: str | None
    ) -> NoteVersion:
        with self._connect() as conn:
            found = conn.execute(
                "select 1 from app.scenarios"
                " where id = %(scenario_id)s and series_id = %(series_id)s",
                {"series_id": series_id, "scenario_id": scenario_id},
            ).fetchone()
            if found is None:
                self._require_series(conn, series_id)
                raise ScenarioNotFoundError
            if not self._has_column(conn, "scenario_note_versions", "label"):
                raise _migration_needed()
            row = conn.execute(
                "update app.scenario_note_versions set label = %(label)s"
                " where id = %(version_id)s and scenario_id = %(scenario_id)s"
                " returning id, scenario_id, notes, label, saved_at",
                {"label": label, "version_id": version_id, "scenario_id": scenario_id},
            ).fetchone()
            if row is None:
                raise NoteVersionNotFoundError
            return NoteVersion(**row)

    # --- series and per-game notes --------------------------------------------

    def list_series_notes(self, series_id: int) -> list[SeriesNotes]:
        with self._connect() as conn:
            self._require_series(conn, series_id)
            if not self._has_table(conn, "series_notes"):
                return []
            rows = conn.execute(
                "select * from app.series_notes where series_id = %s order by game_number",
                [series_id],
            )
            return [SeriesNotes(**row) for row in rows]

    def update_series_notes(self, series_id: int, game_number: int, notes: str) -> SeriesNotes:
        with self._connect() as conn:
            self._require_series(conn, series_id)
            if not self._has_table(conn, "series_notes"):
                raise _migration_needed()
            key = {"series_id": series_id, "game_number": game_number, "notes": notes}
            current = conn.execute(
                "select * from app.series_notes"
                " where series_id = %(series_id)s and game_number = %(game_number)s for update",
                key,
            ).fetchone()
            if current is not None and current["notes"] == notes:
                return SeriesNotes(**current)
            row = conn.execute(
                """
                insert into app.series_notes (series_id, game_number, notes)
                values (%(series_id)s, %(game_number)s, %(notes)s)
                on conflict (series_id, game_number)
                do update set notes = excluded.notes, updated_at = now()
                returning *
                """,
                key,
            ).fetchone()
            conn.execute(
                "insert into app.series_note_versions (series_id, game_number, notes)"
                " values (%(series_id)s, %(game_number)s, %(notes)s)",
                key,
            )
            conn.execute(
                """
                delete from app.series_note_versions
                where series_id = %(series_id)s and game_number = %(game_number)s
                    and id not in (
                        select id from app.series_note_versions
                        where series_id = %(series_id)s and game_number = %(game_number)s
                        order by id desc limit %(limit)s
                    )
                """,
                {**key, "limit": NOTES_HISTORY_LIMIT},
            )
            return SeriesNotes(**row)

    def list_series_note_versions(
        self, series_id: int, game_number: int
    ) -> list[SeriesNoteVersion]:
        with self._connect() as conn:
            self._require_series(conn, series_id)
            if not self._has_table(conn, "series_note_versions"):
                return []
            rows = conn.execute(
                "select * from app.series_note_versions"
                " where series_id = %s and game_number = %s order by id desc",
                [series_id, game_number],
            )
            return [SeriesNoteVersion(**row) for row in rows]

    def label_series_note_version(
        self, series_id: int, game_number: int, version_id: int, label: str | None
    ) -> SeriesNoteVersion:
        with self._connect() as conn:
            self._require_series(conn, series_id)
            if not self._has_table(conn, "series_note_versions"):
                raise _migration_needed()
            row = conn.execute(
                "update app.series_note_versions set label = %(label)s"
                " where id = %(version_id)s and series_id = %(series_id)s"
                " and game_number = %(game_number)s returning *",
                {
                    "label": label,
                    "version_id": version_id,
                    "series_id": series_id,
                    "game_number": game_number,
                },
            ).fetchone()
            if row is None:
                raise NoteVersionNotFoundError
            return SeriesNoteVersion(**row)

    def store_result(
        self, series_id: int, scenario_id: int, result: ScenarioRunResult
    ) -> Scenario:
        return self._one_scenario(
            "update app.scenarios set last_result = %(result)s, updated_at = now()",
            series_id,
            scenario_id,
            {"result": Jsonb(result.model_dump(mode="json"))},
        )

    def delete_scenario(self, series_id: int, scenario_id: int) -> None:
        self._one_scenario("delete from app.scenarios", series_id, scenario_id)

    # --- helpers ------------------------------------------------------------

    @contextmanager
    def _connect(self) -> Iterator[psycopg.Connection[dict[str, Any]]]:
        """One transaction: commits on success, rolls back on any error."""
        try:
            # prepare_threshold=None: the transaction pooler does not keep prepared statements.
            with psycopg.connect(
                self._database_url,
                prepare_threshold=None,
                connect_timeout=10,
                row_factory=dict_row,
            ) as conn:
                yield conn
        except psycopg.OperationalError as error:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE, "Saved series could not be reached."
            ) from error

    @staticmethod
    def _require_series(
        conn: psycopg.Connection[dict[str, Any]], series_id: int, *, lock: bool = False
    ) -> Series:
        row = conn.execute(
            SELECT_SERIES + "where s.id = %s" + (" for update of s" if lock else ""), [series_id]
        ).fetchone()
        if row is None:
            raise SeriesNotFoundError
        return Series(**row)

    @staticmethod
    def _has_note_history(conn: psycopg.Connection[dict[str, Any]]) -> bool:
        """False until 002_app_schema.sql has created the notes history table."""
        row = conn.execute(
            "select to_regclass('app.scenario_note_versions') is not null as available"
        ).fetchone()
        return bool(row and row["available"])

    @staticmethod
    def _has_table(conn: psycopg.Connection[dict[str, Any]], table: str) -> bool:
        row = conn.execute(
            "select to_regclass(%s) is not null as available", [f"app.{table}"]
        ).fetchone()
        return bool(row and row["available"])

    @staticmethod
    def _has_column(conn: psycopg.Connection[dict[str, Any]], table: str, column: str) -> bool:
        """False until 002_app_schema.sql has added the column."""
        row = conn.execute(
            """
            select count(*) = 1 as available
            from information_schema.columns
            where table_schema = 'app' and table_name = %s and column_name = %s
            """,
            [table, column],
        ).fetchone()
        return bool(row and row["available"])

    @staticmethod
    def _has_grid_team_columns(conn: psycopg.Connection[dict[str, Any]]) -> bool:
        row = conn.execute(
            """
            select count(*) = 2 as available
            from information_schema.columns
            where table_schema = 'app'
                and table_name = 'series'
                and column_name in ('team_a_grid_id', 'team_b_grid_id')
            """
        ).fetchone()
        return bool(row and row["available"])

    def _one_scenario(
        self, sql: str, series_id: int, scenario_id: int, params: dict[str, Any] | None = None
    ) -> Scenario:
        """Run a select, update or delete on one scenario and return its row."""
        where = " where id = %(scenario_id)s and series_id = %(series_id)s"
        returning = "" if sql.startswith("select") else " returning *"
        with self._connect() as conn:
            row = conn.execute(
                sql + where + returning,
                {**(params or {}), "series_id": series_id, "scenario_id": scenario_id},
            ).fetchone()
            if row is None:
                self._require_series(conn, series_id)
                raise ScenarioNotFoundError
            return Scenario(**row)


def _plan_params(body: ScenarioCreate | ScenarioSave) -> dict[str, Any]:
    plan = body.model_dump(mode="json")
    return {
        **plan,
        "elements": Jsonb(plan["elements"]),
        "steps": Jsonb(plan.get("steps") or []),
    }


def _migration_needed() -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, MIGRATION_NEEDED)
