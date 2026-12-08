#!/bin/bash
# Build the distributable zip for the game (no dev-only files).
set -e
cd "$(dirname "$0")/.."
OUT="${1:-dungeon-bait.zip}"
rm -f "$OUT"
zip -qr "$OUT" \
  index.html README.md HOW-TO-PLAY.txt DESIGN.md CONTRACTS.md \
  Play.command Play.bat \
  css js vendor tools/serve.mjs tools/shot.sh tests \
  -x "*/artifacts/*" "*.DS_Store" "tests/artifacts/*" \
  "js/entities/_old-mobs.js" "tools/_bench_*.html" "tools/models.html"
echo "packaged $(du -h "$OUT" | cut -f1) -> $OUT"
unzip -l "$OUT" | tail -3
