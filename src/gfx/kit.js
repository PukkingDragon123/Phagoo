// Low-poly modelling kit: chamfered boxes, tapered blocks, prisms, lathes and convex hulls merged into ONE flat-shaded mesh
// per object (one draw per material), with box-projected UVs so pixel textures (camo, grain) keep a constant texel size on every face.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

// non-indexed, position-only copy
export function clean(g) {
  const o = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(o.attributes)) if (k !== 'position') o.deleteAttribute(k);
  o.clearGroups(); o.morphAttributes = {}; return o;
}
// transform in place: p = [x,y,z], r = euler [x,y,z], s = number | [x,y,z]
export function xf(g, p = [0, 0, 0], r = [0, 0, 0], s = 1) {
  _e.set(r[0] || 0, r[1] || 0, r[2] || 0); _q.setFromEuler(_e); _p.set(p[0] || 0, p[1] || 0, p[2] || 0);
  if (typeof s === 'number') _s.set(s, s, s); else _s.set(s[0], s[1], s[2]);
  _m.compose(_p, _q, _s); g.applyMatrix4(_m); return g;
}
// chamfered box (bevelled edges catch the toon light -> reads "polished" at low poly)
export function cbox(w, h, d, b) {
  b = Math.min(b ?? Math.min(w, h, d) * 0.22, w * 0.48, h * 0.48, d * 0.48);
  const x = w / 2, y = h / 2, z = d / 2, pts = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) pts.push(V3(sx * (x - b), sy * y, sz * (z - b)), V3(sx * x, sy * (y - b), sz * (z - b)), V3(sx * (x - b), sy * (y - b), sz * z));
  return new ConvexGeometry(pts);
}
// tapered block: bottom w x d, top scaled by tw/td, optional top shift along x (sx) — stocks, grips, visors
export function taper(w, h, d, { tw = 1, td = 1, sx = 0 } = {}) {
  const pts = [], x = w / 2, y = h / 2, z = d / 2;
  for (const s of [-1, 1]) for (const t of [-1, 1]) pts.push(V3(s * x, -y, t * z), V3(s * x * tw + sx, y, t * z * td));
  return new ConvexGeometry(pts);
}
export function hull(pts) { return new ConvexGeometry(pts.map((p) => (Array.isArray(p) ? V3(p[0], p[1], p[2]) : p))); }
// n-sided prism along Y (r = bottom radius, r2 = top radius)
export function prism(n, r, h, r2 = r) { return new THREE.CylinderGeometry(r2, r, h, n, 1); }
// prism along X (barrels, scopes, tubes)
export function tubeX(n, r, len, r2 = r) { return xf(clean(prism(n, r, len, r2)), [0, 0, 0], [0, 0, -Math.PI / 2]); }
export function lathe(profile, n = 8, phi0 = 0, len = Math.PI * 2) { return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), n, phi0, len); }
// box-projected UVs per triangle (dominant face axis), k = uv units per object unit
export function boxUV(g, k = 1) {
  const p = g.attributes.position, n = p.count, uv = new Float32Array(n * 2), a = V3(), b = V3(), c = V3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    b.sub(a); c.sub(a); b.cross(c); const ax = Math.abs(b.x), ay = Math.abs(b.y), az = Math.abs(b.z);
    for (let j = 0; j < 3; j++) {
      const x = p.getX(i + j), y = p.getY(i + j), z = p.getZ(i + j); let u, v;
      if (ax >= ay && ax >= az) { u = z * Math.sign(b.x || 1); v = y; } else if (ay >= az) { u = x; v = z * Math.sign(b.y || 1); } else { u = x * Math.sign(b.z || 1); v = y; }
      uv[(i + j) * 2] = u * k + 0.37; uv[(i + j) * 2 + 1] = v * k + 0.11;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
// Collects parts by material and bakes them into a single mesh (geometry groups per material)
export class Kit {
  constructor() { this.parts = []; }
  add(mat, geo, p, r, s) { this.parts.push([mat, xf(clean(geo), p, r, s)]); return this; }
  mesh({ shadow = true, receive = false } = {}) {
    const by = new Map();
    for (const [m, g] of this.parts) { if (!by.has(m)) by.set(m, []); by.get(m).push(g); }
    const mats = [], geos = [];
    for (const [m, list] of by) { const g = list.length > 1 ? mergeGeometries(list) : list[0]; g.computeVertexNormals(); boxUV(g, m.userData?.uvs ?? 1); mats.push(m); geos.push(g); }
    let geo; if (geos.length > 1) geo = mergeGeometries(geos, true); else geo = geos[0];
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, mats.length > 1 ? mats : mats[0]); mesh.castShadow = shadow; mesh.receiveShadow = receive;
    return mesh;
  }
}
// place obj on a sphere of radius r at azimuth az (0 = +Z front, + = toward +X) and elevation el, facing outward
export function onSphere(obj, az, el, r, spin = 0) {
  const n = V3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  obj.position.copy(n).multiplyScalar(r); obj.quaternion.setFromUnitVectors(V3(0, 0, 1), n);
  if (spin) obj.rotateZ(spin); return obj;
}
// pixel decal quad (alpha-cut) for patches, emblems, stickers
export function decal(tex, w, h = w, { color = 0xffffff, lit = true } = {}) {
  const m = lit ? new THREE.MeshLambertMaterial({ map: tex, color, transparent: false, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2 })
    : new THREE.MeshBasicMaterial({ map: tex, color, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, toneMapped: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); return q;
}
