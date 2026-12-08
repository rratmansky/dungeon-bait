#!/bin/bash
# In-game look at the mobs: spawns a row of them in front of the crawler and
# screenshots. Usage: tools/mob-shot.sh <out.png> [kinds] [dist]
#   tools/mob-shot.sh /tmp/mobs.png "squatter,rat,brute"
set -e
OUT="${1:-/tmp/mobs-ingame.png}"
KINDS="${2:-squatter,rat,brute,caster}"
DIST="${3:-4.0}"
SKILL_DIR="/Users/rratmansky/.pi/agent/npm/node_modules/pi-playwright/skills/playwright-browser"
PW="$SKILL_DIR/scripts/pw.js"
export PLAYWRIGHT_CLI_SESSION="${PW_SESSION:-dbshot-$$-$(date +%s)}"
cd "$(dirname "$0")/.."

node "$PW" open http://127.0.0.1:8123/ >/dev/null 2>&1 || true
node "$PW" run-code "async (page) => {
  await page.reload();
  await page.waitForTimeout(1000);
  await page.click('[data-act=start]').catch(() => {});
  await page.waitForTimeout(1600);
  await page.evaluate((cfg) => {
    const g = window.__DUNGEON_BAIT__;
    const p = g.player;
    const kinds = cfg.kinds.split(',');
    // clear whatever the director already spawned so only our row is on screen
    for (const m of g.mobs.mobs.slice()) { m.dead = true; m.scene.remove(m.mesh); }
    g.mobs.mobs.length = 0;
    const px = p.pos.x, pz = p.pos.z;
    p.yaw = 0;                      // looking down -Z
    const gap = 1.6;
    // keep the HUD out of the way: this is a look at the models, not the game
    const hud = document.getElementById('hud');
    if (hud) hud.style.display = 'none';
    const screens = document.getElementById('screens');
    if (screens) screens.style.display = 'none';
    kinds.forEach((k, i) => {
      const want = { x: px + (i - (kinds.length - 1) / 2) * gap, z: pz - cfg.dist };
      const spot = g.world.collision.circleHitsSolid(want.x, want.z, 0.6)
        ? g.world.collision.nearestWalkable(want.x, want.z, 6) : want;
      if (!spot) return;
      const m = g.mobs.spawn(k, spot, { noUpgrade: true });
      m.state = 'idle';
      m.facing = 0;
      m.mesh.rotation.y = 0;         // +Z faces the camera behind them
    });
    p.syncCamera();
  }, { kinds: '$KINDS', dist: $DIST });
  await page.waitForTimeout(1100);
}" >/dev/null 2>&1
node "$PW" screenshot --filename "$OUT" >/dev/null 2>&1
MSG=$(node "$PW" console 2>/dev/null | grep -E "ERROR|Uncaught" || true)
node "$PW" close >/dev/null 2>&1 || true
echo "shot -> $OUT"
[ -n "$MSG" ] && echo "$MSG"
exit 0
