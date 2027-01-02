import json

import pytest

from api.schemas.ai_coach import ChatDraftAction, ChatRequest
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
from api.services import ai_coach_chat
from api.services.ai_coach_chat import build_chat_facts, chat_with_opponent
from api.services.llm import (
    LLMConnectionError,
    LLMEmptyReplyError,
    LLMKeyError,
    LLMProviderError,
    LLMRateLimitError,
    LLMTimeoutError,
    LLMTruncatedReplyError,
    LLMUnavailableError,
)


def _observation(champion_id, count, *, confidence="low", sample_size=8):
    return ChampionObservation(
        champion_id=champion_id,
        champion_name=f"Champion {champion_id}",
        count=count,
        denominator=8,
        rate=count / 8,
        sample_size=sample_size,
        confidence=confidence,
    )


def _report(
    *,
    status="available",
    picks=None,
    bans=None,
    tier="low",
    team_name="Beta",
    complete_drafts=8,
):
    return ScoutingReport(
        status=status,
        team_id="opponent",
        team_name=team_name,
        filters=ScoutingReportFilters(),
        picks=[] if picks is None else picks,
        bans=[] if bans is None else bans,
        samples=ScoutingSampleCounts(
            team_games_considered=complete_drafts,
            filter_matched_team_games=complete_drafts,
            pick_denominator=complete_drafts,
            ban_denominator=complete_drafts,
        ),
        coverage=ScoutingCoverage(
            indexed_series=1,
            series_with_valid_sessions=1,
            unavailable_series=0,
            partial_series=0,
            complete_draft_games=complete_drafts,
            partial_draft_games=0,
            missing_draft_games=0,
            games_without_dates=0,
            games_without_side=0,
            games_without_pre_game_score=0,
        ),
        pick_confidence=ScoutingConfidence(
            tier=tier, sample_size=complete_drafts, methodology="synthetic"
        ),
        ban_confidence=ScoutingConfidence(
            tier=tier, sample_size=complete_drafts, methodology="synthetic"
        ),
        recent_changes=RecentChanges(
            status="unavailable", recent_games=0, previous_games=0
        ),
        fearless_fallback=FearlessFallbackAnalysis(message="synthetic"),
    )


class _StubScouting:
    def __init__(self, report):
        self.report = report
        self.calls = []

    def get_report(self, team_id):
        self.calls.append(team_id)
        return self.report


def _request():
    return ChatRequest(
        question="What do they favor?",
        opponent_team_id="opponent",
        current_draft=[
            ChatDraftAction(
                kind="pick", team_id="team_a", champion_id="draft-pick", role="Mid"
            )
        ],
    )


def test_build_chat_facts_sorts_caps_and_keeps_sample_metadata():
    report = _report(
        picks=[
            _observation("c", 4),
            _observation("a", 7),
            _observation("d", 2),
            _observation("b", 6),
            _observation("rare", 1, confidence="insufficient_data"),
        ],
        bans=[_observation("ban", 5)],
    )

    facts = build_chat_facts(report)

    assert [fact.id for fact in facts] == ["F1", "F2", "F3", "F4"]
    assert "Champion a" in facts[0].statement
    assert "Champion b" in facts[1].statement
    assert "Champion c" in facts[2].statement
    assert "banned Champion ban" in facts[3].statement
    assert facts[0].sample_size == 8
    assert facts[0].confidence == "low"


def test_chat_uses_scouting_facts_and_returns_server_computed_citations(monkeypatch):
    scouting = _StubScouting(
        _report(picks=[_observation("comfort", 6)], bans=[_observation("ban", 5)])
    )
    calls = []

    def fake_chat(messages):
        calls.append(messages)
        return json.dumps(
            {"answer": "They often choose Champion comfort.", "evidence_ids": ["F1"]}
        )

    monkeypatch.setattr(ai_coach_chat, "chat", fake_chat)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "ok"
    assert result.answer == "They often choose Champion comfort."
    assert result.evidence[0].statement == (
        "The opponent picked Champion comfort in 6 of 8 eligible games (75%)."
    )
    assert result.evidence[0].sample_size == 8
    assert scouting.calls == ["opponent"]
    assert len(calls) == 1
    assert calls[0][0]["role"] == "system"
    user_content = json.loads(calls[0][1]["content"])
    assert user_content["question"] == "What do they favor?"
    assert user_content["current_draft"][0]["champion_id"] == "draft-pick"
    assert user_content["scouting_facts"][0]["id"] == "F1"


@pytest.mark.parametrize(
    ("status", "team_name", "complete_drafts", "include_rare_pick", "expected"),
    [
        (
            "available",
            "Beta",
            4,
            True,
            (
                "Only 4 complete drafts are available for Beta; chat needs at least 5 "
                "to identify reliable pick or ban patterns. Try an opponent with more "
                "recorded games."
            ),
        ),
        (
            "available",
            "Beta",
            1,
            True,
            (
                "Only 1 complete draft is available for Beta; chat needs at least 5 "
                "to identify reliable pick or ban patterns. Try an opponent with more "
                "recorded games."
            ),
        ),
        (
            "empty",
            None,
            0,
            False,
            (
                "No complete drafts are available for this opponent yet. Chat needs at "
                "least 5 complete drafts to identify reliable pick or ban patterns. "
                "Try an opponent with more recorded games."
            ),
        ),
        (
            "available",
            "Beta",
            8,
            False,
            (
                "Scouting has 8 complete drafts for Beta, but no pick or ban pattern "
                "has enough evidence to cite yet."
            ),
        ),
        (
            "available",
            None,
            3,
            False,
            (
                "Only 3 complete drafts are available for this opponent; chat needs at "
                "least 5 to identify reliable pick or ban patterns. Try an opponent "
                "with more recorded games."
            ),
        ),
    ],
    ids=["four-drafts", "one-draft", "empty-report", "no-pattern", "unnamed"],
)
def test_chat_explains_insufficient_data_without_calling_llm(
    monkeypatch, status, team_name, complete_drafts, include_rare_pick, expected
):
    picks = (
        [
            _observation(
                "rare",
                1,
                confidence="insufficient_data",
                sample_size=complete_drafts,
            )
        ]
        if include_rare_pick
        else []
    )
    scouting = _StubScouting(
        _report(
            status=status,
            team_name=team_name,
            complete_drafts=complete_drafts,
            picks=picks,
        )
    )

    def fail_if_called(*args, **kwargs):
        pytest.fail("LLM must not be called without sufficiently sampled facts")

    monkeypatch.setattr(ai_coach_chat, "chat", fail_if_called)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "insufficient_data"
    assert result.message == expected
    assert result.evidence == []
    assert scouting.calls == ["opponent"]


def test_chat_returns_unavailable_for_unavailable_scouting(monkeypatch, caplog):
    scouting = _StubScouting(_report(status="unavailable"))

    def fail_if_called(*args, **kwargs):
        pytest.fail("LLM must not be called without scouting data")

    monkeypatch.setattr(ai_coach_chat, "chat", fail_if_called)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "unavailable"
    assert result.message
    assert scouting.calls == ["opponent"]
    assert "category=scouting_unavailable" in caplog.text
    assert "opponent" not in caplog.text


@pytest.mark.parametrize(
    ("reply", "category"),
    [
        ("private generated output", "invalid_json"),
        (
            '{"answer":"Unsupported citation", "evidence_ids":["F99"]}',
            "unknown_citation",
        ),
        ('{"answer":"No citation", "evidence_ids":[]}', "invalid_schema"),
        (
            '{"answer":"Extra fields", "evidence_ids":["F1"], "facts":[]}',
            "invalid_schema",
        ),
    ],
)
def test_chat_logs_generated_answer_failure_category_without_content(
    monkeypatch, caplog, reply, category
):
    scouting = _StubScouting(_report(picks=[_observation("comfort", 6)]))
    monkeypatch.setattr(ai_coach_chat, "chat", lambda messages: reply)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "unavailable"
    assert result.answer is None
    assert result.evidence == []
    assert f"category={category}" in caplog.text
    assert reply not in caplog.text
    assert "What do they favor?" not in caplog.text
    assert "opponent" not in caplog.text


@pytest.mark.parametrize(
    ("error", "category", "expected_message"),
    [
        (
            LLMKeyError("private provider detail"),
            "key_error",
            (
                "Coach chat isn't set up: its key is missing or wrong. Ask the person "
                "who runs the server to check it."
            ),
        ),
        (
            LLMRateLimitError("private provider detail"),
            "rate_limit",
            "Coach chat reached its usage limit. Wait a few minutes, then try again.",
        ),
        (
            LLMTimeoutError("private provider detail"),
            "timeout",
            "Coach chat took too long to answer. Try again.",
        ),
        (
            LLMConnectionError("private provider detail"),
            "connection",
            ai_coach_chat.UNAVAILABLE_MESSAGE,
        ),
        (
            LLMProviderError("private provider detail"),
            "provider_error",
            ai_coach_chat.UNAVAILABLE_MESSAGE,
        ),
        (
            LLMEmptyReplyError("private provider detail"),
            "empty_reply",
            ai_coach_chat.UNAVAILABLE_MESSAGE,
        ),
        (
            LLMTruncatedReplyError("private provider detail"),
            "truncated_reply",
            ai_coach_chat.UNAVAILABLE_MESSAGE,
        ),
        (
            LLMUnavailableError("private provider detail"),
            "unclassified_unavailable",
            ai_coach_chat.UNAVAILABLE_MESSAGE,
        ),
    ],
    ids=[
        "key",
        "rate-limit",
        "timeout",
        "connection",
        "provider",
        "empty-reply",
        "truncated-reply",
        "unclassified",
    ],
)
def test_chat_logs_llm_failure_category_without_provider_details(
    monkeypatch, caplog, error, category, expected_message
):
    scouting = _StubScouting(_report(picks=[_observation("comfort", 6)]))

    def fail_chat(messages):
        raise error

    monkeypatch.setattr(ai_coach_chat, "chat", fail_chat)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "unavailable"
    assert result.message == expected_message
    assert f"category={category}" in caplog.text
    assert "private provider detail" not in caplog.text
    assert "What do they favor?" not in caplog.text
    assert "opponent" not in caplog.text


def test_chat_maps_unexpected_llm_value_error_to_unavailable(monkeypatch, caplog):
    scouting = _StubScouting(_report(picks=[_observation("comfort", 6)]))

    def fail_chat(messages):
        raise ValueError("private configuration detail")

    monkeypatch.setattr(ai_coach_chat, "chat", fail_chat)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "unavailable"
    assert result.message
    assert "category=llm_value_error" in caplog.text
    assert "private configuration detail" not in caplog.text


def test_chat_maps_provider_failure_to_unavailable(monkeypatch):
    scouting = _StubScouting(_report(picks=[_observation("comfort", 6)]))

    def fail_chat(messages):
        raise LLMUnavailableError("synthetic provider failure")

    monkeypatch.setattr(ai_coach_chat, "chat", fail_chat)

    result = chat_with_opponent(_request(), scouting)

    assert result.status == "unavailable"
    assert result.answer is None
