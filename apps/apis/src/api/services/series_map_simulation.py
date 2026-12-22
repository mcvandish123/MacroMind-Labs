"""Rule-based "Run Scenario" for Series Setup map plans.

Champions walk their planned paths at a fixed speed, one tick at a time. On
each tick:

1. Alive champions within ENGAGE_RADIUS of each other form a group. A group
   with champions from both teams is a fight. Each side's power is its head
   count plus bonuses: +0.5 for a friendly ward within WARD_RADIUS of the
   fight, and +0.5 if the team's style fits the fight (see _style_bonus).
   The weaker side's champions in the fight are eliminated. If the numbers
   were equal, the winner loses half as many. Equal power is a standoff and
   nobody falls.
2. An objective is secured when one team's champion stands within
   OBJECTIVE_RADIUS of it and no enemy is alive within CONTEST_RADIUS.

Points are one per elimination plus the objective's value. This only reads
the coach's own plan; it uses no match data.
"""

import math
from datetime import UTC, datetime

from api.schemas.series import (
    ElementFramePosition,
    MapElement,
    MapLayout,
    MapObjective,
    MapPoint,
    ObjectiveName,
    RunEvent,
    RunFrame,
    ScenarioRunResult,
    ScenarioStyle,
    Series,
    SetupTeamId,
    TeamRunScore,
)

SPEED_PER_TICK = 4.0
ENGAGE_RADIUS = 10.0
WARD_RADIUS = 15.0
OBJECTIVE_RADIUS = 6.0
CONTEST_RADIUS = 12.0
MAX_TICKS = 300
STYLE_BONUS = 0.5
VISION_BONUS = 0.5

TEAM_A_BASE = MapPoint(x=8, y=92)
TEAM_B_BASE = MapPoint(x=92, y=8)
OBJECTIVES: list[MapObjective] = [
    MapObjective(name="baron", position=MapPoint(x=32, y=30), points=3),
    MapObjective(name="dragon", position=MapPoint(x=68, y=70), points=2),
]
STYLES: list[ScenarioStyle] = [
    "balanced",
    "early_aggression",
    "scaling",
    "objective_control",
    "teamfight",
    "split_push",
    "vision_control",
]

Point = tuple[float, float]


def map_layout() -> MapLayout:
    return MapLayout(
        width=100,
        height=100,
        origin="top_left",
        team_a_base=TEAM_A_BASE,
        team_b_base=TEAM_B_BASE,
        objectives=OBJECTIVES,
        engage_radius=ENGAGE_RADIUS,
        ward_radius=WARD_RADIUS,
        objective_radius=OBJECTIVE_RADIUS,
        speed_per_tick=SPEED_PER_TICK,
        styles=STYLES,
    )


def _distance(a: Point, b: Point) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


class _Walker:
    """Position of one champion along its path at a given tick."""

    def __init__(self, element: MapElement) -> None:
        self.points: list[Point] = [(element.position.x, element.position.y)] + [
            (p.x, p.y) for p in element.path
        ]
        self.segments = [
            _distance(self.points[i], self.points[i + 1])
            for i in range(len(self.points) - 1)
        ]
        self.length = sum(self.segments)

    def at(self, tick: int) -> Point:
        remaining = min(tick * SPEED_PER_TICK, self.length)
        for i, segment in enumerate(self.segments):
            if remaining <= segment and segment > 0:
                t = remaining / segment
                (x1, y1), (x2, y2) = self.points[i], self.points[i + 1]
                return (x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)
            remaining -= segment
        return self.points[-1]


def _style_bonus(
    style: ScenarioStyle,
    *,
    tick: int,
    duration: int,
    own_count: int,
    near_objective: bool,
    has_vision: bool,
) -> float:
    early = tick <= duration / 2
    fits = {
        "balanced": False,
        "early_aggression": early,
        "scaling": not early,
        "teamfight": own_count >= 3,
        "split_push": own_count <= 2,
        "objective_control": near_objective,
        "vision_control": has_vision,
    }[style]
    return STYLE_BONUS if fits else 0.0


def _groups(alive: dict[str, Point]) -> list[list[str]]:
    """Connected groups of champions where each link is within ENGAGE_RADIUS."""
    ids = sorted(alive)
    parent = {i: i for i in ids}

    def find(i: str) -> str:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for index, a in enumerate(ids):
        for b in ids[index + 1 :]:
            if _distance(alive[a], alive[b]) <= ENGAGE_RADIUS:
                parent[find(a)] = find(b)
    groups: dict[str, list[str]] = {}
    for i in ids:
        groups.setdefault(find(i), []).append(i)
    return list(groups.values())


def _centroid(points: list[Point]) -> Point:
    return (
        sum(p[0] for p in points) / len(points),
        sum(p[1] for p in points) / len(points),
    )


def _map_point(point: Point) -> MapPoint:
    return MapPoint(x=round(point[0], 2), y=round(point[1], 2))


def _other(team: SetupTeamId) -> SetupTeamId:
    return "team_b" if team == "team_a" else "team_a"


def run_scenario(
    series: Series,
    elements: list[MapElement],
    *,
    team_a_style: ScenarioStyle | None = None,
    team_b_style: ScenarioStyle | None = None,
    used_unsaved_elements: bool = False,
) -> ScenarioRunResult:
    styles: dict[SetupTeamId, ScenarioStyle] = {
        "team_a": team_a_style or series.team_a_style,
        "team_b": team_b_style or series.team_b_style,
    }
    names: dict[SetupTeamId, str] = {
        "team_a": series.blue_team,
        "team_b": series.red_team,
    }

    champions = {e.id: e for e in elements if e.kind == "champion"}
    wards = [e for e in elements if e.kind == "ward"]
    walkers = {cid: _Walker(e) for cid, e in champions.items()}

    longest = max((w.length for w in walkers.values()), default=0.0)
    needed = math.ceil(longest / SPEED_PER_TICK)
    duration = min(needed, MAX_TICKS)
    truncated = needed > MAX_TICKS

    alive: set[str] = set(champions)
    last_position: dict[str, Point] = {cid: w.at(0) for cid, w in walkers.items()}
    scores: dict[SetupTeamId, TeamRunScore] = {
        "team_a": TeamRunScore(),
        "team_b": TeamRunScore(),
    }
    taken: set[ObjectiveName] = set()
    seen_standoffs: set[frozenset[str]] = set()
    events: list[RunEvent] = []
    frames: list[RunFrame] = []

    for tick in range(duration + 1):
        for cid in alive:
            last_position[cid] = walkers[cid].at(tick)
        positions = {cid: last_position[cid] for cid in alive}

        # 1. Fights
        for group in _groups(positions):
            by_team: dict[SetupTeamId, list[str]] = {"team_a": [], "team_b": []}
            for cid in group:
                by_team[champions[cid].team].append(cid)
            if not by_team["team_a"] or not by_team["team_b"]:
                continue

            center = _centroid([positions[cid] for cid in group])
            near_objective = any(
                _distance(center, (o.position.x, o.position.y)) <= OBJECTIVE_RADIUS * 2
                for o in OBJECTIVES
            )
            power: dict[SetupTeamId, float] = {}
            for team in ("team_a", "team_b"):
                has_vision = any(
                    w.team == team
                    and _distance(center, (w.position.x, w.position.y)) <= WARD_RADIUS
                    for w in wards
                )
                power[team] = (
                    len(by_team[team])
                    + (VISION_BONUS if has_vision else 0.0)
                    + _style_bonus(
                        styles[team],
                        tick=tick,
                        duration=duration,
                        own_count=len(by_team[team]),
                        near_objective=near_objective,
                        has_vision=has_vision,
                    )
                )

            participants = sorted(group)
            if power["team_a"] == power["team_b"]:
                key = frozenset(group)
                if key not in seen_standoffs:
                    seen_standoffs.add(key)
                    events.append(
                        RunEvent(
                            tick=tick,
                            type="standoff",
                            participants=participants,
                            position=_map_point(center),
                            description=(
                                f"{names['team_a']} and {names['team_b']} meet with even "
                                "strength; nobody commits."
                            ),
                        )
                    )
                continue

            winner: SetupTeamId = (
                "team_a" if power["team_a"] > power["team_b"] else "team_b"
            )
            loser = _other(winner)
            losers = sorted(by_team[loser])
            winners_lost = (
                sorted(by_team[winner])[: len(losers) // 2]
                if len(by_team[winner]) == len(losers)
                else []
            )
            eliminated = losers + winners_lost
            alive.difference_update(eliminated)
            scores[winner].kills += len(losers)
            scores[loser].kills += len(winners_lost)
            events.append(
                RunEvent(
                    tick=tick,
                    type="fight",
                    winner=winner,
                    participants=participants,
                    eliminated=eliminated,
                    position=_map_point(center),
                    description=(
                        f"{names[winner]} win a {len(by_team['team_a'])}v{len(by_team['team_b'])} "
                        f"fight and eliminate {len(losers)}"
                        + (f", losing {len(winners_lost)}." if winners_lost else ".")
                    ),
                )
            )

        # 2. Objectives
        for objective in OBJECTIVES:
            if objective.name in taken:
                continue
            spot = (objective.position.x, objective.position.y)
            present = {
                champions[cid].team
                for cid in alive
                if _distance(last_position[cid], spot) <= OBJECTIVE_RADIUS
            }
            if len(present) != 1:
                continue
            team = present.pop()
            contested = any(
                champions[cid].team != team
                and _distance(last_position[cid], spot) <= CONTEST_RADIUS
                for cid in alive
            )
            if contested:
                continue
            taken.add(objective.name)
            scores[team].objectives.append(objective.name)
            scores[team].points += objective.points
            events.append(
                RunEvent(
                    tick=tick,
                    type="objective",
                    winner=team,
                    objective=objective.name,
                    position=objective.position,
                    description=f"{names[team]} secure {objective.name} uncontested.",
                )
            )

        frames.append(
            RunFrame(
                tick=tick,
                positions=[
                    ElementFramePosition(
                        element_id=cid,
                        x=round(last_position[cid][0], 2),
                        y=round(last_position[cid][1], 2),
                        alive=cid in alive,
                    )
                    for cid in sorted(champions)
                ],
            )
        )

    for team in ("team_a", "team_b"):
        scores[team].points += scores[team].kills

    return ScenarioRunResult(
        **_outcome(
            names, scores, has_champions=bool(champions), has_events=bool(events)
        ),
        team_a=scores["team_a"],
        team_b=scores["team_b"],
        team_a_style=styles["team_a"],
        team_b_style=styles["team_b"],
        duration_ticks=duration,
        truncated=truncated,
        events=events,
        frames=frames,
        used_unsaved_elements=used_unsaved_elements,
        ran_at=datetime.now(UTC),
    )


def _outcome(
    names: dict[SetupTeamId, str],
    scores: dict[SetupTeamId, TeamRunScore],
    *,
    has_champions: bool,
    has_events: bool,
) -> dict[str, str]:
    if not has_champions:
        return {
            "outcome": "no_action",
            "headline": "No result yet",
            "summary": "Place champions on the map to run this scenario.",
        }
    if not has_events:
        return {
            "outcome": "no_action",
            "headline": "No contact",
            "summary": "The planned paths never meet and no objective is taken.",
        }
    a, b = scores["team_a"].points, scores["team_b"].points
    detail = (
        f"{names['team_a']} {a} – {b} {names['team_b']} (eliminations + objectives)."
    )
    if a == b:
        return {"outcome": "even", "headline": "Even trade", "summary": detail}
    winner: SetupTeamId = "team_a" if a > b else "team_b"
    return {
        "outcome": winner,
        "headline": f"{names[winner]} come out ahead",
        "summary": detail,
    }
