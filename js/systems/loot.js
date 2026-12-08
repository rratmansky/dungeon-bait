/* Loot: box tiers, item tables, and the "SELL OUT" branded variants.
   rollBox() returns an item object; applyItem() installs it into State. */

import { makeRng } from '../core/rng.js';
import { State, healPlayer, addCredits } from '../state.js';
import { CFG } from '../core/config.js';
import { bus } from '../core/events.js';

export const TIERS = ['COMMON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM'];

/* Weapons are improvised, because you are a person in a dungeon, not a knight. */
const WEAPONS = [
  { id: 'shoe', name: 'Single Shoe', tier: 0, damage: 9, rate: 0.34, reach: 2.6, durability: 40, flavor: 'Yours. Left foot. It has been through enough.' },
  { id: 'mop', name: 'Industrial Mop', tier: 0, damage: 12, rate: 0.5, reach: 3.4, durability: 55, flavor: 'Reach advantage, and a smell advantage.' },
  { id: 'pipe', name: 'Lead Pipe', tier: 1, damage: 17, rate: 0.46, reach: 2.9, durability: 90, flavor: 'The classic. The dungeon respects the classic.' },
  { id: 'stapler', name: 'Heavy Duty Stapler', tier: 1, damage: 15, rate: 0.3, reach: 2.4, durability: 60, flavor: 'Office supplies, but load-bearing.' },
  { id: 'cleaver', name: "Butcher's Cleaver", tier: 2, damage: 26, rate: 0.56, reach: 2.7, durability: 110, gore: 1.4, flavor: 'Somebody was already using this.' },
  { id: 'axe', name: 'Fire Axe', tier: 2, damage: 30, rate: 0.62, reach: 3.1, durability: 100, cleave: true, flavor: 'Break glass in case of being eaten.' },
  { id: 'tenderizer', name: 'Meat Tenderizer', tier: 2, damage: 22, rate: 0.28, reach: 2.3, durability: 70, crit: 0.12, flavor: 'It tenderises. You.' },
  { id: 'chainsaw', name: 'Chainsaw (Borrowed)', tier: 3, damage: 42, rate: 0.3, reach: 2.8, durability: 80, gore: 2.0, flavor: 'Loud. Wet. Terribly watchable.' },
  { id: 'golf', name: 'Nine Iron', tier: 3, damage: 34, rate: 0.5, reach: 3.6, durability: 95, cleave: true, flavor: 'For the par-five par-five hole of the human body.' },
  { id: 'gauntlet', name: 'Gravitational Gauntlet', tier: 4, damage: 48, rate: 0.34, reach: 3.0, durability: 200, cleave: true, crit: 0.1, flavor: 'Gravex property. You are borrowing it. They will want it back.' },
  { id: 'pan', name: 'Cast Iron Pan', tier: 1, damage: 14, rate: 0.38, reach: 2.4, durability: 120, crit: 0.08, flavor: 'Heat retention is a feature of both uses.' },
  { id: 'wrench', name: 'Pipe Wrench', tier: 1, damage: 18, rate: 0.5, reach: 3.0, durability: 100, flavor: 'Adjustable. For pipes, and for opinions.' },
  { id: 'drill', name: 'Hammer Drill', tier: 3, damage: 38, rate: 0.55, reach: 2.6, durability: 70, gore: 1.8, flavor: 'Battery is at four bars. It will not last.' },
  { id: 'sledge', name: 'Nine Pound Sledge', tier: 3, damage: 40, rate: 0.72, reach: 3.2, durability: 140, cleave: true, heavy: true, flavor: 'Everything looks like a nail. Everything is.' },
  { id: 'thermite', name: 'Thermite Lance', tier: 4, damage: 52, rate: 0.6, reach: 3.4, durability: 60, gore: 2.2, flavor: 'It is not a weapon. You are using it as one. The manufacturer is delighted.' },
];

const SPELLS = [
  { id: 'missile', name: 'Magic Missile', tier: 0, damage: 15, cost: 8, cooldown: 0.75, speed: 26, color: 0x8a5aff },
  { id: 'spark', name: 'Cheap Spark', tier: 1, damage: 11, cost: 4, cooldown: 0.32, speed: 30, color: 0x5ad8ff },
  { id: 'fireball', name: 'Fireball', tier: 2, damage: 34, cost: 16, cooldown: 1.5, speed: 19, splash: true, color: 0xff7a2a },
  { id: 'shard', name: 'Glass Shard Volley', tier: 2, damage: 21, cost: 10, cooldown: 0.9, speed: 32, cleave: true, color: 0xd0e8ff },
  { id: 'rot', name: 'Rot Bolt', tier: 3, damage: 40, cost: 18, cooldown: 1.4, speed: 16, splash: true, color: 0x9bff5a },
  { id: 'gravity', name: 'Gravity Well', tier: 4, damage: 55, cost: 26, cooldown: 2.2, speed: 13, splash: true, color: 0x7ce7ff },
  { id: 'ice', name: 'Ice Lance', tier: 1, damage: 18, cost: 6, cooldown: 0.6, speed: 34, color: 0x9fe8ff },
  { id: 'chain', name: 'Chain Static', tier: 3, damage: 28, cost: 14, cooldown: 1.1, speed: 28, splash: true, color: 0xffe066 },
  { id: 'bone', name: 'Bone Spear', tier: 2, damage: 30, cost: 9, cooldown: 0.85, speed: 30, color: 0xe8e0c8 },
];

const CONSUMABLES = [
  { id: 'bandage', name: 'Biofoam Bandage', tier: 0, kind: 'consumable', heal: 32, flavor: 'Smells like a hospital that has given up.' },
  { id: 'gulp', name: 'MEGAFLAB Cola', tier: 1, kind: 'consumable', heal: 45, hype: 6, flavor: 'The cola that owns your hydration macros.' },
  { id: 'stim', name: 'Audience Stim', tier: 2, kind: 'consumable', heal: 20, hype: 22, flavor: 'The crowd goes wild. Your heart rate agrees.' },
  { id: 'hiheal', name: 'Executive Regenerate', tier: 3, kind: 'consumable', heal: 90, flavor: 'Prize of the quarter. Literally a prize.' },
  { id: 'treat', name: 'Churu Treat', tier: 1, kind: 'treat', treats: 1, flavor: 'Tuna flavour. Waffle can smell it through walls.' },
  { id: 'treatpack', name: 'Family Pack of Churu', tier: 2, kind: 'treat', treats: 4, flavor: 'Bulk purchase. She will notice the generosity.' },
  { id: 'credits', name: 'Gravex Credits', tier: 0, kind: 'credits', credits: 25, flavor: 'Backed by the mining rights to your neighbourhood.' },
  { id: 'credstack', name: 'Corporate Expense Stub', tier: 2, kind: 'credits', credits: 90, flavor: 'Expensable. Murder is a line item.' },
  { id: 'salts', name: 'Smelling Salts', tier: 2, kind: 'consumable', heal: 26, hype: 14, flavor: 'You will regret waking up. Not yet, though.' },
  { id: 'gauze', name: 'Tourniquet And A Prayer', tier: 1, kind: 'consumable', heal: 55, flavor: 'Applied with the confidence of a man who has done this on a boat.' },
];

/* Permanent boosts — small numbers, they add up across a run. */
const BOOSTS = [
  { id: 'heart', name: 'Reinforced Ventricle', tier: 2, kind: 'boost', maxHp: 18, flavor: 'A little extra blood to lose.' },
  { id: 'lungs', name: 'Sprint Diaphragm', tier: 2, kind: 'boost', maxStamina: 20, flavor: 'You will still be tired. Later.' },
  { id: 'mana', name: 'Cortex Battery', tier: 3, kind: 'boost', maxMana: 15, flavor: 'Licensed magic, subscription based.' },
  { id: 'shield', name: 'Corporate Shield Plate', tier: 3, kind: 'boost', maxShield: 40, flavor: 'Absorbs damage and liability.' },
  { id: 'vamp', name: 'Flesh Refund Clause', tier: 3, kind: 'boost', lifesteal: 0.08, flavor: 'Damage dealt returns 8% as you.' },
  { id: 'heels', name: 'Spring Heels', tier: 1, kind: 'boost', maxStamina: 15, flavor: 'You will hear yourself move. So will everything else.' },
  { id: 'iron', name: 'Iron Skin Patch', tier: 2, kind: 'boost', maxShield: 25, flavor: 'Cosmetic patch. Structural side effects.' },
];

/* Brand palettes for sell-out variants */
const BRANDS = [
  { brand: 'MEGAFLAB', color: '#f05a1e', curse: { maxHp: 12, speed: -0.06 }, blurb: 'sponsored by MEGAFLAB COLA' },
  { brand: 'GRAVEX', color: '#7ce7ff', curse: { maxMana: 8, hypeDecay: 0.3 }, blurb: 'a GRAVEX INTERSTELLAR product' },
  { brand: 'AURAWEAR', color: '#ff5ad0', curse: { maxHp: -10, crit: 0.06 }, blurb: 'dressed by AURAWEAR' },
  { brand: 'PRECISIO', color: '#e8b64c', curse: { maxStamina: -12, damage: 0.15 }, blurb: 'precision provided by PRECISIO' },
];

function scaleByTier(base, tier) {
  return Math.round(base * (1 + tier * 0.55));
}

export function rollBox({ tier = 0, sellOut = false, seed = Date.now() } = {}) {
  const rng = makeRng(seed >>> 0);
  const effectiveTier = sellOut ? Math.min(4, tier + 1) : tier;
  const pool = [];
  // weapons & spells get more likely with tier
  for (const w of WEAPONS) if (w.tier <= effectiveTier) pool.push({ ...w, kind: 'weapon', weight: 3 + w.tier * 2 });
  for (const s of SPELLS) if (s.tier <= effectiveTier) pool.push({ ...s, kind: 'spell', weight: 2 + s.tier * 2 });
  for (const c of CONSUMABLES) if (c.tier <= effectiveTier) pool.push({ ...c, weight: 4 });
  for (const b of BOOSTS) if (b.tier <= effectiveTier) pool.push({ ...b, weight: 2 });

  // bias toward items the player does not already have equipped
  const equipped = new Set([State.player.weapon?.id, State.player.spell?.id].filter(Boolean));
  for (const it of pool) {
    if (equipped.has(it.id)) it.weight = Math.max(0, it.weight - 2.5);
  }

  const picked = rng.pickWeighted(pool.filter((p) => p.weight > 0)) || pool[0];
  const item = { ...picked, tier: effectiveTier, sellOut: !!sellOut };
  item.damage = item.damage ? scaleByTier(item.damage, effectiveTier) : item.damage;
  item.heal = item.heal ? scaleByTier(item.heal, Math.max(0, effectiveTier - picked.tier)) : item.heal;

  if (sellOut) {
    const b = rng.pick(BRANDS);
    item.brand = b.brand;
    item.brandColor = b.color;
    item.curse = b.curse;
    item.blurb = b.blurb;
    item.name = `${item.name} (${b.brand})`;
    // the brand makes it better, then takes something back
    if (item.damage) item.damage = Math.round(item.damage * 1.22);
    if (item.heal) item.heal = Math.round(item.heal * 1.2);
  }
  return item;
}

export function applyItem(item) {
  const p = State.player;
  switch (item.kind) {
    case 'weapon':
      if (!p.weapon || (item.damage || 0) >= (p.weapon.damage || 0) || item.tier > (p.weapon.tier ?? 0)) {
        p.weapon = { ...item };
        return { message: `Equipped ${item.name} — ${item.damage} dmg`, equipped: true };
      }
      p.weapon.durability += 25;
      return { message: `${item.name} scrapped for spare parts`, equipped: false };
    case 'spell':
      if (!p.spell || (item.damage || 0) > (p.spell.damage || 0)) {
        p.spell = { ...item };
        return { message: `Learned ${item.name} — ${item.damage} dmg`, equipped: true };
      }
      p.maxMana += 8;
      return { message: `${item.name} absorbed for mana`, equipped: false };
    case 'consumable': {
      const healed = healPlayer(item.heal || 0);
      if (item.hype) { /* hype handled by caller */ }
      return { message: healed ? `Healed ${healed}` : 'Full health, wasted', used: true };
    }
    case 'treat':
      State.donut.treats += item.treats || 1;
      return { message: `+${item.treats || 1} Treats`, used: true };
    case 'credits':
      addCredits(item.credits || 0);
      return { message: `+${item.credits} ₲`, used: true };
    case 'boost': {
      if (item.maxHp) { p.maxHp += item.maxHp; p.hp += item.maxHp; }
      if (item.maxStamina) { p.maxStamina += item.maxStamina; p.stamina = p.maxStamina; }
      if (item.maxMana) { p.maxMana += item.maxMana; p.mana = p.maxMana; }
      if (item.maxShield) { p.maxShield += item.maxShield; p.shield = p.maxShield; }
      if (item.lifesteal) { p.lifesteal = (p.lifesteal || 0) + item.lifesteal; }
      return { message: `${item.name} installed`, used: true };
    }
    default:
      return { message: 'Nothing happened', used: false };
  }
}

export function tierName(t) { return TIERS[t] || 'COMMON'; }
export function tierColor(t) { return CFG.loot.tierColor[t] || '#9aa0a6'; }

export { WEAPONS, SPELLS, CONSUMABLES, BOOSTS };
