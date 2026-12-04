// In-game HUD — lab-industrial. The instruments are real low-poly parts in the HudRig overlay (hud3d.js):
//  · weapon unit (bottom-right): drum counters, magazine of individual rounds, reload / swap mechanics, lamp, tape name
//  · vitals (bottom-left): specimen tube (HP), shield VU meter, level plate + EXP lamps, glucose LCD; vial rack (abilities)
// DOM layer (crisp pixel art via pix.js): pixel reticle (bloom, hit/kill markers, reload bar, LOADOUT hint), specimen-tag
// notes, tape toasts, work-order objective, intercom radio, stencilled sector plates, boss gauge, prompts, lab-report cards,
// shutter transitions. Out of combat the non-essential instruments retract.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, ICONS } from './icons3d.js';
import { HudRig, gunSprite } from './hud3d.js';
import { C, cv, hex, mute, artPx, skin, SPRITES } from './pix.js';
import { Face } from '../gfx/face.js';
import { S, bus } from '../game/state.js';
import { WEAPONS } from '../game/arsenal.js';
import { MUTATIONS, ENEMIES, TROPHIES } from '../game/data.js';
import { ROOMS } from '../world/rooms.js';
import { clamp, damp, rand, ease, TAU } from '../core/math.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const KEYRX = /\b(WASD|SHIFT|SPACE|TAB|ESC|LEFT CLICK|RIGHT CLICK|LMB|RMB|MASH E|E|R|F|X|L|Q|M)\b/g;
export function keyify(t) { return String(t).replace(KEYRX, '<kbd>$1</kbd>'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const MEMORIES = {
  mom_lullaby: { title: 'Mom\'s Lullaby', text: 'Mom hummed to the whole marrow every night. Even the platelets fell asleep.' },
  dad_soup: { title: 'Dad\'s Glucose Soup', text: 'Dad\'s soup was 90% sugar and 10% love. You always asked for seconds.' },
  mom_hug: { title: 'Mama\'s Hug', text: 'You remember Mama wrapping her whole membrane around you during your first thunderstorm heartbeat. "As long as you can hear the heart," she whispered, "you\'re home."' },
  dad_fish: { title: 'Papa\'s Fishing Trip', text: 'Papa once tried to "fish" a glucose crystal out of a capillary with his mustache. He got stuck for six hours. He called it "a strategic rest."' },
};
const MODE = { auto: 'AUTO', semi: 'SEMI', pump: 'PUMP' };
const serial = (id) => { let n = 7; for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) % 9973; return String(n).padStart(4, '0'); };

/** crisp icon: the raw 40px pixel art at a whole-number scale */
export function iconArt(name, scale = 1, cls = 'ico') {
  const c = h('canvas', cls); c.width = c.height = 40; c.style.width = c.style.height = 40 * scale + 'px'; c.dataset.icon = name;
  if (ICONS[name]) c.getContext('2d').drawImage(getIconArt(name, 0), 0, 0); return c;
}
function animIcon(c, t) { const n = c.dataset.icon; if (!n || !ICONS[n]) return; const g = c.getContext('2d'); g.clearRect(0, 0, 40, 40); g.drawImage(getIconArt(n, Math.floor(t * 8)), 0, 0); }
const iconScale = () => (artPx() >= 4 ? 2 : 1);

// ================================================================ RETICLE
// plain, functional pixel reticle: ticks open with bloom; class shapes (brackets for scatterguns, long ticks for marksman,
// drop chevrons for the launcher); X hit markers; segmented reload bar; corner brackets + stencil hint over your own cell.
const XA = 97, XC = 48;
class Crosshair {
  constructor(hud, root) {
    this.hud = hud; const el = (this.el = h('div', 'xhair')); el.innerHTML = `<canvas></canvas><div class="xlab"><span>RELOAD</span><kbd>R</kbd></div><div class="xself"><span>LOADOUT</span><kbd>L</kbd></div>`; root.appendChild(el);
    this.c = el.querySelector('canvas'); this.c.width = this.c.height = XA; this.g = this.c.getContext('2d'); this.lab = el.querySelector('.xlab'); this.self = el.querySelector('.xself');
    this.gap = 4; this.hitT = 0; this.kind = 'hit'; this.dryT = 0; this.selfK = 0; this.t = 0;
    this.unsub = [bus.on('gun:hit', (d) => this.hit(d)), bus.on('gun:fire', () => { this.gap += 2.5; }), bus.on('gun:dry', () => this.dry())];
  }
  layout(px) { this.px = px; this.c.style.width = this.c.style.height = XA * px + 'px'; }
  hit(d) { const k = d?.kill ? 'kill' : d?.crit ? 'crit' : d?.weak ? 'weak' : 'hit'; if (k !== 'kill' && this.kind === 'kill' && this.hitT > 0.15) return; this.kind = k; this.hitT = k === 'kill' ? 0.42 : k === 'weak' ? 0.24 : 0.16; }
  dry() { this.dryT = 0.22; }
  update(dt, on) {
    this.t += dt; this.el.style.display = on ? '' : 'none'; if (!on) return;
    const px = this.px || 2, mx = input.mouse.x, my = input.mouse.y, hud = this.hud, P = hud.game.player, st = hud.rig?.weapon?.st, def = st?.def || WEAPONS.ab_rifle;
    this.el.style.transform = `translate(${Math.round(mx)}px,${Math.round(my)}px)`;
    let tgt = 3; if (P) { const [sx, sy] = hud.project(P.x, P.y); const dist = Math.hypot(mx - sx, my - sy); tgt = clamp((dist * Math.tan(st?.bloom ?? P.gun?.bloom ?? def.spread)) / px, 2, 36); }
    this.gap = damp(this.gap, tgt, 18, dt); this.hitT = Math.max(0, this.hitT - dt); this.dryT = Math.max(0, this.dryT - dt);
    const self = !!P?.hoverSelf; this.selfK = damp(this.selfK, self ? 1 : 0, 16, dt); this.self.classList.toggle('on', self);
    const mag = st?.mag ?? 1, low = st && mag > 0 && mag <= Math.max(1, Math.ceil(def.mag * 0.25)), empty = st && mag <= 0;
    this.lab.classList.toggle('on', !!(empty && !st?.reloading && !self)); const lt = st?.reserve === 0 ? 'NO AMMO' : 'RELOAD'; if (lt !== this._lt) { this._lt = lt; this.lab.querySelector('span').textContent = lt; this.lab.querySelector('kbd').style.display = st?.reserve === 0 ? 'none' : ''; }
    const g = this.g, R = [], c = XC, gp = Math.round(this.gap), sh = this.dryT > 0 ? (Math.floor(this.t * 40) % 2 ? 1 : -1) : 0;
    const main = this.dryT > 0 || empty ? '#e0503f' : low ? C.amber : '#e6e1d3';
    const r = (x, y, w, hh, col = main) => R.push([x + sh, y, w, hh, col]);
    g.clearRect(0, 0, XA, XA);
    if (this.selfK > 0.02) {
      const s = Math.round(7 + this.selfK * 9), L = 4; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = c + sx * s, y = c + sy * s; r(sx < 0 ? x : x - L + 1, y, L, 1, C.amber); r(x, sy < 0 ? y : y - L + 1, 1, L, C.amber); }
      r(c, c, 1, 1, C.amber);
    } else {
      const cls = def.cls;
      if (cls === 'SHOTGUN') { const s = gp + 3, L = 3; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = c + sx * s, y = c + sy * s; r(sx < 0 ? x : x - L + 1, y, L, 1); r(x, sy < 0 ? y : y - L + 1, 1, L); } }
      else if (cls === 'MARKSMAN') { const L = 8, gg = Math.max(2, gp); r(c - gg - L, c, L, 1); r(c + gg + 1, c, L, 1); r(c, c + gg + 1, 1, L); r(c, c - gg - 3, 1, 3); }
      else if (cls === 'LAUNCHER') { r(c - gp - 4, c, 4, 1); r(c + gp + 1, c, 4, 1); for (let i = 0; i < 3; i++) { r(c - 3 + i, c + gp + 3 + i, 1, 1); r(c + 3 - i, c + gp + 3 + i, 1, 1); } r(c, c + gp + 6, 1, 1); }
      else { const L = cls === 'SIDEARM' ? 3 : 4; r(c - gp - L, c, L, 1); r(c + gp + 1, c, L, 1); r(c, c - gp - L, 1, L); r(c, c + gp + 1, 1, L); }
      r(c, c, 1, 1);
      if (st?.reloading) { const n = 12, lit = Math.floor(clamp(st.reloadP) * n + 1e-6), y = c + Math.max(gp, 4) + 7, x0 = c - n; for (let i = 0; i < n; i++) r(x0 + i * 2, y, 1, 2, i < lit ? C.amber : '#43484d'); }
    }
    if (this.hitT > 0) { const kill = this.kind === 'kill', col = kill ? '#e0503f' : this.kind === 'crit' ? C.amber : this.kind === 'weak' ? '#9de06a' : '#ffffff', a0 = 3, a1 = kill ? 7 : 5, show = !kill || Math.floor(this.hitT * 24) % 2 === 0 || this.hitT > 0.3; if (show) for (let k = a0; k <= a1; k++) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { r(c + dx * k, c + dy * k, 1, 1, col); if (kill) r(c + dx * k + (dx > 0 ? -1 : 1), c + dy * k, 1, 1, col); } }
    g.fillStyle = C.void; for (const [x, y, w, hh] of R) g.fillRect(x - 1, y - 1, w + 2, hh + 2);
    for (const [x, y, w, hh, col] of R) { g.fillStyle = col; g.fillRect(x, y, w, hh); }
  }
  dispose() { this.unsub.forEach((f) => f()); this.el.remove(); }
}

// ================================================================ HUD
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
    this.boss.innerHTML = `<div class="bhead"><span class="btape"><b></b></span><small class="btitle"></small><span class="bthreat"><i></i>CONTAINMENT BREACH</span></div>
      <div class="btrack"><i class="chip"></i><i class="fill"></i><span class="segs"></span></div><div class="bpips"></div>`;
    this.talkEl = add(h('div', 'talkp', '<kbd>E</kbd><span>TALK</span>'));
    this.mashEl = add(h('div', 'mashp', '<kbd>E</kbd><div class="mbar"></div>')); this.mBar = this.mashEl.querySelector('.mbar'); this.mBar.innerHTML = '<i></i>'.repeat(10); this.mSegs = [...this.mBar.children];
    this.cut = add(h('div', 'cutin')); this.center = add(h('div', 'centercard')); this.radioEl = add(h('div', 'radio'));
    // instruments (3D) + reticle
    this.rig = new HudRig(this, el); this.xh = new Crosshair(this, root); this.nodes.push(this.xh.el);
    this.prompt = null; this.objText = null;
    this.unsub = [
      bus.on('digested', (d) => this.noteDigest(d)), bus.on('mutation', (m) => this.noteMutation(m)), bus.on('levelup', (l) => this.levelUp(l)),
      bus.on('trophy', (id) => this.noteTrophy(id)), bus.on('saved', () => this.toast(null, 'PROGRESS SAVED')),
      bus.on('gun:fire', (d) => { this.combatT = 4; this.rig.weapon?.onFire(d); }), bus.on('gun:dry', () => this.rig.weapon?.onDry()), bus.on('gun:switch', () => this.rig.weapon?.onSwitch()),
      bus.on('arsenal', (id) => this.noteWeapon(id)),
    ];
    this._rs = () => this.measure(); addEventListener('resize', this._rs); this.measure();
    this.offTick = engine.on((dt, raw) => this.tick(raw));
  }
  measure() {
    const px = (this.px = artPx()); this.rig.layout(px); this.xh.layout(px);
    this.wipe.width = Math.ceil(innerWidth / (px * 2)); this.wipe.height = Math.ceil(innerHeight / (px * 2)); this.slCan.width = Math.ceil(innerWidth / (px * 2)); this.slCan.height = Math.ceil(innerHeight / (px * 2));
    this.drawVig();
  }
  show(on) { this.visible = on; this.el.classList.toggle('hidden', !on); }
  // ---------- per-frame (gameplay; not called while paused) ----------
  update(dt) {
    this.t += dt; const P = this.game.player; if (!P) return;
    this.updatePrompts(dt);
    let near = !!this.bossRef; if (!near) for (const e of this.game.entities) { if (e.team === 'enemy' && e.alive && !e.owner && !e.dead && (e.maxHp || e.hp) && Math.hypot(e.x - P.x, e.y - P.y) < 13) { near = true; break; } }
    if (near || P.hp < P.maxHp * 0.999 || P.shield?.broken || P.shield?.up || P.gun?.reloading || Object.values(P.cds || {}).some((v) => v > 0)) this.combatT = Math.max(this.combatT, near ? 3 : 1.2);
    const lowHp = P.hp < P.maxHp * 0.3 && !P.dead; if (lowHp !== this._lowHp) { this._lowHp = lowHp; this.lowvig.classList.toggle('on', lowHp); }
    this.combatT -= dt; const calm = this.combatT <= 0; if (calm !== this._calm) { this._calm = calm; this.el.classList.toggle('calm', calm); }
    if (this.visible) this.rig.update(dt, P, calm);
    if (this.bossRef) {
      const b = this.bossRef, p = clamp(b.hp / b.maxHp), n = this.bossSegs.length, lit = Math.ceil(p * n - 1e-6);
      this.bossChip = Math.max(p, damp(this.bossChip ?? p, p, 2.5, dt)); const chip = Math.ceil(this.bossChip * n - 1e-6);
      if (lit !== this._bl || chip !== this._bc) { this._bl = lit; this._bc = chip; this.bossSegs.forEach((s, i) => { s.className = i < lit ? 'on' : i < chip ? 'chip' : ''; }); }
      const pl = b.plates || [], a = pl.filter((x) => x.alive).length; if (a !== this._arm || pl.length !== this._pl) { this._arm = a; this._pl = pl.length; this.bossPips.innerHTML = pl.length ? `<span>ARMOR</span>` + pl.map((x) => `<i class="${x.alive ? 'on' : ''}"></i>`).join('') : ''; }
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
    const lit = Math.round(m * 10); if (lit !== this._ml) { this._ml = lit; this.mSegs.forEach((s, i) => s.classList.toggle('on', i < lit)); }
  }
  speedLines(a) { this.slA = Math.max(this.slA, a); }
  drawSpeed() {
    const c = this.slCan, g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (this.slA < 0.02) { c.style.opacity = 0; return; } c.style.opacity = 1;
    const cx = c.width / 2, cy = c.height / 2, R = Math.hypot(cx, cy); g.fillStyle = `rgba(230,225,211,${this.slA * 0.5})`;
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU + rand(-0.03, 0.03), r0 = R * rand(0.55, 0.8), w = rand(0.004, 0.009); g.beginPath(); g.moveTo(cx + Math.cos(a - w) * R * 1.1, cy + Math.sin(a - w) * R * 1.1); g.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a + w) * R * 1.1, cy + Math.sin(a + w) * R * 1.1); g.fill(); }
  }
  // dithered pixel vignettes (hit flash + persistent low-HP pulse) — hard ordered dither, no soft alpha
  drawVig() {
    const px = this.px || 2, W = Math.ceil(innerWidth / (px * 2)), H = Math.ceil(innerHeight / (px * 2)), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (const [c, col, k] of [[this.vig, [168, 30, 24], 0.58], [this.lowvig, [122, 20, 16], 0.5]]) {
      c.width = W; c.height = H; const g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = (x / W - 0.5) * 2, dy = (y / H - 0.5) * 2, r = Math.max(0, Math.max(Math.abs(dx) * 0.9, Math.abs(dy)) - k) / (1.05 - k), th = (B[(y % 4) * 4 + (x % 4)] + 0.5) / 16; if (r > th) { const o = (y * W + x) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = r > th + 0.4 ? 220 : 150; } }
      g.putImageData(id, 0, 0);
    }
  }
  damageFlash() { this.vig.classList.remove('on'); void this.vig.offsetWidth; this.vig.classList.add('on'); this.combatT = Math.max(this.combatT, 3); }
  flash(color = '#fff', dur = 0.4) { const f = this.flashEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${dur}s steps(${Math.max(3, Math.round(dur * 12))})`; f.style.opacity = 0; }
  fadeFrom(sec = 1.5, color = '#0c0d0e') { const f = this.fadeEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 0; }
  fadeTo(sec = 1, color = '#0c0d0e') { const f = this.fadeEl; f.style.background = color; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 1; return sleep(sec * 1000); }
  letterbox(on) { this.letterboxed = on; this.lbT.classList.toggle('on', on); this.lbB.classList.toggle('on', on); this.show(!on); }
  // ---------- blast-shutter transitions: steel slats with a hazard-striped leading edge ----------
  transition(on, dir = 'R') {
    this.wipeMode = dir === 'fade' ? 'fade' : 'wipe'; if (this.wipeMode === 'fade') return on ? this.fadeTo(0.6) : (this.fadeFrom(0.8), sleep(300));
    this.wipeDir = { L: 'L', R: 'R', U: 'U', D: 'D' }[dir] || 'R'; this.wipeTarget = on ? 1 : 2; if (on) this.wipeS = 0; this.game.sfx?.('transition_whoosh');
    return new Promise((r) => { this.wipeDone = r; });
  }
  drawWipe(dt) {
    const c = this.wipe, g = this.wipeG; if (this.wipeTarget == null && (this.wipeS === 0 || this.wipeS >= 2)) { if (c.style.opacity !== '0') { g.clearRect(0, 0, c.width, c.height); c.style.opacity = 0; } return; }
    c.style.opacity = 1; const tgt = this.wipeTarget ?? this.wipeS; this.wipeS = Math.min(tgt, this.wipeS + dt * 2.4);
    if (this.wipeS >= tgt && this.wipeDone) { const f = this.wipeDone; this.wipeDone = null; this.wipeTarget = this.wipeS >= 2 ? null : this.wipeTarget; setTimeout(f, tgt === 1 ? 60 : 0); if (this.wipeS >= 2) this.wipeS = 2; }
    const W = c.width, H = c.height, s = this.wipeS, d = this.wipeDir, horiz = d === 'L' || d === 'R', L = horiz ? W : H, M = horiz ? H : W;
    const lead = ease.inOut(clamp(s)) * (L + 14), tail = ease.inOut(clamp(s - 1)) * (L + 14);
    g.clearRect(0, 0, W, H);
    // a = closed region [p0, p1] along the travel axis (in canvas px from the leading side)
    const p0 = Math.max(0, tail - 7), p1 = Math.min(L + 7, lead);
    const rect = (q0, q1, m0, m1, col) => { if (q1 <= q0) return; g.fillStyle = col; const a0 = Math.floor(q0), a1 = Math.ceil(q1); if (d === 'R') g.fillRect(L - a1, m0, a1 - a0, m1 - m0); else if (d === 'L') g.fillRect(a0, m0, a1 - a0, m1 - m0); else if (d === 'U') g.fillRect(m0, L - a1, m1 - m0, a1 - a0); else g.fillRect(m0, a0, m1 - m0, a1 - a0); };
    if (p1 > p0) {
      rect(p0, p1, 0, M, '#26292c');
      for (let m = 0; m < M; m += 6) { rect(p0, p1, m, m + 1, '#16181a'); rect(p0, p1, m + 1, m + 2, '#43484d'); }
      // hazard band on the moving edge(s)
      const band = (e, dirn) => { for (let k = 0; k < 6; k++) for (let m = 0; m < M; m++) { const q = e - dirn * k; if (q < p0 || q > p1) continue; rect(q - 1, q, m, m + 1, (m + k) % 8 < 4 ? C.hz : '#16181a'); } rect(e - dirn * 6 - (dirn > 0 ? 1 : 0), e - dirn * 6 + (dirn > 0 ? 0 : 1), 0, M, C.void); };
      band(p1, 1); if (s > 1) band(p0 + 7, -1);
      rect(p1, p1 + 1, 0, M, C.void);
    }
  }
  // ---------- text overlays ----------
  hint(text, dur = 4) { const e = this.hintEl; e.innerHTML = `<span>${keyify(text)}</span>`; evenW(e); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_hover', { pitch: 0.8 }); }
  objective(text, dur) {
    const e = this.objEl; clearTimeout(this._objT);
    if (text) { e.innerHTML = `<header><b>WORK ORDER</b><em>WO-${serial(text)}</em></header><span>${keyify(text)}</span><i class="stamp"></i>`; e.className = 'objective on'; this.objText = text; if (!e.dataset.skinned) skin(e, 'paper', { seed: 'wo', lines: 0, screws: false }); if (dur) this._objT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_click', { pitch: 0.7 }); }
    else if (this.objText) { e.classList.add('done'); e.querySelector('.stamp').textContent = 'DONE'; this.objText = null; this._objT = setTimeout(() => e.classList.remove('on', 'done'), 1800); }
  }
  caption(text, dur = 3) { const e = this.capEl; e.textContent = text; evenW(e); e.classList.add('on'); clearTimeout(this._capT); this._capT = setTimeout(() => e.classList.remove('on'), dur * 1000); }
  // stencilled sector plate + typed CRT line
  areaTitle(def) {
    if (!def?.name || def.noTitle) return; if (def.id === this._lastArea) return; this._lastArea = def.id; const big = !S.flags['seen_' + def.id];
    const ids = Object.keys(ROOMS), op = String(ids.indexOf(def.id) + 1).padStart(2, '0'), reg = { bloodstream: 'BLOODSTREAM', crossroads: 'CROSSROADS', intro: 'MARROW' }[def.region] || 'FIELD';
    const status = def.boss ? 'CONTAINMENT BREACH' : (def.glowChance || def.rotChance) ? 'CONTAMINATED' : 'NOMINAL';
    const e = this.areaEl; e.className = 'area'; e.innerHTML = `<div class="aplate"><div class="ahead"><i class="hz"></i><span>SECTOR ${op} // ${reg}</span><i class="hz"></i></div><b>${esc(def.name.toUpperCase())}</b></div><div class="acrt"><span></span><i></i></div>`;
    const plate = e.querySelector('.aplate'); skin(plate, 'steel', { seed: def.id, inset: 3 });
    const line = `> GRID ${serial(def.id)}-${def.id.toUpperCase().slice(0, 6)}  STATUS: ${status}`, sp = e.querySelector('.acrt span');
    clearTimeout(this._areaT); clearTimeout(this._areaT0); this._areaOff?.();
    this._areaT0 = setTimeout(() => { e.classList.add('on'); if (big) this.game.sfx?.('area_title'); let t = 0; const off = (this._areaOff = engine.on((dt, raw) => { t += raw; const n = Math.min(line.length, Math.floor(Math.max(0, t - 0.45) * 40)); sp.textContent = line.slice(0, n); if (n >= line.length) off(); })); }, 700);
    this._areaT = setTimeout(() => e.classList.add('off'), 4400);
  }
  chapterCard(title, sub) {
    const c = this.center; c.className = 'centercard chapter'; c.innerHTML = `<div class="cplate"><div class="chz"></div><small>FIELD DISPATCH</small><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}<div class="chz"></div></div>`;
    skin(c.querySelector('.cplate'), 'enamel', { seed: 'ch' + title }); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('chapter'); clearTimeout(this._cT); this._cT = setTimeout(() => c.classList.remove('on'), 4600);
  }
  // intercom: speaker grille, tiny green CRT with the caller, name on tape, phosphor text
  radio(name, text, dur = 6) {
    const r = this.radioEl; r.innerHTML = ''; const f = new Face({ size: 96, brows: true, browThick: 1.4, eyeSize: 0.85, eyeGap: 1.1, ink: '#1a0606', cheeks: '#ff6a5a' }); f.set('determined'); f.talk = Math.min(dur, text.length * 0.035);
    const av = h('div', 'av'); av.appendChild(f.c); f.c.className = 'avf'; r.appendChild(av);
    const body = h('div', 'rb', `<header><span class="tape">${esc(String(name).toUpperCase())}</span><em>CH-04</em><i class="sig"><i></i><i></i><i></i><i></i></i></header><p></p>`); r.appendChild(body); r.appendChild(h('div', 'grille')); const p = body.querySelector('p');
    if (!r.dataset.skinned) skin(r, 'steel', { seed: 'radio' });
    r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); this.game.sfx?.('radio'); this.game.voice?.('firefighter', text);
    this._radioOff?.(); let i = 0, t = 0; const off = (this._radioOff = engine.on((dt, raw) => { t += raw; f.update(raw); const n = Math.min(text.length, Math.floor(t * 40)); if (n > i) { i = n; p.textContent = text.slice(0, i); } if (t > dur) { off(); r.classList.remove('on'); } }));
  }
  // hazard band with a stencil plate
  cutIn(text, icon, sub) {
    const c = this.cut; c.innerHTML = ''; const band = h('div', 'band'); c.appendChild(band);
    const plate = h('div', 'cplate'); band.appendChild(plate);
    if (icon && ICONS[icon]) { const w = h('div', 'cwin'); const ic = iconArt(icon, iconScale(), 'ico cico'); w.appendChild(ic); plate.appendChild(w); this._cutIcon = ic; } else this._cutIcon = null;
    plate.appendChild(h('div', 'ctxt', `<b>${esc(text)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`)); skin(plate, 'dark', { seed: 'cut' + text });
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('cutin');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (this._cutIcon) animIcon(this._cutIcon, t); if (t > 1.6) off(); });
    clearTimeout(this._cutT); this._cutT = setTimeout(() => c.classList.remove('on'), 1500);
  }
  bossTitle(name, sub, dur = 3) { return this.bossIntro(name, sub, dur, true); }
  async bossIntro(name, sub, dur = 3.4, quick) {
    const c = this.center; c.className = 'centercard boss';
    c.innerHTML = `<div class="bhz"></div><div class="bplate"><small class="bwarn"><i></i>CONTAINMENT BREACH<i></i></small><b>${[...name].map((ch, i) => `<span style="animation-delay:${0.15 + i * 0.06}s">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</b><small class="bsub">${esc(sub)}</small></div><div class="bhz"></div>`;
    skin(c.querySelector('.bplate'), 'alarm', { seed: 'boss' + name, inset: 3 });
    void c.offsetWidth; c.classList.add('on');
    this.game.sfx?.('boss_title'); [...name].forEach((_, i) => setTimeout(() => { engine.shake(0.15); this.game.sfx?.('punch_hit', { pitch: 0.5 + i * 0.05, vol: 0.4 }); }, 150 + i * 60));
    await sleep(dur * 1000); c.classList.remove('on'); await sleep(quick ? 0 : 300);
  }
  bossBar(B) {
    this.bossRef = B; this.boss.classList.toggle('on', !!B); if (!B) return;
    if (!this.boss.dataset.skinned) skin(this.boss, 'steel', { seed: 'bossbar' });
    this.boss.querySelector('.btape b').textContent = String(B.name || 'UNKNOWN').toUpperCase(); this.boss.querySelector('.btitle').textContent = (B.title || '').toUpperCase();
    this.bossPips = this.boss.querySelector('.bpips'); this._arm = -1; this._pl = -1; this.bossChip = 1; this._bl = -1;
    const segs = this.boss.querySelector('.segs'); segs.innerHTML = '<i></i>'.repeat(40); this.bossSegs = [...segs.children]; this.combatT = 5;
  }
  // lab report: specimen window, typed name, rubber stamp
  unlockCard(icon, kicker, title, desc) {
    const c = this.center; c.className = 'centercard unlock'; c.innerHTML = '';
    const sheet = h('div', 'sheet'); c.appendChild(sheet);
    sheet.innerHTML = `<header><b>LAB REPORT</b><em>No. ${serial(title)}</em></header><small class="ukick">${esc(kicker)}</small>`;
    const row = h('div', 'urow'); sheet.appendChild(row); const win = h('div', 'uwin'); const ic = iconArt(icon, iconScale(), 'ico'); win.appendChild(ic); row.appendChild(win);
    row.appendChild(h('div', 'utxt', `<b>${esc(title)}</b><p>${keyify(esc(desc))}</p>`)); sheet.appendChild(h('i', 'stamp', 'ISOLATED'));
    sheet.appendChild(h('div', 'ugo', '<kbd>E</kbd><span>ACKNOWLEDGE</span>')); skin(sheet, 'paper', { seed: 'lab' + title, lines: 6, screws: false });
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('unlock');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; animIcon(ic, t); if ((t > 1 && (input.hit('KeyE') || input.mouse.lp)) || t > 5) { off(); c.classList.remove('on'); } });
  }
  // ---------- notifications: specimen tags + tape toasts ----------
  card(cls, html, life = 4.2) {
    const n = h('div', 'note ' + cls, html); this.notes.prepend(n); skin(n, cls.includes('toast') ? 'paper' : 'manila', { seed: cls + Math.floor(Math.random() * 6), hole: cls.includes('toast') ? false : true, screws: false, lines: 0 });
    requestAnimationFrame(() => n.classList.add('on')); setTimeout(() => { n.classList.remove('on'); n.classList.add('out'); setTimeout(() => n.remove(), 400); }, life * 1000); while (this.notes.children.length > 4) this.notes.lastChild.remove(); return n;
  }
  noteDigest(d) {
    const name = ENEMIES[d.type]?.name || d.type, v = d.variant ? `<em class="${d.variant}">${d.variant === 'glow' ? 'GLOWING' : 'ROTTEN'}</em> ` : '';
    const n = this.card('digest' + (d.variant ? ' ' + d.variant : ''), `<header><div><span>SPECIMEN DIGESTED</span><b>${v}${esc(name)}</b></div></header><ul></ul>`);
    n.querySelector('header').prepend(this.tagIcon(ENEMIES[d.type]?.icon || 'enemy_staph'));
    const ul = n.querySelector('ul'); (d.lines || []).forEach((l, i) => { const li = h('li', l.bad ? 'bad' : ''); li.style.animationDelay = 0.25 + i * 0.12 + 's'; li.appendChild(h('span', '', esc(l.text))); ul.appendChild(li); });
    this.game.sfx?.('notify');
  }
  tagIcon(name) { const w = h('div', 'tico'); w.appendChild(iconArt(name, 1)); return w; }
  noteMutation(m) {
    if (!m) return; const def = MUTATIONS[m.id]; if (!def) return;
    if (m.isNew) { this.unlockCard(def.icon, `NEW ${def.type.toUpperCase()} MUTATION ISOLATED`, def.name, def.desc + (def.type === 'active' ? ' (Equip in TAB · use with Q/2/3)' : '')); }
    else if (m.upgraded) this.unlockCard(def.icon, 'MUTATION EVOLVED', `${def.name} Lv.${m.lv}`, def.lv[m.lv - 1]);
    else { const n = this.card('mut', `<header><div><span>DNA SAMPLE</span><b>${esc(def.name)}</b></div></header><div class="prog">${Array.from({ length: 10 }, (_, i) => `<i class="${i < Math.round((m.progress || 0) * 10) ? 'on' : ''}"></i>`).join('')}</div>`); n.querySelector('header').prepend(this.tagIcon(def.icon)); }
  }
  noteWeapon(id) { const w = WEAPONS[id]; if (!w) return; const n = this.card('gunnote', `<header><div><span>WEAPON ISSUED</span><b>${esc(w.name)}</b></div></header><p>${w.cls} · ${MODE[w.fire] || ''} · ${w.mag} RDS</p>`, 4.5); const g = gunSprite(id, S.look, { w: 40, h: 15, yaw: 0.3 }), c = h('canvas', 'ngun'); c.width = g.width; c.height = g.height; c.getContext('2d').drawImage(g, 0, 0); c.style.width = g.width * this.px + 'px'; const wr = h('div', 'tico gun'); wr.appendChild(c); n.querySelector('header').prepend(wr); }
  levelUp(l) { const n = this.card('lvl', `<header><div><span>PROMOTION</span><b>LEVEL ${l}</b></div></header><p>+MEMBRANE · +DAMAGE</p>`, 3.5); n.querySelector('header').prepend(this.tagIcon('part_nucleus')); this.game.sfx?.('levelup'); }
  noteTrophy(id) { const T = TROPHIES[id]; if (!T) return; const n = this.card('trophy', `<header><div><span>COMMENDATION</span><b>${esc(T.name)}</b></div></header><p>${esc(T.desc)}</p>`, 5); n.querySelector('header').prepend(this.tagIcon('trophy_' + id)); this.game.sfx?.('trophy'); }
  toast(icon, text) { this.card('toast', `<span>${esc(text)}</span>`, 2); }
  memory(o) {
    const M = MEMORIES[o.n] || { title: 'A Warm Memory', text: 'Something about home...' }; const c = this.center; c.className = 'centercard memory';
    c.innerHTML = `<div class="sheet"><small>MEMORY FRAGMENT · RECOVERED</small><b>${esc(M.title)}</b><p>${esc(M.text)}</p><div class="ugo"><kbd>E</kbd><span>CLOSE</span></div></div>`; skin(c.querySelector('.sheet'), 'paper', { seed: 'mem' + o.n, lines: 7, screws: false });
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('memory'); let t = 0; const off = engine.on((dt, raw) => { t += raw; if ((t > 1.5 && (input.hit('KeyE') || input.mouse.lp)) || t > 8) { off(); c.classList.remove('on'); } });
  }
  // vital-signs monitor: trace goes flat, red stencil, medevac progress
  async deathScreen() {
    const c = this.center; c.className = 'centercard death';
    c.innerHTML = `<div class="mon"><header><span>VITAL SIGNS</span><em>BED 04</em></header><canvas class="ekg"></canvas><b>SIGNAL LOST</b><small>MEMBRANE RUPTURE // UNIT DOWN</small></div><div class="dfoot"><span>MEDEVAC INBOUND · NURSE MARI EN ROUTE</span><div class="dbar">${'<i></i>'.repeat(16)}</div></div>`;
    skin(c.querySelector('.mon'), 'crt', { seed: 'ekg', bezel: 4 });
    const cvs = c.querySelector('.ekg'), W = 120, H = 30; cvs.width = W; cvs.height = H; cvs.style.width = W * this.px + 'px'; cvs.style.height = H * this.px + 'px'; const g = cvs.getContext('2d'), segs = [...c.querySelectorAll('.dbar i')];
    this.show(false); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('death_sting');
    let t = 0; const off = engine.on((dt, raw) => {
      t += raw; g.clearRect(0, 0, W, H); const head = Math.min(W, Math.floor(t * 90));
      for (let x = 0; x < head; x++) { const beat = x < 50 ? ((x % 25) >= 10 && (x % 25) < 14 ? [-2, -9, 7, 0][(x % 25) - 10] : 0) : 0; const y = Math.round(H / 2 + beat); g.fillStyle = x > head - 3 ? '#e6fff0' : x < 50 ? C.crt2 : '#e86a5a'; g.fillRect(x, y, 1, 1); }
      const p = clamp((t - 0.6) / 1.9); segs.forEach((s, i) => s.classList.toggle('on', i < Math.floor(p * 16))); if (t > 2.6) off();
    });
    await sleep(2600); off(); c.classList.remove('on'); await sleep(200); this.show(true);
  }
  dispose() {
    this.offTick?.(); this._radioOff?.(); this._areaOff?.(); this.unsub.forEach((f) => f()); this.rig.dispose(); this.xh.dispose(); removeEventListener('resize', this._rs);
    document.body.classList.remove('aiming', 'cine'); this.el.remove(); for (const n of this.nodes) n.remove();
  }
}
