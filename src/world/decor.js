// Biome set dressing for chapters III–VII: flat-shaded low-poly anatomy props instanced onto the back wall and along
// the tissue edges (always behind the play plane, z < -0.6, so they never hide germs or the player).
//   lymph  : lymphoid follicles (germinal-centre domes), reticular fibre web, lymphocyte clumps
//   marrow : bone trabeculae struts, yellow fat cells, erythroblastic islands (nurse macrophage + ring of red precursors)
//   liver  : hexagonal lobules with central veins, portal triads (artery / portal vein / bile duct), Kupffer stars
//   heart  : trabeculae carneae ridges, white chordae tendineae, papillary muscle cones
//   brain  : neurons (soma + dendrites + axon), myelinated axons with nodes of Ranvier, astrocyte stars
import * as THREE from 'three';
import { shared } from '../gfx/materials.js';

const flat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.62, metalness: 0, flatShading: true, emissive: new THREE.Color(o.emissive ?? 0x000000), emissiveIntensity: o.ei ?? 0, transparent: !!o.opacity, opacity: o.opacity ?? 1, depthWrite: !o.opacity });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3();
function inst(g, geo, mat, list, shadow = false) {
  if (!list.length) return null; const im = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach((it, i) => {
    if (it.dir) { _d.set(...it.dir).normalize(); _q.setFromUnitVectors(_up, _d); if (it.spin) _q.multiply(new THREE.Quaternion().setFromAxisAngle(_up, it.spin)); }
    else _q.setFromEuler(_e.set(...(it.r || [0, 0, 0])));
    _p.set(...it.p); _s.set(...(Array.isArray(it.s) ? it.s : [it.s ?? 1, it.s ?? 1, it.s ?? 1])); _m.compose(_p, _q, _s); im.setMatrixAt(i, _m);
    if (it.c != null) im.setColorAt(i, new THREE.Color(it.c));
  });
  im.castShadow = shadow; im.receiveShadow = true; g.add(im); return im;
}
// beat-pulsing material (heart): emissive throbs with shared.beat
function beatMat(color, emissive) {
  const m = flat(color, { emissive, ei: 0.08 });
  m.onBeforeCompile = (s) => { s.uniforms.uBeat = shared.beat; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBeat;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 0.5 + uBeat * 2.2;'); };
  return m;
}
// sample spots: 'back' = on the back wall behind open space; 'edge' = along the tissue boundary (with outward normal)
function spots(room, rnd, kind, n, o = {}) {
  const F = room.field, out = [], g = [0, 0];
  for (let i = 0; i < n * 14 && out.length < n; i++) {
    const x = 1 + rnd() * (room.W - 2), y = 1 + rnd() * (room.H - 2), sd = F.sample(x, y);
    if (kind === 'back') { if (sd > -(o.clear ?? 1.2)) continue; const z = room.surfaceZ(x, y); if (z == null || z > -1.4) continue; if (out.some((p) => Math.hypot(p.x - x, p.y - y) < (o.gap ?? 3))) continue; out.push({ x, y, z }); }
    else { if (sd < -0.08 || sd > 0.12) continue; F.grad(x, y, g); if (out.some((p) => Math.hypot(p.x - x, p.y - y) < (o.gap ?? 2))) continue; out.push({ x, y, z: -0.8 - rnd() * 1.6, nx: -g[0], ny: -g[1] }); }
  }
  return out;
}
const BUILD = {
  lymph(room, g, rnd) {
    const T = room.theme;
    // germinal-centre domes: pale follicle with a darker inner dome
    const dome = new THREE.IcosahedronGeometry(1, 1), B = spots(room, rnd, 'back', 14, { gap: 7 });
    inst(g, dome, flat(0xb4b898, { rough: 0.8 }), B.map((p) => ({ p: [p.x, p.y, p.z - 0.1], s: [1.1 + rnd() * 0.6, 1.0 + rnd() * 0.6, 0.45], r: [0, 0, rnd() * 3] })));
    inst(g, dome, flat(0x949c74, { rough: 0.8 }), B.map((p) => ({ p: [p.x + 0.15, p.y + 0.1, p.z + 0.2], s: [0.55, 0.5, 0.3] })));
    // reticular fibres: thin struts between nearby back spots
    const fib = new THREE.CylinderGeometry(0.05, 0.05, 1, 4, 1), F = [];
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) { const a = B[i], b = B[j], d = Math.hypot(a.x - b.x, a.y - b.y); if (d < 10 && rnd() < 0.3) F.push({ p: [(a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(a.z, b.z) + 0.4], dir: [b.x - a.x, b.y - a.y, b.z - a.z], s: [1, d, 1] }); }
    inst(g, fib, flat(0xb0ac94, { rough: 0.8 }), F);
    // lymphocyte clumps on the tissue edge: round cells with a big nucleus
    const cell = new THREE.IcosahedronGeometry(0.28, 1), E = spots(room, rnd, 'edge', 60, { gap: 2.4 }), C = [];
    for (const e of E) for (let k = 0; k < 4; k++) C.push({ p: [e.x - e.nx * 0.2 + (rnd() - 0.5) * 0.9, e.y - e.ny * 0.2 + (rnd() - 0.5) * 0.9, e.z + (rnd() - 0.5) * 0.6], s: 0.8 + rnd() * 0.5, c: rnd() < 0.8 ? 0xeef0e2 : 0xc8d6a8 });
    inst(g, cell, flat(0xffffff), C);
    void T;
  },
  marrow(room, g, rnd) {
    // bone trabeculae: long tapered struts crossing the back wall
    const strut = new THREE.CylinderGeometry(0.22, 0.4, 1, 5, 1), B = spots(room, rnd, 'back', 16, { gap: 5 });
    inst(g, strut, flat(0xdccab0, { rough: 0.8 }), B.map((p) => { const a = rnd() * Math.PI; return { p: [p.x, p.y, p.z + 0.1], dir: [Math.cos(a), Math.sin(a), 0], s: [0.9 + rnd() * 0.4, 3 + rnd() * 3, 0.6] }; }), true); // flat against the back wall: never reads as a play-plane obstacle
    // yellow marrow fat cells (adipocytes) in clusters
    const fat = new THREE.IcosahedronGeometry(0.5, 1), Fp = spots(room, rnd, 'back', 16, { gap: 5 }), FA = [];
    for (const p of Fp) for (let k = 0; k < 5; k++) FA.push({ p: [p.x + (rnd() - 0.5) * 2, p.y + (rnd() - 0.5) * 2, p.z + 0.5 + rnd() * 0.3], s: 0.7 + rnd() * 0.6 });
    inst(g, fat, flat(0xffe9a0, { rough: 0.3 }), FA);
    // erythroblastic islands: a pale nurse macrophage ringed by red precursors (on the tissue edge)
    const E = spots(room, rnd, 'edge', 14, { gap: 6 }), core = [], ring = [], ball = new THREE.IcosahedronGeometry(0.5, 1), rbc = new THREE.IcosahedronGeometry(0.2, 0);
    for (const e of E) { const cx = e.x - e.nx * 0.4, cy = e.y - e.ny * 0.4; core.push({ p: [cx, cy, e.z], s: [1.1, 1, 0.8] }); for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; ring.push({ p: [cx + Math.cos(a) * 0.85, cy + Math.sin(a) * 0.85, e.z + 0.1], s: 1 + rnd() * 0.3, c: k % 3 ? 0xd83030 : 0xb02028 }); } }
    inst(g, ball, flat(0xf6e8dc), core); inst(g, rbc, flat(0xffffff), ring);
  },
  liver(room, g, rnd) {
    // hexagonal lobules: flat hex plates with a dark central vein
    const hex = new THREE.CylinderGeometry(1, 1, 0.3, 6, 1), vein = new THREE.CylinderGeometry(0.28, 0.28, 0.34, 6, 1), B = spots(room, rnd, 'back', 20, { gap: 5 });
    const rot = [Math.PI / 2, 0, 0];
    inst(g, hex, flat(0xa86e5c, { rough: 0.8 }), B.map((p) => ({ p: [p.x, p.y, p.z - 0.05], r: rot, s: [2.0, 1.6, 2.0] })));
    inst(g, vein, flat(0x5a2018), B.map((p) => ({ p: [p.x, p.y, p.z + 0.25], r: rot, s: [1.4, 1, 1.4] })));
    // portal triads at a lobule corner: artery (red), portal vein (dark plum-red), bile duct (green)
    const tube = new THREE.CylinderGeometry(0.12, 0.12, 0.5, 6, 1), T = [];
    for (const p of B) { const a = rnd() * Math.PI * 2, cx = p.x + Math.cos(a) * 2.1, cy = p.y + Math.sin(a) * 2.1; [[0xe04838, 0, 0], [0x7a2a30, 0.3, 0.05], [0x7ab040, 0.12, -0.28]].forEach(([c, dx, dy]) => T.push({ p: [cx + dx, cy + dy, p.z + 0.45], r: rot, s: [1.2, 1, 1.2], c })); }
    inst(g, tube, flat(0xffffff), T);
    // Kupffer cells: star-shaped macrophages lining the sinusoid edges
    const star = new THREE.OctahedronGeometry(0.35, 0), E = spots(room, rnd, 'edge', 30, { gap: 3 });
    inst(g, star, flat(0xe8d8c0), E.map((e) => ({ p: [e.x - e.nx * 0.25, e.y - e.ny * 0.25, e.z], s: [1.6, 0.6, 0.8], r: [0, 0, Math.atan2(e.ny, e.nx)] })));
  },
  heart(room, g, rnd) {
    // trabeculae carneae: thick muscle ridges, pulsing on the beat
    const ridge = new THREE.CapsuleGeometry(0.45, 3, 2, 6), B = spots(room, rnd, 'back', 14, { gap: 5 });
    inst(g, ridge, beatMat(0x9a4640, 0xc05040), B.map((p) => { const a = (rnd() - 0.5) * 0.9; return { p: [p.x, p.y, p.z - 0.1], dir: [Math.cos(a), Math.sin(a), 0], s: [0.9 + rnd() * 0.4, 0.9 + rnd() * 0.8, 0.45] }; }), true);
    // chordae tendineae: thin white tendon cords angled across the back wall
    const cord = new THREE.CylinderGeometry(0.06, 0.06, 1, 4, 1), C = spots(room, rnd, 'back', 8, { gap: 7 });
    inst(g, cord, flat(0xb4948a, { rough: 0.7 }), C.map((p) => { const a = Math.PI / 2 + (rnd() - 0.5) * 0.8; return { p: [p.x, p.y, p.z + 0.2], dir: [Math.cos(a), Math.sin(a), 0.1], s: [0.8, 3 + rnd() * 2.5, 0.8] }; })); // muted + short: must never read as a projectile
    // papillary muscle cones growing out of the tissue edge
    const cone = new THREE.ConeGeometry(0.5, 1.6, 6, 1), E = spots(room, rnd, 'edge', 20, { gap: 5 });
    inst(g, cone, beatMat(0xd86058, 0xff5040), E.map((e) => ({ p: [e.x + e.nx * 0.4, e.y + e.ny * 0.4, e.z], dir: [e.nx, e.ny, 0.2], s: 0.8 + rnd() * 0.6 })));
  },
  brain(room, g, rnd) {
    // neurons: soma + 4-5 dendrites + one long axon
    const soma = new THREE.IcosahedronGeometry(0.45, 1), den = new THREE.CylinderGeometry(0.03, 0.1, 1, 4, 1), B = spots(room, rnd, 'back', 16, { gap: 6 }), D = [];
    for (const p of B) { const n = 4 + ((rnd() * 2) | 0); for (let k = 0; k < n; k++) { const a = rnd() * Math.PI * 2, L = 0.8 + rnd() * 1.0; D.push({ p: [p.x + Math.cos(a) * L * 0.5, p.y + Math.sin(a) * L * 0.5, p.z + 0.35], dir: [Math.cos(a), Math.sin(a), 0], s: [1, L, 1] }); } const a = rnd() * Math.PI * 2; D.push({ p: [p.x + Math.cos(a) * 2.1, p.y + Math.sin(a) * 2.1, p.z + 0.25], dir: [Math.cos(a), Math.sin(a), 0], s: [0.55, 4.2, 0.55] }); }
    inst(g, soma, flat(0xd8d0c8, { rough: 0.8 }), B.map((p) => ({ p: [p.x, p.y, p.z + 0.2], s: [1.1, 0.95, 0.7] })));
    inst(g, den, flat(0xc8c0b8, { rough: 0.8 }), D);
    // myelinated axons: long horizontal fibres beaded with myelin sheaths (gaps = nodes of Ranvier)
    const sheath = new THREE.CapsuleGeometry(0.16, 0.7, 2, 6), A = spots(room, rnd, 'back', 8, { gap: 7 }), M = [];
    for (const p of A) { const a = (rnd() - 0.5) * 0.6; for (let k = -4; k <= 4; k++) M.push({ p: [p.x + Math.cos(a) * k * 1.05, p.y + Math.sin(a) * k * 1.05, p.z + 0.5], dir: [Math.cos(a), Math.sin(a), 0], s: 1 }); }
    inst(g, sheath, flat(0xfbf8f0, { rough: 0.35 }), M);
    // astrocyte stars on the tissue edge (their end-feet build the blood-brain barrier)
    const star = new THREE.OctahedronGeometry(0.3, 0), E = spots(room, rnd, 'edge', 30, { gap: 3 });
    inst(g, star, flat(0xd8e4f0), E.map((e) => ({ p: [e.x - e.nx * 0.2, e.y - e.ny * 0.2, e.z], s: [1.4, 1.4, 0.6], r: [0, 0, rnd() * 3] })));
  },
};
export function buildDecor(room, g, rnd) {
  const f = BUILD[room.theme.decor]; if (!f) return;
  const d = new THREE.Group(); d.name = 'decor'; f(room, d, rnd); g.add(d); room.decor = d;
}
