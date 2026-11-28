#!/bin/bash
# Build the UI and serve the app on http://127.0.0.1:8030, keeping the database in ./data.
set -euo pipefail
cd "$(dirname "$0")"
(cd web && npm install --silent && npm run build >/dev/null)
mkdir -p data
KATEGNA_DB="$PWD/data/kategna.db" exec .venv/bin/uvicorn kategna.server:app --host 127.0.0.1 --port "${PORT:-8030}"
