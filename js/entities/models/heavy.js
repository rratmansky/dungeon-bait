/* Heavy mobs: the two things in the basement that hit back.

   Same contract as scavenger.js — everything authored facing +Z, feet on y = 0,
   parts merged per (rig node, material) so a hand-built creature still draws in
   a couple of dozen calls:

     arms   [right, left] shoulder groups, rotated on X to swing
     legs   [right, left] hip groups, rotated on X to walk
     head   the head group (aim / flinch)
     pivot  the executioner's axe rig (rotated on X: rest / raised / slammed)
     rim    null

   Both are built to read at range first. A brute is a wall of trapezius with a
   head sunk in it; an executioner is a tall dark hood with an axe beside it.
   The face detail is there for the 3 m read. */

import * as THREE from 'three';
import { creatureMat, hotMat } from '../../render/creature.js';
import {
  Rig, box, sphere, dome, blob, limb, hand, foot, cyl, cone, torus, lathe, plate, tube,
  claw, eyes as eyePair, contactShadow,
} from '../kit.js';
import { eyeSet } from './scavenger.js';

/* Darken a tint without leaving the palette the kind declares. */
function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

const _qa = new THREE.Quaternion();
const _ea = new THREE.Euler();
const _DOWN = new THREE.Vector3(0, -1, 0);

/* Euler that turns a Y-up primitive so its -Y runs along a → b. `limb` hangs
   from its proximal end, so posing one between two joints is just this plus
   the distance. */
function oriDown(a, b) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  _qa.setFromUnitVectors(_DOWN, d);
  _ea.setFromQuaternion(_qa);
  return [_ea.x, _ea.y, _ea.z];
}

/* A muscle between two joints: swells at the belly, pinches at both ends. */
function limbSeg(rig, node, mat, a, b, o) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = Math.max(0.02, d - (o.rTop || 0.05) * 0.72 - (o.rBot || 0.04) * 0.55);
  rig.part(node, limb({ ...o, len }), mat, { pos: a, rot: oriDown(a, b) });
}

/* Euler that turns a Z-axis primitive (a torus) to run along a → b. */
const _AXZ = new THREE.Vector3(0, 0, 1);
function oriZ(a, b) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  _qa.setFromUnitVectors(_AXZ, d);
  _ea.setFromQuaternion(_qa);
  return [_ea.x, _ea.y, _ea.z];
}

/* An axe head, extruded: a forged outline with a bearded lower hook and a
   curved cutting edge out at +X. Faceted on purpose — a hand-forged head is
   not a rounded rectangle. `scale` makes the hot edge copy that sits just
   inside it and glows around the silhouette. */
function bladeGeo(scale = 1, depth = 0.07, bevel = 0.012) {
  const pts = [
    [0.018, 0.300], [0.205, 0.262], [0.300, 0.100], [0.318, -0.060],
    [0.262, -0.222], [0.155, -0.342], [0.062, -0.360], [0.020, -0.238],
  ].map(([x, y]) => new THREE.Vector2(x * scale, y * scale));
  const sh = new THREE.Shape(pts);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, {
    depth, bevelEnabled: bevel > 0,
    bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 4,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

/* A curved sheet: an open cylinder segment. Armour and aprons are curved, and a
   flat plate on a round body is what makes a hand-built mob look like paper. */
function panel(rTop, rBot, h, halfArc, segs = 16) {
  return new THREE.CylinderGeometry(rTop, rBot, h, segs, 1, true, -halfArc, halfArc * 2);
}

/* ============================================================== brute ====
   "Removal Specialist", 2.5 m. A dock worker made of bad decisions: short thick
   legs, a gut, and then an absurd shelf of trapezius and shoulder that gets
   *wider* as it goes up, with a head far too small planted in it. */

function buildBrute(c) {
  const rig = new Rig();
  const flesh = creatureMat('hide', { color: mulHex(c.skin, 0.80) });
  const fleshLo = creatureMat('hide', { color: mulHex(c.skin, 0.45), roughness: 0.92 });
  const steel = creatureMat('steel', { color: 0x4e545c, roughness: 0.78, metalness: 0.38 });
  const leather = creatureMat('leather', { color: 0x412a15 });
  const bone = creatureMat('bone', { color: 0xcfc6ab });
  const eyesM = eyeSet(0xff4a1e);
  const dark = eyesM.socket;   // mouth and eye socket are the same shadow

  /* ---- trunk: pelvis, gut, chest, then the shelf ----------------------- */
  rig.part('root', blob(0.30, { sx: 1.16, sy: 0.78, sz: 0.98, w: 11, h: 8 }), flesh, { pos: [0, 1.00, 0] });
  rig.part('root', blob(0.365, { sx: 1.0, sy: 0.86, sz: 0.95, w: 11, h: 8 }), flesh, { pos: [0, 1.30, 0.03] });
  rig.part('root', blob(0.375, { sx: 1.08, sy: 0.80, sz: 0.88, w: 11, h: 8 }), flesh, { pos: [0, 1.60, 0.005] });
  // the shelf: wider than anything below it and set back, so the shoulders
  // overhang the gut from every angle
  rig.part('root', blob(0.40, { sx: 1.44, sy: 0.58, sz: 0.82, w: 16, h: 9 }), flesh, { pos: [0, 1.90, -0.035] });
  for (const sgn of [1, -1]) {
    // ropes of trapezius climbing from the shelf to the skull
    rig.part('root', blob(0.175, { sx: 0.95, sy: 0.60, sz: 1.10, w: 10, h: 8 }), flesh,
      { pos: [sgn * 0.275, 2.04, -0.075], rot: [0, 0, sgn * 0.50] });
    // pectorals, because the harness has to be tight over something
    rig.part('root', blob(0.19, { sx: 1.05, sy: 0.66, sz: 0.58, w: 12, h: 8 }), flesh,
      { pos: [sgn * 0.185, 1.79, 0.245], rot: [0, sgn * 0.18, sgn * -0.1] });
  }
  rig.part('root', cyl(0.15, 0.19, 0.16, 10), flesh, { pos: [0, 2.10, 0.045] });

  /* ---- work harness: two straps crossing, a steel belly plate --------- */
  rig.part('root', tube([[0.47, 2.04, 0.10], [0.38, 1.86, 0.30], [0.17, 1.60, 0.375], [-0.02, 1.36, 0.365],
    [-0.21, 1.16, 0.275]], 0.036, 10, 6), leather);
  rig.part('root', tube([[-0.47, 2.04, 0.10], [-0.38, 1.86, 0.30], [-0.17, 1.60, 0.375], [0.02, 1.36, 0.365],
    [0.21, 1.16, 0.275]], 0.036, 10, 6), leather);
  rig.part('root', tube([[-0.42, 2.00, -0.24], [-0.18, 2.12, -0.29], [0.18, 2.12, -0.29], [0.42, 2.00, -0.24]],
    0.034, 8, 6), leather);
  // belly plate: curved, riveted, and too small to be reassuring
  rig.part('root', panel(0.375, 0.315, 0.32, 0.66, 14), steel, { pos: [0, 1.34, 0.04], scale: [1.0, 1.0, 0.94] });
  rig.part('root', panel(0.383, 0.375, 0.04, 0.66, 14), steel, { pos: [0, 1.505, 0.038], scale: [1.0, 1.0, 0.94] });
  for (let i = 0; i < 6; i++) {
    const a = -0.55 + (i / 5) * 1.1;
    rig.part('root', sphere(0.019, 6, 5), steel, { pos: [Math.sin(a) * 0.372, 1.49, Math.cos(a) * 0.372 * 0.94 + 0.04] });
    rig.part('root', sphere(0.019, 6, 5), steel, { pos: [Math.sin(a) * 0.318, 1.195, Math.cos(a) * 0.318 * 0.94 + 0.04] });
  }
  // belt, buckle, and the loop the hook hangs from
  rig.part('root', torus(0.305, 0.045, 6, 20), leather, { pos: [0, 1.07, 0], rot: [Math.PI / 2, 0, 0], scale: [1.1, 1, 1] });
  rig.part('root', plate(0.115, 0.09, 0.03, 0.025, 0.008), steel, { pos: [0, 1.07, 0.335] });
  rig.part('root', torus(0.036, 0.013, 5, 10), steel, { pos: [0.275, 1.03, 0.20], rot: [0.2, 0.7, 0] });
  /* hook and chain at one hip — the dock-worker read */
  for (let i = 0; i < 4; i++) {
    rig.part('root', torus(0.031, 0.010, 5, 10), steel, {
      pos: [0.295 + i * 0.008, 0.975 - i * 0.056, 0.215 + i * 0.012],
      rot: [i % 2 ? Math.PI / 2 : 0, 0.35, i * 0.34],
    });
  }
  rig.part('root', torus(0.055, 0.017, 6, 10, Math.PI * 1.5), steel, { pos: [0.32, 0.76, 0.255], rot: [0, 0.5, 2.0] });

  /* ---- the right pauldron: a riveted steel cap with a spike ----------- */
  rig.part('root', dome(0.262, { w: 18, h: 9, from: 0, to: 2.10 }), steel,
    { pos: [0.525, 1.945, -0.02], rot: [0, 0, -0.20], scale: [1.06, 0.82, 0.86] });
  {
    // rivets stand on the plate's own face, near its rim, in its tilted frame
    const cz = Math.cos(-0.20), sz2 = Math.sin(-0.20);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const th = 1.72;
      const lx = Math.cos(a) * 0.262 * Math.sin(th) * 1.06;
      const lz = Math.sin(a) * 0.262 * Math.sin(th) * 0.86;
      rig.part('root', sphere(0.020, 6, 5), steel,
        { pos: [0.525 + lx * cz, 1.945 + lx * sz2 + 0.262 * Math.cos(th) * 0.82, lz - 0.02] });
    }
  }
  rig.part('root', claw(0.055, 0.30, 0.18, 8), steel, { pos: [0.475, 2.13, -0.10], rot: [0.15, 0, -0.60] });
  rig.part('root', tube([[0.44, 1.99, 0.13], [0.31, 1.86, 0.28], [0.13, 1.71, 0.34]], 0.030, 8, 5), leather);

  /* ---- head: small, block-jawed, deep-set ----------------------------- */
  rig.node('head', 'root', { pos: [0, 2.20, 0.06] });
  rig.part('head', blob(0.196, { sx: 1.02, sy: 0.92, sz: 0.96, w: 12, h: 8 }), flesh, { pos: [0, 0.075, -0.02] });
  // the forehead overhangs the eyes, and that is all the forehead there is
  rig.part('head', blob(0.148, { sx: 1.10, sy: 0.44, sz: 0.66, w: 10, h: 6 }), flesh,
    { pos: [0, 0.142, 0.062], rot: [-0.20, 0, 0] });
  rig.part('head', blob(0.16, { sx: 1.06, sy: 0.60, sz: 0.86, w: 10, h: 7 }), flesh, { pos: [0, -0.012, 0.055] });
  // jaw and chin, jutting well past the brow
  rig.part('head', blob(0.14, { sx: 1.10, sy: 0.50, sz: 0.80, w: 10, h: 7 }), flesh, { pos: [0, -0.075, 0.062] });
  rig.part('head', blob(0.105, { sx: 1.0, sy: 0.40, sz: 0.62, w: 10, h: 7 }), fleshLo, { pos: [0, -0.122, 0.088] });
  // mouth: a thin dark slot, and teeth that never had orthodontics
  // the mouth is a slot cut into the jaw, not a bar laid on it
  rig.part('head', blob(0.086, { sx: 1.14, sy: 0.22, sz: 0.30, w: 10, h: 5 }), dark, { pos: [0, -0.058, 0.152] });
  for (let i = 0; i < 5; i++) {
    const tx = -0.052 + i * 0.026;
    const sz = 0.72 + ((i * 37) % 7) / 9;
    rig.part('head', cone(0.014 * sz, 0.028 * sz, 5), bone, { pos: [tx, -0.052, 0.172 + Math.abs(tx) * 0.10], rot: [0.1, 0, tx * 2] });
    if (i % 2 === 0) {
      rig.part('head', cone(0.011 * sz, 0.020 * sz, 5), bone, { pos: [tx + 0.012, -0.070, 0.172], rot: [Math.PI, 0, 0] });
    }
  }
  // broad flat nose: one blunt pad, two holes sunk into it
  rig.part('head', blob(0.082, { sx: 1.26, sy: 0.62, sz: 0.62, w: 10, h: 7 }), flesh, { pos: [0, 0.002, 0.148] });
  for (const sgn of [1, -1]) {
    rig.part('head', blob(0.014, { sx: 1.0, sy: 0.75, sz: 0.5, w: 6, h: 5 }), dark, { pos: [sgn * 0.032, -0.028, 0.183] });
    // brow, angled down toward the nose: the permanent scowl
    rig.part('head', blob(0.072, { sx: 1.25, sy: 0.30, sz: 0.52, w: 10, h: 6 }), fleshLo,
      { pos: [sgn * 0.084, 0.098, 0.122], rot: [0, sgn * 0.22, sgn * 0.26] });
    // small ear pressed flat to the skull
    rig.part('head', blob(0.05, { sx: 0.42, sy: 1.05, sz: 0.75, w: 8, h: 6 }), fleshLo,
      { pos: [sgn * 0.178, 0.025, -0.015], rot: [0, sgn * -0.3, 0] });
  }
  // a scar down the cheek and one over the temple, one side only
  rig.part('head', tube([[0.088, 0.02, 0.14], [0.104, -0.06, 0.135], [0.078, -0.115, 0.105]], 0.009, 6, 4), fleshLo);
  rig.part('head', tube([[-0.13, 0.16, 0.055], [-0.10, 0.195, 0.075], [-0.05, 0.21, 0.06]], 0.008, 6, 4), fleshLo);

  eyePair(rig, 'head', eyesM, { r: 0.033, x: 0.079, y: 0.048, z: 0.143, tilt: 0.1, socketScale: 2.0 });

  /* ---- arms: long, wrapped, ending in a wrecking ball ------------------ */
  const arms = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'armR' : 'armL';
    rig.node(name, 'root', { pos: [sgn * 0.515, 1.95, 0.01] });
    const g = rig.nodes.get(name);
    g.rotation.z = sgn * 0.15;
    rig.part(name, blob(0.165, { sx: 1.05, sy: 0.92, sz: 1.05, w: 12, h: 8 }), flesh, { pos: [0, -0.02, 0] });
    // upper arm: a bicep that swells, tapering the whole way to the elbow
    rig.part(name, limb({ len: 0.44, rTop: 0.184, rMid: 0.176, rBot: 0.140, belly: 0.4, seg: 9 }), flesh,
      { pos: [0, -0.105, 0.004] });
    rig.part(name, sphere(0.146, 10, 8), fleshLo, { pos: [0, -0.575, 0.012] });          // elbow
    // forearm: heavy at the elbow, then a hard taper into the wrist
    rig.part(name, limb({ len: 0.48, rTop: 0.148, rMid: 0.140, rBot: 0.086, belly: 0.34, seg: 9 }), flesh,
      { pos: [0, -0.595, 0.02], rot: [-0.12, 0, 0] });
    // forearm wrap: three bands of strap, worn shiny at the edges
    for (let i = 0; i < 3; i++) {
      rig.part(name, cyl(0.132 - i * 0.008, 0.132 - i * 0.008, 0.062, 10), leather,
        { pos: [0, -0.72 - i * 0.115, 0.028 + i * 0.018] });
    }
    // the fist hangs from its own node, turned so the fingers point down the
    // leg instead of forward along +Z the way hand() authors them
    rig.node(name + 'Hand', name, { pos: [0, -1.09, 0.075], rot: [Math.PI / 2, 0, 0] });
    hand(rig, name + 'Hand', flesh, {
      pos: [0, 0, 0], scale: 2.35,
      digits: 4, spread: 0.22, curl: 1.15, len: 0.070, r: 0.040, claws: bone, clawLen: 0.016,
    });
    for (let i = 0; i < 4; i++) {
      rig.part(name + 'Hand', sphere(0.029, 6, 5), steel,
        { pos: [(i - 1.5) * 0.052, -0.030, 0.175 + Math.abs(i - 1.5) * 0.004] });
    }
    arms.push(g);
  }
  arms.reverse();

  /* ---- legs: short, thick, steel-toed --------------------------------- */
  const legs = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [sgn * 0.20, 0.96, 0] });
    // thigh: heavy at the hip, tapering down into the knee
    rig.part(name, limb({ len: 0.30, rTop: 0.190, rMid: 0.182, rBot: 0.146, belly: 0.42, seg: 9 }), flesh,
      { pos: [0, -0.055, 0.005] });
    rig.part(name, sphere(0.152, 10, 8), flesh, { pos: [0, -0.375, 0.02] });             // knee
    // shin: a calf that swells behind, then a hard taper to the ankle
    rig.part(name, limb({ len: 0.28, rTop: 0.156, rMid: 0.148, rBot: 0.098, belly: 0.34, seg: 9 }), flesh,
      { pos: [0, -0.385, 0.012], rot: [0.04, 0, 0] });
    // boot: a leather shaft over a real foot — heel, instep and ball
    rig.part(name, lathe([[0.152, 0], [0.146, 0.07], [0.138, 0.15], [0.131, 0.24]], 12), leather,
      { pos: [0, -0.83, 0.02] });
    foot(rig, name, leather, { pos: [0, -0.939, 0.025], len: 0.30, w: 0.134, toes: 0, bare: true });
    // steel toe cap, swallowing the ball of the foot
    rig.part(name, blob(0.150, { sx: 0.99, sy: 0.40, sz: 0.92, w: 12, h: 7 }), steel,
      { pos: [0, -0.893, 0.098] });
    rig.part(name, blob(0.130, { sx: 0.95, sy: 0.18, sz: 1.52, w: 12, h: 6 }), dark, { pos: [0, -0.918, 0.025] });
    legs.push(rig.nodes.get(name));
  }
  legs.reverse();

  /* ---- scarring on the bare left shoulder ----------------------------- */
  for (let i = 0; i < 4; i++) {
    const s = -1;
    rig.part('root', tube([
      [s * (0.30 + i * 0.032), 2.12 - i * 0.03, 0.14],
      [s * (0.40 + i * 0.032), 2.04 - i * 0.04, 0.10],
      [s * (0.47 + i * 0.02), 1.93 - i * 0.04, 0.05],
    ], 0.008, 6, 4), fleshLo);
  }

  const built = rig.build();
  const g = built.root;
  g.add(contactShadow(0.85, 0.55));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.rim = null;
  return g;
}

/* ======================================================== executioner ====
   "Severance Officer", 2.7 m. Tall, narrow, quiet. The silhouette at 12 m is a
   dark cowl and a raised axe; at 3 m it is two burning eyes in a hole. */

function buildExecutioner(c) {
  const rig = new Rig();
  const flesh = creatureMat('hide', { color: mulHex(c.skin, 0.62) });
  // all cloth over cloth over leather; the value range is what separates the
  // layers, so the robe sits well below the hood
  const robe = creatureMat('cloth', { color: mulHex(c.cloth, 0.10) });
  const robeLo = creatureMat('cloth', { color: mulHex(c.cloth, 0.05) });
  const hood = creatureMat('cloth', { color: mulHex(c.cloth, 0.15), side: THREE.DoubleSide });
  const voidM = creatureMat('cloth', { color: 0x06060a, roughness: 1.0 });
  const leather = creatureMat('leather', { color: 0x3d2913 });
  const leatherLo = creatureMat('leather', { color: 0x1e1205, roughness: 0.74 });
  const steel = creatureMat('steel', { color: 0x828890, roughness: 0.62, metalness: 0.68 });
  const bladeSteel = creatureMat('steel', { color: 0x4d545c, roughness: 0.6, metalness: 0.55, normalScale: 0.45 });
  const eyeHot = hotMat(0xffa63c, { emissive: 0xff7a1e, intensity: 2.6, metalness: 0.1, roughness: 0.4 });
  const edgeHot = hotMat(0xffbe78, { emissive: 0xff8a2a, intensity: 1.15, metalness: 0.6, roughness: 0.32 });

  /* ---- trunk: narrow waist under a broad chest ------------------------- */
  rig.part('root', blob(0.215, { sx: 1.10, sy: 0.82, sz: 0.92, w: 12, h: 9 }), robe, { pos: [0, 1.28, 0] });
  rig.part('root', blob(0.225, { sx: 1.0, sy: 0.88, sz: 0.86, w: 12, h: 9 }), robe, { pos: [0, 1.52, 0.005] });
  rig.part('root', blob(0.30, { sx: 1.14, sy: 0.88, sz: 0.86, w: 12, h: 9 }), robe, { pos: [0, 1.78, 0.01] });
  rig.part('root', blob(0.32, { sx: 1.30, sy: 0.56, sz: 0.84, w: 16, h: 8 }), robe, { pos: [0, 1.97, -0.01] });
  rig.part('root', cyl(0.10, 0.13, 0.26, 10), flesh, { pos: [0, 2.04, 0.02] });

  /* ---- robe: long, heavy, and most of the leg silhouette -------------- */
  rig.part('root', lathe([[0.385, 0], [0.39, 0.10], [0.375, 0.24], [0.34, 0.40], [0.295, 0.56], [0.27, 0.66]], 16),
    robe, { pos: [0, 0.74, 0] });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.2;
    const len = 0.05 + ((i * 5) % 4) * 0.045;
    rig.part('root', cone(0.042, len, 4), robeLo, {
      pos: [Math.cos(a) * 0.38, 0.75 - len * 0.45, Math.sin(a) * 0.38], rot: [Math.PI, a, 0],
    });
  }
  // vertical folds, so the robe is not a rotation solid
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.35;
    rig.part('root', tube([
      [Math.cos(a) * 0.325, 0.88, Math.sin(a) * 0.325],
      [Math.cos(a) * 0.368, 0.79, Math.sin(a) * 0.368],
      [Math.cos(a) * 0.378, 0.745, Math.sin(a) * 0.378],
    ], 0.026, 4, 5), robeLo);
  }

  /* ---- the cloak mantle, breaking over the shoulders ------------------ */
  rig.part('root', lathe([[0.165, 0.34], [0.21, 0.21], [0.25, 0.08], [0.278, -0.05], [0.29, -0.17]], 16), hood,
    { pos: [0, 1.95, -0.02] });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + 0.1;
    const len = 0.06 + ((i * 3) % 5) * 0.04;
    rig.part('root', cone(0.036, len, 4), hood, {
      pos: [Math.cos(a) * 0.285, 1.79 - len * 0.45, Math.sin(a) * 0.285 - 0.02], rot: [Math.PI, a, 0],
    });
  }

  /* ---- leather apron over the robe: curved, not a plank ---------------- */
  rig.part('root', panel(0.232, 0.322, 1.20, 0.86, 18), leather, { pos: [0, 1.16, 0.055], rot: [0.014, 0, 0] });
  // a worn hem across the bottom of the apron
  for (let i = 0; i < 9; i++) {
    const a = -0.76 + i * 0.19;
    rig.part('root', blob(0.026, { sx: 1.0, sy: 0.75, sz: 0.5, w: 6, h: 5 }), leatherLo,
      { pos: [Math.sin(a) * 0.322, 0.585, Math.cos(a) * 0.322 + 0.055] });
  }
  rig.part('root', panel(0.272, 0.272, 0.045, 0.8, 16), leatherLo, { pos: [0, 1.345, 0.062] });  // waist seam
  // bib straps over the shoulders, and two old stains
  for (const sgn of [1, -1]) {
    rig.part('root', tube([
      [sgn * 0.14, 1.84, 0.235], [sgn * 0.175, 1.95, 0.15], [sgn * 0.185, 1.97, -0.05], [sgn * 0.13, 1.86, -0.22],
    ], 0.026, 8, 5), leatherLo);
  }
  rig.part('root', blob(0.075, { sx: 1.3, sy: 1.0, sz: 0.12, w: 8, h: 6 }), leatherLo,
    { pos: [0.075, 1.22, 0.305], rot: [0.05, 0, 0.35] });
  rig.part('root', blob(0.05, { sx: 1.5, sy: 0.8, sz: 0.12, w: 8, h: 6 }), leatherLo,
    { pos: [-0.08, 1.48, 0.275], rot: [0.05, 0, -0.5] });

  /* ---- belt, chains, hanging iron ring -------------------------------- */
  rig.part('root', cyl(0.272, 0.268, 0.075, 20, true), leather, { pos: [0, 1.37, 0.014], scale: [1.04, 1, 1] });
  rig.part('root', plate(0.10, 0.085, 0.028, 0.024, 0.007), steel, { pos: [0, 1.37, 0.325] });
  for (let i = 0; i < 5; i++) {
    rig.part('root', torus(0.030, 0.011, 5, 9), steel, {
      pos: [0.235 - i * 0.046, 1.315 - i * 0.010, 0.24 + i * 0.010],
      rot: [0, i % 2 ? 1.2 : 0.2, i * 0.5],
    });
  }
  rig.part('root', torus(0.062, 0.015, 6, 12), steel, { pos: [-0.30, 1.19, 0.075], rot: [0.35, 1.35, 0] });

  /* ---- hood: a real cowl ----------------------------------------------
     One shell cut open down the front. A sphere's opening pinches shut at the
     pole, so the gap is a slit at the crown and a full face-hole at eye level,
     which is exactly how a cowl hangs. */
  rig.node('head', 'root', { pos: [0, 2.24, 0.02] });
  // the darkness the eyes live in, sized to plug the opening so the inside of
  // the hood never catches a highlight
  rig.part('head', blob(0.235, { sx: 1.0, sy: 1.02, sz: 0.98, w: 12, h: 9 }), voidM, { pos: [0, 0.02, 0.0] });
  rig.part('head', blob(0.11, { sx: 1.1, sy: 0.5, sz: 0.6, w: 10, h: 6 }), voidM, { pos: [0, -0.10, 0.13] });
  rig.part('head', sphere(0.035, 8, 6), eyeHot, { pos: [0.076, 0.045, 0.205] });
  rig.part('head', sphere(0.035, 8, 6), eyeHot, { pos: [-0.076, 0.045, 0.205] });

  rig.part('head', sphere(0.30, 20, 12, Math.PI / 2 + 0.62, Math.PI * 2 - 1.24, 0, 1.80), hood,
    { pos: [0, 0.085, -0.02], rot: [-0.10, 0, 0], scale: [0.94, 1.22, 1.12] });
  // the overhang: a rolled brow of cloth pushed forward past the eyes
  rig.part('head', blob(0.256, { sx: 0.94, sy: 0.24, sz: 0.80, w: 16, h: 8 }), hood,
    { pos: [0, 0.232, 0.022], rot: [-0.14, 0, 0] });
  // two flaps falling beside the face, which is half of what makes it a cowl
  for (const sgn of [1, -1]) {
    rig.part('head', blob(0.165, { sx: 0.46, sy: 1.06, sz: 0.74, w: 8, h: 8 }), hood,
      { pos: [sgn * 0.185, -0.03, 0.015], rot: [0.05, sgn * 0.32, sgn * -0.13] });
  }
  // a soft peak drooping back, so the crown is not a bowl
  rig.part('head', blob(0.10, { sx: 0.78, sy: 0.98, sz: 0.95, w: 10, h: 7 }), hood,
    { pos: [0, 0.295, -0.205], rot: [-0.72, 0, 0] });
  // folds down the cloth: a smooth revolve is what makes a cowl look like a helmet.
  // Points sit just inside the shell and are taken through the same tilt.
  const tilt = -0.10, ct = Math.cos(tilt), st = Math.sin(tilt);
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 + 0.62 + (i / 6) * (Math.PI * 2 - 1.24);
    const pts = [0.55, 1.05, 1.55].map((t) => {
      const py = Math.cos(t) * 0.296 * 1.22;
      const pz = Math.sin(a) * 0.296 * Math.sin(t) * 1.12;
      return [
        Math.cos(a) * 0.296 * Math.sin(t) * 0.94,
        0.085 + py * ct - pz * st,
        -0.02 + py * st + pz * ct,
      ];
    });
    rig.part('head', tube(pts, 0.012, 5, 4), hood);
  }

  /* ---- arms: folded onto the haft, wrapped, gloved --------------------- */
  const arms = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'armR' : 'armL';
    rig.node(name, 'root', { pos: [sgn * 0.395, 1.94, 0.01] });
    const g = rig.nodes.get(name);
    // The axe side folds up onto the haft, which is where a one-handed grip
    // actually puts the hand; the other arm just hangs. Symmetry here is what
    // made both hands read as decorations.
    const axeSide = sgn > 0;
    const elbow = axeSide ? [0.10, -0.46, 0.06] : [-0.10, -0.38, 0.03];
    const wrist = axeSide ? [-0.055, -0.34, 0.23] : [-0.025, -0.70, 0.13];
    rig.part(name, blob(0.142, { sx: 1.08, sy: 0.94, sz: 1.04, w: 10, h: 8 }), robe, { pos: [0, -0.04, 0] });
    // sleeve: a muscle under cloth, swelling over the elbow
    limbSeg(rig, name, robe, [0, -0.05, 0.0], elbow,
      { rTop: 0.152, rMid: 0.144, rBot: 0.108, belly: 0.40, seg: 9 });
    rig.part(name, sphere(0.108, 8, 6), robe, { pos: elbow });                            // elbow
    limbSeg(rig, name, robe, elbow, wrist,
      { rTop: 0.114, rMid: 0.106, rBot: 0.072, belly: 0.34, seg: 9 });
    // three wraps of strap around the forearm, square to the arm
    for (let i = 0; i < 3; i++) {
      const f = 0.40 + i * 0.22;
      const px = elbow[0] + (wrist[0] - elbow[0]) * f;
      const py = elbow[1] + (wrist[1] - elbow[1]) * f;
      const pz = elbow[2] + (wrist[2] - elbow[2]) * f;
      rig.part(name, torus(0.092, 0.020, 5, 12), leather, { pos: [px, py, pz], rot: oriZ(elbow, wrist) });
    }
    // the sleeve closes over the wrist, so the limb's tapered tip never shows
    rig.part(name, sphere(0.062, 8, 6), robe, { pos: [wrist[0], wrist[1] + 0.015, wrist[2]] });
    // glove, hung fingers-down from its own node; on the axe side the palm sits
    // against the haft so the fingers close on it
    rig.node(name + 'Hand', name, {
      pos: [wrist[0], wrist[1] + 0.055, wrist[2] + (axeSide ? 0.045 : 0.02)],
      rot: [Math.PI / 2, 0, axeSide ? 0.55 : 0],
    });
    hand(rig, name + 'Hand', leather, {
      pos: [0, 0, 0], scale: axeSide ? 1.75 : 2.15, digits: 4, spread: axeSide ? 0.20 : 0.34,
      curl: axeSide ? 1.35 : 0.85, len: 0.062, r: 0.029,
    });
    arms.push(g);
  }
  arms.reverse();

  /* ---- legs: mostly under the robe, only the boots read ---------------- */
  const legs = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [sgn * 0.155, 1.24, 0] });
    rig.part(name, limb({ len: 0.34, rTop: 0.132, rMid: 0.126, rBot: 0.098, belly: 0.42, seg: 9 }), robeLo,
      { pos: [0, -0.06, 0.005] });
    rig.part(name, sphere(0.108, 8, 6), robeLo, { pos: [0, -0.44, 0.02] });
    rig.part(name, limb({ len: 0.30, rTop: 0.108, rMid: 0.104, rBot: 0.072, belly: 0.34, seg: 9 }), robeLo,
      { pos: [0, -0.45, 0.012] });
    // boot: a leather shaft over a real foot
    rig.part(name, lathe([[0.116, 0], [0.110, 0.06], [0.104, 0.14], [0.099, 0.22]], 12), leather,
      { pos: [0, -1.05, 0.018] });
    foot(rig, name, leather, { pos: [0, -1.223, 0.02], len: 0.27, w: 0.108, toes: 0, bare: true });
    rig.part(name, blob(0.106, { sx: 0.94, sy: 0.16, sz: 1.52, w: 12, h: 6 }), leatherLo,
      { pos: [0, -1.208, 0.02] });
    legs.push(rig.nodes.get(name));
  }
  legs.reverse();

  /* ---- the axe: the read at 12 m --------------------------------------
     Pivot at the right shoulder with the haft running straight up in pivot
     space. rotation.x = -0.35 rests it back, -1.35 raises it, +0.95 brings it
     down. The blade rides at the top of the haft and out to +X, clear of the
     hood; the hands sit on the grip around the pivot. */
  rig.node('pivot', 'root', { pos: [0.34, 1.90, 0.12], rot: [-0.35, 0, 0] });
  rig.part('pivot', cyl(0.038, 0.044, 1.52, 8), leather, { pos: [0, 0.26, 0] });
  for (let i = 0; i < 4; i++) {
    rig.part('pivot', torus(0.046, 0.013, 5, 10), leatherLo, { pos: [0, -0.34 + i * 0.19, 0], rot: [Math.PI / 2, 0, 0] });
  }
  rig.part('pivot', sphere(0.05, 8, 6), steel, { pos: [0, -0.50, 0] });
  rig.part('pivot', cyl(0.062, 0.054, 0.17, 10), steel, { pos: [0, 0.80, 0] });
  // blade: a bearded head, broad faces to ±Z, cutting edge out at +X. The hot
  // copy is a hair larger and a hair thinner, so it reads as a burning rim
  // around the whole silhouette instead of a painted line.
  rig.part('pivot', bladeGeo(1.0, 0.075, 0.012), bladeSteel, { pos: [0, 0.92, 0], uv: 1.7 });
  rig.part('pivot', bladeGeo(1.035, 0.032, 0.0), edgeHot, { pos: [0, 0.928, 0], uv: 1.7 });
  rig.part('pivot', claw(0.042, 0.19, 0.10, 7), steel, { pos: [0.045, 0.95, 0], rot: [0, 0, 1.5] });

  const built = rig.build();
  const g = built.root;
  g.add(contactShadow(0.72, 0.55));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.pivot = rig.nodes.get('pivot');
  g.userData.rim = null;
  return g;
}

export { buildBrute, buildExecutioner };
export const BUILDS = { brute: buildBrute, executioner: buildExecutioner };
