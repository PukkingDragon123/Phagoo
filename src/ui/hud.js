// In-game HUD — round 5: MEAT AND METAL. The soldier cell's field kit, drawn as lit physical objects (cell/relief.js):
//  · FIELD KIT (cell/fieldkit.js): top-left VITALS (bone armour plates clipped to a living tendon = masks, the cytoplasm
//    bottle = digest vessel, the gunmetal tally = glucose); bottom-right ARMORY (AB-47 magazine on its bracket = ammo +
//    reload, brass portholes with steel irises = mutation actives + membrane shield).
//  · RETICLE: bone-ivory ticks with an ink rim; reload = an amber ring that closes round the aim point; dash cooldown =
//    a short bar under it; the round count rides beside it only when low.
//  · Signs instead of floating words: the area name is a blackened-steel sign that drops in on chains; chapters are a
//    hazard-banded blast plate with a stamped brass kicker; boss health is a glass tube of the pathogen's fluid held in
//    steel clamps with its name stamped on a brass plate; boss intros are a quarantine placard; cut-ins a hazard band.
//  · Notes, orders, radio and cards sit on kit housings (cell/kit.js via pix.js skin()): steel tags, gunmetal radio,
//    tissue-lined case plates. No cream panels, no pips.
// Public API is unchanged (story / chapter code calls hint, objective, areaTitle, chapterCard, radio, cutIn, bossIntro,
// bossBar, unlockCard, memory, deathScreen, letterbox, transition, flash, fadeFrom/To, …).
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, getIconSprite, ICONS } from './icons3d.js';
import { gunSprite, hudDigits } from './hud3d.js';
import { Vitals, Armory, iconInto } from './cell/fieldkit.js';
import { Relief, col3, hash2, stencil, stamp } from './cell/relief.js';
import { paintKind, chevrons, artCanvas, INK } from './cell/kit.js';
import { C, artPx, skin, DIG4, fontsReady } from './pix.js';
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
export const regionName = (r) => ROOMS.__regions?.[r]?.name || REGION_NAMES[r] || String(r || 'Uncharted').replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** crisp icon: the raw 40px pixel art at a whole-number scale */
export function iconArt(name, scale = 1, cls = 'ico') {
  const c = h('canvas', cls); c.width = c.height = 40; c.style.width = c.style.height = 40 * scale + 'px'; c.dataset.icon = name;
  if (ICONS[name]) c.getContext('2d').drawImage(getIconArt(name, 0), 0, 0); return c;
}
function animIcon(c, t) { const n = c.dataset.icon; if (!n || !ICONS[n]) return; const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false; g.drawImage(getIconArt(n, Math.floor(t * 8)), 0, 0, c.width, c.height); }
const iconScale = () => (artPx() >= 4 ? 2 : 1);
const ROMAN = /^[IVXL]+$/;

// ================================================================ painted signs (relief)
const BONE = '#ecdcc0', HAZ = '#e8ac1c', BLOOD = '#c8202c';
/** a short steel chain hanging from y0 to y1 at x: alternating face-on rings and edge-on links */
function chain(R, x, y0, y1) { for (let y = y0, k = 0; y < y1; y += 3, k++) { if (k % 2 === 0) R.solid(R.sub(R.ellipse(x, y + 2, 2, 2.6), R.ellipse(x, y + 2, 0.9, 1.4)), { z: 1, h: 1.2, profile: 'dome', mat: 'steel' }); else R.solid(R.rect(x - 0.5, y, 1, 5), { z: 1.6, h: 1, profile: 'cylX', mat: 'steel' }); } }
/** the words on a sign: stencil paint with a dark painted shadow one art px down-right (no glow) */
function sprayText(R, str, x, y, o) { const m = R.text(str, x, y, o); const sh = R.text(str, x + 1, y + 1, o); R.paint(R.sub(sh, m), '#0a0606', { a: 0.6 }); R.paint(m, o.col || BONE, { a: 0.96, wear: o.wear ?? 0.08, seed: o.seed }); return m; }
const meas = (t, f, s, ls = 0) => Math.ceil(Relief.measure(t, f, s, ls));
function render(R) { return R.render({ rim: INK, rimA: 0.95, drop: [2, 2], dropA: 0.45, shadowLen: 10 }); }

/** area sign: blackened steel plate on two chains, region stencilled in hazard yellow, name in bone ivory */
function areaSign(name, region, big, boss, seed, maxW = 1e4) {
  // fit between the corner kit: one line big → two lines big → one line small → two lines small
  const words = name.split(' '), two = () => { let best = [name], bw = 1e9; for (let i = 1; i < words.length; i++) { const l = [words.slice(0, i).join(' '), words.slice(i).join(' ')], w = Math.max(...l.map((t) => t.length)); if (w < bw) { bw = w; best = l; } } return best; };
  const rw = meas(region, 'RuneMono', 12, 1), opts = [];
  for (const b of big ? [true, false] : [false]) { opts.push([b, [name]]); if (words.length > 1) opts.push([b, two()]); }
  let pick = null;
  for (const [b, lines] of opts) { const fs = b ? 20 : 10, w = Math.max(...lines.map((t) => meas(t, 'Superwide', fs, b ? 2 : 1)), rw) + (b ? 40 : 28); if (w <= maxW || !pick) pick = { b, lines, w }; if (w <= maxW) break; }
  const B = pick.b, L = pick.lines, fs = B ? 20 : 10, lh = B ? 20 : 11, W = pick.w, CH = B ? 26 : 16, PH = (B ? 44 : 31) + (L.length - 1) * lh, H = CH + PH + 3;
  const R = new Relief(W, H, { seed }); chain(R, 14, 0, CH + 4); chain(R, W - 17, 0, CH + 4);
  paintKind(R, 'steel', seed, { x: 1, y: CH, w: W - 3, hh: PH, cham: 4, rivets: false });
  for (const ex of [14, W - 17]) { R.solid(R.sub(R.ellipse(ex + 0.5, CH + 4.5, 3, 3), R.ellipse(ex + 0.5, CH + 4.5, 1.2, 1.2)), { z: 3.4, h: 1.4, profile: 'dome', mat: 'brass' }); }
  sprayText(R, region, W / 2, CH + 5, { font: 'RuneMono', size: 12, ls: 1, col: HAZ, align: 'center', seed: seed + 1 });
  L.forEach((t, i) => sprayText(R, t, W / 2, CH + (B ? 15 : 13) + i * lh, { font: 'Superwide', size: fs, ls: B ? 2 : 1, col: BONE, align: 'center', seed: seed + 2 + i }));
  if (boss) chevrons(R, R.and(R.rect(1, CH + PH - 5, W - 3, 3), R.rect(4, 0, W - 8, H)), { seed, col: BLOOD });
  return render(R);
}
/** chapter plate: hazard-banded blast plate, brass kicker plate stamped with the chapter, the title stencilled big */
function chapterPlate(kicker, title, sub, seed) {
  const tw = meas(title, 'Superwide', 20, 2), sw = sub ? meas(sub, 'PixelSans', 11) : 0, W = Math.max(tw + 56, sw + 48, 220), H = sub ? 92 : 78;
  const R = new Relief(W, H, { seed }); paintKind(R, 'steel', seed, { cham: 6, rivets: true, rivetIn: 6 });
  chevrons(R, R.and(R.rect(1, 1, W - 3, H - 3, { cham: 6 }), R.or(R.rect(0, 0, W, 5), R.rect(0, H - 8, W, 5))), { seed, k: 10 });
  const kw = meas(kicker, 'RuneMono', 12, 2) + 26, kx = Math.round(W / 2 - kw / 2);
  paintKind(R, 'brass', seed + 3, { x: kx, y: 10, w: kw, hh: 15 }); stamp(R, kicker, W / 2, 13, { font: 'RuneMono', size: 12, ls: 2, align: 'center', col: '#2a1806', a: 0.85 });
  sprayText(R, title, W / 2, 33, { font: 'Superwide', size: 20, ls: 2, col: BONE, align: 'center', seed: seed + 4 });
  if (sub) sprayText(R, sub, W / 2, 62, { font: 'PixelSans', size: 11, col: '#c6a86c', align: 'center', seed: seed + 5, wear: 0.02 });
  return render(R);
}
/** cut-in band: hazard-yellow painted steel, the shout stencilled in black, an icon porthole on the left */
function cutBand(text, sub, icon, seed) {
  const tw = meas(text, 'Superwide', 20, 2), sw = sub ? meas(sub, 'RuneMono', 12, 1) : 0, hasI = !!(icon && ICONS[icon]), W = Math.max(tw, sw) + (hasI ? 70 : 40), H = 44;
  const R = new Relief(W, H, { seed }), m = R.poly([[9, 1], [W - 3, 1], [W - 12, H - 3], [1, H - 3]]);
  R.solid(m, { h: 2.6, bevel: 1.6, mat: 'hazard', seed }); R.chips(m, { seed, amt: 1.3, primer: '#4e1e16', metal: '#c4c8ca' }); R.scratches(m, 10, { seed, col: '#f8dc80' }); R.grime(m, { k: 0.35, bottom: true, y0: H * 0.5, span: H * 0.5, seed });
  chevrons(R, R.and(m, R.or(R.rect(0, 1, W, 4), R.rect(0, H - 7, W, 4))), { col: '#16110d', k: 8, seed, wear: 0.1 });
  let x0 = 18; if (hasI) { const cx = 30, cy = H / 2 - 1, gm = R.ellipse(cx, cy, 13); R.solid(R.sub(R.ellipse(cx, cy, 16), gm), { z: 2.6, h: 2.4, profile: 'round', mat: 'black', bevel: 1.5 }); R.solid(gm, { z: 1.4, h: 0.4, profile: 'flat', mat: 'glassIn', col: '#1c1214' }); iconInto(R, icon, cx - 10, Math.round(cy - 10), 2.2, gm, 0); R.glass(gm, { h: 3, profile: 'dome', k: 0.8 }); x0 = 52; }
  const cx = x0 + (W - x0 - 16) / 2; R.paint(R.and(m, R.text(text, cx, sub ? 7 : 13, { font: 'Superwide', size: 20, ls: 2, align: 'center' })), '#16110d', { a: 0.95, wear: 0.06, seed });
  if (sub) R.paint(R.and(m, R.text(sub, cx, 29, { font: 'RuneMono', size: 12, ls: 1, align: 'center' })), '#3a1a08', { a: 0.9, seed });
  return render(R);
}
/** quarantine placard behind the boss name (the letters are DOM so they can slam in one by one) */
function placard(wArt, hArt, seed) { const R = new Relief(wArt, hArt, { seed }); paintKind(R, 'hazard', seed, { band: 8, cham: 5 }); return render(R); }

// ================================================================ BOSS TUBE
const TUBE_W = 300, TUBE_H = 40;
function bossTube(st, seed) {
  const W = TUBE_W, H = TUBE_H, R = new Relief(W, H, { seed }), ty = 8, th = 13, x0 = 22, x1 = W - 24;
  // the glass tube, its fluid (crimson; bile once the pathogen turns), the chip of fresh damage draining pale
  const glass = R.rect(x0 - 2, ty, x1 - x0 + 4, th, { r: 4 });
  R.solid(glass, { z: 1, h: 0.5, profile: 'flat', mat: 'glassIn', col: '#1e1416' });
  const fx = x0 + Math.round((x1 - x0) * st.p), cx = x0 + Math.round((x1 - x0) * st.c), base = st.p2 ? col3('#7a9a1c') : col3('#b01c2c'), deep = st.p2 ? col3('#3a4a0c') : col3('#5a0a14');
  if (cx > fx) R.solid(R.and(glass, R.rect(fx, ty, cx - fx, th)), { z: 1.2, h: 5, profile: 'cylY', mat: 'liquid', col: '#e8c8b8' });
  if (fx > x0 - 2) {
    const lm = R.and(glass, R.rect(x0 - 2, ty, fx - x0 + 2, th)); R.solid(lm, { z: 1.2, h: 5, profile: 'cylY', mat: 'liquid', col: (x, y) => { const t = (y - ty) / th, g = hash2(x, y + (st.t | 0), seed) < 0.04 ? 0.08 : 0; return [base[0] + (deep[0] - base[0]) * t + g, base[1] + (deep[1] - base[1]) * t + g * 0.5, base[2] + (deep[2] - base[2]) * t + g * 0.5]; } });
    R.paint(R.and(lm, R.rect(fx - 1, ty, 1, th)), '#f0d0c0', { a: 0.7 }); if (st.low) R.emit(lm, st.p2 ? '#405010' : '#601018', st.blink ? 0.25 : 0.08);
    for (const b of st.bub) R.paint(R.and(lm, R.sub(R.ellipse(b[0], b[1], 1.5), R.ellipse(b[0], b[1], 0.6))), '#ffd8d0', { a: 0.6 });
  }
  for (let k = 1; k < 10; k++) { const x = x0 + Math.round(((x1 - x0) * k) / 10); R.paint(R.and(glass, R.rect(x, ty + 1, 1, k % 5 ? 3 : 5)), '#e6dcc0', { a: 0.55 }); }
  R.glass(glass, { h: 6, profile: 'cylY', k: 1 });
  // steel clamps at both ends, three band clamps along it, brass bolts
  for (const [x, w] of [[1, 24], [W - 27, 24]]) { const cm = R.rect(x, 3, w, 23, { cham: 3 }); R.solid(cm, { z: 2, h: 3.2, bevel: 2, mat: 'black', seed: seed + x }); R.chips(cm, { seed: seed + x, amt: 1, primer: '#4e1e16', metal: '#c4c8ca' }); R.rust(cm, { seed: seed + x, k: 0.4 }); R.screw(x + 6.5, 9.5, 1.8, { mat: 'brass', z: 5.2 }); R.screw(x + w - 6.5, 20.5, 1.8, { mat: 'brass', z: 5.2 }); }
  for (const u of [0.25, 0.5, 0.75]) { const x = Math.round(x0 + (x1 - x0) * u) - 2; const bm = R.rect(x, ty - 2, 5, th + 4, { r: 1 }); R.solid(bm, { z: 3.4, h: 1.4, bevel: 1, mat: 'steel' }); R.rivet(x + 2.5, ty - 0.5, 1, { mat: 'brass' }); }
  // armour plates (boss.plates) clipped on top: bone while they hold, a cracked socket once shot off
  const n = st.plates.length; if (n) { const step = Math.min(18, (x1 - x0 - 20) / n), px0 = Math.round((x0 + x1) / 2 - (n * step) / 2); st.plates.forEach((on, i) => { const x = Math.round(px0 + i * step), pm = R.rect(x, 1, 12, 7, { chamTL: 2, chamTR: 2 }); if (on) { R.solid(pm, { z: 4, h: 2, bevel: 1.5, mat: 'bone', profile: 'lin', seed: i }); R.deboss(R.rect(x + 3, 4, 6, 1), 0.5, { col: '#8a7048', a: 0.5 }); } else R.solid(pm, { z: 2.2, h: 0.6, bevel: 1, mat: 'flesh', seed: i }); }); }
  // brass nameplate hanging under the tube
  return { R, W, H };
}

// ================================================================ RETICLE
const XA = 97, XC = 48;
class Crosshair {
  constructor(hud, root) {
    this.hud = hud; const el = (this.el = h('div', 'xhair')); el.innerHTML = `<canvas></canvas><div class="xlab"><span>Reload</span><kbd>R</kbd></div><div class="xself"><span>Genome</span><kbd>L</kbd></div>`; root.appendChild(el);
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
    let tgt = 3; if (P) { const [sx, sy] = hud.project(P.x, P.y); const dist = Math.hypot(mx - sx, my - sy); tgt = clamp((dist * Math.tan(G?.bloom ?? def.spread ?? 0.04)) / px, 2, 30); }
    this.gap = damp(this.gap, tgt, 18, dt); this.hitT = Math.max(0, this.hitT - dt); this.dryT = Math.max(0, this.dryT - dt); this.fireT = Math.max(0, this.fireT - dt); this.reloadedT = Math.max(0, this.reloadedT - dt);
    const self = !!P?.hoverSelf; this.selfK = damp(this.selfK, self ? 1 : 0, 16, dt); this.self.classList.toggle('on', self);
    const magMax = G?.magMax ?? def.mag ?? 30, mag = armed ? clamp(Math.round(G?.mag ?? magMax), 0, magMax) : 0, reloading = !!G?.reloading;
    const low = armed && mag > 0 && mag <= Math.max(1, Math.ceil(magMax * 0.25)), empty = armed && mag <= 0;
    this.lab.classList.toggle('on', !!(empty && !reloading && !self));
    const g = this.g, R = [], c = XC, gp = Math.round(this.gap), sh = this.dryT > 0 ? (Math.floor(this.t * 40) % 2 ? 1 : -1) : 0;
    const main = this.dryT > 0 || empty ? '#e0503c' : BONE;
    const r = (x, y, w, hh, col = main) => R.push([x + sh, y, w, hh, col]);
    g.clearRect(0, 0, XA, XA);
    if (this.selfK > 0.02) {
      // over your own cell: four brass corner brackets close in ("open the genome")
      const s = Math.round(7 + this.selfK * 9), L = 4; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = c + sx * s, y = c + sy * s; r(sx < 0 ? x : x - L + 1, y, L, 1, HAZ); r(x, sy < 0 ? y : y - L + 1, 1, L, HAZ); }
      r(c, c, 1, 1, HAZ);
    } else {
      // four ticks (2px long arms with a 1px shoulder) + centre pip
      const L = 4; r(c - gp - L, c, L, 1); r(c + gp + 1, c, L, 1); r(c, c - gp - L, 1, L); r(c, c + gp + 1, 1, L); r(c, c, 1, 1);
    }
    // reload: an amber ring of 24 studs closing round the aim point; dash cooldown: a bar under it
    if (reloading && this.selfK < 0.5) { const k = clamp(G.reloadP ?? 0), rr = Math.max(9, gp + 6), n = 24; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + (i / n) * TAU, x = Math.round(c + Math.cos(a) * rr), y = Math.round(c + Math.sin(a) * rr); r(x, y, 1, 1, i / n < k ? HAZ : '#5a3a10'); } }
    const dc = P?.dashCd || 0, dm = P?.dashCdMax || 0; if (dc > 0.02 && dm > 0 && this.selfK < 0.5) { const bw = 11, k = 1 - clamp(dc / dm), y = c + Math.max(gp, 3) + 7; r(c - 5, y, bw, 1, '#3a2a20'); r(c - 5, y, Math.max(1, Math.round(bw * k)), 1, '#d09486'); }
    if (this.hitT > 0) { const kill = this.kind === 'kill', col = kill ? '#e0503c' : this.kind === 'crit' ? HAZ : this.kind === 'weak' ? '#a8c040' : '#ffffff', a0 = 3, a1 = kill ? 7 : 5, show = !kill || Math.floor(this.hitT * 24) % 2 === 0 || this.hitT > 0.3; if (show) for (let k = a0; k <= a1; k++) for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { r(c + dx * k, c + dy * k, 1, 1, col); if (kill) r(c + dx * k + (dx > 0 ? -1 : 1), c + dy * k, 1, 1, col); } }
    g.fillStyle = C.void; for (const [x, y, w, hh] of R) g.fillRect(x - 1, y - 1, w + 2, hh + 2);
    for (const [x, y, w, hh, col] of R) { g.fillStyle = col; g.fillRect(x, y, w, hh); }
    // round count beside the reticle only when it matters (low / empty / reloading)
    if (armed && this.selfK < 0.5 && (low || empty || reloading || this.reloadedT > 0)) {
      const ox = c + Math.max(gp, 3) + 8, oy = c + 4, col = empty || this.dryT > 0 ? '#e0503c' : low ? HAZ : BONE;
      const d = hudDigits(reloading ? '--' : String(mag), DIG4, reloading ? HAZ : col); g.drawImage(d, ox - 1, oy - 1 - (this.fireT > 0 ? 1 : 0));
    }
  }
  dispose() { this.unsub.forEach((f) => f()); this.el.remove(); }
}

// ================================================================ HUD
const evenW = (e) => { e.style.width = ''; const w = Math.ceil(e.getBoundingClientRect().width); e.style.width = w + (w & 1) + 'px'; };
const NOTE_STRIPE = { digest: '#8aa82a', 'digest glow': '#e8ac1c', 'digest rotten': '#6a7a20', mut: '#d8404a', gunnote: '#b98a34', lvl: '#e8ac1c', trophy: '#b98a34', toast: '#8a9094' };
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
    this.boss = add(h('div', 'bossbar'), el); this.boss.innerHTML = `<canvas class="btube"></canvas><div class="bplate"><b class="bname"></b><small class="btitle"></small></div>`; this.bossCv = this.boss.querySelector('.btube');
    this.talkEl = add(h('div', 'talkp', '<kbd>E</kbd><span>Talk</span>'));
    this.mashEl = add(h('div', 'mashp', '<kbd>E</kbd><div class="mbar"></div>')); this.mBar = this.mashEl.querySelector('.mbar'); this.mBar.innerHTML = '<i></i>';
    this.cut = add(h('div', 'cutin')); this.center = add(h('div', 'centercard')); this.radioEl = add(h('div', 'radio'));
    // field kit + reticle
    this.rig = this.vitals = new Vitals(this, el); this.hotbar = this.armory = new Armory(this, el); this.xh = new Crosshair(this, root); this.nodes.push(this.xh.el);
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
    const px = (this.px = artPx()); this.vitals.layout(px); this.armory.layout(px); this.xh.layout(px);
    this.wipe.width = Math.ceil(innerWidth / (px * 2)); this.wipe.height = Math.ceil(innerHeight / (px * 2)); this.slCan.width = Math.ceil(innerWidth / (px * 2)); this.slCan.height = Math.ceil(innerHeight / (px * 2));
    this.bossCv.style.width = TUBE_W * px + 'px'; this.bossCv.style.height = TUBE_H * px + 'px'; this._bsig = '';
    this.drawVig();
  }
  show(on) { this.visible = on; this.el.classList.toggle('hidden', !on); }
  // ---------- per-frame (gameplay; not called while paused) ----------
  update(dt) {
    this.t += dt; const P = this.game.player; if (!P) return;
    this.updatePrompts(dt);
    let near = !!this.bossRef; if (!near) for (const e of this.game.entities) { if (e.team === 'enemy' && e.alive && !e.owner && !e.dead && (e.maxHp || e.hp) && Math.hypot(e.x - P.x, e.y - P.y) < 13) { near = true; break; } }
    if (near || P.shield?.broken || P.shield?.up || P.gun?.reloading || P.focusing || Object.values(P.cds || {}).some((v) => v > 0)) this.combatT = Math.max(this.combatT, near ? 3 : 1.2);
    const masks = P.masks ?? Math.ceil((P.hp / (P.maxHp || 1)) * 5 - 1e-6), lowHp = masks <= 1 && !P.dead; if (lowHp !== this._lowHp) { this._lowHp = lowHp; this.el.classList.toggle('lowhp', lowHp); }
    this.combatT -= dt; const calm = this.combatT <= 0; if (calm !== this._calm) { this._calm = calm; this.el.classList.toggle('calm', calm); }
    if (this.visible) { this.vitals.update(dt, P, calm); this.armory.update(dt, P); }
    if (this.bossRef) this.drawBoss(dt);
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
    const lit = Math.round(m * 40); if (lit !== this._ml) { this._ml = lit; this.mBar.style.setProperty('--p', (lit / 40).toFixed(3)); }
  }
  speedLines(a) { this.slA = Math.max(this.slA, a); }
  drawSpeed() {
    const c = this.slCan, g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (this.slA < 0.02) { c.style.opacity = 0; return; } c.style.opacity = 1;
    const cx = c.width / 2, cy = c.height / 2, R = Math.hypot(cx, cy); g.fillStyle = `rgba(236,220,192,${this.slA * 0.5})`;
    for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU + rand(-0.03, 0.03), r0 = R * rand(0.55, 0.8), w = rand(0.004, 0.009); g.beginPath(); g.moveTo(cx + Math.cos(a - w) * R * 1.1, cy + Math.sin(a - w) * R * 1.1); g.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a + w) * R * 1.1, cy + Math.sin(a + w) * R * 1.1); g.fill(); }
  }
  // dithered pixel vignettes (hit flash + persistent last-mask pulse): arterial red, hard ordered dither
  drawVig() {
    const px = this.px || 2, W = Math.ceil(innerWidth / (px * 2)), H = Math.ceil(innerHeight / (px * 2)), B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (const [c, col, k] of [[this.vig, [176, 20, 36], 0.6], [this.lowvig, [96, 8, 18], 0.52]]) {
      c.width = W; c.height = H; const g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = (x / W - 0.5) * 2, dy = (y / H - 0.5) * 2, r = Math.max(0, Math.max(Math.abs(dx) * 0.9, Math.abs(dy)) - k) / (1.05 - k), th = (B[(y % 4) * 4 + (x % 4)] + 0.5) / 16; if (r > th) { const o = (y * W + x) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = r > th + 0.4 ? 210 : 140; } }
      g.putImageData(id, 0, 0);
    }
  }
  damageFlash() { this.vig.classList.remove('on'); void this.vig.offsetWidth; this.vig.classList.add('on'); this.combatT = Math.max(this.combatT, 3); }
  flash(color = '#f0e0c8', dur = 0.4) { const f = this.flashEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${dur}s steps(${Math.max(3, Math.round(dur * 12))})`; f.style.opacity = 0; }
  fadeFrom(sec = 1.5, color = '#140a0a') { const f = this.fadeEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 0; }
  fadeTo(sec = 1, color = '#140a0a') { const f = this.fadeEl; f.style.background = color; f.style.transition = `opacity ${sec}s steps(${Math.max(4, Math.round(sec * 10))})`; f.style.opacity = 1; return sleep(sec * 1000); }
  letterbox(on) { this.letterboxed = on; this.lbT.classList.toggle('on', on); this.lbB.classList.toggle('on', on); this.show(!on); }
  // ---------- room transitions: a muscle-fibre shutter with a riveted, hazard-striped steel leading edge ----------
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
      rect(p0, p1, 0, M, '#2e0a10');
      for (let m = 0; m < M; m += 5) { rect(p0, p1, m, m + 1, '#3e0f16'); if (m % 15 === 0) rect(p0, p1, m + 2, m + 3, '#22070c'); }
      // leading edge: ink line, blackened steel band with hazard chevrons and brass rivets
      const edge = (e, dirn) => {
        rect(e - dirn * 1 - (dirn > 0 ? 1 : 0), e - dirn * 1 + (dirn > 0 ? 0 : 1), 0, M, C.void);
        for (let k = 2; k < 7; k++) rect(e - dirn * k - (dirn > 0 ? 1 : 0), e - dirn * k + (dirn > 0 ? 0 : 1), 0, M, k === 2 ? '#5a5c5e' : '#26292c');
        for (let m = 0; m < M; m += 8) rect(e - dirn * 5 - 1, e - dirn * 5 + 1, m, m + 4, '#e8ac1c');
        for (let m = 6; m < M; m += 16) rect(e - dirn * 3 - 1, e - dirn * 3, m, m + 1, '#e8c06a');
        rect(e - dirn * 7 - (dirn > 0 ? 1 : 0), e - dirn * 7 + (dirn > 0 ? 0 : 1), 0, M, C.void);
      };
      edge(p1, 1); if (s > 1) edge(p0 + 7, -1);
    }
  }
  // ---------- words ----------
  hint(text, dur = 4) { const e = this.hintEl; e.innerHTML = `<span>${keyify(esc(text))}</span>`; evenW(e); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_hover', { pitch: 0.8 }); }
  // orders: a steel slip clipped top-right, the order stencilled on it
  objective(text, dur) {
    const e = this.objEl; clearTimeout(this._objT);
    if (text) { e.innerHTML = `<em>ORDERS</em><span>${keyify(esc(text))}</span>`; e.className = 'objective on'; skin(e, 'steel', { stripe: HAZ, stripeW: 3, rivets: false, seed: 'obj' }); this.objText = text; if (dur) this._objT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_click', { pitch: 0.7 }); }
    else if (this.objText) { e.classList.add('done'); this.objText = null; this._objT = setTimeout(() => e.classList.remove('on', 'done'), 1600); }
  }
  caption(text, dur = 3) { const e = this.capEl; e.textContent = text; evenW(e); e.classList.add('on'); clearTimeout(this._capT); this._capT = setTimeout(() => e.classList.remove('on'), dur * 1000); }
  // area title: a blackened-steel sign drops in on two chains (region stencilled small, the name big)
  areaTitle(def) {
    if (!def?.name || def.noTitle) return; if (def.id === this._lastArea) return; this._lastArea = def.id; const big = !S.flags['seen_' + def.id];
    const reg = regionName(def.region), e = this.areaEl; e.className = 'area' + (big ? ' big' : ''); e.innerHTML = '';
    const draw = () => { e.innerHTML = ''; const maxW = Math.floor(innerWidth / this.px) - 2 * ((this.vitals.W || 150) + 12); e.appendChild(artCanvas(areaSign(def.name.toUpperCase(), reg.toUpperCase(), big, !!def.boss, hash2(def.id.length, 3, 7) * 999 | 0, maxW), this.px)); };
    draw(); if (!FONTS_OK) fontsReady.then(() => { if (this._lastArea === def.id) draw(); });
    clearTimeout(this._areaT); clearTimeout(this._areaT0);
    this._areaT0 = setTimeout(() => { e.classList.add('on'); if (big) this.game.sfx?.('area_title'); }, 650);
    this._areaT = setTimeout(() => e.classList.add('off'), big ? 4400 : 3000);
  }
  chapterCard(title, sub) {
    const roman = ROMAN.test(String(title).trim()), kicker = roman ? 'CHAPTER ' + String(title).trim() : 'FIELD REPORT', big = roman ? (sub || '') : title, small = roman ? '' : sub;
    const c = this.center; c.className = 'centercard chapter'; c.innerHTML = ''; c.appendChild(artCanvas(chapterPlate(kicker.toUpperCase(), String(big).toUpperCase(), small, 31), this.px));
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('chapter'); clearTimeout(this._cT); this._cT = setTimeout(() => c.classList.remove('on'), 4600);
  }
  // radio: a gunmetal field set — the caller in a brass porthole, the transmission on the speaker plate
  radio(name, text, dur = 6) {
    const r = this.radioEl; r.innerHTML = ''; const f = new Face({ size: 96, brows: true, browThick: 1.4, eyeSize: 0.85, eyeGap: 1.1, ink: '#1a0606', cheeks: '#ff6a5a' }); f.set('determined'); f.talk = Math.min(dur, text.length * 0.035);
    const av = h('div', 'av'); av.appendChild(f.c); f.c.className = 'avf'; av.appendChild(h('i', 'port')); r.appendChild(av);
    const body = h('div', 'rb', `<b>${esc(String(name).toUpperCase())}<i class="sig"><i></i><i></i><i></i></i></b><p></p>`); r.appendChild(body); const p = body.querySelector('p');
    r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); skin(r, 'gunmetal', { seed: 'radio', rivets: true }); this.game.sfx?.('radio'); this.game.voice?.('firefighter', text);
    const port = av.querySelector('.port'); port.style.backgroundImage = `url(${portRing().toDataURL()})`;
    this._radioOff?.(); let i = 0, t = 0; const off = (this._radioOff = engine.on((dt, raw) => { t += raw; f.update(raw); const n = Math.min(text.length, Math.floor(t * 40)); if (n > i) { i = n; p.textContent = text.slice(0, i); } if (t > dur) { off(); r.classList.remove('on'); } }));
  }
  // cut-in: a hazard-yellow band slams across with the shout stencilled on it
  cutIn(text, icon, sub) {
    const c = this.cut; c.innerHTML = ''; const band = h('div', 'band'); c.appendChild(band);
    band.appendChild(artCanvas(cutBand(String(text).toUpperCase(), sub ? String(sub).toUpperCase() : '', icon, 23), this.px));
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('cutin');
    clearTimeout(this._cutT); this._cutT = setTimeout(() => c.classList.remove('on'), 1500);
  }
  bossTitle(name, sub, dur = 3) { return this.bossIntro(name, sub, dur, true); }
  // boss intro: a quarantine placard; the name slams on letter by letter
  async bossIntro(name, sub, dur = 3.4, quick) {
    const c = this.center; c.className = 'centercard boss';
    c.innerHTML = `<div class="qplate"><small class="bwarn">QUARANTINE · CLASS IV PATHOGEN</small><b>${[...name].map((ch, i) => `<span style="animation-delay:${0.15 + i * 0.06}s">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</b><small class="bsub">${esc(sub)}</small></div>`;
    const q = c.querySelector('.qplate'); void c.offsetWidth; c.classList.add('on');
    const px = this.px, W = Math.ceil(q.offsetWidth / px), H = Math.ceil(q.offsetHeight / px); const pc = artCanvas(placard(W + 3, H + 3, 41), px, 'qbg'); q.prepend(pc);
    this.game.sfx?.('boss_title'); [...name].forEach((_, i) => setTimeout(() => { engine.shake(0.15); this.game.sfx?.('punch_hit', { pitch: 0.5 + i * 0.05, vol: 0.4 }); }, 150 + i * 60));
    await sleep(dur * 1000); c.classList.remove('on'); await sleep(quick ? 0 : 300);
  }
  bossBar(B) {
    this.bossRef = B; this.boss.classList.toggle('on', !!B); if (!B) return;
    this.boss.querySelector('.bname').textContent = String(B.name || 'UNKNOWN').toUpperCase(); this.boss.querySelector('.btitle').textContent = (B.title || '').toUpperCase();
    skin(this.boss.querySelector('.bplate'), 'brass', { seed: 'boss' + B.name }); this.bossChip = 1; this._bsig = ''; this.bub = []; this.combatT = 5;
  }
  drawBoss(dt) {
    const b = this.bossRef, p = clamp(b.hp / b.maxHp); this.bossChip = Math.max(p, damp(this.bossChip ?? p, p, 2.5, dt));
    const pl = (b.plates || []).map((x) => !!x.alive), p2 = b.phase >= 2, low = p < 0.25, blink = Math.floor(this.t * 4) % 2 === 0;
    if (Math.random() < dt * (p2 ? 10 : 3) && p > 0.02) this.bub.push([22 + Math.random() * (276 - 22) * p, 19, -6 - Math.random() * 6]);
    for (const q of this.bub) q[1] += q[2] * dt; this.bub = this.bub.filter((q) => q[1] > 9);
    const sig = [Math.round(p * 276), Math.round(this.bossChip * 276), pl.join(), p2, low && blink, this.bub.map((q) => (q[0] | 0) + ':' + (q[1] | 0)).join()].join('|');
    this.boss.classList.toggle('p2', p2); this.boss.classList.toggle('low', low);
    if (sig === this._bsig || (this._bT = (this._bT || 0) - dt) > 0) return; this._bsig = sig; this._bT = 1 / 24;
    const { R } = bossTube({ p, c: this.bossChip, plates: pl, p2, low, blink, bub: this.bub, t: this.t * 2 }, 61);
    R.render({ rim: INK, rimA: 0.95, drop: [2, 2], dropA: 0.45, shadowLen: 10, into: this.bossCv });
  }
  // lab report: a riveted case plate, the specimen in a tissue-lined window, a red-oxide ISOLATED stamp
  unlockCard(icon, kicker, title, desc) {
    const c = this.center; c.className = 'centercard unlock'; c.innerHTML = '';
    const sheet = h('div', 'sheet'); c.appendChild(sheet);
    sheet.innerHTML = `<header><b>LAB REPORT</b><em>${esc(kicker)}</em></header>`;
    const row = h('div', 'urow'); sheet.appendChild(row); const win = h('div', 'uwin'); const ic = iconArt(icon, iconScale(), 'ico'); win.appendChild(ic); row.appendChild(win);
    row.appendChild(h('div', 'utxt', `<b>${esc(title)}</b><p>${keyify(esc(desc))}</p>`)); sheet.appendChild(h('i', 'stamp', 'ISOLATED'));
    sheet.appendChild(h('div', 'ugo', '<kbd>E</kbd><span>Continue</span>'));
    void c.offsetWidth; c.classList.add('on'); skin(sheet, 'case', { frame: 7, serial: 'LAB-' + String(hash2(title.length, 5, 1) * 9999 | 0).padStart(4, '0'), seed: 'lab' + title }); skin(win, 'well', { seed: 'labw' + title }); this.game.sfx?.('unlock');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; animIcon(ic, t); if ((t > 1 && (input.hit('KeyE') || input.mouse.lp)) || t > 5) { off(); c.classList.remove('on'); } });
  }
  // permanent skill: the darkened screen, the sprite on a brass-ringed specimen plinth, rays of hazard light, name stencilled
  skillCard(id) {
    const I = skillInfo(id), c = this.center; c.className = 'centercard skill'; c.innerHTML = '';
    const wrap = h('div', 'skw'); c.appendChild(wrap);
    const art = h('div', 'skart'); const sc = 3; const ic = h('canvas', 'ico'); ic.width = ic.height = 20 * sc; ic.dataset.icon = I.icon; ic.style.width = ic.style.height = 20 * sc * artPx() + 'px'; art.appendChild(ic);
    const burst = h('canvas', 'skburst'); burst.width = burst.height = 96; burst.style.width = burst.style.height = 96 * artPx() + 'px'; art.prepend(burst); wrap.appendChild(art);
    wrap.appendChild(h('small', 'skick', esc(I.kick || 'NEW SKILL')));
    wrap.appendChild(h('b', 'skname', esc(String(I.name).toUpperCase())));
    wrap.appendChild(h('p', 'skdesc', keyify(esc(I.desc))));
    wrap.appendChild(h('div', 'ugo', '<kbd>E</kbd><span>Continue</span>'));
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('unlock'); this.flash('#f0e0c8', 0.5);
    const bg = burst.getContext('2d'), gi = ic.getContext('2d'); gi.imageSmoothingEnabled = false;
    let t = 0; const off = engine.on((dt, raw) => {
      t += raw; if (!c.classList.contains('on')) { off(); return; }
      gi.clearRect(0, 0, ic.width, ic.height); if (ICONS[I.icon]) gi.drawImage(getIconSprite(I.icon, Math.floor(t * 8)), 0, 0, ic.width, ic.height);
      // stepped rays (hazard / bone) + a ring of brass rivets
      bg.clearRect(0, 0, 96, 96); const k = Math.floor(t * 8) % 2, rot = Math.floor(t * 4) * (Math.PI / 24);
      for (let i = 0; i < 12; i++) { const a = rot + (i / 12) * TAU; for (let r = 22 + (i % 2) * 4; r < 44 - (i % 2) * 6; r++) { bg.fillStyle = r % 3 === k ? '#f0c050' : '#a8760c'; bg.fillRect(Math.round(48 + Math.cos(a) * r), Math.round(48 + Math.sin(a) * r), 1, 1); } }
      for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU - rot; bg.fillStyle = i % 2 ? '#c8202c' : '#e8c06a'; bg.fillRect(Math.round(48 + Math.cos(a) * 19), Math.round(48 + Math.sin(a) * 19), 1, 1); }
      if ((t > 1.2 && (input.hit('KeyE') || input.hit('Enter') || input.mouse.lp)) || t > 9) { off(); c.classList.remove('on'); }
    });
  }
  // nurse bench: plates refilled (the vitals redraw), a calm line, quiet chime
  benchRest() {
    this.flash('#f0e0c8', 0.5); const e = this.hintEl; e.innerHTML = `<span class="bench">Rested · plates restored · progress saved</span>`; evenW(e); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on');
    clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), 3200); this.game.sfx?.('heal');
  }
  shadeRecovered(d) { const n = d?.glucose ?? 0; this.toast(null, n ? `GLUCOSE RECOVERED +${n}` : 'SHADE DISPERSED'); }
  // ---------- notifications: steel slips, a coloured stencil stripe per kind (top right) ----------
  card(cls, html, life = 4.2) {
    const n = h('div', 'note ' + cls, html); this.notes.prepend(n); skin(n, 'tag', { stripe: NOTE_STRIPE[cls] || '#8a9094', hole: false, seed: cls + (this._nn = (this._nn || 0) + 1) % 7 });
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
    else { const n = this.card('mut', `<header><div><span>DNA SAMPLE</span><b>${esc(def.name)}</b></div></header><div class="prog" style="--p:${Math.max(0, Math.min(1, m.progress || 0)).toFixed(3)}"><i></i></div>`); n.querySelector('header').prepend(this.tagIcon(def.icon)); }
  }
  noteWeapon(id) { const w = ARS.WEAPONS?.[id]; if (!w) return; const n = this.card('gunnote', `<header><div><span>WEAPON ISSUED</span><b>${esc(w.name)}</b></div></header><p>${w.mag} RDS</p>`, 4.5); const g = gunSprite(id, S.look, { w: 40, h: 15, yaw: 0.3 }), c = h('canvas', 'ngun'); c.width = g.width; c.height = g.height; c.getContext('2d').drawImage(g, 0, 0); c.style.width = g.width * this.px + 'px'; const wr = h('div', 'tico gun'); wr.appendChild(c); n.querySelector('header').prepend(wr); }
  levelUp(l) { const n = this.card('lvl', `<header><div><span>PROMOTION</span><b>LEVEL ${l}</b></div></header>`, 3.5); n.querySelector('header').prepend(this.tagIcon('part_nucleus')); this.game.sfx?.('levelup'); }
  noteTrophy(id) { const T = TROPHIES[id]; if (!T) return; const n = this.card('trophy', `<header><div><span>COMMENDATION</span><b>${esc(T.name)}</b></div></header><p>${esc(T.desc)}</p>`, 5); n.querySelector('header').prepend(this.tagIcon('trophy_' + id)); this.game.sfx?.('trophy'); }
  toast(icon, text) { this.card('toast', `<span>${esc(text)}</span>`, 2); }
  // memory: a locket plate — the recollection engraved on a tissue-lined case
  memory(o) {
    const M = MEMORIES[o.n] || { title: 'A Warm Memory', text: 'Something about home...' }; const c = this.center; c.className = 'centercard memory';
    c.innerHTML = `<div class="sheet"><small>MEMORY FRAGMENT</small><b>${esc(M.title)}</b><p>${esc(M.text)}</p><div class="ugo"><kbd>E</kbd><span>Close</span></div></div>`;
    void c.offsetWidth; c.classList.add('on'); skin(c.querySelector('.sheet'), 'case', { frame: 7, seed: 'mem' + o.n }); this.game.sfx?.('memory'); let t = 0; const off = engine.on((dt, raw) => { t += raw; if ((t > 1.5 && (input.hit('KeyE') || input.mouse.lp)) || t > 8) { off(); c.classList.remove('on'); } });
  }
  // death: the screen floods arterial dark; the trace on the monitor strip goes flat; your dog tag, stamped
  async deathScreen() {
    const c = this.center; c.className = 'centercard death'; const shade = !!(this.shade || S.shade);
    c.innerHTML = `<div class="dtag"></div><canvas class="ekg"></canvas><small>${shade ? 'Your glucose drifts where you fell · reclaim it' : 'The nurse is on her way'}</small><div class="dbar"><i></i></div>`;
    const tag = c.querySelector('.dtag'); tag.appendChild(artCanvas(deathTag(), this.px));
    const cvs = c.querySelector('.ekg'), W = 140, H = 26; cvs.width = W; cvs.height = H; cvs.style.width = W * this.px + 'px'; cvs.style.height = H * this.px + 'px'; const g = cvs.getContext('2d'), dbar = c.querySelector('.dbar');
    this.show(false); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('death_sting');
    let t = 0; const off = engine.on((dt, raw) => {
      t += raw; g.clearRect(0, 0, W, H); g.fillStyle = '#1a0a0c'; g.fillRect(0, 0, W, H); g.fillStyle = '#2e1216'; for (let x = 0; x < W; x += 10) g.fillRect(x, 0, 1, H); for (let y = 3; y < H; y += 10) g.fillRect(0, y, W, 1);
      const head = Math.min(W, Math.floor(t * 100));
      for (let x = 0; x < head; x++) { const beat = x < 60 ? ((x % 30) >= 12 && (x % 30) < 16 ? [-3, -9, 7, 1][(x % 30) - 12] : 0) : 0; const y = Math.round(H / 2 + beat); g.fillStyle = x > head - 3 ? '#f0e0c8' : x < 60 ? '#e8ac1c' : '#c8202c'; g.fillRect(x, y, 1, 1); }
      const p = clamp((t - 0.6) / 1.9); dbar.style.setProperty('--p', p.toFixed(3)); if (t > 2.6) off();
    });
    await sleep(2600); off(); c.classList.remove('on'); await sleep(200); this.show(true);
  }
  dispose() {
    this.offTick?.(); this._radioOff?.(); this.unsub.forEach((f) => f()); this.vitals.dispose(); this.armory.dispose(); this.xh.dispose(); removeEventListener('resize', this._rs);
    document.body.classList.remove('aiming', 'cine'); this.el.remove(); for (const n of this.nodes) n.remove();
  }
}

// ---------------------------------------------------------------- small cached objects
let _port = null, _tag = null, FONTS_OK = false; fontsReady.then(() => { FONTS_OK = true; _tag = null; });
/** brass porthole ring (radio portrait frame), 34×34 art px, transparent middle */
function portRing() {
  if (_port) return _port; const R = new Relief(36, 36, { seed: 5 }), cx = 17, cy = 17, ring = R.sub(R.ellipse(cx, cy, 16), R.ellipse(cx, cy, 11.5));
  R.solid(ring, { h: 2.6, bevel: 1.8, profile: 'round', mat: 'brass' }); R.scratches(ring, 4, { seed: 3, col: '#f0d890' });
  for (let s = 0; s < 6; s++) { const a = s * (TAU / 6) + 0.3; R.screw(cx + Math.cos(a) * 13.8, cy + Math.sin(a) * 13.8, 1.1, { mat: 'steel', z: 3 }); }
  return (_port = R.render({ rim: INK, rimA: 0.95, drop: [1, 1], dropA: 0.4 }));
}
/** the dog tag shown on death: stamped steel on a ball chain */
function deathTag() {
  if (_tag) return _tag; const W = 150, H = 58, R = new Relief(W, H, { seed: 9 });
  for (let x = 4; x < W - 4; x += 4) R.solid(R.ellipse(x, 4, 1.6), { h: 1.4, profile: 'dome', mat: 'steel' });
  const m = R.rect(10, 9, W - 22, H - 13, { r: 8 }); R.solid(m, { z: 1, h: 2.6, bevel: 3, mat: 'steel', profile: 'round' }); R.scratches(m, 10, { seed: 2, col: '#e6e4de' }); R.chips(m, { seed: 3, amt: 0.4, primer: '#4e1e16', metal: '#e6e4de' }); R.grime(m, { k: 0.3, bottom: true, y0: 30, span: 25, seed: 4 });
  const rim = R.sub(m, R.grow(R.rect(14, 13, W - 30, H - 21, { r: 6 }), 0)); R.emboss(rim, 0.6, { bevel: 1 });
  const hole = R.ellipse(20, 30, 3.2); R.solid(R.sub(R.ellipse(20, 30, 4.6), hole), { z: 3, h: 1, profile: 'dome', mat: 'steel' }); for (let i = 0; i < hole.length; i++) if (hole[i]) R.C[i] = 0;
  stamp(R, 'PHAGOO  WBC-01', 32, 16, { font: 'RuneMono', size: 12, ls: 1, depth: 1, col: '#1a1410', a: 0.75 });
  stamp(R, 'MEMBRANE', 32, 27, { font: 'Superwide', size: 10, ls: 1, depth: 1.2, col: '#7a1018', a: 0.85 });
  stamp(R, 'RUPTURED', 32, 38, { font: 'Superwide', size: 10, ls: 1, depth: 1.2, col: '#7a1018', a: 0.85 });
  R.paint(R.and(m, R.ellipse(W - 34, 40, 9, 5)), '#5a0a14', { a: 0.55, speck: 0.4 }); // a smear of blood
  return (_tag = R.render({ rim: INK, rimA: 0.95, drop: [2, 2], dropA: 0.5 }));
}
