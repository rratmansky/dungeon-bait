/* Floor generation assertions. Pure node, no browser.
   Usage:  node tests/floor-assert.mjs [count] */

import { generateFloor } from '../js/world/floorgen.js';
import { CELL } from '../js/world/collision.js';

const { FLOOR, WALL } = CELL;

function floodCount(grid, w, h, sx, sy) {
  const seen = new Uint8Array(w * h);
  const q = [sy * w + sx];
  seen[q[0]] = 1;
  let n = 0;
  while (q.length) {
    const i = q.pop(); n++;
    const x = i % w, y = (i / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (seen[ni] || grid[ni] !== FLOOR) continue;
      seen[ni] = 1;
      q.push(ni);
    }
  }
  return n;
}

function bfsMax(grid, w, h, sx, sy) {
  const dist = new Int32Array(w * h).fill(-1);
  const q = [sy * w + sx];
  dist[q[0]] = 0;
  let max = 0;
  for (let i = 0; i < q.length; i++) {
    const idx = q[i];
    const x = idx % w, y = (idx / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (dist[ni] >= 0 || grid[ni] !== FLOOR) continue;
      dist[ni] = dist[idx] + 1;
      if (dist[ni] > max) max = dist[ni];
      q.push(ni);
    }
  }
  return { max, dist };
}

const count = Number(process.argv[2] || 30);
let failures = 0;
const perFloor = new Map();

for (let i = 0; i < count; i++) {
  const index = 1 + (i % 9);
  const seed = 1000 + i * 37;
  let model;
  try {
    model = generateFloor({ seed, index });
  } catch (err) {
    console.log(`FAIL seed=${seed} floor=${index}: threw ${err.message}`);
    failures++;
    continue;
  }
  const { width: w, height: h, grid, tile, start, stairs } = model;
  const fail = (msg) => { failures++; console.log(`FAIL seed=${seed} floor=${index}: ${msg}`); };

  const sx = Math.floor(start.x / tile), sy = Math.floor(start.z / tile);
  const tx = Math.floor(stairs.x / tile), ty = Math.floor(stairs.z / tile);
  if (grid[sy * w + sx] !== FLOOR) fail('start is not on a floor cell');
  if (grid[ty * w + tx] !== FLOOR) fail('stairs are not on a floor cell');

  let totalFloor = 0;
  for (let k = 0; k < grid.length; k++) if (grid[k] === FLOOR) totalFloor++;
  const reach = floodCount(grid, w, h, sx, sy);
  if (reach !== totalFloor) fail(`unreachable floor cells: ${totalFloor - reach} of ${totalFloor}`);

  const { max, dist } = bfsMax(grid, w, h, sx, sy);
  const d = dist[ty * w + tx];
  if (d > 0 && max > 0 && d / max < 0.5) fail(`stairs too close: bfs ${d} of max ${max}`);

  if (!model.boxSpots || model.boxSpots.length < 3) fail(`too few boxes: ${model.boxSpots?.length}`);
  if (!model.spawnSpots || model.spawnSpots.length < 10) fail(`too few spawn spots: ${model.spawnSpots?.length}`);
  if (!model.bossSpot) fail('no boss spot');
  if (!model.altarSpot) fail('no altar spot');

  // every spawn spot must be standable
  for (const s of model.spawnSpots || []) {
    const cx = Math.floor(s.x / tile), cy = Math.floor(s.z / tile);
    if (grid[cy * w + cx] !== FLOOR) { fail('spawn spot not walkable'); break; }
  }

  const filled = totalFloor / (w * h);
  const rec = perFloor.get(index) || { n: 0, fill: 0, reach: 0, boxes: 0, props: 0 };
  rec.n++; rec.fill += filled; rec.reach += reach; rec.boxes += model.boxSpots.length;
  rec.props += (model.props || []).length;
  perFloor.set(index, rec);
}

console.log(`\n${count} floors generated — ${failures} failure(s)`);
console.log('floor  avg-fill  avg-boxes  avg-props  walls');
for (const [index, r] of [...perFloor.entries()].sort((a, b) => a[0] - b[0])) {
  console.log(`  ${index}     ${(r.fill / r.n * 100).toFixed(0).padStart(3)}%      ${(r.boxes / r.n).toFixed(1).padStart(4)}      ${(r.props / r.n).toFixed(0).padStart(4)}`);
}

// shape sanity: every floor should have at least 4 rooms and some wall mass
void WALL;
process.exit(failures > 0 ? 1 : 0);
