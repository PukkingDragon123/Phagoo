// CELL CLINIC — the TAB screen as a goofy, fully 3D doctor's office (replaces the flat UpgradeScreen panel; same API).
// In-world intro: PHAGOO whips out a magnifying glass, his eye balloons in the lens, the pupil dilates into a portal and the
// camera dives through it. Inside: corkboard skill tree (left), PHAGOO on the exam table (center), gene lab with jelly mutation
// blobs, petri-dish slots and a gene splicer (right), resource jars on the shelf. Everything lives in-scene; the DOM is one tag.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, VignetteEffect, ToneMappingEffect, ToneMappingMode, NoiseEffect, BlendFunction } from 'postprocessing';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { DEF } from './icons3d.js';
import { CellModel } from '../entities/cellModel.js';
import { applyLook, updateLook } from '../entities/look.js';
import { S, bus, slots, stats, buyNode, canAfford, pay, equip, addMutation, expFor } from '../game/state.js';
import { PARTS, MUTATIONS, MERGES } from '../game/data.js';
import { cellMaterial, fleshMaterial, upgradeMaterial } from '../gfx/materials.js';
import { part, partInPlace, has } from '../gfx/assets.js';
import { clamp, damp, lerp, rand, ease, TAU } from '../core/math.js';
import audio from '../audio/audio.js';
import './clinic.css';

// ---------------------------------------------------------------- constants & tiny utils
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const bump = (a, b, x) => (x <= a || x >= b ? 0 : Math.sin(((x - a) / (b - a)) * Math.PI));
const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const cssVar = (n, d) => { try { return getComputedStyle(document.documentElement).getPropertyValue(n).trim() || d; } catch { return d; } };
const DISP = () => cssVar('--disp', 'serif'), BODY = () => cssVar('--body', 'sans-serif');
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctex = (c, rep) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t; };
const rbox = (w, h, d, r = 0.06, s = 3) => new RoundedBoxGeometry(w, h, d, s, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
const have = (k) => (k === 'glucose' ? S.glucose : S.mats[k] || 0);
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
const MAT_NAME = { glucose: 'Glucose', protein: 'Protein', lipid: 'Lipid', enzyme: 'Enzyme' };
const MAT_FLAVOR = { glucose: 'Sugar! The currency of evolution.', protein: 'Building blocks for beefier body parts.', lipid: 'Fatty goodness for membranes & shields.', enzyme: 'Rare catalysts. Handle with care!' };
const TAB_LABEL = { membrane: 'Membrane', arms: 'Arms', shield: 'Shield', stomach: 'Vacuole', nucleus: 'Nucleus', flagella: 'Swim' };
const FOLDER = { membrane: '#ffd3e1', arms: '#ffe2b8', shield: '#cdeeff', stomach: '#d9f6c8', nucleus: '#e6d8ff', flagella: '#fff1ad' };
const NODE_ICON = { mem1: 'part_membrane', mem2: 'thick_membrane', mem3: 'lipid', mem4: 'regen', arm1: 'punch', arm2: 'stretch_punch', arm3: 'chain_combo', arm4: 'part_arms', sh1: 'shield', sh2: 'part_shield', sh3: '#parry', st1: 'enzyme', st2: 'engulf', st3: 'part_stomach', nu1: '#dna_a', nu2: '#dna_p', nu3: '#dna_a', nu4: '#dna_p', nu5: '#nerd', fl1: 'part_flagella', fl2: 'spin_push', fl3: 'swim_boost' };
const ANCHORS = { membrane: [0.98, 0.42, 0.25], arms: [1.45, -0.4, 0.4], shield: [-1.1, -0.05, 0.55], stomach: [0.18, -0.42, 0.85], nucleus: [-0.1, 0.25, 0.9], flagella: [-1.25, -0.3, -0.2] };
const KEYS = ['Q', '2', '3'], ROMAN = ['I', 'II', 'III'];
const INK = '#2a1c33', RED = '#d0213a', GOLD = '#b8860b';

// layout (world units). Camera looks down -z; back wall at WALL.
const FLOOR = -3.3, WALL = -3.0;
const BOARD = { x: -4.25, y: 0.1, z: -1.05, ry: 0.2, w: 4.7, h: 5.6 };
const TABLE = { x: 0, z: 0.35, top: FLOOR + 1.38 };
const BENCH = { x: 4.45, z: 0.05, ry: -0.16, tilt: 0.72 };
const STOOL = { x: 1.95, z: 0.95 };
const DISH_U = [-0.78, 0.44, 1.66], ROW_V = { active: 2.42, passive: 1.44 }, TRAY_V = 0.48;
const WORLD_END = 1.25; // in-world intro length (s)

// ---------------------------------------------------------------- painted canvas helpers
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function paperBG(g, w, h, { color = '#fbf4e6', seed = 1, torn = 0, ruled = 0, shade = 0.22, x = 0, y = 0 } = {}) {
  const R = mulberry(seed); g.save(); g.translate(x, y); g.beginPath(); const st = 9;
  g.moveTo(0, torn * R()); for (let i = st; i < w; i += st) g.lineTo(i, torn * R()); g.lineTo(w, torn * R());
  for (let j = st; j < h; j += st) g.lineTo(w - torn * 0.3 * R(), j);
  g.lineTo(w, h - torn * R()); for (let i = w - st; i > 0; i -= st) g.lineTo(i, h - torn * R()); g.lineTo(0, h - torn * R());
  for (let j = h - st; j > 0; j -= st) g.lineTo(torn * 0.3 * R(), j);
  g.closePath(); g.fillStyle = color; g.fill(); g.clip();
  for (let i = 0; i < (w * h) / 70; i++) { g.fillStyle = R() < 0.5 ? `rgba(120,85,50,${0.03 + R() * 0.05})` : `rgba(255,255,255,${0.06 + R() * 0.08})`; g.fillRect(R() * w, R() * h, 1 + R() * 3, 1 + R() * 1.2); }
  if (ruled) { g.strokeStyle = 'rgba(90,140,220,0.25)'; g.lineWidth = 1.5; for (let j = ruled * 1.7; j < h; j += ruled) { g.beginPath(); g.moveTo(0, j); g.lineTo(w, j); g.stroke(); } g.strokeStyle = 'rgba(230,80,90,0.3)'; g.beginPath(); g.moveTo(w * 0.075, 0); g.lineTo(w * 0.075, h); g.stroke(); }
  if (shade) { const gr = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.hypot(w, h) * 0.6); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(110,70,30,${shade})`); g.fillStyle = gr; g.fillRect(0, 0, w, h); }
  g.restore();
}
// hand-lettered text: per-glyph jitter so it looks written, auto-shrinks to fit maxW
function hand(g, text, x, y, { size = 30, font, color = INK, align = 'center', maxW = 1e9, weight = 700, jitter = 1, seed } = {}) {
  text = String(text); const fam = font || DISP(); let s = size; const set = () => (g.font = `${weight} ${s}px ${fam}`); set();
  const width = () => { let w = 0; for (const ch of text) w += g.measureText(ch).width; return w; };
  let w = width(); while (w > maxW && s > 9) { s -= 1; set(); w = width(); }
  const R = mulberry(seed ?? hashStr(text)); let cx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  g.fillStyle = color; g.textBaseline = 'middle'; g.textAlign = 'left';
  for (const ch of text) { const cw = g.measureText(ch).width; g.save(); g.translate(cx + cw / 2, y + (R() - 0.5) * s * 0.07 * jitter); g.rotate((R() - 0.5) * 0.1 * jitter); g.fillText(ch, -cw / 2, 0); g.restore(); cx += cw; }
  return w;
}
function wrapLines(g, text, maxW) { const out = []; let cur = ''; for (const w of String(text).split(' ')) { const t = cur ? cur + ' ' + w : w; if (g.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out; }
// little hand-drawn resource doodles (match the paper look better than gilded icon cards)
function glyph(g, k, x, y, s) {
  g.save(); g.translate(x, y); g.lineJoin = 'round'; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, s * 0.08); g.strokeStyle = '#3a2430';
  if (k === 'glucose') { const a = s * 0.42; g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -a); g.lineTo(a, -a * 0.5); g.lineTo(0, 0); g.lineTo(-a, -a * 0.5); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#e8dcc4'; g.beginPath(); g.moveTo(-a, -a * 0.5); g.lineTo(0, 0); g.lineTo(0, a); g.lineTo(-a, a * 0.5); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#cbb89a'; g.beginPath(); g.moveTo(a, -a * 0.5); g.lineTo(0, 0); g.lineTo(0, a); g.lineTo(a, a * 0.5); g.closePath(); g.fill(); g.stroke(); }
  else if (k === 'protein') { g.strokeStyle = '#3a2430'; g.lineWidth = s * 0.3; g.beginPath(); for (let i = 0; i <= 20; i++) { const t = i / 20; g.lineTo((t - 0.5) * s * 0.9, Math.sin(t * TAU * 1.5) * s * 0.22); } g.stroke(); g.strokeStyle = '#ff7a9a'; g.lineWidth = s * 0.18; g.stroke(); g.fillStyle = '#ffd36b'; for (const t of [0.2, 0.55, 0.85]) { g.beginPath(); g.arc((t - 0.5) * s * 0.9, Math.sin(t * TAU * 1.5) * s * 0.22, s * 0.09, 0, TAU); g.fill(); } }
  else if (k === 'lipid') { g.fillStyle = '#ffd04a'; g.beginPath(); g.moveTo(0, -s * 0.45); g.bezierCurveTo(s * 0.45, -s * 0.05, s * 0.38, s * 0.42, 0, s * 0.42); g.bezierCurveTo(-s * 0.38, s * 0.42, -s * 0.45, -s * 0.05, 0, -s * 0.45); g.fill(); g.stroke(); g.fillStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.ellipse(-s * 0.1, s * 0.08, s * 0.07, s * 0.12, 0.4, 0, TAU); g.fill(); }
  else if (k === 'enzyme') { const P = [[0, 0, 0.2, '#5cc8ff'], [0.3, -0.22, 0.13, '#ffffff'], [-0.3, -0.18, 0.14, '#ff7aa0'], [0.05, 0.33, 0.14, '#9aff8a']]; for (const p of P.slice(1)) { g.beginPath(); g.moveTo(0, 0); g.lineTo(p[0] * s, p[1] * s); g.stroke(); } for (const p of P) { g.fillStyle = p[3]; g.beginPath(); g.arc(p[0] * s, p[1] * s, p[2] * s, 0, TAU); g.fill(); g.stroke(); } }
  g.restore();
}
// per-part doodles for folder tabs
function partDoodle(g, k, x, y, s) {
  g.save(); g.translate(x, y); g.lineWidth = s * 0.07; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = INK;
  const blob = (r, fill) => { g.fillStyle = fill; g.beginPath(); for (let i = 0; i <= 24; i++) { const a = (i / 24) * TAU, rr2 = r * (1 + Math.sin(a * 7) * 0.05); g.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2); } g.fill(); g.stroke(); };
  if (k === 'membrane') { blob(s * 0.42, '#fbf6ff'); g.fillStyle = INK; for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * s * 0.13, -s * 0.05, s * 0.04, s * 0.055, 0, 0, TAU); g.fill(); } g.beginPath(); g.arc(0, s * 0.06, s * 0.12, 0.2, Math.PI - 0.2); g.stroke(); }
  else if (k === 'arms') { g.fillStyle = '#fbf6ff'; rr(g, -s * 0.32, -s * 0.2, s * 0.64, s * 0.46, s * 0.16); g.fill(); g.stroke(); for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(-s * 0.14 + i * s * 0.14, -s * 0.2); g.lineTo(-s * 0.14 + i * s * 0.14, -s * 0.02); g.stroke(); } g.beginPath(); g.moveTo(-s * 0.1, s * 0.26); g.lineTo(-s * 0.1, s * 0.45); g.moveTo(s * 0.1, s * 0.26); g.lineTo(s * 0.1, s * 0.45); g.stroke(); }
  else if (k === 'shield') { g.fillStyle = '#9fe0ff'; g.beginPath(); g.moveTo(0, -s * 0.42); g.quadraticCurveTo(s * 0.38, -s * 0.36, s * 0.36, -s * 0.05); g.quadraticCurveTo(s * 0.3, s * 0.3, 0, s * 0.44); g.quadraticCurveTo(-s * 0.3, s * 0.3, -s * 0.36, -s * 0.05); g.quadraticCurveTo(-s * 0.38, -s * 0.36, 0, -s * 0.42); g.fill(); g.stroke(); g.fillStyle = 'rgba(255,255,255,0.7)'; g.beginPath(); g.ellipse(-s * 0.12, -s * 0.12, s * 0.06, s * 0.14, 0.3, 0, TAU); g.fill(); }
  else if (k === 'stomach') { blob(s * 0.4, '#d8ffd0'); g.fillStyle = '#b8ff60'; for (const [a, b] of [[-0.08, 0.02], [0.08, 0.04], [0, -0.1], [0.02, 0.14]]) { g.beginPath(); g.arc(a * s, b * s, s * 0.09, 0, TAU); g.fill(); g.stroke(); } }
  else if (k === 'nucleus') { blob(s * 0.4, '#c8a8ff'); g.strokeStyle = '#6a3aa0'; g.lineWidth = s * 0.05; g.beginPath(); for (let i = 0; i <= 20; i++) { const t = i / 20; g.lineTo((t - 0.5) * s * 0.5, Math.sin(t * TAU) * s * 0.12); } g.stroke(); g.beginPath(); for (let i = 0; i <= 20; i++) { const t = i / 20; g.lineTo((t - 0.5) * s * 0.5, -Math.sin(t * TAU) * s * 0.12); } g.stroke(); }
  else if (k === 'flagella') { g.fillStyle = '#fbf6ff'; g.beginPath(); g.arc(s * 0.2, 0, s * 0.22, 0, TAU); g.fill(); g.stroke(); g.beginPath(); for (let i = 0; i <= 24; i++) { const t = i / 24; g.lineTo(-t * s * 0.55, Math.sin(t * TAU * 1.5) * s * 0.12); } g.stroke(); }
  g.restore();
}
function stampMark(g, x, y, s, rot, text = 'APPROVED', color = RED) {
  g.save(); g.translate(x, y); g.rotate(rot); g.globalAlpha = 0.85; g.strokeStyle = color; g.fillStyle = color; g.lineWidth = s * 0.11;
  rr(g, -s * 2.35, -s * 0.58, s * 4.7, s * 1.16, s * 0.22); g.stroke(); rr(g, -s * 2.1, -s * 0.4, s * 4.2, s * 0.8, s * 0.12); g.lineWidth = s * 0.04; g.stroke();
  g.font = `900 ${s * 0.66}px ${DISP()}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, s * 0.04);
  const R = mulberry(hashStr(text) + 3); g.globalAlpha = 0.7; g.fillStyle = '#fbf3e4'; for (let i = 0; i < 55; i++) g.fillRect(-s * 2.3 + R() * s * 4.6, -s * 0.55 + R() * s * 1.1, 1 + R() * 2.5, 1 + R() * 2);
  g.restore();
}

// ---------------------------------------------------------------- painted room textures (cached, tileable)
const TX = {};
function tile9(W, H, f) { for (const ox of [-W, 0, W]) for (const oy of [-H, 0, H]) f(ox, oy); }
function strokes(g, W, H, n, R, col, { w0 = 4, w1 = 14, l0 = 20, l1 = 80, flat = 0.4 } = {}) {
  for (let i = 0; i < n; i++) { const x = R() * W, y = R() * H, l = l0 + R() * (l1 - l0), a = (R() - 0.5) * 0.7, lw = w0 + R() * (w1 - w0), c = col(R), bend = (R() - 0.5) * lw;
    g.strokeStyle = c; g.lineWidth = lw; g.lineCap = 'round'; tile9(W, H, (ox, oy) => { g.beginPath(); g.moveTo(x + ox, y + oy); g.quadraticCurveTo(x + ox + l * 0.5, y + oy + bend, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l * flat); g.stroke(); }); }
}
function wallTex() {
  if (TX.wall) return TX.wall; const W = 512, c = cv(W, W), g = c.getContext('2d'), R = mulberry(11);
  g.fillStyle = '#a6d6c6'; g.fillRect(0, 0, W, W);
  strokes(g, W, W, 650, R, (R) => `hsla(${150 + R() * 30},${30 + R() * 25}%,${64 + R() * 20}%,${0.07 + R() * 0.09})`, { w0: 10, w1: 30, l0: 40, l1: 130, flat: 0.25 });
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const x = i * 128 + (j % 2) * 64 + 32, y = j * 128 + 40; g.save(); g.translate(x, y); g.rotate((R() - 0.5) * 0.4); g.fillStyle = 'rgba(255,255,255,0.42)'; rr(g, -13, -4.5, 26, 9, 4); g.fill(); rr(g, -4.5, -13, 9, 26, 4); g.fill(); g.restore();
    g.fillStyle = 'rgba(255,236,246,0.35)'; g.beginPath(); g.arc(x + 64 > W ? x - 64 : x + 64, y + 64 > W ? y - 64 : y + 64, 5, 0, TAU); g.fill();
  }
  return (TX.wall = ctex(c, [9, 3]));
}
function floorTex() {
  if (TX.floor) return TX.floor; const W = 512, c = cv(W, W), g = c.getContext('2d'), R = mulberry(5);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
    const odd = (i + j) % 2, x = i * 128, y = j * 128; g.fillStyle = odd ? `hsl(${350 + R() * 8},${55 + R() * 10}%,${78 + R() * 4}%)` : `hsl(${38 + R() * 6},${55 + R() * 10}%,${90 + R() * 3}%)`; g.fillRect(x, y, 128, 128);
    g.save(); rr(g, x, y, 128, 128, 6); g.clip(); for (let k = 0; k < 26; k++) { g.strokeStyle = `rgba(${R() < 0.5 ? '255,255,255' : '160,90,80'},${0.05 + R() * 0.07})`; g.lineWidth = 6 + R() * 14; g.lineCap = 'round'; const sx = x + R() * 128, sy = y + R() * 128; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + 20 + R() * 50, sy + (R() - 0.5) * 18); g.stroke(); }
    if (R() < 0.6) { g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 7; g.beginPath(); g.moveTo(x + 18, y + 40); g.lineTo(x + 44, y + 16); g.stroke(); }
    g.restore();
  }
  g.strokeStyle = 'rgba(110,60,55,0.45)'; g.lineWidth = 5; for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(k * 128, 0); g.lineTo(k * 128, W); g.stroke(); g.beginPath(); g.moveTo(0, k * 128); g.lineTo(W, k * 128); g.stroke(); }
  return (TX.floor = ctex(c, [8, 4]));
}
function corkTex() {
  if (TX.cork) return TX.cork; const W = 512, c = cv(W, W), g = c.getContext('2d'), R = mulberry(3);
  g.fillStyle = '#c98e57'; g.fillRect(0, 0, W, W);
  strokes(g, W, W, 160, R, (R) => `rgba(${R() < 0.5 ? '120,70,30' : '240,190,130'},${0.08 + R() * 0.08})`, { w0: 20, w1: 50, l0: 10, l1: 40 });
  for (let i = 0; i < 9000; i++) { const d = R() < 0.55; g.fillStyle = d ? `rgba(95,55,25,${0.2 + R() * 0.35})` : `rgba(245,200,140,${0.2 + R() * 0.35})`; const s = 1 + R() * (d ? 3 : 2.2); g.beginPath(); g.ellipse(R() * W, R() * W, s, s * (0.5 + R() * 0.5), R() * 3, 0, TAU); g.fill(); }
  return (TX.cork = ctex(c, [2, 2.4]));
}
function woodTex() {
  if (TX.wood) return TX.wood; const W = 256, c = cv(W, W), g = c.getContext('2d'), R = mulberry(9);
  g.fillStyle = '#c4824c'; g.fillRect(0, 0, W, W);
  for (let i = 0; i < 46; i++) { const y0 = R() * W, amp = 2 + R() * 6, f = 0.02 + R() * 0.03, ph = R() * 9; g.strokeStyle = `rgba(${R() < 0.6 ? '110,55,25' : '235,170,110'},${0.15 + R() * 0.2})`; g.lineWidth = 1 + R() * 3; tile9(W, W, (ox, oy) => { g.beginPath(); for (let x = -4; x <= W + 4; x += 6) g.lineTo(x + ox, y0 + oy + Math.sin(x * f + ph) * amp); g.stroke(); }); }
  return (TX.wood = ctex(c, [1, 1]));
}
function panelTex() {
  if (TX.panel) return TX.panel; const W = 256, H = 128, c = cv(W, H), g = c.getContext('2d'), R = mulberry(21);
  g.fillStyle = '#f5c7b4'; g.fillRect(0, 0, W, H); strokes(g, W, H, 90, R, (R) => `rgba(${R() < 0.5 ? '255,235,220' : '200,120,100'},${0.07 + R() * 0.07})`, { w0: 6, w1: 18, l0: 30, l1: 90, flat: 0.2 });
  g.strokeStyle = 'rgba(150,80,70,0.45)'; g.lineWidth = 4; rr(g, 22, 18, W - 44, H - 36, 10); g.stroke(); g.strokeStyle = 'rgba(255,245,235,0.6)'; g.lineWidth = 3; rr(g, 26, 22, W - 52, H - 44, 8); g.stroke();
  return (TX.panel = ctex(c, [16, 1]));
}
let _glow, _star;
function glowTex() { if (_glow) return _glow; const c = cv(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,0.4)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return (_glow = new THREE.CanvasTexture(c)); }
function starTex() { if (_star) return _star; const c = cv(64, 64), g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 22); r.addColorStop(0, 'rgba(255,255,255,0.9)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU - Math.PI / 2, rad = i % 2 ? 6 : 30; g.lineTo(32 + Math.cos(a) * rad, 32 + Math.sin(a) * rad); } g.fill(); return (_star = new THREE.CanvasTexture(c)); }

// ---------------------------------------------------------------- materials (built on the game's shared materials so restyles propagate)
function paint({ color = 0xffffff, map = null, rough = 0.75, sheen = 0xffffff, sheenK = 0.25, clear = 0, metal = 0, emissive = 0x000000, emissiveK = 1, emissiveMap = null, wobble = 0, alphaTest = 0, side } = {}) {
  const m = fleshMaterial({ color, rough, sheen, emissive, wobble });
  m.map = map; m.normalMap = null; m.clearcoat = clear; m.sheen = sheenK; m.metalness = metal; m.emissiveIntensity = emissiveK; m.envMapIntensity = 0.7;
  if (emissiveMap) m.emissiveMap = emissiveMap; if (alphaTest) m.alphaTest = alphaTest; if (side) m.side = side; return m;
}
function glassMat({ color = 0xeaf6ff, sheen = 0xbfe8ff, opacity = 0.3, core = 0.06 } = {}) {
  const m = cellMaterial({ color, sheen, opacity, core, wobble: 0, rough: 0.06 }); m.map = null; m.normalMap = null; m.depthWrite = false; m.envMapIntensity = 1.6; return m;
}
const OUTLINE = {};
function outlineMat(w = 0.022, color = 0x3a2030) {
  const k = w + ':' + color; if (OUTLINE[k]) return OUTLINE[k];
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normalize(normal) * ${w.toFixed(4)};`); };
  m.customProgramCacheKey = () => 'ck_outline_' + w.toFixed(4); return (OUTLINE[k] = m);
}
function mesh(geo, mat, { pos, rot, scale, cast = true, recv = true, outline = 0, parent } = {}) {
  const o = new THREE.Mesh(geo, mat); if (pos) o.position.set(...pos); if (rot) o.rotation.set(...rot); if (scale != null) Array.isArray(scale) ? o.scale.set(...scale) : o.scale.setScalar(scale);
  o.castShadow = cast; o.receiveShadow = recv; if (outline) { const ol = new THREE.Mesh(geo, outlineMat(outline)); ol.castShadow = false; ol.raycast = () => {}; o.add(ol); }
  parent?.add(o); return o;
}
const glowSprite = (color, s, op = 1) => { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); m.scale.setScalar(s); m.raycast = () => {}; return m; };
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
// a GLB prop from the (optional) clinic_room file, fitted into the fallback's box; else the procedural fallback
function glbOr(name, size, fallback, stretch = false) {
  if (!has('clinic_room', name)) return fallback();
  const o = part('clinic_room', name); o.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.6, sheen: 0xffffff }); c.castShadow = c.receiveShadow = true; } });
  const b = new THREE.Box3().setFromObject(o), sz = b.getSize(V()), k = Math.min(size[0] / Math.max(1e-3, sz.x), size[1] / Math.max(1e-3, sz.y), size[2] / Math.max(1e-3, sz.z));
  const g = new THREE.Group(); if (stretch) { const ks = V(size[0] / Math.max(1e-3, sz.x), size[1] / Math.max(1e-3, sz.y), k); o.scale.multiply(ks); o.position.copy(b.getCenter(V()).multiply(ks).multiplyScalar(-1)); } else { o.scale.multiplyScalar(k); o.position.copy(b.getCenter(V()).multiplyScalar(-k)); } g.add(o); g.userData.glb = true; return g;
}

// ---------------------------------------------------------------- 3D icon models (icons3d builders + a few custom ones)
function dnaModel(c1, c2) {
  const root = new THREE.Group(), m1 = fleshMaterial({ color: c1, rough: 0.3, wobble: 0.01 }), m2 = fleshMaterial({ color: c2, rough: 0.35, wobble: 0.01 }), mw = fleshMaterial({ color: 0xffffff, rough: 0.3, wobble: 0 });
  const A = [], B = []; for (let i = 0; i <= 48; i++) { const t = i / 48, a = t * TAU * 1.4, y = (t - 0.5) * 2.4; A.push(V(Math.cos(a) * 0.5, y, Math.sin(a) * 0.5)); B.push(V(Math.cos(a + Math.PI) * 0.5, y, Math.sin(a + Math.PI) * 0.5)); }
  root.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(A), 96, 0.1, 10), m1), new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(B), 96, 0.1, 10), m1));
  for (let i = 3; i < 48; i += 5) { const a = A[i], b = B[i], d = a.distanceTo(b), c = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, d, 8), (i / 5) % 2 ? m2 : mw); c.position.copy(a).add(b).multiplyScalar(0.5); c.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); root.add(c); }
  root.rotation.z = 0.4; const spin = new THREE.Group(); spin.add(root); return { root: spin, frame: (u) => (root.rotation.y = u * TAU) };
}
function nerdModel() { // Fast Learner: a nucleus in a graduation cap and round specs
  const root = new THREE.Group(); const n = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 4), cellMaterial({ color: 0xc8a8ff, sheen: 0x8a60e0, opacity: 0.98, core: 0.9, wobble: 0.05 })); n.material.userData.u.uGlow.value = 0.3; n.material.userData.u.uGlowC.value.set(0xc080ff); root.add(n);
  const dark = fleshMaterial({ color: 0x2a2040, rough: 0.5 }), gold = fleshMaterial({ color: 0xffc847, rough: 0.3 }); gold.metalness = 0.6;
  const cap = new THREE.Group(); cap.add(new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 1.3), dark)); const sk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.32, 24), dark); sk.position.y = -0.18; cap.add(sk);
  const tas = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 6), gold); tas.position.set(0.55, -0.24, 0.55); cap.add(tas); const knob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), gold); knob.position.set(0.55, -0.52, 0.55); cap.add(knob);
  cap.rotation.set(0.15, 0.6, -0.12); cap.position.y = 0.72; root.add(cap);
  const rim = fleshMaterial({ color: 0x3a2030, rough: 0.4 }); for (const s of [-1, 1]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.035, 8, 24), rim); r.position.set(s * 0.24, 0.08, 0.7); root.add(r); const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), fleshMaterial({ color: 0x120a12 })); e.scale.z = 0.4; e.position.set(s * 0.24, 0.08, 0.72); root.add(e); }
  const br = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 6).rotateZ(Math.PI / 2), rim); br.position.set(0, 0.1, 0.72); root.add(br);
  return { root, frame: (u) => { root.rotation.y = Math.sin(u * TAU) * 0.3; n.material.userData.u.uTime.value = u * 6; } };
}
function parryModel() {
  const root = new THREE.Group(); const s = new THREE.Mesh(new THREE.SphereGeometry(1.1, 36, 18, 0, TAU, 0, 0.85), cellMaterial({ color: 0xe8f6ff, sheen: 0x9fe8ff, opacity: 0.7, core: 0.3, wobble: 0.01 })); s.material.side = THREE.DoubleSide; s.material.userData.u.uGlow.value = 0.45; s.material.userData.u.uGlowC.value.set(0x9fe8ff); s.rotation.x = Math.PI / 2; root.add(s);
  const st = new THREE.Group(), y = new THREE.MeshBasicMaterial({ color: 0xffe080, toneMapped: false }); for (let i = 0; i < 10; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.07, i % 2 ? 0.5 : 0.85, 6), y); const a = (i / 10) * TAU; c.position.set(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0); c.rotation.z = a - Math.PI / 2; st.add(c); } st.position.set(0.45, 0.45, 0.6); root.add(st); st.add(glowSprite(0xffe080, 1.6, 0.8));
  const red = fleshMaterial({ color: 0xff3050, rough: 0.3 }); const bar = new THREE.Mesh(rbox(0.16, 0.55, 0.16, 0.06), red); bar.position.set(-0.35, 0.1, 0.75); root.add(bar); const dot = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), red); dot.position.set(-0.35, -0.32, 0.75); root.add(dot);
  return { root, frame: (u) => { st.rotation.z = u * TAU * 0.25; st.scale.setScalar(0.85 + Math.sin(u * TAU * 2) * 0.15); } };
}
const CUSTOM = { '#dna_a': () => dnaModel(0xff7aa0, 0xffd0dc), '#dna_p': () => dnaModel(0xa98bff, 0xe4d8ff), '#nerd': nerdModel, '#parry': parryModel };
// Build a DEF/custom model, normalised to unit radius and turned to its icon view. frame(u) animates.
function iconModel(name) {
  let res = null;
  try { res = CUSTOM[name]?.() ?? DEF?.[name]?.[1]?.(); } catch (e) { console.warn('clinic icon', name, e); }
  if (!res) res = { root: new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 3), fleshMaterial({ color: 0xffb0c8, rough: 0.35 })) };
  try { res.frame?.(0); } catch {}
  res.root.traverse((o) => { o.castShadow = false; if (o.isInstancedMesh && o.material?.userData?.u?.uShells) { o.count = Math.min(o.count, 12); o.material.userData.u.uShells.value = o.count; } if (o.isMesh || o.isSprite) o.raycast = () => {}; });
  res.root.updateMatrixWorld(true); const sph = new THREE.Box3().setFromObject(res.root).getBoundingSphere(new THREE.Sphere());
  const holder = new THREE.Group(), inner = new THREE.Group(); holder.add(inner); inner.add(res.root); res.root.position.sub(sph.center);
  const v = res.view || {}; inner.rotation.set(v.pitch ?? 0.12, -(v.yaw ?? 0.12), 0); inner.scale.setScalar(1 / Math.max(0.05, sph.radius * (v.pad ?? 1) * 0.95));
  let acc = 1, u = Math.random();
  return { obj: holder, tick(dt, speed = 1) { acc += dt; if (acc < 1 / 14) return; u = (u + acc * 0.45 * speed) % 1; acc = 0; try { res.frame?.(u); } catch {} } };
}
// grey-out (locked) without permanently changing shared materials
function greyify(root, on) {
  root.traverse((o) => {
    const m = o.material; if (!m || Array.isArray(m) || o.userData.noGrey) return; const u = m.userData?.u;
    if (u?.uTintA) { if (o.userData._g == null) o.userData._g = u.uGlow?.value ?? 0; u.uTintA.value = on ? 1 : 0; u.uTintC.value.set(on ? 0x5e5a66 : 0xffffff); if (u.uGlow) u.uGlow.value = on ? 0 : o.userData._g; }
    else if (m.color) { if (!o.userData._c) { if (!o.userData._own) { o.material = m.clone(); o.userData._own = true; } o.userData._c = { c: o.material.color.clone(), e: o.material.emissive?.clone(), op: o.material.opacity }; } const M = o.material; if (on) { const l = (M.color.r * 0.3 + M.color.g * 0.5 + M.color.b * 0.2) * 0.45; M.color.setRGB(l, l, l * 1.05); M.emissive?.setRGB(0, 0, 0); if (M.blending === THREE.AdditiveBlending) M.opacity = o.userData._c.op * 0.15; } else { M.color.copy(o.userData._c.c); if (o.userData._c.e) M.emissive.copy(o.userData._c.e); M.opacity = o.userData._c.op; } }
  });
}

// ---------------------------------------------------------------- the magnifying glass (GLB 'magnifying_glass' or procedural)
const LENS_VS = `uniform float uR; varying vec2 vL; void main(){ vL = position.xy / uR; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const LENS_FS = `
uniform sampler2D tPortal; uniform vec2 uRes, uC, uLook; uniform float uEye, uPortal, uBlink, uHi, uDist, uTime, uWhite; varying vec2 vL;
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
void main(){
  vec2 p = vL; float r = length(p);
  vec3 col = vec3(0.78, 0.9, 1.0); float a = 0.1 + 0.5 * pow(r, 5.0);
  // the magnified eye: fluffy membrane + PHAGOO's giant dot eye
  float fur = vn(p * 9.0 + uTime * 0.3) * 0.55 + vn(p * 26.0 - uTime * 0.2) * 0.45;
  vec3 skin = mix(vec3(0.8, 0.76, 0.93), vec3(1.0, 0.98, 1.0), 0.45 + 0.55 * fur);
  vec2 ec = vec2(-0.02, -0.05) + uLook * 0.1; vec3 ink = vec3(0.04, 0.025, 0.045);
  float ed = length((p - ec) / vec2(0.5, 0.6)); float eye = smoothstep(1.0, 0.95, ed);
  vec3 ecol = mix(skin, ink, eye);
  float gl = smoothstep(0.17, 0.14, length(p - ec - vec2(-0.17, 0.25))) + smoothstep(0.075, 0.055, length(p - ec - vec2(0.15, -0.2)));
  ecol = mix(ecol, vec3(1.0), clamp(gl, 0.0, 1.0) * eye * (1.0 - uPortal));
  float lidY = mix(0.78, -0.6, uBlink), lp = p.y + 0.35 * p.x * p.x;
  ecol = mix(ecol, skin * 0.97, smoothstep(lidY - 0.015, lidY + 0.015, lp));
  ecol = mix(ecol, ink, smoothstep(0.035, 0.0, abs(lp - lidY)) * step(0.02, uBlink) * smoothstep(0.62, 0.5, abs(p.x)));
  col = mix(col, ecol, uEye); a = mix(a, 1.0, uEye);
  // the pupil dilates into a portal onto the clinic (screen-space, so it lines up exactly when the lens fills the view)
  float pr = uPortal * 2.1; float pd = length((p - ec) / vec2(1.0, 1.15));
  float pm = smoothstep(pr, pr - 0.04, pd) * step(0.001, uPortal);
  vec2 suv = gl_FragCoord.xy / uRes; vec2 dd = suv - uC; suv = uC + dd * (1.0 - 0.22 * uDist * (1.0 - r * r));
  vec3 pc = vec3(texture2D(tPortal, suv + dd * 0.012 * uDist).r, texture2D(tPortal, suv).g, texture2D(tPortal, suv - dd * 0.012 * uDist).b);
  float ring = smoothstep(0.06, 0.0, abs(pd - pr + 0.03)) * (1.0 - smoothstep(1.0, 1.7, pr)) * step(0.001, uPortal);
  col = mix(col, pc, pm); col = mix(col, ink, ring * uEye); a = max(a, pm);
  float hl = smoothstep(0.08, 0.0, abs(r - 0.8)) * smoothstep(0.2, 0.8, dot(normalize(p + 1e-4), normalize(vec2(-0.6, 0.8))));
  float dot1 = smoothstep(0.1, 0.06, length(p - vec2(-0.42, 0.44)));
  col += (hl * 0.6 + dot1 * 0.8) * uHi; col *= 1.0 - 0.28 * smoothstep(0.8, 1.0, r) * uDist;
  col = mix(col, vec3(2.2, 2.1, 1.95), uWhite); a = max(a, uWhite);
  gl_FragColor = vec4(col, a);
}`;
function buildMagnifier() {
  const Rl = 0.36, root = new THREE.Group(), lensU = { tPortal: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uC: { value: new THREE.Vector2(0.5, 0.5) }, uLook: { value: new THREE.Vector2() }, uR: { value: Rl }, uEye: { value: 0 }, uPortal: { value: 0 }, uBlink: { value: 0 }, uHi: { value: 1 }, uDist: { value: 1 }, uTime: { value: 0 }, uWhite: { value: 0 } };
  const lens = new THREE.Mesh(new THREE.CircleGeometry(Rl * 0.985, 72), new THREE.ShaderMaterial({ uniforms: lensU, vertexShader: LENS_VS, fragmentShader: LENS_FS, transparent: true, depthWrite: true }));
  lens.renderOrder = 12; lens.frustumCulled = false; root.add(lens); let grip = Rl + 0.27;
  if (has('magnifying_glass', 'frame')) {
    const inner = new THREE.Group(); const parts = ['frame', 'handle', 'lens'].map((n) => partInPlace('magnifying_glass', n)); parts.forEach((p) => p && inner.add(p));
    inner.traverse((o) => { if (o.isMesh) { o.material = upgradeMaterial(o.material, { rough: 0.3, sheen: 0xffffff }); o.castShadow = true; } }); inner.updateMatrixWorld(true);
    const lb = new THREE.Box3().setFromObject(parts[2] || parts[0]), c = lb.getCenter(V()), sz = lb.getSize(V()); const axes = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)], dims = [sz.x, sz.y, sz.z];
    const zi = dims.indexOf(Math.min(...dims)), z = axes[zi]; const hc = parts[1] ? new THREE.Box3().setFromObject(parts[1]).getCenter(V()) : c.clone().add(V(0, -1, 0)); let y = c.clone().sub(hc); y.addScaledVector(z, -y.dot(z)); if (y.lengthSq() < 1e-6) y.set(0, 1, 0); y.normalize(); const x = y.clone().cross(z);
    const k = Rl / (Math.max(...dims) / 2); const M = new THREE.Matrix4().makeBasis(x, y, z).setPosition(c); inner.applyMatrix4(M.invert()); const wrap = new THREE.Group(); wrap.scale.setScalar(k); wrap.add(inner); root.add(wrap);
    if (parts[2]) parts[2].visible = false; grip = c.distanceTo(hc) * k * 1.1;
  } else {
    const brass = paint({ color: 0xe8b445, rough: 0.28, clear: 1, metal: 0.55, sheen: 0xfff0c0 }), wood = paint({ color: 0xb4502e, map: woodTex(), rough: 0.45, clear: 0.6 });
    mesh(new THREE.TorusGeometry(Rl, 0.05, 18, 72), brass, { parent: root, outline: 0.012 });
    mesh(new THREE.TorusGeometry(Rl - 0.035, 0.018, 10, 72), brass, { parent: root, pos: [0, 0, -0.025] });
    mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.12, 16), brass, { parent: root, pos: [0, -Rl - 0.06, 0] });
    mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 18), brass, { parent: root, pos: [0, -Rl - 0.13, 0] });
    mesh(new THREE.CylinderGeometry(0.058, 0.07, 0.36, 18), wood, { parent: root, pos: [0, -Rl - 0.32, 0], outline: 0.012 });
    mesh(new THREE.SphereGeometry(0.072, 18, 12), wood, { parent: root, pos: [0, -Rl - 0.5, 0], scale: [1, 0.7, 1] });
  }
  root.traverse((o) => { o.frustumCulled = false; }); return { root, lens, u: lensU, Rl, grip };
}

// ---------------------------------------------------------------- tiny particle systems
class Sparks {
  constructor(parent, n = 140) { this.p = []; for (let i = 0; i < n; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })); s.visible = false; s.raycast = () => {}; s.renderOrder = 30; parent.add(s); this.p.push({ s, life: 0, v: V() }); } this.i = 0; }
  burst(pos, n, { color = 0xffe08a, speed = 3, life = 0.8, size = 0.22, up = 1.5, grav = -4, spread = 1 } = {}) {
    for (let k = 0; k < n; k++) { const q = this.p[this.i++ % this.p.length]; q.s.visible = true; q.s.position.copy(pos); q.v.set(rand(-1, 1) * spread, rand(-0.3, 1), rand(-0.4, 1)).normalize().multiplyScalar(speed * rand(0.4, 1)); q.v.y += up; q.life = q.max = life * rand(0.6, 1.2); q.size = size * rand(0.6, 1.3); q.grav = grav; q.s.material.color.set(Array.isArray(color) ? color[(Math.random() * color.length) | 0] : color); q.s.material.rotation = rand(0, TAU); }
  }
  update(dt) { for (const q of this.p) { if (q.life <= 0) continue; q.life -= dt; if (q.life <= 0) { q.s.visible = false; continue; } q.v.y += q.grav * dt; q.v.multiplyScalar(Math.exp(-1.5 * dt)); q.s.position.addScaledVector(q.v, dt); const k = q.life / q.max; q.s.scale.setScalar(q.size * (0.4 + k * 0.8) * (1 + Math.sin(q.life * 30) * 0.15)); q.s.material.opacity = Math.min(1, k * 2); q.s.material.rotation += dt * 3; } }
}

// ---------------------------------------------------------------- tooltip: a paper note in an overlay scene (crisp, no post)
class Note {
  constructor() {
    this.W = 640; this.H = 520; this.c = cv(this.W, this.H); this.g = this.c.getContext('2d'); this.tex = ctex(this.c); this.tex.anisotropy = 4;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false })); this.mesh.visible = false; this.mesh.renderOrder = 100;
    this.key = null; this.s = 0; this.sv = 0; this.on = false; this.anchor = V(); this.used = 1; this.tilt = 0;
  }
  show(key, anchor, draw) { if (this.key !== key) { this.key = key; this.used = draw(this.g, this.W, this.H) || this.H; this.tex.needsUpdate = true; this.s = Math.min(this.s, 0.6); this.sv = 4; this.tilt = (Math.random() - 0.5) * 0.06; } this.anchor.copy(anchor); this.on = true; }
  hide() { this.on = false; this.key = null; }
  update(dt, cam) {
    this.sv += ((this.on ? 1 : 0) - this.s) * 260 * dt - this.sv * 16 * dt; this.s = Math.max(0, this.s + this.sv * dt); const m = this.mesh; m.visible = this.s > 0.03; if (!m.visible) return;
    const D = 5, Hv = 2 * D * Math.tan((cam.fov * Math.PI) / 360), Wv = Hv * cam.aspect, used = this.used / this.H;
    const hFrac = clamp(0.42 * (720 / Math.max(500, innerHeight)) ** 0.35, 0.3, 0.48) * used * (this.H / 520), h = hFrac * Hv, w = (h / used) * (this.W / this.H) * used / used; // world size at distance D
    const ww = h * (this.W / this.used); const nd = this.anchor.clone().project(cam), wN = (ww / Wv) * 2, hN = (h / Hv) * 2;
    let nx = nd.x + (nd.x > 0.15 ? -1 : 1) * (wN / 2 + 0.07), ny = nd.y + hN * 0.15; nx = clamp(nx, -1 + wN / 2 + 0.02, 1 - wN / 2 - 0.02); ny = clamp(ny, -1 + hN / 2 + 0.03, 1 - hN / 2 - 0.03);
    const p = V(nx, ny, 0.5).unproject(cam).sub(cam.position).normalize(); const fw = V(0, 0, -1).applyQuaternion(cam.quaternion); m.position.copy(cam.position).addScaledVector(p, D / Math.max(0.2, p.dot(fw)));
    m.quaternion.copy(cam.quaternion); m.rotateZ(this.tilt + Math.sin(performance.now() * 0.002) * 0.008); const k = Math.min(1.08, this.s);
    m.scale.set(ww * k, h * k, 1); this.tex.repeat.set(1, used); this.tex.offset.set(0, 1 - used); void w;
  }
}
// note drawing helpers
function noteBase(g, W, H, seed) { g.clearRect(0, 0, W, H); g.save(); g.shadowColor = 'rgba(40,10,20,0.45)'; g.shadowBlur = 18; g.shadowOffsetY = 8; g.fillStyle = '#fffaf0'; g.fillRect(16, 16, W - 32, H - 32); g.restore(); paperBG(g, W - 32, H - 32, { x: 16, y: 16, color: '#fffaf0', torn: 5, ruled: 34, seed, shade: 0.18 }); g.save(); g.translate(W / 2, 22); g.rotate(-0.04); g.fillStyle = 'rgba(255,226,140,0.8)'; g.fillRect(-70, -14, 140, 30); g.restore(); }
function noteText(g, text, x, y, maxW, { size = 25, color = '#3a2840', lh = 34 } = {}) { g.font = `600 ${size}px ${BODY()}`; g.fillStyle = color; g.textBaseline = 'middle'; g.textAlign = 'left'; const L = wrapLines(g, text, maxW); L.forEach((l, i) => g.fillText(l, x, y + i * lh)); return y + L.length * lh; }
function costRow(g, cost, x, y, size = 30) { let cx = x; for (const [k, v] of Object.entries(cost)) { const ok = have(k) >= v; glyph(g, k, cx + size * 0.5, y, size); hand(g, `${v}`, cx + size * 1.08, y + 1, { size: size * 0.9, align: 'left', color: ok ? '#2f6a2a' : RED, seed: v * 7 }); g.font = `700 ${size * 0.9}px ${DISP()}`; cx += size * 1.2 + g.measureText(String(v)).width + size * 0.55; } return cx; }

// ---------------------------------------------------------------- the screen
export class ClinicScreen {
  constructor(ui) { this.ui = ui; this.phase = null; this.built = false; this.part = 'membrane'; this.t = 0; }
  get el() { return this.phase ? this.dom : null; }
  toggle() { if (this.phase) this.close(); else this.open(); }
  open(tab) {
    const g = this.ui.game; if (this.phase || !g || g.cutscene || this.ui.open || g.player?.dead) return;
    if (tab && PARTS[tab]) this.part = tab;
    try { if (!this.built) this.build(); } catch (e) { console.error('clinic build failed', e); return; }
    g.paused = true; engine.timeScale = 0; g.hud?.show?.(false); sfx('ui_open');
    this.prevPortrait = engine.portrait; this.prevOverride = engine.rig.override; engine.portrait = { render: (r) => this.render(r) };
    const dom = (this.dom = document.createElement('div')); dom.className = 'clinic'; dom.innerHTML = `<div class="ck-tag"><kbd>TAB</kbd><span>to close</span></div><div class="ck-fade"></div>`; this.ui.layer.appendChild(dom);
    dom.addEventListener('pointerdown', (e) => this.onDown(e)); dom.addEventListener('pointermove', (e) => this.onMove(e)); dom.addEventListener('pointerup', (e) => this.onUp(e)); dom.addEventListener('pointercancel', (e) => this.onUp(e)); dom.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    this.mouse = new THREE.Vector2(0, 0); this.mouseIn = false; this.hover = null; this.drag = null; this.press = null; this.beaker = []; this.busy = 0;
    this.syncAll(true); this.setPart(this.part, false); this.dirty = false;
    this.skip = 2; this.off = engine.on((dt, raw) => this.tick(raw));
    const dirty = () => (this.dirty = true); this.unsub = [bus.on('stats', dirty), bus.on('equip', dirty), bus.on('node', dirty), bus.on('mutation', dirty)];
    this.onResize = () => this.resize(); addEventListener('resize', this.onResize); this.resize();
    this.fadeEl = dom.querySelector('.ck-fade'); this.fadeO = -1; const P = g.player; if (P?.model && !P.dead) this.startWorld(1); else this.enterClinic();
  }
  close() {
    if (!this.phase) return;
    if (this.phase === 'intro') { this.wdir = -1; sfx('ui_close'); return; }
    if (this.phase === 'clinic') { this.phase = 'exit'; this.ex = 0; sfx('ui_close'); this.dropDrag(); this.note.hide(); this.react('joy', 1); this.model.armState[0].wave = 1.2; this.dom?.classList.remove('in'); this.dom?.classList.add('out'); return; }
    this.finish();
  }
  // ---------------------------------------------------------------- build (once)
  build() {
    const sc = (this.scene = new THREE.Scene()); sc.background = new THREE.Color(0x2a1a24);
    const pm = new THREE.PMREMGenerator(engine.renderer); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = 0.45; pm.dispose();
    this.cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 80); this.overlay = new THREE.Scene();
    sc.add(new THREE.HemisphereLight(0xfff2dc, 0x7a4a46, 0.8));
    const key = new THREE.DirectionalLight(0xffe7cc, 2.6); key.position.set(-3.5, 8, 9); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -5, near: 1, far: 30 }); sc.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xbfe2ff, 0.7); fill.position.set(7, 3, 6); sc.add(fill);
    const rim = new THREE.DirectionalLight(0xffb0c8, 1.1); rim.position.set(2, 4, -6); sc.add(rim);
    this.lampLight = new THREE.PointLight(0xffd59a, 4.5, 9, 1.6); sc.add(this.lampLight);
    this.sparks = new Sparks(sc); this.note = new Note(); this.overlay.add(this.note.mesh);
    this.hits = []; this.blobs = new Map(); this.nodeModels = {}; this.cards = []; this.yarns = []; this.ray = new THREE.Raycaster();
    this.buildRoom(); this.buildBoard(); this.buildPatient(); this.buildLab(); this.buildShelf(); this.buildSplicer(); this.buildStamp();
    // own post chain (bloom for gold glows, painterly vignette + grain, AgX like the game)
    const c = (this.composer = new EffectComposer(engine.renderer, { multisampling: 4, frameBufferType: THREE.HalfFloatType }));
    c.addPass(new RenderPass(sc, this.cam)); const vig = new VignetteEffect({ offset: 0.3, darkness: 0.5 });
    c.addPass(new EffectPass(this.cam, new BloomEffect({ intensity: 0.55, luminanceThreshold: 1.15, luminanceSmoothing: 0.25, mipmapBlur: true, radius: 0.6 })));
    c.addPass(new EffectPass(this.cam, vig, new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL ?? ToneMappingMode.AGX })));
    // reuse the game's storybook paint pass (Kuwahara + ink + paper) by instancing its class, so a restyle there shows up here too
    const PE = engine.paint?.constructor; this.paintFx = null;
    if (PE && PE !== Object && engine.paint?.uniforms) { try { this.paintFx = new PE(); c.addPass(new EffectPass(this.cam, this.paintFx)); } catch (e) { console.warn('clinic paint pass', e); this.paintFx = null; } }
    if (!this.paintFx) { const grain = new NoiseEffect({ premultiply: true, blendFunction: BlendFunction.SOFT_LIGHT }); grain.blendMode.opacity.value = 0.12; c.addPass(new EffectPass(this.cam, grain)); }
    this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }); this.mag = buildMagnifier(); this.mag.u.tPortal.value = this.rt.texture;
    document.fonts?.ready?.then(() => { if (this.built) { this.cards.forEach((n) => this.drawCard(n)); this.drawStatic(); } });
    this.built = true; this.drawStatic();
  }
  resize() { if (!this.built) return; this.composer.setSize(innerWidth, innerHeight); const s = engine.renderer.getDrawingBufferSize(new THREE.Vector2()); this.rt.setSize(s.x, s.y); this.mag.u.uRes.value.copy(s); }
  hit(o, data) { o.userData.hit = data; this.hits.push(o); return o; }
  // ---------------------------------------------------------------- room
  buildRoom() {
    const sc = this.scene;
    if (has('clinic_room', 'floor_tile')) { const t = part('clinic_room', 'floor_tile'); const b = new THREE.Box3().setFromObject(t), sz = b.getSize(V()); const k = 1.6 / Math.max(0.01, sz.x); for (let i = -8; i <= 8; i++) for (let j = 0; j < 5; j++) { const c = t.clone(); c.scale.setScalar(k); c.position.set(i * 1.6, FLOOR - b.max.y * k, WALL + 0.8 + j * 1.6); c.traverse((o) => { if (o.isMesh) { o.material = upgradeMaterial(o.material, { rough: 0.5 }); o.receiveShadow = true; } }); sc.add(c); } }
    else mesh(new THREE.PlaneGeometry(44, 18), paint({ map: floorTex(), rough: 0.42, clear: 0.5 }), { parent: sc, pos: [0, FLOOR, 5], rot: [-Math.PI / 2, 0, 0], cast: false });
    if (has('clinic_room', 'wall_panel')) { const t = part('clinic_room', 'wall_panel'); const b = new THREE.Box3().setFromObject(t), sz = b.getSize(V()); const k = 12 / Math.max(0.01, sz.y); for (let i = -6; i <= 6; i++) { const c = t.clone(); c.scale.setScalar(k); c.position.set(i * sz.x * k, FLOOR + 6, WALL); c.traverse((o) => { if (o.isMesh) { o.material = upgradeMaterial(o.material, { rough: 0.7 }); o.receiveShadow = true; } }); sc.add(c); } }
    else {
      mesh(new THREE.PlaneGeometry(44, 13), paint({ map: wallTex(), rough: 0.9 }), { parent: sc, pos: [0, FLOOR + 6.5, WALL], cast: false });
      mesh(rbox(44, 1.75, 0.16, 0.04), paint({ map: panelTex(), rough: 0.7 }), { parent: sc, pos: [0, FLOOR + 0.88, WALL + 0.08], cast: false });
      mesh(rbox(44, 0.14, 0.26, 0.06), paint({ color: 0xfff6ee, rough: 0.5, clear: 0.3 }), { parent: sc, pos: [0, FLOOR + 1.78, WALL + 0.12] });
      mesh(rbox(44, 0.26, 0.24, 0.05), paint({ color: 0xc9786a, rough: 0.6 }), { parent: sc, pos: [0, FLOOR + 0.13, WALL + 0.12] });
    }
    // lightbox with a goofy X-ray of PHAGOO
    const lb = glbOr('lightbox', [2.7, 1.85, 0.2], () => { const g = new THREE.Group(); mesh(rbox(2.7, 1.85, 0.18, 0.08), paint({ color: 0xf4f1ec, rough: 0.4, clear: 0.5 }), { parent: g, outline: 0.02 }); return g; });
    lb.position.set(0.05, 1.55, WALL + 0.12); sc.add(lb);
    this.xray = cv(512, 340); this.xrayTex = ctex(this.xray); const scr = mesh(new THREE.PlaneGeometry(2.45, 1.62), paint({ map: this.xrayTex, emissiveMap: this.xrayTex, emissive: 0xffffff, emissiveK: 1.25, rough: 0.3 }), { parent: sc, pos: [0.05, 1.55, WALL + 0.225], cast: false });
    scr.material.color.setScalar(0.35); for (const x of [-0.6, 0.6]) mesh(rbox(0.22, 0.1, 0.06, 0.03), paint({ color: 0x2a2a34, rough: 0.4, clear: 1 }), { parent: sc, pos: [0.05 + x, 2.34, WALL + 0.26] });
    const lbl = new THREE.PointLight(0xbfe4ff, 2.2, 4.5, 1.8); lbl.position.set(0.05, 1.5, WALL + 0.9); sc.add(lbl);
    // sign
    this.signC = cv(640, 160); this.signTex = ctex(this.signC); mesh(rbox(2.7, 0.66, 0.1, 0.06), paint({ map: this.signTex, rough: 0.55, clear: 0.3 }), { parent: sc, pos: [0.05, 2.92, WALL + 0.1], rot: [0, 0, 0.015], outline: 0.018 });
    // pendant lamp
    const lamp = glbOr('lamp', [0.95, 0.75, 0.95], () => { const g = new THREE.Group(); mesh(new THREE.CylinderGeometry(0.14, 0.5, 0.48, 32, 1, true), paint({ color: 0xff8fb1, rough: 0.45, clear: 0.6, side: THREE.DoubleSide }), { parent: g, outline: 0.015 }); mesh(new THREE.SphereGeometry(0.15, 16, 12), paint({ color: 0xfff3c0, emissive: 0xffe6a0, emissiveK: 3 }), { parent: g, pos: [0, -0.2, 0], cast: false }); mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 16), paint({ color: 0xffd36b, rough: 0.3, metal: 0.5, clear: 1 }), { parent: g, pos: [0, 0.27, 0] }); return g; });
    lamp.position.set(-1.45, 3.9, 0.5); sc.add(lamp); this.lamp = lamp; mesh(new THREE.CylinderGeometry(0.018, 0.018, 4, 6), paint({ color: 0x3a2a30 }), { parent: lamp, pos: [0, 2.3, 0], cast: false });
    this.lampLight.position.set(-1.45, 3.3, 0.7); lamp.add(glowSprite(0xffd890, 1.6, 0.5)); lamp.children.at(-1).position.y = -0.25;
    // diploma frame + little potted cactus-virus for goofiness
    this.diplC = cv(256, 200); this.diplTex = ctex(this.diplC); mesh(rbox(0.95, 0.75, 0.06, 0.03), paint({ color: 0x8a5232, map: woodTex(), rough: 0.5, clear: 0.6 }), { parent: sc, pos: [1.95, 3.3, WALL + 0.05], rot: [0, 0, -0.04], outline: 0.012 });
    mesh(new THREE.PlaneGeometry(0.8, 0.6), paint({ map: this.diplTex, rough: 0.8 }), { parent: sc, pos: [1.95, 3.3, WALL + 0.09], rot: [0, 0, -0.04], cast: false });
  }
  drawStatic() {
    // X-ray
    { const g = this.xray.getContext('2d'), W = 512, H = 340; const gr = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, 300); gr.addColorStop(0, '#2a4a6a'); gr.addColorStop(1, '#060d18'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.save(); g.shadowColor = '#bfe8ff'; g.shadowBlur = 14; g.strokeStyle = 'rgba(220,240,255,0.92)'; g.lineWidth = 6; g.beginPath(); for (let i = 0; i <= 60; i++) { const a = (i / 60) * TAU, r = 108 + Math.sin(a * 9) * 3; g.lineTo(220 + Math.cos(a) * r, 170 + Math.sin(a) * r); } g.stroke();
      g.lineWidth = 4; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(220 + s * 104, 185); g.quadraticCurveTo(220 + s * 150, 210, 220 + s * 160, 175); g.stroke(); g.beginPath(); g.arc(220 + s * 166, 168, 12, 0, TAU); g.stroke(); }
      g.fillStyle = 'rgba(200,220,255,0.35)'; g.beginPath(); g.ellipse(200, 150, 42, 34, 0.3, 0, TAU); g.fill(); g.stroke();
      // swallowed stuff: a rubber duck, a lollipop and a very surprised germ
      g.strokeStyle = 'rgba(255,250,220,0.95)'; g.lineWidth = 3.5; g.beginPath(); g.ellipse(258, 212, 26, 17, 0, 0, TAU); g.stroke(); g.beginPath(); g.arc(274, 192, 11, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(284, 192); g.lineTo(296, 195); g.lineTo(284, 198); g.stroke();
      g.beginPath(); g.arc(180, 225, 13, 0, TAU); g.stroke(); g.beginPath(); g.moveTo(180, 238); g.lineTo(172, 268); g.stroke();
      for (const [x, y] of [[245, 120], [256, 128], [246, 134], [235, 127]]) { g.beginPath(); g.arc(x, y, 7, 0, TAU); g.stroke(); }
      g.restore();
      hand(g, '??', 330, 205, { size: 30, color: '#ffe9a0', font: DISP() }); g.strokeStyle = '#ffe9a0'; g.lineWidth = 3; g.beginPath(); g.moveTo(318, 205); g.lineTo(298, 207); g.stroke();
      hand(g, 'PATIENT: PHAGOO', 400, 40, { size: 22, color: '#d8ecff', maxW: 200 }); hand(g, 'very fluffy', 410, 290, { size: 22, color: '#d8ecff', maxW: 180 });
      g.strokeStyle = 'rgba(190,230,255,0.08)'; for (let y = 0; y < H; y += 4) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); } this.xrayTex.needsUpdate = true; }
    // sign
    { const g = this.signC.getContext('2d'), W = 640, H = 160; g.drawImage(woodTex().image, 0, 0, W, H); g.fillStyle = 'rgba(255,240,220,0.18)'; g.fillRect(0, 0, W, H);
      g.save(); g.translate(78, 80); g.fillStyle = '#ff4060'; rr(g, -14, -40, 28, 80, 8); g.fill(); rr(g, -40, -14, 80, 28, 8); g.fill(); g.restore();
      hand(g, 'CELL CLINIC', 360, 84, { size: 70, color: '#fff4e0', maxW: 470, jitter: 1.4 }); hand(g, 'CELL CLINIC', 356, 80, { size: 70, color: '#4a1828', maxW: 470, jitter: 1.4 }); this.signTex.needsUpdate = true; }
    // diploma
    { const g = this.diplC.getContext('2d'); paperBG(g, 256, 200, { color: '#fff6dc', seed: 4 }); g.strokeStyle = '#c8a040'; g.lineWidth = 6; g.strokeRect(10, 10, 236, 180); hand(g, 'Dr. of', 128, 52, { size: 26, maxW: 200 }); hand(g, 'Germ Munching', 128, 92, { size: 30, maxW: 220, color: '#6a2038' }); g.fillStyle = RED; g.beginPath(); g.arc(196, 150, 22, 0, TAU); g.fill(); hand(g, 'PHAGOO U.', 96, 152, { size: 18, maxW: 140 }); this.diplTex.needsUpdate = true; }
    this.drawHeader(); this.cards?.forEach((n) => this.drawCard(n)); this.tabs?.forEach((t) => this.drawTab(t)); this.drawSlab(); this.drawChart(); this.jars?.forEach((j) => this.drawJar(j)); this.drawRecipe?.();
  }
  // ---------------------------------------------------------------- corkboard skill tree
  buildBoard() {
    const B = (this.board = new THREE.Group()); B.position.set(BOARD.x, BOARD.y, BOARD.z); B.rotation.y = BOARD.ry; this.scene.add(B);
    const { w, h } = BOARD; const wood = paint({ color: 0xffffff, map: woodTex(), rough: 0.55, clear: 0.4 });
    const frame = glbOr('corkboard', [w + 0.3, h + 0.3, 0.2], () => { const g = new THREE.Group(); mesh(rbox(w + 0.3, 0.22, 0.24, 0.08), wood, { parent: g, pos: [0, h / 2 + 0.04, 0], outline: 0.02 }); mesh(rbox(w + 0.3, 0.22, 0.24, 0.08), wood, { parent: g, pos: [0, -h / 2 - 0.04, 0], outline: 0.02 }); mesh(rbox(0.22, h + 0.3, 0.24, 0.08), wood, { parent: g, pos: [-w / 2 - 0.04, 0, 0], outline: 0.02 }); mesh(rbox(0.22, h + 0.3, 0.24, 0.08), wood, { parent: g, pos: [w / 2 + 0.04, 0, 0], outline: 0.02 }); return g; }, true);
    B.add(frame); mesh(rbox(w, h, 0.1, 0.03), paint({ map: corkTex(), rough: 0.95, sheenK: 0.1 }), { parent: B, pos: [0, 0, -0.04], cast: false });
    // legs (easel)
    for (const s of [-1, 1]) mesh(rbox(0.16, 2.2, 0.16, 0.05), wood, { parent: B, pos: [s * (w / 2 - 0.4), -h / 2 - 1.0, -0.15], outline: 0.015 });
    // header paper
    this.headC = cv(700, 190); this.headTex = ctex(this.headC); this.head = mesh(new THREE.PlaneGeometry(3.5, 0.95), paint({ map: this.headTex, rough: 0.85, alphaTest: 0.4 }), { parent: B, pos: [0, h / 2 - 0.6, 0.03], rot: [0, 0, -0.012], cast: false });
    // folder tabs (one per body part)
    this.tabs = Object.keys(PARTS).map((k, i) => {
      const n = Object.keys(PARTS).length, x = -w / 2 + 0.48 + (i * (w - 0.96)) / (n - 1); const c = cv(200, 176), tex = ctex(c);
      const g = new THREE.Group(); g.position.set(x, h / 2 + 0.44, -0.06); B.add(g); const m = mesh(new THREE.PlaneGeometry(0.76, 0.67), paint({ map: tex, rough: 0.85, alphaTest: 0.4, side: THREE.DoubleSide }), { parent: g, cast: false });
      const t = { k, g, m, c, tex, x, lift: 0, liftV: 0 }; this.hit(m, { kind: 'tab', t }); return t;
    });
    this.cardGeo = new THREE.PlaneGeometry(1.32, 1.47);
  }
  drawHeader() {
    const g = this.headC.getContext('2d'), W = 700, H = 190, p = PARTS[this.part]; g.clearRect(0, 0, W, H); paperBG(g, W, H, { color: '#fff8ea', torn: 6, seed: hashStr(this.part), shade: 0.15 });
    g.save(); for (const x of [40, W - 40]) { g.save(); g.translate(x, 14); g.rotate(x < W / 2 ? -0.5 : 0.5); g.fillStyle = 'rgba(255,226,140,0.85)'; g.fillRect(-40, -12, 80, 26); g.restore(); } g.restore();
    partDoodle(g, this.part, 74, 88, 92);
    hand(g, p.name.toUpperCase(), 140, 62, { size: 52, align: 'left', maxW: 400 });
    const own = p.nodes.filter((n) => S.nodes[n.id]).length; hand(g, `${own}/${p.nodes.length}`, W - 40, 62, { size: 40, align: 'right', color: own === p.nodes.length ? GOLD : '#6a4a5a' });
    noteText(g, p.desc, 142, 118, W - 180, { size: 23, color: '#4a3048', lh: 30 }); this.headTex.needsUpdate = true;
  }
  drawTab(t) {
    const g = t.c.getContext('2d'), W = 200, H = 176, on = this.part === t.k, p = PARTS[t.k]; g.clearRect(0, 0, W, H);
    g.save(); g.beginPath(); g.moveTo(6, H); g.lineTo(6, 34); g.quadraticCurveTo(6, 8, 32, 8); g.lineTo(W - 32, 8); g.quadraticCurveTo(W - 6, 8, W - 6, 34); g.lineTo(W - 6, H); g.closePath(); g.fillStyle = FOLDER[t.k]; g.fill(); g.clip();
    paperBG(g, W, H, { color: FOLDER[t.k], seed: hashStr(t.k), shade: on ? 0.1 : 0.3 }); g.restore();
    g.strokeStyle = on ? '#7a3a4a' : 'rgba(90,50,60,0.55)'; g.lineWidth = on ? 5 : 3; g.beginPath(); g.moveTo(6, H); g.lineTo(6, 34); g.quadraticCurveTo(6, 8, 32, 8); g.lineTo(W - 32, 8); g.quadraticCurveTo(W - 6, 8, W - 6, 34); g.lineTo(W - 6, H); g.stroke();
    partDoodle(g, t.k, W / 2, 62, 74); hand(g, TAB_LABEL[t.k], W / 2, 128, { size: 34, maxW: W - 24, color: on ? INK : '#5a4050' });
    const own = p.nodes.filter((n) => S.nodes[n.id]).length, can = p.nodes.some((n) => !S.nodes[n.id] && (!n.req || n.req.every((r) => S.nodes[r])) && canAfford(n.cost));
    for (let i = 0; i < p.nodes.length; i++) { g.fillStyle = i < own ? '#e0a020' : 'rgba(90,60,70,0.3)'; g.beginPath(); g.arc(W / 2 + (i - (p.nodes.length - 1) / 2) * 18, 160, 6, 0, TAU); g.fill(); }
    if (can) { g.fillStyle = RED; g.beginPath(); g.arc(W - 30, 34, 18, 0, TAU); g.fill(); hand(g, '!', W - 30, 36, { size: 28, color: '#fff', font: BODY(), weight: 900 }); }
    t.can = can; t.tex.needsUpdate = true;
  }
  setPart(k, anim = true) {
    if (!PARTS[k]) return; const same = this.part === k && this.cards.length; this.part = k; this.drawHeader(); this.tabs.forEach((t) => this.drawTab(t)); if (same) return;
    const old = this.cards; old.forEach((n) => { n.leave = 0.0001; }); this.leaving = (this.leaving || []).concat(old); this.cards = [];
    this.yarns.forEach((y) => { y.parent?.remove(y); y.geometry.dispose(); }); this.yarns = [];
    const p = PARTS[k], pos = this.layout(p); p.nodes.forEach((n, i) => this.cards.push(this.makeCard(k, n, pos[n.id], anim ? 0.18 + i * 0.07 : -1)));
    for (const c of this.cards) for (const r of c.n.req || []) { const pc = this.cards.find((x) => x.n.id === r); if (pc) this.makeYarn(pc, c); }
    if (anim) { this.head.scale.set(1, 0.01, 1); this.headPop = 0; }
  }
  layout(p) {
    const depth = {}; const dOf = (n) => depth[n.id] ?? (depth[n.id] = n.req ? 1 + Math.max(...n.req.map((r) => dOf(p.nodes.find((x) => x.id === r)))) : 0); p.nodes.forEach(dOf);
    const rows = []; p.nodes.forEach((n) => (rows[depth[n.id]] ||= []).push(n)); const pos = {}, SPX = 1.52, top = BOARD.h / 2 - 1.84, rowH = 1.5;
    rows.forEach((list, d) => {
      const want = list.map((n, i) => (d === 0 || !n.req ? (i - (list.length - 1) / 2) * SPX : n.req.reduce((a, r) => a + pos[r][0], 0) / n.req.length));
      const ord = want.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]); for (let j = 1; j < ord.length; j++) if (ord[j][0] - ord[j - 1][0] < SPX) ord[j][0] = ord[j - 1][0] + SPX;
      const m0 = want.reduce((a, b) => a + b, 0) / want.length, m1 = ord.reduce((a, o) => a + o[0], 0) / ord.length; ord.forEach((o) => { o[0] = clamp(o[0] + m0 - m1, -1.6, 1.6); pos[list[o[1]].id] = [o[0], top - d * rowH]; });
    });
    return pos;
  }
  makeCard(partKey, n, [x, y], delay) {
    const g = new THREE.Group(); g.position.set(x, y, 0.03); this.board.add(g); const c = cv(240, 268), tex = ctex(c);
    const card = mesh(this.cardGeo, paint({ map: tex, rough: 0.85, alphaTest: 0.4 }), { parent: g, cast: true, recv: true }); card.castShadow = true;
    const pinCol = [0xff4a5a, 0xffc93a, 0x4ac8c0, 0xff8fd0, 0x8a7aff][hashStr(n.id) % 5];
    const pin = new THREE.Group(); pin.position.set(0, 0.64, 0.05); g.add(pin); const pinHead = mesh(new THREE.SphereGeometry(0.075, 16, 12), paint({ color: pinCol, rough: 0.25, clear: 1 }), { parent: pin, pos: [0, 0, 0.07], scale: [1, 1, 0.8] }); mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.07, 12).rotateX(Math.PI / 2), paint({ color: pinCol, rough: 0.25, clear: 1 }), { parent: pin, pos: [0, 0, 0.02] });
    let im = this.nodeModels[n.id]; if (!im) im = this.nodeModels[n.id] = iconModel(NODE_ICON[n.id] || PARTS[partKey].icon);
    im.obj.scale.setScalar(0.55); im.obj.position.set(0, 0.19, 0.38); g.add(im.obj);
    const glow = glowSprite(0xffc040, 1.9, 0); glow.position.set(0, 0.05, -0.06); g.add(glow);
    const nd = { part: partKey, n, g, card, c, tex, pin, pinHead, im, glow, x, y, enter: delay < 0 ? 1 : 0, delay: Math.max(0, delay), pop: 0, popV: 0, ph: Math.random() * 10, shake: 0, state: '' };
    this.hit(card, { kind: 'node', nd }); this.drawCard(nd); if (delay >= 0) g.scale.setScalar(0.001); return nd;
  }
  cardState(nd) { const n = nd.n, own = !!S.nodes[n.id], reqOk = !n.req || n.req.every((r) => S.nodes[r]), afford = canAfford(n.cost); return { own, reqOk, afford, key: own ? 'own' : !reqOk ? 'lock' : afford ? 'can' : 'poor' }; }
  drawCard(nd) {
    const g = nd.c.getContext('2d'), W = 240, H = 268, st = this.cardState(nd), n = nd.n; nd.state = st.key; if (nd.stampPending) st.key = 'can';
    g.clearRect(0, 0, W, H); paperBG(g, W, H, { color: st.key === 'lock' ? '#ddd6cf' : st.key === 'own' ? '#fff3d0' : '#fdf7ec', seed: hashStr(n.id), torn: 3, shade: 0.2 });
    const px = 15, py = 15, pw = W - 30, ph = 168; const BG = { own: ['#ffd88a', '#c47a1a'], lock: ['#7a7480', '#3e3a44'], can: ['#f6a2bc', '#a83a64'], poor: ['#cdb8e0', '#5e4474'] }[st.key];
    const gr = g.createRadialGradient(W / 2, py + ph * 0.45, 10, W / 2, py + ph * 0.5, ph * 0.85); gr.addColorStop(0, BG[0]); gr.addColorStop(1, BG[1]); g.fillStyle = gr; g.fillRect(px, py, pw, ph);
    g.strokeStyle = 'rgba(40,20,30,0.35)'; g.lineWidth = 3; g.strokeRect(px, py, pw, ph);
    if (st.key === 'own') { g.strokeStyle = '#e8b030'; g.lineWidth = 8; g.strokeRect(6, 6, W - 12, H - 12); g.strokeStyle = '#fff2b0'; g.lineWidth = 2; g.strokeRect(11, 11, W - 22, H - 22); }
    hand(g, n.name, W / 2, 205, { size: 27, maxW: W - 26, color: st.key === 'lock' ? '#6a6070' : INK });
    if (st.key === 'own') hand(g, '✦ EVOLVED ✦', W / 2, 242, { size: 22, color: GOLD, maxW: W - 30 });
    else if (st.key === 'lock') { g.save(); g.translate(40, 242); g.fillStyle = '#7a6a50'; rr(g, -11, -6, 22, 17, 4); g.fill(); g.strokeStyle = '#7a6a50'; g.lineWidth = 4; g.beginPath(); g.arc(0, -6, 7, Math.PI, 0); g.stroke(); g.restore(); const req = (n.req || []).filter((r) => !S.nodes[r]).map((r) => PARTS[nd.part].nodes.find((x) => x.id === r)?.name || r); hand(g, 'needs ' + req.join(' + '), 132, 243, { size: 19, maxW: 170, color: '#6a5a68', font: BODY(), weight: 700 }); }
    else { g.font = `700 24px ${DISP()}`; const parts = Object.entries(n.cost); let tw = 0; for (const [, v] of parts) tw += 28 + g.measureText(String(v)).width + 12; let x = W / 2 - tw / 2 + 4; for (const [k, v] of parts) { glyph(g, k, x + 12, 242, 24); x += 28; hand(g, String(v), x, 243, { size: 24, align: 'left', color: have(k) >= v ? '#2f5a2a' : RED, seed: v }); x += g.measureText(String(v)).width + 12; } }
    if (st.key === 'own' && !nd.stampPending) stampMark(g, W / 2, 132, 21, -0.22 + ((hashStr(n.id) % 10) - 5) * 0.02);
    if (st.key === 'lock') { g.fillStyle = 'rgba(70,60,80,0.25)'; g.fillRect(px, py, pw, ph); }
    nd.tex.needsUpdate = true; greyify(nd.im.obj, st.key === 'lock'); nd.pinHead.material.color.set(st.key === 'own' ? 0xffc93a : st.key === 'lock' ? 0x8a8090 : [0xff4a5a, 0xffc93a, 0x4ac8c0, 0xff8fd0, 0x8a7aff][hashStr(n.id) % 5]);
  }
  makeYarn(a, b) {
    const p0 = V(a.x, a.y - 0.66, 0.11), p1 = V(b.x, b.y + 0.64, 0.13), mid = p0.clone().lerp(p1, 0.5); mid.y -= 0.12 + p0.distanceTo(p1) * 0.08; mid.z += 0.06;
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1); const geo = new THREE.TubeGeometry(curve, 28, 0.022, 6); const own = S.nodes[a.n.id], both = own && S.nodes[b.n.id];
    const y = mesh(geo, paint({ color: both ? 0xff3a50 : own ? 0xd8243c : 0x86444c, rough: 0.95, sheen: 0xffb0b8, sheenK: 0.8 }), { parent: this.board, cast: true }); y.userData.ab = [a, b]; y.userData.grow = 0; geo.setDrawRange(0, 0); y.raycast = () => {};
    const knot = mesh(new THREE.SphereGeometry(0.045, 10, 8), paint({ color: 0xffc93a, rough: 0.3, clear: 1 }), { parent: y, pos: [p0.x, p0.y, p0.z] }); void knot; this.yarns.push(y);
  }
  refreshBoard() {
    for (const nd of this.cards) if (nd.state !== this.cardState(nd).key || nd.forceDraw) { nd.forceDraw = false; this.drawCard(nd); }
    for (const y of this.yarns) { const [a, b] = y.userData.ab, own = S.nodes[a.n.id], both = own && S.nodes[b.n.id]; y.material.color.set(both ? 0xff3a50 : own ? 0xd8243c : 0x86444c); }
    this.tabs.forEach((t) => this.drawTab(t)); this.drawHeader();
  }
  tickBoard(dt) {
    const t = this.t;
    for (const tb of this.tabs) { const on = tb.k === this.part, hov = this.hover?.kind === 'tab' && this.hover.t === tb; const tgt = (on ? 0.14 : 0) + (hov ? 0.07 : 0); tb.liftV += ((tgt - tb.lift) * 260 - tb.liftV * 14) * dt; tb.lift += tb.liftV * dt; tb.g.position.y = BOARD.h / 2 + 0.44 + tb.lift; tb.g.position.z = on ? 0.06 : -0.06; tb.g.rotation.z = tb.can ? Math.sin(t * 6 + tb.x) * 0.03 * (Math.sin(t * 1.7 + tb.x) > 0.4 ? 1 : 0.2) : 0; }
    if (this.headPop != null) { this.headPop = Math.min(1, this.headPop + dt * 3); this.head.scale.y = ease.outBack(this.headPop); if (this.headPop >= 1) this.headPop = null; }
    for (const nd of this.cards) {
      const g = nd.g; nd.im.tick(dt, nd.state === 'lock' ? 0 : 1);
      if (nd.enter < 1) { nd.delay -= dt; if (nd.delay <= 0) { const e0 = nd.enter; nd.enter = Math.min(1, nd.enter + dt / 0.32); const e = nd.enter; g.scale.setScalar(Math.max(0.001, 1.25 - 0.25 * ease.outBack(e)) * Math.min(1, e * 3)); g.position.z = 0.03 + (1 - ease.out(e)) * 1.4; g.rotation.z = (1 - e) * (nd.ph % 1 - 0.5) * 1.4; if (e0 < 1 && e >= 1) { sfx('ui_click', { pitch: 0.7 + Math.random() * 0.3, vol: 0.6 }); this.sparks.burst(this.board.localToWorld(V(nd.x, nd.y + 0.64, 0.2)), 3, { color: 0xffffff, speed: 1.2, size: 0.12, life: 0.4 }); } } continue; }
      const hov = this.hover?.kind === 'node' && this.hover.nd === nd; nd.popV += (((hov ? 1 : 0) - nd.pop) * 220 - nd.popV * 15) * dt; nd.pop += nd.popV * dt;
      const can = nd.state === 'can', wig = can ? Math.sin(t * 9 + nd.ph) * 0.05 * (Math.sin(t * 1.9 + nd.ph) > 0.35 ? 1 : 0.15) : 0; nd.shake = Math.max(0, nd.shake - dt * 2.5);
      g.rotation.z = wig + Math.sin(t * 50) * nd.shake * 0.12; g.position.set(nd.x + Math.sin(t * 40) * nd.shake * 0.06, nd.y + (can ? Math.abs(Math.sin(t * 4.5 + nd.ph)) * 0.03 : 0), 0.03 + nd.pop * 0.42); g.scale.setScalar(1 + nd.pop * 0.1);
      nd.im.obj.rotation.y = nd.state === 'own' ? Math.sin(t * 0.8 + nd.ph) * 0.35 : hov ? Math.sin(t * 2) * 0.25 : 0; nd.im.obj.position.z = 0.34 + nd.pop * 0.12;
      nd.glow.material.opacity = nd.state === 'own' ? 0.32 + Math.sin(t * 2.4 + nd.ph) * 0.1 : can ? 0.12 + Math.sin(t * 5 + nd.ph) * 0.06 : 0; nd.glow.material.color.set(nd.state === 'own' ? 0xffb830 : 0xff7aa0);
    }
    if (this.leaving?.length) this.leaving = this.leaving.filter((nd) => { nd.leave += dt / 0.22; const e = Math.min(1, nd.leave); nd.g.scale.setScalar(Math.max(0.001, 1 - ease.in(e))); nd.g.rotation.z += dt * 6; nd.g.position.y -= dt * 2; if (e >= 1) { nd.g.remove(nd.im.obj); this.board.remove(nd.g); this.hits = this.hits.filter((h) => h !== nd.card); nd.tex.dispose(); nd.card.material.dispose(); return false; } return true; });
    for (const y of this.yarns) { const [, b] = y.userData.ab; if (b.enter >= 1 && y.userData.grow < 1) { y.userData.grow = Math.min(1, y.userData.grow + dt * 3); y.geometry.setDrawRange(0, Math.floor(y.geometry.index.count * ease.out(y.userData.grow) / 3) * 3); } }
  }
  // ---------------------------------------------------------------- PHAGOO on the exam table
  buildPatient() {
    const sc = this.scene, T = new THREE.Group(); T.position.set(TABLE.x, FLOOR, TABLE.z); sc.add(T);
    const table = glbOr('exam_table', [3.1, 1.55, 1.45], () => {
      const g = new THREE.Group(); const cream = paint({ color: 0xfff0dc, rough: 0.55, clear: 0.3 }), pink = paint({ color: 0xf2a6b8, rough: 0.5, clear: 0.4 }), teal = paint({ color: 0x5cc4b4, rough: 0.38, clear: 0.7, sheen: 0xd0fff4, sheenK: 0.5 });
      mesh(rbox(2.4, 1.05, 1.15, 0.12), cream, { parent: g, pos: [0, -0.22, 0], outline: 0.02 });
      for (const x of [-0.6, 0.6]) { mesh(rbox(1.0, 0.36, 0.06, 0.05), pink, { parent: g, pos: [x, -0.04, 0.58], outline: 0.012 }); mesh(new THREE.SphereGeometry(0.06, 12, 8), paint({ color: 0xffd36b, rough: 0.3, metal: 0.5, clear: 1 }), { parent: g, pos: [x, -0.04, 0.63] }); }
      mesh(rbox(1.0, 0.36, 0.06, 0.05), pink, { parent: g, pos: [-0.6, -0.48, 0.58], outline: 0.012 }); mesh(rbox(1.0, 0.36, 0.06, 0.05), pink, { parent: g, pos: [0.6, -0.48, 0.58], outline: 0.012 });
      mesh(rbox(3.1, 0.36, 1.45, 0.16), teal, { parent: g, pos: [0, 0.48, 0], outline: 0.022 });
      for (let i = 0; i < 5; i++) mesh(new THREE.SphereGeometry(0.03, 8, 6), paint({ color: 0x3a8a80 }), { parent: g, pos: [-1.2 + i * 0.6, 0.66, 0.4], cast: false });
      mesh(rbox(2.3, 0.025, 1.0, 0.01), paint({ color: 0xffffff, rough: 0.9, sheenK: 0 }), { parent: g, pos: [-0.2, 0.675, 0] });
      mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.06, 20).rotateX(Math.PI / 2), paint({ color: 0xffffff, rough: 0.8 }), { parent: g, pos: [1.12, 0.78, 0], outline: 0.012 });
      return g;
    });
    table.position.y = 0.775; T.add(table);
    // step stool in front
    mesh(rbox(1.0, 0.34, 0.55, 0.08), paint({ color: 0xffb3c6, rough: 0.5, clear: 0.4 }), { parent: T, pos: [0.15, 0.17, 1.05], outline: 0.016 });
    // PHAGOO
    const m = (this.model = new CellModel({ R: 1, face: { teeth: true, eyeSize: 1.05 }, scene: sc, opacity: 0.97, core: 0.9, fur: { shells: 28, density: 17 } })); sc.add(m.root);
    this.shieldGhost = new THREE.Mesh(new THREE.SphereGeometry(1.25, 28, 16, 0, TAU, 0, 0.8), cellMaterial({ color: 0xe8f6ff, sheen: 0x9fd8ff, opacity: 0.5, core: 0.3 })); this.shieldGhost.material.side = THREE.DoubleSide; this.shieldGhost.rotation.z = Math.PI / 2; this.shieldGhost.position.x = -0.15; this.shieldGhost.visible = false; m.root.add(this.shieldGhost);
    this.yaw = this.yawT = 0; this.yawV = 0; this.hl = 0; this.exprT = 0; this.mood = 'happy';
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.08, 16, 12), proxyMat); m.root.add(body); this.hit(body, { kind: 'phagoo' });
    this.handProxies = m.arms.map((a) => { const p = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), proxyMat); this.scene.add(p); this.hit(p, { kind: 'phagoo', part: 'arms' }); return p; });
    const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ map: glowTex(), color: 0x3a1020, transparent: true, opacity: 0.45, depthWrite: false })); sh.rotation.x = -Math.PI / 2; sh.position.set(TABLE.x, TABLE.top + 0.03, TABLE.z); sh.scale.set(1.1, 0.7, 1); sc.add(sh); this.contact = sh;
    // patient chart clipboard
    const CH = (this.chart = new THREE.Group()); CH.position.set(-0.95, FLOOR + 1.0, TABLE.z + 0.76); CH.rotation.set(-0.06, 0.12, 0.05); sc.add(CH);
    mesh(rbox(0.95, 1.25, 0.05, 0.04), paint({ color: 0xa8683c, map: woodTex(), rough: 0.5, clear: 0.5 }), { parent: CH, outline: 0.012 }); mesh(rbox(0.42, 0.14, 0.08, 0.03), paint({ color: 0xd8d8e8, rough: 0.25, metal: 0.8, clear: 1 }), { parent: CH, pos: [0, 0.58, 0.04] });
    this.chartC = cv(320, 400); this.chartTex = ctex(this.chartC); const cp = mesh(new THREE.PlaneGeometry(0.84, 1.05), paint({ map: this.chartTex, rough: 0.85 }), { parent: CH, pos: [0, -0.04, 0.03], cast: false }); this.hit(cp, { kind: 'chart' });
  }
  drawChart() {
    if (!this.chartC) return; const g = this.chartC.getContext('2d'), W = 320, H = 400, st = stats(); g.clearRect(0, 0, W, H); paperBG(g, W, H, { color: '#fffdf4', ruled: 30, seed: 77, shade: 0.12 });
    hand(g, 'PATIENT CHART', W / 2, 34, { size: 30, maxW: W - 30, color: '#5a2038' }); hand(g, `PHAGOO · LV ${S.level}`, W / 2, 78, { size: 28, maxW: W - 30 });
    const rows = [['Health', st.maxHp], ['Damage', Math.round(st.dmg * 100) + '%'], ['Reach', Math.round(st.reach * 100) + '%'], ['Speed', Math.round(st.speed * 100) + '%'], ['Shield', Math.round(st.shieldMax)], ['Armor', Math.round(st.armor * 100) + '%'], ['Digest', Math.round(st.digest * 100) + '%'], ['Stomach', st.stomach]];
    rows.forEach(([a, b], i) => { const y = 124 + i * 32; hand(g, a, 30, y, { size: 22, align: 'left', font: BODY(), color: '#4a3a50' }); hand(g, String(b), W - 28, y, { size: 24, align: 'right', color: '#2a4a8a' }); });
    this.chartTex.needsUpdate = true;
  }
  look() { applyLook(this.model); this.nucBase = this.model.nucleus?.scale.x ?? 1; } // applyLook owns the nucleus size; remember it so the highlight pulse is relative
  react(expr, hold = 1.4, squash = 0.5) { const m = this.model; if (!m) return; m.face.set(expr); this.exprT = hold; m.squash(squash); }
  tickPatient(dt) {
    const m = this.model, s = S.size || 1, t = this.t; m.root.scale.setScalar(s * 1.12); m.root.position.set(TABLE.x, TABLE.top + 1.0 * s + Math.abs(Math.sin(t * 2.2)) * 0.03, TABLE.z);
    if (this.exprT > 0) { this.exprT -= dt; if (this.exprT <= 0) m.face.set(this.mood); }
    if (!this.rot && Math.abs(this.yawV) < 0.01) { this.idleT = (this.idleT || 0) + dt; if (this.idleT > 2.5) this.yawT = damp(this.yawT, Math.round(this.yawT / TAU) * TAU, 1.5, dt); } else this.idleT = 0;
    if (!this.rot) { this.yawT += this.yawV * dt; this.yawV *= Math.exp(-3 * dt); }
    this.yaw = damp(this.yaw, this.yawT, 10, dt); m.root.rotation.y = this.yaw;
    // eyes follow the hovered thing (or the cursor)
    let ax = this.mouse.x * 0.9, ay = this.mouse.y * 0.7; if (this.hoverPos) { const a = this.hoverPos.clone().project(this.cam), b = m.root.position.clone().project(this.cam); ax = clamp((a.x - b.x) * 2.2, -1, 1); ay = clamp((a.y - b.y) * 2.2, -1, 1); }
    m.update(dt, { vx: Math.sin(t * 0.9) * 0.3, vy: Math.sin(t * 1.3) * 0.2, aimX: ax, aimY: ay }); updateLook(m, dt, 0.5);
    const sel = this.part; this.shieldGhost.visible = sel === 'shield'; this.hl = Math.max(0, this.hl - dt);
    if (m.nucleus) m.nucleus.scale.setScalar((this.nucBase ?? 1) * (sel === 'nucleus' ? 1.14 + Math.sin(t * 6) * 0.05 : 1));
    m.u.uGlow.value = (sel === 'membrane' ? 0.12 + Math.sin(t * 4) * 0.08 : 0) + this.hl * 0.35 + (this.hover?.kind === 'phagoo' ? 0.08 : 0); m.u.uGlowC.value.set(0xffc0e0);
    if (sel === 'arms' && Math.random() < dt * 0.5) m.armState[Math.random() < 0.5 ? 0 : 1].wave = 1;
    m.root.updateMatrixWorld(true); m.arms.forEach((a, i) => a.handPivot.getWorldPosition(this.handProxies[i].position));
    this.contact.scale.set(1.1 * s, 0.7 * s, 1);
  }
  partAt(pt) { // which body part of PHAGOO is under a world point (nearest anchor by angle)
    const m = this.model, l = m.root.worldToLocal(pt.clone()).normalize(); let best = 'membrane', bd = -2;
    for (const [k, a] of Object.entries(ANCHORS)) { const d = V(...a).normalize().dot(l); if (d > bd) { bd = d; best = k; } } return best;
  }
  // ---------------------------------------------------------------- gene lab bench: petri dishes, specimen tray, jelly blobs
  buildLab() {
    const G = (this.bench = new THREE.Group()); G.position.set(BENCH.x, FLOOR, BENCH.z); G.rotation.y = BENCH.ry; this.scene.add(G);
    const cab = glbOr('cabinet', [4.6, 1.6, 1.5], () => { const g = new THREE.Group(); const cream = paint({ color: 0xfff0dc, rough: 0.55, clear: 0.3 }), mint = paint({ color: 0xa8e0d0, rough: 0.5, clear: 0.4 });
      mesh(rbox(4.6, 1.6, 1.5, 0.1), cream, { parent: g, outline: 0.02 }); for (let i = 0; i < 3; i++) { mesh(rbox(1.35, 0.62, 0.06, 0.06), mint, { parent: g, pos: [-1.5 + i * 1.5, 0.22, 0.76], outline: 0.012 }); mesh(rbox(1.35, 0.5, 0.06, 0.06), mint, { parent: g, pos: [-1.5 + i * 1.5, -0.45, 0.76], outline: 0.012 }); for (const y of [0.22, -0.45]) mesh(new THREE.SphereGeometry(0.055, 12, 8), paint({ color: 0xffd36b, rough: 0.3, metal: 0.5, clear: 1 }), { parent: g, pos: [-1.5 + i * 1.5, y, 0.82] }); } return g; });
    cab.position.y = 0.8; G.add(cab); mesh(rbox(4.8, 0.14, 1.65, 0.05), paint({ color: 0x5cc4b4, rough: 0.35, clear: 0.7 }), { parent: G, pos: [0, 1.66, 0], outline: 0.018 });
    // tilted light-table top
    const th = BENCH.tilt, L = 2.95, SG = (this.slab = new THREE.Group()); SG.position.set(0, 1.73, 0.72); SG.rotation.x = -th; G.add(SG);
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(-L * Math.sin(th), L * Math.cos(th)); sh.lineTo(-L * Math.sin(th), 0); sh.closePath();
    const wedge = new THREE.ExtrudeGeometry(sh, { depth: 4.4, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2 }); wedge.rotateY(-Math.PI / 2); wedge.translate(2.2, 0, 0);
    mesh(wedge, paint({ color: 0xf6e2d0, rough: 0.55, clear: 0.3 }), { parent: G, pos: [0, 1.73, 0.72], outline: 0.018 });
    this.slabC = cv(1024, 704); this.slabTex = ctex(this.slabC); const surf = mesh(new THREE.PlaneGeometry(4.25, 2.88), paint({ map: this.slabTex, emissiveMap: this.slabTex, emissive: 0xffffff, emissiveK: 0.1, rough: 0.5, clear: 0.4 }), { parent: SG, pos: [0, 1.5, 0.05], cast: false });
    this.hit(surf, { kind: 'slab' }); this.slabLight = new THREE.PointLight(0xdff2ff, 0.8, 4, 1.6); this.slabLight.position.set(0, 1.5, 1.2); SG.add(this.slabLight);
    // petri dishes
    this.dishes = [];
    for (const kind of ['active', 'passive']) for (let i = 0; i < 3; i++) {
      const d = new THREE.Group(); d.position.set(DISH_U[i], ROW_V[kind], 0.05); SG.add(d);
      const body = glbOr('petri_dish', [0.98, 0.98, 0.14], () => { const g = new THREE.Group(); mesh(new THREE.CylinderGeometry(0.49, 0.5, 0.12, 40).rotateX(Math.PI / 2), glassMat({ opacity: 0.35 }), { parent: g, pos: [0, 0, 0.06], cast: false }); mesh(new THREE.TorusGeometry(0.49, 0.025, 8, 48), glassMat({ opacity: 0.6 }), { parent: g, pos: [0, 0, 0.12], cast: false }); return g; });
      d.add(body); const agar = mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.05, 40).rotateX(Math.PI / 2), cellMaterial({ color: kind === 'active' ? 0xffa0bc : 0xbaa2ff, sheen: kind === 'active' ? 0xff5a8a : 0x8a60ff, opacity: 0.92, core: 0.8, wobble: 0.01 }), { parent: d, pos: [0, 0, 0.05], cast: false }); agar.material.map = null;
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 48), new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); ring.position.z = 0.03; ring.raycast = () => {}; d.add(ring);
      const lid = new THREE.Group(); lid.position.z = 0.16; d.add(lid); mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.06, 40).rotateX(Math.PI / 2), glassMat({ color: 0xdfe8f0, opacity: 0.55, core: 0.3 }), { parent: lid, cast: false });
      const lock = new THREE.Group(); lock.position.set(0, -0.05, 0.12); lid.add(lock); mesh(rbox(0.3, 0.24, 0.1, 0.04), paint({ color: 0xffc847, rough: 0.3, metal: 0.6, clear: 1 }), { parent: lock, outline: 0.01 }); mesh(new THREE.TorusGeometry(0.09, 0.03, 8, 20, Math.PI), paint({ color: 0xd8d8e8, rough: 0.25, metal: 0.8, clear: 1 }), { parent: lock, pos: [0, 0.12, 0] }); mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8).rotateX(Math.PI / 2), paint({ color: 0x2a1a20 }), { parent: lock, pos: [0, -0.02, 0.03] });
      const px = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.3, 16).rotateX(Math.PI / 2), proxyMat); px.position.z = 0.15; d.add(px);
      const dish = { kind, i, g: d, ring, lid, lockT: 0, shake: 0 }; this.hit(px, { kind: 'dish', dish }); this.dishes.push(dish);
    }
    const tray = mesh(rbox(4.1, 0.8, 0.06, 0.05), glassMat({ color: 0xf0f8ff, opacity: 0.4 }), { parent: SG, pos: [0, TRAY_V, 0.06], cast: false }); void tray;
  }
  drawSlab() {
    if (!this.slabC) return; const g = this.slabC.getContext('2d'), W = 1024, H = 704; const u2x = (u) => (u / 4.25 + 0.5) * W, v2y = (v) => (1 - (v - 0.06) / 2.88) * H;
    g.fillStyle = '#e6f3fb'; g.fillRect(0, 0, W, H); const gr = g.createRadialGradient(W * 0.55, H * 0.45, 50, W / 2, H / 2, 640); gr.addColorStop(0, 'rgba(255,255,255,0.85)'); gr.addColorStop(1, 'rgba(150,195,230,0.55)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(90,150,210,0.2)'; g.lineWidth = 2; for (let x = 0; x < W; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = 0; y < H; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const sl = slots(), lx = u2x(-1.72);
    for (const kind of ['active', 'passive']) {
      const v = ROW_V[kind], y0 = v2y(v), A = kind === 'active', c = A ? '#c0285a' : '#5a34b0';
      g.fillStyle = A ? 'rgba(255,120,160,0.16)' : 'rgba(150,120,255,0.16)'; rr(g, 14, y0 - 150, W - 28, 300, 34); g.fill();
      hand(g, A ? 'ACTIVE' : 'PASSIVE', lx, y0 - 34, { size: 40, color: c, jitter: 1.2, maxW: 170 }); hand(g, 'genes', lx, y0 + 12, { size: 30, color: c, maxW: 160 });
      hand(g, A ? 'press the key!' : 'always on', lx, y0 + 62, { size: 21, color: 'rgba(50,40,70,0.65)', font: BODY(), maxW: 170 });
      DISH_U.forEach((u, i) => { const x = u2x(u); g.strokeStyle = 'rgba(50,80,130,0.4)'; g.setLineDash([12, 9]); g.lineWidth = 5; g.beginPath(); g.arc(x, y0, 134, 0, TAU); g.stroke(); g.setLineDash([]);
        const lab = A ? KEYS[i] : ROMAN[i]; g.fillStyle = i < sl[kind] ? (A ? '#ff4a80' : '#7a50ff') : '#a8a0b0'; g.beginPath(); g.arc(x + 108, y0 + 100, 32, 0, TAU); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); hand(g, lab, x + 108, y0 + 102, { size: 32, color: '#fff', font: BODY(), weight: 900, maxW: 50 }); });
    }
    const ty = v2y(TRAY_V); g.fillStyle = 'rgba(80,170,160,0.14)'; rr(g, 14, ty - 112, W - 28, 214, 34); g.fill();
    hand(g, 'SPECIMENS', 30, ty - 88, { size: 26, align: 'left', color: '#2a6a68', jitter: 1.2 }); hand(g, 'drag a blob into a dish \u2197  or the beaker \u2190', W - 30, ty - 88, { size: 21, align: 'right', color: 'rgba(40,60,80,0.7)', font: BODY() });
    this.slabTex.needsUpdate = true;
  }
  slabPoint(u, v, lift = 0.32) { return this.slab.localToWorld(V(u, v, lift)); }
  trayPos(i, n) { if (n <= 7) return [(i - (n - 1) / 2) * 0.58, TRAY_V]; const per = Math.ceil(n / 2), row = Math.floor(i / per), col = i % per, cnt = Math.min(per, n - row * per), sp = Math.min(0.58, 3.9 / per); return [(col - (cnt - 1) / 2) * sp + (row ? sp * 0.25 : -sp * 0.25), row ? TRAY_V - 0.2 : TRAY_V + 0.2]; }
  makeBlob(id) {
    const d = MUTATIONS[id], BR = 0.31, col = d.merged ? [0xffd870, 0xffa020] : d.type === 'active' ? [0xff9fbe, 0xff4a80] : [0xbca6ff, 0x7a50ff];
    const root = new THREE.Group(), def = new THREE.Group(); def.matrixAutoUpdate = false; root.add(def); this.scene.add(root);
    const jm = cellMaterial({ color: col[0], sheen: col[1], opacity: 0.88, core: 0.4, wobble: 0.07, rough: 0.1 }); jm.map = null; jm.depthWrite = false; jm.userData.u.uGlow.value = 0.25; jm.userData.u.uGlowC.value.set(col[1]);
    const jelly = mesh(new THREE.IcosahedronGeometry(BR, 4), jm, { parent: def, cast: false }); jelly.renderOrder = 9;
    const im = iconModel(d.icon); im.obj.scale.setScalar(BR * 0.66); def.add(im.obj);
    const shine = new THREE.Mesh(new THREE.CircleGeometry(BR * 0.16, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false })); shine.position.set(-BR * 0.38, BR * 0.45, BR * 0.8); shine.scale.set(1, 0.6, 1); shine.rotation.z = 0.6; shine.renderOrder = 10; def.add(shine);
    const pips = []; for (let i = 0; i < 3; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex(), color: 0xffd040, transparent: true, depthWrite: false })); s.position.set((i - 1) * 0.13, BR * 1.3, 0.05); s.scale.setScalar(0.12); s.renderOrder = 11; s.raycast = () => {}; root.add(s); pips.push(s); }
    const px = new THREE.Mesh(new THREE.SphereGeometry(BR * 1.25, 10, 8), proxyMat); root.add(px);
    const b = { id, d, root, def, jelly, jm, im, pips, BR, pos: V(), vel: V(), tgt: V(), sq: 0, sqv: 0, wob: 0, hov: 0, where: null, born: 0, ph: Math.random() * 10 };
    this.hit(px, { kind: 'blob', b }); return b;
  }
  // place blobs from state: dishes (equipped), beaker, tray
  syncBlobs(snap) {
    const owned = Object.entries(S.mutations).filter(([, v]) => v.lv > 0).map(([k]) => k).filter((k) => MUTATIONS[k]); const sl = slots();
    for (const [id, b] of this.blobs) if (!owned.includes(id)) { this.scene.remove(b.root); this.hits = this.hits.filter((h) => h.userData.hit?.b !== b); this.blobs.delete(id); }
    this.beaker = this.beaker.filter((id) => owned.includes(id) && !S.equipped[MUTATIONS[id].type].includes(id));
    const tray = [];
    for (const id of owned) {
      let b = this.blobs.get(id), fresh = false; if (!b) { b = this.makeBlob(id); this.blobs.set(id, b); fresh = true; }
      const kind = MUTATIONS[id].type, i = S.equipped[kind].indexOf(id);
      if (i >= 0 && i < sl[kind]) b.where = { at: 'dish', kind, i }; else if (this.beaker.includes(id)) b.where = { at: 'beaker', j: this.beaker.indexOf(id) }; else { b.where = { at: 'tray' }; tray.push(b); }
      if (fresh) b.fresh = true;
    }
    tray.forEach((b, i) => (b.where.idx = i)); this.trayN = tray.length;
    for (const b of this.blobs.values()) { this.blobTarget(b); if (b.fresh || snap) { b.pos.copy(b.tgt); b.vel.set(0, 0, 0); if (b.fresh && !snap) { b.pos.y += 1.2; b.sqv = 6; } b.fresh = false; } for (let i = 0; i < 3; i++) b.pips[i].material.color.set(i < (S.mutations[b.id]?.lv || 0) ? 0xffd040 : 0x6a5a70); }
  }
  blobTarget(b) {
    const w = b.where; if (!w) return;
    if (w.at === 'dish') { const d = this.dishes.find((x) => x.kind === w.kind && x.i === w.i); b.tgt.copy(d.g.localToWorld(V(0, 0, 0.32))); }
    else if (w.at === 'beaker') b.tgt.copy(this.splicer.beaker.localToWorld(V((w.j ? 0.14 : -0.14), 0.42, 0)));
    else { const [u, v] = this.trayPos(w.idx, this.trayN); b.tgt.copy(this.slabPoint(u, v, 0.3)); }
  }
  tickBlobs(dt) {
    const t = this.t, M = new THREE.Matrix4(), R = new THREE.Matrix4(), Ri = new THREE.Matrix4(), Sc = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const b of this.blobs.values()) {
      const dragging = this.drag?.b === b; if (!dragging && b.where) this.blobTarget(b);
      const k = dragging ? 520 : 95, dmp = dragging ? 30 : 8.5, n = Math.ceil(dt / 0.008), h = dt / n, F = V(); // substepped springs: stable at any frame rate
      for (let i = 0; i < n; i++) { F.copy(b.tgt).sub(b.pos).multiplyScalar(k).addScaledVector(b.vel, -dmp); b.vel.addScaledVector(F, h); b.pos.addScaledVector(b.vel, h); b.sqv += (-b.sq * 190 - b.sqv * 9) * h; b.sq += b.sqv * h; } b.wob = Math.max(0, b.wob - dt * 1.5);
      const hv = this.hover?.kind === 'blob' && this.hover.b === b; b.hov = damp(b.hov, hv || dragging ? 1 : 0, 12, dt);
      const idle = Math.sin(t * 3 + b.ph) * 0.03, sp = b.vel.length(), st = clamp(sp * 0.045, 0, 0.45);
      const dir = sp > 0.05 ? b.vel.clone().normalize() : V(0, 1, 0); q.setFromUnitVectors(V(0, 1, 0), dir); R.makeRotationFromQuaternion(q); Ri.copy(R).invert();
      Sc.makeScale(1 / Math.sqrt(1 + st), 1 + st, 1 / Math.sqrt(1 + st)); M.multiplyMatrices(R, Sc).multiply(Ri);
      const sq = clamp(b.sq, -0.5, 0.6), base = (1 + b.hov * 0.14) * (1 + idle); Sc.makeScale(base * (1 + sq * 0.5), base * (1 - sq), base * (1 + sq * 0.5)); M.premultiply(Sc);
      M.setPosition(0, -sq * b.BR * 0.6, 0); b.def.matrix.copy(M); b.def.matrixWorldNeedsUpdate = true; b.root.position.copy(b.pos);
      b.jm.userData.u.uTime.value += dt * (1.2 + b.wob * 6); b.jm.userData.u.uWob.value = 0.05 + b.wob * 0.12; b.jm.userData.u.uGlow.value = 0.2 + b.hov * 0.35 + (b.where?.at === 'dish' ? 0.1 : 0);
      b.im.tick(dt, 1); b.pips.forEach((p, i) => { p.position.y = b.BR * (1.35 + b.hov * 0.25) + Math.sin(t * 4 + i + b.ph) * 0.02; p.material.opacity = 0.5 + b.hov * 0.5; });
    }
    // dishes: glow when a compatible blob is dragged, lids on locked slots
    const sl = slots(), dk = this.drag?.b?.d.type;
    for (const d of this.dishes) { const locked = d.i >= sl[d.kind]; d.lockT = damp(d.lockT, locked ? 1 : 0, 8, dt); d.lid.visible = d.lockT > 0.02; d.lid.position.z = 0.16 + (1 - d.lockT) * 0.8; d.lid.scale.setScalar(Math.max(0.01, d.lockT)); d.shake = Math.max(0, d.shake - dt * 3); d.g.position.x = DISH_U[d.i] + Math.sin(t * 50) * d.shake * 0.05;
      const tgtOn = dk && !locked && d.kind === dk ? 0.45 + Math.sin(t * 8) * 0.2 + (this.dropAt?.dish === d ? 0.35 : 0) : 0; d.ring.material.opacity = damp(d.ring.material.opacity, tgtOn, 12, dt); d.ring.material.color.set(d.kind === 'active' ? 0xff8fb1 : 0xb8a0ff); }
  }
  // ---------------------------------------------------------------- resource jars + EXP thermometer on the wall shelf
  buildShelf() {
    const G = (this.shelf = new THREE.Group()); G.position.set(4.35, 1.5, WALL + 0.5); G.scale.setScalar(1.25); this.scene.add(G);
    const wood = paint({ color: 0xffffff, map: woodTex(), rough: 0.5, clear: 0.4 }); mesh(rbox(4.5, 0.13, 0.7, 0.05), wood, { parent: G, outline: 0.016 }); for (const x of [-1.9, 1.9]) mesh(rbox(0.1, 0.4, 0.5, 0.03), wood, { parent: G, pos: [x, -0.26, -0.08], outline: 0.01 });
    const ITEM = { glucose: () => [rbox(0.13, 0.13, 0.13, 0.025), paint({ color: 0xffffff, rough: 0.25, clear: 1, sheenK: 0.5, sheen: 0xfff0c0 })], protein: () => [new THREE.TorusKnotGeometry(0.045, 0.018, 40, 6), paint({ color: 0xff7a9a, rough: 0.3, clear: 1 })], lipid: () => [new THREE.SphereGeometry(0.07, 14, 10), paint({ color: 0xffcc40, rough: 0.2, clear: 1, sheen: 0xfff0a0, sheenK: 0.6 })], enzyme: () => [new THREE.IcosahedronGeometry(0.06, 1), paint({ color: 0x5cc8ff, rough: 0.2, clear: 1 })] };
    const LID = { glucose: 0xffffff, protein: 0xff8fb1, lipid: 0xffd36b, enzyme: 0x7ad8ff };
    this.jars = MATS.map((k, i) => {
      const x = -1.55 + i * 0.86, J = new THREE.Group(); J.position.set(x, 0.065, 0.02); G.add(J);
      const [geo, mat] = ITEM[k](); const inst = new THREE.InstancedMesh(geo, mat, 22); inst.castShadow = true; inst.count = 0; inst.position.y = 0.04; J.add(inst); inst.raycast = () => {};
      const glass = mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.74, 28, 1, true), glassMat({ opacity: 0.25 }), { parent: J, pos: [0, 0.37, 0], cast: false }); glass.renderOrder = 6; glass.material.side = THREE.DoubleSide;
      mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 28), glassMat({ opacity: 0.35 }), { parent: J, pos: [0, 0.015, 0], cast: false });
      mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.1, 28), paint({ color: LID[k], rough: 0.4, clear: 0.8 }), { parent: J, pos: [0, 0.78, 0], outline: 0.012 }); mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.08, 16), paint({ color: 0x3a2030, rough: 0.5 }), { parent: J, pos: [0, 0.86, 0] });
      const c = cv(220, 128), tex = ctex(c); const tag = mesh(new THREE.PlaneGeometry(0.62, 0.36), paint({ map: tex, rough: 0.85, alphaTest: 0.4 }), { parent: J, pos: [0, 0.3, 0.33], rot: [0, 0, (i % 2 ? 1 : -1) * 0.06], cast: false });
      const px = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.95, 10), proxyMat); px.position.y = 0.45; J.add(px);
      const j = { k, J, inst, c, tex, tag, shown: -1, shake: 0, ph: i }; this.hit(px, { kind: 'jar', j }); return j;
    });
    // EXP thermometer
    const T = (this.thermo = new THREE.Group()); T.position.set(1.8, 0.07, 0.05); G.add(T); mesh(rbox(0.36, 1.3, 0.06, 0.05), paint({ color: 0xfff3e0, rough: 0.6 }), { parent: T, pos: [0, 0.62, -0.12], outline: 0.012 });
    { const c = cv(72, 260), g = c.getContext('2d'); paperBG(g, 72, 260, { color: '#fff6e6', seed: 41, shade: 0.12 }); g.strokeStyle = '#5a3a48'; g.lineWidth = 3; for (let i = 0; i <= 10; i++) { const y = 228 - i * 19; g.beginPath(); g.moveTo(i % 5 ? 50 : 44, y); g.lineTo(66, y); g.stroke(); } g.save(); g.translate(16, 130); g.rotate(-Math.PI / 2); hand(g, 'EXP', 0, 0, { size: 22, color: '#a02a40' }); g.restore();
      mesh(new THREE.PlaneGeometry(0.3, 1.08), paint({ map: ctex(c), rough: 0.8 }), { parent: T, pos: [0, 0.64, -0.085], cast: false }); } mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 16), glassMat({ opacity: 0.4 }), { parent: T, pos: [0, 0.6, 0], cast: false }); mesh(new THREE.SphereGeometry(0.15, 18, 14), paint({ color: 0xff3a50, rough: 0.2, clear: 1 }), { parent: T, pos: [0, 0.13, 0] });
    this.merc = mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 12), paint({ color: 0xff3a50, rough: 0.2, clear: 1, emissive: 0xff2040, emissiveK: 0.3 }), { parent: T, pos: [0, 0.2, 0] }); this.mercV = 0;
    this.lvC = cv(160, 110); this.lvTex = ctex(this.lvC); mesh(new THREE.PlaneGeometry(0.5, 0.34), paint({ map: this.lvTex, rough: 0.85, alphaTest: 0.4 }), { parent: T, pos: [0.44, 0.74, 0.08], rot: [0, -0.2, -0.08], cast: false });
    const tpx = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.4), proxyMat); tpx.position.set(0.2, 0.6, 0); T.add(tpx); this.hit(tpx, { kind: 'level' });
  }
  drawJar(j) {
    const g = j.c.getContext('2d'), W = 220, H = 128, n = have(j.k); g.clearRect(0, 0, W, H); paperBG(g, W - 8, H - 8, { x: 4, y: 4, color: '#fff9ea', torn: 4, seed: hashStr(j.k), shade: 0.15 });
    g.fillStyle = '#5a4048'; g.beginPath(); g.arc(W / 2, 16, 6, 0, TAU); g.fill(); glyph(g, j.k, 36, 60, 40); hand(g, String(n), 128, 58, { size: n > 999 ? 40 : 52, maxW: 130, color: n ? INK : '#a05a68', seed: n });
    hand(g, n ? MAT_NAME[j.k] : 'empty!', 120, 104, { size: 20, maxW: 150, color: '#6a5060', font: BODY() }); j.tex.needsUpdate = true;
    const cnt = j.k === 'glucose' ? Math.min(22, Math.ceil(n / 12)) : Math.min(22, n); if (cnt !== j.shown) { j.shown = cnt; const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), R = mulberry(hashStr(j.k)); for (let i = 0; i < cnt; i++) { const layer = Math.floor(i / 5), a = i * 2.4 + R(), rad = 0.06 + R() * 0.13; q.setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6)); m4.compose(V(Math.cos(a) * rad, 0.06 + layer * 0.12 + R() * 0.03, Math.sin(a) * rad), q, V(1, 1, 1)); j.inst.setMatrixAt(i, m4); } j.inst.count = cnt; j.inst.instanceMatrix.needsUpdate = true; }
  }
  drawLevel() { const g = this.lvC.getContext('2d'), W = 160, H = 110; g.clearRect(0, 0, W, H); paperBG(g, W - 8, H - 8, { x: 4, y: 4, color: '#fff3d0', torn: 3, seed: 9, shade: 0.15 }); hand(g, `LV ${S.level}`, W / 2, 44, { size: 42, maxW: 130 }); hand(g, `${S.exp}/${expFor(S.level)} exp`, W / 2, 86, { size: 19, maxW: 136, color: '#6a5060', font: BODY() }); this.lvTex.needsUpdate = true; }
  tickShelf(dt) {
    for (const j of this.jars) { j.shake = Math.max(0, j.shake - dt * 2.5); j.J.rotation.z = Math.sin(this.t * 45 + j.ph) * j.shake * 0.12; j.J.position.y = 0.065 + Math.abs(Math.sin(this.t * 30)) * j.shake * 0.08; const hv = this.hover?.kind === 'jar' && this.hover.j === j; j.J.scale.setScalar(damp(j.J.scale.x, hv ? 1.08 : 1, 12, dt)); }
    const f = clamp(S.exp / expFor(S.level)); this.mercV = damp(this.mercV, f, 3, dt); this.merc.scale.y = Math.max(0.02, this.mercV * 0.86); this.merc.position.y = 0.2 + this.merc.scale.y * 0.5;
  }
  // ---------------------------------------------------------------- gene splicer (beaker on a doctor's stool) for MERGES
  buildSplicer() {
    const G = new THREE.Group(); G.position.set(STOOL.x, FLOOR, STOOL.z); this.scene.add(G);
    const stool = glbOr('stool', [1.0, 1.05, 1.0], () => { const g = new THREE.Group(); const chrome = paint({ color: 0xe0e4f0, rough: 0.2, metal: 0.85, clear: 1 }); mesh(new THREE.CylinderGeometry(0.5, 0.48, 0.16, 32), paint({ color: 0xff8fb1, rough: 0.45, clear: 0.6 }), { parent: g, pos: [0, 0.44, 0], outline: 0.016 }); mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.75, 12), chrome, { parent: g, pos: [0, 0.0, 0] });
      for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU, leg = mesh(rbox(0.5, 0.06, 0.08, 0.03), chrome, { parent: g, pos: [Math.cos(a) * 0.25, -0.42, Math.sin(a) * 0.25], rot: [0, -a, 0] }); void leg; mesh(new THREE.SphereGeometry(0.06, 10, 8), paint({ color: 0x3a2a30, rough: 0.5 }), { parent: g, pos: [Math.cos(a) * 0.48, -0.47, Math.sin(a) * 0.48] }); } return g; });
    stool.position.y = 0.53; G.add(stool);
    const dev = new THREE.Group(); dev.position.y = 1.08; G.add(dev); mesh(rbox(0.95, 0.3, 0.85, 0.12), paint({ color: 0xb8a8e8, rough: 0.35, clear: 0.8 }), { parent: dev, pos: [0, 0.15, 0], outline: 0.016 });
    this.spBtn = mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.07, 18).rotateX(Math.PI / 2), paint({ color: 0xff3050, rough: 0.25, clear: 1, emissive: 0xff2040, emissiveK: 0.2 }), { parent: dev, pos: [0.28, 0.16, 0.44] });
    mesh(new THREE.TorusGeometry(0.08, 0.02, 8, 20), paint({ color: 0xffffff, rough: 0.3 }), { parent: dev, pos: [-0.25, 0.16, 0.44] });
    this.spDial = mesh(rbox(0.1, 0.02, 0.02, 0.008), paint({ color: 0x2a1a20 }), { parent: dev, pos: [-0.25, 0.16, 0.455] });
    const bk = new THREE.Group(); bk.position.y = 0.3; dev.add(bk);
    mesh(new THREE.CylinderGeometry(0.4, 0.36, 0.95, 32, 1, true), glassMat({ opacity: 0.28 }), { parent: bk, pos: [0, 0.48, 0], cast: false }).material.side = THREE.DoubleSide;
    mesh(new THREE.TorusGeometry(0.4, 0.025, 8, 40).rotateX(Math.PI / 2), glassMat({ opacity: 0.6 }), { parent: bk, pos: [0, 0.955, 0], cast: false });
    const liq = mesh(new THREE.CylinderGeometry(0.37, 0.345, 0.62, 32), cellMaterial({ color: 0x7affc0, sheen: 0x20e090, opacity: 0.85, core: 0.75, wobble: 0.03 }), { parent: bk, pos: [0, 0.33, 0], cast: false }); liq.material.map = null; liq.material.depthWrite = false; liq.renderOrder = 7;
    const bub = []; for (let i = 0; i < 7; i++) { const s = mesh(new THREE.SphereGeometry(0.025 + (i % 3) * 0.012, 8, 6), glassMat({ color: 0xffffff, opacity: 0.6 }), { parent: bk, cast: false }); bub.push(s); }
    this.recC = cv(420, 300); this.recTex = ctex(this.recC); const rec = mesh(new THREE.PlaneGeometry(0.98, 0.7), paint({ map: this.recTex, rough: 0.85, alphaTest: 0.4 }), { parent: G, pos: [0.0, 0.66, 0.55], rot: [-0.06, 0, -0.05], cast: false });
    const px = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.6, 12), proxyMat); px.position.y = 1.4; G.add(px);
    this.splicer = { G, dev, beaker: bk, liq, bub, spin: 0, shake: 0, glow: 0 }; this.hit(px, { kind: 'splicer' }); this.hit(rec, { kind: 'recipe' });
    this.drawRecipe = () => { const g = this.recC.getContext('2d'), W = 420, H = 300; g.clearRect(0, 0, W, H); paperBG(g, W, H, { color: '#fffaf0', torn: 5, ruled: 40, seed: 31, shade: 0.15 }); hand(g, 'GENE SPLICER', W / 2, 36, { size: 36, maxW: W - 40, color: '#4a2a6a' });
      MERGES.forEach((M, i) => { const y = 106 + i * 92, done = !!S.mutations[M.out]?.lv; hand(g, `${MUTATIONS[M.a]?.name || M.a}${M.need > 1 ? ' Lv' + M.need : ''} + ${MUTATIONS[M.b]?.name || 'Spin Push'}`, W / 2, y, { size: 22, maxW: W - 40, font: BODY(), color: '#3a2840' }); hand(g, '= ' + MUTATIONS[M.out].name, W / 2, y + 34, { size: 28, maxW: W - 60, color: done ? '#2f6a2a' : RED }); if (done) stampMark(g, W - 90, y + 16, 12, -0.25, 'DONE', '#2f8a3a'); });
      this.recTex.needsUpdate = true; };
  }
  tickSplicer(dt) {
    const sp = this.splicer, t = this.t; sp.spin = Math.max(0, sp.spin - dt); const k = sp.spin > 0 ? Math.min(1, sp.spin * 1.5) : 0;
    sp.beaker.rotation.y += dt * (0.3 + k * 26); sp.dev.position.x = Math.sin(t * 60) * k * 0.025; sp.liq.material.userData.u.uTime.value += dt * (1 + k * 8); sp.shake = Math.max(0, sp.shake - dt * 3); sp.G.rotation.z = Math.sin(t * 50) * sp.shake * 0.04;
    sp.bub.forEach((b, i) => { const u = (t * (0.35 + k) + i * 0.143) % 1; b.position.set(Math.cos(i * 2.1 + t) * 0.2, 0.08 + u * 0.55, Math.sin(i * 2.1 + t) * 0.2); b.scale.setScalar(0.6 + u * 0.8); });
    this.spDial.rotation.z = -t * (1 + k * 20); this.spBtn.material.emissiveIntensity = 0.2 + (this.matchHint ? 0.8 + Math.sin(t * 8) * 0.5 : 0) + k * 2;
  }
  // which merge recipe do the beaker contents (+ innate abilities) satisfy?
  recipeFor(ids) { for (const M of MERGES) { const need = [M.a, M.b].filter((x) => MUTATIONS[x]); if (need.every((x) => ids.includes(x)) && ids.every((x) => need.includes(x))) return M; } return null; }
  tryMerge() {
    const M = this.recipeFor(this.beaker); this.matchHint = false; if (!M) { const part1 = MERGES.find((R) => this.beaker.some((x) => x === R.a || x === R.b)); if (part1 && this.beaker.length === 1) { const other = this.beaker[0] === part1.a ? part1.b : part1.a; this.flashNote('splice', this.splicer.beaker, 'Half a recipe!', `Add ${MUTATIONS[other]?.name || other} to splice ${MUTATIONS[part1.out].name}.`); } else if (this.beaker.length > 1) { this.flashNote('splice', this.splicer.beaker, 'Fizzle...', 'These genes refuse to mix. Check the recipe card!'); sfx('ui_error'); this.splicer.shake = 1; } else if (this.beaker.length === 1) { this.flashNote('splice', this.splicer.beaker, 'Hmm...', `No recipe uses ${MUTATIONS[this.beaker[0]]?.name || 'that gene'} (yet). Check the recipe card!`); sfx('bubble', { pitch: 0.7 }); } return; }
    const lvA = S.mutations[M.a]?.lv || 0, done = !!S.mutations[M.out]?.lv, miss = [];
    if (done) miss.push(`You already have ${MUTATIONS[M.out].name}!`); if (lvA < M.need) miss.push(`${MUTATIONS[M.a].name} must be Lv.${M.need} (now Lv.${lvA}).`); if (!canAfford(M.cost)) miss.push('Need ' + Object.entries(M.cost).map(([k, v]) => `${v} ${MAT_NAME[k]}`).join(' + ') + '.');
    if (miss.length) { this.matchHint = true; this.flashNote('splice', this.splicer.beaker, 'Not yet!', miss.join(' ')); sfx('ui_error'); this.splicer.shake = 1; this.react('sad', 1.2, 0.3); return; }
    // SPLICE!
    this.busy = 1.4; const sp = this.splicer; sp.spin = 1.3; sfx('spin'); sfx('bubble', { pitch: 0.7 }); this.react('shock', 1.3, 0.3);
    setTimeout(() => { if (!this.phase) return; pay(M.cost); addMutation(M.out); this.flyCost(M.cost, sp.beaker.localToWorld(V(0, 0.6, 0))); this.beaker = []; this.syncBlobs(); const nb = this.blobs.get(M.out); if (nb) { nb.pos.copy(sp.beaker.localToWorld(V(0, 0.9, 0))); nb.vel.set(0, 9, 3); nb.sqv = -8; nb.wob = 1; }
      const p = sp.beaker.localToWorld(V(0, 1.0, 0)); this.sparks.burst(p, 40, { color: [0xffe08a, 0xff8fb1, 0x9affd0, 0xc8a0ff], speed: 5, life: 1.2, size: 0.3, up: 3 }); sfx('mutation'); sfx('ui_upgrade'); sfx('sparkle'); this.react('love', 2.2, 0.9); this.model.armState.forEach((a) => (a.wave = 1.4)); this.dirty = true; }, 1100);
  }
  // ---------------------------------------------------------------- rubber stamp + flying resources (purchase feedback)
  buildStamp() {
    const st = (this.stamp = new THREE.Group()); st.visible = false; this.scene.add(st);
    mesh(rbox(0.5, 0.14, 0.34, 0.04), paint({ color: 0xd0213a, rough: 0.6 }), { parent: st, pos: [0, 0, 0], outline: 0.01 }); mesh(rbox(0.56, 0.12, 0.4, 0.04), paint({ color: 0xb4783c, map: woodTex(), rough: 0.5, clear: 0.5 }), { parent: st, pos: [0, 0.13, 0], outline: 0.01 });
    mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.36, 14), paint({ color: 0xb4783c, map: woodTex(), rough: 0.5 }), { parent: st, pos: [0, 0.37, 0] }); mesh(new THREE.SphereGeometry(0.13, 16, 12), paint({ color: 0xd0213a, rough: 0.3, clear: 1 }), { parent: st, pos: [0, 0.6, 0] });
    st.traverse((o) => { o.raycast = () => {}; }); this.stampA = null; this.flyers = [];
  }
  flyCost(cost, to) {
    for (const [k, v] of Object.entries(cost)) { const j = this.jars.find((x) => x.k === k); if (!j) continue; j.shake = 1; const from = j.J.localToWorld(V(0, 0.8, 0)); const n = Math.min(6, Math.max(2, Math.ceil(k === 'glucose' ? v / 40 : v)));
      for (let i = 0; i < n; i++) { const m = new THREE.Mesh(j.inst.geometry, j.inst.material); m.scale.setScalar(1.6); m.raycast = () => {}; this.scene.add(m); this.flyers.push({ m, from: from.clone(), to: to.clone(), mid: from.clone().lerp(to, 0.5).add(V(rand(-0.5, 0.5), 1.6 + rand(0, 0.8), 1)), t: -i * 0.05, dur: 0.5 + rand(0, 0.12), spin: V(rand(-9, 9), rand(-9, 9), rand(-9, 9)) }); } }
  }
  tickFx(dt) {
    this.sparks.update(dt);
    this.flyers = this.flyers.filter((f) => { f.t += dt; const u = clamp(f.t / f.dur); if (f.t < 0) { f.m.visible = false; return true; } f.m.visible = true; const a = f.from.clone().lerp(f.mid, u), b = f.mid.clone().lerp(f.to, u); f.m.position.copy(a.lerp(b, u)); f.m.rotation.x += f.spin.x * dt; f.m.rotation.y += f.spin.y * dt; f.m.scale.setScalar(1.6 * (1 - u * 0.6)); if (u >= 1) { this.scene.remove(f.m); this.sparks.burst(f.to, 2, { color: 0xffffff, size: 0.12, speed: 1.5, life: 0.3 }); return false; } return true; });
    const A = this.stampA; if (A) { A.t += dt; const st = this.stamp, nd = A.nd, base = this.board.localToWorld(V(nd.x, nd.y + 0.05, 0.1)), n = V(0, 0, 1).applyQuaternion(this.board.quaternion);
      st.visible = true; st.quaternion.copy(this.board.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 - 0.5, 0, -0.2)));
      let h; if (A.t < A.delay) { h = 2.4; st.scale.setScalar(Math.min(1, A.t * 5)); } else { const u = A.t - A.delay; h = u < 0.11 ? 2.4 * (1 - ease.in(u / 0.11)) : u < 0.26 ? 0 : 2.4 * ease.inOut(Math.min(1, (u - 0.26) / 0.3)); if (u >= 0.11 && !A.hit) { A.hit = true; this.onStamp(nd); } st.scale.set(1, u > 0.11 && u < 0.26 ? 0.75 : 1, 1); if (u > 0.6) { st.visible = false; this.stampA = null; } }
      st.position.copy(base).addScaledVector(n, 0.07 + h + 0.05); st.position.y += h * 0.2; }
  }
  onStamp(nd) {
    nd.stampPending = false; this.drawCard(nd); nd.shake = 0.6; nd.popV += 4; const p = this.board.localToWorld(V(nd.x, nd.y, 0.4));
    this.sparks.burst(p, 26, { color: [0xffe08a, 0xffffff, 0xff8fb1], speed: 4, life: 0.9, size: 0.26, up: 2 }); sfx('wall_bonk', { pitch: 0.8 }); sfx('ui_upgrade'); sfx('sparkle', { vol: 0.8 });
    const m = this.model; m.flash = 1; this.hl = 1.5; this.react('joy', 1.8, 0.9); m.armState.forEach((a) => (a.wave = 1.3)); this.look(); this.refreshBoard();
    for (const y of this.yarns) if (y.userData.ab[0] === nd) { y.userData.grow = 0; }
  }
  buy(nd) {
    const st = this.cardState(nd), n = nd.n;
    if (st.own) { sfx('ui_click', { pitch: 1.3 }); this.react('smug', 1); nd.shake = 0.3; return; }
    if (!st.reqOk) { sfx('ui_error'); nd.shake = 1; this.react('sad', 1.2, 0.2); this.flashNote('lock' + n.id, nd.card, 'Locked!', 'Evolve ' + n.req.filter((r) => !S.nodes[r]).map((r) => PARTS[nd.part].nodes.find((x) => x.id === r)?.name).join(' + ') + ' first.'); return; }
    if (!st.afford) { sfx('ui_error'); nd.shake = 1; this.react('shock', 1.2, 0.2); for (const [k, v] of Object.entries(n.cost)) if (have(k) < v) { const j = this.jars.find((x) => x.k === k); if (j) j.shake = 1; } return; }
    if (!buyNode(nd.part, n.id)) { sfx('ui_error'); return; }
    nd.stampPending = true; this.drawCard(nd); this.flyCost(n.cost, this.board.localToWorld(V(nd.x, nd.y, 0.5))); this.stampA = { nd, t: 0, delay: 0.42, hit: false }; sfx('pickup_item'); this.react('shock', 0.6, 0.2);
  }
  // ---------------------------------------------------------------- state sync
  syncAll(snap) {
    const m = this.model, P = this.ui.game?.player; if (P?.model.acc.hat && !m.acc.hat) { m.addHat('heli'); } if (m.acc.hat) m.propBroken = P?.model.propBroken;
    this.look(); this.syncBlobs(snap); this.jars.forEach((j) => this.drawJar(j)); this.drawLevel(); this.drawChart(); this.drawSlab(); this.drawRecipe(); if (this.cards?.length) this.refreshBoard();
  }
  // ---------------------------------------------------------------- input
  ndc(e) { this.mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); return this.mouse; }
  pick(ignore) { this.ray.setFromCamera(this.mouse, this.cam); const hs = this.ray.intersectObjects(this.hits, false); for (const h of hs) { const d = h.object.userData.hit; if (!d || (ignore && d.b === ignore)) continue; if (!h.object.parent || !this.inScene(h.object)) continue; return { ...d, point: h.point, obj: h.object }; } return null; }
  inScene(o) { while (o.parent) o = o.parent; return o === this.scene; }
  onDown(e) {
    if (this.phase !== 'clinic' || e.button !== 0) return; this.ndc(e); this.dom.setPointerCapture?.(e.pointerId); const h = this.pick();
    this.press = { x: e.clientX, y: e.clientY, h, moved: false };
    if (h?.kind === 'blob' && this.busy <= 0) { const b = h.b; this.drag = { b, from: { ...b.where } }; b.where = null; b.sqv -= 5; b.wob = 1; sfx('bubble', { pitch: 1.3 }); this.note.hide(); this.ui.cursor?.classList.add('ck-grab'); if (this.drag.from.at === 'beaker') this.beaker = this.beaker.filter((x) => x !== b.id); }
  }
  onMove(e) {
    this.ndc(e); this.mouseIn = true; const P = this.press; if (P && !P.moved && Math.hypot(e.clientX - P.x, e.clientY - P.y) > 5) { P.moved = true; if (P.h?.kind === 'phagoo' && !this.drag) { this.rot = { x: e.clientX, yaw: this.yawT }; this.ui.cursor?.classList.add('ck-grab'); } }
    if (this.rot) { const ny = this.rot.yaw + (e.clientX - this.rot.x) * 0.012; this.yawV = (ny - this.yawT) / Math.max(1 / 60, engine.realDt || 1 / 60); this.yawT = ny; }
  }
  onUp(e) {
    if (this.phase !== 'clinic') { this.press = null; return; } this.ndc(e); const P = this.press; this.press = null; this.ui.cursor?.classList.remove('ck-grab');
    if (this.drag) { this.dropBlob(); return; }
    if (this.rot) { this.rot = null; return; }
    if (!P || P.moved || !P.h) return; const h = this.pick(); if (!h || h.kind !== P.h.kind) return;
    if (h.kind === 'node' && h.nd === P.h.nd) this.buy(h.nd);
    else if (h.kind === 'tab') { if (h.t.k !== this.part) { sfx('ui_click'); sfx('door', { vol: 0.25, pitch: 1.6 }); this.selectPart(h.t.k); } }
    else if (h.kind === 'phagoo') { const k = h.part || this.partAt(h.point); this.selectPart(k); }
    else if (h.kind === 'dish' && h.dish.i >= slots()[h.dish.kind]) { sfx('ui_click'); this.selectPart('nucleus'); h.dish.shake = 0.5; }
    else if (h.kind === 'jar') { sfx('pickup_item', { pitch: 1.2 }); h.j.shake = 0.6; }
    else if (h.kind === 'splicer') { if (this.beaker.length) this.tryMerge(); else { sfx('bubble'); this.splicer.shake = 0.5; } }
    else if (h.kind === 'level' || h.kind === 'chart') { sfx('ui_click'); this.react('flex', 1.2, 0.5); }
  }
  selectPart(k) {
    if (k === this.part) { this.react('happy', 0.8, 0.3); return; } sfx('ui_click'); this.hl = 1; this.setPart(k);
    const m = this.model; m.squash(0.35); if (k === 'arms') m.armState[1].wave = 1.2; this.react(k === 'stomach' ? 'yum' : k === 'shield' ? 'determined' : k === 'nucleus' ? 'smug' : k === 'flagella' ? 'joy' : 'happy', 1.2, 0.35);
  }
  dropBlob() {
    const D = this.drag, b = D.b; this.drag = null; const at = this.dropAt; this.dropAt = null; const kind = b.d.type; b.sqv += 7; b.wob = 1;
    const back = (msg) => { b.where = D.from; if (D.from.at === 'beaker') this.beaker.push(b.id); sfx('ui_error'); if (msg) this.flashNote('drop', b.root, msg[0], msg[1]); this.syncBlobs(); };
    if (at?.dish) { const d = at.dish; if (d.i >= slots()[d.kind]) { d.shake = 1; return back(['Locked dish!', `Grow your Nucleus to unlock ${d.kind} slot ${d.kind === 'active' ? KEYS[d.i] : ROMAN[d.i]}.`]); }
      if (d.kind !== kind) { d.shake = 1; this.react('shock', 1, 0.2); return back([`That's a ${kind} gene!`, `${b.d.name} goes in a ${kind.toUpperCase()} dish.`]); }
      if (D.from.at === 'dish' && D.from.kind === kind && D.from.i === d.i) { b.where = D.from; sfx('bubble'); return; }
      equip(kind, d.i, b.id); sfx('splash', { vol: 0.6 }); sfx('ui_upgrade', { vol: 0.7 }); this.sparks.burst(b.pos, 14, { color: kind === 'active' ? 0xff8fb1 : 0xc8a0ff, speed: 2.5, size: 0.2, life: 0.6 }); this.react('flex', 1.4, 0.6); this.look(); }
    else if (at?.beaker) { if (D.from.at === 'dish') { S.equipped[D.from.kind][D.from.i] = null; bus.emit('equip'); } this.beaker = this.beaker.filter((x) => x !== b.id); this.beaker.push(b.id); while (this.beaker.length > 2) this.beaker.shift(); sfx('splash', { pitch: 1.3, vol: 0.6 }); sfx('bubble', { pitch: 0.8 }); this.syncBlobs(); this.tryMerge(); return; }
    else { if (D.from.at === 'dish') { S.equipped[D.from.kind][D.from.i] = null; bus.emit('equip'); this.react('neutral', 0.8, 0.2); this.look(); } sfx('bubble', { pitch: 0.9 }); }
    this.syncBlobs();
  }
  dragUpdate() {
    const D = this.drag; if (!D) return; this.ray.setFromCamera(this.mouse, this.cam); const n = V(0, 0, 1).applyQuaternion(this.slab.getWorldQuaternion(new THREE.Quaternion())); const p0 = this.slab.localToWorld(V(0, 0, 0.75));
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, p0), hit = V(); if (!this.ray.ray.intersectPlane(pl, hit)) return; const b = D.b;
    // snap target: dish / beaker / free
    let best = null, bd = 0.62; for (const d of this.dishes) { const c = d.g.localToWorld(V(0, 0, 0.32)); const dd = c.distanceTo(hit) - 0.1; if (dd < bd) { bd = dd; best = d; } }
    const bpos = this.splicer.beaker.localToWorld(V(0, 0.5, 0)); const sp = bpos.clone().project(this.cam), mp = this.mouse; const nearBeaker = Math.hypot((sp.x - mp.x) * this.cam.aspect, sp.y - mp.y) < 0.14;
    this.dropAt = nearBeaker ? { beaker: true } : best ? { dish: best } : null;
    if (this.dropAt?.dish) b.tgt.copy(best.g.localToWorld(V(0, 0, 0.62))); else if (nearBeaker) b.tgt.copy(bpos).add(V(0, 0.55, 0)); else b.tgt.copy(hit);
  }
  dropDrag() { if (this.drag) { const D = this.drag; this.drag = null; D.b.where = D.from; if (D.from.at === 'beaker') this.beaker.push(D.b.id); this.syncBlobs(); } this.rot = null; this.press = null; this.ui.cursor?.classList.remove('ck-grab', 'ck-hot'); }
  flashNote(key, obj, title, body) { const p = obj.isVector3 ? obj : obj.getWorldPosition(V()); this.flash = { t: 2.6, key: 'f:' + key + title, p, title, body }; }
  // hover → tooltip content
  updateHover() {
    const h = this.drag || !this.mouseIn ? null : this.pick(); const prev = this.hover; this.hover = h; const key = (x) => x && (x.kind + (x.nd?.n.id || x.t?.k || x.b?.id || x.j?.k || (x.dish ? x.dish.kind + x.dish.i : '') || x.part || ''));
    if (h?.kind === 'phagoo' && !h.part) h.part = this.partAt(h.point);
    if (key(h) !== key(prev) && h && h.kind !== 'slab') sfx('ui_hover', { vol: 0.5 });
    this.ui.cursor?.classList.toggle('ck-hot', !!h && h.kind !== 'slab');
    this.hoverPos = h ? (h.kind === 'node' ? h.nd.g.getWorldPosition(V()) : h.kind === 'blob' ? h.b.pos.clone() : h.point.clone()) : this.drag ? this.drag.b.pos.clone() : null;
    if (this.flash) { this.flash.t -= engine.realDt; const F = this.flash; this.note.show(F.key, F.p, (g, W, H) => this.drawMsg(g, W, H, F.title, F.body)); if (F.t <= 0 || (h && key(h) !== key(prev) && F.t < 2.2)) this.flash = null; return; }
    if (!h || h.kind === 'slab') { this.note.hide(); return; }
    const N = this.note;
    if (h.kind === 'node') N.show('n' + h.nd.n.id + h.nd.state + S.glucose + JSON.stringify(S.mats), h.nd.g.getWorldPosition(V()), (g, W, H) => this.drawNodeNote(g, W, H, h.nd));
    else if (h.kind === 'blob') N.show('b' + h.b.id + (S.mutations[h.b.id]?.lv || 0), h.b.pos, (g, W, H) => this.drawBlobNote(g, W, H, h.b));
    else if (h.kind === 'tab') { const p = PARTS[h.t.k]; N.show('t' + h.t.k, h.t.g.getWorldPosition(V()), (g, W, H) => this.drawMsg(g, W, H, p.name, p.desc + ` (${p.nodes.filter((n) => S.nodes[n.id]).length}/${p.nodes.length} evolved)`)); }
    else if (h.kind === 'phagoo') { const p = PARTS[h.part]; N.show('p' + h.part, this.model.root.localToWorld(V(...ANCHORS[h.part]).multiplyScalar(0.8)), (g, W, H) => this.drawMsg(g, W, H, p.name, h.part === this.part ? p.desc : 'Click to open the ' + p.name + ' folder. Drag to spin me around!')); }
    else if (h.kind === 'dish') { const d = h.dish, sl = slots(), lab = d.kind === 'active' ? `key ${KEYS[d.i]}` : `slot ${ROMAN[d.i]}`; const id = S.equipped[d.kind][d.i]; N.show('d' + d.kind + d.i + id + sl[d.kind], d.g.getWorldPosition(V()), (g, W, H) => this.drawMsg(g, W, H, `${d.kind === 'active' ? 'Active' : 'Passive'} dish (${lab})`, d.i >= sl[d.kind] ? `Locked! Buy "Gene Slot ${ROMAN[d.i]} (${d.kind === 'active' ? 'Active' : 'Passive'})" in the Nucleus folder. Click to go there.` : id ? `${MUTATIONS[id].name} is growing here. Drag it out to unequip.` : `Empty. Drag a ${d.kind} gene blob in here to equip it${d.kind === 'active' ? ' (use it with ' + KEYS[d.i] + ')' : ''}.`)); }
    else if (h.kind === 'jar') { const k = h.j.k; N.show('j' + k + have(k), h.j.J.getWorldPosition(V()).add(V(0, 0.5, 0)), (g, W, H) => this.drawMsg(g, W, H, `${MAT_NAME[k]} × ${have(k)}`, MAT_FLAVOR[k], k)); }
    else if (h.kind === 'level') N.show('lv' + S.level + S.exp, this.thermo.getWorldPosition(V()).add(V(0, 0.6, 0)), (g, W, H) => this.drawMsg(g, W, H, `Level ${S.level}`, `${S.exp} / ${expFor(S.level)} EXP to the next level. Each level: more health & punch power. Eat germs to grow!`));
    else if (h.kind === 'chart') N.show('chart' + S.level + JSON.stringify(S.nodes) + JSON.stringify(S.equipped), this.chart.getWorldPosition(V()), (g, W, H) => this.drawStatsNote(g, W, H));
    else if (h.kind === 'splicer' || h.kind === 'recipe') N.show('sp' + this.beaker.join() + JSON.stringify(S.mutations), this.splicer.beaker.getWorldPosition(V()).add(V(0, 0.4, 0)), (g, W, H) => this.drawSpliceNote(g, W, H));
  }
  drawMsg(g, W, H, title, body, glyphK) { noteBase(g, W, H, hashStr(title)); let x = 52; if (glyphK) { glyph(g, glyphK, 76, 80, 52); x = 112; } hand(g, title, x, 80, { size: 42, align: 'left', maxW: W - x - 40 }); const y = noteText(g, body, 52, 140, W - 100); return Math.min(H, y + 30); }
  drawNodeNote(g, W, H, nd) {
    const n = nd.n, st = this.cardState(nd); noteBase(g, W, H, hashStr(n.id)); hand(g, n.name, 52, 74, { size: 44, align: 'left', maxW: W - 110 });
    let y = noteText(g, n.desc, 52, 134, W - 100, { size: 27 }); y += 12;
    if (st.own) { hand(g, '✦ Evolved! Look at me go!', 52, y + 10, { size: 30, align: 'left', color: GOLD, maxW: W - 100 }); y += 60; }
    else { costRow(g, n.cost, 52, y + 10, 36); y += 54; const reqs = (n.req || []).filter((r) => !S.nodes[r]).map((r) => PARTS[nd.part].nodes.find((x) => x.id === r)?.name);
      hand(g, !st.reqOk ? 'Needs: ' + reqs.join(' + ') : st.afford ? 'Click to evolve!' : 'Not enough resources...', 52, y + 10, { size: 28, align: 'left', maxW: W - 100, color: !st.reqOk ? '#7a6a80' : st.afford ? '#2f6a2a' : RED, font: !st.reqOk || !st.afford ? BODY() : undefined }); y += 50; }
    return Math.min(H, y + 20);
  }
  drawBlobNote(g, W, H, b) {
    const d = b.d, lv = S.mutations[b.id]?.lv || 1, xp = S.mutations[b.id]?.xp || 0; noteBase(g, W, H, hashStr(b.id)); hand(g, d.name, 52, 74, { size: 44, align: 'left', maxW: W - 200 });
    for (let i = 0; i < 3; i++) { g.save(); g.translate(W - 130 + i * 36, 74); g.fillStyle = i < lv ? '#ffc020' : 'rgba(90,70,90,0.25)'; g.beginPath(); for (let k = 0; k < 10; k++) { const a = (k / 10) * TAU - Math.PI / 2, r = k % 2 ? 7 : 16; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); g.restore(); }
    const tag = `${d.merged ? 'MERGED ' : ''}${d.type.toUpperCase()} GENE${d.cd ? ' · ' + d.cd + 's cooldown' : ''}`; hand(g, tag, 52, 120, { size: 22, align: 'left', font: BODY(), color: d.type === 'active' ? '#b02a50' : '#5a3aa0', maxW: W - 100 });
    let y = noteText(g, d.desc, 52, 166, W - 100, { size: 25 }); y += 8; hand(g, `Lv.${lv}: ${d.lv[lv - 1]}`, 52, y + 10, { size: 25, align: 'left', font: BODY(), color: '#2a4a8a', maxW: W - 100 }); y += 44;
    if (lv < 3) { g.fillStyle = 'rgba(90,70,90,0.18)'; rr(g, 52, y, W - 104, 16, 8); g.fill(); g.fillStyle = '#ff8fb1'; rr(g, 52, y, Math.max(16, (W - 104) * (xp / lv)), 16, 8); g.fill(); y += 34; noteText(g, 'Eat the same germ again to evolve it.', 52, y + 6, W - 100, { size: 21, color: '#7a6a80' }); y += 34; }
    return Math.min(H, y + 20);
  }
  drawStatsNote(g, W, H) { const st = stats(); noteBase(g, W, H, 5); hand(g, `PHAGOO · Level ${S.level}`, 52, 74, { size: 40, align: 'left', maxW: W - 100 }); const rows = [['Health', st.maxHp], ['Damage', Math.round(st.dmg * 100) + '%'], ['Reach', Math.round(st.reach * 100) + '%'], ['Speed', Math.round(st.speed * 100) + '%'], ['Shield', Math.round(st.shieldMax)], ['Armor', Math.round(st.armor * 100) + '%'], ['Digest', Math.round(st.digest * 100) + '%'], ['Stomach', st.stomach]];
    rows.forEach(([a, b], i) => { const x = 52 + (i % 2) * 280, y = 140 + Math.floor(i / 2) * 50; hand(g, a, x, y, { size: 26, align: 'left', font: BODY(), color: '#5a4a60' }); hand(g, String(b), x + 240, y, { size: 30, align: 'right', color: '#2a4a8a' }); }); return 140 + 4 * 50 + 10; }
  drawSpliceNote(g, W, H) { noteBase(g, W, H, 12); hand(g, 'Gene Splicer', 52, 74, { size: 44, align: 'left', maxW: W - 100 }); let y = noteText(g, 'Drop gene blobs into the beaker to splice them into a brand-new mutation!', 52, 134, W - 100, { size: 25 });
    for (const M of MERGES) { const done = !!S.mutations[M.out]?.lv; y += 14; hand(g, `${MUTATIONS[M.a]?.name}${M.need > 1 ? ' Lv' + M.need : ''} + ${MUTATIONS[M.b]?.name || 'Spin Push (built-in)'}`, 52, y + 8, { size: 24, align: 'left', font: BODY(), maxW: W - 100, color: '#3a2840' }); y += 38; hand(g, '→ ' + MUTATIONS[M.out].name, 70, y + 6, { size: 30, align: 'left', maxW: 300, color: done ? '#2f6a2a' : INK }); if (done) hand(g, 'done!', W - 60, y + 6, { size: 26, align: 'right', color: '#2f6a2a' }); else costRow(g, M.cost, W - 250, y + 6, 30); y += 40; }
    if (this.beaker.length) { y += 6; noteText(g, 'In the beaker: ' + this.beaker.map((x) => MUTATIONS[x].name).join(' + ') + '. Click to splice!', 52, y + 6, W - 100, { size: 22, color: '#2a4a8a' }); y += 50; } return Math.min(H, y + 10); }
  // ---------------------------------------------------------------- per-frame
  tick(raw) {
    const dt = Math.min(raw || 1 / 60, 1 / 20); this.t += dt; if (!this.phase) return;
    if (this.skip > 0) this.skip--; else { const tab = input.hit('Tab'), esc = input.hit('Escape'); if (tab || esc) { if (this.phase === 'intro') { if (tab && this.wdir > 0) this.wu = WORLD_END; else this.wdir = -1; } else if (this.phase === 'clinic') this.close(); else this.finish(); if (!this.phase) return; } }
    if (this.dirty) { this.dirty = false; this.syncAll(); }
    this.busy = Math.max(0, this.busy - dt);
    if (this.phase === 'intro' || this.phase === 'outro') this.tickWorld(dt);
    if (!this.phase) return;
    this.tickCamera(dt); if (this.phase === 'clinic') { this.dragUpdate(); this.updateHover(); } else { this.note.hide(); this.hover = null; this.hoverPos = null; }
    this.tickBoard(dt); this.tickPatient(dt); this.tickBlobs(dt); this.tickShelf(dt); this.tickSplicer(dt); this.tickFx(dt); this.note.update(dt, this.cam);
    this.lamp.rotation.z = Math.sin(this.t * 0.9) * 0.04; this.lampLight.intensity = 4.5 + Math.sin(this.t * 13) * 0.1;
    // white-out that hides the cut between the lens portal (game grade) and the clinic (its own grade)
    const fo = this.phase === 'clinic' ? 0.92 * (1 - ease.out(clamp(this.ct / 0.45))) : this.phase === 'exit' ? 0.92 * ease.in(clamp(this.ex / 0.34)) : 0;
    if (this.fadeEl && this.fadeO !== fo) { this.fadeO = fo; this.fadeEl.style.opacity = fo.toFixed(3); }
    // the portal must be ready before the game's composer draws the lens this frame
    if ((this.phase === 'intro' || this.phase === 'outro') && this.mag.u.uPortal.value > 0.001) { const r = engine.renderer, cc = r.getClearColor(new THREE.Color()), ca = r.getClearAlpha(); r.setRenderTarget(this.rt); r.setClearColor(0x2a1a24, 1); r.clear(); r.render(this.scene, this.cam); r.setRenderTarget(null); r.setClearColor(cc, ca); }
  }
  camPoses() {
    const asp = innerWidth / innerHeight, fovT = Math.tan((30 * Math.PI) / 360), dist = Math.max(13.6, 6.85 / (fovT * asp), 4.0 / fovT);
    const B = { p: V(0, 1.6 + (dist - 13.6) * 0.1, dist + 0.4), l: V(0, -0.08, -0.5) }, A = { p: V(0.15, TABLE.top + 1.25, TABLE.z + 5.4), l: V(0, TABLE.top + 0.8, TABLE.z) }; return { A, B };
  }
  tickCamera(dt) {
    const c = this.cam, { A, B } = this.camPoses(); c.aspect = innerWidth / innerHeight; let k;
    if (this.phase === 'clinic') { this.ct += dt; k = ease.inOut(clamp(this.ct / 1.05)); } else if (this.phase === 'exit') { this.ex += dt; k = 1 - ease.in(clamp(this.ex / 0.34)); if (this.ex >= 0.34) { if (this.noWorld) this.finish(); else this.startWorld(-1); } } else k = 0;
    const t = this.t, sway = V(Math.sin(t * 0.31) * 0.1 + this.mouse.x * 0.3, Math.sin(t * 0.43) * 0.05 + this.mouse.y * 0.18, 0).multiplyScalar(k);
    c.position.lerpVectors(A.p, B.p, k).add(sway); const l = A.l.clone().lerp(B.l, k).addScaledVector(sway, 0.3); c.lookAt(l); c.rotateZ(Math.sin(t * 0.37) * 0.004 * k); c.fov = lerp(34, 30, k); c.updateProjectionMatrix();
  }
  // ---------------------------------------------------------------- in-world magnifier sequence (u: 0 → WORLD_END; dir -1 plays it backwards)
  startWorld(dir) {
    const P = this.ui.game.player; this.noWorld = false; if (!P?.model) { this.noWorld = true; return this.finish(); }
    this.phase = dir > 0 ? 'intro' : 'outro'; this.wdir = dir; this.wu = dir > 0 ? 0 : WORLD_END; engine.skipMain = false;
    if (!this.mag.root.parent) engine.scene.add(this.mag.root); this.mag.root.visible = true;
    if (dir > 0) { const R = engine.rig; this.cam0 = { p: engine.camera.position.clone(), l: V(R.x, R.y, 0) }; this.mag.root.scale.setScalar(0.001); }
    else { this.dom?.classList.remove('in'); this.dom?.classList.add('world'); }
    this.tickWorld(0);
  }
  tickWorld(dt) {
    const P = this.ui.game.player; if (!P?.model) return this.finish(); const m = P.model, R = m.R, u0 = this.wu; this.wu = clamp(this.wu + dt * this.wdir * (this.wdir < 0 ? 1.15 : 1), 0, WORLD_END); const u = this.wu, fw = this.wdir > 0;
    const cross = (th) => (fw ? u0 < th && u >= th : u0 > th && u <= th);
    if (fw) { if (cross(0.14)) sfx('pickup_item'); if (cross(0.44)) sfx('bubble', { pitch: 0.6 }); if (cross(0.62)) sfx('ui_hover', { pitch: 0.6 }); if (cross(0.74)) sfx('current_whoosh', { vol: 0.8 }); }
    else { if (cross(1.0)) sfx('bubble', { pitch: 0.8 }); if (cross(0.62)) sfx('ui_hover', { pitch: 0.7 }); if (cross(0.16)) sfx('bubble', { pitch: 1.5 }); }
    // arm: rummage in the "pocket" behind the membrane, then hold the glass over the right eye
    const pocket = V(R * 1.4, -R * 0.25, R * 0.55), Lloc = V(R * 0.3, R * 0.17, R * 1.38), hd = V(-0.36, 1, 0).normalize(), hold = Lloc.clone().addScaledVector(hd, -this.mag.grip);
    const tgt = pocket.clone().lerp(hold, ease.inOut(sstep(0.24, 0.52, u)));
    m.face.set(u < 0.24 ? (fw ? 'smug' : 'happy') : u < 0.36 ? 'happy' : 'shock'); m.face.lookX = 0; m.face.lookY = 0;
    m.update(Math.max(dt, 1e-4), { aimX: 0.05, aimY: 0.05, arms: [null, { x: tgt.x, y: tgt.y, z: tgt.z, stiff: 340, damp: 22, thin: -0.1 }] }); updateLook(m, dt, 0);
    if (P.model.prop) P.model.prop.rotation.y += dt * 6;
    // place the magnifier: handle in the hand, lens facing the camera's final approach
    P.obj.updateMatrixWorld(true); const hand = m.arms[1].handPivot.getWorldPosition(V()), n = V(0.08, 0.05, 1).normalize(), LW = P.obj.localToWorld(Lloc.clone());
    const y = LW.clone().sub(hand).normalize().lerp(V(0.3, 1, 0), 1 - sstep(0.3, 0.52, u)); y.addScaledVector(n, -y.dot(n)); if (y.lengthSq() < 1e-6) y.set(0, 1, 0); y.normalize(); const x = y.clone().cross(n); // held upright beside him first, then swung over the eye
    const mg = this.mag, root = mg.root; root.position.copy(hand).addScaledVector(y, mg.grip); root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, n));
    const sc = u < 0.12 ? 0.001 : u < 0.4 ? Math.max(0.001, ease.outBack(clamp((u - 0.12) / 0.24))) : 1; root.scale.setScalar(sc);
    // lens: glass → magnified eye (blink) → pupil dilates into the clinic portal
    const U = mg.u; U.uEye.value = sstep(0.38, 0.5, u); U.uBlink.value = bump(0.6, 0.74, u); U.uPortal.value = ease.in(clamp((u - 0.74) / 0.4)); U.uDist.value = 1 - sstep(0.98, WORLD_END, u); U.uHi.value = U.uDist.value; U.uTime.value = this.t; U.uWhite.value = sstep(1.04, WORLD_END, u) * 0.92;
    U.uLook.value.set(Math.sin(this.t * 2.7) * 0.35, Math.cos(this.t * 2.1) * 0.25 - 0.1).multiplyScalar(1 - U.uPortal.value);
    // camera: gameplay → medium shot on the lens → dive straight into it
    const L = root.position.clone(), K1 = L.clone().addScaledVector(n, 2.7).add(V(0.35, 0.2, 0)), K2 = L.clone().addScaledVector(n, 0.37); let cp, cl;
    if (u < 0.62) { const a = ease.inOut(u / 0.62); cp = this.cam0.p.clone().lerp(K1, a); cl = this.cam0.l.clone().lerp(L, a); } else { const a = ease.inOut(clamp((u - 0.72) / (WORLD_END - 0.72))); cp = K1.clone().lerp(K2, a); cl = L; }
    engine.rig.override = { x: cp.x, y: cp.y, z: cp.z, lx: cl.x, ly: cl.y, lz: cl.z, focus: L };
    const sc2 = L.clone().project(engine.camera); U.uC.value.set(sc2.x * 0.5 + 0.5, sc2.y * 0.5 + 0.5);
    if (fw && u >= WORLD_END) this.enterClinic(); else if (!fw && u <= 0) this.finish();
  }
  enterClinic() {
    this.phase = 'clinic'; this.ct = 0; engine.skipMain = true; this.dom?.classList.remove('world'); this.dom?.classList.add('in'); this.react('joy', 1.4, 0.6); this.model.armState[1].wave = 1.6; sfx('sparkle', { vol: 0.6 });
    if (this.mag.root.parent) this.mag.root.visible = false;
  }
  finish() {
    if (!this.phase) return; const g = this.ui.game; this.dropDrag(); this.phase = null;
    this.off?.(); this.unsub?.forEach((f) => f()); removeEventListener('resize', this.onResize);
    this.mag.root.parent?.remove(this.mag.root); engine.rig.override = this.prevOverride || null; engine.portrait = this.prevPortrait; engine.skipMain = false; engine.timeScale = 1;
    if (g) { g.paused = false; g.hud?.show?.(true); const P = g.player; if (P?.model) { P.model.face.set('happy'); } }
    const el = this.dom; this.dom = null; if (el) { el.classList.add('gone'); setTimeout(() => el.remove(), 350); } this.note.hide(); this.note.mesh.visible = false; this.flash = null; this.stampA = null; this.stamp.visible = false;
    for (const f of this.flyers) this.scene.remove(f.m); this.flyers = []; this.ui.cursor?.classList.remove('ck-grab', 'ck-hot');
  }
  // ---------------------------------------------------------------- render (chained into engine.portrait)
  render(r) {
    if (!this.phase || !this.built) return;
    if (this.paintFx) for (const [k, u] of engine.paint.uniforms) { const mine = this.paintFx.uniforms.get(k); if (mine && typeof u.value === 'number') mine.value = k === 'uPaint' || k === 'uInk' ? 0 : u.value; } // paper + pigment only: the brush/ink smear the hand-written tags
    if (this.phase === 'clinic' || this.phase === 'exit') { this.composer.render(engine.realDt); r.setRenderTarget(null); r.clearDepth(); r.render(this.overlay, this.cam); return; }
    this.prevPortrait?.render?.(r);
  }
}
