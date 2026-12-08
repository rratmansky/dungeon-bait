/* Post effects, all CSS.

   The composer (bloom) belongs to main.js, so this lane gets its expensive
   look from the compositor instead: film grain, a moving scanline shimmer, a
   blood-on-lens vignette that thickens as your health drops, directional hit
   flashes, and ad-break letterboxing. Every one of them animates opacity or
   transform only, so they cost the GPU a couple of layers and nothing else.

   Imported for its side effect by js/fx/particles.js — main.js already imports
   that, and this lane may not edit main.js. The DOM guard keeps it from
   building the layer twice. */

import { bus } from '../core/events.js';
import { State } from '../state.js';

const LAYER_ID = 'fx-layer';

/* film grain needs noise, and binary assets are banned, so draw some. This is
   a 128px tile stretched over the screen; the animation below only moves it. */
function grainDataURL() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = 120 + Math.random() * 135;
    d[i] = v; d[i + 1] = v; d[i + 2] = v;
    d[i + 3] = 26 + Math.random() * 60;
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

function build() {
  if (typeof document === 'undefined') return false;
  const app = document.getElementById('app') || document.body;
  if (!app) return false;
  if (document.getElementById(LAYER_ID)) return true;

  const layer = document.createElement('div');
  layer.id = LAYER_ID;
  layer.setAttribute('aria-hidden', 'true');
  layer.innerHTML = `
    <div class="fx-grain"></div>
    <div class="fx-shimmer"></div>
    <div class="fx-lens"></div>
    <div class="fx-hut"></div>
    <div class="fx-bar fx-bar-top"></div>
    <div class="fx-bar fx-bar-bottom"></div>`;
  app.appendChild(layer);

  const grain = layer.querySelector('.fx-grain');
  if (grain) grain.style.backgroundImage = `url("${grainDataURL()}")`;
  return true;
}

if (build()) {
  const body = document.body;
  const hpBuckets = { low: false, crit: false };
  let hutTimer = 0;

  /* health is polled, not tracked: four reads a second of two numbers, and the
     DOM is only touched when a bucket actually changes. */
  function watchHealth() {
    const p = State.player;
    if (!p) return;
    const ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;
    const low = ratio < 0.45;
    const crit = ratio < 0.2;
    if (low !== hpBuckets.low) {
      hpBuckets.low = low;
      body.classList.toggle('lowhp', low);
    }
    if (crit !== hpBuckets.crit) {
      hpBuckets.crit = crit;
      body.classList.toggle('critical', crit);
    }
    // a new run has to look alive again
    if (State.phase === 'playing' && body.classList.contains('fx-dead')) {
      body.classList.remove('fx-dead');
    }
  }
  setInterval(watchHealth, 250);
  watchHealth();

  /* a hit from the left should read as coming from the left. The smoke is in
     the 3D particles; this is the screen-space echo of it. */
  bus.on('fx:playerhut', ({ from }) => {
    if (!from) return;
    const p = window.__DUNGEON_BAIT__?.player;
    if (!p || !p.pos) return;
    const dx = from.x - p.pos.x;
    const dz = from.z - p.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    const yaw = p.yaw || 0;
    // player-space basis: forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
    const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / len;
    const fwd = (-dx * Math.sin(yaw) - dz * Math.cos(yaw)) / len;
    let cls = 'fx-hut-front';
    if (Math.abs(side) >= Math.abs(fwd)) cls = side > 0 ? 'fx-hut-right' : 'fx-hut-left';
    else if (fwd < 0) cls = 'fx-hut-back';

    body.classList.remove('fx-hut-left', 'fx-hut-right', 'fx-hut-front', 'fx-hut-back');
    void body.offsetWidth;                    // restart the animation
    body.classList.add(cls);
    clearTimeout(hutTimer);
    hutTimer = setTimeout(() => body.classList.remove(cls), 320);
  });

  // low health should not need the 3D scene to be alarming: it also tints.
  bus.on('player:die', () => body.classList.add('fx-dead'));
  bus.on('run:over', () => body.classList.add('fx-dead'));
}
