/* Particles.

   Three GPU clouds, all shader points, all hard-capped (1180 points total, so
   the budget stays under the 1200 the visual budget allows):

     gore  — blood, mist, debris            (normal blending, 720)
     glow  — sparks, magic, embers          (additive, 320)
     motes — always-on dust haze near you   (additive, 140)

   Plus a pool of floor decals (pools that spread, flatten and stay). Every
   buffer is allocated once in the constructor; nothing allocates per frame,
   and burst() reuses one scratch colour so a kill does not hand the GC a
   hundred Vector3s.

   It listens on the bus, so nothing else has to know it exists. */

import * as THREE from 'three';
import { bus } from '../core/events.js';
import './postfx.js';        // CSS-only overlays; imported here because this
                             // lane may not edit main.js to add the import.

const GORE_MAX = 720;
const GLOW_MAX = 320;
const MOTE_MAX = 140;

const POINT_VS = `
  attribute float psize;
  uniform float uPix, uNear, uFar;
  varying vec3 vColor;
  varying float vFade;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float d = max(0.001, -mv.z);
    vFade = 1.0 - smoothstep(uNear, uFar, d);
    gl_PointSize = clamp(psize * uPix * (140.0 / max(1.0, d)), 1.0, 34.0);
    gl_Position = projectionMatrix * mv;
  }`;

const POINT_FS = `
  varying vec3 vColor;
  varying float vFade;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = length(d);
    if (r > 0.5) discard;
    float a = smoothstep(0.5, 0.12, r) * vFade;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
  }`;

/* ------------------------------------------------------------------ cloud */
class Cloud {
  constructor(scene, max, { blending = THREE.NormalBlending, order = 5, near = 22, far = 46 } = {}) {
    this.max = max;
    this.count = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.buoy = new Uint8Array(max);      // ignore the floor, drift upward

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1));
    geo.setDrawRange(0, 0);

    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPix: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uNear: { value: near },
        uFar: { value: far },
      },
      vertexShader: POINT_VS,
      fragmentShader: POINT_FS,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending,
    });

    this.geo = geo;
    this.mat = mat;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = order;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, r, g, b, life, size, grav, drag, buoy) {
    if (this.count >= this.max) return;         // hard cap: drop, never grow
    const i = this.count++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = r; this.col[i3 + 1] = g; this.col[i3 + 2] = b;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.grav[i] = grav;
    this.drag[i] = drag;
    this.buoy[i] = buoy ? 1 : 0;
  }

  update(dt) {
    const p = this.pos, v = this.vel, l = this.life, g = this.grav, dr = this.drag;
    const c = this.col, sz = this.size, ml = this.maxLife, bu = this.buoy;
    for (let i = 0; i < this.count; i++) {
      l[i] -= dt;
      if (l[i] <= 0) {
        const last = --this.count;
        if (i !== last) {
          for (let k = 0; k < 3; k++) {
            p[i * 3 + k] = p[last * 3 + k];
            v[i * 3 + k] = v[last * 3 + k];
            c[i * 3 + k] = c[last * 3 + k];
          }
          l[i] = l[last]; ml[i] = ml[last]; sz[i] = sz[last];
          g[i] = g[last]; dr[i] = dr[last]; bu[i] = bu[last];
        }
        i--;
        continue;
      }
      v[i * 3 + 1] -= g[i] * dt;
      const d = Math.max(0, 1 - dr[i] * dt);
      v[i * 3] *= d; v[i * 3 + 1] *= d; v[i * 3 + 2] *= d;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
      if (!bu[i] && p[i * 3 + 1] < 0.04) {
        // blood does not bounce; it sticks
        p[i * 3 + 1] = 0.04;
        v[i * 3 + 1] *= -0.2; v[i * 3] *= 0.4; v[i * 3 + 2] *= 0.4;
      }
      // fade the last third of life by shrinking, so death is not a pop
      const k = l[i] / ml[i];
      if (k < 0.35) sz[i] *= 1 - Math.min(0.4, 2.2 * dt);
    }
    this.geo.setDrawRange(0, this.count);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.psize.needsUpdate = true;
  }

  clear() {
    this.count = 0;
    this.geo.setDrawRange(0, 0);
  }
}

/* ------------------------------------------------------------------- motes */
/* A slow, sparse haze that follows you. It is a fixed field wrapped into a box
   around the player every frame, so it costs one modulo-free wrap per axis and
   never allocates, spawns or dies. This is what sells the fog. */
class Motes {
  constructor(scene, max) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.seed = new Float32Array(max);
    this.scale = 11;                     // half-extent of the wrap box
    for (let i = 0; i < max; i++) {
      this.pos[i * 3] = (Math.random() - 0.5) * this.scale * 2;
      this.pos[i * 3 + 1] = Math.random() * 3.6 + 0.15;
      this.pos[i * 3 + 2] = (Math.random() - 0.5) * this.scale * 2;
      this.seed[i] = Math.random() * 6.283;
    }
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    for (let i = 0; i < max; i++) {
      // barely-there warm grey: this is fog with grit in it, not fireflies
      const s = 0.16 + Math.random() * 0.14;
      this.col[i * 3] = 0.62 * s;
      this.col[i * 3 + 1] = 0.60 * s;
      this.col[i * 3 + 2] = 0.56 * s;
      this.size[i] = 0.05 + Math.random() * 0.07;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('psize', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uPix: { value: Math.min(window.devicePixelRatio || 1, 2) },
        uNear: { value: 5 },
        uFar: { value: 9 },
      },
      vertexShader: POINT_VS,
      fragmentShader: POINT_FS,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
    });
    this.geo = geo;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
    this.t = 0;
  }

  update(dt, cx, cz) {
    this.t += dt;
    const p = this.pos, s = this.scale, sd = this.seed;
    const drift = this.t * 0.22;
    for (let i = 0; i < this.max; i++) {
      const i3 = i * 3;
      // lazy helical drift, cheap enough to do for 140 points on the CPU
      p[i3] += Math.sin(drift + sd[i]) * 0.06 * dt;
      p[i3 + 1] += (0.035 + Math.sin(drift * 0.7 + sd[i]) * 0.05) * dt;
      p[i3 + 2] += Math.cos(drift * 0.8 + sd[i]) * 0.06 * dt;
      // wrap into the box centred on the player
      if (p[i3] - cx > s) p[i3] -= s * 2; else if (p[i3] - cx < -s) p[i3] += s * 2;
      if (p[i3 + 2] - cz > s) p[i3 + 2] -= s * 2; else if (p[i3 + 2] - cz < -s) p[i3 + 2] += s * 2;
      if (p[i3 + 1] > 4.2) p[i3 + 1] = 0.12;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ class */
export class Particles {
  constructor(scene) {
    this.scene = scene;
    this.gore = new Cloud(scene, GORE_MAX, { blending: THREE.NormalBlending, order: 5, near: 20, far: 44 });
    this.glow = new Cloud(scene, GLOW_MAX, { blending: THREE.AdditiveBlending, order: 6, near: 24, far: 50 });
    this.motes = new Motes(scene, MOTE_MAX);

    // decals
    this.decals = [];
    this.decalPool = [];
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalMat = new THREE.MeshBasicMaterial({
      color: 0x7a0d0d, transparent: true, opacity: 0.88, depthWrite: false,
      map: splatTexture(), polygonOffset: true, polygonOffsetFactor: -2,
    });

    /* scratch objects — allocated once, reused for every burst. The old
       version built a Vector3 and a Color per particle, which is a garbage
       bonfire on a carnage wave. */
    this._c = new THREE.Color();
    this._d = new THREE.Vector3();
    this._v = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._origin = new THREE.Vector3();     // last cast origin, for the trail
    this._castAt = -99;
    this._castOK = false;
    this._ember = 0;
    this._t = 0;

    this.wire();

    // test hook (main.js does not export the particle system, and this lane
    // may not edit main.js). Harmless at runtime.
    window.__FX__ = this;
  }

  wire() {
    bus.on('fx:impact', ({ pos, dir, gore = 1, magic = false }) => {
      if (!pos) return;
      if (magic) {
        this.burst(pos, {
          count: 16, color: 0x9a7cff, speed: 4.5, spread: 0.9, dir,
          size: 0.18, life: 0.4, gravity: 2, drag: 3, additive: true,
        });
        this.magicTrail(pos);
      } else {
        this.burst(pos, {
          count: Math.round(10 + gore * 14), color: 0x9e1414, speed: 5 + gore * 3,
          spread: 0.9, dir, size: 0.22 + gore * 0.14, life: 0.5, gravity: 14,
        });
        this.splat(pos, gore);
      }
    });

    bus.on('fx:spark', ({ pos, color = 0xaaddff }) => {
      this.burst(pos, { count: 12, color, speed: 6, spread: 1, size: 0.17, life: 0.3, gravity: 10, additive: true });
    });

    bus.on('fx:swing', ({ origin, dir }) => {
      if (!origin || !dir) return;
      this._d.copy(origin).addScaledVector(dir, 1.4);
      this.burst(this._d, { count: 5, color: 0xdfe8ff, speed: 2, spread: 1.4, size: 0.10, life: 0.18, gravity: 0, drag: 6, additive: true });
    });

    /* the player got hit: throw blood from wherever it came from, travelling
       towards the camera, so it reads as directional rather than a red mush */
    bus.on('fx:playerhut', ({ from }) => {
      if (!from) return;
      const p = this.anchor();
      if (!p) return;
      const d = this._d.set(p.x - from.x, 0, p.z - from.z);
      if (d.lengthSq() < 0.0001) d.set(0, 0, 1);
      d.normalize();
      this._p.set(p.x + d.x * 1.15, 1.35, p.z + d.z * 1.15);
      const back = this._v.copy(d).negate();
      this.burst(this._p, {
        count: 16, color: 0xff3b30, speed: 3.2, spread: 0.5,
        dir: back, size: 0.2, life: 0.34, gravity: 3, drag: 2,
      });
    });

    bus.on('mob:die', ({ pos, dir, gore = 1, boss }) => {
      if (!pos) return;
      this._p.set(pos.x, pos.y + 0.9, pos.z);
      // arterial spray along the killing blow, then the general mess
      if (dir) {
        this.burst(this._p, {
          count: Math.round(14 + gore * 16), color: 0xb01212,
          speed: 9 + gore * 4, spread: 0.22, dir,
          size: 0.2, life: 0.65, gravity: 16, drag: 0.35,
        });
      }
      this.burst(this._p, {
        count: Math.round(18 + gore * 24), color: 0x8c1414, speed: 7 + gore * 3,
        spread: 1.1, size: 0.3 + gore * 0.18, life: 0.8, gravity: 15,
      });
      this.splat(pos, gore * (boss ? 2.2 : 1.8));
    });

    /* crits get a brief red mist instead of more droplets: it hangs, it is
       read at a glance, and it makes a critical hit feel different from a hit */
    bus.on('combat:hit', ({ crit, pos }) => {
      if (!crit || !pos) return;
      this._p.set(pos.x, pos.y + 1.0, pos.z);
      this.burst(this._p, {
        count: 12, color: 0x7a1010, speed: 1.6, spread: 1.6,
        size: 0.85, life: 0.55, gravity: -0.5, drag: 1.4, additive: true,
      });
    });

    bus.on('fx:carnage', ({ pos, radius = 9 }) => {
      if (!pos) return;
      this._p.set(pos.x, 1.0, pos.z);
      this.burst(this._p, {
        count: 140, color: 0xff6a2a, speed: radius * 2.4, spread: 1,
        size: 0.55, life: 0.9, gravity: 6, drag: 2.4, additive: true,
      });
    });

    /* muzzle flash: the spell leaves from the eye line, so put the light there
       and remember the shot. We cannot see projectiles, so the trail is drawn
       when the impact tells us the other end. */
    bus.on('player:cast', ({ origin, dir }) => {
      if (!origin || !dir) return;
      this._origin.copy(origin);
      this._castAt = this._t;
      this._castOK = true;
      this._d.copy(origin).addScaledVector(dir, 0.55);
      this.burst(this._d, {
        count: 14, color: 0xbfe6ff, speed: 5.5, spread: 0.55, dir,
        size: 0.2, life: 0.24, gravity: 0, drag: 4.5, additive: true,
      });
      this.burst(this._d, {
        count: 8, color: 0x6affd8, speed: 2.2, spread: 1.2,
        size: 0.13, life: 0.4, gravity: -0.4, drag: 2, additive: true,
      });
    });
  }

  /* --------------------------------------------------------------- anchor */
  /* The only camera we are allowed to know about is the player main.js
     publishes. Guarded everywhere: missing handle just means no motes. */
  anchor() {
    const h = window.__DUNGEON_BAIT__;
    const p = h?.player?.pos;
    if (p) return p;
    const s = h?.world?.model?.start;
    return s || null;
  }

  /* ---------------------------------------------------------------- burst */
  burst(pos, {
    count = 12, color = 0xffffff, speed = 5, spread = 1, dir = null,
    size = 0.4, life = 0.5, gravity = 12, drag = 0.6, additive = false,
  } = {}) {
    const cloud = additive ? this.glow : this.gore;
    if (!pos) return;
    this._c.setHex(color);
    const r = this._c.r, g = this._c.g, b = this._c.b;
    const dx = pos.x, dy = pos.y, dz = pos.z;
    const hx = dir ? dir.x : 0, hy = dir ? dir.y : 0, hz = dir ? dir.z : 0;
    for (let i = 0; i < count; i++) {
      let vx = Math.random() - 0.5;
      let vy = Math.random() - 0.34;
      let vz = Math.random() - 0.5;
      let len = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
      vx /= len; vy /= len; vz /= len;
      if (dir) {
        // cone around the blow, mostly along it
        vx = vx * spread + hx * 0.9;
        vy = vy * spread + hy * 0.9;
        vz = vz * spread + hz * 0.9;
        len = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
        vx /= len; vy /= len; vz /= len;
      } else {
        vx *= spread; vy *= spread; vz *= spread;
      }
      const sp = speed * (0.4 + Math.random() * 0.8);
      const shade = 0.7 + Math.random() * 0.6;
      cloud.spawn(
        dx + (Math.random() - 0.5) * 0.22,
        dy + (Math.random() - 0.5) * 0.22,
        dz + (Math.random() - 0.5) * 0.22,
        vx * sp, vy * sp + (gravity < 0 ? Math.random() * 0.4 : Math.random() * 1.5), vz * sp,
        r * shade, g * shade, b * shade,
        life * (0.6 + Math.random() * 0.8),
        size * (0.6 + Math.random() * 0.9),
        gravity, drag,
        gravity < 0,
      );
    }
  }

  /* the line between where the spell left and where it landed */
  magicTrail(pos) {
    if (!this._castOK || this._t - this._castAt > 2.2) return;
    const o = this._origin;
    const steps = 7;
    for (let i = 1; i <= steps; i++) {
      const k = i / (steps + 1);
      const jx = (Math.random() - 0.5) * 0.18;
      const jy = (Math.random() - 0.5) * 0.18;
      const jz = (Math.random() - 0.5) * 0.18;
      this.glow.spawn(
        o.x + (pos.x - o.x) * k + jx,
        o.y + (pos.y - o.y) * k + jy,
        o.z + (pos.z - o.z) * k + jz,
        0, 0.25, 0,
        0.52, 0.42, 1.0,
        0.22 + Math.random() * 0.16,
        0.14 + Math.random() * 0.08,
        -0.3, 1.2, 1,
      );
    }
    this._castOK = false;
  }

  /* ---------------------------------------------------------------- splat */
  splat(pos, scale = 1) {
    // pools persist; the oldest is recycled only when the floor is full
    if (this.decals.length >= 44) {
      const old = this.decals.shift();
      this.scene.remove(old);
      this.decalPool.push(old);
    }
    const mesh = this.decalPool.pop() || this._newDecal();
    const target = Math.min(3.2, 0.65 + scale * 0.75);
    mesh.position.set(pos.x + (Math.random() - 0.5) * 0.7, 0.02, pos.z + (Math.random() - 0.5) * 0.7);
    mesh.rotation.z = Math.random() * 6.283;
    // start as a tight splash and spread into a flat pool
    const sx = 0.35, sy = 0.3;
    mesh.scale.set(target * sx, target * sy, 1);
    mesh.userData.t = 0;
    mesh.userData.spread = 0;      // 0 = still spreading, 1 = settled flat
    mesh.userData.target = target;
    mesh.userData.wide = 0.78 + Math.random() * 0.5;   // flatten bias
    mesh.userData.thin = 0.5 + Math.random() * 0.25;
    this.scene.add(mesh);
    this.decals.push(mesh);
  }

  _newDecal() {
    const mesh = new THREE.Mesh(this.decalGeo, this.decalMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 1;
    return mesh;
  }

  /* ---------------------------------------------------------------- frame */
  update(dt) {
    this._t += dt;
    this.gore.update(dt);
    this.glow.update(dt);

    // dust haze rides with the player
    const a = this.anchor();
    const cx = a ? a.x : 0, cz = a ? a.z : 0;
    this.motes.update(dt, cx, cz);

    // ambient embers: cheap, sparse, and they make braziers unnecessary
    this._ember -= dt;
    if (this._ember <= 0 && a) {
      this._ember = 0.55 + Math.random() * 0.8;
      const ang = Math.random() * 6.283;
      const rad = 2.5 + Math.random() * 6.5;
      this.glow.spawn(
        cx + Math.cos(ang) * rad,
        0.15 + Math.random() * 0.9,
        cz + Math.sin(ang) * rad,
        (Math.random() - 0.5) * 0.35,
        0.45 + Math.random() * 0.55,
        (Math.random() - 0.5) * 0.35,
        1.0, 0.40, 0.12,
        2.2 + Math.random() * 2.2,
        0.09 + Math.random() * 0.09,
        -0.16, 0.12, 1,
      );
    }

    // pools spread fast, then settle flat and stay
    const decals = this.decals;
    for (let i = 0; i < decals.length; i++) {
      const m = decals[i];
      const u = m.userData;
      if (u.spread >= 1) continue;
      u.t += dt;
      const k = Math.min(1, u.t / 0.45);
      const e = 1 - Math.pow(1 - k, 3);
      const s = 0.35 + e * 0.65;
      m.scale.set(u.target * s * u.wide, u.target * s * u.thin, 1);
      if (k >= 1) u.spread = 1;
    }
  }

  clear() {
    this.gore.clear();
    this.glow.clear();
    // motes are ambient, not an effect: they stay across floor changes
    for (const d of this.decals) { this.scene.remove(d); this.decalPool.push(d); }
    this.decals.length = 0;
    this._castOK = false;
  }
}

/* ---------------------------------------------------------------- texture */
let _splat = null;
function splatTexture() {
  if (_splat) return _splat;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 18; i++) {
    const r = 5 + Math.random() * 24;
    const a = Math.random() * 6.283;
    const d = Math.random() * 36;
    g.fillStyle = `rgba(${78 + Math.random() * 46},${5 + Math.random() * 9},${5 + Math.random() * 9},${0.72 + Math.random() * 0.28})`;
    g.beginPath();
    g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, 0, 7);
    g.fill();
  }
  // a couple of flung streaks so the pool reads as liquid, not a sticker
  g.strokeStyle = 'rgba(120,14,14,0.7)';
  for (let i = 0; i < 3; i++) {
    const a = Math.random() * 6.283;
    g.lineWidth = 3 + Math.random() * 5;
    g.beginPath();
    g.moveTo(64, 64);
    g.lineTo(64 + Math.cos(a) * (40 + Math.random() * 22), 64 + Math.sin(a) * (40 + Math.random() * 22));
    g.stroke();
  }
  _splat = new THREE.CanvasTexture(c);
  _splat.colorSpace = THREE.SRGBColorSpace;
  return _splat;
}
