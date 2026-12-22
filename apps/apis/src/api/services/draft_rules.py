from typing import cast

from api.schemas.planner import (
    ActionValidationAccepted,
    ActionValidationRejected,
    ActionValidationRequest,
    ActionValidationResult,
    CompletedGame,
    DraftAction,
    DraftRejection,
    DraftRejectionCode,
    GameCompletionAccepted,
    GameCompletionRejected,
    GameCompletionRequest,
    GameCompletionResult,
    PlannerSnapshot,
    SeriesScore,
    TeamId,
)
from api.schemas.series import SeriesCreate

PICKS_PER_TEAM = 5
BANS_PER_TEAM = 5


class DraftRuleError(Exception):
    def __init__(self, code: DraftRejectionCode, message: str):
        super().__init__(message)
        self.code: DraftRejectionCode = code
        self.message = message


def validate_action(request: ActionValidationRequest) -> ActionValidationResult:
    try:
        fearless_locks, score = _validate_history(
            request.series, request.completed_games
        )
    except DraftRuleError:
        return _rejected_action("invalid_history", "Completed-game history is invalid.")

    if _series_is_finished(request.series.best_of, score):
        return _rejected_action(
            "series_finished", "The series has already been completed."
        )
    if request.draft.game_number != len(request.completed_games) + 1:
        return _rejected_action(
            "invalid_draft", "The draft game number does not match the history."
        )

    try:
        _validate_actions(
            request.draft.actions, fearless_locks, request.series.fearless
        )
    except DraftRuleError:
        return _rejected_action(
            "invalid_draft", "The current draft contains illegal actions."
        )

    if _is_complete(request.draft.actions):
        return _rejected_action(
            "draft_complete", "The current draft is already complete."
        )

    updated_actions = [*request.draft.actions, request.action]
    try:
        _validate_actions(updated_actions, fearless_locks, request.series.fearless)
    except DraftRuleError as error:
        return _rejected_action(cast(DraftRejectionCode, error.code), error.message)

    updated_draft = request.draft.model_copy(update={"actions": updated_actions})
    return ActionValidationAccepted(status="accepted", draft=updated_draft)


def complete_game(request: GameCompletionRequest) -> GameCompletionResult:
    try:
        fearless_locks, score = _validate_history(
            request.series, request.completed_games
        )
    except DraftRuleError:
        return _rejected_completion(
            "invalid_history", "Completed-game history is invalid."
        )

    if _series_is_finished(request.series.best_of, score):
        return _rejected_completion(
            "series_finished", "The series has already been completed."
        )
    if request.draft.branch != "main":
        return _rejected_completion(
            "scenario_completion", "Scenario drafts cannot complete official games."
        )
    if request.draft.game_number != len(request.completed_games) + 1:
        return _rejected_completion(
            "invalid_draft", "The draft game number does not match the history."
        )

    try:
        picks, _ = _validate_actions(
            request.draft.actions,
            fearless_locks,
            request.series.fearless,
            require_complete=True,
        )
    except DraftRuleError as error:
        return _rejected_completion(cast(DraftRejectionCode, error.code), error.message)

    completed_game = CompletedGame(
        game_number=request.draft.game_number,
        winner=request.winner,
        actions=request.draft.actions,
        team_sides=request.draft.team_sides,
    )
    score[request.winner] += 1
    updated_locks = fearless_locks | picks if request.series.fearless else set()
    series_finished = _series_is_finished(request.series.best_of, score)

    return GameCompletionAccepted(
        status="completed",
        completed_game=completed_game,
        score=SeriesScore(team_a=score["team_a"], team_b=score["team_b"]),
        fearless_locks=sorted(updated_locks),
        next_game_number=None if series_finished else request.draft.game_number + 1,
        series_finished=series_finished,
    )


def validate_snapshot(series: SeriesCreate, snapshot: PlannerSnapshot) -> None:
    fearless_locks, score = _validate_history(series, snapshot.completed_games)
    if _series_is_finished(series.best_of, score):
        last_game = snapshot.completed_games[-1]
        if (
            snapshot.draft.game_number != last_game.game_number
            or snapshot.draft.actions != last_game.actions
        ):
            raise DraftRuleError(
                "invalid_draft", "The draft must match the last completed game."
            )
        return

    if snapshot.draft.game_number != len(snapshot.completed_games) + 1:
        raise DraftRuleError(
            "invalid_draft", "The draft game number does not match the history."
        )
    _validate_actions(snapshot.draft.actions, fearless_locks, series.fearless)


def _validate_history(
    series: SeriesCreate,
    completed_games: list[CompletedGame],
) -> tuple[set[str], dict[TeamId, int]]:
    locks: set[str] = set()
    score: dict[TeamId, int] = {"team_a": 0, "team_b": 0}

    for expected_game_number, game in enumerate(completed_games, start=1):
        if game.game_number != expected_game_number or _series_is_finished(
            series.best_of, score
        ):
            raise DraftRuleError(
                "invalid_history", "Completed-game history is not sequential."
            )
        picks, _ = _validate_actions(
            game.actions,
            locks,
            series.fearless,
            require_complete=True,
        )
        score[game.winner] += 1
        if series.fearless:
            locks.update(picks)

    return locks, score


def _validate_actions(
    actions: list[DraftAction],
    fearless_locks: set[str],
    fearless_enabled: bool,
    require_complete: bool = False,
) -> tuple[set[str], set[str]]:
    picks: set[str] = set()
    bans: set[str] = set()
    pick_counts: dict[TeamId, int] = {"team_a": 0, "team_b": 0}
    ban_counts: dict[TeamId, int] = {"team_a": 0, "team_b": 0}

    for action in actions:
        if action.kind == "ban":
            if action.champion_id in bans:
                raise DraftRuleError(
                    "duplicate_ban", "A champion cannot be banned more than once."
                )
            if action.champion_id in picks:
                raise DraftRuleError(
                    "champion_picked", "A picked champion cannot be banned."
                )
            if ban_counts[action.team_id] >= BANS_PER_TEAM:
                raise DraftRuleError(
                    "ban_limit_reached", "A team cannot have more than five bans."
                )
            bans.add(action.champion_id)
            ban_counts[action.team_id] += 1
            continue

        if action.champion_id in bans:
            raise DraftRuleError(
                "champion_banned", "A banned champion cannot be picked."
            )
        if action.champion_id in picks:
            raise DraftRuleError(
                "champion_picked", "A champion cannot be picked more than once."
            )
        if fearless_enabled and action.champion_id in fearless_locks:
            raise DraftRuleError(
                "fearless_locked",
                "A champion picked in a completed game is Fearless-locked.",
            )
        if pick_counts[action.team_id] >= PICKS_PER_TEAM:
            raise DraftRuleError(
                "pick_limit_reached", "A team cannot have more than five picks."
            )
        picks.add(action.champion_id)
        pick_counts[action.team_id] += 1

    if require_complete and (
        any(count != PICKS_PER_TEAM for count in pick_counts.values())
        or any(count != BANS_PER_TEAM for count in ban_counts.values())
    ):
        raise DraftRuleError(
            "invalid_draft",
            "A complete draft requires five picks and five bans per team.",
        )

    return picks, bans


def _is_complete(actions: list[DraftAction]) -> bool:
    pick_counts: dict[TeamId, int] = {"team_a": 0, "team_b": 0}
    ban_counts: dict[TeamId, int] = {"team_a": 0, "team_b": 0}
    for action in actions:
        if action.kind == "pick":
            pick_counts[action.team_id] += 1
        else:
            ban_counts[action.team_id] += 1
    return all(count == PICKS_PER_TEAM for count in pick_counts.values()) and all(
        count == BANS_PER_TEAM for count in ban_counts.values()
    )


def _series_is_finished(best_of: int, score: dict[TeamId, int]) -> bool:
    required_wins = best_of // 2 + 1
    return max(score.values()) >= required_wins


def _rejected_action(
    code: DraftRejectionCode, message: str
) -> ActionValidationRejected:
    return ActionValidationRejected(
        status="rejected",
        rejection=DraftRejection(code=code, message=message),
    )


def _rejected_completion(
    code: DraftRejectionCode, message: str
) -> GameCompletionRejected:
    return GameCompletionRejected(
        status="rejected",
        rejection=DraftRejection(code=code, message=message),
    )
