// HUD art (round 4) — HOLLOW-KNIGHT-style vitals built from white-blood-cell parts, painted by hand pixel by pixel on one
// crisp canvas at UI art-pixel resolution (1 canvas px = 1 art px, CSS-scaled with image-rendering: pixelated).
//   · MASKS = GRANULES. Each mask is a granulocyte's specific granule: a bone-white membrane capsule around an eosin-coral
//     crystal core. Full / cracked / empty states; a lost mask flashes, cracks and bursts into four shards + core sparks;
//     a gained mask refills from the bottom and pops with a white ring. On the last mask the core beats.
//   · DIGEST VESSEL = the cell's digestive vacuole on the far left: a membrane bubble that fills with pale enzyme fluid
//     (player.vessel 0..1). Focus channel (player.focusing / focusP) traces a pale ring around it, stirs the fluid and
//     raises bubbles; cost notches on the membrane show how many heals are stored.
//   · GLUCOSE: a small vesicle holding a hexagonal sugar crystal + rolling counter; pickups stack a "+N" that merges in.
//   · Membrane shield: a slim bar under the granules, shown only while the shield is up / damaged / broken.
//   · Mutation actives: small sockets with the hand-pixeled ability sprite + cooldown shutter, only in combat / cooldown.
// Also: gunSprite() bakes the real gun model into a crisp pixel sprite (pause dossier, notes).
import * as THREE from 'three';
import { buildGun } from '../gfx/guns.js';
import * as ARS from '../game/arsenal.js';
import { S, bus, slots } from '../game/state.js';
import { MUTATIONS } from '../game/data.js';
import { clamp, damp } from '../core/math.js';
import { C, cv, outline, ramp, sprite, drawDigits, digitsW, DIG6, DIG4, DIG3, bayer } from './pix.js';
import { getIconSprite, ICONS } from './icons3d.js';

const K = '#1d2226';
// ---------------------------------------------------------------- granule (mask) sprites, 13 × 15
const GP = { '#': K, W: '#ffffff', w: '#f4f1e8', b: '#e1e4dc', v: '#c3cdc8', V: '#95a5a0', R: '#f6a38f', r: '#e8604c', q: '#a8362b', o: '#a3adaf', x: 'rgba(29,34,38,0.56)', g: 'rgba(244,241,232,0.22)', Y: '#fff4ec' };
const GRAN = [
  '.....###.....',
  '....#WWw#....',
  '...#WWwwb#...',
  '..#WWwwwwb#..',
  '.#WWwwRwwbv#.',
  '.#WwwRrqwbv#.',
  '#WwwRWrqqwbv#',
  '#WwwRrrqqwbv#',
  '#wwwRrrqqbvV#',
  '.#wwwrqqwbV#.',
  '.#bwwwqwbvV#.',
  '..#bwwwbvV#..',
  '...#bvvvV#...',
  '....#VVV#....',
  '.....###.....',
];
const GRAN_EMPTY = [
  '.....###.....',
  '....#ooo#....',
  '...#oxxxo#...',
  '..#oxxxxxo#..',
  '.#oxxxgxxxo#.',
  '.#oxxgxgxxo#.',
  '#oxxgxxxgxxo#',
  '#oxxgxxxgxxo#',
  '#oxxgxxxgxxo#',
  '.#oxxgxgxxo#.',
  '.#oxxxgxxxo#.',
  '..#oxxxxxo#..',
  '...#oxxxo#...',
  '....#ooo#....',
  '.....###.....',
];
// crack path (x per row) used for the cracked frame and to cut the shards
const CRACK = [6, 6, 5, 6, 7, 6, 5, 6, 7, 7, 6, 5, 6, 6, 6];
const GW = 13, GH = 15, GSTEP = 15;
const swap = (rows, map) => rows.map((r) => [...r].map((ch) => map[ch] ?? ch).join(''));
let ART = null;
function art() {
  if (ART) return ART;
  const full = sprite(GRAN, GP), empty = sprite(GRAN_EMPTY, GP);
  const white = sprite(swap(GRAN, { W: 'W', w: 'W', b: 'W', v: 'Y', V: 'Y', R: 'W', r: 'Y', q: 'Y' }), GP);
  const beat = sprite(swap(GRAN, { R: 'Y', r: 'R', q: 'r' }), GP);
  const crackRows = GRAN.map((r, y) => { const a = [...r]; const x = CRACK[y]; if (a[x] !== '.' && a[x] !== '#') a[x] = '#'; if (y === 4 || y === 9) { const x2 = x + (y === 4 ? -2 : 2); if (a[x2] !== '.' && a[x2] !== '#') a[x2] = '#'; } return a.join(''); });
  const cracked = sprite(crackRows, { ...GP, R: '#fbd5c9', r: '#f6a38f', q: '#e8604c' });
  // four shards: left / right of the crack × above / below row 7, each re-outlined in ink
  const shards = [0, 1, 2, 3].map((k) => {
    const rows = GRAN.map((r, y) => [...r].map((ch, x) => { const right = x > CRACK[y], low = y > 7; return (right ? 1 : 0) + (low ? 2 : 0) === k && x !== CRACK[y] ? ch : '.'; }).join(''));
    const s = sprite(rows, GP); return outline(s, K);
  });
  // glucose: a little hexagonal sugar crystal (11 × 8), saffron with a white facet
  const vesicle = sprite([
    '..#######..',
    '.#WYYYyyy#.',
    '#WYYyyyyyk#',
    '#YYyyyyykk#',
    '#Yyyyyyykq#',
    '#yyyyyykkq#',
    '.#yykkkkq#.',
    '..#######..',
  ], { '#': K, W: '#ffffff', Y: '#fde6ad', y: '#f2bd55', k: '#d0901c', q: '#a86d10' });
  return (ART = { full, empty, white, beat, cracked, shards, vesicle });
}

// outlined digit strings (bone ink by default) — cached
const DCACHE = new Map();
function digits(str, F = DIG6, col = '#f4f1e8', gap = 1) {
  const key = str + F.w + col + gap; let c = DCACHE.get(key); if (c) return c;
  const w = Math.max(1, digitsW(String(str).length, F, gap)), t = cv(w, F.h); drawDigits(t.getContext('2d'), str, 0, 0, col, F, gap);
  c = outline(t, K, true); DCACHE.set(key, c); if (DCACHE.size > 300) DCACHE.delete(DCACHE.keys().next().value); return c;
}

// ---------------------------------------------------------------- the vitals canvas
const VX = 17, VY = 17; // vacuole centre (art px)
const MX = 37, MY = 3; // first granule
export class Vitals {
  constructor(hud, parent) {
    this.hud = hud; this.t = 0; this.ok = true;
    this.c = cv(160, 64); this.c.className = 'vitals'; parent.prepend(this.c); this.g = this.c.getContext('2d');
    this.slots = []; this.shownMax = 0; this.shown = -1; this.v = 0; this.vT = 0; this.flashV = 0; this.focusK = 0; this.shake = 0;
    this.glu = S.glucose | 0; this.gAdd = 0; this.gAddT = 0; this.ab = 0; this.sh = 0; this.healFlash = 0; this.benchT = 0;
    this.grains = Array.from({ length: 7 }, (_, i) => ({ x: ((i * 7) % 19) - 9, y: (i * 5) % 20, s: 0.6 + (i % 3) * 0.35 }));
    this.bubbles = [];
    this.unsub = [
      bus.on('glucose', (v) => { if (v > 0) { this.gAdd += v; this.gAddT = 1.3; } }),
      bus.on('focus:end', (d) => { if (d?.healed) this.healFlash = 0.35; }),
      bus.on('bench', () => { this.benchT = 1.2; }),
    ];
  }
  layout(px) { this.px = px; this.c.style.width = this.c.width * px + 'px'; this.c.style.height = this.c.height * px + 'px'; }
  // ---- model
  read(P) {
    const maxM = P.maxMasks ?? 5, m = P.masks ?? Math.max(0, Math.ceil(clamp(P.hp / (P.maxHp || 1)) * maxM - 1e-6));
    return { maxM: clamp(maxM | 0, 1, 14), m: clamp(m | 0, 0, 14), vessel: clamp(P.vessel ?? 0), focusing: !!P.focusing, focusP: clamp(P.focusP ?? 0), cost: P.focusCost ?? P.st?.focusCost ?? 1 / 3 };
  }
  syncSlots(M) {
    const now = this.t;
    while (this.slots.length < M.maxM) { const i = this.slots.length; this.slots.push({ st: this.shown < 0 ? (i < M.m ? 'full' : 'empty') : 'fill', t: -0.08 * (i - this.slots.length), born: now }); }
    if (this.slots.length > M.maxM) this.slots.length = M.maxM;
    if (this.shown < 0) { this.shown = M.m; return; }
    if (M.m < this.shown) { for (let i = M.m; i < Math.min(this.shown, this.slots.length); i++) this.slots[i] = { st: 'break', t: -(i - M.m) * 0.05, seed: i }; this.shake = 0.22; }
    else if (M.m > this.shown) { for (let i = this.shown; i < M.m && i < this.slots.length; i++) this.slots[i] = { st: 'fill', t: -(i - this.shown) * 0.09 }; }
    this.shown = M.m;
  }
  update(dt, P, calm) {
    if (!P) return; this.t += dt; const M = this.read(P); this.syncSlots(M);
    for (const s of this.slots) { s.t += dt; if (s.st === 'break' && s.t > 0.62) s.st = 'empty'; if (s.st === 'fill' && s.t > 0.55) s.st = 'full'; }
    // vessel: displayed level eases toward the real value (fast down while focusing, quick up on gains)
    if (M.vessel > this.v + 0.004) this.flashV = 0.12;
    this.v = damp(this.v, M.vessel, M.vessel < this.v ? 9 : 7, dt); if (Math.abs(this.v - M.vessel) < 0.002) this.v = M.vessel;
    this.flashV = Math.max(0, this.flashV - dt); this.healFlash = Math.max(0, this.healFlash - dt); this.benchT = Math.max(0, this.benchT - dt); this.shake = Math.max(0, this.shake - dt);
    this.focusK = damp(this.focusK, M.focusing ? 1 : 0, 10, dt);
    if (M.focusing && Math.random() < dt * 14) this.bubbles.push({ x: Math.round((Math.random() - 0.5) * 14), y: 10, v: 9 + Math.random() * 9 });
    for (const b of this.bubbles) b.y -= b.v * dt; this.bubbles = this.bubbles.filter((b) => b.y > -11);
    for (const g of this.grains) { g.y -= g.s * dt * 1.6; if (g.y < 0) g.y += 20; }
    // glucose counter rolls; the "+N" stack merges after a beat
    this.gAddT = Math.max(0, this.gAddT - dt); const tg = S.glucose | 0;
    if (this.gAddT <= 0.35 || this.glu > tg) { const d = tg - this.glu; if (d) this.glu += Math.sign(d) * Math.max(1, Math.round(Math.abs(d) * Math.min(1, dt * 9))); if (Math.abs(tg - this.glu) < 1) this.glu = tg; }
    if (this.gAddT <= 0 && this.glu === tg) this.gAdd = 0;
    // shield + abilities visibility
    const sh = P.shield, shMax = P.st?.shieldMax || 100, shOn = !!(sh && (sh.up || sh.broken || sh.val < shMax - 0.5));
    this.sh = damp(this.sh, shOn ? 1 : 0, 10, dt);
    const acts = this.actives(P), cool = acts.some((a) => a.left > 0);
    this.ab = damp(this.ab, acts.length && (!calm || cool) ? 1 : 0, 8, dt);
    this.draw(P, M, acts);
  }
  actives(P) {
    let sl; try { sl = slots().active; } catch { sl = 1; }
    const out = [];
    for (let i = 0; i < Math.min(3, sl); i++) { const id = S.equipped?.active?.[i], def = id && MUTATIONS[id]; if (!def) continue; const max = (def.cd || 1) * (1 - (P.st?.cdr || 0)), left = P.cds?.[id] || 0; out.push({ i, id, def, left, k: clamp(1 - left / Math.max(0.01, max)), on: id === 'bulk_up' && P.bulkT > 0 }); }
    return out;
  }
  // ---- paint
  draw(P, M, acts) {
    const A = art(), g = this.g, n = this.slots.length;
    const W = Math.max(MX + n * GSTEP + 4, MX + 70), H = 62;
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; this.layout(this.px || 2); }
    g.clearRect(0, 0, W, H); g.imageSmoothingEnabled = false;
    const jx = this.shake > 0 ? (Math.floor(this.t * 40) % 2 ? 1 : -1) : 0;
    this.drawVacuole(g, M, jx);
    // granules
    const low = M.m === 1 && !P.dead, beatOn = low && (this.t % 0.9) < 0.14;
    this.slots.forEach((s, i) => {
      const x = MX + i * GSTEP + jx, y = MY;
      if (s.st === 'full') { const bench = this.benchT > 0 && Math.floor((this.benchT + i * 0.06) * 12) % 3 === 0; g.drawImage(bench ? A.white : beatOn && i === 0 ? A.beat : A.full, x, y); if (low && i === 0 && (this.t % 0.9) < 0.07) g.drawImage(A.white, x, y); }
      else if (s.st === 'empty' || s.t < 0) { g.drawImage(A.empty, x, y); if (s.st !== 'empty' && s.t < 0 && s.st === 'break') g.drawImage(A.full, x, y); }
      else if (s.st === 'break') this.drawBreak(g, A, s, x, y);
      else if (s.st === 'fill') this.drawFill(g, A, s, x, y);
    });
    // membrane shield: slim bar under the granules
    if (this.sh > 0.03 && n) {
      const sh = P.shield, shMax = P.st?.shieldMax || 100, k = sh?.broken ? 0 : clamp((sh?.val ?? 0) / shMax), x0 = MX + 1, w = n * GSTEP - 4, y = MY + GH + 1;
      const vis = Math.round(this.sh * 3); if (vis) {
        g.fillStyle = K; g.fillRect(x0 - 1, y - 1, w + 2, 4); g.fillStyle = 'rgba(29,34,38,0.55)'; g.fillRect(x0, y, w, 2);
        const blink = sh?.broken && Math.floor(this.t * 6) % 2; g.fillStyle = sh?.broken ? (blink ? '#e8604c' : '#a8362b') : sh?.up ? '#ffffff' : '#bfe2cf'; g.fillRect(x0, y, sh?.broken ? w : Math.round(w * k), 2);
        if (!sh?.broken) { g.fillStyle = sh?.up ? '#bfe2cf' : '#86c4a3'; g.fillRect(x0, y + 1, Math.round(w * k), 1); }
      }
    }
    // glucose vesicle + counter
    const gy = MY + GH + 5;
    g.drawImage(A.vesicle, MX + 1, gy + 2);
    const num = digits(String(Math.max(0, this.glu)), DIG6, '#f4f1e8'); g.drawImage(num, MX + 14, gy);
    if (this.gAdd > 0 && this.gAddT > 0) { const add = digits('+' + this.gAdd, DIG4, '#f8d58a'), rise = this.gAddT > 1.1 ? 2 : 0; g.drawImage(add, MX + 14 + num.width + 2, gy - 1 - rise); }
    // mutation sockets
    if (this.ab > 0.04 && acts.length) {
      const ax = MX + Math.max(num.width + 22 + (this.gAdd > 0 ? 24 : 0), 52); let x = Math.max(ax, MX + 56); const ay = gy - 4;
      g.globalAlpha = this.ab > 0.66 ? 1 : this.ab > 0.33 ? 0.66 : 0.33;
      for (const a of acts) { this.drawSocket(g, a, x, ay); x += 24; }
      g.globalAlpha = 1;
    }
  }
  drawBreak(g, A, s, x, y) {
    const t = s.t;
    g.drawImage(A.empty, x, y);
    if (t < 0.07) { g.drawImage(A.white, x + (Math.floor(t * 60) % 2 ? 1 : -1), y); return; }
    if (t < 0.16) { g.drawImage(A.cracked, x, y); return; }
    const u = t - 0.16, V = [[-30, -46], [28, -52], [-22, -14], [24, -18]], alpha = u < 0.24 ? 1 : u < 0.34 ? 0.6 : 0.3;
    if (u > 0.46) return;
    g.globalAlpha = alpha;
    A.shards.forEach((sh, k) => { const [vx, vy] = V[k], dx = Math.round(vx * u), dy = Math.round(vy * u + 260 * u * u); g.drawImage(sh, x - 1 + dx, y - 1 + dy); });
    // core sparks
    g.fillStyle = '#e8604c'; for (const [vx, vy] of [[-16, -60], [18, -64], [-4, -72], [8, -40]]) { const dx = Math.round(vx * u), dy = Math.round(vy * u + 300 * u * u); g.fillRect(x + 6 + dx, y + 7 + dy, 1, 1); }
    g.globalAlpha = 1;
  }
  drawFill(g, A, s, x, y) {
    const t = s.t; g.drawImage(A.empty, x, y); if (t < 0) return;
    const u = clamp(t / 0.32), rows = Math.ceil(u * GH);
    if (u < 1) { g.drawImage(A.full, 0, GH - rows, GW, rows, x, y + GH - rows, GW, rows); g.fillStyle = '#ffffff'; for (let i = 3; i < GW - 3; i++) if (GRAN[GH - rows]?.[i] && GRAN[GH - rows][i] !== '.' && GRAN[GH - rows][i] !== '#') g.fillRect(x + i, y + GH - rows, 1, 1); return; }
    const v = t - 0.32; g.drawImage(v < 0.06 ? A.white : A.full, x, y);
    if (v < 0.2) { // white pop ring + sparkle pixels
      const ring = (RING ||= outline(A.full, '#ffffff')); if (Math.floor(v * 30) % 2 === 0) g.drawImage(ring, x - 1, y - 1);
      g.fillStyle = '#ffffff'; const d = 3 + Math.round(v * 20); for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.fillRect(x + 6 + sx * (d + 4), y + 7 + sy * (d + 5), 1, 1);
    }
  }
  drawSocket(g, a, x, y) {
    // 22 × 22 socket: ink ring, bone rim, sprite, cooldown shutter (ink) dropping from the top as it recharges
    g.fillStyle = K; g.fillRect(x + 1, y, 20, 22); g.fillRect(x, y + 1, 22, 20);
    g.fillStyle = '#f4f1e8'; g.fillRect(x + 1, y + 1, 20, 20); g.fillStyle = '#ffffff'; g.fillRect(x + 1, y + 1, 20, 1); g.fillStyle = '#c3cdc8'; g.fillRect(x + 1, y + 20, 20, 1);
    const spr = ICONS[a.def.icon] ? getIconSprite(a.def.icon, a.on ? Math.floor(this.t * 8) : 0) : null; if (spr) g.drawImage(spr, x + 1, y + 1);
    if (a.left > 0) { const h = Math.round((1 - a.k) * 20); g.fillStyle = 'rgba(29,34,38,0.62)'; g.fillRect(x + 1, y + 1, 20, h); g.fillStyle = '#f4f1e8'; if (h > 0 && h < 20) g.fillRect(x + 1, y + 1 + h, 20, 1); }
    const key = ['Q', '2', '3'][a.i]; const kc = digits(key, DIG3, a.left > 0 ? '#9ea5a7' : '#f4f1e8'); g.drawImage(kc, x + 22 - kc.width + 1, y + 22 - kc.height + 1);
  }
  drawVacuole(g, M, jx) {
    const t = this.t, cx = VX + jx, cy = VY, L = this.v, top = cy + 11 - L * 22, foc = this.focusK > 0.05, amp = foc ? 1 : 0;
    const put = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
    const ticks = []; for (let k = 1; k * M.cost < 0.999; k++) ticks.push(Math.round(cy + 11 - k * M.cost * 22));
    for (let y = -16; y <= 16; y++) for (let x = -16; x <= 16; x++) {
      const d = Math.hypot(x, y), X = cx + x, Y = cy + y; if (d > 16.45) continue;
      const nl = (-x - y) / (d || 1) * 0.7071; // light from the top-left
      if (d > 15.45) { // focus ring: traces the channel progress clockwise from the top
        if (!foc) continue; let a = Math.atan2(x, -y) / (Math.PI * 2); if (a < 0) a += 1; if (a <= M.focusP + 0.001) put(X, Y, Math.abs(a - M.focusP) < 0.05 ? '#ffffff' : Math.floor(t * 10) % 2 ? '#dff4e8' : '#bfe2cf'); continue;
      }
      if (d > 14.45) { put(X, Y, K); continue; }
      if (d > 12.45) { // membrane, 2px
        let col = nl > 0.45 ? '#ffffff' : nl > -0.35 ? '#f4f1e8' : nl > -0.8 ? '#c3cdc8' : '#95a5a0';
        if (foc && Math.floor((Math.atan2(y, x) / (Math.PI * 2) + 1) * 12 + t * 9) % 12 === 0) col = '#bfe2cf';
        if (this.healFlash > 0 || this.benchT > 0.6) col = '#ffffff';
        if (x > 5 && ticks.includes(Y) && d > 13.2) col = '#5e686c';
        put(X, Y, col); continue;
      }
      if (d > 11.45) { put(X, Y, K); continue; }
      // interior: dark glass above the fluid, enzyme fluid below
      const sy = Math.round(top + (amp ? Math.sin(t * 7 + x * 0.7) : 0));
      if (Y < sy || L < 0.01) { put(X, Y, nl > 0.5 && d > 9.5 ? '#3a4347' : '#283034'); if (bayer(X, Y) < 0.06 && nl > 0) put(X, Y, '#4b5357'); continue; } // empty: opaque dark glass
      const dep = Y - sy; let col = dep === 0 ? (this.flashV > 0 || this.healFlash > 0 ? '#ffffff' : '#effcf5') : dep === 1 ? '#c8efdd' : '#9edcc0';
      if (dep > 1 && nl < -0.35 && bayer(X, Y) < 0.5 + (-nl - 0.35)) col = '#78c2a2';
      if (dep > 1 && nl > 0.55) col = '#c8efdd';
      put(X, Y, col);
    }
    // drifting granules + focus bubbles (inside the fluid only)
    for (const gr of this.grains) { const X = Math.round(cx + gr.x), Y = Math.round(cy + 11 - gr.y); if (Y > top + 1 && Math.hypot(X - cx, Y - cy) < 10.5) put(X, Y, '#ffffff'); }
    for (const b of this.bubbles) { const X = cx + b.x, Y = Math.round(cy + b.y); if (Math.hypot(X - cx, Y - cy) < 10.5) put(X, Y, Y > top ? '#ffffff' : '#bfe2cf'); }
    // glass glint (top-left)
    put(cx - 7, cy - 7, '#ffffff'); put(cx - 6, cy - 8, '#ffffff'); put(cx - 5, cy - 8, 'rgba(255,255,255,0.7)'); put(cx - 8, cy - 5, 'rgba(255,255,255,0.7)');
    // full-enough sparkle (one heal stored)
    if (M.vessel >= M.cost - 1e-3 && !foc && (t % 1.6) < 0.28) { const k = (t % 1.6) < 0.14 ? 1 : 2; g.fillStyle = '#ffffff'; g.fillRect(cx + 11, cy - 12 - k, 1, 1 + k * 2); g.fillRect(cx + 11 - k, cy - 12, 1 + k * 2, 1); }
  }
  dispose() { this.unsub.forEach((f) => f()); this.c.remove(); }
}
let RING = null;

// ================================================================ gun sprites (pause dossier, notes)
const SS = 4;
let GR = null, failed = false;
const cache = new Map();
const v3 = new THREE.Vector3();
const WEAPONS = () => ARS.WEAPONS || {};
function renderer(w, h) {
  if (failed) return null;
  if (!GR) {
    try {
      const c = document.createElement('canvas');
      GR = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      GR.setPixelRatio(1); GR.outputColorSpace = THREE.SRGBColorSpace; GR.toneMapping = THREE.NoToneMapping; GR.setClearColor(0x000000, 0);
    } catch (e) { failed = true; console.warn('gun studio: no WebGL', e); return null; }
  }
  if (GR.domElement.width !== w || GR.domElement.height !== h) GR.setSize(w, h, false);
  return GR;
}
/** pixel sprite of a gun. opts: { w, h } art-px box (default 84 × 30), yaw (3/4 turn) */
export function gunSprite(id, look = S.look, { w = 84, h = 30, yaw = 0.42 } = {}) {
  const key = `${id}|${look ? Object.values(look).join(',') : ''}|${w}x${h}|${yaw}`;
  let c = cache.get(key); if (c) return c;
  try { c = bake(id, look, w, h, yaw); } catch (e) { console.warn('gunSprite', id, e); c = null; }
  if (!c) c = fallback(id, w, h);
  cache.set(key, c); if (cache.size > 48) cache.delete(cache.keys().next().value); return c;
}
export function clearGunSprites() { cache.clear(); }
function bake(id, look, W, H, yaw) {
  const r = renderer(W * SS, H * SS); if (!r) return null;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xf2eee6, 0x2a2622, 1.7));
  const key = new THREE.DirectionalLight(0xfff4e6, 2.6); key.position.set(2, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xc8ccd0, 1.2); rim.position.set(-4, 2, -5); scene.add(rim);
  const gun = buildGun(id, look); const root = new THREE.Group(); root.add(gun); scene.add(root);
  root.rotation.set(0.16, -yaw, 0.04); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gun); if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const pad = 1.1, aspect = W / H; let hw = (size.x * pad) / 2, hh = (size.y * pad) / 2; if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 100); cam.position.set(ctr.x, ctr.y, ctr.z + 20); cam.lookAt(ctr);
  r.clear(); r.render(scene, cam);
  const c = cv(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, W, H);
  const id2 = g.getImageData(0, 0, W, H), d = id2.data, on = new Uint8Array(W * H), q = (v) => Math.round((v / 255) * 11) * (255 / 11);
  for (let k = 0; k < W * H; k++) { if (d[k * 4 + 3] > 90) { on[k] = 1; for (let j = 0; j < 3; j++) d[k * 4 + j] = q(d[k * 4 + j]); d[k * 4 + 3] = 255; } else d[k * 4 + 3] = 0; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (!on[k]) continue; const e = (X, Y) => X < 0 || Y < 0 || X >= W || Y >= H || !on[Y * W + X];
    if (e(x, y + 1) || e(x + 1, y)) { d[k * 4] *= 0.45; d[k * 4 + 1] *= 0.45; d[k * 4 + 2] *= 0.45; }
    else if (e(x, y - 1)) { d[k * 4] = Math.min(255, d[k * 4] * 1.2 + 28); d[k * 4 + 1] = Math.min(255, d[k * 4 + 1] * 1.2 + 26); d[k * 4 + 2] = Math.min(255, d[k * 4 + 2] * 1.2 + 24); }
  }
  g.putImageData(id2, 0, 0);
  const out = outline(c, C.void);
  const mz = gun.userData?.muzzle; if (mz) { mz.getWorldPosition(v3); v3.project(cam); out.muzzle = { x: Math.round((v3.x * 0.5 + 0.5) * W) + 1, y: Math.round((-v3.y * 0.5 + 0.5) * H) + 1 }; }
  else out.muzzle = { x: W, y: Math.round(H * 0.4) };
  r.renderLists.dispose();
  return out;
}
function fallback(id, W, H) {
  const w = WEAPONS()[id] || WEAPONS().ab_rifle || { color: 0x8d9396, cls: 'RIFLE' }, rp = ramp(w.color), c = cv(W, H), g = c.getContext('2d');
  const L = Math.round(W * 0.85), x0 = Math.round((W - L) / 2), y0 = Math.round(H * 0.3);
  g.fillStyle = '#2a2c30'; g.fillRect(x0, y0, L, 6); g.fillRect(x0 + 4, y0 + 6, 5, 9); g.fillRect(x0 + Math.round(L * 0.45), y0 + 6, 4, 8);
  g.fillStyle = rp.c; g.fillRect(x0 + 10, y0 + 1, Math.round(L * 0.55), 2); g.fillStyle = '#4b5056'; g.fillRect(x0, y0, L, 1);
  const out = outline(c, C.void); out.muzzle = { x: x0 + L + 1, y: y0 + 3 }; return out;
}
export const gunColor = (id) => '#' + ((WEAPONS()[id] || WEAPONS().ab_rifle)?.color ?? 0x8d9396).toString(16).padStart(6, '0');
export { digits as hudDigits, art as hudArt };
