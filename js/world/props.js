/* Prop scatter: dressing a floor as set-pieces rather than noise.

   Uniform sprinkling reads as "level generator output". Crates stacked against one
   wall, bones pooled around a stain, braziers in a room's corners: cluster first,
   then the six prop types floorMesh can actually render. Nothing here is solid —
   collision only reads the grid — so a prop may sit anywhere on a walkable cell.

   Index 3 ownership: worldgen (floorgen.js calls this). */

import { CELL } from './collision.js';

const WALL_HUG = 0.3;      // fraction of a tile to push a prop toward its wall
const JITTER = 0.34;       // fraction of a tile of random offset inside the cell

/* Which sides of a cell are not walkable — used to lean props on walls. */
function wallDirs(isFloor, x, y) {
  const out = [];
  if (!isFloor(x - 1, y)) out.push([-1, 0]);
  if (!isFloor(x + 1, y)) out.push([1, 0]);
  if (!isFloor(x, y - 1)) out.push([0, -1]);
  if (!isFloor(x, y + 1)) out.push([0, 1]);
  return out;
}

export function scatterProps({
  rng, theme, grid, width, height, rooms = [],
  tile = 4, avoid = new Set(), density = null,
}) {
  const key = (x, y) => y * width + x;
  const isFloor = (x, y) => x >= 0 && y >= 0 && x < width && y < height && grid[y * width + x] === CELL.FLOOR;

  const floorCells = [];
  for (let i = 0; i < grid.length; i++) if (grid[i] === CELL.FLOOR) floorCells.push({ x: i % width, y: (i / width) | 0 });
  if (!floorCells.length) return [];

  // 9-13% of floor cells, jittered per floor so two seedings of one layout differ
  const dens = density ?? rng.range(0.095, 0.128);
  const budget = Math.max(6, Math.round(floorCells.length * dens));

  const used = new Set(avoid);
  const props = [];

  const put = (cx, cy, type, ox = null, oz = null) => {
    if (props.length >= budget || !isFloor(cx, cy) || used.has(key(cx, cy))) return false;
    used.add(key(cx, cy));
    const sides = wallDirs(isFloor, cx, cy);
    let dx = ox, dz = oz;
    if (dx === null) {
      // unwalled props just drift in the cell; walled ones lean into the wall
      if (sides.length) {
        const s = rng.pick(sides);
        dx = s[0] * tile * WALL_HUG + rng.range(-tile * 0.16, tile * 0.16);
        dz = s[1] * tile * WALL_HUG + rng.range(-tile * 0.16, tile * 0.16);
      } else {
        dx = rng.range(-tile * JITTER, tile * JITTER);
        dz = rng.range(-tile * JITTER, tile * JITTER);
      }
    }
    props.push({
      x: (cx + 0.5) * tile + dx,
      z: (cy + 0.5) * tile + dz,
      type,
      rot: rng.angle(),
      seed: rng.int(0, 1e6),
    });
    return true;
  };

  /* ---- anchors ---------------------------------------------------- */
  const wallAnchors = [];
  const openAnchors = [];
  const corridorAnchors = [];
  const inRoom = new Uint8Array(width * height);
  for (const r of rooms) {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) inRoom[key(x, y)] = 1;
  }
  for (const c of floorCells) {
    const sides = wallDirs(isFloor, c.x, c.y);
    if (sides.length) {
      wallAnchors.push(c);
      if (!inRoom[key(c.x, c.y)]) corridorAnchors.push(c);
    } else openAnchors.push(c);
  }
  if (!openAnchors.length) openAnchors.push(...floorCells);

  /* A set-piece is 1-4 props in a small clump: the anchor cell plus floor
     neighbours, so crates stack and bones scatter instead of dotting a grid. */
  const clump = (anchor, type, max, opts = {}) => {
    if (!anchor) return 0;
    const cands = [anchor];
    const dirs = rng.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]);
    for (const [dx, dy] of dirs) {
      const n = { x: anchor.x + dx, y: anchor.y + dy };
      if (isFloor(n.x, n.y) && !used.has(key(n.x, n.y))) cands.push(n);
    }
    let n = 0;
    for (const c of cands) {
      if (n >= max || props.length >= budget) break;
      if (put(c.x, c.y, type)) n++;
    }
    if (n && opts.pair) {
      // a second clump on the far side of the same room makes a set-piece read as one
      const p = rng.pick([[-1, -1], [1, -1], [-1, 1], [1, 1]]);
      const far = { x: anchor.x + p[0] * 2, y: anchor.y + p[1] * 2 };
      if (isFloor(far.x, far.y) && !used.has(key(far.x, far.y))) put(far.x, far.y, type);
    }
    return n;
  };

  /* Room corner cells, for braziers: lights belong where the sightlines meet. */
  const corners = [];
  for (const r of rooms) {
    if (r.w < 4 || r.h < 4) continue;
    for (const [cx, cy] of [[r.x + 1, r.y + 1], [r.x + r.w - 2, r.y + 1], [r.x + 1, r.y + r.h - 2], [r.x + r.w - 2, r.y + r.h - 2]]) {
      if (isFloor(cx, cy) && !used.has(key(cx, cy))) corners.push({ x: cx, y: cy });
    }
  }

  const pickAnchor = (list) => {
    for (let i = 0; i < 10 && list.length; i++) {
      const c = rng.pick(list);
      if (!used.has(key(c.x, c.y))) return c;
    }
    return null;
  };

  const mix = Object.entries(theme.propMix || { brazier: 2, crate: 4, bones: 3, barrel: 3, pipe: 3, sign: 2 })
    .map(([t, weight]) => ({ t, weight }));
  // floorMesh keeps only the first 7 point lights and braziers are added before the
  // stairs and altar lights, so braziers have to stay scarce or they win the budget
  const brazierCap = rng.int(2, 4);
  let braziers = 0;

  /* One piece at a time, by theme weight. Bounded by guard so a tiny map with no
     room corners cannot spin forever. */
  for (let guard = 0; guard < budget * 8 && props.length < budget; guard++) {
    const type = rng.pickWeighted(mix).t;
    if (type === 'brazier') {
      if (braziers >= brazierCap) continue;
      const anchor = pickAnchor(corners.length && rng.chance(0.75) ? corners : wallAnchors);
      if (anchor) braziers += clump(anchor, 'brazier', Math.min(2, brazierCap - braziers));
    } else if (type === 'crate') {
      clump(pickAnchor(wallAnchors), 'crate', rng.int(2, 4));
    } else if (type === 'barrel') {
      clump(pickAnchor(rng.chance(0.7) ? wallAnchors : corridorAnchors), 'barrel', rng.int(1, 3));
    } else if (type === 'bones') {
      // gore pools in the open, where something was dragged
      const anchor = pickAnchor(rng.chance(0.6) ? openAnchors : floorCells);
      if (anchor) clump(anchor, 'bones', rng.int(2, 4));
    } else if (type === 'pipe') {
      clump(pickAnchor(wallAnchors), 'pipe', rng.int(1, 2));
    } else if (type === 'sign') {
      // signs hang at corridor mouths: wall cells outside rooms
      const anchor = pickAnchor(rng.chance(0.7) && corridorAnchors.length ? corridorAnchors : wallAnchors);
      if (anchor) put(anchor.x, anchor.y, 'sign');
    }
  }

  return props;
}

export default scatterProps;
