// GENOME / THE CELL IS THE TREE — materials. A war-factory grown inside living tissue: meat and metal. Every texture here is
// hand-authored on a canvas by stroke rules, not noise: blackened / oiled steel gets brushing streaks, scratch clusters, chips to
// bright metal with a dark lip, rust blooms that weep down; brass gets patina and polish; flesh gets muscle fibre striation,
// fascia sheen bands, branching capillaries and fat globules, with a wet roughness map; bone gets pores and growth lines.
// Light is warm and hard (key from the top-left), shadows deep, wet highlights sharp. One shared paint program (soft light ramp
// so low-poly facets read as painted metal / wet meat, not plastic). Owner: SKILLTREE.
import * as THREE from 'three';

// INDUSTRIAL + HUMAN BODY palette
export const PAL = {
  flesh: '#a3303a', crimson: '#7c1822', maroon: '#480d15', sinew: '#cf7c78', bone: '#dccfb2', cartilage: '#c9b46f', fat: '#d99a36', bile: '#7d9b2c',
  bruise: '#46304d', milk: '#eee6df', black: '#1d1f22', steel: '#3a3f44', steel2: '#5a6167', bare: '#b4b9bc', chrome: '#cfd3d6', brass: '#bf8a3a',
  brass2: '#e2b052', copper: '#b4643a', rust: '#7a381c', hazard: '#e8b01e', oxide: '#6c2a1d', ink: '#141312', cyan: '#5ef2ff', rubber: '#211f1e',
};
export const U = { time: { value: 0 }, beat: { value: 0 } }; // shared animated uniforms (beat = heartbeat 0..1)

// ---------------------------------------------------------------- canvas helpers
function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
const C = (h) => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; };
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function texOf(c, { nearest = false, repeat = true, srgb = true, mip = true } = {}) { // smooth + mipmapped: the machine reads as hi-res metal and meat, not pixel mush
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = mip ? (nearest ? THREE.NearestMipmapNearestFilter : THREE.LinearMipmapLinearFilter) : nearest ? THREE.NearestFilter : THREE.LinearFilter;
  t.generateMipmaps = mip; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// a float RGB raster with wrap-around painting, then out to a canvas
class Raster {
  constructor(n, base) { this.n = n; this.p = new Float32Array(n * n * 3); this.r = new Float32Array(n * n).fill(1); for (let i = 0; i < n * n; i++) { this.p[i * 3] = base[0]; this.p[i * 3 + 1] = base[1]; this.p[i * 3 + 2] = base[2]; } }
  i(x, y) { const n = this.n; x = ((Math.round(x) % n) + n) % n; y = ((Math.round(y) % n) + n) % n; return y * n + x; }
  mix(x, y, col, a = 1) { const j = this.i(x, y) * 3; for (let k = 0; k < 3; k++) this.p[j + k] += (col[k] - this.p[j + k]) * a; }
  mul(x, y, m) { const j = this.i(x, y) * 3; for (let k = 0; k < 3; k++) this.p[j + k] *= m; }
  rough(x, y, v, a = 1) { const j = this.i(x, y); this.r[j] += (v - this.r[j]) * a; }
  canvas() { const n = this.n, c = canvas(n, n), g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data; for (let j = 0; j < n * n; j++) { d[j * 4] = Math.min(255, Math.max(0, this.p[j * 3])); d[j * 4 + 1] = Math.min(255, Math.max(0, this.p[j * 3 + 1])); d[j * 4 + 2] = Math.min(255, Math.max(0, this.p[j * 3 + 2])); d[j * 4 + 3] = 255; } g.putImageData(img, 0, 0); return c; }
  roughCanvas() { const n = this.n, c = canvas(n, n), g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data; for (let j = 0; j < n * n; j++) { const v = Math.min(255, Math.max(0, this.r[j] * 255)); d[j * 4] = 255; d[j * 4 + 1] = v; d[j * 4 + 2] = 0; d[j * 4 + 3] = 255; } g.putImageData(img, 0, 0); return c; }
}
const _tex = {};

// ---------------------------------------------------------------- worn metal (painted or bare): brushing, oil, chips w/ bright lip, scratch clusters, weeping rust
export function metalTex(hex, { seed = 1, chips = 1, rust = 1, brush = 1, scratch = 1, oil = 1, under = PAL.bare, n = 64 } = {}) {
  const key = ['m', hex, seed, chips, rust, brush, scratch, oil, under, n].join('|'); if (_tex[key]) return _tex[key];
  const R = rng(seed * 97 + hex.charCodeAt(1) * 7 + hex.charCodeAt(3)), base = C(hex), r = new Raster(n, base), bright = C(under), dark = C('#0e0d0c'), rc = [C(PAL.rust), C('#9c4a24'), C('#5a2a16')];
  // brushing: long faint horizontal streaks, slightly lighter or darker
  for (let q = 0; q < 90 * brush; q++) { const x = R() * n, y = R() * n, L = 6 + R() * 26, m = 1 + (R() - 0.5) * 0.16; for (let s = 0; s < L; s++) r.mul(x + s, y + Math.sin(s * 0.05) * 0.4, m); }
  // oil smudges: soft darker, glossier patches
  for (let q = 0; q < 3 * oil; q++) { const cx = R() * n, cy = R() * n, rr = 4 + R() * 9; for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) { const d = Math.hypot(x, y * 1.4) / rr; if (d < 1) { const a = (1 - d) * (1 - d) * 0.35; r.mix(cx + x, cy + y, dark, a * 0.5); r.rough(cx + x, cy + y, 0.55, a); } } }
  // scratch clusters: bundles of thin bright lines at one angle
  const soft = base.map((v, i) => v + (bright[i] - v) * 0.45);
  for (let q = 0; q < 2 * scratch; q++) { const cx = R() * n, cy = R() * n, a = (R() - 0.5) * 0.6 + (R() < 0.7 ? 0 : 1.57); for (let k = 0; k < 3 + R() * 3; k++) { let x = cx + (R() - 0.5) * 5, y = cy + (R() - 0.5) * 5; const L = 3 + R() * 7; for (let s = 0; s < L; s++) { r.mix(x, y, soft, 0.22 + R() * 0.12); x += Math.cos(a); y += Math.sin(a); } } }
  // chips along wear lines: paint gone to bright metal, a dark lip below-right (light comes from the top-left)
  for (let q = 0; q < 1.5 * chips; q++) { let x = R() * n, y = R() * n; const a = R() < 0.5 ? 0 : Math.PI / 2;
    for (let k = 0; k < 3 + R() * 4; k++) { x += Math.cos(a) * (1 + R() * 3); y += Math.sin(a) * (1 + R() * 3); const w = 1 + (R() * 2.5) | 0, h = 1 + (R() * 2) | 0;
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) { r.mix(x + xx, y + yy, bright, 0.85); r.rough(x + xx, y + yy, 0.45, 0.8); } for (let xx = 0; xx <= w; xx++) r.mix(x + xx, y + h, dark, 0.55); r.mix(x + w, y, dark, 0.4); } }
  // rust: blooms (rivet heads, seams) that weep straight down
  for (let q = 0; q < 1.2 * rust; q++) { const cx = R() * n, cy = R() * n, rr = 1.5 + R() * 2;
    for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const d = Math.hypot(x, y); if (d < rr) r.mix(cx + x, cy + y, rc[(R() * 3) | 0], 0.75); }
    for (let k = 0; k < 2; k++) { const sx = cx + (R() - 0.5) * rr * 2, L = 3 + R() * 9; for (let s = 0; s < L; s++) r.mix(sx, cy + rr + s, rc[0], 0.3 * (1 - s / L)); } }
  // pixel grain so flat faces never read as plastic
  for (let j = 0; j < n * n; j++) { const m = 1 + (R() - 0.5) * 0.06; for (let k = 0; k < 3; k++) r.p[j * 3 + k] *= m; }
  const t = texOf(r.canvas()), rt = texOf(r.roughCanvas(), { srgb: false }); return (_tex[key] = { map: t, rough: rt });
}
// flesh: muscle fibre bundles with striation, fascia sheen bands, branching capillaries, fat globules; wet roughness map
export function fleshTex(hex, { seed = 3, fibre = 1, fat = 1, veins = 1, fascia = 1, n = 128, angle = 0 } = {}) {
  const key = ['f', hex, seed, fibre, fat, veins, fascia, n, angle].join('|'); if (_tex[key]) return _tex[key];
  const R = rng(seed * 131 + 7), base = C(hex), r = new Raster(n, base), sin = C(PAL.sinew), dk = C(PAL.maroon), vein = C('#3c0c1e'), vein2 = C(PAL.bruise), fatc = C(PAL.fat), hi = C('#f6d8cc');
  for (let j = 0; j < n * n; j++) r.r[j] = 0.42;
  // fibre bundles: rows of wavy fibres; each bundle slightly different tone, dark seams between bundles, fine cross-striation
  let y0 = 0; while (y0 < n) { const bh = 5 + (R() * 7) | 0, tone = 1 + (R() - 0.5) * 0.22, ph = R() * 6.28, amp = 0.8 + R() * 1.4;
    for (let x = 0; x < n; x++) { const wv = Math.sin((x / n) * 6.283 * 2 + ph) * amp; for (let y = 0; y < bh; y++) { const yy = y0 + y + wv, edge = y === 0 || y === bh - 1;
      r.mul(x, yy, tone * (edge ? 0.72 : 1) * (1 + Math.sin(y * 1.9 + x * 0.05) * 0.06 * fibre) * (x % 4 === 0 ? 0.94 : 1)); if (edge) r.mix(x, yy, dk, 0.25); if (y === 1) r.mix(x, yy, sin, 0.12 * fibre); } }
    y0 += bh; }
  // fascia: pale glossy bands crossing at a shallow angle
  for (let q = 0; q < 2 * fascia; q++) { const yy0 = R() * n, a = (R() - 0.5) * 0.5, w = 2 + R() * 3; for (let x = 0; x < n; x++) for (let k = 0; k < w; k++) { const y = yy0 + x * a + k; r.mix(x, y, sin, 0.28); r.rough(x, y, 0.16, 0.8); if (k === 0 && (x + q) % 3) r.mix(x, y, hi, 0.25); } }
  // capillaries: random walks that branch, darker and bluer as they thin
  const walk = (x, y, a, L, w, d) => { for (let s = 0; s < L; s++) { a += (R() - 0.5) * 0.5; x += Math.cos(a); y += Math.sin(a); for (let k = 0; k < w; k++) r.mix(x, y + k, d > 0 ? vein2 : vein, 0.55 - d * 0.12); r.rough(x, y, 0.2, 0.6); if (d < 2 && R() < 0.05) walk(x, y, a + (R() < 0.5 ? 0.8 : -0.8), L * 0.5, Math.max(1, w - 1), d + 1); } };
  for (let q = 0; q < 3 * veins; q++) walk(R() * n, R() * n, R() * 6.28, 30 + R() * 40, 2, 0);
  // fat globules: amber clusters with a bright rim
  for (let q = 0; q < 3 * fat; q++) { const cx = R() * n, cy = R() * n; for (let k = 0; k < 5; k++) { const gx = cx + (R() - 0.5) * 10, gy = cy + (R() - 0.5) * 8, rr = 1 + R() * 2; for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const d = Math.hypot(x, y); if (d < rr) { r.mix(gx + x, gy + y, fatc, 0.7); r.rough(gx + x, gy + y, 0.25, 0.7); } } r.mix(gx - 1, gy - 1, hi, 0.5); } }
  // wet glints: tiny highlights along fibres
  for (let q = 0; q < 60; q++) { const x = R() * n, y = R() * n; r.mix(x, y, hi, 0.4); r.rough(x, y, 0.08, 1); }
  for (let j = 0; j < n * n; j++) { const m = 1 + (R() - 0.5) * 0.05; for (let k = 0; k < 3; k++) r.p[j * 3 + k] *= m; }
  const t = texOf(r.canvas()), rt = texOf(r.roughCanvas(), { srgb: false }); return (_tex[key] = { map: t, rough: rt });
}
// PHAGOO's own milky membrane: ruffle folds, faint lilac capillaries, granule specks
export function membraneTex(seed = 21) {
  const key = 'mb' + seed; if (_tex[key]) return _tex[key];
  const n = 128, R = rng(seed), r = new Raster(n, C('#e9d0c6')), fold = C('#c39aa0'), lil = C('#9a6584'), pk = C('#e2a29e'), hi = C('#fff4ee');
  for (let j = 0; j < n * n; j++) r.r[j] = 0.5;
  for (let q = 0; q < 26; q++) { let x = R() * n, y = R() * n, a = R() * 6.28; const L = 14 + R() * 30; for (let s = 0; s < L; s++) { a += (R() - 0.5) * 0.25; x += Math.cos(a); y += Math.sin(a); r.mix(x, y, fold, 0.35); r.mix(x, y - 1, hi, 0.3); r.rough(x, y - 1, 0.22, 0.7); } }
  for (let q = 0; q < 9; q++) { let x = R() * n, y = R() * n, a = R() * 6.28; for (let s = 0; s < 46; s++) { a += (R() - 0.5) * 0.6; x += Math.cos(a); y += Math.sin(a); r.mix(x, y, lil, 0.32); if (R() < 0.04) { a += 1; } } }
  for (let q = 0; q < 50; q++) { const x = R() * n, y = R() * n; r.mix(x, y, q % 3 ? pk : lil, 0.4); }
  for (let j = 0; j < n * n; j++) { const m = 1 + (R() - 0.5) * 0.035; for (let k = 0; k < 3; k++) r.p[j * 3 + k] *= m; }
  return (_tex[key] = { map: texOf(r.canvas()), rough: texOf(r.roughCanvas(), { srgb: false }) });
}
// bone: ivory with pores, growth lines, yellowed cartilage patches
export function boneTex(seed = 5) {
  const key = 'bn' + seed; if (_tex[key]) return _tex[key];
  const n = 64, R = rng(seed), r = new Raster(n, C(PAL.bone)), cart = C(PAL.cartilage), pore = C('#8f7f62'), hi = C('#f4ecdb');
  for (let j = 0; j < n * n; j++) r.r[j] = 0.7;
  for (let y = 0; y < n; y += 3 + ((R() * 3) | 0)) for (let x = 0; x < n; x++) r.mul(x, y + Math.sin(x * 0.2) * 0.8, 0.95);
  for (let q = 0; q < 4; q++) { const cx = R() * n, cy = R() * n, rr = 5 + R() * 8; for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) { const d = Math.hypot(x, y) / rr; if (d < 1) r.mix(cx + x, cy + y, cart, (1 - d) * 0.45); } }
  for (let q = 0; q < 70; q++) { const x = R() * n, y = R() * n; r.mix(x, y, pore, 0.5); r.mix(x - 1, y - 1, hi, 0.3); }
  return (_tex[key] = { map: texOf(r.canvas()), rough: texOf(r.roughCanvas(), { srgb: false }) });
}
// hazard stripes (diagonal), scuffed and rust-stained
export function hazardTex(a = PAL.hazard, b = PAL.black) {
  const key = 'haz' + a + b; if (_tex[key]) return _tex[key];
  const n = 32, R = rng(77), A = C(a), B = C(b), r = new Raster(n, A);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (((x + y) >> 3) & 1) r.mix(x, y, B, 1);
  for (let q = 0; q < 14; q++) { const x = R() * n, y = R() * n; r.mix(x, y, C(q % 3 ? PAL.bare : PAL.rust), 0.8); r.mix(x + 1, y, C(PAL.rust), 0.4); }
  for (let j = 0; j < n * n; j++) { const m = 0.92 + R() * 0.12; for (let k = 0; k < 3; k++) r.p[j * 3 + k] *= m; }
  return (_tex[key] = { map: texOf(r.canvas()), rough: texOf(r.roughCanvas(), { srgb: false }) });
}

// ---------------------------------------------------------------- shader bits
const RAMP = `
  { float dl = dot(reflectedLight.directDiffuse, vec3(0.299,0.587,0.114)); float q = floor(clamp(dl, 0.0, 2.0) * 4.0 + 0.5) / 4.0;
    reflectedLight.directDiffuse *= mix(1.0, q / max(dl, 1e-4), 0.42); }`;
function ramp(m, key) {
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + RAMP); };
  m.customProgramCacheKey = () => key; return m;
}
function std(tex, o) {
  const m = new THREE.MeshStandardMaterial({ color: o.color ?? 0xffffff, map: tex.map, roughnessMap: tex.rough, roughness: o.rough ?? 0.6, metalness: o.metal ?? 0.1, flatShading: true, envMapIntensity: o.env ?? 0.6, side: o.side ?? THREE.FrontSide });
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei ?? 1; }
  m.userData.uvs = o.uvs ?? 1; return m;
}

// ---------------------------------------------------------------- the material set (cached by recipe)
const _m = {};
const memo = (key, f) => _m[key] || (_m[key] = f());
// painted / blackened steel (chips to bare metal, rust)
export const paint = (hex, o = {}) => memo('p' + hex + JSON.stringify(o), () => ramp(std(metalTex(hex, o.wear || {}), { rough: 0.62, metal: 0.25, env: 0.6, ...o }), 'trpaint'));
// bare / polished metals: brass, copper, chrome, oiled gunmetal
export const metal = (hex, o = {}) => memo('m' + hex + JSON.stringify(o), () => ramp(std(metalTex(hex, { chips: 0.3, rust: 0.4, scratch: 1.5, under: o.under || '#f2e2b8', ...(o.wear || {}) }), { rough: 0.34, metal: 0.82, env: 1.15, uvs: 1.3, ...o }), 'trpaint'));
export const rubber = (hex = PAL.rubber) => memo('r' + hex, () => ramp(std(metalTex(hex, { chips: 0, rust: 0, scratch: 0.4, brush: 0.4, under: '#3a3633' }), { rough: 0.9, metal: 0, env: 0.25 }), 'trpaint'));
export const hazard = (a = PAL.hazard, b = PAL.black) => memo('hz' + a + b, () => ramp(std(hazardTex(a, b), { rough: 0.6, metal: 0.1, env: 0.4, uvs: 2.2 }), 'trpaint'));
export const flesh = (hex = PAL.flesh, o = {}) => memo('f' + hex + JSON.stringify(o), () => ramp(std(fleshTex(hex, o.tex || {}), { rough: 0.5, metal: 0, env: 0.9, uvs: o.uvs ?? 0.35, emissive: new THREE.Color(hex).multiplyScalar(o.glow ?? 0.06), ...o }), 'trpaint'));
export const bone = () => memo('bone', () => ramp(std(boneTex(), { rough: 0.55, metal: 0, env: 0.55, uvs: 0.8 }), 'trpaint'));
// glass: clear, fresnel-edged (rims read, the middle shows what is inside)
export function glass(hex = '#e9dcd2', o = {}) {
  return memo('g' + hex + JSON.stringify(o), () => {
    const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.05, metalness: 0.1, transparent: true, depthWrite: false, envMapIntensity: 1.7, flatShading: true, side: o.side ?? THREE.FrontSide });
    const a0 = o.a0 ?? 0.1, a1 = o.a1 ?? 0.72;
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
      { float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition))); gl_FragColor.a = mix(${a0.toFixed(3)}, ${a1.toFixed(3)}, fr * fr); }`); };
    m.customProgramCacheKey = () => 'trglass' + a0 + a1; m.userData.uvs = 1; return m;
  });
}
// self-lit liquids (fat amber, bile, plasma, antibody cyan, blood)
export const liquid = (hex, o = {}) => memo('l' + hex + JSON.stringify(o), () => {
  const c = new THREE.Color(hex), m = new THREE.MeshStandardMaterial({ color: c, emissive: c.clone().multiplyScalar(o.glow ?? 0.42), roughness: 0.16, metalness: 0, flatShading: true, envMapIntensity: 1.3, transparent: !!o.alpha, opacity: o.alpha ?? 1 });
  m.userData.uvs = 1; return ramp(m, 'trpaint');
});
// indicator lamps: one instance per owner (they switch). on = unlit colour, off = dark glass
export const LAMP = { green: '#7fe05a', amber: '#ffb22a', red: '#ff3a24', cyan: '#7ff4ff', white: '#fff0d0', bile: '#c6e34a', off: '#231a17' };
export function lamp(col = LAMP.off) { const m = new THREE.MeshBasicMaterial({ color: col }); m.userData.uvs = 1; m.userData.lamp = true; return m; }

// vein / pipe fluid: unlit core with travelling corpuscles pulsing on the heartbeat; uFill trims it from the source end (install surge)
export function pipeFluid(hex) {
  return new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(hex) }, uFill: { value: 1 }, uOn: { value: 1 }, uTime: U.time, uBeat: U.beat, uLen: { value: 4 }, uSurge: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uCol; uniform float uFill, uOn, uTime, uBeat, uLen, uSurge; varying vec2 vUv; varying vec3 vN;
      void main(){ if (vUv.x > uFill || uOn < 0.01) discard;
        float s = vUv.x * uLen * 2.5 - uTime * 2.4; float b = step(0.78, fract(s)) * step(0.4, fract(vUv.y * 2.0 + floor(s) * 0.37));
        float shade = 0.55 + 0.45 * max(0.0, vN.y * 0.55 + vN.z * 0.6); float spec = pow(max(0.0, vN.y * 0.5 + vN.z * 0.7), 18.0);
        float head = smoothstep(uFill - 0.06, uFill, vUv.x) * step(uFill, 0.999);
        vec3 c = uCol * shade * (0.88 + 0.28 * b + uBeat * 0.18) + vec3(1.0, 0.92, 0.84) * (spec * 0.5 + head * 0.6 + uSurge * 0.35);
        gl_FragColor = vec4(c * uOn, 1.0); }`,
  });
}
// organelle front membrane: translucent wet film that irises open from its centre (uOpen 0..1) when the camera dives in
export function irisMembrane(hex, radius) {
  const u = { uOpen: { value: 0 }, uR: { value: radius }, uTime: U.time }, T = fleshTex(hex, { seed: 9, fat: 0.3, fascia: 2, n: 64 });
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.map, roughnessMap: T.rough, roughness: 0.22, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.5, flatShading: true, side: THREE.DoubleSide });
  m.userData.uvs = 0.3; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; uniform float uOpen, uR, uTime;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float ang = atan(vLoc.y, vLoc.x); float rr = length(vLoc.xy) / uR + 0.05 * sin(ang * 7.0 + uTime) * uOpen;
        float cut = uOpen * 1.35 - 0.08; if (rr < cut) discard; float lip = 1.0 - smoothstep(cut, cut + 0.08, rr);`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition))); gl_FragColor.a = mix(0.18, 0.85, fr * fr) * (1.0 - uOpen * 0.3);
          float on = step(0.01, uOpen); gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.4, lip * on); gl_FragColor.a = max(gl_FragColor.a, lip * on); }`);
  };
  m.customProgramCacheKey = () => 'triris'; return m;
}
// THE BODY: PHAGOO's milky membrane. uWin = window circle (x, y, r) cut out of the front (z > 0): the cutaway
export function bodyMembrane(win) {
  const u = { uWin: { value: new THREE.Vector3(...win) } }, T = membraneTex();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: T.map, roughnessMap: T.rough, roughness: 0.55, metalness: 0, flatShading: true, envMapIntensity: 1.0, emissive: new THREE.Color('#3a1418'), emissiveIntensity: 0.35 });
  m.userData.uvs = 0.06; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; uniform vec3 uWin;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vLoc.z > 0.0 && length(vLoc.xy - uWin.xy) < uWin.z) discard;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + RAMP);
  };
  m.customProgramCacheKey = () => 'trbody'; return m;
}
// stencil text painted onto blackened steel (used where the object is big on screen; small type is crisp DOM on top)
export function stencilTex(lines, { w = 256, h = 64, bg = PAL.black, ink = PAL.bone, font = 'Alagard', size = 32, seed = 5 } = {}) { // Alagard at its 16 px grid
  const c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true }), R = rng(seed), mt = metalTex(bg, { seed, chips: 1.5, n: 64 });
  try { for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) g.drawImage(mt.map.image, x, y); } catch { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = PAL.hazard; for (let x = -h; x < w; x += 16) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 8, h); g.lineTo(x + 14, h - 6); g.lineTo(x + 6, h - 6); g.fill(); }
  g.fillStyle = ink; g.textBaseline = 'middle'; g.textAlign = 'center';
  const L = Array.isArray(lines) ? lines : [lines];
  L.forEach((s, i) => { g.font = `${i ? Math.max(16, (size >> 5) * 16) : size}px '${font}', monospace`; g.fillText(s, w / 2, h * (L.length === 1 ? 0.46 : (i + 0.62) / (L.length + 0.4))); });
  try { const D = g.getImageData(0, 0, w, h).data; for (let q = 0; q < 60; q++) { const x = (R() * w) | 0, y = (R() * h) | 0; if (D[(y * w + x) * 4] > 150) { g.fillStyle = R() < 0.6 ? bg : PAL.rust; g.fillRect(x, y, 1 + ((R() * 2) | 0), 1); } } } catch {}
  const t = texOf(c, { nearest: false, repeat: false }); t.anisotropy = 4; return t;
}

// a warm wet-world environment for reflections (hot softbox top-left, deep red bounce from below)
const _env = new WeakMap(); // one per renderer: the deck's overlay layer has its own GL context
export function envMap(renderer) {
  if (_env.has(renderer)) return _env.get(renderer);
  const sc = new THREE.Scene(), geo = new THREE.SphereGeometry(10, 24, 16);
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vp; void main(){ vec3 d = normalize(vp); float up = d.y * 0.5 + 0.5;
      vec3 c = mix(vec3(0.12, 0.015, 0.02), vec3(0.62, 0.36, 0.3), pow(up, 1.6));
      c += vec3(2.6, 2.2, 1.7) * smoothstep(0.88, 0.97, dot(d, normalize(vec3(-0.45, 0.75, 0.5))));
      c += vec3(0.9, 0.2, 0.14) * smoothstep(0.6, 1.0, dot(d, normalize(vec3(0.7, -0.4, 0.4)))) * 0.7;
      gl_FragColor = vec4(c, 1.0); }` });
  sc.add(new THREE.Mesh(geo, mat)); const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(sc, 0.03).texture; pm.dispose(); geo.dispose(); mat.dispose(); _env.set(renderer, t); return t;
}
