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


def signed_init_data(token: str, user_id: int, age: int = 0) -> str:
    """Init data signed the way Telegram signs it for a Mini App."""
    import hashlib, hmac, json, time
    from urllib.parse import urlencode

    fields = {
        "auth_date": str(int(time.time()) - age),
        "query_id": "AAH",
        "user": json.dumps({"id": user_id, "first_name": "Abebe"}, separators=(",", ":")),
    }
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
    fields["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return urlencode(fields)


def test_telegram_link_and_login(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    coach = setup_coach(client)
    assert coach["telegram"] is False
    data = signed_init_data("123:test-token", 777)

    # linked to nobody yet
    client.post("/api/logout")
    assert client.post("/api/telegram/login", json={"init_data": data}).status_code == 404

    # log in once with email and password, then link
    client.post("/api/login", json={"email": "coach@example.com", "password": "password1"})
    assert client.post("/api/telegram/link", json={"init_data": data}).json()["telegram"] is True

    # from now on Telegram alone logs in
    client.post("/api/logout")
    r = client.post("/api/telegram/login", json={"init_data": data})
    assert r.status_code == 200 and r.json()["id"] == coach["id"]
    assert client.get("/api/me").status_code == 200


def test_telegram_rejects_forged_and_stale_data(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    setup_coach(client)
    forged = signed_init_data("999:someone-else", 777)
    assert client.post("/api/telegram/login", json={"init_data": forged}).status_code == 401
    stale = signed_init_data("123:test-token", 777, age=server.TELEGRAM_MAX_AGE + 60)
    assert client.post("/api/telegram/login", json={"init_data": stale}).status_code == 401
    tampered = signed_init_data("123:test-token", 777).replace("777", "778")
    assert client.post("/api/telegram/login", json={"init_data": tampered}).status_code == 401


def test_webhook_needs_telegrams_secret(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    assert client.post("/api/telegram/webhook", json={}).status_code == 403
