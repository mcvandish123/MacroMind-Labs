"""Series Setup API tests. All teams and map plans here are made up."""

import pytest
from fastapi.testclient import TestClient

from api.main import app
from api.services.series_store import MAX_SCENARIOS_PER_SERIES, store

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
    assert scenario["elements"] == [] and scenario["saved_at"] is None
    assert client.get(f"/series/{series['id']}").json()["scenario_count"] == 1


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
