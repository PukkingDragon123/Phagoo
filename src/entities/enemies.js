// Bacteria & cancer minions: models from Blender parts, distinct AI, physical hit reactions, weaken/eat states.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { ENEMIES } from '../game/data.js';
import { part, partInPlace, firstMesh } from '../gfx/assets.js';
import { upgradeMaterial, fleshMaterial } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { particles } from '../gfx/particles.js';
import { engine } from '../core/engine.js';
import { clamp, damp, rand, TAU, angDiff, pick } from '../core/math.js';

const TINT = { glow: 0xfff2a0, rotten: 0x3a2a30 };
function prep(o, opts = {}) {
  const us = [];
  o.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.35, wobble: opts.wobble ?? 0.015, color: opts.color, emissive: opts.emissive, emissiveIntensity: opts.ei, sheen: opts.sheen ?? 0xffe0c0 }); c.castShadow = true; c.receiveShadow = true; us.push(c.material.userData.u); } });
  return us;
}
function addFace(group, R, opt, z = 1.0) { const f = new Face({ size: 128, ...opt }); const m = faceDecal(f, R * z, 1.2); group.add(m); return f; }

export class Enemy extends Entity {
  constructor(game, type, x, y, o = {}) {
    const def = ENEMIES[type];
    super(game, x, y, def.r * (o.scale ?? 1));
    this.type = type; this.def = def; this.variant = o.variant || null; this.team = 'enemy'; this.o = o;
    const vm = this.variant === 'glow' ? 1.3 : this.variant === 'rotten' ? 0.9 : 1;
    this.maxHp = this.hp = Math.round(def.hp * vm * (o.hpMul ?? 1)); this.dmg = def.dmg * (o.dmgMul ?? 1);
    this.drag = 2.6; this.flowK = 0.4; this.mass = 1 + def.r; this.state = 'idle'; this.t = rand(0, 10); this.stunT = 0; this.weakT = 0; this.weakened = false;
    this.face = null; this.us = []; this.facing = 1; this.home = [x, y]; this.atkCd = rand(0.5, 2); this.aggro = false; this.wobble = 0; this.hitSq = 0;
    this.model = new THREE.Group(); this.obj.add(this.model); this.build();
    if (this.variant) for (const u of this.us) { u.uTintC.value.set(TINT[this.variant]); u.uTintA.value = this.variant === 'rotten' ? 0.85 : 0.35; if (this.variant === 'glow') { u.uGlow.value = 0.35; u.uGlowC.value.set(0xffe680); } }
    game.scene.add(this.obj); this.sync();
  }
  build() {
    const T = this.type, R = this.r;
    if (T === 'staph' || T === 'dummy') {
      const m = part('staph', 'staph', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 2))); m.scale.setScalar(R / 0.62); this.us = prep(m, { color: T === 'dummy' ? 0xffe8c8 : undefined }); this.model.add(m); this.body = m;
      this.face = addFace(this.model, R, { eyeSize: 0.9, ink: '#2a1206' }, 1.02); this.face.set(T === 'dummy' ? 'sleepy' : 'angry');
    } else if (T === 'strep') {
      this.segs = []; const n = 6;
      for (let i = 0; i < n; i++) { const m = part('staph', 'coccus', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 2))); const s = (i === 0 ? 1.25 : 1 - i * 0.07) * R / 0.35; m.scale.setScalar(s); this.us.push(...prep(m, { color: 0xc8f0a0 })); this.segs.push({ m, x: this.x - i * R * 1.5, y: this.y }); (i === 0 ? this.model : this.game.scene).add(m); }
      this.face = addFace(this.segs[0].m, 0.36, { eyeSize: 0.8, ink: '#102a06' }, 1.0); this.face.set('evil'); this.trail = [];
    } else if (T === 'ecoli' || T === 'toxin') {
      const m = part('rod', 'rod', () => new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.2, 6, 12).rotateZ(Math.PI / 2))); const s = R / 0.6; m.scale.setScalar(s);
      this.us = prep(m, { color: T === 'toxin' ? 0x8fe36b : 0xe8c890, emissive: T === 'toxin' ? 0x3aff40 : undefined, ei: 0.4 }); this.model.add(m); this.body = m;
      this.face = addFace(this.model, 0.46 * s, { eyeSize: 0.8, ink: T === 'toxin' ? '#0a2a06' : '#2a1606' }, 1.05); this.face.set(T === 'toxin' ? 'smug' : 'evil');
      this.flag = []; for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s * (1 - i * 0.07), 6, 5), fleshMaterial({ color: 0xffe6b0 })); this.model.add(b); this.flag.push(b); }
    } else if (T === 'spiro') {
      const m = part('spirochete', 'spirochete', () => new THREE.Mesh(new THREE.TorusKnotGeometry(0.5, 0.12, 64, 8, 1, 5))); m.scale.setScalar(R / 0.5 * 0.55); this.us = prep(m, { color: 0xa8f0ff, emissive: 0x30b0ff, ei: 0.3 }); this.model.add(m); this.body = m;
      this.face = addFace(this.model, 0.3, { eyeSize: 0.7, ink: '#06202a' }, 1.0); this.face.set('evil'); this.faceMesh = this.model.children[this.model.children.length - 1]; this.faceMesh.position.x = 1.0;
    } else if (T === 'crab') {
      const g = new THREE.Group(); this.parts = {};
      for (const n of ['carapace', 'claw_L', 'claw_R', 'pincer_L', 'pincer_R', 'leg_L1', 'leg_L2', 'leg_L3', 'leg_R1', 'leg_R2', 'leg_R3', 'eyestalk_L', 'eyestalk_R']) { const p = partInPlace('crab', n); if (p) { this.parts[n] = p; g.add(p); } }
      if (!this.parts.carapace) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 10), new THREE.MeshStandardMaterial({ color: 0x402040 })); c.scale.y = 0.6; g.add(c); this.parts.carapace = c; }
      // pincers are children of claws in the source? re-parent if separate
      for (const s of ['L', 'R']) { const pc = this.parts['pincer_' + s], cl = this.parts['claw_' + s]; if (pc && cl && pc.parent !== cl) cl.attach(pc); }
      g.scale.setScalar(R / 0.95 * 0.95); this.us = prep(g, { emissive: 0xff2aa0, ei: 1.6, sheen: 0xff80d0 }); this.model.add(g); this.body = g; this.guard = true;
    } else if (T === 'biofilm') {
      const m = part('biofilm', 'biofilm', () => new THREE.Mesh(new THREE.SphereGeometry(1.2, 16, 10, 0, TAU, 0, Math.PI / 2))); m.scale.setScalar(R / 1.25); this.us = prep(m, { wobble: 0.05 }); this.model.add(m); this.body = m; this.flowK = 0; this.mass = 999; this.spawned = [];
      this.face = addFace(this.model, R * 0.7, { eyeSize: 1.2, ink: '#0a2a10' }, 1.0); this.face.set('evil'); this.model.children[this.model.children.length - 1].position.y = R * 0.35;
    } else if (T === 'shadow') {
      const m = part('cancer', 'cancer', () => new THREE.Mesh(new THREE.IcosahedronGeometry(4, 3), new THREE.MeshStandardMaterial({ color: 0x200818 }))); m.scale.setScalar(R / 4); this.us = prep(m, { emissive: 0xff1a80, ei: 1.8, wobble: 0.06, sheen: 0x8a2060 }); this.model.add(m); this.body = m;
      this.tendrils = []; for (let i = 1; i <= 6; i++) { const t = partInPlace('cancer', 'tendril_' + i); if (t) { t.traverse((c) => { if (c.isMesh) c.material = upgradeMaterial(c.material, { emissive: 0xff1a80, ei: 1.2, wobble: 0.08 }); }); t.position.multiplyScalar(R / 4); t.scale.setScalar(R / 4); this.model.add(t); this.tendrils.push(t); } }
      this.face = addFace(this.model, R * 0.98, { eyeSize: 1.4, ink: '#000000', brows: true }, 1.0); this.face.set('evil');
      this.light = new THREE.PointLight(0xff2080, 12, 9, 2); this.light.position.set(0, 0, 2); this.model.add(this.light);
      this.invuln = true; this.flowK = 0.1; this.drag = 2;
    }
  }
  sync() { this.obj.position.set(this.x, this.y, 0); }
  get weakAt() { return this.maxHp * 0.3; }
  // ---- AI ----
  update(dt) {
    this.t += dt; this.stunT = Math.max(0, this.stunT - dt); this.atkCd -= dt; this.hitSq = damp(this.hitSq, 0, 9, dt);
    const P = this.game.player, dx = P ? P.x - this.x : 0, dy = P ? P.y - this.y : 0, d = Math.hypot(dx, dy) || 1, sees = P && !P.dead && d < (this.o.sight ?? 9) && this.game.room.field.ray(this.x, this.y, P.x, P.y) < 0;
    if (sees) this.aggro = true; if (!P || P.dead || d > 16) this.aggro = false;
    for (const u of this.us) { u.uFlash.value = damp(u.uFlash.value, 0, 12, dt); u.uTime.value += dt; }
    if (this.grabbed) { this.face?.set('scared'); this.face?.update(dt); this.animate(dt, dx, dy, d); this.sync(); return; }
    if (this.weakened) {
      this.weakT -= dt; this.vx *= 0.9; this.vy *= 0.9;
      if (Math.random() < dt * 4) particles.spawn('dizzy', { x: this.x + Math.cos(this.t * 5) * this.r, y: this.y + this.r + 0.3, life: 0.35, size: 0.32, add: true, anim: 'loop' });
      if (this.weakT <= 0) { this.weakened = false; this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.25); this.game.floatText(this.x, this.y + this.r + 0.4, 'Recovered!', '#ffb0b0'); }
      this.face?.set('dizzy');
    } else if (this.stunT <= 0 && !this.game.cutscene) this.think(dt, dx, dy, d, sees);
    if (this.variant === 'glow' && Math.random() < dt * 5) particles.spawn('sparkle', { x: this.x + rand(-1, 1) * this.r, y: this.y + rand(-1, 1) * this.r, z: 1, life: 0.5, size: 0.3, add: true, color: 0xfff0a0 });
    if (this.variant === 'rotten' && Math.random() < dt * 3) particles.spawn('smoke', { x: this.x + rand(-0.5, 0.5) * this.r, y: this.y + this.r * 0.6, vy: 0.6, life: 1, size: 0.4, color: 0x403040, alpha: 0.7 });
    this.physics(dt);
    // contact damage
    if (P && !P.dead && this.dmg > 0 && !this.weakened && this.stunT <= 0 && d < this.r + P.r * 0.9 && this.type !== 'biofilm') P.takeHit({ dmg: this.dmg, kx: dx / d, ky: dy / d, knock: 9, from: [this.x, this.y] }, this);
    this.face?.update(dt);
    this.animate(dt, dx, dy, d);
    this.sync();
  }
  think(dt, dx, dy, d, sees) {
    const T = this.type, sp = this.def.speed * (this.variant === 'glow' ? 1.15 : 1), nx = dx / d, ny = dy / d;
    const steer = (tx, ty, s, k = 3) => { this.vx += (tx * s - this.vx) * Math.min(1, k * dt); this.vy += (ty * s - this.vy) * Math.min(1, k * dt); };
    const wander = () => { const a = this.t * 0.6 + this.id; steer(Math.cos(a) * 0.6 + (this.home[0] - this.x) * 0.08, Math.sin(a * 1.3) * 0.6 + (this.home[1] - this.y) * 0.08, sp * 0.4, 1.5); };
    if (T === 'dummy') { wander(); return; }
    if (T === 'staph') { if (this.aggro) { steer(nx + Math.sin(this.t * 3) * 0.3, ny + Math.cos(this.t * 2.6) * 0.3, sp); this.face.set('angry'); } else wander(); return; }
    if (T === 'strep') {
      if (this.aggro) { const a = Math.atan2(dy, dx) + Math.sin(this.t * 5) * 0.9; steer(Math.cos(a), Math.sin(a), sp * (d < 3 ? 1.6 : 1)); if (d < 2.6 && this.atkCd <= 0) { this.atkCd = 1.8; this.push(nx * 14, ny * 14); this.game.sfx('punch_whoosh', { pitch: 0.7 }); } }
      else wander(); return;
    }
    if (T === 'ecoli') {
      this.st2 = this.st2 ?? 'roam';
      if (this.aggro) {
        if (this.state === 'dash') { if (this.t > this.dashEnd) { this.state = 'flee'; this.fleeEnd = this.t + 0.9; } }
        else if (this.state === 'flee') { steer(-nx, -ny, sp * 0.8); if (this.t > this.fleeEnd) this.state = 'circle'; }
        else { const a = Math.atan2(dy, dx) + 1.2; steer(Math.cos(a) * 0.6 + nx * (d > 5 ? 1 : -0.3), Math.sin(a) * 0.6 + ny * (d > 5 ? 1 : -0.3), sp * 0.7); if (this.atkCd <= 0 && d < 7) { this.state = 'windup'; this.windEnd = this.t + 0.35; this.atkCd = 2.2; this.game.sfx('enemy_alert', { pitch: 1.4 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.5, life: 0.4, size: 0.6 }); } }
        if (this.state === 'windup') { this.vx *= 0.85; this.vy *= 0.85; if (this.t > this.windEnd) { this.state = 'dash'; this.dashEnd = this.t + 0.4; this.vx = nx * sp * 3; this.vy = ny * sp * 3; this.game.sfx('dash', { pitch: 1.3 }); } }
      } else wander(); return;
    }
    if (T === 'toxin') {
      if (this.aggro) { const want = 5; steer(nx * (d > want ? 1 : -0.6), ny * (d > want ? 1 : -0.6) + Math.sin(this.t) * 0.3, sp);
        if (this.atkCd <= 0) { this.atkCd = 2.2 + rand(0, 1); this.game.spawnProjectile(this, this.x + nx * this.r, this.y + ny * this.r, nx * 7, ny * 7, { dmg: this.dmg, poison: 2.5, kind: 'toxin', r: 0.3 }); this.game.sfx('poison_spit', { pitch: 0.8 }); this.hitSq = 0.3; }
      } else wander();
      if (Math.random() < dt * 1.2) this.game.toxinCloud?.(this.x, this.y, this);
      return;
    }
    if (T === 'spiro') {
      if (this.state === 'idle' || this.state === 'cling') {
        // cling to nearest wall
        const F = this.game.room.field, g = [0, 0]; F.grad(this.x, this.y, g); steer(g[0], g[1], 2.5, 2); this.state = 'cling';
        if (this.aggro && this.atkCd <= 0 && d < 9) { this.state = 'aim'; this.aimEnd = this.t + 0.6; this.game.sfx('enemy_alert'); particles.spawn('exclaim', { x: this.x, y: this.y + 0.9, life: 0.5, size: 0.6 }); }
      } else if (this.state === 'aim') { this.vx *= 0.8; this.vy *= 0.8; this.dir = Math.atan2(dy, dx); if (this.t > this.aimEnd) { this.state = 'lunge'; this.lungeEnd = this.t + 0.55; this.vx = Math.cos(this.dir) * sp * 3.2; this.vy = Math.sin(this.dir) * sp * 3.2; this.game.sfx('dash'); } }
      else if (this.state === 'lunge') { if (this.t > this.lungeEnd) { this.state = 'cling'; this.atkCd = 2; } }
      return;
    }
    if (T === 'crab') {
      if (this.aggro) {
        this.facing = Math.sign(dx) || this.facing;
        if (this.state === 'snap') { this.vx *= 0.9; if (this.t > this.snapEnd) { this.state = 'chase'; } return; }
        steer(nx, ny * 0.8, sp * (d > 3 ? 1 : 0.4));
        if (d < 2.6 && this.atkCd <= 0) { this.state = 'snapwind'; this.snapAt = this.t + 0.4; this.atkCd = 1.8; this.game.sfx('crab_snap', { pitch: 0.7 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.4, life: 0.4, size: 0.6 }); }
        if (this.state === 'snapwind' && this.t > this.snapAt) { this.state = 'snap'; this.snapEnd = this.t + 0.35; this.push(nx * 12, ny * 12); this.game.sfx('crab_snap'); const P = this.game.player; if (P && this.dist(P) < this.r + P.r + 1.3) P.takeHit({ dmg: this.dmg * 1.3, kx: nx, ky: ny, knock: 14, from: [this.x, this.y] }, this); }
      } else wander(); return;
    }
    if (T === 'biofilm') {
      this.vx = this.vy = 0;
      if (this.aggro && this.atkCd <= 0) {
        this.atkCd = 2.6; this.hitSq = 0.5;
        if (this.spawned.filter((e) => e.alive).length < 3 && Math.random() < 0.5) { const e = this.game.spawnEnemy('staph', this.x + rand(-1, 1), this.y + this.r, { scale: 0.7, hpMul: 0.5 }); this.spawned.push(e); this.game.sfx('splash'); }
        else { for (let i = -1; i <= 1; i++) { const a = Math.atan2(dy, dx) + i * 0.25; this.game.spawnProjectile(this, this.x, this.y + this.r * 0.5, Math.cos(a) * 6, Math.sin(a) * 6, { dmg: this.dmg, kind: 'slime', r: 0.28, slow: 1 }); } this.game.sfx('boss_spit', { pitch: 1.5, vol: 0.5 }); }
      }
      return;
    }
    if (T === 'shadow') {
      const P = this.game.player; const path = this.o.path;
      if (this.aggro && sees) { this.chase = 2.5; }
      this.chase = Math.max(0, (this.chase || 0) - dt);
      if (this.chase > 0) { steer(nx, ny, sp * 1.25, 1.2); this.face.set('evil'); if (!this.roared) { this.roared = true; this.game.sfx('roar', { pitch: 1.4, vol: 0.6 }); this.game.onShadowSpot?.(this); } }
      else { this.roared = false; this.face.set('angry'); if (path) { const i = Math.floor(this.t / 6) % path.length, tg = path[i]; const tx = tg[0] - this.x, ty = tg[1] - this.y, l = Math.hypot(tx, ty) || 1; steer(tx / l, ty / l, sp * 0.45, 1); } else wander(); }
      this.light.intensity = 10 + Math.sin(this.t * 6) * 4 + (this.chase > 0 ? 10 : 0);
    }
  }
  animate(dt, dx, dy, d) {
    const T = this.type, t = this.t, sq = 1 + this.hitSq;
    this.model.scale.set(sq * (1 + Math.sin(t * 4) * 0.03), (2 - sq) * (1 - Math.sin(t * 4) * 0.03), 1);
    if (this.body && (T === 'staph' || T === 'dummy')) { this.body.rotation.z += dt * 0.4; this.body.rotation.y = Math.sin(t) * 0.3; }
    if (T === 'ecoli' || T === 'toxin') {
      const sp = Math.hypot(this.vx, this.vy), ang = sp > 0.5 ? Math.atan2(this.vy, this.vx) : (this.ang ?? 0); this.ang = ang;
      const face = Math.cos(ang) >= 0 ? 1 : -1; this.model.rotation.z = face > 0 ? ang : ang - Math.PI; this.model.scale.x *= face;
      const s = this.r / 0.6; this.flag.forEach((b, i) => { b.position.set(-1.05 * s - i * 0.16 * s, Math.sin(t * 18 - i * 0.9) * 0.08 * s * (1 + i * 0.25), 0); });
    }
    if (T === 'spiro' && this.body) { const sp = Math.hypot(this.vx, this.vy); const ang = this.state === 'aim' || this.state === 'lunge' ? this.dir : sp > 0.4 ? Math.atan2(this.vy, this.vx) : (this.ang ?? 0); this.ang = ang; this.model.rotation.z = ang; this.body.rotation.x += dt * (this.state === 'lunge' ? 30 : this.state === 'aim' ? 18 : 3); }
    if (T === 'strep' && this.segs) {
      this.trail.unshift([this.x, this.y]); if (this.trail.length > 60) this.trail.pop();
      const gap = Math.max(2, Math.round(this.r * 1.6 / Math.max(0.05, Math.hypot(this.vx, this.vy) * dt + 0.02)));
      for (let i = 1; i < this.segs.length; i++) { const p = this.trail[Math.min(this.trail.length - 1, i * Math.min(gap, 9))]; const s = this.segs[i]; s.x = damp(s.x, p[0], 14, dt); s.y = damp(s.y, p[1], 14, dt); s.m.position.set(s.x, s.y, -0.1 * i); s.m.rotation.z += dt; }
    }
    if (T === 'crab' && this.parts) {
      const P = this.parts, walk = Math.hypot(this.vx, this.vy); this.model.scale.x *= -this.facing;
      for (let i = 1; i <= 3; i++) for (const s of ['L', 'R']) { const l = P['leg_' + s + i]; if (l) l.rotation.z = Math.sin(t * 14 * Math.min(1, walk / 2 + 0.2) + i * 1.3 + (s === 'L' ? 0 : Math.PI)) * 0.35; }
      const snap = this.state === 'snapwind' ? 0.9 : this.state === 'snap' ? -0.3 : Math.sin(t * 3) * 0.15;
      for (const s of ['L', 'R']) { const c = P['claw_' + s], p = P['pincer_' + s]; if (c) c.rotation.z = (s === 'L' ? 1 : -1) * snap * 0.5; if (p) p.rotation.z = (s === 'L' ? 1 : -1) * (this.state === 'snapwind' ? 0.6 : Math.abs(Math.sin(t * 6)) * 0.3); }
      for (const s of ['L', 'R']) { const e = P['eyestalk_' + s]; if (e) e.rotation.z = Math.sin(t * 2 + (s === 'L' ? 0 : 1)) * 0.2; }
    }
    if (T === 'shadow' && this.tendrils) this.tendrils.forEach((tt, i) => { tt.rotation.z = Math.sin(t * 1.5 + i) * 0.3; tt.rotation.x = Math.cos(t * 1.1 + i) * 0.2; });
    if (this.weakened) this.model.rotation.z = Math.sin(t * 8) * 0.15;
  }
  takeHit(h, src) {
    if (!this.alive || this.grabbed) return false;
    if (this.invuln) { this.push((h.kx ?? 0) * 2, (h.ky ?? 0) * 2); if (h.type !== 'poison') { this.game.floatText(this.x, this.y + this.r + 0.3, pick(['*CLANK*', 'No effect!', 'It\'s too strong!']), '#ff7ab0'); this.game.sfx('shield_block', { pitch: 0.5 }); } return false; }
    // crab frontal guard
    if (this.guard && h.type === 'punch' && !h.guardBreak && h.from) {
      const fx = Math.sign(h.from[0] - this.x); if (fx === this.facing && this.stunT <= 0) { this.game.sfx('shield_block', { pitch: 0.7 }); particles.impact(this.x + this.facing * this.r, this.y, 0, 0.6, 0xff80c0); this.game.floatText(this.x, this.y + this.r + 0.3, 'GUARDED', '#ff9ad0'); this.push(-fx * 2, 0); this.hitSq = 0.15; src?.push?.(fx * 6, 0); return true; }
    }
    if (h.guardBreak && this.guard && this.stunT <= 0) { this.game.floatText(this.x, this.y + this.r + 0.4, 'GUARD BREAK!', '#ffd36b'); }
    this.hp -= h.dmg; this.aggro = true;
    for (const u of this.us) u.uFlash.value = 1;
    const kx = h.radial ? this.x - (h.from?.[0] ?? this.x) : h.kx ?? 0, ky = h.radial ? this.y - (h.from?.[1] ?? this.y) : h.ky ?? 0, kl = Math.hypot(kx, ky) || 1;
    const kb = (h.knock ?? 5) / Math.sqrt(this.mass); this.vx += (kx / kl) * kb; this.vy += (ky / kl) * kb;
    this.stunT = Math.max(this.stunT, h.stun ?? 0.15); this.hitSq = 0.35 + Math.min(0.3, h.dmg / 60);
    if (h.poison) this.poisonT = h.poison;
    if (this.face) this.face.set('hurt');
    this.game.damageNumber(this.x, this.y + this.r, h.dmg, h.heavy);
    if (this.hp <= 0) {
      if (!this.weakened && this.def.digest && this.hp > -this.maxHp * 0.25 && !this.o.noWeak) { this.hp = 1; this.makeWeak(); }
      else this.die();
    } else if (this.hp <= this.weakAt && !this.weakened && this.def.digest && !this.o.noWeak) this.makeWeak();
    return true;
  }
  makeWeak() { this.weakened = true; this.weakT = 7; this.game.sfx('stun'); this.game.onWeak?.(this); }
  die() {
    if (!this.alive) return;
    this.game.sfx('enemy_die'); engine.shake(0.15);
    particles.burst('splat', this.x, this.y, 14, { speed: [3, 8], life: 0.6, size: 0.45, color: this.type === 'toxin' ? 0xa8ff80 : this.type === 'crab' ? 0xff60c0 : 0xffe8b0 });
    particles.burst('blood', this.x, this.y, 6, { speed: [2, 5], life: 0.7, size: 0.4, color: 0xffffff });
    this.game.dropGlucose(this.x, this.y, Math.ceil((this.def.glucose || 2) * 0.5));
    if (this.segs) for (const s of this.segs.slice(1)) s.m.parent?.remove(s.m);
    this.game.removeEntity(this); this.game.onEnemyKilled?.(this);
  }
  detachForStomach() { if (this.segs) for (const s of this.segs.slice(1)) s.m.parent?.remove(s.m); this.face && this.model.children.forEach((c) => { if (c.material?.map === this.face.tex) c.material.opacity = 1; }); this.model.rotation.set(0, 0, 0); this.model.scale.set(1, 1, 1); }
  onRemove() { if (this.segs) for (const s of this.segs.slice(1)) s.m.parent?.remove(s.m); }
}

// Simple projectile (enemy/player)
export class Projectile extends Entity {
  constructor(game, owner, x, y, vx, vy, o = {}) {
    super(game, x, y, o.r ?? 0.3); this.owner = owner; this.team = owner.team; this.vx = vx; this.vy = vy; this.o = o; this.life = o.life ?? 3; this.drag = o.drag ?? 0.4; this.flowK = 0.3; this.solid = false; this.pushable = false;
    const col = { toxin: 0x8cff5a, slime: 0xa0ff90, poison: 0x8cff5a, boss: 0xd8c040 }[o.kind] ?? 0xffffff;
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(this.r, 2), fleshMaterial({ color: col, emissive: col, wobble: 0.08 })); m.material.emissiveIntensity = 0.8; m.material.userData.u.uGlow.value = 0.6; m.material.userData.u.uGlowC.value.set(col);
    this.mesh = m; this.obj.add(m); game.scene.add(this.obj); this.col = col; this.sync();
  }
  update(dt) {
    this.life -= dt; this.mesh.material.userData.u.uTime.value += dt * 3; this.mesh.rotation.z += dt * 5;
    if (Math.random() < dt * 30) particles.spawn(this.o.kind === 'slime' ? 'bubble' : 'poison', { x: this.x, y: this.y, z: 0.2, life: 0.35, size: this.r * 0.9, size1: 0.05, color: this.col });
    this.physics(dt);
    if (this.onWall || this.life <= 0) return this.pop();
    const hits = this.game.attack(this, { x: this.x, y: this.y, r: this.r }, { id: this.id, dmg: this.o.dmg ?? 8, kx: this.vx, ky: this.vy, knock: 5, poison: this.o.poison, type: this.o.kind === 'poison' ? 'poison' : 'proj', stun: 0.1, from: [this.x - this.vx, this.y - this.vy] }, true);
    if (hits.length) return this.pop();
    this.sync();
  }
  pop() { particles.burst(this.o.kind === 'slime' ? 'bubble' : 'poison', this.x, this.y, 8, { speed: [1, 4], life: 0.4, size: 0.35, color: this.col }); this.game.sfx('poison_hit', { vol: 0.5 }); this.o.onPop?.(this); this.game.removeEntity(this); }
}
