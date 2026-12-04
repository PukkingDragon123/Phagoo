// THE DECK: the genome screen's controls as real objects bolted in front of the feed (owner: SKILLTREE).
// Its own transparent WebGL layer at native device resolution, over the game canvas: the feed goes through the pixel pass, the
// deck never does, so its Alagard type stays razor sharp. 1 world unit = 1 CSS px on the z = 0 plane; every printed face sits
// exactly there, integer-aligned, texel for pixel. Riveted steel plates swing in on hinges, keycaps sink when their key is hit,
// the install plunger slams down, the stores are glass canisters whose fluid rises and falls, the inspector's brass gauge sweeps
// the stat from now to installed, the inspector flips like a split-flap card when you step to the next part.
import * as THREE from 'three';
import { envMap } from './mats.js';

export const FONT = "'Alagard'";
export const C = { ink: '#0a0505', bone: '#eadcbf', boneD: '#b9a88a', haz: '#ffc23a', crim: '#ff5a4a', own: '#a6e86a', ready: '#ffc23a', poor: '#ff7a5a', lock: '#9aa0a6', sealed: '#ff5a4a' };
export const tier = () => (innerHeight >= 1400 ? 3 : innerHeight >= 900 ? 2 : 1);
// Alagard is pixel exact at 16 / 32 / 48: s = small print, b = body, h = headings
export const sizes = () => { const t = tier(); return { u: t, s: 16 * Math.max(1, t - 1), b: 16 * t, h: 16 * (t + 1) }; };

// ---------------------------------------------------------------- 2D: type, wrap, steel
const OFF = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];
const _mc = document.createElement('canvas').getContext('2d');
export function measure(s, size) { _mc.font = `${size}px ${FONT}`; return Math.round(_mc.measureText(String(s)).width); }
// x / y = left / top of the line box (16k tall); ink outline one font pixel wide; returns the width
export function text(g, s, x, y, size, col = C.bone, o = {}) {
  s = String(s ?? ''); g.font = `${size}px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
  const k = size / 16, w = Math.round(g.measureText(s).width); if (o.align === 'center') x -= w / 2; else if (o.align === 'right') x -= w;
  x = Math.round(x); const by = Math.round(y) + 12 * k;
  if (o.ol !== false) { g.fillStyle = o.ink || C.ink; for (const [a, b] of OFF) g.fillText(s, x + a * k, by + b * k); }
  g.fillStyle = col; g.fillText(s, x, by); return w;
}
export function wrap(s, maxW, size) {
  _mc.font = `${size}px ${FONT}`; const out = []; let line = '';
  for (const w of String(s ?? '').split(/\s+/).filter(Boolean)) { const t = line ? line + ' ' + w : w; if (line && _mc.measureText(t).width > maxW) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}
let _noise = null;
function noise() {
  if (_noise) return _noise; const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), im = g.createImageData(n, n); let s = 7;
  const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < n; y++) { const row = (R() - 0.5) * 18; for (let x = 0; x < n; x++) { const v = 128 + row + (R() - 0.5) * 26, i = (y * n + x) * 4; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } }
  g.putImageData(im, 0, 0); return (_noise = c);
}
// brushed blackened steel, lit from the top
export function steel(g, w, h, top = '#2d3238', bot = '#15181b') {
  const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, top); gr.addColorStop(1, bot); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.3; g.fillStyle = g.createPattern(noise(), 'repeat'); g.fillRect(0, 0, w, h); g.restore();
}
export function hazard(g, x, y, w, h, st) {
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = '#141210'; g.fillRect(x, y, w, h); g.fillStyle = C.haz;
  for (let i = x - h; i < x + w; i += st * 2) { g.beginPath(); g.moveTo(i, y + h); g.lineTo(i + st, y + h); g.lineTo(i + st + h, y); g.lineTo(i + h, y); g.fill(); }
  g.restore();
}
export function well(g, x, y, w, h, u, fill = 'rgba(6,3,4,0.72)') { // a recessed slot: dark fill, shadow lip on top, light lip below
  g.fillStyle = fill; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(x, y, w, u); g.fillStyle = 'rgba(255,236,210,0.12)'; g.fillRect(x, y + h - u, w, u);
}

// ---------------------------------------------------------------- 3D bits
let _M = null;
const M = () => (_M ||= {
  steel: new THREE.MeshStandardMaterial({ color: '#3a4047', metalness: 0.85, roughness: 0.38, flatShading: true }),
  dark: new THREE.MeshStandardMaterial({ color: '#1d2024', metalness: 0.7, roughness: 0.5, flatShading: true }),
  rivet: new THREE.MeshStandardMaterial({ color: '#8d8f90', metalness: 0.95, roughness: 0.3, flatShading: true }),
  brass: new THREE.MeshStandardMaterial({ color: '#c99a45', metalness: 0.95, roughness: 0.28, flatShading: true }),
  crim: new THREE.MeshStandardMaterial({ color: '#7e1622', metalness: 0.35, roughness: 0.42, flatShading: true }),
  grip: new THREE.MeshStandardMaterial({ color: '#b3202c', metalness: 0.1, roughness: 0.55, flatShading: true }),
  glass: new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.2, metalness: 0.2, roughness: 0.04, depthWrite: false }),
});
const _lm = new Map();
export const lampMat = (col) => { if (!_lm.has(col)) _lm.set(col, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.85, roughness: 0.22, metalness: 0 })); return _lm.get(col); };
const _g = {};
const DOME = () => (_g.dome ||= new THREE.SphereGeometry(1, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2)); // faces +z
const RING = () => (_g.ring ||= new THREE.TorusGeometry(1, 0.24, 6, 20));
const CYL = () => (_g.cyl ||= new THREE.CylinderGeometry(1, 1, 1, 18));
const CYLO = () => (_g.cylo ||= new THREE.CylinderGeometry(1, 1, 1, 18, 1, true));
const BOX = () => (_g.box ||= new THREE.BoxGeometry(1, 1, 1));
const own = (geo) => { geo.userData.own = true; return geo; };
// a chamfered slab, w x h outside, front cap ((w - 2b) x (h - 2b)) at z = -0.5 behind the printed face
function slab(w, h, d, b, hole) {
  const s = new THREE.Shape(), x = w / 2 - b, y = h / 2 - b; s.moveTo(-x, -y); s.lineTo(x, -y); s.lineTo(x, y); s.lineTo(-x, y); s.lineTo(-x, -y);
  if (hole) { const p = new THREE.Path(), hx = hole.w / 2 + b, hy = hole.h / 2 + b; p.moveTo(hole.x - hx, hole.y - hy); p.lineTo(hole.x - hx, hole.y + hy); p.lineTo(hole.x + hx, hole.y + hy); p.lineTo(hole.x + hx, hole.y - hy); p.lineTo(hole.x - hx, hole.y - hy); s.holes.push(p); }
  const dep = Math.max(1, d - 2 * b), geo = new THREE.ExtrudeGeometry(s, { depth: dep, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 1, curveSegments: 1 });
  geo.translate(0, 0, -(dep + b) - 0.5); return own(geo);
}
export function lamp(r, col) { const g = new THREE.Group(), ring = new THREE.Mesh(RING(), M().rivet), dome = new THREE.Mesh(DOME(), lampMat(col)); ring.scale.setScalar(r); dome.scale.set(r * 0.82, r * 0.82, r * 0.7); g.add(ring, dome); g.userData.dome = dome; return g; }
function canister(r, hgt, col) {
  const g = new THREE.Group(), cap = Math.max(3, r * 0.42), inner = hgt - cap * 2;
  const glass = new THREE.Mesh(CYLO(), M().glass); glass.scale.set(r, inner, r);
  const liq = new THREE.Mesh(CYL(), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35, roughness: 0.25, metalness: 0 })); liq.scale.set(r * 0.84, 1, r * 0.84);
  const top = new THREE.Mesh(CYL(), M().brass), bot = new THREE.Mesh(CYL(), M().brass); top.scale.set(r * 1.16, cap, r * 1.16); bot.scale.copy(top.scale); top.position.y = inner / 2 + cap / 2; bot.position.y = -inner / 2 - cap / 2;
  g.add(liq, glass, top, bot);
  for (const a of [-0.6, 0.6]) { const rod = new THREE.Mesh(CYL(), M().rivet); rod.scale.set(r * 0.09, inner, r * 0.09); rod.position.set(Math.sin(a) * r * 1.08, 0, Math.cos(a) * r * 1.08); g.add(rod); }
  g.userData = { liq, inner, lv: -1, to: 0, flash: 0, col: new THREE.Color(col), shake: 0 }; return g;
}
function gauge(r) {
  const g = new THREE.Group(), ring = new THREE.Mesh(RING(), M().brass); ring.scale.set(r, r, r * 0.8);
  const ghost = new THREE.Mesh(BOX(), lampMat('#7c6a52')), needle = new THREE.Mesh(BOX(), lampMat(C.own)), hub = new THREE.Mesh(DOME(), M().brass);
  for (const [m, z] of [[ghost, 1.5], [needle, 3]]) { m.geometry = BOX(); m.scale.set(Math.max(2, r * 0.09), r * 0.86, 2); m.position.z = z; }
  const pg = new THREE.Group(), pn = new THREE.Group(); ghost.position.y = needle.position.y = r * 0.4; pg.add(ghost); pn.add(needle); hub.scale.setScalar(r * 0.16); hub.position.z = 3;
  g.add(ring, pg, pn, hub); g.userData = { pg, pn }; return g;
}
function plungerHandle(u) {
  const g = new THREE.Group(), rod = new THREE.Mesh(CYL(), M().rivet), bar = new THREE.Mesh(CYL(), M().dark), gl = new THREE.Mesh(CYL(), M().grip), gr = new THREE.Mesh(CYL(), M().grip);
  rod.scale.set(4 * u, 70 * u, 4 * u); rod.position.y = -35 * u;
  bar.scale.set(6 * u, 96 * u, 6 * u); bar.rotation.z = Math.PI / 2;
  for (const [m, s] of [[gl, -1], [gr, 1]]) { m.scale.set(8 * u, 30 * u, 8 * u); m.rotation.z = Math.PI / 2; m.position.x = s * 52 * u; }
  g.add(rod, bar, gl, gr); g.userData.grips = [gl, gr]; return g;
}
const SW = 0.86; // gauge sweep (rad either side of 12 o'clock)
const backOut = (x) => { const c = 1.9; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const smooth = (x) => x * x * (3 - 2 * x);

// ---------------------------------------------------------------- a panel: chamfered steel slab + printed face + rivets + parts
class Panel {
  constructor(deck, name, o = {}) {
    Object.assign(this, { deck, name, o, k: 0, to: 0, wait: 0, w: 0, h: 0, x: 0, y: 0, press: 0, pressT: 0, hot: null, flip: -1, regions: [], parts: new Map(), dirty: true, key: '' });
    this.pivot = new THREE.Group(); this.root = new THREE.Group(); this.pivot.add(this.root); this.pivot.visible = false; deck.scene.add(this.pivot);
  }
  get b() { return this.o.bevel ?? 3 * tier(); }
  get d() { return this.o.depth ?? 12 * tier(); }
  layout(x, y, w, h) {
    x = Math.round(x); y = Math.round(y); w = Math.max(8, Math.round(w)); h = Math.max(8, Math.round(h)); this.x = x; this.y = y;
    if (w !== this.w || h !== this.h || this.dpr !== this.deck.dpr) { this.w = w; this.h = h; this.dpr = this.deck.dpr; this.build(); this.dirty = true; }
    return this;
  }
  build() {
    const { w, h } = this, b = this.b, dpr = this.deck.dpr;
    if (this.body) { this.root.remove(this.body, this.face); this.body.geometry.dispose(); this.face.geometry.dispose(); this.face.material.map.dispose(); this.face.material.dispose(); }
    for (const r of this.rivets || []) this.root.remove(r);
    this.body = new THREE.Mesh(slab(w, h, this.d, b, this.o.hole?.(this)), this.o.mat || M().steel); this.body.userData.panel = this;
    const fw = (this.fw = w - 2 * b), fh = (this.fh = h - 2 * b), cv = (this.cv ||= document.createElement('canvas')); cv.width = Math.round(fw * dpr); cv.height = Math.round(fh * dpr);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(fw, fh), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: !!this.o.hole })); this.face.userData.panel = this;
    this.root.add(this.body, this.face); this.rivets = [];
    if (this.o.rivets !== false) { const u = tier(), r = 3 * u, i = b + 5 * u; for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const m = new THREE.Mesh(DOME(), M().rivet); m.userData.panel = this; m.scale.set(r, r, r * 0.8); m.position.set(sx * (w / 2 - i), sy * (h / 2 - i), 0); this.root.add(m); this.rivets.push(m); } }
  }
  set(data, { flip = false } = {}) { // new content: redraw now, or flip the card over and redraw at the edge
    const key = JSON.stringify(data ?? null); if (key === this.key) return; this.key = key; this.data = data;
    if (flip && this.k >= 1 && this.to === 1) { this.flip = 0; this.flipPending = true; } else this.dirty = true;
  }
  redraw() {
    if (!this.cv) return; const g = this.cv.getContext('2d'), dpr = this.deck.dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, this.fw, this.fh);
    this.regions = []; for (const p of this.parts.values()) p.used = false;
    try { this.o.draw?.(g, this.fw, this.fh, this, this.data); } catch (e) { console.warn('[deck] draw', this.name, e); }
    for (const [k, p] of this.parts) if (!p.used) { this.root.remove(p.obj); p.obj.traverse((o) => { if (o.geometry?.userData.own) o.geometry.dispose(); }); this.parts.delete(k); }
    this.face.material.map.needsUpdate = true; this.dirty = false;
  }
  part(key, make) { let p = this.parts.get(key); if (!p) { p = { obj: make() }; p.obj.traverse((o) => { o.userData.panel = this; }); this.parts.set(key, p); this.root.add(p.obj); } p.used = true; return p.obj; }
  at(obj, px, py, z = 0) { obj.position.set(px - this.fw / 2, this.fh / 2 - py, z); return obj; } // face px -> panel space
  region(x, y, w, h, act, arg) { this.regions.push({ x, y, w, h, act, arg }); }
  show(on, delay = 0) { const t = on ? 1 : 0; if (t === this.to) return; this.to = t; this.wait = on ? delay : 0; }
  tap(t = 0.13) { this.pressT = t; }
  update(dt) {
    if (this.wait > 0) this.wait -= dt; else this.k = this.to ? Math.min(1, this.k + dt / (this.o.tin || 0.5)) : Math.max(0, this.k - dt / 0.22);
    const vis = this.k > 0 && !!this.face; this.pivot.visible = vis; if (!vis) return; // never shown before it was laid out
    if (this.dirty) this.redraw();
    const e = this.to ? backOut(this.k) : smooth(this.k), a = (1 - e) * 1.5, W = innerWidth, H = innerHeight, { x, y, w, h } = this, hg = this.o.hinge || 'left';
    const hx = hg === 'left' ? x : hg === 'right' ? x + w : x + w / 2, hy = hg === 'top' ? y : hg === 'bottom' ? y + h : y + h / 2;
    // a panel can sit deeper (o.z < 0) and still print texel for pixel: scaled up about the eye by exactly what perspective takes off
    const zb = this.o.z || 0, D = this.deck.cam.position.z, f = (D - zb) / D; this.pivot.scale.setScalar(f);
    this.pivot.position.set((hx - W / 2) * f, (H / 2 - hy) * f, zb);
    this.pivot.rotation.set(hg === 'top' ? a : hg === 'bottom' ? -a : 0, hg === 'left' ? a : hg === 'right' ? -a : 0, 0);
    this.pressT = Math.max(0, this.pressT - dt); this.press += ((this.pressT > 0 || this.held ? 1 : 0) - this.press) * Math.min(1, dt * 30);
    let fa = 0; if (this.flip >= 0) { this.flip += dt / 0.34; if (this.flip >= 0.5 && this.flipPending) { this.flipPending = false; this.redraw(); } if (this.flip >= 1) this.flip = -1; else fa = this.flip < 0.5 ? this.flip * Math.PI : (this.flip - 1) * Math.PI; }
    this.root.position.set(x + w / 2 - hx, -(y + h / 2 - hy), -this.press * this.d * 0.45); this.root.rotation.x = fa;
    const tilt = Math.min(1.5, Math.abs(a) + Math.abs(fa)); this.face.material.color.setScalar(0.42 + 0.58 * Math.cos(tilt)); // printed faces catch the same light the slab does
    this.o.tick?.(this, dt);
  }
  hitRegion(uv) { const px = uv.x * this.fw, py = (1 - uv.y) * this.fh; return this.regions.find((r) => px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h) || null; }
}

// plate widths, and the stretch of screen an L2 room is framed into (between the section plate and the rack / the edge)
const PW = { sec: (u) => (u > 1 ? 225 : 262) * u, rack: (u) => (u > 1 ? 240 : 280) * u };
export function l2Gap(nucleus) { const u = tier(), m = 16 * u; return [m + PW.sec(u) + 10 * u, innerWidth - m - (nucleus ? PW.rack(u) + 10 * u : 0)]; }

// ---------------------------------------------------------------- the deck
export class Deck {
  constructor() {
    this.dpr = Math.min(2, devicePixelRatio || 1); this.t = 0; this.caps = []; this.data = {}; this.hover = null;
    const cv = (this.canvas = document.createElement('canvas')); cv.className = 'tr-deck';
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, powerPreference: 'high-performance' }));
    r.setClearColor(0x000000, 0); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    const sc = (this.scene = new THREE.Scene()); this.cam = new THREE.PerspectiveCamera(34, 1, 10, 9000);
    sc.add(new THREE.HemisphereLight(0xffe6d6, 0x3a0c12, 1.25));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6); key.position.set(-0.55, 1, 0.9); sc.add(key);
    const rim = new THREE.DirectionalLight(0xff5444, 1.1); rim.position.set(0.8, -0.7, 0.35); sc.add(rim);
    try { sc.environment = envMap(r); sc.environmentIntensity = 0.9; } catch {}
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    this.build(); this.resize();
    try { document.fonts?.load?.(`16px ${FONT}`).then(() => this.redrawAll()).catch(() => {}); } catch {}
  }
  warm(extra = []) {
    try { this.set({ level: 3, head: { crumbs: [{ t: 'PHAGOO' }] }, res: [], insp: { cap: 'LIVE', plate: { kick: '', title: '', st: 'ready', word: '', desc: '', fx: { label: '', a: '', b: '' }, reqs: [], cost: [] }, btn: { mode: 'go', label: '' } }, keys: [{ cap: 'A', act: '' }] });
      this.open = true; this.layout(); for (const p of this.all()) if (p.face) { p.k = 1; p.to = 1; p.wait = 0; p.update(0); } for (const [sc, cam] of extra) this.renderer.compile(sc, cam); this.render();
      for (const p of this.all()) { p.k = 0; p.to = 0; p.update(0); } this.open = false; this.data = {}; for (const p of this.all()) p.key = ''; } catch (e) { console.warn('[deck] warm', e); }
  }
  redrawAll() { for (const p of this.all()) p.dirty = true; this.dirtyLayout = true; }
  all() { return [...Object.values(this.P), ...this.caps]; }
  resize() {
    const w = innerWidth, h = innerHeight; this.dpr = Math.min(2, devicePixelRatio || 1); this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false);
    const c = this.cam; c.aspect = w / h; c.updateProjectionMatrix(); c.position.set(0, 0, h / 2 / Math.tan((c.fov * Math.PI) / 360)); c.lookAt(0, 0, 0); c.far = c.position.z + 4000; c.updateProjectionMatrix();
    this.dirtyLayout = true;
  }
  // ---------------- what to show (plain data from the screen; each part redraws only when its data changes)
  set(d) {
    this.data = d; const P = this.P;
    P.back.set({ lv: d.level, pad: d.pad }); P.head.set(d.head); P.res.set(d.res);
    if (d.sec) P.sec.set(d.sec); if (d.rack) P.rack.set(d.rack);
    if (d.insp) { P.insp.set(d.insp.plate, { flip: true }); P.port.set(d.insp.cap); P.plunger.set(d.insp.btn); }
    this.setKeys(d.keys || []); this.dirtyLayout = true;
  }
  build() {
    const P = (this.P = {}), mk = (n, o) => (P[n] = new Panel(this, n, o));
    mk('back', { hinge: 'top', mat: M().crim, depth: 14 * tier(), rivets: false, draw: drawBack, act: 'back' });
    mk('head', { hinge: 'top', draw: drawHead });
    mk('res', { hinge: 'top', draw: drawRes, tick: tickRes });
    mk('sec', { hinge: 'left', draw: drawSec, tick: tickLamps });
    mk('rack', { hinge: 'right', draw: drawRack });
    mk('port', { hinge: 'right', draw: drawPort, hole: (p) => p.win && { x: p.win.x + p.win.w / 2 - p.fw / 2, y: p.fh / 2 - (p.win.y + p.win.h / 2), w: p.win.w, h: p.win.h } });
    mk('insp', { hinge: 'right', draw: drawInsp, tick: tickInsp });
    mk('plunger', { hinge: 'bottom', draw: drawPlunger, tick: tickPlunger, act: 'install', depth: 40 * tier(), mat: M().dark });
    mk('rail', { hinge: 'bottom', rivets: true, draw: drawRail, depth: 8 * tier(), z: -10 * tier() }); // the keycaps stand 10u proud of it
  }
  setKeys(list) {
    while (this.caps.length < list.length) this.caps.push(new Panel(this, 'cap' + this.caps.length, { hinge: 'bottom', mat: M().dark, rivets: false, depth: 12 * tier(), draw: drawCap, tin: 0.36 }));
    this.caps.forEach((c, i) => { const it = list[i]; c.item = it || null; if (it) { c.set({ cap: it.cap, hot: it.hot }, { flip: true }); c.o.act = 'key'; c.arg = it; } });
  }
  // ---------------- layout (CSS px, top-left origin), per level
  layout() {
    this.dirtyLayout = false; const d = this.data, { u, s, b, h } = sizes(), W = innerWidth, H = innerHeight, m = 16 * u, P = this.P, lv = d.level || 1;
    // top: BACK cap, the GENOME plate with its breadcrumbs, the four stores
    const topH = h + 20 * u; P.back.layout(m, 12 * u, measure('BACK', b) + 46 * u, topH);
    const crumbs = d.head?.crumbs || [], cw = crumbs.reduce((a, c, i) => a + measure(c.t, b) + (i ? measure(' / ', b) : 0), 0);
    P.head.layout(P.back.x + P.back.w + 10 * u, 12 * u, measure('GENOME', h) + cw + 52 * u, topH);
    const rw = 4 * (measure('9999', b) + 30 * u) + 20 * u; P.res.layout(W - m - rw, 12 * u, rw, topH);
    const top = 12 * u + topH + 12 * u, topR = P.res.y + P.res.h + 10 * u; // left / right column tops
    // bottom: the key rail
    const caps = this.caps.filter((c) => c.item), capH = b + 14 * u; let rx = 0; const gap = 14 * u, lab = [];
    for (const c of caps) { const cw = measure(c.item.cap, b) + 18 * u, lw = measure(c.item.act, b); lab.push([c, cw, lw]); rx += cw + 8 * u + lw + gap; }
    const railW = Math.max(120 * u, rx - gap + 28 * u), railH = capH + 14 * u, railY = H - 10 * u - railH, railX = Math.round((W - railW) / 2);
    P.rail.layout(railX, railY, railW, railH); P.rail.labs = [];
    let cx = railX + 14 * u; for (const [c, cw, lw] of lab) { c.layout(cx, railY + 7 * u, cw, capH); P.rail.labs.push([cx + cw + 8 * u - railX - P.rail.b, c.item.act]); cx += cw + 8 * u + lw + gap; }
    P.rail.dirty = true; const bot = railY - 12 * u;
    // L2: the section plate (left), the splice rack (right, nucleus)
    if (d.sec) { const w = PW.sec(u), hh = secHeight(d.sec, w, P.sec); P.sec.layout(m, Math.max(top, bot - hh), w, hh); }
    if (d.rack) { const w = PW.rack(u); P.rack.layout(W - m - w, topR, w, rackHeight(d.rack, w)); }
    // L3: the inspector column (porthole + data plate) and the plunger beside it
    if (d.insp) {
      const w = (u > 1 ? 300 : 330) * u, x = W - m - w, ph = inspHeight(d.insp.plate, w), avail = bot - topR - 10 * u;
      const portH = Math.max(0, Math.min(200 * u, avail - ph)); P.port.layout(x, topR, w, portH); P.port.visibleOk = portH >= 90 * u;
      P.insp.layout(x, P.port.visibleOk ? topR + portH + 10 * u : topR, w, ph);
      const pw = 124 * u, phh = 37 * u + b + s; /* label well + key line + hazard foot */ P.plunger.layout(x - 16 * u - pw, Math.min(bot, P.insp.y + P.insp.h) - phh, pw, phh);
    }
    const on = (p, v, dl = 0) => p.show(v && this.open, dl);
    on(P.back, true, 0); on(P.head, true, 0.05); on(P.res, true, 0.1); on(P.rail, true, 0.08);
    on(P.sec, lv === 2 && !!d.sec, 0.12); on(P.rack, lv === 2 && !!d.rack, 0.18);
    on(P.port, lv === 3 && !!d.insp && P.port.visibleOk, 0.05); on(P.insp, lv === 3 && !!d.insp, 0.12); on(P.plunger, lv === 3 && !!d.insp, 0.22);
    this.caps.forEach((c, i) => c.show(!!c.item && this.open, 0.14 + i * 0.05));
  }
  portWindow() { const p = this.P.port, w = p.win; return w && p.k > 0 ? { w: w.w * this.dpr, h: w.h * this.dpr } : null; }
  // ---------------- frame
  update(dt) {
    this.t += dt; if (this.dirtyLayout) this.layout();
    const ready = lampMat(C.ready); ready.emissiveIntensity = 0.55 + 0.5 * (0.5 + 0.5 * Math.sin(this.t * 5));
    for (const p of this.all()) p.update(dt);
  }
  render() { this.renderer.render(this.scene, this.cam); }
  // ---------------- picking: the deck sits in front of the machine, so it wins
  pick(x, y) {
    if (x == null) return null; this.ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); this.ray.setFromCamera(this.ndc, this.cam);
    const roots = this.all().filter((p) => p.pivot.visible && p.k > 0.6).map((p) => p.pivot), hit = this.ray.intersectObjects(roots, true)[0]; if (!hit) return null;
    let o = hit.object; while (o && !o.userData.panel) o = o.parent; const p = o?.userData.panel; if (!p) return null;
    const rg = hit.object === p.face && hit.uv ? p.hitRegion(hit.uv) : null;
    return { panel: p, act: rg?.act || p.o.act || null, arg: rg ? rg.arg : p.arg, key: p.name + ':' + (rg ? rg.act + rg.arg : '') };
  }
  setHover(h) {
    const k = h?.key || ''; if (k === this.hoverKey) return; this.hoverKey = k; this.hover = h;
    for (const p of this.all()) { const v = h?.panel === p ? h.key : null; if (p.hot !== v) { p.hot = v; p.dirty = true; } }
  }
  pressKey(code) { for (const c of this.caps) if (c.item?.codes?.includes(code)) c.tap(); if (code === 'Escape' || code === 'Backspace') this.P.back.tap(); }
  slam() { const p = this.P.plunger; p.slammed = true; p.tap(0.2); }
  canister(k, kind) { const c = [...this.P.res.parts].find(([q]) => q.startsWith(`can:${k}:`))?.[1].obj; if (c) { c.userData.flash = 1; c.userData.kind = kind; if (kind === 'short') c.userData.shake = 0.5; } }
  attach(parent) { if (this.canvas.parentNode !== parent) parent.appendChild(this.canvas); this.open = true; this.resize(); this.redrawAll(); }
  close() { this.open = false; this.dirtyLayout = true; }
  get settled() { return this.all().every((p) => p.k === 0 || p.k === 1); }
}

// ---------------------------------------------------------------- the printed faces
const hotCol = (p, key) => p.hot && p.hot === key;
function drawBack(g, w, h, p, d) {
  const { u, s, b } = sizes(), hot = !!p.hot; steel(g, w, h, hot ? '#a3202e' : '#7a1823', hot ? '#4d0c14' : '#3a0910');
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, h - 4 * u, w, 4 * u);
  const ax = 10 * u, ay = Math.round(h / 2 - 2 * u), ah = 8 * u; g.fillStyle = C.ink; g.beginPath(); g.moveTo(ax - u, ay); g.lineTo(ax + ah + u, ay - ah - 2 * u); g.lineTo(ax + ah + u, ay + ah + 2 * u); g.fill();
  g.fillStyle = hot ? C.haz : C.bone; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax + ah, ay - ah); g.lineTo(ax + ah, ay + ah); g.fill();
  text(g, 'BACK', ax + ah + 8 * u, Math.round(h / 2 - b / 2 - 6 * u), b, hot ? C.haz : C.bone);
  text(g, d?.pad ? 'B' : 'ESC', ax + ah + 8 * u, Math.round(h / 2 + b / 2 - 4 * u), s, C.boneD);
}
function drawHead(g, w, h, p, d) {
  const { u, s, b, h: H } = sizes(); steel(g, w, h); hazard(g, 0, h - 6 * u, w, 6 * u, 6 * u);
  const ty = Math.round((h - 6 * u - H) / 2); let x = 14 * u + text(g, 'GENOME', 14 * u, ty, H, C.bone) + 18 * u;
  (d?.crumbs || []).forEach((c, i, L) => {
    const by = ty + 0.75 * (H - b); if (i) x += text(g, ' / ', x, by, b, C.crim);
    const key = 'head:go' + c.go, last = i === L.length - 1, hot = c.go && hotCol(p, key), w2 = text(g, c.t, x, by, b, hot ? C.haz : last ? C.bone : C.boneD);
    if (c.go && !last) { p.region(x - 4 * u, 0, w2 + 8 * u, h, 'go', c.go); if (hot) { g.fillStyle = C.haz; g.fillRect(x, by + b + 2 * u, w2, u); } }
    x += w2;
  });
  void s;
}
const MAT_COL = { glucose: '#efe4c4', protein: '#ff6f8e', lipid: '#ffae2e', enzyme: '#9ee048' };
function drawRes(g, w, h, p, d) {
  const { u, s, b } = sizes(), L = d || [], cw = (w - 20 * u) / 4; steel(g, w, h);
  L.forEach((r, i) => {
    const x0 = Math.round(10 * u + i * cw), canH = h - 10 * u, cr = 6 * u;
    well(g, x0 + 2 * u, 4 * u, 2 * cr + 8 * u, h - 8 * u, u, 'rgba(8,4,5,0.6)');
    const can = p.part(`can:${r.k}:${canH}`, () => canister(cr, canH - 2 * u, MAT_COL[r.k] || '#ccc')); p.at(can, x0 + 6 * u + cr, h / 2, cr + 2 * u);
    const U = can.userData; U.to = Math.min(1, Math.log10(1 + r.v) / (r.k === 'glucose' ? 3.6 : 2.2)); if (U.lv < 0) U.lv = U.to;
    const tx = x0 + 2 * cr + 14 * u, ty = Math.round((h - s - b - 2 * u) / 2);
    if (r.icon) { g.imageSmoothingEnabled = false; g.drawImage(r.icon, tx, ty, s, s); }
    text(g, r.label, tx, ty + s + 2 * u, b, C.bone);
  });
}
function tickRes(p, dt) {
  for (const [k, q] of p.parts) {
    if (!k.startsWith('can:')) continue; const c = q.obj, U = c.userData; U.lv += (U.to - U.lv) * Math.min(1, dt * 4);
    const hh = Math.max(0.02, U.lv) * U.inner; U.liq.scale.y = hh; U.liq.position.y = -U.inner / 2 + hh / 2;
    U.flash = Math.max(0, U.flash - dt * 1.6); const m = U.liq.material; m.emissiveIntensity = 0.35 + U.flash * 1.4; m.emissive.copy(U.col);
    if (U.flash > 0 && U.kind) m.emissive.lerp(new THREE.Color(U.kind === 'up' ? C.own : C.crim), U.flash);
    U.shake = Math.max(0, U.shake - dt); c.rotation.z = U.shake > 0 ? Math.sin(U.shake * 60) * 0.12 * U.shake : 0;
  }
}
// L2 section plate
function secRows(d, w) { const { u, s, b, h } = sizes(), desc = wrap(d.desc, w - 28 * u, b); return { desc, h: 12 * u + s + 6 * u + h + 8 * u + desc.length * (b + 4 * u) + 10 * u + 18 * u + 10 * u + b + 8 * u + s + 14 * u }; }
function secHeight(d, w) { return secRows(d, w).h + 6 * tier(); }
function drawSec(g, w, h, p, d) {
  if (!d) return; const { u, s, b, h: H } = sizes(), R = secRows(d, w + 2 * p.b); steel(g, w, h); hazard(g, 0, 0, w, 5 * u, 6 * u);
  let y = 12 * u; text(g, d.kick, 14 * u, y, s, C.haz); y += s + 6 * u; text(g, d.title, 14 * u, y, H, C.bone); y += H + 8 * u;
  for (const l of R.desc) { text(g, l, 14 * u, y, b, C.boneD); y += b + 4 * u; }
  y += 10 * u; const r = 7 * u, step = Math.min(20 * u, Math.floor((w - 28 * u) / Math.max(1, d.pips.length)));
  well(g, 10 * u, y - 4 * u, Math.min(w - 20 * u, d.pips.length * step + 8 * u), 2 * r + 8 * u, u);
  d.pips.forEach((st, i) => { const L = p.part('pip' + i, () => lamp(r, C.lock)); L.userData.dome.material = lampMat(C[st] || C.lock); L.userData.st = st; L.userData.id = d.ids?.[i]; p.at(L, 14 * u + r + i * step, y + r, 2 * u); });
  y += 2 * r + 10 * u; text(g, d.line, 14 * u, y, b, d.sealed ? C.crim : C.bone); y += b + 8 * u;
  let x = 14 * u; for (const [st, word] of [['own', 'INSTALLED'], ['ready', 'READY'], ['lock', 'LOCKED']]) { g.fillStyle = C.ink; g.fillRect(x - u, y + 2 * u, 10 * u, 10 * u); g.fillStyle = C[st]; g.fillRect(x, y + 3 * u, 8 * u, 8 * u); x += 12 * u + text(g, word, x + 12 * u, y, s, C.boneD) + 8 * u; }
}
function tickLamps(p) { const hv = p.deck.data.hoverId; for (const [k, q] of p.parts) if (k.startsWith('pip')) { const L = q.obj, on = hv && L.userData.id === hv; L.scale.setScalar(on ? 1.35 : 1); } }
// nucleus splice rack
function rackHeight(d, w) { const { u, s, b } = sizes(); return 12 * u + s + 10 * u + 2 * (s + 4 * u + 2 * s + 16 * u + 8 * u) + 6 * u + wrap(d.note, w - 28 * u, s).length * (s + 4 * u) + 14 * u + 6 * u; }
function drawRack(g, w, h, p, d) {
  if (!d) return; const { u, s, b } = sizes(); steel(g, w, h); hazard(g, 0, 0, w, 5 * u, 6 * u);
  let y = 12 * u; text(g, 'SPLICE RACK', 14 * u, y, s, C.haz); y += s + 10 * u;
  const sw = Math.floor((w - 28 * u - 8 * u) / 3), sh = 2 * s + 16 * u;
  for (const row of d.rows) {
    text(g, row.label, 14 * u, y, s, C.boneD); y += s + 4 * u;
    row.socks.forEach((k, i) => {
      const x = 14 * u + i * (sw + 4 * u), key = 'rack:sock' + row.kind + ':' + i, hot = hotCol(p, key);
      well(g, x, y, sw, sh, u, k.lock ? 'rgba(20,8,10,0.8)' : hot ? 'rgba(70,40,10,0.85)' : 'rgba(6,3,4,0.72)');
      g.fillStyle = k.name ? C.own : k.lock ? '#4a3a3a' : C.haz; g.fillRect(x, y, 3 * u, sh);
      const kw = text(g, k.key, x + 7 * u, y + 5 * u, s, C.haz);
      if (k.icon) { g.imageSmoothingEnabled = false; g.drawImage(k.icon, x + sw - s - 5 * u, y + 5 * u, s, s); }
      const nm = wrap(k.name || (k.lock ? 'LOCKED' : 'EMPTY'), sw - 18 * u - kw - (k.icon ? s : 0), s)[0] || ''; text(g, nm, x + 12 * u + kw, y + 5 * u, s, k.name ? C.bone : k.lock ? C.crim : C.boneD);
      text(g, k.sub, x + 7 * u, y + sh - s - 6 * u, s, k.name ? C.own : C.boneD);
      if (!k.lock) p.region(x, y, sw, sh, 'sock', row.kind + ':' + i);
    });
    y += sh + 8 * u;
  }
  y += 6 * u; for (const l of wrap(d.note, w - 28 * u, s)) { text(g, l, 14 * u, y, s, C.boneD); y += s + 4 * u; }
}
// L3 porthole: a steel frame with a bolted brass bezel around a window onto the live demo
function drawPort(g, w, h, p, d) {
  const { u, s } = sizes(); steel(g, w, h); const top = s + 14 * u; p.win = { x: 10 * u, y: top, w: w - 20 * u, h: h - top - 10 * u };
  if (p.winKey !== `${p.win.w}x${p.win.h}`) { p.winKey = `${p.win.w}x${p.win.h}`; p.build(); return p.redraw(); } // the slab gets its hole
  g.clearRect(p.win.x, p.win.y, p.win.w, p.win.h);
  g.fillStyle = C.crim; g.fillRect(12 * u, 7 * u + 3 * u, 7 * u, 7 * u); text(g, d || 'LIVE', 24 * u, 7 * u, s, C.bone);
  const scr = p.part('screen', () => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })); m.renderOrder = -1; return m; });
  scr.scale.set(p.win.w, p.win.h, 1); p.at(scr, p.win.x + p.win.w / 2, p.win.y + p.win.h / 2, -1); if (p.deck.demoTex && scr.material.map !== p.deck.demoTex) { scr.material.map = p.deck.demoTex; scr.material.needsUpdate = true; }
  const bz = p.part('bezel:' + p.winKey, () => { const W2 = p.win.w + 12 * u, H2 = p.win.h + 12 * u, m = new THREE.Mesh(slab(W2, H2, 10 * u, 3 * u, { x: 0, y: 0, w: p.win.w - 6 * u, h: p.win.h - 6 * u }), M().brass); return m; });
  p.at(bz, p.win.x + p.win.w / 2, p.win.y + p.win.h / 2, 10 * u);
  [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([a, c], i) => { const r = p.part('bolt' + i, () => { const m = new THREE.Mesh(DOME(), M().rivet); m.scale.set(4 * u, 4 * u, 3 * u); return m; }); p.at(r, p.win.x + a * p.win.w, p.win.y + c * p.win.h, 10 * u); });
}
// L3 data plate
function inspRows(d, w) {
  const { u, s, b, h } = sizes(), iw = w - 28 * u - 6 * tier(), desc = wrap(d.desc, iw, b), warn = d.warn ? wrap(d.warn, iw, b) : [], title = wrap(d.title, iw, h);
  let y = 12 * u + s + 8 * u + title.length * (h + 4 * u) + 6 * u + (b + 12 * u) + 10 * u + desc.length * (b + 4 * u) + warn.length * (b + 4 * u);
  if (d.fx) y += 10 * u + 48 * u; if (d.reqs.length) y += 12 * u + s + 6 * u + d.reqs.length * (b + 6 * u);
  return { desc, warn, title, h: y + 14 * u };
}
function inspHeight(d, w) { return inspRows(d, w).h + 6 * tier(); }
function drawInsp(g, w, h, p, d) {
  if (!d) return; const { u, s, b, h: H } = sizes(), R = inspRows(d, w + 2 * p.b); steel(g, w, h); hazard(g, 0, 0, w, 5 * u, 6 * u);
  let y = 12 * u; text(g, d.kick, 14 * u, y, s, C.haz); y += s + 8 * u;
  for (const l of R.title) { text(g, l, 14 * u, y, H, C.bone); y += H + 4 * u; } y += 6 * u;
  // state: a real lamp + the word, on a coloured strip
  const col = C[d.st] || C.lock, sw = measure(d.word, b) + 44 * u; well(g, 10 * u, y, sw, b + 12 * u, u); g.fillStyle = col; g.fillRect(10 * u, y, 3 * u, b + 12 * u);
  const L = p.part('lamp', () => lamp(7 * u, col)); L.userData.dome.material = lampMat(col); p.at(L, 26 * u, y + (b + 12 * u) / 2, 2 * u);
  text(g, d.word, 40 * u, y + 6 * u, b, col);
  if (d.cost.length) { let x = 10 * u + sw + 16 * u; for (const c of d.cost) { if (c.icon) { g.imageSmoothingEnabled = false; g.drawImage(c.icon, x, y + 6 * u, b, b); } x += b + 4 * u; x += text(g, c.n, x, y + 6 * u, b, c.short ? C.poor : C.bone) + 14 * u; } }
  y += b + 12 * u + 10 * u;
  for (const l of R.desc) { text(g, l, 14 * u, y, b, C.bone); y += b + 4 * u; }
  for (const l of R.warn) { text(g, l, 14 * u, y, b, C.crim); y += b + 4 * u; }
  if (d.fx) { // brass gauge: the ghost needle rests on now, the live one sweeps to installed
    y += 10 * u; const r = 20 * u, cx = 14 * u + r + 4 * u, cy = y + 24 * u; well(g, 10 * u, y, w - 20 * u, 48 * u, u);
    g.fillStyle = '#e9dcbf'; g.beginPath(); g.arc(cx, cy, r - 2 * u, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#3a2a1a'; g.lineWidth = u;
    for (let i = 0; i <= 10; i++) { const a = -Math.PI * 0.75 + (i / 10) * Math.PI * 1.5 - Math.PI / 2, r0 = r - (i % 5 ? 7 : 11) * u; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * (r - 4 * u), cy + Math.sin(a) * (r - 4 * u)); g.stroke(); }
    g.strokeStyle = '#5f9a2a'; g.lineWidth = 3 * u; g.beginPath(); g.arc(cx, cy, r - 6 * u, -Math.PI / 2 - SW, -Math.PI / 2 + SW); g.stroke();
    const G = p.part('gauge:' + r, () => gauge(r)); p.at(G, cx, cy, 2 * u); const tx = cx + r + 14 * u;
    const ty = Math.round(y + (48 * u - s - b - 4 * u) / 2); text(g, d.fx.label, tx, ty, s, C.boneD);
    let x = tx; x += text(g, d.fx.a, x, ty + s + 4 * u, b, C.boneD); x += text(g, '  >  ', x, ty + s + 4 * u, b, C.haz); text(g, d.fx.b, x, ty + s + 4 * u, b, C.own);
    y += 48 * u;
  }
  if (d.reqs.length) { y += 12 * u; text(g, 'REQUIRES', 14 * u, y, s, C.haz); y += s + 6 * u; for (const q of d.reqs) { const c = q.ok ? C.own : C.crim; g.fillStyle = C.ink; g.fillRect(14 * u - u, y + 2 * u, 10 * u, 10 * u); g.fillStyle = c; g.fillRect(14 * u, y + 3 * u, 8 * u, 8 * u); text(g, q.t, 30 * u, y, b, q.ok ? C.bone : C.poor); y += b + 6 * u; } }
}
function tickInsp(p) {
  const G = [...p.parts].find(([k]) => k.startsWith('gauge'))?.[1].obj; if (!G) return; const t = p.deck.t % 3, A = -SW, B = SW;
  const k = t < 0.7 ? 0 : t < 1.5 ? backOut((t - 0.7) / 0.8) : t < 2.6 ? 1 : 1 - smooth((t - 2.6) / 0.4);
  G.userData.pg.rotation.z = -A; G.userData.pn.rotation.z = -(A + (B - A) * k);
}
// L3 install plunger: a detonator box; the T-handle stands up when the part is ready, slams down to install
function drawPlunger(g, w, h, p, d) {
  if (!d) return; const { u, s, b } = sizes(), go = d.mode === 'go', hot = go && !!p.hot;
  steel(g, w, h, '#2a2e33', '#121417'); hazard(g, 0, h - 8 * u, w, 8 * u, 6 * u);
  const col = go ? C.own : d.mode === 'own' ? C.own : d.mode === 'poor' ? C.poor : C.lock, cx = Math.round(w / 2 + 9 * u);
  well(g, 6 * u, 6 * u, w - 12 * u, b + 10 * u, u); text(g, d.label, cx, 11 * u, b, hot ? C.haz : col, { align: 'center' });
  if (d.key) text(g, d.key, cx, 11 * u + b + 10 * u, s, C.boneD, { align: 'center' });
  const L = p.part('lamp', () => lamp(6 * u, col)); L.userData.dome.material = lampMat(go ? C.ready : col); p.at(L, 16 * u, 11 * u + b / 2, 2 * u);
  const hd = p.part('handle', () => plungerHandle(tier())); p.handle = hd; hd.userData.up = go; if (!go) p.slammed = false; // stays down after a slam until the part reads installed
  for (const gp of hd.userData.grips) gp.material = go ? (hot ? lampMat(C.haz) : M().grip) : M().dark;
}
function tickPlunger(p, dt) {
  const hd = p.handle; if (!hd) return; const u = tier(), up = hd.userData.up; p.slamT = Math.max(0, (p.slamT || 0) - dt);
  const target = up && !p.slammed && !p.held ? 1 : 0; p.lift = (p.lift ?? target) + (target - (p.lift ?? target)) * Math.min(1, dt * (target ? 7 : 26));
  hd.position.set(0, p.fh / 2 + p.b + 8 * u + p.lift * 34 * u, -p.d / 2);
}
// the key rail and its keycaps
function drawRail(g, w, h, p) { const { u, b } = sizes(); steel(g, w, h, '#25292e', '#111316'); for (const [x, t] of p.labs || []) text(g, t, x, Math.round(h / 2 - b / 2), b, C.boneD); void u; }
function drawCap(g, w, h, p, d) {
  if (!d) return; const { u, b } = sizes(), hot = !!p.hot; steel(g, w, h, hot ? '#5a4a2a' : '#3b4046', hot ? '#2e2614' : '#1e2125');
  g.fillStyle = 'rgba(255,240,220,0.16)'; g.fillRect(0, 0, w, u); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, h - 2 * u, w, 2 * u);
  text(g, d.cap, w / 2, Math.round(h / 2 - b / 2 - u), b, hot ? C.haz : d.hot ? C.own : C.bone, { align: 'center' });
}
