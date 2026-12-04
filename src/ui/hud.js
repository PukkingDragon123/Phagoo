// In-game HUD — round 4, light lab + Hollow-Knight restraint. Show less, make what's left iconic.
//  · VITALS (top-left, hud3d.js Vitals): digest vacuole (vessel) + granule masks + glucose vesicle counter + shield sliver
//    + mutation sockets (combat only). Hand-pixeled on one crisp canvas.
//  · RETICLE: plain pixel reticle with the magazine readout riding beside it (count + slim bar, reload fill, RELOAD tag).
//  · Everything else is floating pixel text with an ink outline (no plates): hints, objective line, prompts, area titles,
//    chapter titles, captions, radio. Cards (skill / lab report / memory / death) are pale enamel & paper.
// Public API is unchanged (story / chapter code calls hint, objective, areaTitle, chapterCard, radio, cutIn, bossIntro,
// bossBar, unlockCard, memory, deathScreen, letterbox, transition, flash, fadeFrom/To, …).
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, getIconSprite, ICONS } from './icons3d.js';
import { Vitals, gunSprite, hudDigits } from './hud3d.js';
import { C, cv, artPx, skin, SPRITES, DIG4, DIG3, outline } from './pix.js';
import { Face } from '../gfx/face.js';
import * as ST from '../game/state.js';
import { S, bus } from '../game/state.js';
import * as ARS from '../game/arsenal.js';
import { MUTATIONS, ENEMIES, TROPHIES } from '../game/data.js';
import * as DATA from '../game/data.js';
import { ROOMS } from '../world/rooms.js';
import { clamp, damp, rand, ease, TAU } from '../core/math.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const KEYRX = /\b(WASD|SHIFT|SPACE|TAB|ESC|LEFT CLICK|RIGHT CLICK|LMB|RMB|MASH E|E|R|F|X|L|Q|M|C)\b/g;
export function keyify(t) { return String(t).replace(KEYRX, '<kbd>$1</kbd>'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const MEMORIES = {
  mom_lullaby: { title: 'Mom\'s Lullaby', text: 'Mom hummed to the whole marrow every night. Even the platelets fell asleep.' },
  dad_soup: { title: 'Dad\'s Glucose Soup', text: 'Dad\'s soup was 90% sugar and 10% love. You always asked for seconds.' },
  mom_hug: { title: 'Mama\'s Hug', text: 'You remember Mama wrapping her whole membrane around you during your first thunderstorm heartbeat. "As long as you can hear the heart," she whispered, "you\'re home."' },
  dad_fish: { title: 'Papa\'s Fishing Trip', text: 'Papa once tried to "fish" a glucose crystal out of a capillary with his mustache. He got stuck for six hours. He called it "a strategic rest."' },
};
// permanent skills (state.js SKILLS / grantSkill → bus 'skill'); SYSTEMS may export SKILL_INFO with the final wording
export const SKILL_TEXT = {
  dash: { name: 'Membrane Dash', kick: 'NEW SKILL', desc: 'Tap SHIFT to burst forward. Nothing can touch you mid-dash.', icon: 'skill_dash' },
  breaker: { name: 'Clot Breaker', kick: 'NEW SKILL', desc: 'Hold RMB until your fist is fully charged, then let go: clots and membrane barriers shatter.', icon: 'skill_breaker' },
  acid: { name: 'Acid Rounds', kick: 'NEW SKILL', desc: 'Your antibody rounds now carry lysosome acid. Fat walls melt under fire.', icon: 'skill_acid' },
  pressure: { name: 'Pressure Grip', kick: 'NEW SKILL', desc: 'Grip the flow. Swim straight up strong currents that used to sweep you away.', icon: 'skill_pressure' },
  phase: { name: 'Phase Membrane', kick: 'NEW SKILL', desc: 'Dash through shimmering phase-membranes as if they were water.', icon: 'skill_phase' },
};
const skillInfo = (id) => { const x = DATA.SKILL_INFO?.[id] || ST.SKILL_INFO?.[id] || {}, d = SKILL_TEXT[id] || { name: id, kick: 'NEW SKILL', desc: '', icon: 'skill_' + id }; return { ...d, ...x, icon: x.icon || d.icon }; };
export const REGION_NAMES = { intro: 'The Warm Current', bloodstream: 'The Bloodstream', crossroads: 'The Crossroads' };
export const regionName = (r) => ST.REGIONS?.[r]?.name || ROOMS.__regions?.[r]?.name || REGION_NAMES[r] || String(r || 'Uncharted').replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** crisp icon: the raw 40px pixel art at a whole-number scale */
export function iconArt(name, scale = 1, cls = 'ico') {
  const c = h('canvas', cls); c.width = c.height = 40; c.style.width = c.style.height = 40 * scale + 'px'; c.dataset.icon = name;
  if (ICONS[name]) c.getContext('2d').drawImage(getIconArt(name, 0), 0, 0); return c;
}
function animIcon(c, t) { const n = c.dataset.icon; if (!n || !ICONS[n]) return; const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false; g.drawImage(getIconArt(n, Math.floor(t * 8)), 0, 0, c.width, c.height); }
const iconScale = () => (artPx() >= 4 ? 2 : 1);

// ================================================================ RETICLE + magazine readout
const XA = 97, XC = 48;
class Crosshair {
  constructor(hud, root) {
    this.hud = hud; const el = (this.el = h('div', 'xhair')); el.innerHTML = `<canvas></canvas><div class="xlab"><span>RELOAD</span><kbd>R</kbd></div><div class="xself"><span>GENOME</span><kbd>L</kbd></div>`; root.appendChild(el);
    this.c = el.querySelector('canvas'); this.c.width = this.c.height = XA; this.g = this.c.getContext('2d'); this.lab = el.querySelector('.xlab'); this.self = el.querySelector('.xself');
    this.gap = 4; this.hitT = 0; this.kind = 'hit'; this.dryT = 0; this.selfK = 0; this.t = 0; this.fireT = 0; this.reloadedT = 0;
    this.unsub = [bus.on('gun:hit', (d) => this.hit(d)), bus.on('gun:fire', () => { this.gap += 2.5; this.fireT = 0.06; }), bus.on('gun:dry', () => this.dry()), bus.on('gun:reloaded', () => { this.reloadedT = 0.3; })];
  }
  layout(px) { this.px = px; this.c.style.width = this.c.style.height = XA * px + 'px'; }
  hit(d) { const k = d?.kill ? 'kill' : d?.crit ? 'crit' : d?.weak ? 'weak' : 'hit'; if (k !== 'kill' && this.kind === 'kill' && this.hitT > 0.15) return; this.kind = k; this.hitT = k === 'kill' ? 0.42 : k === 'weak' ? 0.24 : 0.16; }
  dry() { this.dryT = 0.22; }
  update(dt, on) {
    this.t += dt; this.el.style.display = on ? '' : 'none'; if (!on) return;
    const px = this.px || 2, mx = input.mouse.x, my = input.mouse.y, hud = this.hud, P = hud.game.player, G = P?.gun, armed = G ? G.armed !== false : false;
    const def = G?.def || ARS.WEAPONS?.ab_rifle || { spread: 0.04, mag: 30 };
    this.el.style.transform = `translate(${Math.round(mx)}px,${Math.round(my)}px)`;
    let tgt = 3; if (P) { const [sx, sy] = hud.project(P.x, P.y); const dist = Math.hypot(mx - sx, my - sy); tgt = clamp((dist * Math.tan(G?.bloom ?? def.spread ?? 0.04)) / px, 2, 36); }
    this.gap = damp(this.gap, tgt, 18, dt); this.hitT = Math.max(0, this.hitT - dt); this.dryT = Math.max(0, this.dryT - dt); this.fireT = Math.max(0, this.fireT - dt); this.reloadedT = Math.max(0, this.reloadedT - dt);
    const self = !!P?.hoverSelf; this.selfK = damp(this.selfK, self ? 1 : 0, 16, dt); this.self.classList.toggle('on', self);
    const magMax = G?.magMax ?? def.mag ?? 30, mag = armed ? clamp(Math.round(G?.mag ?? magMax), 0, magMax) : 0, reloading = !!G?.reloading;
    const low = armed && mag > 0 && mag <= Math.max(1, Math.ceil(magMax * 0.25)), empty = armed && mag <= 0;
    this.lab.classList.toggle('on', !!(empty && !reloading && !self));
    const g = this.g, R = [], c = XC, gp = Math.round(this.gap), sh = this.dryT > 0 ? (Math.floor(this.t * 40) % 2 ? 1 : -1) : 0;
    const main = this.dryT > 0 || empty ? '#e8604c' : '#fbf8ef';
    const r = (x, y, w, hh, col = main) => R.push([x + sh, y, w, hh, col]);
    g.clearRect(0, 0, XA, XA);
    if (this.selfK > 0.02) {
      const s = Math.round(7 + this.selfK * 9), L = 4; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = c + sx * s, y = c + sy * s; r(sx < 0 ? x : x - L + 1, y, L, 1, '#f8d58a'); r(x, sy < 0 ? y : y - L + 1, 1, L, '#f8d58a'); }
      r(c, c, 1, 1, '#f8d58a');
    } else {
      const L = 4; r(c - gp - L, c, L, 1); r(c + gp + 1, c, L, 1); r(c, c - gp - L, 1, L); r(c, c + gp + 1, 1, L); r(c, c, 1, 1);
    }
    if (this.hitT > 0) { const kill = this.kind === 'kill', col = kill ? '#e8604c' : this.kind === 'crit' ? '#f8d58a' : this.kind === 'weak' ? '#bfe2cf' : '#ffffff', a0 = 3, a1 = kill ? 7 : 5, show = !kill || Math.floor(this.hitT * 24) % 2 === 0 || this.hitT > 0.3; if (show) for (let k = a0; k <= a1; k++) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { r(c + dx * k, c + dy * k, 1, 1, col); if (kill) r(c + dx * k + (dx > 0 ? -1 : 1), c + dy * k, 1, 1, col); } }
    g.fillStyle = C.void; for (const [x, y, w, hh] of R) g.fillRect(x - 1, y - 1, w + 2, hh + 2);
    for (const [x, y, w, hh, col] of R) { g.fillStyle = col; g.fillRect(x, y, w, hh); }
    // magazine readout: count + slim bar, riding beside the reticle (lower right)
    if (armed && this.selfK < 0.5) {
      const ox = c + Math.max(gp, 3) + 7, oy = c + 5, bw = 15;
      const col = empty || this.dryT > 0 ? '#e8604c' : low ? '#f8d58a' : this.reloadedT > 0 ? '#ffffff' : '#f4f1e8';
      if (!reloading) { const d = hudDigits(String(mag), DIG4, col); g.drawImage(d, ox - 1, oy - 1 - (this.fireT > 0 ? 1 : 0)); }
      else { const d = hudDigits('--', DIG4, '#f8d58a'); g.drawImage(d, ox - 1, oy - 1); }
      const by = oy + 9; g.fillStyle = C.void; g.fillRect(ox - 1, by - 1, bw + 2, 4);
      g.fillStyle = 'rgba(29,34,38,0.6)'; g.fillRect(ox, by, bw, 2);
      if (reloading) { g.fillStyle = '#e8a42a'; g.fillRect(ox, by, Math.round(bw * clamp(G.reloadP ?? 0)), 2); }
      else { const k = magMax ? mag / magMax : 0, w = Math.round(bw * k); g.fillStyle = col; g.fillRect(ox, by, w, 2); if (w > 0) { g.fillStyle = empty ? '#a8362b' : low ? '#c9780f' : '#c3cdc8'; g.fillRect(ox, by + 1, w, 1); } }
    }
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
    this.boss.innerHTML = `<div class="bhead"><b class="bname"></b><small class="btitle"></small></div><div class="btrack"><span class="segs"></span></div><div class="bpips"></div>`;
    this.talkEl = add(h('div', 'talkp', '<kbd>E</kbd><span>TALK</span>'));
    this.mashEl = add(h('div', 'mashp', '<kbd>E</kbd><div class="mbar"></div>')); this.mBar = this.mashEl.querySelector('.mbar'); this.mBar.innerHTML = '<i></i>'.repeat(10); this.mSegs = [...this.mBar.children];
    this.cut = add(h('div', 'cutin')); this.center = add(h('div', 'centercard')); this.radioEl = add(h('div', 'radio'));
    // vitals (granules / vacuole / glucose) + reticle
    this.rig = this.vitals = new Vitals(this, el); this.xh = new Crosshair(this, root); this.nodes.push(this.xh.el);
    this.prompt = null; this.objText = null; this.shade = null;
    this.unsub = [
      bus.on('digested', (d) => this.noteDigest(d)), bus.on('mutation', (m) => this.noteMutation(m)), bus.on('levelup', (l) => this.levelUp(l)),
      bus.on('trophy', (id) => this.noteTrophy(id)), bus.on('saved', () => this.toast(null, 'PROGRESS SAVED')),
      bus.on('gun:fire', () => { this.combatT = 4; }),
      bus.on('skill', (id) => this.skillCard(id)), bus.on('bench', () => this.benchRest()),
      bus.on('mask:lost', () => { this.combatT = Math.max(this.combatT, 3); }),
      bus.on('shade:drop', (d) => { this.shade = d; }), bus.on('shade:recover', (d) => { this.shade = null; this.shadeRecovered(d); }),
    ];
    this._rs = () => this.measure(); addEventListener('resize', this._rs); this.measure();
    this.offTick = engine.on((dt, raw) => this.tick(raw));
  }
  measure() {
    const px = (this.px = artPx()); this.vitals.layout(px); this.xh.layout(px);
    this.wipe.width = Math.ceil(innerWidth / (px * 2)); this.wipe.height = Math.ceil(innerHeight / (px * 2)); this.slCan.width = Math.ceil(innerWidth / (px * 2)); this.slCan.height = Math.ceil(innerHeight / (px * 2));
    this.drawVig();
  }
  show(on) { this.visible = on; this.el.classList.toggle('hidden', !on); }
  // ---------- per-frame (gameplay; not called while paused) ----------
  update(dt) {
    this.t += dt; const P = this.game.player; if (!P) return;
    this.updatePrompts(dt);
    let near = !!this.bossRef; if (!near) for (const e of this.game.entities) { if (e.team === 'enemy' && e.alive && !e.owner && !e.dead && (e.maxHp || e.hp) && Math.hypot(e.x - P.x, e.y - P.y) < 13) { near = true; break; } }
    if (near || P.shield?.broken || P.shield?.up || P.gun?.reloading || P.focusing || Object.values(P.cds || {}).some((v) => v > 0)) this.combatT = Math.max(this.combatT, near ? 3 : 1.2);
    const masks = P.masks ?? Math.ceil((P.hp / (P.maxHp || 1)) * 5 - 1e-6), lowHp = masks <= 1 && !P.dead; if (lowHp !== this._lowHp) { this._lowHp = lowHp; this.el.classList.toggle('lowhp', lowHp); } // the engine pulses its own vignette (player.lowMaskFx); no second overlay
    this.combatT -= dt; const calm = this.combatT <= 0; if (calm !== this._calm) { this._calm = calm; this.el.classList.toggle('calm', calm); }
    if (this.visible) this.vitals.update(dt, P, calm);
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
    const cx = c.width / 2, cy = c.height / 2, R = Math.hypot(cx, cy); g.fillStyle = `rgba(251,248,239,${this.slA * 0.55})`;
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU + rand(-0.03, 0.03), r0 = R * rand(0.55, 0.8), w = rand(0.004, 0.009); g.beginPath(); g.moveTo(cx + Math.cos(a - w) * R * 1.1, cy + Math.sin(a - w) * R * 1.1); g.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a + w) * R * 1.1, cy + Math.sin(a + w) * R * 1.1); g.fill(); }
  }
  // dithered pixel vignettes (hit flash + persistent last-mask pulse) — hard ordered dither, no soft alpha
  drawVig() {
    const px = this.px || 2, W = Math.ceil(innerWidth / (px * 2)), H = Math.ceil(innerHeight / (px * 2)), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (const [c, col, k] of [[this.vig, [232, 96, 76], 0.6], [this.lowvig, [168, 54, 43], 0.52]]) {
      c.width = W; c.height = H; const g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = (x / W - 0.5) * 2, dy = (y / H - 0.5) * 2, r = Math.max(0, Math.max(Math.abs(dx) * 0.9, Math.abs(dy)) - k) / (1.05 - k), th = (B[(y % 4) * 4 + (x % 4)] + 0.5) / 16; if (r > th) { const o = (y * W + x) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = r > th + 0.4 ? 200 : 130; } }
      g.putImageData(id, 0, 0);
    }
  }
  damageFlash() { this.vig.classList.remove('on'); void this.vig.offsetWidth; this.vig.classList.add('on'); this.combatT = Math.max(this.combatT, 3); }
  flash(color = '#fbf8ef', dur = 0.4) { const f = this.flashEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${dur}s steps(${Math.max(3, Math.round(dur * 12))})`; f.style.opacity = 0; }
  fadeFrom(sec = 1.5, color = '#1d2226') { const f = this.fadeEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 0; }
  fadeTo(sec = 1, color = '#1d2226') { const f = this.fadeEl; f.style.background = color; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 1; return sleep(sec * 1000); }
  letterbox(on) { this.letterboxed = on; this.lbT.classList.toggle('on', on); this.lbB.classList.toggle('on', on); this.show(!on); }
  // ---------- membrane-shutter transitions: bone slats with an ink leading edge + a row of granules ----------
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
    const p0 = Math.max(0, tail - 7), p1 = Math.min(L + 7, lead);
    const rect = (q0, q1, m0, m1, col) => { if (q1 <= q0) return; g.fillStyle = col; const a0 = Math.floor(q0), a1 = Math.ceil(q1); if (d === 'R') g.fillRect(L - a1, m0, a1 - a0, m1 - m0); else if (d === 'L') g.fillRect(a0, m0, a1 - a0, m1 - m0); else if (d === 'U') g.fillRect(m0, L - a1, m1 - m0, a1 - a0); else g.fillRect(m0, a0, m1 - m0, a1 - a0); };
    if (p1 > p0) {
      rect(p0, p1, 0, M, '#ece8dd');
      for (let m = 0; m < M; m += 8) { rect(p0, p1, m, m + 1, '#dad5c6'); rect(p0, p1, m + 1, m + 2, '#f6f3ea'); }
      // membrane edge: ink line, mint band, granule beads
      const edge = (e, dirn) => { rect(e - dirn * 1 - (dirn > 0 ? 1 : 0), e - dirn * 1 + (dirn > 0 ? 0 : 1), 0, M, C.void); for (let k = 2; k < 5; k++) rect(e - dirn * k - (dirn > 0 ? 1 : 0), e - dirn * k + (dirn > 0 ? 0 : 1), 0, M, k === 2 ? '#bfe2cf' : '#dcefe4'); for (let m = 3; m < M; m += 9) rect(e - dirn * 7 - 1, e - dirn * 7 + 1, m, m + 2, '#e8604c'); };
      edge(p1, 1); if (s > 1) edge(p0 + 7, -1);
    }
  }
  // ---------- floating text overlays ----------
  hint(text, dur = 4) { const e = this.hintEl; e.innerHTML = `<span>${keyify(esc(text))}</span>`; evenW(e); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_hover', { pitch: 0.8 }); }
  objective(text, dur) {
    const e = this.objEl; clearTimeout(this._objT);
    if (text) { e.innerHTML = `<i class="omark"></i><span>${keyify(esc(text))}</span>`; e.className = 'objective on'; this.objText = text; if (dur) this._objT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_click', { pitch: 0.7 }); }
    else if (this.objText) { e.classList.add('done'); this.objText = null; this._objT = setTimeout(() => e.classList.remove('on', 'done'), 1600); }
  }
  caption(text, dur = 3) { const e = this.capEl; e.textContent = text; evenW(e); e.classList.add('on'); clearTimeout(this._capT); this._capT = setTimeout(() => e.classList.remove('on'), dur * 1000); }
  // area title: Hollow-Knight style — region whisper, big outlined name between two thin rules with a granule bead
  areaTitle(def) {
    if (!def?.name || def.noTitle) return; if (def.id === this._lastArea) return; this._lastArea = def.id; const big = !S.flags['seen_' + def.id];
    const reg = regionName(def.region), e = this.areaEl; e.className = 'area' + (big ? ' big' : '');
    e.innerHTML = `<small>${esc(reg.toUpperCase())}</small><div class="arow"><i class="rule l"></i><b>${esc(def.name.toUpperCase())}</b><i class="rule r"></i></div>${def.boss ? '<em>· DANGER ·</em>' : ''}`;
    clearTimeout(this._areaT); clearTimeout(this._areaT0);
    this._areaT0 = setTimeout(() => { e.classList.add('on'); if (big) this.game.sfx?.('area_title'); }, 650);
    this._areaT = setTimeout(() => e.classList.add('off'), big ? 4400 : 3000);
  }
  chapterCard(title, sub) {
    const c = this.center; c.className = 'centercard chapter'; c.innerHTML = `<small>CHAPTER</small><b>${esc(title)}</b><i class="crule"></i>${sub ? `<span>${esc(sub)}</span>` : ''}`;
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('chapter'); clearTimeout(this._cT); this._cT = setTimeout(() => c.classList.remove('on'), 4600);
  }
  // radio: small portrait in a bone frame + floating outlined text (bottom-left)
  radio(name, text, dur = 6) {
    const r = this.radioEl; r.innerHTML = ''; const f = new Face({ size: 96, brows: true, browThick: 1.4, eyeSize: 0.85, eyeGap: 1.1, ink: '#1a0606', cheeks: '#ff6a5a' }); f.set('determined'); f.talk = Math.min(dur, text.length * 0.035);
    const av = h('div', 'av'); av.appendChild(f.c); f.c.className = 'avf'; r.appendChild(av);
    const body = h('div', 'rb', `<b>${esc(String(name).toUpperCase())}<i class="sig"><i></i><i></i><i></i></i></b><p></p>`); r.appendChild(body); const p = body.querySelector('p');
    r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); this.game.sfx?.('radio'); this.game.voice?.('firefighter', text);
    this._radioOff?.(); let i = 0, t = 0; const off = (this._radioOff = engine.on((dt, raw) => { t += raw; f.update(raw); const n = Math.min(text.length, Math.floor(t * 40)); if (n > i) { i = n; p.textContent = text.slice(0, i); } if (t > dur) { off(); r.classList.remove('on'); } }));
  }
  // cut-in: a bone band slides across with the shout in big outlined letters
  cutIn(text, icon, sub) {
    const c = this.cut; c.innerHTML = ''; const band = h('div', 'band'); c.appendChild(band);
    const plate = h('div', 'cplate'); band.appendChild(plate);
    if (icon && ICONS[icon]) { const w = h('div', 'cwin'); const ic = iconArt(icon, iconScale(), 'ico cico'); w.appendChild(ic); plate.appendChild(w); this._cutIcon = ic; } else this._cutIcon = null;
    plate.appendChild(h('div', 'ctxt', `<b>${esc(text)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`));
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('cutin');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (this._cutIcon) animIcon(this._cutIcon, t); if (t > 1.6) off(); });
    clearTimeout(this._cutT); this._cutT = setTimeout(() => c.classList.remove('on'), 1500);
  }
  bossTitle(name, sub, dur = 3) { return this.bossIntro(name, sub, dur, true); }
  async bossIntro(name, sub, dur = 3.4, quick) {
    const c = this.center; c.className = 'centercard boss';
    c.innerHTML = `<small class="bwarn">· DANGER ·</small><b>${[...name].map((ch, i) => `<span style="animation-delay:${0.15 + i * 0.06}s">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</b><i class="crule"></i><small class="bsub">${esc(sub)}</small>`;
    void c.offsetWidth; c.classList.add('on');
    this.game.sfx?.('boss_title'); [...name].forEach((_, i) => setTimeout(() => { engine.shake(0.15); this.game.sfx?.('punch_hit', { pitch: 0.5 + i * 0.05, vol: 0.4 }); }, 150 + i * 60));
    await sleep(dur * 1000); c.classList.remove('on'); await sleep(quick ? 0 : 300);
  }
  bossBar(B) {
    this.bossRef = B; this.boss.classList.toggle('on', !!B); if (!B) return;
    this.boss.querySelector('.bname').textContent = String(B.name || 'UNKNOWN').toUpperCase(); this.boss.querySelector('.btitle').textContent = (B.title || '').toUpperCase();
    this.bossPips = this.boss.querySelector('.bpips'); this._arm = -1; this._pl = -1; this.bossChip = 1; this._bl = -1;
    const segs = this.boss.querySelector('.segs'); segs.innerHTML = '<i></i>'.repeat(40); this.bossSegs = [...segs.children]; this.combatT = 5;
  }
  // lab report: specimen window, title, rubber stamp
  unlockCard(icon, kicker, title, desc) {
    const c = this.center; c.className = 'centercard unlock'; c.innerHTML = '';
    const sheet = h('div', 'sheet'); c.appendChild(sheet);
    sheet.innerHTML = `<header><b>LAB REPORT</b><em>${esc(kicker)}</em></header>`;
    const row = h('div', 'urow'); sheet.appendChild(row); const win = h('div', 'uwin'); const ic = iconArt(icon, iconScale(), 'ico'); win.appendChild(ic); row.appendChild(win);
    row.appendChild(h('div', 'utxt', `<b>${esc(title)}</b><p>${keyify(esc(desc))}</p>`)); sheet.appendChild(h('i', 'stamp', 'ISOLATED'));
    sheet.appendChild(h('div', 'ugo', '<kbd>E</kbd><span>CONTINUE</span>')); skin(sheet, 'paper', { seed: 'lab' + title, lines: 0, screws: false });
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('unlock');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; animIcon(ic, t); if ((t > 1 && (input.hit('KeyE') || input.mouse.lp)) || t > 5) { off(); c.classList.remove('on'); } });
  }
  // permanent skill: Hollow-Knight "ability acquired" — frosted wash, big sprite in a granule halo, name, how-to, continue
  skillCard(id) {
    const I = skillInfo(id), c = this.center; c.className = 'centercard skill'; c.innerHTML = '';
    const wrap = h('div', 'skw'); c.appendChild(wrap);
    const art = h('div', 'skart'); const sc = artPx() >= 3 ? 3 : 3; const ic = h('canvas', 'ico'); ic.width = ic.height = 20 * sc; ic.dataset.icon = I.icon; ic.style.width = ic.style.height = 20 * sc * artPx() + 'px'; art.appendChild(ic);
    const burst = h('canvas', 'skburst'); burst.width = burst.height = 96; burst.style.width = burst.style.height = 96 * artPx() + 'px'; art.prepend(burst); wrap.appendChild(art);
    wrap.appendChild(h('small', 'skick', esc(I.kick || 'NEW SKILL')));
    wrap.appendChild(h('b', 'skname', esc(String(I.name).toUpperCase())));
    wrap.appendChild(h('i', 'crule'));
    wrap.appendChild(h('p', 'skdesc', keyify(esc(I.desc))));
    wrap.appendChild(h('div', 'ugo', '<kbd>E</kbd><span>CONTINUE</span>'));
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('unlock'); this.flash('#fbf8ef', 0.5);
    const bg = burst.getContext('2d'), gi = ic.getContext('2d'); gi.imageSmoothingEnabled = false;
    let t = 0; const off = engine.on((dt, raw) => {
      t += raw; if (!c.classList.contains('on')) { off(); return; }
      gi.clearRect(0, 0, ic.width, ic.height); if (ICONS[I.icon]) gi.drawImage(getIconSprite(I.icon, Math.floor(t * 8)), 0, 0, ic.width, ic.height);
      // crisp ray burst: 12 stepped rays + a dotted granule ring
      bg.clearRect(0, 0, 96, 96); const k = Math.floor(t * 8) % 2, rot = Math.floor(t * 4) * (Math.PI / 24);
      for (let i = 0; i < 12; i++) { const a = rot + (i / 12) * TAU; for (let r = 22 + (i % 2) * 4; r < 44 - (i % 2) * 6; r++) { bg.fillStyle = r % 3 === k ? '#ffffff' : '#bfe2cf'; bg.fillRect(Math.round(48 + Math.cos(a) * r), Math.round(48 + Math.sin(a) * r), 1, 1); } }
      for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU - rot; bg.fillStyle = i % 2 ? '#e8604c' : '#f4f1e8'; bg.fillRect(Math.round(48 + Math.cos(a) * 19), Math.round(48 + Math.sin(a) * 19), 1, 1); }
      if ((t > 1.2 && (input.hit('KeyE') || input.hit('Enter') || input.mouse.lp)) || t > 9) { off(); c.classList.remove('on'); }
    });
  }
  // nurse bench: masks refill (vitals flash), a calm floating line, quiet chime
  benchRest() {
    this.flash('#fbf8ef', 0.5); const e = this.hintEl; e.innerHTML = `<span class="bench"><i class="omark"></i>RESTED · GRANULES RESTORED · PROGRESS SAVED</span>`; evenW(e); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on');
    clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), 3200); this.game.sfx?.('heal');
  }
  shadeRecovered(d) { const n = d?.glucose ?? 0; this.toast(null, n ? `GLUCOSE RECOVERED +${n}` : 'SHADE DISPERSED'); }
  // ---------- notifications: compact light slips (top right) ----------
  card(cls, html, life = 4.2) {
    const n = h('div', 'note ' + cls, html); this.notes.prepend(n);
    requestAnimationFrame(() => n.classList.add('on')); setTimeout(() => { n.classList.remove('on'); n.classList.add('out'); setTimeout(() => n.remove(), 400); }, life * 1000); while (this.notes.children.length > 4) this.notes.lastChild.remove(); return n;
  }
  noteDigest(d) {
    const name = ENEMIES[d.type]?.name || d.type, v = d.variant ? `<em class="${d.variant}">${d.variant === 'glow' ? 'GLOWING' : 'ROTTEN'}</em> ` : '';
    const n = this.card('digest' + (d.variant ? ' ' + d.variant : ''), `<header><div><span>DIGESTED</span><b>${v}${esc(name)}</b></div></header><ul></ul>`);
    n.querySelector('header').prepend(this.tagIcon(ENEMIES[d.type]?.icon || 'enemy_staph'));
    const ul = n.querySelector('ul'); (d.lines || []).forEach((l, i) => { const li = h('li', l.bad ? 'bad' : ''); li.style.animationDelay = 0.25 + i * 0.12 + 's'; li.appendChild(h('span', '', esc(l.text))); ul.appendChild(li); });
    if (!ul.children.length) ul.remove();
    this.game.sfx?.('notify');
  }
  tagIcon(name) { const w = h('div', 'tico'); w.appendChild(iconArt(name, 1)); return w; }
  noteMutation(m) {
    if (!m) return; const def = MUTATIONS[m.id]; if (!def) return;
    if (m.isNew) { this.unlockCard(def.icon, `NEW ${def.type.toUpperCase()} MUTATION`, def.name, def.desc + (def.type === 'active' ? ' (Equip in the GENOME · use with Q/2/3)' : '')); }
    else if (m.upgraded) this.unlockCard(def.icon, 'MUTATION EVOLVED', `${def.name} Lv.${m.lv}`, def.lv[m.lv - 1]);
    else { const n = this.card('mut', `<header><div><span>DNA SAMPLE</span><b>${esc(def.name)}</b></div></header><div class="prog">${Array.from({ length: 10 }, (_, i) => `<i class="${i < Math.round((m.progress || 0) * 10) ? 'on' : ''}"></i>`).join('')}</div>`); n.querySelector('header').prepend(this.tagIcon(def.icon)); }
  }
  noteWeapon(id) { const w = ARS.WEAPONS?.[id]; if (!w) return; const n = this.card('gunnote', `<header><div><span>WEAPON ISSUED</span><b>${esc(w.name)}</b></div></header><p>${w.mag} RDS</p>`, 4.5); const g = gunSprite(id, S.look, { w: 40, h: 15, yaw: 0.3 }), c = h('canvas', 'ngun'); c.width = g.width; c.height = g.height; c.getContext('2d').drawImage(g, 0, 0); c.style.width = g.width * this.px + 'px'; const wr = h('div', 'tico gun'); wr.appendChild(c); n.querySelector('header').prepend(wr); }
  levelUp(l) { const n = this.card('lvl', `<header><div><span>PROMOTION</span><b>LEVEL ${l}</b></div></header>`, 3.5); n.querySelector('header').prepend(this.tagIcon('part_nucleus')); this.game.sfx?.('levelup'); }
  noteTrophy(id) { const T = TROPHIES[id]; if (!T) return; const n = this.card('trophy', `<header><div><span>COMMENDATION</span><b>${esc(T.name)}</b></div></header><p>${esc(T.desc)}</p>`, 5); n.querySelector('header').prepend(this.tagIcon('trophy_' + id)); this.game.sfx?.('trophy'); }
  toast(icon, text) { this.card('toast', `<span>${esc(text)}</span>`, 2); }
  memory(o) {
    const M = MEMORIES[o.n] || { title: 'A Warm Memory', text: 'Something about home...' }; const c = this.center; c.className = 'centercard memory';
    c.innerHTML = `<div class="sheet"><small>MEMORY FRAGMENT</small><b>${esc(M.title)}</b><p>${esc(M.text)}</p><div class="ugo"><kbd>E</kbd><span>CLOSE</span></div></div>`; skin(c.querySelector('.sheet'), 'paper', { seed: 'mem' + o.n, lines: 0, screws: false });
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('memory'); let t = 0; const off = engine.on((dt, raw) => { t += raw; if ((t > 1.5 && (input.hit('KeyE') || input.mouse.lp)) || t > 8) { off(); c.classList.remove('on'); } });
  }
  // death: the screen frosts to bone, the trace goes flat in ink, "MEMBRANE RUPTURED"
  async deathScreen() {
    const c = this.center; c.className = 'centercard death'; const shade = !!(this.shade || S.shade);
    c.innerHTML = `<canvas class="ekg"></canvas><b>MEMBRANE RUPTURED</b><i class="crule"></i><small>${shade ? 'YOUR GLUCOSE DRIFTS WHERE YOU FELL · RECLAIM IT' : 'THE NURSE IS ON HER WAY'}</small><div class="dbar">${'<i></i>'.repeat(16)}</div>`;
    const cvs = c.querySelector('.ekg'), W = 140, H = 26; cvs.width = W; cvs.height = H; cvs.style.width = W * this.px + 'px'; cvs.style.height = H * this.px + 'px'; const g = cvs.getContext('2d'), segs = [...c.querySelectorAll('.dbar i')];
    this.show(false); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('death_sting');
    let t = 0; const off = engine.on((dt, raw) => {
      t += raw; g.clearRect(0, 0, W, H); const head = Math.min(W, Math.floor(t * 100));
      for (let x = 0; x < head; x++) { const beat = x < 60 ? ((x % 30) >= 12 && (x % 30) < 16 ? [-3, -9, 7, 1][(x % 30) - 12] : 0) : 0; const y = Math.round(H / 2 + beat); g.fillStyle = x > head - 3 ? '#e8604c' : x < 60 ? '#22282c' : '#a8362b'; g.fillRect(x, y, 1, 1); if (x < 60) { g.fillStyle = 'rgba(34,40,44,0.25)'; g.fillRect(x, y + 1, 1, 1); } }
      const p = clamp((t - 0.6) / 1.9); segs.forEach((s, i) => s.classList.toggle('on', i < Math.floor(p * 16))); if (t > 2.6) off();
    });
    await sleep(2600); off(); c.classList.remove('on'); await sleep(200); this.show(true);
  }
  dispose() {
    this.offTick?.(); this._radioOff?.(); this.unsub.forEach((f) => f()); this.vitals.dispose(); this.xh.dispose(); removeEventListener('resize', this._rs);
    document.body.classList.remove('aiming', 'cine'); this.el.remove(); for (const n of this.nodes) n.remove();
  }
}
