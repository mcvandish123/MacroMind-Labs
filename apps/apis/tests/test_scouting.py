import json
from compression import zstd
from pathlib import Path

import pytest

from api.schemas.scouting import ScoutingSeriesData
from api.services.data_loader import GridDataLoader


def make_draft_actions() -> list[dict]:
    actions = []
    sequence = 1
    for kind in ("ban", "pick"):
        for team_id in ("grid-team-a", "grid-team-b"):
            for index in range(5):
                actions.append(
                    {
                        "id": f"{kind}-{team_id}-{index}",
                        "sequenceNumber": sequence,
                        "type": kind,
                        "drafter": {"id": team_id, "type": "team"},
                        "draftable": {
                            "id": f"{kind}-champion-{team_id}-{index}",
                            "name": f"{kind.title()} Champion {index}",
                            "type": "character",
                        },
                    }
                )
                sequence += 1
    return actions


def make_game(game_id: str = "grid-game-1", finished: bool = True) -> dict:
    return {
        "id": game_id,
        "startedAt": "2026-03-01T10:00:00Z",
        "finished": finished,
        "teams": [
            {
                "id": "grid-team-a",
                "name": "Cloud9",
                "side": "blue",
                "won": True,
            },
            {
                "id": "grid-team-b",
                "name": "Opponent",
                "side": "red",
                "won": False,
            },
        ],
        "draftActions": make_draft_actions(),
    }


def make_state(valid: bool = True, games: list[dict] | None = None) -> dict:
    return {
        "id": "grid-series-1",
        "valid": valid,
        "games": [make_game()] if games is None else games,
    }


def make_envelope(sequence: int, events: list[dict]) -> dict:
    return {
        "seriesId": "grid-series-1",
        "sequenceNumber": sequence,
        "events": events,
    }


def write_index(data_dir: Path, file_path: str = "lol/events_grid-series-1_grid.jsonl.zst") -> None:
    index_path = data_dir / "lol" / "series.csv"
    index_path.parent.mkdir(parents=True, exist_ok=True)
    index_path.write_text(
        "series_id,event,stage,scheduled_start,teams,file\n"
        f"grid-series-1,Test Event,Final,2026-03-01T09:00:00Z,Cloud9 vs Opponent,{file_path}\n",
        encoding="utf-8",
    )


def write_feed(data_dir: Path, envelopes: list[dict]) -> None:
    feed_path = data_dir / "lol" / "events_grid-series-1_grid.jsonl.zst"
    feed_path.parent.mkdir(parents=True, exist_ok=True)
    with zstd.open(feed_path, "wt", encoding="utf-8") as feed:
        for envelope in envelopes:
            feed.write(json.dumps(envelope) + "\n")


def valid_session_envelopes(
    *,
    state: dict | None = None,
    include_partial_after_full: bool = False,
    end_session: bool = True,
) -> list[dict]:
    state = make_state() if state is None else state
    envelopes = [
        make_envelope(
            1,
            [
                {
                    "type": "grid-started-feed",
                    "includesFullState": True,
                    "seriesState": None,
                }
            ],
        )
    ]
    envelopes.append(
        make_envelope(
            2,
            [{"type": "series-updated-series", "includesFullState": True, "seriesState": state}],
        )
    )
    if include_partial_after_full:
        envelopes.extend(
            [
                make_envelope(
                    3,
                    [{"type": "series-updated-series", "includesFullState": True, "seriesState": state}],
                ),
                make_envelope(
                    4,
                    [
                        {
                            "type": "series-updated-series",
                            "includesFullState": False,
                            "seriesState": {"id": "grid-series-1", "games": []},
                        }
                    ],
                ),
            ]
        )
    if end_session:
        envelopes.append(
            make_envelope(
                5 if include_partial_after_full else 3,
                [
                    {
                        "type": "grid-ended-feed",
                        "includesFullState": True,
                        "seriesState": None,
                    }
                ],
            )
        )
    return envelopes


@pytest.fixture
def data_dir(tmp_path: Path) -> Path:
    write_index(tmp_path)
    return tmp_path


def test_loads_finished_draft_from_latest_full_state_and_ignores_partial_state(
    data_dir: Path,
) -> None:
    write_feed(
        data_dir,
        valid_session_envelopes(include_partial_after_full=True),
    )

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert result.status == "partial"
    assert result.metadata_available is False
    assert result.valid_session_count == 1
    assert len(result.games) == 1
    game = result.games[0]
    assert game.game_id == "grid-game-1"
    assert game.winner_team_id == "grid-team-a"
    assert game.teams[0].side == "blue"
    assert len(game.draft_actions) == 20
    assert game.draft_coverage == "complete"
    assert any("Optional GRID metadata tables" in warning for warning in result.warnings)


def test_repeated_draft_action_ids_are_deduplicated_and_marked_partial(data_dir: Path) -> None:
    state = make_state()
    actions = state["games"][0]["draftActions"]
    state["games"][0]["draftActions"] = [*actions, actions[0]]
    write_feed(data_dir, valid_session_envelopes(state=state))

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert len(result.games[0].draft_actions) == 20
    assert result.games[0].draft_coverage == "partial"
    assert any("repeated draft action was ignored" in warning for warning in result.warnings)


def test_draft_with_one_skipped_ban_is_complete(data_dir: Path) -> None:
    state = make_state()
    actions = state["games"][0]["draftActions"]
    actions[:] = [
        action
        for action in actions
        if not (action["type"] == "ban" and action["drafter"]["id"] == "grid-team-a")
        or action["sequenceNumber"] != 1
    ]
    write_feed(data_dir, valid_session_envelopes(state=state))

    game = GridDataLoader(data_dir).load_series("grid-series-1").games[0]

    assert len(game.draft_actions) == 19
    assert game.draft_coverage == "complete"


def test_draft_with_a_ban_without_a_champion_id_is_complete(data_dir: Path) -> None:
    state = make_state()
    state["games"][0]["draftActions"][0]["draftable"] = {"id": "", "type": "character"}
    write_feed(data_dir, valid_session_envelopes(state=state))

    game = GridDataLoader(data_dir).load_series("grid-series-1").games[0]

    assert len(game.draft_actions) == 19
    assert game.draft_coverage == "complete"


def test_invalid_session_is_not_used(data_dir: Path) -> None:
    write_feed(data_dir, valid_session_envelopes(state=make_state(valid=False)))

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert result.status == "unavailable"
    assert result.error_code == "no_valid_session"
    assert result.games == []
    assert result.valid_session_count == 0
    assert any("not marked valid" in warning for warning in result.warnings)


def test_incomplete_session_is_unavailable_instead_of_counted(data_dir: Path) -> None:
    write_feed(data_dir, valid_session_envelopes(end_session=False))

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert result.status == "unavailable"
    assert result.games == []
    assert any("incomplete" in warning for warning in result.warnings)


def test_multiple_sessions_keep_valid_game_and_reject_invalid_fragment(data_dir: Path) -> None:
    first_session = valid_session_envelopes()
    second_session = [
        make_envelope(
            1,
            [
                {
                    "type": "grid-started-feed",
                    "includesFullState": True,
                    "seriesState": None,
                }
            ],
        ),
        make_envelope(
            2,
            [
                {
                    "type": "series-updated-series",
                    "includesFullState": True,
                    "seriesState": make_state(valid=False, games=[make_game("invalid-game")]),
                }
            ],
        ),
        make_envelope(
            3,
            [
                {
                    "type": "grid-ended-feed",
                    "includesFullState": True,
                    "seriesState": None,
                }
            ],
        ),
    ]
    write_feed(data_dir, [*first_session, *second_session])

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert result.status == "partial"
    assert result.session_count == 2
    assert result.valid_session_count == 1
    assert [(game.session_number, game.game_id) for game in result.games] == [
        (1, "grid-game-1")
    ]
    assert any("session 2 is not marked valid" in warning for warning in result.warnings)


def test_missing_index_and_feed_return_explicit_unavailable_results(tmp_path: Path) -> None:
    missing_index = GridDataLoader(tmp_path).load_series("grid-series-1")

    assert missing_index.status == "unavailable"
    assert missing_index.error_code == "missing_index"

    write_index(tmp_path)
    missing_feed = GridDataLoader(tmp_path).load_series("grid-series-1")

    assert missing_feed.status == "unavailable"
    assert missing_feed.error_code == "missing_feed"


def test_rejects_index_paths_outside_configured_data_directory(data_dir: Path) -> None:
    write_index(data_dir, "../../outside/events_grid-series-1_grid.jsonl.zst")

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert result.status == "unavailable"
    assert result.error_code == "invalid_feed_path"


def test_loader_caches_results_and_supports_explicit_invalidation(data_dir: Path) -> None:
    write_feed(data_dir, valid_session_envelopes())
    loader = GridDataLoader(data_dir)
    first = loader.load_series("grid-series-1")
    feed_path = data_dir / "lol" / "events_grid-series-1_grid.jsonl.zst"
    feed_path.unlink()

    assert loader.load_series("grid-series-1") is first

    loader.invalidate("grid-series-1")

    assert loader.load_series("grid-series-1").error_code == "missing_feed"


def test_normalized_series_records_are_pydantic_validated(data_dir: Path) -> None:
    write_feed(data_dir, valid_session_envelopes())

    result = GridDataLoader(data_dir).load_series("grid-series-1")

    assert isinstance(result, ScoutingSeriesData)
    assert result.games[0].model_dump(mode="json")["draft_actions"][0]["kind"] in {
        "pick",
        "ban",
    }