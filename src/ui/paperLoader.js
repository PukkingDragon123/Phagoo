// Papercraft loading screen: flat paper cut-outs (white-bordered, drop-shadowed, paper-grain) of PHAGOO
// boxing a parade of germs on a torn-paper stage. Germs flip like cardboard when punched. Simple paper loading bar.
import { Face } from '../gfx/face.js';
import { clamp, TAU } from '../core/math.js';

const R = (a = 0, b = 1) => a + Math.random() * (b - a);
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.ceil(w); c.height = Math.ceil(h); return c; };
let _grain = null;
function grain() { // paper fibre texture
  if (_grain) return _grain; const c = mk(256, 256), g = c.getContext('2d'), id = g.createImageData(256, 256), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const v = 200 + Math.random() * 55; d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 0.9; d[i + 3] = 255; }
  g.putImageData(id, 0, 0); g.globalAlpha = 0.18; g.strokeStyle = '#7a6040'; for (let i = 0; i < 90; i++) { g.lineWidth = R(0.3, 1); g.beginPath(); const x = R(0, 256), y = R(0, 256), a = R(0, TAU), l = R(6, 26); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 1) * l * 0.5, y + Math.sin(a + 1) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  return (_grain = c);
}
function tint(src, col) { const c = mk(src.width, src.height), g = c.getContext('2d'); g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, c.width, c.height); return c; }
// paper cut-out: art + white die-cut border + thin edge + grain; returns {c, back, shadow, ox, oy}
function cutout(w, h, draw, border = 7) {
  const pad = border + 6, art = mk(w + pad * 2, h + pad * 2), ag = art.getContext('2d'); ag.translate(pad, pad); draw(ag, w, h);
  ag.setTransform(1, 0, 0, 1, 0, 0); ag.globalCompositeOperation = 'source-atop'; ag.globalAlpha = 0.22; ag.fillStyle = ag.createPattern(grain(), 'repeat'); ag.globalCompositeOperation = 'multiply'; ag.fillRect(0, 0, art.width, art.height); ag.globalCompositeOperation = 'destination-in'; ag.globalAlpha = 1;
  const keep = mk(art.width, art.height); { const kg = keep.getContext('2d'); kg.translate(pad, pad); draw(kg, w, h); } ag.drawImage(keep, 0, 0); ag.globalCompositeOperation = 'source-over';
  const c = mk(art.width, art.height), g = c.getContext('2d'), edge = tint(art, '#cdbfa8'), white = tint(art, '#fffaf0');
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; g.drawImage(edge, Math.cos(a) * (border + 1.4), Math.sin(a) * (border + 1.4)); }
  for (let i = 0; i < 20; i++) { const a = (i / 20) * TAU; g.drawImage(white, Math.cos(a) * border, Math.sin(a) * border); }
  g.drawImage(art, 0, 0);
  const back = tint(c, '#efe4cf'); { const bg = back.getContext('2d'); bg.globalCompositeOperation = 'multiply'; bg.globalAlpha = 0.35; bg.fillStyle = bg.createPattern(grain(), 'repeat'); bg.fillRect(0, 0, c.width, c.height); bg.globalCompositeOperation = 'destination-in'; bg.globalAlpha = 1; bg.drawImage(c, 0, 0); }
  return { c, back, shadow: tint(c, 'rgba(60,8,20,1)'), ox: pad + w / 2, oy: pad + h / 2 };
}
function blobPath(g, cx, cy, r, f) { g.beginPath(); for (let i = 0; i <= 64; i++) { const a = (i / 64) * TAU; const rr = r * f(a); g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.closePath(); }
const INK = '#2a1424';

function heroArt() {
  return cutout(250, 250, (g) => {
    const f = (a) => 1 + Math.sin(a * 7) * 0.035 + Math.sin(a * 13 + 1) * 0.02 + Math.sin(a * 3 + 2) * 0.03;
    blobPath(g, 125, 125, 116, f); g.fillStyle = '#f8f3fb'; g.fill();
    g.save(); g.clip(); g.fillStyle = '#e6daf3'; g.beginPath(); g.ellipse(160, 175, 120, 90, -0.5, 0, TAU); g.fill(); g.fillStyle = '#f8f3fb'; g.beginPath(); g.ellipse(115, 100, 110, 90, -0.4, 0, TAU); g.fill();
    g.globalAlpha = 0.35; g.fillStyle = '#9b74d2'; for (const [x, y, r] of [[60, 168, 26], [92, 196, 22], [130, 202, 24]]) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    g.globalAlpha = 0.9; const cols = ['#9a62d8', '#f07fb8', '#c6d860', '#e6c050']; for (let i = 0; i < 26; i++) { g.fillStyle = cols[i % 4]; const a = R(0, TAU), r = R(20, 100); g.beginPath(); g.arc(125 + Math.cos(a) * r, 125 + Math.sin(a) * r * 0.9, R(2, 4.5), 0, TAU); g.fill(); }
    g.restore(); g.globalAlpha = 1; blobPath(g, 125, 125, 116, f); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
  });
}
function hatArt() {
  return cutout(110, 70, (g) => {
    const cols = ['#ff5a5a', '#ffd24a', '#5ad07a', '#4aa8ff']; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(55, 66); g.arc(55, 66, 52, Math.PI + (i * Math.PI) / 4, Math.PI + ((i + 1) * Math.PI) / 4); g.closePath(); g.fillStyle = cols[i]; g.fill(); }
    g.beginPath(); g.arc(55, 66, 52, Math.PI, TAU); g.closePath(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.fillStyle = INK; g.fillRect(52, 6, 6, 14);
  }, 6);
}
function propArt() { return cutout(90, 16, (g) => { g.fillStyle = '#ff5a5a'; g.beginPath(); g.ellipse(22, 8, 22, 6, 0, 0, TAU); g.fill(); g.fillStyle = '#4aa8ff'; g.beginPath(); g.ellipse(68, 8, 22, 6, 0, 0, TAU); g.fill(); g.lineWidth = 3; g.strokeStyle = INK; g.stroke(); g.beginPath(); g.ellipse(22, 8, 22, 6, 0, 0, TAU); g.stroke(); g.fillStyle = INK; g.beginPath(); g.arc(45, 8, 5, 0, TAU); g.fill(); }, 5); }
function gloveArt() { return cutout(64, 58, (g) => { blobPath(g, 34, 30, 26, (a) => 1 + Math.sin(a * 4) * 0.06); g.fillStyle = '#fbf6ff'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.beginPath(); g.ellipse(16, 22, 10, 7, -0.6, 0, TAU); g.fillStyle = '#fbf6ff'; g.fill(); g.stroke(); }, 6); }
function capeArt() { return null; }
const GERMS = {
  virus: () => cutout(170, 170, (g) => {
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU, x = 85 + Math.cos(a) * 66, y = 85 + Math.sin(a) * 66; g.strokeStyle = INK; g.lineWidth = 9; g.beginPath(); g.moveTo(85 + Math.cos(a) * 50, 85 + Math.sin(a) * 50); g.lineTo(x, y); g.stroke(); g.strokeStyle = '#5ea83a'; g.lineWidth = 4; g.stroke(); g.fillStyle = '#ff7a9a'; g.beginPath(); g.arc(x, y, 9, 0, TAU); g.fill(); g.lineWidth = 3; g.strokeStyle = INK; g.stroke(); }
    blobPath(g, 85, 85, 58, (a) => 1 + Math.sin(a * 5) * 0.03); g.fillStyle = '#8fd15a'; g.fill(); g.save(); g.clip(); g.fillStyle = '#6fb043'; g.beginPath(); g.ellipse(110, 120, 60, 40, -0.5, 0, TAU); g.fill(); g.fillStyle = '#b4e480'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(R(45, 125), R(40, 120), R(4, 9), 0, TAU); g.fill(); } g.restore();
    blobPath(g, 85, 85, 58, (a) => 1 + Math.sin(a * 5) * 0.03); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
  }),
  rod: () => cutout(230, 110, (g) => {
    g.strokeStyle = INK; g.lineWidth = 3.5; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(196, 40 + i * 12); for (let x = 0; x < 34; x += 3) g.lineTo(196 + x, 40 + i * 12 + Math.sin(x * 0.35 + i) * 6); g.stroke(); }
    g.beginPath(); g.roundRect(8, 18, 190, 76, 38); g.fillStyle = '#b07ad8'; g.fill(); g.save(); g.clip(); g.fillStyle = '#9560c4'; g.fillRect(8, 64, 190, 40); g.fillStyle = '#cfa2ef'; for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(40 + i * 34, 34, 10, 5, 0, 0, TAU); g.fill(); } g.restore();
    g.beginPath(); g.roundRect(8, 18, 190, 76, 38); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
  }),
  staph: () => cutout(170, 160, (g) => {
    const P = [[60, 55], [105, 50], [40, 98], [85, 95], [128, 92], [64, 132], [108, 130]];
    for (const [x, y] of P) { g.beginPath(); g.arc(x, y, 30, 0, TAU); g.fillStyle = '#f2b23c'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.fillStyle = '#ffd77a'; g.beginPath(); g.ellipse(x - 9, y - 10, 9, 6, -0.5, 0, TAU); g.fill(); }
  }),
};
const GFACE = { virus: [85, 92, 0.42], rod: [90, 58, 0.36], staph: [85, 96, 0.4] };

function powArt(word) {
  return cutout(200, 150, (g) => {
    g.beginPath(); for (let i = 0; i <= 24; i++) { const a = (i / 24) * TAU, r = i % 2 ? 46 : 74 + R(-6, 6); g.lineTo(100 + Math.cos(a) * r * 1.25, 75 + Math.sin(a) * r * 0.9); } g.closePath(); g.fillStyle = '#ffd84a'; g.fill(); g.lineWidth = 5; g.strokeStyle = INK; g.stroke();
    g.font = '46px Chewy, cursive'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 8; g.strokeStyle = INK; g.strokeText(word, 100, 78); g.fillStyle = '#ff4a5a'; g.fillText(word, 100, 78);
  }, 6);
}

export class PaperLoader {
  constructor(parent) {
    const el = (this.el = document.createElement('div')); el.className = 'screen paperload'; el.style.cssText = 'position:fixed;inset:0;z-index:80;background:#3a0a18;transition:opacity .9s ease';
    this.c = document.createElement('canvas'); this.c.style.cssText = 'width:100%;height:100%;display:block'; el.appendChild(this.c); parent.appendChild(el); this.g = this.c.getContext('2d');
    this.p = 0; this.shown = 0; this.t = 0; this.run = true; this.ready = false; this.fontOk = false;
    document.fonts?.load('40px Chewy').then(() => { this.fontOk = true; this.build(); }).catch(() => {}); this.build();
    this.heroFace = new Face({ size: 384, teeth: true }); this.heroFace.set('determined');
    this.hero = { x: 560, y: 500, sq: 1, sqv: 0, punch: 0, pt: -1, hurt: 0, rot: 0 };
    this.germs = []; this.fx = []; this.spawnT = 0.4; this.n = 0; this.shake = 0; this.mouse = [0, 0];
    this.onMove = (e) => { this.mouse = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5]; }; addEventListener('pointermove', this.onMove);
    this.last = performance.now(); const loop = (now) => { if (!this.run) return; requestAnimationFrame(loop); const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.update(dt); this.draw(); }; requestAnimationFrame(loop);
  }
  build() {
    this.art = { hero: heroArt(), hat: hatArt(), prop: propArt(), glove: gloveArt(), virus: GERMS.virus(), rod: GERMS.rod(), staph: GERMS.staph(), pow: ['POW!', 'BONK!', 'SPLAT!', 'WHAM!'].map(powArt) };
    // torn-paper backdrop layers
    const W = 1600, H = 900, layer = (col, y0, amp, seed, hi) => { const c = mk(W + 200, H), g = c.getContext('2d'); g.beginPath(); g.moveTo(0, H); let y = y0; for (let x = 0; x <= W + 200; x += 8) { y += Math.sin(x * 0.004 + seed) * 0.9 + R(-2.4, 2.4); y = clamp(y, y0 - amp, y0 + amp); g.lineTo(x, y + Math.sin(x * 0.011 + seed * 3) * amp * 0.5); } g.lineTo(W + 200, H); g.closePath(); g.fillStyle = col; g.fill(); if (hi) { g.save(); g.clip(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.25; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, c.width, H); g.restore(); g.strokeStyle = hi; g.lineWidth = 7; g.stroke(); } return c; };
    this.bg = [layer('#6e1530', 360, 60, 1, '#8c2a45'), layer('#9c2a44', 470, 50, 2, '#c4566c'), layer('#d2687a', 640, 22, 3, '#fff2e6')];
    this.rbcs = []; for (let i = 0; i < 9; i++) this.rbcs.push({ x: R(0, 1800), y: R(80, 360), s: R(0.5, 1), v: R(18, 40), r: R(0, TAU), z: R(0.3, 0.7) });
    this.heart = cutout(200, 180, (g) => { g.beginPath(); for (let i = 0; i <= 60; i++) { const a = (i / 60) * TAU, x = 16 * Math.pow(Math.sin(a), 3), y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)); g.lineTo(100 + x * 5.6, 88 + y * 5.6); } g.closePath(); g.fillStyle = '#d83a50'; g.fill(); g.save(); g.clip(); g.fillStyle = '#b02238'; g.beginPath(); g.ellipse(140, 130, 90, 70, -0.5, 0, TAU); g.fill(); g.fillStyle = '#f2788a'; g.beginPath(); g.ellipse(62, 50, 24, 14, -0.6, 0, TAU); g.fill(); g.restore(); g.lineWidth = 5; g.strokeStyle = INK; g.stroke(); }, 8);
    this.rbcArt = cutout(120, 80, (g) => { g.beginPath(); g.ellipse(60, 40, 58, 38, 0, 0, TAU); g.fillStyle = '#e0384c'; g.fill(); g.beginPath(); g.ellipse(60, 40, 30, 17, 0, 0, TAU); g.fillStyle = '#b81f34'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.beginPath(); g.ellipse(60, 40, 58, 38, 0, 0, TAU); g.stroke(); }, 5);
  }
  set(v) { this.p = clamp(v); }
  done() { this.p = 1; return new Promise((res) => { const chk = () => { if (this.shown > 0.995) { setTimeout(() => { this.el.style.opacity = 0; setTimeout(() => { this.dispose(); res(); }, 900); res.early?.(); }, 350); } else setTimeout(chk, 50); }; chk(); }); }
  dispose() { this.run = false; removeEventListener('pointermove', this.onMove); this.el.remove(); }
  spawn() { const k = ['virus', 'rod', 'staph'][this.n++ % 3], f = new Face({ size: 384, brows: true, browThick: 1.3 }); f.set(Math.random() < 0.5 ? 'evil' : 'angry'); this.germs.push({ k, f, x: 1750, y: 520, vx: -R(240, 300), vy: 0, hop: R(0, 6), rot: 0, flip: 1, dead: false, sq: 1, bumped: this.n % 3 === 0 }); }
  update(dt) {
    this.t += dt; this.shown += (this.p - this.shown) * Math.min(1, dt * 4); if (this.p >= 1 && this.shown > 0.98) this.shown = Math.min(1, this.shown + dt);
    const H = this.hero; this.heroFace.update(dt); this.shake = Math.max(0, this.shake - dt * 3);
    H.sqv += ((1 - H.sq) * 260 - H.sqv * 12) * dt; H.sq += H.sqv * dt; H.hurt = Math.max(0, H.hurt - dt);
    if ((this.spawnT -= dt) < 0) { this.spawnT = R(1.5, 2.2); this.spawn(); }
    if (H.pt >= 0) { H.pt += dt; if (H.pt > 0.55) H.pt = -1; }
    for (const e of this.germs) {
      e.f.update(dt); e.hop += dt * 9;
      if (!e.dead) {
        e.x += e.vx * dt; e.y = 520 + (e.k === 'rod' ? -20 : 0) - Math.abs(Math.sin(e.hop)) * 40; e.sq = 1 + Math.sin(e.hop * 2) * 0.06;
        if (e.bumped && e.x < H.x + 190) { e.bumped = false; e.vx = 120; H.sqv -= 6; H.hurt = 0.5; this.heroFace.set('hurt'); this.shake = 0.5; this.fx.push({ k: 'pow', i: 2, x: H.x + 110, y: H.y - 40, t: 0, r: R(-0.3, 0.3) }); setTimeout(() => { e.vx = -260; }, 380); }
        else if (e.vx < 0 && e.x < H.x + 260 && H.pt < 0) { H.pt = 0; H.tx = e.x - H.x - 40; H.ty = e.y - H.y; this.heroFace.set('angry'); e.target = true; }
        if (e.target && H.pt > 0.1 && H.pt < 0.2) { e.dead = true; e.vx = R(700, 950); e.vy = -R(650, 850); e.spin = R(6, 10); e.f.set(Math.random() < 0.5 ? 'dizzy' : 'shock'); this.shake = 1; H.sqv += 5; this.fx.push({ k: 'pow', i: (Math.random() * 4) | 0, x: e.x - 20, y: e.y - 70, t: 0, r: R(-0.3, 0.3) }); for (let i = 0; i < 16; i++) this.fx.push({ k: 'bit', x: e.x - 40, y: e.y, vx: R(-300, 500), vy: R(-600, -100), t: 0, r: R(0, TAU), vr: R(-12, 12), c: ['#fff6e0', '#ffd84a', '#ff7a9a', '#8fd15a', '#b07ad8'][i % 5], s: R(6, 14) }); setTimeout(() => this.heroFace.set(Math.random() < 0.5 ? 'joy' : 'laugh'), 120); setTimeout(() => this.heroFace.set('determined'), 1100); }
      } else { e.x += e.vx * dt; e.y += e.vy * dt; e.vy += 1500 * dt; e.rot += e.spin * dt; e.flip = Math.cos(this.t * 14 + e.hop); }
    }
    this.germs = this.germs.filter((e) => e.x < 2100 && e.y < 1300);
    for (const f of this.fx) { f.t += dt; if (f.k === 'bit') { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += 1400 * dt; f.r += f.vr * dt; } }
    this.fx = this.fx.filter((f) => f.t < (f.k === 'pow' ? 0.7 : 1.4));
    for (const r of this.rbcs) { r.x -= r.v * dt; r.r += dt * 0.4; if (r.x < -200) r.x = 1800; }
  }
  sprite(a, x, y, { rot = 0, sx = 1, sy = 1, flip = 1, sh = 1 } = {}) {
    const g = this.g; g.save(); g.translate(x, y); g.rotate(rot); g.scale(sx * Math.max(0.02, Math.abs(flip)), sy);
    if (sh) { g.globalAlpha = 0.28; g.drawImage(a.shadow, -a.ox + 9, -a.oy + 12); g.globalAlpha = 1; }
    g.drawImage(flip < 0 ? a.back : a.c, -a.ox, -a.oy); g.restore();
  }
  draw() {
    const c = this.c, dpr = Math.min(2, devicePixelRatio || 1), W = innerWidth, Ht = innerHeight; if (c.width !== Math.round(W * dpr) || c.height !== Math.round(Ht * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(Ht * dpr); }
    const g = this.g, s = Math.max(W / 1600, Ht / 900), t = this.t, A = this.art, [mx, my] = this.mouse, H = this.hero;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#4a0d20'; g.fillRect(0, 0, W, Ht);
    const sk = this.shake * 10; g.translate(W / 2 + Math.sin(t * 60) * sk, Ht / 2 + Math.cos(t * 53) * sk); g.scale(s, s); g.translate(-800, -470);
    // backdrop
    const sky = g.createLinearGradient(0, 0, 0, 700); sky.addColorStop(0, '#3a0818'); sky.addColorStop(1, '#7a1a34'); g.fillStyle = sky; g.fillRect(-300, -200, 2200, 1300);
    { const hb = 1 + Math.pow(Math.max(0, Math.sin(t * 7.2)), 8) * 0.08; g.save(); g.globalAlpha = 0.18; g.fillStyle = '#ff9a7a'; g.beginPath(); g.arc(1250 - mx * 20, 200, 190 * hb, 0, TAU); g.fill(); g.globalAlpha = 0.9; this.sprite(this.heart, 1250 - mx * 20, 200, { sx: hb, sy: hb, rot: 0.08, sh: 0 }); g.restore(); }
    for (const r of this.rbcs) { if (r.z > 0.5) continue; g.globalAlpha = 0.85; this.sprite(this.rbcArt, r.x - mx * 30 * r.z, r.y + Math.sin(t + r.r) * 10, { rot: Math.sin(r.r) * 0.4, sx: r.s, sy: r.s, flip: 0.55 + 0.45 * Math.cos(r.r * 0.6), sh: 0 }); g.globalAlpha = 1; }
    this.bg.forEach((L, i) => g.drawImage(L, -100 - mx * (12 + i * 16), 0 + my * (6 + i * 6)));
    for (const r of this.rbcs) { if (r.z <= 0.5) continue; this.sprite(this.rbcArt, r.x - mx * 50 * r.z, r.y + 80 + Math.sin(t + r.r) * 10, { rot: Math.sin(r.r) * 0.4, sx: r.s * 0.8, sy: r.s * 0.8, flip: 0.55 + 0.45 * Math.cos(r.r * 0.6) }); }
    // stage floor shadow strip
    g.fillStyle = 'rgba(60,8,20,0.22)'; g.beginPath(); g.ellipse(H.x, 640, 150, 18, 0, 0, TAU); g.fill();
    // germs
    for (const e of this.germs) {
      if (!e.dead) { g.fillStyle = 'rgba(60,8,20,0.2)'; g.beginPath(); g.ellipse(e.x, 640, 80, 12, 0, 0, TAU); g.fill(); }
      const a = A[e.k]; this.sprite(a, e.x, e.y, { rot: e.rot + (e.dead ? 0 : Math.sin(e.hop) * 0.08), sx: 1 / e.sq, sy: e.sq, flip: e.flip });
      if (e.flip > 0) { const [fx, fy, fs] = GFACE[e.k], S = 384 * fs; g.save(); g.translate(e.x, e.y); g.rotate(e.rot + (e.dead ? 0 : Math.sin(e.hop) * 0.08)); g.scale(Math.abs(e.flip) / e.sq, e.sq); g.drawImage(e.f.c, fx - a.ox + 6 + 7 - S / 2, fy - a.oy + 6 + 7 - S / 2 - 6, S, S); g.restore(); }
    }
    // hero: cape, back arm, body, face, hat, punching arm
    const bob = Math.sin(t * 3) * 10, hx = H.x, hy = H.y + bob, sq = H.sq, rot = Math.sin(t * 1.7) * 0.05 - (H.hurt > 0 ? 0.2 : 0);
    g.save(); g.translate(hx - 60, hy - 60); g.rotate(rot); g.beginPath(); g.moveTo(0, 0); for (let i = 0; i <= 10; i++) { const u = i / 10; g.lineTo(-30 - u * 150, -10 + u * 60 + Math.sin(t * 8 - u * 5) * 18 * u); } for (let i = 10; i >= 0; i--) { const u = i / 10; g.lineTo(-10 - u * 140, 60 + u * 90 + Math.sin(t * 8 - u * 5 + 0.6) * 22 * u); } g.closePath(); g.fillStyle = '#fffaf0'; g.fill(); g.lineWidth = 16; g.strokeStyle = '#fffaf0'; g.stroke(); g.fillStyle = '#d8283e'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke(); g.restore();
    const arm = (x0, y0, x1, y1, col = '#f3ecfa') => { g.lineCap = 'round'; for (const [w, cc] of [[34, '#cdbfa8'], [30, '#fffaf0'], [20, INK], [14, col]]) { g.lineWidth = w; g.strokeStyle = cc; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 20, x1, y1); g.stroke(); } this.sprite(A.glove, x1, y1, { rot: Math.atan2(y1 - y0, x1 - x0), sh: 0 }); };
    arm(hx - 80, hy + 20, hx - 150 + Math.sin(t * 2.5) * 10, hy + 60 + Math.cos(t * 2.5) * 8);
    this.sprite(A.hero, hx, hy, { rot, sx: 1 / sq, sy: sq });
    g.save(); g.translate(hx, hy); g.rotate(rot); g.scale(1 / sq, sq); g.drawImage(this.heroFace.c, 4 - 150, -10 - 150, 300, 300); g.restore();
    g.save(); g.translate(hx, hy); g.rotate(rot); g.scale(1 / sq, sq); this.sprite(A.hat, 8, -122, { rot: -0.15, sh: 0 }); this.sprite(A.prop, 4, -164, { sx: Math.cos(t * 22), sh: 0 }); g.restore();
    let px = hx + 150, py = hy + 30; if (H.pt >= 0) { const u = H.pt < 0.15 ? H.pt / 0.15 : Math.max(0, 1 - (H.pt - 0.2) / 0.35); const e = u * u * (3 - 2 * u); px = hx + 150 + (H.tx - 150 + 80) * e; py = hy + 30 + (H.ty - 30) * e; }
    else { px += Math.sin(t * 2.5 + 1) * 10; py += Math.cos(t * 2.3) * 8; }
    arm(hx + 90, hy + 10, px, py);
    // fx
    for (const f of this.fx) {
      if (f.k === 'pow') { const u = f.t / 0.7, sc = u < 0.2 ? 0.4 + (u / 0.2) * 0.9 : 1.3 - (u - 0.2) * 0.4; g.globalAlpha = u > 0.8 ? (1 - u) / 0.2 : 1; this.sprite(A.pow[f.i], f.x, f.y, { rot: f.r, sx: sc, sy: sc }); g.globalAlpha = 1; }
      else { g.save(); g.translate(f.x, f.y); g.rotate(f.r); g.scale(Math.cos(f.t * 12 + f.r), 1); g.fillStyle = f.c; g.fillRect(-f.s / 2, -f.s / 3, f.s, f.s * 0.66); g.strokeStyle = INK; g.lineWidth = 1.5; g.strokeRect(-f.s / 2, -f.s / 3, f.s, f.s * 0.66); g.restore(); }
    }
    // paper grain over everything + vignette
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.35; g.fillStyle = g.createPattern(grain(), 'repeat'); g.fillRect(0, 0, W, Ht); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    const vg = g.createRadialGradient(W / 2, Ht / 2, Math.min(W, Ht) * 0.35, W / 2, Ht / 2, Math.max(W, Ht) * 0.75); vg.addColorStop(0, 'rgba(20,0,8,0)'); vg.addColorStop(1, 'rgba(20,0,8,0.55)'); g.fillStyle = vg; g.fillRect(0, 0, W, Ht);
    // loading bar: torn paper strip
    const bw = Math.min(560, W * 0.7), bh = 30, bx = (W - bw) / 2, by = Ht - 74, p = clamp(this.shown);
    const strip = (x, y, w, h, fill, seed) => { g.beginPath(); g.moveTo(x, y + 2); for (let i = 0; i <= 20; i++) g.lineTo(x + (w * i) / 20, y + Math.sin(i * 2.7 + seed) * 2); g.lineTo(x + w + 3, y + h / 2); for (let i = 20; i >= 0; i--) g.lineTo(x + (w * i) / 20, y + h + Math.sin(i * 3.1 + seed) * 2); g.lineTo(x - 3, y + h / 2); g.closePath(); g.fillStyle = fill; g.fill(); };
    g.save(); g.translate(0, 0); g.rotate(-0.01); g.fillStyle = 'rgba(30,0,10,0.35)'; g.fillRect(bx + 6, by + 8, bw, bh); strip(bx, by, bw, bh, '#fffaf0', 1); g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
    if (p > 0.005) { strip(bx + 6, by + 6, (bw - 12) * p, bh - 12, '#e8435a', 2); g.save(); g.clip(); g.strokeStyle = 'rgba(255,255,255,0.25)'; g.lineWidth = 6; for (let x = -40; x < bw; x += 22) { g.beginPath(); g.moveTo(bx + x + ((t * 40) % 22), by + bh); g.lineTo(bx + x + 16 + ((t * 40) % 22), by); g.stroke(); } g.restore(); }
    g.restore();
    g.font = `${this.fontOk ? '' : 'bold '}26px Chewy, 'Comic Sans MS', cursive`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 7; g.strokeStyle = INK; const txt = p >= 0.999 ? 'Ready!' : Math.floor(p * 100) + '%'; g.strokeText(txt, W / 2, by - 24); g.fillStyle = '#fffaf0'; g.fillText(txt, W / 2, by - 24);
  }
}
