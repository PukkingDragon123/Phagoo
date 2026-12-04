// Pixel-art face: drawn cell-by-cell on a tiny 32x32 grid (nearest-filtered), so it reads as hand-placed pixels.
// Two small block eyes + a one-pixel mouth line; emotion lives in a few pixels (corners up/down, open grin with teeth, 'o').
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

export const EXPR = {
  neutral: { eye: 'dot', mouth: 'line', smile: 0.4, brow: 0, open: 0 },
  happy: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0, open: 0.55 },
  joy: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0, open: 0.75 },
  laugh: { eye: 'shut', mouth: 'grin', smile: 1, brow: 0, open: 1 },
  sad: { eye: 'dot', mouth: 'droop', smile: -0.6, brow: 0, open: 0 },
  cry: { eye: 'shut', mouth: 'droop', smile: -1, brow: 0, open: 0 },
  sob: { eye: 'dot', mouth: 'droop', smile: -0.9, brow: 0, open: 0 },
  scared: { eye: 'dot', mouth: 'flat', smile: -0.3, brow: 0, open: 0 },
  shock: { eye: 'dot', mouth: 'o', smile: 0, brow: 0, open: 0.6 },
  angry: { eye: 'dot', mouth: 'flat', smile: -0.5, brow: 0, open: 0 },
  determined: { eye: 'dot', mouth: 'smirk', smile: 0.4, brow: 0, open: 0 },
  hurt: { eye: 'shut', mouth: 'flat', smile: -0.4, brow: 0, open: 0 },
  dizzy: { eye: 'dot', mouth: 'wave', smile: 0, brow: 0, open: 0 },
  eat: { eye: 'shut', mouth: 'o', smile: 0.4, brow: 0, open: 1, chomp: 1 },
  yum: { eye: 'shut', mouth: 'grin', smile: 1, brow: 0, open: 0.5 },
  sick: { eye: 'dot', mouth: 'wave', smile: -0.4, brow: 0, open: 0 },
  smug: { eye: 'dot', mouth: 'smirk', smile: 0.7, brow: 0, open: 0 },
  flex: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0, open: 0.65 },
  dead: { eye: 'shut', mouth: 'flat', smile: 0, brow: 0, open: 0 },
  love: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0, open: 0.45 },
  sleepy: { eye: 'shut', mouth: 'o', smile: 0, brow: 0, open: 0.2 },
  evil: { eye: 'dot', mouth: 'grin', smile: 1, brow: 0, open: 0.6 },
};

const G = 32;
export class Face {
  constructor({ teeth = false, mustache = false, lashes = false, eyeSize = 1, eyeGap = 1, mouthY = 0, ink = '#1b0f13', brows = false, browThick = 1, nose = false, soldier = false, paint = 'none', scar = false } = {}) {
    this.c = document.createElement('canvas'); this.c.width = this.c.height = G; this.g = this.c.getContext('2d'); this.c.style.imageRendering = 'pixelated';
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.magFilter = THREE.NearestFilter; this.tex.minFilter = THREE.NearestFilter; this.tex.generateMipmaps = false;
    this.opt = { teeth, mustache, lashes, eyeSize, eyeGap, mouthY, ink, brows: brows || soldier, browThick: soldier ? Math.max(browThick, 1.4) : browThick, nose, soldier, paint, scar };
    this.cur = { ...EXPR.neutral }; this.target = 'neutral'; this.lookX = 0; this.lookY = 0; this.blink = 0; this.blinkT = 2 + Math.random() * 3;
    this.t = 0; this.talk = 0; this.mouthAnim = 0; this.dirty = true; this.hold = 0; this.override = null; this.pop = 0; this.sig = '';
  }
  // soldier look: tough default brows + face paint ('none' | 'stripes' eye black | 'tiger' | 'skull')
  setPaint(p = 'none') { if (this.opt.paint !== p) { this.opt.paint = p; this.dirty = true; } }
  setSoldier(on = true) { if (this.opt.soldier !== on) { this.opt.soldier = on; if (on) { this.opt.brows = true; this.opt.browThick = Math.max(1.4, this.opt.browThick); } this.dirty = true; } }
  set(name, hold = 0) { if (!EXPR[name]) return; if (this.target !== name) { this.dirty = true; this.pop = 1; this.onChange?.(name); } this.target = name; this.hold = hold; }
  update(dt) {
    this.t += dt; const e = EXPR[this.target];
    for (const k of ['smile', 'open']) this.cur[k] = lerp(this.cur[k], e[k] ?? 0, 1 - Math.exp(-14 * dt));
    this.cur.eye = e.eye; this.cur.mouth = e.mouth;
    this.blinkT -= dt; if (this.blinkT < 0) { this.blink = 1; this.blinkT = 2.2 + Math.random() * 4; if (Math.random() < 0.15) this.blinkT = 0.25; }
    if (this.blink > 0) this.blink = Math.max(0, this.blink - dt * 7);
    if (this.talk > 0) { this.talk -= dt; this.mouthAnim = 0.5 + 0.5 * Math.sin(this.t * 22) * Math.sin(this.t * 6.9 + 1); } else this.mouthAnim = 0;
    // redraw only when the pixel picture actually changes
    const sig = this.state().join('|'); if (sig !== this.sig || this.dirty) { this.sig = sig; this.draw(); this.dirty = false; this.tex.needsUpdate = true; }
  }
  // the discrete pixel state (everything draw() depends on)
  state() {
    const c = this.cur, e = EXPR[this.target], chomp = e.chomp ? Math.floor(this.t * 10) % 2 : -1;
    const lx = clamp(Math.round(this.lookX * 1.4), -1, 1), ly = clamp(Math.round(-this.lookY * 1.2), -1, 1);
    let mouth = c.mouth; if (this.talk > 0) mouth = this.mouthAnim > 0.5 ? 'o' : 'line'; if (chomp === 0) mouth = 'flat';
    const sm = c.smile > 0.25 ? 1 : c.smile < -0.25 ? -1 : 0, op = Math.round(c.open * 2);
    const eye = this.target === 'dead' ? 'x' : this.blink > 0.45 ? 'shut' : c.eye;
    return [eye, mouth, sm, op, lx, ly, this.target];
  }
  draw() {
    const g = this.g, o = this.opt, ink = o.ink, [eye, mouth, sm, op, lx, ly, tgt] = this.state();
    g.clearRect(0, 0, G, G); g.fillStyle = ink;
    const P = (x, y, w = 1, h = 1, col = ink) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    // eyes: small blocks, symmetric about x=16
    const ew = o.eyeSize >= 1.3 ? 3 : 2, eh = o.eyeSize >= 1 ? 3 : 2, dx = Math.round(4 * o.eyeGap), ey = 12 + ly;
    const eyes = [16 - dx - ew + lx, 16 + dx + lx], skull = o.paint === 'skull';
    // face paint (drawn first, features on top)
    if (o.paint === 'stripes') { for (const [i, ex] of eyes.entries()) { const out = i ? 1 : -1; P(ex - 1 + (out > 0 ? 1 : -1), ey + eh + 1, ew + 2, 1, '#16160f'); P(out > 0 ? ex + ew : ex - 2, ey + eh + 2, 2, 1, '#2c2c1e'); } }
    else if (o.paint === 'tiger') { const c1 = '#1c2414', c2 = '#3a4622'; for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const y0 = ey + 1 + k * 3, xo = s < 0 ? 5 + (k === 1 ? 0 : 1) : 27 - (k === 1 ? 0 : 1); for (let j = 0; j < 3; j++) P(s < 0 ? xo + j : xo - j, y0 + (j > 1 ? 1 : 0), 1, 1, j ? c2 : c1); P(s < 0 ? xo : xo, y0 + 1, 1, 1, c1); } }
    else if (skull) { for (const ex of eyes) { P(ex - 1, ey - 1, ew + 2, eh + 2, '#120c14'); P(ex - 2, ey, 1, eh, '#120c14'); P(ex + ew + 1, ey, 1, eh, '#120c14'); } const my0 = 19 + Math.round(o.mouthY * 6) + ly; P(11, my0 + 1, 10, 4, '#efeadc'); P(12, my0 + 5, 8, 1, '#efeadc'); for (let x = 12; x < 21; x += 2) P(x, my0 + 2, 1, 3, '#2a2028'); P(15, my0 - 3, 2, 1, '#120c14'); }
    if (o.scar) { P(eyes[1] + ew + 1, ey - 3, 1, 1, '#a04050'); P(eyes[1] + ew, ey - 2, 1, 1, '#a04050'); P(eyes[1] + ew + 1, ey + eh + 1, 1, 1, '#a04050'); }
    for (const [i, ex] of eyes.entries()) {
      const s = i ? 1 : -1;
      if (eye === 'x') { for (let k = 0; k < 3; k++) { P(ex - 1 + k + (ew > 2 ? 0 : 0), ey + k); P(ex + 1 - k, ey + k); } continue; }
      if (eye === 'shut') { if (sm > 0) { P(ex, ey + eh - 1); P(ex + 1, ey + eh - 2, ew - 1); P(ex + ew, ey + eh - 1); } else P(ex, ey + eh - 1, ew); continue; }
      P(ex, ey, ew, eh, skull ? '#f4f0ff' : ink);
      if (skull) P(ex + (s < 0 ? ew - 1 : 0), ey, 1, 1, '#9fe8ff');
      else if (o.soldier && ew >= 3) P(ex + (lx > 0 ? ew - 1 : 0), ey, 1, 1, '#f6f0e8');
      if (o.lashes) P(s < 0 ? ex - 1 : ex + ew, ey - 1);
    }
    if (o.brows) { // 1px brows with a one-row gap above the eye; mad = slanted down to the centre (+ wedge when thick), sad = up
      const thick = o.browThick >= 1.4, mad = /angry|evil|determined|smug/.test(tgt) || (o.soldier && /neutral|flex|happy|joy/.test(tgt)), sad = /sad|cry|sob|scared|sick/.test(tgt);
      for (const [i, ex] of eyes.entries()) {
        const x0 = ex - 1, w = ew + 2, inner = i ? 'left' : 'right', by = ey - 3;
        for (let x = 0; x < w; x++) { const isIn = inner === 'right' ? x >= w / 2 : x < w / 2; const yo = mad ? (isIn ? 1 : 0) : sad ? (isIn ? -1 : 0) : 0; P(x0 + x, by + yo + (sad ? 0 : 0)); if (thick && mad && !isIn) P(x0 + x, by - 1); if (thick && !mad && !sad) P(x0 + x, by - 1); }
      }
    }
    // mouth
    const my = 19 + Math.round(o.mouthY * 6) + ly;
    if (o.mustache) { P(11, my - 3, 10, 2, '#5a3a1a'); P(10, my - 2, 1, 1, '#5a3a1a'); P(21, my - 2, 1, 1, '#5a3a1a'); }
    if (o.nose) P(16, my - 3, 1, 1);
    switch (mouth) {
      case 'grin': {
        const hh = 2 + Math.max(0, op); // 2..4 rows
        P(12, my - 1, 8); P(12, my, 1, hh - 1); P(19, my, 1, hh - 1); P(13, my + hh - 1, 6);
        P(13, my, 6, Math.max(1, hh - 1), '#5a0f22'); P(13, my, 6, 1, '#fffdf6');
        if (hh >= 4) P(15, my + hh - 2, 2, 1, '#ff7a8f');
        break;
      }
      case 'o': { const big = op >= 2; if (big) { P(14, my - 1, 4); P(13, my, 1, 3); P(18, my, 1, 3); P(14, my + 3, 4); P(14, my, 4, 3, '#5a0f22'); } else { P(15, my - 1, 2); P(14, my, 1, 2); P(17, my, 1, 2); P(15, my + 2, 2); P(15, my, 2, 2, '#5a0f22'); } break; }
      case 'smirk': P(13, my + 1, 2); P(15, my, 3); P(18, my - 1); break;
      case 'droop': P(13, my + 1); P(14, my, 4); P(18, my + 1); break;
      case 'flat': P(13, my, 6); break;
      case 'wave': for (let x = 12; x < 20; x++) P(x, my + ((x & 1) ? 1 : 0)); break;
      default: { if (sm > 0) { P(13, my - 1); P(14, my, 4); P(18, my - 1); } else if (sm < 0) { P(13, my + 1); P(14, my, 4); P(18, my + 1); } else P(14, my, 4); }
    }
  }
}

// Low-poly curved decal hugging the front of the body (nearest-filtered pixel face)
export function faceDecal(face, R = 1.0, span = 1.25) {
  const geo = new THREE.SphereGeometry(R, 10, 8, Math.PI / 2 - span / 2, span, Math.PI / 2 - span / 2, span); // centered on +Z
  const mat = new THREE.MeshBasicMaterial({ map: face.tex, transparent: true, alphaTest: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 6; return m;
}
