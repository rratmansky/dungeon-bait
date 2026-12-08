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

/* ---------------------------------------------------------------- sculpt --
   Anatomy belongs in the surface, not in blobs stuck onto it. `sculpt` moves
   every vertex of a geometry along its own normal by a field function, so a
   chest can have pectorals and a sternum groove and still be one continuous
   skin. It has to run on an INDEXED geometry (Rig.part makes its copy
   non-indexed), otherwise recomputing normals gives flat shading. */
function sculpt(geo, field) {
  const pos = geo.attributes.position;
  const nrm = geo.attributes.normal;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nrm, i).normalize();
    const d = field(v, n);
    if (d) {
      pos.setXYZ(i, v.x + n.x * d, v.y + n.y * d, v.z + n.z * d);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/* A soft bump of height `amp` and radius `rad`, centred at `c`. The falloff is
   a smoothstep, so the surface leaves and rejoins the base shape without a
   crease. Negative amplitudes make hollows: that is the sternum, the navel,
   the gutter between two muscles. */
function bump(c, rad, amp) {
  return (v) => {
    const d = Math.hypot(v.x - c[0], v.y - c[1], v.z - c[2]);
    if (d >= rad) return 0;
    const t = 1 - d / rad;
    return amp * t * t * (3 - 2 * t);
  };
}


/* A lathe is only as smooth as its profile is dense, and a sculpted surface
   needs vertices to push around: resample a hand-written profile to a fixed
   step so the bumps land on geometry instead of falling between rings. */
function resample(profile, step) {
  const out = [profile[0]];
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1];
    const [r1, y1] = profile[i];
    const n = Math.max(1, Math.ceil(Math.abs(y1 - y0) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([r0 + (r1 - r0) * t, y0 + (y1 - y0) * t]);
    }
  }
  return out;
}

/* Sum any number of fields into one. */
const fields = (...fs) => (v, n) => {
  let d = 0;
  for (const f of fs) d += f(v, n);
  return d;
};

/* A muscle is an ellipsoid of influence: same smoothstep, but distance is
   measured in a squashed space, so a pec can be wide and flat while a calf is
   tall and narrow. */
function muscle(c, rad, amp) {
  // rad = [rx, ry, rz]
  return (v) => {
    const dx = (v.x - c[0]) / rad[0];
    const dy = (v.y - c[1]) / rad[1];
    const dz = (v.z - c[2]) / rad[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d >= 1) return 0;
    const t = 1 - d;
    return amp * t * t * (3 - 2 * t);
  };
}

/* The brute's arm, shoulder to wrist, as one profile. y runs 0 (shoulder joint)
   down to -1.05 (wrist). Radii are the anatomy: deltoid cap, bicep belly,
   a narrow elbow, a forearm swell, a hard taper to the wrist. */
const ARM_PROFILE = [
  [0.0008, 0.175], [0.150, 0.150], [0.203, 0.090], [0.222, 0.005],
  [0.200, -0.115], [0.186, -0.180], [0.176, -0.250], [0.162, -0.330],
  [0.150, -0.420], [0.143, -0.500], [0.149, -0.565], [0.152, -0.615],
  [0.148, -0.680], [0.138, -0.760], [0.122, -0.850], [0.104, -0.930],
  [0.090, -0.995], [0.086, -1.030], [0.0008, -1.048],
];

/* The arm's muscle, sculpted into the same surface as its silhouette. The
   elbow gutter is a hollow, so the arm creases on the inside the way an arm
   does instead of turning like a pipe. */
const ARM_ANATOMY = fields(
  muscle([0, -0.235, 0.120], [0.125, 0.195, 0.135], 0.058),   // bicep
  muscle([0, -0.300, -0.125], [0.115, 0.230, 0.125], 0.050),  // triceps
  bump([0, -0.585, 0.140], 0.080, -0.020),
  muscle([0, -0.040, 0.105], [0.150, 0.135, 0.150], 0.030),   // deltoid
  muscle([0, -0.780, 0.075], [0.090, 0.210, 0.085], 0.036),   // forearm mass
  bump([0, -0.930, -0.055], 0.060, -0.010),                   // wrist hollow
);

/* The brute's leg, hip to ankle: 0 down to -0.80. */
const LEG_PROFILE = [
  [0.0008, 0.045], [0.150, 0.030], [0.196, -0.020], [0.202, -0.090],
  [0.194, -0.160], [0.180, -0.235], [0.166, -0.300], [0.157, -0.350],
  [0.160, -0.385], [0.158, -0.425], [0.166, -0.480], [0.160, -0.545],
  [0.140, -0.615], [0.116, -0.685], [0.098, -0.740], [0.093, -0.775],
  [0.0008, -0.795],
];

const LEG_ANATOMY = fields(
  muscle([0, -0.170, 0.140], [0.140, 0.210, 0.115], 0.062),   // quadriceps
  muscle([0, -0.375, 0.150], [0.088, 0.085, 0.075], 0.036),   // patella
  muscle([0.062, -0.520, -0.130], [0.075, 0.145, 0.085], 0.050),   // calf, lateral
  muscle([-0.062, -0.520, -0.130], [0.075, 0.145, 0.085], 0.050),  // calf, medial
  muscle([0, -0.620, 0.115], [0.050, 0.155, 0.052], 0.024),   // shin bone
  bump([0, -0.700, -0.110], 0.055, -0.014),                   // achilles gutter
);

/* The brute's trunk, crotch to neck, in one profile (y is absolute here). The
   width comes from the part's scale, the muscle from the sculpt fields below. */
const TORSO_PROFILE = [
  [0.0008, 0.84], [0.150, 0.85], [0.228, 0.91], [0.288, 0.99],
  [0.322, 1.10], [0.344, 1.22], [0.352, 1.34], [0.352, 1.46],
  [0.348, 1.58], [0.344, 1.68], [0.342, 1.78], [0.330, 1.86],
  [0.300, 1.94], [0.250, 2.00], [0.205, 2.06], [0.178, 2.11],
  [0.0008, 2.14],
];

/* Positive is a muscle standing proud of the base surface, negative is a
   hollow. Everything is in the profile's own space, before the width scale. */
const TORSO_ANATOMY = fields(
  // pectorals: wide and flat, meeting at the sternum
  muscle([0.155, 1.800, 0.300], [0.220, 0.145, 0.175], 0.098),
  muscle([-0.155, 1.800, 0.300], [0.220, 0.145, 0.175], 0.098),
  // the gutter between them, and the line down the belly
  bump([0, 1.795, 0.335], 0.080, -0.048),
  bump([0, 1.560, 0.356], 0.062, -0.022),
  // the shelf: trapezius climbing to the neck, and the shoulder mass itself
  muscle([0.200, 2.020, -0.045], [0.150, 0.125, 0.175], 0.055),
  muscle([-0.200, 2.020, -0.045], [0.150, 0.125, 0.175], 0.055),
  muscle([0.375, 1.900, 0.000], [0.140, 0.140, 0.240], 0.055),
  muscle([-0.375, 1.900, 0.000], [0.140, 0.140, 0.240], 0.055),
  // lats, under the arms and over the kidneys
  muscle([0.330, 1.560, -0.090], [0.130, 0.240, 0.180], 0.048),
  muscle([-0.330, 1.560, -0.090], [0.130, 0.240, 0.180], 0.038),
  // three rows of abdominal blocks, offset from the midline
  muscle([0.072, 1.430, 0.340], [0.078, 0.062, 0.100], 0.038),
  muscle([-0.072, 1.430, 0.340], [0.078, 0.062, 0.100], 0.016),
  muscle([0.078, 1.300, 0.348], [0.082, 0.058, 0.100], 0.038),
  muscle([-0.078, 1.300, 0.348], [0.082, 0.058, 0.100], 0.016),
  muscle([0.082, 1.180, 0.340], [0.086, 0.058, 0.100], 0.032),
  muscle([-0.082, 1.180, 0.340], [0.086, 0.058, 0.100], 0.014),
  // navel
  bump([0, 1.115, 0.356], 0.048, -0.030),
  // the gut hangs over the belt, so it is fuller low and set back high
  muscle([0, 1.235, 0.300], [0.320, 0.190, 0.190], 0.052),
  muscle([0, 1.080, 0.290], [0.290, 0.120, 0.170], 0.034),
  // glutes: the back of the brute is not a barrel either
  muscle([0.135, 1.010, -0.240], [0.170, 0.150, 0.150], 0.038),
  muscle([-0.135, 1.010, -0.240], [0.170, 0.150, 0.150], 0.038),
);

/* ============================================================== brute ====
   "Removal Specialist", 2.5 m. A dock worker made of bad decisions: short thick
   legs, a gut, and then an absurd shelf of trapezius and shoulder that gets
   *wider* as it goes up, with a head far too small planted in it. */

function buildBrute(c) {
  const rig = new Rig();
  const flesh = creatureMat('hide', { color: mulHex(c.skin, 0.80), subsurface: { strength: 0.62, color: 0xd8482c, thickness: 0.24 } });
  const fleshLo = creatureMat('hide', { color: mulHex(c.skin, 0.45), roughness: 0.92 });
  const steel = creatureMat('steel', { color: 0x4e545c, roughness: 0.78, metalness: 0.38 });
  const leather = creatureMat('leather', { color: 0x412a15 });
  const bone = creatureMat('bone', { color: 0xcfc6ab });
  const eyesM = eyeSet(0xff4a1e);
  const dark = eyesM.socket;   // mouth and eye socket are the same shadow

  /* ---- trunk: pelvis, gut, chest, then the shelf ----------------------- */
  /* The trunk is ONE surface. Stacked blobs give a gut, a chest and a shoulder
     shelf, but every place two spheres cross leaves an intersection line, and
     the eye reads those lines as seams in a mannequin. So: a single lathe for
     the silhouette, then the anatomy pushed into it with `sculpt` — pecs,
     lats, abs, traps and the shelf are bumps in the skin, not parts bolted on. */
  rig.part('root', sculpt(lathe(resample(TORSO_PROFILE, 0.022), 34), TORSO_ANATOMY), flesh,
    { scale: [1.20, 1.0, 0.90] });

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
  // it sits ON the deltoid, so it is placed from the arm's own shoulder, not
  // from a number that was true when the shoulders were narrower
  {
    const px = 0.478, py = 1.885, pz = -0.01;
    rig.part('root', dome(0.268, { w: 18, h: 9, from: 0, to: 2.10 }), steel,
      { pos: [px, py, pz], rot: [0, 0, -0.20], scale: [1.06, 0.82, 0.86] });
    // rivets stand on the plate's own face, near its rim, in its tilted frame
    const cz = Math.cos(-0.20), sz2 = Math.sin(-0.20);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const th = 1.72;
      const lx = Math.cos(a) * 0.268 * Math.sin(th) * 1.06;
      const lz = Math.sin(a) * 0.268 * Math.sin(th) * 0.86;
      rig.part('root', sphere(0.020, 6, 5), steel,
        { pos: [px + lx * cz, py + lx * sz2 + 0.268 * Math.cos(th) * 0.82, lz + pz] });
    }
    rig.part('root', claw(0.055, 0.30, 0.18, 8), steel, { pos: [px - 0.05, py + 0.185, -0.09], rot: [0.15, 0, -0.60] });
  }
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
    rig.node(name, 'root', { pos: [sgn * 0.478, 1.92, 0.01] });
    const g = rig.nodes.get(name);
    g.rotation.z = sgn * 0.27;
    g.rotation.x = -0.10;   // the arms hang a touch forward, off the gut
    /* One surface from the deltoid to the wrist. The arm is rigid — only the
       shoulder rotates — so building it as a single lathe costs nothing and
       removes every step where a bicep, an elbow ball and a forearm used to
       meet. The profile IS the anatomy: deltoid, bicep belly, a narrow elbow,
       a forearm that swells again, then a hard taper to the wrist. */
    rig.part(name, sculpt(lathe(resample(ARM_PROFILE, 0.025), 22), ARM_ANATOMY), flesh, {});
    // a strap wound round the forearm in a spiral, not three stacked rings
    {
      const pts = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const a = t * Math.PI * 7.5;
        const rr = 0.128 - t * 0.030;
        pts.push([Math.cos(a) * rr, -0.655 - t * 0.315, Math.sin(a) * rr + 0.022]);
      }
      rig.part(name, tube(pts, 0.026, 46, 6), leather);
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
    // same trick as the arm: hip, quad, knee, calf and ankle are one surface
    rig.part(name, sculpt(lathe(resample(LEG_PROFILE, 0.025), 22), LEG_ANATOMY), flesh, {});
    // ankle bones either side of the joint
    for (const side of [1, -1]) {
      rig.part(name, blob(0.030, { sx: 0.8, sy: 1.0, sz: 0.8, w: 6, h: 5 }), flesh,
        { pos: [side * 0.072, -0.755, 0.015] });
    }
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

  const built = rig.build({ ao: true });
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
