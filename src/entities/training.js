// Gym training props: hanging fat-globule punching bag, charge-only fat ball, bowling blobs.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { part } from '../gfx/assets.js';
import { upgradeMaterial, cellMaterial } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { particles } from '../gfx/particles.js';
import { shockwave } from '../gfx/fx.js';
import { engine } from '../core/engine.js';
import { damp, rand, pick, clamp } from '../core/math.js';
import { cachedGear, enemyHat } from '../gfx/gear.js';
import { decal } from '../gfx/kit.js';
import { decalTex } from '../gfx/textures.js';
// SOLDIER-LOOK: boot-camp kit (helmet + target on the bag, beret on the fat ball, mini helmets on the bowling blobs)
const gymHat = (kind, o = {}) => cachedGear('gym:' + kind + ':' + (o.color ?? ''), (M) => enemyHat(kind, M, o));

export class TrainingProp extends Entity {
  constructor(game, kind, x, y, o = {}) {
    super(game, x, y, kind === 'bag' ? 0.95 : kind === 'fatbag' ? 1.35 : 0.5);
    this.kind = kind; this.o = o; this.team = 'prop'; this.maxHp = this.hp = o.hp ?? 1; this.t = rand(0, 9); this.sw = 0; this.swV = 0; this.us = []; this.sq = 0;
    const prep = (m, op) => m.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, op); c.castShadow = true; this.us.push(c.material.userData.u); } });
    if (kind === 'bag') {
      this.flowK = 0; this.mass = 1e3; this.drag = 20; this.pushable = false;
      const piv = (this.piv = new THREE.Group()); piv.position.y = 3.2; this.obj.add(piv);
      const bag = part('punching_bag', 'bag', () => new THREE.Mesh(new THREE.CapsuleGeometry(0.8, 1.2, 2, 6))), cord = part('punching_bag', 'cord', () => new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2)));
      const box = new THREE.Box3().setFromObject(bag), h = box.max.y - box.min.y || 2, s = 2.2 / h; bag.scale.setScalar(s); bag.position.y = -3.2 - (box.min.y + box.max.y) / 2 * s; cord.scale.setScalar(s);
      prep(bag, { rough: 0.45, wobble: 0.03, sheen: 0xffe8a0 }); prep(cord, { rough: 0.5 }); piv.add(bag, cord); this.bag = bag;
      this.face = new Face({ size: 128, eyeSize: 0.9, ink: '#3a2006' }); this.face.set('smug'); const fm = faceDecal(this.face, 0.95, 1.1); fm.position.y = -3.2; piv.add(fm);
      const hh = gymHat('helmet', { color: 0x5a6038 }); hh.scale.setScalar(0.86); hh.position.set(0, -3.05, 0); piv.add(hh);
      const tg = decal(decalTex('target'), 0.62, 0.62, { lit: true }); tg.position.set(0, -3.95, 0.86); tg.rotation.x = 0.22; piv.add(tg);
    } else if (kind === 'fatbag') {
      this.flowK = 0; this.mass = 1e3; this.drag = 20; this.pushable = false;
      const m = part('fat_deposit', 'fat', () => new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1))); const box = new THREE.Box3().setFromObject(m), s = 2.8 / Math.max(0.5, box.max.x - box.min.x); m.scale.setScalar(s); prep(m, { rough: 0.25, wobble: 0.06, sheen: 0xfff0a0 }); this.obj.add(m); this.m = m;
      this.face = new Face({ size: 128, eyeSize: 1, ink: '#3a2a06' }); this.face.set('smug'); this.obj.add(faceDecal(this.face, 1.36, 1.1));
      const bt = gymHat('beret', { color: 0x7a1a26 }); bt.scale.setScalar(1.3); this.obj.add(bt);
      this.ring = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.05, 4, 12), new THREE.MeshBasicMaterial({ color: 0xffd36b, transparent: true, opacity: 0.7, toneMapped: false })); this.obj.add(this.ring);
    } else {
      this.flowK = 0.2; this.mass = 0.7; this.drag = 1.4; this.bounce = 0.8;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 7), cellMaterial({ color: pick([0xffd8a8, 0xc8f0ff, 0xffc8e8, 0xd8ffb8]), sheen: 0xffffff, opacity: 0.92, core: 0.6, wobble: 0.06 })); m.castShadow = true; this.obj.add(m); this.m = m; this.us.push(m.material.userData.u);
      this.face = new Face({ size: 128, eyeSize: 0.9 }); this.face.set(pick(['happy', 'neutral', 'sleepy'])); this.obj.add(faceDecal(this.face, 0.51, 1.2));
      const hh = gymHat('helmet', { color: pick([0x5a6038, 0x4a5a6a, 0x6a5a3a]) }); hh.scale.setScalar(0.5); this.obj.add(hh);
    }
    game.scene.add(this.obj); this.sync();
  }
  takeHit(h) {
    if (!this.alive) return false; const g = this.game;
    for (const u of this.us) u.uFlash.value = 1; this.sq = 0.35; this.face.set('hurt', 0.4);
    if (this.kind === 'bag') {
      this.swV += (h.kx ?? 1) * (h.heavy ? 5 : 2.2); this.hp -= h.dmg; this.face.set(this.hp < this.maxHp * 0.4 ? 'cry' : 'hurt', 0.5);
      g.damageNumber(this.x, this.y + 1, h.dmg, h.heavy); g.floatText(this.x + rand(-0.6, 0.6), this.y + 1.6, pick(['POW!', 'WHAP!', 'BAM!', 'SMACK!']), '#ffe08a');
      if (this.hp <= 0) this.burst();
    } else if (this.kind === 'fatbag') {
      if (!(h.charge >= (this.o.needCharge ?? 0.5))) { g.floatText(this.x, this.y + 1.8, h.heavy ? 'Charge it LONGER!' : 'Too squishy! Needs a CHARGED punch!', '#ffd36b'); g.sfx('shield_block', { pitch: 1.4, vol: 0.4 }); this.face.set('laugh', 0.8); return true; }
      this.hp = 0; this.burst();
    } else {
      const kx = h.radial ? this.x - (h.from?.[0] ?? this.x) : h.kx ?? 0, ky = h.radial ? this.y - (h.from?.[1] ?? this.y) : h.ky ?? 0, l = Math.hypot(kx, ky) || 1;
      this.vx += (kx / l) * (h.knock ?? 6) * 1.4; this.vy += (ky / l) * (h.knock ?? 6) * 1.4;
      if (h.type === 'spin') { this.launched = true; this.face.set('dizzy', 3); particles.burst('star', this.x, this.y, 3, { speed: [2, 4], life: 0.4, size: 0.4, add: true }); }
    }
    return true;
  }
  burst() {
    const g = this.game; g.sfx('boss_hurt', { pitch: 1.8, vol: 0.6 }); g.sfx('splash'); engine.shake(0.4); engine.freeze(0.1);
    particles.burst('splat', this.x, this.y, 26, { speed: [3, 10], life: 0.8, size: 0.6, color: 0xffe8a0 });
    particles.burst('star', this.x, this.y, 6, { speed: [3, 7], life: 0.5, size: 0.6, add: true });
    shockwave(g.scene, this.x, this.y, 0.4, 3.5, 0.45, 0xfff0b0);
    g.floatText(this.x, this.y + 1.8, this.kind === 'bag' ? 'K.O.!' : 'SPLAT!!', '#ffd36b', { big: true });
    g.removeEntity(this);
  }
  update(dt) {
    this.t += dt; this.face.update(dt); this.sq = damp(this.sq, 0, 8, dt);
    for (const u of this.us) { u.uTime.value += dt; u.uFlash.value = damp(u.uFlash.value, 0, 10, dt); }
    if (this.kind === 'bag') { this.swV += (-this.sw * 18 - this.swV * 2.2) * dt; this.sw += this.swV * dt; this.piv.rotation.z = -this.sw * 0.35; this.bag.scale.x = this.bag.scale.y * (1 + this.sq * 0.4); this.vx = this.vy = 0; }
    else if (this.kind === 'fatbag') { this.vx = this.vy = 0; const s = 1 + this.sq * 0.3 + Math.sin(this.t * 2.5) * 0.03; this.m.scale.set(this.m.scale.y * 0 + s * this.m.scale.z, this.m.scale.z * (2 - s), this.m.scale.z); this.ring.rotation.z += dt; this.ring.material.opacity = 0.45 + Math.sin(this.t * 5) * 0.25; }
    else { this.physics(dt); this.m.rotation.z -= this.vx * dt * 1.5; const s = 1 + this.sq; this.obj.scale.set(s, 2 - s, 1); }
    this.sync();
  }
  dispose() { this.obj.parent?.remove(this.obj); }
}
