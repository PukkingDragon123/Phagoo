// PHAGOO's body, painted like a textbook neutrophil: milky ruffled membrane with soft blebs,
// a purple three-lobed (horseshoe) nucleus and drifting violet / pink / lime granules seen through the cytoplasm.
import * as THREE from 'three';
import { noise3, fbm3, seeded, clamp, TAU } from '../core/math.js';
import { canvasTex } from './textures.js';
import { cellMaterial } from './materials.js';

let _geo = null;
export function neutroGeo() {
  if (_geo) return _geo;
  const g = new THREE.SphereGeometry(1, 96, 72), p = g.attributes.position, v = new THREE.Vector3(), R = seeded(11);
  const blebs = []; for (let i = 0; i < 11; i++) { const d = new THREE.Vector3(R() * 2 - 1, R() * 2 - 1, R() * 2 - 1).normalize(); if (d.z > 0.55 && Math.abs(d.y) < 0.6) d.z = -d.z; blebs.push({ d, a: 0.035 + R() * 0.05, w: 0.06 + R() * 0.08 }); }
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const n = v.clone().normalize();
    let h = 0; for (const b of blebs) { const c = n.dot(b.d); h += b.a * Math.exp(-(1 - c) / b.w * 1.6); }
    const rid = 1 - Math.abs(noise3(n.x * 4.2, n.y * 4.2, n.z * 4.2)); h += Math.pow(rid, 4) * 0.045 + fbm3(n.x * 7, n.y * 7, n.z * 7, 2) * 0.012;
    const face = clamp((n.z - 0.45) / 0.4) * (1 - clamp((Math.abs(n.y) - 0.55) / 0.3)); h *= 1 - face * 0.85;
    v.copy(n).multiplyScalar(1 + h - 0.02); p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals(); return (_geo = g);
}

// hand-painted membrane: watercolor washes, granular pigment, lilac ruffle strokes
let _mem = null;
export function paintedMembrane() {
  if (_mem) return _mem;
  _mem = canvasTex(1024, 512, (g, W, H) => {
    const R = seeded(5); g.fillStyle = '#f6f1f7'; g.fillRect(0, 0, W, H);
    const wash = (x, y, r, c, a) => { for (const dx of [-W, 0, W]) { const gr = g.createRadialGradient(x + dx, y, 0, x + dx, y, r); gr.addColorStop(0, c.replace('A', a)); gr.addColorStop(0.7, c.replace('A', a * 0.45)); gr.addColorStop(1, c.replace('A', 0)); g.fillStyle = gr; g.beginPath(); g.ellipse(x + dx, y, r, r * (0.6 + R() * 0.5), R() * 3, 0, TAU); g.fill(); } };
    for (let i = 0; i < 70; i++) wash(R() * W, R() * H, 30 + R() * 110, ['rgba(214,196,236,A)', 'rgba(255,214,228,A)', 'rgba(236,230,214,A)', 'rgba(198,214,240,A)'][i % 4], 0.22 + R() * 0.25);
    // watercolor edge darkening rings (pigment pooling)
    g.lineCap = 'round';
    for (let i = 0; i < 46; i++) { const x = R() * W, y = R() * H, r = 18 + R() * 60; g.strokeStyle = `rgba(150,120,190,${0.07 + R() * 0.08})`; g.lineWidth = 1.5 + R() * 2.5; g.beginPath(); for (let a = 0; a < TAU * (0.4 + R() * 0.5); a += 0.15) g.lineTo(x + Math.cos(a) * r * (1 + Math.sin(a * 3) * 0.12), y + Math.sin(a) * r * 0.7); g.stroke(); }
    // ruffle brush strokes
    for (let i = 0; i < 160; i++) { const x = R() * W, y = R() * H, l = 10 + R() * 34, a = R() * TAU; g.strokeStyle = `rgba(${R() < 0.5 ? '170,140,205' : '235,170,200'},${0.1 + R() * 0.16})`; g.lineWidth = 1 + R() * 2.2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 1) * l * 0.6, y + Math.sin(a + 1) * l * 0.6, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
    // granulation (pigment grain)
    const id = g.getImageData(0, 0, W, H), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(id, 0, 0);
  });
  _mem.wrapS = THREE.RepeatWrapping; return _mem;
}

let _nucTex = null;
function nucleusTex() {
  return _nucTex || (_nucTex = canvasTex(256, 128, (g, W, H) => {
    const R = seeded(9); g.fillStyle = '#7c4fb4'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 140; i++) { g.fillStyle = `rgba(${R() < 0.6 ? '58,28,110' : '170,130,220'},${0.15 + R() * 0.3})`; g.beginPath(); g.ellipse(R() * W, R() * H, 2 + R() * 9, 2 + R() * 6, R() * 3, 0, TAU); g.fill(); }
  }));
}

// purple horseshoe nucleus: three lumpy lobes joined by thin chromatin bridges
export function makeNucleus() {
  const grp = new THREE.Group(), mat = cellMaterial({ color: 0xc8a8ee, sheen: 0xb48ae6, opacity: 0.7, core: 0.6, wobble: 0.04, map: nucleusTex(), rough: 0.8 });
  mat.depthWrite = false; mat.normalScale.set(0.3, 0.3);
  const lobeGeo = (() => { const g = new THREE.IcosahedronGeometry(1, 4), p = g.attributes.position, v = new THREE.Vector3(); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(1 + noise3(v.x * 2.2, v.y * 2.2, v.z * 2.2) * 0.12); p.setXYZ(i, v.x, v.y, v.z); } g.computeVertexNormals(); return g; })();
  const pts = [[-0.34, -0.16, 0.24], [0, 0.22, 0.28], [0.34, -0.14, 0.22]];
  pts.forEach(([x, y, r], i) => { const m = new THREE.Mesh(lobeGeo, mat); m.position.set(x, y, -0.12); m.scale.set(r, r * 0.86, r * 0.8); m.rotation.set(i, i * 2, i * 0.7); m.renderOrder = 1; grp.add(m); });
  for (let i = 0; i < 2; i++) { const a = new THREE.Vector3(pts[i][0], pts[i][1], -0.12), b = new THREE.Vector3(pts[i + 1][0], pts[i + 1][1], -0.12), c = new THREE.CatmullRomCurve3([a, a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0.05, 0.04)), b]); const t = new THREE.Mesh(new THREE.TubeGeometry(c, 10, 0.06, 8), mat); t.renderOrder = 1; grp.add(t); }
  grp.userData.mat = mat; return grp;
}

// cytoplasmic granules: instanced specks that drift in slow curls
const GRAN_COLS = [0x9a62d8, 0xb07ae6, 0xc890d8, 0xe0a0c8];
export class Granules {
  constructor(n = 70, radius = 0.8) {
    const geo = new THREE.IcosahedronGeometry(0.03, 1), mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, emissive: 0x2a1030, emissiveIntensity: 0.15 });
    this.mesh = new THREE.InstancedMesh(geo, mat, n); this.mesh.renderOrder = 1; this.mesh.frustumCulled = false; this.r = radius;
    const c = new THREE.Color(); this.g = [];
    for (let i = 0; i < n; i++) { const d = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1); if (d.lengthSq() > 1) d.normalize(); d.multiplyScalar(radius * Math.cbrt(Math.random())); if (d.z > -0.05) d.z = -Math.abs(d.z) - 0.05; this.g.push({ p: d, s: 0.6 + Math.random() * 0.9, ph: Math.random() * 10 }); this.mesh.setColorAt(i, c.set(GRAN_COLS[i % GRAN_COLS.length])); }
    this.t = 0; this.d = new THREE.Object3D(); this.update(0);
  }
  update(dt, stir = 0) {
    this.t += dt; const t = this.t, D = this.d, R = this.r;
    for (let i = 0; i < this.g.length; i++) {
      const q = this.g[i], p = q.p, k = 0.18 + stir;
      p.x += noise3(p.y * 2 + t * 0.3, p.z * 2, q.ph) * dt * k; p.y += noise3(p.z * 2, p.x * 2 + t * 0.3, q.ph + 5) * dt * k; p.z += noise3(p.x * 2, p.y * 2, q.ph + t * 0.3 + 9) * dt * k;
      const l = p.length(); if (l > R) p.multiplyScalar(R / l); if (p.z > -0.05) p.z = -0.05;
      const fy = p.y - 0.05, fr = Math.hypot(p.x, fy); if (fr < 0.5) { const k2 = 0.5 / (fr || 1e-3); p.x *= k2; p.y = 0.05 + fy * k2; } // keep clear of the face
      D.position.copy(p); D.scale.setScalar(q.s * 0.8 * (1 + Math.sin(t * 2 + q.ph) * 0.1)); D.rotation.set(q.ph + t, q.ph, 0); D.updateMatrix(); this.mesh.setMatrixAt(i, D.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
