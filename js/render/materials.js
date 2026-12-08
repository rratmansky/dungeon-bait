/* Procedural canvas textures + a material cache. No binary assets, ever.

   Every surface is 4m of texture repeated over a 4m tile, so each generator here
   has to tile seamlessly: anything drawn near an edge is drawn again on the
   opposite edge (see `wrapped`). Textures are built once, lazily, and cached. */

import * as THREE from 'three';

const cache = new Map();

function canvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return { c, ctx: c.getContext('2d') };
}

function noise(ctx, size, amount = 24, alpha = 0.06) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
  void alpha;
}

function toTexture(c, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* Draw a mark at (x,y) plus at every wrapped copy that can reach the canvas.
   Without this, any blob near an edge gets sliced in half where tiles meet. */
function wrapped(size, x, y, reach, draw) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * size, py = y + oy * size;
      if (px < -reach || py < -reach || px > size + reach || py > size + reach) continue;
      draw(px, py);
    }
  }
}

/* Same idea for a long path (marble veins): stroke the identical polyline nine
   times, shifted, so it continues across the seam. */
function wrappedPath(size, points, draw) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      draw(points, ox * size, oy * size);
    }
  }
}

function hexToRgb(h) {
  if (typeof h !== 'string') return null;
  const m = h.replace('#', '');
  if (m.length !== 6) return null;
  return { r: parseInt(m.slice(0, 2), 16), g: parseInt(m.slice(2, 4), 16), b: parseInt(m.slice(4, 6), 16) };
}

/* Lighten (t > 0) or darken (t < 0) a hex colour, returns an rgb() string. */
function shade(hex, t) {
  const c = hexToRgb(hex) || { r: 128, g: 128, b: 128 };
  const k = t < 0 ? 0 : 255;
  const a = Math.min(1, Math.abs(t));
  return `rgb(${Math.round(c.r + (k - c.r) * a)},${Math.round(c.g + (k - c.g) * a)},${Math.round(c.b + (k - c.b) * a)})`;
}

function rgba(hex, a) {
  const c = hexToRgb(hex) || { r: 255, g: 255, b: 255 };
  return `rgba(${c.r},${c.g},${c.b},${a})`;
}

/* A brick wall: rows of offset blocks with mortar and grime. */
export function brickTexture({ base = '#4a4038', mortar = '#1b1714', accent = '#6a5c4e', rows = 8, size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = mortar; ctx.fillRect(0, 0, size, size);
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (size / (rows * 2));
    const bw = size / (rows / 2);
    for (let b = -1; b < 6; b++) {
      const x = b * bw + offset + 2;
      const y = r * rh + 2;
      const w = bw - 4;
      const h = rh - 4;
      const tint = 0.75 + Math.random() * 0.45;
      ctx.fillStyle = mix(base, accent, Math.random() * 0.5);
      ctx.globalAlpha = tint;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;
      // chip the corners
      if (Math.random() < 0.25) {
        ctx.fillStyle = mortar;
        ctx.fillRect(x + w * 0.7, y + h * 0.6, w * 0.3, h * 0.4);
      }
    }
  }
  noise(ctx, size, 22);
  return c;
}

/* Square slab floor with grout lines, drainage grate holes, dried stains. */
export function slabTexture({ base = '#39332d', grout = '#100e0c', accent = '#5a4f44', cells = 2, size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = grout; ctx.fillRect(0, 0, size, size);
  const cs = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      ctx.fillStyle = mix(base, accent, Math.random() * 0.6);
      ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
      // hairline cracks
      if (Math.random() < 0.4) {
        ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1;
        ctx.beginPath();
        let px = x * cs + cs * Math.random(), py = y * cs;
        ctx.moveTo(px, py);
        for (let i = 0; i < 4; i++) { px += (Math.random() - 0.5) * 18; py += cs / 4; ctx.lineTo(px, py); }
        ctx.stroke();
      }
    }
  }
  noise(ctx, size, 26);
  return c;
}

/* Polished mall tile: big pale squares, hard grout, scuffed sheen. The mall
   floor has to look expensive and recently power-washed by nobody. */
export function mallTileTexture({ base = '#c4ccd4', grout = '#12171d', cells = 2, size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = grout; ctx.fillRect(0, 0, size, size);
  const cs = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
      g.addColorStop(0, shade(base, 0.04 + Math.random() * 0.04));
      g.addColorStop(1, shade(base, -0.2 - Math.random() * 0.08));
      ctx.fillStyle = g;
      ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, cs - 6);
      // bevel: light catches the top-left lip, the bottom-right falls away
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(x * cs + 3, y * cs + 3, cs - 6, 2);
      ctx.fillRect(x * cs + 3, y * cs + 3, 2, cs - 6);
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x * cs + 3, (y + 1) * cs - 5, cs - 6, 2);
      ctx.fillRect((x + 1) * cs - 5, y * cs + 3, 2, cs - 6);
      // tile-to-tile colour drift, so the grid is not a checkerboard
      ctx.fillStyle = `rgba(120,140,160,${Math.random() * 0.07})`;
      ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
    }
  }
  // one broad diagonal reflection band: reads as polish from a distance
  ctx.save();
  ctx.globalAlpha = 0.09;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(-size * 0.2, size * 0.78); ctx.lineTo(size * 0.58, -size * 0.1);
  ctx.lineTo(size * 0.92, -size * 0.1); ctx.lineTo(size * 0.12, size * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // scuffs, heel marks, tracked-in dirt
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const len = 6 + Math.random() * 44, ang = Math.random() * Math.PI;
    const a = 0.05 + Math.random() * 0.1, lw = 0.8 + Math.random() * 1.4;
    wrapped(size, x, y, len, (px, py) => {
      ctx.strokeStyle = `rgba(30,34,40,${a})`; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); ctx.stroke();
    });
  }
  for (let i = 0; i < 10; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 2 + Math.random() * 6;
    const a = 0.07 + Math.random() * 0.1;
    wrapped(size, x, y, r, (px, py) => {
      ctx.fillStyle = `rgba(24,22,20,${a})`;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  noise(ctx, size, 12);
  return c;
}

/* Rusted / painted metal panel. */
export function metalTexture({ base = '#525a64', accent = '#8a95a2', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const panels = 4;
  const ps = size / panels;
  for (let y = 0; y < panels; y++) for (let x = 0; x < panels; x++) {
    ctx.fillStyle = mix(base, accent, Math.random() * 0.5);
    ctx.fillRect(x * ps + 2, y * ps + 2, ps - 4, ps - 4);
    // rivets
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    for (const [rx, ry] of [[6, 6], [ps - 8, 6], [6, ps - 8], [ps - 8, ps - 8]]) {
      ctx.beginPath(); ctx.arc(x * ps + rx, y * ps + ry, 2.2, 0, 7); ctx.fill();
    }
  }
  // rust streaks
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = `rgba(${140 + Math.random() * 40},${70 + Math.random() * 30},30,${0.05 + Math.random() * 0.12})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 2 + Math.random() * 8, 20 + Math.random() * 60);
  }
  noise(ctx, size, 30);
  return c;
}

/* Corroded plate for the rendering plant: welded panels bleeding orange. */
export function rustTexture({ base = '#553c2d', plate = '#7a5843', rust = '#c0702f', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const panels = 2, ps = size / panels;
  for (let y = 0; y < panels; y++) for (let x = 0; x < panels; x++) {
    const g = ctx.createLinearGradient(x * ps, y * ps, (x + 1) * ps, (y + 1) * ps);
    g.addColorStop(0, shade(plate, 0.08 + Math.random() * 0.1));
    g.addColorStop(1, shade(plate, -0.22));
    ctx.fillStyle = g;
    ctx.fillRect(x * ps + 3, y * ps + 3, ps - 6, ps - 6);
    // weld seam plus the proud edge that catches light
    ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 3;
    ctx.strokeRect(x * ps + 3, y * ps + 3, ps - 6, ps - 6);
    ctx.strokeStyle = 'rgba(255,190,140,0.16)'; ctx.lineWidth = 1;
    ctx.strokeRect(x * ps + 5, y * ps + 5, ps - 10, ps - 10);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    for (const [rx, ry] of [[10, 10], [ps - 12, 10], [10, ps - 12], [ps - 12, ps - 12]]) {
      ctx.beginPath(); ctx.arc(x * ps + rx, y * ps + ry, 2.6, 0, 7); ctx.fill();
    }
  }
  // corrosion blooms, brightest where water sits
  for (let i = 0; i < 34; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 3 + Math.random() * 20;
    const tint = Math.random() < 0.4 ? '#c87838' : rust;
    const a = 0.12 + Math.random() * 0.3;
    wrapped(size, x, y, r, (px, py) => {
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, rgba(tint, a));
      rg.addColorStop(1, rgba(tint, 0));
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  // deep pits
  for (let i = 0; i < 18; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 1 + Math.random() * 3;
    wrapped(size, x, y, r, (px, py) => {
      ctx.fillStyle = 'rgba(12,8,6,0.5)';
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  // drips running down the plate
  for (let i = 0; i < 20; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const w = 2 + Math.random() * 7, h = 24 + Math.random() * 90, a = 0.05 + Math.random() * 0.12;
    wrapped(size, x, y, h, (px, py) => {
      const g = ctx.createLinearGradient(px, py, px, py + h);
      g.addColorStop(0, `rgba(150,80,30,${a})`);
      g.addColorStop(1, 'rgba(150,80,30,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px, py, w, h);
    });
  }
  noise(ctx, size, 30);
  return c;
}

/* Casino carpet: the pattern the house picked to make you stop thinking.

   A floor of this is a wall of noise if the motifs are poster-sized, so the
   repeat is small (1m motifs, four per 4m tile), the palette is a tired version
   of the original dyes, and the whole thing is walked on: crushed pile, scuffs,
   and patches where the fibre has gone and the backing shows through. */
export function carpetTexture({ base = '#141016', size = 512 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const cells = 4;
  const cs = size / cells;
  const gold = '#8a7248';
  const rose = '#6d3a54';
  const wine = '#5a2433';
  const teal = '#2f5f5c';
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    const cx = (x + 0.5) * cs, cy = (y + 0.5) * cs;
    wrapped(size, cx, cy, cs, (px, py) => {
      const r = cs * 0.44;
      // faded gold lozenge
      ctx.strokeStyle = gold; ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(px, py - r); ctx.lineTo(px + r, py); ctx.lineTo(px, py + r); ctx.lineTo(px - r, py);
      ctx.closePath(); ctx.stroke();
      // dusty rose inner diamond
      const ir = r * 0.55;
      ctx.fillStyle = rose;
      ctx.beginPath();
      ctx.moveTo(px, py - ir); ctx.lineTo(px + ir, py); ctx.lineTo(px, py + ir); ctx.lineTo(px - ir, py);
      ctx.closePath(); ctx.fill();
      // rosette petals
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? '#7d6944' : '#4a3348';
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * ir * 0.7, py + Math.sin(a) * ir * 0.7, ir * 0.22, 0, 7);
        ctx.fill();
      }
      ctx.fillStyle = '#1d141b';
      ctx.beginPath(); ctx.arc(px, py, ir * 0.22, 0, 7); ctx.fill();
      // muted teal pips at the corners of the motif
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        ctx.fillStyle = teal;
        ctx.beginPath();
        ctx.arc(px + sx * r * 0.86, py + sy * r * 0.86, 2.6, 0, 7);
        ctx.fill();
      }
      // wine spears between motifs
      ctx.fillStyle = wine;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(px + Math.cos(a) * r * 0.62, py + Math.sin(a) * r * 0.62, 3.4, 0, 7);
        ctx.fill();
      }
    });
  }
  // woven lattice: keeps the pattern from turning into soup at 4m
  ctx.strokeStyle = 'rgba(160,132,78,0.13)'; ctx.lineWidth = 1;
  for (let i = 0; i <= cells; i++) {
    ctx.beginPath(); ctx.moveTo(i * cs, 0); ctx.lineTo(i * cs, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * cs); ctx.lineTo(size, i * cs); ctx.stroke();
  }
  // crushed pile: darker where traffic has flattened it
  for (let i = 0; i < 60; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 8 + Math.random() * 34;
    const a = 0.03 + Math.random() * 0.07;
    wrapped(size, x, y, r, (px, py) => {
      ctx.fillStyle = `rgba(0,0,0,${a})`;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  // scuffs: the black drag-marks of ten thousand losing bets
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const len = 10 + Math.random() * 46, ang = Math.random() * Math.PI;
    const a = 0.06 + Math.random() * 0.12, lw = 1.5 + Math.random() * 3;
    wrapped(size, x, y, len, (px, py) => {
      ctx.strokeStyle = `rgba(6,5,8,${a})`; ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); ctx.stroke();
    });
  }
  // worn through to the backing: irregular patches, frayed at the edge
  for (let i = 0; i < 4; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const r = 10 + Math.random() * 18, pts = 9;
    const rad = [];
    for (let k = 0; k < pts; k++) rad.push(r * (0.62 + Math.random() * 0.5));
    wrapped(size, x, y, r * 1.5, (px, py) => {
      ctx.beginPath();
      for (let k = 0; k < pts; k++) {
        const a = (k / pts) * Math.PI * 2;
        const qx = px + Math.cos(a) * rad[k], qy = py + Math.sin(a) * rad[k];
        if (k === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(74,66,58,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,8,10,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    });
  }
  noise(ctx, size, 14);
  return c;
}

/* Wet stone with moss. Used for the botanical garden's walls: the contractor
   never sealed it, so the building is slowly being digested. */
export function mossTexture({ base = '#1d2419', stone = '#3a4a32', moss = '#4f8a2c', size = 256, rows = 5 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const rh = size / rows;
  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (size / (rows * 2));
    for (let b = -1; b < 4; b++) {
      const x = b * (size / (rows / 2)) + offset;
      const w = size / (rows / 2);
      const tone = 0.7 + Math.random() * 0.6;
      const g = ctx.createLinearGradient(x, r * rh, x, (r + 1) * rh);
      g.addColorStop(0, shade(stone, 0.12 * tone));
      g.addColorStop(1, shade(stone, -0.4 * tone));
      ctx.fillStyle = g;
      ctx.fillRect(x + 2, r * rh + 2, w - 4, rh - 4);
      // wet highlight along the top edge of each stone
      ctx.fillStyle = 'rgba(180,220,180,0.12)';
      ctx.fillRect(x + 2, r * rh + 2, w - 4, 2);
    }
  }
  // moss creeping from the joints and the floor line
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * size;
    // bias downwards so the wall looks damper at the base
    const y = Math.pow(Math.random(), 0.55) * size;
    const r = 3 + Math.random() * 14;
    const a = 0.15 + Math.random() * 0.35;
    wrapped(size, x, y, r, (px, py) => {
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, rgba(moss, a));
      rg.addColorStop(1, rgba(moss, 0));
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  // wet sheen streaks
  for (let i = 0; i < 12; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const w = 1 + Math.random() * 3, h = 30 + Math.random() * 90;
    wrapped(size, x, y, h, (px, py) => {
      const g = ctx.createLinearGradient(px, py, px, py + h);
      g.addColorStop(0, 'rgba(170,210,190,0.1)');
      g.addColorStop(1, 'rgba(170,210,190,0)');
      ctx.fillStyle = g;
      ctx.fillRect(px, py, w, h);
    });
  }
  noise(ctx, size, 26);
  return c;
}

/* Dirt and grass floor for the botanical floor. Clumps wrap so a 45-cell lawn
   never shows its seams. */
export function grassTexture({ base = '#33261a', grassA = '#2f5120', grassB = '#5a8a30', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  // mud and darker soil patches
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 8 + Math.random() * 34;
    const a = 0.12 + Math.random() * 0.2;
    wrapped(size, x, y, r, (px, py) => {
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, `rgba(18,12,8,${a})`);
      rg.addColorStop(1, 'rgba(18,12,8,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  // grass tufts: several blades each, drawn with the same wrapped origin
  for (let i = 0; i < 150; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const blades = 3 + (Math.random() * 5) | 0;
    const reach = 26;
    wrapped(size, x, y, reach, (px, py) => {
      for (let b = 0; b < blades; b++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.5;
        const len = 5 + Math.random() * 11;
        ctx.strokeStyle = Math.random() < 0.5 ? grassA : grassB;
        ctx.lineWidth = 1 + Math.random();
        ctx.beginPath();
        ctx.moveTo(px + (Math.random() - 0.5) * 6, py + (Math.random() - 0.5) * 4);
        ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
        ctx.stroke();
      }
    });
  }
  // stones
  for (let i = 0; i < 22; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 1.5 + Math.random() * 4;
    const tone = 0.5 + Math.random() * 0.4;
    wrapped(size, x, y, r, (px, py) => {
      ctx.fillStyle = `rgb(${Math.round(90 * tone)},${Math.round(88 * tone)},${Math.round(80 * tone)})`;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath(); ctx.arc(px - r * 0.3, py - r * 0.3, r * 0.45, 0, 7); ctx.fill();
    });
  }
  noise(ctx, size, 20);
  return c;
}

/* Ornate gold panels: the sponsor-branded parts of the building. Bevels matter —
   the whole read is "money, badly spent". */
export function goldTexture({ base = '#4a3410', bright = '#a8813c', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const panels = 3, ps = size / panels;
  for (let y = 0; y < panels; y++) for (let x = 0; x < panels; x++) {
    const g = ctx.createLinearGradient(x * ps, y * ps, (x + 1) * ps, (y + 1) * ps);
    g.addColorStop(0, shade(bright, 0.12));
    g.addColorStop(0.45, bright);
    g.addColorStop(1, shade(base, 0.05));
    ctx.fillStyle = g;
    ctx.fillRect(x * ps + 4, y * ps + 4, ps - 8, ps - 8);
    // bevel
    ctx.strokeStyle = 'rgba(255,248,210,0.55)'; ctx.lineWidth = 2;
    ctx.strokeRect(x * ps + 5, y * ps + 5, ps - 10, ps - 10);
    ctx.strokeStyle = 'rgba(60,38,4,0.65)'; ctx.lineWidth = 3;
    ctx.strokeRect(x * ps + 2, y * ps + 2, ps - 4, ps - 4);
    // engraved filigree: mirrored scroll arcs inside each panel
    const cx = (x + 0.5) * ps, cy = (y + 0.5) * ps;
    for (const dir of [-1, 1]) {
      for (let k = 0; k < 3; k++) {
        ctx.strokeStyle = k % 2 ? 'rgba(90,58,8,0.55)' : 'rgba(255,244,200,0.45)';
        ctx.lineWidth = k % 2 ? 3 : 1.4;
        ctx.beginPath();
        ctx.arc(cx + dir * (10 + k * 13), cy, 9 + k * 12, Math.PI * 0.15, Math.PI * 1.15);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(90,58,8,0.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, y * ps + ps * 0.2); ctx.lineTo(cx, y * ps + ps * 0.8); ctx.stroke();
    // corner studs
    ctx.fillStyle = 'rgba(255,246,208,0.8)';
    for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.arc(cx + (sx ? 1 : -1) * (ps * 0.36), cy + (sy ? 1 : -1) * (ps * 0.36), 3.4, 0, 7);
      ctx.fill();
    }
  }
  // tarnish: gilt that has been breathed on by nine floors of crawlers
  for (let i = 0; i < 30; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 4 + Math.random() * 20;
    wrapped(size, x, y, r, (px, py) => {
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, 'rgba(26,32,22,0.26)');
      rg.addColorStop(1, 'rgba(26,32,22,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  noise(ctx, size, 14);
  return c;
}

/* Veined marble for the appointed floor. Veins are stroke nine times shifted so
   they run off one edge and back on the other without a break. */
export function marbleTexture({ base = '#bdb3a0', vein = '#6f6a60', gold = '#a98a52', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  const g = ctx.createLinearGradient(0, 0, size, size);
  g.addColorStop(0, shade(base, 0.05));
  g.addColorStop(0.5, base);
  g.addColorStop(1, shade(base, -0.12));
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  // soft cloudy tone drift
  for (let i = 0; i < 24; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 18 + Math.random() * 50;
    wrapped(size, x, y, r, (px, py) => {
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, `rgba(180,172,158,${0.05 + Math.random() * 0.05})`);
      rg.addColorStop(1, 'rgba(180,172,158,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  // veins: many and fine, so the stone reads as stone rather than as crackle
  for (let v = 0; v < 34; v++) {
    const points = [];
    let px = Math.random() * size, py = Math.random() * size;
    const ang = Math.random() * Math.PI * 2;
    for (let i = 0; i < 7; i++) {
      points.push([px, py]);
      const a = ang + (Math.random() - 0.5) * 0.7;
      const len = 14 + Math.random() * 26;
      px += Math.cos(a) * len; py += Math.sin(a) * len;
    }
    const isGold = Math.random() < 0.25;
    const w = isGold ? 0.5 + Math.random() * 0.6 : 0.6 + Math.random() * 1.4;
    wrappedPath(size, points, (pts, ox, oy) => {
      ctx.beginPath();
      ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] + ox, pts[i][1] + oy);
      ctx.strokeStyle = isGold ? rgba(gold, 0.38) : rgba(vein, 0.26 + Math.random() * 0.18);
      ctx.lineWidth = w;
      ctx.stroke();
    });
  }
  // slab seams
  ctx.strokeStyle = 'rgba(90,84,72,0.35)'; ctx.lineWidth = 2;
  for (let i = 1; i < 2; i++) {
    ctx.beginPath(); ctx.moveTo(i * size / 2, 0); ctx.lineTo(i * size / 2, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * size / 2); ctx.lineTo(size, i * size / 2); ctx.stroke();
  }
  noise(ctx, size, 9);
  return c;
}

/* Rack front: 1U server faces with status LEDs. Read from the corridor as rows
   of tiny bright dots, which is all a server farm is ever remembered for. */
export function serverTexture({ base = '#090d12', panel = '#1a222b', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const racks = 2, rs = size / racks;
  const ledCols = ['#43ff8a', '#5ad0ff', '#ffb020', '#ff3b30', '#c8a0ff'];
  for (let ry = 0; ry < racks; ry++) for (let rx = 0; rx < racks; rx++) {
    const x0 = rx * rs, y0 = ry * rs;
    // rack frame
    ctx.fillStyle = shade(panel, -0.35);
    ctx.fillRect(x0 + 2, y0 + 2, rs - 4, rs - 4);
    ctx.strokeStyle = 'rgba(120,160,200,0.2)'; ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 4, y0 + 4, rs - 8, rs - 8);
    const units = 8, uh = (rs - 12) / units;
    for (let u = 0; u < units; u++) {
      const uy = y0 + 6 + u * uh;
      const g = ctx.createLinearGradient(x0, uy, x0, uy + uh);
      g.addColorStop(0, shade(panel, 0.16));
      g.addColorStop(0.5, panel);
      g.addColorStop(1, shade(panel, -0.45));
      ctx.fillStyle = g;
      ctx.fillRect(x0 + 7, uy + 1, rs - 14, uh - 2);
      // vent slots
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      for (let s = 0; s < 5; s++) ctx.fillRect(x0 + 12 + s * 6, uy + uh * 0.32, 4, uh * 0.3);
      // status LEDs: a bright core with a faint halo so bloom catches them
      const leds = 2 + (Math.random() * 3 | 0);
      for (let l = 0; l < leds; l++) {
        const col = ledCols[Math.random() < 0.6 ? (Math.random() * 3 | 0) : 3 + (Math.random() * 2 | 0)];
        const lx = x0 + rs - 20 - l * 8, ly = uy + uh * 0.5;
        ctx.fillStyle = rgba(col, 0.25);
        ctx.beginPath(); ctx.arc(lx, ly, 4, 0, 7); ctx.fill();
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(lx, ly, 1.8, 0, 7); ctx.fill();
      }
      // drive bays on the other side
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(x0 + 9, uy + uh * 0.55, rs * 0.35, uh * 0.28);
    }
    // cable bundle down the side of the rack
    ctx.strokeStyle = 'rgba(6,8,10,0.9)'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(x0 + rs - 6, y0 + 4); ctx.lineTo(x0 + rs - 6, y0 + rs - 4); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      ctx.strokeStyle = ['#2a3a4a', '#3a2a2a', '#22332a', '#33302a'][i];
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(x0 + rs - 8 + i * 2, y0 + 4); ctx.lineTo(x0 + rs - 8 + i * 2, y0 + rs - 4); ctx.stroke();
    }
  }
  noise(ctx, size, 10);
  return c;
}

/* Suspended ceiling tiles: the flat void above the dungeon was the single
   biggest thing making every floor look unfinished. Grid, seams, water stains. */
export function ceilingTexture({ base = '#3c434b', grid = '#1d2228', stain = '#4a3c28', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  const cells = 2, cs = size / cells;
  for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
    const g = ctx.createLinearGradient(x * cs, y * cs, (x + 1) * cs, (y + 1) * cs);
    g.addColorStop(0, shade(base, 0.1));
    g.addColorStop(1, shade(base, -0.16));
    ctx.fillStyle = g;
    ctx.fillRect(x * cs + 4, y * cs + 4, cs - 8, cs - 8);
    // perforated acoustic stipple
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`;
      ctx.fillRect(x * cs + 6 + Math.random() * (cs - 12), y * cs + 6 + Math.random() * (cs - 12), 1.5, 1.5);
    }
    // T-bar frame
    ctx.strokeStyle = shade(grid, 0.18); ctx.lineWidth = 4;
    ctx.strokeRect(x * cs + 2, y * cs + 2, cs - 4, cs - 4);
    ctx.strokeStyle = grid; ctx.lineWidth = 1;
    ctx.strokeRect(x * cs + 5, y * cs + 5, cs - 10, cs - 10);
  }
  // water damage and soot, wrapped
  for (let i = 0; i < 7; i++) {
    const x = Math.random() * size, y = Math.random() * size, r = 10 + Math.random() * 34;
    wrapped(size, x, y, r, (px, py) => {
      const rg = ctx.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, rgba(stain, 0.2));
      rg.addColorStop(0.6, rgba(stain, 0.08));
      rg.addColorStop(1, rgba(stain, 0));
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 7); ctx.fill();
    });
  }
  noise(ctx, size, 14);
  return c;
}

/* Metal grate / drain cover. Top face is what matters; used flat on the floor
   and flush in the ceiling. */
export function grateTexture({ base = '#12161a', bar = '#39434c', size = 128 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);
  const bars = 7;
  const gap = size / bars;
  for (let i = 0; i < bars; i++) {
    const g = ctx.createLinearGradient(0, i * gap, 0, (i + 1) * gap);
    g.addColorStop(0, shade(bar, 0.25));
    g.addColorStop(0.5, bar);
    g.addColorStop(1, shade(bar, -0.5));
    ctx.fillStyle = g;
    ctx.fillRect(0, i * gap + 2, size, gap * 0.45);
  }
  // cross braces
  ctx.fillStyle = shade(bar, -0.2);
  ctx.fillRect(size * 0.45, 0, size * 0.1, size);
  noise(ctx, size, 12);
  return c;
}

/* Hazard stripes for the collapse / danger zones. */
export function hazardTexture({ a = '#e0a800', b = '#141210', size = 128 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = a; ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = b;
  ctx.save(); ctx.translate(size / 2, size / 2); ctx.rotate(-Math.PI / 4); ctx.translate(-size, -size);
  for (let i = 0; i < 12; i++) ctx.fillRect(i * 32, 0, 16, size * 2);
  ctx.restore();
  noise(ctx, size, 20);
  return c;
}

/* Grungy cave rock for the wilder floors. */
export function rockTexture({ base = '#2b2622', accent = '#4d443c', size = 256 } = {}) {
  const { c, ctx } = canvas(size);
  ctx.fillStyle = base; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 220; i++) {
    const r = 4 + Math.random() * 34;
    ctx.fillStyle = `rgba(${mix(base, accent, Math.random())},${0.05 + Math.random() * 0.12})`;
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, r, 0, 7);
    ctx.fill();
  }
  noise(ctx, size, 40);
  return c;
}

export function mix(hexA, hexB, t) {
  const a = hexToRgb(hexA), b = hexToRgb(hexB);
  // hexB may be a raw rgb() string fragment from the rock texture path
  if (!b) return hexA;
  return `rgb(${Math.round(a.r + (b.r - a.r) * t)},${Math.round(a.g + (b.g - a.g) * t)},${Math.round(a.b + (b.b - a.b) * t)})`;
}

/* -------------------------------------------------------------- materials */

/* `finish` is the default surface response for that texture: polished tile and
   gold want low roughness and metalness, carpet wants none of either. Callers
   can still override per material. */
const MAT_DEFS = {
  wall:   { tex: brickTexture,  opts: { base: '#4a4038', accent: '#6a5c4e', mortar: '#161311', rows: 8 }, repeat: 1, finish: { roughness: 0.95, metalness: 0.05 } },
  floor:  { tex: slabTexture,   opts: { base: '#39332d', accent: '#5a4f44', grout: '#0d0b09', cells: 2 }, repeat: 1, finish: { roughness: 0.95, metalness: 0.05 } },
  slab:   { tex: mallTileTexture, opts: { base: '#c4ccd4', grout: '#12161c' }, repeat: 1, finish: { roughness: 0.34, metalness: 0.16 } },
  metal:  { tex: metalTexture,  opts: { base: '#525a64', accent: '#8a95a2' }, repeat: 1, finish: { roughness: 0.5, metalness: 0.55 } },
  rust:   { tex: rustTexture,   opts: {}, repeat: 1, finish: { roughness: 0.82, metalness: 0.35 } },
  rock:   { tex: rockTexture,   opts: { base: '#2b2622', accent: '#4d443c' }, repeat: 1, finish: { roughness: 1, metalness: 0.02 } },
  moss:   { tex: mossTexture,   opts: {}, repeat: 1, finish: { roughness: 0.86, metalness: 0.04 } },
  grass:  { tex: grassTexture,  opts: {}, repeat: 1, finish: { roughness: 1, metalness: 0 } },
  carpet: { tex: carpetTexture, opts: {}, repeat: 1, finish: { roughness: 0.99, metalness: 0 } },
  gold:   { tex: goldTexture,   opts: {}, repeat: 1, finish: { roughness: 0.3, metalness: 0.85 } },
  marble: { tex: marbleTexture, opts: {}, repeat: 1, finish: { roughness: 0.32, metalness: 0.12 } },
  server: { tex: serverTexture, opts: {}, repeat: 1, finish: { roughness: 0.55, metalness: 0.45 } },
  grate:  { tex: grateTexture,  opts: {}, repeat: 1, finish: { roughness: 0.62, metalness: 0.6 } },
  ceil:   { tex: ceilingTexture, opts: {}, repeat: 1, finish: { roughness: 0.9, metalness: 0.12 } },
  hazard: { tex: hazardTexture, opts: {}, repeat: 2, finish: { roughness: 0.8, metalness: 0.05 } },
};

export function getTexture(name, override = {}) {
  const key = `tex:${name}:${JSON.stringify(override)}`;
  if (cache.has(key)) return cache.get(key);
  const def = MAT_DEFS[name] || MAT_DEFS.wall;
  const tex = toTexture(def.tex({ ...def.opts, ...override }), override.repeat ?? def.repeat);
  cache.set(key, tex);
  return tex;
}

export function surfaceMaterial(name, { color = 0xffffff, emissive = 0x000000, emissiveIntensity = 1, roughness, metalness, override = {}, side = THREE.FrontSide } = {}) {
  const key = `mat:${name}:${JSON.stringify({ color, emissive, emissiveIntensity, roughness, metalness, override, side })}`;
  if (cache.has(key)) return cache.get(key);
  const def = MAT_DEFS[name] || MAT_DEFS.wall;
  const finish = def.finish || {};
  const m = new THREE.MeshStandardMaterial({
    map: getTexture(name, override),
    color, emissive, emissiveIntensity,
    roughness: roughness ?? finish.roughness ?? 0.92,
    metalness: metalness ?? finish.metalness ?? 0.05,
    side,
  });
  cache.set(key, m);
  return m;
}

/* A flat emissive neon material, used for trim, cables, AI signage. */
export function neonMaterial(hex, intensity = 1.6, { flat = true } = {}) {
  const key = `neon:${hex}:${intensity}:${flat}`;
  if (cache.has(key)) return cache.get(key);
  const m = flat
    ? new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(intensity) })
    : new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.4 });
  cache.set(key, m);
  return m;
}

export function disposeMaterials() {
  for (const v of cache.values()) { if (v?.dispose) v.dispose(); }
  cache.clear();
}
