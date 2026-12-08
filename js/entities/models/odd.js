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
} from '../kit.js';

function mulHex(hex, f) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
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

/* ------------------------------------------------------------ mannequin */

/* A cast-plastic doll: tapered cast limbs, ten ball joints, and the hardware
   showing between them. The taper is what sells it — a mannequin's thigh is
   wide at the hip socket and pinches into the knee ball, and a limb of constant
   width reads as a pipe at 2m. */
function buildMannequin(c) {
  const rig = new Rig();
  const shell = creatureMat('plastic', { color: mulHex(c.skin, 0.74), roughness: 0.38, metalness: 0.05 });
  const jointM = creatureMat('plastic', { color: mulHex(c.skin, 0.36), roughness: 0.52, metalness: 0.1 });
  const red = creatureMat('cloth', { color: c.cloth });
  const glow = glowMat(c.cloth, 0.85);

  /* ---- torso: two cast shells with a ball waist between them ----------- */
  rig.part('root', lathe([[0.0008, 0.855], [0.092, 0.875], [0.13, 0.945], [0.147, 1.015],
    [0.134, 1.085], [0.105, 1.125], [0.0008, 1.135]], 18), shell, {});
  rig.part('root', sphere(0.083, 12, 9), jointM, { pos: [0, 1.155, 0] });      // waist ball
  rig.part('root', lathe([[0.0008, 1.172], [0.099, 1.185], [0.133, 1.25], [0.153, 1.325],
    [0.156, 1.388], [0.132, 1.432], [0.09, 1.455], [0.0008, 1.462]], 18), shell, {});
  // collar bone pinch and the ring where the neck casting meets the trunk
  rig.part('root', torus(0.072, 0.013, 5, 14), jointM, { pos: [0, 1.462, 0], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', cyl(0.046, 0.056, 0.11, 10), shell, { pos: [0, 1.515, 0.004] });
  for (const sgn of [1, -1]) {
    rig.part('root', sphere(0.073, 12, 9), jointM, { pos: [sgn * 0.152, 1.382, 0] });   // shoulder balls
  }

  /* ---- one red display sash, the only soft thing on the model ---------- */
  rig.part('root', tube([[0.128, 1.4, 0.055], [0.085, 1.32, 0.135], [-0.01, 1.19, 0.152],
    [-0.108, 1.06, 0.115], [-0.142, 0.985, 0.03]], 0.028, 12, 6), red, {});
  rig.part('root', blob(0.045, { sx: 1.3, sy: 0.8, sz: 0.7 }), red, { pos: [-0.146, 0.975, 0.055], rot: [0, 0, 0.4] });
  rig.part('root', tube([[-0.16, 0.955, 0.05], [-0.175, 0.86, 0.045], [-0.168, 0.79, 0.02]], 0.021, 8, 6), red, {});

  /* ---- head: featureless, seamed, with a moulded smile ----------------- */
  rig.node('head', 'root', { pos: [0, 1.552, 0.004] });
  rig.part('head', blob(0.132, { sx: 0.93, sy: 1.07, sz: 1.0, w: 18, h: 12 }), shell, { pos: [0, 0.105, 0] });
  rig.part('head', blob(0.09, { sx: 0.86, sy: 0.72, sz: 0.92 }), shell, { pos: [0, 0.016, 0.042] });   // chin

  // the moulding seam: a hairline over the crown and down the back of the
  // skull, not across the face, where it would read as a visor
  rig.part('head', torus(0.1295, 0.0042, 4, 24), jointM, { pos: [0, 0.104, 0], rot: [0, Math.PI / 2, 0], scale: [1, 1.07, 1] });
  // brow ridges and a nose: the two things that give a blank face a direction
  for (const sgn of [1, -1]) {
    // a shallow ledge, not a shelf: a wide brow blob reads as a cap peak
    rig.part('head', blob(0.04, { sx: 1.45, sy: 0.26, sz: 0.5 }), shell, { pos: [sgn * 0.049, 0.141, 0.1], rot: [0.12, sgn * 0.3, sgn * 0.12] });
  }
  rig.part('head', blob(0.023, { sx: 0.85, sy: 1.05, sz: 1.15 }), shell, { pos: [0, 0.074, 0.121] });
  // moulded smile line: darker plastic in a shallow groove, ends curled up
  rig.part('head', tube([[-0.058, 0.041, 0.1], [-0.032, 0.026, 0.115], [0, 0.021, 0.121],
    [0.032, 0.026, 0.115], [0.058, 0.041, 0.1]], 0.0055, 10, 5), jointM, {});
  // blank eyes: a recessed dark pit and two red points inside it
  for (const sgn of [1, -1]) {
    rig.part('head', blob(0.027, { sx: 1.0, sy: 0.85, sz: 0.34 }), jointM, { pos: [sgn * 0.049, 0.114, 0.109] });
    rig.part('head', sphere(0.0115, 8, 6), glow, { pos: [sgn * 0.049, 0.114, 0.118] });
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
    bone(rig, host, shell, [0, 0, 0], [0, -0.245, 0.004],
      { rTop: 0.058, rMid: 0.048, rBot: 0.039, belly: 0.56, seg: 12 });
    rig.part(host, sphere(0.058, 12, 10), jointM, { pos: [0, -0.245, 0.004] });
    bone(rig, host, shell, [0, -0.245, 0.004], [0, -0.462, 0.028],
      { rTop: 0.046, rMid: 0.04, rBot: 0.031, belly: 0.5, seg: 12 });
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
    bone(rig, name, shell, [0, 0, 0], [0, -0.32, 0.006],
      { rTop: 0.058, rMid: 0.064, rBot: 0.048, belly: 0.54, seg: 12 });
    rig.part(name, sphere(0.074, 12, 10), jointM, { pos: [0, -0.32, 0.006] });
    // shank: a slim calf that tapers to a narrow ankle
    bone(rig, name, shell, [0, -0.32, 0.006], [0, -0.735, 0.014],
      { rTop: 0.044, rMid: 0.056, rBot: 0.034, belly: 0.36, seg: 12 });
    rig.part(name, sphere(0.047, 12, 10), jointM, { pos: [0, -0.735, 0.014] });
    // ankle bone into the foot, so the shank does not end in mid-air
    bone(rig, name, shell, [0, -0.735, 0.014], [0, -0.885, 0.038],
      { rTop: 0.029, rMid: 0.033, rBot: 0.044, belly: 0.6, seg: 10 });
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

  const built = rig.build();
  const g = built.root;
  g.add(contactShadow(0.46, 0.5));
  g.userData.arms = arms;
  g.userData.legs = legs;
  g.userData.head = rig.nodes.get('head');
  g.userData.rim = null;
  return g;
}

/* ---------------------------------------------------------------- drone */

/* A hovering camera with attitude. Body at 1.5, everything else arranged round
   it: a ring that lives in its own node (the game spins it), four rotor pods,
   and a lit underside so it reads as flying rather than parked on a shelf. */
function buildDrone(c) {
  const rig = new Rig();
  const shell = creatureMat('steel', { color: mulHex(c.skin, 1.0), roughness: 0.42, metalness: 0.6 });
  const shellLo = creatureMat('steel', { color: mulHex(c.skin, 0.34), roughness: 0.52, metalness: 0.65 });
  const hazard = creatureMat('plastic', { color: 0xe0a81e, roughness: 0.45 });
  const glass = creatureMat('plastic', { color: 0x0d1216, roughness: 0.12, metalness: 0.3 });
  const cyan = glowMat(c.cloth, 1.15);
  const hot = hotMat(c.cloth, { emissive: c.cloth, intensity: 1.5, metalness: 0.3, roughness: 0.35 });

  /* ---- shell: a barrel housing with a lens on the front ---------------- */
  rig.part('root', lathe([[0.0008, 0], [0.13, 0.005], [0.185, 0.05], [0.205, 0.11],
    [0.203, 0.18], [0.185, 0.235], [0.13, 0.265], [0.0008, 0.27]], 18), shell,
  { pos: [0, 1.5, 0.0], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', blob(0.175, { sx: 1.0, sy: 1.0, sz: 0.9 }), shell, { pos: [0, 1.5, -0.035] });
  // dorsal spine plate and two cooling fins on the back, so the top is not bare
  rig.part('root', plate(0.2, 0.34, 0.035, 0.03, 0.012), shellLo, { pos: [0, 1.665, -0.03], rot: [-Math.PI / 2, 0, 0] });
  for (const sgn of [1, -1]) {
    rig.part('root', plate(0.03, 0.15, 0.016, 0.012, 0.004), shellLo, { pos: [sgn * 0.07, 1.69, -0.075], rot: [0.35, 0, sgn * 0.12] });
  }

  /* ---- lens: bezel, dark glass, glowing iris, catchlight --------------- */
  rig.part('root', cyl(0.118, 0.13, 0.035, 18), shellLo, { pos: [0, 1.5, 0.283], rot: [Math.PI / 2, 0, 0] });
  rig.part('root', torus(0.121, 0.019, 6, 20), shell, { pos: [0, 1.5, 0.301] });
  rig.part('root', sphere(0.1, 16, 10), glass, { pos: [0, 1.5, 0.272], scale: [1, 1, 0.4] });
  rig.part('root', sphere(0.06, 14, 10), cyan, { pos: [0, 1.5, 0.3], scale: [1, 1, 0.3] });
  rig.part('root', sphere(0.026, 10, 8), hot, { pos: [0, 1.5, 0.309], scale: [1, 1, 0.45] });
  rig.part('root', sphere(0.013, 8, 6), glowMat(0xffffff, 1.6), { pos: [-0.026, 1.524, 0.312] });
  // a slimmer lip, so the eye reads as a lens and not as a wheel hub
  rig.part('root', lathe([[0.124, 0], [0.134, 0.014], [0.132, 0.028]], 18), shell,
    { pos: [0, 1.5, 0.288], rot: [Math.PI / 2, 0, 0] });

  /* ---- warning band round the barrel, and hazard chevrons on the spine -- */
  rig.part('root', torus(0.2, 0.014, 5, 20), hazard, { pos: [0, 1.5, 0.045] });
  for (let i = 0; i < 3; i++) {
    rig.part('root', box(0.055, 0.012, 0.05), hazard, { pos: [0, 1.685, 0.04 + i * 0.062], rot: [0, i % 2 ? 0.5 : -0.5, 0] });
  }

  /* ---- four rotor pods: a tapered strut, a motor can, a spinning disc --- */
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * (Math.PI / 2);
    const cx = Math.cos(a), cz = Math.sin(a);
    const root = [cx * 0.14, 1.52, cz * 0.14 + 0.01];
    const pod = [cx * 0.4, 1.575, cz * 0.4 + 0.01];
    // a boom, not a rod: thick where it leaves the shell, thin at the motor,
    // with a swaged collar halfway along it
    bone(rig, 'root', shell, root, pod, { rTop: 0.042, rMid: 0.03, rBot: 0.022, belly: 0.45, seg: 10 });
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
    rig.part('root', cone(0.052, 0.085, 8), shellLo, { pos: [px, 1.385, pz], rot: [Math.PI, 0, 0] });
    rig.part('root', cyl(0.034, 0.034, 0.012, 10), hot, { pos: [px, 1.405, pz] });
  }
  // a few greebles: rivets and a service hatch, so the shell is not a blank egg
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.4;
    rig.part('root', sphere(0.013, 6, 5), shellLo, { pos: [Math.cos(a) * 0.178, 1.44, Math.sin(a) * 0.178 + 0.02] });
  }
  rig.part('root', box(0.13, 0.012, 0.11), shellLo, { pos: [0, 1.69, -0.06] });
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

  const built = rig.build();
  const g = built.root;
  g.add(contactShadow(0.6, 0.34));
  g.userData.ring = rig.nodes.get('ring');
  g.userData.hover = true;
  g.userData.rim = null;
  return g;
}

/* ---------------------------------------------------------------- spore */

/* A stalk with a face, a domed cap with gills you can see from underneath, and
   spores on strings. The cap is its own node: the game pulses its scale, so
   anything that must not breathe with it lives on the root instead. */
function buildSpore(c) {
  const rig = new Rig();
  const stalk = creatureMat('hide', { color: mulHex(c.skin, 1.15), roughness: 0.88 });
  const stalkLo = creatureMat('hide', { color: mulHex(c.skin, 0.55), roughness: 0.95 });
  const capM = creatureMat('hide', { color: mulHex(c.skin, 0.74), roughness: 0.6 });
  const fleshM = creatureMat('bone', { color: 0xa89c7c, roughness: 0.74 });
  const gillM = creatureMat('hide', { color: 0x3a3226, roughness: 0.92 });
  const dark = creatureMat('hide', { color: 0x10140a, roughness: 0.95 });
  const glow = glowMat(c.cloth, 1.1);

  /* ---- base: a bulbous foot with roots creeping out of it ------------- */
  rig.part('root', blob(0.19, { sx: 1.24, sy: 0.66, sz: 1.24, w: 18, h: 10 }), stalk, { pos: [0, 0.125, 0] });
  rig.part('root', blob(0.15, { sx: 1.08, sy: 0.92, sz: 1.08 }), stalk, { pos: [0, 0.215, 0] });
  // root tendrils: tapered, thick where they leave the bulb and running to a
  // point on the floor, each with a claw at the tip
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const cx = Math.cos(a), cz = Math.sin(a);
    bone(rig, 'root', stalkLo, [cx * 0.14, 0.115, cz * 0.14], [cx * 0.33, 0.03, cz * 0.33],
      { rTop: 0.038, rMid: 0.026, rBot: 0.009, belly: 0.45, seg: 8 });
    rig.part('root', claw(0.016, 0.05, 0.2, 5), stalkLo, { pos: [cx * 0.33, 0.032, cz * 0.33], rot: [0, -a, 0.95] });
  }

  /* ---- stalk: a limb, not a cylinder — it pinches under the cap, swells
     through the middle and flares again where the bulb starts ------------- */
  rig.part('root', limb({
    len: 0.635, rTop: 0.086, rMid: 0.124, rBot: 0.104, belly: 0.45, pinchTop: 0.45, seg: 16,
  }), stalk, { pos: [0, 0.875, 0] });
  // fibres: kept off the front, where they would read as bars over the face
  for (let i = 0; i < 9; i++) {
    const a = 1.9 + (i / 9) * Math.PI * 1.85;
    const cx = Math.cos(a), cz = Math.sin(a);
    const yy = 0.36 + (i % 3) * 0.1;
    const rr = 0.118 - Math.abs(yy - 0.58) * 0.16;
    rig.part('root', cyl(0.0055, 0.0022, 0.16 + (i % 2) * 0.07, 4), stalkLo, {
      pos: [cx * rr, yy, cz * rr], rot: [Math.sin(a) * 0.05, 0, -Math.cos(a) * 0.05],
    });
  }
  // one shelf fungus clinging to the stalk, so the profile is not a clean cone
  rig.part('root', lathe([[0.075, 0], [0.07, 0.012], [0.045, 0.028], [0.0008, 0.034]], 12), stalkLo,
    { pos: [-0.08, 0.47, -0.03], rot: [0.12, 0.4, 1.25], scale: [1, 1, 0.72] });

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

  /* ---- the cap: dome, rolled brim, gills, luminous spots -------------- */
  rig.node('cap', 'root', { pos: [0, 0.855, 0] });
  rig.part('cap', sphere(0.3, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), capM, { scale: [1, 1.0, 1] });
  rig.part('cap', sphere(0.3, 22, 6, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.07), capM, { scale: [1, 1.0, 1] });
  rig.part('cap', torus(0.296, 0.014, 5, 26), capM, { rot: [Math.PI / 2, 0, 0], pos: [0, -0.013, 0] });
  // the underside: a bowl that rises to the middle, so the gills hang in the
  // open and read as fins from below rather than being buried in a floor
  rig.part('cap', lathe([[0.294, -0.018], [0.25, 0.008], [0.18, 0.045], [0.1, 0.068], [0.0008, 0.08]], 22), gillM, {});
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const cx = Math.cos(a), cz = Math.sin(a);
    for (let k = 0; k < 2; k++) {
      const rr = 0.085 + k * 0.105;
      rig.part('cap', box(0.007, 0.062, 0.105), fleshM, { pos: [cx * rr, -0.008 + k * 0.016, cz * rr], rot: [0, -a, 0] });
    }
  }
  // spots: sunk into the dome, so they read as luminous flesh, not stickers
  for (let i = 0; i < 12; i++) {
    const a = i * 2.399;
    const lat = 0.24 + (i / 12) * 1.1;
    const rx = Math.sin(lat) * 0.298, ry = Math.cos(lat) * 0.298;
    const r = 0.018 + (i % 3) * 0.008;
    rig.part('cap', sphere(r, 10, 8), glow, { pos: [Math.cos(a) * rx, ry, Math.sin(a) * rx] });
  }

  const built = rig.build();
  const g = built.root;
  g.add(contactShadow(0.44, 0.5));
  g.userData.cap = rig.nodes.get('cap');
  g.userData.rim = null;
  return g;
}

/* -------------------------------------------------------------- charger */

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
  const hide = creatureMat('hide', { color: mulHex(c.skin, 0.9), roughness: 0.88 });
  const hideLo = creatureMat('hide', { color: mulHex(c.skin, 0.46), roughness: 0.94 });
  const horn = creatureMat('bone', { color: 0xc4b896, roughness: 0.46 });
  const strap = creatureMat('cloth', { color: mulHex(c.cloth, 0.8), roughness: 0.98 });
  const card = creatureMat('leather', { color: 0x9c7440, roughness: 0.92 });
  const hot = hotMat(0x5e2a0c, { emissive: 0xff5c10, intensity: 0.55, metalness: 0.55, roughness: 0.32 });
  const glow = glowMat(0xffa63a, 1.05);

  /* ---- body: haunch, belly, chest, hump, on a forward-arching line ---- */
  rig.part('root', blob(0.15, { sx: 1.14, sy: 0.94, sz: 1.02, w: 16, h: 11 }), hide, { pos: [0, 0.93, -0.07] });
  rig.part('root', blob(0.155, { sx: 1.02, sy: 0.98, sz: 1.14 }), hide, { pos: [0, 1.04, 0.02] });
  rig.part('root', blob(0.148, { sx: 1.12, sy: 0.98, sz: 0.9 }), hide, { pos: [0, 1.15, 0.06] });      // chest
  rig.part('root', blob(0.12, { sx: 1.18, sy: 0.9, sz: 0.94 }), hide, { pos: [0, 1.25, 0.04] });       // hump
  // spine plates from the hump down to the tail root
  for (let i = 0; i < 4; i++) {
    const t = i / 3;
    rig.part('root', cone(0.038 - t * 0.011, 0.062, 5), hideLo, {
      pos: [0, 1.32 - t * 0.13, 0.04 - t * 0.25], rot: [-0.4 - t * 0.6, 0, 0],
    });
  }
  // neck: thrown forward and down, so the head leads the body and the throat
  // shows as its own length rather than a head stuck to a chest
  bone(rig, 'root', hide, [0, 1.22, 0.06], [0, 1.02, 0.41],
    { rTop: 0.075, rMid: 0.062, rBot: 0.052, belly: 0.5, seg: 10 });
  rig.part('root', blob(0.062, { sx: 1.3, sy: 0.7, sz: 1.0 }), hide, { pos: [0, 1.218, 0.07] });        // nape collar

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
  rig.part('head', blob(0.098, { sx: 0.96, sy: 0.9, sz: 1.18, w: 16, h: 11 }), hide, {});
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
    rig.part('head', blob(0.04, { sx: 1.5, sy: 0.3, sz: 0.7 }), hide, { pos: [sgn * 0.048, 0.043, 0.068], rot: [0.1, 0, sgn * -0.35] });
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

  const built = rig.build();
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
