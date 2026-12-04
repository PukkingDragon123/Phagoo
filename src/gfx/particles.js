// Hand-drawn pixel-art sprite particles rendered as billboards in 3D (instanced).
import * as THREE from 'three';
import { rand, TAU } from '../core/math.js';

const F = 16, COLS = 16; // 16px frames in a 256 atlas
const SPR = {}; let atlasTex = null;
function px(g, x, y, c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); }
function circle(g, cx, cy, r, c, fill = true) { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = Math.hypot(x, y); if (fill ? d <= r + 0.3 : Math.abs(d - r) < 0.6) px(g, cx + x, cy + y, c); } }
function buildAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = F * COLS; const g = c.getContext('2d');
  let slot = 0;
  const add = (name, frames, draw) => { SPR[name] = { start: slot, n: frames }; for (let f = 0; f < frames; f++) { const x = (slot % COLS) * F, y = Math.floor(slot / COLS) * F; g.save(); g.translate(x, y); draw(g, f, frames); g.restore(); slot++; } };
  add('bubble', 4, (g, f) => { const r = 3 + f; circle(g, 8, 8, r, '#ffffffaa', false); circle(g, 8, 8, r - 1, '#dff6ff22'); px(g, 8 - Math.ceil(r / 2), 8 - Math.ceil(r / 2), '#fff'); px(g, 9 - Math.ceil(r / 2), 8 - Math.ceil(r / 2), '#ffffffbb'); });
  add('pop', 3, (g, f) => { const r = 5 + f * 2; for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8; px(g, 8 + Math.round(Math.cos(a) * r * 0.9), 8 + Math.round(Math.sin(a) * r * 0.9), f < 2 ? '#fff' : '#ffffff88'); } });
  add('star', 4, (g, f) => { const r = 7 - f * 1.5; const cols = ['#ffffff', '#fff4c2', '#ffd36b', '#ff9b4a']; for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8, rr = i % 2 ? r * 0.38 : r; for (let t = 0; t <= rr; t += 0.5) px(g, 8 + Math.round(Math.cos(a) * t), 8 + Math.round(Math.sin(a) * t), cols[Math.min(3, Math.floor(t / 2))]); } circle(g, 8, 8, Math.max(1, 2 - f / 2), '#fff'); });
  add('splat', 4, (g, f) => { const r = 3 + f; for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.3, d = r + (i % 3); circle(g, 8 + Math.round(Math.cos(a) * d), 8 + Math.round(Math.sin(a) * d), Math.max(0, 2 - f / 2), '#ffffff'); } circle(g, 8, 8, Math.max(1, 4 - f), '#ffffff'); });
  add('spark', 2, (g, f) => { for (let i = -5 + f; i <= 5 - f; i++) { px(g, 8 + i, 8, '#fff'); px(g, 8, 8 + i, '#fff'); } circle(g, 8, 8, 1, '#fff'); });
  add('tear', 2, (g, f) => { const c1 = '#8fd6ff', c2 = '#d8f2ff', o = '#2a6fb0'; for (let y = 0; y < 9; y++) { const w = y < 4 ? Math.floor(y / 1.5) : Math.round(Math.sqrt(16 - (y - 5) ** 2)); for (let x = -w; x <= w; x++) px(g, 8 + x, 3 + y + f, Math.abs(x) === w ? o : c1); } px(g, 7, 8 + f, c2); px(g, 7, 9 + f, c2); });
  add('poison', 4, (g, f) => { const r = 3 + (f % 2); circle(g, 8, 8, r + 1, '#245a12'); circle(g, 8, 8, r, '#7be04a'); circle(g, 7, 7, Math.max(1, r - 2), '#c8ff8a'); if (f > 1) { circle(g, 12, 4, 1, '#7be04a'); circle(g, 4, 12, 1, '#7be04a'); } });
  add('sweat', 1, (g) => { for (let y = 0; y < 8; y++) { const w = y < 3 ? Math.floor(y / 1.5) : Math.round(Math.sqrt(9 - (y - 5) ** 2)); for (let x = -w; x <= w; x++) px(g, 8 + x, 4 + y, '#bfe8ff'); } px(g, 7, 8, '#fff'); });
  add('heart', 2, (g, f) => { const s = ['  ##   ##  ', ' #### #### ', '###########', '###########', ' ######### ', '  #######  ', '   #####   ', '    ###    ', '     #     ']; s.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') px(g, 2 + x, 3 + y + f, y < 2 && x < 4 ? '#ffb3c8' : '#ff3c6e'); })); px(g, 4, 5 + f, '#fff'); });
  add('anger', 2, (g, f) => { const c = f ? '#ff2a40' : '#e01030'; for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) { for (let i = 0; i < 4; i++) { px(g, 8 + sx * (2 + i), 8 + sy * 2, c); px(g, 8 + sx * 2, 8 + sy * (2 + i), c); } } });
  add('sparkle', 4, (g, f) => { const r = [2, 4, 6, 3][f]; for (let i = -r; i <= r; i++) { px(g, 8 + i, 8, Math.abs(i) < 2 ? '#fff' : '#fff6c8'); px(g, 8, 8 + i, Math.abs(i) < 2 ? '#fff' : '#fff6c8'); } if (f === 2) { px(g, 6, 6, '#fff6c8'); px(g, 10, 10, '#fff6c8'); px(g, 10, 6, '#fff6c8'); px(g, 6, 10, '#fff6c8'); } });
  add('smoke', 4, (g, f) => { const r = 3 + f; circle(g, 8, 8, r, ['#ffffffcc', '#ffffff99', '#ffffff66', '#ffffff33'][f]); circle(g, 7, 7, Math.max(1, r - 2), '#ffffff22'); });
  add('shard', 2, (g, f) => { const c = ['#fffbe8', '#ffe9a8', '#e8b04a']; for (let y = 0; y < 7; y++) for (let x = 0; x < 5 - Math.abs(y - 3); x++) px(g, 6 + x + f, 4 + y, c[(x + y) % 3]); px(g, 7 + f, 6, '#fff'); });
  add('exclaim', 1, (g) => { for (let y = 1; y < 10; y++) for (let x = 6; x < 10; x++) px(g, x, y, '#ffe14a'); for (let y = 12; y < 15; y++) for (let x = 6; x < 10; x++) px(g, x, y, '#ffe14a'); for (let y = 1; y < 10; y++) px(g, 6, y, '#b07800'); });
  add('note', 1, (g) => { circle(g, 6, 11, 2, '#fff'); for (let y = 2; y < 11; y++) px(g, 8, y, '#fff'); for (let x = 8; x < 12; x++) px(g, x, 2, '#fff'); px(g, 11, 3, '#fff'); });
  add('dizzy', 2, (g, f) => { const c = f ? '#ffe14a' : '#fff6a8'; for (let i = 0; i < 5; i++) { const a = (i * TAU) / 5 - Math.PI / 2; for (let t = 0; t < 4; t++) px(g, 8 + Math.round(Math.cos(a) * t), 8 + Math.round(Math.sin(a) * t), c); } });
  add('digest', 4, (g, f) => { const r = 2 + f; circle(g, 8, 8, r, '#e9ffd0aa', false); px(g, 8 - 1, 8 - r + 1, '#fff'); });
  add('speed', 1, (g) => { for (let x = 0; x < 16; x++) px(g, x, 8, `rgba(255,255,255,${(x / 16).toFixed(2)})`); });
  add('ring', 1, (g) => circle(g, 8, 8, 7, '#fff', false));
  add('crumb', 2, (g, f) => { circle(g, 8, 8, 2 + f, '#ffffff'); px(g, 7, 7, '#fff'); });
  add('blood', 3, (g, f) => { circle(g, 8, 8, 4 - f, '#c8102e'); px(g, 7, 6, '#ff6a7a'); });
  add('z', 1, (g) => { for (let x = 4; x < 12; x++) { px(g, x, 4, '#fff'); px(g, x, 11, '#fff'); } for (let i = 0; i < 8; i++) px(g, 11 - i, 4 + i, '#fff'); });
  // ---- gun FX (hard-edged pixel shapes, drawn near-white so the instance colour tints them; +x = travel/aim direction) ----
  const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  add('muzzle', 3, (g, f) => { // side-on muzzle flash: hot core, long forward tongue, two swept side petals
    const W = '#ffffff', Y = '#fff6d8', O = '#ffe2a8', len = [15, 12, 8][f], core = [3, 2, 1][f];
    for (let x = 3; x <= len; x++) { const k = (x - 3) / Math.max(1, len - 3), h = Math.round((1 - k) * (f ? 1.6 : 2.6)); for (let y = -h; y <= h; y++) px(g, x, 8 + y, k < 0.35 ? W : k < 0.7 ? Y : O); }
    const pl = [6, 4, 2][f]; for (let i = 0; i < pl; i++) { px(g, 4 + i, 8 - 2 - i, i < 2 ? Y : O); px(g, 4 + i, 8 + 2 + i, i < 2 ? Y : O); if (f < 2) { px(g, 5 + i, 8 - 2 - i, O); px(g, 5 + i, 8 + 2 + i, O); } }
    for (let x = 0; x < 3 - f; x++) px(g, x + 1, 8, O);
    circle(g, 5, 8, core + 1, Y); circle(g, 5, 8, core, W);
  });
  add('boom', 4, (g, f) => { // chunky pixel explosion: filled burst → ring of lumps → scattered puffs
    const W = '#ffffff', L = '#f2f2f2', M = '#cfcfcf', D = '#a8a8a8';
    if (f === 0) { circle(g, 8, 8, 6, M); circle(g, 8, 8, 5, L); circle(g, 8, 8, 3, W); for (let i = 0; i < 8; i++) { const a = (i * TAU) / 8; circle(g, 8 + Math.round(Math.cos(a) * 6), 8 + Math.round(Math.sin(a) * 6), 1, L); } }
    else if (f === 1) { for (let i = 0; i < 10; i++) { const a = (i * TAU) / 10 + 0.2; circle(g, 8 + Math.round(Math.cos(a) * 5), 8 + Math.round(Math.sin(a) * 5), 2, i % 2 ? L : M); } circle(g, 8, 8, 3, W); }
    else if (f === 2) { for (let i = 0; i < 9; i++) { const a = (i * TAU) / 9 + 0.5, x = 8 + Math.round(Math.cos(a) * 6), y = 8 + Math.round(Math.sin(a) * 6); rect(g, x - 1, y - 1, i % 3 ? 3 : 2, 2, i % 2 ? M : D); if (i % 3) px(g, x, y + 1, D); } }
    else { for (let i = 0; i < 7; i++) { const a = (i * TAU) / 7 + 1, x = 8 + Math.round(Math.cos(a) * 7), y = 8 + Math.round(Math.sin(a) * 7); rect(g, x, y, 2, 1, D); if (i % 2) px(g, x + 1, y + 1, D); } }
  });
  add('hole', 1, (g) => { circle(g, 8, 8, 3, '#ffffffaa'); circle(g, 8, 8, 2, '#ffffff'); px(g, 6, 5, '#ffffff66'); px(g, 11, 9, '#ffffff66'); px(g, 5, 10, '#ffffff66'); }); // tinted dark: scorch/puncture decal
  add('chip', 2, (g, f) => { const s = 3 - f; rect(g, 8 - 1, 8 - 1, s, s, '#ffffff'); px(g, 7, 7, '#ffffff'); if (!f) px(g, 9, 9, '#d8d8d8'); });
  add('puff', 4, (g, f) => { // dithered pixel smoke puff (no soft alpha)
    const r = 2 + f * 1.3; for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) { const d = Math.hypot(x, y); if (d <= r && (d < r - 1.4 || (x + y + f) % 2 === 0) && !(f === 3 && (x * 3 + y) % 3 === 0)) px(g, 8 + x, 8 + y, d < r * 0.5 ? '#ffffff' : '#dcdcdc'); }
  });
  add('tag', 1, (g) => { // Y-shaped antibody "tag"
    const W = '#ffffff', E = '#bfefff'; for (let y = 8; y < 14; y++) { px(g, 7, y, W); px(g, 8, y, W); }
    for (let i = 0; i < 5; i++) { px(g, 7 - i, 7 - i, W); px(g, 6 - i, 7 - i, E); px(g, 8 + i, 7 - i, W); px(g, 9 + i, 7 - i, E); }
  });
  add('ammo', 1, (g) => { // a single bullet round
    for (let y = 4; y < 13; y++) for (let x = 6; x < 10; x++) px(g, x, y, y < 7 ? '#ffe9b0' : y > 10 ? '#b8862e' : '#e8b850');
    px(g, 7, 3, '#ffe9b0'); px(g, 8, 3, '#ffe9b0'); for (let y = 5; y < 11; y++) px(g, 6, y, '#fff6d0');
  });
  add('slash', 2, (g, f) => { const c = f ? '#e0e0e0' : '#ffffff'; for (let i = -6 + f * 2; i <= 6 - f * 2; i++) { px(g, 8 + i, 8 + i, c); px(g, 8 + i, 8 - i, c); } }); // crit X
  add('line', 1, (g) => { for (let x = 2; x < 15; x++) px(g, x, 8, x > 10 ? '#ffffff' : '#d8d8d8'); px(g, 14, 7, '#fff'); px(g, 14, 9, '#fff'); }); // hard streak spark
  atlasTex = new THREE.CanvasTexture(c); atlasTex.magFilter = THREE.NearestFilter; atlasTex.minFilter = THREE.NearestFilter; atlasTex.generateMipmaps = false; atlasTex.colorSpace = THREE.SRGBColorSpace;
}

const MAX = 2400;
class Layer {
  constructor(blending) {
    const geo = new THREE.InstancedBufferGeometry(); const q = new THREE.PlaneGeometry(1, 1); geo.index = q.index; geo.attributes.position = q.attributes.position; geo.attributes.uv = q.attributes.uv;
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); // xyz + size
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iFr = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2).setUsage(THREE.DynamicDrawUsage); // frame, rot
    geo.setAttribute('iPos', this.iPos); geo.setAttribute('iCol', this.iCol); geo.setAttribute('iFr', this.iFr); geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending, uniforms: { uTex: { value: atlasTex } },
      vertexShader: `attribute vec4 iPos; attribute vec4 iCol; attribute vec2 iFr; varying vec2 vUv; varying vec4 vC;
        void main(){ float c = cos(iFr.y), s = sin(iFr.y); vec2 p = vec2(position.x*c - position.y*s, position.x*s + position.y*c) * iPos.w;
          vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0); mv.xy += p; gl_Position = projectionMatrix * mv;
          float f = iFr.x; vec2 cell = vec2(mod(f, 16.0), floor(f / 16.0)); vUv = (cell + vec2(uv.x, 1.0 - uv.y)) / 16.0; vUv.y = 1.0 - vUv.y; vC = iCol; }`,
      fragmentShader: 'uniform sampler2D uTex; varying vec2 vUv; varying vec4 vC; void main(){ vec4 t = texture2D(uTex, vUv); if (t.a < 0.05) discard; gl_FragColor = vec4(t.rgb * vC.rgb, t.a * vC.a); }',
    });
    this.mesh = new THREE.Mesh(geo, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 20; this.geo = geo; this.list = [];
  }
}
class Particles {
  init(scene) { if (this.alpha) { this.attach(scene); this.scene = scene; return; } if (!atlasTex) buildAtlas(); this.alpha = new Layer(THREE.NormalBlending); this.add = new Layer(THREE.AdditiveBlending); scene.add(this.alpha.mesh, this.add.mesh); this.scene = scene; }
  attach(scene) { scene.add(this.alpha.mesh, this.add.mesh); }
  // spawn(sprite, {x,y,z,vx,vy,vz,life,size,size1,color,alpha,rot,vr,grav,drag,add,anim:'life'|'loop',fps})
  spawn(name, o) {
    const s = SPR[name]; if (!s) return; const L = o.add ? this.add : this.alpha; if (L.list.length >= MAX) L.list.shift();
    const c = new THREE.Color(o.color ?? 0xffffff);
    L.list.push({ s, x: o.x, y: o.y, z: o.z ?? 0.8, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, t: 0, life: o.life ?? 0.6, size: o.size ?? 0.4, size1: o.size1 ?? o.size ?? 0.4, r: c.r, g: c.g, b: c.b, a: o.alpha ?? 1, rot: o.rot ?? 0, vr: o.vr ?? 0, grav: o.grav ?? 0, drag: o.drag ?? 1.5, anim: o.anim ?? 'life', fps: o.fps ?? 10, fade: o.fade ?? true, follow: o.follow, al: o.align ?? name === 'line' });
  }
  burst(name, x, y, n, o = {}) {
    for (let i = 0; i < n; i++) { const a = o.dir !== undefined ? o.dir + rand(-(o.spread ?? 0.5), o.spread ?? 0.5) : rand(0, TAU), sp = rand(o.speed?.[0] ?? 2, o.speed?.[1] ?? 6); this.spawn(name, { ...o, x: x + rand(-0.1, 0.1), y: y + rand(-0.1, 0.1), z: (o.z ?? 0.8) + rand(-0.3, 0.3), vx: Math.cos(a) * sp + (o.vx ?? 0), vy: Math.sin(a) * sp + (o.vy ?? 0), rot: o.spin ? rand(0, TAU) : 0, vr: o.spin ? rand(-6, 6) : 0, life: (o.life ?? 0.6) * rand(0.7, 1.2), size: (o.size ?? 0.4) * rand(0.8, 1.2) }); }
  }
  impact(x, y, dir = 0, power = 1, color = 0xffffff) {
    this.spawn('star', { x, y, z: 1.2, life: 0.22, size: 1.1 * power, size1: 1.5 * power, add: true, color });
    this.spawn('ring', { x, y, z: 1.0, life: 0.25, size: 0.4, size1: 2.4 * power, add: true, alpha: 0.6 });
    this.burst('spark', x, y, Math.round(6 * power), { dir, spread: 1.1, speed: [5, 12], life: 0.25, size: 0.35, add: true, drag: 5, color: 0xfff2c8 });
    this.burst('splat', x, y, Math.round(4 * power), { speed: [2, 5], life: 0.45, size: 0.45, drag: 3, color: 0xf4f2ff, alpha: 0.9 });
  }
  update(dt, cam) {
    for (const L of [this.alpha, this.add]) {
      let n = 0; const P = L.iPos.array, C = L.iCol.array, Fr = L.iFr.array;
      for (let i = L.list.length - 1; i >= 0; i--) { const p = L.list[i]; p.t += dt; if (p.t >= p.life) { L.list.splice(i, 1); } }
      for (const p of L.list) {
        const k = Math.exp(-p.drag * dt); p.vx *= k; p.vy *= k; p.vz *= k; p.vy += p.grav * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.rot += p.vr * dt; if (p.al && (p.vx || p.vy)) p.rot = Math.atan2(p.vy, p.vx); // streaks point along their motion
        if (p.follow) { p.x += p.follow.dx || 0; }
        const u = p.t / p.life, sz = p.size + (p.size1 - p.size) * u;
        const fr = p.anim === 'loop' ? Math.floor(p.t * p.fps) % p.s.n : Math.min(p.s.n - 1, Math.floor(u * p.s.n));
        P[n * 4] = p.x; P[n * 4 + 1] = p.y; P[n * 4 + 2] = p.z; P[n * 4 + 3] = sz;
        const a = p.a * (p.fade ? Math.min(1, (1 - u) * 3) : 1);
        C[n * 4] = p.r; C[n * 4 + 1] = p.g; C[n * 4 + 2] = p.b; C[n * 4 + 3] = a;
        Fr[n * 2] = p.s.start + fr; Fr[n * 2 + 1] = p.rot; n++;
      }
      L.geo.instanceCount = n; L.iPos.needsUpdate = L.iCol.needsUpdate = L.iFr.needsUpdate = true;
      L.iPos.addUpdateRange?.(0, n * 4); L.iCol.addUpdateRange?.(0, n * 4); L.iFr.addUpdateRange?.(0, n * 2);
    }
  }
  clear() { this.alpha.list.length = 0; this.add.list.length = 0; }
}
export const particles = new Particles();
