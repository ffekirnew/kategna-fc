# The `client` fixture is in conftest.py.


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


def test_starter_tactics_are_added_once(client):
    setup_coach(client)
    names = sorted(t["name"] for t in client.get("/api/tactics").json())
    assert names == ["Build from the back", "High press", "Kick-off routine", "Mid block and counter", "Protect a lead"]
    tactic = client.get("/api/tactics").json()[0]
    assert client.delete(f"/api/tactics/{tactic['id']}").status_code == 204
    from kategna import server

    server.init_db()  # a restart must not bring it back
    assert len(client.get("/api/tactics").json()) == 4


def test_positions_on_accounts(client):
    setup_coach(client)
    r = client.post("/api/users", json={
        "name": "Abel", "email": "abel@example.com", "password": "password2",
        "primary_position": "striker", "secondary_position": "winger",
    })
    assert r.status_code == 201
    abel = r.json()
    assert (abel["primary_position"], abel["secondary_position"]) == ("striker", "winger")
    # null clears one; leaving a field out keeps it
    r = client.patch(f"/api/users/{abel['id']}", json={"secondary_position": None})
    assert (r.json()["primary_position"], r.json()["secondary_position"]) == ("striker", None)
    assert client.post("/api/users", json={
        "name": "X", "email": "x@example.com", "password": "password3", "primary_position": "libero",
    }).status_code == 422


def test_resources(client):
    setup_coach(client)
    video = {"url": "https://www.youtube.com/watch?v=abcdefghijk", "topic": "pressing", "note": "Watch from 2:10"}
    r = client.post("/api/resources", json={"name": "Pressing triggers", "data": video})
    assert r.status_code == 201
    assert client.get("/api/resources").json()[0]["data"]["topic"] == "pressing"
    bad = {**video, "url": "javascript:alert(1)"}
    assert client.post("/api/resources", json={"name": "x", "data": bad}).status_code == 422
    assert client.get("/api/video-info", params={"url": "http://127.0.0.1:8000/"}).status_code == 400


def test_old_databases_accept_resources(tmp_path, monkeypatch):
    """A database made before resources had a CHECK on docs.kind; init must remove it."""
    import sqlite3
    from fastapi.testclient import TestClient
    from kategna import server

    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    conn.executescript("""
        CREATE TABLE docs (id INTEGER PRIMARY KEY,
          kind TEXT NOT NULL CHECK (kind IN ('formation', 'tactic', 'lineup')),
          name TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by INTEGER);
        INSERT INTO docs (kind, name, data, updated_at) VALUES ('lineup', '2026-11-26', '{}', 'x');
    """)
    conn.commit()
    conn.close()
    monkeypatch.setattr(server, "DB_PATH", str(path))
    monkeypatch.setattr(server, "LEAGUE_URL", "")
    with TestClient(server.app) as c:
        setup_coach(c)
        video = {"url": "https://youtu.be/abcdefghijk", "topic": "defending"}
        assert c.post("/api/resources", json={"name": "Jockeying", "data": video}).status_code == 201
        assert [l["name"] for l in c.get("/api/lineups").json()] == ["2026-11-26"]


def test_availability_is_kept_with_the_lineup(client):
    coach = setup_coach(client)
    formation = client.get("/api/formations").json()[0]
    lineup = {"formation_id": formation["id"], "starters": [None] * 6, "availability": {str(coach["id"]): "maybe"}}
    r = client.post("/api/lineups", json={"name": "2026-12-03", "data": lineup})
    assert r.json()["data"]["availability"] == {str(coach["id"]): "maybe"}
    bad = {**lineup, "availability": {str(coach["id"]): "probably"}}
    assert client.post("/api/lineups", json={"name": "2026-12-10", "data": bad}).status_code == 422


def test_games_have_ordered_tactics_and_old_ones_upgrade(client):
    from kategna import server
    import json, sqlite3

    setup_coach(client)
    formation = client.get("/api/formations").json()[0]
    t1, t2 = [t["id"] for t in client.get("/api/tactics").json()[:2]]
    game = {"formation_id": formation["id"], "starters": [None] * 6, "tactic_ids": [t2, t1, t2]}
    r = client.post("/api/lineups", json={"name": "2026-12-03", "data": game})
    assert r.json()["data"]["tactic_ids"] == [t2, t1]
    # a lineup saved before tactic_ids, with the old single tactic_id
    conn = sqlite3.connect(server.DB_PATH)
    conn.execute("INSERT INTO docs (kind, name, data, updated_at) VALUES ('lineup', '2026-11-26', ?, 'x')",
                 (json.dumps({"formation_id": formation["id"], "tactic_id": t1, "starters": [None] * 6}),))
    conn.commit()
    old = next(l for l in client.get("/api/lineups").json() if l["name"] == "2026-11-26")
    assert old["data"]["tactic_ids"] == [t1]
    assert "tactic_id" not in old["data"]


def test_tactics_carry_opponents(client):
    setup_coach(client)
    press = next(t for t in client.get("/api/tactics").json() if t["name"] == "High press")
    assert len(press["data"]["defence"]["frames"][0]["opponents"]) == 6
    data = press["data"]
    data["attack"]["frames"][0]["opponents"] = [{"x": 50, "y": 9}] * 7
    assert client.put(f"/api/tactics/{press['id']}", json={"name": press["name"], "data": data}).status_code == 422


def test_opponents_reach_existing_starter_tactics_once(client):
    """A database seeded before opponents existed gets them, without overwriting a coach's own."""
    import json, sqlite3
    from kategna import server

    setup_coach(client)
    conn = sqlite3.connect(server.DB_PATH)
    conn.row_factory = sqlite3.Row
    row = conn.execute("SELECT id, data FROM docs WHERE name = 'High press'").fetchone()
    data = json.loads(row["data"])
    for f in data["attack"]["frames"] + data["defence"]["frames"]:
        f["opponents"] = []
    data["attack"]["frames"][0]["opponents"] = [{"x": 10, "y": 10}]  # a coach's own pin
    conn.execute("UPDATE docs SET data = ? WHERE id = ?", (json.dumps(data), row["id"]))
    conn.execute("DELETE FROM meta WHERE key = 'starter_opponents'")
    conn.commit()
    server.init_db()
    press = next(t for t in client.get("/api/tactics").json() if t["name"] == "High press")
    assert press["data"]["attack"]["frames"][0]["opponents"] == [{"x": 10.0, "y": 10.0}]
    assert len(press["data"]["defence"]["frames"][0]["opponents"]) == 6
