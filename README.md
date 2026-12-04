# Kategna FC

Formations, weekly lineups and a tactics board for a 6-a-side team (a keeper and five outfield players).

- **Lineup:** pick the match date, a formation and a tactic, put players in the six positions, and add rolling subs to the bench.
- **Tactics:** shapes in and out of possession, run and pass arrows, several steps that play as an animation, and an instruction for each position.
- **Formations:** a library to start from (2-2-1, 1-2-2, 2-1-2, 3-1-1, 1-3-1); coaches can add their own.
- **Squad:** everyone signs in with their Telegram username and a PIN. Opened as the Telegram Mini App, the username must be the Telegram account's own, and that account is then linked so Telegram signs them in from then on. Coaches create every account and edit everything; players can only view, except that each can say whether they can play a game still to come (on its match page, or with /available, /maybe, /out in Telegram). There is no public sign-up: the first visit creates the first coach. An account without a username (from before usernames) can't sign in until a coach sets one.
- **League:** the full table (under More, or tap a row of Home's table) and a page per team: their results and fixtures, their games against us, and a scouting profile coaches write and everyone can read (how they play, formation, players to watch, linked tactic boards such as what they did against us, notes). Profiles are `team` docs named after the team as the league page writes it.
- **Bot:** in the team group or a private chat with the bot, linked squad members can send `/next_match` (a summary of the next league game: kick-off, availability, both teams' place, form and goals per game, the last meeting, and where a win, draw or loss would leave us, from the league data; sent as a picture (a match card drawn with Pillow in `src/kategna/card.py`, in the brand font and colours) with a caption about what the card doesn't show (who's out or maybe; streaks, last results and the last meeting; games in hand, the team above, league bests and worsts), or the full summary if the card can't be drawn; see `src/kategna/matchday.py`), `/who_is_available` (who's in, maybe, out or hasn't said for the next game with a lineup, by first name, with those who haven't said named by @username so Telegram pings them; the club's "today" is London's date) and `/available`, `/maybe` or `/out` (their own availability for that game; `/in` still works for `/available`). A coach saving the lineup on the site keeps what players said meanwhile; only the coach's own changes are applied. Anyone not linked is told to open Kategna and sign in once. With BotFather's privacy mode on, the bot only sees commands in groups.

FastAPI + SQLite (`src/kategna/server.py`) serves the JSON API under `/api` and the React + Vite UI (`web/`) at `/`.

## Run it

```bash
uv venv && uv pip install -e ".[dev]"
./run.sh                  # http://127.0.0.1:8030, database in data/kategna.db
.venv/bin/pytest          # API tests
```

For UI work, run `./run.sh` and `cd web && npm run dev`; Vite proxies `/api` to port 8030.

## Deploy

Every push to `main` runs the tests and publishes `ghcr.io/ffekirnew/kategna-fc`. The image serves the UI and the API on port 8000 and keeps its database at `/data/kategna.db`.

| Variable | Default | |
| --- | --- | --- |
| `KATEGNA_DB` | `/data/kategna.db` in the image | SQLite file |
| `KATEGNA_WEB_DIR` | `/app/web` in the image | built UI |
| `KATEGNA_SECURE_COOKIE` | unset | `1` behind HTTPS, so the session cookie is only sent over HTTPS |

Failed logins are limited to 8 per client address and per username every 15 minutes. Behind Cloudflare the client address comes from `CF-Connecting-IP`, so the app must only be reachable through the tunnel.

## Brand

`brand/` holds the crest (`crest.svg`), the small mark (`icon.svg`) and the home-screen icon (`app-icon.svg`). `brand/crest.py` draws all three, with the lettering converted to outlines; the copies in `web/public/` are what the site serves.
