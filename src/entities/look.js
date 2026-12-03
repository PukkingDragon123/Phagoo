// Visible body upgrades: membrane layers, lipid armor sheen, glowing nucleus, flagellum tail, crab-claw fist.
import * as THREE from 'three';
import { cellMaterial } from '../gfx/materials.js';
import { partInPlace, part } from '../gfx/assets.js';
import { upgradeMaterial } from '../gfx/materials.js';
import { S, equippedPassive } from '../game/state.js';

const has = (id) => !!S.nodes[id];
export function applyLook(m) {
  const L = (m.lookParts ||= {});
  const mem = ['mem1', 'mem2', 'mem3', 'mem4'].filter(has).length + equippedPassive('thick_membrane');
  m.u.uCore.value = 0.45 + mem * 0.07; m.u.uOpacity && (m.u.uOpacity.value = Math.min(0.97, 0.88 + mem * 0.02));
  // outer membrane layer (Double Layer / thick membrane)
  const wantShell = has('mem2') || equippedPassive('thick_membrane') >= 2;
  if (wantShell && !L.shell) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(1.09, 5), cellMaterial({ color: has('mem3') ? 0xfff0c0 : 0xf4eeff, sheen: has('mem3') ? 0xffd070 : 0xd0c0ff, opacity: 0.28, core: 0.05, wobble: 0.05 })); s.material.depthWrite = false; s.renderOrder = 4; m.bodyScale.add(s); L.shell = s; }
  if (!wantShell && L.shell) { L.shell.parent?.remove(L.shell); L.shell = null; }
  if (L.shell) { const u = L.shell.material.userData.u; u.uGlow.value = has('mem3') ? 0.35 : 0.1; u.uGlowC.value.set(has('mem3') ? 0xffd070 : 0xc0b0ff); }
  // nucleus glow with gene slots
  const nu = ['nu1', 'nu2', 'nu3', 'nu4', 'nu5'].filter(has).length + (S.flags.bossSlot ? 1 : 0);
  if (m.nucleus) { m.nucleus.scale.setScalar(1 + nu * 0.06); m.nucleus.traverse((o) => { const u = o.material?.userData?.u; if (u) { u.uGlow.value = nu * 0.12; u.uGlowC.value.set(0xc080ff); } }); }
  // stomach vacuole bubble
  if (has('st3') && !L.vac) { const v = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 12), cellMaterial({ color: 0xd8ffd0, sheen: 0x90ff90, opacity: 0.4, core: 0.1, wobble: 0.08 })); v.position.set(0.32, -0.32, 0.2); v.renderOrder = 2; m.bodyScale.add(v); L.vac = v; }
  // flagellum tail
  const fl = ['fl1', 'fl2', 'fl3'].filter(has).length + equippedPassive('flagella_boost');
  if (fl && !L.tail) { const g = new THREE.Group(); const mat = cellMaterial({ color: 0xf4f0ff, sheen: 0xc0b0ff, opacity: 0.92, core: 0.6, wobble: 0.02 }); L.tailSegs = []; for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.11 * (1 - i * 0.055), 10, 8), mat); g.add(b); L.tailSegs.push(b); } g.position.set(-0.9, -0.25, -0.2); m.bodyScale.add(g); L.tail = g; }
  if (!fl && L.tail) { L.tail.parent?.remove(L.tail); L.tail = null; }
  L.tailLen = 0.16 + fl * 0.03;
  // crab claw on the right fist
  const crab = equippedPassive('crab_claw');
  if (crab && !L.claw && m.arms[1]) { const c = part('crab', 'pincer_R', () => new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.5, 8))); c.traverse((o) => { if (o.isMesh) o.material = upgradeMaterial(o.material, { emissive: 0xff2aa0, emissiveIntensity: 0.8 }); }); c.scale.setScalar(0.45); c.position.set(0.18, 0.12, 0); c.rotation.z = -0.6; m.arms[1].hold.add(c); L.claw = c; }
  if (!crab && L.claw) { L.claw.parent?.remove(L.claw); L.claw = null; }
}
export function updateLook(m, dt, speed = 0) {
  const L = m.lookParts; if (!L) return; L.t = (L.t || 0) + dt * (6 + speed * 2);
  if (L.tail) L.tailSegs.forEach((b, i) => b.position.set(-i * L.tailLen, Math.sin(L.t - i * 0.7) * 0.05 * (1 + i * 0.35), 0));
  if (L.vac) L.vac.position.y = -0.32 + Math.sin(L.t * 0.3) * 0.03;
}
