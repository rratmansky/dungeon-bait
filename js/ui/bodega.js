/* THE BODEGA — the between-floors shop.
   A bored contractor sells you things that were already yours. */

import { State, addCredits } from '../state.js';
import { rollBox, applyItem, tierName, tierColor } from '../systems/loot.js';
import { escapeHtml } from './narrator.js';
import { bus } from '../core/events.js';
import { WEAPONS, SPELLS } from '../systems/loot.js';

const host = () => document.getElementById('screens');

const KEEPER = ['MARGO', 'BEV', 'OTTO', 'SUNNIE'];

function priceFor(kind, floor) {
  const base = { heal: 34, treats: 48, weapon: 110, spell: 130, hp: 95, mana: 85, shield: 100, scroll: 160 };
  return Math.round((base[kind] || 60) * (1 + (floor - 1) * 0.28));
}

let stock = [];
let keeper = 'MARGO';

export const Bodega = {
  open(floor, onLeave) {
    keeper = KEEPER[Math.floor(Math.random() * KEEPER.length)];
    stock = buildStock(floor);
    this._onLeave = onLeave;
    this.render();
  },

  render() {
    const floor = State.floor;
    const credits = Math.round(State.player.credits);
    const rows = stock.map((s, i) => {
      const afford = credits >= s.price;
      const sold = s.sold;
      return `
        <button class="shop-row ${afford && !sold ? '' : 'disabled'} ${sold ? 'sold' : ''}" data-buy="${i}" ${sold || !afford ? 'disabled' : ''}>
          <span class="shop-name">${escapeHtml(s.name)}</span>
          <span class="shop-desc">${escapeHtml(s.desc)}</span>
          <span class="shop-price">${sold ? 'SOLD' : `₲${s.price}`}</span>
        </button>`;
    }).join('');

    host().innerHTML = `
      <div class="panel panel-shop">
        <div class="shop-head">
          <div>
            <div class="shop-brand">THE BODEGA · FLOOR ${floor} LANDING</div>
            <h2>${keeper}'S ODEON</h2>
          </div>
          <div class="shop-wallet">₲${credits}</div>
        </div>
        <div class="shop-note">"Everything here is technically salvage. So is everyone still breathing."</div>
        <div class="shop-list">${rows}</div>
        <div class="panel-actions">
          <button class="btn btn-primary" data-act="shopleave">DESCEND</button>
        </div>
      </div>`;

    host().className = 'screens show shop';
    host().classList.remove('hidden');
    host().querySelectorAll('[data-buy]').forEach((btn) => {
      btn.addEventListener('click', () => this.buy(Number(btn.dataset.buy)));
    });
  },

  buy(i) {
    const s = stock[i];
    if (!s || s.sold) return;
    if (State.player.credits < s.price) {
      bus.emit('sfx', { name: 'deny' });
      return;
    }
    addCredits(-s.price);
    s.apply();
    s.sold = true;
    bus.emit('sfx', { name: 'boxopen' });
    bus.emit('shop:buy', { item: s.name, price: s.price });
    this.render();
  },

  leave() {
    host().classList.add('hidden');
    host().className = 'screens hidden';
    this._onLeave?.();
  },
};

function buildStock(floor) {
  const rng = () => Math.random();
  const weapon = WEAPONS.slice(0, 6)[Math.floor(rng() * Math.min(6, 3 + floor))] || WEAPONS[2];
  const spell = SPELLS[Math.floor(rng() * Math.min(SPELLS.length, 2 + floor))] || SPELLS[0];
  return [
    {
      name: 'FIELD DRESSING',
      desc: 'Full heal. Industrial. Cold hands.',
      price: priceFor('heal', floor),
      apply: () => { State.player.hp = State.player.maxHp; State.player.shield = State.player.maxShield; },
    },
    {
      name: 'CHURU ×4',
      desc: 'Treats. Waffle will pretend she does not care.',
      price: priceFor('treats', floor),
      apply: () => { State.donut.treats += 4; },
    },
    {
      name: weapon.name.toUpperCase(),
      desc: `${weapon.damage} dmg · ${weapon.rate}s swing · ${weapon.flavor}`,
      price: priceFor('weapon', floor),
      apply: () => applyItem({ ...weapon, kind: 'weapon', tier: Math.min(4, 1 + floor) }),
    },
    {
      name: spell.name.toUpperCase(),
      desc: `${spell.damage} dmg · ${spell.cost} mana · ${spell.color ? 'channeled' : ''}`,
      price: priceFor('spell', floor),
      apply: () => applyItem({ ...spell, kind: 'spell', tier: Math.min(4, 1 + floor) }),
    },
    {
      name: 'REINFORCED VENTRICLE',
      desc: '+20 max health, permanently, until you die.',
      price: priceFor('hp', floor),
      apply: () => { State.player.maxHp += 20; State.player.hp = State.player.maxHp; },
    },
    {
      name: 'CORTEX BATTERY',
      desc: '+15 max mana. Licensed magic.',
      price: priceFor('mana', floor),
      apply: () => { State.player.maxMana += 15; State.player.mana = State.player.maxMana; },
    },
    {
      name: 'BODYGUARD PLATE',
      desc: '+35 shield. Absorbs damage and liability.',
      price: priceFor('shield', floor),
      apply: () => { State.player.maxShield += 35; State.player.shield = State.player.maxShield; },
    },
    {
      name: 'CONTRACT VETO',
      desc: 'Tear up your sponsor contract. Freedom, priced.',
      price: priceFor('scroll', floor),
      apply: () => { State.contract = null; State.flags.hypeDecayMult = 1; },
    },
  ];
}

export { priceFor, tierName, tierColor, rollBox };
