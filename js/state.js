/* The single mutable run state. Systems read and write State directly;
   anything worth reacting to is also emitted on the bus. */

import { bus } from './core/events.js';
import { CFG } from './core/config.js';
import { makeRng } from './core/rng.js';
import { getMeta } from './core/save.js';

export const State = {
  phase: 'title',        // title | playing | paused | dead | transition | shopping
  seed: 1,
  rng: makeRng(1),

  floor: 1,
  floorTime: 300,
  floorLimit: 300,
  collapsing: false,
  collapseT: 0,

  run: { kills: 0, damageDealt: 0, damageTaken: 0, boxes: 0, perfectDodges: 0, taunts: 0, fame: 0, startAt: 0 },

  player: {
    hp: 100, maxHp: 100,
    shield: 0, maxShield: 0,
    mana: 50, maxMana: 50,
    stamina: 100, maxStamina: 100,
    level: 1, xp: 0, xpNext: 40,
    credits: 0,
    hype: 0, hypeTier: 0, hypeGrace: 0,
    carnage: 0, maxCarnage: 100,
    weapon: null, spell: null,
    dead: false,
  },

  donut: {
    hp: 60, maxHp: 60, level: 1, xp: 0,
    lives: CFG.donut.lives,
    treats: 2,
    attitude: 60,
    mode: 'hunt',            // hunt | guard | swipe
    alive: true, downs: 0,
    pos: null,
  },

  contract: null,
  inventory: [],
  flags: {},
};

export function resetRun(seed = (Math.random() * 1e9) | 0) {
  State.seed = seed;
  State.rng = makeRng(seed);
  State.phase = 'playing';
  State.floor = 1;
  State.collapsing = false;
  State.collapseT = 0;
  State.contract = null;
  State.inventory = [];
  State.flags = { rerolls: getMeta().unlocks.reroll || 0 };

  const meta = getMeta();
  State.run = { kills: 0, damageDealt: 0, damageTaken: 0, boxes: 0, perfectDodges: 0, taunts: 0, fame: 0, startAt: performance.now() };

  const p = State.player;
  p.maxHp = CFG.player.maxHp + (meta.unlocks.hpBonus || 0) * 20;
  p.hp = p.maxHp;
  p.maxShield = 0; p.shield = 0;
  p.maxMana = CFG.player.maxMana + meta.unlocks.manaCap * 15;
  p.mana = p.maxMana;
  p.maxStamina = CFG.player.maxStamina;
  p.stamina = p.maxStamina;
  p.level = 1; p.xp = 0; p.xpNext = 40;
  p.credits = 0;
  p.hype = 0; p.hypeTier = 0; p.hypeGrace = 0;
  p.carnage = 0; p.maxCarnage = 100;
  p.dead = false;
  const starterTier = meta.unlocks.startingTier || 0;
  p.weapon = {
    ...STARTER_WEAPON,
    tier: starterTier,
    damage: Math.round(STARTER_WEAPON.damage * (1 + starterTier * 0.45)),
    reach: STARTER_WEAPON.reach + starterTier * 0.12,
    name: starterTier > 0 ? ['Bare Knuckles', 'Taped Knuckles', 'Brass Wrapped Fists', 'Corporate Brass Knuckles'][Math.min(3, starterTier)] : STARTER_WEAPON.name,
  };
  p.spell = { ...STARTER_SPELL };

  const d = State.donut;
  d.maxHp = CFG.donut.maxHp;
  d.hp = d.maxHp;
  d.level = 1; d.xp = 0;
  d.lives = CFG.donut.lives + (meta.unlocks.waffleLives || 0);
  d.treats = 2 + (meta.unlocks.startTreats || 0);
  d.attitude = 60;
  d.mode = 'hunt';
  d.alive = true; d.downs = 0;
}

export const STARTER_WEAPON = {
  id: 'knuckles', name: 'Bare Knuckles', kind: 'melee',
  damage: 11, rate: 0.42, reach: 3.0, tier: 0,
  durability: Infinity, flavor: 'You came into the dungeon without shoes.',
};

export const STARTER_SPELL = {
  id: 'missile', name: 'Magic Missile', kind: 'spell',
  damage: 15, cost: 8, cooldown: 0.75, speed: 26, tier: 0,
  flavor: "Waffle's, originally. She is furious you are using it.",
};

// ---------------------------------------------------------------- hype

export function hypeTierFor(hype) {
  const t = CFG.hype.tiers;
  let tier = 0;
  for (let i = 0; i < t.length; i++) if (hype >= t[i]) tier = i;
  return tier;
}

export function addHype(amount, reason = '') {
  const p = State.player;
  if (p.dead) return;
  const before = p.hypeTier;
  p.hype = Math.max(0, Math.min(CFG.hype.max, p.hype + amount * CFG.hype.gainMult));
  p.hypeGrace = CFG.hype.decayGrace;
  p.hypeTier = hypeTierFor(p.hype);
  if (amount > 0) p.carnage = Math.min(p.maxCarnage, p.carnage + amount * 0.22);
  if (p.hypeTier !== before) bus.emit('hype:tier', { tier: p.hypeTier, prev: before, hype: p.hype });
  bus.emit('hype:change', { hype: p.hype, delta: amount, reason });
}

export function addCarnage(n) {
  const p = State.player;
  p.carnage = Math.max(0, Math.min(p.maxCarnage, p.carnage + n));
}

// ---------------------------------------------------------------- player

export function healPlayer(n) {
  const p = State.player;
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + n);
  if (p.hp > before) bus.emit('player:heal', { amount: p.hp - before });
  return p.hp - before;
}

export function damagePlayer(n, source = 'unknown') {
  const p = State.player;
  if (p.dead || State.phase !== 'playing') return 0;
  let dmg = n;
  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, dmg);
    p.shield -= absorbed;
    dmg -= absorbed;
  }
  p.hp = Math.max(0, p.hp - dmg);
  State.run.damageTaken += n;
  bus.emit('player:damage', { amount: n, source, hp: p.hp });
  if (p.hp <= 0 && !p.dead) {
    p.dead = true;
    bus.emit('player:die', { source });
  }
  return n;
}

export function addCredits(n) {
  State.player.credits = Math.max(0, State.player.credits + n);
  bus.emit('credits:change', { credits: State.player.credits, delta: n });
}

export function addXp(n) {
  const p = State.player;
  p.xp += n;
  while (p.xp >= p.xpNext) {
    p.xp -= p.xpNext;
    p.level += 1;
    p.xpNext = Math.round(p.xpNext * 1.45);
    p.maxHp += CFG.player.hpPerLevel;
    p.hp = p.maxHp;
    bus.emit('player:levelup', { level: p.level });
  }
  bus.emit('player:xp', { xp: p.xp, xpNext: p.xpNext, level: p.level });
}

export function isPlaying() {
  return State.phase === 'playing';
}
