/* Turns a FloorModel into three.js geometry: tiled surfaces, props, and the
   points of interest the game interacts with. Also owns the collapse animation.

   Public shape (see CONTRACTS.md):
     buildFloorMesh(model) -> World
       World.group            THREE.Group (add to scene)
       World.interactables    [{id, type, pos:{x,z}, y, radius, data, obj}]
       World.update(dt, cameraPos)
       World.startCollapse()  marks the floor as eating itself
       World.collapseStep(dt) removes tiles from the outside in
       World.dispose()

   Everything repeated is instanced: one draw call for all floors, walls,
   ceilings, wall trim, props, loot boxes, drains and ceiling clutter. A 45x45
   floor is still a few dozen draw calls, so the frame budget goes to lighting
   and bloom rather than to the driver. */

import * as THREE from 'three';
import { CELL, makeCollision } from './collision.js';
import { surfaceMaterial, neonMaterial, getTexture } from '../render/materials.js';
import { CFG } from '../core/config.js';

const { VOID, FLOOR, WALL } = CELL;

let nextId = 1;

/* Live point lights are the expensive part of the shader, so the floor gets a
   fixed budget. Priority order: the player's own light (readability is not
   negotiable), the stairs (gameplay signal), ceiling lamps, then braziers. */
const MAX_POINT_LIGHTS = 7;
const TRIM_BASE_Y = 0.09;

/* Radial falloff used for floor light pools. A flat additive quad reads as
   spilled light for a fraction of the cost of another point light. */
let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.32, 'rgba(255,255,255,0.45)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

/* ------------------------------------------------------------ text sprites */

export function makeTextSprite(text, { color = '#e8b64c', bg = 'rgba(8,8,10,0.82)', font = 'bold 44px monospace', pad = 18, scale = 1 } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  const h = 64 + pad;
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
  g.font = font; g.fillStyle = color; g.textBaseline = 'middle'; g.textAlign = 'center';
  g.fillText(text, w / 2, h / 2 + 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((w / h) * 1.1 * scale, 1.1 * scale, 1);
  return sprite;
}

/* --------------------------------------------------------- instancing helper */

/* Collects matrices per (geometry, material) pair and bakes each pair into one
   InstancedMesh at the end. Props, trim and ceiling clutter all go through it,
   so adding decoration costs draw calls in the single digits. */
class Batch {
  constructor() {
    this.parts = new Map();
  }

  add(key, geo, mat, matrix, color) {
    let p = this.parts.get(key);
    if (!p) { p = { geo, mat, mats: [], cols: [] }; this.parts.set(key, p); }
    p.mats.push(matrix.clone());
    if (color) p.cols.push(color.clone());
  }

  build(parent) {
    const out = [];
    for (const p of this.parts.values()) {
      const mesh = new THREE.InstancedMesh(p.geo, p.mat, p.mats.length);
      for (let i = 0; i < p.mats.length; i++) mesh.setMatrixAt(i, p.mats[i]);
      if (p.cols.length) {
        for (let i = 0; i < p.cols.length; i++) mesh.setColorAt(i, p.cols[i]);
        mesh.instanceColor.needsUpdate = true;
      }
      mesh.instanceMatrix.needsUpdate = true;
      // instances span the whole floor; the default sphere would cull them wrong
      mesh.frustumCulled = false;
      parent.add(mesh);
      out.push(mesh);
    }
    return out;
  }
}

/* Per-floor shared unit geometry. Scaled per instance so one geometry serves a
   crate, a duct, a trim strip and a lamp cage. */
function makeAssets() {
  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    plane: new THREE.PlaneGeometry(1, 1),
    cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
    cone: new THREE.ConeGeometry(0.5, 1, 7),
    torus: new THREE.TorusGeometry(0.5, 0.09, 5, 16),
    torusSmall: new THREE.TorusGeometry(0.28, 0.055, 5, 12),
    elbow: new THREE.TorusGeometry(0.22, 0.11, 5, 8, Math.PI / 2),
    capsule: new THREE.CapsuleGeometry(0.055, 0.3, 3, 5),
    skull: new THREE.IcosahedronGeometry(0.16, 0),
    link: new THREE.TorusGeometry(0.09, 0.028, 4, 8),
    beacon: new THREE.CylinderGeometry(0.04, 0.17, 2.6, 6, 1, true),
  };
}

/* Cheap deterministic hash: decoration placement stays identical across a
   reload and across machines, which makes screenshots comparable. */
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >> 13)) * 1274126177;
  return (h ^ (h >> 16)) >>> 0;
}

/* ------------------------------------------------------------- prop builders */

const propDummy = new THREE.Object3D();
const propRoot = new THREE.Matrix4();
const propLocal = new THREE.Matrix4();

function put(batch, key, geo, mat, x, y, z, rx, ry, rz, sx, sy, sz, color) {
  propDummy.position.set(x, y, z);
  propDummy.rotation.set(rx, ry, rz);
  propDummy.scale.set(sx, sy, sz);
  propDummy.updateMatrix();
  batch.add(key, geo, mat, propDummy.matrix, color);
}

/* A part in the prop's local space, rotated by the prop's own yaw. */
function putLocal(batch, key, geo, mat, lx, ly, lz, rx, ry, rz, sx, sy, sz) {
  propDummy.position.set(lx, ly, lz);
  propDummy.rotation.set(rx, ry, rz);
  propDummy.scale.set(sx, sy, sz);
  propDummy.updateMatrix();
  propLocal.multiplyMatrices(propRoot, propDummy.matrix);
  batch.add(key, geo, mat, propLocal, null);
}

/* Decorative props. Only the types the generator emits (plus a few the floors
   may grow later) are handled; anything unknown is silently skipped so a new
   prop type in another lane can never crash the build. */
function buildProps(model, theme, G, M, batch, group, rng, flameData, tmpColor, blockedCells) {
  const tile = model.tile;
  for (const p of model.props) {
    // a prop standing where a partition or a crate stack went is not drawn
    if (blockedCells && blockedCells.size) {
      const cx = Math.floor(p.x / tile), cy = Math.floor(p.z / tile);
      if (blockedCells.has(cy * model.width + cx)) continue;
    }
    propRoot.makeRotationY(p.rot);
    propRoot.setPosition(p.x, 0, p.z);
    switch (p.type) {
      case 'crate': {
        const s = 0.7 + rng.float(0, 0.5);
        const v = 0.8 + Math.random() * 0.35;
        tmpColor.setRGB(v, v * 0.98, v * 0.92);
        put(batch, 'crate', G.box, M.propWood, p.x, s / 2, p.z, 0, p.rot, 0, s, s, s, tmpColor);
        break;
      }
      case 'barrel': {
        putLocal(batch, 'barrel', G.cyl, M.propMetal, 0, 0.52, 0, 0, 0, 0, 0.84, 1.05, 0.84);
        putLocal(batch, 'band', G.torus, M.propDark, 0, 0.72, 0, Math.PI / 2, 0, 0, 0.88, 0.88, 1.4);
        break;
      }
      case 'bones': {
        for (let i = 0; i < 5; i++) {
          const s = 0.8 + Math.random() * 0.7;
          putLocal(batch, 'bone', G.capsule, M.bone,
            rng.float(-0.45, 0.45), 0.06, rng.float(-0.45, 0.45),
            Math.PI / 2, rng.angle(), rng.angle(), s, s, s);
        }
        putLocal(batch, 'skull', G.skull, M.bone,
          rng.float(-0.3, 0.3), 0.14, rng.float(-0.3, 0.3), 0, rng.angle(), 0, 1.15, 1, 1.15);
        break;
      }
      case 'pipe': {
        const h = rng.float(2.2, 3.4);
        putLocal(batch, 'pipe', G.cyl, M.propMetal, 0, h / 2, 0, rng.float(-0.06, 0.06), 0, rng.float(-0.06, 0.06), 0.3, h, 0.3);
        putLocal(batch, 'elbow', G.elbow, M.propMetal, 0, h * 0.62, 0, 0, rng.angle(), 0, 1, 1, 1);
        break;
      }
      case 'brazier': {
        putLocal(batch, 'brazierBowl', G.cyl, M.propMetal, 0, 1.05, 0, 0, 0, 0, 0.84, 0.5, 0.84);
        putLocal(batch, 'brazierStem', G.cyl, M.propDark, 0, 0.5, 0, 0, 0, 0, 0.2, 1.0, 0.2);
        flameData.push({ x: p.x, y: 1.62, z: p.z, s: 1, phase: Math.random() * 6.28 });
        break;
      }
      case 'sign': {
        putLocal(batch, 'signPost', G.cyl, M.propDark, 0, 0.72, 0, 0, 0, 0, 0.12, 1.45, 0.12);
        const words = ['EXIT', 'CAUTION', 'NO HOPE', 'EMPLOYEES ONLY', 'SALE', 'CRAWL ON', 'BIOHAZARD', 'DO NOT FEED'];
        const sprite = makeTextSprite(rng.pick(words), {
          color: `#${new THREE.Color(theme.accent).getHexString()}`, scale: 0.8,
        });
        sprite.position.set(p.x, 1.85, p.z);
        group.add(sprite);
        break;
      }
      // optional extras a future generator may emit; harmless if never used
      case 'grate':
        put(batch, 'grateProp', G.box, M.grate, p.x, 0.03, p.z, 0, p.rot, 0, 1.2, 0.06, 1.2);
        break;
      case 'cage': {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + 0.78;
          putLocal(batch, 'cageBar', G.box, M.propDark,
            Math.cos(a) * 0.45, 0.75, Math.sin(a) * 0.45, 0, 0, 0, 0.06, 1.5, 0.06);
        }
        putLocal(batch, 'cageTop', G.box, M.propDark, 0, 1.52, 0, 0, 0, 0, 1.0, 0.06, 1.0);
        putLocal(batch, 'cageBase', G.box, M.propDark, 0, 0.03, 0, 0, 0, 0, 1.0, 0.06, 1.0);
        break;
      }
      case 'duct':
        putLocal(batch, 'ductProp', G.cyl, M.propMetal, 0, 1.3, 0, 0, 0, 0, 0.6, 2.6, 0.6);
        break;
      case 'chain': {
        for (let i = 0; i < 8; i++) {
          putLocal(batch, 'chainLink', G.link, M.propDark,
            0, 2.6 - i * 0.17, 0, Math.PI / 2 * (i % 2), i * 0.5, 0, 1, 1, 1);
        }
        break;
      }
      default: break;
    }
  }
}

/* ---------------------------------------------------------- window dressing */

/* Ceiling relief: ducts and conduits that follow corridors, hanging caged lamps,
   flush grates and the odd chain. Everything is an instance of a box/cylinder
   shared with the props, so the whole ceiling costs a handful of draw calls. */
function buildCeiling(model, theme, G, M, batch, addLight) {
  const { width, height, tile, grid } = model;
  const top = CFG.wallHeight;
  const isFloor = (cx, cy) => cx >= 0 && cy >= 0 && cx < width && cy < height && grid[cy * width + cx] === FLOOR;

  let lampCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] !== FLOOR) continue;
      const h = hash2(x, y);
      const xw = (x + 0.5) * tile, zw = (y + 0.5) * tile;
      const spanX = isFloor(x - 1, y) && isFloor(x + 1, y);
      const spanZ = isFloor(x, y - 1) && isFloor(x, y + 1);
      let nbr = 0;
      if (isFloor(x - 1, y)) nbr++;
      if (isFloor(x + 1, y)) nbr++;
      if (isFloor(x, y - 1)) nbr++;
      if (isFloor(x, y + 1)) nbr++;
      // services run along corridors, not across open rooms: keeps rooms airy
      const corridor = nbr <= 3;

      // trunk duct with hangers, so it reads as bolted to the ceiling
      if (corridor && spanX && h % 6 === 0) {
        put(batch, 'duct', G.box, M.duct, xw, top - 0.72, zw, 0, 0, 0, tile * 1.02, 0.5, 0.86);
        // segment ribs: a plain box reads as a plank, ribs read as ducting
        for (const dx of [-1.25, 0, 1.25]) {
          put(batch, 'ductRib', G.box, M.ceilDark, xw + dx, top - 0.72, zw, 0, 0, 0, 0.09, 0.55, 0.92);
        }
        put(batch, 'ductHanger', G.box, M.ceilDark, xw - 1.3, top - 0.34, zw, 0, 0, 0, 0.06, 0.34, 0.94);
        put(batch, 'ductHanger', G.box, M.ceilDark, xw + 1.3, top - 0.34, zw, 0, 0, 0, 0.06, 0.34, 0.94);
      } else if (corridor && spanZ && h % 6 === 2) {
        put(batch, 'duct', G.box, M.duct, xw, top - 0.72, zw, 0, 0, 0, 0.86, 0.5, tile * 1.02);
        for (const dz of [-1.25, 0, 1.25]) {
          put(batch, 'ductRib', G.box, M.ceilDark, xw, top - 0.72, zw + dz, 0, 0, 0, 0.92, 0.55, 0.09);
        }
        put(batch, 'ductHanger', G.box, M.ceilDark, xw, top - 0.34, zw - 1.3, 0, 0, 0, 0.94, 0.34, 0.06);
        put(batch, 'ductHanger', G.box, M.ceilDark, xw, top - 0.34, zw + 1.3, 0, 0, 0, 0.94, 0.34, 0.06);
      }
      // conduit bundle running the other way
      if (nbr <= 2 && spanZ && h % 9 === 1) {
        put(batch, 'conduit', G.cyl, M.duct, xw - 0.7, top - 0.28, zw, Math.PI / 2, 0, 0, 0.26, tile * 1.02, 0.26);
        put(batch, 'conduit', G.cyl, M.duct, xw - 0.98, top - 0.26, zw, Math.PI / 2, 0, 0, 0.18, tile * 1.02, 0.18);
      } else if (nbr <= 2 && spanX && h % 9 === 5) {
        put(batch, 'conduit', G.cyl, M.duct, xw, top - 0.28, zw + 0.8, 0, 0, Math.PI / 2, 0.24, tile * 1.02, 0.24);
      }
      // flush vent grate
      if (h % 17 === 0) {
        put(batch, 'ceilGrate', G.box, M.grate, xw, top - 0.22, zw, 0, 0, 0, 1.5, 0.1, 1.5);
      }
      // hanging caged lamp: the only bright thing the contractor left up there
      if (h % 13 === 0) {
        const ly = top - 1.0;
        put(batch, 'lampRod', G.cyl, M.ceilDark, xw, top - 0.45, zw, 0, 0, 0, 0.05, 0.9, 0.05);
        put(batch, 'lampPanel', G.box, M.lamp, xw, ly, zw, 0, 0, 0, 1.15, 0.1, 1.15);
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          put(batch, 'lampCage', G.box, M.ceilDark, xw + sx * 0.6, ly, zw + sz * 0.6, 0, 0, 0, 0.05, 0.42, 0.05);
        }
        put(batch, 'lampCage', G.box, M.ceilDark, xw, ly + 0.22, zw, 0, 0, 0, 1.26, 0.05, 1.26);
        if (lampCount++ % 3 === 0) addLight(xw, ly - 1.15, zw, theme.light.color, theme.light.intensity * 0.95, theme.light.distance * 1.15, 2);
      }
      // drooping chain run
      if (h % 37 === 5) {
        for (let i = 0; i < 6; i++) {
          put(batch, 'ceilChain', G.link, M.ceilDark, xw, top - 0.25 - i * 0.14, zw, Math.PI / 2 * (i % 2), i * 0.6, 0, 1, 1, 1);
        }
      }
    }
  }

  /* Rooms get services too. Corridor-only ducting left every hall with a blank
     lid, which is the single clearest tell of a generated space: real buildings
     run their plant wherever it fits. One trunk per room, along its long axis,
     off the centre line, so a big room still reads as open. */
  for (const room of (model.rooms || [])) {
    if (room.w < 4 || room.h < 4) continue;
    const alongX = room.w >= room.h;
    const len = (alongX ? room.w : room.h) * tile;
    const cx = (room.x + Math.floor(room.w / 2) + 0.5) * tile;
    const cz = (room.y + Math.floor(room.h / 2) + 0.5) * tile;
    const sx = alongX ? len : 0.9;
    const sz = alongX ? 0.9 : len;
    put(batch, 'duct', G.box, M.duct, cx, top - 0.7, cz, 0, 0, 0, sx, 0.52, sz);
    const ribs = Math.max(2, Math.round(len / 3));
    for (let i = 0; i < ribs; i++) {
      const t = (i + 0.5) / ribs - 0.5;
      const rx = alongX ? cx + t * len : cx;
      const rz = alongX ? cz : cz + t * len;
      put(batch, 'ductRib', G.box, M.ceilDark, rx, top - 0.7, rz,
        0, 0, 0, alongX ? 0.1 : 0.98, 0.58, alongX ? 0.98 : 0.1);
      if (i % 2 === 0) {
        put(batch, 'ductHanger', G.box, M.ceilDark, rx, top - 0.33, rz,
          0, 0, 0, alongX ? 0.07 : 1.0, 0.4, alongX ? 1.0 : 0.07);
      }
    }
    // a conduit bundle running alongside it, hugging the ceiling
    const off = 1.35;
    const ox = alongX ? 0 : off, oz = alongX ? off : 0;
    const rx1 = alongX ? 0 : Math.PI / 2, rz1 = alongX ? Math.PI / 2 : 0;
    put(batch, 'conduit', G.cyl, M.duct, cx + ox, top - 0.26, cz + oz, rx1, 0, rz1, 0.24, len, 0.24);
    put(batch, 'conduit', G.cyl, M.duct, cx + ox * 1.25, top - 0.24, cz + oz * 1.25, rx1, 0, rz1, 0.16, len, 0.16);
  }
}

/* ------------------------------------------------------ points of interest */

/* One shared tier label texture per tier: the box has to announce what it is
   from across the room, not just glow at you. */
const labelCache = new Map();
function lootLabel(tier) {
  if (labelCache.has(tier)) return labelCache.get(tier);
  const proto = makeTextSprite(CFG.loot.tiers[tier] || 'LOOT', {
    color: CFG.loot.tierColor[tier] || '#9aa0a6', scale: 0.34,
    bg: 'rgba(6,6,8,0.72)', font: 'bold 40px monospace', pad: 14,
  });
  const entry = { mat: proto.material, scale: proto.scale.clone() };
  // shared across floors: dispose() must not free this one
  proto.material.userData.shared = true;
  proto.material.map.needsUpdate = true;
  labelCache.set(tier, entry);
  return entry;
}

/* Materials for the batched loot boxes. Module-level so reloading a floor does
   not leak one set of materials per load. */
let boxMats = null;
function boxMaterials() {
  if (boxMats) return boxMats;
  boxMats = {
    // unlit: a lit metal cube washes out to white under a bright floor, and the
    // whole point of the box is that its tier colour is readable at 10m
    boxBody: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    boxGlow: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    boxBeacon: new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }),
  };
  return boxMats;
}

/* Loot boxes are batched into four instanced meshes (body, glow bars, ground
   ring, beacon) and tinted per instance. Tier colour is the whole point: grey
   for junk, cyan for the thing you should run for. */
function buildLootBoxes(model, group, G, materials, tmpColor) {
  const spots = model.boxSpots;
  const n = spots.length;
  if (!n) return null;

  const bodies = new THREE.InstancedMesh(G.box, materials.boxBody, n);
  const glows = new THREE.InstancedMesh(G.box, materials.boxGlow, n * 2);
  const rings = new THREE.InstancedMesh(G.torus, materials.boxGlow, n);
  const beacons = new THREE.InstancedMesh(G.beacon, materials.boxBeacon, n);
  for (const m of [bodies, glows, rings, beacons]) {
    m.frustumCulled = false;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }

  const items = [];
  for (let i = 0; i < n; i++) {
    const spot = spots[i];
    const tierColor = new THREE.Color(CFG.loot.tierColor[spot.tier] || '#9aa0a6');
    const obj = new THREE.Group();
    obj.position.set(spot.x, 0.55, spot.z);
    group.add(obj);
    const lbl = lootLabel(spot.tier);
    const label = new THREE.Sprite(lbl.mat);
    label.scale.copy(lbl.scale);
    label.position.set(0, 1.45, 0);
    obj.add(label);
    const it = {
      id: nextId++, type: 'box', pos: { x: spot.x, z: spot.z }, y: 0.55,
      radius: 2.2, obj, data: { tier: spot.tier, opened: false },
    };
    obj.userData.interactable = it;
    // body metal keeps the tier hue (grey stays grey, cyan stays cyan); the
    // bars and ring are the bright bits and bloom does the rest
    tmpColor.copy(tierColor).multiplyScalar(0.62);
    bodies.setColorAt(i, tmpColor);
    tmpColor.copy(tierColor).multiplyScalar(1.35);
    glows.setColorAt(i * 2, tmpColor);
    glows.setColorAt(i * 2 + 1, tmpColor);
    rings.setColorAt(i, tmpColor);
    tmpColor.copy(tierColor).multiplyScalar(0.95);
    beacons.setColorAt(i, tmpColor);
    items.push({
      it, x: spot.x, z: spot.z, phase: Math.random() * 6.28,
      i, glowA: i * 2, glowB: i * 2 + 1,
    });
  }
  bodies.instanceColor.needsUpdate = true;
  glows.instanceColor.needsUpdate = true;
  rings.instanceColor.needsUpdate = true;
  beacons.instanceColor.needsUpdate = true;
  return { bodies, glows, rings, beacons, items };
}

function updateLootBoxes(boxes, t, dummy) {
  if (!boxes) return;
  const { bodies, glows, rings, beacons, items } = boxes;
  for (let k = 0; k < items.length; k++) {
    const b = items[k];
    const shown = b.it.obj.visible && !b.it.data.opened;
    const bob = shown ? Math.sin(t * 1.6 + b.phase) * 0.1 : 0;
    const y = 0.55 + bob;
    const spin = t * 0.5 + b.phase;
    const s = shown ? 0.68 : 0;
    dummy.position.set(b.x, y - 0.05, b.z);
    dummy.rotation.set(0, spin, 0);
    dummy.scale.set(s, s * 0.8, s);
    dummy.updateMatrix();
    bodies.setMatrixAt(b.i, dummy.matrix);
    // two bright bars near the lid: the "open me" tell at 10m
    dummy.position.set(b.x, y + 0.16, b.z);
    dummy.scale.set(s * 1.06, s * 0.14, s * 1.06);
    dummy.updateMatrix();
    glows.setMatrixAt(b.glowA, dummy.matrix);
    dummy.position.set(b.x, y + 0.32, b.z);
    dummy.scale.set(s * 1.02, s * 0.09, s * 1.02);
    dummy.updateMatrix();
    glows.setMatrixAt(b.glowB, dummy.matrix);
    // ground ring so it is findable through the clutter — and gone once the
    // box is opened, or every spent box leaves a marker on the floor
    dummy.position.set(b.x, 0.04, b.z);
    dummy.rotation.set(Math.PI / 2, 0, 0);
    const rs = shown ? 1.1 : 0;
    dummy.scale.set(rs, rs, rs);
    dummy.updateMatrix();
    rings.setMatrixAt(b.i, dummy.matrix);
    // beacon column: additive, so it reads against dark walls without lighting them
    const pulse = shown ? 0.9 + Math.sin(t * 2.2 + b.phase) * 0.1 : 0;
    dummy.position.set(b.x, y + 1.3, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(pulse, shown ? 1 : 0, pulse);
    dummy.updateMatrix();
    beacons.setMatrixAt(b.i, dummy.matrix);
  }
  bodies.instanceMatrix.needsUpdate = true;
  glows.instanceMatrix.needsUpdate = true;
  rings.instanceMatrix.needsUpdate = true;
  beacons.instanceMatrix.needsUpdate = true;
}

/* Sponsor altar: gold, sterile, and legally binding. A lit contract slab on a
   gold plinth, with the label the audience is supposed to read. */
function makeAltar(G) {
  const g = new THREE.Group();
  const gold = surfaceMaterial('gold', { color: 0xffffff });
  const goldDark = surfaceMaterial('gold', { color: 0x8a7a4a });
  const paper = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xd8d2c0) });
  const ink = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2a2418) });

  const base = new THREE.Mesh(G.box, goldDark);
  base.scale.set(2.4, 0.28, 1.5);
  base.position.y = 0.14;
  const step = new THREE.Mesh(G.box, gold);
  step.scale.set(2.0, 0.16, 1.2);
  step.position.y = 0.36;
  const slab = new THREE.Mesh(G.box, paper);
  slab.scale.set(1.5, 0.05, 0.95);
  slab.position.y = 0.47;
  slab.rotation.x = -0.12;
  const inkBar = new THREE.Mesh(G.box, ink);
  inkBar.scale.set(1.2, 0.02, 0.06);
  inkBar.position.set(0, 0.5, 0.16);
  inkBar.rotation.x = -0.12;
  const pedA = new THREE.Mesh(G.box, gold);
  pedA.scale.set(0.22, 1.2, 0.22);
  pedA.position.set(-0.78, 1.0, -0.4);
  const pedB = pedA.clone();
  pedB.position.x = 0.78;
  const header = new THREE.Mesh(G.box, gold);
  header.scale.set(1.9, 0.16, 0.32);
  header.position.set(0, 1.66, -0.4);
  const ring = new THREE.Mesh(G.torusSmall, neonMaterial(0xffc040, 1.15));
  ring.scale.set(1.5, 1.5, 1.5);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 1.95;
  const halo = new THREE.Mesh(
    new THREE.CylinderGeometry(1.0, 1.22, 2.1, 12, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc040, transparent: true, opacity: 0.055, side: THREE.DoubleSide, depthWrite: false }),
  );
  halo.position.y = 1.1;
  const label = makeTextSprite('SPONSOR CONTRACT', { color: '#ffd070', scale: 0.44 });
  label.position.set(0, 2.5, -0.4);

  g.add(base, step, slab, inkBar, pedA, pedB, header, ring, halo, label);
  g.userData.ring = ring;
  return g;
}

/* The stairs are the most important object on the floor, so they are built as a
   place rather than as a marker: a kerbed opening, a flight of steps you can
   count, a shaft with a lit landing under it, and light coming up the well.
   The caller hides the floor tile under the well; everything below is what you
   see when you look down. */
function makeStairs(model, theme, G, registerLight) {
  const g = new THREE.Group();
  const accentCol = new THREE.Color(theme.accent);
  const tile = model.tile;
  const dummy = new THREE.Object3D();

  const openW = tile * 0.80;
  const openD = tile * 0.88;
  const halfW = openW / 2, halfD = openD / 2;
  const steps = 7;
  const rise = 0.34;
  const tread = openD / steps;                 // the flight fits inside the well
  const drop = steps * rise;                   // 2.38m below the floor
  const landing = 2.4;                         // runs on under the floor
  const shaftDepth = drop + 1.1;
  const backZ = -(halfD + landing);

  const kerbMat = surfaceMaterial('slab', {
    color: 0x7d8a92, override: { base: '#3a4046', grout: '#14171a', cells: 2 },
  });
  const kerbCap = surfaceMaterial('metal', { color: 0xd2dde6, override: { base: '#6e7c88', accent: '#95a3ae' } });
  const shaftMat = surfaceMaterial('metal', {
    color: 0x76828c, override: { base: '#2a3238', accent: '#3b444c' },
    emissive: theme.accent, emissiveIntensity: 0.1,
  });
  const stepMat = surfaceMaterial('slab', {
    color: 0x8e969e, override: { base: '#3e444a', grout: '#15181b', cells: 2 },
    emissive: theme.accent, emissiveIntensity: 0.05,
  });
  // risers, in near-black: without a dark band under each nosing a flight of
  // steps lit from above is one flat wedge
  const riserMat = surfaceMaterial('metal', {
    color: 0x2a2f34, override: { base: '#15181b', accent: '#22272c' },
  });
  const landingMat = surfaceMaterial('slab', {
    color: 0xc8b070, override: { base: '#5c5240', grout: '#1e1a14', cells: 2 },
    emissive: theme.accent, emissiveIntensity: 0.3,
  });

  // ---- kerb: the lip of the hole, 0.3m proud so you can see the edge of it
  const kerbW = (tile - openW) / 2;
  const kerbD = (tile - openD) / 2;
  const kerbH = 0.26;
  const kerbParts = [
    [-(halfW + kerbW / 2), kerbH / 2, 0, kerbW, kerbH, tile],
    [halfW + kerbW / 2, kerbH / 2, 0, kerbW, kerbH, tile],
    [0, kerbH / 2, halfD + kerbD / 2, openW, kerbH, kerbD],
    [0, kerbH / 2, -(halfD + kerbD / 2), openW, kerbH, kerbD],
  ];
  const kerb = new THREE.InstancedMesh(G.box, kerbMat, kerbParts.length);
  for (let i = 0; i < kerbParts.length; i++) {
    const [x, y, z, sx, sy, sz] = kerbParts[i];
    dummy.position.set(x, y, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    kerb.setMatrixAt(i, dummy.matrix);
  }
  kerb.instanceMatrix.needsUpdate = true;
  g.add(kerb);

  // metal capping on the kerb: a hard bright edge is what sells the height
  const cap = new THREE.InstancedMesh(G.box, kerbCap, kerbParts.length);
  for (let i = 0; i < kerbParts.length; i++) {
    const [x, , z, sx, , sz] = kerbParts[i];
    dummy.position.set(x, kerbH + 0.03, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(sx + 0.06, 0.06, sz + 0.06);
    dummy.updateMatrix();
    cap.setMatrixAt(i, dummy.matrix);
  }
  cap.instanceMatrix.needsUpdate = true;
  g.add(cap);

  // hazard tape on the kerb face: "hole", said in the language of the building
  const tapeMat = surfaceMaterial('hazard', { color: 0xb8b8b8, override: { repeat: 0.6 } });
  const tape = new THREE.InstancedMesh(G.box, tapeMat, 4);
  for (let i = 0; i < kerbParts.length; i++) {
    const [x, , z, sx, , sz] = kerbParts[i];
    const alongX = sx > sz;
    dummy.position.set(x, kerbH * 0.45, z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(alongX ? sx + 0.02 : 0.03, kerbH * 0.5, alongX ? 0.03 : sz + 0.02);
    // tape goes on the outside face of each kerb run
    if (alongX) dummy.position.z += Math.sign(z) * (sz / 2 + 0.012);
    else dummy.position.x += Math.sign(x) * (sx / 2 + 0.012);
    dummy.updateMatrix();
    tape.setMatrixAt(i, dummy.matrix);
  }
  tape.instanceMatrix.needsUpdate = true;
  g.add(tape);

  // ---- shaft: walls from the floor line down to the landing
  const shaftLen = 2 * halfD + landing + 0.24;
  const shaftParts = [
    [-(halfW + 0.07), -shaftDepth / 2, -(halfD + landing) / 2 + halfD / 2, 0.14, shaftDepth, shaftLen],
    [halfW + 0.07, -shaftDepth / 2, -(halfD + landing) / 2 + halfD / 2, 0.14, shaftDepth, shaftLen],
    [0, -shaftDepth / 2, halfD + 0.07, openW + 0.28, shaftDepth, 0.14],
    [0, -shaftDepth / 2, backZ - 0.07, openW + 0.28, shaftDepth, 0.14],
  ];
  const shaft = new THREE.InstancedMesh(G.box, shaftMat, shaftParts.length);
  for (let i = 0; i < shaftParts.length; i++) {
    const [x, y, z, sx, sy, sz] = shaftParts[i];
    dummy.position.set(x, y, z); dummy.rotation.set(0, 0, 0); dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    shaft.setMatrixAt(i, dummy.matrix);
  }
  shaft.instanceMatrix.needsUpdate = true;
  g.add(shaft);

  // ---- landing floor, and the step mass above it
  const landingMesh = new THREE.Mesh(G.box, landingMat);
  landingMesh.scale.set(openW + 0.1, 0.24, landing + 0.3);
  landingMesh.position.set(0, -shaftDepth + 0.12, backZ + landing / 2 + 0.1);
  g.add(landingMesh);

  const stepMesh = new THREE.InstancedMesh(G.box, stepMat, steps);
  for (let i = 0; i < steps; i++) {
    const topY = -rise * (i + 1);
    const h = shaftDepth + topY;
    dummy.position.set(0, topY - h / 2, halfD - tread * (i + 0.5));
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(openW - 0.06, h, tread + 0.02);
    dummy.updateMatrix();
    stepMesh.setMatrixAt(i, dummy.matrix);
  }
  stepMesh.instanceMatrix.needsUpdate = true;
  g.add(stepMesh);

  const risers = new THREE.InstancedMesh(G.box, riserMat, steps);
  for (let i = 0; i < steps; i++) {
    const topY = -rise * (i + 1);
    dummy.position.set(0, topY - rise / 2 + 0.02, halfD - tread * i - 0.04);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(openW - 0.1, rise * 0.84, 0.1);
    dummy.updateMatrix();
    risers.setMatrixAt(i, dummy.matrix);
  }
  risers.instanceMatrix.needsUpdate = true;
  g.add(risers);

  // nosing lights: a broken line running down the flight, which is the thing
  // that reads as "stairs" from across a dark room
  const nosing = new THREE.InstancedMesh(G.box, neonMaterial(new THREE.Color(theme.accent).lerp(new THREE.Color(0xfff0d0), 0.45).getHex(), 1.3), steps);
  for (let i = 0; i < steps; i++) {
    const topY = -rise * (i + 1);
    dummy.position.set(0, topY + 0.012, halfD - tread * i - 0.03);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(openW - 0.18, 0.035, 0.07);
    dummy.updateMatrix();
    nosing.setMatrixAt(i, dummy.matrix);
  }
  nosing.instanceMatrix.needsUpdate = true;
  g.add(nosing);

  // ---- light spilling up out of the well
  const bottomGlow = new THREE.Mesh(new THREE.PlaneGeometry(openW * 1.1, openD * 0.9), new THREE.MeshBasicMaterial({
    map: glowTexture(), color: accentCol, transparent: true,
    opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  bottomGlow.rotation.x = -Math.PI / 2;
  bottomGlow.position.set(0, -shaftDepth + 0.3, backZ + landing * 0.6);
  g.add(bottomGlow);

  const beamGeo = new THREE.CylinderGeometry(openW * 0.34, openW * 0.52, 4.4, 14, 1, true);
  const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
    map: glowTexture(), color: accentCol, transparent: true, opacity: 0.03,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  beam.position.set(0, 2.0, -halfD * 0.35);
  g.add(beam);

  // dust in the light: cheap, and it makes the shaft read as air moving
  const dustMat = new THREE.MeshBasicMaterial({
    map: glowTexture(), color: accentCol, transparent: true, opacity: 0.5,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const dust = new THREE.InstancedMesh(G.plane, dustMat, 16);
  dust.frustumCulled = false;
  dust.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  g.add(dust);
  const dustData = [];
  for (let i = 0; i < 16; i++) {
    dustData.push({
      x: (Math.random() - 0.5) * openW * 0.8,
      z: (Math.random() - 0.5) * openD * 0.8,
      phase: Math.random() * 6.28,
      speed: 0.25 + Math.random() * 0.55,
      size: 0.05 + Math.random() * 0.09,
    });
  }

  // ---- the pool of light it throws on the floor, visible from the far wall
  const spillGeo = new THREE.RingGeometry(Math.max(halfW, halfD) + 0.2, Math.max(halfW, halfD) + 3.4, 30);
  const spill = new THREE.Mesh(spillGeo, new THREE.MeshBasicMaterial({
    map: glowTexture(), color: accentCol, transparent: true, opacity: 0.34,
    depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  spill.rotation.x = -Math.PI / 2;
  spill.position.set(0, 0.05, 0);
  g.add(spill);

  // Two lights: one at the mouth so the floor around it is lit, one down the
  // well so the descent actually glows instead of going black at -1m.
  const top = new THREE.PointLight(new THREE.Color(theme.accent).lerp(new THREE.Color(0xfff2e0), 0.45), 14, 13, 1.7);
  top.position.set(0, 1.1, -halfD * 0.2);
  top.userData.base = 15;
  top.userData.prio = 1;
  top.userData.flicker = false;
  g.add(top);
  registerLight(top);

  const well = new THREE.PointLight(new THREE.Color(theme.accent).lerp(new THREE.Color(0xffe6c0), 0.3), 9, 9, 1.6);
  well.position.set(0, -1.9, backZ + landing * 0.5);
  well.userData.base = 9;
  well.userData.prio = 1;
  well.userData.flicker = false;
  g.add(well);
  registerLight(well);

  const label = makeTextSprite('DESCEND', { color: `#${accentCol.getHexString()}`, scale: 0.85 });
  label.position.set(0, 2.5, halfD + 0.75);
  g.add(label);

  g.userData.update = (t) => {
    for (let i = 0; i < dustData.length; i++) {
      const d = dustData[i];
      const span = 3.6;
      const y = ((t * d.speed + d.phase * 0.4) % 1) * span - 0.9;
      dummy.position.set(d.x + Math.sin(t * 0.6 + d.phase) * 0.25, y, d.z + Math.cos(t * 0.5 + d.phase) * 0.25);
      dummy.rotation.set(0, 0, 0);
      const fade = 0.35 + 0.65 * Math.sin(Math.PI * ((y + 0.9) / span));
      dummy.scale.set(d.size * fade, d.size * fade, d.size * fade);
      dummy.updateMatrix();
      dust.setMatrixAt(i, dummy.matrix);
    }
    dust.instanceMatrix.needsUpdate = true;
    beam.rotation.y = t * 0.06;
    dustMat.opacity = 0.3 + Math.sin(t * 1.7) * 0.08;
  };

  return g;
}

/* -------------------------------------------------- interior structures */

/* A big generated hall is a flat empty box, and no amount of wall trim fixes
   that: rooms need furniture. Everything below is planned from the FloorModel
   alone and rendered instanced.

   The floor looks like a room only if you can walk around what's in it, so every
   piece is verified against a flood fill: if placing it would cut the floor, it
   is not placed. Cells that block are handed back to the collision model, so
   mobs path around a partition instead of into it. */

function planInteriors(model) {
  const { width, height, tile, grid, rooms } = model;
  // a synthetic model (tests, a hand-built preview) may carry no rng: furnish
  // it plainly rather than throwing
  const rng = model.rng || {
    float: (a, b) => (a + b) / 2, chance: () => false,
    pick: (a) => a[0], shuffle: (a) => a,
  };
  const pieces = [];
  const blocked = new Set();
  const crateCells = new Set();
  if (!rooms || !rooms.length) return { pieces, blocked, crateCells };

  const idx = (x, y) => y * width + x;
  const isFloor = (x, y) => x >= 0 && y >= 0 && x < width && y < height && grid[idx(x, y)] === FLOOR;
  const cellOf = (p) => [Math.floor(p.x / tile), Math.floor(p.z / tile)];

  // keep-out: nothing may stand this close to something the game needs to show
  const keepAny = new Set();
  const keepSolid = new Set();
  const poi = [model.start, model.stairs, model.altarSpot, ...(model.boxSpots || [])];
  for (const p of poi) {
    if (!p) continue;
    const [cx, cy] = cellOf(p);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) keepAny.add(idx(cx + dx, cy + dy));
    }
  }
  for (const hz of (model.hazards || [])) {
    for (let y = hz.cy - 1; y <= hz.cy + hz.h; y++) {
      for (let x = hz.cx - 1; x <= hz.cx + hz.w; x++) keepAny.add(idx(x, y));
    }
  }
  for (const c of keepAny) keepSolid.add(c);
  // a mob spawn inside a solid piece is a bug the player can see, and a mob
  // cannot path out of a crate. Props are decoration: one swallowed by a wall is
  // skipped at draw time (buildProps), so they do not veto a piece.
  for (const p of (model.spawnSpots || [])) keepSolid.add(idx(...cellOf(p)));

  const totalFloor = grid.reduce((n, v) => n + (v === FLOOR ? 1 : 0), 0);
  const [sx, sy] = cellOf(model.start);
  const seen = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);

  /* Flood the whole floor from the start with `extra` treated as solid. True
     when every walkable cell is still reachable, i.e. the piece is furniture
     and not a wall across the only way through. */
  function stillConnected(extra) {
    seen.fill(0);
    if (!isFloor(sx, sy) || blocked.has(idx(sx, sy)) || extra.has(idx(sx, sy))) return false;
    let head = 0, tail = 0, n = 0;
    queue[tail++] = sy * width + sx;
    seen[sy * width + sx] = 1;
    while (head < tail) {
      const i = queue[head++];
      n++;
      const x = i % width, y = (i / width) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (!isFloor(nx, ny)) continue;
        const ni = idx(nx, ny);
        if (seen[ni] || blocked.has(ni) || extra.has(ni)) continue;
        seen[ni] = 1;
        queue[tail++] = ni;
      }
    }
    return n === totalFloor - blocked.size - extra.size;
  }

  /* A cell the piece needs must be clear floor and clear of the keep-out zones.
     `gap` also keeps one cell of air between pieces, so furniture does not fuse
     into a wall nobody planned. */
  const cellFree = (x, y, solid, gap) => {
    if (!isFloor(x, y)) return false;
    const i = idx(x, y);
    if ((solid ? keepSolid : keepAny).has(i)) return false;
    if (blocked.has(i)) return false;
    if (gap) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (blocked.has(idx(x + dx, y + dy))) return false;
        }
      }
    }
    return true;
  };

  const rint = (a, b) => a + Math.floor(rng.float(0, b - a + 1));

  // one candidate per type; returns the piece or null. `inset` is how far from
  // the room's edge the piece prefers to stand: furniture jammed against a wall
  // just reads as more wall.
  function tryPartition(room, inset = 1) {
    const horiz = rng.chance(0.5);
    const len = rint(2, 3);
    const spanX = horiz ? room.w : room.h;
    if (spanX < len + inset * 2 + 1) return null;
    const tx = horiz
      ? room.x + inset + rint(0, room.w - len - inset * 2)
      : room.x + inset + rint(0, room.w - 1 - inset * 2);
    const ty = horiz
      ? room.y + inset + rint(0, room.h - 1 - inset * 2)
      : room.y + inset + rint(0, room.h - len - inset * 2);
    if (tx < room.x || ty < room.y) return null;
    const cells = [];
    for (let i = 0; i < len; i++) cells.push(horiz ? { x: tx + i, y: ty } : { x: tx, y: ty + i });
    // both ends must have a gap you can walk through
    const before = horiz ? { x: tx - 1, y: ty } : { x: tx, y: ty - 1 };
    const after = horiz ? { x: tx + len, y: ty } : { x: tx, y: ty + len };
    if (!isFloor(before.x, before.y) || !isFloor(after.x, after.y)) return null;
    for (const c of cells) if (!cellFree(c.x, c.y, true, true)) return null;
    return { type: 'partition', cells, horiz, tx, ty, len };
  }

  function tryCrates(room, inset = 1) {
    // one cell: a crate stack has to fit inside the space it blocks
    if (room.w < 2 + inset * 2 || room.h < 2 + inset * 2) return null;
    const tx = room.x + inset + rint(0, room.w - 1 - inset * 2);
    const ty = room.y + inset + rint(0, room.h - 1 - inset * 2);
    if (!cellFree(tx, ty, true, false)) return null;
    return { type: 'crates', cells: [{ x: tx, y: ty }], horiz: false, tx, ty, len: 1 };
  }

  function trySheeting(room) {
    const horiz = rng.chance(0.5);
    const len = rint(2, 3);
    if ((horiz ? room.w : room.h) < len + 1) return null;
    const tx = room.x + rint(0, room.w - (horiz ? len : 1));
    const ty = room.y + rint(0, room.h - (horiz ? 1 : len));
    const cells = [];
    for (let i = 0; i < len; i++) cells.push(horiz ? { x: tx + i, y: ty } : { x: tx, y: ty + i });
    // hanging plastic blocks nothing, so it only has to keep clear of the POIs
    for (const c of cells) if (!isFloor(c.x, c.y) || keepAny.has(idx(c.x, c.y))) return null;
    for (const c of cells) if (blocked.has(idx(c.x, c.y))) return null;
    return { type: 'sheeting', cells, horiz, tx, ty, len };
  }

  function tryPipes(room) {
    if (room.w < 2 || room.h < 2) return null;
    const tx = room.x + rint(0, room.w - 1);
    const ty = room.y + rint(0, room.h - 1);
    if (!cellFree(tx, ty, true, false)) return null;
    return { type: 'pipes', cells: [{ x: tx, y: ty }], horiz: false, tx, ty, len: 1 };
  }

  const attempts = { partition: tryPartition, crates: tryCrates, sheeting: trySheeting, pipes: tryPipes };
  const solids = ['partition', 'crates', 'pipes'];

  for (const room of rooms) {
    const area = room.w * room.h;
    if (room.w < 5 || room.h < 5) continue;                   // closets stay empty
    // Bigger room, more furniture; a hall the size of a warehouse floor gets a
    // handful of set pieces rather than the same four an 8x8 room takes.
    const want = area >= 200 ? 6 : area >= 120 ? 5 : area >= 80 ? 4 : area >= 55 ? 3 : area >= 36 ? 2 : 1;
    let placed = 0;
    // each room cycles its own order of pieces, so a floor is a mix and not
    // fifteen copies of whatever the rng liked
    const order = rng.shuffle(solids);
    for (let attempt = 0; attempt < 60 && placed < want; attempt++) {
      const type = order[attempt % order.length];
      let piece = null;
      // stand the piece out in the floor first, and only push it against a wall
      // when the room is too tight for anything else
      for (const inset of [2, 1, 0]) {
        piece = attempts[type](room, inset);
        if (piece) break;
      }
      if (!piece) continue;
      const newCells = new Set();
      for (const c of piece.cells) newCells.add(idx(c.x, c.y));
      if (!stillConnected(newCells)) continue;
      for (const c of newCells) blocked.add(c);
      if (piece.type === 'crates') for (const c of newCells) crateCells.add(c);
      pieces.push(piece);
      placed++;
    }
  }

  /* Cheap second pass: hanging plastic costs one draw call, blocks nothing and
     reads as a set being struck, so it goes into any room with space for it --
     including the big ones the solid pass had to leave open. */
  for (const room of rooms) {
    if (room.w < 5 || room.h < 5) continue;
    if (!rng.chance(0.75)) continue;
    for (let attempt = 0; attempt < 14; attempt++) {
      const piece = trySheeting(room);
      if (!piece) continue;
      let clash = false;
      for (const c of piece.cells) if (blocked.has(idx(c.x, c.y))) clash = true;
      if (clash) continue;
      pieces.push(piece);
      break;
    }
  }

  return { pieces, blocked, crateCells };
}

/* Geometry for the planned pieces. Everything shares the prop geometry and the
   existing prop materials, so four kinds of furniture cost three draw calls. */
function buildInteriors(plan, model, theme, G, M, batch, wallMat, sheetingMat) {
  const { tile } = model;
  const top = CFG.wallHeight;
  const darker = new THREE.Color(0.82, 0.82, 0.84);
  const crateCol = new THREE.Color();

  for (const piece of plan.pieces) {
    if (piece.type === 'partition') {
      const { horiz, tx, ty, len } = piece;
      const cx = horiz ? (tx + len / 2) * tile : (tx + 0.5) * tile;
      const cz = horiz ? (ty + 0.5) * tile : (ty + len / 2) * tile;
      // Built cell by cell out of the same wall block the rooms use, so the
      // brick and mortar run through it instead of being stretched over one
      // 12m face. Wall height, cell deep, gaps at both ends to walk around.
      for (const c of piece.cells) {
        put(batch, 'ipart', G.wallCell, wallMat, (c.x + 0.5) * tile, top / 2, (c.y + 0.5) * tile,
          0, 0, 0, 1, 1, 1, darker);
      }
      // plinth and cap: what makes a slab read as built rather than extruded
      const sx = horiz ? len * tile : tile;
      const sz = horiz ? tile : len * tile;
      put(batch, 'ipdark', G.box, M.propDark, cx, 0.18, cz, 0, 0, 0, sx + 0.06, 0.36, sz + 0.06);
      put(batch, 'ipdark', G.box, M.propDark, cx, 1.14, cz, 0, 0, 0, sx + 0.05, 0.14, sz + 0.05);
      // the same lit dado the room walls wear, so a screen wall belongs to the
      // building instead of looking like a texture block dropped in it
      const trim = neonMaterial(theme.accent, 1.9);
      put(batch, 'ipartTrim', G.box, trim, cx, 0.44, cz + sz / 2 - 0.02, 0, 0, 0, sx - 0.1, 0.07, 0.1);
      put(batch, 'ipartTrim', G.box, trim, cx, 0.44, cz - sz / 2 + 0.02, 0, 0, 0, sx - 0.1, 0.07, 0.1);
      put(batch, 'ipartTrim', G.box, trim, cx + sx / 2 - 0.02, 0.44, cz, 0, 0, 0, 0.1, 0.07, sz - 0.1);
      put(batch, 'ipartTrim', G.box, trim, cx - sx / 2 + 0.02, 0.44, cz, 0, 0, 0, 0.1, 0.07, sz - 0.1);
      put(batch, 'ipdark', G.box, M.ceilDark, cx, top - 0.14, cz, 0, 0, 0, sx + 0.08, 0.18, sz + 0.08);
    } else if (piece.type === 'crates') {
      // One cell, filled edge to edge: the footprint has to match what blocks
      // you, or cover turns into an invisible wall.
      const cx = (piece.tx + 0.5) * tile;
      const cz = (piece.ty + 0.5) * tile;
      const foot = tile * 0.8;
      // slatted pallet, then a low cluster: cover you can shoot over
      for (let i = 0; i < 4; i++) {
        const oz2 = (i - 1.5) * (foot / 4.2);
        put(batch, 'crate', G.box, M.propWood, cx, 0.055, cz + oz2, 0, 0, 0, foot, 0.11, foot / 5.6,
          crateCol.setRGB(0.78, 0.72, 0.62));
      }
      const layout = [
        [-0.78, -0.62, 1.0], [-0.5, 0.72, 0.94], [0.86, -0.4, 1.08], [0.62, 0.66, 0.86],
      ];
      for (let i = 0; i < layout.length; i++) {
        const [lx, lz, base] = layout[i];
        const s2 = base * (0.94 + (hash2(i + 3, piece.tx + piece.ty * 5) % 100) / 100 * 0.2);
        const v = 1.0 + (hash2(i + 5, piece.tx * 3 + piece.ty) % 100) / 100 * 0.42;
        crateCol.setRGB(v, v * 0.96, v * 0.88);
        put(batch, 'crate', G.box, M.propWood, cx + lx, 0.11 + s2 / 2, cz + lz,
          0, (hash2(i + 2, piece.tx) % 100 / 100 - 0.5) * 0.5, 0, s2, s2, s2, crateCol);
        if (i < 2) {
          // steel strapping: an unmarked box reads as a pixel at range
          put(batch, 'band', G.torus, M.propDark, cx + lx, 0.12 + s2 / 2, cz + lz,
            Math.PI / 2, 0, 0, s2 * 1.03, s2 * 1.03, 0.5);
        }
      }
      // one crate up on top of the stack, still under head height
      put(batch, 'crate', G.box, M.propWood, cx - 0.52, 0.11 + 1.0 + 0.42, cz + 0.06,
        0, 0.22, 0, 0.84, 0.84, 0.84, crateCol.setRGB(1.22, 1.16, 1.04));
    } else if (piece.type === 'pipes') {
      // A plant riser, not a lamppost: a full-cell plinth with a bundle of pipes
      // and bracing, so the cell that stops you is the cell you can see.
      const cx = (piece.tx + 0.5) * tile, cz = (piece.ty + 0.5) * tile;
      const foot = tile * 0.82;
      put(batch, 'ipdark', G.box, M.propMetal, cx, 0.09, cz, 0, 0, 0, foot, 0.18, foot);
      const offs = [[-0.95, -0.7, 0.3], [-0.4, 0.5, 0.22], [0.35, -0.45, 0.26], [0.95, 0.35, 0.2], [0.1, -0.95, 0.16]];
      for (let i = 0; i < offs.length; i++) {
        const [ox, oz, r] = offs[i];
        put(batch, 'rpipe', G.cyl, M.duct, cx + ox, top / 2, cz + oz, 0, 0, 0, r, top, r);
        put(batch, 'barrel', G.cyl, M.propMetal, cx + ox, 0.3, cz + oz, 0, 0, 0, r + 0.1, 0.26, r + 0.1);
        put(batch, 'barrel', G.cyl, M.propMetal, cx + ox, top - 0.4, cz + oz, 0, 0, 0, r + 0.12, 0.3, r + 0.12);
      }
      // cross bracing at two heights, plus a hand valve
      for (const by of [1.1, 2.5]) {
        put(batch, 'ipdark', G.box, M.propMetal, cx, by, cz - 0.7, 0, 0, 0, foot * 0.9, 0.09, 0.09);
        put(batch, 'ipdark', G.box, M.propMetal, cx, by, cz + 0.6, 0, 0, 0, foot * 0.9, 0.09, 0.09);
      }
      put(batch, 'band', G.torus, M.propDark, cx - 0.95, 1.6, cz - 0.7, Math.PI / 2, 0, 0, 0.95, 0.95, 0.6);
      put(batch, 'rpipe', G.cyl, M.duct, cx - 0.95, 1.6, cz - 0.7, 0, 0, Math.PI / 2, 0.1, 0.8, 0.1);
    }
  }

  // sheeting needs its own transparent material and its own mesh
  for (const piece of plan.pieces) {
    if (piece.type !== 'sheeting') continue;
    const { horiz, tx, ty, len } = piece;
    const x0 = (horiz ? tx : tx + 0.5) * tile;
    const z0 = (horiz ? ty + 0.5 : ty) * tile;
    const span = len * tile;
    const railY = top - 0.26;
    put(batch, 'ipdark', G.box, M.propDark,
      horiz ? x0 + span / 2 : x0, railY, horiz ? z0 : z0 + span / 2,
      0, 0, 0, horiz ? span : 0.1, 0.1, horiz ? 0.1 : span);
    const strips = Math.max(3, Math.round(span / 0.62));
    for (let i = 0; i < strips; i++) {
      const t = (i + 0.5) / strips - 0.5;
      const swing = (hash2(i + 4, tx * 7 + ty) % 100 / 100 - 0.5) * 0.14;
      const drop = 1.5 + (hash2(i + 9, ty * 3 + tx) % 100) / 100 * 1.1;
      const sx = horiz ? 0.3 : 0.05;
      const sz = horiz ? 0.05 : 0.3;
      const px = horiz ? x0 + span / 2 + t * span : x0 + swing;
      const pz = horiz ? z0 + swing : z0 + span / 2 + t * span;
      put(batch, 'sheet', G.box, sheetingMat, px, railY - drop / 2, pz, 0, swing * 2, 0, sx, drop, sz);
    }
  }
}

/* ------------------------------------------------------------------ build */

export function buildFloorMesh(model) {
  const { width, height, tile, grid, theme } = model;
  const group = new THREE.Group();
  group.name = `floor-${model.index}`;

  /* Furniture first: the pieces that stand in a room are solid, so they have to
     exist before the collision model does. Two grids come out of this: the real
     one (geometry, collapse) and a copy with the furniture marked as wall
     (movement, pathing, line of sight). */
  const interior = planInteriors(model);
  group.userData.interior = interior.pieces;   // debug/QA: what furniture this floor got
  let collision;
  if (interior.blocked.size) {
    const colGrid = new Uint8Array(grid);
    for (const i of interior.blocked) colGrid[i] = WALL;
    collision = makeCollision({ ...model, grid: colGrid });
    // Crates are low cover: they stop you walking through, but a bolt flies over
    // them, which is the whole point of shooting from behind one.
    if (interior.crateCells.size) {
      const rawIsBlocked = collision.isBlocked;
      const crates = interior.crateCells;
      collision.isBlocked = (x, z) => crates.has(Math.floor(z / tile) * width + Math.floor(x / tile)) ? false : rawIsBlocked(x, z);
    }
  } else {
    collision = makeCollision(model);
  }

  const disposables = [];
  const lights = [];
  const interactables = [];
  const rng = model.rng || { float: (a, b) => (a + b) / 2, angle: () => 0, pick: (a) => a[0], chance: () => false };
  const wallTop = CFG.wallHeight;

  const G = makeAssets();
  for (const geo of Object.values(G)) disposables.push(geo);
  // a wall-sized block, so interior partitions are built out of real cells and
  // their brickwork lines up with the room walls instead of being stretched
  G.wallCell = new THREE.BoxGeometry(tile, wallTop, tile);
  disposables.push(G.wallCell);

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  let floorCount = 0, wallCount = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] === FLOOR) floorCount++;
    else if (grid[i] === WALL) wallCount++;
  }

  /* ---------------------------------------------------------- surfaces */
  const floorMat = surfaceMaterial(theme.surface.floor, {
    color: theme.surface.floorTint ?? 0xffffff,
  });
  const wallMat = surfaceMaterial(theme.surface.wall, {
    color: theme.surface.wallTint ?? 0xffffff,
  });

  // ---- floors ------------------------------------------------------
  const floorGeo = new THREE.BoxGeometry(tile, 0.5, tile);
  disposables.push(floorGeo);
  const floorMesh = new THREE.InstancedMesh(floorGeo, floorMat, Math.max(1, floorCount));
  floorMesh.receiveShadow = true;
  floorMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  floorMesh.frustumCulled = false;

  const idxOf = new Map();
  let fi = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (grid[i] !== FLOOR) continue;
      dummy.position.set((x + 0.5) * tile, -0.25, (y + 0.5) * tile);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      floorMesh.setMatrixAt(fi, dummy.matrix);
      idxOf.set(i, fi);
      fi++;
    }
  }
  floorMesh.count = fi;
  floorMesh.instanceMatrix.needsUpdate = true;

  // subtle per-tile tint so a big floor is not a flat sheet
  const floorColors = new Float32Array(Math.max(1, fi) * 3);
  for (let i = 0; i < fi; i++) {
    const v = 0.84 + Math.random() * 0.2;
    floorColors[i * 3] = v; floorColors[i * 3 + 1] = v; floorColors[i * 3 + 2] = v;
  }
  floorMesh.instanceColor = new THREE.InstancedBufferAttribute(floorColors, 3);
  group.add(floorMesh);

  // ---- walls -------------------------------------------------------
  const wallGeo = new THREE.BoxGeometry(tile, wallTop, tile);
  disposables.push(wallGeo);
  const wallMesh = new THREE.InstancedMesh(wallGeo, wallMat, Math.max(1, wallCount));
  wallMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  wallMesh.frustumCulled = false;
  let wi = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] !== WALL) continue;
      dummy.position.set((x + 0.5) * tile, wallTop / 2, (y + 0.5) * tile);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      wallMesh.setMatrixAt(wi, dummy.matrix);
      wi++;
    }
  }
  wallMesh.count = wi;
  wallMesh.instanceMatrix.needsUpdate = true;
  const wallColors = new Float32Array(Math.max(1, wi) * 3);
  for (let i = 0; i < wi; i++) {
    const v = 0.74 + Math.random() * 0.3;
    wallColors[i * 3] = v; wallColors[i * 3 + 1] = v; wallColors[i * 3 + 2] = v;
  }
  wallMesh.instanceColor = new THREE.InstancedBufferAttribute(wallColors, 3);
  group.add(wallMesh);

  // ---- ceilings -----------------------------------------------------
  // The ceiling is the biggest surface in the frame and the one nobody lights,
  // so left to itself it reads brighter than the floor and the room goes flat.
  // Its colour is pulled well down, its self-lit term is a third dimmer, and
  // every panel is tinted on its own: water damage, soot, and the odd tile the
  // contractor never fitted, with black plenum above it.
  const ceilGeo = new THREE.BoxGeometry(tile, 0.3, tile);
  disposables.push(ceilGeo);
  const ceilTint = new THREE.Color(theme.surface.wallTint ?? 0xffffff).multiplyScalar(0.46);
  const ceilMat = surfaceMaterial('ceil', {
    color: ceilTint,
    // a little self-lighting keeps the relief visible in corners; without it
    // every lamp, duct and grate up there reads as a black shape on black
    emissive: new THREE.Color(theme.ambient.color).multiplyScalar(0.62),
    emissiveIntensity: 0.32,
  });
  const ceilMesh = new THREE.InstancedMesh(ceilGeo, ceilMat, Math.max(1, floorCount));
  ceilMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ceilMesh.frustumCulled = false;
  const ceilColors = new Float32Array(Math.max(1, floorCount) * 3);
  const ceilOf = new Map();
  const skipCells = [];
  const stain = new THREE.Color();
  let ci = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (grid[i] !== FLOOR) continue;
      const h = hash2(x * 7 + 11, y * 13 + 5);
      ceilOf.set(i, ci);
      if (h % 43 === 0) {
        // missing panel: nothing above it but the dark of the plenum
        dummy.position.set((x + 0.5) * tile, wallTop - 0.15, (y + 0.5) * tile);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.updateMatrix();
        ceilMesh.setMatrixAt(ci, dummy.matrix);
        skipCells.push({ x, y });
      } else {
        dummy.position.set((x + 0.5) * tile, wallTop - 0.15, (y + 0.5) * tile);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        ceilMesh.setMatrixAt(ci, dummy.matrix);
        const band = h % 100;
        if (band < 9) {
          // water damage: rust-brown, and darker at the middle of the stain
          stain.setRGB(0.62 + Math.random() * 0.1, 0.5 + Math.random() * 0.08, 0.4 + Math.random() * 0.06);
        } else if (band < 22) {
          stain.setRGB(0.56, 0.6, 0.62);          // soot / cold-aisle staining
        } else {
          const v = 0.7 + ((h >>> 9) % 100) / 100 * 0.26;
          stain.setRGB(v, v, v);
        }
        ceilColors[ci * 3] = stain.r;
        ceilColors[ci * 3 + 1] = stain.g;
        ceilColors[ci * 3 + 2] = stain.b;
      }
      ci++;
    }
  }
  ceilMesh.count = ci;
  ceilMesh.instanceMatrix.needsUpdate = true;
  ceilMesh.instanceColor = new THREE.InstancedBufferAttribute(ceilColors, 3);
  group.add(ceilMesh);

  // Black above the missing panels: without it you look straight into the fog
  // and the hole reads as a hole in the shader rather than in the ceiling.
  if (skipCells.length) {
    const plenumMat = new THREE.MeshBasicMaterial({ color: 0x101319 });
    disposables.push(plenumMat);
    const plenum = new THREE.InstancedMesh(G.box, plenumMat, skipCells.length);
    plenum.frustumCulled = false;
    for (let k = 0; k < skipCells.length; k++) {
      const sc = skipCells[k];
      dummy.position.set((sc.x + 0.5) * tile, wallTop + 0.42, (sc.y + 0.5) * tile);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(tile * 0.96, 0.9, tile * 0.96);
      dummy.updateMatrix();
      plenum.setMatrixAt(k, dummy.matrix);
    }
    plenum.instanceMatrix.needsUpdate = true;
    group.add(plenum);
  }

  /* --------------------------------------------------------- atmosphere */
  // Moody, never black. The floor under the player, the nearest wall and the
  // room's exit all have to survive on their own even with every fog light off.
  const ambientColor = new THREE.Color(theme.ambient.color).lerp(new THREE.Color(0xffffff), 0.55);
  const ambientLight = new THREE.AmbientLight(ambientColor, theme.ambient.intensity * 2.2 + 1.05);
  group.add(ambientLight);
  // sky/ground split gives surfaces a direction without adding a point light.
  // The ground half is tinted by the theme so ceilings and undersides read too.
  const hemi = new THREE.HemisphereLight(theme.light.color, new THREE.Color(theme.light.color).multiplyScalar(0.3), 1.15);
  group.add(hemi);
  const key = new THREE.DirectionalLight(0xffffff, 0.7);
  key.position.set(6, 14, 8);
  group.add(key);

  const addLight = (x, y, z, color, intensity, distance, prio, flicker = true) => {
    const l = new THREE.PointLight(color, intensity, distance, 1.75);
    l.position.set(x, y, z);
    l.userData.base = intensity;
    l.userData.prio = prio;
    l.userData.flicker = flicker;
    group.add(l);
    lights.push(l);
    return l;
  };

  // The player's light rides high and wide: it is a fill, not a lantern pool.
  // Readability rule: floor within 8m and the nearest wall are always visible.
  const playerLight = addLight(model.start.x, 2.75, model.start.z, 0xffeedd, 20, 26, 0, false);

  /* ------------------------------------------------------------- props */
  const propBatch = new Batch();
  const M = {
    propMetal: surfaceMaterial('metal', { color: 0x9aa1a9 }),
    propDark: surfaceMaterial('metal', { color: 0x4a5058, override: { base: '#22262b', accent: '#3a4047' } }),
    propWood: surfaceMaterial('metal', { color: 0x9a8668, override: { base: '#4a3f30', accent: '#7a6a52' } }),
    bone: surfaceMaterial('wall', { color: 0xd8d0bc, override: { base: '#cfc6ae', accent: '#efe8d4', mortar: '#8a8270', rows: 4 } }),
    grate: surfaceMaterial('grate', { color: 0x9aa2aa }),
    // ceiling clutter is viewed from below, where almost no light lands, so the
    // materials carry a little of their own; ducts are cool galvanised steel so
    // they read apart from the theme-tinted ceiling
    duct: surfaceMaterial('metal', { color: 0xc8d4de, override: { base: '#7a8898', accent: '#95a4b2' }, emissive: theme.light.color, emissiveIntensity: 0.05 }),
    ceilDark: surfaceMaterial('metal', { color: 0x5a626a, override: { base: '#262c32', accent: '#353d45' }, emissive: theme.light.color, emissiveIntensity: 0.05 }),
    lamp: neonMaterial(theme.light.color, 2.6),
  };

  const flameData = [];
  buildProps(model, theme, G, M, propBatch, group, rng, flameData, tmpColor, interior.blocked);

  // Room furniture: partitions, crate stacks, hanging plastic, pipe columns.
  const sheetingMat = new THREE.MeshStandardMaterial({
    color: 0xd6e0e8, emissive: theme.light.color, emissiveIntensity: 0.06,
    transparent: true, opacity: 0.3, roughness: 0.32, metalness: 0.02,
    side: THREE.DoubleSide, depthWrite: false,
  });
  disposables.push(sheetingMat);
  buildInteriors(interior, model, theme, G, M, propBatch, wallMat, sheetingMat);
  propBatch.build(group);

  // flames are animated, so they get their own instanced mesh (still one draw)
  let flameMesh = null;
  if (flameData.length) {
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.7, depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    flameMesh = new THREE.InstancedMesh(G.cone, flameMat, flameData.length);
    flameMesh.frustumCulled = false;
    flameMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.Color();
    for (let i = 0; i < flameData.length; i++) {
      c.setRGB(1.6, 0.62 + Math.random() * 0.12, 0.16);
      flameMesh.setColorAt(i, c);
    }
    // colours set here; matrices are written every frame
    flameMesh.instanceColor.needsUpdate = true;
    group.add(flameMesh);
  }

  // braziers get the mood lights (capped so the shader stays cheap)
  for (let i = 0; i < flameData.length && i < 3; i++) {
    const f = flameData[i];
    addLight(f.x, 2.1, f.z, theme.light.color, theme.light.intensity * 0.8, theme.light.distance, 3);
  }

  /* ------------------------------------------------------ neon wall trim */
  // A thin emissive strip at the base (and sometimes the top) of every wall face
  // that meets floor. This is what draws the layout: doorways and room edges
  // stay legible even in a black corner, and bloom picks the strips up.
  const trimBatch = new Batch();
  const accent = new THREE.Color(theme.accent);
  const trimBaseColor = accent.clone().multiplyScalar(1.8);
  const trimTopColor = accent.clone().multiplyScalar(0.85);
  const baseStrip = new THREE.MeshBasicMaterial({ color: 0xffffff });
  let trimCount = 0;
  const TRIM_CAP = 6000;
  for (let y = 0; y < height && trimCount < TRIM_CAP; y++) {
    for (let x = 0; x < width && trimCount < TRIM_CAP; x++) {
      if (grid[y * width + x] !== WALL) continue;
      const cx = (x + 0.5) * tile, cz = (y + 0.5) * tile;
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nx = x + dx, ny = y + dz;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        if (grid[ny * width + nx] !== FLOOR) continue;
        const ex = cx + dx * (tile / 2), ez = cz + dz * (tile / 2);
        // strip runs along the wall face, protruding a few cm onto the floor side
        const lx = dx ? 0.1 : tile * 1.02;
        const lz = dx ? tile * 1.02 : 0.1;
        put(trimBatch, 'trim', G.box, baseStrip, ex, TRIM_BASE_Y, ez, 0, 0, 0, lx, 0.1, lz, trimBaseColor);
        trimCount++;
        // broken top strip: reads as a ceiling line without becoming a Tron grid
        if ((hash2(x, y) & 3) !== 0) {
          put(trimBatch, 'trim', G.box, baseStrip, ex, wallTop - 0.85, ez, 0, 0, 0, lx * 0.9, 0.06, lz * 0.9, trimTopColor);
        }
      }
    }
  }
  trimBatch.build(group);

  /* ----------------------------------------------------- ceiling relief */
  const ceilBatch = new Batch();
  buildCeiling(model, theme, G, M, ceilBatch, addLight);
  // scaffolding visible through the missing panels: black above, but structure
  for (const sc of skipCells) {
    const px = (sc.x + 0.5) * tile, pz = (sc.y + 0.5) * tile;
    put(ceilBatch, 'plenumBeam', G.box, M.ceilDark, px, wallTop + 0.34, pz, 0, 0, 0, tile * 0.98, 0.14, 0.18);
    put(ceilBatch, 'plenumBeam', G.box, M.ceilDark, px, wallTop + 0.34, pz, 0, Math.PI / 2, 0, tile * 0.98, 0.14, 0.18);
  }
  ceilBatch.build(group);

  /* ------------------------------------------------------- floor detail */
  const detailBatch = new Batch();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (grid[y * width + x] !== FLOOR) continue;
      const h = hash2(x + 7, y + 3);
      // drains: a grate flush with the tile, exactly where you'd rather not step
      if (h % 43 === 0) {
        put(detailBatch, 'drain', G.box, M.grate, (x + 0.5) * tile, 0.02, (y + 0.5) * tile, 0, 0, 0, 0.85, 0.08, 0.85);
      }
    }
  }
  // hazard tape around the marked patches
  const hazardMat = surfaceMaterial('hazard', { color: 0xffffff });
  for (const hz of model.hazards) {
    const x0 = hz.cx * tile, z0 = hz.cy * tile;
    const w = hz.w * tile, d = hz.h * tile;
    const tape = 0.55;
    const addTape = (wx, wz) => {
      const cx = Math.floor(wx / tile), cy = Math.floor(wz / tile);
      if (cx < 0 || cy < 0 || cx >= width || cy >= height) return;
      if (grid[cy * width + cx] !== FLOOR) return;
      put(detailBatch, 'tape', G.plane, hazardMat, wx, 0.045, wz, -Math.PI / 2, 0, Math.random() * 0.2, tape, tape, 1);
    };
    for (let a = 0; a < w; a += tape) {
      addTape(x0 + a + tape / 2, z0 + tape / 2);
      addTape(x0 + a + tape / 2, z0 + d - tape / 2);
    }
    for (let a = 0; a < d; a += tape) {
      addTape(x0 + tape / 2, z0 + a + tape / 2);
      addTape(x0 + w - tape / 2, z0 + a + tape / 2);
    }
  }
  detailBatch.build(group);

  /* -------------------------------------------------------- interactables */
  const boxes = buildLootBoxes(model, group, G, boxMaterials(), tmpColor);
  if (boxes) for (const b of boxes.items) interactables.push(b.it);

  const altarObj = makeAltar(G);
  altarObj.position.set(model.altarSpot.x, 0, model.altarSpot.z);
  group.add(altarObj);
  const altarIt = {
    id: nextId++, type: 'altar', pos: { ...model.altarSpot }, y: 1, radius: 2.6,
    obj: altarObj, data: { used: false },
  };
  altarObj.userData.interactable = altarIt;
  interactables.push(altarIt);

  // the stairwell is a real hole: hide the floor tile under it so the shaft and
  // steps are visible instead of a flat lid
  const stairCX = Math.floor(model.stairs.x / tile), stairCY = Math.floor(model.stairs.z / tile);
  const stairFi = idxOf.get(stairCY * width + stairCX);
  if (stairFi !== undefined) {
    dummy.position.set(0, -60, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.001, 0.001, 0.001);
    dummy.updateMatrix();
    floorMesh.setMatrixAt(stairFi, dummy.matrix);
    floorMesh.instanceMatrix.needsUpdate = true;
  }
  const stairObj = makeStairs(model, theme, G, (l) => { lights.push(l); });
  stairObj.position.set(model.stairs.x, 0.0, model.stairs.z);
  group.add(stairObj);
  const stairIt = {
    id: nextId++, type: 'stairs', pos: { ...model.stairs }, y: 0.5, radius: 2.8,
    obj: stairObj, data: {},
  };
  stairObj.userData.interactable = stairIt;
  interactables.push(stairIt);

  /* ------------------------------------------------------------- hazards */
  let tGlobal = 0; // read by the animated closures below, written in update()
  const animated = [];
  // dust drifting up the stairwell
  animated.push(() => stairObj.userData.update?.(tGlobal));
  for (const hz of model.hazards) {
    const w = hz.w * tile, d = hz.h * tile;
    const mat = hz.kind === 'acid'
      ? new THREE.MeshBasicMaterial({ color: 0x2aff6a, transparent: true, opacity: 0.3 })
      : new THREE.MeshBasicMaterial({ color: 0x120a0a, transparent: true, opacity: 0.55 });
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.95, d * 0.95), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set((hz.cx + hz.w / 2) * tile, 0.03, (hz.cy + hz.h / 2) * tile);
    group.add(plane);
    disposables.push(plane.geometry);
    if (hz.kind === 'acid') {
      animated.push(() => { mat.opacity = 0.24 + Math.sin(tGlobal * 1.7 + hz.cx) * 0.08; });
    }
  }
  const altarRing = altarObj.userData.ring;
  animated.push(() => {
    altarRing.rotation.z = tGlobal * 0.9;
    altarRing.position.y = 1.95 + Math.sin(tGlobal * 1.3) * 0.06;
  });

  /* -------------------------------------------------------- light budget */
  // sort by priority, then switch everything past the budget off for real so it
  // costs no shader slots. Flicker is applied only to mood lights.
  lights.sort((a, b) => a.userData.prio - b.userData.prio);
  for (let i = MAX_POINT_LIGHTS; i < lights.length; i++) {
    lights[i].visible = false;
    lights[i].intensity = 0;
  }
  const flickerable = lights.filter((l) => l.visible && l.userData.flicker);
  // these are the lights the director's anomalies like to dim
  const dimmable = [ambientLight, hemi, key];

  /* ------------------------------------------------------------- state */
  /* Cells the collapse must leave alone: the stairwell and the altar, plus their
     immediate ring, because losing either mid-floor is a soft-lock dressed up as
     drama. */
  const protectedCells = new Set();
  for (const spot of [model.stairs, model.altarSpot]) {
    if (!spot) continue;
    const pcx = Math.floor(spot.x / model.tile);
    const pcy = Math.floor(spot.z / model.tile);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = pcx + dx, ny = pcy + dy;
        if (nx < 0 || ny < 0 || nx >= model.width || ny >= model.height) continue;
        protectedCells.add(ny * model.width + nx);
      }
    }
  }

  const world = {
    group,
    model,
    collision,
    _protected: protectedCells,
    interactables,
    lights,
    playerLight,
    collapsing: false,
    collapseT: 0,
    collapsedCells: 0,
    _floorMesh: floorMesh,
    _idxOf: idxOf,
    _ceilMesh: ceilMesh,
    _ceilOf: ceilOf,
    _t: 0,

    update(dt, cameraPos) {
      this._t += dt;
      const t = this._t;
      tGlobal = t;

      for (let i = 0; i < animated.length; i++) animated[i]();

      if (flameMesh) {
        for (let i = 0; i < flameData.length; i++) {
          const f = flameData[i];
          const flick = 0.86 + Math.sin(t * 9 + f.phase) * 0.1 + Math.sin(t * 23 + f.phase * 2) * 0.05;
          dummy.position.set(f.x, f.y, f.z);
          dummy.rotation.set(0, t * 1.6 + f.phase, 0);
          dummy.scale.set(0.5 * flick, 0.8 * flick, 0.5 * flick);
          dummy.updateMatrix();
          flameMesh.setMatrixAt(i, dummy.matrix);
        }
        flameMesh.instanceMatrix.needsUpdate = true;
      }

      updateLootBoxes(boxes, t, dummy);

      for (let i = 0; i < flickerable.length; i++) {
        const l = flickerable[i];
        // The director's anomalies dim lights after we build them. Capture that
        // factor once so flicker modulates it instead of undoing it.
        if (l.userData.dim === undefined) {
          l.userData.dim = l.userData._i ? Math.max(0, Math.min(1, l.intensity / l.userData._i)) : 1;
        }
        // never dips below ~0.83: a dark corridor is moody, not unreadable
        l.intensity = l.userData.base * l.userData.dim * (0.91 + Math.sin(t * 6.3 + i * 1.7) * 0.055 + Math.sin(t * 15.7 + i) * 0.03);
      }

      // The AI is allowed to cut the power. It is not allowed to make the floor
      // unplayable, so ambient/hemi/key and the player's light keep a floor.
      for (let i = 0; i < dimmable.length; i++) {
        const l = dimmable[i];
        const base = l.userData._i;
        if (base !== undefined) {
          const floor = base * 0.62;
          if (l.intensity < floor) l.intensity = floor;
        }
      }
      if (playerLight.userData._i !== undefined) {
        const floor = playerLight.userData._i * 0.62;
        if (playerLight.intensity < floor) playerLight.intensity = floor;
      }

      if (cameraPos) playerLight.position.set(cameraPos.x, 2.75, cameraPos.z);
      if (this.collapsing) this.collapseStep(dt);
    },

    startCollapse() {
      this.collapsing = true;
    },


    /* Eat the floor from the outside in. Called every frame while collapsing. */
    collapseStep(dt) {
      const rate = CFG.world.collapseMargin * (1 + this.model.index * 0.12);
      this._collapseAcc = (this._collapseAcc || 0) + dt * rate * 3.0;
      const m = this.model;
      const cx0 = m.width / 2, cy0 = m.height / 2;
      while (this._collapseAcc >= 1) {
        this._collapseAcc -= 1;
        // find the outermost remaining floor cell (largest distance from center
        // among the boundary, cheapest approximation: safest is cells with the
        // fewest floor neighbours)
        let best = -1, bestScore = -1;
        for (let y = 1; y < m.height - 1; y++) {
          for (let x = 1; x < m.width - 1; x++) {
            const i = y * m.width + x;
            if (m.grid[i] !== FLOOR) continue;
            // never take the stairwell out: it is the only way off the floor, and
            // a shaft hanging over a hole reads as a bug rather than a deadline
            if (this._protected && this._protected.has(i)) continue;
            let n = 0;
            const row = y * m.width;
            if (m.grid[row + x + 1] === FLOOR) n++;
            if (m.grid[row + x - 1] === FLOOR) n++;
            if (m.grid[row + m.width + x] === FLOOR) n++;
            if (m.grid[row - m.width + x] === FLOOR) n++;
            if (n >= 4) continue;
            const distC = Math.hypot(x - cx0, y - cy0);
            const score = distC * 2 + (4 - n) * 3 + Math.random() * 2;
            if (score > bestScore) { bestScore = score; best = i; }
          }
        }
        if (best < 0) return;
        m.grid[best] = VOID;
        // collision may be built on a *copy* of the grid (interior furniture
        // blocks cells), so the eaten tile must be voided there too or the
        // player walks on a hole the renderer has already dropped
        if (this.collision.model.grid !== m.grid) this.collision.model.grid[best] = VOID;
        this.collapsedCells++;
        // the tile and its ceiling panel go together
        dummy.position.set(0, -50, 0);
        dummy.scale.set(0.001, 0.001, 0.001);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        const fi2 = this._idxOf.get(best);
        if (fi2 !== undefined) {
          this._floorMesh.setMatrixAt(fi2, dummy.matrix);
          this._floorMesh.instanceMatrix.needsUpdate = true;
        }
        const ci2 = this._ceilOf.get(best);
        if (ci2 !== undefined) {
          this._ceilMesh.setMatrixAt(ci2, dummy.matrix);
          this._ceilMesh.instanceMatrix.needsUpdate = true;
        }
      }
    },

    dispose() {
      group.traverse((o) => {
        if (o.isMesh || o.isSprite) {
          o.geometry?.dispose?.();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m) continue;
            if (m.map && m.userData?.ownTexture) m.map.dispose();
            // per-floor sprite labels own their canvas; shared ones must survive
            if (o.isSprite && !m.userData?.shared) { m.map?.dispose(); m.dispose(); }
          }
        }
      });
      for (const g of disposables) g.dispose?.();
      group.clear();
    },
  };

  return world;
}

export { getTexture };
