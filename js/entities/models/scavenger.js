/* Scavengers: the things that share the basement with you.

   One module per family of builds, so two people can work on two families
   without touching the same file. Each export is a build function returning a
   finished THREE.Group with this userData contract:

     arms   array of 2 shoulder groups, rotated on X to swing
     legs   array of 2 hip groups, rotated on X to walk
     head   the head group (aim / flinch)
     rim    null (the inverted-hull outline is not used on detailed models)

   Facing convention: +Z is forward, feet at y = 0. That is not negotiable —
   everything from the shield to the eyes reads off it. */

import * as THREE from 'three';
import { creatureMat, glowMat, hotMat } from '../../render/creature.js';
import {
  Rig, box, sphere, blob, capsule, cyl, cone, torus, ico, lathe, plate, tube,
  claw, eye as eyeOne, eyes as eyePair, teeth, hand, foot, limb, contactShadow,
  sculpt, bump, muscle, fields, resample,
} from '../kit.js';

/* Darken/lighten a tint without leaving the sRGB palette the kind declares. */
function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

/* The standard eye set for a kind: a shadowed socket, a glowing iris, a black
   pupil and a white catchlight. `def.tell` owns the glow colour, so the eye and
   the windup ring are the same colour and the creature reads as one thing. */
export function eyeSet(tint = 0xffe04a) {
  return {
    socket: creatureMat('hide', { color: 0x1e1a14, roughness: 0.95 }),
    iris: hotMat(tint, { emissive: tint, intensity: 0.85, metalness: 0.25, roughness: 0.22 }),
    pupil: hotMat(0x0a0a0c, { emissive: 0x000000, intensity: 0, metalness: 0.05, roughness: 0.12 }),
    glint: glowMat(0xffffff, 1.5),
  };
}

/* ------------------------------------------------------ sculpted anatomy --
   Trunk, limbs and skull are each ONE lathe: the profile is the silhouette,
   and `sculpt` pushes the muscle into the same skin, so nothing has a seam
   where a bicep used to meet an elbow ball. Profiles are resampled to a fixed
   step first — a bump only shows if there are vertices under it — and the
   fields are measured in the profile's own space, before the part's scale.

   Positive is a muscle standing proud, negative is a hollow; the hollows are
   what make a sternum, a navel, an elbow crease and a jaw read. */

/* The squatter's trunk, crotch to neck, in one profile (y is absolute). */
const SQ_TRUNK_PROFILE = [
  [0.0008, 0.560], [0.070, 0.572], [0.120, 0.600], [0.155, 0.640],
  [0.180, 0.680], [0.200, 0.720], [0.215, 0.760], [0.229, 0.800],
  [0.243, 0.840], [0.253, 0.880], [0.259, 0.915], [0.263, 0.950],
  [0.262, 0.985], [0.256, 1.020], [0.248, 1.055], [0.242, 1.090],
  [0.236, 1.122], [0.225, 1.152], [0.206, 1.180], [0.180, 1.204],
  [0.146, 1.228], [0.108, 1.250], [0.096, 1.270], [0.0008, 1.288],
];

/* It is a wide animal, not a deep one. */
const TRUNK_SX = 1.05;
const TRUNK_SZ = 0.96;

const SQ_TRUNK_ANATOMY = fields(
  // pectorals, flat and wide, with the sternum as a gutter between them —
  // two bumps with nothing between them is what reads as a barrel, not a chest
  muscle([0.098, 1.048, 0.210], [0.088, 0.052, 0.085], 0.040),
  muscle([-0.098, 1.048, 0.210], [0.088, 0.052, 0.085], 0.040),
  bump([0, 1.042, 0.246], 0.036, -0.018),
  // collarbones: the chest needs a top edge or it rounds into the neck
  muscle([0.108, 1.114, 0.182], [0.085, 0.020, 0.060], 0.014),
  muscle([-0.108, 1.114, 0.182], [0.085, 0.020, 0.060], 0.014),
  // the gut, full and low, hanging over the belt, with a fold under it
  muscle([0, 0.952, 0.196], [0.170, 0.078, 0.115], 0.046),
  muscle([0, 0.892, 0.194], [0.160, 0.058, 0.105], 0.030),
  bump([0, 0.856, 0.228], 0.052, -0.012),
  // navel, and the line up the middle of it
  bump([0, 0.926, 0.250], 0.028, -0.015),
  muscle([0, 0.998, 0.236], [0.022, 0.070, 0.060], -0.008),
  // two ribs above the gut, where a goblin's hide is thin
  muscle([0.150, 0.996, 0.168], [0.060, 0.026, 0.070], 0.010),
  muscle([-0.150, 0.996, 0.168], [0.060, 0.026, 0.070], 0.010),
  // back: a spine sunk in a gutter, shoulder blades either side of it
  muscle([0, 1.040, -0.218], [0.026, 0.150, 0.050], -0.014),
  muscle([0.112, 1.098, -0.190], [0.075, 0.055, 0.060], 0.014),
  muscle([-0.112, 1.098, -0.190], [0.075, 0.055, 0.060], 0.014),
  // traps climbing to the neck, and the shelf they make
  muscle([0.070, 1.166, -0.088], [0.070, 0.048, 0.095], 0.018),
  muscle([-0.070, 1.166, -0.088], [0.070, 0.048, 0.095], 0.018),
  // lats, and the hollows over the kidneys
  muscle([0.200, 1.010, -0.068], [0.058, 0.100, 0.120], 0.014),
  muscle([-0.200, 1.010, -0.068], [0.058, 0.100, 0.120], 0.014),
  bump([0, 0.930, -0.228], 0.058, -0.010),
);

/* The radius of the trunk at a height, so a wart can be put on the skin
   instead of near it. */
function trunkRadius(y) {
  for (let i = 1; i < SQ_TRUNK_PROFILE.length; i++) {
    const [r1, y1] = SQ_TRUNK_PROFILE[i];
    const [r0, y0] = SQ_TRUNK_PROFILE[i - 1];
    if (y <= y1) return r0 + (r1 - r0) * ((y - y0) / ((y1 - y0) || 1));
  }
  return SQ_TRUNK_PROFILE[SQ_TRUNK_PROFILE.length - 1][0];
}

/* The squatter's arm, shoulder to wrist: a deltoid that is a shoulder and not
   a cap, a bicep belly, a narrow elbow, a forearm that swells again, a hard
   wrist. The top closes over the joint, so the arm swings without a hole. */
const SQ_ARM_PROFILE = [
  [0.0008, 0.104], [0.050, 0.096], [0.078, 0.072], [0.092, 0.034],
  [0.097, -0.004], [0.096, -0.040], [0.092, -0.072], [0.088, -0.108],
  [0.083, -0.145], [0.077, -0.180], [0.068, -0.212], [0.062, -0.240],
  [0.065, -0.266], [0.067, -0.296], [0.063, -0.332], [0.057, -0.370],
  [0.049, -0.408], [0.041, -0.442], [0.036, -0.470], [0.0008, -0.492],
];

const SQ_ARM_ANATOMY = fields(
  muscle([0, -0.010, 0.040], [0.080, 0.070, 0.060], 0.014),   // front deltoid
  muscle([0, -0.125, 0.058], [0.070, 0.090, 0.050], 0.026),   // bicep
  muscle([0, -0.160, -0.052], [0.062, 0.100, 0.045], 0.022),  // triceps
  bump([0, -0.244, 0.052], 0.040, -0.014),                    // elbow crease
  muscle([0, -0.302, 0.048], [0.052, 0.070, 0.042], 0.018),   // forearm, front
  muscle([0, -0.288, -0.048], [0.048, 0.075, 0.038], 0.014),  // forearm, back
  bump([0, -0.452, 0.010], 0.038, -0.008),                    // wrist hollow
);

/* The squatter's leg, hip to ankle: heavy quad, a knee that reads as a joint
   from the front, a calf behind, a shin bone, then a thin ankle. */
const SQ_LEG_PROFILE = [
  [0.0008, 0.085], [0.055, 0.075], [0.078, 0.055], [0.092, 0.020],
  [0.098, -0.020], [0.100, -0.060], [0.098, -0.100], [0.094, -0.140],
  [0.088, -0.180], [0.081, -0.220], [0.075, -0.248], [0.073, -0.272],
  [0.074, -0.295], [0.078, -0.325], [0.079, -0.360], [0.074, -0.400],
  [0.063, -0.450], [0.054, -0.500], [0.046, -0.545], [0.043, -0.575],
  [0.0008, -0.600],
];

const SQ_LEG_ANATOMY = fields(
  muscle([0, -0.120, 0.070], [0.075, 0.100, 0.055], 0.024),   // quadriceps
  muscle([0.048, -0.135, 0.040], [0.045, 0.085, 0.048], 0.014),  // vastus, outer
  muscle([0, -0.140, -0.072], [0.058, 0.100, 0.042], 0.014),  // hamstring
  muscle([0, -0.272, 0.058], [0.045, 0.040, 0.035], 0.016),   // kneecap
  muscle([0, -0.350, -0.062], [0.055, 0.075, 0.045], 0.024),  // calf
  muscle([0, -0.400, 0.048], [0.026, 0.090, 0.030], 0.010),   // shin bone
  bump([0, -0.505, -0.046], 0.040, -0.010),                   // achilles gutter
);

/* The squatter's skull. Planes, not a ball: a flat crown, a heavy jaw, a
   brow shelf the lamp catches and cheekbones under it. */
const SQ_HEAD_PROFILE = [
  [0.0008, -0.198], [0.048, -0.190], [0.080, -0.170], [0.104, -0.140],
  [0.124, -0.104], [0.140, -0.062], [0.154, -0.018], [0.166, 0.028],
  [0.172, 0.072], [0.168, 0.112], [0.152, 0.148], [0.124, 0.176],
  [0.084, 0.196], [0.0008, 0.210],
];

const SQ_HEAD_ANATOMY = fields(
  // brow: inner end low, outer end high, which is the whole scowl
  muscle([0.046, 0.050, 0.132], [0.050, 0.030, 0.055], 0.016),
  muscle([-0.046, 0.050, 0.132], [0.050, 0.030, 0.055], 0.016),
  muscle([0.104, 0.064, 0.112], [0.055, 0.032, 0.055], 0.018),
  muscle([-0.104, 0.064, 0.112], [0.055, 0.032, 0.055], 0.018),
  // muzzle and upper lip, pushed out from under the brow
  muscle([0, -0.078, 0.122], [0.078, 0.048, 0.058], 0.026),
  muscle([0, -0.118, 0.112], [0.062, 0.030, 0.050], 0.014),
  // chin, and the corners of the jaw
  muscle([0, -0.166, 0.082], [0.050, 0.032, 0.042], 0.013),
  muscle([0.098, -0.132, -0.012], [0.042, 0.048, 0.052], 0.012),
  muscle([-0.098, -0.132, -0.012], [0.042, 0.048, 0.052], 0.012),
  // cheekbones, and the hollow behind them
  muscle([0.116, -0.030, 0.072], [0.045, 0.040, 0.052], 0.018),
  muscle([-0.116, -0.030, 0.072], [0.045, 0.040, 0.052], 0.018),
  bump([0.128, 0.086, 0.030], 0.045, -0.010),
  bump([-0.128, 0.086, 0.030], 0.045, -0.010),
  // the back of the skull, so the head has weight behind the ears
  muscle([0, -0.010, -0.140], [0.100, 0.080, 0.050], 0.010),
);

/* --- Squatter -------------------------------------------------------------
   A hunched, pot-bellied scavenger with a head that is far too big for it.
   Everything below is built the same way: a handful of rigid nodes, hundreds
   of parts merged per (node, material), and a face with sockets in it rather
   than two floating dots. Faces are what the player actually looks at. */
function buildSquatter(c) {
  const rig = new Rig();
  const skin = creatureMat('hide', { color: c.skin, subsurface: { strength: 0.5, color: mulHex(c.skin, 1.3), thickness: 0.3 } });
  const skinLo = creatureMat('hide', { color: mulHex(c.skin, 0.62), roughness: 0.86 });
  const cloth = creatureMat('cloth', { color: c.cloth });
  const clothLo = creatureMat('cloth', { color: mulHex(c.cloth, 0.55) });
  const leather = creatureMat('leather', { color: 0x3f2a17 });
  const bone = creatureMat('bone', { color: 0xd8d0b8 });
  const nailM = creatureMat('bone', { color: 0xa89c80, roughness: 0.38 });
  const dark = creatureMat('hide', { color: 0x241f18, roughness: 0.95 });
  const eyesM = eyeSet(0xffe04a);

  /* ---- pelvis, gut, chest: ONE surface --------------------------------
     Stacked blobs give a gut, a chest and a pair of hips, but every place two
     spheres cross leaves a crease, and the eye reads those creases as the seams
     of a mannequin. So: one lathe for the silhouette, then the anatomy pushed
     into it — pecs, gut, ribs, lats and spine are bumps in the skin. */
  rig.part('root', sculpt(lathe(resample(SQ_TRUNK_PROFILE, 0.024), 36), SQ_TRUNK_ANATOMY), skin,
    { scale: [TRUNK_SX, 1, TRUNK_SZ] });

  /* ---- a tunic it stole, hem torn to ribbons ------------------------- */
  rig.part('root', lathe([[0.305, 0], [0.318, 0.06], [0.29, 0.15], [0.262, 0.24], [0.243, 0.32]], 14), cloth,
    { pos: [0, 0.585, 0] });
  // a hem torn into rags: flat tabs of cloth, not a ring of spikes
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.3;
    const len = 0.045 + ((i * 7) % 5) * 0.016;
    rig.part('root', blob(0.024, { sx: 1.0, sy: 2.4 + (i % 3) * 0.5, sz: 0.16 }), clothLo,
      { pos: [Math.cos(a) * 0.3, 0.586 - len * 0.5, Math.sin(a) * 0.3], rot: [0, -a + Math.PI / 2, 0] });
  }
  // one shoulder strap, badly repaired
  // belt, buckle, pouch — worn at the waist, where the tunic pinches
  rig.part('root', torus(0.278, 0.028, 6, 18), leather, { pos: [0, 0.80, 0], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', plate(0.085, 0.07, 0.022, 0.012), creatureMat('brass', { color: 0xb08a44 }), { pos: [0, 0.80, 0.276] });
  rig.part('root', blob(0.07, { sx: 1, sy: 1.25, sz: 0.8 }), leather, { pos: [0.245, 0.70, 0.12], rot: [0.2, 0.6, 0.1] });
  rig.part('root', blob(0.045, { sx: 1, sy: 1.2, sz: 0.8 }), leather, { pos: [-0.25, 0.73, 0.03], rot: [0, -0.4, 0] });

  /* ---- head ---------------------------------------------------------
     One skull, so the brow and the jaw are planes in the same surface as the
     crown instead of lumps laid on it. The eyes, nose, tusks, ears and hair
     stay separate parts, because they are separate things. */
  rig.node('head', 'root', { pos: [0, 1.28, 0.045] });
  rig.part('head', sculpt(lathe(resample(SQ_HEAD_PROFILE, 0.018), 24), SQ_HEAD_ANATOMY), skin, {});
  rig.part('head', blob(0.072, { sx: 1.1, sy: 0.38, sz: 0.5 }), dark, { pos: [0, -0.1, 0.142] });      // mouth
  rig.part('head', blob(0.062, { sx: 1.1, sy: 0.3, sz: 0.55 }), skinLo, { pos: [0, -0.128, 0.136] });   // lower lip
  // hooked nose, turned to point forward out of the brow
  rig.part('head', lathe([[0.038, 0], [0.05, 0.045], [0.042, 0.09], [0.016, 0.125]], 10), skin,
    { pos: [0, 0.012, 0.125], rot: [Math.PI / 2 + 0.3, 0, 0] });
  rig.part('head', sphere(0.013, 6, 5), dark, { pos: [0.02, -0.038, 0.176] });
  rig.part('head', sphere(0.013, 6, 5), dark, { pos: [-0.02, -0.038, 0.176] });

  // tusks jutting up out of the lower jaw, and a row of bad teeth
  rig.part('head', claw(0.018, 0.072, -0.28, 7), bone, { pos: [0.052, -0.135, 0.14], rot: [0.22, 0, -0.1] });
  rig.part('head', claw(0.018, 0.072, -0.28, 7), bone, { pos: [-0.052, -0.135, 0.14], rot: [0.22, 0, 0.1] });
  for (let i = 0; i < 4; i++) {
    const tx = -0.042 + i * 0.028;
    rig.part('head', cone(0.011, 0.028, 5), bone, { pos: [tx, -0.108, 0.163], rot: [0.06, 0, -tx * 3] });
  }

  eyePair(rig, 'head', eyesM, { r: 0.029, x: 0.072, y: 0.006, z: 0.146, tilt: 0.16, socketScale: 1.9, lid: skinLo });

  // big pointed ears, swept back and out
  for (const sgn of [1, -1]) {
    rig.part('head', lathe([[0.014, 0], [0.055, 0.06], [0.058, 0.15], [0.032, 0.26], [0.0008, 0.36]], 8), skin,
      { pos: [sgn * 0.155, 0.03, -0.02], rot: [0.22, sgn * 0.4, sgn * -1.15] });
    rig.part('head', lathe([[0.008, 0], [0.036, 0.06], [0.03, 0.16], [0.0008, 0.27]], 8), skinLo,
      { pos: [sgn * 0.135, 0.028, 0.0], rot: [0.22, sgn * 0.4, sgn * -1.15] });
  }
  // warts and a few greasy strands of hair, kept to the back of the skull
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2;
    const yy = 0.02 + Math.random() * 0.08;
    rig.part('head', sphere(0.011 + Math.random() * 0.01, 6, 5), skinLo, {
      pos: [Math.cos(a) * 0.165, yy, Math.sin(a) * 0.1 - 0.06],
    });
  }
  for (let i = 0; i < 4; i++) {
    const a = -0.6 + i * 0.4;
    rig.part('head', cyl(0.005, 0.002, 0.05 + Math.random() * 0.03, 4), dark, {
      pos: [Math.cos(a) * 0.06, 0.16, Math.sin(a) * 0.06 - 0.1],
      rot: [0.9, 0, -0.3],
    });
  }

  /* ---- arms: shoulder, bicep, elbow, forearm, hand — one surface ------ */
  const arms = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'armR' : 'armL';
    // the shoulder sits OUTSIDE the trunk's own radius, or the arm is swallowed
    // by the belly and the goblin reads as a torso with hands
    rig.node(name, 'root', { pos: [sgn * 0.302, 1.070, 0.015] });
    const g = rig.nodes.get(name);
    g.rotation.z = sgn * 0.25;
    g.rotation.x = -0.06;   // the arms hang a touch forward, off the gut
    /* Deltoid, bicep, elbow and forearm as one skin. The elbow ball and the
       wrist ball that used to hide the joins are gone with the joins. */
    rig.part(name, sculpt(lathe(resample(SQ_ARM_PROFILE, 0.028), 20), SQ_ARM_ANATOMY), skin, {});
    hand(rig, name, skin, {
      pos: [0, -0.460, 0.062], rot: [Math.PI / 2 - 0.2, 0, 0], scale: 0.95,
      digits: 4, spread: 0.42, curl: 0.55, len: 0.058, r: 0.013, claws: nailM, clawLen: 0.028,
    });
    arms.push(g);
  }
  arms.reverse();

  /* ---- legs: short, bowed, bare feet with toes ------------------------ */
  const legs = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [sgn * 0.115, 0.66, 0] });
    // thigh, knee, calf and ankle in one lathe: a knee is a bend, not a ball
    rig.part(name, sculpt(lathe(resample(SQ_LEG_PROFILE, 0.028), 20), SQ_LEG_ANATOMY), skin, {});
    foot(rig, name, skin, {
      pos: [0, -0.66, 0.028], rot: [0, sgn * 0.06, 0], scale: 1.0,
      len: 0.21, w: 0.082, toes: 4, clawMat: nailM, clawLen: 0.03, toeR: 0.019, bare: true,
    });
    legs.push(rig.nodes.get(name));
  }
  legs.reverse();

  /* ---- warts on the body, so it is not a smooth balloon --------------- */
  for (let i = 0; i < 12; i++) {
    // the back and the flanks, where the sculpt leaves the surface alone, and
    // set on the profile's real radius so none of them floats
    const a = Math.PI * (1.08 + Math.random() * 0.84);
    const yy = 0.68 + Math.random() * 0.35;
    const rr = trunkRadius(yy) * 0.94;
    rig.part('root', sphere(0.009 + Math.random() * 0.011, 6, 5), skinLo, {
      pos: [Math.cos(a) * rr * TRUNK_SX, yy, Math.sin(a) * rr * TRUNK_SZ],
    });
  }

  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(0.5, 0.5));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.rim = null;
  return g;
}


/* --- Rat ---------------------------------------------------------------
   A quadruped, which means the leg nodes are load-bearing: the front-left
   leg swings with the back-right one, so the rat trots instead of shuffling.
   Pale, big-eared and lit at the tail tip, because a small dark mob on a dark
   floor is just a rumour. */

/* The rat's body along its own axis, tail root (−y) to neck (+y). It is turned
   to lie down the Z axis before it is sculpted, so the anatomy below is
   written in the same up/forward frame as everything else. */
const RAT_BODY_PROFILE = [
  [0.0008, -0.300], [0.032, -0.292], [0.070, -0.272], [0.104, -0.242],
  [0.130, -0.205], [0.145, -0.162], [0.152, -0.115], [0.151, -0.065],
  [0.144, -0.015], [0.135, 0.035], [0.128, 0.080], [0.124, 0.120],
  [0.120, 0.155], [0.112, 0.190], [0.098, 0.220], [0.078, 0.248],
  [0.055, 0.272], [0.0008, 0.292],
];

const RAT_BODY_ANATOMY = fields(  // ribcage: a barrel under the shoulder, with the last ribs showing through
  muscle([0.086, 0.050, 0.062], [0.058, 0.065, 0.125], 0.020),
  muscle([-0.086, 0.050, 0.062], [0.058, 0.065, 0.125], 0.020),
  // shoulder blades, flat and angled over the ribs
  muscle([0.062, 0.100, 0.120], [0.048, 0.032, 0.058], 0.016),
  muscle([-0.062, 0.100, 0.120], [0.048, 0.032, 0.058], 0.016),
  // the spine: a ridge with a gutter either side of it, which is what makes a
  // rodent read as a spine and not a loaf. The player looks down on a rat, so
  // this is the part of the sculpt that is actually seen most.
  muscle([0, 0.140, -0.030], [0.018, 0.026, 0.115], 0.016),
  muscle([0.034, 0.132, -0.030], [0.018, 0.028, 0.105], -0.013),
  muscle([-0.034, 0.132, -0.030], [0.018, 0.028, 0.105], -0.013),
  // rump and glutes: the back end is where a rat carries its weight
  muscle([0, 0.018, -0.174], [0.132, 0.118, 0.078], 0.024),
  muscle([0.076, -0.016, -0.204], [0.058, 0.078, 0.068], 0.020),
  muscle([-0.076, -0.016, -0.204], [0.058, 0.078, 0.068], 0.020),
  // hollows where the flank tucks up under the ribs
  muscle([0.134, -0.004, -0.020], [0.032, 0.055, 0.095], -0.010),
  muscle([-0.134, -0.004, -0.020], [0.032, 0.055, 0.095], -0.010),
  // the belly line, and the keel of the chest under the neck
  muscle([0, -0.132, 0.020], [0.055, 0.022, 0.090], 0.008),
  muscle([0, -0.104, 0.190], [0.045, 0.045, 0.055], 0.010),
);

/* The top of the rat's back at a point along its body, so a fur clump sits on
   the spine rather than in it. */
function ratBackTop(z) {
  const y = z + 0.03;
  for (let i = 1; i < RAT_BODY_PROFILE.length; i++) {
    const [r1, y1] = RAT_BODY_PROFILE[i];
    const [r0, y0] = RAT_BODY_PROFILE[i - 1];
    if (y <= y1) return 0.275 + r0 + (r1 - r0) * ((y - y0) / ((y1 - y0) || 1));
  }
  return 0.275 + RAT_BODY_PROFILE[RAT_BODY_PROFILE.length - 1][0];
}

/* The rat's head, tail of the skull (−y) to the tip of the snout (+y), turned
   down the Z axis: skull, brow, cheek and snout are one surface, so the muzzle
   grows out of the face instead of being a cone stuck on the front. */
const RAT_HEAD_PROFILE = [
  [0.0008, -0.100], [0.046, -0.092], [0.076, -0.072], [0.094, -0.044],
  [0.102, -0.010], [0.100, 0.024], [0.090, 0.058], [0.076, 0.090],
  [0.062, 0.120], [0.050, 0.148], [0.040, 0.172], [0.034, 0.192],
  [0.0008, 0.206],
];

const RAT_HEAD_ANATOMY = fields(
  // brow over the eyes, and the crown behind it
  muscle([0, 0.078, 0.044], [0.070, 0.026, 0.058], 0.014),
  muscle([0.058, 0.074, 0.052], [0.034, 0.022, 0.048], 0.012),
  muscle([-0.058, 0.074, 0.052], [0.034, 0.022, 0.048], 0.012),
  muscle([0, 0.058, -0.046], [0.068, 0.030, 0.048], 0.008),
  // cheekbones, and a whisker pad under them: a rat's face is all cheek
  muscle([0.080, -0.030, 0.030], [0.036, 0.042, 0.056], 0.016),
  muscle([-0.080, -0.030, 0.030], [0.036, 0.042, 0.056], 0.016),
  bump([0.074, -0.034, -0.034], 0.040, -0.008),
  bump([-0.074, -0.034, -0.034], 0.040, -0.008),
  // the snout's bridge, and the jaw the incisors come out of
  muscle([0, 0.024, 0.170], [0.024, 0.020, 0.048], 0.007),
  muscle([0, -0.048, 0.146], [0.042, 0.030, 0.080], 0.020),
);

function buildRat(c) {
  const rig = new Rig();
  const fur = creatureMat('fur', { color: c.skin, subsurface: { strength: 0.55, color: mulHex(c.skin, 1.3), thickness: 0.42 } });
  const furLo = creatureMat('fur', { color: mulHex(c.skin, 0.6) });
  const belly = creatureMat('fur', { color: 0xe8dcc8, subsurface: { strength: 0.6, color: 0xf0b090, thickness: 0.5 } });
  const ear = creatureMat('hide', { color: 0xffa0a0, roughness: 0.55, subsurface: { strength: 0.85, color: 0xff8a86, thickness: 0.7 } });
  const tooth = creatureMat('bone', { color: 0xe8d090, roughness: 0.32 });
  const tailM = creatureMat('hide', { color: 0xd89890, roughness: 0.6, subsurface: { strength: 0.7, color: 0xe08a86, thickness: 0.55 } });
  const eyesM = eyeSet(0xff6050);

  /* ---- body: ONE wedge, deep at the haunch, narrow at the neck -------- */
  rig.part('root', sculpt(lathe(resample(RAT_BODY_PROFILE, 0.018), 24)
    .rotateX(Math.PI / 2), RAT_BODY_ANATOMY), fur, { pos: [0, 0.275, -0.03], scale: [0.94, 1, 1] });
  // the spine is a sculpted ridge now; separate clumps sat on it as pebbles

  /* ---- head: wedge skull, long snout, teeth you can see ---------------- */
  rig.node('head', 'root', { pos: [0, 0.37, 0.31] });
  rig.part('head', sculpt(lathe(resample(RAT_HEAD_PROFILE, 0.015), 20)
    .rotateX(Math.PI / 2), RAT_HEAD_ANATOMY), fur, {});
  rig.part('head', sphere(0.020, 8, 6), ear, { pos: [0, -0.018, 0.208] });                          // nose
  // incisors, out of the jaw under the snout
  rig.part('head', cone(0.012, 0.052, 5), tooth, { pos: [0.013, -0.050, 0.182], rot: [0.30, 0, 0.05] });
  rig.part('head', cone(0.012, 0.052, 5), tooth, { pos: [-0.013, -0.050, 0.182], rot: [0.30, 0, -0.05] });
  eyePair(rig, 'head', { ...eyesM, socket: null }, { r: 0.024, x: 0.052, y: 0.030, z: 0.082, tilt: 0.12, lid: furLo });
  // big round ears: the read at range, so they are deliberately oversized
  for (const sgn of [1, -1]) {
    // a cupped leaf, not a coin: the outer shell flares, the inner is darker
    rig.part('head', lathe([[0.042, 0], [0.05, 0.026], [0.043, 0.06], [0.023, 0.09], [0.0008, 0.104]], 10), ear,
      { pos: [sgn * 0.07, 0.055, -0.012], rot: [-0.2, sgn * 0.5, sgn * 0.36], scale: [1, 1, 0.34] });
    rig.part('head', lathe([[0.029, 0], [0.033, 0.026], [0.024, 0.056], [0.0008, 0.082]], 10), ear,
      { pos: [sgn * 0.077, 0.057, 0.003], rot: [-0.2, sgn * 0.5, sgn * 0.36], scale: [1, 1, 0.24] });
  }
  // whiskers
  for (const sgn of [1, -1]) {
    for (let i = 0; i < 4; i++) {
      rig.part('head', cyl(0.0035, 0.0012, 0.16, 4), belly, {
        pos: [sgn * 0.045, -0.03 + i * 0.008, 0.15],
        rot: [0.5 - i * 0.12, sgn * 0.4, sgn * (0.7 + i * 0.16)],
      });
    }
  }

  /* ---- four legs: front pair, back pair ------------------------------- */
  const front = [], back = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legFR' : 'legFL';
    rig.node(name, 'root', { pos: [sgn * 0.1, 0.25, 0.17] });
    // shoulder to wrist as one skin: two segments and a wrist ball read as a
    // sock joint the moment the body around them is continuous
    rig.part(name, sculpt(lathe(resample([
      [0.0008, 0.010], [0.034, 0.004], [0.042, -0.020], [0.040, -0.055],
      [0.034, -0.090], [0.028, -0.118], [0.025, -0.140], [0.023, -0.166],
      [0.022, -0.196], [0.020, -0.216], [0.0008, -0.224],
    ], 0.012), 12), fields(
      muscle([0, -0.030, 0.030], [0.040, 0.045, 0.035], 0.006),   // shoulder mass
      muscle([0, -0.120, 0.022], [0.030, 0.035, 0.028], 0.004),   // elbow swell
      bump([0, -0.200, 0.014], 0.024, -0.004),                    // carpus hollow
    )), fur, {});
    // a paw with splayed toes: the read of a rodent's front foot
    rig.part(name, blob(0.026, { sx: 1.1, sy: 0.62, sz: 1.15 }), fur, { pos: [0, -0.222, 0.028] });
    for (let t = -1; t <= 1; t++) {
      rig.part(name, capsule(0.008, 0.026, 3, 5), fur, { pos: [t * 0.017, -0.228, 0.052], rot: [Math.PI / 2 - 0.2, t * 0.3, 0] });
      rig.part(name, claw(0.0055, 0.016, 0.12, 5), tooth, { pos: [t * 0.017, -0.226, 0.072], rot: [Math.PI / 2 + 0.25, t * 0.3, 0] });
    }
    front.push(rig.nodes.get(name));
  }
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legBR' : 'legBL';
    rig.node(name, 'root', { pos: [sgn * 0.115, 0.26, -0.18] });
    // hind leg: big haunch, a hock that bends back, then the paw
    rig.part(name, sculpt(limb({ len: 0.13, rTop: 0.060, rMid: 0.058, rBot: 0.034, belly: 0.45, seg: 14 }),
      fields(
        muscle([0, -0.055, 0.040], [0.055, 0.065, 0.050], 0.008),   // haunch mass
        muscle([0, -0.100, -0.030], [0.045, 0.050, 0.040], 0.006),  // hamstring
      )), fur, {});
    rig.part(name, sphere(0.030, 8, 6), fur, { pos: [0, -0.128, 0.012] });        // hock, flush
    rig.part(name, sculpt(limb({ len: 0.11, rTop: 0.030, rMid: 0.026, rBot: 0.018, belly: 0.3, seg: 12 }),
      fields(
        muscle([0, -0.040, 0.018], [0.028, 0.040, 0.026], 0.004),   // metatarsus shear
        bump([0, -0.095, 0.012], 0.020, -0.003),                    // ankle hollow
      )), fur, { pos: [0, -0.135, 0.016], rot: [0.2, 0, 0] });
    rig.part(name, blob(0.03, { sx: 1.1, sy: 0.55, sz: 1.35 }), fur, { pos: [0, -0.238, 0.038] });
    for (let t = -1; t <= 1; t++) {
      rig.part(name, capsule(0.009, 0.03, 3, 5), fur, { pos: [t * 0.019, -0.244, 0.066], rot: [Math.PI / 2 - 0.18, t * 0.28, 0] });
      rig.part(name, claw(0.006, 0.018, 0.12, 5), tooth, { pos: [t * 0.019, -0.242, 0.088], rot: [Math.PI / 2 + 0.2, t * 0.28, 0] });
    }
    back.push(rig.nodes.get(name));
  }

  /* ---- tail: a tapering curve, pale at the tip ------------------------ */
  rig.node('tail', 'root', { pos: [0, 0.27, -0.3] });
  const tailPts = [[0, 0, 0]];
  let tx = 0, ty = 0, tz = 0;
  for (let i = 1; i <= 8; i++) {
    tz -= 0.07;
    ty += 0.002 + i * 0.0045;         // trails out behind, then lifts at the tip
    tx += (i > 4 ? 0.008 : 0);
    tailPts.push([tx, ty, tz]);
  }
  rig.part('tail', tube(tailPts, 0.019, 10, 6), tailM, {});
  rig.part('tail', sphere(0.013, 6, 5), ear, { pos: [0, ty, tz] });


  const built = rig.build({ ao: true });
  const g = built.root;
  g.add(contactShadow(0.42, 0.5));
  g.userData.arms = [front[0], back[1]];
  g.userData.legs = [front[1], back[0]];
  g.userData.head = rig.nodes.get('head');
  g.userData.tail = rig.nodes.get('tail');
  g.userData.rim = null;
  return g;
}

export { buildSquatter as squatter, buildRat as rat };
export const BUILDS = { squatter: buildSquatter, rat: buildRat };
