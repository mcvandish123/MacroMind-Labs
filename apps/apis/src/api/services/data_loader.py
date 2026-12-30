import csv
import json
from collections.abc import Sequence
from compression import zstd
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from threading import Lock
from typing import Protocol

from api.core.config import settings
from api.schemas.scouting import (
    DraftCoverage,
    ScoutingDataStatus,
    ScoutingDraftAction,
    ScoutingGame,
    ScoutingSeriesData,
    ScoutingTeam,
)

INDEX_FIELDS = {"series_id", "file"}
OPTIONAL_METADATA_FILES = ("teams.csv", "characters.csv", "games.csv", "rosters.csv")
PICKS_PER_TEAM = 5
BANS_PER_TEAM = 5


class ScoutingDataProvider(Protocol):
    def list_series_ids(self) -> list[str]: ...

    def load_series(self, series_id: str) -> ScoutingSeriesData: ...

    def invalidate(self, series_id: str | None = None) -> None: ...


@dataclass
class _FeedSession:
    number: int
    started: bool = False
    ended: bool = False
    broken: bool = False
    envelope_count: int = 0
    last_sequence: int | None = None
    latest_full_state: dict | None = None


class GridDataLoader:
    """Stream indexed LoL series feeds into validated, in-memory draft records."""

    def __init__(self, data_dir: str | Path | None = None):
        self.data_dir = Path(data_dir or settings.stl_data_dir).resolve()
        self._index: dict[str, dict[str, str]] | None = None
        self._index_error: tuple[str, str] | None = None
        self._cache: dict[str, ScoutingSeriesData] = {}
        self._cache_lock = Lock()
        self._index_lock = Lock()
        self._series_locks: dict[str, Lock] = {}
        self._series_locks_guard = Lock()

    def load_series(self, series_id: str) -> ScoutingSeriesData:
        series_id = series_id.strip()
        if not series_id:
            return self._unavailable("", "invalid_series_id", "A series identifier is required.")
        with self._cache_lock:
            cached = self._cache.get(series_id)
        if cached is not None:
            return cached

        with self._series_lock(series_id):
            with self._cache_lock:
                cached = self._cache.get(series_id)
            if cached is not None:
                return cached

            index = self._load_index()
            if self._index_error is not None:
                code, message = self._index_error
                result = self._unavailable(series_id, code, message)
            elif index is None or series_id not in index:
                result = self._unavailable(
                    series_id,
                    "series_not_found",
                    "The series identifier is not present in the GRID LoL index.",
                )
            else:
                result = self._load_indexed_series(series_id, index[series_id])

            with self._cache_lock:
                self._cache[series_id] = result
            return result

    def invalidate(self, series_id: str | None = None) -> None:
        if series_id is None:
            with self._series_locks_guard:
                locks = [self._series_locks[key] for key in sorted(self._series_locks)]
                for lock in locks:
                    lock.acquire()
                try:
                    with self._cache_lock:
                        self._cache.clear()
                    with self._index_lock:
                        self._index = None
                        self._index_error = None
                finally:
                    for lock in reversed(locks):
                        lock.release()
        else:
            normalized_series_id = series_id.strip()
            with self._series_lock(normalized_series_id), self._cache_lock:
                self._cache.pop(normalized_series_id, None)

    def _series_lock(self, series_id: str) -> Lock:
        with self._series_locks_guard:
            if series_id not in self._series_locks:
                self._series_locks[series_id] = Lock()
            return self._series_locks[series_id]

    def list_series_ids(self) -> list[str]:
        index = self._load_index()
        return sorted(index) if index is not None else []

    def _load_index(self) -> dict[str, dict[str, str]] | None:
        with self._index_lock:
            if self._index is not None or self._index_error is not None:
                return self._index

            index_path = self.data_dir / "lol" / "series.csv"
            try:
                with index_path.open(encoding="utf-8-sig", newline="") as csv_file:
                    reader = csv.DictReader(csv_file)
                    columns = self._normalized_columns(reader.fieldnames)
                    if not INDEX_FIELDS.issubset(columns):
                        raise ValueError

                    index: dict[str, dict[str, str]] = {}
                    for row in reader:
                        if row.get(None):
                            raise ValueError
                        normalized = {
                            name: (row.get(source_name) or "").strip()
                            for name, source_name in columns.items()
                        }
                        series_id = normalized.get("series_id", "")
                        if not series_id or not normalized.get("file") or series_id in index:
                            raise ValueError
                        index[series_id] = normalized
                    self._index = index
            except FileNotFoundError:
                self._index_error = (
                    "missing_index",
                    "The GRID LoL series index is unavailable.",
                )
            except (OSError, UnicodeDecodeError, csv.Error, ValueError):
                self._index_error = (
                    "invalid_index",
                    "The GRID LoL series index is invalid or unreadable.",
                )
            return self._index

    @staticmethod
    def _normalized_columns(fieldnames: Sequence[str] | None) -> dict[str, str]:
        if not fieldnames:
            raise ValueError
        columns: dict[str, str] = {}
        for fieldname in fieldnames:
            if not fieldname or not fieldname.strip():
                raise ValueError
            normalized = fieldname.strip().casefold()
            if normalized in columns:
                raise ValueError
            columns[normalized] = fieldname
        return columns

    def _load_indexed_series(
        self,
        series_id: str,
        index_entry: dict[str, str],
    ) -> ScoutingSeriesData:
        feed_path = (self.data_dir / index_entry["file"]).resolve()
        if not feed_path.is_relative_to(self.data_dir):
            return self._unavailable(
                series_id,
                "invalid_feed_path",
                "The indexed feed path is outside the configured GRID data directory.",
                **self._series_metadata(index_entry),
            )
        if not feed_path.is_file():
            return self._unavailable(
                series_id,
                "missing_feed",
                "The indexed GRID event feed is unavailable.",
                **self._series_metadata(index_entry),
            )

        sessions: list[_FeedSession] = []
        read_error = False
        current: _FeedSession | None = None
        try:
            with zstd.open(feed_path, "rt", encoding="utf-8") as feed:
                for line in feed:
                    try:
                        envelope = json.loads(line)
                    except (json.JSONDecodeError, UnicodeDecodeError):
                        read_error = True
                        if current is not None:
                            current.broken = True
                        continue
                    if not isinstance(envelope, dict):
                        read_error = True
                        if current is not None:
                            current.broken = True
                        continue

                    events = envelope.get("events")
                    if not isinstance(events, list):
                        read_error = True
                        if current is not None:
                            current.broken = True
                        continue
                    sequence = envelope.get("sequenceNumber")
                    starts = any(self._event_type(event) == "grid-started-feed" for event in events)
                    ends = any(self._event_type(event) == "grid-ended-feed" for event in events)
                    starts_new_session = current is not None and current.envelope_count > 0 and (
                        starts
                        or current.ended
                        or (sequence == 1 and current.last_sequence is not None)
                    )
                    if current is None:
                        current = _FeedSession(number=len(sessions) + 1)
                    elif starts_new_session:
                        sessions.append(current)
                        current = _FeedSession(number=len(sessions) + 1)

                    active_session = current
                    active_session.envelope_count += 1
                    active_session.started = active_session.started or starts
                    active_session.ended = active_session.ended or ends
                    if envelope.get("seriesId") != series_id:
                        active_session.broken = True
                    if (
                        not isinstance(sequence, int)
                        or isinstance(sequence, bool)
                        or sequence < 1
                        or (
                            active_session.last_sequence is not None
                            and sequence <= active_session.last_sequence
                        )
                    ):
                        active_session.broken = True
                    else:
                        active_session.last_sequence = sequence

                    for event in events:
                        if not isinstance(event, dict):
                            active_session.broken = True
                            continue
                        if event.get("includesFullState") is True:
                            state = event.get("seriesState")
                            if state is None:
                                continue
                            if not isinstance(state, dict) or state.get("id") != series_id:
                                active_session.broken = True
                            else:
                                active_session.latest_full_state = state
        except (EOFError, OSError, UnicodeDecodeError, ValueError):
            read_error = True
            if current is not None:
                current.broken = True

        if current is not None:
            sessions.append(current)

        games: list[ScoutingGame] = []
        warnings: list[str] = []
        valid_sessions = 0
        incomplete_sessions = read_error
        for session in sessions:
            if not session.started or not session.ended or session.latest_full_state is None:
                incomplete_sessions = True
                warnings.append(
                    f"Feed session {session.number} is incomplete and was not used."
                )
                continue
            if session.broken:
                incomplete_sessions = True
                warnings.append(
                    f"Feed session {session.number} contains inconsistent envelope data and was not used."
                )
                continue
            if session.latest_full_state.get("valid") is not True:
                incomplete_sessions = True
                warnings.append(
                    f"Feed session {session.number} is not marked valid by GRID and was not used."
                )
                continue

            valid_sessions += 1
            session_games, game_warnings = self._normalize_games(series_id, session)
            games.extend(session_games)
            warnings.extend(game_warnings)
            incomplete_sessions = incomplete_sessions or bool(game_warnings)

        metadata_available = self._has_metadata()
        if not metadata_available:
            warnings.append(
                "Optional GRID metadata tables are unavailable; feed-level identifiers and names are used."
            )

        if not valid_sessions:
            status: ScoutingDataStatus = "unavailable"
            error_code = "no_valid_session"
            message = "No complete, valid GRID feed session is available for this series."
        elif not games:
            status = "partial" if incomplete_sessions or not metadata_available else "empty"
            error_code = None
            message = "No completed games with usable draft records were found."
        elif incomplete_sessions or not metadata_available:
            status = "partial"
            error_code = None
            message = "Some GRID metadata or feed coverage is incomplete; available records are retained."
        else:
            status = "available"
            error_code = None
            message = None

        return ScoutingSeriesData(
            series_id=series_id,
            status=status,
            error_code=error_code,
            message=message,
            **self._series_metadata(index_entry),
            metadata_available=metadata_available,
            session_count=len(sessions),
            valid_session_count=valid_sessions,
            games=games,
            warnings=warnings,
        )

    def _normalize_games(
        self,
        series_id: str,
        session: _FeedSession,
    ) -> tuple[list[ScoutingGame], list[str]]:
        state = session.latest_full_state or {}
        source_games = state.get("games")
        if not isinstance(source_games, list):
            return [], [f"Feed session {session.number} has no complete game list."]

        games: list[ScoutingGame] = []
        warnings: list[str] = []
        for game_number, source_game in enumerate(source_games, start=1):
            if not isinstance(source_game, dict):
                warnings.append(f"Game {game_number} in session {session.number} is malformed.")
                continue
            if source_game.get("finished") is not True:
                warnings.append(f"Game {game_number} in session {session.number} is unfinished.")
                continue

            game_id = source_game.get("id")
            source_teams = source_game.get("teams")
            if not isinstance(game_id, str) or not game_id.strip() or not isinstance(source_teams, list):
                warnings.append(f"Game {game_number} in session {session.number} has missing identifiers.")
                continue
            teams, team_ids, team_warnings = self._normalize_teams(source_teams)
            warnings.extend(
                f"Game {game_number} in session {session.number}: {warning}"
                for warning in team_warnings
            )
            if len(teams) != 2 or len(team_ids) != 2:
                warnings.append(f"Game {game_number} in session {session.number} has ambiguous teams.")
                continue

            actions, draft_coverage, action_warnings = self._normalize_actions(
                source_game.get("draftActions"), team_ids
            )
            warnings.extend(
                f"Game {game_number} in session {session.number}: {warning}"
                for warning in action_warnings
            )
            winner_ids = {
                team["id"]
                for team in source_teams
                if isinstance(team, dict) and team.get("won") is True and isinstance(team.get("id"), str)
            }
            winner_team_id = next(iter(winner_ids)) if len(winner_ids) == 1 else None
            started_at = self._parse_datetime(source_game.get("startedAt"))
            if source_game.get("startedAt") is not None and started_at is None:
                warnings.append(f"Game {game_number} in session {session.number} has an invalid start time.")

            games.append(
                ScoutingGame(
                    series_id=series_id,
                    session_number=session.number,
                    game_id=game_id.strip(),
                    game_number=game_number,
                    started_at=started_at,
                    winner_team_id=winner_team_id,
                    teams=teams,
                    draft_actions=actions,
                    draft_coverage=draft_coverage,
                )
            )
        return games, warnings

    @staticmethod
    def _normalize_teams(
        source_teams: list,
    ) -> tuple[list[ScoutingTeam], set[str], list[str]]:
        teams: list[ScoutingTeam] = []
        team_ids: set[str] = set()
        warnings: list[str] = []
        for source_team in source_teams:
            if not isinstance(source_team, dict):
                warnings.append("a team record is malformed")
                continue
            team_id = source_team.get("id")
            if not isinstance(team_id, str) or not team_id.strip() or team_id in team_ids:
                warnings.append("team identifiers are missing or ambiguous")
                continue
            team_ids.add(team_id)
            name = source_team.get("name")
            if not isinstance(name, str) or not name.strip():
                name = None
                warnings.append("a team name is unavailable")
            side = source_team.get("side")
            if side not in ("blue", "red"):
                side = None
                warnings.append("a team side is unavailable")
            teams.append(ScoutingTeam(team_id=team_id, name=name, side=side))
        return teams, team_ids, warnings

    @staticmethod
    def _normalize_actions(
        source_actions: object,
        team_ids: set[str],
    ) -> tuple[list[ScoutingDraftAction], DraftCoverage, list[str]]:
        if not isinstance(source_actions, list) or not source_actions:
            return [], "missing", ["draft actions are unavailable"]

        actions_by_id: dict[str, ScoutingDraftAction] = {}
        warnings: list[str] = []
        for source_action in source_actions:
            if not isinstance(source_action, dict):
                warnings.append("a draft action is malformed")
                continue
            drafter = source_action.get("drafter")
            draftable = source_action.get("draftable")
            action_id = source_action.get("id")
            sequence_number = source_action.get("sequenceNumber")
            team_id = drafter.get("id") if isinstance(drafter, dict) else None
            if (
                source_action.get("type") not in ("pick", "ban")
                or not isinstance(action_id, str)
                or not action_id.strip()
                or not isinstance(sequence_number, int)
                or isinstance(sequence_number, bool)
                or not isinstance(team_id, str)
                or team_id not in team_ids
                or not isinstance(drafter, dict)
                or drafter.get("type") != "team"
            ):
                warnings.append("a draft action has unsupported or missing fields")
                continue

            if source_action["type"] == "ban" and (
                draftable is None
                or isinstance(draftable, dict)
                and draftable.get("type") == "character"
                and not draftable.get("id")
            ):
                continue

            champion_id = draftable.get("id") if isinstance(draftable, dict) else None
            if (
                not isinstance(champion_id, str)
                or not champion_id.strip()
                or draftable.get("type") != "character"
            ):
                warnings.append("a draft action has unsupported or missing fields")
                continue

            action = ScoutingDraftAction(
                action_id=action_id.strip(),
                sequence_number=sequence_number,
                kind=source_action["type"],
                team_id=team_id,
                champion_id=champion_id.strip(),
                champion_name=GridDataLoader._optional_text(draftable.get("name")),
            )
            if action.action_id in actions_by_id:
                if actions_by_id[action.action_id] != action:
                    warnings.append("a repeated draft action identifier has conflicting data")
                else:
                    warnings.append("a repeated draft action was ignored")
                continue
            actions_by_id[action.action_id] = action

        actions = sorted(
            actions_by_id.values(), key=lambda draft_action: draft_action.sequence_number
        )
        if not actions:
            return [], "missing", warnings or ["draft actions are unavailable"]

        counts = {
            (team_id, kind): sum(
                action.team_id == team_id and action.kind == kind for action in actions
            )
            for team_id in team_ids
            for kind in ("pick", "ban")
        }
        is_complete = all(
            counts[(team_id, "pick")] == PICKS_PER_TEAM
            and counts[(team_id, "ban")] <= BANS_PER_TEAM
            for team_id in team_ids
        )
        if not is_complete and not warnings:
            warnings.append("draft action coverage is incomplete")
        return actions, "complete" if is_complete and not warnings else "partial", warnings

    @staticmethod
    def _event_type(event: object) -> str | None:
        return event.get("type") if isinstance(event, dict) else None

    @staticmethod
    def _optional_text(value: object) -> str | None:
        return value.strip() if isinstance(value, str) and value.strip() else None

    @staticmethod
    def _parse_datetime(value: object) -> datetime | None:
        if not isinstance(value, str) or not value.strip():
            return None
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            return None

    def _has_metadata(self) -> bool:
        metadata_dir = self.data_dir / "meta"
        return all((metadata_dir / filename).is_file() for filename in OPTIONAL_METADATA_FILES)

    @staticmethod
    def _series_metadata(index_entry: dict[str, str]) -> dict:
        return {
            "event": index_entry.get("event") or None,
            "stage": index_entry.get("stage") or None,
            "scheduled_start": GridDataLoader._parse_datetime(index_entry.get("scheduled_start")),
            "listed_teams": index_entry.get("teams") or None,
        }

    @staticmethod
    def _unavailable(
        series_id: str,
        error_code: str,
        message: str,
        **metadata: object,
    ) -> ScoutingSeriesData:
        return ScoutingSeriesData(
            series_id=series_id,
            status="unavailable",
            error_code=error_code,
            message=message,
            metadata_available=False,
            session_count=0,
            valid_session_count=0,
            warnings=[],
            **metadata,
        )