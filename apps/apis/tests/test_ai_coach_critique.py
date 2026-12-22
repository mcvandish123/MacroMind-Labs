"""Tests for the AI Rival Coach critique service.

Synthetic teams, players and champions only: no GRID data, no database, no Groq.
"""

import json

from api.schemas.ai_coach import CritiquePick, CritiqueRequest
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
    INSUFFICIENT_DATA_MESSAGE,
    UNAVAILABLE_MESSAGE,
    build_facts,
    build_messages,
    critique,
    critique_draft,
)
from api.services.grid_database import GridDatabaseError
from api.services.llm import LLMUnavailableError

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

    assert [fact.id for fact in facts] == [f"F{n}" for n in range(1, 8)]
    statements = [fact.statement for fact in facts]
    assert statements[0] == "TOP has played Champ A in 5 of 20 recorded games."
    assert statements[2] == "c (Mid) is not in MID's recorded pool of 20 games."
    assert statements[5] == "The opponent picks Champ H in 8 of 10 games."
    assert (
        statements[6]
        == "You banned Champ Z, which the opponent picks in 6 of 10 games."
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
    assert "F1: The opponent picks Champ H in 8 of 10 games." in user["content"]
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

    assert facts[-1].id == "F8"
    assert facts[-1].statement == (
        "Champ H, which the opponent picks in 8 of 10 games, is locked by Fearless this game."
    )
    assert (facts[-1].sample_size, facts[-1].confidence) == (10, "low")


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
    assert result.message == UNAVAILABLE_MESSAGE
    assert len(llm.calls) == 2


def test_llm_failure_is_unavailable():
    llm = _fake_llm(LLMUnavailableError("rate limited"))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.status == "unavailable"


def test_only_unknown_fact_ids_is_unavailable():
    llm = _fake_llm(_reply(problems=[("Invented claim", ["F99"])]))

    result = critique(_request(), _pools(), _report(), llm=llm)

    assert result.status == "unavailable"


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
    def __init__(self, report):
        self.report, self.calls = report, []

    def get_report(self, team_id, **filters):
        self.calls.append((team_id, filters))
        return self.report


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
