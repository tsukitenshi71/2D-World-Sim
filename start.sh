#!/usr/bin/env sh
# macOS/Linux equivalent of "Start AI World.bat". Flags: --widget --dashboard --stop --status --no-open
cd "$(dirname "$0")" && exec node launcher/launch.mjs "$@"
