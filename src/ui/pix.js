// PIXEL KIT — meat and metal (round 5). Every surface is a lit physical object at 1 art pixel, shown at the UI art unit
// --px with image-rendering: pixelated. Housings are painted by cell/relief.js + cell/kit.js (blackened steel, brass,
// hazard yellow, rust, wet tissue linings, bone); this file keeps the shared helpers and the CSS-var kit. Exposes:
//  - C (palette: industrial + human body), cv / sprite / outline / frame / rng / hashStr / mix / shade / ramp / mute
//  - paintPlate(w, h, kind, seed, o) → kit.plateArt (kinds: case | steel | tag | hazard | brass | well | flesh | bone |
//    gunmetal; legacy names map onto them)
//  - skin(el, kind, o): paints a unique housing behind a DOM element (snaps its size to whole art px, repaints on resize)
//  - pxText(text, col, font, size): crisp canvas text (alpha thresholded); DIG6 / DIG4 / DIG3 counter digits + drawDigits
//  - installs CSS vars once on :root:
//      frames:   --fr-panel --fr-hud --fr-card[-atp|-acid|-dna|-cyto|-blood] --fr-key --fr-key-hot --fr-tag --fr-btn
//                --fr-btn-hot --fr-bubble --fr-slot --fr-boss --fr-plate --fr-tape --fr-crt (border-image)
//      patterns: --pt-steel --pt-enamel --pt-dither --pt-dither-ink --pt-hazard --pt-hazard-red --pt-scan --pt-grille
//                --pt-tread --pt-paper --pt-flesh (+ legacy names)
//      sprites:  --sp-arrow --sp-arrow-hot --sp-ptr --sp-pip --sp-chev --sp-quest --sp-skull --sp-screw --sp-lamp[-amber|-red|-green]
//                --sp-fader[-hot] --sp-toggle-up/-down --sp-inf --sp-tail
//  - artPx(): current UI art pixel in CSS px (2 / 3 / 4 by viewport height tier, see theme.css)
import { fontsReady, renderScale } from './cell/relief.js';
import { plateArt } from './cell/kit.js';

export const C = {
  // outline ink + blackened steel ramp (s0 darkest … s7 bright worn edge)
  void: '#140a0a', s0: '#1c1a1a', s1: '#2a2828', s2: '#3c3c3c', s3: '#5a5c5e', s4: '#8a9094', s5: '#b4b8ba', s6: '#d2d4d2', s7: '#e6e4de',
  // bone / cartilage
  en: '#ddcfae', en2: '#c6b48a', en3: '#9a8660', en4: '#6a5838', enHi: '#efe4c8', bone: '#e6dcc0', paper: '#e6dcc0',
  tape: '#e6dcc0', tape2: '#c6b48a', tape3: '#9a8660', ink: '#140a0a',
  // hazard yellow, safety orange, blood
  hz: '#e8ac1c', hz2: '#a8760c', hz3: '#6a4a08', warn: '#e0642a', alarm: '#c8202c', alarm2: '#7a1018', alarmHi: '#f07a6a', ok: '#8aa82a',
  coral: '#d8303c', coralHi: '#f07a6a', coralLo: '#7a1018', saffron: '#e8ac1c', saffronHi: '#f8d070',
  rust: '#8a4220', grime: '#3a2016', oil: '#26292c', brass: '#b98a34', brassHi: '#e8c06a', brassLo: '#6a4a18',
  // bile greens (the old mint keys)
  mint: '#9ab04a', mint2: '#7a922c', mint3: '#5a7020', mint4: '#3e4e14', mint5: '#262e0c',
  // readouts: amber stencil light on a dark tissue well
  crt: '#e8ac1c', crt2: '#f0c050', crtDim: '#8a6a2a', crtBg: '#2a0c12', crtBg2: '#3a1018', crtBg3: '#4a1420',
  amber: '#e8ac1c', amber2: '#f0c050', amberDim: '#8a6a2a', amberBg: '#2a0c12',
  fluid: '#d8404a', fluid2: '#a82030', fluidDim: '#6a1420', glass: '#3a2a2a', glassHi: '#c8b8b0', glassLo: '#1a1416',
  text: '#ecdcc0', text2: '#c6b48a', text3: '#8a7a60', dark: '#1c1414',
  // legacy keys still read by some callers
  atp: '#e8ac1c', blood: '#c8202c', cyto: '#d8404a', acid: '#8aa82a', dna: '#e0642a', ink3: '#8a7a60',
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
export const FONT = { narrow: ['Alagard', 16], wide: ['Alagard', 16], mono: ['Alagard', 16], sans: ['Alagard', 16], quest: ['Alagard', 16] };
/** resolves once every UI font is usable on canvas (registered by cell/relief.js, independent of CSS load order) */
export { fontsReady };
const TXT = new Map(); let FONTS_OK = false;
fontsReady.then(() => { FONTS_OK = true; TXT.clear(); }); // anything rasterised with a fallback face is re-rendered
/** crisp pixel text: rendered at the font's native size (or a whole multiple), alpha thresholded. o.outline: colour → 1px outline */
export function pxText(text, col, font = 'Superwide', size = 10, o = {}) {
  size = Math.max(16, Math.round((size * ({ Superwide: 1.6, RuneMono: 0.75, PixelSans: 1.45 }[font] ?? 1)) / 16) * 16); font = 'Alagard'; // the one UI face, on its 16 px grid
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
// tone sets per material (legacy readers): base, lo / hi, rim highlight / shadow, worn edge, grime
const MAT = {
  steel: { base: '#26292c', lo: '#1e2124', hi: '#33373a', rimHi: '#8a9094', rimLo: '#0e0e0e', worn: '#c4c8ca', grime: '#1a1612', scratch: '#5a5c5e', speck: '#2e3134' },
  dark: { base: '#3c4247', lo: '#33393e', hi: '#474d52', rimHi: '#9aa0a4', rimLo: '#16181a', worn: '#c8ccce', grime: '#22201c', scratch: '#6a7074', speck: '#40464b' },
  bone: { base: '#ddcfae', lo: '#cfbf9a', hi: '#e8dcc0', rimHi: '#f4ecd8', rimLo: '#8a7650', worn: '#f8f0e0', grime: '#a8946a', scratch: '#c8b890', speck: '#d2c29e' },
  flesh: { base: '#7a1a26', lo: '#6a1420', hi: '#8e2430', rimHi: '#c85a60', rimLo: '#3a0a10', worn: '#e08080', grime: '#4a0e16', scratch: '#9a3a40', speck: '#701822' },
  brass: { base: '#b98a34', lo: '#a87a2a', hi: '#c89a44', rimHi: '#f0d890', rimLo: '#5a3a10', worn: '#f8e8b0', grime: '#6a4a18', scratch: '#d8b060', speck: '#b08434' },
  hazard: { base: '#e8ac1c', lo: '#d89a14', hi: '#f0bc34', rimHi: '#f8dc80', rimLo: '#6a4a08', worn: '#c4c8ca', grime: '#a87a10', scratch: '#f0c850', speck: '#dca418' },
};
export const MATERIALS = MAT;
/** small brass screw / rivet sprite (size ≤ 3 → rivet) */
export function screw(g, x, y, R, size = 5) {
  if (size <= 3) { g.fillStyle = '#6a4a18'; g.fillRect(x, y + 1, 3, 1); g.fillRect(x + 1, y, 1, 3); g.fillStyle = '#e8c06a'; g.fillRect(x + 1, y + 1, 1, 1); g.fillStyle = '#fff0c0'; g.fillRect(x + 1, y, 1, 1); return; }
  const P = { o: '#140a0a', a: '#e8c06a', b: '#fff0c0', c: '#b98a34', d: '#6a4a18' };
  ['.ooo.', 'oabco', 'obccd', 'occdo', '.odo.'].forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== '.') { g.fillStyle = P[ch]; g.fillRect(x + i, y + j, 1, 1); } }));
  const o = Math.floor(R() * 4); g.fillStyle = '#3a2410';
  if (o === 0) g.fillRect(x + 1, y + 2, 3, 1); else if (o === 1) g.fillRect(x + 2, y + 1, 1, 3); else if (o === 2) { g.fillRect(x + 1, y + 3, 1, 1); g.fillRect(x + 2, y + 2, 1, 1); g.fillRect(x + 3, y + 1, 1, 1); } else { g.fillRect(x + 1, y + 1, 1, 1); g.fillRect(x + 2, y + 2, 1, 1); g.fillRect(x + 3, y + 3, 1, 1); }
}
const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export const bayer = (x, y) => (B4[(y & 3) * 4 + (x & 3)] + 0.5) / 16;

// legacy kind names → kit housings
const KMAP = { dark: ['gunmetal'], light: ['bone'], enamel: ['bone'], olive: ['steel'], alarm: ['flesh'], paper: ['steel', { well: 3 }], manila: ['steel', { well: 3 }], crt: ['well'], mint: ['well'] };
/** paint a housing (kit.js plateArt): case | steel | tag | hazard | brass | well | flesh | bone | gunmetal (+ legacy names) */
export function paintPlate(w, h, kind = 'steel', seed = 1, o = {}) {
  const [k, extra] = KMAP[kind] || [kind]; const { paint, snap, seed: _s, ...rest } = o;
  const src = plateArt(w, h, k, seed % 100000, { ...(extra || {}), ...rest }), c = cv(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); return c;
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
  const seed = s.o.seed != null ? hashStr(s.o.seed) : hashStr(s.kind + W + 'x' + H), key = `${s.kind}|${W}|${H}|${seed}|${renderScale()}|${JSON.stringify(s.o)}`;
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
    for (let i = 0; i < 6; i++) { const x = Math.floor(R() * 16), y = Math.floor(R() * 8); if ((x + y) % 8 < 4) { p(x, y, chipC); if (R() < 0.5) p((x + 1) % 16, y, chipC); } }
  });
}
/** seamless-ish noise tile in a material (brushed steel / tissue) */
function noiseTile(w, h, base, lo, hi, streak, seed) { return pattern(w, h, (g, p) => { const R = rng(seed); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p(x, y, base); for (let i = 0; i < (w * h) / 14; i++) { const y = Math.floor(R() * h), x = Math.floor(R() * w), l = streak ? 2 + Math.floor(R() * 8) : 1 + Math.floor(R() * 2), c = R() < 0.5 ? lo : hi; for (let k = 0; k < l; k++) p((x + k) % w, y, c); } }); }
const PAT = {
  steel: () => noiseTile(48, 48, '#26292c', '#1e2124', '#33373a', true, 3),
  enamel: () => noiseTile(48, 48, '#3c4247', '#33393e', '#474d52', true, 5),
  paper: () => noiseTile(32, 32, '#3a0d15', '#300a12', '#46121c', false, 9),
  flesh: () => noiseTile(32, 32, '#3a0d15', '#300a12', '#46121c', false, 11),
  // backdrop behind panels: an arterial-dark checker over the held game (crisp, no blur)
  dither: () => pattern(2, 2, (g, p) => { p(0, 0, 'rgba(20,6,8,0.88)'); p(1, 1, 'rgba(20,6,8,0.88)'); p(1, 0, 'rgba(20,6,8,0.55)'); p(0, 1, 'rgba(20,6,8,0.55)'); }),
  'dither-ink': () => pattern(2, 2, (g, p) => { p(0, 0, 'rgba(20,6,8,0.55)'); p(1, 1, 'rgba(20,6,8,0.55)'); }),
  hazard: () => hazardTile('#e8ac1c', '#16110d', '#8a6010', 11),
  'hazard-red': () => hazardTile('#c8202c', '#16110d', '#7a1018', 13),
  scan: () => pattern(1, 3, (g, p) => p(0, 2, 'rgba(20,6,8,0.18)')),
  grille: () => pattern(4, 4, (g, p) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) p(x, y, '#2a2828'); p(1, 1, '#0a0808'); p(2, 1, '#0a0808'); p(1, 2, '#0a0808'); p(2, 2, '#14100e'); p(3, 3, '#5a5c5e'); }),
  tread: () => pattern(8, 8, (g, p) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) p(x, y, '#26292c'); for (const [x, y] of [[1, 1], [2, 2], [5, 5], [6, 4]]) { p(x, y, '#6a7074'); p(x + 1, y + 1, '#0e0e0e'); } }),
  granule: () => pattern(12, 12, (g, p) => { p(2, 2, 'rgba(236,220,192,0.18)'); p(8, 5, 'rgba(20,6,8,0.2)'); }),
  dots: () => pattern(4, 4, (g, p) => p(1, 1, 'rgba(20,6,8,0.2)')),
  dna: () => hazardTile('#e8ac1c', '#16110d', '#8a6010', 17),
  chromatin: () => noiseTile(32, 32, '#3a0d15', '#300a12', '#46121c', false, 7),
  chev: () => hazardTile('#e8ac1c', '#16110d', '#8a6010', 19),
};

// ---------------------------------------------------------------- 9-slice frames (relief-rendered tiles)
const K = C.void;
const PL = (w, h, kind, seed, o) => paintPlate(w, h, kind, seed, { ...o, ss: 1 }); // legacy --fr-* tiles stay 1 art px per texel (other owners' slices)
const PLH = (w, h, kind, seed, o) => paintPlate(w, h, kind, seed, o);              // hi-res (device-resolution) tiles for --frs-*
const FR = {
  panel: () => PL(26, 26, 'steel', 5, { cham: 4 }),
  hud: () => PL(16, 16, 'steel', 6, { rivets: false }),
  card: () => PL(16, 16, 'steel', 7, { rivets: false }),
  'card-atp': () => PL(16, 16, 'steel', 8, { rivets: false, stripe: '#e8ac1c' }),
  'card-acid': () => PL(16, 16, 'steel', 9, { rivets: false, stripe: '#8aa82a' }),
  'card-dna': () => PL(16, 16, 'steel', 10, { rivets: false, stripe: '#e0642a' }),
  'card-cyto': () => PL(16, 16, 'steel', 11, { rivets: false, stripe: '#d8404a' }),
  'card-blood': () => PL(16, 16, 'steel', 12, { rivets: false, stripe: '#c8202c' }),
  // keycaps: black bakelite with a lit top face / brass when hot
  key: () => keyCap(false), 'key-hot': () => keyCap(true),
  tag: () => PL(14, 12, 'steel', 13, { rivets: false, cham: 2 }),
  tape: () => PL(14, 12, 'steel', 14, { rivets: false, cham: 2, mat: 'gunmetal' }),
  plate: () => PL(16, 16, 'gunmetal', 15, { rivets: false }),
  btn: () => PL(16, 16, 'steel', 16, { rivets: false, cham: 2 }),
  'btn-hot': () => PL(16, 16, 'hazard', 17, { band: 3, cham: 2 }),
  bubble: () => PL(16, 16, 'well', 18, {}),
  crt: () => PL(16, 16, 'well', 19, {}),
  slot: () => PL(14, 14, 'well', 20, {}),
  boss: () => PL(16, 16, 'flesh', 21, {}),
};
function keyCap(hot) {
  // 13×13 (slice 5): ink rim, cap face lit top-left, a darker skirt at the bottom / right, a 1px drop shadow
  const c = cv(13, 13), g = c.getContext('2d'), P = hot ? { t: '#f0c050', f: '#e8ac1c', s: '#a8760c', d: '#6a4a08', h: '#f8e090' } : { t: '#4a4440', f: '#2e2a28', s: '#1c1918', d: '#0e0c0c', h: '#7a726c' };
  const put = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) {
    const edge = x === 0 || y === 0 || x === 11 || y === 11, corner = (x === 0 || x === 11) && (y === 0 || y === 11); if (corner) continue;
    put(x, y, edge ? K : y >= 9 ? (y === 10 ? P.d : P.s) : x >= 10 ? P.s : y === 1 || x === 1 ? P.h : y === 2 || x === 2 ? P.t : P.f);
  }
  g.fillStyle = 'rgba(20,6,8,0.5)'; g.fillRect(1, 12, 12, 1); g.fillRect(12, 1, 1, 11); return c;
}

// ---------------------------------------------------------------- sprites
const ARROW = ['K..........', 'KK.........', 'KwK........', 'KwwK.......', 'KwwwK......', 'KwwwwK.....', 'KwwwwwK....', 'KwwwwwwK...', 'KwwwwwwwK..', 'KwwwwwssK..', 'KwwwwKKKKK.', 'KwwKwsK....', 'KwK.KwsK...', 'KK..KwsK...', 'K....KwsK..', '.....KKKK..'];
const SPR = {
  arrow: () => sprite(ARROW, { K, w: '#ecdcc0', s: '#9a8660' }),
  'arrow-hot': () => sprite(ARROW, { K, w: '#f0c050', s: '#a8760c' }),
  inf: () => outline(sprite(['.ww...ww.', 'w..w.w..w', 'w...w...w', 'w..w.w..w', '.ww...ww.'], { w: '#ecdcc0' }), K),
  tail: () => sprite(['KbbbbbbbbK', '.KbbbbbbK.', '..KbbbbK..', '...KbbK...', '....KK....'], { K, b: '#ecdcc0' }),
  skull: () => outline(sprite(['.wwwww.', 'wwwwwww', 'wKKwKKw', 'wKKwKKw', 'wwwKwww', '.wwwww.', '.wKwKw.'], { w: '#ddcfae', K: '#7a1018' }), K),
  chev: () => outline(sprite(['w...', 'ww..', '.ww.', '..ww', '.ww.', 'ww..', 'w...'], { w: '#e8ac1c' }), K),
  // objective mark: a stencilled hazard arrowhead on a black square
  quest: () => sprite(['KKKKKKKKK', 'KbbbbbbbK', 'KbyybbbbK', 'KbyyyybbK', 'KbyyyyyyK', 'KbyyyybbK', 'KbyybbbbK', 'KbbbbbbbK', 'KKKKKKKKK'], { K, b: '#26292c', y: '#e8ac1c' }),
  // menu pointer: one antibody round lying on its side (brass case, red tip) — 11×7
  ptr: () => sprite(['KKKKKKKK...', 'KhhhhhhKrK.', 'KccccccKrrK', 'KccccccKrrK', 'KddddddKrK.', 'KKKKKKKK...', '...........'], { K, h: '#f0d890', c: '#c89a44', d: '#7a5a20', r: '#c8303a' }),
  pip: () => sprite(['KKKKKKK', 'KwwwwwK', '.KwwwK.', '..KKK..'], { K, w: '#ecdcc0' }),
  screw: () => { const c = cv(5, 5); screw(c.getContext('2d'), 0, 0, rng(3), 5); return c; },
  lamp: () => sprite(['.KKKK.', 'KbbbbK', 'KbddbK', 'KbddbK', 'KbbbbK', '.KKKK.'], { K, b: '#3a3634', d: '#1a1716' }),
  'lamp-amber': () => sprite(['.KKKK.', 'KhaaaK', 'KaaaaK', 'KaaaaK', 'KaaabK', '.KKKK.'], { K, b: '#a8760c', h: '#f8e090', a: '#e8ac1c' }),
  'lamp-red': () => sprite(['.KKKK.', 'KhaaaK', 'KaaaaK', 'KaaaaK', 'KaaabK', '.KKKK.'], { K, b: '#7a1018', h: '#f07a6a', a: '#c8202c' }),
  'lamp-green': () => sprite(['.KKKK.', 'KhaaaK', 'KaaaaK', 'KaaaaK', 'KaaabK', '.KKKK.'], { K, b: '#3e4e14', h: '#c8d880', a: '#8aa82a' }),
  // fader cap: black bakelite with grip ribs and a bone index line / brass when hot
  fader: () => sprite(['.KKKKKKK.', 'KhhhhhhhK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KwwwwwwwK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KdddddddK', '.KKKKKKK.'], { K, h: '#6a6460', m: '#3a3634', d: '#1a1716', w: '#ecdcc0' }),
  'fader-hot': () => sprite(['.KKKKKKK.', 'KhhhhhhhK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KwwwwwwwK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KdddddddK', '.KKKKKKK.'], { K, h: '#f8e090', m: '#e8ac1c', d: '#a8760c', w: '#140a0a' }),
  // bat-handle toggle through a hex nut, 11×19
  'toggle-up': () => sprite(['...KKKKK...', '...KhwdK...', '...KhmdK...', '....KmK....', '....KmK....', '....KmK....', '..KKKKKKK..', '.KhhhhhddK.', 'KhhmmmmmddK', 'KhmmKmKmddK', 'KhmmKmKmddK', '.KmmmmmmdK.', '..KKKKKKK..', '...........', '...........', '...........', '...........', '...........', '...........'], { K, h: '#d2d4d2', m: '#8a9094', d: '#3c3c3c', w: '#ffffff' }),
  'toggle-down': () => sprite(['...........', '...........', '...........', '...........', '...........', '...........', '..KKKKKKK..', '.KhhhhhddK.', 'KhhmmmmmddK', 'KhmmKmKmddK', 'KhmmKmKmddK', '.KmmKmKmdK.', '..KKKmKKK..', '....KmK....', '....KmK....', '...KhmdK...', '...KhmdK...', '...KhwdK...', '...KKKKK...'], { K, h: '#d2d4d2', m: '#8a9094', d: '#3c3c3c', w: '#ffffff' }),
};

// ---------------------------------------------------------------- install CSS vars once
let installed = false;
export const SPRITES = {};
// hi-res frames for 9-slice borders: device-resolution tiles + slice numbers scaled to match (--frs-k = "url() slices fill")
const FRS = {
  btn: [() => PLH(16, 16, 'steel', 16, { rivets: false, cham: 2 }), '5'], 'btn-hot': [() => PLH(16, 16, 'hazard', 17, { band: 3, cham: 2 }), '5'],
  card: [() => PLH(16, 16, 'steel', 7, { rivets: false }), '5'], 'card-atp': [() => PLH(16, 16, 'steel', 8, { rivets: false, stripe: '#e8ac1c' }), '5'],
  slot: [() => PLH(14, 14, 'well', 20, {}), '4'], key: [() => PLH(13, 13, 'gunmetal', 22, { rivets: false, cham: 2 }), '3 3 4 3'], 'key-hot': [() => PLH(13, 13, 'brass', 23, { cham: 2 }), '3 3 4 3'],
};
let hiSS = 0;
function installHiFrames() {
  const ss = renderScale(); if (ss === hiSS) return; hiSS = ss; const st = document.documentElement.style;
  try { for (const [k, [f, sl]] of Object.entries(FRS)) { const u = cssUrl(f()); st.setProperty('--frs-' + k, `${u} ${sl.split(' ').map((v) => v * ss).join(' ')} fill`); st.setProperty('--frsrc-' + k, u); } } catch (e) { console.warn('hi frames', e); }
}
addEventListener('resize', () => requestAnimationFrame(installHiFrames));
export function installPixelKit() {
  if (installed) return; installed = true;
  const st = document.documentElement.style;
  try {
    for (const [k, f] of Object.entries(PAT)) st.setProperty('--pt-' + k, cssUrl(f()));
    for (const [k, f] of Object.entries(FR)) st.setProperty('--fr-' + k, cssUrl(f()));
    for (const [k, f] of Object.entries(SPR)) { const c = f(); SPRITES[k] = c; st.setProperty('--sp-' + k, cssUrl(c)); st.setProperty('--sp-' + k + '-w', c.width); st.setProperty('--sp-' + k + '-h', c.height); }
  } catch (e) { console.warn('pixel kit', e); }
  installHiFrames(); fontsReady.then(() => { hiSS = 0; installHiFrames(); });
}
installPixelKit();
