from datetime import datetime, timedelta

from api.schemas.ai_coach_opponent import OpponentActionRequest
from api.schemas.planner import CompletedGame, DraftAction, DraftState
from api.schemas.series import SeriesCreate
from api.services import ai_coach_opponent as engine

ROLES = engine.ROLES


def make_history(count: int = 12) -> engine.History:
    """Team A always picks a0-a4 and bans x0-x4; team B picks b0-b4 and bans y0-y4."""
    games, actions, players = [], [], []
    for n in range(count):
        game_id = f"g{n:02}"
        games.append(
            {
                "game_id": game_id,
                "series_id": f"s{n}",
                "started_at": datetime(2026, 1, 1) + timedelta(days=n),
                "blue_team_id": "A",
                "red_team_id": "B",
            }
        )
        seq = 0
        for team, pick, ban in (("A", "a", "x"), ("B", "b", "y")):
            for i, role in enumerate(ROLES):
                for action, champion in (("ban", f"{ban}{i}"), ("pick", f"{pick}{i}")):
                    seq += 1
                    actions.append(
                        {
                            "game_id": game_id,
                            "seq": seq,
                            "team_id": team,
                            "action": action,
                            "champion_id": champion,
                        }
                    )
                players.append(
                    {
                        "game_id": game_id,
                        "team_id": team,
                        "player_id": f"{team}-{role}",
                        "role": role,
                        "champion_id": f"{pick}{i}",
                    }
                )
    champions = [
        {"champion_id": f"{p}{i}", "name": f"{p}{i}"} for p in "abxy" for i in range(5)
    ]
    return engine.build_history(games, actions, players, champions)


def request(
    kind="pick", actions=(), completed=(), fearless=True, seed=1, user_grid_id="B"
):
    return OpponentActionRequest(
        series=SeriesCreate(blue_team="A", red_team="B", best_of=5, fearless=fearless),
        completed_games=list(completed),
        draft=DraftState(game_number=len(completed) + 1, actions=list(actions)),
        team_id="team_a",
        kind=kind,
        team_grid_id="A",
        user_grid_id=user_grid_id,
        seed=seed,
    )


def action(kind, team, champion, role=None):
    return DraftAction(kind=kind, team_id=team, champion_id=champion, role=role)


def full_game():
    return CompletedGame(
        game_number=1,
        winner="team_a",
        actions=[
            action(kind, team, f"{prefix}{i}")
            for team, pick, ban in (("team_a", "a", "x"), ("team_b", "b", "y"))
            for kind, prefix in (("ban", ban), ("pick", pick))
            for i in range(5)
        ],
    )


def ids(response):
    return {o.champion_id for o in response.options}


def test_pick_follows_team_habits_and_explains_them():
    response = engine.choose_action(request(), make_history())
    assert response.status == "ok"
    assert response.choice.champion_id.startswith("a")
    assert any("12 of 12" in reason for reason in response.choice.reasons)


def test_ban_targets_the_users_players():
    # With the usual first-phase bans gone, the user's comfort picks come next.
    gone = [action("ban", "team_b", f"x{i}") for i in range(3)]
    response = engine.choose_action(request(kind="ban", actions=gone), make_history())
    assert all(c.startswith("b") for c in ids(response))
    assert any("Your" in reason for reason in response.choice.reasons)


def test_unknown_user_grid_id_has_no_user_comfort_but_keeps_team_habits():
    response = engine.choose_action(
        request(kind="ban", user_grid_id="unknown-team"), make_history()
    )

    assert response.status == "ok"
    assert ids(response) == {"x0", "x1", "x2"}
    assert all(
        not any("Your" in reason for reason in option.reasons)
        for option in response.options
    )


def test_taken_champions_are_never_offered():
    actions = [action("ban", "team_b", "a0"), action("pick", "team_b", "a1")]
    assert not ids(engine.choose_action(request(actions=actions), make_history())) & {
        "a0",
        "a1",
    }


def test_filled_roles_are_not_picked_again():
    actions = [
        action("pick", "team_a", "a0"),
        action("pick", "team_a", "b1"),
    ]  # Top, Jungle
    ranked = ids(engine.choose_action(request(actions=actions), make_history()))
    assert ranked and ranked <= {"a2", "a3", "a4", "b2", "b3", "b4"}


def test_second_phase_pick_and_ban_habits_are_used_after_three_actions():
    history = make_history()
    context = engine.build_context(history.games, "A", "B")

    for kind, champion in (("pick", "a3"), ("ban", "x3")):
        options = engine.rank(context, history.names, kind, set(), [], [], 3)
        option = next(option for option in options if option.champion_id == champion)

        assert any("second phase" in reason for reason in option.reasons)


def test_explicit_role_reserves_that_role_for_the_current_pick():
    actions = [action("pick", "team_a", "a0", role="Jungle")]

    response = engine.choose_action(request(actions=actions), make_history())

    assert "a1" not in ids(response)
    assert ids(response) & {"a2", "a3", "a4"}


def test_off_meta_picks_with_no_valid_lineup_do_not_restrict_options():
    history = make_history()
    history.names["extra_top"] = "Extra Top"
    for game in history.games:
        game.players.append(("A", "A-Top", "Top", "extra_top"))
    actions = [
        action("pick", "team_a", "a0"),
        action("pick", "team_a", "extra_top"),
    ]

    response = engine.choose_action(request(actions=actions), history)

    assert "a1" in ids(response)


def test_fearless_locks_apply_only_when_enabled():
    history = make_history()
    locked = engine.choose_action(request(completed=[full_game()]), history)
    assert not any(c.startswith(("a", "b")) for c in ids(locked))
    open_pool = engine.choose_action(
        request(completed=[full_game()], fearless=False), history
    )
    assert any(c.startswith("a") for c in ids(open_pool))


def test_same_seed_gives_same_choice():
    history = make_history()
    assert engine.choose_action(request(seed=7), history) == engine.choose_action(
        request(seed=7), history
    )


def test_little_data_is_marked_limited():
    assert engine.choose_action(request(), make_history(3)).status == "limited"


def test_draft_rules_can_reject():
    actions = [action("ban", "team_a", f"y{i}") for i in range(5)]
    response = engine.choose_action(
        request(kind="ban", actions=actions), make_history()
    )
    assert response.status == "rejected"


def test_provider_loads_once(monkeypatch):
    calls = []
    monkeypatch.setattr(
        engine.DraftHistoryProvider,
        "_query",
        lambda self, sql, params=None: calls.append(sql) or [],
    )
    provider = engine.DraftHistoryProvider.__new__(engine.DraftHistoryProvider)
    provider.load()
    provider.load()
    assert len(calls) == 4


def test_pick_options_include_estimated_roles():
    response = engine.choose_action(request(), make_history())

    assert response.options
    for option in response.options:
        assert option.estimated_role == ROLES[int(option.champion_id[1:])]
    assert response.choice.estimated_role is not None


def test_ban_options_have_no_estimated_role():
    response = engine.choose_action(request(kind="ban"), make_history())

    assert response.options
    assert all(option.estimated_role is None for option in response.options)
    assert response.choice.estimated_role is None


def test_flex_role_is_unknown_until_only_one_role_fits():
    history = make_history()
    context = engine.build_context(history.games, "A", "B")
    context.roles["a0"] = {"Top", "Mid"}

    assert engine._estimate_role(context, "a0", []) is None
    assert engine._estimate_role(context, "a0", [("a2", "Mid")]) == "Top"


def test_role_is_unknown_without_evidence_or_a_valid_lineup():
    history = make_history()
    context = engine.build_context(history.games, "A", "B")

    assert engine._estimate_role(context, "unknown", []) is None
    assert engine._estimate_role(context, "a0", [("a1", "Mid"), ("a2", "Mid")]) is None
