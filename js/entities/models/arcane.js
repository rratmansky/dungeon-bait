/* Arcane: the robed half of the dungeon's middle management.

   Two builds sharing one language: a fluted lathe robe that touches the floor,
   a hood that sits close to the skull with a cloth brim hanging over the face,
   bell sleeves with thin hands coming out of the mouths, and one floating
   implement each. The differences are the silhouette and the face — the caster
   is narrow and hunched over its spell, two glowing eyes in a dark cavity; the
   summoner stands wide and calm behind a flat porcelain mask with a slit in
   it, both palms out, a hiring ring hung in front of the chest.

   Same contract as every other build in this folder: +Z is forward, feet at
   y = 0, everything merged per (node, material). The game writes
   orb.position.y, summonRing.rotation/scale and summonOrb.position.y every
   frame, so those three hang off the root, never off a hand. */

import * as THREE from 'three';
import { creatureMat, glowMat, hotMat } from '../../render/creature.js';
import {
  Rig, box, sphere, blob, cyl, ico, lathe, plate, tube, limb,
  eyes as eyePair, hand, contactShadow,
} from '../kit.js';

function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

/* ------------------------------------------------------------- robe maths */

/* A lathe profile that closes on itself, so a sleeve or a hood is a wall you
   can see the thickness of rather than a paper surface. `profile` runs from
   the opening (bottom) to the closed end (top) of the outside wall; the inside
   wall is the same road back, and the loop shuts with the rim itself. */
function shell(profile, thick, seg = 20) {
  const inner = profile.slice().reverse().map(([r, y]) => [Math.max(0.0014, r - thick), y]);
  return lathe(profile.concat(inner, [profile[0]]), seg);
}

/* Vertical folds: push the radius in and out with the angle around Y. The
   offset is added, not scaled, so a walled shell keeps its thickness; and it
   fades to nothing at `fadeTop` so the skirt is smooth where the belt sits. */
function flute(geo, { folds = 11, amp = 0.036, fadeTop = 0.75, phase = 0 } = {}) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 0.005) continue;
    const f = Math.min(1, Math.max(0, (fadeTop - y) / fadeTop));
    const k = (r + amp * Math.pow(f, 1.35) * Math.cos(folds * Math.atan2(z, x) + phase)) / r;
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  weldSeamNormals(geo, geo.parameters ? geo.parameters.segments : 24);
  return geo;
}

/* LatheGeometry duplicates its first ring at 2*pi; after a radial push the two
   copies still agree in space but computeVertexNormals gives each only half a
   neighbourhood, which shows as a crease down one side of the robe. Average
   the pair so the seam disappears. */
function weldSeamNormals(geo, seg) {
  const n = geo.attributes.normal;
  if (!n) return;
  const ring = seg + 1;
  const rings = Math.floor(n.count / ring);
  for (let r = 0; r < rings; r++) {
    const a = r * ring, b = a + seg;
    let x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    x /= l; y /= l; z /= l;
    n.setXYZ(a, x, y, z);
    n.setXYZ(b, x, y, z);
  }
  n.needsUpdate = true;
}

/* Lathe seam welding for shells that are not fluted: without it a crease runs
   down one side of every sleeve and hood. */
function seamless(geo, seg) { weldSeamNormals(geo, seg); return geo; }

/* Additive glow shell for a floating spell. Additive at a high alpha eats the
   silhouette, so this is deliberately weak and never writes depth. */
const shells = new Map();
function glowShell(hex, opacity = 0.17) {
  const key = `${hex}:${opacity}`;
  let m = shells.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex),
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    shells.set(key, m);
  }
  return m;
}

const CASTER_ROBE = [
  [0.455, 0.00], [0.470, 0.03], [0.462, 0.10], [0.436, 0.22], [0.396, 0.36],
  [0.352, 0.50], [0.313, 0.64], [0.291, 0.74], [0.297, 0.86], [0.313, 0.98],
  [0.323, 1.10], [0.331, 1.22], [0.300, 1.31], [0.232, 1.37], [0.150, 1.40],
];

/* Hood, in lathe space: y = 0 is the rim, +y runs back over the crown and the
   lathe's +Z becomes the world's up. The rim is only a little wider than the
   skull it covers, so what you see down into is the dark head, not a bowl. */
const CASTER_HOOD = [
  [0.185, 0.000], [0.196, 0.050], [0.199, 0.110], [0.191, 0.175],
  [0.166, 0.235], [0.120, 0.290], [0.055, 0.325], [0.012, 0.340],
];

/* Sleeve walls, bottom (mouth) to top. Not a cone: the cloth swells off the
   elbow, gathers into a cuff, then hangs in a bell that the hand comes out of. */
const CASTER_SLEEVE = [
  [0.134, -0.300], [0.141, -0.272], [0.116, -0.232], [0.098, -0.180],
  [0.112, -0.120], [0.100, -0.048], [0.092, 0.020], [0.010, 0.046],
];

const SUMMONER_SLEEVE = [
  [0.157, -0.310], [0.165, -0.278], [0.136, -0.236], [0.114, -0.180],
  [0.130, -0.120], [0.112, -0.048], [0.098, 0.020], [0.010, 0.046],
];

const SUMMONER_ROBE = [
  [0.520, 0.00], [0.535, 0.04], [0.525, 0.12], [0.500, 0.26], [0.455, 0.42],
  [0.410, 0.58], [0.365, 0.74], [0.340, 0.86], [0.350, 0.98], [0.372, 1.12],
  [0.386, 1.26], [0.375, 1.36], [0.320, 1.44], [0.240, 1.49], [0.175, 1.52],
];

const SUMMONER_HOOD = [
  [0.205, 0.000], [0.216, 0.055], [0.219, 0.120], [0.209, 0.185],
  [0.182, 0.250], [0.130, 0.310], [0.060, 0.350], [0.013, 0.365],
];

/* ========================================================================
   caster — "Middle Manager" (1.9 m)
   ===================================================================== */
export function buildCaster(c) {
  const rig = new Rig();
  const cloth = creatureMat('cloth', { color: c.cloth });
  const clothHi = creatureMat('cloth', { color: mulHex(c.cloth, 2.3), roughness: 0.96 });
  const trim = creatureMat('cloth', { color: mulHex(c.skin, 0.09), roughness: 0.9 });
  const voidM = creatureMat('cloth', { color: 0x060608, roughness: 1 });
  const skin = creatureMat('hide', { color: c.skin, roughness: 0.66 });
  const leather = creatureMat('leather', { color: 0x2e2620 });
  const brass = creatureMat('brass', { color: 0xb08a44 });
  const paper = creatureMat('plastic', { color: 0xa8a294, roughness: 0.86 });
  const eyeM = hotMat(mulHex(c.skin, 0.7), { emissive: c.skin, intensity: 1.3, metalness: 0.2, roughness: 0.3 });

  /* ---- robe: shoulders, a pinched waist, a hem that sits on the floor --- */
  rig.part('root', flute(shell(CASTER_ROBE, 0.018, 32), { folds: 11, amp: 0.036, fadeTop: 0.74 }), cloth);
  // embroidered band above the hem, fluted with the same folds so it follows them
  rig.part('root', flute(shell([[0.478, 0.05], [0.484, 0.072], [0.476, 0.112]], 0.014, 32),
    { folds: 11, amp: 0.036, fadeTop: 0.74 }), trim);
  // collar and shoulder drape, so the robe is not a single unbroken tube
  rig.part('root', shell([[0.302, 1.14], [0.288, 1.24], [0.246, 1.32], [0.176, 1.395], [0.152, 1.42]], 0.02, 26), clothHi);
  rig.part('root', blob(0.108, { sx: 1.25, sy: 0.72, sz: 1.1 }), clothHi, { pos: [0.268, 1.245, 0.01], rot: [0, 0, -0.16] });
  rig.part('root', blob(0.108, { sx: 1.25, sy: 0.72, sz: 1.1 }), clothHi, { pos: [-0.268, 1.245, 0.01], rot: [0, 0, 0.16] });
  rig.part('root', cyl(0.072, 0.086, 0.12, 12), voidM, { pos: [0, 1.44, 0.02] });

  /* ---- belt, buckle, scroll tubes -------------------------------------- */
  rig.part('root', new THREE.TorusGeometry(0.302, 0.024, 6, 20), leather, { pos: [0, 0.775, 0], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', plate(0.092, 0.072, 0.018, 0.014), brass, { pos: [0, 0.775, 0.312], rot: [-0.06, 0, 0] });
  rig.part('root', plate(0.046, 0.15, 0.014, 0.012), leather, { pos: [0.078, 0.70, 0.298], rot: [0.12, 0, 0.06] });
  for (const [px, py, pz, rz, ry] of [[0.216, 0.70, 0.19, 0.34, 0.3], [0.258, 0.715, 0.055, 0.3, -0.2]]) {
    rig.part('root', cyl(0.026, 0.026, 0.15, 10), leather, { pos: [px, py, pz], rot: [0.1, ry, rz] });
    for (const e of [-1, 1]) {
      rig.part('root', cyl(0.03, 0.03, 0.016, 10), brass, {
        pos: [px + Math.sin(rz) * 0.075 * e, py + Math.cos(rz) * 0.075 * e, pz],
        rot: [0.1, ry, rz],
      });
    }
  }

  /* ---- lanyard and ID badge -------------------------------------------- */
  rig.part('root', tube([[-0.062, 1.405, 0.10], [-0.052, 1.29, 0.225], [0, 1.19, 0.325],
    [0.052, 1.29, 0.225], [0.062, 1.405, 0.10]], 0.0075, 12, 5), leather);
  rig.part('root', plate(0.07, 0.094, 0.014, 0.014), paper, { pos: [0, 1.055, 0.342], rot: [-0.42, 0.1, 0.03] });
  rig.part('root', box(0.07, 0.019, 0.017), trim, { pos: [0, 1.092, 0.328], rot: [-0.42, 0.1, 0.03] });
  rig.part('root', box(0.024, 0.017, 0.015), brass, { pos: [0, 1.104, 0.322], rot: [-0.42, 0.1, 0.03] });
  // a photo on the badge, so the card is not blank white
  rig.part('root', box(0.024, 0.028, 0.015), leather, { pos: [-0.016, 1.048, 0.348], rot: [-0.42, 0.1, 0.03] });

  /* ---- head: a void in a hood that overhangs it ------------------------ */
  const head = rig.node('head', 'root', { pos: [0, 1.52, 0.03] });
  rig.part('head', blob(0.158, { sx: 1.0, sy: 1.04, sz: 1.02 }), voidM, { pos: [0, 0.015, -0.045] });
  rig.part('head', blob(0.078, { sx: 1.18, sy: 0.7, sz: 0.8 }), voidM, { pos: [0, -0.10, 0.035] });
  // The liner: a dark disc plugging the mouth of the hood. Without it the lit
  // inner wall of the shell is visible from any camera above the mob and the
  // hood reads as a bucket. One disc makes it a cavity.
  rig.part('head', blob(0.172, { sx: 1.0, sy: 1.0, sz: 0.16, w: 18, h: 12 }), voidM,
    { pos: [0, 0.0, 0.086], rot: [0.16, 0, 0] });
  eyePair(rig, 'head', { socket: voidM, iris: eyeM },
    { r: 0.022, x: 0.052, y: 0.0, z: 0.119, tilt: 0.14, socketScale: 1.5 });

  const hoodRot = -Math.PI / 2 + 0.18;
  rig.part('head', seamless(shell(CASTER_HOOD, 0.02, 24), 24), clothHi, { pos: [0, -0.01, 0.10], rot: [hoodRot, 0, 0] });
  // the cloth brim over the eyes: this is the overhang, and it throws the shadow
  rig.part('head', blob(0.130, { sx: 1.02, sy: 0.15, sz: 0.50 }), clothHi, { pos: [0, 0.088, 0.098], rot: [0.30, 0, 0] });
  // a peak leaning back off the crown: the hood's silhouette from the side
  rig.part('head', lathe([[0.135, 0], [0.115, 0.08], [0.082, 0.17], [0.038, 0.25], [0.001, 0.30]], 12), clothHi,
    { pos: [0, 0.055, -0.115], rot: [-0.78, 0, 0] });
  /* ---- arms: bell sleeves, hands out of the mouths --------------------- */
  const arms = [];
  for (const sgn of [1, -1]) {
    const right = sgn > 0;
    const name = right ? 'armR' : 'armL';
    const node = rig.node(name, 'root', { pos: [sgn * 0.315, 1.26, 0.02], rot: [0, 0, sgn * 0.30] });
    // a forearm sub-node: free to lean forward, which the game never touches
    const fore = `${name}F`;
    rig.node(fore, name, { pos: [0, -0.01, 0.0], rot: [right ? -0.30 : -0.22, -sgn * 0.20, 0] });
    // the arm the sleeve is on: a muscle pinched at the elbow, then a forearm
    // that tapers hard to a thin wrist
    rig.part(fore, limb({ len: 0.15, rTop: 0.060, rMid: 0.066, rBot: 0.048, belly: 0.42, seg: 8 }), skin,
      { pos: [0, 0.02, 0] });
    rig.part(fore, sphere(0.049, 9, 7), skin, { pos: [0, -0.128, 0.008] });
    rig.part(fore, limb({ len: 0.245, rTop: 0.054, rMid: 0.058, rBot: 0.030, belly: 0.28, seg: 8 }), skin,
      { pos: [0, -0.138, 0.012], rot: [0.14, 0, 0] });
    rig.part(fore, sphere(0.028, 8, 6), skin, { pos: [0, -0.377, 0.049] });          // wrist
    rig.part(fore, seamless(shell(CASTER_SLEEVE, 0.013, 14), 14), clothHi, { rot: [0.10, 0, 0] });
    rig.part(fore, new THREE.TorusGeometry(0.131, 0.0055, 5, 16), trim, { pos: [0, -0.250, -0.025], rot: [Math.PI / 2 + 0.10, 0, 0] });
    // the palm sits in the mouth of the sleeve, so no bare wrist shows past the rim
    hand(rig, fore, skin, {
      pos: right ? [0, -0.362, 0.070] : [0, -0.300, 0.086], scale: 1.18, digits: 4,
      spread: 0.40, curl: right ? 0.18 : 0.88, len: 0.075, r: 0.014, claws: false,
    });
    if (!right) {
      /* the ledger, gripped: its top edge passes through the curled fingers and
         its back face rests against the heel of the palm */
      rig.part(fore, plate(0.20, 0.27, 0.016, 0.014), paper,
        { pos: [-0.056, -0.402, 0.198], rot: [-0.30, 0, 0.08] });
      rig.part(fore, plate(0.18, 0.245, 0.006, 0.012), paper,
        { pos: [-0.048, -0.396, 0.210], rot: [-0.30, 0, 0.10] });
      rig.part(fore, box(0.046, 0.040, 0.028), trim, { pos: [-0.058, -0.286, 0.192], rot: [-0.30, 0, 0.08] });
      rig.part(fore, box(0.018, 0.012, 0.045), trim, { pos: [-0.052, -0.270, 0.208], rot: [-0.14, 0, 0.08] });
    }
    arms.push(node);
  }

  const built = rig.build();
  const g = built.root;

  /* ---- the spell: a core in a shell, over the right palm ---------------- */
  const orb = new THREE.Group();
  orb.position.set(0.464, 1.1, 0.322);
  orb.add(new THREE.Mesh(ico(0.044, 1), hotMat(mulHex(c.skin, 0.3), { emissive: mulHex(c.skin, 0.75), intensity: 1.1, metalness: 0.3, roughness: 0.4 })));
  orb.add(new THREE.Mesh(ico(0.072, 1), glowShell(c.skin, 0.12)));
  g.add(orb);

  g.add(contactShadow(0.62, 0.55));
  g.userData.arms = arms;
  g.userData.head = head;
  g.userData.orb = orb;
  g.userData.rim = null;
  return g;
}

/* ========================================================================
   summoner — "Talent Acquisition" (2.0 m)
   ===================================================================== */
export function buildSummoner(c) {
  const rig = new Rig();
  const cloth = creatureMat('cloth', { color: c.cloth });
  const clothHi = creatureMat('cloth', { color: mulHex(c.cloth, 2.3), roughness: 0.96 });
  const voidM = creatureMat('cloth', { color: 0x08080e, roughness: 1 });
  const porcelain = creatureMat('bone', { color: 0xdcd4c2, roughness: 0.3, normalScale: 0.3 });
  const brass = creatureMat('brass', { color: 0xb09048 });
  const skin = creatureMat('hide', { color: mulHex(c.skin, 0.26), roughness: 0.6 });
  const gem = hotMat(mulHex(c.skin, 0.3), { emissive: mulHex(c.skin, 0.62), intensity: 1.3, metalness: 0.25, roughness: 0.28 });
  const gemGlow = glowMat(c.skin, 0.62);

  /* ---- a wider robe, hem heavy, folds deeper -------------------------- */
  rig.part('root', flute(shell(SUMMONER_ROBE, 0.02, 32), { folds: 13, amp: 0.042, fadeTop: 0.92 }), cloth);
  rig.part('root', flute(shell([[0.548, 0.055], [0.555, 0.095], [0.546, 0.150]], 0.016, 32),
    { folds: 13, amp: 0.042, fadeTop: 0.92 }), brass);
  rig.part('root', flute(shell([[0.508, 0.20], [0.512, 0.232]], 0.012, 32),
    { folds: 13, amp: 0.042, fadeTop: 0.92 }), brass);
  // shoulder cape: the wide, calm silhouette
  rig.part('root', shell([[0.404, 1.20], [0.372, 1.27], [0.286, 1.36], [0.196, 1.43], [0.172, 1.46]], 0.022, 30), clothHi);
  // gold line up the front, hugging the cloth
  rig.part('root', tube([[0, 0.17, 0.508], [0, 0.35, 0.470], [0, 0.55, 0.420],
    [0, 0.75, 0.380], [0, 0.90, 0.356]], 0.011, 14, 5), brass);
  rig.part('root', new THREE.TorusGeometry(0.350, 0.028, 6, 22), brass, { pos: [0, 0.905, 0], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', plate(0.105, 0.082, 0.022, 0.016), brass, { pos: [0, 0.905, 0.360], rot: [-0.06, 0, 0] });

  /* ---- socket for the hiring sigil ------------------------------------ */
  // the ring pivots on a brass boss standing out of the sternum, so it reads as
  // mounted hardware rather than a bar crossing the chest unsupported
  rig.part('root', plate(0.126, 0.126, 0.020, 0.014), brass, { pos: [0, 1.335, 0.372], rot: [0, 0, Math.PI / 4] });
  rig.part('root', cyl(0.050, 0.062, 0.072, 12), brass, { pos: [0, 1.335, 0.408], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', new THREE.TorusGeometry(0.054, 0.012, 5, 16), brass, { pos: [0, 1.335, 0.440] });

  /* ---- glyph plaques riveted round the cape --------------------------- */
  // sewn onto the cloth, not hovering: the cape's own radius sets where each sits
  const plaque = [[1.222, 0.392], [1.262, 0.372], [1.302, 0.342]];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.55;
    const [yy, rad] = plaque[i % 3];
    const rr = rad + 0.009;
    const rot = [0.24, Math.PI / 2 - a, 0];
    rig.part('root', plate(0.078, 0.086, 0.012, 0.012, 0), brass,
      { pos: [Math.cos(a) * rr, yy, Math.sin(a) * rr], rot });
    rig.part('root', box(0.044, 0.014, 0.012), gemGlow,
      { pos: [Math.cos(a) * (rr + 0.010), yy, Math.sin(a) * (rr + 0.010)], rot });
  }

  /* ---- head: a flat porcelain mask inside a deep cowl ------------------ */
  const head = rig.node('head', 'root', { pos: [0, 1.575, 0.02] });
  rig.part('head', blob(0.168, { sx: 1.0, sy: 1.04, sz: 1.02 }), voidM, { pos: [0, 0.015, -0.055] });
  // the dark liner that keeps the cowl's lit inner wall out of sight from above
  rig.part('head', blob(0.208, { sx: 1.0, sy: 1.0, sz: 0.16, w: 18, h: 12 }), voidM,
    { pos: [0, 0.005, 0.085], rot: [0.14, 0, 0] });
  // the mask: one flat plaque, bevelled, glazed, with a chin under it
  rig.part('head', plate(0.235, 0.265, 0.042, 0.10, 0.018), porcelain, { pos: [0, 0.03, 0.112], rot: [0.05, 0, 0] });
  rig.part('head', blob(0.10, { sx: 0.82, sy: 0.8, sz: 0.45 }), porcelain, { pos: [0, -0.105, 0.098] });
  // the slit across it, and the light inside the slit
  rig.part('head', box(0.17, 0.030, 0.05), voidM, { pos: [0, 0.060, 0.143] });
  rig.part('head', sphere(0.015, 8, 6), gem, { pos: [0.048, 0.060, 0.172] });
  rig.part('head', sphere(0.015, 8, 6), gem, { pos: [-0.048, 0.060, 0.172] });
  // painted features, standing a few millimetres proud of the glaze
  rig.part('head', box(0.008, 0.056, 0.012), voidM, { pos: [0, 0.016, 0.155] });
  rig.part('head', box(0.05, 0.007, 0.012), voidM, { pos: [0, -0.084, 0.155] });
  rig.part('head', box(0.007, 0.044, 0.012), voidM, { pos: [0.082, -0.012, 0.152], rot: [0, 0, 0.08] });
  rig.part('head', box(0.007, 0.044, 0.012), voidM, { pos: [-0.082, -0.012, 0.152], rot: [0, 0, -0.08] });

  const hoodRot = -Math.PI / 2 + 0.14;
  rig.part('head', seamless(shell(SUMMONER_HOOD, 0.022, 26), 26), clothHi, { pos: [0, -0.01, 0.095], rot: [hoodRot, 0, 0] });
  // brim: the cloth lip that makes the cowl an overhang rather than a cone
  rig.part('head', blob(0.148, { sx: 1.0, sy: 0.15, sz: 0.58 }), clothHi, { pos: [0, 0.128, 0.10], rot: [0.32, 0, 0] });
  // the point of the cowl, leaning back off the crown
  rig.part('head', lathe([[0.145, 0], [0.122, 0.09], [0.086, 0.19], [0.04, 0.28], [0.001, 0.34]], 12), clothHi,
    { pos: [0, 0.05, -0.115], rot: [-0.80, 0, 0] });
  // popped collar: two plates behind the mask, the high collar of the silhouette
  for (const sgn of [1, -1]) {
    rig.part('head', plate(0.18, 0.24, 0.03, 0.05, 0.014), clothHi,
      { pos: [sgn * 0.112, -0.015, -0.145], rot: [0.20, sgn * 0.52, sgn * -0.13] });
  }

  /* ---- both hands out in front, sleeves hanging ----------------------- */
  const arms = [];
  for (const sgn of [1, -1]) {
    const right = sgn > 0;
    const name = right ? 'armR' : 'armL';
    const node = rig.node(name, 'root', { pos: [sgn * 0.352, 1.25, 0.03], rot: [0, 0, sgn * 0.34] });
    const fore = `${name}F`;
    rig.node(fore, name, { pos: [0, -0.01, 0.01], rot: [-0.60, -sgn * 0.55, 0] });
    rig.part(fore, limb({ len: 0.15, rTop: 0.066, rMid: 0.074, rBot: 0.053, belly: 0.44, seg: 8 }), skin,
      { pos: [0, 0.02, 0] });
    rig.part(fore, sphere(0.054, 9, 7), skin, { pos: [0, -0.128, 0.008] });
    rig.part(fore, limb({ len: 0.245, rTop: 0.060, rMid: 0.064, rBot: 0.034, belly: 0.28, seg: 8 }), skin,
      { pos: [0, -0.138, 0.012], rot: [0.14, 0, 0] });
    rig.part(fore, sphere(0.031, 8, 6), skin, { pos: [0, -0.377, 0.049] });          // wrist
    rig.part(fore, seamless(shell(SUMMONER_SLEEVE, 0.016, 16), 16), clothHi, { rot: [0.12, 0, 0] });
    rig.part(fore, new THREE.TorusGeometry(0.147, 0.006, 5, 18), brass, { pos: [0, -0.250, -0.030], rot: [Math.PI / 2 + 0.12, 0, 0] });
    hand(rig, fore, skin, {
      pos: [0, -0.310, 0.086], scale: 1.32, digits: 4, spread: 0.44,
      curl: right ? 0.34 : 0.22, len: 0.082, r: 0.016, claws: false,
    });
    if (right) {
      /* a clipped stack of contracts, lying flat on that open palm */
      rig.part(fore, plate(0.150, 0.195, 0.009, 0.01), porcelain, { pos: [0.012, -0.366, 0.098], rot: [-Math.PI / 2 + 0.06, 0.05, 0] });
      rig.part(fore, box(0.070, 0.048, 0.024), brass, { pos: [0.012, -0.364, 0.014], rot: [-Math.PI / 2 + 0.06, 0.05, 0] });
    }
    arms.push(node);
  }

  const built = rig.build();
  const g = built.root;

  /* ---- the hiring ring, hanging in front of the chest ------------------ */
  // the game forces rotation.x = 1.2 every frame, so the torus is built lying in
  // the XZ plane: that leaves it facing the viewer, and the game's z spin turns
  // it in its own plane instead of tipping a flat ellipse across the chest
  const ringGeo = new THREE.TorusGeometry(0.096, 0.012, 6, 24).rotateX(Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo,
    hotMat(mulHex(c.skin, 0.12), { emissive: mulHex(c.skin, 0.26), intensity: 1.0, metalness: 0.85, roughness: 0.3 }));
  ring.position.set(0, 1.34, 0.444);
  ring.rotation.set(1.2, 0, 0.85);
  g.add(ring);

  const orb = new THREE.Mesh(ico(0.062, 1), gem);
  orb.position.set(0, 1.34, 0.450);
  g.add(orb);

  g.add(contactShadow(0.70, 0.55));
  g.userData.arms = arms;
  g.userData.head = head;
  g.userData.summonRing = ring;
  g.userData.summonOrb = orb;
  g.userData.rim = null;
  return g;
}

export const BUILDS = { caster: buildCaster, summoner: buildSummoner };
