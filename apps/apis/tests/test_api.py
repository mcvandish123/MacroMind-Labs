from fastapi.testclient import TestClient

from api.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_create_and_get_series():
    res = client.post(
        "/series", json={"blue_team": "C9", "red_team": "TL", "best_of": 5}
    )
    assert res.status_code == 201
    series_id = res.json()["id"]
    assert client.get(f"/series/{series_id}").json()["red_team"] == "TL"
