#!/bin/bash
# Screenshot the running game. Usage: tools/shot.sh <out.png> [waitms] [actions]
#   actions: "start"  -> click ENTER THE CRAWL first
# Requires a server:  python3 -m http.server 8123 --bind 127.0.0.1 &
set -e
OUT="${1:-/tmp/shot.png}"
WAIT="${2:-1500}"
ACT="${3:-start}"
URL="${GAME_URL:-http://127.0.0.1:8123}"
SKILL_DIR="/Users/rratmansky/.pi/agent/npm/node_modules/pi-playwright/skills/playwright-browser"
export PLAYWRIGHT_CLI_SESSION="${PW_SESSION:-dungeonbait}"
cd "$(dirname "$0")/.."

node "$SKILL_DIR/scripts/pw.js" open "$URL" >/dev/null 2>&1 || true
node "$SKILL_DIR/scripts/pw.js" run-code "async (page) => {
  await page.reload();
  await page.waitForTimeout(900);
  if ('$ACT' === 'start') { await page.click('[data-act=start]').catch(()=>{}); }
  await page.waitForTimeout($WAIT);
}" >/dev/null 2>&1
node "$SKILL_DIR/scripts/pw.js" screenshot --filename "$OUT" >/dev/null 2>&1
node "$SKILL_DIR/scripts/pw.js" console 2>/dev/null | grep -E "ERROR|Uncaught" | head -20 || true
echo "shot -> $OUT"
