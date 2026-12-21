from api.schemas.ai_coach import CritiqueFact, CritiqueRequest
from api.schemas.pools import TeamPools
from api.schemas.scouting import ScoutingConfidenceTier, ScoutingReport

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
