// Diegetic 3D HUD: no bars. A live 3D PHAGOO bust (top-left) IS your health — it darkens like a wilting heart as HP drains,
// sweats, trembles, gets a shield bubble, orbits EXP granules and juggles the glucose sugar cube. Abilities and base
// actions are floating translucent cells (bottom-left / bottom-right) with tiny 3D models inside; cooldown = murky fluid draining.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { CellModel } from '../entities/cellModel.js';
import { cellMaterial } from '../gfx/materials.js';
import { neutroGeo, paintedMembrane } from '../gfx/neutrophil.js';
import { part } from '../gfx/assets.js';
import { buildIconModel } from './icons3d.js';
import { S, slots, expFor } from '../game/state.js';
import { MUTATIONS } from '../game/data.js';
import { clamp, damp, lerp, TAU } from '../core/math.js';

const INK = '#2a1424';
const STOMACH_COL = { staph: 0xf2b23c, rod: 0xb07ad8, virus: 0x8fd15a, spirochete: 0x6ec3ff, crab: 0xff7a5a, cancer: 0x6a3a7a };

// ---------- ink outline (inverted hull) ----------
function outlineMat(thick = 0.05) {
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide, toneMapped: false });
  m.onBeforeCompile = (s) => { s.uniforms.uThick = { value: thick }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uThick;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uThick;'); };
  m.customProgramCacheKey = () => 'inkhull' + thick; return m;
}
function addOutline(mesh, thick) { const o = new THREE.Mesh(mesh.geometry, outlineMat(thick)); o.renderOrder = -1; mesh.add(o); return o; }

// ---------- pixel labels: text rasterised at 1/4 res, alpha-thresholded, 1px hard outline, nearest-filtered ----------
const PXK = 4;
class Label {
  constructor({ w = 256, h = 128, size = 64, tag = true } = {}) {
    this.c = document.createElement('canvas'); this.c.width = Math.round(w / PXK); this.c.height = Math.round(h / PXK); this.g = this.c.getContext('2d', { willReadFrequently: true }); this.o = { size, tag };
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.magFilter = THREE.NearestFilter; this.tex.minFilter = THREE.NearestFilter; this.tex.generateMipmaps = false;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, alphaTest: 0.5, depthTest: false, depthWrite: false, toneMapped: false })); this.sprite.renderOrder = 20; this.text = null; this.aspect = w / h;
  }
  set(text, force) {
    if (text === this.text && !force) return; this.text = text; const g = this.g, W = this.c.width, H = this.c.height, o = this.o; g.clearRect(0, 0, W, H); if (text === '' || text == null) { this.tex.needsUpdate = true; return; }
    const fs = Math.max(6, Math.round(o.size / PXK)); g.font = `700 ${fs}px 'Pixelify Sans', monospace`; g.textAlign = 'center'; g.textBaseline = 'middle'; const tw = Math.ceil(g.measureText(text).width);
    if (o.tag) { const pw = Math.min(W - 2, tw + 6), ph = Math.min(H - 2, fs + 4), x = Math.round((W - pw) / 2), y = Math.round((H - ph) / 2); g.fillStyle = '#000'; g.fillRect(x + 1, y, pw - 2, ph); g.fillRect(x, y + 1, pw, ph - 2); g.fillStyle = '#fff'; g.fillRect(x + 1, y + 1, pw - 2, ph - 2); g.fillStyle = '#111'; g.fillText(text, W / 2, H / 2 + 1); }
    else { g.fillStyle = '#fff'; g.fillText(text, W / 2, H / 2 + 1); }
    // binarise + 1px black outline around the glyphs
    const id = g.getImageData(0, 0, W, H), d = id.data, on = new Uint8Array(W * H);
    for (let k = 0; k < W * H; k++) { const a = d[k * 4 + 3]; if (a > 110) { on[k] = 1; d[k * 4 + 3] = 255; const l = d[k * 4] > 127 ? 255 : 17; d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = l; } else d[k * 4 + 3] = 0; }
    if (!o.tag) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (on[k]) continue; let n = 0; for (let dy = -1; dy <= 1 && !n; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < W && Y < H && on[Y * W + X]) { n = 1; break; } } if (n) { d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = 0; d[k * 4 + 3] = 255; } }
    g.putImageData(id, 0, 0); this.tex.needsUpdate = true;
  }
  size(h) { this.sprite.scale.set(h * this.aspect, h, 1); }
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

// ---------- murky cooldown fluid ----------
function murkMat() {
  const u = { uLevel: { value: 0 }, uTime: { value: 0 } };
  const m = new THREE.MeshBasicMaterial({ color: 0x3a1236, transparent: true, opacity: 0.82, depthWrite: false, toneMapped: false });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vP; uniform float uLevel, uTime;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float lv = uLevel * 2.0 - 1.0 + sin(vP.x * 7.0 + uTime * 3.0) * 0.05 + sin(vP.z * 5.0 - uTime * 2.0) * 0.04;
        if (vP.y > lv || uLevel < 0.005) discard;
        float top = smoothstep(lv - 0.12, lv, vP.y); gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.62, 0.36, 0.62), top * 0.7);
        gl_FragColor.a *= 0.75 + top * 0.25;`);
  };
  m.userData.u = u; return m;
}

// ---------- a floating translucent cell holding a tiny 3D model ----------
class Bubble {
  constructor(hud, key, { small = false } = {}) {
    this.hud = hud; this.g = new THREE.Group(); hud.scene.add(this.g); this.small = small;
    this.mat = cellMaterial({ color: 0xfbf7ff, sheen: 0xc9b8ff, opacity: 0.34, core: 0.05, wobble: 0.05, map: paintedMembrane(), rough: 0.75 });
    this.mem = new THREE.Mesh(neutroGeo(), this.mat); this.mem.renderOrder = 6; this.g.add(this.mem); this.mat.userData.u.uInkRim.value = 1;
    this.murk = new THREE.Mesh(new THREE.SphereGeometry(0.93, 10, 7), murkMat()); this.murk.renderOrder = 5; this.g.add(this.murk); this.mu = this.murk.material.userData.u;
    this.inner = new THREE.Group(); this.g.add(this.inner);
    this.key = new Label({ w: 192, h: 96, size: 54 }); this.key.set(key); this.g.add(this.key.sprite);
    this.num = new Label({ w: 192, h: 128, size: 92, tag: false }); this.g.add(this.num.sprite);
    this.name = null; this.model = null; this.base = [0, 0]; this.sq = 1; this.sqv = 0; this.t = Math.random() * 10; this.fT = Math.random(); this.r = 1; this.ph = Math.random() * 6;
  }
  setModel(name) {
    if (name === this.name) return; this.name = name; this.inner.clear(); this.model = null; this.wrap = null; if (!name) return;
    const m = buildIconModel(name); if (!m) return; m.frame?.(0); m.root.updateMatrixWorld(true);
    const box = new THREE.Box3(), tb = new THREE.Box3(); m.root.traverse((o) => { if (!o.isMesh || o.isSprite || o.material?.blending === THREE.AdditiveBlending || o.material?.side === THREE.BackSide) return; o.geometry.computeBoundingBox?.(); if (!o.geometry.boundingBox) return; tb.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); box.union(tb); });
    const sph = (box.isEmpty() ? new THREE.Box3().setFromObject(m.root) : box).getBoundingSphere(new THREE.Sphere()); const k = 0.8 / Math.max(0.01, sph.radius);
    m.root.position.sub(sph.center).multiplyScalar(1); const wrap = new THREE.Group(); wrap.add(m.root); wrap.scale.setScalar(k); wrap.rotation.y = -0.25; this.inner.add(wrap); this.model = m; this.wrap = wrap;
    m.root.traverse((o) => { if (o.isMesh) o.renderOrder = 3; if (o.isLight) o.intensity *= 0.3; });
  }
  poke(a = 1) { this.sqv -= 5 * a; }
  pop() { this.sqv += 7; this.hud.burst(this.g.position, this.r, 8); }
  layout(x, y, r) { this.base = [x, y]; this.r = r; const ks = this.small ? 0.95 : 0.7; this.key.sprite.scale.set(ks * this.key.aspect, ks, 1); this.key.sprite.position.set(-0.72, -0.8, 1); this.num.sprite.scale.set(0.9 * this.num.aspect, 0.9, 1); this.num.sprite.position.set(0, 0, 1.2); }
  update(dt, { level = 0, num = '', active = false, dim = false, tint = 0 } = {}) {
    this.t += dt; this.sqv += ((1 - this.sq) * 220 - this.sqv * 11) * dt; this.sq += this.sqv * dt; const s = clamp(this.sq, 0.6, 1.5);
    const bob = Math.sin(this.t * 1.6 + this.ph) * this.r * 0.06; this.g.position.set(this.base[0], this.base[1] + bob, 0);
    this.g.scale.set(this.r / Math.sqrt(s), this.r * s, this.r / Math.sqrt(s)); this.g.rotation.z = Math.sin(this.t * 0.9 + this.ph) * 0.08;
    this.mat.userData.u.uTime.value += dt; this.mu.uTime.value += dt; this.mu.uLevel.value = damp(this.mu.uLevel.value, level, 14, dt);
    const u = this.mat.userData.u; u.uGlow.value = damp(u.uGlow.value, active ? 0.8 : 0, 10, dt); u.uGlowC.value.set(0xfff0a0); u.uTintA.value = damp(u.uTintA.value, dim ? 0.8 : tint, 6, dt); u.uTintC.value.setRGB(0.3, 0.2, 0.32);
    this.num.set(num);
    if (this.wrap) { this.wrap.rotation.y = -0.25 + Math.sin(this.t * 0.7 + this.ph) * 0.35; this.fT += dt; if (this.fT > (active ? 1 / 12 : 1 / 5)) { this.fT = 0; this.model?.frame?.((this.t * 0.35) % 1); } }
  }
}

export class Hud3D {
  constructor(hud) {
    this.hud = hud; this.game = hud.game; this.enabled = true; this.t = 0;
    const sc = (this.scene = new THREE.Scene()); this.cam = new THREE.PerspectiveCamera(20, innerWidth / innerHeight, 0.1, 100); this.cam.position.set(0, 0, 30);
    sc.add(new THREE.HemisphereLight(0xfff4f8, 0x503048, 1.5)); const k = new THREE.DirectionalLight(0xfff2e6, 2.4); k.position.set(-4, 6, 8); sc.add(k); const r = new THREE.DirectionalLight(0xffa0c0, 1.6); r.position.set(5, -2, -4); sc.add(r);
    sc.environment = engine.scene.environment;
    // vital blob
    const m = (this.blob = new CellModel({ R: 1, face: { teeth: true, eyeSize: 1.25 }, faceSpan: 1.95, scene: sc, opacity: 0.94, core: 0.5, arms: true })); sc.add(m.root); m.u.uInkRim.value = 1;
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.42, 10, 7), cellMaterial({ color: 0xdff6ff, sheen: 0x9fe8ff, opacity: 0.5, core: 0.08, wobble: 0.05 })); this.shield.renderOrder = 8; m.root.add(this.shield); this.shU = this.shield.material.userData.u; this.shU.uGlowC.value.set(0x9fe8ff); this.shU.uGlow.value = 0.25;
    this.beads = []; const bg = new THREE.SphereGeometry(0.085, 10, 7); const BC = [0x9a62d8, 0xf07fb8, 0xc6d860, 0xe6c050, 0x6ec3ff];
    for (let i = 0; i < 10; i++) { const b = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: BC[i % 5], roughness: 0.6, emissive: BC[i % 5], emissiveIntensity: 0 })); addOutline(b, 0.03); m.root.add(b); this.beads.push(b); }
    const cube = part('glucose_block', 'glucose_block', () => new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xfff6e0 }))); cube.scale.setScalar(0.2); this.cube = new THREE.Group(); this.cube.add(cube); { const ms = []; cube.traverse((o) => o.isMesh && ms.push(o)); ms.forEach((o) => addOutline(o, 0.06)); } m.arms[1]?.hold.add(this.cube); this.cube.position.set(0.05, 0.15, 0.1);
    this.lv = new Label({ w: 256, h: 128, size: 58 }); sc.add(this.lv.sprite);
    this.glu = new Label({ w: 320, h: 128, size: 76, tag: false, col: '#fffaf0' }); sc.add(this.glu.sprite);
    this.stom = []; this.gluShown = S.glucose; this.lastHp = 1; this.hit = 0; this.toss = 0; this.wave = 0; this.dark = 0;
    // ability + base cells
    this.act = ['Q', '2', '3'].map((k) => new Bubble(this, k)); this.pas = [0, 1, 2].map(() => new Bubble(this, '', { small: true }));
    this.base = [['punch', 'LMB'], ['stretch_punch', 'RMB'], ['shield', 'R'], ['spin_push', 'SPC'], ['swim_boost', 'SHF'], ['engulf', 'E']].map(([n, k]) => { const b = new Bubble(this, k, { small: true }); b.setModel(n); return b; });
    this.sparks = []; this.sparkGeo = new THREE.TetrahedronGeometry(0.12);
    document.fonts?.load("700 16px 'Pixelify Sans'").then(() => { for (const L of [this.lv, this.glu, ...this.act.map((b) => b.key), ...this.base.map((b) => b.key)]) L.set(L.text, true); }).catch(() => {});
    this.sync(); this.layout();
  }
  // equipped mutations → cell contents
  sync() {
    const sl = slots();
    this.act.forEach((b, i) => { const id = S.equipped.active[i], locked = i >= sl.active; b.locked = locked; b.id = locked ? null : id; b.setModel(locked ? 'slot_locked' : id ? MUTATIONS[id]?.icon : null); });
    this.pas.forEach((b, i) => { const id = S.equipped.passive[i], locked = i >= sl.passive; b.locked = locked; b.setModel(locked ? 'slot_locked' : id ? MUTATIONS[id]?.icon : null); });
  }
  layout() {
    const W = innerWidth, H = innerHeight; this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); const u = (2 * 30 * Math.tan((10 * Math.PI) / 180)) / H, k = clamp(H / 760, 0.7, 1.6);
    const P = (x, y) => [(x - W / 2) * u, (H / 2 - y) * u]; this.u = u; this.k = k;
    const [bx, by] = P(140 * k, 124 * k); this.blobPos = new THREE.Vector3(bx, by, 0); this.blobR = 64 * k * u;
    const A = [[78, 92], [170, 104], [258, 86]]; this.act.forEach((b, i) => { const [x, y] = P(A[i][0] * k, H - A[i][1] * k); b.layout(x, y, 40 * k * u); });
    const Q = [[52, 182], [104, 196], [156, 186]]; this.pas.forEach((b, i) => { const [x, y] = P(Q[i][0] * k, H - Q[i][1] * k); b.layout(x, y, 22 * k * u); });
    this.base.forEach((b, i) => { const [x, y] = P(W - (52 + i * 62) * k, H - (64 + Math.sin(i * 1.1) * 14 + (i % 2) * 18) * k); b.layout(x, y, 27 * k * u); });
  }
  burst(pos, r, n = 10, col = [0xffd84a, 0xff8fb1, 0x8fd15a, 0x6ec3ff, 0xfffaf0]) {
    for (let i = 0; i < n; i++) { const m = new THREE.Mesh(this.sparkGeo, new THREE.MeshBasicMaterial({ color: col[i % col.length], toneMapped: false, transparent: true })); m.position.copy(pos); m.renderOrder = 15; const a = (i / n) * TAU + Math.random() * 0.5, sp = r * (3 + Math.random() * 3); this.scene.add(m); m.scale.setScalar(r * 1.2); this.sparks.push({ m, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + r * 2, t: 0, vr: Math.random() * 10 - 5 }); }
  }
  update(dt) {
    const P = this.game.player; if (!P) return; this.t += dt; const t = this.t;
    if (this._w !== innerWidth || this._h !== innerHeight) { this._w = innerWidth; this._h = innerHeight; this.layout(); }
    const m = this.blob, pm = P.model, hp = clamp(P.hp / P.maxHp), R = this.blobR;
    // hat mirror
    if (pm.acc.hat && !m.acc.hat) m.addHat('heli'); if (!pm.acc.hat && m.acc.hat) { m.acc.hat.parent?.remove(m.acc.hat); m.acc.hat = null; } m.propBroken = pm.propBroken;
    // damage / heal reactions
    if (hp < this.lastHp - 0.002) { this.hit = 1; m.flash = 1; m.squash(-6); this.burst(this.blobPos.clone().add(new THREE.Vector3(R * 0.6, -R * 0.3, 0)), R * 0.12, 6, [0x2a1424, 0x5a2a50, 0x3a1236]); }
    else if (hp > this.lastHp + 0.01) { m.squash(5); this.burst(this.blobPos, R * 0.12, 10, [0xfffaf0, 0xff8fb1, 0x8fd15a]); }
    this.lastHp = hp; this.hit = Math.max(0, this.hit - dt * 2.5);
    this.dark = damp(this.dark, 1 - hp, 3, dt); m.u.uTintC.value.setRGB(0.22, 0.13, 0.28); m.u.uTintA.value = Math.max(this.dark * 0.95, P.model.u.uTintA.value);
    const low = hp < 0.3, beat = low ? Math.pow(Math.max(0, Math.sin(t * (hp < 0.15 ? 11 : 7))), 6) : 0; m.u.uGlowC.value.set(0xff3050); m.u.uGlow.value = beat * 0.7;
    // face: mirror PHAGOO's action faces, otherwise mood follows HP
    const tgt = pm.face.target, SPECIAL = ['eat', 'yum', 'hurt', 'shock', 'joy', 'laugh', 'flex', 'angry', 'dizzy', 'love', 'smug', 'evil'];
    m.face.set(this.hit > 0.4 ? 'hurt' : SPECIAL.includes(tgt) ? tgt : hp > 0.7 ? 'neutral' : hp > 0.45 ? 'determined' : hp > 0.2 ? 'sad' : 'cry'); m.face.talk = pm.face.talk;
    // glucose: toss the sugar cube and count up
    if (this.gluShown !== S.glucose) { if (S.glucose > this.gluShown && this.toss <= 0) this.toss = 1; this.gluShown += Math.sign(S.glucose - this.gluShown) * Math.max(1, Math.floor(Math.abs(S.glucose - this.gluShown) * 0.2)); }
    this.toss = Math.max(0, this.toss - dt * 2.2); const tu = 1 - this.toss, toss = this.toss > 0 ? Math.sin(tu * Math.PI) : 0;
    this.cube.rotation.set(t * 0.6 + toss * 9, t * 0.8, toss * 4); this.cube.position.y = 0.15 + toss * 1.1;
    // level-up wave
    if (S.level !== this._lv) { if (this._lv != null) { this.wave = 2; this.burst(this.blobPos, R * 0.15, 14); } this._lv = S.level; this.lv.set('Lv ' + S.level); }
    this.wave = Math.max(0, this.wave - dt);
    const shake = this.hit * R * 0.12 + (hp < 0.15 ? R * 0.02 : 0);
    m.root.position.set(this.blobPos.x + Math.sin(t * 55) * shake, this.blobPos.y + Math.sin(t * 1.6) * R * 0.05, 0); m.root.scale.setScalar(R * (1 + beat * 0.06)); m.root.rotation.set(0, 0.12 + Math.sin(t * 0.6) * 0.08, Math.sin(t * 0.9) * 0.05);
    m.update(dt, { vx: Math.sin(t * 0.8) * 0.3, vy: Math.cos(t) * 0.2, aimX: 0.1 + (this.lookAt?.[0] ?? 0), aimY: this.lookAt?.[1] ?? 0, arms: [{ x: this.wave > 0 ? -1.2 : -1.25, y: this.wave > 0 ? 0.9 + Math.sin(t * 16) * 0.3 : -0.45 + Math.sin(t * 2) * 0.05, z: 0.3 }, { x: 1.3, y: -0.5 + toss * 0.4, z: 0.45 }] });
    this.lookAt = this.lookAt && (this.lookT -= dt) > 0 ? this.lookAt : null;
    // shield bubble
    const sv = P.shield.broken ? 0 : clamp(P.shield.val / P.st.shieldMax); this.shield.visible = sv > 0.02; this.shU.uOpacity.value = P.shield.up ? 0.2 + sv * 0.3 : 0.06 + sv * 0.1; this.shield.scale.setScalar(0.9 + sv * 0.12 + (P.shield.up ? Math.sin(t * 12) * 0.02 : 0)); this.shU.uGlow.value = P.shield.up ? 0.7 : 0.2; this.shU.uTime.value += dt;
    if (P.shield.broken && !this._broke) this.burst(this.blobPos, R * 0.14, 12, [0x9fe8ff, 0xe8fbff]); this._broke = P.shield.broken;
    // exp beads orbit
    const ef = clamp(S.exp / expFor(S.level)), lit = Math.floor(ef * 10 + 1e-6);
    this.beads.forEach((b, i) => { const a = (i / 10) * TAU + t * 0.5; b.position.set(Math.cos(a) * 1.55, Math.sin(a) * 0.38 - 0.1, Math.sin(a) * 0.9); const on = i < lit; b.material.color.set(on ? b.material.emissive : 0x8a7a90); b.material.emissiveIntensity = on ? 0.35 + Math.sin(t * 4 + i) * 0.15 : 0; b.scale.setScalar(on ? 1 : 0.7); });
    // stomach contents float inside the body
    const st = P.stomach || [];
    while (this.stom.length < st.length) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.2, 1), new THREE.MeshStandardMaterial({ roughness: 0.7 })); m.stomach.add(s); this.stom.push(s); }
    this.stom.forEach((s, i) => { const it = st[i]; s.visible = !!it; if (!it) return; s.material.color.set(STOMACH_COL[it.e.type] ?? 0x9fd060); const p = clamp(it.t / it.dur); s.scale.setScalar(1.1 * (1 - p * 0.8)); s.position.set(Math.cos(t * 0.8 + i * 2) * 0.35, -0.3 + Math.sin(t + i) * 0.12, -0.1); s.rotation.set(t + i, t * 0.7, 0); });
    // labels
    this.lv.size(R * 0.55); this.lv.sprite.position.set(this.blobPos.x + R * 0.95, this.blobPos.y - R * 0.95, 4);
    this.glu.set(String(this.gluShown)); this.glu.size(R * 0.62 * (1 + toss * 0.3)); this.glu.sprite.position.set(this.blobPos.x + R * 2.6, this.blobPos.y - R * 0.2 + toss * R * 0.3, 4);
    // ability cells
    this.act.forEach((b, i) => {
      const id = b.id, left = id ? P.cds[id] || 0 : 0, max = id ? MUTATIONS[id].cd || 1 : 1, lvl = id ? clamp(left / max) : 0;
      if (id && left <= 0 && b.wasCd) { b.pop(); this.lookAt = [-0.9, -0.8]; this.lookT = 1; } b.wasCd = left > 0;
      b.update(dt, { level: lvl, num: left > 0.05 ? (left < 1 ? left.toFixed(1) : String(Math.ceil(left))) : '', active: id === 'bulk_up' && P.bulkT > 0, dim: b.locked, tint: id ? 0 : 0.25 });
    });
    this.pas.forEach((b) => b.update(dt, { dim: b.locked, tint: b.name ? 0 : 0.25 }));
    const B = this.base, sh = input.key('ShiftLeft') || input.key('ShiftRight');
    const press = [input.mouse.lp, input.mouse.rp, input.hit('KeyR'), input.hit('Space'), false, input.hit('KeyE')]; press.forEach((p, i) => p && B[i].poke());
    B[0].update(dt, { active: !!P.punch && !P.punch.heavy });
    B[1].update(dt, { active: P.charging, level: P.charging ? 1 - clamp(P.charge) : 0 });
    B[2].update(dt, { active: P.shield.up, level: P.shield.broken ? 1 : 0, dim: P.shield.broken });
    B[3].update(dt, { active: P.spinning, level: P.spinning ? 1 - clamp(P.spinC) : 0, dim: P.bulkT > 0 });
    B[4].update(dt, { active: sh }); B[5].update(dt, { active: !!P.engulf });
    // sparks
    for (const s of this.sparks) { s.t += dt; s.vy -= this.blobR * 9 * dt; s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.rotation.z += s.vr * dt; s.m.rotation.x += s.vr * dt; s.m.material.opacity = 1 - s.t / 0.8; }
    this.sparks = this.sparks.filter((s) => { if (s.t > 0.8) { s.m.parent?.remove(s.m); s.m.material.dispose(); return false; } return true; });
  }
  render(renderer) {
    if (!this.enabled) return; const ac = renderer.autoClear; renderer.autoClear = false; renderer.clearDepth(); renderer.render(this.scene, this.cam); renderer.autoClear = ac;
  }
  dispose() { this.blob.dispose(); this.scene.clear(); }
}
