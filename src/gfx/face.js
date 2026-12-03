// Expressive cartoon face drawn to a canvas texture (eyes, brows, mouth, teeth, tears, blush, mustache...)
import * as THREE from 'three';
import { clamp, lerp } from '../core/math.js';

// Minimal ink face (matches the concept sketch): two tiny dot eyes + one thin tapered brush mouth line.
// Emotion lives only in the line: neutral hook, smirk, grin (open outline + 3 tooth lines), droop, small 'o'.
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

// Hand-inked cartoon face: every line is a bristle-brush stroke (calligraphic nib, pressure taper, dry-brush streaks,
// ink bleed) re-drawn with slight jitter ~8x/s ("line boil") so it reads as drawn, not vector.
export class Face {
  constructor({ size = 512, teeth = false, mustache = false, lashes = false, eyeSize = 1, eyeGap = 1, mouthY = 0, ink = '#1b0f13', cheeks = '#ff7a9a', brows = false, browThick = 1, nose = false } = {}) {
    size = Math.max(size, 384);
    this.c = document.createElement('canvas'); this.c.width = this.c.height = size; this.g = this.c.getContext('2d');
    this.sc = document.createElement('canvas'); this.sc.width = this.sc.height = size; this.sg = this.sc.getContext('2d'); this.k = size / 256;
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    this.opt = { teeth, mustache, lashes, eyeSize, eyeGap, mouthY, ink, cheeks, brows, browThick, nose };
    this.cur = { ...EXPR.neutral }; this.target = 'neutral'; this.lookX = 0; this.lookY = 0; this.blink = 0; this.blinkT = 2 + Math.random() * 3;
    this.t = 0; this.talk = 0; this.mouthAnim = 0; this.dirty = true; this.hold = 0; this.override = null;
    this.seed = Math.random() * 100; this.boil = 0; this.boilT = 0; this.pop = 0; this.asym = 0.92 + Math.random() * 0.14; this.si = 0;
  }
  set(name, hold = 0) { if (!EXPR[name]) return; if (this.target !== name) { this.dirty = true; this.pop = 1; this.onChange?.(name); } this.target = name; this.hold = hold; }
  update(dt) {
    this.t += dt; const e = EXPR[this.target];
    for (const k of ['smile', 'open']) { const v = lerp(this.cur[k], e[k] ?? 0, 1 - Math.exp(-12 * dt)); if (Math.abs(v - this.cur[k]) > 0.002) this.dirty = true; this.cur[k] = v; }
    if (this.cur.mouth !== e.mouth || this.cur.eye !== e.eye) this.dirty = true; this.cur.eye = e.eye; this.cur.mouth = e.mouth;
    this.blinkT -= dt; if (this.blinkT < 0) { this.blink = 1; this.blinkT = 2.2 + Math.random() * 4; if (Math.random() < 0.15) this.blinkT = 0.25; }
    if (this.blink > 0) { this.blink = Math.max(0, this.blink - dt * 7); this.dirty = true; }
    if (this.talk > 0) { this.talk -= dt; this.mouthAnim = 0.5 + 0.5 * Math.sin(this.t * 22) * Math.sin(this.t * 6.9 + 1); this.dirty = true; } else this.mouthAnim = 0;
    if (e.chomp) { this.fT = (this.fT || 0) + dt; if (this.fT > 1 / 12) { this.fT = 0; this.dirty = true; } }
    this.boilT += dt; if (this.boilT > 0.2) { this.boilT = 0; this.boil = (this.boil + 1) % 3; this.dirty = true; }
    if (this.dirty) { this.draw(); this.dirty = false; this.tex.needsUpdate = true; }
  }
  j(i, a = 1) { const x = Math.sin(i * 12.9898 + this.boil * 78.233 + this.seed) * 43758.5453; return (x - Math.floor(x) - 0.5) * a; }
  // --- ink primitives (drawn on a scratch layer, carved for dry-brush, then composited) ---
  begin(x0 = 0, y0 = 0, x1 = 256, y1 = 256) {
    const sg = this.sg, S = this.sc.width, M = this.g.getTransform(); let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { const X = M.a * x + M.c * y + M.e, Y = M.b * x + M.d * y + M.f; if (X < a) a = X; if (Y < b) b = Y; if (X > c) c = X; if (Y > d) d = Y; }
    const bx = Math.max(0, Math.floor(a - 8)), by = Math.max(0, Math.floor(b - 8)), bw = Math.min(S, Math.ceil(c + 8)) - bx, bh = Math.min(S, Math.ceil(d + 8)) - by;
    this.bb = bw > 0 && bh > 0 ? [bx, by, bw, bh] : null; sg.setTransform(1, 0, 0, 1, 0, 0); if (this.bb) sg.clearRect(...this.bb);
    this.alphaNow = this.g.globalAlpha; sg.setTransform(M); sg.fillStyle = this.g.fillStyle; sg.strokeStyle = this.g.fillStyle; sg.globalAlpha = 1; sg.lineCap = 'round'; return sg;
  }
  end() { const b = this.bb; if (!b) return; const g = this.g; g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = this.alphaNow ?? 1; g.drawImage(this.sc, b[0], b[1], b[2], b[3], b[0], b[1], b[2], b[3]); g.restore(); }
  box(P, pad) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of P) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; } return [x0 - pad, y0 - pad, x1 + pad, y1 + pad]; }
  resample(pts, step = 1.6) {
    const out = [pts[0]]; let acc = 0;
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], d = Math.hypot(x1 - x0, y1 - y0); let t = step - acc; while (t <= d) { out.push([x0 + (x1 - x0) * (t / d), y0 + (y1 - y0) * (t / d)]); t += step; } acc = (acc + d) % step; }
    out.push(pts[pts.length - 1]); return out;
  }
  // tapered bristle-brush stroke. bias: where the fat part sits (0..1); dry: how much of the tail breaks into bristle streaks
  brush(pts, w, bias = 0.5, minW = 0.12, dry = 0) {
    const P = this.resample(pts), n = P.length, L = [], R = [], N = [], W = [], nib = -0.65, si = ++this.si;
    if (n < 2) return; const sg = this.begin(...this.box(P, w + 3));
    const e = Math.log(0.5) / Math.log(clamp(bias, 0.05, 0.95));
    for (let i = 0; i < n; i++) {
      const p = P[Math.max(0, i - 1)], q = P[Math.min(n - 1, i + 1)], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, t = i / (n - 1);
      const prof = Math.max(minW, Math.pow(Math.sin(Math.PI * Math.pow(t, e)), 0.5)), cal = 0.55 + 0.45 * Math.abs(Math.sin(Math.atan2(dy, dx) - nib));
      const ww = w * prof * cal * (1 + Math.sin(t * 9 + si) * 0.04) * 0.5;
      const x = P[i][0] + this.j(si * 7 + 1, 0.5) + this.j(i + si, 0.12), y = P[i][1] + this.j(si * 7 + 2, 0.5) + this.j(i + 50 + si, 0.12);
      L.push([x + nx * ww, y + ny * ww]); R.push([x - nx * ww, y - ny * ww]); N.push([nx, ny, x, y]); W.push(ww);
    }
    // ink bleed halo
    sg.globalAlpha = 0.12; sg.lineWidth = 1.2; this.ribbon(sg, L, R); sg.stroke(); sg.globalAlpha = 1;
    this.ribbon(sg, L, R); sg.fill();
    sg.beginPath(); sg.arc(N[0][2], N[0][3], Math.max(W[0], w * minW * 0.5), 0, 7); sg.fill();
    // dry-brush: carve bristle lanes out of the tail
    if (dry > 0 && w > 3.2) {
      sg.globalCompositeOperation = 'destination-out'; const K = 6 + ((w / 2) | 0);
      for (let b = 0; b < K; b++) {
        const o = (b + 0.5) / K * 2 - 1, r = (Math.sin(b * 91.7 + si * 13.1 + this.seed) * 0.5 + 0.5), t0 = 1 - dry * (0.25 + r * 0.75);
        if (r < 0.35) continue; sg.lineWidth = Math.max(0.45, (w / K) * (0.35 + r * 0.4)); sg.beginPath(); let on = false;
        for (let i = Math.floor(t0 * (n - 1)); i < n; i++) { const [nx, ny, x, y] = N[i], px = x + nx * W[i] * o * 0.92, py = y + ny * W[i] * o * 0.92; on ? sg.lineTo(px, py) : sg.moveTo(px, py); on = true; }
        sg.stroke();
      }
      sg.globalCompositeOperation = 'source-over';
    }
    this.end();
  }
  ribbon(sg, L, R) { sg.beginPath(); sg.moveTo(L[0][0], L[0][1]); for (let i = 1; i < L.length; i++) sg.lineTo(L[i][0], L[i][1]); for (let i = R.length - 1; i >= 0; i--) sg.lineTo(R[i][0], R[i][1]); sg.closePath(); }
  curve(x0, y0, cx, cy, x1, y1, n = 14) { const P = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; P.push([u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]); } return P; }
  // ink blot: irregular edge + bleed + tiny pooled darker core
  blob(x, y, rx, ry, rot = 0, bleed = true) {
    const m = Math.max(rx, ry) * 1.3 + 3, sg = this.begin(x - m, y - m, x + m, y + m), si = ++this.si, path = () => { sg.beginPath(); for (let i = 0; i <= 22; i++) { const a = (i / 22) * Math.PI * 2, r = 1 + this.j(i + si, 0.05) + Math.sin(a * 3 + si) * 0.03; const px = Math.cos(a) * rx * r, py = Math.sin(a) * ry * r; sg.lineTo(x + px * Math.cos(rot) - py * Math.sin(rot), y + px * Math.sin(rot) + py * Math.cos(rot)); } sg.closePath(); };
    if (bleed) { sg.globalAlpha = 0.18; path(); sg.lineWidth = 2.4; sg.stroke(); sg.globalAlpha = 1; }
    path(); sg.fill(); this.end();
  }
  // flat paint fill (no ink treatment) for mouth interiors, tongues, washes
  paint(x, y, rx, ry, rot = 0) { const g = this.g; g.beginPath(); for (let i = 0; i <= 18; i++) { const a = (i / 18) * Math.PI * 2, r = 1 + this.j(i + x, 0.1); const px = Math.cos(a) * rx * r, py = Math.sin(a) * ry * r; g.lineTo(x + px * Math.cos(rot) - py * Math.sin(rot), y + px * Math.sin(rot) + py * Math.cos(rot)); } g.closePath(); g.fill(); }
  // watercolor wash with wet (darker) edge
  wash(x, y, rx, ry, col, a) { const g = this.g; g.save(); g.globalAlpha = a * 0.45; g.fillStyle = col; this.paint(x, y, rx, ry); g.globalAlpha = a * 0.5; g.lineWidth = 1.6; g.strokeStyle = col; g.stroke(); g.restore(); }
  drop(x, y, s, col = '#9fd8ff') { const g = this.g; g.fillStyle = col; g.beginPath(); g.moveTo(x, y - 10 * s); g.quadraticCurveTo(x + 8 * s, y + 3 * s, x, y + 6 * s); g.quadraticCurveTo(x - 8 * s, y + 3 * s, x, y - 10 * s); g.fill(); g.fillStyle = this.opt.ink; this.brush([[x - 0.5, y - 10 * s], [x + 6.5 * s, y + 1 * s], [x + 1, y + 6 * s], [x - 5.5 * s, y + 2 * s]], 2.6, 0.35, 0.4, 0); g.fillStyle = '#fff'; g.beginPath(); g.arc(x - 2 * s, y + 1 * s, 1.6 * s, 0, 7); g.fill(); g.fillStyle = this.opt.ink; }
  sparkle(x, y, r, col = '#ffd84a') { const g = this.g; r *= 1.5; const P = []; for (let i = 0; i <= 8; i++) { const a = (i * Math.PI) / 4 - Math.PI / 2, rr = i % 2 ? r * 0.26 : r; P.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); } g.fillStyle = col; g.beginPath(); P.forEach(([a, b]) => g.lineTo(a, b)); g.fill(); g.fillStyle = this.opt.ink; this.brush(P, 2.2, 0.5, 0.6, 0); }
  draw() {
    const g = this.g, S = this.c.width, o = this.opt, c = this.cur, k = this.k, ink = o.ink, t = this.t; this.si = 0;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = ink;
    const lx = this.lookX * 8, ly = -this.lookY * 5, gap = 30 * o.eyeGap, ey = 110 + ly, es = o.eyeSize;
    const closed = c.eye === 'shut' || this.blink > 0.5;
    for (const s of [-1, 1]) {
      const x = 128 + s * gap + lx, y = ey, sz = es * (s < 0 ? 1 : this.asym);
      if (closed) this.brush(c.eye === 'shut' && c.smile > 0.5 ? this.curve(x - 6 * sz, y + 2, x, y - 4, x + 6 * sz, y + 2, 6) : [[x - 6 * sz, y + 1], [x, y + 2], [x + 6 * sz, y + 1]], 3.4, 0.5);
      else this.blob(x, y, 3.7 * sz, 4.3 * sz, s * 0.1);
      if (o.lashes) this.brush([[x + s * 4, y - 4], [x + s * 9, y - 8]], 2, 0.3);
      if (o.brows) { const by = y - 15 * es; this.brush([[x - 9, by + 1], [x, by - 1], [x + 9, by + 1]], 5 * o.browThick, 0.5, 0.3); }
    }
    const mx = 128 + lx * 0.6, my = 148 + o.mouthY + ly * 0.5, sm = c.smile;
    let shape = c.mouth, op = c.open;
    if (this.talk > 0) { shape = this.mouthAnim > 0.45 ? 'talk' : shape === 'grin' ? 'grin' : 'line'; op = Math.max(op, this.mouthAnim); }
    if (EXPR[this.target]?.chomp) op = 0.25 + 0.75 * Math.abs(Math.sin(t * 9));
    switch (shape) {
      case 'grin': { // sketch: open lip outline, deep U lower lip (heavier on the right), three tooth lines
        const w = 30, d = 8 + op * 14, yU = (x) => my - 2 + ((x - mx) / w) * -1.5, yL = (x) => my + d * (1 - Math.pow((x - mx) / w, 2)) * (1 + Math.max(0, (x - mx) / w) * 0.12);
        g.save(); g.beginPath(); for (let x = mx - w; x <= mx + w; x += 3) g.lineTo(x, yU(x)); for (let x = mx + w; x >= mx - w; x -= 3) g.lineTo(x, yL(x)); g.closePath(); g.fillStyle = '#fffdf8'; g.fill(); g.restore(); g.fillStyle = ink;
        const U = []; for (let x = mx - w - 3; x <= mx + w + 3; x += 4) U.push([x, yU(x)]); this.brush(U, 3.4, 0.45, 0.25);
        const D = []; for (let x = mx - w; x <= mx + w; x += 4) D.push([x, yL(x)]); this.brush(D, 4.6, 0.68, 0.15);
        for (let i = 1; i <= 3; i++) { const tx = mx - w * 0.5 + (w * i) / 4; this.brush([[tx, yU(tx) + 0.5], [tx - 0.6, Math.min(yL(tx), yU(tx) + d * 0.62)]], 2.2, 0.5, 0.5); }
        break;
      }
      case 'smirk': this.brush([[mx - 16, my + 4], [mx - 2, my + 4.5], [mx + 10, my + 2], [mx + 18, my - 3 - sm * 2]], 4.2, 0.4); break;
      case 'droop': this.brush(this.curve(mx - 18, my + 6, mx, my - 3 + sm * 2, mx + 18, my + 6, 12), 3.8, 0.5); break;
      case 'flat': this.brush([[mx - 13, my + 3 - sm * 2], [mx + 13, my + 3 + sm * 2]], 3.8, 0.5); break;
      case 'wave': { const P = []; for (let i = 0; i <= 12; i++) P.push([mx - 16 + i * 2.7, my + 3 + Math.sin(i * 1.3 + t * 3) * 1.6]); this.brush(P, 3.4, 0.5); break; }
      case 'o': case 'talk': { const rx = shape === 'talk' ? 6 + op * 4 : 4 + op * 4, ry = shape === 'talk' ? 2.5 + op * 6 : 4 + op * 5; g.fillStyle = '#3a1420'; this.paint(mx, my + 3, rx, ry); g.fillStyle = ink; const P = []; for (let a = 0; a <= 6.7; a += 0.3) P.push([mx + Math.cos(a - 1.4) * rx, my + 3 + Math.sin(a - 1.4) * ry]); this.brush(P, 2.8, 0.5, 0.6); break; }
      default: // sketch neutral: long tapered line, right end hooks up
        this.brush([[mx - 28, my + 1 - sm], [mx - 10, my + 3.5 + sm * 1.5], [mx + 10, my + 3.5 + sm], [mx + 24, my - sm * 3], [mx + 28, my - 2.5 - sm * 5]], 4.4, 0.38, 0.1);
    }
    if (o.mustache) {
      g.fillStyle = '#20121a'; const yy = my - 13;
      for (const s of [-1, 1]) { g.beginPath(); g.moveTo(mx, yy); g.bezierCurveTo(mx + s * 16, yy - 16, mx + s * 36, yy - 6, mx + s * 48, yy - 16); g.bezierCurveTo(mx + s * 50, yy - 1, mx + s * 36, yy + 12, mx + s * 20, yy + 10); g.bezierCurveTo(mx + s * 9, yy + 10, mx + s * 4, yy + 7, mx, yy + 5); g.fill(); }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
  }
}
function heartPts(x, y, s) { const P = []; for (let i = 0; i <= 28; i++) { const a = (i / 28) * Math.PI * 2, hx = 16 * Math.pow(Math.sin(a), 3), hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)); P.push([x + hx * 0.62 * s, y + hy * 0.62 * s]); } return P; }
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function star(g, x, y, r) { g.beginPath(); for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rr = i % 2 ? r * 0.35 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); }

// Curved decal mesh hugging the front of a sphere of radius R
export function faceDecal(face, R = 1.0, span = 1.25) {
  const geo = new THREE.SphereGeometry(R, 24, 18, Math.PI / 2 - span / 2, span, Math.PI / 2 - span / 2, span); // centered on +Z
  const mat = new THREE.MeshBasicMaterial({ map: face.tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false });
  const m = new THREE.Mesh(geo, mat); m.renderOrder = 6; return m;
}
