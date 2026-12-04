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

// ---------------- CHAPTER III biome tissue (real histology, pixel-art, tileable) ----------------
// kind: 'lymph' (packed lymphocytes), 'bone' (osteons: lamellae rings + canals + lacunae), 'liver' (hexagonal lobules,
// radiating hepatocyte cords, central vein, bile ducts), 'cardiac' (branching striated fibres + intercalated discs),
// 'neural' (neuropil, dendrites, pyramidal somata). Albedo stays near-neutral: the theme's vertex colours carry the hue.
// mask: r = emissive "vein" glow (theme.vein), g = faint secondary glow, b = bulge.
export function biomeTextures(kind, N = 256) {
  const key = 'biome_' + kind + N; if (cache[key]) return cache[key];
  const rnd = seeded(kind.length * 7919 + kind.charCodeAt(0) * 31);
  const H = new Float32Array(N * N), alb = new Uint8ClampedArray(N * N * 4), rough = new Uint8ClampedArray(N * N * 4), mask = new Uint8ClampedArray(N * N * 4);
  const wrapD = (dx) => (dx > N / 2 ? dx - N : dx < -N / 2 ? dx + N : dx);
  const put = (j, r, g, b, h, ro, mr, mg, mb) => { const i = j * 4; H[j] = h; alb[i] = Math.max(0, Math.min(255, r * 255)); alb[i + 1] = Math.max(0, Math.min(255, g * 255)); alb[i + 2] = Math.max(0, Math.min(255, b * 255)); alb[i + 3] = 255; rough[i] = 255; rough[i + 1] = Math.max(0, Math.min(255, ro * 255)); rough[i + 3] = 255; mask[i] = Math.max(0, Math.min(255, mr * 255)); mask[i + 1] = Math.max(0, Math.min(255, mg * 255)); mask[i + 2] = Math.max(0, Math.min(255, mb * 255)); mask[i + 3] = 255; };
  if (kind === 'lymph') {
    // densely packed small lymphocytes: thin pale cytoplasm rim around a big round chromatin-speckled nucleus (jittered grid sites)
    const G = 18, cs = N / G, site = []; for (let i = 0; i < G * G; i++) site.push([(i % G + 0.2 + rnd() * 0.6) * cs, (Math.floor(i / G) + 0.2 + rnd() * 0.6) * cs]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = Math.floor(x / cs), gy = Math.floor(y / cs); let d1 = 1e9, d2 = 1e9, k = 0;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) { const cx = (gx + ox + G) % G, cy = (gy + oy + G) % G, i = cy * G + cx, dx = wrapD(x - site[i][0]), dy = wrapD(y - site[i][1]), d = dx * dx + dy * dy; if (d < d1) { d2 = d1; d1 = d; k = i; } else if (d < d2) d2 = d; }
      d1 = Math.sqrt(d1); d2 = Math.sqrt(d2); const edge = Math.min(1, (d2 - d1) / 2.2), j = y * N + x;
      const nucR = 4.2 + ((k * 2654435761) % 7) * 0.25, nuc = d1 < nucR ? 1 : 0, speck = fbm(x * 3, y * 3, N * 3, N * 3, 0.35, 2);
      const germ = Math.max(0, fbm(x, y, N, N, 0.012, 2) * 2.2 - 0.25); // pale germinal-centre blotches
      let r = 0.96, g = 0.94, b = 0.88; if (nuc) { const c = 0.62 + speck * 0.18; r = c * 0.92; g = c * 0.88; b = c * 1.02; } r *= 0.82 + edge * 0.18; g *= 0.82 + edge * 0.18; b *= 0.82 + edge * 0.18;
      r = r * (1 - germ * 0.2) + germ * 0.2; g = g * (1 - germ * 0.18) + germ * 0.19; b = b * (1 - germ * 0.25) + germ * 0.12;
      put(j, r, g, b, (nuc ? 0.75 : 0.45) * edge + (1 - d1 / 9) * 0.3, 0.35 + (1 - edge) * 0.3, germ * 0.8 * (nuc ? 0.4 : 1), (1 - edge) * 0.4, nuc);
    }
  } else if (kind === 'bone') {
    // compact/trabecular bone: osteons (Haversian systems) = concentric lamellae around a central canal, lacunae dots between rings
    const n = 9, pts = []; for (let i = 0; i < n; i++) pts.push([rnd() * N, rnd() * N, 34 + rnd() * 26]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let best = 1e9, bi = 0; for (let i = 0; i < n; i++) { const dx = wrapD(x - pts[i][0]), dy = wrapD(y - pts[i][1]), d = Math.hypot(dx, dy) / pts[i][2]; if (d < best) { best = d; bi = i; } }
      const p = pts[bi], dx = wrapD(x - p[0]), dy = wrapD(y - p[1]), d = Math.hypot(dx, dy), j = y * N + x, w = fbm(x, y, N, N, 0.05, 2) * 3;
      const inside = best < 1, ring = Math.sin((d + w) * 0.9) > 0.55 ? 1 : 0, canal = d < 4.5 ? 1 : 0;
      const lac = inside && Math.abs(Math.sin((d + w) * 0.9 - 1.6)) < 0.18 && Math.sin(Math.atan2(dy, dx) * 9 + d * 0.3) > 0.82 ? 1 : 0;
      const inter = !inside ? (Math.sin((x + y * 0.3 + w * 4) * 0.55) > 0.6 ? 1 : 0) : 0, n1 = fbm(x + 40, y + 9, N, N, 0.04, 3);
      let c = 0.92 + n1 * 0.08 - ring * 0.1 - inter * 0.08; let r = c, g = c * 0.95, b = c * 0.84;
      if (lac) { r *= 0.55; g *= 0.48; b *= 0.42; } if (canal) { r = 0.55; g = 0.16; b = 0.14; }
      put(j, r, g, b, (inside ? 0.6 + ring * 0.2 : 0.4 + inter * 0.15) - canal * 0.6 - lac * 0.3 + n1 * 0.1, 0.45 + ring * 0.15, canal * 1 + lac * 0.25, ring * 0.25, inside ? 1 - best : 0);
    }
  } else if (kind === 'liver') {
    // hepatic lobules: hexagonal-ish voronoi, cords of hepatocytes radiate to a central vein, portal triads (bile ducts) at the corners
    const n = 7, pts = []; for (let i = 0; i < n; i++) pts.push([rnd() * N, rnd() * N]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let d1 = 1e9, d2 = 1e9, d3 = 1e9, k = 0; for (let i = 0; i < n; i++) { const dx = wrapD(x - pts[i][0]), dy = wrapD(y - pts[i][1]), d = Math.hypot(dx, dy); if (d < d1) { d3 = d2; d2 = d1; d1 = d; k = i; } else if (d < d2) { d3 = d2; d2 = d; } else if (d < d3) d3 = d; }
      const p = pts[k], a = Math.atan2(wrapD(y - p[1]), wrapD(x - p[0])), j = y * N + x, w = fbm(x, y, N, N, 0.06, 2);
      const border = (d2 - d1) < 2.6 ? 1 : 0, triad = (d3 - d1) < 9 && (d2 - d1) < 9 ? 1 : 0, cv = d1 < 6 ? 1 : 0;
      const cord = Math.sin(a * 22 + w * 5 + d1 * 0.05) > 0.35 ? 1 : 0, hep = Math.sin(d1 * 1.1 + a * 3) > 0.7 ? 1 : 0, n1 = fbm(x + 3, y + 77, N, N, 0.08, 2);
      let r = 0.9 + n1 * 0.08, g = 0.82 + n1 * 0.06, b = 0.76; if (!cord) { r *= 0.66; g *= 0.55; b *= 0.55; } if (hep && cord) { r *= 0.9; g *= 0.86; b *= 0.86; }
      if (border) { r *= 0.8; g *= 0.74; b *= 0.72; } if (cv) { r = 0.32; g = 0.12; b = 0.14; }
      if (triad) { r = 0.55; g = 0.72; b = 0.42; }
      put(j, r, g, b, (cord ? 0.6 : 0.35) + (1 - Math.min(1, d1 / 40)) * 0.2 - cv * 0.5 - border * 0.15, 0.4 + (1 - cord) * 0.3, triad * 1, cv * 0.6 + border * 0.2, cord);
    }
  } else if (kind === 'cardiac') {
    // cardiac muscle: wavy branching fibres (horizontal), fine cross-striations, dark stepped intercalated discs, central oval nuclei
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const j = y * N + x, w = fbm(x, y, N, N, 0.018, 3) * 18, fy = y + w, fib = Math.floor(fy / 16), fyl = ((fy % 16) + 16) % 16;
      const gap = fyl < 2 ? 1 : 0, stri = (x + fib * 5) % 4 < 1 ? 1 : 0, discX = ((fib * 97) % 64) + 24 * Math.floor((x + fib * 41) / 64);
      const disc = Math.abs(((x + fib * 41) % 64) - (fib * 13) % 64) < 1.2 ? 1 : 0, nuc = Math.abs(fyl - 9) < 2.2 && Math.abs(((x + fib * 23) % 48) - 24) < 5 ? 1 : 0; void discX;
      const n1 = fbm(x + 9, y + 3, N, N, 0.07, 2);
      let r = 0.94 + n1 * 0.06, g = 0.8, b = 0.8; if (stri) { r *= 0.88; g *= 0.84; b *= 0.85; } if (gap) { r *= 0.55; g *= 0.4; b *= 0.45; } if (disc) { r *= 0.5; g *= 0.36; b *= 0.4; } if (nuc) { r *= 0.62; g *= 0.56; b *= 0.7; }
      put(j, r, g, b, 0.55 - gap * 0.45 - stri * 0.06 + Math.sin(fyl / 16 * Math.PI) * 0.25 - disc * 0.2, 0.35 + gap * 0.3, disc * 1 + gap * 0.15, stri * 0.15, 1 - gap);
    }
  } else { // 'neural'
    const somas = []; for (let i = 0; i < 16; i++) somas.push([rnd() * N, rnd() * N, rnd() * Math.PI * 2]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const j = y * N + x, n1 = fbm(x, y, N, N, 0.05, 3), speck = fbm(x * 2, y * 2, N * 2, N * 2, 0.3, 1);
      const den = Math.max(0, 1 - Math.abs(fbm(x + 200, y + 50, N, N, 0.016, 4)) * 18), den2 = Math.max(0, 1 - Math.abs(fbm(x + 90, y + 400, N, N, 0.03, 3)) * 26);
      let soma = 0, nuc = 0; for (const s of somas) { const dx = wrapD(x - s[0]), dy = wrapD(y - s[1]); const a = Math.atan2(dy, dx) - s[2], d = Math.hypot(dx, dy), rr = 7 + Math.cos(a * 3) * 2.4; if (d < rr) { soma = 1; if (d < 3) nuc = 1; } }
      let r = 0.9 + n1 * 0.06 + speck * 0.05, g = 0.87 + n1 * 0.05, b = 0.94 + n1 * 0.04; const dd = Math.max(den > 0.5 ? 1 : 0, den2 > 0.6 ? 1 : 0);
      if (dd) { r *= 0.78; g *= 0.76; b *= 0.86; } if (soma) { r *= 0.8; g *= 0.74; b *= 0.86; } if (nuc) { r *= 0.62; g *= 0.55; b *= 0.72; }
      put(j, r, g, b, 0.4 + n1 * 0.2 + dd * 0.25 + soma * 0.35 - nuc * 0.1, 0.4 + speck * 0.2, (den > 0.5 ? 1 : 0) * 0.9 + soma * 0.4, den2 > 0.6 ? 0.6 : 0, soma);
    }
  }
  return (cache[key] = { map: toTex(alb, N, true), normalMap: toTex(heightToNormal(H, N, 1.6), N, false), roughnessMap: toTex(rough, N, false), mask: toTex(mask, N, false) });
}
