/* Creature surfaces.

   The mobs used to be painted with the *world* textures — a 4m brick or rock
   tile stretched over a 0.3m goblin. That is why they read as dark blobs: the
   pattern is far finer than the mesh, there is no relief, and the tint
   multiplies an already-dark map.

   Here every surface is generated at creature scale (one tile covers roughly a
   body part), and each one ships a matching height field that is converted into
   a normal map, plus a roughness map. Together with a small procedural
   environment map that gives metal and plastic something to reflect, that is
   what turns flat shapes into materials you can believe in up close.

   No external assets: everything below is drawn into a canvas at load time. */

import * as THREE from 'three';

const cache = new Map();
const mapCache = new Map();

/* --------------------------------------------------------------- canvas */

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function ctxOf(c) { return c.getContext('2d', { willReadFrequently: true }); }

function noisePixels(ctx, size, amount = 18) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

/* Sobel a grayscale height canvas into a tangent-space normal map. This is the
   single biggest reason the new parts look solid under a moving point light. */
function normalFromHeight(heightCanvas, strength = 2.2, size = 256) {
  const src = ctxOf(heightCanvas).getImageData(0, 0, size, size).data;
  const raw = new Float32Array(size * size);
  for (let i = 0, p = 0; i < raw.length; i++, p += 4) raw[i] = src[p] / 255;
  /* Soften before the derivative: a crisp height field turns fur into bark and
     skin into gravel, because every single pixel becomes a facet. */
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = (y + dy + size) % size;
        for (let dx = -1; dx <= 1; dx++) {
          sum += raw[yy * size + ((x + dx + size) % size)];
        }
      }
      h[y * size + x] = sum / 9;
    }
  }
  const out = canvas(size);
  const octx = ctxOf(out);
  const img = octx.createImageData(size, size);
  const d = img.data;
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1);
      const l = at(x - 1, y), r = at(x + 1, y);
      const bl = at(x - 1, y + 1), bo = at(x, y + 1), br = at(x + 1, y + 1);
      const dx = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dy = (bl + 2 * bo + br) - (tl + 2 * t + tr);
      let nx = -dx * strength, ny = -dy * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const p = (y * size + x) * 4;
      d[p] = (nx * 0.5 + 0.5) * 255;
      d[p + 1] = (ny * 0.5 + 0.5) * 255;
      d[p + 2] = (nz * 0.5 + 0.5) * 255;
      d[p + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function tex(c, { srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hexToRgb(h) {
  const n = typeof h === 'number' ? h : parseInt(String(h).replace('#', ''), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
function rgbStr({ r, g, b }, a = 1) {
  return a >= 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}
function shift(c, t) {
  const k = t < 0 ? 0 : 255, a = Math.min(1, Math.abs(t));
  return { r: c.r + (k - c.r) * a, g: c.g + (k - c.g) * a, b: c.b + (k - c.b) * a };
}
function scaleRgb(c, f) { return { r: c.r * f, g: c.g * f, b: c.b * f }; }

/* ============================================================ generators
   Each returns { albedo, height, rough } as canvases at `size`.
   Everything is drawn with the wrap trick so it tiles. */

const S = 256;

function wrapDraw(size, x, y, reach, fn) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * size, py = y + oy * size;
      if (px < -reach || py < -reach || px > size + reach || py > size + reach) continue;
      fn(px, py);
    }
  }
}

/* Fur: thousands of short strokes with a hue-shifted tip. Height follows the
   strokes, so grazing light picks out the grain the way real fur catches it. */
function furGen({ base = '#b09280', tip = '#e0cbb4', dark = '#6e5646', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), t = hexToRgb(tip), d = hexToRgb(dark);
  a.fillStyle = rgbStr(shift(b, -0.2)); a.fillRect(0, 0, size, size);
  h.fillStyle = '#808080'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#d8d8d8'; r.fillRect(0, 0, size, size);

  // undercoat blotches
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 6 + Math.random() * 26;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(Math.random() < 0.5 ? d : shift(b, -0.15), 0.22));
      g.addColorStop(1, rgbStr(d, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
    });
  }

  const strands = 4200;
  for (let i = 0; i < strands; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const len = 5 + Math.random() * 16;
    // fur runs down the body: mostly one direction, with a little wander
    const ang = Math.PI / 2 + (Math.random() - 0.5) * 1.9;
    const bend = (Math.random() - 0.5) * 0.5;
    const bright = Math.random();
    const col = bright > 0.55 ? t : bright > 0.22 ? b : d;
    const w = 0.45 + Math.random() * 0.75;
    wrapDraw(size, x, y, len + 4, (px, py) => {
      a.strokeStyle = rgbStr(col, 0.2 + Math.random() * 0.28);
      a.lineWidth = w;
      a.beginPath();
      a.moveTo(px, py);
      a.quadraticCurveTo(px + Math.sin(ang + bend) * len * 0.5, py + Math.cos(ang + bend) * len * 0.5,
        px + Math.sin(ang) * len, py + Math.cos(ang) * len);
      a.stroke();
      // height: strands stand proud of the undercoat, tips brightest
      const g = h.createLinearGradient(px, py, px + Math.sin(ang) * len, py + Math.cos(ang) * len);
      g.addColorStop(0, 'rgba(150,150,150,0.5)');
      g.addColorStop(1, 'rgba(225,225,225,0.75)');
      h.strokeStyle = g; h.lineWidth = w;
      h.beginPath(); h.moveTo(px, py); h.lineTo(px + Math.sin(ang) * len, py + Math.cos(ang) * len); h.stroke();
    });
  }
  // a few guard hairs, longer and paler, breaking the mass
  for (let i = 0; i < 160; i++) {
    const x = Math.random() * size, y = Math.random() * size, len = 12 + Math.random() * 20;
    wrapDraw(size, x, y, len + 4, (px, py) => {
      a.strokeStyle = rgbStr(t, 0.3); a.lineWidth = 1.4;
      a.beginPath(); a.moveTo(px, py); a.lineTo(px + (Math.random() - 0.5) * 6, py + len); a.stroke();
      h.strokeStyle = 'rgba(240,240,240,0.8)'; h.lineWidth = 1.4;
      h.beginPath(); h.moveTo(px, py); h.lineTo(px + (Math.random() - 0.5) * 6, py + len); h.stroke();
    });
  }
  noisePixels(h, size, 12);
  noisePixels(a, size, 14);
  return { albedo, height, rough };
}

/* Hide: pebbled, cracked, leathery — goblin, brute, whatever walks on feet. */
function hideGen({ base = '#9c9280', dark = '#3e382f', light = '#cdc4b2', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), d = hexToRgb(dark), l = hexToRgb(light);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#9a9a9a'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#c8c8c8'; r.fillRect(0, 0, size, size);

  // mottling: large soft patches of darker and lighter hide
  for (let i = 0; i < 46; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 10 + Math.random() * 46;
    const col = Math.random() < 0.55 ? d : l;
    const al = 0.05 + Math.random() * 0.14;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(col, al));
      g.addColorStop(1, rgbStr(col, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
    });
  }

  // pebbling: rounded cells, each with a lit lip and a shadow underneath
  for (let i = 0; i < 520; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const rad = 1.1 + Math.random() * 3.0;
    wrapDraw(size, x, y, rad + 3, (px, py) => {
      const g = a.createRadialGradient(px - rad * 0.3, py - rad * 0.3, 0, px, py, rad);
      g.addColorStop(0, rgbStr(shift(b, 0.22), 0.5));
      g.addColorStop(0.75, rgbStr(shift(b, -0.06), 0.28));
      g.addColorStop(1, rgbStr(d, 0.4));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
      const hg = h.createRadialGradient(px, py, 0, px, py, rad);
      hg.addColorStop(0, 'rgba(255,255,255,0.55)');
      hg.addColorStop(0.8, 'rgba(170,170,170,0.2)');
      hg.addColorStop(1, 'rgba(60,60,60,0.55)');
      h.fillStyle = hg; h.beginPath(); h.arc(px, py, rad, 0, 7); h.fill();
    });
  }

  // wrinkles: long creases where the skin folds, deepest at the joints
  for (let i = 0; i < 7; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const ang = Math.random() * Math.PI * 2;
    const pts = [[x, y]];
    let px = x, py = y;
    for (let k = 0; k < 5; k++) {
      px += Math.cos(ang + (Math.random() - 0.5) * 1.2) * (10 + Math.random() * 22);
      py += Math.sin(ang + (Math.random() - 0.5) * 1.2) * (10 + Math.random() * 22);
      pts.push([px, py]);
    }
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      a.beginPath(); a.moveTo(pts[0][0] + ox * size, pts[0][1] + oy * size);
      for (let k = 1; k < pts.length; k++) a.lineTo(pts[k][0] + ox * size, pts[k][1] + oy * size);
      a.strokeStyle = rgbStr(d, 0.3); a.lineWidth = 1 + Math.random(); a.stroke();
      h.beginPath(); h.moveTo(pts[0][0] + ox * size, pts[0][1] + oy * size);
      for (let k = 1; k < pts.length; k++) h.lineTo(pts[k][0] + ox * size, pts[k][1] + oy * size);
      h.strokeStyle = 'rgba(40,40,40,0.7)'; h.lineWidth = 1.6; h.stroke();
    }
  }
  // pores
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 0.5 + Math.random() * 1.1;
    a.fillStyle = rgbStr(d, 0.25); a.beginPath(); a.arc(x, y, rad, 0, 7); a.fill();
  }
  noisePixels(h, size, 16);
  noisePixels(a, size, 10);
  return { albedo, height, rough };
}

/* Scales: rows of overlapping plates with a hard edge and a soft shadow. */
function scalesGen({ base = '#aab09e', edge = '#e2ead0', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), e = hexToRgb(edge);
  a.fillStyle = rgbStr(shift(b, -0.4)); a.fillRect(0, 0, size, size);
  h.fillStyle = '#5a5a5a'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#c0c0c0'; r.fillRect(0, 0, size, size);
  const rows = 9, cols = 10;
  const rh = size / rows;
  const cw = size / cols;
  for (let row = 0; row < rows; row++) {
    const off = (row % 2) * cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const cx = col * cw + off + cw * 0.5;
      const cy = row * rh + rh * 0.55;
      const w = cw * 0.62, hh = rh * 0.85;
      const tint = shift(b, (Math.random() - 0.35) * 0.35);
      wrapDraw(size, cx, cy, w + 6, (px, py) => {
        // a scale is a rounded shield: bright top edge, body, dark lower rim
        const g = a.createRadialGradient(px, py - hh * 0.35, 1, px, py, w);
        g.addColorStop(0, rgbStr(shift(tint, 0.32)));
        g.addColorStop(0.55, rgbStr(tint));
        g.addColorStop(1, rgbStr(shift(tint, -0.45)));
        a.fillStyle = g;
        a.beginPath();
        a.ellipse(px, py, w, hh, 0, 0, Math.PI * 2);
        a.fill();
        a.strokeStyle = rgbStr(e, 0.35); a.lineWidth = 1.2;
        a.beginPath(); a.ellipse(px, py, w, hh, 0, Math.PI * 1.05, Math.PI * 1.95); a.stroke();
        const hg = h.createRadialGradient(px, py - hh * 0.3, 1, px, py, w);
        hg.addColorStop(0, 'rgba(255,255,255,0.8)');
        hg.addColorStop(0.7, 'rgba(170,170,170,0.4)');
        hg.addColorStop(1, 'rgba(30,30,30,0.7)');
        h.fillStyle = hg;
        h.beginPath(); h.ellipse(px, py, w, hh, 0, 0, Math.PI * 2); h.fill();
      });
    }
  }
  noisePixels(h, size, 8);
  noisePixels(a, size, 12);
  return { albedo, height, rough };
}

/* Cloth: a twill weave with slubs, wear along the weave, and grime low down. */
function clothGen({ base = '#b6b6be', thread = '#e2e2ea', stain = '#3a3a42', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), t = hexToRgb(thread), s = hexToRgb(stain);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#909090'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#f0f0f0'; r.fillRect(0, 0, size, size);
  // weave: diagonal warp/weft lines
  for (let i = -size; i < size * 2; i += 3) {
    a.strokeStyle = rgbStr(t, 0.08 + Math.random() * 0.06); a.lineWidth = 1.2;
    a.beginPath(); a.moveTo(i, 0); a.lineTo(i + size, size); a.stroke();
    a.strokeStyle = rgbStr(s, 0.07); a.lineWidth = 1;
    a.beginPath(); a.moveTo(i + 1.5, size); a.lineTo(i + 1.5 - size, 0); a.stroke();
    h.strokeStyle = 'rgba(200,200,200,0.25)'; h.lineWidth = 1;
    h.beginPath(); h.moveTo(i, 0); h.lineTo(i + size, size); h.stroke();
  }
  // slubs and fibre lumps
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const len = 2 + Math.random() * 7;
    const ang = Math.PI / 4 + (Math.random() - 0.5) * 0.8;
    a.strokeStyle = rgbStr(Math.random() < 0.5 ? t : shift(b, -0.25), 0.35); a.lineWidth = 0.9 + Math.random();
    a.beginPath(); a.moveTo(x, y); a.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); a.stroke();
    h.strokeStyle = 'rgba(255,255,255,0.4)'; h.lineWidth = 1;
    h.beginPath(); h.moveTo(x, y); h.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); h.stroke();
  }
  // grime and dried muck, biased to the bottom so hems look used
  for (let i = 0; i < 34; i++) {
    const x = Math.random() * size;
    const y = Math.pow(Math.random(), 0.5) * size;
    const rad = 8 + Math.random() * 34;
    const al = 0.03 + Math.random() * 0.08;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(s, al));
      g.addColorStop(1, rgbStr(s, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
    });
  }
  // frayed holes showing the dark through
  for (let i = 0; i < 2; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 3 + Math.random() * 5;
    wrapDraw(size, x, y, rad * 1.6, (px, py) => {
      a.fillStyle = rgbStr(s, 0.55);
      a.beginPath();
      for (let k = 0; k < 9; k++) {
        const an = (k / 9) * Math.PI * 2;
        const rr = rad * (0.6 + Math.random() * 0.6);
        const vx = px + Math.cos(an) * rr, vy = py + Math.sin(an) * rr;
        if (k === 0) a.moveTo(vx, vy); else a.lineTo(vx, vy);
      }
      a.closePath(); a.fill();
      h.fillStyle = 'rgba(20,20,20,0.9)'; h.beginPath(); h.arc(px, py, rad * 0.9, 0, 7); h.fill();
    });
  }
  noisePixels(h, size, 10);
  noisePixels(a, size, 12);
  return { albedo, height, rough };
}

/* Leather: straps, belts, boots. Stitching runs down the seam. */
function leatherGen({ base = '#b28e6a', light = '#e2c29c', dark = '#5c4230', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), l = hexToRgb(light), d = hexToRgb(dark);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#8c8c8c'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#b8b8b8'; r.fillRect(0, 0, size, size);
  for (let i = 0; i < 130; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 4 + Math.random() * 26;
    const col = Math.random() < 0.5 ? l : d;
    const al = 0.05 + Math.random() * 0.13;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(col, al)); g.addColorStop(1, rgbStr(col, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
    });
  }
  // worn creases: leather cracks in long, fine lines
  for (let i = 0; i < 70; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const ang = Math.random() * Math.PI * 2, len = 8 + Math.random() * 40;
    wrapDraw(size, x, y, len, (px, py) => {
      a.strokeStyle = rgbStr(d, 0.3); a.lineWidth = 0.8 + Math.random() * 0.8;
      a.beginPath(); a.moveTo(px, py);
      a.quadraticCurveTo(px + Math.cos(ang) * len * 0.5 + 4, py + Math.sin(ang) * len * 0.5, px + Math.cos(ang) * len, py + Math.sin(ang) * len);
      a.stroke();
      h.strokeStyle = 'rgba(40,40,40,0.6)'; h.lineWidth = 1.2;
      h.beginPath(); h.moveTo(px, py); h.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); h.stroke();
    });
  }
  noisePixels(h, size, 14);
  noisePixels(a, size, 10);
  return { albedo, height, rough };
}

/* Steel: brushed, scratched, pitted, with an honest dark-to-bright falloff so
   the plate has a value gradient even before the light hits it. */
function steelGen({ base = '#babfc8', bright = '#f4f8fc', dark = '#5e656e', rust = '#a4602e', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), br = hexToRgb(bright), d = hexToRgb(dark), ru = hexToRgb(rust);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#8e8e8e'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#6a6a6a'; r.fillRect(0, 0, size, size);
  // brushing: fine horizontal streaks
  for (let i = 0; i < 1800; i++) {
    const y = Math.random() * size;
    const x = Math.random() * size;
    const len = 6 + Math.random() * 50;
    a.strokeStyle = rgbStr(Math.random() < 0.5 ? br : d, 0.05 + Math.random() * 0.08);
    a.lineWidth = 0.6;
    a.beginPath(); a.moveTo(x, y); a.lineTo(x + len, y); a.stroke();
    if (Math.random() < 0.4) {
      r.strokeStyle = `rgba(255,255,255,${0.05 + Math.random() * 0.1})`;
      r.beginPath(); r.moveTo(x, y); r.lineTo(x + len, y); r.stroke();
    }
  }
  // hammer dimples / pitting
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 0.8 + Math.random() * 3.4;
    wrapDraw(size, x, y, rad + 2, (px, py) => {
      const g = a.createRadialGradient(px - rad * 0.4, py - rad * 0.4, 0, px, py, rad);
      g.addColorStop(0, rgbStr(br, 0.35)); g.addColorStop(1, rgbStr(d, 0.5));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
      h.fillStyle = 'rgba(40,40,40,0.7)'; h.beginPath(); h.arc(px, py, rad, 0, 7); h.fill();
    });
  }
  // long scratches with a bright edge
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const ang = Math.random() * Math.PI, len = 12 + Math.random() * 70;
    wrapDraw(size, x, y, len, (px, py) => {
      a.strokeStyle = rgbStr(br, 0.35); a.lineWidth = 0.7;
      a.beginPath(); a.moveTo(px, py); a.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); a.stroke();
      h.strokeStyle = 'rgba(30,30,30,0.8)'; h.lineWidth = 1;
      h.beginPath(); h.moveTo(px, py); h.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); h.stroke();
      r.strokeStyle = 'rgba(40,40,40,0.5)';
      r.beginPath(); r.moveTo(px, py); r.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); r.stroke();
    });
  }
  // rust blooms creeping from nowhere in particular
  for (let i = 0; i < 16; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 8 + Math.random() * 30;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(ru, 0.3)); g.addColorStop(1, rgbStr(ru, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
    });
  }
  noisePixels(h, size, 10);
  noisePixels(a, size, 8);
  return { albedo, height, rough };
}

/* Brass / gold: warm, tarnished in the low spots, polished on the raised ones. */
function brassGen({ base = '#d8b06a', bright = '#fae6ac', patina = '#84845c', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), br = hexToRgb(bright), p = hexToRgb(patina);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#8a8a8a'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#585858'; r.fillRect(0, 0, size, size);
  for (let i = 0; i < 220; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 1 + Math.random() * 5;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      const up = Math.random() < 0.5;
      g.addColorStop(0, rgbStr(up ? br : shift(b, -0.25), 0.3));
      g.addColorStop(1, rgbStr(up ? br : shift(b, -0.25), 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
    });
  }
  for (let i = 0; i < 12; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 10 + Math.random() * 34;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(p, 0.22)); g.addColorStop(1, rgbStr(p, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
      r.fillStyle = rgbStr({ r: 200, g: 200, b: 200 }, 0.2);
      r.beginPath(); r.arc(px, py, rad * 0.7, 0, 7); r.fill();
    });
  }
  noisePixels(a, size, 8);
  noisePixels(h, size, 6);
  return { albedo, height, rough };
}

/* Plastic: mannequin and drone shell. Smooth, slightly waxy, with smudges. */
function plasticGen({ base = '#e8e2d8', dark = '#9a9488', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), d = hexToRgb(dark);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#808080'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#4a4a4a'; r.fillRect(0, 0, size, size);
  // mould-flow streaks
  for (let i = 0; i < 40; i++) {
    const y = Math.random() * size;
    a.strokeStyle = rgbStr(d, 0.04 + Math.random() * 0.05);
    a.lineWidth = 2 + Math.random() * 8;
    a.beginPath(); a.moveTo(0, y); a.lineTo(size, y + (Math.random() - 0.5) * 20); a.stroke();
  }
  // handling smudges: grease reads on plastic before dust does
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 6 + Math.random() * 22;
    wrapDraw(size, x, y, rad, (px, py) => {
      const g = a.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, rgbStr(d, 0.13)); g.addColorStop(1, rgbStr(d, 0));
      a.fillStyle = g; a.beginPath(); a.arc(px, py, rad, 0, 7); a.fill();
      const rg = r.createRadialGradient(px, py, 0, px, py, rad);
      rg.addColorStop(0, 'rgba(120,120,120,0.5)'); rg.addColorStop(1, 'rgba(120,120,120,0)');
      r.fillStyle = rg; r.beginPath(); r.arc(px, py, rad, 0, 7); r.fill();
    });
  }
  // scuffs
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * size, y = Math.random() * size, len = 6 + Math.random() * 24;
    const ang = Math.random() * Math.PI;
    wrapDraw(size, x, y, len, (px, py) => {
      a.strokeStyle = rgbStr(d, 0.18); a.lineWidth = 1;
      a.beginPath(); a.moveTo(px, py); a.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); a.stroke();
      r.strokeStyle = 'rgba(220,220,220,0.35)';
      r.beginPath(); r.moveTo(px, py); r.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); r.stroke();
    });
  }
  noisePixels(a, size, 6);
  return { albedo, height, rough };
}

/* Bone / tooth / horn: pale, porous, hairline cracks. */
function boneGen({ base = '#d8cfb8', dark = '#6a6250', size = S } = {}) {
  const albedo = canvas(size), height = canvas(size), rough = canvas(size);
  const a = ctxOf(albedo), h = ctxOf(height), r = ctxOf(rough);
  const b = hexToRgb(base), d = hexToRgb(dark);
  a.fillStyle = rgbStr(b); a.fillRect(0, 0, size, size);
  h.fillStyle = '#8e8e8e'; h.fillRect(0, 0, size, size);
  r.fillStyle = '#a0a0a0'; r.fillRect(0, 0, size, size);
  // growth rings / long grain
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * size;
    a.strokeStyle = rgbStr(d, 0.06 + Math.random() * 0.08);
    a.lineWidth = 0.8 + Math.random() * 2;
    a.beginPath(); a.moveTo(0, y);
    a.bezierCurveTo(size * 0.3, y + (Math.random() - 0.5) * 14, size * 0.7, y + (Math.random() - 0.5) * 14, size, y);
    a.stroke();
  }
  // hairline cracks
  for (let i = 0; i < 22; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    let px = x, py = y, ang = Math.random() * Math.PI * 2;
    const pts = [[px, py]];
    for (let k = 0; k < 6; k++) {
      ang += (Math.random() - 0.5) * 1.1;
      px += Math.cos(ang) * (5 + Math.random() * 12);
      py += Math.sin(ang) * (5 + Math.random() * 12);
      pts.push([px, py]);
    }
    wrapDraw(size, x, y, 60, (ox, oy) => {
      a.strokeStyle = rgbStr(d, 0.4); a.lineWidth = 0.9;
      a.beginPath(); a.moveTo(pts[0][0] - x + ox, pts[0][1] - y + oy);
      for (let k = 1; k < pts.length; k++) a.lineTo(pts[k][0] - x + ox, pts[k][1] - y + oy);
      a.stroke();
      h.strokeStyle = 'rgba(30,30,30,0.8)'; h.lineWidth = 1.1;
      h.beginPath(); h.moveTo(pts[0][0] - x + ox, pts[0][1] - y + oy);
      for (let k = 1; k < pts.length; k++) h.lineTo(pts[k][0] - x + ox, pts[k][1] - y + oy);
      h.stroke();
    });
  }
  // porosity
  for (let i = 0; i < 400; i++) {
    const x = Math.random() * size, y = Math.random() * size, rad = 0.5 + Math.random() * 1.6;
    a.fillStyle = rgbStr(d, 0.2); a.beginPath(); a.arc(x, y, rad, 0, 7); a.fill();
  }
  noisePixels(a, size, 8);
  return { albedo, height, rough };
}

/* Tortoiseshell: cream fur with ginger and soot patches bleeding into each
   other. The Duchess does not wear a texture, she wears a coat. */
function tortieGen({ base = '#e6d6bc', patchA = '#c07a38', patchB = '#4a3a30', size = S } = {}) {
  const out = furGen({ base, tip: '#f4ead6', dark: '#b0a088', size });
  const a = ctxOf(out.albedo);
  const b = hexToRgb(base), pa = hexToRgb(patchA), pb = hexToRgb(patchB);
  const patch = (col, n, rmin, rmax) => {
    for (let i = 0; i < n; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      const rad = rmin + Math.random() * (rmax - rmin);
      // an irregular blot: several overlapping soft discs
      for (let k = 0; k < 7; k++) {
        const ox = (Math.random() - 0.5) * rad * 1.2;
        const oy = (Math.random() - 0.5) * rad * 1.2;
        const rr = rad * (0.45 + Math.random() * 0.5);
        wrapDraw(size, x + ox, y + oy, rr, (px, py) => {
          const g = a.createRadialGradient(px, py, 0, px, py, rr);
          g.addColorStop(0, rgbStr(col, 0.95));
          g.addColorStop(0.6, rgbStr(col, 0.75));
          g.addColorStop(1, rgbStr(col, 0));
          a.fillStyle = g; a.beginPath(); a.arc(px, py, rr, 0, 7); a.fill();
        });
      }
    }
  };
  patch(pa, 5, 26, 54);
  patch(pb, 4, 22, 48);
  // a few strands back over the patches so the coat is not a flat map
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const len = 5 + Math.random() * 12;
    const col = Math.random() < 0.5 ? shift(b, 0.18) : shift(b, -0.22);
    wrapDraw(size, x, y, len + 3, (px, py) => {
      a.strokeStyle = rgbStr(col, 0.16); a.lineWidth = 0.6 + Math.random() * 0.6;
      a.beginPath(); a.moveTo(px, py); a.lineTo(px + (Math.random() - 0.5) * 4, py + len); a.stroke();
    });
  }
  return out;
}

const GENERATORS = {
  fur: furGen,
  hide: hideGen,
  scales: scalesGen,
  cloth: clothGen,
  leather: leatherGen,
  steel: steelGen,
  brass: brassGen,
  plastic: plasticGen,
  bone: boneGen,
};

/* ------------------------------------------------------------ environment */

/* A tiny procedural sky for reflections only. Metal with nothing to reflect is
   black; this is the cheapest way to make a breastplate read as metal. */
let envTexture = null;
export function creatureEnv() {
  if (envTexture) return envTexture;
  const c = canvas(256);
  c.height = 128;
  const ctx = ctxOf(c);
  const g = ctx.createLinearGradient(0, 0, 0, c.height);
  g.addColorStop(0, '#1a1a24');
  g.addColorStop(0.42, '#4a4238');
  g.addColorStop(0.55, '#8a6a44');
  g.addColorStop(0.72, '#2a2018');
  g.addColorStop(1, '#08070a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, c.width, c.height);
  // a couple of bright sources: a lamp above, a cool bounce behind
  const warm = ctx.createRadialGradient(c.width * 0.3, c.height * 0.18, 0, c.width * 0.3, c.height * 0.18, c.width * 0.22);
  warm.addColorStop(0, 'rgba(255,238,205,1)');
  warm.addColorStop(1, 'rgba(255,238,205,0)');
  ctx.fillStyle = warm; ctx.fillRect(0, 0, c.width, c.height);
  const cool = ctx.createRadialGradient(c.width * 0.78, c.height * 0.45, 0, c.width * 0.78, c.height * 0.45, c.width * 0.18);
  cool.addColorStop(0, 'rgba(140,170,255,0.55)');
  cool.addColorStop(1, 'rgba(140,170,255,0)');
  ctx.fillStyle = cool; ctx.fillRect(0, 0, c.width, c.height);

  // three turns any equirect texture into a PMREM the first time it sees it,
  // so this needs no renderer and no extra pass of its own
  envTexture = new THREE.CanvasTexture(c);
  envTexture.mapping = THREE.EquirectangularReflectionMapping;
  envTexture.colorSpace = THREE.SRGBColorSpace;
  return envTexture;
}

/* ============================================================== materials */

const MATERIAL_TABLE = {
  fur:     { gen: furGen,     roughness: 0.9, metalness: 0.0, env: 0.16, normal: 0.4 },
  hide:    { gen: hideGen,    roughness: 0.82, metalness: 0.02, env: 0.26, normal: 0.5 },
  scales:  { gen: scalesGen,  roughness: 0.55, metalness: 0.08, env: 0.55, normal: 1.8 },
  cloth:   { gen: clothGen,   roughness: 0.98, metalness: 0.0, env: 0.1, normal: 0.55 },
  leather: { gen: leatherGen, roughness: 0.7, metalness: 0.02, env: 0.35, normal: 1.3 },
  steel:   { gen: steelGen,   roughness: 0.42, metalness: 0.9, env: 0.85, normal: 1.0 },
  brass:   { gen: brassGen,   roughness: 0.32, metalness: 0.95, env: 1.0, normal: 0.8 },
  plastic: { gen: plasticGen, roughness: 0.32, metalness: 0.0, env: 0.7, normal: 0.4 },
  bone:    { gen: boneGen,    roughness: 0.52, metalness: 0.0, env: 0.4, normal: 0.9 },
  tortie:  { gen: tortieGen,  roughness: 0.9, metalness: 0.0, env: 0.16, normal: 0.4 },
};

/* Skin that light goes into. A plain Lambert terminator reads as a dead, hard
   edge on flesh, and nothing tells you a wrist or an ear is thin. Only three
   numbers, so it stays cheap: `strength` gates both effects, `color` is the
   terminator/glow tint, `thickness` is how much light comes back out the far
   side of a thin part when a lamp is behind it.

   Patched onto MeshStandardMaterial through onBeforeCompile rather than built as
   a ShaderMaterial: the mobs have to keep shadow, fog and tone mapping.

   The per-light diffuse sum lives inside lights_physical_pars_fragment, not in
   the standard fragment shader, so that chunk is inlined with the edit already
   spliced in — a plain string replace on the shader would never match it. Built
   once: every skin material wants exactly this source, so they share a program. */
const SS_MARK = 'cm_subsurface';
const SS_ANCHOR = '\treflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );\n\treflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
const SS_PATCHED = `\treflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
\t// ${SS_MARK} begin - delete this block for plain skin.
\t// The specular above keeps the plain N.L, so wrapping adds no rim highlight.
\tfloat cmNdotL = dot( geometryNormal, directLight.direction );
\t// Wrap only around the terminator. Wrapping the whole range lifts the mid
\t// tones too and the body turns into a flat, washed-out blob.
\tfloat cmW = cmWrap * pow2( saturate( 1.0 - abs( cmNdotL ) * 1.3 ) );
\tfloat cmWrapNL = saturate( ( cmNdotL + cmW ) / ( 1.0 + cmW ) );
\t// the tint sits on the terminator and is gone by 45 deg, so lit flesh keeps its colour
\tvec3 cmWarm = mix( cmTint, vec3( 1.0 ), saturate( cmNdotL * 2.2 ) );
\t// light arriving from behind the mob, seen through a thin part of it
\tfloat cmBack = pow( saturate( dot( geometryViewDir, - directLight.direction ) ), 3.0 ) * cmThickness;
\treflectedLight.directDiffuse += ( cmWrapNL + cmBack ) * directLight.color * BRDF_Lambert( material.diffuseColor * cmWarm );
\t// ${SS_MARK} end`;

let ssChunk = null;
function patchedPhysicalChunk() {
  if (!ssChunk) ssChunk = THREE.ShaderChunk.lights_physical_pars_fragment.replace(SS_ANCHOR, SS_PATCHED);
  return ssChunk;
}

function applySubsurface(m, { strength, color, thickness }) {
  const uniforms = {
    cmWrap: { value: 0.5 * strength },
    cmThickness: { value: thickness * strength },
    // strength fades the tint out as well, so 0 is exactly plain skin
    cmTint: { value: new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 1 - strength) },
  };
  m.userData.subsurface = { strength, color, thickness, uniforms };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
// ${SS_MARK}: uniforms for the wrap-diffuse patch below.
uniform float cmWrap;
uniform float cmThickness;
uniform vec3 cmTint;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_pars_fragment>',
      patchedPhysicalChunk(),
    );
  };
  /* The AO bake in kit.js clones every creature material so it can add vertex
     colours, and Material.copy() drops onBeforeCompile — the shipped mob would
     then render as plain skin while the bench material looked right. Re-patch
     the clone, with uniforms of its own so it can be tuned separately. */
  const clone = m.clone.bind(m);
  m.clone = () => {
    const c = clone();
    applySubsurface(c, { strength, color, thickness });
    return c;
  };
}

/* One material per (kind, colour, finish override). `color` multiplies the
   albedo, which is how a single hide texture serves a green goblin and a red
   brute without a second texture. */
export function creatureMat(kind, {
  color = 0xffffff,
  roughness = null,
  metalness = null,
  normalScale = null,
  emissive = 0x000000,
  emissiveIntensity = 1,
  tint = null,
  side = THREE.FrontSide,
  subsurface = null,
} = {}) {
  const def = MATERIAL_TABLE[kind] || MATERIAL_TABLE.hide;
  const ss = subsurface && {
    strength: Math.min(Math.max(subsurface.strength ?? 0.6, 0), 1),
    color: subsurface.color ?? 0xff6a3c,
    thickness: Math.min(Math.max(subsurface.thickness ?? 0.35, 0), 1),
  };
  const ssKey = ss ? `${ss.strength}:${ss.color}:${ss.thickness}` : '0';
  const key = `cm:${kind}:${color}:${roughness}:${metalness}:${normalScale}:${emissive}:${emissiveIntensity}:${JSON.stringify(tint)}:${side}:ss${ssKey}`;
  if (cache.has(key)) return cache.get(key);

  /* The maps depend only on the kind (and the optional tint), never on the
     material colour, so they are shared by every tint of that surface. Without
     this each new colour would upload another three 256² textures. */
  const texKey = `${kind}:${JSON.stringify(tint || {})}`;
  let set = mapCache.get(texKey);
  if (!set) {
    const maps = def.gen(tint || {});
    set = {
      map: tex(maps.albedo),
      normalMap: tex(normalFromHeight(maps.height, 2.4), { srgb: false }),
      roughnessMap: tex(maps.rough, { srgb: false }),
    };
    mapCache.set(texKey, set);
  }

  const m = new THREE.MeshStandardMaterial({
    map: set.map,
    normalMap: set.normalMap,
    roughnessMap: set.roughnessMap,
    color,
    emissive,
    emissiveIntensity,
    roughness: roughness ?? def.roughness,
    metalness: metalness ?? def.metalness,
    side,
  });
  const ns = normalScale ?? def.normal;
  m.normalScale = new THREE.Vector2(ns, ns);
  m.envMap = creatureEnv();
  m.envMapIntensity = def.env;
  m.userData.baseColor = new THREE.Color(color);
  m.userData.kind = kind;
  if (ss) applySubsurface(m, ss);
  cache.set(key, m);
  return m;
}

/* Emissive light: eyes, runes, hot vents. Unlit and bloom-catching. */
export function glowMat(hex, intensity = 2.2) {
  const key = `cg:${hex}:${intensity}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(intensity) });
  cache.set(key, m);
  return m;
}

/* Glowing hot metal: emissive core with a real surface on top, so a heated
   blade still catches light instead of looking like painted plastic. */
export function hotMat(hex, { emissive = hex, intensity = 1.2, metalness = 0.6, roughness = 0.5 } = {}) {
  const key = `ch:${hex}:${emissive}:${intensity}:${metalness}:${roughness}`;
  if (cache.has(key)) return cache.get(key);
  const m = new THREE.MeshStandardMaterial({
    color: hex, emissive, emissiveIntensity: intensity,
    metalness, roughness,
  });
  m.envMap = creatureEnv();
  m.envMapIntensity = 0.8;
  m.userData.baseColor = new THREE.Color(hex);
  cache.set(key, m);
  return m;
}

export function disposeCreatureMaterials() {
  for (const v of cache.values()) if (v.dispose) v.dispose();
  cache.clear();
  for (const set of mapCache.values()) {
    set.map.dispose();
    set.normalMap.dispose();
    set.roughnessMap.dispose();
  }
  mapCache.clear();
}
