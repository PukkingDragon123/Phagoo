// GENOME / THE CELL IS THE TREE — materials. Real paint on real steel: every painted surface gets a 64px wear map (mottled
// paint, grime in the low spots, chips through to red-oxide primer with a bright bare-steel lip, scratches). Brass, copper and
// chrome are metallic with patina; glass is fresnel-edged; liquids are self-lit; wet tissue is a soft mottled membrane.
// One shared paint program (soft 4-band light ramp so the low-poly facets read as painted, not plastic). Owner: SKILLTREE.
import * as THREE from 'three';

export const PAL = {
  olive: '#5b6136', olive2: '#747b45', gun: '#3a4045', gun2: '#5a6268', teal: '#3f6b66', teal2: '#5d8f86', yellow: '#f2b822',
  orange: '#e8642a', oxide: '#8c3b2e', brass: '#b8893a', brass2: '#e0b45a', rust: '#8a4a2a', cream: '#e9e1c8', pink: '#e0505a',
  amber: '#f0a030', acid: '#8fd14f', steel: '#9aa1a6', chrome: '#c9ced2', copper: '#b06a3a', rubber: '#24221f', khaki: '#a59a6a',
  navy: '#34465a', white: '#e8e4da', black: '#1b1a18',
};
export const U = { time: { value: 0 } }; // shared animated uniforms

// ---------------------------------------------------------------- tiny deterministic noise for textures
function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
function valueGrid(n, cells, R) { const g = []; for (let i = 0; i < cells * cells; i++) g.push(R()); return (x, y) => { // tileable bilinear value noise
  const fx = (x / n) * cells, fy = (y / n) * cells, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, w = (a) => ((a % cells) + cells) % cells;
  const s = (t) => t * t * (3 - 2 * t), a = g[w(y0) * cells + w(x0)], b = g[w(y0) * cells + w(x0 + 1)], c = g[w(y0 + 1) * cells + w(x0)], d = g[w(y0 + 1) * cells + w(x0 + 1)];
  return a + (b - a) * s(tx) + (c - a) * s(ty) + (a - b - c + d) * s(tx) * s(ty); }; }
const hexRGB = (h) => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; };
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
export function texOf(c, { nearest = true, repeat = true, srgb = true, mip = true } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.magFilter = nearest ? THREE.NearestFilter : THREE.LinearFilter; t.minFilter = mip ? (nearest ? THREE.NearestMipmapNearestFilter : THREE.LinearMipmapLinearFilter) : nearest ? THREE.NearestFilter : THREE.LinearFilter;
  t.generateMipmaps = mip; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// ---------------------------------------------------------------- worn paint: base mottle + grime + chips (primer, steel lip) + scratches
const _tex = {};
export function wearTex(hex, { seed = 1, chips = 1, grime = 1, primer = PAL.oxide, lip = '#c4c8cb', scratch = 1, n = 64, mottle = 1 } = {}) {
  const key = [hex, seed, chips, grime, primer, lip, scratch, n, mottle].join('|'); if (_tex[key]) return _tex[key];
  const c = canvas(n, n), g = c.getContext('2d'), img = g.createImageData(n, n), d = img.data, R = rng(seed * 31 + hex.length * 7 + hex.charCodeAt(1) * 13);
  const base = hexRGB(hex), pr = hexRGB(primer), lp = hexRGB(lip), big = valueGrid(n, 4, R), mid = valueGrid(n, 9, R), fine = valueGrid(n, 21, R);
  const px = new Float32Array(n * n * 3);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 3, m = 1 + ((big(x, y) - 0.5) * 0.16 + (mid(x, y) - 0.5) * 0.1 + (R() - 0.5) * 0.06) * mottle;
    const gr = Math.max(0, 0.42 - fine(x, y) * 0.55 - big(x, y) * 0.25) * 1.6 * grime; // grime pools in the low spots
    for (let k = 0; k < 3; k++) px[i + k] = base[k] * m * (1 - gr * 0.55) + gr * 18;
  }
  const put = (x, y, col, a = 1) => { x = ((x % n) + n) % n; y = ((y % n) + n) % n; const i = (y * n + x) * 3; for (let k = 0; k < 3; k++) px[i + k] = px[i + k] * (1 - a) + col[k] * a; };
  // chips: irregular blobs of primer with a bright bare-steel lip on the lower-right edge (light from the top-left)
  const nc = Math.round(9 * chips);
  for (let q = 0; q < nc; q++) {
    const cx = (R() * n) | 0, cy = (R() * n) | 0, r = 1 + R() * 2.4, sh = [];
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const dd = Math.hypot(x * (0.8 + R() * 0.4), y); if (dd < r) sh.push([x, y]); }
    for (const [x, y] of sh) put(cx + x, cy + y, pr, 0.92);
    for (const [x, y] of sh) if (!sh.some(([a, b]) => a === x + 1 && b === y + 1)) put(cx + x + 1, cy + y + 1, lp, 0.75);
  }
  // scratches: short pale strokes
  const ns = Math.round(5 * scratch);
  for (let q = 0; q < ns; q++) { let x = R() * n, y = R() * n; const a = R() * Math.PI, L = 3 + R() * 7; for (let s = 0; s < L; s++) { put(x | 0, y | 0, lp, 0.35); x += Math.cos(a); y += Math.sin(a) * 0.6; } }
  for (let j = 0; j < n * n; j++) { const i = j * 4, p = j * 3; d[i] = Math.min(255, px[p]); d[i + 1] = Math.min(255, px[p + 1]); d[i + 2] = Math.min(255, px[p + 2]); d[i + 3] = 255; }
  g.putImageData(img, 0, 0); return (_tex[key] = texOf(c));
}
// yellow / black hazard stripes (diagonal), worn
export function hazardTex(a = PAL.yellow, b = PAL.black) {
  const key = 'haz' + a + b; if (_tex[key]) return _tex[key];
  const n = 32, c = canvas(n, n), g = c.getContext('2d'), R = rng(77), A = hexRGB(a), B = hexRGB(b), img = g.createImageData(n, n), d = img.data;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const on = ((x + y) >> 3) & 1, col = on ? A : B, m = 0.92 + R() * 0.12, i = (y * n + x) * 4; d[i] = col[0] * m; d[i + 1] = col[1] * m; d[i + 2] = col[2] * m; d[i + 3] = 255; }
  g.putImageData(img, 0, 0); for (let q = 0; q < 10; q++) { g.fillStyle = q % 2 ? '#8c3b2e' : '#2c2a26'; g.fillRect((R() * n) | 0, (R() * n) | 0, 1 + ((R() * 2) | 0), 1); }
  return (_tex[key] = texOf(c));
}
// wet tissue: soft mottled membrane with cell boundaries and fine capillaries
export function tissueTex(hex, seed = 3) {
  const key = 'tis' + hex + seed; if (_tex[key]) return _tex[key];
  const n = 64, c = canvas(n, n), g = c.getContext('2d'), R = rng(seed), img = g.createImageData(n, n), d = img.data, base = hexRGB(hex);
  const big = valueGrid(n, 3, R), mid = valueGrid(n, 7, R), cel = valueGrid(n, 12, R);
  const pts = []; for (let i = 0; i < 26; i++) pts.push([R() * n, R() * n]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let d1 = 1e9, d2 = 1e9; for (const [px, py] of pts) for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { const dd = Math.hypot(x - px - ox, y - py - oy); if (dd < d1) { d2 = d1; d1 = dd; } else if (dd < d2) d2 = dd; }
    const edge = 1 - Math.min(1, (d2 - d1) / 2.2), m = 1 + (big(x, y) - 0.5) * 0.22 + (mid(x, y) - 0.5) * 0.12 + (cel(x, y) - 0.5) * 0.06 - edge * 0.16, i = (y * n + x) * 4;
    d[i] = Math.min(255, base[0] * m + edge * 6); d[i + 1] = Math.min(255, base[1] * m * (1 - edge * 0.08)); d[i + 2] = Math.min(255, base[2] * m); d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0); return (_tex[key] = texOf(c));
}

// ---------------------------------------------------------------- shader bits
const RAMP = `
  { float dl = dot(reflectedLight.directDiffuse, vec3(0.299,0.587,0.114)); float q = floor(clamp(dl, 0.0, 2.0) * 4.0 + 0.5) / 4.0;
    reflectedLight.directDiffuse *= mix(1.0, q / max(dl, 1e-4), 0.5); }`;
function ramp(m, key) {
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + RAMP); };
  m.customProgramCacheKey = () => key; return m;
}

// ---------------------------------------------------------------- the material set (one instance per kind, cached)
const _m = {};
export function paint(hex, o = {}) {
  const key = 'p' + hex + JSON.stringify(o); if (_m[key]) return _m[key];
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: wearTex(hex, o.wear || {}), roughness: o.rough ?? 0.64, metalness: o.metal ?? 0.1, flatShading: true, envMapIntensity: o.env ?? 0.55 });
  m.userData.uvs = o.uvs ?? 1; return (_m[key] = ramp(m, 'trpaint'));
}
export function metal(hex, o = {}) {
  return paint(hex, { rough: 0.34, metal: 0.78, env: 1.1, uvs: 1.2, wear: { chips: 0.5, primer: o.patina || '#4c3a1e', lip: '#f4dc9a', scratch: 1.4, grime: 1.2, ...(o.wear || {}) }, ...o });
}
export function rubber(hex = PAL.rubber) { return paint(hex, { rough: 0.92, metal: 0, env: 0.2, wear: { chips: 0, scratch: 0.4, primer: '#3a3834', lip: '#4a4844', mottle: 0.6 } }); }
export function hazard(a, b) { const key = 'hz' + a + b; if (_m[key]) return _m[key]; const m = new THREE.MeshStandardMaterial({ map: hazardTex(a, b), roughness: 0.6, metalness: 0.05, flatShading: true, envMapIntensity: 0.4 }); m.userData.uvs = 2.2; return (_m[key] = ramp(m, 'trpaint')); }
export function tissue(hex, o = {}) {
  const key = 't' + hex + JSON.stringify(o); if (_m[key]) return _m[key];
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tissueTex(hex, o.seed ?? 3), roughness: o.rough ?? 0.42, metalness: 0, flatShading: true, envMapIntensity: 0.7, emissive: new THREE.Color(hex).multiplyScalar(o.glow ?? 0.07), side: o.side ?? THREE.FrontSide });
  m.userData.uvs = o.uvs ?? 0.25; return (_m[key] = ramp(m, 'trpaint'));
}
// glass: clear, fresnel-edged (rims read, the middle shows what is inside)
export function glass(hex = '#dfe9e6', o = {}) {
  const key = 'g' + hex + JSON.stringify(o); if (_m[key]) return _m[key];
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.06, metalness: 0.15, transparent: true, depthWrite: false, envMapIntensity: 1.6, flatShading: true, side: o.side ?? THREE.FrontSide });
  const a0 = o.a0 ?? 0.12, a1 = o.a1 ?? 0.7;
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>
    { float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition))); gl_FragColor.a = mix(${a0.toFixed(3)}, ${a1.toFixed(3)}, fr * fr); }`); };
  m.customProgramCacheKey = () => 'trglass' + a0 + a1; m.userData.uvs = 1; return (_m[key] = m);
}
// self-lit liquid (amber digest, acid, venom, soul, antibody cyan)
export function liquid(hex, o = {}) {
  const key = 'l' + hex + JSON.stringify(o); if (_m[key]) return _m[key];
  const c = new THREE.Color(hex), m = new THREE.MeshStandardMaterial({ color: c, emissive: c.clone().multiplyScalar(o.glow ?? 0.45), roughness: 0.22, metalness: 0, flatShading: true, envMapIntensity: 1.2, transparent: !!o.alpha, opacity: o.alpha ?? 1 });
  m.userData.uvs = 1; return (_m[key] = ramp(m, 'trpaint'));
}
// indicator lamps: a fresh instance per owner (they switch). on = unlit colour, off = dark glass
export const LAMP = { green: '#5be36a', amber: '#ffb02e', red: '#ff4b2e', cyan: '#7ff4ff', white: '#fff2d6', off: '#2a221e' };
export function lamp(col = LAMP.off) { const m = new THREE.MeshBasicMaterial({ color: col }); m.userData.uvs = 1; m.userData.lamp = true; return m; }

// pipe fluid: unlit core with travelling bubbles; uFill trims it from the source end (install surge), uOn fades it in
export function pipeFluid(hex) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uCol: { value: new THREE.Color(hex) }, uFill: { value: 1 }, uOn: { value: 1 }, uTime: U.time, uLen: { value: 4 }, uSurge: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uCol; uniform float uFill, uOn, uTime, uLen, uSurge; varying vec2 vUv; varying vec3 vN;
      void main(){ if (vUv.x > uFill || uOn < 0.01) discard;
        float s = vUv.x * uLen * 3.0 - uTime * 2.2; float b = step(0.82, fract(s)) * step(0.35, fract(vUv.y * 2.0 + floor(s) * 0.37));
        float shade = 0.72 + 0.28 * max(0.0, vN.y * 0.6 + vN.z * 0.5);
        float head = smoothstep(uFill - 0.06, uFill, vUv.x) * step(uFill, 0.999);
        vec3 c = uCol * shade * (0.86 + 0.3 * b) + vec3(1.0, 0.95, 0.85) * (head * 0.6 + uSurge * 0.35);
        gl_FragColor = vec4(c * uOn, 1.0); }`,
  });
  return m;
}
// organelle front membrane: translucent wet film that irises open from its centre (uOpen 0..1) when the camera dives in
export function irisMembrane(hex, radius) {
  const u = { uOpen: { value: 0 }, uR: { value: radius }, uTime: U.time };
  const m = new THREE.MeshStandardMaterial({ color: hex, map: tissueTex(hex, 9), roughness: 0.18, metalness: 0, transparent: true, depthWrite: false, envMapIntensity: 1.4, flatShading: true, side: THREE.DoubleSide });
  m.userData.uvs = 0.3; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; uniform float uOpen, uR, uTime;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float ang = atan(vLoc.y, vLoc.x); float rr = length(vLoc.xy) / uR + 0.05 * sin(ang * 7.0 + uTime) * uOpen;
        float cut = uOpen * 1.35 - 0.08; if (rr < cut) discard; float lip = 1.0 - smoothstep(cut, cut + 0.07, rr);`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        { float fr = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition))); gl_FragColor.a = mix(0.2, 0.82, fr * fr) * (1.0 - uOpen * 0.35);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.45, lip * step(0.01, uOpen)); gl_FragColor.a = max(gl_FragColor.a, lip * step(0.01, uOpen)); }`);
  };
  m.customProgramCacheKey = () => 'triris'; return m;
}
// THE BODY: PHAGOO's own milky membrane. uWin = window circle (x, y, r) cut out of the front (z > 0) — the cutaway
export function bodyMembrane(win) {
  const u = { uWin: { value: new THREE.Vector3(...win) } };
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, map: tissueTex('#eee6e4', 21), roughness: 0.36, metalness: 0, flatShading: true, envMapIntensity: 0.9, emissive: new THREE.Color('#3a1820').multiplyScalar(0.5) });
  m.userData.uvs = 0.09; m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; uniform vec3 uWin;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vLoc.z > 0.0 && length(vLoc.xy - uWin.xy) < uWin.z) discard;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + RAMP);
  };
  m.customProgramCacheKey = () => 'trbody'; return m;
}
// stencil text painted on a plate (canvas, used where the object is big on screen; small type is crisp DOM on top)
export function stencilTex(lines, { w = 256, h = 64, bg = PAL.cream, ink = '#24221d', font = 'Superwide', size = 22, seed = 5, align = 'center' } = {}) {
  const c = canvas(w, h), g = c.getContext('2d'), R = rng(seed);
  const wt = wearTex(bg, { seed, n: 64, chips: 0.6 }); g.fillStyle = bg; g.fillRect(0, 0, w, h); try { const img = wt.image; for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) g.drawImage(img, x, y); } catch {}
  g.fillStyle = ink; g.textBaseline = 'middle'; g.textAlign = align;
  const L = Array.isArray(lines) ? lines : [lines];
  L.forEach((t, i) => { const sz = typeof t === 'object' ? t.size : i ? Math.round(size * 0.6) : size, f = typeof t === 'object' ? t.font : i ? 'RuneMono' : font, s = typeof t === 'object' ? t.text : t;
    g.font = `${sz}px '${f}', monospace`; const y = h * (L.length === 1 ? 0.5 : (i + 0.75) / (L.length + 0.5)); g.fillText(s, align === 'center' ? w / 2 : 10, y); });
  // paint wear over the letters
  for (let q = 0; q < 40; q++) { g.fillStyle = R() < 0.5 ? bg : '#8c3b2e'; g.globalAlpha = 0.5 + R() * 0.5; g.fillRect((R() * w) | 0, (R() * h) | 0, 1 + ((R() * 3) | 0), 1 + ((R() * 2) | 0)); }
  g.globalAlpha = 1; const t = texOf(c, { nearest: false, repeat: false }); t.anisotropy = 4; return t;
}

// a warm wet-world environment for reflections (top softbox, red bounce from below)
let _env = null;
export function envMap(renderer) {
  if (_env) return _env;
  const sc = new THREE.Scene(), geo = new THREE.SphereGeometry(10, 24, 16);
  const mat = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vp; void main(){ vec3 d = normalize(vp); float up = d.y * 0.5 + 0.5;
      vec3 c = mix(vec3(0.16, 0.03, 0.03), vec3(0.95, 0.78, 0.66), pow(up, 1.5));
      c += vec3(2.4, 2.2, 1.9) * smoothstep(0.86, 0.97, dot(d, normalize(vec3(-0.45, 0.75, 0.5))));
      c += vec3(0.9, 0.42, 0.3) * smoothstep(0.7, 1.0, dot(d, normalize(vec3(0.8, -0.1, 0.5)))) * 0.6;
      gl_FragColor = vec4(c, 1.0); }` });
  sc.add(new THREE.Mesh(geo, mat)); const pm = new THREE.PMREMGenerator(renderer); _env = pm.fromScene(sc, 0.03).texture; pm.dispose(); geo.dispose(); mat.dispose(); return _env;
}
