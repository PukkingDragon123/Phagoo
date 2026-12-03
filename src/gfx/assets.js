// GLB asset loading (Blender-made models in /models) with graceful procedural fallbacks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export const MODEL_FILES = ['wbc_body', 'hand', 'heli_hat', 'lollipop', 'rbc', 'staph', 'rod', 'spirochete', 'crab', 'cancer', 'muscle', 'fire_helmet', 'nurse',
  'boss_plaque', 'glucose_block', 'fat_deposit', 'platelet', 'membrane_barrier', 'hammer', 'needle', 'punching_bag', 'dumbbell', 'biofilm', 'puff'];
const store = {};
const base = (import.meta.env?.BASE_URL ?? './') + 'models/';

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader(); let done = 0;
  // VITE_MODEL_EXT=.txt builds ship each .glb as base64 text (for hosts that only serve web types)
  const ext = import.meta.env?.VITE_MODEL_EXT || '.glb';
  const get = (f) => ext === '.glb' ? loader.loadAsync(base + f + '.glb') : fetch(base + f + ext).then((r) => { if (!r.ok) throw new Error(r.status); return r.text(); }).then((t) => { const b = atob(t.trim()), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return loader.parseAsync(u.buffer, base); });
  await Promise.all(MODEL_FILES.map((f) => get(f).then((g) => { store[f] = g.scene; }).catch(() => { store[f] = null; }).finally(() => onProgress?.(++done / MODEL_FILES.length))));
  for (const k in store) if (store[k]) store[k].traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; const m = o.material; if (m?.map) { m.map.anisotropy = 4; } } });
}
// Get a clone of a named object (mesh or group) from a file. Fallback: procedural stand-in.
export function part(file, name, fallback) {
  const s = store[file];
  let o = s ? (name ? s.getObjectByName(name) : s) : null;
  if (!o && s && name) o = s.getObjectByName(name.replace(/_/g, '')) || null;
  if (o) { const c = o.clone(true); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.updateMatrix(); return c; }
  return fallback ? fallback() : new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), new THREE.MeshStandardMaterial({ color: 0xff00ff }));
}
// keep original local transform (for parts arranged in a rig)
export function partInPlace(file, name, fallback) {
  const s = store[file]; const o = s?.getObjectByName(name);
  return o ? o.clone(true) : fallback ? fallback() : null;
}
export function has(file, name) { const s = store[file]; return !!(s && (!name || s.getObjectByName(name))); }
export function firstMesh(o) { let m = null; o.traverse((c) => { if (!m && c.isMesh) m = c; }); return m; }
export function geometryOf(file, name, fallbackGeo) { const s = store[file]; const o = s?.getObjectByName(name); const m = o && (o.isMesh ? o : firstMesh(o)); return m ? m.geometry : fallbackGeo(); }
export function materialOf(file, name) { const s = store[file]; const o = s?.getObjectByName(name); const m = o && (o.isMesh ? o : firstMesh(o)); return m?.material ?? null; }
