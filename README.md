# Kategna FC

Formations, weekly lineups and a tactics board for a 6-a-side team (a keeper and five outfield players).

- **Lineup:** pick the match date, a formation and a tactic, put players in the six positions, and add rolling subs to the bench.
- **Tactics:** shapes in and out of possession, run and pass arrows, several steps that play as an animation, and an instruction for each position.
- **Formations:** a library to start from (2-2-1, 1-2-2, 2-1-2, 3-1-1, 1-3-1); coaches can add their own.
- **Squad:** email and password accounts. Coaches create every account and edit everything; players can only view. There is no public sign-up: the first visit creates the first coach.

FastAPI + SQLite (`src/kategna/server.py`) serves the JSON API under `/api` and the React + Vite UI (`web/`) at `/`.

## Run it

```bash
uv venv && uv pip install -e ".[dev]"
./run.sh                  # http://127.0.0.1:8030, database in data/kategna.db
.venv/bin/pytest          # API tests
```

For UI work, run `./run.sh` and `cd web && npm run dev`; Vite proxies `/api` to port 8030.
