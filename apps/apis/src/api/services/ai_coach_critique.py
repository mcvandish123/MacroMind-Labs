from collections.abc import Callable

from pydantic import BaseModel, Field, ValidationError

from api.schemas.ai_coach import (
    CritiqueFact,
    CritiqueItem,
    CritiqueRequest,
    CritiqueResult,
)
from api.schemas.pools import TeamPools
from api.schemas.scouting import ScoutingConfidenceTier, ScoutingReport
from api.services.grid_database import GridDatabaseError
from api.services.llm import LLMUnavailableError, chat
from api.services.player_pools import PlayerPoolsProvider
from api.services.scouting_stats import ScoutingStatsService

# (statement, sample_size, confidence) before it gets an F-number.
_RawFact = tuple[str, int, ScoutingConfidenceTier]


def build_facts(
    request: CritiqueRequest,
    coach_pools: TeamPools | None,
    opponent_report: ScoutingReport,
) -> list[CritiqueFact]:
    """Turn a finished draft and GRID data into numbered facts the LLM may cite.

    Pure function: no database and no LLM, so it can be tested with made-up data.
    """
    names = _champion_names(coach_pools, opponent_report)

    raw: list[_RawFact] = []
    if coach_pools is not None:
        raw += _pool_facts(request, coach_pools, names)
    raw += _opponent_pick_facts(request, opponent_report, names)
    raw += _ban_facts(request, opponent_report, names)
    raw += _fearless_facts(request, opponent_report, names)

    return [
        CritiqueFact(
            id=f"F{number}", statement=statement, sample_size=size, confidence=tier
        )
        for number, (statement, size, tier) in enumerate(raw, start=1)
    ]


def _champion_names(
    coach_pools: TeamPools | None, report: ScoutingReport
) -> dict[str, str]:
    """Champion ID to display name, from whatever data we already have."""
    names: dict[str, str] = {}
    for observation in [*report.picks, *report.bans]:
        if observation.champion_name:
            names[observation.champion_id] = observation.champion_name
    if coach_pools is not None:
        for player in coach_pools.players:
            for record in player.champions:
                names[record.champion_id] = record.name
    return names


def _pool_facts(
    request: CritiqueRequest, coach_pools: TeamPools, names: dict[str, str]
) -> list[_RawFact]:
    """For each coach pick: is it in that role's player's recorded pool?"""
    players_by_role = {
        player.role: player for player in coach_pools.players if player.role
    }
    facts: list[_RawFact] = []
    for pick in request.coach_picks:
        player = players_by_role.get(pick.role)
        if player is None:
            continue
        champion = names.get(pick.champion_id, pick.champion_id)
        record = next(
            (c for c in player.champions if c.champion_id == pick.champion_id), None
        )
        if record is None:
            statement = (
                f"{champion} ({pick.role}) is not in {player.name}'s recorded pool "
                f"of {player.games} games."
            )
        else:
            statement = (
                f"{player.name} has played {champion} in {record.games} "
                f"of {player.games} recorded games."
            )
        facts.append((statement, player.games, player.confidence))
    return facts


def _opponent_pick_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """For each opponent pick: how often do they usually pick it?"""
    observations = {o.champion_id: o for o in report.picks}
    facts: list[_RawFact] = []
    for pick in request.opponent_picks:
        observation = observations.get(pick.champion_id)
        if observation is None or observation.count == 0:
            continue
        champion = names.get(pick.champion_id, pick.champion_id)
        statement = (
            f"The opponent picks {champion} in {observation.count} "
            f"of {observation.denominator} games."
        )
        facts.append((statement, observation.sample_size, observation.confidence))
    return facts


def _ban_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """For each coach ban: did it take away one of the opponent's usual picks?"""
    observations = {o.champion_id: o for o in report.picks}
    facts: list[_RawFact] = []
    for champion_id in request.coach_bans:
        observation = observations.get(champion_id)
        if observation is None or observation.count == 0:
            continue
        champion = names.get(champion_id, champion_id)
        statement = (
            f"You banned {champion}, which the opponent picks in {observation.count} "
            f"of {observation.denominator} games."
        )
        facts.append((statement, observation.sample_size, observation.confidence))
    return facts


def _fearless_facts(
    request: CritiqueRequest, report: ScoutingReport, names: dict[str, str]
) -> list[_RawFact]:
    """For each Fearless-locked champion: was it one of the opponent's usual picks?"""
    observations = {o.champion_id: o for o in report.picks}
    facts: list[_RawFact] = []
    for champion_id in request.fearless_locked:
        observation = observations.get(champion_id)
        if observation is None or observation.count == 0:
            continue
        champion = names.get(champion_id, champion_id)
        statement = (
            f"{champion}, which the opponent picks in {observation.count} "
            f"of {observation.denominator} games, is locked by Fearless this game."
        )
        facts.append((statement, observation.sample_size, observation.confidence))
    return facts


# --- Critique with the LLM --------------------------------------------------

SYSTEM_PROMPT = """You are a League of Legends draft coach reviewing a practice draft.

Rules:
- Use ONLY the numbered facts you are given. Do not describe champion strengths,
  roles, playstyles or matchups unless a fact states them.
- Every strength and problem must cite one or more fact IDs, like "F2".
- If the facts are not enough to judge something, leave it out.
- Keep each point to one short sentence a coach can act on.

Reply with JSON only, no other text, in exactly this shape:
{"strengths": [{"point": "...", "fact_ids": ["F1"]}],
 "problems": [{"point": "...", "fact_ids": ["F2"]}],
 "takeaway": "one or two sentences based only on the facts"}"""

INSUFFICIENT_DATA_MESSAGE = "Not enough games on record to critique this draft."
UNAVAILABLE_MESSAGE = "The AI coach is busy right now. Try again in a minute."

# Weakest to strongest, so a point is never more certain than its weakest fact.
_TIER_ORDER: dict[str, int] = {"insufficient_data": 0, "low": 1, "medium": 2, "high": 3}


class _LLMPoint(BaseModel):
    """One point as the LLM writes it: text plus the fact IDs it cites."""

    point: str = Field(min_length=1)
    fact_ids: list[str] = Field(min_length=1)


class _LLMCritique(BaseModel):
    """The JSON shape the LLM must reply with (see SYSTEM_PROMPT)."""

    strengths: list[_LLMPoint] = Field(default_factory=list)
    problems: list[_LLMPoint] = Field(default_factory=list)
    takeaway: str = Field(min_length=1)


def build_messages(facts: list[CritiqueFact]) -> list[dict[str, str]]:
    """The chat messages for the LLM: the rules, then the numbered facts."""
    fact_lines = "\n".join(
        f"{fact.id}: {fact.statement} "
        f"(sample: {fact.sample_size} games, confidence: {fact.confidence})"
        for fact in facts
    )
    return [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": f"Facts about this draft:\n{fact_lines}"},
    ]


def critique(
    request: CritiqueRequest,
    coach_pools: TeamPools | None,
    opponent_report: ScoutingReport,
    llm: Callable[..., str] = chat,
) -> CritiqueResult:
    """Critique a finished draft. Evidence always comes from our facts, never the LLM."""
    # Not enough data: don't ask the LLM at all.
    if opponent_report.pick_confidence.tier == "insufficient_data":
        return CritiqueResult(
            status="insufficient_data", message=INSUFFICIENT_DATA_MESSAGE
        )
    facts = build_facts(request, coach_pools, opponent_report)
    if not facts:
        return CritiqueResult(
            status="insufficient_data", message=INSUFFICIENT_DATA_MESSAGE
        )

    try:
        reply = _ask(llm, build_messages(facts))
    except LLMUnavailableError:
        return CritiqueResult(status="unavailable", message=UNAVAILABLE_MESSAGE)

    facts_by_id = {fact.id: fact for fact in facts}
    strengths = _to_items(reply.strengths, facts_by_id)
    problems = _to_items(reply.problems, facts_by_id)
    if not strengths and not problems:
        # Every point cited facts that don't exist, so nothing is grounded.
        return CritiqueResult(status="unavailable", message=UNAVAILABLE_MESSAGE)

    return CritiqueResult(
        status="ok", strengths=strengths, problems=problems, takeaway=reply.takeaway
    )


def _ask(llm: Callable[..., str], messages: list[dict[str, str]]) -> _LLMCritique:
    """Ask the LLM, checking the reply's JSON. One retry, then give up."""
    for _attempt in range(2):
        text = llm(messages, reasoning_effort="medium")
        try:
            return _LLMCritique.model_validate_json(_strip_code_fence(text))
        except ValidationError:
            continue
    raise LLMUnavailableError("LLM did not return a valid critique")


def _strip_code_fence(text: str) -> str:
    """Remove a ```json ... ``` wrapper, which models sometimes add around JSON."""
    text = text.strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else ""
        text = text.removesuffix("```").strip()
    return text


def _to_items(
    points: list[_LLMPoint], facts_by_id: dict[str, CritiqueFact]
) -> list[CritiqueItem]:
    """Attach real evidence to each point and drop points citing unknown facts."""
    items: list[CritiqueItem] = []
    for point in points:
        unique_ids = dict.fromkeys(point.fact_ids)  # drops repeats, keeps the order
        cited = [
            facts_by_id[fact_id] for fact_id in unique_ids if fact_id in facts_by_id
        ]
        if not cited:
            continue
        weakest = min(cited, key=lambda fact: _TIER_ORDER[fact.confidence])
        items.append(
            CritiqueItem(
                point=point.point,
                evidence=[fact.statement for fact in cited],
                confidence=weakest.confidence,
            )
        )
    return items


# --- Wrapper for the endpoint (Mark's PR 1.3 calls this) --------------------


def critique_draft(
    request: CritiqueRequest,
    pools_provider: PlayerPoolsProvider,
    scouting_service: ScoutingStatsService,
    llm: Callable[..., str] = chat,
) -> CritiqueResult:
    """Load the data a critique needs, then critique the draft."""
    try:
        coach_pools = pools_provider.get_pools(request.coach_team_id)
    except GridDatabaseError:
        coach_pools = None  # The critique still works from scouting facts alone.
    opponent_report = scouting_service.get_report(
        request.opponent_team_id, game_number=request.game_number
    )
    return critique(request, coach_pools, opponent_report, llm=llm)
