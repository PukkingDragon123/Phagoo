// Character model: translucent white-blood-cell body + pixel face + FLOATING tactical-glove hands (Rayman style, no arms)
// + cartoon soldier kit (helmet / vest / extras, pixel camo) + gun rig (aim, recoil, reload, swap, muzzle) + accessories + cloth cape.
// Public API (used by player / NPC / UI code): update(dt, st), face, faceMesh, squash, spinA, bodyScale, bulk, flash, u, root, R,
// arms (= hands, legacy controller shape: .u.uR0/.u.uR1, .hand, .hold, .handScale, .grow, .setVisible), hands [L, R],
// addHat, addCape, addLollipop, addPuffs, acc, mat, stomach, nucleus, dispose,
// setGun(id|null), aim(ax, ay), gunKick(k), gunReload(p | -1), muzzleWorld(out), applyLook(look), partAnchors{...}.
// st.arms[i] controllers: { x, y, z, thin, stiff, damp, snap, pose: 'fist'|'open' } in root-local units (hand centre).
import * as THREE from 'three';
import { cellMaterial, upgradeMaterial, toonMat } from '../gfx/materials.js';
import { canvasTex, grainTex } from '../gfx/textures.js';
import { Face, faceDecal } from '../gfx/face.js';
import { makeFur } from '../gfx/fur.js';
import { neutroGeo, paintedMembrane, makeNucleus, Granules } from '../gfx/neutrophil.js';
import { part, partInPlace, firstMesh } from '../gfx/assets.js';
import { damp, clamp, lerp, noise2, dampAngle, ease } from '../core/math.js';
import { engine } from '../core/engine.js';
import { Kit, cbox, tubeX } from '../gfx/kit.js';
import { buildGun, restyleGun } from '../gfx/guns.js';
import { helmetGear, vestGear, extrasGear, animateGear, matSet } from '../gfx/gear.js';
import { DEFAULT_LOOK, gearOpt, WEAPONS } from '../game/arsenal.js';
import { S } from '../game/state.js';

let _plushGeo = null; const plushGeo = () => _plushGeo || (_plushGeo = new THREE.SphereGeometry(1, 10, 7));
const _q = new THREE.Quaternion(), _w = new THREE.Vector3(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _mi = new THREE.Matrix4(), _mr = new THREE.Matrix4();
const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _s = new THREE.Matrix4(), _ri = new THREE.Matrix4();
const HS = 0.26;
const PI = Math.PI; // glove mesh scale (hand units -> world at R = 0.55)

// ---- chunky low-poly tactical gloves: +X = knuckles, +Y = thumb, +Z = back of hand (faces the camera) ----
// group 0 = glove fabric (look.gloves colour), group 1 = hardware (knuckle armour, cuff strap; contrast colour)
let _gl = null;
function gloveGeos() {
  if (_gl) return _gl;
  const G = { userData: { uvs: 2.4 } }, H = { userData: { uvs: 2.4 } };
  const base = (k) => {
    k.add(G, cbox(0.2, 0.58, 0.5, 0.07), [-0.36, -0.02, 0]); // wrist
    k.add(G, tubeX(8, 0.47, 0.34, 0.37), [-0.6, -0.02, 0], [PI / 8, 0, 0]); // flared cuff
    k.add(H, tubeX(8, 0.49, 0.07, 0.49), [-0.79, -0.02, 0], [PI / 8, 0, 0]); // cuff rim
    k.add(H, tubeX(8, 0.405, 0.1, 0.395), [-0.48, -0.02, 0], [PI / 8, 0, 0]); // velcro strap
    k.add(H, cbox(0.1, 0.16, 0.06, 0.02), [-0.5, 0.2, 0.39]); // strap tab
  };
  const fist = new Kit(); base(fist);
  fist.add(G, cbox(0.62, 0.74, 0.6, 0.19), [0.0, -0.02, 0]);
  [0.25, 0.07, -0.11, -0.28].forEach((y, i) => fist.add(G, cbox(0.3, i === 3 ? 0.16 : 0.18, 0.54 - (i === 3 ? 0.06 : 0), 0.075), [0.33 - (i === 3 ? 0.03 : 0), y, -0.01]));
  fist.add(H, cbox(0.17, 0.68, 0.1, 0.04), [0.27, -0.01, 0.3]); for (const y of [0.18, -0.02, -0.22]) fist.add(H, cbox(0.07, 0.09, 0.06, 0.02), [0.29, y, 0.37]);
  fist.add(H, cbox(0.3, 0.4, 0.08, 0.04), [-0.07, 0.0, 0.3]);
  fist.add(G, cbox(0.42, 0.21, 0.27, 0.085), [0.16, 0.39, 0.12], [0, 0, -0.22]); fist.add(H, cbox(0.1, 0.12, 0.2, 0.03), [0.34, 0.34, 0.12], [0, 0, -0.22]);
  const open = new Kit(); base(open);
  open.add(G, cbox(0.56, 0.74, 0.34, 0.14), [0.0, -0.02, 0]); open.add(H, cbox(0.3, 0.4, 0.07, 0.03), [-0.04, 0, 0.19]);
  [0.27, 0.08, -0.11, -0.29].forEach((y, i) => open.add(G, cbox(i === 3 ? 0.4 : 0.5, 0.16, 0.22, 0.07), [0.46 - (i === 3 ? 0.05 : 0), y * 1.08, 0], [0, 0, y * 0.5]));
  open.add(H, cbox(0.13, 0.7, 0.1, 0.035), [0.24, -0.01, 0.17]);
  open.add(G, cbox(0.38, 0.18, 0.24, 0.07), [0.02, 0.52, 0.06], [0, 0, 0.85]);
  const geo = (k) => { const g = k.mesh().geometry; g.translate(-0.02, 0, 0); return g; };
  return (_gl = { fist: geo(fist), open: geo(open) });
}

// Floating Rayman-style hand. Keeps the old StretchArm surface (u.uR0/uR1/uThin/uFlash, hand, hold, handScale, grow, setVisible).
export class FloatingHand {
  constructor(model, side) {
    this.model = model; this.side = side; this.grow = 1; this.handScale = 1; this.vis = true;
    this.u = { uP0: { value: new THREE.Vector3() }, uP1: { value: new THREE.Vector3() }, uP2: { value: new THREE.Vector3() }, uR0: { value: 0.2 }, uR1: { value: 0.15 }, uThin: { value: 0 }, uFlash: { value: 0 } };
    this.handPivot = new THREE.Group(); this.hand = new THREE.Group(); this.handPivot.add(this.hand); this.mesh = this.handPivot;
    const G = gloveGeos(); this.fist = new THREE.Mesh(G.fist, model.gloveMats); this.open = new THREE.Mesh(G.open, model.gloveMats);
    for (const m of [this.fist, this.open]) { m.scale.setScalar(HS); m.castShadow = true; m.renderOrder = 5; this.hand.add(m); }
    this.open.visible = false; this.poseName = 'fist';
    this.hold = new THREE.Group(); this.hold.position.set(0.12, 0.05, 0.07); this.handPivot.add(this.hold);
    model.root.add(this.handPivot);
  }
  set(p0, p1, p2) { this.handPivot.position.copy(p2); } // legacy
  setVisible(v) { this.vis = v; this.handPivot.visible = v; }
  pose(p) { if (p === this.poseName) return; this.poseName = p; this.fist.visible = p !== 'open'; this.open.visible = p === 'open'; }
}
export const StretchArm = FloatingHand;

// Verlet cloth cape (world-space sim)
export class Cape {
  constructor(scene, { w = 7, h = 9, width = 1.4, length = 1.9, color = 0xc81e32 } = {}) {
    this.w = w; this.h = h; this.dx = width / (w - 1); this.dy = length / (h - 1);
    this.p = []; this.o = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { this.p.push(new THREE.Vector3()); this.o.push(new THREE.Vector3()); }
    const tex = canvasTex(64, 96, (g, W, H) => {
      g.fillStyle = '#b3122a'; g.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const n = (Math.sin(x * 0.7 + y * 0.3) + Math.sin(y * 0.9)) * 0.5; g.fillStyle = `rgba(${n > 0.3 ? '255,90,110' : '60,0,10'},${Math.abs(n) * 0.18})`; g.fillRect(x, y, 2, 2); }
      g.fillStyle = '#ffcf6b'; g.fillRect(0, H - 8, W, 3); g.fillRect(0, 0, 3, H); g.fillRect(W - 3, 0, 3, H); g.fillStyle = '#9b6a1a'; g.fillRect(0, H - 5, W, 1);
      g.fillStyle = '#fff6ec'; g.beginPath(); g.arc(W / 2, H * 0.45, 12, 0, 7); g.fill(); g.fillStyle = '#b3122a'; g.fillRect(W / 2 - 3, H * 0.45 - 9, 6, 18); g.fillRect(W / 2 - 9, H * 0.45 - 3, 18, 6);
    }, { nearest: true });
    this.geo = new THREE.PlaneGeometry(1, 1, w - 1, h - 1);
    this.mat = new THREE.MeshPhysicalMaterial({ map: tex, color, side: THREE.DoubleSide, roughness: 0.65, sheen: 1, sheenColor: new THREE.Color(0xff8090), sheenRoughness: 0.4 });
    this.mesh = new THREE.Mesh(this.geo, this.mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.renderOrder = 0;
    scene.add(this.mesh); this.init = false; this.t = 0;
  }
  update(dt, anchorL, anchorR, vel, gravity = -1.6) {
    const { w, h, p, o } = this;
    if (!this.init) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = j * w + i; p[k].lerpVectors(anchorL, anchorR, i / (w - 1)); p[k].y -= j * this.dy; p[k].z -= 0.2; o[k].copy(p[k]); } this.init = true; }
    this.t += dt; dt = Math.min(dt, 1 / 30);
    const ax = -vel.x * 2.2, ay = gravity - vel.y * 2.2;
    for (let k = w; k < w * h; k++) {
      const q = p[k], v = q.clone().sub(o[k]).multiplyScalar(0.9); o[k].copy(q);
      const fl = noise2(k * 0.37 + this.t * 2.2, this.t * 1.3) * 3;
      q.add(v); q.x += (ax + fl * 0.5) * dt * dt; q.y += ay * dt * dt; q.z += (-1.4 + fl) * dt * dt;
    }
    for (let i = 0; i < w; i++) { p[i].lerpVectors(anchorL, anchorR, i / (w - 1)); }
    for (let it = 0; it < 5; it++) {
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const k = j * w + i;
        if (i < w - 1) this.solve(k, k + 1, this.dx * (1 + 0.15 * (j / h)));
        if (j < h - 1) this.solve(k, k + w, this.dy);
      }
      for (let i = 0; i < w; i++) p[i].lerpVectors(anchorL, anchorR, i / (w - 1));
      if (this.collide) for (let k = w; k < w * h; k++) this.collide(p[k]);
    }
    const pa = this.geo.attributes.position;
    for (let k = 0; k < w * h; k++) pa.setXYZ(k, p[k].x, p[k].y, p[k].z);
    pa.needsUpdate = true; this.geo.computeVertexNormals();
  }
  solve(a, b, rest) {
    const pa = this.p[a], pb = this.p[b], dx = pb.x - pa.x, dy = pb.y - pa.y, dz = pb.z - pa.z, d = Math.hypot(dx, dy, dz) || 1e-4, f = (d - rest) / d * 0.5;
    const ja = a >= this.w ? 1 : 0, jb = b >= this.w ? 1 : 0;
    pa.x += dx * f * ja * (jb ? 1 : 2); pa.y += dy * f * ja * (jb ? 1 : 2); pa.z += dz * f * ja * (jb ? 1 : 2);
    pb.x -= dx * f * jb * (ja ? 1 : 2); pb.y -= dy * f * jb * (ja ? 1 : 2); pb.z -= dz * f * jb * (ja ? 1 : 2);
  }
  dispose() { this.mesh.parent?.remove(this.mesh); this.geo.dispose(); }
}


export class CellModel {
  constructor({ R = 0.55, face = {}, color = 0xf7f3ff, sheen = 0xc9b8ff, opacity = 0.9, core = 0.5, arms = true, armR = 0.17, bodyFile = 'wbc_body', bodyName = 'body', nucleus = true, faceR = 1.06, faceSpan = 1.55, wobble = 0.03, handScale = 1, scene, fur, look, gloves = 0xf4f0ea } = {}) {
    const furry = fur?.force === true, neutro = !furry && bodyFile === 'wbc_body';
    this.R = R; this.root = new THREE.Group(); this.deform = new THREE.Group(); this.deform.matrixAutoUpdate = false;
    this.look = new THREE.Group(); this.spin = new THREE.Group();
    this.root.add(this.deform); this.deform.add(this.spin); this.spin.add(this.look);
    this.bodyScale = new THREE.Group(); this.bodyScale.scale.setScalar(R); this.look.add(this.bodyScale);
    const src = part(bodyFile, bodyName, () => new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1)));
    const sm = firstMesh(src) || src;
    this.mat = furry ? cellMaterial({ color, sheen, opacity: Math.min(1, opacity + 0.04), core: Math.min(1, core + 0.2), wobble, rough: 0.5 }) : cellMaterial({ color, sheen, opacity, core, wobble, map: sm.material?.map ?? undefined, normalMap: sm.material?.normalMap ?? undefined });
    if (furry) { this.mat.map = null; this.mat.normalScale.set(0.25, 0.25); }
    if (neutro) { this.mat = cellMaterial({ color: 0xfbf7ff, sheen, opacity: Math.min(0.94, opacity), core: Math.max(0.42, core * 0.9), wobble: wobble * 1.3, map: paintedMembrane(), rough: 0.75 }); this.mat.normalScale.set(0.35, 0.35); }
    this.baseColor = this.mat.color.getHex();
    this.u = this.mat.userData.u;
    this.body = new THREE.Mesh(furry ? plushGeo() : neutro ? neutroGeo() : sm.geometry, this.mat); this.body.castShadow = true; this.body.receiveShadow = true; this.body.renderOrder = 3;
    this.bodyScale.add(this.body);
    if (furry) { const fo = typeof fur === 'object' ? fur : {}; this.fur = makeFur(plushGeo(), this.u, { root: 0xcbbdf0, ...fo }); this.bodyScale.add(this.fur); this.furU = this.fur.material.userData.u; }
    if (nucleus && neutro) { this.nucleus = makeNucleus(); this.nucleus.position.set(0.02, -0.56, -0.34); this.nucleus.scale.setScalar(0.62); this.bodyScale.add(this.nucleus); this.gran = new Granules(30, 0.78); this.bodyScale.add(this.gran.mesh); }
    else if (nucleus) {
      const n = part(bodyFile, 'nucleus', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.45, 1)));
      n.traverse((o) => { if (o.isMesh) { o.material = cellMaterial({ color: 0xb59cdc, sheen: 0x8a60c0, opacity: 0.85, core: 0.8, wobble: 0.05, map: o.material?.map }); o.renderOrder = 1; o.material.depthWrite = false; } });
      this.nucleus = n; this.bodyScale.add(n);
    }
    this.stomach = new THREE.Group(); this.stomach.renderOrder = 2; this.bodyScale.add(this.stomach);
    this.face = new Face(face);
    this.faceMesh = faceDecal(this.face, faceR, faceSpan); this.bodyScale.add(this.faceMesh);
    // soldier kit containers (body space, unit sphere)
    this.gear = new THREE.Group(); this.gear.name = 'gear'; this.bodyScale.add(this.gear);
    this.M = matSet(); this.lookState = null; this.gearParts = {};
    // floating hands
    this.gloveMat = toonMat({ color: gloves, map: grainTex('fabric'), uvs: 2.4, rough: 0.8 });
    this.hwMat = toonMat({ color: 0xcfc6e0, map: grainTex('rubber'), uvs: 2.4, rough: 0.6, metal: 0.15 });
    this.gloveMats = [this.gloveMat, this.hwMat];
    this.arms = []; this.hands = this.arms;
    if (arms) for (const s of [-1, 1]) { const h = new FloatingHand(this, s); h.handScale = handScale * R / 0.55; this.arms.push(h); }
    // gun rig (root space: unaffected by squash / face yaw)
    this.gunRig = new THREE.Group(); this.gunRig.rotation.order = 'ZYX'; this.root.add(this.gunRig);
    this.gun = null; this.gunId = null; this.gunAng = 0; this.gunRoll = 0; this.gunHold = 0; this.gunPop = 1; this.side = 1;
    this.aimDir = new THREE.Vector2(1, 0); this._aim = new THREE.Vector2(1, 0); this._aimT = 0;
    this.gunAuto = false; this.dropMags = false; this.kickX = 0; this.kickXv = 0; this.kickR = 0; this.kickRv = 0; this.reloadP = -1; this.reloadEnv = 0; this.flashT = 0; this.pumpT = -1; this.boltT = -1;
    this.gunAnchor = new THREE.Object3D(); this.gunAnchor.position.set(0.35, 0.12, 0); this.gunRig.add(this.gunAnchor);
    // animation state
    this.sq = 1; this.sqv = 0; this.sqAng = 0; this.yaw = 0; this.pitch = 0; this.bob = Math.random() * 10; this.spinA = 0;
    this.armState = [0, 0].map(() => ({ ext: 0, ang: 0, target: null, thin: 0, wave: 0 }));
    this.acc = {}; this.cape = null; this.scene = scene; this.flash = 0; this.time = 0; this.bulk = 0;
    this.partAnchors = this.makeAnchors();
    const L = look === undefined ? (face?.teeth ? S.look : null) : look;
    if (L) this.applyLook(L);
  }
  // ---------------- loadout hotspots ----------------
  makeAnchors() {
    const A = {}, at = (name, parent, x, y, z) => { const o = new THREE.Object3D(); o.name = 'anchor:' + name; o.position.set(x, y, z); parent.add(o); A[name] = o; return o; };
    at('membrane', this.bodyScale, -0.9, 0.28, 0.42); at('face', this.bodyScale, 0, 0.12, 1.02); at('helmet', this.bodyScale, 0, 1.22, 0.15);
    if (this.nucleus) at('nucleus', this.nucleus, 0, 0, 0); else at('nucleus', this.bodyScale, 0.02, -0.56, -0.34);
    at('granules', this.bodyScale, 0.55, -0.42, 0.45); at('mito', this.bodyScale, -0.52, -0.52, 0.5); at('lysosome', this.bodyScale, 0.66, 0.18, 0.55);
    at('stomach', this.bodyScale, -0.12, -0.72, 0.52); at('flagella', this.bodyScale, -1.0, -0.3, -0.2); at('shield', this.bodyScale, 0.98, 0.4, 0.3);
    A.arms = this.arms[0]?.handPivot || at('arms', this.root, -this.R * 1.6, -this.R * 0.5, 0.2); A.hands = this.arms[1]?.handPivot || A.arms;
    A.gun = this.gunAnchor; return A;
  }
  // ---------------- soldier look ----------------
  applyLook(look) {
    const L = { ...DEFAULT_LOOK, ...(look || {}) }, P = this.lookState || {}; this.lookState = L;
    this.mat.color.set(gearOpt('tint', L.tint).color).multiply(new THREE.Color(this.baseColor).lerp(new THREE.Color(0xffffff), 0.6));
    const gc = new THREE.Color(gearOpt('gloves', L.gloves).color), hsl = gc.getHSL({}); if (hsl.l < 0.2) gc.setHSL(hsl.h, hsl.s, 0.2); // never pure black: hands must read
    this.gloveMat.color.copy(gc); this.hwMat.color.set(hsl.l < 0.35 ? 0x6a707c : hsl.l > 0.7 ? 0x3a3e48 : 0x2c2e34);
    this.face.setSoldier?.(true); this.face.setPaint?.(L.paint);
    const rebuild = (key, make) => { const old = this.gearParts[key]; if (old) { this.gear.remove(old); old.traverse((o) => o.geometry?.dispose?.()); } const g = make(); this.gear.add(g); this.gearParts[key] = g; };
    if (P.helmet !== L.helmet || P.camo !== L.camo) rebuild('helmet', () => helmetGear(L.helmet, L.camo, this.M));
    if (P.vest !== L.vest || P.camo !== L.camo) rebuild('vest', () => vestGear(L.vest, L.camo, this.M, { ammoColor: this.gun?.userData.color }));
    if (!this.gearParts.extras) rebuild('extras', () => extrasGear(L.camo, this.M));
    if (this.gun && P.camo !== L.camo) restyleGun(this.gun, L);
    if (this.acc.hat) this.acc.hat.visible = L.helmet === 'none';
    this.gear.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.renderOrder = 4; } });
    return this;
  }
  clearLook() { for (const k in this.gearParts) this.gear.remove(this.gearParts[k]); this.gearParts = {}; this.lookState = null; if (this.acc.hat) this.acc.hat.visible = true; }
  // ---------------- guns ----------------
  setGun(id) {
    if (id === this.gunId && this.gun) return this.gun;
    if (this.gun) { this.gunRig.remove(this.gun); this.gun.traverse((o) => { if (o.isMesh) o.geometry.dispose(); }); }
    this.gun = null; this.gunId = id || null; this.reloadP = -1;
    if (!id) return null;
    this.gun = buildGun(id, this.lookState || DEFAULT_LOOK); this.gunRig.add(this.gun); this.gunPop = 0;
    this.gunAnchor.position.set(this.gun.userData.len * 0.32, 0.1, 0);
    return this.gun;
  }
  aim(ax, ay) { const l = Math.hypot(ax, ay); if (l > 1e-4) { this._aim.set(ax / l, ay / l); this._aimT = 0.3; } }
  // k = recoil strength. COMBAT calls this for shots (k = weapon.kick) and for mechanical cues (pump, bolt, mag-in, dry...):
  // a kick well below the weapon's own kick (or any kick mid-reload) is mechanical -> small jolt, no muzzle flash.
  gunKick(k = 0.5, shot) {
    const ud = this.gun?.userData, def = WEAPONS[this.gunId], cls = ud?.cls;
    if (shot === undefined) shot = this.reloadP < 0 && k >= (def ? def.kick * 0.9 - 0.02 : 0.28);
    if (!shot) {
      this.kickXv -= 0.9 * k + 0.15; this.kickRv += 3.5 * k + 0.4;
      if (cls === 'SHOTGUN' && k >= 0.25) this.pumpT = 0; if (cls === 'MARKSMAN' && k >= 0.18 && this.reloadP < 0) this.boltT = 0;
      return;
    }
    this.kickXv -= 2.4 * k + 0.6; this.kickRv += 8 * k + 1.5; this.squash(-0.05 - 0.09 * Math.min(k, 1.5), Math.atan2(this.aimDir.y, this.aimDir.x));
    const f = ud?.flash; if (f) { f.visible = true; f.rotation.x = Math.random() * Math.PI; const s = 0.85 + Math.random() * 0.4; f.children.forEach((c) => (c.scale.x = 1.3 * s)); this.flashT = 0.055; }
    if (!this.gunAuto) return; // standalone scenes: animate the action ourselves (in-game, COMBAT sends separate pump / bolt kicks)
    if (cls === 'SHOTGUN') this.pumpT = -0.12; if (cls === 'MARKSMAN') this.boltT = -0.2;
  }
  gunReload(p = -1) { if (p < 0 || p == null) { if (this.reloadP >= 0) this.endReload(); this.reloadP = -1; } else this.reloadP = clamp(p, 0, 1); }
  endReload() { const ud = this.gun?.userData; if (!ud) return; ud.mag.position.copy(ud.mag.userData.rest ?? ud.mag.position); ud.mag.visible = !ud.magHidden; ud.mag.rotation.set(0, 0, 0); this._dropped = false; }
  muzzleWorld(out = new THREE.Vector3()) {
    const mz = this.gun?.userData.muzzle;
    if (!mz) { this.root.getWorldPosition(out); out.x += this.aimDir.x * this.R * 1.4; out.y += this.aimDir.y * this.R * 1.4; return out; }
    this.root.updateWorldMatrix(true, false); this.gunRig.updateMatrixWorld(true); return mz.getWorldPosition(out);
  }
  // ---------------- accessories ----------------
  addHat(kind = 'heli') {
    if (kind === 'heli') {
      const h = partInPlace('heli_hat', 'cap') ? new THREE.Group() : null;
      const grp = new THREE.Group();
      if (h) { for (const n of ['cap', 'stem', 'propeller']) { const p = partInPlace('heli_hat', n); if (p) { grp.add(p); if (n === 'propeller') this.prop = p; } } }
      else { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 7, 0, 7, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xe33 })); grp.add(cap); }
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material = upgradeMaterial(o.material, { rough: 0.35, sheen: 0xffffff }); } });
      grp.position.set(0, 0.8, 0); grp.rotation.z = -0.12; this.bodyScale.add(grp); this.acc.hat = grp;
    } else if (kind === 'helmet') {
      const grp = new THREE.Group(); for (const n of ['helmet', 'badge']) { const p = partInPlace('fire_helmet', n); if (p) grp.add(p); }
      grp.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material = upgradeMaterial(o.material, { rough: 0.25, sheen: 0xffffff }); } });
      grp.position.set(0, 0.62, 0); grp.scale.setScalar(0.85); this.bodyScale.add(grp); this.acc.hat = grp;
    }
    // a soldier helmet takes the head slot; the story hat shows again with look.helmet = 'none'
    if (this.acc.hat && this.lookState && this.lookState.helmet !== 'none') this.acc.hat.visible = false;
    return this.acc.hat;
  }
  addLollipop() {
    const l = part('lollipop', 'lollipop', () => new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.08, 4, 12), new THREE.MeshStandardMaterial({ color: 0xff66aa })));
    l.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.material = upgradeMaterial(o.material, { rough: 0.15, sheen: 0xffffff }); } });
    l.rotation.z = Math.PI / 2 - 0.3; l.position.set(0.05, 0, 0.05); l.scale.setScalar(1.2);
    this.arms[0]?.hold.add(l); this.acc.lolli = l; return l;
  }
  addPuffs() {
    for (const s of [-1, 1]) { const p = part('puff', 'puff', () => new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1))); p.traverse((o) => { if (o.isMesh) { o.material = cellMaterial({ color: 0xfff5fb, sheen: 0xffb0d8, opacity: 0.97, core: 0.9, map: o.material?.map, normalMap: o.material?.normalMap }); o.castShadow = true; } }); p.position.set(s * 0.72, 0.78, -0.1); p.scale.setScalar(0.85); this.bodyScale.add(p); }
  }
  addCape() { if (!this.cape) this.cape = new Cape(this.scene || engine.scene, { width: this.R * 2.2, length: this.R * 3 }); return this.cape; }
  removeCape() { this.cape?.dispose(); this.cape = null; }
  squash(amount, ang = Math.PI / 2) { this.sqv += amount; this.sqAng = ang; }
  // per-frame. state: {vx, vy, aimX, aimY, arms, lockAng}
  update(dt, st = {}) {
    this.time += dt; this.face.update(dt); this.u.uTime.value += dt;
    if (this.gran) { this.gran.update(dt, clamp(Math.hypot(st.vx || 0, st.vy || 0) * 0.03, 0, 0.5)); this.nucleus.rotation.set(Math.sin(this.time * 0.7) * 0.15, Math.sin(this.time * 0.5) * 0.25, Math.sin(this.time * 0.9) * 0.1); }
    else if (this.nucleus) this.nucleus.rotation.y += dt * 0.3;
    // squash & stretch spring
    const sp = Math.hypot(st.vx || 0, st.vy || 0);
    const stretchTarget = 1 + clamp(sp / 18, 0, 0.22);
    if (sp > 0.5 && !st.lockAng) this.sqAng = Math.atan2(st.vy || 0, st.vx || 0);
    this.sqv += ((stretchTarget - this.sq) * 160 - this.sqv * 9) * dt; this.sq += this.sqv * dt;
    const breath = 1 + Math.sin(this.time * 2.4 + this.bob) * 0.025;
    const s1 = clamp(this.sq, 0.55, 1.6), s2 = 1 / Math.sqrt(s1);
    _r.makeRotationZ(this.sqAng); _ri.makeRotationZ(-this.sqAng); _s.makeScale(s1 * breath, s2 * breath * (1 + this.bulk * 0.05), s2);
    _m.multiplyMatrices(_r, _s).multiply(_ri);
    _m.setPosition(0, Math.sin(this.time * 1.7 + this.bob) * 0.06 * this.R, 0);
    this.deform.matrix.copy(_m); this.deform.matrixWorldNeedsUpdate = true;
    if (this.fur) {
      this.bodyScale.getWorldQuaternion(_q).invert(); const vx = clamp(st.vx || 0, -14, 14), vy = clamp(st.vy || 0, -14, 14), k = 0.006 / Math.max(0.3, this.R);
      _w.set(-vx * k + Math.sin(this.time * 2.3) * 0.006, -0.045 - vy * k, Math.cos(this.time * 1.7) * 0.005).applyQuaternion(_q); this.furU.uWind.value.lerp(_w, 1 - Math.exp(-dt * 8));
    }
    // aim (explicit model.aim() wins over st.aimX/aimY)
    let ax, ay; if (this._aimT > 0) { this._aimT -= dt; ax = this._aim.x; ay = this._aim.y; } else { ax = st.aimX ?? 0; ay = st.aimY ?? 0; }
    const al = Math.hypot(ax, ay); if (al > 1e-3) this.aimDir.set(ax / al, ay / al);
    if (this.aimDir.x > 0.14) this.side = 1; else if (this.aimDir.x < -0.14) this.side = -1;
    // face look / turn (a soldier with a gun leans into the aim a bit more)
    const gunK = 1;
    this.yaw = damp(this.yaw, clamp(ax, -1, 1) * 0.45 * gunK, 8, dt); this.pitch = damp(this.pitch, -clamp(ay, -1, 1) * 0.25, 8, dt);
    this.look.rotation.set(this.pitch, this.yaw, Math.sin(this.time * 1.3 + this.bob) * 0.04 - (st.vx || 0) * 0.015);
    this.face.lookX = damp(this.face.lookX, clamp(ax, -1, 1), 10, dt); this.face.lookY = damp(this.face.lookY, clamp(ay, -1, 1), 10, dt);
    this.spin.rotation.z = this.spinA;
    if (this.prop) this.prop.rotation.y += dt * (8 + sp * 3) * (this.propBroken ? 0.15 : 1);
    this.flash = Math.max(0, this.flash - dt * 6); this.u.uFlash.value = this.flash * 0.9;
    const gf = this.flash * 0.75; this.gloveMat.userData.u.uFlash.value = gf; this.hwMat.userData.u.uFlash.value = gf; for (const m of this.M.list) m.userData.u.uFlash.value = gf;
    for (const a of this.arms) a.u.uFlash.value = this.flash * 0.6;
    if (this.gearParts.helmet || this.gearParts.vest) animateGear(this.gear, dt, this.time, (st.vx || 0) / Math.max(0.3, this.R) * 0.55, (st.vy || 0) / Math.max(0.3, this.R) * 0.55);
    this.updateRig(dt, st);
    if (this.cape) {
      const R = this.R; this.root.updateMatrixWorld();
      const L = new THREE.Vector3(-R * 0.55, R * 0.45, -R * 0.55).applyMatrix4(this.root.matrixWorld), Rr = new THREE.Vector3(R * 0.55, R * 0.45, -R * 0.55).applyMatrix4(this.root.matrixWorld);
      this.cape.update(dt, L, Rr, new THREE.Vector3(st.vx || 0, st.vy || 0, 0));
    }
  }
  // ---------------- gun rig + floating hands ----------------
  updateRig(dt, st) {
    const R = this.R, t = this.time, ctl = st.arms || [], gun = this.gun, ud = gun?.userData;
    const busy = [!!ctl[0], !!ctl[1]], main = this.side > 0 ? 1 : 0, off = 1 - main;
    let roleMain = -1, roleOff = -1;
    if (gun && this.arms.length === 2) { if (!busy[main] && this.arms[main].vis) { roleMain = main; if (!busy[off] && this.arms[off].vis) roleOff = off; } else if (!busy[off] && this.arms[off].vis) roleMain = off; }
    else if (gun) roleMain = -2; // armless model: gun floats
    const held = roleMain !== -1, oneHand = roleOff < 0;
    // springs: recoil slide + muzzle rise
    this.kickXv += (-this.kickX * 420 - this.kickXv * 24) * dt; this.kickX += this.kickXv * dt;
    this.kickRv += (-this.kickR * 300 - this.kickRv * 20) * dt; this.kickR += this.kickRv * dt;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0 && ud?.flash) ud.flash.visible = false; }
    if (gun) {
      this.gunPop = Math.min(1, this.gunPop + dt / 0.28); const pop = ease.outBack(this.gunPop);
      this.gunHold = damp(this.gunHold, held ? 1 : 0, 9, dt);
      const ga = Math.atan2(this.aimDir.y, this.aimDir.x); this.gunAng = dampAngle(this.gunAng, ga, 24, dt);
      this.gunRoll = dampAngle(this.gunRoll, this.side > 0 ? 0 : Math.PI, 13, dt);
      const rp = this.reloadP, env = rp >= 0 ? Math.pow(Math.sin(Math.PI * rp), 0.6) : 0; this.reloadEnv = damp(this.reloadEnv, env, 14, dt);
      const ca = Math.cos(this.gunAng), sa = Math.sin(this.gunAng), side = this.side, px = sa * side, py = -ca * side;
      // grip orbits an anchor beside the body (ellipse: wide in x, flat in y) so the gun never covers the face or the helmet
      const reach = R * (oneHand ? 0.58 : 0.5), drop = R * (oneHand ? 0.16 : 0.12) + this.reloadEnv * R * 0.1, bobY = Math.sin(t * 2.2 + this.bob) * R * 0.025;
      const kb = this.kickX * R * 0.35;
      const hx = side * R * 0.72 + ca * reach - ca * kb, hy = -R * 0.22 + sa * R * 0.42 - drop + bobY - sa * kb - (st.vy || 0) * 0.008, hz = R * 0.6;
      const sx = -side * R * 0.5, sy = R * 0.05, sz = -R * 0.72, sAng = side > 0 ? 2.25 : Math.PI - 2.25;
      const h = this.gunHold, rig = this.gunRig;
      rig.position.set(lerp(sx, hx, h), lerp(sy, hy, h), lerp(sz, hz, h));
      const aimAng = this.gunAng + side * (this.kickR * 0.09 + this.reloadEnv * 0.32) + (oneHand && held ? -side * 0.12 : 0);
      rig.rotation.set(this.gunRoll + side * this.reloadEnv * 0.55 + (1 - this.gunPop) * Math.PI * 2, (1 - h) * 0.4, aimAng + (sAng - aimAng) * (1 - h) * (1 - h > 0.5 ? 1 : (1 - h) * 2));
      rig.scale.setScalar((R / 0.55) * Math.max(0.01, pop));
      this.animParts(dt, ud);
    }
    // world -> root helpers (both use the same root.matrixWorld, so a one-frame-stale root is still consistent)
    let toRoot = null;
    if (gun) { this.gunRig.updateMatrixWorld(true); _mi.copy(this.root.matrixWorld).invert(); toRoot = (o, v) => o.getWorldPosition(v).applyMatrix4(_mi); }
    const gripMain = gun ? _v.copy(this.gunRig.position) : null;
    let offTarget = null, offPose = 'fist';
    if (gun && roleOff >= 0) { offTarget = this.reloadTarget(dt, ud, toRoot) || toRoot(ud.grip2, _v2.set(0, 0, 0)); }
    else if (gun && this.reloadP >= 0) this.reloadTarget(dt, ud, toRoot, true);
    const idlePose = this.lookState ? 'fist' : 'open', rollFlip = Math.cos(this.gunRoll) < 0;
    this.arms.forEach((H, i) => {
      const s = i === 0 ? -1 : 1, A = this.armState[i], c = ctl[i];
      let tx, ty, tz = R * 0.35, k = 150, d = 11, ang, pose = idlePose, flip, thin = 0, holding = false;
      if (c) {
        tx = c.x; ty = c.y; tz = c.z ?? tz; k = c.stiff ?? 260; d = c.damp ?? 18; thin = c.thin ?? 0; A.thin = damp(A.thin, thin, 20, dt);
        ang = Math.atan2(ty + R * 0.05, tx); pose = c.pose ?? (c.stiff === 600 || c.stiff === 900 ? 'open' : 'fist'); // engulf / shield = open palms, punches & flex = fists
      } else if (i === roleMain && gun) {
        holding = true; tx = gripMain.x; ty = gripMain.y; tz = gripMain.z + R * 0.03; k = 1300; d = 62; ang = this.gunRig.rotation.z; flip = rollFlip; pose = 'fist';
      } else if (i === roleOff && offTarget) {
        holding = true; tx = offTarget.x; ty = offTarget.y; tz = offTarget.z + R * 0.04; k = this.reloadP >= 0 ? 700 : 1100; d = this.reloadP >= 0 ? 45 : 58; ang = this.gunRig.rotation.z; flip = rollFlip; pose = offPose;
      } else {
        const wave = A.wave > 0 ? Math.sin(t * 14) * 0.35 * R : 0; A.wave = Math.max(0, A.wave - dt);
        const gunSide = gun && held && s === this.side; // free hand on the gun side tucks in a little
        tx = s * R * (gunSide ? 1.35 : 1.62 + Math.sin(t * 2.1 + i) * 0.06) + (st.vx || 0) * -0.035;
        ty = -R * (gunSide ? 0.7 : 0.5) + Math.sin(t * 2.4 + i * 1.7) * 0.1 * R + (A.wave > 0 ? R * 1.0 + wave : 0) - (st.vy || 0) * 0.025;
        ang = s > 0 ? -0.55 + Math.sin(t * 1.9 + i) * 0.12 : Math.PI + 0.55 - Math.sin(t * 1.9 + i) * 0.12; if (A.wave > 0) { ang = Math.PI / 2 + s * -0.3 + Math.sin(t * 14) * 0.4; pose = 'open'; }
        A.thin = damp(A.thin, 0, 10, dt);
      }
      if (!A.p) { A.p = new THREE.Vector3(tx, ty, tz); A.v = new THREE.Vector3(); A.ang = ang; }
      if (c?.snap) { A.p.set(tx, ty, tz); A.v.set(0, 0, 0); }
      const n = Math.min(12, Math.max(1, Math.ceil(dt * 240))), hh = dt / n;
      for (let j = 0; j < n; j++) { A.v.x += ((tx - A.p.x) * k - A.v.x * d) * hh; A.v.y += ((ty - A.p.y) * k - A.v.y * d) * hh; A.v.z += ((tz - A.p.z) * k - A.v.z * d) * hh; A.p.addScaledVector(A.v, hh); }
      A.ang = c?.snap ? ang : dampAngle(A.ang ?? ang, ang, holding ? 40 : c ? 22 : 9, dt);
      if (flip === undefined) flip = Math.cos(A.ang) < 0;
      H.pose(pose);
      const P = H.handPivot; P.position.copy(A.p); P.rotation.set(0, 0, A.ang);
      const spd = A.v.length() / Math.max(0.3, R), stretch = 1 + clamp((spd - 4) * 0.025, 0, 0.5) * (holding ? 0.2 : 1) + Math.max(0, A.thin) * 0.55;
      const sc = H.handScale * H.grow * (1 + this.bulk * 0.25), squish = 1 / Math.sqrt(stretch);
      P.scale.set(sc * stretch, sc * squish * (flip ? -1 : 1), sc * squish);
    });
    if (gun && roleMain === -2) { /* armless: nothing to grip */ }
  }
  // pump / bolt / drum / flash animation
  animParts(dt, ud) {
    if (ud.pump) { if (this.pumpT > -1) { this.pumpT += dt; const u = clamp(this.pumpT / 0.3); ud.pump.position.x = ud.pump.userData.rest.x - 0.17 * Math.sin(Math.PI * u); if (this.pumpT > 0.3) this.pumpT = -1; } }
    if (ud.bolt) { if (this.boltT > -1) { this.boltT += dt; const u = clamp(this.boltT / 0.42), up = Math.sin(Math.PI * clamp(u * 1.4)), back = Math.sin(Math.PI * clamp((u - 0.2) / 0.6)); ud.bolt.rotation.x = -up * 1.1; ud.bolt.position.x = ud.bolt.userData.rest.x - back * 0.13; if (this.boltT > 0.42) { this.boltT = -1; ud.bolt.rotation.x = 0; ud.bolt.position.copy(ud.bolt.userData.rest); } } }
    for (const g of ud.glows) { const k = (g.userData.k ?? 2.2) * (0.85 + 0.15 * Math.sin(this.time * 5)); g.color.copy(g.userData.base).multiplyScalar(k); }
  }
  // Reload choreography (p = this.reloadP): returns the off-hand target (root space) or null, and moves the magazine.
  reloadTarget(dt, ud, toRoot, noHand = false) {
    const p = this.reloadP, mag = ud.mag, rest = mag.userData.rest; if (p < 0 || !rest) return null;
    const dir = ud.magDir, inner = ud.inner, R = this.R, out = new THREE.Vector3();
    const magAt = (dist) => mag.position.set(rest.x + dir.x * dist, rest.y + dir.y * dist, rest.z);
    const pouch = new THREE.Vector3(this.side * R * 0.25, -R * 0.82, R * 0.7);
    const grabPt = () => toRoot(mag, out).add(new THREE.Vector3(0, -0.06 * R, 0));
    const toLocal = (v) => { inner.updateMatrixWorld(true); _mr.copy(inner.matrixWorld).invert(); return v.clone().applyMatrix4(this.root.matrixWorld).applyMatrix4(_mr); };
    const handNow = () => this.armState[this.side > 0 ? 0 : 1].p || pouch;
    if (ud.cls === 'SHOTGUN') { // two shells per cycle: pouch -> loading port -> push
      const c = (p * 2) % 1, push = c > 0.72; mag.visible = c > 0.3 && c < 0.85;
      if (c < 0.3) return pouch;
      if (!push) { magAt(-0.25 * (1 - (c - 0.3) / 0.42)); return toRoot(mag, out); }
      magAt(0.12 * (c - 0.72) / 0.28); return toRoot(mag, out);
    }
    if (ud.drum) mag.rotation.x = p * Math.PI * 4;
    // timing matches gun.js cues: mag-out ~0.08, mag-in 0.6, bolt 0.84
    const D = ud.drum ? 0.32 : 0.5;
    if (p < 0.06) { magAt(0); mag.visible = true; this._dropped = false; return grabPt(); }
    if (p < 0.15) { magAt(D * ease.out((p - 0.06) / 0.09)); mag.visible = true; return grabPt(); }
    if (p < 0.42) {
      if (!this._dropped && !ud.drum) { this._dropped = true; if (this.dropMags) this.dropMag(mag); }
      magAt(D); const u = (p - 0.15) / 0.27, ret = u > 0.5; mag.visible = !!ud.drum || ret;
      const from = toRoot(mag, new THREE.Vector3()), w = Math.sin(Math.PI * u), tgt = from.clone().lerp(pouch, w);
      if (ret && !ud.drum && !noHand) { const lp = toLocal(handNow()); mag.position.copy(lp).add(new THREE.Vector3(-dir.x * 0.05, -dir.y * 0.05, 0)); }
      return tgt;
    }
    if (p < 0.6) { magAt(D * (1 - ease.inOut((p - 0.42) / 0.18))); mag.visible = true; return grabPt(); }
    magAt(0); mag.visible = true;
    if (p < 0.72) return grabPt(); // palm the mag home
    // reach over and rack the charging handle (top-rear of the receiver)
    const u = (p - 0.72) / 0.28, top = toRoot(ud.muzzle, new THREE.Vector3()), g = this.gunRig.position, back = Math.sin(Math.PI * clamp(u * 1.6 - 0.3));
    return out.copy(g).lerp(top, 0.22 - back * 0.12).add(new THREE.Vector3(0, R * (0.3 + 0.05 * Math.sin(Math.PI * u)), 0));
  }
  // spent magazine tumbles away (visual only)
  dropMag(mag) {
    const sc = this.scene || engine.scene; if (!sc || !mag.children[0]) return;
    const m = mag.children[0].clone(); mag.updateWorldMatrix(true, false); mag.matrixWorld.decompose(m.position, m.quaternion, m.scale); sc.add(m);
    let t = 0, vx = -this.side * 1.2 + (Math.random() - 0.5), vy = 1.2, vr = (Math.random() - 0.5) * 12;
    const off = engine.on((dt) => { t += dt; vy -= 14 * dt; m.position.x += vx * dt; m.position.y += vy * dt; m.position.z += dt * 0.6; m.rotation.z += vr * dt; m.rotation.x += vr * 0.4 * dt; if (t > 0.9) m.scale.multiplyScalar(0.85); if (t > 1.2) { off(); m.parent?.remove(m); } });
  }
  setVisible(v) { this.root.visible = v; if (this.cape) this.cape.mesh.visible = v; }
  dispose() { this.root.parent?.remove(this.root); this.cape?.dispose(); this.fur?.material.dispose(); this.mat.dispose(); this.nucleus?.userData.mat?.dispose(); this.gran?.mesh.material.dispose(); if (this.gun) this.gun.traverse((o) => o.isMesh && o.geometry.dispose()); this.gear.traverse((o) => o.isMesh && o.geometry.dispose()); }
}
