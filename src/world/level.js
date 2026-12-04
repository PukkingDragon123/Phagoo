// Builds a room: collision field, organic tissue meshes, veins, villi, motes, currents.
import * as THREE from 'three';
import { Field } from './field.js';
import { sampleGrid, surfaceNets, gridAt } from './mesher.js';
import { tissueMaterial, shared } from '../gfx/materials.js';
import { noise3, noise2, seeded, clamp } from '../core/math.js';
import { softDot } from '../gfx/textures.js';
import { THEMES3 } from './biomes.js';
import { buildDecor } from './decor.js';

export const THEMES = {
  blood: { haze: 0x3a0810, wall: [0.98, 0.5, 0.52], back: [0.5, 0.1, 0.14], top: [1.0, 0.66, 0.66], fog: 0x2a0508, fogD: 0.026, bg: 0x160204, vein: 0xff1a3a, veinGlow: 0.45, sheen: 0xff9090, hemiTop: 0xffc7c0, hemiBot: 0x3a0710, key: 0xfff1e6, rim: 0xff4a5a, mote: 0xffb0b0 },
  dark: { haze: 0x140818, wall: [0.62, 0.32, 0.42], back: [0.2, 0.05, 0.1], top: [0.7, 0.45, 0.55], fog: 0x12030a, fogD: 0.04, bg: 0x08010a, vein: 0x9a2060, veinGlow: 0.25, sheen: 0x9a70b0, hemiTop: 0x9a88c0, hemiBot: 0x1a0510, key: 0xb8c4ff, rim: 0x8040a0, mote: 0xb0a0ff },
  gym: { haze: 0x401408, wall: [1.0, 0.56, 0.46], back: [0.6, 0.18, 0.14], top: [1.0, 0.72, 0.6], fog: 0x2a0a06, fogD: 0.022, bg: 0x1a0603, vein: 0xff5a20, veinGlow: 0.4, sheen: 0xffb080, hemiTop: 0xffe0c0, hemiBot: 0x40100a, key: 0xfff0d8, rim: 0xff8040, mote: 0xffd0a0, stripes: true },
  marrow: { haze: 0x402014, wall: [1.0, 0.86, 0.66], back: [0.6, 0.32, 0.26], top: [1.0, 0.94, 0.8], fog: 0x2a1408, fogD: 0.024, bg: 0x1a0a06, vein: 0xff6070, veinGlow: 0.3, sheen: 0xffe0c0, hemiTop: 0xfff0e0, hemiBot: 0x40201a, key: 0xfff4e0, rim: 0xffa070, mote: 0xfff0c0 },
  wound: { haze: 0x401006, wall: [1.0, 0.42, 0.3], back: [0.5, 0.1, 0.06], top: [1.0, 0.75, 0.45], fog: 0x300806, fogD: 0.03, bg: 0x1c0402, vein: 0xffa020, veinGlow: 0.6, sheen: 0xffc070, hemiTop: 0xffd0a0, hemiBot: 0x400806, key: 0xffe8c8, rim: 0xff6a20, mote: 0xffe080 },
  // chapter II — the crossroads (throat / lungs / stomach / nerve) in the same warm painterly key
  lymph: { haze: 0x3a2c14, wall: [0.94, 0.78, 0.56], back: [0.42, 0.28, 0.16], top: [1.0, 0.92, 0.72], fog: 0x24180a, fogD: 0.026, bg: 0x120a04, vein: 0xe0a040, veinGlow: 0.3, sheen: 0xfff0c0, hemiTop: 0xfff0d8, hemiBot: 0x3a2410, key: 0xfff6e4, rim: 0xe8b060, mote: 0xfff0c8 },
  lung: { haze: 0x3a1828, wall: [1.0, 0.68, 0.72], back: [0.5, 0.22, 0.32], top: [1.0, 0.86, 0.88], fog: 0x26101a, fogD: 0.022, bg: 0x14060c, vein: 0xe0607a, veinGlow: 0.32, sheen: 0xffd8e4, hemiTop: 0xffe8f0, hemiBot: 0x3a1020, key: 0xfff4f6, rim: 0xd890b8, mote: 0xfff0f4 },
  acid: { haze: 0x3a280a, wall: [0.98, 0.62, 0.4], back: [0.46, 0.24, 0.1], top: [1.0, 0.84, 0.56], fog: 0x281806, fogD: 0.028, bg: 0x140a02, vein: 0xd8b030, veinGlow: 0.42, sheen: 0xffe0a0, hemiTop: 0xfff0c8, hemiBot: 0x3a2008, key: 0xfff0d8, rim: 0xe0b040, mote: 0xf0f0a8 },
  nerve: { haze: 0x241a34, wall: [0.8, 0.66, 0.84], back: [0.28, 0.16, 0.34], top: [0.96, 0.88, 0.98], fog: 0x140c1e, fogD: 0.03, bg: 0x0a0610, vein: 0xb8a0ff, veinGlow: 0.45, sheen: 0xf0e0ff, hemiTop: 0xf0e4ff, hemiBot: 0x24102c, key: 0xfff0ff, rim: 0xa890e0, mote: 0xe8e0ff },
  tar: { haze: 0x2a1a14, wall: [0.62, 0.48, 0.46], back: [0.22, 0.14, 0.12], top: [0.8, 0.66, 0.6], fog: 0x1a0e0a, fogD: 0.034, bg: 0x0c0604, vein: 0xff8040, veinGlow: 0.38, sheen: 0xc8a8a0, hemiTop: 0xe8d4c8, hemiBot: 0x2a1410, key: 0xffece0, rim: 0xff9050, mote: 0xc0a898 },
  ...THEMES3, // chapters III-VII: lymphnode, marrowfoundry, liver, cardiac, brain
};
const smax = (a, b, k) => { const h = clamp(0.5 - 0.5 * (b - a) / k); return b * (1 - h) + a * h + k * h * (1 - h); };

export class Room {
  constructor(def) {
    this.def = def; this.id = def.id;
    const rows = def.map.replace(/^\n+|\n+$/g, '').split('\n');
    this.H = rows.length; this.W = Math.max(...rows.map((r) => r.length));
    this.grid = rows.map((r) => r.padEnd(this.W, /[0-9]/.test(r[r.length - 1]) ? r[r.length - 1] : '#'));
    this.theme = THEMES[def.theme || 'blood'];
    this.bounds = { x: 0, y: 0, w: this.W, h: this.H };
    this.spawns = []; this.doors = {};
    const solidCh = new Set(['#']);
    for (let r = 0; r < this.H; r++) for (let c = 0; c < this.W; c++) {
      const ch = this.grid[r][c], x = c + 0.5, y = this.H - 1 - r + 0.5;
      if (/[0-9]/.test(ch)) { const d = (this.doors[ch] ||= { id: ch, x0: c, x1: c + 1, y0: y - 0.5, y1: y + 0.5 }); d.x0 = Math.min(d.x0, c); d.x1 = Math.max(d.x1, c + 1); d.y0 = Math.min(d.y0, y - 0.5); d.y1 = Math.max(d.y1, y + 0.5); }
      else if (!solidCh.has(ch) && ch !== '.' && ch !== ' ') this.spawns.push({ ch, x, y });
    }
    for (const d of Object.values(this.doors)) {
      d.edge = d.x0 <= 0 ? 'L' : d.x1 >= this.W ? 'R' : d.y0 <= 0 ? 'D' : 'U';
      d.cx = (d.x0 + d.x1) / 2; d.cy = (d.y0 + d.y1) / 2;
    }
    this.isSolid = (c, r) => this.grid[this.H - 1 - r][c] === '#';
    this.field = new Field(this.W, this.H, (c, cy, outside) => {
      if (outside) { // open space continues through doors, else solid
        const ch = this.grid[this.H - 1 - cy][c]; if (/[0-9]/.test(ch)) return false; return this.def.openEdges ? ch !== '#' : true;
      }
      return this.isSolid(c, cy);
    }, { rough: def.rough ?? 1 });
    this.currents = (def.currents || []).map((c) => ({ ...c }));
    this.flow = def.flow || [0.6, 0];
  }
  flowAt(x, y, out = [0, 0]) {
    out[0] = this.flow[0]; out[1] = this.flow[1];
    for (const c of this.currents) {
      if (x > c.x && x < c.x + c.w && y > c.y && y < c.y + c.h) {
        const ex = Math.min(x - c.x, c.x + c.w - x), ey = Math.min(y - c.y, c.y + c.h - y), f = clamp(Math.min(ex, ey) / 1.5);
        out[0] += c.vx * f; out[1] += c.vy * f;
      }
    }
    return out;
  }
  build(scene) {
    const g = (this.group = new THREE.Group()); g.name = 'room:' + this.id;
    const T = this.theme, def = this.def, F = this.field, backZ = def.backZ ?? -6, open = !!def.open;
    const rnd = seeded(this.id.length * 977 + this.W);
    const dens = (x, y, z) => {
      let sd = Math.min(F.sample(x, y), 2.6);
      let w = sd - (z > 1.0 ? (z - 1.0) * (z - 1.0) * 0.32 : 0) + (z < -1.2 ? (-1.2 - z) * 0.28 : 0);
      let f = w;
      if (!open) { const b = backZ - z + noise2(x * 0.12, y * 0.12) * 1.3 + noise2(x * 0.5, y * 0.5) * 0.25; f = smax(w, b, 1.6); }
      if (T.stripes) f += Math.sin(y * 3.2 + noise2(x * 0.2, y * 0.1) * 3) * 0.06;
      return f + noise3(x * 0.42, y * 0.42, z * 0.42) * 0.38 + noise3(x * 1.4, y * 1.4, z * 1.4) * 0.09;
    };
    const step = def.step ?? 0.5, x0 = -3, y0 = -3, z0 = open ? -4 : backZ - 2.5;
    const nx = Math.ceil((this.W + 6) / step) + 1, ny = Math.ceil((this.H + 6) / step) + 1, nz = Math.ceil((5.2 - z0) / step) + 1;
    const G = (this.G = sampleGrid(dens, x0, y0, z0, nx, ny, nz, step));
    const mat = (this.mat = tissueMaterial(T));
    const colorFn = (x, y, z, gx, gy, gz, ao) => {
      const back = clamp((-z - 1.5) / 3), top = clamp(gy * 1.4);
      const n = noise2(x * 0.18, y * 0.18) * 0.12;
      const c = [0, 0, 0];
      for (let i = 0; i < 3; i++) { let v = T.wall[i] * (1 - back) + T.back[i] * back; v = v * (1 - top * 0.35) + T.top[i] * top * 0.35; c[i] = (v + n) * ao; }
      return c;
    };
    const CH = Math.ceil(24 / step);
    for (let ci = 0; ci < nx - 1; ci += CH) {
      const geo = surfaceNets(G, ci, Math.min(nx - 1, ci + CH), colorFn);
      if (!geo.index || geo.index.count === 0) continue;
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.castShadow = false; g.add(m);
    }
    if (open && !def.noBackdrop) this.buildBackdrop(g, mat, T);
    this.buildVeins(g, rnd, backZ, open);
    this.buildVilli(g, rnd);
    this.buildMotes(g, rnd);
    this.buildCurrents(g);
    if (T.decor) buildDecor(this, g, seeded(this.id.length * 131 + this.H)); // biome set dressing (decor.js)
    scene.add(g);
    return g;
  }
  // open rooms: a colossal, softly lit vessel wall far behind so the void reads as depth, not emptiness
  buildBackdrop(g, mat, T) {
    const W = this.W + 170, H = this.H + 100, geo = new THREE.PlaneGeometry(W, H, 150, 80), p = geo.attributes.position, col = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), n = noise2(x * 0.035, y * 0.035), n2 = noise2(x * 0.11 + 7, y * 0.11), cell = Math.abs(Math.sin(x * 0.19 + n * 3) * Math.sin(y * 0.21 + n2 * 2));
      const bow = (x / W) * (x / W) * 40 + (y / H) * (y / H) * 22;
      p.setZ(i, n * 7 + n2 * 2.2 + cell * 1.4 + bow);
      const k = 0.42 + n * 0.16 + cell * 0.12, ao = 0.55 + cell * 0.45;
      col.push(T.back[0] * k * ao * 1.2, T.back[1] * k * ao, T.back[2] * k * ao);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.position.set(this.W / 2, this.H / 2, -36); m.receiveShadow = false; g.add(m);
  }
  buildVeins(g, rnd, backZ, open) {
    if (open) return;
    const T = this.theme, curves = [], n = Math.round((this.W * this.H) / 60);
    for (let i = 0; i < n; i++) {
      let x = rnd() * this.W, y = rnd() * this.H; const pts = []; let a = rnd() * Math.PI * 2;
      let ok = true;
      for (let s = 0; s < 9; s++) { const sz = this.surfaceZ(x, y); if (sz === null) { ok = false; break; } pts.push(new THREE.Vector3(x, y, sz + 0.06)); a += (rnd() - 0.5) * 1.1; x += Math.cos(a) * 1.6; y += Math.sin(a) * 1.6; }
      if (ok) curves.push({ c: new THREE.CatmullRomCurve3(pts), r: 0.05 + rnd() * 0.13 });
    }
    const geos = curves.map(({ c, r }) => new THREE.TubeGeometry(c, 28, r, 5, false));
    if (!geos.length) return;
    const merged = mergeGeos(geos);
    const m = new THREE.MeshPhysicalMaterial({ color: 0x8a0a1a, roughness: 0.25, clearcoat: 1, emissive: new THREE.Color(T.vein), emissiveIntensity: 0.25 });
    const u = { uBeat: shared.beat };
    m.onBeforeCompile = (s) => { s.uniforms.uBeat = u.uBeat; s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBeat;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= 0.6 + uBeat*1.6;'); };
    const mesh = new THREE.Mesh(merged, m); mesh.receiveShadow = true; g.add(mesh);
  }
  surfaceZ(x, y) {
    const G = this.G; if (gridAt(G, x, y, -0.4) > 0) return null;
    for (let z = -0.4; z > G.z0 + 0.5; z -= 0.12) if (gridAt(G, x, y, z) > 0) return z;
    return null;
  }
  buildVilli(g, rnd) {
    // little swaying organic polyps along walls near gameplay plane
    const F = this.field, pts = [];
    for (let i = 0; i < this.W * this.H * 0.5 && pts.length < 260; i++) {
      const x = rnd() * this.W, y = rnd() * this.H, s = F.sample(x, y);
      if (s > -0.05 && s < 0.08) { const gr = F.grad(x, y, [0, 0]); pts.push([x, y, -gr[0], -gr[1], (rnd() - 0.5) * 2.4 - 0.6, 0.5 + rnd() * 0.9]); }
    }
    if (!pts.length) return;
    const geo = new THREE.CylinderGeometry(0.02, 0.09, 1, 6, 4, false); geo.translate(0, 0.5, 0);
    const tip = new THREE.SphereGeometry(0.075, 8, 6); tip.translate(0, 1, 0);
    const vg = mergeGeos([geo, tip]);
    const mat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(...this.theme.top), roughness: 0.3, clearcoat: 1, sheen: 1, sheenColor: new THREE.Color(this.theme.sheen), emissive: new THREE.Color(this.theme.vein), emissiveIntensity: 0.12 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = shared.time;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 ip = instanceMatrix[3]; float ph = ip.x*1.3 + ip.y*0.7;
          transformed.x += sin(uTime*1.8 + ph) * position.y*position.y*0.25; transformed.z += cos(uTime*1.3 + ph) * position.y*position.y*0.15;`);
    };
    const im = new THREE.InstancedMesh(vg, mat, pts.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), s = new THREE.Vector3(), p = new THREE.Vector3();
    pts.forEach(([x, y, nx, ny, z, sc], i) => { d.set(nx, ny, 0.25).normalize(); q.setFromUnitVectors(up, d); s.set(sc, sc, sc); p.set(x - nx * 0.25, y - ny * 0.25, z); m4.compose(p, q, s); im.setMatrixAt(i, m4); });
    im.castShadow = true; im.receiveShadow = true; g.add(im);
  }
  buildMotes(g, rnd) {
    const n = Math.min(900, Math.round(this.W * this.H * 0.35)), pos = new Float32Array(n * 3), sz = new Float32Array(n);
    for (let i = 0; i < n; i++) { pos[i * 3] = rnd() * this.W; pos[i * 3 + 1] = rnd() * this.H; pos[i * 3 + 2] = -4 + rnd() * 10; sz[i] = 0.5 + rnd() * 1.5; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('size', new THREE.BufferAttribute(sz, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: shared.time, uTex: { value: softDot() }, uCol: { value: new THREE.Color(this.theme.mote) }, uW: { value: this.W }, uH: { value: this.H }, uFlow: { value: new THREE.Vector2(...this.flow) } },
      vertexShader: `uniform float uTime, uW, uH; uniform vec2 uFlow; attribute float size; varying float vA;
        void main(){ vec3 p = position; p.xy += uFlow * uTime * (0.6 + size*0.3); p.x += sin(uTime*0.7 + position.y)*0.4; p.y += cos(uTime*0.5 + position.x)*0.4;
          p.x = mod(p.x, uW); p.y = mod(p.y, uH);
          vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = size * 26.0 / -mv.z * (1.0 + step(3.0, p.z)*1.5);
          vA = 0.35 + 0.3*sin(uTime*2.0 + position.x*3.0); }`,
      fragmentShader: 'uniform sampler2D uTex; uniform vec3 uCol; varying float vA; void main(){ vec4 t = texture2D(uTex, gl_PointCoord); gl_FragColor = vec4(uCol * t.a * vA, 1.0); }',
    });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; g.add(pts);
  }
  buildCurrents(g) {
    if (!this.currents.length) return;
    for (const c of this.currents) {
      const n = Math.round(c.w * c.h * 0.6), geo = new THREE.PlaneGeometry(1, 0.05); const sp = Math.hypot(c.vx, c.vy) || 1;
      const mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uTime: shared.time, uC: { value: new THREE.Vector4(c.x, c.y, c.w, c.h) }, uV: { value: new THREE.Vector2(c.vx, c.vy) } },
        vertexShader: `uniform float uTime; uniform vec4 uC; uniform vec2 uV; attribute vec3 seed; varying float vA; varying vec2 vUv;
          void main(){ vec2 dir = normalize(uV); float sp = length(uV); bool hz = abs(uV.x) >= abs(uV.y);
            float L = hz ? uC.z : uC.w; float a = mod((hz ? seed.x : seed.y) * L + uTime * sp * (0.8 + seed.z*0.6), L);
            vec2 wp = hz ? vec2(uV.x > 0.0 ? uC.x + a : uC.x + uC.z - a, uC.y + seed.y*uC.w) : vec2(uC.x + seed.x*uC.z, uV.y > 0.0 ? uC.y + a : uC.y + uC.w - a);
            vec2 perp = vec2(-dir.y, dir.x);
            vec3 pos = vec3(wp + dir*position.x*(0.6+sp*0.25) + perp*position.y, (seed.z-0.5)*3.0);
            vA = sin(3.14159 * clamp(a / L, 0.0, 1.0)) * 0.5; vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0); }`,
        fragmentShader: 'varying float vA; varying vec2 vUv; void main(){ float f = sin(vUv.x*3.14159); gl_FragColor = vec4(vec3(1.0,0.85,0.85)*vA*f*0.55, 1.0); }',
      });
      const ig = new THREE.InstancedBufferGeometry().copy(geo); ig.instanceCount = n;
      const seeds = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) seeds[i] = Math.random();
      ig.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
      const m = new THREE.Mesh(ig, mat); m.frustumCulled = false; g.add(m);
    }
  }
  dispose(scene) {
    if (!this.group) return; scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    this.group = null;
  }
}

export function mergeGeos(geos) {
  // minimal merge (position/normal/uv, indexed or not)
  let vc = 0, ic = 0; const parts = geos.map((g) => { const ng = g.index ? g : g; const n = ng.attributes.position.count; const idx = ng.index ? ng.index.array : null; const r = { g: ng, n, idx, ic: idx ? idx.length : n }; vc += n; ic += r.ic; return r; });
  const pos = new Float32Array(vc * 3), nrm = new Float32Array(vc * 3), uv = new Float32Array(vc * 2), index = new Uint32Array(ic);
  let vo = 0, io = 0;
  for (const p of parts) {
    pos.set(p.g.attributes.position.array, vo * 3); if (p.g.attributes.normal) nrm.set(p.g.attributes.normal.array, vo * 3); if (p.g.attributes.uv) uv.set(p.g.attributes.uv.array, vo * 2);
    if (p.idx) for (let i = 0; i < p.idx.length; i++) index[io + i] = p.idx[i] + vo; else for (let i = 0; i < p.n; i++) index[io + i] = i + vo;
    vo += p.n; io += p.ic;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere(); return g;
}
