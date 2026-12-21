import json
from compression import zstd

from scripts.load_grid import assign_roles, build_rows

# Synthetic data only: no GRID records in tests.
# Map units: (0, 0) is the bottom-left corner; top lane runs along the top-left, bot lane along the bottom-right.
TOP, JG, MID, BOT, SUP = (
    (1500, 13000),
    (4000, 8000),
    (7400, 7600),
    (13000, 1800),
    (12500, 2000),
)


def _p(pid, pos, camps=0, items=()):
    return {"id": pid, "items": list(items), "camps": camps, "pos": pos}


def test_assign_roles_standard_lanes():
    team = [
        _p("a", MID),
        _p("b", SUP, items=["World Atlas"]),
        _p("c", TOP),
        _p("d", JG, camps=9),
        _p("e", BOT),
    ]
    assert assign_roles(team) == {
        "a": "Mid",
        "b": "Support",
        "c": "Top",
        "d": "Jungle",
        "e": "Bot",
    }


def test_assign_roles_lane_swap_keeps_bot_with_support():
    # bot duo starts in top lane, top laner goes bot
    team = [
        _p("top", BOT),
        _p("jg", JG, camps=5),
        _p("mid", MID),
        _p("adc", TOP),
        _p("sup", (2000, 12500), items=["Bloodsong"]),
    ]
    assert assign_roles(team) == {
        "top": "Top",
        "jg": "Jungle",
        "mid": "Mid",
        "adc": "Bot",
        "sup": "Support",
    }


def test_assign_roles_unclear_signals_give_no_roles():
    two_supports = [
        _p("a", MID, items=["World Atlas"]),
        _p("b", SUP, items=["Dream Maker"]),
        _p("c", TOP),
        _p("d", JG, camps=4),
        _p("e", BOT),
    ]
    no_camps = [
        _p("a", MID),
        _p("b", SUP, items=["World Atlas"]),
        _p("c", TOP),
        _p("d", JG),
        _p("e", BOT),
    ]
    missing_pos = [
        _p("a", None),
        _p("b", SUP, items=["World Atlas"]),
        _p("c", TOP),
        _p("d", JG, camps=4),
        _p("e", BOT),
    ]
    assert (
        assign_roles(two_supports)
        == assign_roles(no_camps)
        == assign_roles(missing_pos)
        == {}
    )


def _team(team_id, side, prefix, champs, positions=None):
    return {
        "id": team_id,
        "name": f"Team {team_id} ",
        "side": side,
        "players": [
            {
                "id": f"{prefix}{i}",
                "name": f"{prefix}{i} ",
                "character": {"id": c, "name": c.upper()} if c else {},
                "kills": i,
                "deaths": 1,
                "killAssistsGiven": 2,
                "damageDealt": 100,
                "visionScore": 9.5,
                "netWorth": 500,
                "totalMoneyEarned": 9000,
                "inventory": {"items": [{"name": "World Atlas"}] if i == 4 else []},
                **(
                    {"position": {"x": positions[i][0], "y": positions[i][1]}}
                    if positions
                    else {}
                ),
            }
            for i, c in enumerate(champs)
        ],
    }


def _write_events(path, sessions):
    with zstd.open(path, "wt", encoding="utf-8") as f:
        for events in sessions:
            f.write(json.dumps({"events": [{"type": "grid-started-feed"}]}) + "\n")
            for event in events:
                f.write(json.dumps({"events": [event]}) + "\n")


def _write_csv(path, header, rows):
    path.write_text("\n".join([header, *rows]) + "\n", encoding="utf-8")


def _data_dir(tmp_path):
    (tmp_path / "meta").mkdir()
    (tmp_path / "lol").mkdir()
    _write_csv(
        tmp_path / "meta" / "teams.csv",
        "title,team_id,name",
        ["lol,1,Alpha", "lol,2,Bravo", "val,9,Valo"],
    )
    _write_csv(
        tmp_path / "meta" / "characters.csv",
        "title,character_id,name",
        ["lol,a,Aatrox"],
    )
    _write_csv(
        tmp_path / "meta" / "players.csv",
        "title,player_id,name,latest_team_id",
        ["lol,p0,P0,1"],
    )
    _write_csv(
        tmp_path / "lol" / "series.csv",
        "series_id,event,stage,scheduled_start,teams,file",
        ["s1,LCS,Groups,2026-01-01T00:00:00Z,Alpha vs Bravo,lol/events_s1.jsonl.zst"],
    )
    _write_csv(
        tmp_path / "meta" / "games.csv",
        "title,series_id,game_id,game_number,patch,started_at,winner_team_id,team1_id,team1_name,team1_side,"
        "team2_id,team2_name,team2_side,session,session_valid",
        ["lol,s1,g1,1,16.1,2026-01-01T00:10:00Z,1,1,Alpha,blue,2,Bravo,red,1,True"],
    )
    blue = ["b", "c", "d", "e", "f"]
    red = ["a", "", "g", "h", "i"]
    laning = {
        "games": [
            {
                "id": "g1",
                "clock": {"currentSeconds": 200},
                "teams": [_team("1", "blue", "p", blue, [TOP, JG, MID, BOT, SUP])],
            }
        ]
    }

    def snapshot(seconds, **stats):
        player = {"id": "p2", **stats}
        clock = {"currentSeconds": seconds}
        teams = [{"id": "1", "players": [player]}]
        return {
            "type": "x",
            "seriesState": {"games": [{"id": "g1", "clock": clock, "teams": teams}]},
        }

    def kill(killer, *assists):
        received = [{"playerId": a} for a in assists]
        delta = {"game": {"killAssistsReceivedFromPlayer": received}}
        actor = {"id": killer, "stateDelta": delta}
        return {"type": "player-killed-player", "actor": actor}

    creeps = [
        {"unitName": "minion", "count": 100},
        {"unitName": "neutralMinion", "count": 20},
        {"unitName": "ward", "count": 7},
    ]
    final = {
        "format": "best-of-3",
        "games": [
            {
                "id": "g1",
                "clock": {"currentSeconds": 1800},
                "draftActions": [
                    {
                        "sequenceNumber": 1,
                        "type": "ban",
                        "drafter": {"id": "1"},
                        "draftable": {"id": "z", "name": "Zed"},
                    },
                    {
                        "sequenceNumber": 2,
                        "type": "pick",
                        "drafter": {"id": "2"},
                        "draftable": {"id": "a", "name": "Aatrox"},
                    },
                ],
                "teams": [_team("1", "blue", "p", blue), _team("2", "red", "q", red)],
            }
        ],
    }
    session_1 = [
        {"type": "series-started-game", "target": {"id": "g1"}},
        *[{"type": "player-killed-BTierNPC", "actor": {"id": "p1"}}] * 3,
        {"type": "x", "seriesState": laning},
        kill("p2", "p1"),
        kill("q0"),
        snapshot(840, unitKills=creeps),
        snapshot(898, totalMoneyEarned=5000),
        snapshot(910, totalMoneyEarned=5100),
        snapshot(1030, unitKills=[], totalMoneyEarned=7000),
        {"type": "y", "includesFullState": True, "seriesState": final},
    ]
    fragment = [
        {
            "type": "y",
            "includesFullState": True,
            "seriesState": {
                "games": [{"id": "g-junk", "draftActions": [], "teams": []}]
            },
        }
    ]
    _write_events(tmp_path / "lol" / "events_s1.jsonl.zst", [session_1, fragment])
    return tmp_path


def test_build_rows(tmp_path):
    rows = build_rows(_data_dir(tmp_path))

    assert rows["series"] == [("s1", "LCS", "Groups", "2026-01-01T00:00:00Z", 3)]
    assert rows["games"] == [
        ("g1", "s1", 1, "16.1", "2026-01-01T00:10:00Z", True, "1", "1", "2", 1800)
    ]
    assert dict(rows["teams"]) == {
        "1": "Alpha",
        "2": "Bravo",
    }  # VALORANT rows filtered out

    by_player = {r[1]: r for r in rows["game_players"]}
    assert len(by_player) == 10  # second feed session ignored
    assert [by_player[f"p{i}"][4] for i in range(5)] == [
        "Top",
        "Jungle",
        "Mid",
        "Bot",
        "Support",
    ]
    assert by_player["q0"][4] is None  # no laning positions for this team: no guess
    assert by_player["p0"][6] is True and by_player["q0"][6] is False
    assert by_player["q1"][5] is None  # blank champion stays empty, not ""
    # Stats at 15:00 come from the nearest snapshot in range, and wards are not creep score.
    assert by_player["p2"][7:] == (2, 1, 2, 100, 9.5, 500, 9000, 5000, 120, True)
    assert by_player["p3"][11 + 3 :] == (None, None, False)  # no snapshot: no guess
    assert {p for p, r in by_player.items() if r[-1]} == {"p1", "p2"}

    players = {r[0]: r for r in rows["players"]}
    assert players["p0"] == ("p0", "P0", "1", "Top")
    assert players["q3"] == (
        "q3",
        "q3",
        "2",
        None,
    )  # unknown player added from the game, name trimmed

    assert rows["draft_actions"] == [
        ("g1", 1, "1", "ban", "z"),
        ("g1", 2, "2", "pick", "a"),
    ]
    assert (
        dict(rows["champions"])["z"] == "Zed"
    )  # banned-only champion still gets a row
