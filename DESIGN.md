# DUNGEON BAIT

> An AI capability experiment, not a product: built in one unattended sitting from a
> single loose prompt, for fun. Not commercial, not supported. See `README.md`.

A first-person, real-time dungeon crawl that is also a televised bloodsport.
WebGL / three.js. Plain ES modules, no build step, works offline.

**Dungeon Crawler Carl inspired, not Dungeon Crawler Carl.** All names, characters
and lore here are original. Tone: the source material's — gleeful, profane,
corporate-dystopian game-show cruelty, one talking cat.

---

## PREMISE

Gravex Interstellar bought Earth in a hostile takeover. They strip-mined the crust
and turned the leftovers into a nine-floor reality show called **THE CRAWL**.
You were in your apartment when the stairwell opened. You are now a crawler, and
400 billion viewers are watching you not die.

## THE PITCH (what makes this not a generic dungeon crawler)

### 1. The Hype Economy — the audience is a mechanic, not a theme
Everything you do has a **watchability** value. Killing a mob with a mop: +4.
Killing it while it charges you: +15. Taunting at full health with a boss on
screen: +40. Hype fills a meter; higher hype tiers pay out Sponsor Gifts.

But hype is also a **threat dial**: the AI Director reads your hype and escalates.
Big hype pulls extra spawns, elites, and **AD BREAKS** (the floor seals, a wave
spawns, the AI cuts to commercial). Conversely, hype **decays** while you play
safe — and if it drains below "TUNE IN", the Director sends the **CLEANUP CREW**:
a squad of auditors that repossess your unbanked loot.

So the run is a push-pull: play boring and starve, or put on a show and drown.

### 2. Duchess Waffle — the Boss Cat
A tortoiseshell Persian and former cat-show champion, now sapient, insufferable,
and combat-capable. She has:

- her own HP, level and loot, and **nine lives** (she does not stay dead, she
  gets *expensive* — each resurrection raises her Treat demand)
- an **ATTITUDE** axis: low attitude = she sulks and refuses orders; high = she
  gains a damage aura. Playing safe for too long makes her bored, and boredom
  costs attitude. Feeding her Treats buys it back.
- three orders: **HUNT** (attack nearest), **GUARD** (tank, taunt mobs off you),
  **SWIPE** (loot a crate from across the room, and possibly a mob's pockets)

### 3. Sponsor Contracts — cursed boons with teeth
Merch altars on every floor offer one contract at a time. Real tradeoffs, plainly
stated, no hidden gotchas:

- `MEGAFLAB COLA` — +30 max HP, −20% sprint, and your burps pull aggro.
- `PRECISION FLOORING` — +40% melee damage, but stepping off the tile you started
  the swing on cancels the hit.
- `LIVE LOVE LAUGH` — mobs drop extra loot, but every drop is broadcast, so hype
  decays twice as fast.

One contract per run per floor. Signing is a real decision, and the AI will read
your contract out loud to the audience.

### 4. Sell-Out Boxes
Loot boxes are a roulette with a devil's bargain: open a **Bronze** box normally,
or **SELL OUT** and take a **Silver**-tier item that is branded — better stats,
plus one stat the brand owns and nerfs. The AI announces the sponsor. Free loot
never is.

### 4b. Floor anomalies
Every floor from the third down rolls one or two rule changes, announced at the top
of the floor like a sponsor read: `LIGHTS OUT` (the floor runs on emergency power),
`FRENZY NIGHT` (everything is faster and pays more), `BLOOD MONEY` (double credits,
25% more damage taken), `CROWD FAVOURITE` (hype decays slower), `DEAD AIR` (hype
decays twice as fast), `PROCESSOR HEAT` (slow mana, 40% more spell damage),
`SURPLUS` (every box is a tier better), `SPONSOR NIGHT` (a gift at every hype tier),
`NO VACANCY` (three extra residents, already awake). Floor 1 is always clean.

### 5. The Collapse Clock
Every floor has a countdown. When it hits zero the floor starts **physically
being eaten** from the edges inward: tiles fall away into the void, corridors
collapse, mobs panic and flee. Staying in the dark is a slow death. The stairs are
not optional.

### 6. The AI Argues Back
The System AI narrates constantly — cruel, chatty, pop-culture-literate, and it
knows your HP, your cowardice, and your kill count. You can **PETITION** it with
Fame to change one rule (reroll a contract, unseal a door, beg for a heal). It
may say yes. It may say yes in a way you regret.

### 7. Carnage Meter
Messy kills produce splatter. Splatter charges **CARNAGE**; a full Carnage bar
unleashes a shockwave that paints the room and stuns everything in it. The
audience loves it. The audience loving it raises hype. You see the loop.

---

## STRUCTURE

Nine floors, each with a theme and a mob table. Find the stairwell, survive the
boss guarding it, descend. Between floors: a **Bodega** — an NPC shop for gear,
Treats, and heals, paid in Gravex Credits (₲).

Death is not the end of the *show*: your run ends, you get a **HIGHLIGHT REEL**
of your three worst decisions, and you bank **FAME** for permanent unlocks
(starting gear tiers, an extra life for Waffle, unlocked classes).

## CONTROLS

```
WASD       move                 Mouse     look (click to capture)
Shift      sprint (stamina)     Space     dodge roll (i-frames)
LMB        attack (equipped)    RMB       cast (spell)
E          interact / open      B         open box
Q          cycle Waffle order   T         feed a Treat
G          WORK THE CROWD       Tab       map
1-4        quick items/spells   Esc       pause
```

## ART DIRECTION

Low-poly, high-contrast, neon-on-grime. Fog. Emissive accents with bloom. Chunked
tile geometry (4m grid, 4m walls) so floors read as a dungeon built by a
contractor who hates you. Procedural canvas textures only — no binary assets.

## TECH

- three.js r170 vendored in `vendor/` (importmap, no npm, no bundler)
- ES modules, one module per concern, wired in `js/main.js`
- All tunables in `js/core/config.js`
- Tests: node + Playwright in `tests/`, headless smoke test must pass
