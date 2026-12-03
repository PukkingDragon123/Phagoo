// GENOME — the TAB screen (replaces the 3D clinic; same API as ClinicScreen).
// The camera dives into PHAGOO's nucleus: one huge radial skill tree. Chromatin fibres run from a low-poly DNA core to one
// CHROMOSOME hub per body part; every gene is a NUCLEOSOME (DNA wrapped 1.7x around a histone spool) on a tier ring; the
// genome is framed by the double nuclear envelope and its 8-fold pore complexes. Owned mutations orbit the core as
// plasmids. Rendered through the game's low-res pixel pass with pixel labels; the DOM is notched pixel panels.
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIcon, ICONS } from './icons3d.js';
import { S, bus, slots, stats, buyNode, canAfford, pay, equip, addMutation } from '../game/state.js';
import { PARTS, MUTATIONS, MERGES } from '../game/data.js';
import { clamp, damp, lerp, rand, ease, TAU, angDiff, noise2 } from '../core/math.js';
import audio from '../audio/audio.js';
import './genome.css';

// ---------------------------------------------------------------- constants
const PART_COL = { membrane: '#ff6b9a', arms: '#ffa53a', shield: '#41c8ff', stomach: '#6fe36a', nucleus: '#a77bff', flagella: '#ffe14a', granules: '#ff5ad8', lysosome: '#c8f04a', mito: '#ff7a52' };
const PALETTE = ['#4af0c8', '#ff8f6b', '#8fa2ff', '#f2f25a', '#ff6bc8', '#6bffa0', '#ffb86b', '#c86bff', '#6bdcff', '#ff6b6b'];
// clinic.js NODE_ICON; its '#' custom models map to plain icons here
const NODE_ICON = { mem1: 'part_membrane', mem2: 'thick_membrane', mem3: 'lipid', mem4: 'regen', arm1: 'punch', arm2: 'stretch_punch', arm3: 'chain_combo', arm4: 'part_arms', sh1: 'shield', sh2: 'part_shield', sh3: 'shield', st1: 'enzyme', st2: 'engulf', st3: 'part_stomach', nu1: 'part_nucleus', nu2: 'part_nucleus', nu3: 'part_nucleus', nu4: 'part_nucleus', nu5: 'part_nucleus', fl1: 'part_flagella', fl2: 'spin_push', fl3: 'swim_boost' };
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
const MAT_NAME = { glucose: 'Glucose', protein: 'Protein', lipid: 'Lipid', enzyme: 'Enzyme' };
const KEYS = { active: ['Q', '2', '3'], passive: ['I', 'II', 'III'] };
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const TYPE_COL = { active: '#ff5a7a', passive: '#4fd8ff', merged: '#ffd84a' };
const BASES = ['#6fe36a', '#ff5a6a', '#ffe14a', '#41c8ff']; // A T G C
const BG = 0x0a0612, FOV = 35, ICON_PX = 40; // icons3d bakes 40px pixel sprites (nearest-upscaled to 128)
const HUB_R = 3.25, ROOT_R = 4.85, TIER_R = 1.55, NODE_R = 0.48, MIN_ARC = 1.18;
const DIVE = 0.35, INTRO = 1.1, OUT = 0.24;

// ---------------------------------------------------------------- tiny utils
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const have = (k) => Math.floor(k === 'glucose' ? S.glucose || 0 : S.mats?.[k] || 0);
const nice = (n) => { n = Math.floor(n || 0); return n >= 100000 ? Math.round(n / 1000) + 'k' : n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(n); };
const human = (id) => String(id).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const shortName = (s) => (String(s).length > 12 && String(s).includes(' ') ? String(s).split(' ').pop() : String(s));
const lvOf = (id) => S.mutations?.[id]?.lv || 0;
const owned = () => Object.keys(S.mutations || {}).filter((id) => MUTATIONS[id] && lvOf(id) > 0);
const FONT = () => { try { return getComputedStyle(document.documentElement).getPropertyValue('--disp').trim() || "'Pixelify Sans', monospace"; } catch { return "'Pixelify Sans', monospace"; } };
const rgb = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const css = ([r, g, b]) => `rgb(${clamp(Math.round(r), 0, 255)},${clamp(Math.round(g), 0, 255)},${clamp(Math.round(b), 0, 255)})`;
const shade = (hex, k) => { const c = rgb(hex); return css(k <= 1 ? c.map((v) => v * k) : c.map((v) => v + (255 - v) * (k - 1))); };
const lin = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);

// ---------------------------------------------------------------- pixel sprites (string art → crisp data URLs)
const SPR = {
  lock: ['..XXXXX..', '.XX...XX.', '.X.....X.', '.X.....X.', 'XXXXXXXXX', 'XgggggggX', 'XgggXgggX', 'XgggXgggX', 'XgggggggX', 'XXXXXXXXX'],
  check: ['.......XX', '......XX.', 'XX...XX..', '.XX.XX...', '..XXX....', '...X.....'],
  cross: ['XX...XX', '.XX.XX.', '..XXX..', '.XX.XX.', 'XX...XX'],
  plus: ['..X..', '..X..', 'XXXXX', '..X..', '..X..'],
  arrow: ['X...', 'XX..', 'XXX.', 'XX..', 'X...'],
  star: ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
};
const SPR_PAL = { g: '#9a94a8', w: '#ffffff' };
const _spr = new Map();
function sprite(name, ink = '#000') {
  const k = name + ink; if (_spr.has(k)) return _spr.get(k);
  const rows = SPR[name], c = cv(rows[0].length, rows.length), g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '.') return; g.fillStyle = ch === 'X' ? ink : SPR_PAL[ch] || ink; g.fillRect(x, y, 1, 1); }));
  const u = c.toDataURL(); _spr.set(k, u); return u;
}
function outline1(c, ink = [0, 0, 0]) { // 1px hard outline around opaque pixels (pixel-art sel-out)
  const g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height, id = g.getImageData(0, 0, W, H), d = id.data, on = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) on[k] = d[k * 4 + 3] > 110 ? 1 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (on[k]) { d[k * 4 + 3] = 255; continue; } let n = 0; for (let dy = -1; dy <= 1 && !n; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && on[Y * W + X]) { n = 1; break; } } if (n) { d[k * 4] = ink[0]; d[k * 4 + 1] = ink[1]; d[k * 4 + 2] = ink[2]; d[k * 4 + 3] = 255; } else d[k * 4 + 3] = 0; }
  g.putImageData(id, 0, 0); return c;
}
let _spliceC = null;
function spliceSprite(k = 1) {
  if (k > 1) { const key = '#splice' + k; if (_spr.has(key)) return _spr.get(key); spliceSprite(); const c = cv(22 * k, 24 * k), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(_spliceC, 0, 0, 22 * k, 24 * k); const u = c.toDataURL(); _spr.set(key, u); return u; } // a pixel double helix (pink/cyan strands, A-T/G-C rungs) for the SPLICE tile
  if (_spr.has('#splice')) return _spr.get('#splice');
  const W = 22, H = 24, c = cv(W, H), g = c.getContext('2d');
  for (let y = 1; y < H - 1; y++) {
    const ph = ((y - 1) / (H - 3)) * TAU * 1.2, s = Math.sin(ph), xa = Math.round(10 + s * 7), xb = Math.round(10 - s * 7), frontA = Math.cos(ph) > 0;
    if (y % 3 === 0 && Math.abs(xa - xb) > 3) { const l = Math.min(xa, xb) + 2, m = Math.round((xa + xb) / 2) + 1; g.fillStyle = BASES[(y / 3) % 4 | 0]; g.fillRect(l, y, m - l, 1); g.fillStyle = BASES[((y / 3) % 4 | 0) ^ 1]; g.fillRect(m, y, Math.max(xa, xb) - m, 1); }
    const draw = (x, col) => { g.fillStyle = col; g.fillRect(x, y, 2, 1); };
    if (frontA) { draw(xb, '#41c8ff'); draw(xa, '#ff5a8a'); } else { draw(xa, '#ff5a8a'); draw(xb, '#41c8ff'); }
  }
  _spliceC = outline1(c); const u = _spliceC.toDataURL(); _spr.set('#splice', u); return u;
}

// ---------------------------------------------------------------- icons (icons3d → native 40px pixel sprites)
const hasIcon = (n) => !!(n && ICONS[n]);
const _icn = new Map(), _url = new Map(), _tex = new Map();
const _bb = new Map();
function iconBox(name) { // tight square crop around the sprite's opaque pixels (union of a few frames), so icons fill their tiles
  if (_bb.has(name)) return _bb.get(name);
  const c = cv(ICON_PX, ICON_PX), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = false; let x0 = ICON_PX, y0 = ICON_PX, x1 = -1, y1 = -1;
  for (const f of [0, 2, 4, 6]) { g.clearRect(0, 0, ICON_PX, ICON_PX); g.drawImage(getIcon(name, f), 0, 0, ICON_PX, ICON_PX); const d = g.getImageData(0, 0, ICON_PX, ICON_PX).data;
    for (let y = 0; y < ICON_PX; y++) for (let x = 0; x < ICON_PX; x++) if (d[(y * ICON_PX + x) * 4 + 3] > 110) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  let box = { x: 0, y: 0, s: ICON_PX };
  if (x1 >= 0) { const s = clamp(Math.max(x1 - x0 + 1, y1 - y0 + 1) + 2, 12, ICON_PX); box = { s, x: clamp(Math.round((x0 + x1 + 1) / 2 - s / 2), 0, ICON_PX - s), y: clamp(Math.round((y0 + y1 + 1) / 2 - s / 2), 0, ICON_PX - s) }; }
  _bb.set(name, box); return box;
}
function iconPx(name, px = ICON_PX, frame = 0) {
  const key = `${name}|${px}|${frame}`; if (_icn.has(key)) return _icn.get(key);
  let out = null;
  if (hasIcon(name)) {
    const a = cv(ICON_PX, ICON_PX), ag = a.getContext('2d'); ag.imageSmoothingEnabled = false; ag.drawImage(getIcon(name, frame), 0, 0, ICON_PX, ICON_PX);
    const b = iconBox(name); out = cv(px, px); const g = out.getContext('2d', { willReadFrequently: true });
    if (px >= b.s) { g.imageSmoothingEnabled = false; g.drawImage(a, b.x, b.y, b.s, b.s, 0, 0, px, px); }
    else { g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(a, b.x, b.y, b.s, b.s, 0, 0, px, px); const id = g.getImageData(0, 0, px, px), d = id.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 110 ? 255 : 0; g.putImageData(id, 0, 0); }
  }
  _icn.set(key, out); return out;
}
function iconURL(name, px = ICON_PX, frame = 0) {
  const k = `${name}|${px}|${frame}`; if (_url.has(k)) return _url.get(k);
  const c = iconPx(name, px, frame), u = c ? c.toDataURL() : sprite('star', '#c8c0d8'); _url.set(k, u); return u;
}
let _white = null;
function iconTex(name) {
  if (_tex.has(name)) return _tex.get(name);
  const c = iconPx(name, ICON_PX); let t = null;
  if (c) { t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestMipmapNearestFilter; }
  else { if (!_white) { _white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); _white.needsUpdate = true; } t = _white; }
  _tex.set(name, t); return t;
}
function nodeIcon(pk, n) { for (const c of [NODE_ICON[n.id], n.icon, PARTS[pk]?.icon, 'part_nucleus']) if (hasIcon(c)) return c; return null; }

// ---------------------------------------------------------------- pixel text (hud3d Label pattern: low-res raster, binary alpha, 1px black outline)
const _mc = cv(8, 8).getContext('2d');
function pixLabel(lines) { // lines: { t, s (px), c, w } text  |  { pips, on, c } segmented pips
  const fam = FONT(), L = []; let W = 0, H = 0;
  for (const l of lines) {
    if (l.pips) { const w = l.pips * 4 - 1; L.push({ ...l, w, h: 3 }); W = Math.max(W, w); H += 5; continue; }
    _mc.font = `${l.w || 600} ${l.s}px ${fam}`; const w = Math.ceil(_mc.measureText(l.t).width); L.push({ ...l, w, h: l.s }); W = Math.max(W, w); H += l.s + 1;
  }
  const c = cv(W + 4, H + 3), g = c.getContext('2d', { willReadFrequently: true }); let y = 2;
  for (const l of L) {
    const x = Math.round((c.width - l.w) / 2);
    if (l.pips) { for (let i = 0; i < l.pips; i++) { g.fillStyle = i < l.on ? l.c : '#4a4458'; g.fillRect(x + i * 4, y, 3, 3); } y += 5; continue; }
    g.font = `${l.w || 600} ${l.s}px ${fam}`; g.textBaseline = 'middle'; g.fillStyle = l.c || '#fff'; g.fillText(l.t, x, y + Math.round(l.s / 2)); y += l.s + 1;
  }
  return outline1(c);
}
const LGEO = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
class PixLabel { // a pixel-perfect label in the buffer-space overlay scene
  constructor(scene) { this.m = new THREE.Mesh(LGEO, new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); this.m.visible = false; this.m.frustumCulled = false; scene.add(this.m); this.key = null; this.w = this.h = 0; this.ox = this.oy = 0; }
  set(key, draw) {
    if (key === this.key) return this; this.key = key; const c = draw(); this.tex?.dispose();
    const t = (this.tex = new THREE.CanvasTexture(c)); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    this.m.material.map = t; this.m.material.needsUpdate = true; this.w = c.width; this.h = c.height; this.m.scale.set(this.w, this.h, 1); return this;
  }
  at(x, y, op = 1) { this.m.position.set(Math.round(x), Math.round(y), 0); this.m.material.opacity = op >= 0.66 ? 1 : op >= 0.33 ? 0.5 : 0; this.m.visible = op >= 0.33 && this.key != null; }
  hide() { this.m.visible = false; }
  dispose() { this.tex?.dispose(); this.m.parent?.remove(this.m); this.m.material.dispose(); }
}

// ---------------------------------------------------------------- shaders
const EDGE_VS = /* glsl */`varying vec2 vUv; varying vec3 vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = mv.xyz; gl_Position = projectionMatrix * mv; }`;
const EDGE_FS = /* glsl */`
uniform vec3 uCol, uDim; uniform float uOwn, uAvail, uFill, uDraw, uTime, uLen, uHi;
varying vec2 vUv; varying vec3 vV;
void main(){
  if (vUv.x > uDraw) discard;
  vec3 n = normalize(cross(dFdx(vV), dFdy(vV)));
  float lam = max(dot(n, normalize(vec3(-0.35, 0.55, 0.76))), 0.0);
  float shade = 0.55 + 0.45 * floor(lam * 2.0 + 0.5) / 2.0;
  float s = vUv.x * uLen;
  float lit = max(uOwn, step(s, uFill * uLen));
  vec3 col = mix(mix(uDim, uCol * 0.38, uAvail), uCol * 1.15, lit) * shade;
  float dash = step(fract(s * 0.85 - uTime * 0.75), 0.26) * uOwn;
  col = mix(col, uCol * 2.6 + 0.3, dash);
  float head = step(abs(s - uFill * uLen), 0.24) * step(0.001, uFill) * (1.0 - uOwn);
  col = mix(col, vec3(3.2), head);
  col *= 1.0 + uHi * 0.8;
  gl_FragColor = vec4(col, 1.0);
}`;
const ICON_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const ICON_FS = /* glsl */`
uniform sampler2D map; uniform float uLock, uB; varying vec2 vUv;
void main(){
  vec2 p = abs(vUv - 0.5); if (p.x + p.y > 0.7) discard;               // octagon mask (matches the spool)
  vec4 c = texture2D(map, vUv); if (c.a < 0.5) discard;
  float l = dot(c.rgb, vec3(0.3, 0.55, 0.15));
  gl_FragColor = vec4(mix(c.rgb, vec3(l * 0.4 + 0.012), uLock) * uB, 1.0);
}`;
const BACK_VS = /* glsl */`varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const BACK_FS = /* glsl */`
uniform vec3 uCol, uLine; uniform float uR[6]; uniform float uTime, uOp; varying vec2 vP;
void main(){
  float r = length(vP), a = atan(vP.y, vP.x); vec3 col = uCol;
  for (int i = 0; i < 6; i++) {                                            // dotted tier guide rings
    float R = uR[i]; if (R <= 0.0) continue;
    float on = step(abs(r - R), 0.045) * step(fract(a * R * 0.7 / 6.2831853 * 6.0 - uTime * 0.04 * float(i + 1)), 0.4);
    col = mix(col, uLine, on * 0.55);
  }
  gl_FragColor = vec4(col, uOp);
}`;
const PFX_VS = /* glsl */`attribute float aSize; attribute float aAlpha; attribute vec3 aCol; uniform float uScale; varying vec3 vC; varying float vA;
void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aAlpha > 0.0 ? max(1.0, floor(aSize * uScale / -mv.z + 0.5)) : 0.0; vC = aCol; vA = aAlpha; }`;
const PFX_FS = /* glsl */`varying vec3 vC; varying float vA; void main(){ if (vA < 0.02) discard; gl_FragColor = vec4(vC, vA); }`;

// ---------------------------------------------------------------- shared geometry + materials
let _step3 = null;
function step3() { if (!_step3) { _step3 = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat); _step3.magFilter = _step3.minFilter = THREE.NearestFilter; _step3.needsUpdate = true; } return _step3; }
function toon(color, { emissive = 0x000000, ei = 1, map = null } = {}) { const m = new THREE.MeshToonMaterial({ color, gradientMap: step3(), emissive, emissiveIntensity: ei, map }); m.flatShading = true; return m; }
function ringGeo(r0, r1, segs, rot) { return new THREE.RingGeometry(r0, r1, segs, 1, rot); }
function dashRing(R, w, n) { // n dashes along an octagon (flat top), as one geometry
  const pos = [], idx = [], corner = (k, r) => { const a = Math.PI / 8 + (k * Math.PI) / 4; return [Math.cos(a) * r, Math.sin(a) * r]; };
  const at = (s, r) => { const e = Math.floor(s * 8) % 8, f = s * 8 - Math.floor(s * 8), A = corner(e, r), B = corner(e + 1, r); return [lerp(A[0], B[0], f), lerp(A[1], B[1], f)]; };
  for (let i = 0; i < n; i++) { const s0 = i / n, s1 = (i + 0.55) / n, b = pos.length / 3; for (const [s, r] of [[s0, R - w / 2], [s0, R + w / 2], [s1, R + w / 2], [s1, R - w / 2]]) { const p = at(s, r); pos.push(p[0], p[1], 0); } idx.push(b, b + 1, b + 2, b, b + 2, b + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
}
const G = {};
function geos() {
  if (G.ok) return G; G.ok = true;
  const oct = (r, h) => new THREE.CylinderGeometry(r, r, h, 8, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 8);
  G.core = oct(0.38, 0.3); G.flange = oct(NODE_R, 0.07); G.plate = oct(NODE_R + 0.08, 0.04);
  const pts = []; for (let i = 0; i <= 60; i++) { const u = i / 60, a = u * 1.7 * TAU + 0.5; pts.push(V3(Math.cos(a) * 0.5, Math.sin(a) * 0.5, lerp(-0.13, 0.13, u))); }
  G.wrap = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.055, 4, false);
  G.icon = new THREE.PlaneGeometry(0.64, 0.64);
  G.oct = ringGeo(0.6, 0.68, 8, Math.PI / 8); G.sq = ringGeo(0.74, 0.8, 4, Math.PI / 4); G.sel = dashRing(0.86, 0.08, 24);
  G.bead = new THREE.OctahedronGeometry(1, 0); G.box = new THREE.BoxGeometry(1, 1, 1);
  G.arm = new THREE.CylinderGeometry(0.15, 0.2, 0.92, 4, 1).rotateY(Math.PI / 4).translate(0, 0.52, 0);
  G.cen = new THREE.OctahedronGeometry(0.19, 0);
  G.plasmid = new THREE.TorusGeometry(0.3, 0.06, 4, 8).rotateZ(Math.PI / 8); G.picon = new THREE.PlaneGeometry(0.4, 0.4);
  G.shock = ringGeo(0.92, 1, 4, Math.PI / 4);
  return G;
}
function bandTex(hex) { // Giemsa-style chromosome banding, nearest-filtered
  const pat = 'LLDLWLDDLLWLDLLDLWLL', c = cv(4, pat.length), g = c.getContext('2d');
  [...pat].forEach((ch, y) => { g.fillStyle = ch === 'L' ? hex : ch === 'D' ? shade(hex, 0.45) : shade(hex, 1.55); g.fillRect(0, y, 4, 1); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t;
}
function edgeMat(hex, len) {
  return new THREE.ShaderMaterial({ vertexShader: EDGE_VS, fragmentShader: EDGE_FS, uniforms: { uCol: { value: lin(hex) }, uDim: { value: lin('#2a2438') }, uOwn: { value: 0 }, uAvail: { value: 0 }, uFill: { value: 0 }, uDraw: { value: 1 }, uTime: { value: 0 }, uLen: { value: len }, uHi: { value: 0 } } });
}

// ---------------------------------------------------------------- dither fade: 8px Bayer iris (edges close first, centre opens first)
const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
class Fader {
  constructor(parent) { this.c = cv(1, 1); this.c.className = 'gn-fade'; parent.appendChild(this.c); this.g = this.c.getContext('2d'); this.key = ''; this.v = 0; this.cell = 8; }
  set(v, fx = innerWidth / 2, fy = innerHeight / 2) {
    v = clamp(v); this.v = v; const cs = this.cell, W = Math.ceil(innerWidth / cs), H = Math.ceil(innerHeight / cs);
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; this.img = null; this.key = ''; }
    const q = Math.round(v * 48) / 48, key = `${q}:${Math.round(fx / cs)}:${Math.round(fy / cs)}`; if (key === this.key) return; this.key = key;
    this.c.style.visibility = q <= 0 ? 'hidden' : 'visible'; if (q <= 0) return;
    const img = (this.img ||= this.g.createImageData(W, H)), d = img.data, cx = fx / cs, cy = fy / cs, md = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)), s = 0.6;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dn = Math.hypot(x - cx, y - cy) / md, val = q * (1 + s) - s * (1 - dn), b = (BAYER[(x & 7) + (y & 7) * 8] + 0.5) / 64, i = (x + y * W) * 4; d[i] = 6; d[i + 1] = 3; d[i + 2] = 12; d[i + 3] = val > b ? 255 : 0; }
    this.g.putImageData(img, 0, 0);
  }
}

// ---------------------------------------------------------------- square pixel particles
class PixFx {
  constructor(parent, n = 720) {
    this.n = n; this.i = 0; const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 3); this.size = new Float32Array(n); this.alpha = new Float32Array(n);
    this.v = new Float32Array(n * 3); this.life = new Float32Array(n); this.max = new Float32Array(n); this.s0 = new Float32Array(n); this.drag = new Float32Array(n); this.grav = new Float32Array(n);
    const A = (a, k) => new THREE.BufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', A(this.pos, 3)); g.setAttribute('aCol', A(this.col, 3)); g.setAttribute('aSize', A(this.size, 1)); g.setAttribute('aAlpha', A(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({ uniforms: { uScale: { value: 300 } }, vertexShader: PFX_VS, fragmentShader: PFX_FS, transparent: true, depthWrite: false });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 6; parent.add(this.pts); this.live = 0;
  }
  burst(p, count, cols, { speed = 5, life = 0.8, size = 0.16, drag = 3, grav = -2, z = 0.35, ring = 0 } = {}) {
    for (let k = 0; k < count; k++) {
      const i = this.i++ % this.n, a = rand(0, TAU), sp = speed * (ring ? rand(0.85, 1.1) : rand(0.25, 1)), c = new THREE.Color(cols[(Math.random() * cols.length) | 0]).multiplyScalar(rand(1.1, 2.4));
      this.pos.set([p.x + rand(-0.06, 0.06), p.y + rand(-0.06, 0.06), p.z + z], i * 3); this.v.set([Math.cos(a) * sp, Math.sin(a) * sp, rand(-0.5, 1.5)], i * 3);
      this.col.set([c.r, c.g, c.b], i * 3); this.life[i] = this.max[i] = life * rand(0.55, 1.15); this.s0[i] = size * rand(0.6, 1.4); this.drag[i] = drag; this.grav[i] = grav;
    }
    this.live = Math.max(this.live, this.n);
  }
  update(dt) {
    if (!this.live) return; let any = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.alpha[i] = 0; continue; } any = 1; this.life[i] -= dt; const k = Math.max(0, this.life[i] / this.max[i]), f = Math.exp(-this.drag[i] * dt);
      this.v[i * 3] *= f; this.v[i * 3 + 1] = this.v[i * 3 + 1] * f + this.grav[i] * dt; this.v[i * 3 + 2] *= f;
      for (let j = 0; j < 3; j++) this.pos[i * 3 + j] += this.v[i * 3 + j] * dt;
      this.size[i] = this.s0[i] * Math.ceil(k * 3) / 3; this.alpha[i] = k > 0 ? 1 : 0;
    }
    const at = this.pts.geometry.attributes; at.position.needsUpdate = at.aSize.needsUpdate = at.aAlpha.needsUpdate = at.aCol.needsUpdate = true; if (!any) this.live = 0;
  }
}

// ---------------------------------------------------------------- the screen
const _v = new THREE.Vector3();
export class GenomeScreen {
  constructor(ui) { this.ui = ui; this.phase = null; this.built = false; this.t = 0; this.sel = null; this.sig = ''; this.hinted = false; this.view = { x: 0, y: 0, d: 30, tx: 0, ty: 0, td: 30, yaw: 0, pitch: 0 }; }
  get el() { return this.phase ? this.dom : null; }
  toggle() { if (this.phase) this.close(); else this.open(); }
  open(tab) {
    const g = this.ui.game; if (this.phase || !g || g.cutscene || this.ui.open || g.player?.dead) return;
    try { if (!this.built) this.build(); this.ensureTree(); } catch (e) { console.error('genome build failed', e); return; }
    if (tab && PARTS[tab]) this.sel = { kind: 'hub', pk: tab };
    g.paused = true; engine.timeScale = 0; g.hud?.show?.(false); sfx('ui_open');
    this.prevPortrait = engine.portrait; this.prevOverride = engine.rig.override; engine.portrait = { render: (r) => this.render(r) };
    this.buildDom(); this.selDirty = true; this.dirty = false; this.skip = 2; this.userView = false; this.press = null; this.dd = null; this.hover = null;
    this.off = engine.on((dt, raw) => this.tick(raw));
    const dirty = () => (this.dirty = true); this.unsub = ['stats', 'equip', 'node', 'mutation'].map((e) => bus.on(e, dirty));
    this.onResize = () => this.resize(); addEventListener('resize', this.onResize); this.resize(); this.refresh();
    // dive: the game camera rushes at PHAGOO while an 8px dither iris closes on him
    const P = g.player, R = engine.rig; this.phase = 'dive'; this.pt = 0;
    this.cam0 = { p: engine.camera.position.clone(), l: V3(R.x, R.y, 0) }; this.focus = P && Number.isFinite(P.x) ? V3(P.x, P.y, 0) : this.cam0.l.clone();
    this.fpx = this.toCss(this.focus, engine.camera);
  }
  close() {
    if (!this.phase) return;
    if (this.phase === 'dive') { sfx('ui_close'); return this.finish(); }
    if (this.phase === 'out') return; // already fading; tick() finishes it
    if (this.phase === 'tree') { this.phase = 'out'; this.pt = 0; this.f0 = this.fader.v; sfx('ui_close'); this.endDrag(true); this.dom.classList.remove('in'); this.dom.classList.add('out'); this.hideTip(); return; }
    this.finish();
  }
  finish() {
    if (!this.phase) return; const g = this.ui.game; this.phase = null;
    this.off?.(); this.unsub?.forEach((f) => f()); this.unsub = null; removeEventListener('resize', this.onResize); this.endDrag(true);
    this.unpixelate(); engine.rig.override = this.prevOverride || null; engine.portrait = this.prevPortrait || null; engine.skipMain = false; engine.timeScale = 1;
    if (g) { g.paused = false; g.hud?.show?.(true); }
    this.ui.cursor?.classList.remove('gn-hot', 'gn-grab');
    for (const l of [this.hovLab, this.coreLab, ...(this.hubs || []).map((h) => h.lab)]) l?.hide();
    // hand the black frame to a short dither-out over the game, then drop the DOM
    const dom = this.dom, f = this.fader; this.dom = null; if (!dom) return; dom.classList.add('gone');
    let k = f?.v ?? 0, cx = innerWidth / 2, cy = innerHeight / 2; try { const P = g?.player; if (P && Number.isFinite(P.x)) ({ x: cx, y: cy } = this.toCss(V3(P.x, P.y, 0), engine.camera)); } catch {}
    const off = engine.on((dt, raw) => { k -= (raw || 1 / 60) / 0.3; f?.set(Math.max(0, k), cx, cy); if (k <= 0) { off(); dom.remove(); } });
  }
  enterTree() {
    this.phase = 'tree'; this.pt = 0; this.it = 0; engine.skipMain = true; this.resize(); this.dom.classList.add('in'); this.introCam = true; this.introD = 5.2;
    const v = this.view; v.x = v.y = v.tx = v.ty = 0; v.d = this.introD; v.td = this.fitD; this.measure(); sfx('sparkle', { vol: 0.5 });
    for (const nd of this.nodes.values()) nd.pop.scale.setScalar(0.001); for (const h of this.hubs) h.pop.scale.setScalar(0.001);
  }

  // ================================================================ build (once)
  build() {
    geos(); const sc = (this.scene = new THREE.Scene()); sc.background = new THREE.Color(BG);
    this.cam = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.5, 420);
    sc.add(new THREE.HemisphereLight(0xe0d4ff, 0x2a1640, 1.7));
    const key = new THREE.DirectionalLight(0xfff2ea, 2.2); key.position.set(-5, 7, 10); sc.add(key);
    const rim = new THREE.DirectionalLight(0x6ae8ff, 1.1); rim.position.set(6, -5, 2); sc.add(rim);
    this.buildBackdrop(); this.buildCore();
    this.fx = new PixFx(sc); this.shocks = [];
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(G.shock, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide })); m.visible = false; m.renderOrder = 7; sc.add(m); this.shocks.push({ m, t: 1, life: 0.5, s0: 0.5, s1: 3 }); }
    this.selRing = new THREE.Mesh(G.sel, new THREE.MeshBasicMaterial({ color: lin('#ffffff', 2.2), side: THREE.DoubleSide })); this.selRing.visible = false; this.selRing.renderOrder = 4; sc.add(this.selRing);
    this.plasmids = new Map(); this.plasmidGroup = new THREE.Group(); sc.add(this.plasmidGroup);
    // buffer-space overlay for pixel labels (drawn after the post chain, so text stays pure black/white)
    this.lscene = new THREE.Scene(); this.lcam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
    this.coreLab = new PixLabel(this.lscene); this.hovLab = new PixLabel(this.lscene); this.hovLab.m.renderOrder = 10;
    const c = (this.composer = new EffectComposer(engine.renderer, { multisampling: 0, frameBufferType: THREE.HalfFloatType }));
    c.addPass(new RenderPass(sc, this.cam));
    c.addPass(new EffectPass(this.cam, new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.72, luminanceSmoothing: 0.08, mipmapBlur: true, radius: 0.45 }), new ToneMappingEffect({ mode: ToneMappingMode.AGX ?? ToneMappingMode.ACES_FILMIC })));
    // the game's pixel pass (dither palette + sel-out) as the last pass, so the genome reads like the rest of the game
    const PE = engine.paint?.constructor; this.paintFx = null;
    if (PE && PE !== Object) { try { this.paintFx = new PE(); c.addPass(new EffectPass(this.cam, this.paintFx)); } catch (e) { console.warn('genome pixel pass', e); this.paintFx = null; } }
    try { document.fonts?.load?.(`600 10px ${FONT()}`).then(() => this.relabel(), () => {}); document.fonts?.ready?.then(() => this.relabel()); } catch {}
    this.built = true;
  }
  relabel() { for (const l of [this.coreLab, this.hovLab, ...(this.hubs || []).map((h) => h.lab)]) if (l) l.key = null; this.labDirty = true; }
  buildBackdrop() {
    const sc = this.scene, R = (a, b) => rand(a, b);
    // parallax nucleoplasm specks: square pixel points in three depth layers
    this.layers = [];
    for (const [z, n, spread, size, cols, sp] of [[-46, 520, 95, 0.42, ['#2c2350', '#3a2a66', '#24304f'], 0.25], [-22, 300, 55, 0.26, ['#4a3a86', '#3a5a8a', '#5a3a7a'], 0.5], [-7, 140, 34, 0.15, ['#8a7acc', '#5ac8d0', '#c87aa8'], 0.9]]) {
      const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { pos.set([R(-spread, spread), R(-spread * 0.7, spread * 0.7), z + R(-3, 3)], i * 3); const c = new THREE.Color(cols[i % cols.length]).multiplyScalar(R(0.6, 1.2)); col.set([c.r, c.g, c.b], i * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const p = new THREE.Points(g, new THREE.PointsMaterial({ size, sizeAttenuation: true, vertexColors: true })); p.frustumCulled = false; sc.add(p); this.layers.push({ p, sp, ph: R(0, 9) });
    }
    // floating chromatin "territories": a few huge dim low-poly blobs far behind
    for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R(5, 9), 0), new THREE.MeshBasicMaterial({ color: new THREE.Color('#140b26').multiplyScalar(R(0.7, 1.1)) })); const a = (i / 7) * TAU + R(-0.3, 0.3), r = R(22, 34); m.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.7, R(-60, -40)); m.rotation.set(R(0, 3), R(0, 3), 0); sc.add(m); this.layers.push({ blob: m, sp: R(0.02, 0.05) }); }
  }
  buildCore() {
    const g = (this.core = new THREE.Group()); this.scene.add(g); const H = 2.6, R = 0.48, turns = 2, N = 64;
    const A = [], B = []; for (let i = 0; i <= N; i++) { const t = i / N, a = t * turns * TAU, y = (t - 0.5) * H; A.push(V3(Math.cos(a) * R, y, Math.sin(a) * R)); B.push(V3(Math.cos(a + Math.PI) * R, y, Math.sin(a + Math.PI) * R)); }
    const helix = (this.helix = new THREE.Group()); g.add(helix);
    helix.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(A), 72, 0.085, 6), toon('#ff8fc0', { emissive: lin('#ff5a8a'), ei: 0.35 })));
    helix.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(B), 72, 0.085, 6), toon('#9fd8ff', { emissive: lin('#41a8ff'), ei: 0.35 })));
    const RN = 22, rungs = new THREE.InstancedMesh(G.box, toon(0xffffff, { emissive: lin('#ffffff'), ei: 0.18 }), RN * 2), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = V3(0, 1, 0);
    for (let k = 0; k < RN; k++) {
      const t = (k + 0.5) / RN, a = t * turns * TAU, y = (t - 0.5) * H, pa = V3(Math.cos(a) * R, y, Math.sin(a) * R), pb = V3(-pa.x, y, -pa.z), mid = pa.clone().add(pb).multiplyScalar(0.5), dir = pb.clone().sub(pa).normalize(), len = pa.distanceTo(pb) / 2, b = (k * 7 + 3) % 4;
      q.setFromUnitVectors(up, dir);
      M.compose(pa.clone().lerp(mid, 0.5), q, V3(0.07, len, 0.07)); rungs.setMatrixAt(k * 2, M); rungs.setColorAt(k * 2, new THREE.Color(BASES[b]));
      M.compose(mid.clone().lerp(pb, 0.5), q, V3(0.07, len, 0.07)); rungs.setMatrixAt(k * 2 + 1, M); rungs.setColorAt(k * 2 + 1, new THREE.Color(BASES[b ^ 1]));
    }
    helix.add(rungs);
    this.nucleolus = new THREE.Mesh(new THREE.IcosahedronGeometry(0.78, 1), toon('#a77bff', { emissive: lin('#7a4ae0'), ei: 0.7 })); this.nucleolus.position.set(0, 0.05, -0.55); g.add(this.nucleolus);
    const fib = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 0), toon('#ffe14a', { emissive: lin('#ffb020'), ei: 0.9 })); fib.position.set(0.3, 0.25, -0.15); this.nucleolus.add(fib); this.fib = fib;
  }

  // ================================================================ layout + tree
  signature() { return Object.entries(PARTS).map(([k, p]) => k + ':' + (p.nodes || []).map((n) => n.id + '<' + (n.req || []).join(',')).join(';')).join('|'); }
  ensureTree() { const s = this.signature(); if (s === this.sig && this.tree) return; this.sig = s; this.disposeTree(); this.layout(); this.buildTree(); }
  layout() {
    const keys = Object.keys(PARTS), all = {};
    for (const pk of keys) for (const n of PARTS[pk].nodes || []) all[n.id] = { pk, n };
    const tier = {}, tierOf = (id, seen = new Set()) => { if (tier[id] != null) return tier[id]; if (seen.has(id)) return 0; seen.add(id); const reqs = (all[id]?.n.req || []).filter((r) => all[r] && r !== id); return (tier[id] = reqs.length ? 1 + Math.max(...reqs.map((r) => tierOf(r, seen))) : 0); };
    Object.keys(all).forEach((id) => tierOf(id));
    // sectors are weighted by each chromosome's widest tier, so busy parts get more of the circle
    const info = keys.map((pk) => { const by = []; for (const n of PARTS[pk].nodes || []) (by[tier[n.id]] ||= []).push(n); return { pk, by, w: Math.max(1, ...by.map((l) => l?.length || 0)) }; });
    const wt = (x) => Math.max(1.5, x.w) + 0.75, wsum = info.reduce((s, x) => s + wt(x), 0) || 1; info.forEach((x) => (x.span = (wt(x) / wsum) * TAU));
    let r0 = ROOT_R; for (const x of info) x.by.forEach((l, t) => { if (l) r0 = Math.max(r0, ((l.length - 1) * MIN_ARC + 1.25) / x.span - t * TIER_R); });
    const hubR = Math.max(HUB_R, r0 - 1.6);
    this.parts = []; this.nodes = new Map(); let maxT = 0, edge = Math.PI / 2 + (info[0]?.span || 0) / 2;
    info.forEach(({ pk, by, span }, i) => {
      const P = PARTS[pk], th = edge - span / 2, col = PART_COL[pk] || PALETTE[i % PALETTE.length]; edge -= span;
      const part = { pk, i, P, th, span, col, hub: V3(Math.cos(th) * hubR, Math.sin(th) * hubR, 0), hubR, nodes: [] }; this.parts.push(part);
      const rel = {};
      by.forEach((list, t) => {
        if (!list) return; maxT = Math.max(maxT, t); const r = r0 + t * TIER_R, a = MIN_ARC / r, half = span / 2 - 0.6 / r;
        const want = list.map((n, j) => { if (!t) return (j - (list.length - 1) / 2) * a; const ps = (n.req || []).filter((x) => rel[x] != null); return ps.length ? ps.reduce((s, x) => s + rel[x], 0) / ps.length : 0; });
        const ord = list.map((n, j) => j).sort((x, y) => want[x] - want[y]), step = list.length > 1 ? Math.min(a, (2 * half) / (list.length - 1)) : a, out = [];
        ord.forEach((j, k) => { out[k] = k ? Math.max(want[j], out[k - 1] + step) : want[j]; });
        const mw = ord.reduce((s, j) => s + want[j], 0) / ord.length, mo = out.reduce((s, x) => s + x, 0) / out.length; let sh = mw - mo;
        sh = clamp(sh, -half - out[0], half - out[out.length - 1]); if (out[out.length - 1] - out[0] > 2 * half) sh = -(out[0] + out[out.length - 1]) / 2;
        ord.forEach((j, k) => { const n = list[j], ra = out[k] + sh; rel[n.id] = ra; const ang = th + ra; const nd = { id: n.id, pk, n, part, tier: t, r, th: ang, pos: V3(Math.cos(ang) * r, Math.sin(ang) * r, 0), icon: nodeIcon(pk, n) }; this.nodes.set(n.id, nd); part.nodes.push(nd); });
      });
      part.nodes.sort((a, b) => a.tier - b.tier || b.th - a.th);
    });
    this.r0 = r0; this.hubR = hubR; this.Rmax = r0 + maxT * TIER_R; this.Renv = this.Rmax + 1.3; this.Rdial = this.Renv + 1.05;
  }
  polarCurve(a, b, { swirl = 0.06, bulge = 0.22, n = 16 } = {}) { // organic spiral between two polar points
    const dth = angDiff(a.th, b.th), pts = [];
    for (let i = 0; i <= n; i++) { const t = i / n, e = t * t * (3 - 2 * t), r = lerp(a.r, b.r, t), th = a.th + dth * e + Math.sin(t * Math.PI) * swirl, z = Math.sin(t * Math.PI) * bulge; pts.push(V3(Math.cos(th) * r, Math.sin(th) * r, z)); }
    return new THREE.CatmullRomCurve3(pts);
  }
  buildTree() {
    const T = (this.tree = new THREE.Group()); this.scene.add(T); this.edges = []; this.hubs = []; const beads = [];
    const addEdge = (curve, { col, rad, from = null, to = null, part, kind, segs = 32, beadGap = 0.34, beadSize = 0.055, skip = NODE_R + 0.06, r0 }) => {
      const len = curve.getLength(), u = edgeMat(col, len), m = new THREE.Mesh(new THREE.TubeGeometry(curve, segs, rad, 5, false), u); m.frustumCulled = false; T.add(m);
      const e = { m, u: u.uniforms, from, to, part, kind, len, curve, b0: beads.length, nb: 0, fill: null, r0 }; this.edges.push(e);
      const cnt = Math.max(0, Math.floor((len - skip * 2) / beadGap)); for (let k = 0; k < cnt; k++) { const s = skip + (k + 0.5) * ((len - skip * 2) / cnt); beads.push({ e, u: s / len, p: curve.getPointAt(s / len), size: beadSize }); e.nb++; }
      return e;
    };
    for (const part of this.parts) {
      // chromatin fibre: core → chromosome (a coiled 30nm fibre with nucleosome beads)
      const pts = [], a0 = lerp(1.05, 1.5, Math.abs(Math.sin(part.th))), a1 = part.hubR - 0.62;
      for (let i = 0; i <= 40; i++) { const t = i / 40, r = lerp(a0, a1, t), th = part.th + Math.sin(t * Math.PI * 3) * 0.09 * (1 - t * 0.6) / Math.max(1, r * 0.5), z = Math.sin(t * Math.PI * 7) * 0.09 + 0.05; pts.push(V3(Math.cos(th) * r, Math.sin(th) * r, z)); }
      part.fiber = addEdge(new THREE.CatmullRomCurve3(pts), { col: part.col, rad: 0.085, part, kind: 'fiber', segs: 64, beadGap: 0.42, beadSize: 0.1, skip: 0.15, r0: 1.3 });
      // chromosome hub (X of four banded prisms + glowing centromere)
      const hub = { part, g: new THREE.Group(), pop: new THREE.Group(), pos: part.hub }; hub.g.position.copy(part.hub); hub.g.add(hub.pop); T.add(hub.g);
      hub.mat = toon(0xffffff, { map: bandTex(part.col), emissive: lin(part.col), ei: 0.1 }); hub.arms = [];
      for (const a of [0.4, -0.4, Math.PI - 0.4, Math.PI + 0.4]) { const m = new THREE.Mesh(G.arm, hub.mat); m.rotation.z = a; hub.pop.add(m); hub.arms.push(m); }
      hub.cenMat = toon('#ffffff', { emissive: lin(part.col), ei: 0.5 }); hub.cen = new THREE.Mesh(G.cen, hub.cenMat); hub.cen.position.z = 0.12; hub.pop.add(hub.cen);
      hub.pop.rotation.z = -0.25 + (part.i % 2) * 0.5; hub.size = 1.2; hub.hs = 1; hub.kick = 0; hub.lab = new PixLabel(this.lscene); hub.delay = 0.16 + part.i * 0.025; part.hubObj = hub; this.hubs.push(hub);
      // genes
      for (const nd of part.nodes) {
        const reqs = (nd.n.req || []).map((id) => this.nodes.get(id)).filter(Boolean);
        if (reqs.length) for (const rq of reqs) addEdge(this.polarCurve(rq, nd, { swirl: 0.035 }), { col: part.col, rad: 0.055, from: rq, to: nd, part, kind: 'req', r0: rq.r });
        else addEdge(this.polarCurve({ r: part.hubR + 0.45, th: part.th }, nd, { swirl: 0.05, bulge: 0.15 }), { col: part.col, rad: 0.065, from: null, to: nd, part, kind: 'root', skip: 0.4, r0: part.hubR });
        this.buildNode(nd, T);
      }
    }
    // beads on a string: one instanced draw for every edge
    const bm = (this.beads = new THREE.InstancedMesh(G.bead, toon(0xffffff), Math.max(1, beads.length))); bm.count = beads.length; this.beadList = beads; bm.frustumCulled = false;
    const M = new THREE.Matrix4(), q = new THREE.Quaternion(); beads.forEach((b, i) => { b.q = q.setFromEuler(new THREE.Euler(rand(0, 3), rand(0, 3), rand(0, 3))).clone(); M.compose(b.p, b.q, V3(b.size, b.size, b.size)); bm.setMatrixAt(i, M); bm.setColorAt(i, new THREE.Color(0x333333)); });
    T.add(bm); this.buildEnvelope(T);
    // nucleoplasm backdrop: catches depth so the pixel pass doesn't ink every thin strand, and carries dotted tier guides
    const rs = [this.hubR]; for (let t = 0; t <= 4; t++) { const r = this.r0 + t * TIER_R; if (r <= this.Rmax + 0.01) rs.push(r); } while (rs.length < 6) rs.push(0);
    this.back = new THREE.Mesh(new THREE.CircleGeometry(this.Renv + 0.4, 48), new THREE.ShaderMaterial({ vertexShader: BACK_VS, fragmentShader: BACK_FS, transparent: true, depthWrite: true, uniforms: { uCol: { value: lin('#120a22') }, uLine: { value: lin('#3a2c66') }, uR: { value: rs.slice(0, 6) }, uTime: { value: 0 }, uOp: { value: 0.62 } } }));
    this.back.position.z = -1.5; this.back.renderOrder = -1; T.add(this.back);
  }
  buildNode(nd, T) {
    const c = nd.part.col; nd.g = new THREE.Group(); nd.g.position.copy(nd.pos); nd.pop = new THREE.Group(); nd.g.add(nd.pop); T.add(nd.g);
    nd.mFl = toon('#2c2836'); nd.mCore = toon('#221f2a'); nd.mWrap = toon('#45405a');
    nd.pop.add(new THREE.Mesh(G.core, nd.mCore)); const f1 = new THREE.Mesh(G.flange, nd.mFl); f1.position.z = 0.15; const f2 = new THREE.Mesh(G.flange, nd.mFl); f2.position.z = -0.15; nd.pop.add(f1, f2);
    nd.wrap = new THREE.Group(); nd.wrap.add(new THREE.Mesh(G.wrap, nd.mWrap)); nd.pop.add(nd.wrap);
    nd.mIcon = new THREE.ShaderMaterial({ vertexShader: ICON_VS, fragmentShader: ICON_FS, uniforms: { map: { value: iconTex(nd.icon) }, uLock: { value: 1 }, uB: { value: 0.7 } } });
    const ic = new THREE.Mesh(G.icon, nd.mIcon); ic.position.z = 0.2; nd.pop.add(ic);
    nd.ring = new THREE.Mesh(G.oct, new THREE.MeshBasicMaterial({ color: lin('#ffffff', 0.9), side: THREE.DoubleSide })); nd.ring.position.z = 0.22; nd.pop.add(nd.ring);
    nd.pulse = new THREE.Mesh(G.sq, new THREE.MeshBasicMaterial({ color: lin('#ffffff', 1.4), transparent: true, depthWrite: false, side: THREE.DoubleSide })); nd.pulse.position.z = 0.22; nd.g.add(nd.pulse);
    nd.col = c; nd.state = null; nd.hs = 1; nd.kick = 0; nd.pending = 0; nd.spin = rand(0, TAU); nd.delay = 0.22 + ((nd.r - this.hubR) / Math.max(1, this.Rmax - this.hubR)) * 0.62 + rand(0, 0.06);
  }
  buildEnvelope(T) {
    const Re = this.Renv, env = (this.env = new THREE.Group()); T.add(env);
    env.add(new THREE.Mesh(new THREE.TorusGeometry(Re, 0.19, 4, 96), toon('#4a3a7a', { emissive: lin('#1c1238'), ei: 0.6 })));
    env.add(new THREE.Mesh(new THREE.TorusGeometry(Re + 0.64, 0.16, 4, 96), toon('#3a2c66', { emissive: lin('#140c28'), ei: 0.6 })));
    // ideogram on the lamina: one banded arc per chromosome, one block per gene (lit = expressed), plus a dial tick outside
    for (const part of this.parts) {
      const n = Math.max(1, part.nodes.length), gap = 0.045, a0 = part.th - part.span / 2 + 0.04, a1 = part.th + part.span / 2 - 0.04, seg = (a1 - a0 - gap * (n - 1)) / n; part.ideo = [];
      for (let j = 0; j < n; j++) { const s0 = a1 - (j + 1) * seg - j * gap, m = new THREE.Mesh(new THREE.RingGeometry(Re - 0.52, Re - 0.27, Math.max(2, Math.round((seg * Re) / 0.4)), 1, s0, seg), new THREE.MeshBasicMaterial({ color: lin(part.col, 0.2), side: THREE.DoubleSide })); m.position.z = 0.03; env.add(m); part.ideo.push(m); }
      const tk = new THREE.Mesh(G.box, new THREE.MeshBasicMaterial({ color: lin(part.col) })), r = Re + 0.64 + 0.4; tk.position.set(Math.cos(part.th) * r, Math.sin(part.th) * r, 0); tk.rotation.z = part.th; tk.scale.set(0.42, 0.11, 0.11); env.add(tk); part.tick = tk;
    }
    // 24 nuclear pore complexes: octagonal ring, 8 spokes, glowing transporter plug
    if (!G.spokes) { const parts = []; for (let s = 0; s < 8; s++) { const b = (s / 8) * TAU + Math.PI / 8, g = new THREE.BoxGeometry(0.13, 0.035, 0.05).toNonIndexed(); g.rotateZ(b); g.translate(Math.cos(b) * 0.19, Math.sin(b) * 0.19, 0); parts.push(g); } G.spokes = mergeGeometries(parts); G.pore = new THREE.TorusGeometry(0.3, 0.085, 4, 8).rotateZ(Math.PI / 8); G.plug = new THREE.OctahedronGeometry(0.11, 0); }
    const NP = 24; this.pores = []; const spokeM = toon('#8a7ad0', { emissive: lin('#46e0d0'), ei: 0.3 });
    for (let k = 0; k < NP; k++) {
      const a = (k / NP) * TAU + Math.PI / NP, r = Re + 0.32, g = new THREE.Group(); g.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.05); env.add(g);
      const ringM = toon('#7a6ac0', { emissive: lin('#46e0d0'), ei: 0.25 }), plugM = toon('#46e0d0', { emissive: lin('#46e0d0'), ei: 0.6 }), plug = new THREE.Mesh(G.plug, plugM); plug.position.z = 0.06;
      g.add(new THREE.Mesh(G.pore, ringM), new THREE.Mesh(G.spokes, spokeM), plug); this.pores.push({ g, ringM, plugM, a, delay: 0.45 + (k / NP) * 0.55 });
    }
  }
  disposeTree() {
    if (!this.tree) return; const keep = new Set(Object.values(G));
    this.tree.traverse((o) => { if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { if (x.map && x.map !== _white && ![..._tex.values()].includes(x.map)) x.map.dispose(); x.dispose(); }); });
    this.scene.remove(this.tree); this.tree = null; for (const h of this.hubs || []) h.lab.dispose(); this.hubs = []; this.edges = []; this.nodes = new Map();
  }
  syncPlasmids() {
    const ids = owned(), key = ids.join(','); if (key === this.plasmidKey) return; this.plasmidKey = key;
    for (const [id, p] of this.plasmids) if (!ids.includes(id)) { this.plasmidGroup.remove(p.g); p.ringM.dispose(); p.iconM.dispose(); this.plasmids.delete(id); }
    for (const id of ids) {
      if (this.plasmids.has(id)) continue; const d = MUTATIONS[id], col = d.merged ? TYPE_COL.merged : TYPE_COL[d.type] || '#ffffff';
      const g = new THREE.Group(), ringM = toon(col, { emissive: lin(col), ei: 0.4 }), ring = new THREE.Mesh(G.plasmid, ringM), iconM = new THREE.ShaderMaterial({ vertexShader: ICON_VS, fragmentShader: ICON_FS, uniforms: { map: { value: iconTex(d.icon) }, uLock: { value: 0 }, uB: { value: 1 } } });
      const ic = new THREE.Mesh(G.picon, iconM); ic.position.z = 0.05; g.add(ring, ic); this.plasmidGroup.add(g); this.plasmids.set(id, { id, g, ringM, iconM, col, hs: 1, pos: g.position });
    }
    [...this.plasmids.values()].forEach((p, i, arr) => { p.slot = i / arr.length; });
  }

  // ================================================================ state → visuals
  nodeState(nd) { const own = !!S.nodes?.[nd.id], reqOk = (nd.n.req || []).every((r) => S.nodes?.[r]), afford = canAfford(nd.n.cost || {}); return { own, reqOk, afford, avail: !own && reqOk }; }
  applyNode(nd, force) {
    const st = this.nodeState(nd), s = nd.pending ? 'avail' : st.own ? 'own' : st.avail ? 'avail' : 'lock'; nd.afford = st.afford; if (s === nd.state && !force) return; nd.state = s; const c = nd.col;
    if (s === 'own') { nd.mFl.color.set(c); nd.mFl.emissive.set(c).multiplyScalar(0.32); nd.mCore.color.set(c).multiplyScalar(0.55); nd.mCore.emissive.set(c).multiplyScalar(0.1); nd.mWrap.color.set(shade(c, 1.45)); nd.mWrap.emissive.set(c).multiplyScalar(0.3); nd.mIcon.uniforms.uLock.value = 0; nd.mIcon.uniforms.uB.value = 1.12; }
    else if (s === 'avail') { nd.mFl.color.set(c).multiplyScalar(0.22).addScalar(0.05); nd.mFl.emissive.set(c).multiplyScalar(0.05); nd.mCore.color.set('#34304a'); nd.mCore.emissive.set(0); nd.mWrap.color.set('#d8d2ea'); nd.mWrap.emissive.set('#6a6480').multiplyScalar(0.25); nd.mIcon.uniforms.uLock.value = 0.15; nd.mIcon.uniforms.uB.value = 0.92; }
    else { nd.mFl.color.set('#2c2836'); nd.mFl.emissive.set(0); nd.mCore.color.set('#1e1b26'); nd.mCore.emissive.set(0); nd.mWrap.color.set('#4a4460'); nd.mWrap.emissive.set(0); nd.mIcon.uniforms.uLock.value = 1; nd.mIcon.uniforms.uB.value = 0.75; }
    nd.ring.visible = s === 'avail'; nd.pulse.visible = s === 'avail';
  }
  refresh() {
    if (!this.tree) return; this.ensureTree();
    for (const nd of this.nodes.values()) this.applyNode(nd);
    for (const e of this.edges) {
      const toOwn = e.to ? !!S.nodes?.[e.to.id] && !e.to.pending : false, fromOwn = !e.from || !!S.nodes?.[e.from.id];
      if (e.kind === 'fiber') { const k = e.part.nodes.filter((n) => S.nodes?.[n.id]).length; e.state = k ? 'own' : 'avail'; }
      else e.state = toOwn ? 'own' : fromOwn ? 'avail' : 'lock';
      if (e.fill == null) { e.u.uOwn.value = e.state === 'own' ? 1 : 0; e.u.uFill.value = 0; } e.u.uAvail.value = e.state === 'lock' ? 0 : 1;
    }
    this.beadsDirty = true;
    for (const h of this.hubs) { const n = h.part.nodes.length, k = h.part.nodes.filter((x) => S.nodes?.[x.id]).length; h.k = k; h.n = n; h.part.nodes.forEach((nd, j) => { const m = h.part.ideo?.[j]; if (!m) return; const st = S.nodes?.[nd.id] && !nd.pending ? 2 : this.nodeState(nd).avail ? 1 : 0; m.material.color.set(h.part.col).multiplyScalar(st === 2 ? 1.25 : st === 1 ? 0.5 : 0.16); }); h.mat.emissiveIntensity = 0.06 + (n ? k / n : 0) * 0.55; h.cenMat.emissive.set(k >= n && n ? '#ffe14a' : h.part.col); h.cenMat.emissiveIntensity = k >= n && n ? 1.4 : 0.4 + (n ? k / n : 0) * 0.6; }
    this.syncPlasmids(); for (const p of this.plasmids.values()) { const eq = S.equipped?.[MUTATIONS[p.id].type]?.includes(p.id); p.eq = eq; p.ringM.emissiveIntensity = eq ? 0.9 : 0.12; p.ringM.color.set(eq ? p.col : shade(p.col, 0.45)); p.iconM.uniforms.uB.value = eq ? 1.05 : 0.7; }
    this.renderTop(); this.renderDock(); this.renderCard(); this.labDirty = true;
  }

  // ================================================================ DOM
  buildDom() {
    const dom = (this.dom = document.createElement('div')); dom.className = 'genome';
    dom.innerHTML = `<div class="gn-stage"></div>
      <div class="gn-title"><h1>GENOME</h1><p class="gn-sub"></p></div>
      <div class="gn-res"></div>
      <div class="gn-hint"><b>DRAG</b> PAN <i></i> <b>WHEEL</b> ZOOM <i></i> <b>CLICK</b> GENE</div>
      <aside class="gn-card"><button class="gn-x" data-act="clear" data-tip="Overview|Back to the whole genome"><img src="${sprite('cross')}" alt=""></button><div class="gn-cbody"></div></aside>
      <footer class="gn-dock"></footer>
      <div class="gn-tag"><kbd>TAB</kbd><span>CLOSE</span></div>
      <div class="gn-tip"></div><img class="gn-ghost" alt="">`;
    this.ui.layer.appendChild(dom); this.fader = new Fader(dom);
    const q = (s) => dom.querySelector(s); this.stage = q('.gn-stage'); this.card = q('.gn-card'); this.cbody = q('.gn-cbody'); this.dock = q('.gn-dock'); this.resEl = q('.gn-res'); this.subEl = q('.gn-sub'); this.hintEl = q('.gn-hint'); this.tipEl = q('.gn-tip'); this.ghost = q('.gn-ghost');
    if (this.hinted) this.hintEl.classList.add('gone');
    const st = this.stage;
    st.addEventListener('pointerdown', (e) => { if (e.button !== 0 || this.phase !== 'tree') return; try { st.setPointerCapture(e.pointerId); } catch {} this.press = { x: e.clientX, y: e.clientY, tx: this.view.tx, ty: this.view.ty, moved: false }; });
    st.addEventListener('pointermove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.onStage = true; const p = this.press; if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!p.moved && Math.hypot(dx, dy) > 5) { p.moved = true; this.ui.cursor?.classList.add('gn-grab'); this.interacted(); this.introCam = false; this.userView = true; }
      if (p.moved) { const w = this.wpp(this.view.td); this.view.tx = p.tx - dx * w; this.view.ty = p.ty + dy * w; this.clampPan(); } });
    const up = (e) => { const p = this.press; this.press = null; this.ui.cursor?.classList.remove('gn-grab'); if (p && !p.moved && e.type === 'pointerup') this.clickAt(e.clientX, e.clientY); };
    st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
    st.addEventListener('pointerleave', () => { this.onStage = false; });
    st.addEventListener('dblclick', (e) => { if (!this.pick(e.clientX, e.clientY)) this.resetView(); });
    st.addEventListener('wheel', (e) => { e.preventDefault(); if (this.phase !== 'tree') return; this.introCam = false; this.userView = true; this.interacted(); this.zoomAt(e.clientX, e.clientY, Math.sign(e.deltaY)); }, { passive: false });
    this.dock.addEventListener('wheel', (e) => { const ch = e.target.closest('.gn-chips'); if (ch && ch.scrollWidth > ch.clientWidth) { e.preventDefault(); ch.scrollLeft += (e.deltaY || e.deltaX) > 0 ? 56 : -56; } }, { passive: false });
    this.cbody.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
    dom.addEventListener('click', (e) => this.onClick(e));
    dom.addEventListener('pointerdown', (e) => this.onDockDown(e));
    dom.addEventListener('pointerover', (e) => { const t = e.target.closest?.('[data-tip]'); if (t) this.showTip(t); const b = e.target.closest?.('button:not(:disabled)'); if (b && b !== this.lastHov) { this.lastHov = b; if (this.t - (this.hovSfx || 0) > 0.06) { this.hovSfx = this.t; sfx('ui_hover', { vol: 0.35 }); } } this.ui.cursor?.classList.toggle('gn-hot', !!b); });
    dom.addEventListener('pointerout', (e) => { const t = e.target.closest?.('[data-tip]'); if (t && !t.contains(e.relatedTarget)) this.hideTip(); const b = e.target.closest?.('button'); if (b && !b.contains(e.relatedTarget)) { this.lastHov = null; this.ui.cursor?.classList.remove('gn-hot'); } });
  }
  interacted() { if (this.hinted) return; this.hinted = true; this.hintEl?.classList.add('gone'); }
  renderTop() {
    if (!this.dom) return; let tot = 0, got = 0; for (const nd of this.nodes.values()) { tot++; if (S.nodes?.[nd.id]) got++; }
    this.subEl.innerHTML = `PHAGOO <i></i> LV ${S.level || 1} <i></i> ${got}/${tot} GENES EXPRESSED`;
    const prev = this.resPrev || {}; this.resPrev = {};
    this.resEl.innerHTML = MATS.map((k) => { const v = have(k); this.resPrev[k] = v; const ch = prev[k] != null && prev[k] !== v; return `<div class="gn-pill${ch ? (v < prev[k] ? ' down' : ' up') : ''}" data-tip="${MAT_NAME[k]}|${v} in your vacuole"><img src="${iconURL(k, 40)}" alt=""><b>${nice(v)}</b></div>`; }).join('');
  }
  renderDock() {
    if (!this.dom) return; const sl = slots(), own = owned(), sel = this.sel;
    const slot = (kind, i) => {
      const id = S.equipped?.[kind]?.[i], d = MUTATIONS[id], locked = i >= sl[kind], lv = lvOf(id), on = sel && ((sel.kind === 'slot' && sel.slot === kind && sel.i === i) || (sel.kind === 'mut' && id && sel.id === id));
      const tip = locked ? `Locked slot|Express ${kind === 'active' ? 'an Active' : 'a Passive'} Gene Slot in the Nucleus` : d ? `${d.name}|${kind.toUpperCase()} · LV ${lv}${kind === 'active' ? ' · KEY ' + KEYS.active[i] : ''}` : `Empty ${kind} slot|Drag a ${kind} mutation here`;
      return `<button class="gn-slot ${kind}${locked ? ' locked' : ''}${d ? ' full' : ''}${on ? ' on' : ''}" data-slot="${kind}" data-i="${i}" data-tip="${esc(tip)}">${locked ? `<img class="gn-lk" src="${sprite('lock')}" alt="">` : d ? `<img class="gn-ic" src="${iconURL(d.icon, 40)}" alt=""><span class="gn-pips">${[1, 2, 3].map((k) => `<i class="${k <= lv ? 'on' : ''}"></i>`).join('')}</span>` : `<img class="gn-pl" src="${sprite('plus', '#b8b2c6')}" alt="">`}<b class="gn-key">${KEYS[kind][i]}</b></button>`;
    };
    const chips = own.length ? own.map((id) => { const d = MUTATIONS[id], lv = lvOf(id), eqk = S.equipped?.[d.type]?.indexOf(id) ?? -1; return `<button class="gn-chip ${d.type}${d.merged ? ' merged' : ''}${eqk >= 0 ? ' eq' : ''}${sel?.kind === 'mut' && sel.id === id ? ' on' : ''}" data-mut="${id}" data-tip="${esc(`${d.name}|${d.merged ? 'MERGED ' : ''}${d.type.toUpperCase()} · LV ${lv}${eqk >= 0 ? ' · EQUIPPED' : ' · drag onto a slot'}`)}"><img src="${iconURL(d.icon, 40)}" alt=""><b class="gn-lv">${ROMAN[lv - 1] || lv}</b>${eqk >= 0 ? `<i class="gn-eqd">${KEYS[d.type][eqk]}</i>` : ''}</button>`; }).join('') : `<p class="gn-none">Eat germs to steal their DNA!</p>`;
    const ready = MERGES.filter((M) => this.recipe(M)?.ok).length;
    this.dock.innerHTML = `<div class="gn-grp"><h4>ACTIVE</h4><div class="gn-row">${[0, 1, 2].map((i) => slot('active', i)).join('')}</div></div>
      <div class="gn-grp"><h4>PASSIVE</h4><div class="gn-row">${[0, 1, 2].map((i) => slot('passive', i)).join('')}</div></div>
      <div class="gn-grp gn-mg"><h4>MUTATIONS <em>${own.length}</em></h4><div class="gn-chips">${chips}</div></div>
      <div class="gn-grp"><h4>SPLICE</h4><div class="gn-row"><button class="gn-slot gn-splice${sel?.kind === 'splice' ? ' on' : ''}${ready ? ' ready' : ''}" data-act="splice-open" data-tip="Gene splicer|${ready ? ready + ' recipe' + (ready > 1 ? 's' : '') + ' ready!' : 'Fuse two genes into a new mutation'}"><img src="${spliceSprite(2)}" alt="">${ready ? `<b class="gn-badge">!</b>` : ''}</button></div></div>`;
    requestAnimationFrame(() => this.measure());
  }
  renderCard() {
    if (!this.dom) return; const s = this.sel; let html = '', kind = 'overview';
    if (s?.kind === 'node' && this.nodes.has(s.id)) { html = this.cardNode(this.nodes.get(s.id)); kind = 'node'; }
    else if (s?.kind === 'hub' && PARTS[s.pk]) { html = this.cardHub(this.parts.find((p) => p.pk === s.pk)); kind = 'hub'; }
    else if (s?.kind === 'mut' && MUTATIONS[s.id]) { html = this.cardMut(s.id); kind = 'mut'; }
    else if (s?.kind === 'slot') { html = this.cardSlot(s.slot, s.i); kind = 'slot'; }
    else if (s?.kind === 'splice') { html = this.cardSplice(); kind = 'splice'; }
    else { html = this.cardOverview(); if (s && s.kind !== 'core') this.sel = null; }
    const scroll = this.selDirty ? 0 : this.cbody.scrollTop; this.cbody.innerHTML = html; this.cbody.scrollTop = scroll; this.card.dataset.kind = kind; this.dom.querySelector('.gn-x').style.visibility = this.sel ? 'visible' : 'hidden';
    if (this.selDirty) { this.selDirty = false; this.card.classList.remove('pop'); void this.card.offsetWidth; this.card.classList.add('pop'); }
    this.anim = [...this.cbody.querySelectorAll('img[data-anim]')];
  }
  head(icon, col, kicker, name, extra = '') { return `<div class="gn-head"><div class="gn-ico" style="--c:${col}">${icon === '#splice' ? `<img class="nat" src="${spliceSprite(3)}" alt="">` : `<img data-anim="${icon || ''}" src="${hasIcon(icon) ? iconURL(icon, 80) : sprite('star', '#c8c0d8')}" alt="">`}</div><div class="gn-ht"><small><i class="gn-sw" style="--c:${col}"></i>${kicker}</small><h2>${esc(name)}</h2>${extra}</div></div>`; }
  costHtml(cost) { return `<div class="gn-costs">${Object.entries(cost || {}).map(([k, v]) => { const h = have(k), ok = h >= v; return `<div class="gn-cost${ok ? '' : ' short'}"><img src="${iconURL(k, 20)}" alt=""><span class="nm">${MAT_NAME[k] || human(k)}</span><span class="hv">${nice(h)}</span><span class="sl">/</span><span class="nd">${v}</span>${ok ? `<img class="ck" src="${sprite('check', '#1a8a3a')}" alt="">` : `<img class="ck" src="${sprite('cross', '#d0213a')}" alt="">`}</div>`; }).join('')}</div>`; }
  cardOverview() {
    let tot = 0, got = 0; for (const nd of this.nodes.values()) { tot++; if (S.nodes?.[nd.id]) got++; } const st = stats();
    const rows = this.parts.map((p) => { const n = p.nodes.length, k = p.nodes.filter((x) => S.nodes?.[x.id]).length, av = p.nodes.filter((x) => this.nodeState(x).avail).length; return `<li><button class="gn-prow" data-act="hub" data-pk="${p.pk}" style="--c:${p.col}"><i class="gn-sw"></i><span class="nm">${esc(p.P.name)}</span><span class="gn-seg">${Array.from({ length: n }, (_, j) => `<i class="${j < k ? 'on' : ''}"></i>`).join('')}</span><span class="ct">${k}/${n}</span>${av && k < n ? `<b class="gn-new" title="">${av}</b>` : ''}</button></li>`; }).join('');
    const vit = [['Health', st.maxHp], ['Damage', Math.round(st.dmg * 100) + '%'], ['Speed', Math.round(st.speed * 100) + '%'], ['Shield', Math.round(st.shieldMax)], ['Armor', Math.round(st.armor * 100) + '%'], ['Digest', Math.round(st.digest * 100) + '%'], ['Regen', (st.regen * 100).toFixed(1) + '%/s'], ['Cooldown', '-' + Math.round((st.cdr || 0) * 100) + '%']];
    return `${this.head('part_nucleus', '#a77bff', 'GENOME OVERVIEW', `PHAGOO LV ${S.level || 1}`)}
      <div class="gn-big"><div class="gn-bar"><i style="width:${tot ? (got / tot) * 100 : 0}%"></i></div><span>${got}/${tot}</span></div>
      <h5>CHROMOSOMES</h5><ul class="gn-parts">${rows}</ul>
      <h5>VITALS</h5><div class="gn-vit">${vit.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>
      <p class="gn-foot">Glowing genes are expressed. White rings are ready to express.</p>`;
  }
  cardNode(nd) {
    const st = this.nodeState(nd), n = nd.n, P = nd.part.P, reqs = (n.req || []).map((r) => this.nodes.get(r)).filter(Boolean);
    const badge = st.own ? `<b class="gn-st own" style="--c:${nd.col}">EXPRESSED</b>` : st.avail ? `<b class="gn-st avail">${st.afford ? 'READY' : 'AVAILABLE'}</b>` : `<b class="gn-st lock"><img src="${sprite('lock', '#fff')}" alt="">LOCKED</b>`;
    const missing = reqs.filter((r) => !S.nodes?.[r.id]).map((r) => r.n.name);
    const btn = st.own ? `<button class="gn-btn done" disabled><span><img src="${sprite('check', '#1a8a3a')}" alt="">Expressed</span></button>` : !st.reqOk ? `<button class="gn-btn" disabled><span>Needs ${esc(missing.join(' + '))}</span></button>` : `<button class="gn-btn go${st.afford ? '' : ' poor'}" data-act="buy" data-id="${nd.id}" style="--c:${nd.col}"${st.afford ? '' : ' aria-disabled="true"'}><span>Express gene <kbd>E</kbd></span></button>`;
    return `${this.head(nd.icon, nd.col, esc(shortName(P.name).toUpperCase()), n.name, `<div class="gn-chipsr">${badge}<b class="gn-st tier">TIER ${ROMAN[nd.tier] || nd.tier + 1}</b></div>`)}
      <p class="gn-desc">${esc(n.desc)}</p>
      ${reqs.length ? `<h5>REQUIRES</h5><ul class="gn-reqs">${reqs.map((r) => `<li class="${S.nodes?.[r.id] ? 'ok' : 'no'}"><button data-act="node" data-id="${r.id}"><img src="${S.nodes?.[r.id] ? sprite('check', '#1a8a3a') : sprite('cross', '#d0213a')}" alt="">${esc(r.n.name)}</button></li>`).join('')}</ul>` : `<h5>REQUIRES</h5><ul class="gn-reqs"><li class="ok"><span><img src="${sprite('check', '#1a8a3a')}" alt="">Root gene of ${esc(P.name)}</span></li></ul>`}
      ${st.own ? '' : `<h5>COST</h5>${this.costHtml(n.cost)}`}
      <div class="gn-act">${btn}</div>`;
  }
  cardHub(part) {
    if (!part) return this.cardOverview(); const n = part.nodes.length, k = part.nodes.filter((x) => S.nodes?.[x.id]).length;
    const list = part.nodes.slice().sort((a, b) => a.tier - b.tier).map((nd) => { const st = this.nodeState(nd); const tag = st.own ? `<b class="gn-st own" style="--c:${nd.col}">ON</b>` : st.avail ? `<b class="gn-st avail">${st.afford ? 'READY' : 'OPEN'}</b>` : `<b class="gn-st lock"><img src="${sprite('lock', '#fff')}" alt=""></b>`; return `<li><button class="gn-grow${st.own ? ' own' : st.avail ? ' avail' : ' lock'}" data-act="node" data-id="${nd.id}" style="--c:${nd.col}"><img src="${iconURL(nd.icon, 40)}" alt=""><span><b>${esc(nd.n.name)}</b><small>TIER ${ROMAN[nd.tier]} · ${esc(nd.n.desc)}</small></span>${tag}</button></li>`; }).join('');
    return `${this.head(part.P.icon, part.col, `CHROMOSOME ${part.i + 1}`, part.P.name)}
      <div class="gn-big"><div class="gn-bar" style="--c:${part.col}"><i style="width:${n ? (k / n) * 100 : 0}%"></i></div><span>${k}/${n}</span></div>
      <p class="gn-desc">${esc(part.P.desc)}</p><h5>GENES</h5><ul class="gn-genes">${list}</ul>`;
  }
  cardMut(id) {
    const d = MUTATIONS[id], m = S.mutations?.[id] || { lv: 0, xp: 0 }, lv = m.lv || 0, kind = d.type, sl = slots(), col = d.merged ? TYPE_COL.merged : TYPE_COL[kind], at = S.equipped?.[kind]?.indexOf(id) ?? -1;
    const pips = `<span class="gn-lvp">${[1, 2, 3].map((k) => `<i class="${k <= lv ? 'on' : ''}" style="--c:${col}"></i>`).join('')}</span>`;
    const xp = lv >= 3 ? `<div class="gn-xpr"><span>MAX LEVEL</span></div>` : lv ? `<div class="gn-xpr"><div class="gn-bar seg" style="--c:${col}">${Array.from({ length: lv }, (_, j) => `<i class="${j < (m.xp || 0) ? 'on' : ''}"></i>`).join('')}</div><span>XP ${m.xp || 0}/${lv}</span></div><p class="gn-tipx">Eat the same germ again to level it up.</p>` : '';
    const eq = lv ? [0, 1, 2].map((i) => { const cur = S.equipped?.[kind]?.[i], locked = i >= sl[kind], mine = cur === id; return `<button class="gn-eq${mine ? ' mine' : ''}${locked ? ' locked' : ''}" ${locked || mine ? 'disabled' : ''} data-act="equip" data-kind="${kind}" data-i="${i}" data-id="${id}" data-tip="${esc(locked ? 'Locked|Unlock it in the Nucleus' : mine ? 'Equipped here|' : cur ? `Swap|Replace ${MUTATIONS[cur]?.name}` : 'Equip|Put it in this slot')}"><b>${KEYS[kind][i]}</b>${locked ? `<img src="${sprite('lock')}" alt="">` : cur ? `<img src="${iconURL(MUTATIONS[cur]?.icon, 20)}" alt="">` : `<img src="${sprite('plus', '#b8b2c6')}" alt="">`}</button>`; }).join('') : '';
    return `${this.head(d.icon, col, `${d.merged ? 'MERGED · ' : ''}${kind.toUpperCase()} GENE${d.cd ? ' · ' + d.cd + 'S COOLDOWN' : ''}`, d.name, pips)}
      ${xp}<p class="gn-desc">${esc(d.desc)}</p>
      <h5>LEVELS</h5><ol class="gn-lvls">${d.lv.map((t, i) => `<li class="${i + 1 === lv ? 'cur' : i + 1 < lv ? 'past' : ''}"><b>LV ${i + 1}</b><span>${esc(t)}</span></li>`).join('')}</ol>
      ${lv ? `<h5>${at >= 0 ? 'EQUIPPED IN ' + (kind === 'active' ? 'KEY ' : 'SLOT ') + KEYS[kind][at] : 'EQUIP TO SLOT'}</h5><div class="gn-eqs">${eq}</div>${at >= 0 ? `<div class="gn-act"><button class="gn-btn" data-act="unequip" data-kind="${kind}" data-i="${at}"><span>Unequip</span></button></div>` : ''}` : `<p class="gn-foot">Not discovered yet.</p>`}`;
  }
  cardSlot(kind, i) {
    const sl = slots(), locked = i >= sl[kind], id = S.equipped?.[kind]?.[i];
    if (id && MUTATIONS[id] && !locked) { this.sel = { kind: 'mut', id }; return this.cardMut(id); }
    const name = `${kind === 'active' ? 'Active' : 'Passive'} slot ${KEYS[kind][i]}`;
    if (locked) { const nd = [...this.nodes.values()].find((x) => (kind === 'active' ? x.n.fx?.aslot : x.n.fx?.pslot) && !S.nodes?.[x.id] && this.nodeState(x).avail) || [...this.nodes.values()].find((x) => (kind === 'active' ? x.n.fx?.aslot : x.n.fx?.pslot) && !S.nodes?.[x.id]);
      return `${this.head('slot_locked', '#6a6478', 'LOCKED SLOT', name)}<p class="gn-desc">Grow your nucleus to hold more ${kind} genes.</p>${nd ? `<div class="gn-act"><button class="gn-btn" data-act="node" data-id="${nd.id}"><span>Show ${esc(nd.n.name)}</span></button></div>` : '<p class="gn-foot">Unlocked by a boss victory.</p>'}`; }
    const list = owned().filter((x) => MUTATIONS[x].type === kind);
    return `${this.head('slot_empty', TYPE_COL[kind], `EMPTY ${kind.toUpperCase()} SLOT`, name)}<p class="gn-desc">Pick a ${kind} mutation for this slot, or drag one from the dock.</p><h5>YOUR ${kind.toUpperCase()} GENES</h5>
      ${list.length ? `<ul class="gn-genes">${list.map((x) => { const d = MUTATIONS[x]; return `<li><button class="gn-grow own" data-act="equip" data-kind="${kind}" data-i="${i}" data-id="${x}" style="--c:${TYPE_COL[kind]}"><img src="${iconURL(d.icon, 40)}" alt=""><span><b>${esc(d.name)}</b><small>LV ${lvOf(x)} · ${esc(d.lv[lvOf(x) - 1] || '')}</small></span><b class="gn-st avail">EQUIP</b></button></li>`; }).join('')}</ul>` : `<p class="gn-foot">None yet. Eat germs to steal their DNA!</p>`}`;
  }
  recipe(M) {
    const O = MUTATIONS[M.out]; if (!O) return null; const A = MUTATIONS[M.a], B = MUTATIONS[M.b], la = lvOf(M.a), lb = lvOf(M.b);
    const haveA = la >= M.need, haveB = !B || lb >= 1, done = lb >= 0 && lvOf(M.out) > 0, afford = canAfford(M.cost || {});
    const short = MATS.filter((k) => (M.cost || {})[k] > have(k)).map((k) => MAT_NAME[k]);
    const why = done ? 'Already spliced' : !haveA ? `Needs ${A?.name || human(M.a)} LV ${M.need}` : !haveB ? `Needs ${B.name}` : !afford ? `Not enough ${short.join(' + ')}` : '';
    return { O, A, B, la, lb, haveA, haveB, done, afford, ok: !done && haveA && haveB && afford, why };
  }
  cardSplice() {
    const recs = MERGES.map((M, i) => [M, i, this.recipe(M)]).filter(([, , r]) => r);
    return `${this.head('#splice', '#ffe14a', 'GENE SPLICER', 'Splice genes')}<p class="gn-desc">Fuse two genes into a brand-new mutation. The ingredients stay yours.</p>
      ${recs.map(([M, i, r]) => `<div class="gn-rec${r.done ? ' done' : r.ok ? ' ok' : ''}"><div class="gn-form"><button data-act="mut" data-id="${M.a}" data-tip="${esc(r.A?.name || human(M.a))}|"><img src="${iconURL(r.A?.icon || M.a, 40)}" alt=""></button><b>+</b><button ${r.B ? `data-act="mut" data-id="${M.b}"` : ''} data-tip="${esc(r.B?.name || human(M.b))}|${r.B ? '' : 'Innate move'}"><img src="${iconURL(r.B?.icon || M.b, 40)}" alt=""></button><b>=</b><button class="out" data-act="mut" data-id="${M.out}" data-tip="${esc(r.O.name)}|${r.O.type.toUpperCase()}"><img src="${iconURL(r.O.icon, 40)}" alt=""></button></div>
        <h3>${esc(r.O.name)}</h3><ul class="gn-reqs"><li class="${r.haveA ? 'ok' : 'no'}"><span><img src="${r.haveA ? sprite('check', '#1a8a3a') : sprite('cross', '#d0213a')}" alt="">${esc(r.A?.name || human(M.a))} LV ${M.need}${r.haveA ? '' : ` <em>(you: ${r.la ? 'LV ' + r.la : 'none'})</em>`}</span></li><li class="${r.haveB ? 'ok' : 'no'}"><span><img src="${r.haveB ? sprite('check', '#1a8a3a') : sprite('cross', '#d0213a')}" alt="">${esc(r.B?.name || human(M.b))}${r.B ? '' : ' (innate)'}</span></li></ul>
        ${r.done ? '' : this.costHtml(M.cost)}<div class="gn-act">${r.done ? `<button class="gn-btn done" disabled><span><img src="${sprite('check', '#1a8a3a')}" alt="">Spliced</span></button>` : r.ok ? `<button class="gn-btn go" data-act="splice" data-m="${i}" style="--c:#ffe14a"><span>Splice</span></button>` : `<button class="gn-btn" disabled><span>${esc(r.why)}</span></button>`}</div></div>`).join('') || '<p class="gn-foot">No recipes known.</p>'}`;
  }
  select(sel, { focus = false, quiet = false } = {}) {
    const same = JSON.stringify(sel) === JSON.stringify(this.sel); this.sel = sel; this.selDirty = !same; if (!quiet) sfx(sel ? 'ui_click' : 'ui_back', { vol: 0.7 }); this.interacted();
    this.renderCard(); this.renderDock(); if (focus) this.focusOn(sel);
  }
  onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !this.dom?.contains(b) || this.phase !== 'tree') return; const a = b.dataset.act;
    if (a === 'clear') this.select(null);
    else if (a === 'hub') this.select({ kind: 'hub', pk: b.dataset.pk }, { focus: true });
    else if (a === 'node') this.select({ kind: 'node', id: b.dataset.id }, { focus: true });
    else if (a === 'mut') { if (MUTATIONS[b.dataset.id]) this.select({ kind: 'mut', id: b.dataset.id }); }
    else if (a === 'buy') this.buy(b.dataset.id);
    else if (a === 'splice-open') this.select({ kind: 'splice' });
    else if (a === 'splice') this.splice(+b.dataset.m);
    else if (a === 'equip') this.doEquip(b.dataset.kind, +b.dataset.i, b.dataset.id);
    else if (a === 'unequip') { const k = b.dataset.kind, i = +b.dataset.i; if (S.equipped?.[k]) { S.equipped[k][i] = null; bus.emit('equip'); sfx('bubble', { pitch: 0.8 }); } }
  }
  doEquip(kind, i, id) {
    if (!MUTATIONS[id] || MUTATIONS[id].type !== kind || i >= slots()[kind]) { sfx('ui_error'); return false; }
    equip(kind, i, id); sfx('ui_upgrade', { vol: 0.7 }); sfx('bubble'); if (this.sel?.kind === 'slot') this.sel = { kind: 'mut', id };
    const p = this.plasmids.get(id); if (p) { this.fx.burst(p.pos, 18, [p.col, '#ffffff'], { speed: 3, size: 0.12, life: 0.5 }); p.kick = 1; } this.flashSlot(kind, i); return true;
  }
  flashSlot(kind, i) { requestAnimationFrame(() => { const el = this.dock?.querySelector(`.gn-slot[data-slot="${kind}"][data-i="${i}"]`); if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }); }
  shakeCard() { const c = this.card; if (!c) return; c.classList.remove('nope'); void c.offsetWidth; c.classList.add('nope'); }
  buy(id) {
    const nd = this.nodes.get(id); if (!nd) return; const st = this.nodeState(nd); if (st.own || nd.pending) return;
    if (!st.reqOk || !st.afford) { sfx('ui_error'); this.shakeCard(); const els = this.cbody.querySelectorAll('.gn-cost.short'); els.forEach((x) => { x.classList.remove('blink'); void x.offsetWidth; x.classList.add('blink'); }); return; }
    nd.pending = this.t + 0.5; for (const e of this.edges) if (e.to === nd) { e.fill = 0; e.u.uOwn.value = 0; }
    if (!buyNode(nd.pk, id)) { nd.pending = 0; for (const e of this.edges) if (e.to === nd) e.fill = null; sfx('ui_error'); return; }
    sfx('ui_upgrade'); this.interacted(); this.fx.burst(nd.pos, 10, ['#ffffff'], { speed: 1.5, size: 0.1, life: 0.35 });
  }
  ignite(nd) {
    nd.pending = 0; this.applyNode(nd, true); nd.kick = 1; const p = nd.pos;
    this.fx.burst(p, 70, [nd.col, nd.col, '#ffffff', shade(nd.col, 1.5)], { speed: 6.5, size: 0.17, life: 0.85, drag: 2.6, grav: -1.5 });
    this.fx.burst(p, 26, [nd.col, '#ffffff'], { speed: 9, size: 0.1, life: 0.5, ring: 1, drag: 4, grav: 0 });
    this.shock(p, nd.col, 0.6, 3.4, 0.55); this.shock(p, '#ffffff', 0.4, 2.2, 0.35); this.shakeT = 0.32; sfx('sparkle', { vol: 0.8 });
    const h = nd.part.hubObj; if (h) h.kick = 1; this.refresh();
  }
  splice(i) {
    const M = MERGES[i], r = M && this.recipe(M); if (!r) return; if (!r.ok) { sfx('ui_error'); this.shakeCard(); return; }
    pay(M.cost); addMutation(M.out); sfx('mutation'); sfx('sparkle'); const c = V3(0, 0, 0.4), col = r.O.merged ? TYPE_COL.merged : TYPE_COL[r.O.type];
    this.fx.burst(c, 110, [col, '#ffffff', '#ff5a8a', '#41c8ff'], { speed: 8, size: 0.2, life: 1, drag: 2.2, grav: 0 }); this.shock(c, col, 0.8, 5, 0.7); this.shock(c, '#ffffff', 0.5, 3, 0.45); this.shakeT = 0.4;
    this.sel = { kind: 'mut', id: M.out }; this.selDirty = true; this.refresh();
  }
  shock(p, col, s0, s1, life) { const s = this.shocks.find((x) => x.t >= 1) || this.shocks[0]; s.t = 0; s.s0 = s0; s.s1 = s1; s.life = life; s.m.position.copy(p).setZ(p.z + 0.3); s.m.material.color.set(col).multiplyScalar(2.4); s.m.visible = true; }
  // ---------------------------------------------------------------- dock drag & drop
  onDockDown(e) {
    if (e.button !== 0 || this.phase !== 'tree') return; const chip = e.target.closest('.gn-chip'), slot = e.target.closest('.gn-slot[data-slot]'); let id = null, from = null;
    if (chip) id = chip.dataset.mut; else if (slot && !slot.classList.contains('locked')) { id = S.equipped?.[slot.dataset.slot]?.[+slot.dataset.i] || null; from = { kind: slot.dataset.slot, i: +slot.dataset.i }; }
    if (!slot && !chip) return; // no preventDefault: it would swallow the mousemoves that drive the game's pixel cursor
    const dd = (this.dd = { id, from, x: e.clientX, y: e.clientY, moved: false, el: chip || slot });
    const mv = (ev) => { if (this.dd !== dd) return; const dx = ev.clientX - dd.x, dy = ev.clientY - dd.y; if (!dd.moved && id && Math.hypot(dx, dy) > 6) { dd.moved = true; this.startDrag(dd); } if (dd.moved) { this.ghost.style.transform = `translate(${ev.clientX - 24}px,${ev.clientY - 24}px)`; const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.gn-slot[data-slot]'); this.dock.querySelectorAll('.gn-slot.hot').forEach((s) => s !== over && s.classList.remove('hot')); if (over?.classList.contains('ok')) over.classList.add('hot'); } };
    const upf = (ev) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); removeEventListener('pointercancel', upf); if (this.dd !== dd) return; this.dd = null;
      if (!dd.moved) { this.endDrag(); if (chip) this.select({ kind: 'mut', id }); else if (slot) this.select(slot.dataset.act ? { kind: 'splice' } : id ? { kind: 'mut', id } : { kind: 'slot', slot: slot.dataset.slot, i: +slot.dataset.i }); return; }
      const over = ev.type === 'pointerup' ? document.elementFromPoint(ev.clientX, ev.clientY) : null, tgt = over?.closest('.gn-slot[data-slot]'), d = MUTATIONS[id];
      if (tgt && d && tgt.dataset.slot === d.type && !tgt.classList.contains('locked')) { this.doEquip(d.type, +tgt.dataset.i, id); }
      else if (dd.from && over?.closest('.gn-mg, .gn-stage')) { S.equipped[dd.from.kind][dd.from.i] = null; bus.emit('equip'); sfx('bubble', { pitch: 0.7 }); }
      else if (tgt) sfx('ui_error');
      this.endDrag(); };
    addEventListener('pointermove', mv); addEventListener('pointerup', upf); addEventListener('pointercancel', upf);
  }
  startDrag(dd) {
    const d = MUTATIONS[dd.id]; if (!d) return; this.hideTip(); this.dom.classList.add('dragging'); this.ui.cursor?.classList.add('gn-grab'); sfx('ui_click', { pitch: 1.2 });
    this.ghost.src = iconURL(d.icon, 40); this.ghost.style.display = 'block'; this.ghost.style.transform = `translate(${dd.x - 24}px,${dd.y - 24}px)`;
    const sl = slots(); this.dock.querySelectorAll('.gn-slot[data-slot]').forEach((s) => { const ok = s.dataset.slot === d.type && +s.dataset.i < sl[d.type]; s.classList.toggle('ok', ok); s.classList.toggle('no', !ok); });
    if (dd.from) this.dock.querySelector('.gn-mg')?.classList.add('drop');
  }
  endDrag(cancel) { if (cancel) this.dd = null; if (!this.dom) return; this.dom.classList.remove('dragging'); this.ghost.style.display = 'none'; this.ui.cursor?.classList.remove('gn-grab'); this.dock.querySelectorAll('.gn-slot').forEach((s) => s.classList.remove('ok', 'no', 'hot')); this.dock.querySelector('.gn-mg')?.classList.remove('drop'); }
  showTip(t) {
    if (this.dd?.moved || !this.tipEl) return; const [a, b] = String(t.dataset.tip).split('|'); this.tipEl.innerHTML = `<b>${esc(a)}</b>${b ? `<small>${esc(b)}</small>` : ''}`; this.tipEl.classList.add('on');
    const r = t.getBoundingClientRect(), w = this.tipEl.offsetWidth, h = this.tipEl.offsetHeight; let x = r.left + r.width / 2 - w / 2, y = r.top - h - 16; if (y < 8) y = r.bottom + 16; x = clamp(x, 8, innerWidth - w - 16);
    this.tipEl.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  hideTip() { this.tipEl?.classList.remove('on'); }

  // ================================================================ camera + picking
  wpp(d) { return (2 * d * Math.tan((FOV * Math.PI) / 360)) / innerHeight; }
  measure() {
    if (!this.dom) return; const W = innerWidth, H = innerHeight, c = this.card, d = this.dock, g = 24;
    const r = c && c.offsetWidth ? c.offsetLeft - g : W - g, b = d && d.offsetHeight ? d.offsetTop - g : H - g;
    const A = (this.area = { l: g, r: Math.max(260, r), t: 16, b: Math.max(240, b) }); A.cx = (A.l + A.r) / 2; A.cy = (A.t + A.b) / 2;
    // fit the whole nucleus + its dial labels (label size is in buffer px, so subtract it before fitting)
    const px = this.pix || engine.pix || 2, L = this.labMax || { w: 64, h: 22 }, lw = L.w * px + 8, lh = L.h * px + 6;
    const m = Math.max(160, Math.min(A.r - A.l - 2 * lw, A.b - A.t - 2 * lh)), tn = Math.tan((FOV * Math.PI) / 360), cx0 = A.cx; let f = ((this.Rdial || 12) * H) / (m * tn);
    // keep every dial label off the title block: slide the wheel right into spare width, and if that is not enough, shrink a little
    const T = this.dom.querySelector('.gn-title');
    if (T && this.parts) {
      const tr = { l: T.offsetLeft - 16, t: T.offsetTop - 16, r: T.offsetLeft + T.offsetWidth + 32, b: T.offsetTop + T.offsetHeight + 28 };
      for (let k = 1; k >= 0.76; k -= 0.04) {
        const fk = f / k, Rd = (this.Rdial * H) / (2 * fk * tn); let need = 0, right = 0;
        for (const p of this.parts) { const h = p.hubObj, w = (h?.lab.w || L.w) * px, hh = (h?.lab.h || L.h) * px, c = Math.cos(p.th), sn = Math.sin(p.th), x0 = cx0 + c * Rd - w / 2 + (c * w) / 2, y0 = A.cy - sn * Rd - hh / 2 - (sn * hh) / 2;
          right = Math.max(right, x0 + w - cx0); if (x0 < tr.r && x0 + w > tr.l && y0 < tr.b && y0 + hh > tr.t) need = Math.max(need, tr.r - x0); }
        const room = Math.max(0, A.r - (cx0 + right)); if (need <= room || k <= 0.77) { A.cx = cx0 + Math.min(need, room); f = fk; break; }
      }
    }
    this.obst = ['.gn-title', '.gn-res', '.gn-card', '.gn-dock', '.gn-tag'].map((q) => this.dom.querySelector(q)).filter((e) => e && e.offsetWidth).map((e) => ({ l: e.offsetLeft - 6, t: e.offsetTop - 6, r: e.offsetLeft + e.offsetWidth + 10, b: e.offsetTop + e.offsetHeight + 10 }));
    const old = this.fitD; this.fitD = f;
    if (!this.userView && this.phase === 'tree' && !this.introCam) this.view.td = f; else if (old && this.userView) this.view.td = clamp(this.view.td * (f / old), f * 0.3, f * 1.2);
  }
  pixelate() { // the genome always renders ~360 rows (same look at 720p / 1080p / 1440p), never coarser than the game
    if (!this.phase || this.phase === 'dive') return; const want = Math.max(2, Math.round(innerHeight / 360)), px = Math.min(want, engine.pix || want);
    if (this.prevPR == null) this.prevPR = engine.renderer.getPixelRatio(); this.pix = px; if (Math.abs(engine.renderer.getPixelRatio() - 1 / px) > 1e-6) engine.renderer.setPixelRatio(1 / px);
  }
  unpixelate() {
    if (this.prevPR == null) return; let pr = this.prevPR; try { if (typeof engine.pixRatio === 'function') pr = engine.pixRatio(); } catch {} engine.renderer.setPixelRatio(pr); this.prevPR = null;
  }
  resize() {
    if (!this.built) return; this.pixelate(); this.composer.setSize(innerWidth, innerHeight); const s = engine.renderer.getDrawingBufferSize(new THREE.Vector2()); this.bw = s.x; this.bh = s.y;
    this.lcam.right = s.x; this.lcam.top = s.y; this.lcam.updateProjectionMatrix(); this.fx.mat.uniforms.uScale.value = s.y / (2 * Math.tan((FOV * Math.PI) / 360));
    this.measure(); this.relabel();
  }
  clampPan() { const v = this.view, R = this.Renv, l = Math.hypot(v.tx, v.ty); if (l > R) { v.tx *= R / l; v.ty *= R / l; } }
  resetView() { this.userView = false; this.view.tx = this.view.ty = 0; this.view.td = this.fitD; sfx('ui_back', { vol: 0.5 }); }
  zoomAt(px, py, dir) {
    const v = this.view, A = this.area, w0 = this.wpp(v.td), wx = v.tx + (px - A.cx) * w0, wy = v.ty - (py - A.cy) * w0;
    v.td = clamp(v.td * (dir > 0 ? 1.16 : 1 / 1.16), this.fitD * 0.3, this.fitD * 1.2); const w1 = this.wpp(v.td); v.tx = wx - (px - A.cx) * w1; v.ty = wy + (py - A.cy) * w1; this.clampPan();
  }
  focusOn(sel) { // pan so the selected thing sits inside the free area (only if it is off-screen)
    const p = sel?.kind === 'node' ? this.nodes.get(sel.id)?.pos : sel?.kind === 'hub' ? this.parts.find((x) => x.pk === sel.pk)?.hub : null; if (!p || !this.area) return;
    const s = this.toCss(p), A = this.area, m = 60; if (s.x > A.l + m && s.x < A.r - m && s.y > A.t + m && s.y < A.b - m) return;
    this.view.tx = p.x; this.view.ty = p.y; this.clampPan(); this.userView = true;
  }
  toCss(p, cam = this.cam) { _v.copy(p).project(cam); return { x: (_v.x * 0.5 + 0.5) * innerWidth, y: (-_v.y * 0.5 + 0.5) * innerHeight, z: _v.z }; }
  toBuf(p) { _v.copy(p).project(this.cam); return { x: (_v.x * 0.5 + 0.5) * this.bw, y: (_v.y * 0.5 + 0.5) * this.bh, z: _v.z }; }
  pxR(p, r) { return r / this.wpp(this.cam.position.distanceTo(p)); }
  pick(mx, my) {
    if (!this.nodes) return null; let best = null, bd = 1;
    const test = (pos, r, hit) => { const s = this.toCss(pos), R = Math.max(10, this.pxR(pos, r)), d = Math.hypot(s.x - mx, s.y - my) / R; if (d < bd) { bd = d; best = hit; } };
    for (const nd of this.nodes.values()) if (nd.pop.scale.x > 0.5) test(nd.pos, NODE_R * 1.25, { kind: 'node', id: nd.id, nd });
    for (const h of this.hubs) if (h.pop.scale.x > 0.5) test(h.pos, 1.25, { kind: 'hub', pk: h.part.pk, h });
    for (const p of this.plasmids.values()) test(p.pos, 0.38, { kind: 'mut', id: p.id, p });
    test(V3(0, 0, 0), 1.35, { kind: 'core' });
    return best;
  }
  clickAt(mx, my) {
    const h = this.pick(mx, my); this.interacted();
    if (!h) { if (this.sel) this.select(null); return; }
    if (h.kind === 'node') this.select({ kind: 'node', id: h.id }); else if (h.kind === 'hub') this.select({ kind: 'hub', pk: h.pk }); else if (h.kind === 'mut') this.select({ kind: 'mut', id: h.id }); else this.select({ kind: 'core' });
  }

  // ================================================================ per-frame
  tick(raw) {
    const dt = Math.min(raw || 1 / 60, 1 / 20); this.t += dt; if (!this.phase) return;
    if (this.skip > 0) this.skip--; else if (input.hit('Tab') || input.hit('Escape')) { if (this.dd?.moved && input.hit('Escape')) this.endDrag(true); else this.close(); if (!this.phase) return; }
    if (this.dirty) { this.dirty = false; this.refresh(); }
    if (this.phase === 'dive') {
      this.pt += dt; const k = clamp(this.pt / DIVE), e = ease.in(k), c0 = this.cam0, f = this.focus;
      engine.rig.override = { x: lerp(c0.p.x, f.x, e), y: lerp(c0.p.y, f.y + 0.2, e), z: lerp(c0.p.z, Math.max(2.4, c0.p.z * 0.22), e), lx: lerp(c0.l.x, f.x, e), ly: lerp(c0.l.y, f.y, e), lz: 0, focus: f };
      this.fader.set(ease.out(k), this.fpx.x, this.fpx.y); if (k >= 1) this.enterTree(); return;
    }
    let fade = 0;
    if (this.phase === 'out') { this.pt += dt; fade = Math.max(this.f0 || 0, clamp(this.pt / OUT)); if (this.pt >= OUT) { this.fader.set(1); this.finish(); return; } }
    else { this.pt += dt; this.it += dt; fade = 1 - ease.out(clamp((this.pt - 0.04) / 0.36)); }
    this.keys(dt); this.tickCamera(dt); this.tickScene(dt); this.tickHover(); this.tickLabels(); this.fx.update(dt); this.tickDom(dt);
    this.fader.set(fade, this.area?.cx ?? innerWidth / 2, this.area?.cy ?? innerHeight / 2);
  }
  keys(dt) {
    if (this.phase !== 'tree') return; const [ax, ay] = input.axis(); const v = this.view;
    if (ax || ay) { const sp = 11 * (v.td / (this.fitD || v.td)); v.tx += ax * sp * dt; v.ty += ay * sp * dt; this.clampPan(); this.userView = true; this.introCam = false; this.interacted(); }
    if (input.hit('KeyE') && this.sel?.kind === 'node') this.buy(this.sel.id);
    if (input.hit('KeyF') || input.hit('Home')) this.resetView();
  }
  tickCamera(dt) {
    const v = this.view, c = this.cam, A = this.area || { cx: innerWidth / 2, cy: innerHeight / 2 }; let roll = 0;
    if (this.introCam) { const k = clamp(this.it / INTRO), e = ease.inOut(k); v.d = lerp(this.introD, this.fitD, e); v.x = v.y = v.tx = v.ty = 0; v.td = this.fitD; roll = (1 - e) * 0.45; if (k >= 1) this.introCam = false; }
    else { v.x = damp(v.x, v.tx, this.press?.moved ? 30 : 12, dt); v.y = damp(v.y, v.ty, this.press?.moved ? 30 : 12, dt); v.d = damp(v.d, v.td, 11, dt); }
    const m = input.mouse, deg = (3 * Math.PI) / 180; v.yaw = damp(v.yaw, clamp(m.nx, -1, 1) * deg, 3, dt); v.pitch = damp(v.pitch, clamp(m.ny, -1, 1) * deg, 3, dt);
    let sx = 0, sy = 0; if (this.shakeT > 0) { this.shakeT -= dt; const s = (Math.max(0, this.shakeT) / 0.32) ** 2 * 0.22 * (v.d / 30); sx = noise2(this.t * 30, 1.7) * s; sy = noise2(this.t * 30, 8.3) * s; }
    const cp = Math.cos(v.pitch); c.position.set(v.x + Math.sin(v.yaw) * cp * v.d + sx, v.y + Math.sin(v.pitch) * v.d + sy, Math.cos(v.yaw) * cp * v.d);
    c.up.set(Math.sin(roll), Math.cos(roll), 0); c.lookAt(v.x + sx * 0.5, v.y + sy * 0.5, 0);
    c.aspect = innerWidth / innerHeight; c.near = Math.max(0.3, v.d * 0.05); c.far = v.d + 120; c.setViewOffset(innerWidth, innerHeight, innerWidth / 2 - A.cx, innerHeight / 2 - A.cy, innerWidth, innerHeight); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
  tickScene(dt) {
    const t = this.t, it = this.phase === 'tree' ? this.it : 9;
    this.helix.rotation.y += dt * 0.55; this.nucleolus.rotation.set(t * 0.13, t * 0.21, 0); this.nucleolus.material.emissiveIntensity = 0.55 + (Math.sin(t * 2.2) > 0.6 ? 0.25 : 0); this.fib.rotation.set(t, t * 1.3, 0);
    for (const L of this.layers) { if (L.p) { L.p.position.x = Math.sin(t * 0.05 + L.ph) * 2 * L.sp; L.p.position.y = (t * 0.12 * L.sp) % 6 - 3; L.p.rotation.z = Math.sin(t * 0.02 + L.ph) * 0.03; } else if (L.blob) { L.blob.rotation.x += dt * L.sp; L.blob.rotation.y += dt * L.sp * 0.7; } }
    if (this.back) this.back.material.uniforms.uTime.value = t;
    // pores: a slow wave of light running around the envelope; pop in after the tree
    for (const [k, p] of (this.pores || []).entries()) { const w = Math.sin(t * 1.6 - p.a * 3) > 0.7 ? 1 : 0; p.plugM.emissiveIntensity = 0.45 + w * 0.9; p.ringM.emissiveIntensity = 0.18 + w * 0.3; const s = clamp((it - p.delay) / 0.3); p.g.scale.setScalar(s < 1 ? Math.max(0.001, ease.outBack(s)) : 1); p.g.rotation.z = p.a + t * 0.2 * (k % 2 ? 1 : -1); }
    if (this.env) { const s = clamp((it - 0.3) / 0.5); this.env.scale.setScalar(lerp(1.25, 1, ease.out(s))); this.env.visible = s > 0; }
    // hubs
    for (const h of this.hubs) {
      const k = clamp((it - h.delay) / 0.4), hov = this.hover?.kind === 'hub' && this.hover.pk === h.part.pk; h.hs = damp(h.hs, hov ? 1.12 : 1, 14, dt); h.kick = Math.max(0, (h.kick || 0) - dt * 2.5);
      h.pop.scale.setScalar(Math.max(0.001, (k < 1 ? ease.outBack(k) : 1) * h.hs * h.size * (1 + Math.sin(h.kick * Math.PI) * 0.25))); h.pop.rotation.z = (-0.25 + (h.part.i % 2) * 0.5) * 0.4 + Math.sin(t * 0.7 + h.part.i) * 0.06; h.pop.position.y = Math.sin(t * 1.1 + h.part.i * 1.7) * 0.05; h.cen.rotation.set(t, t * 0.8, 0);
    }
    // nodes
    for (const nd of this.nodes.values()) {
      if (nd.pending && this.t >= nd.pending) this.ignite(nd);
      const k = clamp((it - nd.delay) / 0.38), hov = this.hover?.kind === 'node' && this.hover.id === nd.id; nd.hs = damp(nd.hs, hov ? 1.12 : 1, 16, dt); nd.kick = Math.max(0, nd.kick - dt * 2.2);
      nd.pop.scale.setScalar(Math.max(0.001, (k < 1 ? ease.outBack(k) : 1) * nd.hs * (1 + Math.sin(nd.kick * Math.PI) * 0.4)));
      if (nd.state === 'own') nd.wrap.rotation.z += dt * 1.6; else nd.wrap.rotation.z = nd.spin;
      if (nd.pulse.visible) { const u = (t * 0.85 + nd.spin) % 1, q = Math.floor(u * 6) / 6; nd.pulse.scale.setScalar((1 + q * 0.45) * (k >= 1 ? 1 : 0.001)); nd.pulse.material.opacity = 1 - q; nd.pulse.material.color.set(nd.afford ? '#ffe14a' : '#ffffff').multiplyScalar(nd.afford ? 1.25 : 0.85); nd.ring.material.color.set(nd.afford ? '#ffe14a' : '#ffffff').multiplyScalar(nd.afford ? 1.1 : 0.85); }
    }
    // edges: draw-in, flowing dashes, purchase fill
    for (const e of this.edges) {
      const u = e.u; u.uTime.value = t; u.uDraw.value = clamp((it - (0.1 + ((e.r0 - 1.3) / Math.max(1, this.Rmax)) * 0.62)) / 0.42);
      const hl = this.hover && ((this.hover.kind === 'node' && (e.to?.id === this.hover.id || e.from?.id === this.hover.id)) || (this.hover.kind === 'hub' && e.part.pk === this.hover.pk)); u.uHi.value = damp(u.uHi.value, hl ? 1 : 0, 12, dt);
      if (e.fill != null) { e.fill = Math.min(1, e.fill + dt / 0.5); u.uFill.value = ease.inOut(e.fill); u.uOwn.value = 0; this.beadsDirty = true; if (e.fill >= 1) { e.fill = null; u.uFill.value = 0; u.uOwn.value = 1; } }
    }
    this.tickBeads(it);
    // plasmids orbit the core
    let i = 0; const n = this.plasmids.size;
    for (const p of this.plasmids.values()) {
      const a = p.slot * TAU + t * 0.12, r = 1.95 + Math.sin(t * 0.9 + i * 2.1) * 0.05; p.g.position.set(Math.cos(a) * r, Math.sin(a) * r * 0.92, 0.75 + Math.sin(t * 1.3 + i) * 0.05); p.g.rotation.z = -t * 0.8 + i;
      const hov = this.hover?.kind === 'mut' && this.hover.id === p.id; p.hs = damp(p.hs, hov ? 1.25 : 1, 14, dt); p.kick = Math.max(0, (p.kick || 0) - dt * 2.5); p.g.scale.setScalar(p.hs * (1 + Math.sin(p.kick * Math.PI) * 0.5) * (n ? clamp((it - 0.5) / 0.3) : 1) + 0.0001); i++;
    }
    // selection ring
    const s = this.sel; let sp = null, sr = 1;
    if (s?.kind === 'node') { const nd = this.nodes.get(s.id); if (nd) { sp = nd.pos; sr = nd.pop.scale.x; } } else if (s?.kind === 'hub') { const h = this.hubs.find((x) => x.part.pk === s.pk); if (h) { sp = h.pos; sr = 1.7; } } else if (s?.kind === 'mut') { const p = this.plasmids.get(s.id); if (p) { sp = p.g.position; sr = 0.55; } } else if (s?.kind === 'core') { sp = V3(); sr = 1.95; }
    this.selRing.visible = !!sp; if (sp) { this.selRing.position.set(sp.x, sp.y, sp.z + 0.3); this.selRing.scale.setScalar(sr * (1 + (Math.floor(t * 4) % 2) * 0.04)); this.selRing.rotation.z = -t * 0.6; }
    for (const sh of this.shocks) { if (sh.t >= 1) continue; sh.t = Math.min(1, sh.t + dt / sh.life); const q = Math.floor(sh.t * 8) / 8; sh.m.scale.setScalar(lerp(sh.s0, sh.s1, ease.out(q))); sh.m.material.opacity = 1 - q; sh.m.rotation.z = q * 0.4; if (sh.t >= 1) sh.m.visible = false; }
  }
  tickBeads(it) {
    const bm = this.beads; if (!bm) return; const intro = it < 2.2, glint = this.t;
    if (!this.beadsDirty && !intro && !(Math.floor(glint * 8) !== this.bglint)) return; this.bglint = Math.floor(glint * 8); this.beadsDirty = false;
    const M = new THREE.Matrix4(), c = new THREE.Color(), lockC = new THREE.Color('#2e2a3c'), sc = V3();
    this.beadList.forEach((b, i) => {
      const e = b.e, u = e.u, lit = u.uOwn.value > 0.5 || (e.fill != null && b.u <= u.uFill.value);
      if (intro) { sc.setScalar(b.u <= u.uDraw.value ? b.size : 0.0001); M.compose(b.p, b.q, sc); bm.setMatrixAt(i, M); }
      if (lit) { const ph = (b.u * e.len * 0.85 - this.t * 0.75) % 1; c.set(e.part.col).multiplyScalar(((ph + 1) % 1) < 0.3 ? 2.2 : 1.05); } else if (e.state !== 'lock') c.set(e.part.col).multiplyScalar(0.32); else c.copy(lockC);
      bm.setColorAt(i, c);
    });
    if (intro) bm.instanceMatrix.needsUpdate = true; if (bm.instanceColor) bm.instanceColor.needsUpdate = true;
  }
  tickHover() {
    if (this.phase !== 'tree') { this.hover = null; return; }
    const h = this.onStage && !this.press?.moved && !this.dd ? this.pick(this.mx, this.my) : null, key = h ? h.kind + (h.id || h.pk || '') : '';
    if (key !== this.hoverKey) { this.hoverKey = key; if (h && h.kind !== 'core') sfx('ui_hover', { vol: 0.4, pitch: h.kind === 'hub' ? 0.8 : 1.1 }); }
    this.hover = h; this.ui.cursor?.classList.toggle('gn-hot', !!h || !!this.lastHov);
  }
  tickLabels() {
    if (!this.bw || !this.hubs) return; const fs = 9, it = this.phase === 'tree' ? this.it : 9, boxes = []; let mw = 0, mh = 0;
    // chromosome dial: names sit just outside the envelope, anchored radially (Circos style)
    for (const h of this.hubs) {
      const n = h.n ?? h.part.nodes.length, k = h.k ?? 0, done = n && k >= n, nm = shortName(h.part.P.name).toUpperCase();
      h.lab.set(`${nm}|${k}/${n}`, () => pixLabel([{ t: nm, s: fs, c: '#ffffff' }, { t: done ? 'COMPLETE' : `${k}/${n}`, s: fs, c: done ? '#ffe14a' : h.part.col }]));
      const th = h.part.th, c = Math.cos(th), sn = Math.sin(th), a = this.toBuf(V3(c * this.Rdial, sn * this.Rdial, 0)), w = h.lab.w, hh = h.lab.h; mw = Math.max(mw, w); mh = Math.max(mh, hh);
      boxes.push({ lab: h.lab, x: a.x - w / 2 + c * (w / 2), y: a.y - hh / 2 + sn * (hh / 2), w, h: hh, op: clamp((it - 0.75 - h.part.i * 0.03) / 0.2) });
    }
    for (let pass = 0; pass < 4; pass++) for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j], ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + 2, oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + 1; if (ox <= 0 || oy <= 0) continue;
      if (ox < oy * 2.5) { const d = (a.x < b.x ? -1 : 1) * ox / 2; a.x += d; b.x -= d; } else { const d = (a.y < b.y ? -1 : 1) * oy / 2; a.y += d; b.y -= d; }
    }
    const hb = this.hovBox, kx = innerWidth / this.bw, ky = innerHeight / this.bh, under = (b) => (this.obst || []).some((o) => b.x * kx < o.r && (b.x + b.w) * kx > o.l && innerHeight - (b.y + b.h) * ky < o.b && innerHeight - b.y * ky > o.t);
    for (const b of boxes) { if ((hb && b.x < hb.x + hb.w && b.x + b.w > hb.x && b.y < hb.y + hb.h && b.y + b.h > hb.y) || under(b)) b.op = 0; b.lab.at(b.x, b.y, b.op); }
    if (Math.abs(mw - (this.labMax?.w || 0)) > 1 || Math.abs(mh - (this.labMax?.h || 0)) > 1) { this.labMax = { w: mw, h: mh }; this.measure(); }
    // core label
    this.coreLab.set(`PH|${S.level}`, () => pixLabel([{ t: 'PHAGOO', s: fs, c: '#ffffff' }, { t: `LV ${S.level || 1}`, s: fs, c: '#ffe14a' }]));
    const cs = this.toBuf(V3(0, -1.5, 0.4)), near = this.pxR(V3(), 1) / (this.pix || 2) > 26; if (near && this.hover?.kind !== 'core') this.coreLab.at(cs.x - this.coreLab.w / 2, cs.y - this.coreLab.h, clamp((it - 0.2) / 0.2)); else this.coreLab.hide();
    // hover label: name + state above the thing
    const h = this.hover;
    if (h) {
      let name, sub, col, pos, r, out = null;
      if (h.kind === 'node') { const nd = h.nd, st = this.nodeState(nd); name = nd.n.name; sub = st.own ? 'EXPRESSED' : st.avail ? (st.afford ? 'READY - CLICK' : 'NEED RESOURCES') : 'LOCKED'; col = st.own ? nd.col : st.avail ? (st.afford ? '#ffe14a' : '#ffffff') : '#9a94a8'; pos = nd.pos; r = NODE_R * nd.pop.scale.x + 0.12; }
      else if (h.kind === 'hub') { const p = h.h.part; name = p.P.name; sub = `${h.h.k ?? 0}/${h.h.n ?? p.nodes.length} GENES`; col = p.col; pos = h.h.pos; r = 1.35; out = p.th; }
      else if (h.kind === 'core') { let tot = 0, got = 0; for (const nd of this.nodes.values()) { tot++; if (S.nodes?.[nd.id]) got++; } name = 'PHAGOO'; sub = `LV ${S.level || 1} - ${got}/${tot} GENES`; col = '#ffe14a'; pos = V3(); r = 1.45; }
      else { const d = MUTATIONS[h.id]; name = d.name; sub = `${d.type.toUpperCase()} - LV ${lvOf(h.id)}${h.p.eq ? ' - ON' : ''}`; col = h.p.col; pos = h.p.g.position; r = 0.45; }
      this.hovLab.set(`${name}|${sub}|${col}`, () => pixLabel([{ t: name.toUpperCase(), s: fs, c: '#ffffff' }, { t: sub, s: fs, c: col }]));
      const W = this.hovLab.w, Hh = this.hovLab.h; let x, y;
      if (out != null) { const c = Math.cos(out), sn = Math.sin(out), a = this.toBuf(V3(pos.x + c * r, pos.y + sn * r, pos.z + 0.4)); x = a.x - W / 2 + (c * W) / 2; y = a.y - Hh / 2 + (sn * Hh) / 2; } // hubs: push the label outward, away from the core
      else { const a = this.toBuf(V3(pos.x, pos.y + r, pos.z + 0.4)); x = a.x - W / 2; y = a.y + 2; }
      x = clamp(x, 2, this.bw - W - 2); y = clamp(y, 2, this.bh - Hh - 2); this.hovLab.at(x, y, 1); this.hovBox = { x, y, w: this.hovLab.w, h: this.hovLab.h };
    } else { this.hovLab.hide(); this.hovBox = null; }
  }
  tickDom(dt) {
    if (!this.anim?.length) return; const f = Math.floor(this.t * 8) % 8; if (f === this.animF) return; this.animF = f;
    for (const im of this.anim) { const n = im.dataset.anim; if (n && hasIcon(n)) im.src = iconURL(n, 80, f); }
  }

  // ================================================================ render (chained into engine.portrait)
  render(r) {
    if (!this.phase || !this.built) return;
    if (this.phase === 'dive') { this.prevPortrait?.render?.(r); return; }
    if (this.paintFx) for (const [k, u] of engine.paint.uniforms) { const mine = this.paintFx.uniforms.get(k); if (!mine) continue; const v = u.value; if (typeof v === 'number' || typeof v === 'boolean') mine.value = v; else if (v?.isColor || v?.isVector2 || v?.isVector3 || v?.isVector4) mine.value.copy(v); }
    this.composer.render(engine.realDt); r.setRenderTarget(null); r.clearDepth(); r.render(this.lscene, this.lcam);
  }
}
if (typeof window !== 'undefined') window.__GenomeScreen = GenomeScreen;
