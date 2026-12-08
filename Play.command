#!/bin/bash
# DUNGEON BAIT launcher for macOS / Linux.
# Double-click (macOS) or run ./Play.command. Starts a tiny local web server
# for this folder and opens the game in your browser. Close this window to stop.
cd "$(dirname "$0")" || exit 1

PORT=8000
while lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT + 1)); done
URL="http://localhost:$PORT/"

if command -v python3 >/dev/null 2>&1; then
  SERVER=(python3 -m http.server "$PORT" --bind 127.0.0.1)
elif command -v python >/dev/null 2>&1; then
  SERVER=(python -m http.server "$PORT" --bind 127.0.0.1)
elif command -v npx >/dev/null 2>&1; then
  SERVER=(npx --yes http-server -p "$PORT" -a 127.0.0.1 -c-1 .)
else
  echo "Could not find Python 3 (or Node.js) to run a local web server."
  read -r -p "Press Enter to close..."
  exit 1
fi

echo "DUNGEON BAIT is running at $URL"
echo "Leave this window open while you play. Close it (or press Ctrl+C) to stop."
"${SERVER[@]}" >/dev/null 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null' EXIT INT TERM
sleep 1

if command -v open >/dev/null 2>&1; then open "$URL"
elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL"
fi

wait $SERVER_PID
