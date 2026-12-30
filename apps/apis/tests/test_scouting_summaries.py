from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def make_summary_payload() -> dict:
    actions = [
        {
            "kind": kind,
            "team_id": team_id,
            "champion_id": f"{kind}-{team_id}-{index}",
            **({"role": f"role-{index}"} if kind == "pick" else {}),
        }
        for kind in ("ban", "pick")
        for team_id in ("team_a", "team_b")
        for index in range(5)
    ]
    return {
        "series_id": 42,
        "branch": "main",
        "completed_game": {
            "game_number": 1,
            "winner": "team_a",
            "actions": actions,
            "team_sides": {"team_a": "blue", "team_b": "red"},
        },
        "score": {"team_a": 1, "team_b": 0},
        "confidence": {
            "tier": "insufficient_data",
            "sample_size": 0,
            "methodology": "Historical GRID teams were not uniquely matched to both Planner teams.",
        },
    }


def test_normalize_official_main_branch_summary() -> None:
    response = client.post("/scouting/summaries/normalize", json=make_summary_payload())

    assert response.status_code == 200
    assert response.json()["series_id"] == 42
    assert response.json()["game_number"] == 1
    assert response.json()["score"] == {"team_a": 1, "team_b": 0}


def test_summary_normalizer_accepts_a_skipped_ban_slot() -> None:
    payload = make_summary_payload()
    skipped_ban = next(
        action
        for action in payload["completed_game"]["actions"]
        if action["kind"] == "ban" and action["team_id"] == "team_a"
    )
    skipped_ban["champion_id"] = None

    response = client.post("/scouting/summaries/normalize", json=payload)

    assert response.status_code == 200
    assert any(
        action["kind"] == "ban" and action["champion_id"] is None
        for action in response.json()["completed_game"]["actions"]
    )


def test_summary_normalizer_rejects_non_main_branch() -> None:
    payload = make_summary_payload()
    payload["branch"] = "scenario_a"

    response = client.post("/scouting/summaries/normalize", json=payload)

    assert response.status_code == 422


def test_summary_normalizer_rejects_inconsistent_score_or_incomplete_game() -> None:
    payload = make_summary_payload()
    payload["score"] = {"team_a": 1, "team_b": 1}
    invalid_score = client.post("/scouting/summaries/normalize", json=payload)

    payload = make_summary_payload()
    payload["completed_game"]["actions"] = payload["completed_game"]["actions"][:-1]
    incomplete_game = client.post("/scouting/summaries/normalize", json=payload)

    assert invalid_score.status_code == 422
    assert incomplete_game.status_code == 422


def test_summary_normalizer_requires_confidence_tier_to_match_sample_size() -> None:
    payload = make_summary_payload()
    payload["confidence"].update(tier="high", sample_size=3)

    response = client.post("/scouting/summaries/normalize", json=payload)

    assert response.status_code == 422
