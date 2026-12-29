"""Before/after check for the AI Rival Coach critique, using the real LLM.

Makes about 2-3 real Groq API calls with made-up data only (no GRID data).
Run from apps/apis: uv run python scripts/critique_before_after.py

"Before" sends a free-form prompt, as the first test did. "After" runs the same
draft through the grounded critique service, where evidence can only come from
our computed facts.
"""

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
from api.services.ai_coach_critique import build_facts, critique
from api.services.llm import chat

ROLES = ["Top", "Jungle", "Mid", "Bot", "Support"]

BEFORE_PROMPT = (
    "We drafted: Top Champion A, Jungle B, Mid C, Bot D, Support E. "
    "The opponent picked F, G, H, I, J. Champion C is outside our mid laner's usual pool, "
    "and the opponent picks H in 8 of 10 games. Write a short coaching critique "
    "with 3 strengths and 3 problems."
)


def _player(player_id: str, role: str, champion_id: str) -> dict:
    return {
        "player_id": player_id,
        "name": player_id,
        "role": role,
        "games": 20,
        "kda": 3.0,
        "kill_participation": None,
        "gold_per_minute": None,
        "gold_diff_at_15": None,
        "cs_lead_at_15_rate": None,
        "first_blood_rate": None,
        "confidence": "medium",
        "champions": [
            {
                "champion_id": champion_id,
                "name": f"Champion {champion_id.upper()}",
                "games": 5,
                "wins": 3,
                "last_played": "2026-01-01",
            }
        ],
    }


def _made_up_data() -> tuple[CritiqueRequest, TeamPools, ScoutingReport]:
    pools = TeamPools.model_validate(
        {
            "team_id": "coach",
            "name": "Our Team",
            "lineup_date": "2026-01-02",
            # The mid player's pool has X, not C, so C is off-pool.
            "players": [
                _player(f"Player{n}", role, champ)
                for n, (role, champ) in enumerate(zip(ROLES, "abxde"), start=1)
            ],
        }
    )
    picks = [
        ChampionObservation(
            champion_id=champ,
            champion_name=f"Champion {champ.upper()}",
            count=count,
            denominator=10,
            rate=count / 10,
            sample_size=10,
            confidence="low",
        )
        for champ, count in [("h", 8), ("z", 6), ("c", 0)]
    ]
    report = ScoutingReport(
        status="available",
        team_id="opponent",
        team_name="Opponent",
        filters=ScoutingReportFilters(),
        picks=picks,
        bans=[],
        samples=ScoutingSampleCounts(
            team_games_considered=10,
            filter_matched_team_games=10,
            pick_denominator=10,
            ban_denominator=10,
        ),
        coverage=ScoutingCoverage(
            indexed_series=1,
            series_with_valid_sessions=1,
            unavailable_series=0,
            partial_series=0,
            complete_draft_games=10,
            partial_draft_games=0,
            missing_draft_games=0,
            games_without_dates=0,
            games_without_side=0,
            games_without_pre_game_score=0,
        ),
        pick_confidence=ScoutingConfidence(
            tier="low", sample_size=10, methodology="made up"
        ),
        ban_confidence=ScoutingConfidence(
            tier="low", sample_size=10, methodology="made up"
        ),
        recent_changes=RecentChanges(
            status="unavailable", recent_games=0, previous_games=0
        ),
        fearless_fallback=FearlessFallbackAnalysis(message="made up"),
    )
    request = CritiqueRequest(
        game_id="made-up-game",
        game_number=3,
        coach_team_id="coach",
        opponent_team_id="opponent",
        coach_picks=[
            CritiquePick(champion_id=c, role=r) for c, r in zip("abcde", ROLES)
        ],
        coach_bans=["z"],
        opponent_picks=[
            CritiquePick(champion_id=c, role=r) for c, r in zip("fghij", ROLES)
        ],
    )
    return request, pools, report


def main() -> None:
    request, pools, report = _made_up_data()

    print("=" * 30, "BEFORE: free-form prompt", "=" * 30)
    print(chat([{"role": "user", "content": BEFORE_PROMPT}], reasoning_effort="medium"))

    print()
    print("=" * 30, "AFTER: grounded critique service", "=" * 30)
    print("Facts given to the LLM:")
    for fact in build_facts(request, pools, report):
        print(f"  {fact.id} ({fact.side}): {fact.statement}")
    result = critique(request, pools, report)
    print(f"\nstatus: {result.status}")
    if result.message:
        print(f"message: {result.message}")
    for label, items in [
        ("STRENGTHS", result.strengths),
        ("PROBLEMS", result.problems),
    ]:
        print(f"\n{label}")
        for item in items:
            print(f"- {item.point}  [{item.confidence}]")
            for evidence in item.evidence:
                print(f"    evidence: {evidence}")
    print(f"\nTAKEAWAY: {result.takeaway}")


if __name__ == "__main__":
    main()
