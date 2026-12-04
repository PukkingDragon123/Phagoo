// FIELD KIT — PHAGOO's in-game HUD. Not a console: the soldier cell's own kit, meat and metal — bone plates clipped to a
// living tendon with blackened-steel clips, drawn as lit objects by relief.js (one warm key light top-left, real cast shadows).
//   VITALS (top-left, one object):
//     · CYTOPLASM BOTTLE = the digest vessel (player.vessel 0..1). A WW2-style field plasma bottle: glass body, moulded
//       graduations I / II / III (one heal each), rubber stopper with a steel crimp, leather strap. Engulfed germs drop in
//       and dissolve; while FOCUSING the level drains through the rubber IV line into the plate being grown.
//     · MEMBRANE PLATES = masks. Hardened-membrane trauma plates (SAPI cut, ivory with the lipid bilayer showing at the
//       edge) held to the webbing by stitched retention straps with brass snaps. Chip damage cracks the top plate and
//       the living tissue shows through; a lost plate bursts into shards and leaves an empty, sagging strap; focus grows a
//       new plate bottom-up from wet tissue that hardens to ivory. On the last plate the tissue underneath throbs.
//     · TALLY COUNTER = glucose. A chrome hand tally clipped under the webbing; its four drums roll on every pickup.
//   ARMORY (bottom-right, one object): the AB-47 magazine standing in an open canvas pouch (witness slot shows the brass
//     stack, the top round sits in the feed lips, the follower rises as it empties; on reload the old mag is pulled out
//     and a fresh one dropped in on reloadP), and the mutation ports: brass portholes with the ability inside whose steel
//     iris closes on use and opens as the cooldown runs; the shield port's glass cracks as the membrane shield wears.
import { Relief, col3, hash2 } from './relief.js';
import { getIconSprite, ICONS } from '../icons3d.js';
import { S, bus } from '../../game/state.js';
import { MUTATIONS } from '../../game/data.js';
import { artPx, DIG3, DIG4, fontsReady } from '../pix.js';
import audio from '../../audio/audio.js';

const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const FOCUS_COST = 1 / 3, HPM = 20, TAU = Math.PI * 2;

// ---------------------------------------------------------------- shared bits
/** bitmap micro-glyphs (pix.js DIG3 / DIG4) → mask */
export function bits(R, str, x, y, F = DIG3, gap = 1) {
  const m = new Uint8Array(R.w * R.h); let cx = Math.round(x); y = Math.round(y);
  for (const ch of String(str).toUpperCase()) { const rows = F.g[ch] || F.g[' ']; if (rows) for (let r = 0; r < F.h; r++) for (let k = 0; k < F.w; k++) if (rows[r][k] === '#') { const X = cx + k, Y = y + r; if (X >= 0 && Y >= 0 && X < R.w && Y < R.h) m[Y * R.w + X] = 1; } cx += F.w + gap; }
  return m;
}
const ICON_MAT = { col: '#ffffff', unlit: true, spec: 0 };
const iconPx = new Map();
function iconPixels(name, f) { const k = name + '|' + f; let v = iconPx.get(k); if (v) return v; const c = getIconSprite(name, f); try { v = c.getContext('2d').getImageData(0, 0, c.width, c.height); } catch { v = null; } if (v) iconPx.set(k, v); return v; }
/** stamp a pre-shaded icon sprite into the relief (clip: mask) */
export function iconInto(R, name, x, y, z, clip, f = 0) {
  if (!name || !ICONS[name]) return; const id = iconPixels(name, f); if (!id) return; const mi = R.matIndex(ICON_MAT), d = id.data;
  for (let j = 0; j < id.height; j++) for (let i = 0; i < id.width; i++) { const a = d[(j * id.width + i) * 4 + 3]; if (a < 128) continue; const X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= R.w || Y >= R.h) continue; const k = Y * R.w + X; if (clip && !clip[k]) continue; R.C[k] = 1; R.M[k] = mi; R.H[k] = z; R.G[k] = 0; const o = (j * id.width + i) * 4; R.A[k * 3] = d[o] / 255; R.A[k * 3 + 1] = d[o + 1] / 255; R.A[k * 3 + 2] = d[o + 2] / 255; }
}
/** a ring mask */
const ring = (R, cx, cy, r0, r1) => R.sub(R.ellipse(cx, cy, r1), R.ellipse(cx, cy, r0));
/** a jagged crack path from a seed: returns a mask */
function crackMask(R, x, y, w, h, k, seed) {
  return R.draw((g) => {
    g.lineWidth = 1; g.lineCap = 'square'; const n = 1 + Math.round(k * 3);
    for (let c = 0; c < n; c++) {
      let px = x + 3 + hash2(c, 1, seed) * (w - 6), py = y + (c % 2 ? h * 0.25 : 1); const L = 4 + k * h * 0.9; g.beginPath(); g.moveTo(px, py);
      for (let s = 0; s < L; s += 2.2) { px += (hash2(c, s * 7, seed) - 0.5) * 4.2; py += 2; px = Math.max(x + 1, Math.min(x + w - 2, px)); g.lineTo(Math.round(px) + 0.5, Math.round(py) + 0.5); if (s > 5 && hash2(c, s, seed + 3) < 0.25 * k) { g.moveTo(Math.round(px) + 0.5, Math.round(py) + 0.5); g.lineTo(Math.round(px + (hash2(c, s, seed + 5) < 0.5 ? -4 : 4)) + 0.5, Math.round(py + 3) + 0.5); g.moveTo(Math.round(px) + 0.5, Math.round(py) + 0.5); } }
      g.stroke();
    }
  });
}
const lerpC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const IVORY_T = col3('#e6dcc6'), IVORY_B = col3('#c4b294'), TISSUE = col3('#b8383c'), TISSUE_D = col3('#7a1a22');
const CYTO_T = col3('#e8606a'), CYTO_B = col3('#9a1e30');

// ---------------------------------------------------------------- canvas host
class Host {
  constructor(parent, cls) { this.cv = document.createElement('canvas'); this.cv.className = cls; parent.appendChild(this.cv); this.px = 2; }
  size(w, h) { if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; this.restyle(); } }
  restyle() { this.cv.style.width = this.cv.width * this.px + 'px'; this.cv.style.height = this.cv.height * this.px + 'px'; }
  layout(px) { this.px = px; this.restyle(); }
}

// ================================================================ VITALS
const PL_W = 16, PL_H = 25, PL_STEP = 20, BOT_W = 32, STRAP_Y = 17, PL_Y = 1, POCK_Y = 19, TAL_Y = 45;
export class Vitals {
  constructor(hud, parent) {
    this.hud = hud; this.el = document.createElement('div'); this.el.className = 'fk-vitals'; parent.appendChild(this.el);
    this.host = new Host(this.el, 'fk-cv'); this.fx = new Host(this.el, 'fk-fx'); this.fxg = this.fx.cv.getContext('2d');
    this.plus = document.createElement('b'); this.plus.className = 'fk-plus'; this.el.appendChild(this.plus);
    this.t = 0; this.sig = ''; this.drawT = 0; this.shards = []; this.bubbles = []; this.bits = []; this.slosh = 0; this.sloshV = 0; this.lastMasks = null; this.gainT = {}; this.lostT = {};
    this.glu = S.glucose | 0; this.gluShown = this.glu; this.roll = 0; this.tube = 0; this.beat = 0; this.shakeT = 0;
    this.unsub = [
      bus.on('mask:lost', () => { this.shakeT = 0.35; this.sloshV += 8; }),
      bus.on('digested', (d) => { const c = d?.def?.color; this.bits.push({ x: 9 + Math.random() * 12, y: 20, vy: 0, r: 2.8, life: 1, col: typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : '#8fd14f' }); this.sloshV += 5; }),
      bus.on('glucose', (v) => { if (v > 0) { this.plusN = (this.plusT > 0 ? this.plusN : 0) + v; this.plusT = 1.6; } }),
      bus.on('focus:start', () => { this.sloshV += 3; }),
      bus.on('bench', () => { this.sloshV += 6; }),
    ];
    fontsReady.then(() => { this.sig = ''; });
    this._dn = (e) => this.onDown(e); this.host.cv.addEventListener('pointerdown', this._dn);
  }
  onDown(e) { const g = this.hud.game; if (e.button !== 0 || g.paused || g.cutscene || g.loadoutOpen || g.ui?.open) return; e.preventDefault(); e.stopPropagation(); sfx('ui_click'); bus.emit('loadout:open'); }
  layout(px) { this.px = px; this.host.layout(px); this.fx.layout(px); }
  get W() { return BOT_W + 6 + this.n * PL_STEP + 12; }
  update(dt, P) {
    if (!P) return; this.t += dt; this.drawT -= dt;
    const n = (this.n = Math.max(1, P.maxMasks ?? 5)), masks = clamp(P.masks ?? 0, 0, n), chip = clamp((P.chip || 0) / HPM), v = clamp(P.vessel ?? 0), focusing = !!P.focusing, fp = clamp(P.focusP || 0);
    // mask events → plate animations
    if (this.lastMasks != null && masks !== this.lastMasks) {
      if (masks < this.lastMasks) for (let k = masks; k < this.lastMasks; k++) { this.lostT[k] = 0; this.burst(k); }
      else for (let k = this.lastMasks; k < masks; k++) this.gainT[k] = 0;
    }
    this.lastMasks = masks;
    for (const k in this.gainT) { this.gainT[k] += dt; if (this.gainT[k] > 0.5) delete this.gainT[k]; }
    for (const k in this.lostT) { this.lostT[k] += dt; if (this.lostT[k] > 0.6) delete this.lostT[k]; }
    // fluid: slosh spring, bubbles while focusing / filling, dissolving germ bits
    this.sloshV += (-this.slosh * 60 - this.sloshV * 5) * dt; this.slosh += this.sloshV * dt;
    const vs = (this.vShown ??= v); this.vShown = vs + (v - vs) * Math.min(1, dt * 6); if (Math.abs(v - vs) > 0.004 && v > vs) this.sloshV += dt * 20;
    if ((focusing || (v > vs + 0.002)) && Math.random() < dt * (focusing ? 22 : 8)) this.bubbles.push({ x: 8 + Math.random() * 16, y: 52, vy: -(8 + Math.random() * 10), r: Math.random() < 0.3 ? 1.5 : 1 });
    for (const b of this.bubbles) { b.y += b.vy * dt; b.x += Math.sin(this.t * 6 + b.y) * dt * 3; }
    for (const b of this.bits) { b.vy += 30 * dt; b.y = Math.min(b.y + b.vy * dt, 50); b.life -= dt * 0.55; b.r = Math.max(0, 2.8 * b.life); }
    this.bits = this.bits.filter((b) => b.life > 0); const lv = this.levelY(this.vShown); this.bubbles = this.bubbles.filter((b) => b.y > lv + 1);
    // IV line pulse while focusing
    this.tube = focusing ? (this.tube + dt * 1.8) % 1 : 0;
    // last plate: the tissue under it beats
    const low = masks === 1 && !P.dead, bp = (this.t * 1.6) % 1; this.beat = low ? Math.pow(1 - bp, 4) + Math.pow(Math.max(0, 1 - Math.abs(bp - 0.22) * 6), 3) * 0.6 : 0;
    // glucose drums roll toward the real value
    const G = S.glucose | 0; if (G !== this.glu) { this.glu = G; } if (this.gluShown !== this.glu) { this.roll += dt * 9; if (this.roll >= 1) { this.roll = 0; this.gluShown += Math.sign(this.glu - this.gluShown) * Math.max(1, Math.floor(Math.abs(this.glu - this.gluShown) / 6)); sfx('ui_tick', { vol: 0.12 }); } } else this.roll = 0;
    this.plusT = Math.max(0, (this.plusT || 0) - dt); this.shakeT = Math.max(0, this.shakeT - dt);
    // redraw only when something visible changed (≤ 24 fps)
    const sig = [n, masks, Math.round(chip * 8), Math.round(this.vShown * 60), Math.round(this.slosh * 6), focusing ? Math.round(fp * 24) : -1, Math.round(this.tube * 12), this.bubbles.length && Math.round(this.t * 16), this.bits.length && Math.round(this.t * 16), Math.round(this.beat * 6), this.gluShown, Math.round(this.roll * 8), Object.keys(this.gainT).map((k) => k + ':' + Math.round(this.gainT[k] * 20)).join(), Object.keys(this.lostT).join(), P.dead ? 1 : 0].join('|');
    if (sig !== this.sig && this.drawT <= 0) { this.sig = sig; this.drawT = 1 / 24; this.draw({ n, masks, chip, focusing, fp, dead: !!P.dead }); }
    this.drawFx(dt);
    const sh = this.shakeT > 0 ? Math.round((Math.random() - 0.5) * 2) * this.px : 0; this.el.style.transform = sh ? `translate(${sh}px,${Math.round(Math.random() - 0.5) * this.px}px)` : '';
    if (this.plusT > 0) { const txt = '+' + this.plusN; if (this.plus.textContent !== txt) this.plus.textContent = txt; this.plus.classList.add('on'); this.plus.style.opacity = Math.min(1, this.plusT * 2).toFixed(2); this.plus.style.transform = `translate(${(BOT_W + 52) * this.px}px, ${Math.round((TAL_Y + 1 - (1.6 - this.plusT) * 6)) * this.px}px)`; } else this.plus.classList.remove('on');
  }
  levelY(v) { return Math.round(53 - v * 30); } // bottle liquid surface row (art px): empty 53 → full 23
  draw(s) {
    const W = this.W, H = 64, R = new Relief(W, H, { seed: 7 }); this.host.size(W, H);
    const X0 = BOT_W + 5; // first plate slot
    // ---- webbing: olive cotton strap, stitched edges, bar-tacks between pockets, a ladder-lock buckle and its tail
    const strap = R.rect(BOT_W - 8, STRAP_Y, W - (BOT_W - 8) - 7, 11, { r: 2 }); R.solid(strap, { h: 2.4, bevel: 2, mat: 'sinew', profile: 'pillow' });
    R.grime(strap, { k: 0.3, seed: 3, col: '#5a1a1a' });
    const bk = W - 9, buckle = R.rect(bk, STRAP_Y - 2, 6, 15, { r: 1 }); R.solid(buckle, { z: 1.5, h: 2.2, mat: 'black', bevel: 1 }); R.chips(buckle, { seed: 4, primer: '#6a6e70', metal: '#c8ccce', amt: 1.2 }); R.deboss(R.rect(bk + 1, STRAP_Y, 4, 3), 1.5, { col: '#141414', a: 0.8 }); R.deboss(R.rect(bk + 1, STRAP_Y + 7, 4, 3), 1.5, { col: '#141414', a: 0.8 });
    R.solid(R.rect(bk + 6, STRAP_Y + 1, 3, 9), { z: 0.5, h: 1.5, mat: 'sinew', bevel: 1 });
    // ---- plates in their pockets
    for (let k = 0; k < s.n; k++) {
      const x = X0 + k * PL_STEP, full = k < s.masks, growing = !full && k === s.masks && s.focusing, gT = this.gainT[k];
      const dy = gT != null ? Math.round(-8 * Math.pow(1 - clamp(gT / 0.25), 2)) + (gT > 0.25 && gT < 0.4 ? 1 : 0) : 0;
      // the bed under each plate: raw wet flesh on the tendon (you only see it when the plate is gone)
      const lt0 = this.lostT[k], pb = R.rect(x + 1, PL_Y + 6, PL_W - 2, POCK_Y - PL_Y - 4, { r: 3 }); R.solid(pb, { z: 1.6, h: 1.6, bevel: 2, mat: 'flesh', profile: 'pillow', seed: 80 + k });
      const pm = R.rect(x, PL_Y + dy, PL_W, PL_H, { chamTL: 5, chamTR: 5, chamBL: 1, chamBR: 1 });
      if (full || growing) {
        const fillY = growing ? PL_Y + PL_H - Math.round(s.fp * (PL_H - 6)) - 6 : -99, m = growing ? R.and(pm, R.rect(x, fillY, PL_W, PL_H)) : pm, top = k === s.masks - 1;
        R.solid(m, { z: 3.4, h: 2.6, bevel: 2.4, mat: growing ? 'flesh' : 'bone', profile: 'lin', seed: 20 + k, col: (X, Y) => { const t = (Y - PL_Y - dy) / PL_H; return growing ? lerpC(col3('#d87070'), TISSUE_D, t * 0.7) : lerpC(IVORY_T, IVORY_B, t); } });
        if (!growing) {
          const D = R.dist(pm), cart = col3('#c6a86c'); for (let i = 0; i < pm.length; i++) if (pm[i] && D[i] < 2.2) { const t = 0.55 - D[i] * 0.2; R.A[i * 3] += (cart[0] - R.A[i * 3]) * t; R.A[i * 3 + 1] += (cart[1] - R.A[i * 3 + 1]) * t; R.A[i * 3 + 2] += (cart[2] - R.A[i * 3 + 2]) * t; } // yellowed cartilage rim
          for (let p = 0; p < 6; p++) { const px_ = x + 3 + Math.floor(hash2(k, p, 9) * 10), py_ = PL_Y + dy + 4 + Math.floor(hash2(k, p, 11) * 13); const i = py_ * W + px_; if (pm[i]) { R.A[i * 3] *= 0.9; R.A[i * 3 + 1] *= 0.85; R.A[i * 3 + 2] *= 0.83; R.H[i] -= 0.3; } } // pores
          R.paint(R.and(pm, bits(R, String(k + 1), x + PL_W / 2 - 2, PL_Y + dy + 6, DIG4)), '#7a1018', { a: 0.9, wear: 0.12, seed: 70 + k }); // stencilled plate number
          R.deboss(R.and(pm, R.rect(x + 3, PL_Y + dy + 15, PL_W - 6, 1)), 0.6, { col: '#8a7048', a: 0.5 }); // growth seam
          if (top && s.chip > 0.02) { const cm = R.and(crackMask(R, x, PL_Y + dy, PL_W, PL_H - 8, s.chip, 31 + k), pm); R.deboss(cm, 1.3, { col: '#5a0e14', a: 0.95 }); R.emit(cm, '#7a1018', 0.25 + this.beat * 0.4); }
          if (this.beat > 0.01 && top) R.paint(pm, '#c8484a', { a: this.beat * 0.24 });
        } else R.paint(R.and(m, R.rect(x, fillY, PL_W, 1)), '#f0a8a0', { a: 0.7 });
      } else { if (lt0 != null && lt0 < 0.12) R.paint(pb, '#f0e0c8', { a: 0.6 }); if (this.beat > 0.01) R.emit(pb, '#d02030', this.beat * 0.14); }
      // holder: a bent blackened-steel clip riveted through the tendon, worn bright on its edges; it springs up when empty
      const sag = full || growing ? 0 : -1, lt = this.lostT[k];
      const pf = R.rect(x - 2, POCK_Y + sag, PL_W + 4, 11, { cham: 2 });
      R.solid(pf, { z: 6.4, h: 2.2, bevel: 1.5, mat: 'black', seed: 40 + k }); R.chips(pf, { seed: 40 + k, primer: '#5e6466', metal: '#c4c8ca', amt: 1.3 }); R.rust(pf, { seed: 40 + k, k: 0.6 });
      R.paint(R.and(pf, R.rect(x - 2, POCK_Y + sag + 8, PL_W + 4, 1)), '#e8ac1c', { a: 0.85, wear: 0.25, seed: 9 + k }); // hazard edge mark
      R.rivet(x + 1, POCK_Y + sag + 4.5, 1.4, { mat: 'brass', z: 8.6 }); R.rivet(x + PL_W - 1, POCK_Y + sag + 4.5, 1.4, { mat: 'brass', z: 8.6 });
      if (lt != null && lt < 0.12) R.paint(pf, '#f0e0c8', { a: 0.5 });
    }
    // ---- cytoplasm bottle (vessel)
    this.drawBottle(R, s);
    // ---- glucose tally counter, clipped under the webbing
    this.drawTally(R, X0 + 4, TAL_Y);
    R.render({ rim: true, drop: [2, 2], into: this.host.cv });
  }
  drawBottle(R, s) {
    const bx = 2, vS = this.vShown, lv = this.levelY(vS), cx = bx + 14;
    // IV line: a rubber tube from the stopper arcing over to the first pocket (pink pulses travel along it while focusing)
    const tube = R.draw((g) => { g.lineWidth = 2; g.beginPath(); g.moveTo(cx + 3, 4); g.bezierCurveTo(cx + 12, -2, BOT_W + 4, 0, BOT_W + 6, STRAP_Y - 2); g.stroke(); });
    R.solid(tube, { z: 3, h: 1.6, mat: 'vein', bevel: 1 });
    if (s.focusing) { const pos = this.tube; R.paint(tube, (x) => { const u = (x - cx) / (BOT_W + 6 - cx); return Math.abs(((u - pos + 1) % 1) - 0.5) < 0.18 ? '#d84858' : null; }, { a: 0.95 }); }
    const body = R.rect(bx, 20, 28, 37, { r: 6 }), sh = R.poly([[bx + 1, 26], [bx + 8, 13], [bx + 20, 13], [bx + 27, 26]]), neck = R.rect(bx + 9, 8, 10, 7), glass = R.or(R.or(body, sh), neck);
    // behind the glass: the webbing and the far wall of the bottle, dim and greenish
    R.solid(glass, { h: 0.4, mat: 'glassIn', profile: 'flat', col: (x, y) => { const t = Math.abs(x - cx) / 14; return [0.22 - 0.08 * t, 0.15 - 0.06 * t, 0.13 - 0.05 * t]; } });
    // the cytoplasm: deep red-pink, lighter and glowing near the surface, granules suspended, a tilted sloshing surface
    const tilt = this.slosh * 0.5;
    const liq = R.and(glass, R.draw((g) => { g.beginPath(); g.moveTo(bx - 2, lv + tilt * 8); g.lineTo(bx + 30, lv - tilt * 8); g.lineTo(bx + 30, 64); g.lineTo(bx - 2, 64); g.closePath(); g.fill(); }));
    if (vS > 0.004) {
      R.solid(liq, { z: 0.6, h: 6, profile: 'cylY', mat: 'liquid', col: (x, y) => { const t = clamp((y - lv) / 28); const c = lerpC(CYTO_T, CYTO_B, t); const g = hash2(x, y + Math.floor(this.t * 2), 5) < 0.05 ? 0.1 : 0; return [c[0] + g, c[1] + g * 0.6, c[2] + g * 0.6]; } });
      R.emit(liq, '#801828', 0.14);
      const sl = R.and(liq, R.draw((g) => { g.beginPath(); g.moveTo(bx - 2, lv + tilt * 8); g.lineTo(bx + 30, lv - tilt * 8); g.lineTo(bx + 30, lv - tilt * 8 + 1.2); g.lineTo(bx - 2, lv + tilt * 8 + 1.2); g.fill(); }));
      R.paint(sl, '#ffb4b0', { a: 0.85 }); R.emit(sl, '#ff8080', 0.12);
      for (const b of this.bubbles) { const m = R.and(liq, ring(R, b.x + bx, b.y, b.r - 0.9, b.r + 0.4)); R.paint(m, '#ffc8c8', { a: 0.8 }); }
      for (const b of this.bits) if (b.r > 0.6) { const m = R.and(liq, R.ellipse(b.x + bx, b.y, b.r, b.r * 0.8)); R.paint(m, b.col, { a: 0.8 * b.life }); }
    }
    // moulded graduations on the glass: one tick per heal
    for (let k = 1; k <= 3; k++) { const y = this.levelY(k / 3); R.paint(R.and(glass, R.rect(bx + 3, y, 6, 1)), '#efe8d4', { a: 0.7 }); R.paint(R.and(glass, R.rect(bx + 3, y + 1, 6, 1)), '#1a1a14', { a: 0.25 }); }
    R.glass(glass, { h: 9, profile: 'cylY', k: 1 });
    // rubber stopper + steel crimp + leather strap with a brass buckle
    R.solid(R.rect(bx + 8, 1, 12, 8, { r: 1 }), { z: 1, h: 3.5, profile: 'cylY', mat: 'black' }); for (let xx = bx + 9; xx < bx + 20; xx += 2) R.deboss(R.rect(xx, 2, 1, 5), 0.5, { col: '#0c0c0c', a: 0.5 });
    R.solid(R.rect(bx + 7, 7, 14, 3, { r: 1 }), { z: 1.5, h: 3.5, profile: 'cylY', mat: 'brass' });
    const lb = R.rect(bx - 1, 40, 30, 6, { r: 2 }); R.solid(lb, { z: 5, h: 1.8, bevel: 1.5, mat: 'sinew', profile: 'pillow', seed: 12 });
    const bb = R.rect(bx + 19, 39, 6, 8, { r: 1 }); R.solid(bb, { z: 6.4, h: 1.4, bevel: 1, mat: 'brass' }); R.deboss(R.rect(bx + 21, 41, 2, 4), 1, { col: '#3a2a10', a: 0.6 });
  }
  drawTally(R, x, y) {
    // chrome hand tally: ring to the webbing, stamped GLU, four drums in a window, a thumb plunger
    const W = 40, H = 15;
    R.solid(ring(R, x + 4, y - 2, 1.4, 3.2), { z: 4, h: 1.4, profile: 'dome', mat: 'brass' });
    const body = R.rect(x, y, W, H, { r: 5 }); R.solid(body, { z: 2, h: 3, bevel: 3, mat: 'gunmetal', profile: 'pillow' }); R.chips(body, { seed: 6, primer: '#5e6466', metal: '#c8ccce', amt: 0.8 }); R.scratches(body, 5, { seed: 4, col: '#9aa0a4' });
    R.solid(R.rect(x + W - 8, y - 3, 5, 4, { r: 1 }), { z: 3, h: 2.5, profile: 'cylY', mat: 'brass' });
    R.paint(bits(R, 'GLU', x + 3, y + 5, DIG3, 1), '#e8ac1c', { a: 0.9, wear: 0.15 });
    const wx = x + 17, wy = y + 3, win = R.rect(wx - 1, wy - 1, 4 * 5 + 1, 10); R.deboss(win, 1.6, { col: '#0c0c0c', a: 0.95 });
    const val = String(Math.max(0, Math.min(9999, this.gluShown))).padStart(4, '0'), nxt = String(Math.max(0, Math.min(9999, this.gluShown + Math.sign(this.glu - this.gluShown) * Math.max(1, Math.floor(Math.abs(this.glu - this.gluShown) / 6))))).padStart(4, '0');
    for (let d = 0; d < 4; d++) {
      const dx = wx + d * 5, drum = R.rect(dx, wy, 4, 8); R.solid(drum, { z: R.at(dx, wy), h: 1.1, profile: 'cylX', mat: 'rubber', col: '#1c1c1a' });
      const rolling = val[d] !== nxt[d] && this.roll > 0, off = rolling ? Math.round(this.roll * 8) : 0;
      R.paint(R.and(drum, bits(R, val[d], dx, wy + 1 - off, DIG4)), '#ece6d4'); if (rolling) R.paint(R.and(drum, bits(R, nxt[d], dx, wy + 9 - off, DIG4)), '#ece6d4');
    }
    R.glass(win, { h: 1.2, profile: 'cylX', k: 0.5 });
  }
  burst(k) {
    // shards of the lost plate fly off (drawn on the fx overlay)
    const x = BOT_W + 5 + k * PL_STEP + PL_W / 2, y = PL_Y + PL_H / 3; sfx('glass_break', { vol: 0.25, pitch: 1.4 });
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.4; this.shards.push({ x: x + (Math.random() - 0.5) * 8, y: y + (Math.random() - 0.5) * 10, vx: Math.cos(a) * (20 + Math.random() * 30), vy: Math.sin(a) * (20 + Math.random() * 30), w: 2 + Math.floor(Math.random() * 3), h: 2 + Math.floor(Math.random() * 4), t: 0, red: i > 4 }); }
  }
  drawFx(dt) {
    const W = this.W + 20, H = 90; this.fx.size(W, H); const g = this.fxg; if (!this.shards.length && !this._fxDirty) return; g.clearRect(0, 0, W, H); this._fxDirty = this.shards.length > 0;
    for (const s of this.shards) { s.t += dt; s.vy += 140 * dt; s.x += s.vx * dt; s.y += s.vy * dt; const X = Math.round(s.x), Y = Math.round(s.y); g.fillStyle = '#16110d'; g.fillRect(X - 1, Y - 1, s.w + 2, s.h + 2); g.fillStyle = s.red ? '#a8303a' : '#ddd0b8'; g.fillRect(X, Y, s.w, s.h); g.fillStyle = s.red ? '#d86060' : '#f4ecdc'; g.fillRect(X, Y, s.w, 1); }
    this.shards = this.shards.filter((s) => s.t < 0.8 && s.y < H);
  }
  dispose() { this.unsub.forEach((f) => f()); this.host.cv.removeEventListener('pointerdown', this._dn); this.el.remove(); }
}

// ================================================================ ARMORY
const PORT = 28, MAG_W = 28;
export class Armory {
  constructor(hud, parent) {
    this.hud = hud; this.el = document.createElement('div'); this.el.className = 'fk-armory'; parent.appendChild(this.el);
    this.host = new Host(this.el, 'fk-cv');
    this.t = 0; this.sig = ''; this.drawT = 0; this.kick = 0; this.flash = {}; this.wasCd = {}; this.seat = 0;
    this.unsub = [bus.on('gun:fire', () => { this.kick = 1; }), bus.on('gun:reloaded', () => { this.seat = 0.2; })];
    fontsReady.then(() => { this.sig = ''; });
  }
  layout(px) { this.px = px; this.host.layout(px); }
  read(P) {
    const act = S.equipped?.active || [], ports = [];
    for (let i = 0; i < 3; i++) { const id = act[i], def = id && MUTATIONS[id]; if (!def) continue; ports.push({ key: ['Q', '2', '3'][i], icon: def.icon || id, cd: P.cds?.[id] || 0, max: def.cd || 1, on: id === 'bulk_up' ? P.bulkT > 0 : id === 'corkscrew_drill' ? P.drillT > 0 : id === 'toxic_cyclone' ? P.cycloneT > 0 : false, id }); }
    const sh = P.shield || {}, smax = P.st?.shieldMax || 1; ports.push({ key: 'F', icon: 'shield', shield: true, val: clamp((sh.val ?? smax) / smax), broken: !!sh.broken, on: !!sh.up, id: 'shield' });
    return ports;
  }
  update(dt, P) {
    if (!P) return; this.t += dt; this.drawT -= dt; const G = P.gun, armed = G ? G.armed !== false : false;
    const ports = this.read(P);
    for (const p of ports) { const c = p.cd > 0.05; if (this.wasCd[p.id] && !c) { this.flash[p.id] = 1; sfx('ui_tick', { vol: 0.3, pitch: 1.4 }); } this.wasCd[p.id] = c; if (this.flash[p.id]) this.flash[p.id] = Math.max(0, this.flash[p.id] - dt * 3); }
    this.kick = Math.max(0, this.kick - dt * 10); this.seat = Math.max(0, this.seat - dt);
    const mag = armed ? clamp(Math.round(G.mag ?? 0), 0, 99) : 0, magMax = G?.magMax ?? 14, rel = !!G?.reloading, rp = clamp(G?.reloadP ?? 0);
    this.el.classList.toggle('noarms', !armed);
    const sig = [ports.map((p) => `${p.icon}|${Math.ceil((p.cd || 0) * 10)}|${p.on ? 1 : 0}|${p.shield ? Math.round(p.val * 12) + (p.broken ? 'b' + (Math.floor(this.t * 4) & 1) : '') : ''}|${Math.round((this.flash[p.id] || 0) * 5)}`).join(','), mag, magMax, rel ? Math.round(rp * 30) : -1, Math.round(this.kick * 3), Math.round(this.seat * 10), armed].join('|');
    if (sig !== this.sig && this.drawT <= 0) { this.sig = sig; this.drawT = 1 / 30; this.draw(ports, { mag, magMax, rel, rp, armed }); }
  }
  draw(ports, g) {
    const np = ports.length, W = np * PORT + 8 + MAG_W, H = 92, R = new Relief(W, H, { seed: 19 }); this.host.size(W, H);
    // ---- the bracket: an olive steel strap bolted along the bottom, carrying the portholes and the magazine clip
    const by = H - 24, br = R.rect(2, by, W - 5, 16, { cham: 2 }); R.solid(br, { h: 2.4, bevel: 1.5, mat: 'black' }); R.chips(br, { seed: 5, amt: 1.2, primer: '#5e6466', metal: '#c4c8ca' }); R.rust(br, { seed: 5, k: 0.8 }); R.scratches(br, 7, { seed: 2, col: '#8a9094' }); R.grime(br, { k: 0.3, bottom: true, y0: by + 6, span: 10 });
    R.paint(R.and(br, R.draw((gg) => { for (let xx = -20; xx < W; xx += 6) { gg.beginPath(); gg.moveTo(xx, by + 16); gg.lineTo(xx + 3, by + 16); gg.lineTo(xx + 7, by + 12); gg.lineTo(xx + 4, by + 12); gg.fill(); } })), (xx, yy) => (yy >= by + 13 ? '#e8ac1c' : null), { a: 0.9, wear: 0.2, seed: 3 }); // hazard chevrons along the bottom lip
    for (let k = 0; k <= np; k++) R.screw(4 + k * PORT, by + 12, 1.3, { mat: 'steel', z: 2.4 });
    R.paint(bits(R, 'AB47', W - MAG_W + 6, by + 6, DIG3), '#e8ac1c', { a: 0.92, wear: 0.12, seed: 4 });
    ports.forEach((p, i) => this.port(R, 4 + i * PORT + PORT / 2, by - 2, p));
    this.magazine(R, W - MAG_W + 5, by, g);
    R.render({ rim: true, drop: [2, 2], into: this.host.cv });
  }
  port(R, cx, cy, p) {
    const ro = 12.5, ri = 9.5, glassM = R.ellipse(cx, cy, ri);
    // behind the glass: dark housing + the ability sprite (pre-shaded pixel art)
    R.solid(glassM, { z: 2, h: 0.5, profile: 'flat', mat: 'glassIn', col: '#191c1a' });
    iconInto(R, p.icon, Math.round(cx - 10), Math.round(cy - 10), 2.6, glassM, 0);
    if (p.on) R.emit(glassM, '#f0a030', 0.14);
    // iris: steel blades close toward the centre on use and open as the cooldown runs out
    const k = p.cd > 0.02 ? clamp(p.cd / (p.max || 1)) : 0;
    if (k > 0) {
      const rOpen = ri * (1 - k), blades = R.sub(glassM, R.ellipse(cx, cy, Math.max(0.01, rOpen)));
      R.solid(blades, { z: 3.2, h: 0.8, profile: 'lin', bevel: 2, mat: 'gunmetal' });
      const rot = k * 1.6; R.deboss(R.and(blades, R.draw((gg) => { gg.lineWidth = 1; for (let b = 0; b < 6; b++) { const a = rot + (b / 6) * TAU; gg.beginPath(); gg.moveTo(cx + Math.cos(a) * rOpen, cy + Math.sin(a) * rOpen); gg.lineTo(cx + Math.cos(a + 0.9) * ri, cy + Math.sin(a + 0.9) * ri); gg.stroke(); } })), 0.6, { col: '#101214', a: 0.7 });
    }
    // shield port: the glass cracks as the membrane shield wears; broken = shattered, a red-oxide warning wash
    if (p.shield && (p.val < 0.98 || p.broken)) { const cm = R.and(crackMask(R, cx - ri, cy - ri, ri * 2, ri * 2, p.broken ? 1 : 1 - p.val, 77), glassM); R.paint(cm, '#e8eef0', { a: 0.85 }); if (p.broken) R.paint(glassM, '#a83a28', { a: 0.3 + (Math.floor(this.t * 4) & 1) * 0.18 }); }
    R.glass(glassM, { h: 3, profile: 'dome', k: 0.85 });
    if (this.flash[p.id] > 0) R.emit(glassM, '#fff0c0', this.flash[p.id] * 0.5);
    // brass bezel with four screws, the key stamped on a tab below
    const bez = ring(R, cx, cy, ri - 0.2, ro); R.solid(bez, { z: 3, h: 2.6, bevel: 1.6, mat: 'brass', profile: 'round' }); R.scratches(bez, 4, { seed: cx });
    for (let s = 0; s < 4; s++) { const a = Math.PI / 4 + s * Math.PI / 2; R.screw(cx + Math.cos(a) * (ro - 1.6), cy + Math.sin(a) * (ro - 1.6), 1.2, { mat: 'steel', z: 4.6 }); }
    const tab = R.rect(cx - 4, cy + ro - 1, 9, 8, { r: 1 }); R.solid(tab, { z: 2.6, h: 1.6, bevel: 1, mat: p.on ? 'yellow' : 'brassHi' });
    R.deboss(bits(R, p.key, cx - 1, cy + ro + 1), 0.8, { col: '#24180a', a: 0.85 });
  }
  magazine(R, x0, by, g) {
    // magazine position: seated on the bracket clip, pulled up and out (first 40% of the reload) or dropped back in
    let my = by - 62, mx = x0, tilt = 0;
    if (g.rel) { if (g.rp < 0.4) { const u = g.rp / 0.4; my -= Math.round(u * u * 70); mx += Math.round(u * 8); } else { const u = (g.rp - 0.4) / 0.6; my -= Math.round((1 - u) * (1 - u) * 64); } }
    my += this.kick > 0.5 ? 1 : 0; if (this.seat > 0.1) my += 1;
    const rounds = g.rel ? (g.rp >= 0.4 ? g.magMax : g.mag) : g.mag;
    if (my > -60) this.mag(R, mx, my, rounds, g.magMax, g.armed, g.rel);
  }
  mag(R, x, y, rounds, max, armed, rel) {
    // AB-47 magazine: smoked translucent polymer so the brass stack shows; gunmetal floorplate with a two-drum counter
    const body = R.poly([[x + 1, y + 4], [x + 15, y + 4], [x + 16, y + 16], [x + 18, y + 51], [x + 1, y + 51], [x, y + 18]]);
    R.solid(body, { z: 2, h: 0.5, profile: 'flat', mat: 'glassIn', col: '#2e1c10' });
    // the double stack, top down: brass cases with pink Y-antibody tips; then the orange follower and the spring
    const top = y + 6, bot = y + 49, sp = Math.min(3, (bot - top - 4) / Math.max(1, max)), n = armed ? Math.min(rounds, max) : 0;
    for (let k = 0; k < n; k++) {
      const yy = Math.round(top + k * sp), off = Math.round(Math.max(0, yy - (y + 16)) * 0.06) + (k & 1);
      R.solid(R.and(body, R.rect(x + 2 + off, yy, 10, 2)), { z: 2.6, h: 1.2, profile: 'cylX', mat: 'brassHi' });
      R.solid(R.and(body, R.rect(x + 12 + off, yy, 3, 2)), { z: 2.6, h: 1.2, profile: 'cylX', mat: 'tissue', col: '#d85868' });
    }
    const fy = Math.round(top + n * sp) + 1;
    if (fy < bot - 2) { R.solid(R.and(body, R.rect(x, fy, 19, 2)), { z: 2.6, h: 1, mat: 'orange', profile: 'flat' }); for (let yy = fy + 3; yy < bot; yy += 3) R.paint(R.and(body, R.line(x + 3, yy, x + 15, yy + 2, 1)), '#7a7e80', { a: 0.85 }); }
    R.glass(body, { h: 4, profile: 'cylY', k: 0.8, tint: '#8a5a30' });
    // feed lips and ribs
    R.solid(R.rect(x + 1, y + 3, 14, 3, { r: 1 }), { z: 2.4, h: 2, bevel: 1, mat: 'black' });
    // floorplate with the round counter
    const fp = R.rect(x - 1, y + 50, 21, 13, { r: 1 }); R.solid(fp, { z: 2.2, h: 3, bevel: 1.5, mat: 'black' }); R.chips(fp, { seed: 12, amt: 1, primer: '#5e6466', metal: '#c4c8ca' });
    const wx = x + 5, wy = y + 52; R.deboss(R.rect(wx - 1, wy - 1, 11, 10), 1.6, { col: '#0c0c0c', a: 0.95 });
    const str = armed ? (rel ? '--' : String(Math.min(99, rounds)).padStart(2, '0')) : '--', low = armed && !rel && rounds <= Math.max(1, Math.ceil(max * 0.25));
    for (let d = 0; d < 2; d++) { const drum = R.rect(wx + d * 5, wy, 4, 8); R.solid(drum, { z: R.at(wx + d * 5, wy), h: 1.1, profile: 'cylX', mat: 'rubber', col: '#1c1c1a' }); R.paint(R.and(drum, bits(R, str[d], wx + d * 5, wy + 1, DIG4)), low ? '#f06a40' : '#ece6d4'); }
    R.glass(R.rect(wx - 1, wy - 1, 11, 10), { h: 1, profile: 'cylX', k: 0.4 });
  }
  dispose() { this.unsub.forEach((f) => f()); this.el.remove(); }
}
