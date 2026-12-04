// 3D one-shot effects: liquid shockwaves, glows, poison puddles.
import * as THREE from 'three';
import { shared } from './materials.js';
const live = [];
let ringGeo = null, ringMat = null;
export function shockwave(scene, x, y, r0 = 0.5, r1 = 4, life = 0.45, color = 0xdff6ff, z = 0) {
  if (!ringGeo) {
    ringGeo = new THREE.RingGeometry(0.82, 1, 64, 1);
    ringMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uA: { value: 1 }, uC: { value: new THREE.Color() }, uT: shared.time },
      vertexShader: 'varying vec2 vUv; varying vec3 vP; void main(){ vUv = uv; vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `uniform float uA, uT; uniform vec3 uC; varying vec2 vUv; varying vec3 vP;
        void main(){ float r = length(vP.xy); float e = smoothstep(0.82, 0.9, r) * smoothstep(1.0, 0.93, r);
          float wob = 0.75 + 0.25*sin(atan(vP.y, vP.x)*14.0 + uT*20.0); gl_FragColor = vec4(uC * e * wob * uA * 1.6, 1.0); }` });
  }
  const m = new THREE.Mesh(ringGeo, ringMat.clone()); m.material.uniforms.uC.value.set(color); m.position.set(x, y, z); scene.add(m);
  live.push({ m, t: 0, life, r0, r1, scene, kind: 'ring' });
  return m;
}
export function glowBall(scene, x, y, z, r, color, life = 0.3) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  m.position.set(x, y, z); m.scale.setScalar(r); scene.add(m); live.push({ m, t: 0, life, r0: r, r1: r * 2, scene, kind: 'ball' }); return m;
}
export function updateFx(dt) {
  updateFxLights(dt);
  for (let i = live.length - 1; i >= 0; i--) {
    const f = live[i]; f.t += dt; const u = f.t / f.life;
    if (u >= 1) { f.scene.remove(f.m); f.m.material.dispose(); if (f.kind === 'ball') f.m.geometry.dispose(); live.splice(i, 1); continue; }
    const e = 1 - Math.pow(1 - u, 3), s = f.r0 + (f.r1 - f.r0) * e; f.m.scale.setScalar(s);
    if (f.kind === 'ring') f.m.material.uniforms.uA.value = 1 - u; else f.m.material.opacity = 1 - u;
  }
}
export function clearFx() { for (const f of live) f.scene.remove(f.m); live.length = 0; for (const L of lights) { L.l.intensity = 0; L.v = 0; } }
// Pooled flash lights (muzzle flashes, blasts). Created once up front so the light count never changes mid-fight (no shader recompiles).
const lights = [];
export function initFxLights(scene, n = 2) {
  if (lights.length) { for (const L of lights) if (L.l.parent !== scene) scene.add(L.l); return; }
  for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xffffff, 0, 7, 2); l.position.set(0, 0, -50); scene.add(l); lights.push({ l, v: 0, k: 30 }); }
}
// flash(x, y, z, color, intensity, range, fadeRate): grabs the dimmest pooled light
export function flashLight(x, y, z, color, intensity = 12, range = 6, fade = 28) {
  if (!lights.length) return; let L = lights[0]; for (const o of lights) if (o.v < L.v) L = o;
  if (L.v > intensity) return; L.v = intensity; L.k = fade; L.l.color.set(color); L.l.distance = range; L.l.position.set(x, y, z);
}
export function updateFxLights(dt) { for (const L of lights) { if (L.v <= 0.01) { L.v = 0; L.l.intensity = 0; continue; } L.v *= Math.exp(-L.k * dt); L.l.intensity = L.v; } }
// Full-screen flash (mask break, death, skill unlock): one pooled, click-through DOM layer above the canvas, below the HUD (#ui z 2).
let flashEl = null;
export function screenFlash(color = '#ffffff', alpha = 0.35, dur = 0.16) {
  if (typeof document === 'undefined') return;
  if (!flashEl) { flashEl = document.createElement('div'); flashEl.setAttribute('aria-hidden', 'true'); Object.assign(flashEl.style, { position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '1', opacity: '0', background: color }); document.body.appendChild(flashEl); }
  else if (!flashEl.isConnected) document.body.appendChild(flashEl);
  flashEl.style.transition = 'none'; flashEl.style.background = color; flashEl.style.opacity = String(alpha);
  void flashEl.offsetWidth; flashEl.style.transition = `opacity ${Math.round(dur * 1000)}ms steps(4, end)`; flashEl.style.opacity = '0';
}
