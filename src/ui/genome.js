// GENOME RIG — the 3D skill tree the LOADOUT screen bolts onto the lab wall around PHAGOO (no screen of its own).
// A bright enamel wall panel with the specimen in a mint well at its heart. Every body part (PARTS, data-driven) is a BRANCH:
// a steel junction box with the part's icon next to the cell, wired to it by an electrode lead, then GENE MODULES that grow
// outward tier by tier on concentric octagonal TIER RINGS painted on the board (inner ring = tier I). Prerequisites are steel
// conduits with a coloured power strip. A module is a chunky low-poly octagonal cartridge: steel housing, a state-coloured
// bezel, a glass face that fills with the branch's fluid and the part's hand-pixeled icon big on it, and a lamp on top.
//   owned  = face full of fluid, bezel in branch colour, green lamp, conduit lit
//   ready  = clean white face, amber bezel, blinking amber lamp      (can buy now)
//   poor   = clean white face, steel bezel, slow red lamp            (prereqs met, materials short)
//   locked = sunk into the board, grey glass, icon in silhouette, dark (a prior gene is missing)
//   sealed = hazard shutter bolted over the face (chapter-II branches until the Gum Breach is cleared)
// The NUCLEUS branch ends in the gene-socket bank (3 active + 3 passive mutation sockets). Rendered through the game's own
// pixel pass; one board texel = one icon sprite pixel at zoom 1, so the camera can rest on whole-pixel scales. Owner: SKILLTREE.
import * as THREE from 'three';
import * as IC from './icons3d.js';
import { S, slots, canAfford } from '../game/state.js';
import { PARTS, MUTATIONS } from '../game/data.js';
import { clamp, lerp, ease, rand, TAU } from '../core/math.js';

// ---------------------------------------------------------------- scale + layout (rig-local units; the cell sits at 0,0)
export const TEX = 40;                       // board texels per rig unit = icon sprite px per unit at zoom 1
const ICON = 0.5;                            // icon quad: 20 sprite px
const APO = 0.4;                             // module octagon apothem (flat-to-flat 0.8)
const PITCH = 1.0, TIER = 1.25;              // arc spacing between modules on a ring, ring-to-ring spacing
export const Z_BOARD = -1.6;
const DEPTH = 0.44;                          // module stands this far off the board (deep enough for the ink outline pass)
export const Z_FACE = Z_BOARD + DEPTH + 0.02; // icon plane (the camera rests on whole-pixel scales of this plane)
const Z_PIPE = Z_BOARD + 0.07;
const SOCK_DX = 0.66;
// known parts: order around the rings (counter-clockwise from the gun at 3 o'clock) + branch colour. Anything appended to
// PARTS later is placed after these with a colour from the cycle; ch2 = sealed behind hazard shutters until chapter II.
// Deep branches (3+ tiers) sit on the sides and diagonal corners, shallow ones on the top / bottom flats, so the whole
// tree stays ~16:8 and the overview rests at a whole-pixel zoom: gun → right, nucleus + socket bank → left, CH-II below.
const KNOWN = [
  ['gun', '#e0903e'], ['arms', '#da7758'], ['shield', '#6fa3c6'], ['stomach', '#89bd5a'], ['membrane', '#d9ab4c'],
  ['nucleus', '#b9a46a'], ['flagella', '#4fb09c'], ['mito', '#d7848f', 'ch2'], ['lysosome', '#8fbf62', 'ch2'], ['granules', '#cd6c4a', 'ch2'],
];
const CYCLE = ['#6fa3c6', '#da7758', '#4fb09c', '#d9ab4c', '#89bd5a', '#cd6c4a'];
const NAMES = { membrane: 'MEMBRANE', arms: 'PSEUDOPODS', flagella: 'FLAGELLA', stomach: 'VACUOLE', nucleus: 'NUCLEUS', shield: 'SHIELD', granules: 'GRANULES', lysosome: 'LYSOSOME', mito: 'MITOCHONDRIA', gun: 'AB-47 BLASTER' };
export const partName = (pk) => NAMES[pk] || String(PARTS[pk]?.name || pk).toUpperCase();
export const BAYS = []; // [{ pk, col, ch2, no }] in ring order (rebuilt from PARTS on every build)
export const BAY = {};
function readBays() {
  BAYS.length = 0; for (const k of Object.keys(BAY)) delete BAY[k];
  const seen = new Set(), add = (pk, col, ch2) => { if (!PARTS[pk] || seen.has(pk)) return; seen.add(pk); const b = { pk, col, ch2: !!ch2 || !!PARTS[pk].ch2, no: String(BAYS.length + 1).padStart(2, '0') }; BAYS.push(b); BAY[pk] = b; };
  for (const [pk, col, f] of KNOWN) add(pk, col, f === 'ch2');
  let i = 0; for (const pk of Object.keys(PARTS)) if (!seen.has(pk)) add(pk, PARTS[pk].color || CYCLE[i++ % CYCLE.length]);
}
readBays();
export const SOCK_KEYS = { active: ['Q', '2', '3'], passive: ['I', 'II', 'III'] };
export const ch2Open = () => !!(S.flags?.ch2 || S.flags?.boss1 || (S.chapter || 0) >= 2);
export const ch2Seen = () => BAYS.some((b) => b.ch2 && (PARTS[b.pk]?.nodes || []).some((n) => S.nodes?.[n.id]));
export const hatchShut = () => !ch2Open() && !ch2Seen();

// ---------------------------------------------------------------- small utils
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };
const snap = (v) => Math.round(v * TEX) / TEX; // onto the board texel grid
const mixHex = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
let _grad = null;
function gradMap() { if (!_grad) { _grad = new THREE.DataTexture(new Uint8Array([70, 120, 180, 255]), 4, 1, THREE.RedFormat); _grad.magFilter = _grad.minFilter = THREE.NearestFilter; _grad.generateMipmaps = false; _grad.needsUpdate = true; } return _grad; }
function toon(color, o = {}) { const m = new THREE.MeshToonMaterial({ color, gradientMap: gradMap(), ...o }); m.flatShading = true; m.fog = false; return m; }
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, fog: false, ...o });
function tex(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; }
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
// octagonal prism along z, flats on the axes (apothem a), spanning z0..z1
const octZ = (a, z0, z1) => new THREE.CylinderGeometry(a / Math.cos(Math.PI / 8), a / Math.cos(Math.PI / 8), z1 - z0, 8, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 8).translate(0, 0, (z0 + z1) / 2);
function octRingGeo(a0, a1) { // flat octagonal frame (outline collar) between apothems a0 < a1
  const s = new THREE.Shape(), r1 = a1 / Math.cos(Math.PI / 8), r0 = a0 / Math.cos(Math.PI / 8);
  for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * TAU) / 8; k ? s.lineTo(Math.cos(a) * r1, Math.sin(a) * r1) : s.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); }
  const h = new THREE.Path(); for (let k = 7; k >= 0; k--) { const a = Math.PI / 8 + (k * TAU) / 8; k === 7 ? h.moveTo(Math.cos(a) * r0, Math.sin(a) * r0) : h.lineTo(Math.cos(a) * r0, Math.sin(a) * r0); }
  s.holes.push(h); return new THREE.ShapeGeometry(s);
}
function mesh(geo, mat, cast = false) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = false; return m; }

// ---------------------------------------------------------------- icons (icons3d native sprites, 20 px) + silhouettes
const _itex = new Map();
const hasIcon = (n) => !!(n && IC.ICONS?.[n]);
function iconCanvas(name) { try { const s = IC.getIconSprite?.(name, 0); if (s?.width) return s; } catch {} return null; }
function iconTex(name, mode = '') { // mode '' = colour, 'sil' = locked silhouette
  const key = name + '|' + mode; if (_itex.has(key)) return _itex.get(key);
  let t = null; const src = hasIcon(name) ? iconCanvas(name) : null;
  if (src) {
    let c = src;
    if (mode === 'sil') { c = cvs(src.width, src.height); const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0); const id = g.getImageData(0, 0, c.width, c.height), d = id.data;
      for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 100) { d[i + 3] = 0; continue; } const l = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255, v = l < 0.3 ? [86, 95, 98] : l < 0.62 ? [112, 121, 124] : [134, 143, 146]; d[i] = v[0]; d[i + 1] = v[1]; d[i + 2] = v[2]; d[i + 3] = 255; }
      g.putImageData(id, 0, 0); }
    t = tex(c);
  }
  _itex.set(key, t); return t;
}
export const nodeIconName = (pk, n) => [n?.icon, PARTS[pk]?.icon, pk === 'gun' ? 'wpn_ab_rifle' : null, 'part_' + pk].find(hasIcon) || n?.icon || PARTS[pk]?.icon;
export const partIconName = (pk) => [PARTS[pk]?.icon, 'part_' + pk, pk === 'gun' ? 'wpn_ab_rifle' : null].find(hasIcon) || PARTS[pk]?.icon;
function hazardCanvas(w = 29, h = 8) { const c = cvs(w, h), g = c.getContext('2d'); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { g.fillStyle = y === 0 || y === h - 1 ? '#4a5356' : (((x + y) / 3) | 0) % 2 ? '#4a5356' : '#ebbd4e'; g.fillRect(x, y, 1, 1); } return c; } // hazard tape: one texel per board texel

// ---------------------------------------------------------------- tier rings: parallel octagons, parametrised by arc length (CCW from 3 o'clock)
class Ring {
  constructor(W, H, c) {
    this.W = W; this.H = H; this.c = c;
    const v = [[W, 0], [W, H - c], [W - c, H], [-(W - c), H], [-W, H - c], [-W, -(H - c)], [-(W - c), -H], [W - c, -H], [W, -(H - c)], [W, 0]];
    this.seg = []; let s = 0;
    for (let i = 0; i < v.length - 1; i++) { const [ax, ay] = v[i], [bx, by] = v[i + 1], l = Math.hypot(bx - ax, by - ay); if (l < 1e-6) continue; const tx = (bx - ax) / l, ty = (by - ay) / l; this.seg.push({ ax, ay, tx, ty, nx: ty, ny: -tx, l, s }); s += l; }
    this.P = s;
  }
  at(s, out = {}) {
    s = ((s % this.P) + this.P) % this.P; let g = this.seg[this.seg.length - 1]; for (const q of this.seg) if (s < q.s + q.l) { g = q; break; }
    const u = s - g.s; out.x = g.ax + g.tx * u; out.y = g.ay + g.ty * u; out.nx = g.nx; out.ny = g.ny; return out;
  }
}
const ringFor = (L, t) => new Ring(L.W0 + t * TIER, L.H0 + t * TIER, L.C0 + t * TIER * (2 - Math.SQRT2));

function tierMap(nodes) {
  const by = Object.fromEntries(nodes.map((n) => [n.id, n])), tier = {};
  const tf = (n, seen = new Set()) => { if (tier[n.id] != null) return tier[n.id]; if (seen.has(n.id)) return 0; seen.add(n.id); const rq = (n.req || []).map((r) => by[r]).filter(Boolean); return (tier[n.id] = rq.length ? 1 + Math.max(...rq.map((r) => tf(r, seen))) : 0); };
  nodes.forEach((n) => tf(n)); return tier;
}
// the whole tree: ring sizes, branch spans, node + hub positions (pure data; no meshes)
function layoutTree() {
  const br = BAYS.map((b) => { const nodes = PARTS[b.pk].nodes || [], tier = tierMap(nodes), tiers = []; nodes.forEach((n) => (tiers[tier[n.id]] ||= []).push(n)); for (let i = 0; i < tiers.length; i++) tiers[i] ||= [];
    const w = Math.max(1, ...tiers.map((l) => l.length), b.pk === 'nucleus' ? 3 : 0); return { b, nodes, tier, tiers, w }; });
  // ring 0: wide octagon (16:9 screens), grown until every ring holds all the modules that sit on it (appended parts grow it)
  const maxT0 = Math.max(0, ...br.map((x) => x.tiers.length - 1)), fits = (L) => { for (let t = 0; t <= maxT0; t++) if (ringFor(L, t).P < br.reduce((a, x) => a + (x.tiers[t]?.length || 0), 0) * PITCH * 1.08) return false; return true; };
  let k = 1; const base = { W0: 3.05, H0: 2.1, C0: 1.0 }, L = { ...base };
  for (let i = 0; i < 60 && !fits(L); i++) { k += 0.03; L.W0 = base.W0 * k; L.H0 = base.H0 * (1 + (k - 1) * 0.6); L.C0 = base.C0 * k; }
  const R0 = ringFor(L, 0), unit = R0.P / br.reduce((a, x) => a + x.w, 0);
  let s = -br[0].w * unit / 2; for (const x of br) { x.s0 = s; x.s1 = s + x.w * unit; x.sc = (x.s0 + x.s1) / 2; x.frac = x.sc / R0.P; s = x.s1; }
  const maxT = Math.max(0, ...br.map((x) => x.tiers.length - 1)), rings = []; for (let t = 0; t <= maxT + 1; t++) rings.push(ringFor(L, t));
  const pos = {}; // id → { s, t, x, y, nx, ny }
  for (let t = 0; t <= maxT; t++) {
    const R = rings[t], on = [];
    for (const x of br) {
      const list = x.tiers[t]; if (!list?.length) continue; const sc = x.frac * R.P;
      const want = list.map((n) => { const ps = (n.req || []).map((r) => pos[r]).filter((p) => p && p.t < t); if (!ps.length) return sc; let a = 0; for (const p of ps) { let f = p.s / rings[p.t].P; if (f - x.frac > 0.5) f -= 1; if (x.frac - f > 0.5) f += 1; a += f; } return (a / ps.length) * R.P; });
      const ord = list.map((n, i) => i).sort((a, b) => want[a] - want[b] || a - b), mid = want.reduce((a, v) => a + v, 0) / want.length;
      ord.forEach((i, j) => { const s = mid + (j - (list.length - 1) / 2) * PITCH; on.push({ id: list[i].id, s, want: s, x }); });
    }
    // relax: every pair of neighbours on the ring keeps one pitch of arc between them (circular)
    for (let it = 0; it < 60; it++) {
      on.sort((a, b) => a.s - b.s); let moved = false;
      for (let i = 0; i < on.length; i++) { const a = on[i], b = on[(i + 1) % on.length]; if (a === b) break; let gap = b.s - a.s; if (i === on.length - 1) gap += R.P; const d = PITCH * 1.02 - gap; if (d > 1e-4) { a.s -= d / 2; b.s += d / 2; moved = true; } }
      for (const q of on) q.s += (q.want - q.s) * 0.02; // drift back toward where the parents want them
      if (!moved) break;
    }
    for (const q of on) { const p = R.at(q.s); pos[q.id] = { s: q.s, t, x: snap(p.x), y: snap(p.y), nx: p.nx, ny: p.ny, ring: R }; }
  }
  // hubs: a ring inside ring 0, same arc fraction as the branch centre
  const HR = new Ring(L.W0 - 0.95, L.H0 - 0.92, Math.max(0.3, L.C0 - 0.5)), hubs = [];
  for (const x of br) {
    // the branch's own centre for its hub: mean fraction of its tier-0 modules (keeps the hub in front of them)
    const t0 = (x.tiers[0] || []).map((n) => pos[n.id]).filter(Boolean); let f = x.frac;
    if (t0.length) { let a = 0; for (const p of t0) { let g = p.s / R0.P; if (g - x.frac > 0.5) g -= 1; if (x.frac - g > 0.5) g += 1; a += g; } f = a / t0.length; }
    hubs.push({ x, s: f * HR.P, want: f * HR.P });
  }
  for (let it = 0; it < 60; it++) { hubs.sort((a, b) => a.s - b.s); let moved = false; for (let i = 0; i < hubs.length; i++) { const a = hubs[i], b = hubs[(i + 1) % hubs.length]; if (a === b) break; let gap = b.s - a.s; if (i === hubs.length - 1) gap += HR.P; const d = 0.86 - gap; if (d > 1e-4) { a.s -= d / 2; b.s += d / 2; moved = true; } } for (const q of hubs) q.s += (q.want - q.s) * 0.03; if (!moved) break; }
  for (const q of hubs) { const h = HR.at(q.s); q.x.hub = { x: snap(h.x), y: snap(h.y), nx: h.nx, ny: h.ny, frac: q.s / HR.P }; }
  // the whole tree's mean module fraction per branch (socket bank placement etc.)
  for (const x of br) { const ps = x.nodes.map((n) => pos[n.id]).filter(Boolean); let a = 0; for (const p of ps) { let g = p.s / rings[p.t].P; if (g - x.frac > 0.5) g -= 1; if (x.frac - g > 0.5) g += 1; a += g; } x.mfrac = ps.length ? a / ps.length : x.frac; }
  return { L, rings, br, pos, maxT, R0, HR };
}

// ---------------------------------------------------------------- pixel particles (square points; sparks, steam)
const PFX_VS = /* glsl */`attribute float aSize; attribute float aAlpha; attribute vec3 aCol; uniform float uScale; varying vec3 vC; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aAlpha > 0.0 ? max(1.0, floor(aSize * uScale / -mv.z + 0.5)) : 0.0; vC = aCol; vA = aAlpha; }`;
const PFX_FS = /* glsl */`varying vec3 vC; varying float vA; void main(){ if (vA < 0.5) discard; gl_FragColor = vec4(vC, 1.0); }`;
class PixFx {
  constructor(parent, n = 360) {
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

// ---------------------------------------------------------------- the board texture: painted lab panel (1 texel = 1/TEX unit)
const PAL = {
  board: [234, 231, 220], board2: [226, 222, 210], seam: [208, 205, 192], rivet: [182, 186, 180], rivetHi: [247, 245, 238],
  well: [208, 229, 216], wellRim: [158, 186, 170], wellRim2: [233, 243, 236], ring: [196, 199, 190], ringHi: [244, 242, 234], sealed: [214, 210, 198],
};
const rgbOf = (h) => { const c = new THREE.Color(h); return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]; };

// ---------------------------------------------------------------- the rig
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = V3(), _p = V3(), _a = V3(), _b = V3(), _zAxis = V3(0, 0, 1), _c = new THREE.Color(), _c2 = V3();
const stepE = (k, n = 5) => Math.round(clamp(k) * n) / n; // stepped easing: mechanical, frame-by-frame
export class GeneRig {
  constructor() { this.built = false; this.cue = () => {}; this.hatchState = 'open'; }
  build() {
    if (this.built) return; this.built = true; readBays();
    const R = (this.root = new THREE.Group()); R.name = 'gene-rig'; this.proxies = []; this.nodes = new Map(); this.bays = new Map(); this.segs = []; this.socks = []; this.pieces = [];
    this.mats(); this.geos();
    this.lay = layoutTree();
    for (const x of this.lay.br) this.buildBranch(x);
    this.computeBoxes(); this.buildBoard(); this.buildConduits(); this.buildSockets(); this.buildLeads(); this.buildHighlights();
    this.fx = new PixFx(R); this.packets = []; this.packetMesh = new THREE.InstancedMesh(this.G.unit, this.M.packet, 48); this.packetMesh.frustumCulled = false; this.packetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 48; i++) { this.packetMesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.packetMesh.setColorAt(i, _c.set('#ffffff')); } R.add(this.packetMesh);
    this.ray = new THREE.Raycaster();
  }
  mats() {
    const M = (this.M = {});
    M.housing = toon('#c3cacc'); M.housingD = toon('#9aa4a7'); M.hub = toon('#a7b0b3'); M.hubFace = basic('#f4f1e8'); M.bank = toon('#b4bcbf');
    M.bz = { ready: toon('#f0b83c'), poor: toon('#c9d0d2'), lock: toon('#8e989b'), sealed: toon('#8e989b') };
    M.bzOwn = {}; M.fluid = {}; M.faceOwn = {}; M.lead = {};
    for (const b of BAYS) { M.bzOwn[b.pk] = toon(b.col); M.fluid[b.pk] = basic(mixHex(b.col, '#ffffff', 0.42)); M.faceOwn[b.pk] = basic(mixHex(b.col, '#ffffff', 0.72)); M.lead[b.pk] = toon(mixHex(b.col, '#3b4446', 0.15)); }
    M.face = basic('#fbfaf5'); M.faceLock = basic('#b4bcbe'); M.faceFlash = basic('#ffffff');
    M.lampOff = basic('#6a7477'); M.lampG = basic('#5ed17e'); M.lampGd = basic('#3d8a53'); M.lampA = basic('#ffc23d'); M.lampAd = basic('#9a6a16'); M.lampR = basic('#ec4f3a'); M.lampRd = basic('#7b2a1f');
    M.shadow = new THREE.MeshBasicMaterial({ color: 0x1d2a2c, transparent: true, opacity: 0.16, depthWrite: false, fog: false });
    M.hazard = basic('#ffffff', { map: tex(hazardCanvas()) }); M.hazardS = basic('#ffffff', { map: tex(hazardCanvas(21, 6)) }); M.bolt = toon('#d9dddc'); M.coverPlate = toon('#cdd3d4');
    M.pipe = toon('#9ea8ab'); M.elbow = toon('#b3bcbf'); M.strip = basic('#ffffff'); M.packet = basic('#ffffff');
    M.collar = basic('#27302f'); M.collarHot = basic('#27302f'); M.collarBad = basic('#d9432f');
    M.cart = { active: toon('#e3a83a'), passive: toon('#62b07c') }; M.cartBody = toon('#59646a'); M.sockIn = basic('#3a4447');
    M.clip = toon('#c58e52');
    M.icon = new Map(); // name|mode → material
  }
  iconMat(name, mode = '') { const k = name + '|' + mode; let m = this.M.icon.get(k); if (m === undefined) { const t = iconTex(name, mode); m = t ? basic('#ffffff', { map: t, transparent: true, alphaTest: 0.5 }) : null; this.M.icon.set(k, m); } return m; }
  geos() {
    const G = (this.G = {});
    G.housing = octZ(APO, 0.02, DEPTH - 0.06); G.bezel = octZ(APO + 0.005, DEPTH - 0.06, DEPTH - 0.015);
    G.face = box(0.6, 0.6, 0.03, 0, 0, DEPTH - 0.01); G.fluid = new THREE.PlaneGeometry(0.6, 0.6).translate(0, 0.3, 0); // anchored at its bottom edge
    G.icon = new THREE.PlaneGeometry(ICON, ICON); G.lamp = box(0.16, 0.055, 0.05, 0, APO - 0.05, DEPTH - 0.02);
    G.shadow = new THREE.ShapeGeometry((() => { const s = new THREE.Shape(), r = APO / Math.cos(Math.PI / 8); for (let k = 0; k < 8; k++) { const a = Math.PI / 8 + (k * TAU) / 8; k ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } return s; })());
    G.shutter = box(0.725, 0.2, 0.03, 0, -0.02, DEPTH + 0.025); G.bolts = [[-0.3, -0.02], [0.3, -0.02]].map(([x, y]) => box(0.075, 0.075, 0.04, x, y, DEPTH + 0.05)); // a strap of hazard tape across the face, bolted at both ends
    G.proxy = box(0.9, 0.9, 0.7, 0, 0, DEPTH / 2);
    G.collar = octRingGeo(APO + 0.04, APO + 0.1);
    G.unit = new THREE.BoxGeometry(1, 1, 1);
    // hub: a squat steel junction box (square, chamfered) with an enamel icon window, a spout toward the cell
    G.hubBody = box(0.66, 0.66, DEPTH - 0.04, 0, 0, (DEPTH - 0.04) / 2 + 0.02); G.hubLip = box(0.72, 0.08, DEPTH - 0.02, 0, 0.3, (DEPTH - 0.02) / 2 + 0.02);
    G.hubFace = box(0.56, 0.5, 0.02, 0, -0.03, DEPTH); G.hubLamp = box(0.12, 0.045, 0.04, 0.2, 0.3, DEPTH + 0.01);
    // socket + cartridge
    G.sock = box(0.54, 0.62, 0.17, 0, 0, DEPTH - 0.085); G.sockIn = box(0.4, 0.46, 0.02, 0, -0.02, DEPTH);
    G.sockLamp = box(0.1, 0.04, 0.04, 0, 0.27, DEPTH + 0.01); G.cover = box(0.5, 0.56, 0.03, 0, 0, DEPTH + 0.03); G.coverStrap = box(0.525, 0.15, 0.03, 0, 0, DEPTH + 0.05);
    G.coverBolts = [[-0.19, 0.21], [0.19, 0.21], [-0.19, -0.21], [0.19, -0.21]].map(([x, y]) => box(0.06, 0.06, 0.03, x, y, DEPTH + 0.055));
    G.cart = box(0.36, 0.42, 0.14, 0, 0, 0); G.cartBand = box(0.37, 0.08, 0.15, 0, 0.15, 0); G.cartFace = new THREE.PlaneGeometry(0.3, 0.3).translate(0, -0.03, 0.071);
  }

  // ---------------- one branch: hub + modules + edges
  buildBranch(x) {
    const { b } = x, pk = b.pk, R = this.root, M = this.M, G = this.G, h = x.hub;
    const rec = { bay: b, pk, nodes: [], edges: [], hub: h, x }; this.bays.set(pk, rec);
    // hub
    const hg = new THREE.Group(); hg.position.set(h.x, h.y, Z_BOARD); R.add(hg); rec.hg = hg;
    hg.add(mesh(G.hubBody, M.hub, true), mesh(G.hubLip, M.housingD), mesh(G.hubFace, M.hubFace));
    const im = this.iconMat(partIconName(pk)); if (im) { const q = mesh(G.icon, im); q.position.set(0, -0.03, DEPTH + 0.012); hg.add(q); }
    rec.hubLamp = mesh(G.hubLamp, M.lampOff); hg.add(rec.hubLamp);
    const sh = mesh(G.shadow, M.shadow); sh.scale.setScalar(0.92); sh.position.set(0.05, -0.065, 0.004); hg.add(sh);
    const hp = mesh(box(0.8, 0.8, 0.7, 0, 0, DEPTH / 2), basic(0, { visible: false })); hp.userData.hit = { kind: 'hub', pk }; hg.add(hp); this.proxies.push(hp);
    this.piece(hg, 0.18 + h.frac * 0.0, 0.16, 'push');
    // modules
    for (const n of x.nodes) { const p = this.lay.pos[n.id]; if (!p) continue; const nd = this.buildModule(b, n, p, x.tier[n.id]); rec.nodes.push(nd); this.nodes.set(n.id, nd); }
    // edges: hub → roots, parent → child (in-branch prerequisites only; cross-branch ones are listed in the readout)
    const port = (nd, dir) => ({ x: nd.p.x + nd.p.nx * dir * (APO + 0.02), y: nd.p.y + nd.p.ny * dir * (APO + 0.02) });
    const horiz = (nx, ny) => Math.abs(nx) >= Math.abs(ny) - 1e-3;
    const route = (a, bb, nx, ny) => (horiz(nx, ny) ? routeH(a, bb) : routeV(a, bb)).map((q) => V3(q.x, q.y, Z_PIPE));
    const hubOut = { x: h.x + h.nx * 0.34, y: h.y + h.ny * 0.34 };
    for (const nd of rec.nodes) {
      const reqs = (nd.n.req || []).map((r) => this.nodes.get(r)).filter((q) => q && q.pk === pk);
      if (!reqs.length) rec.edges.push({ pts: route(hubOut, port(nd, -1), h.nx, h.ny), from: null, to: nd, kind: 'root' });
      for (const rq of reqs) rec.edges.push({ pts: route(port(rq, 1), port(nd, -1), rq.p.nx, rq.p.ny), from: rq, to: nd, kind: 'req' });
    }
    const pathTo = (nd, seen = new Set()) => { if (seen.has(nd.id)) return []; seen.add(nd.id); const e = rec.edges.find((q) => q.to === nd); if (!e) return []; const pre = e.from ? pathTo(e.from, seen) : [V3(h.x, h.y, Z_PIPE)]; return [...pre, ...e.pts.map((v) => v.clone()), V3(nd.p.x, nd.p.y, Z_PIPE + 0.1)]; };
    for (const nd of rec.nodes) nd.path = pathTo(nd);
  }
  buildModule(b, n, p, t) {
    const G = this.G, M = this.M, g = new THREE.Group(); g.position.set(p.x, p.y, Z_BOARD); this.root.add(g);
    const nd = { id: n.id, pk: b.pk, n, bay: b, p, t, g, fill: 0, state: null, kick: 0, hov: 0, fx: null, z: 0, flash: 0, pop: 0 };
    nd.shadow = mesh(G.shadow, M.shadow); nd.shadow.position.set(0.055, -0.07, 0.004); g.add(nd.shadow);
    nd.body = new THREE.Group(); g.add(nd.body);
    nd.housing = mesh(G.housing, M.housing, true); nd.bezel = mesh(G.bezel, M.bz.poor); nd.face = mesh(G.face, M.face);
    nd.fluid = mesh(G.fluid, M.fluid[b.pk]); nd.fluid.position.set(0, -0.3, DEPTH + 0.0065);
    const iname = nodeIconName(b.pk, n); nd.iconOn = this.iconMat(iname); nd.iconSil = this.iconMat(iname, 'sil') || nd.iconOn;
    nd.icon = nd.iconOn ? mesh(G.icon, nd.iconOn) : new THREE.Object3D(); nd.icon.position.set(0, 0, DEPTH + 0.012);
    nd.lamp = mesh(G.lamp, M.lampOff);
    nd.shutter = new THREE.Group(); nd.shutter.add(mesh(G.shutter, M.hazard), ...G.bolts.map((q) => mesh(q, M.bolt))); nd.shutter.visible = false;
    nd.body.add(nd.housing, nd.bezel, nd.face, nd.fluid, nd.icon, nd.lamp, nd.shutter);
    const px = mesh(G.proxy, basic(0, { visible: false })); px.userData.hit = { kind: 'node', id: n.id, pk: b.pk }; g.add(px); this.proxies.push(px);
    this.setFill(nd, 0);
    nd.piece = this.piece(g, 0.3 + t * 0.07 + Math.random() * 0.05, 0.16, 'module');
    return nd;
  }
  setFill(nd, k) { nd.fill = k; nd.fluid.visible = k > 0.001; nd.fluid.scale.set(1, Math.max(1e-3, k), 1); }
  piece(o, d, l, mode, extra = {}) { const p = { o, d, l, mode, p0: o.position.clone(), s0: o.scale.clone(), ...extra }; this.pieces.push(p); return p; }

  // ---------------- framing boxes
  computeBoxes() {
    const pad = APO + 0.12, grow = (B, x, y, r = pad) => { B.x0 = Math.min(B.x0, x - r); B.x1 = Math.max(B.x1, x + r); B.y0 = Math.min(B.y0, y - r); B.y1 = Math.max(B.y1, y + r); };
    const T = { x0: -1.3, x1: 1.3, y0: -1.3, y1: 1.3 };
    for (const rec of this.bays.values()) {
      const B = { x0: rec.hub.x - 0.45, x1: rec.hub.x + 0.45, y0: rec.hub.y - 0.45, y1: rec.hub.y + 0.45 };
      for (const nd of rec.nodes) grow(B, nd.p.x, nd.p.y);
      rec.box = B; grow(T, B.x0, B.y0, 0); grow(T, B.x1, B.y1, 0);
    }
    // the nucleus also carries the socket bank, one ring further out
    const nu = this.bays.get('nucleus');
    if (nu) {
      const deep = Math.max(0, ...nu.nodes.map((q) => q.t)) + 1, R = this.lay.rings[deep] || ringFor(this.lay.L, deep);
      const sc = nu.x.mfrac * R.P, c = R.at(sc); this.bank = { x: snap(c.x), y: snap(c.y), nx: c.nx, ny: c.ny, s: sc, R };
      const tx = Math.abs(c.ny), ty = Math.abs(c.nx), hw = SOCK_DX * 3 + 0.2; // the bank lies along the ring tangent
      const B = nu.box; grow(B, c.x - hw * tx - 0.5 * ty, c.y - hw * ty - 0.5 * tx, 0.1); grow(B, c.x + hw * tx + 0.5 * ty, c.y + hw * ty + 0.5 * tx, 0.1); grow(T, B.x0, B.y0, 0); grow(T, B.x1, B.y1, 0);
    }
    this.tree = T;
  }

  // ---------------- the painted wall panel
  buildBoard() {
    const T = this.tree, m = 6; this.boardBox = { x0: Math.floor(T.x0 - m), x1: Math.ceil(T.x1 + m), y0: Math.floor(T.y0 - m * 0.75), y1: Math.ceil(T.y1 + m * 0.75) };
    const B = this.boardBox, w = (B.x1 - B.x0) * TEX, h = (B.y1 - B.y0) * TEX;
    this.boardC = cvs(w, h); this.boardT = tex(this.boardC);
    const geo = new THREE.PlaneGeometry(B.x1 - B.x0, B.y1 - B.y0).translate((B.x0 + B.x1) / 2, (B.y0 + B.y1) / 2, Z_BOARD);
    this.board = mesh(geo, basic('#ffffff', { map: this.boardT })); this.board.renderOrder = -1; this.root.add(this.board);
    this.paintBoard();
  }
  paintBoard() {
    const B = this.boardBox, c = this.boardC, W = c.width, H = c.height, g = c.getContext('2d', { willReadFrequently: true }), id = g.createImageData(W, H), d = id.data;
    const X = (x) => Math.round((x - B.x0) * TEX), Y = (y) => Math.round((B.y1 - y) * TEX);
    const put = (x, y, col) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = (y * W + x) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255; };
    const get = (x, y) => { const i = (y * W + x) * 4; return [d[i], d[i + 1], d[i + 2]]; };
    // base enamel + faint mottling
    let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const r = rnd(); put(x, y, r < 0.06 ? PAL.board2 : PAL.board); }
    // panel seams every 4 units + rivets at the crossings (the wall is bolted sheet)
    for (let gx = Math.ceil(B.x0 / 4) * 4; gx <= B.x1; gx += 4) for (let y = 0; y < H; y++) put(X(gx), y, PAL.seam);
    for (let gy = Math.ceil(B.y0 / 4) * 4; gy <= B.y1; gy += 4) for (let x = 0; x < W; x++) put(x, Y(gy), PAL.seam);
    for (let gx = Math.ceil(B.x0 / 4) * 4; gx <= B.x1; gx += 4) for (let gy = Math.ceil(B.y0 / 4) * 4; gy <= B.y1; gy += 4) for (const [ox, oy] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) { const x = X(gx) + ox, y = Y(gy) + oy; put(x, y, PAL.rivet); put(x - 1, y - 1, PAL.rivetHi); put(x, y + 1, PAL.seam); put(x + 1, y, PAL.seam); }
    // branch zones: a pale tint of the branch colour under its modules + conduits (painted lab floor-plan), 1-texel rim
    const zone = new Uint8Array(W * H), stamp = (cx, cy, r, v, oct = true) => { const x0 = X(cx), y0 = Y(cy), R = Math.round(r * TEX), D = Math.round(R * Math.SQRT2); for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) { if (oct && Math.abs(x) + Math.abs(y) > D) continue; const X2 = x0 + x, Y2 = y0 + y; if (X2 >= 0 && Y2 >= 0 && X2 < W && Y2 < H) zone[Y2 * W + X2] = v; } };
    const shut = this.sealedNow();
    this.lay.br.forEach((x, i) => {
      const rec = this.bays.get(x.b.pk); if (!rec) return; const v = i + 1;
      for (const e of rec.edges) for (let k = 0; k < e.pts.length - 1; k++) { const a = e.pts[k], b2 = e.pts[k + 1], n = Math.ceil(a.distanceTo(b2) * TEX / 3) + 1; for (let j = 0; j <= n; j++) stamp(lerp(a.x, b2.x, j / n), lerp(a.y, b2.y, j / n), 0.22, v, false); }
      for (const nd of rec.nodes) stamp(nd.p.x, nd.p.y, 0.6, v); stamp(rec.hub.x, rec.hub.y, 0.5, v);
      if (x.b.pk === 'nucleus' && this.bank) { const bk = this.bank, tx = -bk.ny, ty = bk.nx; for (let j = -3; j <= 3; j++) stamp(bk.x + tx * j * SOCK_DX, bk.y + ty * j * SOCK_DX, 0.52, v); }
    });
    const tint = this.lay.br.map((x) => { const sealed = x.b.ch2 && shut; const c = rgbOf(sealed ? '#c9c6bb' : x.b.col), k = sealed ? 0.55 : 0.8; return { fill: PAL.board.map((v, j) => Math.round(v + (c[j] - v) * (1 - k))), rim: PAL.board.map((v, j) => Math.round(v + (c[j] - v) * (1 - k * 0.55))), sealed }; });
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const v = zone[y * W + x]; if (!v) continue; const T = tint[v - 1], edge = zone[y * W + x - 1] !== v || zone[y * W + x + 1] !== v || zone[(y - 1) * W + x] !== v || zone[(y + 1) * W + x] !== v;
      put(x, y, edge ? T.rim : T.sealed && ((x + y) >> 2) % 2 ? PAL.sealed : T.fill);
    }
    // tier rings: dotted contour lines (only where a branch has a module on that ring) — tier structure at a glance
    const rings = this.lay.rings, maxT = this.lay.maxT;
    for (let t = 0; t <= maxT; t++) {
      const R = rings[t], spans = []; for (const x of this.lay.br) if (x.tiers[t]?.length) { const ss = x.tiers[t].map((n) => this.lay.pos[n.id].s); spans.push([Math.min(...ss) - 0.9, Math.max(...ss) + 0.9]); }
      if (t <= 1) spans.splice(0, spans.length, [0, R.P]); // the inner two rings run all the way round
      for (const [s0, s1] of spans) for (let s = s0; s <= s1; s += 1 / TEX) { const p = R.at(s), k = Math.round(s * TEX); if (k % 6 > 2) continue; const xx = X(p.x), yy = Y(p.y); if (xx < 1 || yy < 1 || xx >= W - 1 || yy >= H - 1 || zone[yy * W + xx]) continue; put(xx, yy, PAL.ring); put(xx + Math.round(-p.nx), yy + Math.round(p.ny), PAL.ringHi); }
    }
    // specimen well: mint octagon behind the cell, stepped rim (dark outer line, light inner bevel)
    const inOct = (x, y, R) => Math.abs(x) <= R && Math.abs(y) <= R && Math.abs(x) + Math.abs(y) <= R * 1.36, WR = Math.round(1.12 * TEX), cx = X(0), cy = Y(0);
    for (let y = -WR; y <= WR; y++) for (let x = -WR; x <= WR; x++) { if (!inOct(x, y, WR)) continue; put(cx + x, cy + y, !inOct(x, y, WR - 2) ? PAL.wellRim : !inOct(x, y, WR - 3) && y < 0 ? PAL.wellRim2 : PAL.well); }
    g.putImageData(id, 0, 0); this.boardT.needsUpdate = true; this.boardSealed = shut;
  }
  sealedNow() { return this.hatchState !== 'open'; }

  // ---------------- conduits (instanced): steel pipe + a front power strip that lights by state
  buildConduits() {
    const T = 0.09, elbows = []; this.segs = [];
    for (const rec of this.bays.values()) for (const e of rec.edges) {
      e.segs = []; let acc = 0;
      for (let i = 0; i < e.pts.length - 1; i++) { const a = e.pts[i], b = e.pts[i + 1], len = a.distanceTo(b); if (len < 1e-3) continue; const sg = { a, b, len, dir: b.clone().sub(a).normalize(), e, rec, d0: acc }; acc += len; e.segs.push(sg); this.segs.push(sg); if (i > 0) elbows.push({ p: a, rec, e }); }
    }
    const n = Math.max(1, this.segs.length), M = this.M, G = this.G;
    this.pipe = new THREE.InstancedMesh(G.unit, M.pipe, n); this.strip = new THREE.InstancedMesh(G.unit, M.strip, n); this.elbow = new THREE.InstancedMesh(G.unit, M.elbow, Math.max(1, elbows.length));
    this.elbows = elbows; this.condT = T;
    for (const m of [this.pipe, this.strip, this.elbow]) { m.frustumCulled = false; this.root.add(m); }
    this.segs.forEach((sg, i) => this.strip.setColorAt(i, _c.set('#8a9497')));
    this.drawConduits(1);
  }
  drawConduits(A) { // A: assembly 0..1 → runs extend outward in order
    const T = this.condT, grow = (t) => clamp((A - 0.3 - t * 0.06) / 0.14);
    this.segs.forEach((sg, i) => {
      const k = grow(sg.e.to?.t ?? 0), L = sg.len * k; _q.setFromUnitVectors(_zAxis, sg.dir);
      _p.copy(sg.a).addScaledVector(sg.dir, L / 2); const on = L > 1e-4; _s.set(on ? T : 0, on ? T : 0, on ? L + T * 0.5 : 0); _m.compose(_p, _q, _s); this.pipe.setMatrixAt(i, _m);
      _p.z += T / 2 + 0.004; _s.set(on ? 0.04 : 0, on ? 0.04 : 0, L); _m.compose(_p, _q, _s); this.strip.setMatrixAt(i, _m);
    });
    this.elbows.forEach((el, i) => { const k = grow(el.e.to?.t ?? 0) > 0.5 ? 1 : 0; _m.compose(el.p, _q.identity(), _s.setScalar(k * 0.13)); this.elbow.setMatrixAt(i, _m); });
    this.pipe.instanceMatrix.needsUpdate = this.strip.instanceMatrix.needsUpdate = this.elbow.instanceMatrix.needsUpdate = true;
  }

  // ---------------- gene socket bank at the end of the nucleus branch
  buildSockets() {
    const bk = this.bank; if (!bk) return; const R = this.root, M = this.M, G = this.G;
    let ang = Math.atan2(bk.nx, -bk.ny); if (ang > Math.PI / 2 - 1e-3) ang -= Math.PI; if (ang < -Math.PI / 2 - 1e-3) ang += Math.PI; // ring tangent, reading left → right / top → bottom
    const bg = new THREE.Group(); bg.position.set(bk.x, bk.y, Z_BOARD); bg.rotation.z = ang; R.add(bg); this.bankG = bg;
    bg.add(mesh(box(SOCK_DX * 6 + 0.22, 0.86, DEPTH - 0.16, 0, 0, (DEPTH - 0.16) / 2 + 0.02), M.bank, true));
    bg.add(mesh(box(0.06, 0.8, DEPTH - 0.1, 0, 0, (DEPTH - 0.1) / 2 + 0.02), M.housingD));
    const sh = mesh(box(SOCK_DX * 6 + 0.22, 0.86, 0.001, 0.06, -0.07, 0.004), M.shadow); bg.add(sh);
    for (const kind of ['active', 'passive']) for (let i = 0; i < 3; i++) {
      const lx = kind === 'active' ? (i - 2.5) * SOCK_DX : (i + 0.5) * SOCK_DX, g = new THREE.Group(); g.position.set(lx, 0, 0); g.rotation.z = -ang; bg.add(g); // each socket stays upright
      const k = { kind, i, g, lock: 1 }; g.add(mesh(G.sock, M.housing), mesh(G.sockIn, M.sockIn)); k.lamp = mesh(G.sockLamp, M.lampOff); g.add(k.lamp);
      k.cover = new THREE.Group(); k.cover.add(mesh(G.cover, M.coverPlate), mesh(G.coverStrap, M.hazardS), ...G.coverBolts.map((q) => mesh(q, M.housingD))); g.add(k.cover);
      const cart = new THREE.Group(); cart.position.set(0, -0.02, DEPTH + 0.08); cart.add(mesh(G.cart, M.cartBody), mesh(G.cartBand, M.cart[kind])); k.faceM = new THREE.Mesh(G.cartFace, basic('#ffffff', { transparent: true, alphaTest: 0.5 })); cart.add(k.faceM); cart.visible = false; g.add(cart); k.cart = cart;
      const px = mesh(box(0.6, 0.7, 0.7, 0, 0, DEPTH / 2), basic(0, { visible: false })); px.userData.hit = { kind: 'socket', sk: kind, i }; g.add(px); this.proxies.push(px);
      this.socks.push(k);
    }
    this.piece(bg, 0.55, 0.16, 'push');
  }
  // ---------------- electrode leads (dynamic): hub → the cell's membrane, one per branch
  buildLeads() {
    const N = 6; this.leadN = N; this.leads = new THREE.InstancedMesh(this.G.unit, this.M.pipe, BAYS.length * N); this.clips = new THREE.InstancedMesh(this.G.unit, this.M.clip, BAYS.length);
    for (const m of [this.leads, this.clips]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.root.add(m); }
    BAYS.forEach((b, i) => { const c = new THREE.Color(mixHex(b.col, '#4a5456', 0.2)); for (let k = 0; k < N; k++) this.leads.setColorAt(i * N + k, c); });
  }
  buildHighlights() {
    const M = this.M; this.hovC = mesh(this.G.collar, M.collarHot); this.selC = mesh(this.G.collar, M.collar); this.badC = mesh(this.G.collar, M.collarBad);
    for (const m of [this.hovC, this.selC, this.badC]) { m.visible = false; m.renderOrder = 1; this.root.add(m); }
    // hub / socket selection: a square collar
    const sq = new THREE.Shape(); sq.moveTo(-0.5, -0.5); sq.lineTo(0.5, -0.5); sq.lineTo(0.5, 0.5); sq.lineTo(-0.5, 0.5); const hole = new THREE.Path(); hole.moveTo(-0.44, -0.44); hole.lineTo(-0.44, 0.44); hole.lineTo(0.44, 0.44); hole.lineTo(0.44, -0.44); sq.holes.push(hole);
    this.sqC = mesh(new THREE.ShapeGeometry(sq), M.collar); this.sqC.visible = false; this.root.add(this.sqC);
  }

  // ================================================================ attach / state
  attach(scene, P, model) { this.build(); this.P = P; this.m = model; scene.add(this.root); this.place(); this.sync(true); }
  detach() { this.root?.parent?.remove(this.root); this.P = null; this.m = null; }
  place() { const P = this.P; if (!P) return; const U = (P.R || 0.55) / 0.55; if (U !== this.U) { this.U = U; if (this.pfxH) this.pfxScale(this.pfxH, this.pfxFov); } this.root.position.set(P.x, P.y, 0); this.root.scale.setScalar(U); this.root.updateMatrixWorld(true); }
  nodeState(nd) { if (nd.sealed) return 'sealed'; if (S.nodes?.[nd.id]) return 'own'; if ((nd.n.req || []).some((r) => !S.nodes?.[r])) return 'lock'; return canAfford(nd.n.cost || {}) ? 'ready' : 'poor'; }
  sync(force) { // S → visuals (states, fills, strips, sockets, shutters)
    if (!this.built) return;
    if (force && this.hatchState !== 'opening') this.hatchState = hatchShut() || this.pendingHatch ? 'shut' : 'open';
    const sealedNow = this.sealedNow();
    for (const nd of this.nodes.values()) {
      nd.sealed = !!nd.bay.ch2 && sealedNow && !nd.unsealing?.done;
      const st = this.nodeState(nd); if (st === nd.state && !force) continue; const was = nd.state; nd.state = st;
      if (!nd.fx) this.setFill(nd, st === 'own' ? 1 : 0);
      if (!nd.unsealing) nd.shutter.visible = st === 'sealed';
      if (was === 'lock' && (st === 'ready' || st === 'poor')) { nd.pop = 1; this.cue('unlock', nd); }
    }
    for (const rec of this.bays.values()) {
      const own = rec.nodes.filter((q) => S.nodes?.[q.id]).length; rec.own = own; rec.n = rec.nodes.length; rec.ready = rec.nodes.filter((q) => q.state === 'ready').length; rec.sealed = rec.bay.ch2 && sealedNow;
      for (const e of rec.edges) { e.lit = !!(e.to && S.nodes?.[e.to.id] && !e.to.fx); e.avail = !!e.to && (e.to.state === 'ready' || e.to.state === 'poor'); e.rdy = !!e.to && e.to.state === 'ready'; }
    }
    this.paintStrips();
    const sl = slots();
    for (const k of this.socks) {
      const open = k.i < (sl[k.kind] || 0); if (open && k.lock && !force && !k.anim) k.anim = 0.0001; if (force) { k.lock = open ? 0 : 1; k.anim = 0; k.cover.visible = !open; k.cover.position.set(0, 0, 0); k.cover.rotation.set(0, 0, 0); } k.wantOpen = open;
      const id = S.equipped?.[k.kind]?.[k.i], d = MUTATIONS[id]; k.id = d ? id : null; k.cart.visible = !!d && open;
      if (d) { const t = iconTex(d.icon); if (k.faceM.map !== t) { k.faceM.map = t; k.faceM.needsUpdate = true; } }
    }
    if (force || this.boardSealed !== this.sealedNow()) this.paintBoard();
  }
  paintStrips() {
    this.segs.forEach((sg, i) => { const e = sg.e; _c.set(e.lit ? sg.rec.bay.col : e.rdy ? '#f2c24a' : e.avail ? '#e9e4d2' : '#7f898c'); this.strip.setColorAt(i, _c); });
    if (this.strip.instanceColor) this.strip.instanceColor.needsUpdate = true;
  }
  // a gene was bought: press, a signal runs down the conduit, the face fills, lamp + sparks, children light up. cue() = sound/camera
  express(id) {
    const nd = this.nodes.get(id); if (!nd) return; nd.fx = { t: 0, stage: 0 }; this.setFill(nd, 0);
    for (const e of this.bays.get(nd.pk).edges) if (e.to === nd) e.lit = false; this.paintStrips();
    this.sendPackets(nd.path, { col: nd.bay.col, n: 6, speed: 11, gap: 0.12, once: true, tag: 'buy' });
  }
  openHatch() { // chapter II: the hazard shutters come off, branch by branch, module by module
    if (this.hatchState !== 'shut') return false; this.hatchState = 'opening'; this.hatchT = 0;
    const list = [...this.nodes.values()].filter((q) => q.bay.ch2).sort((a, b) => a.t - b.t || Math.hypot(a.p.x, a.p.y) - Math.hypot(b.p.x, b.p.y));
    list.forEach((q, i) => { q.unsealing = { d: 0.25 + i * 0.07, done: false }; });
    this.unsealList = list; return true;
  }
  sendPackets(path, { col = '#f2c24a', n = 3, speed = 6, gap = 0.2, once = false, tag = 'hover', loop = 0.5 } = {}) {
    if (!path || path.length < 2) return; this.packets = this.packets.filter((p) => p.tag !== tag);
    const segs = []; let L = 0; for (let i = 0; i < path.length - 1; i++) { const l = path[i].distanceTo(path[i + 1]); segs.push({ a: path[i], b: path[i + 1], l, s: L }); L += l; }
    this.packets.push({ segs, L, col: new THREE.Color(col), n, speed, gap, once, tag, t: 0, loop });
  }
  clearPackets(tag) { this.packets = this.packets.filter((p) => p.tag !== tag); }
  childPaths(nd) { const rec = this.bays.get(nd.pk); return rec.edges.filter((e) => e.from === nd).map((e) => ({ to: e.to, pts: [V3(nd.p.x, nd.p.y, Z_PIPE + 0.1), ...e.pts.map((v) => v.clone()), V3(e.to.p.x, e.to.p.y, Z_PIPE + 0.1)] })); }

  // ================================================================ picking + geometry queries
  pick(ndc, camera) {
    if (!this.built || !this.root.parent) return null; this.ray.setFromCamera(ndc, camera);
    const hits = this.ray.intersectObjects(this.proxies.filter((p) => this.visibleChain(p)), false);
    for (const h of hits) { const u = h.object.userData.hit; if (u) return { ...u, point: h.point }; }
    return null;
  }
  visibleChain(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
  planePoint(ndc, camera, zLocal, out) { // cursor ray ∩ rig-local plane z = zLocal → rig-local point
    this.ray.setFromCamera(ndc, camera); const o = this.root.worldToLocal(this.ray.ray.origin.clone()), d = this.root.worldToLocal(this.ray.ray.origin.clone().add(this.ray.ray.direction)).sub(o);
    if (Math.abs(d.z) < 1e-6) return null; const t = (zLocal - o.z) / d.z; return out.copy(o).addScaledVector(d, t);
  }
  toWorld(v, out = V3()) { return this.root.localToWorld(out.copy(v)); }
  nodeTag(id, out) { const nd = this.nodes.get(id); return nd ? this.toWorld(_a.set(nd.p.x, nd.p.y - APO - 0.04, Z_FACE), out) : null; }
  nodeCentre(id, out) { const nd = this.nodes.get(id); return nd ? this.toWorld(_a.set(nd.p.x, nd.p.y, Z_FACE), out) : null; }
  hubCentre(pk, out) { const r = this.bays.get(pk); return r ? this.toWorld(_a.set(r.hub.x, r.hub.y, Z_FACE), out) : null; }
  hubTag(pk, out) { const r = this.bays.get(pk); return r ? this.toWorld(_a.set(r.hub.x, r.hub.y - 0.38, Z_FACE), out) : null; }
  socketLocal(kind, i, out) { const k = this.socks.find((q) => q.kind === kind && q.i === i); if (!k) return null; k.g.updateWorldMatrix(true, false); _b.set(0, 0, DEPTH).applyMatrix4(k.g.matrixWorld); return this.root.worldToLocal(out.copy(_b)); }
  socketCentre(kind, i, out) { return this.socketLocal(kind, i, out) ? this.toWorld(out, out) : null; }
  socketTag(kind, i, out) { const p = this.socketLocal(kind, i, _c2); if (!p) return null; const v = Math.abs(Math.sin(this.bankG?.rotation.z || 0)) > 0.7, o = this.bank.nx < 0 ? -1 : 1; return this.toWorld(v ? _a.set(p.x + o * 0.52, p.y + 0.12, Z_FACE) : _a.set(p.x, p.y - 0.42, Z_FACE), out); } // vertical bank: key label beside the socket, outboard
  bayBox(pk) { return this.bays.get(pk)?.box; }

  // ================================================================ per frame — ctx: { A: assembly 0..1, hover, sel, t, k: zoom }
  update(dt, ctx) {
    if (!this.built) return; const t = ctx.t, A = ctx.A ?? 1, M = this.M; this.assembled = A >= 1;
    if (this.P) this.place();
    if (A < 1 || this.lastA !== A) { // assembly: modules slide out of the wall, stepped like machinery
      for (const p of this.pieces) { const k = clamp((A - p.d) / p.l), e = stepE(k, 6), o = p.o; o.visible = k > 0; if (p.mode === 'push') { o.position.copy(p.p0); o.position.z -= (1 - e) * 0.6; } else if (p.mode === 'module') { o.position.copy(p.p0); o.position.z -= (1 - e) * 0.7; o.scale.setScalar(0.4 + 0.6 * e); } }
      this.drawConduits(A); this.lastA = A; this.board.visible = A > 0;
    }
    const hov = ctx.hover?.kind === 'node' ? ctx.hover.id : null, sel = ctx.sel?.kind === 'node' ? ctx.sel.id : null;
    for (const nd of this.nodes.values()) {
      nd.hov = lerp(nd.hov, hov === nd.id ? 1 : 0, 1 - Math.exp(-20 * dt)); nd.kick = Math.max(0, nd.kick - dt * 2.4); nd.pop = Math.max(0, nd.pop - dt * 2);
      const st = nd.fx && nd.fx.stage < 3 ? 'ready' : nd.state, sunk = st === 'lock' || st === 'sealed';
      nd.z = lerp(nd.z, sunk ? -0.16 : 0, 1 - Math.exp(-10 * dt));
      let z = nd.z + nd.hov * 0.12 + (st === 'ready' && Math.floor(t * 1.6 + nd.p.x * 0.3) % 2 === 0 ? 0.025 : 0), sc = 1 + Math.sin(nd.kick * Math.PI) * 0.14 + Math.sin(nd.pop * Math.PI) * 0.1 + nd.hov * 0.05;
      if (nd.fx) { // the buy sequence (seconds): press → signal → fill → lamp
        const f = nd.fx; f.t += dt; const T = f.t;
        if (T < 0.14) z -= Math.sin((T / 0.14) * Math.PI) * 0.12;
        if (f.stage === 0 && T >= 0.04) { f.stage = 1; this.cue('clamp', nd); }
        if (f.stage === 1 && T >= 0.34) { f.stage = 2; this.cue('fill', nd); }
        if (T >= 0.34) this.setFill(nd, stepE((T - 0.34) / 0.4, 8));
        if (f.stage === 2 && T >= 0.76) {
          f.stage = 3; this.setFill(nd, 1); nd.kick = 1; nd.flash = 0.12; this.burstAt(nd); for (const ed of this.bays.get(nd.pk).edges) if (ed.to === nd) ed.lit = true; this.paintStrips(); this.cue('lit', nd);
          for (const c of this.childPaths(nd)) this.sendPackets(c.pts, { col: '#f2c24a', n: 3, speed: 8, gap: 0.14, once: true, tag: 'kid:' + c.to.id });
        }
        if (T >= 1.05) nd.fx = null;
      }
      if (nd.unsealing) { // chapter-II shutters: bolts back out, the plate drops away
        const u = nd.unsealing, T = (this.hatchT || 0) - u.d;
        if (T > 0 && !u.cued) { u.cued = true; this.cue('bolt', nd); }
        nd.shutter.children.forEach((c, i) => { if (i) c.position.z = clamp(T / 0.12) * 0.12; });
        if (T > 0.14) { const v = clamp((T - 0.14) / 0.3); nd.shutter.position.set(0, -ease.in(v) * 1.2, v * 0.3); nd.shutter.rotation.x = -v * 1.1; }
        if (T > 0.46 && !u.done) { u.done = true; nd.shutter.visible = false; nd.shutter.position.set(0, 0, 0); nd.shutter.rotation.set(0, 0, 0); nd.shutter.children.forEach((c, i) => { if (i) c.position.z = 0; }); nd.kick = 0.6; nd.sealed = false; nd.state = this.nodeState(nd); this.setFill(nd, nd.state === 'own' ? 1 : 0); }
      }
      nd.body.position.z = z; nd.body.scale.setScalar(sc); nd.flash = Math.max(0, nd.flash - dt);
      // lamp: green = owned, amber blink = ready, slow red = short on materials / sealed, dark = locked
      const blink = Math.floor(t * 2.6 + nd.p.x * 0.4) % 2 === 0, slow = Math.floor(t * 1.1 + nd.p.y * 0.3) % 2 === 0;
      nd.lamp.material = st === 'own' ? M.lampG : st === 'ready' ? (blink ? M.lampA : M.lampAd) : st === 'poor' ? M.lampRd : st === 'sealed' ? (slow ? M.lampRd : M.lampOff) : M.lampOff;
      nd.bezel.material = st === 'own' || (nd.fx && nd.fx.stage >= 3) ? M.bzOwn[nd.pk] : M.bz[st] || M.bz.poor;
      nd.face.material = nd.flash > 0 ? M.faceFlash : st === 'own' ? M.faceOwn[nd.pk] : sunk ? M.faceLock : M.face;
      if (nd.icon.isMesh) { nd.icon.material = sunk ? nd.iconSil : nd.iconOn; nd.icon.visible = !(nd.flash > 0.06); }
    }
    // highlight collars (hover: ink, keyboard selection: ink, refusal: red flashing)
    const collar = (m, id) => { const nd = id && this.nodes.get(id); m.visible = !!nd && nd.g.visible; if (nd) m.position.set(nd.p.x, nd.p.y, Z_BOARD + 0.008); };
    collar(this.hovC, hov); collar(this.selC, sel !== hov ? sel : null);
    if (this.badT > 0) { this.badT -= dt; collar(this.badC, Math.floor(this.badT * 12) % 2 ? this.badId : null); } else this.badC.visible = false;
    const sq = ctx.hover?.kind === 'hub' || ctx.hover?.kind === 'socket' ? ctx.hover : ctx.sel?.kind === 'socket' ? ctx.sel : null; this.sqC.visible = false;
    if (sq?.kind === 'hub') { const r = this.bays.get(sq.pk); if (r) { this.sqC.visible = true; this.sqC.position.set(r.hub.x, r.hub.y, Z_BOARD + 0.008); this.sqC.scale.setScalar(0.92); this.sqC.rotation.z = 0; } }
    if (sq?.kind === 'socket') { const p = this.socketLocal(sq.sk, sq.i, _c2); if (p) { this.sqC.visible = true; this.sqC.position.set(p.x, p.y - 0.02, Z_BOARD + DEPTH - 0.135); this.sqC.scale.set(0.68, 0.76, 1); this.sqC.rotation.z = 0; } // on the bank's deck }
    // hubs: lamp = branch status
    for (const rec of this.bays.values()) {
      rec.hubLamp.material = rec.sealed ? (Math.floor(t * 1.1) % 2 ? M.lampR : M.lampRd) : rec.n && rec.own >= rec.n ? M.lampG : rec.ready ? (Math.floor(t * 2.6) % 2 ? M.lampA : M.lampAd) : rec.own ? M.lampGd : M.lampOff;
      const hv = ctx.hover?.kind === 'hub' && ctx.hover.pk === rec.pk; rec.hg.scale.setScalar(lerp(rec.hg.scale.x, hv ? 1.08 : 1, 1 - Math.exp(-18 * dt)));
    }
    // sockets: covers pop off when a slot unlocks; lamps
    for (const k of this.socks) {
      if (k.wantOpen && k.lock > 0 && k.anim) { k.anim += dt; const u = clamp(k.anim / 0.6); k.cover.position.set(u * 0.3, -u * u * 1.6, 0.1 + u * 0.5); k.cover.rotation.set(-u * 1.2, 0, u * 0.6); if (u >= 1) { k.lock = 0; k.anim = 0; k.cover.visible = false; this.cue('unlock', k); } }
      if (!k.wantOpen && k.lock === 0) { k.lock = 1; k.cover.visible = true; k.cover.position.set(0, 0, 0); k.cover.rotation.set(0, 0, 0); }
      k.lamp.material = k.lock ? M.lampOff : k.id ? M.lampG : Math.floor(t * 1.4) % 2 ? M.lampA : M.lampAd;
      k.cart.position.z = DEPTH + 0.08 + ((ctx.hover?.kind === 'socket' && ctx.hover.sk === k.kind && ctx.hover.i === k.i) ? 0.06 : 0);
    }
    if (this.hatchState === 'opening') {
      this.hatchT = (this.hatchT || 0) + dt; if (!this.hatchCued) { this.hatchCued = true; this.cue('hatch', null); }
      const done = (this.unsealList || []).every((q) => q.unsealing?.done);
      if (done) { this.hatchState = 'open'; for (const q of this.unsealList || []) q.unsealing = null; this.unsealList = null; this.pendingHatch = false; this.cue('hatchDone', null); this.sync(true); }
    }
    this.tickLeads(A); this.tickPackets(dt); this.fx.update(dt);
  }
  tickLeads(A) {
    const m = this.m, N = this.leadN; if (!m) return; const k = clamp((A - 0.45) / 0.2);
    BAYS.forEach((b, i) => {
      const rec = this.bays.get(b.pk), h = rec?.hub, port = h && _a.set(h.x - h.nx * 0.3, h.y - h.ny * 0.3, Z_BOARD + 0.2), anc = port && this.rimLocal(port, _b); const ok = !!anc && k > 0;
      for (let j = 0; j < N; j++) {
        if (!ok) { this.leads.setMatrixAt(i * N + j, _m.makeScale(0, 0, 0)); continue; }
        const P0 = this.bez(port, anc, (j / N) * k, _p), P1 = this.bez(port, anc, ((j + 1) / N) * k, V3()), L = P0.distanceTo(P1);
        _q.setFromUnitVectors(_zAxis, P1.clone().sub(P0).normalize()); _m.compose(P0.clone().add(P1).multiplyScalar(0.5), _q, _s.set(0.045, 0.045, L + 0.02)); this.leads.setMatrixAt(i * N + j, _m);
      }
      if (ok && k >= 1) { _m.compose(anc, _q.identity(), _s.set(0.09, 0.07, 0.07)); this.clips.setMatrixAt(i, _m); } else this.clips.setMatrixAt(i, _m.makeScale(0, 0, 0));
    });
    this.leads.instanceMatrix.needsUpdate = this.clips.instanceMatrix.needsUpdate = true; if (this.leads.instanceColor) this.leads.instanceColor.needsUpdate = true;
  }
  bez(a, b, u, out) { const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 0.12, mz = Math.max(a.z, b.z) + 0.15, v = 1 - u; return out.set(v * v * a.x + 2 * v * u * mx + u * u * b.x, v * v * a.y + 2 * v * u * my + u * u * b.y, v * v * a.z + 2 * v * u * mz + u * u * b.z); }
  rimLocal(port, out) { // where a radial electrode from this hub meets the membrane
    const m = this.m; if (!m || !port) return null; const c = this.root.worldToLocal(_c2.copy(m.root?.getWorldPosition?.(_c2) || _c2.set(this.P.x, this.P.y, 0)));
    const dx = port.x - c.x, dy = port.y - c.y, l = Math.hypot(dx, dy) || 1, r = (this.P?.R || 0.55) / (this.U || 1);
    return out.set(c.x + (dx / l) * r * 0.92, c.y + (dy / l) * r * 0.92, c.z + r * 0.25);
  }
  tickPackets(dt) {
    const PM = this.packetMesh; let i = 0;
    for (const pk of this.packets) {
      pk.t += dt; const span = pk.L / pk.speed, cyc = span + pk.gap * pk.n + pk.loop;
      if (pk.once && pk.t > span + pk.gap * pk.n) { pk.dead = true; continue; }
      const tt = pk.once ? pk.t : pk.t % cyc;
      for (let k = 0; k < pk.n && i < 48; k++) {
        const d = (tt - k * pk.gap) * pk.speed; if (d < 0 || d > pk.L) continue;
        const sg = pk.segs.find((x) => d >= x.s && d <= x.s + x.l) || pk.segs[pk.segs.length - 1], u = sg.l ? (d - sg.s) / sg.l : 1;
        _p.copy(sg.a).lerp(sg.b, u); _p.z += 0.09; _m.compose(_p, _q.identity(), _s.setScalar(k ? 0.08 : 0.12)); PM.setMatrixAt(i, _m); PM.setColorAt(i, _c.copy(pk.col).multiplyScalar(k ? 0.85 : 1.15)); i++;
      }
    }
    this.packets = this.packets.filter((p) => !p.dead);
    for (let j = i; j < (this.lastPk || 48); j++) PM.setMatrixAt(j, _m.makeScale(0, 0, 0)); this.lastPk = i;
    PM.instanceMatrix.needsUpdate = true; if (PM.instanceColor) PM.instanceColor.needsUpdate = true;
  }
  burstAt(nd) {
    const p = V3(nd.p.x, nd.p.y, Z_FACE + 0.1);
    this.fx.burst(p, 28, ['#ffffff', nd.bay.col, '#f2c24a'], { speed: 3.4, life: 0.5, size: 0.07, grav: -5, up: 1.2 });
    this.fx.burst(V3(nd.p.x, nd.p.y + APO, Z_FACE), 8, ['#ffffff', '#dfe5e3'], { speed: 0.7, life: 0.8, size: 0.09, grav: 1, up: 0.8, dir: Math.PI / 2, spread: 1.2, drag: 2 });
  }
  refuse(id) { this.badId = id; this.badT = 0.5; const nd = this.nodes.get(id); if (nd) nd.kick = 0.35; }
  pfxScale(h, fov) { this.pfxH = h; this.pfxFov = fov; if (this.fx) this.fx.mat.uniforms.uScale.value = (h / (2 * Math.tan((fov * Math.PI) / 360))) * (this.U || 1); }
}
// conduit routes: straight runs with 45-degree chamfers (pipe-fitter style)
function routeH(a, b) { if (Math.abs(a.y - b.y) < 1e-3) return [a, b]; const dx = b.x - a.x, s = Math.sign(dx) || 1, dy = Math.abs(b.y - a.y), h = Math.max(0.02, Math.min(dy / 2, Math.abs(dx) / 2 - 0.04)), mx = (a.x + b.x) / 2; return [a, { x: mx - s * h, y: a.y }, { x: mx + s * h, y: b.y }, b]; }
function routeV(a, b) { if (Math.abs(a.x - b.x) < 1e-3) return [a, b]; const dy = b.y - a.y, s = Math.sign(dy) || 1, dx = Math.abs(b.x - a.x), h = Math.max(0.02, Math.min(dx / 2, Math.abs(dy) / 2 - 0.04)), my = (a.y + b.y) / 2; return [a, { x: a.x, y: my - s * h }, { x: b.x, y: my + s * h }, b]; }
if (typeof window !== 'undefined') window.__GeneRig = GeneRig;
