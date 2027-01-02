/**
 * Швидкий детермінований 2D-шум, FBM, domain warping та генератор безшовної хмарної димки.
 * Працює без алокацій у внутрішніх циклах для миттєвого запікання рельєфу.
 */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class SeededNoise2D {
  constructor(seed = 1337) {
    const rand = mulberry32(seed);
    this.perm = new Uint8Array(512);
    this.vals = new Float32Array(256);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      p[i] = i;
      this.vals[i] = rand();
    }
    for (let i = 255; i > 0; i--) {
      const j = (rand() * (i + 1)) | 0;
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  sample(x, y) {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const p = this.perm;
    const vals = this.vals;
    const aa = vals[p[p[xi] + yi]];
    const ba = vals[p[p[xi + 1] + yi]];
    const ab = vals[p[p[xi] + yi + 1]];
    const bb = vals[p[p[xi + 1] + yi + 1]];
    const x1 = aa + u * (ba - aa);
    const x2 = ab + u * (bb - ab);
    return x1 + v * (x2 - x1);
  }

  // Періодичний шум (для безшовної текстури димки)
  sampleTile(x, y, period) {
    const xi0 = ((Math.floor(x) % period) + period) % period;
    const yi0 = ((Math.floor(y) % period) + period) % period;
    const xi1 = (xi0 + 1) % period;
    const yi1 = (yi0 + 1) % period;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const p = this.perm;
    const vals = this.vals;
    const aa = vals[p[p[xi0 & 255] + (yi0 & 255)]];
    const ba = vals[p[p[xi1 & 255] + (yi0 & 255)]];
    const ab = vals[p[p[xi0 & 255] + (yi1 & 255)]];
    const bb = vals[p[p[xi1 & 255] + (yi1 & 255)]];
    const x1 = aa + u * (ba - aa);
    const x2 = ab + u * (bb - ab);
    return x1 + v * (x2 - x1);
  }

  fbm(x, y, octaves = 4) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      val += amp * this.sample(x * freq, y * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return val / norm;
  }

  ridgedFbm(x, y, octaves = 4) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      const n = this.sample(x * freq, y * freq);
      const r = 1 - Math.abs(n * 2 - 1);
      val += amp * r * r;
      norm += amp;
      amp *= 0.5;
      freq *= 2.07;
    }
    return val / norm;
  }

  fbmTile(x, y, period, octaves = 4) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      val += amp * this.sampleTile(x * freq, y * freq, period * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return val / norm;
  }
}

/**
 * Генерує безшовну текстуру хмарної димки (512×512) для 60 FPS плаваючого туману війни.
 */
export function createMistTextureCanvas(size = 512, seed = 4201) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const noiseA = new SeededNoise2D(seed);
  const noiseB = new SeededNoise2D(seed + 77);
  const basePeriod = 4;

  for (let y = 0; y < size; y++) {
    const ny = (y / size) * basePeriod;
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * basePeriod;
      const w = noiseB.fbmTile(nx + 1.3, ny + 2.7, basePeriod, 3) - 0.5;
      const c = noiseA.fbmTile(nx + w * 0.9, ny - w * 0.9, basePeriod, 4);
      const puff = Math.max(0, Math.min(1, (c - 0.28) / 0.54));
      const idx = (y * size + x) * 4;
      // Прохолодний сріблясто-блакитний відтінок хмарної димки
      data[idx] = 205 + puff * 34;
      data[idx + 1] = 218 + puff * 28;
      data[idx + 2] = 226 + puff * 22;
      data[idx + 3] = Math.round(puff * puff * (3 - 2 * puff) * 230);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0 || 1e-6)));
  return t * t * (3 - 2 * t);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function distToPolygonEdge(px, py, poly) {
  let minD2 = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const x1 = poly[j][0];
    const y1 = poly[j][1];
    const x2 = poly[i][0];
    const y2 = poly[i][1];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len2 = dx * dx + dy * dy || 1e-9;
    let t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = x1 + t * dx;
    const qy = y1 + t * dy;
    const ex = px - qx;
    const ey = py - qy;
    const d2 = ex * ex + ey * ey;
    if (d2 < minD2) minD2 = d2;
  }
  return Math.sqrt(minD2);
}

export function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
