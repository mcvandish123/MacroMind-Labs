"""Top-3 hit rate on the latest games, against "most popular available champion".

Run from apps/apis: uv run python scripts/opponent_backtest.py --games 200
Each game is predicted from games that started before it.
"""

import argparse
from collections import defaultdict

from api.services.ai_coach_opponent import History, build_context, rank


def backtest(history: History, holdout: int) -> dict[str, tuple[int, int, int]]:
    """Return kind -> (engine hits, baseline hits, actions)."""
    series: dict[str, list] = defaultdict(list)
    for game in history.games:
        series[game.series_id].append(game)
    # A series with no repeated pick is treated as Fearless.
    fearless = {}
    for series_id, games in series.items():
        picked = [c for g in games for _, kind, c in g.actions if kind == "pick"]
        fearless[series_id] = len(picked) == len(set(picked))

    totals = {"pick": [0, 0, 0], "ban": [0, 0, 0]}
    start = max(len(history.games) - holdout, 0)
    for game in history.games[start:]:
        earlier = [g for g in history.games if g.started_at < game.started_at]
        locks = set()
        if fearless[game.series_id]:
            locks = {
                c
                for g in series[game.series_id]
                if g.started_at < game.started_at
                for _, kind, c in g.actions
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
                options, key=lambda o: (-context.meta[kind][o.champion_id], o.champion_id)
            )
            totals[kind][0] += actual in [o.champion_id for o in options[:3]]
            totals[kind][1] += actual in [o.champion_id for o in popular[:3]]
            totals[kind][2] += 1
    return {kind: tuple(values) for kind, values in totals.items()}


def main() -> None:
    from api.core.config import settings
    from api.services.ai_coach_opponent import DraftHistoryProvider

    parser = argparse.ArgumentParser()
    parser.add_argument("--games", type=int, default=200)
    args = parser.parse_args()
    history = DraftHistoryProvider(settings.database_url).load()
    for kind, (engine, baseline, total) in backtest(history, args.games).items():
        if total:
            print(
                f"{kind}: engine {engine / total:.1%}, popular {baseline / total:.1%}, "
                f"{total} actions"
            )


if __name__ == "__main__":
    main()
