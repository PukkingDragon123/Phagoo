// RELIEF — PHAGOO's object renderer. Every UI object (canteen, membrane plates, magazine, dog tags, clipboards, map case,
// placards…) is built as a small height field with real materials and lit like a pre-rendered sprite: one warm key light
// from the top-left, a cool sky fill, ambient occlusion in the crevices, cast shadows from raised parts, Blinn speculars
// (tinted on metals), paint chips that bite through to red-oxide primer and bright steel, grime in recesses. Output is a
// crisp canvas at 1 art pixel (CSS-scaled with image-rendering: pixelated), with an optional ink rim and a drop shadow.
//
//   const R = new Relief(w, h);
//   const m = R.rect(2, 2, 40, 20, { r: 3 });            // coverage mask (Uint8Array)
//   R.solid(m, { z: 0, h: 4, bevel: 2, mat: 'olive' });   // raise it, give it a material
//   R.deboss(R.text('PHAGOO', 6, 8, { font: 'Superwide', size: 10 }), 1);
//   R.chips(m, { seed: 3 }); const canvas = R.render({ rim: true, drop: [2, 2] });
// the UI fonts (src/ui/fonts), registered here so canvas text never rasterises with a fallback face (pix.js re-exports this)
const FONT_FILES = { Alagard: new URL('../fonts/Alagard.ttf', import.meta.url), NarrowPixel: new URL('../fonts/NarrowPixel.ttf', import.meta.url), Superwide: new URL('../fonts/Superwide.ttf', import.meta.url), RuneMono: new URL('../fonts/RuneMono.ttf', import.meta.url), PixelSans: new URL('../fonts/PixelSans.ttf', import.meta.url), QuestSquare: new URL('../fonts/QuestSquare.ttf', import.meta.url) };
export const fontsReady = (async () => {
  try { await Promise.all(Object.entries(FONT_FILES).map(async ([fam, u]) => { if ([...document.fonts].some((f) => f.family.replace(/"/g, '') === fam && f.status === 'loaded')) return; const f = new FontFace(fam, `url(${u.href})`); await f.load(); document.fonts.add(f); })); } catch (e) { console.warn('fonts', e); }
})();

// ---------------------------------------------------------------- render scale + type
// Every object is modelled in ART units (1 unit = --px CSS px of layout) but RENDERED at device resolution: render() supersamples
// the fields s× (s = --px × devicePixelRatio) so silhouettes, bevels, speculars and type are native-res, not chunky blocks.
let _ss = 0;
export function renderScale() { if (!_ss) { const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2; _ss = Math.max(1, Math.round(px * (devicePixelRatio || 1))); } return _ss; }
addEventListener('resize', () => { _ss = 0; });
// the ONE UI face is Alagard (16px pixel grid): legacy face names map to an Alagard size that snaps to 16 / 32 / 48 device px
export const UI_FONT = 'Alagard';
const FONT_K = { Superwide: 1.6, RuneMono: 0.75, PixelSans: 1.45, NarrowPixel: 1.05, QuestSquare: 1.05, Alagard: 1 };
export function devSize(size = 12, font = 'RuneMono', s = renderScale()) { return Math.max(16, Math.round((size * (FONT_K[font] ?? 1) * s) / 16) * 16); }
const INKC = '#140a0a';
function drawLabel(g, t, s) {
  const dev = devSize(t.size, t.font, s); g.font = `${dev}px "${UI_FONT}"`; g.textBaseline = 'top'; const ls = (t.ls || 0) * s; if ('letterSpacing' in g) g.letterSpacing = ls + 'px';
  const tw = g.measureText(t.str).width - ls; let X = t.x * s; if (t.align === 'center') X -= tw / 2; else if (t.align === 'right') X -= tw; X = Math.round(X); const Y = Math.round(t.y * s - dev * 0.06), o = Math.max(1, Math.round(s / 2));
  g.save(); g.globalAlpha = t.a ?? 1;
  if (t.mode === 'stamp') { g.fillStyle = 'rgba(255,236,206,0.28)'; g.fillText(t.str, X + o, Y + o); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillText(t.str, X - 1, Y - 1); }
  else if (t.mode === 'paint') { g.fillStyle = 'rgba(10,6,6,0.7)'; g.fillText(t.str, X + o, Y + o); }
  else { g.fillStyle = INKC; for (let dy = -o; dy <= o; dy++) for (let dx = -o; dx <= o; dx++) if (dx || dy) g.fillText(t.str, X + dx, Y + dy); g.fillText(t.str, X + o, Y + o * 2); }
  g.fillStyle = t.col || '#ecdcc0'; g.fillText(t.str, X, Y); g.restore(); if ('letterSpacing' in g) g.letterSpacing = '0px';
}
const sharp = (t, k) => (t - 0.5) * k + 0.5 < 0 ? 0 : (t - 0.5) * k + 0.5 > 1 ? 1 : (t - 0.5) * k + 0.5;

// ---------------------------------------------------------------- colour helpers (floats 0..1)
const HEXC = new Map();
export function col3(c) {
  if (Array.isArray(c)) return c; let v = HEXC.get(c); if (v) return v;
  const n = typeof c === 'number' ? c : parseInt(String(c).replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  v = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; HEXC.set(c, v); return v;
}
export const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export function hash2(x, y, s = 0) { let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
export function vnoise(x, y, s = 0) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf); const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
export const fbm = (x, y, s = 0) => vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 7) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 13) * 0.15;
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// ---------------------------------------------------------------- materials (physically plausible, natural light)
// spec: specular strength · shin: Blinn exponent · metal: 0 dielectric (white spec) → 1 metal (spec tinted by albedo)
// rough: albedo noise amplitude · grain: noise scale · wrap: light wrap for soft / wet tissue · amb: ambient multiplier
export const MATS = {
  // ---- metal (blackened, oiled, hot brass / copper, rust)
  black: { col: '#26292c', spec: 0.55, shin: 30, metal: 0.7, rough: 0.05, grain: 0.7, chip: true },        // blackened (parkerised) steel
  gunmetal: { col: '#3c4247', spec: 0.85, shin: 44, metal: 0.8, rough: 0.05, grain: 0.6, chip: true, oil: 1 }, // oiled gunmetal
  steel: { col: '#a3a9ac', spec: 0.9, shin: 36, metal: 0.85, rough: 0.05, grain: 1.2 },                     // bare / worn steel
  chrome: { col: '#c2c7ca', spec: 1.1, shin: 60, metal: 0.9, rough: 0.03, grain: 1.0 },
  brass: { col: '#b98a34', spec: 1.0, shin: 30, metal: 0.95, rough: 0.07, grain: 0.7 },                     // hot brass
  brassHi: { col: '#d6a64e', spec: 1.1, shin: 40, metal: 0.95, rough: 0.05, grain: 0.7 },
  copper: { col: '#b0603a', spec: 0.95, shin: 30, metal: 0.95, rough: 0.07, grain: 0.7 },
  rust: { col: '#7e4024', spec: 0.06, shin: 8, rough: 0.16, grain: 0.8 },
  oxide: { col: '#7a3024', spec: 0.12, shin: 10, rough: 0.08, grain: 0.5 },                                  // red-oxide primer
  hazard: { col: '#e8ac1c', spec: 0.25, shin: 16, rough: 0.06, grain: 0.4, chip: true },                    // hazard-yellow paint
  olive: { col: '#4e5232', spec: 0.18, shin: 14, rough: 0.07, grain: 0.35, chip: true },                    // military enamel (accents)
  olive2: { col: '#646a3c', spec: 0.18, shin: 14, rough: 0.07, grain: 0.35, chip: true },
  teal: { col: '#3f6b66', spec: 0.22, shin: 16, rough: 0.06, grain: 0.35, chip: true },
  yellow: { col: '#e8ac1c', spec: 0.25, shin: 16, rough: 0.06, grain: 0.4, chip: true },
  orange: { col: '#d65a24', spec: 0.22, shin: 16, rough: 0.06, grain: 0.4, chip: true },
  // ---- the body (wet, fibrous, living)
  flesh: { col: '#a3283a', spec: 0.95, shin: 42, rough: 0.07, grain: 0.5, wrap: 0.45, fibre: 'x', wet: 1, sss: '#5a0a14' },   // wet crimson muscle
  maroon: { col: '#5a121c', spec: 0.8, shin: 36, rough: 0.06, grain: 0.5, wrap: 0.35, wet: 1, sss: '#2a0408' },               // deep arterial maroon
  vein: { col: '#4a1a3a', spec: 0.9, shin: 40, rough: 0.05, grain: 0.6, wrap: 0.3, wet: 1, fibre: 'x' },                       // vessel cable, bruise-violet
  sinew: { col: '#d09486', spec: 0.75, shin: 34, rough: 0.05, grain: 0.6, wrap: 0.3, fibre: 'x', wet: 0.6 },                   // tendon / sinew strap
  sinewY: { col: '#d09486', spec: 0.75, shin: 34, rough: 0.05, grain: 0.6, wrap: 0.3, fibre: 'y', wet: 0.6 },
  bone: { col: '#ddcfae', spec: 0.32, shin: 18, rough: 0.05, grain: 1.1, pores: 1 },                                          // bone ivory
  cartilage: { col: '#cdb47e', spec: 0.6, shin: 28, rough: 0.05, grain: 0.8, wrap: 0.25 },                                    // yellowed cartilage
  fat: { col: '#dc9c3c', spec: 0.7, shin: 30, rough: 0.06, grain: 0.9, wrap: 0.35, wet: 0.6 },
  bile: { col: '#6e8a24', spec: 0.6, shin: 30, rough: 0.05, grain: 0.7, wrap: 0.3, wet: 0.5 },
  bruise: { col: '#4a2c48', spec: 0.4, shin: 20, rough: 0.06, grain: 0.6, wrap: 0.3 },
  hide: { col: '#4a2018', spec: 0.32, shin: 14, rough: 0.08, grain: 1.6 },                                                    // cured hide / leather
  leather: { col: '#5a2e1c', spec: 0.32, shin: 12, rough: 0.09, grain: 1.6 },
  ivory: { col: '#ddcfae', spec: 0.6, shin: 40, rough: 0.04, grain: 0.6, wrap: 0.2 },
  tissue: { col: '#b03a3c', spec: 0.75, shin: 34, rough: 0.1, grain: 0.5, wrap: 0.4, wet: 1 },
  // ---- misc
  canvas: { col: '#4a4a30', spec: 0.04, shin: 6, rough: 0.05, weave: 1 },
  khaki: { col: '#7a7048', spec: 0.04, shin: 6, rough: 0.05, weave: 1 },
  paper: { col: '#d4c8a8', spec: 0.03, shin: 4, rough: 0.035, grain: 1.4, amb: 1.04 },
  board: { col: '#5a3a22', spec: 0.1, shin: 8, rough: 0.06, grain: 0.25 },
  felt: { col: '#2a1416', spec: 0.0, shin: 2, rough: 0.08, grain: 2.0 },
  rubber: { col: '#222426', spec: 0.22, shin: 10, rough: 0.04, grain: 1.0 },
  bakelite: { col: '#4a1e14', spec: 0.55, shin: 36, rough: 0.04, grain: 0.5 },
  glassIn: { col: '#1a1416', spec: 0.1, shin: 10, rough: 0.0 },                                // what sits behind clear glass
  liquid: { col: '#e0505a', spec: 0.35, shin: 40, rough: 0.0, wrap: 0.5 },
  ink: { col: '#1a1210', spec: 0.05, shin: 6, rough: 0.0 },
};

// ---------------------------------------------------------------- the renderer
let SCR = null; // shared scratch canvas for masks / text
function scratch(w, h) { if (!SCR) SCR = document.createElement('canvas'); if (SCR.width < w) SCR.width = w; if (SCR.height < h) SCR.height = h; const g = SCR.getContext('2d', { willReadFrequently: true }); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); return g; }

export class Relief {
  constructor(w, h, o = {}) {
    this.w = w = Math.max(1, Math.round(w)); this.h = h = Math.max(1, Math.round(h)); const N = w * h;
    this.H = new Float32Array(N); this.A = new Float32Array(N * 3); this.C = new Uint8Array(N); this.M = new Uint8Array(N);
    this.E = new Float32Array(N * 3); this.G = new Float32Array(N); this.GH = new Float32Array(N); this.mats = [MATS.olive]; this.mid = new Map();
    this.seed = o.seed ?? 1; this.light = o.light || [-0.52, -0.72, 0.78]; this.overlay = [];
  }
  matIndex(m) { const d = typeof m === 'string' ? MATS[m] || MATS.olive : m; let i = this.mid.get(d); if (i == null) { i = this.mats.length; this.mats.push(d); this.mid.set(d, i); } return i; }
  // ------------------------------------------------------------ masks
  /** coverage from a canvas drawing callback (fill with any colour; alpha > 50% counts) */
  draw(fn) {
    const { w, h } = this, g = scratch(w, h); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; fn(g); const d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0; return m;
  }
  /** rectangle mask with rounded (r) or chamfered (cham / chamTL…) corners */
  rect(x, y, w, h, o = {}) {
    const m = new Uint8Array(this.w * this.h), r = o.r || 0, c = o.cham || 0, tl = o.chamTL ?? c, tr = o.chamTR ?? c, bl = o.chamBL ?? c, br = o.chamBR ?? c;
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= this.w || Y >= this.h) continue;
      const ri = w - 1 - i, bj = h - 1 - j;
      if (i + j < tl || ri + j < tr || i + bj < bl || ri + bj < br) continue;
      if (r) { const cx = i < r ? r - i - 0.5 : ri < r ? r - ri - 0.5 : 0, cy = j < r ? r - j - 0.5 : bj < r ? r - bj - 0.5 : 0; if (cx * cx + cy * cy > r * r) continue; }
      m[Y * this.w + X] = 1;
    }
    return m;
  }
  ellipse(cx, cy, rx, ry = rx) { const m = new Uint8Array(this.w * this.h); for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) { if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue; const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry; if (dx * dx + dy * dy <= 1) m[y * this.w + x] = 1; } return m; }
  poly(pts) { return this.draw((g) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }); }
  line(x0, y0, x1, y1, wd = 1) { return this.draw((g) => { g.lineWidth = wd; g.lineCap = 'square'; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }); }
  /** text glyph mask (crisp: rendered at the font's pixel size, alpha thresholded). align: left | center | right; returns mask (+ .box) */
  text(str, x, y, o = {}) {
    const ss = renderScale(), size = devSize(o.size || 12, o.font || 'RuneMono', ss) / ss, { w, h } = this, g = scratch(w, h);
    g.font = `${size}px "${UI_FONT}"`; g.textBaseline = 'top'; if ('letterSpacing' in g) g.letterSpacing = (o.ls || 0) + 'px';
    const tw = g.measureText(str).width, X = Math.round(o.align === 'center' ? x - tw / 2 : o.align === 'right' ? x - tw : x);
    g.fillStyle = '#fff'; g.fillText(str, X, Math.round(y)); if ('letterSpacing' in g) g.letterSpacing = '0px';
    const d = g.getImageData(0, 0, w, h).data, m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 110 ? 1 : 0;
    m.box = { x: X, w: Math.ceil(tw) }; return m;
  }
  static measure(str, font = 'RuneMono', size = 12, ls = 0) { const ss = renderScale(), g = scratch(4, 4); g.font = `${devSize(size, font, ss) / ss}px "${UI_FONT}"`; if ('letterSpacing' in g) g.letterSpacing = ls + 'px'; const v = g.measureText(str).width; if ('letterSpacing' in g) g.letterSpacing = '0px'; return Math.ceil(v); }
  /** crisp type: recorded now, drawn at device resolution on top of the lit object. mode: ink (outlined) | paint | stamp */
  label(str, x, y, o = {}) { this.overlay.push({ str: String(str), x, y, font: o.font, size: o.size, ls: o.ls, align: o.align, col: o.col, mode: o.mode || 'ink', a: o.a }); return this.text(str, x, y, o); }
  /** supersample s×: coverage bilinear+threshold (smooth silhouettes), height smooth-bilinear ×s (slopes keep their angle),
   *  albedo / emissive sharp-bilinear (crisp, never blurred), material nearest */
  hires(s) {
    const { w, h, H, A, C, M, E, G, GH } = this, W = w * s, HH = h * s, R = new Relief(W, HH, { seed: this.seed, light: this.light }); R.mats = this.mats; R.mid = this.mid; R.overlay = this.overlay;
    const xs = new Int32Array(W * 2), xt = new Float32Array(W), xk = new Float32Array(W);
    for (let X = 0; X < W; X++) { const fx = (X + 0.5) / s - 0.5, x0 = Math.max(0, Math.floor(fx)); xs[X * 2] = x0; xs[X * 2 + 1] = Math.min(w - 1, x0 + 1); xt[X] = Math.min(1, Math.max(0, fx - x0)); xk[X] = sharp(xt[X], s); }
    for (let Y = 0; Y < HH; Y++) {
      const fy = (Y + 0.5) / s - 0.5, y0 = Math.max(0, Math.floor(fy)), y1 = Math.min(h - 1, y0 + 1), ty = Math.min(1, Math.max(0, fy - y0)), ky = sharp(ty, s);
      for (let X = 0; X < W; X++) {
        const x0 = xs[X * 2], x1 = xs[X * 2 + 1], tx = xt[X], kx = xk[X], a = y0 * w + x0, b = y0 * w + x1, c = y1 * w + x0, d = y1 * w + x1;
        const ca = C[a] * (1 - tx) * (1 - ty), cb = C[b] * tx * (1 - ty), cc = C[c] * (1 - tx) * ty, cd = C[d] * tx * ty, cs = ca + cb + cc + cd, o = Y * W + X;
        const ga = (1 - tx) * (1 - ty), gb = tx * (1 - ty), gc = (1 - tx) * ty, gd = tx * ty;
        R.G[o] = G[a] * ga + G[b] * gb + G[c] * gc + G[d] * gd; R.GH[o] = (GH[a] * ga + GH[b] * gb + GH[c] * gc + GH[d] * gd) * s;
        if (cs < 0.5) continue; R.C[o] = 1;
        R.H[o] = ((H[a] * ca + H[b] * cb + H[c] * cc + H[d] * cd) / cs) * s;
        let va = C[a] * (1 - kx) * (1 - ky), vb = C[b] * kx * (1 - ky), vc = C[c] * (1 - kx) * ky, vd = C[d] * kx * ky, vs = va + vb + vc + vd;
        if (vs < 1e-4) { va = ca; vb = cb; vc = cc; vd = cd; vs = cs; }
        for (let k = 0; k < 3; k++) { R.A[o * 3 + k] = (A[a * 3 + k] * va + A[b * 3 + k] * vb + A[c * 3 + k] * vc + A[d * 3 + k] * vd) / vs; R.E[o * 3 + k] = (E[a * 3 + k] * va + E[b * 3 + k] * vb + E[c * 3 + k] * vc + E[d * 3 + k] * vd) / vs; }
        R.M[o] = M[va >= vb && va >= vc && va >= vd ? a : vb >= vc && vb >= vd ? b : vc >= vd ? c : d];
      }
    }
    return R;
  }
  and(a, b) { const m = new Uint8Array(a.length); for (let i = 0; i < m.length; i++) m[i] = a[i] & b[i]; return m; }
  or(a, b) { const m = new Uint8Array(a.length); for (let i = 0; i < m.length; i++) m[i] = a[i] | b[i]; return m; }
  sub(a, b) { const m = new Uint8Array(a.length); for (let i = 0; i < m.length; i++) m[i] = a[i] & !b[i]; return m; }
  /** grow (n>0) or shrink (n<0) a mask by n px (4-neighbour) */
  grow(a, n = 1) { let m = a; const { w, h } = this; for (let k = 0; k < Math.abs(n); k++) { const o = new Uint8Array(m.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; const nb = (x > 0 && m[i - 1]) + (x < w - 1 && m[i + 1]) + (y > 0 && m[i - w]) + (y < h - 1 && m[i + w]); o[i] = n > 0 ? (m[i] || nb ? 1 : 0) : m[i] && nb === 4 ? 1 : 0; } m = o; } return m; }
  /** distance to the mask edge (inside), chamfer metric */
  dist(m) {
    const { w, h } = this, D = new Float32Array(w * h), BIG = 1e4;
    for (let i = 0; i < D.length; i++) D[i] = m[i] ? BIG : 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; v = Math.min(v, x > 0 ? D[i - 1] + 1 : 1, y > 0 ? D[i - w] + 1 : 1, x > 0 && y > 0 ? D[i - w - 1] + 1.414 : 1.414, x < w - 1 && y > 0 ? D[i - w + 1] + 1.414 : 1.414); D[i] = v; }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (!D[i]) continue; let v = D[i]; v = Math.min(v, x < w - 1 ? D[i + 1] + 1 : 1, y < h - 1 ? D[i + w] + 1 : 1, x < w - 1 && y < h - 1 ? D[i + w + 1] + 1.414 : 1.414, x > 0 && y < h - 1 ? D[i + w - 1] + 1.414 : 1.414); D[i] = v; }
    return D;
  }
  bbox(m) { const { w, h } = this; let x0 = w, y0 = h, x1 = -1, y1 = -1; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (m[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }; }
  // ------------------------------------------------------------ building
  /** raise a shape. o: z (base height), h (relief height), bevel (px), profile: round|lin|flat|cylX|cylY|dome|pillow,
   *  mat (name/def), col (hex | fn(x,y,i) → [r,g,b] | hex), op: set|max|add, tint (multiplier [r,g,b]) */
  solid(m, o = {}) {
    const { w } = this, z = o.z || 0, hh = o.h ?? 3, bev = o.bevel ?? 2, prof = o.profile || 'round', mi = this.matIndex(o.mat || 'olive'), M = this.mats[mi];
    const D = prof === 'cylX' || prof === 'cylY' || prof === 'dome' ? null : this.dist(m), bb = prof === 'cylX' || prof === 'cylY' || prof === 'dome' ? this.bbox(m) : null;
    const base = col3(o.col || M.col), fn = typeof o.col === 'function' ? o.col : null, seed = (o.seed ?? this.seed) * 13 + mi, op = o.op || 'set';
    for (let i = 0; i < m.length; i++) {
      if (!m[i]) continue; const x = i % w, y = (i / w) | 0; let p;
      if (prof === 'flat') p = 1;
      else if (prof === 'lin') p = clamp(D[i] / Math.max(0.5, bev));
      else if (prof === 'cylX') { const t = ((y + 0.5 - bb.y) / bb.h) * 2 - 1; p = Math.sqrt(Math.max(0, 1 - t * t)); }
      else if (prof === 'cylY') { const t = ((x + 0.5 - bb.x) / bb.w) * 2 - 1; p = Math.sqrt(Math.max(0, 1 - t * t)); }
      else if (prof === 'dome') { const tx = ((x + 0.5 - bb.x) / bb.w) * 2 - 1, ty = ((y + 0.5 - bb.y) / bb.h) * 2 - 1; p = Math.sqrt(Math.max(0, 1 - tx * tx - ty * ty)); }
      else if (prof === 'pillow') { const e = clamp(D[i] / Math.max(0.5, bev)); p = Math.sqrt(1 - (1 - e) * (1 - e)) * (0.85 + 0.15 * clamp(D[i] / (bev * 4))); }
      else { const e = clamp(D[i] / Math.max(0.5, bev)); p = Math.sqrt(1 - (1 - e) * (1 - e)); }
      const ht = z + hh * p;
      if (op === 'max') { if (ht < this.H[i] && this.C[i]) continue; this.H[i] = ht; } else if (op === 'add') this.H[i] += hh * p; else this.H[i] = ht;
      this.C[i] = 1; this.M[i] = mi; this.G[i] = 0;
      let c = fn ? fn(x, y, i) : base; if (typeof c === 'string' || typeof c === 'number') c = col3(c);
      const n = M.rough ? (fbm(x * (M.grain || 0.5), y * (M.grain || 0.5), seed) - 0.5) * 2 * M.rough : 0;
      let r = c[0] + n, gg = c[1] + n, b = c[2] + n;
      if (M.weave) { const wv = ((x + (y >> 1)) & 1) ? 0.045 : -0.03, rib = (y % 3 === 0) ? -0.04 : 0; r += wv + rib; gg += wv + rib; b += wv * 0.7 + rib; this.H[i] += (((x + y) & 1) ? 0.12 : 0) + (y % 3 === 0 ? -0.1 : 0); }
      if (M.fibre) { // muscle / tendon striations: long fibres along the axis, fine cross-banding, a little height
        const fx = M.fibre === 'x', u = fx ? x : y, v = fx ? y : x, f = vnoise(u * 0.09, v * 0.9, seed + 3), f2 = vnoise(u * 0.25, v * 1.7, seed + 8), str = (f - 0.5) * 0.16 + (f2 - 0.5) * 0.08;
        r += str; gg += str * 0.8; b += str * 0.8; this.H[i] += (f - 0.5) * 0.5 + (f2 - 0.5) * 0.2;
      }
      if (M.pores && hash2(x, y, seed + 17) < 0.05) { r *= 0.86; gg *= 0.82; b *= 0.78; this.H[i] -= 0.35; }
      if (o.tint) { r *= o.tint[0]; gg *= o.tint[1]; b *= o.tint[2]; }
      this.A[i * 3] = r; this.A[i * 3 + 1] = gg; this.A[i * 3 + 2] = b; this.E[i * 3] = this.E[i * 3 + 1] = this.E[i * 3 + 2] = 0;
    }
    return m;
  }
  /** colour only (stencil paint / ink / decals). col: hex | fn; a: opacity; mat: optional material swap (paint is matte) */
  paint(m, col, o = {}) {
    const { w } = this, a = o.a ?? 1, fn = typeof col === 'function' ? col : null, c0 = fn ? null : col3(col), mi = o.mat ? this.matIndex(o.mat) : -1, seed = o.seed ?? this.seed;
    for (let i = 0; i < m.length; i++) {
      if (!m[i] || (!this.C[i] && !o.force)) continue; const x = i % w, y = (i / w) | 0;
      if (o.wear && fbm(x * 0.7, y * 0.7, seed + 91) < o.wear) continue; // worn stencil: patchy
      let c = fn ? fn(x, y, i) : c0; if (!c) continue; if (typeof c === 'string' || typeof c === 'number') c = col3(c);
      const k = o.speck ? a * (hash2(x, y, seed) < o.speck ? 0.35 : 1) : a;
      this.A[i * 3] += (c[0] - this.A[i * 3]) * k; this.A[i * 3 + 1] += (c[1] - this.A[i * 3 + 1]) * k; this.A[i * 3 + 2] += (c[2] - this.A[i * 3 + 2]) * k;
      if (mi >= 0) this.M[i] = mi; if (o.force) this.C[i] = 1;
    }
  }
  /** sink a shape into the surface (stamped / engraved). bevel: 0 = sharp walls; col: optional recess colour (grime) */
  deboss(m, depth = 1, o = {}) { const D = this.dist(m), bev = o.bevel ?? 0.8, c = o.col ? col3(o.col) : null, k = o.a ?? 0.6; for (let i = 0; i < m.length; i++) { if (!m[i] || !this.C[i]) continue; this.H[i] -= depth * clamp(D[i] / Math.max(0.3, bev)); if (c) { this.A[i * 3] += (c[0] - this.A[i * 3]) * k; this.A[i * 3 + 1] += (c[1] - this.A[i * 3 + 1]) * k; this.A[i * 3 + 2] += (c[2] - this.A[i * 3 + 2]) * k; } } }
  emboss(m, height = 1, o = {}) { const D = this.dist(m), bev = o.bevel ?? 0.8; for (let i = 0; i < m.length; i++) if (m[i] && this.C[i]) this.H[i] += height * clamp(D[i] / Math.max(0.3, bev)); if (o.col) this.paint(m, o.col, { a: o.a ?? 1 }); }
  /** glowing / self-lit colour (liquids, lamps, hot metal) */
  emit(m, col, k = 1) { const c = col3(col); for (let i = 0; i < m.length; i++) if (m[i]) { this.E[i * 3] += c[0] * k; this.E[i * 3 + 1] += c[1] * k; this.E[i * 3 + 2] += c[2] * k; } }
  /** clear glass over what is already there: o.h (bulge height), profile (cylY default), tint, k (strength 0..1) */
  glass(m, o = {}) { const bb = this.bbox(m), prof = o.profile || 'cylY', hh = o.h ?? 4, k = o.k ?? 1, tint = o.tint ? col3(o.tint) : null; for (let i = 0; i < m.length; i++) { if (!m[i]) continue; const x = i % this.w, y = (i / this.w) | 0; let p; if (prof === 'cylX') { const t = ((y + 0.5 - bb.y) / bb.h) * 2 - 1; p = Math.sqrt(Math.max(0, 1 - t * t)); } else if (prof === 'dome') { const tx = ((x + 0.5 - bb.x) / bb.w) * 2 - 1, ty = ((y + 0.5 - bb.y) / bb.h) * 2 - 1; p = Math.sqrt(Math.max(0, 1 - tx * tx - ty * ty)); } else { const t = ((x + 0.5 - bb.x) / bb.w) * 2 - 1; p = Math.sqrt(Math.max(0, 1 - t * t)); } this.G[i] = k; this.GH[i] = hh * p; if (!this.C[i]) { this.C[i] = 1; this.M[i] = this.matIndex('glassIn'); const c = col3(MATS.glassIn.col); this.A[i * 3] = c[0]; this.A[i * 3 + 1] = c[1]; this.A[i * 3 + 2] = c[2]; this.H[i] = o.z ?? 0; } if (tint) { this.A[i * 3] = this.A[i * 3] * (1 - 0.25 * k) + tint[0] * 0.25 * k; this.A[i * 3 + 1] = this.A[i * 3 + 1] * (1 - 0.25 * k) + tint[1] * 0.25 * k; this.A[i * 3 + 2] = this.A[i * 3 + 2] * (1 - 0.25 * k) + tint[2] * 0.25 * k; } } }
  /** paint chips & edge wear: bites through to primer (red oxide) and, at the centre of bigger chips, bright metal */
  chips(m, o = {}) {
    const { w } = this, D = this.dist(m), seed = o.seed ?? this.seed, amt = o.amt ?? 1, edge = o.edge ?? 2.2, pr = col3(o.primer || MATS.oxide.col), mt = col3(o.metal || '#9aa0a2'), sm = this.matIndex(o.metalMat || 'steel'), scale = o.scale ?? 0.32;
    for (let i = 0; i < m.length; i++) {
      if (!m[i] || !this.C[i]) continue; const x = i % w, y = (i / w) | 0, e = D[i];
      const n = fbm(x * scale, y * scale, seed + 5), edgeK = e < edge ? (1 - e / edge) * 0.32 : 0, th = 0.86 - edgeK * amt - (o.base ?? 0) * amt;
      if (n > th + (1 - amt) * 0.2) {
        const deep = n > th + 0.06; const c = deep ? mt : pr; this.A[i * 3] = c[0]; this.A[i * 3 + 1] = c[1]; this.A[i * 3 + 2] = c[2]; this.H[i] -= 0.35; if (deep) this.M[i] = sm;
      } else if (e < 1.2 && hash2(x, y, seed + 9) < 0.28 * amt) { // worn edge: paint rubbed thin, lighter
        this.A[i * 3] = Math.min(1, this.A[i * 3] * 1.18 + 0.03); this.A[i * 3 + 1] = Math.min(1, this.A[i * 3 + 1] * 1.18 + 0.03); this.A[i * 3 + 2] = Math.min(1, this.A[i * 3 + 2] * 1.15 + 0.02);
      }
    }
  }
  /** rust blooms: orange-brown patches that collect low (crevices, bottom edges) */
  rust(m, o = {}) { const { w } = this, D = this.dist(m), s = o.seed ?? this.seed, k = o.k ?? 1, a = col3('#8a4220'), b = col3('#5a2a14'); for (let i = 0; i < m.length; i++) { if (!m[i] || !this.C[i]) continue; const x = i % w, y = (i / w) | 0, n = fbm(x * 0.22, y * 0.22, s + 51), e = D[i] < 3 ? 0.1 : -0.06; if (n + e > 0.88 - 0.08 * k) { const c = n > 0.9 ? b : a, t = 0.75; this.A[i * 3] += (c[0] - this.A[i * 3]) * t; this.A[i * 3 + 1] += (c[1] - this.A[i * 3 + 1]) * t; this.A[i * 3 + 2] += (c[2] - this.A[i * 3 + 2]) * t; this.H[i] += 0.15; } } }
  /** thin scratches (lighter, slightly sunk) and grime streaks (darker, downward) */
  scratches(m, n = 6, o = {}) { const { w } = this, bb = this.bbox(m), s = o.seed ?? this.seed, c = col3(o.col || '#c8c8bc'); for (let k = 0; k < n; k++) { let x = bb.x + hash2(k, 1, s) * bb.w, y = bb.y + hash2(k, 2, s) * bb.h; const a = hash2(k, 3, s) * Math.PI, L = 3 + hash2(k, 4, s) * (o.len ?? 9); for (let t = 0; t < L; t++) { const X = Math.round(x + Math.cos(a) * t), Y = Math.round(y + Math.sin(a) * t * 0.5); const i = Y * w + X; if (X < 0 || Y < 0 || X >= w || Y >= this.h || !m[i]) continue; this.A[i * 3] += (c[0] - this.A[i * 3]) * 0.35; this.A[i * 3 + 1] += (c[1] - this.A[i * 3 + 1]) * 0.35; this.A[i * 3 + 2] += (c[2] - this.A[i * 3 + 2]) * 0.35; this.H[i] -= 0.15; } } }
  grime(m, o = {}) { const { w } = this, s = o.seed ?? this.seed, c = col3(o.col || '#2a2016'), k = o.k ?? 0.35; for (let i = 0; i < m.length; i++) { if (!m[i] || !this.C[i]) continue; const x = i % w, y = (i / w) | 0; const n = fbm(x * 0.25, y * 0.12 - x * 0.02, s + 33), v = clamp((n - 0.5) * 3) * k * (o.bottom ? clamp((y - (o.y0 ?? 0)) / (o.span ?? 20)) : 1); if (v > 0) { this.A[i * 3] += (c[0] - this.A[i * 3]) * v; this.A[i * 3 + 1] += (c[1] - this.A[i * 3 + 1]) * v; this.A[i * 3 + 2] += (c[2] - this.A[i * 3 + 2]) * v; } } }
  /** stitched seam along a mask's edge (inset px), dashed light thread with a dark hole each side */
  stitch(m, inset = 2, o = {}) { const D = this.dist(m), { w } = this, c = col3(o.col || '#b8b08a'), per = o.per ?? 3; for (let i = 0; i < m.length; i++) { if (!m[i]) continue; const x = i % w, y = (i / w) | 0; if (Math.abs(D[i] - inset - 0.5) < 0.5) { const on = (x + y) % per !== 0; if (on) { this.A[i * 3] = c[0]; this.A[i * 3 + 1] = c[1]; this.A[i * 3 + 2] = c[2]; this.H[i] += 0.3; } else { this.A[i * 3] *= 0.6; this.A[i * 3 + 1] *= 0.6; this.A[i * 3 + 2] *= 0.6; this.H[i] -= 0.25; } } } }
  // ------------------------------------------------------------ hardware
  rivet(x, y, r = 1.6, o = {}) { const m = this.ellipse(x, y, r, r); this.solid(m, { z: o.z ?? this.at(x, y), h: o.h ?? r * 0.9, profile: 'dome', mat: o.mat || 'steel', col: o.col }); return m; }
  screw(x, y, r = 2, o = {}) { const m = this.rivet(x, y, r, o), a = o.a ?? hash2(x | 0, y | 0, 77) * Math.PI; const sl = this.draw((g) => { g.lineWidth = 1; g.beginPath(); g.moveTo(x - Math.cos(a) * r * 0.9, y - Math.sin(a) * r * 0.9); g.lineTo(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.9); g.stroke(); }); this.deboss(this.and(sl, m), 0.7, { col: '#1a1612', a: 0.5 }); return m; }
  at(x, y) { x = Math.round(x); y = Math.round(y); return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.H[y * this.w + x] : 0; }
  // ------------------------------------------------------------ state
  snapshot() { return { H: this.H.slice(), A: this.A.slice(), C: this.C.slice(), M: this.M.slice(), E: this.E.slice(), G: this.G.slice(), GH: this.GH.slice() }; }
  restore(s) { this.H.set(s.H); this.A.set(s.A); this.C.set(s.C); this.M.set(s.M); this.E.set(s.E); this.G.set(s.G); this.GH.set(s.GH); }
  // ------------------------------------------------------------ lighting
  /** → canvas. o: rim (ink outline colour | true), drop ([dx,dy] cast shadow on what is behind), dropA, shadowLen,
   *  quant (levels per channel, default 48), dither (0..1), into (existing canvas to reuse), ao (strength) */
  render(o = {}) {
    const SS = this._hi ? 1 : o.ss ?? renderScale();
    if (SS > 1) { const R2 = this.hires(SS); R2._hi = true; const c = R2.render({ ...o, hs: SS, drop: o.drop && [o.drop[0] * SS, o.drop[1] * SS] }); c.artW = this.w; c.artH = this.h; c.ss = SS; return c; }
    const hs = o.hs || 1;
    const { w, h, H, A, C, M, E, G, GH } = this, N = w * h, L = this.light, ll = Math.hypot(L[0], L[1], L[2]), lx = L[0] / ll, ly = L[1] / ll, lz = L[2] / ll;
    const hx = lx, hy = ly, hz = lz + 1, hl = Math.hypot(hx, hy, hz), Hx = hx / hl, Hy = hy / hl, Hz = hz / hl;
    // ambient occlusion: blurred height (box r=2, two passes) minus height
    const B = new Float32Array(N), T = new Float32Array(N), r = 2 * hs;
    for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x <= r; x++) s += H[y * w + Math.min(w - 1, Math.max(0, x))]; for (let x = 0; x < w; x++) { T[y * w + x] = s / (2 * r + 1); s += H[y * w + Math.min(w - 1, x + r + 1)] - H[y * w + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += T[Math.min(h - 1, Math.max(0, y)) * w + x]; for (let y = 0; y < h; y++) { B[y * w + x] = s / (2 * r + 1); s += T[Math.min(h - 1, y + r + 1) * w + x] - T[Math.max(0, y - r) * w + x]; } }
    const lxy = Math.hypot(lx, ly), sx = lx / lxy, sy = ly / lxy, rise = lz / lxy, SL = (o.shadowLen ?? 14) * hs, aoK = (o.ao ?? 0.22) / hs, q = hs > 1 ? 255 : o.quant ?? 40, dith = hs > 1 ? 0 : o.dither ?? 0.5, ED = 1.2 * hs, TS = Math.max(1, hs >> 1);
    const c = o.into || document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data;
    for (let i = 0; i < N; i++) {
      if (!C[i]) continue; const x = i % w, y = (i / w) | 0, Mt = this.mats[M[i]] || MATS.olive, hc = H[i];
      const hl_ = x > 0 && C[i - 1] ? H[i - 1] : hc - ED, hr = x < w - 1 && C[i + 1] ? H[i + 1] : hc - ED, hu = y > 0 && C[i - w] ? H[i - w] : hc - ED, hd = y < h - 1 && C[i + w] ? H[i + w] : hc - ED;
      let nx = -(hr - hl_) * 0.5, ny = -(hd - hu) * 0.5, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      // cast shadow: march toward the light
      let sh = 1; for (let t = TS; t <= SL; t += TS) { const X = Math.round(x + sx * t), Y = Math.round(y + sy * t); if (X < 0 || Y < 0 || X >= w || Y >= h) break; const k = Y * w + X; if (C[k] && H[k] > hc + t * rise + 0.25 * hs) { sh = Math.max(0.42, 1 - ((H[k] - hc - t * rise) * 0.35) / hs); if (sh < 0.5) break; } }
      const wrap = Mt.wrap || 0, nd = nx * lx + ny * ly + nz * lz, diff = Math.max(0, (nd + wrap) / (1 + wrap));
      const occ = clamp((B[i] - hc) * aoK, 0, 0.55), sky = 0.3 + 0.14 * (-ny * 0.5 + 0.5) + 0.06 * nz;
      const amb = sky * (Mt.amb || 1) * (1 - occ), kd = 0.78 * sh;
      let spK = Mt.spec || 0, shin = Mt.shin || 10;
      if (Mt.wet) { const wn = vnoise((x * 0.35) / hs, (y * 0.35) / hs, 5); spK *= 0.55 + wn * 0.9 * Mt.wet; if (hash2((x / hs) | 0, (y / hs) | 0, 41) < 0.012 * Mt.wet && ((x % hs) + (y % hs)) < hs) spK += 1.4; } // wet film: patchy gloss + droplets
      if (Mt.oil) { const on = vnoise((x * 0.2) / hs, (y * 0.5) / hs, 9); spK *= 0.7 + on * 0.8; }                                                   // oiled: streaky sheen
      const sp = Math.pow(Math.max(0, nx * Hx + ny * Hy + nz * Hz), shin) * spK * (sh > 0.8 ? 1 : 0.15);
      const gr_ = hs > 1 ? 1 + (hash2(x, y, 77) - 0.5) * (Mt.rough || 0.04) * 1.6 : 1, ar = A[i * 3] * gr_, ag = A[i * 3 + 1] * gr_, ab = A[i * 3 + 2] * gr_, met = Mt.metal || 0;
      let R, Gc, Bc;
      if (Mt.unlit) { const f = 0.62 + 0.38 * sh; R = ar * f; Gc = ag * f; Bc = ab * f; } // pre-shaded pixel art (icons): keep its colours
      else {
        const dm = 1 - met * 0.45; // metals: weaker diffuse, tinted spec
        // warm key (slightly yellow), cool fill
        R = ar * (amb * 0.92 + diff * kd * 1.06 * dm); Gc = ag * (amb * 0.96 + diff * kd * 1.0 * dm); Bc = ab * (amb * 1.08 + diff * kd * 0.9 * dm);
        const scR = 1 - met + met * ar * 1.25, scG = 1 - met + met * ag * 1.25, scB = 1 - met + met * ab * 1.25;
        R += sp * scR; Gc += sp * scG; Bc += sp * scB;
      }
      // grime: crevices pick up a warm dark tint
      if (occ > 0.12) { const gk = (occ - 0.12) * 0.6; R -= gk * 0.10; Gc -= gk * 0.12; Bc -= gk * 0.14; }
      if (Mt.sss) { const sc = col3(Mt.sss), back = 0.35 * (1 - diff); R += sc[0] * back; Gc += sc[1] * back; Bc += sc[2] * back; } // light scattered through living tissue
      R += E[i * 3]; Gc += E[i * 3 + 1]; Bc += E[i * 3 + 2];
      // glass: fresnel darkening on the rim, a broad key reflection, a thin far-edge line, sharp glint
      const gk = G[i];
      if (gk > 0) {
        const gh = GH[i], gl = x > 0 && G[i - 1] ? GH[i - 1] : gh - 2 * hs, gr = x < w - 1 && G[i + 1] ? GH[i + 1] : gh - 2 * hs, gu = y > 0 && G[i - w] ? GH[i - w] : gh - 2 * hs, gd = y < h - 1 && G[i + w] ? GH[i + w] : gh - 2 * hs;
        let gx = -(gr - gl) * 0.5, gy = -(gd - gu) * 0.5; const gn = Math.hypot(gx, gy, 1); gx /= gn; gy /= gn; const gz = 1 / gn;
        const fr = Math.pow(1 - gz, 2.2) * 0.9 * gk;
        R = R * (1 - fr * 0.5) + fr * 0.08; Gc = Gc * (1 - fr * 0.5) + fr * 0.1; Bc = Bc * (1 - fr * 0.5) + fr * 0.12;
        const band = gx < -0.08 && gx > -0.78 ? (1 - Math.abs(gx + 0.38) / 0.32) : 0; const bk = Math.max(0, band) * 0.62 * gk * (0.6 + 0.4 * (-gy * 0.5 + 0.5));
        R += bk; Gc += bk; Bc += bk * 0.98;
        const edge = gx > 0.45 && gx < 0.8 ? 0.2 * gk : 0; R += edge; Gc += edge; Bc += edge;
        const gs = Math.pow(Math.max(0, gx * Hx + gy * Hy + gz * Hz), 90) * 1.4 * gk; R += gs; Gc += gs; Bc += gs;
      }
      // quantise with a light ordered dither → crisp pixel-art steps instead of smooth gradients
      const bd = ((B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16 - 0.5) * dith / q, k = i * 4;
      d[k] = Math.round(clamp(R + bd) * q) / q * 255; d[k + 1] = Math.round(clamp(Gc + bd) * q) / q * 255; d[k + 2] = Math.round(clamp(Bc + bd) * q) / q * 255; d[k + 3] = 255;
    }
    // drop shadow cast onto whatever is behind the object (down-right of the light), then the ink rim
    if (o.drop) {
      const [dx, dy] = o.drop, a = Math.round((o.dropA ?? 0.42) * 255), sc = col3(o.dropCol || '#120a08');
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (C[i]) continue; const X = x - dx, Y = y - dy; if (X < 0 || Y < 0 || X >= w || Y >= h || !C[Y * w + X]) continue; const k = i * 4; d[k] = sc[0] * 255; d[k + 1] = sc[1] * 255; d[k + 2] = sc[2] * 255; d[k + 3] = a; }
    }
    if (o.rim) {
      const rc = col3(o.rim === true ? '#16110d' : o.rim), ra = Math.round((o.rimA ?? 0.92) * 255);
      const rw = Math.max(1, Math.round(hs * 0.67)), near = (x, y) => { for (let dy = -rw; dy <= rw; dy++) for (let dx = -rw; dx <= rw; dx++) { const X = x + dx, Y = y + dy; if ((dx || dy) && Math.abs(dx) + Math.abs(dy) <= rw + (rw > 1 ? 1 : 0) && X >= 0 && Y >= 0 && X < w && Y < h && C[Y * w + X]) return true; } return false; };
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (C[i]) continue; if (near(x, y)) { const k = i * 4; d[k] = rc[0] * 255; d[k + 1] = rc[1] * 255; d[k + 2] = rc[2] * 255; d[k + 3] = Math.max(d[k + 3], ra); } }
    }
    g.putImageData(id, 0, 0); for (const t of this.overlay) drawLabel(g, t, hs); return c;
  }
}

// ---------------------------------------------------------------- shared painters (reused by HUD / menus / map / dialogue)
/** a painted steel plate: chamfer, bevel, chips, scratches, grime, optional rivets at the corners */
export function steelPlate(R, x, y, w, h, o = {}) {
  const m = R.rect(x, y, w, h, { cham: o.cham ?? 2, r: o.r || 0 }); R.solid(m, { z: o.z || 0, h: o.h ?? 3, bevel: o.bevel ?? 2, mat: o.mat || 'olive', profile: o.profile, col: o.col, seed: o.seed });
  if (o.scratches !== 0) R.scratches(m, o.scratches ?? Math.round((w * h) / 260), { seed: o.seed, col: o.scratchCol });
  if (o.chips !== 0) R.chips(m, { seed: o.seed, amt: o.chips ?? 1, primer: o.primer, metal: o.metal });
  if (o.grime !== 0) R.grime(m, { seed: o.seed, k: o.grime ?? 0.3, bottom: true, y0: y + h * 0.4, span: h * 0.6 });
  if (o.rivets) { const ins = o.rivetIn ?? 3; for (const [rx, ry] of [[x + ins, y + ins], [x + w - 1 - ins, y + ins], [x + ins, y + h - 1 - ins], [x + w - 1 - ins, y + h - 1 - ins]]) R.rivet(rx + 0.5, ry + 0.5, o.rivetR ?? 1.4, { mat: o.rivetMat || 'steel' }); }
  return m;
}
/** stencil paint (spray through a cut stencil): crisp letters, patchy wear, a faint overspray halo */
export function stencil(R, str, x, y, o = {}) {
  return R.label(str, x, y, { ...o, col: o.col || '#e9e1c8', mode: 'paint' });
}
/** stamped into metal: sunk letters with dark grime in the bottom */
export function stamp(R, str, x, y, o = {}) { return R.label(str, x, y, { ...o, col: o.col || '#1a140e', a: Math.min(1, (o.a ?? 0.55) + 0.3), mode: 'stamp' }); }
/** paper sheet: fibres, a soft curl, foxing near the edges */
export function paperSheet(R, x, y, w, h, o = {}) {
  const m = o.mask || R.rect(x, y, w, h, { cham: o.cham ?? 0 }); const base = col3(o.col || MATS[o.mat || 'paper'].col), s = o.seed ?? 3;
  R.solid(m, { z: o.z || 0, h: o.h ?? 0.8, bevel: o.bevel ?? 3, mat: o.mat || 'paper', profile: 'lin', col: (X, Y) => { const f = hash2(X, Y, s) < 0.06 ? -0.05 : 0, fox = fbm(X * 0.15, Y * 0.15, s) > 0.72 ? -0.06 : 0; return [base[0] + f + fox * 0.6, base[1] + f + fox, base[2] + f + fox * 1.6]; }, seed: s });
  if (o.curl) for (let i = 0; i < m.length; i++) if (m[i]) { const X = i % R.w; R.H[i] += Math.sin(((X - x) / w) * Math.PI) * o.curl; }
  return m;
}
export const fontsOk = fontsReady;
