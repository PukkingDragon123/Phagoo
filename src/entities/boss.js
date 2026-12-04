// GINGIVORE, the Plaque Titan — two-phase boss with breakable tartar armor, telegraphed tentacle sweeps,
// plaque spit, chomp lunges (exposing the core), minion pores, tartar rain and ground slams.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { ENEMIES, BOSSES } from '../game/data.js';
import { partInPlace } from '../gfx/assets.js';
import { upgradeMaterial } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { particles } from '../gfx/particles.js';
import { shockwave, glowBall } from '../gfx/fx.js';
import { engine } from '../core/engine.js';
import { clamp, damp, rand, TAU, angDiff, pick, ease } from '../core/math.js';
import { cachedGear, enemyHat, epaulettes, medals } from '../gfx/gear.js';

const X = new THREE.Vector3(1, 0, 0), V = new THREE.Vector3();
function segDist(px, py, x0, y0, x1, y1) { const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1e-6; const t = clamp(((px - x0) * dx + (py - y0) * dy) / l2); return Math.hypot(px - x0 - dx * t, py - y0 - dy * t); }

// glowing danger telegraphs drawn on the play plane
const warnMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  uniforms: { uT: { value: 0 }, uFill: { value: 0 }, uCol: { value: new THREE.Color(0xff2a3a) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform float uT,uFill; uniform vec3 uCol; varying vec2 vUv;
    void main(){ vec2 q=vUv; float edge=smoothstep(0.0,0.06,q.x)*smoothstep(1.0,0.94,q.x)*smoothstep(0.0,0.08,q.y)*smoothstep(1.0,0.92,q.y);
      float border=1.0-smoothstep(0.0,0.05,min(min(q.x,1.0-q.x),min(q.y,1.0-q.y)));
      float stripes=step(0.5,fract((q.x+q.y)*8.0-uT*2.5))*0.18;
      float fill=step(q.x,uFill)*0.35;
      float a=(border*0.9+stripes+fill)*edge*(0.65+0.35*sin(uT*18.0));
      gl_FragColor=vec4(uCol*a*1.6,a); }`,
});
export function warnRect(scene, x0, y0, ang, len, w) { const g = new THREE.PlaneGeometry(1, 1); g.translate(0.5, 0, 0); const m = new THREE.Mesh(g, warnMat()); m.scale.set(len, w, 1); m.position.set(x0, y0, 0.2); m.rotation.z = ang; m.renderOrder = 5; scene.add(m); return m; }
export function warnArc(scene, x, y, r0, r1, a0, a1) { const g = new THREE.RingGeometry(r0, r1, 48, 1, a0, a1 - a0); const uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) { const px = p.getX(i), py = p.getY(i); const a = Math.atan2(py, px); let u = (a - a0) / (a1 - a0); u = ((u % 1) + 1) % 1; uv.setXY(i, u, (Math.hypot(px, py) - r0) / (r1 - r0)); } const m = new THREE.Mesh(g, warnMat()); m.position.set(x, y, 0.2); m.renderOrder = 5; scene.add(m); return m; }
export function warnCircle(scene, x, y, r) { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 10), warnMat()); const uv = m.geometry.attributes.uv; m.position.set(x, y, 0.2); m.renderOrder = 5; scene.add(m); return m; }

export class Boss extends Entity {
  constructor(game, x, y, type = 'boss_plaque') {
    const def = ENEMIES[type], cfg = BOSSES[type] || BOSSES.boss_plaque; super(game, x, y, def.r);
    this.def = def; this.cfg = cfg; this.type = type; this.name = cfg.name; this.title = cfg.title; this.team = 'enemy'; this.variant = null; this.isBoss = true;
    this.maxHp = this.hp = def.hp; this.dmg = def.dmg; this.mass = 60; this.drag = 4; this.flowK = 0; this.home = [x, y]; this.struggle = 0.8;
    this.phase = 1; this.active = false; this.t = 0; this.atkCd = 2.2; this.act = null; this.coreT = 0; this.stunT = 0; this.weakened = false; this.grabbed = false;
    this.warns = []; this.minions = []; this.speedK = 1; this.hitSq = 0; this.roarT = 0; this.jawOpen = 0; this.jawTarget = 0; this.lastPlate = -1; this.bob = 0;
    this.build(); game.scene.add(this.obj); this.sync();
  }
  build() {
    const R = this.r, root = (this.root = new THREE.Group()); this.obj.add(root); this.us = [];
    const S = R / 5; const g = (this.g = new THREE.Group()); g.scale.setScalar(S); root.add(g);
    const rc = this.cfg.recolor || {}; // variant bosses repaint body parts (drops the painted map, keeps normals)
    const prep = (o, op = {}) => o.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.4, wobble: op.wobble ?? 0.02, sheen: rc.sheen ?? op.sheen ?? 0xe8e0a0, emissive: op.emissive, emissiveIntensity: op.ei }); if (op.rc && rc[op.rc] != null) { c.material.map = null; c.material.vertexColors = false; c.material.color.set(rc[op.rc]); } c.castShadow = true; c.receiveShadow = true; this.us.push(c.material.userData.u); } });
    let body = partInPlace('boss_plaque', 'boss_body');
    if (!body) body = new THREE.Mesh(new THREE.IcosahedronGeometry(5, 1), new THREE.MeshStandardMaterial({ color: 0xb8b060, roughness: 0.5 }));
    prep(body, { wobble: 0.035, rc: 'body' }); g.add(body); this.body = body;
    const core = partInPlace('boss_plaque', 'core') || new THREE.Mesh(new THREE.SphereGeometry(1.2, 10, 7), new THREE.MeshStandardMaterial({ color: 0xff8a30 }));
    core.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { emissive: this.cfg.core ?? 0xff7a20, emissiveIntensity: 2.4, rough: 0.2, wobble: 0.08 }); this.coreU = c.material.userData.u; this.coreMat = c.material; } }); g.add(core); this.core = core;
    this.coreLight = new THREE.PointLight(0xff8030, 30, 14, 1.8); this.coreLight.position.set(0, 0, R + 1); root.add(this.coreLight);
    // armor plates
    this.plates = [];
    for (let i = 1; i <= 6; i++) {
      let p = partInPlace('boss_plaque', 'armor_' + i);
      if (!p) { const a = (i / 6) * TAU + 0.4; p = new THREE.Mesh(new THREE.DodecahedronGeometry(1.5, 0), new THREE.MeshStandardMaterial({ color: 0xe8dcb0 })); p.position.set(Math.cos(a) * 4.6, Math.sin(a) * 4.6, 1.5); }
      prep(p, { sheen: 0xffffff, wobble: 0.005, rc: 'plate' }); g.add(p);
      const lx = p.position.x, ly = p.position.y; let ang = Math.atan2(ly, lx); if (Math.hypot(lx, ly) < 1.5) ang = Math.PI;
      this.plates.push({ m: p, hp: 70, max: 70, ang, alive: true, us: p.children.length ? [] : [], shake: 0, base: p.position.clone() });
    }
    // jaws
    this.jawU = partInPlace('boss_plaque', 'jaw_upper'); this.jawL = partInPlace('boss_plaque', 'jaw_lower');
    for (const j of [this.jawU, this.jawL]) if (j) { prep(j, { sheen: 0xfff0d0 }); g.add(j); j.userData.r0 = j.rotation.clone(); }
    // tentacles: re-aim each so its tip points along +X of a pivot rotating around the body center
    this.tents = [];
    const rest = [2.6, 3.7, 1.0, -1.0];
    for (let i = 1; i <= 4; i++) {
      let t = partInPlace('boss_plaque', 'tentacle_' + i), tip = new THREE.Vector3(6, 0, 0);
      const piv = new THREE.Group(); g.add(piv);
      if (t) {
        const box = new THREE.Box3().setFromObject(t); let far = 0; t.updateMatrixWorld(true);
        t.traverse((c) => { if (c.isMesh) { const p = c.geometry.attributes.position; for (let k = 0; k < p.count; k += 7) { V.fromBufferAttribute(p, k).applyMatrix4(c.matrix); const d = V.length(); if (d > far) { far = d; tip.copy(V); } } } });
        const holder = new THREE.Group(); const base = t.position.clone(); t.position.set(0, 0, 0); holder.add(t);
        holder.quaternion.setFromUnitVectors(tip.clone().normalize(), X); piv.add(holder); holder.position.set(4.2, 0, 0.6); this.tentLen = far * (R / 5);
      } else { t = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.6, 6, 8).rotateZ(-Math.PI / 2).translate(3, 0, 0), new THREE.MeshStandardMaterial({ color: 0xc8c080 })); piv.add(t); t.position.x = 4.2; this.tentLen = 6 * (R / 5); }
      prep(t, { wobble: 0.06, rc: 'tent' }); piv.rotation.z = rest[i - 1];
      this.tents.push({ piv, rest: rest[i - 1], ang: rest[i - 1], target: rest[i - 1], len: (this.tentLen || 4.2) + R * 0.84, k: 6, raise: 0 });
    }
    // face (upper front)
    this.face = new Face({ size: 256, germ: true, eyeSize: 1.35, eyeGap: 1.25, brows: true, browThick: 1.6, ink: '#150a02', cheeks: '#c86a2a' }); this.face.set('evil');
    const fm = faceDecal(this.face, 5.15, 1.05); fm.rotation.x = -0.42; g.add(fm); this.faceMesh = fm;
    // SOLDIER-LOOK: the enemy general — peaked officer's cap, gold epaulettes, a row of medals (unit-sphere gear x body radius 5)
    const tar = this.type === 'boss_tar', key = tar ? 'tar' : 'plaque';
    const cap = cachedGear('boss:cap:' + key, (M) => enemyHat('peaked', M, { color: tar ? 0x18181c : 0x3a3f2a, band: tar ? 0x5a5a60 : 0xa82030, emblem: tar ? 'biohazard' : 'skull' }));
    cap.scale.setScalar(4.3); cap.position.set(0, 1.25, -0.35); cap.rotation.x = -0.08; g.add(cap);
    const ep = cachedGear('boss:ep', (M) => epaulettes(M, { el: 0.42, az: 1.2 })); ep.scale.setScalar(6.3); g.add(ep);
    const md = cachedGear('boss:medals', (M) => medals(M, { n: 4, az: 0.8, el: -0.16 })); md.scale.setScalar(5.75); g.add(md);
    this.kit = [cap, ep, md];
    this.light = new THREE.PointLight(this.cfg.light ?? 0xd8ff60, 0, 18, 1.8); this.light.position.set(0, 3, 6); root.add(this.light);
    // variant bosses reuse Gingivore's body, re-tinted (Smoggorath = tar-blackened plaque that breathes smog)
    if (this.cfg.tint != null) for (const u of this.us) { u.uTintC.value.set(this.cfg.tint); u.uTintA.value = this.cfg.tintA ?? 0.5; }
  }
  get armor() { return this.plates.filter((p) => p.alive).length; }
  flash() { for (const u of this.us) u.uFlash.value = 1; }
  roarAnim() { this.roarT = 1.4; this.jawTarget = 1; this.face.set('angry', 1.4); this.hitSq = 0.4; shockwave(this.game.scene, this.x, this.y, this.r, this.r + 7, 0.8, this.cfg.roar ?? 0xe8ff90, 0.5); particles.burst('smoke', this.x - this.r * 0.6, this.y, 18, { dir: Math.PI, spread: 0.7, speed: [4, 12], life: 1.2, size: 1, size1: 2.4, color: this.cfg.smoke ?? 0x707030, alpha: 0.6 }); this.game.blastRBC(this.x, this.y, 14, 80); }
  enrage() { this.speedK = 1.45; this.atkCd = 1; for (const u of this.us) { u.uTintC.value.set(this.cfg.enrage ?? 0xff5030); u.uTintA.value = this.cfg.tint != null ? 0.5 : 0.22; } this.light.color.set(0xff6040); this.light.intensity = 30; this.face.set('angry'); this.roarAnim(); }
  hurt(dmg) { this.takeHit({ dmg, from: [this.x - 6, this.y], type: 'punch', knock: 1, ally: true }); }
  tentacleGrab(M) { const T = this.tents[0]; T.target = Math.atan2(M.y - this.y, M.x - this.x); T.grab = M; this.jawTarget = 0.6; }
  release() { const T = this.tents[0]; T.grab = null; T.target = T.rest; this.jawTarget = 0; }
  onEaten(p) { this.eaten = true; this.grabbed = false; }
  // ---------------- damage ----------------
  takeHit(h, src) {
    if (!this.alive || this.weakened || this.transitioning || !this.active && !h.ally) { if (!this.active && this.alive && !this.weakened) return false; return false; }
    const fx = h.from?.[0] ?? src?.x ?? this.x - 5, fy = h.from?.[1] ?? src?.y ?? this.y; const a = Math.atan2(fy - this.y, fx - this.x);
    let dmg = h.dmg, plate = null;
    if (h.type !== 'poison') { let best = 0.62; for (const p of this.plates) if (p.alive) { const d = Math.abs(angDiff(a, p.ang)); if (d < best) { best = d; plate = p; } } }
    this.hitSq = Math.max(this.hitSq, 0.08 + Math.min(0.25, dmg / 120));
    if (plate) {
      plate.hp -= dmg * (h.heavy ? 1.4 : 1) * (h.type === 'iron' ? 2 : 1); plate.shake = 0.3;
      plate.m.traverse((c) => c.material?.userData?.u && (c.material.userData.u.uFlash.value = 1));
      const now = engine.time, quiet = h.type === 'bullet' && now - (this._clankT || -9) < 0.12; if (!quiet) { this._clankT = now; this.game.sfx('shield_block', { pitch: rand(0.55, 0.7), vol: 0.7 }); } particles.burst('shard', fx + (this.x - fx) * 0.35, fy + (this.y - fy) * 0.35, 5, { speed: [3, 7], life: 0.5, size: 0.3, color: 0xf0e4c0, spin: true });
      dmg *= 0.15; this.game.damageNumber(this.x + Math.cos(a) * this.r, this.y + Math.sin(a) * this.r, Math.max(1, dmg));
      if (plate.hp <= 0) this.breakPlate(plate, a);
    } else {
      const crit = this.coreT > 0; if (crit) { dmg *= 1.8; if (engine.time - (this._coreTxtT || -9) > 0.6) { this._coreTxtT = engine.time; this.game.floatText(this.x - this.r * 0.4, this.y + 1, 'CORE HIT!', '#ffb050', { big: true }); } }
      this.flash(); this.game.damageNumber(this.x + Math.cos(a) * this.r, this.y + Math.sin(a) * this.r, dmg, h.heavy || crit);
      if (Math.random() < 0.5) particles.burst('splat', this.x + Math.cos(a) * this.r, this.y + Math.sin(a) * this.r, 5, { speed: [2, 6], life: 0.5, size: 0.45, color: this.cfg.spit ?? 0xd8e070 });
    }
    this.hp -= dmg; if (h.heavy && h.charge > 0.6) { this.stunT = Math.max(this.stunT, 0.25); this.face.set('hurt', 0.5); }
    if (this.phase === 1) this.hp = Math.max(this.hp, this.maxHp * 0.5 - 1);
    else if (this.hp <= 0) this.defeat();
    return true;
  }
  breakPlate(p, a) {
    p.alive = false; const g = this.game; g.sfx('shield_break', { pitch: 0.6 }); g.sfx('boss_hurt'); engine.freeze(0.15); engine.shake(0.6);
    p.m.updateMatrixWorld(true); const wp = new THREE.Vector3(); p.m.getWorldPosition(wp); const wq = new THREE.Quaternion(); p.m.getWorldQuaternion(wq); const ws = new THREE.Vector3(); p.m.getWorldScale(ws);
    g.scene.add(p.m); p.m.position.copy(wp); p.m.quaternion.copy(wq); p.m.scale.copy(ws);
    const vx = Math.cos(p.ang) * 9 + rand(-2, 2), vy = Math.sin(p.ang) * 9 + 5, vr = rand(-6, 6); let t = 0;
    const off = engine.on((dt) => { t += dt; p.m.position.x += vx * dt * (1 - t * 0.4); p.m.position.y += (vy - t * 14) * dt; p.m.position.z += dt * 3; p.m.rotation.z += vr * dt; p.m.rotation.x += vr * 0.6 * dt; const s = Math.max(0.001, 1 - Math.max(0, t - 1.2)); p.m.scale.copy(ws).multiplyScalar(s); if (t > 2.2) { off(); p.m.parent?.remove(p.m); } });
    particles.burst('shard', wp.x, wp.y, 20, { speed: [4, 12], life: 0.9, size: 0.45, color: 0xf2e6c4, spin: true });
    particles.burst('smoke', wp.x, wp.y, 8, { speed: [1, 4], life: 1, size: 1, size1: 2, color: 0xd8d0a0, alpha: 0.6 });
    shockwave(g.scene, wp.x, wp.y, 0.3, 4, 0.4, 0xfff0c0);
    g.floatText(wp.x, wp.y + 1, 'ARMOR SHATTERED!', '#ffe08a', { big: true });
    this.hp -= 35; if (this.phase === 1) this.hp = Math.max(this.hp, this.maxHp * 0.5 - 1);
    this.stunT = 0.9; this.face.set('hurt', 1); this.hitSq = 0.5; this.cancelAct();
    if (!this.armor) { g.floatText(this.x, this.y + this.r + 1, 'FULLY EXPOSED!', '#ff9a50', { big: true }); }
  }
  defeat() {
    this.hp = 1; this.weakened = true; this.active = false; this.cancelAct(); this.face.set('dizzy'); this.jawTarget = 0.5;
    this.game.sfx('boss_hurt', { pitch: 0.6 }); this.game.sfx('stun'); engine.freeze(0.4); engine.shake(1); engine.timeScale = 0.3; setTimeout(() => (engine.timeScale = 1), 900);
    for (const m of this.minions) if (m.alive) m.die?.();
    shockwave(this.game.scene, this.x, this.y, this.r, this.r + 10, 1, 0xffffff); this.game.hud?.bossBar(null);
    this.game.onBossDefeated?.();
  }
  cancelAct() { if (this.act) { this.act.end?.(); this.act = null; } this.clearWarns(); this.atkCd = Math.max(this.atkCd, 1.2); for (const T of this.tents) if (!T.grab) T.target = T.rest; this.jawTarget = 0; }
  clearWarns() { for (const w of this.warns) { w.parent?.remove(w); w.geometry.dispose(); w.material.dispose(); } this.warns = []; }
  warn(m) { this.warns.push(m); return m; }
  // ---------------- AI ----------------
  pickAttack() {
    const P = this.game.player, d = this.dist(P), list = [['sweep', 3], ['spit', 2.4], ['chomp', d < 13 ? 2.6 : 1]];
    if (this.minions.filter((m) => m.alive).length < (this.phase === 2 ? 3 : 2)) list.push(['summon', this.phase === 2 ? 1.2 : 1]);
    if (this.phase === 2) list.push(['rain', 2.2], ['slam', 2]);
    if (this.cfg.smog) list.push(['smog', this.phase === 2 ? 2.4 : 1.6]);
    let tot = 0; for (const [n, w] of list) if (n !== this.lastAct) tot += w; let r = Math.random() * tot;
    for (const [n, w] of list) { if (n === this.lastAct) continue; if ((r -= w) <= 0) return n; } return 'spit';
  }
  start(name) {
    const P = this.game.player, g = this.game, sc = g.scene, k = this.speedK; this.lastAct = name; const id = Symbol(name);
    if (name === 'sweep') {
      const top = P.y > this.y; const T = this.tents[top ? 0 : 1]; const a0 = top ? Math.PI * 0.42 : -Math.PI * 0.42, a1 = top ? Math.PI * 1.08 : -Math.PI * 1.08;
      const L = T.len + 0.3; const arc = this.warn(warnArc(sc, this.x, this.y, this.r * 0.9, L, Math.min(a0, a1), Math.max(a0, a1)));
      T.target = a0 + (top ? -0.25 : 0.25); T.raise = 1; g.sfx('enemy_alert', { pitch: 0.5 }); this.face.set('evil');
      this.act = { name, t: 0, wind: 0.95 / k, dur: 0.5 / k, T, a0, a1, id, arc, update: (dt, A) => {
        arc.material.uniforms.uFill.value = clamp(A.t / A.wind);
        if (A.t > A.wind && !A.go) { A.go = true; this.clearWarns(); g.sfx('punch_whoosh', { pitch: 0.4 }); g.sfx('boss_slam', { vol: 0.5, pitch: 1.4 }); }
        if (A.go) { const u = clamp((A.t - A.wind) / A.dur); T.ang = T.target = a0 + (a1 - a0) * ease.out(u); T.k = 40; const ex = this.x + Math.cos(T.ang) * A.T.len, ey = this.y + Math.sin(T.ang) * A.T.len;
          if (Math.random() < 0.8) particles.spawn('speed', { x: ex, y: ey, life: 0.25, size: 0.8, rot: T.ang + Math.PI / 2, add: true, color: 0xe8ff90 });
          if (!A.hit && !P.dead && segDist(P.x, P.y, this.x, this.y, ex, ey) < P.r + 0.75) { A.hit = true; P.takeHit({ dmg: this.dmg * 1.2, masks: this.phase === 2 ? 2 : 1, heavy: this.phase === 2, kx: Math.cos(T.ang + (top ? 1.57 : -1.57)), ky: Math.sin(T.ang + (top ? 1.57 : -1.57)), knock: 20, from: [this.x, this.y] }, this); }
          for (const e of g.entities) if (e.ally && e.alive && segDist(e.x, e.y, this.x, this.y, ex, ey) < e.r + 0.6 && !A['h' + e.id]) { A['h' + e.id] = 1; e.push?.(-8, 4); for (const u of e.us || []) u.uFlash.value = 1; g.bark(e, 'OOF!', { expr: 'hurt' }); }
          if (u >= 1) { T.k = 6; T.target = T.rest; T.raise = 0; return true; } }
      } };
    } else if (name === 'spit') {
      this.jawTarget = 0.8; this.face.set('angry'); g.sfx('enemy_alert', { pitch: 0.7 }); const glow = glowBall(sc, this.x - this.r * 0.9, this.y - 0.4, 1, 0.6, this.cfg.light ?? 0xd8ff60, 0.9 / k);
      this.act = { name, t: 0, n: 0, wind: 0.6 / k, update: (dt, A) => {
        if (A.t > A.wind + A.n * 0.45 / k && A.n < (this.phase === 2 ? 4 : 3)) { A.n++; const mx = this.x - this.r * 0.85, my = this.y - 0.4, base = Math.atan2(P.y - my, P.x - mx), cnt = this.phase === 2 ? 7 : 5;
          for (let i = 0; i < cnt; i++) { const a = base + (i - (cnt - 1) / 2) * 0.17 + (A.n % 2 ? 0.08 : 0), s = rand(8, 10) * k; g.spawnProjectile(this, mx, my, Math.cos(a) * s, Math.sin(a) * s, { dmg: this.dmg * 0.6, kind: this.cfg.proj ?? 'boss', r: 0.42, drag: 0.2, life: 3, poison: this.phase === 2 ? 1.5 : 0, slow: this.cfg.proj === 'tar' ? 0.8 : 0 }); }
          g.sfx('boss_spit'); this.hitSq = 0.25; particles.burst('splat', mx, my, 8, { dir: base, spread: 0.6, speed: [3, 7], life: 0.4, size: 0.5, color: this.cfg.spit ?? 0xd8e070 }); }
        if (A.t > A.wind + 3.6 * 0.45 / k + 0.5) { this.jawTarget = 0; return true; }
      } };
    } else if (name === 'chomp') {
      const ang = Math.atan2(P.y - this.y, P.x - this.x), len = Math.min(14, this.dist(P) + 3);
      const lane = this.warn(warnRect(sc, this.x, this.y, ang, len + this.r, this.r * 1.5)); this.jawTarget = 1; this.face.set('evil'); g.sfx('roar', { pitch: 1.3, vol: 0.6 });
      this.act = { name, t: 0, wind: 0.8 / k, ang, len, lane, update: (dt, A) => {
        A.lane.material.uniforms.uFill.value = clamp(A.t / A.wind); A.lane.position.set(this.x, this.y, 0.2);
        if (A.t > A.wind && !A.go) { A.go = true; A.t0 = A.t; this.clearWarns(); this.vx = Math.cos(ang) * 26 * Math.sqrt(k); this.vy = Math.sin(ang) * 26 * Math.sqrt(k); g.sfx('dash', { pitch: 0.4 }); g.sfx('crab_snap', { pitch: 0.3 }); }
        if (A.go && !A.closed && A.t - A.t0 > 0.38) { A.closed = true; this.jawTarget = 0; engine.shake(0.5); g.sfx('crab_snap', { pitch: 0.4 }); this.vx *= 0.2; this.vy *= 0.2; particles.burst('star', this.x + Math.cos(ang) * this.r, this.y + Math.sin(ang) * this.r, 6, { speed: [3, 6], life: 0.4, size: 0.6, add: true }); }
        if (A.go && !A.closed && !A.hit && !P.dead && this.dist(P) < this.r + P.r + 0.4) { A.hit = true; P.takeHit({ dmg: this.dmg * 1.6, masks: 2, heavy: true, kx: Math.cos(ang), ky: Math.sin(ang), knock: 24, from: [this.x, this.y] }, this); }
        if (A.closed && !A.tired) { A.tired = true; A.tt = A.t; this.coreT = 2.4 / Math.sqrt(k); this.jawTarget = 0.9; this.face.set('dizzy'); g.floatText(this.x, this.y + this.r + 0.8, 'CORE EXPOSED!', '#ffb050', { big: true }); g.sfx('stun'); }
        if (A.tired && A.t - A.tt > this.coreT + 0.2) { this.jawTarget = 0; return true; }
      } };
    } else if (name === 'summon') {
      this.face.set('smug'); this.hitSq = 0.4; g.sfx('splash', { pitch: 0.6 }); g.sfx('boss_spit', { pitch: 0.7 });
      const n = this.phase === 2 ? 3 : 2;
      for (let i = 0; i < n; i++) { const a = rand(0.5, 2.6) * (Math.random() < 0.5 ? 1 : -1) + Math.PI * 0.0; const sx = this.x + Math.cos(a) * (this.r + 0.8), sy = clamp(this.y + Math.sin(a) * (this.r + 0.8), 2, this.game.room.H - 2); const mn = this.cfg.minions || ['staph', 'strep'], e = g.spawnEnemy(Math.random() < 0.5 || this.phase === 1 ? mn[0] : mn[1], sx, sy, { scale: 0.85, hpMul: 0.7, sight: 30 }); e.aggro = true; e.push(Math.cos(a) * 8, Math.sin(a) * 8); this.minions.push(e); particles.burst('splat', sx, sy, 10, { speed: [2, 6], life: 0.5, size: 0.5, color: this.cfg.spit ?? 0xd8e070 }); }
      this.act = { name, t: 0, update: (dt, A) => A.t > 1 };
    } else if (name === 'smog') {
      // exhale: 3 (4 in phase 2) marked circles near the player become lingering smog clouds that poison + slow
      const n = this.phase === 2 ? 4 : 3, spots = []; for (let i = 0; i < n; i++) { const x = clamp(P.x + (i - (n - 1) / 2) * 3.4 + rand(-0.8, 0.8), 2, this.x - this.r - 1), y = clamp(P.y + rand(-2, 2), 2, g.room.H - 2); spots.push({ x, y, w: this.warn(warnCircle(sc, x, y, 1.9)) }); }
      for (const W of spots) W.w.material.uniforms.uCol.value.set(0xff8a40);
      this.jawTarget = 0.6; this.face.set('smug'); g.sfx('toxin_cloud', { pitch: 0.6 }); g.sfx('roar', { pitch: 0.8, vol: 0.4 });
      particles.burst('smoke', this.x - this.r * 0.8, this.y, 16, { dir: Math.PI, spread: 0.8, speed: [3, 9], life: 1.2, size: 1, size1: 2.4, color: 0x3a3034, alpha: 0.7 });
      this.act = { name, t: 0, wind: 1 / k, update: (dt, A) => {
        for (const W of spots) W.w.material.uniforms.uFill.value = clamp(A.t / A.wind);
        if (A.t > A.wind && !A.go) { A.go = true; this.clearWarns(); this.jawTarget = 0; this.smogClouds(spots, this.phase === 2 ? 5.5 : 4.5); }
        return A.t > A.wind + 0.6;
      } };
    } else if (name === 'rain') {
      const H = this.game.room.H, xs = []; for (let i = 0; i < 7; i++) xs.push(clamp(P.x + (i - 3) * 2.6 + rand(-0.6, 0.6), 2, this.x - this.r - 0.5));
      const warns = xs.map((x) => { const y = this.groundY(x); const w = this.warn(warnCircle(sc, x, y, 1.05)); return { x, y, w }; });
      this.jawTarget = 0.7; g.sfx('roar', { pitch: 1.6, vol: 0.5 }); engine.shake(0.4);
      for (let i = 0; i < 10; i++) particles.spawn('crumb', { x: rand(2, this.x), y: H - 1.5, vy: -3, life: 1, size: 0.3, color: 0xe8dcb0 });
      this.act = { name, t: 0, wind: 1.1 / k, dropped: false, update: (dt, A) => {
        for (const W of warns) W.w.material.uniforms.uFill.value = clamp(A.t / A.wind);
        if (A.t > A.wind && !A.dropped) { A.dropped = true; this.clearWarns(); this.jawTarget = 0; warns.forEach((W, i) => setTimeout(() => { if (!this.alive) return; const p = g.spawnProjectile(this, W.x, H - 1.6, 0, -22, { dmg: this.dmg * 0.9, kind: 'boss', r: 0.55, drag: 0, life: 2 }); p.flowK = 0; p.collideWalls = false; p.groundY = W.y; const upd = p.update.bind(p); p.update = (dt) => { if (p.y <= p.groundY) { shockwave(sc, p.x, p.y, 0.3, 2.2, 0.35, 0xfff0c0); particles.burst('shard', p.x, p.y, 8, { speed: [3, 7], life: 0.5, size: 0.35, color: 0xf0e4c0, spin: true }); g.sfx('boss_slam', { vol: 0.35, pitch: 1.6 }); const Pd = Math.hypot(P.x - p.x, P.y - p.y); if (Pd < 1.4) P.takeHit({ dmg: this.dmg * 0.9, kx: P.x - p.x, ky: 1, knock: 12, from: [p.x, p.y] }, this); g.removeEntity(p); return; } upd(dt); }; }, i * 70)); }
        return A.t > A.wind + 1.2;
      } };
    } else if (name === 'slam') {
      this.face.set('angry'); g.sfx('enemy_alert', { pitch: 0.4 }); const ring = this.warn(warnCircle(sc, this.x, this.y, this.r + 7.5)); ring.material.uniforms.uCol.value.set(0xff6a20);
      this.act = { name, t: 0, wind: 1 / k, update: (dt, A) => {
        ring.material.uniforms.uFill.value = clamp(A.t / A.wind); ring.position.set(this.x, this.y, 0.15);
        if (A.t < A.wind) { this.bob = ease.out(clamp(A.t / A.wind)) * 1.4; this.hitSq = -0.15; }
        else if (!A.slam) { A.slam = true; this.bob = 0; this.clearWarns(); this.hitSq = 0.6; engine.shake(1); engine.freeze(0.1); g.sfx('boss_slam'); shockwave(sc, this.x, this.y, this.r, this.r + 8, 0.6, 0xffc080); shockwave(sc, this.x, this.y, this.r * 0.8, this.r + 6, 0.5, 0xffffff, 0.4); g.blastRBC(this.x, this.y, 12, 120); A.r = this.r; particles.burst('smoke', this.x, this.y - this.r, 20, { speed: [4, 12], life: 1, size: 1.2, size1: 2.4, color: 0xa09060, alpha: 0.6 }); }
        if (A.slam) { A.r += dt * 16; const d = this.dist(P); if (!A.hit && !P.dead && Math.abs(d - A.r) < 0.8 + P.r && A.r < this.r + 8) { A.hit = true; P.takeHit({ dmg: this.dmg, masks: this.phase === 2 ? 2 : 1, heavy: this.phase === 2, kx: P.x - this.x, ky: P.y - this.y, knock: 18, from: [this.x, this.y] }, this); } return A.r > this.r + 9; }
      } };
    }
  }
  smogClouds(spots, life) {
    const g = this.game, room = g.room; let t = 0, tick = 0; g.sfx('toxin_cloud', { pitch: 0.5 });
    for (const W of spots) particles.burst('smoke', W.x, W.y, 14, { speed: [1, 3], life: 1.4, size: 1.3, size1: 2.6, color: 0x3a3034, alpha: 0.75 });
    const off = engine.on((dt) => {
      if (g.room !== room || !this.alive) return off(); if (g.cutscene) return; t += dt; tick -= dt; const P = g.player;
      for (const W of spots) if (Math.random() < dt * 9) particles.spawn('smoke', { x: W.x + rand(-1.4, 1.4), y: W.y + rand(-1.2, 1.2), vy: 0.4, life: 1.3, size: 1.1, size1: 2.2, color: Math.random() < 0.3 ? 0x5a3a2a : 0x3a3034, alpha: 0.6 });
      if (tick <= 0) { tick = 0.35; if (P && !P.dead) for (const W of spots) if (Math.hypot(P.x - W.x, P.y - W.y) < 2.1 + P.r * 0.5) { P.slowT = Math.max(P.slowT || 0, 0.6); P.poison = Math.max(P.poison || 0, 1.2 * (1 - (P.st?.toxRes || 0))); if (Math.random() < 0.3) particles.spawn('sweat', { x: P.x + 0.4, y: P.y + P.r, life: 0.5, size: 0.4 }); break; } }
      if (t > life) off();
    });
  }
  groundY(x) { const F = this.game.room.field; let y = this.y; for (let i = 0; i < 40; i++) { if (F.sample(x, y - 0.5) > -0.6) break; y -= 0.5; } return Math.max(1, y); }
  // ---------------- update ----------------
  update(dt) {
    this.t += dt; const g = this.game, P = g.player; this.face.update(dt); this.stunT = Math.max(0, this.stunT - dt); this.coreT = Math.max(0, this.coreT - dt); this.roarT = Math.max(0, this.roarT - dt);
    if (this.roarT <= 0 && !this.act && !this.weakened && this.jawTarget === 1) this.jawTarget = 0;
    for (const u of this.us) { u.uTime.value += dt; u.uFlash.value = damp(u.uFlash.value, 0, 10, dt); }
    if (this.active && !g.cutscene && P && !P.dead && this.stunT <= 0) {
      if (this.act) { this.act.t += dt; if (this.act.update(dt, this.act)) { this.act = null; this.atkCd = rand(1.1, 1.9) / this.speedK; } }
      else { this.atkCd -= dt; const hx = this.home[0] + Math.sin(this.t * 0.4) * (this.phase === 2 ? 3 : 1.2), hy = clamp(this.home[1] + (P.y - this.home[1]) * 0.45, this.r + 1, g.room.H - this.r - 1); this.vx += (hx - this.x) * dt * 1.5; this.vy += (hy - this.y) * dt * 1.5; if (this.atkCd <= 0) this.start(this.pickAttack()); }
      // contact damage
      const d = this.dist(P); if (d < this.r + P.r * 0.8) P.takeHit({ dmg: this.dmg * 0.6, masks: 1, kx: P.x - this.x, ky: P.y - this.y, knock: 16, from: [this.x, this.y] }, this);
    } else if (!this.weakened && !this.grabbed && !this.transitioning) { this.vx += (this.home[0] - this.x) * dt * 1.2; this.vy += (this.home[1] - this.y) * dt * 1.2; }
    if (this.act && (g.cutscene || !this.active)) this.cancelAct();
    if (!this.grabbed) this.physics(dt);
    this.animate(dt); this.sync();
  }
  animate(dt) {
    const t = this.t; this.hitSq = damp(this.hitSq, 0, 6, dt); const br = Math.sin(t * 1.8) * 0.03, sq = 1 + this.hitSq + br;
    this.root.scale.set(sq * (this.weakened ? 1 + Math.sin(t * 9) * 0.04 : 1), (2 - sq), 1 + br * 0.5);
    this.root.position.set(this.stunT > 0 ? Math.sin(t * 60) * 0.08 : 0, Math.sin(t * 1.1) * 0.25 + this.bob, 0);
    this.root.rotation.z = Math.sin(t * 0.7) * 0.05 + (this.roarT > 0 ? Math.sin(t * 30) * 0.03 : 0) + (this.weakened ? Math.sin(t * 6) * 0.1 : 0);
    // jaws (hinge rotation around local X — opens downward/upward)
    this.jawOpen = damp(this.jawOpen, this.jawTarget, 9, dt); const jo = this.jawOpen + (this.weakened ? Math.sin(t * 4) * 0.1 : 0);
    if (this.jawU) this.jawU.rotation.x = this.jawU.userData.r0.x - jo * 0.45; if (this.jawL) this.jawL.rotation.x = this.jawL.userData.r0.x + jo * 0.55;
    // core glow
    const cg = this.coreT > 0 ? 6 + Math.sin(t * 20) * 2 : this.weakened ? 1 : 2.2 + Math.sin(t * 3) * 0.4;
    if (this.coreMat) this.coreMat.emissiveIntensity = damp(this.coreMat.emissiveIntensity, cg, 8, dt);
    this.coreLight.intensity = damp(this.coreLight.intensity, this.coreT > 0 ? 90 : 25, 6, dt);
    if (this.core) this.core.scale.setScalar(1 + (this.coreT > 0 ? 0.25 + Math.sin(t * 14) * 0.06 : Math.sin(t * 3) * 0.03));
    // tentacles
    for (const [i, T] of this.tents.entries()) {
      let tg = T.target + (T === this.act?.T ? 0 : Math.sin(t * 1.3 + i * 1.7) * 0.14);
      if (T.grab) { const M = T.grab; tg = Math.atan2(M.y - this.y, M.x - this.x); const ex = this.x + Math.cos(T.ang) * T.len * 0.95, ey = this.y + Math.sin(T.ang) * T.len * 0.95; M.x = damp(M.x, ex, 10, dt); M.y = damp(M.y, ey, 10, dt); M.vx = M.vy = 0; }
      T.ang += angDiff(T.ang, tg) * Math.min(1, T.k * dt);
      T.piv.rotation.z = T.ang; T.piv.rotation.y = Math.sin(t * 2 + i) * 0.12; const s = 1 + T.raise * 0.08 + Math.sin(t * 2.4 + i) * 0.03; T.piv.scale.set(s, 1, 1);
    }
    // plates rattle
    for (const p of this.plates) if (p.alive) { p.shake = Math.max(0, p.shake - dt); p.m.position.copy(p.base); if (p.shake > 0) p.m.position.x += Math.sin(t * 80) * 0.12; }
    if (this.weakened && Math.random() < dt * 6) particles.spawn('dizzy', { x: this.x + Math.cos(t * 3) * this.r * 0.8, y: this.y + this.r + 0.4, life: 0.4, size: 0.6, add: true, anim: 'loop' });
    if (this.phase === 2 && Math.random() < dt * 5) particles.spawn('smoke', { x: this.x + rand(-1, 1) * this.r, y: this.y + this.r * 0.8, vy: 1.2, life: 1.2, size: 0.8, size1: 1.6, color: 0x803020, alpha: 0.4 });
  }
  sync() { this.obj.position.set(this.x, this.y, -0.3); }
  dispose() { this.clearWarns(); this.obj.parent?.remove(this.obj); }
  onRemove() { this.clearWarns(); }
}
