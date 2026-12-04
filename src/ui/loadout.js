// LOADOUT = the GENOME. The skill tree is the whole screen. Press L / Tab (or click yourself out of combat, or GENOME in the
// pause menu): time stops, the camera dollies onto PHAGOO, the feed switches to the lab and the gene rig bolts itself onto the
// wall around the cell (src/ui/genome.js). Branches grow out of the specimen, one per body part, tier rings around it.
// Click a branch hub (or Q / E) to fly in, F to fly back out, wheel to zoom, drag to pan, arrows to walk the tree,
// click / ENTER on an amber module to express it. DOM: a slim title strip, material counters, a compact readout card and
// projected cost chips / branch tags. Scoped light palette in loadout.css; theme.css fonts + art-pixel sizes. Owner: SKILLTREE.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import * as IC from './icons3d.js';
import { S, bus, slots, stats, buyNode, equip } from '../game/state.js';
import { PARTS, MUTATIONS } from '../game/data.js';
import { clamp, lerp, ease } from '../core/math.js';
import audio from '../audio/audio.js';
import { GeneRig, BAYS, BAY, SOCK_KEYS, hatchShut, TEX, Z_FACE, partName, nodeIconName, partIconName } from './genome.js';
import './loadout.css';

// ================================================================ data
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
const MAT_SHORT = { glucose: 'GLU', protein: 'PRO', lipid: 'LIP', enzyme: 'ENZ' };
// gene effect → [label, stats()/slots() key, format]; unknown keys fall back to "+value"
const FX = {
  hp: ['MASKS', 'maxMasks', 'int'], mask: ['MASKS', 'maxMasks', 'int'], armor: ['HEAVY GUARD', 'armor', 'pct0'], regen: ['MASK REGROW', 'regenEvery', 'every'],
  dmg: ['PUNCH DAMAGE', 'dmg', 'pct'], reach: ['REACH', 'reach', 'pct'], fist: ['FIST SIZE', 'fist', 'pct'], charge: ['CHARGE SPEED', 'charge', 'pct'],
  shield: ['SHIELD', 'shieldMax', 'int'], shieldRegen: ['SHIELD REGEN', 'shieldRegen', 'ps'], parry: ['PARRY', 'parry', 'bool'],
  digest: ['DIGEST SPEED', 'digest', 'pct'], eatHeal: ['VESSEL FILL', 'eatHeal', 'pct'], stomach: ['MEALS HELD', 'stomach', 'int'], exp: ['EXP GAIN', 'exp', 'pct'],
  speed: ['SWIM SPEED', 'speed', 'pct'], spin: ['SPIN POWER', 'spin', 'pct'], dash: ['DASH RANGE', 'dash', 'pct'], engulf: ['ENGULF SPEED', 'engulf', 'pct'],
  venom: ['VENOM', 'venom', 'ps'], shards: ['SHARDS', 'shards', 'int'], spinPoison: ['SPIN POISON', 'spinPoison', 'num'], bonusMat: ['BONUS PROTEIN', 'bonusMat', 'addint'],
  weakT: ['DIZZY TIME', 'weakT', 'addpct'], acidRes: ['ACID GUARD', 'toxRes', 'pct0'], digestGlu: ['DIGEST GLUCOSE', 'digestGlu', 'addpct'], lowRegen: ['LAST-MASK REGROW', 'lowRegen', 'bool'],
  cdr: ['COOLDOWNS', 'cdr', 'neg'], sprint: ['SPRINT', 'sprint', 'addpct'], secondWind: ['SECOND WIND', 'secondWind', 'bool'], aslot: ['ACTIVE SOCKETS', 'active', 'int'], pslot: ['PASSIVE SOCKETS', 'passive', 'int'],
  gunDmg: ['ROUND DAMAGE', 'gunDmg', 'addpct'], gunMag: ['MAGAZINE', 'gunMag', 'addint'], gunRate: ['FIRE RATE', 'gunRate', 'addpct'], gunReload: ['RELOAD TIME', 'gunReload', 'neg'],
  gunSplit: ['SPLIT ROUNDS', 'gunSplit', 'bool'], gunPierce: ['PIERCING', 'gunPierce', 'bool'], gunBlast: ['IMPACT BURST', 'gunBlast', 'bool'],
};
const STATE_NAME = { own: 'EXPRESSED', ready: 'READY', poor: 'NEED MATERIALS', lock: 'LOCKED', sealed: 'SEALED' };
const IN_T = 1.25, OUT_T = 1.3, SWAP_IN = 0.3, SWAP_OUT = 0.45, FLY_IN = 1.05;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];

// ================================================================ tiny utils
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const have = (k) => Math.floor(k === 'glucose' ? S.glucose || 0 : S.mats?.[k] || 0);
const nice = (n) => { n = Math.floor(n || 0); return n >= 100000 ? Math.round(n / 1000) + 'K' : String(n); };
const code = (id) => String(id).replace(/(\d+)$/, '-$1').toUpperCase();
const tkey = (x) => (x ? `${x.kind}:${x.id || x.pk || ''}:${x.sk || ''}:${x.i ?? ''}` : '');
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const artPx = () => (innerHeight >= 1400 ? 4 : innerHeight >= 900 ? 3 : 2); // theme.css --px tiers
function smoothDamp(c, t, vel, k, T, dt) { // critically damped (Unity SmoothDamp)
  const w = 2 / Math.max(1e-4, T), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = c - t, tmp = ((vel[k] || 0) + w * ch) * dt;
  vel[k] = ((vel[k] || 0) - w * tmp) * e; let o = t + (ch + tmp) * e; if (t - c > 0 === o > t) { o = t; vel[k] = (o - t) / Math.max(dt, 1e-5); } return o;
}
const fmt = (k, v) => {
  v = +v || 0;
  switch (k) {
    case 'int': return String(Math.round(v)); case 'pct': return `${Math.round(v * 100)}%`; case 'pct0': return `${Math.round(v * 100)}%`; case 'addpct': return `+${Math.round(v * 100)}%`;
    case 'addint': return `+${Math.round(v)}`; case 'neg': return v ? `-${Math.round(v * 100)}%` : '0%'; case 'bool': return v ? 'ON' : 'OFF'; case 'every': return v > 0 ? `${Math.round(v)}S` : 'OFF';
    case 'ps': return `${Math.round(v)}/S`; default: return String(Math.round(v * 10) / 10);
  }
};
// pixel icons (icons3d sprites at native 20 px)
const _url = new Map();
function iconURL(name) {
  if (!name) return null; if (_url.has(name)) return _url.get(name); let u = null;
  try { if (IC.ICONS?.[name]) { const c = IC.getIconSprite?.(name, 0); if (c?.width) u = c.toDataURL(); } } catch {}
  _url.set(name, u); return u;
}
const icon = (name, cls = '') => { const u = iconURL(name); return u ? `<img class="lo-ic ${cls}" src="${u}" alt="">` : `<i class="lo-ic lo-icx ${cls}"></i>`; };

// ================================================================ the screen
const _v = V3(), _w = V3(), _ndc = new THREE.Vector2();
// pointerdown is preventDefault'ed (no text selection, no mouse.l leaking into the frozen game), which also mutes the
// compatibility mousemove while a button is held: forward it so the drawn cursor and input.mouse keep tracking a drag
const fwdMove = (e) => dispatchEvent(new MouseEvent('mousemove', { clientX: e.clientX, clientY: e.clientY }));
// the lab feed: bright, neutral, no rim tint; the board itself is unlit enamel
const LAB = { hemiSky: new THREE.Color(0xffffff), hemiGnd: new THREE.Color(0xaab3b0), key: new THREE.Color(0xfff6ea), fill: new THREE.Color(0xf4f6f2), bg: new THREE.Color(0xe7e4d9), ink: new THREE.Color(0.1, 0.12, 0.13) };
export class LoadoutScreen {
  constructor(ui) {
    this.ui = ui; this.phase = null; this.t = 0; this.rig = null; this.cam = {}; this.vel = {}; this.view = { cx: 0, cy: 0, k: 1 }; this.focus = { kind: 'overview' };
    this.debug = { // screenshot / test helpers (window.__loadout.debug)
      rich: () => { S.glucose = 9999; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 99; bus.emit('stats'); return 'ok'; },
      poor: () => { S.glucose = 30; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 0; bus.emit('stats'); return 'ok'; },
      ch2: (on = true) => { S.flags.ch2 = !!on; if (!on) delete S.flags.rigHatch; if (this.rig?.built) { this.rig.pendingHatch = !!on && !S.flags.rigHatch; if (this.rig.pendingHatch && this.phase === 'on') this.hatchT = 0.3; if (!on) this.rig.sync(true); } bus.emit('stats'); return 'ok'; },
      muts: () => { for (const id of Object.keys(MUTATIONS)) S.mutations[id] = { lv: 1 + (id.length % 3), xp: 0 }; bus.emit('mutation'); return 'ok'; },
      nodes: (ids) => { for (const id of ids) S.nodes[id] = true; bus.emit('node'); bus.emit('stats'); return 'ok'; },
      state: () => ({ phase: this.phase, focus: this.focus, hover: this.hover, sel: this.sel, A: this.A, k: this.view.k, kNow: this.kNow, hatch: this.rig?.hatchState, area: this.area }),
      hover: (t) => { this.forceHover = t ? (typeof t === 'string' ? { kind: 'node', id: t } : t) : null; return 'ok'; },
      focus: (f) => { this.setFocus(f, true); return 'ok'; },
      select: (id) => { this.select({ kind: 'node', id }, true); return 'ok'; },
      express: (id) => this.express(id),
      zoom: (k) => { this.zoomTo(k); return 'ok'; },
    };
  }
  get isOpen() { return !!this.phase; }
  toggle(o) { if (this.phase) { if (this.phase !== 'out') this.close(); } else this.open(o); }
  sfx(n, o) { const g = this.g; try { if (g?.sfx) g.sfx(n, o); else audio.play(n, o); } catch {} }

  // ---------------------------------------------------------------- open / close
  open(opts = {}) {
    const g = this.ui.game, P = g?.player;
    if (this.phase || !g || !P || P.dead || g.cutscene || g.paused || g.transitioning || this.ui.open || engine.rig.override) return false;
    this.g = g; this.P = P; this.m = P.model;
    this.hover = null; this.hoverShown = null; this.sel = null; this.roKey = ''; this.hoverClearT = 0; this.press = null; this.forceHover = null; this.fly = null;
    try { this.rig ||= new GeneRig(); this.rig.cue = (n, x) => this.cue(n, x); this.rig.pendingHatch = !hatchShut() && !S.flags?.rigHatch; this.rig.attach(engine.scene, P, this.m); }
    catch (e) { console.error('[loadout] rig failed', e); this.rig?.detach?.(); return false; }
    try { this.buildDom(); } catch (e) { console.error('[loadout] build failed', e); this.dom?.remove(); this.dom = null; this.rig.detach(); return false; }
    this.phase = 'in'; this.pt = 0; this.t = 0; this.A = 0; this.A0 = 1; this.labK = 0; this.swapped = false; this.blinked = false; this.lastSfx = 0; this.shake = 0; this.kick = null; this.hatchT = 0;
    const sc = engine.scene, pu = engine.paint?.uniforms, uv = (n) => pu?.get(n)?.value;
    this.prev = {
      timeScale: engine.timeScale, override: engine.rig.override, fogC: sc.fog?.color?.clone(), fogD: sc.fog?.density, bg: sc.background?.isColor ? sc.background.clone() : null, envI: sc.environmentIntensity,
      hemi: engine.hemi && { s: engine.hemi.color.clone(), g: engine.hemi.groundColor.clone(), i: engine.hemi.intensity }, key: engine.key && { c: engine.key.color.clone(), i: engine.key.intensity },
      rim: engine.rim && { c: engine.rim.color.clone(), i: engine.rim.intensity }, fill: engine.fill && { c: engine.fill.color.clone(), i: engine.fill.intensity },
      vig: engine.vignette && { o: engine.vignette.offset, d: engine.vignette.darkness }, bloom: engine.bloom?.intensity, final: engine.passFinal?.enabled,
      paint: pu && { ink: uv('uInkC')?.clone?.(), edge: uv('uEdgeK'), dith: uv('uPaint'), paper: uv('uPaper'), lev: uv('uLevels'), inkK: uv('uInk') },
    };
    g.paused = true; g.loadoutOpen = true; engine.timeScale = 0; g.hud?.show?.(false); try { audio.setLowpass?.(0.72); } catch {}
    // camera: start exactly where the game camera is, in the rig's frontal parameters
    const R = engine.rig, cp = engine.camera.position, U = this.rig.U || 1, zf = Z_FACE * U;
    this.cam = { cx: (cp.x - P.x) / U, cy: (R.y - P.y) / U, ld: Math.log(Math.max(1, cp.z - zf)), po: cp.y - R.y }; this.cam0 = { ...this.cam }; this.vel = {};
    this.pixelate(); this.measure();
    this.focus = opts.focus || { kind: 'overview' }; const T = this.viewFor(this.focus); this.view = { ...T };
    this.fly = { t: 0, T: FLY_IN, from: { ...this.cam }, bump: 0 };
    this.m?.face?.set?.('determined', 1.2); this.exprT = 1.4; this.puffT = 0.8;
    this.off = engine.on((dt, raw) => this.tick(raw)); this.offLate = engine.onLate(() => this.late()); this.wall = performance.now();
    this.offKey?.(); this.offKey = input.onKey((c, e) => this.onKey(c, e));
    const dirty = () => (this.dirty = true); this.unsub = ['stats', 'node', 'equip', 'mutation', 'glucose', 'levelup', 'skill'].map((e) => bus.on(e, dirty));
    this.onResize = () => { this.pixelate(); this.measure(); if (this.focus.kind !== 'free') this.setFocus(this.focus, false, true); }; addEventListener('resize', this.onResize);
    this.renderAll(); requestAnimationFrame(() => this.dom?.classList.add('in'));
    this.sfx('ui_open'); this.sfx('current_whoosh', { vol: 0.35, pitch: 0.7, delay: 0.1 });
    return true;
  }
  close() {
    if (!this.phase || this.phase === 'out') return; this.A0 = this.A; this.phase = 'out'; this.pt = 0; this.blinked = false; this.hover = null; this.hoverShown = null; this.sel = null; this.endPress(); this.fly = null;
    this.dom.classList.remove('in', 'ready'); this.dom.classList.add('out'); this.setCursor(null); this.sfx('ui_close'); this.sfx('gun_bolt', { vol: 0.35, pitch: 0.8, delay: 0.12 });
    this.m?.face?.set?.('happy', 0.6);
  }
  finish() {
    if (!this.phase) return; const g = this.g, p = this.prev || {}; this.phase = null;
    this.off?.(); this.offLate?.(); this.offKey?.(); this.offKey = null; this.unsub?.forEach((f) => f()); this.unsub = null; removeEventListener('resize', this.onResize); this.endPress();
    this.showWorld(); this.applyLab(0); this.rig?.detach();
    engine.rig.override = p.override || null; engine.timeScale = p.timeScale ?? 1; this.unpixelate();
    if (g) { g.paused = false; g.loadoutOpen = false; g.hud?.show?.(true); } try { audio.setLowpass?.(0); } catch {}
    this.setCursor(null); const dom = this.dom; this.dom = null; this.tagEls = null; dom?.remove();
    bus.emit('loadout:close');
  }
  // the rig renders on the UI art-pixel grid (theme.css --px): 360 rows at 720p and 1080p, so 3D pixels match the DOM's
  pixelate() { const px = artPx(); try { engine.renderer.setPixelRatio(1 / px); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } catch {} this.rig?.pfxScale?.(innerHeight / px, engine.camera.fov); }
  unpixelate() { try { engine.resize(); } catch { try { const pr = engine.pixRatio(); engine.renderer.setPixelRatio(pr); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } catch {} } }
  // the lab feed: world hidden (not fogged: the cell sits at the same depth as the world); flat enamel colours, dark ink outlines
  hideWorld() {
    if (this.hidden) return; const keep = new Set([this.rig?.root, this.P?.obj, engine.hemi, engine.key, engine.key?.target, engine.rim, engine.fill, this.m?.cape?.mesh].filter(Boolean));
    this.hidden = []; for (const o of engine.scene.children) if (!keep.has(o) && o.visible) { o.visible = false; this.hidden.push(o); }
    const sc = engine.scene; if (sc.fog) sc.fog.density = 0; if (sc.background?.isColor) sc.background.copy(LAB.bg); this.swapped = true;
    // no tone curve / vignette over the lab (the enamel keeps its exact colours); undithered palette, constant-depth ink outlines
    if (engine.passFinal) engine.passFinal.enabled = false;
    const pu = engine.paint?.uniforms; if (pu) { const s = (n, v) => { const u = pu.get(n); if (u) u.value = v; }; s('uPaint', 0); s('uPaper', 1); s('uLevels', 32); s('uInk', 1); s('uEdgeK', 0); pu.get('uInkC')?.value?.copy?.(LAB.ink); }
  }
  showWorld() {
    if (!this.hidden) return; for (const o of this.hidden) o.visible = true; this.hidden = null; const p = this.prev || {}, sc = engine.scene;
    if (sc.fog && p.fogD != null) { sc.fog.density = p.fogD; if (p.fogC) sc.fog.color.copy(p.fogC); } if (p.bg && sc.background?.isColor) sc.background.copy(p.bg); this.swapped = false;
    if (engine.passFinal && p.final != null) engine.passFinal.enabled = p.final;
    const pu = engine.paint?.uniforms, q = p.paint; if (pu && q) { const s = (n, v) => { const u = pu.get(n); if (u && v != null) u.value = v; }; s('uPaint', q.dith); s('uPaper', q.paper); s('uLevels', q.lev); s('uInk', q.inkK); s('uEdgeK', q.edge); if (q.ink) pu.get('uInkC')?.value?.copy?.(q.ink); }
  }
  applyLab(k) {
    const p = this.prev; if (!p) return; this.labK = k;
    if (engine.hemi && p.hemi) { engine.hemi.color.copy(p.hemi.s).lerp(LAB.hemiSky, k); engine.hemi.groundColor.copy(p.hemi.g).lerp(LAB.hemiGnd, k); engine.hemi.intensity = lerp(p.hemi.i, 1.55, k); }
    if (engine.key && p.key) { engine.key.color.copy(p.key.c).lerp(LAB.key, k); engine.key.intensity = lerp(p.key.i, 1.9, k); }
    if (engine.rim && p.rim) engine.rim.intensity = lerp(p.rim.i, 0, k);
    if (engine.fill && p.fill) { engine.fill.color.copy(p.fill.c).lerp(LAB.fill, k); engine.fill.intensity = lerp(p.fill.i, 3, k); }
    if (p.envI != null) engine.scene.environmentIntensity = lerp(p.envI, 0.15, k);
    if (engine.vignette && p.vig) { engine.vignette.offset = lerp(p.vig.o, 0.5, k); engine.vignette.darkness = lerp(p.vig.d, 0, k); }
    if (engine.bloom && p.bloom != null) engine.bloom.intensity = lerp(p.bloom, 0, k); // lamps read as lit enamel, no glow halos
  }

  // ---------------------------------------------------------------- DOM
  buildDom() {
    const el = (this.dom = document.createElement('div')); el.className = 'loadout';
    el.innerHTML = `
      <div class="lo-stage"></div>
      <div class="lo-tags"></div>
      <header class="lo-head">
        <button class="lo-ret" data-act="close"><kbd>L</kbd><span>BACK</span></button>
        <div class="lo-id"><b>GENOME</b><span class="lo-ids"></span><span class="lo-prog"></span></div>
        <div class="lo-keys"></div>
        <div class="lo-res">${MATS.map((k) => `<div class="lo-mat" data-res="${k}">${icon(k)}<b>${nice(have(k))}</b><small>${MAT_SHORT[k]}</small></div>`).join('')}</div>
      </header>
      <section class="lo-card"><div class="lo-cd"></div></section>
      <div class="lo-shut"></div>`;
    (this.ui.root || document.getElementById('ui')).appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, { stage: q('.lo-stage'), tags: q('.lo-tags'), head: q('.lo-head'), idS: q('.lo-ids'), prog: q('.lo-prog'), card: q('.lo-card'), cd: q('.lo-cd'), keysEl: q('.lo-keys'), shut: q('.lo-shut') });
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('pointerover', (e) => this.onOver(e)); el.addEventListener('pointerout', (e) => this.onOut(e));
    el.addEventListener('pointermove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.overStage = e.target === this.stage; });
    this.stage.addEventListener('pointerdown', (e) => this.onDown(e));
    this.stage.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); this.onWheel(e); }, { passive: false });
    this.stage.addEventListener('dblclick', () => { if (this.phase === 'on') this.setFocus({ kind: 'overview' }, true); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.mat = {}; for (const k of MATS) { const e = q(`.lo-mat[data-res="${k}"]`); this.mat[k] = { el: e, b: e.querySelector('b'), v: have(k), shown: have(k) }; }
    this.buildTags();
  }
  buildTags() {
    this.tagEls = []; const T = this.tags; T.innerHTML = '';
    const add = (cls, kind, extra = {}) => { const e = document.createElement(extra.btn ? 'button' : 'div'); e.className = 'lo-tag ' + cls; if (extra.data) Object.assign(e.dataset, extra.data); e.style.visibility = 'hidden'; T.appendChild(e); const t = { e, kind, ...extra, vis: false, x: -1, y: -1, html: '' }; this.tagEls.push(t); return t; };
    for (const b of BAYS) add('hub', 'hub', { pk: b.pk, btn: true, data: { act: 'bay', pk: b.pk } });
    for (const nd of this.rig.nodes.values()) add('cost', 'cost', { id: nd.id });
    for (const kind of ['active', 'passive']) for (let i = 0; i < 3; i++) add('sock', 'sock', { sk: kind, i });
  }
  renderAll() { this.renderHead(); this.renderCard(true); this.renderFoot(); this.renderTags(); }
  measure() { // screen rects the camera frames into: the whole stage under the title strip; a zoomed branch keeps clear of the card
    if (!this.dom) return; const W = innerWidth, H = innerHeight, px = artPx(), hb = this.head.offsetTop + this.head.offsetHeight;
    const cl = this.card.offsetLeft || W * 0.75, ct = Math.min(this.card.offsetTop || H * 0.7, H - px * 110);
    this.area = { l: px * 4, r: W - px * 4, t: hb + px * 2, b: H - px * 4 };
    this.areasZ = [{ l: px * 4, r: cl - px * 4, t: hb + px * 2, b: H - px * 18 }, { l: px * 4, r: W - px * 4, t: hb + px * 2, b: ct - px * 4 }]; // left of the card | above it
  }
  geneCount() { let own = 0, tot = 0, ready = 0; for (const nd of this.rig?.nodes?.values() || []) { tot++; if (S.nodes?.[nd.id]) own++; else if (this.nodeState(nd.id) === 'ready') ready++; } return { own, tot, ready }; }
  renderHead() {
    const c = this.geneCount(); this.idS.textContent = `SPECIMEN PHG-0451 · LV ${S.level || 1}`;
    this.prog.innerHTML = `<b>${c.own}</b>/${c.tot}${c.ready ? `<em>${c.ready} READY</em>` : ''}`;
    for (const k of MATS) { const L = this.mat[k]; const v = have(k); if (v !== L.v) { L.el.classList.remove('up', 'down'); void L.el.offsetWidth; L.el.classList.add(v > L.v ? 'up' : 'down'); } L.v = v; }
  }
  renderFoot() {
    const K2 = (k, t) => `<span><kbd>${k}</kbd>${t}</span>`;
    this.keysEl.innerHTML = [K2('CLICK', 'EXPRESS'), K2('Q E', 'BRANCH'), K2('WHEEL', 'ZOOM'), K2('DRAG', 'PAN'), K2('F', 'WHOLE TREE')].join('');
  }
  // projected tags: content here, positions in late()
  renderTags() {
    if (!this.tagEls) return; const sl = slots();
    for (const t of this.tagEls) {
      let html = '';
      if (t.kind === 'hub') {
        const r = this.rig.bays.get(t.pk); if (!r) continue; const sealed = r.sealed;
        html = sealed ? `<span>${partName(t.pk)}</span><em class="sealed">SEALED</em>` : `<span>${partName(t.pk)}</span><em>${r.own}/${r.n}</em>`;
        t.e.classList.toggle('foc', this.focus.kind === 'bay' && this.focus.pk === t.pk); t.e.classList.toggle('done', !sealed && r.n > 0 && r.own >= r.n); t.e.classList.toggle('rdy', !sealed && r.ready > 0);
      } else if (t.kind === 'cost') {
        const nd = this.rig.nodes.get(t.id), st = this.nodeState(t.id); t.st = st;
        html = st === 'own' || st === 'sealed' ? '' : MATS.filter((k) => nd.n.cost?.[k]).map((k) => `<span class="${have(k) >= nd.n.cost[k] ? '' : 'short'}">${icon(k)}${nice(nd.n.cost[k])}</span>`).join('');
        t.e.className = 'lo-tag cost s-' + st;
      } else if (t.kind === 'sock') {
        const lock = t.i >= (sl[t.sk] || 0); html = `<kbd>${SOCK_KEYS[t.sk][t.i]}</kbd>`; t.e.classList.toggle('lock', lock); t.e.classList.toggle('full', !!S.equipped?.[t.sk]?.[t.i]);
      }
      if (t.html !== html) { t.html = html; t.e.innerHTML = html; }
    }
  }

  // ---------------------------------------------------------------- the readout card
  roTarget() {
    const h = this.overStage || this.forceHover ? this.hoverShown : null, t = h || this.sel;
    if (t) return { ...t, key: tkey(t) };
    if (this.focus.kind === 'bay') return { kind: 'hub', pk: this.focus.pk, key: 'hub:' + this.focus.pk };
    return { kind: 'overview', key: 'overview' };
  }
  renderCard(force) {
    if (!this.dom) return; const T = this.roTarget(); if (!force && T.key === this.roKey) return; const swap = T.key !== this.roKey; this.roKey = T.key;
    let html = '';
    try {
      if (T.kind === 'node') html = this.nodeHTML(T.id);
      else if (T.kind === 'hub') html = this.hubHTML(T.pk);
      else if (T.kind === 'socket') html = this.socketHTML(T.sk, T.i);
      else html = this.overviewHTML();
    } catch (e) { console.error('[loadout] readout', e); html = '<p class="cd-p">SIGNAL LOST</p>'; }
    this.cd.innerHTML = html; this.card.dataset.kind = T.kind;
    if (swap) { this.cd.classList.remove('swap'); void this.cd.offsetWidth; this.cd.classList.add('swap'); }
  }
  nodeState(id) { const nd = this.rig?.nodes?.get(id); return nd ? this.rig.nodeState(nd) : 'lock'; }
  fxRows(n, own) {
    let a = {}, b = {};
    try { const was = S.nodes[n.id]; S.nodes[n.id] = false; a = { ...stats(), ...slots() }; S.nodes[n.id] = true; b = { ...stats(), ...slots() }; if (was === undefined) delete S.nodes[n.id]; else S.nodes[n.id] = was; } catch {}
    return Object.keys(n.fx || {}).map((k) => {
      const f = FX[k]; if (!f || a[f[1]] === undefined) return `<div class="cd-fx"><span>${esc(k.replace(/([A-Z])/g, ' $1').toUpperCase())}</span><b>+${esc(n.fx[k])}</b></div>`;
      const A = fmt(f[2], a[f[1]]), B = fmt(f[2], b[f[1]]);
      return `<div class="cd-fx${own ? ' own' : ''}"><span>${f[0]}</span>${A === B ? '' : `<i>${A}</i><em>&gt;</em>`}<b>${B}</b></div>`;
    }).join('');
  }
  costHTML(cost, st) {
    return `<div class="cd-cost">${MATS.filter((k) => cost?.[k]).map((k) => { const h = have(k), ok = h >= cost[k]; return `<span class="${ok ? 'ok' : 'short'}">${icon(k)}<b>${nice(cost[k])}</b><small>${ok || st === 'lock' ? MAT_SHORT[k] : `HAVE ${nice(h)}`}</small></span>`; }).join('')}</div>`;
  }
  nodeHTML(id) {
    const nd = this.rig.nodes.get(id); if (!nd) return this.overviewHTML(); const n = nd.n, pk = nd.pk, st = this.nodeState(id);
    if (st === 'sealed') return this.sealedHTML(pk);
    const reqs = (n.req || []).map((r) => { for (const p of Object.values(PARTS)) { const x = p.nodes?.find((q) => q.id === r); if (x) return x; } return { id: r, name: r }; });
    const miss = reqs.filter((r) => !S.nodes?.[r.id]);
    const act = st === 'own' ? '' : st === 'ready' ? `<button class="cd-go" data-act="express" data-id="${id}"><span>EXPRESS</span><kbd>ENTER</kbd></button>`
      : st === 'lock' ? `<div class="cd-need"><span>REQUIRES</span>${miss.map((r) => `<b>${esc(r.name).toUpperCase()}</b>`).join('<i>+</i>')}</div>`
        : `<div class="cd-need bad"><span>SHORT ON</span>${MATS.filter((k) => n.cost?.[k] > have(k)).map((k) => `<b>${nice(n.cost[k] - have(k))} ${MAT_SHORT[k]}</b>`).join('<i>+</i>')}</div>`;
    return `
      <div class="cd-top">${icon(nodeIconName(pk, n), 'big')}<div class="cd-tt"><small>${partName(pk)} · TIER ${ROMAN[nd.t] || nd.t + 1}</small><h3>${esc(n.name).toUpperCase()}</h3></div><span class="cd-st s-${st}">${STATE_NAME[st]}</span></div>
      <p class="cd-p">${esc(n.desc)}</p>
      <div class="cd-fxs">${this.fxRows(n, st === 'own')}</div>
      ${st === 'own' ? '' : this.costHTML(n.cost, st)}
      ${act ? `<div class="cd-act">${act}</div>` : ''}`;
  }
  hubHTML(pk) {
    const r = this.rig.bays.get(pk), P = PARTS[pk]; if (!r || !P) return this.overviewHTML(); if (r.sealed) return this.sealedHTML(pk);
    const pips = r.nodes.map((nd) => `<i class="s-${this.nodeState(nd.id)}"></i>`).join('');
    const foc = this.focus.kind === 'bay' && this.focus.pk === pk;
    return `
      <div class="cd-top">${icon(partIconName(pk), 'big')}<div class="cd-tt"><small>BRANCH ${BAY[pk]?.no || ''}</small><h3>${partName(pk)}</h3></div><span class="cd-st s-${r.own >= r.n ? 'own' : r.ready ? 'ready' : 'info'}">${r.own}/${r.n}</span></div>
      <p class="cd-p">${esc(P.desc)}</p>
      <div class="cd-pips">${pips}</div>
      ${pk === 'nucleus' ? this.sockSummary() : ''}
      <div class="cd-act">${foc ? `<button class="cd-btn" data-act="overview"><span>WHOLE TREE</span><kbd>F</kbd></button>` : `<button class="cd-btn" data-act="bay" data-pk="${pk}"><span>ZOOM IN</span><kbd>CLICK</kbd></button>`}</div>`;
  }
  sockSummary() {
    const sl = slots();
    return `<div class="cd-socks">${['active', 'passive'].map((kind) => `<div><small>${kind.toUpperCase()}</small>${[0, 1, 2].map((i) => { const id = S.equipped?.[kind]?.[i], d = MUTATIONS[id], lock = i >= sl[kind];
      return `<button class="cd-sock${lock ? ' lock' : ''}${d ? ' full' : ''}" data-act="sock" data-sk="${kind}" data-i="${i}">${d && !lock ? icon(d.icon) : ''}</button>`; }).join('')}</div>`).join('')}</div>`;
  }
  socketHTML(kind, i) {
    const sl = slots(), lock = i >= sl[kind], id = S.equipped?.[kind]?.[i], d = MUTATIONS[id];
    const opener = PARTS.nucleus?.nodes.find((n) => n.fx?.[kind === 'active' ? 'aslot' : 'pslot'] && !S.nodes?.[n.id]);
    const owned = Object.keys(MUTATIONS).filter((m) => MUTATIONS[m].type === kind && (S.mutations?.[m]?.lv || 0) > 0);
    const rack = lock ? '' : owned.length ? `<div class="cd-rack">${owned.map((m) => `<button class="cd-cart${m === id ? ' on' : ''}" data-act="load" data-id="${m}" data-sk="${kind}" data-i="${i}" title="${esc(MUTATIONS[m].name)}">${icon(MUTATIONS[m].icon)}</button>`).join('')}</div>` : '<p class="cd-p dim">No stolen genes of this kind yet. Eat germs to steal them.</p>';
    return `
      <div class="cd-top">${d && !lock ? icon(d.icon, 'big') : `<i class="lo-ic big ${lock ? 'lo-haz' : 'lo-icx'}"></i>`}<div class="cd-tt"><small>${kind.toUpperCase()} SOCKET · KEY ${SOCK_KEYS[kind][i]}</small><h3>${lock ? 'LOCKED' : d ? esc(d.name).toUpperCase() : 'EMPTY'}</h3></div>${d && !lock ? `<span class="cd-st s-own">LV ${'I'.repeat(S.mutations?.[id]?.lv || 1)}</span>` : ''}</div>
      <p class="cd-p">${lock ? (opener ? `Express ${esc(opener.name).toUpperCase()} in the NUCLEUS branch to unbolt it.` : 'Defeat a boss to unbolt this socket.') : d ? esc(d.lv?.[(S.mutations?.[id]?.lv || 1) - 1] || d.desc) : `Pick ${kind === 'active' ? 'an active' : 'a passive'} gene to plug in.`}</p>
      ${rack}
      ${d && !lock ? `<div class="cd-act"><button class="cd-btn" data-act="eject" data-sk="${kind}" data-i="${i}"><span>EJECT</span><kbd>X</kbd></button></div>` : ''}`;
  }
  sealedHTML(pk) {
    return `
      <div class="cd-top"><i class="lo-ic big lo-haz"></i><div class="cd-tt"><small>${partName(pk)}</small><h3>SEALED</h3></div><span class="cd-st s-sealed">CH-II</span></div>
      <p class="cd-p">Bolted shut. Clear CHAPTER I (the Gum Breach) to unseal these genes.</p>`;
  }
  overviewHTML() {
    const c = this.geneCount(), seg = Math.min(24, c.tot), on = Math.round((c.own / Math.max(1, c.tot)) * seg);
    return `
      <div class="cd-top">${icon('part_nucleus', 'big')}<div class="cd-tt"><small>SPECIMEN PHG-0451</small><h3>GENOME</h3></div><span class="cd-st s-${c.ready ? 'ready' : 'info'}">${c.own}/${c.tot}</span></div>
      <div class="cd-bar">${Array.from({ length: seg }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</div>
      <p class="cd-p">${c.ready ? `${c.ready} gene${c.ready > 1 ? 's' : ''} ready to express. Look for the amber modules.` : 'Nothing affordable yet. Bring back glucose and materials from the field.'}</p>`;
  }

  // ---------------------------------------------------------------- interaction: DOM
  onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !this.dom?.contains(b) || (this.phase !== 'on' && this.phase !== 'in') || b.disabled) return; const a = b.dataset.act, d = b.dataset;
    if (e.detail) b.blur?.();
    if (a === 'close') this.close();
    else if (a === 'bay') { this.sel = null; this.setFocus({ kind: 'bay', pk: d.pk }, true); this.sfx('ui_click', { vol: 0.6 }); }
    else if (a === 'overview') this.setFocus({ kind: 'overview' }, true);
    else if (a === 'express') this.express(d.id);
    else if (a === 'sock') { this.select({ kind: 'socket', sk: d.sk, i: +d.i }); this.sfx('ui_click', { vol: 0.5 }); }
    else if (a === 'eject') this.eject(d.sk, +d.i);
    else if (a === 'load') this.loadCart(d.id, d.sk, +d.i);
  }
  onOver(e) { const t = e.target.closest?.('[data-act]'); if (!t || !this.dom?.contains(t)) return; if (t !== this.hovEl) { this.hovEl = t; if (!t.disabled && this.t - this.lastSfx > 0.05) { this.lastSfx = this.t; this.sfx('ui_hover', { vol: 0.25 }); } } }
  onOut(e) { const t = e.target.closest?.('[data-act]'); if (!t || t.contains(e.relatedTarget)) return; if (this.hovEl === t) this.hovEl = null; }
  setCursor(c) { const el = this.ui.cursor; if (!el) return; el.classList.toggle('gn-hot', c === 'hot'); el.classList.toggle('gn-grab', c === 'grab'); }

  // ---------------------------------------------------------------- interaction: 3D stage (pick, click, drag-pan, wheel-zoom)
  ndc(x, y) { return _ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); }
  onDown(e) {
    if (this.phase !== 'on') return; if (e.button !== 0 && e.button !== 2 && e.button !== 1) return; e.preventDefault(); this.endPress();
    this.mx = e.clientX; this.my = e.clientY; this.overStage = true;
    const hit = this.rig ? this.rig.pick(this.ndc(e.clientX, e.clientY), engine.camera) : null;
    const d = (this.press = { x: e.clientX, y: e.clientY, btn: e.button, hit, moved: false, cx: this.view.cx, cy: this.view.cy });
    const mv = (ev) => {
      this.mx = ev.clientX; this.my = ev.clientY; fwdMove(ev); const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 5) { d.moved = true; this.fly = null; this.focus = { kind: 'free' }; this.renderTags(); }
      if (!d.moved) return;
      const upu = 1 / (artPx() * TEX * this.view.k); this.view.cx = d.cx - dx * upu; this.view.cy = d.cy + dy * upu; this.clampView(this.view, this.view.A); this.setCursor('grab');
    };
    const up = () => { const moved = d.moved; this.dragOff?.(); this.dragOff = null; this.press = null; this.setCursor(null); if (!moved && d.btn === 0) this.clickStage(hit); };
    this.dragOff = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  endPress() { this.dragOff?.(); this.dragOff = null; this.press = null; }
  // zoom stops: whole-pixel icon scales (crisp at rest) between the whole-tree view and 4x
  stops() { const o = this.viewFor({ kind: 'overview' }).k; return [...new Set([o, 1, 1.5, 2, 3, 4].filter((k) => k >= o - 1e-3).map((k) => Math.round(k * 1000) / 1000))].sort((a, b) => a - b); }
  zoomTo(k1, sx, sy) {
    const v = this.view, k0 = v.k; if (Math.abs(k1 - k0) < 1e-4) return;
    const A = v.A || this.area, px = sx ?? (A.l + A.r) / 2, py = sy ?? (A.t + A.b) / 2, p = this.rig.planePoint(this.ndc(px, py), engine.camera, Z_FACE, _w);
    if (p) { v.cx = p.x + (v.cx - p.x) * (k0 / k1); v.cy = p.y + (v.cy - p.y) * (k0 / k1); }
    v.k = k1; this.clampView(v, v.A); this.fly = null; this.focus = { kind: 'free' }; this.renderTags();
    this.sfx('ui_tick', { vol: 0.18, pitch: k1 > k0 ? 1.2 : 0.85 });
  }
  onWheel(e) {
    if (this.phase !== 'on') return; const now = performance.now(); if (now - (this.wheelT || 0) < 90) return; this.wheelT = now;
    const st = this.stops(), k = this.view.k, k1 = e.deltaY < 0 ? st.find((s) => s > k + 1e-3) : [...st].reverse().find((s) => s < k - 1e-3);
    if (k1 == null) { this.sfx('ui_tick', { vol: 0.12, pitch: 0.6 }); return; }
    if (k1 === st[0]) { this.setFocus({ kind: 'overview' }, true); return; }
    this.zoomTo(k1, e.clientX, e.clientY);
  }
  clickStage(hit) {
    if (!hit) { if (this.sel) { this.sel = null; this.renderCard(true); } return; }
    if (hit.kind === 'node') {
      const st = this.nodeState(hit.id), nd = this.rig.nodes.get(hit.id);
      // far out: the first click flies into the branch; up close a click expresses
      if (this.kNow < 1.4 && !(this.focus.kind === 'bay' && this.focus.pk === nd.pk)) { this.select({ kind: 'node', id: hit.id }); this.setFocus({ kind: 'bay', pk: nd.pk }, true); this.sfx('ui_click', { vol: 0.6 }); return; }
      this.select({ kind: 'node', id: hit.id }); if (st === 'ready') this.express(hit.id); else this.refuse(hit.id, st);
    } else if (hit.kind === 'hub') { this.sel = null; this.setFocus({ kind: 'bay', pk: hit.pk }, true); this.sfx('ui_click', { vol: 0.6 }); }
    else if (hit.kind === 'socket') { this.select({ kind: 'socket', sk: hit.sk, i: hit.i }); if (this.kNow < 1.4) this.setFocus({ kind: 'bay', pk: 'nucleus' }, true); this.sfx('ui_click', { vol: 0.6 }); }
  }
  select(t, focusCam) {
    this.sel = t; this.hoverShown = null; this.renderCard(true);
    if (t?.kind === 'node' && focusCam) { const nd = this.rig?.nodes.get(t.id); if (nd && (this.focus.kind !== 'bay' || this.focus.pk !== nd.pk)) this.setFocus({ kind: 'bay', pk: nd.pk }, true); }
  }
  // ---------------- camera targets: a focus → a view { cx, cy, k } (rig-local centre, zoom = render px per icon sprite px)
  homeBox() { const L = this.rig.lay.L; return { x0: -L.W0 - 0.6, x1: L.W0 + 0.6, y0: -L.H0 - 0.6, y1: L.H0 + 0.6 }; }
  viewFor(f) {
    const px = artPx(), B = f.kind === 'bay' ? this.rig.bayBox(f.pk) || this.rig.tree : f.kind === 'home' ? this.homeBox() : this.rig.tree;
    const fitIn = (A) => Math.min((A.r - A.l) / px / ((B.x1 - B.x0) * TEX), (A.b - A.t) / px / ((B.y1 - B.y0) * TEX));
    let A = this.area, fit = fitIn(A), k;
    if (f.kind === 'bay') { for (const Z of this.areasZ || []) { const q = fitIn(Z); if (q > fit * 0.999 || A === this.area) { A = Z; fit = q; } } k = fit >= 2 ? Math.min(4, Math.floor(fit)) : fit >= 1.5 ? 1.5 : fit; }
    else k = fit >= 1 ? Math.min(2, Math.floor(fit * 2) / 2) : fit;
    const v = { cx: (B.x0 + B.x1) / 2, cy: (B.y0 + B.y1) / 2, k, A }; this.clampView(v, A); return v;
  }
  clampView(v, A = this.area) { // keep the window over the tree: never pan off into empty wall
    if (!A || !this.rig?.tree) return v; const px = artPx(), T = this.rig.tree, hw = (A.r - A.l) / px / (TEX * v.k) / 2, hh = (A.b - A.t) / px / (TEX * v.k) / 2, pad = 0.6;
    const fit = (c, h, lo, hi) => (hi - lo <= 2 * h ? (lo + hi) / 2 : clamp(c, lo + h, hi - h));
    v.cx = fit(v.cx, hw, T.x0 - pad, T.x1 + pad); v.cy = fit(v.cy, hh, T.y0 - pad, T.y1 + pad); return v;
  }
  setFocus(f, snd, instant) {
    if (!this.rig) return; const same = tkey(f) === tkey(this.focus); this.focus = f;
    const T = this.viewFor(f), c = this.cam, d0 = Math.hypot(T.cx - c.cx, T.cy - c.cy);
    this.view = T; if (!instant) this.fly = { t: 0, T: clamp(0.5 + d0 * 0.035, 0.5, 0.85), from: { ...c }, bump: clamp(d0 * 0.03, 0, 0.28) };
    if (f.kind === 'overview') this.sel = null; if (snd && !same) this.sfx('current_whoosh', { vol: 0.22, pitch: 1.5 });
    this.renderCard(true); this.renderTags();
  }
  // ---------------- genes
  express(id) {
    const nd = this.rig?.nodes.get(id); if (!nd || this.phase !== 'on') return false;
    if (this.nodeState(id) !== 'ready' || !buyNode(nd.pk, id)) { this.refuse(id, this.nodeState(id)); return false; }
    this.rig.express(id); this.sel = { kind: 'node', id }; this.hoverShown = null; this.kick = { id, t: 0 };
    this.sfx('ui_click'); this.sfx('current_whoosh', { vol: 0.45, pitch: 1.6 }); this.m?.face?.set?.('determined', 1); this.exprT = 1.5;
    this.dirty = true; return true;
  }
  refuse(id, st) {
    this.rig?.refuse(id); this.sfx('ui_error', { vol: 0.6 }); this.roKey = null;
    if (st === 'poor') this.short(this.rig?.nodes.get(id)?.n?.cost); else if (st === 'sealed') this.sfx('wall_bonk', { vol: 0.4 });
    this.m?.face?.set?.('sad', 0.8); this.exprT = 1;
  }
  short(cost) { if (cost) for (const k of MATS) if (cost[k] && have(k) < cost[k]) { const p = this.mat[k]?.el; p?.classList.remove('short'); void p?.offsetWidth; p?.classList.add('short'); } }
  cue(name, x) { // rig → sound / camera / model, in sync with its mechanics
    if (name === 'clamp') { this.sfx('gun_magin', { vol: 0.85 }); this.shake = Math.max(this.shake, 0.18); }
    else if (name === 'fill') { this.sfx('bubble', { pitch: 0.8, vol: 0.75 }); this.sfx('splash', { vol: 0.25, pitch: 1.6, delay: 0.1 }); }
    else if (name === 'lit') { this.sfx('ui_upgrade'); this.sfx('sparkle', { vol: 0.5, delay: 0.05 }); this.shake = Math.max(this.shake, 0.38); if (this.m) { this.m.flash = 0.6; this.m.squash?.(0.26); this.m.face?.set?.('joy', 1.3); } this.exprT = 1.5; this.renderCard(true); this.renderTags(); this.renderHead(); }
    else if (name === 'unlock') { this.sfx('ui_tick', { vol: 0.5, pitch: 1.4, delay: 0.25 }); this.sfx('gun_shell_in', { vol: 0.35, delay: 0.28 }); this.renderTags(); }
    else if (name === 'bolt') this.sfx('gun_shell', { vol: 0.3, pitch: 0.8 + Math.random() * 0.4 });
    else if (name === 'hatch') { this.sfx('door', { vol: 0.7 }); this.sfx('alarm', { vol: 0.2 }); this.shake = Math.max(this.shake, 0.4); }
    else if (name === 'hatchDone') { this.sfx('hammer_smash', { vol: 0.5, pitch: 0.8 }); this.shake = Math.max(this.shake, 0.45); S.flags.rigHatch = true; this.rig.pendingHatch = false; this.dirty = true; }
    void x;
  }
  // ---------------- mutation sockets
  loadCart(id, kind, i) {
    const d = MUTATIONS[id], sl = slots(); if (!d || d.type !== kind || i >= sl[kind]) { this.sfx('ui_error'); return; }
    if (S.equipped?.[kind]?.[i] === id) { this.eject(kind, i); return; }
    equip(kind, i, id); this.sfx('mutation', { vol: 0.6 }); this.sfx('gun_shell_in', { vol: 0.4, delay: 0.05 }); this.m?.squash?.(0.2); this.m?.face?.set?.('smug', 1); this.exprT = 1.3; this.shake = Math.max(this.shake, 0.15);
    this.rig?.sync(); this.renderCard(true); this.renderTags();
  }
  cycleCart(kind, i) { // keyboard: ENTER on a socket steps through the owned genes of its kind (and empty)
    const sl = slots(); if (i >= sl[kind]) { this.refuseSock(); return; }
    const owned = Object.keys(MUTATIONS).filter((m) => MUTATIONS[m].type === kind && (S.mutations?.[m]?.lv || 0) > 0); if (!owned.length) { this.refuseSock(); return; }
    const cur = S.equipped?.[kind]?.[i], j = owned.indexOf(cur), nx = owned[j + 1];
    if (nx) this.loadCart(nx, kind, i); else this.eject(kind, i);
  }
  refuseSock() { this.sfx('ui_error', { vol: 0.6 }); }
  eject(kind, i) { if (!S.equipped?.[kind]?.[i]) return; S.equipped[kind][i] = null; bus.emit('equip'); this.sfx('gun_magout', { vol: 0.6 }); this.rig?.sync(); this.renderCard(true); this.renderTags(); }

  // ---------------------------------------------------------------- keyboard (event-driven: input.onKey fires on keydown)
  onKey(code, e) {
    if (!this.phase || this.phase === 'out' || !this.dom || e?.ctrlKey || e?.metaKey || e?.altKey) return;
    if (['Tab', 'Escape', 'Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(code)) e?.preventDefault?.();
    try { this.keys(code); } catch (err) { console.error('[loadout] key', code, err); if (code === 'Tab' || code === 'KeyL' || code === 'Escape') this.close(); }
  }
  keys(code) {
    const hit = (c) => c === code;
    if (hit('Tab') || hit('KeyL')) return this.close();
    if (hit('Escape') || hit('Backspace')) {
      if (this.sel) { this.sel = null; this.renderCard(true); this.sfx('ui_back', { vol: 0.5 }); return; }
      if (this.focus.kind !== 'overview') { this.setFocus({ kind: 'overview' }, true); this.sfx('ui_back', { vol: 0.5 }); return; }
      return this.close();
    }
    if (this.phase !== 'on') return;
    if (hit('KeyF')) { this.setFocus({ kind: 'overview' }, true); return; }
    if (hit('Equal') || hit('NumpadAdd') || hit('Minus') || hit('NumpadSubtract')) { const st = this.stops(), k = this.view.k, inn = hit('Equal') || hit('NumpadAdd'), k1 = inn ? st.find((s) => s > k + 1e-3) : [...st].reverse().find((s) => s < k - 1e-3); if (k1 == null) return; if (k1 === st[0]) this.setFocus({ kind: 'overview' }, true); else this.zoomTo(k1); return; }
    if (hit('KeyQ') || hit('KeyE')) {
      const L = BAYS.map((b) => b.pk).filter((pk) => this.rig.bays.has(pk)), cur = this.focus.kind === 'bay' ? L.indexOf(this.focus.pk) : -1, s = hit('KeyE') ? 1 : -1, pk = L[(cur + s + L.length + (cur < 0 && s < 0 ? 1 : 0)) % L.length];
      const ns = this.rig.bays.get(pk)?.nodes, pickN = ns?.find((x) => this.nodeState(x.id) === 'ready') || ns?.find((x) => !['own', 'sealed'].includes(this.nodeState(x.id))) || ns?.[0];
      this.setFocus({ kind: 'bay', pk }, true); if (pickN) this.select({ kind: 'node', id: pickN.id }); this.sfx('ui_click', { vol: 0.5 }); return;
    }
    const dx = (hit('KeyD') || hit('ArrowRight')) - (hit('KeyA') || hit('ArrowLeft')), dy = (hit('KeyS') || hit('ArrowDown')) - (hit('KeyW') || hit('ArrowUp')), go = hit('Enter') || hit('Space');
    if (dx || dy) { this.navigate(dx, dy); return; }
    if (hit('KeyX') && this.sel?.kind === 'socket') { this.eject(this.sel.sk, this.sel.i); return; }
    if (go) {
      const s = this.sel; if (!s) { this.navigate(0, 0); return; }
      if (s.kind === 'node') { const st = this.nodeState(s.id); if (st === 'ready') this.express(s.id); else this.refuse(s.id, st); }
      else if (s.kind === 'socket') this.cycleCart(s.sk, s.i);
    }
  }
  navigate(dx, dy) { // spatial: nearest module / socket in the pressed screen direction
    const cam = engine.camera, W = innerWidth, H = innerHeight, list = [], P = (v) => { v.project(cam); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z: v.z }; };
    for (const nd of this.rig.nodes.values()) list.push({ t: { kind: 'node', id: nd.id }, p: P(this.rig.nodeCentre(nd.id, V3())) });
    for (const k of this.rig.socks) list.push({ t: { kind: 'socket', sk: k.kind, i: k.i }, p: P(this.rig.socketCentre(k.kind, k.i, V3())) });
    const curK = this.sel ? tkey(this.sel) : null, cur = list.find((x) => tkey(x.t) === curK);
    const A = this.area || { l: 0, r: W, t: 0, b: H }, o = cur ? cur.p : { x: (A.l + A.r) / 2, y: (A.t + A.b) / 2 };
    let best = null, bs = Infinity;
    for (const x of list) {
      if (x === cur || x.p.z > 1) continue; const vx = x.p.x - o.x, vy = x.p.y - o.y, d = Math.hypot(vx, vy) || 1e-3;
      let s; if (!dx && !dy) s = d; else { const along = vx * dx + vy * dy; if (along <= 4) continue; s = along + Math.abs(vx * dy - vy * dx) * 2.2; }
      if (s < bs) { bs = s; best = x; }
    }
    if (!best) { this.sfx('ui_tick', { vol: 0.2, pitch: 0.6 }); return; }
    this.sfx('ui_tick', { vol: 0.4 }); this.select(best.t);
    if (best.t.kind === 'node') {
      const nd = this.rig.nodes.get(best.t.id);
      if (this.kNow < 1.4) this.setFocus({ kind: 'bay', pk: nd.pk }, true); else this.ensureVisible(nd.p.x, nd.p.y);
      const st = this.nodeState(nd.id); if (st !== 'sealed') this.rig.sendPackets(nd.path, { col: st === 'own' ? nd.bay.col : st === 'ready' ? '#f2c24a' : '#9aa4a7', n: 3, speed: 7, tag: 'hover' });
    } else if (this.kNow < 1.4) this.setFocus({ kind: 'bay', pk: 'nucleus' }, true);
    else { const p = this.rig.socketLocal(best.t.sk, best.t.i, V3()); if (p) this.ensureVisible(p.x, p.y); }
  }
  ensureVisible(x, y) { // keyboard walk at zoom: pan just enough to keep the selection inside the framed area
    const v = this.view, A = v.A || this.area, px = artPx(), upp = 1 / (px * TEX * v.k), hw = ((A.r - A.l) * upp) / 2 - 0.7, hh = ((A.b - A.t) * upp) / 2 - 0.7;
    const cx = v.cx, cy = v.cy; if (x < cx - hw) v.cx = x + hw; if (x > cx + hw) v.cx = x - hw; if (y < cy - hh) v.cy = y + hh; if (y > cy + hh) v.cy = y - hh;
    if (v.cx !== cx || v.cy !== cy) { this.clampView(v, A); this.fly = { t: 0, T: 0.4, from: { ...this.cam }, bump: 0 }; this.focus = { kind: 'free' }; this.renderTags(); }
  }

  // ---------------------------------------------------------------- per frame
  tick(raw) {
    if (!this.phase) return; const dt = Math.min(raw || 1 / 60, 1 / 20), now = performance.now(), wdt = clamp((now - (this.wall || now)) / 1000, 0, 0.25); this.wall = now;
    this.t += dt; this.pt += Math.max(dt, wdt); const g = this.g;
    if (!g || g !== this.ui.game || !this.P || this.P !== g.player) { this.finish(); return; }
    // timeline (wall clock, so slow frames never stall it): dolly → feed switch → the rig assembles; the reverse on close
    if (this.phase === 'in') {
      this.applyLab(clamp(this.pt / SWAP_IN)); if (this.pt >= SWAP_IN - 0.07 && !this.blinked) { this.blinked = true; this.blink(); }
      if (this.pt >= SWAP_IN && !this.swapped) this.hideWorld();
      this.A = clamp((this.pt - SWAP_IN) / (IN_T - SWAP_IN));
      if (this.pt >= IN_T) { this.phase = 'on'; this.A = 1; this.blinked = false; this.dom.classList.add('ready'); if (this.rig.pendingHatch) this.hatchT = 0.3; }
    } else if (this.phase === 'out') {
      this.A = Math.min(this.A0, 1 - clamp(this.pt / SWAP_OUT)); if (this.pt >= SWAP_OUT - 0.07 && !this.blinked) { this.blinked = true; this.blink(); }
      if (this.pt >= SWAP_OUT) { if (this.swapped) this.showWorld(); this.applyLab(Math.min(this.labK, 1 - clamp((this.pt - SWAP_OUT) / 0.3))); }
    }
    if (this.phase === 'on' && this.hatchT > 0 && (this.hatchT -= dt) <= 0 && this.rig.openHatch()) this.setFocus({ kind: 'overview' });
    if (this.dirty) { this.dirty = false; this.rig?.sync(); this.renderHead(); this.renderTags(); if (this.phase !== 'out') this.renderCard(true); }
    this.matTick(dt); this.hoverTick(dt); this.camTick(dt); this.poseTick(dt);
    if (this.rig) this.rig.update(dt, { t: this.t, A: this.A, hover: this.hover, sel: this.sel, k: this.kNow });
    if (this.phase === 'out') { let err = 0; for (const k of ['cx', 'cy', 'ld', 'po']) err = Math.max(err, Math.abs(this.cam[k] - this.cam0[k])); if ((this.pt > SWAP_OUT + 0.3 && err < 0.004) || this.pt >= OUT_T) this.finish(); }
  }
  blink() { const s = this.shut; if (!s) return; s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); this.sfx('ui_tick', { vol: 0.5, pitch: 0.5 }); }
  hoverTick(dt) {
    if (this.phase !== 'on' || !this.rig) { if (this.hover) { this.hover = null; this.setCursor(null); } return; }
    let h = this.forceHover || null;
    if (!h && this.overStage && !this.press && this.mx != null) h = this.rig.pick(this.ndc(this.mx, this.my), engine.camera);
    if (tkey(h) !== tkey(this.hover)) {
      this.hover = h; if (!this.press) this.setCursor(h ? 'hot' : null);
      if (h) { this.hoverShown = h; this.hoverClearT = 0; if (this.t - this.lastSfx > 0.05) { this.lastSfx = this.t; this.sfx('ui_hover', { vol: h.kind === 'node' ? 0.3 : 0.2, pitch: h.kind === 'node' ? 1 : 1.2 }); } }
      if (h?.kind === 'node') { const nd = this.rig.nodes.get(h.id), st = this.nodeState(h.id); if (st !== 'sealed') this.rig.sendPackets(nd.path, { col: st === 'own' ? nd.bay.col : st === 'ready' ? '#f2c24a' : st === 'poor' ? '#e46a54' : '#9aa4a7', n: 3, speed: 7, tag: 'hover' }); if (st === 'ready') { this.m?.face?.set?.('smug', 0.8); this.exprT = 1; } }
      else this.rig.clearPackets('hover');
    }
    if (!h && this.hoverShown) { this.hoverClearT += dt; if (this.hoverClearT > 0.18) this.hoverShown = null; }
    this.renderCard();
  }
  matTick(dt) { // counters roll toward their value
    for (const k of MATS) {
      const L = this.mat?.[k]; if (!L) continue; const v = Math.min(99999, have(k)); if (L.shown === v) continue; const d = v - L.shown, step = Math.max(1, Math.ceil(Math.abs(d) * Math.min(1, dt * 9))); L.shown += Math.sign(d) * Math.min(Math.abs(d), step);
      const s = nice(L.shown); if (L.b.textContent !== s) { L.b.textContent = s; if (d < 0 && Math.floor(this.t * 30) % 3 === 0) this.sfx('ui_tick', { vol: 0.12, pitch: 1.8 }); }
    }
  }
  // camera: always frontal (no keystone, no crawl); rests on whole-pixel scales of the icon plane, flies between focuses
  distFor(k) { const U = this.rig?.U || 1, Hr = innerHeight / artPx(), th = Math.tan((engine.camera.fov * Math.PI) / 360); return (U * Hr) / (2 * th * TEX * k); }
  camTick(dt) {
    const c = this.cam, out = this.phase === 'out', P = this.P, U = this.rig?.U || 1, W = innerWidth, H = innerHeight, px = artPx();
    let T;
    if (out && this.pt >= SWAP_OUT * 0.5) T = this.cam0;
    else T = { cx: this.view.cx, cy: this.view.cy, ld: Math.log(this.distFor(this.view.k)), po: 0 };
    if (this.fly && !out) { // scripted flight: ease along, pulling back a little mid-way on long hops
      const f = this.fly; f.t += dt; const u = clamp(f.t / f.T), e = ease.inOut(u);
      for (const k of ['cx', 'cy', 'ld', 'po']) { c[k] = lerp(f.from[k], T[k], e); this.vel[k] = 0; } c.ld += Math.sin(Math.PI * u) * f.bump;
      if (u >= 1) this.fly = null;
    } else { const ST = out ? 0.2 : this.press?.moved ? 0.05 : 0.16; for (const k of ['cx', 'cy', 'ld', 'po']) c[k] = smoothDamp(c[k], T[k], this.vel, k, ST, dt); }
    const d = Math.exp(c.ld), th = Math.tan((engine.camera.fov * Math.PI) / 360), kNow = (U * (H / px)) / (2 * th * TEX * d); this.kNow = kNow;
    // frame the focus point at the centre of the free area (a lens shift: move the camera, not its aim)
    const A = this.view.A || this.area, labK = this.phase === 'in' ? clamp((this.pt - SWAP_IN * 0.5) / (FLY_IN * 0.6)) : out ? 1 - clamp(this.pt / SWAP_OUT) : 1;
    const ox = A ? (((A.l + A.r) / 2 - W / 2) / px / (TEX * kNow)) * labK : 0, oy = A ? (-((A.t + A.b) / 2 - H / 2) / px / (TEX * kNow)) * labK : 0;
    let x = c.cx - ox, y = c.cy - oy;
    // at rest on a whole-pixel zoom: snap onto the render-pixel grid so every icon texel lands on one pixel
    const rest = !this.fly && !this.press?.moved && Math.abs(this.vel.cx || 0) + Math.abs(this.vel.cy || 0) + Math.abs(this.vel.ld || 0) < 0.02 && this.phase === 'on';
    if (rest && Math.abs(kNow - Math.round(kNow)) < 0.01) { const g = 1 / (TEX * Math.round(kNow)); x = Math.round(x / g) * g; y = Math.round(y / g) * g; }
    const zf = Z_FACE * U, cam = { x: P.x + x * U, y: P.y + y * U, z: zf + d };
    // mechanical shake (own noise: the engine's trauma runs on game time, which is frozen) + a nudge toward the gene being expressed
    this.shake = Math.max(0, this.shake - dt * 2.4); const s2 = this.shake * this.shake * 0.035 * (d / 12), tt = this.t * 31;
    const sx = (Math.sin(tt * 1.3) + Math.sin(tt * 2.9)) * s2, sy = (Math.sin(tt * 1.7 + 2) + Math.sin(tt * 3.3)) * s2;
    if (this.kick) { this.kick.t += dt; const k = this.kick.t < 0.12 ? this.kick.t / 0.12 : Math.max(0, 1 - (this.kick.t - 0.12) / 0.55), nc = this.rig?.nodeCentre(this.kick.id, _v); if (nc) { cam.x += (nc.x - cam.x) * 0.035 * k; cam.y += (nc.y - cam.y) * 0.035 * k; cam.z -= d * 0.03 * k; } if (this.kick.t > 0.7) this.kick = null; }
    engine.rig.override = { x: cam.x + sx, y: cam.y + sy + c.po, z: cam.z, lx: cam.x + sx * 0.5, ly: cam.y + sy * 0.5, lz: zf, focus: _w.set(cam.x, cam.y, zf).clone() };
  }
  poseTick(dt) { // the specimen watches whatever you point at
    const m = this.m; if (!m) return; const P = this.P, out = this.phase === 'out', R = P.R || 0.55;
    let ax = 0.3, ay = -0.1; const h = this.hover || this.sel;
    if (!out && h && this.rig) { const p = h.kind === 'node' ? this.rig.nodeCentre(h.id, _w) : h.kind === 'hub' ? this.rig.hubCentre(h.pk, _w) : h.kind === 'socket' ? this.rig.socketCentre(h.sk, h.i, _w) : null; if (p) { ax = clamp((p.x - P.x) / (R * 6), -1, 1); ay = clamp((p.y - P.y) / (R * 6), -1, 1); } }
    try { m.aim?.(0.99, 0.1); } catch {}
    if ((this.exprT -= dt) <= 0 && !out) { this.exprT = 99; m.face?.set?.('neutral'); }
    if ((this.puffT -= dt) <= 0) { this.puffT = 2.6 + Math.random() * 1.4; m.squash?.(0.06, Math.PI / 2); }
    try { m.update(dt, { vx: 0, vy: 0, aimX: ax, aimY: ay }); } catch (e) { if (!this.warned) { this.warned = true; console.warn('[loadout] model.update', e); } }
  }
  late() {
    if (!this.phase || !this.dom || !this.rig || !this.tagEls) return; const cam = engine.camera; cam.updateMatrixWorld(); this.rig.root.updateMatrixWorld(true);
    const W = innerWidth, H = innerHeight, on = this.A > 0.9 && this.phase !== 'out', k = this.kNow || 1, near = k >= 1.4;
    const proj = (v) => { if (!v) return null; v.project(cam); return v.z < 1 ? { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H } : null; };
    const px = artPx(), snap = (n) => Math.round(n / px) * px, hv = this.hover, sl = this.sel, hovPk = hv?.kind === 'node' ? this.rig.nodes.get(hv.id)?.pk : hv?.kind === 'hub' ? hv.pk : null;
    this.dom.classList.toggle('near', near);
    const top = this.area?.t ?? 0, cr = this.card, cx0 = cr.offsetLeft - 8, cy0 = cr.offsetTop - 8, under = (q) => q.y < top || (q.x > cx0 && q.y > cy0); // never under the header or the card
    for (const t of this.tagEls) {
      let p = null, show = on;
      if (show) {
        if (t.kind === 'hub') { show = near || hovPk === t.pk || (this.focus.kind === 'bay' && this.focus.pk === t.pk); if (show) p = proj(this.rig.hubTag(t.pk, _v)); }
        else if (t.kind === 'cost') { const mine = (hv?.kind === 'node' && hv.id === t.id) || (sl?.kind === 'node' && sl.id === t.id); show = !!t.html && (near || mine); if (show) p = proj(this.rig.nodeTag(t.id, _v)); }
        else if (t.kind === 'sock') { show = near; if (show) p = proj(this.rig.socketTag(t.sk, t.i, _v)); }
      }
      const vis = !!(show && p && p.x > -80 && p.x < W + 80 && p.y < H + 20 && !under(p));
      if (vis !== t.vis) { t.vis = vis; t.e.style.visibility = vis ? 'visible' : 'hidden'; }
      if (vis) { const x = snap(p.x), y = snap(p.y); if (x !== t.x || y !== t.y) { t.x = x; t.y = y; t.e.style.transform = `translate(${x}px,${y}px)`; } }
    }
  }
}
if (typeof window !== 'undefined') window.__LoadoutScreen = LoadoutScreen;
