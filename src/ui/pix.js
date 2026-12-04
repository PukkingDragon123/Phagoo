// BIO-OPS pixel-art kit (UI). Everything is authored at 1 art pixel and scaled by the UI art unit --px with
// image-rendering: pixelated, so every edge stays crisp. Exposes:
//  - sprite(rows, pal) / outline(c) / cv(w,h): ASCII-art → canvas helpers
//  - frame(...): stepped (notched) 9-slice membrane frames; patterns + sprites → installed once as CSS vars on :root
//      frames:   --fr-panel --fr-hud --fr-card[-atp|-acid|-dna|-cyto|-blood] --fr-key --fr-key-hot --fr-tag --fr-btn --fr-btn-hot
//                --fr-bubble --fr-slot --fr-boss --fr-plate          (use: border-image: var(--fr-x) S / calc(var(--px)*S) stretch)
//      patterns: --pt-granule --pt-dither --pt-hazard --pt-hazard-red --pt-scan --pt-dna --pt-chromatin --pt-chev --pt-dots
//      sprites:  --sp-arrow --sp-arrow-hot --sp-inf --sp-tail --sp-skull --sp-chev
//  - artPx(): current UI art pixel in CSS px (2 / 3 / 4 by viewport height tier, see theme.css)
//  - ROUND sprites for the magazine visual (per weapon class, tinted with the weapon colour)

export const C = {
  void: '#0b0614', plasma: '#170d29', plasma2: '#22143b', plasma3: '#2f1d52', plasma4: '#43306e',
  nuc: '#9b5cff', nucHi: '#d4b6ff', nucLo: '#3a1a7a', dna: '#ff4fa3', dnaHi: '#ffa8d4', dnaLo: '#6a1050',
  cyto: '#36e6ff', cytoHi: '#c8fbff', cytoLo: '#12407a', atp: '#ffd23f', atpHi: '#fff6a8', atpLo: '#a03a10',
  ox: '#ff7a2f', acid: '#9dff5a', acidHi: '#e4ffc0', acidLo: '#2a5a14', blood: '#ff3b4f', bloodHi: '#ffb0b8', bloodLo: '#5a0a1a',
  olive: '#6b7a32', oliveHi: '#b8c46a', oliveLo: '#2e3614', khaki: '#c8b47a', steel: '#8a90a0', ink: '#fff7ec', ink2: '#d8c8f0', ink3: '#8f7cb4',
  hud: 'rgba(16,9,31,0.88)', card: 'rgba(20,11,38,0.94)',
};

export const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0').slice(-6);
export const rgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const cl = (v) => Math.max(0, Math.min(255, Math.round(v)));
const toHex = ([r, g, b]) => '#' + [r, g, b].map((v) => cl(v).toString(16).padStart(2, '0')).join('');
/** k < 1 darkens toward deep violet (keeps the palette rich), k > 1 lightens toward warm white */
export function shade(h, k) { const c = rgb(typeof h === 'number' ? hex(h) : h); if (k <= 1) { const t = [24, 10, 40]; return toHex(c.map((v, i) => t[i] + (v - t[i]) * k)); } const t = [255, 250, 240], u = Math.min(1, k - 1); return toHex(c.map((v, i) => v + (t[i] - v) * u)); }
/** colour ramp for tinting sprites & 3D text: { hi, c, lo, dk, o } */
export function ramp(col) { const h = typeof col === 'number' ? hex(col) : col; return { hi: shade(h, 1.62), c: h, mid: shade(h, 0.82), lo: shade(h, 0.55), dk: shade(h, 0.28), o: '#1a0a14' }; }
/** CSS vars that recolour a .t3d element to a weapon/accent colour */
export function t3dVars(col) { const r = ramp(col); return `--g1:${shade(r.c, 1.72)};--g2:${r.c};--x1:${r.lo};--x2:${r.dk};`; }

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
/** stepped 9-slice frame: concentric 1px rings (outside → in), each [topLeftColour, bottomRightColour?]; corners cut in a
 *  staircase of `notch` steps that shrinks one step per ring. The last ring fills the centre. `over` = ASCII overlay (same size). */
export function frame(S, notch, rings, over, opal) {
  const N = S * 2 + 1, c = cv(N, N), g = c.getContext('2d');
  rings.forEach((ring, i) => {
    const [tl, br = tl] = [].concat(ring), d = i, cut = Math.max(0, notch - i);
    for (let y = d; y < N - d; y++) {
      const rc = Math.max(0, cut - (y - d), cut - (N - 1 - d - y));
      for (let x = d + rc; x < N - d - rc; x++) { g.fillStyle = x + y <= N - 1 ? tl : br; g.fillRect(x, y, 1, 1); } // painter's: deeper rings overpaint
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

// ---------------------------------------------------------------- tile patterns
function pattern(w, h, f) { const c = cv(w, h), g = c.getContext('2d'); f(g, (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); }); return c; }
function seeded(s) { return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
const PAT = {
  granule: () => pattern(12, 12, (g, p) => { p(2, 2, 'rgba(155,92,255,0.30)'); p(8, 5, 'rgba(255,79,163,0.22)'); p(5, 9, 'rgba(54,230,255,0.16)'); p(10, 10, 'rgba(155,92,255,0.22)'); p(9, 1, 'rgba(255,255,255,0.07)'); }),
  dots: () => pattern(4, 4, (g, p) => p(1, 1, 'rgba(255,255,255,0.10)')),
  dither: () => pattern(2, 2, (g, p) => { p(0, 0, 'rgba(0,0,0,0.42)'); p(1, 1, 'rgba(0,0,0,0.42)'); }),
  hazard: () => pattern(8, 8, (g, p) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) p(x, y, (x + y) % 8 < 4 ? C.atp : C.void); }),
  'hazard-red': () => pattern(8, 8, (g, p) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) p(x, y, (x + y) % 8 < 4 ? C.blood : C.bloodLo); }),
  scan: () => pattern(1, 2, (g, p) => p(0, 1, 'rgba(0,0,0,0.22)')),
  dna: () => pattern(16, 9, (g, p) => {
    for (let x = 0; x < 16; x++) {
      const s = Math.sin((x / 16) * Math.PI * 2), a = Math.round(4 + s * 3.4), b = Math.round(4 - s * 3.4);
      if (x % 3 === 1 && Math.abs(a - b) > 2) for (let y = Math.min(a, b) + 1; y < Math.max(a, b); y++) p(x, y, y % 2 ? '#5a3a8a' : '#7a4ab0');
      const front = Math.cos((x / 16) * Math.PI * 2) > 0;
      p(x, b, front ? '#1e7aa0' : C.cyto); p(x, a, front ? C.dna : '#a01a68');
    }
  }),
  chromatin: () => pattern(32, 32, (g, p) => { const r = seeded(7); for (let k = 0; k < 6; k++) { let x = r() * 32, y = r() * 32, a = r() * 6.28; for (let i = 0; i < 26; i++) { a += (r() - 0.5) * 1.4; x = (x + Math.cos(a) + 32) % 32; y = (y + Math.sin(a) + 32) % 32; p(x | 0, y | 0, k % 2 ? 'rgba(155,92,255,0.13)' : 'rgba(255,79,163,0.08)'); } } }),
  chev: () => pattern(8, 6, (g, p) => { for (let i = 0; i < 4; i++) { p(i, i + 1, C.khaki); p(7 - i, i + 1, C.khaki); p(i, i + 2, C.oliveLo); p(7 - i, i + 2, C.oliveLo); } }),
};

// ---------------------------------------------------------------- frames
const K = C.void;
const FR = {
  // organelle membrane: bright outer bilayer, perinuclear gap, pink inner (DNA) line, plasma fill
  panel: () => frame(6, 3, [K, [C.nucHi, C.nuc], [C.nuc, C.nucLo], K, ['#ff8fc8', '#a01a68'], K, C.plasma]),
  hud: () => frame(4, 2, [K, [C.nucHi, C.nuc], K, C.hud]),
  card: () => frame(4, 2, [K, [C.nucHi, C.nuc], K, C.card]),
  'card-atp': () => frame(4, 2, [K, [C.atpHi, C.atp], K, C.card]),
  'card-acid': () => frame(4, 2, [K, [C.acidHi, C.acid], K, C.card]),
  'card-dna': () => frame(4, 2, [K, [C.dnaHi, C.dna], K, C.card]),
  'card-cyto': () => frame(4, 2, [K, [C.cytoHi, C.cyto], K, C.card]),
  'card-blood': () => frame(4, 2, [K, [C.bloodHi, C.blood], K, C.card]),
  key: () => sprite(['.KKKKK.', 'KhhhhhK', 'KhiiisK', 'KhiiisK', 'KsssssK', 'KdddddK', '.KKKKK.'], { K, h: '#ffffff', i: '#efe6ff', s: '#b4a2dc', d: '#6a5a96' }),
  'key-hot': () => sprite(['.KKKKK.', 'KhhhhhK', 'KhiiisK', 'KhiiisK', 'KsssssK', 'KdddddK', '.KKKKK.'], { K, h: '#fffbe0', i: '#ffe680', s: '#e0a020', d: '#8a4a10' }),
  tag: () => sprite(['.KKKKK.', 'KhhhhhK', 'KhooodK', 'KhooodK', 'KhooodK', 'KdddddK', '.KKKKK.'], { K, h: C.oliveHi, o: C.olive, d: C.oliveLo }),
  plate: () => frame(4, 2, [K, ['#d8dce8', '#4a5068'], ['#8a90a0', '#2a2e3c'], '#5a6074']),
  btn: () => frame(4, 2, [K, [C.nuc, C.nucLo], [C.plasma4, C.void], C.plasma2]),
  'btn-hot': () => frame(4, 2, [K, [C.atpHi, C.atpLo], ['#ffe680', '#c25a10'], C.atp]),
  bubble: () => frame(4, 2, [K, ['#ffffff', '#b4a2dc'], C.ink]),
  slot: () => frame(3, 1, [K, [C.plasma4, C.void], '#120a20']),
  boss: () => frame(5, 3, [K, ['#ffb0a0', C.blood], [C.blood, C.bloodLo], K, '#1a0610']),
};

// ---------------------------------------------------------------- sprites
const ARROW = [
  'K...........',
  'KK..........',
  'KwK.........',
  'KwwK........',
  'KwwwK.......',
  'KwwwwK......',
  'KwwwwwK.....',
  'KwwwwwwK....',
  'KwwwwwwpK...',
  'KwwwwwppnK..',
  'KwwwwwKKKKK.',
  'KwwKwpK.....',
  'KwK.KwpK....',
  'KK..KwpK....',
  'K....KwpK...',
  '.....KwpK...',
  '......KK....',
];
const SPR = {
  arrow: () => sprite(ARROW, { K, w: '#fff7ec', p: '#c8b4ee', n: C.nuc }),
  'arrow-hot': () => sprite(ARROW, { K, w: '#ffe680', p: '#e09a20', n: C.dna }),
  inf: () => outline(sprite(['.ww...ww.', 'w..w.w..w', 'w...w...w', 'w..w.w..w', '.ww...ww.'], { w: '#fff7ec' }), '#1a0a14'),
  tail: () => sprite(['KbbbbbbbbK', '.KbbbbbbK.', '..KbbbsK..', '...KbsK...', '....KK....'], { K, b: C.ink, s: '#b4a2dc' }),
  skull: () => outline(sprite([
    '..wwwww..', '.wwwwwww.', 'wwwwwwwww', 'wKKwwwKKw', 'wKKwwwKKw', 'wwwwKwwww', '.wwwwwww.', '..wKwKw..', '..wwwww..',
  ], { w: '#fff7ec', K: '#3a0410' }), '#1a0a14'),
  chev: () => outline(sprite(['w...', 'ww..', '.ww.', '..ww', '.ww.', 'ww..', 'w...'], { w: '#fff7ec' }), K),
};

// ---------------------------------------------------------------- magazine rounds (per class), tinted at runtime
// palette keys: h highlight, C colour, d shade, b brass, B brass shade, w white sparkle
export const ROUND = {
  RIFLE: ['h...C', 'hd.Cd', '.hCd.', '..C..', '..d..', '.bbB.', '.bbB.', '.BBB.'],
  SIDEARM: ['.hC.', 'hCCd', 'hCCd', 'bbbB', 'bbbB', 'BBBB'],
  SMG: ['.h.', 'hCd', 'hCd', 'bbB', 'BBB'],
  SHOTGUN: ['.hCCd.', 'hCCCCd', 'hdddCd', 'hCCCCd', 'hCCCCd', 'hdddCd', 'hCCCCd', 'bbbbbB', 'bbbbbB', 'BBBBBB'],
  MARKSMAN: ['.h.', '.C.', 'hCd', 'hCd', 'hCd', 'hCd', 'hCd', 'hCd', 'bbB', 'bbB', 'bbB', 'bbB', 'BBB'],
  LAUNCHER: ['..bB..', '..bB..', '.hCCd.', 'hhCCCd', 'hwCCCd', 'hCCCdd', 'hCCCdd', '.CCdd.', '..dd..'],
};
const roundCache = new Map();
/** tinted round sprite (outlined) for a weapon class; variants: 'live' | 'ghost' | 'hot' (flash) | 'low' */
export function roundSprite(cls, col, v = 'live') {
  const key = cls + col + v; let c = roundCache.get(key); if (c) return c;
  const r = ramp(col), rows = ROUND[cls] || ROUND.RIFLE;
  const pal = v === 'ghost' ? { h: '#3a2a5e', C: '#2c1f4a', d: '#241a3e', b: '#2c1f4a', B: '#241a3e', w: '#3a2a5e' }
    : v === 'hot' ? { h: '#ffffff', C: '#ffffff', d: '#fff2c0', b: '#ffffff', B: '#ffe8a0', w: '#ffffff' }
      : v === 'low' ? { h: C.bloodHi, C: C.blood, d: '#a0102a', b: '#ffb0b8', B: '#c0405a', w: '#ffffff' }
        : { h: r.hi, C: r.c, d: r.lo, b: '#ffd98a', B: '#b8782a', w: '#ffffff' };
  c = outline(sprite(rows, pal), v === 'ghost' ? '#120a20' : '#14081c'); roundCache.set(key, c); return c;
}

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
