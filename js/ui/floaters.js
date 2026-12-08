/* Floating world-space numbers and labels: damage, heals, credits, "MISS".
   Projected to screen every frame, pooled DOM nodes — cheap and very legible. */

import * as THREE from 'three';
import { bus } from '../core/events.js';

const MAX = 40;
const V = new THREE.Vector3();

export class Floaters {
  constructor({ camera, host }) {
    this.camera = camera;
    this.host = host;
    this.items = [];
    this.pool = [];
    for (let i = 0; i < MAX; i++) {
      const el = document.createElement('div');
      el.className = 'floater';
      el.style.display = 'none';
      host.appendChild(el);
      this.pool.push(el);
    }
    this.wire();
  }

  wire() {
    bus.on('combat:hit', ({ pos, damage, crit }) => {
      if (!pos) return;
      this.spawn(pos.clone().setY(pos.y + 0.55), `${Math.round(damage)}`, {
        cls: crit ? 'crit' : 'dmg',
        size: crit ? 1.5 : 1,
        rise: 1.1,
      });
    });
    bus.on('player:heal', ({ amount }) => {
      this.spawnAtPlayer(`+${Math.round(amount)}`, 'heal');
    });
    bus.on('credits:change', ({ delta }) => {
      if (delta > 0) this.spawnAtPlayer(`+${Math.round(delta)} ₲`, 'credit');
    });
  }

  spawnAtPlayer(text, cls) {
    const p = window.__DUNGEON_BAIT__?.player?.pos;
    if (!p) return;
    this.spawn(new THREE.Vector3(p.x, 1.9, p.z), text, { cls, rise: 1.3, size: 0.9 });
  }

  spawn(pos, text, { cls = 'dmg', rise = 1, size = 1 } = {}) {
    const el = this.pool.find((e) => e.style.display === 'none') || this.items[0]?.el;
    if (!el) return;
    const item = this.items.find((i) => i.el === el) || { el };
    if (!this.items.includes(item)) this.items.push(item);
    item.pos = pos;
    item.age = 0;
    item.life = 0.85;
    item.rise = rise;
    item.size = size;
    item.drift = (Math.random() - 0.5) * 0.6;
    el.textContent = text;
    el.className = `floater ${cls}`;
    el.style.display = 'block';
    el.style.opacity = '1';
  }

  update(dt) {
    const w = window.innerWidth, h = window.innerHeight;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = it.age / it.life;
      if (t >= 1) {
        it.el.style.display = 'none';
        this.items.splice(i, 1);
        continue;
      }
      V.copy(it.pos);
      V.y += it.rise * t + it.drift * t;
      V.project(this.camera);
      if (V.z > 1) { it.el.style.opacity = '0'; continue; }
      const x = (V.x * 0.5 + 0.5) * w;
      const y = (-V.y * 0.5 + 0.5) * h;
      const s = it.size * (1 + t * 0.25);
      it.el.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(2)})`;
      it.el.style.opacity = String(1 - Math.pow(t, 2));
    }
  }
}
