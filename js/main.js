/* DUNGEON BAIT — bootstrap and main loop.
   Everything else is a module; this file is the wiring and the state machine. */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { CFG } from './core/config.js';
import { bus } from './core/events.js';
import { getMeta, patchMeta, recordRun } from './core/save.js';
import { State, resetRun, addHype, addCarnage, healPlayer, damagePlayer } from './state.js';

import { generateFloor } from './world/floorgen.js';
import { buildFloorMesh } from './world/floorMesh.js';
import { makeCollision } from './world/collision.js';
import { themeFor } from './world/themes.js';

import { Input } from './systems/input.js';
import { Combat } from './systems/combat.js';
import { Director } from './systems/director.js';
import { Audio } from './audio/sfx.js';

import { Player } from './entities/player.js';
import { MobManager } from './entities/mobs.js';
import { Donut } from './entities/donut.js';

import { Particles } from './fx/particles.js';
import { HUD } from './ui/hud.js';
import { Screens } from './ui/screens.js';
import { BoxUI } from './ui/lootbox.js';
import { Bodega } from './ui/bodega.js';
import { Floaters } from './ui/floaters.js';
import { Waypoint } from './ui/waypoint.js';
import { DamageIndicator } from './ui/damageindicator.js';
import { initTutorial } from './systems/tutorial.js';
import { ai, playerSays, waffleSays, narrate, toast, clearFeed } from './ui/narrator.js';

/* A visible failure is better than a black screen. */
function fatalBanner(msg) {
  let el = document.getElementById('fatal');
  if (!el) {
    el = document.createElement('div');
    el.id = 'fatal';
    document.body.appendChild(el);
  }
  el.textContent = `CRASH: ${msg} — open the console. The show goes on.`;
}
window.addEventListener('error', (e) => {
  console.error('[dungeon-bait]', e.error || e.message);
  fatalBanner(e.message || 'unknown error');
});
window.addEventListener('unhandledrejection', (e) => {
  console.error('[dungeon-bait] unhandled', e.reason);
  fatalBanner(String(e.reason?.message || e.reason || 'promise rejection'));
});

/* ---------------------------------------------------------------- renderer */

const wrap = document.getElementById('canvas-wrap');

let renderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  document.body.innerHTML = `
    <div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;
                background:#05050a;color:#e8e6e1;font-family:ui-monospace,Menlo,monospace;
                text-align:center;padding:40px;line-height:1.6">
      <div>
        <div style="letter-spacing:.4em;font-size:10px;color:#8b8b96">GRAVEX INTERSTELLAR</div>
        <h1 style="font-size:38px;margin:12px 0;letter-spacing:-.02em">NO WEBGL2</h1>
        <p style="max-width:46ch;margin:0 auto;font-size:13px;color:#c9c7c2">
          This browser could not open a WebGL2 context, so the dungeon cannot be rendered.
          Try Chrome, Edge or Firefox with hardware acceleration enabled, and make sure
          you are not running the page in a remote/software-rendered session.
        </p>
        <p style="font-size:11px;color:#5a5a64;margin-top:22px">${String(err && err.message || err)}</p>
      </div>
    </div>`;
  throw err;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.08, 220);
camera.rotation.order = 'YXZ';

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.42, 0.62, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

/* ----------------------------------------------------------------- systems */

const particles = new Particles(scene);
const mobs = new MobManager({ scene, world: null });
const player = new Player({ camera, world: null });
const combat = new Combat({ scene, world: null, mobs, player });
const donut = new Donut({ scene, world: null, mobs, player });
const director = new Director({ mobs, player, scene, world: null });
const floaters = new Floaters({ camera, host: document.getElementById('app') });
const waypoint = new Waypoint({ camera, host: document.getElementById('app') });
const damageInd = new DamageIndicator(document.getElementById('app'), player);

let world = null;
let running = false;
let timeAccum = 0;
let lastFrame = performance.now();
let rafId = 0;
let introSeen = false;
let rankT = 0;
let hitStopT = 0;

/* ------------------------------------------------------------- interactions */

function nearestInteractable(maxDist = CFG.player.interactRange) {
  if (!world) return null;
  let best = null, bestD = maxDist;
  for (const it of world.interactables) {
    if (it.type === 'box' && it.data.opened) continue;
    if (it.type === 'altar' && it.data.used) continue;
    const dx = it.pos.x - player.pos.x;
    const dz = it.pos.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d >= bestD) continue;
    // you cannot open a box through a wall
    if (!world.collision.lineOfSight(player.pos.x, player.pos.z, it.pos.x, it.pos.z)) continue;
    bestD = d; best = it;
  }
  return best;
}

const promptEl = () => document.getElementById('prompt');

function updatePrompt() {
  const el = promptEl();
  if (!el) return;
  if (State.phase !== 'playing' || BoxUI.isOpen()) { el.classList.remove('on'); return; }
  const it = nearestInteractable();
  if (!it) { el.classList.remove('on'); return; }
  let text = '';
  if (it.type === 'box') text = `[E] OPEN ${CFG.loot.tiers[it.data.tier]} BOX`;
  else if (it.type === 'altar') text = '[E] SPONSOR ALTAR — SIGN A CONTRACT';
  else if (it.type === 'stairs') text = `[E] DESCEND TO FLOOR ${State.floor + 1}`;
  el.textContent = text;
  el.classList.add('on');
}

function interact() {
  const it = nearestInteractable();
  if (!it) return;
  if (it.type === 'box') {
    it.data.opened = true;
    it.obj.visible = false;
    playerSays('Opening it.');
    const bonus = State.flags.boxTierBonus || 0;
    State.phase = 'looting';
    Input.releaseLock();
    BoxUI.present(Math.min(4, it.data.tier + bonus), {
      onDone: () => {
        State.phase = 'playing';
        Input.requestLock();
      },
    });
  } else if (it.type === 'altar') {
    it.data.used = true;
    offerContract();
  } else if (it.type === 'stairs') {
    descend();
  }
  updatePrompt();
}

/* --------------------------------------------------------------- contracts */

const CONTRACTS = [
  {
    id: 'megaflab', name: 'MEGAFLAB COLA', short: 'MEGAFLAB', brand: 'MEGAFLAB COLA',
    blurb: '+30 max HP. −20% sprint speed. Your burps pull aggro.',
    apply() { State.player.maxHp += 30; State.player.hp += 30; },
  },
  {
    id: 'precision', name: 'PRECISION FLOORING', short: 'PRECISION', brand: 'PRECISIO',
    blurb: '+40% melee damage standing still, −20% moving. The tile you swing from is the contract.',
    apply() {},
  },
  {
    id: 'livelove', name: 'LIVE LOVE LAUGH', short: 'LIVE LAUGH', brand: 'AURAWEAR',
    blurb: 'Mobs drop 50% more credits. Hype decays twice as fast — everything you do is broadcast.',
    apply() { State.flags.hypeDecayMult = (State.flags.hypeDecayMult || 1) * 2; State.flags.creditMult = 1.5; },
  },
  {
    id: 'glass', name: 'GLASS INSURANCE', short: 'GLASS', brand: 'PRECISIO',
    blurb: '+45 max shield. You take 25% more real damage. The shield is the product.',
    apply() { State.player.maxShield += 45; State.player.shield = State.player.maxShield; },
  },
  {
    id: 'overclock', name: 'OVERCLOCK SUPPLEMENT', short: 'OVERCLOCK', brand: 'GRAVEX',
    blurb: '+25% spell damage, +30 max mana, −25 max HP. It is not medicine.',
    apply() {
      State.player.maxMana += 30; State.player.mana = State.player.maxMana;
      State.player.maxHp = Math.max(30, State.player.maxHp - 25);
      State.player.hp = Math.min(State.player.hp, State.player.maxHp);
      State.flags.spellDamageMult = 1.25;
    },
  },
];

function offerContract() {
  const c = CONTRACTS[Math.floor(Math.random() * CONTRACTS.length)];
  State.phase = 'looting';
  Input.releaseLock();
  ai(`A sponsor would like a word. ${c.name} is offering.`);
  Screens.show(`
    <div class="panel panel-wide contract-panel">
      <div class="contract-brand">${c.brand} PRESENTS</div>
      <h2>${c.name}</h2>
      <p class="contract-blurb">${c.blurb}</p>
      <div class="contract-terms">
        <div><b>ONE</b><span>contract per floor</span></div>
        <div><b>FINAL</b><span>no refunds</span></div>
        <div><b>BINDING</b><span>in perpetuity</span></div>
      </div>
      <div class="panel-actions">
        <button class="btn btn-primary" data-act="sign">SIGN IT</button>
        <button class="btn" data-act="decline">WALK AWAY</button>
      </div>
    </div>`, 'contract');
  Screens._pendingContract = c;
}

function signContract(c) {
  c.apply();
  State.contract = c;
  bus.emit('contract:signed', { contract: c });
  ai(`${c.name}. Signed. The audience has been informed.`);
  toast('CONTRACT SIGNED', { kind: 'gold', icon: '✎', sub: c.name, ttl: 3.6 });
  bus.emit('sfx', { name: 'sellout' });
  State.phase = 'playing';
  Screens.hide();
  Input.requestLock();
}

/* ------------------------------------------------------------------ floors */

function unloadFloor() {
  if (!world) return;
  scene.remove(world.group);
  world.dispose?.();
  world = null;
  mobs.clear();
  combat.clearProjectiles();
  particles.clear();
}

/* Spawn facing whatever there is to look at: the most open direction, nudged
   toward the stairs. Staring at a wall in the first frame is a bad first ten
   seconds, and the first ten seconds are the whole pitch. */
function bestSpawnYaw(model) {
  const { start, stairs, tile } = model;
  const col = world.collision;
  let best = 0, bestScore = -1;
  // the generator knows which door leads out of the entry room: face that
  const door = model.startDoor;
  const toStairs = door
    ? Math.atan2(-(door.x - start.x), -(door.z - start.z))
    : Math.atan2(-(stairs.x - start.x), -(stairs.z - start.z));
  for (let i = 0; i < 24; i++) {
    const yaw = (i / 24) * Math.PI * 2;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let clear = 0;
    for (let d = 0.8; d < 22; d += 0.6) {
      if (col.isBlocked(start.x + fx * d, start.z + fz * d)) break;
      clear = d;
    }
    // prefer open space, and prefer the general direction of the way out
    let diff = Math.abs(((yaw - toStairs + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    const score = clear + (Math.PI - diff) * 1.4;
    if (score > bestScore) { bestScore = score; best = yaw; }
  }
  void tile;
  return best;
}

/* Put one box within sight of the spawn. The first thing a new crawler has to
   learn is that glowing boxes are theirs, and they will not learn it from
   across a 40m hall. */
function guaranteeStarterBox(model) {
  const col = makeCollision(model);
  const { start, tile } = model;
  let spot = null;
  for (let r = 2.5; r <= 6 && !spot; r += 0.5) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = start.x + Math.cos(a) * r * tile;
      const z = start.z + Math.sin(a) * r * tile;
      if (col.isBlocked(x, z)) continue;
      const cell = col.worldToCell(x, z);
      if (!col.isWalkableCell(cell[0], cell[1])) continue;
      // must be genuinely reachable, not across a wall
      if (!col.lineOfSight(start.x, start.z, x, z)) continue;
      spot = { x, z };
      break;
    }
  }
  if (!spot) return;
  const boxes = model.boxSpots;
  if (!boxes || !boxes.length) return;
  // move the closest box, or append one
  let nearest = 0, nd = Infinity;
  for (let i = 0; i < boxes.length; i++) {
    const d = Math.hypot(boxes[i].x - start.x, boxes[i].z - start.z);
    if (d < nd) { nd = d; nearest = i; }
  }
  if (nd < 14) return;
  boxes[nearest] = { ...spot, tier: Math.min(boxes[nearest].tier, 1) };
}

function loadFloor(index, { freshRun = false } = {}) {
  closeMap();
  unloadFloor();
  State.floor = index;
  const theme = themeFor(index);
  const seed = freshRun ? State.seed : State.seed + index * 977;
  const model = generateFloor({ seed, index });
  Audio.setTheme?.(index);
  if (index === 1 || freshRun) guaranteeStarterBox(model);
  world = buildFloorMesh(model);
  scene.add(world.group);

  scene.fog = new THREE.FogExp2(theme.fog.color, 1 / (theme.fog.far * 0.55));
  scene.background = new THREE.Color(theme.fog.color);
  renderer.toneMappingExposure = 1.0;

  const limit = Math.max(
    CFG.floor.timeMin,
    CFG.floor.timeBase - (index - 1) * CFG.floor.timePerFloor,
  );
  State.floorLimit = limit;
  State.floorTime = limit;
  State.collapsing = false;
  State.collapseT = 0;
  document.body.classList.remove('collapsing');

  player.world = world;
  combat.world = world;
  donut.setWorld(world);
  mobs.setWorld(world);

  player.spawn(model.start, bestSpawnYaw(model));
  waypoint.setTarget(model.stairs, 'stairs');
  donut.spawn(model.start);
  director.onFloorStart(index, world);

  // a floor boss that can be seen: the Warden gets its own menace light so it
  // reads against a dark room instead of being a silhouette
  if (director.boss?.mesh) {
    const aura = new THREE.PointLight(0xff6a3a, 9, 12, 2);
    aura.position.set(0, 3.4, 0.6);
    director.boss.mesh.add(aura);
    director.boss.auraLight = aura;
  }

  State.phase = 'playing';
  clearFeed();
  return world;
}

function descend() {
  if (State.phase !== 'playing') return;
  // the stairs stay sealed while the floor's Warden is breathing
  const boss = director.boss;
  if (boss && boss.alive) {
    ai('The stairwell is sealed. The Warden is still on the clock.');
    toast('STAIRS SEALED', { kind: 'danger', icon: '⚿', ttl: 2.6, sub: `${boss.def.name} still alive.` });
    bus.emit('sfx', { name: 'deny' });
    return;
  }
  if (State.floor >= 9) return winRun();
  State.phase = 'transition';
  Input.releaseLock();
  bus.emit('sfx', { name: 'stairs' });
  playerSays('Down we go.');
  State.run.fame = director.fameEstimate();
  const next = State.floor + 1;
  ai('Stairwell. The landing has a vendor, because of course it does.');

  // the landing: shop first, then the next floor
  Screens.show('', 'blank');
  Bodega.open(State.floor, () => {
    State._nextFloorLimit = Math.max(CFG.floor.timeMin, CFG.floor.timeBase - (next - 1) * CFG.floor.timePerFloor);
    Screens.floorCard(next, () => {
      loadFloor(next);
      Input.requestLock();
      HUD.update(0);
    });
  });
}

/* ------------------------------------------------------------------- runs */

function startRun() {
  document.body.classList.remove('title', 'dead', 'adbreak', 'collapsing', 'adbreak');
  closeMap();
  Audio.init();
  Audio.resume();
  const meta = getMeta();
  resetRun((Math.random() * 1e9) | 0);
  director.ach.clear();
  director.reel.length = 0;
  director.peakHype = 0;
  director.shots.length = 0;
  director.resetRun?.();
  State.flags = { ...State.flags, rerolls: getMeta().unlocks.reroll || 0 };
  State.phase = 'playing';
  document.body.classList.remove('dead', 'adbreak');

  initTutorial();
  const hint = document.getElementById('control-hint');
  if (hint) {
    hint.classList.add('on');
    clearTimeout(hint._t);
    hint._t = setTimeout(() => hint.classList.remove('on'), 18000);
  }
  try {
    loadFloor(1, { freshRun: true });
  } catch (err) {
    console.error('[startRun] floor failed to build', err);
    State.phase = 'title';
    document.body.classList.add('title');
    Screens.title();
    toast('FLOOR GENERATION FAILED', { kind: 'danger', icon: '!', ttl: 6, sub: 'Try again — the seed was unlucky.' });
    return;
  }
  if (!introSeen || !meta.seen.intro) {
    introSeen = true;
    patchMeta((m) => { m.seen.intro = true; m.runs += 1; });
    setTimeout(() => ai('Somebody in a boardroom is deciding whether you are worth the tape.'), 1200);
    setTimeout(() => waffleSays('I am not walking. You carry me.'), 3600);
    setTimeout(() => ai('This is your starter loot. Try not to die before the first ad.'), 6200);
  } else {
    patchMeta((m) => { m.runs += 1; });
  }
  Screens.hide();
  Input.requestLock();
  running = true;
}

function winRun() {
  State.phase = 'dead';
  State.player.dead = false;
  Input.releaseLock();
  const summary = {
    cause: 'survived',
    floor: 9,
    kills: State.run.kills,
    hype: director.peakHype,
    fame: director.fameEstimate() * 3,
    reel: [...director.reel.slice(-3), 'Cleared all nine floors. The season is over.'],
  };
  patchMeta((m) => {
    m.fame += Math.round(summary.fame);
    m.totalKills += summary.kills;
    m.bestFloor = Math.max(m.bestFloor, 9);
    m.bestKills = Math.max(m.bestKills, summary.kills);
    m.bestHype = Math.max(m.bestHype, Math.round(summary.hype));
    m.wins = (m.wins || 0) + 1;
  });
  ai('The season is over. You are the last crawler standing. Somebody is already writing the sequel.');
  Screens.victory(summary);
}

function endRun(summary) {
  State.phase = 'dead';
  Input.releaseLock();
  running = true;
  document.body.classList.add('dead');
  closeMap();
  Screens._canPetition = getMeta().fame >= 250 && !State.flags.petitioned;
  const fameTotal = Math.round(summary.fame);
  summary.petitionCost = 250;
  recordRun({
    floor: summary.floor, kills: summary.kills, hype: summary.hype,
    fame: fameTotal, cause: summary.cause,
  });
  Screens.death(summary);
}

function pause() {
  if (State.phase !== 'playing') return;
  State.phase = 'paused';
  Input.releaseLock();
  Screens.pause();
}

function resume() {
  if (State.phase !== 'paused' && State.phase !== 'looting') return;
  State.phase = 'playing';
  Screens.hide();
  Input.requestLock();
}

/* --------------------------------------------------------------- bus wiring */

/* A few frames of frozen time on a big hit. Cheap, and it makes a critical
   land like a critical. */
bus.on('combat:hit', ({ crit, mob }) => {
  if (crit) hitStopT = Math.max(hitStopT, 0.055);
  else if (mob?.def?.boss) hitStopT = Math.max(hitStopT, 0.03);
});

bus.on('run:over', (summary) => endRun(summary));

/* THE PETITION: beg the AI for one more chance. Once per run, paid in banked
   Fame, and the AI will absolutely mention it later. */
function petition() {
  const meta = getMeta();
  const cost = 250;
  if (meta.fame < cost) return false;
  patchMeta((m) => { m.fame -= cost; });
  State.player.dead = false;
  State.phase = 'playing';
  State.player.hp = Math.max(25, Math.round(State.player.maxHp * 0.35));
  State.flags.petitioned = true;
  State.collapsing = false;
  State.floorTime = 70;
  document.body.classList.remove('collapsing');
  if (world) { world.collapsing = false; }
  director.adBreakActive = false;
  document.body.classList.remove('dead', 'adbreak');
  // clear the immediate area so the player gets a breath
  for (const m of mobs.mobs) {
    if (!m.dead && Math.hypot(m.pos.x - player.pos.x, m.pos.z - player.pos.z) < 14) {
      m.takeDamage(9999, { source: 'the petition' });
    }
  }
  Screens.hide();
  Input.requestLock();
  ai('Petition granted. The audience is furious, which is to say delighted.');
  toast('PETITION GRANTED', { kind: 'gold', icon: '⚖', ttl: 4, sub: `−${cost} Fame. Do not do that again.` });
  return true;
}



bus.on('player:die', ({ source }) => {
  // director handles narration + reel; main handles the transition
  void source;
});

bus.on('rank:change', ({ rank, alive, total }) => {
  const el = document.getElementById('hud-rank');
  if (el) el.textContent = `#${rank} / ${alive}`;
  void total;
});

bus.on('floor:anomaly', ({ list }) => {
  if (!scene.fog) return;
  const dark = list.some((a) => a.id === 'dark');
  const theme = themeFor(State.floor);
  const base = 1 / (theme.fog.far * 0.55);
  scene.fog.density = dark ? base * 1.7 : base;
  if (dark) renderer.toneMappingExposure = 0.82;
  else renderer.toneMappingExposure = 1.05;
});

bus.on('player:heal', ({ amount }) => { toast(`+${Math.round(amount)} HP`, { kind: 'heal', icon: '✚', ttl: 1.6 }); });

bus.on('weapon:broken', ({ weapon }) => {
  toast('WEAPON DESTROYED', { kind: 'danger', icon: '✖', ttl: 3, sub: weapon.name });
  playerSays('Nothing left but knuckles.');
  State.player.weapon = { ...(window.__starterWeapon || { id: 'knuckles', name: 'Bare Knuckles', kind: 'melee', damage: 9, rate: 0.42, reach: 2.8, durability: Infinity }) };
  bus.emit('sfx', { name: 'deny' });
});

bus.on('credits:change', ({ delta }) => {
  if (delta > 0) toast(`+${delta} ₲`, { kind: 'credit', icon: '₲', ttl: 1.4 });
});

/* ------------------------------------------------------------ interaction keys */

function handleKeys() {
  if (Input.wasPressed('Escape') && !BoxUI.isOpen()) {
    if (State.phase === 'looting') State.phase = 'playing';
    if (State.phase === 'playing') { pause(); return; }
    if (State.phase === 'paused') { resume(); return; }
  }
  if (BoxUI.isOpen()) return;
  if (State.phase === 'paused' || State.phase === 'dead') return;

  if (Input.wasPressed('KeyE')) interact();

  if (State.phase !== 'playing') return;

  if (Input.wasPressed('KeyQ')) {
    const order = ['hunt', 'guard', 'swipe'];
    const next = order[(order.indexOf(State.donut.mode) + 1) % order.length];
    donut.order(next);
    toast(`WAFFLE: ${next.toUpperCase()}`, { kind: 'info', icon: '🐾', ttl: 2 });
  }
  if (Input.wasPressed('KeyT')) {
    if (!donut.feed()) toast('NO TREATS', { kind: 'warn', icon: '✖', ttl: 2, sub: 'Loot some.' });
  }
  if (Input.wasPressed('KeyG')) {
    director.workTheCrowd();
  }
  if (Input.wasPressed('KeyF') && State.player.carnage >= State.player.maxCarnage) {
    State.player.carnage = 0;
    director.carnageCast(player.pos.clone());
    document.body.classList.add('carnage');
    setTimeout(() => document.body.classList.remove('carnage'), 500);
  }
  if (Input.wasPressed('Tab')) toggleMap();
}

/* --------------------------------------------------------------------- map */

let mapOpen = false;
function closeMap() {
  mapOpen = false;
  const el = document.getElementById('map-overlay');
  if (el) el.classList.add('hidden');
}

function toggleMap() {
  mapOpen = !mapOpen;
  const el = document.getElementById('map-overlay');
  el.classList.toggle('hidden', !mapOpen);
  if (mapOpen) drawMap();
}

function drawMap() {
  const c = document.getElementById('map-canvas');
  const g = c.getContext('2d');
  if (!world) return;
  const { width, height, grid, tile } = world.model;

  // fit to the used part of the grid, not the whole thing
  let minX = width, minY = height, maxX = 0, maxY = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] !== 1) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) { minX = 0; minY = 0; maxX = width - 1; maxY = height - 1; }
  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const pad = 12;
  const cell = Math.floor(Math.min((c.width - pad * 2) / cols, (c.height - pad * 2) / rows));
  const offX = (c.width - cell * cols) / 2;
  const offY = (c.height - cell * rows) / 2;

  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(6,6,10,0.92)';
  g.fillRect(0, 0, c.width, c.height);

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const v = grid[y * width + x];
      if (v !== 1) continue;
      g.fillStyle = '#242a34';
      g.fillRect(offX + (x - minX) * cell, offY + (y - minY) * cell, cell, cell);
    }
  }

  const toPx = (wx, wz) => [offX + (wx / tile - minX) * cell, offY + (wz / tile - minY) * cell];
  const mark = (wx, wz, color, r, ring = false) => {
    const [px, py] = toPx(wx, wz);
    g.fillStyle = color;
    g.beginPath(); g.arc(px, py, r, 0, 7); g.fill();
    if (ring) {
      g.strokeStyle = color; g.lineWidth = 2;
      g.beginPath(); g.arc(px, py, r + 4 + Math.sin(performance.now() / 300) * 2, 0, 7); g.stroke();
    }
  };

  for (const it of world.interactables) {
    if (it.type === 'box') mark(it.pos.x, it.pos.z, it.data.opened ? '#39414d' : '#e8b64c', 4);
    if (it.type === 'altar') mark(it.pos.x, it.pos.z, '#ff5ad0', 5);
    if (it.type === 'stairs') mark(it.pos.x, it.pos.z, '#63d8ff', 7, true);
  }
  for (const m of mobs.mobs) {
    if (!m.dead) mark(m.pos.x, m.pos.z, m.def.boss ? '#ff2020' : '#c8342b', m.def.boss ? 7 : 3);
  }
  if (State.donut.alive) mark(donut.pos.x, donut.pos.z, '#ffc040', 4);
  mark(player.pos.x, player.pos.z, '#ffffff', 5, true);

  // facing wedge
  const [px, py] = toPx(player.pos.x, player.pos.z);
  g.save();
  g.translate(px, py);
  g.rotate(-player.yaw);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 26, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.closePath(); g.fill();
  g.restore();
}

/* -------------------------------------------------------------------- loop */

function frame() {
  rafId = requestAnimationFrame(frame);
  const now = performance.now();
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  dt = Math.min(dt, 0.05);

  handleKeys();

  const active = State.phase === 'playing' && !BoxUI.isOpen() && !!world;
  hitStopT = Math.max(0, hitStopT - dt);
  const gdt = hitStopT > 0 ? dt * 0.12 : dt;

  if (active) {
    timeAccum += dt;
    State.floorTime = Math.max(0, State.floorTime - dt);
    if (State.floorTime <= 0 && !State.collapsing) {
      State.collapsing = true;
      world?.startCollapse();
      ai('The floor is being reclaimed. Run.');
      toast('FLOOR COLLAPSE', { kind: 'danger', icon: '☠', ttl: 5, sub: 'Everything is being taken back.' });
      bus.emit('sfx', { name: 'collapsed' });
    }
    if (State.collapsing) {
      State.collapseT += dt;
      if (State.collapseT % 0.5 < dt) {
        particles.burst(
          new THREE.Vector3(player.pos.x + (Math.random() - 0.5) * 14, 3.4, player.pos.z + (Math.random() - 0.5) * 14),
          { count: 14, color: 0x9a8f80, speed: 1.2, spread: 0.6, size: 1.1, life: 1.6, gravity: 2.4, drag: 0.2 },
        );
      }
      // the floor can be eaten out from under you; never let that be a soft lock
      if (world && world.collision.isBlocked(player.pos.x, player.pos.z)) {
        const rescue = world.collision.nearestWalkable(player.pos.x, player.pos.z, 20);
        if (rescue) {
          player.pos.x = rescue.x;
          player.pos.z = rescue.z;
          player.vel.set(0, 0, 0);
          toast('YOU FELL', { kind: 'danger', icon: '▼', ttl: 2.2, sub: 'Something put you back on the floor. It wants the footage.' });
          bus.emit('sfx', { name: 'elslam' });
        }
      }
      if (!document.body.classList.contains('collapsing')) {
        document.body.classList.add('collapsing');
        bus.emit('sfx', { name: 'collapsed' });
      }
      const dmg = (2 + State.floor * 0.9) * dt;
      State.player.hp = Math.max(0, State.player.hp - dmg);
      if (State.player.hp <= 0 && !State.player.dead) {
        State.player.dead = true;
        bus.emit('player:die', { source: 'the collapse' });
      }
    }

    player.update(gdt);
    // camera shake must come after syncCamera(), or it is wiped every frame
    if (State.collapsing) {
      const sh = 0.02 + Math.min(0.05, State.collapseT * 0.002);
      camera.position.x += (Math.random() - 0.5) * sh;
      camera.position.y += (Math.random() - 0.5) * sh;
      camera.rotation.z += (Math.random() - 0.5) * sh;
    }
    donut.update(gdt);
    mobs.update(gdt, player.pos, camera.quaternion);
    combat.update(gdt);
    director.update(dt);
    world?.update(gdt, camera.position);
    particles.update(dt);
    Audio.setCrowd(State.player.hype / CFG.hype.max);

    updatePrompt();
    floaters.update(dt);
    State._quest = director.quest;
    rankT += dt;
    if (rankT > 0.5) {
      rankT = 0;
      State._rank = { rank: director.rank(), alive: director.aliveRivals() };
    }
    State._warden = director.boss;
    State._wardenVisible = !!(director.boss && director.boss.alive
      && Math.hypot(director.boss.pos.x - player.pos.x, director.boss.pos.z - player.pos.z) < 34);

    // the waypoint follows the Warden while it is alive: it is what you must deal with
    const warden = director.boss;
    if (warden && warden.alive && warden.state === 'chase') waypoint.setTarget(warden.pos, 'boss');
    else waypoint.setTarget(world.model.stairs, 'stairs');
    waypoint.update(dt, player.pos);
    damageInd.update(dt);
    if (mapOpen && Math.random() < 0.2) drawMap();

    // doodle the camera when dead so you can look at the mess
  } else if (State.phase === 'dead' || State.phase === 'transition' || State.phase === 'paused') {
    particles.update(dt);
    world?.update(dt, camera.position);
    player.update(dt);
  } else if (State.phase === 'title') {
    world?.update(dt, camera.position);
    particles.update(dt);
    // slow drifting camera on the title screen: a camera crane, looking for you
    const t = now * 0.00007;
    const cx = world?.model.start.x ?? 0;
    const cz = world?.model.start.z ?? 0;
    const r = 5.5 + Math.sin(t * 2.3) * 1.6;
    camera.position.set(cx + Math.sin(t) * r, 1.75 + Math.sin(t * 1.7) * 0.25, cz + Math.cos(t) * r);
    camera.lookAt(cx, 1.5, cz);
    if (world) {
      world.playerLight.position.set(camera.position.x, 2.4, camera.position.z);
      // the title screen is a lighting rig, not a gameplay view
      world.playerLight.intensity = 70;
      world.playerLight.distance = 26;
    }
  }

  HUD.update(dt);
  Input.endFrame();

  if (world && State.phase === 'title') {
    composer.render();
  } else {
    composer.render();
  }
}

/* ------------------------------------------------------------------ resize */

function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloom.setSize(w, h);
}
window.addEventListener('resize', onResize);

/* ------------------------------------------------------------------ screens */

Screens.init({
  start: () => startRun(),
  help: () => Screens.help(State.phase === 'playing' || State.phase === 'looting' || State.phase === 'paused' ? 'pause' : 'title'),
  back: () => {
    if (Screens._helpFrom === 'pause') { State.phase = 'paused'; Screens.pause(); }
    else { State.phase = 'title'; document.body.classList.add('title'); Screens.title(); }
  },
  records: () => Screens.records(),
  greenroom: () => Screens.greenRoom(),
  title: () => { State.phase = 'title'; document.body.classList.add('title'); Screens.title(); },
  resume: () => resume(),
  abandon: () => {
    Screens._canPetition = false;
    const summary = {
      petitionCost: 250,
      cause: 'voluntarily withdrawn',
      floor: State.floor,
      kills: State.run.kills,
      hype: director.peakHype,
      fame: director.fameEstimate() * 0.5,
      rank: director.rank(),
      rivals: director.topRivals(5),
      reel: ['Abandoned the crawl. The audience booed.', `Survived ${State.floor - 1} floors.`],
    };
    recordRun({ floor: State.floor, kills: State.run.kills, hype: director.peakHype, fame: summary.fame, cause: summary.cause });
    State.phase = 'dead';
    document.body.classList.add('dead');
    Screens.death(summary);
  },
  petition: () => { if (petition()) return; },
  shopleave: () => Bodega.leave(),
  buyUpgrade: (i) => {
    const list = Screens._upgrades || [];
    const u = list[i];
    if (!u) return;
    const meta = getMeta();
    const level = meta.unlocks?.[u.id] || 0;
    if (level >= u.max) return;
    const cost = u.cost(level);
    if ((meta.fame || 0) < cost) {
      bus.emit('sfx', { name: 'deny' });
      return;
    }
    patchMeta((m) => {
      m.fame = (m.fame || 0) - cost;
      m.unlocks = { ...m.unlocks, [u.id]: (m.unlocks?.[u.id] || 0) + 1 };
    });
    bus.emit('sfx', { name: 'boxopen' });
    toast(`UPGRADED: ${u.name}`, { kind: 'gold', icon: '▲', ttl: 3.4, sub: `${cost} Fame spent` });
    Screens.greenRoom();
  },
  settings: () => Screens.settings(),
  setting: (key, value) => {
    patchMeta((m) => { m.settings = { ...m.settings, [key]: value }; });
    if (key === 'sens') player.setSensitivity(value);
    if (key === 'volume') Audio.setVolume(value);
    if (key === 'invertY') State._invertY = value;
    if (key === 'bloom') bloom.enabled = value > 0.02;
  },
  sign: () => { const c = Screens._pendingContract; if (c) signContract(c); },
  decline: () => {
    State.phase = 'playing';
    Screens.hide();
    Input.requestLock();
    ai('Declined. The sponsor will remember that.');
  },
  wipe: () => {
    if (confirm('Erase fame, records and unlocks? This cannot be undone.')) {
      import('./core/save.js').then((m) => { m.resetMeta(); Screens.title(); });
    }
  },
});

/* -------------------------------------------------------------------- boot */

function boot() {
  Input.attach(renderer.domElement);
  Input.onLockChange = (locked) => {
    if (!locked && State.phase === 'playing' && !BoxUI.isOpen() && !Screens.open) pause();
  };
  HUD.init();
  Audio.init();
  const settings = getMeta().settings || {};
  player.setSensitivity(settings.sens ?? 1);
  State._invertY = !!settings.invertY;
  Audio.setVolume(settings.volume ?? 0.8);

  renderer.domElement.addEventListener('click', () => {
    Audio.resume();
    if (State.phase === 'playing' && !BoxUI.isOpen()) Input.requestLock();
  });

  // a floor already built so the title screen has something to look at
  State.floor = 1;
  State.seed = 12345;
  try {
    world = buildFloorMesh(generateFloor({ seed: 991, index: 1 }));
    scene.add(world.group);
    const theme = themeFor(1);
    scene.fog = new THREE.FogExp2(theme.fog.color, 1 / (theme.fog.far * 0.55));
    scene.background = new THREE.Color(theme.fog.color);
    player.world = world;
  } catch (err) {
    console.error('[boot] could not build preview floor', err);
  }

  State.phase = 'title';
  document.body.classList.add('title');
  Screens.title();
  window.__DUNGEON_BAIT__ = {
    State, get world() { return world; }, mobs, director, player, donut, combat,
    renderer, composer, scene, camera, bloom, particles, startRun, loadFloor, descend,
  };
  frame();
}

boot();
