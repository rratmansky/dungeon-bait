/* Creature geometry kit.

   Detail costs triangles, and triangles are cheap; draw calls are not. A mob
   built from eighty little parts is an eighty-draw-call mob. So every build
   puts its parts into a small number of rigid *nodes* (torso, head, each arm,
   each leg) and this kit merges everything that shares a node and a material
   into one BufferGeometry at the end.

   The result is a hand-built creature — hundreds of parts, real anatomy — that
   still renders in six or seven draw calls and animates from the same
   userData.arms / userData.head contract the old blobs used.

   All geometry helpers return a fresh BufferGeometry in local space; pass a
   transform to `rig.part()` and it is baked in. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
/* metres of surface per texture tile */
const UV_REF = 0.5;
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _m = new THREE.Matrix4();

/* ------------------------------------------------------------- primitives */

export function box(w, h, d) { return new THREE.BoxGeometry(w, h, d); }

/* Full sphere, or a shell when the partial-sphere arguments are given:
   sphere(r, w, h, phiStart, phiLength, thetaStart, thetaLength). */
export function sphere(r, w = 14, h = 10, phiStart = 0, phiLength = Math.PI * 2, thetaStart = 0, thetaLength = Math.PI) {
  return new THREE.SphereGeometry(r, w, h, phiStart, phiLength, thetaStart, thetaLength);
}

/* A dome / cowl: the top slice of a sphere, which is what a hood actually is. */
export function dome(r, { w = 16, h = 10, from = 0, to = Math.PI * 0.62 } = {}) {
  return new THREE.SphereGeometry(r, w, h, 0, Math.PI * 2, from, to);
}

/* A sphere squashed along one axis: heads, jaws, bellies. */
export function blob(r, { sx = 1, sy = 1, sz = 1, w = 14, h = 10 } = {}) {
  const g = new THREE.SphereGeometry(r, w, h);
  g.scale(sx, sy, sz);
  return g;
}

export function capsule(r, len, cap = 5, rad = 12) {
  return new THREE.CapsuleGeometry(r, len, cap, rad);
}

export function cyl(rTop, rBot, h, seg = 12, open = false) {
  return new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, open);
}

export function cone(r, h, seg = 12) { return new THREE.ConeGeometry(r, h, seg); }

export function torus(r, tube, seg = 8, tub = 20, arc = Math.PI * 2) {
  return new THREE.TorusGeometry(r, tube, seg, tub, arc);
}

export function ico(r, detail = 1) { return new THREE.IcosahedronGeometry(r, detail); }

/* A tapered organic limb: a lathe profile swept around Y. `profile` is
   [[radius, y], ...] from bottom to top. Good for horns, tails, necks, fingers,
   anything that should swell and pinch rather than be a cylinder. */
export function lathe(profile, seg = 12) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0008, r), y));
  return new THREE.LatheGeometry(pts, seg);
}

/* Rounded-rectangle prism: armour plates, shields, tabards. */
export function plate(w, h, d = 0.06, r = 0.02, bevel = 0.012) {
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
    bevelSegments: 2, curveSegments: 6,
  });
  g.translate(0, 0, -d / 2);
  return g;
}

/* A swept tube through a list of points: straps, chains, cables, tails. */
export function tube(points, radius, seg = 8, radial = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => V(p[0], p[1], p[2])));
  return new THREE.TubeGeometry(curve, seg, radius, radial, false);
}

/* A limb segment with actual anatomy: it swells at the muscle belly, pinches
   at the joint, and closes at both ends so it never shows its hollow inside.
   This is the workhorse for arms and legs — a capsule reads as a sausage, a
   lathe with a profile reads as an arm.

   Runs from y = 0 (the proximal joint) down to y = -len. */
export function limb({
  len = 0.3, rTop = 0.055, rMid = 0.07, rBot = 0.045,
  belly = 0.34, pinchTop = 0.86, pinchBot = 0.9, seg = 12,
} = {}) {
  const L = len;
  const profile = [
    [0.0008, -L - rBot * 0.55],
    [rBot * 0.62, -L - rBot * 0.22],
    [rBot * 0.95, -L + rBot * 0.18],
    [rBot, -L * pinchBot],
    [rBot * 1.14, -L * 0.72],
    [rMid, -L * belly],
    [rMid * 0.97, -L * (belly - 0.16)],
    [rTop * 1.02, -L * 0.16],
    [rTop, -L * pinchTop * 0.3],
    [rTop * 0.9, -rTop * 0.2],
    [rTop * 0.55, rTop * 0.5],
    [0.0008, rTop * 0.72],
  ];
  return lathe(profile, seg);
}

/* A foot, planted at `pos`: a heel, an instep rising toward the ankle, a ball,
   and real toes with claws. Local space: heel behind (-Z), toes ahead (+Z),
   sole on y = 0. Toes are the cheapest way to stop a leg ending in a stump. */
export function foot(rx, node, mat, {
  pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, len = 0.17, w = 0.075,
  toes = 4, clawMat = null, clawLen = 0.028, toeR = 0.017, bare = false,
} = {}) {
  const S_ = scale, [px, py, pz] = pos, R = rot;
  // heel + arch: an egg, wider at the heel, sitting on the floor
  rx.part(node, blob(w, { sx: 1.0, sy: 0.62, sz: 1.35 }), mat,
    { pos: [px, py + w * 0.6, pz - len * 0.22], rot: R });
  // instep, rising to meet the ankle
  rx.part(node, blob(w * 0.86, { sx: 0.95, sy: 0.9, sz: 1.1 }), mat,
    { pos: [px, py + w * 0.85, pz - len * 0.02], rot: R, scale: S_ });
  // the ball of the foot, where the toes hinge — generous, so the toes grow
  // out of it instead of floating in front of it
  rx.part(node, blob(w * 0.95, { sx: 1.0, sy: 0.52, sz: 0.86 }), mat,
    { pos: [px, py + w * 0.34, pz + len * 0.26], rot: R });
  for (let i = 0; i < toes; i++) {
    const f = toes === 1 ? 0.5 : i / (toes - 1);
    const tx = px + (f - 0.5) * w * 1.5 * S_;
    const tl = len * (0.3 - Math.abs(f - 0.45) * 0.14) * S_;
    const tr = toeR * (1.05 - Math.abs(f - 0.45) * 0.36) * S_;
    rx.part(node, capsule(tr, tl, 3, 6), mat, {
      pos: [tx, py + tr * 1.02, pz + len * 0.44 * S_ + tl * 0.45],
      rot: [Math.PI / 2 - 0.08, (f - 0.5) * 0.5, 0],
    });
    if (clawMat) {
      rx.part(node, claw(tr * 0.86, clawLen * S_, 0.28, 6), clawMat, {
        pos: [tx, py + tr * 0.98, pz + len * 0.44 * S_ + tl * 0.95],
        rot: [Math.PI / 2 + 0.18, (f - 0.5) * 0.5, 0],
      });
    }
  }
  if (!bare) {
    // an ankle cuff so the leg does not simply stop
    rx.part(node, sphere(w * 0.62, 10, 8), mat, { pos: [px, py + w * 1.5, pz - len * 0.28], rot: R });
  }
}

/* A small claw/tooth: a cone bent forward at the tip. */
export function claw(r, len, bend = 0.35, seg = 7) {
  const g = lathe([[r, 0], [r * 0.92, len * 0.45], [r * 0.6, len * 0.8], [r * 0.18, len * 0.96], [0.0008, len]], seg);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setZ(i, pos.getZ(i) + bend * (y / len) * (y / len) * len);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/* --------------------------------------------------------------- the rig */

export class Rig {
  constructor() {
    this.root = new THREE.Group();
    this.nodes = new Map();
    this.buckets = new Map();
    this.nodes.set('root', this.root);
    this._uv = new THREE.Vector2(1, 1);
  }

  /* A rigid animated group. Every part added to it moves with it. */
  node(name, parent = 'root', { pos = null, rot = null } = {}) {
    const g = new THREE.Group();
    if (pos) g.position.set(pos[0], pos[1], pos[2]);
    if (rot) g.rotation.set(rot[0], rot[1], rot[2]);
    const p = typeof parent === 'string' ? this.nodes.get(parent) : parent;
    (p || this.root).add(g);
    this.nodes.set(name, g);
    return g;
  }

  /* Add one part. `uv` multiplies the geometry's own UVs, which is how a part
     keeps the same texel density as the rest of the creature no matter what
     size it is. */
  part(nodeName, geo, mat, { pos = null, rot = null, scale = null, uv = 'auto' } = {}) {
    let g = geo;
    _p.set(0, 0, 0); _q.identity(); _s.set(1, 1, 1);
    if (pos) _p.set(pos[0], pos[1], pos[2]);
    if (rot) _q.setFromEuler(_e.set(rot[0], rot[1], rot[2]));
    if (scale) { if (typeof scale === 'number') _s.setScalar(scale); else _s.set(scale[0], scale[1], scale[2]); }
    _m.compose(_p, _q, _s);
    g = g.index ? g.toNonIndexed() : g;
    if (g !== geo) geo.dispose();
    g.applyMatrix4(_m);

    /* Texel density. A built-in primitive maps one whole tile onto whatever it
       is, so a thigh and a hand get wildly different grain. Scale the UVs from
       the part's own size instead, and every limb reads at the same scale. */
    if (uv === 'auto' || uv !== 1) {
      const a = g.attributes.uv;
      if (a) {
        let su, sv;
        if (uv === 'auto') {
          g.computeBoundingBox();
          const bb = g.boundingBox;
          const w = bb.max.x - bb.min.x, hh = bb.max.y - bb.min.y, d = bb.max.z - bb.min.z;
          const around = Math.PI * (w + d) * 0.5;
          su = around / UV_REF;
          sv = Math.max(hh, around * 0.5) / UV_REF;
        } else { su = uv; sv = uv; }
        for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * su, a.getY(i) * sv);
      }
    }

    const key = `${nodeName}\u0000${mat.uuid}`;
    let b = this.buckets.get(key);
    if (!b) { b = { node: nodeName, mat, geos: [] }; this.buckets.set(key, b); }
    b.geos.push(g);
    return this;
  }

  /* Same part on both sides, mirrored. Cuts the limb code in half and keeps
     left and right genuinely symmetric. */
  mirror(nodeNames, geo, mat, { pos = [0, 0, 0], rot = [0, 0, 0], scale = null, uv = 1 } = {}) {
    const [l, r] = nodeNames;
    this.part(l, geo.clone ? geo.clone() : geo, mat, { pos, rot, scale, uv });
    const mr = [-pos[0], pos[1], pos[2]];
    const rr = [rot[0], -rot[1], -rot[2]];
    this.part(r, geo, mat, { pos: mr, rot: rr, scale, uv });
    return this;
  }

  /* Merge every bucket into one mesh per (node, material) and hang it on the
     node. Returns the root group. */
  build() {
    const meshes = [];
    for (const b of this.buckets.values()) {
      if (!b.geos.length) continue;
      const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
      if (!merged) continue;
      if (b.geos.length > 1) for (const g of b.geos) g.dispose();
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.userData.rigMat = true;
      const node = this.nodes.get(b.node) || this.root;
      node.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    return { root: this.root, nodes: this.nodes, meshes };
  }
}

/* ---------------------------------------------------------- small helpers */

/* A soft dark disc under the feet. Without one, a creature floating in a lamp
   pool has no weight at all; this is the cheapest grounding there is. */
let shadowTex = null;
const shadowMats = new Map();
export function contactShadow(radius = 0.75, opacity = 0.55) {
  if (!shadowTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.72)');
    g.addColorStop(0.78, 'rgba(0,0,0,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
  }
  const key = `${radius}:${opacity}`;
  let mat = shadowMats.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      color: 0x000000, map: shadowTex, transparent: true, opacity,
      depthWrite: false, blending: THREE.NormalBlending,
    });
    shadowMats.set(key, mat);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.015;
  m.userData.noTint = true;
  m.userData.shadow = true;
  return m;
}

/* Eyes that read as eyes: a recessed dark socket, a wet sphere, an iris disc,
   and an emissive pupil. Two glowing dots on a bare skull is what the old
   models did; the socket is what makes it a face. */
export function eye(rx, node, {
  r = 0.05, x = 0.07, y = 0, z = 0, tilt = 0,
  socket = null, iris = null, pupil = null, glint = null, lid = null,
  socketScale = 1.7, brow = null, slit = false,
} = {}) {
  if (socket) {
    // a dark rim standing proud of the face: this is what reads as a socket at
    // 3m, and it also hides the seam where the eyeball enters the skull
    rx.part(node, torus(r * 1.02, r * 0.42, 6, 14), socket,
      { pos: [x, y, z - r * 0.1], rot: [0, 0, tilt], scale: [1, 1, 0.75] });
    rx.part(node, blob(r * socketScale, { sx: 0.9, sy: 1.0, sz: 0.45, w: 10, h: 8 }), socket,
      { pos: [x, y, z - r * 0.55], rot: [0, 0, tilt] });
  }
  // the eyeball itself is the iris: a big coloured globe, not a white ball
  if (iris) rx.part(node, sphere(r, 14, 10), iris, { pos: [x, y, z] });
  if (pupil) {
    rx.part(node, sphere(r * 0.42, 10, 8), pupil,
      { pos: [x, y, z + r * 0.78], scale: slit ? [0.42, 1.15, 0.55] : [0.9, 0.9, 0.5] });
  }
  // a lid over the top third: without it an eye is a marble glued on
  if (lid) {
    const cap = new THREE.SphereGeometry(r * 1.1, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.34);
    rx.part(node, cap, lid, { pos: [x, y, z], rot: [0, 0, tilt] });
  }
  // the catchlight is what makes it look wet rather than painted
  if (glint) {
    rx.part(node, sphere(r * 0.16, 6, 5), glint,
      { pos: [x - r * 0.34, y + r * 0.36, z + r * 0.74] });
  }
  if (brow) {
    rx.part(node, blob(r * 1.05, { sx: 1.6, sy: 0.32, sz: 0.75, w: 8, h: 6 }), brow,
      { pos: [x, y + r * 1.15, z - r * 0.05], rot: [0, 0, tilt * 1.6] });
  }
}

/* Sockets bracketed round a skull, in one call. `z` is the face plane. */
export function eyes(rx, node, mats, {
  r = 0.05, x = 0.07, y = 0, z = 0, tilt = 0, ...rest
} = {}) {
  eye(rx, node, { r, x, y, z, tilt, ...mats, ...rest });
  eye(rx, node, { r, x: -x, y, z, tilt: -tilt, ...mats, ...rest });
}

/* Teeth: a row of little wedges along an arc, upper and lower. */
export function teeth(rig, node, mat, { r = 0.05, count = 6, arc = 1.6, z = 0, y = 0, down = true, len = 0.05 }) {
  for (let i = 0; i < count; i++) {
    const f = count === 1 ? 0.5 : i / (count - 1);
    const a = (f - 0.5) * arc;
    const px = Math.sin(a) * r;
    const pz = z + Math.cos(a) * r * 0.9;
    const s = 0.7 + Math.random() * 0.6;
    rig.part(node, cone(0.012 * s, len * s, 5), mat, {
      pos: [px, y - (down ? len * s * 0.5 : -len * s * 0.5), pz],
      rot: [down ? Math.PI : 0, 0, 0],
    });
  }
}

/* A hand. Not five blobs on a ball: a palm with a heel and a knuckle line, four
   fingers of three segments each with knuckles between them, and a thumb set
   low and rotated across the palm. Fingers curl by `curl` (0 straight, 1 a
   fist), which is what makes a hand look like it is holding something.

   Local space: the wrist is at `pos`, the fingers run toward +Z, the palm
   faces +Y. Rotate the node or pass `rot` for anything else. */
export function hand(rx, node, mat, {
  pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, spread = 0.35, curl = 0.42,
  digits = 4, len = 0.055, r = 0.014, thumb = true, claws = null, clawLen = 0.03,
} = {}) {
  const S_ = scale;
  const px = pos[0], py = pos[1], pz = pos[2];
  const R = rot;
  // palm: a rounded cushion, wider at the knuckles than at the wrist. A box
  // here reads as a cuff at the wrist, which is the tell of a fake hand.
  rx.part(node, blob(0.036 * S_, { sx: 1.0, sy: 0.42, sz: 1.15 }), mat,
    { pos: [px, py, pz + 0.036 * S_], rot: [R[0], R[1], R[2]] });
  // knuckle line: a slightly wider bar, so the fingers have something to leave
  rx.part(node, blob(0.032 * S_, { sx: 1.12, sy: 0.34, sz: 0.5 }), mat,
    { pos: [px, py, pz + 0.074 * S_], rot: [R[0], R[1], R[2]] });
  // the heel of the palm, which is what makes a hand read from behind
  rx.part(node, blob(0.026 * S_, { sx: 1.0, sy: 0.62, sz: 0.9 }), mat,
    { pos: [px, py - 0.006 * S_, pz + 0.004 * S_], rot: R });

  const base = pz + 0.075 * S_;
  for (let i = 0; i < digits; i++) {
    const f = digits === 1 ? 0.5 : i / (digits - 1);
    const across = (f - 0.5) * 0.07 * S_;              // spread across the palm
    const splay = (f - 0.5) * spread;
    const fl = len * S_ * (0.78 + 0.28 * Math.sin(Math.PI * (0.25 + f * 0.6)));
    let fx = px + across;
    let fy = py;
    let fz = base;
    const segLen = [fl * 0.42, fl * 0.33, fl * 0.25];
    const rad = [r * 1.05, r * 0.92, r * 0.78];
    let ang = -0.15 - curl * 0.55;
    for (let k = 0; k < 3; k++) {
      const a = ang + splay * 0.35;
      const dx = Math.sin(a), dy = -Math.sin(curl * 0.25 + k * 0.18) * 0.55, dz = Math.cos(a);
      const mid = [fx + dx * segLen[k] * 0.5, fy + dy * segLen[k] * 0.5, fz + dz * segLen[k] * 0.5];
      rx.part(node, cyl(rad[k] * 0.88, rad[k], segLen[k], 6), mat, {
        pos: mid,
        rot: [-Math.PI / 2 - dy * 1.2 + k * curl * 0.3, a * 0.9, 0],
      });
      if (k < 2) {
        rx.part(node, sphere(rad[k] * 0.98, 6, 5), mat, {
          pos: [fx + dx * segLen[k], fy + dy * segLen[k], fz + dz * segLen[k]],
        });
      } else if (claws) {
        rx.part(node, claw(rad[k] * 0.8, clawLen * S_, 0.2, 6), claws, {
          pos: [fx + dx * segLen[k], fy + dy * segLen[k], fz + dz * segLen[k]],
          rot: [Math.PI / 2 - 0.4 - curl * 0.4, a, 0],
        });
      }
      fx += dx * segLen[k]; fy += dy * segLen[k]; fz += dz * segLen[k];
      ang += curl * 0.3;
    }
  }
  if (thumb) {
    // set low, crossing the palm, two segments
    let tx = px - 0.04 * S_, ty = py - 0.012 * S_, tz = pz + 0.028 * S_;
    const tAng = 0.9 + curl * 0.5;
    for (let k = 0; k < 2; k++) {
      const l = len * S_ * (k ? 0.62 : 0.78);
      const dx = Math.sin(tAng) * 0.5, dz = Math.cos(tAng);
      rx.part(node, cyl(r * 0.95, r * 1.1, l, 6), mat, {
        pos: [tx + dx * l * 0.5, ty + 0.004, tz + dz * l * 0.5],
        rot: [0.4 + k * 0.35, Math.PI / 2 - tAng * 0.55, 0],
      });
      tx += dx * l; tz += dz * l;
    }
  }
}
