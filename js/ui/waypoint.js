/* The waypoint: a direction-and-distance marker for the stairs (and the Warden
   once you are close). In a five minute floor, being lost is not tension, it is
   just wasting the show. */

import * as THREE from 'three';
import { State } from '../state.js';

const V = new THREE.Vector3();

export class Waypoint {
  constructor({ camera, host }) {
    this.camera = camera;
    this.host = host;
    this.el = document.createElement('div');
    this.el.className = 'waypoint';
    this.el.innerHTML = '<span class="wp-icon">▼</span><span class="wp-label">STAIRS</span><span class="wp-dist"></span>';
    host.appendChild(this.el);
    this.arrow = this.el.querySelector('.wp-icon');
    this.label = this.el.querySelector('.wp-label');
    this.dist = this.el.querySelector('.wp-dist');
    this.target = null;
    this.mode = 'stairs';
  }

  setTarget(pos, mode = 'stairs') {
    this.target = pos;
    this.mode = mode;
    this.el.classList.toggle('boss', mode === 'boss');
  }

  update(dt, playerPos) {
    void dt;
    if (!this.target || State.phase !== 'playing') { this.el.classList.remove('on'); return; }
    const w = window.innerWidth, h = window.innerHeight;

    V.set(this.target.x, 1.2, this.target.z);
    const dist = Math.hypot(this.target.x - playerPos.x, this.target.z - playerPos.z);
    this.dist.textContent = `${Math.round(dist)}m`;
    this.label.textContent = this.mode === 'boss' ? 'WARDEN' : 'STAIRS';

    V.project(this.camera);
    const behind = V.z > 1;
    let x = (V.x * 0.5 + 0.5) * w;
    let y = (-V.y * 0.5 + 0.5) * h;

    const marginX = 64;
    const marginTop = 120;
    const marginBottom = 190;   // keep clear of the loadout and the vitals
    const onScreen = !behind && x > marginX && x < w - marginX && y > marginTop && y < h - marginBottom;

    if (onScreen) {
      this.el.style.transform = `translate(-50%,-50%) translate(${x}px, ${y}px)`;
      this.el.classList.add('on', 'direct');
      this.el.style.opacity = String(Math.max(0.5, 1 - dist / 90));
    } else {
      this.el.classList.remove('direct');
      this.el.classList.add('on');
      // clamp to the screen edge, pointing at the target
      let dx = x - w / 2, dy = y - h / 2;
      if (behind) { dx = -dx; dy = Math.abs(dy) + 40; }
      const ang = Math.atan2(dy, dx);
      const rx = w / 2 - marginX;
      const ry = h / 2 - ((y < h / 2) ? marginTop : marginBottom);
      const scale = Math.min(Math.abs(rx / Math.cos(ang)) || 1e9, Math.abs(ry / Math.sin(ang)) || 1e9);
      x = w / 2 + Math.cos(ang) * scale;
      y = h / 2 + Math.sin(ang) * scale;
      this.el.style.transform = `translate(-50%,-50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      this.el.style.opacity = '0.85';
    }
    this.arrow.style.transform = `rotate(${onScreen ? 0 : 0}deg)`;
  }
}
