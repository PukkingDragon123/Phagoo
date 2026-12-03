// Loading screen: a real-time 3D vignette on a pure black void — PHAGOO boxing germs that wander in from both sides —
// plus a plain white loading bar. Uses the game renderer/post stack, so it already looks like the game.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { CellModel } from '../entities/cellModel.js';
import { fleshMaterial, shared } from '../gfx/materials.js';
import { Face, faceDecal } from '../gfx/face.js';
import { clamp, damp, rand, TAU } from '../core/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function withFace(g, r, z, expr = 'angry') { const f = new Face({ size: 384 }); f.set(expr); const d = faceDecal(f, r, 1.5); d.position.z = z; g.add(d); return f; }
const GERMS = {
  virus() {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 4), fleshMaterial({ color: 0x8fd15a, rough: 0.8, wobble: 0.04 })); g.add(body);
    const stalk = fleshMaterial({ color: 0x5e9a3a, rough: 0.8 }), tip = fleshMaterial({ color: 0xff8fb1, rough: 0.7 });
    for (let i = 0; i < 16; i++) { const d = V(rand(-1, 1), rand(-1, 1), rand(-1, 0.35)).normalize(); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.3, 6), stalk); s.position.copy(d).multiplyScalar(0.66); s.quaternion.setFromUnitVectors(V(0, 1, 0), d); g.add(s); const b = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 8), tip); b.position.copy(d).multiplyScalar(0.82); g.add(b); }
    return { g, r: 0.6, face: withFace(g, 0.56, 0) };
  },
  rod() {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.95, 8, 18), fleshMaterial({ color: 0xb07ad8, rough: 0.8, wobble: 0.03 })); body.rotation.z = Math.PI / 2; g.add(body);
    const fl = fleshMaterial({ color: 0x7a4aa8, rough: 0.8 }); for (let i = 0; i < 3; i++) { const pts = []; for (let k = 0; k < 9; k++) pts.push(V(0.75 + k * 0.09, (i - 1) * 0.12 + Math.sin(k * 1.3 + i) * 0.06, 0)); const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.018, 5), fl); g.add(t); }
    return { g, r: 0.75, face: withFace(g, 0.36, 0) };
  },
  staph() {
    const g = new THREE.Group(), m = fleshMaterial({ color: 0xf2b23c, rough: 0.8, wobble: 0.03 });
    for (const [x, y, z] of [[-0.3, 0.25, -0.1], [0.28, 0.27, -0.12], [-0.42, -0.18, -0.15], [0.4, -0.2, -0.1], [0, -0.38, -0.15], [0, 0.02, 0.05]]) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 14), m); b.position.set(x, y, z); g.add(b); }
    return { g, r: 0.65, face: withFace(g, 0.32, 0.06) };
  },
};

export class LoadScene {
  constructor() {
    const sc = (this.scene = engine.scene); this.objs = []; this.t = 0; this.p = 0; this.shown = 0;
    this.prev = { bg: sc.background?.clone?.(), fog: sc.fog?.density, paper: engine.paint?.uniforms.get('uPaper').value, vig: engine.vignette?.darkness };
    if (engine.paint) engine.paint.uniforms.get('uPaper').value = 0; if (engine.vignette) engine.vignette.darkness = 0;
    if (sc.background?.isColor) sc.background.set(0x000000); else sc.background = new THREE.Color(0x000000); if (sc.fog) sc.fog.density = 0;
    engine.hemi.color.set(0xfff0f4); engine.hemi.groundColor.set(0x1a0810); engine.hemi.intensity = 0.7; engine.key.color.set(0xfff0e0); engine.key.intensity = 2.8; engine.rim.color.set(0x9fc8ff); engine.rim.intensity = 2.2;
    const hero = (this.hero = new CellModel({ R: 0.85, face: { teeth: true }, scene: sc, opacity: 0.95, core: 0.5 })); hero.face.set('determined'); this.add(hero.root);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.MeshBasicMaterial({ map: radial(), transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false })); glow.rotation.x = -Math.PI / 2; glow.position.y = -1.25; this.add(glow);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.24; this.add(shadow); this.shadow = shadow;
    this.germs = []; this.bits = []; this.spawnT = 0.6; this.n = 0; this.punch = null; this.happyT = 0;
    engine.rig.follow = null; engine.rig.bounds = null; engine.rig.override = { x: 0, y: 0.5, z: 8.5, lx: 0, ly: 0.1, lz: 0, focus: V(0, 0, 0) }; engine.snapCamera?.(); engine.focusZ = 0;
    // plain bar
    const el = (this.el = document.createElement('div')); el.className = 'loadbar';
    el.innerHTML = '<div class="lbtxt">0%</div><div class="lbtrack"><i></i></div>'; document.body.appendChild(el); this.txt = el.querySelector('.lbtxt'); this.fill = el.querySelector('i');
    this.cover = document.createElement('div'); this.cover.className = 'loadcover'; document.body.appendChild(this.cover);
    this.off = engine.on((dt, raw) => this.update(Math.min(raw, 1 / 20)));
  }
  add(o) { this.scene.add(o); this.objs.push(o); }
  set(v) { this.p = clamp(v); }
  spawn() {
    const k = ['virus', 'rod', 'staph'][this.n % 3], side = this.n++ % 2 ? -1 : 1, G = GERMS[k](); G.g.position.set(side * 6.5, rand(-0.2, 0.5), rand(-0.6, 0.2)); G.g.scale.setScalar(0.85); this.add(G.g);
    this.germs.push({ ...G, k, side, vx: -side * rand(1.5, 2), vy: 0, hop: rand(0, 6), spin: 0, dead: false, t: 0 });
  }
  burst(p, col) { for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.03, 0.07), 0), new THREE.MeshBasicMaterial({ color: i % 3 ? col : 0xffffff, transparent: true, toneMapped: false })); m.position.copy(p); this.add(m); const a = rand(0, TAU), s = rand(2, 5); this.bits.push({ m, v: V(Math.cos(a) * s, Math.sin(a) * s + 2, rand(-1, 2)), t: 0 }); } }
  update(dt) {
    this.t += dt; const t = this.t, H = this.hero; shared.time.value += dt;
    this.shown = damp(this.shown, this.p, 5, dt); if (this.p >= 1) this.shown = Math.min(1, this.shown + dt * 0.8);
    this.txt.textContent = this.shown > 0.995 ? 'Ready' : Math.floor(this.shown * 100) + '%'; this.fill.style.transform = `scaleX(${this.shown})`;
    if ((this.spawnT -= dt) < 0) { this.spawnT = rand(1.3, 1.9); this.spawn(); }
    let arms = [{ x: -1.42, y: -0.45 + Math.sin(t * 2.4) * 0.06, z: 0.35 }, { x: 1.42, y: -0.45 + Math.sin(t * 2.2 + 1) * 0.06, z: 0.35 }], aimX = Math.sin(t * 0.7) * 0.3;
    for (const e of this.germs) {
      e.t += dt; e.face.update(dt); const p = e.g.position;
      if (!e.dead) {
        e.hop += dt * 7; p.x += e.vx * dt; p.y = 0.15 + Math.abs(Math.sin(e.hop)) * 0.35 - 0.2; e.g.rotation.z = Math.sin(e.hop) * 0.15; e.g.rotation.y = e.side > 0 ? -0.35 : 0.35;
        const d = Math.abs(p.x); if (d < 2.6 && !this.punch) { this.punch = { e, t: 0, arm: e.side > 0 ? 1 : 0 }; H.face.set('angry'); }
      } else { e.v.y -= 14 * dt; p.addScaledVector(e.v, dt); e.g.rotation.x += e.spin * dt; e.g.rotation.z += e.spin * 0.7 * dt; }
    }
    if (this.punch) {
      const P = this.punch, e = P.e, s = P.arm ? 1 : -1; P.t += dt; aimX = s * 0.9;
      const u = P.t < 0.14 ? P.t / 0.14 : Math.max(0, 1 - (P.t - 0.22) / 0.3), ex = u * u * (3 - 2 * u);
      arms[P.arm] = { x: s * (1.42 + (Math.abs(e.g.position.x) - 1.42 - 0.3) * ex), y: -0.45 + (e.g.position.y + 0.45) * ex, z: 0.35 + (e.g.position.z - 0.35) * ex * 0.6, thin: ex * 0.4, stiff: 600, damp: 30 };
      if (P.t > 0.13 && !e.dead) { e.dead = true; e.v = V(s * rand(6, 8), rand(5, 7), rand(-3, -1)); e.spin = rand(8, 14); e.face.set(Math.random() < 0.5 ? 'dizzy' : 'shock'); this.burst(e.g.position.clone().add(V(-s * 0.4, 0, 0.3)), e.k === 'virus' ? 0x8fd15a : e.k === 'rod' ? 0xb07ad8 : 0xf2b23c); engine.shake?.(0.25); H.squash(4, Math.PI / 2); this.happyT = 0.9; }
      if (P.t > 0.55) this.punch = null;
    }
    this.happyT -= dt; if (this.happyT > 0) H.face.set('happy'); else if (!this.punch) H.face.set('determined');
    H.root.position.y = Math.sin(t * 1.8) * 0.08; H.update(dt, { vx: Math.sin(t) * 0.3, vy: Math.cos(t * 1.3) * 0.2, aimX, aimY: 0.05, arms });
    this.shadow.scale.setScalar(1 - H.root.position.y * 0.3);
    this.germs = this.germs.filter((e) => { if (Math.abs(e.g.position.x) > 12 || e.g.position.y < -8) { e.g.parent?.remove(e.g); return false; } return true; });
    for (const b of this.bits) { b.t += dt; b.v.y -= 9 * dt; b.m.position.addScaledVector(b.v, dt); b.m.material.opacity = 1 - b.t / 0.9; b.m.rotation.x += dt * 6; }
    this.bits = this.bits.filter((b) => { if (b.t > 0.9) { b.m.parent?.remove(b.m); b.m.material.dispose(); return false; } return true; });
    const o = engine.rig.override; if (o) { o.x = Math.sin(t * 0.21) * 0.6; o.y = 0.5 + Math.sin(t * 0.17) * 0.15; }
  }
  // fade to black, tear the vignette down; caller builds the menu, then reveal()
  done() {
    this.p = 1; return new Promise((res) => {
      const chk = () => { if (this.shown < 0.995) return setTimeout(chk, 60); setTimeout(() => { this.cover.classList.add('on'); this.el.classList.add('out'); setTimeout(() => { this.dispose(); res(); }, 650); }, 250); }; chk();
    });
  }
  reveal() { setTimeout(() => { this.cover.classList.remove('on'); setTimeout(() => this.cover.remove(), 1200); }, 350); }
  dispose() {
    if (engine.paint && this.prev.paper != null) engine.paint.uniforms.get('uPaper').value = this.prev.paper; if (engine.vignette && this.prev.vig != null) engine.vignette.darkness = this.prev.vig;
    this.off?.(); this.off = null; for (const o of this.objs) o.parent?.remove(o); this.objs = []; this.hero.dispose(); this.el.remove();
    if (engine.rig.override) engine.rig.override = null; if (this.scene.fog && this.prev.fog != null) this.scene.fog.density = this.prev.fog;
  }
  kill() { this.dispose(); this.cover.remove(); }
}
let _rad;
function radial() { if (_rad) return _rad; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(120,70,110,0.55)'); r.addColorStop(0.5, 'rgba(60,25,55,0.25)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); _rad = new THREE.CanvasTexture(c); _rad.colorSpace = THREE.SRGBColorSpace; return _rad; }
