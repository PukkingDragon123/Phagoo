// LAB-INDUSTRIAL pixel-art kit. Everything is authored at 1 art pixel and shown at the UI art unit --px with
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
  void: '#0c0d0e', s0: '#16181a', s1: '#212427', s2: '#2e3236', s3: '#43484d', s4: '#646a6f', s5: '#8d9396', s6: '#b9bdbd', s7: '#dfe1dc',
  en: '#d8d2c2', en2: '#b9b2a0', en3: '#8c8676', en4: '#5e5a4f', enHi: '#ece7da',
  tape: '#e9e2c8', tape2: '#c9c1a3', tape3: '#a39b7e', ink: '#1d1c18',
  hz: '#e3a823', hz2: '#b47f12', hz3: '#6e4c0c', warn: '#d4561e', alarm: '#c42b25', alarm2: '#7a1814', alarmHi: '#e86a5a', ok: '#6faa3c',
  rust: '#7f4526', grime: '#3a3327', oil: '#1c1a16', brass: '#c9a24a', brassHi: '#ecd08a', brassLo: '#7d5f22',
  crt: '#86f2a2', crt2: '#4fc07a', crtDim: '#2f7a47', crtBg: '#07140c', crtBg2: '#0c2216', crtBg3: '#123020',
  amber: '#ffb648', amber2: '#d98a2b', amberDim: '#8a5a1c', amberBg: '#160d04',
  fluid: '#9de06a', fluid2: '#6fb043', fluidDim: '#3f6a26', glass: '#a9c8c2', glassHi: '#e2f0ec', glassLo: '#5d7a76',
  text: '#e6e1d3', text2: '#b4ae9e', text3: '#7c776b',
  // legacy keys still read by some callers
  atp: '#e3a823', blood: '#c42b25', cyto: '#86f2a2', acid: '#9de06a', dna: '#d4561e', ink3: '#7c776b',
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
export const FONT = { narrow: ['NarrowPixel', 15], wide: ['Superwide', 10], mono: ['RuneMono', 12], sans: ['PixelSans', 11], quest: ['QuestSquare', 15], bold: ['NanoPlus', 13] };
const FONT_FILES = { NarrowPixel: new URL('./fonts/NarrowPixel.ttf', import.meta.url), Superwide: new URL('./fonts/Superwide.ttf', import.meta.url), RuneMono: new URL('./fonts/RuneMono.ttf', import.meta.url), PixelSans: new URL('./fonts/PixelSans.ttf', import.meta.url), QuestSquare: new URL('./fonts/QuestSquare.ttf', import.meta.url), NanoPlus: new URL('./fonts/NanoPlus.ttf', import.meta.url) };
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
  steel: { base: '#2e3236', lo: '#282b2f', hi: '#363a3f', rimHi: '#5f656a', rimLo: '#1a1c1f', worn: '#868c90', grime: '#24272a', scratch: '#4b5056', speck: '#212427' },
  dark: { base: '#1f2225', lo: '#1a1c1f', hi: '#26292d', rimHi: '#4b5056', rimLo: '#121315', worn: '#6a7075', grime: '#17191b', scratch: '#383c41', speck: '#16181a' },
  light: { base: '#5d6368', lo: '#555a5f', hi: '#686e73', rimHi: '#9ba1a4', rimLo: '#2e3236', worn: '#c3c7c6', grime: '#4b5054', scratch: '#7d8387', speck: '#4b5054' },
  enamel: { base: '#d8d2c2', lo: '#cfc8b6', hi: '#e0dacb', rimHi: '#f2eee3', rimLo: '#8c8676', worn: '#ffffff', grime: '#b3ac99', scratch: '#a8a18f', speck: '#c4bdab', chip: '#43484d', chipRim: '#8c8676' },
  olive: { base: '#4f5534', lo: '#474c2f', hi: '#575e3a', rimHi: '#7d8456', rimLo: '#2a2d1b', worn: '#a3a87d', grime: '#3f432a', scratch: '#6a7048', speck: '#444a2d', chip: '#43484d', chipRim: '#2a2d1b' },
  alarm: { base: '#a8261f', lo: '#9a221c', hi: '#b42b24', rimHi: '#d9584c', rimLo: '#5e130f', worn: '#e88a7c', grime: '#86201a', scratch: '#c4463a', speck: '#8e1f19', chip: '#43484d', chipRim: '#5e130f' },
  paper: { base: '#e9e2c8', lo: '#e2dabd', hi: '#efe9d2', rimHi: '#f6f1df', rimLo: '#b9b195', worn: '#ffffff', grime: '#d4cbac', scratch: '#d9d0b2', speck: '#d4cbac' },
  manila: { base: '#cdb986', lo: '#c4af7b', hi: '#d6c390', rimHi: '#e6d7a8', rimLo: '#8e7c4f', worn: '#efe3bd', grime: '#b39f6c', scratch: '#bba771', speck: '#b9a571' },
  crt: { base: C.crtBg, lo: '#06110a', hi: '#0a1a10', rimHi: '#5f656a', rimLo: '#1a1c1f', worn: '#868c90', grime: '#050d08', scratch: '#0a1a10', speck: '#06110a' },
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
    g.fillStyle = C.void; g.fillRect(x, y + 1, 3, 1); g.fillRect(x + 1, y, 1, 3);
    g.fillStyle = '#8d9396'; g.fillRect(x + 1, y + 1, 1, 1); g.fillStyle = '#b9bdbd'; g.fillRect(x + 1, y, 1, 1); g.fillStyle = '#43484d'; g.fillRect(x + 1, y + 2, 1, 1);
    return;
  }
  const P = { o: C.void, a: '#8d9396', b: '#b9bdbd', c: '#646a6f', d: '#2e3236' };
  const rows = ['.ooo.', 'oabco', 'obccd', 'occdo', '.odo.'];
  rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch !== '.') { g.fillStyle = P[ch]; g.fillRect(x + i, y + j, 1, 1); } }));
  // slot, random orientation (hand-placed look)
  const o = Math.floor(R() * 4); g.fillStyle = '#1b1d20';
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
  const wear = o.wear ?? 1, grime = o.grime ?? 1;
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
  if (M.chip && (o.chips ?? 1) > 0) {
    const nChip = Math.round(((w + h) / 26) * (o.chips ?? 1));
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
    const bz = o.bezel ?? 3; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = at(x, y); if (r > 1 && r < bz - 1) put(x, y, MAT.steel.base); if (r === bz - 1) put(x, y, C.void); }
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
    G.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '.' && (j < 2 || j > 5 || i < 2 || i > 5)) return; if (ch === '.') { g.clearRect(hx + i, hy + j, 1, 1); return; } put(hx + i, hy + j, { o: C.void, a: '#b9bdbd', b: '#8d9396', d: '#43484d' }[ch]); }));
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
  dither: () => pattern(2, 2, (g, p) => { p(0, 0, 'rgba(12,13,14,0.55)'); p(1, 1, 'rgba(12,13,14,0.55)'); }),
  hazard: () => hazardTile(C.hz, '#1b1c1d', '#7a6a3a', 11),
  'hazard-red': () => hazardTile(C.alarm, '#1b1c1d', '#5e130f', 13),
  scan: () => pattern(1, 3, (g, p) => p(0, 2, 'rgba(0,0,0,0.18)')),
  grille: () => pattern(4, 4, (g, p) => { p(1, 1, C.void); p(2, 1, C.void); p(1, 2, C.void); p(2, 2, '#16181a'); p(3, 3, 'rgba(255,255,255,0.06)'); }),
  tread: () => pattern(8, 8, (g, p) => { for (const [x, y] of [[1, 1], [2, 2], [5, 5], [6, 4]]) { p(x, y, '#5d6368'); p(x + 1, y + 1, '#2e3236'); } }),
  // legacy names → neutral industrial overlays
  granule: () => pattern(12, 12, (g, p) => { p(2, 2, 'rgba(255,255,255,0.05)'); p(8, 5, 'rgba(0,0,0,0.18)'); p(5, 9, 'rgba(0,0,0,0.14)'); }),
  dots: () => pattern(4, 4, (g, p) => p(1, 1, 'rgba(255,255,255,0.06)')),
  dna: () => hazardTile(C.hz, '#1b1c1d', '#7a6a3a', 17),
  chromatin: () => pattern(32, 32, (g, p) => { const R = rng(7); for (let i = 0; i < 22; i++) { const y = Math.floor(R() * 32), x = Math.floor(R() * 32), l = 2 + Math.floor(R() * 8); for (let k = 0; k < l; k++) p((x + k) % 32, y, R() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.12)'); } }),
  chev: () => hazardTile(C.hz, '#1b1c1d', '#7a6a3a', 19),
};

// ---------------------------------------------------------------- 9-slice frames
const K = C.void;
const FR = {
  // equipment housing: outline, bevel, inner seam, rivet in each corner
  panel: () => { const c = frame(7, 2, [K, ['#5f656a', '#1a1c1f'], ['#3a3f44', '#24272a'], null]), g = c.getContext('2d'), R = rng(5); for (const [x, y] of [[3, 3], [9, 3], [3, 9], [9, 9]]) screw(g, x, y, R, 3); return c; },
  hud: () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], ['#353a3e', '#26292c'], null]),
  card: () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], ['#2a2d31', '#2a2d31'], null]),
  'card-atp': () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], [C.hz2, C.hz3], null]),
  'card-acid': () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], [C.fluid2, C.fluidDim], null]),
  'card-dna': () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], [C.warn, '#6a2a10'], null]),
  'card-cyto': () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], [C.crt2, C.crtDim], null]),
  'card-blood': () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], [C.alarm, C.alarm2], null]),
  // worn keycap: lit top face, darker front skirt (3px), grime in the corners
  key: () => sprite(['.KKKKK.', 'KhhhhhK', 'KtfffgK', 'KtfffgK', 'KsssssK', 'KdddddK', '.KKKKK.'], { K, h: '#f2eee3', t: '#e0dacb', f: '#d8d2c2', g: '#c4bdab', s: '#a39c89', d: '#6f6a5c' }),
  'key-hot': () => sprite(['.......', '.KKKKK.', 'KhhhhhK', 'KtfffgK', 'KtfffgK', 'KdddddK', '.KKKKK.'], { K, h: '#ffd890', t: '#ffc560', f: '#ffb648', g: '#e09a32', s: '#b97a22', d: '#7a4e14' }),
  tag: () => frame(3, 0, [K, [C.tape, C.tape2], null]),
  tape: () => sprite(['.KKKKK.', 'KhhhhhK', 'KtttttK', 'KtttttK', 'KtttttK', 'KsssssK', '.KKKKK.'], { K, h: '#f6f1df', t: '#e9e2c8', s: '#c9c1a3' }),
  plate: () => frame(4, 1, [K, ['#9ba1a4', '#2e3236'], ['#6a7075', '#4b5054'], null]),
  // physical push button: steel bezel, dark gap, cap (background)
  btn: () => frame(4, 1, [K, ['#6a7075', '#1a1c1f'], ['#2e3236', '#2e3236'], ['#16181a', '#0c0d0e'], null]),
  'btn-hot': () => frame(4, 1, [K, ['#6a7075', '#1a1c1f'], ['#2e3236', '#2e3236'], ['#8a5a1c', '#5a3a10'], null]),
  bubble: () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], ['#2e3236', '#2e3236'], [K, K], null]),
  crt: () => frame(4, 1, [K, ['#5f656a', '#1a1c1f'], ['#2e3236', '#2e3236'], [K, K], null]),
  slot: () => frame(3, 1, [K, ['#121315', '#4b5056'], ['#16181a', '#2a2d31'], null]),
  boss: () => frame(5, 1, [K, ['#d9584c', '#5e130f'], ['#a8261f', '#86201a'], [K, K], null]),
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
  arrow: () => sprite(ARROW, { K, w: '#e6e1d3', s: '#9b9483' }),
  'arrow-hot': () => sprite(ARROW, { K, w: '#ffb648', s: '#b97a22' }),
  inf: () => outline(sprite(['.ww...ww.', 'w..w.w..w', 'w...w...w', 'w..w.w..w', '.ww...ww.'], { w: '#e6e1d3' }), K),
  tail: () => sprite(['KbbbbbbbbK', '.KbbbbbbK.', '..KbbbbK..', '...KbbK...', '....KK....'], { K, b: '#2e3236' }),
  skull: () => outline(sprite(['.wwwww.', 'wwwwwww', 'wKKwKKw', 'wKKwKKw', 'wwwKwww', '.wwwww.', '.wKwKw.'], { w: '#e6e1d3', K: '#3a1210' }), K),
  chev: () => outline(sprite(['w...', 'ww..', '.ww.', '..ww', '.ww.', 'ww..', 'w...'], { w: '#e3a823' }), K),
  screw: () => { const c = cv(5, 5); screw(c.getContext('2d'), 0, 0, rng(3), 5); return c; },
  lamp: () => sprite(['KKKKKK', 'KbbbbK', 'KbddbK', 'KbddbK', 'KbbbbK', 'KKKKKK'], { K, b: '#43484d', d: '#3a2a12' }),
  'lamp-amber': () => sprite(['KKKKKK', 'KbbbbK', 'KbhabK', 'KbaabK', 'KbbbbK', 'KKKKKK'], { K, b: '#43484d', h: '#ffe0a0', a: '#ffb648' }),
  'lamp-red': () => sprite(['KKKKKK', 'KbbbbK', 'KbhabK', 'KbaabK', 'KbbbbK', 'KKKKKK'], { K, b: '#43484d', h: '#ff9a88', a: '#c42b25' }),
  'lamp-green': () => sprite(['KKKKKK', 'KbbbbK', 'KbhabK', 'KbaabK', 'KbbbbK', 'KKKKKK'], { K, b: '#43484d', h: '#d2f7dc', a: '#6faa3c' }),
  // mixing-desk fader cap: grip ribs, white index line
  fader: () => sprite(['.KKKKKKK.', 'KhhhhhhhK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KwwwwwwwK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KdddddddK', '.KKKKKKK.'], { K, h: '#b9bdbd', m: '#8d9396', d: '#43484d', w: '#f2eee3' }),
  'fader-hot': () => sprite(['.KKKKKKK.', 'KhhhhhhhK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KwwwwwwwK', 'KhKKKKKdK', 'KhmmmmmdK', 'KhKKKKKdK', 'KhmmmmmdK', 'KdddddddK', '.KKKKKKK.'], { K, h: '#dfe1dc', m: '#b9bdbd', d: '#646a6f', w: '#ffb648' }),
  // bat-handle toggle switch through a hex nut (lever up / lever down), 11×19
  'toggle-up': () => sprite(['...KKKKK...', '...KhwdK...', '...KhmdK...', '....KmK....', '....KmK....', '....KmK....', '..KKKKKKK..', '.KhhhhhddK.', 'KhhmmmmmddK', 'KhmmKmKmddK', 'KhmmKmKmddK', '.KmmmmmmdK.', '..KKKKKKK..', '...........', '...........', '...........', '...........', '...........', '...........'], { K, h: '#b9bdbd', m: '#8d9396', d: '#43484d', w: '#f2eee3' }),
  'toggle-down': () => sprite(['...........', '...........', '...........', '...........', '...........', '...........', '..KKKKKKK..', '.KhhhhhddK.', 'KhhmmmmmddK', 'KhmmKmKmddK', 'KhmmKmKmddK', '.KmmKmKmdK.', '..KKKmKKK..', '....KmK....', '....KmK....', '...KhmdK...', '...KhmdK...', '...KhwdK...', '...KKKKK...'], { K, h: '#b9bdbd', m: '#8d9396', d: '#43484d', w: '#f2eee3' }),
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
