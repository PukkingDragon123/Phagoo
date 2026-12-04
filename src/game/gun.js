// GUN RUNTIME (player.gun): the ONE gun (AB-47 antibody blaster) — magazine + reload (reserve is infinite: the reload is
// the commitment), bloom, recoil, PARTS.gun upgrades (dmg / mag / rate / reload / 3-way split / pierce / oxidizer splash),
// plus the pooled bullet system (pixel tracers + low-poly round heads) and 3D brass casings & dropped mags.
// Damage always goes through game.attack(type 'bullet'), so shooting WEAKENS germs (tagging them for E-engulf).
// Bullet hits on germs trickle the digest vessel (punches fill it faster). With the 'acid' skill hits carry hit.acid.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { particles } from '../gfx/particles.js';
import { shockwave, flashLight, initFxLights } from '../gfx/fx.js';
import { Entity } from '../entities/entity.js';
import { Projectile } from '../entities/enemies.js';
import { S, bus, stats, hasSkill } from './state.js';
import { WEAPONS } from './arsenal.js';
import { clamp, rand, TAU } from '../core/math.js';

// kid-PHAGOO rooms (before Captain Myo issues the rifle) have no gun
const KID_ROOMS = new Set(['home', 'panic', 'lonely', 'gym']);
export const gunArmed = () => !!(S.flags.armed || S.flags.gymDone || !KID_ROOMS.has(S.room));
const CRIT = 1.75, VESSEL_GUN = 0.018, SPLIT = [-0.13, 0, 0.13], ACID_COL = 0xb4ff6a;
const _v = new THREE.Vector3();

// per-class game feel (sound, bloom growth/recovery, body push, shake, crit chance, knock/stun per hit, tracer [width, length], round head, casing)
const FEEL = {
  RIFLE: { sfx: 'gun_rifle', bloomAdd: 0.013, bloomMax: 0.08, bloomRec: 7, push: 0.7, shake: 0.045, crit: 0.08, knock: 1.6, stun: 0.04, tracer: [0.075, 1.05], head: 'y', casing: 'brass', flash: 1, light: 9 },
  SIDEARM: { sfx: 'gun_pistol', bloomAdd: 0.03, bloomMax: 0.07, bloomRec: 9, push: 1.9, shake: 0.06, crit: 0.12, knock: 2.4, stun: 0.07, tracer: [0.07, 0.6], head: 'oct', casing: 'brass', flash: 0.8, light: 7 },
  SMG: { sfx: 'gun_smg', bloomAdd: 0.011, bloomMax: 0.09, bloomRec: 6, push: 0.5, shake: 0.032, crit: 0.05, knock: 0.9, stun: 0.025, tracer: [0.055, 0.8], head: 'cube', casing: 'brass', flash: 0.72, light: 6 },
  SHOTGUN: { sfx: 'gun_shotgun', bloomAdd: 0, bloomMax: 0, bloomRec: 8, push: 2.8, shake: 0.17, crit: 0.04, knock: 2.6, stun: 0.09, tracer: [0.06, 0.5], head: 'tet', casing: 'shell', flash: 1.5, light: 16 },
  MARKSMAN: { sfx: 'gun_marksman', bloomAdd: 0.09, bloomMax: 0.11, bloomRec: 3.5, push: 3.2, shake: 0.2, crit: 0.35, knock: 7, stun: 0.35, tracer: [0.1, 2.4], head: 'dia', casing: 'brass', flash: 1.6, light: 18 },
  LAUNCHER: { sfx: 'gun_launcher', bloomAdd: 0, bloomMax: 0, bloomRec: 5, push: 3.6, shake: 0.15, crit: 0, knock: 0, stun: 0, tracer: null, head: null, casing: null, flash: 1.2, light: 12 },
};

// ======================================================================================
// FX: tracers, heads, casings, grenades (instanced, pooled, created once per scene)
// ======================================================================================
const MAXB = 200, MAXC = 72, MAXG = 8, MAXT = 24;
const B = [], C = [], GR = [], TR = []; // bullets, casings, grenades, lingering beam trails
let fx = null, gid = 0;
function pixGradTex() { // hard 8-step alpha ramp (pixel tracer tail → head)
  const c = document.createElement('canvas'); c.width = 8; c.height = 1; const g = c.getContext('2d');
  [0.1, 0.22, 0.35, 0.5, 0.65, 0.82, 1, 1].forEach((a, i) => { g.fillStyle = `rgba(255,255,255,${a})`; g.fillRect(i, 0, 1, 1); });
  const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; return t;
}
function yGeo() { // low-poly Y antibody: stem + two arms (opening faces +x)
  const parts = []; const stem = new THREE.BoxGeometry(0.5, 0.11, 0.08); stem.translate(-0.25, 0, 0); parts.push(stem);
  for (const s of [-1, 1]) { const a = new THREE.BoxGeometry(0.32, 0.1, 0.08); a.translate(0.16, 0, 0); a.rotateZ(s * 0.62); parts.push(a); }
  return mergeBoxes(parts);
}
function mergeBoxes(list) {
  const pos = [], nrm = []; for (const g0 of list) { const g = g0.toNonIndexed(); pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); return out;
}
function crateTex() { // olive ammo crate, pixel-art: dark frame, stencilled yellow band with rounds
  const mk = (emit) => {
    const c = document.createElement('canvas'); c.width = 32; c.height = 24; const g = c.getContext('2d'), r = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    if (!emit) { r(0, 0, 32, 24, '#4d5a26'); r(0, 0, 32, 2, '#2e3616'); r(0, 22, 32, 2, '#2e3616'); r(0, 0, 2, 24, '#2e3616'); r(30, 0, 2, 24, '#2e3616'); r(2, 2, 28, 1, '#6c7c38'); for (let x = 4; x < 30; x += 6) r(x, 3, 1, 5, '#3c4720'); }
    else r(0, 0, 32, 24, '#000');
    r(2, 9, 28, 7, emit ? '#ffcf3a' : '#e8b22a'); if (!emit) r(2, 15, 28, 1, '#9a7212');
    for (let i = 0; i < 5; i++) { const x = 5 + i * 5; r(x, 10, 2, 5, emit ? '#5a3a00' : '#6a4a10'); r(x, 10, 2, 1, emit ? '#ffffff' : '#fff2c0'); }
    const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.SRGBColorSpace; return t;
  };
  return { map: mk(false), emissiveMap: mk(true) };
}
export function initGunFx(scene) {
  initFxLights(scene, 2);
  if (fx) { for (const m of fx.all) if (m.parent !== scene) scene.add(m); return; }
  const grad = pixGradTex(), plane = new THREE.PlaneGeometry(1, 1); plane.translate(-0.5, 0, 0); // origin at the HEAD end, tail toward -x
  const glowMat = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const inst = (geo, mat, n, order) => { const m = new THREE.InstancedMesh(geo, mat, n); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.setColorAt(0, new THREE.Color()); m.count = 0; m.frustumCulled = false; m.renderOrder = order; return m; };
  const tracer = inst(plane, glowMat(grad), MAXB + MAXT, 18), core = inst(plane, glowMat(grad), MAXB + MAXT, 19);
  const headMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false });
  const heads = {
    y: inst(yGeo(), headMat, MAXB, 20), oct: inst(new THREE.OctahedronGeometry(0.085, 0), headMat, MAXB, 20), cube: inst(new THREE.BoxGeometry(0.09, 0.09, 0.09), headMat, MAXB, 20),
    tet: inst(new THREE.TetrahedronGeometry(0.075, 0), headMat, MAXB, 20), dia: inst(new THREE.OctahedronGeometry(0.1, 0).scale(2.6, 0.55, 0.55), headMat, MAXB, 20),
  };
  const casingMat = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, flatShading: true });
  const casings = inst(new THREE.BoxGeometry(1, 1, 1), casingMat, MAXC, 17);
  // peroxide grenade: chunky low-poly bottle (green body, white cap, glowing band)
  const gBody = new THREE.CylinderGeometry(0.1, 0.12, 0.26, 6), gCap = new THREE.CylinderGeometry(0.06, 0.07, 0.09, 6), gBand = new THREE.CylinderGeometry(0.125, 0.125, 0.05, 6);
  gCap.translate(0, 0.17, 0); const gm = new THREE.MeshLambertMaterial({ color: 0x5ec23a, flatShading: true }), cm = new THREE.MeshLambertMaterial({ color: 0xf2f2e8, flatShading: true }), bm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9dff5a).multiplyScalar(2), toneMapped: false });
  const grenades = []; for (let i = 0; i < MAXG; i++) { const g = new THREE.Group(); g.add(new THREE.Mesh(gBody, gm), new THREE.Mesh(gCap, cm), new THREE.Mesh(gBand, bm)); g.visible = false; g.rotation.z = -Math.PI / 2; grenades.push(g); scene.add(g); }
  const crate = crateTex();
  fx = { tracer, core, heads, casings, grenades, crateGeo: new THREE.BoxGeometry(0.62, 0.42, 0.38), crateMat: new THREE.MeshLambertMaterial({ map: crate.map, emissiveMap: crate.emissiveMap, emissive: new THREE.Color(1.6, 1.3, 0.6), flatShading: true }) };
  fx.all = [tracer, core, casings, ...Object.values(heads)]; scene.add(...fx.all);
  for (let i = 0; i < MAXB; i++) B.push({ on: false }); for (let i = 0; i < MAXC; i++) C.push({ on: false }); for (let i = 0; i < MAXG; i++) GR.push({ on: false, mesh: grenades[i] });
}
export function clearGunFx() { for (const b of B) b.on = false; for (const c of C) c.on = false; for (const g of GR) { g.on = false; g.mesh.visible = false; } TR.length = 0; numAcc.clear(); }

// ---- damage-number aggregation (pellets / SMG streams merge into one popping number per target) ----
const numAcc = new Map(); let curTarget = null;
function numSink(x, y, n, heavy) { const k = curTarget || 'x'; const a = numAcc.get(k); if (a) { a.n += n; a.heavy ||= heavy; a.x = x; a.y = y; } else numAcc.set(k, { n, heavy, x, y, t: 0 }); }
function flushNumbers(game, dt) { for (const [k, a] of numAcc) { a.t += dt; if (a.t > 0.075 || (k.alive === false && a.t > 0.02)) { game.dialogue?.number(a.x, a.y, a.n, a.heavy); numAcc.delete(k); } } }

let hitSfxT = 0, ricT = 0, freezeT = 0, tinkT = 0, clankT = 0;
const popLater = [];
function hitStop(s) { if (engine.time - freezeT < 0.1) return; freezeT = engine.time; engine.freeze(s); }

// ======================================================================================
// Bullets
// ======================================================================================
function spawnBullet(game, P, o) {
  let b = B.find((x) => !x.on); if (!b) { b = B[0]; for (const x of B) if (x.age > b.age) b = x; } // steal the oldest
  const sp = o.speed, a = o.a;
  Object.assign(b, {
    on: true, dying: 0, _mercy: null, x: o.x, y: o.y, ox: o.x, oy: o.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, sp, dist: 0, range: o.range, age: 0, def: o.def, feel: o.feel, cls: o.def.cls, pierce: !!(o.pierce ?? o.def.pierce),
    r: o.r ?? 0.07, len: o.len, w: o.w, head: o.head, bright: o.bright ?? 1, dmgMul: o.dmgMul, spin: rand(0, TAU), hits: 0, color: (b.color || new THREE.Color()).set(o.color ?? o.def.color), blast: !!o.blast, blasted: false,
    hit: { id: 'g' + gid++, dmg: o.def.dmg, kx: Math.cos(a), ky: Math.sin(a), knock: o.feel.knock * (1 + (o.def.knockMul || 0)), stun: o.feel.stun * (1 + (o.def.knockMul || 0)), type: 'bullet', from: [P.x, P.y], weapon: o.def.id, acid: !!o.acid, poison: o.def.poison || 0 },
  });
  return b;
}
// per-target damage rules: tagging is non-lethal, freshly tagged germs get a mercy window, crab fronts deflect, enemy globs get shot down
function bulletPre(b, e, h, game) {
  curTarget = e; e._preWeak = !!e.weakened;
  if (e instanceof Projectile) { if (e.team === 'enemy' && e.alive) popLater.push(e); return b.pierce ? 'skip' : 'block'; }
  if (e.invuln) { clank(game, e, b); return 'block'; }
  if (e.solidBlock) { if (h.acid) return { ...h, dmg: h.dmg * b.dmgMul }; if (engine.time - (e._gunHintT ?? -9) > 1.6) { e._gunHintT = engine.time; return h; } return 'block'; } // fat/membrane/clot: one hint, then just sparks (acid rounds always land: they corrode fat)
  let dmg = h.dmg * b.dmgMul; const fr = b.dist / b.range; if (fr > 0.55) dmg *= 1 - (fr - 0.55) * 0.9;
  const crit = Math.random() < b.feel.crit + (b.def.critAdd || 0); if (crit) dmg *= CRIT; // Hollow Points (gn8)
  if (e.isBoss) dmg *= 0.8;
  if (e.team === 'enemy' && !e.isBoss && e.def?.digest && !e.o?.noWeak) {
    if (e.weakened) { mercy(game, e, b); return 'skip'; } // dizzy germs are dinner: rounds pass through them (eat or punch them instead)
    dmg = Math.min(dmg, Math.max(1, e.hp + e.maxHp * 0.2)); // a bullet can drop it to "dizzy", never straight to dead
  }
  if (e.guard && b.cls !== 'MARKSMAN' && e.stunT <= 0 && Math.sign(h.from[0] - e.x) === e.facing) { dmg *= 0.2; deflect(game, e, b); }
  return { ...h, dmg: Math.max(0.5, dmg), heavy: crit, crit };
}
function clank(game, e, b) {
  particles.burst('line', b.x, b.y, 4, { dir: Math.atan2(-b.vy, -b.vx), spread: 1.2, speed: [6, 11], life: 0.18, size: 0.35, add: true, drag: 6, color: 0xffd0e8, spin: true });
  if (engine.time - clankT > 1.2) { clankT = engine.time; game.floatText(e.x, e.y + e.r + 0.3, '*PLINK*', '#ff7ab0'); game.sfx('shield_block', { pitch: 1.6, vol: 0.35 }); }
}
function mercy(game, e, b) { // a dizzy germ is already tagged: the round passes through (keeps the engulf loop safe from trigger-happy fingers)
  if (b._mercy === e) return; b._mercy = e; if (engine.time - (e._tagFxT ?? -9) < 0.25) return; e._tagFxT = engine.time;
  particles.spawn('tag', { x: e.x + rand(-0.3, 0.3), y: e.y + e.r * 0.6, z: 1.2, vy: 1.6, life: 0.45, size: 0.4, add: true, color: 0x9ff4ff });
  if (engine.time - tinkT > 0.3) { tinkT = engine.time; game.sfx('gun_tag', { pitch: 1.5, vol: 0.3 }); }
}
function deflect(game, e, b) {
  particles.burst('line', b.x, b.y, 3, { dir: Math.atan2(-b.vy, -b.vx) + rand(-0.6, 0.6), spread: 0.8, speed: [6, 12], life: 0.16, size: 0.32, add: true, drag: 6, color: 0xff9ad0 });
  if (engine.time - (e._guardT ?? -9) > 1.2) { e._guardT = engine.time; game.floatText(e.x, e.y + e.r + 0.3, 'DEFLECTED', '#ff9ad0'); game.sfx('shield_block', { pitch: 1.3, vol: 0.4 }); }
}
function onBulletHit(game, b, h) {
  const e = h.e, kill = !e.alive, tagged = !e._preWeak && !!e.weakened, crit = !!h.crit, d = b.def, a = Math.atan2(b.vy, b.vx), col = b.color.getHex();
  b.hits++;
  if (e.team === 'enemy' && !e.invuln) game.player?.gainVessel?.(VESSEL_GUN); // gun hits trickle the vessel (punches fill it faster)
  if (b.hit.acid) particles.burst('poison', h.x, h.y, 2, { speed: [1, 3], life: 0.35, size: 0.26, color: ACID_COL });
  if (b.blast && !b.blasted) { b.blasted = true; blastAt(game, b, h.x, h.y, e); }
  // impact: back-spray sparks in the weapon colour, membrane splats, a hard pixel star
  particles.spawn('star', { x: h.x, y: h.y, z: 1.1, life: 0.12, size: 0.45 * (crit ? 1.8 : 1), size1: 0.2, add: true, color: col, rot: rand(0, TAU) });
  particles.burst('line', h.x, h.y, crit ? 6 : 3, { dir: a + Math.PI, spread: 1.1, speed: [5, 11], life: 0.16, size: 0.32, add: true, drag: 7, color: col, spin: false, rot: 0 });
  particles.burst('chip', h.x, h.y, 2, { dir: a, spread: 0.9, speed: [2, 5], life: 0.4, size: 0.22, grav: -6, drag: 2, color: e.team === 'enemy' ? 0xfff0d8 : 0xffe8a0 });
  if (crit) { particles.spawn('slash', { x: h.x, y: h.y, z: 1.3, life: 0.16, size: 0.9, size1: 1.3, add: true, color: 0xffffff }); particles.spawn('ring', { x: h.x, y: h.y, z: 1.0, life: 0.18, size: 0.3, size1: 1.4, add: true, color: col, alpha: 0.8 }); }
  if (engine.time - hitSfxT > 0.045) { hitSfxT = engine.time; game.sfx(crit ? 'gun_crit' : 'gun_hit', { pitch: rand(0.9, 1.15) * (b.cls === 'SMG' ? 1.15 : 1), vol: b.cls === 'SHOTGUN' ? 0.9 : 0.6 }); }
  if (tagged) {
    game.floatText(e.x, e.y + e.r + 0.55, 'TAGGED!', '#8ff0ff'); game.sfx('gun_tag'); hitStop(0.05);
    particles.burst('tag', e.x, e.y, 5, { speed: [2, 4], life: 0.6, size: 0.45, add: true, color: 0x9ff4ff, drag: 3 });
  }
  if (kill) { hitStop(0.06); particles.impact(h.x, h.y, a, 1.2, col); engine.shake(0.12); }
  else if (crit) hitStop(0.03);
  else if (b.cls === 'MARKSMAN') hitStop(0.035);
  bus.emit('gun:hit', { x: h.x, y: h.y, kill, crit, weak: tagged, id: d.id });
}
// Oxidizer Core (gn7): every round bursts on impact — small splash at half damage (same non-lethal tagging rules)
let blastSfxT = 0;
function blastAt(game, b, x, y, skip) {
  const R = 1.5, P = game.player, src = { team: 'player', owner: P }, popped = [], dmg0 = b.hit.dmg * b.dmgMul * 0.5;
  const res = game.attack(src, { x, y, r: R }, { id: Symbol('ox'), dmg: dmg0, radial: true, knock: 5, stun: 0.2, type: 'bullet', blast: true, acid: b.hit.acid, from: [x, y], weapon: b.def.id }, false, {
    pre: (e, h) => {
      if (e === skip) return 'skip';
      if (e instanceof Projectile) { if (e.team === 'enemy') popped.push(e); return 'skip'; }
      if (e.invuln) return 'skip';
      if (e.solidBlock) return h.acid ? h : 'skip';
      e._preWeak = !!e.weakened; let dmg = h.dmg * (1 - clamp((Math.hypot(e.x - x, e.y - y) - e.r) / R) * 0.5); if (e.isBoss) dmg *= 0.8;
      if (e.team === 'enemy' && !e.isBoss && e.def?.digest && !e.o?.noWeak) { if (e.weakened) return 'skip'; dmg = Math.min(dmg, Math.max(1, e.hp + e.maxHp * 0.2)); }
      return { ...h, dmg: Math.max(0.5, dmg) };
    },
  });
  for (const e of popped) if (e.alive) e.pop?.();
  for (const h of res) { const tagged = !h.e._preWeak && h.e.weakened; if (tagged) game.floatText(h.e.x, h.e.y + h.e.r + 0.55, 'TAGGED!', '#8ff0ff'); bus.emit('gun:hit', { x: h.x, y: h.y, kill: !h.e.alive, crit: false, weak: tagged, id: b.def.id, blast: true }); }
  const col = b.hit.acid ? ACID_COL : 0xd8ffb0;
  particles.spawn('boom', { x, y, z: 1.1, life: 0.26, size: R * 0.7, size1: R * 1.25, add: true, color: col });
  particles.burst('line', x, y, 6, { speed: [6, 11], life: 0.16, size: 0.34, add: true, drag: 6, color: col });
  particles.burst('bubble', x, y, 5, { speed: [2, 5], life: 0.5, size: 0.24, drag: 3.5, color: 0xf2fff0 });
  if (engine.time - blastSfxT > 0.08) { blastSfxT = engine.time; game.sfx('gun_boom', { pitch: rand(1.5, 1.8), vol: 0.32 }); }
  flashLight(x, y, 1.2, col, 10, R * 3, 24);
}
function wallImpact(game, b, x, y) {
  const a = Math.atan2(b.vy, b.vx), F = game.room?.field; let nx = -Math.cos(a), ny = -Math.sin(a);
  if (F) { const g = [0, 0]; F.grad(x, y, g); nx = -g[0]; ny = -g[1]; }
  const ra = Math.atan2(ny, nx), col = b.def.color;
  particles.burst('line', x, y, b.cls === 'SHOTGUN' ? 2 : 4, { dir: ra, spread: 1.0, speed: [4, 9], life: 0.15, size: 0.3, add: true, drag: 7, color: b.color.getHex() });
  particles.spawn('puff', { x: x + nx * 0.1, y: y + ny * 0.1, z: 0.4, vx: nx * 1.2, vy: ny * 1.2 + 0.3, life: 0.45, size: 0.3, size1: 0.75, color: 0xffd8d8, alpha: 0.7, drag: 3 });
  particles.spawn('hole', { x, y, z: 0.15, life: 1.4, size: 0.32, color: 0x3a0610, alpha: 0.85, drag: 0 });
  particles.burst('chip', x, y, 2, { dir: ra, spread: 0.8, speed: [2, 5], life: 0.5, size: 0.22, grav: -7, drag: 2, color: 0xd86070 });
  if (engine.time - ricT > 0.09) { ricT = engine.time; game.sfx('gun_ric', { pitch: rand(0.85, 1.25), vol: 0.45 }); }
}
function endBullet(b, x, y) { b.x = x; b.y = y; b.dying = 0.07; }
function updateBullets(game, dt) {
  const F = game.room?.field, src = { team: 'player', owner: game.player };
  game.numSink = numSink;
  for (const b of B) {
    if (!b.on) continue; b.age += dt;
    if (b.dying) { b.dying -= dt; if (b.dying <= 0) b.on = false; continue; }
    const step = b.sp * dt; let k = 1, end = null;
    if (b.dist + step >= b.range) { k = Math.max(0, (b.range - b.dist) / step); end = 'range'; }
    let ex = b.x + b.vx * dt * k, ey = b.y + b.vy * dt * k;
    if (F) { const t = F.ray(b.x, b.y, ex, ey, 0.03); if (t >= 0) { ex = b.x + (ex - b.x) * t; ey = b.y + (ey - b.y) * t; end = 'wall'; } }
    const res = game.attack(src, { x0: b.x, y0: b.y, x1: ex, y1: ey, r: b.r }, b.hit, true, { first: b.pierce ? 12 : 1, pre: (e, h) => bulletPre(b, e, h, game) });
    curTarget = null;
    for (const h of res) { onBulletHit(game, b, h); if (b.pierce) b.hit = { ...b.hit, dmg: b.hit.dmg * 0.85 }; }
    if (res.blocked) { if (b.blast && !b.blasted) { b.blasted = true; blastAt(game, b, res.blocked.x, res.blocked.y, null); } endBullet(b, res.blocked.x, res.blocked.y); continue; }
    if (res.length && !b.pierce) { endBullet(b, res[0].x, res[0].y); continue; }
    b.dist += Math.hypot(ex - b.x, ey - b.y); b.x = ex; b.y = ey;
    if (end === 'wall') { wallImpact(game, b, ex, ey); if (b.blast && !b.blasted) { b.blasted = true; blastAt(game, b, ex, ey, null); } endBullet(b, ex, ey); }
    else if (end === 'range') { particles.spawn('pop', { x: ex, y: ey, z: 0.4, life: 0.16, size: 0.35, add: true, color: b.def.color, alpha: 0.7 }); endBullet(b, ex, ey); }
  }
  game.numSink = null;
  while (popLater.length) { const e = popLater.pop(); if (e.alive) { e.pop?.(); } }
}

// ======================================================================================
// Grenades (H2O2 launcher): arcing, fizzing, impact-fused, splash damage that melts fat & biofilm
// ======================================================================================
function spawnGrenade(game, P, x, y, a, def, dmgMul) {
  const g = GR.find((o) => !o.on) || GR[0];
  Object.assign(g, { on: true, x, y, vx: Math.cos(a) * def.speed + P.vx * 0.3, vy: Math.sin(a) * def.speed + P.vy * 0.3 + 2.2, t: 0, def, dmgMul, spin: rand(-14, -9) * Math.sign(Math.cos(a) || 1) });
  g.mesh.visible = true; g.mesh.position.set(x, y, 0.3);
}
function updateGrenades(game, dt) {
  const F = game.room?.field;
  for (const g of GR) {
    if (!g.on) continue; g.t += dt;
    g.vy -= 12 * dt; const k = Math.exp(-0.55 * dt); g.vx *= k; g.vy *= k;
    let nx = g.x + g.vx * dt, ny = g.y + g.vy * dt, boom = g.t > 1.9;
    if (F) { const t = F.ray(g.x, g.y, nx, ny, 0.12); if (t >= 0) { nx = g.x + (nx - g.x) * t; ny = g.y + (ny - g.y) * t; boom = true; } }
    for (const e of game.entities) {
      if (boom) break; if (!e.alive || e.grabbed || e.team === 'player' || e.team === 'pickup' || e.team === 'npc') continue;
      let cx = e.x, cy = e.y, rr = e.r; if (e.blocks) [cx, cy, rr] = e.blocks({ x: nx, y: ny });
      if (Math.hypot(cx - nx, cy - ny) < rr + 0.16) boom = true;
    }
    g.x = nx; g.y = ny; g.mesh.position.set(nx, ny, 0.3); g.mesh.rotation.z += g.spin * dt; g.mesh.rotation.x += dt * 4;
    if (Math.random() < dt * 40) particles.spawn('bubble', { x: nx + rand(-0.08, 0.08), y: ny + rand(-0.08, 0.08), z: 0.3, vx: -g.vx * 0.08 + rand(-0.6, 0.6), vy: -g.vy * 0.08 + rand(0.2, 1), life: 0.5, size: 0.2, size1: 0.08, color: 0xe8ffe0 });
    if (Math.random() < dt * 22) particles.spawn('sparkle', { x: nx, y: ny, z: 0.5, life: 0.25, size: 0.3, add: true, color: 0x9dff5a });
    if (boom) explode(game, g);
  }
}
function explode(game, g) {
  g.on = false; g.mesh.visible = false; const { x, y, def } = g, R = def.splash || 2.5, P = game.player;
  const src = { team: 'player', owner: P }, popped = [];
  const res = game.attack(src, { x, y, r: R }, { id: Symbol('blast'), dmg: def.dmg, radial: true, knock: 13, stun: 0.6, type: 'bullet', blast: true, heavy: true, from: [x, y], weapon: def.id }, false, {
    pre: (e, h) => {
      e._preWeak = !!e.weakened;
      if (e instanceof Projectile) { if (e.team === 'enemy') popped.push(e); return 'skip'; }
      if (e.invuln) return 'skip';
      if (e.kind === 'fat') return { ...h, type: 'poison', dmg: h.dmg * 1.4 * g.dmgMul }; // peroxide melts fat deposits
      if (e.solidBlock) return 'skip';
      const dd = Math.max(0, Math.hypot(e.x - x, e.y - y) - e.r); let dmg = h.dmg * g.dmgMul * (1 - clamp(dd / R) * 0.5);
      if (e.type === 'biofilm') dmg *= 1.8; // ...and dissolves biofilm
      if (e.isBoss) dmg *= 0.8;
      if (e.team === 'enemy' && !e.isBoss && e.def?.digest && !e.o?.noWeak) {
        if (e.weakened) return 'skip';
        dmg = Math.min(dmg, Math.max(1, e.hp + e.maxHp * 0.2));
      }
      return { ...h, dmg, poison: e.type === 'biofilm' ? 3 : h.poison };
    },
  });
  for (const e of popped) if (e.alive) e.pop?.();
  let kills = 0; for (const h of res) { const tagged = !h.e._preWeak && h.e.weakened; if (!h.e.alive) kills++; if (tagged) game.floatText(h.e.x, h.e.y + h.e.r + 0.55, 'TAGGED!', '#8ff0ff'); bus.emit('gun:hit', { x: h.x, y: h.y, kill: !h.e.alive, crit: false, weak: tagged, id: def.id }); }
  // fizzing peroxide blast: pixel fireball, foam bubbles, green sparks, ring, flash
  particles.spawn('boom', { x, y, z: 1.2, life: 0.38, size: R * 1.1, size1: R * 1.8, add: true, color: 0xd8ffb0 });
  particles.spawn('boom', { x, y, z: 1.0, life: 0.42, size: R * 0.8, size1: R * 1.45, color: 0xb4f08a, alpha: 0.85, rot: 0.6 });
  particles.burst('bubble', x, y, 22, { speed: [3, 9], life: 0.8, size: 0.32, drag: 3.5, color: 0xf2fff0 });
  particles.burst('line', x, y, 14, { speed: [8, 16], life: 0.22, size: 0.45, add: true, drag: 6, color: 0xb8ff7a });
  particles.burst('puff', x, y, 10, { speed: [1.5, 4], life: 0.9, size: 0.6, size1: 1.4, color: 0xd8f0c8, alpha: 0.6, drag: 2.5 });
  shockwave(game.scene, x, y, 0.4, R * 1.2, 0.35, 0xc8ff90); flashLight(x, y, 1.6, 0x9dff5a, 40, R * 4, 12);
  game.blastRBC?.(x, y, R * 1.4, 70); engine.shake(0.38); hitStop(kills ? 0.08 : 0.05); game.sfx('gun_boom');
  if (P && !P.dead) { const dx = P.x - x, dy = P.y - y, d = Math.hypot(dx, dy) || 1; if (d < R * 1.2) { P.vx += (dx / d) * 6 * (1 - d / (R * 1.2)); P.vy += (dy / d) * 6 * (1 - d / (R * 1.2)); } }
}

// ======================================================================================
// Casings & dropped mags (3D boxes with SDF bounces)
// ======================================================================================
const CASE = { brass: { s: [0.05, 0.11, 0.05], c: 0xe0b44a }, shell: { s: [0.075, 0.16, 0.075], c: 0xd8382a }, mag: { s: [0.1, 0.24, 0.07], c: 0x2e3038 } };
function spawnCasing(kind, x, y, ax, ay, o = {}) {
  let c = C.find((q) => !q.on); if (!c) { c = C[0]; for (const q of C) if (q.t > c.t) c = q; }
  const side = ax >= 0 ? -1 : 1, up = o.drop ? 0 : rand(3.5, 6);
  Object.assign(c, { on: true, kind, t: 0, life: o.drop ? 2.2 : rand(1.3, 1.8), x, y, z: o.drop ? 0.25 : 0.45, vx: o.drop ? rand(-0.6, 0.6) : -ax * rand(0.5, 1.5) + side * rand(0.4, 1.6), vy: o.drop ? -1.5 : up - ay * 0.8, vz: rand(0.2, 1), rx: rand(0, TAU), ry: rand(0, TAU), rz: rand(0, TAU), vr: o.drop ? rand(-4, 4) : rand(-26, 26), bounces: 0 });
}
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _col = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
function updateCasings(game, dt) {
  const F = game.room?.field, g2 = [0, 0]; let n = 0; const M = fx.casings;
  for (const c of C) {
    if (!c.on) continue; c.t += dt; if (c.t >= c.life) { c.on = false; continue; }
    c.vy -= (c.kind === 'mag' ? 9 : 7) * dt; const k = Math.exp(-1.1 * dt); c.vx *= k; c.vy *= k; c.vz *= k;
    c.x += c.vx * dt; c.y += c.vy * dt; c.z = clamp(c.z + c.vz * dt, 0.05, 0.9); c.rx += c.vr * dt; c.rz += c.vr * 0.7 * dt;
    if (F) { const sd = F.sample(c.x, c.y); if (sd > -0.05) { F.grad(c.x, c.y, g2); c.x -= g2[0] * (sd + 0.05); c.y -= g2[1] * (sd + 0.05); const vn = c.vx * g2[0] + c.vy * g2[1]; if (vn > 0) { c.vx -= vn * g2[0] * 1.45; c.vy -= vn * g2[1] * 1.45; c.vx *= 0.7; c.vr *= 0.6; if (c.bounces++ < 2 && vn > 1.2) game.sfx(c.kind === 'mag' ? 'gun_magin' : 'gun_shell', { pitch: rand(0.85, 1.2) * (c.kind === 'shell' ? 0.7 : c.kind === 'mag' ? 0.6 : 1), vol: c.kind === 'mag' ? 0.25 : 0.35 / (c.bounces) }); } } }
    const D = CASE[c.kind], fade = clamp((c.life - c.t) / 0.3);
    _p.set(c.x, c.y, c.z); _q.setFromEuler(_e.set(c.rx, c.ry, c.rz)); _s.set(D.s[0] * fade, D.s[1] * fade, D.s[2] * fade);
    M.setMatrixAt(n, _m4.compose(_p, _q, _s)); M.setColorAt(n, _col.set(D.c)); n++;
  }
  M.count = n; M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true;
}

// ======================================================================================
// Rendering: tracers (additive pixel streaks), white-hot cores, spinning low-poly round heads, beam trails
// ======================================================================================
function setZ(M, i, x, y, z, ang, len, w) { const c = Math.cos(ang), s = Math.sin(ang); _m4.set(c * len, -s * w, 0, x, s * len, c * w, 0, y, 0, 0, 1, z, 0, 0, 0, 1); M.setMatrixAt(i, _m4); }
function renderBullets(dt) {
  const T = fx.tracer, Co = fx.core, H = fx.heads; let nt = 0; const hn = { y: 0, oct: 0, cube: 0, tet: 0, dia: 0 };
  for (const b of B) {
    if (!b.on || !b.len) continue; const a = Math.atan2(b.vy, b.vx), fade = b.dying ? clamp(b.dying / 0.07) : 1;
    const len = Math.min(b.len, b.dist + 0.05) * fade; if (len < 0.01) continue;
    _col.copy(b.color).multiplyScalar(1.6 * b.bright * (0.6 + 0.4 * fade));
    setZ(T, nt, b.x, b.y, 0.32, a, len, b.w); T.setColorAt(nt, _col);
    setZ(Co, nt, b.x, b.y, 0.33, a, len * 0.45, b.w * 0.42); Co.setColorAt(nt, _col.setRGB(1.6, 1.6, 1.6).multiplyScalar(fade)); nt++;
    if (b.head && !b.dying) { const M = H[b.head], i = hn[b.head]++; b.spin += dt * 22; _p.set(b.x, b.y, 0.34); _q.setFromEuler(_e.set(b.spin, 0, a, 'ZYX')); _s.setScalar(b.head === 'y' ? 0.62 : 1); M.setMatrixAt(i, _m4.compose(_p, _q, _s)); M.setColorAt(i, _col.copy(b.color).lerp(WHITE, 0.45).multiplyScalar(1.5)); }
  }
  for (let i = TR.length - 1; i >= 0; i--) { // lingering marksman beams
    const t = TR[i]; t.t += dt; const u = t.t / t.life; if (u >= 1) { TR.splice(i, 1); continue; }
    const k = 1 - u; _col.copy(t.color).multiplyScalar(1.3 * k * k);
    setZ(T, nt, t.x1, t.y1, 0.3, t.a, t.len, t.w * (1 + u * 1.5)); T.setColorAt(nt, _col); setZ(Co, nt, t.x1, t.y1, 0.31, t.a, t.len, t.w * 0.3 * k); Co.setColorAt(nt, _col.setRGB(k, k, k)); nt++;
  }
  T.count = Co.count = nt; for (const M of [T, Co]) { M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true; }
  for (const k in H) { const M = H[k]; M.count = hn[k]; M.instanceMatrix.needsUpdate = true; if (M.instanceColor) M.instanceColor.needsUpdate = true; }
}
export function updateGunFx(game, dt) {
  if (!fx) return;
  updateBullets(game, dt); updateGrenades(game, dt); updateCasings(game, dt); renderBullets(dt); flushNumbers(game, dt);
}

// ======================================================================================
// Ammo crates are retired (reserve is infinite). The class stays exported so stale importers keep loading; it just fizzles.
// ======================================================================================
export class AmmoCrate extends Entity {
  constructor(game, x, y) { super(game, x, y, 0.2); this.team = 'pickup'; this.solid = false; game.scene.add(this.obj); }
  update() { this.game.removeEntity(this); }
}
export function refillReserve() { return 0; }

// ======================================================================================
// The gun itself — player.gun: { id, def, mag, magMax, reserve: Infinity, reloading, reloadP, bloom }
// ======================================================================================
export class Gun {
  constructor(player) {
    this.p = player; this.game = player.game; initGunFx(this.game.scene);
    this.id = 'ab_rifle'; this.ids = ['ab_rifle']; this.slot = 0; this.feel = FEEL.RIFLE; this.shown = undefined; this.def = null;
    this.reloading = false; this.reloadP = 0; this.reloadT = 0; this.reloadDur = 0; this.lastShot = -9; this.switchP = 1;
    this.cd = 0; this.trig = false; this.dryLatch = false; this.emptyT = 0; this.shots = 0; this.lowWarnT = 0;
    this.refreshDef(true); this.bloom = this.def.spread;
    this.unsub = [bus.on('node', () => this.refreshDef()), bus.on('stats', () => this.refreshDef()), bus.on('loadout:close', () => { this.trig = false; this.blockTrig = true; })];
    this.applyModel();
  }
  // live magazine persists in S.ammo.ab_rifle (saved with the game)
  get ammoState() { S.ammo ||= {}; return (S.ammo.ab_rifle ||= { mag: this.def?.mag ?? WEAPONS.ab_rifle.mag, reserve: 0 }); }
  get mag() { return this.ammoState.mag; }
  set mag(v) { this.ammoState.mag = clamp(Math.round(v), 0, this.magMax); }
  get magMax() { return this.def?.mag ?? WEAPONS.ab_rifle.mag; }
  get reserve() { return Infinity; }
  set reserve(v) {}
  get ammo() { return { ab_rifle: { mag: this.mag, reserve: Infinity } }; } // legacy HUD readers: P.gun.ammo[id]
  get armed() { return !!this.shown; }
  get baseBloom() { const P = this.p, sp = Math.hypot(P.vx, P.vy); return this.def.spread * (1 + clamp(sp / 10) * 0.6) * (P.bulkT > 0 ? 1.25 : 1); }
  // effective stats = AB-47 base + PARTS.gun node fx (state.stats(): gunDmg / gunMag / gunRate / gunReload / gunSplit / gunPierce / gunBlast)
  refreshDef(init) {
    const st = stats(), b = WEAPONS.ab_rifle, prev = this.def?.mag;
    this.def = { ...b, dmg: b.dmg * (1 + st.gunDmg), mag: Math.round(b.mag + st.gunMag), rpm: b.rpm * (1 + st.gunRate), reload: b.reload * (1 - st.gunReload), pierce: st.gunPierce, split: st.gunSplit, blast: st.gunBlast, reserveMax: Infinity,
      spread: b.spread * (1 - st.gunSteady), steady: st.gunSteady, critAdd: st.gunCrit, knockMul: st.gunKnock, lastMul: st.gunLast, poison: st.gunPoison }; // gn8 crit · gn9 steady · gn10 heavy · gn11 final rounds · gr5 toxic rounds
    const a = this.ammoState;
    if (!init && prev && this.def.mag > prev) a.mag += this.def.mag - prev; // a bigger magazine arrives loaded
    a.mag = clamp(Math.round(a.mag ?? this.def.mag), 0, this.def.mag);
  }
  refill() { this.cancelReload(); this.mag = this.magMax; bus.emit('ammo', { source: 'refill' }); }
  applyModel() { const want = gunArmed() ? this.id : null; if (want !== this.shown) { this.shown = want; this.p.model.setGun?.(want); } }
  syncLoadout() { this.refreshDef(); } // legacy no-op (one gun)
  swap() { return false; } // no swapping any more
  cancelReload() { if (!this.reloading) return; this.reloading = false; this.reloadP = 0; this.p?.model?.gunReload?.(-1); }
  startReload(manual) {
    const d = this.def, P = this.p, g = this.game; if (!d || this.reloading || !this.armed) return false;
    if (this.mag >= this.magMax) { if (manual && engine.time - this.lowWarnT > 0.8) { this.lowWarnT = engine.time; g.floatText(P.x, P.y + P.R + 0.9, 'MAG FULL', '#c8d0d8'); } return false; }
    this.reloading = true; this.reloadT = 0; this.cue = 0; this.wasEmpty = this.mag === 0;
    this.reloadDur = d.reload * (this.wasEmpty ? 1.12 : 1);
    bus.emit('gun:reload', { id: this.id, dur: this.reloadDur });
    return true;
  }
  finishReload() {
    this.mag = this.magMax; this.reloading = false; this.reloadP = 1; this.p.model.gunReload?.(-1); this.p.model.gunKick?.(0.15);
    bus.emit('gun:reloaded', { id: this.id }); bus.emit('ammo', { source: 'reload' });
  }
  updateReload(dt) {
    const g = this.game, P = this.p; this.reloadT += dt;
    const u = clamp(this.reloadT / this.reloadDur); this.reloadP = u;
    if (this.cue === 0 && u > 0.08) { this.cue = 1; g.sfx('gun_magout', { pitch: rand(0.95, 1.05) }); const mz = this.muzzle(_v); spawnCasing('mag', P.x + (mz.x - P.x) * 0.35, P.y + (mz.y - P.y) * 0.35 - 0.1, P.aim[0], P.aim[1], { drop: true }); }
    if (this.cue === 1 && u > 0.6) { this.cue = 2; g.sfx('gun_magin', { pitch: rand(0.95, 1.05) }); P.model.gunKick?.(0.12); }
    if (this.cue === 2 && this.wasEmpty && u > 0.84) { this.cue = 3; g.sfx('gun_bolt'); P.model.gunKick?.(0.2); }
    if (u >= 1) { this.finishReload(); return; }
    P.model.gunReload?.(this.reloadP);
  }
  // world muzzle position: model hook (soldier-look) if present, else body edge along aim
  muzzle(out) {
    const P = this.p, m = P.model;
    if (m.muzzleWorld) { const r = m.muzzleWorld(out); const v = r?.isVector3 ? r : out; if (Number.isFinite(v.x) && Number.isFinite(v.y) && Math.hypot(v.x - P.x, v.y - P.y) < P.R * 6 + 1) return v; }
    return out.set(P.x + P.aim[0] * P.R * 1.5, P.y + P.aim[1] * P.R * 1.5 - P.R * 0.08, 0.3);
  }
  dry() { const P = this.p; this.game.sfx('gun_dry'); bus.emit('gun:dry', { id: this.id }); P.model.gunKick?.(0.05); this.startReload(false); }
  // o: { ctrl, canFire, press, held, reload, pauseReload }
  update(dt, o) {
    const d = this.def, P = this.p; if (!d) return;
    this.applyModel();
    this.cd -= dt;
    this.bloom += (this.baseBloom - this.bloom) * Math.min(1, dt * this.feel.bloomRec);
    if (o.ctrl && this.armed && o.reload) this.startReload(true);
    if (o.press && !this.blockTrig) this.trig = true; if (!o.held) { this.trig = false; this.blockTrig = false; this.dryLatch = false; }
    const can = o.canFire && this.armed, want = this.trig && can;
    if (this.reloading) { if (!o.pauseReload) this.updateReload(dt); }
    else if (this.mag <= 0) {
      if (want && !this.dryLatch) { this.dryLatch = true; this.dry(); }
      else if (this.emptyT > 0 && (this.emptyT -= dt) <= 0 && o.ctrl) this.startReload(false); // quick auto-reload once the mag runs dry
    } else if (want) { let n = 0; while (this.cd <= 0 && this.mag > 0 && n++ < 3) { this.fire(); this.cd += 60 / d.rpm; } }
    if (!want) this.cd = Math.max(this.cd, 0);
    if (!this.reloading) P.model.gunReload?.(-1);
  }
  fire() {
    const d = this.def, F = this.feel, P = this.p, g = this.game, m = P.model;
    this.mag = this.mag - 1; this.lastShot = engine.time; this.shots++;
    const mz = this.muzzle(_v); let mx = mz.x, my = mz.y;
    const blockT = g.room?.field.ray(P.x, P.y, mx, my, 0.03) ?? -1; if (blockT >= 0) { mx = P.x + (mx - P.x) * blockT * 0.9; my = P.y + (my - P.y) * blockT * 0.9; }
    // aim from the muzzle at the cursor (parallax-correct) unless the cursor is too close
    let a0 = Math.atan2(P.aim[1], P.aim[0]); const cx = P.aimW[0] - mx, cy = P.aimW[1] - my; if (Math.hypot(cx, cy) > 2 && cx * P.aim[0] + cy * P.aim[1] > 0) a0 = Math.atan2(cy, cx);
    const last = d.lastMul && this.mag < 3, ax = Math.cos(a0), ay = Math.sin(a0), dmgMul = (1 + (S.level - 1) * 0.04) * (P.bulkT > 0 ? 1.5 : 1) * (d.split ? 0.6 : 1) * (P.rageMul?.() ?? 1) * (last ? 1 + d.lastMul : 1);
    const acid = hasSkill('acid'), tr = F.tracer, bright = this.shots % 3 === 0 ? 1.6 : 1, offs = d.split ? SPLIT : [0];
    for (const off of offs) {
      const a = a0 + off + (Math.random() + Math.random() - 1) * this.bloom, side = off !== 0;
      const b = spawnBullet(g, P, { x: mx, y: my, a, speed: d.speed * (side ? 0.95 : 1), range: d.range * (side ? 0.85 : 1), def: d, feel: F, len: tr[1] * (side ? 0.75 : 1), w: tr[0], head: F.head, bright: (side ? 1 : bright) * (last ? 1.8 : 1), dmgMul, r: 0.08, pierce: d.pierce, blast: d.blast, acid, color: acid ? ACID_COL : undefined });
      if (d.pierce) b.r = 0.09;
    }
    this.bloom = Math.min(this.baseBloom + F.bloomMax * (1 - (d.steady || 0)), this.bloom + F.bloomAdd * (1 - (d.steady || 0)));
    // recoil: shove the body, kick the gun & camera
    const kick = d.kick * (d.split ? 1.35 : 1), push = F.push * (P.bulkT > 0 ? 0.4 : 1) * (d.split ? 1.3 : 1); P.vx -= ax * push; P.vy -= ay * push;
    m.gunKick?.(kick); if (kick >= 1) m.squash?.(-0.08 * kick, a0);
    engine.shake(F.shake * (d.split ? 1.3 : 1)); const R = engine.rig; R.lookX -= ax * kick * 0.22; R.lookY -= ay * kick * 0.22;
    // muzzle: pixel flash tongue + front star + light + smoke
    const col = acid ? ACID_COL : d.color, fs = F.flash * (0.85 + Math.random() * 0.3) * (d.split ? 1.2 : 1);
    particles.spawn('muzzle', { x: mx + ax * 0.12, y: my + ay * 0.12, z: 0.5, life: 0.07, size: 0.95 * fs, size1: 0.7 * fs, add: true, color: 0xfff2c8, rot: a0 });
    particles.spawn('muzzle', { x: mx + ax * 0.1, y: my + ay * 0.1, z: 0.48, life: 0.09, size: 1.25 * fs, size1: 0.9 * fs, add: true, color: col, rot: a0, alpha: 0.8 });
    particles.spawn('star', { x: mx, y: my, z: 0.55, life: 0.06, size: 0.55 * fs, size1: 0.25, add: true, color: 0xffffff, rot: rand(0, TAU) });
    particles.spawn('puff', { x: mx + ax * 0.2, y: my + ay * 0.2, z: 0.45, vx: ax * 1.5 + P.vx * 0.3, vy: ay * 1.5 + 0.4, life: 0.5, size: 0.22 * fs, size1: 0.6 * fs, color: 0xf0e8e8, alpha: 0.45, drag: 3 });
    if (d.split) particles.burst('line', mx, my, 4, { dir: a0, spread: 0.45, speed: [8, 14], life: 0.1, size: 0.35, add: true, drag: 9, color: col });
    flashLight(mx, my, 0.9, col, F.light * (0.8 + Math.random() * 0.4), 5 + kick * 2, 32);
    spawnCasing('brass', P.x + (mx - P.x) * 0.45, P.y + (my - P.y) * 0.45, ax, ay);
    const low = this.mag <= Math.ceil(this.magMax * 0.2);
    g.sfx(F.sfx, { pitch: rand(0.97, 1.03) * (low ? 1.06 : 1) * (d.split ? 0.92 : 1) });
    if (low && this.mag > 0 && engine.time - this.lowWarnT > 2.5) { this.lowWarnT = engine.time; g.sfx('gun_dry', { pitch: 1.6, vol: 0.4, delay: 0.05 }); }
    if (this.mag === 0) this.emptyT = 0.32;
    bus.emit('gun:fire', { id: this.id, mag: this.mag, reserve: Infinity });
  }
  digestRefill() { return 0; } // legacy: eating no longer makes ammo (reserve is infinite)
  dispose() { this.unsub.forEach((f) => f()); }
}
