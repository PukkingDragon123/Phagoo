// Expressive cartoon face drawn to a canvas texture (eyes, brows, mouth, teeth, tears, blush, mustache...)
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

export const EXPR = {
  neutral: { eye: 'oval', mouth: 'smile', smile: 0.4, brow: 0, open: 0 },
  happy: { eye: 'oval', mouth: 'grin', smile: 1, brow: 0.15, open: 0.35 },
  joy: { eye: 'arc', mouth: 'grin', smile: 1, brow: 0.3, open: 0.7, blush: 1 },
  laugh: { eye: 'arc', mouth: 'open', smile: 1, brow: 0.3, open: 1, blush: 1 },
  sad: { eye: 'oval', mouth: 'frown', smile: -0.6, brow: -0.6, open: 0 },
  cry: { eye: 'shut', mouth: 'wail', smile: -1, brow: -0.8, open: 0.9, tears: 1 },
  sob: { eye: 'teary', mouth: 'wobble', smile: -0.8, brow: -0.7, open: 0.2, tears: 0.6 },
  scared: { eye: 'wide', mouth: 'O', smile: -0.3, brow: -0.9, open: 0.8, sweat: 1 },
  shock: { eye: 'dot', mouth: 'O', smile: 0, brow: 0.9, open: 1 },
  angry: { eye: 'angry', mouth: 'grit', smile: -0.4, brow: -1, open: 0.3, vein: 1 },
  determined: { eye: 'oval', mouth: 'smirk', smile: 0.4, brow: -0.6, open: 0 },
  hurt: { eye: 'shut', mouth: 'grit', smile: -0.5, brow: -0.6, open: 0.5 },
  dizzy: { eye: 'spiral', mouth: 'wobble', smile: -0.2, brow: 0, open: 0.3 },
  eat: { eye: 'shut', mouth: 'chomp', smile: 0.5, brow: 0.2, open: 1 },
  yum: { eye: 'arc', mouth: 'tongue', smile: 1, brow: 0.2, open: 0.5, blush: 0.8 },
  sick: { eye: 'half', mouth: 'wobble', smile: -0.4, brow: -0.3, open: 0.2, green: 1, sweat: 0.6 },
  smug: { eye: 'half', mouth: 'smirk', smile: 0.7, brow: 0.4, open: 0 },
  flex: { eye: 'sparkle', mouth: 'grin', smile: 1, brow: -0.4, open: 0.4 },
  dead: { eye: 'x', mouth: 'O', smile: -0.2, brow: 0, open: 0.4 },
  love: { eye: 'heart', mouth: 'grin', smile: 1, brow: 0.3, open: 0.5, blush: 1 },
  sleepy: { eye: 'shut', mouth: 'O', smile: 0, brow: 0, open: 0.2 },
  evil: { eye: 'angry', mouth: 'grin', smile: 1, brow: -1, open: 0.6 },
};

export class Face {
  constructor({ size = 256, teeth = false, mustache = false, lashes = false, eyeSize = 1, eyeGap = 1, mouthY = 0, ink = '#120a12', cheeks = '#ff7a9a', brows = false, browThick = 1, nose = false } = {}) {
    this.c = document.createElement('canvas'); this.c.width = this.c.height = size; this.g = this.c.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.opt = { teeth, mustache, lashes, eyeSize, eyeGap, mouthY, ink, cheeks, brows, browThick, nose };
    this.cur = { ...EXPR.neutral }; this.target = 'neutral'; this.lookX = 0; this.lookY = 0; this.blink = 0; this.blinkT = 2 + Math.random() * 3;
    this.t = 0; this.talk = 0; this.mouthAnim = 0; this.dirty = true; this.hold = 0; this.override = null;
  }
  set(name, hold = 0) { if (!EXPR[name]) return; if (this.target !== name) this.dirty = true; this.target = name; this.hold = hold; }
  update(dt) {
    this.t += dt; const e = EXPR[this.target];
    for (const k of ['smile', 'brow', 'open']) { const v = lerp(this.cur[k], e[k] ?? 0, 1 - Math.exp(-14 * dt)); if (Math.abs(v - this.cur[k]) > 0.002) this.dirty = true; this.cur[k] = v; }
    for (const k of ['blush', 'tears', 'sweat', 'vein', 'green']) { const v = lerp(this.cur[k] ?? 0, e[k] ?? 0, 1 - Math.exp(-6 * dt)); if (Math.abs(v - (this.cur[k] ?? 0)) > 0.003) this.dirty = true; this.cur[k] = v; }
    this.cur.eye = e.eye; this.cur.mouth = e.mouth;
    this.blinkT -= dt; if (this.blinkT < 0) { this.blink = 1; this.blinkT = 2 + Math.random() * 4; }
    if (this.blink > 0) { this.blink = Math.max(0, this.blink - dt * 7); this.dirty = true; }
    if (this.talk > 0) { this.talk -= dt; this.mouthAnim = 0.5 + 0.5 * Math.sin(this.t * 26); this.dirty = true; } else this.mouthAnim = 0;
    if ((this.cur.tears ?? 0) > 0.05 || this.cur.eye === 'spiral' || this.cur.eye === 'sparkle' || (this.cur.sweat ?? 0) > 0.05) this.dirty = true;
    if (this.dirty) { this.draw(); this.dirty = false; this.tex.needsUpdate = true; }
  }
  draw() {
    const g = this.g, S = this.c.width, o = this.opt, c = this.cur, k = S / 256;
    g.clearRect(0, 0, S, S); g.save(); g.scale(k, k);
    const lx = this.lookX * 10, ly = -this.lookY * 7, gap = 40 * o.eyeGap, ey = 104 + ly, es = o.eyeSize;
    const ink = o.ink;
    // blush
    if ((c.blush ?? 0) > 0.02) { g.globalAlpha = c.blush * 0.7; for (const s of [-1, 1]) { const r = g.createRadialGradient(128 + s * (gap + 26) + lx, ey + 34, 0, 128 + s * (gap + 26) + lx, ey + 34, 26); r.addColorStop(0, o.cheeks); r.addColorStop(1, 'rgba(255,120,150,0)'); g.fillStyle = r; g.fillRect(0, 0, 256, 256); } g.globalAlpha = 1; }
    if ((c.green ?? 0) > 0.02) { g.globalAlpha = c.green * 0.45; const r = g.createLinearGradient(0, 40, 0, 140); r.addColorStop(0, '#7ee06a'); r.addColorStop(1, 'rgba(126,224,106,0)'); g.fillStyle = r; g.fillRect(40, 40, 176, 110); g.globalAlpha = 1; }
    g.fillStyle = ink; g.strokeStyle = ink; g.lineCap = 'round'; g.lineJoin = 'round';
    const blinkK = 1 - Math.sin(Math.min(1, this.blink) * Math.PI);
    for (const s of [-1, 1]) {
      const x = 128 + s * gap + lx, y = ey;
      g.save(); g.translate(x, y);
      switch (c.eye) {
        case 'arc': g.lineWidth = 7; g.beginPath(); g.arc(0, 6, 13 * es, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); break;
        case 'shut': g.lineWidth = 7; g.beginPath(); g.moveTo(-13 * es, 0); g.quadraticCurveTo(0, 7, 13 * es, 0); g.stroke(); if (c.tears > 0.1) { g.beginPath(); g.moveTo(-14 * es, -6 * s); g.lineTo(14 * es, 0); g.stroke(); } break;
        case 'x': g.lineWidth = 7; g.beginPath(); g.moveTo(-10, -10); g.lineTo(10, 10); g.moveTo(10, -10); g.lineTo(-10, 10); g.stroke(); break;
        case 'dot': g.beginPath(); g.ellipse(0, 0, 5.5 * es, 6 * es, 0, 0, 7); g.fill(); break;
        case 'half': g.beginPath(); g.ellipse(0, 3, 8.5 * es, 6.5 * es, 0, 0, Math.PI); g.fill(); g.lineWidth = 5; g.beginPath(); g.moveTo(-10 * es, 3); g.lineTo(10 * es, 3); g.stroke(); break;
        case 'spiral': { g.lineWidth = 4.5; g.beginPath(); const rot = this.t * 8 * s; for (let a = 0; a < 14; a += 0.3) { const r = a * 1.2; g.lineTo(Math.cos(a + rot) * r, Math.sin(a + rot) * r); } g.stroke(); break; }
        case 'heart': g.fillStyle = '#ff3c6e'; g.beginPath(); g.moveTo(0, 12); g.bezierCurveTo(-24, -4, -10, -22, 0, -8); g.bezierCurveTo(10, -22, 24, -4, 0, 12); g.fill(); break;
        case 'sparkle': { g.beginPath(); g.ellipse(0, 0, 9 * es, 9.5 * es, 0, 0, 7); g.fill(); g.fillStyle = '#ffe36b'; star(g, 14 * s, -14, 6 + 2 * Math.sin(this.t * 12)); break; }
        case 'wide': g.beginPath(); g.ellipse(0, 0, 7 * es, 7.5 * es * blinkK + 0.8, 0, 0, 7); g.fill(); break;
        case 'teary': { g.beginPath(); g.ellipse(0, 0, 9 * es, 9.5 * es * blinkK + 0.8, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(140,210,255,0.85)'; g.beginPath(); g.ellipse(0, 10, 12 * es, 5, 0, 0, Math.PI); g.fill(); break; }
        default: { // 'oval' / 'angry': plain cute dot eyes
          g.beginPath(); g.ellipse(0, c.eye === 'angry' ? 2 : 0, 9 * es, 10 * es * blinkK + 0.8, 0, 0, 7); g.fill();
        }
      }
      // lashes
      if (o.lashes && !['x', 'heart', 'dot'].includes(c.eye)) { g.fillStyle = ink; g.lineWidth = 3.5; g.beginPath(); for (let i = 0; i < 3; i++) { const a = -0.5 - i * 0.35; g.moveTo(s * (8 + i * 2), -12 + i * 3); g.lineTo(s * (16 + i * 3), -18 + i * 3); } g.stroke(); }
      g.restore();
      // brows
      if (o.brows || Math.abs(c.brow) > 0.3) {
        const by = ey - 30 * es - c.brow * 5, tilt = c.brow * 9 * s;
        g.lineWidth = (o.brows ? 9 : 5) * o.browThick; g.beginPath(); g.moveTo(x - 15, by + (o.brows ? 0 : -tilt) + tilt * 0.6 * -s); g.lineTo(x + 15, by - tilt * 0.6 * -s + (o.brows ? 0 : tilt)); g.stroke();
      }
      if (c.tears > 0.05) { // streaming tears
        g.fillStyle = `rgba(120,200,255,${0.85 * c.tears})`;
        for (let i = 0; i < 4; i++) { const ph = (this.t * 1.6 + i * 0.25) % 1; const tx = x + s * (12 + ph * 6), ty = ey + 12 + ph * 90; g.beginPath(); g.ellipse(tx, ty, 5 + ph * 2, 8, 0, 0, 7); g.fill(); }
        g.fillRect(x - 4 + s * 10, ey + 10, 8, 40 * c.tears);
      }
    }
    if (c.sweat > 0.05) { g.fillStyle = `rgba(150,220,255,${c.sweat})`; const sy = 60 + ((this.t * 30) % 30); g.beginPath(); g.moveTo(200, sy - 14); g.quadraticCurveTo(212, sy + 4, 200, sy + 8); g.quadraticCurveTo(188, sy + 4, 200, sy - 14); g.fill(); }
    if (c.vein > 0.05) { g.strokeStyle = `rgba(230,30,60,${c.vein})`; g.lineWidth = 5; const vx = 196, vy = 56; for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.785; g.beginPath(); g.arc(vx + Math.cos(a) * 12, vy + Math.sin(a) * 12, 7, a + 2.2, a + 4.1); g.stroke(); } g.strokeStyle = ink; }
    // mouth
    const mx = 128 + lx * 0.6, my = 160 + o.mouthY + ly * 0.5, sm = c.smile, op = Math.max(c.open, this.mouthAnim * 0.8);
    g.lineWidth = 7; g.fillStyle = ink;
    const mouthShape = this.talk > 0 && (c.mouth === 'smile' || c.mouth === 'smirk' || c.mouth === 'frown') ? 'open' : c.mouth;
    switch (mouthShape) {
      case 'O': { const r = 8 + op * 9; g.beginPath(); g.ellipse(mx, my + 4, r * 0.8, r, 0, 0, 7); g.fill(); g.fillStyle = '#ff6b84'; g.beginPath(); g.ellipse(mx, my + 4 + r * 0.45, r * 0.5, r * 0.35, 0, 0, 7); g.fill(); break; }
      case 'frown': g.beginPath(); g.moveTo(mx - 22, my + 10); g.quadraticCurveTo(mx, my - 10 * -sm, mx + 22, my + 10); g.stroke(); break;
      case 'wobble': g.beginPath(); for (let i = 0; i <= 12; i++) { const xx = mx - 24 + i * 4; g.lineTo(xx, my + 6 + Math.sin(i * 1.4 + this.t * 20) * 3.5); } g.stroke(); break;
      case 'grit': g.fillStyle = '#fff'; roundRect(g, mx - 24, my - 6, 48, 18, 6); g.fill(); g.lineWidth = 4.5; g.stroke(); g.beginPath(); g.moveTo(mx - 24, my + 3); g.lineTo(mx + 24, my + 3); for (let i = -2; i <= 2; i++) { g.moveTo(mx + i * 9, my - 6); g.lineTo(mx + i * 9, my + 12); } g.stroke(); break;
      case 'smirk': g.beginPath(); g.moveTo(mx - 18, my + 4); g.quadraticCurveTo(mx + 2, my + 14, mx + 22, my - 4); g.stroke(); break;
      case 'chomp': case 'wail': case 'open': case 'grin': case 'tongue': default: {
        const w = mouthShape === 'wail' ? 26 : 28, h = 4 + op * 26, curve = sm * 10;
        if (op < 0.08 && mouthShape !== 'grin') { g.beginPath(); g.moveTo(mx - w, my - curve * 0.4); g.quadraticCurveTo(mx, my + curve * 1.4, mx + w, my - curve * 0.4); g.stroke(); }
        else {
          g.beginPath();
          if (mouthShape === 'wail') { g.moveTo(mx - w, my + 12); g.quadraticCurveTo(mx, my - h * 0.6, mx + w, my + 12); g.quadraticCurveTo(mx, my + h + 8, mx - w, my + 12); }
          else { g.moveTo(mx - w, my - curve * 0.3); g.quadraticCurveTo(mx, my + curve * 0.4 - 2, mx + w, my - curve * 0.3); g.quadraticCurveTo(mx, my + h + curve, mx - w, my - curve * 0.3); }
          g.fill();
          g.save(); g.clip(); g.fillStyle = '#ff6b84'; g.beginPath(); g.ellipse(mx + (mouthShape === 'tongue' ? 8 : 0), my + h * 0.75 + curve * 0.5 + (mouthShape === 'tongue' ? 8 : 0), w * 0.55, h * 0.45 + 2, 0, 0, 7); g.fill(); g.restore();
        }
      }
    }
    if (o.teeth && mouthShape !== 'O' && mouthShape !== 'wobble') { // big buck teeth
      const ty = my + (op < 0.08 ? sm * 7 : sm * 2) - 1;
      g.fillStyle = '#fffdf6'; g.strokeStyle = ink; g.lineWidth = 4;
      for (const s of [-1, 1]) { roundRect(g, mx + (s < 0 ? -15 : 1), ty, 14, 21 + op * 2, 4); g.fill(); g.stroke(); }
    }
    if (o.mustache) {
      g.fillStyle = '#1b1012'; const yy = my - 16;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(mx, yy); g.bezierCurveTo(mx + s * 18, yy - 18, mx + s * 40, yy - 8, mx + s * 52, yy - 18); g.bezierCurveTo(mx + s * 54, yy - 2, mx + s * 40, yy + 14, mx + s * 22, yy + 12); g.bezierCurveTo(mx + s * 10, yy + 12, mx + s * 4, yy + 8, mx, yy + 6); g.fill(); }
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(mx - 40 + i * 14, yy - 4); g.lineTo(mx - 34 + i * 14, yy + 6); g.stroke(); }
    }
    g.restore();
  }
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function star(g, x, y, r) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.35 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }

// Curved decal mesh hugging the front of a sphere of radius R
export function faceDecal(face, R = 1.0, span = 1.25) {
  const geo = new THREE.SphereGeometry(R, 24, 18, Math.PI / 2 - span / 2, span, Math.PI / 2 - span / 2, span); // centered on +Z
  const mat = new THREE.MeshBasicMaterial({ map: face.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 6; return m;
}
