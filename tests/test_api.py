# The `client` fixture is in conftest.py.


def setup_coach(client):
    r = client.post("/api/setup", json={"name": "Coach", "username": "kategna_coach", "pin": "123456"})
    assert r.status_code == 200
    return r.json()


def test_setup_only_once(client):
    assert client.get("/api/setup").json() == {"needed": True}
    assert setup_coach(client)["role"] == "coach"
    assert client.get("/api/setup").json() == {"needed": False}
    r = client.post("/api/setup", json={"name": "X", "username": "someone_x", "pin": "123456"})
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
    r = client.post("/api/users", json={"name": "Abebe", "username": "abebe_k", "pin": "234567"})
    assert r.status_code == 201
    client.post("/api/logout")

    assert client.post("/api/login", json={"username": "abebe_k", "pin": "000000"}).status_code == 401
    assert client.post("/api/login", json={"username": "@ABEBE_K", "pin": "234567"}).json()["role"] == "player"
    assert len(client.get("/api/formations").json()) == 5
    formation = client.get("/api/formations").json()[0]
    assert client.put(f"/api/formations/{formation['id']}", json=formation).status_code == 403
    assert client.post("/api/users", json={"name": "X", "username": "someone_x", "pin": "345678"}).status_code == 403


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
        assert client.post("/api/login", json={"username": "kategna_coach", "pin": "000000"}).status_code == 401
    # even the right password waits once the limit is hit
    r = client.post("/api/login", json={"username": "kategna_coach", "pin": "123456"})
    assert r.status_code == 429
    server.failures.clear()
    assert client.post("/api/login", json={"username": "kategna_coach", "pin": "123456"}).status_code == 200


def signed_init_data(token: str, user_id: int, age: int = 0, username: str | None = None) -> str:
    """Init data signed the way Telegram signs it for a Mini App."""
    import hashlib, hmac, json, time
    from urllib.parse import urlencode

    fields = {
        "auth_date": str(int(time.time()) - age),
        "query_id": "AAH",
        "user": json.dumps({"id": user_id, "first_name": "Abebe", **({"username": username} if username else {})}, separators=(",", ":")),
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
    data = signed_init_data("123:test-token", 777, username="Kategna_Coach")

    # linked to nobody yet
    client.post("/api/logout")
    assert client.post("/api/telegram/login", json={"init_data": data}).status_code == 404

    # log in once with username and PIN, then link
    client.post("/api/login", json={"username": "kategna_coach", "pin": "123456"})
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


def test_bot_answers_available_in_a_group(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    monkeypatch.setattr(server, "club_today", lambda: "2026-12-03")
    sent = []
    monkeypatch.setattr(server, "bot_api", lambda method, payload: sent.append(payload))
    headers = {"x-telegram-bot-api-secret-token": server.webhook_secret()}
    coach = setup_coach(client)
    ids = [client.post("/api/users", json={"name": n, "username": u, "pin": "345678"}).json()["id"]
           for n, u in [("Abel Hubena", "abel_h"), ("Abel Tesfaye", "abel_t"), ("Segni Habulu", "segni_h")]]
    formation = client.get("/api/formations").json()[0]
    lineup = lambda availability: {"formation_id": formation["id"], "starters": [None] * 6, "availability": availability}
    assert client.post("/api/lineups", json={"name": "2026-11-26", "data": lineup({})}).status_code == 201
    assert client.post("/api/lineups", json={"name": "2026-12-03", "data": lineup(
        {str(coach["id"]): "in", str(ids[0]): "out", str(ids[1]): "maybe"})}).status_code == 201
    with server.db() as conn:
        conn.execute("UPDATE users SET telegram_id = 777 WHERE id = ?", (coach["id"],))

    def say(text, sender=777):
        sent.clear()
        update = {"message": {"message_id": 5, "text": text, "from": {"id": sender},
                              "chat": {"id": -100, "type": "supergroup"}}}
        assert client.post("/api/telegram/webhook", json=update, headers=headers).status_code == 200
        return list(sent)

    [msg] = say("/who_is_available@KategnaBot")
    assert msg["chat_id"] == -100 and msg["reply_parameters"]["message_id"] == 5
    assert "Thu 3 Dec" in msg["text"]
    assert "✅ In (1): Coach" in msg["text"]
    assert "🤔 Maybe (1): Abel T." in msg["text"] and "❌ Out (1): Abel H." in msg["text"]
    assert "⏳ Not set (1): @segni_h" in msg["text"]
    # strangers get no squad news, and ordinary group chat is ignored
    [msg] = say("/who_is_available", sender=999)
    assert "Only the squad" in msg["text"]
    assert say("who's available?") == []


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
        "name": "Abel", "username": "abel_t", "pin": "234567",
        "primary_position": "striker", "secondary_position": "winger",
    })
    assert r.status_code == 201
    abel = r.json()
    assert (abel["primary_position"], abel["secondary_position"]) == ("striker", "winger")
    # null clears one; leaving a field out keeps it
    r = client.patch(f"/api/users/{abel['id']}", json={"secondary_position": None})
    assert (r.json()["primary_position"], r.json()["secondary_position"]) == ("striker", None)
    assert client.post("/api/users", json={
        "name": "X", "username": "someone_x", "pin": "345678", "primary_position": "libero",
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


def test_pins_numbers_and_changing_your_own_pin(client):
    setup_coach(client)
    r = client.post("/api/users", json={"name": "Abel Tesfaye", "username": "abel_t", "pin": "4321", "number": 9})
    assert r.status_code == 201 and r.json()["number"] == 9 and r.json()["has_pin"]
    # a PIN is 4 to 6 digits; a shirt number is 1 to 99 and belongs to one player
    assert client.post("/api/users", json={"name": "X", "username": "someone_x", "pin": "12ab"}).status_code == 422
    assert client.post("/api/users", json={"name": "X", "username": "someone_x", "pin": "1234", "number": 100}).status_code == 422
    assert client.post("/api/users", json={"name": "X", "username": "someone_x", "pin": "1234", "number": 9}).status_code == 409
    client.post("/api/logout")
    assert client.post("/api/login", json={"username": "abel_t", "pin": "4321"}).status_code == 200
    assert client.post("/api/me/pin", json={"current": "0000", "new": "8642"}).status_code == 401
    assert client.post("/api/me/pin", json={"current": "4321", "new": "8642"}).status_code == 200
    client.post("/api/logout")
    assert client.post("/api/login", json={"username": "abel_t", "pin": "4321"}).status_code == 401
    assert client.post("/api/login", json={"username": "abel_t", "pin": "8642"}).status_code == 200


def test_an_old_password_still_works_until_a_pin_is_set(client):
    """Accounts from before PINs keep their password, typed in the PIN field."""
    import sqlite3
    from kategna import server

    setup_coach(client)
    conn = sqlite3.connect(server.DB_PATH)
    conn.execute("UPDATE users SET password = ?, pin_set = 0", (server.hash_password("an old password"),))
    conn.commit()
    client.post("/api/logout")
    me = client.post("/api/login", json={"username": "kategna_coach", "pin": "an old password"}).json()
    assert me["has_pin"] is False
    assert client.post("/api/me/pin", json={"current": "an old password", "new": "5555"}).json()["has_pin"] is True


def test_tactic_steps_have_a_ball(client):
    setup_coach(client)
    kickoff = next(t for t in client.get("/api/tactics").json() if t["name"] == "Kick-off routine")
    assert kickoff["data"]["attack"]["frames"][0]["ball"] == {"x": 50.0, "y": 50.0}


def test_goals_assists_and_joined_dates(client):
    coach = setup_coach(client)
    formation = client.get("/api/formations").json()[0]
    me = str(coach["id"])
    game = {"formation_id": formation["id"], "starters": [None] * 6, "goals": {me: 2, "999": 0}, "assists": {me: 1}}
    r = client.post("/api/lineups", json={"name": "2026-11-26", "data": game})
    assert r.json()["data"]["goals"] == {me: 2} and r.json()["data"]["assists"] == {me: 1}
    assert client.post("/api/lineups", json={"name": "2026-11-19", "data": {**game, "goals": {me: -1}}}).status_code == 422
    r = client.patch(f"/api/users/{coach['id']}", json={"joined_on": "2024-03"})
    assert r.json()["joined_on"] == "2024-03"
    assert client.patch(f"/api/users/{coach['id']}", json={"joined_on": "2024-13"}).status_code == 422
    assert client.patch(f"/api/users/{coach['id']}", json={"joined_on": None}).json()["joined_on"] is None


def test_who_played_is_kept_without_a_lineup(client):
    coach = setup_coach(client)
    formation = client.get("/api/formations").json()[0]
    game = {"formation_id": formation["id"], "starters": [None] * 6, "played": [coach["id"], coach["id"]]}
    r = client.post("/api/lineups", json={"name": "2026-10-15", "data": game})
    assert r.json()["data"]["played"] == [coach["id"]]


def test_one_captain_at_a_time(client):
    coach = setup_coach(client)
    abel = client.post("/api/users", json={"name": "Abel T", "username": "abel_t", "pin": "4321"}).json()
    assert client.patch(f"/api/users/{coach['id']}", json={"captain": True}).json()["captain"] is True
    assert client.patch(f"/api/users/{abel['id']}", json={"captain": True}).json()["captain"] is True
    captains = [u["name"] for u in client.get("/api/users").json() if u["captain"]]
    assert captains == ["Abel T"]
    assert client.patch(f"/api/users/{abel['id']}", json={"captain": False}).json()["captain"] is False


def test_in_telegram_the_username_must_be_your_own(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    setup_coach(client)
    abebe = client.post("/api/users", json={"name": "Abebe", "username": "abebe_k", "pin": "234567"}).json()
    client.post("/api/logout")
    server.failures.clear()

    # someone else's Telegram can't sign in as the coach, even with the right PIN
    theirs = signed_init_data("123:test-token", 888, username="abebe_k")
    r = client.post("/api/login", json={"username": "kategna_coach", "pin": "123456", "init_data": theirs})
    assert r.status_code == 401 and "@abebe_k" in r.json()["detail"]
    nameless = signed_init_data("123:test-token", 888)
    assert client.post("/api/login", json={"username": "abebe_k", "pin": "234567", "init_data": nameless}).status_code == 401
    assert client.get("/api/me").status_code == 401

    # their own username, any case, with an @: signed in and linked
    r = client.post("/api/login", json={"username": "@Abebe_K", "pin": "234567", "init_data": theirs})
    assert r.status_code == 200 and r.json()["id"] == abebe["id"] and r.json()["telegram"] is True
    client.post("/api/logout")
    assert client.post("/api/telegram/login", json={"init_data": theirs}).json()["id"] == abebe["id"]

    # a forged launch is refused outright
    forged = signed_init_data("999:someone-else", 888, username="abebe_k")
    assert client.post("/api/login", json={"username": "abebe_k", "pin": "234567", "init_data": forged}).status_code == 401


def test_usernames(client):
    coach = setup_coach(client)
    assert coach["username"] == "kategna_coach"
    for bad in ["abc", "has space", "x" * 33, "dash-ed"]:
        assert client.post("/api/users", json={"name": "X", "username": bad, "pin": "1234"}).status_code == 422
    assert client.post("/api/users", json={"name": "X", "username": "KATEGNA_coach", "pin": "1234"}).status_code == 409
    abel = client.post("/api/users", json={"name": "Abel", "username": "@abel_t", "pin": "1234"}).json()
    assert abel["username"] == "abel_t"
    assert client.patch(f"/api/users/{abel['id']}", json={"username": "kategna_coach"}).status_code == 409
    assert client.patch(f"/api/users/{abel['id']}", json={"username": "abel_new"}).json()["username"] == "abel_new"
    client.post("/api/logout")
    assert client.post("/api/login", json={"username": "abel_new", "pin": "1234"}).status_code == 200


def test_accounts_from_before_usernames(tmp_path, monkeypatch):
    """An old database: email required, no usernames. It's copied without losing anyone."""
    import sqlite3
    from fastapi.testclient import TestClient
    from kategna import server

    path = tmp_path / "old.db"
    conn = sqlite3.connect(path)
    conn.executescript("""
        CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
          password TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('coach', 'player')), created_at TEXT NOT NULL);
        CREATE TABLE sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          expires_at TEXT NOT NULL);
    """)
    conn.execute("INSERT INTO users VALUES (1, 'Coach', 'coach@example.com', ?, 'coach', '2025-01-01')", (server.hash_password("123456"),))
    conn.execute("INSERT INTO sessions VALUES ('tok', 1, '2999-01-01')")
    conn.commit()
    conn.close()

    monkeypatch.setattr(server, "DB_PATH", str(path))
    monkeypatch.setattr(server, "LEAGUE_URL", "")
    with TestClient(server.app) as client:
        # the session survived the copy
        client.cookies.set(server.COOKIE, "tok")
        assert client.get("/api/me").json()["username"] is None
        client.cookies.clear()
        # emails don't sign in any more; a coach gives the account a username
        assert client.post("/api/login", json={"username": "coach@example.com", "pin": "123456"}).status_code == 401
        client.cookies.set(server.COOKIE, "tok")
        assert client.post("/api/users", json={"name": "New", "username": "new_one", "pin": "1234"}).status_code == 201
        client.patch("/api/users/1", json={"username": "kategna_coach"})
        client.post("/api/logout")
        server.failures.clear()
        assert client.post("/api/login", json={"username": "kategna_coach", "pin": "123456"}).status_code == 200


def test_players_set_their_own_availability_from_telegram(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    today = "2026-12-03"
    monkeypatch.setattr(server, "club_today", lambda: today)
    sent = []
    monkeypatch.setattr(server, "bot_api", lambda method, payload: sent.append(payload))
    headers = {"x-telegram-bot-api-secret-token": server.webhook_secret()}
    coach = setup_coach(client)
    player = client.post("/api/users", json={"name": "Segni Habulu", "username": "SegniH", "pin": "345678"}).json()
    formation = client.get("/api/formations").json()[0]
    lineup = {"formation_id": formation["id"], "starters": [None] * 6, "availability": {str(coach["id"]): "out"}}
    game = client.post("/api/lineups", json={"name": "2026-12-03", "data": lineup}).json()
    with server.db() as conn:
        conn.execute("UPDATE users SET telegram_id = 777 WHERE id = ?", (coach["id"],))
        conn.execute("UPDATE users SET telegram_id = 888 WHERE id = ?", (player["id"],))

    def say(text, sender):
        sent.clear()
        update = {"message": {"message_id": 5, "text": text, "from": {"id": sender},
                              "chat": {"id": -100, "type": "supergroup"}}}
        assert client.post("/api/telegram/webhook", json=update, headers=headers).status_code == 200
        return sent[0]["text"]

    assert say("/maybe", 888) == "🤔 Segni: maybe for Thu 3 Dec\n0 in · 1 maybe · 1 out · 0 not set"
    assert say("/available@kategna_fc_bot", 888).startswith("✅ Segni: in for")
    assert say("/out", 888).startswith("❌ Segni: out for")
    assert say("/in", 888).startswith("✅ Segni: in for")  # the old name still works
    # each answer touches only the sender, and the rest of the lineup is kept
    data = next(l for l in client.get("/api/lineups").json() if l["id"] == game["id"])["data"]
    assert data["availability"] == {str(coach["id"]): "out", str(player["id"]): "in"}
    assert data["formation_id"] == formation["id"]
    # strangers can't, and with no upcoming lineup there's nothing to answer for
    assert "Only the squad" in say("/in", 999)
    today = "2026-12-04"
    assert "No upcoming game" in say("/out", 888)


def test_coach_save_keeps_what_players_said_from_telegram(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    monkeypatch.setattr(server, "club_today", lambda: "2026-12-03")
    monkeypatch.setattr(server, "bot_api", lambda method, payload: None)
    coach = setup_coach(client)
    a, b, c = (client.post("/api/users", json={"name": n, "username": u, "pin": "345678"}).json()["id"]
               for n, u in [("Ann One", "ann_one"), ("Ben Two", "ben_two"), ("Cal Three", "cal_three")])
    formation = client.get("/api/formations").json()[0]
    loaded = {"formation_id": formation["id"], "starters": [None] * 6, "availability": {str(b): "maybe", str(c): "in"}}
    game = client.post("/api/lineups", json={"name": "2026-12-03", "data": loaded}).json()
    with server.db() as conn:
        conn.execute("UPDATE users SET telegram_id = 888 WHERE id = ?", (a,))
    # while the coach has the page open, Ann says she's in from Telegram
    update = {"message": {"message_id": 1, "text": "/in", "from": {"id": 888}, "chat": {"id": 888, "type": "private"}}}
    client.post("/api/telegram/webhook", json=update, headers={"x-telegram-bot-api-secret-token": server.webhook_secret()})
    # the coach marks Ben out and clears Cal, from the copy they loaded before Ann answered
    edited = {**loaded, "availability": {str(b): "out"}, "availability_base": loaded["availability"]}
    r = client.put(f"/api/lineups/{game['id']}", json={"name": "2026-12-03", "data": edited})
    assert r.status_code == 200
    assert r.json()["data"]["availability"] == {str(a): "in", str(b): "out"}
    assert "availability_base" not in r.json()["data"]


def test_players_set_their_own_availability_on_the_site(client, monkeypatch):
    from kategna import server

    monkeypatch.setattr(server, "club_today", lambda: "2026-12-03")
    coach = setup_coach(client)
    client.post("/api/users", json={"name": "Segni Habulu", "username": "SegniH", "pin": "345678"})
    formation = client.get("/api/formations").json()[0]
    lineup = lambda: {"formation_id": formation["id"], "starters": [None] * 6, "availability": {str(coach["id"]): "in"}}
    past = client.post("/api/lineups", json={"name": "2026-11-26", "data": lineup()}).json()
    game = client.post("/api/lineups", json={"name": "2026-12-03", "data": lineup()}).json()
    client.post("/api/logout")
    me = client.post("/api/login", json={"username": "SegniH", "pin": "345678"}).json()

    r = client.put(f"/api/lineups/{game['id']}/availability", json={"status": "maybe"})
    assert r.status_code == 200
    assert r.json()["data"]["availability"] == {str(coach["id"]): "in", str(me["id"]): "maybe"}
    # cleared back to not asked
    r = client.put(f"/api/lineups/{game['id']}/availability", json={"status": None})
    assert r.json()["data"]["availability"] == {str(coach["id"]): "in"}
    # only for games still to come, only real lineups, and still no editing the rest
    assert client.put(f"/api/lineups/{past['id']}/availability", json={"status": "in"}).status_code == 403
    assert client.put("/api/lineups/9999/availability", json={"status": "in"}).status_code == 404
    assert client.put(f"/api/lineups/{game['id']}/availability", json={"status": "yes"}).status_code == 422
    assert client.put(f"/api/lineups/{game['id']}", json={"name": "2026-12-03", "data": lineup()}).status_code == 403
    client.post("/api/logout")
    assert client.put(f"/api/lineups/{game['id']}/availability", json={"status": "in"}).status_code == 401


def test_club_today_is_londons_date(monkeypatch):
    from kategna import server

    class Late(server.datetime):  # 23:30 UTC on 2 Dec is still 2 Dec in London (GMT)
        @classmethod
        def now(cls, tz=None):
            return server.datetime(2026, 12, 2, 23, 30, tzinfo=server.UTC).astimezone(tz)

    monkeypatch.setattr(server, "datetime", Late)
    assert server.club_today() == "2026-12-02"


def test_bot_next_match(client, monkeypatch):
    import json as json_
    from kategna import server
    from tests.test_matchday import LEAGUE

    monkeypatch.setattr(server, "BOT_TOKEN", "123:test-token")
    sent, photos = [], []
    monkeypatch.setattr(server, "bot_api", lambda method, payload: sent.append(payload))
    monkeypatch.setattr(server, "bot_upload", lambda method, fields, name, content: photos.append((fields, content)))
    coach = setup_coach(client)
    with server.db() as conn:
        conn.execute("UPDATE users SET telegram_id = 777 WHERE id = ?", (coach["id"],))
    update = {"message": {"message_id": 1, "text": "/next_match", "from": {"id": 777}, "chat": {"id": -100, "type": "group"}}}
    headers = {"x-telegram-bot-api-secret-token": server.webhook_secret()}

    client.post("/api/telegram/webhook", json=update, headers=headers)
    assert "No league data yet" in sent[-1]["text"]

    with server.db() as conn:
        conn.execute("INSERT OR REPLACE INTO league (id, data) VALUES (1, ?)", (json_.dumps(LEAGUE),))
    monkeypatch.setattr(server.matchday, "next_fixture", lambda data, now: data["fixtures"][0])
    formation = client.get("/api/formations").json()[0]
    client.post("/api/lineups", json={"name": "2026-12-03", "data": {
        "formation_id": formation["id"], "starters": [None] * 6, "availability": {str(coach["id"]): "in"}}})
    client.post("/api/lineups", json={"name": "2026-11-26", "data": {
        "formation_id": formation["id"], "starters": [None] * 6, "goals": {str(coach["id"]): 2}}})
    sent.clear()
    client.post("/api/telegram/webhook", json=update, headers=headers)
    # one photo, a PNG, with the whole summary as its caption
    assert sent == [] and len(photos) == 1
    fields, png = photos[0]
    assert png.startswith(b"\x89PNG") and fields["chat_id"] == "-100" and fields["parse_mode"] == "HTML"
    text = fields["caption"]
    assert text.startswith("🏟️ <b>United v Kategna</b>")
    assert "📰 <b>The story</b>" in text and "scorers" not in text
    # the numbers are on the card, not repeated in the words
    assert "Table" not in text and "Win:" not in text

    # too long for a caption: the card with the first line, then the summary as a message
    monkeypatch.setattr(server, "CAPTION_LIMIT", 100)
    photos.clear()
    client.post("/api/telegram/webhook", json=update, headers=headers)
    assert photos[0][0]["caption"].startswith("🏟️ <b>United v Kategna") and "\n" not in photos[0][0]["caption"]
    assert sent[-1]["text"] == text


def test_team_profiles(client):
    coach = setup_coach(client)
    tactic = client.get("/api/tactics").json()[0]
    profile = {"style": "Press high, long balls", "formation_id": client.get("/api/formations").json()[0]["id"],
               "formation_note": "keeper sweeps", "players": "#9 is quick", "tactic_ids": [tactic["id"], tactic["id"]], "notes": ""}
    r = client.post("/api/teams", json={"name": "Split the xG", "data": profile})
    assert r.status_code == 201
    team = r.json()
    assert team["data"]["tactic_ids"] == [tactic["id"]]  # no tactic twice
    # one profile per team
    assert client.post("/api/teams", json={"name": "Split the xG", "data": {}}).status_code == 409
    assert client.put(f"/api/teams/{team['id']}", json={"name": "Split the xG", "data": {**profile, "notes": "red kit"}}).json()["data"]["notes"] == "red kit"
    assert client.post("/api/teams", json={"name": "IU FC", "data": {"style": "x" * 4001}}).status_code == 422
    # players read profiles but can't write them
    client.post("/api/users", json={"name": "Segni Habulu", "username": "SegniH", "pin": "345678"})
    client.post("/api/logout")
    client.post("/api/login", json={"username": "SegniH", "pin": "345678"})
    assert [t["name"] for t in client.get("/api/teams").json()] == ["Split the xG"]
    assert client.post("/api/teams", json={"name": "IU FC", "data": {}}).status_code == 403
    assert client.put(f"/api/teams/{team['id']}", json={"name": "Split the xG", "data": {}}).status_code == 403
