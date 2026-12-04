// Loading screen: a real-time 3D vignette on a pure black void — PHAGOO boxing germs that wander in from both sides —
// plus a lab boot terminal (typed log + segmented progress bar). Uses the game renderer/post stack.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { CellModel } from '../entities/cellModel.js';
import { fleshMaterial, shared, glowMat } from '../gfx/materials.js';
import { enemyHat, matSet } from '../gfx/gear.js';
import { S } from '../game/state.js';
import { WEAPONS } from '../game/arsenal.js';
import { Face, faceDecal } from '../gfx/face.js';
import { clamp, damp, rand, TAU } from '../core/math.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SEGS = 24;
const BOOT = [[0, 'PHG-OS 2.0  IMMUNE RESPONSE UNIT MK.II'], [0, 'MEMBRANE INTEGRITY ......... OK'], [0.15, 'NUCLEUS / GENOME MAP ....... OK'], [0.3, 'ATP RESERVES ............... OK'],
  [0.45, 'ARSENAL / MAGAZINES ........ OK'], [0.6, 'TISSUE GEOMETRY ............ OK'], [0.75, 'PATHOGEN DATABASE .......... OK'], [0.9, 'HOST BODY LINK ............. OK']];
function withFace(g, r, z, expr = 'angry') { const f = new Face({ size: 384 }); f.set(expr); const d = faceDecal(f, r, 1.5); d.position.z = z; g.add(d); return f; }
// enemy-army headgear (unit-sphere gear scaled to the germ)
function hat(g, kind, r, color, at = [0, 0, 0]) { const h = enemyHat(kind, matSet(), { color }); h.scale.setScalar(r); h.position.set(...at); g.add(h); return h; }
const GERMS = {
  virus() {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 1), fleshMaterial({ color: 0x8fd15a, rough: 0.8, wobble: 0.04 })); g.add(body);
    const stalk = fleshMaterial({ color: 0x5e9a3a, rough: 0.8 }), tip = fleshMaterial({ color: 0xff8fb1, rough: 0.7 });
    for (let i = 0; i < 16; i++) { const d = V(rand(-1, 1), rand(-1, 1), rand(-1, 0.35)).normalize(); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.3, 6), stalk); s.position.copy(d).multiplyScalar(0.66); s.quaternion.setFromUnitVectors(V(0, 1, 0), d); g.add(s); const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.075, 0), tip); b.position.copy(d).multiplyScalar(0.82); g.add(b); }
    hat(g, 'spike', 0.6, 0x4a5a3a);
    return { g, r: 0.6, face: withFace(g, 0.56, 0) };
  },
  rod() {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.95, 2, 6), fleshMaterial({ color: 0xb07ad8, rough: 0.8, wobble: 0.03 })); body.rotation.z = Math.PI / 2; g.add(body);
    const fl = fleshMaterial({ color: 0x7a4aa8, rough: 0.8 }); for (let i = 0; i < 3; i++) { const pts = []; for (let k = 0; k < 9; k++) pts.push(V(0.75 + k * 0.09, (i - 1) * 0.12 + Math.sin(k * 1.3 + i) * 0.06, 0)); const t = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.018, 5), fl); g.add(t); }
    hat(g, 'beret', 0.4, 0x3a1626);
    return { g, r: 0.75, face: withFace(g, 0.36, 0) };
  },
  staph() {
    const g = new THREE.Group(), m = fleshMaterial({ color: 0xf2b23c, rough: 0.8, wobble: 0.03 });
    for (const [x, y, z] of [[-0.3, 0.25, -0.1], [0.28, 0.27, -0.12], [-0.42, -0.18, -0.15], [0.4, -0.2, -0.1], [0, -0.38, -0.15], [0, 0.02, 0.05]]) { const b = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 1), m); b.position.set(x, y, z); g.add(b); }
    hat(g, 'helmet', 0.36, 0x6a5a3a, [0, 0.06, 0.06]);
    return { g, r: 0.65, face: withFace(g, 0.32, 0.06) };
  },
};

export class LoadScene {
  constructor() {
    const sc = (this.scene = engine.scene); this.objs = []; this.t = 0; this.p = 0; this.shown = 0;
    this.prev = { bg: sc.background?.clone?.(), fog: sc.fog?.density, paper: engine.paint?.uniforms.get('uPaper').value, vig: engine.vignette?.darkness };
    if (engine.vignette) engine.vignette.darkness = 0;
    if (sc.background?.isColor) sc.background.set(0x1a0608); else sc.background = new THREE.Color(0x1a0608); if (sc.fog) sc.fog.density = 0;
    engine.hemi.color.set(0xfff0f4); engine.hemi.groundColor.set(0x1a0810); engine.hemi.intensity = 0.7; engine.key.color.set(0xfff0e0); engine.key.intensity = 2.8; engine.rim.color.set(0xff8a60); engine.rim.intensity = 2.2;
    const hero = (this.hero = new CellModel({ R: 0.85, face: { teeth: true }, scene: sc, opacity: 0.95, core: 0.5 })); hero.face.set('determined'); this.add(hero.root);
    hero.applyLook(S.look); this.gunId = S.loadout?.primary || 'ab_rifle'; hero.setGun(this.gunId); hero.gunAuto = true; hero.dropMags = true;
    this.fireT = 0; this.shots = 0; this.reloadT = -1; this.bullets = []; this.aim = V(1, 0, 0);
    const glow = new THREE.Mesh(new THREE.CircleGeometry(3.2, 10), new THREE.MeshBasicMaterial({ map: radial(), transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false })); glow.rotation.x = -Math.PI / 2; glow.position.y = -1.25; this.add(glow);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 10), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false })); shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.24; this.add(shadow); this.shadow = shadow;
    this.germs = []; this.bits = []; this.spawnT = 0.6; this.n = 0; this.punch = null; this.happyT = 0;
    engine.rig.follow = null; engine.rig.bounds = null; engine.rig.override = { x: 0, y: 0.5, z: 8.5, lx: 0, ly: 0.1, lz: 0, focus: V(0, 0, 0) }; engine.snapCamera?.(); engine.focusZ = 0;
    // boot terminal: log lines appear as loading advances, segmented bar + percent counter
    const el = (this.el = document.createElement('div')); el.className = 'loadbar';
    el.innerHTML = `<pre class="lblog"></pre><div class="lbrow"><span class="lbtrack">${'<i></i>'.repeat(SEGS)}</span><b class="lbtxt">000</b></div>`; document.body.appendChild(el);
    this.log = el.querySelector('.lblog'); this.txt = el.querySelector('.lbtxt'); this.segs = [...el.querySelectorAll('.lbtrack i')]; this.lit = -1; this.lines = -1;
    this.cover = document.createElement('div'); this.cover.className = 'loadcover'; document.body.appendChild(this.cover);
    this.off = engine.on((dt, raw) => this.update(Math.min(raw, 1 / 20)));
  }
  add(o) { this.scene.add(o); this.objs.push(o); }
  set(v) { this.p = clamp(v); }
  spawn() {
    const k = ['virus', 'rod', 'staph'][this.n % 3], side = this.n++ % 2 ? -1 : 1, G = GERMS[k](); G.g.position.set(side * 6.5, rand(-0.2, 0.5), rand(-0.6, 0.2)); G.g.scale.setScalar(0.85); this.add(G.g);
    this.germs.push({ ...G, k, side, vx: -side * rand(1.5, 2), vy: 0, hop: rand(0, 6), spin: 0, dead: false, t: 0 });
  }
  knockOut(e, s, punched = false) {
    e.dead = true; e.v = V(s * rand(6, 8), rand(5, 7), rand(-3, -1)); e.spin = rand(8, 14); e.face.set(Math.random() < 0.5 ? 'dizzy' : 'shock');
    this.burst(e.g.position.clone().add(V(-s * 0.4, 0, 0.3)), e.k === 'virus' ? 0x8fd15a : e.k === 'rod' ? 0xb07ad8 : 0xf2b23c); engine.shake?.(punched ? 0.25 : 0.15); if (punched) this.hero.squash(4, Math.PI / 2); this.happyT = 0.9;
  }
  burst(p, col, n = 14) { for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rand(0.03, 0.07), 0), new THREE.MeshBasicMaterial({ color: i % 3 ? col : 0xffffff, transparent: true, toneMapped: false })); m.position.copy(p); this.add(m); const a = rand(0, TAU), s = rand(2, 5); this.bits.push({ m, v: V(Math.cos(a) * s, Math.sin(a) * s + 2, rand(-1, 2)), t: 0 }); } }
  update(dt) {
    this.t += dt; const t = this.t, H = this.hero; shared.time.value += dt;
    this.shown = damp(this.shown, this.p, 5, dt); if (this.p >= 1) this.shown = Math.min(1, this.shown + dt * 0.8);
    const pc = Math.floor(this.shown * 100 + 1e-6), lit = Math.floor(this.shown * SEGS + 1e-6); this.txt.textContent = String(pc).padStart(3, '0');
    if (lit !== this.lit) { this.lit = lit; this.segs.forEach((s, i) => s.classList.toggle('on', i < lit)); }
    const nl = BOOT.filter(([at]) => this.shown >= at).length, cur = Math.floor(t * 2.5) % 2 ? '_' : ' '; if (nl !== this.lines || this.curC !== cur) { this.lines = nl; this.curC = cur; this.log.textContent = BOOT.slice(0, nl).map(([, l]) => l).join('\n') + (this.shown > 0.995 ? '\n> READY ' : '\n> ') + cur; }
    if ((this.spawnT -= dt) < 0) { this.spawnT = rand(1.3, 1.9); this.spawn(); }
    // soldier AI: shoot germs at range, punch the ones that get close (hand flies out, gun stays in the other hand)
    const arms = [null, null]; let tgt = null;
    for (const e of this.germs) if (!e.dead && Math.abs(e.g.position.x) < 6.4 && (!tgt || Math.abs(e.g.position.x) < Math.abs(tgt.g.position.x))) tgt = e;
    for (const e of this.germs) {
      e.t += dt; e.face.update(dt); const p = e.g.position; e.flash = Math.max(0, (e.flash || 0) - dt * 5); e.g.scale.setScalar(0.85 * (1 + e.flash * 0.18));
      if (!e.dead) {
        e.hop += dt * 7; e.kb = damp(e.kb || 0, 0, 6, dt); p.x += (e.vx + e.kb) * dt; p.y = 0.15 + Math.abs(Math.sin(e.hop)) * 0.35 - 0.2; e.g.rotation.z = Math.sin(e.hop) * 0.15; e.g.rotation.y = e.side > 0 ? -0.35 : 0.35;
        const d = Math.abs(p.x); if (d < 2.3 && !this.punch) { this.punch = { e, t: 0, arm: e.side > 0 ? 1 : 0 }; H.face.set('angry'); }
      } else { e.v.y -= 14 * dt; p.addScaledVector(e.v, dt); e.g.rotation.x += e.spin * dt; e.g.rotation.z += e.spin * 0.7 * dt; }
    }
    if (tgt && !this.punch) { const p = tgt.g.position; this.aim.set(p.x, p.y + 0.1 - 0.05, 0).normalize(); }
    else if (!this.punch) this.aim.set(Math.cos(t * 0.6) > 0 ? 1 : -1, 0.15 + Math.sin(t * 0.9) * 0.1, 0).normalize();
    H.aim(this.aim.x, this.aim.y);
    // fire / reload
    const W = WEAPONS[this.gunId] || WEAPONS.ab_rifle;
    if (this.reloadT >= 0) { this.reloadT += dt / 1.3; H.gunReload(Math.min(1, this.reloadT)); if (this.reloadT >= 1) { this.reloadT = -1; H.gunReload(-1); } }
    else if (tgt && !this.punch && Math.abs(tgt.g.position.x) > 2.4 && Math.sign(tgt.g.position.x) === Math.sign(H.aimDir.x) && (this.fireT -= dt) <= 0) {
      this.fireT = Math.max(0.26, 60 / W.rpm); H.gunKick(W.kick, true); this.shots++;
      const m = H.muzzleWorld(V()), dir = V(tgt.g.position.x - m.x, tgt.g.position.y - m.y, tgt.g.position.z - m.z).normalize();
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.07), this.bulletMat || (this.bulletMat = glowMat(W.color, 3))); b.position.copy(m); b.rotation.z = Math.atan2(dir.y, dir.x); this.add(b);
      this.bullets.push({ m: b, v: dir.multiplyScalar(26), t: 0 }); engine.shake?.(0.04);
      if (this.shots % 6 === 0) this.reloadT = 0; // reload windows let germs close in for a punch
    }
    for (const bl of this.bullets) {
      bl.t += dt; bl.m.position.addScaledVector(bl.v, dt);
      for (const e of this.germs) if (!e.dead && bl.t < 9 && e.g.position.distanceTo(bl.m.position) < e.r * 0.8) {
        bl.t = 9; e.flash = 1; e.kb = Math.sign(bl.v.x) * 1.1; e.hp = (e.hp ?? 4) - 1; this.burst(bl.m.position.clone(), W.color, 5);
        if (e.hp <= 0) this.knockOut(e, Math.sign(bl.v.x));
      }
    }
    this.bullets = this.bullets.filter((bl) => { if (bl.t > 0.6) { bl.m.parent?.remove(bl.m); bl.m.geometry.dispose(); return false; } return true; });
    if (this.punch) {
      const P = this.punch, e = P.e, s = P.arm ? 1 : -1; P.t += dt; H.aim(s, 0.1);
      const u = P.t < 0.12 ? P.t / 0.12 : Math.max(0, 1 - (P.t - 0.2) / 0.28), ex = u * u * (3 - 2 * u), rest = { x: s * 1.5, y: -0.4, z: 0.35 };
      arms[P.arm] = { x: rest.x + (e.g.position.x - s * 0.35 - rest.x) * ex, y: rest.y + (e.g.position.y - rest.y) * ex, z: rest.z + (e.g.position.z + 0.3 - rest.z) * ex, thin: ex * 0.5, stiff: 1800, damp: 50, pose: 'fist' };
      if (P.t > 0.11 && !e.dead) this.knockOut(e, s, true);
      if (P.t > 0.5) this.punch = null;
    }
    this.happyT -= dt; if (this.happyT > 0) H.face.set('happy'); else if (!this.punch) H.face.set('determined');
    H.root.position.y = Math.sin(t * 1.8) * 0.08; H.update(dt, { vx: Math.sin(t) * 0.3, vy: Math.cos(t * 1.3) * 0.2, aimX: this.aim.x, aimY: this.aim.y, arms });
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
    if (engine.vignette && this.prev.vig != null) engine.vignette.darkness = this.prev.vig;
    this.off?.(); this.off = null; for (const o of this.objs) o.parent?.remove(o); this.objs = []; this.bulletMat?.dispose(); this.hero.dispose(); this.el.remove();
    if (engine.rig.override) engine.rig.override = null; if (this.scene.fog && this.prev.fog != null) this.scene.fog.density = this.prev.fog;
  }
  kill() { this.dispose(); this.cover.remove(); }
}
let _rad;
function radial() { if (_rad) return _rad; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, 'rgba(96,102,106,0.5)'); r.addColorStop(0.5, 'rgba(46,50,54,0.22)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); _rad = new THREE.CanvasTexture(c); _rad.colorSpace = THREE.SRGBColorSpace; return _rad; }
