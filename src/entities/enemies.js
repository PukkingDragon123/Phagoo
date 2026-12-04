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
import { shockwave } from '../gfx/fx.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cachedGear, enemyHat, eyepatch, ammoBelt, medals, warFlag, animateGear } from '../gfx/gear.js';
import { GERMS, onScreen } from './germs.js';
// telegraph helper for the classic germs: freeze, flash, '!' pop; returns the time the attack fires
function warn(e, dur, o = {}) { e.vx *= 0.3; e.vy *= 0.3; e.game.sfx(o.sfx || 'enemy_alert', { pitch: o.pitch ?? 1, vol: 0.55 }); particles.spawn('exclaim', { x: e.x, y: e.y + e.r + 0.5, life: Math.min(0.6, dur), size: 0.6 }); e.face?.set(o.face || 'angry', dur + 0.3); return e.t + dur; }
const tele = (e, end, dur) => { const u = clamp(1 - (end - e.t) / dur); for (const u2 of e.us) u2.uFlash.value = Math.max(u2.uFlash.value, (0.2 + 0.35 * u) * (0.5 + 0.5 * Math.sin(e.t * 40))); e.hitSq = -0.06 - u * 0.16; };

const TINT = { glow: 0xfff2a0, rotten: 0x3a2a30 };
function prep(o, opts = {}) {
  const us = [];
  o.traverse((c) => { if (c.isMesh) { const a = c.material.opacity ?? 1; c.material = upgradeMaterial(c.material, { rough: 0.35, wobble: opts.wobble ?? 0.015, color: opts.color, emissive: opts.emissive, emissiveIntensity: opts.ei, sheen: opts.sheen ?? 0xffe0c0, opacity: a < 1 ? a : 1 }); if (a < 1) { c.material.transparent = true; c.material.depthWrite = false; } c.castShadow = true; c.receiveShadow = true; us.push(c.material.userData.u); } });
  return us;
}
function addFace(group, R, opt, z = 1.0) { const f = new Face({ size: 128, germ: true, ...opt }); const m = faceDecal(f, R * z, 1.2); group.add(m); return f; }
const std = (color) => new THREE.MeshStandardMaterial({ color });
// procedural chapter II germs (no GLB): spiky pollen spore, spider-legged phage, helical pylori, dust mite
function sporeGeo() { const parts = [new THREE.IcosahedronGeometry(0.46, 1)]; const n = 34, cone = new THREE.ConeGeometry(0.075, 0.3, 6).toNonIndexed(); for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996, d = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); const c = cone.clone(); c.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d)); c.translate(d.x * 0.5, d.y * 0.5, d.z * 0.5); parts.push(c); } const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; })); g.computeVertexNormals(); return g; }
function phageModel() {
  const g = new THREE.Group(), head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.42, 0), std(0xcdbbe8)); head.position.y = 0.32; g.add(head);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.12, 0.08, 8), std(0xe8dcf8)); collar.position.y = 0.0; g.add(collar);
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 8), std(0xb8a8dc)); tail.position.y = -0.24; g.add(tail);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 6), std(0xe8dcf8)); plate.position.y = -0.46; g.add(plate);
  const legs = []; for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + 0.3, piv = new THREE.Group(); piv.position.set(Math.cos(a) * 0.14, -0.46, Math.sin(a) * 0.14); piv.rotation.y = -a; const up = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 5), std(0xd8ccf0)); up.position.set(0.18, 0.06, 0); up.rotation.z = -1.0; piv.add(up); const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.012, 0.4, 5), std(0xd8ccf0)); lo.position.set(0.4, -0.08, 0); lo.rotation.z = 0.5; piv.add(lo); g.add(piv); legs.push(piv); }
  return { g, head, legs };
}
function pyloriModel() {
  const g = new THREE.Group(), pts = []; for (let i = 0; i <= 40; i++) { const t = i / 40, a = t * TAU * 1.4; pts.push(new THREE.Vector3((t - 0.5) * 1.4, Math.cos(a) * 0.15, Math.sin(a) * 0.15)); }
  const body = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, 0.21, 12), std(0xbcc47a)); g.add(body);
  for (const p of [pts[0], pts[40]]) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 7), std(0xbcc47a)); c.position.copy(p); g.add(c); }
  return { g, body, tail: pts[0] };
}
function miteModel() {
  const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 7), std(0xd6c4a2)); body.scale.set(1.2, 0.82, 0.9); g.add(body);
  for (let i = 0; i < 3; i++) { const pl = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 7), std(0xbba27c)); pl.scale.set(0.55, 0.28, 0.85); pl.position.set(-0.45 + i * 0.42, 0.62 - Math.abs(i - 1) * 0.06, 0); pl.rotation.z = 0.25 - i * 0.25; g.add(pl); }
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 7), std(0xc8b08c)); head.position.set(1.0, -0.05, 0); g.add(head);
  for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.36, 6), std(0x8a6a48)); m.position.set(1.36, -0.15, s * 0.14); m.rotation.z = -1.9; g.add(m); }
  const legs = []; for (let i = 0; i < 8; i++) { const side = i < 4 ? 1 : -1, k = i % 4, piv = new THREE.Group(); piv.position.set(-0.6 + k * 0.42, -0.45, side * 0.4); const up = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.55, 6), std(0xc0a884)); up.position.set(0, -0.2, side * 0.12); up.rotation.x = side * 0.5; piv.add(up); const lo = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.025, 0.5, 6), std(0xa88e6a)); lo.position.set((k - 1.5) * 0.08, -0.6, side * 0.26); piv.add(lo); g.add(piv); legs.push(piv); }
  return { g, body, legs };
}

export class Enemy extends Entity {
  constructor(game, type, x, y, o = {}) {
    const def = ENEMIES[type];
    super(game, x, y, def.r * (o.scale ?? 1));
    this.type = type; this.def = def; this.variant = o.variant || null; this.team = 'enemy'; this.o = o;
    const vm = this.variant === 'glow' ? 1.3 : this.variant === 'rotten' ? 0.9 : 1;
    this.maxHp = this.hp = Math.round(def.hp * vm * (o.hpMul ?? 1)); this.dmg = def.dmg * (o.dmgMul ?? 1);
    this.drag = 2.6; this.flowK = 0.4; this.mass = 1 + def.r; this.state = 'idle'; this.t = rand(0, 10); this.stunT = 0; this.weakT = 0; this.weakened = false;
    this.face = null; this.us = []; this.facing = 1; this.home = [x, y]; this.atkCd = rand(0.5, 2); this.aggro = false; this.wobble = 0; this.hitSq = 0;
    this.model = new THREE.Group(); this.obj.add(this.model); this.build(); this.dressUp();
    if (this.variant) for (const u of this.us) { u.uTintC.value.set(TINT[this.variant]); u.uTintA.value = this.variant === 'rotten' ? 0.85 : 0.35; if (this.variant === 'glow') { u.uGlow.value = 0.35; u.uGlowC.value.set(0xffe680); } }
    game.scene.add(this.obj); this.sync();
  }
  build() {
    const T = this.type, R = this.r;
    if (GERMS[T]) { GERMS[T].build(this, { prep, addFace }); return; } // chapter III-VII pathogens (germs.js)
    if (T === 'staph' || T === 'dummy') {
      const m = part('staph', 'staph', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1))); m.scale.setScalar(R / 0.62); this.us = prep(m, { color: T === 'dummy' ? 0xffe8c8 : undefined }); this.model.add(m); this.body = m;
      this.face = addFace(this.model, R, { eyeSize: 0.9, ink: '#2a1206' }, 1.02); this.face.set(T === 'dummy' ? 'sleepy' : 'angry');
    } else if (T === 'strep') {
      this.segs = []; const n = 6;
      for (let i = 0; i < n; i++) { const m = part('staph', 'coccus', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 1))); const s = (i === 0 ? 1.25 : 1 - i * 0.07) * R / 0.35; m.scale.setScalar(s); this.us.push(...prep(m, { color: 0xc8f0a0 })); this.segs.push({ m, x: this.x - i * R * 1.5, y: this.y }); (i === 0 ? this.model : this.game.scene).add(m); }
      this.face = addFace(this.segs[0].m, 0.36, { eyeSize: 0.8, ink: '#102a06' }, 1.0); this.face.set('evil'); this.trail = [];
    } else if (T === 'ecoli' || T === 'toxin') {
      const m = part('rod', 'rod', () => new THREE.Mesh(new THREE.CapsuleGeometry(0.42, 1.2, 2, 6).rotateZ(Math.PI / 2))); const s = R / 0.6; m.scale.setScalar(s);
      this.us = prep(m, { color: T === 'toxin' ? 0x8fe36b : 0xe8c890, emissive: T === 'toxin' ? 0x3aff40 : undefined, ei: 0.4 }); this.model.add(m); this.body = m;
      this.face = addFace(this.model, 0.46 * s, { eyeSize: 0.8, ink: T === 'toxin' ? '#0a2a06' : '#2a1606' }, 1.05); this.face.set(T === 'toxin' ? 'smug' : 'evil');
      this.flag = []; for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.07 * s * (1 - i * 0.07), 6, 5), fleshMaterial({ color: 0xffe6b0 })); this.model.add(b); this.flag.push(b); }
    } else if (T === 'spiro') {
      const m = part('spirochete', 'spirochete', () => new THREE.Mesh(new THREE.TorusKnotGeometry(0.5, 0.12, 64, 8, 1, 5))); m.scale.setScalar(R / 0.5 * 0.55); this.us = prep(m, { color: 0xa8f0ff, emissive: 0x30b0ff, ei: 0.3 }); this.model.add(m); this.body = m;
      this.face = addFace(this.model, 0.3, { eyeSize: 0.7, ink: '#06202a' }, 1.0); this.face.set('evil'); this.faceMesh = this.model.children[this.model.children.length - 1]; this.faceMesh.position.x = 1.0;
    } else if (T === 'crab') {
      const g = new THREE.Group(); this.parts = {};
      for (const n of ['carapace', 'claw_L', 'claw_R', 'pincer_L', 'pincer_R', 'leg_L1', 'leg_L2', 'leg_L3', 'leg_R1', 'leg_R2', 'leg_R3', 'eyestalk_L', 'eyestalk_R']) { const p = partInPlace('crab', n); if (p) { this.parts[n] = p; g.add(p); } }
      if (!this.parts.carapace) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 7), new THREE.MeshStandardMaterial({ color: 0x402040 })); c.scale.y = 0.6; g.add(c); this.parts.carapace = c; }
      // pincers are children of claws in the source? re-parent if separate
      for (const s of ['L', 'R']) { const pc = this.parts['pincer_' + s], cl = this.parts['claw_' + s]; if (pc && cl && pc.parent !== cl) cl.attach(pc); }
      g.scale.setScalar(R / 0.95 * 0.95); this.us = prep(g, { emissive: 0xff2aa0, ei: 1.6, sheen: 0xff80d0 }); this.model.add(g); this.body = g; this.guard = true;
    } else if (T === 'biofilm') {
      const m = part('biofilm', 'biofilm', () => new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 7, 0, TAU, 0, Math.PI / 2))); m.scale.setScalar(R / 1.25); this.us = prep(m, { wobble: 0.05 }); this.model.add(m); this.body = m; this.flowK = 0; this.mass = 999; this.spawned = [];
      this.face = addFace(this.model, R * 0.7, { eyeSize: 1.2, ink: '#0a2a10' }, 1.0); this.face.set('evil'); this.model.children[this.model.children.length - 1].position.y = R * 0.35;
    } else if (T === 'spore') {
      const m = new THREE.Mesh(sporeGeo(), std(0xe6cf92)); m.scale.setScalar(R / 0.55); this.us = prep(m, { wobble: 0.03, sheen: 0xfff0c8 }); this.model.add(m); this.body = m; this.flowK = 1.1; this.drag = 2;
      this.face = addFace(this.model, R * 0.86, { eyeSize: 0.8, ink: '#2a1a06' }, 1.0); this.face.set('sleepy');
    } else if (T === 'virus') {
      const v = phageModel(); v.g.scale.setScalar(R / 0.5); this.us = prep(v.g, { wobble: 0.01, sheen: 0xe8d8ff }); this.model.add(v.g); this.body = v.g; this.legs = v.legs;
      this.face = addFace(v.head, 0.42, { eyeSize: 0.75, ink: '#1a0a2a' }, 1.0); this.face.set('evil');
    } else if (T === 'pylori') {
      const p = pyloriModel(); const s = R / 0.55; p.g.scale.setScalar(s); this.us = prep(p.g, { wobble: 0.02, sheen: 0xf0ffc0 }); this.model.add(p.g); this.body = p.g;
      this.face = addFace(this.model, 0.36 * s, { eyeSize: 0.75, ink: '#1a2206' }, 1.05); this.face.set('smug');
      this.flag = []; for (let j = 0; j < 3; j++) for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.06 * s * (1 - i * 0.08), 6, 5), fleshMaterial({ color: 0xf0f0c0 })); b.userData.j = j; b.userData.i = i; this.model.add(b); this.flag.push(b); }
    } else if (T === 'mite') {
      const mm = miteModel(); mm.g.scale.setScalar(R / 1.1); this.us = prep(mm.g, { wobble: 0.015, sheen: 0xfff0d8 }); this.model.add(mm.g); this.body = mm.g; this.legs = mm.legs; this.mass = 8;
      this.face = addFace(this.model, R * 0.92, { eyeSize: 1.1, ink: '#2a1606', brows: true, browThick: 1.3 }, 1.0); this.face.set('evil');
    } else if (T === 'shadow') {
      const m = part('cancer', 'cancer', () => new THREE.Mesh(new THREE.IcosahedronGeometry(4, 1), new THREE.MeshStandardMaterial({ color: 0x200818 }))); m.scale.setScalar(R / 4); this.us = prep(m, { emissive: 0x8a1a24, ei: 0.7, wobble: 0.06, sheen: 0x8a4048 }); // deep tumour red (no neon pink) this.model.add(m); this.body = m;
      this.tendrils = []; for (let i = 1; i <= 6; i++) { const t = partInPlace('cancer', 'tendril_' + i); if (t) { t.traverse((c) => { if (c.isMesh) c.material = upgradeMaterial(c.material, { emissive: 0x8a1a24, ei: 0.5, wobble: 0.08 }); }); t.position.multiplyScalar(R / 4); t.scale.setScalar(R / 4); this.model.add(t); this.tendrils.push(t); } }
      this.face = addFace(this.model, R * 0.98, { eyeSize: 1.4, ink: '#000000', brows: true }, 1.0); this.face.set('evil');
      this.light = new THREE.PointLight(0xff6a50, 8, 9, 2); this.light.position.set(0, 0, 2); this.model.add(this.light);
      this.invuln = true; this.flowK = 0.1; this.drag = 2;
    }
  }
  // SOLDIER-LOOK: enemy-army kit on top of the germ models (visual only; unit-sphere gear scaled to each body)
  dressUp() {
    const T = this.type, R = this.r, roll = Math.random(), put = (parent, g, s, x = 0, y = 0, z = 0) => { g.scale.setScalar(s); g.position.set(x, y, z); parent.add(g); return g; };
    const hat = (kind, o = {}) => cachedGear('hat:' + kind + ':' + (o.color ?? '') + ':' + (o.emblem ?? ''), (M) => enemyHat(kind, M, o));
    const belt = (o = {}) => cachedGear('belt:' + JSON.stringify(o), (M) => ammoBelt(M, o));
    this.gear = [];
    if (GERMS[T]) { GERMS[T].dress?.(this); return; }
    if (T === 'dummy') this.gear.push(put(this.model, hat('paper'), R * 1.02));
    else if (T === 'staph') { this.gear.push(put(this.model, hat(roll < 0.5 ? 'spike' : 'helmet', { color: 0x5a5e3a }), R * 1.02)); if (roll > 0.3) this.gear.push(put(this.model, belt(), R)); }
    else if (T === 'strep' && this.segs) this.gear.push(put(this.segs[0].m, hat('helmet', { color: 0x4a5a32, emblem: 'redstar' }), 0.33, 0, 0.07));
    else if (T === 'ecoli' || T === 'toxin') {
      const s = this.r / 0.6;
      if (T === 'ecoli') { this.gear.push(put(this.model, hat('beret', { color: 0x8a1a28 }), 0.62 * s, -0.12 * s, 0.07 * s)); if (roll < 0.6) this.gear.push(put(this.model, cachedGear('patch', (M) => eyepatch(M)), 0.46 * s * 1.05)); }
      else { this.gear.push(put(this.model, hat('helmet', { color: 0x3a4a2a, emblem: 'biohazard' }), 0.45 * s)); this.gear.push(put(this.model, belt({ tilt: [0.2, 1.35], r: 1.0, n: 8 }), 0.44 * s)); }
    } else if (T === 'spiro' && this.faceMesh) { const f = this.faceMesh.position; this.gear.push(put(this.model, hat('beret', { color: 0x1a2a4a, emblem: 'skull' }), 0.32, f.x - 0.05, f.y)); this.gear.push(put(this.model, cachedGear('patch', (M) => eyepatch(M)), 0.31, f.x, f.y)); }
    else if (T === 'crab' && this.parts?.carapace) {
      this.obj.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(this.parts.carapace), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()); this.model.worldToLocal(c);
      const w = Math.min(sz.x, sz.z) / Math.max(1e-3, this.model.getWorldScale(new THREE.Vector3()).x); this.gear.push(put(this.model, hat('tank'), w * 0.36, c.x, c.y + sz.y * 0.18, c.z));
    } else if (T === 'biofilm') { this.gear.push(put(this.model, hat('officer', { color: 0x24301e, emblem: 'biohazard' }), R * 0.6, 0, R * 0.1)); this.gear.push(put(this.model, cachedGear('flag', (M) => warFlag(M)), R * 0.75, R * 0.62, R * 0.45, -0.3)); }
    else if (T === 'spore') this.gear.push(put(this.model, hat('aviator'), R * 0.86));
    else if (T === 'virus' && this.legs) { const head = this.body.children[0]; this.gear.push(put(head, hat('helmet', { color: 0x4a3a5a, emblem: 'skull' }), 0.43)); }
    else if (T === 'pylori') { const s = this.r / 0.55; this.gear.push(put(this.model, hat('beret', { color: 0x8a1a22 }), 0.4 * s, 0, 0.02 * s)); }
    else if (T === 'mite') { this.gear.push(put(this.model, hat('peaked', { color: 0x4a3a24, emblem: 'star' }), R * 0.62, R * 0.08, R * 0.1)); this.gear.push(put(this.model, cachedGear('medals3', (M) => medals(M, { n: 3, az: 0.5, el: -0.22 })), R * 0.86)); }
    else if (T === 'shadow') this.gear.push(put(this.model, hat('peaked', { color: 0x14101a, emblem: 'skull' }), R * 0.95, 0, R * 0.12));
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
    if (!this.latch) this.physics(dt); else this.ride(dt);
    if (this.poisonT > 0) this.venomTick(dt);
    // contact damage (phages latch on instead of bumping)
    if (P && !P.dead && this.dmg > 0 && !this.weakened && this.stunT <= 0 && d < this.r + P.r * 0.9 && this.type !== 'biofilm' && !this.latch) { if (this.type === 'virus') this.latchOn(P); else P.takeHit({ dmg: this.dmg, kx: dx / d, ky: dy / d, knock: 9, from: [this.x, this.y] }, this); }
    this.face?.update(dt);
    this.animate(dt, dx, dy, d);
    this.sync();
  }
  think(dt, dx, dy, d, sees) {
    const T = this.type, sp = this.def.speed * (this.variant === 'glow' ? 1.15 : 1), nx = dx / d, ny = dy / d;
    const steer = (tx, ty, s, k = 3) => { this.vx += (tx * s - this.vx) * Math.min(1, k * dt); this.vy += (ty * s - this.vy) * Math.min(1, k * dt); };
    const wander = () => { const a = this.t * 0.6 + this.id; steer(Math.cos(a) * 0.6 + (this.home[0] - this.x) * 0.08, Math.sin(a * 1.3) * 0.6 + (this.home[1] - this.y) * 0.08, sp * 0.4, 1.5); };
    if (GERMS[T]) return GERMS[T].think(this, dt, { dx, dy, d, sees, nx, ny, sp, steer, wander });
    if (T === 'dummy') { wander(); return; }
    if (T === 'staph') {
      if (this.state === 'lwind') { tele(this, this.lEnd, 0.45); this.vx *= 0.85; this.vy *= 0.85; if (this.t > this.lEnd) { this.state = 'idle'; this.push(this.ldir[0] * 11, this.ldir[1] * 11); this.game.sfx('punch_whoosh', { pitch: 1.2, vol: 0.5 }); } return; }
      if (this.aggro) { steer(nx + Math.sin(this.t * 3) * 0.3, ny + Math.cos(this.t * 2.6) * 0.3, sp); this.face.set('angry'); if (d < 3.2 && this.atkCd <= 0 && onScreen(this.x, this.y)) { this.atkCd = 2.2; this.ldir = [nx, ny]; this.state = 'lwind'; this.lEnd = warn(this, 0.45, { pitch: 1.4 }); } } else wander(); return;
    }
    if (T === 'strep') {
      if (this.state === 'swind') { tele(this, this.sEnd, 0.4); this.vx *= 0.85; this.vy *= 0.85; if (this.t > this.sEnd) { this.state = 'idle'; this.push(this.sdir[0] * 14, this.sdir[1] * 14); this.game.sfx('punch_whoosh', { pitch: 0.7 }); } return; }
      if (this.aggro) { const a = Math.atan2(dy, dx) + Math.sin(this.t * 5) * 0.9; steer(Math.cos(a), Math.sin(a), sp * (d < 3 ? 1.3 : 1)); if (d < 3 && this.atkCd <= 0 && onScreen(this.x, this.y)) { this.atkCd = 2; this.sdir = [nx, ny]; this.state = 'swind'; this.sEnd = warn(this, 0.4, { pitch: 1.2 }); } }
      else wander(); return;
    }
    if (T === 'ecoli') {
      this.st2 = this.st2 ?? 'roam';
      if (this.aggro) {
        if (this.state === 'dash') { if (this.t > this.dashEnd) { this.state = 'flee'; this.fleeEnd = this.t + 0.9; } }
        else if (this.state === 'flee') { steer(-nx, -ny, sp * 0.8); if (this.t > this.fleeEnd) this.state = 'circle'; }
        else { const a = Math.atan2(dy, dx) + 1.2; steer(Math.cos(a) * 0.6 + nx * (d > 5 ? 1 : -0.3), Math.sin(a) * 0.6 + ny * (d > 5 ? 1 : -0.3), sp * 0.7); if (this.atkCd <= 0 && d < 7 && onScreen(this.x, this.y)) { this.state = 'windup'; this.windEnd = this.t + 0.45; this.atkCd = 2.2; this.game.sfx('enemy_alert', { pitch: 1.4 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.5, life: 0.4, size: 0.6 }); } }
        if (this.state === 'windup') { tele(this, this.windEnd, 0.45); this.vx *= 0.85; this.vy *= 0.85; if (this.t > this.windEnd) { this.state = 'dash'; this.dashEnd = this.t + 0.4; this.vx = nx * sp * 3; this.vy = ny * sp * 3; this.game.sfx('dash', { pitch: 1.3 }); } }
      } else wander(); return;
    }
    if (T === 'toxin') {
      if (this.aggro) { const want = 5; steer(nx * (d > want ? 1 : -0.6), ny * (d > want ? 1 : -0.6) + Math.sin(this.t) * 0.3, sp);
        if (this.state === 'twind') { tele(this, this.tEnd, 0.5); if (this.t > this.tEnd) { this.state = 'idle'; this.game.spawnProjectile(this, this.x + nx * this.r, this.y + ny * this.r, nx * 7, ny * 7, { dmg: this.dmg, poison: 2.5, kind: 'toxin', r: 0.3 }); this.game.sfx('poison_spit', { pitch: 0.8 }); this.hitSq = 0.3; } }
        else if (this.atkCd <= 0 && onScreen(this.x, this.y)) { this.atkCd = 2.4 + rand(0, 1); this.state = 'twind'; this.tEnd = warn(this, 0.5, { sfx: 'bubble', pitch: 0.7 }); }
      } else wander();
      if (Math.random() < dt * 1.2) this.game.toxinCloud?.(this.x, this.y, this);
      return;
    }
    if (T === 'spiro') {
      if (this.state === 'idle' || this.state === 'cling') {
        // cling to nearest wall
        const F = this.game.room.field, g = [0, 0]; F.grad(this.x, this.y, g); steer(g[0], g[1], 2.5, 2); this.state = 'cling';
        if (this.aggro && this.atkCd <= 0 && d < 9 && onScreen(this.x, this.y)) { this.state = 'aim'; this.aimEnd = this.t + 0.65; this.game.sfx('enemy_alert'); particles.spawn('exclaim', { x: this.x, y: this.y + 0.9, life: 0.5, size: 0.6 }); }
      } else if (this.state === 'aim') { tele(this, this.aimEnd, 0.65); this.vx *= 0.8; this.vy *= 0.8; if (this.aimEnd - this.t > 0.2) this.dir = Math.atan2(dy, dx); if (this.t > this.aimEnd) { this.state = 'lunge'; this.lungeEnd = this.t + 0.55; this.vx = Math.cos(this.dir) * sp * 3.2; this.vy = Math.sin(this.dir) * sp * 3.2; this.game.sfx('dash'); } }
      else if (this.state === 'lunge') { if (this.t > this.lungeEnd) { this.state = 'cling'; this.atkCd = 2; } }
      return;
    }
    if (T === 'crab') {
      if (this.aggro) {
        this.facing = Math.sign(dx) || this.facing;
        if (this.state === 'snap') { this.vx *= 0.9; if (this.t > this.snapEnd) { this.state = 'chase'; } return; }
        steer(nx, ny * 0.8, sp * (d > 3 ? 1 : 0.4));
        if (d < 2.6 && this.atkCd <= 0) { this.state = 'snapwind'; this.snapAt = this.t + 0.5; this.atkCd = 1.8; this.game.sfx('crab_snap', { pitch: 0.7 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.4, life: 0.4, size: 0.6 }); }
        if (this.state === 'snapwind') tele(this, this.snapAt, 0.5);
        if (this.state === 'snapwind' && this.t > this.snapAt) { this.state = 'snap'; this.snapEnd = this.t + 0.35; this.push(nx * 12, ny * 12); this.game.sfx('crab_snap'); const P = this.game.player; if (P && this.dist(P) < this.r + P.r + 1.3) P.takeHit({ dmg: this.dmg * 1.3, masks: 2, heavy: true, kx: nx, ky: ny, knock: 14, from: [this.x, this.y] }, this); }
      } else wander(); return;
    }
    if (T === 'spore') {
      if (this.state === 'inflate') { this.vx *= 0.9; this.vy *= 0.9; this.hitSq = -0.12 - (1 - (this.puffAt - this.t) / 0.7) * 0.25; if (this.t > this.puffAt) this.puff(); return; }
      if (this.aggro) { steer(nx + Math.sin(this.t * 1.7) * 0.4, ny + Math.cos(this.t * 1.3) * 0.4, sp, 1.2); this.face.set('evil'); if (d < 2.6 && this.atkCd <= 0) { this.state = 'inflate'; this.puffAt = this.t + 0.7; this.game.sfx('enemy_alert', { pitch: 1.6, vol: 0.6 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.5, life: 0.5, size: 0.6 }); } }
      else { this.face.set('sleepy'); steer(Math.cos(this.t * 0.4 + this.id) * 0.5 + (this.home[0] - this.x) * 0.04, Math.sin(this.t * 0.5 + this.id) * 0.4 + (this.home[1] - this.y) * 0.04, sp * 0.5, 1); }
      return;
    }
    if (T === 'virus') {
      if (this.latch) return;
      if (this.aggro) {
        if (this.state === 'hop') { if (this.t > this.hopEnd) this.state = 'idle'; }
        else if (this.state === 'crouch') { tele(this, this.cEnd, 0.35); this.vx *= 0.8; this.vy *= 0.8; if (this.t > this.cEnd) { this.state = 'hop'; this.hopEnd = this.t + 0.5; this.vx = this.hdir[0] * sp * 3.4; this.vy = this.hdir[1] * sp * 3.4; this.hitSq = 0.3; this.game.sfx('dash', { pitch: 1.8, vol: 0.5 }); } }
        else { steer(nx * 0.4, ny * 0.4 + 0.15, sp * 0.5, 2); if (this.atkCd <= 0 && d < 7.5 && onScreen(this.x, this.y)) { this.state = 'crouch'; this.hdir = [nx, ny]; this.atkCd = 1.5 + rand(0, 0.6); this.cEnd = warn(this, 0.35, { pitch: 1.8 }); } }
      } else wander();
      return;
    }
    if (T === 'pylori') {
      const acid = this.game.acidY != null && this.y < this.game.acidY, spd = sp * (acid ? 1.45 : 1);
      if (this.aggro) {
        if (this.state === 'screw') { if (this.t > this.screwEnd) { this.state = 'circle'; this.atkCd = 1.8 + rand(0, 0.8); } }
        else if (this.state === 'wind') { tele(this, this.windEnd, 0.45); this.vx *= 0.85; this.vy *= 0.85; if (this.t > this.windEnd) { this.state = 'screw'; this.screwEnd = this.t + 0.5; this.vx = nx * spd * 3; this.vy = ny * spd * 3; this.game.sfx('dash', { pitch: 0.9 }); } }
        else { const a = Math.atan2(dy, dx) + 1.4; steer(Math.cos(a) * 0.7 + nx * (d > 4.5 ? 0.8 : -0.4), Math.sin(a) * 0.7 + ny * (d > 4.5 ? 0.8 : -0.4), spd * 0.8);
          if (this.state === 'pwind') { tele(this, this.pEnd, 0.4); if (this.t > this.pEnd) { this.state = 'circle'; this.game.spawnProjectile(this, this.x + nx * this.r, this.y + ny * this.r, nx * 8, ny * 8, { dmg: this.dmg * 0.7, poison: 1.2, kind: 'acid', r: 0.28 }); this.game.sfx('poison_spit', { pitch: 1.2 }); this.hitSq = 0.3; } }
          else if (this.atkCd <= 0 && onScreen(this.x, this.y)) { if (Math.random() < 0.5 && d < 8) { this.state = 'wind'; this.windEnd = this.t + 0.45; this.game.sfx('enemy_alert', { pitch: 1.1 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.5, life: 0.45, size: 0.6 }); } else { this.atkCd = 1.9 + rand(0, 0.6); this.state = 'pwind'; this.pEnd = warn(this, 0.4, { sfx: 'bubble', pitch: 1.2 }); } } }
      } else wander();
      return;
    }
    if (T === 'mite') {
      this.facing = Math.sign(dx) || this.facing;
      if (this.state === 'charge') { if (this.t > this.chEnd) { this.state = 'chase'; this.atkCd = 1.3; } return; }
      if (this.state === 'cwind') { tele(this, this.cwEnd, 0.65); this.vx *= 0.85; this.vy *= 0.85; if (this.t > this.cwEnd) { this.state = 'charge'; this.chEnd = this.t + 0.55; this.vx = this.cdir[0] * sp * 4.4; this.vy = this.cdir[1] * sp * 4.4; this.game.sfx('dash', { pitch: 0.55 }); engine.shake(0.2); } return; }
      if (this.state === 'swind') { this.vx *= 0.8; this.vy *= 0.8; this.hitSq = -0.3; if (this.t > this.swEnd) this.stomp(); return; }
      if (!this.aggro) { wander(); return; }
      steer(nx, ny, sp * (d > 4 ? 1 : 0.5), 2.5);
      this.layT = (this.layT ?? 4) - dt; if (this.layT <= 0) { this.layT = 7.5; this.layEggs(); }
      if (this.atkCd <= 0) {
        if (d < 3.4) { this.state = 'swind'; this.swEnd = this.t + 0.55; this.game.sfx('enemy_alert', { pitch: 0.5 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.6, life: 0.5, size: 0.8 }); }
        else if (d < 12) { this.state = 'cwind'; this.cdir = [nx, ny]; this.cwEnd = this.t + 0.65; this.game.sfx('roar', { pitch: 1.6, vol: 0.5 }); particles.spawn('exclaim', { x: this.x, y: this.y + this.r + 0.6, life: 0.6, size: 0.8 }); }
      }
      return;
    }
    if (T === 'biofilm') {
      this.vx = this.vy = 0;
      if (this.state === 'bwind') { tele(this, this.bEnd, 0.6); this.hitSq = 0.1 + clamp(1 - (this.bEnd - this.t) / 0.6) * 0.4; if (this.t < this.bEnd) return; this.state = 'idle'; }
      else if (this.aggro && this.atkCd <= 0 && onScreen(this.x, this.y)) { this.state = 'bwind'; this.bEnd = warn(this, 0.6, { sfx: 'bubble', pitch: 0.6 }); return; }
      if (this.state === 'idle' && this.bEnd && this.t >= this.bEnd && this.t - this.bEnd < 0.1) {
        this.atkCd = 2.8; this.hitSq = 0.5; this.bEnd = 0;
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
    if (GERMS[T]) { GERMS[T].animate?.(this, dt); if (this.weakened) this.model.rotation.z += Math.sin(t * 8) * 0.15; return; }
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
    if (T === 'spore' && this.body) { this.body.rotation.z += dt * 0.5; this.body.rotation.x += dt * 0.3; if (this.state === 'inflate') { const k = 1 + (1 - Math.max(0, this.puffAt - this.t) / 0.7) * 0.45; this.model.scale.multiplyScalar(k); } }
    if (T === 'virus' && this.legs) { const hop = this.state === 'hop' || this.latch; this.legs.forEach((l, i) => (l.rotation.z = hop ? -0.5 : Math.sin(t * 10 + i * 1.7) * 0.25)); this.model.rotation.z = this.latch ? Math.atan2(this.latch[1], this.latch[0]) + Math.PI / 2 : Math.sin(t * 2) * 0.1; }
    if (T === 'pylori') {
      const sp = Math.hypot(this.vx, this.vy), ang = sp > 0.5 ? Math.atan2(this.vy, this.vx) : (this.ang ?? 0); this.ang = ang;
      const face = Math.cos(ang) >= 0 ? 1 : -1; this.model.rotation.z = face > 0 ? ang : ang - Math.PI; this.model.scale.x *= face; if (this.body) this.body.rotation.x += dt * (this.state === 'screw' ? 26 : 5);
      const s = this.r / 0.55; this.flag.forEach((b) => { const i = b.userData.i, j = b.userData.j; b.position.set(-0.85 * s - i * 0.13 * s, (j - 1) * 0.12 * s + Math.sin(t * 16 - i * 0.9 + j * 2) * 0.06 * s * (1 + i * 0.3), (j - 1) * 0.05); });
    }
    if (T === 'mite' && this.legs) { const walk = Math.min(1, Math.hypot(this.vx, this.vy) / 2 + 0.25); this.model.scale.x *= this.facing; this.legs.forEach((l, i) => (l.rotation.z = Math.sin(t * 13 * walk + i * 1.6) * 0.4)); if (this.state === 'cwind') this.model.rotation.z = Math.sin(t * 40) * 0.05; }
    if (T === 'shadow' && this.tendrils) this.tendrils.forEach((tt, i) => { tt.rotation.z = Math.sin(t * 1.5 + i) * 0.3; tt.rotation.x = Math.cos(t * 1.1 + i) * 0.2; });
    if (this.weakened) this.model.rotation.z = Math.sin(t * 8) * 0.15;
    if (T === 'biofilm' && this.gear?.length) animateGear(this.gear[1], dt, t);
  }
  takeHit(h, src) {
    if (!this.alive || this.grabbed) return false;
    if (this.latch) this.unlatch(true);
    const gh = GERMS[this.type]?.hit?.(this, h, src); if (gh === true || gh === false) return gh; if (gh) h = gh; // germ-specific defences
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
  makeWeak() { this.weakened = true; this.weakT = 7 * (1 + (this.game.player?.st?.weakT || 0)); if (this.latch) this.unlatch(); this.game.sfx('stun'); this.game.onWeak?.(this); }
  // poison on germs only bites with the Venom Granules node (and acid hazards call this too)
  venomTick(dt, extra = 0) {
    this.poisonT = Math.max(0, (this.poisonT || 0) - dt); const v = (this.game.player?.st?.venom || 0) + extra; if (Math.random() < dt * 5) particles.spawn('poison', { x: this.x + rand(-0.5, 0.5) * this.r, y: this.y + this.r * 0.8, vy: 0.8, life: 0.5, size: 0.28 });
    if (!v || this.invuln || this.weakened) return; this.venomAcc = (this.venomAcc || 0) + v * dt; if (this.venomAcc < 3) return;
    const n = Math.floor(this.venomAcc); this.venomAcc -= n; this.hp = Math.max(1, this.hp - n); for (const u of this.us) u.uFlash.value = Math.max(u.uFlash.value, 0.35); this.game.damageNumber(this.x, this.y + this.r, n);
    if (this.hp <= this.weakAt && this.def.digest && !this.o.noWeak) this.makeWeak();
  }
  // ---- chapter II specials ----
  puff() {
    this.state = 'idle'; this.atkCd = 3.2; this.hitSq = 0.6; this.face?.set('laugh', 0.6); this.game.sfx('toxin_cloud', { pitch: 1.3 }); this.game.sfx('splash', { pitch: 1.4, vol: 0.5 });
    particles.burst('smoke', this.x, this.y, 18, { speed: [2, 6], life: 1.3, size: 0.8, size1: 2, color: 0xd8c488, alpha: 0.6 });
    const P = this.game.player; if (P && !P.dead && this.dist(P) < 2.7 + P.r) { P.takeHit({ dmg: this.dmg, kx: P.x - this.x, ky: P.y - this.y, knock: 6, poison: 1.5, from: [this.x, this.y] }, this); P.slowT = Math.max(P.slowT || 0, 1.5); }
  }
  latchOn(P) {
    if (P.iframes > 0 || P.dashT > 0 || P.shield?.up) return; const l = Math.hypot(this.x - P.x, this.y - P.y) || 1;
    this.latch = [(this.x - P.x) / l, (this.y - P.y) / l]; this.latchT = 5; this.drainT = 0.4; this.solid = false; this.state = 'latch'; this.face?.set('laugh');
    this.game.sfx('membrane_tear', { pitch: 1.6, vol: 0.6 }); this.game.floatText(P.x, P.y + 1.3, 'LATCHED! Spin to shake it off!', '#e0c8ff');
    if (!this.game._latchHint) { this.game._latchHint = true; this.game.hud?.hint('A virus is draining you! Hold & release SPACE to SPIN it off!', 5); }
  }
  ride(dt) {
    const P = this.game.player; if (!P || P.dead) return this.unlatch();
    const k = P.R + this.r * 0.55; this.x = P.x + this.latch[0] * k; this.y = P.y + this.latch[1] * k; this.vx = P.vx; this.vy = P.vy; P.slowT = Math.max(P.slowT || 0, 0.25);
    this.drainT -= dt; if (this.drainT <= 0 && !this.game.cutscene) { this.drainT = 0.6; if (P.chipDamage) P.chipDamage(this.dmg * 0.5, true); else P.hp = Math.max(1, P.hp - this.dmg * 0.5); P.lastHitT = 0; P.model.flash = 0.5; particles.burst('splat', this.x, this.y, 3, { speed: [1, 3], life: 0.4, size: 0.3, color: 0xe0c8ff }); this.game.sfx('engulf_mash', { pitch: 1.7, vol: 0.4 }); }
    this.latchT -= dt; if (this.latchT <= 0 || (P.spinning && P.spinC > 0.35) || P.dashT > 0) this.unlatch(true);
  }
  unlatch(knock) {
    const L = this.latch; if (!L) return; this.latch = null; this.solid = true; this.state = 'idle'; this.stunT = 0.8; this.atkCd = 1.6;
    if (knock) { this.vx = L[0] * 12; this.vy = L[1] * 12; this.game.floatText(this.x, this.y + this.r + 0.3, 'Shaken off!', '#e0c8ff'); }
  }
  stomp() {
    this.state = 'chase'; this.atkCd = 1.5; this.hitSq = 0.6; const R = 3.4; engine.shake(0.5); this.game.sfx('boss_slam', { pitch: 1.3, vol: 0.7 }); shockwave(this.game.scene, this.x, this.y, 0.5, R, 0.45, 0xffe0b0);
    particles.burst('smoke', this.x, this.y - this.r * 0.6, 14, { speed: [3, 8], life: 0.8, size: 0.9, size1: 1.8, color: 0xc8b090, alpha: 0.6 }); this.game.blastRBC(this.x, this.y, R, 60);
    const P = this.game.player; if (P && !P.dead && this.dist(P) < R + P.r) P.takeHit({ dmg: this.dmg * 1.1, kx: P.x - this.x, ky: P.y - this.y + 0.5, knock: 16, from: [this.x, this.y] }, this);
  }
  layEggs() {
    const kids = (this.kids ||= []).filter((e) => e.alive); this.kids = kids; if (kids.length >= 4) return; this.hitSq = 0.45; this.face?.set('smug', 0.8); this.game.sfx('splash', { pitch: 0.8 });
    for (let i = 0; i < 2; i++) { const e = this.game.spawnEnemy('spore', this.x - this.facing * this.r, this.y + (i ? 0.6 : -0.6), { hpMul: 0.7, scale: 0.8, sight: 20 }); e.aggro = true; e.push(-this.facing * 6, (i ? 1 : -1) * 4); this.kids.push(e); }
  }
  die() {
    if (!this.alive) return;
    GERMS[this.type]?.die?.(this);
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
    const col = o.col ?? { toxin: 0x8cff5a, slime: 0xa0ff90, poison: 0x8cff5a, boss: 0xd8c040, acid: 0xd0d050, tar: 0x4a4044, phage: 0xcdbbe8, shard: 0xfff0d0, spike: 0xf4d8c0, virion: 0xf0e6c8, core: 0xc89838, merozoite: 0xf4c8b8, embolus: 0xd8b070, fibrin: 0xf6ecdc, rna: 0xe8f0a8, pus: 0xf0e090 }[o.kind] ?? 0xffffff;
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(this.r, 1), fleshMaterial({ color: col, emissive: col, wobble: 0.08 })); m.material.emissiveIntensity = 0.8; m.material.userData.u.uGlow.value = 0.6; m.material.userData.u.uGlowC.value.set(col);
    this.mesh = m; this.obj.add(m); game.scene.add(this.obj); this.col = col; this.sync();
  }
  update(dt) {
    this.life -= dt; this.mesh.material.userData.u.uTime.value += dt * 3; this.mesh.rotation.z += dt * 5;
    if (this.o.homing) { let best = null, bd = 11; for (const e of this.game.entities) if (e.alive && e.team === 'enemy' && !e.invuln && !e.grabbed && !e.weakened) { const dd = Math.hypot(e.x - this.x, e.y - this.y); if (dd < bd) { bd = dd; best = e; } } if (best) { const sp = Math.max(9, Math.hypot(this.vx, this.vy)), k = Math.min(1, dt * 7); this.vx += ((best.x - this.x) / bd * sp - this.vx) * k; this.vy += ((best.y - this.y) / bd * sp - this.vy) * k; } }
    if (Math.random() < dt * 30) particles.spawn(this.o.kind === 'slime' ? 'bubble' : 'poison', { x: this.x, y: this.y, z: 0.2, life: 0.35, size: this.r * 0.9, size1: 0.05, color: this.col });
    this.physics(dt);
    if (this.onWall || this.life <= 0) return this.pop();
    const hits = this.game.attack(this, { x: this.x, y: this.y, r: this.r }, { id: this.id, dmg: this.o.dmg ?? 8, kx: this.vx, ky: this.vy, knock: 5, poison: this.o.poison, type: this.o.kind === 'poison' ? 'poison' : 'proj', stun: 0.1, from: [this.x - this.vx, this.y - this.vy] }, true);
    if (hits.length) { if (this.o.slow) for (const h of hits) if (h.e === this.game.player) h.e.slowT = Math.max(h.e.slowT || 0, this.o.slow); return this.pop(); }
    this.sync();
  }
  pop() { particles.burst(this.o.kind === 'slime' || this.o.kind === 'phage' || this.o.kind === 'shard' ? 'bubble' : this.o.kind === 'tar' ? 'smoke' : 'poison', this.x, this.y, 8, { speed: [1, 4], life: 0.4, size: 0.35, color: this.col }); this.game.sfx('poison_hit', { vol: 0.5 }); this.o.onPop?.(this); this.game.removeEntity(this); }
}
