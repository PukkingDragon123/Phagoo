// NPCs: parents & civilian white cells, Captain Myo (firefighter muscle cell), Nurse Mari (bone-marrow medic).
import * as THREE from 'three';
import { Entity } from './entity.js';
import { CellModel } from './cellModel.js';
import { partInPlace, part } from '../gfx/assets.js';
import { upgradeMaterial, fleshMaterial } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { particles } from '../gfx/particles.js';
import { damp, rand, clamp, TAU } from '../core/math.js';
import { engine } from '../core/engine.js';
import { cachedGear, enemyHat, armband } from '../gfx/gear.js';

// SOLDIER-LOOK: shared unit-sphere headgear for the cast (drill-sergeant parents, T-cell troopers, field medic)
const npcHat = (kind, o = {}) => cachedGear('npc:' + kind + ':' + (o.color ?? '') + ':' + (o.emblem ?? ''), (M) => enemyHat(kind, M, o));

export class CellNPC extends Entity {
  constructor(game, x, y, o = {}) {
    super(game, x, y, o.R ?? 0.6);
    this.name = o.name || 'Cell'; this.voice = o.voice || 'npc'; this.team = 'npc'; this.flowK = o.flowK ?? 0.3; this.drag = 3; this.o = o;
    this.model = new CellModel({ R: o.R ?? 0.6, face: o.face || {}, scene: game.scene, color: o.color ?? 0xf7f3ff, sheen: o.sheen ?? 0xc9b8ff, opacity: o.opacity ?? 0.9 });
    if (o.puffs) this.model.addPuffs(); if (o.hat) this.model.addHat(o.hat);
    const nm = this.name, put = (g, sc, x = 0, y = 0, z = 0, rz = 0) => { g.scale.setScalar(sc); g.position.set(x, y, z); g.rotation.z = rz; this.model.bodyScale.add(g); return g; };
    if (nm === 'Papa Phago') this.kit = put(npcHat('drill'), 1.0);
    else if (nm === 'Mama Cyta') this.kit = put(npcHat('drill', { color: 0xc98aa4 }), 0.82, 0.05, 0.16, 0, -0.12);
    else if (nm === 'T-Cell') this.kit = put(npcHat('helmet', { color: 0x3a4a6e, band: 0x1e2638, emblem: 'star' }), 1.0);
    else if (o.kit) this.kit = put(npcHat(o.kit.kind, o.kit), o.kit.s ?? 1.0); // chapter III-VII cast (Sgt. Cee-Dee Four, Matron Stema, Foreman Kupffer, Major Glia)
    this.obj.add(this.model.root); game.scene.add(this.obj);
    this.goal = null; this.speed = o.speed ?? 4; this.talkable = !!o.onTalk; this.onTalk = o.onTalk; this.lookAt = null; this.arms = null; this.headH = (o.R ?? 0.6) * 1.6; this.sync();
  }
  get faceObj() { return this.model.face; }
  talk() { this.onTalk?.(this); }
  update(dt) {
    if (this.goal) { const dx = this.goal[0] - this.x, dy = this.goal[1] - this.y, d = Math.hypot(dx, dy); if (d > 0.15) { const s = Math.min(this.speed, d * 3); this.vx += ((dx / d) * s - this.vx) * Math.min(1, 6 * dt); this.vy += ((dy / d) * s - this.vy) * Math.min(1, 6 * dt); } else if (this.goalDone) { const f = this.goalDone; this.goalDone = null; f(); } }
    else if (this.wander) { const t = engine.time + this.id; this.vx += (Math.cos(t * 0.5) * 0.8 + (this.wander[0] - this.x) * 0.2 - this.vx) * dt; this.vy += (Math.sin(t * 0.7) * 0.6 + (this.wander[1] - this.y) * 0.2 - this.vy) * dt; }
    this.physics(dt);
    const L = this.lookAt || this.game.player; let ax = 0, ay = 0; if (L) { ax = L.x - this.x; ay = L.y - this.y; const l = Math.hypot(ax, ay) || 1; ax /= l; ay /= l; }
    this.model.update(dt, { vx: this.vx, vy: this.vy, aimX: ax * 0.8, aimY: ay * 0.6, arms: this.arms });
    this.sync();
  }
  moveTo(x, y, speed) { this.goal = [x, y]; if (speed) this.speed = speed; return new Promise((r) => (this.goalDone = r)); }
  dispose() { this.model.dispose(); this.obj.parent?.remove(this.obj); }
  remove() { super.remove(); this.model.dispose(); }
}

// Muscle-cell firefighter
export class Firefighter extends Entity {
  constructor(game, x, y) {
    super(game, x, y, 1.35); this.name = 'Captain Myo'; this.voice = 'firefighter'; this.team = 'npc'; this.flowK = 0.2; this.drag = 3; this.mass = 6;
    this.root = new THREE.Group(); this.obj.add(this.root); this.parts = {};
    const S = 1.35 / 2.2;
    const body = new THREE.Group(); body.scale.setScalar(S); this.root.add(body); this.bodyG = body;
    for (const n of ['torso', 'arm_L', 'arm_R', 'fist_L', 'fist_R']) { const p = partInPlace('muscle', n); if (p) { this.parts[n] = p; body.add(p); } }
    if (!this.parts.torso) { const t = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 7)); body.add(t); this.parts.torso = t; }
    for (const s of ['L', 'R']) { const a = this.parts['arm_' + s], f = this.parts['fist_' + s]; if (a && f && f.parent !== a) a.attach(f); }
    this.us = []; body.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.3, wobble: 0.015, sheen: 0xffb0a0 }); c.castShadow = true; this.us.push(c.material.userData.u); } });
    const helm = new THREE.Group(); for (const n of ['helmet', 'badge']) { const p = partInPlace('fire_helmet', n); if (p) helm.add(p); } helm.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.2, sheen: 0xffffff }); c.castShadow = true; } });
    helm.position.set(0, 1.55, 0.05); helm.scale.setScalar(1.15); body.add(helm); helm.visible = false; // drill-sergeant campaign hat replaces the fire helmet
    const drill = npcHat('drill', { color: 0xa8864e }); drill.scale.setScalar(2.05); drill.position.set(0, 0.12, 0.02); body.add(drill); this.helmet = drill;
    this.face = new Face({ size: 256, brows: true, browThick: 1.4, eyeSize: 0.85, eyeGap: 1.1, ink: '#1a0606', cheeks: '#ff6a5a' }); this.face.set('happy');
    const fm = faceDecal(this.face, 2.25, 1.1); fm.position.y = 0.25; body.add(fm);
    game.scene.add(this.obj); this.pose = 'idle'; this.poseT = 0; this.t = 0; this.headH = 2.2; this.goal = null; this.speed = 5; this.talkable = false; this.sync();
  }
  setPose(p) { this.pose = p; this.poseT = 0; }
  update(dt) {
    this.t += dt; this.poseT += dt; const t = this.t, P = this.parts;
    if (this.goal) { const dx = this.goal[0] - this.x, dy = this.goal[1] - this.y, d = Math.hypot(dx, dy); if (d > 0.2) { const s = Math.min(this.speed, d * 2.5); this.vx += ((dx / d) * s - this.vx) * Math.min(1, 5 * dt); this.vy += ((dy / d) * s - this.vy) * Math.min(1, 5 * dt); } else if (this.goalDone) { const f = this.goalDone; this.goalDone = null; f(); } }
    this.physics(dt); this.face.update(dt);
    for (const u of this.us) { u.uTime.value += dt; u.uFlash.value = damp(u.uFlash.value, 0, 8, dt); }
    const br = 1 + Math.sin(t * 2) * 0.03; this.bodyG.scale.set(1.35 / 2.2 * br, 1.35 / 2.2 * (2 - br), 1.35 / 2.2);
    let aL = 0.25 + Math.sin(t * 2) * 0.05, aR = -0.25 - Math.sin(t * 2) * 0.05, lift = 0;
    if (this.pose === 'flex') { aL = 2.4 + Math.sin(t * 10) * 0.08; aR = -2.4 - Math.sin(t * 10) * 0.08; lift = 0.1; }
    else if (this.pose === 'punch') { const u = Math.min(1, this.poseT / 0.25); aR = -1.57 * (u < 0.5 ? u * 2 : 2 - u * 2) * 1.2; }
    else if (this.pose === 'block') { aL = 1.4; aR = -1.4; }
    else if (this.pose === 'wave') { aR = -2.6 + Math.sin(t * 12) * 0.4; }
    else if (this.pose === 'hurt') { aL = 0.9; aR = -0.9; }
    else if (this.pose === 'carry') { aL = 1.1; aR = -1.1; }
    else if (this.pose === 'point') { aR = -1.5; }
    if (P.arm_L) P.arm_L.rotation.z = damp(P.arm_L.rotation.z, aL, 12, dt); if (P.arm_R) P.arm_R.rotation.z = damp(P.arm_R.rotation.z, aR, 12, dt);
    this.root.position.y = Math.sin(t * 1.6) * 0.08 + lift; this.root.rotation.z = -this.vx * 0.02;
    const L = this.lookAt || this.game.player; if (L) { const ax = clamp((L.x - this.x) * 0.15, -0.4, 0.4); this.root.rotation.y = damp(this.root.rotation.y, ax, 5, dt); this.face.lookX = ax * 2; }
    this.sync();
  }
  moveTo(x, y, speed) { this.goal = [x, y]; if (speed) this.speed = speed; return new Promise((r) => (this.goalDone = r)); }
  takeHit() { return false; }
  dispose() { this.obj.parent?.remove(this.obj); }
}

// Bone-marrow nurse: checkpoint, healer, reviver
export class Nurse extends Entity {
  constructor(game, x, y) {
    super(game, x, y, 0.8); this.name = 'Nurse Mari'; this.voice = 'nurse'; this.team = 'npc'; this.flowK = 0; this.drag = 4; this.t = 0; this.headH = 1.6; this.talkable = true;
    this.root = new THREE.Group(); this.obj.add(this.root); const S = 0.8 / 1.1; const g = new THREE.Group(); g.scale.setScalar(S); this.root.add(g); this.g = g; this.parts = {};
    for (const n of ['nurse_body', 'nurse_cap', 'syringe', 'bag']) { const p = partInPlace('nurse', n); if (p) { this.parts[n] = p; g.add(p); } }
    if (!this.parts.nurse_body) { const b = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 7)); g.add(b); this.parts.nurse_body = b; }
    this.us = []; g.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.3, wobble: 0.02, sheen: 0xffc0e0, cell: c.name === 'nurse_body', opacity: c.name === 'nurse_body' ? 0.95 : 1, core: 0.8 }); c.castShadow = true; this.us.push(c.material.userData.u); } });
    // (added after the GLB material upgrade so the toon gear keeps its own materials)
    if (this.parts.nurse_cap) this.parts.nurse_cap.visible = false; // field medic: red-cross helmet + armband
    const mh = npcHat('medic'); mh.scale.setScalar(1.12); g.add(mh); const ab = cachedGear('npc:armband', (M) => armband(M, { y: -0.3, r: 1.0 })); ab.scale.setScalar(1.1); g.add(ab); this.kit = [mh, ab];
    this.face = new Face({ size: 256, lashes: true, eyeSize: 1.1, cheeks: '#ff8ab0', ink: '#2a0a1a' }); this.face.set('happy'); this.face.cur.blush = 0.6;
    const fm = faceDecal(this.face, 1.13, 1.2); g.add(fm);
    this.light = new THREE.PointLight(0xffc8e0, 8, 7, 2); this.light.position.set(0, 1.5, 2); this.obj.add(this.light);
    game.scene.add(this.obj); this.anim = 'idle'; this.animT = 0; this.home = [x, y]; this.sync();
  }
  play(a) { this.anim = a; this.animT = 0; }
  talk() { this.game.nurseMenu?.(this); }
  update(dt) {
    this.t += dt; this.animT += dt; this.face.update(dt); const t = this.t, g = this.g;
    for (const u of this.us) { u.uTime.value += dt; u.uFlash.value = damp(u.uFlash.value, 0, 8, dt); }
    let sy = 1 + Math.sin(t * 3) * 0.04, by = Math.sin(t * 2) * 0.1, rz = Math.sin(t * 1.5) * 0.05;
    if (this.anim === 'eat') { const u = this.animT; sy = 1 + Math.sin(u * 20) * 0.12; this.face.set(u < 1.2 ? 'eat' : 'yum'); if (u > 1.6) this.play('burp'); }
    else if (this.anim === 'burp') { const u = this.animT; sy = 1 + Math.max(0, 0.4 - u) * 1.2; rz = Math.sin(u * 30) * 0.1 * Math.max(0, 1 - u); this.face.set(u < 0.8 ? 'laugh' : 'joy'); if (u > 2.2) this.play('idle'); }
    else if (this.anim === 'heal') { sy = 1 + Math.sin(this.animT * 12) * 0.08; this.face.set('joy'); if (this.parts.syringe) this.parts.syringe.rotation.z = Math.sin(this.animT * 10) * 0.4; if (this.animT > 1.5) this.play('idle'); }
    else if (this.anim === 'cheer') { by += Math.abs(Math.sin(t * 9)) * 0.3; this.face.set('joy'); }
    else if (this.anim === 'panic') { rz = Math.sin(t * 25) * 0.12; this.face.set('scared'); }
    else if (this.face.target !== 'neutral' && this.animT > 2) this.face.set('happy');
    g.scale.set(0.8 / 1.1 * (2 - sy), 0.8 / 1.1 * sy, 0.8 / 1.1); this.root.position.y = by; this.root.rotation.z = rz;
    if (this.parts.syringe && this.anim !== 'heal') this.parts.syringe.rotation.z = Math.sin(t * 1.2) * 0.1;
    const P = this.game.player; if (P) this.root.rotation.y = damp(this.root.rotation.y, clamp((P.x - this.x) * 0.1, -0.5, 0.5), 4, dt);
    this.sync();
  }
  takeHit() { return false; }
}
