/* The loot box screen. A box is a slot machine with a signature on it. */

import { rollBox, applyItem, tierName, tierColor } from '../systems/loot.js';
import { escapeHtml } from './narrator.js';
import { bus } from '../core/events.js';
import { addHype, State } from '../state.js';

const overlay = () => document.getElementById('box-overlay');

export const BoxUI = {
  open: false,
  onClose: null,

  isOpen() { return this.open; },

  present(tier, { onDone } = {}) {
    this.open = true;
    // remember the run's original completion callback; rerolls re-enter present()
    if (onDone) this._done = onDone;
    this.onClose = this._done || onDone;
    const el = overlay();
    el.classList.remove('hidden');
    el.classList.add('show');
    const col = tierColor(tier);
    el.innerHTML = `
      <div class="box-panel">
        <div class="box-head" style="--tier:${col}">
          <span class="box-tier">${tierName(tier)} BOX</span>
          <span class="box-sub">unclaimed property of GRAVEX INTERSTELLAR</span>
        </div>
        <div class="box-body">
          <button class="box-choice" data-mode="plain">
            <b>OPEN IT</b>
            <i>${tierName(tier)}-tier contents. Safe. Unmemorable.</i>
          </button>
          <button class="box-choice sellout" data-mode="sellout">
            <b>SELL OUT</b>
            <i>${tierName(Math.min(4, tier + 1))}-tier item, branded. The audience will know.</i>
          </button>
          ${(State.flags.rerolls || 0) > 0 ? `
          <button class="box-choice reroll" data-mode="reroll">
            <b>REROLL THE BOX</b>
            <i>${State.flags.rerolls} left this run. The contents change. The sponsor does not.</i>
          </button>` : ''}
        </div>
        <div class="box-foot">The AI is not judging you. Statistically it is judging you.</div>
      </div>`;
    el.querySelectorAll('.box-choice').forEach((b) => {
      b.addEventListener('click', () => {
        const mode = b.dataset.mode;
        if (mode === 'reroll') {
          State.flags.rerolls -= 1;
          bus.emit('sfx', { name: 'boxrattle' });
          // a reroll never downgrades: same tier, or one better
          const bumped = Math.min(4, tier + (Math.random() < 0.5 ? 0 : 1));
          this.present(Math.max(tier, bumped), { onDone: this._done });
          return;
        }
        this.reveal(tier, mode === 'sellout');
        this.reveal(tier, mode === 'sellout');
      });
    });
  },

  reveal(tier, sellOut) {
    const el = overlay();
    const item = rollBox({ tier, sellOut, seed: (Math.random() * 1e9) | 0 });
    const applied = applyItem(item);
    State.run.boxes += 1;
    if (sellOut) {
      addHype(10, 'sold out');
      if (item.curse) applyCurse(item);
    }
    bus.emit('sfx', { name: sellOut ? 'sellout' : 'boxopen' });
    bus.emit('box:opened', { item, sellOut });

    const col = tierColor(item.tier);
    const statLine = [
      item.damage ? `${item.damage} dmg` : null,
      item.heal ? `heals ${item.heal}` : null,
      item.credits ? `₲${item.credits}` : null,
      item.treats ? `${item.treats} treats` : null,
      item.speed ? `speed ${item.speed}` : null,
    ].filter(Boolean).join(' · ');

    el.innerHTML = `
      <div class="box-panel reveal">
        <div class="box-head" style="--tier:${col}">
          <span class="box-tier">${tierName(item.tier)}${item.sellOut ? ' · SPONSORED' : ''}</span>
          <span class="box-sub">${escapeHtml(item.blurb || 'property of GRAVEX INTERSTELLAR')}</span>
        </div>
        <div class="box-item" style="--tier:${col}">
          <div class="item-kind">${escapeHtml((item.kind || '').toUpperCase())}</div>
          <div class="item-name">${escapeHtml(item.name)}</div>
          ${statLine ? `<div class="item-stats">${escapeHtml(statLine)}</div>` : ''}
          <div class="item-flavor">${escapeHtml(item.flavor || '')}</div>
          ${item.curse ? `<div class="item-curse">SPONSOR TERMS: ${escapeHtml(curseText(item.curse))}</div>` : ''}
        </div>
        <div class="box-result">${escapeHtml(applied.message)}</div>
        <div class="panel-actions"><button class="btn btn-primary" data-done>TAKE IT</button></div>
      </div>`;
    el.querySelector('[data-done]').addEventListener('click', () => this.close());
  },

  close() {
    this.open = false;
    const el = overlay();
    el.classList.add('hidden');
    el.classList.remove('show');
    el.innerHTML = '';
    this.onClose?.();
    this.onClose = null;
  },
};

function curseText(curse) {
  const parts = [];
  if (curse.maxHp) parts.push(`${curse.maxHp > 0 ? '+' : ''}${curse.maxHp} max HP`);
  if (curse.maxMana) parts.push(`${curse.maxMana > 0 ? '+' : ''}${curse.maxMana} max mana`);
  if (curse.maxStamina) parts.push(`${curse.maxStamina > 0 ? '+' : ''}${curse.maxStamina} stamina`);
  if (curse.speed) parts.push(`${Math.round(curse.speed * 100)}% speed`);
  if (curse.damage) parts.push(`+${Math.round(curse.damage * 100)}% damage`);
  if (curse.crit) parts.push(`+${Math.round(curse.crit * 100)}% crit`);
  if (curse.hypeDecay) parts.push(`hype decays faster`);
  return parts.join(', ') || 'none';
}

function applyCurse(item) {
  const p = State.player;
  const c = item.curse;
  if (c.maxHp) { p.maxHp = Math.max(20, p.maxHp + c.maxHp); p.hp = Math.min(p.hp, p.maxHp); }
  if (c.maxMana) p.maxMana = Math.max(10, p.maxMana + c.maxMana);
  if (c.maxStamina) p.maxStamina = Math.max(20, p.maxStamina + c.maxStamina);
  if (c.speed) p.speedMult = (p.speedMult || 1) * (1 + c.speed);
  if (c.damage && State.player.weapon) State.player.weapon.damage = Math.round(State.player.weapon.damage * (1 + c.damage));
  if (c.crit && State.player.weapon) State.player.weapon.crit = (State.player.weapon.crit || 0) + c.crit;
  if (c.hypeDecay) State.flags.hypeDecayMult = (State.flags.hypeDecayMult || 1) * (1 + c.hypeDecay);
}

export { curseText };
