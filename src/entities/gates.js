// Skill gates & secrets for chapters III–VII (map chars, grouped into runs by chapter3.js):
//   V valve     — one-way leaflets that part on a rhythm; only a DASH gets through the brief opening (snap = 1 mask)
//   H phase     — endothelial tight-junction membrane; only a PHASE dash (diapedesis) slips through (kind 'phase')
//   B clot      — fibrin + trapped red cells; only a full-charge CLOT BREAKER punch (h.breaker) shatters it
//   L fat       — lipid plug (steatosis / atheroma); only ACID rounds (h.acid) melt it
//   W false     — a fake tissue wall hiding a secret room; any hit cracks it
//   Y cache     — Brigade supply cache: mats + glucose, once
// Gates are segments: blocks() returns the nearest point, x/y track the point nearest the player so melee hits land.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { upgradeMaterial, cellMaterial } from '../gfx/materials.js';
import { particles } from '../gfx/particles.js';
import { shockwave } from '../gfx/fx.js';
import { engine } from '../core/engine.js';
import { rand, TAU, clamp, damp } from '../core/math.js';
import { S, trophy, hasSkill, addMats, save } from '../game/state.js';

const flat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.55, flatShading: true, emissive: new THREE.Color(o.emissive ?? 0), emissiveIntensity: o.ei ?? 0 });
function nearestOnSeg(px, py, x0, y0, x1, y1) { const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1e-6, t = clamp(((px - x0) * dx + (py - y0) * dy) / l2); return [x0 + dx * t, y0 + dy * t, t]; }
const HINT = {
  valve: () => hasSkill('dash') ? 'The valve parts for a split second... DASH (SHIFT) through when it opens!' : 'A one-way valve. Something FAST could slip through...',
  phase: () => hasSkill('phase') ? 'PHASE-DASH (SHIFT) straight through the membrane!' : 'Tight junctions. Real white cells squeeze through by DIAPEDESIS... you can\'t. Yet.',
  clot: () => hasSkill('breaker') ? 'Charge your punch ALL the way (amber glow), then release!' : 'A rock-hard fibrin clot. Bullets bounce. You need a stronger punch...',
  fat: () => hasSkill('acid') ? 'Shoot it! Acid rounds melt fat.' : 'A greasy fat plug. Something CORROSIVE would melt it...',
};

export class Gate extends Entity {
  // cells: [[x,y],...] world-space cell centres of one contiguous run; key: persistence id (room + char + index)
  constructor(game, kind, cells, key, theme) {
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]), vert = Math.max(...ys) - Math.min(...ys) >= Math.max(...xs) - Math.min(...xs);
    const x0 = vert ? xs[0] : Math.min(...xs) - 0.5, x1 = vert ? xs[0] : Math.max(...xs) + 0.5, y0 = vert ? Math.min(...ys) - 0.5 : ys[0], y1 = vert ? Math.max(...ys) + 0.5 : ys[0];
    super(game, (x0 + x1) / 2, (y0 + y1) / 2, kind === 'phase' ? 0.45 : kind === 'valve' ? 0.55 : 0.75);
    Object.assign(this, { kind, key, vert, x0, y0, x1, y1, len: Math.hypot(x1 - x0, y1 - y0), t: rand(0, 3), team: 'prop', flowK: 0, mass: 999, pushable: false, theme });
    this.hp = kind === 'fat' ? 90 : kind === 'false' ? 28 : 1; this.maxHp = this.hp; this.solidBlock = kind === 'clot' || kind === 'fat';
    if (kind === 'phase') this.phase = true;
    this.state = 'shut'; this.sT = rand(0.5, 2); this.us = []; this.cx = (x0 + x1) / 2; this.cy = (y0 + y1) / 2; this.ang = Math.atan2(y1 - y0, x1 - x0);
    this.root = new THREE.Group(); this.root.position.set(this.cx, this.cy, 0); this.root.rotation.z = this.ang; game.scene.add(this.root); this.build();
  }
  build() {
    const L = this.len, K = this.kind, r = this.root, add = (m) => { m.castShadow = true; m.receiveShadow = true; r.add(m); return m; };
    if (K === 'valve') {
      // two cusps hinged at either wall, meeting in the middle (pale fibrous tissue)
      const mat = flat(0xf6ead8, { emissive: 0xffb060, ei: 0 }); this.vmat = mat; this.leaves = [];
      for (const s of [-1, 1]) { const hinge = new THREE.Group(); hinge.position.x = s * L / 2; const g = new THREE.ConeGeometry(0.55, L / 2 + 0.2, 5, 1); g.rotateZ(s * Math.PI / 2); g.translate(-s * (L / 4 + 0.1), 0, 0); const m = add(new THREE.Mesh(g, mat)); m.scale.set(1, 0.55, 1.6); hinge.add(m); r.add(hinge); this.leaves.push({ hinge, s }); }
      for (const s of [-1, 1]) { const ring = add(new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.16, 5, 8), flat(0xe8d2b8))); ring.position.x = s * L / 2; ring.rotation.y = Math.PI / 2; }
    } else if (K === 'phase') {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(L, 1.2, Math.max(2, Math.round(L * 2)), 2), cellMaterial({ color: 0xeaf4ff, sheen: 0x9ccaf0, opacity: 0.55, core: 0.15, wobble: 0.05 })); m.rotation.x = Math.PI / 2; m.material.side = THREE.DoubleSide; r.add(m); this.us.push(m.material.userData.u); this.sheet = m;
      const seam = new THREE.CylinderGeometry(0.07, 0.07, 1.5, 4), sm = flat(0xc8dcf0, { emissive: 0x9ccaf0, ei: 0.4 }); this.seams = [];
      for (let i = 0; i <= Math.round(L / 0.9); i++) { const s = add(new THREE.Mesh(seam, sm)); s.position.x = -L / 2 + i * 0.9; s.rotation.x = Math.PI / 2; this.seams.push(s); }
      for (let i = 0; i < Math.round(L / 1.1); i++) { const c = add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.35, 1), flat(0xe0ecf8))); c.position.set(-L / 2 + 0.55 + i * 1.1, 0, -0.7); c.scale.set(1.3, 0.5, 0.9); }
    } else if (K === 'clot') {
      const fib = flat(0xf4e0c8, { rough: 0.7 }), red = flat(0xb81e2a, { rough: 0.4 }), n = Math.max(3, Math.round(L * 1.6));
      for (let i = 0; i < n; i++) { const m = add(new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.12, 7), red)); m.position.set(-L / 2 + 0.3 + rand(0, L - 0.6), rand(-0.45, 0.45), rand(-0.6, 0.7)); m.rotation.set(rand(0, TAU), rand(0, TAU), 0); m.scale.set(1, 1, 1); }
      for (let i = 0; i < n * 1.4; i++) { const m = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 3), fib)); m.position.set(-L / 2 + rand(0, L), rand(-0.4, 0.4), rand(-0.6, 0.7)); m.rotation.set(rand(0, TAU), rand(0, TAU), rand(0, TAU)); }
      const core = add(new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), flat(0x8a1420, { rough: 0.5 }))); core.scale.set(L / 2 + 0.2, 0.7, 0.9); this.core = core;
    } else if (K === 'fat') {
      const n = Math.max(3, Math.round(L * 1.2)); this.globs = [];
      for (let i = 0; i < n; i++) { const m = add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), upgradeMaterial(flat(0xffe48a, { rough: 0.25 }), { wobble: 0.04, sheen: 0xfff4c0 }))); m.position.set(-L / 2 + (i + 0.5) * (L / n), rand(-0.25, 0.25), rand(-0.4, 0.5)); m.scale.setScalar(rand(0.9, 1.35)); this.globs.push(m); this.us.push(m.material.userData.u); }
    } else if (K === 'false') {
      const w = this.theme?.wall || [0.9, 0.6, 0.55], col = new THREE.Color(w[0], w[1], w[2]).multiplyScalar(0.82), mat = flat(col.getHex(), { rough: 0.8 });
      const n = Math.max(2, Math.round(L)); for (let i = 0; i < n; i++) { const m = add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 0), mat)); m.position.set(-L / 2 + (i + 0.5) * (L / n), rand(-0.15, 0.15), rand(-0.8, 0.2)); m.scale.set(rand(0.8, 1.1), rand(0.9, 1.3), 1.4); m.rotation.set(rand(0, 1), rand(0, 1), rand(0, TAU)); }
      const crack = flat(col.clone().multiplyScalar(0.55).getHex()); for (let i = 0; i < 3; i++) { const c = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.05), crack)); c.position.set(rand(-L / 2 + 0.3, L / 2 - 0.3), 0.2, 0.75); c.rotation.z = rand(-0.6, 0.6); }
      this.fmat = mat;
    }
  }
  blocks(e) { const [x, y] = nearestOnSeg(e.x, e.y, this.x0, this.y0, this.x1, this.y1); return [x, y, this.r]; }
  sync() {}
  update(dt) {
    this.t += dt; const P = this.game.player;
    if (P) { const [x, y] = nearestOnSeg(P.x, P.y, this.x0, this.y0, this.x1, this.y1); this.x = x; this.y = y; }
    for (const u of this.us) { u.uFlash.value = damp(u.uFlash.value, 0, 10, dt); u.uTime.value += dt; }
    const near = P && Math.hypot(P.x - this.x, P.y - this.y) < this.r + P.r + 0.35;
    if (near && !P.dead && (this.kind !== 'phase' || !P.phasing) && (this.kind !== 'valve' || this.state !== 'open')) this.hint();
    if (this.kind === 'valve') this.updValve(dt, P);
    else if (this.kind === 'phase') { this.sheet.material.userData.u.uTime.value += dt * (P?.phasing && near ? 6 : 1); this.seams.forEach((s, i) => (s.scale.y = 1 + Math.sin(this.t * 3 + i) * 0.08)); if (P?.phasing && near && Math.random() < 0.6) particles.spawn('ring', { x: this.x, y: this.y, life: 0.3, size: 0.3, size1: 1.6, color: 0xc8e4ff, alpha: 0.6 }); }
    else if (this.kind === 'fat') this.globs.forEach((m, i) => { m.position.y += Math.sin(this.t * 2 + i) * dt * 0.05; });
    else if (this.kind === 'clot' && this.core) this.core.rotation.x = Math.sin(this.t * 0.8) * 0.06;
    this.antiTunnel(P);
  }
  // a 26 u/s dash at a low frame rate moves ~1.3 units per frame: never let the player hop across a closed gate's line
  antiTunnel(P) {
    if (!P || P.dead) { this.pside = 0; return; }
    const v = this.vert, along = v ? P.y : P.x, lo = (v ? this.y0 : this.x0) - P.r * 0.5, hi = (v ? this.y1 : this.x1) + P.r * 0.5, line = v ? this.x0 : this.y0;
    const d = (v ? P.x : P.y) - line, side = Math.abs(d) < 1e-4 ? this.pside || 0 : Math.sign(d);
    const pass = this.solid === false || (this.kind === 'phase' && P.phasing);
    if (!pass && this.pside && side && side !== this.pside && along > lo && along < hi) {
      const back = line + this.pside * (this.r + P.r); if (v) { P.x = back; P.vx = 0; } else { P.y = back; P.vy = 0; }
      return;
    }
    this.pside = side;
  }
  hint() { const g = this.game; if (engine.time - (this._hT ?? -9) < 3.5 || !HINT[this.kind]) return; this._hT = engine.time; g.floatText(this.x, this.y + 1.2, HINT[this.kind](), '#ffe8b8'); }
  // valve rhythm: shut -> warn (shiver + amber glow, 0.6s) -> open (0.45s, dash only) -> snap shut (hurts anyone inside)
  updValve(dt, P) {
    const g = this.game, beat = g.bpm ? 60 / g.bpm : 0; this.sT -= dt;
    if (this.state === 'shut' && this.sT <= 0) { this.state = 'warn'; this.sT = 0.6; if (P && Math.hypot(P.x - this.cx, P.y - this.cy) < 12) g.sfx('heartbeat', { pitch: 1.3, vol: 0.5 }); }
    else if (this.state === 'warn' && this.sT <= 0) { this.state = 'open'; this.sT = 0.45; if (P && Math.hypot(P.x - this.cx, P.y - this.cy) < 12) g.sfx('door', { pitch: 1.4, vol: 0.5 }); }
    else if (this.state === 'open' && this.sT <= 0) {
      this.state = 'shut'; this.sT = beat ? beat * 2 - 1.05 + 0.6 : 1.6; g.sfx('crab_snap', { pitch: 0.6, vol: 0.55 });
      if (P && !P.dead && Math.hypot(P.x - this.x, P.y - this.y) < this.r + P.r * 0.8 && P.dashing <= 0) { const n = this.vert ? Math.sign(P.x - this.cx) || 1 : 0, m = this.vert ? 0 : Math.sign(P.y - this.cy) || 1; P.takeHit({ dmg: 10, masks: 1, kx: n, ky: m, knock: 12, from: [this.x - n, this.y - m] }, this); }
    }
    const open = this.state === 'open' ? 1 : 0, shiver = this.state === 'warn' ? Math.sin(this.t * 60) * 0.06 : 0;
    this.openK = damp(this.openK ?? 0, open, open ? 22 : 30, dt);
    for (const l of this.leaves) l.hinge.rotation.y = l.s * (this.openK * 1.35) + shiver;
    this.vmat.emissiveIntensity = this.state === 'warn' ? 0.5 + Math.sin(this.t * 30) * 0.2 : this.state === 'open' ? 0.35 : 0;
    this.solid = !(this.state === 'open' && P && P.dashing > 0);
  }
  takeHit(h, src) {
    const K = this.kind;
    if (K === 'valve' || K === 'phase') { if (h.type === 'punch') { this.hint(); this.game.sfx('wall_bonk', { vol: 0.5 }); } return false; }
    const ok = K === 'clot' ? !!h.breaker || h.type === 'iron' : K === 'fat' ? !!h.acid || h.type === 'poison' : true;
    if (!ok) { this.hint(); this.game.sfx('wall_bonk', { vol: 0.6 }); particles.impact?.(this.x, this.y, 0, 0.4, 0xffe0c0); return true; }
    if (K === 'clot') { this.hp = 0; }
    else this.hp -= h.dmg;
    for (const u of this.us) u.uFlash.value = 1;
    if (K === 'fat') { this.game.sfx('fat_dissolve', { vol: 0.5 }); particles.burst('bubble', this.x, this.y, 4, { speed: [1, 3], life: 0.5, size: 0.3, color: 0xfff0a0 }); const k = clamp(this.hp / this.maxHp, 0.3, 1); this.globs.forEach((m) => m.scale.setScalar(m.scale.x * 0.985 + 0.0 * k)); }
    if (K === 'false') { this.game.sfx('wall_bonk', { pitch: 0.7 }); particles.burst('crumb', this.x, this.y, 5, { speed: [2, 5], life: 0.5, size: 0.3, color: this.fmat.color.getHex() }); this.root.position.x = this.cx + rand(-0.06, 0.06); }
    if (this.hp <= 0) this.destroy();
    return true;
  }
  destroy() {
    const g = this.game, K = this.kind; if (!this.alive) return;
    g.sfx(K === 'fat' ? 'fat_dissolve' : K === 'clot' ? 'armor_break' : 'glucose_break', { pitch: K === 'false' ? 0.6 : 1 }); engine.shake(K === 'clot' ? 0.45 : 0.25);
    const col = K === 'fat' ? 0xffe890 : K === 'clot' ? 0xb01020 : this.fmat?.color.getHex() ?? 0xffffff;
    const n = Math.max(2, Math.round(this.len)); for (let i = 0; i <= n; i++) { const u = i / n, x = this.x0 + (this.x1 - this.x0) * u, y = this.y0 + (this.y1 - this.y0) * u; particles.burst(K === 'fat' ? 'bubble' : 'shard', x, y, 6, { speed: [3, 8], life: 0.7, size: 0.4, color: col, spin: true }); }
    shockwave(g.scene, this.cx, this.cy, 0.3, 3 + this.len * 0.4, 0.4, K === 'clot' ? 0xffc04a : 0xfff0d0);
    if (K === 'clot') g.floatText(this.cx, this.cy + 1.4, 'SHATTERED!', '#ffc04a', { big: true });
    if (K === 'false') { trophy('secret'); g.sfx('sparkle'); g.floatText(this.cx, this.cy + 1.2, 'A hidden passage!', '#fff0c0', { big: true }); }
    if (this.key) S.flags['open_' + this.key] = true; save();
    g.removeEntity(this);
  }
  onRemove() { this.root.parent?.remove(this.root); }
  dispose() { this.root.parent?.remove(this.root); }
}

// Brigade supply cache: an olive crate with a medic band; break it for mats + glucose (once per save)
export class SupplyCache extends Entity {
  constructor(game, x, y, key, loot) {
    super(game, x, y, 0.75); Object.assign(this, { key, loot, team: 'prop', flowK: 0, mass: 50, hp: 30, t: rand(0, 5), home: [x, y] });
    const g = new THREE.Group(), olive = flat(0x6a7448, { rough: 0.7 }), band = flat(0xf0ead8), red = flat(0xc83a30);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.9, 0.9), olive); g.add(box);
    for (const s of [-1, 1]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.94, 0.94), flat(0x4a5232)); b.position.x = s * 0.5; g.add(b); }
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.12, 0.96), flat(0x58603c)); lid.position.y = 0.48; g.add(lid);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.36, 0.02), band); plate.position.set(0, 0, 0.46); g.add(plate);
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.02), red), c2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.02), red); c1.position.set(0, 0, 0.475); c2.position.set(0, 0, 0.475); g.add(c1, c2);
    g.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } }); g.rotation.set(0.15, -0.3, rand(-0.15, 0.15));
    this.m = g; this.obj.add(g); game.scene.add(this.obj); this.sync();
  }
  update(dt) { this.t += dt; this.x = damp(this.x, this.home[0], 3, dt) + this.vx * dt; this.y = damp(this.y, this.home[1] + Math.sin(this.t * 1.2) * 0.12, 3, dt) + this.vy * dt; this.vx *= 0.9; this.vy *= 0.9; this.m.rotation.z = Math.sin(this.t * 0.8) * 0.08; this.sync(); }
  takeHit(h) {
    this.hp -= h.dmg; this.vx += (h.kx || 0) * 3; this.vy += (h.ky || 0) * 3; this.game.sfx('wall_bonk', { pitch: 1.3, vol: 0.5 }); this.m.scale.setScalar(1.12);
    setTimeout(() => this.m.scale.setScalar(1), 80);
    if (this.hp <= 0) {
      const g = this.game; g.sfx('glucose_break'); g.sfx('pickup_item'); engine.shake(0.2); particles.burst('shard', this.x, this.y, 16, { speed: [3, 8], life: 0.7, size: 0.35, color: 0x8a9460, spin: true });
      addMats(this.loot); g.dropGlucose(this.x, this.y, this.loot.glucose ?? 18); g.floatText(this.x, this.y + 1.2, 'SUPPLY CACHE: ' + Object.entries(this.loot).filter(([k]) => k !== 'glucose').map(([k, v]) => `+${v} ${k}`).join(' '), '#e8f0c0');
      if (this.key) { (S.flags['gone_' + g.room.id] ||= {})[this.key] = 1; save(); }
      g.removeEntity(this);
    }
    return true;
  }
}
