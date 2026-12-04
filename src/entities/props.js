// Interactive world props: glucose blocks & pickups, fat deposits, membrane barriers, clots, memory bubbles.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { part } from '../gfx/assets.js';
import { upgradeMaterial, cellMaterial, fleshMaterial } from '../gfx/materials.js';
import { particles } from '../gfx/particles.js';
import { engine } from '../core/engine.js';
import { rand, TAU, damp, clamp } from '../core/math.js';
import { S, addGlucose, trophy } from '../game/state.js';

function prep(o, opts) { const us = []; o.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, opts); c.castShadow = true; c.receiveShadow = true; us.push(c.material.userData.u); } }); return us; }

export class Pickup extends Entity {
  constructor(game, x, y, amount = 1) {
    super(game, x, y, 0.2); this.team = 'pickup'; this.amount = amount; this.drag = 2; this.flowK = 0.2; this.solid = false; this.pushable = false; this.t = 0;
    const a = rand(0, TAU), s = rand(3, 7); this.vx = Math.cos(a) * s; this.vy = Math.sin(a) * s;
    const m = part('glucose_block', 'glucose', () => new THREE.Mesh(new THREE.OctahedronGeometry(0.5))); m.scale.setScalar(0.22 + Math.min(0.2, amount * 0.02)); this.us = prep(m, { emissive: 0xffd070, emissiveIntensity: 0.6, rough: 0.1 });
    this.us.forEach((u) => { u.uGlow.value = 0.5; u.uGlowC.value.set(0xffe08a); });
    this.m = m; this.obj.add(m); game.scene.add(this.obj); this.sync();
  }
  update(dt) {
    this.t += dt; const P = this.game.player; this.m.rotation.x += dt * 2; this.m.rotation.y += dt * 3;
    if (P && !P.dead && this.t > 0.35) { const dx = P.x - this.x, dy = P.y - this.y, d = Math.hypot(dx, dy); const range = 4.5 * (1 + (S.equipped.passive.includes('glucose_sense') ? 0.6 : 0)); if (d < range) { const k = (1 - d / range) * 60 + 8; this.vx += (dx / d) * k * dt; this.vy += (dy / d) * k * dt; } if (d < P.r + 0.3) return this.collect(); }
    if (this.t > 25) return this.game.removeEntity(this);
    this.physics(dt); this.sync();
  }
  collect() { const v = addGlucose(this.amount); this.game.sfx('glucose_pickup', { pitch: 1 + Math.min(1, (this.game.gluChain = (this.game.gluChain || 0) + 1) * 0.06) }); clearTimeout(this.game._gc); this.game._gc = setTimeout(() => (this.game.gluChain = 0), 600); particles.burst('sparkle', this.x, this.y, 4, { add: true, speed: [1, 3], life: 0.4, size: 0.3, color: 0xffe08a }); this.game.removeEntity(this); }
}

// Breakable floating sugar crystal block
export class GlucoseBlock extends Entity {
  constructor(game, x, y, o = {}) {
    super(game, x, y, 0.55 * (o.big ? 1.5 : 1)); this.team = 'prop'; this.hp = o.big ? 60 : 24; this.flowK = 0; this.drag = 6; this.mass = 4; this.big = o.big; this.t = rand(0, 5);
    const m = part('glucose_block', 'glucose', () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1))); m.scale.setScalar(this.r * 1.6); this.us = prep(m, { emissive: 0xffc860, emissiveIntensity: 0.35, rough: 0.08 });
    this.m = m; this.obj.add(m); this.light = new THREE.PointLight(0xffd080, 3, 3.5, 2); this.obj.add(this.light); game.scene.add(this.obj); this.home = [x, y]; this.sync();
  }
  update(dt) {
    this.t += dt; this.m.rotation.y += dt * 0.5; this.m.rotation.x = Math.sin(this.t) * 0.2;
    this.x = damp(this.x, this.home[0], 3, dt) + this.vx * dt; this.y = damp(this.y, this.home[1] + Math.sin(this.t * 1.3) * 0.15, 3, dt) + this.vy * dt; this.vx *= 0.9; this.vy *= 0.9;
    for (const u of this.us) { u.uFlash.value = damp(u.uFlash.value, 0, 10, dt); u.uGlow.value = 0.15 + Math.sin(this.t * 3) * 0.08; u.uGlowC.value.set(0xffe08a); }
    if (Math.random() < dt * 2) particles.spawn('sparkle', { x: this.x + rand(-0.6, 0.6), y: this.y + rand(-0.6, 0.6), z: 0.8, life: 0.5, size: 0.3, add: true, color: 0xfff0b0 });
    this.sync();
  }
  takeHit(h) {
    this.hp -= h.dmg; for (const u of this.us) u.uFlash.value = 1; this.vx += (h.kx || 0) * 4; this.vy += (h.ky || 0) * 4;
    this.game.sfx('glucose_break', { pitch: 1.5, vol: 0.4 }); particles.burst('shard', this.x, this.y, 5, { speed: [2, 6], life: 0.5, size: 0.3, spin: true, color: 0xffe8a0 });
    this.game.dropGlucose(this.x, this.y, this.big ? 3 : 1);
    if (this.hp <= 0) { this.game.sfx('glucose_break'); particles.burst('shard', this.x, this.y, 18, { speed: [3, 9], life: 0.8, size: 0.4, spin: true, color: 0xfff0c0 }); this.game.dropGlucose(this.x, this.y, this.big ? 14 : 6); engine.shake(0.15); this.game.markGone?.(this); this.game.removeEntity(this); }
    return true;
  }
}

// Obstacles gated by abilities: fat (poison), membrane (drill), clot (bulk/heavy)
export class Blocker extends Entity {
  constructor(game, kind, x, y, o = {}) {
    super(game, x, y, o.r ?? 1.4); this.kind = kind; this.team = 'prop'; this.flowK = 0; this.mass = 999; this.hp = kind === 'fat' ? 60 : kind === 'clot' ? 80 : 1; this.t = 0; this.solidBlock = true; this.key = o.key;
    let m;
    if (kind === 'fat') { m = part('fat_deposit', 'fat', () => new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1))); m.scale.setScalar(this.r / 1.5 * 1.1); this.us = prep(m, { wobble: 0.04, sheen: 0xfff0a0 }); }
    else if (kind === 'membrane') { m = part('membrane_barrier', 'barrier', () => new THREE.Mesh(new THREE.PlaneGeometry(1, 4))); m.scale.set(1.2, (o.h ?? 4) / 4, 1.2); m.traverse((c) => { if (c.isMesh) { c.material = cellMaterial({ color: 0xf4ecdc, sheen: 0xd8c4a0, opacity: 0.72, core: 0.4, map: c.material.map, wobble: 0.04 }); c.material.side = THREE.DoubleSide; } }); this.us = []; m.traverse((c) => c.isMesh && this.us.push(c.material.userData.u)); this.r = 0.6; this.h = o.h ?? 4; }
    else { m = part('fat_deposit', 'fat', () => new THREE.Mesh(new THREE.IcosahedronGeometry(1.4, 1))); m.scale.setScalar(this.r / 1.5 * 1.1); this.us = prep(m, { color: 0x7a0a18, wobble: 0.03, sheen: 0xff4040 }); }
    this.m = m; this.obj.add(m); game.scene.add(this.obj); this.sync();
  }
  // blocks movement as a circle (or capsule for membrane)
  blocks(e) {
    if (this.kind === 'membrane') { const dy = clamp(e.y - this.y, -this.h / 2, this.h / 2); return [this.x, this.y + dy, this.r]; }
    return [this.x, this.y, this.r];
  }
  update(dt) { this.t += dt; for (const u of this.us) { u.uFlash.value = damp(u.uFlash.value, 0, 10, dt); u.uTime.value += dt; } this.m.rotation.z = Math.sin(this.t * 0.7) * 0.05; this.sync(); }
  takeHit(h, src) {
    const ok = this.kind === 'fat' ? (h.type === 'poison' || !!h.acid) : this.kind === 'membrane' ? (h.type === 'drill' || !!h.breaker) : (h.type === 'iron' || !!h.breaker || (h.heavy && src?.bulkT > 0)); // skills: Clot Breaker punch / Acid Rounds also open the old blockers
    if (!ok) { if (!this.hintT || engine.time - this.hintT > 2) { this.hintT = engine.time; this.game.floatText(this.x, this.y + this.r + 0.3, { fat: 'Too greasy... maybe something corrosive?', membrane: 'Tough membrane. Need something that DRILLS.', clot: 'Rock-hard clot. Need MASSIVE muscle!' }[this.kind], '#ffe0a0'); } this.game.sfx('wall_bonk'); for (const u of this.us) u.uFlash.value = 0.3; return true; }
    this.hp -= this.kind === 'membrane' || h.breaker ? 999 : h.dmg; for (const u of this.us) u.uFlash.value = 1;
    if (this.kind === 'fat') { this.game.sfx('fat_dissolve'); particles.burst('bubble', this.x, this.y, 6, { speed: [1, 3], life: 0.6, size: 0.35, color: 0xfff0a0 }); this.m.scale.multiplyScalar(0.94); }
    if (this.hp <= 0) this.destroy();
    return true;
  }
  destroy() {
    this.game.sfx(this.kind === 'membrane' ? 'membrane_tear' : this.kind === 'fat' ? 'fat_dissolve' : 'armor_break'); engine.shake(0.3);
    particles.burst(this.kind === 'fat' ? 'bubble' : 'splat', this.x, this.y, 24, { speed: [3, 9], life: 0.8, size: 0.5, color: this.kind === 'fat' ? 0xffe890 : this.kind === 'clot' ? 0xb01020 : 0xffc0e0 });
    if (this.key) S.flags['open_' + this.key] = true; this.game.removeEntity(this);
  }
}

// Collectible: floating memory bubble of PHAGOO's family
export class MemoryBubble extends Entity {
  constructor(game, x, y, o) {
    super(game, x, y, 0.6); this.team = 'pickup'; this.o = o; this.flowK = 0; this.t = 0;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.6, 10, 7), cellMaterial({ color: 0xdff6ff, sheen: 0xffc0f0, opacity: 0.45, core: 0.15, wobble: 0.05 })); m.material.userData.u.uGlow.value = 0.6; m.material.userData.u.uGlowC.value.set(0xffb8e8);
    const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), new THREE.MeshBasicMaterial({ color: 0xffa0d0, toneMapped: false })); m.add(heart); this.heart = heart;
    this.m = m; this.obj.add(m); this.light = new THREE.PointLight(0xffb0e0, 5, 5); this.obj.add(this.light); game.scene.add(this.obj); this.sync();
  }
  update(dt) { this.t += dt; this.m.position.y = Math.sin(this.t * 1.5) * 0.2; this.heart.rotation.y += dt * 2; this.m.material.userData.u.uTime.value += dt; const P = this.game.player; if (P && this.dist(P) < P.r + this.r) { this.game.collectMemory?.(this.o); this.game.sfx('mutation'); particles.burst('heart', this.x, this.y, 10, { speed: [2, 5], life: 0.9, size: 0.4 }); this.game.removeEntity(this); } if (Math.random() < dt * 3) particles.spawn('sparkle', { x: this.x + rand(-0.8, 0.8), y: this.y + rand(-0.8, 0.8), life: 0.6, size: 0.3, add: true, color: 0xffc0f0 }); this.sync(); }
}
// Oxygen bubble (alveoli): pop it for a short swim boost + a sip of health; it refills after a while
export class AirBubble extends Entity {
  constructor(game, x, y, o = {}) {
    super(game, x, y, 0.7); this.team = 'pickup'; this.o = o; this.flowK = 0; this.t = rand(0, 6); this.cd = 0;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.7, 10, 7), cellMaterial({ color: 0xeaf6ff, sheen: 0xd8ecff, opacity: 0.35, core: 0.05, wobble: 0.08 })); m.material.userData.u.uGlow.value = 0.5; m.material.userData.u.uGlowC.value.set(0xc8e8ff);
    const hi = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.8 })); hi.position.set(-0.26, 0.28, 0.5); m.add(hi);
    this.m = m; this.obj.add(m); game.scene.add(this.obj); this.sync();
  }
  update(dt) {
    this.t += dt; this.m.material.userData.u.uTime.value += dt; this.m.position.y = Math.sin(this.t * 1.3) * 0.18;
    if (this.cd > 0) { this.cd -= dt; this.m.scale.setScalar(damp(this.m.scale.x, this.cd > 0 ? 0.001 : 1, 4, dt)); if (this.cd <= 0) particles.burst('bubble', this.x, this.y, 6, { speed: [0.5, 2], life: 0.6, size: 0.3 }); this.sync(); return; }
    this.m.scale.setScalar(damp(this.m.scale.x, 1 + Math.sin(this.t * 3) * 0.05, 6, dt));
    const P = this.game.player; if (P && !P.dead && this.dist(P) < P.r + this.r) {
      this.cd = this.o.respawn ?? 8; P.boostT = Math.max(P.boostT || 0, 2.5); P.hp = Math.min(P.maxHp, P.hp + P.maxHp * 0.06); P.poison = 0;
      this.game.sfx('bubble', { pitch: 1.3 }); this.game.sfx('heal', { vol: 0.4, pitch: 1.4 }); this.game.floatText(this.x, this.y + 1, 'O₂ boost!', '#d8f0ff');
      particles.burst('bubble', this.x, this.y, 14, { speed: [2, 6], life: 0.6, size: 0.35 }); particles.spawn('ring', { x: this.x, y: this.y, life: 0.4, size: 0.6, size1: 2.4, add: true, color: 0xd8f0ff });
    }
    this.sync();
  }
}
