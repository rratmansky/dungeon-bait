/* Full-screen states: title, pause, death + highlight reel, floor cards. */

import { State } from '../state.js';
import { CFG } from '../core/config.js';
import { getMeta } from '../core/save.js';
import { themeFor } from '../world/themes.js';
import { escapeHtml } from './narrator.js';

const host = () => document.getElementById('screens');


/* ------------------------------------------------------------------ green room */

const UPGRADES = [
  { id: 'hpBonus', name: 'CONDITIONING', desc: '+20 max health, every run, forever.', max: 4, cost: (l) => 180 + l * 160 },
  { id: 'waffleLives', name: 'INSURANCE (CAT)', desc: 'Duchess Waffle starts with one more life.', max: 3, cost: (l) => 220 + l * 220 },
  { id: 'startingTier', name: 'SALVAGE RIGHTS', desc: 'Start every run with a better weapon.', max: 3, cost: (l) => 200 + l * 200 },
  { id: 'manaCap', name: 'CORTEX LEASE', desc: '+15 max mana, permanently licensed.', max: 3, cost: (l) => 160 + l * 140 },
  { id: 'startTreats', name: 'SNACK CONTRACT', desc: 'Start every run with one more Treat.', max: 3, cost: (l) => 140 + l * 120 },
  { id: 'reroll', name: 'THE FINE PRINT', desc: 'One free box reroll per run.', max: 2, cost: (l) => 260 + l * 300 },
];

const GreenRoom = {
  list() { return UPGRADES; },
  costOf(u, level) { return u.cost(level); },
};

let handlers = {};

export const Screens = {
  init(h) {
    handlers = h;
    document.addEventListener('click', (e) => {
      const up = e.target.closest('[data-buy-up]');
      if (up && !up.disabled) {
        handlers.buyUpgrade?.(Number(up.dataset.buyUp));
        return;
      }
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      handlers[btn.dataset.act]?.(btn.dataset);
    });
  },

  get open() { return !host().classList.contains('hidden'); },

  hide() {
    const el = host();
    el.classList.remove('show');
    el.innerHTML = '';
    el.classList.add('hidden');
  },

  show(html, cls = '') {
    const el = host();
    el.innerHTML = html;
    el.className = `screens show ${cls}`;
    el.classList.remove('hidden');
  },

  title() {
    const meta = getMeta();
    this.show(`
      <div class="title-wrap">
        <div class="title-mark">GRAVEX INTERSTELLAR PRESENTS</div>
        <h1 class="game-title">DUNGEON<span>BAIT</span></h1>
        <div class="title-sub">NINE FLOORS. ONE CAT. FOUR HUNDRED BILLION VIEWERS.</div>

        <div class="title-menu">
          <button class="btn btn-primary" data-act="start">ENTER THE CRAWL</button>
          <button class="btn" data-act="help">HOW TO PLAY</button>
          <button class="btn" data-act="greenroom">THE GREEN ROOM</button>
          <button class="btn" data-act="records">RECORDS</button>
          <button class="btn" data-act="wipe">ERASE MY RECORD</button>
        </div>

        <div class="title-stats">
          <div><b>${meta.bestFloor || 0}</b><span>DEEPEST FLOOR</span></div>
          <div><b>${meta.runs || 0}</b><span>ATTEMPTED RUNS</span></div>
          <div><b>${meta.totalKills || 0}</b><span>TOTAL BODYCOUNT</span></div>
          <div><b>${Math.round(meta.fame || 0)}</b><span>FAME BANKED</span></div>
        </div>

        <div class="title-foot">
          The AI is watching. Try to be interesting.
        </div>
      </div>
    `, 'title');
  },

  records() {
    const m = getMeta();
    const deaths = (m.deaths || []).slice(0, 8);
    const rows = deaths.map((d, i) => `
      <div class="rec-row">
        <i>${String(i + 1).padStart(2, '0')}</i>
        <b>FLOOR ${d.floor || 1}</b>
        <span>${escapeHtml(d.cause || 'unknown')}</span>
        <em>${d.kills || 0} kills · ${Math.round(d.hype || 0)} hype · ${Math.round(d.fame || 0)} fame</em>
      </div>`).join('') || '<div class="rec-row empty">No runs recorded. The AI has nothing to say about you yet.</div>';

    this.show(`
      <div class="panel panel-wide">
        <h2>THE RECORD</h2>
        <div class="rec-grid">
          <div><b>${m.bestFloor || 0}</b><span>DEEPEST FLOOR</span></div>
          <div><b>${m.wins || 0}</b><span>SEASONS CLEARED</span></div>
          <div><b>${m.runs || 0}</b><span>RUNS</span></div>
          <div><b>${m.totalKills || 0}</b><span>TOTAL BODYCOUNT</span></div>
          <div><b>${Math.round(m.bestHype || 0)}</b><span>PEAK HYPE</span></div>
          <div><b>${Math.round(m.fame || 0)}</b><span>FAME BANKED</span></div>
        </div>
        <h3>LAST RUNS</h3>
        <div class="rec-list">${rows}</div>
        <div class="panel-actions"><button class="btn btn-primary" data-act="title">BACK</button></div>
      </div>`, 'records');
  },

  greenRoom() {
    Screens._upgrades = UPGRADES;
    const m = getMeta();
    const fame = Math.round(m.fame || 0);
    const rows = UPGRADES.map((u, i) => {
      const level = m.unlocks?.[u.id] || 0;
      const maxed = level >= u.max;
      const cost = maxed ? 0 : u.cost(level);
      const afford = fame >= cost && !maxed;
      const pips = Array.from({ length: u.max }, (_, k) => `<i class="${k < level ? 'on' : ''}"></i>`).join('');
      return `
        <button class="up-row ${maxed ? 'maxed' : ''} ${afford ? '' : 'cant'}" data-buy-up="${i}" ${maxed || !afford ? 'disabled' : ''}>
          <span class="up-name">${u.name}</span>
          <span class="up-desc">${u.desc}</span>
          <span class="up-pips">${pips}</span>
          <span class="up-cost">${maxed ? 'MAX' : `${cost} FAME`}</span>
        </button>`;
    }).join('');

    this.show(`
      <div class="panel panel-wide greenroom">
        <div class="gr-head">
          <div>
            <div class="gr-brand">THE GREEN ROOM · BETWEEN SEASONS</div>
            <h2>SPEND YOUR FAME</h2>
          </div>
          <div class="gr-fame">${fame}<span>FAME</span></div>
        </div>
        <p class="gr-note">Producers keep a percentage of your death. This is where they pretend it was an investment.</p>
        <div class="up-list">${rows}</div>
        <div class="panel-actions"><button class="btn btn-primary" data-act="title">BACK</button></div>
      </div>`, 'greenroom');
  },

  help(from = 'title') {
    this._helpFrom = from;
    this.show(`
      <div class="panel panel-wide">
        <h2>HOW TO DIE WELL</h2>
        <div class="help-grid">
          <div class="help-col">
            <h3>MOVEMENT</h3>
            <ul>
              <li><kbd>W A S D</kbd> move</li>
              <li><kbd>Mouse</kbd> look (click the game to capture)</li>
              <li><kbd>Shift</kbd> sprint, burns stamina</li>
              <li><kbd>Space</kbd> dodge roll — brief invulnerability</li>
              <li><kbd>Tab</kbd> map &nbsp; <kbd>Esc</kbd> pause</li>
            </ul>
            <h3>VIOLENCE</h3>
            <ul>
              <li><kbd>LMB</kbd> swing whatever you are holding</li>
              <li><kbd>RMB</kbd> cast, costs mana</li>
              <li><kbd>E</kbd> open a box, sign a contract, descend</li>
              <li><kbd>Q</kbd> Waffle's orders &nbsp; <kbd>T</kbd> feed a Treat</li>
              <li><kbd>F</kbd> unleash CARNAGE when the meter is full</li>
              <li><kbd>G</kbd> WORK THE CROWD (spikes hype, spawns company)</li>
            </ul>
          </div>
          <div class="help-col">
            <h3>THE AUDIENCE IS A WEAPON</h3>
            <p>Everything you do is worth <b>Hype</b>: kills, close calls, showboating.
            Hype pays out in sponsor gifts and viewers. It also tells the AI Director
            to make your floor worse — more spawns, elites, and commercial breaks.</p>
            <p>Play too safe and hype bleeds away, then the <b>Cleanup Crew</b> comes to
            repossess your loot. There is no comfortable middle. There is only how you
            want to be remembered.</p>
            <h3>THE AI ASKS FOR THINGS</h3>
            <p>Every so often the audience makes a request — kill three things in fifty
            seconds, take no damage for twenty, work the crowd three times. Do it and
            they pay in credits, hype or a box. Ignore it and they get bored and say so.</p>
            <h3>WAFFLE</h3>
            <p>A tortoiseshell Persian with opinions. Keep her attitude up and she fights
            better. She has nine lives, and each one costs more Treats than the last.</p>
          </div>
        </div>
        <div class="panel-actions"><button class="btn btn-primary" data-act="back">BACK</button></div>
      </div>
    `, 'help');
  },

  pause() {
    this.show(`
      <div class="panel">
        <h2>PIT STOP</h2>
        <p class="dim">The cameras are still rolling.</p>
        <div class="panel-actions col">
          <button class="btn btn-primary" data-act="resume">RESUME</button>
          <button class="btn" data-act="settings">SETTINGS</button>
          <button class="btn" data-act="help">HOW TO PLAY</button>
          <button class="btn btn-danger" data-act="abandon">ABANDON RUN</button>
        </div>
      </div>
    `, 'pause');
  },

  settings() {
    const m = getMeta();
    const s = m.settings;
    const row = (id, label, min, max, step, val, suffix = '') => `
      <label class="set-row">
        <span>${label}</span>
        <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" data-act="set" />
        <b id="${id}-val">${val}${suffix}</b>
      </label>`;
    this.show(`
      <div class="panel panel-wide">
        <h2>SETTINGS</h2>
        <div class="set-grid">
          ${row('set-sens', 'MOUSE SENSITIVITY', 0.2, 3, 0.05, s.sens)}
          ${row('set-vol', 'VOLUME', 0, 1, 0.05, s.volume)}
          ${row('set-bloom', 'BLOOM', 0, 1, 0.05, s.bloom ?? 1)}
        </div>
        <label class="set-row set-check">
          <span>INVERT LOOK</span>
          <input type="checkbox" id="set-invert" data-act="setc" ${s.invertY ? 'checked' : ''} />
        </label>
        <div class="panel-actions">
          <button class="btn btn-primary" data-act="resume">BACK</button>
          <button class="btn" data-act="help">HOW TO PLAY</button>
        </div>
      </div>
    `, 'settings');
    const bind = (id, key) => {
      const el = document.getElementById(id);
      const out = document.getElementById(`${id}-val`);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = Number(el.value);
        if (out) out.textContent = `${v}`;
        handlers.setting?.(key, v);
      });
    };
    bind('set-sens', 'sens');
    bind('set-vol', 'volume');
    bind('set-bloom', 'bloom');
    const inv = document.getElementById('set-invert');
    if (inv) inv.addEventListener('change', () => handlers.setting?.('invertY', inv.checked));
  },

  floorCard(index, cb) {
    const t = themeFor(index);
    this.show(`
      <div class="floor-card">
        <div class="fc-num">FLOOR ${index}</div>
        <div class="fc-name">${escapeHtml(t.name)}</div>
        <div class="fc-tag">${escapeHtml(t.tagline)}</div>
        <div class="fc-time">COLLAPSE IN ${(() => {
          const lim = State._nextFloorLimit || State.floorLimit;
          return `${Math.floor(lim / 60)}:${String(Math.round(lim % 60)).padStart(2, '0')}`;
        })()}</div>
      </div>
    `, 'floorcard');
    setTimeout(() => { this.hide(); cb?.(); }, 2100);
  },

  death(summary) {
    const meta = getMeta();
    const reel = summary.reel || [];
    this.show(`
      <div class="death-wrap">
        <div class="death-kicker">RUN TERMINATED — FLOOR ${summary.floor}</div>
        <h1 class="death-title">YOU HAVE BEEN<br><span>RECYCLED</span></h1>
        <div class="death-cause">cause of death: ${escapeHtml(summary.cause || 'misadventure')}</div>

        <div class="reel">
          <div class="reel-head">HIGHLIGHT REEL</div>
          ${reel.map((r, i) => `<div class="reel-line"><i>0${i + 1}</i><span>${escapeHtml(r)}</span></div>`).join('') || '<div class="reel-line"><i>01</i><span>You were not interesting enough to broadcast.</span></div>'}
        </div>

        ${summary.rivals && summary.rivals.length ? `
        <div class="reel" style="border-left-color:var(--red)">
          <div class="reel-head" style="color:var(--red)">STILL BREATHING — TOP OF THE LEADERBOARD</div>
          ${summary.rivals.map((r, i) => `<div class="reel-line"><i>0${i + 1}</i><span>${escapeHtml(r.name)} — ${Math.round(r.kills)} kills</span></div>`).join('')}
        </div>` : ''}

        <div class="death-stats">
          <div><b>${summary.kills}</b><span>KILLS</span></div>
          <div><b>${Math.round(summary.hype)}</b><span>PEAK HYPE</span></div>
          <div><b>${Math.round(summary.fame)}</b><span>FAME EARNED</span></div>
          <div><b>${summary.rank ? `#${summary.rank}` : '—'}</b><span>FINAL RANK</span></div>
        </div>

        ${Screens._canPetition ? `
        <div class="petition">
          <div class="petition-note">One appeal per run. The AI is listening, and it is smug about it.</div>
          <button class="btn btn-petition" data-act="petition">PETITION THE AI — ${summary.petitionCost} FAME</button>
        </div>` : ''}

        <div class="panel-actions">
          <button class="btn btn-primary" data-act="start">CRAWL AGAIN</button>
          <button class="btn" data-act="title">MAIN MENU</button>
        </div>
      </div>
    `, 'death');
  },

  victory(summary) {
    const meta = getMeta();
    this.show(`
      <div class="death-wrap victory">
        <div class="death-kicker" style="color:var(--gold)">SEASON FINALE — FLOOR 9 CLEARED</div>
        <h1 class="death-title">YOU ARE<br><span style="color:var(--gold)">STILL ALIVE</span></h1>
        <div class="death-cause">Statistically improbable. Commercially excellent.</div>

        <div class="reel" style="border-left-color:var(--gold)">
          <div class="reel-head" style="color:var(--gold)">FINAL TAPE</div>
          ${(summary.reel || []).map((r, i) => `<div class="reel-line"><i>0${i + 1}</i><span>${escapeHtml(r)}</span></div>`).join('')}
        </div>

        <div class="death-stats">
          <div><b>${summary.kills}</b><span>BODYCOUNT</span></div>
          <div><b>${Math.round(summary.hype)}</b><span>PEAK HYPE</span></div>
          <div><b>${Math.round(summary.fame)}</b><span>FAME EARNED</span></div>
          <div><b>${summary.rank ? `#${summary.rank}` : '—'}</b><span>FINAL RANK</span></div>
        </div>

        <div class="panel-actions">
          <button class="btn btn-primary" data-act="start">CRAWL AGAIN</button>
          <button class="btn" data-act="title">MAIN MENU</button>
        </div>
      </div>`, 'death victory');
  },

  toBodega() {},
};

export { CFG };
