// GENE LATTICE — the 3D skill tree the LOADOUT screen bolts onto the lab wall around PHAGOO (ported from Limbo Phobia's research
// lattice, research/lattice.ts, re-lit for a bright lab). The specimen floats in a petri well at the heart of a pale phosphor board
// framed in worn steel. Every body part (PARTS, data-driven) is a BRANCH block grown out of a steel bus: wing rows left and right of
// the specimen, a lit bus conduit along each row's header band, a branch HUB drum dropping off it, then the genes in tier columns.
// A gene is a SOCKET: a bolted worn-steel plate, a cut-corner frame and a shelf strip lit by state, a brass turntable on the shelf
// and a slowly turning 3D model of what it unlocks (a voxel extrusion of the gene's hand-pixeled icon).
//   locked = dark exhibit behind a steel cage with a brass padlock (a prior gene or skill is missing)
//   poor   = cage gone, dim exhibit, brown frame (affordable later)
//   ready  = amber frame + strip pulsing, lit exhibit                         (can express now)
//   owned  = green frame + strip, lit exhibit, green beads in its conduit
//   sealed = cage + hazard strap (chapter-II branches until the Gum Breach is cleared)
// Prerequisites are square steel conduits with a core strip (dead / fed / open / owned) and beads flowing in them; expressing a
// gene sends a charge from the specimen down the bus to the socket. A READER GANTRY (an XY plotter: rails top and bottom, a
// truss beam, a head with a CRT demo monitor, an LCD readout and an EXPRESS lever) drives to the inspected gene; the demo screen
// shows PHAGOO using it (genomeDemo.js renders into setScreen()). Owner: SKILLTREE.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as IC from './icons3d.js';
import { S, slots, canAfford, hasSkill } from '../game/state.js';
import { PARTS, MUTATIONS } from '../game/data.js';
import { clamp, lerp, rand, TAU } from '../core/math.js';

// ---------------------------------------------------------------- scale (rig-local units; the cell sits at 0,0,0)
export const TEX = 40;                        // board texels per rig unit = icon sprite px per unit at zoom 1
export const Z_BOARD = -1.6;                  // the phosphor glass
export const Z_FACE = Z_BOARD + 0.4;          // exhibit plane: the camera rests on whole-pixel scales of it
const PLATE = 0.92, COL = 1.4, ROW = 1.3, HB = 0.95, SPINE = 2.05, BGAP = 0.6, RGAP = 0.4;
const VOX = 1 / TEX;                          // one icon pixel = one board texel
const Z_PIPE = Z_BOARD + 0.075;               // conduit centre
export const READ_K = 2;                      // the reader's screens are pixel-exact at this zoom
export const HEAD = { w: 2.8, h: 3.5, scrW: 2.4, scrH: 1.8, scrY: 0.71, roW: 2.4, roH: 0.875, roY: -0.79, z: Z_BOARD + 1.0, d: 0.3 };
export const RO_PX = [Math.round(HEAD.roW * TEX * READ_K), Math.round(HEAD.roH * TEX * READ_K)]; // readout canvas (192 x 70)
export const SCR_PX = [Math.round(HEAD.scrW * TEX * READ_K), Math.round(HEAD.scrH * TEX * READ_K)]; // demo screen (192 x 144)

// ---------------------------------------------------------------- branches (data-driven from PARTS; known ones get their colours)
const KNOWN = [
  ['gun', '#e0903e'], ['arms', '#da7758'], ['shield', '#6fa3c6'], ['membrane', '#d9ab4c'], ['vessel', '#62b8a6'], ['nucleus', '#b9a46a'],
  ['stomach', '#89bd5a'], ['flagella', '#4fb09c'], ['mito', '#d7848f', 'ch2'], ['lysosome', '#8fbf62', 'ch2'], ['granules', '#cd6c4a', 'ch2'],
];
const CYCLE = ['#6fa3c6', '#da7758', '#4fb09c', '#d9ab4c', '#89bd5a', '#cd6c4a'];
const NAMES = { membrane: 'MEMBRANE', arms: 'PSEUDOPODS', flagella: 'FLAGELLA', stomach: 'VACUOLE', nucleus: 'NUCLEUS', shield: 'SHIELD', granules: 'GRANULES', lysosome: 'LYSOSOME', mito: 'MITOCHONDRIA', gun: 'AB-47 BLASTER', vessel: 'SOUL VESSEL' };
export const partName = (pk) => NAMES[pk] || String(PARTS[pk]?.name || pk).toUpperCase();
export const BAYS = []; export const BAY = {};
function readBays() {
  BAYS.length = 0; for (const k of Object.keys(BAY)) delete BAY[k];
  const seen = new Set(), add = (pk, col, ch2) => { if (!PARTS[pk] || seen.has(pk)) return; seen.add(pk); const b = { pk, col: PARTS[pk].color || col, ch2: !!ch2 || !!PARTS[pk].ch2, no: String(BAYS.length + 1).padStart(2, '0') }; BAYS.push(b); BAY[pk] = b; };
  for (const [pk, col, f] of KNOWN) add(pk, col, f === 'ch2');
  let i = 0; for (const pk of Object.keys(PARTS)) if (!seen.has(pk)) add(pk, CYCLE[i++ % CYCLE.length]);
}
readBays();
export const SOCK_KEYS = { active: ['Q', '2', '3'], passive: ['I', 'II', 'III'] };
export const ch2Open = () => !!(S.flags?.ch2 || S.flags?.boss1 || (S.chapter || 0) >= 2);
export const ch2Seen = () => BAYS.some((b) => b.ch2 && (PARTS[b.pk]?.nodes || []).some((n) => S.nodes?.[n.id]));
export const hatchShut = () => !ch2Open() && !ch2Seen();
const hasIcon = (n) => !!(n && IC.ICONS?.[n]);
export const nodeIconName = (pk, n) => [n?.icon, PARTS[pk]?.icon, pk === 'gun' ? 'wpn_ab_rifle' : null, 'part_' + pk].find(hasIcon) || n?.icon || PARTS[pk]?.icon;
export const partIconName = (pk) => [PARTS[pk]?.icon, 'part_' + pk, pk === 'gun' ? 'wpn_ab_rifle' : null].find(hasIcon) || PARTS[pk]?.icon;
export function findNode(id) { for (const pk of Object.keys(PARTS)) { const n = PARTS[pk].nodes?.find((q) => q.id === id); if (n) return { pk, n }; } return null; }

// ---------------------------------------------------------------- small utils
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };
const mixHex = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
let _grad = null;
function gradMap() { if (!_grad) { _grad = new THREE.DataTexture(new Uint8Array([84, 150, 205, 255]), 4, 1, THREE.RedFormat); _grad.magFilter = _grad.minFilter = THREE.NearestFilter; _grad.generateMipmaps = false; _grad.needsUpdate = true; } return _grad; }
function toon(color, o = {}) { const m = new THREE.MeshToonMaterial({ color, gradientMap: gradMap(), ...o }); m.fog = false; return m; }
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, fog: false, ...o });
function tex(c, rep = false) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylZ = (r, h, seg, x = 0, y = 0, z = 0, rot = 0) => new THREE.CylinderGeometry(r, r, h, seg).rotateX(Math.PI / 2).rotateZ(rot).translate(x, y, z);
const merge = (list) => { const g = list.length ? mergeGeometries(list.map((q) => (q.index ? q.toNonIndexed() : q)), false) : null; return g || new THREE.BufferGeometry(); };
function mesh(geo, mat) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = false; return m; }
let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
const outBack = (u) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
// a square frame with cut corners (never rounded), s across, bar thickness t (Limbo's squareRing)
function squareRing(s, t) {
  const o = s / 2, i = o - t, c = t * 1.2;
  const sh = new THREE.Shape([[-o + c, -o], [o - c, -o], [o, -o + c], [o, o - c], [o - c, o], [-o + c, o], [-o, o - c], [-o, -o + c]].map(([x, y]) => new THREE.Vector2(x, y)));
  sh.holes.push(new THREE.Path([[-i, -i], [-i, i], [i, i], [i, -i]].map(([x, y]) => new THREE.Vector2(x, y))));
  return new THREE.ShapeGeometry(sh);
}
// the lock cage: top + bottom rail, five bars, anchored at its foot (it sinks into the shelf when the gene unlocks)
function cageGeo(w, h) {
  const p = [box(w, 0.04, 0.05, 0, 0.02, 0), box(w, 0.04, 0.05, 0, h - 0.02, 0), box(0.045, h, 0.05, -w / 2 + 0.022, h / 2, 0), box(0.045, h, 0.05, w / 2 - 0.022, h / 2, 0)];
  for (let i = 1; i < 5; i++) p.push(box(0.022, h - 0.06, 0.022, -w / 2 + (i * w) / 5, h / 2, 0.004));
  return merge(p);
}
function padlockGeo() { return merge([box(0.12, 0.1, 0.05, 0, 0, 0), box(0.022, 0.07, 0.02, -0.035, 0.075, 0), box(0.022, 0.07, 0.02, 0.035, 0.075, 0), box(0.092, 0.022, 0.02, 0, 0.1, 0), box(0.02, 0.035, 0.012, 0, -0.008, 0.028)]); }

// ---------------------------------------------------------------- painted textures (one texel = one board texel at zoom 1)
const PALX = { glass: '#e4f0e7', glass2: '#dbeadf', grid: '#d2e4d8', grid2: '#c2d9ca', ink: '#23282a', ink2: '#4a5356', ink3: '#7e8a85' };
function steelCanvas(w, h, { base = [197, 203, 204], bevel = true, wear = 1, seedK = 1 } = {}) {
  const c = cvs(w, h), g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data; seed = 31 * seedK + w * 7 + h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let k = 1 + (rnd() - 0.5) * 0.05 * wear; const i = (y * w + x) * 4;
    if (bevel) { if (x === 0 || y === 0) k = 1.12; else if (x === w - 1 || y === h - 1) k = 0.7; else if (x === 1 || y === 1) k *= 1.04; else if (x === w - 2 || y === h - 2) k *= 0.9; }
    d[i] = clamp(base[0] * k, 0, 255); d[i + 1] = clamp(base[1] * k, 0, 255); d[i + 2] = clamp(base[2] * k, 0, 255); d[i + 3] = 255;
  }
  // scratches and grime
  for (let s = 0; s < (w * h) / 90 * wear; s++) { let x = 2 + rnd() * (w - 4), y = 2 + rnd() * (h - 4); const a = rnd() * TAU, L = 2 + rnd() * 6, light = rnd() < 0.6; for (let j = 0; j < L; j++) { const X = Math.round(x), Y = Math.round(y), i = (Y * w + X) * 4; if (X > 1 && Y > 1 && X < w - 2 && Y < h - 2) { const f = light ? 1.1 : 0.84; d[i] = clamp(d[i] * f, 0, 255); d[i + 1] = clamp(d[i + 1] * f, 0, 255); d[i + 2] = clamp(d[i + 2] * f, 0, 255); } x += Math.cos(a); y += Math.sin(a); } }
  for (let s = 0; s < (w * h) / 260 * wear; s++) { const X = 2 + Math.floor(rnd() * (w - 4)), Y = 2 + Math.floor(rnd() * (h - 4)), i = (Y * w + X) * 4; d[i] = 168; d[i + 1] = 132; d[i + 2] = 96; } // rust specks
  g.putImageData(id, 0, 0); return c;
}
function hazardCanvas(w, h) { const c = cvs(w, h), g = c.getContext('2d'); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { g.fillStyle = y === 0 || y === h - 1 ? '#3d4549' : (((x + y) / 4) | 0) % 2 ? '#3d4549' : '#ebb43c'; g.fillRect(x, y, 1, 1); } return c; }
// crisp pixel text: draw, then threshold the alpha (Alagard / PixelSans are pixel faces; no grey fringes)
function pixText(g, s, x, y, font, col, { align = 'left', outline = null, maxW = 0 } = {}) {
  s = String(s ?? ''); if (!s) return 0;
  const tc = cvs(4, 4), t = tc.getContext('2d'); t.font = font;
  if (maxW && t.measureText(s).width > maxW) { while (s.length > 1 && t.measureText(s + '.').width > maxW) s = s.slice(0, -1); s += '.'; }
  const w = Math.ceil(t.measureText(s).width) + 4, fs = parseInt(font.match(/(\d+)px/)?.[1] || 16, 10), h = Math.ceil(fs * 1.5) + 4;
  tc.width = w; tc.height = h; t.font = font; t.textBaseline = 'top'; t.fillStyle = '#000'; t.fillText(s, 2, 2);
  const d = t.getImageData(0, 0, w, h).data, on = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) on[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  const x0 = Math.round(align === 'center' ? x - (w - 4) / 2 : align === 'right' ? x - (w - 4) : x) - 2, y0 = Math.round(y) - 2;
  const W = g.canvas.width, H = g.canvas.height, rx = Math.max(0, x0), ry = Math.max(0, y0), rw = Math.min(W, x0 + w) - rx, rh = Math.min(H, y0 + h) - ry; if (rw <= 0 || rh <= 0) return w - 4;
  const out = g.getImageData(rx, ry, rw, rh), od = out.data, cc = new THREE.Color(col), oc = outline && new THREE.Color(outline);
  const put = (X, Y, c) => { X -= rx; Y -= ry; if (X < 0 || Y < 0 || X >= rw || Y >= rh) return; const i = (Y * rw + X) * 4; od[i] = c.r * 255; od[i + 1] = c.g * 255; od[i + 2] = c.b * 255; od[i + 3] = 255; };
  if (oc) for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { if (on[yy * w + xx]) continue; let n = 0; for (let k = 0; k < 8 && !n; k++) { const ax = xx + [1, -1, 0, 0, 1, 1, -1, -1][k], ay = yy + [0, 0, 1, -1, 1, -1, 1, -1][k]; if (ax >= 0 && ay >= 0 && ax < w && ay < h && on[ay * w + ax]) n = 1; } if (n) put(x0 + xx, y0 + yy, oc); }
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) if (on[yy * w + xx]) put(x0 + xx, y0 + yy, cc);
  g.putImageData(out, rx, ry); return w - 4;
}
function textW(s, font) { const t = cvs(2, 2).getContext('2d'); t.font = font; return Math.ceil(t.measureText(s).width); }
export const FONT_T = "16px 'Alagard', 'NarrowPixel', monospace", FONT_S = "11px 'PixelSans', 'QuestSquare', monospace";
let fontsReady = false; const fontWait = [];
if (typeof document !== 'undefined' && document.fonts?.load) Promise.all([document.fonts.load(FONT_T), document.fonts.load(FONT_S)]).then(() => { fontsReady = true; fontWait.splice(0).forEach((f) => f()); }, () => {});
const onFonts = (f) => (fontsReady ? f() : fontWait.push(f));

// ---------------------------------------------------------------- exhibits: voxel extrusions of the 20 px icons (cached per icon)
const _vox = new Map();
export function voxelGeo(name) {
  if (_vox.has(name)) return _vox.get(name);
  let src = null; try { src = hasIcon(name) ? IC.getIconSprite(name, 0) : null; } catch {}
  if (!src?.width) { _vox.set(name, null); return null; }
  const N = src.width, M = src.height, g = cvs(N, M).getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0); const px = g.getImageData(0, 0, N, M).data;
  const op = (x, y) => x >= 0 && y >= 0 && x < N && y < M && px[(y * N + x) * 4 + 3] > 100;
  // half-depth: 1 voxel at the silhouette, up to 3 inside (a pillowed relief that reads as a solid object when it turns)
  const dist = new Int8Array(N * M).fill(-1), q = [];
  for (let y = 0; y < M; y++) for (let x = 0; x < N; x++) if (op(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !op(x + a, y + b))) { dist[y * N + x] = 0; q.push([x, y]); }
  for (let h = 0; h < q.length; h++) { const [x, y] = q[h]; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + a, Y = y + b; if (op(X, Y) && dist[Y * N + X] < 0) { dist[Y * N + X] = dist[y * N + x] + 1; q.push([X, Y]); } } }
  const H = (x, y) => (op(x, y) ? 1 + Math.min(2, Math.max(0, dist[y * N + x])) : 0);
  const P = [], Nn = [], C = [], col = new THREE.Color();
  const quad = (a, b, c, d, n, k) => { for (const v of [a, b, c, a, c, d]) { P.push(v[0], v[1], v[2]); Nn.push(n[0], n[1], n[2]); C.push(col.r * k, col.g * k, col.b * k); } };
  for (let y = 0; y < M; y++) for (let x = 0; x < N; x++) {
    const h = H(x, y); if (!h) continue; const i = (y * N + x) * 4; col.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, THREE.SRGBColorSpace);
    const X0 = (x - N / 2) * VOX, X1 = X0 + VOX, Y1 = (M / 2 - y) * VOX, Y0 = Y1 - VOX, Z = h * VOX;
    quad([X0, Y0, Z], [X1, Y0, Z], [X1, Y1, Z], [X0, Y1, Z], [0, 0, 1], 1);
    quad([X1, Y0, -Z], [X0, Y0, -Z], [X0, Y1, -Z], [X1, Y1, -Z], [0, 0, -1], 0.78);
    const wall = (hn, a, b, n, k) => { // a, b: the edge's two xy corners (CCW seen from outside)
      const z0 = hn * VOX; if (hn === 0) { quad([a[0], a[1], -Z], [b[0], b[1], -Z], [b[0], b[1], Z], [a[0], a[1], Z], n, k); return; }
      quad([a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], Z], [a[0], a[1], Z], n, k); quad([a[0], a[1], -Z], [b[0], b[1], -Z], [b[0], b[1], -z0], [a[0], a[1], -z0], n, k);
    };
    let hn;
    if ((hn = H(x + 1, y)) < h) wall(hn, [X1, Y0], [X1, Y1], [1, 0, 0], 0.86);
    if ((hn = H(x - 1, y)) < h) wall(hn, [X0, Y1], [X0, Y0], [-1, 0, 0], 0.86);
    if ((hn = H(x, y - 1)) < h) wall(hn, [X1, Y1], [X0, Y1], [0, 1, 0], 0.96);
    if ((hn = H(x, y + 1)) < h) wall(hn, [X0, Y0], [X1, Y0], [0, -1, 0], 0.7);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  geo.computeBoundingBox(); const bb = geo.boundingBox; geo.userData.minY = bb.min.y; _vox.set(name, geo); return geo;
}

// ---------------------------------------------------------------- layout: branch grids, wing rows, the centre column
function gridOf(nodes) {
  const by = Object.fromEntries(nodes.map((n) => [n.id, n])), dep = {};
  const df = (n, seen = new Set()) => { if (dep[n.id] != null) return dep[n.id]; if (seen.has(n.id)) return 0; seen.add(n.id); const rq = (n.req || []).map((r) => by[r]).filter(Boolean); return (dep[n.id] = rq.length ? 1 + Math.max(...rq.map((r) => df(r, seen))) : 0); };
  nodes.forEach((n) => df(n));
  const cols = []; nodes.forEach((n) => (cols[dep[n.id]] ||= []).push(n)); for (let i = 0; i < cols.length; i++) cols[i] ||= [];
  const W = Math.max(1, ...cols.map((c) => c.length)), row = {};
  const place = (list, want) => {
    const o = list.map((n, i) => ({ n, w: want(n, i) })).sort((a, b) => a.w - b.w); let prev = -1;
    for (const q of o) { q.r = Math.max(Math.round(q.w), prev + 1); prev = q.r; }
    for (let i = o.length - 1, nxt = W; i >= 0; i--) { o[i].r = Math.min(o[i].r, nxt - 1); nxt = o[i].r; }
    for (const q of o) row[q.n.id] = Math.max(0, q.r);
  };
  const mid = (len, i) => (W - len) / 2 + i, par = (n) => (n.req || []).filter((r) => row[r] != null && by[r]);
  cols.forEach((c, d) => place(c, (n, i) => { const ps = d ? par(n) : []; return ps.length ? ps.reduce((a, r) => a + row[r], 0) / ps.length : mid(c.length, i); }));
  for (let d = cols.length - 2; d >= 0; d--) place(cols[d], (n) => { const ks = cols[d + 1].filter((k) => (k.req || []).includes(n.id)); return ks.length ? ks.reduce((a, k) => a + row[k.id], 0) / ks.length : row[n.id]; });
  for (let d = 1; d < cols.length; d++) place(cols[d], (n) => { const ps = par(n); return ps.length ? ps.reduce((a, r) => a + row[r], 0) / ps.length : row[n.id]; });
  return { dep, row, D: cols.length, W, cols };
}
function layoutLattice() {
  const br = BAYS.map((b) => { const nodes = PARTS[b.pk].nodes || [], g = gridOf(nodes); return { b, pk: b.pk, nodes, ...g, w: 1.9 + (g.D - 1) * COL + PLATE / 2 + 0.1, h: g.W * ROW }; });
  // 2R bins (R wing rows a side), longest-first into the narrowest row; the gun pinned to the top right. R = best overview fit.
  let best = null;
  for (let R = 1; R <= 6; R++) {
    const bins = Array.from({ length: 2 * R }, (_, i) => ({ side: i < R ? 1 : -1, row: i % R, list: [], w: -BGAP }));
    const add = (b, x) => { b.list.push(x); b.w += x.w + BGAP; };
    const gun = br.find((x) => x.pk === 'gun'); if (gun) add(bins[0], gun);
    for (const x of br.filter((q) => q !== gun).sort((a, b) => b.w - a.w || BAYS.indexOf(a.b) - BAYS.indexOf(b.b))) add(bins.reduce((m, b) => (b.w < m.w - 1e-6 ? b : m)), x);
    for (const b of bins) b.list.sort((a, c) => BAYS.indexOf(a.b) - BAYS.indexOf(c.b)), b.h = HB + Math.max(ROW, ...b.list.map((x) => x.h));
    const side = (s) => bins.filter((b) => b.side === s && b.list.length), wmax = (s) => Math.max(0, ...side(s).map((b) => b.w)), hh = (s) => side(s).reduce((a, b) => a + b.h, 0) + Math.max(0, side(s).length - 1) * RGAP;
    const W = 2 * (SPINE + 0.4) + 2 * Math.max(wmax(1), wmax(-1)), H = Math.max(hh(1), hh(-1), 8.2), k = Math.min(16 / (W + 1.6), 9 / (H + 1.6));
    if (!best || k > best.k + 1e-3) best = { R, bins, W, H, k };
  }
  // place: each wing's rows top-down, centred on the specimen; blocks run outward from the spine
  const blocks = [], pos = {};
  for (const s of [1, -1]) {
    const rows = best.bins.filter((b) => b.side === s && b.list.length), tot = rows.reduce((a, b) => a + b.h, 0) + (rows.length - 1) * RGAP;
    let top = tot / 2;
    rows.forEach((rw, ri) => {
      let u = SPINE + 0.4; const busY = top - 0.66;
      for (const x of rw.list) {
        const hubU = u + 0.55, c0 = hubU + 1.35, areaTop = top - HB, roots = x.cols[0] || [];
        const rootRow = roots.length ? roots.reduce((a, n) => a + x.row[n.id], 0) / roots.length : (x.W - 1) / 2;
        const hy = areaTop - (Math.round(rootRow * 2) / 2 + 0.5) * ROW;
        const blk = { x, pk: x.pk, b: x.b, side: s, ri, top, bot: top - rw.h, u0: u, u1: u + x.w, busY, hub: { x: s * hubU, y: hy }, wing: rw };
        for (const n of x.nodes) pos[n.id] = { x: s * (c0 + x.dep[n.id] * COL), y: areaTop - (x.row[n.id] + 0.5) * ROW, d: x.dep[n.id], r: x.row[n.id], pk: x.pk };
        blk.box = { x0: Math.min(s * u, s * (u + x.w)) - 0.1, x1: Math.max(s * u, s * (u + x.w)) + 0.1, y0: top - HB - x.h - 0.15, y1: top + 0.05 };
        blocks.push(blk); rw.hubEnd = blk.hub.x; u += x.w + BGAP;
      }
      rw.busY = busY; rw.top = top; rw.side = s; rw.u1 = u - BGAP; rw.ri = ri;
      top -= rw.h + RGAP;
    });
  }
  // the centre column: specimen well at 0,0, the gene sockets below, the nameplate above
  const sock = []; for (const [kind, y] of [['active', -2.36], ['passive', -3.51]]) for (let i = 0; i < 3; i++) sock.push({ kind, i, x: (i - 1) * 1.08, y });
  let x0 = -SPINE - 0.4, x1 = SPINE + 0.4, y0 = -4.56, y1 = 3.4;
  for (const b of blocks) { x0 = Math.min(x0, b.box.x0); x1 = Math.max(x1, b.box.x1); y0 = Math.min(y0, b.box.y0); y1 = Math.max(y1, b.box.y1); }
  return { blocks, pos, sock, rows: best.bins.filter((b) => b.list.length), tree: { x0, x1, y0, y1 } };
}

// ---------------------------------------------------------------- pixel particles (square points; sparks, steam)
const PFX_VS = /* glsl */`attribute float aSize; attribute float aAlpha; attribute vec3 aCol; uniform float uScale; varying vec3 vC; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aAlpha > 0.0 ? max(1.0, floor(aSize * uScale / -mv.z + 0.5)) : 0.0; vC = aCol; vA = aAlpha; }`;
const PFX_FS = /* glsl */`varying vec3 vC; varying float vA; void main(){ if (vA < 0.5) discard; gl_FragColor = vec4(vC, 1.0); }`;
class PixFx {
  constructor(parent, n = 420) {
    this.n = n; this.i = 0; const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.s0 = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n);
    const A = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', A(this.pos, 3)); g.setAttribute('aCol', A(this.col, 3)); g.setAttribute('aSize', A(this.size, 1)); g.setAttribute('aAlpha', A(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 300 } }, vertexShader: PFX_VS, fragmentShader: PFX_FS, depthWrite: false });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 6; parent.add(this.pts); this.live = false;
  }
  burst(p, count, cols, { speed = 3, life = 0.6, size = 0.07, drag = 3, grav = -3, up = 0, spread = TAU, dir = 0, z = 0.6 } = {}) {
    for (let k = 0; k < count; k++) {
      const i = this.i++ % this.n, a = dir + (Math.random() - 0.5) * spread, sp = speed * rand(0.35, 1), c = new THREE.Color(cols[(Math.random() * cols.length) | 0]);
      this.pos.set([p.x + rand(-0.04, 0.04), p.y + rand(-0.04, 0.04), p.z + rand(0, 0.05)], i * 3); this.v.set([Math.cos(a) * sp, Math.sin(a) * sp + up, rand(0.2, 1) * z], i * 3);
      this.col.set([c.r, c.g, c.b], i * 3); this.life[i] = this.max[i] = life * rand(0.6, 1.2); this.s0[i] = size * rand(0.7, 1.3); this.drag[i] = drag; this.grav[i] = grav;
    }
    this.live = true;
  }
  update(dt) {
    if (!this.live) return; let any = false;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; } any = true; this.life[i] -= dt; const k = Math.max(0, this.life[i] / this.max[i]), f = Math.exp(-this.drag[i] * dt);
      this.v[i * 3] *= f; this.v[i * 3 + 1] = this.v[i * 3 + 1] * f + this.grav[i] * dt; this.v[i * 3 + 2] *= f;
      for (let j = 0; j < 3; j++) this.pos[i * 3 + j] += this.v[i * 3 + j] * dt;
      this.size[i] = (this.s0[i] * Math.ceil(k * 3)) / 3; this.alpha[i] = k > 0 ? 1 : 0;
    }
    const at = this.pts.geometry.attributes; at.position.needsUpdate = at.aSize.needsUpdate = at.aAlpha.needsUpdate = at.aCol.needsUpdate = true; if (!any) this.live = false;
  }
}

// ---------------------------------------------------------------- state colours (frames, strips, conduit cores, beads)
const SC = { own: '#4fb06a', ownHi: '#7fd896', ready: '#eea22c', readyHi: '#ffd469', poor: '#a8834e', lock: '#59636a', sealed: '#59636a', deny: '#d8463a', white: '#fbfaf2' };
const CORE = { dead: '#79858a', fed: '#a9cbb4', open: '#eea22c', own: '#4fb06a', bus: '#86c7a2' };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = V3(), _p = V3(), _a = V3(), _b = V3(), _c = new THREE.Color(), _e = new THREE.Euler();

// ================================================================ the rig
export class GeneRig {
  constructor() { this.built = false; this.cue = () => {}; this.hatchState = 'open'; this.pending = new Set(); }
  build() {
    if (this.built) return; this.built = true; readBays();
    const R = (this.root = new THREE.Group()); R.name = 'gene-lattice';
    this.proxies = []; this.nodes = new Map(); this.bays = new Map(); this.links = []; this.socks = []; this.statics = {};
    this.mats(); this.lay = layoutLattice(); this.tree = this.lay.tree;
    const st = (k, g) => (this.statics[k] ||= []).push(g);
    this.st = st;
    for (const blk of this.lay.blocks) this.buildBlock(blk);
    this.buildSpine(); this.buildSockets(); this.buildBoard(); this.buildFrame(); this.buildReader();
    // statics: one merged mesh per material
    for (const [k, list] of Object.entries(this.statics)) { const m = mesh(merge(list), this.M[k]); m.name = 'static:' + k; R.add(m); }
    this.buildConduits(); this.buildBeads();
    this.fx = new PixFx(R); this.ray = new THREE.Raycaster();
    for (const nd of this.nodes.values()) nd.dist = Math.hypot(nd.p.x, nd.p.y * 1.6);
    this.maxDist = Math.max(1, ...[...this.nodes.values()].map((q) => q.dist));
  }
  mats() {
    const M = (this.M = {});
    const plateT = tex(steelCanvas(Math.round(PLATE * TEX), Math.round(PLATE * TEX), { base: [196, 202, 203] }));
    M.plate = toon('#ffffff', { map: plateT }); M.steel = toon('#c5cbcc'); M.steelD = toon('#8f999c'); M.dark = toon('#59646a'); M.chrome = toon('#eef1f0'); M.rubber = toon('#363d41');
    M.brass = toon('#d6a84c'); M.brassD = toon('#a87a2c'); M.enamel = toon('#efe9da'); M.enamelD = toon('#d9d1bd'); M.glassT = basic('#ffffff', { transparent: true, opacity: 0.1, depthWrite: false });
    const frameT = tex(steelCanvas(64, 16, { base: [178, 186, 188], bevel: false, wear: 1.4, seedK: 3 }), true); frameT.repeat.set(1, 1);
    M.frame = toon('#ffffff', { map: frameT });
    M.hazard = basic('#ffffff', { map: tex(hazardCanvas(Math.round(0.74 * TEX), Math.round(0.14 * TEX))) });
    M.st = {}; for (const k of Object.keys(SC)) M.st[k] = basic(SC[k]);
    M.cage = toon('#4b555b'); M.lock = toon('#d1a043');
    M.pipe = toon('#9aa5a8'); M.core = basic('#ffffff'); M.bead = basic('#ffffff'); M.clamp = toon('#b7c0c2');
    // exhibit looks (vertex-coloured voxels; the material only multiplies)
    M.look = { lit: toon('#ffffff', { vertexColors: true }), dim: toon('#bcc0bf', { vertexColors: true }), dark: toon('#4a5155', { vertexColors: true }), hot: toon('#ffffff', { vertexColors: true, emissive: 0x2a2a26 }) };
    M.hit = basic(0, { visible: false });
    M.hub = {}; for (const b of BAYS) M.hub[b.pk] = toon(b.col);
  }

  // ---------------- one branch: header band label (painted), hub drum, sockets
  buildBlock(blk) {
    const R = this.root, M = this.M, st = this.st, pk = blk.pk, b = blk.b, h = blk.hub;
    const rec = { blk, pk, bay: b, nodes: [], hub: h, links: [], box: blk.box }; this.bays.set(pk, rec);
    // hub: an octagonal steel drum, branch-colour enamel band, brass collar, the part's model turning on its face
    const z0 = Z_BOARD;
    st('steelD', cylZ(0.5, 0.06, 8, h.x, h.y, z0 + 0.03, Math.PI / 8));
    st('steel', cylZ(0.44, 0.34, 8, h.x, h.y, z0 + 0.06 + 0.17, Math.PI / 8));
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + Math.PI / 8; st('chrome', cylZ(0.035, 0.04, 6, h.x + Math.cos(a) * 0.465, h.y + Math.sin(a) * 0.465, z0 + 0.075)); }
    rec.band = mesh(cylZ(0.452, 0.1, 8, h.x, h.y, z0 + 0.3, Math.PI / 8), M.hub[pk]); R.add(rec.band);
    st('brass', cylZ(0.4, 0.05, 8, h.x, h.y, z0 + 0.42, Math.PI / 8)); st('enamel', cylZ(0.34, 0.02, 8, h.x, h.y, z0 + 0.45, Math.PI / 8));
    rec.lamp = mesh(box(0.16, 0.07, 0.07, h.x, h.y + 0.47, z0 + 0.3), M.st.lock); R.add(rec.lamp);
    const hx = this.exhibit(partIconName(pk), h.x, h.y - 0.02, z0 + 0.62, 1.15); rec.ex = hx; hx.look = 'lit'; hx.ph = Math.random() * TAU;
    const hp = mesh(box(1.0, 1.0, 0.9, h.x, h.y, z0 + 0.45), M.hit); hp.userData.hit = { kind: 'hub', pk }; R.add(hp); this.proxies.push(hp);
    // genes
    for (const n of blk.x.nodes) { const p = this.lay.pos[n.id]; if (p) { const nd = this.buildSocket(b, n, p); rec.nodes.push(nd); this.nodes.set(n.id, nd); } }
    // conduits: hub → roots, parent → child (in-branch prerequisites; cross-branch ones show on the reader's readout)
    const s = blk.side, hw = PLATE / 2 + 0.01;
    for (const nd of rec.nodes) {
      const reqs = (nd.n.req || []).map((r) => this.nodes.get(r)).filter((q) => q && q.pk === pk);
      if (!reqs.length) { const a = { x: h.x + s * 0.5, y: h.y }, e = { x: nd.p.x - s * hw, y: nd.p.y }, xm = h.x + s * 0.7; rec.links.push(this.link(rec, null, nd, Math.abs(a.y - e.y) < 1e-3 ? [a, e] : [a, { x: xm, y: a.y }, { x: xm, y: e.y }, e])); }
      for (const rq of reqs) rec.links.push(this.link(rec, rq, nd, this.route(rq, nd, s, rec)));
    }
    // feed: bus row → hub (vertical drop at the hub's x)
    rec.drop = [{ x: h.x, y: blk.busY }, { x: h.x, y: h.y + 0.5 }];
  }
  link(rec, from, to, pts) { const L = { rec, from, to, pts: pts.map((q) => V3(q.x, q.y, Z_PIPE)), lit: 0, ph: Math.random() }; L.len = 0; for (let i = 0; i < L.pts.length - 1; i++) L.len += L.pts[i].distanceTo(L.pts[i + 1]); this.links.push(L); return L; }
  // orthogonal runs between tier columns (Limbo's lattice rule), detouring along a row channel when a straight run would cross a socket
  route(a, b, s, rec) {
    const hw = PLATE / 2 + 0.01, A = { x: a.p.x + s * hw, y: a.p.y }, B = { x: b.p.x - s * hw, y: b.p.y }, xb = b.p.x - s * COL * 0.5;
    const span = Math.abs(b.p.d - a.p.d);
    if (span <= 1) return Math.abs(A.y - B.y) < 1e-3 ? [A, B] : [A, { x: xb, y: A.y }, { x: xb, y: B.y }, B];
    const blocked = (y) => rec.nodes.some((q) => q !== a && q !== b && Math.abs(q.p.y - y) < 1e-3 && (q.p.d > a.p.d && q.p.d < b.p.d));
    if (Math.abs(A.y - B.y) < 1e-3 && !blocked(A.y)) return [A, B];
    if (!blocked(A.y)) return [A, { x: xb, y: A.y }, { x: xb, y: B.y }, B];
    const xa = a.p.x + s * COL * 0.5, yc = (b.p.y <= a.p.y ? a.p.y - ROW / 2 : a.p.y + ROW / 2);
    return [A, { x: xa, y: A.y }, { x: xa, y: yc }, { x: xb, y: yc }, { x: xb, y: B.y }, B];
  }
  exhibit(icon, x, y, z, sc = 1) {
    const geo = voxelGeo(icon), g = new THREE.Group(); g.position.set(x, y, z); this.root.add(g);
    const spin = new THREE.Group(); g.add(spin); let m = null;
    if (geo) { m = mesh(geo, this.M.look.lit); m.scale.setScalar(sc); spin.add(m); }
    return { g, spin, m, look: 'lit', ph: 0, sp: 0, scale: sc, base: V3(x, y, z) };
  }
  buildSocket(b, n, p) {
    const M = this.M, st = this.st, R = this.root, x = p.x, y = p.y, z0 = Z_BOARD;
    // bolted worn-steel back plate, chrome bolts, a shelf on a strut, a brass turntable (static, merged)
    st('plate', box(PLATE, PLATE, 0.06, x, y, z0 + 0.03));
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { st('chrome', cylZ(0.04, 0.035, 6, x + dx * (PLATE / 2 - 0.085), y + dy * (PLATE / 2 - 0.085), z0 + 0.075)); st('dark', cylZ(0.016, 0.04, 6, x + dx * (PLATE / 2 - 0.085), y + dy * (PLATE / 2 - 0.085), z0 + 0.08)); }
    const shY = y - 0.3;
    st('steel', box(0.66, 0.07, 0.5, x, shY, z0 + 0.06 + 0.25)); st('dark', box(0.07, 0.12, 0.36, x, shY - 0.09, z0 + 0.06 + 0.17));
    st('brass', new THREE.CylinderGeometry(0.17, 0.17, 0.05, 8).translate(x, shY + 0.06, z0 + 0.4)); // a brass turntable, seen edge-on
    st('brassD', box(0.36, 0.025, 0.36, x, shY + 0.047, z0 + 0.4));
    // state-lit parts: the cut-corner frame on the plate + the strip on the shelf's front edge (one mesh, one material)
    const lit = mesh(merge([squareRing(PLATE - 0.1, 0.045).translate(x, y, z0 + 0.065), box(0.5, 0.03, 0.02, x, shY - 0.005, z0 + 0.06 + 0.5 + 0.006)]), M.st.lock); R.add(lit);
    const ex = this.exhibit(nodeIconName(b.pk, n), x, y + 0.03, Z_FACE, 1);
    // cage (dark steel) + brass padlock, footed on the shelf; a hazard strap for sealed branches
    const cg = new THREE.Group(); cg.position.set(x, shY + 0.035, z0 + 0.62); R.add(cg);
    cg.add(mesh(this.geoCage ||= cageGeo(0.7, 0.66), M.cage)); const lk = mesh(this.geoLock ||= padlockGeo(), M.lock); lk.position.set(0.17, 0.42, 0.045); cg.add(lk);
    const strap = mesh(this.geoStrap ||= box(0.74, 0.14, 0.02, 0, 0.33, 0.06), M.hazard); strap.visible = false; cg.add(strap);
    const px = mesh(box(PLATE + 0.06, PLATE + 0.06, 0.8, x, y, z0 + 0.4), M.hit); px.userData.hit = { kind: 'node', id: n.id, pk: b.pk }; R.add(px); this.proxies.push(px);
    const nd = { id: n.id, n, pk: b.pk, bay: b, p, lit, ex, cage: cg, strap, lock: lk, state: null, vis: 'lock', cageK: 1, hov: 0, deny: 0, pop: 0, flash: 0, lift: 0, ph: rnd() * TAU, shown: 0 };
    ex.ph = nd.ph; return nd;
  }

  // ---------------- the spine: specimen well ring, trunks, row buses
  buildSpine() {
    const st = this.st, z = Z_PIPE, T = 0.12;
    this.bus = []; // polylines with their own lit state
    const run = (pts, kind, extra = {}) => { const L = { kind, pts: pts.map((q) => V3(q.x, q.y, z)), lit: 1, t: T, ...extra }; L.len = 0; for (let i = 0; i < L.pts.length - 1; i++) L.len += L.pts[i].distanceTo(L.pts[i + 1]); this.bus.push(L); return L; };
    // the petri well: a steel ring + a brass inner lip round the specimen
    const ring = (r0, r1, zz, mat) => { const s = new THREE.Shape(); s.absarc(0, 0, r1, 0, TAU, false); const h = new THREE.Path(); h.absarc(0, 0, r0, 0, TAU, true); s.holes.push(h); st(mat, new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, zz)); };
    ring(1.18, 1.34, Z_BOARD + 0.01, 'steel'); ring(1.1, 1.18, Z_BOARD + 0.03, 'brass');
    for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; st('chrome', cylZ(0.035, 0.04, 6, Math.cos(a) * 1.26, Math.sin(a) * 1.26, Z_BOARD + 0.1)); }
    for (const s of [1, -1]) {
      const rows = this.lay.rows.filter((r) => r.side === s); if (!rows.length) continue;
      const ys = rows.map((r) => r.busY), top = Math.max(...ys), bot = Math.min(...ys), xs = s * SPINE;
      run([{ x: s * 1.34, y: 0 }, { x: xs, y: 0 }], 'stub');
      if (top > 0) run([{ x: xs, y: 0 }, { x: xs, y: top }], 'trunk'); if (bot < 0) run([{ x: xs, y: 0 }, { x: xs, y: bot }], 'trunk');
      for (const r of rows) { const L = run([{ x: xs, y: r.busY }, { x: r.hubEnd, y: r.busY }], 'bus'); r.busL = L; st('steelD', box(0.3, 0.3, 0.16, xs, r.busY, Z_BOARD + 0.08)); }
      st('steelD', box(0.34, 0.34, 0.18, xs, 0, Z_BOARD + 0.09));
    }
    for (const rec of this.bays.values()) run(rec.drop, 'drop', { rec });
  }

  // ---------------- conduits (instanced): square steel tube, core strip on its front, clamps + elbows
  buildConduits() {
    const segs = [], elbows = [], clamps = [];
    const add = (L, t) => { L.seg0 = segs.length; for (let i = 0; i < L.pts.length - 1; i++) { const a = L.pts[i], b = L.pts[i + 1], len = a.distanceTo(b); if (len < 1e-3) continue; segs.push({ a, b, len, L, t }); if (len > 0.7) clamps.push({ p: a.clone().lerp(b, 0.5), t, h: Math.abs(b.x - a.x) > Math.abs(b.y - a.y) }); if (i > 0) elbows.push({ p: a, t }); } L.seg1 = segs.length; };
    for (const L of this.bus) add(L, L.t); for (const L of this.links) add(L, 0.09);
    const G = new THREE.BoxGeometry(1, 1, 1), M = this.M;
    this.pipe = new THREE.InstancedMesh(G, M.pipe, segs.length); this.core = new THREE.InstancedMesh(G, M.core, segs.length);
    this.elb = new THREE.InstancedMesh(G, M.pipe, Math.max(1, elbows.length)); this.clp = new THREE.InstancedMesh(G, M.clamp, Math.max(1, clamps.length));
    segs.forEach((sg, i) => {
      const h = Math.abs(sg.b.x - sg.a.x) > Math.abs(sg.b.y - sg.a.y), mx = (sg.a.x + sg.b.x) / 2, my = (sg.a.y + sg.b.y) / 2, t = sg.t;
      _m.compose(_p.set(mx, my, Z_PIPE), _q.identity(), _s.set(h ? sg.len + t * 0.5 : t, h ? t : sg.len + t * 0.5, t)); this.pipe.setMatrixAt(i, _m);
      const c = t * 0.42; _m.compose(_p.set(mx, my, Z_PIPE + t / 2 + 0.004), _q, _s.set(h ? sg.len + c : c, h ? c : sg.len + c, 0.01)); this.core.setMatrixAt(i, _m); this.core.setColorAt(i, _c.set(CORE.dead));
    });
    elbows.forEach((e, i) => { _m.compose(_p.set(e.p.x, e.p.y, Z_PIPE), _q.identity(), _s.set(e.t * 1.45, e.t * 1.45, e.t * 1.2)); this.elb.setMatrixAt(i, _m); });
    clamps.forEach((e, i) => { _m.compose(_p.set(e.p.x, e.p.y, Z_PIPE), _q.identity(), _s.set(e.h ? 0.07 : e.t * 1.7, e.h ? e.t * 1.7 : 0.07, e.t * 1.35)); this.clp.setMatrixAt(i, _m); });
    for (const m of [this.pipe, this.core, this.elb, this.clp]) { m.frustumCulled = false; this.root.add(m); }
    this.segs = segs;
  }
  // beads: little lit blocks that run along the cores (power flowing to what you own, amber toward what you can buy, charges)
  buildBeads() { const N = 1400; this.beadN = N; this.beads = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.M.bead, N); this.beads.frustumCulled = false; this.beads.instanceMatrix.setUsage(THREE.DynamicDrawUsage); for (let i = 0; i < N; i++) { this.beads.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.beads.setColorAt(i, _c.set('#fff')); } this.root.add(this.beads); this.charges = []; }

  // ---------------- gene sockets (mutation cartridges) under the specimen
  buildSockets() {
    const M = this.M, st = this.st, R = this.root, z0 = Z_BOARD;
    // a steel deck under both rows
    st('steelD', box(3.55, 2.45, 0.04, 0, -2.93, z0 + 0.02)); // top edge -1.705: clear of the ACTIVE GENES stencil
    for (const s of this.lay.sock) {
      const { x, y } = s;
      st('plate', box(PLATE, PLATE, 0.06, x, y, z0 + 0.05));
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) st('chrome', cylZ(0.04, 0.035, 6, x + dx * (PLATE / 2 - 0.085), y + dy * (PLATE / 2 - 0.085), z0 + 0.095));
      st('steel', box(0.66, 0.07, 0.5, x, y - 0.3, z0 + 0.08 + 0.25)); st('brass', new THREE.CylinderGeometry(0.17, 0.17, 0.05, 8).translate(x, y - 0.24, z0 + 0.42));
      const lit = mesh(merge([squareRing(PLATE - 0.1, 0.045).translate(x, y, z0 + 0.085), box(0.5, 0.03, 0.02, x, y - 0.305, z0 + 0.08 + 0.506)]), M.st.lock); R.add(lit);
      // locked: a bolted hazard cover plate
      const cover = new THREE.Group(); cover.position.set(x, y, z0 + 0.62); R.add(cover);
      cover.add(mesh(box(0.8, 0.8, 0.04), M.steelD), mesh(box(0.82, 0.16, 0.02, 0, 0, 0.03), M.hazard));
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const bl = mesh(cylZ(0.045, 0.05, 6, dx * 0.31, dy * 0.31, 0.03), M.chrome); cover.add(bl); }
      const px = mesh(box(PLATE + 0.06, PLATE + 0.06, 0.8, x, y, z0 + 0.4), M.hit); px.userData.hit = { kind: 'socket', sk: s.kind, i: s.i }; R.add(px); this.proxies.push(px);
      this.socks.push({ ...s, lit, cover, ex: null, exId: null, lock: 1, anim: 0, hov: 0, pop: 0, ph: rnd() * TAU });
    }
  }

  // ---------------- the painted phosphor glass (one texel = 1/TEX unit)
  buildBoard() {
    const T = this.tree, m = 1.1; this.boardBox = { x0: Math.floor((T.x0 - m) * 2) / 2, x1: Math.ceil((T.x1 + m) * 2) / 2, y0: Math.floor((T.y0 - m) * 2) / 2, y1: Math.ceil((T.y1 + m * 1.4) * 2) / 2 };
    const B = this.boardBox, w = Math.round((B.x1 - B.x0) * TEX), h = Math.round((B.y1 - B.y0) * TEX);
    this.boardC = cvs(w, h); this.boardT = tex(this.boardC); this.boardT.minFilter = THREE.LinearMipmapLinearFilter; this.boardT.generateMipmaps = true; // crisp at k >= 1, legible (not aliased) in the overview
    const geo = new THREE.PlaneGeometry(B.x1 - B.x0, B.y1 - B.y0).translate((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2, Z_BOARD);
    this.board = mesh(geo, basic('#ffffff', { map: this.boardT })); this.board.renderOrder = -1; this.root.add(this.board);
    this.paintBoard(); onFonts(() => this.paintBoard());
  }
  paintBoard() {
    const B = this.boardBox, c = this.boardC, W = c.width, H = c.height, g = c.getContext('2d', { willReadFrequently: true });
    const X = (x) => Math.round((x - B.x0) * TEX), Y = (y) => Math.round((B.y1 - y) * TEX);
    g.fillStyle = PALX.glass; g.fillRect(0, 0, W, H);
    seed = 5; for (let i = 0; i < (W * H) / 40; i++) { g.fillStyle = PALX.glass2; g.fillRect((rnd() * W) | 0, (rnd() * H) | 0, 1, 1); }
    // graticule burnt into the phosphor: every half unit, firmer every two units (aligned on the rig origin)
    for (let gx = Math.ceil(B.x0 * 2) / 2, i = 0; gx <= B.x1; gx += 0.5, i++) { g.fillStyle = Math.abs(gx % 2) < 1e-6 ? PALX.grid2 : PALX.grid; g.fillRect(X(gx), 0, 1, H); }
    for (let gy = Math.ceil(B.y0 * 2) / 2; gy <= B.y1; gy += 0.5) { g.fillStyle = Math.abs(gy % 2) < 1e-6 ? PALX.grid2 : PALX.grid; g.fillRect(0, Y(gy), W, 1); }
    const shut = this.sealedNow();
    // branch blocks: a faint wash of the branch colour, a 1-texel rim, the header band with the name in Alagard
    for (const blk of this.lay.blocks) {
      const bx = blk.box, sealed = blk.b.ch2 && shut, col = sealed ? '#bfc3bd' : blk.b.col;
      const x0 = X(bx.x0), x1 = X(bx.x1), y0 = Y(bx.y1), y1 = Y(bx.y0);
      g.fillStyle = mixHex(PALX.glass, col, 0.12); g.fillRect(x0, y0, x1 - x0, y1 - y0);
      if (sealed) { g.fillStyle = mixHex(PALX.glass, '#9aa09b', 0.16); for (let yy = y0; yy < y1; yy++) for (let xx = x0 + ((yy - y0) % 8); xx < x1; xx += 8) g.fillRect(xx, yy, 3, 1); }
      g.fillStyle = mixHex(PALX.glass, col, 0.45); g.fillRect(x0, y0, x1 - x0, 1); g.fillRect(x0, y1 - 1, x1 - x0, 1); g.fillRect(x0, y0, 1, y1 - y0); g.fillRect(x1 - 1, y0, 1, y1 - y0);
      // header band: darker strip, number + name
      const hb = Y(blk.top - HB + 0.02); g.fillStyle = mixHex(PALX.glass, col, 0.24); g.fillRect(x0, y0, x1 - x0, hb - y0);
      g.fillStyle = mixHex(col, '#000000', 0.25); g.fillRect(x0, hb - 1, x1 - x0, 1);
      const inner = blk.side > 0 ? x0 + 8 : x1 - 8, al = blk.side > 0 ? 'left' : 'right';
      const nw = pixText(g, blk.b.no, inner, y0 + 3, FONT_S, mixHex(col, '#000000', 0.45), { align: al });
      pixText(g, partName(blk.pk), inner + blk.side * (nw + 6), y0 + 1, FONT_T, PALX.ink, { align: al });
      if (sealed) pixText(g, 'SEALED', blk.side > 0 ? x1 - 8 : x0 + 8, y0 + 3, FONT_S, '#9c2a22', { align: blk.side > 0 ? 'right' : 'left' });
    }
    // centre column: nameplate, the petri well, the gene bank's labels
    const cx = X(0);
    pixText(g, 'GENOME', cx, Y(3.05), FONT_T, PALX.ink, { align: 'center' });
    pixText(g, `SPECIMEN PHG-0451`, cx, Y(2.55), FONT_S, PALX.ink2, { align: 'center' });
    g.fillStyle = PALX.grid2; g.fillRect(X(-1.4), Y(2.3), X(1.4) - X(-1.4), 1);
    const WR = Math.round(1.32 * TEX); for (let yy = -WR; yy <= WR; yy++) for (let xx = -WR; xx <= WR; xx++) { const r = Math.hypot(xx, yy); if (r > WR) continue; g.fillStyle = r > WR - 2 ? '#9cc4ad' : r < WR * 0.8 && Math.round(r) % 9 === 0 ? '#c9e2d3' : '#d6eadc'; g.fillRect(cx + xx, Y(0) + yy, 1, 1); }
    pixText(g, 'ACTIVE GENES', cx, Y(-1.42), FONT_S, PALX.ink2, { align: 'center' });
    pixText(g, 'PASSIVE GENES', cx, Y(-4.2), FONT_S, PALX.ink2, { align: 'center' });
    this.boardT.needsUpdate = true; this.boardSealed = shut;
  }
  sealedNow() { return this.hatchState !== 'open'; }
  // ---------------- the steel frame round the glass, bolted; the gantry rails stand off its top and bottom members
  buildFrame() {
    const B = this.boardBox, st = this.st, t = 0.36, d = 0.32, z = Z_BOARD + d / 2 - 0.05;
    const W = B.x1 - B.x0 + 2 * t, cx = (B.x0 + B.x1) / 2, cy = (B.y0 + B.y1) / 2;
    st('frame', box(W, t, d, cx, B.y1 + t / 2, z)); st('frame', box(W, t, d, cx, B.y0 - t / 2, z));
    st('frame', box(t, B.y1 - B.y0, d, B.x0 - t / 2, cy, z)); st('frame', box(t, B.y1 - B.y0, d, B.x1 + t / 2, cy, z));
    for (const [x, y] of [[B.x0 - t / 2, B.y0 - t / 2], [B.x1 + t / 2, B.y0 - t / 2], [B.x0 - t / 2, B.y1 + t / 2], [B.x1 + t / 2, B.y1 + t / 2]]) st('dark', box(0.62, 0.62, 0.06, x, y, z + d / 2 + 0.03));
    for (let x = Math.ceil(B.x0); x <= B.x1; x += 1.5) for (const y of [B.y0 - t / 2, B.y1 + t / 2]) st('chrome', cylZ(0.04, 0.04, 6, x, y, z + d / 2 + 0.02));
    for (let y = Math.ceil(B.y0); y <= B.y1; y += 1.5) for (const x of [B.x0 - t / 2, B.x1 + t / 2]) st('chrome', cylZ(0.04, 0.04, 6, x, y, z + d / 2 + 0.02));
    // the gantry rail along the top member (an I-beam on brackets): the reader's trolley runs on it
    this.railY = [B.y0 - t / 2, B.y1 + t / 2]; const rz = Z_BOARD + 0.78;
    for (const y of [this.railY[1]]) { st('steel', box(W, 0.1, 0.08, cx, y, rz)); st('dark', box(W, 0.04, 0.16, cx, y, rz)); for (let x = Math.ceil(B.x0); x <= B.x1; x += 3) st('dark', box(0.1, 0.1, rz - z, x, y, (rz + z) / 2)); }
  }

  // ---------------- the reader gantry: truss beam + head (CRT demo screen, LCD readout, lever)
  buildReader() {
    const M = this.M, R = this.root, B = this.boardBox;
    const gx = new THREE.Group(); R.add(gx); this.gantry = gx; // x only
    // an overhead trolley on the top rail lowers the head on a truss hoist (chords scale with the drop; braces are instanced)
    const top = this.railY[1], span = top - this.railY[0], bz = Z_BOARD + 0.86; this.hoistTop = top;
    const chords = mesh(merge([box(0.07, 1, 0.07, -0.12, -0.5, bz), box(0.07, 1, 0.07, 0.12, -0.5, bz)]), M.steelD); chords.position.y = top; gx.add(chords); this.chords = chords;
    const nB = Math.ceil(span / 0.3) + 1, braces = new THREE.InstancedMesh(box(0.035, 0.42, 0.035), M.steelD, nB); braces.frustumCulled = false;
    for (let k = 0; k < nB; k++) { _m.makeRotationZ(k % 2 ? 0.95 : -0.95).setPosition(0, top - 0.15 - k * 0.3, bz); braces.setMatrixAt(k, _m); } braces.instanceMatrix.needsUpdate = true; gx.add(braces); this.braces = braces;
    gx.add(mesh(box(0.6, 0.3, 0.24, 0, top, Z_BOARD + 0.86), M.dark)); for (const dx of [-0.18, 0.18]) gx.add(mesh(cylZ(0.08, 0.1, 8, dx, top - 0.12, Z_BOARD + 0.98), M.rubber));
    // the head rides the beam
    const head = new THREE.Group(); gx.add(head); this.head = head; const H = HEAD;
    const k = this.headScale(); head.scale.setScalar(k); head.position.z = H.z;
    const car = mesh(box(0.5, 0.42, 0.34, 0, 0, -0.2), M.dark); head.add(car);
    head.add(mesh(box(H.w, H.h, H.d, 0, 0, 0), M.enamel), mesh(box(H.w - 0.12, H.h - 0.12, 0.02, 0, 0, H.d / 2 + 0.01), M.enamelD));
    // face plate texture: chipped cream enamel, rivets, a stencil
    const fc = cvs(Math.round(H.w * TEX * READ_K / 2), Math.round(H.h * TEX * READ_K / 2)); this.paintHeadFace(fc);
    const face = mesh(new THREE.PlaneGeometry(H.w - 0.06, H.h - 0.06), basic('#ffffff', { map: tex(fc) })); face.position.z = H.d / 2 + 0.022; head.add(face);
    // CRT: dark steel bezel, the screen, a glass sheen
    head.add(mesh(box(H.scrW + 0.18, H.scrH + 0.18, 0.06, 0, H.scrY, H.d / 2 + 0.04), M.dark));
    this.scrMat = basic('#ffffff', { toneMapped: false }); const scr = mesh(new THREE.PlaneGeometry(H.scrW, H.scrH), this.scrMat); scr.position.set(0, H.scrY, H.d / 2 + 0.075); head.add(scr); this.screen = scr;
    const sheen = cvs(48, 36), sg = sheen.getContext('2d'); sg.fillStyle = '#ffffff'; for (let y = 0; y < 36; y++) { const x0 = 30 - y * 0.9; sg.globalAlpha = 0.9; sg.fillRect(Math.round(x0), y, 5, 1); sg.globalAlpha = 0.5; sg.fillRect(Math.round(x0) + 8, y, 2, 1); }
    const gl = mesh(new THREE.PlaneGeometry(H.scrW, H.scrH), basic('#ffffff', { map: tex(sheen), transparent: true, opacity: 0.14, depthWrite: false })); gl.position.set(0, H.scrY, H.d / 2 + 0.08); head.add(gl);
    // LCD readout
    head.add(mesh(box(H.roW + 0.14, H.roH + 0.14, 0.05, 0, H.roY, H.d / 2 + 0.035), M.steelD));
    this.roC = cvs(RO_PX[0], RO_PX[1]); this.roT = tex(this.roC); const ro = mesh(new THREE.PlaneGeometry(H.roW, H.roH), basic('#ffffff', { map: this.roT, toneMapped: false })); ro.position.set(0, H.roY, H.d / 2 + 0.065); head.add(ro); this.readout = ro;
    // hazard foot, lamp, handles
    const foot = mesh(new THREE.PlaneGeometry(H.w - 0.3, 0.2), basic('#ffffff', { map: tex(hazardCanvas(Math.round((H.w - 0.3) * TEX), 8)) })); foot.position.set(0, -H.h / 2 + 0.2, H.d / 2 + 0.03); head.add(foot);
    this.lampM = basic(SC.lock); head.add(mesh(box(0.34, 0.12, 0.14, -0.6, H.h / 2 + 0.06, 0), this.lampM), mesh(box(0.5, 0.06, 0.2, -0.6, H.h / 2 + 0.01, 0), M.dark));
    for (const s of [-1, 1]) { head.add(mesh(box(0.08, 1.3, 0.08, s * (H.w / 2 + 0.12), 0.5, 0.05), M.chrome)); for (const dy of [-0.55, 0.55]) head.add(mesh(box(0.14, 0.06, 0.06, s * (H.w / 2 + 0.06), 0.5 + dy, 0.05), M.dark)); }
    for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) head.add(mesh(cylZ(0.05, 0.03, 6, dx * (H.w / 2 - 0.12), dy * (H.h / 2 - 0.12), H.d / 2 + 0.03), M.chrome));
    // the EXPRESS lever on the right flank: a pivot boss, an arm, a red grip
    const lv = new THREE.Group(); lv.position.set(H.w / 2 + 0.16, H.roY + 0.12, 0.06); head.add(lv); this.lever = lv;
    head.add(mesh(cylZ(0.17, 0.16, 8, H.w / 2 + 0.16, H.roY + 0.12, 0.02), M.steelD), mesh(box(0.2, 0.5, 0.12, H.w / 2 + 0.07, H.roY + 0.12, 0), M.dark));
    lv.add(mesh(box(0.08, 0.95, 0.07, 0, 0.47, 0.06), M.chrome), mesh(cylZ(0.07, 0.1, 8, 0, 0, 0.1), M.brass));
    this.gripM = toon('#d8463a'); const grip = mesh(new THREE.IcosahedronGeometry(0.15, 0), this.gripM); grip.position.set(0, 0.98, 0.06); lv.add(grip); this.grip = grip;
    const lp = mesh(box(0.6, 1.3, 0.5, 0, 0.6, 0.1), M.hit); lp.userData.hit = { kind: 'lever' }; lv.add(lp); this.proxies.push(lp);
    const hp = mesh(box(H.w + 0.2, H.h + 0.2, 0.4, 0, 0, 0), M.hit); hp.userData.hit = { kind: 'head' }; head.add(hp); this.proxies.push(hp);
    this.leverA = 0.35; this.leverT = 0.35; this.leverV = 0;
    // park: hung over the specimen, in the clear column above the GENOME nameplate (the overview always shows it)
    this.park = { x: 0, y: this.tree.y1 - H.h * k / 2 - 0.05 };
    this.rd = { x: this.park.x, y: this.park.y, vx: 0, vy: 0 }; this.rdGoal = { ...this.park }; this.inspecting = null;
    gx.position.x = this.rd.x; head.position.y = this.rd.y;
    this.drawReadout(null);
  }
  headScale() { const Hr = 360, th = Math.tan((36 * Math.PI) / 360), d = Hr / (2 * th * TEX * READ_K), dz = HEAD.z + HEAD.d / 2 + 0.07 - Z_FACE; return (d - dz) / d; }
  paintHeadFace(c) {
    const g = c.getContext('2d'), W = c.width, H = c.height; const s = steelCanvas(W, H, { base: [236, 230, 214], wear: 0.6, seedK: 9 }); g.drawImage(s, 0, 0);
    seed = 77; for (let i = 0; i < 18; i++) { const x = rnd() < 0.5 ? (rnd() * 8) | 0 : W - 1 - ((rnd() * 8) | 0), y = (rnd() * H) | 0, w = 1 + ((rnd() * 3) | 0); g.fillStyle = '#9aa3a5'; g.fillRect(x, y, w, 1 + ((rnd() * 2) | 0)); } // chips at the edges
    g.fillStyle = '#c9c1aa'; g.fillRect(3, (H * 0.5) | 0, W - 6, 1);
  }
  // ---------------- reader: inspect a target, dock beside it
  inspect(t) {
    this.inspecting = t || null; this.ri = 0;
    if (!t) { this.rdGoal = { ...this.park }; return; }
    this.rdGoal = this.dockFor(t);
  }
  targetPos(t, out = { x: 0, y: 0 }) {
    if (t?.kind === 'node') { const nd = this.nodes.get(t.id); if (nd) { out.x = nd.p.x; out.y = nd.p.y; return out; } }
    if (t?.kind === 'socket') { const k = this.socks.find((q) => q.kind === t.sk && q.i === t.i); if (k) { out.x = 0; out.y = (this.lay.sock[0].y + this.lay.sock[5].y) / 2; out.sx = k.x; out.sy = k.y; return out; } }
    return null;
  }
  dockFor(t) {
    const p = this.targetPos(t), k = this.headScale(), hw = (HEAD.w / 2 + 0.3) * k, hh = (HEAD.h / 2) * k, B = this.boardBox; if (!p) return { ...this.park };
    const reach = (t.kind === 'socket' ? 1.62 + 0.2 : PLATE / 2 + 0.2) + hw;
    const out = p.x >= 0 ? 1 : -1, cands = [out, -out].map((s) => ({ x: p.x + s * reach, y: clamp(p.y + (t.kind === 'socket' ? 0 : 0.18), B.y0 + hh + 0.1, B.y1 - hh - 0.1), s }));
    const ok = cands.find((c) => c.x - hw > B.x0 + 0.1 && c.x + hw < B.x1 - 0.1) || cands[0];
    return { x: ok.x, y: ok.y, side: ok.s };
  }
  // the camera's frame for an inspected target: the socket + the docked head (+ the lever)
  inspectBox(t) {
    const p = this.targetPos(t), d = this.dockFor(t), k = this.headScale(); if (!p) return null;
    const hw = (HEAD.w / 2 + 0.45) * k, hh = (HEAD.h / 2 + 0.12) * k, sx = p.sx ?? p.x, sy = p.sy ?? p.y, T = { x0: sx - PLATE / 2 - 0.12, x1: sx + PLATE / 2 + 0.12, y0: sy - PLATE / 2 - 0.12, y1: sy + PLATE / 2 + 0.12 }; // the target + the docked head: fits at READ_K
    return { x0: Math.min(d.x - hw, T.x0), x1: Math.max(d.x + hw, T.x1), y0: Math.min(d.y - hh, T.y0), y1: Math.max(d.y + hh, T.y1) };
  }
  pullLever() { this.leverKick = 1; this.leverPull = 0; this.cue('lever', null); }
  setScreen(t) { if (this.scrMat.map !== t) { this.scrMat.map = t; this.scrMat.needsUpdate = true; } }
  // LCD readout. info: { title, sub, body, cost: [{ k, n, ok }], state, tone } (drawn by the screen that knows the words)
  drawReadout(info) {
    this.roInfo = info; const c = this.roC, g = c.getContext('2d'), W = c.width, H = c.height;
    g.fillStyle = '#e2f1e8'; g.fillRect(0, 0, W, H); g.fillStyle = '#d6e9dd'; for (let y = 1; y < H; y += 2) g.fillRect(0, y, W, 1);
    g.fillStyle = '#b4d3c1'; g.fillRect(0, 0, W, 1); g.fillRect(0, 0, 1, H);
    const ink = '#1f4d36', dim = '#5d8a72';
    if (!info) { pixText(g, 'STANDBY', W / 2, 16, FONT_T, ink, { align: 'center' }); pixText(g, 'PICK A GENE ON THE LATTICE', W / 2, 40, FONT_S, dim, { align: 'center' }); this.roT.needsUpdate = true; return; }
    const tone = { ready: '#b0650a', own: '#2f7d45', lock: '#5d6669', poor: '#9c2a22', sealed: '#9c2a22' }[info.tone] || ink;
    let sw = 0; if (info.state) sw = textW(info.state, FONT_S); if (info.state) pixText(g, info.state, W - 4, 4, FONT_S, tone, { align: 'right' });
    pixText(g, info.title || '', 4, 0, FONT_T, ink, { maxW: W - sw - 14 });
    // body: the description, then its stat / requirement line; when it runs long the description gives way, never the last line
    const paras = String(info.body || '').split('\n').map((q) => wrap(q, W - 8, FONT_S)), tail = paras.slice(1).flat().slice(0, 2); let head = paras[0] || [];
    if (head.length + tail.length > 3) { head = head.slice(0, Math.max(1, 3 - tail.length)); head[head.length - 1] = head[head.length - 1].replace(/[ .,;:]*$/, '') + '..'; }
    [...head, ...tail].slice(0, 3).forEach((l, i) => pixText(g, l, 4, 17 + i * 10, FONT_S, ink));
    if (info.cost?.length) { let x = 4; for (const q of info.cost) { const ic = IC.getIconSprite?.(q.k, 0); if (ic?.width) { g.imageSmoothingEnabled = false; g.drawImage(ic, x - 2, H - 21); } x += 20; x += pixText(g, String(q.n), x, H - 18, FONT_T, q.ok ? ink : '#b8322a') + 7; } }
    else if (info.sub) pixText(g, info.sub, 4, H - 16, FONT_S, dim);
    this.roT.needsUpdate = true;
  }

  // ================================================================ attach / state
  attach(scene, P, model) { this.build(); this.P = P; this.m = model; scene.add(this.root); this.place(); this.sync(true); }
  detach() { this.root?.parent?.remove(this.root); this.P = null; this.m = null; }
  place() { const P = this.P; if (!P) return; const U = (P.R || 0.55) / 0.55; if (U !== this.U) { this.U = U; if (this.pfxH) this.pfxScale(this.pfxH, this.pfxFov); } this.root.position.set(P.x, P.y, 0); this.root.scale.setScalar(U); this.root.updateMatrixWorld(true); }
  owned(id) { return !!S.nodes?.[id] && !this.pending.has(id); }
  nodeState(nd) {
    if (nd.sealed) return 'sealed'; if (this.owned(nd.id)) return 'own'; if (S.nodes?.[nd.id]) return 'ready'; // mid-express: still amber until the charge lands
    if ((nd.n.req || []).some((r) => !this.owned(r)) || (nd.n.reqSkill && !hasSkill(nd.n.reqSkill))) return 'lock';
    return canAfford(nd.n.cost || {}) ? 'ready' : 'poor';
  }
  sync(force) {
    if (!this.built) return;
    if (force && this.hatchState !== 'opening') this.hatchState = hatchShut() || this.pendingHatch ? 'shut' : 'open';
    const sealedNow = this.sealedNow();
    for (const nd of this.nodes.values()) {
      nd.sealed = !!nd.bay.ch2 && sealedNow && !nd.unsealing?.done;
      const st = this.nodeState(nd); if (st === nd.state && !force) continue; const was = nd.state; nd.state = st;
      nd.strap.visible = st === 'sealed' && !nd.unsealing;
      if (force) nd.cageK = st === 'lock' || st === 'sealed' ? 1 : 0;
      else if (was === 'lock' && (st === 'ready' || st === 'poor')) { nd.unlockT = 0.0001; this.cue('unlock', nd); }
      else if (st === 'lock' || st === 'sealed') nd.cageK = 1;
    }
    for (const L of this.links) { const fed = !L.from || this.owned(L.from.id), to = L.to.state; L.lit = fed && to === 'own' ? 3 : fed && to === 'ready' ? 2 : fed && to !== 'sealed' ? 1 : 0; }
    for (const rec of this.bays.values()) { rec.own = rec.nodes.filter((q) => q.state === 'own').length; rec.n = rec.nodes.length; rec.ready = rec.nodes.filter((q) => q.state === 'ready').length; rec.sealed = rec.bay.ch2 && sealedNow; }
    const sl = slots();
    for (const k of this.socks) {
      const open = k.i < (sl[k.kind] || 0);
      if (force) { k.lock = open ? 0 : 1; k.anim = 0; k.cover.visible = !open; k.cover.position.z = Z_BOARD + 0.62; k.cover.rotation.set(0, 0, 0); k.cover.position.y = k.y; }
      else if (open && k.lock && !k.anim) k.anim = 0.0001;
      k.wantOpen = open;
      const id = S.equipped?.[k.kind]?.[k.i], d = MUTATIONS[id]; const want = d && open ? id : null;
      if (want !== k.exId) { if (k.ex) { k.ex.g.parent?.remove(k.ex.g); k.ex = null; } k.exId = want; if (want) { k.ex = this.exhibit(d.icon, k.x, k.y + 0.05, Z_FACE + 0.03, 1); k.ex.ph = k.ph; k.pop = 1; } }
    }
    if (force || this.boardSealed !== this.sealedNow()) this.paintBoard();
    this.coresDirty = true;
  }
  // express: the lever, a charge from the specimen down the bus to the socket, then it lands (cage gone, green, sparks)
  express(id) {
    const nd = this.nodes.get(id); if (!nd) return; this.pending.add(id); this.sync();
    this.pullLever(); nd.seq = { t: 0, stage: 0, path: this.pathTo(nd) };
  }
  pathTo(nd) {
    const pts = [], rec = this.bays.get(nd.pk), chain = []; let cur = nd, guard = 0;
    while (cur && guard++ < 40) { const L = rec.links.find((q) => q.to === cur && (!q.from || this.owned(q.from.id))) || rec.links.find((q) => q.to === cur); if (!L) break; chain.unshift(L); cur = L.from; }
    const row = this.lay.rows.find((r) => r.list.some((x) => x.pk === nd.pk)), s = row?.side || 1;
    pts.push(V3(0, 0, Z_PIPE), V3(s * SPINE, 0, Z_PIPE), V3(s * SPINE, row?.busY ?? 0, Z_PIPE), V3(rec.hub.x, row?.busY ?? 0, Z_PIPE), V3(rec.hub.x, rec.hub.y, Z_PIPE));
    for (const L of chain) for (const p of L.pts) pts.push(p);
    pts.push(V3(nd.p.x, nd.p.y, Z_PIPE));
    return polyline(pts);
  }
  openHatch() {
    if (this.hatchState !== 'shut') return false; this.hatchState = 'opening'; this.hatchT = 0;
    const list = [...this.nodes.values()].filter((q) => q.bay.ch2).sort((a, b) => a.p.d - b.p.d || Math.abs(a.p.x) - Math.abs(b.p.x));
    list.forEach((q, i) => { q.unsealing = { d: 0.3 + i * 0.07, done: false }; }); this.unsealList = list; return true;
  }
  refuse(id) { const nd = this.nodes.get(id); if (nd) { nd.deny = 1; } const k = this.socks.find((q) => `${q.kind}:${q.i}` === id); if (k) k.pop = -0.6; }

  // ================================================================ picking + geometry queries
  pick(ndc, camera) {
    if (!this.built || !this.root.parent) return null; this.ray.setFromCamera(ndc, camera);
    const hits = this.ray.intersectObjects(this.proxies.filter((p) => this.visibleChain(p)), false);
    for (const h of hits) { const u = h.object.userData.hit; if (u) return { ...u, point: h.point }; }
    return null;
  }
  visibleChain(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
  planePoint(ndc, camera, zLocal, out) {
    this.ray.setFromCamera(ndc, camera); const o = this.root.worldToLocal(this.ray.ray.origin.clone()), d = this.root.worldToLocal(this.ray.ray.origin.clone().add(this.ray.ray.direction)).sub(o);
    if (Math.abs(d.z) < 1e-6) return null; const t = (zLocal - o.z) / d.z; return out.copy(o).addScaledVector(d, t);
  }
  toWorld(v, out = V3()) { return this.root.localToWorld(out.copy(v)); }
  nodeCentre(id, out) { const nd = this.nodes.get(id); return nd ? this.toWorld(_a.set(nd.p.x, nd.p.y, Z_FACE), out) : null; }
  nodeTag(id, out) { const nd = this.nodes.get(id); return nd ? this.toWorld(_a.set(nd.p.x, nd.p.y + PLATE / 2 + 0.06, Z_FACE), out) : null; }
  hubCentre(pk, out) { const r = this.bays.get(pk); return r ? this.toWorld(_a.set(r.hub.x, r.hub.y, Z_FACE), out) : null; }
  socketLocal(kind, i, out) { const k = this.socks.find((q) => q.kind === kind && q.i === i); return k ? out.set(k.x, k.y, Z_FACE) : null; }
  socketCentre(kind, i, out) { return this.socketLocal(kind, i, out) ? this.toWorld(out, out) : null; }
  bayBox(pk) { return this.bays.get(pk)?.box; }
  bankBox() { return { x0: -1.8, x1: 1.8, y0: -4.46, y1: -1.4 }; }
  headPos(out) { return this.toWorld(_a.set(this.gantry.position.x, this.head.position.y, HEAD.z), out); }

  // ================================================================ per frame — ctx: { A: assembly 0..1, hover, t }
  update(dt, ctx) {
    if (!this.built) return; const t = ctx.t, A = ctx.A ?? 1, M = this.M;
    if (this.P) this.place();
    const wave = A >= 1 ? 1e9 : A * (this.maxDist + 2);
    const hov = ctx.hover?.kind === 'node' ? ctx.hover.id : null, insp = this.inspecting?.kind === 'node' ? this.inspecting.id : null;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.2), blink = Math.floor(t * 2.4) % 2 === 0;
    for (const nd of this.nodes.values()) {
      const on = nd.dist < wave; nd.shown = clamp(nd.shown + (on ? dt : -dt) * 4.5);
      if (nd.seq) this.tickSeq(nd, dt);
      if (nd.unsealing) this.tickUnseal(nd);
      const st = nd.seq && nd.seq.stage < 2 ? 'ready' : nd.state;
      nd.hov = lerp(nd.hov, hov === nd.id || insp === nd.id ? 1 : 0, 1 - Math.exp(-16 * dt));
      nd.deny = Math.max(0, nd.deny - dt * 1.8); nd.pop = Math.max(0, nd.pop - dt * 2.2); nd.flash = Math.max(0, nd.flash - dt);
      if (nd.unlockT) { nd.unlockT += dt; nd.cageK = 1 - clamp((nd.unlockT - 0.15) / 0.45); if (nd.unlockT > 0.6) nd.unlockT = 0; }
      // frame + strip by state (amber pulses; deny flashes red; a charge landing flashes white)
      const red = nd.deny > 0 && Math.floor(nd.deny * 10) % 2 === 0;
      const key = nd.flash > 0 ? 'white' : red ? 'deny' : st === 'ready' ? (pulse > 0.5 ? 'readyHi' : 'ready') : st === 'own' ? (nd.hov > 0.5 ? 'ownHi' : 'own') : st;
      if (nd.litKey !== key) { nd.litKey = key; nd.lit.material = M.st[key] || M.st.lock; }
      // exhibit: look, lift, spin (lingers face-on), pop when it lands
      const look = nd.hov > 0.5 ? 'hot' : st === 'lock' || st === 'sealed' ? 'dark' : st === 'poor' ? 'dim' : 'lit';
      const ex = nd.ex; if (ex.m && ex.look !== look) { ex.look = look; ex.m.material = M.look[look]; }
      const spd = st === 'lock' || st === 'sealed' ? 0.12 : 0.45 + nd.hov * 1.4;
      nd.ph += dt * spd; const yaw = nd.ph - 0.42 * Math.sin(2 * nd.ph);
      const shake = nd.deny > 0 ? Math.sin(nd.deny * 40) * 0.05 * nd.deny : 0;
      const sc = ease(nd.shown) * (1 + Math.sin(nd.pop * Math.PI) * 0.3);
      ex.spin.rotation.set(0, yaw, shake * 3); ex.g.position.set(ex.base.x + shake, ex.base.y + nd.hov * 0.05, ex.base.z + nd.hov * 0.08); ex.g.scale.setScalar(Math.max(1e-3, sc));
      nd.cage.visible = nd.cageK > 0.01 && nd.shown > 0.5; nd.cage.scale.set(1, Math.max(0.01, nd.cageK), 1); nd.lock.visible = nd.cageK > 0.6;
    }
    // hubs: lamp = branch status; drums turn their part slowly
    for (const rec of this.bays.values()) {
      const key = rec.sealed ? (blink ? 'deny' : 'sealed') : rec.n && rec.own >= rec.n ? 'own' : rec.ready ? (blink ? 'readyHi' : 'ready') : rec.own ? 'own' : 'lock';
      if (rec.lampKey !== key) { rec.lampKey = key; rec.lamp.material = M.st[key]; }
      const hv = ctx.hover?.kind === 'hub' && ctx.hover.pk === rec.pk; rec.ex.ph += dt * (hv ? 1.6 : 0.35); rec.ex.spin.rotation.y = rec.ex.ph - 0.42 * Math.sin(2 * rec.ex.ph);
      const s = rec.ex.g.scale.x; rec.ex.g.scale.setScalar(lerp(s, (hv ? 1.12 : 1) * (A >= 1 ? 1 : clamp(A * 3)), 1 - Math.exp(-14 * dt)));
    }
    this.tickSockets(dt, t, ctx);
    if (this.hatchState === 'opening') {
      this.hatchT = (this.hatchT || 0) + dt; if (!this.hatchCued) { this.hatchCued = true; this.cue('hatch', null); }
      if ((this.unsealList || []).every((q) => q.unsealing?.done)) { this.hatchState = 'open'; for (const q of this.unsealList || []) q.unsealing = null; this.unsealList = null; this.pendingHatch = false; this.cue('hatchDone', null); this.sync(true); }
    }
    this.tickCores(t, wave); this.tickBeads(dt, t, wave); this.tickReader(dt, t, ctx.snap); this.fx.update(dt);
  }
  tickSeq(nd, dt) {
    const q = nd.seq; q.t += dt; const L = q.path.len, T1 = 0.32, T2 = T1 + clamp(L / 11, 0.35, 1.2);
    if (q.stage === 0 && q.t >= T1) { q.stage = 1; this.charges.push({ path: q.path, t: 0, T: T2 - T1, col: SC.readyHi }); this.cue('charge', nd); }
    if (q.stage === 1 && q.t >= T2) {
      q.stage = 2; this.pending.delete(nd.id); nd.flash = 0.1; nd.pop = 1; nd.cageK = 0;
      this.fx.burst(V3(nd.p.x, nd.p.y, Z_FACE + 0.2), 30, ['#ffffff', nd.bay.col, SC.own, SC.readyHi], { speed: 3.6, life: 0.55, size: 0.07, grav: -5, up: 1.2 });
      this.fx.burst(V3(nd.p.x, nd.p.y - 0.3, Z_FACE + 0.1), 10, ['#ffffff', '#dfe5e3'], { speed: 0.8, life: 0.9, size: 0.09, grav: 1.2, up: 0.8, dir: Math.PI / 2, spread: 1.2, drag: 2 });
      this.sync(); this.cue('lit', nd);
      for (const Lk of this.links) if (Lk.from === nd) this.charges.push({ path: polyline([V3(nd.p.x, nd.p.y, Z_PIPE), ...Lk.pts]), t: -0.05, T: 0.45, col: Lk.to.state === 'ready' ? SC.readyHi : SC.ownHi, ping: true });
    }
    if (q.t > T2 + 0.6) nd.seq = null;
  }
  tickUnseal(nd) {
    const u = nd.unsealing, T = (this.hatchT || 0) - u.d;
    if (T > 0 && !u.cued) { u.cued = true; this.cue('bolt', nd); }
    if (T > 0.12) { const v = clamp((T - 0.12) / 0.32); nd.strap.position.set(0, 0.33 - v * v * 1.2, 0.06 + v * 0.3); nd.strap.rotation.z = v * 0.8; }
    if (T > 0.46 && !u.done) { u.done = true; nd.strap.visible = false; nd.strap.position.set(0, 0.33, 0.06); nd.strap.rotation.set(0, 0, 0); nd.sealed = false; nd.state = this.nodeState(nd); nd.pop = 0.6; if (nd.state !== 'lock') nd.unlockT = 0.0001; }
  }
  tickSockets(dt, t, ctx) {
    const M = this.M, blink = Math.floor(t * 1.6) % 2 === 0, insp = this.inspecting?.kind === 'socket' ? this.inspecting : null;
    for (const k of this.socks) {
      if (k.wantOpen && k.lock > 0 && k.anim) { k.anim += dt; const u = clamp(k.anim / 0.6); k.cover.position.set(k.x + u * 0.3, k.y - u * u * 1.6, Z_BOARD + 0.62 + u * 0.5); k.cover.rotation.set(-u * 1.2, 0, u * 0.6); if (u >= 1) { k.lock = 0; k.anim = 0; k.cover.visible = false; this.cue('unlock', k); } }
      if (!k.wantOpen && k.lock === 0) { k.lock = 1; k.cover.visible = true; k.cover.position.set(k.x, k.y, Z_BOARD + 0.62); k.cover.rotation.set(0, 0, 0); }
      const hv = (ctx.hover?.kind === 'socket' && ctx.hover.sk === k.kind && ctx.hover.i === k.i) || (insp && insp.sk === k.kind && insp.i === k.i);
      k.hov = lerp(k.hov, hv ? 1 : 0, 1 - Math.exp(-16 * dt));
      const key = k.pop < 0 && Math.floor(-k.pop * 10) % 2 === 0 ? 'deny' : k.lock ? 'lock' : k.exId ? (k.kind === 'active' ? 'ready' : 'own') : blink ? 'readyHi' : 'poor';
      if (k.litKey !== key) { k.litKey = key; k.lit.material = M.st[key]; }
      if (k.pop < 0) k.pop = Math.min(0, k.pop + dt); else k.pop = Math.max(0, k.pop - dt * 2.2);
      if (k.ex) { k.ph += dt * (0.45 + k.hov * 1.4); k.ex.spin.rotation.y = k.ph - 0.42 * Math.sin(2 * k.ph); k.ex.g.scale.setScalar(1 + Math.sin(Math.max(0, k.pop) * Math.PI) * 0.3); k.ex.g.position.z = k.ex.base.z + k.hov * 0.08; const lk = k.hov > 0.5 ? 'hot' : 'lit'; if (k.ex.m && k.ex.look !== lk) { k.ex.look = lk; k.ex.m.material = M.look[lk]; } }
    }
  }
  tickCores(t, wave) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 5.2), cols = (this._cc ||= [CORE.dead, CORE.fed, SC.ready, CORE.own, CORE.bus].map((h) => new THREE.Color(h))), bus = cols[4];
    cols[2].set(SC.ready).lerp(_c.set(SC.readyHi), pulse);
    for (let i = 0; i < this.segs.length; i++) {
      const sg = this.segs[i], L = sg.L; let c;
      if (L.kind) c = bus; else { const d = L.to.dist; c = d < wave ? cols[L.lit] : cols[0]; }
      this.core.setColorAt(i, c);
    }
    this.core.instanceColor.needsUpdate = true;
  }
  tickBeads(dt, t, wave) {
    const B = this.beads; let i = 0; const N = this.beadN;
    const put = (p, col, sz) => { if (i >= N) return; _m.compose(_p.set(p.x, p.y, Z_PIPE + 0.075), _q.identity(), _s.set(sz, sz, 0.03)); B.setMatrixAt(i, _m); B.setColorAt(i, _c.set(col)); i++; };
    const flow = (pts, len, gap, speed, col, sz, ph = 0) => { if (len < 1e-3) return; const off = ((t * speed + ph) % gap + gap) % gap; for (let d = off; d < len; d += gap) put(at(pts, len, d, _a), col, sz); };
    // the spine always carries power
    for (const L of this.bus) if (L.kind !== 'drop' || this.bays.get(L.rec?.pk)?.own) flow(L.pts, L.len, 0.7, 1.1, '#e9fff1', 0.05);
    for (const L of this.links) {
      if (L.to.dist > wave) continue;
      if (L.lit === 3) flow(L.pts, L.len, 0.55, 0.7, '#d9ffe5', 0.05, L.ph);
      else if (L.lit === 2) flow(L.pts, L.len, 0.42, 1.3, '#fff1c4', 0.055, L.ph);
    }
    for (const c of this.charges) { c.t += dt; if (c.t < 0) continue; const u = clamp(c.t / c.T), d = ease(u) * c.path.len; for (let k = 0; k < 6; k++) { const dd = d - k * 0.09; if (dd < 0 || dd > c.path.len) continue; put(at(c.path.pts, c.path.len, dd, _a), k ? c.col : '#ffffff', k ? 0.09 - k * 0.008 : 0.13); } if (u >= 1 && !c.done) { c.done = true; if (c.ping) this.cue('ping', null); } }
    this.charges = this.charges.filter((c) => c.t < c.T + 0.05);
    for (let j = i; j < (this.lastBead || N); j++) B.setMatrixAt(j, _m.makeScale(0, 0, 0)); this.lastBead = i;
    B.instanceMatrix.needsUpdate = true; if (B.instanceColor) B.instanceColor.needsUpdate = true;
  }
  tickReader(dt, t, snap) {
    // drives like a plotter: a speed-limited critically damped chase, x on the rails, y on the beam
    const r = this.rd, g = this.rdGoal, w = 7;
    for (const [p, v, goal, vmax] of [['x', 'vx', g.x, 16], ['y', 'vy', g.y, 12]]) { const a = (goal - r[p]) * w * w - r[v] * 2 * w; r[v] = clamp(r[v] + a * dt, -vmax, vmax); r[p] += r[v] * dt; }
    const moving = Math.abs(r.vx) + Math.abs(r.vy) > 0.4;
    if (moving && !this.wasMoving) this.cue('drive', null); if (!moving && this.wasMoving && this.inspecting) this.cue('dock', null); this.wasMoving = moving;
    // at rest the head's screens land on whole screen pixels (snap = the camera's rig-local look point while it rests at READ_K)
    let hx = r.x, hy = r.y + (moving ? 0 : Math.sin(t * 1.3) * 0.004);
    if (snap && !moving) { const k = this.headScale(), gp = k / (TEX * READ_K), cy = hy + HEAD.scrY * k; hx = snap.x + Math.round((hx - snap.x) / gp) * gp; hy = snap.y + Math.round((cy - snap.y) / gp) * gp - HEAD.scrY * k; }
    this.gantry.position.x = hx; this.head.position.y = hy; this.head.rotation.z = moving ? clamp(-r.vx * 0.004, -0.03, 0.03) : 0;
    { const k = this.headScale(), L = Math.max(0.01, this.hoistTop - (hy + (HEAD.h / 2) * k) + 0.05); this.chords.scale.y = L; this.braces.count = clamp(Math.floor((L - 0.05) / 0.3), 0, this.braces.instanceMatrix.count); }
    // the lever (angle from upright, leaning out to the right): a pull throws it down, a spring brings it back
    if (this.leverKick) { this.leverPull += dt; this.leverT = this.leverPull < 0.16 ? 1.9 : 0.35; if (this.leverPull > 0.5) this.leverKick = 0; }
    else this.leverT = 0.35 + (this.leverReady ? Math.sin(t * 6) * 0.05 : 0);
    this.leverV += ((this.leverT - this.leverA) * 260 - this.leverV * 18) * dt; this.leverA += this.leverV * dt; this.lever.rotation.z = -this.leverA;
    const lk = this.leverReady ? (Math.floor(t * 3) % 2 ? '#ec5a3e' : '#d8463a') : '#9a5a52'; if (this.gripKey !== lk) { this.gripKey = lk; this.gripM.color.set(lk); }
    const lampKey = this.inspecting ? (this.roInfo?.tone || 'lock') : 'lock'; const lc = SC[lampKey === 'ready' ? (Math.floor(t * 2.4) % 2 ? 'readyHi' : 'ready') : lampKey] || SC.lock; if (this.lampC !== lc) { this.lampC = lc; this.lampM.color.set(lc); }
  }
  pfxScale(h, fov) { this.pfxH = h; this.pfxFov = fov; if (this.fx) this.fx.mat.uniforms.uScale.value = (h / (2 * Math.tan((fov * Math.PI) / 360))) * (this.U || 1); }
}
// polyline helpers
function polyline(pts) { let len = 0; for (let i = 0; i < pts.length - 1; i++) len += pts[i].distanceTo(pts[i + 1]); return { pts, len }; }
function at(pts, len, d, out) { let acc = 0; for (let i = 0; i < pts.length - 1; i++) { const l = pts[i].distanceTo(pts[i + 1]); if (d <= acc + l || i === pts.length - 2) { const u = l ? clamp((d - acc) / l) : 0; return out.copy(pts[i]).lerp(pts[i + 1], u); } acc += l; } return out.copy(pts[pts.length - 1]); }
function wrap(s, maxW, font) { const t = cvs(2, 2).getContext('2d'); t.font = font; const out = []; for (const para of String(s).split('\n')) { let line = ''; for (const w of para.split(/[ \t]+/).filter(Boolean)) { const tryL = line ? line + ' ' + w : w; if (t.measureText(tryL).width > maxW && line) { out.push(line); line = w; } else line = tryL; } if (line) out.push(line); } return out; }
export { onFonts };
if (typeof window !== 'undefined') window.__GeneRig = GeneRig;
