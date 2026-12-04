"""Kategna FC: accounts, formations, tactics and weekly lineups over a small JSON API.

Coaches edit everything and create every account; players log in to view. Formations,
tactics and lineups are stored as validated JSON documents in one table, since the
UI always reads and writes them whole.
"""

import asyncio
import hashlib
import hmac
import html
import json
import os
import re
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
from zoneinfo import ZoneInfo

from fastapi import Cookie, Depends, FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, BeforeValidator, Field, ValidationError, field_validator, model_validator

from kategna import card, league, matchday, starters

DB_PATH = os.environ.get("KATEGNA_DB", "kategna.db")
WEB_DIR = os.environ.get("KATEGNA_WEB_DIR", str(Path(__file__).resolve().parents[2] / "web" / "dist"))
COOKIE = "kategna_session"
SESSION_DAYS = 30
# Set behind HTTPS (the public site), so the session cookie is never sent over plain HTTP.
SECURE_COOKIE = os.environ.get("KATEGNA_SECURE_COOKIE") == "1"
# Failed logins allowed per client address and per username in the window, before a wait.
LOGIN_LIMIT = 8
LOGIN_WINDOW = 15 * 60
# The Telegram bot that opens the site as a Mini App. Unset turns Telegram sign-in off.
BOT_TOKEN = os.environ.get("KATEGNA_TELEGRAM_BOT_TOKEN", "")
SITE_URL = os.environ.get("KATEGNA_URL", "https://kategna.ffserver.cc")
# How old Telegram's signed launch data may be before it's refused.
TELEGRAM_MAX_AGE = 24 * 3600
# The league page the table, results and fixtures are read from. Empty turns the sync off.
LEAGUE_URL = os.environ.get(
    "KATEGNA_LEAGUE_URL", "https://www.playfootball.net/venues/euston/players-lounge/3955/16827/192"
)
TEAM_NAME = os.environ.get("KATEGNA_TEAM_NAME", "Kategna")
LEAGUE_SYNC_HOURS = float(os.environ.get("KATEGNA_LEAGUE_SYNC_HOURS", "3"))
SLOTS = 6  # a keeper and five outfield players

Role = Literal["coach", "player"]
Kind = Literal["formation", "tactic", "lineup", "resource", "team"]
# Where a player plays; each account has a primary and, optionally, a secondary position.
Position = Literal["keeper", "defender", "midfielder", "winger", "striker"]
# What a linked video is about, for grouping the Resources page.
Topic = Literal["pressing", "defending", "attacking", "set-pieces", "keeping", "fitness", "other"]

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('coach', 'player')),
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS league (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT,
  fetched_at TEXT,
  checked_at TEXT,
  error TEXT
);
CREATE TABLE IF NOT EXISTS docs (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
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
        for column, kind in (("primary_position", "TEXT"), ("secondary_position", "TEXT"), ("number", "INTEGER"),
                             ("pin_set", "INTEGER NOT NULL DEFAULT 0"), ("joined_on", "TEXT"),
                             ("captain", "INTEGER NOT NULL DEFAULT 0"), ("username", "TEXT")):
            if column not in [r["name"] for r in conn.execute("PRAGMA table_info(users)")]:
                conn.execute(f"ALTER TABLE users ADD COLUMN {column} {kind}")
        # Accounts sign in with their Telegram username now, so new ones have no email.
        # Databases from before required one, which SQLite can't relax in place: copy the
        # table without it. Foreign keys are off for the copy, so dropping the old table
        # doesn't take sessions and documents' authors with it.
        if next(r for r in conn.execute("PRAGMA table_info(users)") if r["name"] == "email")["notnull"]:
            columns = ", ".join(r["name"] for r in conn.execute("PRAGMA table_info(users)"))
            conn.executescript(f"""
                PRAGMA foreign_keys = OFF;
                BEGIN;
                CREATE TABLE users_new (
                  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE COLLATE NOCASE,
                  password TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('coach', 'player')),
                  created_at TEXT NOT NULL, telegram_id INTEGER, primary_position TEXT,
                  secondary_position TEXT, number INTEGER, pin_set INTEGER NOT NULL DEFAULT 0,
                  joined_on TEXT, captain INTEGER NOT NULL DEFAULT 0, username TEXT);
                INSERT INTO users_new ({columns}) SELECT {columns} FROM users;
                DROP TABLE users;
                ALTER TABLE users_new RENAME TO users;
                COMMIT;
                PRAGMA foreign_keys = ON;
            """)
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_telegram ON users(telegram_id)")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users(username COLLATE NOCASE)")
        conn.execute("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)")
        # Databases from before resources limited `kind` with a CHECK, which SQLite can't
        # drop in place: copy the table without it.
        docs_sql = conn.execute("SELECT sql FROM sqlite_master WHERE name = 'docs'").fetchone()["sql"]
        if "CHECK" in docs_sql:
            conn.executescript("""
                CREATE TABLE docs_new (
                  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL,
                  updated_at TEXT NOT NULL, updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL);
                INSERT INTO docs_new SELECT id, kind, name, data, updated_at, updated_by FROM docs;
                DROP TABLE docs;
                ALTER TABLE docs_new RENAME TO docs;
            """)
        if conn.execute("SELECT COUNT(*) FROM docs WHERE kind = 'formation'").fetchone()[0] == 0:
            for name, (description, slots) in DEFAULT_FORMATIONS.items():
                data = {"description": description, "slots": [{"label": l, "x": x, "y": y} for l, x, y in slots]}
                conn.execute(
                    "INSERT INTO docs (kind, name, data, updated_at) VALUES ('formation', ?, ?, ?)",
                    (name, json.dumps(data), now()),
                )
        # The starter tactics are added once; after that they're the coaches' to edit or delete.
        if not conn.execute("SELECT 1 FROM meta WHERE key = 'starter_tactics'").fetchone():
            formation_ids = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM docs WHERE kind = 'formation'")}
            for name, data in starters.tactics(formation_ids):
                conn.execute(
                    "INSERT INTO docs (kind, name, data, updated_at) VALUES ('tactic', ?, ?, ?)",
                    (name, TacticData.model_validate(data).model_dump_json(), now()),
                )
            conn.execute("INSERT INTO meta (key, value) VALUES ('starter_tactics', ?)", (now(),))
        # Opponents came later: add them to the starter tactics still under their own names,
        # step by step, but only to steps a coach hasn't given opponents of their own.
        if not conn.execute("SELECT 1 FROM meta WHERE key = 'starter_opponents'").fetchone():
            for row in conn.execute("SELECT id, name, data FROM docs WHERE kind = 'tactic'").fetchall():
                extra = starters.OPPONENTS.get(row["name"])
                if not extra:
                    continue
                data = json.loads(row["data"])
                for phase, steps in extra.items():
                    for frame, pins in zip(data[phase]["frames"], steps):
                        if not frame.get("opponents"):
                            frame["opponents"] = [{"x": x, "y": y} for x, y in pins]
                conn.execute("UPDATE docs SET data = ? WHERE id = ?", (TacticData.model_validate(data).model_dump_json(), row["id"]))
            conn.execute("INSERT INTO meta (key, value) VALUES ('starter_opponents', ?)", (now(),))
        # The ball came later still: the same, for steps that don't have one yet.
        if not conn.execute("SELECT 1 FROM meta WHERE key = 'starter_ball'").fetchone():
            for row in conn.execute("SELECT id, name, data FROM docs WHERE kind = 'tactic'").fetchall():
                extra = starters.BALL.get(row["name"])
                if not extra:
                    continue
                data = json.loads(row["data"])
                for phase, spots in extra.items():
                    for frame, (x, y) in zip(data[phase]["frames"], spots):
                        if not frame.get("ball"):
                            frame["ball"] = {"x": x, "y": y}
                conn.execute("UPDATE docs SET data = ? WHERE id = ?", (TacticData.model_validate(data).model_dump_json(), row["id"]))
            conn.execute("INSERT INTO meta (key, value) VALUES ('starter_ball', ?)", (now(),))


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
        "id": row["id"], "name": row["name"], "username": row["username"], "role": row["role"],
        "telegram": row["telegram_id"] is not None,
        "primary_position": row["primary_position"], "secondary_position": row["secondary_position"],
        "number": row["number"], "has_pin": bool(row["pin_set"]), "joined_on": row["joined_on"],
        "captain": bool(row["captain"]),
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
    # the other team's players in this step, as unlabelled pins
    opponents: list[Point] = Field(default_factory=list, max_length=SLOTS)
    ball: Point | None = None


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


# When someone joined the club: a month (2024-03) or a day (2024-03-14).
Joined = Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$")]
# goals or assists in one game, per player
Count = Annotated[int, Field(ge=0, le=30)]


class LineupData(BaseModel):
    formation_id: int
    # the game's tactics in order, shown as Tactic A, B, C...
    tactic_ids: list[int] = Field(default_factory=list, max_length=8)
    # the single tactic lineups had before tactic_ids; read as Tactic A, then dropped
    tactic_id: int | None = Field(None, exclude=True)
    # one user id (or nobody) per slot of the formation, in the formation's order
    starters: list[int | None] = Field(min_length=SLOTS, max_length=SLOTS)
    bench: list[int] = Field(default_factory=list, max_length=20)
    notes: str = Field("", max_length=2000)
    # who can play, set by a coach: user id (as a string, since it's a JSON key) to in/maybe/out
    availability: dict[str, Literal["in", "maybe", "out"]] = Field(default_factory=dict, max_length=60)
    # the availability the site loaded, sent back on save so only the coach's own changes are
    # applied: players set theirs from Telegram meanwhile (see merge_availability). Not stored.
    availability_base: dict[str, Literal["in", "maybe", "out"]] | None = Field(None, max_length=60, exclude=True)
    # who scored and who set them up, as counts per user id; zeros are dropped
    # who played, for a game recorded afterwards without positions; empty means the lineup says
    played: list[int] = Field(default_factory=list, max_length=60)
    goals: dict[str, Count] = Field(default_factory=dict, max_length=60)
    assists: dict[str, Count] = Field(default_factory=dict, max_length=60)

    @model_validator(mode="after")
    def one_tactic_becomes_a_list(self):
        if not self.tactic_ids and self.tactic_id is not None:
            self.tactic_ids = [self.tactic_id]
        self.tactic_ids = list(dict.fromkeys(self.tactic_ids))  # no tactic twice
        self.played = list(dict.fromkeys(self.played))
        self.goals = {k: v for k, v in self.goals.items() if v}
        self.assists = {k: v for k, v in self.assists.items() if v}
        return self


class ResourceData(BaseModel):
    url: str = Field(min_length=8, max_length=500)
    topic: Topic = "other"
    note: str = Field("", max_length=500)

    @field_validator("url")
    @classmethod
    def is_web_link(cls, v: str) -> str:
        v = v.strip()
        if not v.startswith(("https://", "http://")):
            raise ValueError("must be a web link starting with https://")
        return v


class TeamData(BaseModel):
    """A coach's scouting profile of a league team. The doc's name is the team's name as the
    league page writes it; its results come from the league data, not from here."""
    # how they play: shape, pressing, who does what
    style: str = Field("", max_length=4000)
    # the formation they usually line up in, from ours, and anything it doesn't capture
    formation_id: int | None = None
    formation_note: str = Field("", max_length=300)
    players: str = Field("", max_length=2000)
    # tactic boards drawn of them, e.g. what they did against us
    tactic_ids: list[int] = Field(default_factory=list, max_length=8)
    notes: str = Field("", max_length=4000)

    @model_validator(mode="after")
    def no_tactic_twice(self):
        self.tactic_ids = list(dict.fromkeys(self.tactic_ids))
        return self


DATA_MODELS = {"formation": FormationData, "tactic": TacticData, "lineup": LineupData, "resource": ResourceData, "team": TeamData}


class DocIn(BaseModel):
    # a lineup's name is its match date, YYYY-MM-DD
    name: str = Field(min_length=1, max_length=80)
    data: dict


# Accounts sign in with a PIN of 4 to 6 digits. Accounts made before PINs still have a
# password, which works in the PIN field until its owner sets a PIN (pin_set = 0 until then).
Pin = Annotated[str, Field(pattern=r"^\d{4,6}$")]
ShirtNumber = Annotated[int, Field(ge=1, le=99)]


# Telegram usernames: 5 to 32 letters, digits and underscores. "@name" is taken as "name".
Username = Annotated[str, BeforeValidator(lambda v: v.strip().removeprefix("@") if isinstance(v, str) else v),
                     Field(pattern=r"^[A-Za-z0-9_]{5,32}$")]


class Credentials(BaseModel):
    # a Telegram username, with or without its @
    username: str = Field(max_length=200)
    pin: str = Field(max_length=200)
    # Telegram's signed launch data, when the site is opened as the Mini App
    init_data: str | None = Field(None, max_length=4096)


class PinChange(BaseModel):
    current: str = Field(max_length=200)
    new: Pin


class NewUser(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    username: Username
    pin: Pin
    role: Role = "player"
    number: ShirtNumber | None = None
    joined_on: Joined | None = None
    primary_position: Position | None = None
    secondary_position: Position | None = None


class UserPatch(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=80)
    username: Username | None = None
    role: Role | None = None
    pin: Pin | None = None
    # sent as null to clear
    number: ShirtNumber | None = None
    joined_on: Joined | None = None
    # true makes them captain and takes it from whoever had it; false takes it away
    captain: bool | None = None
    primary_position: Position | None = None
    secondary_position: Position | None = None


# --- app -----------------------------------------------------------------------

@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    task = asyncio.create_task(league_sync_loop()) if LEAGUE_URL else None
    yield
    if task:
        task.cancel()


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
            "INSERT INTO users (name, username, password, role, created_at, number, pin_set) VALUES (?, ?, ?, 'coach', ?, ?, 1)",
            (body.name, body.username, hash_password(body.pin), now(), body.number),
        )
    start_session(response, cur.lastrowid)
    return me_by_id(cur.lastrowid)


def me_by_id(user_id: int) -> dict:
    with db() as conn:
        return user_dict(conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone())


# Failed login times, per client address and per username. Kept in memory: a restart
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


def take_username(conn: sqlite3.Connection, user_id: int, tg: dict) -> None:
    """Give an account without a username its Telegram one, unless someone else has it."""
    name = tg.get("username")
    if name and not conn.execute("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE", (name,)).fetchone():
        conn.execute("UPDATE users SET username = ? WHERE id = ? AND username IS NULL", (name, user_id))


@app.post("/api/login")
def login(body: Credentials, request: Request, response: Response):
    given = body.username.strip().removeprefix("@").lower()
    keys = [f"ip:{client_address(request)}", f"user:{given}"]
    check_throttle(keys)
    # Opened as the Mini App: Telegram says who is holding the phone, and it must be the
    # person whose username was typed. Checked before the PIN, so it gives nothing away.
    tg = telegram_user(body.init_data) if body.init_data else None
    if tg:
        if not tg.get("username"):
            raise HTTPException(401, "Your Telegram account has no username. Set one in Telegram's settings, then reopen Kategna.")
        if tg["username"].lower() != given:
            raise HTTPException(401, f"You're on Telegram as @{tg['username']}, not @{given}. Sign in with your own username.")
    with db() as conn:
        row = conn.execute("SELECT * FROM users WHERE username = ? COLLATE NOCASE", (given,)).fetchone()
    if not row or not check_password(body.pin, row["password"]):
        now_ = time.monotonic()
        for key in keys:
            failures[key].append(now_)
        raise HTTPException(401, "Wrong username or PIN")
    for key in keys:
        failures.pop(key, None)
    if tg:
        link_telegram(row["id"], tg)
    start_session(response, row["id"])
    return me_by_id(row["id"])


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


@app.post("/api/me/pin")
def change_pin(body: PinChange, user: User, kategna_session: Annotated[str | None, Cookie()] = None):
    """Anyone can change their own PIN, given the current one (or their old password)."""
    key = f"pin:{user['id']}"
    check_throttle([key])
    with db() as conn:
        row = conn.execute("SELECT password FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not check_password(body.current, row["password"]):
            failures[key].append(time.monotonic())
            raise HTTPException(401, "That isn't your current PIN")
        conn.execute("UPDATE users SET password = ?, pin_set = 1 WHERE id = ?", (hash_password(body.new), user["id"]))
        # signed out everywhere else
        conn.execute("DELETE FROM sessions WHERE user_id = ? AND token != ?", (user["id"], kategna_session or ""))
    failures.pop(key, None)
    return me_by_id(user["id"])


@app.get("/api/users")
def list_users(_: User):
    with db() as conn:
        return [user_dict(r) for r in conn.execute("SELECT * FROM users ORDER BY role, name COLLATE NOCASE")]


def number_taken(conn: sqlite3.Connection, number: int | None, user_id: int | None = None) -> None:
    if number is None:
        return
    row = conn.execute("SELECT name FROM users WHERE number = ? AND id IS NOT ?", (number, user_id)).fetchone()
    if row:
        raise HTTPException(409, f"Number {number} is already {row['name']}'s")


@app.post("/api/users", status_code=201)
def create_user(body: NewUser, _: Coach):
    with db() as conn:
        number_taken(conn, body.number)
        try:
            cur = conn.execute(
                "INSERT INTO users (name, username, password, role, created_at, primary_position, secondary_position, number, pin_set, joined_on) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)",
                (body.name, body.username, hash_password(body.pin), body.role, now(),
                 body.primary_position, body.secondary_position, body.number, body.joined_on),
            )
        except sqlite3.IntegrityError:
            raise HTTPException(409, f"@{body.username} already has an account")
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
        if body.username is not None:
            taken = conn.execute("SELECT name FROM users WHERE username = ? COLLATE NOCASE AND id != ?", (body.username, user_id)).fetchone()
            if taken:
                raise HTTPException(409, f"@{body.username} is already {taken['name']}'s")
            conn.execute("UPDATE users SET username = ? WHERE id = ?", (body.username, user_id))
        if body.role is not None:
            conn.execute("UPDATE users SET role = ? WHERE id = ?", (body.role, user_id))
        if body.captain is not None:
            # one captain at a time
            if body.captain:
                conn.execute("UPDATE users SET captain = 0")
            conn.execute("UPDATE users SET captain = ? WHERE id = ?", (int(body.captain), user_id))
        for column in ("primary_position", "secondary_position", "joined_on"):
            if column in body.model_fields_set:
                conn.execute(f"UPDATE users SET {column} = ? WHERE id = ?", (getattr(body, column), user_id))
        if "number" in body.model_fields_set:
            number_taken(conn, body.number, user_id)
            conn.execute("UPDATE users SET number = ? WHERE id = ?", (body.number, user_id))
        if body.pin is not None:
            conn.execute("UPDATE users SET password = ?, pin_set = 1 WHERE id = ?", (hash_password(body.pin), user_id))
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
    data = json.loads(row["data"])
    if row["kind"] == "lineup":
        try:
            data = LineupData.model_validate(data).model_dump()
        except ValidationError:
            pass  # leave a document we can't read as it is, rather than fail the whole list
    return {"id": row["id"], "name": row["name"], "data": data, "updated_at": row["updated_at"]}


def validated(kind: Kind, body: DocIn) -> str:
    try:
        data = DATA_MODELS[kind].model_validate(body.data)
    except ValidationError as e:
        raise HTTPException(422, e.errors(include_url=False, include_context=False, include_input=False))
    return data.model_dump_json()


@app.get("/api/{kind}s")
def list_docs(kind: Kind, _: User):
    order = {"lineup": "name DESC", "resource": "updated_at DESC"}.get(kind, "name COLLATE NOCASE")
    with db() as conn:
        return [doc_dict(r) for r in conn.execute(f"SELECT * FROM docs WHERE kind = ? ORDER BY {order}", (kind,))]


@app.post("/api/{kind}s", status_code=201)
def create_doc(kind: Kind, body: DocIn, user: Coach):
    with db() as conn:
        if kind == "team" and conn.execute("SELECT 1 FROM docs WHERE kind = 'team' AND name = ?", (body.name,)).fetchone():
            raise HTTPException(409, f"{body.name} already has a profile")
        cur = conn.execute(
            "INSERT INTO docs (kind, name, data, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)",
            (kind, body.name, validated(kind, body), now(), user["id"]),
        )
        return doc_dict(conn.execute("SELECT * FROM docs WHERE id = ?", (cur.lastrowid,)).fetchone())


def merge_availability(saved: str, sent: dict) -> dict:
    """A lineup's availability after a coach saves: what's stored now, with only the entries the
    coach changed since loading it (sent vs availability_base) applied on top."""
    base = sent.get("availability_base")
    if base is None:  # an older page that doesn't send its base: it has the last word, as before
        return sent.get("availability") or {}
    merged = dict(json.loads(saved).get("availability") or {})
    mine = sent.get("availability") or {}
    for key in set(base) | set(mine):
        if mine.get(key) != base.get(key):
            if key in mine:
                merged[key] = mine[key]
            else:
                merged.pop(key, None)
    return merged


@app.put("/api/{kind}s/{doc_id}")
def update_doc(kind: Kind, doc_id: int, body: DocIn, user: Coach):
    with db() as conn:
        if kind == "lineup":
            conn.execute("BEGIN IMMEDIATE")  # no /in from Telegram between this read and the write
            row = conn.execute("SELECT data FROM docs WHERE id = ? AND kind = 'lineup'", (doc_id,)).fetchone()
            if row:
                body = DocIn(name=body.name, data={**body.data, "availability": merge_availability(row["data"], body.data)})
        cur = conn.execute(
            "UPDATE docs SET name = ?, data = ?, updated_at = ?, updated_by = ? WHERE id = ? AND kind = ?",
            (body.name, validated(kind, body), now(), user["id"], doc_id, kind),
        )
        if cur.rowcount == 0:
            raise HTTPException(404, f"No such {kind}")
        return doc_dict(conn.execute("SELECT * FROM docs WHERE id = ?", (doc_id,)).fetchone())


class MyAvailability(BaseModel):
    # None clears it back to not asked
    status: Literal["in", "maybe", "out"] | None


@app.put("/api/lineups/{doc_id}/availability")
def set_my_availability(doc_id: int, body: MyAvailability, user: User):
    """Anyone, players included, can say whether they can play a game that's still to come."""
    with db() as conn:
        game = conn.execute("SELECT name FROM docs WHERE id = ? AND kind = 'lineup'", (doc_id,)).fetchone()
        if not game:
            raise HTTPException(404, "No such lineup")
        if game["name"] < club_today():
            raise HTTPException(403, "That game has been played")
        write_availability(conn, doc_id, user["id"], body.status)
        return doc_dict(conn.execute("SELECT * FROM docs WHERE id = ?", (doc_id,)).fetchone())


@app.delete("/api/{kind}s/{doc_id}", status_code=204)
def delete_doc(kind: Kind, doc_id: int, _: Coach):
    with db() as conn:
        conn.execute("DELETE FROM docs WHERE id = ? AND kind = ?", (doc_id, kind))


# --- league -----------------------------------------------------------------------
# The last good copy of the league page is kept, so the site still shows the table when
# PlayFootball is down or changes its page; `error` says why the last check failed.


def sync_league() -> None:
    checked = now()
    try:
        data = league.fetch(LEAGUE_URL, TEAM_NAME)
    except Exception as e:  # network, HTTP or a page we can no longer read
        with db() as conn:
            conn.execute(
                "INSERT INTO league (id, checked_at, error) VALUES (1, ?, ?) "
                "ON CONFLICT(id) DO UPDATE SET checked_at = excluded.checked_at, error = excluded.error",
                (checked, f"{type(e).__name__}: {e}"),
            )
        return
    with db() as conn:
        conn.execute(
            "INSERT INTO league (id, data, fetched_at, checked_at, error) VALUES (1, ?, ?, ?, NULL) "
            "ON CONFLICT(id) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at, "
            "checked_at = excluded.checked_at, error = NULL",
            (json.dumps(data), checked, checked),
        )


async def league_sync_loop() -> None:
    while True:
        await asyncio.to_thread(sync_league)
        await asyncio.sleep(LEAGUE_SYNC_HOURS * 3600)


def league_dict() -> dict:
    with db() as conn:
        row = conn.execute("SELECT * FROM league WHERE id = 1").fetchone()
    info = {"source": LEAGUE_URL or None, "fetched_at": None, "checked_at": None, "error": None, "data": None}
    if row:
        info.update(fetched_at=row["fetched_at"], checked_at=row["checked_at"], error=row["error"],
                    data=json.loads(row["data"]) if row["data"] else None)
    return info


@app.get("/api/league")
def get_league(_: User):
    return league_dict()


@app.post("/api/league/refresh")
def refresh_league(_: Coach):
    if not LEAGUE_URL:
        raise HTTPException(404, "League sync is off")
    sync_league()
    return league_dict()


# --- video titles -------------------------------------------------------------------
# YouTube's oEmbed gives a video's title and channel without an API key. Only YouTube
# links are looked up, so the server can't be used to fetch arbitrary addresses.
YOUTUBE_HOSTS = {"www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"}


@app.get("/api/video-info")
def video_info(url: str, _: Coach):
    from urllib.parse import quote, urlparse

    if urlparse(url).hostname not in YOUTUBE_HOSTS:
        raise HTTPException(400, "Only YouTube links can be looked up")
    try:
        with urllib.request.urlopen(f"https://www.youtube.com/oembed?format=json&url={quote(url, safe='')}", timeout=15) as res:
            info = json.load(res)
    except Exception:
        raise HTTPException(404, "YouTube didn't recognise that link")
    return {"title": info.get("title", ""), "channel": info.get("author_name", "")}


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
        if row:
            take_username(conn, row["id"], tg)
    if not row:
        raise HTTPException(404, "This Telegram account isn't linked to anyone in the squad yet")
    start_session(response, row["id"])
    return me_by_id(row["id"])


def link_telegram(user_id: int, tg: dict) -> None:
    """Link a Telegram account to a squad account, if neither is linked to someone else."""
    with db() as conn:
        row = conn.execute("SELECT username, telegram_id FROM users WHERE id = ?", (user_id,)).fetchone()
        if row["telegram_id"] == tg["id"]:
            return
        if row["telegram_id"] is not None:
            raise HTTPException(409, "Your account is linked to a different Telegram account. Ask a coach to unlink it.")
        if row["username"] and row["username"].lower() != (tg.get("username") or "").lower():
            raise HTTPException(409, f"This Telegram account isn't @{row['username']}")
        other = conn.execute("SELECT name FROM users WHERE telegram_id = ?", (tg["id"],)).fetchone()
        if other:
            raise HTTPException(409, f"This Telegram account is already linked to {other['name']}")
        conn.execute("UPDATE users SET telegram_id = ? WHERE id = ?", (tg["id"], user_id))
        take_username(conn, user_id, tg)


@app.post("/api/telegram/link")
def telegram_link(body: InitData, user: User):
    """Link the Telegram account that opened the app to the logged-in account."""
    link_telegram(user["id"], telegram_user(body.init_data))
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


def bot_upload(method: str, fields: dict, filename: str, content: bytes, field: str = "photo") -> None:
    """A Bot API call with a file, as multipart/form-data. Values that aren't strings go as JSON."""
    boundary = secrets.token_hex(16)
    parts = []
    for name, value in fields.items():
        value = value if isinstance(value, str) else json.dumps(value)
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode())
    parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"; filename="{filename}"\r\n'
                 f"Content-Type: image/png\r\n\r\n".encode() + content + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{BOT_TOKEN}/{method}",
        data=b"".join(parts),
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    urllib.request.urlopen(req, timeout=30).read()


def webhook_secret() -> str:
    # derived from the token, so there's no second secret to keep
    return hashlib.sha256(f"webhook:{BOT_TOKEN}".encode()).hexdigest()[:48]


def command_of(text: str) -> str | None:
    """"/available@KategnaBot now" -> "available". In a group with privacy mode on (the
    default), Telegram only sends the bot commands that are for it, so the @name is dropped."""
    if not text.startswith("/"):
        return None
    return text[1:].split(maxsplit=1)[0].split("@", 1)[0].lower() if len(text) > 1 else None


def club_today() -> str:
    # The club plays in London, so "today" is the date there (GMT or BST).
    return datetime.now(ZoneInfo("Europe/London")).date().isoformat()


def short_names(users: list[sqlite3.Row]) -> dict[int, str]:
    """First names, with the last initial when two share one: the same as the site."""
    firsts = [u["name"].split()[0] for u in users]
    out = {}
    for u, first in zip(users, firsts):
        parts = u["name"].split()
        twin = sum(f.lower() == first.lower() for f in firsts) > 1
        out[u["id"]] = f"{first} {parts[-1][0]}." if twin and len(parts) > 1 else first
    return out


def availability_text() -> str:
    """Who's in, maybe, out or hasn't said for the next game with a lineup, as Telegram HTML."""
    with db() as conn:
        game = conn.execute(
            "SELECT name, data FROM docs WHERE kind = 'lineup' AND name >= ? ORDER BY name LIMIT 1", (club_today(),)
        ).fetchone()
        users = conn.execute("SELECT id, name, username FROM users ORDER BY name COLLATE NOCASE").fetchall()
    if not game:
        return "No upcoming game has a lineup yet."
    said = json.loads(game["data"]).get("availability", {})
    # First names, as on the site, for everyone who has answered. Those who haven't are named by
    # @username, which Telegram shows as a mention and so nudges them; first name if they have none.
    first = short_names(users)
    groups = {"in": [], "maybe": [], "out": [], None: []}
    for u in users:
        status = said.get(str(u["id"]))
        name = f"@{u['username']}" if status is None and u["username"] else first[u["id"]]
        groups[status].append(html.escape(name))
    for group in groups.values():
        group.sort(key=lambda n: n.lstrip("@").lower())
    day = datetime.strptime(game["name"], "%Y-%m-%d")
    lines = [f"<b>Availability · {day:%a} {day.day} {day:%b}</b>"]
    for key, label in (("in", "✅ In"), ("maybe", "🤔 Maybe"), ("out", "❌ Out"), (None, "⏳ Not set")):
        if groups[key]:
            lines.append(f"{label} ({len(groups[key])}): {', '.join(groups[key])}")
    return "\n".join(lines)


def next_match_text() -> str:
    return next_match()[0]


def next_match() -> tuple[str, bytes | None]:
    """The /next_match summary (see matchday.py) and its picture (card.py), from the league data
    plus the game's lineup (if a coach has made one) for availability and every lineup's goals
    for our top scorers. No picture when there's no game to show."""
    data = league_dict()["data"]
    if not data:
        return "No league data yet, so I don't know the next match.", None
    when = datetime.now(UTC)
    game = matchday.next_fixture(data, when)
    with db() as conn:
        users = conn.execute("SELECT id, name, username FROM users ORDER BY name COLLATE NOCASE").fetchall()
        lineups = [json.loads(r["data"]) | {"date": r["name"]} for r in conn.execute("SELECT name, data FROM docs WHERE kind = 'lineup'")]
    first = short_names(users)
    availability = None
    if game:
        day = datetime.fromisoformat(game["kickoff"]).astimezone(matchday.UK).date().isoformat()
        lineup = next((l for l in lineups if l["date"] == day), None)
        if lineup:
            said = lineup.get("availability") or {}
            availability = {k: sum(said.get(str(u["id"])) == k for u in users) for k in ("in", "maybe", "out")}
            # @username for those who haven't said, so Telegram pings them, as in /who_is_available
            for k in ("maybe", "out"):
                availability[f"{k}_names"] = sorted(first[u["id"]] for u in users if said.get(str(u["id"])) == k)
            availability["not_set"] = sorted((f"@{u['username']}" if u["username"] else first[u["id"]]
                                              for u in users if str(u["id"]) not in said), key=lambda n: n.lstrip("@").lower())
    goals: dict[int, int] = defaultdict(int)
    for l in lineups:
        for uid, n in (l.get("goals") or {}).items():
            goals[int(uid)] += n
    scorers = sorted(((first[uid], n) for uid, n in goals.items() if uid in first), key=lambda x: -x[1])
    try:
        picture = card.render(data, when, availability)
    except Exception as e:  # the words are what matter; a drawing bug mustn't stop them
        print(f"match card failed: {e!r}", flush=True)
        picture = None
    # with the card, words about what it doesn't show; without it, the full summary
    if picture:
        return matchday.caption(data, when, availability), picture
    return matchday.summary(data, when, availability, scorers), None


CAPTION_LIMIT = 1024  # Telegram's, counted on the text without its HTML tags


def send_next_match(message: dict) -> None:
    """The card with its caption; if that's too long for a caption, the card with the first line,
    then the rest as a message."""
    text, picture = next_match()
    if picture is None:
        return reply(message, text)
    visible = html.unescape(re.sub(r"<[^>]+>", "", text))
    caption = text if len(visible) <= CAPTION_LIMIT else text.split("\n", 1)[0]
    bot_upload("sendPhoto", {
        "chat_id": str(message["chat"]["id"]),
        "caption": caption,
        "parse_mode": "HTML",
        "reply_parameters": {"message_id": message["message_id"], "allow_sending_without_reply": True},
    }, "next-match.png", picture)
    if caption != text:
        bot_api("sendMessage", {"chat_id": message["chat"]["id"], "text": text, "parse_mode": "HTML"})


MARKS = {"in": "✅", "maybe": "🤔", "out": "❌"}
# What players send to answer. /available is "in"; /in still works for anyone who learned it.
ANSWERS = {"available": "in", "in": "in", "maybe": "maybe", "out": "out"}
LIST = "who_is_available"
NEXT = "next_match"


def write_availability(conn: sqlite3.Connection, doc_id: int, user_id: int, status: str | None) -> dict:
    """Set (or with None, clear) one player's availability on a lineup and return the lineup's
    availability. One statement, so answers arriving at once, or a coach's save, can't undo it:
    json_patch drops a key given null."""
    conn.execute(
        "UPDATE docs SET data = json_set(data, '$.availability', json(json_patch("
        "  coalesce(json_extract(data, '$.availability'), '{}'), json_object(?, ?)))),"
        " updated_at = ?, updated_by = ? WHERE id = ?",
        (str(user_id), status, now(), user_id, doc_id),
    )
    return json.loads(conn.execute("SELECT data FROM docs WHERE id = ?", (doc_id,)).fetchone()["data"])["availability"]


def set_availability(user: sqlite3.Row, status: str) -> str:
    """Set a player's own availability for the next game with a lineup, and say so."""
    with db() as conn:
        game = conn.execute(
            "SELECT id, name FROM docs WHERE kind = 'lineup' AND name >= ? ORDER BY name LIMIT 1", (club_today(),)
        ).fetchone()
        if not game:
            return "No upcoming game has a lineup yet. A coach needs to add one first."
        said = write_availability(conn, game["id"], user["id"], status)
        squad = [str(r["id"]) for r in conn.execute("SELECT id FROM users")]
    counts = {k: sum(said.get(i) == k for i in squad) for k in MARKS}
    unset = sum(i not in said for i in squad)
    day = datetime.strptime(game["name"], "%Y-%m-%d")
    who = html.escape(user["name"].split()[0])
    return (f"{MARKS[status]} {who}: {status} for {day:%a} {day.day} {day:%b}\n"
            f"{counts['in']} in · {counts['maybe']} maybe · {counts['out']} out · {unset} not set")


def reply(message: dict, text: str, **extra) -> None:
    bot_api("sendMessage", {
        "chat_id": message["chat"]["id"],
        "text": text,
        "parse_mode": "HTML",
        "reply_parameters": {"message_id": message["message_id"], "allow_sending_without_reply": True},
        **extra,
    })


@app.post("/api/telegram/webhook")
def telegram_webhook(update: dict, request: Request):
    """Answer /next_match and /who_is_available, and /available, /maybe and /out (a player's own availability for
    the next game), in the team group or a private chat, to anyone linked to a squad account.
    Any other private message gets a button that opens the site."""
    if not BOT_TOKEN or not hmac.compare_digest(
        request.headers.get("x-telegram-bot-api-secret-token", ""), webhook_secret()
    ):
        raise HTTPException(403, "Not from Telegram")
    message = update.get("message") or {}
    chat = message.get("chat") or {}
    sender = (message.get("from") or {}).get("id")
    command = command_of(message.get("text") or "")
    try:
        if command in (LIST, NEXT) or command in ANSWERS:
            with db() as conn:
                player = sender is not None and conn.execute(
                    "SELECT id, name, username FROM users WHERE telegram_id = ?", (sender,)).fetchone()
            if not player:
                reply(message, "Only the squad can use this. Open Kategna from this bot and sign in once to link your Telegram.")
            elif command == LIST:
                reply(message, availability_text())
            elif command == NEXT:
                send_next_match(message)
            else:
                reply(message, set_availability(player, ANSWERS[command]))
        elif chat.get("type") == "private":
            bot_api("sendMessage", {
                "chat_id": chat["id"],
                "text": "Kategna FC: this week's lineup, tactics and formations.\n\n/next_match: the next game, the table and what's at stake\n/who_is_available: who's in for the next game\n/available, /maybe, /out: say if you can play",
                "reply_markup": {"inline_keyboard": [[{"text": "Open Kategna", "web_app": {"url": SITE_URL}}]]},
            })
    except Exception as e:  # a failed reply mustn't make Telegram resend the update over and over
        print(f"telegram reply failed: {e!r}", flush=True)
    return {"ok": True}


if Path(WEB_DIR).is_dir():
    app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
