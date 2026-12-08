/* The people who guard things: a Compliance Officer with a slab, and the
   Floor Warden who owns the stairs.

   Same contract as every other build in this folder — +Z forward, feet on
   y = 0, one THREE.Group out, and the nodes the game animates handed back in
   userData:

     shielder: arms / legs / head / rim, plus shield and shieldGlow. The glow
               plane has its own unshared material because mobs.js writes
               .material.opacity on it every time the slab eats a hit.
     boss:     arms / legs / head / rim, plus crown (spun on Z) and chain
               (swung on X and Z from the left hip).

   Built entirely from Rig nodes, so a couple of hundred parts merge into a
   couple of dozen draw calls. */

import * as THREE from 'three';
import { creatureMat, glowMat, hotMat } from '../../render/creature.js';
import {
  Rig, box, sphere, blob, capsule, cyl, cone, torus, ico, lathe, tube,
  claw, teeth, hand, foot, limb as limbGeo, contactShadow,
  sculpt, muscle, fields, resample,
} from '../kit.js';

/* Metres of surface per texture tile — the same figure kit.js uses. */
const UV_REF = 0.34;

function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

/* Lift a dark hide toward grey so the head is a value step above the torso: at
   20 m a face is only ever a value, never a detail. */
function lift(hex, t) {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(0xffffff), t);
  return c.getHex();
}

/* plate() and box() are the two primitives whose UVs are *not* "one tile over
   the whole shape", so part()'s automatic density guess is wrong for them —
   a 1.4 m slab ends up with ten tiles of rust on it. These two wrappers bake
   the right density into the geometry, then part() is told to leave it alone.

   pPlate also exists because kit's plate() spends ~350 triangles on bevels and
   rounded corners, and a mob wears a dozen plates: at this size one bevel
   segment and three curve segments are indistinguishable and a third of the
   cost. */
function pPlate(w, h, d = 0.06, r = 0.02, bevel = 0.01) {
  const x = w / 2, y = h / 2;
  const rr = Math.min(r, Math.min(x, y) * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-x + rr, -y);
  s.lineTo(x - rr, -y);
  s.quadraticCurveTo(x, -y, x, -y + rr);
  s.lineTo(x, y - rr);
  s.quadraticCurveTo(x, y, x - rr, y);
  s.lineTo(-x + rr, y);
  s.quadraticCurveTo(-x, y, -x, y - rr);
  s.lineTo(-x, -y + rr);
  s.quadraticCurveTo(-x, -y, -x + rr, -y);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel,
    bevelSegments: 1, curveSegments: 3,
  });
  g.translate(0, 0, -d / 2);
  const a = g.attributes.uv;
  for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) / UV_REF, a.getY(i) / UV_REF);
  return g;
}

/* A cuirass: an arc of a lathe, so the breastplate wraps the chest instead of
   being a box strapped to it. The flanks stay bare hide, which is what keeps
   the torso reading as a body rather than a barrel. */
function pCuirass(rBot, rTop, h, arc = 1.6, seg = 14) {
  const pts = [];
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    pts.push(new THREE.Vector2(rBot + (rTop - rBot) * t + Math.sin(t * Math.PI) * 0.045, -h / 2 + h * t));
  }
  const g = new THREE.LatheGeometry(pts, seg, -arc / 2, arc);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 3.4, uv.getY(i) * 2.2);
  return g;
}
function pBox(w, h, d) {
  const g = box(w, h, d);
  const a = g.attributes.uv;
  // six faces, four vertices each, in +X -X +Y -Y +Z -Z order
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      a.setXY(k, a.getX(k) * faces[f][0] / UV_REF, a.getY(k) * faces[f][1] / UV_REF);
    }
  }
  return g;
}

/* Small masses: at 20 m the hide and steel textures carry the detail, so a
   ten-by-seven sphere is indistinguishable from a fourteen-by-ten one and
   costs half the triangles. */
function lo(r, o = {}) { return blob(r, { w: 9, h: 6, ...o }); }

/* A muscle-profiled limb between two points: kit's limb() swept along a→b.
   Every arm and leg in this file goes through here — a capsule reads as a
   sausage, a lathe with a profile reads as an arm. `rTop` is the proximal
   joint, `rMid` the belly, `rBot` the distal joint. */
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _eul = new THREE.Euler();
function segment(rig, node, mat, a, b, {
  rTop = 0.08, rMid = 0.09, rBot = 0.06, belly = 0.34, seg = 12,
} = {}) {
  _dir.set(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const len = _dir.length() || 0.001;
  _dir.normalize();
  _quat.setFromUnitVectors(_up, _dir);
  _eul.setFromQuaternion(_quat);
  rig.part(node, limbGeo({ len, rTop, rMid, rBot, belly, seg }), mat,
    { pos: a, rot: [_eul.x, _eul.y, _eul.z] });
}

/* ================================ anatomy ================================
   Armour over a body made of stacked blobs is a body made of stacked blobs:
   every place two spheres cross leaves an intersection line, and the eye reads
   those lines as seams in a mannequin. So the bodies here are built the way
   the brutes in heavy.js are — one lathe for the trunk, one for each bone,
   with the anatomy pushed into that single surface by `sculpt`.

   A limb is authored in BONE SPACE: y = 0 at the proximal joint, y = -1 at the
   distal one, radii in metres. That way one bone fits a short free upper arm
   and the longer forearm of the bent shield arm without the muscles sliding
   down it. Only y is a fraction; x and z are metres, so a field's rx / rz are
   centimetres of muscle and its ry is a share of the bone. */

const _qa = new THREE.Quaternion();
const _ea = new THREE.Euler();
const _DOWN = new THREE.Vector3(0, -1, 0);

/* Euler that turns a Y-up primitive so its -Y runs along a → b. A bone hangs
   from its proximal end, so posing one between two joints is this plus the
   distance. */
function oriDown(a, b) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  _qa.setFromUnitVectors(_DOWN, d);
  _ea.setFromQuaternion(_qa);
  return [_ea.x, _ea.y, _ea.z];
}

/* Sculpt a bone-space profile, then hang it from a and stretch it to reach b.
   `sculpt` runs before rig.part, which is what keeps the normals smooth: the
   part is un-indexed on the way into the merge. */
function boneLimb(rig, node, mat, profile, anatomy, a, b, { seg = 18, step = 0.06 } = {}) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 0.001;
  rig.part(node, sculpt(lathe(resample(profile, step), seg), anatomy), mat,
    { pos: a, rot: oriDown(a, b), scale: [1, len, 1] });
}

/* ============================ the Compliance Officer =====================
   2.1 m of padded riot armour and institutional patience. The slab is the
   whole read, so everything else exists to explain why he can hold it up: a
   broad padded torso, a respirator he needs, and a helmet whose only facial
   feature is a slit. */
/* Crotch to neck. The padding is thick, so the muscle is a rumour rather than
   a diagram — but a chest, a sternum, ribs, a belly and shoulder blades under
   it are the difference between a padded man and a padded balloon. Radius is
   the half-depth; the part is widened on X, so the body is broader than it is
   deep and the cuirass has a flank to end on. */
const TORSO_PROFILE = [
  [0.0008, 0.845], [0.100, 0.855], [0.165, 0.885], [0.208, 0.940],
  [0.230, 1.010], [0.236, 1.075], [0.232, 1.140], [0.220, 1.215],
  [0.216, 1.275], [0.220, 1.340], [0.228, 1.400], [0.236, 1.455],
  [0.240, 1.510], [0.236, 1.555], [0.220, 1.595], [0.183, 1.640],
  [0.118, 1.665], [0.0008, 1.680],
];

const TORSO_ANATOMY = fields(
  // pectorals, wide and flat under the plate, and the gutter between them
  muscle([0.112, 1.500, 0.140], [0.140, 0.110, 0.135], 0.030),
  muscle([-0.112, 1.500, 0.140], [0.140, 0.110, 0.135], 0.030),
  muscle([0, 1.492, 0.240], [0.055, 0.135, 0.030], -0.016),
  // ribs showing through the padding: two shallow ridges a side
  muscle([0.118, 1.390, 0.140], [0.120, 0.042, 0.120], 0.014),
  muscle([-0.118, 1.390, 0.140], [0.120, 0.042, 0.120], 0.014),
  muscle([0.112, 1.330, 0.145], [0.115, 0.040, 0.115], 0.011),
  muscle([-0.112, 1.330, 0.145], [0.115, 0.040, 0.115], 0.011),
  // the line down the middle of the belly, and a gut that hangs over the belt
  muscle([0, 1.300, 0.235], [0.042, 0.170, 0.030], -0.011),
  muscle([0, 1.205, 0.130], [0.205, 0.120, 0.140], 0.026),
  muscle([0, 1.145, 0.222], [0.032, 0.030, 0.022], -0.010),
  // trapezius climbing into the neck seal
  muscle([0.140, 1.608, -0.030], [0.110, 0.080, 0.140], 0.026),
  muscle([-0.140, 1.608, -0.030], [0.110, 0.080, 0.140], 0.026),
  // shoulder blades, and the spine gutter between them
  muscle([0.122, 1.520, -0.150], [0.105, 0.140, 0.090], 0.024),
  muscle([-0.122, 1.520, -0.150], [0.105, 0.140, 0.090], 0.024),
  muscle([0, 1.470, -0.225], [0.045, 0.150, 0.028], -0.014),
  muscle([0, 1.300, -0.220], [0.042, 0.120, 0.026], -0.010),
  // lats, under the arms and over the kidneys
  muscle([0.208, 1.400, -0.060], [0.085, 0.160, 0.130], 0.020),
  muscle([-0.208, 1.400, -0.060], [0.085, 0.160, 0.130], 0.020),
  // glutes: the back of a man in a padded suit is not a barrel either
  muscle([0.092, 0.968, -0.150], [0.110, 0.088, 0.088], 0.018),
  muscle([-0.092, 0.968, -0.150], [0.110, 0.088, 0.088], 0.018),
);

/* Upper arm, shoulder joint to elbow: deltoid cap, a bicep with padding over
   it, a pinched elbow. */
const ARM_UP_PROFILE = [
  [0.0008, 0.11], [0.052, 0.085], [0.076, 0.045], [0.092, 0.000],
  [0.100, -0.080], [0.104, -0.200], [0.104, -0.320], [0.098, -0.440],
  [0.090, -0.580], [0.082, -0.700], [0.076, -0.810], [0.073, -0.900],
  [0.058, -0.970], [0.0008, -1.000],
];

const ARM_UP_ANATOMY = fields(
  muscle([0, -0.14, 0.062], [0.080, 0.230, 0.080], 0.020),   // deltoid
  muscle([0, -0.42, 0.066], [0.066, 0.250, 0.066], 0.017),   // bicep, front
  muscle([0, -0.48, -0.066], [0.062, 0.300, 0.062], 0.013),  // triceps, back
  muscle([0, -0.58, 0.078], [0.050, 0.090, 0.045], -0.008),  // padding crease
  muscle([0, -0.86, 0.062], [0.070, 0.070, 0.050], -0.012),  // elbow crease
);

/* Forearm, elbow to wrist: the mass swells just below the joint, which is
   where a forearm is widest, then tapers hard into the wrist. */
const ARM_LO_PROFILE = [
  [0.0008, 0.10], [0.050, 0.080], [0.074, 0.045], [0.086, 0.000],
  [0.091, -0.100], [0.090, -0.220], [0.084, -0.360], [0.076, -0.500],
  [0.068, -0.640], [0.060, -0.780], [0.052, -0.890], [0.038, -0.960],
  [0.0008, -1.000],
];

const ARM_LO_ANATOMY = fields(
  muscle([0, -0.14, 0.060], [0.070, 0.170, 0.070], 0.015),   // forearm mass
  muscle([0, -0.16, -0.062], [0.062, 0.190, 0.062], 0.010),
  muscle([0, -0.86, -0.048], [0.045, 0.080, 0.038], -0.008), // wrist hollow
  muscle([0, -0.02, 0.066], [0.060, 0.050, 0.045], -0.008),
);

/* Thigh, hip to knee: quadriceps in front, the vastus tear-drop over the inner
   knee, hamstrings behind. */
const THIGH_PROFILE = [
  [0.0008, 0.10], [0.098, 0.075], [0.136, 0.030], [0.150, -0.020],
  [0.156, -0.140], [0.158, -0.280], [0.150, -0.420], [0.138, -0.560],
  [0.126, -0.700], [0.116, -0.820], [0.114, -0.910], [0.098, -0.975],
  [0.0008, -1.000],
];

const THIGH_ANATOMY = fields(
  muscle([0, -0.30, 0.150], [0.125, 0.260, 0.078], 0.032),       // quadriceps
  muscle([0.070, -0.72, 0.100], [0.070, 0.140, 0.070], 0.020),   // vastus medialis
  muscle([-0.070, -0.72, 0.100], [0.070, 0.140, 0.070], 0.018),
  muscle([0, -0.34, -0.150], [0.110, 0.240, 0.072], 0.024),      // hamstring
  muscle([0, -0.88, 0.100], [0.090, 0.090, 0.055], -0.012),      // above the knee
);

/* Shin, knee to boot. The greave is steel, so the anatomy is what it is
   hammered around: a calf, and a crest down the front. */
const SHIN_PROFILE = [
  [0.0008, 0.08], [0.070, 0.060], [0.094, 0.025], [0.106, -0.020],
  [0.113, -0.140], [0.118, -0.280], [0.116, -0.420], [0.106, -0.560],
  [0.092, -0.700], [0.080, -0.840], [0.077, -0.930], [0.0008, -1.000],
];

const SHIN_ANATOMY = fields(
  muscle([0, -0.26, -0.090], [0.100, 0.230, 0.062], 0.028),      // calf
  muscle([0.055, -0.26, -0.075], [0.055, 0.190, 0.052], 0.016),
  muscle([-0.055, -0.26, -0.075], [0.055, 0.190, 0.052], 0.016),
  muscle([0, -0.42, 0.114], [0.045, 0.400, 0.024], 0.012),       // crest of the greave
  muscle([0, -0.88, -0.070], [0.055, 0.100, 0.040], -0.010),     // achilles gutter
);

function buildShielder(c) {
  const rig = new Rig();

  // the suit is a value up from the raw hide: black padding on a black floor
  // is a hole in the silhouette
  const hide = creatureMat('hide', { color: lift(c.skin, 0.14) });            // the padded suit
  const steel = creatureMat('steel', { color: mulHex(c.cloth, 0.62), roughness: 0.45, metalness: 0.72 });  // every plate
  const dark = creatureMat('leather', { color: 0x191d22, roughness: 0.88 }); // boots, straps, rubber
  // the boot leather: darker than the suit it comes out of, or a boot is a foot
  const boot = creatureMat('leather', { color: mulHex(lift(c.skin, 0.14), 0.42), roughness: 0.55 });
  const brass = creatureMat('brass', { color: 0xc0a878 });                   // rivets, buckle, badge
  const lit = glowMat(0x9fe8ff, 1.9);                                        // visor slit, slab trim

  /* ---- hips and padded torso ------------------------------------------
     The suit is ONE surface. Three stacked blobs gave a gut, a chest and a
     suit; they also left two intersection lines round the waist, and at any
     angle the eye reads those as a mannequin's seams. So: one lathe for the
     silhouette, then the man inside it pushed into the skin. */
  rig.part('root', sculpt(lathe(resample(TORSO_PROFILE, 0.022), 26), TORSO_ANATOMY), hide,
    { scale: [1.15, 1.0, 1.0] });
  // padded ribs: three stacked rolls, the read of a body that carries weight
  for (let i = 0; i < 3; i++) {
    rig.part('root', torus(0.205 - i * 0.008, 0.040, 5, 10, Math.PI * 1.05), hide, {
      pos: [0, 1.15 + i * 0.115, 0.03], rot: [Math.PI / 2, 0, 0.55],
    });
  }
  // hip plates
  for (const sgn of [1, -1]) {
    rig.part('root', pPlate(0.22, 0.19, 0.075, 0.05), steel, {
      pos: [sgn * 0.20, 1.00, 0.115], rot: [0.1, sgn * 0.25, sgn * 0.18],
    });
  }
  // belt, buckle, pouch
  rig.part('root', torus(0.243, 0.036, 5, 16), dark, { pos: [0, 1.095, 0], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', pPlate(0.115, 0.085, 0.03, 0.012), brass, { pos: [0, 1.095, 0.245] });
  rig.part('root', blob(0.075, { sx: 1, sy: 1.25, sz: 0.75 }), dark, { pos: [0.245, 1.03, 0.09], rot: [0.15, 0.5, 0.05] });

  /* ---- chest armour --------------------------------------------------- */
  rig.part('root', pPlate(0.60, 0.42, 0.10, 0.07), steel, { pos: [0, 1.44, 0.16], rot: [-0.06, 0, 0] });
  rig.part('root', pPlate(0.38, 0.16, 0.075, 0.05), steel, { pos: [0, 1.17, 0.175], rot: [0.08, 0, 0] });
  // the suit's neck seal: it sits on the trunk's own trap shelf now, so it is
  // sized to the neck instead of to the chest it used to be hiding in
  rig.part('root', torus(0.138, 0.038, 5, 14), steel, { pos: [0, 1.652, 0.01], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', cyl(0.088, 0.108, 0.19, 10), dark, { pos: [0, 1.625, 0.01] });          // neck
  // two straps over the plate
  for (const sgn of [1, -1]) {
    rig.part('root', box(0.05, 0.44, 0.03), dark, { pos: [sgn * 0.13, 1.44, 0.215], rot: [0, 0, sgn * 0.16] });
    for (let i = 0; i < 3; i++) {
      rig.part('root', sphere(0.016, 5, 3), brass, { pos: [sgn * (0.105 + i * 0.018), 1.29 + i * 0.115, 0.235] });
    }
  }
  // respirator canister bolted to the chest, feeding the mask
  rig.part('root', cyl(0.072, 0.078, 0.14, 12), dark, { pos: [0.16, 1.35, 0.215], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', torus(0.074, 0.016, 5, 12), brass, { pos: [0.16, 1.35, 0.285] });
  rig.part('root', cyl(0.03, 0.03, 0.06, 8), brass, { pos: [0.16, 1.35, 0.31], rot: [Math.PI / 2, 0, 0] });

  /* ---- the tank on his back, and the hoses it feeds ------------------- */
  for (const sgn of [1, -1]) {
    rig.part('root', cyl(0.10, 0.10, 0.50, 10), steel, { pos: [sgn * 0.12, 1.38, -0.275], rot: [0.12, 0, 0] });
    rig.part('root', sphere(0.10, 10, 7), steel, { pos: [sgn * 0.12, 1.61, -0.305] });
    rig.part('root', torus(0.101, 0.016, 5, 12), brass, { pos: [sgn * 0.12, 1.17, -0.243], rot: [Math.PI / 2 + 0.12, 0, 0] });
  }
  rig.part('root', pPlate(0.20, 0.34, 0.05, 0.03), dark, { pos: [0, 1.38, -0.27] });
  rig.part('root', tube([[0.11, 1.21, -0.22], [0.20, 1.26, -0.10], [0.21, 1.33, 0.10], [0.17, 1.35, 0.20]], 0.022, 10, 6), dark, {});
  rig.part('root', tube([[-0.11, 1.24, -0.22], [-0.19, 1.31, -0.05], [-0.14, 1.41, 0.15], [0.06, 1.37, 0.28]], 0.022, 10, 6), dark, {});

  /* ---- pauldrons: a flattened cap and two plates, strapped down -------- */
  for (const sgn of [1, -1]) {
    rig.part('root', blob(0.135, { sx: 1.10, sy: 0.82, sz: 1.0 }), hide, { pos: [sgn * 0.375, 1.535, 0] });
    // a cap worn low and angled out, not a dome standing on the shoulder:
    // two domes either side of the helmet read as ears at range
    rig.part('root', lathe([[0.20, 0], [0.205, 0.05], [0.17, 0.11], [0.09, 0.155], [0.02, 0.17]], 10), steel,
      { pos: [sgn * 0.385, 1.50, 0], rot: [0, 0, sgn * -0.62] });
    rig.part('root', pPlate(0.26, 0.15, 0.08, 0.05), steel, {
      pos: [sgn * 0.44, 1.46, 0.01], rot: [0, sgn * 0.34, sgn * -0.42],
    });
    rig.part('root', pPlate(0.20, 0.14, 0.07, 0.05), steel, {
      pos: [sgn * 0.455, 1.36, 0.02], rot: [0, sgn * 0.34, sgn * -0.18],
    });
    for (let i = 0; i < 3; i++) {
      rig.part('root', sphere(0.017, 5, 3), brass, { pos: [sgn * (0.36 + i * 0.048), 1.575 + i * 0.010, 0.075 - i * 0.03] });
    }
  }

  /* ---- head: helmet, slit visor, respirator --------------------------- */
  rig.node('head', 'root', { pos: [0, 1.735, 0.015] });
  rig.part('head', blob(0.175, { sx: 1.02, sy: 1.0, sz: 1.04 }), steel, { pos: [0, 0.105, -0.01] });
  rig.part('head', cyl(0.192, 0.183, 0.05, 16), steel, { pos: [0, 0.025, 0.0] });           // helmet rim
  rig.part('head', pBox(0.31, 0.055, 0.11), steel, { pos: [0, 0.158, 0.105], rot: [0.22, 0, 0] }); // brow lip
  rig.part('head', pBox(0.042, 0.13, 0.20), steel, { pos: [0, 0.225, 0.01] });              // crest fin
  // the face: a dark recess with the lit slit inside it
  rig.part('head', pBox(0.275, 0.085, 0.065), dark, { pos: [0, 0.072, 0.115] });
  rig.part('head', pBox(0.225, 0.025, 0.02), lit, { pos: [0, 0.075, 0.152] });
  rig.part('head', pBox(0.016, 0.032, 0.026), dark, { pos: [0, 0.075, 0.154] });            // divider: two slits
  // cheek guards and the respirator over the mouth
  for (const sgn of [1, -1]) {
    rig.part('head', pPlate(0.105, 0.175, 0.08, 0.035), steel, {
      pos: [sgn * 0.145, -0.005, 0.06], rot: [0, sgn * 0.42, sgn * 0.05],
    });
  }
  rig.part('head', blob(0.105, { sx: 1.06, sy: 0.80, sz: 0.66 }), dark, { pos: [0, -0.062, 0.10] });
  for (let i = 0; i < 3; i++) {
    rig.part('head', box(0.078 - i * 0.014, 0.011, 0.02), brass, { pos: [0, -0.045 - i * 0.022, 0.152] });
  }
  rig.part('head', cyl(0.036, 0.036, 0.05, 10), dark, { pos: [0, -0.118, 0.07], rot: [0.35, 0, 0] });
  for (let i = 0; i < 3; i++) {
    for (const sgn of [1, -1]) {
      rig.part('head', sphere(0.013, 5, 3), brass, { pos: [sgn * 0.152, 0.06 + i * 0.055, 0.045] });
    }
  }

  /* ---- arms: profiled muscle under the armour, real gloved hands ------ */
  const armR = rig.node('armR', 'root', { pos: [0.385, 1.50, 0] });
  armR.rotation.z = 0.13;   // the game only writes rotation.x, so the arm keeps its splay
  rig.part('armR', blob(0.10, { sx: 1.05, sy: 0.95, sz: 1.0, w: 10, h: 8 }), hide, { pos: [0.01, -0.02, 0] });
  // upper arm: deltoid pinch at the shoulder, swelling over the bicep, pinching
  // into the elbow
  boneLimb(rig, 'armR', hide, ARM_UP_PROFILE, ARM_UP_ANATOMY,
    [0.015, -0.035, 0.0], [0.055, -0.275, 0.022]);
  rig.part('armR', sphere(0.088, 10, 7), steel, { pos: [0.055, -0.285, 0.025] });            // elbow cop
  boneLimb(rig, 'armR', hide, ARM_LO_PROFILE, ARM_LO_ANATOMY,
    [0.055, -0.30, 0.025], [0.075, -0.50, 0.058]);
  rig.part('armR', pPlate(0.15, 0.17, 0.08, 0.045), steel, { pos: [0.08, -0.385, 0.088], rot: [-0.18, 0, 0] });
  rig.part('armR', sphere(0.058, 9, 7), dark, { pos: [0.078, -0.515, 0.062] });              // wrist
  // the free hand: four fingers and a thumb, gloved, hanging in a loose fist
  hand(rig, 'armR', hide, {
    pos: [0.078, -0.515, 0.020], rot: [Math.PI / 2 - 0.32, 0.10, -0.06], scale: 1.32,
    digits: 4, spread: 0.38, curl: 0.62, len: 0.062, r: 0.016, thumb: true,
  });
  rig.part('armR', pPlate(0.10, 0.055, 0.05, 0.02), steel, { pos: [0.078, -0.512, 0.108], rot: [0.45, 0, 0] }); // knuckle plate

  // the shield arm: elbow down, forearm forward, the fist closed round the grip
  // behind the slab
  const armL = rig.node('armL', 'root', { pos: [-0.385, 1.50, 0] });
  rig.part('armL', blob(0.10, { sx: 1.05, sy: 0.95, sz: 1.0, w: 10, h: 8 }), hide, { pos: [-0.01, -0.02, 0] });
  // the shield arm is the bent one, so its bones are the long ones: same
  // profile, stretched to the joint, and the muscles stay where they belong
  boneLimb(rig, 'armL', hide, ARM_UP_PROFILE, ARM_UP_ANATOMY,
    [-0.015, -0.035, 0.01], [0.035, -0.275, 0.185]);
  rig.part('armL', sphere(0.086, 10, 7), steel, { pos: [0.035, -0.285, 0.195] });
  boneLimb(rig, 'armL', hide, ARM_LO_PROFILE, ARM_LO_ANATOMY,
    [0.035, -0.30, 0.195], [0.105, -0.355, 0.485]);
  rig.part('armL', pPlate(0.155, 0.28, 0.08, 0.045), steel, { pos: [0.06, -0.33, 0.32], rot: [-1.35, 0.12, 0] });
  rig.part('armL', sphere(0.058, 9, 7), dark, { pos: [0.105, -0.352, 0.478] });              // wrist
  hand(rig, 'armL', hide, {
    pos: [0.108, -0.362, 0.408], rot: [0.26, 0.30, 0], scale: 1.30,
    digits: 4, spread: 0.30, curl: 0.95, len: 0.062, r: 0.016, thumb: true,
  });

  /* ---- legs: profiled thigh and calf into a real boot ----------------- */
  for (const [name, sgn] of [['legR', 1], ['legL', -1]]) {
    rig.node(name, 'root', { pos: [sgn * 0.16, 1.02, 0] });
    boneLimb(rig, name, hide, THIGH_PROFILE, THIGH_ANATOMY,
      [0, 0.01, 0], [0, -0.41, 0.02]);                                                       // thigh
    rig.part(name, sphere(0.122, 10, 7), steel, { pos: [0, -0.415, 0.03] });                // knee
    rig.part(name, pPlate(0.20, 0.16, 0.09, 0.05), steel, { pos: [0, -0.43, 0.12], rot: [0.12, 0, 0] });
    boneLimb(rig, name, steel, SHIN_PROFILE, SHIN_ANATOMY,
      [0, -0.44, 0.025], [0, -0.79, 0.03]);                                                  // greave
    rig.part(name, pPlate(0.17, 0.26, 0.075, 0.045), steel, { pos: [0, -0.62, 0.108], rot: [-0.04, 0, 0] });
    // boot: a shaft, then a foot with a welt, a heel and a capped toe box — a
    // boot has a toe, not toes
    segment(rig, name, boot, [0, -0.79, 0.03], [0, -0.94, 0.05],
      { rTop: 0.098, rMid: 0.106, rBot: 0.098, belly: 0.4, seg: 10 });
    foot(rig, name, boot, {
      pos: [0, -1.017, 0.04], len: 0.30, w: 0.100, toes: 0, bare: true,
    });
    rig.part(name, torus(0.103, 0.016, 5, 12), dark, { pos: [0, -0.862, 0.045], rot: [Math.PI / 2, 0, 0] });  // boot cuff
    // a rounded sole that follows the footprint, a heel under the back of it,
    // and a steel cap over the toe box
    rig.part(name, pPlate(0.19, 0.35, 0.030, 0.072), dark, { pos: [0, -1.005, 0.045], rot: [-Math.PI / 2, 0, 0] });
    rig.part(name, pPlate(0.170, 0.145, 0.055, 0.040), dark, { pos: [0, -0.972, -0.148], rot: [0.14, 0, 0] });
    // a capped toe box: a shell that wraps the toe, not a plate stuck on its end
    rig.part(name, blob(0.112, { sx: 1.04, sy: 0.68, sz: 1.30 }), steel, { pos: [0, -0.985, 0.175], rot: [-0.16, 0, 0] });
    // the greave's bottom rim. Steel, not brass: it is the edge of the greave,
    // and two brass buckets is two draw calls for a ring you read at 1 m.
    rig.part(name, torus(0.116, 0.013, 5, 12), steel, { pos: [0, -0.792, 0.035], rot: [Math.PI / 2, 0, 0] });
  }

  /* ---- the slab ------------------------------------------------------- */
  rig.node('shield', 'root', { pos: [0, 0.95, 0.60], rot: [-0.05, 0.16, 0] });
  // back plate a hair larger: that lip is the raised rim, for the price of none
  rig.part('shield', pPlate(1.40, 1.50, 0.085, 0.055), steel, { pos: [0, 0, -0.022] });
  rig.part('shield', pPlate(1.30, 1.40, 0.075, 0.05), steel, { pos: [0, 0, 0.035] });
  rig.part('shield', pBox(0.05, 1.36, 0.03), steel, { pos: [0, 0, 0.076] });                // weld seam
  // rivets around the rim, two rows
  for (let i = 0; i < 7; i++) {
    const y = -0.655 + i * 0.218;
    for (const sgn of [1, -1]) {
      rig.part('shield', sphere(0.028, 5, 3), brass, { pos: [sgn * 0.625, y, 0.07] });
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = -0.48 + i * 0.24;
    rig.part('shield', sphere(0.028, 5, 3), brass, { pos: [x, 0.655, 0.07] });
    rig.part('shield', sphere(0.028, 5, 3), brass, { pos: [x, -0.655, 0.07] });
  }
  // hazard band across the lower third: dark stripe, brass diagonals
  rig.part('shield', pBox(1.22, 0.15, 0.022), dark, { pos: [0, -0.40, 0.072] });
  for (let i = 0; i < 9; i++) {
    rig.part('shield', pBox(0.05, 0.185, 0.018), brass, { pos: [-0.56 + i * 0.14, -0.40, 0.078], rot: [0, 0, 0.62] });
  }
  // embossed company badge: hex ring with a lit slot through it
  rig.part('shield', torus(0.135, 0.026, 5, 6), brass, { pos: [0, 0.32, 0.082] });
  rig.part('shield', pBox(0.028, 0.235, 0.02), lit, { pos: [0, 0.32, 0.09] });
  rig.part('shield', ico(0.062, 0), brass, { pos: [0, 0.32, 0.086] });
  // lit trim, sunk into a groove at the top and bottom edges
  for (const y of [0.60, -0.672]) {
    rig.part('shield', pBox(0.80, 0.036, 0.02), dark, { pos: [0, y, 0.070] });
    rig.part('shield', pBox(0.70, 0.016, 0.02), lit, { pos: [0, y, 0.080] });
  }
  // backing pad on the inside, so a steel slab is not a mirror from behind
  rig.part('shield', pPlate(1.24, 1.34, 0.03, 0.06), dark, { pos: [0, 0, -0.085] });
  // the grip the hand is holding, and two arm straps
  rig.part('shield', pBox(0.075, 0.30, 0.075), dark, { pos: [-0.26, 0.19, -0.10] });
  rig.part('shield', pBox(0.36, 0.06, 0.05), dark, { pos: [-0.26, 0.04, -0.09] });
  rig.part('shield', pBox(0.09, 0.34, 0.06), dark, { pos: [0.28, 0.10, -0.095] });

  const built = rig.build({ ao: true });
  const g = built.root;

  /* The flash plane. Its own material, its own mesh, opacity 0 — mobs.js writes
     .material.opacity on every blocked hit, so it must be shared with nothing
     and merged into nothing. */
  // above white, on purpose: mobs.js only ever pushes the opacity to 0.32, and a
  // plain 1.0 colour at 0.32 additive is almost invisible on a grey slab
  const flashMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x8fe4ff).multiplyScalar(2.6), transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const shieldGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 1.24), flashMat);
  shieldGlow.position.set(0, 0, 0.088);
  shieldGlow.userData.noTint = true;
  built.nodes.get('shield').add(shieldGlow);

  g.add(contactShadow(0.72, 0.5));
  g.userData.arms = [rig.nodes.get('armL'), rig.nodes.get('armR')];
  g.userData.legs = [rig.nodes.get('legL'), rig.nodes.get('legR')];
  g.userData.head = rig.nodes.get('head');
  g.userData.rim = null;
  g.userData.shield = built.nodes.get('shield');
  g.userData.shieldGlow = shieldGlow;
  return g;
}

/* ================================ the Floor Warden =======================
   4.6 m of gaunt, armoured titan. Built for the 20 m read: a wide digitigrade
   stance, a hexagonal barrel chest over a pinched waist, an asymmetric
   shoulder line, and a head that is a value step lighter than the body under
   it, so the face separates from the torso at the bottom of the stairs. */

/* Pelvis to trap shelf, in one surface. Radius is the half-depth and the part
   is widened on X: the Warden is broad, but he is not a cylinder. Three stacked
   primitives used to do this job, and where they met they left a seam a metre
   of bronze could not hide. */
const WARDEN_TRUNK_PROFILE = [
  [0.0008, 1.880], [0.180, 1.900], [0.320, 1.940], [0.410, 1.980],
  [0.450, 2.030], [0.462, 2.100], [0.452, 2.170], [0.430, 2.240],
  [0.420, 2.310], [0.436, 2.380], [0.474, 2.460], [0.524, 2.550],
  [0.582, 2.650], [0.634, 2.760], [0.672, 2.860], [0.698, 2.950],
  [0.698, 3.030], [0.684, 3.100], [0.660, 3.170], [0.622, 3.240],
  [0.566, 3.300], [0.460, 3.350], [0.270, 3.390], [0.0008, 3.420],
];

/* Coarse and bold, because this body is read from the bottom of the stairs: a
   trap shelf you could park on, pecs split by a real gutter, lat insertions,
   a gut under the plate, and a spine ridge no one but the player behind him
   ever sees. */
const WARDEN_TRUNK_ANATOMY = fields(
  // pectorals: two slabs, and the gutter between them
  muscle([0.290, 2.870, 0.500], [0.255, 0.185, 0.310], 0.080),
  muscle([-0.290, 2.870, 0.500], [0.255, 0.185, 0.310], 0.080),
  muscle([0, 2.860, 0.650], [0.060, 0.240, 0.080], -0.065),
  muscle([0, 3.075, 0.560], [0.230, 0.055, 0.130], -0.022),   // clavicle hollow
  // the shelf: trapezius from the neck out over the shoulder joints
  muscle([0.300, 3.250, -0.020], [0.340, 0.120, 0.370], 0.078),
  muscle([-0.300, 3.250, -0.020], [0.340, 0.120, 0.370], 0.078),
  muscle([0.130, 3.330, -0.060], [0.140, 0.090, 0.240], 0.048),
  muscle([-0.130, 3.330, -0.060], [0.140, 0.090, 0.240], 0.048),
  // lats, and where they insert under the arm
  muscle([0.420, 2.620, -0.220], [0.220, 0.300, 0.260], 0.055),
  muscle([-0.420, 2.620, -0.220], [0.220, 0.300, 0.260], 0.055),
  muscle([0.450, 2.860, -0.110], [0.170, 0.170, 0.210], 0.034),
  muscle([-0.450, 2.860, -0.110], [0.170, 0.170, 0.210], 0.034),
  // the gut over the belt, and the navel sunk into it
  muscle([0, 2.285, 0.150], [0.340, 0.150, 0.310], 0.044),
  muscle([0, 2.235, 0.395], [0.048, 0.048, 0.048], -0.026),
  // the spine: a ridge down the middle, hollowed either side of it
  muscle([0, 2.780, -0.618], [0.078, 0.330, 0.088], 0.065),
  muscle([0, 2.360, -0.395], [0.070, 0.180, 0.070], 0.030),
  muscle([0.170, 2.720, -0.580], [0.090, 0.260, 0.100], -0.044),
  muscle([-0.170, 2.720, -0.580], [0.090, 0.260, 0.100], -0.044),
  // glutes, and the crease between them
  muscle([0.215, 2.095, -0.360], [0.220, 0.155, 0.160], 0.046),
  muscle([-0.215, 2.095, -0.360], [0.220, 0.155, 0.160], 0.046),
  muscle([0, 2.075, -0.470], [0.045, 0.150, 0.060], -0.030),
);

/* Arm bones, in bone space. Bigger and bolder than the shielder's: the deltoid
   is a boulder and the elbow crease is a cut, not a dimple. */
const WARDEN_ARM_UP_PROFILE = [
  [0.0008, 0.22], [0.110, 0.180], [0.165, 0.100], [0.200, 0.000],
  [0.222, -0.140], [0.238, -0.300], [0.246, -0.440], [0.232, -0.580],
  [0.216, -0.700], [0.200, -0.820], [0.188, -0.900], [0.150, -0.975],
  [0.0008, -1.000],
];

const WARDEN_ARM_UP_ANATOMY = fields(
  muscle([0, -0.04, 0.140], [0.215, 0.260, 0.215], 0.055),   // deltoid, capping the joint
  muscle([0, -0.50, 0.165], [0.190, 0.250, 0.190], 0.050),   // bicep
  muscle([0, -0.52, -0.175], [0.180, 0.290, 0.180], 0.045),  // triceps
  muscle([0, -0.40, 0.200], [0.100, 0.090, 0.070], -0.018),  // under the deltoid
  muscle([0, -0.88, 0.160], [0.140, 0.060, 0.115], -0.038),  // elbow crease
);

const WARDEN_ARM_LO_PROFILE = [
  [0.0008, 0.16], [0.090, 0.130], [0.140, 0.060], [0.180, 0.000],
  [0.196, -0.140], [0.204, -0.280], [0.196, -0.440], [0.184, -0.600],
  [0.170, -0.740], [0.150, -0.860], [0.126, -0.930], [0.0008, -1.000],
];

const WARDEN_ARM_LO_ANATOMY = fields(
  muscle([0, -0.20, 0.135], [0.170, 0.220, 0.170], 0.040),   // forearm mass
  muscle([0, -0.22, -0.145], [0.155, 0.250, 0.150], 0.030),
  muscle([0, -0.55, 0.150], [0.110, 0.150, 0.100], -0.014),
  muscle([0, -0.90, -0.100], [0.100, 0.060, 0.080], -0.018), // wrist hollow
);

function buildBoss(c) {
  const rig = new Rig();

  const hide = creatureMat('hide', { color: c.skin, roughness: 0.84, subsurface: { strength: 0.45, color: mulHex(c.skin, 1.35), thickness: 0.28 } });
  const hideLt = creatureMat('hide', { color: lift(c.skin, 0.30), roughness: 0.8 });
  // metal on this floor has no bright sky to reflect, so a mirror-finish brass
  // renders black. Keep the metalness honest and let the base colour carry it.
  const brass = creatureMat('brass', { color: c.cloth, roughness: 0.40, metalness: 0.55 });
  const iron = creatureMat('steel', { color: 0x8d8a98, roughness: 0.46, metalness: 0.55 });
  const bone = creatureMat('bone', { color: 0xd2c4a8 });
  const cloth = creatureMat('cloth', { color: mulHex(c.skin, 0.52) });
  const amber = hotMat(0xffb347, { emissive: 0xffa020, intensity: 0.9, metalness: 0.3, roughness: 0.35 });

  /* ---- legs: digitigrade, wide, and heavy ----------------------------- */
  const legs = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [sgn * 0.56, 2.02, 0] });
    // thigh: heavy at the hip, a hard pinch into the knee
    segment(rig, name, hide, [sgn * 0.02, 0.10, -0.02], [sgn * 0.02, -0.60, 0.10],
      { rTop: 0.335, rMid: 0.355, rBot: 0.245, belly: 0.46, seg: 10 });
    rig.part(name, lo(0.245), hide, { pos: [sgn * 0.02, -0.935, 0.11] });          // knee
    rig.part(name, pPlate(0.34, 0.28, 0.11, 0.09), iron, { pos: [sgn * 0.02, -0.94, 0.29], rot: [0.14, 0, 0] });  // knee cop
    // shin drops down and back: this is what makes the stance read as a bird's
    segment(rig, name, hide, [sgn * 0.02, -1.00, 0.09], [sgn * 0.03, -1.38, -0.16],
      { rTop: 0.215, rMid: 0.235, rBot: 0.165, belly: 0.30, seg: 10 });
    rig.part(name, lo(0.17), hide, { pos: [sgn * 0.03, -1.40, -0.17] });           // hock
    // metatarsal forward and down to the ball of the foot
    segment(rig, name, hide, [sgn * 0.03, -1.43, -0.16], [sgn * 0.04, -1.72, 0.10],
      { rTop: 0.155, rMid: 0.165, rBot: 0.115, belly: 0.32, seg: 9 });
    // a clawed foot: heel, instep, ball, three splayed toes with bone claws
    foot(rig, name, hide, {
      pos: [sgn * 0.04, -2.02, 0.03], rot: [0, sgn * 0.05, 0], len: 0.62, w: 0.155,
      toes: 3, clawMat: null, toeR: 0.092,
    });
    // claws of its own, set at the toe tips where they actually show
    for (let t = -1; t <= 1; t++) {
      rig.part(name, claw(0.062, 0.23, 0.3, 7), bone, {
        pos: [sgn * 0.04 + t * 0.125, -1.945, 0.50], rot: [-1.42, 0, t * 0.20],
      });
    }
    // heel spur, up at the hock where a digitigrade heel belongs
    rig.part(name, claw(0.055, 0.21, -0.2, 6), bone, { pos: [sgn * 0.03, -1.50, -0.30], rot: [1.25, 0, 0] });
    legs.push(rig.nodes.get(name));
  }
  legs.reverse();

  /* ---- hips and the banded tabard ------------------------------------- */
  // the pelvis is the bottom of the trunk below, not a ball bolted under the
  // ribs, so the only thing to build here is the armour over it
  for (const sgn of [1, -1]) {
    rig.part('root', pPlate(0.32, 0.28, 0.11, 0.09), iron, { pos: [sgn * 0.46, 2.00, 0.16], rot: [0.18, sgn * 0.3, sgn * 0.24] });
  }
  rig.part('root', lathe([[0.66, 0], [0.635, 0.10], [0.58, 0.26], [0.52, 0.40], [0.48, 0.50]], 16), cloth,
    { pos: [0, 1.58, 0] });
  // hem torn into points
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + 0.26;
    rig.part('root', cone(0.085, 0.20, 4), cloth, {
      pos: [Math.cos(a) * 0.655, 1.53, Math.sin(a) * 0.655], rot: [Math.PI, a, 0],
    });
  }
  // two iron bands and their studs, following the skirt
  for (let i = 0; i < 2; i++) {
    rig.part('root', torus(0.655 - i * 0.048, 0.030, 5, 16), iron, { pos: [0, 1.60 + i * 0.12, 0], rot: [Math.PI / 2, 0, 0] });
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      rig.part('root', sphere(0.030, 5, 3), brass, {
        pos: [Math.cos(a) * (0.665 - i * 0.048), 1.60 + i * 0.12, Math.sin(a) * (0.665 - i * 0.048)],
      });
    }
  }
  // the long front tabard: the panel that breaks the silhouette when it walks
  rig.part('root', pPlate(0.34, 0.66, 0.05, 0.04), cloth, { pos: [0, 1.78, 0.60], rot: [0.06, 0, 0] });
  for (let i = 0; i < 2; i++) {
    rig.part('root', pBox(0.36, 0.055, 0.045), iron, { pos: [0, 2.00 - i * 0.26, 0.615], rot: [0.06, 0, 0] });
    for (const sgn of [1, -1]) {
      rig.part('root', sphere(0.026, 5, 3), brass, { pos: [sgn * 0.13, 2.00 - i * 0.26, 0.63] });
    }
  }
  rig.part('root', torus(0.50, 0.05, 6, 18), iron, { pos: [0, 2.21, 0.02], rot: [Math.PI / 2, 0.04, 0] });
  rig.part('root', pPlate(0.24, 0.19, 0.05, 0.04), brass, { pos: [0, 2.20, 0.48], rot: [-0.08, 0, 0] });

  /* ---- torso: barrel chest, pinched waist, high traps -----------------
     One surface from the pelvis to the top of the trap shelf. The Warden is a
     wall of muscle under that bronze, and a wall of muscle that is three
     primitives has three seams in it. */
  rig.part('root', sculpt(lathe(resample(WARDEN_TRUNK_PROFILE, 0.035), 30), WARDEN_TRUNK_ANATOMY), hide,
    { scale: [1.19, 1.0, 1.0] });

  /* ---- brass breastplate with an embossed sigil -----------------------
     A cuirass wrapping the chest. The flanks stay bare hide, so the torso
     still reads as a body and not as a barrel with a box on it. */
  rig.part('root', pCuirass(0.50, 0.87, 0.96, 2.20, 16), brass, { pos: [0, 2.84, 0], rot: [0, 0, 0], uv: 1 });
  rig.part('root', pPlate(0.34, 0.30, 0.08, 0.06), brass, { pos: [0, 3.16, 0.44], rot: [-0.30, 0, 0] });  // gorget
  rig.part('root', torus(0.185, 0.040, 5, 6), brass, { pos: [0, 2.95, 0.815], rot: [0.14, 0, 0.52] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52;
    rig.part('root', sphere(0.032, 5, 3), brass, { pos: [Math.cos(a) * 0.185, 2.95 + Math.sin(a) * 0.185, 0.825] });
  }
  rig.part('root', new THREE.OctahedronGeometry(0.125, 0), amber,
    { pos: [0, 2.95, 0.83], rot: [0, 0, 0.4], scale: [1, 1.3, 0.5] });
  // production scars: shallow diagonal gouges across the plate
  for (let i = 0; i < 5; i++) {
    const sx = -0.26 + i * 0.13;
    rig.part('root', pBox(0.13, 0.018, 0.016), iron, {
      pos: [sx, 3.12 - i * 0.06, 0.775 + Math.abs(sx) * -0.30], rot: [0.14, 0, 0.7 + i * 0.14],
    });
  }
  // studded straps over the shoulders and down the chest
  for (const sgn of [1, -1]) {
    rig.part('root', pBox(0.10, 0.74, 0.05), cloth, { pos: [sgn * 0.35, 2.98, 0.60], rot: [0.16, sgn * 0.34, sgn * 0.20] });
    for (let i = 0; i < 3; i++) {
      rig.part('root', sphere(0.028, 5, 3), brass, { pos: [sgn * (0.30 + i * 0.032), 2.72 + i * 0.24, 0.71 - i * 0.05] });
    }
  }

  /* ---- shoulders: one plain pad, one spiked guard --------------------- */
  const arms = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'armL' : 'armR';
    rig.node(name, 'root', { pos: [sgn * 1.0, 3.06, 0.02] });
    rig.part(name, lo(0.31, { sx: 1.05, sy: 0.95, sz: 1.0 }), hide, { pos: [sgn * 0.05, -0.08, 0] });
    if (sgn > 0) {
      // spiked guard: a hard brass bowl, an iron rim, three thick spikes
      rig.part(name, lathe([[0.32, 0], [0.42, 0.08], [0.44, 0.20], [0.35, 0.30], [0.15, 0.35]], 8), brass,
        { pos: [sgn * 0.05, -0.06, 0], rot: [0, 0, sgn * -0.42] });
      rig.part(name, torus(0.425, 0.042, 5, 14), iron, { pos: [sgn * 0.10, 0.11, 0], rot: [Math.PI / 2, 0, sgn * -0.42] });
      for (let i = 0; i < 3; i++) {
        const a = -0.75 + i * 0.75;
        rig.part(name, cone(0.115, 0.60, 5), brass, {
          pos: [sgn * (0.20 + Math.cos(a) * 0.11), 0.44, Math.sin(a) * 0.24],
          rot: [Math.sin(a) * 0.42, 0, sgn * -0.52 + Math.cos(a) * 0.18],
        });
      }
      for (let i = 0; i < 5; i++) {
        const a = -1.1 + i * 0.55;
        rig.part(name, sphere(0.032, 5, 3), brass, { pos: [sgn * (0.10 + Math.cos(a) * 0.40), 0.09, Math.sin(a) * 0.40] });
      }
    } else {
      // plain rounded pad: iron, layered, three rivets and no nonsense
      rig.part(name, lathe([[0.36, 0], [0.43, 0.10], [0.41, 0.24], [0.30, 0.34], [0.12, 0.40]], 10), iron,
        { pos: [sgn * 0.05, -0.08, 0], rot: [0, 0, sgn * 0.40] });
      rig.part(name, torus(0.405, 0.034, 5, 14), iron, { pos: [sgn * 0.10, 0.06, 0], rot: [Math.PI / 2, 0, sgn * 0.40] });
      for (let i = 0; i < 3; i++) {
        const a = -0.55 + i * 0.55;
        rig.part(name, sphere(0.030, 5, 3), brass, { pos: [sgn * (0.09 + Math.cos(a) * 0.37), 0.05, Math.sin(a) * 0.37] });
      }
    }
    // upper arm: a shoulder pinch, a heavy bicep, a hard taper into the elbow
    boneLimb(rig, name, hide, WARDEN_ARM_UP_PROFILE, WARDEN_ARM_UP_ANATOMY,
      [sgn * 0.06, -0.16, 0.0], [sgn * 0.155, -0.62, 0.10], { seg: 22, step: 0.05 });
    rig.part(name, lo(0.20), iron, { pos: [sgn * 0.165, -0.66, 0.11] });                     // elbow cop
    // forearm angles forward like a knuckle-dragger's, which is also what makes
    // the hand's forward-pointing fingers land where a fist should be
    boneLimb(rig, name, hide, WARDEN_ARM_LO_PROFILE, WARDEN_ARM_LO_ANATOMY,
      [sgn * 0.165, -0.69, 0.11], [sgn * 0.215, -1.10, 0.33], { seg: 22, step: 0.05 });
    // the bracer stops above the wrist: at 0.29 long it reached past the palm
    // and swallowed the whole hand, leaving only the claws showing
    // the bracer sits on the forearm below the wrist swell, not around it
    rig.part(name, lathe([[0.190, 0], [0.198, 0.07], [0.184, 0.13]], 10), brass,
      { pos: [sgn * 0.195, -0.99, 0.26], rot: [0.55, 0, 0] });                                // bracer
    // a hand that could hold a floor: four fingers and a thumb, closed into a
    // fist with bone claws
    hand(rig, name, hide, {
      pos: [sgn * 0.222, -1.30, 0.315], rot: [Math.PI / 2 - 0.2, 0, 0], scale: 3.9,
      digits: 4, spread: 0.34, curl: sgn > 0 ? 0.60 : 0.25, len: 0.056, r: 0.0135,
      thumb: true, claws: bone, clawLen: 0.026,
    });
    arms.push(rig.nodes.get(name));
  }
  arms.reverse();

  /* ---- neck and head --------------------------------------------------- */
  rig.node('head', 'root', { pos: [0, 3.50, 0.04] });
  rig.part('head', cyl(0.26, 0.33, 0.30, 10), hideLt, { pos: [0, -0.09, -0.01] });
  rig.part('head', torus(0.285, 0.045, 5, 14), iron, { pos: [0, -0.20, -0.01], rot: [Math.PI / 2, 0, 0] });   // neck collar
  // skull, then a muzzle that actually projects out of it
  rig.part('head', blob(0.375, { sx: 0.95, sy: 1.0, sz: 0.92, w: 12, h: 9 }), hideLt, { pos: [0, 0.32, 0.0] });
  rig.part('head', lo(0.205, { sx: 1.06, sy: 0.74, sz: 1.0 }), hideLt, { pos: [0, 0.155, 0.28] });       // upper jaw
  rig.part('head', lo(0.185, { sx: 1.00, sy: 0.52, sz: 0.95 }), hideLt, { pos: [0, 0.02, 0.29] });       // lower jaw
  rig.part('head', lo(0.135, { sx: 1.30, sy: 0.26, sz: 0.55 }), hide, { pos: [0, 0.095, 0.385] });      // the mouth itself
  teeth(rig, 'head', bone, { r: 0.13, count: 5, arc: 1.2, z: 0.40, y: 0.125, down: true, len: 0.075 });
  teeth(rig, 'head', bone, { r: 0.115, count: 4, arc: 1.0, z: 0.40, y: 0.065, down: false, len: 0.06 });
  for (const sgn of [1, -1]) {
    rig.part('head', claw(0.040, 0.26, -0.36, 7), bone, { pos: [sgn * 0.125, 0.11, 0.40], rot: [0.02, 0, sgn * 0.18] });
    // the socket is a hole in the face, not a ring stuck on it
    rig.part('head', lo(0.135, { sx: 1.0, sy: 0.82, sz: 0.55 }), hide, { pos: [sgn * 0.175, 0.325, 0.245], rot: [0, 0, sgn * 0.2] });
    rig.part('head', sphere(0.072, 9, 6), amber, { pos: [sgn * 0.175, 0.325, 0.315] });
    // a heavy upper lid: without it a glowing eye is a headlight
    rig.part('head', blob(0.078, { sx: 1.20, sy: 0.55, sz: 0.55, w: 8, h: 6 }), hide, { pos: [sgn * 0.175, 0.368, 0.318], rot: [0.2, 0, sgn * -0.26] });    // brow ridge, angled down toward the nose: this is what makes it angry.
    // Dark, because a pale brow over a pale face is just an eyebrow.
    rig.part('head', lo(0.13, { sx: 1.55, sy: 0.34, sz: 0.55 }), hide, { pos: [sgn * 0.17, 0.398, 0.275], rot: [0, sgn * 0.18, sgn * -0.30] });
  }
  rig.part('head', lo(0.075, { sx: 0.9, sy: 1.0, sz: 0.9 }), hideLt, { pos: [0, 0.27, 0.285] });             // nose bridge
  // the horned helm: brass cap set back off the brow, an iron rim, temple guards
  rig.part('head', lathe([[0.365, 0], [0.372, 0.09], [0.345, 0.23], [0.265, 0.33], [0.10, 0.38]], 12), brass,
    { pos: [0, 0.47, -0.03] });
  rig.part('head', torus(0.366, 0.042, 5, 16), iron, { pos: [0, 0.485, -0.03], rot: [Math.PI / 2, 0, 0] });
  // crest fin: the one thing on the helm that reads against the fog
  rig.part('head', pPlate(0.055, 0.62, 0.05, 0.03), brass, { pos: [0, 0.62, -0.03], rot: [-0.22, 0, 0] });
  for (let i = 0; i < 3; i++) {
    for (const sgn of [1, -1]) {
      rig.part('head', sphere(0.026, 5, 3), brass, { pos: [sgn * 0.30, 0.54 + i * 0.05, 0.16 - i * 0.08] });
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    rig.part('head', sphere(0.024, 5, 3), brass, { pos: [Math.sin(a) * 0.36, 0.50, -0.03 + Math.cos(a) * 0.36] });
  }
  for (const sgn of [1, -1]) {
    rig.part('head', pPlate(0.13, 0.22, 0.09, 0.05), iron, { pos: [sgn * 0.33, 0.34, 0.02], rot: [0, sgn * 0.36, sgn * 0.10] });   // temple guard
    // horns: out of the temples, swept back and up, thick at the root
    rig.part('head', lathe([[0.105, 0], [0.108, 0.14], [0.078, 0.34], [0.045, 0.54], [0.0008, 0.78]], 9), bone,
      { pos: [sgn * 0.29, 0.44, -0.05], rot: [-0.46, 0, sgn * -0.60] });
  }
  // beard of cables: hangs under the jaw, so it swings with the head
  for (let i = 0; i < 5; i++) {
    const x = -0.13 + i * 0.065;
    const sway = (i % 3) - 1;
    rig.part('head', tube([
      [x, 0.02, 0.22 - Math.abs(x) * 0.35],
      [x + sway * 0.02, -0.12, 0.215],
      [x + sway * 0.05, -0.30, 0.165],
      [x + sway * 0.07, -0.46, 0.10],
    ], 0.020, 4, 4), iron, {});
    rig.part('head', sphere(0.028, 5, 3), brass, { pos: [x + sway * 0.07, -0.48, 0.10] });
  }

  // the crown: its own node, so rotation.z turns the ring about its own axis
  rig.node('crown', 'head', { pos: [0, 0.90, -0.03] });
  rig.part('crown', torus(0.195, 0.040, 5, 16), brass, { pos: [0, 0, 0], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    rig.part('crown', cone(0.058, 0.23, 5), brass, { pos: [Math.cos(a) * 0.20, 0.10, Math.sin(a) * 0.20] });
  }

  /* ---- chain and bell on the left hip --------------------------------- */
  rig.node('chain', 'root', { pos: [-0.84, 1.78, 0.30] });
  rig.part('chain', torus(0.075, 0.020, 4, 7), iron, { pos: [0, -0.06, 0] });
  for (let i = 0; i < 6; i++) {
    rig.part('chain', torus(0.058, 0.017, 4, 6), iron, { pos: [0, -0.13 - i * 0.108, 0], rot: [Math.PI / 2 * (i % 2), 0, 0] });
  }
  rig.part('chain', sphere(0.045, 5, 3), iron, { pos: [0, -0.84, 0] });
  rig.part('chain', lathe([[0.055, 0], [0.135, 0.10], [0.165, 0.20], [0.14, 0.24], [0.0, 0.25]], 10), brass,
    { pos: [0, -1.08, 0] });
  rig.part('chain', sphere(0.058, 8, 6), brass, { pos: [0, -1.14, 0] });

  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(1.4, 0.58));

  g.userData.arms = [rig.nodes.get('armL'), rig.nodes.get('armR')];
  g.userData.legs = [rig.nodes.get('legL'), rig.nodes.get('legR')];
  g.userData.head = rig.nodes.get('head');
  g.userData.crown = rig.nodes.get('crown');
  g.userData.chain = rig.nodes.get('chain');
  g.userData.rim = null;
  return g;
}

export { buildShielder, buildBoss, buildShielder as shielder, buildBoss as boss };
export const BUILDS = { shielder: buildShielder, boss: buildBoss };
