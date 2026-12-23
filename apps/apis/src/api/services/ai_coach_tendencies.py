from api.schemas.ai_coach import ComfortPick, GameNumberUsage, OpponentTendencies
from api.schemas.scouting import ScoutingReport
from api.services.scouting_stats import ScoutingStatsService

COMFORT_PICK_COUNT = 5  # The team's top 5 most-picked champions count as comfort picks.
PICKS_PER_GAME = 5
GAME_NUMBERS = range(1, 6)  # Game 1 to Game 5 of a series.

INSUFFICIENT_DATA_MESSAGE = "Not enough games on record to show this team's tendencies."
UNAVAILABLE_MESSAGE = "Scouting data is unavailable right now."


def build_tendencies(
    overall: ScoutingReport, by_game: dict[int, ScoutingReport]
) -> OpponentTendencies:
    """Comfort-pick usage per game number, from scouting reports.

    Pure function: tests can pass made-up reports.
    """
    base = {
        "team_id": overall.team_id,
        "team_name": overall.team_name,
        "sample_size": overall.samples.pick_denominator,
        "confidence": overall.pick_confidence.tier,
    }
    if overall.status == "unavailable":
        return OpponentTendencies(
            status="unavailable", message=UNAVAILABLE_MESSAGE, **base
        )
    if overall.pick_confidence.tier == "insufficient_data":
        return OpponentTendencies(
            status="insufficient_data", message=INSUFFICIENT_DATA_MESSAGE, **base
        )

    comfort = _comfort_picks(overall)
    comfort_ids = {pick.champion_id for pick in comfort}
    bars = [_usage(number, by_game.get(number), comfort_ids) for number in GAME_NUMBERS]

    return OpponentTendencies(
        status="ok",
        comfort_picks=comfort,
        by_game=bars,
        insight=_insight(bars),
        **base,
    )


def _comfort_picks(overall: ScoutingReport) -> list[ComfortPick]:
    """The team's most-picked champions; ties broken by name so the order is stable."""
    picked = [o for o in overall.picks if o.count > 0]
    picked.sort(key=lambda o: (-o.count, o.champion_name or o.champion_id))
    return [
        ComfortPick(
            champion_id=o.champion_id, champion_name=o.champion_name, games=o.count
        )
        for o in picked[:COMFORT_PICK_COUNT]
    ]


def _usage(
    game_number: int, report: ScoutingReport | None, comfort_ids: set[str]
) -> GameNumberUsage:
    """One bar: the share of the team's picks in this game number that were comfort picks."""
    if report is None:
        return GameNumberUsage(
            game_number=game_number,
            comfort_picks_used=0,
            total_picks=0,
            sample_size=0,
            confidence="insufficient_data",
        )
    games = report.samples.pick_denominator
    used = sum(o.count for o in report.picks if o.champion_id in comfort_ids)
    total = games * PICKS_PER_GAME
    return GameNumberUsage(
        game_number=game_number,
        usage=used / total if total else None,
        comfort_picks_used=used,
        total_picks=total,
        sample_size=games,
        confidence=report.pick_confidence.tier,
    )


def _insight(bars: list[GameNumberUsage]) -> str | None:
    """One line under the chart, written by code from bars with enough data."""
    reliable = [
        bar
        for bar in bars
        if bar.usage is not None and bar.confidence != "insufficient_data"
    ]
    if len(reliable) < 2:
        return None
    highest = max(reliable, key=lambda bar: bar.usage)
    lowest = min(reliable, key=lambda bar: bar.usage)
    if highest.game_number == lowest.game_number:
        return None
    return (
        f"Comfort-pick usage is highest in Game {highest.game_number} "
        f"({highest.usage:.0%}) and lowest in Game {lowest.game_number} ({lowest.usage:.0%})."
    )


def get_opponent_tendencies(
    team_id: str, scouting_service: ScoutingStatsService
) -> OpponentTendencies:
    """Load the reports the chart needs: all games, then each game number."""
    overall = scouting_service.get_report(team_id)
    by_game = {
        number: scouting_service.get_report(team_id, game_number=number)
        for number in GAME_NUMBERS
    }
    return build_tendencies(overall, by_game)
