/* Odd: the four kinds that are not animals, goblins or clerks.

     mannequin  a store dummy that walked off the stand
     drone      a security camera with rotors
     spore      a mushroom with opinions
     charger    a courier with no brakes

   Same contract as every other build in this folder: +Z is forward, feet on
   y = 0 (hovering builds put the body up and the shadow on the floor), one
   `Rig` merge per (node, material), and the userData the game animates:

     mannequin  arms, legs, head
     drone      hover = true, ring  (game writes ring.rotation.z)
     spore      cap                (game pulses cap.scale; it is the cap node,
                                    a Group, so the spots and gills breathe
                                    with the dome instead of sliding off it)
     charger    arms, legs, head, fins (game writes fin.scale.z)

   Two notes that cost an afternoon each if ignored:

   - Mob.animate() *assigns* arms[i].rotation.x and legs[i].rotation.x every
     frame, so a pose baked into those nodes is thrown away on the first tick.
     Anything but a neutral limb has to live on a child node (mannequin's
     raised arm) or in rotation.z, which nothing touches.
   - The tint is a multiplier over a light neutral texture. c.skin for the
     mannequin is 0xe8e2d8; used raw, the model is white paper. Every plastic
     here is tinted down off that. */

import * as THREE from 'three';
import { creatureMat, glowMat, hotMat } from '../../render/creature.js';
import {
  Rig, box, sphere, blob, cyl, cone, torus, lathe, plate, tube,
  claw, limb, hand, foot, contactShadow,
  sculpt, muscle, fields, resample,
} from '../kit.js';

function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

/* Euler that turns a Y-up lathe so its -Y runs from a to b, for the pieces that
   are aimed rather than stacked: the neck, and anything else that leaves a body
   at an angle. */
function aim(a, b) {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  const e = new THREE.Euler().setFromQuaternion(q);
  return [e.x, e.y, e.z];
}

/* Kit `limb()` — a segment that swells at the muscle belly and pinches at both
   joints — laid between two points in the node's own space. Joint placement
   stays exact (a capsule at a midpoint is how a shin ends up floating) while
   the segment keeps real anatomy instead of being a tube of constant width. */
function bone(rig, node, mat, a, b, {
  rTop, rMid, rBot, belly = 0.34, seg = 10,
} = {}) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  const e = new THREE.Euler().setFromQuaternion(q);
  /* pinchTop below 0.53 keeps the kit's top profile monotonic: above it, the
     last two rings fold back on themselves and leave a collar standing proud
     of the joint ball, which is exactly the "fake limb" seam to avoid. */
  rig.part(node, limb({ len, rTop, rMid, rBot, belly, seg, pinchTop: 0.45 }), mat, {
    pos: [a[0], a[1], a[2]],
    rot: [e.x, e.y, e.z],
  });
}

/* ------------------------------------------------ the cast-plastic kit --
   What separates a designed object from a stacked primitive is what happens
   where two pieces meet. On a moulded shell that is a seam: two cast halves
   meeting on a flash line, a socket where a ball goes in, a channel where the
   mould was thick. Every seam here is therefore two things at once — a quiet
   hollow sculpted into the surface, and a hairline ridge of real geometry
   standing in it. The hollow alone reads as a scratch; the ridge alone reads
   as a wire glued on. Together they read as two halves pushed together. */

/* Points down one angular line of a lathe profile, so a seam can be walked
   across the surface instead of guessed at. */
function rind(profile, theta, { sx = 1, sz = 1, from = -Infinity, to = Infinity } = {}) {
  const ct = Math.cos(theta), st = Math.sin(theta);
  const out = [];
  for (const [r, y] of profile) {
    if (y < from || y > to) continue;
    out.push([ct * r * sx, y, st * r * sz]);
  }
  return out;
}

/* A hoop round the lathe axis with the part's own squash already in it:
   rig.part scales before it rotates, so a torus cannot be squashed once it has
   been stood up. */
function hoop(r, tubeR, sz = 1, seg = 5, tub = 30) {
  const g = torus(r, tubeR, seg, tub);
  g.rotateX(Math.PI / 2);
  if (sz !== 1) g.scale(1, 1, sz);
  return g;
}

/* Distance from a point to a polyline. A seam is a groove followed along a
   curve rather than a dent at one point: a groove that tracks the surface reads
   as a mould joint, and a sphere-shaped dent reads as damage. */
function polyDist(pts) {
  return (v) => {
    let best = Infinity;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
      const px = v.x - a[0], py = v.y - a[1], pz = v.z - a[2];
      const ll = ax * ax + ay * ay + az * az;
      let t = ll > 1e-12 ? (px * ax + py * ay + pz * az) / ll : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - ax * t, dy = py - ay * t, dz = pz - az * t;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  };
}

/* A groove along a polyline: negative amp cuts, positive builds. */
function groove(pts, rad, amp) {
  const d = polyDist(pts);
  return (v) => {
    const t = d(v) / rad;
    if (t >= 1) return 0;
    const f = 1 - t;
    return amp * f * f * (3 - 2 * f);
  };
}

/* The seam proper: a groove with a shallow lip pushed up either side of it.
   `off` is the direction across the seam, which is where the lips sit. */
function seamField(pts, rad, amp, { lip = 0, dl = 0.014, off = [1, 0, 0] } = {}) {
  const g = groove(pts, rad, amp);
  if (!lip) return g;
  const shift = (s) => pts.map((p) => [p[0] + off[0] * s, p[1] + off[1] * s, p[2] + off[2] * s]);
  const a = groove(shift(dl), rad * 0.85, lip);
  const b = groove(shift(-dl), rad * 0.85, lip);
  return (v) => g(v) + a(v) + b(v);
}

/* A cast plastic piece between two joints: one lathe, tapering the way a
   moulded limb tapers, with the mould's parting line left standing along both
   sides as a hairline ridge. The ridge is geometry rather than a sculpted
   groove because a 20-sided lathe has nothing between the vertices to dent. */
const _YDN = new THREE.Vector3(0, -1, 0);
function cast(rig, node, mat, seamMat, a, b, {
  rTop, rMid, rBot, belly = 0.42, seg = 18, seam = 0.0034,
} = {}) {
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = Math.max(0.02, dir.length());
  dir.normalize();
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(_YDN, dir));
  /* closed at both ends just inside the balls it hangs between, so the plastic
     grows out of the socket instead of butting against the joint */
  const p = [
    [0.0008, -len], [rBot * 0.60, -len + 0.004], [rBot, -len * 0.955],
    [rBot * 1.05, -len * 0.86], [rMid * 1.03, -len * 0.72], [rMid, -len * belly],
    [rMid * 1.01, -len * (belly - 0.14)], [rTop * 1.03, -len * 0.13],
    [rTop, -rTop * 0.28], [rTop * 0.58, rTop * 0.24], [0.0008, rTop * 0.5],
  ];
  rig.part(node, sculpt(lathe(resample(p, 0.018), seg), fields(
    // the parting line, dented shallow so the ridge sits in a hollow
    groove(rind(p, 0), 0.024, -0.0028),
    groove(rind(p, Math.PI), 0.024, -0.0028),
  )), mat, { pos: a, rot: [e.x, e.y, e.z] });
  if (seam > 0) {
    for (const th of [0, Math.PI]) {
      rig.part(node, tube(rind(p, th, { from: -len * 0.94, to: -rTop * 0.2 }), seam, 18, 4), seamMat,
        { pos: a, rot: [e.x, e.y, e.z] });
    }
  }
}

/* The mannequin's trunk, hips to collar, as one profile. Shop dummies are two
   fibreglass halves joined at the narrowest point, so the seam is the notch at
   y 1.074: the silhouette dips and the flash line stands in the dip. */
const MN_TORSO = [
  [0.0008, 0.842], [0.062, 0.851], [0.096, 0.879], [0.117, 0.918],
  [0.129, 0.958], [0.132, 0.998], [0.124, 1.038], [0.110, 1.060],
  [0.1045, 1.070], [0.1045, 1.078], [0.111, 1.094],
  [0.122, 1.125], [0.134, 1.168], [0.143, 1.212], [0.148, 1.258],
  [0.150, 1.306], [0.146, 1.352], [0.134, 1.394], [0.114, 1.428],
  [0.086, 1.448], [0.0008, 1.456],
];

/* A dummy's anatomy is all moulding and no muscle: a shallow spine channel with
   the mould's lip either side of it, collarbones, two flat chest plates, hip
   bosses where the leg sockets were spun in. */
const MN_TORSO_FIELDS = fields(
  seamField(rind(MN_TORSO, -Math.PI / 2, { from: 0.90, to: 1.445 }), 0.030, -0.015,
    { lip: 0.005, dl: 0.030, off: [1, 0, 0] }),
  muscle([0.082, 1.404, 0.055], [0.080, 0.024, 0.055], 0.010),    // collarbone
  muscle([-0.082, 1.404, 0.055], [0.080, 0.024, 0.055], 0.010),
  muscle([0, 1.392, 0.108], [0.030, 0.040, 0.040], -0.007),        // collar hollow
  muscle([0.132, 1.398, -0.004], [0.058, 0.062, 0.115], 0.011),    // shoulder boss
  muscle([-0.132, 1.398, -0.004], [0.058, 0.062, 0.115], 0.011),
  muscle([0.056, 1.300, 0.118], [0.058, 0.092, 0.048], 0.006),     // chest plate
  muscle([-0.056, 1.300, 0.118], [0.058, 0.092, 0.048], 0.006),
  muscle([0, 1.300, 0.132], [0.026, 0.090, 0.035], -0.006),        // sternum
  muscle([0, 1.160, 0.112], [0.072, 0.085, 0.045], -0.006),        // soft belly
  muscle([0.100, 0.928, 0.008], [0.070, 0.072, 0.105], 0.010),     // hip boss
  muscle([-0.100, 0.928, 0.008], [0.070, 0.072, 0.105], 0.010),
);

/* The skull, sculpted rather than stacked: a chin pushed forward out of the
   same surface as the jaw, cheeks taken back under the cheekbone, a brow ledge
   with the eye sockets hollowed under it. Field space is the blob's own, so
   these numbers are the sphere before the head node lifts it. */
const MN_SKULL_FIELDS = fields(
  muscle([0, -0.090, 0.062], [0.050, 0.048, 0.062], 0.030),    // chin
  muscle([0.076, -0.078, 0.040], [0.044, 0.040, 0.052], 0.012), // jaw corner
  muscle([-0.076, -0.078, 0.040], [0.044, 0.040, 0.052], 0.012),
  muscle([0, -0.118, 0.010], [0.082, 0.034, 0.070], 0.008),    // jaw underside
  muscle([0.084, 0.004, 0.070], [0.052, 0.050, 0.055], -0.006), // cheek hollow
  muscle([-0.084, 0.004, 0.070], [0.052, 0.050, 0.055], -0.006),
  muscle([0, 0.086, 0.100], [0.108, 0.023, 0.052], 0.009),     // brow ledge
  muscle([0.049, 0.010, 0.104], [0.030, 0.028, 0.034], -0.008), // eye socket
  muscle([-0.049, 0.010, 0.104], [0.030, 0.028, 0.034], -0.008),
  muscle([0, 0.052, 0.126], [0.024, 0.034, 0.030], -0.006),    // nose root
  muscle([0, 0.062, -0.098], [0.100, 0.090, 0.052], 0.007),    // back of the skull
);

/* ------------------------------------------------------------ mannequin */

/* A cast-plastic doll: tapered cast limbs, ten ball joints, and the hardware
   showing between them. At 2m a shop dummy is read almost entirely by its
   seams — the parting line down each side, the waist seam where the two halves
   were joined, the channel up the spine, the sockets a limb sits in — so every
   cast piece here is one lathe with those seams left on it. */
function buildMannequin(c) {
  const rig = new Rig();
  const shell = creatureMat('plastic', { color: mulHex(c.skin, 0.74), roughness: 0.38, metalness: 0.05 });
  const seamM = creatureMat('plastic', { color: mulHex(c.skin, 0.56), roughness: 0.44, metalness: 0.06 });
  const jointM = creatureMat('plastic', { color: mulHex(c.skin, 0.36), roughness: 0.52, metalness: 0.1 });
  const red = creatureMat('cloth', { color: c.cloth });
  const glow = glowMat(c.cloth, 0.85);

  /* ---- trunk: one cast shell, waist seam moulded into the profile ----- */
  /* One lathe, so the eye reads one plastic surface. What splits it into hips
     and chest is the seam: a notch in the profile with the flash line standing
     in it. A ball joint at the waist, which is what was here, is what a doll
     has, not what a two-part fibreglass mould leaves. */
  rig.part('root', sculpt(lathe(resample(MN_TORSO, 0.016), 26), MN_TORSO_FIELDS), shell,
    { scale: [1, 1, 0.84] });
  rig.part('root', hoop(0.1045, 0.0042, 0.84, 5, 30), seamM, { pos: [0, 1.074, 0] });
  for (const th of [0, Math.PI]) {
    rig.part('root', tube(rind(MN_TORSO, th, { from: 0.905, to: 1.437 }), 0.0032, 24, 4), seamM,
      { scale: [1, 1, 0.84] });
  }
  // the spine: the mould's two lips down the back, with the channel between them
  for (const dx of [0.031, -0.031]) {
    const pts = MN_TORSO.filter(([, y]) => y > 0.94 && y < 1.44)
      .map(([r, y]) => [dx, y, -Math.sqrt(Math.max(0, r * r - dx * dx))]);
    rig.part('root', tube(pts, 0.0032, 22, 4), seamM, { scale: [1, 1, 0.84] });
  }

  /* ---- neck socket: a cast collar, a thin neck, the head plugged in ---- */
  rig.part('root', hoop(0.064, 0.012, 0.92, 5, 20), jointM, { pos: [0, 1.450, 0] });
  rig.part('root', lathe(resample([[0.052, 1.442], [0.049, 1.472], [0.0455, 1.500], [0.0435, 1.514]], 0.010), 16), shell, {});
  for (const sgn of [1, -1]) {
    rig.part('root', sphere(0.073, 12, 9), jointM, { pos: [sgn * 0.152, 1.382, 0] });   // shoulder balls
    // the socket lip the ball sits in: a ring round the ball, open at the trunk
    rig.part('root', torus(0.082, 0.011, 4, 16), jointM, { pos: [sgn * 0.152, 1.382, 0], rot: [0, Math.PI / 2, 0] });
  }

  /* ---- one red display sash, the only soft thing on the model ---------- */
  rig.part('root', tube([[0.128, 1.4, 0.055], [0.085, 1.32, 0.135], [-0.01, 1.19, 0.152],
    [-0.108, 1.06, 0.115], [-0.142, 0.985, 0.03]], 0.028, 12, 6), red, {});
  rig.part('root', blob(0.045, { sx: 1.3, sy: 0.8, sz: 0.7 }), red, { pos: [-0.146, 0.975, 0.055], rot: [0, 0, 0.4] });
  rig.part('root', tube([[-0.16, 0.955, 0.05], [-0.175, 0.86, 0.045], [-0.168, 0.79, 0.02]], 0.021, 8, 6), red, {});

  /* ---- head: featureless, seamed, with a moulded smile ----------------- */
  /* The skull is cast in two halves as well: the mould line runs from the
     hairline over the crown and down the back, never across the face. */
  rig.node('head', 'root', { pos: [0, 1.552, 0.004] });
  const skull = blob(0.132, { sx: 0.93, sy: 1.07, sz: 1.0, w: 22, h: 14 });
  rig.part('head', sculpt(skull, MN_SKULL_FIELDS), shell, { pos: [0, 0.105, 0] });
  {
    // the crown seam, from the brow over the pole to the nape
    const pts = [];
    for (let i = 0; i <= 8; i++) {
      const t = 0.62 - (i / 8) * 1.95;
      pts.push([0, 0.105 + Math.cos(t) * 0.1412, Math.sin(t) * 0.132]);
    }
    rig.part('head', tube(pts, 0.0028, 22, 4), seamM, {});
  }

  // a nose, and the eye sockets sunk under the moulded brow
  rig.part('head', blob(0.023, { sx: 0.85, sy: 1.05, sz: 1.15 }), shell, { pos: [0, 0.074, 0.121] });
  // moulded smile line: darker plastic in a shallow groove, ends curled up
  rig.part('head', tube([[-0.058, 0.041, 0.1], [-0.032, 0.026, 0.115], [0, 0.021, 0.121],
    [0.032, 0.026, 0.115], [0.058, 0.041, 0.1]], 0.0055, 10, 5), jointM, {});
  // blank eyes: a recessed dark pit and two red points inside it
  for (const sgn of [1, -1]) {
    rig.part('head', blob(0.028, { sx: 1.0, sy: 0.86, sz: 0.34 }), jointM, { pos: [sgn * 0.049, 0.114, 0.106] });
    rig.part('head', sphere(0.0115, 8, 6), glow, { pos: [sgn * 0.049, 0.114, 0.115] });
  }

  /* ---- arms: shoulder ball, elbow ball, wrist ball, open hand ---------- */
  const arms = [];
  for (const side of [1, -1]) {
    const name = side > 0 ? 'armR' : 'armL';
    rig.node(name, 'root', { pos: [side * 0.152, 1.382, 0] });
    const g0 = rig.nodes.get(name);
    g0.rotation.z = side * 0.1;
    const raised = side > 0;
    let host = name;
    if (raised) {
      // the presenting arm. The game owns `name`.rotation.x, so the pose hangs
      // off a child, and the swing it does write moves the whole arm from the
      // shoulder instead of flattening it.
      rig.node(name + 'Pose', name, { rot: [-1.12, 0.28, side * 0.42] });
      host = name + 'Pose';
    }
    // cast plastic has no muscle belly, but it does taper into the joint:
    // wide at the shoulder socket, pinched where the elbow ball takes over
    cast(rig, host, shell, seamM, [0, 0, 0], [0, -0.245, 0.004],
      { rTop: 0.058, rMid: 0.048, rBot: 0.039, belly: 0.56, seg: 18 });
    rig.part(host, sphere(0.058, 12, 10), jointM, { pos: [0, -0.245, 0.004] });
    cast(rig, host, shell, seamM, [0, -0.245, 0.004], [0, -0.462, 0.028],
      { rTop: 0.046, rMid: 0.04, rBot: 0.031, belly: 0.5, seg: 16 });
    rig.part(host, sphere(0.047, 12, 10), jointM, { pos: [0, -0.462, 0.028] });
    // a display hand: five fingers, statically open, nothing in its grip
    hand(rig, host, shell, {
      pos: [0, -0.474, 0.03], rot: [Math.PI / 2 - 0.16, 0, 0], scale: 1.32,
      digits: 4, spread: raised ? 0.34 : 0.26, curl: raised ? 0.04 : 0.08,
      len: 0.056, r: 0.0106,
    });

    if (!raised) {
      /* Price tag on a plastic loop at the wrist. Red card, dark bars, the
         only piece of retail left on it. */
      const ty = 0.5, ca = Math.cos(ty), sa = Math.sin(ty);
      const cx = 0.085, cy = -0.575, cz = 0.05;
      rig.part(host, torus(0.032, 0.006, 4, 12), jointM, { pos: [0.028, -0.462, 0.028], rot: [Math.PI / 2, 0.5, 0] });
      rig.part(host, tube([[0.052, -0.462, 0.04], [0.075, -0.51, 0.048], [cx, cy + 0.045, cz]], 0.004, 6, 4), jointM, {});
      rig.part(host, plate(0.062, 0.095, 0.006, 0.008, 0.003), red, { pos: [cx, cy, cz], rot: [0, ty, 0.12] });
      for (let i = 0; i < 5; i++) {
        const off = (i - 2) * 0.0115;
        rig.part(host, box(0.005, 0.026, 0.004), jointM, {
          pos: [cx + ca * off + sa * 0.006, cy + 0.004, cz - sa * off + ca * 0.006],
          rot: [0, ty, 0.12],
        });
      }
    }
    arms.push(g0);
  }
  arms.reverse();

  /* ---- legs: hip, knee and ankle balls on a straight shank ------------- */
  const legs = [];
  for (const side of [1, -1]) {
    const name = side > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [side * 0.098, 0.95, 0] });
    const g0 = rig.nodes.get(name);
    g0.rotation.z = side * -0.015;
    rig.part(name, sphere(0.076, 12, 10), jointM, { pos: [0, 0, 0] });
    // thigh: full at the hip, tapering into the knee ball
    cast(rig, name, shell, seamM, [0, 0, 0], [0, -0.32, 0.006],
      { rTop: 0.058, rMid: 0.064, rBot: 0.048, belly: 0.54, seg: 20 });
    rig.part(name, sphere(0.074, 12, 10), jointM, { pos: [0, -0.32, 0.006] });
    // shank: a slim calf that tapers to a narrow ankle
    cast(rig, name, shell, seamM, [0, -0.32, 0.006], [0, -0.735, 0.014],
      { rTop: 0.044, rMid: 0.056, rBot: 0.034, belly: 0.36, seg: 18 });
    rig.part(name, sphere(0.047, 12, 10), jointM, { pos: [0, -0.735, 0.014] });
    // ankle bone into the foot, so the shank does not end in mid-air
    cast(rig, name, shell, seamM, [0, -0.735, 0.014], [0, -0.885, 0.038],
      { rTop: 0.029, rMid: 0.033, rBot: 0.044, belly: 0.6, seg: 14, seam: 0.0028 });
    // the shoe last: one moulded form with a toe box, then a flat sole plate
    // that stands proud all round and a heel block under the back of it
    rig.part(name, blob(0.05, { sx: 0.94, sy: 0.56, sz: 2.2, w: 16, h: 10 }), shell,
      { pos: [0, -0.898, 0.045], rot: [-0.04, 0, 0] });
    rig.part(name, blob(0.042, { sx: 1.0, sy: 0.52, sz: 1.0 }), shell, { pos: [0, -0.904, 0.126] });
    rig.part(name, plate(0.096, 0.238, 0.012, 0.03, 0.004), shell,
      { pos: [0, -0.9405, 0.048], rot: [-Math.PI / 2, 0, 0] });
    rig.part(name, box(0.06, 0.03, 0.046), shell, { pos: [0, -0.933, -0.044] });
    legs.push(g0);
  }
  legs.reverse();

  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(0.46, 0.5));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.rim = null;
  return g;
}

/* ---------------------------------------------------------------- drone */

/* The chassis silhouette, in barrel space: y runs along the drone's +Z once the
   lathe is stood on its side. The three castings below are cut out of it, so
   the panel gaps follow the body's own curve instead of being three tubes. */
const DR_BODY = [
  [0.0008, -0.240], [0.072, -0.238], [0.122, -0.228], [0.156, -0.212],
  [0.179, -0.192], [0.191, -0.168], [0.196, -0.128], [0.197, -0.086],
  [0.196, -0.020], [0.198, 0.032], [0.199, 0.092], [0.198, 0.142],
  [0.194, 0.182], [0.186, 0.214], [0.168, 0.242], [0.135, 0.259],
  [0.080, 0.269], [0.0008, 0.273],
];

/* One chassis casting: the body silhouette cut to a z span, closed at both ends
   with a bevelled edge. The bevel is the whole point — two panels butted flat
   is a seam drawn on, a bevel either side of a gap is a shadow line. */
function casting(profile, z0, z1, { bevel = 0.013, drop = 0.013, seg = 26 } = {}) {
  const rAt = (y) => {
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1], [r1, y1] = profile[i];
      if (y >= y0 && y <= y1) {
        const t = y1 === y0 ? 0 : (y - y0) / (y1 - y0);
        return r0 + (r1 - r0) * t;
      }
    }
    return profile[profile.length - 1][0];
  };
  const pts = [[0.0008, z0], [rAt(z0) - drop, z0], [rAt(z0 + bevel), z0 + bevel]];
  for (const p of profile) if (p[1] > z0 + bevel + 1e-6 && p[1] < z1 - bevel - 1e-6) pts.push(p);
  pts.push([rAt(z1 - bevel), z1 - bevel], [rAt(z1) - drop, z1], [0.0008, z1]);
  return lathe(resample(pts, 0.02), seg);
}

/* A hovering camera with attitude. Body at 1.5, everything else arranged round
   it: a ring that lives in its own node (the game spins it), four rotor pods,
   and a lit underside so it reads as flying rather than parked on a shelf.

   Industrial rather than organic, which is all in the joins: the chassis is
   three separate castings with a real gap and a shadowed core between them,
   each with a bevelled edge and a ring of bolts where it was bolted to the
   next. A panel with a line drawn on it reads as a prop; a panel with a gap
   behind it reads as something that was assembled. */
function buildDrone(c) {
  const rig = new Rig();
  const shell = creatureMat('steel', { color: mulHex(c.skin, 1.3), roughness: 0.42, metalness: 0.55 });
  const shellLo = creatureMat('steel', { color: mulHex(c.skin, 0.46), roughness: 0.52, metalness: 0.6 });
  const core = creatureMat('steel', { color: 0x14181c, roughness: 0.7, metalness: 0.45 });
  const hazard = creatureMat('plastic', { color: 0xe0a81e, roughness: 0.45 });
  const glass = creatureMat('plastic', { color: 0x0d1216, roughness: 0.12, metalness: 0.3 });
  const cyan = glowMat(c.cloth, 1.15);
  const hot = hotMat(c.cloth, { emissive: c.cloth, intensity: 1.5, metalness: 0.3, roughness: 0.35 });
  const BODY = { pos: [0, 1.5, 0], rot: [Math.PI / 2, 0, 0] };

  /* ---- chassis: three castings, a dark core, and the bolts between ---- */
  // the core is what the gaps show: a smaller drum the panels are bolted round
  rig.part('root', cyl(0.156, 0.152, 0.17, 22), core, { pos: [0, 1.5, 0.008], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', casting(DR_BODY, -0.240, -0.050), shell, BODY);   // rear can
  rig.part('root', casting(DR_BODY, -0.038, 0.062), shell, BODY);   // middle housing
  rig.part('root', casting(DR_BODY, 0.076, 0.273), shell, BODY);    // front cowl
  // bolt rings either side of each gap, sunk in the panel face
  for (const z of [0.070, -0.044]) {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.3;
      rig.part('root', sphere(0.011, 6, 5), shellLo,
        { pos: [Math.cos(a) * 0.194, 1.5 + Math.sin(a) * 0.194, z] });
    }
  }

  /* ---- vented fins: a louvred stack off the back of the middle casting -- */
  for (const sgn of [1, -1]) {
    const bx = sgn * 0.088, by = 1.652, bz = -0.108;
    // the post the louvres hang on, and the boot it seats in
    rig.part('root', box(0.020, 0.115, 0.030), shellLo, { pos: [bx, by + 0.040, bz], rot: [0.30, 0, sgn * 0.12] });
    rig.part('root', box(0.030, 0.028, 0.070), shellLo, { pos: [bx, by - 0.012, bz + 0.004], rot: [0.30, 0, sgn * 0.12] });
    for (let i = 0; i < 4; i++) {
      // slats with real air between them: a fin that is one plate cannot vent
      rig.part('root', box(0.013, 0.026, 0.108), shell,
        { pos: [bx + sgn * 0.012, by + 0.016 + i * 0.032, bz - 0.004], rot: [0.62, 0, sgn * 0.12] });
    }
  }

  /* ---- dorsal service hatch: a panel with a rim, not a plate on a plate -- */
  rig.part('root', plate(0.150, 0.230, 0.012, 0.024, 0.005), shellLo, { pos: [0, 1.688, -0.055], rot: [-Math.PI / 2, 0, 0] });
  rig.part('root', plate(0.124, 0.200, 0.020, 0.018, 0.007), shell, { pos: [0, 1.694, -0.055], rot: [-Math.PI / 2, 0, 0] });
  // the grille sunk into the middle casting, sunk slots in a raised housing
  rig.part('root', plate(0.115, 0.098, 0.018, 0.010, 0.005), shellLo, { pos: [0, 1.694, 0.012], rot: [-Math.PI / 2, 0, 0] });
  for (let i = 0; i < 5; i++) {
    rig.part('root', box(0.086, 0.007, 0.009), core, { pos: [0, 1.699, -0.014 + i * 0.013] });
  }

  /* ---- warning band round the barrel, and chevrons on the cowl --------- */
  rig.part('root', hoop(0.199, 0.013, 1, 5, 26), hazard, { pos: [0, 1.5, -0.09] });
  for (let i = 0; i < 3; i++) {
    rig.part('root', box(0.052, 0.010, 0.026), hazard, { pos: [0, 1.691, 0.132 + i * 0.030], rot: [0, i % 2 ? 0.42 : -0.42, 0] });
  }

  /* ---- sensor bezel: a barrel standing proud of the cowl, glass inside -- */
  /* The bezel is the face, so it is built as a stepped drum that stands off the
     shell: cowl → step → proud rim → recessed glass → iris → catchlight. A
     lens flush with the shell is a sticker; this one has a barrel to look down. */
  rig.part('root', cyl(0.130, 0.136, 0.030, 22), shellLo, { pos: [0, 1.5, 0.278], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', cyl(0.126, 0.130, 0.042, 22), shell, { pos: [0, 1.5, 0.300], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', hoop(0.132, 0.016, 1, 6, 24), shell, { pos: [0, 1.5, 0.318] });
  rig.part('root', cyl(0.114, 0.120, 0.012, 22), shellLo, { pos: [0, 1.5, 0.320], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', cyl(0.097, 0.097, 0.008, 20), glass, { pos: [0, 1.5, 0.322], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', sphere(0.046, 14, 10), cyan, { pos: [0, 1.5, 0.326], scale: [1, 1, 0.3] });
  rig.part('root', sphere(0.022, 10, 8), hot, { pos: [0, 1.5, 0.330], scale: [1, 1, 0.45] });
  rig.part('root', sphere(0.010, 8, 6), glowMat(0xffffff, 1.6), { pos: [-0.020, 1.518, 0.332] });

  /* ---- stern: the rear casting's exhaust grille and its rim ----------- */
  rig.part('root', cyl(0.079, 0.086, 0.022, 18), shellLo, { pos: [0, 1.5, -0.246], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', hoop(0.083, 0.010, 1, 4, 18), shell, { pos: [0, 1.5, -0.253] });
  for (let i = 0; i < 4; i++) {
    rig.part('root', box(0.098, 0.012, 0.012), core, { pos: [0, 1.5 - 0.030 + i * 0.020, -0.258] });
  }

  /* ---- four rotor pods: a tapered strut, a motor can, a spinning disc --- */
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * (Math.PI / 2);
    const cx = Math.cos(a), cz = Math.sin(a);
    const root = [cx * 0.14, 1.52, cz * 0.14 + 0.01];
    const pod = [cx * 0.4, 1.575, cz * 0.4 + 0.01];
    // a boom, not a rod: thick where it leaves the shell, thin at the motor,
    // with a swaged collar halfway along it
    cast(rig, 'root', shell, shellLo, root, pod,
      { rTop: 0.042, rMid: 0.03, rBot: 0.022, belly: 0.45, seg: 12, seam: 0.0022 });
    rig.part('root', torus(0.027, 0.008, 4, 10), shellLo, {
      pos: [cx * 0.27, 1.549, cz * 0.27 + 0.01], rot: [Math.PI / 2, -a, 0],
    });
    // motor can: a stepped housing with a cap and cooling ribs
    rig.part('root', cyl(0.05, 0.058, 0.062, 12), shellLo, { pos: [pod[0], pod[1] + 0.006, pod[2]] });
    rig.part('root', cyl(0.056, 0.056, 0.012, 12), shell, { pos: [pod[0], pod[1] + 0.041, pod[2]] });
    for (let k = 0; k < 3; k++) {
      rig.part('root', torus(0.054, 0.005, 3, 12), shell, {
        pos: [pod[0], pod[1] - 0.016 + k * 0.016, pod[2]], rot: [Math.PI / 2, 0, 0],
      });
    }
    // the disc is a plate, not a sphere: at 12m it is the outline that reads
    rig.part('root', cyl(0.115, 0.115, 0.008, 16), shellLo, { pos: [pod[0], pod[1] + 0.062, pod[2]] });
    rig.part('root', torus(0.112, 0.009, 4, 16), shell, { pos: [pod[0], pod[1] + 0.062, pod[2]], rot: [Math.PI / 2, 0, 0] });
    rig.part('root', cyl(0.024, 0.024, 0.012, 8), cyan, { pos: [pod[0], pod[1] + 0.068, pod[2]] });
  }

  /* ---- antenna with a running light ----------------------------------- */
  rig.part('root', tube([[0.07, 1.6, -0.08], [0.1, 1.72, -0.14], [0.115, 1.85, -0.19]], 0.007, 8, 5), shellLo, {});
  rig.part('root', sphere(0.022, 10, 8), glowMat(0xff2e2e, 1.3), { pos: [0.115, 1.86, -0.195] });

  /* ---- underside: three vents and the light that keeps it up ---------- */
  rig.part('root', blob(0.15, { sx: 1.0, sy: 0.2, sz: 1.0 }), cyan, { pos: [0, 1.352, 0.0] });
  rig.part('root', cyl(0.17, 0.17, 0.006, 18), hot, { pos: [0, 1.338, 0.0] });
  for (let i = 0; i < 3; i++) {
    const a = i * (Math.PI * 2 / 3) + 0.6;
    const px = Math.cos(a) * 0.1, pz = Math.sin(a) * 0.1;
    // a nozzle with a lip, so the thruster is a duct and not a cone
    rig.part('root', cyl(0.034, 0.052, 0.085, 10), shellLo, { pos: [px, 1.385, pz] });
    rig.part('root', hoop(0.036, 0.008, 1, 4, 12), shell, { pos: [px, 1.344, pz] });
    rig.part('root', cyl(0.030, 0.030, 0.012, 10), hot, { pos: [px, 1.358, pz] });
  }
  rig.part('root', cyl(0.026, 0.026, 0.02, 10), cyan, { pos: [0.1, 1.63, 0.06], rot: [Math.PI / 2, 0, 0] });

  /* ---- the ring: its own node, because the game spins it -------------- */
  rig.node('ring', 'root', { pos: [0, 1.405, 0.01] });
  rig.part('ring', torus(0.335, 0.024, 6, 30), shell, { rot: [Math.PI / 2, 0, 0] });
  rig.part('ring', torus(0.335, 0.011, 4, 30), shellLo, { pos: [0, 0.026, 0], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 6; i++) {
    // the studs are what makes the spin visible: a bare torus looks static
    const a = i * (Math.PI / 3);
    const px = Math.cos(a) * 0.335, pz = Math.sin(a) * 0.335;
    rig.part('ring', box(0.045, 0.052, 0.045), shellLo, { pos: [px, 0, pz], rot: [0, -a, 0] });
    rig.part('ring', box(0.022, 0.018, 0.022), i % 2 ? cyan : hot, { pos: [px, 0.038, pz] });
  }

  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(0.6, 0.34));
  g.userData.ring = rig.nodes.get('ring');
  g.userData.hover = true;
  g.userData.rim = null;
  return g;
}

/* ---------------------------------------------------------------- spore */

/* An organic fold: a ring crease whose height wanders round the body, so it
   reads as a fold of soft tissue instead of a machined groove. Two waves, so
   no fold is a circle and no two meet at the same place. */
function fold(y, w, amp, { wob = 0.012, k = 3, phase = 0 } = {}) {
  return (v) => {
    const a = Math.atan2(v.z, v.x);
    const yy = y + wob * (Math.sin(a * k + phase) * 0.65 + Math.sin(a * (k + 3) - phase) * 0.35);
    const t = Math.abs(v.y - yy) / w;
    if (t >= 1) return 0;
    const f = 1 - t;
    return amp * f * f * (3 - 2 * f);
  };
}

/* An uneven rim: a lathe's edge lifted, dropped and swollen round its own axis.
   Mushrooms are not turned on a lathe, and a brim that is a perfect circle is
   the single clearest tell that a model is a revolve. Runs on the geometry
   rather than as a sculpt field because the rim wants to move in Y, and sculpt
   only ever pushes along the normal. */
function waveRim(geo, { amp = 0.020, drop = 0.012, k = 5, from = 0.16, phase = 0 } = {}) {
  const pos = geo.attributes.position;
  let rmax = 0;
  for (let i = 0; i < pos.count; i++) rmax = Math.max(rmax, Math.hypot(pos.getX(i), pos.getZ(i)));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;
    const t = Math.max(0, Math.min(1, (r - from) / (rmax - from)));
    const a = Math.atan2(z, x);
    const wv = Math.sin(a * k + phase) * 0.62 + Math.sin(a * (k + 2) + phase + 1.1) * 0.38;
    const s = t * t * (3 - 2 * t) * wv;
    pos.setY(i, y + amp * s);
    const f = 1 + drop * s;
    pos.setX(i, x * f);
    pos.setZ(i, z * f);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/* The stalk, foot to neck, as one profile: a bulb at the floor, the waist above
   it, the sac swelling through the middle, then a flare into the cap and a
   pinch where the brim grips it. */
const SP_STALK = [
  [0.0008, 0.004], [0.098, 0.010], [0.152, 0.032], [0.188, 0.062],
  [0.204, 0.100], [0.198, 0.140], [0.174, 0.174], [0.146, 0.208],
  [0.126, 0.246], [0.122, 0.284], [0.130, 0.326], [0.140, 0.372],
  [0.143, 0.412], [0.137, 0.452], [0.122, 0.496], [0.108, 0.540],
  [0.100, 0.584], [0.099, 0.626], [0.104, 0.668], [0.112, 0.706],
  [0.114, 0.740], [0.108, 0.774], [0.092, 0.800], [0.072, 0.822],
  [0.058, 0.856], [0.048, 0.892], [0.038, 0.918], [0.0008, 0.940],
];

/* Soft tissue: the bulb is creased where it pushes out of the floor, the sac
   carries the bulges of something under pressure, and the stalk between them
   is slack. */
const SP_STALK_FIELDS = fields(
  fold(0.062, 0.022, 0.015, { k: 4, phase: 0.4 }),
  fold(0.104, 0.019, -0.013, { k: 3, phase: 1.9 }),
  fold(0.152, 0.018, 0.012, { k: 5, phase: 3.1 }),
  fold(0.196, 0.016, -0.011, { k: 4, phase: 0.8 }),
  fold(0.248, 0.014, 0.008, { k: 3, phase: 2.4 }),
  // surface tension: the sac is not round, it is three swellings stretched
  muscle([0.070, 0.372, 0.098], [0.075, 0.090, 0.075], 0.021),
  muscle([-0.086, 0.336, -0.062], [0.070, 0.085, 0.070], 0.018),
  muscle([-0.020, 0.428, -0.120], [0.072, 0.080, 0.062], 0.016),
  muscle([0.040, 0.300, -0.115], [0.072, 0.070, 0.058], 0.014),
  // and a hollow where the sac eases back into the stalk
  muscle([0.010, 0.520, 0.098], [0.070, 0.055, 0.052], -0.008),
  // the stalk's own wrinkles, running up it
  muscle([0.030, 0.560, 0.086], [0.026, 0.070, 0.026], -0.006),
  muscle([-0.052, 0.610, -0.062], [0.028, 0.060, 0.028], -0.005),
);

/* The cap: one lathe for the whole dome and its rolled brim. The underside is a
   second lathe that rises to the middle, so the gills hang in the open and read
   as fins from below rather than being buried in a floor. */
const SP_CAP = [
  [0.286, -0.008], [0.298, 0.014], [0.298, 0.046], [0.290, 0.086], [0.272, 0.132],
  [0.242, 0.176], [0.200, 0.216], [0.146, 0.252], [0.076, 0.280], [0.0008, 0.292],
];
const SP_GILLS = [[0.292, -0.021], [0.250, 0.010], [0.190, 0.042], [0.120, 0.068], [0.0008, 0.082]];

/* Height of the gill bowl at a radius, so the radial ridges sit on it instead
   of floating under it or drowning in it. */
function gillY(r) {
  for (let i = 1; i < SP_GILLS.length; i++) {
    const [r1, y1] = SP_GILLS[i - 1], [r0, y0] = SP_GILLS[i];
    if (r <= r1 && r >= r0) {
      const t = r1 === r0 ? 0 : (r - r0) / (r1 - r0);
      return y1 + (y0 - y1) * t;
    }
  }
  return SP_GILLS[SP_GILLS.length - 1][1];
}

/* A stalk with a face, a cap with gills you can see from underneath, and spores
   on strings. The cap is its own node: the game pulses its scale, so anything
   that must not breathe with it lives on the root instead. */
function buildSpore(c) {
  const rig = new Rig();
  const stalk = creatureMat('hide', { color: mulHex(c.skin, 1.15), roughness: 0.88, subsurface: { strength: 0.75, color: 0xd8c07a, thickness: 0.6 } });
  const stalkLo = creatureMat('hide', { color: mulHex(c.skin, 0.55), roughness: 0.95 });
  const capM = creatureMat('hide', { color: mulHex(c.skin, 0.74), roughness: 0.6, subsurface: { strength: 0.6, color: 0xc8a06a, thickness: 0.45 } });
  const fleshM = creatureMat('bone', { color: 0xa89c7c, roughness: 0.74, subsurface: { strength: 0.6, color: 0xd8a878, thickness: 0.5 } });
  const gillM = creatureMat('hide', { color: 0x3a3226, roughness: 0.92 });
  const dark = creatureMat('hide', { color: 0x10140a, roughness: 0.95 });
  const glow = glowMat(c.cloth, 1.1);

  /* ---- base and stalk in ONE surface ---------------------------------- */
  /* The foot, the bulb, the waist and the sac used to be a blob, another blob
     and a limb, and every place they crossed was a line the eye reads as
     stacked parts. One lathe, then the folds and the swellings pushed into it:
     the creases are shallow, the swellings are wide, and the silhouette carries
     the bulge. */
  rig.part('root', sculpt(lathe(resample(SP_STALK, 0.013), 26), SP_STALK_FIELDS), stalk, {});
  // root tendrils: tapered, thick where they leave the bulb and running to a
  // point on the floor, each with a claw at the tip
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const cx = Math.cos(a), cz = Math.sin(a);
    bone(rig, 'root', stalkLo, [cx * 0.15, 0.120, cz * 0.15], [cx * 0.33, 0.03, cz * 0.33],
      { rTop: 0.040, rMid: 0.026, rBot: 0.009, belly: 0.45, seg: 8 });
    rig.part('root', claw(0.016, 0.05, 0.2, 5), stalkLo, { pos: [cx * 0.33, 0.032, cz * 0.33], rot: [0, -a, 0.95] });
  }
  // fibres: kept off the front, where they would read as bars over the face
  for (let i = 0; i < 8; i++) {
    const a = 1.9 + (i / 8) * Math.PI * 1.85;
    const cx = Math.cos(a), cz = Math.sin(a);
    const yy = 0.34 + (i % 3) * 0.1;
    const rr = 0.128 - Math.abs(yy - 0.40) * 0.10;
    rig.part('root', cyl(0.0055, 0.0022, 0.16 + (i % 2) * 0.07, 4), stalkLo, {
      pos: [cx * rr, yy, cz * rr], rot: [Math.sin(a) * 0.05, 0, -Math.cos(a) * 0.05],
    });
  }
  // one shelf fungus clinging to the stalk, so the profile is not a clean cone
  rig.part('root', lathe([[0.078, 0], [0.072, 0.012], [0.046, 0.028], [0.0008, 0.034]], 12), stalkLo,
    { pos: [-0.09, 0.47, -0.03], rot: [0.12, 0.4, 1.25], scale: [1, 1, 0.72] });

  /* ---- the face, tucked under the brim where the cap shades it -------- */
  rig.part('root', blob(0.078, { sx: 1.16, sy: 1.0, sz: 0.6 }), fleshM, { pos: [0, 0.704, 0.062] });
  for (const sgn of [1, -1]) {
    rig.part('root', blob(0.052, { sx: 1.05, sy: 0.95, sz: 0.6 }), dark, { pos: [sgn * 0.052, 0.727, 0.1] });
    rig.part('root', sphere(0.03, 10, 8), dark, { pos: [sgn * 0.052, 0.727, 0.116] });
    rig.part('root', sphere(0.022, 10, 8), glow, { pos: [sgn * 0.054, 0.725, 0.13] });
    // hooded brow over each eye: the eye sits in a shadow, not on a ball
    rig.part('root', blob(0.05, { sx: 1.25, sy: 0.34, sz: 0.62 }), stalk, { pos: [sgn * 0.054, 0.772, 0.108], rot: [0.12, 0, sgn * -0.3] });
  }
  rig.part('root', blob(0.026, { sx: 1.5, sy: 0.85, sz: 0.5 }), dark, { pos: [0, 0.653, 0.122] });
  rig.part('root', blob(0.042, { sx: 1.3, sy: 0.7, sz: 0.55 }), stalkLo, { pos: [0, 0.63, 0.102] });
  for (const sgn of [1, -1]) {
    rig.part('root', cone(0.007, 0.016, 4), fleshM, { pos: [sgn * 0.014, 0.645, 0.13], rot: [2.9, 0, 0] });
  }

  /* ---- spores on strings, dangling off the back of the brim ----------- */
  for (let i = 0; i < 5; i++) {
    const a = 4.15 + i * 0.36;
    const cx = Math.cos(a), cz = Math.sin(a);
    const r = 0.235;
    rig.part('root', cyl(0.005, 0.003, 0.19, 4), stalkLo, { pos: [cx * r, 0.77, cz * r] });
    rig.part('root', torus(0.026, 0.008, 4, 10), stalkLo, { pos: [cx * r, 0.688, cz * r], rot: [Math.PI / 2, 0, 0] });
    rig.part('root', blob(0.03, { sx: 1, sy: 1.2, sz: 1 }), glow, { pos: [cx * r, 0.662, cz * r] });
  }

  /* ---- the cap: an uneven brim, gills in the open, luminous spots ------ */
  rig.node('cap', 'root', { pos: [0, 0.855, 0] });
  rig.part('cap', waveRim(sculpt(lathe(resample(SP_CAP, 0.020), 26), fields(
    // the dome is flesh, not a hemisphere: three wide swellings and a crease
    muscle([0.120, 0.180, 0.120], [0.150, 0.130, 0.150], 0.008),
    muscle([-0.150, 0.130, -0.060], [0.140, 0.120, 0.140], 0.007),
    muscle([0.020, 0.240, -0.040], [0.170, 0.090, 0.170], 0.006),
  ))), capM, {});
  // the underside: a bowl that rises to the middle, waved with the same edge
  rig.part('cap', waveRim(lathe(SP_GILLS, 26), { amp: 0.020, drop: 0.012, k: 5, from: 0.16 }), gillM, {});
  /* Radial gill ridges: each one follows the bowl's own slope from the stem to
     the brim, so the gills are ribs of the underside rather than fins stuck to
     a floor. Their lengths are uneven on purpose. */
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + 0.06;
    const cx = Math.cos(a), cz = Math.sin(a);
    const ro = 0.268 - ((i * 7) % 5) * 0.008;
    const pts = [];
    for (const rr of [0.062, 0.130, 0.200, ro]) pts.push([cx * rr, gillY(rr) - 0.005, cz * rr]);
    rig.part('cap', tube(pts, 0.0072, 5, 3), fleshM, {});
  }
  // spots: sunk into the dome, so they read as luminous flesh, not stickers
  for (let i = 0; i < 12; i++) {
    const a = i * 2.399;
    const f = 0.16 + (i % 6) * 0.055;
    const k = Math.min(SP_CAP.length - 2, Math.round(f * (SP_CAP.length - 1)));
    const rr = SP_CAP[k][0] * 0.95, ry = SP_CAP[k][1];
    const r = 0.019 + (i % 3) * 0.007;
    rig.part('cap', sphere(r, 10, 8), glow, { pos: [Math.cos(a) * rr, ry, Math.sin(a) * rr], scale: [1, 0.55, 1] });
  }

  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(0.44, 0.5));
  g.userData.cap = rig.nodes.get('cap');
  g.userData.rim = null;
  return g;
}

/* -------------------------------------------------------------- charger */

/* The courier's trunk, crotch to neck, as one profile: the haunch at the back,
   the gut, the chest, and then the shoulder hump it carries its whole weight
   on. One lathe, so the belly and the chest are the same hide — the four blobs
   that were here each left an intersection line across the ribs. */
const CH_TRUNK = [
  [0.0008, 0.792], [0.076, 0.798], [0.118, 0.822], [0.141, 0.856],
  [0.152, 0.898], [0.157, 0.944], [0.151, 0.986], [0.142, 1.020],
  [0.146, 1.056], [0.152, 1.096], [0.154, 1.140], [0.148, 1.182],
  [0.136, 1.218], [0.118, 1.250], [0.094, 1.276], [0.072, 1.300],
  [0.0008, 1.316],
];

/* A runner's anatomy, all of it under the skin: haunch masses, the scapula
   plates the forelegs pull on, a ribcage that is four separate ridges, and a
   spine that stands up out of the back. The ribs are three ridges per side per
   rib — flank, front and back — because one ellipsoid per rib only ever dents
   the flank it happens to be centred on, and a ribcage that does not wrap the
   barrel is not a ribcage. */
const CH_RIBS = [1.030, 1.074, 1.118, 1.160].flatMap((y) => [
  muscle([0.126, y, 0.020], [0.038, 0.012, 0.075], 0.014),   // flank
  muscle([-0.126, y, 0.020], [0.038, 0.012, 0.075], 0.014),
  muscle([0.096, y, 0.098], [0.040, 0.012, 0.060], 0.013),   // front
  muscle([-0.096, y, 0.098], [0.040, 0.012, 0.060], 0.013),
  muscle([0.104, y, -0.078], [0.038, 0.012, 0.055], 0.012),  // back
  muscle([-0.104, y, -0.078], [0.038, 0.012, 0.055], 0.012),
]);
const CH_TRUNK_FIELDS = fields(
  muscle([0.105, 0.895, -0.020], [0.085, 0.105, 0.115], 0.026),    // haunch
  muscle([-0.105, 0.895, -0.020], [0.085, 0.105, 0.115], 0.026),
  muscle([0.112, 0.856, 0.055], [0.080, 0.090, 0.100], 0.014),     // thigh root
  muscle([-0.112, 0.856, 0.055], [0.080, 0.090, 0.100], 0.014),
  muscle([0.122, 1.196, -0.045], [0.048, 0.075, 0.090], 0.014),    // scapula
  muscle([-0.122, 1.196, -0.045], [0.048, 0.075, 0.090], 0.014),
  muscle([0.086, 1.240, 0.060], [0.060, 0.055, 0.075], 0.012),     // hump shoulders
  muscle([-0.086, 1.240, 0.060], [0.060, 0.055, 0.075], 0.012),
  ...CH_RIBS,
  muscle([0, 1.100, -0.146], [0.024, 0.150, 0.052], 0.017),        // spine
  muscle([0, 1.030, 0.138], [0.100, 0.078, 0.060], -0.011),        // belly hollow
  muscle([0, 0.958, 0.142], [0.100, 0.048, 0.050], 0.008),         // gut
  muscle([0, 1.155, 0.140], [0.028, 0.058, 0.045], -0.007),        // sternum
  muscle([0, 0.860, -0.130], [0.060, 0.060, 0.055], -0.008),       // tail root gutter
);

/* The neck: its own lathe, because it has to leave the hump at an angle and no
   amount of sculpting turns a vertical revolve into a neck aimed at a skull.
   y = 0 is the root in the hump; it runs to -0.345 in the skull. */
const CH_NECK = [
  [0.0008, 0.030], [0.082, 0.018], [0.079, -0.030], [0.072, -0.090],
  [0.064, -0.150], [0.058, -0.210], [0.057, -0.262], [0.065, -0.302],
  [0.070, -0.328], [0.0008, -0.345],
];
const CH_NECK_FIELDS = fields(
  muscle([0, -0.055, -0.050], [0.055, 0.100, 0.035], 0.011),  // nape
  muscle([0, -0.150, 0.050], [0.045, 0.120, 0.030], -0.006),  // throat hollow
  fold(-0.100, 0.016, 0.005, { k: 3, phase: 0.5 }),
  fold(-0.190, 0.014, -0.004, { k: 4, phase: 2.2 }),
  fold(-0.265, 0.012, 0.004, { k: 3, phase: 4.0 }),
);

/* The skull, sculpted: brow over the eye, cheek taken in under it, a jaw hinge
   knot, and the occiput the neck plugs into. Field space is the skull's own. */
const CH_SKULL_FIELDS = fields(
  muscle([0, 0.048, 0.075], [0.078, 0.020, 0.045], 0.010),      // brow
  muscle([0.058, -0.018, 0.062], [0.036, 0.040, 0.048], -0.006), // cheek hollow
  muscle([-0.058, -0.018, 0.062], [0.036, 0.040, 0.048], -0.006),
  muscle([0.070, -0.050, -0.018], [0.030, 0.030, 0.040], 0.009), // jaw hinge
  muscle([-0.070, -0.050, -0.018], [0.030, 0.030, 0.040], 0.009),
  muscle([0, -0.048, -0.098], [0.052, 0.052, 0.040], 0.007),    // occiput
  muscle([0, 0.030, -0.096], [0.048, 0.060, 0.040], 0.006),     // back of the skull
);

/* Courier, hunched, no brakes. A racing build: hips high, spine arched to a
   shoulder hump, neck thrown forward so the head leads, tail out behind as a
   counterweight, and two jet fins rising off the back.

   The game writes fin.scale.z from 0.6 to 1.6 on the lunge, so each fin is its
   own node turned to face backwards: its own +Z is behind the creature and
   scaling stretches the plate out the back. Everything on the fin node scales
   with it.

   Every limb here is drawn with limb() between two named points, so joints
   land where the skeleton says and nothing floats. */
function buildCharger(c) {
  const rig = new Rig();
  const hide = creatureMat('hide', { color: mulHex(c.skin, 0.9), roughness: 0.88, subsurface: { strength: 0.6, color: mulHex(c.skin, 1.4), thickness: 0.38 } });
  const hideLo = creatureMat('hide', { color: mulHex(c.skin, 0.46), roughness: 0.94 });
  const horn = creatureMat('bone', { color: 0xc4b896, roughness: 0.46 });
  const strap = creatureMat('cloth', { color: mulHex(c.cloth, 0.8), roughness: 0.98 });
  const card = creatureMat('leather', { color: 0x9c7440, roughness: 0.92 });
  const hot = hotMat(0x5e2a0c, { emissive: 0xff5c10, intensity: 0.55, metalness: 0.55, roughness: 0.32 });
  const glow = glowMat(0xffa63a, 1.05);

  /* ---- trunk: one hide, the masses sculpted into it ------------------- */
  /* This was four blobs on a line. Every place two of them crossed left a
     crease across the ribs, which is the one thing that reads as "stacked
     primitives" at 2m. One lathe, then the haunch, the scapulae, the ribs and
     the gut pushed into it: the silhouette gives the hump, the sculpt gives the
     anatomy. */
  rig.part('root', sculpt(lathe(resample(CH_TRUNK, 0.020), 26), CH_TRUNK_FIELDS), hide,
    { scale: [1.06, 1.0, 0.95] });

  /* ---- neck: forward and down off the hump, into the skull ------------ */
  {
    const a = [0, 1.214, 0.070], b = [0, 1.032, 0.352];
    rig.part('root', sculpt(lathe(resample(CH_NECK, 0.018), 18), CH_NECK_FIELDS), hide,
      { pos: a, rot: aim(a, b) });
  }

  // spine plates from the hump down to the tail root, sat on the back
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    rig.part('root', cone(0.038 - t * 0.011, 0.062, 5), hideLo, {
      pos: [0, 1.288 - t * 0.135, -0.086 - t * 0.056], rot: [-0.5 - t * 0.5, 0, 0],
    });
  }

  /* ---- stiff tail: out behind, with a flag on the tip ----------------- */
  // stiff tail: thick at the root, tapering to a point — a counterweight
  // the tail drops as it runs out, so it reads as a counterweight and not as
  // a third arm sticking straight back off the hips
  bone(rig, 'root', hide, [0, 0.95, -0.18], [0, 0.86, -0.52],
    { rTop: 0.062, rMid: 0.05, rBot: 0.016, belly: 0.45, seg: 8 });
  rig.part('root', cone(0.022, 0.07, 6), hide, { pos: [0, 0.845, -0.55], rot: [1.45, 0, 0] });
  for (let i = 0; i < 3; i++) {
    rig.part('root', cone(0.018, 0.05, 4), hideLo,
      { pos: [0, 0.9 - i * 0.02, -0.3 - i * 0.1], rot: [1.35 + i * 0.08, 0, 0] });
  }
  rig.part('root', plate(0.032, 0.024, 0.005, 0.004, 0.002), strap, { pos: [0, 0.87, -0.47], rot: [0.25, 0.3, 0.12] });

  /* ---- head: low and forward, horns swept back over the shoulders ----- */
  rig.node('head', 'root', { pos: [0, 1.0, 0.44] });
  rig.part('head', sculpt(blob(0.098, { sx: 0.96, sy: 0.9, sz: 1.18, w: 20, h: 14 }), CH_SKULL_FIELDS), hide, {});
  rig.part('head', lathe([[0.072, 0], [0.062, 0.045], [0.046, 0.085], [0.026, 0.115], [0.0008, 0.128]], 12), hide,
    { pos: [0, -0.016, 0.068], rot: [Math.PI / 2 + 0.06, 0, 0] });
  rig.part('head', blob(0.048, { sx: 1.0, sy: 0.6, sz: 0.95 }), hideLo, { pos: [0, -0.058, 0.125] });    // jaw
  for (const sgn of [1, -1]) {
    // nostrils
    rig.part('head', sphere(0.01, 8, 6), hideLo, { pos: [sgn * 0.017, -0.004, 0.192] });
    // the horns: long, thin, laid back along the neck — the read at 12m
    rig.part('head', lathe([[0.025, 0], [0.021, 0.07], [0.014, 0.15], [0.007, 0.22], [0.0008, 0.27]], 7), horn,
      { pos: [sgn * 0.052, 0.046, -0.005], rot: [-1.28, 0, sgn * 0.42] });
    // a shorter second pair low on the skull
    rig.part('head', lathe([[0.013, 0], [0.01, 0.04], [0.006, 0.075], [0.0008, 0.09]], 6), horn,
      { pos: [sgn * 0.068, -0.012, -0.015], rot: [-1.05, 0, sgn * 0.5] });
    // eyes: small, deep set, amber — a big sclera would read as a plush toy
    rig.part('head', blob(0.034, { sx: 1.15, sy: 0.85, sz: 0.5 }), hideLo, { pos: [sgn * 0.046, 0.018, 0.07] });
    rig.part('head', sphere(0.019, 10, 8), glow, { pos: [sgn * 0.048, 0.018, 0.084] });
    rig.part('head', sphere(0.008, 8, 6), hideLo, { pos: [sgn * 0.05, 0.018, 0.097], scale: [0.45, 1, 0.6] });
    // brow ridge, angled down toward the snout
    rig.part('head', blob(0.04, { sx: 1.5, sy: 0.3, sz: 0.7 }), hide, { pos: [sgn * 0.048, 0.046, 0.068], rot: [0.1, 0, sgn * -0.35] });
    // ear flap, flat against the skull
    rig.part('head', blob(0.03, { sx: 1.4, sy: 0.5, sz: 0.85 }), hideLo, { pos: [sgn * 0.085, 0.0, -0.05], rot: [0, sgn * 0.4, sgn * -0.55] });
    for (let t = 0; t < 3; t++) {
      rig.part('head', cone(0.0065, 0.02, 4), hideLo, { pos: [sgn * (0.022 + t * 0.01), -0.048, 0.128], rot: [0.15, 0, sgn * 0.2] });
    }
  }

  /* ---- arms: thin, tucked in against the ribs ------------------------ */
  const arms = [];
  for (const side of [1, -1]) {
    const name = side > 0 ? 'armR' : 'armL';
    rig.node(name, 'root', { pos: [side * 0.14, 1.18, 0.11] });
    const g0 = rig.nodes.get(name);
    g0.rotation.z = side * 0.12;
    const sh = [0, 0, 0];
    const el = [side * 0.026, -0.155, 0.03];
    const wr = [side * 0.028, -0.3, 0.075];
    // upper arm: a shoulder that sits on the ribs, tapering into a hard elbow
    bone(rig, name, hide, sh, el, { rTop: 0.05, rMid: 0.045, rBot: 0.028, belly: 0.5, seg: 10 });
    rig.part(name, sphere(0.041, 10, 8), hideLo, { pos: el });
    // forearm folded across the chest: the thin end tapers to the wrist
    bone(rig, name, hide, el, wr, { rTop: 0.032, rMid: 0.031, rBot: 0.022, belly: 0.42, seg: 10 });
    // three claws, half curled, hooked round whatever is in front of them
    hand(rig, name, hide, {
      pos: [wr[0], wr[1], wr[2]], rot: [Math.PI / 2 - 0.15, side * 1.1, 0], scale: 0.95,
      digits: 3, thumb: false, spread: 0.36, curl: 0.72, len: 0.05, r: 0.0115,
      claws: hideLo, clawLen: 0.03,
    });
    arms.push(g0);
  }

  /* ---- legs: long, thin, digitigrade, built for one speed ------------ */
  const legs = [];
  for (const side of [1, -1]) {
    const name = side > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [side * 0.112, 0.95, -0.03] });
    const g0 = rig.nodes.get(name);
    g0.rotation.z = side * -0.03;
    const hip = [0, 0, 0];
    const knee = [0, -0.33, 0.1];
    const hock = [0, -0.68, -0.04];
    // thigh: heavy at the haunch, pinching into the knee
    bone(rig, name, hide, hip, knee, { rTop: 0.056, rMid: 0.068, rBot: 0.034, belly: 0.42, seg: 12 });
    // the hip ball is buried in the haunch, so it wears the hide rather than
    // the joint material: a bulge, not a hinge
    rig.part(name, sphere(0.078, 12, 9), hide, { pos: hip });
    rig.part(name, sphere(0.052, 12, 9), hideLo, { pos: knee });
    // shin: the calf swells behind the knee and runs out to a thin hock — the
    // backward-most joint is what makes this read as a runner, not a stick
    bone(rig, name, hide, knee, hock, { rTop: 0.048, rMid: 0.055, rBot: 0.021, belly: 0.3, seg: 12 });
    rig.part(name, sphere(0.038, 10, 8), hideLo, { pos: hock });
    // cannon: short, thin, nearly vertical
    bone(rig, name, hide, hock, [0, -0.9, 0.05], { rTop: 0.022, rMid: 0.023, rBot: 0.026, belly: 0.5, seg: 10 });
    // a two-toed running foot: a long heel behind, two toes and claws ahead
    foot(rig, name, hide, {
      pos: [0, -0.94, 0.055], len: 0.2, w: 0.052, toes: 2,
      clawMat: hideLo, clawLen: 0.038, toeR: 0.018, bare: true,
    });
    legs.push(g0);
  }

  /* ---- courier kit: strap, satchel, barcode tag, parcel -------------- */
  rig.part('root', tube([[0.115, 1.2, 0.13], [0.045, 1.11, 0.22], [-0.065, 1.0, 0.15], [-0.14, 0.91, 0.0]], 0.021, 12, 6), strap, {});
  rig.part('root', blob(0.082, { sx: 0.85, sy: 0.8, sz: 0.55 }), strap, { pos: [-0.165, 0.84, -0.07], rot: [0, 0, 0.15] });
  rig.part('root', plate(0.096, 0.052, 0.032, 0.018, 0.008), hideLo, { pos: [-0.168, 0.89, -0.065], rot: [0, 0, 0.15] });
  // barcode tag swinging off the strap at the chest
  rig.part('root', plate(0.046, 0.065, 0.004, 0.006, 0.001), card, { pos: [0.0, 1.105, 0.248], rot: [0.14, 0.1, -0.1] });
  for (let i = 0; i < 4; i++) {
    rig.part('root', box(0.0055, 0.028, 0.004), hideLo, { pos: [-0.012 + i * 0.0092, 1.101, 0.251], rot: [0.14, 0.1, -0.1] });
  }
  // the parcel, wedged under the right arm
  rig.part('root', box(0.14, 0.125, 0.115), card, { pos: [0.195, 1.01, 0.13], rot: [0.04, 0.24, 0.03] });
  rig.part('root', box(0.142, 0.018, 0.117), strap, { pos: [0.195, 1.01, 0.13], rot: [0.04, 0.24, 0.03] });
  rig.part('root', plate(0.05, 0.034, 0.004, 0.005, 0.001), card, { pos: [0.225, 1.018, 0.183], rot: [0.04, 0.24, 0.03] });

  /* ---- jet fins: one node each, turned to point out the back ---------- */
  const fins = [];
  for (const side of [1, -1]) {
    const name = side > 0 ? 'finR' : 'finL';
    rig.node(name, 'root', { pos: [side * 0.112, 1.145, -0.07], rot: [0.78, -side * 0.26, side * 0.5] });
    /* The plate is turned a quarter turn so its width runs down the node's own
       -Z: the node's tilt then throws that backwards and up, and the game's
       scale.z stretches the fin out the back of the courier. A plate left in
       the XY plane would only get thicker. */
    // the fin is metal, not a flat orange card: a frame with the vent sunk
    // into it and three ribs across, so it reads as a duct and not cardboard
    rig.part(name, plate(0.22, 0.13, 0.03, 0.012, 0.003), hideLo, { pos: [0, 0, -0.11], rot: [0, Math.PI / 2, 0] });
    rig.part(name, plate(0.19, 0.096, 0.008, 0.004, 0.0015), hot, { pos: [0, 0, -0.128], rot: [0, Math.PI / 2, 0] });
    for (let r = 0; r < 3; r++) {
      rig.part(name, plate(0.19, 0.012, 0.014, 0.003, 0.0012), hideLo,
        { pos: [0, -0.036 + r * 0.036, -0.132], rot: [0, Math.PI / 2, 0] });
    }
    rig.part(name, plate(0.22, 0.016, 0.042, 0.006, 0.003), hideLo, { pos: [0, 0.068, -0.11], rot: [0, Math.PI / 2, 0] });
    rig.part(name, plate(0.018, 0.13, 0.046, 0.007, 0.003), hideLo, { pos: [0, 0, -0.006], rot: [0, Math.PI / 2, 0] });
    fins.push(rig.nodes.get(name));
  }

  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(0.5, 0.5));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.fins = fins;
  g.userData.rim = null;
  return g;
}

export { buildMannequin, buildDrone, buildSpore, buildCharger };
export const BUILDS = { mannequin: buildMannequin, drone: buildDrone, spore: buildSpore, charger: buildCharger };
