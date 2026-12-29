import random
from datetime import datetime, timedelta

import pytest

from api.schemas.ai_coach_opponent import OpponentActionRequest
from api.schemas.planner import (
    CompletedGame,
    DraftAction,
    DraftState,
    PlannerSnapshot,
)
from api.schemas.series import SeriesCreate
from api.services import ai_coach_opponent as engine
from api.services.draft_rules import validate_snapshot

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


def add_champion(history, champion, roles):
    """A new champion, played once per role given, by a player outside both teams."""
    history.names[champion] = champion
    for game, role in zip(history.games, roles, strict=False):
        game.players.append(("C", f"C-{role}", role, champion))


def pick_ids(history, team_picks=(), taken=()):
    context = engine.build_context(history.games, "A", "B")
    used = {champion for champion, _ in team_picks} | set(taken)
    options = engine.rank(
        context, history.names, "pick", used, list(team_picks), [], len(team_picks)
    )
    return {option.champion_id: option for option in options}


def without_drafts(history, count):
    """Drop the recorded draft of the latest `count` games."""
    for game in history.games[-count:]:
        game.actions.clear()
    return history


@pytest.mark.parametrize(("games", "offered"), [(1, True), (4, True), (5, False)])
def test_a_role_needs_five_recorded_games(games, offered):
    history = make_history()
    add_champion(history, "rare", ["Top"] * games)
    history.games[0].actions.append(("C", "pick", "rare"))

    options = pick_ids(history, [("a0", "Top")])

    assert ("rare" in options) is offered
    if offered:
        assert options["rare"].estimated_role is None


def test_role_is_estimated_only_with_enough_games():
    few, enough = make_history(4), make_history(5)

    assert pick_ids(few)["a0"].estimated_role is None
    assert pick_ids(enough)["a0"].estimated_role == "Top"


def test_flex_pick_is_offered_while_one_of_its_roles_is_open():
    history = make_history()
    add_champion(history, "flex", ["Top", "Mid"] * 3)
    history.games[0].actions.append(("C", "pick", "flex"))

    assert pick_ids(history)["flex"].estimated_role is None
    assert pick_ids(history, [("a2", "Mid")])["flex"].estimated_role == "Top"
    assert "flex" not in pick_ids(history, [("a0", "Top"), ("a2", "Mid")])


def test_without_evidence_a_champion_of_an_open_role_comes_first():
    history = make_history()
    add_champion(history, "a_unplayed", [])
    add_champion(history, "top_often", ["Top"] * 7)
    add_champion(history, "mid_once", ["Mid"])
    add_champion(history, "mid_often", ["Mid"] * 6)
    gone = [
        action("pick", "team_a", "a0", role="Top"),
        *(action("ban", "team_b", f"a{i}") for i in range(1, 5)),
        *(action("pick", "team_b", f"b{i}") for i in range(5)),
    ]

    response = engine.choose_action(request(actions=gone), history)

    assert response.status == "limited"
    assert response.choice.champion_id == "mid_often"
    assert response.choice.estimated_role == "Mid"
    assert response.choice.reasons == [
        "No recorded games support this pick. It is a guess."
    ]
    assert "No recorded games" in response.message
    assert [o.champion_id for o in response.options][:2] == ["mid_often", "mid_once"]
    assert response.options[1].estimated_role is None


def test_without_evidence_a_ban_targets_the_users_open_roles():
    history = make_history()
    add_champion(history, "top_often", ["Top"] * 7)
    add_champion(history, "mid_once", ["Mid"])
    gone = [
        action("pick", "team_b", "b0", role="Top"),
        *(action("ban", "team_b", f"x{i}") for i in range(5)),
    ]
    locked = CompletedGame(
        game_number=1,
        winner="team_a",
        actions=[action("pick", "team_a", f"b{i}") for i in range(1, 5)]
        + [action("pick", "team_b", f"{c}{i}") for c in "ay" for i in range(5)],
    )

    response = engine.choose_action(
        request(kind="ban", actions=gone, completed=[locked]), history
    )

    assert response.status == "limited"
    assert response.choice.champion_id == "mid_once"
    assert response.choice.estimated_role is None
    assert response.choice.reasons == [
        "No recorded games support this ban. It is a guess."
    ]


def test_rejects_only_when_no_champion_is_left():
    history = make_history()
    history.names = {"a0": "a0", "z": "z"}

    last = engine.choose_action(
        request(actions=[action("ban", "team_b", "a0")]), history
    )
    history.names = {"a0": "a0"}
    none = engine.choose_action(
        request(actions=[action("ban", "team_b", "a0")]), history
    )

    assert last.choice.champion_id == "z"
    assert none.status == "rejected"
    assert none.message == "No legal champion was found."


def test_games_without_a_draft_are_not_counted():
    history = without_drafts(make_history(40), 37)

    response = engine.choose_action(request(), history)

    assert response.status == "limited"
    assert response.message.startswith("Only 3 games")
    reasons = " ".join(response.choice.reasons)
    assert "in 3 of 3 recent games." in reasons
    assert "in 3 of 3 recent games overall." in reasons


def test_older_drafts_count_when_the_latest_games_have_none():
    history = without_drafts(make_history(60), 45)
    assert engine.build_context(history.games, "A", "B").team.games == 15


def test_a_game_without_a_draft_still_shows_the_lineup():
    history = without_drafts(make_history(), 1)
    history.games[-1].players = [
        ("A", "A-New", role, champion) if role == "Top" and team == "A" else row
        for row in history.games[-1].players
        for team, _, role, champion in [row]
    ]

    context = engine.build_context(history.games, "A", "B")

    assert context.team.comfort["Top"] == ({"a0": 1}, 1)


def drop_first_ban(games):
    games[0].actions.pop(0)


def drop_game_two(games):
    del games[1]


def repeat_a_champion(games):
    games[1].actions[-1] = games[0].actions[-1]


def earlier_games(count):
    """Full drafts with champions nobody else uses: p0... picked, q0... banned."""
    return [
        CompletedGame(
            game_number=n + 1,
            winner="team_a",
            actions=[
                action(kind, team, f"{prefix}{n * 10 + offset + i}")
                for team, offset in (("team_a", 0), ("team_b", 5))
                for kind, prefix in (("ban", "q"), ("pick", "p"))
                for i in range(5)
            ],
        )
        for n in range(count)
    ]


@pytest.mark.parametrize("change", [drop_first_ban, drop_game_two, repeat_a_champion])
@pytest.mark.parametrize("kind", ["pick", "ban"])
def test_gaps_in_earlier_games_do_not_block_a_move(change, kind):
    games = earlier_games(3)
    change(games)
    games[0].actions.append(action("pick", "team_b", "a0"))
    body = request(kind=kind, completed=games)
    body.draft.game_number = 4

    response = engine.choose_action(body, make_history())

    assert response.status == "ok"
    assert "a0" not in ids(response)


def test_match_length_does_not_block_a_move():
    body = request(completed=earlier_games(3))
    body.series.best_of = 3

    assert engine.choose_action(body, make_history()).status == "ok"


def test_earlier_bans_lock_nothing():
    games = earlier_games(1)
    games[0].actions.append(action("ban", "team_b", "a0"))

    assert "a0" in ids(engine.choose_action(request(completed=games), make_history()))


@pytest.mark.parametrize(
    ("actions", "message"),
    [
        ([action("pick", "team_b", "p0")], "picked in an earlier game"),
        (
            [action("ban", "team_b", "a0"), action("pick", "team_b", "a0")],
            "contains illegal actions",
        ),
        (
            [action("pick", "team_b", f"{c}{i}") for c in "xy" for i in range(3)],
            "contains illegal actions",
        ),
        (
            [action("pick", "team_a", f"a{i}") for i in range(5)],
            "cannot have more than five picks",
        ),
    ],
)
def test_an_illegal_current_draft_is_still_rejected(actions, message):
    response = engine.choose_action(
        request(actions=actions, completed=earlier_games(1)), make_history()
    )

    assert response.status == "rejected"
    assert response.choice is None
    assert message in response.message


def test_a_finished_draft_is_rejected():
    history = make_history()
    add_champion(history, "spare", [])

    response = engine.choose_action(request(actions=full_game().actions), history)

    assert response.status == "rejected"
    assert "already complete" in response.message


DRAFT_ORDER = (
    ("ban", "BRBRBR"),
    ("pick", "BRRBBR"),
    ("ban", "RBRB"),
    ("pick", "RBBR"),
)


def play_draft(history, completed=(), seed=0):
    """Play all 20 moves; the coach's are random. Every answer of the rival is checked."""
    rng = random.Random(seed)
    locked = {a.champion_id for g in completed for a in g.actions if a.kind == "pick"}
    moves, answers = [], []
    for kind, sides in DRAFT_ORDER:
        for side in sides:
            legal = history.names.keys() - locked - {a.champion_id for a in moves}
            if side == "R":
                moves.append(action(kind, "team_b", rng.choice(sorted(legal))))
                continue
            response = engine.choose_action(
                request(kind=kind, actions=moves, completed=completed, seed=seed),
                history,
            )
            assert response.status in ("ok", "limited"), response.message
            assert response.choice.champion_id in legal
            assert response.choice.reasons
            answers.append(response)
            moves.append(action(kind, "team_a", response.choice.champion_id))
    # The planner's own rules agree that the whole draft is legal.
    validate_snapshot(
        request(completed=completed).series,
        PlannerSnapshot(
            completed_games=[],
            draft=DraftState(game_number=1, actions=moves),
        ),
    )
    assert len(moves) == 20
    return answers


@pytest.mark.parametrize("seed", range(5))
@pytest.mark.parametrize("games", [0, 1, 3, 12])
def test_the_rival_finishes_a_draft_with_any_amount_of_history(games, seed):
    # The 20 champions are just enough for one draft: the last move has no choice.
    history = make_history(games)

    answers = play_draft(history, seed=seed)

    assert len(answers) == 10
    if games < engine.MIN_GAMES:
        assert {answer.status for answer in answers} == {"limited"}


@pytest.mark.parametrize("seed", range(5))
def test_the_rival_finishes_game_five_of_a_fearless_match(seed):
    history = make_history()
    completed = earlier_games(4)
    for prefix in "pq":
        for i in range(40):
            history.names[f"{prefix}{i}"] = f"{prefix}{i}"

    play_draft(history, completed, seed)


@pytest.mark.parametrize("seed", range(5))
def test_the_rival_finishes_a_draft_when_all_usual_champions_are_gone(seed):
    history = make_history()
    for i in range(20):
        add_champion(history, f"z{i}", [ROLES[i % 5]] if i < 10 else [])
    for name in [c for c in history.names if c[0] in "xy"]:
        del history.names[name]

    answers = play_draft(history, [full_game()], seed)

    assert {answer.status for answer in answers} == {"limited"}
    assert all("guess" in answer.choice.reasons[0] for answer in answers)


def test_later_games_are_not_used_as_evidence():
    history = make_history()
    body = request()
    body.before_game_id = "g05"

    response = engine.choose_action(body, history)

    assert response.status == "limited"
    assert "Only 5 games" in response.message
    reasons = " ".join(response.choice.reasons)
    assert "of 5 recent games." in reasons
    assert "of 5 games." in reasons
    assert "of 5 recent games overall." in reasons
    assert "12" not in reasons


def test_later_games_change_neither_roles_nor_bans():
    history = make_history()
    first_games = make_history(4)

    for kind in ("pick", "ban"):
        body = request(kind=kind)
        body.before_game_id = "g04"
        assert engine.choose_action(body, history) == engine.choose_action(
            request(kind=kind), first_games
        )


def test_earlier_games_of_the_same_match_are_used():
    history = make_history()
    for game in history.games[-3:]:
        game.series_id = "same"
    body = request()
    body.before_game_id = "g11"

    response = engine.choose_action(body, history)

    assert any("11 of 11 recent games." in r for r in response.choice.reasons)


def test_the_first_recorded_game_still_gets_a_move():
    body = request()
    body.before_game_id = "g00"

    response = engine.choose_action(body, make_history())

    assert response.status == "limited"
    assert response.choice is not None


@pytest.mark.parametrize("game_id", [None, "", "not-in-the-history"])
def test_without_a_known_game_all_games_are_used(game_id):
    body = request()
    body.before_game_id = game_id

    assert engine.choose_action(body, make_history()) == engine.choose_action(
        request(), make_history()
    )


def test_the_history_is_summarized_once_per_move(monkeypatch):
    calls = []
    build_context = engine.build_context
    monkeypatch.setattr(
        engine,
        "build_context",
        lambda *args: calls.append(args) or build_context(*args),
    )

    engine.choose_action(request(completed=[full_game()]), make_history())

    assert len(calls) == 1
