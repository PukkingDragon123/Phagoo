// GENOME RIG — the 3D gene-expression apparatus the LOADOUT screen bolts together around PHAGOO (no screen of its own).
// A wall-mounted steel backboard with one BAY per body part. A conduit runs from the specimen mount (an octagonal clamp ring,
// wired to the cell by an electrode lead clipped onto that part's anchor) to the bay's junction box, then along the bay to
// GENE CARTRIDGES: hex glass vials in steel holders on cream enamel plates. Expressed genes hold fluid and light a green lamp,
// open genes blink amber, genes you cannot pay for blink red, locked genes are dark, capped and taped off. The chapter-II bays
// sit in a bolted cabinet until the Gum Breach is cleared. The NUCLEUS bay feeds the MUTATION BAY: six gene sockets
// (active / passive) and two cartridge racks you drag cartridges between. Low-poly, flat toon steps, rendered through the
// game's own pixel pass (it lives in engine.scene while the screen is open). Owner: SKILLTREE agent.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as IC from './icons3d.js';
import { S, slots, canAfford } from '../game/state.js';
import { PARTS, MUTATIONS } from '../game/data.js';
import { clamp, lerp, ease, rand, TAU } from '../core/math.js';

// ---------------------------------------------------------------- layout (rig-local units; the cell sits at 0,0; 1 u ≈ 1.8 R)
// side -1 = left bank, 1 = right bank, 0 = under the specimen. fluid = what the vials fill with (four lab fluids, no rainbow).
const FL = { amber: '#d9a24a', rust: '#c4653e', teal: '#5fb29c', green: '#93c25a', cream: '#d8cfa9' };
export const BAYS = [
  { pk: 'membrane', side: -1, row: 0, no: '01', fluid: FL.amber },
  { pk: 'arms', side: -1, row: 1, no: '02', fluid: FL.rust },
  { pk: 'flagella', side: -1, row: 2, no: '03', fluid: FL.teal },
  { pk: 'stomach', side: -1, row: 3, no: '04', fluid: FL.green },
  { pk: 'nucleus', side: 0, row: 0, no: '05', fluid: FL.cream },
  { pk: 'shield', side: 1, row: 0, no: '06', fluid: FL.teal },
  { pk: 'granules', side: 1, row: 1, no: '07', fluid: FL.rust, ch2: true },
  { pk: 'lysosome', side: 1, row: 2, no: '08', fluid: FL.green, ch2: true },
  { pk: 'mito', side: 1, row: 3, no: '09', fluid: FL.amber, ch2: true },
].filter((b) => PARTS[b.pk]);
export const BAY = Object.fromEntries(BAYS.map((b) => [b.pk, b]));
const ROWS = [2.7, 0.9, -0.9, -2.7]; // 1.8 apart: forked pairs (±FORK) keep a gutter to the next row's pair
const JX = 2.2, TX0 = 2.95, TDX = 0.9, FORK = 0.45, BAY_X1 = 5.05, LAB_X = 5.12;
const Z_BOARD = -1.55, Z_MOD = -1.05, Z_CON = -1.08, RING_R = 1.32;
const VIAL_H = 0.38, CAP_Y = 0.24;
const SOCK_Y = -4.35, NUC_Y0 = -2.45, NUC_DY = 0.8, NUC_DX = 0.85;
export const SOCK_KEYS = { active: ['Q', '2', '3'], passive: ['I', 'II', 'III'] };
const SOCK_X = { active: [-1.6, -1.05, -0.5], passive: [0.5, 1.05, 1.6] };
export const MUT_ORDER = { active: Object.keys(MUTATIONS).filter((id) => MUTATIONS[id].type === 'active'), passive: Object.keys(MUTATIONS).filter((id) => MUTATIONS[id].type === 'passive') };
const RACK_X = { active: -4.45, passive: 2.55 }, RACK_COLS = 4, RACK_DX = 0.6, RACK_Y = [-4.08, -4.62];
// overview framing (what the camera fits) and the hatch cabinet
export const RIG_BOX = { x0: -7.2, x1: 7.2, y0: -5.62, y1: 3.78 };
const HATCH = { x0: 1.88, x1: 5.16, y0: -3.58, y1: 1.79 };
export const ch2Open = () => !!(S.flags?.ch2 || S.flags?.boss1 || (S.chapter || 0) >= 2);
export const ch2Seen = () => BAYS.some((b) => b.ch2 && (PARTS[b.pk]?.nodes || []).some((n) => S.nodes?.[n.id]));
export const hatchShut = () => !ch2Open() && !ch2Seen();

// ---------------------------------------------------------------- small utils
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function prng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
let _grad = null;
function gradMap() { if (!_grad) { _grad = new THREE.DataTexture(new Uint8Array([52, 104, 170, 255]), 4, 1, THREE.RedFormat); _grad.magFilter = _grad.minFilter = THREE.NearestFilter; _grad.generateMipmaps = false; _grad.needsUpdate = true; } return _grad; }
function toon(color, o = {}) { const m = new THREE.MeshToonMaterial({ color, gradientMap: gradMap(), ...o }); m.flatShading = true; m.fog = false; return m; }
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, fog: false, ...o });
function tex(c, repeat = false) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const hexY = (r, h, x = 0, y = 0, z = 0, seg = 6) => new THREE.CylinderGeometry(r, r, h, seg, 1).translate(x, y, z); // axis = y
const hexZ = (r, h, x = 0, y = 0, z = 0, seg = 6) => new THREE.CylinderGeometry(r, r, h, seg, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / seg).translate(x, y, z);
function colorize(geo, col) { const g = geo.index ? geo.toNonIndexed() : geo, c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; }
const merged = (list) => mergeGeometries(list.map(([g, c]) => colorize(g, c)));
function planarUV(geo, k = 1, ox = 0, oy = 0) { const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, uv = new Float32Array(p.count * 2), n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const side = Math.abs(n.getX(i)) > 0.7; uv[i * 2] = ((side ? p.getZ(i) : p.getX(i)) + ox) * k; uv[i * 2 + 1] = ((Math.abs(n.getY(i)) > 0.7 ? p.getZ(i) : p.getY(i)) + oy) * k; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g; }
function mesh(geo, mat, { cast = true, recv = false } = {}) { const m = new THREE.Mesh(geo, mat); m.castShadow = cast; m.receiveShadow = recv; return m; }
const hexCol = (h, k = 1) => new THREE.Color(h).multiplyScalar(k);

// ---------------------------------------------------------------- pixel textures (drawn at ~32 px per rig unit = 1:1 in the overview)
function steelCanvas(base, seed, { scratches = 3, rivet = false } = {}) {
  const N = 32, c = cvs(N, N), g = c.getContext('2d'), r = prng(seed), B = new THREE.Color(base);
  const px = (x, y, k) => { const q = B.clone().multiplyScalar(k); g.fillStyle = `#${q.getHexString()}`; g.fillRect(x, y, 1, 1); };
  g.fillStyle = base; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 70; i++) px((r() * N) | 0, (r() * N) | 0, r() < 0.5 ? 0.86 : 1.1);              // pitting
  for (let i = 0; i < scratches; i++) { let x = (r() * N) | 0, y = (r() * N) | 0; const dx = r() < 0.5 ? 1 : -1; for (let k = 0; k < 4 + r() * 6; k++) { px((x + N) % N, (y + N) % N, 1.22); x += dx; if (r() < 0.4) y++; } }
  for (let i = 0; i < 4; i++) { const x = (r() * N) | 0, y = (r() * N) | 0; for (let k = 0; k < 9; k++) px((x + ((r() * 4) | 0)) % N, (y + ((r() * 3) | 0)) % N, 0.78); } // grime
  if (rivet) { px(2, 2, 1.45); px(3, 2, 1.2); px(2, 3, 1.2); px(3, 3, 0.7); }
  return c;
}
function hazardCanvas() { const c = cvs(16, 16), g = c.getContext('2d'); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { g.fillStyle = ((x + y) >> 2) % 2 ? '#1f1e1a' : '#d9a227'; g.fillRect(x, y, 1, 1); } g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 9; i++) g.fillRect((i * 7) % 16, (i * 5) % 16, 1, 1); return c; }
function iconCanvas(name) { // icons3d native sprite (20 px) when present, else the bigger bake
  try { const s = IC.getIconSprite?.(name, 0); if (s && s.width) return s; const b = IC.getIcon?.(name, 0); if (b && b.width) { const c = cvs(20, 20), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(b, 0, 0, 20, 20); return c; } } catch {}
  return null;
}
const hasIcon = (n) => !!(n && IC.ICONS?.[n]);
const _itex = new Map();
function iconTex(name) { if (_itex.has(name)) return _itex.get(name); const c = hasIcon(name) ? iconCanvas(name) : null; const t = c ? tex(c) : null; _itex.set(name, t); return t; }
// hand-drawn 5x7 stencil letters (with the bridges a cut stencil needs); canvas fonts alias into mush at this size
const GLYPH = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'], C: ['.####', '#....', '#....', '.....', '#....', '#....', '.####'],
  D: ['###..', '#..#.', '#...#', '#...#', '#...#', '#..#.', '###..'], E: ['#####', '#....', '#....', '###..', '#....', '#....', '#####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'], I: ['###', '.#.', '.#.', '...', '.#.', '.#.', '###'],
  L: ['#....', '#....', '#....', '#....', '.....', '#....', '#####'], N: ['#...#', '##..#', '##..#', '#.#.#', '#..##', '#..##', '#...#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'], S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  '-': ['...', '...', '...', '###', '...', '...', '...'], ' ': ['..', '..', '..', '..', '..', '..', '..'],
};
const glyphW = (t, k) => [...t].reduce((w, ch) => w + ((GLYPH[ch] || GLYPH[' '])[0].length + 1) * k, -k);
function stencilCanvas(lines, { w = 96, h = 32, bg = '#d6cfba', ink = '#1d1c18', border = true } = {}) {
  const c = cvs(w, h), g = c.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = ink;
  if (border) { g.fillRect(1, 1, w - 2, 1); g.fillRect(1, h - 2, w - 2, 1); g.fillRect(1, 1, 1, h - 2); g.fillRect(w - 2, 1, 1, h - 2); }
  for (const L of lines) {
    const k = L.k || 1; let x = Math.round((w - glyphW(L.t, k)) / 2);
    for (const ch of L.t) { const G = GLYPH[ch] || GLYPH[' ']; G.forEach((row, r) => [...row].forEach((b, q) => { if (b === '#') g.fillRect(x + q * k, L.y + r * k, k, k); })); x += (G[0].length + 1) * k; }
  }
  return c;
}

// ---------------------------------------------------------------- shared materials + geometry
const M = {};
function mats() {
  if (M.ok) return M; M.ok = true;
  const st = (col, seed, o) => { const t = tex(steelCanvas(col, seed, o), true); return toon('#ffffff', { map: t }); };
  M.board = st('#3a3f43', 7); M.panel = st('#454a4f', 19, { rivet: true }); M.bay = st('#4d5257', 31); M.bayLock = st('#2d3033', 43);
  M.door = st('#5c6166', 57, { scratches: 6 }); M.hazard = toon('#ffffff', { map: tex(hazardCanvas(), true) });
  M.vc = toon('#ffffff', { vertexColors: true }); M.capLock = toon('#c99a2a');
  M.steel = toon('#676e74'); M.steelD = toon('#32373b'); M.steelL = toon('#9ba1a3'); M.rubber = toon('#202224');
  M.enamel = toon('#d4ccb6'); M.enamelPoor = toon('#b3ab95'); M.enamelLock = toon('#57544a'); M.enamelHot = toon('#ebdfae'); M.enamelSel = toon('#eaf2df');
  M.glass = toon('#25312f'); M.glassLock = toon('#171a19'); M.cap = toon('#7a8186'); M.capOwn = toon('#a7adaf');
  M.lampOff = basic('#2a2925'); M.lampG = basic('#8ff0a1'); M.lampA = basic('#ffb546'); M.lampAd = basic('#6a4614'); M.lampR = basic('#e2492f'); M.lampRd = basic('#4a1912');
  M.hover = basic('#f2c552'); M.select = basic('#e8f2dc'); M.bad = basic('#d8452e');
  M.conduit = toon('#40464b'); M.elbow = toon('#5b6268'); M.strip = basic('#ffffff'); M.packet = basic('#ffffff');
  M.lead = toon('#ffffff'); M.clip = toon('#b9814c');
  M.fluid = {}; for (const b of BAYS) M.fluid[b.pk] = toon(b.fluid, { emissive: new THREE.Color(b.fluid), emissiveIntensity: 0.38 });
  M.cart = { active: toon('#d9a43a'), passive: toon('#6fb382') };
  M.dial = null; M.icon = new Map();
  return M;
}
const G = {};
function geos() {
  if (G.ok) return G; G.ok = true;
  // gene cartridge module — origin: plate front face; +z toward the camera. Plate 0.46 x 0.62.
  G.plate = box(0.5, 0.68, 0.05, 0, 0, -0.025);
  const s = '#666d73', sd = '#353a3e', sl = '#a0a6a8', gl = '#cfe1dc';
  G.body = merged([
    [box(0.06, 0.06, 0.66, -0.16, 0.2, -0.38), sd], [box(0.06, 0.06, 0.66, 0.16, -0.2, -0.38), sd],              // standoffs to the board
    [box(0.44, 0.13, 0.3, 0, -0.25, 0.15), s], [box(0.46, 0.03, 0.32, 0, -0.183, 0.15), sl],                   // holder block + lip
    [box(0.09, 0.48, 0.06, 0, 0.02, 0.03), sd],                                                               // back bracket
    [box(0.33, 0.05, 0.04, 0, 0.05, 0.31), s], [box(0.04, 0.05, 0.22, -0.16, 0.05, 0.2), s], [box(0.04, 0.05, 0.22, 0.16, 0.05, 0.2), s], // clamp strap
    [box(0.03, 0.24, 0.012, -0.07, 0.0, 0.29), gl],                                                          // glass glint
    ...[[-0.2, 0.29], [0.2, 0.29], [-0.2, -0.29], [0.2, -0.29]].map(([x, y]) => [box(0.045, 0.045, 0.025, x, y, 0.012), sl]),
  ]);
  G.vial = hexY(0.125, 1, 0, 0, 0.17); G.cap = hexY(0.15, 0.08, 0, 0, 0.17); G.lamp = box(0.11, 0.065, 0.03, 0.13, -0.25, 0.315);
  G.tape = planarUV(box(0.34, 0.11, 0.012), 1.6); G.proxy = box(0.56, 0.76, 0.5, 0, 0, 0.12);
  G.frame = mergeGeometries([box(0.62, 0.04, 0.02, 0, 0.38), box(0.62, 0.04, 0.02, 0, -0.38), box(0.04, 0.8, 0.02, -0.31, 0), box(0.04, 0.8, 0.02, 0.31, 0)].map((g) => g.toNonIndexed()));
  G.unit = new THREE.BoxGeometry(1, 1, 1);
  // socket (origin: face plane) + cover, cartridge (origin: centre)
  G.sock = merged([[box(0.46, 0.5, 0.6, 0, 0, -0.3), '#596066'], [box(0.32, 0.36, 0.02, 0, -0.02, 0.0), '#121415'], [box(0.36, 0.04, 0.03, 0, 0.18, 0.005), '#8a9194'],
    ...[[-0.19, 0.21], [0.19, 0.21], [-0.19, -0.21], [0.19, -0.21]].map(([x, y]) => [box(0.035, 0.035, 0.02, x, y, 0.01), '#a0a6a8'])]);
  G.sockLamp = box(0.07, 0.035, 0.03, 0, 0.215, 0.02);
  G.cover = planarUV(box(0.47, 0.51, 0.035, 0, 0, 0.04), 2.2);
  G.coverBolts = merged([[-0.18, 0.2], [0.18, 0.2], [-0.18, -0.2], [0.18, -0.2]].map(([x, y]) => [hexZ(0.035, 0.04, x, y, 0.07), '#b9bdbd']));
  G.cart = merged([[box(0.26, 0.34, 0.2), '#3c4247'], [box(0.27, 0.07, 0.21, 0, 0.12), '#ffffff'], [box(0.2, 0.04, 0.18, 0, -0.17), '#24282b']]);
  G.cartFace = new THREE.PlaneGeometry(0.2, 0.2).translate(0, -0.03, 0.101);
  G.pip = box(0.045, 0.025, 0.05);
  G.cartProxy = box(0.32, 0.4, 0.3);
  return G;
}

// ---------------------------------------------------------------- tree layout from PARTS (data-driven; survives data edits)
function tierMap(nodes) {
  const by = Object.fromEntries(nodes.map((n) => [n.id, n])), tier = {};
  const tf = (n, seen = new Set()) => { if (tier[n.id] != null) return tier[n.id]; if (seen.has(n.id)) return 0; seen.add(n.id); const rq = (n.req || []).map((r) => by[r]).filter(Boolean); return (tier[n.id] = rq.length ? 1 + Math.max(...rq.map((r) => tf(r, seen))) : 0); };
  nodes.forEach((n) => tf(n)); return tier;
}
function layoutBay(bay) {
  const nodes = PARTS[bay.pk].nodes || [], tier = tierMap(nodes), tiers = [], out = {};
  nodes.forEach((n) => (tiers[tier[n.id]] ||= []).push(n));
  if (bay.side) {
    const s = bay.side, rowY = ROWS[bay.row] ?? 0;
    tiers.forEach((list, t) => {
      if (!list) return; const x = s * (TX0 + t * TDX);
      const want = list.map((n) => { const ps = (n.req || []).map((r) => out[r]).filter(Boolean); return ps.length ? ps.reduce((a, p) => a + p.y, 0) / ps.length : rowY; });
      if (list.length === 1) { out[list[0].id] = { x, y: want[0], t }; return; }
      const ord = list.map((n, i) => i).sort((a, b) => want[b] - want[a] || a - b), span = list.length - 1;
      ord.forEach((i, k) => { out[list[i].id] = { x, y: rowY + FORK * (span ? 1 - (2 * k) / span : 0) * (list.length > 2 ? 1.4 : 1), t }; });
    });
  } else { // under the specimen: tiers step down, children hang under their parents
    tiers.forEach((list, t) => {
      if (!list) return; const y = NUC_Y0 - t * NUC_DY;
      if (!t) { list.forEach((n, k) => { out[n.id] = { x: (k - (list.length - 1) / 2) * NUC_DX, y, t }; }); return; }
      const want = list.map((n) => { const ps = (n.req || []).map((r) => out[r]).filter(Boolean); return ps.length ? ps.reduce((a, p) => a + p.x, 0) / ps.length : 0; });
      const ord = list.map((n, i) => i).sort((a, b) => want[a] - want[b]); let last = -1e9;
      ord.forEach((i) => { const x = Math.max(want[i], last + NUC_DX); last = x; out[list[i].id] = { x, y, t }; });
    });
  }
  return out;
}
// conduit routes: straight runs with 45-degree chamfers (pipe-fitter style)
function routeH(a, b) { if (Math.abs(a.y - b.y) < 1e-3) return [a, b]; const dx = b.x - a.x, s = Math.sign(dx) || 1, dy = Math.abs(b.y - a.y), h = Math.max(0.02, Math.min(dy / 2, Math.abs(dx) / 2 - 0.04)), mx = (a.x + b.x) / 2; return [a, { x: mx - s * h, y: a.y }, { x: mx + s * h, y: b.y }, b]; }
function routeV(a, b) { if (Math.abs(a.x - b.x) < 1e-3) return [a, b]; const dy = b.y - a.y, s = Math.sign(dy) || 1, dx = Math.abs(b.x - a.x), h = Math.max(0.02, Math.min(dx / 2, Math.abs(dy) / 2 - 0.04)), my = (a.y + b.y) / 2; return [a, { x: a.x, y: my - s * h }, { x: b.x, y: my + s * h }, b]; }

// ---------------------------------------------------------------- pixel particles (square points; sparks, steam, fluid)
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
      this.size[i] = this.s0[i] * Math.ceil(k * 3) / 3; this.alpha[i] = k > 0 ? 1 : 0;
    }
    const at = this.pts.geometry.attributes; at.position.needsUpdate = at.aSize.needsUpdate = at.aAlpha.needsUpdate = at.aCol.needsUpdate = true; if (!any) this.live = false;
  }
}

// ---------------------------------------------------------------- the rig
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = V3(), _p = V3(), _a = V3(), _b = V3(), _zAxis = V3(0, 0, 1), _c = new THREE.Color(), _c2 = V3();
const stepE = (k, n = 5) => Math.round(clamp(k) * n) / n; // stepped easing: mechanical, frame-by-frame
export class GeneRig {
  constructor() { this.built = false; this.cue = () => {}; }
  build() {
    if (this.built) return; this.built = true; mats(); geos();
    const R = (this.root = new THREE.Group()); R.name = 'gene-rig'; this.pieces = []; this.proxies = []; this.nodes = new Map(); this.bays = new Map();
    this.segs = []; this.paths = new Map(); this.socks = []; this.carts = new Map(); this.labels = {};
    this.buildBoard(); this.buildRing(); this.buildGauge();
    for (const bay of BAYS) this.buildBay(bay);
    this.buildConduits(); this.buildMutationBay(); this.buildHatch(); this.buildLeads(); this.buildHighlights();
    this.fx = new PixFx(R); this.packets = []; this.packetMesh = new THREE.InstancedMesh(G.unit, M.packet, 40); this.packetMesh.count = 40; this.packetMesh.frustumCulled = false; this.packetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < 40; i++) { this.packetMesh.setMatrixAt(i, _m.makeScale(0, 0, 0)); this.packetMesh.setColorAt(i, _c.set('#ffffff')); } R.add(this.packetMesh);
    this.ray = new THREE.Raycaster();
    // bench lights: on the ARSENAL / KIT tabs the board behind the specimen drops into shadow so the cell reads first
    this.dimmer = new THREE.Mesh(new THREE.PlaneGeometry(40, 30).translate(0, 0, -0.34), new THREE.MeshBasicMaterial({ color: 0x050607, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.dimmer.visible = false; this.dimmer.renderOrder = 2; this.dimK = 0; R.add(this.dimmer);
  }
  piece(o, d, l, mode, extra = {}) { const p = { o, d, l, mode, p0: o.position.clone(), s0: o.scale.clone(), r0: o.rotation.clone(), ...extra }; this.pieces.push(p); return p; }

  // ---------------- board + specimen mount
  buildBoard() {
    const R = this.root, B = RIG_BOX, W = B.x1 - B.x0 + 0.2, H = B.y1 - B.y0 + 0.2, cy = (B.y0 + B.y1) / 2;
    // two halves that slide in behind the specimen like shutter doors
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); R.add(g); g.position.set(s * W / 4, cy, Z_BOARD - 0.06);
      const back = mesh(planarUV(box(W / 2, H, 0.12), 1, s * W / 4, cy), M.board, { cast: false, recv: true }); g.add(back);
      // panel seams + edge trims
      const trim = []; for (const yy of [-H / 2 + 0.06, H / 2 - 0.06]) trim.push([box(W / 2, 0.12, 0.05, 0, yy, 0.075), '#2b2f33']);
      trim.push([box(0.05, H, 0.04, -s * (W / 4) + s * 0.02, 0, 0.07), '#1f2225']); trim.push([box(0.12, H, 0.05, s * (W / 4) - s * 0.06, 0, 0.075), '#2b2f33']);
      for (let k = 1; k < 3; k++) trim.push([box(0.04, H - 0.2, 0.02, s * (k * W / 6 - W / 4), 0, 0.065), '#2a2e31']);
      for (let k = 0; k < 9; k++) for (const yy of [-H / 2 + 0.06, H / 2 - 0.06]) trim.push([box(0.05, 0.05, 0.03, -W / 4 + 0.3 + k * (W / 2 - 0.6) / 8, yy, 0.11), '#8a9093']);
      g.add(mesh(merged(trim), M.vc, { cast: false, recv: true }));
      this.piece(g, 0.0, 0.32, 'slide', { off: V3(s * W * 0.55, 0, 0) });
    }
  }
  buildRing() {
    const R = this.root, g = (this.ring = new THREE.Group()); R.add(g);
    const parts = [], apo = RING_R * Math.cos(Math.PI / 8), side = 2 * RING_R * Math.sin(Math.PI / 8);
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, b = box(side + 0.03, 0.13, 0.22); b.rotateZ(a + Math.PI / 2); b.translate(Math.cos(a) * apo, Math.sin(a) * apo, 0); parts.push([b, '#5f666c']); const v = a + Math.PI / 8; parts.push([box(0.09, 0.09, 0.26, Math.cos(v) * RING_R, Math.sin(v) * RING_R, 0), '#9aa0a3']); }
    // four struts back to the board, foot plates
    for (const a of [Math.PI * 0.375, Math.PI * 0.625, Math.PI * 1.375, Math.PI * 1.625]) { const x = Math.cos(a) * RING_R, y = Math.sin(a) * RING_R; parts.push([box(0.08, 0.08, 1.6, x, y, -0.85), '#3a3f44'], [box(0.22, 0.22, 0.05, x, y, Z_BOARD + 0.03), '#4c5257']); }
    g.add(mesh(merged(parts), M.vc));
    this.ports = {}; const pg = [];
    const port = (key, x, y) => { this.ports[key] = V3(x, y, 0.02); pg.push([box(0.15, 0.15, 0.3, x, y, -0.02), '#2c3135'], [box(0.09, 0.09, 0.06, x, y, 0.14), '#b9814c']); };
    for (const bay of BAYS) { if (!bay.side) { port(bay.pk, 0, -apo); continue; } const r = ROWS[bay.row]; if (Math.abs(r) < 1.5) port(bay.pk, bay.side * apo, Math.sign(r) * 0.3); else { const d = apo * Math.SQRT1_2; port(bay.pk, bay.side * d, Math.sign(r) * d); } }
    g.add(mesh(merged(pg), M.vc)); this.piece(g, 0.12, 0.3, 'ring');
  }
  buildGauge() { // the expression gauge above the specimen: needle = share of the genome expressed
    const g = (this.gauge = new THREE.Group()); g.position.set(0, 2.42, Z_BOARD + 0.55); this.root.add(g);
    g.add(mesh(merged([[hexZ(0.56, 0.18, 0, 0, 0, 8), '#4d5358'], [hexZ(0.6, 0.05, 0, 0, -0.1, 8), '#2b2f33'], [box(0.1, 0.5, 0.45, 0, -0.62, -0.3), '#3a3f44'], [box(0.5, 0.1, 0.05, 0, -0.86, -0.5), '#4c5257']]), M.vc));
    const c = cvs(36, 36), x = c.getContext('2d'); x.fillStyle = '#d4ccb6'; x.fillRect(0, 0, 36, 36);
    for (let i = 0; i <= 10; i++) { const a = (-135 + i * 27) * Math.PI / 180, r0 = i % 5 ? 13 : 11; for (let r = r0; r <= 15; r++) { x.fillStyle = i >= 9 ? '#b8331f' : '#1d1c18'; x.fillRect(Math.round(18 + Math.sin(a) * r), Math.round(18 - Math.cos(a) * r), 1, 1); } }
    x.fillStyle = '#1d1c18'; x.fillRect(16, 16, 4, 4); x.fillStyle = '#6a6555'; x.fillRect(12, 26, 12, 1); x.fillRect(14, 28, 8, 1);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.84, 0.84).translate(0, 0, 0.092), toon('#ffffff', { map: tex(c) })); g.add(face);
    const needle = (this.needle = new THREE.Group()); needle.position.z = 0.1; g.add(needle); needle.add(mesh(merged([[box(0.035, 0.34, 0.02, 0, 0.15, 0), '#b8331f'], [box(0.08, 0.08, 0.03, 0, 0, 0.005), '#1d1c18']]), M.vc, { cast: false }));
    this.needleA = -2.36; this.piece(g, 0.3, 0.2, 'drop');
  }

  // ---------------- one bay per body part
  buildBay(bay) {
    const R = this.root, pk = bay.pk, P = PARTS[pk], s = bay.side, pos = layoutBay(bay), rec = { bay, pk, nodes: [], edges: [] }; this.bays.set(pk, rec);
    let jx, jy, bx0, bx1, by0, by1;
    if (s) { const rowY = ROWS[bay.row]; jx = s * JX; jy = rowY; bx0 = Math.min(s * 1.95, s * BAY_X1); bx1 = Math.max(s * 1.95, s * BAY_X1); by0 = rowY - 0.87; by1 = rowY + 0.87; rec.label = V3(s * LAB_X, rowY, Z_MOD); }
    else { jx = 0; jy = -1.72; bx0 = -1.3; bx1 = 1.3; by0 = -3.58; by1 = -1.5; rec.label = V3(0, -3.68, Z_MOD); }
    rec.box = { x0: bx0, x1: bx1, y0: by0, y1: by1 }; rec.j = V3(jx, jy, Z_CON);
    // painted bay plate on the board
    const plate = mesh(planarUV(box(bx1 - bx0, by1 - by0, 0.03, (bx0 + bx1) / 2, (by0 + by1) / 2, Z_BOARD + 0.015), 1), bay.ch2 ? M.bayLock : M.bay, { cast: false, recv: true }); R.add(plate); rec.plate = plate;
    this.piece(plate, 0.2 + (bay.row || 0) * 0.03, 0.18, 'grow');
    // junction box: a deep steel box with the part's icon plate and a bay lamp
    const jg = new THREE.Group(); jg.position.set(jx, jy, 0); R.add(jg); rec.jg = jg;
    const jw = s ? 0.36 : 0.56, jh = s ? 0.56 : 0.34, jd = 0.7;
    jg.add(mesh(merged([[box(jw, jh, jd, 0, 0, Z_BOARD + jd / 2), '#596066'], [box(jw + 0.04, 0.05, jd + 0.02, 0, jh / 2 - 0.02, Z_BOARD + jd / 2), '#7d8488'], [box(jw - 0.08, jh - 0.12, 0.02, 0, -0.02, Z_BOARD + jd + 0.005), '#d4ccb6']]), M.vc));
    const it = iconTex(P.icon); if (it) { const im = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24).translate(0, -0.04, Z_BOARD + jd + 0.018), toon('#ffffff', { map: it, transparent: true, alphaTest: 0.5 })); im.castShadow = false; jg.add(im); }
    rec.jlamp = mesh(box(0.08, 0.04, 0.03, 0, jh / 2 - 0.1, Z_BOARD + jd + 0.02), M.lampOff, { cast: false }); jg.add(rec.jlamp);
    const jp = mesh(box(jw + 0.1, jh + 0.1, 0.4, 0, 0, Z_BOARD + jd - 0.1), basic(0, { visible: false }), { cast: false }); jp.userData.hit = { kind: 'bay', pk }; jg.add(jp); this.proxies.push(jp);
    this.piece(jg, 0.3 + (bay.row || 0) * 0.03, 0.16, 'push');
    // modules
    for (const n of P.nodes || []) {
      const p = pos[n.id]; if (!p) continue; const nd = this.buildModule(bay, n, p); rec.nodes.push(nd); this.nodes.set(n.id, nd);
    }
    // conduits: port → junction (trunk), junction → roots, parent → child
    const jFace = s ? V3(jx + s * (jw / 2), jy, Z_CON) : V3(jx, jy - jh / 2, Z_CON), jBack = s ? V3(jx - s * (jw / 2), jy, Z_CON) : V3(jx, jy + jh / 2, Z_CON);
    const pt = this.ports[pk]; let trunk;
    if (!s) trunk = [pt.clone().setZ(Z_CON), jBack];
    else if (Math.abs(jy) < 1.5) trunk = routeH({ x: pt.x, y: pt.y }, { x: jBack.x, y: jBack.y }).map((q) => V3(q.x, q.y, Z_CON));
    else { const d = Math.abs(pt.x) + 0.42; trunk = [V3(pt.x, pt.y, Z_CON), V3(s * d, Math.sign(jy) * d, Z_CON), V3(s * d, jy, Z_CON), jBack]; }
    trunk.unshift(V3(pt.x, pt.y, -0.05)); // dives back from the ring port to the board
    rec.trunk = trunk; rec.edges.push({ pts: trunk, to: null, kind: 'trunk' });
    const side = (nd, dir) => (s ? V3(nd.p.x + dir * s * 0.23, nd.p.y, Z_CON) : V3(nd.p.x, nd.p.y + dir * -0.31, Z_CON));
    for (const nd of rec.nodes) {
      const reqs = (nd.n.req || []).map((r) => this.nodes.get(r)).filter((x) => x && x.pk === pk);
      if (!reqs.length) { const a = jFace, b = side(nd, -1), r = s ? routeH(a, b) : routeV(a, b); rec.edges.push({ pts: r.map((q) => V3(q.x, q.y, Z_CON)), from: null, to: nd, kind: 'root' }); }
      for (const rq of reqs) { const a = side(rq, 1), b = side(nd, -1), r = s ? routeH(a, b) : routeV(a, b); rec.edges.push({ pts: r.map((q) => V3(q.x, q.y, Z_CON)), from: rq, to: nd, kind: 'req' }); }
    }
    // signal path to each node: trunk → root edge → … → node
    const pathTo = (nd, seen = new Set()) => { if (seen.has(nd.id)) return []; seen.add(nd.id); const e = rec.edges.find((x) => x.to === nd); if (!e) return []; const pre = e.from ? pathTo(e.from, seen) : trunk.map((v) => v.clone()); return [...pre, ...e.pts.map((v) => v.clone()), nd.g.position.clone().setZ(Z_MOD + 0.2)]; };
    for (const nd of rec.nodes) nd.path = pathTo(nd);
  }
  buildModule(bay, n, p) {
    const g = new THREE.Group(); g.position.set(p.x, p.y, Z_MOD); this.root.add(g);
    const nd = { id: n.id, pk: bay.pk, n, bay, p, g, t: p.t, fill: 0, state: null, kick: 0, hov: 0, fx: null, lock: 0, z: 0 };
    nd.plate = mesh(G.plate, M.enamel); nd.body = mesh(G.body, M.vc); nd.fluid = mesh(G.vial, M.fluid[bay.pk]); nd.glass = mesh(G.vial, M.glass);
    nd.cap = mesh(G.cap, M.cap); nd.cap.position.y = CAP_Y; nd.lamp = mesh(G.lamp, M.lampOff, { cast: false }); nd.tape = mesh(G.tape, M.hazard, { cast: false }); nd.tape.position.set(0, -0.075, 0.31);
    g.add(nd.plate, nd.body, nd.fluid, nd.glass, nd.cap, nd.lamp, nd.tape);
    const px = mesh(G.proxy, basic(0, { visible: false }), { cast: false }); px.userData.hit = { kind: 'node', id: n.id, pk: bay.pk }; g.add(px); this.proxies.push(px);
    this.setFill(nd, 0);
    nd.piece = this.piece(g, 0.42 + Math.hypot(p.x, p.y) * 0.035, 0.16, 'module');
    return nd;
  }
  setFill(nd, k) { // the vial is two stacked hex prisms: fluid (bottom k) + empty glass (top 1-k)
    const H = VIAL_H, y0 = -0.18; nd.fill = k;
    nd.fluid.visible = k > 0.001; nd.fluid.scale.set(1, Math.max(1e-3, H * k), 1); nd.fluid.position.y = y0 + (H * k) / 2;
    nd.glass.visible = k < 0.999; nd.glass.scale.set(1, Math.max(1e-3, H * (1 - k)), 1); nd.glass.position.y = y0 + H * k + (H * (1 - k)) / 2;
  }

  // ---------------- conduits (instanced): steel body + a front "power strip" that lights in the bay's fluid colour
  buildConduits() {
    const T = 0.085; this.segs = []; const elbows = [];
    for (const rec of this.bays.values()) {
      for (const e of rec.edges) {
        let acc = e.kind === 'trunk' ? 0 : e.kind === 'root' ? 2.6 : 2.6 + (e.from?.t ?? 0) * 1.2 + 1.2; e.segs = [];
        for (let i = 0; i < e.pts.length - 1; i++) { const a = e.pts[i], b = e.pts[i + 1], len = a.distanceTo(b); if (len < 1e-3) continue; const sg = { a, b, len, dir: b.clone().sub(a).normalize(), e, rec, d0: acc }; acc += len; e.segs.push(sg); this.segs.push(sg); if (i > 0) elbows.push({ p: a, rec, e, d0: sg.d0 }); }
      }
    }
    const n = this.segs.length;
    this.conduit = new THREE.InstancedMesh(G.unit, M.conduit, n); this.strip = new THREE.InstancedMesh(G.unit, M.strip, n); this.elbow = new THREE.InstancedMesh(G.unit, M.elbow, Math.max(1, elbows.length));
    this.conduit.castShadow = true; this.elbow.castShadow = true; this.strip.castShadow = false; this.elbows = elbows; this.condT = T;
    for (const m of [this.conduit, this.strip, this.elbow]) { m.frustumCulled = false; this.root.add(m); }
    this.segs.forEach((sg, i) => this.strip.setColorAt(i, _c.set('#16181a')));
    this.drawConduits(1);
  }
  drawConduits(A) { // A: assembly 0..1 → each run extends from its source in order
    const T = this.condT, grow = (d0) => clamp((A - 0.36 - d0 * 0.045) / 0.1);
    this.segs.forEach((sg, i) => {
      const k = grow(sg.d0 / 1) * 1; const L = sg.len * clamp(k * 1.0001); _q.setFromUnitVectors(_zAxis, sg.dir);
      _p.copy(sg.a).addScaledVector(sg.dir, L / 2); _s.set(L > 1e-4 ? T : 0, L > 1e-4 ? T : 0, Math.max(L + (L > 1e-4 ? T * 0.6 : 0), 0)); _m.compose(_p, _q, _s); this.conduit.setMatrixAt(i, _m);
      _p.z += T / 2 + 0.004; _s.set(L > 1e-4 ? 0.034 : 0, L > 1e-4 ? 0.034 : 0, L); _m.compose(_p, _q, _s); this.strip.setMatrixAt(i, _m);
    });
    this.elbows.forEach((el, i) => { const k = grow(el.d0) > 0 ? 1 : 0; _m.compose(el.p, _q.identity(), _s.setScalar(k * 0.125)); this.elbow.setMatrixAt(i, _m); });
    this.conduit.instanceMatrix.needsUpdate = this.strip.instanceMatrix.needsUpdate = this.elbow.instanceMatrix.needsUpdate = true;
  }

  // ---------------- mutation bay: six sockets + two cartridge racks
  buildMutationBay() {
    const R = this.root, y0 = -5.5, y1 = -3.86;
    const plate = mesh(planarUV(box(9.8, y1 - y0, 0.03, 0, (y0 + y1) / 2, Z_BOARD + 0.015), 1), M.bay, { cast: false, recv: true }); R.add(plate); this.piece(plate, 0.5, 0.2, 'grow');
    this.mutBox = { x0: -4.9, x1: 4.9, y0, y1 };
    // the socket bank housing + a feed from the nucleus junction
    const hous = mesh(merged([[box(3.62, 0.84, 0.3, 0, SOCK_Y, Z_BOARD + 0.15), '#3b4045'], [box(3.7, 0.06, 0.34, 0, SOCK_Y + 0.42, Z_BOARD + 0.17), '#6c7378'], [box(0.06, 0.84, 0.34, 0, SOCK_Y, Z_BOARD + 0.17), '#2a2e31']]), M.vc); R.add(hous); this.piece(hous, 0.55, 0.16, 'push');
    for (const kind of ['active', 'passive']) for (let i = 0; i < 3; i++) {
      const g = new THREE.Group(); g.position.set(SOCK_X[kind][i], SOCK_Y, Z_BOARD + 0.92); R.add(g);
      const k = { kind, i, g, lock: 1, open: 0 }; g.add(mesh(G.sock, M.vc));
      k.lamp = mesh(G.sockLamp, M.lampOff, { cast: false }); g.add(k.lamp);
      k.cover = new THREE.Group(); k.cover.add(mesh(G.cover, M.hazard), mesh(G.coverBolts, M.vc)); g.add(k.cover);
      const px = mesh(box(0.5, 0.56, 0.5, 0, 0, -0.05), basic(0, { visible: false }), { cast: false }); px.userData.hit = { kind: 'socket', sk: kind, i }; g.add(px); this.proxies.push(px);
      k.seat = V3(SOCK_X[kind][i], SOCK_Y - 0.02, Z_BOARD + 0.92 + 0.07); this.socks.push(k); this.piece(g, 0.6 + i * 0.03, 0.14, 'push');
    }
    // racks: a ledge per row, side rails
    for (const kind of ['active', 'passive']) {
      const x0 = RACK_X[kind] - 0.36, x1 = RACK_X[kind] + (RACK_COLS - 1) * RACK_DX + 0.36, parts = [];
      for (const ry of RACK_Y) parts.push([box(x1 - x0, 0.05, 0.36, (x0 + x1) / 2, ry - 0.2, Z_BOARD + 0.2), '#6a7176'], [box(x1 - x0, 0.03, 0.03, (x0 + x1) / 2, ry - 0.18, Z_BOARD + 0.39), kind === 'active' ? '#c99a36' : '#5ea777']);
      for (const x of [x0, x1]) parts.push([box(0.06, 1.05, 0.38, x, (RACK_Y[0] + RACK_Y[1]) / 2 - 0.02, Z_BOARD + 0.19), '#4a5055']);
      for (let i = 0; i < RACK_COLS * 2; i++) { const x = RACK_X[kind] + (i % RACK_COLS) * RACK_DX, y = RACK_Y[(i / RACK_COLS) | 0]; parts.push([box(0.28, 0.02, 0.24, x, y - 0.17, Z_BOARD + 0.22), '#2c3034']); }
      const m = mesh(merged(parts), M.vc); R.add(m); this.piece(m, 0.58, 0.16, 'push');
      this.labels['rack_' + kind] = V3((x0 + x1) / 2, -5.36, Z_BOARD + 0.1);
    }
    for (const kind of ['active', 'passive']) MUT_ORDER[kind].forEach((id, i) => {
      const d = MUTATIONS[id], g = new THREE.Group(); R.add(g); g.visible = false;
      const body = mesh(G.cart, M.vc); g.add(body);
      const band = mesh(box(0.272, 0.072, 0.212, 0, 0.12), M.cart[kind]); g.add(band);
      const it = iconTex(d.icon); if (it) { const f = new THREE.Mesh(G.cartFace, toon('#ffffff', { map: it, transparent: true, alphaTest: 0.5 })); g.add(f); }
      const pips = []; for (let k = 0; k < 3; k++) { const p = mesh(G.pip, M.lampOff, { cast: false }); p.position.set(-0.07 + k * 0.07, 0.185, 0.03); g.add(p); pips.push(p); }
      const px = mesh(G.cartProxy, basic(0, { visible: false }), { cast: false }); px.userData.hit = { kind: 'cart', id }; g.add(px); this.proxies.push(px);
      const slot = V3(RACK_X[kind] + (i % RACK_COLS) * RACK_DX, RACK_Y[(i / RACK_COLS) | 0], Z_BOARD + 0.35);
      this.carts.set(id, { id, kind, g, pips, slot, cur: slot.clone(), tgt: slot.clone(), drag: null, owned: false, eq: -1, kick: 0, d: 0.66 + i * 0.02 });
    });
  }
  // ---------------- chapter-II cabinet: a bolted hazard door over the right bank's lower three bays
  buildHatch() {
    const H = HATCH, w = H.x1 - H.x0, h = H.y1 - H.y0, cx = (H.x0 + H.x1) / 2, cy = (H.y0 + H.y1) / 2, zf = -0.5;
    const g = (this.hatch = new THREE.Group()); g.position.set(cx, H.y0, 0); this.root.add(g); // pivot on the bottom edge (it falls forward when opened)
    const cab = new THREE.Group(); this.root.add(cab); this.cabinet = cab;
    cab.add(mesh(merged([[box(0.1, h, zf - Z_BOARD, H.x0 + 0.05, cy, (Z_BOARD + zf) / 2), '#33383c'], [box(0.1, h, zf - Z_BOARD, H.x1 - 0.05, cy, (Z_BOARD + zf) / 2), '#33383c'], [box(w, 0.1, zf - Z_BOARD, cx, H.y1 - 0.05, (Z_BOARD + zf) / 2), '#3d4247'], [box(w, 0.1, zf - Z_BOARD, cx, H.y0 + 0.05, (Z_BOARD + zf) / 2), '#2a2e31']]), M.vc));
    const door = new THREE.Group(); door.position.set(0, h / 2, zf); g.add(door); this.door = door;
    door.add(mesh(planarUV(box(w, h, 0.12), 1, cx, cy), M.door));
    const bw = 0.16; for (const [x, y, ww, hh] of [[0, h / 2 - bw / 2, w, bw], [0, -h / 2 + bw / 2, w, bw], [-w / 2 + bw / 2, 0, bw, h - 2 * bw], [w / 2 - bw / 2, 0, bw, h - 2 * bw]]) door.add(mesh(planarUV(box(ww, hh, 0.02, x, y, 0.07), 2.2, cx, cy), M.hazard, { cast: false }));
    door.add(mesh(merged([[box(0.5, 0.1, 0.1, 0, -0.9, 0.12), '#8a9094'], [box(0.08, 0.1, 0.16, -0.21, -0.9, 0.08), '#5a6166'], [box(0.08, 0.1, 0.16, 0.21, -0.9, 0.08), '#5a6166']]), M.vc));
    this.hatchLamp = mesh(box(0.12, 0.08, 0.05, w / 2 - 0.42, h / 2 - 0.38, 0.09), M.lampR, { cast: false }); door.add(this.hatchLamp);
    this.bolts = []; const bp = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [-1, 0.5], [1, -0.5]];
    for (const [ux, uy] of bp) { const b = mesh(hexZ(0.065, 0.06, 0, 0, 0), M.steelL); b.position.set(ux * (w / 2 - 0.3), uy * (h / 2 - 0.3), 0.1); door.add(b); this.bolts.push({ m: b, p0: b.position.clone(), d: rand(0, 0.25) }); }
    // stencil plate
    const st = (this.stencil = new THREE.Mesh(new THREE.PlaneGeometry(2.88, 1.4).translate(0, 0.3, 0.065), toon('#ffffff'))); door.add(st); this.drawStencil();
    const hp = mesh(box(w, h, 0.3, 0, 0, 0), basic(0, { visible: false }), { cast: false }); hp.userData.hit = { kind: 'hatch' }; door.add(hp); this.proxies.push(hp); this.hatchProxy = hp;
    this.hatchState = 'shut'; this.hatchT = 0; const cond = () => this.hatchState !== 'open'; this.piece(g, 0.4, 0.22, 'drop', { cond }); this.piece(cab, 0.38, 0.2, 'push', { cond });
    this.labels.hatch = V3(cx, cy - 0.2, zf + 0.1);
  }
  drawStencil() {
    const c = stencilCanvas([{ t: 'SEALED', k: 2, y: 4 }, { t: 'CH-II', k: 2, y: 21 }], { w: 80, h: 39, bg: '#d6cfba' });
    const t = tex(c); const m = this.stencil.material; m.map?.dispose?.(); m.map = t; m.needsUpdate = true;
  }
  // ---------------- electrode leads (dynamic): ring port → the part's anchor on the cell
  buildLeads() {
    const N = 7; this.leadN = N; this.leads = new THREE.InstancedMesh(G.unit, M.lead, BAYS.length * N); this.clips = new THREE.InstancedMesh(G.unit, M.clip, BAYS.length);
    for (const m of [this.leads, this.clips]) { m.frustumCulled = false; m.castShadow = true; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.root.add(m); }
    BAYS.forEach((b, i) => { const c = new THREE.Color(b.fluid).multiplyScalar(0.62); for (let k = 0; k < N; k++) this.leads.setColorAt(i * N + k, c); });
  }
  buildHighlights() {
    this.hov = new THREE.Mesh(G.frame, M.hover); this.sel = new THREE.Mesh(G.frame, M.select); this.bad = new THREE.Mesh(G.frame, M.bad);
    for (const m of [this.hov, this.sel, this.bad]) { m.visible = false; m.renderOrder = 3; this.root.add(m); }
    this.dropMark = new THREE.Mesh(mergeGeometries([box(0.56, 0.035, 0.02, 0, 0.3), box(0.56, 0.035, 0.02, 0, -0.3), box(0.035, 0.635, 0.02, -0.28, 0), box(0.035, 0.635, 0.02, 0.28, 0)].map((g) => g.toNonIndexed())), M.hover); this.dropMark.visible = false; this.root.add(this.dropMark);
  }

  // ================================================================ attach / state
  attach(scene, P, model) { this.build(); this.P = P; this.m = model; scene.add(this.root); this.place(); this.sync(true); }
  detach() { this.root?.parent?.remove(this.root); this.P = null; this.m = null; }
  place() { const P = this.P; if (!P) return; const U = (P.R || 0.55) / 0.55; if (U !== this.U) { this.U = U; if (this.pfxH) this.pfxScale(this.pfxH, this.pfxFov); } this.root.position.set(P.x, P.y, 0); this.root.scale.setScalar(U); this.root.updateMatrixWorld(true); }
  nodeState(nd) { if (S.nodes?.[nd.id]) return 'own'; if ((nd.n.req || []).some((r) => !S.nodes?.[r])) return 'lock'; return canAfford(nd.n.cost || {}) ? 'ready' : 'poor'; }
  sync(force) { // S → visuals (states, fills, strips, sockets, cartridges, hatch)
    if (!this.built) return; const shut = hatchShut() || !!this.pendingHatch;
    for (const nd of this.nodes.values()) {
      const st = this.nodeState(nd), sealed = !!nd.bay.ch2 && shut && this.hatchState !== 'open'; nd.sealed = sealed;
      if (st === nd.state && !force) continue; const was = nd.state; nd.state = st;
      if (!nd.fx) this.setFill(nd, st === 'own' ? 1 : 0);
      nd.cap.material = st === 'lock' ? M.capLock : st === 'own' ? M.capOwn : M.cap; nd.tape.visible = st === 'lock';
      nd.glass.material = st === 'lock' ? M.glassLock : M.glass;
      if (was && was !== st && st === 'ready') { nd.kick = 0.6; this.cue('ready', nd); }
    }
    for (const rec of this.bays.values()) {
      const own = rec.nodes.filter((x) => S.nodes?.[x.id]).length; rec.own = own; rec.n = rec.nodes.length; rec.ready = rec.nodes.filter((x) => x.state === 'ready').length;
      rec.jlamp.material = own >= rec.n && rec.n ? M.lampG : own ? M.lampA : M.lampOff;
      for (const e of rec.edges) { e.lit = e.kind === 'trunk' ? own > 0 : !!(e.to && S.nodes?.[e.to.id] && !e.to.fx); e.avail = e.to ? e.to.state === 'ready' || e.to.state === 'poor' : false; }
    }
    this.paintStrips();
    // sockets: unlocked by slots(); cartridges: owned → rack or socket
    const sl = slots();
    for (const k of this.socks) { const open = k.i < (sl[k.kind] || 0); if (open && !k.wantOpen) k.anim = 0; k.wantOpen = open; if (force) { k.lock = open ? 0 : 1; k.cover.visible = !open; k.cover.position.set(0, 0, 0); k.cover.rotation.set(0, 0, 0); } }
    for (const c of this.carts.values()) {
      const lv = S.mutations?.[c.id]?.lv || 0; c.owned = lv > 0; c.lv = lv; c.g.visible = c.owned && this.assembled !== false;
      c.pips.forEach((p, i) => (p.material = i < lv ? (c.kind === 'active' ? M.lampA : M.lampG) : M.lampOff));
      const eq = S.equipped?.[c.kind]?.indexOf(c.id) ?? -1; c.eq = eq;
      if (!c.drag) { const sk = eq >= 0 ? this.socks.find((k) => k.kind === c.kind && k.i === eq) : null; c.tgt.copy(sk ? sk.seat : c.slot); if (force) c.cur.copy(c.tgt); }
    }
    if (force) { this.hatchState = shut ? 'shut' : 'open'; this.hatch.visible = this.cabinet.visible = shut; this.hatchT = 0; this.hatchCued = false; this.door.rotation.set(0, 0, 0); this.door.position.set(0, (HATCH.y1 - HATCH.y0) / 2, -0.5); this.cabinet.scale.set(1, 1, 1); for (const b of this.bolts) { b.out = false; b.m.position.copy(b.p0); b.m.rotation.set(0, 0, 0); } for (const nd of this.nodes.values()) nd.sealed = !!nd.bay.ch2 && shut; }
    for (const rec of this.bays.values()) if (rec.bay.ch2) rec.plate.material = shut && this.hatchState !== 'open' ? M.bayLock : M.bay;
    const tot = [...this.nodes.values()].length, own = [...this.nodes.values()].filter((x) => S.nodes?.[x.id]).length; this.needleT = -2.36 + (tot ? own / tot : 0) * 4.72;
  }
  paintStrips() {
    this.segs.forEach((sg, i) => { const e = sg.e; _c.set(e.lit ? sg.rec.bay.fluid : e.avail ? '#3a3326' : '#16181a'); this.strip.setColorAt(i, _c); });
    if (this.strip.instanceColor) this.strip.instanceColor.needsUpdate = true;
  }
  // a gene was just bought: press, signal run, fill, lamp, sparks. cue(name) lets the screen play sound in sync.
  express(id) {
    const nd = this.nodes.get(id); if (!nd) return; nd.fx = { t: 0, stage: 0 }; this.setFill(nd, 0);
    for (const e of this.bays.get(nd.pk).edges) if (e.to === nd) e.lit = false; this.paintStrips();
    this.sendPackets(nd.path, { col: nd.bay.fluid, n: 5, speed: 9, gap: 0.16, once: true, tag: 'buy' });
  }
  openHatch() { if (this.hatchState !== 'shut') return false; this.hatchState = 'opening'; this.hatchT = 0; return true; }
  // signal packets running along a polyline (rig-local points)
  sendPackets(path, { col = '#f2c552', n = 3, speed = 5, gap = 0.22, once = false, tag = 'hover', loop = 0.5 } = {}) {
    if (!path || path.length < 2) return; this.packets = this.packets.filter((p) => p.tag !== tag);
    const segs = []; let L = 0; for (let i = 0; i < path.length - 1; i++) { const l = path[i].distanceTo(path[i + 1]); segs.push({ a: path[i], b: path[i + 1], l, s: L }); L += l; }
    this.packets.push({ segs, L, col: new THREE.Color(col), n, speed, gap, once, tag, t: 0, loop });
  }
  clearPackets(tag) { this.packets = this.packets.filter((p) => p.tag !== tag); }

  // ================================================================ picking (raycast against invisible proxies)
  pick(ndc, camera) {
    if (!this.built || !this.root.parent) return null; this.ray.setFromCamera(ndc, camera);
    const hits = this.ray.intersectObjects(this.proxies.filter((p) => this.visibleChain(p)), false);
    for (const h of hits) { const u = h.object.userData.hit; if (!u) continue; if (u.kind === 'node' && this.nodes.get(u.id)?.sealed) return { kind: 'hatch' }; if (u.kind === 'bay' && BAY[u.pk]?.ch2 && hatchShut()) return { kind: 'hatch' }; return { ...u, point: h.point }; }
    return null;
  }
  visibleChain(o) { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; }
  planePoint(ndc, camera, zLocal, out) { // cursor ray ∩ rig-local plane z = zLocal → rig-local point
    this.ray.setFromCamera(ndc, camera); const o = this.root.worldToLocal(this.ray.ray.origin.clone()), d = this.root.worldToLocal(this.ray.ray.origin.clone().add(this.ray.ray.direction)).sub(o);
    if (Math.abs(d.z) < 1e-6) return null; const t = (zLocal - o.z) / d.z; return out.copy(o).addScaledVector(d, t);
  }
  toWorld(v, out = V3()) { return this.root.localToWorld(out.copy(v)); }
  nodeTag(id, out) { const nd = this.nodes.get(id); return nd ? this.toWorld(_a.set(nd.p.x, nd.p.y - 0.44, Z_MOD + 0.1), out) : null; }
  nodeCentre(id, out) { const nd = this.nodes.get(id); return nd ? this.toWorld(_a.set(nd.p.x, nd.p.y + 0.02, Z_MOD + 0.25), out) : null; }
  socketTag(kind, i, out) { const k = this.socks.find((x) => x.kind === kind && x.i === i); return k ? this.toWorld(_a.set(k.g.position.x, k.g.position.y - 0.34, k.g.position.z), out) : null; }
  socketCentre(kind, i, out) { const k = this.socks.find((x) => x.kind === kind && x.i === i); return k ? this.toWorld(_a.copy(k.g.position), out) : null; }
  cartCentre(id, out) { const c = this.carts.get(id); return c ? this.toWorld(c.cur, out) : null; }
  bayBox(pk) { return this.bays.get(pk)?.box; }
  socketAt(local, kind) { let best = null, bd = 0.42; for (const k of this.socks) { if (kind && k.kind !== kind) continue; const d = Math.hypot(local.x - k.g.position.x, local.y - k.g.position.y); if (d < bd) { bd = d; best = k; } } return best; }

  // ================================================================ per frame
  // ctx: { A: assembly 0..1, hover, sel, dragCart, dropSock, t }
  update(dt, ctx) {
    if (!this.built) return; const t = ctx.t, A = ctx.A ?? 1; this.assembled = A >= 1;
    if (this.P) this.place();
    this.dimK = clamp(this.dimK + Math.sign((ctx.dim || 0) - this.dimK) * dt * 4); const dq = Math.round(this.dimK * 4) / 4; // stepped, like banks of lamps going out
    this.dimmer.visible = dq > 0; this.dimmer.material.opacity = dq * 0.8 * A;
    // assembly: every piece eases in from its delay; stepped motion so it reads as machinery, not tweening
    if (A < 1 || this.lastA !== A) {
      for (const p of this.pieces) {
        const k = clamp((A - p.d) / p.l), e = stepE(k, 6), o = p.o; o.visible = k > 0 && (!p.cond || p.cond());
        if (p.mode === 'slide') o.position.copy(p.p0).addScaledVector(p.off, 1 - ease.out(e));
        else if (p.mode === 'ring') { o.scale.copy(p.s0).multiplyScalar(lerp(0.2, 1, ease.outBack(e))); o.rotation.z = (1 - e) * 0.8; }
        else if (p.mode === 'grow') o.scale.set(p.s0.x, Math.max(1e-3, p.s0.y * e), p.s0.z);
        else if (p.mode === 'push') { o.position.copy(p.p0); o.position.z -= (1 - e) * 0.9; }
        else if (p.mode === 'drop') { o.position.copy(p.p0); o.position.y += (1 - ease.out(e)) * 2.2; }
        else if (p.mode === 'module') { /* handled with the module transform below */ }
      }
      this.drawConduits(A); this.lastA = A;
    }
    // modules: assembly slide-out + hover pop + buy animation
    const hov = ctx.hover?.kind === 'node' ? ctx.hover.id : null, sel = ctx.sel?.kind === 'node' ? ctx.sel.id : null;
    for (const nd of this.nodes.values()) {
      const k = clamp((A - nd.piece.d) / nd.piece.l), e = stepE(k, 5); nd.g.visible = k > 0;
      nd.hov = lerp(nd.hov, hov === nd.id ? 1 : 0, 1 - Math.exp(-18 * dt)); nd.kick = Math.max(0, nd.kick - dt * 2.5);
      let z = Z_MOD - (1 - e) * 0.7 + nd.hov * 0.1, sc = (0.3 + 0.7 * e) * (1 + Math.sin(nd.kick * Math.PI) * 0.12), capR = 0, capY = 0;
      if (nd.fx) { // the buy sequence (seconds)
        const f = nd.fx; f.t += dt; const T = f.t;
        if (T < 0.16) { z -= Math.sin((T / 0.16) * Math.PI) * 0.09; capR = (T / 0.16) * 1.05; capY = -0.025; }
        else capR = 1.05;
        if (f.stage === 0 && T >= 0.05) { f.stage = 1; this.cue('clamp', nd); }
        if (f.stage === 1 && T >= 0.36) { f.stage = 2; this.cue('fill', nd); }
        if (T >= 0.36) this.setFill(nd, stepE((T - 0.36) / 0.42, 7));
        if (f.stage === 2 && T >= 0.8) { f.stage = 3; this.setFill(nd, 1); nd.kick = 1; this.cue('lit', nd); this.burstAt(nd, true); for (const ed of this.bays.get(nd.pk).edges) if (ed.to === nd) ed.lit = true; this.paintStrips(); }
        if (T >= 1.1) { nd.fx = null; capR = 0; }
      }
      nd.g.position.set(nd.p.x, nd.p.y, z); nd.g.scale.set(sc, sc, sc); nd.cap.rotation.y = capR; nd.cap.position.y = CAP_Y + capY;
      // lamp: green = expressed, amber blink = ready, red slow blink = can't pay, dark = locked / sealed
      const st = nd.fx && nd.fx.stage < 3 ? 'ready' : nd.state, blink = Math.floor(t * 2.6 + nd.p.x * 0.7) % 2 === 0, slow = Math.floor(t * 1.2 + nd.p.y) % 2 === 0;
      nd.lamp.material = nd.sealed ? M.lampOff : st === 'own' ? M.lampG : st === 'ready' ? (blink ? M.lampA : M.lampAd) : st === 'poor' ? (slow ? M.lampR : M.lampRd) : M.lampOff;
      nd.plate.material = hov === nd.id ? M.enamelHot : sel === nd.id ? M.enamelSel : nd.state === 'lock' || nd.sealed ? M.enamelLock : nd.state === 'poor' ? M.enamelPoor : M.enamel;
    }
    // highlight frames (hover yellow, keyboard selection pale, refusal red)
    const frameOn = (m, id) => { const nd = id && this.nodes.get(id); m.visible = !!nd && nd.g.visible; if (nd) m.position.set(nd.p.x, nd.p.y, Z_MOD - 0.03 + nd.hov * 0.1); };
    frameOn(this.hov, hov); frameOn(this.sel, sel !== hov ? sel : null);
    if (this.badT > 0) { this.badT -= dt; frameOn(this.bad, Math.floor(this.badT * 12) % 2 ? this.badId : null); } else this.bad.visible = false;
    // sockets: covers pop off when a slot unlocks; lamps
    for (const k of this.socks) {
      if (k.wantOpen && k.lock > 0) { k.anim = (k.anim || 0) + dt; const u = clamp(k.anim / 0.6); k.cover.position.set(u * 0.3, -u * u * 1.6, 0.1 + u * 0.5); k.cover.rotation.set(-u * 1.2, 0, u * 0.6); if (u >= 1) { k.lock = 0; k.cover.visible = false; this.cue('unlock', k); } }
      if (!k.wantOpen && k.lock === 0) { k.lock = 1; k.cover.visible = true; k.cover.position.set(0, 0, 0); k.cover.rotation.set(0, 0, 0); }
      const full = S.equipped?.[k.kind]?.[k.i], drop = ctx.dropSock === k, okDrop = ctx.dragCart && MUTATIONS[ctx.dragCart]?.type === k.kind && !k.lock;
      k.lamp.material = k.lock ? M.lampOff : drop ? (okDrop ? M.lampG : M.lampR) : ctx.dragCart ? (okDrop ? (Math.floor(t * 4) % 2 ? M.lampA : M.lampAd) : M.lampOff) : full ? M.lampG : M.lampAd;
    }
    const ds = ctx.dropSock; this.dropMark.visible = !!ds; if (ds) { this.dropMark.position.set(ds.g.position.x, ds.g.position.y, ds.g.position.z + 0.02); this.dropMark.material = ctx.dragCart && MUTATIONS[ctx.dragCart]?.type === ds.kind && !ds.lock ? M.hover : M.bad; }
    // cartridges glide to their seat / rack slot (or follow the cursor while dragged)
    for (const c of this.carts.values()) {
      const k = clamp((A - c.d) / 0.12); c.g.visible = c.owned && k > 0;
      if (c.drag) c.cur.lerp(c.drag, 1 - Math.exp(-30 * dt)); else { const was = c.cur.distanceTo(c.tgt); c.cur.lerp(c.tgt, 1 - Math.exp(-14 * dt)); if (was > 0.05 && c.cur.distanceTo(c.tgt) <= 0.05) { c.kick = 1; this.cue('seat', c); } }
      c.kick = Math.max(0, c.kick - dt * 3); const hv = ctx.hover?.kind === 'cart' && ctx.hover.id === c.id;
      c.g.position.copy(c.cur); c.g.position.z += (1 - stepE(k, 4)) * -0.5 + (hv ? 0.06 : 0); c.g.rotation.set(c.drag ? -0.25 : 0, c.drag ? 0.3 : 0, Math.sin(c.kick * Math.PI) * 0.08);
      const s = (c.drag ? 1.25 : hv ? 1.1 : 1) * (1 + Math.sin(c.kick * Math.PI) * 0.1); c.g.scale.setScalar(s);
    }
    // hatch: bolts back out one by one, the door tips forward and drops away
    if (this.hatchState === 'shut') { this.hatchLamp.material = Math.floor(t * 1.5) % 2 ? M.lampR : M.lampRd; if (this.hatchKick > 0) { this.hatchKick = Math.max(0, this.hatchKick - dt * 3); this.door.rotation.x = Math.sin(t * 70) * 0.02 * this.hatchKick; } }
    if (this.hatchState === 'opening') {
      this.hatchT += dt; const T = this.hatchT; this.hatchLamp.material = Math.floor(T * 8) % 2 ? M.lampA : M.lampAd;
      for (const b of this.bolts) { const u = clamp((T - b.d) / 0.45); b.m.rotation.z = u * 9; b.m.position.z = b.p0.z + stepE(u, 6) * 0.22; if (u >= 1 && !b.out) { b.out = true; this.cue('bolt', b); } if (T > 0.95) { b.m.position.y = b.p0.y - (T - 0.95) * (T - 0.95) * 14; } }
      const v = clamp((T - 0.95) / 0.7); this.door.rotation.x = ease.in(v) * 1.35; this.door.position.y = (HATCH.y1 - HATCH.y0) / 2 - ease.in(v) * 3.2; this.door.position.z = -0.5 + ease.in(v) * 0.4;
      if (v > 0 && !this.hatchCued) { this.hatchCued = true; this.cue('hatch', null); }
      if (T > 1.7) { this.hatchState = 'open'; this.hatch.visible = false; this.cabinet.visible = false; this.cue('hatchDone', null); this.sync(true); }
      const u2 = clamp((T - 1.0) / 0.6); this.cabinet.scale.set(1, 1, Math.max(1e-3, 1 - u2)); this.cabinet.visible = u2 < 1;
    }
    // gauge needle (sprung)
    this.needleV = (this.needleV || 0) + ((this.needleT ?? -2.36) - this.needleA) * 60 * dt; this.needleV *= Math.exp(-9 * dt); this.needleA += this.needleV * dt; this.needle.rotation.z = -this.needleA + Math.sin(t * 9) * 0.006;
    this.tickLeads(A); this.tickPackets(dt); this.fx.update(dt);
  }
  tickLeads(A) {
    const m = this.m, N = this.leadN; if (!m) return; const k = clamp((A - 0.5) / 0.2);
    BAYS.forEach((b, i) => {
      const port = this.ports[b.pk], anc = this.rimLocal(port, _b); let ok = !!anc && k > 0;
      for (let j = 0; j < N; j++) {
        if (!ok) { this.leads.setMatrixAt(i * N + j, _m.makeScale(0, 0, 0)); continue; }
        const u0 = j / N, u1 = (j + 1) / N, P0 = this.bez(port, anc, u0 * k, _p), P1 = this.bez(port, anc, u1 * k, V3()), L = P0.distanceTo(P1);
        _q.setFromUnitVectors(_zAxis, P1.clone().sub(P0).normalize()); _m.compose(P0.clone().add(P1).multiplyScalar(0.5), _q, _s.set(0.032, 0.032, L + 0.02)); this.leads.setMatrixAt(i * N + j, _m);
      }
      if (ok && k >= 1) { _m.compose(anc, _q.identity(), _s.set(0.075, 0.06, 0.06)); this.clips.setMatrixAt(i, _m); } else this.clips.setMatrixAt(i, _m.makeScale(0, 0, 0));
    });
    this.leads.instanceMatrix.needsUpdate = this.clips.instanceMatrix.needsUpdate = true; if (this.leads.instanceColor) this.leads.instanceColor.needsUpdate = false;
  }
  bez(a, b, u, out) { const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 0.1, mz = Math.max(a.z, b.z) + 0.1, v = 1 - u; return out.set(v * v * a.x + 2 * v * u * mx + u * u * b.x, v * v * a.y + 2 * v * u * my + u * u * b.y, v * v * a.z + 2 * v * u * mz + u * u * b.z); }
  rimLocal(port, out) { // where a radial electrode from this ring port meets the membrane
    const m = this.m; if (!m || !port) return null; const c = this.root.worldToLocal(_c2.copy(m.root?.getWorldPosition?.(_c2) || _c2.set(this.P.x, this.P.y, 0)));
    const dx = port.x - c.x, dy = port.y - c.y, l = Math.hypot(dx, dy) || 1, r = (this.P?.R || 0.55) / (this.U || 1);
    return out.set(c.x + (dx / l) * r * 0.94, c.y + (dy / l) * r * 0.94, c.z + r * 0.3);
  }
  anchorLocal(pk, out) {
    const m = this.m; if (!m) return null; const A = m.partAnchors?.[pk];
    let o = A?.isObject3D ? A : pk === 'nucleus' ? m.nucleus : pk === 'arms' ? m.arms?.[0]?.handPivot : null; if (!o?.isObject3D) return null;
    o.getWorldPosition(out); return this.root.worldToLocal(out);
  }
  tickPackets(dt) {
    const PM = this.packetMesh; let i = 0;
    for (const pk of this.packets) {
      pk.t += dt; const span = pk.L / pk.speed, cyc = span + pk.gap * pk.n + pk.loop;
      if (pk.once && pk.t > span + pk.gap * pk.n) { pk.dead = true; continue; }
      const tt = pk.once ? pk.t : pk.t % cyc;
      for (let k = 0; k < pk.n && i < 40; k++) {
        const d = (tt - k * pk.gap) * pk.speed; if (d < 0 || d > pk.L) continue;
        const sg = pk.segs.find((x) => d >= x.s && d <= x.s + x.l) || pk.segs[pk.segs.length - 1]; const u = sg.l ? (d - sg.s) / sg.l : 1;
        _p.copy(sg.a).lerp(sg.b, u); _p.z += 0.07; _m.compose(_p, _q.identity(), _s.setScalar(k ? 0.07 : 0.1)); PM.setMatrixAt(i, _m); PM.setColorAt(i, _c.copy(pk.col).multiplyScalar(k ? 0.8 : 1.25)); i++;
      }
    }
    this.packets = this.packets.filter((p) => !p.dead);
    for (let j = i; j < (this.lastPk || 40); j++) PM.setMatrixAt(j, _m.makeScale(0, 0, 0)); this.lastPk = i;
    PM.instanceMatrix.needsUpdate = true; if (PM.instanceColor) PM.instanceColor.needsUpdate = true;
  }
  burstAt(nd, big) {
    const p = V3(nd.p.x, nd.p.y + 0.2, Z_MOD + 0.3);
    this.fx.burst(p, big ? 26 : 10, ['#fff4d6', nd.bay.fluid, '#f2c552'], { speed: 3.2, life: 0.55, size: 0.06, grav: -5, up: 1.2 });
    this.fx.burst(V3(nd.p.x, nd.p.y + 0.27, Z_MOD + 0.18), 8, ['#c9ccc8', '#9ea3a0'], { speed: 0.6, life: 0.9, size: 0.09, grav: 0.9, up: 0.7, dir: Math.PI / 2, spread: 1.2, drag: 2 });
  }
  refuse(id) { this.badId = id; this.badT = 0.5; const nd = this.nodes.get(id); if (nd) nd.kick = 0.35; }
  pfxScale(h, fov) { this.pfxH = h; this.pfxFov = fov; if (this.fx) this.fx.mat.uniforms.uScale.value = (h / (2 * Math.tan((fov * Math.PI) / 360))) * (this.U || 1); }
}
export { Z_MOD, Z_BOARD, LAB_X };
if (typeof window !== 'undefined') window.__GeneRig = GeneRig;
