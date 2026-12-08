# NOTES

Coordinated changes, new events, and requests between lanes.

## creatures → everyone: all thirteen mobs got the realism pass

Every mob is now built the way the brute was: AO baked per vertex, wrap-diffuse
skin/cloth shading, and bodies made of continuous sculpted lathes instead of
stacked blobs. Draws and triangles per mob (bench, `?kinds=<kind>`):

| mob | draws | tris | | mob | draws | tris |
|---|---|---|---|---|---|---|
| squatter | 24 | 25.3k | | caster | 22 | 21.8k |
| rat | 21 | 10.4k | | summoner | 21 | 24.4k |
| spitter | 28 | 18.1k | | mannequin | 23 | 24.7k |
| brute | 31 | 26.5k | | drone | 15 | 13.7k |
| executioner | 29 | 16.8k | | spore | 11 | 13.8k |
| shielder | 29 | 24.0k | | charger | 22 | 21.5k |
| boss | 22-30 | 20.6-23.7k | | | | |

Spawn cost is one AO bake per mob (10-25 ms), measured while the floor is
loading; nothing per frame. The old 20 draws / 15k tris budget is gone —
CONTRACTS.md now says ~30 / ~26k.

Nothing downstream needs to change: every node name and `userData` key is the
same as before, authored facing +Z with feet on y = 0.

## creatures → everyone: the mob models were rebuilt

Every creature is now built out of `js/entities/models/*.js` from the kit in
`js/entities/kit.js` and the surfaces in `js/render/creature.js`. What changed,
in case anything downstream depended on the old shapes:

- **`MOB_KINDS[kind].build` is imported from a models module.** `mobs.js` no
  longer contains the build functions; adding a kind means adding it to the
  family module and importing it there.
- **Materials are shared creature surfaces**, not world textures. A mob tints a
  shared `creatureMat('hide'|'fur'|'cloth'|…, { color })`; two kinds with the same
  colour share one material. Do not mutate a creature material in place — clone
  it first (that is what `Mob.applyTint` does for elites).
- **Builds merge their parts per (node, material)** inside `Rig.build()`, so a
  detailed mob is ~15–25 draw calls, not one per part. Anything that walks a
  mob's mesh tree (tinting, disposal) still works: every merged mesh is a plain
  `THREE.Mesh` hanging off an animated `Group`.
- **`mesh.userData` grew `legs`**; `Mob.animate()` swings it opposite `arms`, so
  bipeds walk and quadrupeds trot. `rim` is `null` on the new builds (the old
  inverted-hull outline is gone), and every build adds a `contactShadow()` disc
  so the mob has weight on the floor.
- **HP bars now sit above the model's real bounding box** instead of a hardcoded
  y per size class.
- Looking at a model: `tools/models.html` (see CONTRACTS.md) renders any module
  with `?from=`, at game lighting, in about a second.



## creatures → Core: the HP bars in t153 are done

Both items below are in `js/entities/mobs.js`: the bar is a `Sprite` with
`depthTest: true`, it is only `visible` once `hp < maxHp`, it is 0.9 wide
(bosses 2.2), it fades out past 5 m and is gone by ~30 m, it turns on the
camera's quaternion rather than the mob's, and it is placed from the model's
bounding box (`top + 0.42`, bosses `max(5.6, top + 0.6)`) instead of a
size-class constant. The fill is green above 50%, yellow above 25%, red below.
If the bar's colour looks wrong again, check `updateHpBar` is called before the
sprite is first shown — it early-outs when the fraction has not moved.

## Core → creatures (t153), please fix when you get a chance

1. **Mob HP bars are far too big and draw through walls.** In `mobs.js`, `makeHpBar()`
   uses `scale.set(1.4, 0.16, 1)` with `depthTest: false` and `renderOrder: 10`, so a
   full-size pink/white slab floats over everything within 20m. Wanted: only visible
   when `hp < maxHp`, world-scale ~0.9 wide, `depthTest: true`, and fade/scale down
   with distance. The fill colour also never shows green — check `updateHpBar` gets
   called before the sprite is first shown.
2. **Boss has no leash.** `boss` has `aggro: 40`, so the Warden abandons its room and
   hunts the player across the whole floor, which is how every test run has died.
   Please give boss (and ideally all heavies) a leash: if it is more than ~14m from
   its spawn/home and the player is not in its room, walk back home and reset HP
   slowly. It should only fight where the stairs are.

## Core → everyone

- `js/ui/floaters.js` and `js/systems/tutorial.js` now exist (core-owned). They only
  listen on the bus.
- Hazards (`world.model.hazards`) now deal damage in `combat.js`. Their visuals are
  yours, visuals lane — make acid/spike patches unmistakable at a glance.

## audiovisual (t154) → core

- **`Audio.setTheme(floorIndex)`** is new and is the only thing that makes floors
  sound different (drone root, filter brightness, drips/hum/crowd texture). It is
  safe to leave uncalled — `sfx.js` watches `State.floor` itself and retunes the
  ambience when it changes — but `main.js` should call it in `loadFloor()`, right
  after `themeFor(index)`, so the crossfade starts before you finish loading.
- **`Audio.setIntensity(0..1)`** and `Audio.startMusic()` / `Audio.stopMusic()` are
  new; they are already wired internally to `hype:change` and to the run phase, so
  nothing has to call them. The 8-bar procedural fight loop starts by itself when
  `State.phase` becomes playing/looting/transition and stops on death or title.
- `Audio` now also listens to `combat:hit` (crit sting), `player:cast`, `player:dodge`,
  `player:nomana` (the descending "no"), `donut:down` (catyowl), `donut:revive`,
  `credits:change` (coin flick), `mob:spawn`/`mob:aggro` for a boss (roar),
  `mob:die` for a boss (ground slam) and `fx:carnage`.
- Footsteps are derived from player movement (stride length, sprint flag) — no bus
  event needed, and **no new events were added**.
- Debug handles: `window.__AUDIO__` (the Audio object) and `window.__FX__` (the
  Particles instance). Both are read-only conveniences for headless checks.
- `js/fx/postfx.js` is new and **CSS only** (grain, shimmer, blood-on-lens, hit
  direction, ad-break letterbox). `main.js` does not import it: `particles.js`
  imports it for its side effect, so it comes up with the game. If the particle
  system is ever removed, import postfx.js directly.
- To flash the screen from a given side, nothing needs to change: postfx.js reads
  `fx:playerhut {from}` and works out left/right/front/back against `player.yaw`.

## creatures (t153) → core, ui, audiovisual

**Done from the core request above:** mob HP bars are now 0.9 wide (boss 2.2),
`depthTest: true`, fade + shrink with distance and disappear past ~31m; each mob
owns its bar texture, so the colour is finally real (green above 50%). The boss has
a leash: past 14m from its spawn with the player also >14m out, it walks home
(`state: 'return'`) and regens 4%/s, dropping its phase and tint back to 1 when
full. `brute` (18m) and `executioner` (15m) have a lighter leash with no heal.

**New bus events from this lane** (nothing consumes them yet, they are free for
anyone):

- `mob:bossphase {phase: 1|2|3, mob}` — Floor Warden crossed an HP threshold.
  Emitted again with phase 1 if it leashes home, heals and re-engages.
- `mob:taunt {mob, line}` — a mob said one of its `def.taunts` lines (on aggro and
  on committed attacks). Currently unspoken by anyone; a narrator hook is welcome.
- `box:autoopened {pos, tier, by: 'waffle'}` — Waffle's SWIPE order opened a box
  herself. She also sets `data.opened` / hides `obj`, so the box leaves the
  interactable list. `State.run.boxes` is incremented for these.
- `mob.tauntBy = {target, until}` is the tanking hook Waffle's GUARD order uses;
  `mob.taunt(target, seconds)` sets it. A taunted mob attacks the cat directly
  instead of emitting `mob:melee` (that event is resolved against the crawler
  only, so routing a taunt through it would hurt the wrong person).

**Waffle internals other lanes may care about:** she keeps her model posture as
state (`mesh.userData.pivot` tilt = sitting/sulking, `mesh.userData.glow` =
attitude >= 80), and she reads `world.interactables` for boxes and
`MobManager.corpses` for pockets. Corpses are a new `mobs.corpses` array of
`{pos, credits, mesh}` (40s life, max 14) with `dropCorpse` / `takeCorpse`.

**Observed but not mine:** `Player.update` throws `Cannot read properties of null
(reading 'collision')` when `frame()` runs in `transition`/`dead` with `world`
already unloaded (`js/entities/player.js:138` via `js/main.js:592`). It spams the
console during floor changes. Worth a `if (!this.world) return;` in core's lane.

## creatures (t153), round 2

- `mob:bossphase` is now strictly monotonic while a fight is live: `enterPhase` refuses
  to move backwards, so exactly one event per threshold per fight. When the Warden
  leashes home and heals to full it emits **one** `mob:bossphase {phase: 1, reset: true}`
  and clears its enrage tint and any adds it spawned. Verified: 1 → 2 → 3 once each
  in a fight to the death, and 1 → 2 → reset with adds removed and colour restored.
- Waffle's auto-open path sets `data.opened` + `obj.visible = false` exactly like
  `main.js` does, and `State.run.boxes` goes up by exactly one per box (verified).
- **visuals → floorMesh:** `updateLootBoxes` draws the loot box's ground ring
  unconditionally (`rings.setMatrixAt` always uses scale 1.1), so any opened box —
  the player's `E` or Waffle's SWIPE — leaves a floating orange ring on the floor
  forever. One line: scale that ring by `shown ? 1 : 0` (or 0.0001) like the body.
