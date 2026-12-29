"""Top-3 hit rate on verified Fearless matches, against "most popular available champion".

Run from apps/apis: uv run python scripts/opponent_backtest.py --all-fearless-events --games 1000
Choose matches from fearless_events.json (--all-fearless-events, or --fearless-event NAME), by ID
(--fearless-series SERIES_ID), or both. The source data does not identify Fearless format;
inferring it from picks can misclassify regular series, so the list holds only tournaments that an
official source confirms. Each prediction uses all available games that started before it, so
complete prior-game history is still required.

The event names are printed for checking on your own screen. Only the summary may be shared.
"""

import argparse
import json
import random
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path

from api.services.ai_coach_opponent import History, build_context, rank

EVENTS_FILE = Path(__file__).with_name("fearless_events.json")
SECOND_TIER = {"academy", "challenger", "challengers", "cl"}
BY_ID = "Chosen by ID"
SEED = 41
RESAMPLES = 2000
MIN_MATCHES = 10  # with fewer, a resampled margin would look more certain than it is

SERIES_SQL = "select series_id, event, scheduled_start, best_of from grid.series"
NUMBERS_SQL = "select game_id, series_id, game_number from grid.games"


@dataclass(frozen=True)
class FearlessEvent:
    name: str
    event_names: tuple[str, ...]
    start: date
    end: date


@dataclass
class Selection:
    series: dict[str, str] = field(default_factory=dict)  # series ID -> name on our list
    matched: Counter = field(default_factory=Counter)  # (our name, event in the data) -> matches
    unmatched: Counter = field(default_factory=Counter)  # event in the data -> matches
    single_game: int = 0  # best-of-one matches of listed tournaments, left out


@dataclass(frozen=True)
class Choice:
    series_id: str
    kind: str
    game_number: int | None
    rival_hit: bool
    popular_hit: bool
    offered: bool


def simplify(name: str) -> str:
    """Lowercase words and numbers without accents or punctuation, so spellings can be compared."""
    letters = unicodedata.normalize("NFKD", name).casefold()
    plain = "".join(c for c in letters if not unicodedata.combining(c))
    return " ".join(re.findall(r"[^\W\d_]+|\d+", plain))


def load_events(path: Path = EVENTS_FILE) -> list[FearlessEvent]:
    # Times in the data are in UTC, so an evening match in the Americas can fall on the next day.
    return [
        FearlessEvent(
            row["name"],
            tuple(row["event_names"]),
            date.fromisoformat(row["start"]),
            date.fromisoformat(row["end"]) + timedelta(days=1),
        )
        for row in json.loads(path.read_text(encoding="utf-8"))["events"]
    ]


def choose_events(
    events: list[FearlessEvent],
    names: list[str] | None = None,
    first: date | None = None,
    last: date | None = None,
) -> list[FearlessEvent]:
    """Listed tournaments with every word of a name (all without names), cut to the dates."""
    chosen = events
    if names is not None:
        chosen = []
        for name in names:
            words = set(simplify(name).split())
            found = [e for e in events if words and words <= set(simplify(e.name).split())]
            if not found:
                raise ValueError(f"No tournament on the Fearless list is called {name!r}")
            chosen += [e for e in found if e not in chosen]
    cut = [
        FearlessEvent(
            e.name,
            e.event_names,
            max(e.start, first or e.start),
            min(e.end, last or e.end),
        )
        for e in chosen
    ]
    return [e for e in cut if e.start <= e.end]


def _names_match(event: FearlessEvent, data_name: str) -> bool:
    words = simplify(data_name)
    if SECOND_TIER & set(words.split()):
        return False
    return any(f" {simplify(name)} " in f" {words} " for name in event.event_names)


def select_series(
    history: History,
    events: list[FearlessEvent],
    series_rows: list[dict],
    game_numbers: dict[str, int],
) -> Selection:
    """Matches of the given tournaments. Best-of-one matches have no Fearless effect."""
    starts: dict[str, date] = {}
    highest: dict[str, int] = {}
    for game in history.games:  # oldest first
        starts.setdefault(game.series_id, game.started_at.date())
        number = game_numbers.get(game.game_id) or 1
        highest[game.series_id] = max(number, highest.get(game.series_id, 1))

    selection = Selection()
    for row in series_rows:
        series_id = row["series_id"]
        if series_id not in starts:
            continue
        scheduled = row["scheduled_start"]
        day = scheduled.date() if scheduled else starts[series_id]
        event = next(
            (e for e in events if e.start <= day <= e.end and _names_match(e, row["event"])),
            None,
        )
        if event is None:
            selection.unmatched[row["event"]] += 1
        elif max(row["best_of"] or 1, highest[series_id]) == 1:
            selection.single_game += 1
        else:
            selection.series[series_id] = event.name
            selection.matched[event.name, row["event"]] += 1
    return selection


def tested_games(history: History, holdout: int, series_ids: set[str]) -> list:
    """The latest games of the chosen matches, oldest first."""
    return sorted(
        (game for game in history.games if game.series_id in series_ids),
        key=lambda game: game.started_at,
    )[-holdout:]


def backtest(
    history: History,
    holdout: int,
    fearless_series_ids: set[str],
    game_numbers: dict[str, int] | None = None,
    progress: Callable[[int, int], None] | None = None,
) -> list[Choice]:
    """Predict every pick and ban in the latest games of the given matches."""
    if holdout <= 0:
        raise ValueError("holdout must be a positive integer")
    normalized_series_ids = {series_id.strip() for series_id in fearless_series_ids}
    if not normalized_series_ids or "" in normalized_series_ids:
        raise ValueError("at least one non-empty Fearless series ID is required")

    series: dict[str, list] = defaultdict(list)
    for game in history.games:
        series[game.series_id].append(game)
    unknown_series_ids = normalized_series_ids - series.keys()
    if unknown_series_ids:
        raise ValueError(
            f"Unknown Fearless series ID(s): {', '.join(sorted(unknown_series_ids))}"
        )

    eligible_games = tested_games(history, holdout, normalized_series_ids)
    choices = []
    for done, game in enumerate(eligible_games, start=1):
        earlier = [g for g in history.games if g.started_at < game.started_at]
        locks = {
            champion_id
            for previous_game in series[game.series_id]
            if previous_game.started_at < game.started_at
            for _, kind, champion_id in previous_game.actions
            if kind == "pick"
        }
        contexts = {
            team: build_context(earlier, team, other)
            for team, other in (game.team_ids, game.team_ids[::-1])
        }
        for index, (team, kind, actual) in enumerate(game.actions):
            if team not in contexts:
                continue
            context = contexts[team]
            before = game.actions[:index]
            taken = locks | {c for _, _, c in before}
            ours = [(c, None) for t, k, c in before if k == "pick" and t == team]
            theirs = [(c, None) for t, k, c in before if k == "pick" and t != team]
            count = sum(t == team and k == kind for t, k, _ in before)
            options = rank(context, history.names, kind, taken, ours, theirs, count)
            # The baseline gets the same legality and role filter, so only scoring differs.
            popular = sorted(
                options,
                key=lambda o: (-context.meta[kind][o.champion_id], o.champion_id),
            )
            choices.append(
                Choice(
                    series_id=game.series_id,
                    kind=kind,
                    game_number=(game_numbers or {}).get(game.game_id),
                    rival_hit=actual in [o.champion_id for o in options[:3]],
                    popular_hit=actual in [o.champion_id for o in popular[:3]],
                    offered=actual in [o.champion_id for o in options],
                )
            )
        if progress:
            progress(done, len(eligible_games))
    return choices


def margin_of_error(choices: list[Choice], seed: int = SEED) -> tuple[float, float] | None:
    """95% range for rival minus popular hit rate, or None with too few matches.

    Choices within a match depend on each other, so whole matches are resampled.
    """
    matches: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for choice in choices:
        matches[choice.series_id][0] += choice.rival_hit - choice.popular_hit
        matches[choice.series_id][1] += 1
    if len(matches) < MIN_MATCHES:
        return None
    totals = list(matches.values())
    generator = random.Random(seed)
    differences = []
    for _ in range(RESAMPLES):
        sample = generator.choices(totals, k=len(totals))
        differences.append(sum(d for d, _ in sample) / sum(n for _, n in sample))
    differences.sort()
    tail = round(RESAMPLES * 0.025)
    return differences[tail], differences[-tail - 1]


def repeated_pick_series(history: History, series_ids: set[str]) -> set[str]:
    """Matches in which a champion was picked twice, which Fearless does not allow."""
    picks: dict[str, Counter] = defaultdict(Counter)
    for game in history.games:
        if game.series_id in series_ids:
            picks[game.series_id].update(c for _, kind, c in game.actions if kind == "pick")
    return {series_id for series_id, counts in picks.items() if max(counts.values(), default=0) > 1}


def games_with_missing_locks(
    history: History, games: list, game_numbers: dict[str, int]
) -> int:
    """Tested games after a gap: some locked champions are unknown for them."""
    known: dict[str, set[int]] = defaultdict(set)
    for game in history.games:
        if game.actions and game.game_id in game_numbers:
            known[game.series_id].add(game_numbers[game.game_id])
    return sum(
        not set(range(1, game_numbers.get(game.game_id, 1))) <= known[game.series_id]
        for game in games
    )


def _line(label: str, choices: list[Choice]) -> str:
    total = len(choices)
    rival = sum(c.rival_hit for c in choices) / total
    popular = sum(c.popular_hit for c in choices) / total
    missing = sum(not c.offered for c in choices)
    margin = margin_of_error(choices)
    if margin is None:
        verdict = f"too few matches for a margin (under {MIN_MATCHES})"
    else:
        low, high = margin
        verdict = f"95% margin {low * 100:+.1f} to {high * 100:+.1f}"
        if low <= 0 <= high:
            verdict += ", no clear difference"
    return (
        f"  {label}: {total} choices, rival {rival:.1%}, popular {popular:.1%}, "
        f"difference {(rival - popular) * 100:+.1f} points ({verdict}); "
        f"never offered {missing} ({missing / total:.1%})"
    )


def summary(
    choices: list[Choice],
    names: dict[str, str],
    repeated: set[str],
    missing_locks: int = 0,
) -> str:
    """Numbers and names from our own list only, so it is safe to share."""
    tested = Counter(names[s] for s in {c.series_id for c in choices})
    lines = ["Matches tested:"]
    lines += [f"  {name}: {count}" for name, count in sorted(tested.items())]
    for kind in ("pick", "ban"):
        of_kind = [c for c in choices if c.kind == kind]
        if not of_kind:
            continue
        lines += [f"{kind.title()}s, top-3 hit rate:", _line("Total", of_kind)]
        numbers = {c.game_number for c in of_kind}
        for number in sorted(numbers, key=lambda n: (n is None, n)):
            label = f"Game {number}" if number else "Game number unknown"
            lines.append(_line(label, [c for c in of_kind if c.game_number == number]))
    if missing_locks:
        lines.append(
            f"Note: {missing_locks} tested games come after a game that is missing from the data, "
            "so some locked champions are unknown."
        )
    warnings = Counter(names[s] for s in repeated)
    lines.append(f"Matches in which a champion was picked twice: {warnings.total()}")
    lines += [
        f"  WARNING: {name}: {count} of {tested[name]}. The tournament list may be wrong here."
        for name, count in sorted(warnings.items())
    ]
    return "\n".join(lines)


def selection_report(selection: Selection) -> str:
    lines = ["CHECK ON YOUR OWN SCREEN, DO NOT SHARE: event names in the data"]
    for (name, event), count in sorted(selection.matched.items()):
        lines.append(f"  {name} <- {event}: {count} matches")
    lines.append(f"Best-of-one matches left out: {selection.single_game}")
    lines.append("Not chosen:")
    for event, count in sorted(selection.unmatched.items()):
        lines.append(f"  {event}: {count} matches")
    return "\n".join(lines)


def main() -> None:
    from api.core.config import settings
    from api.services.ai_coach_opponent import DraftHistoryProvider

    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--games", type=_positive_int, default=200, help="test only the latest games"
    )
    parser.add_argument(
        "--fearless-series",
        action="append",
        type=_non_empty_series_id,
        default=[],
        metavar="SERIES_ID",
        help="externally verified Fearless series ID; repeat for multiple series",
    )
    which = parser.add_mutually_exclusive_group()
    which.add_argument(
        "--all-fearless-events",
        action="store_true",
        help="every tournament in fearless_events.json",
    )
    which.add_argument(
        "--fearless-event",
        action="append",
        metavar="NAME",
        help='tournaments in fearless_events.json with these words, like "LCK 2025"; repeatable',
    )
    parser.add_argument(
        "--from",
        dest="first",
        type=date.fromisoformat,
        metavar="YYYY-MM-DD",
        help="first date for the tournaments",
    )
    parser.add_argument(
        "--to",
        dest="last",
        type=date.fromisoformat,
        metavar="YYYY-MM-DD",
        help="last date for the tournaments",
    )
    args = parser.parse_args()

    events: list[FearlessEvent] = []
    if args.all_fearless_events or args.fearless_event:
        try:
            events = choose_events(load_events(), args.fearless_event, args.first, args.last)
        except ValueError as error:
            parser.error(str(error))
        if not events:
            parser.error("no tournament on the Fearless list falls within these dates")
    elif args.first or args.last:
        parser.error("--from and --to need --all-fearless-events or --fearless-event")
    if not events and not args.fearless_series:
        parser.error("choose matches with a tournament option or --fearless-series")

    provider = DraftHistoryProvider(settings.database_url)
    history = provider.load()
    game_numbers = {row["game_id"]: row["game_number"] for row in provider._query(NUMBERS_SQL)}
    names = dict.fromkeys(args.fearless_series, BY_ID)
    if events:
        selection = select_series(history, events, provider._query(SERIES_SQL), game_numbers)
        print(selection_report(selection), end="\n\n")
        names |= selection.series
    if not names:
        sys.exit("No match in the data belongs to the chosen tournaments.")

    choices = backtest(history, args.games, set(names), game_numbers, _show_progress)
    if not choices:
        sys.exit("The chosen matches have no recorded draft.")
    tested = {c.series_id for c in choices}
    games = tested_games(history, args.games, set(names))
    print("SUMMARY, SAFE TO SHARE")
    print(
        summary(
            choices,
            names,
            repeated_pick_series(history, tested),
            games_with_missing_locks(history, games, game_numbers),
        )
    )


def _show_progress(done: int, total: int) -> None:
    if done % 10 == 0 or done == total:
        print(f"{done} of {total} games", file=sys.stderr, flush=True)


def _positive_int(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError("must be an integer") from error
    if parsed <= 0:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return parsed


def _non_empty_series_id(value: str) -> str:
    series_id = value.strip()
    if not series_id:
        raise argparse.ArgumentTypeError("must not be empty")
    return series_id


if __name__ == "__main__":
    main()
