#!/bin/bash
# Screenshot the creature model bench. Usage: tools/model-shot.sh <out.png> [query]
#   tools/model-shot.sh /tmp/mobs.png "kinds=squatter,rat&az=25&dist=5"
# Requires the dev server on 8123 (tools/serve.mjs).
#
# Each call runs in its own browser session so several agents can shoot at once.
set -e
OUT="${1:-/tmp/models.png}"
QUERY="${2:-}"
URL="http://127.0.0.1:8123/tools/models.html${QUERY:+?$QUERY}"
SKILL_DIR="/Users/rratmansky/.pi/agent/npm/node_modules/pi-playwright/skills/playwright-browser"
PW="$SKILL_DIR/scripts/pw.js"
export PLAYWRIGHT_CLI_SESSION="${PW_SESSION:-dbshot-$$-$(date +%s)}"
cd "$(dirname "$0")/.."

node "$PW" open "$URL" >/dev/null 2>&1 || true
node "$PW" run-code "async (page) => {
  await page.goto('$URL');
  await page.waitForTimeout(${WAIT_MS:-1700});
}" >/dev/null 2>&1
node "$PW" screenshot --filename "$OUT" >/dev/null 2>&1
MSG=$(node "$PW" console 2>/dev/null | grep -E "ERROR|Uncaught|MODELS" || true)
node "$PW" close >/dev/null 2>&1 || true
echo "shot -> $OUT"
[ -n "$MSG" ] && echo "$MSG"
exit 0
