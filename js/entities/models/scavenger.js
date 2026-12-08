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

/* --- Squatter -------------------------------------------------------------
   A hunched, pot-bellied scavenger with a head that is far too big for it.
   Everything below is built the same way: a handful of rigid nodes, hundreds
   of parts merged per (node, material), and a face with sockets in it rather
   than two floating dots. Faces are what the player actually looks at. */
function buildSquatter(c) {
  const rig = new Rig();
  const skin = creatureMat('hide', { color: c.skin });
  const skinLo = creatureMat('hide', { color: mulHex(c.skin, 0.62), roughness: 0.86 });
  const cloth = creatureMat('cloth', { color: c.cloth });
  const clothLo = creatureMat('cloth', { color: mulHex(c.cloth, 0.55) });
  const leather = creatureMat('leather', { color: 0x3f2a17 });
  const bone = creatureMat('bone', { color: 0xd8d0b8 });
  const nailM = creatureMat('bone', { color: 0xa89c80, roughness: 0.38 });
  const dark = creatureMat('hide', { color: 0x241f18, roughness: 0.95 });
  const eyesM = eyeSet(0xffe04a);

  /* ---- pelvis, gut, chest: three masses, not one pill ------------------ */
  rig.part('root', blob(0.185, { sx: 1.2, sy: 0.8, sz: 1.0 }), skin, { pos: [0, 0.70, 0] });
  rig.part('root', blob(0.255, { sx: 1.02, sy: 0.98, sz: 0.92 }), skin, { pos: [0, 0.89, 0.02] });
  rig.part('root', blob(0.232, { sx: 1.08, sy: 0.82, sz: 0.84 }), skin, { pos: [0, 1.06, 0] });
  rig.part('root', cyl(0.085, 0.115, 0.16, 10), skin, { pos: [0, 1.19, 0.01] });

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
  // deltoid caps: the arms need to be attached to something
  rig.part('root', blob(0.1, { sx: 1.1, sy: 0.95, sz: 1.0 }), skin, { pos: [0.25, 1.1, 0] });
  rig.part('root', blob(0.1, { sx: 1.1, sy: 0.95, sz: 1.0 }), skin, { pos: [-0.25, 1.1, 0] });

  /* ---- head --------------------------------------------------------- */
  rig.node('head', 'root', { pos: [0, 1.28, 0.045] });
  // cranium, then a lower face that juts out from under the brow
  rig.part('head', blob(0.185, { sx: 0.98, sy: 0.94, sz: 0.9 }), skin, { pos: [0, 0.025, -0.012] });
  rig.part('head', blob(0.135, { sx: 1.02, sy: 0.8, sz: 0.85 }), skin, { pos: [0, -0.05, 0.062] });
  rig.part('head', blob(0.118, { sx: 1.0, sy: 0.52, sz: 0.82 }), skin, { pos: [0, -0.115, 0.072] });   // jaw
  rig.part('head', blob(0.072, { sx: 1.1, sy: 0.38, sz: 0.5 }), dark, { pos: [0, -0.1, 0.132] });      // mouth
  rig.part('head', blob(0.062, { sx: 1.1, sy: 0.3, sz: 0.55 }), skinLo, { pos: [0, -0.128, 0.128] });   // lower lip
  // hooked nose, turned to point forward out of the brow
  rig.part('head', lathe([[0.038, 0], [0.05, 0.045], [0.042, 0.09], [0.016, 0.125]], 10), skin,
    { pos: [0, 0.012, 0.125], rot: [Math.PI / 2 + 0.3, 0, 0] });
  rig.part('head', sphere(0.013, 6, 5), dark, { pos: [0.02, -0.038, 0.163] });
  rig.part('head', sphere(0.013, 6, 5), dark, { pos: [-0.02, -0.038, 0.163] });
  // brow ridges over each eye, angled down toward the nose
  rig.part('head', blob(0.075, { sx: 1.5, sy: 0.3, sz: 0.6 }), skinLo, { pos: [0.078, 0.052, 0.108], rot: [0, 0.2, -0.16] });
  rig.part('head', blob(0.075, { sx: 1.5, sy: 0.3, sz: 0.6 }), skinLo, { pos: [-0.078, 0.052, 0.108], rot: [0, -0.2, 0.16] });
  // cheekbones
  rig.part('head', blob(0.055, { sx: 1.0, sy: 0.6, sz: 0.7 }), skinLo, { pos: [0.093, -0.045, 0.095] });
  rig.part('head', blob(0.055, { sx: 1.0, sy: 0.6, sz: 0.7 }), skinLo, { pos: [-0.093, -0.045, 0.095] });

  // tusks jutting up out of the lower jaw, and a row of bad teeth
  rig.part('head', claw(0.018, 0.072, -0.28, 7), bone, { pos: [0.052, -0.135, 0.14], rot: [0.22, 0, -0.1] });
  rig.part('head', claw(0.018, 0.072, -0.28, 7), bone, { pos: [-0.052, -0.135, 0.14], rot: [0.22, 0, 0.1] });
  for (let i = 0; i < 4; i++) {
    const tx = -0.042 + i * 0.028;
    rig.part('head', cone(0.011, 0.028, 5), bone, { pos: [tx, -0.108, 0.163], rot: [0.06, 0, -tx * 3] });
  }

  eyePair(rig, 'head', eyesM, { r: 0.029, x: 0.072, y: 0.006, z: 0.136, tilt: 0.16, socketScale: 1.9, lid: skinLo });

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

  /* ---- arms: shoulder ball, upper, elbow, forearm, hand ---------------- */
  const arms = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'armR' : 'armL';
    rig.node(name, 'root', { pos: [sgn * 0.285, 1.09, 0.015] });
    const g = rig.nodes.get(name);
    g.rotation.z = sgn * 0.19;
    // upper arm: swells into a bicep and pinches at the elbow
    rig.part(name, limb({ len: 0.25, rTop: 0.068, rMid: 0.082, rBot: 0.05, belly: 0.36 }), skin, { pos: [0, 0.015, 0] });
    rig.part(name, sphere(0.052, 10, 8), skinLo, { pos: [0, -0.245, 0.004] });         // elbow
    // forearm: wide at the elbow, tapering hard to the wrist
    rig.part(name, limb({ len: 0.23, rTop: 0.058, rMid: 0.066, rBot: 0.034, belly: 0.3 }), skin,
      { pos: [0, -0.25, 0.012], rot: [-0.3, 0, 0] });
    rig.part(name, sphere(0.036, 9, 7), skinLo, { pos: [0, -0.465, 0.078] });           // wrist
    hand(rig, name, skin, {
      pos: [0, -0.475, 0.085], rot: [Math.PI / 2 - 0.2, 0, 0], scale: 0.95,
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
    // thigh: heavy at the hip, pinching into the knee
    rig.part(name, limb({ len: 0.27, rTop: 0.092, rMid: 0.096, rBot: 0.062, belly: 0.42 }), skin, { pos: [0, 0.01, 0] });
    rig.part(name, sphere(0.066, 10, 8), skinLo, { pos: [0, -0.265, 0.006] });      // knee
    // shin: a calf that swells behind, then a thin ankle
    rig.part(name, limb({ len: 0.3, rTop: 0.068, rMid: 0.076, rBot: 0.036, belly: 0.28 }), skin,
      { pos: [0, -0.27, 0.008], rot: [0.06, 0, 0] });
    foot(rig, name, skin, {
      pos: [0, -0.66, 0.028], rot: [0, sgn * 0.06, 0], scale: 1.0,
      len: 0.21, w: 0.082, toes: 4, clawMat: nailM, clawLen: 0.03, toeR: 0.019,
    });
    legs.push(rig.nodes.get(name));
  }
  legs.reverse();

  /* ---- warts on the body, so it is not a smooth balloon --------------- */
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    const yy = 0.64 + Math.random() * 0.38;
    const rr = 0.2 + Math.random() * 0.06;
    rig.part('root', sphere(0.009 + Math.random() * 0.011, 6, 5), skinLo, {
      pos: [Math.cos(a) * rr, yy, Math.sin(a) * rr * 0.8],
    });
  }

  const built = rig.build();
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
function buildRat(c) {
  const rig = new Rig();
  const fur = creatureMat('fur', { color: c.skin });
  const furLo = creatureMat('fur', { color: mulHex(c.skin, 0.6) });
  const belly = creatureMat('fur', { color: 0xe8dcc8 });
  const ear = creatureMat('hide', { color: 0xffa0a0, roughness: 0.55 });
  const tooth = creatureMat('bone', { color: 0xe8d090, roughness: 0.32 });
  const tailM = creatureMat('hide', { color: 0xd89890, roughness: 0.6 });
  const eyesM = eyeSet(0xff6050);

  /* ---- body: a wedge, deep at the haunch, narrow at the shoulder ------ */
  rig.part('root', blob(0.145, { sx: 1.0, sy: 1.0, sz: 1.35 }), fur, { pos: [0, 0.28, -0.04] });
  rig.part('root', blob(0.155, { sx: 1.02, sy: 1.05, sz: 0.95 }), fur, { pos: [0, 0.29, -0.19] });   // haunch
  rig.part('root', blob(0.115, { sx: 0.95, sy: 0.95, sz: 0.95 }), fur, { pos: [0, 0.27, 0.16] });    // shoulder
  rig.part('root', blob(0.1, { sx: 0.9, sy: 0.55, sz: 1.5 }), belly, { pos: [0, 0.19, 0.02] });      // pale underside
  rig.part('root', cyl(0.075, 0.095, 0.1, 10), fur, { pos: [0, 0.33, 0.24], rot: [0.5, 0, 0] });     // neck

  /* ---- head: wedge skull, long snout, teeth you can see ---------------- */
  rig.node('head', 'root', { pos: [0, 0.37, 0.31] });
  rig.part('head', blob(0.105, { sx: 1.0, sy: 0.92, sz: 1.1 }), fur, {});
  rig.part('head', lathe([[0.082, 0], [0.07, 0.06], [0.05, 0.12], [0.028, 0.17], [0.0008, 0.19]], 10), fur,
    { pos: [0, -0.025, 0.04], rot: [Math.PI / 2 + 0.1, 0, 0] });                                     // snout
  rig.part('head', sphere(0.022, 8, 6), ear, { pos: [0, -0.03, 0.23] });                            // nose
  rig.part('head', blob(0.06, { sx: 1.0, sy: 0.7, sz: 0.7 }), belly, { pos: [0, -0.06, 0.12] });    // chin
  // incisors
  rig.part('head', cone(0.013, 0.055, 5), tooth, { pos: [0.014, -0.075, 0.185], rot: [0.25, 0, 0.06] });
  rig.part('head', cone(0.013, 0.055, 5), tooth, { pos: [-0.014, -0.075, 0.185], rot: [0.25, 0, -0.06] });
  eyePair(rig, 'head', { ...eyesM, socket: null }, { r: 0.024, x: 0.055, y: 0.032, z: 0.088, tilt: 0.12, lid: furLo });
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
    rig.part(name, limb({ len: 0.12, rTop: 0.042, rMid: 0.04, rBot: 0.028, belly: 0.4 }), fur, {});
    rig.part(name, sphere(0.028, 8, 6), furLo, { pos: [0, -0.12, 0.004] });          // wrist
    rig.part(name, limb({ len: 0.1, rTop: 0.026, rMid: 0.024, rBot: 0.018, belly: 0.3 }), fur,
      { pos: [0, -0.125, 0.008], rot: [0.14, 0, 0] });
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
    rig.part(name, limb({ len: 0.13, rTop: 0.06, rMid: 0.058, rBot: 0.034, belly: 0.45 }), fur, {});
    rig.part(name, sphere(0.032, 8, 6), furLo, { pos: [0, -0.13, 0.012] });
    rig.part(name, limb({ len: 0.11, rTop: 0.03, rMid: 0.026, rBot: 0.018, belly: 0.3 }), fur,
      { pos: [0, -0.135, 0.016], rot: [0.2, 0, 0] });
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


  const built = rig.build();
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
