// GENOME / THE CELL IS THE TREE — the world. PHAGOO as a giant cutaway war machine grown inside living tissue: a milky membrane
// shell with a riveted steel porthole cut out of its front (layered wound: membrane, fat, armour, oxide, meat), the cavity behind
// it lined with muscle, bone girders holding six organelle ROOMS (steel housings with a wet iris membrane over each), five machine
// PODS bolted to the outside (armour plating, shield generator, hydraulic arms, propeller drive, the AB-47 armoury rack).
// Every gene (data.js PARTS node) is a real component on a socket in its section; req links are veins (glass sleeve, fluid core)
// that fill when their source is installed. owned = seated, clamped, powered, lamps green; buyable = staged above an open socket
// with an amber ring; locked = hazard cap. Built lazily in time slices (base first, parts per section). Owner: SKILLTREE.
import * as THREE from 'three';
import { Kit, cbox, prism } from '../../gfx/kit.js';
import { Face, faceDecal } from '../../gfx/face.js';
import { buildGun } from '../../gfx/guns.js';
import { helmetGear } from '../../gfx/gear.js';
import { FloatingHand } from '../../entities/cellModel.js';
import { PARTS } from '../../game/data.js';
import { S, canAfford, hasSkill } from '../../game/state.js';
import { PAL, U, LAMP, paint, metal, rubber, hazard, flesh, bone, glass, liquid, pipeFluid, irisMembrane, bodyMembrane, stencilTex, envMap, fleshTex } from './mats.js';
import { buildPart, buildMount } from './parts.js';

const PI = Math.PI, TAU = PI * 2, V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp01 = (x) => Math.max(0, Math.min(1, x)), lerp = (a, b, k) => a + (b - a) * k, damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));
const easeIO = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2), easeIn = (x) => x * x * x;
export const RB = 34;                          // the body's radius (world units)
export const RIN = RB - 3.6;                   // the meat cavity behind the wound
export const WIN = [0, -9, 19.5];                // the cutaway porthole (x, y, r) on the front of the shell
export const SP = 2.05;                        // socket pitch
const RX = [PI / 2, 0, 0];

// ---------------------------------------------------------------- sections (data-driven from PARTS; known ones get a place + a look)
const ORDER = ['gun', 'arms', 'shield', 'membrane', 'vessel', 'nucleus', 'stomach', 'flagella', 'mito', 'lysosome', 'granules'];
const ROOMS = { nucleus: [0, -7.8, -1.5], stomach: [-9.6, -2.8, 0.4], vessel: [9.4, -3.4, 0.4], mito: [-9.6, -15.6, 1.2], lysosome: [9.6, -16.2, 1.2], granules: [0, -21.2, 1.9] };
// L1 stencil plates for the rooms sit around the porthole (callouts with leader lines), clear of the machinery they name
const ROOM_TAGS = { nucleus: [0, 5.5, 4], stomach: [152, 23], vessel: [30, 23], mito: [208, 23], lysosome: [332, 23], granules: [270, 23.5] };
const PODS = { membrane: [-0.6, 0.4], shield: [0.6, 0.4], arms: [-1.08, -0.28], flagella: [1.08, -0.3] };
const LOOK = {
  nucleus: { name: 'NUCLEUS', role: 'COMMAND REACTOR', body: '#2b2930', trim: PAL.bruise, fluid: '#c49bff' },
  mito: { name: 'MITOCHONDRIA', role: 'ENGINE ROOM', body: '#3e2a22', trim: PAL.rust, fluid: '#ff8a3a' },
  lysosome: { name: 'LYSOSOME', role: 'ACID TANKS', body: '#2d3228', trim: '#4f5c25', fluid: '#c6e34a' },
  stomach: { name: 'VACUOLE', role: 'DIGESTION VAT', body: '#3a3529', trim: PAL.oxide, fluid: '#a9c63c' },
  granules: { name: 'GRANULES', role: 'MUNITIONS', body: '#34372b', trim: PAL.oxide, fluid: '#9ad13a' },
  vessel: { name: 'SOUL VESSEL', role: 'DIGEST BOILER', body: '#2d2a27', trim: PAL.maroon, fluid: '#ffe2a0' },
  membrane: { name: 'MEMBRANE', role: 'ARMOUR PLATING', body: '#3a3f44', trim: PAL.maroon, fluid: '#f0a4a0' },
  shield: { name: 'SHIELD', role: 'BARRIER GENERATOR', body: '#2f3539', trim: PAL.bruise, fluid: '#a8dcff' },
  arms: { name: 'PSEUDOPODS', role: 'HYDRAULIC ARMS', body: '#55251a', trim: PAL.black, fluid: '#e3a234' },
  flagella: { name: 'FLAGELLA', role: 'PROPELLER DRIVE', body: '#363b40', trim: PAL.rust, fluid: '#d68c3c' },
  gun: { name: 'AB-47 BLASTER', role: 'ARMOURY', body: '#26292c', trim: PAL.black, fluid: PAL.cyan },
};
const CH2 = new Set(['mito', 'lysosome', 'granules']);
export const ch2Open = () => !!(S.flags?.ch2 || S.flags?.boss1 || (S.chapter || 0) >= 2);
const ch2Seen = () => [...CH2].some((pk) => (PARTS[pk]?.nodes || []).some((n) => S.nodes?.[n.id]));
export const hatchShut = () => !ch2Open() && !ch2Seen();
export function findNode(id) { for (const pk of Object.keys(PARTS)) { const n = PARTS[pk].nodes?.find((q) => q.id === id); if (n) return { pk, n }; } return null; }
export const secName = (pk) => LOOK[pk]?.name || String(PARTS[pk]?.name || pk).toUpperCase();
export const secRole = (pk) => LOOK[pk]?.role || 'AUXILIARY';

// the req graph of one branch -> columns (tiers) and rows, rows ordered by their parents so veins cross as little as possible
function layout(pk) {
  const nodes = PARTS[pk]?.nodes || [], ids = new Set(nodes.map((n) => n.id)), depth = {};
  const d = (n, seen = new Set()) => { if (depth[n.id] != null) return depth[n.id]; if (seen.has(n.id)) return 0; seen.add(n.id); const rs = (n.req || []).filter((r) => ids.has(r)).map((r) => nodes.find((q) => q.id === r)); return (depth[n.id] = rs.length ? 1 + Math.max(...rs.map((q) => d(q, seen))) : 0); };
  nodes.forEach((n) => d(n)); const col = { ...depth }, roots = nodes.filter((n) => !(n.req || []).some((r) => ids.has(r)));
  // a tall, narrow branch (2 tiers, 4+ deep) slides its biggest root subtree one tier right so the room reads wide, not a tower
  const per = (c) => nodes.filter((n) => col[n.id] === c).length, maxD = Math.max(0, ...nodes.map((n) => col[n.id]));
  if (maxD < 2 && Math.max(per(0), per(1)) >= 4) {
    const sub = (id, set = new Set()) => { for (const k of nodes) if ((k.req || []).includes(id) && !set.has(k.id)) { set.add(k.id); sub(k.id, set); } return set; };
    const [r, s] = roots.map((q) => [q, sub(q.id)]).sort((a, b) => b[1].size - a[1].size)[0] || [];
    if (s?.size) { col[r.id]++; for (const id of s) col[id]++; }
  }
  const cols = []; for (const n of nodes) (cols[col[n.id]] ||= []).push(n);
  const C = cols.filter(Boolean), nr = Math.max(1, ...C.map((c) => c.length)), pos = {};
  C.forEach((col, ci) => {
    if (ci) col.sort((a, b) => { const m = (n) => { const r = (n.req || []).filter((q) => pos[q]); return r.length ? r.reduce((s, q) => s + pos[q][1], 0) / r.length : 0; }; return m(b) - m(a); });
    col.forEach((n, i) => (pos[n.id] = [(ci - (C.length - 1) / 2) * SP, ((col.length - 1) / 2 - i) * SP * (col.length < nr ? Math.min(1.25, (nr - 1) / Math.max(1, col.length - 1)) : 1)]));
  });
  return { nodes, cols: C, nc: C.length, nr, pos, depth, roots };
}
// the material set a section's parts are built from
function matsFor(L) {
  return {
    body: paint(L.body, { uvs: 0.55 }), trim: paint(L.trim, { uvs: 0.7 }), steel: metal(PAL.steel2, { rough: 0.4 }), chrome: metal(PAL.chrome, { rough: 0.22 }), brass: metal(PAL.brass), copper: metal(PAL.copper),
    dark: paint(PAL.ink, { metal: 0.4 }), glass: glass('#f3dcd2'), fluid: liquid(L.fluid, { glow: 0.55 }), tissue: flesh(PAL.flesh), hz: hazard(), cream: bone(), red: paint(PAL.crimson),
    red2: liquid('#b3121c', { glow: 0.35 }), orange: paint(PAL.hazard), yellow: liquid(PAL.fat, { glow: 0.5 }), soul: liquid('#ffe9b8', { glow: 0.9 }), amberL: liquid(PAL.fat, { glow: 0.55 }),
    acidL: liquid('#c6e34a', { glow: 0.6 }), venom: liquid('#86c52e', { glow: 0.5 }), pinkL: liquid('#ec8f8c', { glow: 0.45 }), cyanL: liquid(PAL.cyan, { glow: 0.8 }), cork: paint('#7a4e30'),
    mount: paint(PAL.black), oxide: paint(PAL.oxide),
  };
}

// ---------------------------------------------------------------- geometry helpers
// rooms are squircles (superellipse n = 4): snug around a socket grid, organic at the corners
const sqPt = (a, b, t) => { const c = Math.cos(t), s = Math.sin(t); return [a * Math.sign(c) * Math.sqrt(Math.abs(c)), b * Math.sign(s) * Math.sqrt(Math.abs(s))]; };
function squircle(a, b, path = new THREE.Shape(), rev = false, n = 72) { for (let i = 0; i <= n; i++) { const [x, y] = sqPt(a, b, ((rev ? n - i : i) / n) * TAU); if (i) path.lineTo(x, y); else path.moveTo(x, y); } return path; }
const sqK = (dx, dy, a, b) => 1 / Math.pow(Math.pow(Math.abs(dx) / a, 4) + Math.pow(Math.abs(dy) / b, 4), 0.25); // ray (dx, dy) hits the squircle at k
const ellipse = (a, b) => squircle(a, b);
function ringGeo(a, b, a2, b2, depth, bevel = 0.06) { const s = squircle(a, b); s.holes.push(squircle(a2, b2, new THREE.Path(), true)); return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 44 }); }
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _up = V3(0, 1, 0), _z = V3(0, 0, 1), _v = V3();
const eulerTo = (dir, from = _up) => { _q.setFromUnitVectors(from, dir.clone().normalize()); _e.setFromQuaternion(_q); return [_e.x, _e.y, _e.z]; };
function seg(k, mat, A, B, r, n = 7, r2 = r) { const d = B.clone().sub(A), L = d.length(); if (L < 1e-3) return; k.add(mat, prism(n, r, L, r2), A.clone().addScaledVector(d, 0.5).toArray(), eulerTo(d)); }
function bones(k, A, B, r) { seg(k, bone(), A, B, r, 7, r * 0.8); for (const [P, s] of [[A, 1.6], [B, 1.9]]) k.add(bone(), new THREE.IcosahedronGeometry(r * s, 0), P.toArray()); }
// rounded polyline (fillet radius r) -> a curve path whose t is arc length (pipes read their fill along it)
function polyPath(pts, r = 0.32) {
  const P = new THREE.CurvePath(); let prev = pts[0].clone();
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1], d1 = b.clone().sub(a), d2 = c.clone().sub(b), rr = Math.min(r, d1.length() / 2, d2.length() / 2);
    const p1 = b.clone().addScaledVector(d1.normalize(), -rr), p2 = b.clone().addScaledVector(d2.normalize(), rr);
    if (p1.distanceTo(prev) > 1e-4) P.add(new THREE.LineCurve3(prev, p1)); P.add(new THREE.QuadraticBezierCurve3(p1, b.clone(), p2)); prev = p2;
  }
  P.add(new THREE.LineCurve3(prev, pts[pts.length - 1].clone())); return P;
}
// a point on the cut edge of a shell of radius R
const rimPt = (th, R, r = WIN[2]) => { const x = WIN[0] + Math.cos(th) * r, y = WIN[1] + Math.sin(th) * r; return V3(x, y, Math.sqrt(Math.max(0.01, R * R - x * x - y * y))); };
function rimBand(R0, R1, n = 120) {
  const pos = []; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, b = ((i + 1) / n) * TAU, p = [rimPt(a, R0), rimPt(b, R0), rimPt(a, R1), rimPt(b, R1)];
    pos.push(...p[0].toArray(), ...p[2].toArray(), ...p[1].toArray(), ...p[1].toArray(), ...p[2].toArray(), ...p[3].toArray()); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g;
}
// a window-cut copy of a material (the shell's inner meat, the cavity): discard the front porthole
function cutaway(m, key) {
  const u = { uWin: { value: new THREE.Vector3(...WIN) } };
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { prev?.(s, r); Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; uniform vec3 uWin;').replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vLoc.z > 0.0 && length(vLoc.xy - uWin.xy) < uWin.z) discard;'); };
  m.customProgramCacheKey = () => key; return m;
}
const RAMPK = `{ float dl = dot(reflectedLight.directDiffuse, vec3(0.299,0.587,0.114)); float q = floor(clamp(dl, 0.0, 2.0) * 4.0 + 0.5) / 4.0; reflectedLight.directDiffuse *= mix(1.0, q / max(dl, 1e-4), 0.42); }`;
function meatMat(hex, side = THREE.FrontSide, uvs = 0.22) {
  const T = fleshTex(hex, { seed: 11, fibre: 1.2, fat: 1.4, veins: 1.6, fascia: 1.5 });
  const m = new THREE.MeshStandardMaterial({ map: T.map, roughnessMap: T.rough, roughness: 0.46, metalness: 0, flatShading: true, envMapIntensity: 1.0, side, emissive: new THREE.Color(hex).multiplyScalar(0.12) });
  m.userData.uvs = uvs; m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + RAMPK); }; return m;
}
const gradTex = () => { const c = document.createElement('canvas'); c.width = 4; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#4a0f16'); gr.addColorStop(0.45, '#2a0610'); gr.addColorStop(1, '#100206'); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
// red blood cell (biconcave disc)
const rbcGeo = () => new THREE.LatheGeometry([[0, -0.1], [0.45, -0.16], [0.82, -0.3], [1, -0.12], [1, 0.12], [0.82, 0.3], [0.45, 0.16], [0, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 14);

// ================================================================ the world
export class TreeWorld {
  constructor(renderer) {
    this.renderer = renderer; this.sections = new Map(); this.slots = new Map(); this.order = []; this.pipes = []; this.base = false; this.done = false;
    this.cue = () => {}; this.focus = { level: 1 }; this.hover = null; this.t = 0; this.fx = []; this.gen = null;
    const sc = (this.scene = new THREE.Scene()); sc.background = gradTex(); sc.fog = new THREE.FogExp2('#2a0710', 0.0042);
    this.root = new THREE.Group(); sc.add(this.root);
  }
  // ---------------------------------------------------------------- build (time sliced: pump(ms) until done)
  pump(ms = 8) {
    const t0 = performance.now(); this.gen ||= this.steps();
    while (!this.done && performance.now() - t0 < ms) { const r = this.gen.next(); if (r.done) { this.done = true; break; } }
    return this.done;
  }
  prioritize(pk) { this.first = pk; }
  *steps() {
    this.buildLights(); yield; this.buildShell(); yield; this.buildCavity(); yield; this.buildCrew(); yield;
    const pks = [...ORDER.filter((pk) => PARTS[pk]), ...Object.keys(PARTS).filter((pk) => !ORDER.includes(pk))];
    for (const pk of pks) { this.buildSection(pk); yield; }
    this.buildVeins(); this.buildDrift(); this.mountT = buildMount(matsFor(LOOK.gun)); this.mountBase = this.mountT.base; yield;
    for (const s of this.sections.values()) { for (const sl of s.slots) this.buildSocket(sl); yield; }
    this.base = true; this.sync(true); yield;
    // parts: the section the camera is heading to first, then the rest
    const left = () => [...this.slots.values()].filter((s) => !s.part);
    while (left().length) { const L = left(), pick = (this.first && L.find((s) => s.sec.pk === this.first)) || L[0]; this.buildSlotPart(pick); yield; }
  }
  buildLights() {
    const sc = this.scene;
    try { sc.environment = envMap(this.renderer); sc.environmentIntensity = 0.85; } catch {}
    this.hemi = new THREE.HemisphereLight('#ffd6c4', '#3a0810', 0.7); sc.add(this.hemi);
    const key = (this.key = new THREE.DirectionalLight('#ffe0bd', 3.1)); key.position.set(-40, 60, 70); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.05; const c = key.shadow.camera; c.near = 1; c.far = 260; c.left = c.bottom = -60; c.right = c.top = 60;
    sc.add(key, key.target);
    this.rim = new THREE.DirectionalLight('#ff4f3e', 1.5); this.rim.position.set(60, -20, -50); sc.add(this.rim);
    this.under = new THREE.DirectionalLight('#9a2a36', 0.6); this.under.position.set(0, -60, 20); sc.add(this.under);
    // sodium work lamps inside the cavity
    this.work = [[-10, 6, 14], [10, 4, 14], [0, -20, 16]].map(([x, y, z]) => { const l = new THREE.PointLight('#ffb36a', 160, 40, 1.6); l.position.set(x, y, z); sc.add(l); return l; });
    // macro inspection lamp (always in the scene so the light count never changes -> no program recompiles)
    this.macro = new THREE.PointLight('#fff0d8', 0, 7, 2); sc.add(this.macro);
  }
  buildShell() {
    const shell = (this.shell = new THREE.Group()); this.root.add(shell);
    const k = new Kit();
    k.add(bodyMembrane(WIN), new THREE.SphereGeometry(RB, 56, 36));
    // the wound: membrane, fat, armour, oxide, meat
    const L = [[0, 0.5, flesh(PAL.milk, { tex: { fat: 0, veins: 0.4 } })], [0.5, 1.4, flesh(PAL.fat, { glow: 0.12 })], [1.4, 2.2, metal(PAL.steel2)], [2.2, 2.7, paint(PAL.oxide)], [2.7, 3.6, flesh(PAL.crimson)]];
    for (const [d0, d1, m] of L) k.add(m, rimBand(RB - d0, RB - d1));
    // the porthole collar: a heavy riveted steel ring with hazard paint at the bottom, brass bolt heads
    const pts = []; for (let i = 0; i < 96; i++) pts.push(rimPt((i / 96) * TAU, RB + 0.1, WIN[2] + 0.35));
    k.add(paint(PAL.black), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.62, 7, true));
    const pts2 = []; for (let i = 0; i < 60; i++) pts2.push(rimPt(-PI / 2 - 0.5 + (i / 59) * 1.0, RB + 0.5, WIN[2] + 0.35));
    k.add(hazard(), new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2), 40, 0.66, 7, false));
    for (let i = 0; i < 40; i++) { const th = (i / 40) * TAU, P = rimPt(th, RB + 0.65, WIN[2] + 0.35), n = P.clone().sub(V3(0, 0, 0)).normalize(); k.add(metal(PAL.brass), prism(6, 0.22, 0.24), P.toArray(), eulerTo(n)); }
    // gills / vents on the shell flanks + rivet seams (it is a war machine)
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) { const el = -0.05 - i * 0.12, az = s * 1.42, n = V3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); k.add(paint(PAL.black), cbox(5.2, 0.42, 0.5, 0.12), n.clone().multiplyScalar(RB + 0.05).toArray(), eulerTo(n, _z)); }
    // armour belts on both flanks (riveted steel straps, meat bulging between)
    for (const s of [-1, 1]) { const x0 = s * 22.4, r0 = Math.sqrt(RB * RB - x0 * x0) + 0.25, pts3 = []; for (let i = 0; i <= 48; i++) { const a = -PI * 0.42 + (i / 48) * PI * 1.25; pts3.push(V3(x0, Math.sin(a) * r0, Math.cos(a) * r0)); }
      const cv = new THREE.CatmullRomCurve3(pts3); k.add(paint('#2c3034'), new THREE.TubeGeometry(cv, 48, 0.55, 4, false));
      for (let i = 0; i <= 14; i++) { const P = cv.getPointAt(i / 14), n = P.clone().normalize(); k.add(metal(PAL.brass), prism(6, 0.2, 0.3), P.clone().addScaledVector(n, 0.45).toArray(), eulerTo(n)); } }
    const sm = k.mesh({ shadow: true, receive: true }); shell.add(sm);
    // the face peeks over the porthole
    this.face = new Face({ teeth: true, eyeSize: 1.05, soldier: true, paint: S.look?.paint || 'stripes' }); this.face.set('determined', 2);
    this.faceMesh = faceDecal(this.face, RB * 1.004, 0.66); this.faceMesh.rotation.x = -0.5; shell.add(this.faceMesh);
    // the helmet (the player's choice of shape, refinished in oiled gunmetal)
    try { const h = helmetGear(S.look?.helmet || 'helmet', S.look?.camo || 'olive'); h.scale.setScalar(RB); const mats = [paint('#3b4036'), paint('#2a2c28'), metal(PAL.brass), paint(PAL.black)];
      h.traverse((o) => { if (!o.isMesh) return; const sw = (m) => { const c = m?.color || new THREE.Color(0.5, 0.5, 0.5), l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return l > 0.75 ? mats[0] : l > 0.45 ? mats[0] : l > 0.2 ? mats[1] : mats[3]; };
        o.material = Array.isArray(o.material) ? o.material.map(sw) : sw(o.material); o.castShadow = true; o.receiveShadow = true; }); shell.add(h); } catch (e) { console.warn('[genome] helmet', e); }
  }
  buildCavity() {
    const k = new Kit(); k.add(cutaway(meatMat('#8c2430', THREE.BackSide, 0.16), 'trcav'), new THREE.SphereGeometry(RIN, 48, 32));
    // muscle bands across the back wall
    const wall = (x, y, k = 1.6) => V3(x, y, -Math.sqrt(Math.max(1, RIN * RIN - x * x - y * y)) + k);
    for (let i = 0; i < 7; i++) { const a = (i / 7) * TAU + 0.3, P = wall(Math.cos(a) * 13, Math.sin(a) * 13 - 8), Q = wall(Math.cos(a + 0.9) * 17, Math.sin(a + 0.9) * 17 - 8); seg(k, flesh(PAL.crimson, { tex: { fascia: 2 } }), P, Q, 1.1, 7, 0.8); }
    const m = k.mesh({ shadow: false, receive: true }); this.root.add(m); this.cavity = m;
  }
  buildCrew() {
    // the gloves (PHAGOO's hands), refinished as blackened gauntlets, and the real AB-47
    const gm = [paint(PAL.oxide), metal(PAL.steel2)], fake = { gloveMats: gm, root: this.root };
    this.hands = [-1, 1].map((s) => { const h = new FloatingHand(fake, s); h.handPivot.scale.setScalar((RB / 0.55) * 0.85); h.pose('fist'); h.handPivot.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return h; });
    this.hands[0].handPivot.position.set(-50, -19, 7); this.hands[0].handPivot.rotation.set(0.2, 0.3, 0.5);
    this.hands[1].handPivot.position.set(43, 10, 10); this.hands[1].handPivot.rotation.set(0, -0.2, -0.2);
    try { const g = buildGun('ab_rifle', S.look); const s = 34 / Math.max(0.3, g.userData.len || 1); g.scale.setScalar(s); g.position.set(43.6, 11.3, 12.5); g.rotation.set(0, 0, 0.1); g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.root.add(g); this.gun = g; } catch (e) { console.warn('[genome] gun', e); }
  }
  // ---------------------------------------------------------------- a section: frame + housing + sockets + veins
  buildSection(pk) {
    const L = LOOK[pk] || { name: String(PARTS[pk].name || pk).toUpperCase(), role: 'AUXILIARY', body: PAL.steel, trim: PAL.oxide, fluid: PAL.sinew };
    const lay = layout(pk), gw = (lay.nc - 1) * SP + 1.6, gh = (lay.nr - 1) * SP + 1.6, room = !!ROOMS[pk], gun = pk === 'gun';
    const sec = { pk, L, lay, room, gun, no: String(ORDER.indexOf(pk) + 1 || this.sections.size + 1).padStart(2, '0'), slots: [], pipes: [], ch2: CH2.has(pk) || !!PARTS[pk].ch2, M: matsFor(L), iris: null, open: 0, hov: 0 };
    const fr = (sec.frame = new THREE.Group()); this.root.add(fr);
    let pos, nrm;
    if (room) { pos = V3(...ROOMS[pk]); nrm = V3(0, 4, 150).sub(pos).normalize(); }
    else if (gun) { pos = V3(59, -6.4, 9); nrm = V3(-0.12, 0.04, 1).normalize(); }
    else { const [az, el] = PODS[pk] || [(-1) ** this.sections.size * (0.9 + 0.15 * this.sections.size), -0.75]; const n = V3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)); pos = n.clone().multiplyScalar(RB + 3); nrm = n.clone().multiplyScalar(0.55).add(V3(0, 0, 0.45)).normalize(); }
    const x = V3().crossVectors(_up, nrm).normalize(), y = V3().crossVectors(nrm, x); fr.position.copy(pos); fr.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, nrm)); fr.updateMatrixWorld(true);
    sec.normal = nrm; sec.right = x; sec.up = y; sec.center = pos;
    const k = new Kit(), M = sec.M, mz = (sec.mz = room ? -0.3 : -0.35);
    let W, H;
    if (room) {
      const a = Math.max(2.4, gw * 0.6 + 0.25), b = Math.max(2.4, gh * 0.6 + 0.25); sec.a = a; sec.b = b; W = 2 * (a + 0.9); H = 2 * (b + 0.9) + 1.6;
      k.add(flesh(PAL.flesh, { tex: { fascia: 2, veins: 2 } }), new THREE.ShapeGeometry(ellipse(a + 0.25, b + 0.25), 40), [0, 0, -0.82]);
      k.add(paint(PAL.black, { uvs: 0.5 }), cbox(gw + 0.5, gh + 0.5, 0.14, 0.05), [0, 0, mz - 0.07]);
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.add(M.steel, prism(6, 0.07, 0.06), [sx * (gw / 2 + 0.1), sy * (gh / 2 + 0.1), mz + 0.01], RX);
      k.add(M.body, ringGeo(a + 0.7, b + 0.7, a + 0.06, b + 0.06, 1.7), [0, 0, -0.82]);
      k.add(M.steel, ringGeo(a + 0.86, b + 0.86, a + 0.36, b + 0.36, 0.16, 0.04), [0, 0, 0.92]);
      const per = PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b))), nb = Math.max(16, Math.round(per / 0.95));
      for (let i = 0; i < nb; i++) { const [bx, by] = sqPt(a + 0.61, b + 0.61, (i / nb) * TAU); k.add(M.brass, prism(6, 0.075, 0.07), [bx, by, 1.12], RX); }
      for (const s of [-1, 1]) k.add(M.hz, cbox(0.5, 1.4, 0.3, 0.06), [s * (a + 0.66), 0, 0.2]);
      // the work lamp over the room + its cage
      k.add(M.dark, cbox(1.3, 0.3, 0.5, 0.06), [0, b + 0.9, 0.7]); k.add(liquid('#ffd9a0', { glow: 1.6 }), cbox(1.0, 0.12, 0.3, 0.04), [0, b + 0.74, 0.74]);
      for (let i = -2; i <= 2; i++) k.add(M.steel, cbox(0.04, 0.08, 0.5, 0.01), [i * 0.22, b + 0.66, 0.76]);
      // the iris membrane (closed at L1; opens when the camera dives in)
      const dg = new THREE.SphereGeometry(1, 30, 8, 0, TAU, 0, 0.7); dg.rotateX(PI / 2); dg.translate(0, 0, -Math.cos(0.7));
      const ir = new THREE.Mesh(dg, irisMembrane(PAL.sinew, Math.sin(0.7))); ir.scale.set(((a + 0.06) * 1.14) / Math.sin(0.7), ((b + 0.06) * 1.14) / Math.sin(0.7), 1.4); ir.position.z = 0.95; ir.renderOrder = 8; fr.add(ir); sec.iris = ir;
      // bone girders from the housing out into the meat
      const bk = new Kit(); for (const t of [0.75 + (sec.no % 2) * 1.6, 3.9 + (sec.no % 2) * 1.6]) { const [qx, qy] = sqPt(a + 0.7, b + 0.7, t), P = fr.localToWorld(V3(qx, qy, -0.3)), d = P.clone().sub(pos).setZ(0).normalize().multiplyScalar(0.75).add(V3(0, 0, -0.66)).normalize();
        const bq = d.dot(P), cq = P.lengthSq() - (RIN - 0.6) ** 2, tt = -bq + Math.sqrt(Math.max(0, bq * bq - cq)); bones(bk, P, P.clone().addScaledVector(d, Math.min(tt, 10)), 0.5); }
      const bm = bk.mesh({ shadow: false, receive: true }); this.root.add(bm);
      sec.plateAt = [0, -(b + 1.35), 0.95];
    } else {
      W = gw + 1.9; H = gh + 1.9; sec.a = W / 2; sec.b = H / 2;
      k.add(M.body, cbox(W, H, 0.36, 0.1), [0, 0, mz - 0.2]); k.add(paint(PAL.black, { uvs: 0.5 }), cbox(gw + 0.4, gh + 0.4, 0.06, 0.02), [0, 0, mz - 0.01]);
      for (const s of [-1, 1]) { k.add(M.trim, cbox(W + 0.2, 0.34, 0.5, 0.08), [0, s * (H / 2 + 0.05), mz + 0.02]); k.add(M.trim, cbox(0.34, H, 0.5, 0.08), [s * (W / 2 + 0.05), 0, mz + 0.02]); }
      k.add(M.hz, cbox(W * 0.6, 0.18, 0.06, 0.02), [0, -(H / 2 + 0.05), mz + 0.3]);
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { k.add(M.brass, prism(6, 0.12, 0.1), [sx * (W / 2 + 0.05), sy * (H / 2 + 0.05), mz + 0.3], RX);
        // legs back into the body + meat grafts where they bite in
        if (!gun) { const P = fr.localToWorld(V3(sx * (W / 2 - 0.6), sy * (H / 2 - 0.6), mz - 0.4)), Q = P.clone().normalize().multiplyScalar(RB - 0.6); const kk = new Kit(); seg(kk, M.steel, P, Q, 0.22, 6); kk.add(flesh(PAL.flesh, { glow: 0.1 }), new THREE.IcosahedronGeometry(0.9, 1), Q.toArray(), [0, 0, 0], [1, 1, 0.55]); const lm = kk.mesh({ shadow: true, receive: true }); this.root.add(lm); } }
      sec.plateAt = [0, -(H / 2 + 0.62), mz + 0.33];
      if (gun) { // hang the rack under the rifle: two chains of links + cables
        const kk = new Kit(); for (const s of [-1, 1]) { const A = fr.localToWorld(V3(s * (W / 2 - 0.8), H / 2, mz)), B = V3(A.x + s * 1.2, 11.6, 12); seg(kk, M.steel, A, B, 0.16, 6); }
        const lm = kk.mesh({ shadow: true, receive: true }); this.root.add(lm); }
    }
    sec.W = W; sec.H = H;
    // stencil plate
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.05), new THREE.MeshStandardMaterial({ map: stencilTex([`${sec.no} ${L.name}`, L.role], { w: 512, h: 128, size: 32, seed: sec.no * 7 }), roughness: 0.55, metalness: 0.35, envMapIntensity: 0.6 }));
    pl.position.set(...sec.plateAt); fr.add(pl); for (const s of [-1, 1]) k.add(M.brass, prism(6, 0.07, 0.06), [sec.plateAt[0] + s * 1.95, sec.plateAt[1], sec.plateAt[2] + 0.02], RX);
    // header manifold: the section's feed (every root socket hangs off it)
    const xs = lay.roots.map((n) => lay.pos[n.id][1]), hx = -gw / 2 - 0.55, y0 = Math.min(...xs), y1 = Math.max(...xs); sec.hx = hx;
    k.add(M.brass, prism(10, 0.17, y1 - y0 + 0.7), [hx, (y0 + y1) / 2, mz + 0.12]); for (const y of [y0 - 0.35, y1 + 0.35]) k.add(M.steel, prism(10, 0.22, 0.12), [hx, y, mz + 0.12]);
    k.add(M.red, new THREE.TorusGeometry(0.2, 0.04, 4, 12), [hx, y1 + 0.55, mz + 0.12], RX);
    const hm = k.mesh({ shadow: true, receive: true }); fr.add(hm); sec.housing = hm;
    // sealed: crossed hazard beams + a padlock box over the front
    if (sec.ch2) { const sk = new Kit(), R = Math.hypot(sec.a, sec.b) * 1.9; for (const s of [-1, 1]) sk.add(hazard(), cbox(R, 0.55, 0.22, 0.05), [0, 0, room ? 1.5 : 0.8], [0, 0, s * Math.atan2(sec.b, sec.a)]);
      sk.add(paint(PAL.crimson), cbox(1.0, 1.1, 0.5, 0.1), [0, 0, room ? 1.75 : 1.05]); sk.add(metal(PAL.steel2), new THREE.TorusGeometry(0.32, 0.08, 5, 10, PI), [0, 0.55, room ? 1.75 : 1.05]);
      sec.straps = sk.mesh({ shadow: true }); fr.add(sec.straps); sec.strapT = 0; }
    // hover outline + pick proxy
    const og = room ? new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 72 }, (_, i) => V3(...sqPt(sec.a + 0.95, sec.b + 0.95, (i / 72) * TAU), 0)), true), 96, 0.07, 4, true)
      : new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V3(-W / 2 - 0.4, -H / 2 - 0.4), V3(W / 2 + 0.4, -H / 2 - 0.4), V3(W / 2 + 0.4, H / 2 + 0.4), V3(-W / 2 - 0.4, H / 2 + 0.4)], true, 'catmullrom', 0.02), 64, 0.07, 4, true);
    sec.outline = new THREE.Mesh(og, new THREE.MeshBasicMaterial({ color: PAL.hazard, transparent: true, opacity: 0, depthWrite: false })); sec.outline.position.z = room ? 1.2 : mz + 0.4; fr.add(sec.outline);
    sec.proxy = new THREE.Mesh(new THREE.BoxGeometry(W, H, 3)); sec.proxy.visible = false; sec.proxy.userData.pick = { kind: 'sec', pk }; fr.add(sec.proxy);
    const RT = ROOM_TAGS[pk];
    if (room && RT) { if (RT.length === 3) sec.tagAt = V3(...RT); else { const a = (RT[0] * PI) / 180, x = WIN[0] + Math.cos(a) * RT[1], y = WIN[1] + Math.sin(a) * RT[1]; sec.tagAt = V3(x, y, Math.sqrt(Math.max(1, RB * RB - x * x - y * y)) + 0.6); } sec.lead = true; }
    else sec.tagAt = fr.localToWorld(V3(0, gun ? -(H / 2 + 2.2) : H / 2 + 0.9, 1));
    if (room) { const d = fr.worldToLocal(sec.tagAt.clone()).setZ(0).normalize(), kk = sqK(d.x, d.y, sec.a + 0.86, sec.b + 0.86); sec.leadAt = fr.localToWorld(V3(d.x * kk, d.y * kk, 1.1)); }
    else sec.leadAt = fr.localToWorld(V3(0, 0, 1.2));
    // sockets
    for (const n of lay.nodes) { const [px, py] = lay.pos[n.id]; const sl = { id: n.id, n, pk, sec, x: px, y: py, state: null, stage: 1, k: 0, jaw: 1.22, hov: 0, ph: Math.random() * TAU, pipesIn: [], pipesOut: [] }; sl.world = fr.localToWorld(V3(px, py, mz + 0.7)); sec.slots.push(sl); this.slots.set(n.id, sl); }
    // veins: header -> tier 0, req -> node (inside this branch)
    const ids = new Set(lay.nodes.map((n) => n.id)), sk = new Kit(), zp = mz + 0.12;
    const vein = (from, to, pts) => { const path = polyPath(pts), len = path.getLength(), seg2 = Math.max(10, Math.round(len * 7));
      sk.add(sec.M.glass, new THREE.TubeGeometry(path, seg2, 0.13, 7, false)); const core = new THREE.Mesh(new THREE.TubeGeometry(path, seg2, 0.085, 6, false), pipeFluid(L.fluid)); core.material.uniforms.uLen.value = len;
      fr.add(core); const p = { from, to, core, u: core.material.uniforms, fill: 1, sec }; sec.pipes.push(p); this.pipes.push(p); this.slots.get(to)?.pipesIn.push(p); if (from) this.slots.get(from)?.pipesOut.push(p);
      for (const q of [pts[0], pts[pts.length - 1]]) sk.add(sec.M.brass, prism(8, 0.17, 0.12), q.toArray(), [0, 0, PI / 2]); };
    for (const n of lay.roots) { const [px, py] = lay.pos[n.id]; vein(null, n.id, [V3(hx, py, zp), V3(px - 0.62, py, zp)]); }
    let ei = 0; for (const n of lay.nodes) for (const r of n.req || []) { if (!ids.has(r)) continue; const [ax, ay] = lay.pos[r], [bx, by] = lay.pos[n.id];
      const xm = (ax + bx) / 2 + ((ei++ % 3) - 1) * 0.16; vein(r, n.id, Math.abs(ay - by) < 0.01 ? [V3(ax + 0.62, ay, zp), V3(bx - 0.62, by, zp)] : [V3(ax + 0.62, ay, zp), V3(xm, ay, zp), V3(xm, by, zp), V3(bx - 0.62, by, zp)]); }
    if (sk.parts.length) fr.add(sk.mesh({ shadow: false, receive: true }));
    this.sections.set(pk, sec); this.order.push(pk);
  }
  // the big arteries: every section's header is fed from the cavity / the shell; brass clamp bands along them
  buildVeins() {
    const k = new Kit(), vm = flesh('#6e1420', { tex: { fascia: 2.5, veins: 0.5, fat: 0 }, glow: 0.12 }), band = metal(PAL.brass);
    for (const sec of this.sections.values()) {
      const A = sec.frame.localToWorld(V3(sec.hx, 0, sec.mz + 0.12)), out = sec.frame.localToWorld(V3(sec.hx - 1.6, 0.4, sec.mz - 0.2));
      let E; if (sec.room) E = A.clone().setZ(-RIN * 0.7).multiplyScalar(0.92); else if (sec.gun) E = V3(35, -10, 10); else E = A.clone().normalize().multiplyScalar(RB - 1);
      const mid = out.clone().lerp(E, 0.5).add(sec.room ? V3(0, 0, -2) : sec.gun ? V3(0, -3, 2) : A.clone().normalize().multiplyScalar(1.5));
      const c = new THREE.CatmullRomCurve3([A, out, mid, E]); k.add(vm, new THREE.TubeGeometry(c, 30, sec.gun ? 0.42 : 0.34, 7, false));
      for (const t of [0.22, 0.5, 0.78]) { const P = c.getPointAt(t), T = c.getTangentAt(t); k.add(band, prism(10, sec.gun ? 0.52 : 0.44, 0.22), P.toArray(), eulerTo(T)); }
    }
    // the rifle's feed lines from the rack
    const m = k.mesh({ shadow: true, receive: true }); this.root.add(m);
  }
  buildDrift() {
    // red blood cells in the plasma around the machine, fat granules floating in the cavity
    const n = 46, im = new THREE.InstancedMesh(rbcGeo(), flesh('#b3242c', { tex: { fibre: 0.2, fat: 0, veins: 0.3, fascia: 0.5 }, glow: 0.14 }), n); im.frustumCulled = false; this.rbc = [];
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, r = 48 + Math.random() * 46, y = (Math.random() - 0.5) * 90, z = -30 - Math.random() * 60; this.rbc.push({ p: V3(Math.cos(a) * r, y, z + Math.sin(a) * 10), r: V3(Math.random() * 6, Math.random() * 6, 0), s: 2.2 + Math.random() * 2.2, v: 0.5 + Math.random() * 1.2, w: (Math.random() - 0.5) * 0.4 }); }
    this.scene.add(im); this.rbcMesh = im;
    const gn = 70, gm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), liquid(PAL.fat, { glow: 0.4 }), gn); gm.frustumCulled = false; this.gran = [];
    for (let i = 0; i < gn; i++) { let p; for (let j = 0; j < 20; j++) { p = V3((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 34 - 8, -18 + Math.random() * 14); if (p.length() < RIN - 2) break; } this.gran.push({ p, s: 0.15 + Math.random() * 0.35, ph: Math.random() * TAU }); }
    this.root.add(gm); this.granMesh = gm;
    // sparks for installs
    this.sparkMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffb347', toneMapped: false }), 96); this.sparkMesh.frustumCulled = false; this.sparkMesh.count = 0; this.root.add(this.sparkMesh); this.sparks = [];
  }
  // one socket (cloned template: shared geometry, own lamp)
  buildSocket(sl) {
    const T = this.mountT, g = new THREE.Group(), fr = sl.sec.frame; g.position.set(sl.x, sl.y, sl.sec.mz); fr.add(g); sl.g = g;
    const lampM = T.lampMat.clone(); const base = T.base.clone(); base.material = (Array.isArray(T.base.material) ? T.base.material : [T.base.material]).map((m) => (m === T.lampMat ? lampM : m)); if (base.material.length === 1) base.material = base.material[0];
    const jaws = T.jaws.clone(), cover = T.cover.clone(), ring = T.ring.clone(); ring.material = T.ring.material.clone();
    g.add(base, jaws, cover, ring); Object.assign(sl, { base, jaws, cover, ring, lamp: lampM });
    sl.proxy = new THREE.Mesh(new THREE.BoxGeometry(2, 2.1, 2.2)); /* a socket pitch wide: generous hit target */ sl.proxy.position.z = 0.75; sl.proxy.visible = false; sl.proxy.userData.pick = { kind: 'slot', id: sl.id }; g.add(sl.proxy);
  }
  buildSlotPart(sl) {
    try { const P = buildPart(sl.n, sl.pk, sl.sec.M, LAMP.amber); sl.part = P; sl.anims = P.anims; P.group.position.z = 0.13; sl.g?.add(P.group); this.shadowFor(sl.sec, sl.sec.cast); this.paintSlot(sl, true); }
    catch (e) { console.warn('[genome] part', sl.id, e); sl.part = { group: new THREE.Group(), anims: [], lampMat: null }; }
  }
  // ---------------------------------------------------------------- state
  owned(id) { const s = this.slots.get(id); return !!S.nodes?.[id] && !s?.pending; }
  sealedNow(sec) { return !!sec.ch2 && (hatchShut() || (this.unseal && !this.unseal.done)); }
  stateOf(id) {
    const s = this.slots.get(id); if (!s) return 'lock'; if (this.sealedNow(s.sec)) return 'sealed'; if (this.owned(id)) return 'own'; if (S.nodes?.[id]) return 'ready';
    if ((s.n.req || []).some((r) => !S.nodes?.[r]) || (s.n.reqSkill && !hasSkill(s.n.reqSkill))) return 'lock';
    return canAfford(s.n.cost || {}) ? 'ready' : 'poor';
  }
  secStats(pk) { const s = this.sections.get(pk); if (!s) return { own: 0, n: 0, ready: 0 }; let own = 0, ready = 0; for (const sl of s.slots) { const st = this.stateOf(sl.id); if (st === 'own') own++; else if (st === 'ready') ready++; } return { own, n: s.slots.length, ready, sealed: this.sealedNow(s) }; }
  sync(force) { if (!this.base) return; for (const sl of this.slots.values()) this.paintSlot(sl, force); }
  paintSlot(sl, force) {
    const st = this.stateOf(sl.id); if (st === sl.state && !force) return; sl.state = st; if (!sl.base) return;
    const own = st === 'own', open = st === 'ready' || st === 'poor';
    sl.cover.visible = !own && !open; if (sl.part) sl.part.group.visible = own || open || !!sl.reveal || !!sl.inst;
    if (force) { sl.stage = own ? 0 : 1; sl.k = own ? 1 : 0; sl.jaw = own || !open ? 1 : 1.22; }
    for (const p of sl.pipesIn) if (!p.anim) p.fill = 1;
  }
  install(id) { const sl = this.slots.get(id); if (!sl) return false; sl.pending = true; sl.inst = { t: 0, s0: sl.stage }; if (sl.part) sl.part.group.visible = true; for (const p of sl.pipesOut) { p.anim = true; p.fill = 0; } return true; }
  refuse(id) { const sl = this.slots.get(id); if (sl) sl.deny = 0.5; }
  // focus: which room's iris is open, which section casts shadows
  setFocus(f) {
    this.focus = f; const pk = f.level >= 2 ? f.pk : null;
    for (const sec of this.sections.values()) this.shadowFor(sec, sec.pk === pk);
    for (const sl of this.slots.values()) { const r = f.level === 3 && f.id === sl.id; if (r !== !!sl.reveal) { sl.reveal = r; sl.state = null; this.paintSlot(sl); } }
  }
  shadowFor(sec, on) { sec.cast = on; for (const sl of sec.slots) sl.part?.group.traverse((o) => { if (o.isMesh) o.castShadow = on; }); }
  pickList(level, pk) {
    const L = []; for (const s of this.sections.values()) { if (level >= 2 && s.pk === pk) { for (const sl of s.slots) if (sl.proxy) L.push(sl.proxy); } else L.push(s.proxy); } return L;
  }
  // camera target for the key light / shadow box
  aimLight(center, radius) {
    const d = V3(-0.45, 0.62, 0.64).normalize(); this.key.target.position.copy(center); this.key.position.copy(center).addScaledVector(d, 120);
    const c = this.key.shadow.camera, r = Math.max(6, radius); if (Math.abs(c.right - r) > r * 0.05) { c.left = c.bottom = -r; c.right = c.top = r; c.updateProjectionMatrix(); }
  }
  // L3 macro lamp: hangs between the lens and the part, a little above, fades with the level
  macroAt(on, eye, look, dt) {
    const m = this.macro; m.intensity += ((on ? 16 : 0) - m.intensity) * Math.min(1, dt * 5);
    m.position.copy(look).lerp(eye, 0.4); m.position.y += 1.1;
  }
  // ---------------------------------------------------------------- per frame
  update(dt, t) {
    this.t = t; U.time.value = t; const hb = t * 1.25, ph = hb - Math.floor(hb); U.beat.value = Math.exp(-ph * 9) + 0.55 * Math.exp(-Math.max(0, ph - 0.18) * 11) * (ph > 0.18 ? 1 : 0);
    if (!this.base) return;
    const br = 1 + Math.sin(t * 1.05) * 0.004 + U.beat.value * 0.0025; this.shell.scale.setScalar(br);
    this.face?.update?.(dt);
    for (const h of this.hands) { h.y0 ??= h.handPivot.position.y; h.handPivot.position.y = h.y0 + Math.sin(t * 1.3 + h.side) * 0.35; }
    if (this.gun) this.gun.rotation.z = 0.1 + Math.sin(t * 0.9) * 0.012;
    // sections
    for (const sec of this.sections.values()) {
      const want = this.focus.level >= 2 && this.focus.pk === sec.pk && !this.sealedNow(sec) ? 1 : 0; sec.open = damp(sec.open, want, want ? 3.2 : 5, dt);
      if (sec.iris) { sec.iris.material.userData.u.uOpen.value = easeIO(clamp01(sec.open)); sec.iris.visible = sec.open < 0.985; }
      const hv = this.hover?.kind === 'sec' && this.hover.pk === sec.pk ? 1 : 0; sec.hov = damp(sec.hov, hv, 12, dt); sec.outline.material.opacity = sec.hov * (0.55 + 0.35 * Math.sin(t * 6)); sec.outline.visible = sec.hov > 0.02;
      if (sec.straps) { const sh = this.sealedNow(sec); if (!sh && !sec.strapGone && !sec.strapArm) { sec.straps.visible = false; sec.strapGone = true; }
        if (!sh && !sec.strapGone) { sec.strapT += dt; const k = clamp01(sec.strapT / 1.1); sec.straps.position.set(0, -k * k * 14, k * 6); sec.straps.rotation.set(k * 1.2, 0, k * 0.8); if (k >= 1) { sec.straps.visible = false; sec.strapGone = true; } }
        else if (sh) { sec.strapArm = true; sec.straps.visible = true; sec.strapGone = false; sec.strapT = 0; sec.straps.position.set(0, 0, 0); sec.straps.rotation.set(0, 0, 0); } }
    }
    if (this.unseal && !this.unseal.done && (this.unseal.t += dt) > 0.4) { this.unseal.done = true; this.cue('unseal'); this.sync(true); }
    // sockets + parts
    for (const sl of this.slots.values()) this.tickSlot(sl, dt, t);
    // veins
    for (const p of this.pipes) {
      const on = p.from ? this.owned(p.from) || !!this.slots.get(p.from)?.inst : !this.sealedNow(p.sec), to = this.slots.get(p.to)?.state;
      if (p.anim) { p.fill = Math.min(1, p.fill + dt * 1.5); if (p.fill >= 1) p.anim = false; }
      p.u.uOn.value = on ? 1 : 0; p.u.uFill.value = on ? p.fill : 0; p.u.uSurge.value = Math.max(p.surge || 0, to === 'ready' ? 0.25 + 0.25 * Math.sin(t * 5) : 0); if (p.surge) p.surge = Math.max(0, p.surge - dt * 1.4);
    }
    // drift
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = V3();
    this.rbc.forEach((r, i) => { r.p.y += r.v * dt; if (r.p.y > 50) r.p.y = -50; r.r.x += r.w * dt; r.r.y += r.w * 0.7 * dt; q.setFromEuler(e.set(r.r.x, r.r.y, 0)); m.compose(r.p, q, sc.set(r.s, r.s, r.s)); this.rbcMesh.setMatrixAt(i, m); });
    this.rbcMesh.instanceMatrix.needsUpdate = true;
    this.gran.forEach((g, i) => { const p = V3(g.p.x + Math.sin(t * 0.3 + g.ph) * 0.4, g.p.y + Math.sin(t * 0.4 + g.ph * 2) * 0.5, g.p.z); q.setFromEuler(e.set(t * 0.2 + g.ph, g.ph, 0)); m.compose(p, q, sc.setScalar(g.s)); this.granMesh.setMatrixAt(i, m); });
    this.granMesh.instanceMatrix.needsUpdate = true;
    // sparks
    let n = 0; for (const s of this.sparks) { s.life -= dt; if (s.life <= 0) continue; s.v.y -= 9 * dt; s.p.addScaledVector(s.v, dt); const z = s.size * Math.min(1, s.life * 4), sp = s.v.length(); q.setFromUnitVectors(_z, _v.copy(s.v).divideScalar(sp || 1)); m.compose(s.p, q, sc.set(z * 0.35, z * 0.35, z * (1 + sp * 0.32))); this.sparkMesh.setMatrixAt(n++, m); if (n >= 96) break; }
    this.sparks = this.sparks.filter((s) => s.life > 0); this.sparkMesh.count = n; this.sparkMesh.instanceMatrix.needsUpdate = true;
  }
  tickSlot(sl, dt, t) {
    if (!sl.base) return; this.paintSlot(sl);
    const st = sl.state, own = st === 'own', open = st === 'ready' || st === 'poor', I = sl.inst;
    const hv = (this.hover?.kind === 'slot' && this.hover.id === sl.id) || (this.focus.level === 3 && this.focus.id === sl.id) ? 1 : 0; sl.hov = damp(sl.hov, hv, 12, dt);
    if (I) { I.t += dt; const T1 = 0.55;
      sl.stage = I.t < T1 ? I.s0 * (1 - easeIn(I.t / T1)) : Math.max(0, Math.sin(Math.min(1, (I.t - T1) / 0.18) * PI) * 0.05);
      if (!I.clamped && I.t >= T1) { I.clamped = true; sl.pending = false; sl.state = null; this.paintSlot(sl); this.burst(sl); for (const p of sl.pipesIn) p.surge = 1; this.cue('clamp', sl); }
      if (I.clamped) sl.k = easeIO(clamp01((I.t - T1) / 0.9));
      if (I.t > 1.7) { sl.inst = null; sl.stage = 0; sl.k = 1; this.cue('done', sl); }
    } else { sl.stage = damp(sl.stage, own ? 0 : 1, 6, dt); sl.k = damp(sl.k, own ? 1 : 0, 3, dt); }
    const jt = I ? (I.clamped ? 1 : 1.22) : own || !open ? 1 : 1.22; sl.jaw = damp(sl.jaw, jt, I?.clamped ? 30 : 8, dt); sl.jaws.scale.set(sl.jaw, sl.jaw, 1);
    // lamps + ring
    const blink = Math.sin(t * 6 + sl.ph) > 0, deny = sl.deny > 0 ? (sl.deny -= dt, Math.sin(t * 40) > 0) : false;
    const col = deny ? LAMP.red : I && !I.clamped ? (Math.sin(t * 22) > 0 ? LAMP.amber : LAMP.off) : own ? LAMP.green : st === 'ready' ? (blink ? LAMP.amber : '#6a3a10') : st === 'poor' ? '#8a3a16' : st === 'lock' ? '#5a1410' : LAMP.off;
    sl.lamp.color.set(col);
    const ringOn = (st === 'ready' && !own) || sl.hov > 0.05 || deny; sl.ring.visible = ringOn; if (ringOn) { sl.ring.material.color.set(deny ? LAMP.red : sl.hov > 0.5 ? '#fff0d8' : LAMP.amber); sl.ring.material.opacity = 0.45 + 0.4 * Math.sin(t * 5 + sl.ph) * (sl.hov > 0.5 ? 0.3 : 1); }
    const P = sl.part; if (!P) return;
    const bob = sl.stage * (0.06 * Math.sin(t * 1.6 + sl.ph)), G = P.group; G.position.z = 0.13 + sl.stage * 0.95 + bob; G.rotation.z = sl.stage * 0.18 * Math.sin(t * 0.6 + sl.ph); G.rotation.x = -sl.stage * 0.1; G.scale.setScalar(1 + sl.hov * 0.05);
    if (P.lampMat) P.lampMat.color.set(sl.k > 0.5 ? P.lampCol || LAMP.amber : LAMP.off);
    const k = sl.k; if (k < 0.002 && !sl.animDirty) return; sl.animDirty = k >= 0.002;
    for (const a of sl.anims) this.anim(a, k, t, dt);
  }
  anim(a, k, t, dt) {
    const o = a.o, b = a.base, s = a.speed ?? 1, amp = a.amp ?? 0.1, ax = a.axis || 'z', x = t * s + a.ph;
    switch (a.type) {
      case 'spin': if (a.step) { const st = x / TAU * a.step / 2, f = st - Math.floor(st); a.acc = (Math.floor(st) + easeIO(Math.min(1, f * 2))) * (TAU / a.step); o.rotation[ax] = b.r[ax] + a.acc * Math.min(1, k * 1.2); } else { a.acc = (a.acc || 0) + s * dt * k; o.rotation[ax] = b.r[ax] + a.acc; } break;
      case 'needle': o.rotation.z = b.r.z + (Math.sin(x) * 0.5 + Math.sin(x * 3.7) * 0.12 - 0.3) * amp * k - (1 - k) * 0.9; break;
      case 'pump': { const w = a.sharp ? Math.pow(Math.abs(Math.sin(x)), 6) : Math.sin(x) * 0.5 + 0.5; o.position[ax] = b.p[ax] + w * amp * k; break; }
      case 'level': o.scale.y = b.s.y * lerp(1, (a.lo ?? 0.3) + (1 - (a.lo ?? 0.3)) * (0.5 + 0.5 * Math.sin(t * 0.7 + a.ph)), k); break;
      case 'swing': o.rotation[ax] = b.r[ax] + Math.sin(x) * amp * k; break;
      case 'pulse': o.scale.setScalar(b.s.x * (1 + (Math.sin(x) * 0.5 + 0.5) * amp * k)); break;
      case 'squash': { const w = (Math.sin(x) * 0.5 + 0.5) * amp * k; o.scale.set(b.s.x * (1 + w * 0.5), b.s.y * (1 - w), b.s.z * (1 + w * 0.5)); break; }
    }
  }
  burst(sl) {
    const P = sl.sec.frame.localToWorld(V3(sl.x, sl.y, sl.sec.mz + 0.4)), N = sl.sec.normal, R = sl.sec.right, Up = sl.sec.up;
    for (let i = 0; i < 26; i++) { const a = Math.random() * TAU, sp = 2 + Math.random() * 5; this.sparks.push({ p: P.clone().addScaledVector(R, Math.cos(a) * 0.5).addScaledVector(Up, Math.sin(a) * 0.5), v: R.clone().multiplyScalar(Math.cos(a) * sp).addScaledVector(Up, Math.sin(a) * sp + 2).addScaledVector(N, 1 + Math.random() * 3), life: 0.3 + Math.random() * 0.4, size: 0.05 + Math.random() * 0.06 }); }
  }
  // the whole machine's framing box (L1)
  bounds() { return { c: V3(7.5, 3, 11), w: 124, h: 76 }; }
}
