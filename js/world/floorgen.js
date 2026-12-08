/* Procedural dungeon generation.

   Five layout archetypes, one per kind of place: a landlord's basement of rooms, a
   mall lattice, twisting tunnels, a catacomb of cubicles, and an arena. A floor is
   one connected walkable component; the stairs sit at the centre of a sealed boss
   chamber with a single one-cell door; the altar sits in another sealed room.

   Sealing is structural rather than cosmetic: each sealed room gets a door cell
   chosen before any corridor is carved, corridors are told to keep clear of the
   room's ring, and sealing closes every other ring cell. Nothing that routes
   through the level passes through a sealed room, so a seal cannot cut the map.

   Output is a plain FloorModel; nothing here touches three.js. */

import { makeRng } from '../core/rng.js';
import { CFG } from '../core/config.js';
import { themeFor } from './themes.js';
import { CELL } from './collision.js';
import { scatterProps } from './props.js';

const { VOID, FLOOR, WALL } = CELL;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/* ---------------------------------------------------------------- grid bits */

const gridIndex = (w, x, y) => y * w + x;
const inZone = (c, r) => c.x >= r.x && c.x < r.x + r.w && c.y >= r.y && c.y < r.y + r.h;
const inb = (w, h, x, y) => x > 0 && y > 0 && x < w - 1 && y < h - 1;

function setCell(grid, w, h, x, y, v = FLOOR) {
  if (inb(w, h, x, y)) grid[gridIndex(w, x, y)] = v;
}

function carveRect(grid, w, h, r) {
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) setCell(grid, w, h, x, y);
}

function overlaps(a, b, pad = 1) {
  return !(a.x + a.w + pad <= b.x || b.x + b.w + pad <= a.x ||
           a.y + a.h + pad <= b.y || b.y + b.h + pad <= a.y);
}

const expand = (r, n) => ({ x: r.x - n, y: r.y - n, w: r.w + n * 2, h: r.h + n * 2 });
const centre = (r) => ({ x: r.x + (r.w >> 1), y: r.y + (r.h >> 1) });
const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

function rectCells(r) {
  const out = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push({ x, y });
  return out;
}

/* Perimeter of a rect, ordered so neighbouring cells are adjacent in the list. */
function ringOrdered(r) {
  const out = [];
  const x1 = r.x + r.w - 1, y1 = r.y + r.h - 1;
  for (let x = r.x - 1; x <= x1 + 1; x++) out.push({ x, y: r.y - 1 });
  for (let y = r.y; y <= y1; y++) out.push({ x: x1 + 1, y });
  out.push({ x: x1 + 1, y: y1 + 1 });          // the fourth corner, or a seal leaks
  for (let x = x1; x >= r.x - 1; x--) out.push({ x, y: y1 + 1 });
  for (let y = y1; y >= r.y; y--) out.push({ x: r.x - 1, y });
  return out;
}

function outwardDirs(cell, room) {
  const dirs = [];
  if (cell.x === room.x - 1) dirs.push([-1, 0]);
  if (cell.x === room.x + room.w) dirs.push([1, 0]);
  if (cell.y === room.y - 1) dirs.push([0, -1]);
  if (cell.y === room.y + room.h) dirs.push([0, 1]);
  return dirs;
}

/* ------------------------------------------------------------ connectivity */

function flood(grid, w, h, sx, sy) {
  const seen = new Uint8Array(w * h);
  if (grid[gridIndex(w, sx, sy)] !== FLOOR) return { n: 0, seen };
  const q = [sx + sy * w];
  seen[sx + sy * w] = 1;
  let n = 0;
  for (let head = 0; head < q.length; head++) {
    const i = q[head];
    const x = i % w, y = (i / w) | 0;
    n++;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (seen[ni] || grid[ni] !== FLOOR) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
  return { n, seen };
}

function countFloor(grid) {
  let n = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === FLOOR) n++;
  return n;
}

function bfs(grid, w, h, sx, sy) {
  const dist = new Int32Array(w * h).fill(-1);
  if (grid[gridIndex(w, sx, sy)] !== FLOOR) return dist;
  const q = [sx + sy * w];
  dist[sx + sy * w] = 0;
  for (let head = 0; head < q.length; head++) {
    const i = q[head];
    const x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (dist[ni] >= 0 || grid[ni] !== FLOOR) continue;
      dist[ni] = dist[i] + 1;
      q.push(ni);
    }
  }
  return dist;
}

function pruneUnreachable(grid, w, h, sx, sy) {
  const { seen } = flood(grid, w, h, sx, sy);
  for (let i = 0; i < grid.length; i++) if (grid[i] === FLOOR && !seen[i]) grid[i] = VOID;
}

/* Void cells touching floor become wall; deeper rock stays void so the level reads
   as platforms in fog instead of an infinite wall. */
function buildWalls(grid, w, h) {
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = gridIndex(w, x, y);
      if (grid[i] !== VOID) continue;
      let touches = false;
      for (let dy = -1; dy <= 1 && !touches; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          if (grid[gridIndex(w, nx, ny)] === FLOOR) { touches = true; break; }
        }
      }
      if (touches) grid[i] = WALL;
    }
  }
}

/* --------------------------------------------------------------- corridors */

/* L from a to b, so callers can chain bends without axis-alignment maths. */
function laneCells(a, b, horizFirst) {
  const out = [];
  if (horizFirst) {
    const [s, e] = a.x <= b.x ? [a.x, b.x] : [b.x, a.x];
    for (let x = s; x <= e; x++) out.push({ x, y: a.y });
    const [t, u] = a.y <= b.y ? [a.y, b.y] : [b.y, a.y];
    for (let y = t; y <= u; y++) out.push({ x: b.x, y });
  } else {
    const [t, u] = a.y <= b.y ? [a.y, b.y] : [b.y, a.y];
    for (let y = t; y <= u; y++) out.push({ x: a.x, y });
    const [s, e] = a.x <= b.x ? [a.x, b.x] : [b.x, a.x];
    for (let x = s; x <= e; x++) out.push({ x, y: b.y });
  }
  return out;
}

function crossesAny(cells, rects) {
  for (const c of cells) {
    for (const r of rects) {
      if (c.x >= r.x && c.x < r.x + r.w && c.y >= r.y && c.y < r.y + r.h) return true;
    }
  }
  return false;
}

/* Corridor between two cells. The midpoint bend keeps it from always being a
   clean L (that L is what makes a floor look generated). It will not cut through
   a protected rect such as a sealed room's ring. */
function carveCorridor(grid, w, h, a, b, rng, { width = 1, avoid = [], bend = 2 } = {}) {
  const mid = bend > 0
    ? { x: Math.round((a.x + b.x) / 2) + rng.int(-bend, bend), y: Math.round((a.y + b.y) / 2) + rng.int(-bend, bend) }
    : null;
  const plans = mid ? [[a, mid, b], [a, b]] : [[a, b]];
  let cells = null;
  let clean = null;
  for (const pts of plans) {
    const candidate = [];
    for (let i = 0; i + 1 < pts.length; i++) candidate.push(...laneCells(pts[i], pts[i + 1], rng.chance(0.5)));
    if (!cells) cells = candidate;
    if (!crossesAny(candidate, avoid)) { clean = candidate; break; }
  }
  // no straight-ish line is clear: walk around the protected rects instead
  let use = clean;
  if (!use && avoid.length) use = routeAround(grid, w, h, a, b, avoid);
  if (!use) use = cells;
  const half = Math.max(0, width - 1);
  for (const c of use) {
    for (let dy = 0; dy <= half; dy++) for (let dx = 0; dx <= half; dx++) setCell(grid, w, h, c.x + dx, c.y + dy);
  }
}

/* Shortest 4-neighbour path that stays out of `rects`. Used when the corridor's
   straight legs would cut through a sealed room's ring. */
function routeAround(grid, w, h, a, b, rects) {
  const blocked = (x, y) => rects.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
  if (blocked(a.x, a.y) || blocked(b.x, b.y)) return null;
  const start = gridIndex(w, a.x, a.y), goal = gridIndex(w, b.x, b.y);
  const prev = new Int32Array(w * h).fill(-1);
  const seen = new Uint8Array(w * h);
  const q = [start];
  seen[start] = 1;
  let found = false;
  for (let head = 0; head < q.length && !found; head++) {
    const i = q[head], x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (!inb(w, h, nx, ny)) continue;
      const ni = gridIndex(w, nx, ny);
      if (seen[ni] || blocked(nx, ny)) continue;
      seen[ni] = 1;
      prev[ni] = i;
      if (ni === goal) { found = true; break; }
      q.push(ni);
    }
  }
  if (!found) return null;
  const cells = [];
  for (let cur = goal; cur !== start && cur >= 0; cur = prev[cur]) cells.push({ x: cur % w, y: (cur / w) | 0 });
  cells.push(a);
  cells.reverse();
  return cells;
}

/* Nearest floor cell outside every one of `rects`, ring by ring: the far end of a
   doorway being punched through a wall. */
function nearestFloorOutside(grid, w, h, cell, rects, maxR = 12) {
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cell.x + dx, y = cell.y + dy;
        if (!inb(w, h, x, y)) continue;
        if (rects.some((rect) => inZone({ x, y }, rect))) continue;
        if (grid[gridIndex(w, x, y)] === FLOOR) return { x, y };
      }
    }
  }
  return null;
}

/* Nearest walkable cell to a point, ring by ring: used to rescue a point that a
   later pass (a pillar, a seal) turned into rock. */
function nearestFloor(grid, w, h, cell) {
  for (let r = 0; r <= 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = cell.x + dx, y = cell.y + dy;
        if (inb(w, h, x, y) && grid[gridIndex(w, x, y)] === FLOOR) return { x, y };
      }
    }
  }
  return cell;
}

function unreachedRooms(grid, w, h, rooms, seedCell) {
  const { seen } = flood(grid, w, h, seedCell.x, seedCell.y);
  return rooms.filter((r) => { const c = centre(r); return !seen[gridIndex(w, c.x, c.y)]; });
}

/* Stitch orphans back to the main body. Corridors keep clear of protected rings,
   so a repair can never quietly open a second door in a sealed room. */
function repairConnectivity(grid, w, h, lost, seedCell, rng, avoid = []) {
  const { seen } = flood(grid, w, h, seedCell.x, seedCell.y);
  for (const r of lost) {
    const c = centre(r);
    let found = null;
    for (let radius = 1; radius <= 26 && !found; radius++) {
      for (let dy = -radius; dy <= radius && !found; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue;
          const x = c.x + dx, y = c.y + dy;
          if (!inb(w, h, x, y)) continue;
          if (seen[gridIndex(w, x, y)]) { found = { x, y }; break; }
        }
      }
    }
    if (found) carveCorridor(grid, w, h, c, found, rng, { avoid });
  }
}

/* Connect rooms into a tree by nearest centre, add loops, and hang the special
   rooms (boss, altar) off it as leaves through their own doors. Leaves matter:
   nothing routes through a sealed room, so sealing one cannot orphan a region. */
function connectRooms(grid, w, h, rooms, rng, opts) {
  const { normal = [], leaves = [], anchors = new Map(), avoid = [], loops = 2, width2Chance = 0.2, width3Chance = 0, bend = 2 } = opts;
  if (!normal.length) return;
  const C = rooms.map(centre);
  const anchorOf = (i) => anchors.get(i) || C[i];

  const link = (i, j, leaf = false) => {
    // wide corridors on the 'rooms' floor are half the density trick and give
    // fights somewhere to run; a leaf corridor stays 1 wide so its door stays 1 wide
    const roll = rng.next();
    const width = leaf ? 1 : roll < (width3Chance ?? 0.2) ? 3 : roll < (width3Chance ?? 0.2) + width2Chance ? 2 : 1;
    carveCorridor(grid, w, h, anchorOf(i), anchorOf(j), rng, { width, avoid, bend: leaf ? 1 : bend });
  };

  const inTree = new Set([normal[0]]);
  const rest = new Set(normal.slice(1));
  while (rest.size) {
    let bi = -1, bj = -1, bd = Infinity;
    for (const i of inTree) {
      for (const j of rest) {
        const d = manhattan(C[i], C[j]);
        if (d < bd) { bd = d; bi = i; bj = j; }
      }
    }
    if (bj < 0) break;
    link(bi, bj);
    inTree.add(bj);
    rest.delete(bj);
  }

  for (let k = 0; k < loops; k++) {
    const i = rng.pick(normal), j = rng.pick(normal);
    if (i !== j) link(i, j);
  }

  for (const li of leaves) {
    let bj = -1, bd = Infinity;
    for (const ni of normal) {
      const d = manhattan(C[li], C[ni]);
      if (d < bd) { bd = d; bj = ni; }
    }
    if (bj >= 0) link(li, bj, true);
  }
}

/* ---------------------------------------------------------------- sealing */

/* Every sealed room gets its door before any corridor exists: a ring cell plus the
   cell beyond it. Preferring a door that already leads somewhere keeps an existing
   connecting corridor and avoids carving a stub out of solid rock. Only sides with
   a cell beyond them inside the map are eligible: a door into the void is no door. */
function pickDoor(grid, w, h, room, rng, accept = null) {
  const sides = [];
  for (const c of ringOrdered(room)) {
    if (!inb(w, h, c.x, c.y)) continue;
    const dirs = outwardDirs(c, room);
    if (dirs.length !== 1) continue;
    const [dx, dy] = dirs[0];
    const outer = { x: c.x + dx, y: c.y + dy };
    if (!inb(w, h, outer.x, outer.y)) continue;
    const lead = grid[gridIndex(w, outer.x, outer.y)] === FLOOR;
    sides.push({ ring: c, outer, lead });
  }
  const allowed = accept ? sides.filter(accept) : sides;
  const pool = allowed.length ? allowed : sides;
  const lead = pool.filter((s) => s.lead);
  if (lead.length) return rng.pick(lead);
  return rng.pick(pool.length ? pool : [{ ring: centre(room), outer: centre(room), lead: false }]);
}

/* Up to `count` doors on distinct sides of a room, for a room that needs more than
   one way out. Doors on different sides keep the exits visibly apart. */
function pickDoors(grid, w, h, room, rng, count) {
  const bySide = new Map();
  for (const c of ringOrdered(room)) {
    if (!inb(w, h, c.x, c.y)) continue;
    const dirs = outwardDirs(c, room);
    if (dirs.length !== 1) continue;
    const [dx, dy] = dirs[0];
    const outer = { x: c.x + dx, y: c.y + dy };
    if (!inb(w, h, outer.x, outer.y)) continue;
    const side = dx === -1 ? 'w' : dx === 1 ? 'e' : dy === -1 ? 'n' : 's';
    if (!bySide.has(side)) bySide.set(side, []);
    bySide.get(side).push({ ring: c, outer, lead: grid[gridIndex(w, outer.x, outer.y)] === FLOOR });
  }
  const out = [];
  for (const side of rng.shuffle([...bySide.keys()])) {
    if (out.length >= count) break;
    const cands = bySide.get(side);
    out.push(cands.find((c) => c.lead) || rng.pick(cands));
  }
  return out;
}

/* Keep the doorways, wall up the rest of the ring. Because corridors were kept out
   of the ring, the only floor cells in it are the doors, so this cannot cut a path
   that was going somewhere. */
function sealRoom(grid, w, h, room, doors) {
  const keep = new Set(doors.map((d) => gridIndex(w, d.ring.x, d.ring.y)));
  for (const c of ringOrdered(room)) {
    if (!inb(w, h, c.x, c.y)) continue;
    if (keep.has(gridIndex(w, c.x, c.y))) continue;
    if (grid[gridIndex(w, c.x, c.y)] === FLOOR) grid[gridIndex(w, c.x, c.y)] = VOID;
  }
  for (const d of doors) setCell(grid, w, h, d.ring.x, d.ring.y);
}

/* ---------------------------------------------------------------- layouts */

/* 'rooms': the readable floor. Rooms packed Borg-style into a BSP of the map, so
   the floor is dense, with wide corridors and loops so fights have an escape. */
function layoutRooms(grid, w, h, rng, index) {
  const flipX = rng.chance(0.5), flipY = rng.chance(0.5);
  const bs = rng.int(7, 8);
  const minLeaf = rng.int(6, 7);
  const mergeP = rng.range(0.05, 0.14);
  const leaves = [];

  const split = (r, depth) => {
    const cx = r.w >= minLeaf * 2, cy = r.h >= minLeaf * 2;
    if ((!cx && !cy) || depth > 6 || (depth > 0 && rng.chance(mergeP))) { leaves.push(r); return; }
    const axisX = cx && (!cy || (r.w > r.h ? rng.chance(0.72) : rng.chance(0.28)));
    if (axisX) {
      const cut = rng.int(minLeaf, r.w - minLeaf);
      split({ x: r.x, y: r.y, w: cut, h: r.h }, depth + 1);
      split({ x: r.x + cut, y: r.y, w: r.w - cut, h: r.h }, depth + 1);
    } else {
      const cut = rng.int(minLeaf, r.h - minLeaf);
      split({ x: r.x, y: r.y, w: r.w, h: cut }, depth + 1);
      split({ x: r.x, y: r.y + cut, w: r.w, h: r.h - cut }, depth + 1);
    }
  };

  // the boss chamber is cut out first so it is always big enough and always has room
  // for its door ring; the rest of the map is split around it
  const boss = { x: 3, y: 3, w: bs, h: bs };
  const rightX = boss.x + bs + 2;
  const lowerY = boss.y + bs + 2;
  // the split covers the whole interior, not an inset: the outer ring of void is
  // enough for the walls, and every cell spent on margin is a cell not in a room
  const regions = [
    { x: rightX, y: 1, w: w - 1 - rightX, h: lowerY - 1 },
    { x: 1, y: lowerY, w: w - 2, h: h - 1 - lowerY },
  ];
  for (const r of regions) if (r.w >= 5 && r.h >= 5) split(r, 0);

  const raw = [boss];
  for (const l of leaves) {
    const r = { x: l.x + 1, y: l.y + 1, w: l.w - 2, h: l.h - 2 };
    if (r.w < 4 || r.h < 4) continue;
    raw.push(r);
  }

  // The room the floor opens in, reserved in the corner opposite the boss: 5-6
  // cells, its ring kept clear so it can be sealed down to two doors. The first
  // thing the player sees is then a room with walls and a way out, not whatever
  // the split happened to leave there.
  const es = rng.int(5, 6);
  const entry = { x: w - 3 - es, y: h - 3 - es, w: es, h: es };
  for (let i = raw.length - 1; i > 0; i--) if (overlaps(raw[i], entry, 2)) raw.splice(i, 1);
  raw.push(entry);

  // Cap the room size and top the count up while we are at it: a warehouse with
  // nothing in it is a bad first ten seconds and a bad fight, and loot needs
  // distinct rooms to hide in. Splitting costs two cells of wall per cut.
  const MAX_ROOM = 9;                                // cells on a side, boss exempt
  const splitRoom = (i) => {
    const r = raw[i];
    const across = r.w >= r.h;
    const len = across ? r.w : r.h;
    if (len < 10) return false;
    const a = Math.floor((len - 2) / 2);
    const b = len - 2 - a;
    const first = across ? { ...r, w: a } : { ...r, h: a };
    const second = across ? { ...r, x: r.x + a + 2, w: b } : { ...r, y: r.y + a + 2, h: b };
    raw.splice(i, 1, first, second);
    return true;
  };
  for (let guard = 0; guard < 32; guard++) {
    const big = raw.findIndex((r, i) => i > 0 && (r.w > MAX_ROOM || r.h > MAX_ROOM) && Math.max(r.w, r.h) >= 10);
    if (big > 0 && splitRoom(big)) continue;
    if (raw.length >= 9) break;
    let bi = -1, best = 0;
    for (let i = 1; i < raw.length; i++) {
      if (Math.max(raw[i].w, raw[i].h) < 10) continue;
      if (raw[i].w * raw[i].h > best) { best = raw[i].w * raw[i].h; bi = i; }
    }
    if (bi < 0 || !splitRoom(bi)) break;
  }
  // after the splits, which shift indices, find the entry room by identity again
  const entryIndex = raw.indexOf(entry);
  const mirror = (r) => ({ x: flipX ? w - r.x - r.w : r.x, y: flipY ? h - r.y - r.h : r.y, w: r.w, h: r.h });
  const rooms = raw.map(mirror);
  for (const r of rooms) carveRect(grid, w, h, r);

  // Grow rooms into the wall gaps they can spare. One cell of wall has to survive
  // between two rooms, so a room only takes a side nobody else is using: that is
  // where the density comes from without collapsing rooms into one hall. The rooms
  // stop at 9 cells a side and at half the map between them; the corridors make up
  // the rest. Without those caps the big maps grow into one open plain, dense but
  // with no walls left to fight around.
  let roomArea = rooms.reduce((a, r) => a + r.w * r.h, 0);
  const roomCap = w * h * 0.5;
  for (let i = 1; i < rooms.length; i++) {
    const r = rooms[i];
    if (i === entryIndex) continue;                 // the entry room stays modest
    for (let attempt = 0; attempt < 18; attempt++) {
      const side = rng.int(0, 3);
      const g = side === 0 ? { x: r.x - 1, y: r.y, w: r.w + 1, h: r.h }
        : side === 1 ? { x: r.x, y: r.y, w: r.w + 1, h: r.h }
        : side === 2 ? { x: r.x, y: r.y - 1, w: r.w, h: r.h + 1 }
        : { x: r.x, y: r.y, w: r.w, h: r.h + 1 };
      if (g.x < 1 || g.y < 1 || g.x + g.w > w - 1 || g.y + g.h > h - 1) continue;
      if (g.w > 9 || g.h > 9) continue;            // 9 cells on a side is the ceiling
      if (overlaps(rooms[0], g, 2)) continue;      // the boss keeps its moat
      if (overlaps(rooms[entryIndex], g, 2)) continue;
      if (rooms.some((o, j) => j !== i && overlaps(o, g, 1))) continue;
      const gain = g.w * g.h - r.w * r.h;
      if (roomArea + gain > roomCap) continue;
      roomArea += gain;
      Object.assign(r, g);
      carveRect(grid, w, h, r);
    }
  }
  return { rooms, bossIndex: 0, entryIndex, loops: Math.max(3, Math.round(rooms.length * 1.0)), width2Chance: 0.3, width3Chance: 0.04, bend: 2 };
}

/* 'warren': tunnels that twist, pockets of cave, dead ends with something in them. */
function layoutWarren(grid, w, h, rng) {
  const rooms = [];
  const bs = 7;
  const boss = {
    x: rng.chance(0.5) ? 2 : w - bs - 2,
    y: rng.chance(0.5) ? 2 : h - bs - 2,
    w: bs, h: bs,
  };
  carveRect(grid, w, h, boss);
  rooms.push(boss);

  const pockets = [];
  for (let i = 0; i < 70 && pockets.length < 15; i++) {
    const cave = rng.chance(0.12);
    const rw = cave ? 5 : rng.int(2, 3), rh = cave ? 5 : rng.int(2, 3);
    const r = { x: rng.int(2, w - rw - 2), y: rng.int(2, h - rh - 2), w: rw, h: rh };
    if (overlaps(boss, r, 3)) continue;
    if (rooms.some((o) => overlaps(o, r, 2))) continue;
    rooms.push(r);
    pockets.push(r);
    carveRect(grid, w, h, r);
  }

  // walkers: aimless 1-wide tunnels, the source of the warren's dead ends
  const steps = Math.round(w * h / 26);
  for (let wk = 0; wk < 3; wk++) {
    const startRoom = rng.pick(pockets.length ? pockets : rooms);
    let x = centre(startRoom).x, y = centre(startRoom).y;
    let dir = rng.pick(DIRS);
    for (let s = 0; s < steps; s++) {
      setCell(grid, w, h, x, y);
      if (rng.chance(0.34)) dir = rng.pick(DIRS);
      const nx = x + dir[0], ny = y + dir[1];
      if (!inb(w, h, nx, ny)) { dir = [-dir[0], -dir[1]]; continue; }
      x = nx; y = ny;
      // the occasional widening is a cave pocket, and it can hold loot
      if (rng.chance(0.035)) {
        const r = { x: x - 1, y: y - 1, w: 2, h: 2 };
        if (r.x > 1 && r.y > 1 && r.x + r.w < w - 1 && r.y + r.h < h - 1 && !rooms.some((o) => overlaps(o, r, 2))) {
          rooms.push(r);
          carveRect(grid, w, h, r);
        }
      }
    }
  }
  return { rooms, bossIndex: 0, loops: Math.max(2, Math.round(rooms.length * 0.3)), width2Chance: 0.08, bend: 5 };
}

/* 'arena': one big hall, a corridor ring around it, small chambers hanging off. */
function layoutArena(grid, w, h, rng, index) {
  const hwMax = Math.max(10, Math.min(18, w - 14));
  const hhMax = Math.max(10, Math.min(18, h - 14));
  const hw = Math.max(10, Math.min(hwMax, rng.int(10, 14) + (index >= 8 ? 2 : 0)));
  const hh = Math.max(10, Math.min(hhMax, hw + rng.int(-2, 1)));
  const hx = Math.max(4, Math.round((w - hw) / 2));
  const hy = Math.max(4, Math.round((h - hh) / 2));
  const hall = { x: hx, y: hy, w: hw, h: hh };
  carveRect(grid, w, h, hall);

  // the ring: a closed loop two cells out from the hall, clear of its door ring
  const ring = { x: hx - 2, y: hy - 2, w: hw + 4, h: hh + 4 };
  for (let x = ring.x; x < ring.x + ring.w; x++) {
    setCell(grid, w, h, x, ring.y);
    setCell(grid, w, h, x, ring.y + ring.h - 1);
  }
  for (let y = ring.y; y < ring.y + ring.h; y++) {
    setCell(grid, w, h, ring.x, y);
    setCell(grid, w, h, ring.x + ring.w - 1, y);
  }

  const rooms = [hall];
  const connectToRing = (r) => {
    const c = centre(r);
    let best = null, bd = Infinity;
    for (let x = ring.x; x < ring.x + ring.w; x++) {
      for (const y of [ring.y, ring.y + ring.h - 1]) {
        const d = Math.abs(c.x - x) + Math.abs(c.y - y);
        if (d < bd) { bd = d; best = { x, y }; }
      }
    }
    for (let y = ring.y; y < ring.y + ring.h; y++) {
      for (const x of [ring.x, ring.x + ring.w - 1]) {
        const d = Math.abs(c.x - x) + Math.abs(c.y - y);
        if (d < bd) { bd = d; best = { x, y }; }
      }
    }
    if (best) carveCorridor(grid, w, h, c, best, rng, { avoid: [expand(hall, 1)], bend: 1 });
  };

  // chambers off each side, fitted into the margin between the ring and the wall
  const sides = [
    { axis: 1, sign: -1 }, { axis: 1, sign: 1 }, { axis: 0, sign: -1 }, { axis: 0, sign: 1 },
  ];
  for (const side of sides) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const depth = rng.int(3, 4);
      const span = rng.int(4, 6);
      let r;
      if (side.axis === 1) {
        const y = side.sign < 0 ? ring.y - depth - 1 : ring.y + ring.h;
        const x = rng.int(ring.x, Math.max(ring.x, ring.x + ring.w - span));
        r = { x, y, w: span, h: depth };
      } else {
        const x = side.sign < 0 ? ring.x - span - 1 : ring.x + ring.w;
        const y = rng.int(ring.y, Math.max(ring.y, ring.y + ring.h - depth));
        r = { x, y, w: span, h: depth };
      }
      if (r.x < 2 || r.y < 2 || r.x + r.w > w - 2 || r.y + r.h > h - 2) continue;
      if (rooms.some((o) => overlaps(o, r, 3))) continue;
      if (overlaps(ring, r, 2)) continue;
      rooms.push(r);
      carveRect(grid, w, h, r);
      connectToRing(r);
      break;
    }
  }

  // annexes: the arena needs enough distinct rooms to hang loot and the altar off,
  // and they must be reachable without crossing the hall
  for (let attempt = 0; attempt < 400 && rooms.length < 9; attempt++) {
    const rw = rng.int(3, 4), rh = rng.int(3, 4);
    const r = { x: rng.int(2, w - rw - 2), y: rng.int(2, h - rh - 2), w: rw, h: rh };
    if (overlaps(hall, r, 2)) continue;          // may open onto the ring, never into the hall
    if (rooms.some((o) => overlaps(o, r, 2))) continue;
    rooms.push(r);
    carveRect(grid, w, h, r);
    connectToRing(r);
  }
  return { rooms, bossIndex: 0, loops: 0 };
}

/* 'grid': a mall. Straight corridors on a lattice, shops carved into the blocks,
   sightlines down every aisle. */
function layoutGrid(grid, w, h, rng) {
  const pitch = rng.int(5, 5);
  const bs = rng.int(7, 8);
  const corner = rng.chance(0.55);
  const boss = {
    x: corner ? (rng.chance(0.5) ? 2 : w - bs - 2) : Math.max(4, Math.round((w - bs) / 2) + rng.int(-2, 2)),
    y: corner ? (rng.chance(0.5) ? 2 : h - bs - 2) : Math.max(4, Math.round((h - bs) / 2) + rng.int(-2, 2)),
    w: bs, h: bs,
  };
  const blocked = expand(boss, 1);       // the lattice keeps clear of the boss seal

  const xs = [], ys = [];
  for (let x = 3; x <= w - 4; x += pitch) xs.push(x);
  for (let y = 3; y <= h - 4; y += pitch) ys.push(y);
  if (xs.length < 3 || ys.length < 3) return null;

  const inBlocked = (x, y) => x >= blocked.x && x < blocked.x + blocked.w && y >= blocked.y && y < blocked.y + blocked.h;
  for (const y of ys) for (let x = 3; x <= w - 4; x++) if (!inBlocked(x, y)) setCell(grid, w, h, x, y);
  for (const x of xs) for (let y = 3; y <= h - 4; y++) if (!inBlocked(x, y)) setCell(grid, w, h, x, y);

  const rooms = [boss];
  carveRect(grid, w, h, boss);

  const lineAt = (arr, i, end) => (i + 1 < arr.length ? arr[i + 1] : end);
  for (let j = 0; j < ys.length; j++) {
    for (let i = 0; i < xs.length; i++) {
      const x0 = xs[i] + 1, y0 = ys[j] + 1;
      const bw = lineAt(xs, i, w - 4) - xs[i] - 1;
      const bh = lineAt(ys, j, h - 4) - ys[j] - 1;
      if (bw < 4 || bh < 4) continue;
      if (overlaps(boss, { x: x0, y: y0, w: bw, h: bh }, 2)) continue;
      if (!rng.chance(0.9)) continue;               // some units are still shuttered
      const sw = Math.min(4, bw - 2), sh = Math.min(4, bh - 2);
      const sx = x0 + ((bw - sw) >> 1), sy = y0 + ((bh - sh) >> 1);
      carveRect(grid, w, h, { x: sx, y: sy, w: sw, h: sh });
      // one doorway through the shuttering: a shop, not a passage
      const side = rng.int(0, 3);
      const door = side === 0 ? { x: sx - 1, y: sy + rng.int(0, sh - 1) }
        : side === 1 ? { x: sx + sw, y: sy + rng.int(0, sh - 1) }
        : side === 2 ? { x: sx + rng.int(0, sw - 1), y: sy - 1 }
        : { x: sx + rng.int(0, sw - 1), y: sy + sh };
      setCell(grid, w, h, door.x, door.y);
      rooms.push({ x: sx, y: sy, w: sw, h: sh });
    }
  }
  return { rooms, bossIndex: 0, loops: 0, width2Chance: 0, bend: 0 };
}

/* 'catacomb': many small cells, dense 1-wide corridors, no room to swing. */
function layoutCatacomb(grid, w, h, rng) {
  const rooms = [];
  const bs = 7;
  const boss = {
    x: rng.chance(0.5) ? 2 : w - bs - 2,
    y: rng.chance(0.5) ? 2 : h - bs - 2,
    w: bs, h: bs,
  };
  carveRect(grid, w, h, boss);
  rooms.push(boss);

  // chapels first, so there is always somewhere with headroom for a stand-up fight
  for (let attempt = 0, made = 0; attempt < 200 && made < 2; attempt++) {
    const r = { x: rng.int(2, w - 7), y: rng.int(2, h - 7), w: 5, h: 5 };
    if (overlaps(boss, r, 3)) continue;
    if (rooms.some((o) => overlaps(o, r, 2))) continue;
    rooms.push(r);
    carveRect(grid, w, h, r);
    made++;
  }

  const pitch = 6;
  for (let y0 = 3; y0 + 4 <= h - 2; y0 += pitch) {
    for (let x0 = 3; x0 + 4 <= w - 2; x0 += pitch) {
      if (rng.chance(0.12)) continue;               // a collapsed cell block
      const rw = rng.int(3, 4), rh = rng.int(3, 4);
      const r = { x: x0 + rng.int(0, 4 - rw), y: y0 + rng.int(0, 4 - rh), w: rw, h: rh };
      if (overlaps(boss, r, 3)) continue;
      if (rooms.some((o) => overlaps(o, r, 2))) continue;
      rooms.push(r);
      carveRect(grid, w, h, r);
    }
  }
  return { rooms, bossIndex: 0, loops: 2, width2Chance: 0.05, bend: 1 };
}

/* Top up the room list with small closed-on-three-sides closets carved out of
   spare rock. Loot needs distinct rooms to hide in, and a floor with four rooms
   cannot furnish five boxes. Does nothing when the layout has already used its
   space, which is the common case. */
function addClosets(grid, w, h, rooms, bossIndex, rng, want = 9) {
  const boss = rooms[bossIndex];
  for (let attempt = 0; attempt < 500 && rooms.length < want; attempt++) {
    const rw = rng.int(3, 4), rh = rng.int(3, 4);
    const r = { x: rng.int(2, w - rw - 2), y: rng.int(2, h - rh - 2), w: rw, h: rh };
    if (overlaps(boss, r, 3)) continue;
    if (rooms.some((o) => overlaps(o, r, 2))) continue;
    rooms.push(r);
    carveRect(grid, w, h, r);
  }
}

const LAYOUTS = {
  rooms: layoutRooms,
  warren: layoutWarren,
  arena: layoutArena,
  grid: layoutGrid,
  catacomb: layoutCatacomb,
};

/* Floor 1 has to teach the game and floor 9 has to land: those two are locked.
   In between, the theme names its own architecture and occasionally remixes. */
function pickArchetype(theme, index, rng) {
  if (index <= 1) return 'rooms';
  if (index >= 9) return 'arena';
  if (theme.layoutAlt?.length && rng.chance(0.22)) return rng.pick(theme.layoutAlt);
  return LAYOUTS[theme.layout] ? theme.layout : 'rooms';
}

/* -------------------------------------------------------- pillars & start */

/* 2x2 pillars inside big rooms: cover that still leaves a walkable loop around
   it. The two-cell margin from the walls is what keeps them from ever being the
   only route, and the connectivity check proves it. */
function placePillars(grid, w, h, rooms, rng, theme, clearCells, maxClusters = Infinity) {
  const clusters = [];
  const chance = theme.pillarChance ?? 0.25;
  for (const room of rooms) {
    if (clusters.length >= maxClusters) break;
    if (room.w < 5 || room.h < 5) continue;
    // a margin of one in a small room still leaves a walkable ring around a pillar
    const margin = Math.min(2, (Math.min(room.w, room.h) - 3) >> 1);
    for (let y = room.y + margin; y <= room.y + room.h - margin - 2; y += 2) {
      if (clusters.length >= maxClusters) break;
      for (let x = room.x + margin; x <= room.x + room.w - margin - 2; x += 2) {
        if (clusters.length >= maxClusters) break;
        // never cover the stairs or the altar themselves; a pillar beside them is
        // cover, not a barricade
        if (clearCells.some((c) => Math.abs(c.x - x) <= 1 && Math.abs(c.y - y) <= 1)) continue;
        if (!rng.chance(chance)) continue;
        const cells = [{ x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 }];
        if (!cells.every((c) => grid[gridIndex(w, c.x, c.y)] === FLOOR)) continue;
        for (const c of cells) grid[gridIndex(w, c.x, c.y)] = WALL;
        clusters.push(cells);
      }
    }
  }
  return clusters;
}

function verifyPillars(grid, w, h, clusters, seed) {
  let dropped = 0;
  for (;;) {
    const total = countFloor(grid);
    const { n } = flood(grid, w, h, seed.x, seed.y);
    if (n === total) break;
    // the newest cluster is the offender: put it back
    const cells = clusters.pop();
    if (!cells) break;
    for (const c of cells) grid[gridIndex(w, c.x, c.y)] = FLOOR;
    dropped++;
  }
  return dropped;
}

/* The first cell the player stands on: the middle of the room, so there is space in
   at least three directions rather than a wall in the face. Openness beats distance
   from the middle, because a pillar in the middle of a room is not a place to wake up. */
function roomLandingCell(grid, w, room) {
  const c = centre(room);
  const openAt = (p) => DIRS.every(([dx, dy]) => grid[gridIndex(w, p.x + dx, p.y + dy)] === FLOOR);
  let best = null, bestScore = -Infinity;
  for (const p of rectCells(room)) {
    if (grid[gridIndex(w, p.x, p.y)] !== FLOOR) continue;
    const score = (openAt(p) ? 8 : 0) - (Math.abs(p.x - c.x) + Math.abs(p.y - c.y));
    if (score > bestScore) { bestScore = score; best = p; }
  }
  return best;
}

/* The ways into a room: how many separate openings it has, and how wide the widest
   one is. A room with one three-cell-wide mouth is better connected than a room with
   two one-cell doors, so both numbers matter when judging a spawning room. */
function ringOpenings(grid, w, h, room) {
  const open = ringOrdered(room).map((c) => inb(w, h, c.x, c.y) && grid[gridIndex(w, c.x, c.y)] === FLOOR);
  const n = open.length;
  const paved = open.reduce((k, v) => k + (v ? 1 : 0), 0);
  if (!n) return { runs: 0, widest: 0, open: 0 };
  if (open.every(Boolean)) return { runs: 1, widest: n, open: n };
  let runs = 0, widest = 0, cur = 0;
  for (let i = 0; i < n * 2; i++) {
    if (open[i % n]) { cur++; widest = Math.min(n, Math.max(widest, cur)); }
    else cur = 0;
  }
  for (let i = 0; i < n; i++) if (open[i] && !open[(i - 1 + n) % n]) runs++;
  return { runs, widest: Math.min(widest, n), open: paved };
}

/* "Somewhere to go": more than one opening, or one you could drive a cart through. */
function hasWayOut(grid, w, h, room) {
  const { runs, widest } = ringOpenings(grid, w, h, room);
  return runs >= 2 || widest >= 3;
}

/* Start as far from the stairs as the map allows, but never so close that the
   walk is a formality: BFS(start -> stairs) must be >= 55% of the map's own
   maximum distance from start.

   Among the rooms that satisfy that, prefer the one that makes a good first room:
   modest (4-6 cells), two door-sized openings rather than one concourse, and a
   landing cell with floor on every side so the player has space in three
   directions and the way out is in view. `ensureWayOut` gets a chance to give a
   one-door room a second before it is judged. */
function pickStart({ grid, w, h, rooms, stairsCell, exclude, altarCell = null, rng, ensureWayOut = null }) {
  const sIdx = gridIndex(w, stairsCell.x, stairsCell.y);
  const toStairs = bfs(grid, w, h, stairsCell.x, stairsCell.y);
  const openCell = (cell) => DIRS.every(([dx, dy]) => grid[gridIndex(w, cell.x + dx, cell.y + dy)] === FLOOR);

  const options = [];
  for (let i = 0; i < rooms.length; i++) {
    if (exclude.has(i)) continue;
    const room = rooms[i];
    const c = centre(room);
    const d = toStairs[gridIndex(w, c.x, c.y)];
    if (d <= 0) continue;
    const { runs, widest, open } = ringOpenings(grid, w, h, room);
    const cell = roomLandingCell(grid, w, room);
    let score = Math.min(d, 40);                    // far is good, but not endlessly
    if (room.w >= 4 && room.h >= 4 && room.w <= 6 && room.h <= 6) score += 40;
    if (runs >= 2 && widest <= 2) score += 40;      // two doors, not one concourse
    else if (runs >= 2 || widest <= 2) score += 15;
    if (open <= 4) score += 70;                     // walls on most sides: it reads as a room
    else if (open <= 7) score += 30;
    if (cell && openCell(cell)) score += 20;
    options.push({ i, d, room, score, cell });
  }
  options.sort((a, b) => b.score - a.score);
  const order = rng.shuffle(options.slice(0, Math.max(4, Math.ceil(options.length * 0.8))));

  let best = null;
  let budget = 30;                                  // BFS per try is cheap, but bounded
  for (const opt of order) {
    if (budget <= 0) break;
    budget--;
    if (ensureWayOut) ensureWayOut(opt.i);
    const cell = roomLandingCell(grid, w, opt.room);
    if (!cell) continue;
    const dist = bfs(grid, w, h, cell.x, cell.y);
    let maxD = 0;
    for (let k = 0; k < dist.length; k++) if (dist[k] > maxD) maxD = dist[k];
    const ds = dist[sIdx];
    if (maxD <= 0) continue;
    const altarD = altarCell ? dist[gridIndex(w, altarCell.x, altarCell.y)] : 99;
    if (ds >= 0.55 * maxD && altarD >= 10) return { cell, dist, maxD, room: opt.i };
    if (!best || ds / maxD > best.ratio) best = { cell, dist, maxD, ratio: ds / maxD, room: opt.i };
  }
  // nothing in a room qualified: the far end of the map is still the far end
  let farCell = null, farD = -1;
  for (let i = 0; i < toStairs.length; i++) {
    if (toStairs[i] > farD) { farD = toStairs[i]; farCell = { x: i % w, y: (i / w) | 0 }; }
  }
  if (farCell && farD > 0) {
    const dist = bfs(grid, w, h, farCell.x, farCell.y);
    let maxD = 0;
    for (let k = 0; k < dist.length; k++) if (dist[k] > maxD) maxD = dist[k];
    return { cell: farCell, dist, maxD, room: -1 };
  }
  return best || { cell: centre(rooms[0]), dist: bfs(grid, w, h, centre(rooms[0]).x, centre(rooms[0]).y), maxD: 0, room: -1 };
}

/* ------------------------------------------------------------------- POIs */
/* ------------------------------------------------------------------- POIs */
/* ------------------------------------------------------------------- POIs */

function floorCellsNear(grid, w, room, dist, minDist) {
  const out = [];
  for (const c of rectCells(room)) {
    const i = gridIndex(w, c.x, c.y);
    if (grid[i] !== FLOOR) continue;
    if (dist[i] >= minDist) out.push(c);
  }
  return out;
}

/* Loot boxes: 5-10, one per distinct room, never on the player's doorstep. */
function placeBoxes({ rng, grid, w, rooms, bossIndex, dist, startCell, tile, index }) {
  const count = Math.min(10, Math.max(5, 5 + Math.floor(index / 3)));
  const startIdx = gridIndex(w, startCell.x, startCell.y);
  const cands = [];
  for (let i = 0; i < rooms.length; i++) {
    if (i === bossIndex) continue;
    const cells = floorCellsNear(grid, w, rooms[i], dist, 7).filter((c) => gridIndex(w, c.x, c.y) !== startIdx);
    if (cells.length) cands.push({ i, cells });
  }
  const picked = [];
  for (const c of rng.shuffle(cands)) {
    if (picked.length >= count) break;
    const cell = rng.pick(c.cells);
    picked.push({ ...cell, tier: rng.pickWeighted([
      { tier: 0, weight: 5 }, { tier: 1, weight: 4 }, { tier: 2, weight: 2 }, { tier: 3, weight: 1 },
    ]).tier });
  }
  return picked.map((c) => ({ x: (c.x + 0.5) * tile, z: (c.y + 0.5) * tile, tier: c.tier, cx: c.x, cy: c.y }));
}

/* Spawn spots: 25+, spread over the whole floor rather than one corner. Candidates
   are bucketed into a 5x5 sector grid and filled sector by sector, then topped up
   anywhere that still has clearance. */
function placeSpawns({ rng, grid, w, h, dist, minDist, target }) {
  const cells = [];
  for (let i = 0; i < grid.length; i++) if (grid[i] === FLOOR && dist[i] >= minDist) cells.push({ x: i % w, y: (i / w) | 0 });
  const taken = new Uint8Array(w * h);
  const out = [];
  const clear = (c, sep) => {
    if (taken[gridIndex(w, c.x, c.y)]) return false;
    for (let dy = -sep; dy <= sep; dy++) {
      for (let dx = -sep; dx <= sep; dx++) {
        const x = c.x + dx, y = c.y + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (taken[gridIndex(w, x, y)]) return false;
      }
    }
    return true;
  };
  const put = (c) => { taken[gridIndex(w, c.x, c.y)] = 1; out.push(c); };

  const sectors = 5;
  const sw = Math.ceil(w / sectors), sh = Math.ceil(h / sectors);
  const buckets = new Map();
  for (const c of cells) {
    const k = Math.floor(c.y / sh) * sectors + Math.floor(c.x / sw);
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(c);
  }
  // one spot per sector per pass, loosening the clearance each pass: every corner
  // of the floor gets mobs before any corner gets two
  const keys = [...buckets.keys()];
  for (const sep of [3, 2, 1]) {
    if (out.length >= target) break;
    for (const k of rng.shuffle(keys)) {
      if (out.length >= target) break;
      for (const c of rng.shuffle(buckets.get(k))) {
        if (!clear(c, sep)) continue;
        put(c);
        break;
      }
    }
  }
  for (const c of rng.shuffle(cells)) {
    if (out.length >= target) break;
    if (clear(c, 1)) put(c);
  }
  return out;
}

/* Largest all-floor rect at (x,y), 3x3 at most, so hazard decals stay on the
   floor instead of hanging through a wall. */
function floorRectAt(grid, w, h, x, y, maxW, maxH) {
  const floor = (cx, cy) => cx >= 0 && cy >= 0 && cx < w && cy < h && grid[gridIndex(w, cx, cy)] === FLOOR;
  let rw = 1, rh = 1;
  while (rw < maxW) {
    let ok = true;
    for (let dy = 0; dy < rh && ok; dy++) if (!floor(x + rw, y + dy)) ok = false;
    if (!ok) break;
    rw++;
  }
  while (rh < maxH) {
    let ok = true;
    for (let dx = 0; dx < rw && ok; dx++) if (!floor(x + dx, y + rh)) ok = false;
    if (!ok) break;
    rh++;
  }
  return { w: rw, h: rh };
}

function placeHazards({ rng, theme, grid, w, h, dist, count, avoidCells, rooms, bossIndex }) {
  const kinds = theme.hazards?.length ? theme.hazards : ['spikes'];
  const blocked = new Set(avoidCells);
  const bossRoom = rooms[bossIndex];
  const bossCells = new Set(rectCells(bossRoom).map((c) => gridIndex(w, c.x, c.y)));
  const cands = [];
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== FLOOR || dist[i] < 8 || bossCells.has(i)) continue;
    cands.push({ x: i % w, y: (i / w) | 0 });
  }
  const out = [];
  for (let guard = 0; guard < 60 && out.length < count && cands.length; guard++) {
    const c = rng.pick(cands);
    const size = floorRectAt(grid, w, h, c.x, c.y, rng.int(1, 3), rng.int(1, 3));
    let clash = false;
    for (let dy = 0; dy < size.h && !clash; dy++) {
      for (let dx = 0; dx < size.w; dx++) if (blocked.has(gridIndex(w, c.x + dx, c.y + dy))) { clash = true; break; }
    }
    if (clash) continue;
    for (let dy = 0; dy < size.h; dy++) for (let dx = 0; dx < size.w; dx++) blocked.add(gridIndex(w, c.x + dx, c.y + dy));
    out.push({ cx: c.x, cy: c.y, w: size.w, h: size.h, kind: rng.pick(kinds) });
  }
  return out;
}

/* --------------------------------------------------------------- generate */

export function generateFloor({ seed = 1, index = 1 } = {}) {
  const rng = makeRng(seed * 7919 + index * 104729);
  const theme = themeFor(index);
  const W = Math.min(CFG.world.maxSize, Math.round(CFG.world.baseSize + (index - 1) * CFG.world.sizePerFloor));
  const H = W;
  const tile = CFG.tile;
  const grid = new Uint8Array(W * H).fill(VOID);

  const archetype = pickArchetype(theme, index, rng);
  let layout = LAYOUTS[archetype](grid, W, H, rng, index, theme);
  // the lattice can refuse a small map: fall back rather than ship a broken floor
  if (!layout || layout.rooms.length < 5) {
    grid.fill(VOID);
    layout = layoutRooms(grid, W, H, rng, index);
  }

  const rooms = layout.rooms;
  const bossIndex = layout.bossIndex ?? 0;
  addClosets(grid, W, H, rooms, bossIndex, rng, 9);
  const bossRoom = rooms[bossIndex];
  const stairsCell = centre(bossRoom);

  // Doors exist before any corridor is carved, and the corridor network is told to
  // keep off the sealed rings. Sealing then only closes holes nothing was routing
  // through, so a seal can never split the floor.
  let bossDoor = pickDoor(grid, W, H, bossRoom, rng);
  const bossAvoid = expand(bossRoom, 1);

  // The 'rooms' floor also reserves an entry room in the corner opposite the boss:
  // two doors on different sides, its ring kept clear, sealed like the boss chamber.
  // That is what makes the first ten seconds a room and not whatever the split left.
  const entryIndex = layout.entryIndex ?? -1;
  const entryRoom = entryIndex >= 0 ? rooms[entryIndex] : null;
  const entryDoors = entryRoom ? pickDoors(grid, W, H, entryRoom, rng, 2) : [];
  const entryAvoid = entryRoom ? expand(entryRoom, 1) : null;

  // A provisional start (no corridors exist yet, so this is a straight-line guess)
  // anchors the altar at the opposite end of the floor.
  let provisional = null;
  for (let i = 0; i < rooms.length; i++) {
    if (i === bossIndex || i === entryIndex) continue;
    const d = manhattan(centre(rooms[i]), stairsCell);
    if (!provisional || d > provisional.d) provisional = { i, d };
  }

  let altarIndex = -1, altarDist = -1;
  for (let pass = 0; pass < 2 && altarIndex < 0; pass++) {
    for (let i = 0; i < rooms.length; i++) {
      if (i === bossIndex || i === entryIndex || (provisional && i === provisional.i)) continue;
      if (rooms[i].w < 4 || rooms[i].h < 4) continue;
      // pass 0 wants a room clear of the boss door; pass 1 relaxes it for tight maps,
      // and the door re-pick below keeps the two doors apart any other way
      if (pass === 0 && overlaps(bossRoom, rooms[i], 4)) continue;
      const d = pass === 0 && provisional
        ? manhattan(centre(rooms[i]), centre(rooms[provisional.i]))
        : manhattan(centre(rooms[i]), stairsCell);
      if (d > altarDist) { altarDist = d; altarIndex = i; }
    }
  }
  if (altarIndex < 0) altarIndex = rooms.length > 1 ? 1 : 0;
  const altarRoom = rooms[altarIndex];
  const altarCell = centre(altarRoom);
  const altarDoor = pickDoor(grid, W, H, altarRoom, rng,
    (d) => !inZone(d.ring, bossAvoid) && !inZone(d.outer, bossAvoid));
  const altarAvoid = expand(altarRoom, 1);
  // The altar may end up close enough that its ring touches the boss door. Move the
  // boss door to a side facing away from the altar rather than seal the way in.
  const altarZone = expand(altarRoom, 2);
  if (inZone(bossDoor.ring, altarZone) || inZone(bossDoor.outer, altarZone)) {
    bossDoor = pickDoor(grid, W, H, bossRoom, rng, (d) => !inZone(d.ring, altarZone) && !inZone(d.outer, altarZone));
  }
  const sealed = [
    { room: bossRoom, doors: [bossDoor] },
    { room: altarRoom, doors: [altarDoor] },
  ];
  if (entryRoom && entryDoors.length) sealed.push({ room: entryRoom, doors: entryDoors });
  const blindRings = [bossAvoid, altarAvoid, entryAvoid].filter(Boolean);

  // the doorways and the cells beyond them are floor before the corridors run, so
  // every corridor starts on solid ground
  for (const s of sealed) {
    for (const d of s.doors) {
      setCell(grid, W, H, d.ring.x, d.ring.y);
      setCell(grid, W, H, d.outer.x, d.outer.y);
    }
  }

  const normal = rooms.map((_, i) => i).filter((i) => i !== bossIndex && i !== altarIndex && i !== entryIndex);
  connectRooms(grid, W, H, rooms, rng, {
    normal,
    leaves: [bossIndex, altarIndex],
    anchors: new Map([[bossIndex, bossDoor.outer], [altarIndex, altarDoor.outer]]),
    avoid: blindRings,
    loops: layout.loops ?? 0,
    width2Chance: layout.width2Chance ?? 0.2,
    width3Chance: layout.width3Chance ?? 0,
    bend: layout.bend ?? 2,
  });

  // both entry doors lead somewhere: the room is a crossroads, not a cul-de-sac
  for (const d of entryDoors) {
    let target = null, bd = Infinity;
    for (let i = 0; i < rooms.length; i++) {
      if (i === entryIndex || i === bossIndex || i === altarIndex) continue;
      const c = centre(rooms[i]);
      const dist = manhattan(d.outer, c);
      if (dist < bd) { bd = dist; target = c; }
    }
    if (target) carveCorridor(grid, W, H, d.outer, target, rng, { width: 1, avoid: blindRings, bend: 1 });
  }

  // 'rooms' has to feel dense rather than hope the split landed in the band, so the
  // floor is topped up with a mix of long cross-floor corridors (which cut virgin
  // rock) and small alcoves carved out of the leftover rock and stubbed onto the
  // nearest passage. The alcoves are real rooms, so they can hold loot too.
  if (archetype === 'rooms') {
    const carveAlcove = () => {
      for (let attempt = 0; attempt < 40; attempt++) {
        const rw = rng.int(2, 3), rh = rng.int(2, 3);
        const r = { x: rng.int(3, W - rw - 4), y: rng.int(3, H - rh - 5), w: rw, h: rh };
        if (rectCells(r).some((c) => grid[gridIndex(W, c.x, c.y)] !== VOID)) continue;
        if (blindRings.some((rect) => overlaps(rect, r, 1))) continue;
        carveRect(grid, W, H, r);
        const target = nearestFloorOutside(grid, W, H, centre(r), blindRings, 10);
        if (target) carveCorridor(grid, W, H, centre(r), target, rng, { width: 1, avoid: blindRings, bend: 1 });
        rooms.push(r);
        return true;
      }
      return false;
    };
    for (let i = 0; i < 40; i++) {
      const cov = countFloor(grid) / (W * H);
      if (cov >= 0.585) break;
      if (i % 2 === 1) {
        if (carveAlcove()) continue;
      }
      if (normal.length < 2) break;
      const sample = [];
      for (let k = 0; k < Math.min(6, normal.length); k++) sample.push(rng.pick(normal));
      let a = -1, b = -1, bd = -1;
      for (let x = 0; x < sample.length; x++) {
        for (let y = x + 1; y < sample.length; y++) {
          if (sample[x] === sample[y]) continue;
          const d = manhattan(centre(rooms[sample[x]]), centre(rooms[sample[y]]));
          if (d > bd) { bd = d; a = sample[x]; b = sample[y]; }
        }
      }
      if (b < 0) break;
      carveCorridor(grid, W, H, centre(rooms[a]), centre(rooms[b]), rng, {
        width: cov < 0.57 ? 2 : 1, avoid: blindRings, bend: 2,
      });
    }
  }

  const sealAll = () => { for (const s of sealed) sealRoom(grid, W, H, s.room, s.doors); };
  for (let cycle = 0; cycle < 3; cycle++) {
    sealAll();
    const lost = unreachedRooms(grid, W, H, rooms, stairsCell);
    if (!lost.length) break;
    repairConnectivity(grid, W, H, lost, stairsCell, rng, blindRings);
  }
  sealAll();
  pruneUnreachable(grid, W, H, stairsCell.x, stairsCell.y);

  // pillars for cover, then prove they didn't wall anything off. A pillar eats
  // floor, so on the density-measured 'rooms' floor the count is budgeted.
  const pillarBudget = archetype === 'rooms'
    ? Math.max(0, Math.floor(((countFloor(grid) / (W * H)) - 0.575) * W * H / 4))
    : Infinity;
  const pillarRooms = rooms.filter((_, i) => i !== entryIndex);
  const clusters = placePillars(grid, W, H, pillarRooms, rng, theme, [stairsCell, altarCell], pillarBudget);
  const dropped = verifyPillars(grid, W, H, clusters, stairsCell);
  if (dropped) pruneUnreachable(grid, W, H, stairsCell.x, stairsCell.y);
  pruneUnreachable(grid, W, H, stairsCell.x, stairsCell.y);

  // The room the player wakes up in gets a second door if it only had one: a room
  // with one way in reads as a dead end until you turn around and look again. The
  // new door goes on a wall as far from the old one as the room allows, and a
  // routed stub takes it around the room when the map edge is in the way.
  const ensureWayOut = (roomIndex) => {
    const room = rooms[roomIndex];
    if (!room || hasWayOut(grid, W, H, room)) return;
    const open = ringOrdered(room).filter((c) => inb(W, H, c.x, c.y) && grid[gridIndex(W, c.x, c.y)] === FLOOR);
    const walls = [
      { dx: 0, dy: -1, cells: [] },  // north
      { dx: 0, dy: 1, cells: [] },   // south
      { dx: -1, dy: 0, cells: [] },  // west
      { dx: 1, dy: 0, cells: [] },   // east
    ];
    for (let x = room.x - 1; x <= room.x + room.w; x++) {
      walls[0].cells.push({ x, y: room.y - 1 });
      walls[1].cells.push({ x, y: room.y + room.h });
    }
    for (let y = room.y; y < room.y + room.h; y++) {
      walls[2].cells.push({ x: room.x - 1, y });
      walls[3].cells.push({ x: room.x + room.w, y });
    }
    const keepOut = expand(room, 1);
    for (const wall of rng.shuffle(walls)) {
      const cands = wall.cells.filter((c) => inb(W, H, c.x, c.y) && grid[gridIndex(W, c.x, c.y)] !== FLOOR);
      if (!cands.length) continue;
      // furthest from the doorway that already exists
      let pick = null, pickD = -1;
      for (const c of cands) {
        let d = 99;
        for (const o of open) d = Math.min(d, Math.abs(o.x - c.x) + Math.abs(o.y - c.y));
        if (d > pickD) { pickD = d; pick = c; }
      }
      if (!pick || pickD < 2) continue;
      const out = { x: pick.x + wall.dx, y: pick.y + wall.dy };
      if (!inb(W, H, out.x, out.y)) continue;
      // the new door must not open onto a sealed room's ring, or the seal breaks
      const blind = [keepOut, ...blindRings];
      const target = nearestFloorOutside(grid, W, H, out, blind);
      const path = target ? routeAround(grid, W, H, out, target, blind) : null;
      if (!path) continue;
      setCell(grid, W, H, pick.x, pick.y);
      for (const p of path) setCell(grid, W, H, p.x, p.y);
      if (hasWayOut(grid, W, H, room)) return;
    }
  };

  // start: the entry room when the layout reserved one, otherwise the best of the
  // rooms that are far from the stairs and 10+ cells off the altar
  let startCell = entryRoom ? roomLandingCell(grid, W, entryRoom) : null;
  let startPick = null;
  if (!startCell) {
    startPick = pickStart({
      grid, w: W, h: H, rooms, stairsCell, altarCell,
      exclude: new Set([bossIndex, altarIndex, entryIndex]), rng,
      ensureWayOut,
    });
    startCell = { ...startPick.cell };
  }
  startCell = { ...startCell };
  if (grid[gridIndex(W, startCell.x, startCell.y)] !== FLOOR) startCell = nearestFloor(grid, W, H, startCell);
  const dist = bfs(grid, W, H, startCell.x, startCell.y);
  buildWalls(grid, W, H);

  const toWorld = (cx, cy) => ({ x: (cx + 0.5) * tile, z: (cy + 0.5) * tile });
  const start = toWorld(startCell.x, startCell.y);
  const stairs = toWorld(stairsCell.x, stairsCell.y);

  // A doorway worth looking at on spawn: the entry room's door nearest the stairs.
  // Consumers that aim the camera can point the player at the way onward instead of
  // at whatever wall is between them and the stairs.
  let startDoor = null;
  if (entryDoors.length) {
    let best = null, bd = Infinity;
    for (const d of entryDoors) {
      const dist = manhattan(d.ring, stairsCell);
      if (dist < bd) { bd = dist; best = d; }
    }
    if (best) startDoor = toWorld(best.ring.x, best.ring.y);
  }

  const boxes = placeBoxes({ rng, grid, w: W, rooms, bossIndex, dist, startCell, tile, index });
  const boxSpots = boxes.map(({ x, z, tier }) => ({ x, z, tier }));

  const floorCount = countFloor(grid);
  const spawnTarget = Math.min(44, Math.max(26, Math.round(floorCount * 0.07)));
  const spawnSpots = placeSpawns({ rng, grid, w: W, h: H, dist, minDist: 8, target: spawnTarget })
    .map((c) => toWorld(c.x, c.y));

  const avoidCells = new Set();
  for (const c of [startCell, stairsCell, altarCell, ...boxes.map((b) => ({ x: b.cx, y: b.cy }))]) {
    avoidCells.add(gridIndex(W, c.x, c.y));
  }
  // a crate in the player's face on spawn reads as a bug, not as dressing
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = startCell.x + dx, y = startCell.y + dy;
    if (inb(W, H, x, y)) avoidCells.add(gridIndex(W, x, y));
  }
  const hazards = placeHazards({
    rng, theme, grid, w: W, h: H, dist,
    count: rng.int(2, 5), avoidCells, rooms, bossIndex,
  });

  const props = scatterProps({ rng, theme, grid, width: W, height: H, rooms, avoid: avoidCells });

  return {
    seed, index, theme, width: W, height: H, tile, grid,
    rooms, start, stairs, bossSpot: { ...toWorld(stairsCell.x, stairsCell.y), kind: 'boss' },
    altarSpot: { ...toWorld(altarCell.x, altarCell.y) },
    boxSpots, spawnSpots, props, hazards,
    wallHeight: CFG.wallHeight,
    archetype,
    bossRoom,
    bossDoor,
    startDoor,
    rng,
  };
}

/* Serialise the grid for the console/tests: '#'=wall '.'=floor ' '=void */
export function asciiFloor(model) {
  const { width, height, grid } = model;
  const rows = [];
  for (let y = 0; y < height; y++) {
    let row = '';
    for (let x = 0; x < width; x++) {
      const v = grid[y * width + x];
      row += v === WALL ? '#' : v === FLOOR ? '.' : ' ';
    }
    rows.push(row);
  }
  return rows.join('\n');
}
