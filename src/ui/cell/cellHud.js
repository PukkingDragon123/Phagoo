// PHAGOO's body console (top-left HUD), ported from Limbo Phobia's body rig (src/ui/body/bodyHud.ts) and rebuilt as a
// white blood cell's insides: a row of real 3D machines on a riveted sage console with a hazard rail, floating on springs.
//   NUCLEUS on a brass plinth (brain3d.js, violet chromatin): throbs on the cell's beat, bruises, cracks and sparks as the
//     membrane fails; reading GLU = glucose (what the genome spends).
//   MITOCHONDRIA engine (heart3d.js): beats faster with exertion (sprint / dash), stalls on a blow, its sight-tube is ATP.
//   CYTOPLASM tube (organs.js CytoTube): health. Level = masks with chip; ghost level drains after; gauge + nixie on the front.
//   VACUOLE jar (jar3d.js + VacJar): the vessel; engulfed germs drop through the hopper and dissolve; LYSO label.
//   GRANULE cartridge (organs.js Cartridge3D): the gun's magazine, rounds visible, pops on fire, lifts out on reload.
//   MEDIC POUCH (rig3d.js pack): click / the console front opens the loadout (bus 'loadout:open').
// Under it, the moodle tray (tray.js): poisoned, stunned, slowed, low membrane, shield broken, vessel ready, buffs.
// The stage renders on its own small WebGL canvas (stage.js PR / own) at a chunky unit size like Limbo's.
import * as THREE from 'three';
import { S, bus } from '../../game/state.js';
import audio from '../../audio/audio.js';
import { input } from '../../core/input.js';
import { BodyStage, Cubes, PR } from './stage.js';
import { Rig3D, SW, SH, CON_TOP, HEART_AT, PUMP_AT, JAR_AT, BRAIN_AT, CART_AT, LABEL_X } from './rig3d.js';
import { Heart3D } from './heart3d.js';
import { Brain3D } from './brain3d.js';
import { CON_H } from './lung3d.js';
import { Jar3D } from './jar3d.js';
import { HeartEngine } from './heartEngine.js';
import { MoodleTray } from './tray.js';
import { CytoTube, VacJar, Cartridge3D } from './organs.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const DASH_CD = 0.55, FOCUS_COST = 1 / 3;
const GERM = [0x8ee05a, 0x6fd0a0, 0xc8e060, 0xe0a050, 0xa0d040];
const MARGIN = 12;

export class CellHud {
  constructor(hud, parent) {
    this.hud = hud; this.t = 0; this.shown = true;
    const st = (this.st = new BodyStage()); st.own = true; st.uTint.value.set(1.14, 1.1, 1.04); st.uLight.value = 1.1;
    this.world = new THREE.Group(); st.scene.add(this.world);
    this.rig = new Rig3D(st); this.world.add(this.rig.pivot);
    const R = this.rig.inner;
    this.eng = new HeartEngine();
    this.nuc = new Brain3D(st); this.mito = new Heart3D(st); this.tube = new CytoTube(st); this.jarV = new Jar3D(st); this.cart = new Cartridge3D(st);
    this.vac = new VacJar();
    R.add(this.nuc.root, this.mito.root, this.tube.root, this.jarV.root, this.cart.root);
    this.nuc.root.position.set(BRAIN_AT[0], BRAIN_AT[1] + 3.2, 0);
    this.mito.root.position.set(HEART_AT[0], HEART_AT[1], 0); this.mito.root.scale.setScalar(1.08);
    this.tube.root.position.set(PUMP_AT[0], PUMP_AT[1], 0);
    this.jarV.root.position.set(JAR_AT[0], JAR_AT[1], 0);
    this.cart.root.position.set(CART_AT[0], CART_AT[1], 1);
    this.cubes = new Cubes(220, st.cubeMat); R.add(this.cubes.mesh);
    this.tray = new MoodleTray(6);
    // DOM: the WebGL canvas, the moodle tray canvas, the readings in Alagard
    this.cv = document.createElement('canvas'); this.cv.className = 'cell-cv'; parent.appendChild(this.cv);
    this.r = new THREE.WebGLRenderer({ canvas: this.cv, alpha: true, antialias: false, premultipliedAlpha: true, powerPreference: 'low-power' });
    this.r.setClearColor(0, 0); this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.cvT = document.createElement('canvas'); this.cvT.className = 'cell-tray'; parent.appendChild(this.cvT); this.gT = this.cvT.getContext('2d');
    const lab = (k) => { const d = document.createElement('div'); d.className = 'cell-lab ' + k; parent.appendChild(d); return d; };
    this.labs = { glu: lab('glu'), atp: lab('atp'), vac: lab('vac'), ammo: lab('ammo') }; this.labKey = {};
    this.v = new THREE.Vector3(); this.atp = 1; this.glu = S.glucose | 0; this.hover = null; this.lastMasks = null; this.engulfing = false; this.moodT = 0; this.sig = '';
    this.relayout();
    this._rs = () => this.relayout(); addEventListener('resize', this._rs);
    try { document.fonts?.load?.('16px Alagard').then(() => { this.tube.repaintType(); this.jarV.repaintType(); this.rig.repaintType(); this._dirty = true; }); } catch {}
    // pointer: poke the machines, click opens the loadout
    this._mv = (e) => this.onMove(e); this._dn = (e) => this.onDown(e);
    addEventListener('pointermove', this._mv, true); addEventListener('pointerdown', this._dn, true);
    this.unsub = [
      bus.on('mask:lost', (d) => { const k = clamp((d?.n || 1) / 2); this.eng.hit(0.5 + k * 0.5); this.mito.kick((Math.random() - 0.5) * 3 * (0.6 + k), 0.6 + k); this.rig.kick((Math.random() - 0.5) * 16 * (0.5 + k), -(10 + 14 * k), (Math.random() - 0.5) * 0.5); this.tube.kick(1 + k); this.jarV.kick(0.6 + k); this.twitch = 1; }),
      bus.on('mask:gain', () => { this.tube.sloshV += 6; this.rig.kick(0, 6, 0); }),
      bus.on('focus:start', () => { this.rig.kick(0, 3, 0); }),
      bus.on('focus:end', (d) => { if (d?.healed) { this.rig.kick(0, 8, 0); this.jarV.kick(0.6); } }),
      bus.on('gun:fire', () => { this.cart.fire(); this.rig.kick((Math.random() - 0.5) * 1.5, -1.5, 0); }),
      bus.on('digested', (d) => { const c = d?.def?.color ?? GERM[(Math.random() * GERM.length) | 0]; this.vac.gulp(typeof c === 'number' ? c : 0x8ee05a); this.jarV.kick(0.8); }),
      bus.on('glucose', (v) => { if (v > 0) this.nuc.spark?.(2, false); }),
      bus.on('bench', () => { this.rig.kick(0, 10, 0); }),
    ];
  }
  layout() { this.relayout(); }
  relayout() {
    const dpr = Math.min(2, devicePixelRatio || 1), VW = innerWidth, VH = innerHeight;
    const unitPx = Math.max(2, Math.round((VH * dpr) / 360));
    const css = Math.min(VW * 0.3, 760), k = Math.max(0.7, (css * dpr) / (SW * unitPx));
    const W = Math.round(SW * k), H = Math.round(SH * k);
    const x = MARGIN, y = MARGIN - Math.round(6 * k * unitPx / dpr);
    PR.dpr = dpr; this.k = k; this.world.scale.setScalar(k); this.st.layout(x, y, W, H, unitPx);
    const c = this.st.css; this.r.setPixelRatio(dpr); this.r.setSize(c.w, c.h, false);
    Object.assign(this.cv.style, { left: c.x + 'px', top: c.y + 'px', width: c.w + 'px', height: c.h + 'px' });
    this.u = Math.max(1, Math.round(k * unitPx * 0.8)) / dpr; // CSS px per tray pixel
    document.documentElement.style.setProperty('--cell-lab', (unitPx >= 3 ? 16 : 16) + 'px');
    this._dirty = true;
  }
  /** a rig point (inner space) on screen, CSS px */
  scr(x, y, z = 8) { this.v.set(x, y, z); this.rig.inner.localToWorld(this.v); return this.st.toScreen(this.v.x, this.v.y); }
  pickAt(cx, cy) {
    const c = this.st.css; if (cx < c.x || cy < c.y || cx > c.x + c.w || cy > c.y + c.h) return null;
    this.world.updateMatrixWorld(true);
    const hit = this.st.pick(cx, cy, [this.rig.conHit, this.rig.packHit, this.tube.hit, this.jarV.hit, this.mito.hit, this.cart.hit].filter(Boolean));
    if (!hit) return null;
    return hit.object === this.rig.packHit ? 'pack' : hit.object === this.cart.hit ? 'cart' : hit.object === this.tube.hit ? 'tube' : hit.object === this.jarV.hit ? 'jar' : hit.object === this.mito.hit ? 'mito' : 'con';
  }
  usable() { const g = this.hud.game; return this.shown && this.hud.visible && !g.paused && !g.cutscene && !g.loadoutOpen && !g.ui?.open; }
  onMove(e) {
    const h = this.usable() ? this.pickAt(e.clientX, e.clientY) : null;
    if (h !== this.hover) { this.hover = h; document.body.classList.toggle('cell-hover', !!h); if (h) sfx('ui_hover', { vol: 0.3 }); }
  }
  onDown(e) {
    if (!this.usable() || e.button !== 0) return; const h = this.pickAt(e.clientX, e.clientY); if (!h) return;
    e.preventDefault(); e.stopPropagation();
    this.st.toStage(e.clientX, e.clientY, this.v); this.rig.poke(this.v.x / this.k, this.v.y / this.k, 1.2);
    if (h === 'jar') this.jarV.kick(1); if (h === 'tube') this.tube.kick(0.3); if (h === 'mito') this.mito.kick(1.2, 0.3);
    sfx('ui_click'); bus.emit('loadout:open');
  }
  moodles(P) {
    const L = [], m = P.masks ?? 5, sh = P.shield;
    if (!P.dead && m <= 1) L.push({ key: 'lowmask', level: 4, name: 'Membrane failing' });
    if (P.poison > 0) L.push({ key: 'poison', level: P.poison > 3 ? 3 : 2, name: 'Poisoned' });
    if (P.stun > 0) L.push({ key: 'stun', level: 3, name: 'Stunned' });
    if (P.slowT > 0) L.push({ key: 'slow', level: 2, name: 'Slowed' });
    if (P.hurtT > 0 && m <= 2) L.push({ key: 'inflamed', level: 2, name: 'Inflamed' });
    if (sh?.broken) L.push({ key: 'shield', level: 3, name: 'Shield broken' });
    if (P.engulf) L.push({ key: 'engulf', level: 1, good: true, name: 'Engulfing' });
    if (P.focusing) L.push({ key: 'focus', level: 1, good: true, name: 'Focusing' });
    else if ((P.vessel ?? 0) >= FOCUS_COST - 1e-4 && m < (P.maxMasks ?? 5)) L.push({ key: 'vessel', level: 1, good: true, name: 'Vessel ready' });
    if (P.boostT > 0) L.push({ key: 'boost', level: 1, good: true, name: 'Adrenaline' });
    if (P.bulkT > 0) L.push({ key: 'bulk', level: 1, good: true, name: 'Bulked up' });
    return L;
  }
  update(dt, P) {
    if (!P) return; this.t += dt;
    const dead = !!P.dead, maxM = Math.max(1, P.maxMasks ?? 5), masks = clamp(P.masks ?? 0, 0, 99);
    const hp01 = clamp((P.hp ?? masks * 20) / (P.maxHp || maxM * 20));
    // ATP: spent by a dash, burned by sprinting, refilled at rest
    const sprint = !!(P.moveDir && (P.moveDir[0] || P.moveDir[1]) && (input.key('ShiftLeft') || input.key('ShiftRight')));
    const dashK = clamp(1 - (P.dashCd || 0) / DASH_CD);
    this.atp = clamp(Math.min(this.atp + dt * (sprint ? -0.05 : 0.6), 0.25 + 0.75 * dashK));
    if ((P.dashing || 0) > 0) this.atp = Math.min(this.atp, 0.3);
    const exert = (P.dashing || 0) > 0 ? 1 : sprint ? 0.7 : Math.hypot(P.vx || 0, P.vy || 0) > 1 ? 0.3 : 0;
    // the cell's beat
    this.twitch = Math.max(0, (this.twitch || 0) - dt * 2);
    const bpm = dead ? 0 : 66 + exert * 60 + (masks <= 1 ? 30 : 0) + (1 - this.atp) * 20;
    this.eng.update(dt, hp01 * 100, bpm, 0, dead);
    const sanity = dead ? 0 : 40 + hp01 * 60;
    const vit = { sanityShown: sanity, heart: this.eng, twitch: this.twitch };
    this.rig.update(dt, dead);
    this.nuc.update(dt, { body: { dead } }, vit, this.hover === 'con');
    const fake = { body: { health: this.atp * 100, blood: 100, dead, allInjuries: () => [], injuryBleed: () => 0 } };
    this.mito.update(dt, fake, this.eng);
    this.mito.fluidMat.uniforms.uMul.value.set(1.15, 0.84, 0.3);
    for (const c of this.mito.cracks) c.mesh.visible = hp01 * 100 < c.th;
    const g = P.gun;
    this.tube.upd(dt, { hp01, masks, maxMasks: maxM, dead, focusing: !!P.focusing, canFocus: !dead && (P.vessel ?? 0) >= FOCUS_COST - 1e-4 && masks < maxM });
    // the vacuole: germs drop through the hopper when an engulf starts
    const eng = !!P.engulf; if (eng && !this.engulfing) { const c = GERM[(Math.random() * GERM.length) | 0]; this.vac.bite(c, 0.8, false); sfx('squelch', { vol: 0.25 }); } this.engulfing = eng;
    const ready = (P.vessel ?? 0) >= FOCUS_COST - 1e-4;
    if (this.vac.step(dt, P.vessel ?? 0, ready) === 'gurgle') this.jarV.kick(0.4);
    this.jarV.update(dt, this.vac, { body: this.vac.body });
    this.cart.upd(dt, { mag: g?.mag ?? 0, magMax: g?.magMax ?? 12, reloading: !!g?.reloading, reloadP: g?.reloadP ?? 0 });
    // the moodle tray
    this.moodT -= dt; if (this.moodT <= 0) { this.moodT = 0.15; this.tray.sync(this.moodles(P), !this._trayInit); this._trayInit = true; }
    this.tray.update(dt);
    for (const e of this.tray.events) sfx(e === 'in' ? 'ui_tick' : e === 'out' ? 'tick' : 'ui_hover', { vol: 0.25 }); this.tray.events.length = 0;
    // cubes (sparks, drips, specks, rounds)
    this.world.updateMatrixWorld(true);
    const C = this.cubes; C.begin(); this.mito.cubes(C); this.nuc.cubes(C); this.tube.cubes(C); this.jarV.cubes(C, this.vac); this.cart.cubes(C); C.end();
    this.st.fade = this.hud.visible ? 1 : 0;
    this.render(P);
  }
  render(P) {
    if (!this.hud.visible) return;
    this.st.render(this.r);
    // tray
    const T = this.tray; T.draw(null);
    if (this.cvT.width !== T.W || this.cvT.height !== T.H) { this.cvT.width = T.W; this.cvT.height = T.H; }
    this.gT.putImageData(T.pix.img, 0, 0);
    const c = this.st.css, ty = c.y + c.h - 2, u = this.u;
    const tt = `translate(${Math.round(c.x + 18)}px, ${Math.round(ty)}px)`;
    if (this.cvT.style.transform !== tt) { this.cvT.style.transform = tt; this.cvT.style.width = T.W * u + 'px'; this.cvT.style.height = T.H * u + 'px'; }
    this.labels(P);
  }
  labels(P) {
    const g = P.gun, y = CON_TOP - CON_H / 2 + 0.6;
    const vals = { glu: S.glucose | 0, atp: Math.round(this.atp * 100), vac: Math.round(clamp(P.vessel ?? 0) * 100), ammo: g ? (g.reloading ? '..' : g.mag | 0) : '-' };
    const at = {}; for (const k in vals) at[k] = this.scr(LABEL_X[k], y);
    const words = at.atp.x - at.glu.x >= 70;
    for (const k in vals) {
      const el = this.labs[k], v = vals[k];
      const low = k === 'ammo' ? (v === 0 ? 'crit' : g && v <= Math.ceil((g.magMax || 12) * 0.25) ? 'low' : '') : k === 'atp' && v < 30 ? 'low' : '';
      const name = { glu: 'GLU', atp: 'ATP', vac: 'VAC', ammo: '' }[k];
      const html = (words && name ? name + ' ' : '') + `<b class="${low}">${v}</b>`;
      if (this.labKey[k] !== html) { this.labKey[k] = html; el.innerHTML = html; }
      const s = at[k], t = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -50%)`;
      if (el.style.transform !== t) el.style.transform = t;
      el.classList.toggle('hot', this.hover === 'con' || this.hover === 'pack');
    }
  }
  dispose() {
    this.unsub.forEach((f) => f()); removeEventListener('resize', this._rs); removeEventListener('pointermove', this._mv, true); removeEventListener('pointerdown', this._dn, true);
    document.body.classList.remove('cell-hover'); this.r.dispose(); this.cv.remove(); this.cvT.remove(); Object.values(this.labs).forEach((l) => l.remove());
  }
}
