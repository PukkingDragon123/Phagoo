// Pixel-art face, hand-pixelled procedurally: every feature is rasterised pixel by pixel (pixel-centre sampling, no
// anti-aliasing) into ONE small nearest-filtered canvas per face. The art grid adapts to the face's on-screen size
// (measured from the decal at render time) so one art pixel ~ one game pixel: crisp and shimmer-free from 24px germs
// to 128-192px close-ups, matching the low-res pixel buffer instead of fighting it.
// Shapes are built in a mirrored per-eye frame, so eyes / brows / cheeks / paint are pixel-exact symmetric at any grid.
// Eyes: sclera + lid shadow, iris, pupil (slit for germs), highlights, heavy upper lash line, soft lower lid, upper-lid
// closure + tilt (angry / sad), lower-lid raise (smiling eyes), blink (half / closed), look + parallax.
// Brows: raise / angle / arch / taper / asymmetry. Mouth: smile curves, open D-grin, wail, o, gritted / clenched teeth,
// fangs, tongue, throat shade, lip, dimples, talk flaps, chomp. Blush, tears, sweat, vein, sparkle, drool, war paint
// (stripes / tiger / skull), scar, mustache, nose. Redraws only when the quantised pixel state changes.
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

// Expression table (names are API). eye: dot (open) | shut (^^ or closed) | closed | squeeze (><) | x | spiral | heart.
// mouth: line | grin | droop | flat | smirk | o | wave | wail | wobble | grit | chomp | lick.
// smile -1..1, open 0..1, brow = brow raise, ba = brow angle (+ angry V, - worried), basym = one brow up, lid = upper-lid
// closure, tilt (+ inner lid low = mean, - outer low = sad), low = lower-lid raise (smiling eyes), pup = iris scale,
// wide = eye scale, gaze / gazeX = fixed look, tongue, blush; teeth: top | both | clench | fang; fx: overlay effect.
export const EXPR = {
  neutral: { eye: 'dot', mouth: 'line', smile: 0.4, brow: 0, open: 0, lid: 0.14 },
  happy: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0.3, open: 0.45, low: 0.36, ba: -0.1, blush: 0.35, teeth: 'top', tongue: 0.5 },
  joy: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0.6, open: 0.8, pup: 1.3, wide: 0.5, low: 0.1, ba: -0.25, blush: 0.5, teeth: 'top', tongue: 0.9, fx: 'sparkle' },
  laugh: { eye: 'shut', mouth: 'grin', smile: 1, brow: 0.5, open: 1, ba: -0.3, blush: 0.65, teeth: 'top', tongue: 1, fx: 'joytear' },
  sad: { eye: 'dot', mouth: 'droop', smile: -0.6, brow: 0.15, open: 0, lid: 0.34, tilt: -0.65, ba: -0.8, gaze: 0.7 },
  cry: { eye: 'squeeze', mouth: 'wail', smile: -1, brow: 0.25, open: 0.7, ba: -0.95, teeth: 'top', tongue: 0.4, fx: 'stream' },
  sob: { eye: 'dot', mouth: 'wobble', smile: -0.9, brow: 0.35, open: 0, lid: 0.18, tilt: -0.5, low: 0.18, pup: 1.25, ba: -1, gaze: 0.35, fx: 'well' },
  scared: { eye: 'dot', mouth: 'grit', smile: -0.4, brow: 0.6, open: 0.45, pup: 0.55, wide: 0.4, ba: -0.7, teeth: 'both', fx: 'sweat' },
  shock: { eye: 'dot', mouth: 'o', smile: 0, brow: 0.95, open: 0.9, pup: 0.42, wide: 1, ba: -0.15 },
  angry: { eye: 'dot', mouth: 'grit', smile: -0.7, brow: -0.25, open: 0.35, lid: 0.38, tilt: 0.8, pup: 0.8, ba: 1, teeth: 'both', fx: 'vein' },
  determined: { eye: 'dot', mouth: 'smirk', smile: 0.45, brow: -0.1, open: 0, lid: 0.3, tilt: 0.42, pup: 0.95, ba: 0.55 },
  hurt: { eye: 'squeeze', mouth: 'grit', smile: -0.55, brow: 0.1, open: 0.3, ba: -0.55, teeth: 'both', fx: 'sweat' },
  dizzy: { eye: 'spiral', mouth: 'wave', smile: 0, brow: 0.3, open: 0, ba: -0.3, basym: 0.5 },
  eat: { eye: 'shut', mouth: 'chomp', smile: 0.4, brow: 0.15, open: 1, chomp: 1, teeth: 'both', tongue: 0.6 },
  yum: { eye: 'shut', mouth: 'lick', smile: 1, brow: 0.35, open: 0.2, ba: -0.1, blush: 0.5, tongue: 1 },
  sick: { eye: 'dot', mouth: 'wave', smile: -0.4, brow: 0, open: 0, lid: 0.5, tilt: -0.35, pup: 0.8, ba: -0.5, gaze: 0.3, fx: 'sick' },
  smug: { eye: 'dot', mouth: 'smirk', smile: 0.8, brow: 0, open: 0, lid: 0.5, tilt: 0.1, pup: 0.9, gazeX: 0.6, ba: 0.15, basym: 0.6 },
  flex: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0.1, open: 0.45, lid: 0.18, low: 0.3, tilt: 0.25, ba: 0.45, teeth: 'clench', fx: 'sparkle' },
  dead: { eye: 'x', mouth: 'flat', smile: 0, brow: 0, open: 0, tongue: 1 },
  love: { eye: 'heart', mouth: 'grin', smile: 1, brow: 0.45, open: 0.4, ba: -0.2, blush: 0.9, teeth: 'top', tongue: 0.5 },
  sleepy: { eye: 'closed', mouth: 'o', smile: 0, brow: -0.15, open: 0.2, ba: 0.05, fx: 'drool' },
  evil: { eye: 'dot', mouth: 'grin', smile: 1, brow: -0.15, open: 0.55, lid: 0.42, tilt: 0.7, low: 0.22, pup: 0.6, ba: 1.05, teeth: 'fang' },
};

const NUM = ['smile', 'open', 'lid', 'tilt', 'low', 'pup', 'brow', 'ba', 'basym', 'gaze', 'gazeX', 'wide', 'tongue'];
const DEF = { smile: 0, open: 0, lid: 0, tilt: 0, low: 0, pup: 1, brow: 0, ba: 0, basym: 0, gaze: 0, gazeX: 0, wide: 0, tongue: 0, blush: 0, teeth: null, fx: null };
const CLOSED = new Set(['line', 'flat', 'droop', 'smirk', 'wave', 'wobble', 'lick']);
const ANIM_FX = new Set(['stream', 'well', 'sweat', 'sparkle', 'drool', 'sick']);
// art grids (px across the whole decal); fit() keeps one art pixel >= ~one render pixel
const TIERS = [24, 28, 32, 36, 40, 44, 48, 56, 64, 72, 80, 96, 112, 128, 160, 192];

// per-look target params: soldier = stern brows / lids at rest; germ = meaner lids + brows, fangs in every open mouth
function tuned(name, o) {
  const e = { ...DEF, ...EXPR[name] };
  if (o.soldier) {
    if (name === 'neutral') Object.assign(e, { lid: 0.24, tilt: 0.24, ba: 0.42, brow: -0.05 });
    else if (name === 'happy' || name === 'joy' || name === 'flex') e.ba = Math.max(e.ba, 0.2);
  }
  if (o.germ) {
    if (e.eye === 'dot' && !/^(scared|shock|sad|sob|sick)$/.test(name)) { e.tilt += 0.3; e.lid += 0.06; e.ba = Math.min(1.15, e.ba + 0.35); }
    if (e.teeth || /^(grin|wail|o)$/.test(e.mouth)) e.teeth = 'fang';
  }
  return e;
}

// ---------------------------------------------------------------- colours (packed little-endian RGBA for Uint32 writes)
const hexA = (c) => { if (Array.isArray(c)) return c; let s = String(c).replace('#', ''); if (s.length === 3) s = s.replace(/./g, '$&$&'); const n = parseInt(s.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => { const A = hexA(a), C = hexA(b); return A.map((v, i) => Math.round(v + (C[i] - v) * t)); };
const px = (c, a = 1) => { const [r, g, b] = hexA(c); return ((Math.round(a * 255) << 24) | (b << 16) | (g << 8) | r) >>> 0; };
function palette(o) {
  const ink = o.ink, g = o.germ, ch = o.cheeks || '#ff7a9a';
  return {
    ink: px(ink), inkS: px(mix(ink, '#a898b8', 0.42)), white: px(g ? '#eef0b2' : '#fcfaff'), whiteSh: px(g ? '#c9c97c' : '#d5cbe8'),
    iris: px(o.iris || (g ? '#e2472c' : mix(ink, '#6a4fb0', 0.55))), irisDk: px(g ? '#8c1c12' : mix(ink, '#6a4fb0', 0.22)), pupil: px(g ? '#160505' : ink),
    hi: px('#ffffff'), hiSk: px('#9fe8ff'), vein: px('#ff3a40'), bshot: px('#e2585a'),
    mouth: px(g ? '#3c0c1e' : '#6c1428'), mouthDk: px(g ? '#1c0410' : '#3a0716'), teeth: px(g ? '#f3efc6' : '#fffdf6'), teethSh: px(g ? '#bdb47e' : '#d8d0c4'),
    tongue: px('#ff7d92'), tongueDk: px('#d34868'), lip: px('#f2a0b4', 0.85),
    blush: px(ch, 0.6), blushDk: px(mix(ch, '#d0204c', 0.4), 0.9), sick: px('#97dc66', 0.62),
    tear: px('#94dcff'), tearHi: px('#ecfbff'), tearDk: px('#3f8fd6'), spark: px('#fff1a0'), heart: px('#ff3d6e'), heartHi: px('#ffd0dc'),
    pnt1: px('#17170f'), pnt2: px('#30301f'), tig1: px('#1b2413'), tig2: px('#435224'), sock: px('#130c15'), bone: px('#efeadc'), boneLn: px('#3a3038'),
    scar: px('#b04a5c'), stitch: px('#f4c0c8'), st: px('#5c3b1a'), stDk: px('#2e1b0b'), stHi: px('#85602f'),
  };
}

// ---------------------------------------------------------------- raster core (one target at a time: draw() is synchronous)
let G = 64, B = null;
const put = (x, y, c) => { if (x >= 0 && y >= 0 && x < G && y < G) B[y * G + x] = c; };
const isEmpty = (x, y) => x >= 0 && y >= 0 && x < G && y < G && B[y * G + x] === 0;
// frame: cx / cy sit on pixel boundaries; s = +1 local +X -> canvas +x, s = -1 mirrored (local +X -> canvas -x)
const frame = (cx, cy, s = 1) => ({ cx, cy, s });
const ax = (F, k) => (F.s > 0 ? F.cx + k : F.cx - 1 - k); // local column -> canvas x
const lx = (F, x) => (F.s > 0 ? x - F.cx + 0.5 : F.cx - x - 0.5); // canvas x -> local pixel-centre X
const plot = (F, k, j, c) => put(ax(F, k), F.cy + j, c);
const hash = (a, b) => { const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return h - Math.floor(h); };

class Mask {
  constructor() { this.d = new Uint8Array(4096); }
  begin(x0, y0, x1, y1) {
    this.x0 = x0 - 1; this.y0 = y0 - 1; this.w = Math.max(1, x1 - x0 + 3); this.h = Math.max(1, y1 - y0 + 3); const n = this.w * this.h;
    if (this.d.length < n) this.d = new Uint8Array(n); else this.d.fill(0, 0, n);
    this.n = 0; this.top = 1e9; this.bot = -1e9; this.l = 1e9; this.r = -1e9; return this;
  }
  set(x, y) { const i = (y - this.y0) * this.w + x - this.x0; if (this.d[i]) return; this.d[i] = 1; this.n++; if (y < this.top) this.top = y; if (y > this.bot) this.bot = y; if (x < this.l) this.l = x; if (x > this.r) this.r = x; }
  has(x, y) { const a = x - this.x0, b = y - this.y0; return a >= 0 && b >= 0 && a < this.w && b < this.h && this.d[b * this.w + a] === 1; }
  each(fn) { for (let b = 0; b < this.h; b++) for (let a = 0; a < this.w; a++) if (this.d[b * this.w + a]) fn(a + this.x0, b + this.y0); }
  fill(c) { this.each((x, y) => put(x, y, c)); }
  // 1px outer outline (4-neighbour rule -> clean 8-connected pixel line, no doubled corners)
  ring(fn) {
    for (let b = 0; b < this.h; b++) for (let a = 0; a < this.w; a++) {
      if (this.d[b * this.w + a]) continue; const x = a + this.x0, y = b + this.y0;
      if (this.has(x - 1, y) || this.has(x + 1, y) || this.has(x, y - 1) || this.has(x, y + 1)) { const c = fn(x, y); if (c) put(x, y, c); }
    }
  }
  colTop(x) { for (let y = this.top; y <= this.bot; y++) if (this.has(x, y)) return y; return null; }
  colBot(x) { for (let y = this.bot; y >= this.top; y--) if (this.has(x, y)) return y; return null; }
}
const MS = [0, 1, 2, 3].map(() => new Mask());

// fill a mask with every pixel whose centre (local X, Y) is inside
function region(m, F, X0, X1, Y0, Y1, inside) {
  const k0 = Math.floor(X0), k1 = Math.ceil(X1) - 1, j0 = Math.floor(Y0), j1 = Math.ceil(Y1) - 1;
  if (k1 < k0 || j1 < j0) return m.begin(0, 0, 0, 0);
  const xa = ax(F, k0), xb = ax(F, k1); m.begin(Math.min(xa, xb), F.cy + j0, Math.max(xa, xb), F.cy + j1);
  for (let j = j0; j <= j1; j++) for (let k = k0; k <= k1; k++) if (inside(k + 0.5, j + 0.5)) m.set(ax(F, k), F.cy + j);
  return m;
}
// pixel-perfect curve Y = f(X): one row per column on shallow runs, steep steps split between neighbouring columns
function curve(F, X0, X1, f, t, c, tf) {
  let pj = null;
  for (let k = Math.floor(X0), kn = Math.ceil(X1); k < kn; k++) {
    const X = k + 0.5, j = Math.round(f(X)), tt = tf ? Math.max(1, Math.round(tf(X))) : t;
    if (pj !== null && Math.abs(j - pj) > 1) { const d = Math.sign(j - pj), mid = (pj + j) / 2; for (let r = pj + d; r !== j; r += d) plot(F, d * (r - mid) <= 0 ? k - 1 : k, r, c); }
    for (let r = j - ((tt - 1) >> 1), e = r + tt; r < e; r++) plot(F, k, r, c);
    pj = j;
  }
}
// even curve drawn as two mirrored halves -> exact symmetry
const sym = (F, X1, f, t, c, tf) => { curve(frame(F.cx, F.cy, 1), 0, X1, f, t, c, tf); curve(frame(F.cx, F.cy, -1), 0, X1, f, t, c, tf); };
// solid block (rounded when >= 3px), optionally clipped to a mask
function block(m, x, y, w, h, c) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { if (w > 2 && h > 2 && (i === 0 || i === w - 1) && (j === 0 || j === h - 1)) continue; if (!m || m.has(x + i, y + j)) put(x + i, y + j, c); }
}
function stamp(x, y, rows, sc, cols) {
  const h = rows.length, w = rows[0].length, ox = x - ((w * sc) >> 1), oy = y - ((h * sc) >> 1);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const c = cols[rows[j][i]]; if (c) for (let b = 0; b < sc; b++) for (let a = 0; a < sc; a++) put(ox + i * sc + a, oy + j * sc + b, c); }
}
const VEIN = ['.x.x.', 'xx.xx', '.....', 'xx.xx', '.x.x.'];
const SPARK = [['.x.', 'xox', '.x.'], ['..x..', '..x..', 'xxoxx', '..x..', '..x..'], ['...x...', '...x...', '..xox..', 'xxoooxx', '..xox..', '...x...', '...x...']];

export class Face {
  constructor({ size = 0, teeth = false, mustache = false, lashes = false, eyeSize = 1, eyeGap = 1, mouthY = 0, ink = '#1b0f13', cheeks = '#ff7a9a', brows = false, browThick = 1, nose = false, soldier = false, paint = 'none', scar = false, germ = false, iris = null } = {}) {
    this.c = document.createElement('canvas'); this.g = this.c.getContext('2d'); this.c.style.imageRendering = 'pixelated';
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.magFilter = THREE.NearestFilter; this.tex.minFilter = THREE.NearestFilter; this.tex.generateMipmaps = false;
    this.opt = { teeth, mustache, lashes, eyeSize, eyeGap, mouthY, ink, cheeks, brows: brows || soldier, browThick: soldier ? Math.max(browThick, 1.4) : browThick, nose, soldier, paint, scar, germ, iris };
    this.pal = palette(this.opt);
    this.maxRes = size >= 200 ? 192 : 128; this.res = 0; this.decals = 0; this.lodN = 0; this.fitted = false; this.domT = 0;
    this.cur = { ...DEF, ...EXPR.neutral, blush: 0 }; this.bl = 0; this.target = 'neutral'; this.tp = null;
    this.lookX = 0; this.lookY = 0; this.blink = 0; this.blinkT = 2 + Math.random() * 3;
    this.t = 0; this.talk = 0; this.mouthAnim = 0; this.dirty = true; this.hold = 0; this.override = null; this.pop = 0; this.sig = '';
    this.setRes(64);
  }
  // soldier look: tough default brows + face paint ('none' | 'stripes' eye black | 'tiger' | 'skull')
  setPaint(p = 'none') { if (this.opt.paint !== p) { this.opt.paint = p; this.dirty = true; } }
  setSoldier(on = true) { if (this.opt.soldier !== on) { this.opt.soldier = on; if (on) { this.opt.brows = true; this.opt.browThick = Math.max(1.4, this.opt.browThick); } this.tp = null; this.dirty = true; } }
  set(name, hold = 0) { if (!EXPR[name]) return; if (this.target !== name) { this.dirty = true; this.pop = 1; this.tp = null; this.onChange?.(name); } this.target = name; this.hold = hold; }
  params() { if (!this.tp) this.tp = tuned(this.target, this.opt); return this.tp; }
  update(dt) {
    this.t += dt; const e = this.params(), k = 1 - Math.exp(-14 * dt);
    for (const key of NUM) this.cur[key] = lerp(this.cur[key] ?? DEF[key], e[key], k);
    this.bl = lerp(this.bl, e.blush, k); this.cur.eye = e.eye; this.cur.mouth = e.mouth;
    this.blinkT -= dt; if (this.blinkT < 0) { this.blink = 1; this.blinkT = 2.2 + Math.random() * 4; if (Math.random() < 0.15) this.blinkT = 0.25; }
    if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * 7);
    if (this.talk > 0) { this.talk -= dt; this.mouthAnim = 0.5 + 0.5 * Math.sin(this.t * 22) * Math.sin(this.t * 6.9 + 1); } else this.mouthAnim = 0;
    this.pop = Math.max(0, this.pop - dt * 4);
    // a face shown as a plain canvas (HUD portrait) sizes its grid from its CSS box
    if (!this.decals && (this.domT -= dt) <= 0) { this.domT = 0.5; const w = this.c.isConnected ? this.c.clientWidth : 0; if (w > 0) this.fit(w / Math.max(1, Math.round(innerHeight / 540))); }
    this.redraw();
  }
  // redraw only when the pixel picture actually changes
  redraw(force = false) { const P = this.pose(), sig = this.sigOf(P); if (force || this.dirty || sig !== this.sig) { this.sig = sig; this.draw(P); this.dirty = false; } }
  // ---- level of detail: N = render pixels across the decal at its centre
  fit(N) {
    const want = N * 0.92; let i = TIERS.length - 1; while (i > 0 && TIERS[i] > want) i--;
    const T = Math.min(TIERS[i], this.maxRes);
    if (T === this.res) { this.lodN = 0; return false; }
    if (this.fitted) { // hysteresis: step up only when clearly above the tier, down only when clearly below the current grid
      if (T > this.res ? want < T * 1.04 : want > this.res * 0.94) { this.lodN = 0; return false; }
      if (++this.lodN < 3) return false;
    }
    this.fitted = true; this.lodN = 0; this.setRes(T); return true;
  }
  setRes(n) {
    if (n === this.res) return; this.res = n; this.c.width = this.c.height = n;
    this.img = this.g.createImageData(n, n); this.buf = new Uint32Array(this.img.data.buffer);
    this.tex.dispose(); this.dirty = true; // texture storage is immutable: re-allocate at the new size on next upload
  }
  // the quantised pixel state (everything draw() depends on)
  pose() {
    const c = this.cur, e = this.params(), o = this.opt, G0 = this.res, u = G0 / 100, q = (v) => Math.round(v * 12) / 12;
    const wide = q(c.wide), rx = 6.8 * u * o.eyeSize * (1 + wide * 0.12), ry = 8 * u * o.eyeSize * (1 + wide * 0.15);
    const eye = e.eye, mouth = e.mouth, chomp = e.chomp ? Math.floor(this.t * 10) % 2 : -1;
    const talk = this.talk > 0 ? (this.mouthAnim > 0.62 ? 2 : this.mouthAnim > 0.28 ? 1 : 0) : -1;
    const blink = eye === 'dot' ? (this.blink > 0.62 ? 2 : this.blink > 0.22 ? 1 : 0) : 0;
    const LX = clamp(this.lookX, -1, 1), LY = clamp(this.lookY, -1, 1);
    const anim = ANIM_FX.has(e.fx) || eye === 'spiral' || eye === 'heart' ? Math.floor(this.t * 6) % 4 : 0;
    return {
      G: G0, u, rx, ry, tgt: this.target, eye, mouth, talk, chomp, blink, anim, fx: e.fx, teeth: e.teeth,
      lx: Math.round(LX * 3.4 * u), ly: Math.round(-LY * 2.4 * u),
      pdx: Math.round(clamp(LX * 0.42 + c.gazeX * 0.5, -0.62, 0.62) * rx), pdy: Math.round(clamp(-LY * 0.3 + c.gaze * 0.32, -0.45, 0.45) * ry),
      smile: q(c.smile), open: q(c.open), lid: q(c.lid), tilt: q(c.tilt), low: q(c.low), pup: q(c.pup), brow: q(c.brow), ba: q(c.ba), basym: q(c.basym), wide, tongue: q(c.tongue),
      blush: q(Math.max(this.bl, c.blush || 0)), paint: o.paint, soldier: o.soldier,
    };
  }
  sigOf(P) { return [P.G, P.tgt, P.talk, P.chomp, P.blink, P.anim, P.lx, P.ly, P.pdx, P.pdy, P.smile, P.open, P.lid, P.tilt, P.low, P.pup, P.brow, P.ba, P.basym, P.wide, P.tongue, P.blush, P.paint, P.soldier].join('|'); }
  state() { return this.sigOf(this.pose()).split('|'); }

  // ================================================================ drawing
  draw(P = this.pose()) {
    G = P.G; B = this.buf; B.fill(0);
    const o = this.opt, u = P.u, cx = (G >> 1) + P.lx, ey = Math.round(44 * u) + P.ly, rx = P.rx, ry = P.ry;
    const gap = Math.round(Math.max(14 * u * o.eyeGap + Math.max(0, o.eyeGap - 1) * 30 * u, rx + 3.4 * u)), my = Math.round((62 + o.mouthY * 0.39) * u) + P.ly; // mouthY: legacy 1/256-face units
    const S = { P, u, rx, ry, cx, ey, my, gap, L: frame(cx - gap, ey, 1), R: frame(cx + gap, ey, -1), M: frame(cx, my, 1) };
    this.drawPaint(S); this.drawCheeks(S); if (o.scar) this.drawScar(S, false);
    this.drawEye(S, S.L); this.drawEye(S, S.R);
    this.drawBrow(S, S.L); this.drawBrow(S, S.R); if (o.scar) this.drawScar(S, true);
    if (o.nose) this.drawNose(S);
    this.drawMouth(S); if (o.mustache) this.drawStache(S);
    this.drawFx(S);
    this.g.putImageData(this.img, 0, 0); this.tex.needsUpdate = true;
  }
  // ---- eyes
  drawEye(S, F) {
    const { P, u, rx, ry } = S, pal = this.pal, o = this.opt, ink = pal.ink, lw = G >= 104 ? 3 : G >= 44 ? 2 : 1, X1 = Math.max(0.6, rx - 0.5);
    let mode = P.eye; if (mode === 'shut') mode = P.smile > 0.2 ? 'happy' : 'closed'; if (mode === 'dot' && P.blink === 2) mode = 'closed';
    if (mode === 'happy') return curve(F, -X1, X1, (X) => ry * 0.3 - ry * 0.95 * (1 - (X / rx) ** 2), lw, ink); // ^ ^
    if (mode === 'closed') { // relaxed closed lid (U), lashes hang from the outer half
      const f = (X) => ry * 0.22 + ry * 0.3 * (1 - (X / rx) ** 2); curve(F, -X1, X1, f, lw, ink);
      if (G >= 56) for (const t of [-0.55, -0.9]) { const k = Math.floor(t * rx), j = Math.round(f(k + 0.5)) + ((lw - 1) >> 1) + 1; plot(F, k, j, ink); if (G >= 96) plot(F, k - 1, j + 1, ink); }
      return;
    }
    if (mode === 'squeeze') { const f = (a) => (X) => a * ry * 0.78 * (1 - (X + rx) / (1.85 * rx)); curve(F, -X1, rx * 0.85, f(-1), lw, ink); curve(F, -X1, rx * 0.85, f(1), lw, ink); return; } // > <
    if (mode === 'x') { const t = G >= 64 ? 2 : 1, k = (ry * 0.85) / rx; curve(F, -X1, X1, (X) => X * k, t, ink); curve(F, -X1, X1, (X) => -X * k, t, ink); return; }
    if (mode === 'heart') return this.heartEye(S, F);
    // open eye (and the spiral sclera)
    const spiral = mode === 'spiral', dot = !spiral && rx < 1.6, m = MS[0];
    const lid = spiral ? 0 : Math.max(P.lid, P.blink === 1 ? 0.6 : 0), tilt = spiral ? 0 : P.tilt, low = spiral ? 0 : P.low;
    const ex = dot ? Math.max(1.05, rx * 1.1) : rx, ey = dot ? Math.max(1.05, ry) : ry;
    const lidY = (X) => ey * (-1.25 + 2.3 * lid + tilt * 0.6 * clamp(X / ex, -1, 1)), lowY = (X) => ey * (1.25 - 2.1 * low * (1 - 0.5 * (X / ex) ** 2));
    region(m, F, -ex, ex, -ey, ey, (X, Y) => (X / ex) ** 2 + (Y / ey) ** 2 <= 1 && Y >= lidY(X) && Y <= lowY(X));
    if (!m.n) return curve(F, -X1, X1, (X) => clamp(lidY(X), -ey * 0.5, ey * 0.6), lw, ink); // lidded shut
    if (dot) { // tiny face: solid eye + one glint
      m.fill(pal.pupil); if (m.n >= 4 && !o.germ) { let x = m.r; for (let xx = m.l; xx <= m.r; xx++) if (m.has(xx, m.top)) { x = xx; break; } put(x, m.top, pal.hi); }
      return;
    }
    const skull = o.paint === 'skull';
    m.fill(pal.white);
    if (G >= 60) m.each((x, y) => { if (!m.has(x, y - 1) && m.has(x, y + 1) && m.has(x, y + 2)) put(x, y, pal.whiteSh); }); // lid shadow
    if (o.germ && G >= 72 && (P.tgt === 'angry' || P.tgt === 'evil')) for (const j of [-0.15, 0.2]) for (let k = -Math.ceil(rx); k < -rx * 0.45; k++) { const x = ax(F, k), y = F.cy + Math.round(j * ry + (k + rx) * 0.3 * Math.sign(j)); if (m.has(x, y)) put(x, y, pal.bshot); }
    if (spiral) {
      const turns = G >= 64 ? 2.2 : 1.5, ph = P.anim / 4;
      m.each((x, y) => { const X = lx(F, x), Y = y - F.cy + 0.5, r = Math.sqrt((X / rx) ** 2 + (Y / ry) ** 2), v = r * turns + Math.atan2(Y, X) / (Math.PI * 2) + ph; if (v - Math.floor(v) < 0.36 || r < 0.18) put(x, y, ink); });
    } else {
      const pr = clamp(rx * 0.74 * P.pup, 1, rx * 0.98), pX = F.s * P.pdx, pY = P.pdy, col = G >= 44 && pr >= 2.2, pc = pr * 0.56;
      m.each((x, y) => {
        const X = lx(F, x) - pX, Y = y - F.cy + 0.5 - pY, d2 = X * X + Y * Y; if (d2 > pr * pr) return;
        let c = col ? pal.iris : pal.pupil;
        if (col) { if (o.germ ? Math.abs(X) <= Math.max(0.5, pr * 0.2) && Math.abs(Y) <= pr * 0.9 : d2 <= pc * pc) c = pal.pupil; else if ((G >= 64 && d2 > (pr - 1) * (pr - 1)) || Y < -pr * 0.55) c = pal.irisDk; }
        put(x, y, c);
      });
      // highlights sit in the same screen corner (upper-left) in both eyes
      const big = P.tgt === 'joy' || P.tgt === 'love' || P.fx === 'well', hs = Math.max(1, Math.round(pr * (big ? 0.52 : 0.4))), hc = skull ? pal.hiSk : pal.hi;
      if (!(o.germ && pr < 2)) block(m, F.cx + Math.round(P.pdx - pr * 0.4 - hs / 2), F.cy + Math.round(P.pdy - pr * 0.42 - hs / 2), hs, hs, hc);
      if (G >= 60 && pr >= 2.6) { const h2 = Math.max(1, Math.round(pr * (big ? 0.28 : 0.2))); block(m, F.cx + Math.round(P.pdx + pr * 0.38 - h2 / 2), F.cy + Math.round(P.pdy + pr * 0.36 - h2 / 2), h2, h2, hc); }
      if (P.fx === 'well') m.each((x, y) => { if (!m.has(x, y + 1) || (G >= 64 && !m.has(x, y + 2))) put(x, y, pal.tear); }); // tears welling on the lower lid
    }
    const split = F.cy + ry * 0.25, soft = G >= 56;
    m.ring((x, y) => (soft && y > split ? pal.inkS : ink));
    // heavy upper lash line, carried one pixel past the outer corner
    const lwx = lw + (o.germ && G >= 48 ? 1 : 0), outX = F.s > 0 ? m.l - 1 : m.r + 1;
    if (lwx > 1) {
      // top contour with 1-2px spikes opened away (a slanted lid meets the ellipse in a sharp tip -> stub)
      const n = m.r - m.l + 1, T = [], E = [];
      for (let i = 0; i < n; i++) T.push(m.colTop(m.l + i) ?? 1e9);
      for (let i = 0; i < n; i++) E.push(Math.max(T[i], T[Math.max(0, i - 1)], T[Math.min(n - 1, i + 1)]));
      for (let i = 0; i < n; i++) {
        const t = i > 0 && i < n - 1 ? Math.min(E[i - 1], E[i], E[i + 1]) : T[i];
        if (t < 1e9) for (let r = 2; r <= lwx; r++) put(m.l + i, t - r, ink);
      }
      const t = m.colTop(F.s > 0 ? m.l : m.r); for (let r = 1; r < lwx; r++) put(outX, t - r, ink);
    }
    if (o.lashes) { // outer flicks
      const t = m.colTop(F.s > 0 ? m.l : m.r) - lwx + 1, len = Math.max(1, Math.round(1.7 * u)), d = -F.s;
      for (let i = 1; i <= len; i++) put(outX + d * i, t - i, ink);
      if (G >= 48) { const x2 = outX - d * Math.max(2, Math.round(rx * 0.45)), t2 = m.colTop(clamp(x2, m.l, m.r)) - lwx + 1; for (let i = 1; i <= len; i++) put(x2 + d * Math.round(i * 0.6), t2 - i, ink); }
    }
  }
  heartEye(S, F) {
    const { P, rx, ry } = S, pal = this.pal, m = MS[0], k = 1.22 * (P.anim % 2 ? 1.08 : 1), hx = rx * k, hy = ry * k;
    region(m, F, -hx * 1.2, hx * 1.2, -hy * 1.2, hy * 1.1, (X, Y) => { const x = X / (hx * 0.9), y = -Y / (hy * 0.92) + 0.12, a = x * x + y * y - 1; return a * a * a - x * x * y * y * y <= 0; });
    m.fill(pal.heart); m.ring(() => pal.ink);
    const h = Math.max(1, Math.round(hx * 0.32)); block(m, F.cx + Math.round(-hx * 0.62), F.cy + Math.round(-hy * 0.5), h, h, pal.heartHi);
  }
  // ---- brows: raise / angle / arch, tapered toward the outer end
  drawBrow(S, F) {
    const { P, u, rx, ry } = S, o = this.opt, right = F.s < 0;
    const ba = P.ba - (right ? P.basym * 0.7 : 0), bh = P.brow + (right ? P.basym : -P.basym * 0.4);
    if (!o.brows && !o.germ && G < 36 && Math.abs(ba) < 0.45 && bh < 0.45) return;
    const bold = o.brows || o.germ, th = bold ? Math.max(1, Math.round(2.3 * u * (o.brows ? o.browThick : 1.3))) + (o.germ && G >= 48 ? 1 : 0) : Math.max(1, Math.round(1.25 * u));
    const Xi = rx * 0.9, Xo = -rx * 1.2, base = -ry - Math.max(1.5, 3.4 * u) - th * 0.5 - bh * ry * 0.5;
    const arch = o.germ ? 0 : Math.max(0, 1 - Math.abs(ba)) * ry * 0.28, T = (X) => (X - Xo) / (Xi - Xo);
    const yb = (X) => { const t = T(X); return base + ba * ry * 0.62 * (t - 0.42) - arch * 4 * t * (1 - t); };
    if (th <= 2) return curve(F, Xo + 0.5, Xi - 0.5, yb, th, this.pal.ink);
    // taper toward the tail from the underside: the top edge stays one clean line
    const tf = (X) => th * (0.5 + 0.5 * clamp(T(X) * 1.6, 0, 1)), h0 = (th - 1) >> 1;
    curve(F, Xo + 0.5, Xi - 0.5, (X) => Math.round(yb(X)) - h0 + ((Math.max(1, Math.round(tf(X))) - 1) >> 1), th, this.pal.ink, tf);
  }
  drawNose(S) {
    const { u, cx, ey, ry } = S, pal = this.pal, y = ey + Math.round(ry + 2.4 * u);
    if (G < 56) { put(cx - 1, y, pal.inkS); put(cx, y, pal.inkS); } else { const w = 1.8 * u; sym(frame(cx, y), w, (X) => -0.9 * u * (X / w) ** 2, 1, pal.inkS); }
  }
  // ---- mouth
  drawMouth(S) {
    const { P, u, M } = S, o = this.opt, pal = this.pal, ink = pal.ink;
    let mode = P.mouth, op = P.open, s = P.smile, teeth = P.teeth, tongue = P.tongue;
    if (P.talk >= 0) { // talking: closed mouths flap open, open ones pulse
      if (CLOSED.has(mode)) { if (P.talk > 0) { mode = s < -0.2 ? 'wail' : 'grin'; op = P.talk === 1 ? 0.28 : 0.55; teeth = teeth || (o.germ ? 'fang' : 'top'); tongue = 0.6; } }
      else op *= [0.35, 0.7, 1][P.talk];
    }
    if (mode === 'chomp') { if (P.chomp === 0) { mode = 'grit'; op = 0.1; s = 0.3; } else mode = 'bite'; }
    if (CLOSED.has(mode) || op < 0.06) return this.closedMouth(S, CLOSED.has(mode) ? mode : s < -0.15 ? 'droop' : 'line', s, tongue);
    const m = MS[1]; let hw, yU, yL;
    switch (mode) {
      case 'wail': { hw = (7.4 + 2.6 * op) * u; const H = 12.5 * u * op, cd = 2.4 * u * Math.abs(s); yU = (X) => cd * (X / hw) ** 2 - H * 0.5 * (1 - (X / hw) ** 2); yL = (X) => cd * (X / hw) ** 2 + H * 0.42 * Math.max(0, 1 - (X / hw) ** 2) ** 0.6; break; }
      case 'o': { const r1 = (2.8 + 2.9 * op) * u, r2 = (2.6 + 4.6 * op) * u, c = r2 * 0.25, e = (X) => r2 * Math.sqrt(Math.max(0, 1 - (X / r1) ** 2)); hw = r1; yU = (X) => c - e(X); yL = (X) => c + e(X); break; }
      case 'grit': { hw = (8.8 + 1.8 * op) * u; const Ht = Math.max(2.2, (3 + 6 * op) * u), cs = -s * 2 * u, pf = (X) => Math.max(0, 1 - Math.abs(X / hw) ** 6) ** 0.5; yU = (X) => cs * (X / hw) ** 2 - Ht * 0.5 * pf(X); yL = (X) => cs * (X / hw) ** 2 + Ht * 0.5 * pf(X); teeth = teeth === 'fang' ? 'fgrit' : 'grit'; break; }
      case 'bite': { hw = 7.8 * u; const r = 7.2 * u, e = (X) => Math.sqrt(Math.max(0, 1 - (X / hw) ** 2)); yU = (X) => -r * 0.5 * e(X); yL = (X) => r * 0.85 * e(X); teeth = teeth === 'fang' ? 'fang' : 'both'; break; }
      default: { hw = (9.4 + 2.6 * op) * u * (teeth === 'fang' ? 1.08 : 1); const H = 11.5 * u * op, cu = 2.4 * u * s; yU = (X) => -cu * Math.abs(X / hw) ** 3; yL = (X) => yU(X) + H * Math.max(0, 1 - (X / hw) ** 2) ** 0.75; if (teeth === 'clench') teeth = 'cgrit'; }
    }
    region(m, M, -hw, hw, -13 * u - 2, 15 * u + 2, (X, Y) => Math.abs(X) < hw && Y > yU(X) && Y < yL(X));
    if (m.n < 4 || m.bot - m.top < 1) return this.closedMouth(S, s < -0.15 ? 'droop' : 'line', s, 0);
    const th = Math.max(1, Math.round(1.8 * u)), tw = Math.max(2, 2 * Math.round(1.4 * u)), sep = G >= 40 ? Math.max(2, Math.round(2.8 * u)) : 0;
    const H0 = yL(0) - yU(0), trx = hw * 0.5, tr_y = Math.max(1, H0 * 0.36), tcy = yL(0) - tr_y * 0.75, fl = Math.max(1.5, 3.2 * u * Math.min(1, op + 0.35));
    m.each((x, y) => {
      const X = x - M.cx + 0.5, Y = y - M.cy + 0.5, a = Math.abs(X), yu = yU(X), yl = yL(X), h = yl - yu, dt = Y - yu, db = yl - Y;
      let c = G >= 56 && dt < h * 0.4 ? pal.mouthDk : pal.mouth;
      if (tongue > 0 && (X / trx) ** 2 + ((Y - tcy) / tr_y) ** 2 <= 1) c = G >= 72 && x === M.cx && Y < tcy ? pal.tongueDk : pal.tongue;
      switch (teeth) {
        case 'top': if (dt < th && h > th + 1) c = G >= 72 && th > 1 && dt >= th - 1 ? pal.teethSh : pal.teeth; break;
        case 'both': if (dt < th || (db < th && h > 2 * th + 0.8)) c = pal.teeth; break;
        case 'fang': { // jagged rows, longer canines
          const p = (a % tw) / tw, p2 = ((a + tw / 2) % tw) / tw, can = G >= 56 && Math.abs(a - hw * 0.55) < tw * 0.5 ? 1.5 : 1;
          if (dt < fl * (1 - Math.abs(2 * p - 1)) * can + 0.35 || db < fl * 0.75 * (1 - Math.abs(2 * p2 - 1)) + 0.35) c = pal.teeth; break;
        }
        case 'grit': case 'cgrit': case 'fgrit': { // clenched: all teeth, bite line, gaps
          c = pal.teeth; const mid = (yu + yl) / 2 + (teeth === 'fgrit' ? (0.5 - Math.abs(2 * ((a % tw) / tw) - 1)) * Math.min(h * 0.5, 2.2 * u) : 0);
          if (h >= 2.5 && Math.floor(Y) === Math.floor(mid)) c = G >= 48 ? pal.mouthDk : pal.ink;
          else if (sep && teeth !== 'fgrit' && h >= 2.5 && Math.floor(a) % sep === sep - 1) c = pal.teethSh;
          break;
        }
      }
      put(x, y, c);
    });
    m.ring(() => ink);
    if (G >= 72 && (mode === 'grin' || mode === 'o' || mode === 'bite')) for (let x = m.l; x <= m.r; x++) { const b = m.colBot(x); if (b !== null && Math.abs(x - M.cx + 0.5) < hw * 0.5 && isEmpty(x, b + 2)) put(x, b + 2, pal.lip); } // lower lip
    if (mode === 'grin' && s > 0.6 && G >= 56) { const k = Math.ceil(hw), j = Math.round(-2.4 * u * s) - 1; plot(frame(M.cx, M.cy, 1), k, j, ink); plot(frame(M.cx, M.cy, -1), k, j, ink); } // dimples
  }
  closedMouth(S, mode, s, tongue) {
    const { P, u, M } = S, pal = this.pal, ink = pal.ink, lt = G >= 88 ? 2 : 1, d = Math.max(1.3, 2.9 * u);
    if (mode === 'smirk') {
      const n = Math.max(2, Math.round(7.2 * u)), F = frame(M.cx + Math.round(1.6 * u), M.cy, 1), f = (X) => -s * d * 1.25 * Math.max(0, ((X + n) / (2 * n) - 0.45) / 0.55) ** 1.6;
      curve(F, -n, n, f, lt, ink, lt > 1 ? (X) => (Math.abs(X) / n > 0.8 ? 1 : lt) : null);
      if (G >= 56 && s > 0.3) plot(F, n, Math.round(f(n - 0.5)) - 1, ink);
      return;
    }
    if (mode === 'wave') { const n = Math.max(3, Math.round(7.6 * u)), A = Math.max(0.75, 1.3 * u), ph = P.eye === 'spiral' ? (P.anim * Math.PI) / 2 : 0; return curve(M, -n, n, (X) => A * Math.sin((X / n) * Math.PI * 2 + ph) - s * d * 0.6 * (X / n) ** 2, lt, ink); }
    const n = Math.max(2, Math.round((mode === 'flat' ? 6 : mode === 'droop' || mode === 'wobble' ? 7 : 6.8 + 1.8 * Math.max(0, s)) * u));
    let f;
    if (mode === 'flat') f = () => 0;
    else if (mode === 'droop' || mode === 'wobble') f = (X) => -s * d * (mode === 'wobble' ? 1.35 : 1.15) * ((X + 0.5) / n) ** 2 + (mode === 'wobble' && G >= 40 ? Math.max(0.55, 0.7 * u) * Math.sin(((X + 0.5) / n) * Math.PI * 2.5) : 0);
    else f = (X) => -s * d * Math.max(0, ((X + 0.5) / n - 0.35) / 0.65) ** 1.5; // flat middle, corners lift
    if (tongue > 0.5) this.tongueOut(S, mode === 'lick');
    sym(M, n, f, lt, ink, lt > 1 ? (X) => ((X + 0.5) / n > 0.8 ? 1 : lt) : null);
    if (s > 0.6 && G >= 56) for (const sd of [1, -1]) plot(frame(M.cx, M.cy, sd), n, Math.round(f(n - 0.5)) - 1, ink); // smile creases
  }
  tongueOut(S, lick) {
    const { u, M } = S, pal = this.pal, m = MS[2], rx = Math.max(1.2, 2.3 * u), ry = Math.max(1.3, 2.6 * u), tx = M.cx + Math.round(lick ? 2.6 * u : 1.2 * u), ty = M.cy + Math.round(ry * 0.55);
    region(m, frame(tx, ty), -rx, rx, -ry * 0.6, ry, (X, Y) => (X / rx) ** 2 + (Y / ry) ** 2 <= 1 && Y > -ry * 0.55);
    m.fill(pal.tongue); if (G >= 72) m.each((x, y) => { if (x === tx && y < ty + ry * 0.3) put(x, y, pal.tongueDk); });
    m.ring((x, y) => (y > M.cy ? pal.ink : 0));
  }
  drawStache(S) {
    const { u, M } = S, pal = this.pal, m = MS[2], w = 10.5 * u, F = frame(M.cx, M.cy - Math.round(Math.max(1, 1.8 * u)));
    const top = (a) => -3.4 * u - 1.2 * u * (1 - (a / w) ** 2) - (a > 0.68 * w ? (a - 0.68 * w) * 1.5 : 0);
    const bot = (a) => -0.2 * u - 2 * u * (a / w) ** 2 - (a > 0.72 * w ? (a - 0.72 * w) * 1.9 : 0);
    region(m, F, -w, w, -10 * u - 1, 1, (X, Y) => { const a = Math.abs(X); return a < w && Y > top(a) && Y < bot(a) && !(a < 1 && Y > bot(a) - Math.max(1, u)); });
    m.fill(pal.st); if (G >= 64) m.each((x, y) => { const a = Math.abs(x - F.cx + 0.5), Y = y - F.cy + 0.5; if (Math.floor(a) % 3 === 1 && Y < top(a) + (bot(a) - top(a)) * 0.45) put(x, y, pal.stHi); });
    m.ring(() => pal.stDk);
  }
  // ---- cheeks: dithered blush (solid core when strong), hatch lines when very flushed
  drawCheeks(S) {
    const { P, u, rx, ry, L, R } = S, pal = this.pal, b = P.blush; if (b < 0.12) return;
    const bx = rx * 0.25, by = ry + 3.4 * u, brx = Math.max(1.5, 4.6 * u), bry = Math.max(1, 2 * u);
    for (const F of [L, R]) {
      const m = region(MS[2], F, -bx - brx, -bx + brx, by - bry, by + bry, (X, Y) => ((X + bx) / brx) ** 2 + ((Y - by) / bry) ** 2 <= 1);
      m.each((x, y) => { const X = lx(F, x) + bx, Y = y - F.cy + 0.5 - by, r = (X / brx) ** 2 + (Y / bry) ** 2; if ((b < 0.5 || r > 0.45) && (x + y) & 1) return; put(x, y, pal.blush); });
      if (b >= 0.6 && G >= 64) for (let i = -1; i <= 1; i++) { const k0 = Math.round(-bx + i * brx * 0.5), n = Math.max(2, Math.round(bry * 1.1)); for (let t = 0; t < n; t++) plot(F, k0 + t, Math.round(by + bry * 0.45) - t, pal.blushDk); }
    }
  }
  // ---- war paint (under the features)
  drawPaint(S) {
    const { P, u, rx, ry, L, R, M, cx, ey } = S, pal = this.pal, p = P.paint;
    if (p === 'stripes') for (const F of [L, R]) { // eye black: slanted smear under each eye, dry-brushed outer end
      const th = Math.max(2, Math.round(3.2 * u)), y0 = ry + Math.max(2, 2.4 * u), X0 = -rx * 1.3, X1 = rx * 0.95, m = MS[2];
      region(m, F, X0, X1, y0 - rx, y0 + th + rx, (X, Y) => { const t = (X - X0) / (X1 - X0), yy = y0 - 0.16 * X, h = th * Math.min(1, t * 6, (1 - t) * 6); return Y >= yy && Y < yy + Math.max(1, h) && !(G >= 56 && t < 0.25 && hash(Math.floor(X), Math.floor(Y)) < (0.25 - t) * 2.6); });
      m.each((x, y) => put(x, y, G >= 48 && !m.has(x, y + 1) && m.has(x, y - 1) ? pal.pnt2 : pal.pnt1));
    } else if (p === 'tiger') for (const F of [L, R]) { // three tapered stripes sweeping in from the face edge
      for (const [yk, sl, len] of [[-ry * 0.85, -0.36, 8], [ry * 0.3, -0.04, 10], [ry + 3.6 * u, 0.3, 8]]) {
        const Xe = -(rx + 1.4 * u), Xs = Xe - len * u, w = Math.max(1.5, 4 * u), m = MS[2];
        region(m, F, Xs, Xe, yk - w - len * u * 0.5, yk + w + len * u * 0.5, (X, Y) => { const t = (Xe - X) / (Xe - Xs); return t >= 0 && t <= 1 && Math.abs(Y - (yk + sl * (X - Xe) + 0.6 * u * Math.sin(t * Math.PI))) <= Math.max(0.5, (w * Math.sqrt(t)) / 2); });
        m.each((x, y) => put(x, y, G >= 56 && m.has(x - 1, y) && m.has(x + 1, y) && m.has(x, y - 1) && m.has(x, y + 1) ? pal.tig2 : pal.tig1));
      }
    } else if (p === 'skull') { // dark sockets, nose, bone jaw with teeth (the real mouth is drawn on top)
      for (const F of [L, R]) { const sx = rx + Math.max(1.2, 2.4 * u), sy = ry + Math.max(1.2, 2.2 * u); region(MS[2], F, -sx, sx, -sy, sy * 1.15, (X, Y) => (X / sx) ** 2 + (Y / (Y > 0 ? sy * 1.15 : sy)) ** 2 <= 1).fill(pal.sock); }
      const nw = Math.max(1, 2 * u), nh = Math.max(1.5, 2.8 * u), ny = ey + Math.round(ry + 1.6 * u);
      region(MS[2], frame(cx, ny), -nw, nw, 0, nh, (X, Y) => Math.abs(X) <= nw * (1 - Y / nh) + 0.3 && !(G >= 48 && Math.abs(X) < 0.6 && Y < nh * 0.35)).fill(pal.sock);
      const jw = 10.5 * u, jy = 2.4 * u, jh = 5.6 * u, tw = Math.max(2, Math.round(2.6 * u)), m = MS[2];
      region(m, M, -jw, jw, jy - jh, jy + jh, (X, Y) => (Math.abs(X) / jw) ** 4 + (Math.abs(Y - jy) / jh) ** 4 <= 1);
      m.each((x, y) => { const a = Math.abs(x - M.cx + 0.5), Y = y - M.cy + 0.5; put(x, y, Math.floor(a) % tw === tw - 1 && Math.abs(Y - jy * 0.5) < jh * 0.75 ? pal.boneLn : pal.bone); });
      m.ring(() => pal.sock);
    }
  }
  drawScar(S, over) { // across the right brow and eye; the second pass cuts the brow
    const { u, R, rx, ry, ey } = S, pal = this.pal, x0 = R.cx + rx * 0.55 + 1.2 * u, y0 = ey - ry - 8 * u, x1 = R.cx + rx * 0.05, y1 = ey + ry + 4.5 * u, w = G >= 64 ? 2 : 1, st = Math.max(3, Math.round(3.2 * u));
    for (let y = Math.floor(y0); y <= (over ? ey - ry - 1 : y1); y++) {
      const x = Math.round(x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)); for (let i = 0; i < w; i++) put(x + i, y, pal.scar);
      if (!over && G >= 56 && (y - Math.floor(y0)) % st === 1) { put(x - 1, y, pal.stitch); put(x + w, y, pal.stitch); }
    }
  }
  drop(x, y, r) { // tear / sweat drop, tip up
    const pal = this.pal, m = MS[3];
    region(m, frame(x, y), -r - 0.5, r + 0.5, -r * 2.6, r + 0.5, (X, Y) => X * X + Y * Y <= r * r || (Y < 0 && Y > -r * 2.5 && Math.abs(X) < r * (1 + Y / (r * 2.5))));
    m.fill(pal.tear); if (G >= 48) m.ring(() => pal.tearDk);
    const h = Math.max(1, Math.round(r * 0.45)); block(m, x - Math.round(r * 0.6), y - Math.round(r * 0.3), h, h, pal.tearHi);
  }
  drawFx(S) {
    const { P, u, rx, ry, L, R, ey, cx, my } = S, pal = this.pal, a = P.anim, sc = Math.max(1, Math.round(u * 0.85));
    switch (P.fx) {
      case 'stream': for (const F of [L, R]) { // tear streams from the squeezed eyes, highlight beads running down
        const w = Math.max(1, Math.round(1.7 * u)), j0 = Math.round(ry * 0.55), j1 = Math.min(G - 2 - F.cy, Math.round(ry + 15 * u));
        for (let j = j0; j <= j1; j++) { const k0 = Math.round(-rx * 0.45 - (j - j0) * 0.12 - w / 2); for (let i = 0; i < w; i++) plot(F, k0 + i, j, (G >= 40 && (j + a * 2) % 5 === 0) || (i === 0 && w > 1 && G >= 56) ? pal.tearHi : pal.tear); }
      } break;
      case 'well': this.drop(L.cx - Math.round(rx * 0.3), ey + Math.round(ry + 2 * u + a * 1.2 * u), Math.max(1, 1.5 * u)); break;
      case 'sick': {
        const sx = rx * 1.15, sy = Math.max(1.5, 2.8 * u), sc0 = ry + 1.2 * u;
        for (const F of [L, R]) region(MS[2], F, -sx, sx, sc0 - sy, sc0 + sy, (X, Y) => (X / sx) ** 2 + ((Y - sc0) / sy) ** 2 <= 1).each((x, y) => { if (((x + y) & 1) === 0 && isEmpty(x, y)) put(x, y, pal.sick); });
      } // falls through: sick also sweats
      // eslint-disable-next-line no-fallthrough
      case 'sweat': if (G >= 32) this.drop(L.cx - Math.round(rx + 2.6 * u), ey - Math.round(ry + 1.2 * u) + (a >> 1), Math.max(1, 1.7 * u)); break;
      case 'joytear': if (G >= 40) for (const F of [L, R]) this.drop(ax(F, -Math.ceil(rx) - 1), ey + Math.round(ry * 0.35), Math.max(0.9, 1.1 * u)); break;
      case 'vein': if (G >= 40) stamp(R.cx + Math.round(rx + 1.6 * u), ey - Math.round(ry + 5.5 * u), VEIN, sc, { x: pal.vein }); break;
      case 'sparkle': if (G >= 40) stamp(R.cx + Math.round(rx + 2.4 * u), ey - Math.round(ry + 2 * u), SPARK[Math.min(2, (G >= 80 ? 1 : 0) + (a & 1))], Math.max(1, Math.round(u * 0.6)), { x: pal.spark, o: pal.hi }); break;
      case 'drool': if (G >= 40) { const x = cx + Math.round(2.6 * u), y0 = my + Math.round(1.6 * u), n = Math.max(1, Math.round((1.2 + (a % 3) * 0.8) * u)), w = Math.max(1, Math.round(1.1 * u)); for (let j = 0; j < n; j++) for (let i = 0; i < w; i++) put(x + i, y0 + j, j === n - 1 ? pal.tearHi : pal.tear); } break;
    }
  }
}

// ---------------------------------------------------------------- decal
// Low-poly curved decal hugging the front of the body. u ~ longitude, v ~ latitude over equal spans, so texels are square
// at the centre. Nearest filtering, no mipmaps; the face picks its pixel grid from this decal's projected size every
// render (one art pixel >= one render pixel: never blurred, never aliased), with hysteresis so it rarely re-allocates.
const _p = new THREE.Vector3(), _vp = new THREE.Vector4();
function footprint(renderer, camera, mesh, R, arc) {
  renderer.getCurrentViewport(_vp); const H = _vp.w; if (!H) return 0;
  const e = mesh.matrixWorld.elements, s = Math.sqrt(Math.hypot(e[0], e[1], e[2]) * Math.hypot(e[4], e[5], e[6]));
  if (camera.isOrthographicCamera) return (arc * s * H * camera.zoom) / Math.max(1e-6, camera.top - camera.bottom);
  if (!camera.isPerspectiveCamera) return 0;
  _p.set(0, 0, R).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse); const z = -_p.z; if (z < 0.05) return 0;
  return (arc * s * H * camera.zoom) / (2 * z * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}
export function faceDecal(face, R = 1.0, span = 1.25) {
  const geo = new THREE.SphereGeometry(R, 12, 10, Math.PI / 2 - span / 2, span, Math.PI / 2 - span / 2, span); // centered on +Z
  const mat = new THREE.MeshBasicMaterial({ map: face.tex, transparent: true, alphaTest: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 6; face.decals++;
  m.onBeforeRender = (renderer, scene, camera) => { const N = footprint(renderer, camera, m, R, R * span); if ((N > 0 && face.fit(N)) || face.dirty) face.redraw(true); };
  return m;
}
