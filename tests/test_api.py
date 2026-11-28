import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "DB_PATH", str(tmp_path / "test.db"))
    with TestClient(server.app) as c:
        yield c


def setup_coach(client):
    r = client.post("/api/setup", json={"name": "Coach", "email": "coach@example.com", "password": "password1"})
    assert r.status_code == 200
    return r.json()


def test_setup_only_once(client):
    assert client.get("/api/setup").json() == {"needed": True}
    assert setup_coach(client)["role"] == "coach"
    assert client.get("/api/setup").json() == {"needed": False}
    r = client.post("/api/setup", json={"name": "X", "email": "x@example.com", "password": "password1"})
    assert r.status_code == 409


def test_everything_needs_login(client):
    for path in ["/api/me", "/api/users", "/api/formations", "/api/tactics", "/api/lineups"]:
        assert client.get(path).status_code == 401


def test_default_formations(client):
    setup_coach(client)
    names = [f["name"] for f in client.get("/api/formations").json()]
    assert names == ["1-2-2", "1-3-1", "2-1-2", "2-2-1", "3-1-1"]


def test_players_can_view_but_not_edit(client):
    setup_coach(client)
    r = client.post("/api/users", json={"name": "Abebe", "email": "abebe@example.com", "password": "password2"})
    assert r.status_code == 201
    client.post("/api/logout")

    assert client.post("/api/login", json={"email": "abebe@example.com", "password": "nope"}).status_code == 401
    assert client.post("/api/login", json={"email": "ABEBE@example.com", "password": "password2"}).json()["role"] == "player"
    assert len(client.get("/api/formations").json()) == 5
    formation = client.get("/api/formations").json()[0]
    assert client.put(f"/api/formations/{formation['id']}", json=formation).status_code == 403
    assert client.post("/api/users", json={"name": "X", "email": "x@example.com", "password": "password3"}).status_code == 403


def test_lineup_round_trip_and_validation(client):
    coach = setup_coach(client)
    formation = client.get("/api/formations").json()[0]
    lineup = {"formation_id": formation["id"], "starters": [coach["id"], None, None, None, None, None], "bench": []}
    r = client.post("/api/lineups", json={"name": "2026-12-03", "data": lineup})
    assert r.status_code == 201
    assert r.json()["data"]["starters"][0] == coach["id"]
    # five starters is not a 6-a-side lineup
    bad = {**lineup, "starters": lineup["starters"][:5]}
    assert client.post("/api/lineups", json={"name": "2026-12-10", "data": bad}).status_code == 422


def test_tactic_frames(client):
    setup_coach(client)
    pos = [{"x": 50, "y": 90}] * 6
    tactic = {
        "labels": ["GK", "LB", "RB", "LM", "RM", "ST"],
        "notes": [""] * 6,
        "attack": {"frames": [{"positions": pos, "arrows": [{"x1": 10, "y1": 10, "x2": 20, "y2": 20, "kind": "pass"}]}]},
        "defence": {"frames": [{"positions": pos}]},
    }
    r = client.post("/api/tactics", json={"name": "Kick-off routine", "data": tactic})
    assert r.status_code == 201
    assert r.json()["data"]["attack"]["frames"][0]["arrows"][0]["kind"] == "pass"


def test_login_is_throttled(client):
    from kategna import server

    setup_coach(client)
    client.post("/api/logout")
    server.failures.clear()
    for _ in range(server.LOGIN_LIMIT):
        assert client.post("/api/login", json={"email": "coach@example.com", "password": "wrong"}).status_code == 401
    # even the right password waits once the limit is hit
    r = client.post("/api/login", json={"email": "coach@example.com", "password": "password1"})
    assert r.status_code == 429
    server.failures.clear()
    assert client.post("/api/login", json={"email": "coach@example.com", "password": "password1"}).status_code == 200
