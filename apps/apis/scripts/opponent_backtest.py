"""Top-3 hit rate on verified Fearless series, against "most popular available champion".

Run from apps/apis: uv run python scripts/opponent_backtest.py --fearless-series SERIES_ID --games 200
Pass --fearless-series once per externally verified Fearless series. The source data does not
identify Fearless format; inferring it from picks can misclassify regular series. Each prediction
uses all available games that started before it, so complete prior-game history is still required.
"""

import argparse
from collections import defaultdict

from api.services.ai_coach_opponent import History, build_context, rank


def backtest(
    history: History, holdout: int, fearless_series_ids: set[str]
) -> dict[str, tuple[int, int, int]]:
    """Return kind -> (engine hits, baseline hits, actions)."""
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

    eligible_games = sorted(
        (game for game in history.games if game.series_id in normalized_series_ids),
        key=lambda game: game.started_at,
    )[-holdout:]
    totals = {"pick": [0, 0, 0], "ban": [0, 0, 0]}
    for game in eligible_games:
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
            totals[kind][0] += actual in [o.champion_id for o in options[:3]]
            totals[kind][1] += actual in [o.champion_id for o in popular[:3]]
            totals[kind][2] += 1
    return {kind: tuple(values) for kind, values in totals.items()}


def main() -> None:
    from api.core.config import settings
    from api.services.ai_coach_opponent import DraftHistoryProvider

    parser = argparse.ArgumentParser()
    parser.add_argument("--games", type=_positive_int, default=200)
    parser.add_argument(
        "--fearless-series",
        action="append",
        type=_non_empty_series_id,
        required=True,
        metavar="SERIES_ID",
        help="externally verified Fearless series ID; repeat for multiple series",
    )
    args = parser.parse_args()
    history = DraftHistoryProvider(settings.database_url).load()
    results = backtest(history, args.games, set(args.fearless_series))
    for kind, (engine, baseline, total) in results.items():
        if total:
            print(
                f"{kind}: engine {engine / total:.1%}, popular {baseline / total:.1%}, "
                f"{total} actions"
            )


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