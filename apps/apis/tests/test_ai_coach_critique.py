"""Tests for the AI Rival Coach critique service.

Synthetic teams, players and champions only: no GRID data, no database, no Groq.
"""

import json

import pytest

from api.schemas.ai_coach import CritiquePick, CritiqueRequest
from api.schemas.planner import ChampionCatalogItem, ChampionCatalogResponse
from api.schemas.pools import TeamPools
from api.schemas.scouting import (
    ChampionObservation,
    FearlessFallbackAnalysis,
    RecentChanges,
    ScoutingConfidence,
    ScoutingCoverage,
    ScoutingReport,
    ScoutingReportFilters,
    ScoutingSampleCounts,
)
from api.services.ai_coach_critique import (
    _UNSUPPORTED,
    FACTS_ONLY_NOTE,
    INSUFFICIENT_DATA_MESSAGE,
    KEY_MESSAGE,
    PLAIN_FACTS_NOTE,
    RATE_LIMIT_MESSAGE,
    TIMEOUT_MESSAGE,
    UNAVAILABLE_MESSAGE,
    UNSUPPORTED_MESSAGE,
    build_facts,
    build_messages,
    critique,
    critique_draft,
)
from api.services.grid_database import GridDatabaseError
from api.services.llm import (
    LLMKeyError,
    LLMRateLimitError,
    LLMTimeoutError,
    LLMUnavailableError,
)

ROLES = ["Top", "Jungle", "Mid", "Bot", "Support"]


# --- Synthetic data builders ---------------------------------------------------


def _player(player_id, role, champion_ids, *, games=20, confidence="medium"):
    return {
        "player_id": player_id,
        "name": player_id.upper(),
        "role": role,
        "games": games,
        "kda": 3.0,
        "kill_participation": None,
        "gold_per_minute": None,
        "gold_diff_at_15": None,
        "cs_lead_at_15_rate": None,
        "first_blood_rate": None,
        "confidence": confidence,
        "champions": [
            {
                "champion_id": champion_id,
                "name": f"Champ {champion_id.upper()}",
                "games": 5,
                "wins": 3,
                "last_played": "2026-01-01",
            }
            for champion_id in champion_ids
        ],
    }


def _pools(mid_pool=("x",)):
    """Coach team where every player has their pick in pool, except mid by default."""
    return TeamPools.model_validate(
        {
            "team_id": "coach",
            "name": "Alpha",
            "lineup_date": "2026-01-02",
            "players": [
                _player("top", "Top", ["a"]),
                _player("jg", "Jungle", ["b"]),
                _player("mid", "Mid", list(mid_pool)),
                _player("bot", "Bot", ["d"]),
                _player("sup", "Support", ["e"]),
            ],
        }
    )


def _observation(champion_id, count, *, denominator=10, confidence="low"):
    return ChampionObservation(
        champion_id=champion_id,
        champion_name=f"Champ {champion_id.upper()}",
        count=count,
        denominator=denominator,
        rate=count / denominator,
        sample_size=denominator,
        confidence=confidence,
    )


def _report(picks=None, *, tier="low", sample_size=10):
    return ScoutingReport(
        status="available",
        team_id="opponent",
        team_name="Beta",
        filters=ScoutingReportFilters(),
        picks=picks
        if picks is not None
        else [_observation("h", 8), _observation("z", 6)],
        bans=[],
        samples=ScoutingSampleCounts(
            team_games_considered=sample_size,
            filter_matched_team_games=sample_size,
            pick_denominator=sample_size,
            ban_denominator=sample_size,
        ),
        coverage=ScoutingCoverage(
            indexed_series=1,
            series_with_valid_sessions=1,
            unavailable_series=0,
            partial_series=0,
            complete_draft_games=sample_size,
            partial_draft_games=0,
            missing_draft_games=0,
            games_without_dates=0,
            games_without_side=0,
            games_without_pre_game_score=0,
        ),
        pick_confidence=ScoutingConfidence(
            tier=tier, sample_size=sample_size, methodology="test"
        ),
        ban_confidence=ScoutingConfidence(
            tier=tier, sample_size=sample_size, methodology="test"
        ),
        recent_changes=RecentChanges(
            status="unavailable", recent_games=0, previous_games=0
        ),
        fearless_fallback=FearlessFallbackAnalysis(message="test"),
    )


def _request(*, coach_bans=("z",), fearless_locked=()):
    return CritiqueRequest(
        game_id="g1",
        game_number=3,
        coach_team_id="coach",
        opponent_team_id="opponent",
        coach_picks=[
            CritiquePick(champion_id=c, role=r) for c, r in zip("abcde", ROLES)
        ],
        coach_bans=list(coach_bans),
        opponent_picks=[
            CritiquePick(champion_id=c, role=r) for c, r in zip("fghij", ROLES)
        ],
        fearless_locked=list(fearless_locked),
    )


def _fake_llm(*replies):
    """An llm() stand-in that returns the given replies in order and records each call."""
    calls = []

    def llm(messages, **kwargs):
        calls.append({"messages": messages, **kwargs})
        reply = replies[min(len(calls), len(replies)) - 1]
        if isinstance(reply, Exception):
            raise reply
        return reply

    llm.calls = calls
    return llm


def _reply(strengths=(), problems=(), takeaway="Fix the mid pick."):
    return json.dumps(
        {
            "strengths": [{"point": p, "fact_ids": ids} for p, ids in strengths],
            "problems": [{"point": p, "fact_ids": ids} for p, ids in problems],
            "takeaway": takeaway,
        }
    )


def _no_llm(messages, **kwargs):
    raise AssertionError("the LLM should not be called")


# --- build_facts -----------------------------------------------------------------


def test_build_facts_numbers_each_fact_type_in_order():
    facts = build_facts(_request(), _pools(), _report())

    assert [fact.id for fact in facts] == [f"F{n}" for n in range(1, 9)]
    statements = [fact.statement for fact in facts]
    assert statements[0] == "TOP has played Champ A in 5 of 20 recorded games."
    assert statements[2] == "c (Mid) is not in MID's recorded pool of 20 games."
    assert statements[5] == "The opponent picks Champ H in 8 of 10 games."
    assert (
        statements[6]
        == "You banned Champ Z, which the opponent picks in 6 of 10 games."
    )
    assert statements[7] == (
        "MID has more recorded games on Champ X (5 of 20) than on c (0 of 20), "
        "and Champ X was left open: never banned, picked or locked."
    )


def test_build_facts_skips_coach_pick_when_role_has_no_player():
    pools = _pools()
    pools_without_mid = pools.model_copy(
        update={"players": [player for player in pools.players if player.role != "Mid"]}
    )

    facts = build_facts(_request(), pools_without_mid, _report())

    assert [fact.id for fact in facts] == [f"F{n}" for n in range(1, 7)]
    assert not any("Mid" in fact.statement for fact in facts)


def test_build_facts_falls_back_to_champion_id_when_name_is_unknown():
    facts = build_facts(_request(), _pools(), _report(picks=[]))

    assert facts[2].statement == "c (Mid) is not in MID's recorded pool of 20 games."


def test_build_facts_copies_sample_size_and_confidence_from_the_data():
    facts = build_facts(_request(), _pools(), _report())

    assert (facts[0].sample_size, facts[0].confidence) == (20, "medium")
    assert (facts[5].sample_size, facts[5].confidence) == (10, "low")


def test_build_facts_without_pools_uses_scouting_facts_only():
    facts = build_facts(_request(), None, _report())

    assert [fact.statement for fact in facts] == [
        "The opponent picks Champ H in 8 of 10 games.",
        "You banned Champ Z, which the opponent picks in 6 of 10 games.",
    ]


def test_build_facts_skips_champions_the_opponent_never_picks():
    facts = build_facts(_request(), None, _report(picks=[_observation("h", 0)]))

    assert facts == []


# --- build_messages ----------------------------------------------------------------


def test_build_messages_lists_facts_with_sample_and_confidence():
    facts = build_facts(_request(), None, _report())
    system, user = build_messages(facts)

    assert system["role"] == "system"
    assert "Use ONLY the numbered facts" in system["content"]
    assert "Never suggest a counter" in system["content"]
    assert "F1 (bad): The opponent picks Champ H in 8 of 10 games." in user["content"]
    assert "(sample: 10 games, confidence: low)" in user["content"]


# --- critique: data checks ---------------------------------------------------------


def test_insufficient_opponent_data_skips_the_llm():
    result = critique(
        _request(), _pools(), _report(tier="insufficient_data"), llm=_no_llm
    )

    assert result.status == "insufficient_data"
    assert result.message == INSUFFICIENT_DATA_MESSAGE


def test_no_facts_skips_the_llm():
    result = critique(_request(coach_bans=()), None, _report(picks=[]), llm=_no_llm)

    assert result.status == "insufficient_data"


# --- critique: LLM replies ---------------------------------------------------------


def test_points_get_real_evidence_and_unknown_fact_ids_are_dropped():
    llm = _fake_llm(
        _reply(
            strengths=[("Good ban on Z", ["F7"])],
            problems=[("Mid is off-pool", ["F3"]), ("Invented claim", ["F99"])],
        )
    )

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.status == "ok"
    assert [item.point for item in result.strengths] == ["Good ban on Z"]
    assert [item.point for item in result.problems] == ["Mid is off-pool"]
    assert result.problems[0].evidence == [
        "c (Mid) is not in MID's recorded pool of 20 games."
    ]
    assert result.takeaway == "Fix the mid pick."


def test_repeated_fact_ids_give_evidence_once():
    statement = "c (Mid) is not in MID's recorded pool of 20 games."
    llm = _fake_llm(_reply(problems=[("Mid is off-pool", ["F3", "F3"])]))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.problems[0].evidence == [statement]


def test_point_citing_valid_and_unknown_facts_keeps_only_valid_evidence():
    llm = _fake_llm(_reply(problems=[("Mid is off-pool", ["F99", "F3"])]))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.problems[0].evidence == [
        "c (Mid) is not in MID's recorded pool of 20 games."
    ]


def test_point_confidence_is_the_weakest_cited_fact():
    llm = _fake_llm(_reply(problems=[("Mid vs H", ["F3", "F6"])]))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.problems[0].confidence == "low"  # F3 is medium, F6 is low


def test_critique_asks_with_medium_reasoning_effort():
    llm = _fake_llm(_reply(problems=[("Mid is off-pool", ["F3"])]))

    critique(_request(), _pools(), _report(), llm=llm)

    assert llm.calls[0]["reasoning_effort"] == "medium"


def test_fearless_locked_comfort_pick_becomes_a_fact():
    facts = build_facts(_request(fearless_locked=("h",)), _pools(), _report())

    fact = facts[7]
    assert fact.id == "F8"
    assert fact.statement == (
        "Champ H, which the opponent picks in 8 of 10 games, is locked by Fearless this game."
    )
    assert (fact.sample_size, fact.confidence) == (10, "low")


def test_fearless_locked_champion_the_opponent_never_picks_adds_no_fact():
    unlocked = build_facts(_request(), _pools(), _report())
    locked = build_facts(_request(fearless_locked=("a", "q")), _pools(), _report())

    assert locked == unlocked


def test_fearless_fact_reaches_the_llm_prompt():
    llm = _fake_llm(_reply(strengths=[("Their comfort pick is gone", ["F8"])]))

    result = critique(_request(fearless_locked=("h",)), _pools(), _report(), llm=llm)

    assert "is locked by Fearless this game." in llm.calls[0]["messages"][1]["content"]
    assert result.strengths[0].evidence == [
        "Champ H, which the opponent picks in 8 of 10 games, is locked by Fearless this game."
    ]


def test_reply_wrapped_in_a_code_fence_is_accepted():
    fenced = "```json\n" + _reply(problems=[("Mid is off-pool", ["F3"])]) + "\n```"

    result = critique(_request(), _pools(), _report(), llm=_fake_llm(fenced))

    assert result.status == "ok"


def test_invalid_json_is_retried_once_then_succeeds():
    llm = _fake_llm("not json", _reply(problems=[("Mid is off-pool", ["F3"])]))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.status == "ok"
    assert len(llm.calls) == 2


def test_invalid_json_twice_is_unavailable():
    llm = _fake_llm("not json", "still not json")

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.status == "unavailable"
    assert result.message == f"{UNAVAILABLE_MESSAGE} {FACTS_ONLY_NOTE}"
    assert len(llm.calls) == 2


@pytest.mark.parametrize(
    ("error", "message"),
    [
        (LLMKeyError, KEY_MESSAGE),
        (LLMRateLimitError, RATE_LIMIT_MESSAGE),
        (LLMTimeoutError, TIMEOUT_MESSAGE),
        (LLMUnavailableError, UNAVAILABLE_MESSAGE),
    ],
)
def test_llm_failure_shows_its_message_and_the_facts_without_asking_again(
    error, message
):
    llm = _fake_llm(error("https://llm.example refused key made-up-key"))

    result = critique(_request(), _pools(), _report(), llm=llm, note="A note.")

    assert result.status == "unavailable"
    assert result.message == f"{message} {FACTS_ONLY_NOTE} A note."
    assert "made-up-key" not in result.model_dump_json()
    assert len(llm.calls) == 1
    assert [item.point for item in result.strengths] == [
        "Champ A is a regular pick for TOP.",
        "Champ B is a regular pick for JG.",
        "Champ D is a regular pick for BOT.",
        "Champ E is a regular pick for SUP.",
        "You banned Champ Z, a regular pick for the opponent.",
    ]
    assert [item.point for item in result.problems] == [
        "c is outside MID's recorded pool.",
        "The opponent got Champ H, a regular pick for them.",
        "MID has more games on Champ X than on c.",
    ]
    assert result.problems[1].evidence == [
        "The opponent picks Champ H in 8 of 10 games."
    ]
    assert result.takeaway is None


def test_usage_limit_on_the_second_request_is_not_retried():
    llm = _fake_llm("not json", LLMRateLimitError("limit"))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.message.startswith(RATE_LIMIT_MESSAGE)
    assert len(llm.calls) == 2


def test_rarely_played_champions_are_not_called_good_or_bad_without_the_llm():
    report = _report(picks=[_observation("h", 1)])
    llm = _fake_llm(LLMTimeoutError("slow"))

    result = critique(_request(), None, report, llm=llm)

    assert (result.strengths, result.problems) == ([], [])
    assert result.message == TIMEOUT_MESSAGE


def test_only_unknown_fact_ids_is_unavailable():
    llm = _fake_llm(_reply(problems=[("Invented claim", ["F99"])]))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.status == "unavailable"
    assert result.message == f"{UNSUPPORTED_MESSAGE} {FACTS_ONLY_NOTE}"
    assert result.problems
    assert len(llm.calls) == 1  # the format was right, so asking again is not worth it


# --- new facts ---------------------------------------------------------------------


def _statements(request, pools, report, text):
    return [
        fact.statement
        for fact in build_facts(request, pools, report)
        if text in fact.statement
    ]


def test_most_picked_open_champions_become_facts_strongest_first():
    picks = [_observation(c, n) for c, n in [("q", 3), ("r", 7), ("s", 4), ("t", 5)]]

    found = _statements(_request(), None, _report(picks), "left open")

    assert found == [
        f"The opponent picks Champ {c} in {n} of 10 games, and it was left open: "
        "never banned, picked or locked."
        for c, n in [("R", 7), ("T", 5), ("S", 4)]
    ]


@pytest.mark.parametrize(
    "change",
    [
        {"coach_bans": ["q"]},
        {"opponent_bans": ["q"]},
        {"fearless_locked": ["q"]},
        {"coach_picks": [CritiquePick(champion_id=c, role=r) for c, r in zip("abqde", ROLES)]},
        {"opponent_picks": [CritiquePick(champion_id="q", role=r) for r in ROLES]},
    ],
    ids=lambda change: next(iter(change)),
)
def test_used_champions_are_never_called_left_open(change):
    """q is the opponent's top pick and the Mid player's most-played champion."""
    pools = _pools(mid_pool=("q",))
    report = _report([_observation("q", 9)])

    assert len(_statements(_request(), pools, report, "left open")) == 2
    request = _request().model_copy(update=change)
    assert _statements(request, pools, report, "left open") == []


def test_rarely_picked_champion_is_not_called_left_open():
    report = _report([_observation("q", 2)])

    assert _statements(_request(), None, report, "left open") == []


def test_better_pick_needs_more_games_than_the_champion_that_was_picked():
    pools = _pools(mid_pool=("c", "x"))  # 5 games each

    assert _statements(_request(), pools, _report(), "more recorded games") == []


def test_long_fearless_lists_keep_the_most_picked_champions():
    picks = [_observation(c, n) for c, n in [("q", 3), ("r", 7), ("s", 4), ("t", 5)]]
    request = _request(fearless_locked=("q", "r", "s", "t"))

    found = _statements(request, None, _report(picks), "locked by Fearless")

    assert [statement.split(",")[0] for statement in found] == [
        "Champ R",
        "Champ T",
        "Champ S",
    ]


def test_facts_are_marked_good_bad_or_neutral():
    report = _report([_observation("h", 8), _observation("g", 1), _observation("z", 6)])

    facts = build_facts(_request(), _pools(), report)

    sides = {fact.statement.split(" in ")[0]: fact.side for fact in facts}
    assert sides["TOP has played Champ A"] == "good"
    assert sides["c (Mid) is not"] == "bad"
    assert sides["The opponent picks Champ H"] == "bad"
    assert sides["The opponent picks Champ G"] == "neutral"
    assert sides["You banned Champ Z, which the opponent picks"] == "good"


# --- champion names ----------------------------------------------------------------


def test_catalog_names_a_champion_neither_team_has_on_record():
    facts = build_facts(_request(), _pools(), _report(), {"c": "Champ C"})

    assert facts[2].statement.startswith("Champ C (Mid) is not in MID's")


# --- checking the LLM's sentences --------------------------------------------------

CATALOG = {
    "kaisa": "Kai'Sa",
    "ahri": "Ahri",
    "jarvan": "Jarvan IV",
    "syndra": "Syndra",
    "lee": "Lee Sin",
    "ksante": "K'Sante",
    "missf": "Miss Fortune",
    "vi": "Vi",
    "zed": "Zed",
}


def _named_draft():
    """A draft with real champion names: F1-F5 pools, then the opponent's champions.

    F1 Top K'Sante 5/20 (good), F2 Jungle Vi 1/20 (neutral), F3 Mid Ahri off-pool (bad),
    F4 Bot Kai'Sa 5/20 (good), F5 opponent got Jarvan IV 8/13 (bad),
    F6 banned Lee Sin 6/13 (good), F7 Miss Fortune open 5/13 (bad),
    F8 Mid has Syndra 5/20 open (bad).
    """
    pools = _pools().model_dump()
    players = pools["players"][:4]
    for player, name, champion_id in zip(
        players,
        ["Rookie7", "Ember", "Haru", "Quill"],
        ["ksante", "vi", "syndra", "kaisa"],
    ):
        player["name"] = name
        player["champions"][0].update(champion_id=champion_id, name=CATALOG[champion_id])
    players[1]["champions"][0]["games"] = 1
    pools["players"] = players
    picks = ["ksante", "vi", "ahri", "kaisa", "e"]
    request = CritiqueRequest(
        game_id="g1",
        game_number=3,
        coach_team_id="coach",
        opponent_team_id="opponent",
        coach_picks=[CritiquePick(champion_id=c, role=r) for c, r in zip(picks, ROLES)],
        coach_bans=["lee"],
        opponent_picks=[
            CritiquePick(champion_id=c, role=r)
            for c, r in zip(["jarvan", "g", "h", "i", "j"], ROLES)
        ],
    )
    report = _report(
        [
            _observation(c, n, denominator=13)
            for c, n in [("jarvan", 8), ("lee", 6), ("missf", 5)]
        ],
        sample_size=13,
    )
    return request, TeamPools.model_validate(pools), report


def _critique_named(reply, **options):
    return critique(*_named_draft(), llm=_fake_llm(reply), catalog=CATALOG, **options)


def _first_free_headline(fact_ids, side, shown):
    """The short version of the first cited fact that can still be shown, if any."""
    facts = {fact.id: fact for fact in build_facts(*_named_draft(), CATALOG)}
    allowed = [facts[i] for i in fact_ids if facts[i].side in (side, "neutral")]
    return [fact.headline for fact in allowed if fact.id not in shown][:1]


@pytest.mark.parametrize(
    ("point", "fact_ids"),
    [
        # numbers
        ("They pick Jarvan IV in 11 of 13 games.", ["F5"]),
        ("They pick Jarvan IV in 87% of games.", ["F5"]),
        ("They pick Jarvan IV in eleven games.", ["F5"]),
        ("They pick Jarvan IV in half of their games.", ["F5"]),
        ("They pick Jarvan IV in every game.", ["F5"]),
        ("They pick Jarvan IV in 5 of 13 games.", ["F5", "F7"]),  # Miss Fortune's
        ("Haru has 5 of 20 games on Ahri.", ["F3", "F8"]),  # Syndra's
        ("They pick Miss Fortune in 13 of 5 games.", ["F7"]),
        # champions and players
        ("Ban Zed next time.", ["F5"]),
        ("They pick Miss Fortune a lot.", ["F5"]),  # real, but not in the cited fact
        ("Leaving MissFortune open was a mistake.", ["F5"]),
        ("Quill needs a better pick than Ahri.", ["F3"]),
        ("Move Ahri away from Faker.", ["F3"]),
        ("Faker has no games on Ahri.", ["F3"]),
        ("Faker would punish Ahri.", ["F3"]),
        # comfort
        ("Ahri is a comfort pick for Haru.", ["F3"]),
        ("Haru is experienced on Ahri.", ["F3"]),
        ("Ahri is one of Haru's strongest picks.", ["F3"]),
        ("Haru has plenty of games on Ahri.", ["F3"]),
        ("Vi is off-pool for Ember.", ["F2"]),
        # things the facts never say
        ("Jarvan IV gives them strong engage.", ["F5"]),
        ("Miss Fortune scales well into late game.", ["F7"]),
        ("Jarvan IV pokes your team down.", ["F5"]),
        ("They win with Jarvan IV.", ["F5"]),
        ("Syndra was open at that moment.", ["F8"]),
        # the wrong side
        ("Kai'Sa is in Quill's pool.", ["F4"]),
    ],
)
def test_invented_problems_are_never_shown(point, fact_ids):
    result = _critique_named(
        _reply(
            problems=[(point, fact_ids), ("Haru is off-pool.", ["F3"])], takeaway=point
        )
    )

    plain = _first_free_headline(fact_ids, "bad", shown=["F3"])
    assert [item.point for item in result.problems] == [*plain, "Haru is off-pool."]
    assert point not in result.model_dump_json()


@pytest.mark.parametrize(
    ("point", "fact_ids"),
    [
        ("Ahri is a good pick for Haru.", ["F3"]),
        ("Letting Jarvan IV through was fine.", ["F5"]),
        ("Vi is a comfort pick for Ember.", ["F2"]),
        ("Quill has never played Kai'Sa.", ["F4"]),
        ("Rookie7 has 7 games on K'Sante.", ["F1"]),  # a number in a name is no number
    ],
)
def test_invented_strengths_are_never_shown(point, fact_ids):
    result = _critique_named(
        _reply(
            strengths=[(point, fact_ids), ("Good Lee Sin ban.", ["F6"])], takeaway=point
        )
    )

    plain = _first_free_headline(fact_ids, "good", shown=["F6"])
    assert [item.point for item in result.strengths] == [*plain, "Good Lee Sin ban."]
    assert point not in result.model_dump_json()


def test_failed_wording_becomes_the_plain_fact_with_its_evidence_and_confidence():
    """The facts are true here, only the advice is not something we can check."""
    reply = _reply(
        problems=[
            (
                "Miss Fortune was left open; consider banning her or drafting a counter.",
                ["F7"],
            ),
            ("Jarvan IV gave them early-game control.", ["F5"]),
            ("Haru is off-pool.", ["F3"]),
        ],
        takeaway="Give Haru Syndra.",
    )

    result = _critique_named(reply)

    assert [item.point for item in result.problems] == [
        "You left Miss Fortune open, a regular pick for the opponent.",
        "The opponent got Jarvan IV, a regular pick for them.",
        "Haru is off-pool.",
    ]
    assert result.problems[0].evidence == [
        "The opponent picks Miss Fortune in 5 of 13 games, and it was left open: "
        "never banned, picked or locked."
    ]
    assert result.problems[0].confidence == "low"
    assert result.message == PLAIN_FACTS_NOTE
    assert "counter" not in result.model_dump_json()
    assert "early-game" not in result.model_dump_json()


def test_failed_wording_on_a_neutral_fact_shows_its_numbers():
    reply = _reply(
        strengths=[
            ("Vi is a comfort pick for Ember.", ["F2"]),
            ("Good Lee Sin ban.", ["F6"]),
        ]
    )

    result = _critique_named(reply)

    assert result.strengths[0].point == "Ember has played Vi in 1 of 20 recorded games."


def test_neutral_facts_never_say_regular_pick():
    report = _report([_observation(c, 1) for c in "ghz"])
    pools = _pools().model_dump()
    pools["players"][0]["champions"][0]["games"] = 1
    request = _request(fearless_locked=("h",))

    facts = build_facts(request, TeamPools.model_validate(pools), report)

    neutral = [fact for fact in facts if fact.side == "neutral"]
    assert len(neutral) == 5  # a player's pick, two rival picks, a ban and a lock
    assert all(fact.headline == fact.statement for fact in neutral)


def test_the_same_plain_fact_is_shown_once():
    failed = "Draft a counter."
    reply = _reply(
        problems=[
            (failed, ["F5", "F5"]),
            (failed, ["F5", "F7"]),  # F5 is taken, so this one shows F7
            (failed, ["F7", "F5"]),  # both are taken
            (failed, ["F3"]),  # already behind the next point
            ("Haru is off-pool.", ["F3"]),
        ]
    )

    result = _critique_named(reply)

    assert [item.point for item in result.problems] == [
        "The opponent got Jarvan IV, a regular pick for them.",
        "You left Miss Fortune open, a regular pick for the opponent.",
        "Haru is off-pool.",
    ]


def test_strengths_only_gets_the_surest_bad_facts():
    reply = _reply(
        strengths=[("Good Lee Sin ban.", ["F6"])], takeaway="Ban Lee Sin again."
    )

    result = _critique_named(reply)

    # Haru's facts have medium confidence and the opponent's low.
    assert [(item.point, item.confidence) for item in result.problems] == [
        ("Ahri is outside Haru's recorded pool.", "medium"),
        ("Haru has more games on Syndra than on Ahri.", "medium"),
        ("The opponent got Jarvan IV, a regular pick for them.", "low"),
    ]
    assert result.takeaway == "Ban Lee Sin again."
    assert result.message == PLAIN_FACTS_NOTE


def test_strengths_only_stays_that_way_without_bad_facts():
    pools = _pools(mid_pool=("c",))
    report = _report([_observation("z", 6)])
    llm = _fake_llm(_reply(strengths=[("Good ban on Z", ["F6"])], takeaway=None))

    result = critique(_request(), pools, report, llm=llm)

    assert result.problems == []
    assert result.takeaway == "Main strength: Good ban on Z"


def test_no_note_when_every_line_is_from_the_llm():
    reply = _reply(problems=[("Haru is off-pool.", ["F3"])], takeaway="Help Haru.")

    assert _critique_named(reply).message is None
    assert _critique_named(reply, note="Few games.").message == "Few games."


def test_plain_facts_note_comes_after_the_few_games_note():
    reply = _reply(problems=[("Haru is off-pool.", ["F3"])], takeaway=None)

    result = _critique_named(reply, note="Few games.")

    assert result.message == f"Few games. {PLAIN_FACTS_NOTE}"


def test_no_supported_point_at_all_is_unavailable():
    reply = _reply(
        strengths=[("Lee Sin counters them.", ["F6"])],
        problems=[("Zed wins 87% of games.", ["F5"]), ("Draft a counter.", ["F7"])],
        takeaway="Haru is off-pool.",
    )

    result = _critique_named(reply)

    assert result.status == "unavailable"
    assert result.message == f"{UNSUPPORTED_MESSAGE} {FACTS_ONLY_NOTE}"
    assert result.takeaway is None
    shown = result.model_dump_json()
    assert not any(word in shown for word in ("counter", "Zed", "87"))


@pytest.mark.parametrize(
    ("point", "fact_ids"),
    [
        ("They pick Jarvan IV in 8 of 13 games.", ["F5"]),
        ("They pick Jarvan IV in 8/13 games, so ban it.", ["F5"]),
        ("They pick Jarvan in about 62% of games (F5).", ["F5"]),
        ("They pick Jarvan IV in 61.5 percent of their games.", ["F5"]),
        ("They pick Jarvan IV in 62\u202f% of games.", ["F5"]),
        ("They pick Jarvan IV in eight of thirteen games.", ["F5"]),
        ("They pick Jarvan IV in more than half of their games.", ["F5"]),
        ("Jarvan IV is one of their comfort picks, so ban him.", ["F5"]),
        ("Ahri isn't a comfort pick for Haru.", ["F3"]),
        ("Swap Ahri for a comfort pick next time.", ["F3"]),
        ("Haru has no recorded games on Ahri.", ["F3"]),
        ("Haru is off\u2011pool on Ahri; Syndra (5 of 20 games) was open.", ["F3", "F8"]),
        ("Next time, give Haru Syndra instead of Ahri.", ["F8"]),
        ("Haru\u2019s most-played open champion was Syndra: 25% of games.", ["F8"]),
        ("Miss Fortune was left open. The opponent picks her often.", ["F7"]),
        ("Ban MissFortune: twenty-five percent is Syndra's share.", ["F7", "F8"]),
        ("Your Mid has no games on Ahri.", ["F3"]),
        ("The Opponent's Jarvan IV got through.", ["F5"]),
    ],
)
def test_true_problems_survive(point, fact_ids):
    result = _critique_named(_reply(problems=[(point, fact_ids)]))

    assert result.status == "ok"
    assert [item.point for item in result.problems] == [point.replace(" (F5)", "")]


@pytest.mark.parametrize("name", ["Kai'Sa", "KaiSa", "Kaisa", "Kai\u2019Sa", "kai'sa"])
def test_true_strengths_survive_in_every_name_spelling(name):
    point = f"{name} is a comfort pick for Quill, with 5 of 20 games."

    result = _critique_named(_reply(strengths=[(point, ["F4"])]))

    assert [item.point for item in result.strengths] == [point]


def test_the_fact_that_is_on_the_wrong_side_is_not_used_as_evidence():
    reply = _reply(strengths=[("You banned Lee Sin.", ["F5", "F6"])])

    result = _critique_named(reply)

    assert len(result.strengths[0].evidence) == 1
    assert result.strengths[0].evidence[0].startswith("You banned Lee Sin")


@pytest.mark.parametrize(
    "takeaway",
    [
        "Ban Zed, who wins 87% of games.",
        "Ban Jarvan IV next time.",  # true, but no kept point is about him
        "Ahri is a comfort pick for Haru.",
        "Look for strong engage.",
    ],
)
def test_unsupported_takeaway_is_replaced_and_the_points_stay(takeaway):
    reply = _reply(problems=[("Haru is off-pool.", ["F3"])], takeaway=takeaway)

    result = _critique_named(reply)

    assert result.status == "ok"
    assert result.takeaway == "Main problem: Haru is off-pool."
    assert result.message == PLAIN_FACTS_NOTE
    assert len(result.problems) == 1


@pytest.mark.parametrize(
    "takeaway",
    [
        "Ahri was a good pick for Haru.",
        "Good Lee Sin ban, and Haru did well on Ahri.",
        "Banning Lee Sin was a mistake.",
    ],
)
def test_takeaway_that_turns_a_fact_around_is_replaced(takeaway):
    reply = _reply(
        strengths=[("Good Lee Sin ban.", ["F6"])],
        problems=[("Haru is off-pool on Ahri.", ["F3"])],
        takeaway=takeaway,
    )

    assert _critique_named(reply).takeaway == "Main problem: Haru is off-pool on Ahri."


@pytest.mark.parametrize(
    "takeaway",
    [
        "Give Haru Syndra instead of Ahri, and ban Lee Sin again.",
        "Good Lee Sin ban, but Ahri was a risky pick for Haru.",
        "Syndra would be a good pick for Haru.",
        "Ahri wasn't a good pick for Haru.",
    ],
)
def test_true_takeaway_survives(takeaway):
    reply = _reply(
        strengths=[("Good Lee Sin ban.", ["F6"])],
        problems=[("Haru has more games on Syndra than on Ahri.", ["F8"])],
        takeaway=takeaway,
    )

    assert _critique_named(reply).takeaway == takeaway


@pytest.mark.parametrize("takeaway", [None, "", " (F3)"])
def test_missing_takeaway_is_written_from_the_first_problem(takeaway):
    reply = _reply(problems=[("Haru is off-pool.", ["F3"])], takeaway=takeaway)

    result = _critique_named(reply)

    assert result.takeaway == "Main problem: Haru is off-pool."
    assert result.message == PLAIN_FACTS_NOTE


def test_every_fact_passes_its_own_check():
    """The check must not drop a point that only repeats its fact or its short version."""
    request, pools, report = _named_draft()
    request = request.model_copy(update={"fearless_locked": ["missf"]})
    drafts = [_named_draft(), (request, pools, report)]
    for draft in drafts:
        for fact in build_facts(*draft, CATALOG):
            assert not _UNSUPPORTED.search(fact.statement)
            for text in (fact.statement, fact.headline):
                points = [(text, [fact.id])]
                reply = (
                    _reply(problems=points)
                    if fact.side == "bad"
                    else _reply(strengths=points)
                )
                result = critique(*draft, llm=_fake_llm(reply), catalog=CATALOG)
                items = result.problems if fact.side == "bad" else result.strengths
                assert (result.status, items[0].point) == ("ok", text)


# --- critique_draft wrapper --------------------------------------------------------


class _StubPools:
    def __init__(self, pools=None, error=None):
        self.pools, self.error, self.team_ids = pools, error, []

    def get_pools(self, team_id):
        self.team_ids.append(team_id)
        if self.error:
            raise self.error
        return self.pools


class _StubScouting:
    def __init__(self, report, all_games=None):
        self.report, self.all_games, self.calls = report, all_games, []

    def get_report(self, team_id, **filters):
        self.calls.append((team_id, filters))
        return self.report if filters else self.all_games


class _StubCatalog:
    def __init__(self, names):
        self.names = names

    def get_catalog(self):
        return ChampionCatalogResponse(
            status="available" if self.names else "unavailable",
            champions=[ChampionCatalogItem(id=i, name=n) for i, n in self.names.items()],
        )


def test_critique_draft_loads_coach_pools_and_opponent_report_for_the_game():
    pools, scouting = _StubPools(_pools()), _StubScouting(_report())
    llm = _fake_llm(_reply(problems=[("Mid is off-pool", ["F3"])]))

    result = critique_draft(_request(), pools, scouting, llm=llm)

    assert result.status == "ok"
    assert pools.team_ids == ["coach"]
    assert scouting.calls == [("opponent", {"game_number": 3})]


def test_critique_draft_continues_without_pools_when_the_database_fails():
    pools = _StubPools(error=GridDatabaseError("down"))
    llm = _fake_llm(_reply(problems=[("They love H", ["F1"])]))

    result = critique_draft(_request(), pools, _StubScouting(_report()), llm=llm)

    assert result.status == "ok"
    assert result.problems[0].evidence == [
        "The opponent picks Champ H in 8 of 10 games."
    ]


@pytest.mark.parametrize(
    ("games", "text"),
    [(0, "0 recorded drafts"), (1, "1 recorded draft"), (4, "4 recorded drafts")],
)
def test_few_games_for_this_game_number_uses_all_games_and_says_so(games, text):
    few = _report(picks=[], tier="insufficient_data", sample_size=games)
    scouting = _StubScouting(few, all_games=_report())
    llm = _fake_llm(_reply(problems=[("They love H", ["F6"])]))

    result = critique_draft(_request(), _StubPools(_pools()), scouting, llm=llm)

    assert scouting.calls == [("opponent", {"game_number": 3}), ("opponent", {})]
    assert result.status == "ok"
    assert result.message == (
        f"The opponent has only {text} for Game 3, "
        "so this uses all 10 of their recorded drafts."
    )


def test_too_few_games_in_total_is_still_insufficient_data():
    few = _report(tier="insufficient_data", sample_size=2)
    scouting = _StubScouting(few, all_games=few)

    result = critique_draft(_request(), _StubPools(_pools()), scouting, llm=_no_llm)

    assert result.status == "insufficient_data"
    assert result.message == INSUFFICIENT_DATA_MESSAGE


@pytest.mark.parametrize(
    ("names", "champion"), [({"c": "Champ C"}, "Champ C"), ({}, "c")]
)
def test_critique_draft_takes_names_from_the_catalog_when_it_can(names, champion):
    llm = _fake_llm(_reply(problems=[("Mid is off-pool", ["F3"])]))

    result = critique_draft(
        _request(),
        _StubPools(_pools()),
        _StubScouting(_report()),
        llm=llm,
        catalog_provider=_StubCatalog(names),
    )

    assert result.message is None
    assert result.problems[0].evidence == [
        f"{champion} (Mid) is not in MID's recorded pool of 20 games."
    ]


def test_scouting_database_errors_reach_the_router():
    class BrokenScouting:
        def get_report(self, team_id, **filters):
            raise GridDatabaseError("down")

    with pytest.raises(GridDatabaseError):
        critique_draft(_request(), _StubPools(_pools()), BrokenScouting(), llm=_no_llm)
