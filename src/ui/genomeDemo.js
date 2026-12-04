// GENOME DEMO BAY — the reader head's CRT (genome.js) shows a live 3D clip of PHAGOO using the gene you are inspecting.
// A second CellModel (the player's own look, the AB-47 in hand) floats in a small lit test chamber with practice germs; a script
// per demo verb drives his aim, gun kicks, reloads, hand controllers, squash, spin and face, with rounds, sparks, rings and a
// shield bubble. Rendered into a 192 x 144 render target before the main frame; the rig puts it on the screen.
// Verbs come from node.demo (data.js) or, failing that, from the gene's fx keys; mutation genes map by id. Owner: SKILLTREE.
import * as THREE from 'three';
import { CellModel } from '../entities/cellModel.js';
import { part } from '../gfx/assets.js';
import { upgradeMaterial, cellMaterial } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { WEAPONS } from '../game/arsenal.js';
import { S } from '../game/state.js';
import { clamp, lerp, rand, TAU } from '../core/math.js';
import { SCR_PX } from './genome.js';

// ---------------------------------------------------------------- which clip a gene plays
const FX_VERB = [
  ['gunSplit', 'split'], ['gunPierce', 'pierce'], ['gunKnock', 'pierce'], ['gunBlast', 'blast'], ['gunMag', 'reload'], ['gunReload', 'reload'], ['gunLast', 'reload'], ['gunRate', 'burst'], ['gunSteady', 'burst'], ['gunPoison', 'poison'], ['gunDmg', 'shoot'], ['gunCrit', 'shoot'],
  ['parry', 'parry'], ['reflect', 'parry'], ['parryVessel', 'parry'], ['shield', 'shield'], ['shieldRegen', 'shield'], ['blockCost', 'shield'], ['secondWind', 'shield'],
  ['dashCd', 'dash'], ['dashLen', 'dash'], ['dashHit', 'dash'], ['dash', 'spin'], ['spin', 'spin'], ['spinCd', 'spin'], ['spinPoison', 'spin'],
  ['charge', 'charge'], ['heavyDmg', 'charge'], ['punchWave', 'charge'], ['shards', 'charge'], ['dmg', 'punch'], ['reach', 'punch'], ['fist', 'punch'], ['punchRate', 'punch'], ['armorBreak', 'punch'], ['lowDmg', 'punch'], ['fullDmg', 'punch'],
  ['engulf', 'engulf'], ['weakT', 'engulf'], ['stomach', 'engulf'], ['digest', 'digest'], ['eatHeal', 'digest'], ['rotRes', 'digest'], ['digestGlu', 'digest'], ['bonusMat', 'digest'], ['digestMask', 'digest'], ['digestBurst', 'acid'],
  ['focusSpeed', 'focus'], ['focusDouble', 'focus'], ['focusMove', 'focus'], ['focusBurst', 'focus'], ['vesselGain', 'focus'], ['hurtVessel', 'tank'],
  ['venom', 'poison'], ['venomMul', 'poison'], ['acidRes', 'acid'], ['regen', 'regen'], ['lowRegen', 'regen'], ['hp', 'tank'], ['mask', 'tank'], ['armor', 'tank'], ['iframes', 'tank'], ['thornDmg', 'tank'],
  ['speed', 'sprint'], ['sprint', 'sprint'], ['currentRes', 'sprint'], ['hurtHaste', 'sprint'], ['cdr', 'mutate'], ['aslot', 'mutate'], ['pslot', 'mutate'], ['exp', 'mutate'], ['mutXp', 'mutate'], ['mutChance', 'mutate'],
];
const MUT_VERB = { bulk_up: 'flex', poison_spit: 'poison', corkscrew_drill: 'drill', toxic_cyclone: 'cyclone', iron_fist: 'charge', spore_cloud: 'cloud', phage_swarm: 'swarm', mite_pounce: 'pounce', thick_membrane: 'tank', chain_combo: 'punch', flagella_boost: 'sprint', crab_claw: 'punch', sticky_membrane: 'engulf', regen: 'regen', acid_blood: 'acid', glucose_sense: 'digest' };
export function demoFor(n) {
  if (!n) return 'idle'; if (n.demo && SCRIPTS[n.demo]) return n.demo; if (MUT_VERB[n.id]) return MUT_VERB[n.id];
  for (const [k, v] of FX_VERB) if (n.fx?.[k]) return v; return 'mutate';
}

// ---------------------------------------------------------------- the set
const cvs = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function tex(c, rx = 1, ry = 1) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); return t; }
function tileCanvas() { // pale mint wall tiles with grout, a little grime
  const c = cvs(32, 32), g = c.getContext('2d'); g.fillStyle = '#d6e8de'; g.fillRect(0, 0, 32, 32);
  for (let i = 0; i < 70; i++) { g.fillStyle = Math.random() < 0.5 ? '#cfe2d7' : '#ddeee4'; g.fillRect((Math.random() * 32) | 0, (Math.random() * 32) | 0, 1, 1); }
  g.fillStyle = '#a9c5b5'; g.fillRect(0, 15, 32, 1); g.fillRect(0, 31, 32, 1); g.fillRect(15, 0, 1, 16); g.fillRect(31, 16, 1, 16);
  g.fillStyle = '#eef7f1'; g.fillRect(0, 0, 15, 1); g.fillRect(0, 16, 32, 1); return c;
}
function floorCanvas() { // steel deck plate with a tread pattern
  const c = cvs(32, 32), g = c.getContext('2d'); g.fillStyle = '#b9c1c3'; g.fillRect(0, 0, 32, 32);
  for (let y = 2; y < 32; y += 8) for (let x = 2; x < 32; x += 8) { g.fillStyle = '#d3d9da'; g.fillRect(x + ((y / 8) % 2) * 4, y, 3, 1); g.fillStyle = '#9aa3a6'; g.fillRect(x + ((y / 8) % 2) * 4, y + 1, 3, 1); }
  g.fillStyle = '#8d9699'; g.fillRect(0, 31, 32, 1); g.fillRect(31, 0, 1, 32); return c;
}
function hazardCanvas() { const c = cvs(32, 4), g = c.getContext('2d'); for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (((x + y) / 4) | 0) % 2 ? '#3d4549' : '#ebb43c'; g.fillRect(x, y, 1, 1); } return c; }
const toon = (color, o = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...o });
function yGeo() {
  const parts = [new THREE.BoxGeometry(0.3, 0.07, 0.06).translate(-0.15, 0, 0)];
  for (const s of [-1, 1]) parts.push(new THREE.BoxGeometry(0.2, 0.06, 0.06).translate(0.1, 0, 0).rotateZ(s * 0.62));
  const pos = [], nrm = []; for (const g of parts) { const n = g.toNonIndexed(); pos.push(...n.attributes.position.array); nrm.push(...n.attributes.normal.array); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); return out;
}

// ---------------------------------------------------------------- a practice germ (the game's own staph mesh + face)
class Germ {
  constructor(scene, kind = 'staph') {
    this.g = new THREE.Group(); scene.add(this.g); this.r = 0.42; this.kind = kind;
    const m = part('staph', 'staph', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 1), new THREE.MeshStandardMaterial({ color: 0xf2c46a })));
    m.scale.setScalar(this.r / 0.62); this.us = [];
    m.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.4, wobble: 0.015, sheen: 0xffe0c0, color: kind === 'dummy' ? 0xffe8c8 : undefined }); this.us.push(c.material.userData.u); } });
    this.body = m; this.g.add(m);
    this.face = new Face({ size: 128, eyeSize: 0.9, ink: '#2a1206' }); const fm = faceDecal(this.face, this.r * 1.02, 1.2); this.g.add(fm); this.face.set('angry');
    this.x = 0; this.y = 0; this.vx = 0; this.vy = 0; this.alive = true; this.hp = 3; this.flash = 0; this.s = 1; this.grow = 1; this.tint = null; this.sq = 0; this.spin = 0; this.held = false; this.t = rand(0, 9);
  }
  at(x, y, hp = 3) { this.x = this.hx = x; this.y = this.hy = y; this.vx = this.vy = 0; this.alive = true; this.hp = hp; this.grow = 0; this.flash = 0; this.g.visible = true; this.face.set('angry'); this.tint = null; this.held = false; this.spin = 0; this.g.rotation.set(0, 0, 0); for (const u of this.us) { u.uTintA && (u.uTintA.value = 0); } return this; }
  hit(dmg, dx, dy, k = 3) { if (!this.alive) return false; this.hp -= dmg; this.flash = 1; this.vx += dx * k; this.vy += dy * k; this.sq = 0.35; this.face.set(this.hp > 0 ? 'hurt' : 'dead', 0.5); return this.hp <= 0; }
  setTint(col, a) { for (const u of this.us) { if (u.uTintC) u.uTintC.value.set(col); if (u.uTintA) u.uTintA.value = a; } }
  update(dt) {
    this.t += dt; this.grow = Math.min(1, this.grow + dt * 3.5); this.flash = Math.max(0, this.flash - dt * 6); this.sq = Math.max(0, this.sq - dt * 2);
    if (!this.held) { this.vx *= Math.exp(-4 * dt); this.vy *= Math.exp(-4 * dt); this.x += this.vx * dt; this.y += this.vy * dt; this.x += (this.hx - this.x) * dt * 1.2; this.y += (this.hy - this.y) * dt * 1.2; }
    const bob = Math.sin(this.t * 2.2) * 0.03, s = this.r / 0.42 * (this.grow < 1 ? 1 - Math.pow(1 - this.grow, 3) : 1) * this.s;
    this.g.position.set(this.x, this.y + bob, 0); this.g.scale.set(s * (1 + this.sq), s * (1 - this.sq * 0.6), s); this.g.rotation.z += this.spin * dt;
    for (const u of this.us) { if (u.uFlash) u.uFlash.value = this.flash; if (u.uTime) u.uTime.value += dt; }
    this.face.update?.(dt);
  }
}

// ---------------------------------------------------------------- the bay
const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _c = new THREE.Color();
export class DemoBay {
  constructor() {
    const [W, H] = SCR_PX; this.W = W; this.H = H;
    this.rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true, generateMipmaps: false });
    const sc = (this.scene = new THREE.Scene()); sc.background = new THREE.Color('#dfeee6');
    this.cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 40); this.cam.position.set(0.15, 0.3, 6.2); this.cam.lookAt(0.15, -0.05, 0);
    sc.add(new THREE.HemisphereLight(0xffffff, 0xb6c3bd, 1.5));
    const key = new THREE.DirectionalLight(0xfff4e6, 1.9); key.position.set(-3, 5, 6); sc.add(key);
    const fill = new THREE.DirectionalLight(0xe8f4ff, 0.7); fill.position.set(4, 1, 3); sc.add(fill);
    this.buildSet();
    // the actor: PHAGOO in his own kit (the player's look), the AB-47 in hand
    this.actor = new CellModel({ R: 0.55, face: { teeth: true, eyeSize: 1.05 }, scene: sc }); sc.add(this.actor.root);
    this.actor.setGun('ab_rifle'); this.actor.gunAuto = true; this.home = new THREE.Vector3(-1.05, -0.1, 0); this.actor.root.position.copy(this.home);
    this.germs = [0, 1, 2, 3].map(() => new Germ(sc)); for (const g of this.germs) g.g.visible = false;
    // rounds, sparks, rings, bubble, puddle, barrier
    this.yG = yGeo(); this.shotMat = new THREE.MeshBasicMaterial({ color: 0x5ef2ff, toneMapped: false });
    this.shots = []; this.shotMesh = new THREE.InstancedMesh(this.yG, this.shotMat, 40); this.shotMesh.frustumCulled = false; sc.add(this.shotMesh);
    this.trail = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xd8fbff, toneMapped: false }), 40); this.trail.frustumCulled = false; sc.add(this.trail);
    this.parts = []; this.pMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }), 260); this.pMesh.frustumCulled = false; sc.add(this.pMesh);
    for (let i = 0; i < 260; i++) this.pMesh.setColorAt(i, _c.set('#ffffff'));
    this.rings = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, toneMapped: false })); m.visible = false; sc.add(m); return { m, t: 1, T: 1 }; });
    this.bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8, 0, TAU, 0, 0.8), cellMaterial({ color: 0x8fd0f2, sheen: 0x3f9fdc, opacity: 0.88, core: 0.45, wobble: 0.02 }) /* reads on the pale bay wall */);
    this.bubble.material.side = THREE.DoubleSide; this.bubble.visible = false; this.bubble.renderOrder = 7; this.actor.root.add(this.bubble);
    this.puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xa8e05a, transparent: true, opacity: 0.85, toneMapped: false })); this.puddle.visible = false; sc.add(this.puddle);
    const bar = new THREE.Group(); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 8), new THREE.MeshLambertMaterial({ map: tex(hazardCanvas(), 1, 6) })); bar.add(post);
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.26, 5), toon(0xd84a3a)); sp.position.set(-0.12, -0.6 + i * 0.24, 0); sp.rotation.z = Math.PI / 2; bar.add(sp); }
    bar.visible = false; sc.add(bar); this.barrier = bar;
    this.glob = []; for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 0), toon(0x9be070)); m.visible = false; sc.add(m); this.glob.push({ m, live: false }); }
    this.verb = 'idle'; this.t = 0; this.s = {}; this.node = null; this.ctl = { arms: [null, null] };
  }
  get texture() { return this.rt.texture; }
  buildSet() {
    const sc = this.scene;
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 7), new THREE.MeshLambertMaterial({ map: tex(tileCanvas(), 14, 7) })); wall.position.set(0, 0.6, -2.4); sc.add(wall);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 5), new THREE.MeshLambertMaterial({ map: tex(floorCanvas(), 14, 5) })); floor.rotation.x = -Math.PI / 2; floor.position.set(0, -1.25, 0); sc.add(floor);
    const curb = new THREE.Mesh(new THREE.BoxGeometry(14, 0.16, 0.2), new THREE.MeshLambertMaterial({ map: tex(hazardCanvas(), 28, 1) })); curb.position.set(0, -1.17, -2.3); sc.add(curb);
    // a pipe run along the wall, brackets, a gauge, a ceiling lamp housing — the room has things in it
    const pipeM = toon(0x9aa5a8), brass = toon(0xd6a84c), dark = toon(0x4b555b);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 14, 8), pipeM); pipe.rotation.z = Math.PI / 2; pipe.position.set(0, 1.55, -2.25); sc.add(pipe);
    for (let x = -4; x <= 4; x += 2) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.16), dark); b.position.set(x, 1.55, -2.3); sc.add(b); }
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 12), brass); gauge.rotation.x = Math.PI / 2; gauge.position.set(2.1, 1.2, -2.3); sc.add(gauge);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.13, 12), new THREE.MeshBasicMaterial({ color: 0xf6f2e6 })); face.position.set(2.1, 1.2, -2.26); sc.add(face);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.11, 0.01), new THREE.MeshBasicMaterial({ color: 0xc8483a })); needle.position.set(2.1, 1.23, -2.25); needle.rotation.z = -0.6; sc.add(needle); this.needle = needle;
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.5), dark); lamp.position.set(0.1, 2.05, -0.6); sc.add(lamp);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.05, 0.12), new THREE.MeshBasicMaterial({ color: 0xffffff })); tube.position.set(0.1, 1.98, -0.45); sc.add(tube);
    const stencil = cvs(32, 16), g = stencil.getContext('2d'); g.fillStyle = '#6f8a7c'; g.font = "11px 'PixelSans', monospace"; g.textBaseline = 'top'; g.fillText('BAY 2', 2, 2); // ~1 texel per screen px at the wall
    const st = new THREE.Mesh(new THREE.PlaneGeometry(1.03, 0.515), new THREE.MeshBasicMaterial({ map: tex(stencil), transparent: true, alphaTest: 0.5 })); st.position.set(-2.25, 1.05, -2.38); sc.add(st);
  }
  // ---------------- play a gene's clip
  play(n) {
    const v = demoFor(n); this.node = n; if (v === this.verb && n?.id === this.nodeId) return; this.nodeId = n?.id; this.verb = v;
    this.restart();
  }
  restart() {
    this.t = 0; this.s = {}; this.clearFx(); const a = this.actor;
    a.root.position.copy(this.home); a.spinA = 0; a.bulk = 0; a.gunReload(-1); a.face.set('determined', 0.6); a.root.scale.setScalar(1);
    this.ctl = { arms: [null, null] }; this.bubble.visible = false; this.puddle.visible = false; this.barrier.visible = false;
    for (const g of this.germs) g.g.visible = false, g.alive = false, g.s = 1;
    const melee = ['punch', 'charge', 'engulf', 'digest', 'focus', 'tank', 'regen', 'flex', 'mutate', 'shield', 'parry', 'spin', 'cyclone', 'drill', 'pounce', 'acid', 'cloud'].includes(this.verb);
    a.setGun(melee ? null : 'ab_rifle'); if (!melee) a.gunAuto = true;
    const sc = SCRIPTS[this.verb] || SCRIPTS.idle; sc.setup?.(this, this.s, this.node?.fx || {});
  }
  clearFx() { this.shots.length = 0; for (const p of this.parts) p.life = 0; this.parts.length = 0; for (const r of this.rings) { r.m.visible = false; r.t = r.T; } for (const g of this.glob) { g.live = false; g.m.visible = false; } this.stomachClear(); }
  stomachClear() { const st = this.actor.stomach; while (st.children.length) st.remove(st.children[0]); }
  // ---------------- helpers the scripts use
  germ(i, x, y, hp = 3) { return this.germs[i].at(x, y, hp); }
  aim(x, y) { const a = this.actor.root.position; this.ax = x - a.x; this.ay = y - a.y; this.actor.aim(this.ax, this.ay); }
  fire({ spread = 0, size = 1, col = 0x5ef2ff, pierce = false, blast = false, dmg = 1, speed = 11, kick = WEAPONS.ab_rifle.kick } = {}) {
    const a = this.actor; a.gunKick(kick, true); const m = a.muzzleWorld(_v.set(0, 0, 0)), ang = Math.atan2(this.ay ?? 0, this.ax ?? 1) + spread;
    this.shots.push({ x: m.x, y: m.y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed, life: 1, size, col: new THREE.Color(col), pierce, blast, dmg, hit: new Set() });
    this.spark(m.x, m.y, 3, ['#ffffff', '#c8fbff'], { speed: 1.6, life: 0.12, size: 0.05 });
  }
  spark(x, y, n, cols, { speed = 2.5, life = 0.4, size = 0.06, grav = -4, up = 0, dir = 0, spread = TAU, z = 0.4 } = {}) {
    for (let i = 0; i < n; i++) { if (this.parts.length >= 250) this.parts.shift(); const a = dir + (Math.random() - 0.5) * spread, sp = speed * rand(0.3, 1); this.parts.push({ x, y, z: rand(0, z), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + up, life: life * rand(0.6, 1.2), max: life, size: size * rand(0.7, 1.3), col: new THREE.Color(cols[(Math.random() * cols.length) | 0]), grav }); }
  }
  ring(x, y, r, col = 0xffffff, T = 0.35) { const R = this.rings.find((q) => q.t >= q.T) || this.rings[0]; R.x = x; R.y = y; R.r = r; R.t = 0; R.T = T; R.m.material.color.set(col); R.m.visible = true; }
  hand(i, x, y, o = {}) { const p = this.actor.root.position; this.ctl.arms[i] = { x: x - p.x, y: y - p.y, z: o.z ?? 0.35, thin: o.thin ?? 0, stiff: o.stiff ?? 900, damp: o.damp ?? 40, pose: o.pose ?? 'fist', snap: o.snap }; }
  free(i) { this.ctl.arms[i] = null; }
  globAt(x, y, vx, vy, col = 0x9be070) { const g = this.glob.find((q) => !q.live) || this.glob[0]; g.live = true; g.x = x; g.y = y; g.vx = vx; g.vy = vy; g.m.visible = true; g.m.material.color.set(col); g.t = 0; return g; }
  // ---------------- per frame
  update(dt) {
    dt = Math.min(dt, 1 / 20); this.t += dt; const sc = SCRIPTS[this.verb] || SCRIPTS.idle, T = sc.T || 3;
    if (this.t >= T) { this.t -= T; this.restart(); }
    sc.tick?.(this, this.s, this.t, dt, this.node?.fx || {});
    const a = this.actor; a.update(dt, { vx: this.s.vx || 0, vy: this.s.vy || 0, aimX: this.ax ?? 1, aimY: this.ay ?? 0, arms: this.ctl.arms });
    for (const g of this.germs) if (g.g.visible) g.update(dt);
    // rounds
    for (const s of this.shots) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      for (const g of this.germs) { if (!g.alive || s.hit.has(g) || Math.hypot(g.x - s.x, g.y - s.y) > g.r + 0.06) continue; s.hit.add(g); const d = Math.hypot(s.vx, s.vy) || 1, dead = g.hit(s.dmg, s.vx / d, s.vy / d, s.knock ?? 1.6);
        this.spark(s.x, s.y, 6, ['#ffffff', '#5ef2ff', '#f2c46a'], { speed: 2.4, life: 0.25, dir: Math.atan2(-s.vy, -s.vx), spread: 2.2 });
        if (s.blast) { this.ring(s.x, s.y, 0.95, 0xffc24a, 0.3); this.spark(s.x, s.y, 14, ['#ffd469', '#ff8a3a', '#ffffff'], { speed: 3.2, life: 0.35 }); for (const h of this.germs) if (h !== g && h.alive && Math.hypot(h.x - s.x, h.y - s.y) < 1.1) this.kill(h, h.hit(2, Math.sign(h.x - s.x) || 1, Math.sign(h.y - s.y) * 0.5, 2.5)); }
        this.kill(g, dead); if (!s.pierce) { s.life = 0; break; } }
    }
    this.shots = this.shots.filter((s) => s.life > 0 && Math.abs(s.x) < 4);
    let i = 0; for (const s of this.shots) { if (i >= 40) break; _q.setFromAxisAngle(_v.set(0, 0, 1), Math.atan2(s.vy, s.vx)); _m.compose(_v.set(s.x, s.y, 0.1), _q, _s.setScalar(s.size)); this.shotMesh.setMatrixAt(i, _m); this.shotMesh.setColorAt(i, s.col);
      _m.compose(_v.set(s.x - Math.cos(Math.atan2(s.vy, s.vx)) * 0.28 * s.size, s.y - Math.sin(Math.atan2(s.vy, s.vx)) * 0.28 * s.size, 0.08), _q, _s.set(0.36 * s.size, 0.025 * s.size, 0.02)); this.trail.setMatrixAt(i, _m); i++; }
    this.shotMesh.count = this.trail.count = i; this.shotMesh.instanceMatrix.needsUpdate = this.trail.instanceMatrix.needsUpdate = true; if (this.shotMesh.instanceColor) this.shotMesh.instanceColor.needsUpdate = true;
    // sparks
    let j = 0; for (const p of this.parts) { p.life -= dt; if (p.life <= 0) continue; p.vx *= Math.exp(-3 * dt); p.vy = p.vy * Math.exp(-3 * dt) + p.grav * dt; p.x += p.vx * dt; p.y += p.vy * dt; const k = Math.ceil((p.life / p.max) * 3) / 3; _m.compose(_v.set(p.x, p.y, p.z), _q.identity(), _s.setScalar(p.size * k)); this.pMesh.setMatrixAt(j, _m); this.pMesh.setColorAt(j, p.col); j++; }
    this.parts = this.parts.filter((p) => p.life > 0); this.pMesh.count = j; this.pMesh.instanceMatrix.needsUpdate = true; if (this.pMesh.instanceColor) this.pMesh.instanceColor.needsUpdate = true;
    for (const r of this.rings) { if (r.t >= r.T) { r.m.visible = false; continue; } r.t += dt; const u = clamp(r.t / r.T); r.m.position.set(r.x, r.y, 0.3); r.m.scale.setScalar(Math.max(0.01, r.r * (0.2 + 0.8 * Math.sqrt(u)))); r.m.material.opacity = 1 - u; }
    for (const g of this.glob) { if (!g.live) continue; g.t += dt; g.vy -= 2 * dt; g.x += g.vx * dt; g.y += g.vy * dt; g.m.position.set(g.x, g.y, 0.2); g.m.rotation.z += dt * 8; if (g.t > 2 || Math.abs(g.x) > 4) { g.live = false; g.m.visible = false; } }
    if (this.needle) this.needle.rotation.z = -0.6 + Math.sin(this.t * 3) * 0.15;
  }
  kill(g, dead) { if (!dead || !g.alive) return; g.alive = false; this.spark(g.x, g.y, 16, ['#f2c46a', '#ffe9b0', '#ffffff', '#d98a3a'], { speed: 3, life: 0.45, up: 1 }); this.ring(g.x, g.y, 0.6, 0xffe9b0, 0.25); g.g.visible = false; g.respawn = 0.5; }
  render(renderer) {
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(this.rt); renderer.render(this.scene, this.cam); renderer.setRenderTarget(prev);
  }
  dispose() { this.rt.dispose(); this.actor.dispose?.(); }
}

// ---------------------------------------------------------------- the clips (T = loop seconds; tick(bay, s, t, dt, fx))
const at = (t, a, b) => t >= a && t < b;
const once = (s, k) => (s[k] ? false : (s[k] = true));
function respawn(b, dt) { for (const g of b.germs) if (!g.alive && g.respawn > 0 && (g.respawn -= dt) <= 0) g.at(g.hx, g.hy, 3); }
const SCRIPTS = {
  idle: { T: 4, setup(b) { b.germ(0, 1.35, -0.05, 99).face.set('sleepy'); }, tick(b, s, t) { b.aim(1, Math.sin(t * 1.4) * 0.4); if (at(t, 2, 2.1) && once(s, 'w')) b.actor.face.set('happy', 1); } },
  shoot: { T: 3.2, setup(b, s, fx) { b.germ(0, 1.45, 0.0, fx.gunDmg ? 2 : 3); s.n = 0; },
    tick(b, s, t, dt, fx) { const g = b.germs[0]; b.aim(g.x, g.y); const crit = fx.gunCrit;
      if (t > 0.4 && t < 2.6 && t - (s.last || 0) > 0.42) { s.last = t; s.n++; const big = crit && s.n % 3 === 0; b.fire({ size: fx.gunDmg ? 1.25 : 1, col: big ? 0xffd469 : 0x5ef2ff, dmg: big ? 3 : 1 }); if (big) b.spark(g.x, g.y, 10, ['#ffd469', '#ffffff'], { speed: 3.4, life: 0.3 }); }
      respawn(b, dt); } },
  burst: { T: 3.2, setup(b) { b.germ(0, 1.4, 0.25, 4); b.germ(1, 1.65, -0.35, 4); },
    tick(b, s, t, dt, fx) { const tg = b.germs[0].alive ? b.germs[0] : b.germs[1]; b.aim(tg.x, tg.y); const rate = 0.11 / (1 + (fx.gunRate || 0)), sp = fx.gunSteady ? 0.015 : 0.07;
      if (t > 0.3 && t < 2.4 && t - (s.last || 0) > rate) { s.last = t; b.fire({ spread: (Math.random() - 0.5) * sp * 2 }); } respawn(b, dt); } },
  split: { T: 3.2, setup(b) { b.germ(0, 1.5, 0.55, 2); b.germ(1, 1.7, 0, 2); b.germ(2, 1.5, -0.55, 2); },
    tick(b, s, t, dt) { b.aim(1.7, 0); if (t > 0.4 && t < 2.4 && t - (s.last || 0) > 0.5) { s.last = t; for (const a of [-0.3, 0, 0.3]) b.fire({ spread: a, size: 0.9 }); } respawn(b, dt); } },
  pierce: { T: 3.4, setup(b) { b.germ(0, 0.65, 0, 2); b.germ(1, 1.3, 0, 2); b.germ(2, 1.95, 0, 2); },
    tick(b, s, t, dt, fx) { b.aim(2, 0); if (t > 0.5 && t < 2.6 && t - (s.last || 0) > 0.75) { s.last = t; b.fire({ pierce: true, size: 1.2, speed: 13 }); if (fx.gunKnock) b.shots[b.shots.length - 1].knock = 4; } respawn(b, dt); } },
  blast: { T: 3.2, setup(b) { b.germ(0, 1.35, 0.05, 2); b.germ(1, 1.85, 0.5, 3); b.germ(2, 1.9, -0.4, 3); },
    tick(b, s, t, dt) { b.aim(b.germs[0].x, b.germs[0].y); if (t > 0.5 && t < 2.5 && t - (s.last || 0) > 0.8) { s.last = t; b.fire({ blast: true, size: 1.2, col: 0xffc24a }); } respawn(b, dt); } },
  reload: { T: 5.4, setup(b, s, fx) { b.germ(0, 1.5, 0.1, 99).face.set('scared'); s.mag = WEAPONS.ab_rifle.mag + (fx.gunMag || 0); s.left = s.mag; s.rel = WEAPONS.ab_rifle.reload * (1 - (fx.gunReload || 0)); const mg = b.actor.gun?.userData.mag; if (mg) { mg.scale.y = 1 + (fx.gunMag || 0) / 14 * 0.7; } },
    tick(b, s, t, dt, fx) {
      b.aim(1.5, 0.1); const rate = 0.085;
      if (s.left > 0 && t > 0.3 && t - (s.last || 0) > rate) { s.last = t; s.left--; const last = fx.gunLast && s.left < 3; b.fire({ spread: (Math.random() - 0.5) * 0.06, size: last ? 1.3 : 1, col: last ? 0xffa64a : 0x5ef2ff, dmg: 0 }); if (!s.left) { s.r0 = t + 0.15; b.actor.face.set('determined', 2); } }
      if (s.r0 && t >= s.r0) { const p = (t - s.r0) / s.rel; if (p <= 1) b.actor.gunReload(p); else if (!s.done) { s.done = true; b.actor.gunReload(-1); b.actor.face.set('smug', 1); b.spark(b.actor.root.position.x + 0.5, b.actor.root.position.y - 0.1, 6, ['#ffffff', '#5ef2ff'], { speed: 1, life: 0.4, up: 1 }); } }
      if (s.done && t - (s.last || 0) > rate && t < s.r0 + s.rel + 0.9) { s.last = t; b.fire({ spread: (Math.random() - 0.5) * 0.06, dmg: 0 }); }
    } },
  punch: { T: 2.8, setup(b, s, fx) { s.d = 1.25 + (fx.reach || 0) * 1.6; b.germ(0, -1.05 + s.d, -0.05, 5); },
    tick(b, s, t, dt, fx) { const g = b.germs[0]; b.aim(g.x, g.y); const per = 0.34 / (1 + (fx.punchRate || 0)), k = Math.floor((t - 0.3) / per), ph = ((t - 0.3) % per) / per;
      for (const h of b.actor.arms) h.grow = 1 + (fx.fist || 0) * 1.4;
      if (t > 0.3 && t < 2.3) { const i = k % 2, ext = ph < 0.35 ? ph / 0.35 : 1 - (ph - 0.35) / 0.65; const tx = lerp(b.home.x + 0.5, g.x - g.r * 0.6, ext), ty = g.y + (i ? -0.12 : 0.12); b.hand(i, tx, ty, { thin: ext * 0.3, stiff: 1800, damp: 50 }); b.free(1 - i);
        if (ph > 0.3 && s.k !== k) { s.k = k; b.kill(g, g.hit(1, 1, 0, 2.2)); b.spark(g.x - g.r, g.y, 5, ['#ffffff', '#ffe9b0'], { speed: 2, life: 0.2, dir: Math.PI, spread: 2 }); b.actor.squash(-0.08, 0); } }
      else { b.free(0); b.free(1); } respawn(b, dt); } },
  charge: { T: 3.4, setup(b) { b.germ(0, 0.5, -0.05, 99); b.germ(1, 1.6, 0.45, 99); b.germ(2, 1.6, -0.5, 99); },
    tick(b, s, t, dt, fx) { const g = b.germs[0], a = b.actor; b.aim(g.x, g.y);
      if (t < 1.2) { const c = clamp((t - 0.2) / 0.9), j = Math.sin(t * 60) * 0.03 * c; b.hand(1, b.home.x - 0.35 - c * 0.25 + j, b.home.y + 0.2 + j, { thin: -0.2 * c, stiff: 400 }); a.squash(-0.004 * c, 0); if (c > 0.3 && Math.random() < 0.4) b.spark(b.home.x - 0.6, b.home.y + 0.2, 1, ['#ffd469', '#ffffff'], { speed: 1, life: 0.3, up: 0.5 }); a.face.set('angry', 0.3); }
      else if (t < 1.55) { const u = clamp((t - 1.2) / 0.12); b.hand(1, lerp(b.home.x - 0.6, g.x - g.r * 0.5, u), g.y, { thin: 0.55 * u, stiff: 2400, damp: 60, snap: u >= 1 });
        if (u >= 1 && once(s, 'hit')) { g.hit(1, 1, 0.1, 9); b.spark(g.x, g.y, 18, ['#ffffff', '#ffd469', '#ff8a3a'], { speed: 4, life: 0.4 }); a.squash(-0.25, 0); if (fx.punchWave || fx.heavyDmg) { b.ring(g.x + 0.3, g.y, 1.3, 0xffd469, 0.4); for (const h of b.germs.slice(1)) h.hit(1, 1, Math.sign(h.y) * 0.6, 4); } if (fx.shards) for (let k = 0; k < 3; k++) b.spark(g.x, g.y, 2, ['#e8f0f0', '#9be0ff'], { speed: 5, life: 0.5, dir: (k - 1) * 0.6, spread: 0.2, grav: 0 }); } }
      else { b.free(1); if (once(s, 'f')) a.face.set('flex', 1.2); } } },
  shield: { T: 3.2, setup(b) { b.germ(0, 1.6, 0.1, 99).face.set('evil'); },
    tick(b, s, t, dt) { const a = b.actor, g = b.germs[0]; b.aim(1, 0); const up = t > 0.5 && t < 2.8; const k = clamp(b.bubble.scale.x + (up ? dt * 8 : -dt * 8) * 0.7, 0.01, 0.74);
      b.bubble.visible = k > 0.05; b.bubble.scale.set(k, k, k * 0.45); b.bubble.position.set(0.68, 0, 0.25); b.bubble.quaternion.setFromUnitVectors(_v.set(0, 1, 0), _s.set(1, 0, 0.15).normalize());
      if (up) b.hand(1, b.home.x + 0.66, b.home.y, { thin: -0.3, stiff: 900, pose: 'open' }); else b.free(1);
      if (t > 0.8 && t < 2.6 && t - (s.last || 0) > 0.5) { s.last = t; b.globAt(g.x - 0.4, g.y, -3.2, 0.4); g.sq = 0.3; }
      for (const q of b.glob) if (q.live && q.x < b.home.x + 0.85) { q.live = false; q.m.visible = false; b.spark(q.x, q.y, 8, ['#c8f0ff', '#ffffff', '#9be070'], { speed: 2.2, life: 0.3, dir: 0, spread: 2.4 }); a.squash(0.06, 0); }
      b.bubble.material.userData.u && (b.bubble.material.userData.u.uTime.value += dt); } },
  parry: { T: 3.0, setup(b) { b.germ(0, 1.55, 0.05, 99).face.set('evil'); },
    tick(b, s, t, dt, fx) { const a = b.actor, g = b.germs[0]; b.aim(1, 0);
      if (at(t, 0.4, 0.5) && once(s, 'spit')) { s.q = b.globAt(g.x - 0.4, g.y, -3.4, 0.3); g.sq = 0.3; }
      const up = t > 1.05 && t < 1.45, k = clamp(b.bubble.scale.x + (up ? dt * 14 : -dt * 6) * 0.7, 0.01, 0.74); b.bubble.visible = k > 0.05; b.bubble.scale.set(k, k, k * 0.45); b.bubble.position.set(0.68, 0, 0.25); b.bubble.quaternion.setFromUnitVectors(_v.set(0, 1, 0), _s.set(1, 0, 0.15).normalize());
      if (s.q?.live && s.q.x < b.home.x + 0.85) { s.q.live = false; s.q.m.visible = false; b.ring(b.home.x + 0.75, b.home.y, 0.7, 0xffffff, 0.25); b.spark(b.home.x + 0.8, b.home.y, 14, ['#ffffff', '#ffd469'], { speed: 3, life: 0.3 }); a.face.set('smug', 1.4); if (fx.reflect) s.back = b.globAt(b.home.x + 0.9, b.home.y, 4.2, 0.2, 0xffd469); else { g.face.set('dizzy', 1.6); g.spin = 6; } }
      if (s.back?.live && s.back.x > g.x - g.r) { s.back.live = false; s.back.m.visible = false; g.hit(1, 1, 0, 3); g.face.set('dizzy', 1.4); g.spin = 6; b.spark(g.x, g.y, 12, ['#ffd469', '#ffffff'], { speed: 3, life: 0.35 }); }
      if (t > 2.4) g.spin *= 0.9; } },
  dash: { T: 2.8, setup(b, s) { b.barrier.visible = true; b.barrier.position.set(0.55, -0.1, 0); b.barrier.rotation.set(0, 0, 0); b.germ(0, 0.55, -0.1, 1).g.visible = false; b.germs[0].alive = false; s.x = b.home.x; },
    tick(b, s, t, dt, fx) { const a = b.actor; b.aim(1, 0); const p = a.root.position;
      if (t < 0.6) { p.x = b.home.x; s.vx = 0; }
      else if (t < 0.95) { const u = (t - 0.6) / 0.35; p.x = lerp(b.home.x, 1.9, 1 - Math.pow(1 - u, 2)); s.vx = 18; if (once(s, 'go')) { a.squash(0.4, 0); a.face.set('determined', 1); b.ring(b.home.x, b.home.y, 0.6, 0xffffff, 0.25); }
        b.spark(p.x - 0.4, p.y + rand(-0.3, 0.3), 2, ['#ffffff', '#c8fbff'], { speed: 0.6, life: 0.3, grav: 0, dir: Math.PI, spread: 0.3 }); if (p.x > 0.5 && once(s, 'thru')) { b.spark(0.55, -0.1, 14, ['#ffffff', '#ffd469', '#d84a3a'], { speed: 3, life: 0.35 }); b.barrier.rotation.z = 0.2; } }
      else if (t < 1.9) { s.vx = 0; p.x = 1.9; if (once(s, 'ok')) a.face.set('smug', 1.2); }
      else { const u = clamp((t - 1.9) / 0.8); p.x = lerp(1.9, b.home.x, u * u * (3 - 2 * u)); s.vx = -3; }
      b.barrier.rotation.z *= 0.92; void fx; } },
  spin: { T: 3.0, setup(b) { b.germ(0, -0.25, 0.55, 99); b.germ(1, 0.0, -0.45, 99); b.germ(2, -1.9, 0.1, 99); },
    tick(b, s, t, dt, fx) { const a = b.actor; b.aim(1, 0); const c = clamp((t - 0.3) / 0.8);
      if (t < 1.1) a.spinA += dt * (5 + c * 28); else if (t < 1.3) { if (once(s, 'push')) { b.ring(b.home.x, b.home.y, 1.5, fx.spinPoison ? 0x9be070 : 0xffffff, 0.35); for (const g of b.germs) { const dx = g.x - b.home.x, dy = g.y - b.home.y, l = Math.hypot(dx, dy) || 1; g.hit(1, dx / l, dy / l, 7); if (fx.spinPoison) g.setTint(0x9be070, 0.5); } } a.spinA += dt * 30; }
      else a.spinA *= Math.exp(-6 * dt); if (t > 1.0 && t < 1.4) b.spark(b.home.x + rand(-0.6, 0.6), b.home.y + rand(-0.6, 0.6), 1, fx.spinPoison ? ['#9be070'] : ['#ffffff'], { speed: 1, life: 0.3, grav: 0 }); } },
  engulf: { T: 3.4, setup(b) { const g = b.germ(0, -0.1, -0.05, 99); g.face.set('dizzy'); g.spin = 2; },
    tick(b, s, t, dt) { const a = b.actor, g = b.germs[0]; b.aim(1, 0);
      if (t < 2.2) { const k = 0.5 + clamp((t - 0.3) / 1.8) * 0.5, w = g.r * 1.1; b.hand(0, g.x - 0.05, g.y + w * k, { thin: 0.2, stiff: 600, pose: 'open' }); b.hand(1, g.x - 0.05, g.y - w * k, { thin: 0.2, stiff: 600, pose: 'open' }); a.face.set('eat', 0.3);
        if (t > 0.5 && t - (s.last || 0) > 0.28) { s.last = t; a.squash(0.15, 0); g.sq = 0.3; g.x -= 0.05; b.spark(g.x, g.y, 3, ['#ffe9b0', '#ffffff'], { speed: 2, life: 0.25 }); } g.held = true; g.x = lerp(g.x, b.home.x + 0.35, dt * 1.2); g.s = 1 - clamp((t - 1.2) / 1.0) * 0.4; }
      else if (once(s, 'gulp')) { g.alive = false; g.g.visible = false; b.free(0); b.free(1); a.squash(0.5, 0); a.face.set('yum', 1.2); const holder = new THREE.Group(); const m = g.body.clone(); m.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.7; o.renderOrder = 2; } }); holder.add(m); holder.scale.setScalar(0.42); a.stomach.add(holder); s.held = holder; b.spark(b.home.x + 0.3, b.home.y, 12, ['#ffffff', '#ffe9b0'], { speed: 2.5, life: 0.4 }); }
      if (s.held) { s.held.rotation.x += dt * 1.3; s.held.rotation.z += dt; } } },
  digest: { T: 3.6, setup(b, s) { const holder = new THREE.Group(); const g = b.germs[0]; const m = g.body.clone(); m.traverse((o) => { if (o.material) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.75; o.renderOrder = 2; } }); holder.add(m); holder.scale.setScalar(0.42); b.actor.stomach.add(holder); s.h = holder; s.m = m; b.actor.face.set('yum', 3); },
    tick(b, s, t, dt, fx) { const u = clamp(t / 2.6) * (1 + (fx.digest || 0) * 0.4); s.h.scale.setScalar(Math.max(0.01, 0.42 * (1 - Math.min(1, u) * 0.85))); s.h.rotation.x += dt * 1.3; s.h.rotation.z += dt; s.m.traverse((o) => { if (o.material) o.material.opacity = 0.75 * (1 - Math.min(1, u) * 0.8); });
      const p = b.actor.root.position; b.aim(1, 0.2); if (Math.random() < dt * 14) b.spark(p.x + rand(-0.3, 0.3), p.y + rand(-0.3, 0.1), 1, ['#ffffff', '#e8fff0'], { speed: 0.3, life: 0.7, grav: 0.8, size: 0.05 });
      if (u >= 1 && once(s, 'done')) { s.h.visible = false; b.actor.flash = 0.5; b.actor.face.set('joy', 1.2); b.spark(p.x, p.y + 0.4, 16, ['#ffd469', '#fff2a0', '#ffffff', fx.bonusMat ? '#e8a0c0' : '#ffd469'], { speed: 2.2, life: 0.8, up: 2, grav: -2 }); if (fx.digestBurst) b.ring(p.x, p.y, 1.4, 0xa8e05a, 0.4); } } },
  focus: { T: 3.4, setup(b) { b.actor.face.set('sleepy', 2); },
    tick(b, s, t, dt, fx) { const a = b.actor, p = a.root.position, R = 0.55, sp = 1 + (fx.focusSpeed || 0); b.aim(0.2, 1); const c = clamp((t - 0.3) * sp / 1.8), w = Math.sin(t * 9) * 0.03;
      if (c < 1) { b.hand(0, p.x - R * 0.55, p.y + R * (0.15 + c * 0.3) + w, { z: 0.55, thin: -0.1, stiff: 500 }); b.hand(1, p.x + R * 0.55, p.y + R * (0.15 + c * 0.3) - w, { z: 0.55, thin: -0.1, stiff: 500 }); if (Math.random() < dt * 20) { const a2 = Math.random() * TAU; b.spark(p.x + Math.cos(a2) * 1.1, p.y + Math.sin(a2) * 1.1, 1, ['#ffffff', '#c8f0e8'], { speed: 1.6, life: 0.5, dir: a2 + Math.PI, spread: 0.2, grav: 0 }); } if (fx.focusMove) p.x = b.home.x + Math.sin(t * 2) * 0.25; }
      else if (once(s, 'pop')) { b.free(0); b.free(1); a.flash = 0.8; a.squash(0.3); a.face.set('joy', 1.4); b.ring(p.x, p.y, 1.1, 0xffffff, 0.35); b.spark(p.x, p.y, 18, ['#ffffff', '#c8f0e8', '#7fcfb8'], { speed: 2.6, life: 0.5 }); if (fx.focusBurst) b.ring(p.x, p.y, 2.2, 0x7fcfb8, 0.5); } } },
  tank: { T: 3.2, setup(b) { b.germ(0, 1.8, -0.05, 99).face.set('angry'); },
    tick(b, s, t, dt, fx) { const a = b.actor, g = b.germs[0]; b.aim(g.x, g.y); g.held = true;
      if (t < 0.9) g.x = lerp(1.8, 1.4, t / 0.9); else if (t < 1.15) g.x = lerp(1.4, b.home.x + 0.95, (t - 0.9) / 0.25);
      else if (once(s, 'hit')) { a.squash(0.45, Math.PI); a.flash = 0.7; a.face.set('hurt', 0.5); g.vx = 3; g.sq = 0.4; b.spark(b.home.x + 0.55, b.home.y, 12, ['#ffffff', '#f6c9b0'], { speed: 2.4, life: 0.35, dir: 0, spread: 2 }); if (fx.thornDmg) { g.hit(1, 1, 0, 2); b.spark(g.x, g.y, 8, ['#ffd469', '#ffffff'], { speed: 2, life: 0.3 }); } }
      else { g.x = Math.min(1.8, g.x + dt * 1.2); if (t > 1.6 && once(s, 'ok')) a.face.set('determined', 1.4); } } },
  regen: { T: 3.2, setup(b) { b.actor.face.set('hurt', 0.8); },
    tick(b, s, t, dt) { const a = b.actor, p = a.root.position; b.aim(1, 0.3);
      if (t > 0.6 && t < 2.4 && Math.random() < dt * 16) b.spark(p.x + rand(-0.5, 0.5), p.y + rand(-0.5, 0.2), 1, ['#7fd896', '#ffffff', '#b9f0c8'], { speed: 0.4, life: 0.8, grav: 1.2, size: 0.07 });
      if (at(t, 2.2, 2.3) && once(s, 'heal')) { a.flash = 0.6; a.squash(0.2); a.face.set('happy', 1.2); b.ring(p.x, p.y, 0.9, 0x7fd896, 0.3); } } },
  poison: { T: 3.2, setup(b) { b.germ(0, 1.5, 0, 3); },
    tick(b, s, t, dt, fx) { const g = b.germs[0]; b.aim(g.x, g.y);
      if (fx.gunPoison) { if (t > 0.4 && t < 2.2 && t - (s.last || 0) > 0.4) { s.last = t; b.fire({ col: 0x9be070, dmg: 0.6 }); g.setTint(0x9be070, 0.5); s.pois = t; } }
      else if (t > 0.4 && t < 1.6 && t - (s.last || 0) > 0.35) { s.last = t; const m = b.actor.root.position; b.globAt(m.x + 0.6, m.y + 0.1, 4, 1.2); b.actor.face.set('angry', 0.4); }
      for (const q of b.glob) if (q.live && Math.hypot(q.x - g.x, q.y - g.y) < g.r + 0.1) { q.live = false; q.m.visible = false; g.setTint(0x9be070, 0.55); g.flash = 0.6; s.pois = t; b.spark(q.x, q.y, 8, ['#9be070', '#d8ffb0'], { speed: 2, life: 0.3 }); }
      if (s.pois && g.alive) { if (Math.random() < dt * 10) b.spark(g.x + rand(-0.3, 0.3), g.y + 0.3, 1, ['#9be070', '#c8f08a'], { speed: 0.3, life: 0.6, grav: 1, size: 0.07 }); if (t - (s.tk || 0) > 0.4) { s.tk = t; b.kill(g, g.hit(0.35 * (1 + (fx.venomMul || 0)), 0, 0, 0)); g.face.set('sick', 0.6); } }
      respawn(b, dt); } },
  cloud: { T: 3.4, setup(b) { b.germ(0, 0.45, 0.4, 3); b.germ(1, 0.6, -0.45, 3); },
    tick(b, s, t, dt) { const p = b.actor.root.position; b.aim(1, 0); if (t > 0.4 && t < 2.6 && Math.random() < dt * 40) { const a = Math.random() * TAU, r = rand(0.3, 1.5); b.spark(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r * 0.7, 1, ['#c8d890', '#a8c070', '#e0e8b0'], { speed: 0.3, life: 0.9, grav: 0.2, size: 0.14 }); }
      for (const g of b.germs) if (g.alive && t > 0.8) { g.setTint(0x9be070, 0.5); g.face.set('sick', 0.4); g.hx = g.x; if (t - (s.tk || 0) > 0.45) { b.kill(g, g.hit(0.5, 0, 0, 0)); } } if (t - (s.tk || 0) > 0.45) s.tk = t; respawn(b, dt); } },
  acid: { T: 3.2, setup(b) { b.puddle.visible = true; b.puddle.position.set(b.home.x, -1.24, 0); b.puddle.scale.setScalar(0.01); b.actor.face.set('smug', 3); },
    tick(b, s, t) { b.aim(1, -0.2); b.puddle.scale.setScalar(Math.max(0.01, clamp(t / 0.8) * 1.4)); if (Math.random() < 0.3) b.spark(b.home.x + rand(-1.2, 1.2), -1.2, 1, ['#c8f08a', '#a8e05a', '#ffffff'], { speed: 0.4, life: 0.6, grav: 1.4, up: 0.6, size: 0.06, z: 0.6 }); } },
  sprint: { T: 2.6, setup(b, s) { s.vx = 14; },
    tick(b, s, t, dt) { const p = b.actor.root.position; b.aim(1, 0); p.x = b.home.x + 0.4 + Math.sin(t * 3) * 0.08; p.y = b.home.y + Math.sin(t * 9) * 0.04; s.vx = 14;
      if (Math.random() < dt * 30) b.spark(2.5, rand(-1, 1.2), 1, ['#ffffff', '#cfe6dc'], { speed: 9, life: 0.5, dir: Math.PI, spread: 0, grav: 0, size: 0.04 });
      if (Math.random() < dt * 10) b.spark(p.x - 0.6, p.y + rand(-0.3, 0.3), 1, ['#ffffff', '#c8fbff'], { speed: 2, life: 0.3, dir: Math.PI, spread: 0.3, grav: 0 }); } },
  mutate: { T: 3.2, setup() {},
    tick(b, s, t, dt) { const a = b.actor, p = a.root.position; b.aim(0.4, 1);
      if (t < 2.2) for (let k = 0; k < 2; k++) { const ph = t * 5 + k * Math.PI, y = -0.8 + ((t * 0.9) % 1.6); if (Math.random() < 0.7) b.spark(p.x + Math.cos(ph) * 0.8, p.y + y, 1, [k ? '#e8a42a' : '#6fa3c6', '#ffffff'], { speed: 0.05, life: 0.35, grav: 0, size: 0.07, z: Math.sin(ph) * 0.8 + 0.4 }); }
      if (at(t, 2.2, 2.3) && once(s, 'm')) { a.flash = 0.8; a.squash(0.35); a.face.set('joy', 1.2); b.ring(p.x, p.y, 1.2, 0xe8a42a, 0.35); b.spark(p.x, p.y, 20, ['#e8a42a', '#6fa3c6', '#ffffff'], { speed: 3, life: 0.5 }); } void dt; } },
  flex: { T: 3.4, setup(b) { b.actor.face.set('determined', 1); },
    tick(b, s, t, dt) { const a = b.actor, p = a.root.position, R = 0.55; b.aim(1, 0.2); a.bulk = lerp(a.bulk, t > 0.5 && t < 2.8 ? 1 : 0, 1 - Math.exp(-6 * dt));
      if (t > 0.9 && t < 2.6) { b.hand(0, p.x - R * 1.6, p.y + R * 1.1, { thin: -0.5 }); b.hand(1, p.x + R * 1.6, p.y + R * 1.1, { thin: -0.5 }); if (once(s, 'f')) { a.face.set('flex', 1.8); b.ring(p.x, p.y, 1.3, 0xffd469, 0.3); } } else { b.free(0); b.free(1); }
      a.root.scale.setScalar(1 + a.bulk * 0.12); } },
  drill: { T: 2.8, setup(b) { b.germ(0, 0.9, -0.05, 2); },
    tick(b, s, t, dt) { const a = b.actor, p = a.root.position; b.aim(1, 0); if (t > 0.3 && t < 1.3) { a.spinA += dt * 40; p.x = lerp(b.home.x, 1.7, clamp((t - 0.5) / 0.7)); s.vx = 10; b.spark(p.x - 0.4, p.y + rand(-0.2, 0.2), 1, ['#ffffff', '#c8fbff'], { speed: 1, life: 0.3, dir: Math.PI, spread: 0.3, grav: 0 }); for (const g of b.germs) if (g.alive && Math.abs(g.x - p.x) < 0.5) b.kill(g, g.hit(3, 1, 0, 3)); }
      else if (t >= 1.3) { a.spinA *= Math.exp(-6 * dt); s.vx = 0; p.x = lerp(1.7, b.home.x, clamp((t - 1.6) / 0.9)); } respawn(b, dt); } },
  cyclone: { T: 3.2, setup(b) { b.germ(0, 0.4, 0.5, 3); b.germ(1, 0.55, -0.4, 3); },
    tick(b, s, t, dt) { const a = b.actor, p = a.root.position; b.aim(1, 0); if (t > 0.3 && t < 2.5) { a.spinA += dt * 30; for (let k = 0; k < 2; k++) { const ph = t * 9 + k * Math.PI, r = 0.7 + Math.sin(t * 3) * 0.1; b.spark(p.x + Math.cos(ph) * r, p.y + Math.sin(ph) * r * 0.8, 1, ['#9be070', '#c8f08a'], { speed: 0.1, life: 0.3, grav: 0, size: 0.08 }); }
      for (const g of b.germs) if (g.alive) { g.hx = lerp(g.hx, p.x + 0.9 * Math.sign(g.y || 1), dt); g.setTint(0x9be070, 0.5); if (t - (s.tk || 0) > 0.4) b.kill(g, g.hit(0.6, 0, 0, 0)); } if (t - (s.tk || 0) > 0.4) s.tk = t; } else a.spinA *= Math.exp(-6 * dt); respawn(b, dt); } },
  swarm: { T: 3.2, setup(b) { b.germ(0, 1.5, 0.5, 2); b.germ(1, 1.7, -0.4, 2); },
    tick(b, s, t, dt) { b.aim(1, 0.3); if (t > 0.4 && t < 2.2 && t - (s.last || 0) > 0.3) { s.last = t; b.fire({ spread: rand(-0.5, 0.5), size: 0.7, col: 0xc9a8ff, speed: 6 }); }
      for (const q of b.shots) { const tg = b.germs.filter((g) => g.alive).sort((a, c) => Math.hypot(a.x - q.x, a.y - q.y) - Math.hypot(c.x - q.x, c.y - q.y))[0]; if (tg) { const dx = tg.x - q.x, dy = tg.y - q.y, l = Math.hypot(dx, dy) || 1; q.vx = lerp(q.vx, (dx / l) * 6, dt * 4); q.vy = lerp(q.vy, (dy / l) * 6, dt * 4); } } respawn(b, dt); } },
  pounce: { T: 3.0, setup(b) { b.germ(0, 1.2, -0.3, 2); },
    tick(b, s, t, dt) { const a = b.actor, p = a.root.position; b.aim(1, -0.3); if (t > 0.3 && t < 1.0) { const u = (t - 0.3) / 0.7; p.x = lerp(b.home.x, 1.2, u); p.y = b.home.y + Math.sin(u * Math.PI) * 0.9 - u * 0.15; s.vx = 4; }
      else if (t >= 1.0 && once(s, 'slam')) { a.squash(0.5, Math.PI / 2); b.ring(1.2, -0.6, 1.4, 0xffffff, 0.35); b.spark(1.2, -0.7, 16, ['#ffffff', '#e0d0b0'], { speed: 3, life: 0.4, up: 1 }); for (const g of b.germs) if (g.alive) b.kill(g, g.hit(3, 1, 0.5, 4)); }
      else if (t > 1.6) { const u = clamp((t - 1.6) / 1.0); p.x = lerp(1.2, b.home.x, u); p.y = lerp(b.home.y - 0.15, b.home.y, u); s.vx = -2; } respawn(b, dt); } },
};
export const DEMO_VERBS = Object.keys(SCRIPTS);
void S;
