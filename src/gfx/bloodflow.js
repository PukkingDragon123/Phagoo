// Flowing red blood cells: background (blurred), gameplay layer (pushable), foreground (huge, out of focus).
import * as THREE from 'three';
import { geometryOf, materialOf } from './assets.js';
import { upgradeMaterial } from './materials.js';
import { rand, clamp } from '../core/math.js';

function rbcGeo() {
  return geometryOf('rbc', 'rbc', () => {
    const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16, r = t * 0.8; const h = 0.28 * Math.sqrt(1 - t * t) * (0.35 + 1.6 * t * t - 0.9 * t * t * t * t) + 0.02; pts.push(new THREE.Vector2(r, h)); }
    for (let i = 16; i >= 0; i--) { const p = pts[i]; pts.push(new THREE.Vector2(p.x, -p.y)); }
    const g = new THREE.LatheGeometry(pts, 8); g.rotateX(Math.PI / 2); return g;
  });
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export class BloodFlow {
  constructor(scene, room, { back = 60, mid = 26, front = 6, color = 0xd0182c } = {}) {
    this.room = room; const geo = rbcGeo(); const src = materialOf('rbc', 'rbc');
    const mat = src ? upgradeMaterial(src, { rough: 0.28, sheen: 0xff7080 }) : new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, clearcoat: 1, sheen: 1, sheenColor: new THREE.Color(0xff6070) });
    if (!src || color !== 0xd0182c) mat.color.set(color); // biome tint (pale lymph, dark venous blood); default keeps the GLB look
    this.cells = [];
    const W = room.W, H = room.H;
    const mk = (n, layer) => { for (let i = 0; i < n; i++) this.cells.push({ layer, x: rand(0, W), y: rand(0, H), z: layer === 0 ? rand(-4.8, -1.8) : layer === 1 ? rand(-0.3, 0.3) : rand(4.5, 7.5), vx: 0, vy: 0, rx: rand(0, 6), ry: rand(0, 6), rz: rand(0, 6), wx: rand(-1, 1), wy: rand(-1, 1), wz: rand(-0.5, 0.5), s: layer === 2 ? rand(1.4, 2.2) : rand(0.55, 0.8), sp: rand(0.7, 1.3), r: 0.5 }); };
    mk(back, 0); mk(mid, 1); mk(front, 2);
    this.mesh = new THREE.InstancedMesh(geo, mat, this.cells.length); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(this.mesh); this.flowTmp = [0, 0]; this.grad = [0, 0]; this.scene = scene;
    // spawn mid-layer cells only in open space
    for (const c of this.cells) if (c.layer === 1) this.relocate(c, true);
  }
  relocate(c, any) {
    const F = this.room.field; for (let k = 0; k < 30; k++) { const x = any ? rand(0, this.room.W) : c.x, y = rand(0, this.room.H); if (F.sample(x, y) < -0.7) { c.x = x; c.y = y; return; } }
  }
  update(dt, push = []) {
    const R = this.room, F = R.field, W = R.W, H = R.H;
    this.cells.forEach((c, i) => {
      R.flowAt(c.x, c.y, this.flowTmp);
      const fx = this.flowTmp[0] * 1.6 * c.sp, fy = this.flowTmp[1] * 1.6 * c.sp;
      c.vx += (fx - c.vx) * Math.min(1, dt * 1.2); c.vy += (fy - c.vy) * Math.min(1, dt * 1.2);
      if (c.layer === 1) {
        const sd = F.sample(c.x, c.y);
        if (sd > -0.55) { F.grad(c.x, c.y, this.grad); const k = (sd + 0.55) * 30; c.vx -= this.grad[0] * k * dt; c.vy -= this.grad[1] * k * dt; }
        for (const p of push) { const dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy), rr = p.r + c.r * c.s; if (d < rr && d > 1e-3) { const f = (rr - d) / rr; c.vx += (dx / d) * f * (p.force ?? 25) * dt * 4; c.vy += (dy / d) * f * (p.force ?? 25) * dt * 4; c.wz += f * 4 * dt * 10; } }
      }
      c.x += c.vx * dt; c.y += c.vy * dt; c.rx += c.wx * dt; c.ry += c.wy * dt; c.rz += c.wz * dt; c.wz *= Math.exp(-dt);
      const m = 3;
      if (c.x > W + m) { c.x = -m; if (c.layer === 1) this.relocate(c); } else if (c.x < -m) { c.x = W + m; if (c.layer === 1) this.relocate(c); }
      if (c.y > H + m) c.y = -m; else if (c.y < -m) c.y = H + m;
      _e.set(c.rx, c.ry, c.rz); _q.setFromEuler(_e); _p.set(c.x, c.y, c.z); _s.setScalar(c.s); _m.compose(_p, _q, _s); this.mesh.setMatrixAt(i, _m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  dispose() { this.scene.remove(this.mesh); }
}
