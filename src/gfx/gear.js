// Cartoon soldier gear, low-poly + pixel textures. Everything is built for a UNIT body sphere (radius 1, face on +Z),
// so callers parent it to a body group scaled by the character radius.
// Hero kit: helmetGear (steel pot / goggles / beret / patrol cap / bandana), vestGear (plate carrier / bandolier / harness), extrasGear.
// Enemy army: enemyHat (spiked helmet, general's peaked cap, drill-sergeant hat, tank-commander cap, medic, aviator, paper),
// eyepatch, ammoBelt, epaulettes, medals, armband, warFlag.
import * as THREE from 'three';
import { Kit, cbox, hull, prism, tubeX, lathe, onSphere, decal, V3 } from './kit.js';
import { toonMat, glowMat } from './materials.js';
import { camoTex, grainTex, decalTex } from './textures.js';
import { gearOpt } from '../game/arsenal.js';

const PI = Math.PI;
// Per-instance material set (so a hit flash only flashes its owner). M.list = every toon material (for flash loops).
export function matSet() {
  const memo = {}, list = [];
  const mk = (key, f) => memo[key] || (memo[key] = (() => { const m = f(); if (m.userData.u) list.push(m); return m; })());
  return {
    list,
    camo: (id) => mk('camo' + id, () => toonMat({ map: camoTex(gearOpt('camo', id).id, gearOpt('camo', id).colors), uvs: 0.9, rough: 0.75 })),
    cloth: (c) => mk('cl' + c, () => toonMat({ color: c, map: grainTex('fabric'), uvs: 1.4, rough: 0.85 })),
    leather: (c) => mk('le' + c, () => toonMat({ color: c, map: grainTex('leather'), uvs: 1.2, rough: 0.6 })),
    metal: (c = 0x4a505c) => mk('me' + c, () => toonMat({ color: c, map: grainTex('metal'), uvs: 1.6, rough: 0.38, metal: 0.45 })),
    gold: () => mk('gold', () => toonMat({ color: 0xf0c050, rough: 0.28, metal: 0.75, emissive: 0x3a2400, ei: 0.4 })),
    rubber: (c = 0x23252b) => mk('ru' + c, () => toonMat({ color: c, map: grainTex('rubber'), uvs: 1.6, rough: 0.85 })),
    solid: (c, rough = 0.6) => mk('so' + c + rough, () => toonMat({ color: c, rough })),
    glow: (c, k = 2) => mk('gl' + c + k, () => glowMat(c, k)),
    lens: (c) => mk('ln' + c, () => toonMat({ color: c, emissive: c, ei: 0.5, rough: 0.12, metal: 0.5 })),
  };
}
const dirE = (d) => { const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d.clone().normalize())); return [e.x, e.y, e.z]; };
const sph = (az, el, r = 1) => V3(Math.sin(az) * Math.cos(el) * r, Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r);
// strap of box segments along a path of [az, el] points on a sphere of radius r (width w, thickness t)
function strap(k, mat, pts, r, w, t = 0.05, sub = 3) {
  const P = [];
  for (let i = 0; i < pts.length - 1; i++) { const a = sph(...pts[i]), b = sph(...pts[i + 1]); for (let j = 0; j < sub; j++) P.push(a.clone().lerp(b, j / sub).normalize()); }
  P.push(sph(...pts[pts.length - 1]));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i].clone().multiplyScalar(r), b = P[i + 1].clone().multiplyScalar(r), mid = a.clone().add(b).multiplyScalar(0.5), x = b.clone().sub(a), len = x.length(); x.normalize();
    const z = mid.clone().normalize(), y = z.clone().cross(x).normalize(); z.copy(x.clone().cross(y));
    m.makeBasis(x, y, z); q.setFromRotationMatrix(m); e.setFromQuaternion(q);
    k.add(mat, cbox(len * 1.08, w, t, Math.min(w, t) * 0.3), [mid.x, mid.y, mid.z], [e.x, e.y, e.z]);
  }
}
// box on the sphere surface at [az, el], facing outward
function onS(k, mat, geo, az, el, r, spin = 0) {
  const o = onSphere(new THREE.Object3D(), az, el, r, spin); const e = new THREE.Euler().setFromQuaternion(o.quaternion);
  k.add(mat, geo, [o.position.x, o.position.y, o.position.z], [e.x, e.y, e.z]); return o;
}
const DOME = [[1.17, -0.02], [1.13, 0.06], [1.08, 0.22], [0.97, 0.44], [0.76, 0.64], [0.43, 0.78], [0.0, 0.82], [0.0, 0.75], [0.4, 0.71], [0.71, 0.57], [0.9, 0.39], [1.0, 0.2], [1.04, 0.06], [1.08, -0.02], [1.17, -0.02]];
function addDecal(g, kind, az, el, r, s, spin = 0) { const d = decal(decalTex(kind), s); onSphere(d, az, el, r, spin); g.add(d); return d; }

// ---------------- hero headgear ----------------
export function helmetGear(kind, camoId, M = matSet(), o = {}) {
  const g = new THREE.Group(); g.name = 'helmet:' + kind; const k = new Kit(), cam = M.camo(camoId), cols = gearOpt('camo', camoId).colors, anim = {};
  if (kind === 'none') return g;
  if (kind === 'helmet' || kind === 'goggles') {
    const shell = new THREE.Group(); shell.position.y = 0.5; shell.rotation.x = -0.12; shell.scale.setScalar(0.93); g.add(shell);
    k.add(cam, lathe(DOME, 10));
    k.add(M.cloth(0x2a2c20), lathe([[1.125, 0.085], [1.15, 0.085], [1.1, 0.25], [1.075, 0.25], [1.125, 0.085]], 10));
    // chin straps + buckles (right one dangling loose)
    k.add(M.cloth(0x3a3624), cbox(0.07, 0.42, 0.05), [-1.08, -0.18, 0.2], [0.15, 0, -0.08]); k.add(M.metal(0x9aa0a8), cbox(0.1, 0.08, 0.06, 0.02), [-1.1, -0.38, 0.24]);
    k.add(M.cloth(0x3a3624), cbox(0.07, 0.4, 0.05), [1.12, -0.17, 0.22], [0.25, 0, 0.32]);
    if (kind === 'goggles') {
      k.add(M.rubber(), lathe([[1.115, 0.22], [1.14, 0.22], [1.08, 0.36], [1.055, 0.36], [1.115, 0.22]], 10));
      for (const s of [-1, 1]) {
        const az = s * 0.33, n = sph(az, 0.27), c = n.clone().multiplyScalar(1.1);
        k.add(M.rubber(), prism(8, 0.2, 0.14, 0.18), [c.x, c.y, c.z], dirE(n));
        const l = n.clone().multiplyScalar(1.18); k.add(M.lens(0xffb030), prism(8, 0.15, 0.03), [l.x, l.y, l.z], dirE(n));
      }
      k.add(M.rubber(), cbox(0.12, 0.06, 0.06), [0, 0.3 * 1.1 + 0.02, 1.06], [-0.3, 0, 0]);
    }
    const m = k.mesh(); shell.add(m);
    addDecal(shell, kind === 'goggles' ? 'star' : 'antibody', kind === 'goggles' ? -0.95 : 0, kind === 'goggles' ? 0.42 : 0.47, 1.0, 0.27);
    anim.top = [0, 1.22, 0.1];
  } else if (kind === 'beret') {
    const col = new THREE.Color(cols[1]).multiplyScalar(0.95).getHex(); const cloth = M.cloth(col);
    const b = new THREE.Group(); b.position.set(0.12, 0.74, 0); b.rotation.set(-0.12, 0, -0.34); g.add(b);
    k.add(cloth, lathe([[0, 0.2], [0.5, 0.19], [0.86, 0.12], [0.97, 0.03], [0.92, -0.04], [0.74, -0.07], [0, -0.07]], 10));
    k.add(M.leather(0x2a1a12), lathe([[0.72, -0.05], [0.77, -0.05], [0.79, -0.15], [0.74, -0.15], [0.72, -0.05]], 10));
    k.add(cloth, prism(5, 0.05, 0.08, 0.02), [0, 0.23, 0]);
    k.add(M.gold(), cbox(0.17, 0.21, 0.05, 0.03), [-0.3, -0.06, 0.72], [0, -0.38, 0]);
    b.add(k.mesh()); const d = decal(decalTex('antibody'), 0.13); d.position.set(-0.31, -0.06, 0.75); d.rotation.y = -0.38; b.add(d);
    anim.top = [0.0, 1.05, 0];
  } else if (kind === 'cap') {
    const c = new THREE.Group(); c.position.set(0, 0.55, 0.02); c.rotation.x = -0.1; g.add(c);
    k.add(cam, prism(8, 0.82, 0.48, 0.88), [0, 0.24, 0], [0, PI / 8, 0]);
    k.add(cam, hull([[-0.62, 0.02, 0.55], [0.62, 0.02, 0.55], [-0.66, 0.06, 0.5], [0.66, 0.06, 0.5], [-0.5, -0.06, 0.98], [0.5, -0.06, 0.98], [0, -0.1, 1.14], [0, -0.06, 1.1], [-0.5, -0.02, 0.96], [0.5, -0.02, 0.96]]));
    k.add(M.cloth(new THREE.Color(cols[1]).getHex()), lathe([[0.83, 0.0], [0.86, 0.0], [0.86, 0.1], [0.83, 0.1], [0.83, 0.0]], 8, PI / 8));
    c.add(k.mesh()); const d = decal(decalTex('chevron'), 0.22); d.position.set(0, 0.28, 0.865); d.rotation.x = -0.04; c.add(d);
    anim.top = [0, 1.1, 0];
  } else if (kind === 'bandana') {
    const b = new THREE.Group(); b.position.set(0, 0.56, 0); b.rotation.x = -0.22; g.add(b);
    k.add(cam, lathe([[0.9, -0.12], [0.96, -0.12], [0.88, 0.12], [0.82, 0.12], [0.9, -0.12]], 12));
    k.add(cam, cbox(0.24, 0.2, 0.16, 0.06), [0, 0, -0.92]);
    b.add(k.mesh());
    const tails = []; for (const s of [-1, 1]) { const piv = new THREE.Group(); piv.position.set(s * 0.06, -0.02, -0.98); const t = new Kit(); t.add(cam, cbox(0.13, 0.46, 0.05, 0.02), [0, -0.22, 0]); piv.add(t.mesh()); piv.rotation.set(0.5, 0, s * 0.35); b.add(piv); tails.push(piv); }
    anim.tails = tails; anim.top = [0, 1.0, 0];
  }
  g.userData.anim = anim; return g;
}

// ---------------- hero vests ----------------
export function vestGear(kind, camoId, M = matSet(), o = {}) {
  const g = new THREE.Group(); g.name = 'vest:' + kind; if (kind === 'none') return g;
  const t = new THREE.Group(); t.rotation.x = 0.02; g.add(t); const k = new Kit(), cam = M.camo(camoId), cols = gearOpt('camo', camoId).colors, web = M.cloth(new THREE.Color(cols[1]).multiplyScalar(0.8).getHex()), anim = {};
  const glowC = o.ammoColor ?? 0x5ef2ff;
  if (kind === 'vest') {
    k.add(cam, lathe([[0.7, -0.76], [0.77, -0.76], [0.99, -0.4], [0.92, -0.4], [0.7, -0.76]], 12));
    onS(k, cam, cbox(0.86, 0.44, 0.14, 0.05), 0, -0.64, 1.04);
    for (const az of [-0.27, 0, 0.27]) { onS(k, cam, cbox(0.22, 0.27, 0.13, 0.04), az, -0.66, 1.15); onS(k, web, cbox(0.235, 0.08, 0.14, 0.03), az, -0.53, 1.16); }
    for (const az of [-0.27, 0.27]) onS(k, M.glow(glowC, 1.8), cbox(0.12, 0.03, 0.05, 0.01), az, -0.5, 1.2);
    // shoulder straps (over the sides to the back)
    for (const s of [-1, 1]) strap(k, web, [[s * 0.55, -0.36], [s * 1.15, 0.25], [s * 1.9, 0.45], [s * 2.6, -0.05]], 1.03, 0.16, 0.05, 2);
    onS(k, cam, cbox(0.3, 0.34, 0.2, 0.06), -1.35, -0.48, 1.05); onS(k, web, cbox(0.31, 0.09, 0.21, 0.03), -1.35, -0.33, 1.06);
    onS(k, M.cloth(0xe8e0d0), cbox(0.26, 0.26, 0.16, 0.05), 1.42, -0.5, 1.04);
    t.add(k.mesh());
    addDecal(t, 'cross', 1.42, -0.5, 1.13, 0.17);
  } else if (kind === 'bandolier') {
    const b = new THREE.Group(); b.rotation.set(0.66, 0, 0.52); g.remove(t); g.add(b);
    k.add(M.leather(0x5a3a22), lathe([[1.02, -0.09], [1.08, -0.09], [1.08, 0.09], [1.02, 0.09], [1.02, -0.09]], 14));
    for (let i = -6; i <= 6; i++) { const a = i * 0.2; const p = sph(a, 0, 1.12); k.add(M.solid(0xc8303c, 0.55), cbox(0.075, 0.15, 0.07, 0.015), [p.x, 0.02, p.z], [0, a, 0]); const p2 = sph(a, 0, 1.12); k.add(M.gold(), cbox(0.08, 0.05, 0.075, 0.012), [p2.x, -0.085, p2.z], [0, a, 0]); }
    k.add(M.gold(), cbox(0.16, 0.2, 0.06, 0.03), [sph(-1.5, 0, 1.1).x, 0, sph(-1.5, 0, 1.1).z], [0, -1.5, 0]);
    b.add(k.mesh());
    const w = new Kit(); w.add(M.leather(0x4a2e1a), lathe([[0.74, -0.68], [0.8, -0.68], [0.94, -0.48], [0.88, -0.48], [0.74, -0.68]], 12)); onS(w, M.gold(), cbox(0.2, 0.14, 0.05, 0.03), 0, -0.6, 0.9); t.add(w.mesh());
  } else if (kind === 'harness') {
    k.add(web, lathe([[0.79, -0.66], [0.85, -0.66], [0.96, -0.44], [0.9, -0.44], [0.79, -0.66]], 12));
    for (const s of [-1, 1]) strap(k, web, [[s * 0.62, -0.5], [s * 0.95, 0.1], [s * 1.25, 0.6], [s * 2.0, 0.55], [s * 2.6, -0.35]], 1.03, 0.12, 0.045, 2);
    onS(k, M.metal(0xb0b6c0), cbox(0.1, 0.16, 0.05, 0.02), 0.2, -0.58, 0.97); onS(k, cam, cbox(0.22, 0.2, 0.14, 0.05), -0.32, -0.62, 0.98);
    // flashlight clipped on the left strap
    const fl = sph(-0.98, 0.12, 1.1); k.add(M.metal(0x3a3e46), tubeX(8, 0.07, 0.26), [fl.x, fl.y, fl.z], [0, -0.98 + PI / 2, 0.6]); const ln = sph(-0.98, 0.12, 1.1);
    t.add(k.mesh());
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.055, 8), M.glow(0xfff2c0, 2.2)); onSphere(lens, -0.98, 0.12, 1.11); lens.position.add(V3(0.1, 0.07, 0.08)); t.add(lens);
  }
  g.userData.anim = anim; return g;
}

// ---------------- hero extras: dog tags, radio with whip antenna, rank chevron ----------------
export function extrasGear(camoId, M = matSet()) {
  const g = new THREE.Group(); g.name = 'extras'; const anim = {};
  // dog tags (swing)
  const tags = new THREE.Group(); onSphere(tags, 0.38, -0.34, 1.04); tags.quaternion.identity(); g.add(tags);
  const tk = new Kit(); tk.add(M.metal(0x8a909a), cbox(0.022, 0.16, 0.022, 0.006), [0, -0.07, 0]); tk.add(M.metal(0xc8ced8), cbox(0.11, 0.16, 0.02, 0.03), [0, -0.21, 0.01], [0, 0, 0.1]); tk.add(M.metal(0xa8aeb8), cbox(0.11, 0.16, 0.02, 0.03), [0.05, -0.24, 0.025], [0, 0, -0.15]);
  tags.add(tk.mesh()); anim.tags = tags;
  // radio on the back-left with a springy whip antenna + blinking LED
  const rk = new Kit(), rp = sph(-2.05, -0.15, 1.02), rq = onSphere(new THREE.Object3D(), -2.05, -0.15, 1.08), re = new THREE.Euler().setFromQuaternion(rq.quaternion);
  const radio = new THREE.Group(); radio.position.copy(rq.position); radio.quaternion.copy(rq.quaternion); g.add(radio);
  rk.add(M.cloth(0x4a5228), cbox(0.34, 0.44, 0.18, 0.05)); rk.add(M.rubber(), cbox(0.26, 0.12, 0.04, 0.02), [0, 0.08, 0.1]); rk.add(M.metal(0x2a2e34), prism(6, 0.04, 0.06), [0.1, 0.25, 0]); rk.add(M.metal(0x2a2e34), prism(6, 0.03, 0.05), [-0.06, 0.25, 0]);
  radio.add(rk.mesh()); void rp; void re;
  const ant = []; let parent = radio; const am = M.metal(0x22242a);
  for (let i = 0; i < 4; i++) { const seg = new THREE.Group(); seg.position.set(i ? 0 : 0.1, i ? 0.24 : 0.27, 0); const m = new THREE.Mesh(prism(5, 0.022 - i * 0.003, 0.24, 0.02 - i * 0.003), am); m.position.y = 0.12; m.castShadow = true; seg.add(m); parent.add(seg); parent = seg; ant.push(seg); }
  const led = new THREE.Mesh(new THREE.IcosahedronGeometry(0.04, 0), M.glow(0xff3040, 2.6)); led.position.y = 0.25; parent.add(led); anim.ant = ant; anim.led = led;
  // rank chevron patch (left side)
  const ch = decal(decalTex('chevron'), 0.3); onSphere(ch, -1.12, 0.02, 1.035); g.add(ch);
  g.userData.anim = anim; return g;
}
// animate hero gear (dt, time, body velocity in local units)
export function animateGear(gearRoot, dt, t, vx = 0, vy = 0) {
  gearRoot?.traverse((o) => {
    const a = o.userData?.anim; if (!a) return;
    if (a.tails) a.tails.forEach((p, i) => { p.rotation.x = 0.45 + Math.sin(t * 7 + i) * 0.12 + Math.min(0.6, Math.abs(vx) * 0.05); p.rotation.z = (i ? 1 : -1) * 0.3 + Math.sin(t * 5.3 + i * 2) * 0.1 - vx * 0.03; });
    if (a.tags) { a.tags.rotation.z = Math.sin(t * 2.7) * 0.18 - vx * 0.04; a.tags.rotation.x = Math.sin(t * 1.9) * 0.1 + vy * 0.03; }
    if (a.ant) a.ant.forEach((s, i) => { s.rotation.z = Math.sin(t * 3.1 - i * 0.7) * 0.06 * (i + 1) + vx * 0.012 * (i + 1); s.rotation.x = Math.sin(t * 2.3 - i) * 0.04 * (i + 1) - vy * 0.008 * (i + 1); });
    if (a.led) a.led.visible = Math.sin(t * 5) > -0.2;
    if (a.flag) { const p = a.flag.geometry.attributes.position, b = a.flag.userData.base; for (let i = 0; i < p.count; i++) { const x = b[i * 3], y = b[i * 3 + 1]; p.setZ(i, Math.sin(t * 6 - x * 4) * 0.12 * (x + 0.5)); p.setY(i, y + Math.sin(t * 5 - x * 3) * 0.03 * (x + 0.5)); } p.needsUpdate = true; }
  });
}

// ---------------- enemy army ----------------
// kind: 'spike' (spiked helmet) | 'helmet' | 'peaked' (general) | 'officer' | 'drill' (campaign hat) | 'tank' (tank commander)
//       'medic' (red-cross helmet) | 'aviator' | 'beret' | 'paper'
export function enemyHat(kind, M = matSet(), o = {}) {
  const g = new THREE.Group(), k = new Kit(); g.name = 'hat:' + kind;
  const army = o.color ?? 0x5e6248, band = o.band ?? 0xa82030;
  if (kind === 'spike' || kind === 'helmet' || kind === 'medic') {
    const s = new THREE.Group(); s.position.y = 0.44; s.rotation.x = -0.12; s.scale.setScalar(0.95); g.add(s);
    const shellM = kind === 'medic' ? M.solid(0xece6da, 0.5) : M.metal(army);
    k.add(shellM, lathe(DOME, 10));
    k.add(kind === 'medic' ? M.solid(0xc8202c) : M.cloth(band), lathe([[1.125, 0.085], [1.15, 0.085], [1.1, 0.22], [1.075, 0.22], [1.125, 0.085]], 10));
    if (kind === 'spike') { k.add(M.gold(), prism(6, 0.09, 0.4, 0.0), [0, 0.98, 0]); k.add(M.gold(), prism(6, 0.17, 0.08, 0.12), [0, 0.8, 0]); }
    s.add(k.mesh());
    if (kind === 'medic') { for (const [az, el] of [[0, 0.45], [-1.3, 0.38], [1.3, 0.38]]) addDecal(s, 'cross', az, el, 1.02, 0.3); }
    else addDecal(s, o.emblem || 'biohazard', 0, 0.47, 1.0, 0.3);
  } else if (kind === 'peaked' || kind === 'officer') {
    const c = new THREE.Group(); c.position.set(0, 0.62, 0); c.rotation.x = -0.12; g.add(c);
    const top = M.cloth(o.color ?? (kind === 'peaked' ? 0x3a3c46 : 0x2a3a2a));
    k.add(top, lathe([[0, 0.5], [0.95, 0.5], [1.12, 0.42], [1.08, 0.34], [0.86, 0.17], [0.84, 0.0], [0, 0.0]], 12));
    k.add(M.cloth(band), lathe([[0.85, 0.02], [0.89, 0.02], [0.89, 0.2], [0.86, 0.2], [0.85, 0.02]], 12));
    k.add(M.rubber(0x15161a), hull([[-0.7, 0.04, 0.5], [0.7, 0.04, 0.5], [-0.72, 0.0, 0.45], [0.72, 0.0, 0.45], [-0.55, -0.12, 1.08], [0.55, -0.12, 1.08], [0, -0.17, 1.22], [-0.55, -0.08, 1.06], [0.55, -0.08, 1.06], [0, -0.12, 1.2]]));
    k.add(M.gold(), cbox(1.0, 0.045, 0.05, 0.015), [0, 0.13, 0.88]); k.add(M.gold(), cbox(0.08, 0.08, 0.06, 0.02), [-0.5, 0.13, 0.75]); k.add(M.gold(), cbox(0.08, 0.08, 0.06, 0.02), [0.5, 0.13, 0.75]);
    k.add(M.gold(), cbox(0.26, 0.24, 0.06, 0.04), [0, 0.33, 0.93], [-0.35, 0, 0]);
    c.add(k.mesh()); const d = decal(decalTex(o.emblem || 'skull'), 0.21); d.position.set(0, 0.335, 0.97); d.rotation.x = -0.35; c.add(d);
  } else if (kind === 'drill') {
    const c = new THREE.Group(); c.position.set(0, 0.7, 0.02); c.rotation.x = 0.1; g.add(c);
    const felt = M.cloth(o.color ?? 0xb0925a);
    k.add(felt, lathe([[0, 0], [1.42, 0.0], [1.46, 0.03], [1.42, 0.06], [0, 0.06]], 14));
    const pts = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; pts.push([Math.sin(a) * 0.74, 0.04, Math.cos(a) * 0.74]); }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * PI * 2 + PI / 4; pts.push([Math.sin(a) * 0.36, 0.66, Math.cos(a) * 0.36], [Math.sin(a + PI / 4) * 0.5, 0.5, Math.cos(a + PI / 4) * 0.5]); }
    pts.push([0, 0.6, 0]); k.add(felt, hull(pts));
    k.add(M.leather(0x3a2414), lathe([[0.72, 0.05], [0.77, 0.05], [0.74, 0.17], [0.7, 0.17], [0.72, 0.05]], 8));
    k.add(M.gold(), cbox(0.16, 0.18, 0.04, 0.04), [0, 0.12, 0.74]);
    c.add(k.mesh());
  } else if (kind === 'tank' || kind === 'aviator') {
    const c = new THREE.Group(); c.position.y = 0.2; c.rotation.x = -0.1; g.add(c);
    const lea = M.leather(o.color ?? (kind === 'tank' ? 0x3e2c20 : 0x6a4428));
    k.add(lea, lathe([[1.06, 0.0], [1.06, 0.2], [0.98, 0.48], [0.78, 0.72], [0.45, 0.88], [0, 0.93], [0, 0.86], [0.4, 0.81], [0.72, 0.66], [0.9, 0.44], [0.98, 0.2], [0.98, 0.0], [1.06, 0.0]], 10));
    if (kind === 'tank') for (const x of [-0.32, 0, 0.32]) strap(k, lea, [[x * 1.2, 0.3], [x * 0.6, 1.05], [x * 0.3 + PI, 1.05], [PI - x * 1.2, 0.25]].map(([a, e]) => [a, e]), 1.01, 0.16, 0.12, 2);
    for (const s of [-1, 1]) k.add(lea, cbox(0.18, 0.55, 0.42, 0.08), [s * 1.02, -0.1, 0.0], [0, 0, s * 0.12]);
    // goggles pushed up on the front
    k.add(M.rubber(), lathe([[1.06, 0.5], [1.09, 0.5], [1.0, 0.66], [0.97, 0.66], [1.06, 0.5]], 10));
    for (const s of [-1, 1]) { const n = sph(s * 0.3, 0.55); const c2 = n.clone().multiplyScalar(1.04); k.add(M.metal(0x5a5e66), prism(8, 0.19, 0.14, 0.17), [c2.x, c2.y, c2.z], dirE(n)); const l = n.clone().multiplyScalar(1.12); k.add(M.lens(kind === 'tank' ? 0x60d0ff : 0xffb040), prism(8, 0.14, 0.03), [l.x, l.y, l.z], dirE(n)); }
    c.add(k.mesh());
  } else if (kind === 'beret') {
    const b = new THREE.Group(); b.position.set(-0.1, 0.72, 0); b.rotation.set(-0.12, 0, 0.36); g.add(b);
    k.add(M.cloth(o.color ?? 0x22161c), lathe([[0, 0.2], [0.5, 0.19], [0.86, 0.12], [0.97, 0.03], [0.92, -0.04], [0.74, -0.07], [0, -0.07]], 10));
    k.add(M.leather(0x1a1010), lathe([[0.72, -0.05], [0.77, -0.05], [0.79, -0.15], [0.74, -0.15], [0.72, -0.05]], 10));
    k.add(M.gold(), cbox(0.16, 0.2, 0.05, 0.03), [0.3, -0.05, 0.72], [0, 0.38, 0]);
    b.add(k.mesh()); const d = decal(decalTex(o.emblem || 'redstar'), 0.14); d.position.set(0.31, -0.05, 0.75); d.rotation.y = 0.38; b.add(d);
  } else if (kind === 'paper') {
    const c = new THREE.Group(); c.position.set(0, 0.72, 0); c.rotation.z = 0.15; g.add(c);
    k.add(M.solid(0xf2ece0, 0.9), hull([[-0.9, 0, 0.22], [0.9, 0, 0.22], [-0.9, 0, -0.22], [0.9, 0, -0.22], [0, 0.75, 0.06], [0, 0.75, -0.06]]));
    k.add(M.solid(0xc8303c, 0.8), cbox(1.84, 0.1, 0.47, 0.02), [0, 0.06, 0]);
    c.add(k.mesh()); const d = decal(decalTex('target'), 0.3); d.position.set(0, 0.3, 0.17); d.rotation.x = -0.2; c.add(d);
  }
  return g;
}
// eyepatch over the face decal's left eye (decal span ~1.2 rad, unit radius)
export function eyepatch(M = matSet(), { side = -1, span = 1.2 } = {}) {
  const g = new THREE.Group(), k = new Kit(), az = side * 0.17 * span / 1.2, el = 0.09 * span / 1.2;
  const n = sph(az, el), c = n.clone().multiplyScalar(1.04); k.add(M.rubber(0x121214), prism(7, 0.2, 0.05, 0.17), [c.x, c.y, c.z], dirE(n));
  strap(k, M.rubber(0x121214), [[az, el], [az * -1.5 + 0.2 * -side, 0.42], [-side * 1.4, 0.55], [-side * 2.4, 0.38], [side * 2.6, 0.1], [side * 1.5, 0.05], [az, el]], 1.02, 0.05, 0.03, 2);
  g.add(k.mesh()); return g;
}
// bandolier of brass rounds (enemy grunts); tilt = [x, z]
export function ammoBelt(M = matSet(), { tilt = [0.62, 0.5], r = 1.04, belt = 0x4a3020, n = 10 } = {}) {
  const g = new THREE.Group(), k = new Kit(); g.rotation.set(tilt[0], 0, tilt[1]);
  k.add(M.leather(belt), lathe([[r - 0.02, -0.09], [r + 0.04, -0.09], [r + 0.04, 0.09], [r - 0.02, 0.09], [r - 0.02, -0.09]], 14));
  for (let i = 0; i < n; i++) { const a = (i - (n - 1) / 2) * 0.24, p = sph(a, 0, r + 0.09); k.add(M.gold(), cbox(0.07, 0.14, 0.07, 0.015), [p.x, 0, p.z], [0, a, 0]); k.add(M.metal(0x9a7040), prism(6, 0.035, 0.07, 0.0), [p.x, 0.105, p.z]); }
  g.add(k.mesh()); return g;
}
// gold epaulettes with fringe, at the body's left/right shoulders
export function epaulettes(M = matSet(), { el = 0.35, r = 1.0, az = PI / 2 } = {}) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const k = new Kit(), e = new THREE.Group(); onSphere(e, s * az, el, r); e.rotateZ(s * PI / 2); g.add(e);
    k.add(M.gold(), cbox(0.5, 0.38, 0.1, 0.06)); k.add(M.cloth(0xa82030), cbox(0.38, 0.26, 0.04, 0.03), [0, 0, 0.05]);
    for (let i = 0; i < 6; i++) k.add(M.gold(), cbox(0.035, 0.16, 0.04, 0.01), [-0.2 + i * 0.08, -0.25, 0.0], [0.2, 0, 0]);
    e.add(k.mesh());
  }
  return g;
}
// rows of medal ribbons + hanging medals (front-lower body)
export function medals(M = matSet(), { n = 3, az = 0.45, el = -0.42, r = 1.0 } = {}) {
  const g = new THREE.Group(); onSphere(g, az, el, r); const k = new Kit();
  const cols = [0xc8303c, 0x2a58c8, 0xf0c050, 0x3a9a48, 0x8a3ac8];
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.17; k.add(M.cloth(cols[i % cols.length]), cbox(0.15, 0.11, 0.04, 0.015), [x, 0.08, 0.02]); k.add(M.cloth(cols[(i + 2) % cols.length]), cbox(0.05, 0.112, 0.042, 0.005), [x, 0.08, 0.02]); k.add(M.gold(), prism(8, 0.065, 0.03), [x, -0.06, 0.04], [PI / 2, 0, 0]); }
  g.add(k.mesh());
  for (let i = 0; i < n; i++) { const d = decal(decalTex('star'), 0.11); d.position.set((i - (n - 1) / 2) * 0.17, -0.06, 0.06); g.add(d); }
  return g;
}
export function armband(M = matSet(), { y = 0, r = 1.0, color = 0xf0ebe0 } = {}) {
  const g = new THREE.Group(), k = new Kit(), r0 = Math.sqrt(Math.max(0.01, r * r - y * y));
  k.add(M.cloth(color), lathe([[r0 + 0.02, y - 0.12], [r0 + 0.07, y - 0.12], [r0 + 0.07, y + 0.12], [r0 + 0.02, y + 0.12], [r0 + 0.02, y - 0.12]], 12)); g.add(k.mesh());
  for (const az of [-1.0, 1.0]) { const d = decal(decalTex('cross'), 0.2); d.position.copy(sph(az, 0, r0 + 0.08)); d.position.y = y; d.lookAt(d.position.clone().multiplyScalar(2).setY(y)); g.add(d); }
  return g;
}
// little enemy war banner on a pole (biofilm colony HQ)
export function warFlag(M = matSet(), { emblem = 'biohazard', color = 0x2a1a22 } = {}) {
  const g = new THREE.Group(), k = new Kit(); k.add(M.metal(0x6a6058), prism(6, 0.035, 1.5, 0.03), [0, 0.75, 0]); k.add(M.gold(), prism(6, 0.07, 0.1, 0.0), [0, 1.55, 0]); g.add(k.mesh());
  const geo = new THREE.PlaneGeometry(0.9, 0.6, 6, 3); geo.translate(0.45, 1.15, 0);
  const tex = decalTex(emblem); const fm = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const flag = new THREE.Mesh(geo, fm); flag.castShadow = true; g.add(flag);
  const em = decal(tex, 0.38); em.position.set(0.45, 1.15, 0.02); flag.add(em);
  flag.userData.base = Float32Array.from(geo.attributes.position.array); g.userData.anim = { flag };
  return g;
}
// Shared, cached gear for crowds (enemies / NPCs): built once per key with one material set, then cloned (geometry + materials shared).
const _gearCache = new Map(), _crowdM = { m: null };
export function cachedGear(key, build) {
  let src = _gearCache.get(key);
  if (!src) { src = build(_crowdM.m || (_crowdM.m = matSet())); src.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.renderOrder = 4; } }); _gearCache.set(key, src); }
  const c = src.clone(true); c.userData = { ...src.userData }; return c;
}
