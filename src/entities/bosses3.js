// Chapter III–VII bosses: real pathogens / pathologies as low-poly enemy generals. Every attack is telegraphed on the
// play plane (warn shader from boss.js) and mirrors the real biology (see ENEMIES[type].bio):
//   RETROVIRAX  (HIV)            gp120 spike LANCE, capsid DARTS, HIJACKS T-cells, ANTIGENIC DRIFT (bullet-proof, punch it), reverse-transcription spiral
//   AUREUS      (MRSA)           coagulase CLOT PLATES, Protein-A SHIELD (bats bullets back), GRAPE-SHOT clusters, leukocidin PORE RING, abscess minions
//   MEROSOMA    (malaria, liver) merosome SACS that burst into merozoites, red-cell ROSETTE shields, synchronized FEVER countdown burst
//   VEGETOR     (endocarditis)   valve LEAFLET SLAMS on the beat, septic EMBOLI down blood lanes, FIBRIN NET, tachycardia
//   MALIGNUS    (metastatic tumour) invasion TENDRILS, ANGIOGENESIS feeder vessels that heal it, crab minions, "don't-eat-me" CLOAK
//                (only a phase dash rips it), METASTASIS seeds
// Phases at 66% / 33% (roar + brief invulnerability, never a cheap hit). Heavy hits pass masks: 2.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { ENEMIES, BOSSES } from '../game/data.js';
import { part, partInPlace } from '../gfx/assets.js';
import { upgradeMaterial } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { particles } from '../gfx/particles.js';
import { shockwave } from '../gfx/fx.js';
import { engine } from '../core/engine.js';
import { clamp, damp, rand, TAU, angDiff, pick } from '../core/math.js';
import { cachedGear, enemyHat, epaulettes, medals, eyepatch } from '../gfx/gear.js';
import { warnRect, warnArc, warnCircle } from './boss.js';
import { telegraph } from './germs.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.5, transparent: !!o.opacity, opacity: o.opacity ?? 1, flatShading: true, emissive: new THREE.Color(o.emissive ?? 0), emissiveIntensity: o.ei ?? 0 });
const gear = (key, f, s, p = [0, 0, 0], r = [0, 0, 0]) => { const g = cachedGear(key, f); g.scale.setScalar(s); g.position.set(...p); g.rotation.set(...r); return g; };
function segD(px, py, x0, y0, x1, y1) { const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1e-6, t = clamp(((px - x0) * dx + (py - y0) * dy) / l2); return Math.hypot(px - x0 - dx * t, py - y0 - dy * t); }
const fibo = (n, f) => { for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; f(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), i); } };

export class Boss3 extends Entity {
  constructor(game, x, y, type) {
    const def = ENEMIES[type], cfg = BOSSES[type] || {}; super(game, x, y, def.r);
    Object.assign(this, { def, cfg, type, name: cfg.name, title: cfg.title, team: 'enemy', isBoss: true, variant: null, mass: 60, drag: 4, flowK: 0, home: [x, y], t: 0, phase: 1, active: false, atkCd: 2, act: null, wait: 0, stunT: 0, hitSq: 0, us: [], warns: [], minions: [], plates: [], lastAct: null, speedK: 1, voice: 'boss' });
    this.maxHp = this.hp = def.hp; this.dmg = def.dmg; this.headH = this.r * 1.05; this.root = new THREE.Group(); this.obj.add(this.root);
    this.K = KINDS[type]; this.K.build(this); game.scene.add(this.obj); this.sync();
  }
  // ---- shared bits ----
  prep(o, op = {}) { o.traverse((c) => { if (c.isMesh) { const a = c.material.opacity; c.material = upgradeMaterial(c.material, { rough: op.rough ?? 0.4, wobble: op.wobble ?? 0.02, sheen: op.sheen ?? 0xfff0d8, opacity: a < 1 ? a : 1 }); c.material.flatShading = true; if (a < 1) { c.material.transparent = true; c.material.depthWrite = false; } /* upgraded mats keep alpha in uOpacity: test the source opacity */ c.castShadow = true; this.us.push(c.material.userData.u); } }); return o; }
  addFace(size, o = {}, pos = [0, 0, 0]) { this.face = new Face({ size: 256, germ: true, eyeSize: 1.2, eyeGap: 1.2, brows: true, browThick: 1.5, ink: '#120804', ...o }); this.face.set('evil'); const fm = faceDecal(this.face, size, 1.05); fm.position.set(...pos); this.root.add(fm); this.faceMesh = fm; return fm; }
  flash(k = 1) { for (const u of this.us) u.uFlash.value = Math.max(u.uFlash.value, k); }
  lane(x, y, ang, len, w, dur, col = 0xff3a3a) { return telegraph(this, warnRect(this.game.scene, x, y, ang, len, w), dur, col); }
  circ(x, y, r, dur, col = 0xff3a3a) { return telegraph(this, warnCircle(this.game.scene, x, y, r), dur, col); }
  arc(x, y, r0, r1, a0, a1, dur, col = 0xff3a3a) { return telegraph(this, warnArc(this.game.scene, x, y, r0, r1, a0, a1), dur, col); }
  shoot(a, sp, o = {}) { const x = o.x ?? this.x + Math.cos(a) * this.r * 0.9, y = o.y ?? this.y + Math.sin(a) * this.r * 0.9; return this.game.spawnProjectile(this, x, y, Math.cos(a) * sp, Math.sin(a) * sp, { dmg: this.dmg * 0.6, r: 0.3, life: 3, ...o }); }
  hitP(test, h = {}) { const P = this.game.player; if (!P || P.dead || !test(P)) return false; return P.takeHit({ dmg: this.dmg, kx: P.x - this.x, ky: P.y - this.y, knock: 12, from: [this.x, this.y], ...h }, this) !== false; }
  aimP() { const P = this.game.player; return Math.atan2(P.y - this.y, P.x - this.x); }
  roar(pitch = 0.8) { this.face?.set('angry', 1.2); this.hitSq = 0.35; this.game.sfx('roar', { pitch, vol: 0.8 }); engine.shake(0.5); shockwave(this.game.scene, this.x, this.y, this.r, this.r + 6, 0.7, 0xfff0d0); this.game.blastRBC(this.x, this.y, 12, 70); }
  bark(t) { this.game.bark?.(this, t, { expr: 'evil', life: 2.4 }); }
  alive_minions() { this.minions = this.minions.filter((m) => m.alive); return this.minions; }
  cancelAct() { this.act = null; this.wait = 0; this.K.cancel?.(this); for (const w of [...this.warns]) { w.parent?.remove(w); } this.warns.length = 0; this.atkCd = Math.max(this.atkCd, 1); }
  // ---- loop ----
  update(dt) {
    const g = this.game, P = g.player; this.t += dt; this.dt = dt; this.face?.update(dt); this.stunT = Math.max(0, this.stunT - dt); this.invT = Math.max(0, (this.invT || 0) - dt);
    for (const u of this.us) { u.uTime.value += dt; u.uFlash.value = damp(u.uFlash.value, 0, 10, dt); }
    const fight = this.active && !g.cutscene && P && !P.dead;
    if (fight && this.stunT <= 0) {
      if (this.act) { if ((this.wait -= dt) <= 0) { const r = this.act.next(); if (r.done) { this.act = null; this.atkCd = rand(0.9, 1.5) / this.speedK; } else this.wait = r.value ?? 0; } }
      else { this.atkCd -= dt; this.K.idle?.(this, dt); if (this.atkCd <= 0) { const n = this.pick(); this.lastAct = n; this.act = this.K.acts[n](this); this.wait = 0; } }
      if (this.dist(P) < this.r + P.r * 0.75 && !this.noContact) P.takeHit({ dmg: this.dmg * 0.6, masks: 1, kx: P.x - this.x, ky: P.y - this.y, knock: 14, from: [this.x, this.y] }, this);
    } else if (!fight) { if (this.act) this.cancelAct(); if (!this.dead) { this.vx += (this.home[0] - this.x) * dt * 1.2; this.vy += (this.home[1] - this.y) * dt * 1.2; } }
    this.K.tick?.(this, dt, fight);
    this.physics(dt); this.x = clamp(this.x, this.r * 0.6, g.room.W - this.r * 0.6); this.y = clamp(this.y, this.r * 0.6, g.room.H - this.r * 0.6);
    this.hitSq = damp(this.hitSq, 0, 6, dt); const sq = 1 + this.hitSq + Math.sin(this.t * 1.8) * 0.025;
    this.root.scale.set(sq, 2 - sq, 1); this.root.position.set(this.stunT > 0 ? Math.sin(this.t * 60) * 0.08 : 0, Math.sin(this.t * 1.1) * 0.2, 0);
    this.K.anim?.(this, dt); this.sync();
  }
  pick() {
    const L = this.K.pick(this).filter(([n]) => n !== this.lastAct); let tot = 0; for (const [, w] of L) tot += w; let r = Math.random() * tot;
    for (const [n, w] of L) if ((r -= w) <= 0) return n; return L[0][0];
  }
  takeHit(h, src) {
    if (!this.alive || this.dead) return false;
    if (!this.active || this.invT > 0) { if (h.type === 'punch' || engine.time - (this._clk || 0) > 0.3) { this._clk = engine.time; this.game.sfx('shield_block', { pitch: 0.6, vol: 0.5 }); } return false; }
    const r = this.K.guard?.(this, h, src); if (r === false || r === true) return r; if (r) h = r;
    const fx = h.from?.[0] ?? src?.x ?? this.x - 5, fy = h.from?.[1] ?? src?.y ?? this.y, a = Math.atan2(fy - this.y, fx - this.x); let dmg = h.dmg;
    let plate = null; if (h.type !== 'poison') { let best = 0.75; for (const p of this.plates) if (p.alive) { const d = Math.abs(angDiff(a, p.ang + (this.root.rotation.z || 0))); if (d < best) { best = d; plate = p; } } }
    if (plate) {
      plate.hp -= dmg * (h.breaker ? 3 : h.heavy ? 1.5 : 1); plate.m.traverse((c) => c.material?.userData?.u && (c.material.userData.u.uFlash.value = 1)); plate.shake = 0.25;
      if (engine.time - (this._pc || 0) > 0.12) { this._pc = engine.time; this.game.sfx('shield_block', { pitch: rand(0.55, 0.7), vol: 0.6 }); }
      dmg *= 0.15; if (plate.hp <= 0) this.breakPlate(plate);
    } else this.flash();
    this.hp -= dmg; this.hitSq = Math.max(this.hitSq, 0.06 + Math.min(0.2, dmg / 140)); this.game.damageNumber(this.x + Math.cos(a) * this.r, this.y + Math.sin(a) * this.r, Math.max(1, dmg), h.heavy);
    if (h.heavy && h.charge > 0.8 && !plate) { this.stunT = Math.max(this.stunT, 0.2); this.face?.set('hurt', 0.4); }
    const th = this.phase === 1 ? 0.66 : this.phase === 2 ? 0.33 : -1;
    if (th > 0 && this.hp <= this.maxHp * th) { this.hp = this.maxHp * th; this.nextPhase(); }
    else if (this.hp <= 0) this.defeat();
    return true;
  }
  breakPlate(p) {
    p.alive = false; const g = this.game, wp = new THREE.Vector3(); p.m.getWorldPosition(wp); p.m.parent?.remove(p.m);
    g.sfx('shield_break', { pitch: 0.6 }); g.sfx('boss_hurt'); engine.freeze(0.12); engine.shake(0.5); particles.burst('shard', wp.x, wp.y, 18, { speed: [4, 11], life: 0.8, size: 0.45, color: p.col ?? 0xf0e4c0, spin: true });
    shockwave(g.scene, wp.x, wp.y, 0.3, 3.5, 0.4, 0xfff0c0); g.floatText(wp.x, wp.y + 1, p.label || 'ARMOR SHATTERED!', '#ffe08a', { big: true }); this.hp -= 40; this.stunT = 0.8; this.face?.set('hurt', 1);
    if (this.act) this.cancelAct();
  }
  nextPhase() {
    this.phase++; this.cancelAct(); this.invT = 1.6; this.stunT = 0.5; this.speedK = this.phase === 2 ? 1.2 : 1.4; this.atkCd = 1.6;
    this.roar(0.7); engine.freeze(0.2); this.game.hud?.flash?.('#fff0d8', 0.25); this.K.phase?.(this, this.phase); this.game.onBossPhase?.(this, this.phase);
  }
  defeat() {
    if (this.dead) return; this.dead = true; this.hp = 0; this.active = false; this.cancelAct(); this.face?.set('dizzy');
    for (const m of this.minions) if (m.alive) (m.die ? m.die() : this.game.removeEntity(m));
    this.game.sfx('boss_hurt', { pitch: 0.6 }); engine.freeze(0.35); engine.shake(1); engine.timeScale = 0.3; setTimeout(() => (engine.timeScale = 1), 900);
    shockwave(this.game.scene, this.x, this.y, this.r, this.r + 10, 1, 0xffffff); this.game.hud?.bossBar(null); this.K.defeat?.(this);
    this.game.onBossDefeated?.(this);
  }
  // final pop (called by chapter3 after the defeat beat)
  burst() {
    const g = this.game; g.sfx('explosion_big'); g.sfx('enemy_die', { pitch: 0.5 }); engine.shake(1); for (let i = 0; i < 3; i++) shockwave(g.scene, this.x, this.y, this.r * 0.5, this.r + 4 + i * 3, 0.6 + i * 0.2, 0xfff4e0);
    particles.burst('splat', this.x, this.y, 40, { speed: [4, 14], life: 1, size: 0.7, color: this.K.gore ?? 0xf0e0c0 }); particles.burst('sparkle', this.x, this.y, 30, { add: true, speed: [3, 10], life: 1, size: 0.5, color: 0xfff4d8 });
    g.dropGlucose(this.x, this.y, this.def.glucose); g.removeEntity(this);
  }
  sync() { this.obj.position.set(this.x, this.y, -0.2); }
  onRemove() { this.cancelAct(); this.K.dispose?.(this); }
  dispose() { this.cancelAct(); this.K.dispose?.(this); this.obj.parent?.remove(this.obj); }
}
// -------- helper entities --------
// RBC rosette shield (Merosoma) / feeder vessel (Malignus): targets that block or heal
class Orbiter extends Entity {
  constructor(game, boss, i, n) { super(game, boss.x, boss.y, 0.55); Object.assign(this, { boss, i, n, team: 'enemy', hp: 18, maxHp: 18, solid: false, flowK: 0, t: 0, def: { digest: 0 } });
    const m = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.2, 5, 8), std(0xd02a30)); const fill = new THREE.Mesh(new THREE.CircleGeometry(0.4, 8), std(0xb01e28)); m.add(fill); this.m = m; m.material = upgradeMaterial(m.material, { sheen: 0xffb0b0 }); this.u = m.material.userData.u; this.obj.add(m); game.scene.add(this.obj); }
  update(dt) { this.t += dt; const b = this.boss; if (!b.alive || b.dead) return this.game.removeEntity(this); const a = this.t * 1.1 + (this.i / this.n) * TAU, R = b.r + 1.4; this.x = b.x + Math.cos(a) * R; this.y = b.y + Math.sin(a) * R; this.m.rotation.set(0.4, this.t * 2, 0); this.u.uFlash.value = damp(this.u.uFlash.value, 0, 10, dt); this.sync(); }
  takeHit(h) { this.hp -= h.type === 'punch' ? h.dmg * 2 : h.dmg; this.u.uFlash.value = 1; this.game.sfx('enemy_hit', { pitch: 1.4, vol: 0.4 }); if (this.hp <= 0) { particles.burst('splat', this.x, this.y, 10, { speed: [2, 6], life: 0.5, size: 0.35, color: 0xd02a30 }); this.game.removeEntity(this); } return true; }
  die() { this.game.removeEntity(this); }
}
class Vessel extends Entity {
  constructor(game, boss, ax, ay) { super(game, (ax + boss.x) / 2, (ay + boss.y) / 2, 0.45); Object.assign(this, { boss, ax, ay, team: 'enemy', hp: 70, maxHp: 70, solid: false, flowK: 0, t: 0, def: { digest: 0 }, isVessel: true });
    this.mat = upgradeMaterial(std(0xb83a3a), { sheen: 0xff9090, wobble: 0.06 }); this.u = this.mat.userData.u; this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, 1, 6, 6), this.mat); game.scene.add(this.mesh); this.grow = 0; }
  seg() { return [this.ax, this.ay, this.boss.x, this.boss.y]; }
  blocks(e) { const [x0, y0, x1, y1] = this.seg(), dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1, t = clamp(((e.x - x0) * dx + (e.y - y0) * dy) / l2); return [x0 + dx * t, y0 + dy * t, this.r]; }
  update(dt) { this.t += dt; const b = this.boss; if (!b.alive || b.dead) return this.game.removeEntity(this); this.grow = Math.min(1, this.grow + dt * 1.5); const [x0, y0, x1, y1] = this.seg(), ex = x0 + (x1 - x0) * this.grow, ey = y0 + (y1 - y0) * this.grow, L = Math.hypot(ex - x0, ey - y0);
    this.mesh.position.set((x0 + ex) / 2, (y0 + ey) / 2, -0.4); this.mesh.scale.set(1 + Math.sin(this.t * 8) * 0.08, Math.max(0.01, L), 1); this.mesh.rotation.z = Math.atan2(ey - y0, ex - x0) - Math.PI / 2; this.u.uFlash.value = damp(this.u.uFlash.value, 0, 10, dt); this.u.uTime.value += dt;
    const P = this.game.player; if (P) { const B = this.blocks(P); this.x = B[0]; this.y = B[1]; }
    if (this.grow >= 1 && Math.random() < dt * 8) particles.spawn('blood', { x: x0 + (x1 - x0) * Math.random(), y: y0 + (y1 - y0) * Math.random(), life: 0.4, size: 0.22, color: 0xd03030 }); }
  takeHit(h) { this.hp -= h.dmg * (h.type === 'punch' ? 1.6 : 1); this.u.uFlash.value = 1; if (this.hp <= 0) { this.game.sfx('membrane_tear', { pitch: 0.7 }); particles.burst('blood', this.x, this.y, 16, { speed: [2, 7], life: 0.6, size: 0.4, color: 0xd03030 }); this.game.floatText(this.x, this.y + 1, 'VESSEL CUT!', '#ffd0b0'); this.game.removeEntity(this); } return true; }
  onRemove() { this.mesh.parent?.remove(this.mesh); }
  die() { this.game.removeEntity(this); }
}

// ===================================================================================================
const KINDS = {
  // ------------------------------ RETROVIRAX (HIV) ------------------------------
  boss_hiv: {
    gore: 0xf0e4c8,
    build(b) {
      const R = b.r, g = new THREE.Group(); b.root.add(g); b.body = g;
      const env = new THREE.Mesh(new THREE.IcosahedronGeometry(R * 0.92, 1), std(0xf0e6cc, { opacity: 0.46 })); g.add(env); b.env = env;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(R * 0.42, R * 1.25, 7, 1), std(0xd8902c)); cap.rotation.z = -0.5; cap.position.set(-R * 0.1, -R * 0.1, -0.1); g.add(cap); b.capsid = cap;
      for (const s of [-1, 1]) { const rna = new THREE.Mesh(new THREE.TorusKnotGeometry(R * 0.12, R * 0.025, 24, 4, 2, 3), std(0xe84a3a)); rna.position.set(s * 0.15, 0, -0.1); g.add(rna); }
      const stalk = new THREE.CylinderGeometry(0.07, 0.09, R * 0.2, 4), knob = new THREE.IcosahedronGeometry(0.16, 0);
      fibo(20, (n) => { const s = new THREE.Mesh(stalk, std(0xb8c0a8)); s.position.copy(n).multiplyScalar(R * 0.98); s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n); g.add(s); for (let k = 0; k < 3; k++) { const kn = new THREE.Mesh(knob, std(0x8ab0a0)); const off = new THREE.Vector3(Math.cos(k * 2.1), 0, Math.sin(k * 2.1)).multiplyScalar(0.1).applyQuaternion(s.quaternion); kn.position.copy(n).multiplyScalar(R * 1.1).add(off); g.add(kn); } });
      b.prep(g, { wobble: 0.025, sheen: 0xfff4dc });
      b.addFace(R * 1.5, { ink: '#1a1004', cheeks: '#c88a40' }, [0, -0.1, R * 0.55]);
      // the TURNCOAT: a stolen T-cell helmet + general's epaulettes
      g.add(gear('b3:hiv:helm', (M) => enemyHat('helmet', M, { color: 0x3a4a6e, band: 0x1e2638, emblem: 'skull' }), R * 0.95));
      g.add(gear('b3:ep', (M) => epaulettes(M, { el: 0.4, az: 1.2 }), R * 1.05));
    },
    pick(b) { const L = [['lance', 3], ['darts', 2.6]]; if (b.phase >= 2) L.push(['hijack', b.alive_minions().length < 2 ? 1.6 : 0.01], ['drift', b.driftT > 0 ? 0.01 : 1.6]); if (b.phase >= 3) L.push(['rt', 2.2]); return L; },
    idle(b, dt) { const P = b.game.player, hx = clamp(P.x + Math.sin(b.t * 0.5) * 7, b.r + 1, b.game.room.W - b.r - 1), hy = clamp(P.y + 3 + Math.cos(b.t * 0.7) * 2, b.r + 1, b.game.room.H - b.r - 1); b.vx += (hx - b.x) * dt * 0.8; b.vy += (hy - b.y) * dt * 0.8; },
    acts: {
      *lance(b) { // gp120 spike lance: aim (lane), lunge through it (2 masks)
        const n = b.phase >= 3 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const a = b.aimP(), L = 17; b.face.set('evil'); b.game.sfx('enemy_alert', { pitch: 0.5 }); b.lane(b.x, b.y, a, L, b.r * 1.7, 0.8 / b.speedK + 0.15, 0xff4a3a); b.laneA = a;
          for (let t = 0; t < 0.95 / b.speedK; t += b.dt || 0.016) { b.vx *= 0.8; b.vy *= 0.8; b.hitSq = -0.12; yield 0; }
          b.game.sfx('dash', { pitch: 0.5 }); let hit = false;
          for (let t = 0; t < 0.62; t += b.dt || 0.016) { b.vx = Math.cos(a) * 28; b.vy = Math.sin(a) * 28; if (!hit) hit = b.hitP((P) => Math.hypot(P.x - b.x, P.y - b.y) < b.r + P.r, { masks: 2, heavy: true, knock: 16, kx: Math.cos(a), ky: Math.sin(a) }); if (Math.random() < 0.7) particles.spawn('speed', { x: b.x - Math.cos(a) * b.r, y: b.y - Math.sin(a) * b.r + rand(-1, 1), life: 0.2, size: 1.4, rot: a, color: 0xfff0d0, alpha: 0.7, drag: 0 }); if (b.onWall && t > 0.1) { engine.shake(0.4); b.game.sfx('wall_bonk', { pitch: 0.5 }); break; } yield 0; }
          b.vx *= 0.2; b.vy *= 0.2; yield 0.35;
        }
      },
      *darts(b) { // capsid cone darts: flash, then a fan
        const n = b.phase >= 2 ? 7 : 5, a = b.aimP(); b.flash(0.6); b.game.sfx('charge_release', { pitch: 0.6, vol: 0.6 }); particles.spawn('exclaim', { x: b.x, y: b.y + b.r + 0.6, life: 0.6, size: 0.9 });
        b.arc(b.x, b.y, b.r, b.r + 5, a - 0.6, a + 0.6, 0.6, 0xffa040); yield 0.62;
        for (let i = 0; i < n; i++) b.shoot(a + (i - (n - 1) / 2) * 0.18, 9.5, { kind: 'core', r: 0.28 }); b.game.sfx('boss_spit', { pitch: 1.3 }); b.hitSq = 0.3; yield 0.5;
      },
      *hijack(b) { // real: HIV infects CD4 T-helpers — your squad turns on you
        b.roar(1.2); b.bark('Your little soldiers? MINE now.'); b.game.hud?.radio('Sgt. Cee-Dee Four', 'Squad, NO! Hold the line... something\'s in my head...', 4);
        const P = b.game.player, pts = [[P.x - 7, P.y + 3], [P.x + 7, P.y - 2]].map(([x, y]) => b.game.shadeSpot({ x, y })); for (const [x, y] of pts) { b.circ(x, y, 1.4, 0.8, 0x9ad8ff); }
        yield 0.85; for (const [x, y] of pts) { const e = b.game.spawnEnemy('tcell_x', x, y, { sight: 30, hpMul: 0.7 }); e.aggro = true; b.minions.push(e); particles.burst('ring', x, y, 1, { life: 0.4, size: 0.5, size1: 3, color: 0xd8f0ff }); }
        yield 0.6;
      },
      *drift(b) { // antigenic drift: re-coats its envelope, bullets slide off for a while — punch it
        b.game.floatText(b.x, b.y + b.r + 1, 'ANTIGENIC DRIFT! Bullets won\'t stick. PUNCH!', '#ffe0a0', { big: true }); b.game.sfx('bulk_up', { pitch: 1.3 }); b.driftT = 5; yield 0.4;
      },
      *rt(b) { // reverse transcription: spins and sprays a double RNA spiral
        b.game.sfx('charge_release', { pitch: 0.4 }); b.circ(b.x, b.y, b.r + 7, 0.8, 0xffd040); for (let t = 0; t < 0.8; t += b.dt || 0.016) { b.vx *= 0.8; b.vy *= 0.8; b.root.rotation.z += (b.dt || 0.016) * 8; yield 0; }
        for (let t = 0, k = 0; t < 2.4; t += 0.12, k++) { const a = k * 0.42; for (const s of [0, Math.PI]) b.shoot(a + s, 7, { kind: 'rna', r: 0.24, life: 2.6 }); b.game.sfx('poison_spit', { pitch: 1.6, vol: 0.3 }); yield 0.12; }
        b.root.rotation.z = 0;
      },
    },
    tick(b, dt) { b.driftT = Math.max(0, (b.driftT || 0) - dt); const k = b.driftT > 0 ? 1 : 0; b.env.material.userData.u && (b.env.material.userData.u.uGlow.value = k * (0.3 + Math.sin(b.t * 10) * 0.15)); if (k) { b.env.material.userData.u?.uGlowC.value.set(0x9ad8ff); b.invuln = true; } else b.invuln = false; },
    guard(b, h) { if (b.driftT > 0) { if (h.type === 'punch') return { ...h, dmg: h.dmg * 1.3 }; return false; } },
    anim(b, dt) { b.body.rotation.y += dt * 0.25; b.capsid.rotation.y += dt * 0.8; },
    phase(b, n) { if (n === 2) b.bark('You think you can kill what keeps CHANGING?'); else b.bark('I am IN your DNA now!'); },
  },
  // ------------------------------ AUREUS (MRSA) ------------------------------
  boss_mrsa: {
    gore: 0xf0d070,
    build(b) {
      const R = b.r, g = new THREE.Group(); b.root.add(g); b.body = g;
      const cocci = [[0, 0, 0, 0.62], [0.55, 0.32, -0.1, 0.45], [-0.55, 0.3, -0.05, 0.47], [0.35, -0.5, 0, 0.44], [-0.4, -0.48, -0.1, 0.43], [0.05, 0.62, -0.2, 0.4], [0.72, -0.12, -0.3, 0.36], [-0.75, -0.05, -0.3, 0.37], [0, -0.1, -0.55, 0.5]];
      for (const [x, y, z, s] of cocci) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R * s, 1), std(s > 0.5 ? 0xe8b838 : 0xd8a838)); m.position.set(x * R, y * R, z * R); g.add(m); }
      b.prep(g, { wobble: 0.03, sheen: 0xfff0b0 });
      // coagulase clot plates (dark fibrin slabs) — HUD armor pips
      [0.5, 2.3, 3.9, 5.5].forEach((ang, i) => { const p = new THREE.Mesh(new THREE.DodecahedronGeometry(R * 0.36, 0), std(0x8a2a26, { rough: 0.7 })); p.scale.set(1, 0.6, 0.9); p.position.set(Math.cos(ang) * R * 0.95, Math.sin(ang) * R * 0.95, R * 0.25); p.rotation.z = ang; b.root.add(p); b.prep(p, { sheen: 0xff9a80 }); b.plates.push({ m: p, ang, hp: 90, alive: true, col: 0x8a2a26, label: 'CLOT PLATE CRACKED!' }); });
      // Protein A shield: a golden arc that turns to face you
      const sh = new THREE.Mesh(new THREE.RingGeometry(R * 1.25, R * 1.45, 18, 1, -0.75, 1.5), new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })); sh.position.z = 0.4; b.obj.add(sh); b.shield = sh;
      b.addFace(R * 1.15, { ink: '#2a1a02', cheeks: '#e89a3a' }, [0, 0.05, R * 0.66]);
      g.add(gear('b3:mrsa:cap', (M) => enemyHat('peaked', M, { color: 0x6a5420, band: 0xe8c050, emblem: 'star' }), R * 0.72, [0, R * 0.18, 0]));
      g.add(gear('b3:medals5', (M) => medals(M, { n: 5, az: 0.7, el: -0.2 }), R * 0.65));
    },
    pick(b) { const L = [['grape', 2.6], ['pore', 2.2], ['shield', b.shieldT > 0 ? 0.01 : 1.8], ['roll', 2]]; if (b.phase >= 2) L.push(['abscess', b.alive_minions().length < 3 ? 1.5 : 0.01]); return L; },
    idle(b, dt) { const P = b.game.player, hx = clamp(b.home[0] + Math.sin(b.t * 0.4) * 6, b.r + 1, b.game.room.W - b.r - 1), hy = clamp(b.home[1] + (P.y - b.home[1]) * 0.4, b.r + 1, b.game.room.H - b.r - 1); b.vx += (hx - b.x) * dt; b.vy += (hy - b.y) * dt; },
    acts: {
      *grape(b) { // grape-shot: lob clusters at marked spots; each bursts into cocci
        const P = b.game.player, n = b.phase >= 3 ? 4 : 3, spots = []; for (let i = 0; i < n; i++) spots.push([clamp(P.x + (i - (n - 1) / 2) * 3.2 + rand(-0.6, 0.6), 2, b.game.room.W - 2), clamp(P.y + rand(-1.6, 1.6), 2, b.game.room.H - 2)]);
        for (const [x, y] of spots) b.circ(x, y, 1.7, 0.95, 0xffb040); b.game.sfx('boss_spit', { pitch: 0.8 }); b.hitSq = 0.3; yield 0.95;
        for (const [x, y] of spots) { b.game.sfx('explosion_big', { pitch: 1.6, vol: 0.4 }); particles.burst('splat', x, y, 10, { speed: [2, 6], life: 0.5, size: 0.4, color: 0xe8b838 }); if (b.hitP((P) => Math.hypot(P.x - x, P.y - y) < 1.7 + P.r * 0.5, { dmg: b.dmg * 0.8, knock: 12, from: [x, y], kx: b.game.player.x - x, ky: b.game.player.y - y })) {} for (let k = 0; k < 4; k++) b.shoot(k * TAU / 4 + 0.4, 5, { x, y, kind: 'pus', r: 0.22, life: 1.2 }); }
        yield 0.4;
      },
      *pore(b) { // leukocidin: an expanding pore ring with a gap — stand in the gap or dash through
        const gapA = b.aimP() + rand(-0.6, 0.6), gw = 0.55; b.game.floatText(b.x, b.y + b.r + 1, 'LEUKOCIDIN!', '#ffe08a'); b.game.sfx('enemy_alert', { pitch: 0.6 });
        b.arc(b.x, b.y, b.r + 0.5, b.r + 10, gapA + gw, gapA + TAU - gw, 1.0, 0xff5040); yield 1.0;
        const cx = b.x, cy = b.y, ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48, 1, gapA + gw, TAU - gw * 2), new THREE.MeshBasicMaterial({ color: 0xfff0c0, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })); ring.position.set(cx, cy, 0.3); b.game.scene.add(ring); b.warns.push(ring);
        let hit = false; b.game.sfx('shockwave', { pitch: 0.7 });
        for (let r = b.r; r < b.r + 14; r += 13 * (b.dt || 0.016)) { ring.scale.setScalar(r); const P = b.game.player, d = Math.hypot(P.x - cx, P.y - cy), a = Math.atan2(P.y - cy, P.x - cx); if (!hit && Math.abs(d - r) < 0.7 + P.r * 0.5 && Math.abs(angDiff(a, gapA)) > gw * 0.8) hit = b.hitP(() => true, { masks: 1, from: [cx, cy] }); ring.material.opacity = 0.8 * (1 - (r - b.r) / 14); yield 0; }
        ring.parent?.remove(ring); ring.geometry.dispose();
        if (b.phase >= 3) yield* KINDS.boss_mrsa.acts.grape(b);
      },
      *shield(b) { b.game.sfx('shield_up', { pitch: 0.6 }); b.game.floatText(b.x, b.y + b.r + 1, 'PROTEIN A! Flank it or punch!', '#ffe08a'); b.shieldT = 4.5; yield 0.5; },
      *roll(b) { // bowls itself along a marked lane
        const a = b.aimP(); b.lane(b.x, b.y, a, 15, b.r * 1.9, 0.85, 0xff4a3a); b.game.sfx('crab_skitter', { pitch: 0.5 }); for (let t = 0; t < 0.9; t += b.dt || 0.016) { b.vx *= 0.8; b.vy *= 0.8; b.body.rotation.z += (b.dt || 0.016) * 6; yield 0; }
        let hit = false; for (let t = 0; t < 0.7; t += b.dt || 0.016) { b.vx = Math.cos(a) * 20; b.vy = Math.sin(a) * 20; b.body.rotation.z -= (b.dt || 0.016) * 14 * Math.sign(Math.cos(a) || 1); if (!hit) hit = b.hitP((P) => Math.hypot(P.x - b.x, P.y - b.y) < b.r + P.r, { masks: 2, heavy: true, knock: 16 }); if (b.onWall && t > 0.1) { engine.shake(0.5); b.game.sfx('boss_slam', { pitch: 1.2 }); b.stunT = 0.9; break; } yield 0; }
        b.vx *= 0.2; b.vy *= 0.2; yield 0.3;
      },
      *abscess(b) { b.roar(1); b.bark('Pus, my pretties! PUS!'); const pts = [[b.x - b.r - 1.5, b.y + 1], [b.x + b.r + 1.5, b.y - 1]].map(([x, y]) => b.game.shadeSpot({ x, y })); for (const [x, y] of pts) b.circ(x, y, 1.2, 0.7, 0xf0d070); yield 0.7; for (const [x, y] of pts) { const e = b.game.spawnEnemy('staph', x, y, { sight: 30 }); e.aggro = true; b.minions.push(e); particles.burst('splat', x, y, 12, { speed: [2, 6], life: 0.5, size: 0.4, color: 0xf0e090 }); } yield 0.4; },
    },
    tick(b, dt) { b.shieldT = Math.max(0, (b.shieldT || 0) - dt); const P = b.game.player; if (P) b.shieldA = (b.shieldA ?? 0) + angDiff(b.shieldA ?? 0, Math.atan2(P.y - b.y, P.x - b.x)) * Math.min(1, dt * 2.2); b.shield.rotation.z = b.shieldA ?? 0; b.shield.material.opacity = damp(b.shield.material.opacity, b.shieldT > 0 ? 0.55 + Math.sin(b.t * 12) * 0.1 : 0, 8, dt); },
    guard(b, h, src) { // Protein A binds antibodies backwards: bullets from the shielded side bounce back at you
      if (b.shieldT > 0 && h.type !== 'punch') { const a = Math.atan2((h.from?.[1] ?? b.y) - b.y, (h.from?.[0] ?? b.x) - b.x); if (Math.abs(angDiff(a, b.shieldA)) < 0.8) { if (Math.random() < 0.3) b.shoot(a + rand(-0.15, 0.15), 10, { kind: 'pus', r: 0.2, dmg: b.dmg * 0.4 }); particles.impact?.(b.x + Math.cos(a) * b.r * 1.3, b.y + Math.sin(a) * b.r * 1.3, a, 0.6, 0xffe08a); if (engine.time - (b._dfl || 0) > 0.5) { b._dfl = engine.time; b.game.floatText(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r + 0.6, 'DEFLECTED', '#ffe08a'); } return false; } }
      if (b.shieldT > 0 && h.type === 'punch' && h.heavy) { b.shieldT = 0; b.game.sfx('shield_break'); b.game.floatText(b.x, b.y + b.r, 'SHIELD BROKEN!', '#ffe08a', { big: true }); b.stunT = 0.6; }
    },
    anim(b, dt) { b.body.rotation.y = Math.sin(b.t * 0.6) * 0.3; for (const p of b.plates) if (p.alive && p.shake > 0) { p.shake -= dt; p.m.position.x += Math.sin(b.t * 80) * 0.03; } },
    phase(b, n) { b.bark(n === 2 ? 'Methicillin? Penicillin? I EAT antibiotics for breakfast!' : 'You will NOT drain my abscess!'); },
  },
  // ------------------------------ MEROSOMA (Plasmodium liver stage) ------------------------------
  boss_malaria: {
    gore: 0xf4c8b8,
    build(b) {
      const R = b.r, g = new THREE.Group(); b.root.add(g); b.body = g;
      const cell = new THREE.Mesh(new THREE.DodecahedronGeometry(R * 0.95, 0), std(0xd8a088, { opacity: 0.7 })); g.add(cell); b.cell = cell;
      const nuc = new THREE.Mesh(new THREE.IcosahedronGeometry(R * 0.22, 1), std(0x8a5a48)); nuc.position.set(-R * 0.3, R * 0.2, 0); g.add(nuc);
      b.mero = []; const mz = new THREE.IcosahedronGeometry(R * 0.09, 0); for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(mz, std(0xf8d0c0)); m.position.set(rand(-0.6, 0.6) * R, rand(-0.6, 0.6) * R, rand(-0.3, 0.3) * R); g.add(m); b.mero.push(m); }
      b.prep(g, { wobble: 0.04, sheen: 0xffe0d0 });
      [0.3, 2.4, 4.4].forEach((ang) => { const p = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.42, R * 0.42, 0.3, 6), std(0xc07a62, { rough: 0.6 })); p.rotation.x = Math.PI / 2; p.position.set(Math.cos(ang) * R * 0.9, Math.sin(ang) * R * 0.9, R * 0.3); p.rotation.y = ang; b.root.add(p); b.prep(p, { sheen: 0xffc0a0 }); b.plates.push({ m: p, ang, hp: 100, alive: true, col: 0xc07a62, label: 'HEPATOCYTE WALL TORN!' }); });
      b.addFace(R * 1.2, { ink: '#2a0c06', cheeks: '#e07050' }, [R * 0.1, -R * 0.05, R * 0.66]);
      g.add(gear('b3:mal:cap', (M) => enemyHat('officer', M, { color: 0x5a3020, emblem: 'biohazard' }), R * 0.62, [0, R * 0.3, 0]));
    },
    pick(b) { const L = [['sacs', 2.6], ['fever', b.phase >= 2 ? 2.4 : 1.6], ['rosette', b.orbs?.filter((o) => o.alive).length ? 0.01 : 1.6]]; if (b.phase >= 3) L.push(['swarm', 1.8]); return L; },
    idle(b, dt) { const W = b.game.room.W, H = b.game.room.H, hx = W / 2 + Math.sin(b.t * 0.35) * W * 0.28, hy = H / 2 + Math.sin(b.t * 0.5) * H * 0.2; b.vx += (hx - b.x) * dt * 0.7; b.vy += (hy - b.y) * dt * 0.7; },
    acts: {
      *sacs(b) { // merosome sacs bud off, land on marked spots, burst into merozoites
        const P = b.game.player, n = b.phase >= 2 ? 3 : 2; const spots = []; for (let i = 0; i < n; i++) spots.push([clamp(P.x + rand(-4, 4), 2, b.game.room.W - 2), clamp(P.y + rand(-3, 3), 2, b.game.room.H - 2)]);
        for (const [x, y] of spots) b.circ(x, y, 1.5, 1.1, 0xffa060); b.game.sfx('bubble', { pitch: 0.6 }); b.hitSq = 0.35; yield 1.1;
        for (const [x, y] of spots) { b.game.sfx('splash', { pitch: 1.2 }); particles.burst('bubble', x, y, 12, { speed: [2, 5], life: 0.5, size: 0.4, color: 0xf8d0c0 }); b.hitP((P) => Math.hypot(P.x - x, P.y - y) < 1.5 + P.r * 0.5, { dmg: b.dmg * 0.8, from: [x, y] }); for (let k = 0; k < 5; k++) b.shoot(k * TAU / 5 + rand(0, 1), 3.6, { x, y, kind: 'merozoite', r: 0.2, life: 2.6, homing: false }); }
        yield 0.5;
      },
      *fever(b) { // synchronized rupture: 3-2-1 countdown, then a radial wave with gaps (the malaria fever paroxysm)
        b.vx *= 0.2; b.vy *= 0.2; b.game.floatText(b.x, b.y + b.r + 1.2, 'FEVER CYCLE', '#ffb080', { big: true });
        const gaps = [rand(0, TAU)]; gaps.push(gaps[0] + Math.PI + rand(-0.6, 0.6)); if (b.phase < 3) gaps.push(gaps[0] + Math.PI / 2 + rand(-0.3, 0.3));
        for (const ga of gaps) b.arc(b.x, b.y, b.r + 0.5, b.r + 3, ga - 0.32, ga + 0.32, 1.5, 0x9ad8a0);
        for (const c of ['3', '2', '1']) { b.game.floatText(b.x, b.y + b.r + 0.4, c, '#ffd0b0', { big: true }); b.game.sfx('heartbeat', { pitch: 1.2 }); b.flash(0.4); b.hitSq = 0.25; yield 0.5; }
        const waves = b.phase >= 2 ? 2 : 1; for (let w = 0; w < waves; w++) { const N = 30; for (let i = 0; i < N; i++) { const a = (i / N) * TAU + w * 0.1; if (gaps.some((g) => Math.abs(angDiff(a, g)) < 0.3)) continue; b.shoot(a, 6.5, { kind: 'merozoite', r: 0.24, life: 3 }); } b.game.sfx('explosion_big', { pitch: 1.4, vol: 0.5 }); engine.shake(0.4); yield 0.45; }
        yield 0.4;
      },
      *rosette(b) { // infected cells glue healthy red cells around themselves as shields
        b.game.floatText(b.x, b.y + b.r + 1, 'ROSETTING!', '#ffb0a0'); b.game.sfx('bubble', { pitch: 0.5 }); yield 0.5; b.orbs = []; const n = b.phase >= 2 ? 8 : 6;
        for (let i = 0; i < n; i++) { const o = b.game.add(new Orbiter(b.game, b, i, n)); b.orbs.push(o); b.minions.push(o); } yield 0.4;
      },
      *swarm(b) { const a0 = b.aimP(); b.lane(b.x, b.y, a0, 14, 3, 0.7, 0xffa060); yield 0.7; for (let i = 0; i < 12; i++) { b.shoot(a0 + rand(-0.35, 0.35), rand(7, 10), { kind: 'merozoite', r: 0.2, life: 2 }); yield 0.05; } },
    },
    guard(b, h, src) { // rosette shields soak bullets aimed through them
      if (h.type === 'bullet' && b.orbs?.some((o) => o.alive)) { const fx = h.from?.[0] ?? b.x, fy = h.from?.[1] ?? b.y; const blk = b.orbs.find((o) => o.alive && segD(o.x, o.y, fx, fy, b.x, b.y) < 0.8); if (blk) { blk.takeHit(h); return false; } }
    },
    anim(b, dt) { b.body.rotation.y += dt * 0.2; b.mero.forEach((m, i) => { m.position.x += Math.sin(b.t * 3 + i) * dt * 0.2; m.position.y += Math.cos(b.t * 2.6 + i) * dt * 0.2; }); },
    phase(b, n) { b.bark(n === 2 ? 'Every forty-eight hours... the FEVER returns!' : 'Ten thousand of me! TEN THOUSAND!'); },
  },
  // ------------------------------ VEGETOR (infective endocarditis) ------------------------------
  boss_vegetor: {
    gore: 0xe8c8b0,
    build(b) {
      const R = b.r, g = new THREE.Group(); b.root.add(g); b.body = g;
      for (let i = 0; i < 14; i++) { const a = rand(0, TAU), d = rand(0, 0.55) * R; const m = new THREE.Mesh(new THREE.IcosahedronGeometry(R * rand(0.28, 0.5), 1), std(pick([0xe8c8b0, 0xdcb8a0, 0xf0d4c0]))); m.position.set(Math.cos(a) * d, Math.sin(a) * d, rand(-0.3, 0.3) * R); g.add(m); }
      const dot = new THREE.IcosahedronGeometry(0.12, 0); for (let i = 0; i < 30; i++) { const m = new THREE.Mesh(dot, std(0x9a4a3a)); const n = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(0, 1)).normalize().multiplyScalar(R * 0.78); m.position.copy(n); g.add(m); }
      b.prep(g, { wobble: 0.04, sheen: 0xfff0e0 });
      [1.2, 3.2, 5.1].forEach((ang) => { const p = new THREE.Mesh(new THREE.IcosahedronGeometry(R * 0.32, 0), std(0xf6ecdc, { rough: 0.8 })); p.scale.set(1.2, 0.7, 0.8); p.position.set(Math.cos(ang) * R * 0.95, Math.sin(ang) * R * 0.95, R * 0.25); b.root.add(p); b.prep(p, { sheen: 0xffffff }); b.plates.push({ m: p, ang, hp: 110, alive: true, col: 0xf6ecdc, label: 'FIBRIN CRUST BROKEN!' }); });
      b.addFace(R * 1.2, { ink: '#200a06', cheeks: '#d87060' }, [0, 0, R * 0.7]);
      g.add(gear('b3:veg:beret', (M) => enemyHat('beret', M, { color: 0x4a2a22, emblem: 'skull' }), R * 0.78, [0, R * 0.12, 0])); g.add(gear('b3:veg:patch', (M) => eyepatch(M), R * 0.8));
      // the valve leaflets (arena props, not part of the boss body): top & bottom cusps that slam on the beat
      const W = b.game.room.W, H = b.game.room.H; b.leaf = [];
      for (const s of [1, -1]) { const lg = new THREE.Group(); lg.position.set(W * 0.42, s > 0 ? H - 1.5 : 1.5, -0.6); const m = new THREE.Mesh(new THREE.ConeGeometry(2.2, W * 0.62, 5, 1), upgradeMaterial(std(0xf4e6d6), { sheen: 0xffffff, wobble: 0.02 })); m.rotation.z = Math.PI / 2; m.scale.set(1, 1, 0.35); m.position.x = 0; lg.add(m); b.game.scene.add(lg); b.leaf.push({ g: lg, s, k: 0, y0: lg.position.y }); b.us.push(m.material.userData.u); }
    },
    pick(b) { const L = [['slam', 2.8], ['emboli', 2.4], ['net', 1.8]]; if (b.phase >= 3) L.push(['storm', 2]); return L; },
    idle(b, dt) { const P = b.game.player, hx = b.home[0] + Math.sin(b.t * 0.6) * 2, hy = clamp(b.home[1] + (P.y - b.home[1]) * 0.5, b.r + 1, b.game.room.H - b.r - 1); b.vx += (hx - b.x) * dt * 1.2; b.vy += (hy - b.y) * dt * 1.2; },
    beat(b) { const bpm = b.game.bpm || 84; return 60 / bpm; },
    acts: {
      *slam(b) { // leaflets slam shut on the next beat: marked band, then CLAP
        const P = b.game.player, H = b.game.room.H, W = b.game.room.W, top = P.y > H / 2, n = b.phase >= 3 ? 2 : 1, beat = KINDS.boss_vegetor.beat(b);
        for (let k = 0; k < n; k++) { const t2 = k ? !top : top, y0 = t2 ? H * 0.52 : 0, h = H * 0.48; b.lane(1, y0 + h / 2, 0, W * 0.78, h, beat * 1.5, 0xff4a3a); b.game.sfx('heartbeat', { pitch: 0.8 }); yield beat * 1.5;
          const L = b.leaf.find((l) => (l.s > 0) === t2); L.k = 1; b.game.sfx('boss_slam', { pitch: 0.8 }); engine.shake(0.6); b.hitP((P) => P.x < W * 0.8 && (t2 ? P.y > y0 : P.y < y0 + h), { masks: 2, heavy: true, knock: 14, kx: 0, ky: t2 ? -1 : 1, from: [P.x, t2 ? H : 0] }); yield beat * 0.6; L.k = 0; }
        yield 0.3;
      },
      *emboli(b) { // septic emboli break off and ride the blood lanes
        const H = b.game.room.H, n = b.phase >= 2 ? 3 : 2, lanes = []; for (let i = 0; i < n; i++) lanes.push(clamp(b.game.player.y + (i - (n - 1) / 2) * 3.2 + rand(-0.5, 0.5), 1.5, H - 1.5));
        for (const y of lanes) b.lane(b.x - b.r, y, Math.PI, b.game.room.W, 1.6, 0.9, 0xffa040); b.game.sfx('membrane_tear', { pitch: 0.6 }); b.hitSq = 0.4; yield 0.9;
        for (const y of lanes) b.shoot(Math.PI, 11, { x: b.x - b.r, y, kind: 'embolus', r: 0.55, life: 3.5, dmg: b.dmg * 0.8 }); b.game.sfx('boss_spit', { pitch: 0.6 }); yield 0.5;
      },
      *net(b) { const a = b.aimP(); b.flash(0.5); b.lane(b.x, b.y, a, 12, 2.4, 0.6, 0xf0e0c0); yield 0.6; const p = b.shoot(a, 7, { kind: 'fibrin', r: 0.7, life: 2.4, slow: 2.2, dmg: b.dmg * 0.5 }); p.mesh.scale.set(1.4, 1.4, 0.4); b.game.sfx('stretch', { pitch: 0.7 }); yield 0.4; },
      *storm(b) { b.roar(1.1); for (let i = 0; i < 5; i++) { const y = rand(1.5, b.game.room.H - 1.5); b.lane(b.x - b.r, y, Math.PI, b.game.room.W, 1.4, 0.7, 0xffa040); yield 0.25; ((yy) => setTimeout(() => { if (b.alive && !b.dead) b.shoot(Math.PI, 12, { x: b.x - b.r, y: yy, kind: 'embolus', r: 0.5, life: 3.5, dmg: b.dmg * 0.8 }); }, 450))(y); } yield 0.8; },
    },
    tick(b, dt) { for (const L of b.leaf) { const t = L.k; L.cur = damp(L.cur ?? 0, t, t ? 30 : 6, dt); const H = b.game.room.H; L.g.position.y = L.y0 - L.s * L.cur * (H * 0.36); L.g.rotation.z = -L.s * 0.1 * Math.sin(b.t * 2); } },
    anim(b, dt) { const bt = (engine.time * (b.game.bpm || 84) / 60) % 1, beat = Math.pow(1 - bt, 5); b.body.scale.setScalar(1 + beat * 0.06); },
    phase(b, n) { if (n === 2) { b.game.bpm = 118; b.bark('Feel that? TACHYCARDIA!'); } else { b.game.bpm = 140; b.bark('I will clog this valve FOREVER!'); } },
    cancel(b) { for (const L of b.leaf || []) L.k = 0; },
    defeat(b) { b.game.bpm = 84; for (const L of b.leaf) L.k = 0; },
    dispose(b) { for (const L of b.leaf || []) L.g.parent?.remove(L.g); },
  },
  // ------------------------------ MALIGNUS (metastatic tumour) ------------------------------
  boss_malignus: {
    gore: 0x6a2030,
    build(b) {
      const R = b.r, g = new THREE.Group(); b.root.add(g); b.body = g;
      const m = part('cancer', 'cancer', () => new THREE.Mesh(new THREE.IcosahedronGeometry(4, 1), new THREE.MeshStandardMaterial({ color: 0x3a1420 }))); m.scale.setScalar(R / 4); g.add(m);
      m.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { emissive: 0x701820, emissiveIntensity: 0.35, wobble: 0.06, sheen: 0x8a4a50 }); c.material.flatShading = true; b.us.push(c.material.userData.u); } });
      b.tendrils = []; for (let i = 1; i <= 6; i++) { const t = partInPlace('cancer', 'tendril_' + i); if (t) { t.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { emissive: 0x701820, emissiveIntensity: 0.3, wobble: 0.08 }); b.us.push(c.material.userData.u); } }); t.position.multiplyScalar(R / 4); t.scale.setScalar(R / 4); g.add(t); b.tendrils.push(t); } }
      for (const u of b.us) { u.uTintC.value.set(0x3a1018); u.uTintA.value = 0.25; }
      b.addFace(R * 1.5, { ink: '#000000', eyeSize: 1.4 }, [0, 0, R * 0.8]);
      g.add(gear('b3:mal:crown', (M) => enemyHat('peaked', M, { color: 0x18121a, band: 0xd8b040, emblem: 'skull' }), R * 0.85, [0, R * 0.22, 0]));
      g.add(gear('b3:ep', (M) => epaulettes(M, { el: 0.4, az: 1.2 }), R * 1.05)); g.add(gear('b3:medals5', (M) => medals(M, { n: 5, az: 0.7, el: -0.2 }), R * 0.95));
      // "don't eat me" cloak (PD-L1): a shimmering bubble only a phase dash can rip
      const ck = new THREE.Mesh(new THREE.IcosahedronGeometry(R * 1.35, 2), std(0xe8e0f0, { opacity: 0.0 })); ck.material.depthWrite = false; b.obj.add(ck); b.cloak = ck;
      b.light = new THREE.PointLight(0xffb090, 6, 12, 2); b.light.position.set(0, 0, 3); b.obj.add(b.light);
    },
    pick(b) { const L = [['tendrils', 3], ['crabs', b.alive_minions().filter((m) => m.type === 'crab').length < 2 ? 1.4 : 0.01], ['vessels', b.vessels?.some((v) => v.alive) ? 0.01 : 1.6]]; if (b.phase >= 2) L.push(['cloak', b.cloakOn ? 0.01 : 1.8], ['gaze', 1.6]); if (b.phase >= 3) L.push(['metastasis', 2]); return L; },
    idle(b, dt) { const P = b.game.player, hx = clamp(b.home[0] + Math.sin(b.t * 0.3) * 6, b.r + 2, b.game.room.W - b.r - 2), hy = clamp(b.home[1] + (P.y - b.home[1]) * 0.3, b.r + 1, b.game.room.H - b.r - 1); b.vx += (hx - b.x) * dt * 0.8; b.vy += (hy - b.y) * dt * 0.8; },
    acts: {
      *tendrils(b) { // invasion: roots burst out of the walls along marked lanes
        const P = b.game.player, W = b.game.room.W, H = b.game.room.H, n = b.phase >= 2 ? 4 : 3, L = [];
        for (let i = 0; i < n; i++) { const side = i % 4, x = side === 0 ? 0.5 : side === 1 ? W - 0.5 : clamp(P.x + rand(-6, 6), 2, W - 2), y = side === 2 ? 0.5 : side === 3 ? H - 0.5 : clamp(P.y + rand(-3, 3), 2, H - 2); const a = Math.atan2(P.y + rand(-1.5, 1.5) - y, P.x + rand(-1.5, 1.5) - x); L.push({ x, y, a, len: 20 }); b.lane(x, y, a, 20, 1.3, 1.0, 0xff3a3a); }
        b.game.sfx('enemy_alert', { pitch: 0.4 }); yield 1.0;
        const meshes = L.map((l) => { const m = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1, 5), upgradeMaterial(std(0x4a1820), { emissive: 0xa02028, emissiveIntensity: 0.6, wobble: 0.08 })); m.position.set(l.x, l.y, 0); m.rotation.z = l.a - Math.PI / 2; b.game.scene.add(m); b.warns.push(m); return m; });
        b.game.sfx('membrane_tear', { pitch: 0.5 }); engine.shake(0.5); let hit = false;
        for (let t = 0; t < 0.9; t += b.dt || 0.016) { const k = Math.min(1, t / 0.18); L.forEach((l, i) => { const len = l.len * k, m = meshes[i]; m.scale.set(1, len, 1); m.position.set(l.x + Math.cos(l.a) * len / 2, l.y + Math.sin(l.a) * len / 2, 0); if (!hit) hit = b.hitP((P) => segD(P.x, P.y, l.x, l.y, l.x + Math.cos(l.a) * len, l.y + Math.sin(l.a) * len) < 0.6 + P.r * 0.7, { masks: 1, from: [l.x, l.y], kx: -Math.sin(l.a), ky: Math.cos(l.a) }); }); yield 0; }
        for (const m of meshes) { m.parent?.remove(m); m.geometry.dispose(); } yield 0.3;
      },
      *vessels(b) { // angiogenesis: grows feeder vessels from the walls — cut them or he heals
        b.game.floatText(b.x, b.y + b.r + 1.2, 'ANGIOGENESIS! Cut the vessels!', '#ffb0a0', { big: true }); b.game.sfx('heartbeat', { pitch: 0.6 }); const W = b.game.room.W, H = b.game.room.H;
        const anchors = [[1, H * 0.8], [W - 1, H * 0.2], [W * 0.5, 0.8]].slice(0, b.phase >= 2 ? 3 : 2); for (const [x, y] of anchors) b.lane(x, y, Math.atan2(b.y - y, b.x - x), Math.hypot(b.x - x, b.y - y), 1, 0.8, 0xffa060); yield 0.8;
        b.vessels = anchors.map(([x, y]) => { const v = b.game.add(new Vessel(b.game, b, x, y)); b.minions.push(v); return v; }); yield 0.4;
      },
      *crabs(b) { b.roar(1.2); const pts = [[b.x - b.r - 2, b.y], [b.x + b.r + 2, b.y]].map(([x, y]) => b.game.shadeSpot({ x, y })); for (const [x, y] of pts) b.circ(x, y, 1.3, 0.8, 0xff5050); yield 0.8; for (const [x, y] of pts) { const e = b.game.spawnEnemy('crab', x, y, { sight: 30, hpMul: 0.8 }); e.aggro = true; b.minions.push(e); } yield 0.3; },
      *cloak(b) { b.cloakOn = true; b.game.floatText(b.x, b.y + b.r + 1.4, '"DON\'T EAT ME" SIGNAL! Phase-dash THROUGH it!', '#e8e0f0', { big: true }); b.game.sfx('shield_up', { pitch: 0.5 }); yield 0.6; },
      *gaze(b) { // a sweeping stare beam: marked arc, then the sweep
        const a0 = b.aimP() - 1.1, a1 = a0 + 2.2; b.arc(b.x, b.y, b.r, b.r + 16, a0, a1, 0.9, 0xff4040); b.face.set('evil'); b.game.sfx('charge_release', { pitch: 0.4 }); yield 0.9;
        const beam = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.6), new THREE.MeshBasicMaterial({ color: 0xffb0a0, transparent: true, opacity: 0.7, depthWrite: false })); beam.geometry.translate(0.5, 0, 0); beam.scale.x = 16; beam.position.set(b.x, b.y, 0.4); b.game.scene.add(beam); b.warns.push(beam);
        let hit = false; for (let t = 0; t < 0.8; t += b.dt || 0.016) { const a = a0 + (a1 - a0) * (t / 0.8); beam.rotation.z = a; beam.position.set(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r, 0.4); if (!hit) hit = b.hitP((P) => segD(P.x, P.y, b.x, b.y, b.x + Math.cos(a) * (b.r + 16), b.y + Math.sin(a) * (b.r + 16)) < 0.35 + P.r * 0.7, { masks: 1 }); yield 0; }
        beam.parent?.remove(beam); beam.geometry.dispose();
      },
      *metastasis(b) { b.bark('I am EVERYWHERE!'); for (let i = 0; i < 8; i++) b.shoot((i / 8) * TAU + rand(-0.1, 0.1), 6, { kind: 'tar', r: 0.4, life: 2.2, col: 0x5a1a24 }); b.game.sfx('boss_spit', { pitch: 0.6 }); yield 0.6; yield* KINDS.boss_malignus.acts.crabs(b); },
    },
    tick(b, dt, fight) {
      const vs = (b.vessels || []).filter((v) => v.alive && v.grow >= 1); if (fight && vs.length && b.hp < b.maxHp) { const th = b.phase === 1 ? b.maxHp * 0.66 : b.phase === 2 ? b.maxHp * 0.33 : 0; b.hp = Math.min(b.hp + b.maxHp * 0.012 * vs.length * dt, b.phase === 1 ? b.maxHp : th + (b.maxHp * 0.33)); if (Math.random() < dt * 4) particles.spawn('heart', { x: b.x + rand(-1, 1) * b.r, y: b.y + b.r, vy: 1, life: 0.5, size: 0.4, color: 0xff6060 }); }
      const P = b.game.player; b.cloak.material.opacity = damp(b.cloak.material.opacity, b.cloakOn ? 0.32 + Math.sin(b.t * 6) * 0.06 : 0, 6, dt); b.invuln = !!b.cloakOn;
      if (b.cloakOn && P?.phasing && Math.hypot(P.x - b.x, P.y - b.y) < b.r * 1.35 + P.r) { b.cloakOn = false; b.game.sfx('membrane_tear', { pitch: 0.6 }); b.game.sfx('shield_break'); engine.freeze(0.12); engine.shake(0.5); b.stunT = 1.4; b.game.floatText(b.x, b.y + b.r + 1, 'CLOAK RIPPED!', '#ffffff', { big: true }); particles.burst('shard', b.x, b.y, 24, { speed: [4, 10], life: 0.7, size: 0.4, color: 0xe8e0f0, spin: true }); }
      b.noContact = !!(P?.phasing);
      if (b.light) b.light.intensity = 5 + Math.sin(b.t * 4) * 1.5;
    },
    guard(b, h) { if (b.cloakOn) { if (h.type === 'punch') b.game.floatText(b.x, b.y + b.r, 'It won\'t let you touch it! PHASE-DASH through!', '#e8e0f0'); return false; } },
    anim(b, dt) { b.tendrils.forEach((t, i) => { t.rotation.z = Math.sin(b.t * 1.5 + i) * 0.3; t.rotation.x = Math.cos(b.t * 1.1 + i) * 0.2; }); },
    phase(b, n) { b.bark(n === 2 ? 'Your immune system ignores me. So will YOU.' : 'If I go... I take this whole BODY with me!'); },
  },
};
export function spawnBoss3(game, type, x, y) { const B = new Boss3(game, x, y, type); game.add(B); return B; }
