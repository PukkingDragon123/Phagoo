// LIGHT LAB pixel-art kit (round 4: bone / soft steel / pale mint, ink outlines). Everything is authored at 1 art pixel and shown at the UI art unit --px with
// image-rendering: pixelated, so every edge stays crisp. Exposes:
//  - C (palette), cv / sprite / outline / frame / rng / hashStr helpers
//  - paintPlate(w, h, kind, seed, o): hand-pixel material painter — brushed gunmetal, chipped cream enamel, paper, manila
//    tags, CRT glass, label tape, hazard stripes. Bevels, chamfered corners, screws/rivets, scratches, grime, paint chips.
//  - skin(el, kind, o): paints a unique weathered plate behind a DOM element (snaps its size to whole art px, repaints on resize)
//  - pxText(text, col, font, size): crisp canvas text (alpha thresholded); DIG6 / DIG4 hand-drawn counter digits + drawDigits
//  - installs CSS vars once on :root (names are shared with loadout / genome — keep them):
//      frames:   --fr-panel --fr-hud --fr-card[-atp|-acid|-dna|-cyto|-blood] --fr-key --fr-key-hot --fr-tag --fr-btn --fr-btn-hot
//                --fr-bubble --fr-slot --fr-boss --fr-plate --fr-tape --fr-crt      (border-image: var(--fr-x) S / calc(var(--px)*S))
//      patterns: --pt-steel --pt-enamel --pt-dither --pt-hazard --pt-hazard-red --pt-scan --pt-grille --pt-tread --pt-paper
//                (+ legacy --pt-granule --pt-dna --pt-chromatin --pt-chev --pt-dots → neutral industrial equivalents)
//      sprites:  --sp-arrow --sp-arrow-hot --sp-inf --sp-tail --sp-skull --sp-chev --sp-screw --sp-lamp[-amber|-red|-green]
//  - artPx(): current UI art pixel in CSS px (2 / 3 / 4 by viewport height tier, see theme.css)

export const C = {
  // ink + soft steel (light → dark: s7 … s0, s-indices keep their old roles: s0/s1 = darkest ink-steel)
  void: '#1d2226', s0: '#2b3236', s1: '#3d4549', s2: '#5e686c', s3: '#8e989a', s4: '#b6bfc0', s5: '#d3d9d8', s6: '#e4e8e6', s7: '#f1f3f1',
  en: '#ece8dd', en2: '#dad5c6', en3: '#b4ae9c', en4: '#7b7667', enHi: '#fbf9f2', bone: '#f4f1e8', paper: '#fbf9f2',
  tape: '#fbf8ef', tape2: '#e6e1d1', tape3: '#c9c3b2', ink: '#1d2226',
  hz: '#e8a42a', hz2: '#b7790f', hz3: '#7a5108', warn: '#e0683a', alarm: '#d8463a', alarm2: '#9c2a22', alarmHi: '#f0907e', ok: '#3f9a5c',
  coral: '#e8604c', coralHi: '#f6a38f', coralLo: '#a8362b', saffron: '#e8a42a', saffronHi: '#f8d58a',
  rust: '#a35a33', grime: '#c9c3b2', oil: '#3d4549', brass: '#c9a24a', brassHi: '#ecd08a', brassLo: '#7d5f22',
  mint: '#dcefe4', mint2: '#bfe2cf', mint3: '#86c4a3', mint4: '#3f8a66', mint5: '#245a42',
  crt: '#1f6b47', crt2: '#2f8a5c', crtDim: '#86b9a0', crtBg: '#e2f1e8', crtBg2: '#cde7d8', crtBg3: '#b8dcc8',
  amber: '#c9780f', amber2: '#e8a42a', amberDim: '#e8c58a', amberBg: '#fbf1dc',
  fluid: '#8fd8b4', fluid2: '#5fb894', fluidDim: '#3f8a66', glass: '#c4e4dd', glassHi: '#effaf6', glassLo: '#7fb0a6',
  text: '#fbf8ef', text2: '#d3d9d8', text3: '#8e989a', dark: '#22282c',
  // legacy keys still read by some callers
  atp: '#e8a42a', blood: '#d8463a', cyto: '#2f8a5c', acid: '#3f9a5c', dna: '#e0683a', ink3: '#737b7e',
};

export const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0').slice(-6);
export const rgb = (h) => { const n = parseInt(String(typeof h === 'number' ? hex(h) : h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const cl = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toHex = ([r, g, b]) => '#' + [r, g, b].map((v) => cl(v).toString(16).padStart(2, '0')).join('');
/** mix two colours, t = 0 → a, 1 → b */
export const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
/** k < 1 darkens toward oil black (keeps warmth), k > 1 lightens toward warm white */
export function shade(h, k) { const c = rgb(h); if (k <= 1) { const t = [14, 14, 13]; return toHex(c.map((v, i) => t[i] + (v - t[i]) * k)); } const t = [240, 236, 226], u = Math.min(1, k - 1); return toHex(c.map((v, i) => v + (t[i] - v) * u)); }
/** muted colour ramp for tinting: { hi, c, lo, dk } — desaturated toward steel so weapon colours never read as neon */
export function ramp(col) { const h = typeof col === 'number' ? hex(col) : col, m = mix(h, '#8d9396', 0.35); return { hi: shade(m, 1.35), c: m, mid: shade(m, 0.82), lo: shade(m, 0.6), dk: shade(m, 0.34), o: C.void }; }
/** muted version of a game colour (weapon / ability tints) */
export const mute = (col, k = 0.35) => mix(typeof col === 'number' ? hex(col) : col, '#8d9396', k);

export function rng(seed) { let s = (seed >>> 0) || 0x9e3779b9; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
export const hashStr = (t) => { let n = 2166136261; for (const ch of String(t)) n = Math.imul(n ^ ch.charCodeAt(0), 16777619); return n >>> 0; };

/** ASCII sprite → canvas. rows: strings; '.'/' ' transparent; other chars look up pal (missing → magenta). */
export function sprite(rows, pal) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length)), c = cv(w, h), g = c.getContext('2d');
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const ch = rows[y][x]; if (!ch || ch === '.' || ch === ' ') continue; g.fillStyle = pal[ch] ?? '#ff00ff'; g.fillRect(x, y, 1, 1); }
  return c;
}
/** 1px hard outline around opaque pixels (4-neighbour, optional diagonals). Returns a new canvas w+2 × h+2. */
export function outline(src, col = C.void, diag = false) {
  const w = src.width, h = src.height, c = cv(w + 2, h + 2), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 1, 1);
  const id = g.getImageData(0, 0, w + 2, h + 2), d = id.data, W = w + 2, H = h + 2, on = new Uint8Array(W * H), [r, gg, b] = rgb(col);
  for (let k = 0; k < W * H; k++) on[k] = d[k * 4 + 3] > 100 ? 1 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (on[k]) continue; let n = 0;
    for (let dy = -1; dy <= 1 && !n; dy++) for (let dx = -1; dx <= 1; dx++) { if (!diag && dx && dy) continue; const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && on[Y * W + X]) { n = 1; break; } }
    if (n) { d[k * 4] = r; d[k * 4 + 1] = gg; d[k * 4 + 2] = b; d[k * 4 + 3] = 255; }
  }
  g.putImageData(id, 0, 0); return c;
}
/** stepped 9-slice frame: concentric 1px rings (outside → in), each [topLeftColour, bottomRightColour?]; corners chamfered
 *  by `notch` steps shrinking one per ring. The last ring fills the centre. `over` = ASCII overlay (same size). */
export function frame(S, notch, rings, over, opal) {
  const N = S * 2 + 1, c = cv(N, N), g = c.getContext('2d');
  rings.forEach((ring, i) => {
    const [tl, br = tl] = [].concat(ring), d = i, cut = Math.max(0, notch - i);
    if (tl == null) return;
    for (let y = d; y < N - d; y++) {
      const rc = Math.max(0, cut - (y - d), cut - (N - 1 - d - y));
      for (let x = d + rc; x < N - d - rc; x++) { g.fillStyle = x + y <= N - 1 ? tl : br; g.fillRect(x, y, 1, 1); }
    }
  });
  if (over) { const o = sprite(over, opal || {}); g.drawImage(o, 0, 0); }
  return c;
}
const urlCache = new WeakMap();
export const url = (c) => { let u = urlCache.get(c); if (!u) { u = c.toDataURL('image/png'); urlCache.set(c, u); } return u; };
export const cssUrl = (c) => `url("${url(c)}")`;
/** the UI art pixel in CSS px (theme.css tiers it by viewport height) */
export function artPx() { const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')); return v > 0 ? v : 2; }

// ---------------------------------------------------------------- fonts + crisp text
export const FONT = { narrow: ['NarrowPixel', 15], wide: ['Superwide', 10], mono: ['RuneMono', 12], sans: ['PixelSans', 11], quest: ['QuestSquare', 15] };
const FONT_FILES = { NarrowPixel: new URL('./fonts/NarrowPixel.ttf', import.meta.url), Superwide: new URL('./fonts/Superwide.ttf', import.meta.url), RuneMono: new URL('./fonts/RuneMono.ttf', import.meta.url), PixelSans: new URL('./fonts/PixelSans.ttf', import.meta.url), QuestSquare: new URL('./fonts/QuestSquare.ttf', import.meta.url) };
/** resolves once every UI font is usable on canvas (registers the faces itself, independent of CSS load order) */
export const fontsReady = (async () => {
  try { await Promise.all(Object.entries(FONT_FILES).map(async ([fam, u]) => { if (document.fonts.check(`10px "${fam}"`) && [...document.fonts].some((f) => f.family.replace(/"/g, '') === fam && f.status === 'loaded')) return; const f = new FontFace(fam, `url(${u.href})`); await f.load(); document.fonts.add(f); })); } catch (e) { console.warn('fonts', e); }
})();
const TXT = new Map(); let FONTS_OK = false;
fontsReady.then(() => { FONTS_OK = true; TXT.clear(); }); // anything rasterised with a fallback face is re-rendered
/** crisp pixel text: rendered at the font's native size (or a whole multiple), alpha thresholded. o.outline: colour → 1px outline */
export function pxText(text, col, font = 'Superwide', size = 10, o = {}) {
  const key = `${text}|${col}|${font}|${size}|${o.outline || ''}|${o.ls || 0}`; let c = TXT.get(key); if (c) return c;
  const m = cv(1, 1).getContext('2d'); m.font = `${size}px "${font}"`; if (o.ls) m.letterSpacing = o.ls + 'px';
  const w = Math.max(1, Math.ceil(m.measureText(text).width) + 2), hgt = Math.ceil(size * 1.25) + 2;
  const t = cv(w, hgt), g = t.getContext('2d', { willReadFrequently: true }); g.font = `${size}px "${font}"`; if (o.ls) g.letterSpacing = o.ls + 'px'; g.textBaseline = 'top'; g.fillStyle = col; g.fillText(text, 1, 1);
  const id = g.getImageData(0, 0, w, hgt), d = id.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 110 ? 255 : 0; g.putImageData(id, 0, 0);
  // trim empty rows so callers can align by the ink box
  let top = hgt, bot = -1; for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3]) { if (y < top) top = y; bot = y; break; }
  let out = t; if (bot >= top) { out = cv(w, bot - top + 1); out.getContext('2d').drawImage(t, 0, -top); }
  c = o.outline ? outline(out, o.outline) : out; if (FONTS_OK) TXT.set(key, c); if (TXT.size > 400) TXT.delete(TXT.keys().next().value); return c;
}

// hand-drawn counter digits. DIG6: 6×10, 2px strokes (main counters). DIG4: 4×7 (secondary readouts). DIG3: 3×5 (micro)
const D6 = {
  0: ['.####.', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  1: ['..##..', '.###..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '######'],
  2: ['.####.', '##..##', '....##', '....##', '...##.', '..##..', '.##...', '##....', '##....', '######'],
  3: ['.####.', '##..##', '....##', '....##', '..###.', '....##', '....##', '....##', '##..##', '.####.'],
  4: ['...##.', '..###.', '.####.', '##.##.', '##.##.', '######', '...##.', '...##.', '...##.', '...##.'],
  5: ['######', '##....', '##....', '#####.', '....##', '....##', '....##', '....##', '##..##', '.####.'],
  6: ['..###.', '.##...', '##....', '#####.', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  7: ['######', '....##', '....##', '...##.', '...##.', '..##..', '..##..', '.##...', '.##...', '.##...'],
  8: ['.####.', '##..##', '##..##', '##..##', '.####.', '##..##', '##..##', '##..##', '##..##', '.####.'],
  9: ['.####.', '##..##', '##..##', '##..##', '##..##', '.#####', '....##', '....##', '...##.', '.###..'],
  '-': ['......', '......', '......', '......', '######', '######', '......', '......', '......', '......'],
  ' ': ['......', '......', '......', '......', '......', '......', '......', '......', '......', '......'],
};
const D4 = {
  0: ['.##.', '#..#', '#..#', '#..#', '#..#', '#..#', '.##.'], 1: ['.#..', '##..', '.#..', '.#..', '.#..', '.#..', '###.'],
  2: ['.##.', '#..#', '...#', '..#.', '.#..', '#...', '####'], 3: ['###.', '...#', '...#', '.##.', '...#', '...#', '###.'],
  4: ['..#.', '.##.', '#.#.', '#.#.', '####', '..#.', '..#.'], 5: ['####', '#...', '###.', '...#', '...#', '#..#', '.##.'],
  6: ['.##.', '#...', '#...', '###.', '#..#', '#..#', '.##.'], 7: ['####', '...#', '..#.', '..#.', '.#..', '.#..', '.#..'],
  8: ['.##.', '#..#', '#..#', '.##.', '#..#', '#..#', '.##.'], 9: ['.##.', '#..#', '#..#', '.###', '...#', '...#', '.##.'],
  '-': ['....', '....', '....', '####', '....', '....', '....'], ' ': ['....', '....', '....', '....', '....', '....', '....'],
  '/': ['...#', '...#', '..#.', '.#..', '.#..', '#...', '#...'], '+': ['....', '.#..', '.#..', '###.', '.#..', '.#..', '....'],
  ':': ['....', '.#..', '....', '....', '....', '.#..', '....'], '.': ['....', '....', '....', '....', '....', '....', '.#..'],
};
const D3 = {
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['##.', '..#', '.#.', '#..', '###'], 3: ['##.', '..#', '.#.', '..#', '##.'],
  4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '##.', '..#', '##.'], 6: ['.##', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'], 9: ['###', '#.#', '###', '..#', '##.'], '-': ['...', '...', '###', '...', '...'], ' ': ['...', '...', '...', '...', '...'],
  '/': ['..#', '..#', '.#.', '#..', '#..'], '+': ['...', '.#.', '###', '.#.', '...'], '.': ['...', '...', '...', '...', '.#.'], ':': ['...', '.#.', '...', '.#.', '...'],
  // micro capitals (hand-drawn 3×5) for stencils on tiny instrument faces
  A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'], C: ['.##', '#..', '#..', '#..', '.##'], D: ['##.', '#.#', '#.#', '#.#', '##.'],
  E: ['###', '#..', '##.', '#..', '###'], F: ['###', '#..', '##.', '#..', '#..'], G: ['.##', '#..', '#.#', '#.#', '.##'], H: ['#.#', '#.#', '###', '#.#', '#.#'],
  I: ['###', '.#.', '.#.', '.#.', '###'], J: ['..#', '..#', '..#', '#.#', '.#.'], K: ['#.#', '#.#', '##.', '#.#', '#.#'], L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'], N: ['##.', '#.#', '#.#', '#.#', '#.#'], O: ['.#.', '#.#', '#.#', '#.#', '.#.'], P: ['##.', '#.#', '##.', '#..', '#..'],
  Q: ['.#.', '#.#', '#.#', '##.', '.##'], R: ['##.', '#.#', '##.', '#.#', '#.#'], S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'],
  U: ['#.#', '#.#', '#.#', '#.#', '###'], V: ['#.#', '#.#', '#.#', '#.#', '.#.'], W: ['#.#', '#.#', '###', '###', '#.#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], Z: ['###', '..#', '.#.', '#..', '###'],
};
export const DIG6 = { w: 6, h: 10, g: D6 }, DIG4 = { w: 4, h: 7, g: D4 }, DIG3 = { w: 3, h: 5, g: D3 };
/** draw a string of digits (bitmap font) at x,y; returns the width drawn */
export function drawDigits(g, str, x, y, col, F = DIG6, gap = 1) {
  g.fillStyle = col; let cx = x;
  for (const ch of String(str)) { const rows = F.g[ch] || F.g[' ']; for (let r = 0; r < F.h; r++) for (let k = 0; k < F.w; k++) if (rows[r][k] === '#') g.fillRect(cx + k, y + r, 1, 1); cx += F.w + gap; }
  return cx - x - gap;
}
export const digitsW = (n, F = DIG6, gap = 1) => n * (F.w + gap) - gap;

// ---------------------------------------------------------------- material painter
// tone sets per material: base, lo / hi streak tones, rim highlight (top-left) / rim shadow (bottom-right), worn-edge, grime
const MAT = {
  // soft steel: pale, cool, satin — the default housing
  steel: { base: '#dfe4e2', lo: '#d7dddb', hi: '#e8ecea', rimHi: '#ffffff', rimLo: '#9aa4a6', worn: '#ffffff', grime: '#cfd6d4', scratch: '#cbd2d0', speck: '#d3d9d7' },
  // mid steel: a touch darker, for recessed trays / footers
  dark: { base: '#c3cccc', lo: '#bac4c4', hi: '#ccd4d4', rimHi: '#eef2f1', rimLo: '#7f8a8d', worn: '#f6f8f7', grime: '#b3bdbe', scratch: '#b0babb', speck: '#b8c2c2' },
  light: { base: '#eef1ef', lo: '#e7ebe9', hi: '#f5f7f5', rimHi: '#ffffff', rimLo: '#a9b2b3', worn: '#ffffff', grime: '#dfe4e2', scratch: '#dde2e0', speck: '#e2e7e5' },
  // bone enamel: warm white paint
  enamel: { base: '#ece8dd', lo: '#e5e0d3', hi: '#f3f0e7', rimHi: '#ffffff', rimLo: '#a9a392', worn: '#ffffff', grime: '#ddd7c8', scratch: '#d6d0c0', speck: '#e0dbcd', chip: '#b6bfc0', chipRim: '#8e989a' },
  mint: { base: '#dcefe4', lo: '#d3e9dc', hi: '#e6f5ec', rimHi: '#ffffff', rimLo: '#86b9a0', worn: '#ffffff', grime: '#cde6d8', scratch: '#cbe4d6', speck: '#d0e7da' },
  olive: { base: '#8a9160', lo: '#828958', hi: '#939a68', rimHi: '#b9bf8e', rimLo: '#4f5534', worn: '#d4d8b4', grime: '#7c8352', scratch: '#a0a676', speck: '#80875a', chip: '#c3cccc', chipRim: '#4f5534' },
  alarm: { base: '#d8463a', lo: '#cf4236', hi: '#df5246', rimHi: '#f6a38f', rimLo: '#8e2a22', worn: '#fbd0c4', grime: '#c43e33', scratch: '#e46a5c', speck: '#cc4034', chip: '#f4f1e8', chipRim: '#8e2a22' },
  paper: { base: '#fbf9f2', lo: '#f5f2e8', hi: '#ffffff', rimHi: '#ffffff', rimLo: '#c9c3b2', worn: '#ffffff', grime: '#eeeadd', scratch: '#efebe0', speck: '#eeeadf' },
  manila: { base: '#f2e8cc', lo: '#ece1c2', hi: '#f7efd8', rimHi: '#fffaea', rimLo: '#bcab7c', worn: '#fffaea', grime: '#e6d9b4', scratch: '#e8dcba', speck: '#e6dab6' },
  crt: { base: '#e2f1e8', lo: '#d6ebdf', hi: '#eef8f2', rimHi: '#ffffff', rimLo: '#9aa4a6', worn: '#ffffff', grime: '#d3e8dc', scratch: '#d8ebe0', speck: '#d6ebdf' },
};
export const MATERIALS = MAT;

/** ring index (4-neighbour distance from outside) for a w×h rect with chamfered corners */
function rings(w, h, cham) {
  const R = new Int16Array(w * h).fill(-1), q = [];
  const ins = (x, y) => x >= 0 && y >= 0 && x < w && y < h && x + y >= cham && (w - 1 - x) + y >= cham && x + (h - 1 - y) >= cham && (w - 1 - x) + (h - 1 - y) >= cham;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ins(x, y) && (!ins(x - 1, y) || !ins(x + 1, y) || !ins(x, y - 1) || !ins(x, y + 1))) { R[y * w + x] = 0; q.push(x, y); }
  for (let i = 0; i < q.length; i += 2) { const x = q[i], y = q[i + 1], r = R[y * w + x]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (ins(X, Y) && R[Y * w + X] < 0) { R[Y * w + X] = r + 1; q.push(X, Y); } } }
  return R;
}
/** small hardware sprites */
export function screw(g, x, y, R, size = 5) {
  if (size <= 3) { // rivet
    g.fillStyle = '#8e989a'; g.fillRect(x, y + 1, 3, 1); g.fillRect(x + 1, y, 1, 3);
    g.fillStyle = '#d3d9d8'; g.fillRect(x + 1, y + 1, 1, 1); g.fillStyle = '#ffffff'; g.fillRect(x + 1, y, 1, 1); g.fillStyle = '#b6bfc0'; g.fillRect(x + 1, y + 2, 1, 1);
    return;
  }
  const P = { o: '#5e686c', a: '#eef1ef', b: '#ffffff', c: '#d3d9d8', d: '#9aa4a6' };
  const rows = ['.ooo.', 'oabco', 'obccd', 'occdo', '.odo.'];
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== '.') { g.fillStyle = P[ch]; g.fillRect(x + i, y + j, 1, 1); } }));
  // slot, random orientation (hand-placed look)
  const o = Math.floor(R() * 4); g.fillStyle = '#5e686c';
  if (o === 0) g.fillRect(x + 1, y + 2, 3, 1); else if (o === 1) g.fillRect(x + 2, y + 1, 1, 3); else if (o === 2) { g.fillRect(x + 1, y + 3, 1, 1); g.fillRect(x + 2, y + 2, 1, 1); g.fillRect(x + 3, y + 1, 1, 1); } else { g.fillRect(x + 1, y + 1, 1, 1); g.fillRect(x + 2, y + 2, 1, 1); g.fillRect(x + 3, y + 3, 1, 1); }
}
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x, y) => (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

/**
 * Paint a weathered plate. kind: steel | dark | light | enamel | olive | alarm | paper | manila | crt
 * o: { cham=2, screws='auto'|'corners'|'rivets'|false, inset=0 (recessed seam), wear=1, grime=1, chips=1, lines=0 (ruled paper spacing),
 *      bezel=3 (crt rim), outline=true, hole=false (tag grommet), thick=1 (extra bottom shadow rows) }
 */
export function paintPlate(w, h, kind = 'steel', seed = 1, o = {}) {
  w = Math.max(4, w | 0); h = Math.max(4, h | 0);
  const c = cv(w, h), g = c.getContext('2d'), R = rng(seed * 7919 + w * 31 + h), M = MAT[kind] || MAT.steel;
  const cham = o.cham ?? (Math.min(w, h) < 10 ? 1 : 2), paper = kind === 'paper' || kind === 'manila', crt = kind === 'crt';
  const ring = rings(w, h, cham), put = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : ring[y * w + x]);
  const wear = o.wear ?? 0.3, grime = o.grime ?? 0.25; // clean lab equipment: light wear by default
  // body
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ring[y * w + x] >= 0) put(x, y, M.base);
  const inner = (x, y, m = 2) => at(x, y) >= m;
  if (!crt) {
    // brushed / mottled surface: horizontal streaks (metal) or soft blotches (paint / paper)
    const metal = kind === 'steel' || kind === 'dark' || kind === 'light';
    const n = Math.round((w * h) / (metal ? 52 : 60));
    for (let i = 0; i < n; i++) {
      const y = Math.floor(R() * h), x0 = Math.floor(R() * w), len = metal ? 3 + Math.floor(R() * 12) : 1 + Math.floor(R() * 3), col = R() < 0.55 ? M.hi : M.lo;
      for (let k = 0; k < len; k++) if (inner(x0 + k, y)) put(x0 + k, y, col);
      if (!metal && R() < 0.5 && inner(x0, y + 1)) put(x0, y + 1, col);
    }
    for (let i = 0; i < (w * h) / 90; i++) { const x = Math.floor(R() * w), y = Math.floor(R() * h); if (inner(x, y, 2)) put(x, y, M.speck); }
    if (paper && o.lines) for (let y = o.lines + 2; y < h - 3; y += o.lines) for (let x = 3; x < w - 3; x++) if (R() > 0.06) put(x, y, kind === 'paper' ? '#d6cdb0' : '#bba771');
    // scratches
    const ns = Math.round(((w * h) / 700) * wear);
    for (let i = 0; i < ns; i++) {
      let x = 3 + Math.floor(R() * (w - 6)), y = 3 + Math.floor(R() * (h - 6)); const len = 2 + Math.floor(R() * 5), dx = R() < 0.5 ? 1 : -1, dy = R() < 0.65 ? 0 : 1;
      for (let k = 0; k < len; k++) { if (inner(x, y, 3)) put(x, y, M.scratch); x += dx; if (dy && k % 2) y += dy; }
    }
    // grime: settles along the bottom edge and into corners (ordered dither, no soft alpha)
    const gr = Math.min(10, Math.max(3, Math.round(h * 0.22)));
    for (let y = h - gr; y < h; y++) for (let x = 0; x < w; x++) { const a = at(x, y); if (a < 1) continue; const t = (y - (h - gr)) / gr; if (bayer(x, y) < t * t * 0.55 * grime && R() < 0.85) put(x, y, M.grime); }
    for (const [cx, cy] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) for (let i = 0; i < 18 * grime; i++) { const x = cx + Math.round((R() - (cx ? 1 : 0)) * 6 * (cx ? 1 : 1)), y = cy + Math.round((R() - (cy ? 1 : 0)) * 5); if (at(x, y) >= 1 && R() < 0.5) put(x, y, M.grime); }
  } else {
    // CRT glass: dithered falloff into the corners, a faint glare up-left
    const bz = o.bezel ?? 3;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (at(x, y) < bz) continue; const dx = Math.min(x - bz, w - 1 - bz - x) / ((w - bz * 2) / 2), dy = Math.min(y - bz, h - 1 - bz - y) / ((h - bz * 2) / 2);
      const e = 1 - Math.min(1, Math.min(dx * 3.2, 1) * Math.min(dy * 3.2, 1)); if (bayer(x, y) < e * 0.8) put(x, y, M.lo);
    }
    for (let i = 0; i < 6; i++) { const x = bz + 2 + i, y = bz + 1; if (at(x, y) >= bz) put(x, y, M.hi); }
    put(bz + 1, bz + 2, M.hi); put(bz + 1, bz + 3, M.hi);
  }
  // paint chips (enamel / olive / alarm): bare steel showing through near the edges
  if (M.chip && (o.chips ?? 0.35) > 0) {
    const nChip = Math.round(((w + h) / 26) * (o.chips ?? 0.35));
    for (let i = 0; i < nChip; i++) {
      const side = Math.floor(R() * 4), t = R(); let x = side < 2 ? Math.floor(t * w) : side === 2 ? 1 + Math.floor(R() * 3) : w - 2 - Math.floor(R() * 3), y = side >= 2 ? Math.floor(t * h) : side === 0 ? 1 + Math.floor(R() * 3) : h - 2 - Math.floor(R() * 3);
      const cells = [], size = 2 + Math.floor(R() * 6);
      for (let k = 0; k < size; k++) { if (at(x, y) >= 1) cells.push([x, y]); const d = Math.floor(R() * 4); x += [1, -1, 0, 0][d]; y += [0, 0, 1, -1][d]; }
      const set = new Set(cells.map(([a, b]) => a + ',' + b));
      for (const [a, b] of cells) put(a, b, M.chip);
      for (const [a, b] of cells) for (const [dx, dy] of [[-1, 0], [0, -1]]) { const X = a + dx, Y = b + dy; if (!set.has(X + ',' + Y) && at(X, Y) >= 1) put(X, Y, M.chipRim); }
    }
  }
  // recessed seam
  if (o.inset) { const k = o.inset; for (let x = k; x < w - k; x++) { if (at(x, k) > 0) put(x, k, M.rimLo); if (at(x, h - 1 - k) > 0) put(x, h - 1 - k, M.rimHi); } for (let y = k; y < h - k; y++) { if (at(k, y) > 0) put(k, y, M.rimLo); if (at(w - 1 - k, y) > 0) put(w - 1 - k, y, M.rimHi); } }
  // rim: outline, bevel highlight (top/left) and shadow (bottom/right), worn bright runs on the highlight
  const thick = o.thick ?? 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = ring[y * w + x]; if (r < 0) continue;
    if (r === 0) { if (o.outline !== false) put(x, y, paper ? M.rimLo : C.void); continue; }
    if (r === 1) { const lit = at(x, y - 1) === 0 || at(x - 1, y) === 0, lit2 = at(x, y - 1) === 0 && at(x + 1, y) === 0 && x > w - 4; put(x, y, lit && !lit2 ? M.rimHi : M.rimLo); continue; }
    if (r <= thick && at(x, y + r) === 0) put(x, y, M.rimLo);
  }
  if (wear > 0 && !paper) for (let i = 0; i < (w + h) / 9 * wear; i++) { const onTop = R() < 0.6; let x = onTop ? 2 + Math.floor(R() * (w - 4)) : 1, y = onTop ? 1 : 2 + Math.floor(R() * (h - 4)); const len = 1 + Math.floor(R() * 4); for (let k = 0; k < len; k++) { if (at(x, y) === 1) put(x, y, M.worn); if (onTop) x++; else y++; } }
  if (crt) { // bezel → glass step
    const bz = o.bezel ?? 3; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = at(x, y); if (r > 1 && r < bz - 1) put(x, y, MAT.steel.base); if (r === bz - 1) put(x, y, '#8e989a'); }
  }
  // hardware
  const sc = o.screws ?? (crt ? false : 'auto'), big = w >= 34 && h >= 22;
  if (sc && sc !== 'none') {
    const s = sc === 'rivets' || (sc === 'auto' && !big) ? 3 : 5, m = cham + (s === 3 ? 2 : 2), pts = [[m, m], [w - m - s, m], [m, h - m - s], [w - m - s, h - m - s]];
    if (w >= 14 && h >= 10) for (const [x, y] of pts) screw(g, x, y, R, s);
  }
  if (o.hole) { // reinforced tag hole: steel grommet ring, punched-through centre
    const hx = o.hole === 'right' ? w - 12 : 3, hy = Math.round(h / 2) - 4;
    const G = ['..oooo..', '.oaaaao.', 'oab..bdo', 'oa....do', 'oa....do', 'oab..ddo', '.oddddo.', '..oooo..'];
    G.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '.' && (j < 2 || j > 5 || i < 2 || i > 5)) return; if (ch === '.') { g.clearRect(hx + i, hy + j, 1, 1); return; } put(hx + i, hy + j, { o: '#5e686c', a: '#ffffff', b: '#d3d9d8', d: '#9aa4a6' }[ch]); }));
  }
  return c;
}

// ---------------------------------------------------------------- skin(): unique weathered plate behind a DOM element
const SKINS = new WeakMap(); let RO = null; const PLATES = new Map();
export function skin(el, kind = 'steel', o = {}) {
  SKINS.set(el, { kind, o, key: '' }); el.dataset.skinned = kind;
  if (!RO) RO = new ResizeObserver((es) => { for (const e of es) repaint(e.target); });
  RO.observe(el); repaint(el); return el;
}
export function unskin(el) { SKINS.delete(el); delete el.dataset.skinned; RO?.unobserve(el); el.style.backgroundImage = ''; }
function repaint(el) {
  const s = SKINS.get(el); if (!s) return; const px = artPx(), w = el.offsetWidth, h = el.offsetHeight; if (!w || !h) return;
  const W = Math.ceil(w / px - 0.01), H = Math.ceil(h / px - 0.01);
  if (s.o.snap !== false) { if (Math.abs(W * px - w) > 0.5) el.style.minWidth = W * px + 'px'; if (Math.abs(H * px - h) > 0.5) el.style.minHeight = H * px + 'px'; }
  const seed = s.o.seed != null ? hashStr(s.o.seed) : hashStr(s.kind + W + 'x' + H), key = `${s.kind}|${W}|${H}|${seed}|${JSON.stringify(s.o)}`;
  if (key === s.key && el.style.backgroundImage) return; s.key = key;
  let u = PLATES.get(key); if (!u) { const c = paintPlate(W, H, s.kind, seed, s.o); s.o.paint?.(c.getContext('2d'), W, H, c); u = cssUrl(c); PLATES.set(key, u); if (PLATES.size > 160) PLATES.delete(PLATES.keys().next().value); }
  el.style.backgroundImage = u; el.style.backgroundSize = `${W * px}px ${H * px}px`; el.style.backgroundRepeat = 'no-repeat'; el.style.backgroundOrigin = 'border-box'; el.style.backgroundPosition = '0 0';
}
addEventListener('resize', () => { /* tier change (--px) → ResizeObserver fires for most; force the rest */ requestAnimationFrame(() => document.querySelectorAll('[data-skinned]').forEach(repaint)); });

// ---------------------------------------------------------------- tile patterns
function pattern(w, h, f) { const c = cv(w, h), g = c.getContext('2d'); f(g, (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); }); return c; }
function hazardTile(a, b, chipC, seed) {
  return pattern(16, 8, (g, p) => {
    const R = rng(seed); for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) p(x, y, (x + y) % 8 < 4 ? a : b);
    for (let i = 0; i < 5; i++) { const x = Math.floor(R() * 16), y = Math.floor(R() * 8); if ((x + y) % 8 < 4) { p(x, y, chipC); if (R() < 0.5) p((x + 1) % 16, y, chipC); } }
  });
}
const PAT = {
  steel: () => { const c = paintPlate(48, 48, 'steel', 3, { cham: 0, screws: false, outline: false, wear: 0, grime: 0 }); return c; },
  enamel: () => paintPlate(48, 48, 'enamel', 5, { cham: 0, screws: false, outline: false, wear: 0, grime: 0, chips: 0 }),
  paper: () => paintPlate(32, 32, 'paper', 9, { cham: 0, screws: false, outline: false, wear: 0, grime: 0 }),
  // frosted backdrop behind panels: bone checker over the game (crisp, no blur)
  dither: () => pattern(2, 2, (g, p) => { p(0, 0, 'rgba(244,241,232,0.86)'); p(1, 1, 'rgba(244,241,232,0.86)'); p(1, 0, 'rgba(244,241,232,0.32)'); p(0, 1, 'rgba(244,241,232,0.32)'); }),
  'dither-ink': () => pattern(2, 2, (g, p) => { p(0, 0, 'rgba(29,34,38,0.5)'); p(1, 1, 'rgba(29,34,38,0.5)'); }),
  hazard: () => hazardTile(C.hz, '#2b3236', '#b7790f', 11),
  'hazard-red': () => hazardTile(C.alarm, '#f4f1e8', '#9c2a22', 13),
  scan: () => pattern(1, 3, (g, p) => p(0, 2, 'rgba(29,34,38,0.05)')),
  grille: () => pattern(4, 4, (g, p) => { p(1, 1, '#8e989a'); p(2, 1, '#8e989a'); p(1, 2, '#8e989a'); p(2, 2, '#b6bfc0'); p(3, 3, 'rgba(255,255,255,0.6)'); }),
  tread: () => pattern(8, 8, (g, p) => { for (const [x, y] of [[1, 1], [2, 2], [5, 5], [6, 4]]) { p(x, y, '#ffffff'); p(x + 1, y + 1, '#b6bfc0'); } }),
  // legacy names → quiet light overlays
  granule: () => pattern(12, 12, (g, p) => { p(2, 2, 'rgba(255,255,255,0.5)'); p(8, 5, 'rgba(29,34,38,0.06)'); p(5, 9, 'rgba(29,34,38,0.05)'); }),
  dots: () => pattern(4, 4, (g, p) => p(1, 1, 'rgba(29,34,38,0.06)')),
  dna: () => hazardTile(C.hz, '#2b3236', '#b7790f', 17),
  chromatin: () => pattern(32, 32, (g, p) => { const R = rng(7); for (let i = 0; i < 22; i++) { const y = Math.floor(R() * 32), x = Math.floor(R() * 32), l = 2 + Math.floor(R() * 8); for (let k = 0; k < l; k++) p((x + k) % 32, y, R() < 0.5 ? 'rgba(255,255,255,0.4)' : 'rgba(29,34,38,0.04)'); } }),
  chev: () => hazardTile(C.hz, '#2b3236', '#b7790f', 19),
};

// ---------------------------------------------------------------- 9-slice frames
const K = C.void;
const FR = {
  // light housing: ink outline, white bevel top-left, steel shade bottom-right, pale fill
  panel: () => { const c = frame(7, 2, [K, ['#ffffff', '#8e989a'], ['#eef1ef', '#c3cccc'], null]), g = c.getContext('2d'), R = rng(5); for (const [x, y] of [[3, 3], [9, 3], [3, 9], [9, 9]]) screw(g, x, y, R, 3); return c; },
  hud: () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], ['#eef1ef', '#d3d9d8'], null]),
  card: () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], ['#f4f1e8', '#f4f1e8'], null]),
  'card-atp': () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], [C.hz, C.hz2], null]),
  'card-acid': () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], ['#6fc69a', '#3f8a66'], null]),
  'card-dna': () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], [C.warn, '#a8452a'], null]),
  'card-cyto': () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], ['#86c4a3', '#3f8a66'], null]),
  'card-blood': () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], [C.alarm, C.alarm2], null]),
  // keycap: white top face, bone front skirt, ink outline
  key: () => sprite(['.KKKKK.', 'KhhhhhK', 'KtfffgK', 'KtfffgK', 'KsssssK', 'KdddddK', '.KKKKK.'], { K, h: '#ffffff', t: '#f8f6ef', f: '#f1eee5', g: '#e0dbcd', s: '#c9c3b2', d: '#9e9886' }),
  'key-hot': () => sprite(['.......', '.KKKKK.', 'KhhhhhK', 'KtfffgK', 'KtfffgK', 'KdddddK', '.KKKKK.'], { K, h: '#fde6ad', t: '#f8d58a', f: '#f2bd55', g: '#e8a42a', s: '#c98a1f', d: '#94600e' }),
  tag: () => frame(3, 0, [K, [C.tape, C.tape2], null]),
  tape: () => sprite(['.KKKKK.', 'KhhhhhK', 'KtttttK', 'KtttttK', 'KtttttK', 'KsssssK', '.KKKKK.'], { K, h: '#ffffff', t: '#fbf8ef', s: '#e2ddcc' }),
  plate: () => frame(4, 1, [K, ['#ffffff', '#8e989a'], ['#e4e8e6', '#c3cccc'], null]),
  // raised pale push button (cap = background colour)
  btn: () => frame(4, 1, [K, ['#ffffff', '#8e989a'], ['#e4e8e6', '#e4e8e6'], ['#b6bfc0', '#f6f8f7'], null]),
  'btn-hot': () => frame(4, 1, [K, ['#ffffff', '#8e989a'], ['#e4e8e6', '#e4e8e6'], ['#b7790f', '#fde6ad'], null]),
  bubble: () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], ['#dfe4e2', '#dfe4e2'], ['#8e989a', '#ffffff'], null]),
  crt: () => frame(4, 1, [K, ['#ffffff', '#9aa4a6'], ['#dfe4e2', '#dfe4e2'], ['#86b9a0', '#ffffff'], null]),
  slot: () => frame(3, 1, [K, ['#9aa4a6', '#ffffff'], ['#d3d9d8', '#eef1ef'], null]),
  boss: () => frame(5, 1, [K, ['#f6a38f', '#8e2a22'], ['#d8463a', '#c43e33'], [K, K], null]),
};

// ---------------------------------------------------------------- sprites
const ARROW = [
  'K..........',
  'KK.........',
  'KwK........',
  'KwwK.......',
  'KwwwK......',
  'KwwwwK.....',
  'KwwwwwK....',
  'KwwwwwwK...',
  'KwwwwwwwK..',
  'KwwwwwssK..',
  'KwwwwKKKKK.',
  'KwwKwsK....',
  'KwK.KwsK...',
  'KK..KwsK...',
  'K....KwsK..',
  '.....KKKK..',
];
const SPR = {
  arrow: () => sprite(ARROW, { K, w: '#fbf8ef', s: '#b6bfc0' }),
  'arrow-hot': () => sprite(ARROW, { K, w: '#f8d58a', s: '#e8a42a' }),
  inf: () => outline(sprite(['.ww...ww.', 'w..w.w..w', 'w...w...w', 'w..w.w..w', '.ww...ww.'], { w: '#fbf8ef' }), K),
  tail: () => sprite(['KbbbbbbbbK', '.KbbbbbbK.', '..KbbbbK..', '...KbbK...', '....KK....'], { K, b: '#fbf8ef' }),
  skull: () => outline(sprite(['.wwwww.', 'wwwwwww', 'wKKwKKw', 'wKKwKKw', 'wwwKwww', '.wwwww.', '.wKwKw.'], { w: '#fbf8ef', K: '#9c2a22' }), K),
  chev: () => outline(sprite(['w...', 'ww..', '.ww.', '..ww', '.ww.', 'ww..', 'w...'], { w: '#e8a42a' }), K),
  // menu / choice pointer: a small coral granule-arrow (9×7), and the dialogue "more" pip (7×4)
  // quest tracker mark: a little specimen flask with a coral germ in it (top-centre objective)
  quest: () => sprite(['..KKKKK..', '..KwwwK..', '...KwK...', '...KwK...', '..KwwwK..', '.KwcwwwK.', 'KwwwccwwK', 'KwcwwwcdK', 'KwwccwwdK', '.KddddddK', '..KKKKKK.'], { K, w: '#e6f4f2', c: '#e8604c', d: '#9fc8c0' }),
  ptr: () => sprite(['KKK......', 'KhcKK....', 'KccccKK..', 'KcccccdK.', 'KccccKK..', 'KcdKK....', 'KKK......'], { K, h: '#f6a38f', c: '#e8604c', d: '#a8362b' }),
  pip: () => sprite(['KKKKKKK', 'KwwwwwK', '.KwwwK.', '..KKK..'], { K, w: '#fbf8ef' }),
  screw: () => { const c = cv(5, 5); screw(c.getContext('2d'), 0, 0, rng(3), 5); return c; },
  lamp: () => sprite(['.KKKK.', 'KbbbbK', 'KbddbK', 'KbddbK', 'KbbbbK', '.KKKK.'], { K, b: '#e4e8e6', d: '#b6bfc0' }),
  'lamp-amber': () => sprite(['.KKKK.', 'KhaaaK', 'KaaaaK', 'KaaaaK', 'KaaabK', '.KKKK.'], { K, b: '#b7790f', h: '#fde6ad', a: '#e8a42a' }),
  'lamp-red': () => sprite(['.KKKK.', 'KhaaaK', 'KaaaaK', 'KaaaaK', 'KaaabK', '.KKKK.'], { K, b: '#9c2a22', h: '#f6a38f', a: '#d8463a' }),
  'lamp-green': () => sprite(['.KKKK.', 'KhaaaK', 'KaaaaK', 'KaaaaK', 'KaaabK', '.KKKK.'], { K, b: '#245a42', h: '#bfe2cf', a: '#3f9a5c' }),
  // mixing-desk fader cap: grip ribs, white index line
  fader: () => sprite(['.KKKKKKK.', 'KhhhhhhhK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KwwwwwwwK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KdddddddK', '.KKKKKKK.'], { K, h: '#ffffff', m: '#dfe4e2', d: '#9aa4a6', w: '#1d2226' }),
  'fader-hot': () => sprite(['.KKKKKKK.', 'KhhhhhhhK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KwwwwwwwK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KdddddddK', '.KKKKKKK.'], { K, h: '#ffffff', m: '#f8d58a', d: '#b7790f', w: '#1d2226' }),
  // bat-handle toggle switch through a hex nut (lever up / lever down), 11×19
  'toggle-up': () => sprite(['...KKKKK...', '...KhwdK...', '...KhmdK...', '....KmK....', '....KmK....', '....KmK....', '..KKKKKKK..', '.KhhhhhddK.', 'KhhmmmmmddK', 'KhmmKmKmddK', 'KhmmKmKmddK', '.KmmmmmmdK.', '..KKKKKKK..', '...........', '...........', '...........', '...........', '...........', '...........'], { K, h: '#ffffff', m: '#dfe4e2', d: '#9aa4a6', w: '#1d2226' }),
  'toggle-down': () => sprite(['...........', '...........', '...........', '...........', '...........', '...........', '..KKKKKKK..', '.KhhhhhddK.', 'KhhmmmmmddK', 'KhmmKmKmddK', 'KhmmKmKmddK', '.KmmKmKmdK.', '..KKKmKKK..', '....KmK....', '....KmK....', '...KhmdK...', '...KhmdK...', '...KhwdK...', '...KKKKK...'], { K, h: '#ffffff', m: '#dfe4e2', d: '#9aa4a6', w: '#1d2226' }),
};

// ---------------------------------------------------------------- install CSS vars once
let installed = false;
export const SPRITES = {};
export function installPixelKit() {
  if (installed) return; installed = true;
  const st = document.documentElement.style;
  try {
    for (const [k, f] of Object.entries(PAT)) st.setProperty('--pt-' + k, cssUrl(f()));
    for (const [k, f] of Object.entries(FR)) st.setProperty('--fr-' + k, cssUrl(f()));
    for (const [k, f] of Object.entries(SPR)) { const c = f(); SPRITES[k] = c; st.setProperty('--sp-' + k, cssUrl(c)); st.setProperty('--sp-' + k + '-w', c.width); st.setProperty('--sp-' + k + '-h', c.height); }
  } catch (e) { console.warn('pixel kit', e); }
}
installPixelKit();
