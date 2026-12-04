// Title vista (round 4): PHAGOO on a tissue ledge over a colossal river of blood, in a bright, airy blush haze so the
// light-lab menu column reads against it. The ledge emerges from behind the membrane column; the hero stands in the right
// third; the camera drifts slowly and leans a little toward the mouse (parallax); push-in / dive on start.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { Room, THEMES } from '../world/level.js';
import { CellModel } from '../entities/cellModel.js';
import { S } from '../game/state.js';
import { geometryOf, materialOf } from '../gfx/assets.js';
import { upgradeMaterial, tissueMaterial, shared } from '../gfx/materials.js';
import { particles } from '../gfx/particles.js';
import { rand, TAU, damp, ease, clamp, noise3 } from '../core/math.js';

const OFF = 12; // extra open rows below the ledge (the room is lowered by OFF so world coordinates stay put)
function menuMap() {
  // a lone tissue cliff jutting out over a wide open void; generous open margins on every side so no room walls show
  const W = 72, H = 16 + OFF + 16, rows = [];
  for (let y = H - 1; y >= 0; y--) {
    let r = '';
    for (let x = 0; x < W; x++) {
      const yy = y - OFF, top = 11 + Math.sin(x * 0.7) * 0.5 * Math.max(0, Math.min(1, (12 - x) / 4)) - Math.max(0, x - 16) * 0.7;
      const solid = x < 21 && yy < top && (x < 11 || yy >= top - 3.6 + Math.max(0, x - 11) * 0.12);
      r += solid ? '#' : '.';
    }
    rows.push(r);
  }
  return rows.join('\n');
}

export class MenuScene {
  constructor() {
    const scene = (this.scene = engine.scene); this.t = 0; this.objs = [];
    const def = { id: 'menu', theme: 'blood', open: true, openEdges: true, noBackdrop: true, map: menuMap(), flow: [0, 0], rough: 1 };
    const room = (this.room = new Room(def)); room.build(scene); if (room.group) room.group.position.y = -OFF;
    const T = THEMES.blood; scene.fog.color.set(0xf3d8ce); scene.fog.density = 0.0062; scene.background.set(0xf7e5dc);
    engine.hemi.color.set(0xfff4ee); engine.hemi.groundColor.set(0xb05060); engine.key.color.set(0xfff2e8); engine.rim.color.set(0xffd0c4); engine.hemi.intensity = 1.5; engine.key.intensity = 3.0;
    // PHAGOO hero pose
    const m = (this.hero = new CellModel({ R: 0.62, face: { teeth: true, eyeSize: 1.05 }, scene, opacity: 0.9, core: 0.45 }));
    m.addHat('heli'); if (S.flags?.cape) m.addCape(); scene.add(m.root); m.root.position.set(15.25, 12.32, 0.9); m.face.set('determined');
    m.applyLook(S.look); m.setGun(S.loadout?.primary || 'ab_rifle'); m.gunAuto = true; // soldier hero: helmet replaces the heli hat, rifle at the ready
    this.add(m.root);
    // vessel dome far behind
    const dome = new THREE.IcosahedronGeometry(110, 1); const p = dome.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = noise3(v.x * 0.03, v.y * 0.03, v.z * 0.03) * 14 + noise3(v.x * 0.1, v.y * 0.1, v.z * 0.1) * 4; v.multiplyScalar(1 + n / 110); p.setXYZ(i, v.x, v.y, v.z); }
    dome.computeVertexNormals(); const dm = tissueMaterial({ ...T, haze: 0.12 }); dm.side = THREE.BackSide;
    const dmesh = new THREE.Mesh(dome, dm); dmesh.position.set(40, 10, -60); dmesh.scale.set(1.6, 0.7, 1); dmesh.visible = true; scene.add(dmesh); this.add(dmesh); // the bright fog is the backdrop
    // heart glow far away
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: 0xffffff, transparent: true, depthWrite: false, fog: false }));
    glow.position.set(70, 18, -120); glow.scale.setScalar(90); glow.visible = false; scene.add(glow); this.add(glow); this.glow = glow; // no halo in the bright haze
    this.heartLight = new THREE.PointLight(0xff5a40, 0, 200, 1.2); this.heartLight.position.set(40, 20, -40); scene.add(this.heartLight); this.add(this.heartLight);
    const heroLight = new THREE.PointLight(0xffe8f0, 9, 9, 1.6); heroLight.position.set(16.5, 13.6, 3); scene.add(heroLight); this.add(heroLight);
    // colossal blood river
    const geo = geometryOf('rbc', 'rbc', () => new THREE.TorusGeometry(0.5, 0.25, 4, 12)); const src = materialOf('rbc', 'rbc');
    const mat = src ? upgradeMaterial(src, { rough: 0.28, sheen: 0xff7080 }) : new THREE.MeshPhysicalMaterial({ color: 0xc01828, roughness: 0.3, clearcoat: 1 });
    const N = 1100; const inst = (this.river = new THREE.InstancedMesh(geo, mat, N)); inst.frustumCulled = false; scene.add(inst); this.add(inst);
    this.curve = new THREE.CatmullRomCurve3([new THREE.Vector3(130, -8, -150), new THREE.Vector3(72, -2, -75), new THREE.Vector3(44, 2, -32), new THREE.Vector3(33, 4, -8), new THREE.Vector3(31, 5, 8), new THREE.Vector3(36, 6, 32)]);
    this.cells = []; for (let i = 0; i < N; i++) { const a = rand(0, TAU), r = Math.sqrt(Math.random()); this.cells.push({ u: Math.random(), a, r, sp: rand(0.016, 0.024), rx: rand(0, 6), ry: rand(0, 6), vr: rand(-1, 1), s: rand(0.9, 1.4) }); }
    this.dummy = new THREE.Object3D(); this.tmp = new THREE.Vector3(); this.tan = new THREE.Vector3(); this.nrm = new THREE.Vector3(); this.bin = new THREE.Vector3();
    // nearby drifting RBCs in front
    this.near = []; for (let i = 0; i < 26; i++) this.near.push({ x: rand(0, 70), y: rand(3, 26), z: rand(-16, -6), vx: rand(-2.5, -1), rx: rand(0, 6), ry: rand(0, 6) });
    this.nearInst = new THREE.InstancedMesh(geo, mat, this.near.length); this.nearInst.frustumCulled = false; scene.add(this.nearInst); this.add(this.nearInst);
    particles.init(scene);
    // camera
    this.base = { x: 5, y: 14.6, z: 12, lx: 26, ly: 10.2, lz: -24 }; this.push = 0; this.dive = 0; this.par = [0, 0]; window.__menu = this;
    this.onMove = (e) => { this.mouse = [e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5]; }; addEventListener('mousemove', this.onMove); this.mouse = [0, 0];
    engine.rig.follow = null; engine.rig.bounds = null; engine.rig.override = { ...this.base }; engine.snapCamera?.();
    engine.focusZ = 0; this.off = engine.on((dt, raw) => this.update(raw));
  }
  add(o) { this.objs.push(o); }
  update(dt) {
    this.t += dt; const t = this.t; shared.time.value += dt; const bt = (t * 66 / 60) % 1; shared.beat.value = Math.pow(1 - bt, 6) + Math.pow(Math.max(0, 1 - Math.abs(bt - 0.22) * 6), 3) * 0.6;
    const beat = shared.beat.value; this.glow.material.opacity = 0.35 + beat * 0.15; this.glow.scale.setScalar(90 + beat * 8); this.heartLight.intensity = 150 + beat * 250;
    this.room.update?.(dt);
    // hero: cape in the wind, chest out, little hat spin
    const m = this.hero, ay = 0.6 + Math.sin(t * 0.5) * 0.06; m.aim(0.8, ay); m.update(dt, { vx: -0.4 + Math.sin(t * 0.5) * 0.3, vy: 0.2 });
    m.look.rotation.y = -0.32; m.face.lookX = -0.7; // rifle up toward the vista, face turned to the camera
    if (m.cape) { m.root.updateMatrixWorld(); }
    if (Math.random() < dt * 3) m.face.set(Math.random() < 0.15 ? 'smug' : 'determined');
    // river
    const C = this.curve, D = this.dummy;
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i]; c.u = (c.u + c.sp * dt * (1 + this.dive * 6)) % 1; C.getPointAt(c.u, this.tmp); C.getTangentAt(c.u, this.tan);
      this.nrm.set(0, 1, 0).cross(this.tan).normalize(); this.bin.copy(this.tan).cross(this.nrm);
      const R = 4 + (1 - c.u) * 14, wob = Math.sin(t * 0.8 + i) * 0.4;
      D.position.copy(this.tmp).addScaledVector(this.nrm, Math.cos(c.a + t * 0.05) * c.r * R + wob).addScaledVector(this.bin, Math.sin(c.a + t * 0.05) * c.r * R * 0.6);
      c.rx += dt * c.vr * 0.8; c.ry += dt * 0.6; D.rotation.set(c.rx, c.ry, 0); D.scale.setScalar(c.s * 1.2); D.updateMatrix(); this.river.setMatrixAt(i, D.matrix);
    }
    this.river.instanceMatrix.needsUpdate = true;
    this.near.forEach((c, i) => { c.x += c.vx * dt; if (c.x < -6) c.x = 76; c.rx += dt * 0.5; c.ry += dt * 0.3; D.position.set(c.x, c.y + Math.sin(t + i) * 0.3, c.z); D.rotation.set(c.rx, c.ry, 0); D.scale.setScalar(1); D.updateMatrix(); this.nearInst.setMatrixAt(i, D.matrix); });
    this.nearInst.instanceMatrix.needsUpdate = true;
    // slow cinematic camera; push-in / dive on start
    const o = engine.rig.override; if (!o) return;
    const p = ease.inOut(clamp(this.push)), d = ease.in(clamp(this.dive));
    const B = this.base, M = this.par; M[0] = damp(M[0], this.mouse[0], 2.5, dt); M[1] = damp(M[1], this.mouse[1], 2.5, dt);
    o.x = B.x + Math.sin(t * 0.11) * 0.9 + M[0] * 1.6 + p * 6 + d * 22; o.y = B.y + Math.sin(t * 0.17) * 0.35 - M[1] * 0.9 - p * 1.2 - d * 14; o.z = B.z + Math.sin(t * 0.07) * 0.8 - p * 6.5 - d * 20;
    o.lx = B.lx + Math.sin(t * 0.09) * 3 - p * 14 + d * 20; o.ly = B.ly + p * 4 - d * 16; o.lz = B.lz + p * 25 - d * 10;
    o.focus = new THREE.Vector3(15.4, 11.9, 0.4);
  }
  dispose() {
    this.off(); removeEventListener('mousemove', this.onMove); for (const o of this.objs) { o.parent?.remove(o); } this.hero.dispose(); this.room.dispose(engine.scene); particles.clear();
    engine.rig.override = null;
  }
}
let _glow;
function glowTex() {
  if (_glow) return _glow; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(255,200,180,0.6)'); gr.addColorStop(0.5, 'rgba(255,80,60,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); _glow = new THREE.CanvasTexture(c); _glow.colorSpace = THREE.SRGBColorSpace; return _glow;
}
