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
