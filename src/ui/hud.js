// BIO-OPS in-game HUD. Minimal + loud where it matters:
//  · weapon panel (bottom-right): baked pixel gun, live magazine (every round a sprite that ejects on 'gun:fire'), big count,
//    reserve / ∞, reload stripes, low-ammo + dry-fire feedback, secondary mini-card, swap animation
//  · dynamic pixel crosshair (replaces the cursor in play): bloom spread, hit / kill markers, reload ring, LOADOUT bracket
//  · vitals (bottom-left): nucleus level badge, membrane HP bar with segment ticks, shield bar, glucose / mats, 3 ability slots
//  · overlays: area cut-ins, boss plate, cut-ins, center cards, toasts, prompts, radio, transitions — all pixel crisp
// Out of combat the non-essential HUD fades away.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, ICONS } from './icons3d.js';
import { gunSprite } from './hud3d.js';
import { C, cv, sprite, outline, ramp, shade, hex, t3dVars, roundSprite, artPx, SPRITES } from './pix.js';
import { Face } from '../gfx/face.js';
import { S, bus, slots, expFor } from '../game/state.js';
import { WEAPONS, weaponDef, ammoOf, loadoutIds } from '../game/arsenal.js';
import { MUTATIONS, ENEMIES, TROPHIES } from '../game/data.js';
import { ROOMS } from '../world/rooms.js';
import { clamp, damp, rand, ease, TAU } from '../core/math.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const KEYRX = /\b(WASD|SHIFT|SPACE|TAB|ESC|LEFT CLICK|RIGHT CLICK|LMB|RMB|MASH E|E|R|F|X|L|Q|M)\b/g;
export function keyify(t) { return String(t).replace(KEYRX, '<kbd>$1</kbd>'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MEMORIES = {
  mom_lullaby: { title: 'Mom\'s Lullaby', text: 'Mom hummed to the whole marrow every night. Even the platelets fell asleep.' },
  dad_soup: { title: 'Dad\'s Glucose Soup', text: 'Dad\'s soup was 90% sugar and 10% love. You always asked for seconds.' },
  mom_hug: { title: 'Mama\'s Hug', text: 'You remember Mama wrapping her whole membrane around you during your first thunderstorm heartbeat. "As long as you can hear the heart," she whispered, "you\'re home."' },
  dad_fish: { title: 'Papa\'s Fishing Trip', text: 'Papa once tried to "fish" a glucose crystal out of a capillary with his mustache. He got stuck for six hours. He called it "a strategic rest."' },
};
const MODE = { auto: 'AUTO', semi: 'SEMI', pump: 'PUMP' };
const serial = (id) => { let n = 7; for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) % 9973; return String(n).padStart(4, '0'); };
const fmt = (n) => (n >= 10000 ? (n / 1000).toFixed(1) + 'k' : String(Math.floor(n)));

/** crisp icon: the raw 40px pixel art at a whole-number scale */
export function iconArt(name, scale = 1, cls = 'ico') {
  const c = h('canvas', cls); c.width = c.height = 40; c.style.width = c.style.height = 40 * scale + 'px'; c.dataset.icon = name;
  if (ICONS[name]) c.getContext('2d').drawImage(getIconArt(name, 0), 0, 0); return c;
}
function animIcon(c, t) { const n = c.dataset.icon; if (!n || !ICONS[n]) return; const g = c.getContext('2d'); g.clearRect(0, 0, 40, 40); g.drawImage(getIconArt(n, Math.floor(t * 8)), 0, 0); }
const iconScale = () => (artPx() >= 4 ? 2 : 1);

// small pixel sprites used by the HUD
const SP = {};
function sp(name) {
  if (SP[name]) return SP[name];
  const K = C.void, mk = {
    glucose: () => outline(sprite(['.hhh.', 'hwwwc', 'hwwcc', 'hwccd', '.cdd.'], { h: '#ffffff', w: '#fff2c8', c: '#ffd36b', d: '#c08a20' }), K),
    protein: () => outline(sprite(['.pp.', 'pPPd', 'pPdd', '.dd.'], { p: '#ffb0d0', P: '#ff4f8a', d: '#a0204a' }), K),
    lipid: () => outline(sprite(['.ll.', 'lLLd', 'lLdd', '.dd.'], { l: '#fff6a8', L: '#ffd23f', d: '#c07a10' }), K),
    enzyme: () => outline(sprite(['.ee.', 'eEEd', 'eEdd', '.dd.'], { e: '#e4ffc0', E: '#9dff5a', d: '#3a8a20' }), K),
    lock: () => outline(sprite(['.www.', 'w...w', 'wwwww', 'wwKww', 'wwwww'], { w: '#8f7cb4', K: '#2a1a44' }), K),
    plus: () => sprite(['.w.', 'www', '.w.'], { w: '#5e4c86' }),
    flash: () => sprite(['....w....', '.w..w..w.', '..wwyww..', '..wyyyw..', 'wwyyYyyww', '..wyyyw..', '..wwyww..', '.w..w..w.', '....w....'], { w: '#fff6a8', y: '#ffd23f', Y: '#ffffff' }),
  };
  return (SP[name] = mk[name]());
}
const spImg = (name, cls = 'spx') => { const c = sp(name), i = h('canvas', cls); i.width = c.width; i.height = c.height; i.getContext('2d').drawImage(c, 0, 0); i.style.setProperty('--w', c.width); i.style.setProperty('--h', c.height); return i; };
// notched rect painter (art px)
function notch(g, x, y, w, hh, n, col) { g.fillStyle = col; for (let r = 0; r < hh; r++) { const c = Math.max(0, n - r, n - (hh - 1 - r)); g.fillRect(x + c, y + r, w - 2 * c, 1); } }
function sizeCanvas(c, w, hh, px) { if (c.width !== w) c.width = w; if (c.height !== hh) c.height = hh; c.style.width = w * px + 'px'; c.style.height = hh * px + 'px'; }

// ================================================================ VITALS
class Vitals {
  constructor(hud, parent) {
    this.hud = hud; const el = (this.el = h('div', 'vitals'));
    el.innerHTML = `<div class="nucb"><canvas class="nuc"></canvas><b class="lv t3d ink"></b></div>
      <div class="vcol"><div class="vrow"><span class="vtag">MEMBRANE</span><b class="hpn"><span></span><small></small></b></div>
      <canvas class="hpb"></canvas><div class="vrow shr"><canvas class="shb"></canvas><span class="shtag">SHIELD</span></div>
      <div class="res"></div></div>`;
    parent.appendChild(el); const q = (s) => el.querySelector(s);
    this.nuc = q('.nuc'); this.ng = this.nuc.getContext('2d'); this.lvEl = q('.lv'); this.hpNum = q('.hpn span'); this.hpMax = q('.hpn small');
    this.hpc = q('.hpb'); this.hg = this.hpc.getContext('2d'); this.shc = q('.shb'); this.sg = this.shc.getContext('2d'); this.shTag = q('.shtag'); this.res = q('.res');
    // resources row
    this.resEls = {}; for (const k of ['glucose', 'protein', 'lipid', 'enzyme']) { const r = h('span', 'rs ' + k); r.appendChild(spImg(k)); const b = h('b', '', '0'); r.appendChild(b); this.res.appendChild(r); this.resEls[k] = { r, b, v: null }; }
    this.stom = h('canvas', 'stom'); this.res.appendChild(this.stom); this.stg = this.stom.getContext('2d');
    this.v = 1; this.trail = 1; this.sv = 1; this.t = 0; this.hitT = 0; this.healT = 0; this.lastPct = 1; this.lv = null; this.ef = 0; this.dt8 = 0;
  }
  layout(px) { this.px = px; sizeCanvas(this.nuc, 30, 27, px); sizeCanvas(this.hpc, 104, 11, px); sizeCanvas(this.shc, 76, 5, px); this.dirty = true; }
  update(dt, P) {
    this.t += dt; const pct = clamp(P.hp / P.maxHp), shMax = P.st?.shieldMax || 100;
    if (pct < this.lastPct - 0.001) { this.hitT = 0.35; this.hold = 0.5; this.el.classList.remove('hit'); void this.el.offsetWidth; this.el.classList.add('hit'); }
    else if (pct > this.lastPct + 0.004) this.healT = 0.5;
    this.lastPct = pct; this.hitT = Math.max(0, this.hitT - dt); this.healT = Math.max(0, this.healT - dt);
    this.v = damp(this.v, pct, 14, dt); this.hold = Math.max(0, (this.hold || 0) - dt); if (this.hold <= 0) this.trail = damp(this.trail, this.v, 5, dt); if (this.trail < this.v) this.trail = this.v;
    const sv = P.shield ? clamp(P.shield.val / shMax) : 0; this.sv = damp(this.sv, sv, 10, dt);
    const hpTxt = String(Math.ceil(P.hp)); if (hpTxt !== this._hpTxt) { this._hpTxt = hpTxt; this.hpNum.textContent = hpTxt; } const mTxt = '/' + Math.round(P.maxHp); if (mTxt !== this._mTxt) { this._mTxt = mTxt; this.hpMax.textContent = mTxt; }
    this.el.classList.toggle('low', pct < 0.3); this.el.classList.toggle('bulk', P.bulkT > 0); this.el.classList.toggle('sick', P.poison > 0);
    const shState = P.shield?.broken ? 'broken' : P.shield?.up ? 'up' : ''; if (shState !== this._sh) { this._sh = shState; this.el.dataset.sh = shState; this.shTag.textContent = shState === 'broken' ? 'BROKEN' : shState === 'up' ? 'RAISED' : 'SHIELD'; }
    // level + exp
    if (S.level !== this.lv) { if (this.lv != null) { this.el.classList.remove('lvup'); void this.el.offsetWidth; this.el.classList.add('lvup'); } this.lv = S.level; this.lvEl.textContent = S.level; }
    this.ef = damp(this.ef, clamp(S.exp / expFor(S.level)), 6, dt);
    // resources
    for (const [k, o] of Object.entries(this.resEls)) { const v = k === 'glucose' ? S.glucose : S.mats?.[k] || 0; if (v !== o.v) { if (o.v != null && v > o.v) { o.r.classList.remove('pop'); void o.r.offsetWidth; o.r.classList.add('pop'); } o.v = v; o.b.textContent = fmt(v); o.r.classList.toggle('zero', !v && k !== 'glucose'); } }
    this.dt8 += dt; if (this.dt8 > 1 / 20 || this.dirty) { this.dt8 = 0; this.dirty = false; this.drawHp(P, pct); this.drawShield(P); this.drawNuc(); this.drawStomach(P); }
  }
  drawHp(P, pct) {
    const g = this.hg, W = 104, H = 11, t = this.t; g.clearRect(0, 0, W, H);
    notch(g, 0, 0, W, H, 2, C.void);
    // membrane bilayer: light top / dark bottom line
    notch(g, 1, 1, W - 2, H - 2, 1, '#ffa8d4'); g.fillStyle = '#a01a68'; g.fillRect(2, H - 2, W - 4, 1); g.fillRect(W - 2, 2, 1, H - 4);
    notch(g, 2, 2, W - 4, H - 4, 0, '#1c0a1c');
    const x0 = 2, y0 = 2, iw = W - 4, ih = H - 4, fw = Math.round(this.v * iw), tw = Math.round(this.trail * iw);
    const st = P.bulkT > 0 ? 'bulk' : P.poison > 0 ? 'sick' : pct < 0.3 ? 'low' : 'ok';
    const pal = { ok: ['#ffd0e4', '#ff5a8a', '#d02a64', '#7a1040'], low: ['#ffd0d0', '#ff3b4f', '#b0102a', '#5a0a1a'], bulk: ['#fff6c0', '#ffd23f', '#e0901a', '#8a4a10'], sick: ['#ecffd0', '#9dff5a', '#4aa82a', '#2a5a14'] }[st];
    const blink = st === 'low' && Math.floor(t * 4) % 2 === 0;
    // dithered track background
    g.fillStyle = 'rgba(255,79,163,0.10)'; for (let y = 0; y < ih; y++) for (let x = (y % 2); x < iw; x += 2) g.fillRect(x0 + x, y0 + y, 1, 1);
    if (tw > fw) { g.fillStyle = this.hitT > 0.2 ? '#ffffff' : '#ffe680'; g.fillRect(x0 + fw, y0, tw - fw, ih); }
    if (fw > 0) {
      g.fillStyle = pal[1]; g.fillRect(x0, y0, fw, ih);
      g.fillStyle = blink ? '#ffffff' : pal[0]; g.fillRect(x0, y0, fw, 1); g.fillStyle = pal[2]; g.fillRect(x0, y0 + ih - 2, fw, 1); g.fillStyle = pal[3]; g.fillRect(x0, y0 + ih - 1, fw, 1);
      // cytoplasm granules drifting
      for (let i = 0; i < 9; i++) { const gx = Math.floor(((i * 37.7 + t * (4 + (i % 3) * 3)) % iw)), gy = 2 + ((i * 5) % (ih - 3)); if (gx < fw - 1) { g.fillStyle = i % 3 ? pal[0] : '#ffffff'; g.fillRect(x0 + gx, y0 + gy, 1, 1); } }
      // meniscus
      g.fillStyle = '#ffffff'; g.fillRect(x0 + fw - 1, y0 + 1, 1, ih - 2);
      if (this.healT > 0) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x0, y0, fw, ih); }
    }
    // segment ticks every 25 hp
    const step = P.maxHp > 300 ? 50 : 25; g.fillStyle = 'rgba(11,6,20,0.55)';
    for (let v = step; v < P.maxHp - 1; v += step) { const x = x0 + Math.round((v / P.maxHp) * iw); g.fillRect(x, y0, 1, ih); g.fillStyle = C.void; g.fillRect(x, y0 - 1, 1, 1); g.fillRect(x, y0 + ih, 1, 1); g.fillStyle = 'rgba(11,6,20,0.55)'; }
  }
  drawShield(P) {
    const g = this.sg, W = 76, H = 5, t = this.t; g.clearRect(0, 0, W, H); notch(g, 0, 0, W, H, 1, C.void);
    const iw = W - 2, ih = H - 2, fw = Math.round(this.sv * iw), br = P.shield?.broken, up = P.shield?.up;
    g.fillStyle = '#0a1a2c'; g.fillRect(1, 1, iw, ih);
    if (br) { for (let x = 0; x < iw; x++) for (let y = 0; y < ih; y++) { g.fillStyle = (x + y + Math.floor(t * 8)) % 6 < 3 ? '#5a0a1a' : '#2a0610'; g.fillRect(1 + x, 1 + y, 1, 1); } g.fillStyle = '#8a90a0'; g.fillRect(1, 1, fw, ih); return; }
    g.fillStyle = up ? '#c8fbff' : C.cyto; g.fillRect(1, 1, fw, ih); g.fillStyle = up ? '#ffffff' : '#c8fbff'; g.fillRect(1, 1, fw, 1); g.fillStyle = '#1a6aa0'; g.fillRect(1, H - 2, fw, 1);
    if (up) { g.fillStyle = 'rgba(54,230,255,0.9)'; for (let x = 0; x < fw; x++) if ((x + Math.floor(t * 20)) % 5 === 0) g.fillRect(1 + x, 1, 1, ih); }
  }
  drawNuc() {
    // multi-lobed neutrophil nucleus (3 lobes + strands), chromatin speckles, EXP granules orbiting below
    const g = this.ng, W = 30, H = 27, t = this.t; g.clearRect(0, 0, W, H);
    const lobes = [[8, 10, 6.2], [16, 7, 6.6], [22.5, 12, 5.4]];
    const inside = (x, y, grow = 0) => { for (const [cx, cy, r] of lobes) if ((x - cx) ** 2 + (y - cy) ** 2 <= (r + grow) ** 2) return true; if (y >= 9 && y <= 11 && x >= 8 && x <= 22) return grow > 0 || y === 10; return false; };
    for (let y = 0; y < 20; y++) for (let x = 0; x < W; x++) {
      const a = inside(x + 0.5, y + 0.5), o = !a && inside(x + 0.5, y + 0.5, 1.1);
      if (o) { g.fillStyle = C.void; g.fillRect(x, y, 1, 1); continue; } if (!a) continue;
      const top = !inside(x + 0.5, y - 0.5), bot = !inside(x + 0.5, y + 1.5);
      let col = top ? '#e8d8ff' : bot ? '#4a1ea0' : y < 8 ? '#b88aff' : y < 12 ? '#9b5cff' : '#7a3ae0';
      const n = ((x * 73 + y * 151 + Math.floor(t * 2) * 7) % 23); if (!top && !bot && (n === 0 || n === 7)) col = '#5a2aa8'; if (!top && !bot && n === 13) col = '#ff8fc8';
      g.fillStyle = col; g.fillRect(x, y, 1, 1);
    }
    // EXP granules: 10 beads on an arc under the nucleus
    const lit = Math.floor(this.ef * 10 + 1e-6);
    for (let i = 0; i < 10; i++) { const a = Math.PI * (0.1 + (i / 9) * 0.8), bx = Math.round(15 - Math.cos(a) * 13), by = Math.round(19 + Math.sin(a) * 6); g.fillStyle = C.void; g.fillRect(bx - 1, by - 1, 3, 3); g.fillStyle = i < lit ? (i === lit - 1 && Math.floor(t * 3) % 2 ? '#ffffff' : C.atp) : '#3a2a5e'; g.fillRect(bx, by, 1, 1); }
  }
  drawStomach(P) {
    const st = P.stomach || [], n = st.length, px = this.px; this.stom.style.display = n ? '' : 'none'; if (!n) return;
    sizeCanvas(this.stom, n * 7 + 1, 7, px); const g = this.stg; g.clearRect(0, 0, this.stom.width, 7);
    st.forEach((it, i) => { const x = i * 7, p = clamp(it.t / (it.dur || 1)); notch(g, x, 0, 7, 7, 2, C.void); notch(g, x + 1, 1, 5, 5, 1, '#1a3a1a'); const fh = Math.round(p * 5); notch(g, x + 1, 1, 5, 5, 1, '#1a3a1a'); g.fillStyle = '#9dff5a'; for (let y = 0; y < fh; y++) { const yy = 5 - y; const c = yy === 1 || yy === 5 ? 1 : 0; g.fillRect(x + 1 + c, yy, 5 - 2 * c, 1); } });
  }
}

// ================================================================ ABILITIES
class Abilities {
  constructor(hud, parent) {
    this.el = h('div', 'abil'); parent.appendChild(this.el); this.t = 0;
    this.slots = ['Q', '2', '3'].map((k, i) => {
      const el = h('div', 'ab'); el.innerHTML = `<div class="abf"></div><kbd>${k}</kbd><b class="abn"></b>`; const f = el.querySelector('.abf');
      const ic = h('canvas', 'abi'); ic.width = ic.height = 40; f.appendChild(ic); const cd = h('canvas', 'abc'); cd.width = cd.height = 20; f.appendChild(cd);
      this.el.appendChild(el); return { el, ic, ig: ic.getContext('2d'), cd, cg: cd.getContext('2d'), num: el.querySelector('.abn'), id: undefined, was: 0, i };
    });
  }
  layout() { const s = iconScale(); for (const S_ of this.slots) { S_.ic.style.width = S_.ic.style.height = 40 * s + 'px'; S_.cd.style.width = S_.cd.style.height = 40 * s + 'px'; } }
  update(dt, P) {
    this.t += dt; const sl = slots(), fr = Math.floor(this.t * 6);
    for (const s of this.slots) {
      const locked = s.i >= sl.active, id = locked ? null : S.equipped.active[s.i], def = id && MUTATIONS[id];
      if (id !== s.id || locked !== s.locked) { s.id = id; s.locked = locked; s.el.className = 'ab' + (locked ? ' locked' : def ? '' : ' empty'); s.ig.clearRect(0, 0, 40, 40); if (def && ICONS[def.icon]) s.ig.drawImage(getIconArt(def.icon, 0), 0, 0); s.fr = -1; }
      if (!def) { s.cg.clearRect(0, 0, 20, 20); continue; }
      const left = P.cds?.[id] || 0, max = def.cd || 1, p = clamp(left / max);
      if (left <= 0 && s.was > 0) { s.el.classList.remove('ready'); void s.el.offsetWidth; s.el.classList.add('ready'); }
      s.was = left; s.el.classList.toggle('cd', left > 0); s.el.classList.toggle('on', id === 'bulk_up' && P.bulkT > 0);
      const txt = left > 0.05 ? (left < 1 ? left.toFixed(1) : String(Math.ceil(left))) : ''; if (txt !== s.txt) { s.txt = txt; s.num.textContent = txt; }
      if (left <= 0 && fr !== s.fr && ICONS[def.icon]) { s.fr = fr; s.ig.clearRect(0, 0, 40, 40); s.ig.drawImage(getIconArt(def.icon, fr), 0, 0); }
      // stepped clock-wipe at 20×20 (2 icon px per cell)
      const g = s.cg; g.clearRect(0, 0, 20, 20); if (p > 0) { const lim = p * TAU; g.fillStyle = 'rgba(11,6,20,0.74)'; for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) { let a = Math.atan2(x + 0.5 - 10, -(y + 0.5 - 10)); if (a < 0) a += TAU; if (a > TAU - lim) g.fillRect(x, y, 1, 1); } g.fillStyle = C.atp; const ea = TAU - lim; for (let r = 2; r < 10; r++) g.fillRect(Math.floor(10 + Math.sin(ea) * r), Math.floor(10 - Math.cos(ea) * r), 1, 1); }
    }
  }
}

// ================================================================ WEAPON PANEL
const MAG_W = 100, MAG_H = 24, MAG_HEAD = 18;
class WeaponPanel {
  constructor(hud, parent) {
    this.hud = hud; const el = (this.el = h('div', 'weapon'));
    el.innerHTML = `<div class="wsec"><kbd>X</kbd><canvas class="wsg"></canvas><span class="wsn"></span><b class="wsa"></b></div>
      <div class="wlow"><kbd>R</kbd><span>RELOAD</span></div>
      <div class="wmain"><div class="wtab"><b class="wname t3d"></b></div>
        <div class="wtop"><span class="wcls"></span><span class="wmode"></span><span class="wsn2"></span></div>
        <div class="wbody"><div class="wleft"><div class="wgun"><canvas class="wgc"></canvas><canvas class="wfl"></canvas></div><canvas class="wmag"></canvas>
          <div class="wrl"><i></i><span>RELOADING</span></div></div>
          <div class="wcount"><b class="wn t3d"></b><span class="wres"><b></b><i class="inf"></i></span><small class="wrnd"></small></div></div></div>`;
    parent.appendChild(el); const q = (s) => el.querySelector(s);
    this.main = q('.wmain'); this.nameEl = q('.wname'); this.clsEl = q('.wcls'); this.modeEl = q('.wmode'); this.snEl = q('.wsn2'); this.gc = q('.wgc'); this.fl = q('.wfl'); this.mag = q('.wmag'); this.mg = this.mag.getContext('2d');
    this.rl = q('.wrl'); this.rlFill = q('.wrl i'); this.cnt = q('.wn'); this.resB = q('.wres b'); this.inf = q('.wres .inf'); this.rnd = q('.wrnd'); this.low = q('.wlow');
    this.sec = q('.wsec'); this.sgc = q('.wsg'); this.sName = q('.wsn'); this.sAmmo = q('.wsa');
    const f = sp('flash'); this.fl.width = f.width; this.fl.height = f.height; this.fl.getContext('2d').drawImage(f, 0, 0);
    this.shells = []; this.t = 0; this.flashT = 0; this.kick = 0; this.id = null; this.secId = null; this.shownMag = null; this.fill = 1; this.reloadFrom = 0;
    this.unsub = [
      bus.on('gun:fire', (d) => this.onFire(d)), bus.on('gun:dry', () => this.onDry()), bus.on('gun:reload', () => this.onReload()),
      bus.on('gun:reloaded', () => { this.flashAll = 0.18; }), bus.on('gun:switch', () => this.onSwitch()),
      bus.on('look', () => { this.id = null; this.secId = null; }), bus.on('loadout', () => { this.secId = null; this.id = null; }),
    ];
  }
  layout(px) { this.px = px; sizeCanvas(this.mag, MAG_W, MAG_H + MAG_HEAD, px); this.mag.style.marginTop = -MAG_HEAD * px + 'px'; this.id = null; this.secId = null; this.fl.style.width = this.fl.width * px + 'px'; this.fl.style.height = this.fl.height * px + 'px'; }
  state() {
    const P = this.hud.game.player, G = P?.gun;
    if (G && (G.def || G.id)) { const def = G.def || weaponDef(G.id); return { id: G.id || def.id, def, mag: G.mag ?? def.mag, reserve: G.reserve ?? def.reserveMax, reloading: !!G.reloading, reloadP: G.reloadP ?? 0, bloom: G.bloom ?? def.spread, slot: G.slot ?? 0, ids: G.ids || loadoutIds(), switchP: G.switchP ?? 1 }; }
    const ids = loadoutIds(), slot = S.loadout?.slot ?? 0, id = ids[slot] || 'ab_rifle', def = weaponDef(id), a = ammoOf(id);
    return { id, def, mag: a.mag, reserve: def.reserveMax === Infinity ? Infinity : a.reserve, reloading: false, reloadP: 0, bloom: def.spread, slot, ids, switchP: 1 };
  }
  layoutMag(def) {
    const rs = roundSprite(def.cls, hex(def.color)), w = rs.width, hh = rs.height, n = def.mag; let best = null;
    for (let k = 3; k >= 1 && !best; k--) for (let rows = 1; rows <= 3 && !best; rows++) { const cols = Math.ceil(n / rows), W = (cols * (w - 1) + 1) * k, H = (rows * (hh - 1) + 1) * k; if (W <= MAG_W && H <= MAG_H) best = { k, rows, cols, W, H }; }
    if (!best) { const rows = Math.ceil(n / 25), cols = Math.ceil(n / rows); best = { k: 1, rows, cols, W: cols * (w - 1) + 1, H: rows * (hh - 1) + 1 }; }
    this.L = { ...best, w, h: hh, n };
  }
  slotPos(i) { const L = this.L, r = Math.floor(i / L.cols), c = i % L.cols; return [c * (L.w - 1) * L.k, MAG_HEAD + MAG_H - L.H + r * (L.h - 1) * L.k]; }
  setWeapon(st) {
    const d = st.def, col = hex(d.color); this.id = st.id; this.col = col; this.layoutMag(d);
    this.nameEl.textContent = d.short || d.name; this.nameEl.setAttribute('style', t3dVars(col)); this.main.style.setProperty('--wc', col); this.main.style.setProperty('--wc-lo', ramp(col).dk);
    this.clsEl.textContent = d.cls; this.modeEl.textContent = MODE[d.fire] || String(d.fire || '').toUpperCase(); this.snEl.textContent = 'SN-' + serial(d.id); this.rnd.textContent = `${d.round || 'ROUND'} ×${d.mag}`;
    const g = gunSprite(st.id, S.look, { w: 84, h: 30 }); sizeCanvas(this.gc, g.width, g.height, this.px); this.gc.getContext('2d').clearRect(0, 0, g.width, g.height); this.gc.getContext('2d').drawImage(g, 0, 0); this.muzzle = g.muzzle;
    this.fl.style.left = ((g.muzzle?.x ?? g.width) - 4) * this.px + 'px'; this.fl.style.top = ((g.muzzle?.y ?? 12) - 4) * this.px + 'px';
    this.inf.style.display = d.reserveMax === Infinity ? '' : 'none'; this.shownMag = null; this.shells.length = 0;
  }
  setSecondary(id) {
    this.secId = id; const d = id && WEAPONS[id]; this.sec.style.display = d ? '' : 'none'; if (!d) return;
    const g = gunSprite(id, S.look, { w: 40, h: 15, yaw: 0.3 }); sizeCanvas(this.sgc, g.width, g.height, this.px); const c = this.sgc.getContext('2d'); c.clearRect(0, 0, g.width, g.height); c.drawImage(g, 0, 0);
    this.sName.textContent = d.short; this.sec.style.setProperty('--wc', hex(d.color)); this._sa = null;
  }
  onFire(d) {
    this.flashT = 0.06; this.kick = 1; const st = this.st; if (!st || !this.L) return;
    const i = clamp(d?.mag ?? st.mag - 1, 0, this.L.n - 1), [x, y] = this.slotPos(i), k = this.L.k;
    const shot = st.def.cls === 'LAUNCHER' || st.def.cls === 'SHOTGUN';
    this.shells.push({ x: x + (this.L.w * k) / 2, y: y + 2, vx: rand(12, 26) * (Math.random() < 0.3 ? -1 : 1), vy: -rand(34, 52), t: 0, rot: 0, k, big: shot });
    this.cntPop();
  }
  onDry() { this.el.classList.remove('dry'); void this.el.offsetWidth; this.el.classList.add('dry'); this.hud.xh?.dry(); }
  onReload() { this.reloadFrom = this.st?.mag ?? 0; }
  onSwitch() { this.main.classList.remove('swap'); this.sec.classList.remove('swap'); void this.main.offsetWidth; this.main.classList.add('swap'); this.sec.classList.add('swap'); this.id = null; this.secId = null; }
  cntPop() { this.cnt.classList.remove('pop'); void this.cnt.offsetWidth; this.cnt.classList.add('pop'); }
  update(dt) {
    this.t += dt; const st = (this.st = this.state()); if (!st.def) return;
    if (st.id !== this.id) this.setWeapon(st);
    const other = st.ids?.[st.slot ? 0 : 1] ?? null; if (other !== this.secId) this.setSecondary(other);
    if (this.secId) { const a = this.hud.game.player?.gun?.ammo?.[this.secId] ?? ammoOf(this.secId), d = WEAPONS[this.secId], sa = `${a.mag}${d.reserveMax === Infinity ? '' : '/' + a.reserve}`; if (sa !== this._sa) { this._sa = sa; this.sAmmo.textContent = sa; } }
    const d = st.def, n = d.mag, mag = clamp(Math.round(st.mag), 0, n), low = mag > 0 && mag <= Math.max(1, Math.ceil(n * 0.25)), empty = mag === 0;
    if (mag !== this.shownMag) { if (this.shownMag != null && mag > this.shownMag && !st.reloading) this.cntPop(); this.shownMag = mag; this.cnt.textContent = String(mag); }
    const res = st.reserve === Infinity || d.reserveMax === Infinity ? '' : String(Math.max(0, Math.floor(st.reserve))); if (res !== this._res) { this._res = res; this.resB.textContent = res; }
    const cls = `${low ? 'low' : ''} ${empty ? 'empty' : ''} ${st.reloading ? 'reloading' : ''} ${st.reserve === 0 && empty ? 'out' : ''}`.trim();
    if (cls !== this._cls) { this._cls = cls; this.main.className = 'wmain ' + cls + (this.main.classList.contains('swap') ? ' swap' : ''); this.low.className = 'wlow' + (low || empty ? ' on' : '') + (empty ? ' empty' : ''); this.cnt.setAttribute('style', low || empty ? t3dVars('#ff3b4f') : t3dVars(shade(this.col, 1.25))); }
    this.low.querySelector('span').textContent = st.reserve === 0 && empty ? 'NO AMMO' : empty ? 'EMPTY' : 'RELOAD';
    this.rl.style.display = st.reloading ? '' : 'none'; if (st.reloading) this.rlFill.style.width = Math.round(clamp(st.reloadP) * 100) + '%';
    // gun sprite recoil + muzzle flash
    this.kick = Math.max(0, this.kick - dt * 9); const sw = clamp(1 - (st.switchP ?? 1)); // switchP 0→1 during a swap: gun rises into place
    this.gc.style.transform = `translate(${-Math.round(this.kick * 3) * this.px}px, ${Math.round(sw * 8) * this.px}px)`; this.gc.style.opacity = sw > 0 ? String(Math.round((1 - sw * 0.7) * 4) / 4) : '';
    this.flashT -= dt; this.fl.style.visibility = this.flashT > 0 ? 'visible' : 'hidden';
    this.drawMag(dt, st, mag, low);
  }
  drawMag(dt, st, mag, low) {
    const g = this.mg, L = this.L, d = st.def, col = this.col; g.clearRect(0, 0, MAG_W, MAG_H + MAG_HEAD); g.imageSmoothingEnabled = false;
    const live = roundSprite(d.cls, col), ghost = roundSprite(d.cls, col, 'ghost'), hot = roundSprite(d.cls, col, 'hot'), lowS = roundSprite(d.cls, col, 'low');
    const blink = Math.floor(this.t * 5) % 2 === 0; this.flashAll = Math.max(0, (this.flashAll || 0) - dt);
    // while reloading, rounds slot in progressively
    const fillTo = st.reloading ? (d.fire === 'pump' ? mag + (st.reloadP > 0.5 ? 1 : 0) : Math.floor(this.reloadFrom + (L.n - this.reloadFrom) * clamp(st.reloadP))) : mag;
    for (let i = 0; i < L.n; i++) {
      const [x, y] = this.slotPos(i); let s = i < mag ? (low && blink ? lowS : live) : ghost, dy = 0;
      if (st.reloading && i >= mag && i < fillTo) { s = live; if (i === fillTo - 1) dy = -1; }
      if (this.flashAll > 0 && i < mag) s = hot;
      g.drawImage(s, x, y + dy * L.k, L.w * L.k, L.h * L.k);
    }
    // ejected casings: brass chunks tumbling in 90° steps
    for (const c of this.shells) {
      c.t += dt; c.vy += 160 * dt; c.x += c.vx * dt; c.y += c.vy * dt; const q = Math.floor(c.t * 16) % 4, k = c.k, big = c.big;
      const w = (q % 2 ? 2 : big ? 4 : 2) * k, hh = (q % 2 ? (big ? 4 : 2) : 2) * k, x = Math.round(c.x), y = Math.round(c.y);
      g.fillStyle = C.void; g.fillRect(x - 1, y - 1, w + 2, hh + 2); g.fillStyle = big ? col : '#ffd98a'; g.fillRect(x, y, w, hh); g.fillStyle = '#b8782a'; g.fillRect(x, y + hh - 1, w, 1);
    }
    this.shells = this.shells.filter((c) => c.t < 0.7 && c.y < MAG_H + MAG_HEAD + 4);
  }
  dispose() { this.unsub.forEach((f) => f()); }
}

// ================================================================ CROSSHAIR
const XA = 97, XC = 48;
const ringPts = (r) => { const pts = []; for (let y = -r - 1; y <= r + 1; y++) for (let x = -r - 1; x <= r + 1; x++) { const d = Math.hypot(x, y); if (Math.abs(d - r) < 0.5) { let a = Math.atan2(x, -y); if (a < 0) a += TAU; pts.push([x, y, a]); } } return pts.sort((a, b) => a[2] - b[2]); };
class Crosshair {
  constructor(hud, root) {
    this.hud = hud; const el = (this.el = h('div', 'xhair')); el.innerHTML = `<canvas></canvas><div class="xlab"><kbd>R</kbd><span>RELOAD</span></div><div class="xself"><kbd>L</kbd><span>LOADOUT</span></div>`; root.appendChild(el);
    this.c = el.querySelector('canvas'); this.c.width = this.c.height = XA; this.g = this.c.getContext('2d'); this.lab = el.querySelector('.xlab'); this.self = el.querySelector('.xself');
    this.gap = 4; this.hitT = 0; this.kind = 'hit'; this.dryT = 0; this.selfK = 0; this.t = 0; this.ring = ringPts(12); this.circ = {};
    this.unsub = [bus.on('gun:hit', (d) => this.hit(d)), bus.on('gun:fire', () => { this.gap += 2.5; })];
  }
  layout(px) { this.px = px; this.c.style.width = this.c.style.height = XA * px + 'px'; }
  hit(d) { const k = d?.kill ? 'kill' : d?.crit ? 'crit' : d?.weak ? 'weak' : 'hit'; if (k !== 'kill' && this.kind === 'kill' && this.hitT > 0.15) return; this.kind = k; this.hitT = k === 'kill' ? 0.42 : k === 'weak' ? 0.24 : 0.16; }
  dry() { this.dryT = 0.22; }
  update(dt, on) {
    this.t += dt; this.el.style.display = on ? '' : 'none'; if (!on) return;
    const px = this.px || 2, mx = input.mouse.x, my = input.mouse.y, hud = this.hud, P = hud.game.player, st = hud.wp?.st, def = st?.def || WEAPONS.ab_rifle;
    this.el.style.transform = `translate(${Math.round(mx)}px,${Math.round(my)}px)`;
    // spread at cursor distance
    let tgt = 3; if (P) { const [sx, sy] = hud.project(P.x, P.y); const dist = Math.hypot(mx - sx, my - sy); tgt = clamp((dist * Math.tan(st?.bloom ?? def.spread)) / px, 2, 40); }
    this.gap = damp(this.gap, tgt, 18, dt); this.hitT = Math.max(0, this.hitT - dt); this.dryT = Math.max(0, this.dryT - dt);
    const self = !!P?.hoverSelf; this.selfK = damp(this.selfK, self ? 1 : 0, 16, dt); this.self.classList.toggle('on', self);
    const mag = st?.mag ?? 1, low = st && mag > 0 && mag <= Math.max(1, Math.ceil(def.mag * 0.25)), empty = st && mag <= 0;
    this.lab.classList.toggle('on', !!(empty && !st?.reloading && !self)); this.lab.querySelector('span').textContent = st?.reserve === 0 ? 'NO AMMO' : 'RELOAD';
    const g = this.g, R = [], c = XC, gp = Math.round(this.gap), sh = this.dryT > 0 ? (Math.floor(this.t * 40) % 2 ? 1 : -1) : 0;
    const main = this.dryT > 0 || empty ? C.blood : low && Math.floor(this.t * 6) % 2 ? '#ffb0b8' : '#fff7ec', acc = hex(def.color);
    const r = (x, y, w, hh, col = main) => R.push([x + sh, y, w, hh, col]);
    g.clearRect(0, 0, XA, XA);
    if (this.selfK > 0.02) {
      const s = Math.round(8 + this.selfK * 10), L = 5; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = c + sx * s, y = c + sy * s; r(sx < 0 ? x : x - L + 1, y, L, 1, C.atp); r(x, sy < 0 ? y : y - L + 1, 1, L, C.atp); }
      r(c, c, 1, 1, C.atp);
    } else {
      const cls = def.cls;
      if (cls === 'SHOTGUN') { const rr = gp + 2; const pts = this.circ[rr] || (this.circ[rr] = ringPts(rr)); pts.forEach(([x, y], i) => { if (i % 3 !== 1) r(c + x, c + y, 1, 1); }); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) r(c + dx * (rr + 2) - (dx < 0 ? 1 : 0), c + dy * (rr + 2) - (dy < 0 ? 1 : 0), dx ? 2 : 1, dy ? 2 : 1); }
      else if (cls === 'MARKSMAN') { const L = 9, gg = Math.max(2, gp); r(c - gg - L, c, L, 1); r(c + gg + 1, c, L, 1); r(c, c + gg + 1, 1, L); r(c - 5, c - 5, 3, 1); r(c - 5, c - 5, 1, 3); r(c + 3, c - 5, 3, 1); r(c + 5, c - 5, 1, 3); }
      else if (cls === 'LAUNCHER') { r(c - gp - 4, c, 4, 1); r(c + gp + 1, c, 4, 1); for (let i = 0; i < 4; i++) { r(c - 4 + i, c + gp + 2 + i, 1, 1); r(c + 4 - i, c + gp + 2 + i, 1, 1); } }
      else { const L = cls === 'SIDEARM' ? 3 : 4; r(c - gp - L, c, L, 1); r(c + gp + 1, c, L, 1); r(c, c - gp - L, 1, L); r(c, c + gp + 1, 1, L); if (cls === 'SMG') for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) r(c + dx * (gp + 2), c + dy * (gp + 2), 1, 1); }
      r(c, c, 1, 1, acc);
      // reload ring
      if (st?.reloading) { const p = clamp(st.reloadP) * TAU; for (const [x, y, a] of this.ring) r(c + x, c + y, 1, 1, a <= p ? C.atp : '#43306e'); }
    }
    // hit marker
    if (this.hitT > 0) { const kill = this.kind === 'kill', weak = this.kind === 'weak', col = kill ? C.blood : this.kind === 'crit' ? C.atp : weak ? C.acid : '#ffffff', a0 = 3, a1 = kill ? 9 : weak ? 7 : 6, show = !kill || Math.floor(this.hitT * 24) % 2 === 0 || this.hitT > 0.3; if (show) for (let k = a0; k <= a1; k++) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { r(c + dx * k, c + dy * k, 1, 1, col); if (kill) r(c + dx * k + (dx > 0 ? -1 : 1), c + dy * k, 1, 1, col); } }
    g.fillStyle = C.void; for (const [x, y, w, hh] of R) g.fillRect(x - 1, y - 1, w + 2, hh + 2);
    for (const [x, y, w, hh, col] of R) { g.fillStyle = col; g.fillRect(x, y, w, hh); }
  }
  dispose() { this.unsub.forEach((f) => f()); this.el.remove(); }
}

// ================================================================ HUD
// centred via translate(-50%): force an even width so pixel text lands on whole pixels
const evenW = (e) => { e.style.width = ''; const w = Math.ceil(e.getBoundingClientRect().width); e.style.width = w + (w & 1) + 'px'; };
export class HUD {
  constructor(game, root) {
    this.game = game; this.root = root; this.t = 0; this.visible = true; this.combatT = 0; this.nodes = [];
    const el = (this.el = h('div', 'hud calm')); root.appendChild(el);
    const add = (e, parent = root) => { parent.appendChild(e); if (parent === root) this.nodes.push(e); return e; };
    this.notes = add(h('div', 'notes'), el); this.hintEl = add(h('div', 'hint'), el); this.objEl = add(h('div', 'objective'), el);
    this.areaEl = add(h('div', 'area')); this.capEl = add(h('div', 'caption'));
    this.lbT = add(h('div', 'lb top')); this.lbB = add(h('div', 'lb bot'));
    this.vig = add(h('canvas', 'dmgvig')); this.lowvig = add(h('canvas', 'dmgvig low'));
    this.flashEl = add(h('div', 'flash')); this.fadeEl = add(h('div', 'fade'));
    this.slCan = add(h('canvas', 'speedlines')); this.slA = 0;
    this.wipe = add(h('canvas', 'wipe')); this.wipeG = this.wipe.getContext('2d'); this.wipeS = 0; this.wipeDir = 'R'; this.wipeMode = null;
    this.boss = add(h('div', 'bossbar'), el);
    this.boss.innerHTML = `<div class="bplate"><canvas class="bnuc"></canvas></div><div class="bmain"><div class="bname"><span class="bthreat">HOSTILE · THREAT OMEGA</span><b class="t3d blood"></b><small></small></div>
      <div class="btrack"><i class="chip"></i><i class="fill"></i><span class="segs"></span></div><div class="bpips"></div></div>`;
    this.talkEl = add(h('div', 'talkp', '<kbd>E</kbd><span>TALK</span>'));
    this.mashEl = add(h('div', 'mashp', '<canvas class="mring"></canvas><kbd>E</kbd><b>MASH!</b>')); this.mRing = this.mashEl.querySelector('canvas'); this.mRing.width = this.mRing.height = 23; this.mPts = ringPts(10);
    this.cut = add(h('div', 'cutin')); this.center = add(h('div', 'centercard')); this.radioEl = add(h('div', 'radio'));
    // gameplay widgets
    this.left = h('div', 'hleft'); el.appendChild(this.left); this.vit = new Vitals(this, this.left); this.ab = new Abilities(this, this.left);
    this.wp = new WeaponPanel(this, el); this.xh = new Crosshair(this, root); this.nodes.push(this.xh.el);
    this.prompt = null; this.objText = null;
    this.unsub = [
      bus.on('digested', (d) => this.noteDigest(d)), bus.on('mutation', (m) => this.noteMutation(m)), bus.on('levelup', (l) => this.levelUp(l)),
      bus.on('trophy', (id) => this.noteTrophy(id)), bus.on('saved', () => this.toast('part_nucleus', 'PROGRESS SAVED', 'save')),
      bus.on('gun:fire', () => { this.combatT = 4; }), bus.on('arsenal', (id) => this.noteWeapon(id)),
    ];
    this._rs = () => this.measure(); addEventListener('resize', this._rs); this.measure();
    this.offTick = engine.on((dt, raw) => this.tick(raw));
  }
  measure() {
    const px = (this.px = artPx()); this.vit.layout(px); this.ab.layout(); this.wp.layout(px); this.xh.layout(px);
    this.wipe.width = Math.ceil(innerWidth / (px * 3)); this.wipe.height = Math.ceil(innerHeight / (px * 3)); this.slCan.width = Math.ceil(innerWidth / (px * 2)); this.slCan.height = Math.ceil(innerHeight / (px * 2));
    this.drawVig(); const b = this.boss.querySelector('.bnuc'); sizeCanvas(b, 34, 30, px); this.drawBossNuc(b); this.mRing.style.width = this.mRing.style.height = 23 * px + 'px';
  }
  show(on) { this.visible = on; this.el.classList.toggle('hidden', !on); }
  // ---------- per-frame (gameplay; not called while paused) ----------
  update(dt) {
    this.t += dt; const P = this.game.player; if (!P) return;
    this.updatePrompts(dt);
    this.vit.update(dt, P); this.ab.update(dt, P); this.wp.update(dt);
    // combat awareness → fade non-essentials when calm
    let near = !!this.bossRef; if (!near) for (const e of this.game.entities) { if (e.team === 'enemy' && e.alive && !e.owner && !e.dead && (e.maxHp || e.hp) && Math.hypot(e.x - P.x, e.y - P.y) < 13) { near = true; break; } }
    if (near || P.hp < P.maxHp * 0.999 || P.shield?.broken || P.shield?.up || this.wp.st?.reloading) this.combatT = Math.max(this.combatT, near ? 3 : 1.2);
    const lowHp = P.hp < P.maxHp * 0.3 && !P.dead; if (lowHp !== this._lowHp) { this._lowHp = lowHp; this.lowvig.classList.toggle('on', lowHp); }
    this.combatT -= dt; const calm = this.combatT <= 0; if (calm !== this._calm) { this._calm = calm; this.el.classList.toggle('calm', calm); }
    // boss
    if (this.bossRef) {
      const b = this.bossRef, p = clamp(b.hp / b.maxHp); this.bossFill.style.width = (p * 100).toFixed(2) + '%'; this.bossChip = Math.max(p, damp(this.bossChip ?? p, p, 2.5, dt)); this.bossChipEl.style.width = (this.bossChip * 100).toFixed(2) + '%';
      const pl = b.plates || [], a = pl.filter((x) => x.alive).length; if (a !== this._arm || pl.length !== this._pl) { this._arm = a; this._pl = pl.length; this.bossPips.innerHTML = pl.length ? `<span>ARMOR</span>` + pl.map((x) => `<i class="${x.alive ? '' : 'gone'}"></i>`).join('') : ''; }
      this.boss.classList.toggle('p2', b.phase === 2); this.boss.classList.toggle('low', p < 0.25);
    }
    this.slA = damp(this.slA, 0, 3, dt); this.drawSpeed();
  }
  // always-on tick (also while paused): crosshair / cursor ownership + transitions
  tick(raw) {
    this.drawWipe(raw); const g = this.game, P = g.player;
    const aim = !!(this.visible && P && !P.dead && !g.paused && !g.cutscene && !g.loadoutOpen && !g.busy && !g.ui?.open && !g.dialogue?.choosing && !this.letterboxed && P.control !== false && g.room);
    if (aim !== this._aim) { this._aim = aim; document.body.classList.toggle('aiming', aim); }
    const cine = !!(g.cutscene && !g.dialogue?.choosing); if (cine !== this._cine) { this._cine = cine; document.body.classList.toggle('cine', cine); }
    this.xh.update(raw, aim);
  }
  project(x, y, z = 0) { const v = new THREE.Vector3(x, y, z).project(engine.camera); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; }
  setTalk(npc) { if (npc && this.visible) { const [x, y] = this.project(npc.x, npc.y + (npc.headH ?? 1.2) + 0.7); this.talkEl.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`; this.talkEl.classList.add('on'); } else this.talkEl.classList.remove('on'); }
  setPrompt(kind, target) { this.prompt = kind ? { kind, target } : null; this.mashEl.classList.toggle('on', kind === 'mash'); }
  updatePrompts() {
    const p = this.prompt; if (!p) return; const P = this.game.player, e = p.target; if (!e || !P.engulf) { this.setPrompt(null); return; }
    const [x, y] = this.project(e.x, e.y + e.r + 0.9); this.mashEl.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px) translate(-50%,-100%)`; const m = clamp(P.engulf.meter); this.mashEl.classList.toggle('hot', m > 0.75);
    const g = this.mRing.getContext('2d'); g.clearRect(0, 0, 23, 23); const lim = m * TAU; g.fillStyle = C.void; for (const [x2, y2] of this.mPts) g.fillRect(11 + x2 - 1, 11 + y2 - 1, 3, 3); for (const [x2, y2, a] of this.mPts) { g.fillStyle = a <= lim ? (m > 0.75 ? C.atp : '#ffffff') : '#43306e'; g.fillRect(11 + x2, 11 + y2, 1, 1); }
  }
  speedLines(a) { this.slA = Math.max(this.slA, a); }
  drawSpeed() {
    const c = this.slCan, g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (this.slA < 0.02) { c.style.opacity = 0; return; } c.style.opacity = 1;
    const cx = c.width / 2, cy = c.height / 2, R = Math.hypot(cx, cy); g.fillStyle = `rgba(255,247,236,${this.slA * 0.6})`;
    for (let i = 0; i < 60; i++) { const a = (i / 60) * TAU + rand(-0.03, 0.03), r0 = R * rand(0.5, 0.78), w = rand(0.005, 0.012); g.beginPath(); g.moveTo(cx + Math.cos(a - w) * R * 1.1, cy + Math.sin(a - w) * R * 1.1); g.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a + w) * R * 1.1, cy + Math.sin(a + w) * R * 1.1); g.fill(); }
  }
  // dithered pixel vignettes (hit flash + persistent low-HP pulse)
  drawVig() {
    const px = this.px || 2, W = Math.ceil(innerWidth / (px * 2)), H = Math.ceil(innerHeight / (px * 2)), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (const [c, col, k] of [[this.vig, [255, 40, 70], 0.55], [this.lowvig, [200, 10, 40], 0.45]]) {
      c.width = W; c.height = H; const g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = (x / W - 0.5) * 2, dy = (y / H - 0.5) * 2, r = Math.max(0, Math.hypot(dx * 0.92, dy) - k) / (1.3 - k), th = (B[(y % 4) * 4 + (x % 4)] + 0.5) / 16; if (r > th) { const o = (y * W + x) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = r > th + 0.35 ? 230 : 150; } }
      g.putImageData(id, 0, 0);
    }
  }
  damageFlash() { this.vig.classList.remove('on'); void this.vig.offsetWidth; this.vig.classList.add('on'); this.combatT = Math.max(this.combatT, 3); }
  flash(color = '#fff', dur = 0.4) { const f = this.flashEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${dur}s steps(${Math.max(3, Math.round(dur * 12))})`; f.style.opacity = 0; }
  fadeFrom(sec = 1.5, color = '#0b0614') { const f = this.fadeEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 0; }
  fadeTo(sec = 1, color = '#0b0614') { const f = this.fadeEl; f.style.background = color; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 1; return sleep(sec * 1000); }
  letterbox(on) { this.letterboxed = on; this.lbT.classList.toggle('on', on); this.lbB.classList.toggle('on', on); this.show(!on); }
  // ---------- membrane wipe transitions (pixel rows, nucleus palette) ----------
  transition(on, dir = 'R') {
    this.wipeMode = dir === 'fade' ? 'fade' : 'wipe'; if (this.wipeMode === 'fade') return on ? this.fadeTo(0.6) : (this.fadeFrom(0.8), sleep(300));
    this.wipeDir = { L: 'L', R: 'R', U: 'U', D: 'D' }[dir] || 'R'; this.wipeTarget = on ? 1 : 2; if (on) this.wipeS = 0; this.game.sfx?.('transition_whoosh');
    return new Promise((r) => { this.wipeDone = r; });
  }
  drawWipe(dt) {
    const c = this.wipe, g = this.wipeG; if (this.wipeTarget == null && (this.wipeS === 0 || this.wipeS >= 2)) { if (c.style.opacity !== '0') { g.clearRect(0, 0, c.width, c.height); c.style.opacity = 0; } return; }
    c.style.opacity = 1; const tgt = this.wipeTarget ?? this.wipeS; this.wipeS = Math.min(tgt, this.wipeS + dt * 2.4); this.t2 = (this.t2 || 0) + dt;
    if (this.wipeS >= tgt && this.wipeDone) { const f = this.wipeDone; this.wipeDone = null; this.wipeTarget = this.wipeS >= 2 ? null : this.wipeTarget; setTimeout(f, tgt === 1 ? 60 : 0); if (this.wipeS >= 2) this.wipeS = 2; }
    const W = c.width, H = c.height, s = this.wipeS, d = this.wipeDir, horiz = d === 'L' || d === 'R', L = horiz ? W : H, M = horiz ? H : W, T = this.t2;
    const lead = ease.inOut(clamp(s)) * (L * 1.35), tail = ease.inOut(clamp(s - 1)) * (L * 1.35);
    g.clearRect(0, 0, W, H);
    for (let m = 0; m < M; m++) {
      const wob = Math.round(Math.sin(m * 0.21 + T * 6) * 3 + Math.sin(m * 0.07 - T * 3) * 5);
      const a = tail - L * 0.18 + wob * 0.8, b = lead - L * 0.18 + wob, p0 = Math.max(0, a), p1 = Math.min(L, b); if (p1 <= p0) continue;
      const draw = (q0, q1, col) => { if (q1 <= q0) return; g.fillStyle = col; const x0 = Math.floor(q0), x1 = Math.ceil(q1); if (d === 'R') g.fillRect(L - x1, m, x1 - x0, 1); else if (d === 'L') g.fillRect(x0, m, x1 - x0, 1); else if (d === 'U') g.fillRect(m, L - x1, 1, x1 - x0); else g.fillRect(m, x0, 1, x1 - x0); };
      draw(p0, p1, '#0b0614'); draw(Math.max(p0, p1 - 3), p1, '#3a1a7a'); draw(Math.max(p0, p1 - 2), p1 - 1, '#9b5cff'); draw(Math.max(p0, p1 - 1), p1, '#ff4fa3');
      if (s > 1) { draw(p0, Math.min(p1, p0 + 3), '#3a1a7a'); draw(p0, Math.min(p1, p0 + 1), '#36e6ff'); }
    }
    for (let i = 0; i < 18; i++) { const x = Math.floor((i * 97.3 + T * 9) % W), y = Math.floor((i * 53.1 + Math.sin(T + i) * 8 + H) % H); g.fillStyle = i % 2 ? 'rgba(155,92,255,0.35)' : 'rgba(255,79,163,0.3)'; g.fillRect(x, y, 1, 1); }
  }
  // ---------- text overlays ----------
  hint(text, dur = 4) { const e = this.hintEl; e.innerHTML = `<i class="hk"></i><span>${keyify(text)}</span>`; evenW(e); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_hover', { pitch: 0.8 }); }
  objective(text, dur) {
    const e = this.objEl; clearTimeout(this._objT);
    if (text) { e.innerHTML = `<small><i></i>ORDERS<em>OBJ-${serial(text).slice(0, 2)}</em></small><span>${keyify(text)}</span>`; e.className = 'objective on'; this.objText = text; if (dur) this._objT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_click', { pitch: 0.7 }); }
    else if (this.objText) { e.classList.add('done'); e.innerHTML = `<small><i></i>COMPLETE<em>✓</em></small><span>${keyify(this.objText)}</span>`; this.objText = null; this._objT = setTimeout(() => e.classList.remove('on', 'done'), 1600); }
  }
  caption(text, dur = 3) { const e = this.capEl; e.textContent = text; evenW(e); e.classList.add('on'); clearTimeout(this._capT); this._capT = setTimeout(() => e.classList.remove('on'), dur * 1000); }
  areaTitle(def) {
    if (!def?.name || def.noTitle) return; if (def.id === this._lastArea) return; this._lastArea = def.id; const big = !S.flags['seen_' + def.id];
    const ids = Object.keys(ROOMS), op = String(ids.indexOf(def.id) + 1).padStart(2, '0'), reg = def.regionName || { bloodstream: 'CHAPTER I · THE BLOODSTREAM', crossroads: 'CHAPTER II · THE CROSSROADS', intro: 'PROLOGUE · THE MARROW' }[def.region] || 'BIO-OPS';
    const col = { bloodstream: 'pink', crossroads: 'cyan', intro: 'gold' }[def.region] || 'violet';
    const e = this.areaEl; e.className = 'area'; e.innerHTML = `<div class="aop"><i class="hz"></i><span>OPERATION ${op}</span><i class="hz"></i></div><b class="t3d big ${col}">${def.name.toUpperCase()}</b><div class="asub"><i class="dna"></i><span>${reg.toUpperCase().replace(/ · /g, ' // ')}</span><i class="dna"></i></div><div class="agrid">GRID ${serial(def.id)}-${def.id.toUpperCase().slice(0, 6)} · SECTOR SECURE: NEGATIVE</div>`;
    clearTimeout(this._areaT); clearTimeout(this._areaT0); this._areaT0 = setTimeout(() => { e.classList.add('on'); if (big) this.game.sfx?.('area_title'); }, 700); this._areaT = setTimeout(() => e.classList.add('off'), 4200);
  }
  chapterCard(title, sub) { const c = this.center; c.className = 'centercard chapter'; c.innerHTML = `<div class="cdna"></div><small class="ck">// BIO-OPS DISPATCH //</small><b class="t3d big violet">${title}</b><small>${sub || ''}</small><div class="cdna"></div>`; void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('chapter'); clearTimeout(this._cT); this._cT = setTimeout(() => c.classList.remove('on'), 4600); }
  radio(name, text, dur = 6) {
    const r = this.radioEl; r.innerHTML = ''; const f = new Face({ size: 96, brows: true, browThick: 1.4, eyeSize: 0.85, eyeGap: 1.1, ink: '#1a0606', cheeks: '#ff6a5a' }); f.set('determined'); f.talk = Math.min(dur, text.length * 0.035);
    const av = h('div', 'av'); av.appendChild(f.c); f.c.className = 'avf'; r.appendChild(av); const body = h('div', 'rb', `<small><i class="sig"><i></i><i></i><i></i><i></i></i>COMMS // ${String(name).toUpperCase()}</small><p></p>`); r.appendChild(body); const p = body.querySelector('p');
    r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); this.game.sfx?.('radio'); this.game.voice?.('firefighter', text);
    this._radioOff?.(); let i = 0, t = 0; const off = (this._radioOff = engine.on((dt, raw) => { t += raw; f.update(raw); const n = Math.min(text.length, Math.floor(t * 40)); if (n > i) { i = n; p.textContent = text.slice(0, i); } if (t > dur) { off(); r.classList.remove('on'); } }));
  }
  cutIn(text, icon, sub) {
    const c = this.cut; c.innerHTML = ''; const band = h('div', 'band'); c.appendChild(band); band.appendChild(h('i', 'hz l')); band.appendChild(h('i', 'hz r'));
    if (icon && ICONS[icon]) { const ic = iconArt(icon, 2 * iconScale(), 'ico cico'); band.appendChild(ic); this._cutIcon = ic; } else this._cutIcon = null;
    band.appendChild(h('div', 'ctxt', `<b class="t3d big gold">${text}</b>${sub ? `<small>${sub}</small>` : ''}`)); c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('cutin');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (this._cutIcon) animIcon(this._cutIcon, t); if (t > 1.6) off(); });
    clearTimeout(this._cutT); this._cutT = setTimeout(() => c.classList.remove('on'), 1500);
  }
  bossTitle(name, sub, dur = 3) { return this.bossIntro(name, sub, dur, true); }
  async bossIntro(name, sub, dur = 3.4, quick) {
    const c = this.center; c.className = 'centercard boss';
    c.innerHTML = `<div class="bhz"></div><small class="bwarn">!! WARNING // PATHOGEN CLASS OMEGA // WARNING !!</small><b>${[...name].map((ch, i) => `<span class="t3d big blood" style="animation-delay:${0.15 + i * 0.07}s">${ch === ' ' ? '&nbsp;' : ch}</span>`).join('')}</b><small class="bsub">${sub}</small><div class="bhz"></div>`;
    void c.offsetWidth; c.classList.add('on');
    this.game.sfx?.('boss_title'); [...name].forEach((_, i) => setTimeout(() => { engine.shake(0.15); this.game.sfx?.('punch_hit', { pitch: 0.5 + i * 0.05, vol: 0.4 }); }, 150 + i * 70));
    await sleep(dur * 1000); c.classList.remove('on'); await sleep(quick ? 0 : 300);
  }
  bossBar(B) {
    this.bossRef = B; this.boss.classList.toggle('on', !!B); if (!B) return;
    this.boss.querySelector('.bname b').textContent = String(B.name || 'UNKNOWN').toUpperCase(); this.boss.querySelector('.bname small').textContent = B.title || ''; this.bossFill = this.boss.querySelector('.fill'); this.bossChipEl = this.boss.querySelector('.chip'); this.bossPips = this.boss.querySelector('.bpips'); this._arm = -1; this._pl = -1; this.bossChip = 1;
    this.boss.querySelector('.segs').innerHTML = '<i></i>'.repeat(19); this.combatT = 5;
  }
  drawBossNuc(c) {
    // nucleus-shaped skull plate: lumpy blood-red nucleus with a pixel skull inside
    const g = c.getContext('2d'), W = 34, H = 30; g.clearRect(0, 0, W, H); const lobes = [[11, 12, 9], [22, 11, 9], [17, 19, 8.5]];
    const ins = (x, y, gr = 0) => lobes.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 <= (r + gr) ** 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const a = ins(x + 0.5, y + 0.5), o = !a && ins(x + 0.5, y + 0.5, 1.1); if (o) { g.fillStyle = C.void; g.fillRect(x, y, 1, 1); continue; } if (!a) continue; const top = !ins(x + 0.5, y - 0.5), bot = !ins(x + 0.5, y + 1.5); const n = (x * 31 + y * 17) % 19; g.fillStyle = top ? '#ffb0b8' : bot ? '#5a0a1a' : n === 0 ? '#8a0a1e' : y < 12 ? '#ff5a6a' : '#d02a40'; g.fillRect(x, y, 1, 1); }
    const sk = SPRITES.skull; if (sk) g.drawImage(sk, Math.round((W - sk.width) / 2), Math.round((H - sk.height) / 2) + 1);
  }
  unlockCard(icon, kicker, title, desc) {
    const c = this.center; c.className = 'centercard unlock'; c.innerHTML = `<div class="ukick"><i class="hz"></i><small>${kicker}</small><i class="hz"></i></div>`; const wrap = h('div', 'uico'); const ic = iconArt(icon, 2 * iconScale(), 'ico'); wrap.appendChild(ic); c.appendChild(wrap);
    c.appendChild(h('b', 't3d big gold', title)); c.appendChild(h('p', '', keyify(desc))); c.appendChild(h('div', 'ugo', '<kbd>E</kbd> ACKNOWLEDGE'));
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('unlock');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; animIcon(ic, t); if ((t > 1 && (input.hit('KeyE') || input.mouse.lp)) || t > 5) { off(); c.classList.remove('on'); } });
  }
  // ---------- notifications ----------
  card(cls, html, life = 4.2) { const n = h('div', 'note ' + cls, html); this.notes.prepend(n); requestAnimationFrame(() => n.classList.add('on')); setTimeout(() => { n.classList.remove('on'); n.classList.add('out'); setTimeout(() => n.remove(), 400); }, life * 1000); while (this.notes.children.length > 4) this.notes.lastChild.remove(); return n; }
  noteDigest(d) {
    const name = ENEMIES[d.type]?.name || d.type, v = d.variant ? `<em class="${d.variant}">${d.variant === 'glow' ? 'GLOWING' : 'ROTTEN'}</em> ` : '';
    const n = this.card('digest' + (d.variant ? ' ' + d.variant : ''), `<header><div><span>DIGESTED</span><b>${v}${name}</b></div></header><ul></ul>`);
    n.querySelector('header').prepend(iconArt(ENEMIES[d.type]?.icon || 'enemy_staph', 1));
    const ul = n.querySelector('ul'); (d.lines || []).forEach((l, i) => { const li = h('li', l.bad ? 'bad' : ''); li.style.animationDelay = 0.25 + i * 0.12 + 's'; li.appendChild(h('span', '', l.text)); ul.appendChild(li); });
    this.game.sfx?.('notify');
  }
  noteMutation(m) {
    if (!m) return; const def = MUTATIONS[m.id]; if (!def) return;
    if (m.isNew) { this.unlockCard(def.icon, `NEW ${def.type.toUpperCase()} MUTATION`, def.name, def.desc + (def.type === 'active' ? ' (Equip in TAB · use with Q/2/3)' : '')); }
    else if (m.upgraded) this.unlockCard(def.icon, 'MUTATION EVOLVED', `${def.name} Lv.${m.lv}`, def.lv[m.lv - 1]);
    else { const n = this.card('mut', `<header><div><span>MUTATION DNA</span><b>${def.name}</b></div></header><div class="prog">${Array.from({ length: 10 }, (_, i) => `<i class="${i < Math.round((m.progress || 0) * 10) ? 'on' : ''}"></i>`).join('')}</div>`); n.querySelector('header').prepend(iconArt(def.icon, 1)); }
  }
  noteWeapon(id) { const w = WEAPONS[id]; if (!w) return; const n = this.card('gunnote', `<header><div><span>WEAPON ACQUIRED</span><b style="color:${hex(w.color)}">${w.name}</b></div></header><p>${w.cls} · ${MODE[w.fire] || ''} · ${w.mag} RDS</p>`, 4.5); const g = gunSprite(id, S.look, { w: 40, h: 15, yaw: 0.3 }), c = h('canvas', 'ngun'); c.width = g.width; c.height = g.height; c.getContext('2d').drawImage(g, 0, 0); c.style.width = g.width * this.px + 'px'; n.querySelector('header').prepend(c); }
  levelUp(l) { const n = this.card('lvl', `<header><div><span>PROMOTION</span><b>LEVEL ${l}</b></div></header><p>+MEMBRANE · +DAMAGE</p>`, 3.5); n.querySelector('header').prepend(iconArt('part_nucleus', 1)); this.game.sfx?.('levelup'); }
  noteTrophy(id) { const T = TROPHIES[id]; if (!T) return; const n = this.card('trophy', `<header><div><span>MEDAL AWARDED</span><b>${T.name}</b></div></header><p>${T.desc}</p>`, 5); n.querySelector('header').prepend(iconArt('trophy_' + id, 1)); this.game.sfx?.('trophy'); }
  toast(icon, text) { const n = this.card('toast', `<span>${text}</span>`, 2); n.prepend(iconArt(icon, 1)); }
  memory(o) {
    const M = MEMORIES[o.n] || { title: 'A Warm Memory', text: 'Something about home...' }; const c = this.center; c.className = 'centercard memory'; c.innerHTML = `<small><i class="dna"></i>MEMORY FRAGMENT<i class="dna"></i></small><b class="t3d big pink">${M.title}</b><p>${M.text}</p><div class="ugo"><kbd>E</kbd> CLOSE</div>`;
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('memory'); let t = 0; const off = engine.on((dt, raw) => { t += raw; if ((t > 1.5 && (input.hit('KeyE') || input.mouse.lp)) || t > 8) { off(); c.classList.remove('on'); } });
  }
  async deathScreen() {
    const c = this.center; c.className = 'centercard death'; c.innerHTML = `<small class="dk">+ MEMBRANE RUPTURE // UNIT DOWN +</small><b>${[...'POPPED!'].map((ch, i) => `<span class="t3d big blood" style="animation-delay:${i * 0.06}s">${ch}</span>`).join('')}</b><small class="ds">MEDEVAC INBOUND · Nurse Mari is on her way...</small><div class="dbar"><i></i></div>`;
    this.show(false); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('death_sting');
    await sleep(2600); c.classList.remove('on'); await sleep(200); this.show(true);
  }
  dispose() {
    this.offTick?.(); this._radioOff?.(); this.unsub.forEach((f) => f()); this.wp.dispose(); this.xh.dispose(); removeEventListener('resize', this._rs);
    document.body.classList.remove('aiming', 'cine'); this.el.remove(); for (const n of this.nodes) n.remove();
  }
}
