/* The Bile Clerk: a bloated thing that filters everything through a funnel and
   gives it back. Built here rather than in a family module because it is the
   one resident with no relatives. */

import * as THREE from 'three';
import { creatureMat, glowMat, hotMat } from '../../render/creature.js';
import {
  Rig, blob, capsule, cyl, cone, torus, lathe, sphere, claw, eyes as eyePair, teeth, hand, foot, limb, contactShadow,
} from '../kit.js';

function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

export function buildSpitter(c) {
  const rig = new Rig();
  const hide = creatureMat('hide', { color: c.skin });
  const hideLo = creatureMat('hide', { color: mulHex(c.skin, 0.62), roughness: 0.85 });
  const slick = creatureMat('hide', { color: mulHex(c.skin, 0.8), roughness: 0.3 });   // wet skin
  // the sac glows, but it must not out-shine the lamps: a low-intensity
  // emissive over a mid-green keeps it reading as something under the skin
  const sacM = creatureMat('scales', {
    color: 0x3f5c2a, emissive: mulHex(c.cloth, 0.3), emissiveIntensity: 0.1, roughness: 0.5,
  });
  const bone = creatureMat('bone', { color: 0xd4c79a });
  const dark = creatureMat('hide', { color: 0x1a1c14, roughness: 0.95 });
  const eyesM = {
    socket: creatureMat('hide', { color: 0x1a2010, roughness: 0.95 }),
    iris: hotMat(0x9bff5a, { emissive: 0x9bff5a, intensity: 1.0, metalness: 0.2, roughness: 0.2 }),
    pupil: hotMat(0x08080a, { emissive: 0x000000, intensity: 0, roughness: 0.1 }),
    glint: glowMat(0xffffff, 1.4),
  };

  /* ---- the gut: the whole silhouette is one enormous belly ------------ */
  rig.part('root', blob(0.34, { sx: 1.05, sy: 1.0, sz: 1.02 }), hide, { pos: [0, 0.62, 0.02] });
  rig.part('root', blob(0.26, { sx: 1.0, sy: 0.75, sz: 0.9 }), hide, { pos: [0, 0.94, -0.02] });     // chest
  rig.part('root', blob(0.2, { sx: 1.1, sy: 0.5, sz: 1.0 }), hide, { pos: [0, 0.36, 0] });           // hips
  // a pale, wet underline where the belly overhangs
  rig.part('root', blob(0.3, { sx: 1.0, sy: 0.28, sz: 0.85 }), slick, { pos: [0, 0.36, 0.06] });

  /* ---- the sac on its back, glowing through the skin ------------------ */
  // its own node, centred on the sac, so the pulse the game animates swells
  // the sac in place instead of scaling the whole creature off its feet
  rig.node('sac', 'root', { pos: [0, 0.86, -0.28] });
  rig.part('sac', blob(0.2, { sx: 1.1, sy: 1.0, sz: 0.9 }), sacM, {});
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    rig.part('sac', cyl(0.012, 0.022, 0.16, 5), sacM, {
      pos: [Math.sin(a) * 0.16, 0.14, Math.cos(a) * 0.06],
      rot: [-0.5, 0, a * 0.3],
    });
  }
  // veins bulging across the sac
  for (let i = 0; i < 6; i++) {
    rig.part('sac', cyl(0.008, 0.005, 0.2, 4), hideLo, {
      pos: [(Math.random() - 0.5) * 0.26, (Math.random() - 0.5) * 0.2, -0.08],
      rot: [0.2, 0, Math.random() * 1.6 - 0.8],
    });
  }

  /* ---- head: no neck, and a funnel for a mouth ------------------------ */
  rig.node('head', 'root', { pos: [0, 1.12, 0.06] });
  rig.part('head', blob(0.17, { sx: 1.0, sy: 0.9, sz: 0.95 }), hide, {});
  rig.part('head', blob(0.12, { sx: 1.0, sy: 0.6, sz: 0.7 }), hideLo, { pos: [0, 0.05, 0.05] });     // brow shelf
  // the funnel: wide end forward, tip buried in the face
  rig.part('head', lathe([[0.05, 0], [0.075, 0.045], [0.095, 0.1], [0.105, 0.16]], 12), hide,
    { pos: [0, -0.055, 0.1], rot: [-Math.PI / 2 + 0.14, 0, 0] });
  // the inside of the mouth: a dark throat, set back inside the rim
  rig.part('head', cyl(0.085, 0.085, 0.02, 14), dark, { pos: [0, -0.058, 0.235], rot: [Math.PI / 2, 0, 0] });
  rig.part('head', lathe([[0.088, 0], [0.07, -0.05], [0.04, -0.09], [0.0008, -0.11]], 12), dark,
    { pos: [0, -0.058, 0.24], rot: [Math.PI / 2, 0, 0] });
  rig.part('head', torus(0.1, 0.016, 6, 16), slick, { pos: [0, -0.058, 0.245], rot: [0, 0, 0] });
  // teeth round the rim of the funnel, pointing inward
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    rig.part('head', cone(0.013, 0.045, 5), bone, {
      pos: [Math.cos(a) * 0.088, -0.058 + Math.sin(a) * 0.088, 0.245],
      rot: [Math.PI / 2 - 0.5 * Math.cos(a), 0, a],
    });
  }
  // drool hanging out of the funnel
  rig.part('head', cyl(0.008, 0.003, 0.09, 4), slick, { pos: [0.045, -0.14, 0.24], rot: [0.3, 0, 0.2] });
  eyePair(rig, 'head', eyesM, { r: 0.028, x: 0.068, y: 0.045, z: 0.13, tilt: 0.1, socketScale: 1.7, lid: hideLo });
  // breathing holes along the crown
  for (let i = 0; i < 4; i++) {
    rig.part('head', sphere2(0.016), dark, { pos: [(i - 1.5) * 0.055, 0.12, 0.02 + (i % 2) * 0.03] });
  }

  /* ---- arms: short, thick, and always slightly out ------------------- */
  const arms = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'armR' : 'armL';
    rig.node(name, 'root', { pos: [sgn * 0.3, 0.9, 0.04] });
    rig.nodes.get(name).rotation.z = sgn * 0.2;
    rig.part(name, limb({ len: 0.21, rTop: 0.092, rMid: 0.086, rBot: 0.058, belly: 0.45 }), hide, {});
    rig.part(name, sphere2(0.06), hideLo, { pos: [0, -0.215, 0.008] });                    // elbow
    rig.part(name, limb({ len: 0.17, rTop: 0.056, rMid: 0.052, rBot: 0.036, belly: 0.3 }), hide,
      { pos: [0, -0.225, 0.014], rot: [-0.22, 0, 0] });
    hand(rig, name, hide, {
      pos: [0, -0.4, 0.062], rot: [Math.PI / 2 - 0.25, sgn * 1.15, 0], scale: 1.15,
      digits: 3, spread: 0.22, curl: 0.8, len: 0.062, r: 0.018, claws: bone, clawLen: 0.028,
    });
    arms.push(rig.nodes.get(name));
  }
  arms.reverse();

  /* ---- legs: barely there -------------------------------------------- */
  const legs = [];
  for (const sgn of [1, -1]) {
    const name = sgn > 0 ? 'legR' : 'legL';
    rig.node(name, 'root', { pos: [sgn * 0.15, 0.36, 0] });
    rig.part(name, limb({ len: 0.19, rTop: 0.085, rMid: 0.08, rBot: 0.055, belly: 0.4 }), hide, {});
    rig.part(name, sphere(0.058, 9, 7), hideLo, { pos: [0, -0.195, 0.006] });        // knee
    rig.part(name, limb({ len: 0.14, rTop: 0.052, rMid: 0.048, rBot: 0.032, belly: 0.3 }), hide,
      { pos: [0, -0.2, 0.008] });
    foot(rig, name, hide, {
      pos: [0, -0.365, 0.02], len: 0.17, w: 0.078, toes: 3, clawMat: bone, clawLen: 0.028, toeR: 0.017,
    });
    legs.push(rig.nodes.get(name));
  }
  legs.reverse();

  /* ---- warts and boils ----------------------------------------------- */
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2;
    const yy = 0.45 + Math.random() * 0.5;
    const rr = 0.28 + Math.random() * 0.08;
    rig.part('root', sphere2(0.012 + Math.random() * 0.016), i % 3 ? hideLo : slick, {
      pos: [Math.cos(a) * rr, yy, Math.sin(a) * rr * 0.9],
    });
  }

  const built = rig.build();
  const g = built.root;
  g.add(contactShadow(0.7, 0.55));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.sac = built.nodes.get('sac');
  g.userData.rim = null;
  return g;
}

/* little local alias so the file reads the same as the others */
function sphere2(r) { return new THREE.SphereGeometry(r, 9, 7); }

export { buildSpitter as spitter };
export const BUILDS = { spitter: buildSpitter };
