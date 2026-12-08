# DUNGEON BAIT — QA FINDINGS

Playtested against the **live working tree** served at `http://127.0.0.1:8123`
(no build step), headless Chromium via Playwright.

* **Round 1:** 2026-12-08 00:05–00:43 EST — findings 1–9 below.
* **Round 2 (re-test of the fixes + the new work):** 00:47–01:06 EST, against
  `js/main.js` 01:04:09, `js/world/floorMesh.js` 01:03:43, `js/ui/screens.js`
  00:42:56, `js/systems/director.js` 00:43:01, `js/ui/lootbox.js` 00:35:29,
  `js/entities/player.js` 00:01:57.
* **Round 3 (final verification, newest code):** 01:30–02:15 EST — see **ROUND 3**
  at the end of this file.

Files in this tree were being edited by other lanes *while* both passes ran. Every
item was reproduced **at least twice**, and each round-2 verdict and new finding
was re-checked after the most recent edit to the file that owns it (the movement
finding and the copy-grid finding were both re-measured at 01:05 on the build
above).

Method: the game's own debug handle `window.__DUNGEON_BAIT__` (`State`, `world`,
`mobs`, `director`, `player`, `donut`, `loadFloor`, …), real keyboard and mouse
input through Playwright, DOM inspection for overlays/phases, and screenshots read
back by eye. State was poked (max HP, teleports) only to make a scenario reachable
quickly; nothing in the game's source was modified.

Severity: **BLOCKER** = cannot play on; **MAJOR** = a run/menu flow silently loses
work or traps the player; **MINOR** = wrong information or state on screen;
**POLISH** = correct but rough.

Round-1 counts: **1 BLOCKER · 4 MAJOR · 3 MINOR · 1 POLISH** — of the eight fixes,
six now verify **PASS**, one (finding 2, the collapse trap) has its symptom gone but its
mechanism broken (**N2**), and one (finding 6) is **still broken**.

Round-2 counts, new findings only: **1 BLOCKER · 2 MAJOR · 4 MINOR · 1 POLISH**.

---

# ROUND 2

## Verdicts on the eight fixes

| # | Fix | Verdict | Evidence |
|---|---|---|---|
| 1 | Loot-box soft-lock | **PASS** | TAKE IT → `phase 'playing'`, pointer re-locked, box counted once, W moved 2.29 m, timer ticks again, Escape pauses and RESUME works. Repeated via SELL OUT and via the new REROLL path. |
| 2 | Collapse rescue (“YOU FELL”) | **STILL BROKEN — see N2** | The rescue can never fire: collapse writes to `world.model.grid`, collision reads a *copy*, so `isBlocked()` never becomes true. Voided the tile under the player in a live collapse: `blocked: false`, no toast, player stands over the hole and can walk on it. “Does not fight normal play” is fine (0.000 m of drift while idle). |
| 3 | Map survives death/restart | **PASS** | Map hidden on death (`endRun`), after CRAWL AGAIN, and after descend→`loadFloor`. |
| 4 | Help → BACK dumps the run | **PASS** | Title→help→BACK → title; pause→help→BACK → pause menu; settings→help→BACK → pause menu; run intact (floor 1, 299 s, RESUME re-locks). BACK is `data-act="back"`. |
| 5 | Petition on ABANDON | **PASS** | Abandon screen: no petition button, `phase 'dead'`, `body 'dead'`, acts `start,title`, CRAWL AGAIN starts cleanly. |
| 6 | Floor-card collapse time | **STILL BROKEN — see below** | FLOOR 2 card still says `COLLAPSE IN 5:00` (actual 258 s = 4:18); FLOOR 3 card says `4:18` (actual 216 s = 3:36). `State._nextFloorLimit` is assigned at `js/main.js:377` and **read nowhere** — `Screens.floorCard` still prints `State.floorLimit` (`js/ui/screens.js:265`). Dead variable; the value never reaches the card. |
| 7 | Bodega “FLOOR 0 LANDING” | **PASS** | Leaving floor 1 → `THE BODEGA · FLOOR 1 LANDING`; leaving floor 2 → `FLOOR 2 LANDING`. |
| 8 | G swallowed silently | **PASS** | 4 rapid presses → 1 taunt (+12 hype, +1 spawn) and three “GIVE THEM A SECOND — The crowd is still reacting.” toasts; spaced presses all land. |

## Verdicts on the new work

| Feature | Verdict | Evidence |
|---|---|---|
| GREEN ROOM | **NEW BUG — N3** | Renders correctly (six upgrades, pips `0/4`…`0/2`, costs, `cant`/disabled state correct — at 150 Fame only SNACK CONTRACT is enabled). **No purchase can be made**: the rows carry `data-buy-up` but the delegated handler bails on `e.target.closest('[data-act]')`, which is null for them. Six clicks at 3000 Fame + a real mouse click + `el.click()` → Fame 3000 → 3000, pips unchanged, `meta.unlocks` unchanged, no toast. |
| Green Room effects (forced via storage) | **PASS except N7** | With every unlock at 1: maxHp 120, maxMana 65, treats 3, lives 10, `flags.rerolls` 1 — all correct. SALVAGE RIGHTS is a no-op (N7). |
| REROLL | **PASS** (+ N8) | With `unlocks.reroll = 1` a third choice appears (“SILVER BOX”); clicking it decremented to 0, re-rendered as “BRONZE BOX”, applied no item (`boxes 0`, credits 0, weapon unchanged), button then gone; TAKE IT applied exactly once (`boxes` 0→1) and returned to `playing`. |
| AUDIENCE REQUESTS | **PASS except N4/N5** | Real request offered by the timer, HUD `REQUEST … 47S` with urgent state; `loot` request completed on two genuine boxes; opening the *same* (already empty) box again did **not** advance progress; expiry produced the feed line “Request withdrawn. The audience got bored.”; a kill landing as the clock hit zero resolved exactly once (no double payout, `questDone` +1, no crash). Forcing a completion mid-buzzer three times also paid exactly once each time. |
| RANK chip | **PASS** (chip) / **N6** (death screen) | Chip ticks `#33 / 41` → `#40 / 40` → `#38 / 38` as rivals die, updates every ~5 s. Death screen shows the leaderboard block **when rivals exist** but **never shows FINAL RANK** (N6). |
| PETITION flow | **PASS** | 400 Fame → died → `PETITION THE AI — 250 FAME` → revived at 42/120 HP (**35.0 %**), `dead:false`, pointer locked, `floorTime` 70, `collapsing` cleared, Fame 400→150; died again → no petition offered. |

---

## N1. NEW BUG (BLOCKER) — Walking is mirrored about the world X axis: W walks backwards unless you face exactly ±Z

**Severity:** BLOCKER

**Steps**

1. Start a run, stand in an open room.
2. Turn until you are facing east/west (yaw ±90°) — with the mouse, or `d.player.yaw = Math.PI/2`.
3. Hold **W**. Optionally also hold **D**.

**Expected:** W moves along the camera's view direction; D moves to the camera's right.

**Actual:** the whole movement basis is reflected in X. Measured (camera direction taken
from `camera.getWorldDirection`, movement from the position delta, `dot` of the two):

```
yaw   0°: view ( 0.00,-1.00) moved ( 0.00,-1.40) dot +1.00  forward ok
yaw  45°: view (-0.71,-0.71) moved ( 0.52,-0.52) dot  0.00  90° off
yaw  90°: view (-1.00, 0.00) moved ( 1.16, 0.00) dot -1.00  BACKWARDS
yaw 135°: view (-0.71, 0.71) moved ( 0.87, 0.87) dot  0.00  90° off
yaw 180°: view ( 0.00, 1.00) moved ( 0.00, 0.84) dot +1.00  forward ok
yaw 270°: view ( 1.00, 0.00) moved (-0.80, 0.00) dot -1.00  BACKWARDS
```

D is wrong by the same reflection (at yaw 90°, D moves +Z where the camera's right is −Z).
It reproduces with pure mouse look (no state poking): turning the mouse to yaw −50° gave
view (0.77,−0.64) and movement (−0.89,−0.73) — the exact X reflection. Visually confirmed:
a mob placed dead centre on screen at 7.0 m recedes to 8.86 m while W is held and stays
centred, i.e. the player walks directly away from what they are looking at.

Cause (`js/entities/player.js:91-93`): the camera-relative transform uses the transpose
of the rotation instead of the rotation. With forward `F=(-sin,-cos)` and right
`R=(cos,-sin)`, the wish vector must be `wx*R - wz*F`:

```js
// current
const dirX = wx * cos - wz * sin;   // sign of the sin term is wrong
const dirZ = wx * sin + wz * cos;   // sign of the sin term is wrong
// correct
const dirX = wx * cos + wz * sin;
const dirZ = -wx * sin + wz * cos;
```

**Note:** this was already present in the round-1 build (`player.js` unchanged since
00:01:57). Round 1 never tested *direction* — only that the player moved — so it was
missed. It is the most serious thing in this document: the game cannot be walked
reliably in any direction except along ±Z.

**Console:** no errors. **Reproduced:** 8 measurements across 6 yaws, twice each on the
current build, plus the mouse-look variant and the screenshot test.

---

## N2. NEW BUG (MAJOR) — The collapse no longer affects collision at all, so the “YOU FELL” rescue is dead code and you can walk on the void

**Severity:** MAJOR (regression introduced by the furniture-aware collision copy in
`buildFloorMesh`, which landed at 00:42 — after the round-1 trap was reported)

**Steps**

1. Start a run, let the collapse begin (`d.State.floorTime = 0.2`), wait a few seconds.
2. Compare the two grids, or simply void the cell under the player:
   ```js
   const d = __DUNGEON_BAIT__, m = d.world.model;
   const cx = Math.floor(d.player.pos.x/m.tile), cy = Math.floor(d.player.pos.z/m.tile);
   m.grid[cy*m.width+cx] = 0;            // exactly what collapseStep does
   ```
3. Watch `world.collision.isBlocked(player.pos)` and the toasts; then walk around.

**Expected:** the eaten tile is solid/void for movement, and the new rescue teleports the
player to `nearestWalkable` with a “YOU FELL” toast.

**Actual:** `world.collision.model` is a **different object with a different grid array**
from `world.model`. `buildFloorMesh` copies the grid whenever the floor has blocking
furniture (`const colGrid = new Uint8Array(grid); makeCollision({ ...model, grid: colGrid })`,
`js/world/floorMesh.js:1090-1093`), and `collapseStep()` mutates only `world.model.grid`.
Consequences, all measured on the current build:

* after 8 eaten cells, **8/8 are still `FLOOR` in the collision grid** — nothing the
  collapse does can block movement or trigger the rescue;
* voiding the tile under the player during a live collapse → `blocked: false`, **no
  “YOU FELL”**, player stays at eye height over the hole and keeps walking (`pos` unchanged,
  no rescue);
* the round-1 trap can no longer be *felt*, but the collapse is now cosmetic: you walk
  across the holes as if the floor were still there, mobs path across them, and the only
  cost of the collapse is the damage-over-time;
* it is seed-dependent: floors with `interior.blocked.size === 0` still share the array
  (`sharesGrid: true` on one floor-3 seed) and then behave correctly, so the same code
  behaves differently floor to floor.

Fix direction: keep one grid authoritative — e.g. have `collapseStep` also write
`world.collision.model.grid[i] = 0` (and drop the crate override for that cell), or let
`makeCollision` take a predicate instead of a copied array.

**Console:** no errors. **Reproduced:** 6× (floors 1, 2, 5, 9 and two fresh floor-1s),
including once at 01:05 after the 01:03:43 `floorMesh.js` edit.

---

## N3. NEW BUG (MAJOR) — Nothing in the GREEN ROOM can be bought

**Severity:** MAJOR (the whole new feature is inert)

**Steps**

1. Set banked Fame ≥ 200 and reload (`localStorage['dungeonbait.meta.v1'].fame = 3000`).
2. Title → **THE GREEN ROOM**.
3. Click any upgrade row (they render enabled when affordable, with `cant`/`disabled`
   applied correctly when not).

**Expected:** Fame is deducted, the pip fills, `meta.unlocks.<id>` increments, a toast
fires, and the next run starts with the bonus.

**Actual:** nothing at all happens — six clicks at 3000 Fame leave Fame at 3000, pips at
`0/n`, `meta.unlocks` all zero and no toast; the same for a real mouse click at the row's
centre (`document.elementFromPoint` returns the row's `.up-desc` span, inside the row) and
for a synthetic `element.click()`.

Cause (`js/ui/screens.js:34-39`): the delegated handler starts with
`const btn = e.target.closest('[data-act]'); if (!btn) return;` and only then checks
`btn.dataset.buyUp`. The rows are `<button class="up-row" data-buy-up="3" …>`, with **no**
`data-act`, so they are filtered out before the buy branch can run. Either give the row a
`data-act` (and handle that action), or test `e.target.closest('[data-buy-up]')` first.

**Console:** no errors. **Reproduced:** 3× (six-row sweep, real click, synthetic click),
and the disabled-state/pip rendering was verified separately as correct.

---

## N4. NEW BUG (MINOR) — The “Take no damage for 22 seconds” request can never be completed

**Severity:** MINOR (one of six request types is unwinnable; no crash)

**Steps**

1. Start a run, move every mob far away (`m.mobs.mobs.forEach(x => x.pos.set(x.pos.x+80, 0, x.pos.z+80))`).
2. Wait for (or force) the `untouched` request: `d.director.offerQuest()` until
   `d.director.quest.def.id === 'untouched'`.
3. Take no damage for the full 22 s.

**Expected:** progress climbs to 22/22 and the request pays out.

**Actual:** `progress` stays at **0** for the whole window and the request **fails** at
`timeLeft 0` with “Request withdrawn. The audience got bored.” even though the condition
was satisfied perfectly.

Cause: `offerQuest` builds `this.quest = { ...q, def: picked, … }` where `q` came from
`picked.make(...)`, and `make()` returns `{target, time, text, reward}` with **no `id`** — the
id lives on `picked`/`def`. Both places that special-case it test `q.id === 'untouched'
(`js/systems/director.js:575` and the damage hook at `:745`), which is always `undefined`,
so the progress branch never runs and the generic timeout branch fails the request.
(`this.quest.id` is `undefined` for every request type.)

**Console:** no errors. **Reproduced:** 2× (same result, progress 0 throughout).

---

## N5. NEW BUG (MINOR) — Fulfilling (or failing) an audience request wipes the leaderboard for the rest of the run

**Severity:** MINOR (rank chip and death-screen leaderboard are lost)

**Steps**

1. Start a run; note `d.director.rivals.length` (40) and the rank chip (`#37 / 37`).
2. Complete any request (e.g. force a `cull`, then kill three mobs).
3. Watch the rivals, the chip, and later the death screen.

**Expected:** rivals keep their kills and keep dying on their own schedule; the player's
rank moves only by score.

**Actual:** `questComplete()` and `questFail()` both run `this.rivals = []` (copied from
`resetRun`) — rivals go **40 → 0**, `rank()` jumps 36 → **1**, the chip reads
**`#1 / 1`**, and it stays that way for the rest of the run (still `0` 5.5 s later; not
re-seeded in that state). Dying afterwards gives a death screen with the leaderboard block
missing entirely, because `topRivals(5)` is empty.

**Console:** no errors. **Reproduced:** 2× (complete and fail paths; both zero the array).

---

## N6. NEW BUG (MINOR) — The death screen has no FINAL RANK

**Severity:** MINOR (missing readout, not a crash)

**Steps:** start a run (leave the leaderboard intact, i.e. no request completed), die,
read the stats row.

**Expected:** per the brief, the death screen shows “FINAL RANK” plus a leaderboard block.

**Actual:** `Screens.death()` renders KILLS / PEAK HYPE / FAME EARNED / RECORD FLOOR only.
The leaderboard block *does* appear (when rivals exist), but `FINAL RANK` exists only in
`Screens.victory()` (`js/ui/screens.js:330`). The `run:over` payload already carries
`rank` (`js/systems/director.js:921`), so the number is there and simply isn’t rendered on
the death screen.

**Reproduced:** 2× (with rivals alive → leaderboard, no FINAL RANK; with rivals wiped →
neither).

---

## N7. NEW BUG (MINOR) — SALVAGE RIGHTS does not give you a better weapon

**Severity:** MINOR (paid-for upgrade with no effect)

**Steps**

1. With `meta.unlocks.startingTier = 3` in storage (the Green Room can’t sell it yet, N3),
   start a run.
2. Read the starting weapon.

**Expected:** a better weapon (the description says “Start every run with a better weapon”).

**Actual:** `Bare Knuckles`, 11 damage, `tier: 3` — identical to the tier-0 starter except
for an invisible field. `resetRun()` does
`p.weapon = { ...STARTER_WEAPON, tier: meta.unlocks.startingTier || 0 }` (`js/state.js:77`),
so only the tier number changes. Worse, `applyItem()` uses `item.tier > p.weapon.tier` as
an equip condition, so a high starting tier makes low-tier loot *less* likely to be
equipped — the upgrade can be mildly harmful. It also never shows in the HUD
(`LMB Bare Knuckles`).

**Reproduced:** 2× (fresh runs with `startingTier` 0 vs 3, same weapon and damage).

---

## N8. POLISH — REROLL can downgrade the box you are standing at

**Severity:** POLISH

With one reroll left, a **SILVER** box rerolled to **BRONZE** (measured). The rerolled tier
is `Math.floor(Math.random()*3)+1 + boxTierBonus`, ignoring the tier of the box in front of
you, so using the once-per-run reroll on a high-tier box can hand you worse loot than you
already had. The button text (“The contents change”) does not promise otherwise, so this is
a design choice to confirm — but a “reroll” that can lose you a tier reads as a bug to a
player.

---

# ROUND 1 FINDINGS

## 1. BLOCKER — Taking an item out of a loot box freezes the game forever

**Severity:** BLOCKER
**Status (round 2): FIXED ✅** — verified 4× (`interact()`'s `onDone` now restores
`playing` and re-locks; Escape is handled ahead of the phase gate).

**Steps**

1. Load the game, click **ENTER THE CRAWL**, wait for floor 1.
2. Walk (or teleport) to any loot box: `d.player.pos.set(it.pos.x, 0, it.pos.z + 1.2)`.
3. Press **E**. The box panel opens on OPEN IT / SELL OUT.
4. Click **OPEN IT** (SELL OUT does the same), then click **TAKE IT**.

**Expected:** the panel closes, the box is gone, and the player is back in control
(`State.phase === 'playing'`), as with the contract panel's SIGN IT / WALK AWAY,
both of which correctly return to `playing`.

**Actual:** the panel closes but `State.phase` stays `'looting'` permanently. From
that moment:

* WASD does nothing (`player.update` early-returns on `phase !== 'playing'`,
  `js/entities/player.js:74`) — measured movement 0.00 m over 1.2 s of held W.
* The collapse clock stops (`State.floorTime` frozen at 299.175 for the rest of the
  session) because the playing branch of the frame loop never runs again.
* **Escape does not pause.** `handleKeys()` returns before the pause binding when
  `phase !== 'playing'` (`js/main.js:530`).
* **E still works** and makes it worse: standing next to another unopened box and
  pressing E opens its panel (verified — `#box-overlay` went `hidden` → `show`),
  and that box is then consumed the same way. The player can keep spending boxes
  and can never move.
* The item was in fact granted (`weapon`/credits applied, `State.run.boxes`
  incremented, box `data.opened = true`, mesh hidden), so the only way out of the
  stuck state is a page reload, which throws the run away.

**Root cause (for the owner of `main.js`):** `interact()` sets
`State.phase = 'looting'` (`js/main.js:141`) and calls
`BoxUI.present(..., {onDone: () => Input.requestLock()})` (`js/main.js:140`) —
nothing ever sets it back to `'playing'`. `BoxUI.close()` only calls `onClose()`
(`js/ui/lootbox.js:106`). The contract flow does it correctly (`signContract` and
`decline` set `State.phase = 'playing'`, `js/main.js:217`, `js/main.js:799`).

**Console:** no errors (silent soft-lock, not a crash).

**Reproduced:** 7×, on floor 1 and floor 5, by both OPEN IT and SELL OUT — the last
time at 00:43:02 against `main.js` as of 00:42:56, i.e. after four more edits to
that file during this pass.

---

## 2. MAJOR — When the collapse eats the tile you are standing on, you can never move again

**Severity:** MAJOR
**Status (round 2): SYMPTOM GONE, CAUSE MOVED — see N2.** You can no longer be trapped
by an eaten tile, but only because the collapse stopped updating the grid that collision
reads; the rescue added for this never fires.

**Steps**

1. Start a run and raise `d.State.player.hp` so the dark damage does not kill you
   first (any value that survives ~30 s).
2. Stand on an outer floor tile — the collapse's own first choice is the floor
   cell with the fewest floor neighbours; teleporting to any room-edge tile works.
3. Let the collapse eat that tile (`d.State.floorTime = 1`, or wait).
4. Hold W, A, S, D; press Space (dodge roll).

**Expected:** the player falls into the void, dies, or is pushed to the nearest
walkable cell — anything but standing still above an abyss.

**Actual:** the moment the tile under the player becomes `VOID`, the player is
inside solid geometry: `isBlocked(player.pos) === true`, and `moveCircle()` refuses
every move because the *starting* position already collides
(`js/world/collision.js:40`). Measured displacement after all four directions plus
a dodge: **0.000 m**, position unchanged to 2 decimal places. The camera floats at
eye height over the hole. The only escape is the collapse damage grinding the
player to 0 HP (~34 s at floor 1's 2.9 HP/s).

**Console:** no errors.

**Reproduced:** 2× (once standing on a deliberately chosen outer cell, once on a
random outer cell), both times 0.00 m of movement.

---

## 3. MAJOR — The map overlay survives death and CRAWL AGAIN; the next run starts blind

**Severity:** MAJOR
**Status (round 2): FIXED ✅** — map is hidden by `startRun()`, `loadFloor()` and
`endRun()`; verified through death → CRAWL AGAIN and through a descend.

**Steps**

1. Start a run, press **Tab** (map opens).
2. Die with the map open (stand in front of a mob with low HP).
3. On the death screen click **CRAWL AGAIN**.
4. Do not touch Tab.

**Expected:** a clean run — no overlay from the previous run.

**Actual:** the new run starts with the full-screen map still up
(`#map-overlay` has no `hidden` class), the collapse clock already counting
(299 s) and mobs active behind it, so the player is moving and being hit
blind. `mapOpen` is a module-level boolean in `main.js` that neither `startRun()`
nor `loadFloor()` resets, and nothing hides the overlay. Recoverable by pressing
Tab once, but nothing tells the player that.

**Console:** no errors.

**Reproduced:** 3×, the last time at 00:42 (identical outcome every time; a
screenshot of the fresh run with the old map on top was captured twice).

---

## 4. MAJOR — HOW TO PLAY from the pause menu → BACK silently throws the run away

**Severity:** MAJOR
**Status (round 2): FIXED ✅** — `Screens.help(from)` + `data-act="back"` return to the
pause menu when a run is live; the run survives (verified from pause and from settings).

**Steps**

1. Start a run.
2. Press **Escape** → **HOW TO PLAY** (or **SETTINGS** → **HOW TO PLAY**).
3. Click **BACK**.

**Expected:** back to the pause menu (where you came from), run intact.

**Actual:** you are dumped on the **title screen**: `State.phase` becomes
`'title'`, `document.body` gets the `title` class, and the main menu (ENTER THE
CRAWL / HOW TO PLAY / RECORDS / GREEN ROOM / ERASE MY RECORD) is shown. The run is
discarded without confirmation and **without being recorded** —
`meta.deaths.length` is unchanged, unlike the deliberately-labelled **ABANDON RUN**
path, which writes a "voluntarily withdrawn" entry. The loaded floor is still in
memory behind the title screen (mobs parked, clock frozen at 299 s), so nothing
looks wrong until the player starts again and realises the run is gone.

Cause: the help/records/green-room panels' BACK button is `data-act="title"`
(`js/ui/screens.js:194` is the help panel's), and the handler for `title` is the
"go to the main menu" action (`js/main.js:753`); it does not know it was opened
from the pause menu.

**Console:** no errors.

**Reproduced:** 3× (pause → help → BACK twice, pause → settings → help → BACK once),
the last at 00:42.

---

## 5. MAJOR — ABANDON RUN's death screen offers a stale PETITION button that says "UNDEFINED FAME" and revives the abandoned run

**Severity:** MAJOR
**Status (round 2): FIXED ✅** — ABANDON clears `_canPetition`, sets `petitionCost` and
`phase 'dead'`; no petition button, CRAWL AGAIN starts cleanly.
**Precondition:** banked Fame ≥ 250 (set
`localStorage['dungeonbait.meta.v1'].fame = 400` and **reload**, so the in-memory
meta cache picks it up).

**Steps**

1. Start a run and die (so `Screens._canPetition` becomes true).
2. On the death screen click **CRAWL AGAIN** — do **not** use the petition.
3. In the new run press **Escape** → **ABANDON RUN**.

**Expected:** an abandoned-run screen with no revival offer (the run has just been
recorded as withdrawn; petition is "once per run" and that run is over).

**Actual:**

* The screen carries a **PETITION THE AI — UNDEFINED FAME** button — literally the
  string `UNDEFINED`, because the abandon summary has no `petitionCost`
  (`js/main.js:755` builds `summary` without it, then calls `Screens.death`).
* Clicking it **revives the abandoned run**: `phase` goes `paused` →
  `playing`, HP is set to 35, pointer lock is re-acquired, and the death screen
  closes — after `recordRun()` has already filed the run as "voluntarily
  withdrawn". The player is now playing the run they abandoned, and 250 Fame has
  been spent.
* The dead run is consequently recorded twice if the player later dies for real.

Cause: `_canPetition` is only recomputed in `endRun()`; the `abandon` handler
(`js/main.js:755`) shows the death screen without touching it, and `petition()`
does not check that the run is live.

**Console:** no errors.

**Reproduced:** 3× (identical every time: button text, then revival on click); the
last at 00:42.

---

## 6. MINOR — The floor card advertises the previous floor's collapse time

**Severity:** MINOR
**Status (round 2): STILL BROKEN ❌** — `State._nextFloorLimit` is computed in `main.js`
but never read; the card still uses `State.floorLimit`. FLOOR 2 card `5:00` vs actual
`4:18`; FLOOR 3 card `4:18` vs actual `3:36`.

**Steps**

1. Kill the Warden, press **E** at the stairs, leave the bodega (**DESCEND**).
2. Read the floor card: `COLLAPSE IN 5:00` for **FLOOR 2**.

**Expected:** the time the floor you are about to enter actually gives you —
`CFG.floor.timeBase - (index-1) * CFG.floor.timePerFloor` = 258 s = **4:18**.

**Actual:** the card always prints the *previous* floor's limit, because
`Screens.floorCard(next, …)` is rendered before `loadFloor(next)` recalculates
`State.floorLimit` (`js/main.js:364`, `js/ui/screens.js:265`). Measured: card says
`5:00`, HUD after load says `4:17` of `4:18`. On the FLOOR 4 card it said
`COLLAPSE IN 3:36` while the real limit was `190 s = 3:10`.

**Console:** no errors. **Reproduced:** 3× (the FLOOR 2 card twice, the FLOOR 4
card once; line numbers above are as of 00:42).

---

## 7. MINOR — The bodega calls the landing "FLOOR 0 LANDING" on the way off floor 1

**Severity:** MINOR
**Status (round 2): FIXED ✅** — reads `FLOOR 1 LANDING` off floor 1 and
`FLOOR 2 LANDING` off floor 2.

**Steps**

1. Kill the Warden on floor 1 and press **E** at the stairs.
2. Read the shop header.

**Expected:** something like `THE BODEGA · FLOOR 1 LANDING` (or "FLOOR 1 → 2").

**Actual:** `THE BODEGA · FLOOR 0 LANDING`. The same off-by-one repeats forever:
leaving floor 3 the header read `FLOOR 2 LANDING`. `Bodega.render()` prints
`State.floor - 1` (`js/ui/bodega.js:48`).

**Console:** no errors. **Reproduced:** 3× (leaving floor 1 twice → "FLOOR 0",
leaving floor 3 once → "FLOOR 2").

---

## 8. MINOR — WORK THE CROWD is silently swallowed for ~2.2 s and never tells you

**Severity:** MINOR
**Status (round 2): FIXED ✅** — rejected presses now toast “GIVE THEM A SECOND / The
crowd is still reacting.” and play the deny sound.

**Steps**

1. Start a run.
2. Press **G** five times in quick succession (150 ms apart).

**Expected:** five taunts (README/DESIGN describe no cooldown; `CFG.hype.taunt` is
the only tunable), or at least a "not yet" cue for the presses that do nothing.

**Actual:** `State.run.taunts` goes up **once** and hype gains **+12** once. The
other four presses produce no sound, no toast, no narrator line, no HUD change —
`Director.workTheCrowd()` returns `false` silently while
`this.t - this.lastTaunt < 2.2` (`js/systems/director.js:864`). Spacing presses
2.8 s apart in wall time still lost one, because the cooldown is measured in
**game** seconds and the loop's `dt` is clamped to 0.05 (`js/main.js:647`), so on a
machine that renders below 20 fps the real-world cooldown stretches.

**Console:** no errors. **Reproduced:** 2× — a burst of five presses produced one
"WORK THE CROWD" each time; the spaced-out variant confirmed the cooldown, not a
dead key.

---

## 9. POLISH — Draw calls sit at the stated ceiling, and every mob is 7–33 separate meshes

**Severity:** POLISH
**Status (round 2): unchanged** (not re-measured this round; the numbers below are from
round 1).

**Measurement** (`d.renderer.info.autoReset = false; d.renderer.info.reset();` then
two frames, divided by two; headless Chromium, so *times* are meaningless but draw
calls and triangles are exact):

| view | draw calls / frame | triangles / frame |
|---|---|---|
| floor 1, spawn view (4 mobs) | **148** | 62 056 |
| floor 1, Warden in frame | 147 | 62 054 |
| floor 1, same view, all mob meshes hidden | 86 | 57 562 |
| floor 5, spawn view (9 mobs) | **151** | 53 212 |
| floor 9, spawn view (12 mobs) | 82–88 | 63 000 |

Hiding every mob mesh in the same view drops it to **86**, so the floor, post-
processing and HUD are fine — the floor is properly instanced (34 `InstancedMesh`es,
122 meshes total). **Creatures cost the rest:** every mob is a `Group` of loose
meshes — `Rat: 9`, `Squatter: 10`, `Removal Specialist: 9`, `Bile Clerk: 12`,
**`Floor Warden: 33`**. Four visible mobs add 61 calls; a floor with the Warden plus
a wave (an ad break spawns 3–6 more) is where 151 came from. Nothing is crashing;
it is right at the stated budget with the headroom used up by creature art. Merging
each mob's static parts into one geometry (or instancing the repeated limbs) would
halve the frame.

---

## Not a bug (checked, turned out correct)

* **The stairs' own tile *is* eaten by the collapse — and the stairs still work.**
  On floor 5 the stairs cell becomes `VOID` after 11–35 s of collapse (3 seeds
  tested), which looked like an unwinnable floor. It is not: the interaction range
  is 3.0 m while the closest legal standing spot (player radius 0.42 m, hugging the
  pit edge) is 2.45 m, so `[E] DESCEND TO FLOOR 6` appears and descending works. The
  stairway floating over a hole is odd to look at, but it is usable.
* **Waffle teleporting.** She stops, pushes a wall for 3 s, then blinks to the
  crawler's shoulder (`js/entities/donut.js:399`). That is deliberate. She never
  vanished or fell out of the world in 30 s of following; her panel (HUNT/GUARD/
  SWIPE, ♥×9, attitude) updated on every Q and T, and T correctly spent a Treat
  (2 → 1) and moved attitude 59 → 77.
* **Ad break.** It fires on schedule once hype ≥ 84 and `adBreakCd` (30 game-s)
  expires, spawns its wave, adds the letterbox, and clears itself when
  `adBreakDuration` runs out (verified start at 21.1 s remaining of 22, end at 0,
  `body` class removed). It seals nothing geometrically, so you cannot be walled
  in; the wave is survivable at normal HP if you keep moving.
* **The game clock runs slower than wall time under load.** `dt` is clamped to
  0.05 s (`js/main.js:647`), so at ~20 fps everything (collapse timer, cooldowns) advances
  at roughly half real time. Intentional and correct for physics; it does explain
  why G's 2.2 s cooldown feels longer than 2.2 s on a slow machine.
* **The huge red arc after a hit** is the damage-direction indicator
  (`.dmg-arc`, an 86 vmin ring clipped to a 40 % arc, `css/style.css:996`), not a
  rendering glitch.
* **Viewers jumping from 40 K to 691 M on the first taunt** is what
  `viewerBase + viewerMax * (hype/100)^3` produces with `viewerMax = 400e9`. It is
  the configured curve, not a broken readout — though the curve makes the number
  meaningless until hype ~50.
* **Reload mid-run, exitPointerLock mid-run, Tab during a fight, E/LMB spam.**
  Reload returns a clean title screen (no stuck overlay, map hidden, meta intact).
  `document.exitPointerLock()` correctly auto-pauses and RESUME restores control.
  The map opens/closes while the fight continues. Twelve rounds of E + LMB produced
  no stuck overlay and no console error.
* **Death / CRAWL AGAIN / PETITION (the normal path).** The death screen shows the
  highlight reel with real entries, cause of death, kills/hype/fame, and correct
  record floor. CRAWL AGAIN gives a genuinely clean run (floor 1, 100/100 HP, 299 s,
  0 kills, no contract, `petitioned` false, screens hidden, pointer locked).
  PETITION (250 banked Fame, deducted correctly) revives at 35 % max HP, un-collapses
  the floor, sets the clock to 70 s, and kills the mobs within 14 m.

## Transient (not reported as a bug)

Between 00:26 and 00:28 the tree was mid-edit and `generateFloor()` threw
`TypeError: doors.map is not a function` at `js/world/floorgen.js:394` (`sealRoom`,
called from `sealAll`). `floorgen.js` was rewritten at 00:28:40 and the error went
away; it was a half-saved file, not a defect.

Worth hardening anyway, since it is what a user would see if floor generation ever
fails: `startRun()` had already set `phase = 'playing'`, then `loadFloor()` ran
`unloadFloor()` (which nulls `world`) and `generateFloor()` threw, leaving the game
in `phase === 'playing'` with `world === null`. `frame()` then throws
`TypeError: Cannot set properties of null (setting 'cameraQuat')` from
`MobManager.update` (`js/entities/mobs.js:1669`) **every frame** — 189 console
errors had accumulated by the time I looked, the title screen never returned, and
the fatal banner stayed up. An `if (!world) return;` guard at the top of the
playing branch (and not setting `phase` until the floor exists) would turn that into
one visible failure instead of an error loop.

---

# ROUND 3

Final verification of the newest tree, 01:30–02:15 EST. Build tested: `js/main.js`
01:12, `js/world/floorMesh.js` 01:27, `js/ui/screens.js` 01:27,
`js/systems/director.js` 00:43, `js/state.js` 00:34, `js/entities/player.js`
00:01 (untouched). Same method as before: the `__DUNGEON_BAIT__` handle plus real
pointer lock, real mouse clicks and real key events; state poked only to reach a
scenario quickly. **Only this file was written.** Console over the whole pass:
**0 messages (0 errors, 0 warnings)**.

| # | Check | Verdict | Evidence |
|---|---|---|---|
| 1 | Collapse tile sync | **PASS** | Floors 3 and 5 (`sharesGrid: false`): voiding the cell under the player in both grids → `isBlocked` true → **“YOU FELL”** next frame, player moved 5.66 m to a walkable tile, `isBlocked` false. Real 60 s collapse on floor 3: 435 samples at 120 ms, **1** blocked sample (the frame the tile is eaten), 164.7 m travelled, never dead. A live collapse leaves 0 model-FLOOR/collision-VOID pairs; the only 2 grid differences are WALL-in-collision (crates). |
| 2 | Floor card time | **PASS** | Descended for real (stairs → bodega → DESCEND): floor 1→2 card **`COLLAPSE IN 4:18`** = 258 = the limit applied by `loadFloor`; floors 3→4, 6→7, 8→9 all **`3:10`** = 190 = applied. Card always equals the incoming floor's applied limit. Floor 5 reads 3:10, not the 2:12 in the test script, because `CFG.floor.timeMin = 190` clamps 300−4×42 — the card is right, the script's number is stale. |
| 3 | Green room | **STILL BROKEN** (N3) | 5000 Fame, all six rows enabled and unpressed: click (both `el.click()` and a real Playwright mouse click on `[data-buy-up="0"]`) → Fame 5000 → 5000, pips 0, `unlocks` unchanged, no toast. Served `screens.js:34` still bails on `closest('[data-act]')` before the `buyUp` branch and the rows carry only `data-buy-up` (`:130`). Rendering half is fine: `cant`+disabled when unaffordable, `MAX`+disabled at cap, pips correct; forced-storage run gives maxHp 180, maxMana 95, treats 5, lives 12, rerolls 2 (persists across reload). |
| 4 | Audience requests | **PASS hooks / STILL BROKEN `untouched`** (N4) + cast wipe (N5) | 300 offers: crowd 36, cull 66, loot 49, melee 54, merciful 27, untouched 68 (merciful correctly absent on floors 1–2). Real `takeDamage` kills: a spell kill raised `run.kills` but left the melee request at 0 → 1 only on a melee kill; elite request ignored a normal kill, counted an elite; cull/crowd/loot all tick. Expiry paid 0 credits, 0 hype, `questDone` +0. Two completions in one run: `questDone` +2. **`untouched` still unwinnable and unfailable**: progress 0.00 over 2.48 s of clock, survives a real 9-damage hit (hp 156→147), only expires — `offerQuest` builds `{...q}` from a `make()` that has no `id` (`director.js:731-733`), so `q.id === 'untouched'` (`:576`, `:745`) is never true; set `id` by hand and both the 22 s completion and the damage fail fire. **N5 unchanged**: completing/failing a request still empties the cast (40 rivals → 0, chip `#41 / 41` → `#1 / 1`, still 0 four seconds later) — only `loadFloor` refills it. |
| 5 | Rank + leaderboard | **PASS chip/rivals, STILL BROKEN FINAL RANK** (N6) | Chip `#6 / 41` → `#2 / 41` after 6 kills; rivals 41 → 27 alive over 120 s of `Director.update`; no non-finite value in any sample. Death screen shows the leaderboard block (SALTLAKE 375 … SWEETPEA 227) but its stats are KILLS / PEAK HYPE / FAME EARNED / RECORD FLOOR — **no FINAL RANK**, on the run and on a second death: `summary.rank` is emitted (`director.js:922`) and printed only by `victory()` (`screens.js:333`). |
| 6 | Hit-stop | **PASS** | 8 crits in a 400 ms burst while holding W: 0.80 m/600 ms baseline → 0.12 m during the burst → 0.68 m and then 0.91 m in the two 500 ms windows after it; max frame gap 138 ms (the ~10 fps headless baseline), `phase` stayed `playing`. No stuck `dt`. |
| 7 | Cold run regression | **PASS** | Fresh reload → ENTER THE CRAWL → W → real clicks (first blow took the Warden 320→308) → boss killed by real clicks (`STAIRS UNSEALED`, `FLOOR CLEARED`) → `[E]` at the stairs → BEV'S ODEON → DESCEND → FLOOR 2 card 4:18 → collapse death → CRAWL AGAIN → floor 1, 180/180 HP, 299 s, 0 kills, screens hidden, pointer re-locked. **0 console errors.** |

## R3-1. NEW BUG (MINOR) — the collapse camera shake never reaches the screen

`js/main.js:712-714` adds the shake to `camera.position` / `camera.rotation.z`
early in the frame; `player.update(gdt)` runs later in the same frame and
`syncCamera()` (`js/entities/player.js:163-165`) then **copies an exact position**
and **sets** the rotation, wiping it before the composer draws. Measured spread of
`camera.position` and `camera.rotation.z`: **0.0000** over 7 frames mid-collapse,
identical to idle, and 0 after descend and after death (so nothing is left tilted
either). The floor-eating and the damage are unaffected — only the advertised
"you should feel it in the camera" is dead code. Fix: apply the shake after
`player.update` (or add an offset the camera sync keeps).

## Still open from round 2

| # | Severity | Status on this build |
|---|---|---|
| N1 Walking mirrored in X | **BLOCKER** | **Still broken.** 6 yaws, dot(view, movement): +1.00 at 0°/180°, 0.00 at 45°/135°, **−1.00 at 90°/270°**; `js/entities/player.js:93-94` is still the transposed transform. |
| N3 Green room cannot buy | MAJOR | Still broken (row 3 above). |
| N4 `untouched` unwinnable | MINOR | Still broken, now traceable to the missing `quest.id` (row 4). |
| N5 Request wipes the cast | MINOR | Still broken (row 4). |
| N6 No FINAL RANK on death | MINOR | Still broken (row 5). |
| N7 SALVAGE RIGHTS | MINOR | Still broken: `startingTier` 3 gives tier 3 **and damage 11**, exactly the tier-0 starter (`js/state.js:77`, `:93` — nothing scales the starter by tier, so the upgrade only *raises* the bar for box auto-equip at `js/systems/loot.js:117`). |

**Round-3 counts:** checks 1, 2 and 7 pass outright; 4, 5 and 6 pass in part
(6's hit-stop is clean, its shake is R3-1); 3 still fails. Six round-2 findings are
still open on the new code (N1, N3, N4, N5, N6, N7) and one is new (R3-1, MINOR).
Nothing was invented and nothing in the game's source was modified.

---

# ROUND 4 — fix verification + the N1-class sweep

Follow-up pass on the seven fixes, 02:20–03:05 EST. Build: `js/entities/player.js`
01:48 (`dirX = wx*cos + wz*sin`), `js/ui/screens.js` 01:48 (`[data-buy-up]` resolved
first), `js/systems/director.js` 01:49 (`id: picked.id`, no rival reset in
`questComplete`/`questFail`), `js/state.js` 01:48 (starter scales by `startingTier`),
`js/main.js` 01:51 (shake after `player.update`). Only this file was written. Console: **0 messages**.

## The seven fixes

| Fix | Verdict | Evidence |
|---|---|---|
| N1 movement | **PASS** | 40 samples (W/S/A/D/W+D/A+W/S+D/A+S × yaw 0°, ±90°, 180°, 135°): min dot = **1.000**. W · camera-view = 1.00 and D · camera-right = 1.00 at every yaw, cross-terms 0.00; at yaw 0 D moves (+1.14, 0) = +x. Mouse look is not inverted either: +200 px → yaw −0.440, view moves along camera right (+0.43) at 4 yaws; mouse down → pitch −0.44, view y −0.43. |
| N3 green room | **PASS** | Real clicks: 5332 → 5152 (CONDITIONING, pip 1/4, next cost 340) → 4952 (SALVAGE RIGHTS, pip 1/3), toast “UPGRADED”, `localStorage` updated, pips still 1,0,1,0,0,0 after a reload. At cap all six read `MAX`/disabled and clicking all six leaves Fame unchanged; at 100 Fame all six are `cant`/disabled and clicking changes neither Fame nor `unlocks`. |
| N4 `untouched` | **PASS** | Offered quests now carry `quest.id === 'untouched'`; progress +1.48 over the sample window, completes at 22 s (+85 credits, `questDone` +1); a real 9-damage hit clears the quest with **no** payout. |
| N5 cast wipe | **PASS** | Rivals 40 → **40** through a completion and **40** through a failure; chip stays real (#40/40 → #38/38 as rivals die). |
| N6 FINAL RANK | **PASS** (one gap, N9) | Death: `#31 FINAL RANK` + leaderboard block; after PETITION, second death: `#33 FINAL RANK`. ABANDON shows the label but `—` (see N9). |
| N7 SALVAGE RIGHTS | **PASS** | Tier 0/1/2/3 → damage **11 / 16 / 21 / 26**, reach 3.00 / 3.12 / 3.24 / 3.36, “Bare / Taped / Brass Wrapped / Corporate Brass Knuckles”. Tier 1 was bought in the UI and survived a reload; CONDITIONING that run gave maxHp 120. |
| R3-1 collapse shake | **PASS** | Mid-collapse spread over 8 frames: x 0.0122, y 0.0183, rot.z 0.0146; idle 0.0000; **0.0000** after descending (shake stops with the collapse). |

## The yaw sweep (the N1 class)

| # | Site | Verdict | Evidence |
|---|---|---|---|
| 1 | Strafing A/D | **PASS** | Same 40-sample matrix as above: D = camera right, A = −right, perpendicular to the view (cross-term 0.00) at 0°, ±90°, 180°, 135°; diagonals 1.000. |
| 2 | Dodge roll | **PASS** | 20 samples (W / D / A / no input × 5 yaws): roll fires every time, `rollDir` dot expected = **1.00** and the actual displacement dot = **1.00** — rolls along the pressed direction at every yaw, and along the facing when nothing is pressed. |
| 3 | Damage indicator | **PASS** | 16 hits (front/right/behind/left × yaw 0°, ±90°, 180°), read from the DOM: rotate **0° / +90° / 180° / −90°** every time, max error **0.0°** against the true attacker bearing. Screenshot with an attacker on the right at yaw 0 shows the red arc on the **right** of the screen. |
| 4 | Waypoint arrow | **PASS** | Facing the stairs: x 640 of 1280, class `on direct`; stairs to the right: x **1216** (right edge); behind: x 640, y **600** (bottom edge); to the left: x **64** (left edge). Distance text 9 m = real 9 m at all four headings. |
| 5 | Spell projectiles | **PASS** | 5 yaws: projectile direction · camera view = **1.00**; the mob 5 m ahead (0° off) took 15–33 damage, the decoy 4 m directly behind took **0**; a real RMB click spawns exactly 1 projectile. |
| 6 | Melee | **PASS** | 5 yaws: the mob 1.6 m ahead (0° off) was always hit and the mob 2 m directly behind was **never** hit; a real LMB click landed 11 damage. |
| 7 | Knockback | **PASS** | 5 yaws: knock vector · away = **1.00** (2.58–3.87 m/s) and the staggered drift · away = **1.00** (0.14–0.21 m) — the mob is pushed away, not into you. |

## N9. NEW BUG (MINOR) — ABANDON has no rank, so its FINAL RANK reads “—” and the leaderboard vanishes

**Steps:** start a run, kill a few mobs, Escape → ABANDON RUN.
**Actual:** the fourth stat reads **`— FINAL RANK`** and the “STILL BREATHING” block is
missing, although 40 rivals are alive and `director.rank()` returns 17–19 at that
moment. **Twice, identically.** The abandon summary in `js/main.js:833-849` builds
`{petitionCost, cause, floor, kills, hype, fame, reel}` — no `rank`, no `rivals`,
unlike `director.onPlayerDeath` (`js/systems/director.js:903-928`), which supplies
both. Fix: add `rank: director.rank(), rivals: director.topRivals(5)` to that object.

**Round-4 counts:** the seven fixes all verify (one gap, N9); the seven sweep sites all
**PASS** at yaw 0, ±π/2, π and one diagonal; one new MINOR (N9). Nothing in the game's
source was modified.
