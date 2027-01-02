from typing import Literal

import pytest
from api.main import app
from api.schemas.planner import (
    ActionValidationAccepted,
    ActionValidationRejected,
    ActionValidationRequest,
    CompletedGame,
    DraftAction,
    DraftState,
    GameCompletionAccepted,
    GameCompletionRejected,
    GameCompletionRequest,
    TeamId,
)
from api.schemas.series import SeriesCreate
from api.services.draft_rules import complete_game, validate_action
from fastapi.testclient import TestClient
from pydantic import ValidationError


def make_series(best_of: Literal[3, 5] = 3, fearless: bool = True) -> SeriesCreate:
    return SeriesCreate(
        blue_team="Cloud9",
        red_team="Opponent",
        best_of=best_of,
        fearless=fearless,
    )


def make_actions(game_number: int) -> list[DraftAction]:
    actions = [
        DraftAction(
            kind="ban",
            team_id=team_id,
            champion_id=f"ban-{game_number}-{team_id}-{index}",
        )
        for team_id in ("team_a", "team_b")
        for index in range(5)
    ]
    actions.extend(
        DraftAction(
            kind="pick",
            team_id=team_id,
            champion_id=f"pick-{game_number}-{team_id}-{index}",
        )
        for team_id in ("team_a", "team_b")
        for index in range(5)
    )
    return actions


def make_completed_game(game_number: int, winner: TeamId = "team_a") -> CompletedGame:
    return CompletedGame(
        game_number=game_number,
        winner=winner,
        actions=make_actions(game_number),
    )


@pytest.mark.parametrize(
    ("existing_action", "proposed_action", "expected_code"),
    [
        (
            DraftAction(kind="ban", team_id="team_a", champion_id="blocked"),
            DraftAction(kind="pick", team_id="team_b", champion_id="blocked"),
            "champion_banned",
        ),
        (
            DraftAction(kind="ban", team_id="team_a", champion_id="repeated-ban"),
            DraftAction(kind="ban", team_id="team_b", champion_id="repeated-ban"),
            "duplicate_ban",
        ),
        (
            DraftAction(kind="pick", team_id="team_a", champion_id="repeated-pick"),
            DraftAction(kind="pick", team_id="team_b", champion_id="repeated-pick"),
            "champion_picked",
        ),
    ],
)
def test_rejects_banned_or_duplicate_champions(
    existing_action: DraftAction,
    proposed_action: DraftAction,
    expected_code: str,
) -> None:
    result = validate_action(
        ActionValidationRequest(
            series=make_series(),
            draft=DraftState(game_number=1, actions=[existing_action]),
            action=proposed_action,
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == expected_code


def test_global_fearless_locks_apply_to_both_teams() -> None:
    previous_game = make_completed_game(1)
    locked_champion = next(action.champion_id for action in previous_game.actions if action.kind == "pick")

    result = validate_action(
        ActionValidationRequest(
            series=make_series(fearless=True),
            completed_games=[previous_game],
            draft=DraftState(game_number=2),
            action=DraftAction(kind="pick", team_id="team_b", champion_id=locked_champion),
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == "fearless_locked"


def test_fearless_disabled_does_not_apply_locks() -> None:
    previous_game = make_completed_game(1)
    previously_picked = next(action.champion_id for action in previous_game.actions if action.kind == "pick")

    result = validate_action(
        ActionValidationRequest(
            series=make_series(fearless=False),
            completed_games=[previous_game],
            draft=DraftState(game_number=2),
            action=DraftAction(kind="pick", team_id="team_b", champion_id=previously_picked),
        )
    )

    assert isinstance(result, ActionValidationAccepted)
    assert result.draft.actions[-1].champion_id == previously_picked


def test_scenario_action_validation_uses_global_fearless_rules() -> None:
    previous_game = make_completed_game(1)
    locked_champion = next(action.champion_id for action in previous_game.actions if action.kind == "pick")

    result = validate_action(
        ActionValidationRequest(
            series=make_series(fearless=True),
            completed_games=[previous_game],
            draft=DraftState(game_number=2, branch="scenario_b"),
            action=DraftAction(kind="pick", team_id="team_b", champion_id=locked_champion),
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == "fearless_locked"


def test_game_completion_updates_score_locks_and_next_game() -> None:
    draft = DraftState(
        game_number=1,
        actions=make_actions(1),
        team_sides={"team_a": "blue", "team_b": "red"},
    )

    result = complete_game(
        GameCompletionRequest(series=make_series(), draft=draft, winner="team_a")
    )

    assert isinstance(result, GameCompletionAccepted)
    assert result.completed_game.team_sides == {"team_a": "blue", "team_b": "red"}
    assert result.score.team_a == 1
    assert result.score.team_b == 0
    assert result.fearless_locks == sorted(
        action.champion_id for action in draft.actions if action.kind == "pick"
    )
    assert result.next_game_number == 2
    assert result.series_finished is False


def test_game_completion_accepts_one_skipped_ban() -> None:
    actions = make_actions(1)
    skipped_ban = next(index for index, action in enumerate(actions) if action.kind == "ban")
    actions[skipped_ban] = DraftAction(kind="ban", team_id=actions[skipped_ban].team_id)

    result = complete_game(
        GameCompletionRequest(
            series=make_series(),
            draft=DraftState(game_number=1, actions=actions),
            winner="team_a",
        )
    )

    assert isinstance(result, GameCompletionAccepted)
    assert result.completed_game.actions[skipped_ban].champion_id is None


def test_pick_without_champion_is_rejected() -> None:
    with pytest.raises(ValidationError):
        DraftAction(kind="pick", team_id="team_a")


def test_blank_champion_id_is_rejected_even_for_a_ban() -> None:
    with pytest.raises(ValidationError):
        DraftAction(kind="ban", team_id="team_a", champion_id=" ")


def test_pick_cannot_include_a_slot() -> None:
    with pytest.raises(ValidationError):
        DraftAction(kind="pick", team_id="team_a", champion_id="picked", slot=0)


def test_ban_slot_is_limited_to_five_positions() -> None:
    with pytest.raises(ValidationError):
        DraftAction(kind="ban", team_id="team_a", champion_id="banned", slot=5)


def test_unpositioned_bans_omit_slot_from_json() -> None:
    assert "slot" not in DraftAction(
        kind="ban", team_id="team_a", champion_id="legacy-ban"
    ).model_dump_json()


def test_positioned_ban_slot_round_trips() -> None:
    action = DraftAction(kind="ban", team_id="team_a", champion_id="positioned-ban", slot=3)

    assert DraftAction.model_validate_json(action.model_dump_json()) == action


def test_duplicate_ban_slots_are_rejected_for_the_same_team() -> None:
    result = validate_action(
        ActionValidationRequest(
            series=make_series(),
            draft=DraftState(
                game_number=1,
                actions=[DraftAction(kind="ban", team_id="team_a", slot=2)],
            ),
            action=DraftAction(kind="ban", team_id="team_a", champion_id="next-ban", slot=2),
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == "invalid_draft"


def test_different_teams_may_use_the_same_ban_slot() -> None:
    result = validate_action(
        ActionValidationRequest(
            series=make_series(),
            draft=DraftState(
                game_number=1,
                actions=[DraftAction(kind="ban", team_id="team_a", slot=2)],
            ),
            action=DraftAction(kind="ban", team_id="team_b", champion_id="other-ban", slot=2),
        )
    )

    assert isinstance(result, ActionValidationAccepted)
    assert result.draft.actions[-1].slot == 2


def test_replacement_is_validated_against_the_draft_without_the_slot() -> None:
    existing = DraftAction(kind="pick", team_id="team_a", champion_id="original")
    unaffected = DraftAction(kind="pick", team_id="team_b", champion_id="unaffected")
    replacement = DraftAction(kind="pick", team_id="team_a", champion_id="replacement")
    original_actions = [unaffected, existing]
    actions_without_slot = [action for action in original_actions if action is not existing]

    result = validate_action(
        ActionValidationRequest(
            series=make_series(),
            draft=DraftState(game_number=1, actions=actions_without_slot),
            action=replacement,
        )
    )

    assert isinstance(result, ActionValidationAccepted)
    assert result.draft.actions == [unaffected, replacement]
    assert existing not in actions_without_slot
    assert existing not in result.draft.actions


def test_replacement_rejects_a_duplicate_champion_in_another_slot() -> None:
    result = validate_action(
        ActionValidationRequest(
            series=make_series(),
            draft=DraftState(
                game_number=1,
                actions=[DraftAction(kind="pick", team_id="team_b", champion_id="already-picked")],
            ),
            action=DraftAction(kind="pick", team_id="team_a", champion_id="already-picked"),
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == "champion_picked"


def test_replacement_rejects_a_fearless_locked_champion() -> None:
    previous_game = make_completed_game(1)
    locked_champion = next(
        action.champion_id for action in previous_game.actions if action.kind == "pick"
    )

    result = validate_action(
        ActionValidationRequest(
            series=make_series(fearless=True),
            completed_games=[previous_game],
            draft=DraftState(game_number=2, actions=[]),
            action=DraftAction(kind="pick", team_id="team_a", champion_id=locked_champion),
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == "fearless_locked"


def test_duplicate_completion_is_rejected_by_game_number() -> None:
    draft = DraftState(game_number=1, actions=make_actions(1))
    first_result = complete_game(
        GameCompletionRequest(series=make_series(), draft=draft, winner="team_a")
    )
    assert isinstance(first_result, GameCompletionAccepted)

    duplicate = complete_game(
        GameCompletionRequest(
            series=make_series(),
            completed_games=[first_result.completed_game],
            draft=draft,
            winner="team_a",
        )
    )

    assert isinstance(duplicate, GameCompletionRejected)
    assert duplicate.rejection.code == "invalid_draft"


def test_bo3_ends_early_at_two_wins() -> None:
    result = complete_game(
        GameCompletionRequest(
            series=make_series(best_of=3),
            completed_games=[make_completed_game(1, "team_a")],
            draft=DraftState(game_number=2, actions=make_actions(2)),
            winner="team_a",
        )
    )

    assert isinstance(result, GameCompletionAccepted)
    assert result.score.team_a == 2
    assert result.series_finished is True
    assert result.next_game_number is None


def test_bo5_advances_until_a_team_reaches_three_wins() -> None:
    game_three = complete_game(
        GameCompletionRequest(
            series=make_series(best_of=5),
            completed_games=[
                make_completed_game(1, "team_a"),
                make_completed_game(2, "team_b"),
            ],
            draft=DraftState(game_number=3, actions=make_actions(3)),
            winner="team_a",
        )
    )
    assert isinstance(game_three, GameCompletionAccepted)
    assert game_three.score.team_a == 2
    assert game_three.score.team_b == 1
    assert game_three.series_finished is False
    assert game_three.next_game_number == 4

    game_four = complete_game(
        GameCompletionRequest(
            series=make_series(best_of=5),
            completed_games=[
                make_completed_game(1, "team_a"),
                make_completed_game(2, "team_b"),
                game_three.completed_game,
            ],
            draft=DraftState(game_number=4, actions=make_actions(4)),
            winner="team_a",
        )
    )
    assert isinstance(game_four, GameCompletionAccepted)
    assert game_four.score.team_a == 3
    assert game_four.series_finished is True
    assert game_four.next_game_number is None


def test_inconsistent_completed_history_is_rejected() -> None:
    invalid_game = make_completed_game(2)
    result = validate_action(
        ActionValidationRequest(
            series=make_series(),
            completed_games=[invalid_game],
            draft=DraftState(game_number=2),
            action=DraftAction(kind="pick", team_id="team_a", champion_id="new-pick"),
        )
    )

    assert isinstance(result, ActionValidationRejected)
    assert result.rejection.code == "invalid_history"


def test_scenario_draft_cannot_complete_official_game() -> None:
    result = complete_game(
        GameCompletionRequest(
            series=make_series(),
            draft=DraftState(game_number=1, branch="scenario_a", actions=make_actions(1)),
            winner="team_a",
        )
    )

    assert isinstance(result, GameCompletionRejected)
    assert result.rejection.code == "scenario_completion"


def test_completion_requires_five_picks_and_five_bans_per_team() -> None:
    result = complete_game(
        GameCompletionRequest(
            series=make_series(),
            draft=DraftState(game_number=1, actions=make_actions(1)[:-1]),
            winner="team_a",
        )
    )

    assert isinstance(result, GameCompletionRejected)
    assert result.rejection.code == "invalid_draft"


def test_validate_action_endpoint_returns_updated_draft() -> None:
    response = TestClient(app).post(
        "/planner/validate-action",
        json={
            "series": {
                "blue_team": "Cloud9",
                "red_team": "Opponent",
                "best_of": 3,
                "fearless": True,
            },
            "draft": {"game_number": 1},
            "action": {
                "kind": "pick",
                "team_id": "team_a",
                "champion_id": "verified-id",
            },
        },
    )

    assert response.status_code == 200
    assert response.json()["status"] == "accepted"
    assert response.json()["draft"]["actions"][0]["champion_id"] == "verified-id"


def test_complete_game_endpoint_returns_series_progression() -> None:
    request = GameCompletionRequest(
        series=make_series(best_of=5),
        draft=DraftState(game_number=1, actions=make_actions(1)),
        winner="team_b",
    )
    response = TestClient(app).post("/planner/complete-game", json=request.model_dump(mode="json"))

    assert response.status_code == 200
    assert response.json()["status"] == "completed"
    assert response.json()["score"] == {"team_a": 0, "team_b": 1}
    assert response.json()["next_game_number"] == 2
