# CONTRACTS — read before editing anything

The game boots. It must keep booting. Every lane owns a set of files and **must
not edit files it does not own**. If you need a change in someone else's file,
emit an event or put a note in `NOTES.md`.

## Running it

```bash
cd ~/dev/games/dungeon-bait
python3 -m http.server 8123 --bind 127.0.0.1 &   # once, if not already up
tools/shot.sh /tmp/mine.png 1500 start           # screenshot after starting a run
```

`tools/shot.sh` prints console errors. Zero uncaught errors is the bar.

Two more benches, both for looking at creatures rather than floors:

```bash
tools/model-shot.sh /tmp/m.png "kinds=squatter,rat&az=25&dist=2.4&y=0.9"   # model studio
tools/model-shot.sh /tmp/m.png "from=js/entities/models/heavy.js&kinds=brute"
tools/mob-shot.sh   /tmp/g.png "squatter,rat,brute" 5.5                     # in-game, HUD off
```

`tools/models.html` is the studio: a turntable with the game's lighting rig.
`?from=<module>` renders the builds in an unmerged module before it is wired
into the game, `?tex=<kind>` shows a creature material's three maps full-bleed,
and the console line `MODELS n | draws X | tris Y` is the per-mob cost check.

## Module boundaries

| path | owner | job |
|---|---|---|
| `js/core/*` | core | config, rng, event bus, save |
| `js/state.js` | core | the one mutable run state |
| `js/main.js` | core | bootstrap, loop, state machine, wiring |
| `js/world/floorgen.js`, `themes.js`, `props.js` | worldgen | level generation, palettes, prop sets |
| `js/world/collision.js` | core | grid collision (do not change signatures) |
| `js/world/floorMesh.js`, `js/render/materials.js` | visuals | geometry, lighting, textures, interiors |
| `js/render/creature.js` | creatures | creature surface library (fur/hide/steel/… + normal maps + env map) |
| `js/entities/kit.js` | creatures | creature geometry kit (`Rig`, primitives, eyes, hands, contact shadow) |
| `js/entities/models/*.js` | creatures | the creature builds, one module per family |
| `js/entities/mobs.js`, `donut.js` | creatures | mob AI + boss, the cat |
| `js/entities/player.js`, `js/systems/combat.js` | core | movement, damage |
| `js/systems/director.js` | core | hype, escalation, commentary, achievements |
| `js/ui/*` | ui | HUD, narrator, screens, loot box, bodega, floaters, waypoint |
| `js/audio/*`, `js/fx/*`, `css/fx.css` | audiovisual | procedural sound, particles, CSS post |
| `js/systems/director.js` (hype, anomalies, quests, rivals) | core | the AI |
| `css/style.css`, `index.html` | core | layout and skin |

## Data contracts (do not break these)

### FloorModel — `generateFloor({seed, index}) -> model`

```js
{
  seed, index, theme,            // theme = object from themes.js
  width, height, tile,           // grid cells, world units per cell (4)
  grid,                          // Uint8Array(width*height): 0 void, 1 floor, 2 wall
  rooms,                         // [{x,y,w,h}] in cells
  start, stairs,                 // {x,z} WORLD coordinates
  bossSpot, altarSpot,           // {x,z} world
  boxSpots,                      // [{x,z,tier}] tier 0..4
  spawnSpots,                    // [{x,z}] world, always walkable
  props,                         // [{x,z,type,rot,seed}]
  hazards,                       // [{cx,cy,w,h,kind}] cell coords
  wallHeight, rng,
}
```

`buildFloorMesh(model) -> World` must keep returning:

```js
{
  group, model, collision, interactables, lights, playerLight,
  update(dt, cameraPos), startCollapse(), collapseStep(dt), dispose()
}
```

`interactables` entries: `{id, type:'box'|'altar'|'stairs', pos:{x,z}, y, radius, obj, data}`.

### Collision — `makeCollision(model)`

`isBlocked(x,z)`, `circleHitsSolid(x,z,r)`, `moveCircle(x,z,dx,dz,r) -> {x,z,hitX,hitZ}`,
`lineOfSight(ax,az,bx,bz)`, `findPath(ax,az,bx,bz) -> [{x,z}]|null`, `nearestWalkable(x,z,r)`.

### Mobs — `Mob({kind, pos, world, scene, floorIndex, elite})`

Public surface other code uses: `.pos` (Vector3, y=0), `.radius`, `.dead`, `.alive`,
`.def` (from `MOB_KINDS`: name, hp, speed, damage, range, xp, credits, gore, heavy,
ranged, boss), `.takeDamage(amount, {crit, source, dir})`, `.die()`, `.elite`.

`MobManager`: `.mobs` (array), `.spawn(kind, pos, opts)`, `.AliveCount`, `.clear()`,
`.update(dt, playerPos, cameraQuat)`. Adding new kinds = add to `MOB_KINDS`. New kinds
must have `name, hp, speed, damage, radius, xp, credits, range, attackCd, windup,
aggro, gore, build, skin, cloth`.

### State — `js/state.js`

```js
State = { phase, seed, rng, floor, floorTime, floorLimit, collapsing, collapseT,
  run: {kills, damageDealt, damageTaken, boxes, perfectDodges, taunts, fame, startAt},
  player: {hp,maxHp,shield,maxShield,mana,maxMana,stamina,maxStamina,level,xp,xpNext,
           credits,hype,hypeTier,hypeGrace,carnage,maxCarnage,weapon,spell,dead},
  donut: {hp,maxHp,level,xp,lives,treats,attitude,mode,alive,downs,pos},
  contract, inventory, flags }
```
Mutators: `addHype(n, reason)`, `addCarnage(n)`, `damagePlayer(n, source)`,
`healPlayer(n)`, `addCredits(n)`, `addXp(n)`, `resetRun(seed)`.

`phase` values: `title | playing | paused | looting | transition | dead`.

### Events on the bus

Emit/consume only these names (add new ones freely — just document them here):

```
game / run     run:over {cause,floor,kills,hype,fame,reel}
floor          floor:enter, floor:collapse
player         player:damage {amount,source,hp}, player:heal {amount},
               player:die {source}, player:melee {origin,dir,range,arc,damage,weapon},
               player:cast {origin,dir,spell}, player:dodge, player:levelup {level},
               player:xp, player:nomana
combat         combat:hit {mob,damage,crit,source,pos}, combat:dodged {mob,perfect}
mobs           mob:spawn {mob}, mob:die {mob,pos,credits,source,crit,gore,boss,elite,dir},
               mob:aggro, mob:melee {mob,damage}, mob:shoot {mob,target,def}
audience       hype:change {hype,delta,reason}, hype:tier {tier,prev,hype}
loot           box:opened {item,sellOut}, contract:signed {contract}, weapon:broken
companion      donut:down, donut:revive
ui             ui:hitmarker {crit}, sfx {name,...}
fx             fx:impact {pos,dir,gore,magic}, fx:spark {pos,color}, fx:swing {origin,dir},
               fx:playerhut {from}, fx:carnage {pos,radius}
```

Newer events added after the first pass:

```
floor:anomaly {list}          the floor's rule changes were rolled (director)
shop:buy {item,price}         somebody bought something at the bodega
box:autoopened {pos,tier,by}  Waffle opened a box on her own (SWIPE order)
achievement {id,name,desc}    a trophy was handed out
```

Narrator helpers (`js/ui/narrator.js`): `narrate`, `ai`, `playerSays`, `waffleSays`,
`toast(text,{kind,icon,sub,ttl})`, `achievement(name,desc,tier)`.

### Creature builds — `js/entities/models/<family>.js`

Each module exports build functions and a `BUILDS` map:

```js
export function buildBrute(c) { ... }              // c = { skin, cloth } from MOB_KINDS
export const BUILDS = { brute: buildBrute };
```

A build returns a `THREE.Group` with this `userData`, which `Mob.animate()`
drives (do not rename these keys):

```js
{ arms: [rightGroup, leftGroup],   // shoulder nodes, rotated on X to swing
  legs: [rightGroup, leftGroup],   // hip nodes, rotated on X to walk (optional)
  head: Group,                     // head node (optional)
  rim: null,                       // the old inverted-hull outline; unused
  /* per-kind extras the game animates, keep the ones your kind's old build set:
     orb, hover, ring, crown, chain, pivot, summonRing, summonOrb, fins, sac,
     cap, shieldGlow */ }
```

Every build is authored facing **+Z** with feet at **y = 0**, uses `Rig` nodes so
parts merge into a handful of draw calls, tints the shared `creatureMat()` textures
with `color` rather than shipping its own, and adds `contactShadow()` so the mob
has weight on the floor. Budget: under ~30 draw calls and ~26k triangles (one draw
per animated node per material; the old 20/15k target was set before limbs were
built from real anatomy).

Anatomy helpers, so limbs stop being capsules (`js/entities/kit.js`):

```js
limb({ len, rTop, rMid, rBot, belly, seg })   // -> geometry, y 0 down to -len:
//   swells at the muscle belly and pinches at both joints. Use for upper arm,
//   forearm, thigh, shin. Pair it with a sphere at each joint.
foot(rig, node, mat, { pos, rot, scale, len, w, toes, clawMat, clawLen, toeR, bare })
//   heel + instep + ball + tapered toes (+ claws). Sole on y = 0 of the node.
hand(rig, node, mat, { pos, rot, scale, spread, curl, digits, len, r, thumb, claws })
//   palm + knuckle bar + 3-segment fingers with knuckles + a thumb set low across
//   the palm. rot: [Math.PI / 2 - 0.2, 0, 0] hangs it fingers-down.
```

The reference build is `js/entities/models/scavenger.js` (squatter + rat): limb
profiles, four-fingered hands with claws, four-toed feet. The bar for a new build
is that at 2 m you can count the fingers and toes.

Two optional upgrades, both off by default so un-tuned builds are unaffected:

```js
rig.build({ ao: true, aoRadius: 0.12 })
//  Bakes per-vertex ambient occlusion into a `color` attribute (crevices, armpits,
//  between fingers darken; bulges stay). Costs ~10-13 ms once, at spawn, and
//  nothing per frame. Writes the colour onto a CLONE of each material, so the
//  shared creatureMat() cache is never mutated.

creatureMat('hide', { ..., subsurface: { strength: 0.6, color: 0xff6a3c, thickness: 0.35 } })
//  Wrap-diffuse + a warm terminator tint + back-light translucency, patched into
//  MeshStandardMaterial via onBeforeCompile. No textures, no per-frame JS.
//  `strength: 0` is plain skin. Keep it subtle on large masses or the form washes out.
```

The sculpted-lathe pattern is now how every mob is built, so it is the default,
not an option:

```js
rig.part(node, sculpt(lathe(resample(PROFILE, 0.02), 24), ANATOMY), mat, {});
//   one profile from joint to joint, resampled so the verges have something to
//   push, then displaced along its own normals. ANATOMY is fields(muscle(...),
//   bump(...)) — negative amps are the hollows that make a sternum, an elbow
//   crease, a navel, a mould seam. Sculpt on INDEXED geometry: rig.part()
//   un-indexes its copy and there is nothing left to weld.
```

Two refinements worth copying from the models that made them:

- `boneLimb` in `guard.js` authors the profile in **bone space** (y 0 at the
  proximal joint, −1 at the distal) and stretches it to the joint distance, so
  one profile survives a limb bending or changing length without the muscle
  sliding down it.
- Cloth (robes, sleeves) is *not* muscle: it wants a chain of narrow alternating
  ridge/hollow folds dying out at their own heights, plus a couple of broad
  drape pulls, and the belt squeezing the folds flat underneath it. See
  `arcane.js`; `heavy.js`'s executioner is the short version.

`js/entities/models/heavy.js` (the brute) is still the smallest complete
reference for the anatomy side of this.

## Rules

1. **Never** import something a lane does not own without it existing already.
2. Keep the game playable at 60fps on an M1 laptop. Instanced meshes for anything
   repeated. No per-frame allocations in hot loops if avoidable.
3. ES modules, no build step, no npm, no external assets, no network requests.
4. Text/content style: dry, cruel, funny, corporate-dystopian. Original names only —
   never use names from the source novels (no "Carl", "Princess Donut", "Borant",
   "Mordecai"). The cat is **DUCHESS WAFFLE**. The company is **GRAVEX**.

## Gotchas learned the hard way

- **Movement vectors**: camera forward = `(-sin(yaw), -cos(yaw))`, camera right =
  `(cos(yaw), -sin(yaw))`. A transform that is correct at yaw 0 can still be mirrored
  at yaw ±π/2. Test input mapping at 0, ±π/2 and π, always.
- **Camera shake** must be applied AFTER `player.update()`; `syncCamera()` overwrites
  the camera every frame.
- **Widening a trunk swallows the arms.** Sculpting a torso as one lathe usually
  makes it wider than the blob stack it replaced, and a shoulder node placed
  against the old radius ends up *inside* the new silhouette — the mob then reads
  as a torso with hands. Put the shoulder outside the trunk's radius at that
  height (goblin: 0.302 against a 0.26 trunk) and give it a 0.2-0.3 rad hang.
  Check the side-on silhouette, not just the front.
- **The collision grid may be a copy** of `model.grid` (interior furniture blocks
  cells), so anything that mutates cells at runtime must mutate both.
- `State.phase` must return to `'playing'` from every overlay that suspends play.
5. Test with `tools/shot.sh` before reporting. A blank screen is a failure.
