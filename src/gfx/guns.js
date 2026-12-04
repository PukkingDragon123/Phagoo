// Low-poly toy guns (STUB — soldier-look agent replaces with detailed models; keep the export signature).
// buildGun(id, look?) -> THREE.Group, local +X = barrel direction, origin = grip. group.userData.muzzle = Object3D at barrel tip,
// group.userData.mag = magazine Object3D (animated on reload), group.userData.grip2 = Object3D where the off-hand holds.
import * as THREE from 'three';
import { WEAPONS } from '../game/arsenal.js';

export function buildGun(id, look) {
  const w = WEAPONS[id] || WEAPONS.ab_rifle, g = new THREE.Group();
  const body = new THREE.MeshLambertMaterial({ color: 0x2a2c34, flatShading: true }), glow = new THREE.MeshBasicMaterial({ color: w.color });
  const len = { SIDEARM: 0.55, SMG: 0.8, RIFLE: 1.1, SHOTGUN: 1.05, MARKSMAN: 1.4, LAUNCHER: 1.1 }[w.cls] || 1;
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.18, 0.12), body); m.position.x = len * 0.35; g.add(m);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(len * 0.6, 0.04, 0.13), glow); strip.position.set(len * 0.35, 0.05, 0); g.add(strip);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.09), body); mag.position.set(len * 0.2, -0.18, 0); g.add(mag);
  const muzzle = new THREE.Object3D(); muzzle.position.x = len * 0.85; g.add(muzzle);
  const grip2 = new THREE.Object3D(); grip2.position.set(len * 0.5, -0.06, 0); g.add(grip2);
  g.userData = { muzzle, mag, grip2, id };
  return g;
}
