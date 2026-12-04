// HUD art helpers (round 5): the field-kit HUD itself lives in cell/fieldkit.js. This file keeps
//  · hudDigits(str, F, col): hand-drawn counter digits (pix.js DIG6 / DIG4 / DIG3) with an ink outline, cached
//  · gunSprite(id, look, {w, h, yaw}): bakes the real gun model into a crisp pixel sprite (notes, menus)
//  · gunColor(id)
import * as THREE from 'three';
import { buildGun } from '../gfx/guns.js';
import * as ARS from '../game/arsenal.js';
import { S } from '../game/state.js';
import { C, cv, outline, ramp, drawDigits, digitsW, DIG6 } from './pix.js';

const K = C.void;
const DCACHE = new Map();
function digits(str, F = DIG6, col = '#f4f1e8', gap = 1) {
  const key = str + F.w + col + gap; let c = DCACHE.get(key); if (c) return c;
  const w = Math.max(1, digitsW(String(str).length, F, gap)), t = cv(w, F.h); drawDigits(t.getContext('2d'), str, 0, 0, col, F, gap);
  c = outline(t, K, true); DCACHE.set(key, c); if (DCACHE.size > 300) DCACHE.delete(DCACHE.keys().next().value); return c;
}


// ================================================================ gun sprites (pause dossier, notes)
const SS = 4;
let GR = null, failed = false;
const cache = new Map();
const v3 = new THREE.Vector3();
const WEAPONS = () => ARS.WEAPONS || {};
function renderer(w, h) {
  if (failed) return null;
  if (!GR) {
    try {
      const c = document.createElement('canvas');
      GR = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      GR.setPixelRatio(1); GR.outputColorSpace = THREE.SRGBColorSpace; GR.toneMapping = THREE.NoToneMapping; GR.setClearColor(0x000000, 0);
    } catch (e) { failed = true; console.warn('gun studio: no WebGL', e); return null; }
  }
  if (GR.domElement.width !== w || GR.domElement.height !== h) GR.setSize(w, h, false);
  return GR;
}
/** pixel sprite of a gun. opts: { w, h } art-px box (default 84 × 30), yaw (3/4 turn) */
export function gunSprite(id, look = S.look, { w = 84, h = 30, yaw = 0.42 } = {}) {
  const key = `${id}|${look ? Object.values(look).join(',') : ''}|${w}x${h}|${yaw}`;
  let c = cache.get(key); if (c) return c;
  try { c = bake(id, look, w, h, yaw); } catch (e) { console.warn('gunSprite', id, e); c = null; }
  if (!c) c = fallback(id, w, h);
  cache.set(key, c); if (cache.size > 48) cache.delete(cache.keys().next().value); return c;
}
export function clearGunSprites() { cache.clear(); }
function bake(id, look, W, H, yaw) {
  const r = renderer(W * SS, H * SS); if (!r) return null;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xf2eee6, 0x2a2622, 1.7));
  const key = new THREE.DirectionalLight(0xfff4e6, 2.6); key.position.set(2, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xc8ccd0, 1.2); rim.position.set(-4, 2, -5); scene.add(rim);
  const gun = buildGun(id, look); const root = new THREE.Group(); root.add(gun); scene.add(root);
  root.rotation.set(0.16, -yaw, 0.04); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gun); if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const pad = 1.1, aspect = W / H; let hw = (size.x * pad) / 2, hh = (size.y * pad) / 2; if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 100); cam.position.set(ctr.x, ctr.y, ctr.z + 20); cam.lookAt(ctr);
  r.clear(); r.render(scene, cam);
  const c = cv(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, W, H);
  const id2 = g.getImageData(0, 0, W, H), d = id2.data, on = new Uint8Array(W * H), q = (v) => Math.round((v / 255) * 11) * (255 / 11);
  for (let k = 0; k < W * H; k++) { if (d[k * 4 + 3] > 90) { on[k] = 1; for (let j = 0; j < 3; j++) d[k * 4 + j] = q(d[k * 4 + j]); d[k * 4 + 3] = 255; } else d[k * 4 + 3] = 0; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (!on[k]) continue; const e = (X, Y) => X < 0 || Y < 0 || X >= W || Y >= H || !on[Y * W + X];
    if (e(x, y + 1) || e(x + 1, y)) { d[k * 4] *= 0.45; d[k * 4 + 1] *= 0.45; d[k * 4 + 2] *= 0.45; }
    else if (e(x, y - 1)) { d[k * 4] = Math.min(255, d[k * 4] * 1.2 + 28); d[k * 4 + 1] = Math.min(255, d[k * 4 + 1] * 1.2 + 26); d[k * 4 + 2] = Math.min(255, d[k * 4 + 2] * 1.2 + 24); }
  }
  g.putImageData(id2, 0, 0);
  const out = outline(c, C.void);
  const mz = gun.userData?.muzzle; if (mz) { mz.getWorldPosition(v3); v3.project(cam); out.muzzle = { x: Math.round((v3.x * 0.5 + 0.5) * W) + 1, y: Math.round((-v3.y * 0.5 + 0.5) * H) + 1 }; }
  else out.muzzle = { x: W, y: Math.round(H * 0.4) };
  r.renderLists.dispose();
  return out;
}
function fallback(id, W, H) {
  const w = WEAPONS()[id] || WEAPONS().ab_rifle || { color: 0x8d9396, cls: 'RIFLE' }, rp = ramp(w.color), c = cv(W, H), g = c.getContext('2d');
  const L = Math.round(W * 0.85), x0 = Math.round((W - L) / 2), y0 = Math.round(H * 0.3);
  g.fillStyle = '#2a2c30'; g.fillRect(x0, y0, L, 6); g.fillRect(x0 + 4, y0 + 6, 5, 9); g.fillRect(x0 + Math.round(L * 0.45), y0 + 6, 4, 8);
  g.fillStyle = rp.c; g.fillRect(x0 + 10, y0 + 1, Math.round(L * 0.55), 2); g.fillStyle = '#4b5056'; g.fillRect(x0, y0, L, 1);
  const out = outline(c, C.void); out.muzzle = { x: x0 + L + 1, y: y0 + 3 }; return out;
}
export const gunColor = (id) => '#' + ((WEAPONS()[id] || WEAPONS().ab_rifle)?.color ?? 0x8d9396).toString(16).padStart(6, '0');
export { digits as hudDigits };

// ================================================================ HUD STAGE (round 6): the field kit as REAL 3D objects
// One transparent WebGL layer over the HUD, orthographic, in screen pixels. The 2D relief straps / beds / brackets stay as
// device-resolution canvases underneath; the things you actually read — bone mask plates, the IV digest vessel, the
// magazine of antibody rounds — are lit meshes on top: warm key from the top-left, crimson rim from behind, a room
// environment for the glass / brass reflections. They sway, react to the cursor, crack and fall, slosh, eject brass.
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { fontsReady } from './cell/relief.js';

let STAGE = null;
/** the shared 3D HUD layer (created once, re-parented into the HUD root so it hides with the HUD) */
export function hudStage(parent) {
  if (!STAGE) { try { STAGE = new HudStage(); } catch (e) { console.warn('hud stage: no WebGL', e); STAGE = { off: true, add() {}, render() {}, scene: new THREE.Scene() }; } }
  if (parent && STAGE.cv && STAGE.cv.parentNode !== parent) parent.appendChild(STAGE.cv); return STAGE;
}
class HudStage {
  constructor() {
    const cv = (this.cv = document.createElement('canvas')); cv.className = 'hud3d';
    const r = (this.r = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, powerPreference: 'low-power' }));
    r.setPixelRatio(Math.min(2, devicePixelRatio || 1)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.localClippingEnabled = true; r.setClearColor(0, 0);
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(0, 1, 0, -1, -4000, 4000); this.cam.position.z = 2000;
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.35; pm.dispose();
    const key = new THREE.DirectionalLight(0xfff0dc, 2.1); key.position.set(-0.55, 0.8, 0.9); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff6a50, 1.6); rim.position.set(0.9, -0.35, -0.5); this.scene.add(rim);
    this.scene.add(new THREE.HemisphereLight(0xffe2cc, 0x4a0c16, 0.35));
    this.mx = 0.5; this.my = 0.5; addEventListener('pointermove', (e) => { this.mx = e.clientX / innerWidth; this.my = e.clientY / innerHeight; }, { passive: true });
    this.resize(); addEventListener('resize', () => this.resize());
  }
  resize() { const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false); this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px'; Object.assign(this.cam, { left: 0, right: w, top: 0, bottom: -h }); this.cam.updateProjectionMatrix(); }
  add(o) { this.scene.add(o); }
  render() { this.r.render(this.scene, this.cam); }
}
/** anchor a group to a DOM canvas: art (x, y) → screen px, y down; the group is scaled by px so children use ART units */
function anchor(g, el, px) { const b = el.getBoundingClientRect(); g.position.set(b.left, -b.top, 0); g.scale.setScalar(px); g.visible = b.width > 0; }

// ---------------------------------------------------------------- materials + textures
const M = {};
function mats() {
  if (M.bone) return M;
  M.boneSide = new THREE.MeshPhysicalMaterial({ color: 0xb8985e, roughness: 0.55, clearcoat: 0.3 });
  M.black = new THREE.MeshStandardMaterial({ color: 0x2c3034, roughness: 0.4, metalness: 0.55 });
  M.gun = new THREE.MeshStandardMaterial({ color: 0x5a6268, roughness: 0.38, metalness: 0.6 });
  M.brass = new THREE.MeshStandardMaterial({ color: 0xc8963c, roughness: 0.28, metalness: 1 });
  M.hazard = new THREE.MeshStandardMaterial({ color: 0xe8ac1c, roughness: 0.5, metalness: 0.2 });
  M.rubber = new THREE.MeshStandardMaterial({ color: 0x1c1a1a, roughness: 0.85 });
  M.vein = new THREE.MeshPhysicalMaterial({ color: 0x6a1c3a, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.2, emissive: 0x200008 });
  M.glass = new THREE.MeshPhysicalMaterial({ color: 0xfff2ea, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });
  M.tip = new THREE.MeshStandardMaterial({ color: 0xece0c6, roughness: 0.4, metalness: 0.05 });
  M.grow = new THREE.MeshPhysicalMaterial({ color: 0xd87070, roughness: 0.35, clearcoat: 0.6, transparent: true, opacity: 0.9, emissive: 0x300810 });
  M.bone = []; return M;
}
function canvasTex(w, h, paint) { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; const redo = () => { paint(c.getContext('2d'), w, h); t.needsUpdate = true; }; redo(); fontsReady.then(redo); return t; }
/** the bone face: ivory grading to yellowed cartilage, pores, a growth seam, the plate number stencilled in old blood */
function boneTex(k) {
  return canvasTex(128, 200, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#f1e7d0'); gr.addColorStop(0.7, '#dccaa2'); gr.addColorStop(1, '#bfa577'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    let s = 9 + k * 31; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '120,90,50' : '255,250,235'},${0.05 + rnd() * 0.07})`; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); }
    for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(110,70,40,0.35)'; g.beginPath(); g.arc(10 + rnd() * (w - 20), 20 + rnd() * (h - 60), 1 + rnd() * 1.6, 0, 7); g.fill(); }
    const vg = g.createRadialGradient(w * 0.4, h * 0.35, 10, w * 0.5, h * 0.5, h * 0.62); vg.addColorStop(0, 'rgba(255,250,235,0.18)'); vg.addColorStop(1, 'rgba(90,50,20,0.38)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(120,90,56,0.55)'; g.lineWidth = 2; g.beginPath(); g.moveTo(18, h * 0.62); for (let x = 18; x <= w - 18; x += 8) g.lineTo(x, h * 0.62 + Math.sin(x * 0.4 + k) * 2); g.stroke();
    g.font = '96px "Alagard"'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = 'rgba(255,240,220,0.35)'; g.fillText(String(k + 1), w / 2 + 3, h * 0.36 + 3); g.fillStyle = '#7a1018'; g.fillText(String(k + 1), w / 2, h * 0.36);
  });
}
function labelTex() {
  return canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#d9c9a0'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(120,80,40,0.25)'; for (let i = 0; i < 300; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 1);
    g.fillStyle = '#7a1018'; g.fillRect(0, 6, w, 4); g.fillRect(0, h - 10, w, 4); g.font = '32px "Alagard"'; g.textBaseline = 'middle'; g.textAlign = 'center'; g.fillStyle = '#2a1408'; g.fillText('DIGEST', w * 0.5, h / 2 + 1);
  });
}

// ---------------------------------------------------------------- bone mask plates
const PLATE = [[0, 0], [16, 0], [16, 20], [11, 25], [5, 25], [0, 20]];
const FRAGS = [[[0, 0], [7, 0], [8, 7], [8.5, 12], [3, 14], [0, 13]], [[7, 0], [16, 0], [16, 9], [12, 11], [8.5, 12], [8, 7]], [[0, 13], [3, 14], [8.5, 12], [7, 19], [5, 25], [0, 20]], [[8.5, 12], [12, 11], [16, 9], [16, 20], [11, 25], [5, 25], [7, 19]]];
const shapeOf = (pts) => { const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x - 8, y - 12.5) : s.moveTo(x - 8, y - 12.5))); s.closePath(); return s; };
let GEO = null;
function geos() {
  if (GEO) return GEO; const ex = (pts, b) => { const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: 2.2, bevelEnabled: true, bevelThickness: b * 1.4, bevelSize: b, bevelSegments: 4, curveSegments: 2 }); g.translate(0, 0, -1.3); return g; };
  GEO = { plate: ex(PLATE, 1.1), frags: FRAGS.map((f) => ex(f, 0.5)), clip: new RoundedBoxGeometry(20, 10, 3.2, 2, 1.1), rivet: new THREE.SphereGeometry(1.2, 10, 8), stripe: new THREE.BoxGeometry(19, 0.9, 0.4) };
  for (const g of [GEO.plate, ...GEO.frags]) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 16 + 0.5, uv.getY(i) / 25 + 0.5); }
  return GEO;
}

export class Vitals3D {
  /** L: fieldkit layout constants { X0, PL_W, PL_H, PL_STEP, PL_Y, POCK_Y, BOT_W, STRAP_Y } */
  constructor(stage, L) {
    this.st = stage; this.L = L; this.g = new THREE.Group(); stage.add(this.g); mats(); geos(); this.plates = []; this.frags = []; this.fx = []; this.t = 0; this.last = null; this.gain = {};
    this.buildBottle();
  }
  plate(k) {
    let p = this.plates[k]; if (p) return p; const L = this.L, G = geos();
    M.bone[k] ||= new THREE.MeshPhysicalMaterial({ map: boneTex(k), roughness: 0.42, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.4, emissive: 0x000000 });
    const pivot = new THREE.Group(), mesh = new THREE.Mesh(G.plate, [M.bone[k], M.boneSide]); mesh.position.y = 8.5; pivot.add(mesh);
    const grow = new THREE.Mesh(G.plate, M.grow); grow.position.y = 8.5; grow.visible = false; pivot.add(grow);
    const clip = new THREE.Group(), body = new THREE.Mesh(G.clip, M.black); clip.add(body);
    const stripe = new THREE.Mesh(G.stripe, M.hazard); stripe.position.set(0, -3.2, 1.65); clip.add(stripe);
    for (const sx of [-7.5, 7.5]) { const r = new THREE.Mesh(G.rivet, M.brass); r.position.set(sx, 0.6, 1.4); r.scale.set(1, 1, 0.6); clip.add(r); }
    const cx = L.X0 + k * L.PL_STEP + L.PL_W / 2; pivot.position.set(cx, -(L.PL_Y + L.PL_H - 4), 3); clip.position.set(cx, -(L.POCK_Y + 5.5), 11);
    this.g.add(pivot, clip); p = this.plates[k] = { pivot, mesh, grow, clip, mat: M.bone[k], cx }; return p;
  }
  burst(k) {
    const p = this.plates[k]; if (!p) return; p.mesh.updateWorldMatrix(true, false); const G = geos();
    FRAGS.forEach((f, i) => {
      const m = new THREE.Mesh(G.frags[i], [p.mat.clone(), M.boneSide.clone()]); m.material.forEach((mm) => { mm.transparent = true; }); const c = f.reduce((a, [x, y]) => [a[0] + x / f.length, a[1] + y / f.length], [0, 0]);
      m.position.set(p.cx, p.pivot.position.y + 8.5, 6); m.rotation.copy(p.pivot.rotation); this.g.add(m);
      const dx = c[0] - 8, dy = c[1] - 12.5; this.frags.push({ m, vx: dx * 7 + (Math.random() - 0.5) * 20, vy: dy * 5 + 40 + Math.random() * 30, vz: 30 + Math.random() * 40, w: [(Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10], t: 0 });
    });
    for (let i = 0; i < 7; i++) { const d = new THREE.Mesh(geos().rivet, new THREE.MeshStandardMaterial({ color: 0xa0101e, roughness: 0.2, transparent: true })); d.scale.setScalar(0.5 + Math.random() * 0.6); d.position.set(p.cx + (Math.random() - 0.5) * 8, p.pivot.position.y + 10, 8); this.g.add(d); this.frags.push({ m: d, vx: (Math.random() - 0.5) * 70, vy: 30 + Math.random() * 60, vz: 0, w: [0, 0, 0], t: 0, drop: 1 }); }
  }
  buildBottle() {
    const B = (this.bottle = new THREE.Group()); B.position.set(16, -57, 4); this.g.add(B);
    const out = [[0.01, 0], [10, 0], [12.6, 1.2], [13.8, 4], [13.8, 27], [12.8, 31], [9, 39], [5.4, 42], [5.2, 49]].map(([r, y]) => new THREE.Vector2(r, y));
    const inn = [[0.01, 1.4], [9.5, 1.4], [12, 3], [12.4, 5], [12.4, 27], [11.4, 30.5], [7.8, 38], [4.2, 41], [4.1, 48]].map(([r, y]) => new THREE.Vector2(r, y));
    this.clipP = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    this.fluidM = new THREE.MeshPhysicalMaterial({ color: 0x8a0818, roughness: 0.16, clearcoat: 1, emissive: 0x1a0004, transparent: true, opacity: 0.97, side: THREE.DoubleSide, clippingPlanes: [this.clipP] });
    this.fluid = new THREE.Mesh(new THREE.LatheGeometry(inn, 28), this.fluidM); this.fluid.renderOrder = 1; B.add(this.fluid);
    this.surf = new THREE.Mesh(new THREE.CircleGeometry(12.3, 28), new THREE.MeshPhysicalMaterial({ color: 0xc0283a, roughness: 0.08, clearcoat: 1, emissive: 0x200408 })); this.surf.renderOrder = 1; B.add(this.surf);
    const glass = new THREE.Mesh(new THREE.LatheGeometry(out, 32), M.glass); glass.renderOrder = 3; B.add(glass);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(14.05, 14.05, 9, 32, 1, true, -1.25, 2.5), new THREE.MeshStandardMaterial({ map: labelTex(), roughness: 0.7, side: THREE.DoubleSide })); band.position.y = 22; band.renderOrder = 4; B.add(band);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(14.1, 0.9, 8, 40), M.brass); strap.rotation.x = Math.PI / 2; strap.position.y = 6.5; B.add(strap);
    const crimp = new THREE.Mesh(new THREE.CylinderGeometry(6.1, 6.1, 3, 24), M.brass); crimp.position.y = 47.5; B.add(crimp);
    const stop = new THREE.Mesh(new THREE.CylinderGeometry(5.3, 5.8, 6, 20), M.rubber); stop.position.y = 52; B.add(stop);
    for (const y of [50.5, 53]) { const r = new THREE.Mesh(new THREE.TorusGeometry(5.7, 0.45, 6, 24), M.rubber); r.rotation.x = Math.PI / 2; r.position.y = y; B.add(r); }
    const L = this.L, curve = new THREE.CatmullRomCurve3([new THREE.Vector3(16, -1, 6), new THREE.Vector3(23, 3, 7), new THREE.Vector3(L.BOT_W, -2, 7), new THREE.Vector3(L.BOT_W + 5, -(L.STRAP_Y - 3), 5)]);
    this.tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 1.15, 8), M.vein.clone()); this.g.add(this.tube);
    this.bub = []; for (let i = 0; i < 10; i++) { const b = new THREE.Mesh(geos().rivet, new THREE.MeshPhysicalMaterial({ color: 0xffd0c8, roughness: 0.05, transparent: true, opacity: 0.7, clippingPlanes: [this.clipP] })); b.visible = false; B.add(b); this.bub.push({ m: b, on: false }); }
    this.germs = [];
  }
  digest(col) { const m = new THREE.Mesh(geos().rivet, new THREE.MeshStandardMaterial({ color: col, roughness: 0.4, emissive: col, emissiveIntensity: 0.2, transparent: true })); m.scale.setScalar(2.2); m.position.set((Math.random() - 0.5) * 10, 30, 2); this.bottle.add(m); this.germs.push({ m, vy: 0, life: 1 }); }
  /** s: { el, px, n, masks, focusing, fp, vessel, slosh, beat, dead } */
  update(dt, s) {
    const L = this.L; this.t += dt; anchor(this.g, s.el, s.px); if (!this.g.visible) return; const st = this.st, mx = (st.mx - 0.5) * 2, my = (st.my - 0.5) * 2;
    if (this.last != null && s.masks !== this.last) { if (s.masks < this.last) for (let k = s.masks; k < this.last; k++) this.burst(k); else for (let k = this.last; k < s.masks; k++) this.gain[k] = 0; }
    this.last = s.masks;
    for (let k = 0; k < Math.max(s.n, this.plates.length); k++) {
      const p = this.plate(k), on = k < s.n; p.pivot.visible = p.clip.visible = on; if (!on) continue;
      const full = k < s.masks, growing = !full && k === s.masks && s.focusing; p.mesh.visible = full; p.grow.visible = growing;
      let gs = 1, gr = 0; const gt = this.gain[k]; if (gt != null) { this.gain[k] = gt + dt; const u = Math.min(1, gt / 0.45); gs = 0.3 + 0.7 * (1 - Math.pow(1 - u, 3)) + Math.sin(u * Math.PI) * 0.12; gr = (1 - u) * Math.PI; if (u >= 1) delete this.gain[k]; }
      const top = full && k === s.masks - 1, beat = top && s.masks === 1 ? s.beat : 0;
      p.pivot.rotation.set(-0.5 + Math.sin(this.t * 1.1 + k) * 0.05 + my * 0.08, 0.34 + Math.sin(this.t * 1.6 + k * 1.3) * 0.08 + mx * 0.2 + gr, Math.sin(this.t * 0.9 + k * 2.1) * 0.025);
      p.pivot.scale.setScalar(gs * (1 + beat * 0.07)); p.clip.position.y = -(L.POCK_Y + 5.5) + (full || growing ? 0 : 1);
      if (growing) { p.grow.scale.set(1, Math.max(0.05, s.fp), 1); p.grow.position.y = 8.5 - 12.5 * (1 - s.fp); }
      p.mat.emissive.setRGB(beat * 0.45, beat * 0.02, beat * 0.04);
    }
    for (const f of this.frags) { f.t += dt; f.vy -= 260 * dt; f.m.position.x += f.vx * dt; f.m.position.y += f.vy * dt; f.m.position.z += f.vz * dt; f.m.rotation.x += f.w[0] * dt; f.m.rotation.y += f.w[1] * dt; f.m.rotation.z += f.w[2] * dt; const a = Math.max(0, 1 - Math.max(0, f.t - 0.6) / 0.5); (Array.isArray(f.m.material) ? f.m.material : [f.m.material]).forEach((mm) => (mm.opacity = a)); }
    this.frags = this.frags.filter((f) => { if (f.t < 1.1) return true; this.g.remove(f.m); return false; });
    // the vessel: sloshing crimson under a tilting surface, bubbles while focusing, digested germs sinking and dissolving
    const B = this.bottle, lvl = 1.6 + Math.max(0, Math.min(1, s.vessel)) * 26, tilt = Math.max(-0.35, Math.min(0.35, s.slosh * 0.06));
    B.rotation.set(0.12 + my * 0.05, -0.25 + mx * 0.15, tilt * 0.12); B.updateWorldMatrix(true, false);
    const n = new THREE.Vector3(Math.sin(tilt), -Math.cos(tilt), 0).transformDirection(B.matrixWorld), pt = new THREE.Vector3(0, lvl, 0).applyMatrix4(B.matrixWorld); this.clipP.setFromNormalAndCoplanarPoint(n, pt);
    this.fluid.visible = this.surf.visible = s.vessel > 0.01; this.surf.position.set(0, lvl, 0); this.surf.rotation.order = 'ZXY'; this.surf.rotation.set(-Math.PI / 2, 0, tilt);
    const r = lvl > 27 ? 12.4 - (lvl - 27) * 0.4 : 12.3; this.surf.scale.setScalar(r / 12.3);
    if (s.focusing && Math.random() < dt * 20) { const b = this.bub.find((q) => !q.on); if (b) { b.on = true; b.m.visible = true; b.m.position.set((Math.random() - 0.5) * 16, 2, (Math.random() - 0.5) * 10); b.m.scale.setScalar(0.3 + Math.random() * 0.4); } }
    for (const b of this.bub) if (b.on) { b.m.position.y += dt * 22; b.m.position.x += Math.sin(this.t * 7 + b.m.position.y) * dt * 4; if (b.m.position.y > lvl) { b.on = false; b.m.visible = false; } }
    for (const gm of this.germs) { gm.life -= dt * 0.5; gm.vy -= 30 * dt; gm.m.position.y = Math.max(3, gm.m.position.y + gm.vy * dt); gm.m.scale.setScalar(2.2 * Math.max(0.01, gm.life)); gm.m.material.opacity = Math.min(1, gm.life * 2); }
    this.germs = this.germs.filter((gm) => { if (gm.life > 0) return true; this.bottle.remove(gm.m); return false; });
    this.tube.material.emissive.setRGB(s.focusing ? 0.35 + 0.3 * Math.sin(this.t * 12) : 0.12, 0.0, 0.03);
  }
  dispose() { this.st.scene.remove(this.g); }
}

// ---------------------------------------------------------------- the magazine: antibody rounds you can count
const N_VIS = 12;
export class Mag3D {
  constructor(stage) {
    this.st = stage; mats(); this.g = new THREE.Group(); stage.add(this.g); this.t = 0; this.last = null; this.out = []; this.drop = 0; this.kick = 0;
    const mag = (this.mag = new THREE.Group()); this.g.add(mag);
    const back = new THREE.Mesh(new RoundedBoxGeometry(18, 54, 6, 2, 1.4), M.gun); back.position.set(0, 27, -2); mag.add(back);
    for (const sx of [-8.2, 8.2]) { const rail = new THREE.Mesh(new RoundedBoxGeometry(3, 52, 9, 2, 1), M.black); rail.position.set(sx, 27, 2); mag.add(rail); }
    const floor = new THREE.Mesh(new RoundedBoxGeometry(21, 4.5, 11, 2, 1.2), M.brass); floor.position.set(0, 1.5, 1); mag.add(floor);
    const lip = new THREE.Mesh(new RoundedBoxGeometry(20, 3, 10, 2, 1), M.black); lip.position.set(0, 53.5, 1); mag.add(lip);
    const haz = new THREE.Mesh(new THREE.BoxGeometry(17.6, 1.2, 0.5), M.hazard); haz.position.set(0, 5.2, 4.2); mag.add(haz);
    const cas = new THREE.CylinderGeometry(1.7, 1.7, 9, 14), tip = new THREE.SphereGeometry(1.75, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), arm = new THREE.CylinderGeometry(0.45, 0.45, 2.6, 6);
    this.mk = () => { const r = new THREE.Group(), c = new THREE.Mesh(cas, M.brass); c.rotation.z = -Math.PI / 2; r.add(c); const t = new THREE.Mesh(tip, M.tip); t.rotation.z = -Math.PI / 2; t.position.x = 4.5; r.add(t);
      for (const s of [-1, 1]) { const a = new THREE.Mesh(arm, M.tip); a.position.set(6.5, s * 0.9, 0); a.rotation.z = -Math.PI / 2 + s * 0.6; r.add(a); } return r; }; // an antibody: the round's tip forks into a Y
    this.rounds = []; for (let i = 0; i < N_VIS; i++) { const r = this.mk(); r.position.set(i % 2 ? 1.3 : -1.3, 49 - i * 3.9, 2); r.scale.setScalar(0.92); mag.add(r); this.rounds.push(r); }
  }
  /** s: { el, px, x, y (art anchor: magazine bottom-centre), mag, magMax, rel, rp, armed } */
  update(dt, s) {
    this.t += dt; anchor(this.g, s.el, s.px); this.g.visible = this.g.visible && s.armed; if (!this.g.visible) return; const st = this.st, mx = (st.mx - 0.5) * 2;
    if (this.last != null && s.mag < this.last && !s.rel) { this.eject(); this.kick = 1; } this.last = s.mag;
    this.kick = Math.max(0, this.kick - dt * 8);
    const vis = s.rel ? (s.rp < 0.55 ? 0 : N_VIS) : s.mag <= 0 ? 0 : Math.max(1, Math.round((s.mag / Math.max(1, s.magMax)) * N_VIS));
    this.rounds.forEach((r, i) => { r.visible = i >= N_VIS - vis; });
    const out = s.rel ? (s.rp < 0.35 ? s.rp / 0.35 : s.rp < 0.55 ? 1 : Math.max(0, 1 - (s.rp - 0.55) / 0.4)) : 0;
    this.mag.position.set(s.x, -(s.y) - out * 70 + this.kick * 1.5, 6); this.mag.rotation.set(0.16, -0.62 + mx * 0.12 + Math.sin(this.t * 1.3) * 0.03, out * 0.25);
    for (const o of this.out) { o.t += dt; o.vy -= 300 * dt; o.m.position.x += o.vx * dt; o.m.position.y += o.vy * dt; o.m.rotation.z += o.w * dt; o.m.rotation.x += o.w * 0.6 * dt; }
    this.out = this.out.filter((o) => { if (o.t < 1.2) return true; this.g.remove(o.m); return false; });
  }
  eject() { const r = this.mk(); r.position.set(this.mag.position.x, this.mag.position.y + 52, 14); r.scale.setScalar(0.92); this.g.add(r); this.out.push({ m: r, vx: -40 - Math.random() * 30, vy: 110 + Math.random() * 40, w: 14 + Math.random() * 10, t: 0 }); }
  dispose() { this.st.scene.remove(this.g); }
}
