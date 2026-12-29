"""Picks and bans for the practice opponent. Code decides; no LLM is involved."""

import random
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from datetime import datetime
from itertools import permutations

from api.schemas.ai_coach_opponent import (
    OpponentActionRequest,
    OpponentActionResponse,
    OpponentOption,
)
from api.schemas.planner import ActionKind, ActionValidationRequest, DraftAction
from api.services.draft_rules import validate_action
from api.services.grid_database import GridDatabase
from api.services.scouting_stats import MINIMUM_CONFIDENCE_SAMPLE

ROLES = ("Top", "Jungle", "Mid", "Bot", "Support")
TEAM_WINDOW = 40  # a team's most recent games
META_WINDOW = 300  # most recent games by anyone
MIN_GAMES = 10
ROLE_SHARE = 0.10  # a champion "fits" a role if played there this often
FIRST_PHASE = 3  # each team's first three bans and picks
WEIGHTS = (0.4, 0.4, 0.2)  # team habit, player comfort, overall popularity
TOP_K = 3

GAMES_SQL = """
select game_id, series_id, started_at, blue_team_id, red_team_id
from grid.games
where valid and started_at is not null
order by started_at, game_id
"""
ACTIONS_SQL = """
select game_id, seq, team_id, action, champion_id
from grid.draft_actions
where champion_id is not null
order by game_id, seq
"""
PLAYERS_SQL = """
select game_id, team_id, player_id, role, champion_id
from grid.game_players
"""
CHAMPIONS_SQL = "select champion_id, name from grid.champions"


@dataclass
class Game:
    game_id: str
    series_id: str
    started_at: datetime
    team_ids: tuple[str, str]
    actions: list[tuple[str, str, str]] = field(
        default_factory=list
    )  # team, kind, champion
    players: list[tuple[str, str, str | None, str | None]] = field(default_factory=list)


@dataclass
class History:
    games: list[Game]  # oldest first
    names: dict[str, str]


class DraftHistoryProvider(GridDatabase):
    """Loads the draft history once per process; restart after reloading GRID data."""

    _history: History | None = None

    def load(self) -> History:
        if self._history is None:
            self._history = build_history(
                self._query(GAMES_SQL),
                self._query(ACTIONS_SQL),
                self._query(PLAYERS_SQL),
                self._query(CHAMPIONS_SQL),
            )
        return self._history


def build_history(games, actions, players, champions) -> History:
    by_id = {
        row["game_id"]: Game(
            row["game_id"],
            row["series_id"],
            row["started_at"],
            (row["blue_team_id"], row["red_team_id"]),
        )
        for row in games
    }
    for row in sorted(actions, key=lambda r: (r["game_id"], r["seq"])):
        if row["game_id"] in by_id:
            by_id[row["game_id"]].actions.append(
                (row["team_id"], row["action"], row["champion_id"])
            )
    for row in players:
        if row["game_id"] in by_id:
            by_id[row["game_id"]].players.append(
                (row["team_id"], row["player_id"], row["role"], row["champion_id"])
            )
    ordered = sorted(by_id.values(), key=lambda g: (g.started_at, g.game_id))
    return History(ordered, {row["champion_id"]: row["name"] for row in champions})


@dataclass
class TeamContext:
    games: int  # games with a recorded draft
    # (kind, first_phase) -> champion -> games in which the team did that
    habits: dict[tuple[str, bool], Counter]
    # role -> (champion counts, games) for the player in that role in the latest lineup
    comfort: dict[str, tuple[Counter, int]]


@dataclass
class Context:
    team: TeamContext
    user: TeamContext
    meta_games: int  # games with a recorded draft
    meta: dict[str, Counter]  # kind -> champion -> games
    # champion -> roles it is normally played in; needs MINIMUM_CONFIDENCE_SAMPLE
    roles: dict[str, set[str]]
    played: dict[str, Counter]  # champion -> role -> games, however few


def _team_context(games: list[Game], team_id: str) -> TeamContext:
    team_games = [g for g in games if team_id in g.team_ids]
    recent = [g for g in team_games if g.actions][-TEAM_WINDOW:]
    habits: dict[tuple[str, bool], Counter] = defaultdict(Counter)
    for game in recent:
        seen: Counter = Counter()
        for team, kind, champion in game.actions:
            if team == team_id:
                habits[kind, seen[kind] < FIRST_PHASE][champion] += 1
                seen[kind] += 1

    lineup: dict[
        str, str
    ] = {}  # role -> player, from the latest game that has that role
    for game in reversed(team_games[-TEAM_WINDOW:]):  # a game needs no draft for this
        for team, player, role, _ in game.players:
            if (
                team == team_id
                and role
                and role not in lineup
                and player not in lineup.values()
            ):
                lineup[role] = player
        if len(lineup) == len(ROLES):
            break

    comfort = {}
    for role, player in lineup.items():
        picks = [
            champion
            for game in games
            for _, player_id, _, champion in game.players
            if player_id == player
        ][-TEAM_WINDOW:]
        comfort[role] = (Counter(c for c in picks if c), len(picks))
    return TeamContext(len(recent), habits, comfort)


def build_context(games: list[Game], team_id: str, user_id: str) -> Context:
    """Summarize history. Pass only games played before the draft being predicted."""
    recent = [g for g in games if g.actions][-META_WINDOW:]
    meta: dict[str, Counter] = {"pick": Counter(), "ban": Counter()}
    for game in recent:
        for _, kind, champion in game.actions:
            meta[kind][champion] += 1

    played: dict[str, Counter] = defaultdict(Counter)
    for game in games:
        for _, _, role, champion in game.players:
            if role and champion:
                played[champion][role] += 1
    roles = {
        champion: {r for r, n in counts.items() if n / counts.total() >= ROLE_SHARE}
        for champion, counts in played.items()
        if counts.total() >= MINIMUM_CONFIDENCE_SAMPLE
    }
    return Context(
        _team_context(games, team_id),
        _team_context(games, user_id),
        len(recent),
        meta,
        roles,
        played,
    )


def _assignments(
    context: Context, picks: list[tuple[str, str | None]]
) -> list[tuple[str, ...]]:
    """Every way to give each picked champion its own role."""
    allowed = [
        {role} if role else context.roles.get(c) or set(ROLES) for c, role in picks
    ]
    return [
        order
        for order in permutations(ROLES, len(picks))
        if all(role in options for role, options in zip(order, allowed))
    ]


def _open_roles(context: Context, picks) -> set[str]:
    found = _assignments(context, picks)
    if not found:  # off-meta picks that fit no lineup: do not restrict anything
        return set(ROLES)
    return {role for order in found for role in ROLES if role not in order}


def _estimate_role(
    context: Context,
    champion: str,
    team_picks: list[tuple[str, str | None]],
) -> str | None:
    known_roles = context.roles.get(champion)
    if not known_roles:
        return None

    assignments = _assignments(context, [*team_picks, (champion, None)])
    possible_roles = {order[-1] for order in assignments} & known_roles

    return next(iter(possible_roles)) if len(possible_roles) == 1 else None


def rank(
    context: Context,
    names: dict[str, str],
    kind: ActionKind,
    taken: set[str],
    team_picks: list[tuple[str, str | None]],
    user_picks: list[tuple[str, str | None]],
    team_kind_count: int,
) -> list[OpponentOption]:
    """Legal champions for this turn, best first. Picks are (champion_id, role or None)."""
    first_phase = team_kind_count < FIRST_PHASE
    habits = context.team.habits.get((kind, first_phase), Counter())
    # A pick draws on our own players; a ban targets the user's players.
    side = context.team if kind == "pick" else context.user
    open_roles = _open_roles(context, team_picks if kind == "pick" else user_picks)
    check_fit = kind == "pick" and bool(_assignments(context, team_picks))

    options = []
    for champion, name in names.items():
        if champion in taken:
            continue
        roles = open_roles
        if check_fit:
            fits = _assignments(context, [*team_picks, (champion, None)])
            if not fits:
                continue
            roles = {order[-1] for order in fits}

        comfort, played, games, comfort_role = 0.0, 0, 0, None
        for role in ROLES:
            if role not in roles or role not in side.comfort:
                continue
            counts, total = side.comfort[role]
            if total and counts[champion] / total > comfort:
                comfort = counts[champion] / total
                played, games, comfort_role = counts[champion], total, role

        habit = habits[champion] / context.team.games if context.team.games else 0.0
        popular = (
            context.meta[kind][champion] / context.meta_games
            if context.meta_games
            else 0.0
        )
        score = sum(w * v for w, v in zip(WEIGHTS, (habit, comfort, popular)))
        if not score:
            continue

        verb = "picked" if kind == "pick" else "banned"
        reasons = []
        if habits[champion]:
            phase = "first" if first_phase else "second"
            reasons.append(
                f"Team {verb} it in the {phase} phase in {habits[champion]} of "
                f"{context.team.games} recent games."
            )
        if comfort_role:
            owner = "Its" if kind == "pick" else "Your"
            reasons.append(
                f"{owner} {comfort_role} player used it in {played} of {games} games."
            )
        if context.meta[kind][champion]:
            reasons.append(
                f"{verb.title()} in {context.meta[kind][champion]} of {context.meta_games} "
                "recent games overall."
            )
        options.append(
            OpponentOption(
                champion_id=champion,
                name=name,
                score=round(score, 4),
                reasons=reasons,
                estimated_role=(
                    _estimate_role(context, champion, team_picks)
                    if kind == "pick"
                    else None
                ),
            )
        )
    return sorted(options, key=lambda o: (-o.score, o.champion_id))


def _guess(
    context: Context,
    names: dict[str, str],
    kind: ActionKind,
    taken: set[str],
    team_picks: list[tuple[str, str | None]],
    user_picks: list[tuple[str, str | None]],
) -> list[OpponentOption]:
    """Unused champions for when `rank` finds none: those seen in an open role first."""
    open_roles = _open_roles(context, team_picks if kind == "pick" else user_picks)

    def order(champion: str) -> tuple[bool, int, str]:
        played = context.played.get(champion, Counter())
        roles = context.roles.get(champion) or set(played)
        return not roles & open_roles, -played.total(), champion

    return [
        OpponentOption(
            champion_id=champion,
            name=names[champion],
            score=0,
            reasons=[f"No recorded games support this {kind}. It is a guess."],
            estimated_role=(
                _estimate_role(context, champion, team_picks)
                if kind == "pick"
                else None
            ),
        )
        for champion in sorted(names.keys() - taken, key=order)
    ]


def _games_before(games: list[Game], game_id: str | None) -> list[Game]:
    """Games that started before this one; all games if it is not in the history."""
    start = next((g.started_at for g in games if g.game_id == game_id), None)
    return games if start is None else [g for g in games if g.started_at < start]


def choose_action(
    request: OpponentActionRequest, history: History
) -> OpponentActionResponse:
    actions = request.draft.actions
    # Earlier games only lock champions; their drafts may have gaps in the data.
    locks = {
        a.champion_id
        for g in request.completed_games
        for a in g.actions
        if a.kind == "pick" and request.series.fearless
    }
    if any(a.kind == "pick" and a.champion_id in locks for a in actions):
        return OpponentActionResponse(
            status="rejected",
            message="The current draft has a champion picked in an earlier game.",
        )
    taken = locks | {a.champion_id for a in actions}

    def picks(ours: bool) -> list[tuple[str, str | None]]:
        return [
            (a.champion_id, a.role if a.role in ROLES else None)
            for a in actions
            if a.kind == "pick" and (a.team_id == request.team_id) == ours
        ]

    context = build_context(
        _games_before(history.games, request.before_game_id),
        request.team_grid_id,
        request.user_grid_id,
    )
    turn = (context, history.names, request.kind, taken, picks(True), picks(False))
    options = rank(
        *turn,
        sum(a.kind == request.kind and a.team_id == request.team_id for a in actions),
    )[:TOP_K]
    guessed = not options
    if guessed:
        options = _guess(*turn)[:TOP_K]
    if not options:
        return OpponentActionResponse(
            status="rejected", message="No legal champion was found."
        )

    # Guesses have no scores to weigh, so the first one is taken.
    choice = (
        options[0]
        if guessed
        else random.Random(request.seed).choices(
            options, weights=[o.score for o in options]
        )[0]
    )
    # The planner's own rules have the last word on the current draft. They also check
    # earlier games, so the draft is sent as a first game; the locks are handled above.
    result = validate_action(
        ActionValidationRequest(
            series=request.series,
            draft=request.draft.model_copy(update={"game_number": 1}),
            action=DraftAction(
                kind=request.kind,
                team_id=request.team_id,
                champion_id=choice.champion_id,
            ),
        )
    )
    if result.status == "rejected":
        return OpponentActionResponse(
            status="rejected", message=result.rejection.message
        )

    games = context.team.games
    message = None
    if guessed:
        message = "No recorded games support this choice; treat it as a guess."
    elif games < MIN_GAMES:
        message = f"Only {games} games for this team; treat the choice as a guess."
    return OpponentActionResponse(
        status="limited" if message else "ok",
        choice=choice,
        options=options,
        message=message,
    )
