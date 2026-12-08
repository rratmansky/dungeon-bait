/* Arcane: the robed half of the dungeon's middle management.

   Two builds sharing one language: a floor-length robe of sculpted cloth — the
   pleats are ridges in the surface, so they keep their own depth and length
   and the drape over a shoulder flattens them — a hood that sits close to a
   shaped skull, a rolled hem over a shadowed face, bell sleeves with thin hands
   coming out of the mouths, and one floating implement each. The differences
   are the silhouette and the face — the caster is narrow and hunched over its
   spell, two glowing eyes in a dark cavity; the summoner stands wide and calm
   behind a flat porcelain mask with a slit in it, both palms out, a hiring ring
   hung in front of the chest.

   Same contract as every other build in this folder: +Z is forward, feet at
   y = 0, everything merged per (node, material). The game writes
   orb.position.y, summonRing.rotation/scale and summonOrb.position.y every
   frame, so those three hang off the root, never off a hand. */

import * as THREE from 'three';
import { creatureMat, glowMat, hotMat } from '../../render/creature.js';
import {
  Rig, box, sphere, blob, cyl, ico, lathe, plate, tube, limb,
  eyes as eyePair, hand, contactShadow,
  sculpt, bump, muscle, fields, resample,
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

/* --------------------------------------------------------------- cloth ---
   A robe used to be a lathe with a flute turned into it, and a flute reads as
   a vase: even spacing, even depth, the whole way down. Cloth does not do
   that. A pleat is a ridge, its neighbours are the valleys left between two
   ridges, and every ridge has its own depth, width and length — some die out
   at the belt, some carry to the hem, and none of them hangs straight. So the
   folds here are a field sculpted into ONE surface, laid on the profile so
   they follow the flare as it falls. */

/* Lathe profiles are [radius, y] end to end, so a ridge can be laid ON the
   cloth instead of floating somewhere through it. */
function radiusAt(profile) {
  return (y) => {
    for (let i = 1; i < profile.length; i++) {
      const [r0, y0] = profile[i - 1];
      const [r1, y1] = profile[i];
      if (y >= Math.min(y0, y1) && y <= Math.max(y0, y1)) {
        const t = (y - y0) / ((y1 - y0) || 1e-6);
        return r0 + (r1 - r0) * t;
      }
    }
    return profile[y < profile[0][1] ? 0 : profile.length - 1][0];
  };
}

/* Every build has to look the same on every load, so the irregularity in the
   cloth is a hash of the fold's index, never Math.random. */
const h01 = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/* A ridge along a line. Tendons, collarbones and the bones under a forearm
   are lines, and a line is a chain of narrow ellipsoids laid end to end — the
   long axis picked from whichever way the line mostly goes. */
function ridge(a, b, w, amp) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  const n = Math.max(2, Math.round(len / (w * 2.0)));
  const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
  const rad = [w, w, w];
  // the long axis runs well past the gap to the next link, so a rope of them
  // reads as one ridge rather than a string of beads
  rad[ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2] = (len / n) * 1.7;
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    out.push(muscle([a[0] + dx * t, a[1] + dy * t, a[2] + dz * t], rad, amp));
  }
  return out;
}

/* A pleat's crest is closer to an edge than to a muscle belly: same ellipsoid
   of influence, but the falloff is a power law, so a ridge has a crest you can
   see instead of a broad shoulder that only rounds the silhouette. */
function pleat(c, rad, amp, p = 1.6) {
  return (v) => {
    const dx = (v.x - c[0]) / rad[0];
    const dy = (v.y - c[1]) / rad[1];
    const dz = (v.z - c[2]) / rad[2];
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return d >= 1 ? 0 : amp * Math.pow(1 - d, p);
  };
}

/* The folds of a robe, a sleeve or a hood. `rAt` is the profile's radius at a
   height, so each ridge sits on the cloth and follows the flare; the signs
   alternate because the valley between two ridges is the other half of the
   pleat. Each fold leans a little as it descends and stops at its own height,
   which is the whole difference between cloth and a moulded shell. */
function clothFolds(rAt, {
  count = 12, amp = 0.018, from = 0, to = 1.2, width = 0.08,
  phase = 0.3, lean = 0.12, steps = 8, fade = 0.14, jitter = 1, gain = null,
} = {}) {
  const folds = [];
  const span = Math.max(1e-3, to - from);
  for (let i = 0; i < count; i++) {
    const gap = (Math.PI * 2) / count;
    const a0 = phase + i * gap + (h01(i * 3.1 + 1) - 0.5) * jitter * gap * 0.65;
    const depth = amp * (0.5 + 0.9 * h01(i * 5.7 + 2)) * (i % 2 ? -1 : 1);
    const top = to - span * fade * h01(i * 7.3 + 3);
    const len = top - from;
    const arc = width * (0.78 + 0.5 * h01(i * 11.1 + 4));
    const ry = (len / steps) * 1.6;
    const drift = lean * (h01(i * 13.7 + 5) - 0.5) * 2;
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps;
      const y = from + len * t;
      const a = a0 + drift * (1 - t);
      const r = rAt(y);
      // deeper where the cloth is free to hang, gathered where it is held
      folds.push(pleat([Math.cos(a) * r, y, Math.sin(a) * r],
        [arc, ry, arc], depth * (1.25 - 0.45 * t)));
    }
  }
  const sum = fields(...folds);
  return gain ? (v, n) => sum(v, n) * gain(v.y) : sum;
}

/* A belt squeezes the folds out of the cloth for the width of the strap. */
const waist = (y0, half, amount = 0.8) => (y) => 1 - amount * Math.exp(-Math.pow((y - y0) / half, 2));

/* A banded hem binds the cloth: inside the band the pleats are pressed flat,
   which is why a hem band can sit on a pleated skirt and stay on top of it. */
const bound = (y0, y1, amount = 0.8, edge = 0.05) => (y) => {
  const t = Math.min(1, Math.max(0, (y - (y0 - edge)) / edge))
    * Math.min(1, Math.max(0, ((y1 + edge) - y) / edge));
  return 1 - amount * t * t * (3 - 2 * t);
};

/* Cloth under another layer of cloth is not hanging anywhere, so its folds
   stop before they can push through the layer above. */
const underCloth = (y0, w = 0.06) => (y) => {
  const t = Math.min(1, Math.max(0, (y0 + w - y) / (2 * w)));
  return t * t * (3 - 2 * t);
};

/* A cowl is not a bowl: the rim of a collar sits low at the throat and climbs
   behind the ears. Push the top of a closed shell down at the front and let
   the sides keep their height — anything else buries the neck. */
function dropRim(geo, { rimY, dip = 0.07, falloff = 0.12, seg = 28 } = {}) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const f = Math.max(0, z / Math.max(1e-6, Math.hypot(x, z)));
    const t = Math.min(1, Math.max(0, (y - (rimY - falloff)) / falloff));
    if (f <= 0 || t <= 0) continue;
    pos.setY(i, y - dip * t * t * (3 - 2 * t) * f * f);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  weldSeamNormals(geo, seg);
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
  [0.323, 1.10], [0.331, 1.20], [0.286, 1.238], [0.215, 1.264], [0.190, 1.272],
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

const CASTER_HEM = [[0.478, 0.05], [0.484, 0.072], [0.476, 0.112]];

/* The robe's cloth. The pleats are the fold field; the rest are the broad,
   shallow shapes underneath it — cloth pulled over the near shoulder, a
   hollow where the robe falls away from the far hip, the two long falls down
   the front that no robe ever hangs without, and the gutter of the spine. */
const CASTER_CLOTH = fields(
  clothFolds(radiusAt(CASTER_ROBE), {
    count: 16, amp: 0.040, from: 0, to: 1.26, width: 0.080,
    phase: 0.22, lean: 0.16, steps: 9, fade: 0.16,
    gain: (y) => waist(0.775, 0.055, 0.85)(y) * bound(0.048, 0.115, 0.85)(y),
  }),
  muscle([0.200, 1.170, 0.245], [0.150, 0.230, 0.120], 0.016),
  muscle([-0.205, 1.205, -0.200], [0.155, 0.220, 0.125], 0.014),
  muscle([0.105, 0.470, 0.300], [0.095, 0.420, 0.100], 0.014),
  muscle([-0.145, 0.400, 0.280], [0.085, 0.340, 0.090], -0.011),
  bump([0.000, 1.250, -0.235], 0.115, -0.010),
);

/* The neck, and the only skin these robes show. It flares into the trapezius
   at the bottom, which is what plugs the robe's mouth: the neckline is skin
   and shadow, never a hole. */
const CASTER_NECK = [
  [0.0008, 1.150], [0.150, 1.172], [0.192, 1.212], [0.198, 1.248],
  [0.192, 1.272], [0.168, 1.300], [0.140, 1.330], [0.112, 1.360],
  [0.095, 1.392], [0.085, 1.424], [0.079, 1.456], [0.0008, 1.478],
];

const CASTER_NECK_ANATOMY = (() => {
  const R = radiusAt(CASTER_NECK);
  // a point on the neck's own surface: y, and degrees round from the front
  const at = (y, deg, k = 0.94) => {
    const a = (deg * Math.PI) / 180;
    return [Math.sin(a) * R(y) * k, y, Math.cos(a) * R(y) * k];
  };
  return fields(
    // sternocleidomastoid: behind the ear down to the notch in the sternum
    ...ridge(at(1.440, 54), at(1.352, 20), 0.022, 0.011),
    ...ridge(at(1.440, -54), at(1.352, -20), 0.022, 0.011),
    // the throat hollow between them, and the notch under it
    bump(at(1.388, 0, 1.0), 0.036, -0.011),
    bump(at(1.324, 0, 1.0), 0.034, -0.012),
    // collarbones, running out to each shoulder under the collar
    ...ridge(at(1.314, 6), at(1.288, 62), 0.022, 0.013),
    ...ridge(at(1.314, -6), at(1.288, -62), 0.022, 0.013),
    // trapezius, either side of the neck at the back
    ...ridge(at(1.330, 148), at(1.256, 112), 0.034, 0.014),
    ...ridge(at(1.330, -148), at(1.256, -112), 0.034, 0.014),
  );
})();

/* A hood is a bag of cloth, so it pleats back from the face opening and
   gathers at the nape — and the brow stands out over the eyes, which is what
   a hood is for. */
const CASTER_HOOD_FOLDS = fields(
  clothFolds(radiusAt(CASTER_HOOD), {
    count: 9, amp: 0.009, from: 0.010, to: 0.300, width: 0.052,
    phase: 0.5, lean: 0.30, steps: 8, fade: 0.26,
  }),
  muscle([0, 0.020, 0.180], [0.150, 0.075, 0.055], 0.020),
  muscle([0, 0.070, -0.170], [0.120, 0.090, 0.060], 0.012),
);

/* The sleeve: a deltoid under the cloth, folds down the bell, and the bell
   itself hanging off a forearm that is lifted away from the body. */
const CASTER_SLEEVE_FOLDS = fields(
  clothFolds(radiusAt(CASTER_SLEEVE), {
    count: 8, amp: 0.009, from: -0.300, to: 0.020, width: 0.046,
    phase: 0.15, lean: 0.10, steps: 7, fade: 0.34,
  }),
  muscle([0, -0.020, 0.030], [0.100, 0.090, 0.095], 0.013),
  muscle([0, -0.245, -0.070], [0.090, 0.130, 0.060], 0.016),
);

const SUMMONER_SLEEVE = [
  [0.157, -0.310], [0.165, -0.278], [0.136, -0.236], [0.114, -0.180],
  [0.130, -0.120], [0.112, -0.048], [0.098, 0.020], [0.010, 0.046],
];

const SUMMONER_ROBE = [
  [0.520, 0.00], [0.535, 0.04], [0.525, 0.12], [0.500, 0.26], [0.455, 0.42],
  [0.410, 0.58], [0.365, 0.74], [0.340, 0.86], [0.350, 0.98], [0.372, 1.12],
  [0.386, 1.24], [0.330, 1.30], [0.255, 1.35], [0.205, 1.375],
];

const SUMMONER_HOOD = [
  [0.205, 0.000], [0.216, 0.055], [0.219, 0.120], [0.209, 0.185],
  [0.182, 0.250], [0.130, 0.310], [0.060, 0.350], [0.013, 0.365],
];

const SUMMONER_HEM = [[0.548, 0.055], [0.555, 0.095], [0.546, 0.150]];

const SUMMONER_WAIST = [[0.508, 0.20], [0.512, 0.232]];

const SUMMONER_CAPE = [[0.415, 1.19], [0.405, 1.25], [0.370, 1.30], [0.295, 1.34], [0.215, 1.372]];

/* The summoner's cloth: more folds than the caster's and deeper, because this
   robe is a heavier cloth on a heavier body, but the same rule — no two folds
   alike, and the drape shapes underneath decide where they flatten out. */
const SUMMONER_CLOTH = fields(
  clothFolds(radiusAt(SUMMONER_ROBE), {
    count: 18, amp: 0.040, from: 0, to: 1.40, width: 0.082,
    phase: 0.40, lean: 0.14, steps: 10, fade: 0.14,
    gain: (y) => waist(0.905, 0.060, 0.82)(y) * underCloth(1.185, 0.055)(y)
      * bound(0.050, 0.155, 0.84)(y) * bound(0.196, 0.236, 0.84)(y),
  }),
  muscle([0.235, 1.170, 0.250], [0.160, 0.230, 0.130], 0.017),
  muscle([-0.240, 1.190, -0.220], [0.165, 0.220, 0.135], 0.015),
  muscle([0.130, 0.460, 0.330], [0.105, 0.450, 0.105], 0.015),
  muscle([-0.160, 0.380, 0.310], [0.095, 0.360, 0.095], -0.012),
  bump([0.000, 1.330, -0.330], 0.150, -0.011),
);

/* The cape is a separate, brighter cloth over the shoulders. Its folds are put
   in the gaps between the six riveted plaques, so no ridge swallows one. */
const SUMMONER_CAPE_FOLDS = fields(
  clothFolds(radiusAt(SUMMONER_CAPE), {
    count: 12, amp: 0.016, from: 1.19, to: 1.37, width: 0.060,
    phase: 0.55 + Math.PI / 12, lean: 0.10, steps: 6, fade: 0.20, jitter: 0,
  }),
  muscle([0, 1.240, -0.380], [0.200, 0.110, 0.100], -0.012),
);

/* The summoner's neck: wide at the base, because it has to fill the neckline
   of a robe whose shoulders are half a metre across. */
const SUMMONER_NECK = [
  [0.0008, 1.250], [0.175, 1.272], [0.212, 1.314], [0.214, 1.352],
  [0.206, 1.378], [0.162, 1.402], [0.128, 1.428], [0.108, 1.456],
  [0.098, 1.488], [0.091, 1.524], [0.086, 1.566], [0.0008, 1.596],
];

const SUMMONER_NECK_ANATOMY = (() => {
  const R = radiusAt(SUMMONER_NECK);
  const at = (y, deg, k = 0.94) => {
    const a = (deg * Math.PI) / 180;
    return [Math.sin(a) * R(y) * k, y, Math.cos(a) * R(y) * k];
  };
  return fields(
    ...ridge(at(1.530, 52), at(1.428, 18), 0.024, 0.012),
    ...ridge(at(1.530, -52), at(1.428, -18), 0.024, 0.012),
    bump(at(1.474, 0, 1.0), 0.040, -0.012),
    bump(at(1.404, 0, 1.0), 0.038, -0.014),
    ...ridge(at(1.382, 6), at(1.352, 62), 0.026, 0.014),
    ...ridge(at(1.382, -6), at(1.352, -62), 0.026, 0.014),
    ...ridge(at(1.410, 148), at(1.336, 112), 0.038, 0.015),
    ...ridge(at(1.410, -148), at(1.336, -112), 0.038, 0.015),
  );
})();

/* Cowl folds for the summoner, plus the brow that stands out over a mask that
   has no face of its own. */
const SUMMONER_HOOD_FOLDS = fields(
  clothFolds(radiusAt(SUMMONER_HOOD), {
    count: 10, amp: 0.010, from: 0.010, to: 0.330, width: 0.056,
    phase: 0.25, lean: 0.26, steps: 8, fade: 0.24,
  }),
  muscle([0, 0.020, 0.200], [0.165, 0.080, 0.060], 0.022),
  muscle([0, 0.080, -0.190], [0.130, 0.100, 0.065], 0.013),
);

const SUMMONER_SLEEVE_FOLDS = fields(
  clothFolds(radiusAt(SUMMONER_SLEEVE), {
    count: 9, amp: 0.010, from: -0.310, to: 0.020, width: 0.050,
    phase: 0.55, lean: 0.10, steps: 7, fade: 0.32,
  }),
  muscle([0, -0.020, 0.032], [0.108, 0.090, 0.100], 0.014),
  muscle([0, -0.250, -0.075], [0.095, 0.135, 0.065], 0.017),
);

/* Skull planes for anything that has to read as a head and not a ball: a brow
   ridge over the eyes, the temples cut in behind it, cheekbones, the hollow
   under them, a jaw and a nose. Everything is measured in the sphere's own
   space, so the same shape covers any head at any size. */
function skullPlanes(r, { brow = 0.026, cheek = 0.014, jaw = 0.016, eyeX = 0.34, eyeY = 0.02 } = {}) {
  const on = (x, y, z) => {
    const l = Math.hypot(x, y, z) || 1;
    return [(x / l) * r, (y / l) * r, (z / l) * r];
  };
  return fields(
    muscle(on(0, 0.34, 0.94), [r * 0.74, r * 0.24, r * 0.30], brow),          // brow ridge
    bump(on(eyeX, eyeY, 0.94), r * 0.34, -brow * 0.55),                     // eye sockets
    bump(on(-eyeX, eyeY, 0.94), r * 0.34, -brow * 0.55),
    muscle(on(0.60, -0.30, 0.74), [r * 0.30, r * 0.26, r * 0.30], cheek),    // cheekbones
    muscle(on(-0.60, -0.30, 0.74), [r * 0.30, r * 0.26, r * 0.30], cheek),
    bump(on(0.88, 0.40, 0.28), r * 0.32, -0.012),                          // temples
    bump(on(-0.88, 0.40, 0.28), r * 0.32, -0.012),
    bump(on(0, -0.40, 0.92), r * 0.34, -0.011),                            // under the cheek
    muscle(on(0, -0.70, 0.68), [r * 0.54, r * 0.30, r * 0.34], jaw),        // jaw
    muscle(on(0, -0.06, 1.0), [r * 0.13, r * 0.24, r * 0.14], 0.013),      // nose
    bump(on(0, 0.94, -0.24), r * 0.40, 0.006),                             // crown
  );
}

/* ========================================================================
   caster — "Middle Manager" (1.9 m)
   ===================================================================== */
export function buildCaster(c) {
  const rig = new Rig();
  const cloth = creatureMat('cloth', { color: c.cloth });
  const clothHi = creatureMat('cloth', { color: mulHex(c.cloth, 2.3), roughness: 0.96 });
  const trim = creatureMat('cloth', { color: mulHex(c.skin, 0.09), roughness: 0.9 });
  const voidM = creatureMat('cloth', { color: 0x221d2e, roughness: 1 });
  const skin = creatureMat('hide', { color: c.skin, roughness: 0.66, subsurface: { strength: 0.5, color: mulHex(c.skin, 1.3), thickness: 0.34 } });
  const leather = creatureMat('leather', { color: 0x2e2620 });
  const brass = creatureMat('brass', { color: 0xb08a44 });
  const paper = creatureMat('plastic', { color: 0xa8a294, roughness: 0.86 });
  const eyeM = hotMat(mulHex(c.skin, 0.7), { emissive: c.skin, intensity: 1.3, metalness: 0.2, roughness: 0.3 });

  /* ---- robe: shoulders, a pinched waist, a hem that sits on the floor ---
     One surface from the hem to the neck, sculpted rather than fluted: the
     pleats are ridges cut into the cloth with their own depth and length, and
     the cloth lies differently where it is pulled over a shoulder. */
  rig.part('root', sculpt(lathe(resample(CASTER_ROBE, 0.042), 56), CASTER_CLOTH), cloth);
  // embroidered band above the hem, cut out of the same cloth so it follows the pleats
  rig.part('root', sculpt(shell(resample(CASTER_HEM, 0.02), 0.014, 36), CASTER_CLOTH), trim);
  /* The neckline is a rolled hem on the robe's own mouth. A collar shell here
     was a cone ending in a hole twice the width of the neck, which is a hole
     you look straight through — a hem is what the edge of a robe looks like. */
  {
    const rim = [];
    for (let i = 0; i <= 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      rim.push([Math.cos(a) * 0.194, 1.272 - Math.cos(a) * 0.006, Math.sin(a) * 0.194]);
    }
    rig.part('root', tube(rim, 0.017, 34, 6), clothHi);
  }
  rig.part('root', blob(0.108, { sx: 1.25, sy: 0.72, sz: 1.1 }), clothHi, { pos: [0.268, 1.245, 0.01], rot: [0, 0, -0.16] });
  rig.part('root', blob(0.108, { sx: 1.25, sy: 0.72, sz: 1.1 }), clothHi, { pos: [-0.268, 1.245, 0.01], rot: [0, 0, 0.16] });
  // The inside of the robe: a single-wall lathe is a window wherever it opens,
  // so the neck hole gets a dark cone behind it and the throat reads as depth.
  rig.part('root', lathe([[0.210, 1.130], [0.196, 1.230], [0.172, 1.290]], 22), voidM);

  /* ---- neck: what the opened neckline is there for --------------------- */
  rig.part('root', sculpt(lathe(resample(CASTER_NECK, 0.022), 20), CASTER_NECK_ANATOMY), skin);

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
  // it hangs off the neckline now, not off a neck that is no longer covered:
  // two strands down the chest, joined at the clip on the badge
  rig.part('root', tube([[-0.132, 1.252, 0.230], [-0.104, 1.205, 0.278], [-0.022, 1.112, 0.344],
    [0.022, 1.112, 0.344], [0.104, 1.205, 0.278], [0.132, 1.252, 0.230]], 0.0075, 16, 5), leather);
  rig.part('root', plate(0.07, 0.094, 0.014, 0.014), paper, { pos: [0, 1.055, 0.342], rot: [-0.42, 0.1, 0.03] });
  rig.part('root', box(0.07, 0.019, 0.017), trim, { pos: [0, 1.092, 0.328], rot: [-0.42, 0.1, 0.03] });
  rig.part('root', box(0.024, 0.017, 0.015), brass, { pos: [0, 1.104, 0.322], rot: [-0.42, 0.1, 0.03] });
  // a photo on the badge, so the card is not blank white
  rig.part('root', box(0.024, 0.028, 0.015), leather, { pos: [-0.016, 1.048, 0.348], rot: [-0.42, 0.1, 0.03] });

  /* ---- head: a void in a hood that overhangs it ------------------------ */
  const head = rig.node('head', 'root', { pos: [0, 1.60, 0.03] });
  /* The face is a cavity, but it is a cavity with a skull in it: brow, temples,
     cheekbones and jaw are planes in the dark, and the AO pass darkens the
     sockets for free. A smooth black egg only ever read as a hole. */
  rig.part('head', sculpt(sphere(0.158, 22, 15), skullPlanes(0.158, { brow: 0.026, cheek: 0.013 })),
    voidM, { pos: [0, 0.015, -0.045], scale: [1.0, 1.04, 1.02] });
  rig.part('head', blob(0.078, { sx: 1.18, sy: 0.7, sz: 0.8 }), voidM, { pos: [0, -0.105, 0.030] });
  // The liner: a dark disc plugging the mouth of the hood. Without it the lit
  // inner wall of the shell is visible from any camera above the mob and the
  // hood reads as a bucket. One disc makes it a cavity.
  rig.part('head', blob(0.172, { sx: 1.0, sy: 1.0, sz: 0.16, w: 18, h: 12 }), voidM,
    { pos: [0, 0.0, 0.086], rot: [0.16, 0, 0] });
  eyePair(rig, 'head', { socket: voidM, iris: eyeM },
    { r: 0.022, x: 0.052, y: 0.0, z: 0.119, tilt: 0.14, socketScale: 1.5 });

  const hoodRot = -Math.PI / 2 + 0.18;
  // the hood itself: pleated back from the opening, brow standing out over the eyes
  rig.part('head', sculpt(shell(resample(CASTER_HOOD, 0.026), 0.018, 26), CASTER_HOOD_FOLDS),
    clothHi, { pos: [0, -0.01, 0.10], rot: [hoodRot, 0, 0] });
  /* The rolled hem round the face opening. A hood's rim is a rolled edge, and
     that roll is half of what throws the shadow over the eyes; it is cut from
     the hood's own rim circle so the two can never part company. */
  {
    const cp = Math.cos(hoodRot), sp = Math.sin(hoodRot);
    const rim = [];
    for (let i = 0; i <= 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const lz = Math.sin(a) * 0.185;
      // the roll runs forward and down over the eyes: that overhang is the
      // shadow a hood is for, and a rim that is a circle all the way round is a bonnet
      const brow = Math.pow(Math.max(0, lz / 0.185), 1.5);
      rim.push([Math.cos(a) * 0.185, -0.01 - lz * sp - brow * 0.012, 0.10 + lz * cp + brow * 0.026]);
    }
    rig.part('head', tube(rim, 0.017, 30, 6), clothHi);
  }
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
    /* The forearm, which is the only bare skin between the cuff and the hand:
       the ulna's line down the outside, the radius swelling beside it, a
       hollow where the tendons cross at the wrist. Bone under skin, not a pipe. */
    rig.part(fore, sculpt(limb({ len: 0.245, rTop: 0.054, rMid: 0.056, rBot: 0.028, belly: 0.26, seg: 14 }), fields(
      ...ridge([0.030, -0.150, -0.022], [0.021, -0.242, -0.014], 0.020, 0.006),
      ...ridge([0.013, -0.160, 0.040], [0.008, -0.244, 0.024], 0.019, 0.005),
      bump([0, -0.236, 0.036], 0.036, -0.005),
      bump([-0.028, -0.210, -0.008], 0.030, -0.004),
    )), skin, { pos: [0, -0.138, 0.012], rot: [0.14, 0, 0] });
    // the wrist itself: two carpal bosses and the tendon that runs between them
    rig.part(fore, sculpt(sphere(0.030, 12, 9), fields(
      muscle([0.021, -0.002, 0.008], [0.013, 0.015, 0.015], 0.007),
      muscle([-0.018, 0.002, 0.010], [0.012, 0.014, 0.014], 0.005),
      bump([0, -0.008, -0.026], 0.019, -0.004),
    )), skin, { pos: [0, -0.377, 0.049] });
    // the sleeve: pleats down the bell, a shoulder under the cloth, and the
    // bell hanging off a forearm that is lifted clear of the body
    rig.part(fore, sculpt(shell(resample(CASTER_SLEEVE, 0.028), 0.013, 20), CASTER_SLEEVE_FOLDS),
      clothHi, { rot: [0.10, 0, 0] });
    rig.part(fore, new THREE.TorusGeometry(0.131, 0.0055, 5, 16), trim, { pos: [0, -0.250, -0.025], rot: [Math.PI / 2 + 0.10, 0, 0] });
    // the palm sits in the mouth of the sleeve, so no bare wrist shows past the rim
    hand(rig, fore, skin, {
      pos: right ? [0, -0.362, 0.070] : [0, -0.300, 0.086], scale: 1.18, digits: 4,
      spread: 0.40, curl: right ? 0.18 : 0.88, len: 0.075, r: 0.014, claws: false,
    });
    // knuckles: the back of a thin hand is a row of joints, not a mitten
    {
      const hz = (right ? 0.070 : 0.086) + 0.092;
      for (let i = 0; i < 4; i++) {
        rig.part(fore, sphere(0.0105, 6, 5), skin,
          { pos: [(i - 1.5) * 0.0276, -0.354, hz - Math.abs(i - 1.5) * 0.005] });
      }
    }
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

  const built = rig.build({ ao: true });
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
  const voidM = creatureMat('cloth', { color: 0x151220, roughness: 1 });
  const porcelain = creatureMat('bone', { color: 0xdcd4c2, roughness: 0.3, normalScale: 0.3 });
  const brass = creatureMat('brass', { color: 0xb09048 });
  const skin = creatureMat('hide', { color: mulHex(c.skin, 0.26), roughness: 0.6, subsurface: { strength: 0.4, color: mulHex(c.skin, 0.9), thickness: 0.26 } });
  const gem = hotMat(mulHex(c.skin, 0.3), { emissive: mulHex(c.skin, 0.62), intensity: 1.3, metalness: 0.25, roughness: 0.28 });
  const gemGlow = glowMat(c.skin, 0.62);

  /* ---- a wider robe, hem heavy, folds deeper -------------------------- */
  rig.part('root', sculpt(lathe(resample(SUMMONER_ROBE, 0.042), 58), SUMMONER_CLOTH), cloth);
  // brass bands at the hem and above it, cut from the same cloth so they pleat with it
  rig.part('root', sculpt(shell(resample(SUMMONER_HEM, 0.02), 0.016, 38), SUMMONER_CLOTH), brass);
  rig.part('root', sculpt(shell(resample(SUMMONER_WAIST, 0.012), 0.012, 38), SUMMONER_CLOTH), brass);
  // shoulder cape: the wide, calm silhouette, its front dipped into a neckline
  rig.part('root', dropRim(sculpt(shell(resample(SUMMONER_CAPE, 0.03), 0.022, 30), SUMMONER_CAPE_FOLDS),
    { rimY: 1.372, dip: 0.02, falloff: 0.08, seg: 30 }), clothHi);
  /* A hem is rolled, not cut: the cape's edge is a tube along its own rim, and
     without it a shell's rim reads as the edge of a plate. */
  {
    const rim = [];
    for (let i = 0; i <= 30; i++) {
      const a = (i / 30) * Math.PI * 2;
      const f = Math.max(0, Math.cos(a));
      rim.push([Math.sin(a) * 0.214, 1.372 - 0.02 * f * f, Math.cos(a) * 0.214]);
    }
    rig.part('root', tube(rim, 0.016, 36, 6), clothHi);
  }
  // the inside of the robe, seen through the neckline (see the caster's)
  rig.part('root', lathe([[0.300, 1.220], [0.260, 1.300], [0.226, 1.360]], 24), voidM);
  /* ---- neck: what the opened neckline is there for --------------------- */
  rig.part('root', sculpt(lathe(resample(SUMMONER_NECK, 0.022), 20), SUMMONER_NECK_ANATOMY), skin);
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
  const plaque = [[1.222, 0.419], [1.262, 0.411], [1.302, 0.376]];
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
  const head = rig.node('head', 'root', { pos: [0, 1.655, 0.02] });
  /* The mask is a slab of porcelain, which means the head it is strapped to
     has to carry the form: a brow behind the glaze, temples, cheekbones, the
     jaw the chin-piece continues. A ball behind a slab is why the old one read
     as a mask on a balloon. */
  rig.part('head', sculpt(sphere(0.168, 22, 15), skullPlanes(0.168, { brow: 0.028, cheek: 0.015, jaw: 0.018 })),
    voidM, { pos: [0, 0.015, -0.055], scale: [1.0, 1.04, 1.02] });
  // the dark liner that keeps the cowl's lit inner wall out of sight from above
  rig.part('head', blob(0.208, { sx: 1.0, sy: 1.0, sz: 0.16, w: 18, h: 12 }), voidM,
    { pos: [0, 0.005, 0.085], rot: [0.14, 0, 0] });
  // the mask: one flat plaque, bevelled, glazed, with a chin under it
  rig.part('head', plate(0.235, 0.265, 0.042, 0.10, 0.018), porcelain, { pos: [0, 0.03, 0.112], rot: [0.05, 0, 0] });
  rig.part('head', sculpt(blob(0.10, { sx: 0.82, sy: 0.8, sz: 0.45, w: 14, h: 10 }), fields(
    muscle([0, -0.030, 0.030], [0.055, 0.030, 0.030], 0.008),   // the chin itself
    bump([0.040, 0.010, 0.030], 0.030, -0.004),                 // the corners of the jaw
    bump([-0.040, 0.010, 0.030], 0.030, -0.004),
  )), porcelain, { pos: [0, -0.105, 0.098] });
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
  rig.part('head', sculpt(shell(resample(SUMMONER_HOOD, 0.028), 0.022, 28), SUMMONER_HOOD_FOLDS),
    clothHi, { pos: [0, -0.01, 0.095], rot: [hoodRot, 0, 0] });
  /* The rolled hem round the face opening: a cowl's edge is a roll, not a
     cut, and it is cut from the cowl's own rim circle so the two cannot part. */
  {
    const cp = Math.cos(hoodRot), sp = Math.sin(hoodRot);
    const rim = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const lz = Math.sin(a) * 0.205;
      const brow = Math.pow(Math.max(0, lz / 0.205), 1.5);
      rim.push([Math.cos(a) * 0.205, -0.01 - lz * sp - brow * 0.014, 0.095 + lz * cp + brow * 0.030]);
    }
    rig.part('head', tube(rim, 0.019, 32, 6), clothHi);
  }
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
    // the forearm bones, where the cuff ends and the skin begins
    rig.part(fore, sculpt(limb({ len: 0.245, rTop: 0.060, rMid: 0.062, rBot: 0.032, belly: 0.26, seg: 14 }), fields(
      ...ridge([0.034, -0.150, -0.024], [0.024, -0.242, -0.016], 0.022, 0.007),
      ...ridge([0.015, -0.160, 0.044], [0.009, -0.244, 0.026], 0.020, 0.005),
      bump([0, -0.236, 0.040], 0.038, -0.005),
      bump([-0.030, -0.210, -0.010], 0.032, -0.004),
    )), skin, { pos: [0, -0.138, 0.012], rot: [0.14, 0, 0] });
    rig.part(fore, sculpt(sphere(0.033, 12, 9), fields(
      muscle([0.023, -0.002, 0.008], [0.014, 0.016, 0.016], 0.007),
      muscle([-0.020, 0.002, 0.010], [0.013, 0.015, 0.015], 0.005),
      bump([0, -0.008, -0.028], 0.020, -0.004),
    )), skin, { pos: [0, -0.377, 0.049] });
    rig.part(fore, sculpt(shell(resample(SUMMONER_SLEEVE, 0.028), 0.016, 22), SUMMONER_SLEEVE_FOLDS),
      clothHi, { rot: [0.12, 0, 0] });
    rig.part(fore, new THREE.TorusGeometry(0.147, 0.006, 5, 18), brass, { pos: [0, -0.250, -0.030], rot: [Math.PI / 2 + 0.12, 0, 0] });
    hand(rig, fore, skin, {
      pos: [0, -0.310, 0.086], scale: 1.32, digits: 4, spread: 0.44,
      curl: right ? 0.34 : 0.22, len: 0.082, r: 0.016, claws: false,
    });
    // the knuckles of a hand held out open: the row of joints reads even at 4 m
    for (let i = 0; i < 4; i++) {
      rig.part(fore, sphere(0.0115, 6, 5), skin,
        { pos: [(i - 1.5) * 0.031, -0.300, 0.086 + 0.104 - Math.abs(i - 1.5) * 0.006] });
    }
    if (right) {
      /* a clipped stack of contracts, lying flat on that open palm */
      rig.part(fore, plate(0.150, 0.195, 0.009, 0.01), porcelain, { pos: [0.012, -0.366, 0.098], rot: [-Math.PI / 2 + 0.06, 0.05, 0] });
      rig.part(fore, box(0.070, 0.048, 0.024), brass, { pos: [0.012, -0.364, 0.014], rot: [-Math.PI / 2 + 0.06, 0.05, 0] });
    }
    arms.push(node);
  }

  const built = rig.build({ ao: true });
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
