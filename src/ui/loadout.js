// LOADOUT = the GENOME. The skill tree is the whole screen (no tabs, the one gun is upgraded here). Press L / Tab (or click
// yourself out of combat, or LOADOUT in the pause menu): time stops, the camera dollies onto PHAGOO, the feed switches to the lab
// and the gene lattice (src/ui/genome.js) powers up around the cell. Click a gene: the reader gantry drives over, the camera
// closes in, and its CRT plays PHAGOO using that gene (src/ui/genomeDemo.js). Click it again, pull the lever, or press ENTER to
// express it. Q / E step branches, arrows walk the lattice, wheel zooms, drag pans, F shows the whole lattice, Esc backs out.
// DOM is minimal and floating (Alagard, ink-outlined, no boxes): BACK, the stores, a hover label. Owner: SKILLTREE.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import * as IC from './icons3d.js';
import { S, bus, slots, stats, buyNode, equip } from '../game/state.js';
import { PARTS, MUTATIONS, SKILL_INFO } from '../game/data.js';
import { clamp, lerp, ease } from '../core/math.js';
import audio from '../audio/audio.js';
import { GeneRig, BAYS, SOCK_KEYS, hatchShut, TEX, Z_FACE, READ_K, partName, findNode } from './genome.js';
import { DemoBay } from './genomeDemo.js';
import './loadout.css';

// ================================================================ data
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
// gene effect → [label, stats()/slots() key, format]; unknown keys fall back to the gene's own description
const FX = {
  hp: ['MASKS', 'maxMasks', 'int'], mask: ['MASKS', 'maxMasks', 'int'], armor: ['HEAVY GUARD', 'armor', 'pct0'], regen: ['MASK REGROW', 'regenEvery', 'every'],
  dmg: ['PUNCH', 'dmg', 'pct'], reach: ['REACH', 'reach', 'pct'], fist: ['FIST', 'fist', 'pct'], charge: ['CHARGE', 'charge', 'pct'],
  shield: ['SHIELD', 'shieldMax', 'int'], shieldRegen: ['SHIELD REGEN', 'shieldRegen', 'ps'], digest: ['DIGEST', 'digest', 'pct'], eatHeal: ['VESSEL FILL', 'eatHeal', 'pct'], stomach: ['MEALS', 'stomach', 'int'], exp: ['EXP', 'exp', 'pct'],
  speed: ['SWIM', 'speed', 'pct'], spin: ['SPIN', 'spin', 'pct'], dash: ['SPIN RANGE', 'dash', 'pct'], engulf: ['ENGULF', 'engulf', 'pct'], cdr: ['COOLDOWNS', 'cdr', 'neg'], aslot: ['ACTIVE SOCKETS', 'active', 'int'], pslot: ['PASSIVE SOCKETS', 'passive', 'int'],
  gunDmg: ['ROUND DMG', 'gunDmg', 'addpct'], gunMag: ['MAG', 'gunMag', 'mag'], gunRate: ['FIRE RATE', 'gunRate', 'addpct'], gunReload: ['RELOAD', 'gunReload', 'neg'],
};
const STATE_WORD = { own: 'EXPRESSED', ready: 'READY', poor: 'SHORT', lock: 'LOCKED', sealed: 'SEALED' };
const IN_T = 1.3, OUT_T = 1.3, SWAP_IN = 0.3, SWAP_OUT = 0.45, FLY_IN = 1.05;
let lastFocus = null; // the lattice reopens where you left it

// ================================================================ tiny utils
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const have = (k) => Math.floor(k === 'glucose' ? S.glucose || 0 : S.mats?.[k] || 0);
const nice = (n) => { n = Math.floor(n || 0); return n >= 100000 ? Math.round(n / 1000) + 'K' : String(n); };
const tkey = (x) => (x ? `${x.kind}:${x.id || x.pk || ''}:${x.sk || ''}:${x.i ?? ''}` : '');
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const artPx = () => (innerHeight >= 1400 ? 4 : innerHeight >= 900 ? 3 : 2); // theme.css --px tiers
function smoothDamp(c, t, vel, k, T, dt) { // critically damped (Unity SmoothDamp)
  const w = 2 / Math.max(1e-4, T), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = c - t, tmp = ((vel[k] || 0) + w * ch) * dt;
  vel[k] = ((vel[k] || 0) - w * tmp) * e; let o = t + (ch + tmp) * e; if (t - c > 0 === o > t) { o = t; vel[k] = (o - t) / Math.max(dt, 1e-5); } return o;
}
const fmt = (k, v) => { v = +v || 0; switch (k) { case 'int': return String(Math.round(v)); case 'pct': case 'pct0': return `${Math.round(v * 100)}%`; case 'addpct': return `+${Math.round(v * 100)}%`; case 'mag': return String(14 + Math.round(v)); case 'neg': return v ? `-${Math.round(v * 100)}%` : '0%'; case 'every': return v > 0 ? `${Math.round(v)}S` : 'OFF'; case 'ps': return `${Math.round(v)}/S`; default: return String(Math.round(v * 10) / 10); } };
const _url = new Map();
function iconURL(name) { if (!name) return null; if (_url.has(name)) return _url.get(name); let u = null; try { if (IC.ICONS?.[name]) { const c = IC.getIconSprite?.(name, 0); if (c?.width) u = c.toDataURL(); } } catch {} _url.set(name, u); return u; }
const icon = (name, cls = '') => { const u = iconURL(name); return u ? `<img class="lo-ic ${cls}" src="${u}" alt="">` : ''; };
const nodeOf = (id) => findNode(id);

// ================================================================ the screen
const _v = V3(), _w = V3(), _ndc = new THREE.Vector2();
const fwdMove = (e) => dispatchEvent(new MouseEvent('mousemove', { clientX: e.clientX, clientY: e.clientY }));
// the lab feed: bright, neutral; the glass is unlit, the machinery toon-lit
const LAB = { hemiSky: new THREE.Color(0xffffff), hemiGnd: new THREE.Color(0xb3bcb9), key: new THREE.Color(0xfff6ea), fill: new THREE.Color(0xf4f6f2), bg: new THREE.Color(0xd9ddd6), ink: new THREE.Color(0.1, 0.12, 0.13) };
export class LoadoutScreen {
  constructor(ui) {
    this.ui = ui; this.phase = null; this.t = 0; this.rig = null; this.demo = null; this.cam = {}; this.vel = {}; this.view = { cx: 0, cy: 0, k: 1 }; this.focus = { kind: 'overview' }; this.insp = null;
    this.debug = { // screenshot / test helpers (window.__loadout.debug)
      rich: () => { S.glucose = 9999; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 99; bus.emit('stats'); return 'ok'; },
      poor: () => { S.glucose = 30; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 0; bus.emit('stats'); return 'ok'; },
      ch2: (on = true) => { S.flags.ch2 = !!on; if (!on) delete S.flags.rigHatch; if (this.rig?.built) { this.rig.pendingHatch = !!on && !S.flags.rigHatch; if (this.rig.pendingHatch && this.phase === 'on') this.hatchT = 0.3; if (!on) this.rig.sync(true); } bus.emit('stats'); return 'ok'; },
      muts: () => { for (const id of Object.keys(MUTATIONS)) S.mutations[id] = { lv: 1 + (id.length % 3), xp: 0 }; bus.emit('mutation'); return 'ok'; },
      nodes: (ids) => { for (const id of ids) S.nodes[id] = true; bus.emit('node'); bus.emit('stats'); return 'ok'; },
      state: () => ({ phase: this.phase, focus: this.focus, insp: this.insp, hover: this.hover, A: this.A, k: this.view.k, kNow: this.kNow, demo: this.demo?.verb, hatch: this.rig?.hatchState, area: this.area }),
      hover: (t) => { this.forceHover = t ? (typeof t === 'string' ? { kind: 'node', id: t } : t) : null; return 'ok'; },
      focus: (f) => { this.setFocus(f, true); return 'ok'; },
      inspect: (id) => { this.inspect(typeof id === 'string' ? { kind: 'node', id } : id); return 'ok'; },
      express: (id) => this.express(id || this.insp?.id),
      lever: () => { this.lever(); return 'ok'; },
      zoom: (k) => { this.zoomTo(k); return 'ok'; },
      demo: (v) => { if (this.demo) { this.demo.verb = v; this.demo.restart(); } return this.demo?.verb; },
      t: (s) => { this.demo && (this.demo.t = s); return 'ok'; },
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
    this.hover = null; this.press = null; this.forceHover = null; this.fly = null; this.insp = null; this.tipKey = '';
    try { this.rig ||= new GeneRig(); this.rig.cue = (n, x) => this.cue(n, x); this.rig.pendingHatch = !hatchShut() && !S.flags?.rigHatch; this.rig.attach(engine.scene, P, this.m); this.rig.inspect(null); this.rig.rd.x = this.rig.park.x; this.rig.rd.y = this.rig.park.y; }
    catch (e) { console.error('[loadout] rig failed', e); this.rig?.detach?.(); return false; }
    try { this.demo ||= new DemoBay(); this.rig.setScreen(this.demo.texture); this.demo.play(null); } catch (e) { console.warn('[loadout] demo bay', e); this.demo = null; }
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
    const R = engine.rig, cp = engine.camera.position, U = this.rig.U || 1, zf = Z_FACE * U;
    this.cam = { cx: (cp.x - P.x) / U, cy: (R.y - P.y) / U, ld: Math.log(Math.max(1, cp.z - P.z - zf)), po: cp.y - R.y }; this.cam0 = { ...this.cam }; this.vel = {};
    this.pixelate(); this.measure();
    // reopen where you left it (a branch, never mid-inspect); first time: the gun
    const f0 = opts.focus || (lastFocus?.kind === 'bay' && this.rig.bays.has(lastFocus.pk) ? lastFocus : this.rig.bays.has('gun') ? { kind: 'bay', pk: 'gun' } : { kind: 'overview' });
    this.focus = f0; const T = this.viewFor(this.focus); this.view = { ...T };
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
    if (!this.phase || this.phase === 'out') return; this.A0 = this.A; this.phase = 'out'; this.pt = 0; this.blinked = false; this.hover = null; this.endPress(); this.fly = null;
    if (this.focus.kind === 'bay') lastFocus = { ...this.focus }; else if (this.insp?.kind === 'node') { const pk = this.rig.nodes.get(this.insp.id)?.pk; if (pk) lastFocus = { kind: 'bay', pk }; }
    this.insp = null; this.rig?.inspect(null);
    this.dom.classList.remove('in', 'ready'); this.dom.classList.add('out'); this.setCursor(null); this.sfx('ui_close'); this.sfx('gun_bolt', { vol: 0.35, pitch: 0.8, delay: 0.12 });
    this.m?.face?.set?.('happy', 0.6);
  }
  finish() {
    if (!this.phase) return; const g = this.g, p = this.prev || {}; this.phase = null;
    this.off?.(); this.offLate?.(); this.offKey?.(); this.offKey = null; this.unsub?.forEach((f) => f()); this.unsub = null; removeEventListener('resize', this.onResize); this.endPress();
    this.showWorld(); this.applyLab(0); this.rig?.detach();
    engine.rig.override = p.override || null; engine.timeScale = p.timeScale ?? 1; this.unpixelate();
    if (g) { g.paused = false; g.loadoutOpen = false; g.hud?.show?.(true); } try { audio.setLowpass?.(0); } catch {}
    this.setCursor(null); const dom = this.dom; this.dom = null; dom?.remove();
    bus.emit('loadout:close');
  }
  // the lattice renders on the UI art-pixel grid (theme.css --px): 360 rows at 720p and 1080p, so 3D pixels match the DOM's
  pixelate() { const px = artPx(); try { engine.renderer.setPixelRatio(1 / px); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } catch {} this.rig?.pfxScale?.(innerHeight / px, engine.camera.fov); }
  unpixelate() { try { engine.resize(); } catch { try { const pr = engine.pixRatio(); engine.renderer.setPixelRatio(pr); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } catch {} } }
  hideWorld() {
    if (this.hidden) return; const keep = new Set([this.rig?.root, this.P?.obj, engine.hemi, engine.key, engine.key?.target, engine.rim, engine.fill, this.m?.cape?.mesh].filter(Boolean));
    this.hidden = []; for (const o of engine.scene.children) if (!keep.has(o) && o.visible) { o.visible = false; this.hidden.push(o); }
    const sc = engine.scene; if (sc.fog) sc.fog.density = 0; if (sc.background?.isColor) sc.background.copy(LAB.bg); this.swapped = true;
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
    if (engine.hemi && p.hemi) { engine.hemi.color.copy(p.hemi.s).lerp(LAB.hemiSky, k); engine.hemi.groundColor.copy(p.hemi.g).lerp(LAB.hemiGnd, k); engine.hemi.intensity = lerp(p.hemi.i, 1.7, k); }
    if (engine.key && p.key) { engine.key.color.copy(p.key.c).lerp(LAB.key, k); engine.key.intensity = lerp(p.key.i, 2.1, k); }
    if (engine.rim && p.rim) engine.rim.intensity = lerp(p.rim.i, 0, k);
    if (engine.fill && p.fill) { engine.fill.color.copy(p.fill.c).lerp(LAB.fill, k); engine.fill.intensity = lerp(p.fill.i, 3, k); }
    if (p.envI != null) engine.scene.environmentIntensity = lerp(p.envI, 0.15, k);
    if (engine.vignette && p.vig) { engine.vignette.offset = lerp(p.vig.o, 0.5, k); engine.vignette.darkness = lerp(p.vig.d, 0, k); }
    if (engine.bloom && p.bloom != null) engine.bloom.intensity = lerp(p.bloom, 0, k); // lamps read as lit enamel, no glow halos
  }

  // ---------------------------------------------------------------- DOM: BACK, the stores, a hover label, the feed blink
  buildDom() {
    const el = (this.dom = document.createElement('div')); el.className = 'loadout';
    el.innerHTML = `
      <div class="lo-stage"></div>
      <div class="lo-tip"></div>
      <button class="lo-back" data-act="close"><i></i><span>BACK</span></button>
      <div class="lo-res">${MATS.map((k) => `<div class="lo-mat" data-res="${k}">${icon(k)}<b>${nice(have(k))}</b></div>`).join('')}</div>
      <div class="lo-shut"></div>`;
    (this.ui.root || document.getElementById('ui')).appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, { stage: q('.lo-stage'), tip: q('.lo-tip'), back: q('.lo-back'), res: q('.lo-res'), shut: q('.lo-shut') });
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('pointerover', (e) => { const t = e.target.closest?.('[data-act]'); if (t && t !== this.hovEl) { this.hovEl = t; this.sfx('ui_hover', { vol: 0.25 }); } });
    el.addEventListener('pointerout', (e) => { const t = e.target.closest?.('[data-act]'); if (t && !t.contains(e.relatedTarget) && this.hovEl === t) this.hovEl = null; });
    el.addEventListener('pointermove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.overStage = e.target === this.stage; });
    this.stage.addEventListener('pointerdown', (e) => this.onDown(e));
    this.stage.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); this.onWheel(e); }, { passive: false });
    this.stage.addEventListener('dblclick', () => { if (this.phase === 'on') this.setFocus({ kind: 'overview' }, true); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.mat = {}; for (const k of MATS) { const e = q(`.lo-mat[data-res="${k}"]`); this.mat[k] = { el: e, b: e.querySelector('b'), v: have(k), shown: have(k) }; }
  }
  renderAll() { this.renderRes(); this.renderReadout(); this.tipKey = ''; }
  measure() { // the camera frames into the whole screen under the BACK / stores line
    if (!this.dom) return; const W = innerWidth, H = innerHeight, px = artPx(), top = (this.res?.offsetTop || 0) + (this.res?.offsetHeight || px * 24);
    this.area = { l: px * 6, r: W - px * 6, t: top + px * 2, b: H - px * 6 };
  }
  renderRes() { for (const k of MATS) { const L = this.mat?.[k]; if (!L) continue; const v = have(k); if (v !== L.v) { L.el.classList.remove('up', 'down'); void L.el.offsetWidth; L.el.classList.add(v > L.v ? 'up' : 'down'); } L.v = v; } }
  nodeState(id) { const nd = this.rig?.nodes?.get(id); return nd ? this.rig.nodeState(nd) : 'lock'; }
  // the reader's LCD: what the inspected gene does, what it costs, what stands in the way
  renderReadout() {
    const r = this.rig; if (!r) return; const t = this.insp; let info = null;
    if (t?.kind === 'node') {
      const nd = r.nodes.get(t.id), n = nd?.n; if (n) {
        const st = r.nodeState(nd); let body = n.desc || '', sub = '';
        if (st === 'lock') { const miss = (n.req || []).filter((q) => !S.nodes?.[q]).map((q) => nodeOf(q)?.n?.name || q); const sk = n.reqSkill && !S.skills?.[n.reqSkill] ? SKILL_INFO[n.reqSkill]?.name || n.reqSkill : null; sub = 'NEEDS ' + [...miss, ...(sk ? [sk] : [])].join(' + ').toUpperCase(); body = `${body}\n${sub}`; sub = ''; }
        if (st === 'sealed') body = 'Bolted shut. Clear CHAPTER I (the Gum Breach) to unseal it.';
        const fx = this.fxLine(n); if (fx && st !== 'sealed' && st !== 'lock') body = `${body}\n${fx}`;
        const cost = st === 'own' || st === 'sealed' ? [] : MATS.filter((k) => n.cost?.[k]).map((k) => ({ k, n: nice(n.cost[k]), ok: have(k) >= n.cost[k] }));
        info = { title: n.name, body, cost, state: STATE_WORD[st], tone: st, sub: st === 'own' ? partName(nd.pk) : '' };
      }
    } else if (t?.kind === 'socket') {
      const sl = slots(), lock = t.i >= (sl[t.sk] || 0), id = S.equipped?.[t.sk]?.[t.i], d = MUTATIONS[id], lv = S.mutations?.[id]?.lv || 1;
      const owned = Object.keys(MUTATIONS).filter((m) => MUTATIONS[m].type === t.sk && (S.mutations?.[m]?.lv || 0) > 0);
      const opener = PARTS.nucleus?.nodes.find((n) => n.fx?.[t.sk === 'active' ? 'aslot' : 'pslot'] && !S.nodes?.[n.id]);
      info = lock ? { title: 'SEALED SOCKET', body: opener ? `Bolted shut. Express ${opener.name} in the NUCLEUS to open it.` : 'Bolted shut. Defeat a boss to open it.', state: `${t.sk.toUpperCase()} ${SOCK_KEYS[t.sk][t.i]}`, tone: 'lock', sub: '' }
        : d ? { title: d.name, body: d.lv?.[lv - 1] ? `${d.desc} (${d.lv[lv - 1]})` : d.desc, state: `LV ${'I'.repeat(lv)}`, tone: 'own', sub: [t.sk === 'active' ? `KEY ${SOCK_KEYS.active[t.i]}` : '', owned.length > 1 ? 'LEVER: SWAP' : '', 'X: EJECT'].filter(Boolean).join('   ') }
          : { title: 'EMPTY SOCKET', body: owned.length ? `${owned.length} stolen gene${owned.length > 1 ? 's' : ''} ready. Pull the lever to plug one in.` : 'No stolen genes of this kind yet. Eat germs to steal them.', state: `${t.sk.toUpperCase()} ${SOCK_KEYS[t.sk][t.i]}`, tone: owned.length ? 'ready' : 'lock', sub: '' };
    }
    const key = JSON.stringify(info); if (key !== this.roKey) { this.roKey = key; r.drawReadout(info); }
    r.leverReady = !!(t && ((t.kind === 'node' && r.nodeState(r.nodes.get(t.id)) === 'ready' && !r.nodes.get(t.id)?.seq) || (t.kind === 'socket' && info?.tone !== 'lock')));
  }
  fxLine(n) { // the one stat line that changes, before > after
    let a = {}, b = {}; const k = Object.keys(n.fx || {}).find((q) => FX[q]); if (!k) return '';
    try { const was = S.nodes[n.id]; S.nodes[n.id] = false; a = { ...stats(), ...slots() }; S.nodes[n.id] = true; b = { ...stats(), ...slots() }; if (was === undefined) delete S.nodes[n.id]; else S.nodes[n.id] = was; } catch { return ''; }
    const f = FX[k]; if (a[f[1]] === undefined) return ''; const A = fmt(f[2], a[f[1]]), B = fmt(f[2], b[f[1]]); return A === B ? '' : `${f[0]} ${A} > ${B}`;
  }
  // the floating hover label over a gene / hub (Alagard, ink-outlined, no box)
  renderTip() {
    const h = this.hover, k = tkey(h) + '|' + (this.insp ? tkey(this.insp) : '');
    if (k === this.tipKey) return; this.tipKey = k; let html = '';
    if (h?.kind === 'node' && !(this.insp?.kind === 'node' && this.insp.id === h.id)) {
      const nd = this.rig.nodes.get(h.id), n = nd?.n, st = this.nodeState(h.id);
      if (n) html = `<b>${esc(n.name)}</b>${st === 'own' ? '<em class="own">EXPRESSED</em>' : st === 'sealed' ? '<em class="bad">SEALED</em>' : `<span>${MATS.filter((q) => n.cost?.[q]).map((q) => `<i class="${have(q) >= n.cost[q] ? '' : 'short'}">${icon(q)}${nice(n.cost[q])}</i>`).join('')}</span>${st === 'lock' ? '<em class="lock">LOCKED</em>' : ''}`}`;
    } else if (h?.kind === 'hub') { const r = this.rig.bays.get(h.pk); if (r) html = `<b>${partName(h.pk)}</b><em class="${r.sealed ? 'bad' : r.ready ? 'rdy' : ''}">${r.sealed ? 'SEALED' : `${r.own}/${r.n}`}</em>`; }
    else if (h?.kind === 'socket' && !(this.insp?.kind === 'socket' && this.insp.sk === h.sk && this.insp.i === h.i)) { const id = S.equipped?.[h.sk]?.[h.i], d = MUTATIONS[id], lock = h.i >= (slots()[h.sk] || 0); html = `<b>${lock ? 'LOCKED' : d ? esc(d.name) : 'EMPTY'}</b><em>${h.sk.toUpperCase()} ${SOCK_KEYS[h.sk][h.i]}</em>`; }
    else if (h?.kind === 'lever' && this.insp) html = `<b>${this.insp.kind === 'socket' ? 'NEXT GENE' : 'EXPRESS'}</b>`;
    this.tip.innerHTML = html; this.tip.classList.toggle('on', !!html); this.tipFor = h;
  }

  // ---------------------------------------------------------------- interaction: DOM
  onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !this.dom?.contains(b) || (this.phase !== 'on' && this.phase !== 'in')) return; if (e.detail) b.blur?.();
    if (b.dataset.act === 'close') this.close();
  }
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
      if (!d.moved && Math.hypot(dx, dy) > 5) { d.moved = true; this.fly = null; this.focus = { kind: 'free' }; }
      if (!d.moved) return;
      const upu = 1 / (artPx() * TEX * this.view.k); this.view.cx = d.cx - dx * upu; this.view.cy = d.cy + dy * upu; this.clampView(this.view, this.view.A); this.setCursor('grab');
    };
    const up = () => { const moved = d.moved; this.dragOff?.(); this.dragOff = null; this.press = null; this.setCursor(null); if (!moved) (d.btn === 2 ? this.rightClick(hit) : d.btn === 0 && this.clickStage(hit)); };
    this.dragOff = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  endPress() { this.dragOff?.(); this.dragOff = null; this.press = null; }
  stops() { const o = this.viewFor({ kind: 'overview' }).k; return [...new Set([o, 1, 1.5, 2, 3, 4].filter((k) => k >= o - 1e-3).map((k) => Math.round(k * 1000) / 1000))].sort((a, b) => a - b); }
  zoomTo(k1, sx, sy) {
    const v = this.view, k0 = v.k; if (Math.abs(k1 - k0) < 1e-4) return;
    const A = v.A || this.area, px = sx ?? (A.l + A.r) / 2, py = sy ?? (A.t + A.b) / 2, p = this.rig.planePoint(this.ndc(px, py), engine.camera, Z_FACE, _w);
    if (p) { v.cx = p.x + (v.cx - p.x) * (k0 / k1); v.cy = p.y + (v.cy - p.y) * (k0 / k1); }
    v.k = k1; this.clampView(v, v.A); this.fly = null; this.focus = { kind: 'free' };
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
    if (!hit) { if (this.insp) this.uninspect(); return; }
    const same = (t) => this.insp && tkey(this.insp) === tkey(t);
    if (hit.kind === 'node') { const t = { kind: 'node', id: hit.id }; if (same(t)) this.lever(); else this.inspect(t); }
    else if (hit.kind === 'socket') { const t = { kind: 'socket', sk: hit.sk, i: hit.i }; if (same(t)) this.lever(); else this.inspect(t); }
    else if (hit.kind === 'lever') this.lever();
    else if (hit.kind === 'hub') { this.uninspect(true); this.setFocus({ kind: 'bay', pk: hit.pk }, true); this.sfx('ui_click', { vol: 0.6 }); }
    else if (hit.kind === 'head') { this.demo?.restart(); this.sfx('ui_tick', { vol: 0.3 }); }
  }
  rightClick(hit) { if (hit?.kind === 'socket') this.eject(hit.sk, hit.i); else if (this.insp) this.uninspect(); }
  // ---------------- inspect: the reader drives over, the camera closes in, the demo plays
  inspect(t, quiet) {
    if (!this.rig || !t) return; this.insp = t; this.rig.inspect(t); this.roKey = null; this.renderReadout(); this.tipKey = '';
    const n = t.kind === 'node' ? this.rig.nodes.get(t.id)?.n : t.kind === 'socket' ? MUTATIONS[S.equipped?.[t.sk]?.[t.i]] && { ...MUTATIONS[S.equipped[t.sk][t.i]], id: S.equipped[t.sk][t.i] } : null;
    this.demo?.play(n || (t.kind === 'socket' ? { id: 'mutate', demo: 'mutate' } : null));
    this.setFocus({ kind: t.kind === 'node' ? 'node' : 'socket', id: t.id, sk: t.sk, i: t.i }, !quiet);
    if (!quiet) this.sfx('ui_click', { vol: 0.55 });
    if (t.kind === 'node') { const st = this.nodeState(t.id); if (st === 'ready') { this.m?.face?.set?.('smug', 0.8); this.exprT = 1; } }
  }
  uninspect(silent) {
    if (!this.insp) return; const pk = this.insp.kind === 'node' ? this.rig.nodes.get(this.insp.id)?.pk : null; this.insp = null; this.rig.inspect(null); this.renderReadout(); this.demo?.play(null); this.tipKey = '';
    if (!silent) { this.setFocus(pk && this.rig.bays.has(pk) ? { kind: 'bay', pk } : { kind: 'overview' }, true); this.sfx('ui_back', { vol: 0.5 }); }
  }
  lever() {
    const t = this.insp; if (!t || this.phase !== 'on') return;
    if (t.kind === 'node') { const st = this.nodeState(t.id); if (st === 'ready' && !this.rig.nodes.get(t.id)?.seq) this.express(t.id); else { this.rig.pullLever(); this.refuse(t.id, st); } }
    else if (t.kind === 'socket') { this.rig.pullLever(); this.cycleCart(t.sk, t.i); }
  }
  // ---------------- camera targets: a focus → a view { cx, cy, k, A } (rig-local centre, zoom = render px per board texel)
  viewFor(f) {
    const px = artPx(), r = this.rig, A = this.area;
    const B = f.kind === 'bay' ? r.bayBox(f.pk) || r.tree : f.kind === 'node' || f.kind === 'socket' ? r.inspectBox(f.kind === 'node' ? { kind: 'node', id: f.id } : { kind: 'socket', sk: f.sk, i: f.i }) || r.tree : r.tree;
    const fit = Math.min((A.r - A.l) / px / ((B.x1 - B.x0) * TEX), (A.b - A.t) / px / ((B.y1 - B.y0) * TEX));
    let k;
    if (f.kind === 'node' || f.kind === 'socket') k = fit >= READ_K ? READ_K : fit >= 1.5 ? 1.5 : fit;
    else if (f.kind === 'bay') k = fit >= 2 ? 2 : fit >= 1.5 ? 1.5 : fit >= 1 ? 1 : fit;
    else k = fit >= 1 ? 1 : fit;
    const v = { cx: (B.x0 + B.x1) / 2, cy: (B.y0 + B.y1) / 2, k, A }; this.clampView(v, A); return v;
  }
  clampView(v, A = this.area) {
    if (!A || !this.rig?.tree) return v; const px = artPx(), T = this.rig.boardBox || this.rig.tree, hw = (A.r - A.l) / px / (TEX * v.k) / 2, hh = (A.b - A.t) / px / (TEX * v.k) / 2, pad = 0.2;
    const fit = (c, h, lo, hi) => (hi - lo <= 2 * h ? (lo + hi) / 2 : clamp(c, lo + h, hi - h));
    v.cx = fit(v.cx, hw, T.x0 - pad, T.x1 + pad); v.cy = fit(v.cy, hh, T.y0 - pad, T.y1 + pad); return v;
  }
  setFocus(f, snd, instant) {
    if (!this.rig) return; const same = tkey(f) === tkey(this.focus); this.focus = f;
    const T = this.viewFor(f), c = this.cam, d0 = Math.hypot(T.cx - c.cx, T.cy - c.cy);
    this.view = T; if (!instant) this.fly = { t: 0, T: clamp(0.55 + d0 * 0.03, 0.55, 0.95), from: { ...c }, bump: clamp(d0 * 0.025, 0, 0.3) };
    if (snd && !same) this.sfx('current_whoosh', { vol: 0.22, pitch: 1.5 });
  }
  // ---------------- genes
  express(id) {
    const nd = this.rig?.nodes.get(id); if (!nd || this.phase !== 'on' || nd.seq) return false;
    if (this.nodeState(id) !== 'ready' || !buyNode(nd.pk, id)) { this.refuse(id, this.nodeState(id)); return false; }
    if (!this.insp || this.insp.id !== id) this.inspect({ kind: 'node', id }, true);
    this.rig.express(id); this.kick = { id, t: 0 }; this.m?.face?.set?.('determined', 1); this.exprT = 1.5; this.dirty = true;
    return true;
  }
  refuse(id, st) {
    this.rig?.refuse(id); this.sfx('ui_error', { vol: 0.6 });
    if (st === 'poor') this.short(this.rig?.nodes.get(id)?.n?.cost); else if (st === 'sealed') this.sfx('wall_bonk', { vol: 0.4 });
    this.m?.face?.set?.('sad', 0.8); this.exprT = 1;
  }
  short(cost) { if (cost) for (const k of MATS) if (cost[k] && have(k) < cost[k]) { const p = this.mat[k]?.el; p?.classList.remove('short'); void p?.offsetWidth; p?.classList.add('short'); } }
  cue(name, x) { // rig → sound / camera / model / demo, in sync with its mechanics
    if (name === 'lever') { this.sfx('gun_bolt', { vol: 0.8, pitch: 0.85 }); this.sfx('ui_click', { vol: 0.5, delay: 0.06 }); this.shake = Math.max(this.shake, 0.12); }
    else if (name === 'charge') { this.sfx('current_whoosh', { vol: 0.45, pitch: 1.7 }); this.sfx('bubble', { pitch: 1.3, vol: 0.4, delay: 0.1 }); }
    else if (name === 'lit') {
      this.sfx('ui_upgrade'); this.sfx('sparkle', { vol: 0.5, delay: 0.05 }); this.sfx('gun_magin', { vol: 0.6 }); this.shake = Math.max(this.shake, 0.38);
      if (this.m) { this.m.flash = 0.6; this.m.squash?.(0.26); this.m.face?.set?.('joy', 1.3); } this.exprT = 1.5;
      const a = this.demo?.actor; if (a) { a.flash = 0.7; a.squash(0.3); a.face.set('joy', 1.4); }
      this.roKey = null; this.renderReadout(); this.renderRes(); this.tipKey = '';
    }
    else if (name === 'unlock') { this.sfx('ui_tick', { vol: 0.45, pitch: 1.4, delay: 0.2 }); this.sfx('gun_shell_in', { vol: 0.3, delay: 0.24 }); }
    else if (name === 'ping') this.sfx('ui_tick', { vol: 0.2, pitch: 1.8 });
    else if (name === 'drive') { if (this.phase === 'on') this.sfx('current_whoosh', { vol: 0.14, pitch: 0.55 }); }
    else if (name === 'dock') this.sfx('gun_magin', { vol: 0.3, pitch: 0.8 });
    else if (name === 'bolt') this.sfx('gun_shell', { vol: 0.3, pitch: 0.8 + Math.random() * 0.4 });
    else if (name === 'hatch') { this.sfx('door', { vol: 0.7 }); this.sfx('alarm', { vol: 0.2 }); this.shake = Math.max(this.shake, 0.4); }
    else if (name === 'hatchDone') { this.sfx('hammer_smash', { vol: 0.5, pitch: 0.8 }); this.shake = Math.max(this.shake, 0.45); S.flags.rigHatch = true; this.rig.pendingHatch = false; this.dirty = true; }
    void x;
  }
  // ---------------- mutation sockets
  loadCart(id, kind, i) {
    const d = MUTATIONS[id], sl = slots(); if (!d || d.type !== kind || i >= sl[kind]) { this.sfx('ui_error'); return; }
    equip(kind, i, id); this.sfx('mutation', { vol: 0.6 }); this.sfx('gun_shell_in', { vol: 0.4, delay: 0.05 }); this.m?.squash?.(0.2); this.m?.face?.set?.('smug', 1); this.exprT = 1.3; this.shake = Math.max(this.shake, 0.15);
    this.rig?.sync(); this.roKey = null; this.renderReadout(); if (this.insp?.kind === 'socket') this.demo?.play({ ...d, id });
  }
  cycleCart(kind, i) { // the lever (or ENTER) steps a socket through the owned genes of its kind, then empty
    const sl = slots(); if (i >= sl[kind]) { this.sfx('ui_error', { vol: 0.6 }); this.rig?.refuse(`${kind}:${i}`); return; }
    const owned = Object.keys(MUTATIONS).filter((m) => MUTATIONS[m].type === kind && (S.mutations?.[m]?.lv || 0) > 0); if (!owned.length) { this.sfx('ui_error', { vol: 0.6 }); this.rig?.refuse(`${kind}:${i}`); return; }
    const cur = S.equipped?.[kind]?.[i], j = owned.indexOf(cur), nx = owned[j + 1];
    if (nx) this.loadCart(nx, kind, i); else this.eject(kind, i);
  }
  eject(kind, i) { if (!S.equipped?.[kind]?.[i]) return; S.equipped[kind][i] = null; bus.emit('equip'); this.sfx('gun_magout', { vol: 0.6 }); this.rig?.sync(); this.roKey = null; this.renderReadout(); if (this.insp?.kind === 'socket') this.demo?.play({ id: 'mutate', demo: 'mutate' }); }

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
      if (this.insp) return this.uninspect();
      if (this.focus.kind !== 'overview') { this.setFocus({ kind: 'overview' }, true); this.sfx('ui_back', { vol: 0.5 }); return; }
      return this.close();
    }
    if (this.phase !== 'on') return;
    if (hit('KeyF')) { this.uninspect(true); this.setFocus({ kind: 'overview' }, true); return; }
    if (hit('Equal') || hit('NumpadAdd') || hit('Minus') || hit('NumpadSubtract')) { const st = this.stops(), k = this.view.k, inn = hit('Equal') || hit('NumpadAdd'), k1 = inn ? st.find((s) => s > k + 1e-3) : [...st].reverse().find((s) => s < k - 1e-3); if (k1 == null) return; if (k1 === st[0]) this.setFocus({ kind: 'overview' }, true); else this.zoomTo(k1); return; }
    if (hit('KeyQ') || hit('KeyE')) {
      const L = BAYS.map((b) => b.pk).filter((pk) => this.rig.bays.has(pk)), curPk = this.focus.kind === 'bay' ? this.focus.pk : this.insp?.kind === 'node' ? this.rig.nodes.get(this.insp.id)?.pk : null, cur = L.indexOf(curPk), s = hit('KeyE') ? 1 : -1, pk = L[(cur + s + L.length + (cur < 0 && s < 0 ? 1 : 0)) % L.length];
      this.uninspect(true); this.setFocus({ kind: 'bay', pk }, true); this.sfx('ui_click', { vol: 0.5 }); return;
    }
    const dx = (hit('KeyD') || hit('ArrowRight')) - (hit('KeyA') || hit('ArrowLeft')), dy = (hit('KeyS') || hit('ArrowDown')) - (hit('KeyW') || hit('ArrowUp')), go = hit('Enter') || hit('Space');
    if (dx || dy) { this.navigate(dx, dy); return; }
    if (hit('KeyX') && this.insp?.kind === 'socket') { this.eject(this.insp.sk, this.insp.i); return; }
    if (go) { if (this.insp) this.lever(); else this.navigate(0, 0); }
  }
  navigate(dx, dy) { // spatial: the nearest gene / socket in the pressed screen direction; the reader follows
    const cam = engine.camera, W = innerWidth, H = innerHeight, list = [], P = (v) => { v.project(cam); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z: v.z }; };
    for (const nd of this.rig.nodes.values()) list.push({ t: { kind: 'node', id: nd.id }, p: P(this.rig.nodeCentre(nd.id, V3())) });
    for (const k of this.rig.socks) list.push({ t: { kind: 'socket', sk: k.kind, i: k.i }, p: P(this.rig.socketCentre(k.kind, k.i, V3())) });
    const curK = this.insp ? tkey(this.insp) : null, cur = list.find((x) => tkey(x.t) === curK);
    const A = this.area || { l: 0, r: W, t: 0, b: H }, o = cur ? cur.p : { x: (A.l + A.r) / 2, y: (A.t + A.b) / 2 };
    let best = null, bs = Infinity;
    for (const x of list) {
      if (x === cur || x.p.z > 1) continue; const vx = x.p.x - o.x, vy = x.p.y - o.y, d = Math.hypot(vx, vy) || 1e-3;
      let s; if (!dx && !dy) s = d; else { const along = vx * dx + vy * dy; if (along <= 4) continue; s = along + Math.abs(vx * dy - vy * dx) * 2.2; }
      if (s < bs) { bs = s; best = x; }
    }
    if (!best) { this.sfx('ui_tick', { vol: 0.2, pitch: 0.6 }); return; }
    this.sfx('ui_tick', { vol: 0.4 }); this.inspect(best.t, true);
  }

  // ---------------------------------------------------------------- per frame
  tick(raw) {
    if (!this.phase) return; const dt = Math.min(raw || 1 / 60, 1 / 20), now = performance.now(), wdt = clamp((now - (this.wall || now)) / 1000, 0, 0.25); this.wall = now;
    this.t += dt; this.pt += Math.max(dt, wdt); const g = this.g;
    if (!g || g !== this.ui.game || !this.P || this.P !== g.player) { this.finish(); return; }
    if (this.phase === 'in') {
      this.applyLab(clamp(this.pt / SWAP_IN)); if (this.pt >= SWAP_IN - 0.07 && !this.blinked) { this.blinked = true; this.blink(); }
      if (this.pt >= SWAP_IN && !this.swapped) this.hideWorld();
      this.A = clamp((this.pt - SWAP_IN) / (IN_T - SWAP_IN));
      if (this.pt >= IN_T) { this.phase = 'on'; this.A = 1; this.blinked = false; this.dom.classList.add('ready'); if (this.rig.pendingHatch) this.hatchT = 0.3; }
    } else if (this.phase === 'out') {
      this.A = Math.min(this.A0, 1 - clamp(this.pt / SWAP_OUT)); if (this.pt >= SWAP_OUT - 0.07 && !this.blinked) { this.blinked = true; this.blink(); }
      if (this.pt >= SWAP_OUT) { if (this.swapped) this.showWorld(); this.applyLab(Math.min(this.labK, 1 - clamp((this.pt - SWAP_OUT) / 0.3))); }
    }
    if (this.phase === 'on' && this.hatchT > 0 && (this.hatchT -= dt) <= 0 && this.rig.openHatch()) { this.uninspect(true); this.setFocus({ kind: 'overview' }); }
    if (this.dirty) { this.dirty = false; this.rig?.sync(); this.renderRes(); this.roKey = null; this.renderReadout(); this.tipKey = ''; }
    this.matTick(dt); this.hoverTick(dt); this.camTick(dt); this.poseTick(dt);
    if (this.rig) { this.rig.update(dt, { t: this.t, A: this.A, hover: this.hover, snap: this.snap }); this.renderReadout(); }
    // the demo bay renders into the reader's screen before the main frame
    if (this.demo && this.swapped) { try { this.demo.update(dt); this.demo.render(engine.renderer); } catch (e) { if (!this.demoWarned) { this.demoWarned = true; console.warn('[loadout] demo', e); } } }
    if (this.phase === 'out') { let err = 0; for (const k of ['cx', 'cy', 'ld', 'po']) err = Math.max(err, Math.abs(this.cam[k] - this.cam0[k])); if ((this.pt > SWAP_OUT + 0.3 && err < 0.004) || this.pt >= OUT_T) this.finish(); }
  }
  blink() { const s = this.shut; if (!s) return; s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); this.sfx('ui_tick', { vol: 0.5, pitch: 0.5 }); }
  hoverTick() {
    if (this.phase !== 'on' || !this.rig) { if (this.hover) { this.hover = null; this.setCursor(null); } return; }
    let h = this.forceHover || null;
    if (!h && this.overStage && !this.press && this.mx != null) h = this.rig.pick(this.ndc(this.mx, this.my), engine.camera);
    if (h?.kind === 'head' || (h?.kind === 'lever' && !this.insp)) h = h.kind === 'lever' ? null : h;
    if (tkey(h) !== tkey(this.hover)) {
      this.hover = h; if (!this.press) this.setCursor(h && h.kind !== 'head' ? 'hot' : null);
      if (h && h.kind !== 'head' && this.t - this.lastSfx > 0.05) { this.lastSfx = this.t; this.sfx('ui_hover', { vol: h.kind === 'node' ? 0.3 : 0.2, pitch: h.kind === 'node' ? 1 : 1.2 }); }
      if (h?.kind === 'node' && this.nodeState(h.id) === 'ready') { this.m?.face?.set?.('smug', 0.8); this.exprT = 1; }
    }
    this.renderTip();
  }
  matTick(dt) {
    for (const k of MATS) {
      const L = this.mat?.[k]; if (!L) continue; const v = Math.min(99999, have(k)); if (L.shown === v) continue; const d = v - L.shown, step = Math.max(1, Math.ceil(Math.abs(d) * Math.min(1, dt * 9))); L.shown += Math.sign(d) * Math.min(Math.abs(d), step);
      const s = nice(L.shown); if (L.b.textContent !== s) { L.b.textContent = s; if (d < 0 && Math.floor(this.t * 30) % 3 === 0) this.sfx('ui_tick', { vol: 0.12, pitch: 1.8 }); }
    }
  }
  // camera: always frontal; rests on whole-pixel scales of the exhibit plane, flies between focuses
  distFor(k) { const U = this.rig?.U || 1, Hr = innerHeight / artPx(), th = Math.tan((engine.camera.fov * Math.PI) / 360); return (U * Hr) / (2 * th * TEX * k); }
  camTick(dt) {
    const c = this.cam, out = this.phase === 'out', P = this.P, U = this.rig?.U || 1, W = innerWidth, H = innerHeight, px = artPx();
    const T = out && this.pt >= SWAP_OUT * 0.5 ? this.cam0 : { cx: this.view.cx, cy: this.view.cy, ld: Math.log(this.distFor(this.view.k)), po: 0 };
    if (this.fly && !out) { const f = this.fly; f.t += dt; const u = clamp(f.t / f.T), e = ease.inOut(u); for (const k of ['cx', 'cy', 'ld', 'po']) { c[k] = lerp(f.from[k], T[k], e); this.vel[k] = 0; } c.ld += Math.sin(Math.PI * u) * f.bump; if (u >= 1) this.fly = null; }
    else { const ST = out ? 0.2 : this.press?.moved ? 0.05 : 0.16; for (const k of ['cx', 'cy', 'ld', 'po']) c[k] = smoothDamp(c[k], T[k], this.vel, k, ST, dt); }
    const d = Math.exp(c.ld), th = Math.tan((engine.camera.fov * Math.PI) / 360), kNow = (U * (H / px)) / (2 * th * TEX * d); this.kNow = kNow;
    const A = this.view.A || this.area, labK = this.phase === 'in' ? clamp((this.pt - SWAP_IN * 0.5) / (FLY_IN * 0.6)) : out ? 1 - clamp(this.pt / SWAP_OUT) : 1;
    const ox = A ? (((A.l + A.r) / 2 - W / 2) / px / (TEX * kNow)) * labK : 0, oy = A ? (-((A.t + A.b) / 2 - H / 2) / px / (TEX * kNow)) * labK : 0;
    let x = c.cx - ox, y = c.cy - oy;
    const rest = !this.fly && !this.press?.moved && Math.abs(this.vel.cx || 0) + Math.abs(this.vel.cy || 0) + Math.abs(this.vel.ld || 0) < 0.02 && this.phase === 'on';
    if (rest && Math.abs(kNow - Math.round(kNow)) < 0.01) { const g = 1 / (TEX * Math.round(kNow)); x = Math.round(x / g) * g; y = Math.round(y / g) * g; }
    this.snap = rest && Math.abs(kNow - READ_K) < 0.01 ? { x, y } : null; // the reader head lands its screens on whole pixels too
    const zf = Z_FACE * U, pz = P.z || 0, cam = { x: P.x + x * U, y: P.y + y * U, z: pz + zf + d };
    this.shake = Math.max(0, this.shake - dt * 2.4); const s2 = this.shake * this.shake * 0.035 * (d / 12), tt = this.t * 31;
    const sx = (Math.sin(tt * 1.3) + Math.sin(tt * 2.9)) * s2, sy = (Math.sin(tt * 1.7 + 2) + Math.sin(tt * 3.3)) * s2;
    if (this.kick) { this.kick.t += dt; const k = this.kick.t < 0.12 ? this.kick.t / 0.12 : Math.max(0, 1 - (this.kick.t - 0.12) / 0.55), nc = this.rig?.nodeCentre(this.kick.id, _v); if (nc) { cam.x += (nc.x - cam.x) * 0.02 * k; cam.y += (nc.y - cam.y) * 0.02 * k; } if (this.kick.t > 0.7) this.kick = null; }
    engine.rig.override = { x: cam.x + sx, y: cam.y + sy + c.po, z: cam.z, lx: cam.x + sx * 0.5, ly: cam.y + sy * 0.5, lz: pz + zf, focus: _w.set(cam.x, cam.y, pz + zf).clone() };
  }
  poseTick(dt) { // the specimen watches whatever you point at
    const m = this.m; if (!m) return; const P = this.P, out = this.phase === 'out', R = P.R || 0.55;
    let ax = 0.3, ay = -0.1; const h = this.hover || this.insp;
    if (!out && h && this.rig) { const p = h.kind === 'node' ? this.rig.nodeCentre(h.id, _w) : h.kind === 'hub' ? this.rig.hubCentre(h.pk, _w) : h.kind === 'socket' ? this.rig.socketCentre(h.sk, h.i, _w) : h.kind === 'lever' || h.kind === 'head' ? this.rig.headPos(_w) : null; if (p) { ax = clamp((p.x - P.x) / (R * 6), -1, 1); ay = clamp((p.y - P.y) / (R * 6), -1, 1); } }
    try { m.aim?.(0.99, 0.1); } catch {}
    if ((this.exprT -= dt) <= 0 && !out) { this.exprT = 99; m.face?.set?.('neutral'); }
    if ((this.puffT -= dt) <= 0) { this.puffT = 2.6 + Math.random() * 1.4; m.squash?.(0.06, Math.PI / 2); }
    try { m.update(dt, { vx: 0, vy: 0, aimX: ax, aimY: ay }); } catch (e) { if (!this.warned) { this.warned = true; console.warn('[loadout] model.update', e); } }
  }
  late() { // the hover label follows its gene (snapped to the art-pixel grid, kept on screen)
    if (!this.phase || !this.dom || !this.rig || !this.tip) return; const h = this.tipFor, on = this.A > 0.9 && this.phase !== 'out' && this.tip.classList.contains('on');
    if (!on || !h) { this.tip.style.visibility = 'hidden'; return; }
    const cam = engine.camera; cam.updateMatrixWorld(); this.rig.root.updateMatrixWorld(true);
    const p = h.kind === 'node' ? this.rig.nodeTag(h.id, _v) : h.kind === 'hub' ? this.rig.hubCentre(h.pk, _v)?.add(_w.set(0, 0.62 * (this.rig.U || 1), 0)) : h.kind === 'socket' ? this.rig.socketCentre(h.sk, h.i, _v)?.add(_w.set(0, 0.52 * (this.rig.U || 1), 0)) : h.kind === 'lever' ? this.rig.grip?.getWorldPosition(_v).add(_w.set(0, 0.25 * (this.rig.U || 1), 0)) : null;
    if (!p) { this.tip.style.visibility = 'hidden'; return; } p.project(cam);
    const W = innerWidth, H = innerHeight, px = artPx(), tw = this.tip.offsetWidth, th = this.tip.offsetHeight;
    let x = (p.x * 0.5 + 0.5) * W - tw / 2, y = (-p.y * 0.5 + 0.5) * H - th - px * 2; x = clamp(x, px * 4, W - tw - px * 4); y = clamp(y, (this.area?.t ?? 0), H - th - px * 4);
    x = Math.round(x / px) * px; y = Math.round(y / px) * px; this.tip.style.visibility = 'visible'; this.tip.style.transform = `translate(${x}px,${y}px)`;
  }
}
if (typeof window !== 'undefined') window.__LoadoutScreen = LoadoutScreen;
