/* Directional damage indicators: an arc at the screen edge in the direction the
   hit came from. The single most useful thing a first-person game can draw,
   because it turns "I am losing health" into "there is something behind me". */

import { bus } from '../core/events.js';
import { State } from '../state.js';

const MAX = 5;

export class DamageIndicator {
  constructor(host, player) {
    this.player = player;
    this.el = document.createElement('div');
    this.el.id = 'dmg-dir';
    host.appendChild(this.el);
    this.items = [];

    bus.on('fx:playerhut', ({ from }) => this.spawn(from));
    bus.on('player:damage', ({ amount }) => { if (amount >= 16) this.flash(); });
  }

  spawn(from) {
    if (!from) return;
    const p = this.player;
    const dx = from.x - p.pos.x;
    const dz = from.z - p.pos.z;
    if (!dx && !dz) return;

    // decompose the direction to the attacker onto the player's own axes
    const yaw = p.yaw;
    const ahead = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
    const rightC = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
    const deg = Math.atan2(rightC, ahead) * 180 / Math.PI;

    const item = document.createElement('div');
    item.className = 'dmg-arc';
    item.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    this.el.appendChild(item);
    this.items.push({ el: item, t: 0, life: 1.15 });
    while (this.items.length > MAX) this.items.shift().el.remove();
    requestAnimationFrame(() => item.classList.add('in'));
  }

  flash() {
    const f = document.getElementById('flash');
    if (!f) return;
    f.style.background = '#c8342b';
    f.style.transition = 'none';
    f.style.opacity = '0.15';
    requestAnimationFrame(() => {
      f.style.transition = 'opacity 0.22s ease-out';
      f.style.opacity = '0';
    });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) { it.el.remove(); this.items.splice(i, 1); continue; }
      it.el.style.opacity = String(1 - k);
    }
    void State;
  }
}
