// KIT — the housings every DOM surface sits on (pause / settings / manual / medals / credits / confirm / map case / cards /
// notes / tags / placards), painted by relief.js as lit physical objects in PHAGOO's meat-and-metal palette:
//   blackened steel worn bright on the edges and chipped to red-oxide primer, rust blooming in the low corners, brass
//   rivets, hazard-yellow stencils and chevrons — and, where a panel opens, a sunk lining of living tissue (dark arterial
//   maroon, muscle fibre, wet sheen, veins bulging under the membrane) that the text sits on.
// plateArt(W, H, kind, seed, o) → canvas at 1 art px (cached). pix.js skin() and the FR 9-slice frames are built on it.
import { Relief, MATS, col3, hash2, fbm, vnoise, stencil, stamp, renderScale } from './relief.js';

const CACHE = new Map();
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const INK = '#140a0a';

/** bulging veins under a membrane: branching lines, a dark violet core with a lit crest */
export function veins(R, m, seed = 1, n = 3, o = {}) {
  const bb = R.bbox(m); if (bb.w < 8 || bb.h < 8) return;
  const vm = R.draw((g) => {
    g.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      let x = bb.x + hash2(k, 1, seed) * bb.w, y = hash2(k, 2, seed) < 0.5 ? bb.y : bb.y + bb.h, a = (y === bb.y ? 1 : -1) * (Math.PI / 2) + (hash2(k, 3, seed) - 0.5) * 1.6;
      const L = (0.4 + hash2(k, 4, seed) * 0.6) * Math.max(bb.w, bb.h) * 0.8; let wd = o.w ?? 2;
      g.lineWidth = wd; g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < L; s += 3) { a += (vnoise(s * 0.05, k * 3, seed) - 0.5) * 0.45; x += Math.cos(a) * 3; y += Math.sin(a) * 3; g.lineTo(x, y); if (hash2(k, s, seed + 5) < 0.06) { g.stroke(); g.lineWidth = Math.max(1, wd - 1); g.beginPath(); g.moveTo(x, y); const b = a + (hash2(k, s, 9) < 0.5 ? 0.9 : -0.9); g.lineTo(x + Math.cos(b) * 9, y + Math.sin(b) * 9); g.stroke(); g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); } }
      g.stroke();
    }
  });
  const v = R.and(vm, m); R.emboss(v, o.h ?? 1.1, { bevel: 1.2 }); R.paint(v, o.col || '#5a1838', { a: 0.8 }); const D = R.dist(v); R.paint(R.and(v, D.map((d) => (d >= 1.5 ? 1 : 0))), '#7a2a4a', { a: 0.6 });
}
/** hazard chevrons painted on a band (yellow on the existing black) */
export function chevrons(R, m, o = {}) { const k = o.k ?? 8, c = o.col || '#e8ac1c'; R.paint(m, (x, y) => (((x + y + (o.off || 0)) % k + k) % k < k / 2 ? c : null), { a: o.a ?? 0.92, wear: o.wear ?? 0.18, seed: o.seed }); }
/** living-tissue lining sunk into a housing */
export function lining(R, m, seed = 1, o = {}) {
  const base = col3(o.col || '#300c10'), hi = col3('#561618'), cr = col3('#1e060a');
  const fib = (x, y) => vnoise(x * 0.09 + Math.sin(y * 0.06 + x * 0.013) * 2.2, y * 0.42, seed + 5) - 0.5;
  R.solid(m, { z: o.z ?? -1.4, h: o.h ?? 1.2, bevel: 3, profile: 'pillow', mat: LINING, seed, col: (x, y) => { const n = fbm(x * 0.03, y * 0.045, seed + 2), t = clamp((n - 0.3) * 1.5), f = fib(x, y) * 0.07, crease = vnoise(x * 0.02, y * 0.11, seed + 9) > 0.78 ? 0.6 : 0; const c = [base[0] + (hi[0] - base[0]) * t + f, base[1] + (hi[1] - base[1]) * t + f * 0.4, base[2] + (hi[2] - base[2]) * t + f * 0.4]; return crease ? [c[0] + (cr[0] - c[0]) * crease, c[1] + (cr[1] - c[1]) * crease, c[2] + (cr[2] - c[2]) * crease] : c; } });
  for (let i = 0; i < m.length; i++) if (m[i]) { const x = i % R.w, y = (i / R.w) | 0; R.H[i] += fib(x, y) * 0.5; }
  if (o.veins !== false) veins(R, m, seed + 3, o.nv ?? Math.max(2, Math.round(R.bbox(m).w / 90)), { h: 0.6 });
}
/** brass rivets marching along a frame band */
function rivetRow(R, x0, x1, y, step, o = {}) { const n = Math.max(1, Math.round((x1 - x0) / step)); for (let k = 0; k <= n; k++) R.rivet(Math.round(x0 + ((x1 - x0) * k) / n) + 0.5, Math.round(y) + 0.5, o.r ?? 2, { mat: o.mat || 'brass', h: 1.6 }); }
function rivetCol(R, x, y0, y1, step, o = {}) { const n = Math.max(1, Math.round((y1 - y0) / step)); for (let k = 1; k < n; k++) R.rivet(Math.round(x) + 0.5, Math.round(y0 + ((y1 - y0) * k) / n) + 0.5, o.r ?? 2, { mat: o.mat || 'brass', h: 1.6 }); }
/** a red-oxide primer chip palette (bright steel under it) */
const CHIP = { primer: '#4e1e16', metal: '#c4c8ca' };
// living lining: wet, back-lit tissue without the hard muscle striations of raw flesh
const LINING = { ...MATS.flesh, fibre: null, pores: false, wet: 1.2, spec: 0.5, shin: 26 };

/** where a kind paints inside the canvas: default (1,1)-(W-3,H-3) leaves room for the rim and the drop shadow */
const box = (W, H, o) => ({ x: o.x ?? 1, y: o.y ?? 1, w: o.w ?? W - 3, h: o.hh ?? H - 3 });
export const KINDS = {
  // panel housing: blackened-steel frame, a tissue-lined well; o.frame (band, default 8), o.head (title band), o.foot, o.hazard,
  // o.vein (a vein cable clamped along the top), o.serial (stencilled bottom-right), o.well=false for a solid plate
  case(R, W, H, s, o) {
    const { x, y, w, h } = box(W, H, o), F = o.frame ?? 8, hd = o.head ?? 0, ft = o.foot ?? 0, ch = o.cham ?? 6;
    const m = R.rect(x, y, w, h, { cham: ch }); R.solid(m, { h: 3.4, bevel: 2.2, mat: 'black', seed: s, profile: 'round' });
    R.chips(m, { seed: s, amt: 0.7, ...CHIP }); R.rust(m, { seed: s, k: 0.4 }); R.scratches(m, Math.round((w * h) / 900) + 4, { seed: s, col: '#8a9094' }); R.grime(m, { k: 0.35, bottom: true, y0: y + h * 0.55, span: h * 0.45, seed: s });
    const wx = x + F, wy = y + F + hd, ww = w - F * 2, wh = h - F * 2 - hd - ft;
    if (o.well !== false && ww > 6 && wh > 6) {
      // a thin steel lip, then the lining
      const lip = R.rect(wx - 1, wy - 1, ww + 2, wh + 2, { cham: 3 }); R.deboss(lip, 1.2, { col: '#0a0808', a: 0.6 });
      lining(R, R.rect(wx, wy, ww, wh, { cham: 3 }), s + 11, { nv: o.nv });
    }
    if (hd > 6) { const hb = R.rect(x + F, y + 3, w - F * 2, hd + F - 5, { cham: 2 }); R.deboss(R.rect(x + F, y + F + hd - 2, w - F * 2, 1), 0.8, { col: '#0a0808', a: 0.5 }); void hb; }
    // hardware: brass rivets round the frame, hazard chevrons on the bottom-left lip, a stencilled serial bottom-right
    const ry0 = y + F / 2, ry1 = y + h - 1 - F / 2;
    const rx1 = o.serial ? x + w - ch - 14 - String(o.serial).length * 7 : x + w - ch - 4; // stop the bottom row short of the serial
    rivetRow(R, x + ch + 3, x + w - ch - 4, ry0, 44); { const rx0 = o.hazard ? x + w * 0.42 : x + ch + 3; if (rx1 > rx0 + 8) rivetRow(R, rx0, rx1, ry1, 44); }
    if (h > 60) { rivetCol(R, x + F / 2, y + ch + 3, y + h - ch - 4, 44); rivetCol(R, x + w - 1 - F / 2, y + ch + 3, y + h - ch - 4, 44); }
    if (o.hazard) chevrons(R, R.and(m, R.rect(x + ch + 2, y + h - F + 1, Math.min(w * 0.34, 120), F - 3)), { seed: s, off: 0 });
    if (o.serial) stencil(R, o.serial, x + w - ch - 8, y + h - F - 2, { font: 'RuneMono', size: 12, col: '#e8ac1c', align: 'right', seed: s, overspray: false, wear: 0.2 });
    if (o.vein) { const t = R.draw((g) => { g.lineWidth = 4; g.beginPath(); g.moveTo(x + ch, y + 2); g.bezierCurveTo(x + w * 0.3, y + F + 3, x + w * 0.55, y - 2, x + w - ch, y + F / 2 + 1); g.stroke(); }); R.solid(R.and(t, R.grow(m, 1)), { z: 3.6, h: 2.6, mat: 'vein', col: '#6a1c3a', bevel: 2, profile: 'round', seed: s }); for (const u of [0.2, 0.5, 0.8]) { const cx = Math.round(x + w * u); R.solid(R.rect(cx - 3, y, 7, F, { r: 1 }), { z: 5.6, h: 1.6, mat: 'steel', bevel: 1 }); R.chips(R.rect(cx - 3, y, 7, F), { seed: cx, amt: 1, ...CHIP }); R.rivet(cx + 0.5, y + F / 2 + 0.5, 1.6, { mat: 'brass', z: 7.4 }); } }
  },
  // plain plate (cards, tags, buttons): o.mat (black|gunmetal|steel), o.cham, o.r, o.rivets, o.stripe (left band colour), o.hazard
  steel(R, W, H, s, o) {
    const { x, y, w, h } = box(W, H, o), m = R.rect(x, y, w, h, { cham: o.cham ?? (h < 16 ? 2 : 3), r: o.r || 0 });
    R.solid(m, { h: o.h ?? 2.6, bevel: o.bevel ?? 1.8, mat: o.mat || 'black', seed: s, profile: 'round' });
    if (o.chips !== 0) R.chips(m, { seed: s, amt: o.chips ?? 0.7, ...CHIP }); if (o.rust !== 0) R.rust(m, { seed: s, k: o.rust ?? 0.3 });
    R.scratches(m, Math.round((w * h) / 700) + 2, { seed: s, col: '#8a9094' }); R.grime(m, { k: 0.25, bottom: true, y0: y + h * 0.5, span: h * 0.5, seed: s });
    if (o.stripe) R.paint(R.and(m, R.rect(x, y, o.stripeW ?? 3, h)), o.stripe, { a: 0.92, wear: 0.15, seed: s });
    if (o.hazard) chevrons(R, R.and(m, R.rect(x, y + h - 4, w, 3)), { seed: s });
    if (o.well) lining(R, R.rect(x + o.well, y + o.well, w - o.well * 2, h - o.well * 2, { cham: 2 }), s + 5, { nv: 1 });
    if (o.rivets !== false && w > 18 && h > 10) { const i = o.rivetIn ?? (h < 16 ? 3 : 4); if (h < 20) { R.rivet(x + i, y + h / 2, 1.3, { mat: 'brass' }); R.rivet(x + w - 1 - i, y + h / 2, 1.3, { mat: 'brass' }); } else for (const [rx, ry] of [[x + i, y + i], [x + w - 1 - i, y + i], [x + i, y + h - 1 - i], [x + w - 1 - i, y + h - 1 - i]]) R.rivet(rx + 0.5, ry + 0.5, 1.4, { mat: 'brass' }); }
  },
  // small steel slip: rolled edge, punched hole with a brass grommet on the left (notes / toasts)
  tag(R, W, H, s, o) {
    const { x, y, w, h } = box(W, H, o), m = R.rect(x, y, w, h, { r: Math.min(4, h / 3) });
    R.solid(m, { h: 2.2, bevel: 2, mat: o.mat || 'black', seed: s, profile: 'round' }); R.chips(m, { seed: s, amt: 0.8, ...CHIP }); R.rust(m, { seed: s, k: 0.35 });
    R.scratches(m, Math.round((w * h) / 600) + 2, { seed: s, col: '#8a9094' });
    if (o.stripe) R.paint(R.and(m, R.rect(x, y, 3, h)), o.stripe, { a: 0.9, wear: 0.15, seed: s });
    if (o.hole !== false) { const hx = x + (o.stripe ? 8 : 6), hy = y + Math.min(7, h / 2); R.solid(R.sub(R.ellipse(hx, hy, 3), R.ellipse(hx, hy, 1.4)), { z: 2.4, h: 1, profile: 'dome', mat: 'brass' }); const hole = R.ellipse(hx, hy, 1.4); for (let i = 0; i < hole.length; i++) if (hole[i]) R.C[i] = 0; }
  },
  // hazard placard: chevron border, blackened field (boss intro / quarantine / cut-in)
  hazard(R, W, H, s, o) {
    const { x, y, w, h } = box(W, H, o), b = o.band ?? 7, m = R.rect(x, y, w, h, { cham: o.cham ?? 4 });
    R.solid(m, { h: 3, bevel: 2, mat: 'black', seed: s }); const band = R.sub(m, R.rect(x + b, y + b, w - b * 2, h - b * 2));
    R.paint(band, '#d89a14', { a: 1 }); chevrons(R, band, { col: '#16110d', k: 12, wear: 0.05, seed: s, a: 0.95 });
    R.chips(m, { seed: s, amt: 1.4, primer: '#6e2a1c', metal: '#c4c8ca' }); R.rust(m, { seed: s, k: 0.6 }); R.scratches(m, 8, { seed: s, col: '#a8a49a' });
    R.deboss(R.sub(R.rect(x + b, y + b, w - b * 2, h - b * 2), R.rect(x + b + 1, y + b + 1, w - b * 2 - 2, h - b * 2 - 2)), 1, { col: '#0a0808', a: 0.7 });
    for (const [rx, ry] of [[x + b / 2, y + b / 2], [x + w - 1 - b / 2, y + b / 2], [x + b / 2, y + h - 1 - b / 2], [x + w - 1 - b / 2, y + h - 1 - b / 2]]) R.screw(rx + 0.5, ry + 0.5, 2, { mat: 'steel', z: 3 });
  },
  // cast-brass nameplate
  brass(R, W, H, s, o) { const { x, y, w, h } = box(W, H, o), m = R.rect(x, y, w, h, { cham: 2 }); R.solid(m, { h: 2.4, bevel: 1.6, mat: 'brass', seed: s }); R.scratches(m, 6, { seed: s, col: '#f0d890' }); R.grime(m, { k: 0.4, bottom: true, y0: y + h * 0.4, span: h * 0.6, seed: s, col: '#3a2410' }); R.deboss(R.sub(m, R.grow(R.sub(R.rect(0, 0, W, H), m), 2)), 0.4, { col: '#5a3a10', a: 0.2 }); if (w > 24) { R.screw(x + 3.5, y + h / 2, 1.5, { mat: 'steel' }); R.screw(x + w - 4.5, y + h / 2, 1.5, { mat: 'steel' }); } },
  // a sunk well only (inner readouts): thin steel lip + tissue lining
  well(R, W, H, s, o) { const { x, y, w, h } = box(W, H, o), m = R.rect(x, y, w, h, { cham: 3 }); R.solid(m, { h: 1.6, bevel: 1, mat: 'black', seed: s }); R.chips(m, { seed: s, amt: 0.5, ...CHIP }); lining(R, R.rect(x + 2, y + 2, w - 4, h - 4, { cham: 2 }), s + 3, { nv: o.nv ?? 1, z: 0.2 }); },
  // raw meat pad
  flesh(R, W, H, s, o) { const { x, y, w, h } = box(W, H, o), m = R.rect(x, y, w, h, { r: 3 }); R.solid(m, { h: 3, bevel: 3, profile: 'pillow', mat: 'flesh', seed: s }); veins(R, m, s, 2); },
  // bone plaque: ivory with pores, yellowed cartilage rim
  bone(R, W, H, s, o) { const { x, y, w, h } = box(W, H, o), m = R.rect(x, y, w, h, { cham: 3 }); R.solid(m, { h: 3, bevel: 2.5, mat: 'bone', seed: s, profile: 'round' }); const D = R.dist(m), c = col3('#c6a86c'); for (let i = 0; i < m.length; i++) if (m[i] && D[i] < 2.5) { const t = 0.5 - D[i] * 0.15; R.A[i * 3] += (c[0] - R.A[i * 3]) * t; R.A[i * 3 + 1] += (c[1] - R.A[i * 3 + 1]) * t; R.A[i * 3 + 2] += (c[2] - R.A[i * 3 + 2]) * t; } },
  // oiled gunmetal (radio, map board)
  gunmetal(R, W, H, s, o) { KINDS.steel(R, W, H, s, { ...o, mat: 'gunmetal', rust: 0.25 }); },
};

/** paint a kind into an existing relief (o.x / o.y / o.w / o.hh place it) */
export function paintKind(R, kind, seed, o = {}) { (KINDS[kind] || KINDS.steel)(R, R.w, R.h, seed, o); }
/** paint a housing; cached by its arguments */
export function plateArt(W, H, kind = 'steel', seed = 1, o = {}) {
  W = Math.max(6, Math.round(W)); H = Math.max(6, Math.round(H));
  const ss = o.ss ?? renderScale(), key = `${kind}|${W}|${H}|${seed}|${ss}|${JSON.stringify(o)}`; let c = CACHE.get(key); if (c) return c;
  const R = new Relief(W, H, { seed }); (KINDS[kind] || KINDS.steel)(R, W, H, seed, o);
  c = R.render({ rim: o.rim ?? INK, rimA: 0.95, drop: o.drop === false ? null : [2, 2], dropA: 0.45, shadowLen: o.shadowLen ?? 10, ss });
  CACHE.set(key, c); if (CACHE.size > 120) CACHE.delete(CACHE.keys().next().value); return c;
}

/** stencilled sign: a plate with words painted / stamped on it. lines: [{ t, font, size, col, y, mode: 'stencil'|'stamp'|'paint' }] */
export function signArt(W, H, kind, seed, o, lines = []) {
  const R = new Relief(W, H, { seed }); (KINDS[kind] || KINDS.steel)(R, W, H, seed, o);
  for (const L of lines) {
    const x = L.x ?? W / 2, al = L.align || 'center', f = { font: L.font || 'Superwide', size: L.size || 10, align: al, ls: L.ls || 0, col: L.col, seed: seed + (L.y | 0), wear: L.wear ?? 0.1, overspray: L.overspray };
    if (L.mode === 'stamp') stamp(R, L.t, x, L.y, { ...f, depth: L.depth ?? 0.9, col: L.col || '#0a0606', a: 0.8 });
    else { const m = stencil(R, L.t, x, L.y, f); if (L.emboss) R.emboss(m, L.emboss, { bevel: 0.6 }); if (L.shadow) { const sh = R.sub(R.draw((g) => g.drawImage(maskCanvas(R, m), 1, 1)), m); R.paint(sh, '#0a0606', { a: 0.55 }); } }
  }
  return R.render({ rim: o.rim ?? INK, rimA: 0.95, drop: o.drop === false ? null : [2, 2], dropA: 0.45, shadowLen: 10 });
}
function maskCanvas(R, m) { const c = document.createElement('canvas'); c.width = R.w; c.height = R.h; const g = c.getContext('2d'), id = g.createImageData(R.w, R.h); for (let i = 0; i < m.length; i++) if (m[i]) { id.data[i * 4 + 3] = 255; } g.putImageData(id, 0, 0); return c; }
/** a canvas sized in art px, CSS-scaled by px (crisp) */
export function artCanvas(src, px, cls) { const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); c.style.width = (src.artW ?? src.width) * px + 'px'; c.style.height = (src.artH ?? src.height) * px + 'px'; if (src.ss > 1) c.style.imageRendering = 'auto'; if (cls) c.className = cls; return c; }
