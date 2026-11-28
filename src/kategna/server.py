"""Kategna FC: accounts, formations, tactics and weekly lineups over a small JSON API.

Coaches edit everything and create every account; players log in to view. Formations,
tactics and lineups are stored as validated JSON documents in one table, since the
UI always reads and writes them whole.
"""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
import urllib.request
from urllib.parse import parse_qsl
from collections import defaultdict, deque
from contextlib import asynccontextmanager, contextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import Cookie, Depends, FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError, field_validator

DB_PATH = os.environ.get("KATEGNA_DB", "kategna.db")
WEB_DIR = os.environ.get("KATEGNA_WEB_DIR", str(Path(__file__).resolve().parents[2] / "web" / "dist"))
COOKIE = "kategna_session"
SESSION_DAYS = 30
# Set behind HTTPS (the public site), so the session cookie is never sent over plain HTTP.
SECURE_COOKIE = os.environ.get("KATEGNA_SECURE_COOKIE") == "1"
# Failed logins allowed per client address and per email address in the window, before a wait.
LOGIN_LIMIT = 8
LOGIN_WINDOW = 15 * 60
# The Telegram bot that opens the site as a Mini App. Unset turns Telegram sign-in off.
BOT_TOKEN = os.environ.get("KATEGNA_TELEGRAM_BOT_TOKEN", "")
SITE_URL = os.environ.get("KATEGNA_URL", "https://kategna.ffserver.cc")
# How old Telegram's signed launch data may be before it's refused.
TELEGRAM_MAX_AGE = 24 * 3600
SLOTS = 6  # a keeper and five outfield players

Role = Literal["coach", "player"]
Kind = Literal["formation", "tactic", "lineup"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('coach', 'player')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS docs (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('formation', 'tactic', 'lineup')),
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
);
"""

# x runs left to right and y from the opponent's goal (0) to ours (100).
DEFAULT_FORMATIONS = {
    "2-2-1": ("Solid at the back; the striker holds the ball up.",
              [("GK", 50, 91), ("LB", 30, 72), ("RB", 70, 72), ("LM", 28, 47), ("RM", 72, 47), ("ST", 50, 22)]),
    "1-2-2": ("One sweeper and two forwards; good for pressing high.",
              [("GK", 50, 91), ("CB", 50, 73), ("LM", 26, 52), ("RM", 74, 52), ("LF", 34, 25), ("RF", 66, 25)]),
    "2-1-2": ("Two at the back, a pivot in the middle, two up top.",
              [("GK", 50, 91), ("LB", 30, 72), ("RB", 70, 72), ("CM", 50, 50), ("LF", 34, 25), ("RF", 66, 25)]),
    "3-1-1": ("Defensive: three across the back to protect a lead.",
              [("GK", 50, 91), ("LB", 22, 71), ("CB", 50, 74), ("RB", 78, 71), ("CM", 50, 48), ("ST", 50, 23)]),
    "1-3-1": ("A diamond: wide midfielders give width going forward.",
              [("GK", 50, 91), ("CB", 50, 74), ("LM", 20, 50), ("CM", 50, 52), ("RM", 80, 50), ("ST", 50, 23)]),
}


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


# --- storage ---------------------------------------------------------------


def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


@contextmanager
def db():
    conn = connect()
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with db() as conn:
        conn.executescript(SCHEMA)
        # added with Telegram sign-in: the Telegram user each account is linked to
        if "telegram_id" not in [r["name"] for r in conn.execute("PRAGMA table_info(users)")]:
            conn.execute("ALTER TABLE users ADD COLUMN telegram_id INTEGER")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_telegram ON users(telegram_id)")
        if conn.execute("SELECT COUNT(*) FROM docs WHERE kind = 'formation'").fetchone()[0] == 0:
            for name, (description, slots) in DEFAULT_FORMATIONS.items():
                data = {"description": description, "slots": [{"label": l, "x": x, "y": y} for l, x, y in slots]}
                conn.execute(
                    "INSERT INTO docs (kind, name, data, updated_at) VALUES ('formation', ?, ?, ?)",
                    (name, json.dumps(data), now()),
                )


# --- passwords and sessions --------------------------------------------------


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"scrypt${salt.hex()}${digest.hex()}"


def check_password(password: str, stored: str) -> bool:
    _, salt, digest = stored.split("$")
    got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(got.hex(), digest)


def user_dict(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"], "name": row["name"], "email": row["email"], "role": row["role"],
        "telegram": row["telegram_id"] is not None,
    }


def start_session(response: Response, user_id: int) -> None:
    token = secrets.token_urlsafe(32)
    expires = datetime.now(UTC) + timedelta(days=SESSION_DAYS)
    with db() as conn:
        conn.execute("INSERT INTO sessions VALUES (?, ?, ?)", (token, user_id, expires.isoformat()))
    response.set_cookie(COOKIE, token, max_age=SESSION_DAYS * 86400, httponly=True, samesite="lax", secure=SECURE_COOKIE)


def current_user(kategna_session: Annotated[str | None, Cookie()] = None) -> dict:
    if kategna_session:
        with db() as conn:
            row = conn.execute(
                "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?",
                (kategna_session, datetime.now(UTC).isoformat()),
            ).fetchone()
        if row:
            return user_dict(row)
    raise HTTPException(401, "Log in first")


def coach(user: Annotated[dict, Depends(current_user)]) -> dict:
    if user["role"] != "coach":
        raise HTTPException(403, "Only coaches can change this")
    return user


User = Annotated[dict, Depends(current_user)]
Coach = Annotated[dict, Depends(coach)]


# --- request bodies ------------------------------------------------------------

Coord = Annotated[float, Field(ge=0, le=100)]


class Point(BaseModel):
    x: Coord
    y: Coord


class Slot(Point):
    label: str = Field(max_length=8)


class Arrow(BaseModel):
    x1: Coord
    y1: Coord
    x2: Coord
    y2: Coord
    kind: Literal["run", "pass"] = "run"


class Frame(BaseModel):
    positions: list[Point] = Field(min_length=SLOTS, max_length=SLOTS)
    arrows: list[Arrow] = Field(default_factory=list, max_length=40)


class Phase(BaseModel):
    frames: list[Frame] = Field(min_length=1, max_length=20)


class FormationData(BaseModel):
    description: str = Field("", max_length=500)
    slots: list[Slot] = Field(min_length=SLOTS, max_length=SLOTS)


class TacticData(BaseModel):
    description: str = Field("", max_length=2000)
    formation_id: int | None = None
    labels: list[str] = Field(min_length=SLOTS, max_length=SLOTS)
    notes: list[str] = Field(min_length=SLOTS, max_length=SLOTS)
    attack: Phase
    defence: Phase


class LineupData(BaseModel):
    formation_id: int
    tactic_id: int | None = None
    # one user id (or nobody) per slot of the formation, in the formation's order
    starters: list[int | None] = Field(min_length=SLOTS, max_length=SLOTS)
    bench: list[int] = Field(default_factory=list, max_length=20)
    notes: str = Field("", max_length=2000)


DATA_MODELS = {"formation": FormationData, "tactic": TacticData, "lineup": LineupData}


class DocIn(BaseModel):
    # a lineup's name is its match date, YYYY-MM-DD
    name: str = Field(min_length=1, max_length=80)
    data: dict


class Credentials(BaseModel):
    email: str
    password: str


class NewUser(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    email: str = Field(min_length=3, max_length=200)
    password: str = Field(min_length=8, max_length=200)
    role: Role = "player"

    @field_validator("email")
    @classmethod
    def looks_like_email(cls, v: str) -> str:
        if "@" not in v:
            raise ValueError("not an email address")
        return v.strip()


class UserPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    role: Role | None = None
    password: str | None = Field(None, min_length=8, max_length=200)


# --- app -----------------------------------------------------------------------

@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title="Kategna FC", lifespan=lifespan)


def user_count() -> int:
    with db() as conn:
        return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/setup")
def setup_needed():
    return {"needed": user_count() == 0}


@app.post("/api/setup")
def setup(body: NewUser, response: Response):
    """Create the first coach. Only works while there are no accounts at all."""
    with db() as conn:
        if conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
            raise HTTPException(409, "Already set up")
        cur = conn.execute(
            "INSERT INTO users (name, email, password, role, created_at) VALUES (?, ?, ?, 'coach', ?)",
            (body.name, body.email, hash_password(body.password), now()),
        )
    start_session(response, cur.lastrowid)
    return me_by_id(cur.lastrowid)


def me_by_id(user_id: int) -> dict:
    with db() as conn:
        return user_dict(conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


# Failed login times, per client address and per email address. Kept in memory: a restart
# clears them, which is fine for slowing down password guessing.
failures: dict[str, deque[float]] = defaultdict(deque)


def client_address(request: Request) -> str:
    # Cloudflare's tunnel is the only way in from outside, and it sets this header itself.
    return request.headers.get("cf-connecting-ip") or (request.client.host if request.client else "unknown")


def check_throttle(keys: list[str]) -> None:
    cutoff = time.monotonic() - LOGIN_WINDOW
    for key in keys:
        times = failures[key]
        while times and times[0] < cutoff:
            times.popleft()
        if len(times) >= LOGIN_LIMIT:
            wait = int(times[0] - cutoff) // 60 + 1
            raise HTTPException(429, f"Too many failed logins. Try again in {wait} minute{'s' if wait != 1 else ''}.")


@app.post("/api/login")
def login(body: Credentials, request: Request, response: Response):
    email = body.email.strip().lower()
    keys = [f"ip:{client_address(request)}", f"email:{email}"]
    check_throttle(keys)
    with db() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
    if not row or not check_password(body.password, row["password"]):
        now_ = time.monotonic()
        for key in keys:
            failures[key].append(now_)
        raise HTTPException(401, "Wrong email or password")
    for key in keys:
        failures.pop(key, None)
    start_session(response, row["id"])
    return user_dict(row)


@app.post("/api/logout")
def logout(response: Response, kategna_session: Annotated[str | None, Cookie()] = None):
    if kategna_session:
        with db() as conn:
            conn.execute("DELETE FROM sessions WHERE token = ?", (kategna_session,))
    response.delete_cookie(COOKIE)
    return {"ok": True}


@app.get("/api/me")
def me(user: User):
    return user


@app.get("/api/users")
def list_users(_: User):
    with db() as conn:
        return [user_dict(r) for r in conn.execute("SELECT * FROM users ORDER BY role, name COLLATE NOCASE")]


@app.post("/api/users", status_code=201)
def create_user(body: NewUser, _: Coach):
    with db() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO users (name, email, password, role, created_at) VALUES (?, ?, ?, ?, ?)",
                (body.name, body.email, hash_password(body.password), body.role, now()),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, f"{body.email} already has an account")
    return me_by_id(cur.lastrowid)


@app.patch("/api/users/{user_id}")
def update_user(user_id: int, body: UserPatch, user: Coach):
    if user_id == user["id"] and body.role == "player":
        raise HTTPException(400, "You can't take away your own coach role")
    with db() as conn:
        if not conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,)).fetchone():
            raise HTTPException(404, "No such user")
        if body.name is not None:
            conn.execute("UPDATE users SET name = ? WHERE id = ?", (body.name, user_id))
        if body.role is not None:
            conn.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
        if body.password is not None:
            conn.execute("UPDATE users SET password = ? WHERE id = ?", (hash_password(body.password), user_id))
            # a new password logs them out everywhere else
            conn.execute("DELETE FROM sessions WHERE user_id = ? AND user_id != ?", (user_id, user["id"]))
    return me_by_id(user_id)


@app.delete("/api/users/{user_id}", status_code=204)
def delete_user(user_id: int, user: Coach):
    if user_id == user["id"]:
        raise HTTPException(400, "You can't delete your own account")
    with db() as conn:
        conn.execute("DELETE FROM users WHERE id = ?", (user_id,))


def doc_dict(row: sqlite3.Row) -> dict:
    return {"id": row["id"], "name": row["name"], "data": json.loads(row["data"]), "updated_at": row["updated_at"]}


def validated(kind: Kind, body: DocIn) -> str:
    try:
        data = DATA_MODELS[kind].model_validate(body.data)
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False, include_context=False, include_input=False))
    return data.model_dump_json()


@app.get("/api/{kind}s")
def list_docs(kind: Kind, _: User):
    order = "name DESC" if kind == "lineup" else "name COLLATE NOCASE"
    with db() as conn:
        return [doc_dict(r) for r in conn.execute(f"SELECT * FROM docs WHERE kind = ? ORDER BY {order}", (kind,))]


@app.post("/api/{kind}s", status_code=201)
def create_doc(kind: Kind, body: DocIn, user: Coach):
    with db() as conn:
        cur = conn.execute(
            "INSERT INTO docs (kind, name, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)",
            (kind, body.name, validated(kind, body), now(), user["id"]),
        )
        return doc_dict(conn.execute("SELECT * FROM docs WHERE id = ?", (cur.lastrowid,)).fetchone())


@app.put("/api/{kind}s/{doc_id}")
def update_doc(kind: Kind, doc_id: int, body: DocIn, user: Coach):
    with db() as conn:
        cur = conn.execute(
            "UPDATE docs SET name = ?, data = ?, updated_at = ?, updated_by = ? WHERE id = ? AND kind = ?",
            (body.name, validated(kind, body), now(), user["id"], doc_id, kind),
        )
        if cur.rowcount == 0:
            raise HTTPException(404, f"No such {kind}")
        return doc_dict(conn.execute("SELECT * FROM docs WHERE id = ?", (doc_id,)).fetchone())


@app.delete("/api/{kind}s/{doc_id}", status_code=204)
def delete_doc(kind: Kind, doc_id: int, _: Coach):
    with db() as conn:
        conn.execute("DELETE FROM docs WHERE id = ? AND kind = ?", (doc_id, kind))


# --- Telegram ----------------------------------------------------------------------
# Inside Telegram the site gets "init data": who opened it, signed with the bot token.
# https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app


class InitData(BaseModel):
    init_data: str = Field(max_length=4096)


def telegram_user(init_data: str) -> dict:
    """The Telegram user in signed init data, or 401 if the signature or age is wrong."""
    if not BOT_TOKEN:
        raise HTTPException(404, "Telegram sign-in isn't set up")
    fields = dict(parse_qsl(init_data, keep_blank_values=True))
    given = fields.pop("hash", "")
    check = "\n".join(f"{k}={v}" for k, v in sorted(fields.items()))
    secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not given or not hmac.compare_digest(expected, given):
        raise HTTPException(401, "Telegram's signature doesn't match")
    if time.time() - int(fields.get("auth_date", "0")) > TELEGRAM_MAX_AGE:
        raise HTTPException(401, "Telegram sign-in expired. Close and reopen the app.")
    user = json.loads(fields.get("user", "{}"))
    if "id" not in user:
        raise HTTPException(401, "Telegram didn't say who you are")
    return user


@app.get("/api/telegram")
def telegram_enabled():
    return {"enabled": bool(BOT_TOKEN)}


@app.post("/api/telegram/login")
def telegram_login(body: InitData, response: Response):
    tg = telegram_user(body.init_data)
    with db() as conn:
        row = conn.execute("SELECT * FROM users WHERE telegram_id = ?", (tg["id"],)).fetchone()
    if not row:
        raise HTTPException(404, "This Telegram account isn't linked to anyone in the squad yet")
    start_session(response, row["id"])
    return user_dict(row)


@app.post("/api/telegram/link")
def telegram_link(body: InitData, user: User):
    """Link the Telegram account that opened the app to the logged-in account."""
    tg = telegram_user(body.init_data)
    with db() as conn:
        other = conn.execute("SELECT name FROM users WHERE telegram_id = ? AND id != ?", (tg["id"], user["id"])).fetchone()
        if other:
            raise HTTPException(409, f"This Telegram account is already linked to {other['name']}")
        conn.execute("UPDATE users SET telegram_id = ? WHERE id = ?", (tg["id"], user["id"]))
    return me_by_id(user["id"])


@app.delete("/api/users/{user_id}/telegram")
def telegram_unlink(user_id: int, user: User):
    if user_id != user["id"] and user["role"] != "coach":
        raise HTTPException(403, "Only coaches can unlink someone else")
    with db() as conn:
        conn.execute("UPDATE users SET telegram_id = NULL WHERE id = ?", (user_id,))
    return me_by_id(user_id)


def bot_api(method: str, payload: dict) -> None:
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{BOT_TOKEN}/{method}",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
    )
    urllib.request.urlopen(req, timeout=10).read()


def webhook_secret() -> str:
    # derived from the token, so there's no second secret to keep
    return hashlib.sha256(f"webhook:{BOT_TOKEN}".encode()).hexdigest()[:48]


@app.post("/api/telegram/webhook")
def telegram_webhook(update: dict, request: Request):
    """Answer messages to the bot with a button that opens the site."""
    if not BOT_TOKEN or not hmac.compare_digest(
        request.headers.get("x-telegram-bot-api-secret-token", ""), webhook_secret()
    ):
        raise HTTPException(403, "Not from Telegram")
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    if chat.get("type") == "private":
        bot_api("sendMessage", {
            "chat_id": chat["id"],
            "text": "Kategna FC: this week's lineup, tactics and formations.",
            "reply_markup": {"inline_keyboard": [[{"text": "Open Kategna", "web_app": {"url": SITE_URL}}]]},
        })
    return {"ok": True}


if Path(WEB_DIR).is_dir():
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
