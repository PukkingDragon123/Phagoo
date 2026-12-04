// HUD 3D studio: bakes the real low-poly gun models (gfx/guns.js buildGun) into crisp pixel-art sprites for the weapon
// panel, the secondary weapon card and anything else that wants a gun picture (loadout can call gunSprite too).
// One small offscreen WebGL renderer (lazy, reused). Render 4x → area-downsample → palette quantise → binary alpha →
// 1px sel-out + hard outline. Cached per (weapon id, look). Returns a canvas at 1 art px with .muzzle = {x, y} (art px).
import * as THREE from 'three';
import { buildGun } from '../gfx/guns.js';
import { WEAPONS } from '../game/arsenal.js';
import { S } from '../game/state.js';
import { cv, outline, ramp, hex } from './pix.js';

const SS = 4;
let R = null, failed = false;
const cache = new Map();
const v3 = new THREE.Vector3();

function renderer(w, h) {
  if (failed) return null;
  if (!R) {
    try {
      const c = document.createElement('canvas');
      R = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' });
      R.setPixelRatio(1); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.NoToneMapping; R.setClearColor(0x000000, 0);
    } catch (e) { failed = true; console.warn('gun studio: no WebGL', e); return null; }
  }
  if (R.domElement.width !== w || R.domElement.height !== h) R.setSize(w, h, false);
  return R;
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
  scene.add(new THREE.HemisphereLight(0xf4ecff, 0x2a1440, 1.6));
  const key = new THREE.DirectionalLight(0xfff4e6, 2.6); key.position.set(2, 5, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9b5cff, 2.2); rim.position.set(-4, 2, -5); scene.add(rim);
  const fill = new THREE.DirectionalLight(0x36e6ff, 0.8); fill.position.set(3, -4, 3); scene.add(fill);
  const gun = buildGun(id, look); const root = new THREE.Group(); root.add(gun); scene.add(root);
  root.rotation.set(0.16, -yaw, 0.04); root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(gun); if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
  const pad = 1.1, aspect = W / H; let hw = (size.x * pad) / 2, hh = (size.y * pad) / 2; if (hw / hh > aspect) hh = hw / aspect; else hw = hh * aspect;
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, 0.01, 100); cam.position.set(ctr.x, ctr.y, ctr.z + 20); cam.lookAt(ctr);
  r.clear(); r.render(scene, cam);
  // area downsample to art res
  const c = cv(W, H), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(r.domElement, 0, 0, W, H);
  const id2 = g.getImageData(0, 0, W, H), d = id2.data, on = new Uint8Array(W * H), q = (v) => Math.round((v / 255) * 11) * (255 / 11);
  for (let k = 0; k < W * H; k++) { if (d[k * 4 + 3] > 90) { on[k] = 1; for (let j = 0; j < 3; j++) d[k * 4 + j] = q(d[k * 4 + j]); d[k * 4 + 3] = 255; } else d[k * 4 + 3] = 0; }
  // sel-out: darken opaque pixels on the silhouette edge (bottom/right darker than top/left)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x; if (!on[k]) continue; const e = (X, Y) => X < 0 || Y < 0 || X >= W || Y >= H || !on[Y * W + X];
    if (e(x, y + 1) || e(x + 1, y)) { d[k * 4] *= 0.45; d[k * 4 + 1] *= 0.4; d[k * 4 + 2] *= 0.55; }
    else if (e(x, y - 1)) { d[k * 4] = Math.min(255, d[k * 4] * 1.25 + 30); d[k * 4 + 1] = Math.min(255, d[k * 4 + 1] * 1.25 + 26); d[k * 4 + 2] = Math.min(255, d[k * 4 + 2] * 1.25 + 34); }
  }
  g.putImageData(id2, 0, 0);
  const out = outline(c, '#0b0614');
  // muzzle position in art px (on the outlined canvas)
  const mz = gun.userData?.muzzle; if (mz) { mz.getWorldPosition(v3); v3.project(cam); out.muzzle = { x: Math.round((v3.x * 0.5 + 0.5) * W) + 1, y: Math.round((-v3.y * 0.5 + 0.5) * H) + 1 }; }
  else out.muzzle = { x: W, y: Math.round(H * 0.4) };
  r.renderLists.dispose();
  return out;
}

// flat 2D silhouette if WebGL is unavailable
function fallback(id, W, H) {
  const w = WEAPONS[id] || WEAPONS.ab_rifle, rp = ramp(w.color), c = cv(W, H), g = c.getContext('2d');
  const L = Math.round(W * ({ SIDEARM: 0.45, SMG: 0.65, RIFLE: 0.85, SHOTGUN: 0.85, MARKSMAN: 0.98, LAUNCHER: 0.8 }[w.cls] || 0.8)), x0 = Math.round((W - L) / 2), y0 = Math.round(H * 0.3);
  g.fillStyle = '#2a2c34'; g.fillRect(x0, y0, L, 6); g.fillRect(x0 + 4, y0 + 6, 5, 9); g.fillRect(x0 + Math.round(L * 0.45), y0 + 6, 4, 8);
  g.fillStyle = rp.c; g.fillRect(x0 + 10, y0 + 1, Math.round(L * 0.55), 2); g.fillStyle = '#4a4e5a'; g.fillRect(x0, y0, L, 1);
  const out = outline(c, '#0b0614'); out.muzzle = { x: x0 + L + 1, y: y0 + 3 }; return out;
}
export const gunColor = (id) => hex((WEAPONS[id] || WEAPONS.ab_rifle).color);
