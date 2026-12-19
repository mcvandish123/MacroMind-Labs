"""Load GRID League of Legends data into the Supabase `grid` schema.

Run from apps/apis:  uv run python scripts/load_grid.py
Reads STL_DATA_DIR on this machine and replaces every row in the grid tables.
Only derived rows are stored (no raw events or positions), per the GRID data license.
"""

import csv
import json
import math
import os
import re
import statistics
from collections import Counter, defaultdict
from compression import zstd
from pathlib import Path

ROLES = ("Top", "Jungle", "Mid", "Bot", "Support")
TABLES = (
    "teams",
    "champions",
    "players",
    "series",
    "games",
    "game_players",
    "draft_actions",
)
# GRID's player order is not a role order and it has no role field, so roles are inferred per game.
SUPPORT_ITEM = re.compile(
    r"World Atlas|Runic Compass|Bounty of Worlds|Celestial Opposition|Dream Maker|"
    r"Zaz'Zak's Realmspike|Solstice Sleigh|Bloodsong"
)
JUNGLE_EVENTS = (
    "player-killed-ATierNPC",
    "player-killed-BTierNPC",
    "player-completed-slayRiftScuttlerTop",
    "player-completed-slayRiftScuttlerBot",
)
LANING_SECONDS = (120, 270)  # early laning: lanes are set, before the first rotations


def assign_roles(players: list[dict]) -> dict[str, str]:
    """Roles for one team in one game, or {} when the signals are unclear.

    Each player: {"id", "items": [names], "camps": int, "pos": (x, y) | None}.
    Support holds the support item; jungle takes the most camps; of the three laners, mid is nearest
    the mid-lane diagonal (x == y) and bot stays with the support, which survives lane swaps.
    """
    supports = [p for p in players if any(SUPPORT_ITEM.search(i) for i in p["items"])]
    if (
        len(players) != 5
        or len(supports) != 1
        or any(p["pos"] is None for p in players)
    ):
        return {}
    support = supports[0]
    rest = sorted((p for p in players if p is not support), key=lambda p: -p["camps"])
    jungle, laners = rest[0], rest[1:]
    if jungle["camps"] == 0 or jungle["camps"] == laners[0]["camps"]:
        return {}
    mid = min(laners, key=lambda p: abs(p["pos"][0] - p["pos"][1]))
    bot = min(
        (p for p in laners if p is not mid),
        key=lambda p: math.dist(p["pos"], support["pos"]),
    )
    top = next(p for p in laners if p is not mid and p is not bot)
    return {
        top["id"]: "Top",
        jungle["id"]: "Jungle",
        mid["id"]: "Mid",
        bot["id"]: "Bot",
        support["id"]: "Support",
    }


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as f:
        return [
            {k: (v or "").strip() for k, v in row.items()}
            for row in csv.DictReader(f)
            if row.get("title", "lol") == "lol"
        ]


def read_series(path: str) -> tuple[dict | None, Counter, dict]:
    """Final full state of the first feed session (a later session is a fragment), plus role signals:
    jungle camps per (game, player) and median laning-phase position per (game, player)."""
    state, feeds, game_id = None, 0, None
    camps: Counter = Counter()
    samples: dict = defaultdict(list)
    with zstd.open(path, "rt", encoding="utf-8") as f:
        for line in f:
            events = json.loads(line)["events"]
            if any(e["type"] == "grid-started-feed" for e in events):
                feeds += 1
                if feeds > 1:
                    break
            for event in events:
                if event["type"] == "series-started-game":
                    game_id = event["target"]["id"]
                elif event["type"] in JUNGLE_EVENTS:
                    camps[(game_id, event["actor"]["id"])] += 1
                series_state = event.get("seriesState") or {}
                for g in series_state.get("games") or []:
                    if (
                        LANING_SECONDS[0]
                        <= ((g.get("clock") or {}).get("currentSeconds") or -1)
                        <= LANING_SECONDS[1]
                    ):
                        for t in g.get("teams") or []:
                            for p in t.get("players") or []:
                                if pos := p.get("position"):
                                    samples[(g["id"], p["id"])].append(
                                        (pos["x"], pos["y"])
                                    )
                if event.get("includesFullState") and series_state.get("games"):
                    state = series_state
    positions = {
        key: (
            statistics.median(x for x, _ in pts),
            statistics.median(y for _, y in pts),
        )
        for key, pts in samples.items()
    }
    return state, camps, positions


def build_rows(data_dir: str | Path) -> dict[str, list[tuple]]:
    data = Path(data_dir)
    teams = {r["team_id"]: r["name"] for r in read_csv(data / "meta" / "teams.csv")}
    champions = {
        r["character_id"]: r["name"] for r in read_csv(data / "meta" / "characters.csv")
    }
    players = {
        r["player_id"]: [r["name"], r["latest_team_id"] or None]
        for r in read_csv(data / "meta" / "players.csv")
    }
    series = {r["series_id"]: r for r in read_csv(data / "lol" / "series.csv")}
    games = {
        r["game_id"]: r
        for r in read_csv(data / "meta" / "games.csv")
        if r["series_id"] in series and r["session"] == "1"
    }
    for g in games.values():
        for n in (1, 2):
            teams.setdefault(g[f"team{n}_id"], g[f"team{n}_name"])

    best_of: dict[str, int | None] = {}
    game_players: list[tuple] = []
    draft_actions: list[tuple] = []
    player_roles: dict[str, Counter] = defaultdict(Counter)

    for series_id, s in series.items():
        state, camps, positions = read_series(str(data / s["file"]))
        if state is None:
            continue
        fmt = state.get("format") or ""
        best_of[series_id] = (
            int(fmt.rsplit("-", 1)[1]) if fmt.startswith("best-of-") else None
        )
        for g in state["games"]:
            game = games.get(g["id"])
            if game is None:
                continue
            for a in g.get("draftActions") or []:
                champ = a.get("draftable") or {}
                if champ.get("id"):
                    champions.setdefault(champ["id"], champ.get("name") or champ["id"])
                teams.setdefault(a["drafter"]["id"], a["drafter"]["id"])
                draft_actions.append(
                    (
                        g["id"],
                        a["sequenceNumber"],
                        a["drafter"]["id"],
                        a["type"],
                        champ.get("id") or None,
                    )
                )
            for t in g["teams"]:
                teams.setdefault(t["id"], t["name"].strip())
                roles = assign_roles(
                    [
                        {
                            "id": p["id"],
                            "items": [
                                i["name"]
                                for i in (p.get("inventory") or {}).get("items", [])
                            ],
                            "camps": camps[(g["id"], p["id"])],
                            "pos": positions.get((g["id"], p["id"])),
                        }
                        for p in t["players"]
                    ]
                )
                for p in t["players"]:
                    role = roles.get(p["id"])
                    character = p.get("character") or {}
                    champ_id = character.get("id") or None
                    if champ_id:
                        champions.setdefault(
                            champ_id, character.get("name") or champ_id
                        )
                    players.setdefault(p["id"], [p["name"].strip(), t["id"]])
                    if role:
                        player_roles[p["id"]][role] += 1
                    game_players.append(
                        (
                            g["id"],
                            p["id"],
                            t["id"],
                            t.get("side"),
                            role,
                            champ_id,
                            game["winner_team_id"] == t["id"]
                            if game["winner_team_id"]
                            else None,
                            p.get("kills"),
                            p.get("deaths"),
                            p.get("killAssistsGiven"),
                            p.get("damageDealt"),
                            p.get("visionScore"),
                            p.get("netWorth"),
                        )
                    )

    def side_team(g: dict, side: str) -> str | None:
        return next(
            (g[f"team{n}_id"] for n in (1, 2) if g[f"team{n}_side"] == side), None
        )

    return {
        "teams": sorted(teams.items()),
        "champions": sorted(champions.items()),
        "players": [
            (
                pid,
                name,
                team_id if team_id in teams else None,
                roles.most_common(1)[0][0]
                if (roles := player_roles.get(pid))
                else None,
            )
            for pid, (name, team_id) in sorted(players.items())
        ],
        "series": [
            (
                sid,
                s["event"],
                s["stage"] or None,
                s["scheduled_start"] or None,
                best_of.get(sid),
            )
            for sid, s in sorted(series.items())
        ],
        "games": [
            (
                gid,
                g["series_id"],
                int(g["game_number"]),
                g["patch"] or None,
                g["started_at"] or None,
                g["session_valid"] != "False",
                g["winner_team_id"] or None,
                side_team(g, "blue"),
                side_team(g, "red"),
            )
            for gid, g in sorted(games.items())
        ],
        "game_players": game_players,
        "draft_actions": draft_actions,
    }


COLUMNS = {
    "teams": "team_id, name",
    "champions": "champion_id, name",
    "players": "player_id, name, team_id, role",
    "series": "series_id, event, stage, scheduled_start, best_of",
    "games": "game_id, series_id, game_number, patch, started_at, valid, winner_team_id, blue_team_id, red_team_id",
    "game_players": "game_id, player_id, team_id, side, role, champion_id, win, kills, deaths, assists, "
    "damage_dealt, vision_score, net_worth",
    "draft_actions": "game_id, seq, team_id, action, champion_id",
}


def load(rows: dict[str, list[tuple]], database_url: str) -> None:
    import psycopg

    with (
        psycopg.connect(database_url, prepare_threshold=None) as conn,
        conn.cursor() as cur,
    ):
        cur.execute(
            Path(__file__)
            .parent.parent.joinpath("sql", "001_grid_schema.sql")
            .read_text(encoding="utf-8")
        )
        cur.execute("truncate " + ", ".join(f"grid.{t}" for t in TABLES))
        for table in TABLES:  # parents before children, for the foreign keys
            with cur.copy(f"copy grid.{table} ({COLUMNS[table]}) from stdin") as copy:
                for row in rows[table]:
                    copy.write_row(row)
    # one transaction: on any error nothing is replaced


def main() -> None:
    from api.core.config import settings

    if not settings.database_url:
        raise SystemExit("DATABASE_URL is not set in apps/apis/.env")
    rows = build_rows(os.path.abspath(settings.stl_data_dir))
    load(rows, settings.database_url)
    print({table: len(rows[table]) for table in TABLES})


if __name__ == "__main__":
    main()
