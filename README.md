# DUNGEON BAIT

> ### ⚠️ This is an AI experiment, not a product.
>
> This repo is somebody **messing around with AI for fun** and seeing what a coding
> model can actually produce. It was built in a single sitting: one fairly loose
> prompt, then ~6 hours of the agent running unattended, directing several DeepSeek
> sub-agents and QA passes at its own discretion. There was no design document at the
> start, no producer, no playtesting by a human until after it was finished.
>
> - **Not commercial.** Nothing here is for sale, licensed for commercial use, or
>   intended to be. It is a toy that demonstrates what happened when a model was
>   pointed at "make a game" and left alone.
> - **Not supported.** No roadmap, no issue triage, no guarantees it runs on your
>   machine. It worked on the one machine it was built on.
> - **Not a serious game.** It is a proof-of-capability, and a surprisingly complete
>   one, but it is a curiosity first and a game second.
> - **An homage, unaffiliated.** Dungeon Crawler Carl *inspired*; every name,
>   character and faction in here is original. No connection to the author,
>   publisher, or rights holders of anything it nods at.
>
> MIT licensed, so if the experiment is useful to you, take it. Just don't read this
> as an endorsement of anything, including of itself.

---

A first-person dungeon crawler that is also a televised bloodsport.

Nine floors, one cat, four hundred billion viewers. Gravex Interstellar bought the
planet, strip-mined the crust, and turned the leftovers into a nine-floor reality
show. You were in your apartment when the stairwell opened. You are now a crawler,
and the rating is your problem.

Runs in the browser. No install, no build step, no network. three.js is vendored.

---

## PLAY IT

```
Mac:      double-click Play.command
Windows:  double-click Play.bat
Linux:    ./Play.command
```

That starts a tiny local web server and opens the game. Keep the window open while
you play. Do **not** open `index.html` directly — browsers block ES modules loaded
from `file://`.

If you already have a web server:

```bash
node tools/serve.mjs 8123     # or: python3 -m http.server 8123
# then open http://127.0.0.1:8123/
```

Chrome, Edge or Firefox, on a machine with a GPU. Click the game once to capture the
mouse.

## CONTROLS

```
W A S D     move                        Mouse    look
Shift       sprint (stamina)            Space    dodge roll — brief invulnerability
LMB         swing what you are holding  RMB      cast a spell (mana)
E           open box / sign contract / descend
Q           cycle Waffle's order (HUNT · GUARD · SWIPE)
T           feed Waffle a Treat         G        WORK THE CROWD
F           unleash CARNAGE (when full)  Tab      map
Esc         pause / settings
```

## HOW THE RUN WORKS

Each floor is generated fresh from a seed. Find the stairwell before the collapse
clock runs out, kill the Floor Warden guarding it, then descend. The landing has a
bodega: a vendor, in a dungeon, because the show needs a merchandise segment.

Dying ends the run. You keep **Fame**, which accrues into permanent records. Once per
run you may **PETITION THE AI** with banked Fame to be revived where you fell — it
costs 250 and it will remember.

Clear floor nine and the season is over.

Between seasons you spend banked Fame in **THE GREEN ROOM**: permanent upgrades —
more health, an extra life for the cat, a better starting weapon, a box reroll.

## THE FOUR THINGS THAT MAKE IT NOT JUST ANOTHER DUNGEON CRAWLER

### 1. The audience is a mechanic
Everything you do has a *watchability* value. Hype fills a meter, pays out sponsor
gifts, and raises your viewer count. It also tells the AI Director to make your floor
worse: extra spawns, elites, and **commercial breaks**, where the floor seals and a
wave arrives.

Hype **decays** while you play safe. Let it drain and the Director sends the **Asset
Recovery** team to repossess your loot. Stand still for too long and something is
sent to find you, because nobody watches a person standing still.

There is no comfortable middle. There is only how you want to be remembered.

### 2. Duchess Waffle
A tortoiseshell Persian, a former cat-show champion, and — since the biscuit — a
sapient, insufferable combat asset. She has her own health, her own level, her own
loot, **nine lives**, and an attitude score. Keep her happy and she hits harder; let
her get bored and she sulks and refuses orders. Every resurrection costs more Treats
than the last.

Orders: **HUNT** (kill the nearest thing), **GUARD** (stand between it and you),
**SWIPE** (steal from boxes and corpses).

### 3. Sponsor contracts and sell-out boxes
Merch altars offer one contract per floor. Real tradeoffs, plainly stated:
`+30 max HP, −20% sprint, and your burps pull aggro.` Sign it and the AI reads it out
loud to the audience.

Loot boxes let you open the tier you found, or **SELL OUT** for one tier higher — a
branded item with better stats and one stat the brand owns and nerfs. Free loot never
is.

### 3b. Floor anomalies
Deeper floors roll one or two rule changes, announced like a sponsor slot:
`LIGHTS OUT`, `FRENZY NIGHT`, `BLOOD MONEY`, `CROWD FAVOURITE`, `DEAD AIR`,
`PROCESSOR HEAT`, `SURPLUS`, `SPONSOR NIGHT`, `NO VACANCY`. Floor 1 is always
clean — you learn the rules before the show bends them.

### 3c. The audience makes requests
Every so often a **REQUEST** appears: kill three things in fifty seconds, take no
damage for twenty-two, work the crowd three times, open two boxes. Deliver and the
audience pays in credits, hype or a box. Ignore it and they get bored, loudly.

### 3d. You are ranked
Forty other crawlers are on the leaderboard with you and their numbers climb while
you play. The HUD shows your rank; the death screen shows who outlived you. Nobody
wins the season by being safe.

### 4. The floor gets taken back
The collapse clock is real. When it hits zero the dungeon starts physically eating
itself from the outside in: tiles drop into the void, corridors vanish, and the
darkness does steady damage. The stairs stop being optional.

---

## PROJECT LAYOUT

```
index.html            single page, importmap, no bundler
css/style.css         the broadcast HUD skin
js/main.js            bootstrap, main loop, state machine, wiring
js/core/              config (all tunables), seeded rng, event bus, meta save
js/state.js           the one mutable run state + mutators
js/world/             floorgen (layouts), themes, collision, floorMesh (geometry)
js/render/materials.js world surface textures (no image files anywhere)
js/render/creature.js  creature surfaces: fur/hide/scales/cloth/steel/brass/… with
                       generated normal + roughness maps and a small env map
js/entities/kit.js     creature geometry kit (Rig merge, primitives, eyes, hands)
js/entities/models/    one module per family of creature builds
js/entities/          player, mobs (+boss), donut (the cat)
js/systems/           combat, director (hype/AI), loot, input, tutorial
js/ui/                hud, narrator, screens, lootbox, bodega, floaters
js/audio/sfx.js       fully procedural WebAudio — no audio files
js/fx/particles.js    blood, sparks, dust
vendor/three/         three.js r170, MIT
tools/serve.mjs       tiny static server
tools/shot.sh         screenshot the running game (dev)
tools/models.html     model studio: turntable bench for creatures, game lighting
tools/model-shot.sh   screenshot a creature build (or an unwired models/*.js)
tools/mob-shot.sh     spawn a row of mobs in-game and screenshot them
```

Everything is ES modules. Change a number in `js/core/config.js` and reload.

## WHAT IS ACTUALLY IN IT

- 9 generated floors across five layout archetypes (rooms, warren, arena, grid,
  catacomb), each with its own palette, textures, props, ceiling, lighting and mob table
- 13 mob kinds including elites with three modifiers, a three-phase Floor Warden with
  a leash, and a companion cat with her own AI, attitude and nine lives
- Hype economy, sponsor gifts, commercial breaks, cleanup crews, audience requests,
  floor anomalies, a rival leaderboard, contracts, sell-out boxes, box rerolls
- Melee, spells, dodge with i-frames, hazard damage, hit-stop, damage numbers,
  directional damage indicators, procedural audio, particles, decals that persist
- Bodega shop between floors, meta progression through Fame in the Green Room,
  death highlight reels, and a one-time petition to the AI
- All textures, audio and geometry generated at runtime. No binary assets at all.

## KNOWN LIMITATIONS

- Desktop only: pointer lock is the camera. No touch controls.
- The browser's tab throttling slows the game clock (dt is clamped), so a background
  tab advances more slowly than wall time.
- Balance is tuned for a first-time player; an expert with perfect aim will out-trade
  early mobs comfortably.

## DESIGN DOC

`DESIGN.md` has the full pitch. `CONTRACTS.md` has the module/event contracts that
keep the parts independent.

## LICENCE / CREDITS

MIT — see `LICENSE`. Do what you like with it.

three.js is MIT (see `vendor/three/LICENSE`). Everything else — code, textures,
sounds — is generated in the browser at runtime; there are no binary assets in
this repository.

Dungeon Crawler Carl *inspired*. All names, characters, factions and lore here are
original: this is **DUNGEON BAIT**, and the cat is **DUCHESS WAFFLE**. No affiliation
with, or endorsement by, anyone connected to the works it takes its tone from.

Built with [pi](https://github.com/earendil-works/pi-coding-agent) and DeepSeek
sub-agents. The honest account of how is in `NOTES.md`, `CONTRACTS.md` and
`BUGS.md` — including the bugs it found in itself.
