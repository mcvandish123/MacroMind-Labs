"""Series Setup API tests. All teams and map plans here are made up."""

from datetime import UTC, datetime

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from api.main import app
from api.schemas.planner import PlannerDraft
from api.schemas.series import ScenarioCreate, ScenarioSave, SeriesUpdate
from api.services.series_store import MAX_SCENARIOS_PER_SERIES, store
from api.services.supabase_series_store import SupabaseSeriesStore

client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_store():
    store.reset()
    yield
    store.reset()


def make_series(**overrides) -> dict:
    body = {
        "blue_team": "Alpha",
        "red_team": "Bravo",
        "best_of": 3,
        "fearless": True,
        "team_a_style": "teamfight",
        "team_b_style": "scaling",
    } | overrides
    res = client.post("/series", json=body)
    assert res.status_code == 201, res.text
    return res.json()


def planner_snapshot(game_number=1, branch="main", actions=None, completed_games=None):
    return {
        "completed_games": completed_games if completed_games is not None else [],
        "draft": {
            "game_number": game_number,
            "branch": branch,
            "actions": actions if actions is not None else [],
            "team_sides": None,
        },
    }


def planner_action(kind, team, champion_id):
    return {
        "kind": kind,
        "team_id": team,
        "champion_id": champion_id,
        "role": None,
        "player_id": None,
    }


def completed_game(game_number, winner="team_a"):
    actions = []
    for team in ("team_a", "team_b"):
        actions.extend(
            planner_action("pick", team, f"g{game_number}-{team}-pick-{index}")
            for index in range(5)
        )
        actions.extend(
            planner_action("ban", team, f"g{game_number}-{team}-ban-{index}")
            for index in range(5)
        )
    return {
        "game_number": game_number,
        "winner": winner,
        "actions": actions,
        "team_sides": None,
    }


def planner_body(main=None, **overrides):
    return {
        "main": main if main is not None else planner_snapshot(),
        "scenario_a": None,
        "scenario_b": None,
        "scenario_c": None,
        "igl_roles": {},
    } | overrides


class _FakeCursor:
    def __init__(self, row):
        self.row = row

    def fetchone(self):
        return self.row


class _FakeSupabaseConnection:
    def __init__(self):
        self.calls = []
        self.saved_draft = None

    def execute(self, query, params):
        self.calls.append((query, params))
        if query.lstrip().startswith("update app.series"):
            self.saved_draft = params["draft"].obj
        return _FakeCursor({"planner_draft": self.saved_draft})


class _FakeSupabaseScenarioConnection:
    def __init__(self):
        now = datetime.now(UTC)
        self.calls = []
        self.series = {
            "id": 42,
            "blue_team": "Alpha",
            "red_team": "Bravo",
            "best_of": 3,
            "fearless": True,
            "team_a_style": "balanced",
            "team_b_style": "balanced",
            "created_at": now,
            "updated_at": now,
            "scenario_count": 0,
        }
        self.scenario = None

    def execute(self, query, params=None):
        self.calls.append((query, params))
        normalized_query = query.lstrip()
        if normalized_query.startswith("select s.*"):
            return _FakeCursor(self.series)
        if normalized_query.startswith("insert into app.scenarios"):
            self.scenario = {
                "id": 7,
                "series_id": params["series_id"],
                "name": params["name"],
                "elements": params["elements"].obj,
                "team_a_style": params["team_a_style"],
                "team_b_style": params["team_b_style"],
                "game_type": params["game_type"],
                "notes": "",
                "saved_at": None,
                "last_result": None,
                "created_at": datetime.now(UTC),
                "updated_at": datetime.now(UTC),
            }
            return _FakeCursor(self.scenario)
        if normalized_query.startswith("update app.scenarios"):
            self.scenario.update(
                {
                    "name": params["name"],
                    "elements": params["elements"].obj,
                    "team_a_style": params["team_a_style"],
                    "team_b_style": params["team_b_style"],
                    "game_type": params["game_type"] or self.scenario["game_type"],
                }
            )
            return _FakeCursor(self.scenario)
        raise AssertionError(f"Unexpected SQL: {query}")


class _FakeUnmigratedSeriesConnection:
    def __init__(self):
        now = datetime.now(UTC)
        self.row = {
            "id": 42,
            "blue_team": "Alpha",
            "red_team": "Bravo",
            "best_of": 3,
            "fearless": True,
            "team_a_style": "balanced",
            "team_b_style": "balanced",
            "created_at": now,
            "updated_at": now,
            "scenario_count": 0,
        }

    def execute(self, query, params=None):
        if "information_schema.columns" in query:
            return _FakeCursor({"available": False})
        if query.lstrip().startswith("select s.*"):
            return _FakeCursor(self.row)
        if query.lstrip().startswith("update app.series"):
            self.row.update(
                {
                    key: value
                    for key, value in params.items()
                    if key in {"blue_team", "red_team", "best_of", "fearless", "team_a_style", "team_b_style"}
                }
            )
            return _FakeCursor(self.row)
        raise AssertionError(f"Unexpected SQL: {query}")


class _FakeConnectionContext:
    def __init__(self, connection):
        self.connection = connection

    def __enter__(self):
        return self.connection

    def __exit__(self, *_):
        return False


def champion(id_, team, role, x, y, path=()):
    return {
        "id": id_,
        "kind": "champion",
        "team": team,
        "role": role,
        "position": {"x": x, "y": y},
        "path": [{"x": px, "y": py} for px, py in path],
    }


def ward(id_, team, x, y):
    return {"id": id_, "kind": "ward", "team": team, "position": {"x": x, "y": y}}


def fight(id_, x, y, **overrides):
    return {
        "id": id_,
        "kind": "fight",
        "team": None,
        "role": None,
        "label": "",
        "position": {"x": x, "y": y},
        "path": [],
    } | overrides


# --- series settings ----------------------------------------------------------


def test_create_series_defaults_styles_and_keeps_planner_fields():
    res = client.post("/series", json={"blue_team": "Alpha", "red_team": "Bravo", "best_of": 5})
    assert res.status_code == 201
    data = res.json()
    assert data["team_a_style"] == data["team_b_style"] == "balanced"
    assert data["fearless"] is True
    assert data["scenario_count"] == 0
    assert {"id", "blue_team", "red_team", "best_of", "fearless"} <= data.keys()


@pytest.mark.parametrize(
    "overrides",
    [
        {"blue_team": "   "},
        {"red_team": "alpha"},
        {"best_of": 4},
        {"team_a_style": "turtle"},
        {"blue_team": "x" * 41},
    ],
)
def test_create_series_rejects_invalid_form(overrides):
    body = {"blue_team": "Alpha", "red_team": "Bravo", "best_of": 3} | overrides
    assert client.post("/series", json=body).status_code == 422


def test_team_names_are_trimmed():
    data = make_series(blue_team="  Alpha  ")
    assert data["blue_team"] == "Alpha"


def test_list_get_update_delete_series():
    first = make_series()
    second = make_series(blue_team="Charlie", red_team="Delta")
    assert [s["id"] for s in client.get("/series").json()] == [first["id"], second["id"]]

    res = client.patch(f"/series/{first['id']}", json={"best_of": 5, "fearless": False})
    assert res.status_code == 200
    assert res.json()["best_of"] == 5 and res.json()["fearless"] is False
    assert res.json()["blue_team"] == "Alpha"

    assert client.delete(f"/series/{first['id']}").status_code == 204
    assert client.get(f"/series/{first['id']}").status_code == 404
    # Ids are never reused after a delete.
    assert make_series(blue_team="Echo", red_team="Foxtrot")["id"] == second["id"] + 1


def test_update_series_validates_merged_result():
    series = make_series()
    res = client.patch(f"/series/{series['id']}", json={"red_team": "ALPHA"})
    assert res.status_code == 422
    assert client.get(f"/series/{series['id']}").json()["red_team"] == "Bravo"


def test_missing_series_returns_404_everywhere():
    assert client.get("/series/999").status_code == 404
    assert client.patch("/series/999", json={"best_of": 3}).status_code == 404
    assert client.delete("/series/999").status_code == 404
    assert client.post("/series/999/scenarios").status_code == 404
    assert client.get("/series/999/scenarios").status_code == 404
    assert client.get("/series/999/planner-handoff").status_code == 404
    assert client.get("/series/999/draft").status_code == 404
    assert client.put("/series/999/draft", json=planner_body()).status_code == 404
    assert client.put("/series/999/grid-teams", json={}).status_code == 404


def test_grid_team_ids_are_saved_cleared_on_rename_and_validated():
    series = make_series()
    url = f"/series/{series['id']}/grid-teams"

    saved = client.put(
        url,
        json={"team_a_grid_id": " grid-a ", "team_b_grid_id": "grid-b"},
    )

    assert saved.status_code == 200
    assert saved.json()["team_a_grid_id"] == "grid-a"
    assert saved.json()["team_b_grid_id"] == "grid-b"
    assert client.get(f"/series/{series['id']}").json()["team_a_grid_id"] == "grid-a"

    duplicate = client.put(
        url,
        json={"team_a_grid_id": "same-grid-id", "team_b_grid_id": "same-grid-id"},
    )
    assert duplicate.status_code == 422

    blank = client.put(url, json={"team_a_grid_id": "  ", "team_b_grid_id": "grid-b"})
    assert blank.status_code == 200
    assert blank.json()["team_a_grid_id"] is None
    assert blank.json()["team_b_grid_id"] == "grid-b"

    client.put(url, json={"team_a_grid_id": "grid-a", "team_b_grid_id": "grid-b"})
    renamed_a = client.patch(f"/series/{series['id']}", json={"blue_team": "Alpha Prime"})
    assert renamed_a.status_code == 200
    assert renamed_a.json()["team_a_grid_id"] is None
    assert renamed_a.json()["team_b_grid_id"] == "grid-b"

    renamed_b = client.patch(f"/series/{series['id']}", json={"red_team": "Bravo Prime"})
    assert renamed_b.status_code == 200
    assert renamed_b.json()["team_b_grid_id"] is None


def test_planner_draft_can_be_saved_and_loaded_with_a_scenario():
    series = make_series()
    body = planner_body(
        planner_snapshot(actions=[planner_action("ban", "team_a", "made-up-main")]),
        scenario_a=planner_snapshot(branch="scenario_a"),
        igl_roles={"team_a": "Jungle", "team_b": None},
    )

    saved = client.put(f"/series/{series['id']}/draft", json=body)

    assert saved.status_code == 200, saved.text
    assert saved.json() == body
    assert client.get(f"/series/{series['id']}/draft").json() == body
    assert client.get(f"/series/{series['id']}/draft").json()["igl_roles"] == {
        "team_a": "Jungle",
        "team_b": None,
    }


def test_planner_draft_second_save_replaces_the_first():
    series = make_series()
    url = f"/series/{series['id']}/draft"
    first = planner_body(
        planner_snapshot(actions=[planner_action("ban", "team_a", "made-up-first")]),
        igl_roles={"team_a": "Jungle"},
    )
    second = planner_body(
        planner_snapshot(actions=[planner_action("ban", "team_b", "made-up-second")]),
        igl_roles={"team_b": "Support"},
    )

    assert client.put(url, json=first).status_code == 200
    assert client.put(url, json=second).status_code == 200
    assert client.get(url).json() == second


def test_planner_draft_without_igl_roles_defaults_to_empty():
    series = make_series()
    body = planner_body()
    body.pop("igl_roles")

    response = client.put(f"/series/{series['id']}/draft", json=body)

    assert response.status_code == 200, response.text
    assert response.json()["igl_roles"] == {}


@pytest.mark.parametrize(
    "igl_roles",
    [{"team_a": "Coach"}, {"team_c": "Jungle"}],
    ids=["unknown-role", "unknown-team"],
)
def test_invalid_igl_roles_keep_the_previous_planner_draft(igl_roles):
    series = make_series()
    url = f"/series/{series['id']}/draft"
    previous = planner_body(igl_roles={"team_a": "Jungle"})
    assert client.put(url, json=previous).status_code == 200

    response = client.put(url, json=planner_body(igl_roles=igl_roles))

    assert response.status_code == 422
    assert client.get(url).json() == previous


def test_planner_draft_is_null_before_first_save():
    series = make_series()

    response = client.get(f"/series/{series['id']}/draft")

    assert response.status_code == 200
    assert response.json() is None


@pytest.mark.parametrize("invalid_kind", ["fearless_locked", "wrong_game", "wrong_branch"])
def test_invalid_planner_draft_keeps_the_previous_save(invalid_kind):
    series = make_series()
    url = f"/series/{series['id']}/draft"
    previous = planner_body()
    assert client.put(url, json=previous).status_code == 200

    if invalid_kind == "fearless_locked":
        completed = completed_game(1)
        invalid_main = planner_snapshot(
            game_number=2,
            actions=[planner_action("pick", "team_a", completed["actions"][0]["champion_id"])],
            completed_games=[completed],
        )
        invalid = planner_body(invalid_main)
    elif invalid_kind == "wrong_game":
        invalid = planner_body(planner_snapshot(game_number=2))
    else:
        invalid = planner_body(planner_snapshot(branch="scenario_a"))

    response = client.put(url, json=invalid)

    assert response.status_code == 422
    assert client.get(url).json() == previous


def test_finished_series_saves_the_last_completed_games_draft():
    series = make_series(best_of=3)
    first = completed_game(1)
    last = completed_game(2)
    main = planner_snapshot(
        game_number=2,
        actions=last["actions"],
        completed_games=[first, last],
    )

    response = client.put(f"/series/{series['id']}/draft", json=planner_body(main))

    assert response.status_code == 200, response.text
    assert response.json()["main"] == main


def test_scenario_with_fewer_completed_games_than_main_can_be_saved():
    series = make_series()
    main = planner_snapshot(game_number=2, completed_games=[completed_game(1)])
    body = planner_body(main, scenario_a=planner_snapshot(branch="scenario_a"))

    response = client.put(f"/series/{series['id']}/draft", json=body)

    assert response.status_code == 200, response.text
    assert client.get(f"/series/{series['id']}/draft").json() == body


def test_deleting_series_removes_its_planner_draft():
    series = make_series()
    assert client.put(f"/series/{series['id']}/draft", json=planner_body()).status_code == 200
    assert series["id"] in store._planner_drafts

    assert client.delete(f"/series/{series['id']}").status_code == 204

    assert series["id"] not in store._planner_drafts


def test_supabase_planner_draft_uses_parameterized_jsonb(monkeypatch):
    connection = _FakeSupabaseConnection()
    supabase_store = SupabaseSeriesStore("unused")
    monkeypatch.setattr(
        supabase_store,
        "_connect",
        lambda: _FakeConnectionContext(connection),
    )
    draft = PlannerDraft.model_validate(planner_body())

    assert supabase_store.save_planner_draft(42, draft) == draft
    update_sql, update_params = connection.calls[0]
    assert "%(draft)s" in update_sql and "%(series_id)s" in update_sql
    assert "updated_at = now()" in update_sql
    assert isinstance(update_params["draft"], Jsonb)
    assert update_params["draft"].obj == draft.model_dump(mode="json")
    assert supabase_store.get_planner_draft(42) == draft

    connection.saved_draft.pop("igl_roles")
    assert supabase_store.get_planner_draft(42) == PlannerDraft.model_validate(planner_body())


def test_supabase_grid_team_migration_is_optional_for_setup_updates(monkeypatch):
    connection = _FakeUnmigratedSeriesConnection()
    supabase_store = SupabaseSeriesStore("unused")
    monkeypatch.setattr(
        supabase_store,
        "_connect",
        lambda: _FakeConnectionContext(connection),
    )

    updated = supabase_store.update_series(42, SeriesUpdate(blue_team="Alpha Prime"))

    assert updated.blue_team == "Alpha Prime"
    with pytest.raises(HTTPException) as error:
        supabase_store.set_grid_teams(42, "grid-a", "grid-b")
    assert error.value.status_code == 503


def test_map_layout():
    layout = client.get("/series/map-layout").json()
    assert layout["origin"] == "top_left"
    assert {o["name"] for o in layout["objectives"]} == {"dragon", "baron"}
    assert "teamfight" in layout["styles"]


# --- scenarios ----------------------------------------------------------------


def test_add_scenario_without_body_gets_a_name():
    series = make_series()
    res = client.post(f"/series/{series['id']}/scenarios")
    assert res.status_code == 201
    scenario = res.json()
    assert scenario["name"] == "Scenario 1"
    assert scenario["game_type"] == "early_game"
    assert scenario["elements"] == [] and scenario["saved_at"] is None
    assert client.get(f"/series/{series['id']}").json()["scenario_count"] == 1


def test_scenario_game_type_is_kept_when_save_omits_it():
    series = make_series()
    created = client.post(
        f"/series/{series['id']}/scenarios", json={"game_type": "late_game"}
    )
    assert created.status_code == 201
    scenario = created.json()

    saved = save(series["id"], scenario["id"], [], name="Late game")

    assert saved["game_type"] == "late_game"


def test_unknown_game_type_is_rejected():
    series = make_series()

    response = client.post(
        f"/series/{series['id']}/scenarios", json={"game_type": "overtime"}
    )

    assert response.status_code == 422


def test_supabase_scenario_game_type_is_parameterized_and_preserved_on_null_save(monkeypatch):
    connection = _FakeSupabaseScenarioConnection()
    supabase_store = SupabaseSeriesStore("unused")
    monkeypatch.setattr(
        supabase_store,
        "_connect",
        lambda: _FakeConnectionContext(connection),
    )

    created = supabase_store.create_scenario(42, ScenarioCreate(game_type="late_game"))
    saved = supabase_store.save_scenario(
        42,
        created.id,
        ScenarioSave(name="Late game", elements=[], game_type=None),
    )

    create_sql, create_params = connection.calls[1]
    save_sql, save_params = connection.calls[2]
    assert "%(game_type)s" in create_sql and create_params["game_type"] == "late_game"
    assert "coalesce(%(game_type)s::text, game_type)" in save_sql
    assert save_params["game_type"] is None
    assert created.game_type == saved.game_type == "late_game"


def test_save_scenario_and_get_it_back():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    elements = [champion("a-jg", "team_a", "jungle", 20, 80, [(40, 60)]), ward("a-w1", "team_a", 50, 50)]
    res = client.put(
        f"/series/{series['id']}/scenarios/{sid}",
        json={"name": " Dragon setup ", "elements": elements},
    )
    assert res.status_code == 200
    saved = res.json()
    assert saved["name"] == "Dragon setup" and saved["saved_at"] is not None
    fetched = client.get(f"/series/{series['id']}/scenarios/{sid}").json()
    assert fetched["elements"][0]["path"] == [{"x": 40.0, "y": 60.0}]


def test_fight_marker_is_saved_and_loaded_unchanged():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    marker = fight("fight-1", 45, 50, label="Baron setup")

    saved = save(series["id"], sid, [marker])
    loaded = client.get(f"/series/{series['id']}/scenarios/{sid}").json()

    assert saved["elements"] == [marker]
    assert loaded["elements"] == saved["elements"]


@pytest.mark.parametrize(
    "elements",
    [
        [fight("fight-team", 50, 50, team="team_a")],
        [fight("fight-role", 50, 50, role="mid")],
        [fight("fight-path", 50, 50, path=[{"x": 60, "y": 60}])],
        [fight(f"fight-{index}", 50, 50) for index in range(11)],
        [{key: value for key, value in champion("no-team", "team_a", "mid", 50, 50).items()
          if key != "team"}],
        [{key: value for key, value in ward("no-team", "team_a", 50, 50).items()
          if key != "team"}],
    ],
    ids=["fight-team", "fight-role", "fight-path", "eleven-fights", "champion-no-team", "ward-no-team"],
)
def test_scenario_rejects_invalid_fight_markers_and_missing_teams(elements):
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]

    response = client.put(
        f"/series/{series['id']}/scenarios/{sid}", json={"name": "Bad", "elements": elements}
    )

    assert response.status_code == 422


def test_full_scenario_element_limits_allow_five_champions_and_ten_wards_per_team_plus_fights():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    roles = ["top", "jungle", "mid", "bot", "support"]
    elements = [
        champion(f"{team}-{role}", team, role, 50, 50)
        for team in ("team_a", "team_b")
        for role in roles
    ]
    elements.extend(
        ward(f"{team}-ward-{index}", team, 50, 50)
        for team in ("team_a", "team_b")
        for index in range(10)
    )
    elements.extend(fight(f"fight-{index}", 50, 50) for index in range(10))

    saved = save(series["id"], sid, elements)

    assert len(saved["elements"]) == 40


@pytest.mark.parametrize(
    "elements",
    [
        [champion("a", "team_a", "mid", 10, 10), champion("a", "team_a", "top", 20, 20)],
        [champion("a", "team_a", "mid", 10, 10), champion("b", "team_a", "mid", 20, 20)],
        [{**champion("a", "team_a", "mid", 10, 10), "role": None}],
        [{**ward("w", "team_a", 10, 10), "path": [{"x": 1, "y": 1}]}],
        [champion("a", "team_a", "mid", 101, 10)],
        [champion(f"a{i}", "team_a", r, 10, 10) for i, r in enumerate(
            ["top", "jungle", "mid", "bot", "support", "top"])],
    ],
    ids=["dup-id", "dup-role", "no-role", "moving-ward", "off-map", "six-champions"],
)
def test_save_rejects_invalid_elements(elements):
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    res = client.put(
        f"/series/{series['id']}/scenarios/{sid}", json={"name": "Bad", "elements": elements}
    )
    assert res.status_code == 422


def test_scenario_limit():
    series = make_series()
    for _ in range(MAX_SCENARIOS_PER_SERIES):
        assert client.post(f"/series/{series['id']}/scenarios").status_code == 201
    assert client.post(f"/series/{series['id']}/scenarios").status_code == 409


def test_scenario_from_another_series_is_not_found():
    one, two = make_series(), make_series(blue_team="Charlie", red_team="Delta")
    sid = client.post(f"/series/{one['id']}/scenarios").json()["id"]
    assert client.get(f"/series/{two['id']}/scenarios/{sid}").status_code == 404


def test_delete_scenario():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    assert client.delete(f"/series/{series['id']}/scenarios/{sid}").status_code == 204
    assert client.get(f"/series/{series['id']}/scenarios/{sid}").status_code == 404
    assert client.delete(f"/series/{series['id']}/scenarios/{sid}").status_code == 404


def test_notes():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    url = f"/series/{series['id']}/scenarios/{sid}/notes"
    assert client.put(url, json={"notes": "Ward river at 3:15"}).json()["notes"] == "Ward river at 3:15"
    assert client.put(url, json={"notes": "x" * 5001}).status_code == 422


# --- running scenarios --------------------------------------------------------


def save(series_id, sid, elements, **extra):
    res = client.put(
        f"/series/{series_id}/scenarios/{sid}",
        json={"name": "Plan", "elements": elements} | extra,
    )
    assert res.status_code == 200, res.text
    return res.json()


def test_run_empty_scenario_has_no_result():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    assert result["outcome"] == "no_action"
    assert result["headline"] == "No result yet"


def test_run_outnumbered_fight_and_stores_result():
    series = make_series(team_a_style="balanced", team_b_style="balanced")
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [
        champion("a-mid", "team_a", "mid", 30, 50, [(50, 50)]),
        champion("a-jg", "team_a", "jungle", 30, 52, [(50, 52)]),
        champion("b-mid", "team_b", "mid", 70, 50, [(50, 50)]),
    ])
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()

    fights = [e for e in result["events"] if e["type"] == "fight"]
    assert len(fights) == 1
    assert fights[0]["winner"] == "team_a" and fights[0]["eliminated"] == ["b-mid"]
    assert result["outcome"] == "team_a"
    assert result["team_a"]["kills"] == 1
    assert result["used_unsaved_elements"] is False
    assert result["frames"][0]["tick"] == 0
    last = {p["element_id"]: p for p in result["frames"][-1]["positions"]}
    assert last["b-mid"]["alive"] is False

    stored = client.get(f"/series/{series['id']}/scenarios/{sid}").json()
    assert stored["last_result"]["outcome"] == "team_a"


def test_run_is_deterministic():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [
        champion("a-top", "team_a", "top", 10, 40, [(30, 30), (60, 20)]),
        champion("b-top", "team_b", "top", 60, 10, [(40, 25)]),
    ])
    url = f"/series/{series['id']}/scenarios/{sid}/run"
    first, second = client.post(url).json(), client.post(url).json()
    for key in ("events", "frames", "outcome", "team_a", "team_b"):
        assert first[key] == second[key]


def test_style_breaks_an_even_fight():
    series = make_series(team_a_style="early_aggression", team_b_style="balanced")
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [
        champion("a-mid", "team_a", "mid", 40, 50, [(50, 50), (50, 90)]),
        champion("b-mid", "team_b", "mid", 60, 50, [(50, 50)]),
    ])
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    assert [e["winner"] for e in result["events"] if e["type"] == "fight"] == ["team_a"]
    assert result["team_a_style"] == "early_aggression"


def test_even_fight_without_bonuses_is_a_standoff_once():
    series = make_series(team_a_style="balanced", team_b_style="balanced")
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [
        champion("a-mid", "team_a", "mid", 45, 50, [(50, 50)]),
        champion("b-mid", "team_b", "mid", 55, 50, [(50, 50)]),
    ])
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    assert [e["type"] for e in result["events"]] == ["standoff"]
    assert result["outcome"] == "even"


def test_ward_vision_wins_an_even_fight():
    series = make_series(team_a_style="balanced", team_b_style="balanced")
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [
        champion("a-mid", "team_a", "mid", 45, 50, [(50, 50)]),
        champion("b-mid", "team_b", "mid", 55, 50, [(50, 50)]),
        ward("b-ward", "team_b", 52, 48),
    ])
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    assert result["outcome"] == "team_b"


def test_uncontested_objective():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [champion("a-jg", "team_a", "jungle", 50, 85, [(68, 70)])])
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    assert result["team_a"]["objectives"] == ["dragon"]
    assert result["team_a"]["points"] == 2
    assert result["outcome"] == "team_a"


def test_preview_run_uses_unsaved_elements_and_is_not_stored():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    url = f"/series/{series['id']}/scenarios/{sid}/run"
    unsaved = [champion("a-jg", "team_a", "jungle", 50, 85, [(68, 70)])]
    result = client.post(url, json={"elements": unsaved}).json()
    assert result["used_unsaved_elements"] is True
    assert result["team_a"]["objectives"] == ["dragon"]
    assert client.get(f"/series/{series['id']}/scenarios/{sid}").json()["last_result"] is None


def test_changing_the_plan_clears_the_old_result():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    plan = [champion("a-jg", "team_a", "jungle", 50, 85, [(68, 70)])]
    save(series["id"], sid, plan)
    client.post(f"/series/{series['id']}/scenarios/{sid}/run")
    assert save(series["id"], sid, plan)["last_result"] is not None
    moved = [champion("a-jg", "team_a", "jungle", 50, 85, [(32, 30)])]
    assert save(series["id"], sid, moved)["last_result"] is None


def test_changing_only_game_type_keeps_the_last_result():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    plan = [champion("a-jg", "team_a", "jungle", 50, 85, [(68, 70)])]
    save(series["id"], sid, plan)
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()

    updated = save(series["id"], sid, plan, game_type="mid_game")

    assert updated["game_type"] == "mid_game"
    assert updated["last_result"] == result


def test_game_type_and_fight_markers_do_not_change_run_outcome_scores_or_events():
    series = make_series(team_a_style="balanced", team_b_style="balanced")
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    url = f"/series/{series['id']}/scenarios/{sid}/run"
    plan = [
        champion("a-mid", "team_a", "mid", 30, 50, [(50, 50)]),
        champion("b-mid", "team_b", "mid", 70, 50, [(50, 50)]),
    ]
    save(series["id"], sid, plan)
    early_run = client.post(url).json()
    save(series["id"], sid, plan, game_type="late_game")
    late_run = client.post(url).json()
    marked_run = client.post(url, json={"elements": plan + [fight("fight-1", 50, 50)]}).json()

    for key in ("outcome", "team_a", "team_b", "events"):
        assert late_run[key] == early_run[key]
        assert marked_run[key] == early_run[key]


def test_scenario_style_override():
    series = make_series(team_a_style="balanced", team_b_style="balanced")
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [champion("a-jg", "team_a", "jungle", 50, 85)], team_b_style="scaling")
    result = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    assert (result["team_a_style"], result["team_b_style"]) == ("balanced", "scaling")


# --- planner handoff ----------------------------------------------------------


def test_planner_handoff_only_includes_saved_scenarios():
    series = make_series()
    client.post(f"/series/{series['id']}/scenarios", json={"name": "Draft only"})
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    save(series["id"], sid, [champion("a-jg", "team_a", "jungle", 50, 85)])

    handoff = client.get(f"/series/{series['id']}/planner-handoff").json()
    assert handoff["series"] == {
        "blue_team": "Alpha",
        "red_team": "Bravo",
        "best_of": 3,
        "fearless": True,
    }
    assert handoff["team_names"] == {"team_a": "Alpha", "team_b": "Bravo"}
    assert [s["id"] for s in handoff["saved_scenarios"]] == [sid]


def test_handoff_series_is_accepted_by_the_planner():
    series = make_series()
    handoff = client.get(f"/series/{series['id']}/planner-handoff").json()
    res = client.post(
        "/planner/validate-action",
        json={
            "series": handoff["series"],
            "completed_games": [],
            "draft": {"game_number": 1, "actions": []},
            "action": {"kind": "ban", "team_id": "team_a", "champion_id": "champ-1"},
        },
    )
    assert res.status_code == 200
    assert res.json()["status"] == "accepted"


# --- drawings and notes history ---------------------------------------------------


def drawing(id_, points, team=None):
    (x, y), *rest = points
    return {
        "id": id_,
        "kind": "drawing",
        "team": team,
        "role": None,
        "label": None,
        "position": {"x": x, "y": y},
        "path": [{"x": px, "y": py} for px, py in rest],
    }


def test_drawings_are_saved_and_do_not_change_a_run():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    plan = [
        champion("a-mid", "team_a", "mid", 40, 60, path=[(50, 50)]),
        champion("b-mid", "team_b", "mid", 60, 40, path=[(50, 50)]),
    ]
    sketch = [drawing("draw-1", [(10, 10), (20, 20), (30, 25)], team="team_a"), drawing("draw-2", [(70, 70), (80, 80)])]

    saved = save(series["id"], sid, plan + sketch)
    with_drawings = client.post(f"/series/{series['id']}/scenarios/{sid}/run").json()
    without = client.post(
        f"/series/{series['id']}/scenarios/{sid}/run", json={"elements": plan}
    ).json()

    assert saved["elements"][2:] == sketch
    assert with_drawings["events"] == without["events"]
    assert with_drawings["outcome"] == without["outcome"]


@pytest.mark.parametrize(
    "elements",
    [
        [drawing("one-point", [(10, 10)])],
        [drawing("with-role", [(10, 10), (20, 20)]) | {"role": "mid"}],
        [drawing(f"draw-{index}", [(10, 10), (20, 20)]) for index in range(21)],
    ],
    ids=["one-point", "with-role", "twenty-one-drawings"],
)
def test_scenario_rejects_invalid_drawings(elements):
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]

    response = client.put(
        f"/series/{series['id']}/scenarios/{sid}", json={"name": "Bad", "elements": elements}
    )

    assert response.status_code == 422


def test_notes_history_keeps_each_saved_version_newest_first():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    url = f"/series/{series['id']}/scenarios/{sid}/notes"

    assert client.get(f"{url}/history").json() == []
    client.put(url, json={"notes": "Invade at 1:30"})
    client.put(url, json={"notes": "Invade at 1:30"})  # unchanged: no new version
    client.put(url, json={"notes": "Invade at 1:30, ward raptors"})
    history = client.get(f"{url}/history").json()

    assert [version["notes"] for version in history] == ["Invade at 1:30, ward raptors", "Invade at 1:30"]
    assert all(version["scenario_id"] == sid for version in history)


def test_notes_history_is_capped_and_removed_with_the_scenario():
    series = make_series()
    sid = client.post(f"/series/{series['id']}/scenarios").json()["id"]
    url = f"/series/{series['id']}/scenarios/{sid}/notes"
    for index in range(55):
        client.put(url, json={"notes": f"version {index}"})

    history = client.get(f"{url}/history").json()
    assert len(history) == 50
    assert history[0]["notes"] == "version 54" and history[-1]["notes"] == "version 5"

    assert client.delete(f"/series/{series['id']}/scenarios/{sid}").status_code == 204
    assert client.get(f"{url}/history").status_code == 404


def test_notes_history_returns_404_for_unknown_series_or_scenario():
    series = make_series()
    assert client.get("/series/999/scenarios/1/notes/history").status_code == 404
    assert client.get(f"/series/{series['id']}/scenarios/999/notes/history").status_code == 404


class _FakeNotesConnection:
    """Fakes just the SQL that SupabaseSeriesStore.update_notes and list_note_versions run."""

    def __init__(self, *, history_table: bool):
        now = datetime.now(UTC)
        self.history_table = history_table
        self.calls = []
        self.versions = []
        self.scenario = {
            "id": 7,
            "series_id": 42,
            "name": "Plan",
            "elements": [],
            "team_a_style": None,
            "team_b_style": None,
            "game_type": "early_game",
            "notes": "",
            "saved_at": None,
            "last_result": None,
            "created_at": now,
            "updated_at": now,
        }

    def execute(self, query, params=None):
        self.calls.append((query, params))
        sql = " ".join(query.split())
        if "to_regclass" in sql:
            return _FakeCursor({"available": self.history_table})
        if sql.startswith("select notes from app.scenarios"):
            return _FakeCursor({"notes": self.scenario["notes"]})
        if sql.startswith("update app.scenarios set notes"):
            self.scenario["notes"] = params["notes"]
            return _FakeCursor(self.scenario)
        if sql.startswith("insert into app.scenario_note_versions"):
            self.versions.append(params["notes"])
            return _FakeCursor(None)
        if sql.startswith("delete from app.scenario_note_versions"):
            return _FakeCursor(None)
        if sql.startswith("select 1 from app.scenarios"):
            return _FakeCursor({"?column?": 1})
        raise AssertionError(f"Unexpected SQL: {query}")


@pytest.mark.parametrize("history_table", [True, False])
def test_supabase_notes_history_records_changes_and_works_before_migration(monkeypatch, history_table):
    connection = _FakeNotesConnection(history_table=history_table)
    supabase_store = SupabaseSeriesStore("unused")
    monkeypatch.setattr(supabase_store, "_connect", lambda: _FakeConnectionContext(connection))

    supabase_store.update_notes(42, 7, "Invade at 1:30")
    supabase_store.update_notes(42, 7, "Invade at 1:30")
    saved = supabase_store.update_notes(42, 7, "Invade, then ward raptors")

    assert saved.notes == "Invade, then ward raptors"
    assert connection.versions == (["Invade at 1:30", "Invade, then ward raptors"] if history_table else [])
    insert = next((params for query, params in connection.calls if "insert into" in query), None)
    if history_table:
        assert insert == {"scenario_id": 7, "notes": "Invade at 1:30"}
    else:
        assert supabase_store.list_note_versions(42, 7) == []


# --- note pins, champion art, timeline steps, version names, series notes ----------


def note_pin(id_, x, y, label="Ward raptors at 3:15"):
    return {
        "id": id_,
        "kind": "note",
        "team": None,
        "role": None,
        "label": label,
        "position": {"x": x, "y": y},
        "path": [],
    }


def step(id_, time, elements=(), label=""):
    return {"id": id_, "time": time, "label": label, "elements": list(elements)}


def new_scenario(series_id: int) -> int:
    return client.post(f"/series/{series_id}/scenarios").json()["id"]


def test_note_pins_and_champion_names_are_saved():
    series = make_series()
    sid = new_scenario(series["id"])
    long_note = "Ping the jungler before dragon. " * 5  # over 40 characters
    elements = [
        {**champion("a-mid", "team_a", "mid", 40, 60), "champion": "Ahri"},
        champion("a-top", "team_a", "top", 10, 30),
        note_pin("note-1", 50, 50, long_note.strip()),
    ]
    res = client.put(
        f"/series/{series['id']}/scenarios/{sid}", json={"name": "Pins", "elements": elements}
    )
    assert res.status_code == 200, res.text
    saved = res.json()["elements"]
    assert saved[0]["champion"] == "Ahri"
    # An icon without a champion is stored without the field.
    assert "champion" not in saved[1]
    assert saved[2]["label"] == long_note.strip()


@pytest.mark.parametrize(
    "element",
    [
        note_pin("note-1", 50, 50, label="   "),
        {**note_pin("note-1", 50, 50), "role": "mid"},
        {**ward("a-w1", "team_a", 50, 50), "champion": "Ahri"},
        {**champion("a-mid", "team_a", "mid", 40, 60), "champion": "../../etc"},
        {**ward("a-w1", "team_a", 50, 50), "label": "x" * 41},
    ],
    ids=["blank-pin", "pin-with-role", "ward-with-champion", "bad-champion-id", "long-label"],
)
def test_invalid_note_pins_and_champions_are_rejected(element):
    series = make_series()
    sid = new_scenario(series["id"])
    res = client.put(
        f"/series/{series['id']}/scenarios/{sid}", json={"name": "Bad", "elements": [element]}
    )
    assert res.status_code == 422


def test_scenario_rejects_too_many_note_pins():
    series = make_series()
    sid = new_scenario(series["id"])
    pins = [note_pin(f"note-{n}", n * 5, 50) for n in range(1, 17)]
    res = client.put(
        f"/series/{series['id']}/scenarios/{sid}", json={"name": "Pins", "elements": pins}
    )
    assert res.status_code == 422


def test_timeline_steps_are_sorted_saved_and_kept_when_omitted():
    series = make_series()
    sid = new_scenario(series["id"])
    url = f"/series/{series['id']}/scenarios/{sid}"
    steps = [
        step("step-2", 840, [champion("a-jg", "team_a", "jungle", 60, 30)], "Herald"),
        step("step-1", 375, [ward("a-w1", "team_a", 50, 50)], "First dragon"),
    ]
    saved = client.put(url, json={"name": "Timeline", "elements": [], "steps": steps}).json()
    assert [s["time"] for s in saved["steps"]] == [375, 840]
    assert saved["steps"][0]["label"] == "First dragon"

    # A save without steps keeps them; an empty list clears them.
    kept = client.put(url, json={"name": "Timeline", "elements": []}).json()
    assert len(kept["steps"]) == 2
    cleared = client.put(url, json={"name": "Timeline", "elements": [], "steps": []}).json()
    assert cleared["steps"] == []


@pytest.mark.parametrize(
    "steps",
    [
        [step("same", 60), step("same", 120)],
        [step(f"step-{n}", n * 60) for n in range(9)],
        [step("step-1", 60 * 60 + 1)],
        [step("bad id!", 60)],
        [step("step-1", 60, [champion("a-mid", "team_a", "mid", 1, 1)] * 2)],
    ],
    ids=["duplicate-id", "too-many", "too-late", "bad-id", "invalid-elements"],
)
def test_invalid_timeline_steps_are_rejected(steps):
    series = make_series()
    sid = new_scenario(series["id"])
    res = client.put(
        f"/series/{series['id']}/scenarios/{sid}",
        json={"name": "Bad", "elements": [], "steps": steps},
    )
    assert res.status_code == 422


def test_duplicate_by_creating_with_a_full_body():
    series = make_series()
    body = {
        "name": "Copy",
        "elements": [champion("a-mid", "team_a", "mid", 40, 60)],
        "steps": [step("step-1", 300)],
        "game_type": "mid_game",
    }
    res = client.post(f"/series/{series['id']}/scenarios", json=body)
    assert res.status_code == 201, res.text
    created = res.json()
    assert created["name"] == "Copy" and created["game_type"] == "mid_game"
    assert len(created["elements"]) == 1 and len(created["steps"]) == 1


def test_note_versions_can_be_named_and_renamed():
    series = make_series()
    sid = new_scenario(series["id"])
    base = f"/series/{series['id']}/scenarios/{sid}/notes"
    client.put(base, json={"notes": "v1"})
    version_id = client.get(f"{base}/history").json()[0]["id"]

    named = client.patch(f"{base}/history/{version_id}", json={"label": "  Before scrim "})
    assert named.status_code == 200 and named.json()["label"] == "Before scrim"
    assert client.get(f"{base}/history").json()[0]["label"] == "Before scrim"
    cleared = client.patch(f"{base}/history/{version_id}", json={"label": ""})
    assert cleared.json()["label"] is None

    assert client.patch(f"{base}/history/999999", json={"label": "x"}).status_code == 404
    assert client.patch(f"{base}/history/{version_id}", json={"label": "x" * 61}).status_code == 422


def test_series_and_game_notes_are_saved_with_history():
    series = make_series(best_of=3)
    base = f"/series/{series['id']}/notes"
    assert client.get(base).json() == []

    assert client.put(f"{base}/0", json={"notes": "Series plan"}).status_code == 200
    client.put(f"{base}/2", json={"notes": "Game 2: play for Baron"})
    client.put(f"{base}/2", json={"notes": "Game 2: play for Baron and soul"})
    client.put(f"{base}/2", json={"notes": "Game 2: play for Baron and soul"})  # unchanged

    saved = client.get(base).json()
    assert [(note["game_number"], note["notes"]) for note in saved] == [
        (0, "Series plan"),
        (2, "Game 2: play for Baron and soul"),
    ]
    history = client.get(f"{base}/2/history").json()
    assert [version["notes"] for version in history] == [
        "Game 2: play for Baron and soul",
        "Game 2: play for Baron",
    ]
    named = client.patch(f"{base}/2/history/{history[1]['id']}", json={"label": "After G1"})
    assert named.json()["label"] == "After G1"
    assert client.get(f"{base}/0/history").json()[0]["notes"] == "Series plan"


def test_series_notes_reject_games_outside_the_series():
    series = make_series(best_of=3)
    base = f"/series/{series['id']}/notes"
    assert client.put(f"{base}/4", json={"notes": "x"}).status_code == 404
    assert client.put(f"{base}/6", json={"notes": "x"}).status_code == 422
    assert client.get(f"{base}/4/history").status_code == 404
    assert client.put("/series/999999/notes/0", json={"notes": "x"}).status_code == 404
    assert client.get("/series/999999/notes").status_code == 404


def test_series_notes_are_removed_with_the_series():
    series = make_series()
    client.put(f"/series/{series['id']}/notes/1", json={"notes": "x"})
    assert client.delete(f"/series/{series['id']}").status_code == 204
    assert not [key for key in store._series_notes if key[0] == series["id"]]
    assert not [key for key in store._series_note_versions if key[0] == series["id"]]


class _FakeOldSchemaConnection:
    """A database that has run the earlier 002_app_schema.sql but not the latest additions."""

    def __init__(self):
        now = datetime.now(UTC)
        self.series = {
            "id": 42,
            "blue_team": "Alpha",
            "red_team": "Bravo",
            "best_of": 3,
            "fearless": True,
            "team_a_style": "balanced",
            "team_b_style": "balanced",
            "created_at": now,
            "updated_at": now,
            "scenario_count": 1,
        }

    def execute(self, query, params=None):
        sql = " ".join(query.split())
        if "to_regclass" in sql or "information_schema.columns" in sql:
            return _FakeCursor({"available": False})
        if sql.startswith("select s.*"):
            return _FakeCursor(self.series)
        if sql.startswith("select 1 from app.scenarios"):
            return _FakeCursor({"?column?": 1})
        raise AssertionError(f"Unexpected SQL: {query}")


def test_supabase_store_before_latest_migration(monkeypatch):
    connection = _FakeOldSchemaConnection()
    supabase_store = SupabaseSeriesStore("unused")
    monkeypatch.setattr(supabase_store, "_connect", lambda: _FakeConnectionContext(connection))

    # Reading works and is empty; writing explains that the SQL must be run.
    assert supabase_store.list_series_notes(42) == []
    assert supabase_store.list_series_note_versions(42, 1) == []
    for write in (
        lambda: supabase_store.update_series_notes(42, 1, "x"),
        lambda: supabase_store.label_note_version(42, 7, 1, "x"),
        lambda: supabase_store.save_scenario(
            42, 7, ScenarioSave(name="Plan", elements=[], steps=[step("step-1", 60)])
        ),
    ):
        with pytest.raises(HTTPException) as error:
            write()
        assert error.value.status_code == 503
        assert "002_app_schema.sql" in error.value.detail
