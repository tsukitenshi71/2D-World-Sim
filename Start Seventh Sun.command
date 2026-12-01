#!/usr/bin/env bash
# Seventh Sun launcher (macOS / Linux). Add --lan to let players on your network join with the invite code.
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js 22+ is required: https://nodejs.org"; exit 1; }
[ -d node_modules ] || npm install --no-audit --no-fund
[ -d dist ] || npm run build
exec node --disable-warning=ExperimentalWarning src/server/main.ts --open "$@"
