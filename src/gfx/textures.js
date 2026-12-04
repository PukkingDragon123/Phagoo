// Procedural, tileable "photoreal pixel-art" textures generated once at boot.
import * as THREE from 'three';
import { noise2, seeded } from '../core/math.js';

const cache = {};
function tileNoise(x, y, w, h, f) {
  // seamless blend of 4 samples
  const a = noise2(x * f, y * f), b = noise2((x - w) * f, y * f), c = noise2(x * f, (y - h) * f), d = noise2((x - w) * f, (y - h) * f);
  const u = x / w, v = y / h;
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function fbm(x, y, w, h, f, oct = 4) { let s = 0, a = 0.5, ff = f; for (let i = 0; i < oct; i++) { s += a * tileNoise(x + i * 31.7, y + i * 17.3, w, h, ff); ff *= 2; a *= 0.5; } return s; }
function voronoi(N, count, rnd) {
  const pts = []; for (let i = 0; i < count; i++) pts.push([rnd() * N, rnd() * N]);
  const F1 = new Float32Array(N * N), F2 = new Float32Array(N * N), id = new Uint16Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let d1 = 1e9, d2 = 1e9, k = 0;
    for (let i = 0; i < count; i++) {
      let dx = Math.abs(x - pts[i][0]), dy = Math.abs(y - pts[i][1]); if (dx > N / 2) dx = N - dx; if (dy > N / 2) dy = N - dy;
      const d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; k = i; } else if (d < d2) d2 = d;
    }
    const j = y * N + x; F1[j] = Math.sqrt(d1); F2[j] = Math.sqrt(d2); id[j] = k;
  }
  return { F1, F2, id };
}
function heightToNormal(H, N, strength) {
  const out = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const l = H[y * N + ((x - 1 + N) % N)], r = H[y * N + ((x + 1) % N)], u = H[((y - 1 + N) % N) * N + x], d = H[((y + 1) % N) * N + x];
    let nx = (l - r) * strength, ny = (d - u) * strength, nz = 1; const L = Math.hypot(nx, ny, nz); nx /= L; ny /= L; nz /= L;
    const i = (y * N + x) * 4; out[i] = (nx * 0.5 + 0.5) * 255; out[i + 1] = (ny * 0.5 + 0.5) * 255; out[i + 2] = (nz * 0.5 + 0.5) * 255; out[i + 3] = 255;
  }
  return out;
}
function toTex(data, N, srgb, nearest = true) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true;
  t.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; t.needsUpdate = true; return t;
}

// Organic tissue: epithelial cell mosaic + veins + pores + mottling
export function tissueTextures(N = 256, seed = 7) {
  const key = 'tissue' + N + seed; if (cache[key]) return cache[key];
  const rnd = seeded(seed), V = voronoi(N, 90, rnd);
  const H = new Float32Array(N * N), alb = new Uint8ClampedArray(N * N * 4), rough = new Uint8ClampedArray(N * N * 4), mask = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const j = y * N + x;
    const edge = V.F2[j] - V.F1[j]; const cellEdge = Math.min(1, edge / 3.2);
    const cellBulge = Math.max(0, 1 - V.F1[j] / 16);
    const n1 = fbm(x, y, N, N, 0.02, 4), n2 = fbm(x + 99, y + 7, N, N, 0.06, 3);
    const vein = Math.max(0, 1 - Math.abs(fbm(x + 300, y + 100, N, N, 0.012, 4)) * 14); // ridged → thin veins
    const vein2 = Math.max(0, 1 - Math.abs(fbm(x + 50, y + 600, N, N, 0.025, 3)) * 22);
    const pore = (Math.sin(x * 1.7 + n2 * 9) * Math.sin(y * 1.9 + n1 * 7) > 0.93) ? 1 : 0;
    const h = cellBulge * 0.6 + cellEdge * 0.35 + n2 * 0.25 + vein * 0.5 + vein2 * 0.25 - pore * 0.4;
    H[j] = h;
    const shade = 0.55 + cellBulge * 0.35 + n1 * 0.25 - (1 - cellEdge) * 0.25;
    const cellVar = (V.id[j] * 2654435761 % 1000) / 1000;
    let r = 0.95 * shade + cellVar * 0.06, g = 0.42 * shade + n2 * 0.06, b = 0.45 * shade + cellVar * 0.04;
    r = r * (1 - vein * 0.55) + vein * 0.42; g = g * (1 - vein * 0.6) + vein * 0.04; b = b * (1 - vein * 0.5) + vein * 0.28;
    r -= vein2 * 0.15; g -= vein2 * 0.1;
    if (pore) { r *= 0.5; g *= 0.4; b *= 0.45; }
    const i = j * 4;
    alb[i] = Math.min(255, r * 255); alb[i + 1] = Math.max(0, g * 255); alb[i + 2] = Math.max(0, b * 255); alb[i + 3] = 255;
    const ro = 0.25 + (1 - cellEdge) * 0.35 + n1 * 0.2 - vein * 0.1; rough[i] = 255; rough[i + 1] = Math.max(0, Math.min(255, ro * 255)); rough[i + 2] = 0; rough[i + 3] = 255;
    mask[i] = vein * 255; mask[i + 1] = vein2 * 255; mask[i + 2] = cellBulge * 255; mask[i + 3] = 255;
  }
  return (cache[key] = { map: toTex(alb, N, true), normalMap: toTex(heightToNormal(H, N, 1.4), N, false), roughnessMap: toTex(rough, N, false), mask: toTex(mask, N, false) });
}

// Membrane micro-detail for cells (bumps + faint lavender mottling)
export function membraneTextures(N = 256, seed = 3) {
  const key = 'mem' + N + seed; if (cache[key]) return cache[key];
  const rnd = seeded(seed), V = voronoi(N, 140, rnd);
  const H = new Float32Array(N * N), alb = new Uint8ClampedArray(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const j = y * N + x; const b = Math.max(0, 1 - V.F1[j] / 10); const n = fbm(x, y, N, N, 0.03, 4);
    H[j] = b * 0.8 + n * 0.3; const i = j * 4;
    const s = 0.86 + b * 0.12 + n * 0.08;
    alb[i] = s * 245; alb[i + 1] = s * 240; alb[i + 2] = Math.min(255, s * 255); alb[i + 3] = 255;
  }
  return (cache[key] = { map: toTex(alb, N, true, false), normalMap: toTex(heightToNormal(H, N, 3), N, false, false) });
}

// Canvas helper for quick 2D textures
export function canvasTex(w, h, draw, { nearest = false, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  return t;
}
// Soft radial sprite
export function softDot() {
  return cache.soft || (cache.soft = canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }));
}

// ---------------- pixel-art textures (nearest, tileable) for soldier gear, guns and gloves ----------------
const hexRGB = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
export function pixTex(key, w, h, draw, repeat = true) {
  if (cache[key]) return cache[key];
  const t = canvasTex(w, h, draw, { nearest: true }); if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return (cache[key] = t);
}
function paintPixels(g, W, H, f) { const img = g.createImageData(W, H), d = img.data; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const c = f(x, y), i = (y * W + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3] ?? 255; } g.putImageData(img, 0, 0); }
// Military camo, 32x32 seamless. cols = GEAR.camo[].colors
export function camoTex(id, cols) {
  return pixTex('camo_' + id, 32, 32, (g, W, H) => {
    const C = cols.map(hexRGB), R = seeded(id.length * 131 + id.charCodeAt(0));
    const jit = [...Array(W * H)].map(() => (R() - 0.5) * 16);
    paintPixels(g, W, H, (x, y) => {
      let k = 0;
      if (id === 'tiger') {
        const w = fbm(x, y, W, H, 0.09, 2) * 7, s = Math.sin(((y + w) / H) * Math.PI * 2 * 4);
        k = s > 0.55 ? 1 : s < -0.82 ? 2 : 0;
      } else if (id === 'urban') {
        const bx = (x >> 1) << 1, by = (y >> 1) << 1, n1 = fbm(bx, by, W, H, 0.1, 2), n2 = fbm(bx + 40, by + 9, W, H, 0.13, 2);
        k = n1 > 0.12 ? 1 : n2 > 0.16 ? 2 : 0;
      } else if (id === 'desert') {
        const n1 = fbm(x, y, W, H, 0.07, 3); k = n1 > 0.1 ? 1 : 0;
        if (((x * 7 + y * 13) % 23 === 0) || (fbm(x + 70, y + 3, W, H, 0.3, 1) > 0.42)) k = 2;
      } else {
        const n1 = fbm(x, y, W, H, 0.08, 3), n2 = fbm(x + 50, y + 13, W, H, 0.1, 3), n3 = fbm(x + 17, y + 77, W, H, 0.12, 2);
        k = n1 > 0.08 ? 1 : 0; if (n2 > 0.14) k = 2; if (C.length > 3 && n3 > 0.2) k = 3;
      }
      const c = C[Math.min(k, C.length - 1)], j = jit[y * W + x];
      return [c[0] + j, c[1] + j, c[2] + j];
    });
  });
}
// Greyscale micro-texture multiplied into flat colours: fabric weave, brushed metal, rubber, leather.
export function grainTex(kind = 'fabric') {
  return pixTex('grain_' + kind, 16, 16, (g, W, H) => {
    const R = seeded(kind.length * 17 + 3);
    paintPixels(g, W, H, (x, y) => {
      let v = 228;
      if (kind === 'fabric') v = ((x + y) & 1 ? 236 : 214) + (R() - 0.5) * 18 - ((y % 8 === 7) ? 14 : 0);
      else if (kind === 'metal') v = 205 + ((y * 5 + (x >> 2)) % 7 === 0 ? 30 : 0) + (R() - 0.5) * 20 - (R() < 0.04 ? 60 : 0) + (R() < 0.03 ? 45 : 0);
      else if (kind === 'rubber') v = 222 + (R() - 0.5) * 26;
      else if (kind === 'leather') v = 210 + fbm(x, y, W, H, 0.3, 2) * 40 + (R() - 0.5) * 14;
      else if (kind === 'wood') v = 200 + Math.sin(x * 0.9 + fbm(x, y, W, H, 0.2, 2) * 5) * 22 + (R() - 0.5) * 10;
      v = Math.max(0, Math.min(255, v)); return [v, v, v];
    });
  });
}
// Small alpha-cut pixel decals (16x16): chevrons, red cross, antibody, biohazard, skull, star, US-style roundel.
export function decalTex(kind) {
  return pixTex('decal_' + kind, 16, 16, (g) => {
    const P = (x, y, w = 1, h = 1, c = '#fff') => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    if (kind === 'chevron') { P(1, 1, 14, 14, '#2a2c1c'); P(1, 1, 14, 1, '#4a4c30'); for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) { const y = 2 + k * 3 + (5 - i); P(2 + i, y, 1, 2, '#ffd23f'); P(13 - i, y, 1, 2, '#ffd23f'); } }
    else if (kind === 'cross') { P(0, 0, 16, 16, '#f4f0e8'); P(6, 2, 4, 12, '#d0202c'); P(2, 6, 12, 4, '#d0202c'); }
    else if (kind === 'antibody') { P(1, 1, 14, 14, '#1c2a20'); P(7, 7, 2, 7, '#5ef2ff'); for (let i = 0; i < 5; i++) { P(7 - i - 1, 7 - i - 1, 2, 2, '#5ef2ff'); P(8 + i, 7 - i - 1, 2, 2, '#5ef2ff'); } }
    else if (kind === 'biohazard') { P(2, 2, 12, 12, '#1a0a0e'); const c = '#ff3a4a'; P(6, 3, 4, 3, c); P(3, 9, 3, 4, c); P(10, 9, 3, 4, c); P(7, 7, 2, 2, c); P(5, 6, 1, 3, c); P(10, 6, 1, 3, c); P(6, 11, 4, 1, c); }
    else if (kind === 'skull') { P(4, 3, 8, 6, '#f4f0e0'); P(5, 9, 6, 3, '#f4f0e0'); P(5, 5, 2, 2, '#140a10'); P(9, 5, 2, 2, '#140a10'); P(7, 8, 2, 1, '#140a10'); P(6, 11, 1, 1, '#140a10'); P(8, 11, 1, 1, '#140a10'); }
    else if (kind === 'star') { const c = '#ffd23f'; P(7, 2, 2, 12, c); P(3, 6, 10, 3, c); P(5, 9, 2, 4, c); P(9, 9, 2, 4, c); P(6, 4, 4, 6, c); }
    else if (kind === 'redstar') { const c = '#e8283a'; P(7, 2, 2, 12, c); P(3, 6, 10, 3, c); P(5, 9, 2, 4, c); P(9, 9, 2, 4, c); P(6, 4, 4, 6, c); P(7, 6, 2, 2, '#ffd23f'); }
    else if (kind === 'target') { P(2, 2, 12, 12, '#f4f0e8'); P(4, 4, 8, 8, '#d0202c'); P(6, 6, 4, 4, '#f4f0e8'); P(7, 7, 2, 2, '#d0202c'); }
  }, false);
}
