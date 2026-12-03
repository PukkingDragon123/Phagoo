// Character model: translucent white-blood-cell body + cartoon face + stretchy arms + accessories + cloth cape.
import * as THREE from 'three';
import { cellMaterial, fleshMaterial, upgradeMaterial, PAINT_GLSL } from '../gfx/materials.js';
import { membraneTextures, canvasTex } from '../gfx/textures.js';
import { Face, faceDecal } from '../gfx/face.js';
import { makeFur } from '../gfx/fur.js';
import { neutroGeo, paintedMembrane, makeNucleus, Granules } from '../gfx/neutrophil.js';
let _plushGeo = null; const plushGeo = () => _plushGeo || (_plushGeo = new THREE.SphereGeometry(1, 10, 7));
const _q = new THREE.Quaternion(), _w = new THREE.Vector3();
import { part, partInPlace, firstMesh, has } from '../gfx/assets.js';
import { damp, clamp, lerp, noise2 } from '../core/math.js';
import { engine } from '../core/engine.js';

const _m = new THREE.Matrix4(), _r = new THREE.Matrix4(), _s = new THREE.Matrix4(), _ri = new THREE.Matrix4();

function armMaterial(color = 0xf4f0ff, sheen = 0xc9b8ff) {
  const M = membraneTextures();
  const m = new THREE.MeshPhysicalMaterial({ color, map: paintedMembrane(), normalMap: M.normalMap, normalScale: new THREE.Vector2(0.2, 0.2), roughness: 0.78, clearcoat: 0.05, clearcoatRoughness: 0.7, sheen: 0.7, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.6, envMapIntensity: 0.35 });
  const u = { uP0: { value: new THREE.Vector3() }, uP1: { value: new THREE.Vector3() }, uP2: { value: new THREE.Vector3(1, 0, 0) }, uR0: { value: 0.2 }, uR1: { value: 0.15 }, uThin: { value: 0 }, uFlash: { value: 0 } };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uP0,uP1,uP2; uniform float uR0,uR1,uThin; vec3 armPos;')
      .replace('#include <beginnormal_vertex>', `float t = position.x; vec3 A = mix(mix(uP0,uP1,t), mix(uP1,uP2,t), t);
        vec3 T = 2.0*(1.0-t)*(uP1-uP0) + 2.0*t*(uP2-uP1); T = length(T) < 1e-4 ? vec3(1.0,0.0,0.0) : normalize(T);
        vec3 N = normalize(vec3(-T.y, T.x, 0.0) + vec3(0.0,0.0,1e-4)); vec3 B = normalize(cross(T, N));
        float rad = mix(uR0, uR1, smoothstep(0.0, 0.85, t)) * (1.0 - uThin*0.5*sin(3.14159*t));
        vec3 armN = N*position.y + B*position.z; armPos = A + armN*rad;
        vec3 objectNormal = armN;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = armPos;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uFlash;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + PAINT_GLSL).replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.rgb += uFlash;');
  };
  m.customProgramCacheKey = () => 'armmat';
  return m;
}
let armGeo = null, _nub = null;
// low-poly mitten fist: chunky block + thumb block (+x = punch direction, thumb on top)
const nubGeo = () => {
  if (_nub) return _nub;
  const main = new THREE.BoxGeometry(1.1, 0.9, 0.9), thumb = new THREE.BoxGeometry(0.5, 0.4, 0.4), cuff = new THREE.BoxGeometry(0.3, 0.7, 0.7);
  thumb.translate(0.12, 0.52, 0.22); cuff.translate(-0.62, 0, 0);
  const parts = [main, thumb, cuff].map((g) => g.toNonIndexed()); const pos = [], nrm = [], uv = [];
  for (const g of parts) { pos.push(...g.attributes.position.array); nrm.push(...g.attributes.normal.array); uv.push(...g.attributes.uv.array); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return (_nub = out);
};
function getArmGeo() {
  if (armGeo) return armGeo;
  const seg = 10, rad = 5, pos = [], uv = [], idx = [];
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= rad; j++) { const t = i / seg, a = (j / rad) * Math.PI * 2; pos.push(t, Math.cos(a), Math.sin(a)); uv.push(t * 2, j / rad); }
  for (let i = 0; i < seg; i++) for (let j = 0; j < rad; j++) { const a = i * (rad + 1) + j, b = a + rad + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  armGeo = new THREE.BufferGeometry(); armGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); armGeo.setAttribute('normal', new THREE.Float32BufferAttribute(pos, 3)); armGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); armGeo.setIndex(idx);
  return armGeo;
}

export class StretchArm {
  constructor(parent, { color, sheen, r0 = 0.17, r1 = 0.13, handScale = 1, side = 1 } = {}) {
    this.mat = armMaterial(color, sheen); this.u = this.mat.userData.u;
    this.mesh = new THREE.Mesh(getArmGeo(), this.mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.renderOrder = 4;
    this.u.uR0.value = r0; this.u.uR1.value = r1; this.side = side;
    // simple rounded nub hand (pseudopod tip) in the same painted membrane as the arm
    this.hand = new THREE.Mesh(nubGeo(), fleshMaterial({ color: color ?? 0xfbf7ff, sheen: sheen ?? 0xc9b8ff, map: paintedMembrane(), rough: 0.78, wobble: 0.012 })); this.hand.scale.setScalar(0.17); this.hand.castShadow = true; this.hand.renderOrder = 5;
    this.handScale = handScale; this.handPivot = new THREE.Group(); this.handPivot.add(this.hand);
    this.hold = new THREE.Group(); this.handPivot.add(this.hold); this.hold.position.set(0.14, 0.04, 0.08);
    parent.add(this.mesh, this.handPivot);
    this.p0 = new THREE.Vector3(); this.p1 = new THREE.Vector3(); this.p2 = new THREE.Vector3(); this.vis = true; this.grow = 1;
  }
  set(p0, p1, p2, thin = 0) {
    this.u.uP0.value.copy(p0); this.u.uP1.value.copy(p1); this.u.uP2.value.copy(p2); this.u.uThin.value = thin;
    this.handPivot.position.copy(p2);
    const tx = p2.x - p1.x, ty = p2.y - p1.y; this.handPivot.rotation.set(0, 0, Math.atan2(ty, tx));
    this.handPivot.scale.setScalar(this.handScale * this.grow); this.handPivot.scale.y *= this.side < 0 ? -1 : 1;
  }
  setVisible(v) { this.mesh.visible = v; this.handPivot.visible = v; }
}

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
  constructor({ R = 0.55, face = {}, color = 0xf7f3ff, sheen = 0xc9b8ff, opacity = 0.9, core = 0.5, arms = true, armR = 0.17, bodyFile = 'wbc_body', bodyName = 'body', nucleus = true, faceR = 1.06, faceSpan = 1.55, wobble = 0.03, handScale = 1, scene, fur } = {}) {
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
    this.arms = [];
    if (arms) for (const s of [-1, 1]) this.arms.push(new StretchArm(this.root, { color, sheen, r0: armR * 0.42 * R / 0.55, r1: armR * 0.36 * R / 0.55, handScale: handScale * R / 0.55, side: s }));
    // animation state
    this.sq = 1; this.sqv = 0; this.sqAng = 0; this.yaw = 0; this.pitch = 0; this.bob = Math.random() * 10; this.spinA = 0;
    this.armState = [0, 0].map(() => ({ ext: 0, ang: 0, target: null, thin: 0, wave: 0 }));
    this.acc = {}; this.cape = null; this.scene = scene; this.flash = 0; this.time = 0; this.bulk = 0;
  }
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
  // per-frame. state: {vx, vy, aimX, aimY, speed}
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
    if (this.fur) { // fluff droops, trails behind motion and ripples
      this.bodyScale.getWorldQuaternion(_q).invert(); const vx = clamp(st.vx || 0, -14, 14), vy = clamp(st.vy || 0, -14, 14), k = 0.006 / Math.max(0.3, this.R);
      _w.set(-vx * k + Math.sin(this.time * 2.3) * 0.006, -0.045 - vy * k, Math.cos(this.time * 1.7) * 0.005).applyQuaternion(_q); this.furU.uWind.value.lerp(_w, 1 - Math.exp(-dt * 8));
    }
    // face look / turn
    const ax = st.aimX ?? 0, ay = st.aimY ?? 0;
    this.yaw = damp(this.yaw, clamp(ax, -1, 1) * 0.45, 8, dt); this.pitch = damp(this.pitch, -clamp(ay, -1, 1) * 0.25, 8, dt);
    this.look.rotation.set(this.pitch, this.yaw, Math.sin(this.time * 1.3 + this.bob) * 0.04 - (st.vx || 0) * 0.015);
    this.face.lookX = damp(this.face.lookX, clamp(ax, -1, 1), 10, dt); this.face.lookY = damp(this.face.lookY, clamp(ay, -1, 1), 10, dt);
    this.spin.rotation.z = this.spinA;
    if (this.prop) this.prop.rotation.y += dt * (8 + sp * 3) * (this.propBroken ? 0.15 : 1);
    this.flash = Math.max(0, this.flash - dt * 6); this.u.uFlash.value = this.flash * 0.9;
    for (const a of this.arms) a.u.uFlash.value = this.flash * 0.6;
    this.updateArms(dt, st);
    if (this.cape) {
      const R = this.R; this.root.updateMatrixWorld();
      const L = new THREE.Vector3(-R * 0.55, R * 0.45, -R * 0.55).applyMatrix4(this.root.matrixWorld), Rr = new THREE.Vector3(R * 0.55, R * 0.45, -R * 0.55).applyMatrix4(this.root.matrixWorld);
      this.cape.update(dt, L, Rr, new THREE.Vector3(st.vx || 0, st.vy || 0, 0));
    }
  }
  // Arms: idle float, or driven by st.arms = [{x,y,ext,thin}] (local targets relative to root)
  updateArms(dt, st) {
    const R = this.R, t = this.time;
    this.arms.forEach((arm, i) => {
      const s = i === 0 ? -1 : 1, A = this.armState[i], ctl = st.arms?.[i];
      const sh = new THREE.Vector3(s * R * 0.8, -R * 0.12, R * 0.05);
      let tx, ty, tz = R * 0.35;
      if (ctl) { tx = ctl.x; ty = ctl.y; tz = ctl.z ?? tz; A.thin = damp(A.thin, ctl.thin ?? 0, 20, dt); }
      else {
        const wave = A.wave > 0 ? Math.sin(t * 14) * 0.35 * R : 0; A.wave = Math.max(0, A.wave - dt);
        tx = s * R * (1.68 + Math.sin(t * 2.1 + i) * 0.06) + (st.vx || 0) * -0.03; ty = -R * 0.55 + Math.sin(t * 2.4 + i * 1.7) * 0.1 * R + (A.wave > 0 ? R * 0.9 + wave : 0) - (st.vy || 0) * 0.02;
        A.thin = damp(A.thin, 0, 10, dt);
      }
      if (!A.p) A.p = new THREE.Vector3(tx, ty, tz), A.v = new THREE.Vector3();
      if (ctl?.snap) A.p.set(tx, ty, tz);
      // spring follow (elastic)
      const k = ctl?.stiff ?? 220, d = ctl?.damp ?? 16;
      A.v.x += ((tx - A.p.x) * k - A.v.x * d) * dt; A.v.y += ((ty - A.p.y) * k - A.v.y * d) * dt; A.v.z += ((tz - A.p.z) * k - A.v.z * d) * dt;
      A.p.addScaledVector(A.v, dt);
      const mid = sh.clone().lerp(A.p, 0.5); mid.y -= 0.2 * R * (1 - A.thin); mid.x += -A.v.y * 0.004; mid.y += A.v.x * 0.004;
      arm.set(sh, mid, A.p, A.thin);
    });
  }
  setVisible(v) { this.root.visible = v; if (this.cape) this.cape.mesh.visible = v; }
  dispose() { this.root.parent?.remove(this.root); this.cape?.dispose(); this.fur?.material.dispose(); this.mat.dispose(); this.nucleus?.userData.mat?.dispose(); this.gran?.mesh.material.dispose(); }
}
