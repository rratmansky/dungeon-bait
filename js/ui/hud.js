/* HUD: reads State, writes DOM. Throttled — this runs at 12Hz, not 120. */

import { State } from '../state.js';
import { CFG } from '../core/config.js';
import { bus } from '../core/events.js';
import { tickFeed } from './narrator.js';

const $ = (id) => document.getElementById(id);

const els = {};
function bind() {
  for (const id of [
    'hud-floor', 'hud-timer', 'hud-level', 'hud-credits', 'hud-kills', 'hud-fame',
    'hud-viewers-num', 'hype-bar', 'hype-label', 'bar-hp', 'txt-hp', 'bar-mana', 'txt-mana',
    'bar-stam', 'bar-shield', 'txt-shield', 'bar-carnage', 'bar-waffle', 'wafl-lives',
    'wafl-mode', 'wafl-attitude', 'loadout-melee', 'loadout-spell', 'hud-timer-chip',
    'contract-pip', 'hud-waffle', 'hitmarker', 'prompt', 'vignette',
  ]) els[id] = $(id);
}

let last = 0;
let hitmarkerT = 0;
let damageFlashT = 0;

export const HUD = {
  init() {
    bind();
    bus.on('ui:hitmarker', ({ crit }) => {
      hitmarkerT = 0.16;
      const el = els['hitmarker'];
      if (!el) return;
      el.classList.toggle('crit', !!crit);
      el.classList.add('on');
      clearTimeout(el._t);
      el._t = setTimeout(() => el.classList.remove('on'), 120);
    });
    bus.on('player:damage', () => { damageFlashT = 0.35; });
    bus.on('player:melee', () => {
      const c = $('crosshair');
      if (!c) return;
      c.classList.remove('swing');
      void c.offsetWidth;
      c.classList.add('swing');
    });
    bus.on('player:cast', () => {
      const c = $('crosshair');
      if (!c) return;
      c.classList.remove('cast');
      void c.offsetWidth;
      c.classList.add('cast');
    });
    bus.on('hype:tier', ({ tier }) => {
      const el = $('hype-label');
      if (el) {
        el.textContent = CFG.hype.tierNames[tier];
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
      }
    });
  },

  update(dt) {
    hitmarkerT = Math.max(0, hitmarkerT - dt);
    damageFlashT = Math.max(0, damageFlashT - dt);

    // damage vignette decays smoothly
    const v = $('vignette');
    if (v) {
      // while the floor is being eaten the stylesheet owns the vignette
      if (document.body.classList.contains('collapsing')) v.style.opacity = '';
      else v.style.opacity = String(Math.min(1, damageFlashT * 2.2) * 0.9);
    }

    tickFeed();

    last += dt;
    if (last < 0.08) return;
    last = 0;

    const p = State.player;
    const d = State.donut;

    set('hud-floor', State.floor);
    set('hud-level', p.level);
    set('hud-credits', Math.round(p.credits));
    set('hud-kills', State.run.kills);
    set('hud-fame', Math.round(State.run.fame));

    // timer
    const t = Math.max(0, State.floorTime);
    const mm = Math.floor(t / 60), ss = Math.floor(t % 60);
    set('hud-timer', `${mm}:${String(ss).padStart(2, '0')}`);
    const chip = els['hud-timer-chip'];
    if (chip) {
      chip.classList.toggle('danger', t < 45);
      chip.classList.toggle('collapsing', State.collapsing);
    }

    // vitals
    bar('bar-hp', p.hp / p.maxHp);
    set('txt-hp', `${Math.ceil(p.hp)}/${Math.round(p.maxHp)}`);
    bar('bar-mana', p.mana / p.maxMana);
    set('txt-mana', `${Math.floor(p.mana)}/${Math.round(p.maxMana)}`);
    bar('bar-stam', p.stamina / p.maxStamina);
    bar('bar-carnage', p.carnage / p.maxCarnage);
    els['bar-carnage']?.parentElement?.classList.toggle('ready', p.carnage >= p.maxCarnage);
    const shieldWrap = els['bar-shield']?.parentElement;
    if (shieldWrap) {
      shieldWrap.style.display = p.maxShield > 0 ? '' : 'none';
      if (p.maxShield > 0) { bar('bar-shield', p.shield / p.maxShield); set('txt-shield', `${Math.ceil(p.shield)}`); }
    }

    // hype
    const hp = p.hype / CFG.hype.max;
    const hb = els['hype-bar']?.firstElementChild;
    if (hb) hb.style.width = `${Math.round(hp * 100)}%`;
    set('hype-label', CFG.hype.tierNames[p.hypeTier]);

    // viewers: starts at a humble 40k, ends in the hundred-billions
    // steep curve: a humble crowd early, four hundred billion at ALL EYES
    const hf = Math.pow(p.hype / CFG.hype.max, 5);
    const viewers = CFG.hype.viewerBase + CFG.hype.viewerMax * hf;
    set('hud-viewers-num', formatNumber(viewers));

    // companion
    bar('bar-waffle', d.alive ? d.hp / d.maxHp : 0);
    set('wafl-lives', `♥×${d.lives}`);
    set('wafl-mode', d.mode.toUpperCase());
    set('wafl-attitude', attitudeLabel(d.attitude));
    const w = els['hud-waffle'];
    if (w) {
      w.classList.toggle('sulking', d.attitude < 25);
      w.classList.toggle('dead', !d.alive);
    }

    // loadout
    loadout('loadout-melee', p.weapon, 'LMB');
    loadout('loadout-spell', p.spell, 'RMB');

    // rank on the leaderboard
    if (State._rank) set('hud-rank', `#${State._rank.rank} / ${State._rank.alive}`);

    // audience request
    const questEl = $('hud-quest');
    const q = State._quest;
    if (questEl) {
      questEl.classList.toggle('off', !q);
      if (q) {
        $('q-text').textContent = q.label;
        const frac = q.id === 'untouched'
          ? q.progress / q.target
          : q.progress / q.target;
        $('q-fill').style.width = `${Math.min(100, frac * 100).toFixed(0)}%`;
        $('q-time').textContent = `${Math.max(0, Math.ceil(q.timeLeft))}s`;
        questEl.classList.toggle('urgent', q.timeLeft < 10);
      }
    }

    // warden bar
    const warden = State._warden;
    const bossBarEl = $('bossbar');
    if (bossBarEl) {
      const show = !!(warden && warden.alive && warden.hp < warden.maxHp && State._wardenVisible);
      bossBarEl.classList.toggle('off', !show);
      if (show) {
        const f = Math.max(0, warden.hp / warden.maxHp);
        $('boss-fill').style.width = `${(f * 100).toFixed(1)}%`;
        $('boss-fill').classList.toggle('low', f < 0.34);
        $('boss-name').textContent = warden.def.name.toUpperCase();
        $('boss-tag').textContent = `FLOOR ${State.floor}`;
        $('boss-sub').textContent = warden.phase ? `PHASE ${warden.phase}` : 'ENCOUNTERED';
      }
    }

    // floor anomalies
    const anom = els['hud-anomalies'] || (els['hud-anomalies'] = document.getElementById('hud-anomalies'));
    if (anom) {
      const names = State.flags.anomalyNames || [];
      const joined = names.join('|');
      if (anom.dataset.last !== joined) {
        anom.dataset.last = joined;
        anom.innerHTML = names.map((n) => `<span class="anom">${n}</span>`).join('');
      }
    }

    // contract pip
    const pip = els['contract-pip'];
    if (pip) {
      if (State.contract) {
        pip.textContent = State.contract.short || State.contract.name;
        pip.classList.add('on');
        pip.title = State.contract.blurb || '';
      } else {
        pip.textContent = '';
        pip.classList.remove('on');
      }
    }
  },
};

function loadout(id, item, key) {
  const el = document.getElementById(id);
  if (!el) return;
  const nameEl = el.querySelector('.slot-name');
  const extra = el.querySelector('.slot-extra');
  if (nameEl) nameEl.textContent = item ? item.name : '—';
  if (extra) {
    if (item?.durability !== undefined && Number.isFinite(item.durability)) {
      extra.textContent = `dur ${Math.max(0, Math.round(item.durability))}`;
    } else if (item?.cooldown) {
      extra.textContent = `${item.cost} mana`;
    } else extra.textContent = '';
  }
  void key;
}

function set(id, v) {
  const el = els[id] || (els[id] = document.getElementById(id));
  if (el && el.textContent !== String(v)) el.textContent = v;
}

function bar(id, frac) {
  const el = els[id] || (els[id] = document.getElementById(id));
  if (!el) return;
  const f = Math.max(0, Math.min(1, frac || 0));
  el.style.width = `${(f * 100).toFixed(1)}%`;
  el.classList.toggle('low', f < 0.25);
}

function formatNumber(n) {
  if (n >= 1e12) return `${(n / 1e12).toFixed(2)}T`;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}K`;
  return `${Math.round(n)}`;
}

function attitudeLabel(a) {
  if (a >= 85) return 'adoring';
  if (a >= 65) return 'pleased';
  if (a >= 45) return 'fine';
  if (a >= 25) return 'unimpressed';
  return 'sulking';
}

export { formatNumber };
