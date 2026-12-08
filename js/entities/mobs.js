/* Mobs: procedural low-poly monsters with a small state machine, and the
   manager that owns their lives. Kinds are cheap to add — see MOB_KINDS.

   A mob never touches UI. It emits on the bus and the systems listen.

   Every build is authored facing local +Z (eyes and blades on the +Z side) and
   the AI turns mesh.rotation.y so +Z points at whatever it is angry at. Keeping
   one convention is what lets a shielder's slab actually block frontal hits. */

import * as THREE from 'three';
import { bus } from '../core/events.js';
import { CFG } from '../core/config.js';
import { State, addXp, addCredits, addHype, addCarnage } from '../state.js';
import { surfaceMaterial, neonMaterial } from '../render/materials.js';

let uid = 1;

/* Shared geometry for the two cheap per-mob effects: the windup tell ring and
   the shockwave ring. One geometry, many meshes, so a crowd stays cheap. */
const TELL_GEO = new THREE.TorusGeometry(0.55, 0.055, 4, 20);
const RING_GEO = new THREE.TorusGeometry(1, 0.07, 4, 28);
const SHARED_GEO = new Set([TELL_GEO, RING_GEO]);

/* tint targets, cached: blinking elites re-tint every frame */
const QUICK_TINT = new THREE.Color(0x3affff);
const BOSS_TINT = new THREE.Color(0xff6a40);

/* ---------------------------------------------------------------- bodies */

function part(geo, mat, x, y, z) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

function eyes(g, x, y, z, color, intensity = 2.2, size = 0.05) {
  const mat = neonMaterial(color, intensity);
  const a = part(new THREE.SphereGeometry(size, 6, 5), mat, x, y, z);
  const b = part(new THREE.SphereGeometry(size, 6, 5), mat, -x, y, z);
  g.add(a, b);
  return [a, b];
}

function buildGoblin(c) {
  const g = new THREE.Group();
  const skin = surfaceMaterial('rock', { color: c.skin, roughness: 0.9, override: { base: '#5a6a44', accent: '#8aa060' } });
  const cloth = surfaceMaterial('wall', { color: c.cloth, roughness: 1, override: { base: '#2a2a30', accent: '#3a3a44', mortar: '#15161a', rows: 5 } });
  const body = part(new THREE.CapsuleGeometry(0.34, 0.5, 4, 8), cloth, 0, 0.72, 0);
  const head = part(new THREE.IcosahedronGeometry(0.28, 0), skin, 0, 1.32, 0.04);
  const earMat = surfaceMaterial('rock', {
    color: 0xd8e6a8, emissive: 0x6a7a30, emissiveIntensity: 0.5,
    override: { base: '#8a9a5a', accent: '#c8d890' },
  });
  const earL = part(new THREE.ConeGeometry(0.12, 0.36, 4), earMat, 0.27, 1.42, 0);
  const earR = part(new THREE.ConeGeometry(0.12, 0.36, 4), earMat, -0.27, 1.42, 0);
  earL.rotation.z = 1.1; earR.rotation.z = -1.1;
  const eyeMat = neonMaterial(0xffe04a, 1.5);
  const eyeL = part(new THREE.SphereGeometry(0.045, 6, 5), eyeMat, 0.1, 1.36, 0.24);
  const eyeR = part(new THREE.SphereGeometry(0.045, 6, 5), eyeMat, -0.1, 1.36, 0.24);
  const armL = part(new THREE.CapsuleGeometry(0.08, 0.42, 3, 6), skin, 0.36, 0.8, 0);
  const armR = part(new THREE.CapsuleGeometry(0.08, 0.42, 3, 6), skin, -0.36, 0.8, 0);
  armL.rotation.z = 0.22; armR.rotation.z = -0.22;
  g.add(body, head, earL, earR, eyeL, eyeR, armL, armR);
  g.userData.arms = [armL, armR];
  g.userData.head = head;
  g.userData.rim = body;
  return g;
}

/* The rat is the one build that used to face -Z. Flipped to match the rest.
   Small mobs vanish into a dark floor, so this one is deliberately pale, with
   ears and a lit tail tip that survive fog. */
function buildRat(c) {
  const g = new THREE.Group();
  const fur = surfaceMaterial('rock', { color: c.skin, roughness: 1, override: { base: '#7a6a56', accent: '#b8a488' } });
  const body = part(new THREE.CapsuleGeometry(0.24, 0.44, 4, 7), fur, 0, 0.44, 0);
  body.rotation.x = Math.PI / 2;
  const head = part(new THREE.ConeGeometry(0.21, 0.42, 6), fur, 0, 0.46, 0.44);
  head.rotation.x = Math.PI / 2;
  // ears and tail are the read at range: pale pink, lit, bigger than life
  const earMat = neonMaterial(0xff9a9a, 1.0);
  const earGeo = new THREE.ConeGeometry(0.14, 0.32, 5);
  const earL = part(earGeo, earMat, 0.15, 0.7, 0.34);
  const earR = part(earGeo, earMat, -0.15, 0.7, 0.34);
  earL.rotation.z = 0.5; earR.rotation.z = -0.5;
  earL.rotation.x = 0.2; earR.rotation.x = 0.2;
  const tail = part(new THREE.CylinderGeometry(0.05, 0.016, 1.1, 5), neonMaterial(0xffb0b0, 2.0), 0, 0.46, -0.62);
  tail.rotation.x = -Math.PI / 2.15;
  const eyeMat = neonMaterial(0xff5050, 2.6);
  const e1 = part(new THREE.SphereGeometry(0.048, 5, 4), eyeMat, 0.09, 0.54, 0.5);
  const e2 = part(new THREE.SphereGeometry(0.048, 5, 4), eyeMat, -0.09, 0.54, 0.5);
  g.add(body, head, earL, earR, tail, e1, e2);
  g.userData.head = head;
  g.userData.rim = body;
  return g;
}

function buildBrute(c) {
  const g = new THREE.Group();
  const flesh = surfaceMaterial('rock', { color: c.skin, roughness: 0.95, override: { base: '#5a2a24', accent: '#8a4038' } });
  const metal = surfaceMaterial('metal', { color: c.cloth, metalness: 0.7, roughness: 0.5 });
  const body = part(new THREE.CapsuleGeometry(0.62, 0.9, 5, 10), flesh, 0, 1.35, 0);
  const head = part(new THREE.IcosahedronGeometry(0.4, 0), flesh, 0, 2.2, 0.06);
  const shoulderL = part(new THREE.BoxGeometry(0.4, 0.3, 0.4), metal, 0.7, 2.0, 0);
  const shoulderR = part(new THREE.BoxGeometry(0.4, 0.3, 0.4), metal, -0.7, 2.0, 0);
  const armL = part(new THREE.CapsuleGeometry(0.16, 0.8, 3, 7), flesh, 0.78, 1.5, 0);
  const armR = part(new THREE.CapsuleGeometry(0.16, 0.8, 3, 7), flesh, -0.78, 1.5, 0);
  const eyeMat = neonMaterial(0xff2020, 2.4);
  const e1 = part(new THREE.SphereGeometry(0.07, 6, 5), eyeMat, 0.15, 2.28, 0.34);
  const e2 = part(new THREE.SphereGeometry(0.07, 6, 5), eyeMat, -0.15, 2.28, 0.34);
  g.add(body, head, shoulderL, shoulderR, armL, armR, e1, e2);
  g.userData.arms = [armL, armR];
  g.userData.head = head;
  g.userData.rim = body;
  return g;
}

function buildCaster(c) {
  const g = new THREE.Group();
  const robe = surfaceMaterial('wall', { color: c.cloth, roughness: 1, override: { base: '#322c3c', accent: '#4e4560', mortar: '#181520', rows: 5 } });
  const body = part(new THREE.ConeGeometry(0.42, 1.5, 8), robe, 0, 0.75, 0);
  const hood = part(new THREE.ConeGeometry(0.3, 0.5, 8), robe, 0, 1.6, 0);
  const eyeMat = neonMaterial(c.skin, 2.2);
  const e1 = part(new THREE.SphereGeometry(0.055, 6, 5), eyeMat, 0.1, 1.5, 0.2);
  const e2 = part(new THREE.SphereGeometry(0.055, 6, 5), eyeMat, -0.1, 1.5, 0.2);
  const orb = part(new THREE.IcosahedronGeometry(0.16, 0), eyeMat, 0.44, 1.1, 0.1);
  orb.userData.orb = true;
  g.add(body, hood, e1, e2, orb);
  g.userData.orb = orb;
  g.userData.rim = body;
  return g;
}

function buildMannequin(c) {
  const g = new THREE.Group();
  const plastic = surfaceMaterial('metal', { color: c.skin, roughness: 0.35, metalness: 0.1 });
  const body = part(new THREE.CapsuleGeometry(0.26, 0.7, 4, 8), plastic, 0, 1.0, 0);
  const head = part(new THREE.SphereGeometry(0.2, 8, 7), plastic, 0, 1.62, 0);
  const armL = part(new THREE.CapsuleGeometry(0.07, 0.5, 3, 6), plastic, 0.3, 1.05, 0);
  const armR = part(new THREE.CapsuleGeometry(0.07, 0.5, 3, 6), plastic, -0.3, 1.05, 0);
  const legL = part(new THREE.CapsuleGeometry(0.09, 0.5, 3, 6), plastic, 0.12, 0.4, 0);
  const legR = part(new THREE.CapsuleGeometry(0.09, 0.5, 3, 6), plastic, -0.12, 0.4, 0);
  const eyeMat = neonMaterial(0xff3355, 2);
  const e1 = part(new THREE.SphereGeometry(0.035, 5, 4), eyeMat, 0.07, 1.64, 0.18);
  const e2 = part(new THREE.SphereGeometry(0.035, 5, 4), eyeMat, -0.07, 1.64, 0.18);
  g.add(body, head, armL, armR, legL, legR, e1, e2);
  g.userData.arms = [armL, armR];
  g.userData.head = head;
  g.userData.rim = body;
  return g;
}

function buildDrone(c) {
  const g = new THREE.Group();
  const shell = surfaceMaterial('metal', { color: c.skin, metalness: 0.8, roughness: 0.3 });
  const body = part(new THREE.IcosahedronGeometry(0.3, 1), shell, 0, 1.5, 0);
  const eye = part(new THREE.SphereGeometry(0.12, 8, 7), neonMaterial(c.cloth, 2.4), 0, 1.5, 0.26);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.03, 4, 14), neonMaterial(c.cloth, 1.4));
  ring.rotation.x = Math.PI / 2; ring.position.y = 1.5;
  const legs = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = part(new THREE.CylinderGeometry(0.03, 0.02, 0.7, 4), shell, Math.cos(a) * 0.24, 1.15, Math.sin(a) * 0.24);
    leg.rotation.z = Math.cos(a) * 0.3; leg.rotation.x = Math.sin(a) * 0.3;
    legs.push(leg); g.add(leg);
  }
  g.add(body, eye, ring);
  g.userData.ring = ring;
  g.userData.rim = body;
  g.userData.hover = true;
  return g;
}

function buildSpore(c) {
  const g = new THREE.Group();
  const stalk = surfaceMaterial('rock', { color: c.skin, roughness: 1, override: { base: '#2a3a20', accent: '#4a6a38' } });
  const body = part(new THREE.CylinderGeometry(0.16, 0.26, 1.0, 7), stalk, 0, 0.5, 0);
  const cap = part(new THREE.SphereGeometry(0.42, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), neonMaterial(c.cloth, 0.9), 0, 1.0, 0);
  const stalkTop = part(new THREE.CylinderGeometry(0.08, 0.08, 0.3, 6), stalk, 0, 1.2, 0);
  g.add(body, cap, stalkTop);
  g.userData.cap = cap;
  g.userData.rim = body;
  return g;
}

function buildBoss(c) {
  const g = new THREE.Group();
  const hide = surfaceMaterial('rock', { color: c.skin, roughness: 0.9, override: { base: '#4a2c52', accent: '#7a4a84' } });
  // pale brass, deliberately a value step lighter than the hide: this is what
  // catches the lamp light and separates the Warden from the dark behind it
  const plate = surfaceMaterial('metal', { color: 0xd8c690, metalness: 0.25, roughness: 0.45 });
  const dark = surfaceMaterial('metal', { color: 0x6a6470, metalness: 0.35, roughness: 0.5 });
  const gold = neonMaterial(c.cloth ?? 0xffc040, 2.2);

  // two legs with a gap between them: the outline reads at 20m where detail does not
  for (const sgn of [-1, 1]) {
    const thigh = part(new THREE.CylinderGeometry(0.3, 0.24, 1.1, 6), hide, sgn * 0.52, 0.95, 0);
    const shin = part(new THREE.CylinderGeometry(0.22, 0.3, 0.9, 6), dark, sgn * 0.52, 0.45, 0);
    const foot = part(new THREE.BoxGeometry(0.5, 0.22, 0.8), dark, sgn * 0.52, 0.12, 0.18);
    g.add(thigh, shin, foot);
  }

  const hips = part(new THREE.BoxGeometry(1.5, 0.5, 0.9), hide, 0, 1.66, 0);
  // hexagonal barrel, wide at the shoulders, so the torso is not a pill
  const torso = part(new THREE.CylinderGeometry(0.95, 0.62, 1.7, 6), hide, 0, 2.55, 0);
  torso.rotation.y = Math.PI / 6;
  const chest = part(new THREE.BoxGeometry(1.05, 1.05, 0.22), plate, 0, 2.66, 0.76);
  chest.rotation.x = -0.08;
  const sigil = part(new THREE.OctahedronGeometry(0.16, 0), gold, 0, 2.66, 0.92);

  // asymmetric shoulders: plain pad one side, big spiked guard the other
  const padL = part(new THREE.BoxGeometry(0.55, 0.3, 0.8), dark, -1.0, 3.2, 0);
  const padR = part(new THREE.BoxGeometry(0.8, 0.36, 0.98), plate, 1.06, 3.26, 0);
  g.add(padL, padR);
  for (let i = 0; i < 3; i++) {
    const sp = part(new THREE.ConeGeometry(0.1, 0.52, 4), gold, 1.06 + (i - 1) * 0.24, 3.58, -0.22 + i * 0.22);
    sp.rotation.z = -0.22 + (i - 1) * 0.18;
    g.add(sp);
  }

  // arms hang outside the torso and swing from the shoulder, so they read as limbs
  const armL = new THREE.Group();
  armL.position.set(-1.0, 3.06, 0.02);
  armL.rotation.z = 0.16;
  armL.add(
    part(new THREE.CapsuleGeometry(0.22, 0.6, 4, 7), hide, -0.16, -0.42, 0),
    part(new THREE.CapsuleGeometry(0.18, 0.62, 4, 7), dark, -0.28, -1.12, 0.08),
    part(new THREE.IcosahedronGeometry(0.27, 0), dark, -0.32, -1.62, 0.12),
  );
  const armR = new THREE.Group();
  armR.position.set(1.0, 3.06, 0.02);
  armR.rotation.z = -0.16;
  armR.add(
    part(new THREE.CapsuleGeometry(0.22, 0.6, 4, 7), hide, 0.16, -0.42, 0),
    part(new THREE.CapsuleGeometry(0.18, 0.62, 4, 7), dark, 0.28, -1.12, 0.08),
    part(new THREE.IcosahedronGeometry(0.27, 0), dark, 0.32, -1.62, 0.12),
  );

  // neck pinch, then a head that sits clear of the shoulder line
  // the head is a value step lighter than the hide: at 20m the face has to
  // separate from the torso or the whole thing is one silhouette
  const hideLight = surfaceMaterial('rock', {
    color: 0xe4dccc, roughness: 0.8,
    override: { base: '#b8ae9c', accent: '#f0e8d6' },
  });
  const neck = part(new THREE.CylinderGeometry(0.24, 0.32, 0.42, 6), hideLight, 0, 3.5, 0);
  const head = part(new THREE.IcosahedronGeometry(0.46, 1), hideLight, 0, 4.06, 0.06);
  const jaw = part(new THREE.BoxGeometry(0.52, 0.26, 0.48), hide, 0, 3.84, 0.34);
  // horns are lit, not just painted: two bright points flanking the crown are
  // what make the top of the silhouette legible at 20m in fog
  const hornMat = neonMaterial(0xffc040, 1.5);
  const hornL = part(new THREE.ConeGeometry(0.17, 1.0, 5), hornMat, -0.52, 4.38, 0.02);
  const hornR = part(new THREE.ConeGeometry(0.17, 1.0, 5), hornMat, 0.52, 4.38, 0.02);
  hornL.rotation.z = 0.62; hornR.rotation.z = -0.62;
  hornL.rotation.x = -0.2; hornR.rotation.x = -0.2;
  const crown = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 5, 16), gold);
  crown.rotation.x = Math.PI / 2;
  crown.position.set(0, 4.62, 0.04);

  // the second asymmetry: a chain and bell on one hip, swinging when it walks
  const chain = new THREE.Group();
  chain.position.set(-0.84, 1.78, 0.3);
  chain.add(
    part(new THREE.CylinderGeometry(0.045, 0.045, 0.75, 5), dark, 0, -0.38, 0),
    part(new THREE.ConeGeometry(0.2, 0.34, 6), plate, 0, -0.88, 0),
    part(new THREE.SphereGeometry(0.08, 6, 5), gold, 0, -1.02, 0),
  );

  g.add(hips, torso, chest, sigil, armL, armR, neck, head, jaw, hornL, hornR, crown, chain);
  eyes(g, 0.19, 4.1, 0.5, c.cloth ?? 0xffc040, 3.2, 0.095);
  g.userData.arms = [armL, armR];
  g.userData.head = head;
  g.userData.crown = crown;
  g.userData.chain = chain;
  g.userData.rim = torso;
  return g;
}

/* --- the new residents ---------------------------------------------------- */

/* A courier with no brakes: low, horned, hunched over burning jet fins. */
function buildCharger(c) {
  const g = new THREE.Group();
  const hide = surfaceMaterial('rock', { color: c.skin, roughness: 0.85, override: { base: '#6a5232', accent: '#a07c42' } });
  const plate = surfaceMaterial('metal', { color: c.cloth, metalness: 0.85, roughness: 0.3 });
  const body = part(new THREE.CapsuleGeometry(0.3, 0.5, 4, 8), hide, 0, 1.0, -0.04);
  body.rotation.x = 0.5;
  const head = part(new THREE.ConeGeometry(0.26, 0.55, 6), hide, 0, 1.26, 0.4);
  head.rotation.x = Math.PI / 2;
  const hornL = part(new THREE.ConeGeometry(0.08, 0.42, 4), plate, 0.18, 1.36, 0.52);
  const hornR = part(new THREE.ConeGeometry(0.08, 0.42, 4), plate, -0.18, 1.36, 0.52);
  hornL.rotation.x = 1.9; hornR.rotation.x = 1.9;
  const finMat = neonMaterial(0xff7a2a, 2.0);
  const finL = part(new THREE.BoxGeometry(0.06, 0.26, 0.5), finMat, 0.25, 1.12, -0.36);
  const finR = finL.clone();
  finR.position.x = -0.25;
  const legL = part(new THREE.CapsuleGeometry(0.07, 0.48, 3, 6), hide, 0.16, 0.4, 0.06);
  const legR = part(new THREE.CapsuleGeometry(0.07, 0.48, 3, 6), hide, -0.16, 0.4, 0.06);
  g.add(body, head, hornL, hornR, finL, finR, legL, legR);
  eyes(g, 0.1, 1.3, 0.52, 0xffc040, 2.6, 0.052);
  g.userData.arms = [legL, legR];
  g.userData.head = head;
  g.userData.fins = [finL, finR];
  g.userData.rim = body;
  return g;
}

/* Squat, patient, and holding a slab of company property in front of its face. */
function buildShielder(c) {
  const g = new THREE.Group();
  const hide = surfaceMaterial('rock', { color: c.skin, roughness: 0.95, override: { base: '#3a4450', accent: '#6a7a88' } });
  // low metalness: a metal slab with no environment map renders black, and the
  // slab is the whole read on this mob
  const steel = surfaceMaterial('metal', { color: c.cloth, metalness: 0.25, roughness: 0.55 });
  const trimMat = neonMaterial(0x63d8ff, 2.0);
  const body = part(new THREE.CapsuleGeometry(0.5, 0.5, 5, 10), hide, 0, 1.0, -0.06);
  const head = part(new THREE.SphereGeometry(0.22, 8, 7), hide, 0, 1.84, 0.06);
  const neck = part(new THREE.CylinderGeometry(0.12, 0.12, 0.3, 6), hide, 0, 1.58, 0.02);
  const armL = part(new THREE.CapsuleGeometry(0.11, 0.5, 3, 6), hide, 0.48, 1.14, 0.24);
  const armR = part(new THREE.CapsuleGeometry(0.11, 0.5, 3, 6), hide, -0.48, 1.14, 0.24);
  armL.rotation.x = -0.9; armR.rotation.x = -0.9;
  const tank = part(new THREE.CylinderGeometry(0.15, 0.15, 0.5, 6), steel, 0, 1.2, -0.44);
  tank.rotation.x = 0.2;
  const shield = part(new THREE.BoxGeometry(1.5, 1.5, 0.14), steel, 0, 0.95, 0.6);
  const trimT = part(new THREE.BoxGeometry(1.56, 0.09, 0.18), trimMat, 0, 1.72, 0.61);
  const trimB = part(new THREE.BoxGeometry(1.56, 0.09, 0.18), trimMat, 0, 0.22, 0.61);
  const spike = part(new THREE.ConeGeometry(0.1, 0.3, 5), trimMat, 0, 0.95, 0.74);
  spike.rotation.x = Math.PI / 2;
  // a lit face for the slab: flashes when it eats a hit, so blocking reads
  const glowMat = new THREE.MeshBasicMaterial({ color: 0x2fb6e0, transparent: true, opacity: 0, depthWrite: false });
  const glow = part(new THREE.PlaneGeometry(1.4, 1.4), glowMat, 0, 0.95, 0.7);
  glow.userData.noTint = true;
  g.add(body, head, neck, armL, armR, tank, shield, trimT, trimB, spike, glow);
  eyes(g, 0.09, 1.86, 0.24, 0x63d8ff, 2.4, 0.048);
  g.userData.arms = [armL, armR];
  g.userData.head = head;
  g.userData.rim = body;
  g.userData.shield = shield;
  g.userData.shieldGlow = glow;
  return g;
}

/* Never closes. Levitates a hiring ring and puts more of you on the floor. */
function buildSummoner(c) {
  const g = new THREE.Group();
  const robe = surfaceMaterial('wall', { color: c.cloth, roughness: 1, override: { base: '#2e3450', accent: '#4e5878', mortar: '#141828', rows: 5 } });
  const gem = neonMaterial(c.skin, 2.2);
  const body = part(new THREE.ConeGeometry(0.46, 1.7, 8), robe, 0, 0.85, 0);
  const hood = part(new THREE.ConeGeometry(0.32, 0.55, 8), robe, 0, 1.85, 0);
  const handL = part(new THREE.BoxGeometry(0.14, 0.14, 0.26), robe, 0.48, 1.22, 0.3);
  const handR = part(new THREE.BoxGeometry(0.14, 0.14, 0.26), robe, -0.48, 1.22, 0.3);
  // the ring hangs in front of the chest, not over the face: the face is the read
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 4, 18), gem);
  ring.position.set(0, 1.34, 0.36);
  ring.rotation.x = 1.2;
  const orb = part(new THREE.IcosahedronGeometry(0.13, 0), gem, 0, 1.34, 0.36);
  g.add(body, hood, handL, handR, ring, orb);
  eyes(g, 0.1, 1.74, 0.22, c.skin, 2.8, 0.055);
  g.userData.orb = orb;
  g.userData.summonRing = ring;
  g.userData.summonOrb = orb;
  g.userData.rim = body;
  return g;
}

/* Bloated, filters everything through a funnel, and spits it back. */
function buildSpitter(c) {
  const g = new THREE.Group();
  const hide = surfaceMaterial('rock', { color: c.skin, roughness: 0.95, override: { base: '#46583a', accent: '#7a9450' } });
  const sac = surfaceMaterial('rock', {
    color: c.cloth, roughness: 0.55, emissive: c.cloth, emissiveIntensity: 0.55,
    override: { base: '#3a4a24', accent: '#6a8a3a' },
  });
  const body = part(new THREE.CapsuleGeometry(0.42, 0.5, 5, 9), hide, 0, 0.95, 0);
  const head = part(new THREE.SphereGeometry(0.27, 8, 7), hide, 0, 1.5, 0.12);
  const mouth = part(new THREE.ConeGeometry(0.22, 0.4, 7), hide, 0, 1.44, 0.44);
  mouth.rotation.x = -Math.PI / 2;            // tip buried in the head, wide end forward
  const sacM = part(new THREE.SphereGeometry(0.3, 8, 6), sac, 0, 1.12, -0.42);
  const armL = part(new THREE.CapsuleGeometry(0.08, 0.34, 3, 6), hide, 0.44, 1.0, 0.1);
  const armR = part(new THREE.CapsuleGeometry(0.08, 0.34, 3, 6), hide, -0.44, 1.0, 0.1);
  const legL = part(new THREE.CapsuleGeometry(0.09, 0.3, 3, 6), hide, 0.16, 0.28, 0);
  const legR = part(new THREE.CapsuleGeometry(0.09, 0.3, 3, 6), hide, -0.16, 0.28, 0);
  g.add(body, head, mouth, sacM, armL, armR, legL, legR);
  eyes(g, 0.1, 1.58, 0.3, 0x9bff5a, 2.4, 0.05);
  g.userData.arms = [armL, armR];
  g.userData.head = head;
  g.userData.sac = sacM;
  g.userData.rim = body;
  return g;
}

/* Hooded, wide, and holding something heavy above your head for a while first. */
function buildExecutioner(c) {
  const g = new THREE.Group();
  const hide = surfaceMaterial('rock', { color: c.skin, roughness: 0.9, override: { base: '#4a3c42', accent: '#7a6a72' } });
  const steel = surfaceMaterial('metal', { color: c.cloth, metalness: 0.3, roughness: 0.5 });
  const body = part(new THREE.CapsuleGeometry(0.5, 0.9, 5, 10), hide, 0, 1.4, 0);
  const hood = part(new THREE.ConeGeometry(0.4, 0.7, 7), hide, 0, 2.5, 0);
  const shoulderL = part(new THREE.BoxGeometry(0.42, 0.26, 0.52), steel, 0.58, 1.95, 0);
  const shoulderR = part(new THREE.BoxGeometry(0.42, 0.26, 0.52), steel, -0.58, 1.95, 0);
  const belt = part(new THREE.BoxGeometry(1.0, 0.16, 0.8), steel, 0, 1.06, 0);
  const armL = part(new THREE.CapsuleGeometry(0.13, 0.66, 3, 6), hide, 0.58, 1.68, 0.12);
  const armR = part(new THREE.CapsuleGeometry(0.13, 0.66, 3, 6), hide, -0.58, 1.68, 0.12);
  // off to one side, so the raised axe is a shape next to the hood, not a halo
  const pivot = new THREE.Group();
  pivot.position.set(0.34, 1.9, 0.12);
  const haft = part(new THREE.CylinderGeometry(0.07, 0.07, 1.6, 6), steel, 0, 0.8, 0);
  const grip = part(new THREE.BoxGeometry(0.5, 0.16, 0.16), steel, 0, 0.06, 0);
  const blade = part(new THREE.BoxGeometry(1.1, 0.55, 0.1), steel, 0, 1.5, 0.08);
  const edge = part(new THREE.BoxGeometry(1.14, 0.1, 0.12), neonMaterial(0xff4a2a, 2.1), 0, 1.74, 0.1);
  pivot.add(haft, grip, blade, edge);
  pivot.rotation.x = -0.35;
  g.add(body, hood, shoulderL, shoulderR, belt, armL, armR, pivot);
  eyes(g, 0.13, 2.44, 0.32, 0xff4a2a, 2.8, 0.058);
  g.userData.arms = [armL, armR];
  g.userData.head = hood;
  g.userData.pivot = pivot;
  g.userData.rim = body;
  return g;
}

/* ---------------------------------------------------------------- kinds */

/* Every kind carries a `tell` colour: the windup ring and the "I am about to
   do something" glow are the same colour, so the read is the same everywhere. */
export const MOB_KINDS = {
  squatter: {
    name: 'Squatter', hp: 26, speed: 3.0, damage: 7, radius: 0.5, xp: 9, credits: [2, 7],
    range: 2.0, attackCd: 1.15, windup: 0.35, aggro: 16, gore: 1.0,
    build: buildGoblin, skin: 0x9ab47a, cloth: 0x4a4a54, voice: ['squatter'], tell: 0xffe04a,
    taunts: ['Mine now!', 'You came down here?', 'That is MY puddle.'],
  },
  rat: {
    name: 'Rat', hp: 14, speed: 4.4, damage: 4, radius: 0.36, xp: 5, credits: [1, 3],
    range: 1.6, attackCd: 0.85, windup: 0.2, aggro: 18, gore: 0.6,
    build: buildRat, skin: 0xb0a088, cloth: 0xffb0b0, tell: 0xff5a50,
    taunts: ['chittering', 'squeak'],
  },
  brute: {
    name: 'Removal Specialist', hp: 78, speed: 2.5, damage: 16, radius: 0.85, xp: 26, credits: [8, 18],
    range: 2.9, attackCd: 1.6, windup: 0.6, aggro: 20, gore: 1.8, heavy: true, leash: 18,
    build: buildBrute, skin: 0x8a4038, cloth: 0x6a6a72, tell: 0xff5a4a,
    taunts: ['PICKUP OR DELIVERY?', 'Overtime approved.', 'Move the product.'],
  },
  caster: {
    name: 'Middle Manager', hp: 32, speed: 2.6, damage: 11, radius: 0.45, xp: 18, credits: [6, 14],
    range: 13, attackCd: 2.1, windup: 0.75, aggro: 22, gore: 1.1, ranged: true, projectileSpeed: 15,
    build: buildCaster, skin: 0x8a5aff, cloth: 0x2a2434, tell: 0x8a5aff,
    taunts: ['Per my last email.', 'Circling back.', 'Let us take this offline.'],
  },
  mannequin: {
    name: 'Mannequin', hp: 44, speed: 3.6, damage: 10, radius: 0.5, xp: 16, credits: [4, 11],
    range: 2.2, attackCd: 1.2, windup: 0.3, aggro: 21, gore: 1.3,
    build: buildMannequin, skin: 0xe8e2d8, cloth: 0xff3355, tell: 0xff3355,
    taunts: ['*plastic creaking*', 'SALE', 'You would look better in this.'],
  },
  drone: {
    name: 'Security Drone', hp: 38, speed: 4.2, damage: 9, radius: 0.4, xp: 17, credits: [5, 12],
    range: 11, attackCd: 1.5, windup: 0.5, aggro: 24, gore: 0.8, ranged: true, projectileSpeed: 22,
    build: buildDrone, skin: 0x8a9099, cloth: 0x3ad0ff, tell: 0x3ad0ff,
    taunts: ['SMILE.', 'Compliance improves your rating.', 'This is for the camera.'],
  },
  spore: {
    name: 'Sporeling', hp: 30, speed: 2.2, damage: 8, radius: 0.5, xp: 15, credits: [4, 10],
    range: 9, attackCd: 2.4, windup: 0.8, aggro: 19, gore: 1.4, ranged: true, projectileSpeed: 12, splash: true,
    build: buildSpore, skin: 0x4a6a38, cloth: 0x9bff5a, tell: 0x9bff5a,
    taunts: ['*wet* squelching', 'breathe deep'],
  },

  /* --- fast, stupid, committed ------------------------------------------ */
  charger: {
    name: 'Rush Courier', hp: 22, speed: 5.4, damage: 11, radius: 0.45, xp: 14, credits: [4, 11],
    range: 2.0, attackCd: 1.5, windup: 0.55, aggro: 24, gore: 1.1, tell: 0xffa040,
    turnRate: 5, charge: true, chargeRange: 9, chargeSpeed: 15, chargeDist: 6,
    build: buildCharger, skin: 0x9a7040, cloth: 0x8a9099,
    taunts: ['SIGNATURE REQUIRED.', 'Your package is me.', 'OUT FOR DELIVERY.', 'I am not stopping.'],
  },

  /* --- the wall ---------------------------------------------------------- */
  shielder: {
    name: 'Compliance Officer', hp: 64, speed: 1.9, damage: 9, radius: 0.62, xp: 22, credits: [7, 16],
    range: 2.4, attackCd: 1.9, windup: 0.55, aggro: 18, gore: 1.3, tell: 0x63d8ff,
    turnRate: 1.7, shieldFront: 0.3,        // 70% off anything that arrives at the slab
    build: buildShielder, skin: 0x4a5660, cloth: 0x8a9099,
    taunts: ['Form 12-B: assault.', 'Your complaint has been denied.', 'Present your shield. You have none.'],
  },

  /* --- the one that makes the room worse --------------------------------- */
  summoner: {
    name: 'Talent Acquisition', hp: 36, speed: 2.4, damage: 6, radius: 0.5, xp: 24, credits: [10, 22],
    range: 2.2, attackCd: 2.0, windup: 0.7, aggro: 26, gore: 1.1, tell: 0xc08aff,
    turnRate: 3, keepAway: 8, summonEvery: 8, summonCap: 3,
    build: buildSummoner, skin: 0xc08aff, cloth: 0x2a2434,
    taunts: ['We are hiring.', 'Let me introduce the team.', 'Your application is on file.', 'Headcount is not a ceiling.'],
  },

  /* --- ranged, slow, wet ------------------------------------------------- */
  spitter: {
    name: 'Bile Clerk', hp: 30, speed: 2.3, damage: 12, radius: 0.5, xp: 20, credits: [6, 14],
    range: 12, attackCd: 2.6, windup: 0.85, aggro: 22, gore: 1.2, tell: 0x9bff5a,
    ranged: true, projectileSpeed: 7, splash: true,   // combat owns projectile flight; it lobs by being slow
    build: buildSpitter, skin: 0x7a9450, cloth: 0x9bff5a,
    taunts: ['Filed under "unpleasant".', 'This one is from the whole team.', 'Open wide.'],
  },

  /* --- heavy, telegraphed, unforgiving ----------------------------------- */
  executioner: {
    name: 'Severance Officer', hp: 96, speed: 1.85, damage: 24, radius: 0.9, xp: 34, credits: [12, 26],
    range: 3.2, attackCd: 2.6, windup: 1.05, aggro: 18, gore: 2.0, heavy: true, tell: 0xff4a2a,
    turnRate: 3.2, slamRadius: 3.5, slamMult: 1.15, leash: 15,
    build: buildExecutioner, skin: 0x4a3c40, cloth: 0x7a7a84,
    taunts: ['Your severance is approved.', 'Hold still. It is faster.', 'This meeting could have been an email.'],
  },

  boss: {
    name: 'Floor Warden', hp: 320, speed: 3.0, damage: 22, radius: 1.1, xp: 140, credits: [40, 90],
    range: 3.4, attackCd: 1.5, windup: 0.55, aggro: 40, gore: 2.4, heavy: true, boss: true,
    build: buildBoss, skin: 0x4a2a4a, cloth: 0xffc040, tell: 0xffc040,
    taunts: ['THE FLOOR IS MINE.', 'Descend and be forgotten.', 'You were promised nothing.'],
  },
};

/* ---------------------------------------------------------------- elites */

/* Elites used to just be bigger. Now they are one of three problems. */
export const ELITE_MODS = {
  armored: { name: 'Armored', tint: 0x8a96a8, tintAmount: 0.55, hpMult: 1.15, dmgMult: 1.0, speedMult: 1.0, flatReduction: 8 },
  volatile: { name: 'Volatile', tint: 0xff6a2a, tintAmount: 0.5, hpMult: 0.9, dmgMult: 1.0, speedMult: 1.0 },
  quick: { name: 'Quick', tint: 0x3affff, tintAmount: 0.45, hpMult: 0.85, dmgMult: 0.95, speedMult: 1.4 },
};

const ELITE_KEYS = Object.keys(ELITE_MODS);
function pickEliteMod() { return ELITE_KEYS[Math.floor(Math.random() * ELITE_KEYS.length)]; }

/* ------------------------------------------------------------- theme map */

/* themes.js (another lane) only lists base kinds. Rather than edit it, a spawn
   of a base kind has a 25% chance to become that kind's themed upgrade once the
   floor is deep enough: floor-3 squatters bring slabs, floor-6 squatters bring
   friends. The deepest entry reached is eligible; among those, it is random. */
export const MOB_UPGRADES = {
  squatter: [[3, 'shielder'], [6, 'summoner']],
  rat: [[2, 'charger'], [5, 'spitter']],
  mannequin: [[3, 'charger'], [5, 'shielder']],
  caster: [[3, 'spitter'], [6, 'summoner']],
  drone: [[3, 'spitter'], [7, 'executioner']],
  spore: [[4, 'summoner'], [6, 'spitter']],
  brute: [[5, 'executioner'], [7, 'shielder']],
};
const UPGRADE_CHANCE = 0.25;

/* ---------------------------------------------------------------- mob */

export class Mob {
  constructor({ kind, pos, world, scene, floorIndex = 1, elite = false, manager = null }) {
    const def = MOB_KINDS[kind];
    this.id = uid++;
    this.kind = kind;
    this.def = def;
    this.world = world;
    this.manager = manager;
    this.floorIndex = floorIndex;

    // `elite` may be true (roll a modifier) or the modifier's name
    this.mod = !elite ? null : (typeof elite === 'string' && ELITE_MODS[elite] ? elite : pickEliteMod());
    this.elite = !!elite;
    const mod = this.mod ? ELITE_MODS[this.mod] : null;

    const scale = 1 + (floorIndex - 1) * 0.18;
    const eliteHp = this.elite ? 1.9 * (mod?.hpMult ?? 1) : 1;
    this.maxHp = Math.round(def.hp * scale * eliteHp);
    this.hp = this.maxHp;
    this.damage = Math.round(def.damage * (1 + (floorIndex - 1) * 0.13) * (this.elite ? 1.35 : 1) * (mod?.dmgMult ?? 1));
    this.speed = def.speed * (this.elite ? 1.06 : 1) * (mod?.speedMult ?? 1);
    this.radius = def.radius * (this.elite ? 1.12 : 1);
    this.pos = new THREE.Vector3(pos.x, 0, pos.z);
    this.vel = new THREE.Vector3();
    this.knock = new THREE.Vector3();
    this.state = 'idle';
    this.stateT = 0;
    this.attackT = 0;
    this.windupT = 0;
    this.windupMax = 0;
    this.staggerT = 0;
    this.path = null;
    this.pathT = 0;
    this.dead = false;
    this.now = 0;
    this.summonT = def.summonEvery ? 2.5 : 0;
    this.adds = [];
    this.phase = 0;
    this.leashing = false;
    this.bossCd = 0;
    this.tellOn = false;
    this.tellFrac = 0;
    this.ringT = 0;
    this.ringMax = 0;
    this.shieldFlash = 0;
    this.forwardX = 0;
    this.forwardZ = 1;
    this.facing = Math.random() * Math.PI * 2;
    this.home = this.pos.clone();
    this.wander = new THREE.Vector3(pos.x, 0, pos.z);
    this._mv = { x: 0, z: 0 };
    this._playerPos = null;

    const c = { skin: def.skin, cloth: def.cloth };
    this.mesh = def.build(c);
    this.mesh.position.copy(this.pos);
    this.baseScale = this.elite ? 1.1 : 1;
    this.mesh.scale.setScalar(this.baseScale);

    if (this.elite) {
      const aura = new THREE.Mesh(
        new THREE.TorusGeometry(0.7, 0.035, 4, 18),
        neonMaterial(mod.tint, 2.2),
      );
      aura.rotation.x = Math.PI / 2;
      aura.position.y = 0.08;
      aura.userData.noTint = true;
      this.mesh.add(aura);
      this.aura = aura;
      this.applyTint(mod.tint, mod.tintAmount);
      if (this.mod === 'volatile') {
        const core = new THREE.Mesh(new THREE.SphereGeometry(0.13, 7, 6), neonMaterial(0xff8a3a, 3));
        core.position.set(0, def.heavy ? 1.6 : 1.0, 0);
        core.userData.noTint = true;
        this.mesh.add(core);
        this.core = core;
      }
    }

    // Every mob gets a windup ring at its feet. It is the whole telegraph
    // language of the game, so it is not optional and not per-kind art.
    this.tellMat = new THREE.MeshBasicMaterial({
      color: def.tell ?? 0xff6040, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.tell = new THREE.Mesh(TELL_GEO, this.tellMat);
    this.tell.rotation.x = -Math.PI / 2;
    this.tell.position.y = 0.06;
    this.tell.scale.setScalar(def.radius * 2.2);
    this.tell.userData.noTint = true;
    this.mesh.add(this.tell);

    // Small mobs are the same value as the floor at range: an inverted-hull rim
    // gives every one of them a lit outline for the cost of one extra mesh.
    const rimSrc = this.mesh.userData.rim;
    if (rimSrc && def.radius <= 0.6 && !def.boss) {
      this.rimMat = new THREE.MeshBasicMaterial({
        color: def.tell ?? 0xffa040, side: THREE.BackSide, transparent: true,
        opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const rim = new THREE.Mesh(rimSrc.geometry, this.rimMat);
      rim.scale.copy(rimSrc.scale).multiplyScalar(1.09);
      rim.position.copy(rimSrc.position);
      rim.rotation.copy(rimSrc.rotation);
      rim.userData.noTint = true;
      this.mesh.add(rim);
    }

    // health bar sprite
    this.hpBar = makeHpBar();
    this.hpBar.position.y = (def.boss ? 5.6 : def.heavy ? 2.8 : 1.9);
    if (def.boss) this.hpBar.scale.set(3.4, 0.34, 1);
    this.mesh.add(this.hpBar);
    scene.add(this.mesh);
    this.scene = scene;
  }

  get alive() { return !this.dead && this.hp > 0; }

  /* ------------------------------------------------------------ tinting */

  /* Clone this mob's materials once, then lerp their colour toward `hex`.
     Cloning matters: the base materials come from a shared cache, and tinting
     an enraged boss must not turn every other mob on the floor red. */
  applyTint(hex, amount = 0.5) {
    if (!this._mats) {
      this._mats = [];
      this.mesh.traverse((o) => {
        if (!o.isMesh || o.userData.noTint || o === this.tell || o === this.ring) return;
        const m = o.material.clone();
        m.userData.baseColor = m.color.clone();
        o.material = m;
        this._mats.push(m);
      });
    }
    const target = new THREE.Color(hex);
    for (const m of this._mats) m.color.copy(m.userData.baseColor).lerp(target, amount);
  }

  /* -------------------------------------------------------------- taunts */

  say(line = null) {
    const bank = this.def.taunts;
    if (!bank || !bank.length) return;
    if (this.now < (this._sayT || 0)) return;
    this._sayT = this.now + 7 + Math.random() * 6;
    bus.emit('mob:taunt', { mob: this, line: line || bank[Math.floor(Math.random() * bank.length)] });
  }

  /* Waffle owns the other end of this: she parks herself in front of something
     and makes it her problem. `seconds` is on the mob's own clock. */
  taunt(target, seconds = 5) {
    if (!target || this.def.boss) return false;
    this.tauntBy = { target, until: this.now + seconds };
    this.say();
    return true;
  }

  activeTaunt() {
    return this.tauntBy && this.now < this.tauntBy.until ? this.tauntBy : null;
  }

  /* ------------------------------------------------------- steering */

  /* Walk toward a world point, pathing around corners and shoving away from
     neighbours. Writes into a reused {x,z} so a crowded room allocates nothing. */
  steerTo(dt, tx, tz, others, speedScale = 1) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    let mx = (dx / dist) * this.speed * speedScale;
    let mz = (dz / dist) * this.speed * speedScale;
    const los = this.world.collision.lineOfSight(this.pos.x, this.pos.z, tx, tz);
    if (!los || dist > 9) {
      this.pathT -= dt;
      if (this.pathT <= 0) {
        this.path = this.world.collision.findPath(this.pos.x, this.pos.z, tx, tz);
        this.pathT = 0.55 + Math.random() * 0.25;
      }
      if (this.path && this.path.length) {
        const wp = this.path[0];
        const pdx = wp.x - this.pos.x, pdz = wp.z - this.pos.z;
        const pd = Math.hypot(pdx, pdz);
        if (pd < 0.7) this.path.shift();
        else { mx = (pdx / pd) * this.speed * speedScale; mz = (pdz / pd) * this.speed * speedScale; }
      }
    }
    for (const o of others) {
      if (o === this || o.dead) continue;
      const ox = this.pos.x - o.pos.x, oz = this.pos.z - o.pos.z;
      const od2 = ox * ox + oz * oz;
      const minD = this.radius + o.radius + 0.25;
      if (od2 > 0.0001 && od2 < minD * minD) {
        const od = Math.sqrt(od2);
        mx += (ox / od) * this.speed * 0.9;
        mz += (oz / od) * this.speed * 0.9;
      }
    }
    // never let separation turn into a sprint
    const ml = Math.hypot(mx, mz);
    const cap = this.speed * 1.6;
    if (ml > cap) { mx = (mx / ml) * cap; mz = (mz / ml) * cap; }
    this._mv.x = mx; this._mv.z = mz;
    return this._mv;
  }

  /* ------------------------------------------------------------------ AI */
  update(dt, playerPos, others) {
    if (this.dead) return;
    this.now += dt;
    this.stateT += dt;
    this.attackT = Math.max(0, this.attackT - dt);
    this.staggerT = Math.max(0, this.staggerT - dt);
    this.summonT = Math.max(0, this.summonT - dt);
    this.bossCd = Math.max(0, this.bossCd - dt);
    this._playerPos = playerPos;

    if (this.def.boss) { this.updateBoss(dt, playerPos, others); return; }

    const taunt = this.activeTaunt();
    const targetPos = taunt?.target?.pos || taunt?.pos || playerPos;
    const targetObj = taunt?.target || null;

    const dx = targetPos.x - this.pos.x;
    const dz = targetPos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const los = this.world.collision.lineOfSight(this.pos.x, this.pos.z, targetPos.x, targetPos.z);

    // wake up
    if (this.state === 'idle' && dist < this.def.aggro && los) {
      this.state = 'chase';
      this.stateT = 0;
      bus.emit('mob:aggro', { mob: this });
      this.say();
    }

    if (this.staggerT > 0) {
      this.mesh.position.x += this.knock.x * dt;
      this.mesh.position.z += this.knock.z * dt;
      this.knock.multiplyScalar(0.86);
      this.pos.copy(this.mesh.position);
      this.animate(dt, 0);
      return;
    }

    let moveX = 0, moveZ = 0;
    this.tellOn = false;

    // heavies fight where they stand: past the leash they walk back instead of
    // following you across the floor
    if (this.def.leash) {
      const homeD = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
      if (homeD > this.def.leash && (this.state === 'chase' || this.state === 'windup' || this.state === 'attack')) {
        this.state = 'return';
        this.stateT = 0;
        this.returnT = 0;
      }
    }

    switch (this.state) {
      case 'idle': {
        if (this.stateT > 1.6) {
          const a = Math.random() * Math.PI * 2;
          this.wander.set(this.home.x + Math.cos(a) * 3, 0, this.home.z + Math.sin(a) * 3);
          this.state = 'wander';
          this.stateT = 0;
        }
        break;
      }
      case 'wander': {
        const wdx = this.wander.x - this.pos.x, wdz = this.wander.z - this.pos.z;
        const wd = Math.hypot(wdx, wdz);
        if (wd < 0.6 || this.stateT > 3.5) { this.state = 'idle'; this.stateT = 0; break; }
        moveX = (wdx / wd) * this.speed * 0.4;
        moveZ = (wdz / wd) * this.speed * 0.4;
        break;
      }
      case 'chase': {
        // the summoner never closes; it backs off and works the phones
        if (this.def.keepAway && dist < this.def.keepAway) {
          moveX = -(dx / dist) * this.speed;
          moveZ = -(dz / dist) * this.speed;
          break;
        }
        // summoners channel instead of swinging
        if (this.def.summonEvery) {
          if (this.summonT <= 0 && this.aliveAdds() < this.def.summonCap) {
            this.state = 'summon';
            this.stateT = 0;
            this.windupMax = 1.1;
            this.windupT = this.windupMax;
            break;
          }
          if (dist > this.def.keepAway + 2) {
            const mv = this.steerTo(dt, targetPos.x, targetPos.z, others);
            moveX = mv.x; moveZ = mv.z;
          }
          break;
        }
        // the charger lines up a 6m lunge rather than a polite swing
        if (this.def.charge && this.attackT <= 0 && dist < this.def.chargeRange && los) {
          this.state = 'lungeWindup';
          this.stateT = 0;
          this.windupMax = this.def.windup;
          this.windupT = this.windupMax;
          this.say();
          break;
        }
            // the executioner commits to an overhead slam, and only a slam
        if (this.def.slamRadius) {
          if (this.attackT <= 0 && dist <= this.def.range) {
            this.state = 'slamWindup';
            this.stateT = 0;
            this.windupMax = this.def.windup;
            this.windupT = this.windupMax;
            break;
          }
          if (dist > this.def.range * 0.9) {
            const mv2 = this.steerTo(dt, targetPos.x, targetPos.z, others);
            moveX = mv2.x; moveZ = mv2.z;
          }
          break;
        }
        const stopDist = this.def.ranged ? this.def.range * 0.6 : this.def.range * 0.8;
        if (dist <= stopDist) {
          this.state = 'windup';
          this.stateT = 0;
          this.windupMax = this.def.windup;
          this.windupT = this.windupMax;
          break;
        }
        const mv = this.steerTo(dt, targetPos.x, targetPos.z, others);
        moveX = mv.x; moveZ = mv.z;
        break;
      }
      case 'windup': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / Math.max(0.001, this.windupMax);
        this.windupT -= dt;
        if (this.windupT <= 0) {
          this.state = 'attack';
          this.stateT = 0;
          if (this.def.ranged) {
            bus.emit('mob:shoot', { mob: this, target: targetPos.clone(), def: this.def });
          } else if (dist <= this.def.range + 0.6) {
            this.strike(targetObj);
          }
        }
        break;
      }
      case 'attack': {
        if (this.stateT > 0.18) {
          this.state = 'chase';
          this.stateT = 0;
          this.attackT = this.def.attackCd;
        }
        break;
      }
      case 'lungeWindup': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / Math.max(0.001, this.windupMax);
        this.windupT -= dt;
        // keep re-aiming during the windup so the tell is honest, then commit
        this.facing = Math.atan2(dx, dz);
        if (this.windupT <= 0) {
          this.lungeDir = { x: dx / dist, z: dz / dist };
          this.lungeLeft = this.def.chargeDist;
          this.lungeHit = false;
          this.state = 'lunge';
          this.stateT = 0;
          bus.emit('fx:spark', { pos: this.pos.clone().setY(0.6), color: this.def.tell });
        }
        break;
      }
      case 'lunge': {
        const step = this.def.chargeSpeed * dt;
        moveX = this.lungeDir.x * this.def.chargeSpeed;
        moveZ = this.lungeDir.z * this.def.chargeSpeed;
        this.lungeLeft -= step;
        this.facing = Math.atan2(this.lungeDir.x, this.lungeDir.z);
        this.tellOn = true;
        this.tellFrac = 0.6;
        if (!this.lungeHit && dist <= this.radius + 0.9) {
          this.lungeHit = true;
          this.strike(targetObj);
        }
        if (this.lungeLeft <= 0) {
          this.state = 'chase';
          this.stateT = 0;
          this.attackT = this.def.attackCd;
        }
        break;
      }
      case 'stun': {
        // it hit a wall at full speed. It is not okay.
        if (this.stateT > 1) {
          this.state = 'chase';
          this.stateT = 0;
          this.attackT = this.def.attackCd * 0.6;
        }
        break;
      }
      case 'summon': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / Math.max(0.001, this.windupMax);
        this.windupT -= dt;
        if (this.windupT <= 0) {
          this.doSummon();
          this.state = 'chase';
          this.stateT = 0;
          this.summonT = this.def.summonEvery;
        }
        break;
      }
      case 'slamWindup': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / Math.max(0.001, this.windupMax);
        this.windupT -= dt;
        this.facing = Math.atan2(dx, dz);
        if (this.windupT <= 0) {
          this.state = 'slam';
          this.stateT = 0;
          this.slam(dist, targetObj);
        }
        break;
      }
      case 'slam': {
        if (this.stateT > 0.55) {
          this.state = 'chase';
          this.stateT = 0;
          this.attackT = this.def.attackCd;
        }
        break;
      }
      case 'flee': {
        moveX = -(dx / dist) * this.speed * 1.2;
        moveZ = -(dz / dist) * this.speed * 1.2;
        if (this.stateT > 3.5) { this.state = 'chase'; this.stateT = 0; }
        break;
      }
      case 'return': {
        this.returnT = (this.returnT || 0) + dt;
        const hdx = this.home.x - this.pos.x;
        const hdz = this.home.z - this.pos.z;
        const hd = Math.hypot(hdx, hdz) || 0.0001;
        if (hd < 1.6 || this.returnT > 12) {
          this.state = 'idle';
          this.stateT = 0;
          this.returnT = 0;
          break;
        }
        const mv = this.steerTo(dt, this.home.x, this.home.z, others);
        moveX = mv.x; moveZ = mv.z;
        break;
      }
      default: break;
    }

    this.moveStep(dt, moveX, moveZ, dist, dx, dz);
    this.animate(dt, Math.hypot(moveX, moveZ) / Math.max(1, this.speed));
  }

  /* Shared movement + facing so the base AI and the boss agree on how to walk. */
  moveStep(dt, moveX, moveZ, dist, dx, dz) {
    let hitWall = false;
    if (moveX || moveZ) {
      const mv = this.world.collision.moveCircle(
        this.pos.x, this.pos.z, moveX * dt, moveZ * dt, this.radius,
      );
      hitWall = !!(mv.hitX || mv.hitZ);
      if (hitWall && this.state === 'chase') this.pathT = 0;
      this.pos.x = mv.x; this.pos.z = mv.z;
      this.mesh.position.x = mv.x;
      this.mesh.position.z = mv.z;
    }
    // a lunge that meets a wall ends the lunge
    if (this.state === 'lunge' && hitWall) {
      this.state = 'stun';
      this.stateT = 0;
      this.knock.set(-this.lungeDir.x * 3.5, 0, -this.lungeDir.z * 3.5);
      bus.emit('fx:spark', { pos: this.pos.clone().setY(0.9), color: this.def.tell });
      bus.emit('sfx', { name: 'impact' });
      bus.emit('ui:hitmarker', { crit: false });
    }

    if (this.state === 'lunge') this.facing = Math.atan2(this.lungeDir.x, this.lungeDir.z);
    // a slab belongs between the crawler and the mob, even while it backpedals
    else if (this.def.shieldFront && dist < 24) this.facing = Math.atan2(dx, dz);
    else if (moveX || moveZ) this.facing = Math.atan2(moveX, moveZ);
    else if (dist < 24) this.facing = Math.atan2(dx, dz);
    // Turn-rate limited: a shielder is deliberately slow to pivot so flanking works.
    let da = ((this.facing - this.mesh.rotation.y + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const maxTurn = (this.def.turnRate ?? 14) * dt;
    if (da > maxTurn) da = maxTurn; else if (da < -maxTurn) da = -maxTurn;
    this.mesh.rotation.y += da;
    this.forwardX = Math.sin(this.mesh.rotation.y);
    this.forwardZ = Math.cos(this.mesh.rotation.y);
  }

  /* One melee landing. A taunted mob hits the cat directly: mob:melee is
     resolved by combat.js against the crawler only, so routing a tanking hit
     through it would damage the wrong person. */
  strike(targetObj) {
    if (targetObj && typeof targetObj.takeDamage === 'function') {
      targetObj.takeDamage(this.damage, this.pos);
      bus.emit('fx:impact', {
        pos: new THREE.Vector3(targetObj.pos.x, 0.8, targetObj.pos.z),
        dir: new THREE.Vector3(0, 1, 0), gore: 0.35,
      });
      bus.emit('sfx', { name: 'hit' });
      return;
    }
    bus.emit('mob:melee', { mob: this, damage: this.damage });
  }

  aliveAdds() {
    let n = 0;
    for (const m of this.adds) if (m.alive) n++;
    return n;
  }

  doSummon() {
    const mgr = this.manager;
    if (!mgr) return;
    const n = 1 + (Math.random() < 0.45 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const spot = this.world.collision.nearestWalkable(
        this.pos.x + Math.cos(a) * 2.2, this.pos.z + Math.sin(a) * 2.2, 6,
      );
      if (!spot) continue;
      const add = mgr.spawn('rat', spot, { noUpgrade: true });
      this.adds.push(add);
    }
    // keep the roster small: dead adds are dropped rather than accumulated
    this.adds = this.adds.filter((m) => m.alive);
    bus.emit('fx:spark', { pos: this.pos.clone().setY(1.4), color: this.def.tell });
    bus.emit('sfx', { name: 'enemyshoot' });
  }

  /* The shockwave ring. One mesh per mob that needs one, scaled out and faded. */
  ringAt(radius, color = null) {
    if (!this.ring) {
      this.ringMat = new THREE.MeshBasicMaterial({
        color: color ?? this.def.tell ?? 0xff6040, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending,
      });
      this.ring = new THREE.Mesh(RING_GEO, this.ringMat);
      this.ring.rotation.x = -Math.PI / 2;
      this.ring.position.y = 0.08;
      this.ring.userData.noTint = true;
      this.mesh.add(this.ring);
    }
    this.ringT = 0.5;
    this.ringMax = radius;
  }

  slam(dist, targetObj) {
    this.ringAt(this.def.slamRadius || 4);
    bus.emit('fx:impact', {
      pos: new THREE.Vector3(this.pos.x, 0.5, this.pos.z),
      dir: new THREE.Vector3(0, 1, 0), gore: 1.4,
    });
    bus.emit('sfx', { name: 'carnage' });
    bus.emit('sfx', { name: 'hit', heavy: true });
    const mult = this.def.slamMult ?? 1;
    if (targetObj) {
      const d = Math.hypot(targetObj.pos.x - this.pos.x, targetObj.pos.z - this.pos.z);
      if (d <= (this.def.slamRadius || 4)) this.strike(targetObj);
    } else if (dist <= (this.def.slamRadius || 4)) {
      bus.emit('mob:melee', { mob: this, damage: Math.round(this.damage * mult) });
    }
  }

  /* ---------------------------------------------------------------- boss */

  updateBoss(dt, playerPos, others) {
    const dx = playerPos.x - this.pos.x;
    const dz = playerPos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const los = this.world.collision.lineOfSight(this.pos.x, this.pos.z, playerPos.x, playerPos.z);

    // phases only ever advance while the fight is on. Healing on a leash never
    // walks the phase back: that is what resetEncounter() is for.
    const frac = this.hp / this.maxHp;
    const computedPhase = frac > 0.6 ? 1 : frac > 0.3 ? 2 : 3;
    if (computedPhase > this.phase) this.enterPhase(computedPhase);
    const phase = this.phase || 1;

    if (this.state === 'idle' && dist < this.def.aggro && los) {
      this.state = 'chase';
      this.stateT = 0;
      bus.emit('mob:aggro', { mob: this });
      this.say();
    }

    // leash: the Warden fights where the stairs are. Drag it off its room and
    // it walks home and heals. Hysteresis, or it thrashes on the boundary line.
    const homeD = Math.hypot(this.pos.x - this.home.x, this.pos.z - this.home.z);
    const playerHomeD = Math.hypot(playerPos.x - this.home.x, playerPos.z - this.home.z);
    if (this.leashing) {
      if (homeD <= 2.5 || playerHomeD <= 13) this.leashing = false;
    } else if (homeD > 14 && playerHomeD > 14) {
      this.leashing = true;
    }
    if (this.leashing) {
      this.leashHome(dt, others);
      this.animate(dt, 0.6);
      return;
    }

    if (this.staggerT > 0) {
      this.mesh.position.x += this.knock.x * dt;
      this.mesh.position.z += this.knock.z * dt;
      this.knock.multiplyScalar(0.86);
      this.pos.copy(this.mesh.position);
      this.animate(dt, 0);
      return;
    }

    let moveX = 0, moveZ = 0;
    this.tellOn = false;
    const speedScale = phase === 1 ? 0.82 : phase === 2 ? 1.0 : 1.32;
    const rooted = this.state === 'sweepWindup' || this.state === 'slamWindup'
      || this.state === 'shockWindup' || this.state === 'sweep' || this.state === 'slam';

    switch (this.state) {
      case 'idle': break;
      case 'chase': {
        if (!rooted) {
          if (dist > 3.4) {
            const mv = this.steerTo(dt, playerPos.x, playerPos.z, others, speedScale);
            moveX = mv.x; moveZ = mv.z;
          }
          if (this.attackT <= 0) {
            if (phase === 3 && dist < 6.5) {
              this.state = 'slamWindup'; this.stateT = 0; this.windupMax = 0.85; this.windupT = 0.85;
              this.say();
            } else if (phase >= 2 && this.bossCd <= 0 && dist < 15) {
              this.state = 'shockWindup'; this.stateT = 0; this.windupMax = 0.7; this.windupT = 0.7;
            } else if (dist <= 4.4) {
              this.state = 'sweepWindup'; this.stateT = 0; this.windupMax = 0.5; this.windupT = 0.5;
            }
          }
        }
        break;
      }
      case 'sweepWindup': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / 0.5;
        this.windupT -= dt;
        if (this.windupT <= 0) {
          this.state = 'sweep'; this.stateT = 0;
          this.ringAt(4.4);
          bus.emit('fx:impact', {
            pos: new THREE.Vector3(this.pos.x, 1.4, this.pos.z),
            dir: new THREE.Vector3(0, 1, 0), gore: 1.1,
          });
          bus.emit('sfx', { name: 'hit', heavy: true });
          if (dist <= 4.4) bus.emit('mob:melee', { mob: this, damage: this.damage });
        }
        break;
      }
      case 'sweep': {
        if (this.stateT > 0.5) { this.state = 'chase'; this.stateT = 0; this.attackT = this.def.attackCd; }
        break;
      }
      case 'shockWindup': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / 0.7;
        this.windupT -= dt;
        if (this.windupT <= 0) {
          this.state = 'shock'; this.stateT = 0;
          this.bossCd = 7;
          // slow enough to walk around: this is the phase-2 dodge test
          bus.emit('mob:shoot', {
            mob: this, target: playerPos.clone(),
            def: { projectileSpeed: 10, splash: true, name: 'Shockwave' },
          });
        }
        break;
      }
      case 'shock': {
        if (this.stateT > 0.4) { this.state = 'chase'; this.stateT = 0; this.attackT = this.def.attackCd * 0.8; }
        break;
      }
      case 'slamWindup': {
        this.tellOn = true;
        this.tellFrac = 1 - Math.max(0, this.windupT) / 0.85;
        this.windupT -= dt;
        this.facing = Math.atan2(dx, dz);
        if (this.windupT <= 0) {
          this.state = 'slam'; this.stateT = 0;
          this.bossCd = 5;
          this.ringAt(5);
          bus.emit('fx:impact', {
            pos: new THREE.Vector3(this.pos.x, 0.4, this.pos.z),
            dir: new THREE.Vector3(0, 1, 0), gore: 2,
          });
          bus.emit('sfx', { name: 'carnage' });   // the loudest thing in the mix
          bus.emit('sfx', { name: 'hit', heavy: true });
          if (dist <= 5) bus.emit('mob:melee', { mob: this, damage: Math.round(this.damage * 1.35) });
        }
        break;
      }
      case 'slam': {
        if (this.stateT > 0.7) { this.state = 'chase'; this.stateT = 0; this.attackT = this.def.attackCd; }
        break;
      }
      case 'stun': {
        if (this.stateT > 1) { this.state = 'chase'; this.stateT = 0; }
        break;
      }
      default: break;
    }

    this.moveStep(dt, moveX, moveZ, dist, dx, dz);

    // phase 3 pulses: the audience should be able to tell from the silhouette
    if (phase === 3) this.applyTint(BOSS_TINT, 0.45 + 0.2 * Math.abs(Math.sin(this.now * 5)));
    this.animate(dt, Math.hypot(moveX, moveZ) / Math.max(1, this.speed));
  }

  leashHome(dt, others) {
    this.state = 'return';
    const dx = this.home.x - this.pos.x;
    const dz = this.home.z - this.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    if (d > 2) {
      const mv = this.steerTo(dt, this.home.x, this.home.z, others, 1.15);
      this.moveStep(dt, mv.x, mv.z, d, dx, dz);
    } else {
      this.state = 'idle';
      this.stateT = 0;
    }
    // slow reset, so running away is a strategy and not a free heal
    if (this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.04 * dt);
      if (this.hp >= this.maxHp) this.resetEncounter();
    }
  }

  /* Back at full health the fight starts over cleanly: phase 1, no enrage tint,
     no leftover adds. Announced once, so a listener never guesses. */
  resetEncounter() {
    this.phase = 1;
    this.bossCd = 0;
    this.ringT = 0;
    if (this._mats) this.applyTint(0xffffff, 0);
    this.clearAdds();
    bus.emit('mob:bossphase', { phase: 1, mob: this, reset: true });
  }

  clearAdds() {
    for (const a of this.adds) {
      if (a.dead) continue;
      a.dead = true;
      a.hp = 0;
      this.scene.remove(a.mesh);
    }
    this.adds.length = 0;
  }

  enterPhase(phase) {
    if (phase <= this.phase) return;   // one event per threshold, never a repeat
    this.phase = phase;

    if (phase === 1) {
      bus.emit('mob:bossphase', { phase: 1, mob: this });
      return;
    }
    if (phase === 2) {
      this.applyTint(0xff3020, 0.45);
      this.say();
      bus.emit('mob:bossphase', { phase: 2, mob: this });
      bus.emit('sfx', { name: 'hypeup' });
      this.spawnAdds(2);
      this.bossCd = 1.2;   // the shockwave arrives early enough to be the phase's lesson
      return;
    }
    // phase 3
    this.applyTint(BOSS_TINT, 0.7);
    this.say();
    bus.emit('mob:bossphase', { phase: 3, mob: this });
    bus.emit('sfx', { name: 'carnage' });
    this.spawnAdds(1);
  }

  spawnAdds(n) {
    const mgr = this.manager;
    if (!mgr) return;
    const kinds = ['rat', 'squatter', 'charger'];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const spot = this.world.collision.nearestWalkable(
        this.pos.x + Math.cos(a) * 3.2, this.pos.z + Math.sin(a) * 3.2, 7,
      );
      if (!spot) continue;
      const add = mgr.spawn(kinds[i % kinds.length], spot, { noUpgrade: true });
      add.home.set(spot.x, 0, spot.z);
      this.adds.push(add);
    }
  }

  /* ------------------------------------------------------------- animate */

  animate(dt, moveFactor) {
    const ud = this.mesh.userData;
    this._animT = (this._animT || 0) + dt * (2 + moveFactor * 9);
    if (ud.arms) {
      const swing = this.state === 'windup' || this.state === 'slamWindup' ? -1.4
        : this.state === 'attack' || this.state === 'slam' ? 1.2 : 0;
      ud.arms[0].rotation.x = Math.sin(this._animT) * (0.2 + moveFactor * 0.5) + swing;
      ud.arms[1].rotation.x = -Math.sin(this._animT) * (0.2 + moveFactor * 0.5) + swing;
    }
    if (ud.hover) {
      this.mesh.position.y = 0.55 + Math.sin(this._animT * 0.8) * 0.08;
      if (ud.ring) ud.ring.rotation.z += dt * 3;
    } else {
      this.mesh.position.y = Math.abs(Math.sin(this._animT)) * 0.05 * moveFactor;
    }
    if (this.aura) this.aura.rotation.z += dt * 2;
    if (ud.crown) ud.crown.rotation.z += dt * 1.4;
    if (ud.chain) {
      // the bell swings against the walk, which is half of what makes it read
      ud.chain.rotation.z = Math.sin(this._animT * 0.9) * (0.12 + moveFactor * 0.25);
      ud.chain.rotation.x = Math.sin(this._animT * 1.3) * (0.08 + moveFactor * 0.2);
    }
    if (ud.orb) ud.orb.position.y = 1.1 + Math.sin(this._animT * 1.2) * 0.1;

    // the executioner's overhead rig: raised during the windup, then down hard
    if (ud.pivot) {
      const want = this.state === 'slamWindup' ? -1.35 : this.state === 'slam' ? 0.95 : -0.35;
      ud.pivot.rotation.x += (want - ud.pivot.rotation.x) * Math.min(1, dt * (this.state === 'slam' ? 18 : 8));
    }
    // summoner channelling: the ring spins up and swells
    if (ud.summonRing) {
      const channelling = this.state === 'summon';
      const s = channelling ? 1 + 0.25 * Math.sin(this.now * 14) : 1;
      ud.summonRing.scale.setScalar(s);
      ud.summonRing.rotation.z += dt * (channelling ? 9 : 1.6);
      ud.summonRing.rotation.x = 1.2 + (channelling ? Math.sin(this.now * 4) * 0.4 : 0);
      if (ud.summonOrb) ud.summonOrb.position.y = 1.34 + Math.sin(this.now * 6) * 0.03;
    }
    if (ud.fins) {
      const glow = this.state === 'lungeWindup' || this.state === 'lunge' ? 1 : 0.45;
      for (const f of ud.fins) f.scale.z = 0.6 + glow;
    }
    if (ud.sac) ud.sac.scale.setScalar(1 + Math.sin(this.now * 3) * 0.06);
    if (ud.shieldGlow) {
      this.shieldFlash = Math.max(0, this.shieldFlash - dt);
      ud.shieldGlow.material.opacity = Math.min(0.32, this.shieldFlash * 1.4);
    }
    if (this.core) this.core.scale.setScalar(1 + Math.sin(this.now * 9) * 0.25);

    // quick elites blink; the tell ring is the same colour so it reads as one thing
    if (this.mod === 'quick' && this._mats) {
      const pulse = 0.25 + 0.35 * Math.abs(Math.sin(this.now * 7));
      for (const m of this._mats) m.color.copy(m.userData.baseColor).lerp(QUICK_TINT, pulse);
    }

    // windup telegraph
    if (this.tellOn) {
      const f = Math.min(1, Math.max(0, this.tellFrac));
      this.tellMat.opacity = 0.2 + f * 0.7;
      this.tell.scale.setScalar(this.def.radius * 2.2 + f * this.def.radius * 1.6);
      this.tell.rotation.z += dt * 4;
      const grow = this.baseScale * (1 + 0.05 * f);
      this.mesh.scale.setScalar(grow);
    } else {
      this.tellMat.opacity = 0;
      if (Math.abs(this.mesh.scale.x - this.baseScale) > 0.001) this.mesh.scale.setScalar(this.baseScale);
    }

    // shockwave ring
    if (this.ring) {
      if (this.ringT > 0) {
        this.ringT = Math.max(0, this.ringT - dt);
        const f = 1 - this.ringT / 0.5;
        this.ring.scale.setScalar(Math.max(0.15, this.ringMax * f));
        this.ringMat.opacity = 0.85 * (1 - f);
      } else if (this.ringMat.opacity > 0) {
        this.ringMat.opacity = 0;
      }
    }

    if (this.hpBar) {
      // small, occluded by geometry, and it fades out with distance: a bar is
      // a hint, not a billboard the size of the room
      const pp = this._playerPos;
      const d = pp ? Math.hypot(pp.x - this.pos.x, pp.z - this.pos.z) : 0;
      const near = Math.max(0, Math.min(1, 1 - (d - 5) / 26));
      this.hpBar.visible = this.hp < this.maxHp && this.hp > 0 && near > 0.02;
      if (this.hpBar.visible) {
        updateHpBar(this.hpBar, this.hp / this.maxHp);
        const w = (this.def.boss ? 2.2 : 0.9) * (0.55 + near * 0.45);
        this.hpBar.scale.set(w, w * 0.12, 1);
        this.hpBar.material.opacity = Math.min(1, near * 1.6);
      }
      this.hpBar.quaternion.copy(this.world.cameraQuat || new THREE.Quaternion());
    }
  }

  /* -------------------------------------------------------------- combat */
  takeDamage(amount, { crit = false, source = 'melee', dir = null, overkill = 0 } = {}) {
    if (this.dead) return 0;
    let dmg = Math.max(1, Math.round(amount));

    // the shielder's slab: frontal hits lose 70%. Go around it.
    if (this.def.shieldFront && dir) {
      const dot = dir.x * this.forwardX + dir.z * this.forwardZ;
      if (dot < -0.34) {
        dmg = Math.max(1, Math.round(dmg * this.def.shieldFront));
        this.shieldFlash = 0.2;
        this.ringAt(1.2);
        bus.emit('fx:spark', {
          pos: new THREE.Vector3(
            this.pos.x + this.forwardX * 0.8, 1.2, this.pos.z + this.forwardZ * 0.8,
          ),
          color: this.def.tell,
        });
        bus.emit('sfx', { name: 'impact' });
      }
    }
    // armored is flat, not a percentage: poking it with a shoe does nothing
    if (this.mod === 'armored') dmg = Math.max(1, dmg - ELITE_MODS.armored.flatReduction);

    this.hp -= dmg;
    State.run.damageDealt += dmg;
    this.hpBar.visible = true;

    // hit reaction
    this.staggerT = Math.min(0.32, 0.06 + dmg / Math.max(20, this.maxHp) * 0.5);
    if (dir) {
      this.knock = new THREE.Vector3(dir.x, 0, dir.z).normalize().multiplyScalar(
        (CFG.combat.knockback * (this.def.heavy ? 0.35 : 1)) * (crit ? 1.5 : 1),
      );
    } else {
      this.knock = new THREE.Vector3();
    }

    // committed attacks are not interrupted by a poke; everything else is
    const committed = this.state === 'lunge' || this.state === 'lungeWindup'
      || this.state === 'slamWindup' || this.state === 'slam' || this.state === 'summon';
    if (!committed && this.state !== 'chase' && this.hp > 0) { this.state = 'chase'; this.stateT = 0; }

    bus.emit('combat:hit', { mob: this, damage: dmg, crit, source, pos: this.pos.clone(), overkill });
    if (this.hp <= 0) {
      this.die({ source, crit, overkill, dir });
      return dmg;
    }
    return dmg;
  }

  die({ source = 'melee', crit = false, dir = null } = {}) {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    const pos = this.pos.clone();
    this.scene.remove(this.mesh);

    State.run.kills += 1;
    addXp(this.def.xp);
    const credits = Math.round(this.def.credits[0] + Math.random() * (this.def.credits[1] - this.def.credits[0])) * (this.elite ? 2 : 1);
    addCredits(credits);

    // volatile elites detonate on death — area damage if you are still standing there
    if (this.mod === 'volatile') {
      const pp = this._playerPos || this.manager?.playerPos;
      bus.emit('fx:impact', { pos: pos.clone().setY(1.0), dir: new THREE.Vector3(0, 1, 0), gore: 1.6 });
      bus.emit('fx:spark', { pos: pos.clone().setY(1.0), color: 0xff8a3a });
      bus.emit('sfx', { name: 'carnage' });
      if (pp) {
        const d = Math.hypot(pp.x - pos.x, pp.z - pos.z);
        if (d < 4.5) bus.emit('mob:melee', { mob: this, damage: Math.round(this.damage * 1.4) });
      }
    }

    // hype: melee kills are more watchable than spell kills
    const base = source === 'melee' ? CFG.hype.killBase + CFG.hype.killMelee : CFG.hype.killBase + CFG.hype.killRanged;
    addHype(base * (this.def.boss ? 5 : this.elite ? 2 : 1), 'kill');
    addCarnage(this.def.gore * 14);

    // a corpse with pockets: Waffle's SWIPE order has something to steal
    if (!this.def.boss) {
      const pockets = Math.round(4 + Math.random() * 9) * (this.elite ? 2 : 1);
      this.manager?.dropCorpse(pos, pockets, this.elite ? 0xffc040 : 0xe8b64c);
    }

    bus.emit('mob:die', {
      mob: this, pos, credits, source, crit,
      gore: this.def.gore, boss: !!this.def.boss, elite: this.elite,
      dir: dir ? (dir.clone ? dir.clone() : new THREE.Vector3(dir.x || 0, 0, dir.z || 0)) : null,
    });
  }

  dispose() {
    this.scene.remove(this.mesh);
    if (this.hpBar) {
      this.hpBar.material.map?.dispose();
      this.hpBar.material.dispose();
    }
    if (this.tellMat) this.tellMat.dispose();
    if (this.ringMat) this.ringMat.dispose();
    if (this.rimMat) this.rimMat.dispose();
    this.mesh.traverse((o) => {
      if (o.geometry && !SHARED_GEO.has(o.geometry)) o.geometry.dispose();
    });
  }
}

/* ------------------------------------------------------------ hp bar */

/* One tiny canvas per mob. They used to share a texture, which meant every bar
   in the room showed the same health (and never the green one). */
function makeHpBar() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 16;
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
  const s = new THREE.Sprite(mat);
  s.scale.set(0.9, 0.11, 1);
  s.visible = false;
  s.userData.canvas = c;
  return s;
}

function updateHpBar(sprite, frac) {
  // redrawing a canvas every frame per mob is waste; only when it really moved
  if (Math.abs((sprite.userData.lastFrac ?? -1) - frac) < 0.01) return;
  sprite.userData.lastFrac = frac;
  const c = sprite.userData.canvas;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = frac > 0.5 ? '#4ade80' : frac > 0.25 ? '#facc15' : '#ef4444';
  ctx.fillRect(1, 1, (c.width - 2) * Math.max(0, frac), c.height - 2);
  sprite.material.map.needsUpdate = true;
}

/* ------------------------------------------------------------ manager */

export class MobManager {
  constructor({ scene, world }) {
    this.scene = scene;
    this.world = world;
    this.mobs = [];
    this.projectiles = [];
    this.corpses = [];
  }

  setWorld(world) {
    this.world = world;
    for (const m of this.mobs) m.world = world;
  }

  spawn(kind, pos, opts = {}) {
    // theme tables only know base kinds; deepen them per floor (see MOB_UPGRADES)
    if (!opts.noUpgrade && MOB_UPGRADES[kind]) {
      const eligible = MOB_UPGRADES[kind].filter(([f]) => State.floor >= f).map(([, k]) => k);
      if (eligible.length && Math.random() < UPGRADE_CHANCE) {
        kind = eligible[Math.floor(Math.random() * eligible.length)];
      }
    }
    const sp = this.world.collision.nearestWalkable(pos.x, pos.z) || pos;
    const mob = new Mob({
      kind, pos: sp, world: this.world, scene: this.scene,
      floorIndex: State.floor, manager: this, ...opts,
    });
    this.mobs.push(mob);
    bus.emit('mob:spawn', { mob });
    return mob;
  }

  get AliveCount() { return this.mobs.reduce((n, m) => n + (m.alive ? 1 : 0), 0); }

  /* A corpse is a little pile of credits. Waffle collects them on SWIPE; the
     crawler is far too important to pick up loose change himself. */
  dropCorpse(pos, credits, color = 0xe8b64c) {
    if (this.corpses.length >= 14) this.takeCorpse(this.corpses[0]);
    const mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13, 0),
      neonMaterial(color, 1.6),
    );
    mesh.position.set(pos.x, 0.18, pos.z);
    this.scene.add(mesh);
    this.corpses.push({ pos: new THREE.Vector3(pos.x, 0, pos.z), credits, mesh, t: 0 });
  }

  takeCorpse(corpse) {
    const i = this.corpses.indexOf(corpse);
    if (i < 0) return 0;
    this.corpses.splice(i, 1);
    this.scene.remove(corpse.mesh);
    corpse.mesh.geometry.dispose();
    return corpse.credits;
  }

  clearCorpses() {
    for (const c of this.corpses) {
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
    }
    this.corpses.length = 0;
  }

  clear() {
    for (const m of this.mobs) m.dispose();
    this.mobs.length = 0;
    for (const p of this.projectiles) p.mesh && this.scene.remove(p.mesh);
    this.projectiles.length = 0;
    this.clearCorpses();
  }

  update(dt, playerPos, cameraQuat) {
    this.world.cameraQuat = cameraQuat;
    this.playerPos = playerPos;
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (m.dead) { this.mobs.splice(i, 1); continue; }
      m.update(dt, playerPos, this.mobs);
      // far-away mobs get culled (they never properly die, they get forgotten)
      if (m.pos.distanceToSquared(playerPos) > 120 * 120) {
        m.dead = true;
        m.scene.remove(m.mesh);
        this.mobs.splice(i, 1);
      }
    }

    // corpses sink away after a while so a long run does not litter the floor
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.t += dt;
      c.mesh.rotation.y += dt * 1.6;
      c.mesh.position.y = 0.18 + Math.sin(c.t * 3) * 0.04;
      if (c.t > 40) this.takeCorpse(c);
    }
  }
}
