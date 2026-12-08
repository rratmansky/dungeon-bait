/* Grid collision shared by the player, mobs and projectiles.
   Grid cell values: 0 = nothing (void/abyss, blocks), 1 = walkable floor, 2 = wall. */

export const CELL = { VOID: 0, FLOOR: 1, WALL: 2, DOOR: 3, HAZARD: 4 };

export function makeCollision(model) {
  const { width, height, tile, grid } = model;
  const walkableValue = (v) => v === CELL.FLOOR || v === CELL.DOOR || v === CELL.HAZARD;

  const cellAt = (cx, cy) => (cx < 0 || cy < 0 || cx >= width || cy >= height) ? CELL.VOID : grid[cy * width + cx];
  const worldToCell = (x, z) => [Math.floor(x / tile), Math.floor(z / tile)];
  const cellCenter = (cx, cy) => [(cx + 0.5) * tile, (cy + 0.5) * tile];

  const isWalkableCell = (cx, cy) => walkableValue(cellAt(cx, cy));
  const isSolidCell = (cx, cy) => !walkableValue(cellAt(cx, cy));

  function isBlocked(x, z) {
    const [cx, cy] = worldToCell(x, z);
    return isSolidCell(cx, cy);
  }

  function circleHitsSolid(x, z, r) {
    const x0 = Math.floor((x - r) / tile), x1 = Math.floor((x + r) / tile);
    const z0 = Math.floor((z - r) / tile), z1 = Math.floor((z + r) / tile);
    for (let cy = z0; cy <= z1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        if (!isSolidCell(cx, cy)) continue;
        const minX = cx * tile, maxX = minX + tile;
        const minZ = cy * tile, maxZ = minZ + tile;
        const nx = Math.max(minX, Math.min(x, maxX));
        const nz = Math.max(minZ, Math.min(z, maxZ));
        const dx = x - nx, dz = z - nz;
        if (dx * dx + dz * dz < r * r) return true;
      }
    }
    return false;
  }

  /* Axis-separated slide. Returns the resolved position plus which axes hit. */
  function moveCircle(x, z, dx, dz, r) {
    let nx = x + dx, nz = z + dz;
    let hitX = false, hitZ = false;
    if (dx !== 0) {
      if (circleHitsSolid(x + dx, z, r)) {
        // try to creep: move in small steps to hug the wall
        const step = Math.sign(dx);
        let probe = x;
        for (let i = 0; i < 8; i++) {
          const t = probe + step * Math.max(0.01, Math.abs(dx) / 8);
          if (circleHitsSolid(t, z, r)) break;
          probe = t;
        }
        nx = probe; hitX = true;
      }
    }
    if (dz !== 0) {
      if (circleHitsSolid(nx, z + dz, r)) {
        const step = Math.sign(dz);
        let probe = z;
        for (let i = 0; i < 8; i++) {
          const t = probe + step * Math.max(0.01, Math.abs(dz) / 8);
          if (circleHitsSolid(nx, t, r)) break;
          probe = t;
        }
        nz = probe; hitZ = true;
      }
    }
    return { x: nx, z: nz, hitX, hitZ };
  }

  /* Straight line of sight between two world points (walls block). Coarse sampling. */
  function lineOfSight(ax, az, bx, bz, step = tile * 0.4) {
    const dx = bx - ax, dz = bz - az;
    const dist = Math.hypot(dx, dz);
    if (dist < 1e-4) return true;
    const n = Math.ceil(dist / step);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (isBlocked(ax + dx * t, az + dz * t)) return false;
    }
    return true;
  }

  /* Breadth-first path over walkable cells. Returns world-space waypoints (or null). */
  function findPath(ax, az, bx, bz, maxNodes = 2600) {
    const [sx, sy] = worldToCell(ax, az);
    const [gx, gy] = worldToCell(bx, bz);
    if (!isWalkableCell(gx, gy) || !isWalkableCell(sx, sy)) return null;
    if (sx === gx && sy === gy) return [];
    const key = (x, y) => y * width + x;
    const prev = new Map();
    const seen = new Uint8Array(width * height);
    const q = [[sx, sy]];
    seen[key(sx, sy)] = 1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    let found = false, nodes = 0;
    while (q.length && nodes < maxNodes) {
      const [cx, cy] = q.shift();
      nodes++;
      if (cx === gx && cy === gy) { found = true; break; }
      for (const [dx, dy] of dirs) {
        const nx2 = cx + dx, ny2 = cy + dy;
        if (nx2 < 0 || ny2 < 0 || nx2 >= width || ny2 >= height) continue;
        if (seen[key(nx2, ny2)]) continue;
        if (!isWalkableCell(nx2, ny2)) continue;
        // no corner cutting
        if (dx !== 0 && dy !== 0 && (!isWalkableCell(cx + dx, cy) || !isWalkableCell(cx, cy + dy))) continue;
        seen[key(nx2, ny2)] = 1;
        prev.set(key(nx2, ny2), [cx, cy]);
        q.push([nx2, ny2]);
      }
    }
    if (!found) return null;
    const cells = [];
    let cur = [gx, gy];
    while (!(cur[0] === sx && cur[1] === sy)) {
      cells.push(cur);
      cur = prev.get(key(cur[0], cur[1]));
      if (!cur) return null;
    }
    cells.reverse();
    return cells.map(([cx, cy]) => { const [wx, wz] = cellCenter(cx, cy); return { x: wx, z: wz }; });
  }

  /* Nearest walkable world point to (x,z) — for spawning things that must not be inside rock. */
  function nearestWalkable(x, z, maxRadius = 12) {
    const [cx, cy] = worldToCell(x, z);
    if (isWalkableCell(cx, cy)) return { x, z };
    for (let r = 1; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          if (isWalkableCell(cx + dx, cy + dy)) {
            const [wx, wz] = cellCenter(cx + dx, cy + dy);
            return { x: wx, z: wz };
          }
        }
      }
    }
    return null;
  }

  return {
    model, cellAt, worldToCell, cellCenter, isWalkableCell, isSolidCell,
    isBlocked, circleHitsSolid, moveCircle, lineOfSight, findPath, nearestWalkable,
    walkableValue,
  };
}
