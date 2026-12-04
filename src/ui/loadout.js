// LOADOUT — the GENE EXPRESSION RIG. Press L (or click yourself out of combat, Tab, or LOADOUT / GENOME in the pause menu):
// time stops, the camera dollies onto PHAGOO, the feed switches to the lab and a wall rig bolts itself together around the cell
// (src/ui/genome.js): the skill tree in 3D, one bay of gene cartridges per body part, wired to the cell. Click an open gene to
// express it. A CRT readout on the right reports whatever you point at; LCD counters show what you can spend. Secondary tabs:
// ARSENAL (weapon rack, slot cards, bench preview) and KIT (helmet, camo, vest, gloves, war paint, membrane tint with live preview).
// DOM uses theme.css tokens + pix.js plates/frames only. Owner: SKILLTREE agent.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import * as IC from './icons3d.js';
import { skin, fontsReady } from './pix.js';
import { S, bus, slots, stats, buyNode, canAfford, equip } from '../game/state.js';
import { PARTS, MUTATIONS } from '../game/data.js';
import { WEAPONS, WEAPON_ORDER, weaponBars, GEAR, gearOpt, ammoOf, loadoutIds, setLoadout, buyWeapon, setLook, owned as ownsGun } from '../game/arsenal.js';
import { buildGun } from '../gfx/guns.js';
import { clamp, damp, lerp, TAU } from '../core/math.js';
import audio from '../audio/audio.js';
import { GeneRig, BAYS, BAY, RIG_BOX, SOCK_KEYS, hatchShut, Z_BOARD } from './genome.js';
import './loadout.css';

// ================================================================ data
const TABS = ['tree', 'arsenal', 'kit'];
const TAB_NAME = { tree: 'GENES', arsenal: 'ARSENAL', kit: 'KIT' };
const PART_NAME = { membrane: 'MEMBRANE', arms: 'PSEUDOPODS', flagella: 'FLAGELLA', stomach: 'VACUOLE', nucleus: 'NUCLEUS', shield: 'SHIELD', granules: 'GRANULES', lysosome: 'LYSOSOME', mito: 'MITOCHONDRIA' };
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
const MAT_SHORT = { glucose: 'GLU', protein: 'PRO', lipid: 'LIP', enzyme: 'ENZ' };
const NODE_ICON = { mem1: 'part_membrane', mem2: 'thick_membrane', mem3: 'lipid', mem4: 'regen', arm1: 'punch', arm2: 'stretch_punch', arm3: 'chain_combo', arm4: 'part_arms', sh1: 'shield', sh2: 'part_shield', sh3: 'shield', st1: 'enzyme', st2: 'engulf', st3: 'part_stomach', nu1: 'part_nucleus', nu2: 'part_nucleus', nu3: 'part_nucleus', nu4: 'part_nucleus', nu5: 'part_nucleus', fl1: 'part_flagella', fl2: 'spin_push', fl3: 'swim_boost' };
// gene effect → [label, stats()/slots() key, format]
const FX = {
  hp: ['MAX HULL', 'maxHp', 'int'], armor: ['ARMOR', 'armor', 'pct'], regen: ['REGEN', 'regen', 'rps'], dmg: ['DAMAGE', 'dmg', 'pct'], reach: ['REACH', 'reach', 'pct'],
  fist: ['FIST SIZE', 'fist', 'pct'], charge: ['CHARGE', 'charge', 'pct'], shield: ['SHIELD CAP', 'shieldMax', 'int'], shieldRegen: ['SHIELD REGEN', 'shieldRegen', 'ps'],
  parry: ['PARRY', 'parry', 'bool'], digest: ['DIGEST', 'digest', 'pct'], eatHeal: ['EAT HEAL', 'eatHeal', 'pct'], stomach: ['STOMACH', 'stomach', 'pct'], exp: ['EXP GAIN', 'exp', 'pct'],
  speed: ['SPEED', 'speed', 'pct'], spin: ['SPIN', 'spin', 'pct'], dash: ['DASH', 'dash', 'pct'], engulf: ['ENGULF', 'engulf', 'pct'], venom: ['VENOM', 'venom', 'num'],
  shards: ['SHARDS', 'shards', 'num'], spinPoison: ['SPIN POISON', 'spinPoison', 'num'], bonusMat: ['BONUS MATS', 'bonusMat', 'num'], weakT: ['WEAKEN', 'weakT', 'sec'],
  acidRes: ['ACID RES', 'acidRes', 'pct'], digestGlu: ['DIGEST GLU', 'digestGlu', 'pct'], lowRegen: ['LOW-HP REGEN', 'lowRegen', 'rps'], cdr: ['COOLDOWN', 'cdr', 'neg'],
  sprint: ['SPRINT', 'sprint', 'pct'], secondWind: ['SECOND WIND', 'secondWind', 'bool'], aslot: ['ACTIVE SOCKETS', 'active', 'int'], pslot: ['PASSIVE SOCKETS', 'passive', 'int'],
};
const GEAR_NAME = { helmet: 'HEADGEAR', camo: 'CAMO', vest: 'CARRIER', gloves: 'GLOVES', paint: 'WAR PAINT', tint: 'MEMBRANE TINT' };
const GEAR_KEYS = ['helmet', 'camo', 'vest', 'gloves', 'paint', 'tint'];
const GEAR_SPR_W = { helmet: [16, 12], camo: [16, 12], vest: [14, 11], gloves: [14, 10], paint: [14, 12], tint: [14, 14] }; // swatch sprite sizes (art px)
const FIRE = { auto: 'FULL-AUTO', semi: 'SEMI-AUTO', pump: 'PUMP' };
const STAT_FMT = { DAMAGE: (w) => (w.pellets > 1 ? `${w.pellets}X${w.dmg}` : `${w.dmg}`), 'FIRE RATE': (w) => `${w.rpm}`, MAGAZINE: (w) => `${w.mag}`, RELOAD: (w) => `${w.reload}S`, RANGE: (w) => `${w.range}M`, DPS: (w) => `${Math.round((w.dmg * w.pellets * w.rpm) / 60)}` };
const IN_T = 1.35, OUT_T = 1.4, SWAP_IN = 0.3, SWAP_OUT = 0.5;

// ================================================================ tiny utils
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const have = (k) => Math.floor(k === 'glucose' ? S.glucose || 0 : S.mats?.[k] || 0);
const nice = (n) => { n = Math.floor(n || 0); return n >= 100000 ? Math.round(n / 1000) + 'K' : String(n); };
const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0').slice(-6);
const lvOf = (id) => S.mutations?.[id]?.lv || 0;
const code = (id) => String(id).replace(/(\d+)$/, '-$1').toUpperCase();
// rig log: what the machine actually did this session, newest last (feedback for buys, refusals, socket moves)
const LOG = []; let logN = 0;
const logLine = (t, k = '') => { LOG.push({ n: ++logN, t, k }); if (LOG.length > 5) LOG.shift(); };
const tkey = (x) => (x ? `${x.kind}:${x.id || x.pk || ''}:${x.sk || ''}:${x.i ?? ''}` : '');
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };
const artPx = () => (innerHeight >= 1400 ? 4 : innerHeight >= 900 ? 3 : 2); // theme.css --px tiers
function smoothDamp(c, t, vel, k, T, dt) { // critically damped (Unity SmoothDamp)
  const w = 2 / Math.max(1e-4, T), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = c - t, tmp = ((vel[k] || 0) + w * ch) * dt;
  vel[k] = ((vel[k] || 0) - w * tmp) * e; let o = t + (ch + tmp) * e; if (t - c > 0 === o > t) { o = t; vel[k] = (o - t) / Math.max(dt, 1e-5); } return o;
}
const fmt = (k, v) => k === 'int' ? String(Math.round(v)) : k === 'pct' ? `${Math.round(v * 100)}%` : k === 'rps' ? `${(v * 100).toFixed(1)}%/S` : k === 'ps' ? `${Math.round(v)}/S`
  : k === 'bool' ? (v ? 'ONLINE' : 'OFFLINE') : k === 'sec' ? `${(+v).toFixed(1)}S` : k === 'neg' ? `-${Math.round(v * 100)}%` : String(Math.round(v * 10) / 10);

// ================================================================ pixel art (icons3d sprites at native 20 px; gear swatches)
const _url = new Map();
function iconURL(name, frame = 0) {
  if (!name) return null; const k = name + '|' + frame; if (_url.has(k)) return _url.get(k);
  let u = null;
  try { const c = IC.getIconSprite?.(name, frame); if (c?.width) { const d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 100) n++; if (n > 12) u = c.toDataURL(); } } catch {}
  _url.set(k, u); return u;
}
const icon = (name, cls = '') => { const u = iconURL(name); return u ? `<img class="lo-ic ${cls}" src="${u}" alt="">` : `<i class="lo-ic lo-icx ${cls}"></i>`; };
const nodeIcon = (pk, n) => [n.icon, NODE_ICON[n.id], PARTS[pk]?.icon].find((c) => iconURL(c)) || PARTS[pk]?.icon;
function spriteURL(key, rows, pal) {
  if (_url.has(key)) return _url.get(key);
  const W = Math.max(...rows.map((r) => r.length)), c = cv(W, rows.length), g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { const col = pal[ch]; if (!col || ch === '.') return; g.fillStyle = col; g.fillRect(x, y, 1, 1); }));
  const u = c.toDataURL(); _url.set(key, u); return u;
}
function canvasURL(key, w, h, draw) { if (_url.has(key)) return _url.get(key); const c = cv(w, h), g = c.getContext('2d'); draw(g, w, h); const u = c.toDataURL(); _url.set(key, u); return u; }
const K = '#0c0d0e';
const mixc = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
const camoPal = (id) => { const c = gearOpt('camo', id).colors.map(hex); return { k: K, a: c[0], b: c[1], c: c[2] || mixc(c[0], '#ffffff', 0.3), d: c[3] || c[1] }; };
const HELMET_SPR = {
  helmet: ['................', '......kkkk......', '....kkaacakk....', '...kaacaaabaak..', '..kaaaaabaaaaak.', '..kabaaaaaacaak.', '.kaaaacaaaaaaak.', 'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbbk', '.kkkkkkkkkkkkkk.', '....ks....sk....', '.....kk..kk.....'],
  goggles: ['................', '......kkkk......', '....kkaacakk....', '...kaacaaabaak..', '..kkkkkkkkkkkkk.', '.kggwgkmmkggwgk.', '.kgggggkkgggggk.', 'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbbk', '.kkkkkkkkkkkkkk.', '....ks....sk....', '.....kk..kk.....'],
  beret: ['................', '................', '.........kkkk...', '.....kkkkrrrrk..', '...kkrrrrrrrrrk.', '..krrrrrrrrrrrrk', '.krrrrrrrryyrrk.', '.krrrrrrrryyrk..', '..kmmmmmmmmmmk..', '..kkkkkkkkkkkk..', '................', '................'],
  cap: ['................', '................', '....kkkkkkkk....', '...kaacaaabak...', '...kabaaacaak...', '...kaaaaaaaaak..', '...kbbbbbbbbbk..', '...kkkkkkkkkkkkk', '..........kbbbbk', '...........kkkk.', '................', '................'],
  bandana: ['................', '................', '................', '.....kkkkkk.....', '...kkaacaaakk...', '..kaabaaaacaak..', '..kcccccccccck..', 'kkkkkkkkkkkkkkk.', 'kaak............', '.kaak...........', '..kk............', '................'],
  none: ['................', '................', '.....k.k.k.k....', '...k.........k..', '................', '..k............k', '................', '..k............k', '................', '................', '................', '..k.k.k.k.k.k.k.'],
};
const VEST_SPR = {
  vest: ['..kkk....kkk..', '..kak....kak..', '.kkaakkkkaakk.', '.kaaacaabaaak.', '.kaabaaaaacak.', '.kkkkkkkkkkkk.', '.kbbkbbkbbkbk.', '.kbbkbbkbbkbk.', '.kkkkkkkkkkkk.', '.kaacaaaabaak.', '.kkkkkkkkkkkk.'],
  bandolier: ['..........kk..', '.........kssk.', '........ksyk..', '.......ksyk...', '......ksyk....', '.....ksyk.....', '....ksyk......', '...ksyk.......', '..ksyk........', '.ksk..........', '.kk...........'],
  harness: ['..kk......kk..', '..ksk....ksk..', '..ksk....ksk..', '..ksk....ksk..', '..kskkkkkksk..', '..ksmssssmsk..', '..kskkkkkksk..', '..ksk....ksk..', '..ksk....ksk..', '..kkk....kkk..', '..............'],
  none: ['..k.k....k.k..', '..............', '.k..........k.', '..............', '.k..........k.', '..............', '.k..........k.', '..............', '.k..........k.', '..............', '.k.k.k.k.k.k..'],
};
const GLOVE_SPR = ['..kkkkkkkkk...', '.kllllcccccdk.', '.klcccccccccdk', '.kccccccccccdk', 'kkkkkkcccccddk', 'kllllkcccccddk', 'klcccccccccddk', 'kccccccccccddk', '.kddddddddddk.', '..kkkkkkkkkk..'];
const FACE_SPR = ['....kkkkkk....', '..kkwwwwwwkk..', '.kwwwwwwwwwwk.', '.kwwwwwwwwwwk.', 'kwwwkkwwkkwwwk', 'kwwwkkwwkkwwwk', 'kwwwwwwwwwwwwk', 'kwwwwwwwwwwwsk', '.kwwwkkkkwwsk.', '.kswwwwwwwssk.', '..kksssssskk..', '....kkkkkk....'];
const PAINT_OVL = { none: [], stripes: [[3, 6], [4, 6], [5, 6], [8, 6], [9, 6], [10, 6], [3, 7], [4, 7], [9, 7], [10, 7]], tiger: [[1, 3], [2, 4], [1, 6], [2, 7], [12, 3], [11, 4], [12, 6], [11, 7], [6, 2], [7, 2], [7, 3]], skull: [[4, 8], [6, 8], [8, 8], [5, 9], [7, 9], [9, 9], [3, 2], [10, 2], [2, 3], [11, 3]] };
function gearURL(key, id) {
  const camo = S.look?.camo || 'olive';
  if (key === 'helmet') return spriteURL(`h:${id}:${camo}`, HELMET_SPR[id] || HELMET_SPR.helmet, { ...camoPal(id === 'beret' ? 'olive' : camo), g: '#a9c8c2', w: '#e2f0ec', m: '#8d9396', s: '#4a3418', r: id === 'none' ? '#7c776b' : '#8e2a22', y: '#e3a823' });
  if (key === 'vest') return spriteURL(`v:${id}:${camo}`, VEST_SPR[id] || VEST_SPR.vest, { ...camoPal(camo), s: '#6a4a22', y: '#e3a823', m: '#b9b2a0', r: '#c42b25' });
  if (key === 'gloves') { const c = hex(gearOpt('gloves', id).color); return spriteURL(`g:${id}`, GLOVE_SPR, { k: K, c, l: mixc(c, '#ffffff', 0.35), d: mixc(c, '#000000', 0.35) }); }
  if (key === 'paint') { const rows = FACE_SPR.map((r) => [...r]); for (const [x, y] of PAINT_OVL[id] || []) rows[y][x] = id === 'skull' && y >= 8 ? 'k' : 'p'; if (id === 'skull') for (const x of [5, 7, 9]) rows[8][x] = 'w'; return spriteURL(`p:${id}`, rows.map((r) => r.join('')), { k: K, w: '#e6e1d3', s: '#b4ae9e', p: '#1d1c18' }); }
  if (key === 'tint') return canvasURL(`t:${id}`, 14, 14, (g) => { const c = hex(gearOpt('tint', id).color); for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) { const dx = x - 6.5, dy = y - 6.5, r = Math.max(Math.abs(dx), Math.abs(dy)) * 0.7 + Math.min(Math.abs(dx), Math.abs(dy)) * 0.45; if (r > 6.3) continue; g.fillStyle = r > 5.5 ? K : dx + dy < -3 && r < 4.2 && r > 2.6 ? '#ffffff' : dx + dy > 4 ? mixc(c, '#646a6f', 0.45) : c; g.fillRect(x, y, 1, 1); } });
  if (key === 'camo') return canvasURL(`c:${id}`, 16, 12, (g) => { const cs = gearOpt('camo', id).colors.map(hex); let s = [...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
    const blobs = Array.from({ length: 7 }, () => ({ x: rnd() * 16, y: rnd() * 12, r: 1.6 + rnd() * 2.6, c: cs[1 + Math.floor(rnd() * (cs.length - 1))] }));
    for (let y = 0; y < 12; y++) for (let x = 0; x < 16; x++) { let col = cs[0]; if (id === 'tiger') { if (((x + y * 0.6 + Math.sin(y * 1.3) * 1.2) | 0) % 5 < 2) col = cs[1]; else if ((x + y) % 7 === 0) col = cs[2]; } else for (const b of blobs) if (Math.abs(x - b.x) * 0.8 + Math.abs(y - b.y) * 0.8 < b.r) col = b.c; g.fillStyle = col; g.fillRect(x, y, 1, 1); } });
  return '';
}

// ================================================================ gun bench: offscreen renderer (bench preview + rack thumbnails), neutral lab light
function visBox(root) {
  const b = new THREE.Box3(), t = new THREE.Box3(); root.updateMatrixWorld(true);
  root.traverse((o) => { if (!o.isMesh || !o.geometry) return; for (let p = o; p && p !== root.parent; p = p.parent) if (!p.visible) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b.union(t.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)); });
  return b;
}
class GunBench {
  constructor() { this.dead = false; this.r = null; this.id = null; this.sig = ''; this.thumbs = new Map(); this.yaw = -0.32; this.vyaw = 0; this.pitch = 0.16; this.drag = null; }
  init() {
    if (this.r || this.dead) return !this.dead;
    try {
      const gl = (this.gl = cv(64, 32)), r = (this.r = new THREE.WebGLRenderer({ canvas: gl, alpha: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' }));
      r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.25; r.setClearColor(0x000000, 0);
      const sc = (this.scene = new THREE.Scene()), pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = 0.55; pm.dispose();
      sc.add(new THREE.HemisphereLight(0xe8e4da, 0x2a2c30, 1.1)); const k = new THREE.DirectionalLight(0xfff4e6, 3); k.position.set(-3, 5, 6); sc.add(k);
      const rim = new THREE.DirectionalLight(0xb8c8d0, 2.2); rim.position.set(5, 2, -4); sc.add(rim);
      this.cam = new THREE.PerspectiveCamera(20, 2, 0.05, 60); this.pivot = new THREE.Group(); sc.add(this.pivot);
    } catch (e) { console.warn('[loadout] gun bench unavailable', e); this.dead = true; this.r = null; }
    return !this.dead;
  }
  lookSig() { return `${S.look?.camo}|${S.look?.gloves}`; }
  load(id) {
    if (!this.init()) return false; const sig = this.lookSig(); if (this.id === id && this.sig === sig && this.gun) return true;
    if (this.gun) { this.pivot.remove(this.gun); this.gun.traverse((o) => { if (o.isMesh) o.geometry?.dispose?.(); }); }
    let g; try { g = buildGun(id, S.look); } catch (e) { console.warn('[loadout] buildGun', id, e); g = new THREE.Group(); }
    const hold = new THREE.Group(); hold.add(g); g.updateMatrixWorld(true);
    const box = visBox(g); if (box.isEmpty()) box.set(V3(-0.5, -0.2, -0.1), V3(0.5, 0.2, 0.1));
    const c = box.getCenter(V3()), sz = box.getSize(V3()), s = 2 / Math.max(sz.x, sz.y * 2.1, sz.z * 2.1, 0.2);
    g.position.sub(c); hold.scale.setScalar(s); this.pivot.add(hold); this.gun = hold; this.inner = g; this.id = id; this.sig = sig; return true;
  }
  render(out, W, H, yaw, pitch) {
    if (!this.gun || this.dead) return false; const r = this.r;
    if (this.gl.width !== W || this.gl.height !== H) r.setSize(W, H, false);
    this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); const d = 1.2 / (Math.tan((this.cam.fov * Math.PI) / 360) * Math.min(this.cam.aspect, 2.4)) + 0.4;
    this.cam.position.set(0, d * 0.16, d); this.cam.lookAt(0, -0.02, 0); this.pivot.rotation.set(pitch, yaw, 0);
    r.render(this.scene, this.cam); this.pixel(out, W, H); return true;
  }
  pixel(out, W, H) { // binary alpha, lit top edge, 1 px dark outline: same treatment as the sprite icons
    if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
    const g = out.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, W, H); g.drawImage(this.gl, 0, 0); const id = g.getImageData(0, 0, W, H), d = id.data, on = new Uint8Array(W * H);
    for (let k = 0; k < W * H; k++) on[k] = d[k * 4 + 3] > 100 ? 1 : 0;
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[y * W + x];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, i = k * 4;
      if (on[k]) { d[i + 3] = 255; if (!at(x, y - 1)) { d[i] = Math.min(255, d[i] * 0.6 + 100); d[i + 1] = Math.min(255, d[i + 1] * 0.6 + 100); d[i + 2] = Math.min(255, d[i + 2] * 0.6 + 96); } continue; }
      if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) { d[i] = 12; d[i + 1] = 13; d[i + 2] = 14; d[i + 3] = 255; } else d[i + 3] = 0;
    }
    g.putImageData(id, 0, 0);
  }
  thumb(id, w = 60, h = 26) {
    const key = id + '|' + this.lookSig() + '|' + w; if (this.thumbs.has(key)) return this.thumbs.get(key);
    const prev = this.id; if (!this.load(id)) return null; const c = cv(w, h); this.render(c, w, h, 0.42, 0.2); const u = c.toDataURL(); this.thumbs.set(key, u);
    if (prev && prev !== id) this.load(prev); return u;
  }
}

// ================================================================ the screen
const _v = V3(), _w = V3(), _c = V3(), _r = V3(), _u = V3(), _ndc = new THREE.Vector2();
// pointerdown is preventDefault'ed (no text selection, no mouse.l leaking into the frozen game), which also mutes the
// compatibility mousemove while a button is held: forward it so the drawn cursor and input.mouse keep tracking a drag
const fwdMove = (e) => dispatchEvent(new MouseEvent('mousemove', { clientX: e.clientX, clientY: e.clientY }));
const LAB = { hemiSky: new THREE.Color(0xdfe2dc), hemiGnd: new THREE.Color(0x2a2c2e), key: new THREE.Color(0xfff3e4), rim: new THREE.Color(0x9fb4c2), fill: new THREE.Color(0xf2efe8), bg: new THREE.Color(0x111314), ink: new THREE.Color(0.04, 0.045, 0.05) };
export class LoadoutScreen {
  constructor(ui) {
    this.ui = ui; this.phase = null; this.t = 0; this.tab = 'tree'; this.bench = new GunBench(); this.rig = null;
    this.cam = {}; this.vel = {}; this.view = { yaw: 0, pitch: 0, zoom: 1, px: 0, py: 0 }; this.focus = { kind: 'overview' };
    this.debug = { // screenshot / test helpers (window.__loadout.debug)
      rich: () => { S.glucose = 9999; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 99; bus.emit('stats'); return 'ok'; },
      poor: () => { S.glucose = 30; for (const k of ['protein', 'lipid', 'enzyme']) S.mats[k] = 0; bus.emit('stats'); return 'ok'; },
      ch2: (on = true) => { S.flags.ch2 = !!on; if (!on) delete S.flags.rigHatch; if (this.rig) { this.rig.pendingHatch = !!on && !S.flags.rigHatch; if (this.rig.pendingHatch && this.phase === 'on') this.hatchT = 0.3; } bus.emit('stats'); return 'ok'; },
      muts: () => { for (const id of Object.keys(MUTATIONS)) S.mutations[id] = { lv: 1 + (id.length % 3), xp: 0 }; bus.emit('mutation'); return 'ok'; },
      nodes: (ids) => { for (const id of ids) S.nodes[id] = true; bus.emit('node'); bus.emit('stats'); return 'ok'; },
      state: () => ({ phase: this.phase, tab: this.tab, focus: this.focus, hover: this.hover, sel: this.sel, A: this.A, hatch: this.rig?.hatchState }),
      hover: (id) => { this.forceHover = id ? { kind: 'node', id } : null; return 'ok'; },
      focus: (f) => { this.setFocus(f); return 'ok'; },
    };
  }
  get isOpen() { return !!this.phase; }
  toggle(o) { if (this.phase) { if (this.phase !== 'out') this.close(); } else this.open(o); }

  // ---------------------------------------------------------------- open / close
  open(opts = {}) {
    const g = this.ui.game, P = g?.player;
    if (this.phase || !g || !P || P.dead || g.cutscene || g.paused || g.transitioning || this.ui.open || engine.rig.override) return false;
    this.g = g; this.P = P; this.m = P.model; this.tab = TABS.includes(opts.tab) ? opts.tab : 'tree';
    this.wsel = loadoutIds()[S.loadout?.slot || 0] || WEAPON_ORDER[0]; this.slotSel = (S.loadout?.slot || 0) === 1 ? 'secondary' : 'primary'; this.kitKey = 'helmet';
    this.hover = null; this.hoverShown = null; this.sel = null; this.roKey = ''; this.hoverClearT = 0; this.drag = null; this.press = null; this.previewLook = null; this.heldPreview = null; this.forceHover = null;
    this.focus = this.tab === 'tree' ? { kind: 'overview' } : { kind: this.tab }; this.view = { yaw: 0, pitch: 0, zoom: 1, px: 0, py: 0 };
    try { this.rig ||= new GeneRig(); this.rig.cue = (n, x) => this.cue(n, x); this.rig.pendingHatch = !hatchShut() && !S.flags?.rigHatch; this.rig.attach(engine.scene, P, this.m); }
    catch (e) { console.error('[loadout] rig failed', e); this.rig?.detach?.(); return false; }
    try { this.buildDom(); } catch (e) { console.error('[loadout] build failed', e); this.dom?.remove(); this.dom = null; this.rig.detach(); return false; }
    this.phase = 'in'; this.pt = 0; this.t = 0; this.A = 0; this.A0 = 1; this.labK = 0; this.swapped = false; this.blinked = false; this.lastSfx = 0; this.shake = 0; this.kick = null; this.hatchT = 0;
    const sc = engine.scene, pu = engine.paint?.uniforms;
    this.prev = {
      timeScale: engine.timeScale, override: engine.rig.override, fogC: sc.fog?.color?.clone(), fogD: sc.fog?.density, bg: sc.background?.isColor ? sc.background.clone() : null, envI: sc.environmentIntensity,
      hemi: engine.hemi && { s: engine.hemi.color.clone(), g: engine.hemi.groundColor.clone(), i: engine.hemi.intensity }, key: engine.key && { c: engine.key.color.clone(), i: engine.key.intensity },
      rim: engine.rim && { c: engine.rim.color.clone(), i: engine.rim.intensity }, fill: engine.fill && { c: engine.fill.color.clone(), i: engine.fill.intensity },
      vig: engine.vignette && { o: engine.vignette.offset, d: engine.vignette.darkness }, bloom: engine.bloom?.intensity, ink: pu?.get('uInkC')?.value?.clone(), edge: pu?.get('uEdgeK')?.value,
    };
    g.paused = true; g.loadoutOpen = true; engine.timeScale = 0; g.hud?.show?.(false); try { audio.setLowpass?.(0.72); } catch {}
    const R = engine.rig, cp = engine.camera.position, f = V3(R.x, R.y, 0), d = cp.distanceTo(f) || 17;
    this.cam = { fx: f.x, fy: f.y, fz: f.z, yaw: Math.atan2(cp.x - f.x, cp.z - f.z), pitch: Math.asin(clamp((cp.y - f.y) / d, -1, 1)), ld: Math.log(d), nx: 0, ny: 0 }; this.cam0 = { ...this.cam }; this.vel = {};
    this.pixelate();
    this.m?.face?.set?.('determined', 1.2); this.exprT = 1.4; this.puffT = 0.8;
    this.off = engine.on((dt, raw) => this.tick(raw)); this.offLate = engine.onLate(() => this.late()); this.wall = performance.now();
    this.offKey?.(); this.offKey = input.onKey((c, e) => this.onKey(c, e));
    const dirty = () => (this.dirty = true); this.unsub = ['stats', 'node', 'equip', 'mutation', 'arsenal', 'loadout', 'look', 'ammo', 'glucose', 'levelup'].map((e) => bus.on(e, dirty));
    this.unsub.push(bus.on('look', () => { this.bench.thumbs.clear(); this.benchDirty = true; }));
    this.onResize = () => { this.pixelate(); this.measure(); }; addEventListener('resize', this.onResize);
    if (this.tab === 'arsenal') this.enterArsenal();
    this.syncTab(); this.renderAll(); this.measure(); requestAnimationFrame(() => this.dom?.classList.add('in'));
    sfx('ui_open'); sfx('current_whoosh', { vol: 0.35, pitch: 0.7, delay: 0.1 });
    fontsReady?.then?.(() => this.rig?.drawStencil?.());
    return true;
  }
  close() {
    if (!this.phase || this.phase === 'out') return; this.A0 = this.A; this.phase = 'out'; this.pt = 0; this.blinked = false; this.hover = null; this.hoverShown = null; this.sel = null; this.endPress(); this.dropCart(true);
    this.restorePreview(); this.dom.classList.remove('in', 'ready'); this.dom.classList.add('out'); this.setCursor(null); sfx('ui_close'); sfx('gun_bolt', { vol: 0.35, pitch: 0.8, delay: 0.12 });
    this.m?.face?.set?.('happy', 0.6);
  }
  finish() {
    if (!this.phase) return; const g = this.g, p = this.prev || {}; this.phase = null;
    this.off?.(); this.offLate?.(); this.offKey?.(); this.offKey = null; this.unsub?.forEach((f) => f()); this.unsub = null; removeEventListener('resize', this.onResize); this.endPress(); this.dropCart(true);
    this.restorePreview(); this.showWorld(); this.applyLab(0); this.rig?.detach();
    engine.rig.override = p.override || null; engine.timeScale = p.timeScale ?? 1; this.unpixelate();
    if (g) { g.paused = false; g.loadoutOpen = false; g.hud?.show?.(true); } try { audio.setLowpass?.(0); } catch {}
    this.setCursor(null); const dom = this.dom; this.dom = null; this.tagEls = null; dom?.remove();
    bus.emit('loadout:close');
  }
  activeGun() { return this.P?.gun?.id || loadoutIds()[S.loadout?.slot || 0] || null; }
  restorePreview() {
    if (this.previewLook) { this.previewLook = null; this.applyLook(S.look); }
    const want = this.activeGun(); if (this.heldPreview && this.heldPreview !== want) { try { this.m?.setGun?.(want); } catch {} } this.heldPreview = null;
  }
  applyLook(look) { try { this.m?.applyLook?.(look); } catch (e) { console.warn('[loadout] applyLook', e); } }
  // the rig renders on the UI art-pixel grid (theme.css --px): 360 rows at 720p and 1080p, so 3D pixels match the DOM's
  pixelate() { const px = artPx(); try { engine.renderer.setPixelRatio(1 / px); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } catch {} this.rig?.pfxScale?.(innerHeight / px, engine.camera.fov); }
  unpixelate() { try { engine.resize(); } catch { try { const pr = engine.pixRatio(); engine.renderer.setPixelRatio(pr); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } catch {} } }
  // the lab feed: world hidden (not fogged: the cell sits at the same depth as the world), lab light, steel-dark outline ink
  hideWorld() {
    if (this.hidden) return; const keep = new Set([this.rig?.root, this.P?.obj, engine.hemi, engine.key, engine.key?.target, engine.rim, engine.fill, this.m?.cape?.mesh].filter(Boolean));
    this.hidden = []; for (const o of engine.scene.children) if (!keep.has(o) && o.visible) { o.visible = false; this.hidden.push(o); }
    const sc = engine.scene; if (sc.fog) sc.fog.density = 0; if (sc.background?.isColor) sc.background.copy(LAB.bg); this.swapped = true;
  }
  showWorld() {
    if (!this.hidden) return; for (const o of this.hidden) o.visible = true; this.hidden = null; const p = this.prev || {}, sc = engine.scene;
    if (sc.fog && p.fogD != null) { sc.fog.density = p.fogD; if (p.fogC) sc.fog.color.copy(p.fogC); } if (p.bg && sc.background?.isColor) sc.background.copy(p.bg); this.swapped = false;
  }
  applyLab(k) {
    const p = this.prev; if (!p) return; this.labK = k;
    if (engine.hemi && p.hemi) { engine.hemi.color.copy(p.hemi.s).lerp(LAB.hemiSky, k); engine.hemi.groundColor.copy(p.hemi.g).lerp(LAB.hemiGnd, k); engine.hemi.intensity = lerp(p.hemi.i, 1.5, k); }
    if (engine.key && p.key) { engine.key.color.copy(p.key.c).lerp(LAB.key, k); engine.key.intensity = lerp(p.key.i, 2.1, k); }
    if (engine.rim && p.rim) { engine.rim.color.copy(p.rim.c).lerp(LAB.rim, k); engine.rim.intensity = lerp(p.rim.i, 1.1, k); }
    if (engine.fill && p.fill) { engine.fill.color.copy(p.fill.c).lerp(LAB.fill, k); engine.fill.intensity = lerp(p.fill.i, 9, k); }
    if (p.envI != null) engine.scene.environmentIntensity = lerp(p.envI, 0.22, k);
    if (engine.vignette && p.vig) { engine.vignette.offset = lerp(p.vig.o, 0.36, k); engine.vignette.darkness = lerp(p.vig.d, 0.38, k); }
    if (engine.bloom && p.bloom != null) engine.bloom.intensity = lerp(p.bloom, 0, k); // lamps read as lit enamel, no glow halos
    const pu = engine.paint?.uniforms; if (pu && p.ink) { pu.get('uInkC').value.copy(p.ink).lerp(LAB.ink, k); pu.get('uEdgeK').value = lerp(p.edge, 0.012, k); }
  }

  // ---------------------------------------------------------------- DOM
  buildDom() {
    const el = (this.dom = document.createElement('div')); el.className = 'loadout';
    el.innerHTML = `
      <div class="lo-stage"></div>
      <div class="lo-tags"></div>
      <header class="lo-head">
        <div class="lo-id"><span class="lo-idn">GENE EXPRESSION RIG</span><small class="lo-ids"></small></div>
        <nav class="lo-tabs">${TABS.map((t, i) => `<button data-act="tab" data-tab="${t}"><i class="lo-lamp"></i><kbd>${i + 1}</kbd><span>${TAB_NAME[t]}</span></button>`).join('')}</nav>
        <div class="lo-lcds">${MATS.map((k) => `<div class="lo-lcd" data-res="${k}">${icon(k)}<span class="lo-lcdw"><i>88888</i><b>${Math.min(99999, have(k))}</b></span><small>${MAT_SHORT[k]}</small></div>`).join('')}</div>
      </header>
      <aside class="lo-side"><div class="lo-sidehd"><span class="lo-tape">READOUT</span><span class="lo-sideid">CRT-2 · CH.A</span><i class="lo-lamp on"></i></div><div class="lo-crt"><div class="lo-scr"></div></div><div class="lo-acts"></div></aside>
      <footer class="lo-foot"><div class="lo-keys"></div><button class="lo-ret" data-act="close"><kbd>L</kbd><span>RETURN TO FIELD</span></button></footer>
      <div class="lo-shut"></div>`;
    (this.ui.root || document.getElementById('ui')).appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, { stage: q('.lo-stage'), tags: q('.lo-tags'), head: q('.lo-head'), idS: q('.lo-ids'), tabsEl: q('.lo-tabs'), side: q('.lo-side'), scr: q('.lo-scr'), acts: q('.lo-acts'), foot: q('.lo-foot'), keysEl: q('.lo-keys'), shut: q('.lo-shut') });
    try { skin(q('.lo-id'), 'enamel', { screws: 'corners' }); skin(this.side, 'steel', { screws: 'corners' }); skin(this.foot, 'dark', { screws: false }); } catch (e) { console.warn('[loadout] skin', e); }
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('pointerover', (e) => this.onOver(e)); el.addEventListener('pointerout', (e) => this.onOut(e));
    el.addEventListener('pointermove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.overStage = e.target === this.stage; });
    this.stage.addEventListener('pointerdown', (e) => this.onDown(e));
    this.stage.addEventListener('wheel', (e) => { e.preventDefault(); this.onWheel(e); }, { passive: false });
    this.stage.addEventListener('dblclick', () => this.setFocus(this.tab === 'tree' ? { kind: 'overview' } : { kind: this.tab }, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.lcd = {}; for (const k of MATS) { const e = q(`.lo-lcd[data-res="${k}"]`); this.lcd[k] = { el: e, b: e.querySelector('b'), v: have(k), shown: have(k) }; }
    this.buildTags();
  }
  buildTags() {
    this.tagEls = []; const T = this.tags; T.innerHTML = '';
    const add = (cls, html, kind, extra = {}) => { const e = document.createElement(extra.btn ? 'button' : 'div'); e.className = 'lo-tag ' + cls; e.innerHTML = html; if (extra.data) Object.assign(e.dataset, extra.data); e.style.visibility = 'hidden'; T.appendChild(e); const t = { e, kind, ...extra, vis: false, x: -1, y: -1 }; this.tagEls.push(t); return t; };
    for (const b of BAYS) add('bay ' + (b.side < 0 ? 'l' : b.side > 0 ? 'r' : 'c'), '', 'bay', { pk: b.pk, btn: true, data: { act: 'bay', pk: b.pk } });
    for (const kind of ['active', 'passive']) for (let i = 0; i < 3; i++) add('sock', `<kbd>${SOCK_KEYS[kind][i]}</kbd>`, 'sock', { sk: kind, i });
    for (const kind of ['active', 'passive']) add('rack', `<span>${kind.toUpperCase()} RACK</span>`, 'rack', { rk: kind });
    add('sockhd', '<span>MUTATION SOCKETS</span>', 'sockhd');
    add('hov', '', 'hov');
  }
  renderAll() { this.renderHead(); this.renderSide(true); this.renderFoot(); this.renderTags(); }
  syncTab() {
    const d = this.dom; if (!d) return; for (const t of TABS) d.classList.toggle('t-' + t, this.tab === t);
    this.tabsEl.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
  }
  measure() { // free screen area for the camera framing (left of the readout, between header and footer)
    if (!this.dom) return; const W = innerWidth, H = innerHeight, sideL = this.side.offsetLeft || W * 0.66, hb = this.head.offsetTop + this.head.offsetHeight, ft = this.foot.offsetTop || H - 40;
    this.area = { l: 12, r: Math.max(260, sideL - 12), t: Math.max(40, hb + 6), b: Math.min(H - 12, ft - 6) };
  }
  renderHead() {
    const c = this.geneCount(); this.idS.textContent = `SPECIMEN PHG-0451 · LV ${S.level || 1} · ${c.own}/${c.tot} GENES`;
    for (const k of MATS) { const L = this.lcd[k]; const v = have(k); if (v !== L.v) { L.el.classList.remove('up', 'down'); void L.el.offsetWidth; L.el.classList.add(v > L.v ? 'up' : 'down'); } L.v = v; }
  }
  geneCount() { let own = 0, tot = 0, ready = 0; for (const b of BAYS) for (const n of PARTS[b.pk].nodes) { tot++; if (S.nodes?.[n.id]) own++; else if (this.nodeState(n.id) === 'ready') ready++; } return { own, tot, ready }; }
  renderFoot() {
    const K2 = (k, t) => `<span><kbd>${k}</kbd>${t}</span>`;
    const h = this.tab === 'arsenal' ? [K2('A/D', 'WEAPON'), K2('Q/E', 'SLOT'), K2('ENTER', 'EQUIP / BUY'), K2('DRAG', 'ORBIT'), K2('1', 'GENES')]
      : this.tab === 'kit' ? [K2('W/S', 'CATEGORY'), K2('A/D', 'OPTION'), K2('DRAG', 'ORBIT'), K2('1', 'GENES')]
        : [K2('CLICK', 'EXPRESS'), K2('ARROWS', 'NAVIGATE'), K2('Q/E', 'BAY'), K2('DRAG', 'PAN'), K2('RMB', 'ORBIT'), K2('WHEEL', 'ZOOM'), K2('F', 'OVERVIEW')];
    this.keysEl.innerHTML = h.join('');
  }
  // projected tags: content here, positions in late()
  renderTags() {
    if (!this.tagEls) return; const shut = this.rig ? this.rig.hatchState !== 'open' : hatchShut(), sl = slots();
    for (const t of this.tagEls) {
      if (t.kind === 'bay') {
        const b = BAY[t.pk], ns = PARTS[t.pk].nodes, own = ns.filter((n) => S.nodes?.[n.id]).length, rd = ns.filter((n) => this.nodeState(n.id) === 'ready').length;
        t.hide = !!b.ch2 && shut; t.e.classList.toggle('foc', this.focus.kind === 'bay' && this.focus.pk === t.pk);
        const html = `<b>${b.no}</b><span>${PART_NAME[t.pk]}</span><em>${own}/${ns.length}</em>${rd ? '<i class="lo-lamp amber"></i>' : own === ns.length ? '<i class="lo-lamp on"></i>' : ''}`;
        if (t.html !== html) { t.html = html; t.e.innerHTML = html; }
      } else if (t.kind === 'sock') { t.e.classList.toggle('lock', t.i >= (sl[t.sk] || 0)); t.e.classList.toggle('full', !!S.equipped?.[t.sk]?.[t.i]); }
    }
  }

  // ---------------------------------------------------------------- readout (CRT) + push buttons
  roTarget() {
    const t = (this.overStage || this.forceHover ? this.hoverShown : null) || this.sel;
    if (t) return { ...t, key: tkey(t) };
    if (this.focus.kind === 'bay') return { kind: 'bay', pk: this.focus.pk, key: 'bay:' + this.focus.pk };
    if (this.focus.kind === 'mut') return { kind: 'mutbay', key: 'mutbay' };
    return { kind: 'overview', key: 'overview' };
  }
  renderSide(force) {
    if (!this.dom) return;
    if (this.tab !== 'tree') { if (force || this.roKey !== 'tab:' + this.tab) { if (this.tab === 'arsenal') this.renderArsenal(); else this.renderKit(); } return; }
    const T = this.roTarget(); if (!force && T.key === this.roKey) return; const swap = T.key !== this.roKey; this.roKey = T.key;
    let html = '', acts = '';
    try {
      if (T.kind === 'node') [html, acts] = this.nodeHTML(T.id);
      else if (T.kind === 'bay') [html, acts] = this.bayHTML(T.pk);
      else if (T.kind === 'socket') [html, acts] = this.socketHTML(T.sk, T.i);
      else if (T.kind === 'cart') [html, acts] = this.cartHTML(T.id);
      else if (T.kind === 'hatch') [html, acts] = this.hatchHTML();
      else if (T.kind === 'mutbay') [html, acts] = this.mutBayHTML();
      else [html, acts] = this.overviewHTML();
    } catch (e) { console.error('[loadout] readout', e); html = '<p class="ro-p">SIGNAL LOST</p>'; }
    const log = LOG.slice(-3).map((l) => `<p class="${l.k}"><b>${String(l.n).padStart(3, '0')}</b>${esc(l.t)}</p>`).join('');
    html = `<div class="ro-wrap"><div>${html}</div><div class="ro-log"><div class="ro-sec"><span>RIG LOG</span></div>${log || '<p><b>000</b>RIG ONLINE</p>'}</div></div>`;
    this.side.classList.remove('ars', 'kit'); this.scr.innerHTML = html; this.acts.innerHTML = acts;
    if (swap) { this.scr.classList.remove('swap'); void this.scr.offsetWidth; this.scr.classList.add('swap'); }
  }
  nodeState(id) { const nd = this.rig?.nodes?.get(id); if (!nd) return 'lock'; if (nd.sealed) return 'sealed'; return this.rig.nodeState(nd); }
  fxRows(n) {
    const was = S.nodes[n.id]; S.nodes[n.id] = false; const a = { ...stats(), ...slots() }; S.nodes[n.id] = true; const b = { ...stats(), ...slots() };
    if (was === undefined) delete S.nodes[n.id]; else S.nodes[n.id] = was;
    return Object.keys(n.fx || {}).map((k) => {
      const f = FX[k]; if (!f) return `<div class="ro-fx"><span>${esc(k.toUpperCase())}</span><i></i><em></em><b>+${n.fx[k]}</b></div>`;
      return `<div class="ro-fx${was ? ' own' : ''}"><span>${f[0]}</span><i>${fmt(f[2], a[f[1]])}</i><em>&gt;</em><b>${fmt(f[2], b[f[1]])}</b></div>`;
    }).join('');
  }
  costRows(cost) {
    return MATS.filter((k) => cost?.[k]).map((k) => { const h = have(k), ok = h >= cost[k]; return `<div class="ro-cost${ok ? '' : ' short'}">${icon(k)}<span>${k.toUpperCase()}</span><b>${nice(cost[k])}</b><small>/${nice(h)}</small><em>${ok ? 'OK' : 'SHORT'}</em></div>`; }).join('');
  }
  nodeHTML(id) {
    const nd = this.rig.nodes.get(id); if (!nd) return this.overviewHTML(); const n = nd.n, pk = nd.pk, b = BAY[pk], st = this.nodeState(id);
    if (st === 'sealed') return this.hatchHTML();
    const stamp = { own: 'EXPRESSED', ready: 'READY TO EXPRESS', poor: 'INSUFFICIENT MATERIALS', lock: 'LOCKED · PRIOR GENE' }[st];
    const req = (n.req || []).map((r) => PARTS[pk].nodes.find((x) => x.id === r)).filter(Boolean);
    const html = `
      <div class="ro-hd"><span>BAY ${b.no} · ${PART_NAME[pk]}</span><span>${code(id)}</span></div>
      <div class="ro-title">${icon(nodeIcon(pk, n), 'big')}<div><h3>${esc(n.name).toUpperCase()}</h3><span class="ro-stamp s-${st}">${stamp}</span></div></div>
      <p class="ro-p">${esc(n.desc)}</p>
      <div class="ro-sec"><span>EFFECT</span></div>${this.fxRows(n)}
      ${st === 'own' ? '' : `<div class="ro-sec"><span>COST</span></div><div class="ro-costs">${this.costRows(n.cost)}</div>`}
      ${req.length ? `<div class="ro-sec"><span>REQUIRES</span></div>${req.map((r) => `<div class="ro-req${S.nodes?.[r.id] ? ' ok' : ''}"><i class="lo-lamp ${S.nodes?.[r.id] ? 'on' : 'red'}"></i><span>${code(r.id)}</span><b>${esc(r.name).toUpperCase()}</b></div>`).join('')}` : ''}`;
    const acts = st === 'own' ? '<span class="lo-pb done"><span>GENE EXPRESSED</span></span>' : st === 'ready' ? `<button class="lo-pb go" data-act="express" data-id="${id}"><span>EXPRESS GENE</span><kbd>ENTER</kbd></button>`
      : `<button class="lo-pb" disabled><span>${st === 'poor' ? 'NEED MATERIALS' : 'REQUIRES PRIOR GENE'}</span></button>`;
    return [html, acts];
  }
  bayHTML(pk) {
    const b = BAY[pk], P = PARTS[pk], shut = this.rig?.hatchState !== 'open';
    if (b.ch2 && shut) return this.hatchHTML();
    const own = P.nodes.filter((n) => S.nodes?.[n.id]).length;
    const rows = P.nodes.map((n) => { const st = this.nodeState(n.id); return `<button class="ro-row s-${st}" data-act="node" data-id="${n.id}"><i class="lo-lamp ${st === 'own' ? 'on' : st === 'ready' ? 'amber' : st === 'poor' ? 'red' : ''}"></i><span>${code(n.id)}</span><b>${esc(n.name).toUpperCase()}</b><em>${st === 'own' ? 'EXP' : st === 'ready' ? 'READY' : st === 'poor' ? 'MATS' : 'LOCK'}</em></button>`; }).join('');
    const html = `
      <div class="ro-hd"><span>BAY ${b.no}</span><span>${own}/${P.nodes.length} EXPRESSED</span></div>
      <div class="ro-title">${icon(P.icon, 'big')}<div><h3>${PART_NAME[pk]}</h3><span class="ro-stamp s-${own === P.nodes.length ? 'own' : 'info'}">${own === P.nodes.length ? 'BAY COMPLETE' : 'GENE BAY'}</span></div></div>
      <p class="ro-p">${esc(P.desc)}</p>
      <div class="ro-sec"><span>CARTRIDGES</span></div><div class="ro-rows">${rows}</div>
      ${pk === 'nucleus' ? `<div class="ro-sec"><span>SOCKETS</span></div>${this.sockSummary()}` : ''}`;
    return [html, '<button class="lo-pb" data-act="overview"><span>OVERVIEW</span><kbd>F</kbd></button>'];
  }
  sockSummary() {
    const sl = slots();
    return ['active', 'passive'].map((kind) => `<div class="ro-socks"><small>${kind.toUpperCase()}</small>${[0, 1, 2].map((i) => { const id = S.equipped?.[kind]?.[i], d = MUTATIONS[id], lock = i >= sl[kind];
      return `<button class="ro-sock ${kind}${lock ? ' lock' : ''}${d ? ' full' : ''}" data-act="sock" data-sk="${kind}" data-i="${i}">${d ? icon(d.icon) : ''}<kbd>${SOCK_KEYS[kind][i]}</kbd></button>`; }).join('')}</div>`).join('');
  }
  overviewHTML() {
    const c = this.geneCount(), st = stats(), shut = this.rig?.hatchState !== 'open', seg = 20, on = Math.round((c.own / Math.max(1, c.tot)) * seg);
    const bays = BAYS.map((b) => { const ns = PARTS[b.pk].nodes, own = ns.filter((n) => S.nodes?.[n.id]).length, rd = ns.filter((n) => this.nodeState(n.id) === 'ready').length, sealed = b.ch2 && shut;
      return `<button class="ro-row${sealed ? ' s-sealed' : ''}" data-act="bay" data-pk="${b.pk}"><i class="lo-lamp ${sealed ? 'red' : rd ? 'amber' : own === ns.length ? 'on' : ''}"></i><span>${b.no}</span><b>${sealed ? 'SEALED' : PART_NAME[b.pk]}</b><em class="ro-pips">${sealed ? '' : ns.map((n) => `<i class="${S.nodes?.[n.id] ? 'on' : this.nodeState(n.id) === 'ready' ? 'rd' : ''}"></i>`).join('')}</em></button>`; }).join('');
    const vit = [['HULL', Math.round(st.maxHp)], ['DAMAGE', `${Math.round(st.dmg * 100)}%`], ['ARMOR', `${Math.round(st.armor * 100)}%`], ['SPEED', `${Math.round(st.speed * 100)}%`], ['SHIELD', Math.round(st.shieldMax)], ['DIGEST', `${Math.round(st.digest * 100)}%`]];
    const html = `
      <div class="ro-hd"><span>RIG STATUS</span><span>SPECIMEN 0451</span></div>
      <div class="ro-big"><b>${String(c.own).padStart(2, '0')}</b><span>/${c.tot}</span><small>GENES EXPRESSED</small></div>
      <div class="ro-bar">${Array.from({ length: seg }, (_, i) => `<i class="${i < on ? 'on' : ''}"></i>`).join('')}</div>
      <p class="ro-p">${c.ready ? `${c.ready} cartridge${c.ready > 1 ? 's' : ''} ready. Amber lamps can be expressed now.` : 'Nothing affordable. Bring back glucose and materials from the field.'}</p>
      <div class="ro-sec"><span>BAYS</span></div><div class="ro-rows">${bays}</div>
      <div class="ro-sec"><span>VITALS</span></div><div class="ro-vit">${vit.map(([k, v]) => `<div><small>${k}</small><b>${v}</b></div>`).join('')}</div>`;
    return [html, ''];
  }
  mutBayHTML() {
    const html = `
      <div class="ro-hd"><span>MUTATION BAY</span><span>BAY 05-M</span></div>
      <div class="ro-title">${icon('part_nucleus', 'big')}<div><h3>GENE SOCKETS</h3><span class="ro-stamp s-info">DRAG CARTRIDGES</span></div></div>
      <p class="ro-p">Drag a stolen gene cartridge from its rack into a matching socket. Drag it out to eject. Express NUCLEUS genes to open more sockets.</p>
      <div class="ro-sec"><span>SOCKETS</span></div>${this.sockSummary()}`;
    return [html, '<button class="lo-pb" data-act="overview"><span>OVERVIEW</span><kbd>F</kbd></button>'];
  }
  socketHTML(kind, i) {
    const sl = slots(), lock = i >= sl[kind], id = S.equipped?.[kind]?.[i], d = MUTATIONS[id];
    const opener = PARTS.nucleus?.nodes.find((n) => n.fx?.[kind === 'active' ? 'aslot' : 'pslot'] && !S.nodes?.[n.id]);
    const html = `
      <div class="ro-hd"><span>${kind.toUpperCase()} SOCKET</span><span>KEY ${SOCK_KEYS[kind][i]}</span></div>
      <div class="ro-title">${d && !lock ? icon(d.icon, 'big') : `<i class="lo-ic big ${lock ? 'lo-haz' : 'lo-icx'}"></i>`}<div><h3>${lock ? 'SOCKET LOCKED' : d ? esc(d.name).toUpperCase() : 'EMPTY SOCKET'}</h3><span class="ro-stamp s-${lock ? 'lock' : d ? 'own' : 'info'}">${lock ? 'BOLTED SHUT' : d ? `LEVEL ${'I'.repeat(lvOf(id))}` : 'AWAITING CARTRIDGE'}</span></div></div>
      <p class="ro-p">${lock ? (opener ? `Express ${esc(opener.name).toUpperCase()} (${code(opener.id)}) in the NUCLEUS bay to unbolt it.` : 'Defeat a boss to unbolt this socket.') : d ? esc(d.lv?.[lvOf(id) - 1] || d.desc) : `Drag a ${kind} cartridge from the rack into this socket.`}</p>
      ${d && !lock && d.cd ? `<div class="ro-fx"><span>COOLDOWN</span><i></i><em></em><b>${d.cd}S</b></div>` : ''}`;
    return [html, d && !lock ? `<button class="lo-pb" data-act="eject" data-sk="${kind}" data-i="${i}"><span>EJECT</span><kbd>ENTER</kbd></button>` : ''];
  }
  cartHTML(id) {
    const d = MUTATIONS[id]; if (!d) return this.overviewHTML(); const lv = lvOf(id), eq = S.equipped?.[d.type]?.indexOf(id) ?? -1;
    const html = `
      <div class="ro-hd"><span>${d.type.toUpperCase()} CARTRIDGE</span><span>${eq >= 0 ? `SOCKET ${SOCK_KEYS[d.type][eq]}` : 'IN RACK'}</span></div>
      <div class="ro-title">${icon(d.icon, 'big')}<div><h3>${esc(d.name).toUpperCase()}</h3><span class="ro-stamp s-${eq >= 0 ? 'own' : 'info'}">LEVEL ${'I'.repeat(Math.max(1, lv))}</span></div></div>
      <p class="ro-p">${esc(d.desc)}</p>
      ${(d.lv || []).map((t, k) => `<div class="ro-lv${k < lv ? ' on' : ''}"><b>${'I'.repeat(k + 1)}</b><span>${esc(t)}</span></div>`).join('')}
      ${d.cd ? `<div class="ro-fx"><span>COOLDOWN</span><i></i><em></em><b>${d.cd}S</b></div>` : ''}`;
    return [html, eq >= 0 ? `<button class="lo-pb" data-act="eject" data-sk="${d.type}" data-i="${eq}"><span>EJECT</span><kbd>ENTER</kbd></button>` : `<button class="lo-pb go" data-act="load" data-id="${id}"><span>LOAD INTO SOCKET</span><kbd>ENTER</kbd></button>`];
  }
  hatchHTML() {
    const html = `
      <div class="ro-hd"><span>CABINET CL-II</span><span>BAYS 07-09</span></div>
      <div class="ro-title"><i class="lo-ic big lo-haz"></i><div><h3>SEALED</h3><span class="ro-stamp s-lock">CLEARANCE II REQUIRED</span></div></div>
      <p class="ro-p">Three gene bays behind a bolted door. Clear CHAPTER I (the Gum Breach) to unseal the cabinet.</p>
      <div class="ro-redact"><span>07 ████████</span><span>08 ██████</span><span>09 ███████████</span></div>`;
    return [html, ''];
  }

  // ---------------- ARSENAL tab: slot cards, bench preview, LED gauges, rack
  enterArsenal() { this.bench.init(); this.previewGun(this.wsel); this.m?.face?.set?.('determined', 1.2); this.exprT = 1.5; }
  renderArsenal() {
    const ids = loadoutIds(), act = S.loadout?.slot || 0, w = WEAPONS[this.wsel] || WEAPONS[ids[0]] || WEAPONS[WEAPON_ORDER[0]], own = ownsGun(w.id);
    const cmpId = S.loadout?.[this.slotSel], cmp = cmpId && cmpId !== w.id ? WEAPONS[cmpId] : null, bars = weaponBars(w.id), cb = cmp ? weaponBars(cmp.id) : null;
    const slotCard = (slot, i) => { const id = S.loadout?.[slot], sw = WEAPONS[id], a = sw ? this.ammo(id) : null;
      return `<button class="ar-slot${this.slotSel === slot ? ' on' : ''}" data-act="wslot" data-slot="${slot}"><small><kbd>${i ? 'E' : 'Q'}</kbd>${slot.toUpperCase()}${act === i ? '<i class="lo-lamp on"></i>' : ''}</small><span class="ar-th">${sw ? this.thumbImg(id) : ''}</span><b>${sw ? esc(sw.short) : 'EMPTY'}</b><em>${a ? `${a.mag}/${a.res}` : ''}</em></button>`; };
    const ammo = own ? this.ammo(w.id) : { mag: w.mag, res: w.reserveMax === Infinity ? 'INF' : nice(w.reserveMax) };
    const gauge = Object.entries(bars).map(([n, v]) => { const seg = 14, a = Math.round(v * seg), b = cb ? Math.round(cb[n] * seg) : a;
      return `<div class="ar-g"><small>${n}</small><span class="ar-leds">${Array.from({ length: seg }, (_, i) => `<i class="${i < Math.min(a, b) ? 'on' : i < a ? 'up' : i < b ? 'dn' : ''}"></i>`).join('')}</span><b>${STAT_FMT[n](w)}</b></div>`; }).join('');
    let acts = '';
    if (!own) acts = w.cost ? `<button class="lo-pb ${canAfford(w.cost) ? 'go' : ''}" data-act="wbuy" data-id="${w.id}" ${canAfford(w.cost) ? '' : 'disabled'}><span>${canAfford(w.cost) ? 'REQUISITION' : 'NEED MATERIALS'}</span><kbd>ENTER</kbd></button>` : '<span class="lo-pb done"><span>ISSUED</span></span>';
    else acts = ['primary', 'secondary'].map((s) => S.loadout?.[s] === w.id ? `<span class="lo-pb done"><span>IN ${s.toUpperCase()}</span></span>` : `<button class="lo-pb${this.slotSel === s ? ' go' : ''}" data-act="wequip" data-slot="${s}" data-id="${w.id}"><span>EQUIP ${s.toUpperCase()}</span></button>`).join('');
    const rack = WEAPON_ORDER.map((id) => { const x = WEAPONS[id], o = ownsGun(id), p = S.loadout?.primary === id, s = S.loadout?.secondary === id;
      return `<button class="ar-card${id === w.id ? ' on' : ''}${o ? '' : ' locked'}" data-act="wsel" data-id="${id}"><span class="ar-th">${this.thumbImg(id)}</span><b>${esc(x.short)}</b><small>${o ? x.cls : 'NOT ISSUED'}</small>${p ? '<em>P</em>' : s ? '<em>S</em>' : ''}</button>`; }).join('');
    this.side.classList.add('ars'); this.side.classList.remove('kit');
    this.scr.innerHTML = `
      <div class="ro-hd"><span>ARMORY · SMALL ARMS</span><span>${WEAPON_ORDER.filter(ownsGun).length}/${WEAPON_ORDER.length} ISSUED</span></div>
      <div class="ar-slots">${slotCard('primary', 0)}${slotCard('secondary', 1)}</div>
      <div class="ar-bench"><canvas class="ar-benchc"></canvas>${own ? '' : '<span class="ar-lock">NOT ISSUED</span>'}<small>DRAG TO INSPECT</small></div>
      <div class="ar-name"><h3>${esc(w.short)}</h3><span>${esc(w.name.replace(w.short, '').trim()).toUpperCase()}</span></div>
      <div class="ar-tags"><b>${w.cls}</b><b>${FIRE[w.fire] || w.fire}</b><b>${w.round}</b>${w.pierce ? '<b>PIERCING</b>' : ''}${w.splash ? '<b>SPLASH</b>' : ''}</div>
      <div class="ar-gauges">${cmp ? `<small class="ar-cmp">VS ${this.slotSel.toUpperCase()} ${esc(cmp.short)}</small>` : ''}${gauge}</div>
      <div class="ar-mag"><small>MAG</small><b>${ammo.mag}</b><span>/${w.mag}</span><small>RESERVE</small><b>${ammo.res}</b></div>
      ${!own && w.cost ? `<div class="ro-costs">${this.costRows(w.cost)}</div>` : ''}
      <div class="ro-sec"><span>RACK</span></div><div class="ar-rack">${rack}</div>`;
    this.acts.innerHTML = acts; this.roKey = 'tab:arsenal';
    this.benchC = this.scr.querySelector('.ar-benchc'); this.benchEl = this.scr.querySelector('.ar-bench');
    this.benchEl.addEventListener('pointerdown', (e) => { e.preventDefault(); this.bench.drag = { x: e.clientX, y0: this.bench.yaw }; this.benchEl.setPointerCapture?.(e.pointerId); });
    this.benchEl.addEventListener('pointermove', (e) => { const d = this.bench.drag; if (!d) return; fwdMove(e); const ny = d.y0 + (e.clientX - d.x) * 0.012; this.bench.vyaw = (ny - this.bench.yaw) * 30; this.bench.yaw = ny; });
    const up = () => { this.bench.drag = null; }; this.benchEl.addEventListener('pointerup', up); this.benchEl.addEventListener('pointercancel', up);
  }
  thumbImg(id) { const u = this.bench.thumb(id, 60, 26); return u ? `<img src="${u}" alt="">` : ''; }
  ammo(id) { const w = WEAPONS[id], G = this.P?.gun, live = G && G.id === id, a = ammoOf(id), inf = w.reserveMax === Infinity; return { mag: live ? G.mag : a.mag, res: inf ? 'INF' : nice(live ? G.reserve : a.reserve) }; }
  // ---------------- KIT tab: six gear rows of swatches; hovering previews on the model
  renderKit() {
    this.side.classList.add('kit'); this.side.classList.remove('ars');
    this.scr.innerHTML = `
      <div class="ro-hd"><span>FIELD KIT · COSMETIC</span><span>LIVE PREVIEW</span></div>
      ${GEAR_KEYS.map((key) => `<div class="kt-row${this.kitKey === key ? ' on' : ''}" data-key="${key}"><div class="ro-sec"><span>${GEAR_NAME[key]}</span><em>${esc(gearOpt(key, S.look?.[key])?.name || '').toUpperCase()}</em></div>
        <div class="kt-opts">${GEAR[key].map((o) => `<button class="kt-opt${S.look?.[key] === o.id ? ' on' : ''}" data-act="look" data-key="${key}" data-id="${o.id}" title="${esc(o.name)}"><img src="${gearURL(key, o.id)}" style="width:calc(var(--px) * ${GEAR_SPR_W[key][0]});height:calc(var(--px) * ${GEAR_SPR_W[key][1]})" alt=""></button>`).join('')}</div></div>`).join('')}`;
    this.acts.innerHTML = `<span class="lo-pb done"><span>${GEAR_NAME[this.kitKey]}: ${esc(gearOpt(this.kitKey, S.look?.[this.kitKey])?.name || '').toUpperCase()}</span></span>`; this.roKey = 'tab:kit';
  }

  // ---------------------------------------------------------------- interaction: DOM
  onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !this.dom?.contains(b) || (this.phase !== 'on' && this.phase !== 'in') || b.disabled) return; const a = b.dataset.act, d = b.dataset;
    if (e.detail) b.blur?.();
    if (a === 'close') this.close();
    else if (a === 'tab') this.setTab(d.tab);
    else if (a === 'bay') { this.sel = null; this.setFocus({ kind: 'bay', pk: d.pk }, true); sfx('ui_click', { vol: 0.6 }); }
    else if (a === 'node') { this.select({ kind: 'node', id: d.id }, true); sfx('ui_click', { vol: 0.5 }); }
    else if (a === 'overview') this.setFocus({ kind: 'overview' }, true);
    else if (a === 'express') this.express(d.id);
    else if (a === 'sock') { this.select({ kind: 'socket', sk: d.sk, i: +d.i }, true); sfx('ui_click', { vol: 0.5 }); }
    else if (a === 'eject') this.eject(d.sk, +d.i);
    else if (a === 'load') this.loadCart(d.id);
    else if (a === 'look') { this.kitKey = d.key; if (setLook(d.key, d.id)) { this.previewLook = null; this.applyLook(S.look); sfx('bubble', { pitch: 1.3 }); sfx('ui_click', { vol: 0.5 }); this.m?.squash?.(0.16); this.m?.face?.set?.('smug', 1.2); this.exprT = 1.4; } }
    else if (a === 'wsel') this.selectWeapon(d.id);
    else if (a === 'wslot') { this.slotSel = d.slot; const id = S.loadout?.[d.slot]; if (id) this.selectWeapon(id, true); else this.renderArsenal(); sfx('ui_click', { vol: 0.6 }); }
    else if (a === 'wequip') this.equipWeapon(d.slot, d.id);
    else if (a === 'wbuy') this.buyGun(d.id);
  }
  onOver(e) {
    const t = e.target.closest?.('[data-act]'); if (!t || !this.dom?.contains(t)) return;
    if (t !== this.hovEl) { this.hovEl = t; if (!t.disabled && this.t - this.lastSfx > 0.05) { this.lastSfx = this.t; sfx('ui_hover', { vol: 0.25 }); } }
    if (t.dataset.act === 'look') { this.previewLook = { ...S.look, [t.dataset.key]: t.dataset.id }; this.applyLook(this.previewLook); }
  }
  onOut(e) {
    const t = e.target.closest?.('[data-act]'); if (!t || t.contains(e.relatedTarget)) return; if (this.hovEl === t) this.hovEl = null;
    if (t.dataset.act === 'look' && this.previewLook) { this.previewLook = null; this.applyLook(S.look); }
  }
  setCursor(c) { const el = this.ui.cursor; if (!el) return; el.classList.toggle('gn-hot', c === 'hot'); el.classList.toggle('gn-grab', c === 'grab'); }
  // ---------------------------------------------------------------- interaction: 3D stage (pick, click-to-express, drag cartridges, pan / orbit / zoom)
  ndc(x, y) { return _ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1); }
  onDown(e) {
    if (this.phase !== 'on') return; if (e.button !== 0 && e.button !== 2) return; e.preventDefault(); this.endPress();
    this.mx = e.clientX; this.my = e.clientY; this.overStage = true;
    const hit = this.tab === 'tree' && this.rig ? this.rig.pick(this.ndc(e.clientX, e.clientY), engine.camera) : null;
    const d = (this.press = { x: e.clientX, y: e.clientY, btn: e.button, hit, moved: false, px: this.view.px, py: this.view.py, yaw: this.view.yaw, pitch: this.view.pitch });
    const mv = (ev) => {
      this.mx = ev.clientX; this.my = ev.clientY; fwdMove(ev); const dx = ev.clientX - d.x, dy = ev.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) > 5) { d.moved = true; if (d.btn === 0 && hit?.kind === 'cart') this.startCart(hit.id); }
      if (!d.moved) return;
      if (this.drag) { this.dragCart(); return; }
      if (d.btn === 2 || this.tab !== 'tree') { this.view.yaw = clamp(d.yaw - dx * 0.005, -0.75, 0.75); this.view.pitch = clamp(d.pitch + dy * 0.004, -0.45, 0.5); }
      else { const upp = this.unitsPerPx(); this.view.px = d.px - dx * upp; this.view.py = d.py + dy * upp; this.clampPan(); }
      this.setCursor('grab');
    };
    const up = () => { const moved = d.moved; this.dragOff?.(); this.dragOff = null; this.press = null; this.setCursor(null);
      if (this.drag) { this.dropCart(); return; } if (!moved && d.btn === 0) this.clickStage(hit); };
    this.dragOff = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  endPress() { this.dragOff?.(); this.dragOff = null; this.press = null; }
  unitsPerPx() { const d = Math.exp(this.cam.ld || 3), th = Math.tan((engine.camera.fov * Math.PI) / 360); return (2 * d * th) / innerHeight / (this.rig?.U || 1); }
  clampPan() { const B = RIG_BOX, f = this.focusBox(), cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2, v = this.view; v.px = clamp(v.px, B.x0 - cx, B.x1 - cx); v.py = clamp(v.py, B.y0 - cy, B.y1 - cy); }
  onWheel(e) {
    if (this.phase !== 'on') return; const v = this.view, z0 = v.zoom, z1 = clamp(z0 * (e.deltaY > 0 ? 1.15 : 1 / 1.15), this.tab === 'tree' ? 0.28 : 0.5, 1.3); if (z1 === z0) return;
    if (this.tab === 'tree' && this.rig) { // zoom toward the cursor: the board point under it stays put
      const p = this.rig.planePoint(this.ndc(e.clientX, e.clientY), engine.camera, -1.05, _w), f = this.focusBox();
      if (p) { const cx = (f.x0 + f.x1) / 2 + v.px, cy = (f.y0 + f.y1) / 2 + v.py, k = 1 - z1 / z0; v.px += (p.x - cx) * k; v.py += (p.y - cy) * k; this.clampPan(); }
    }
    v.zoom = z1; sfx('ui_tick', { vol: 0.15, pitch: z1 < z0 ? 1.2 : 0.9 });
  }
  clickStage(hit) {
    if (this.tab !== 'tree' || !hit) return;
    if (hit.kind === 'node') { const st = this.nodeState(hit.id); this.select({ kind: 'node', id: hit.id }); if (st === 'ready') this.express(hit.id); else this.refuse(hit.id, st); }
    else if (hit.kind === 'bay') { this.sel = null; this.setFocus({ kind: 'bay', pk: hit.pk }, true); sfx('ui_click', { vol: 0.6 }); }
    else if (hit.kind === 'socket') { this.select({ kind: 'socket', sk: hit.sk, i: hit.i }); if (this.focus.kind !== 'mut') this.setFocus({ kind: 'mut' }, true); sfx('ui_click', { vol: 0.6 }); }
    else if (hit.kind === 'cart') { this.select({ kind: 'cart', id: hit.id }); if (this.focus.kind !== 'mut') this.setFocus({ kind: 'mut' }, true); sfx('gun_tag', { vol: 0.4 }); }
    else if (hit.kind === 'hatch') { this.select({ kind: 'hatch' }); sfx('wall_bonk', { vol: 0.5 }); sfx('ui_error', { vol: 0.5 }); this.rig.hatchKick = 1; this.shake = Math.max(this.shake, 0.25); }
  }
  select(t, focusCam) {
    this.sel = t; this.hoverShown = null; this.renderSide(true);
    if (t?.kind === 'node' && focusCam) { const nd = this.rig?.nodes.get(t.id); if (nd && (this.focus.kind !== 'bay' || this.focus.pk !== nd.pk)) this.setFocus({ kind: 'bay', pk: nd.pk }, true); }
    if (t?.kind === 'socket' && focusCam && this.focus.kind !== 'mut') this.setFocus({ kind: 'mut' }, true);
  }
  setFocus(f, snd) {
    const same = tkey(f) === tkey(this.focus); this.focus = f; this.view.px = this.view.py = 0; this.view.zoom = 1; this.view.yaw = this.view.pitch = 0;
    if (f.kind === 'overview') this.sel = null; if (snd && !same) sfx('current_whoosh', { vol: 0.22, pitch: 1.5 });
    this.renderSide(true); this.renderTags();
  }
  setTab(t, silent) {
    if (!this.dom || !TABS.includes(t) || this.tab === t) return; const was = this.tab; this.tab = t; this.hover = null; this.hoverShown = null; this.sel = null; this.dropCart(true); this.setCursor(null); this.rig?.clearPackets('hover');
    this.focus = t === 'tree' ? { kind: 'overview' } : { kind: t }; this.view = { yaw: 0, pitch: 0, zoom: 1, px: 0, py: 0 };
    if (was === 'arsenal') this.restoreGun(); if (was === 'kit' && this.previewLook) { this.previewLook = null; this.applyLook(S.look); }
    if (t === 'arsenal') this.enterArsenal(); if (t === 'kit') { this.m?.face?.set?.('smug', 1.2); this.exprT = 1.5; }
    if (!silent) { sfx('ui_click'); sfx('gun_swap', { vol: 0.25, pitch: 1.3 }); }
    this.syncTab(); this.roKey = ''; this.renderSide(true); this.renderFoot(); this.renderTags(); this.measure();
  }
  previewGun(id) { if (!this.m?.setGun || !id) return; try { this.m.setGun(id); this.heldPreview = id; } catch (e) { console.warn('[loadout] setGun', e); } }
  restoreGun() { const want = this.activeGun(); if (this.heldPreview && this.heldPreview !== want) { try { this.m?.setGun?.(want); } catch {} } this.heldPreview = null; }
  selectWeapon(id, keepSlot) { if (!WEAPONS[id]) return; this.wsel = id; if (!keepSlot) sfx('ui_click', { vol: 0.7 }); sfx('gun_swap', { vol: 0.3 }); this.bench.vyaw = 8.5; this.renderArsenal(); this.previewGun(id); this.m?.squash?.(0.08); }
  equipWeapon(slot, id) {
    if (!setLoadout(slot, id)) { this.nope(); return; } sfx('gun_magin'); sfx('ui_click', { delay: 0.06 }); this.slotSel = slot;
    const act = S.loadout?.slot || 0, activeId = loadoutIds()[act]; try { this.m?.setGun?.(activeId); } catch {} this.heldPreview = activeId === id ? null : this.heldPreview; if (activeId !== id) this.previewGun(id);
    this.m?.face?.set?.('smug', 1.2); this.exprT = 1.4; this.m?.squash?.(0.2); this.renderArsenal();
  }
  buyGun(id) {
    const w = WEAPONS[id]; if (!w?.cost || !canAfford(w.cost) || !buyWeapon(id)) { this.nope(w?.cost); return; }
    sfx('gun_bolt'); sfx('pickup_item', { delay: 0.1 }); sfx('ui_upgrade', { delay: 0.2 }); this.m?.face?.set?.('joy', 1.5); this.exprT = 1.7; this.m?.squash?.(0.3); if (this.m) this.m.flash = 0.6;
    this.renderHead(); this.renderArsenal(); this.benchEl?.classList.add('acq'); this.shake = 0.3;
  }
  nope(cost) {
    sfx('ui_error'); this.m?.face?.set?.('sad', 0.8); this.exprT = 1;
    if (cost) for (const k of MATS) if (cost[k] && have(k) < cost[k]) { const p = this.lcd[k]?.el; p?.classList.remove('short'); void p?.offsetWidth; p?.classList.add('short'); }
  }
  // ---------------- genes
  express(id) {
    const nd = this.rig?.nodes.get(id); if (!nd || this.phase !== 'on') return false;
    if (this.nodeState(id) !== 'ready' || !buyNode(nd.pk, id)) { this.refuse(id, this.nodeState(id)); return false; }
    this.rig.express(id); this.sel = { kind: 'node', id }; this.hoverShown = null; this.kick = { id, t: 0 }; logLine(`${code(id)} ${nd.n.name.toUpperCase()} EXPRESSED`, 'ok');
    sfx('ui_click'); sfx('current_whoosh', { vol: 0.45, pitch: 1.5 }); this.m?.face?.set?.('determined', 1); this.exprT = 1.5;
    this.dirty = true; return true;
  }
  refuse(id, st) {
    this.rig?.refuse(id); sfx('ui_error', { vol: 0.6 }); logLine(`${code(id)} REFUSED: ${{ poor: 'MATERIALS SHORT', lock: 'PRIOR GENE MISSING', own: 'ALREADY EXPRESSED', sealed: 'CLEARANCE II' }[st] || 'NO'}`, 'bad'); this.roKey = null;
    if (st === 'poor') this.nope(this.rig?.nodes.get(id)?.n?.cost); else if (st === 'sealed') sfx('wall_bonk', { vol: 0.4 });
  }
  cue(name) { // rig → sound / camera / model, in sync with its mechanics
    if (name === 'clamp') { sfx('gun_magin', { vol: 0.8 }); this.shake = Math.max(this.shake, 0.12); }
    else if (name === 'fill') { sfx('bubble', { pitch: 0.8, vol: 0.7 }); sfx('splash', { vol: 0.25, pitch: 1.6, delay: 0.1 }); }
    else if (name === 'lit') { sfx('ui_upgrade'); sfx('sparkle', { vol: 0.5, delay: 0.05 }); this.shake = Math.max(this.shake, 0.35); if (this.m) { this.m.flash = 0.6; this.m.squash?.(0.26); this.m.face?.set?.('joy', 1.3); } this.exprT = 1.5; this.renderSide(true); this.renderTags(); this.renderHead(); }
    else if (name === 'unlock') { sfx('hammer_smash', { vol: 0.35, pitch: 1.4 }); sfx('mutation', { vol: 0.5 }); this.shake = Math.max(this.shake, 0.3); this.renderTags(); }
    else if (name === 'seat') sfx('gun_shell_in', { vol: 0.45 });
    else if (name === 'bolt') sfx('gun_shell', { vol: 0.35, pitch: 0.8 + Math.random() * 0.4 });
    else if (name === 'hatch') { sfx('door', { vol: 0.8 }); sfx('alarm', { vol: 0.25 }); this.shake = Math.max(this.shake, 0.5); }
    else if (name === 'hatchDone') { sfx('hammer_smash', { vol: 0.6, pitch: 0.7 }); this.shake = Math.max(this.shake, 0.6); logLine('HATCH CH-II UNBOLTED', 'ok'); S.flags.rigHatch = true; this.rig.pendingHatch = false; this.renderTags(); this.renderSide(true); }
  }
  // ---------------- mutation cartridges
  startCart(id) { const c = this.rig?.carts.get(id); if (!c || !c.owned) return; this.drag = { id, kind: c.kind, from: c.eq, over: null }; c.drag = c.cur.clone(); sfx('gun_magout', { vol: 0.5 }); this.select({ kind: 'cart', id }); if (this.focus.kind !== 'mut') this.setFocus({ kind: 'mut' }, true); }
  dragCart() {
    const D = this.drag, c = D && this.rig?.carts.get(D.id); if (!c) return; const p = this.rig.planePoint(this.ndc(this.mx, this.my), engine.camera, -0.35, _w); if (!p) return;
    c.drag.copy(p); D.over = this.rig.socketAt(p) || null;
  }
  dropCart(cancel) {
    const D = this.drag; if (!D) return; this.drag = null; const c = this.rig?.carts.get(D.id); if (c) c.drag = null;
    if (cancel || !c) { this.rig?.sync(); return; }
    const k = D.over, sl = slots();
    if (k && k.kind === D.kind && k.i < sl[k.kind]) { equip(k.kind, k.i, D.id); logLine(`SOCKET ${SOCK_KEYS[k.kind][k.i]} < ${(MUTATIONS[D.id]?.name || D.id).toUpperCase()}`); sfx('mutation', { vol: 0.6 }); this.m?.squash?.(0.2); this.m?.face?.set?.('smug', 1); this.exprT = 1.3; this.shake = Math.max(this.shake, 0.15); }
    else if (k) sfx('ui_error', { vol: 0.6 });
    else if (D.from >= 0) { S.equipped[D.kind][D.from] = null; bus.emit('equip'); logLine(`SOCKET ${SOCK_KEYS[D.kind][D.from]} EJECTED`); sfx('gun_magout', { vol: 0.6, pitch: 0.8 }); }
    this.rig.sync(); this.renderSide(true); this.renderTags();
  }
  loadCart(id) {
    const d = MUTATIONS[id], sl = slots(), arr = S.equipped?.[d?.type]; if (!d || !arr) return; let i = arr.slice(0, sl[d.type]).findIndex((x) => !x);
    if (i < 0) i = this.sel?.kind === 'socket' && this.sel.sk === d.type ? this.sel.i : 0;
    if (i >= sl[d.type]) { this.nope(); return; } equip(d.type, i, id); logLine(`SOCKET ${SOCK_KEYS[d.type][i]} < ${d.name.toUpperCase()}`); sfx('mutation', { vol: 0.6 }); this.m?.squash?.(0.2); this.rig?.sync(); this.renderSide(true); this.renderTags();
  }
  eject(kind, i) { if (!S.equipped?.[kind]?.[i]) return; S.equipped[kind][i] = null; logLine(`SOCKET ${SOCK_KEYS[kind][i]} EJECTED`); bus.emit('equip'); sfx('gun_magout', { vol: 0.6 }); this.rig?.sync(); this.renderSide(true); this.renderTags(); }

  // ---------------------------------------------------------------- keyboard (event-driven: input.onKey fires on keydown)
  onKey(code, e) {
    if (!this.phase || this.phase === 'out' || !this.dom || e?.ctrlKey || e?.metaKey || e?.altKey) return;
    if (['Tab', 'Escape', 'Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'].includes(code)) e?.preventDefault?.();
    try { this.keys(code); } catch (err) { console.error('[loadout] key', code, err); if (code === 'Tab' || code === 'KeyL' || code === 'Escape') this.close(); }
  }
  keys(code) {
    const hit = (c) => c === code;
    if (hit('Tab') || hit('KeyL')) return this.close();
    if (hit('Escape') || hit('Backspace')) {
      if (this.drag) { this.dropCart(true); return; }
      if (this.tab !== 'tree') { this.setTab('tree'); return; }
      if (this.sel) { this.sel = null; this.renderSide(true); sfx('ui_back', { vol: 0.5 }); return; }
      if (this.focus.kind !== 'overview') { this.setFocus({ kind: 'overview' }, true); sfx('ui_back', { vol: 0.5 }); return; }
      return this.close();
    }
    if (this.phase !== 'on') return;
    if (hit('Digit1')) return this.setTab('tree'); if (hit('Digit2')) return this.setTab('arsenal'); if (hit('Digit3')) return this.setTab('kit');
    const dx = (hit('KeyD') || hit('ArrowRight')) - (hit('KeyA') || hit('ArrowLeft')), dy = (hit('KeyS') || hit('ArrowDown')) - (hit('KeyW') || hit('ArrowUp')), go = hit('Enter') || hit('Space');
    if (this.tab === 'arsenal') {
      if (dx || dy) { const i = WEAPON_ORDER.indexOf(this.wsel), s = dx || dy; this.selectWeapon(WEAPON_ORDER[(i + s + WEAPON_ORDER.length) % WEAPON_ORDER.length]); }
      if (hit('KeyQ') || hit('KeyE')) { this.slotSel = hit('KeyQ') ? 'primary' : 'secondary'; const id = S.loadout?.[this.slotSel]; if (id) this.selectWeapon(id, true); else this.renderArsenal(); sfx('ui_click', { vol: 0.6 }); }
      if (go) { const w = WEAPONS[this.wsel]; if (!ownsGun(w.id)) this.buyGun(w.id); else if (S.loadout?.[this.slotSel] !== w.id) this.equipWeapon(this.slotSel, w.id); }
      return;
    }
    if (this.tab === 'kit') {
      if (dy) { const i = GEAR_KEYS.indexOf(this.kitKey); this.kitKey = GEAR_KEYS[(i + dy + GEAR_KEYS.length) % GEAR_KEYS.length]; sfx('ui_tick', { vol: 0.4 }); this.renderKit(); }
      if (dx) { const L = GEAR[this.kitKey], i = L.findIndex((o) => o.id === S.look?.[this.kitKey]), o = L[(i + dx + L.length) % L.length]; if (setLook(this.kitKey, o.id)) { this.applyLook(S.look); sfx('bubble', { pitch: 1.3 }); this.m?.squash?.(0.12); this.renderKit(); } }
      return;
    }
    if (hit('KeyF')) { this.setFocus({ kind: 'overview' }, true); return; }
    if (hit('KeyQ') || hit('KeyE')) {
      const L = BAYS.filter((b) => !(b.ch2 && this.rig?.hatchState !== 'open')).map((b) => b.pk), cur = this.focus.kind === 'bay' ? L.indexOf(this.focus.pk) : -1, s = hit('KeyE') ? 1 : -1, pk = L[(cur + s + L.length + (cur < 0 && s < 0 ? 1 : 0)) % L.length];
      const ns = this.rig.bays.get(pk)?.nodes, pickN = ns?.find((x) => this.nodeState(x.id) === 'ready') || ns?.find((x) => this.nodeState(x.id) !== 'own') || ns?.[0];
      this.setFocus({ kind: 'bay', pk }, true); if (pickN) this.select({ kind: 'node', id: pickN.id }); sfx('ui_click', { vol: 0.5 }); return;
    }
    if (dx || dy) { this.navigate(dx, dy); return; }
    if (go) {
      const s = this.sel; if (!s) { this.navigate(0, 0); return; }
      if (s.kind === 'node') this.express(s.id);
      else if (s.kind === 'cart') { const c = this.rig.carts.get(s.id); if (c?.eq >= 0) this.eject(c.kind, c.eq); else this.loadCart(s.id); }
      else if (s.kind === 'socket') this.eject(s.sk, s.i);
    }
  }
  navigate(dx, dy) { // spatial: nearest visible gene / socket / cartridge in the pressed screen direction
    const cam = engine.camera, W = innerWidth, H = innerHeight, list = [], P = (v) => { v.project(cam); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z: v.z }; };
    for (const nd of this.rig.nodes.values()) if (!nd.sealed) list.push({ t: { kind: 'node', id: nd.id }, p: P(this.rig.nodeCentre(nd.id, V3())) });
    for (const k of this.rig.socks) list.push({ t: { kind: 'socket', sk: k.kind, i: k.i }, p: P(this.rig.socketCentre(k.kind, k.i, V3())) });
    for (const c of this.rig.carts.values()) if (c.owned && c.eq < 0) list.push({ t: { kind: 'cart', id: c.id }, p: P(this.rig.cartCentre(c.id, V3())) });
    const curK = this.sel ? tkey(this.sel) : null, cur = list.find((x) => tkey(x.t) === curK);
    const A = this.area || { l: 0, r: W, t: 0, b: H }, o = cur ? cur.p : { x: (A.l + A.r) / 2, y: (A.t + A.b) / 2 };
    let best = null, bs = Infinity;
    for (const x of list) {
      if (x === cur || x.p.z > 1) continue; const vx = x.p.x - o.x, vy = x.p.y - o.y, d = Math.hypot(vx, vy) || 1e-3;
      let s; if (!dx && !dy) s = d; else { const along = vx * dx + vy * dy; if (along <= 4) continue; s = along + Math.abs(vx * dy - vy * dx) * 2.2; }
      if (s < bs) { bs = s; best = x; }
    }
    if (!best) { sfx('ui_tick', { vol: 0.2, pitch: 0.6 }); return; }
    sfx('ui_tick', { vol: 0.4 }); this.select(best.t);
    if (best.t.kind === 'node') { const nd = this.rig.nodes.get(best.t.id); if (this.focus.kind !== 'bay' || this.focus.pk !== nd.pk) this.setFocus({ kind: 'bay', pk: nd.pk }, true); const st = this.nodeState(nd.id); this.rig.sendPackets(nd.path, { col: st === 'own' ? nd.bay.fluid : '#f2c552', n: 3, speed: 7, tag: 'hover' }); }
    else if (this.focus.kind !== 'mut') this.setFocus({ kind: 'mut' }, true);
  }

  // ---------------------------------------------------------------- per frame
  tick(raw) {
    if (!this.phase) return; const dt = Math.min(raw || 1 / 60, 1 / 20), now = performance.now(), wdt = clamp((now - (this.wall || now)) / 1000, 0, 0.25); this.wall = now;
    this.t += dt; this.pt += Math.max(dt, wdt); const g = this.g;
    if (!g || g !== this.ui.game || !this.P || this.P !== g.player) { this.finish(); return; }
    // timeline (wall clock, so slow frames never stall it): dolly → feed switch → the rig assembles; the reverse on close
    if (this.phase === 'in') {
      this.applyLab(clamp(this.pt / SWAP_IN)); if (this.pt >= SWAP_IN - 0.07 && !this.blinked) { this.blinked = true; this.blink(); }
      if (this.pt >= SWAP_IN && !this.swapped) this.hideWorld();
      this.A = clamp((this.pt - SWAP_IN) / (IN_T - SWAP_IN));
      if (this.pt >= IN_T) { this.phase = 'on'; this.A = 1; this.blinked = false; this.dom.classList.add('ready'); if (this.rig.pendingHatch) this.hatchT = 0.3; }
    } else if (this.phase === 'out') {
      this.A = Math.min(this.A0, 1 - clamp(this.pt / SWAP_OUT)); if (this.pt >= SWAP_OUT - 0.07 && !this.blinked) { this.blinked = true; this.blink(); }
      if (this.pt >= SWAP_OUT) { if (this.swapped) this.showWorld(); this.applyLab(Math.min(this.labK, 1 - clamp((this.pt - SWAP_OUT) / 0.3))); }
    }
    if (this.phase === 'on' && this.hatchT > 0 && (this.hatchT -= dt) <= 0 && this.rig.openHatch()) this.setFocus({ kind: 'overview' });
    if (this.dirty) { this.dirty = false; this.rig?.sync(); this.renderHead(); this.renderTags(); if (this.phase !== 'out') this.renderSide(true); }
    this.lcdTick(dt); this.hoverTick(dt); this.camTick(dt); this.poseTick(dt);
    if (this.rig) this.rig.update(dt, { t: this.t, A: this.A, dim: this.tab === 'tree' || this.phase === 'out' ? 0 : 1, hover: this.hover, sel: this.sel, dragCart: this.drag?.id, dropSock: this.drag?.over || null });
    if (this.tab === 'arsenal') this.benchTick(dt);
    if (this.phase === 'out') { let err = 0; for (const k of ['fx', 'fy', 'yaw', 'pitch', 'ld', 'nx', 'ny']) err = Math.max(err, Math.abs(this.cam[k] - this.cam0[k])); if ((this.pt > SWAP_OUT + 0.3 && err < 0.004) || this.pt >= OUT_T) this.finish(); }
  }
  blink() { const s = this.shut; if (!s) return; s.classList.remove('on'); void s.offsetWidth; s.classList.add('on'); sfx('ui_tick', { vol: 0.5, pitch: 0.5 }); }
  hoverTick(dt) {
    if (this.tab !== 'tree' || this.phase !== 'on' || !this.rig) { if (this.hover) { this.hover = null; this.setCursor(null); } return; }
    let h = this.forceHover || null;
    if (!h && this.overStage && !this.press && this.mx != null) h = this.rig.pick(this.ndc(this.mx, this.my), engine.camera);
    if (this.drag) h = null;
    if (tkey(h) !== tkey(this.hover)) {
      this.hover = h; if (!this.press) this.setCursor(h ? 'hot' : null);
      if (h) { this.hoverShown = h; this.hoverClearT = 0; if (this.t - this.lastSfx > 0.05) { this.lastSfx = this.t; sfx('ui_hover', { vol: h.kind === 'node' ? 0.3 : 0.2, pitch: h.kind === 'node' ? 1 : 1.2 }); } }
      if (h?.kind === 'node') { const nd = this.rig.nodes.get(h.id), st = this.nodeState(h.id); this.rig.sendPackets(nd.path, { col: st === 'own' ? nd.bay.fluid : st === 'ready' ? '#f2c552' : st === 'poor' ? '#d8452e' : '#8d9396', n: 3, speed: 7, tag: 'hover' }); if (st === 'ready') { this.m?.face?.set?.('smug', 0.8); this.exprT = 1; } }
      else this.rig.clearPackets('hover');
    }
    if (!h && this.hoverShown) { this.hoverClearT += dt; if (this.hoverClearT > 0.18) this.hoverShown = null; }
    this.renderSide();
  }
  lcdTick(dt) { // mechanical counters roll toward their value
    for (const k of MATS) {
      const L = this.lcd?.[k]; if (!L) continue; const v = Math.min(99999, have(k)); if (L.shown === v) continue; const d = v - L.shown, step = Math.max(1, Math.ceil(Math.abs(d) * Math.min(1, dt * 9))); L.shown += Math.sign(d) * Math.min(Math.abs(d), step);
      const s = String(L.shown); if (L.b.textContent !== s) { L.b.textContent = s; if (d < 0 && Math.floor(this.t * 30) % 3 === 0) sfx('ui_tick', { vol: 0.12, pitch: 1.8 }); }
    }
  }
  focusBox() { // rig-local box the camera fits into the free screen area
    const f = this.focus, b = f.kind === 'bay' ? this.rig?.bayBox(f.pk) : null;
    if (f.kind === 'bay' && b) { const s = BAY[f.pk].side; if (!s) return { x0: -2.5, x1: 2.5, y0: -3.9, y1: -1.15 }; return { x0: s < 0 ? -6.4 : 0.85, x1: s < 0 ? -0.85 : 6.4, y0: b.y0 - 0.3, y1: b.y1 + 0.3 }; }
    if (f.kind === 'mut') return { x0: -5.05, x1: 5.05, y0: -5.5, y1: -2.0 };
    if (f.kind === 'kit') return { x0: -1.5, x1: 1.5, y0: -1.3, y1: 1.6 };
    if (f.kind === 'arsenal') return { x0: -1.3, x1: 2.6, y0: -1.4, y1: 1.4 };
    return RIG_BOX;
  }
  focusView() {
    const f = this.focus; if (f.kind === 'bay') { const s = BAY[f.pk]?.side || 0; return { yaw: s * 0.14, pitch: s ? 0.05 : 0.16 }; }
    if (f.kind === 'mut') return { yaw: 0, pitch: 0.2 }; if (f.kind === 'kit') return { yaw: 0.4, pitch: 0.1 }; if (f.kind === 'arsenal') return { yaw: 0.32, pitch: 0.06 }; return { yaw: 0, pitch: 0.06 };
  }
  camTick(dt) {
    const c = this.cam, out = this.phase === 'out', P = this.P, U = this.rig?.U || 1, v = this.view;
    let T;
    if (out && this.pt >= SWAP_OUT) T = this.cam0;
    else {
      const B = this.focusBox(), V = this.focusView(), A = this.area || { l: 0, r: innerWidth, t: 0, b: innerHeight }, W = innerWidth, H = innerHeight;
      let cx = (B.x0 + B.x1) / 2 + v.px, cy = (B.y0 + B.y1) / 2 + v.py; const bw = (B.x1 - B.x0) * U, bh = (B.y1 - B.y0) * U;
      const th = Math.tan((engine.camera.fov * Math.PI) / 360), fw = Math.max(0.2, (A.r - A.l) / W), fh = Math.max(0.2, (A.b - A.t) / H), asp = W / H;
      const dist = Math.max(bw / (2 * th * asp * fw), bh / (2 * th * fh)) * 1.06 + (this.focus.kind === 'overview' ? 0.9 : 0.6), m = input.mouse || {}, t = this.t;
      if (this.tab === 'tree') { // keep the board filling the free area: never frame the void past its edges
        const dB = dist * v.zoom + 1.1 * U, vw = (dB * th * asp * fw) / U, vh = (dB * th * fh) / U, R = RIG_BOX, pad = 0.25;
        const fit = (c, h, lo, hi) => (hi - lo <= 2 * h ? (lo + hi) / 2 : clamp(c, lo + h, hi - h));
        cx = fit(cx, vw, R.x0 - pad, R.x1 + pad); cy = fit(cy, vh, R.y0 - pad, R.y1 + pad);
        if (this.phase === 'on') { v.px = cx - (B.x0 + B.x1) / 2; v.py = cy - (B.y0 + B.y1) / 2; } // pan can't wind up past the stop
      }
      const sway = Math.sin(t * 0.31) * 0.012 + Math.sin(t * 0.13 + 1) * 0.008, mx = this.phase === 'on' ? clamp(m.nx || 0, -1, 1) * 0.018 : 0, my = this.phase === 'on' ? clamp(m.ny || 0, -1, 1) * 0.012 : 0;
      T = { fx: P.x + cx * U, fy: P.y + cy * U, fz: -0.6 * U, yaw: V.yaw + v.yaw + sway + mx, pitch: V.pitch + v.pitch + my, ld: Math.log(dist * v.zoom), nx: (((A.l + A.r) / 2) / W) * 2 - 1, ny: -((((A.t + A.b) / 2) / H) * 2 - 1) };
    }
    const ST = out ? 0.22 : this.phase === 'in' ? 0.3 : 0.32;
    for (const k of ['fx', 'fy', 'fz', 'yaw', 'pitch', 'ld', 'nx', 'ny']) c[k] = smoothDamp(c[k], T[k], this.vel, k, k === 'nx' || k === 'ny' ? ST * 0.8 : ST, dt);
    const d = Math.exp(c.ld), cp = Math.cos(c.pitch), F = _c.set(c.fx, c.fy, c.fz), cam = engine.camera;
    const pos = _v.set(F.x + Math.sin(c.yaw) * cp * d, F.y + Math.sin(c.pitch) * d, F.z + Math.cos(c.yaw) * cp * d);
    const fwd = _w.copy(F).sub(pos).normalize(), right = _r.crossVectors(fwd, _u.set(0, 1, 0)).normalize(), up = _u.crossVectors(right, fwd);
    const th = Math.tan((cam.fov * Math.PI) / 360), sx = -c.nx * d * th * cam.aspect, sy = -c.ny * d * th;
    pos.addScaledVector(right, sx).addScaledVector(up, sy); // shift the whole camera (a lens shift), not its aim: no keystone
    // mechanical shake (own noise: the engine's trauma runs on game time, which is frozen) + a nudge toward the gene being expressed
    this.shake = Math.max(0, this.shake - dt * 2.2); const s2 = this.shake * this.shake * 0.05 * (d / 12), tt = this.t * 31;
    const ox = (Math.sin(tt * 1.3) + Math.sin(tt * 2.9)) * s2, oy = (Math.sin(tt * 1.7 + 2) + Math.sin(tt * 3.3)) * s2; pos.x += ox; pos.y += oy;
    if (this.kick) { this.kick.t += dt; const k = this.kick.t < 0.12 ? this.kick.t / 0.12 : Math.max(0, 1 - (this.kick.t - 0.12) / 0.5), nc = this.rig?.nodeCentre(this.kick.id, V3()); if (nc) pos.lerp(nc, 0.04 * k); if (this.kick.t > 0.7) this.kick = null; }
    engine.rig.override = { x: pos.x, y: pos.y, z: pos.z, lx: F.x + right.x * sx + up.x * sy + ox * 0.5, ly: F.y + right.y * sx + up.y * sy + oy * 0.5, lz: F.z + right.z * sx + up.z * sy, focus: F.clone() };
  }
  poseTick(dt) { // the specimen watches whatever you point at
    const m = this.m; if (!m) return; const P = this.P, out = this.phase === 'out', R = P.R || 0.55;
    let ax = 0.3, ay = -0.1; const h = this.hover || this.sel;
    if (!out && this.tab === 'tree' && h && this.rig) { const p = h.kind === 'node' ? this.rig.nodeCentre(h.id, _w) : h.kind === 'socket' ? this.rig.socketCentre(h.sk, h.i, _w) : h.kind === 'cart' ? this.rig.cartCentre(h.id, _w) : null; if (p) { ax = clamp((p.x - P.x) / (R * 6), -1, 1); ay = clamp((p.y - P.y) / (R * 6), -1, 1); } }
    if (this.tab === 'arsenal' && !out) { ax = 0.95; ay = 0.15; }
    try { m.aim?.(0.99, this.tab === 'arsenal' ? 0.22 : 0.1); } catch {}
    if ((this.exprT -= dt) <= 0 && !out) { this.exprT = 99; m.face?.set?.(this.tab === 'kit' ? 'smug' : 'neutral'); }
    if ((this.puffT -= dt) <= 0) { this.puffT = 2.6 + Math.random() * 1.4; m.squash?.(0.06, Math.PI / 2); }
    try { m.update(dt, { vx: 0, vy: 0, aimX: ax, aimY: ay }); } catch (e) { if (!this.warned) { this.warned = true; console.warn('[loadout] model.update', e); } }
  }
  benchTick(dt) {
    const B = this.bench, c = this.benchC; if (!c || B.dead || !this.benchEl?.isConnected) return;
    if (!B.drag) { if (Math.abs(B.vyaw) > 0.4) { B.yaw += B.vyaw * dt; B.vyaw = damp(B.vyaw, 0, 1.5, dt); } else { B.vyaw = 0; const tgt = -0.32 + Math.sin(this.t * 0.55) * 0.42, w = B.yaw - tgt; B.yaw = damp(tgt + w - TAU * Math.round(w / TAU), tgt, 2.4, dt); } }
    const r = this.benchEl.getBoundingClientRect(), px = artPx(), W = Math.max(48, Math.floor(r.width / px)), H = Math.max(20, Math.floor(r.height / px));
    if (!B.load(this.wsel)) return; const sw = W * px + 'px', sh = H * px + 'px'; if (c.style.width !== sw) { c.style.width = sw; c.style.height = sh; }
    B.render(c, W, H, B.yaw, B.pitch + Math.sin(this.t * 0.9) * 0.05);
  }
  late() {
    if (!this.phase || !this.dom || !this.rig || !this.tagEls) return; const cam = engine.camera; cam.updateMatrixWorld(); this.rig.root.updateMatrixWorld(true);
    const W = innerWidth, H = innerHeight, A = this.area || { l: 0, r: W, t: 0, b: H }, on = this.tab === 'tree' && this.A > 0.8 && this.phase !== 'out';
    const proj = (v) => { if (!v) return null; v.project(cam); return v.z < 1 ? { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H } : null; };
    const px = artPx(), snap = (n) => Math.round(n / px) * px;
    for (const t of this.tagEls) {
      let p = null, show = on;
      if (show) {
        if (t.kind === 'bay') { const r = this.rig.bays.get(t.pk); show = !t.hide; if (show && r) p = proj(this.rig.toWorld(r.label, _v)); }
        else if (t.kind === 'sock') { const f = this.focus; show = f.kind === 'mut' || (f.kind === 'bay' && f.pk === 'nucleus'); if (show) p = proj(this.rig.socketTag(t.sk, t.i, _v)); } // key hints only when zoomed: they crowd the overview
        else if (t.kind === 'rack') { const l = this.rig.labels['rack_' + t.rk]; if (l) p = proj(this.rig.toWorld(l, _v)); }
        else if (t.kind === 'sockhd') { const f = this.focus; show = !(f.kind === 'mut' || (f.kind === 'bay' && f.pk === 'nucleus')); if (show) p = proj(this.rig.toWorld(_w.set(0, -5.36, Z_BOARD + 0.1), _v)); } // zoomed: the key hints take this row
        else if (t.kind === 'hov') {
          const h = this.hover?.kind === 'node' ? this.hover : this.sel?.kind === 'node' ? this.sel : null, nd = h && this.rig.nodes.get(h.id);
          show = !!nd && !nd.sealed;
          if (show) { const st = this.nodeState(nd.id), html = `<b>${esc(nd.n.name).toUpperCase()}</b><em class="s-${st}">${{ own: 'EXPRESSED', ready: 'CLICK TO EXPRESS', poor: 'NEED MATERIALS', lock: 'LOCKED' }[st] || ''}</em>`; if (t.html !== html) { t.html = html; t.e.innerHTML = html; } p = proj(this.rig.nodeTag(nd.id, _v)); }
        }
      }
      const vis = !!(show && p && p.x > A.l - 60 && p.x < A.r + 60 && p.y > A.t - 10 && p.y < A.b + 10);
      if (vis !== t.vis) { t.vis = vis; t.e.style.visibility = vis ? 'visible' : 'hidden'; }
      if (vis) { const x = snap(p.x), y = snap(p.y); if (x !== t.x || y !== t.y) { t.x = x; t.y = y; t.e.style.transform = `translate(${x}px,${y}px)`; } }
    }
  }
}
if (typeof window !== 'undefined') window.__LoadoutScreen = LoadoutScreen;
