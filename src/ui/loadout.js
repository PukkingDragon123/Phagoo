// LOADOUT = the GENOME. THE CELL IS THE TREE: press L / Tab (or click yourself out of combat, or GENOME in the pause menu) and
// time stops, the feed cuts to PHAGOO as a giant cutaway war machine grown in living tissue (src/ui/tree/world.js).
//   L1  the whole machine, breathing; stencil plates name its 11 sections (6 organelle rooms behind the porthole, 5 pods outside)
//   L2  click a section: the camera dives through the plasma / the porthole, the room's iris membrane opens on its components
//   L3  click a component: macro close-up from three-quarters, the readout plate (what it does, before > after, cost, what is
//       missing) and a porthole with a live 3D clip of PHAGOO using it (genomeDemo.js). INSTALL: the part drops onto its socket,
//       the clamps bite, fluid surges down its veins, lamps go green, the demo PHAGOO lights up.
// Esc / right click backs out one level; wheel dives / backs out; drag looks around; arrows / WASD / d-pad walk; Enter / A
// selects and installs; Q / E / bumpers step sections; Tab / L / Start closes. DOM is only crisp text pinned to 3D anchors.
// Restores timeScale, the camera override, the render scene, post passes, the pixel pass and pause on close. Owner: SKILLTREE.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import * as IC from './icons3d.js';
import { S, bus, slots, stats, buyNode, equip } from '../game/state.js';
import { PARTS, MUTATIONS, SKILL_INFO } from '../game/data.js';
import audio from '../audio/audio.js';
import { TreeWorld, secName, secRole, findNode, hatchShut, SP } from './tree/world.js';
import { DemoBay, demoFor } from './genomeDemo.js';
import './loadout.css';

// ================================================================ data
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
// gene effect -> [label, stats()/slots() key, format]; unknown keys fall back to the gene's own description
const FX = {
  hp: ['MASKS', 'maxMasks', 'int'], mask: ['MASKS', 'maxMasks', 'int'], armor: ['HEAVY GUARD', 'armor', 'pct0'], regen: ['MASK REGROW', 'regenEvery', 'every'],
  dmg: ['PUNCH', 'dmg', 'pct'], reach: ['REACH', 'reach', 'pct'], fist: ['FIST', 'fist', 'pct'], charge: ['CHARGE', 'charge', 'pct'],
  shield: ['SHIELD', 'shieldMax', 'int'], shieldRegen: ['SHIELD REGEN', 'shieldRegen', 'ps'], digest: ['DIGEST', 'digest', 'pct'], eatHeal: ['VESSEL FILL', 'eatHeal', 'pct'], stomach: ['MEALS', 'stomach', 'int'], exp: ['EXP', 'exp', 'pct'],
  speed: ['SWIM', 'speed', 'pct'], spin: ['SPIN', 'spin', 'pct'], dash: ['SPIN RANGE', 'dash', 'pct'], engulf: ['ENGULF', 'engulf', 'pct'], cdr: ['COOLDOWNS', 'cdr', 'neg'], aslot: ['ACTIVE SOCKETS', 'active', 'int'], pslot: ['PASSIVE SOCKETS', 'passive', 'int'],
  gunDmg: ['ROUND DMG', 'gunDmg', 'addpct'], gunMag: ['MAG', 'gunMag', 'mag'], gunRate: ['FIRE RATE', 'gunRate', 'addpct'], gunReload: ['RELOAD', 'gunReload', 'neg'],
};
const fmt = (k, v) => { v = +v || 0; switch (k) { case 'int': return String(Math.round(v)); case 'pct': case 'pct0': return `${Math.round(v * 100)}%`; case 'addpct': return `+${Math.round(v * 100)}%`; case 'mag': return String(14 + Math.round(v)); case 'neg': return v ? `-${Math.round(v * 100)}%` : '0%'; case 'every': return v > 0 ? `${Math.round(v)}S` : 'OFF'; case 'ps': return `${Math.round(v)}/S`; default: return String(Math.round(v * 10) / 10); } };
const WORD = { own: 'INSTALLED', ready: 'READY', poor: 'SHORT', lock: 'LOCKED', sealed: 'SEALED' };
const SOCK_KEYS = { active: ['Q', '2', '3'], passive: ['I', 'II', 'III'] };
const FADE_IN = 0.45, FADE_OUT = 0.32;

// ================================================================ tiny utils
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const have = (k) => Math.floor(k === 'glucose' ? S.glucose || 0 : S.mats?.[k] || 0);
const nice = (n) => { n = Math.floor(n || 0); return n >= 100000 ? Math.round(n / 1000) + 'K' : String(n); };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp01 = (x) => Math.max(0, Math.min(1, x)), damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2), easeOut = (x) => 1 - Math.pow(1 - x, 3);
const tier = () => (innerHeight >= 1400 ? 3 : innerHeight >= 900 ? 2 : 1); // CSS text tiers (integer font multiples)
const _url = new Map();
function iconURL(name) { if (!name) return null; if (_url.has(name)) return _url.get(name); let u = null; try { if (IC.ICONS?.[name]) { const c = IC.getIconSprite?.(name, 0); if (c?.width) u = c.toDataURL(); } } catch {} _url.set(name, u); return u; }
const icon = (name, cls = '') => { const u = iconURL(name); return u ? `<img class="tr-ic ${cls}" src="${u}" alt="">` : ''; };
const ric = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 400 }) : setTimeout(() => f(null), 60));
const _v = V3(), _w = V3(), _ndc = new THREE.Vector2(), _ray = new THREE.Raycaster();

// ================================================================ the screen
export class LoadoutScreen {
  constructor(ui) {
    this.ui = ui; this.phase = null; this.world = null; this.demo = null; this.level = 1; this.pk = null; this.id = null; this.time = 0;
    this.orb = { yaw: 0, pitch: 0, ty: 0, tp: 0 }; this.par = { x: 0, y: 0 }; this.shake = 0; this.lastPk = null;
    try { document.fonts?.load?.("17px 'Superwide'"); document.fonts?.load?.("11px 'RuneMono'"); } catch {}
    setTimeout(() => this.prewarm(), 2500); // build the machine in idle slices during play, so the first open is instant
    this.debug = { // screenshot / test helpers (window.__loadout.debug)
      rich: () => { S.glucose = 9999; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 99; bus.emit('stats'); return 'ok'; },
      poor: () => { S.glucose = 30; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 0; bus.emit('stats'); return 'ok'; },
      ch2: (on = true) => { S.flags.ch2 = !!on; if (!on) delete S.flags.rigHatch; bus.emit('stats'); this.world?.sync(true); return 'ok'; },
      muts: () => { for (const id of Object.keys(MUTATIONS)) S.mutations[id] = { lv: 1 + (id.length % 3), xp: 0 }; bus.emit('mutation'); return 'ok'; },
      nodes: (ids) => { for (const id of ids) S.nodes[id] = true; bus.emit('node'); bus.emit('stats'); this.world?.sync(true); return 'ok'; },
      state: () => ({ phase: this.phase, level: this.level, pk: this.pk, id: this.id, sel: this.sel, hover: this.hover, fly: !!this.fly, openMs: this.openMs, built: this.world?.done, base: this.world?.base, demo: this.demo?.verb, draws: this.frameStat?.draws, tris: this.frameStat?.tris }),
      cell: () => { this.go({ level: 1 }); return 'ok'; },
      sec: (pk) => { this.go({ level: 2, pk }); return 'ok'; },
      inspect: (id) => { const f = findNode(id); if (f) this.go({ level: 3, pk: f.pk, id }); return 'ok'; },
      install: (id) => this.install(id || this.id),
      back: () => { this.back(); return 'ok'; },
      hover: (t) => { this.forceHover = t || null; return 'ok'; },
      demo: (v) => { if (this.demo) { this.demo.verb = v; this.demo.restart(); } return this.demo?.verb; },
      t: (s) => { this.demo && (this.demo.t = s); return 'ok'; },
      snap: () => { if (this.fly) this.fly.t = this.fly.T; return 'ok'; },
    };
  }
  get isOpen() { return !!this.phase; }
  toggle(o) { if (this.phase) { if (this.phase !== 'out') this.close(); } else this.open(o); }
  sfx(n, o) { const g = this.g; try { if (g?.sfx) g.sfx(n, o); else audio.play(n, o); } catch {} }
  prewarm() {
    if (this.world?.done) return; if (!engine.renderer) { setTimeout(() => this.prewarm(), 1000); return; }
    const step = (dl) => {
      if (this.phase) return; // the open screen pumps it itself
      try { this.world ||= new TreeWorld(engine.renderer); this.world.pump(Math.max(2, Math.min(6, dl?.timeRemaining?.() ?? 5))); } catch (e) { console.warn('[genome] prewarm', e); return; }
      if (!this.world.done) ric(step); else this.compile();
    };
    ric(step);
  }
  compile() { if (this.compiled || !this.world?.done) return; this.compiled = true; try { engine.renderer.compileAsync?.(this.world.scene, engine.camera)?.catch?.(() => {}); } catch {} }

  // ---------------------------------------------------------------- open / close
  open(opts = {}) {
    const g = this.ui.game, P = g?.player;
    if (this.phase || !g || !P || P.dead || g.cutscene || g.paused || g.transitioning || this.ui.open || engine.rig.override) return false;
    const t0 = performance.now(); this.g = g; this.P = P;
    try { this.world ||= new TreeWorld(engine.renderer); const W = this.world; W.cue = (n, s) => this.cue(n, s); if (opts.focus?.pk) W.prioritize(opts.focus.pk); let n = 0; while (!W.base && n++ < 400) W.pump(40); }
    catch (e) { console.error('[genome] world failed', e); return false; }
    try { this.demo ||= new DemoBay(256, 192); } catch (e) { console.warn('[genome] demo bay', e); this.demo = null; }
    try { this.buildDom(); } catch (e) { console.error('[genome] dom failed', e); this.dom?.remove(); this.dom = null; return false; }
    const W = this.world, cam = engine.camera, pu = engine.paint?.uniforms, uv = (n) => pu?.get(n)?.value;
    if (!hatchShut() && !S.flags?.rigHatch && [...W.sections.values()].some((s) => s.ch2)) { W.unseal = { t: -1.1 }; S.flags.rigHatch = true; }
    this.prev = {
      timeScale: engine.timeScale, paused: !!g.paused, autoReset: engine.renderer.info.autoReset, override: engine.rig.override, scene: engine.renderPass?.scene, bloom: engine.passDof?.enabled, motion: engine.passMotion?.enabled, skip: engine.skipMain,
      fov: cam.fov, near: cam.near, far: cam.far, vig: engine.vignette && { o: engine.vignette.offset, d: engine.vignette.darkness },
      paint: pu && { ink: uv('uInkC')?.clone?.(), edge: uv('uEdgeK'), dith: uv('uPaint'), paper: uv('uPaper'), lev: uv('uLevels'), inkK: uv('uInk') },
    };
    g.paused = true; g.loadoutOpen = true; engine.timeScale = 0; g.hud?.show?.(false); try { audio.setLowpass?.(0.72); } catch {}
    // the feed: the machine's own scene; no bloom / motion blur / DOF; a finer, quieter pixel pass with a deep maroon ink
    if (engine.renderPass) engine.renderPass.scene = W.scene; engine.skipMain = false;
    if (engine.passDof) engine.passDof.enabled = false; if (engine.passMotion) engine.passMotion.enabled = false;
    if (pu) { const s = (n, v) => { const u = pu.get(n); if (u) u.value = v; }; s('uPaint', 0.14); s('uPaper', 1); s('uLevels', 30); s('uInk', 0.55); s('uEdgeK', 0.1); pu.get('uInkC')?.value?.setRGB?.(0.05, 0.008, 0.014); }
    if (engine.vignette) { engine.vignette.offset = 0.28; engine.vignette.darkness = 0.66; }
    cam.near = 0.25; cam.far = 420; cam.updateProjectionMatrix();
    // camera: swoop in from the plasma to the whole machine (or straight to a requested section)
    this.level = 1; this.pk = null; this.id = null; this.sel = null; this.hover = null; this.forceHover = null; this.press = null; this.orb = { yaw: 0, pitch: 0, ty: 0, tp: 0 }; this.shake = 0;
    const f0 = opts.focus?.pk && W.sections.has(opts.focus.pk) ? { level: 2, pk: opts.focus.pk } : { level: 1 }; const p1 = this.poseFor({ level: 1 });
    this.cam = { pos: p1.pos.clone().add(V3(-26, 22, 95)), look: p1.look.clone().add(V3(-6, 8, 0)) };
    this.setLevel(f0); this.fly = { from: { pos: this.cam.pos.clone(), look: this.cam.look.clone() }, t: 0, T: 1.5, arc: 0, open: true };
    this.phase = 'in'; this.pt = 0; this.time = 0; this.openT0 = t0; this.openMs = null; this.dirty = true; this.applyOverride();
    this.off = engine.on((dt, raw) => this.tick(raw)); this.offLate = engine.onLate(() => this.late());
    this.offKey?.(); this.offKey = input.onKey((c, e) => this.onKey(c, e));
    const dirty = () => { this.dirty = true; this.world?.sync(); }; this.unsub = ['stats', 'node', 'equip', 'mutation', 'glucose', 'levelup', 'skill'].map((e) => bus.on(e, dirty));
    this.onResize = () => { this.dirty = true; this.portDirty = true; this.setTier(); }; addEventListener('resize', this.onResize);
    this.renderAll(); requestAnimationFrame(() => this.dom?.classList.add('in'));
    this.sfx('ui_open'); this.sfx('current_whoosh', { vol: 0.4, pitch: 0.6, delay: 0.08 });
    return true;
  }
  close() {
    if (!this.phase || this.phase === 'out') return; this.phase = 'out'; this.pt = 0; this.hover = null; this.endPress();
    this.lastPk = this.pk; this.dom?.classList.remove('in'); this.dom?.classList.add('out'); this.setCursor(null);
    this.sfx('ui_close'); this.sfx('gun_bolt', { vol: 0.35, pitch: 0.8, delay: 0.1 });
    const p = this.poseFor({ level: 1 }); this.fly = { from: { pos: this.cam.pos.clone(), look: this.cam.look.clone() }, to: { pos: p.pos.clone().add(V3(0, 6, 40)), look: p.look }, t: 0, T: FADE_OUT + 0.1, arc: 0 };
  }
  finish() {
    if (!this.phase) return; const g = this.g, p = this.prev || {}, cam = engine.camera; this.phase = null;
    this.off?.(); this.offLate?.(); this.offKey?.(); this.offKey = null; this.unsub?.forEach((f) => f()); this.unsub = null; removeEventListener('resize', this.onResize); this.endPress();
    if (engine.renderPass && p.scene) engine.renderPass.scene = p.scene; engine.skipMain = p.skip;
    if (engine.passDof && p.bloom != null) engine.passDof.enabled = p.bloom; if (engine.passMotion && p.motion != null) engine.passMotion.enabled = p.motion;
    const pu = engine.paint?.uniforms, q = p.paint; if (pu && q) { const s = (n, v) => { const u = pu.get(n); if (u && v != null) u.value = v; }; s('uPaint', q.dith); s('uPaper', q.paper); s('uLevels', q.lev); s('uInk', q.inkK); s('uEdgeK', q.edge); if (q.ink) pu.get('uInkC')?.value?.copy?.(q.ink); }
    if (engine.vignette && p.vig) { engine.vignette.offset = p.vig.o; engine.vignette.darkness = p.vig.d; }
    if (p.fov) { cam.fov = p.fov; cam.near = p.near; cam.far = p.far; cam.updateProjectionMatrix(); }
    engine.rig.override = p.override || null; engine.timeScale = p.timeScale ?? 1; try { engine.resize(); } catch {}
    engine.renderer.info.autoReset = p.autoReset ?? true;
    if (g) { g.paused = !!p.paused; g.loadoutOpen = false; g.hud?.show?.(true); } try { audio.setLowpass?.(0); } catch {}
    if (this.port) this.port.visible = false;
    this.setCursor(null); const dom = this.dom; this.dom = null; dom?.remove();
    bus.emit('loadout:close');
  }

  // ---------------------------------------------------------------- levels + camera director
  setLevel(f) {
    const W = this.world, prevLevel = this.level; this.level = f.level; this.pk = f.level >= 2 ? f.pk : null; this.id = f.level === 3 ? f.id : null;
    W.setFocus({ level: f.level, pk: this.pk, id: this.id }); if (this.pk) W.prioritize(this.pk);
    if (f.level === 3) { const sl = W.slots.get(this.id); this.sel = this.id; if (this.demo && sl) this.demo.play(sl.n); }
    else if (f.level === 2) { if (!this.sel || !W.slots.get(this.sel) || W.slots.get(this.sel).pk !== this.pk) this.sel = W.sections.get(this.pk)?.slots.find((s) => W.stateOf(s.id) === 'ready')?.id || W.sections.get(this.pk)?.slots[0]?.id; }
    else this.sel = this.pk || this.lastPk || null;
    this.orb.ty = this.orb.tp = 0; this.dirty = true; this.portDirty = true; void prevLevel;
  }
  // fly the camera to a level (L1 cell / L2 section / L3 part)
  go(f, snd = true) {
    if (!this.phase || this.phase === 'out') return; const W = this.world;
    if (f.level >= 2 && !W.sections.has(f.pk)) return; if (f.level === 3 && !W.slots.has(f.id)) return;
    const from = { level: this.level, pk: this.pk, id: this.id }; if (from.level === f.level && from.pk === f.pk && from.id === f.id) return;
    const a = this.cam; this.setLevel(f); const to = this.poseFor(f);
    const d = a.look.distanceTo(to.look), same = from.level === f.level;
    const T = f.level === 3 ? (from.level === 3 ? 0.6 : 0.95) : f.level === 2 ? (from.level === 1 ? 1.2 : from.level === 3 ? 0.75 : 1.1) : 1.05;
    this.fly = { from: { pos: a.pos.clone(), look: a.look.clone() }, t: 0, T, arc: same ? Math.min(14, d * (f.level === 3 ? 0.3 : 0.45)) : 0 };
    if (snd) { if (f.level > from.level) { this.sfx('current_whoosh', { vol: 0.32, pitch: f.level === 3 ? 1.25 : 0.8 }); this.sfx('ui_click', { vol: 0.4 }); } else this.sfx('ui_back', { vol: 0.45 }); }
  }
  back() { if (this.level === 3) this.go({ level: 2, pk: this.pk }); else if (this.level === 2) { this.lastPk = this.pk; this.go({ level: 1 }); } else this.close(); }
  poseFor(f) {
    const W = this.world, cam = engine.camera, vf = Math.tan((cam.fov * Math.PI) / 360), asp = innerWidth / innerHeight;
    if (f.level === 1 || !W?.sections.has(f.pk)) { const b = W.bounds(), dist = Math.max(b.h / 2 / (vf * 0.86), b.w / 2 / (vf * asp * 0.97)); return { pos: b.c.clone().add(V3(0, 2, dist)), look: b.c.clone() }; }
    const sec = W.sections.get(f.pk);
    if (f.level === 2) {
      const w = sec.W + 1.2, h = sec.H + 0.8, dist = Math.max(h / 2 / (vf * 0.82), w / 2 / (vf * asp * (f.pk === 'nucleus' ? 0.62 : 0.9)));
      const look = sec.center.clone().addScaledVector(sec.up, sec.room ? -0.2 : -0.3); if (f.pk === 'nucleus') look.addScaledVector(sec.right, dist * vf * asp * 0.3);
      return { pos: look.clone().addScaledVector(sec.normal, dist).addScaledVector(sec.up, dist * 0.05), look };
    }
    const sl = W.slots.get(f.id); if (!sl) return this.poseFor({ level: 2, pk: f.pk });
    const P = sec.frame.localToWorld(V3(sl.x, sl.y, sec.mz + 0.62 + sl.stage * 0.95));
    const yaw = 0.36, pit = 0.2, dir = sec.normal.clone().multiplyScalar(Math.cos(yaw)).addScaledVector(sec.right, Math.sin(yaw)); dir.multiplyScalar(Math.cos(pit)).addScaledVector(sec.up, Math.sin(pit)).normalize();
    const dist = 5.1, cr = V3().crossVectors(dir.clone().negate(), sec.up).normalize(), off = dist * vf * asp * 0.34;
    return { pos: P.clone().addScaledVector(dir, dist).addScaledVector(cr, off), look: P.clone().addScaledVector(cr, off) };
  }
  camTick(dt) {
    const f = { level: this.level, pk: this.pk, id: this.id }; let to = this.poseFor(f); if (this.fly?.to) to = this.fly.to;
    const c = this.cam;
    if (this.fly) {
      const F = this.fly; F.t += dt; const u = clamp01(F.t / F.T), k = F.open ? easeOut(u) : easeIO(u), kl = F.open ? easeOut(u) : easeIO(clamp01(F.t / (F.T * 0.85)));
      const mid = F.from.pos.clone().lerp(to.pos, 0.5); if (F.arc) { const away = mid.clone().sub(F.from.look.clone().lerp(to.look, 0.5)).normalize(); mid.addScaledVector(away, F.arc); }
      const a = F.from.pos, b = to.pos, i = 1 - k; c.pos.set(i * i * a.x + 2 * i * k * mid.x + k * k * b.x, i * i * a.y + 2 * i * k * mid.y + k * k * b.y, i * i * a.z + 2 * i * k * mid.z + k * k * b.z);
      c.look.copy(F.from.look).lerp(to.look, kl); if (u >= 1) this.fly = null;
    } else { c.pos.lerp(to.pos, 1 - Math.exp(-10 * dt)); c.look.lerp(to.look, 1 - Math.exp(-10 * dt)); }
    // orbit (drag / right stick, springs back), mouse parallax, idle drift, shake
    const O = this.orb; if (!this.press?.drag && !this.padOrb) { O.ty = damp(O.ty, 0, 1.6, dt); O.tp = damp(O.tp, 0, 1.6, dt); }
    O.yaw = damp(O.yaw, O.ty, 9, dt); O.pitch = damp(O.pitch, O.tp, 9, dt);
    const out = c.pos.clone().sub(c.look), L = out.length(), up = V3(0, 1, 0); out.applyAxisAngle(up, O.yaw); const rt = V3().crossVectors(up, out).normalize(); out.applyAxisAngle(rt, -O.pitch);
    const pos = c.look.clone().add(out), look = c.look.clone();
    const mx = this.par.x, my = this.par.y, pk = L * (this.level === 3 ? 0.012 : 0.02);
    const sr = V3().crossVectors(out, up).normalize().negate(); pos.addScaledVector(sr, mx * pk).addScaledVector(up, -my * pk * 0.6); look.addScaledVector(sr, mx * pk * 0.35);
    if (this.level === 1 && !this.fly) { pos.x += Math.sin(this.time * 0.17) * 2.2; pos.y += Math.sin(this.time * 0.23) * 1.2; }
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 1.8); const s = this.shake * this.shake * L * 0.012; pos.x += (Math.random() - 0.5) * s; pos.y += (Math.random() - 0.5) * s; }
    this.view = { pos, look, L };
  }
  applyOverride() { const v = this.view || { pos: this.cam.pos, look: this.cam.look }; engine.rig.override = { x: v.pos.x, y: v.pos.y, z: v.pos.z, lx: v.look.x, ly: v.look.y, lz: v.look.z }; }

  // ---------------------------------------------------------------- frame
  tick(raw) {
    if (!this.phase) return; const dt = Math.min(raw || 0.016, 1 / 20); this.time += dt; this.pt += dt; const W = this.world;
    const info = engine.renderer.info; if (!info.autoReset) this.frameStat = { draws: info.render.calls, tris: info.render.triangles }; // last frame, all passes (demo bay + scene + post)
    info.autoReset = false; info.reset();
    if (!W.done) { W.pump(this.phase === 'in' ? 7 : 5); if (W.done) this.compile(); }
    this.pad(dt); this.hoverTick();
    W.hover = this.hover; W.update(dt, this.time);
    if (W.unseal && !W.unseal.done && W.unseal.t < 0) W.unseal.t += dt;
    this.camTick(dt); this.applyOverride();
    const near = this.view.L; W.aimLight(this.view.look, this.level === 1 ? 70 : this.level === 2 ? Math.max(9, near * 0.5) : 4.5); W.macroAt(this.level === 3 && this.phase !== 'out', this.view.pos, this.view.look, dt);
    // the whole-cell view re-renders its key shadow at 4 Hz instead of every frame (L1: 1286 -> 1123 draws on the frames between)
    const sh = W.key.shadow, still = this.level === 1 && !this.fly; sh.autoUpdate = !still; if (still && (this.shT = (this.shT || 0) - dt) <= 0) { sh.needsUpdate = true; this.shT = 0.25; }
    if (this.level === 3 && this.demo && this.phase !== 'out') { try { this.demo.update(dt); this.demo.render(engine.renderer); } catch (e) { console.warn('[genome] demo', e); this.demo = null; } }
    // fades
    if (this.phase === 'in') { this.fadeK = 1 - clamp01(this.pt / FADE_IN); if (this.pt > 0.6 || !this.fly) this.phase = 'on'; }
    else if (this.phase === 'out') { this.fadeK = clamp01(this.pt / FADE_OUT); if (this.pt >= FADE_OUT + 0.02) { this.finish(); return; } }
    else this.fadeK = 0;
    if (this.fadeEl) this.fadeEl.style.opacity = this.fadeK.toFixed(3);
    this.face(dt);
  }
  late() {
    if (!this.phase || !this.dom) return; const cam = engine.camera; cam.updateMatrixWorld();
    if (this.openMs == null) this.openMs = Math.round(performance.now() - this.openT0);
    if (this.dirty) { this.dirty = false; this.renderAll(); }
    this.placeDom(); this.placePort();
  }
  face(dt) { const F = this.world?.face; if (!F) return; this.exprT = (this.exprT || 0) - dt; if (this.exprT <= 0 && F.target !== 'determined') F.set('determined', 1); F.lookX = damp(F.lookX || 0, this.par.x * 0.8, 4, dt); F.lookY = damp(F.lookY || 0, -this.par.y * 0.5, 4, dt); }

  // ---------------------------------------------------------------- DOM
  buildDom() {
    const el = (this.dom = document.createElement('div')); el.className = 'tr'; this.lw = null;
    const W = this.world, tags = [...W.sections.values()].map((s) => `<button class="tr-tag" data-pk="${s.pk}"><i>${s.no}</i><b>${esc(secName(s.pk))}</b><em></em></button>`).join('');
    const labs = [...W.slots.values()].map((s) => `<button class="tr-lab" data-id="${s.id}"><b>${esc(s.n.name)}</b><em></em></button>`).join('');
    el.innerHTML = `
      <div class="tr-stage"></div>
      <svg class="tr-lines" xmlns="http://www.w3.org/2000/svg">${[...W.sections.values()].filter((s) => s.lead).map((s) => `<path data-pk="${s.pk}"/>`).join('')}</svg>
      <div class="tr-pins">${tags}${labs}</div>
      <header class="tr-top"><div class="tr-title"><span class="tr-logo">GENOME</span><span class="tr-crumb"></span></div>
        <div class="tr-res">${MATS.map((k) => `<div class="tr-mat" data-res="${k}">${icon(k)}<b>${nice(have(k))}</b></div>`).join('')}</div></header>
      <section class="tr-sec"></section>
      <aside class="tr-insp"><div class="tr-port"><span class="tr-port-cap"></span><i class="tr-bolt a"></i><i class="tr-bolt b"></i><i class="tr-bolt c"></i><i class="tr-bolt d"></i></div><div class="tr-plate"></div></aside>
      <aside class="tr-rack"></aside>
      <footer class="tr-keys"></footer>
      <button class="tr-back" data-act="back"><span>BACK</span></button>
      <div class="tr-fade"></div>`;
    (this.ui.root || document.getElementById('ui')).appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, { stage: q('.tr-stage'), crumb: q('.tr-crumb'), secEl: q('.tr-sec'), insp: q('.tr-insp'), plate: q('.tr-plate'), portEl: q('.tr-port'), portCap: q('.tr-port-cap'), rack: q('.tr-rack'), keysEl: q('.tr-keys'), fadeEl: q('.tr-fade') });
    this.fadeEl.style.opacity = '1';
    this.linesEl = q('.tr-lines'); this.lines = new Map([...el.querySelectorAll('.tr-lines path')].map((e) => [e.dataset.pk, e]));
    this.tags = new Map([...el.querySelectorAll('.tr-tag')].map((e) => [e.dataset.pk, { el: e, em: e.querySelector('em') }]));
    this.labs = new Map([...el.querySelectorAll('.tr-lab')].map((e) => [e.dataset.id, { el: e, em: e.querySelector('em') }]));
    this.mat = {}; for (const k of MATS) { const e = q(`.tr-mat[data-res="${k}"]`); this.mat[k] = { el: e, b: e.querySelector('b'), v: have(k) }; }
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); const r = e.target.closest?.('[data-sock]'); if (r) { const [k, i] = r.dataset.sock.split(':'); this.eject(k, +i); } else if (this.phase === 'on') this.back(); });
    el.addEventListener('pointermove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.par.x = (e.clientX / innerWidth) * 2 - 1; this.par.y = (e.clientY / innerHeight) * 2 - 1; this.overStage = e.target === this.stage; this.kbd = false; const tg = e.target.closest?.('.tr-tag, .tr-lab'); this.tagHover = tg ? (tg.dataset.pk ? { kind: 'sec', pk: tg.dataset.pk } : { kind: 'slot', id: tg.dataset.id }) : null; });
    el.addEventListener('pointerover', (e) => { const t = e.target.closest?.('button'); if (t && t !== this.hovEl) { this.hovEl = t; this.sfx('ui_hover', { vol: 0.2 }); } });
    this.stage.addEventListener('pointerdown', (e) => this.onDown(e));
    this.stage.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); this.onWheel(e); }, { passive: false });
    this.setTier();
  }
  setTier() { if (this.dom) this.dom.dataset.tier = tier(); this.pinGen = (this.pinGen || 0) + 1; }
  setCursor(c) { const el = this.ui.cursor; if (!el) return; el.classList.toggle('gn-hot', c === 'hot'); el.classList.toggle('gn-grab', c === 'grab'); }
  renderAll() { this.renderRes(); this.renderPins(); this.renderCrumb(); this.renderSec(); this.renderInsp(); this.renderRack(); this.renderKeys(); this.dom?.setAttribute('data-level', this.level); }
  renderRes() { for (const k of MATS) { const L = this.mat?.[k]; if (!L) continue; const v = have(k); if (v !== L.v) { L.el.classList.remove('up', 'down'); void L.el.offsetWidth; L.el.classList.add(v > L.v ? 'up' : 'down'); } L.v = v; L.b.textContent = nice(v); } }
  costHtml(n, st) { if (st === 'own' || st === 'sealed') return ''; return MATS.filter((k) => n.cost?.[k]).map((k) => `<i class="${have(k) >= n.cost[k] ? '' : 'short'}">${icon(k)}${nice(n.cost[k])}</i>`).join(''); }
  renderPins() {
    const W = this.world; this.pinGen = (this.pinGen || 0) + 1;
    for (const [pk, t] of this.tags) { const s = W.secStats(pk); t.em.innerHTML = s.sealed ? '<span class="bad">SEALED</span>' : `${s.own}/${s.n}${s.ready ? ` <span class="rdy">+${s.ready}</span>` : ''}`; t.el.classList.toggle('sealed', !!s.sealed); t.el.classList.toggle('done', s.own === s.n); }
    for (const [id, t] of this.labs) { const sl = W.slots.get(id), st = W.stateOf(id); t.el.dataset.st = st; t.em.innerHTML = st === 'own' ? 'INSTALLED' : st === 'lock' ? 'LOCKED' : st === 'sealed' ? 'SEALED' : this.costHtml(sl.n, st); }
  }
  renderCrumb() {
    const p = this.pk, sl = this.id && this.world.slots.get(this.id);
    this.crumb.innerHTML = `<span data-go="1">PHAGOO</span>${p ? `<i>/</i><span data-go="2">${esc(secName(p))}</span>` : ''}${sl ? `<i>/</i><span>${esc(sl.n.name)}</span>` : ''}`;
  }
  renderSec() {
    const p = this.pk; if (!p || this.level !== 2) { this.secEl.innerHTML = ''; return; }
    const s = this.world.secStats(p), sec = this.world.sections.get(p);
    this.secEl.innerHTML = `<div class="tr-kick">${sec.no} / ${esc(secRole(p))}</div><h2>${esc(secName(p))}</h2><p>${esc(PARTS[p]?.desc || '')}</p>
      <div class="tr-meter">${sec.slots.map((q) => `<i class="${this.world.stateOf(q.id)}"></i>`).join('')}<b>${s.sealed ? 'SEALED: CLEAR CHAPTER I' : `${s.own}/${s.n} INSTALLED${s.ready ? ` / ${s.ready} READY` : ''}`}</b></div>`;
  }
  fxLine(n) { // the one stat line that changes, before > after
    let a = {}, b = {}; const k = Object.keys(n.fx || {}).find((q) => FX[q]); if (!k) return null;
    try { const was = S.nodes[n.id]; S.nodes[n.id] = false; a = { ...stats(), ...slots() }; S.nodes[n.id] = true; b = { ...stats(), ...slots() }; if (was === undefined) delete S.nodes[n.id]; else S.nodes[n.id] = was; } catch { return null; }
    const f = FX[k]; if (a[f[1]] === undefined) return null; const A = fmt(f[2], a[f[1]]), B = fmt(f[2], b[f[1]]); return A === B ? null : { label: f[0], a: A, b: B };
  }
  renderInsp() {
    const sl = this.level === 3 && this.world.slots.get(this.id); this.insp.classList.toggle('on', !!sl); if (!sl) return;
    const n = sl.n, st = this.world.stateOf(sl.id), sec = sl.sec, fx = st !== 'sealed' ? this.fxLine(n) : null;
    const reqs = (n.req || []).map((r) => { const f = findNode(r); return `<li class="${S.nodes?.[r] ? 'ok' : 'no'}">${esc(f?.n?.name || r)}</li>`; });
    if (n.reqSkill) reqs.push(`<li class="${S.skills?.[n.reqSkill] ? 'ok' : 'no'}">${esc(SKILL_INFO?.[n.reqSkill]?.name || n.reqSkill)} (SKILL)</li>`);
    const btn = st === 'own' ? ['INSTALLED', 'own', true] : st === 'ready' ? ['INSTALL', 'go', false] : st === 'poor' ? ['NOT ENOUGH MATERIAL', 'poor', true] : st === 'sealed' ? ['SEALED', 'lock', true] : ['LOCKED', 'lock', true];
    const tierN = (sec.lay.depth[n.id] || 0) + 1;
    this.plate.innerHTML = `
      <div class="tr-kick">${sec.no} ${esc(secName(sl.pk))} / TIER ${tierN}</div>
      <h2>${esc(n.name)}</h2>
      <div class="tr-state ${st}">${WORD[st]}</div>
      <p class="tr-desc">${esc(n.desc || '')}</p>
      ${st === 'sealed' ? '<p class="tr-warn">Bolted shut. Clear CHAPTER I (the Gum Breach) to unseal it.</p>' : ''}
      ${fx ? `<div class="tr-fx"><span>${fx.label}</span><b>${fx.a}</b><i>&gt;</i><b class="new">${fx.b}</b></div>` : ''}
      ${reqs.length ? `<div class="tr-req"><span>REQUIRES</span><ul>${reqs.join('')}</ul></div>` : ''}
      ${st !== 'own' && st !== 'sealed' ? `<div class="tr-cost">${this.costHtml(n, st)}</div>` : ''}
      <button class="tr-buy ${btn[1]}" data-act="install" ${btn[2] ? 'disabled' : ''}><span>${btn[0]}</span>${btn[1] === 'go' ? `<kbd>${this.padSeen ? 'A' : 'ENTER'}</kbd>` : ''}</button>`;
    this.portCap.textContent = `LIVE / ${String(demoFor(n)).toUpperCase()}`; this.portDirty = true;
  }
  renderRack() {
    const on = this.pk === 'nucleus' && this.level === 2; this.rack.classList.toggle('on', on); if (!on) return;
    const sl = slots(), row = (kind) => [0, 1, 2].map((i) => { const lock = i >= (sl[kind] || 0), id = S.equipped?.[kind]?.[i], d = MUTATIONS[id], lv = S.mutations?.[id]?.lv || 1;
      return `<button class="tr-sock ${lock ? 'lock' : d ? 'full' : 'empty'}" data-sock="${kind}:${i}" ${lock ? 'disabled' : ''}><i>${SOCK_KEYS[kind][i]}</i>${d ? `${icon(d.icon)}<b>${esc(d.name)}</b><em>LV ${lv}</em>` : `<b>${lock ? 'LOCKED' : 'EMPTY'}</b><em>${lock ? (kind === 'active' ? 'GENE SLOT NODE' : 'GENE SLOT NODE') : 'CLICK TO SPLICE'}</em>`}</button>`; }).join('');
    const owned = Object.keys(MUTATIONS).filter((m) => (S.mutations?.[m]?.lv || 0) > 0).length;
    this.rack.innerHTML = `<div class="tr-kick">SPLICE RACK</div><div class="tr-row"><span>ACTIVE</span>${row('active')}</div><div class="tr-row"><span>PASSIVE</span>${row('passive')}</div>
      <p>${owned ? 'Click a socket to cycle your mutations. Right click ejects.' : 'No mutations carried yet. Digest germs to catch some.'}</p>`;
  }
  renderKeys() {
    const P = this.padSeen, k = (a, b) => `<span><kbd>${P ? b : a}</kbd>`;
    const L = this.level === 1 ? `${k('CLICK', 'A')}DIVE IN</span>${k('ARROWS', 'D-PAD')}SELECT</span>${k('DRAG', 'R-STICK')}LOOK</span>${k('ESC', 'B')}CLOSE</span>`
      : this.level === 2 ? `${k('CLICK', 'A')}INSPECT</span>${k('Q / E', 'LB / RB')}SECTION</span>${k('WHEEL', 'B')}BACK OUT</span>${k('ESC', 'B')}BACK</span>`
        : `${this.world?.stateOf(this.id) === 'ready' ? `${k('ENTER', 'A')}INSTALL</span>` : ''}${k('ARROWS', 'D-PAD')}NEXT PART</span>${k('DRAG', 'R-STICK')}TURN</span>${k('ESC', 'B')}BACK</span>`;
    this.keysEl.innerHTML = L;
  }
  // pins follow their 3D anchors (integer pixels, kept on screen)
  placeDom() {
    const W = this.world, cam = engine.camera, w = innerWidth, h = innerHeight, show1 = this.level === 1 && !this.fly?.open, hv = this.hover;
    const proj = (P) => { _v.copy(P).project(cam); return _v.z < 1 && _v.z > -1 ? [Math.round((_v.x * 0.5 + 0.5) * w), Math.round((-_v.y * 0.5 + 0.5) * h)] : null; };
    const lines = this.linesEl, u = tier();
    const fit = (t) => { if (t.gen !== this.pinGen) { t.gen = this.pinGen; t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; } }; // pins sit on whole pixels (no -50% half-pixel blur)
    for (const [pk, t] of this.tags) {
      const s = W.sections.get(pk), p = show1 ? proj(s.tagAt) : null; t.el.classList.toggle('on', !!p); if (!p) continue;
      const hot = hv?.kind === 'sec' && hv.pk === pk; if (t.hot !== hot) { t.hot = hot; t.el.classList.toggle('hot', hot); t.gen = -1; } fit(t);
      t.el.style.transform = `translate(${p[0] - (t.w >> 1)}px,${p[1] - t.h}px)`;
      const ln = this.lines?.get(pk); if (ln) { const q = s.lead ? proj(s.leadAt) : null; ln.style.display = q ? '' : 'none'; if (q) { const y0 = p[1] + Math.round(2 * u); ln.setAttribute('d', `M${p[0] + 0.5} ${y0} L${p[0] + 0.5} ${y0 + Math.round(6 * u)} L${q[0] + 0.5} ${q[1] + 0.5}`); ln.classList.toggle('hot', hv?.kind === 'sec' && hv.pk === pk); } }
    }
    if (lines) lines.style.display = show1 ? '' : 'none';
    const show2 = this.level === 2 && (!this.fly || this.fly.t > this.fly.T * 0.6);
    if (show2) { // names wrap to one socket pitch on screen, so neighbours never overlap however far the room sits
      const s = W.sections.get(this.pk), a = s && proj(s.frame.localToWorld(_w.set(0, 0, s.mz))), b = s && proj(s.frame.localToWorld(_w.set(SP, 0, s.mz)));
      if (a && b) { const lw = Math.max(48, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.23) * 4); /* 4px steps: no relayout churn from parallax */ if (lw + this.pk !== this.lw) {
        // label type follows the room, not the screen: the biggest integer NarrowPixel scale (<= text tier) at which this room's widest name fits one pitch
        const mw = this.nameW(this.pk), pad = 10 * tier(); let k = 1; while (k < tier() && mw * (k + 1) + pad <= lw) k++;
        this.lw = lw + this.pk; this.dom.style.setProperty('--lw', lw + 'px'); this.dom.style.setProperty('--f-lab', 15 * k + 'px'); this.pinGen = (this.pinGen || 0) + 1;
      } }
    }
    for (const [id, t] of this.labs) {
      const sl = W.slots.get(id), on = show2 && sl.pk === this.pk; let p = null; if (on) { sl.sec.frame.localToWorld(_w.set(sl.x, sl.y - 0.8, sl.sec.mz + 0.3)); p = proj(_w); }
      t.el.classList.toggle('on', !!p); if (!p) continue; const hot = hv?.kind === 'slot' && hv.id === id; if (t.hot !== hot) { t.hot = hot; t.el.classList.toggle('hot', hot); t.gen = -1; } fit(t);
      t.el.style.transform = `translate(${p[0] - (t.w >> 1)}px,${p[1]}px)`;
    }
  }
  // the porthole: a camera-locked quad behind the DOM frame, showing the demo bay's render target pixel for pixel
  nameW(pk) { // widest gene name of a section at 1x NarrowPixel (cached once the font is live)
    const c = (this.nameWs ||= {}); if (c[pk]) return c[pk];
    const ctx = (this.measCtx ||= document.createElement('canvas').getContext('2d')), live = document.fonts?.check?.("15px 'NarrowPixel'") ?? true; ctx.font = "15px 'NarrowPixel', monospace";
    const w = Math.ceil(Math.max(0, ...(PARTS[pk]?.nodes || []).map((n) => ctx.measureText(String(n.name || n.id)).width))); if (live) c[pk] = w; return w;
  }
  placePort() {
    const on = this.level === 3 && !!this.demo && this.phase !== 'out' && (!this.fly || this.fly.t > this.fly.T * 0.5);
    if (!this.port && this.demo) { this.hud = new THREE.Group(); this.world.scene.add(this.hud); this.port = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.demo.texture, depthTest: false, depthWrite: false, fog: false, transparent: true }) /* transparent list + renderOrder: drawn after the glass veins */); this.port.renderOrder = 1000; this.port.frustumCulled = false; this.hud.add(this.port); }
    if (!this.port) return; this.port.visible = on; if (!on) return;
    if (this.portDirty || !this.portRect) { const r = this.portEl.getBoundingClientRect(); this.portRect = { x: r.left + 3 * tier(), y: r.top + 3 * tier(), w: r.width - 6 * tier(), h: r.height - 6 * tier() }; this.portDirty = false; const pr = engine.renderer.getPixelRatio(); this.demo.resize(this.portRect.w * pr, this.portRect.h * pr); }
    const cam = engine.camera, d = 1, k = (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / innerHeight, R = this.portRect;
    this.hud.position.copy(cam.position); this.hud.quaternion.copy(cam.quaternion);
    this.port.scale.set(R.w * k, R.h * k, 1); this.port.position.set((R.x + R.w / 2 - innerWidth / 2) * k, -(R.y + R.h / 2 - innerHeight / 2) * k, -d);
  }

  // ---------------------------------------------------------------- input: pointer
  ndc(x, y) { return _ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); }
  pick(x, y) { if (x == null) return null; _ray.setFromCamera(this.ndc(x, y), engine.camera); const hit = _ray.intersectObjects(this.world.pickList(this.level, this.pk), false)[0]; return hit?.object.userData.pick || null; }
  hoverTick() {
    if (this.phase !== 'on' && this.phase !== 'in') { this.hover = null; return; }
    let h = this.forceHover || null;
    if (!h && !this.kbd && this.overStage && !this.press?.drag && !this.fly) h = this.pick(this.mx, this.my);
    if (!h && this.tagHover) h = this.tagHover;
    if (!h && this.kbd && this.sel) h = this.level === 1 ? { kind: 'sec', pk: this.sel } : { kind: 'slot', id: this.sel };
    if (h?.kind === 'slot' && this.level === 3 && h.id === this.id) h = { ...h, self: true };
    const key = h ? `${h.kind}:${h.pk || h.id}` : ''; if (key !== this.hoverKey) { this.hoverKey = key; if (h && !this.kbd) this.sfx('ui_tick', { vol: 0.18, pitch: 1.5 }); }
    this.hover = h; this.setCursor(this.press?.drag ? 'grab' : h ? 'hot' : null);
  }
  onDown(e) {
    if (this.phase !== 'on' && this.phase !== 'in') return; e.preventDefault(); this.endPress();
    if (e.button === 2) return; const p = (this.press = { x: e.clientX, y: e.clientY, b: e.button, drag: false, y0: this.orb.ty, p0: this.orb.tp });
    const mv = (ev) => { const dx = ev.clientX - p.x, dy = ev.clientY - p.y; if (!p.drag && Math.hypot(dx, dy) > 5) p.drag = true; if (p.drag) { this.orb.ty = Math.max(-0.5, Math.min(0.5, p.y0 - dx * 0.004)); this.orb.tp = Math.max(-0.35, Math.min(0.35, p.p0 + dy * 0.003)); } };
    const up = (ev) => { const was = p.drag; this.endPress(); if (!was && ev.button === 0) this.clickStage(this.pick(ev.clientX, ev.clientY)); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up, { once: true }); this.dragOff = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  }
  endPress() { this.dragOff?.(); this.dragOff = null; this.press = null; }
  clickStage(h) {
    if (this.phase !== 'on') return;
    if (!h) { if (this.level === 3) this.go({ level: 2, pk: this.pk }); return; }
    if (h.kind === 'sec') { this.sel = h.pk; this.go({ level: 2, pk: h.pk }); return; }
    if (h.kind === 'slot') { if (this.level === 3 && h.id === this.id) { this.install(h.id); return; } const sl = this.world.slots.get(h.id); this.go({ level: 3, pk: sl.pk, id: h.id }); }
  }
  onWheel(e) {
    if (this.phase !== 'on') return; const now = performance.now(); if (now - (this.wheelT || 0) < 380) return; this.wheelT = now;
    if (e.deltaY < 0) { const h = this.pick(e.clientX, e.clientY); if (this.level === 1 && h?.kind === 'sec') this.go({ level: 2, pk: h.pk }); else if (this.level === 2 && h?.kind === 'slot') this.go({ level: 3, pk: this.pk, id: h.id }); else if (this.level === 1 && this.sel) this.go({ level: 2, pk: this.sel }); }
    else if (this.level > 1) this.back(); // wheel-out stops at the whole cell; closing stays on Esc / Tab / B
  }
  onClick(e) {
    const b = e.target.closest('[data-act],[data-pk],[data-id],[data-sock],[data-go]'); if (!b || !this.dom?.contains(b) || this.phase !== 'on') return; if (e.detail) b.blur?.();
    if (b.dataset.act === 'back') return this.back();
    if (b.dataset.act === 'install') return this.install(this.id);
    if (b.dataset.go) { const l = +b.dataset.go; if (l === 1) this.go({ level: 1 }); else if (l === 2 && this.pk) this.go({ level: 2, pk: this.pk }); return; }
    if (b.dataset.sock) { const [k, i] = b.dataset.sock.split(':'); this.cycleCart(k, +i); return; }
    if (b.dataset.pk) return this.go({ level: 2, pk: b.dataset.pk });
    if (b.dataset.id) { const sl = this.world.slots.get(b.dataset.id); if (sl) this.go({ level: 3, pk: sl.pk, id: sl.id }); }
  }

  // ---------------------------------------------------------------- input: keyboard + gamepad
  onKey(code, e) {
    if (!this.phase || this.phase === 'out' || !this.dom || e?.ctrlKey || e?.metaKey || e?.altKey) return;
    if (['Tab', 'Escape', 'Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(code)) e?.preventDefault?.();
    try { this.keys(code); } catch (err) { console.error('[genome] key', code, err); if (code === 'Tab' || code === 'KeyL' || code === 'Escape') this.close(); }
  }
  keys(code) {
    const hit = (c) => c === code;
    if (hit('Tab') || hit('KeyL')) return this.close();
    if (hit('Escape') || hit('Backspace')) return this.back();
    if (this.phase !== 'on') return;
    if (hit('KeyF') || hit('Home')) return this.go({ level: 1 });
    if (hit('KeyQ') || hit('KeyE') || hit('BracketLeft') || hit('BracketRight')) {
      const L = this.world.order, cur = L.indexOf(this.pk || this.sel), s = hit('KeyE') || hit('BracketRight') ? 1 : -1, pk = L[(cur + s + L.length) % L.length] || L[0];
      this.kbd = true; this.sel = pk; this.go({ level: 2, pk }); return;
    }
    if (this.pk === 'nucleus' && this.level === 2) { const d = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'].indexOf(code); if (d >= 0) { this.cycleCart(d < 3 ? 'active' : 'passive', d % 3); return; } }
    const dx = (hit('KeyD') || hit('ArrowRight')) - (hit('KeyA') || hit('ArrowLeft')), dy = (hit('KeyS') || hit('ArrowDown')) - (hit('KeyW') || hit('ArrowUp'));
    if (dx || dy) { this.kbd = true; this.navigate(dx, dy); return; }
    if (hit('Enter') || hit('Space') || hit('NumpadEnter')) { this.kbd = true; this.confirm(); }
  }
  confirm() {
    if (this.level === 1) { const pk = this.hover?.kind === 'sec' ? this.hover.pk : this.sel || this.world.order[0]; this.go({ level: 2, pk }); }
    else if (this.level === 2) { const id = this.hover?.kind === 'slot' ? this.hover.id : this.sel; const sl = this.world.slots.get(id); if (sl) this.go({ level: 3, pk: sl.pk, id }); }
    else this.install(this.id);
  }
  // spatial: the nearest section / component in the pressed screen direction
  navigate(dx, dy) {
    const W = this.world, cam = engine.camera, items = this.level === 1 ? [...W.sections.values()].map((s) => ({ k: s.pk, P: s.center })) : W.sections.get(this.pk).slots.map((s) => ({ k: s.id, P: s.world }));
    const curK = this.level === 3 ? this.id : this.sel, cur = items.find((i) => i.k === curK);
    if (!cur) { this.sel = items[0]?.k; this.sfx('ui_tick', { vol: 0.3 }); return; }
    const sp = (P) => { _v.copy(P).project(cam); return [_v.x * innerWidth, -_v.y * innerHeight]; }, c = sp(cur.P); let best = null, bs = Infinity;
    for (const it of items) { if (it === cur) continue; const p = sp(it.P), vx = p[0] - c[0], vy = p[1] - c[1], d = Math.hypot(vx, vy); if (d < 1) continue; const along = (vx * dx + vy * dy) / d; if (along < 0.35) continue; const s = d * (2.2 - along); if (s < bs) { bs = s; best = it; } }
    if (!best) { this.sfx('ui_error', { vol: 0.25 }); return; }
    this.sel = best.k; this.sfx('ui_tick', { vol: 0.35, pitch: 1.3 });
    if (this.level === 3) this.go({ level: 3, pk: this.pk, id: best.k }, false);
  }
  pad(dt) {
    let gp = null; try { for (const g of navigator.getGamepads?.() || []) if (g?.connected) { gp = g; break; } } catch {} if (!gp) { this.padOrb = false; return; }
    const b = (i) => !!gp.buttons[i]?.pressed, prev = this.padPrev || {}, now = {}, edge = (k, v) => { now[k] = v; return v && !prev[k]; };
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0, rx = gp.axes[2] || 0, ry = gp.axes[3] || 0, any = gp.buttons.some((q) => q.pressed) || Math.abs(ax) + Math.abs(ay) + Math.abs(rx) + Math.abs(ry) > 0.5;
    if (any && !this.padSeen) { this.padSeen = true; this.dirty = true; } if (any) this.kbd = true;
    if (edge('a', b(0))) this.keys('Enter'); if (edge('b', b(1))) this.keys('Escape'); if (edge('lb', b(4))) this.keys('KeyQ'); if (edge('rb', b(5))) this.keys('KeyE'); if (edge('st', b(9))) this.keys('Tab'); if (edge('y', b(3))) this.keys('KeyF');
    let dx = (b(15) ? 1 : 0) - (b(14) ? 1 : 0), dy = (b(13) ? 1 : 0) - (b(12) ? 1 : 0); if (!dx && !dy && Math.hypot(ax, ay) > 0.55) { if (Math.abs(ax) > Math.abs(ay)) dx = Math.sign(ax); else dy = Math.sign(ay); }
    const dk = dx || dy ? `${dx},${dy}` : ''; if (dk) { if (dk !== this.padDir) { this.padRep = 0.42; this.navigate(dx, dy); } else if ((this.padRep -= dt) <= 0) { this.padRep = 0.16; this.navigate(dx, dy); } } this.padDir = dk;
    this.padOrb = Math.hypot(rx, ry) > 0.2; if (this.padOrb) { this.orb.ty = Math.max(-0.5, Math.min(0.5, this.orb.ty - rx * dt * 1.2)); this.orb.tp = Math.max(-0.35, Math.min(0.35, this.orb.tp + ry * dt * 0.9)); }
    this.padPrev = now;
  }

  // ---------------------------------------------------------------- install / refuse / cues
  install(id) {
    const W = this.world, sl = W.slots.get(id); if (!sl || this.phase !== 'on' || sl.inst) return false;
    const st = W.stateOf(id); if (st !== 'ready' || !buyNode(sl.pk, id)) { this.refuse(id, W.stateOf(id)); return false; }
    if (this.level !== 3 || this.id !== id) this.go({ level: 3, pk: sl.pk, id }, false);
    W.install(id); this.sfx('gun_bolt', { vol: 0.7, pitch: 0.8 }); this.sfx('current_whoosh', { vol: 0.35, pitch: 1.6, delay: 0.1 });
    this.world.face?.set('determined', 1); this.exprT = 1.4; this.dirty = true; return true;
  }
  refuse(id, st) {
    this.world?.refuse(id); this.sfx('ui_error', { vol: 0.6 }); this.shake = Math.max(this.shake, 0.25);
    if (st === 'poor') { const n = this.world.slots.get(id)?.n; for (const k of MATS) if (n?.cost?.[k] && have(k) < n.cost[k]) { const p = this.mat[k]?.el; p?.classList.remove('short'); void p?.offsetWidth; p?.classList.add('short'); } }
    else if (st === 'sealed') this.sfx('wall_bonk', { vol: 0.4 });
    this.world.face?.set('sad', 0.8); this.exprT = 1; const a = this.demo?.actor; if (a) a.face.set('sad', 1);
  }
  cue(name, sl) {
    if (name === 'clamp') {
      this.sfx('gun_magin', { vol: 0.8, pitch: 0.75 }); this.sfx('hammer_smash', { vol: 0.35, pitch: 1.3, delay: 0.02 }); this.sfx('bubble', { vol: 0.4, pitch: 0.8, delay: 0.15 }); this.shake = Math.max(this.shake, 0.5);
      this.world.face?.set('joy', 1.6); this.exprT = 1.8; const a = this.demo?.actor; if (a) { a.flash = 0.8; a.squash?.(0.32); a.face.set('joy', 1.5); }
      this.dirty = true;
    } else if (name === 'done') { this.sfx('ui_upgrade'); this.sfx('sparkle', { vol: 0.5, delay: 0.05 }); this.dirty = true; void sl; }
    else if (name === 'unseal') { this.sfx('door', { vol: 0.7 }); this.sfx('alarm', { vol: 0.25 }); this.sfx('hammer_smash', { vol: 0.5, pitch: 0.7, delay: 0.3 }); this.shake = Math.max(this.shake, 0.6); this.dirty = true; }
  }
  // ---------------- mutation sockets (the nucleus's splice rack)
  loadCart(id, kind, i) {
    const d = MUTATIONS[id], sl = slots(); if (!d || d.type !== kind || i >= sl[kind]) { this.sfx('ui_error'); return; }
    equip(kind, i, id); this.sfx('mutation', { vol: 0.6 }); this.sfx('gun_shell_in', { vol: 0.4, delay: 0.05 }); this.world.face?.set('smug', 1.2); this.exprT = 1.3; this.shake = Math.max(this.shake, 0.15); this.dirty = true;
  }
  cycleCart(kind, i) { // steps a socket through the carried mutations of its kind, then empty
    const sl = slots(); if (i >= (sl[kind] || 0)) { this.sfx('ui_error', { vol: 0.6 }); return; }
    const owned = Object.keys(MUTATIONS).filter((m) => MUTATIONS[m].type === kind && (S.mutations?.[m]?.lv || 0) > 0); if (!owned.length) { this.sfx('ui_error', { vol: 0.6 }); return; }
    const cur = S.equipped?.[kind]?.[i], j = owned.indexOf(cur), nx = owned[j + 1];
    if (nx) this.loadCart(nx, kind, i); else this.eject(kind, i);
  }
  eject(kind, i) { if (!S.equipped?.[kind]?.[i]) return; S.equipped[kind][i] = null; bus.emit('equip'); this.sfx('gun_magout', { vol: 0.6 }); this.dirty = true; }
}
