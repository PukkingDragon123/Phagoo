// LOADOUT — click yourself (or press L) out of combat: time stops, the camera dollies onto PHAGOO in a slow 3/4 orbit,
// the world sinks into violet fog and a pixel "specimen scan" maps every cell part with callouts. Pick a part to MUTATE it
// (genome nodes, gene slots, linked mutations) or TWEAK its kit (helmet, camo, vest, gloves, war paint, membrane tint) with a
// live preview on the model. The ARSENAL tab is a quartermaster screen: slot cards, a spinning low-poly gun bench with
// magazine / muzzle callouts, stat bars with slot comparison, a round-by-round magazine readout and the weapon rack.
// DOM = notched double-bordered pixel frames (9-slice SVG), theme.css fonts + .t3d text. Owner: LOADOUT agent.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIcon, ICONS } from './icons3d.js';
import { S, bus, slots, stats, buyNode, canAfford, equip, expFor } from '../game/state.js';
import { PARTS, MUTATIONS } from '../game/data.js';
import { WEAPONS, WEAPON_ORDER, weaponBars, GEAR, gearOpt, ammoOf, loadoutIds, setLoadout, buyWeapon, setLook, owned as ownsGun } from '../game/arsenal.js';
import { buildGun } from '../gfx/guns.js';
import { clamp, damp, lerp, TAU } from '../core/math.js';
import audio from '../audio/audio.js';
import './loadout.css';

// ================================================================ data
// every hotspot: name, codename, colour (.t3d variant + hex), PARTS key (MUTATE), GEAR keys (TWEAK), camera preset
const PART = {
  helmet: { name: 'HELMET', sub: 'HEADGEAR', code: 'KIT-01', t3d: 'olive', col: '#b8c860', tweak: ['helmet', 'camo'], view: { yaw: 0.3, pitch: 0.34, d: 4.4 }, side: -1 },
  face: { name: 'WAR PAINT', sub: 'MORALE OFFICE', code: 'KIT-02', t3d: 'blood', col: '#ff5a6a', tweak: ['paint'], view: { yaw: 0.16, pitch: 0.08, d: 3.9 }, side: 1, expr: 'smug' },
  nucleus: { name: 'NUCLEUS', sub: 'COMMAND CORE', code: 'CHR-01', t3d: 'violet', col: '#a77bff', part: 'nucleus', icon: 'part_nucleus', slots: true, view: { yaw: 0.42, pitch: 0.06, d: 4.3 }, side: 1, expr: 'determined' },
  membrane: { name: 'MEMBRANE', sub: 'OUTER HULL', code: 'CHR-02', t3d: 'pink', col: '#ff6b9a', part: 'membrane', icon: 'part_membrane', alt: ['thick_membrane'], tweak: ['tint'], view: { yaw: -0.2, pitch: 0.14, d: 4.6 }, side: -1 },
  granules: { name: 'GRANULES', sub: 'MUNITIONS SACS', code: 'CHR-07', t3d: 'pink', col: '#ff5ad8', part: 'granules', icon: 'part_granules', ch2: true, view: { yaw: 0.5, pitch: 0.12, d: 4 }, side: -1 },
  mito: { name: 'MITOCHONDRIA', sub: 'POWER PLANT', code: 'CHR-09', t3d: 'gold', col: '#ff7a52', part: 'mito', icon: 'part_mito', ch2: true, view: { yaw: -0.1, pitch: 0.04, d: 4 }, side: -1 },
  lysosome: { name: 'LYSOSOME', sub: 'ACID STORE', code: 'CHR-08', t3d: 'lime', col: '#c8f04a', part: 'lysosome', icon: 'part_lysosome', ch2: true, view: { yaw: 0.55, pitch: 0, d: 4 }, side: 1 },
  vest: { name: 'VEST', sub: 'BODY ARMOR', code: 'KIT-03', t3d: 'olive', col: '#c8b47a', tweak: ['vest', 'camo'], view: { yaw: 0.36, pitch: -0.04, d: 4.4 }, side: 1 },
  stomach: { name: 'VACUOLE', sub: 'MESS HALL', code: 'CHR-05', t3d: 'lime', col: '#6fe36a', part: 'stomach', icon: 'part_stomach', alt: ['engulf'], view: { yaw: 0.3, pitch: -0.06, d: 4.1 }, side: 1, expr: 'yum' },
  arms: { name: 'PSEUDOPODS', sub: 'FLOATING FISTS', code: 'CHR-03', t3d: 'gold', col: '#ffa53a', part: 'arms', icon: 'part_arms', alt: ['punch'], tweak: ['gloves'], view: { yaw: -0.3, pitch: 0.02, d: 4.8 }, side: -1, expr: 'angry' },
  shield: { name: 'SHIELD', sub: 'DEFENSE ARRAY', code: 'CHR-04', t3d: 'cyan', col: '#41c8ff', part: 'shield', icon: 'part_shield', alt: ['shield'], view: { yaw: 0.62, pitch: 0.04, d: 4.6 }, side: 1 },
  flagella: { name: 'FLAGELLA', sub: 'PROPULSION', code: 'CHR-06', t3d: 'gold', col: '#ffe14a', part: 'flagella', icon: 'part_flagella', alt: ['swim_boost', 'flagella_boost'], view: { yaw: -0.62, pitch: 0.06, d: 4.6 }, side: -1 },
  gun: { name: 'ARSENAL', sub: 'SMALL ARMS', code: 'KIT-04', t3d: 'cyan', col: '#36e6ff', arsenal: true, side: 1 },
};
const ORDER = ['helmet', 'face', 'nucleus', 'membrane', 'granules', 'mito', 'lysosome', 'vest', 'stomach', 'arms', 'shield', 'flagella', 'gun'];
const BODY_ORDER = ORDER.filter((k) => k !== 'gun');
// body-local fallback anchors (unit = R) used until / unless the model exposes partAnchors
const FALLBACK = { nucleus: [0.02, -0.3, 0.42], membrane: [-0.8, 0.5, 0.3], granules: [-0.42, 0.18, 0.72], mito: [-0.55, -0.32, 0.62], lysosome: [0.5, -0.12, 0.74], stomach: [0.18, -0.62, 0.62],
  flagella: [-1.05, -0.3, -0.25], arms: [-1.65, -0.55, 0.35], shield: [1.15, 0.18, 0.4], helmet: [0, 1.02, 0.12], gun: [1.55, -0.5, 0.45], face: [0.08, 0.22, 0.97], vest: [-0.05, -0.62, 0.82] };
const MUT_REL = { membrane: ['thick_membrane', 'sticky_membrane', 'regen'], arms: ['crab_claw', 'chain_combo', 'bulk_up', 'iron_fist'], flagella: ['flagella_boost', 'corkscrew_drill', 'mite_pounce'],
  stomach: ['glucose_sense'], lysosome: ['acid_blood', 'poison_spit'], granules: ['poison_spit', 'spore_cloud', 'phage_swarm', 'toxic_cyclone'], mito: ['regen', 'bulk_up'], shield: ['thick_membrane'] };
// genome.js NODE_ICON (keeps the two screens visually in sync)
const NODE_ICON = { mem1: 'part_membrane', mem2: 'thick_membrane', mem3: 'lipid', mem4: 'regen', arm1: 'punch', arm2: 'stretch_punch', arm3: 'chain_combo', arm4: 'part_arms', sh1: 'shield', sh2: 'part_shield', sh3: 'shield', st1: 'enzyme', st2: 'engulf', st3: 'part_stomach', nu1: 'part_nucleus', nu2: 'part_nucleus', nu3: 'part_nucleus', nu4: 'part_nucleus', nu5: 'part_nucleus', fl1: 'part_flagella', fl2: 'spin_push', fl3: 'swim_boost' };
const GEAR_NAME = { helmet: 'HEADGEAR', camo: 'CAMO PATTERN', vest: 'CARRIER', gloves: 'GLOVES', paint: 'WAR PAINT', tint: 'MEMBRANE TINT' };
const MATS = ['glucose', 'protein', 'lipid', 'enzyme'];
const MAT_COL = { glucose: '#ffd23f', protein: '#ff7aa8', lipid: '#ffb84a', enzyme: '#9dff5a' };
const KEYS = { active: ['Q', '2', '3'], passive: ['I', 'II', 'III'] };
const TYPE_COL = { active: '#ff5a7a', passive: '#4fd8ff' };
const RANKS = [[1, 'RECRUIT', 'RCT', 0], [2, 'PRIVATE', 'PVT', 1], [3, 'PRIVATE 1ST CLASS', 'PFC', 2], [4, 'CORPORAL', 'CPL', 3], [6, 'SERGEANT', 'SGT', 4], [8, 'STAFF SERGEANT', 'SSG', 5],
  [10, 'LIEUTENANT', 'LT', 6], [13, 'CAPTAIN', 'CPT', 7], [16, 'MAJOR', 'MAJ', 8], [20, 'COLONEL', 'COL', 9], [25, 'GENERAL', 'GEN', 10]];
const FIRE = { auto: 'FULL-AUTO', semi: 'SEMI-AUTO', pump: 'PUMP-ACTION' };
const STAT_FMT = { DAMAGE: (w) => (w.pellets > 1 ? `${w.pellets}<u>x</u>${w.dmg}` : `${w.dmg}`), 'FIRE RATE': (w) => `${w.rpm}`, MAGAZINE: (w) => `${w.mag}`, RELOAD: (w) => `${w.reload}<u>S</u>`, RANGE: (w) => `${w.range}<u>M</u>`, DPS: (w) => `${Math.round((w.dmg * w.pellets * w.rpm) / 60)}` };
const IN_T = 1.05, OUT_T = 0.75;

// ================================================================ tiny utils
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const have = (k) => Math.floor(k === 'glucose' ? S.glucose || 0 : S.mats?.[k] || 0);
const nice = (n) => { n = Math.floor(n || 0); return n >= 100000 ? Math.round(n / 1000) + 'K' : n >= 10000 ? (n / 1000).toFixed(1) + 'K' : String(n); };
const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0').slice(-6);
const rgb = (h) => { const n = parseInt(String(h).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const mix = (a, b, k) => { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
const lvOf = (id) => S.mutations?.[id]?.lv || 0;
const ch2Open = () => !!(S.flags?.ch2 || S.flags?.boss1 || (S.chapter || 0) >= 2);
const classified = (k) => !!PART[k]?.ch2 && !ch2Open() && !(PARTS[PART[k].part]?.nodes || []).some((n) => S.nodes?.[n.id]);
const rankOf = (lv) => { let r = RANKS[0]; for (const x of RANKS) if (lv >= x[0]) r = x; return r; };
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
function smoothDamp(c, t, vel, k, T, dt) { // critically damped (Unity SmoothDamp) — gives the camera its ease-in-out
  const w = 2 / Math.max(1e-4, T), x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), ch = c - t, tmp = ((vel[k] || 0) + w * ch) * dt;
  vel[k] = ((vel[k] || 0) - w * tmp) * e; let o = t + (ch + tmp) * e; if (t - c > 0 === o > t) { o = t; vel[k] = (o - t) / Math.max(dt, 1e-5); } return o;
}
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };

// ================================================================ pixel art (string sprites → crisp data URLs)
const _spr = new Map();
function spriteURL(key, rows, pal) {
  if (_spr.has(key)) return _spr.get(key);
  const W = Math.max(...rows.map((r) => r.length)), c = cv(W, rows.length), g = c.getContext('2d');
  rows.forEach((r, y) => [...r].forEach((ch, x) => { const col = pal[ch]; if (!col || ch === '.') return; g.fillStyle = col; g.fillRect(x, y, 1, 1); }));
  const u = c.toDataURL(); _spr.set(key, u); return u;
}
function canvasURL(key, w, h, draw) { if (_spr.has(key)) return _spr.get(key); const c = cv(w, h), g = c.getContext('2d'); draw(g, w, h); const u = c.toDataURL(); _spr.set(key, u); return u; }
const INK = '#0b0614';
const ARROW = () => spriteURL('arrow', ['....kk.....', '...kwk.....', '..kwwkkkkkk', '.kwwwwwwwwk', 'kwwwwwwwwwk', '.kwwwwwwwwk', '..kwwkkkkkk', '...kwk.....', '....kk.....'], { k: INK, w: '#fff7ec' });
const camoPal = (id) => { const c = gearOpt('camo', id).colors.map(hex); return { k: INK, a: c[0], b: c[1], c: c[2] || mix(c[0], '#ffffff', 0.3), d: c[3] || c[1] }; };
const HELMET_SPR = {
  helmet: ['................', '......kkkk......', '....kkaacakk....', '...kaacaaabaak..', '..kaaaaabaaaaak.', '..kabaaaaaacaak.', '.kaaaacaaaaaaak.', 'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbbk', '.kkkkkkkkkkkkkk.', '....ks....sk....', '.....kk..kk.....'],
  goggles: ['................', '......kkkk......', '....kkaacakk....', '...kaacaaabaak..', '..kkkkkkkkkkkkk.', '.kggwgkmmkggwgk.', '.kgggggkkgggggk.', 'kkkkkkkkkkkkkkkk', 'kbbbbbbbbbbbbbbk', '.kkkkkkkkkkkkkk.', '....ks....sk....', '.....kk..kk.....'],
  beret: ['................', '................', '.........kkkk...', '.....kkkkrrrrk..', '...kkrrrrrrrrrk.', '..krrrrrrrrrrrrk', '.krrrrrrrryyrrk.', '.krrrrrrrryyrk..', '..kmmmmmmmmmmk..', '..kkkkkkkkkkkk..', '................', '................'],
  cap: ['................', '................', '....kkkkkkkk....', '...kaacaaabak...', '...kabaaacaak...', '...kaaaaaaaaak..', '...kbbbbbbbbbk..', '...kkkkkkkkkkkkk', '..........kbbbbk', '...........kkkk.', '................', '................'],
  bandana: ['................', '................', '................', '.....kkkkkk.....', '...kkaacaaakk...', '..kaabaaaacaak..', '..kcccccccccck..', 'kkkkkkkkkkkkkkk.', 'kaak............', '.kaak...........', '..kk............', '................'],
  none: ['................', '................', '.....k.k.k.k....', '...k.........k..', '................', '..k...r...r....k', '.......r.r......', '..k.....r......k', '.......r.r......', '......r...r.....', '................', '..k.k.k.k.k.k.k.'],
};
const VEST_SPR = {
  vest: ['..kkk....kkk..', '..kak....kak..', '.kkaakkkkaakk.', '.kaaacaabaaak.', '.kaabaaaaacak.', '.kkkkkkkkkkkk.', '.kbbkbbkbbkbk.', '.kbbkbbkbbkbk.', '.kkkkkkkkkkkk.', '.kaacaaaabaak.', '.kkkkkkkkkkkk.'],
  bandolier: ['..........kk..', '.........kssk.', '........ksyk..', '.......ksyk...', '......ksyk....', '.....ksyk.....', '....ksyk......', '...ksyk.......', '..ksyk........', '.ksk..........', '.kk...........'],
  harness: ['..kk......kk..', '..ksk....ksk..', '..ksk....ksk..', '..ksk....ksk..', '..kskkkkkksk..', '..ksmssssmsk..', '..kskkkkkksk..', '..ksk....ksk..', '..ksk....ksk..', '..kkk....kkk..', '..............'],
  none: ['..k.k....k.k..', '..............', '.k..........k.', '..............', '.k....r..r..k.', '.......rr.....', '.k.....rr...k.', '......r..r....', '.k..........k.', '..............', '.k.k.k.k.k.k..'],
};
const GLOVE_SPR = ['..kkkkkkkkk...', '.kllllcccccdk.', '.klcccccccccdk', '.kccccccccccdk', 'kkkkkkcccccddk', 'kllllkcccccddk', 'klcccccccccddk', 'kccccccccccddk', '.kddddddddddk.', '..kkkkkkkkkk..'];
const FACE_SPR = ['....kkkkkk....', '..kkwwwwwwkk..', '.kwwwwwwwwwwk.', '.kwwwwwwwwwwk.', 'kwwwkkwwkkwwwk', 'kwwwkkwwkkwwwk', 'kwwwwwwwwwwwwk', 'kwwwwwwwwwwwsk', '.kwwwkkkkwwsk.', '.kswwwwwwwssk.', '..kksssssskk..', '....kkkkkk....'];
const PAINT_OVL = { none: [], stripes: [[3, 6], [4, 6], [5, 6], [8, 6], [9, 6], [10, 6], [3, 7], [4, 7], [9, 7], [10, 7]], tiger: [[1, 3], [2, 4], [1, 6], [2, 7], [12, 3], [11, 4], [12, 6], [11, 7], [6, 2], [7, 2], [7, 3]], skull: [[4, 8], [6, 8], [8, 8], [5, 9], [7, 9], [9, 9], [3, 2], [10, 2], [2, 3], [11, 3]] };
function gearURL(key, id) {
  const camo = S.look?.camo || 'olive';
  if (key === 'helmet') return spriteURL(`h:${id}:${camo}`, HELMET_SPR[id] || HELMET_SPR.helmet, { ...camoPal(id === 'beret' ? 'olive' : camo), g: '#36e6ff', w: '#e8feff', m: '#8a90a0', s: '#4a3418', r: id === 'none' ? '#ff3b4f' : '#b8243a', y: '#ffd23f' });
  if (key === 'vest') return spriteURL(`v:${id}:${camo}`, VEST_SPR[id] || VEST_SPR.vest, { ...camoPal(camo), s: '#6a4a22', y: '#ffd23f', m: '#c8b47a', r: '#ff3b4f' });
  if (key === 'gloves') { const c = hex(gearOpt('gloves', id).color); return spriteURL(`g:${id}`, GLOVE_SPR, { k: INK, c, l: mix(c, '#ffffff', 0.35), d: mix(c, '#000000', 0.35) }); }
  if (key === 'paint') { const rows = FACE_SPR.map((r) => [...r]); for (const [x, y] of PAINT_OVL[id] || []) rows[y][x] = id === 'skull' && y >= 8 ? 'k' : 'p'; if (id === 'skull') for (const x of [5, 7, 9]) rows[8][x] = 'w'; return spriteURL(`p:${id}`, rows.map((r) => r.join('')), { k: INK, w: '#fbf7ff', s: '#cfc4e4', p: '#1a1014' }); }
  if (key === 'tint') return canvasURL(`t:${id}`, 14, 14, (g) => { const c = hex(gearOpt('tint', id).color); for (let y = 0; y < 14; y++) for (let x = 0; x < 14; x++) { const dx = x - 6.5, dy = y - 6.5, r = Math.hypot(dx, dy); if (r > 6.6) continue; g.fillStyle = r > 5.7 ? INK : dx + dy < -4 && r < 4.4 && r > 2.4 ? '#ffffff' : dx + dy > 4 ? mix(c, '#7a6a9a', 0.4) : Math.hypot(dx - 1.2, dy - 1.6) < 2.2 ? '#b08ce0' : c; g.fillRect(x, y, 1, 1); } });
  if (key === 'camo') return canvasURL(`c:${id}`, 16, 12, (g) => { const cs = gearOpt('camo', id).colors.map(hex); let s = [...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
    const blobs = Array.from({ length: 7 }, () => ({ x: rnd() * 16, y: rnd() * 12, r: 1.6 + rnd() * 2.6, c: cs[1 + Math.floor(rnd() * (cs.length - 1))] }));
    for (let y = 0; y < 12; y++) for (let x = 0; x < 16; x++) { let col = cs[0]; if (id === 'tiger') { if (((x + y * 0.6 + Math.sin(y * 1.3) * 1.2) | 0) % 5 < 2) col = cs[1]; else if ((x + y) % 7 === 0) col = cs[2]; } else for (const b of blobs) if (Math.hypot((x - b.x) * 0.8, y - b.y) < b.r) col = b.c; g.fillStyle = col; g.fillRect(x, y, 1, 1); } });
  return '';
}
// rounds (magazine readout): one sprite per round type, tinted with the weapon colour
const ROUND_SPR = {
  'Y-ANTIBODY': ['l.....l', 'cl...lc', '.cl.lc.', '..ccc..', '...c...', '...c...', '...c...', '...d...', '..ddd..'],
  ENZYME: ['..kkk..', '.kllck.', 'klcccdk', 'kcccccdk', 'kcccddk', '.kdddk.', '..kkk..'],
  CYTOKINE: ['...l...', '.l.c.l.', '..ccc..', 'lcccccl', '..ccc..', '.d.c.d.', '...d...'],
  LYSOZYME: ['.kkkkk.', 'kllcccdk', 'klcccdk', 'klcccdk', 'klcccdk', 'kyyyyyk', 'kmmmmmk', '.kkkkk.'],
  PIERCER: ['...l...', '..lc...', '..cc...', '..cc...', '..cc...', '..cc...', '.dccd..', '.d..d..'],
  OXIDIZER: ['..mm...', '.kkkk..', 'kllcck.', 'klcccdk', 'kcccccd', 'kcccddk', '.kdddk.'],
};
const roundURL = (w) => { const c = hex(w.color); return spriteURL(`r:${w.round}`, ROUND_SPR[w.round] || ROUND_SPR.ENZYME, { k: INK, c, l: mix(c, '#ffffff', 0.55), d: mix(c, '#000000', 0.4), y: '#d8a030', m: '#8a90a0' }); };
// rank insignia: chevrons (enlisted), bars (lieutenant/captain), oak leaf (major), eagle-ish (colonel), stars (general)
function insigniaURL(tier) {
  return canvasURL(`ins:${tier}`, 20, 20, (g) => {
    const px = (x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); }, gold = '#ffd23f', dk = '#a03a10', sil = '#e8eef8', sd = '#6a7088';
    const chev = (y0, c, d) => { for (let i = 0; i < 8; i++) { px(2 + i, y0 + 7 - i, c); px(3 + i, y0 + 7 - i, c); px(17 - i, y0 + 7 - i, c); px(16 - i, y0 + 7 - i, c); px(3 + i, y0 + 8 - i, d); px(16 - i, y0 + 8 - i, d); } };
    if (tier === 0) { for (let x = 4; x < 16; x++) for (let y = 8; y < 12; y++) px(x, y, y === 8 ? '#d8c8f0' : '#8f7cb4'); return; }
    if (tier <= 5) { const n = Math.min(3, tier), y0 = 10 - n * 2; for (let i = 0; i < n; i++) chev(y0 + i * 4 - 4, gold, dk); if (tier >= 4) for (let x = 4; x < 16; x++) { px(x, 17, gold); px(x, 18, dk); } if (tier === 5) for (let x = 6; x < 14; x++) px(x, 15, gold); return; }
    if (tier <= 7) { const n = tier === 6 ? 1 : 2; for (let b = 0; b < n; b++) { const x0 = n === 1 ? 8 : 5 + b * 7; for (let y = 3; y < 17; y++) for (let x = x0; x < x0 + 3; x++) px(x, y, x === x0 ? '#ffffff' : x === x0 + 2 ? sd : sil); } return; }
    const star = (cx, cy, c, d) => { for (const [x, y] of [[0, -3], [0, -2], [-1, -1], [0, -1], [1, -1], [-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 0], [-1, 1], [0, 1], [1, 1], [-2, 2], [-1, 2], [1, 2], [2, 2], [-2, 3], [2, 3]]) px(cx + x, cy + y, y > 1 ? d : c); };
    if (tier === 8) { star(10, 9, gold, dk); return; }
    if (tier === 9) { star(10, 9, sil, sd); for (let x = 3; x < 17; x++) px(x, 15, sil); return; }
    star(5, 9, sil, sd); star(14, 9, sil, sd); star(10, 4, gold, dk);
  });
}
// 9-slice pixel frames (notched corners, membrane double border) → CSS variables
function frameURL(layers, n) {
  const s = n + layers.length - 1, W = s * 2 + 2; let r = '';
  const col = (x, y) => { const cx = Math.min(x, W - 1 - x), cy = Math.min(y, W - 1 - y), k = Math.min(cx, cy, cx + cy - n); return k < 0 ? null : layers[Math.min(k, layers.length - 1)]; };
  for (let y = 0; y < W; y++) { let x = 0; while (x < W) { const c = col(x, y); let e = x + 1; while (e < W && col(e, y) === c) e++; if (c) { const [f, o] = Array.isArray(c) ? c : [c, 1]; r += `<rect x='${x}' y='${y}' width='${e - x}' height='1' fill='${f}'${o < 1 ? ` fill-opacity='${o}'` : ''}/>`; } x = e; } }
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${W}' shape-rendering='crispEdges'>${r}</svg>`)}")`;
}
let _frames = null;
function frameVars() {
  if (_frames) return _frames; const D = INK;
  const big = { v: ['#c8a0ff', D, '#5a2ab0', ['#140b24', 0.95]], c: ['#7af0ff', D, '#1a6a9a', ['#0a1424', 0.95]], g: ['#ffe07a', D, '#a06a10', ['#1c1208', 0.95]], d: ['#4a3a6a', D, '#2a1e42', ['#0e0818', 0.92]], r: ['#ff8a9a', D, '#8a0a1e', ['#1a0610', 0.95]] };
  const small = { k: ['#3a2c5a', '#1e1432', '#120a20'], v: ['#9b5cff', '#2a1650', '#1a0f30'], h: ['#ffe07a', '#7a5010', '#2a1a08'], c: ['#36e6ff', '#12407a', '#0c1a2e'], l: ['#9dff5a', '#2a5a14', '#0e1e08'], r: ['#ff3b4f', '#5a0a1a', '#22060c'],
    b: [D, '#fff6a8', '#ffb020'], bh: [D, '#ffffff', '#ffd23f'], bc: [D, '#e8feff', '#36c8ff'], bg: [D, '#f4ffd8', '#7de03a'], x: ['#5a4a7a', '#2a1e42', '#1a1028'], w: [D, '#ffffff', '#e8e0f4'] };
  const o = {}; for (const k in big) o[`--fr-${k}`] = frameURL(big[k], 3); for (const k in small) o[`--fs-${k}`] = frameURL(small[k], 1);
  // DNA spine (pink/cyan double helix with base-pair rungs) and a chromatin divider
  o['--dna'] = `url(${canvasURL('dna', 12, 32, (g) => { const B = ['#6fe36a', '#ff5a6a', '#ffe14a', '#41c8ff']; for (let y = 0; y < 32; y++) { const ph = (y / 32) * TAU, s = Math.sin(ph), a = Math.round(5.5 + s * 4.5), b = Math.round(5.5 - s * 4.5); if (y % 4 === 2 && Math.abs(a - b) > 2) { const l = Math.min(a, b) + 1, m = Math.round((a + b) / 2); g.fillStyle = B[(y >> 2) % 4]; g.fillRect(l, y, m - l, 1); g.fillStyle = B[((y >> 2) % 4) ^ 1]; g.fillRect(m, y, Math.max(a, b) - m, 1); } const front = Math.cos(ph) > 0; const d = (x, c) => { g.fillStyle = c; g.fillRect(x, y, 2, 1); }; if (front) { d(b, '#36c8ff'); d(a, '#ff4fa3'); } else { d(a, '#ff4fa3'); d(b, '#36c8ff'); } } })})`;
  o['--chrom'] = `url(${canvasURL('chrom', 24, 6, (g) => { for (let x = 0; x < 24; x++) { const y = Math.round(2.5 + Math.sin((x / 24) * TAU * 2) * 2); g.fillStyle = x % 6 === 0 ? '#ff4fa3' : '#5a2ab0'; g.fillRect(x, y, 1, 1); if (x % 6 === 0) { g.fillStyle = '#d4b6ff'; g.fillRect(x, y === 0 ? 1 : y - 1, 1, 1); } } })})`;
  o['--grid'] = `url(${canvasURL('grid', 8, 8, (g) => { g.fillStyle = 'rgba(54,230,255,.16)'; g.fillRect(0, 0, 8, 1); g.fillRect(0, 0, 1, 8); g.fillStyle = 'rgba(54,230,255,.32)'; g.fillRect(0, 0, 1, 1); })})`;
  return (_frames = o);
}

// ================================================================ icons (icons3d 128px bakes → native 40px sprites)
const _icn = new Map(), _bb = new Map();
function iconBox(name) { // tight square crop around the sprite's opaque pixels (union of a few frames), so icons fill their wells
  if (_bb.has(name)) return _bb.get(name); const c = cv(40, 40), g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = false; let x0 = 40, y0 = 40, x1 = -1, y1 = -1, lo = 1e9;
  for (const f of [0, 2, 4, 6]) { g.clearRect(0, 0, 40, 40); g.drawImage(getIcon(name, f), 0, 0, 40, 40); const d = g.getImageData(0, 0, 40, 40).data; let n = 0; for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (d[(y * 40 + x) * 4 + 3] > 110) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } lo = Math.min(lo, n); }
  let b = { x: 0, y: 0, s: 40, empty: lo < 48 }; // a bake that is (nearly) blank on any frame reads as empty → callers fall back
  if (b.empty) x1 = -1; if (x1 >= 0) { const sz = clamp(Math.max(x1 - x0 + 1, y1 - y0 + 1) + 2, 12, 40); b = { s: sz, x: clamp(Math.round((x0 + x1 + 1) / 2 - sz / 2), 0, 40 - sz), y: clamp(Math.round((y0 + y1 + 1) / 2 - sz / 2), 0, 40 - sz) }; }
  _bb.set(name, b); return b;
}
function iconURL(name, frame = 0) {
  if (!name || !ICONS[name]) return null; const k = name + '|' + frame; if (_icn.has(k)) return _icn.get(k);
  const a = cv(40, 40), ag = a.getContext('2d'); ag.imageSmoothingEnabled = false; ag.drawImage(getIcon(name, frame), 0, 0, 40, 40);
  const b = iconBox(name); if (b.empty) { _icn.set(k, null); return null; } const c = cv(b.s, b.s), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(a, b.x, b.y, b.s, b.s, 0, 0, b.s, b.s); const u = c.toDataURL(); _icn.set(k, u); return u;
}
const nodeIcon = (pk, n) => [NODE_ICON[n.id], n.icon, PARTS[pk]?.icon, 'part_nucleus'].find((c) => c && ICONS[c]) || null;
const matImg = (k, cls = '') => { const u = iconURL(k); return u ? `<img class="lo-mi ${cls}" src="${u}" alt="">` : `<i class="lo-mdot" style="--c:${MAT_COL[k]}"></i>`; };
function costHTML(cost) { return MATS.filter((k) => cost?.[k]).map((k) => `<span class="lo-cost${have(k) < cost[k] ? ' short' : ''}">${matImg(k)}<b>${nice(cost[k])}</b></span>`).join(''); }

// ================================================================ gun bench: tiny offscreen renderer (turntable preview + rack thumbnails)
function visBox(root) { // bounds of what is actually drawn (Box3.setFromObject also counts the hidden muzzle-flash quads)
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
      r.setPixelRatio(1); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.AgXToneMapping; r.toneMappingExposure = 1.3; r.setClearColor(0x000000, 0);
      const sc = (this.scene = new THREE.Scene()), pm = new THREE.PMREMGenerator(r); sc.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; sc.environmentIntensity = 0.7; pm.dispose();
      sc.add(new THREE.HemisphereLight(0xfff2f6, 0x2a1040, 1.2)); const k = new THREE.DirectionalLight(0xfff4ea, 3); k.position.set(3, 5, 6); sc.add(k);
      const rim = new THREE.DirectionalLight(0xb48cff, 4.5); rim.position.set(-5, 2, -4); sc.add(rim); const fill = new THREE.DirectionalLight(0x6ae8ff, 1.4); fill.position.set(2, -4, 3); sc.add(fill);
      this.cam = new THREE.PerspectiveCamera(20, 2, 0.05, 60); this.pivot = new THREE.Group(); sc.add(this.pivot); this.work = cv(8, 8);
    } catch (e) { console.warn('[loadout] gun bench unavailable', e); this.dead = true; this.r = null; }
    return !this.dead;
  }
  lookSig() { return `${S.look?.camo}|${S.look?.gloves}`; }
  load(id) {
    if (!this.init()) return false; const sig = this.lookSig(); if (this.id === id && this.sig === sig && this.gun) return true;
    if (this.gun) { this.pivot.remove(this.gun); this.gun.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); } }); }
    let g; try { g = buildGun(id, S.look); } catch (e) { console.warn('[loadout] buildGun', id, e); g = new THREE.Group(); }
    const hold = new THREE.Group(); hold.add(g); g.updateMatrixWorld(true);
    const box = visBox(g); if (box.isEmpty()) box.set(V3(-0.5, -0.2, -0.1), V3(0.5, 0.2, 0.1));
    const c = box.getCenter(V3()), sz = box.getSize(V3()), s = 2 / Math.max(sz.x, sz.y * 2.1, sz.z * 2.1, 0.2);
    g.position.sub(c); hold.scale.setScalar(s); this.pivot.add(hold); this.gun = hold; this.inner = g; this.id = id; this.sig = sig; return true;
  }
  render(out, W, H, yaw, pitch, outline = true) {
    if (!this.gun || this.dead) return false; const r = this.r;
    if (this.gl.width !== W || this.gl.height !== H) r.setSize(W, H, false);
    this.cam.aspect = W / H; this.cam.updateProjectionMatrix(); const d = 1.2 / (Math.tan((this.cam.fov * Math.PI) / 360) * Math.min(this.cam.aspect, 2.4)) + 0.4;
    this.cam.position.set(0, d * 0.16, d); this.cam.lookAt(0, -0.02, 0); this.pivot.rotation.set(pitch, yaw, 0);
    r.render(this.scene, this.cam); this.pixel(out, W, H, outline); return true;
  }
  pixel(out, W, H, outline) { // binary alpha, light top rim, 1px dark sel-out — same treatment as the baked HUD icons
    if (out.width !== W || out.height !== H) { out.width = W; out.height = H; }
    const g = out.getContext('2d', { willReadFrequently: true }); g.clearRect(0, 0, W, H); g.drawImage(this.gl, 0, 0); const id = g.getImageData(0, 0, W, H), d = id.data, on = new Uint8Array(W * H);
    for (let k = 0; k < W * H; k++) on[k] = d[k * 4 + 3] > 100 ? 1 : 0;
    const at = (x, y) => x >= 0 && y >= 0 && x < W && y < H && on[y * W + x];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, i = k * 4;
      if (on[k]) { d[i + 3] = 255; if (!at(x, y - 1)) { d[i] = Math.min(255, d[i] * 0.6 + 110); d[i + 1] = Math.min(255, d[i + 1] * 0.6 + 100); d[i + 2] = Math.min(255, d[i + 2] * 0.6 + 120); } continue; }
      if (outline && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1))) { d[i] = 11; d[i + 1] = 6; d[i + 2] = 20; d[i + 3] = 255; } else d[i + 3] = 0;
    }
    g.putImageData(id, 0, 0);
  }
  project(o, out) { if (!o?.isObject3D) return null; o.getWorldPosition(out).project(this.cam); return out.z < 1 ? { x: (out.x * 0.5 + 0.5) * 100, y: (-out.y * 0.5 + 0.5) * 100 } : null; }
  thumb(id, w = 112, h = 52) {
    const key = id + '|' + this.lookSig() + '|' + w; if (this.thumbs.has(key)) return this.thumbs.get(key);
    const prev = this.id; if (!this.load(id)) return null; const c = cv(w, h); this.render(c, w, h, 0.42, 0.2); const u = c.toDataURL(); this.thumbs.set(key, u);
    if (prev && prev !== id) this.load(prev); return u;
  }
}

// ================================================================ in-world hologram rig (scan rings under / around PHAGOO)
class Holo {
  constructor() {
    const g = (this.g = new THREE.Group()); this.mats = [];
    const mat = (c, op) => { const m = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }); m.userData.op = op; this.mats.push(m); return m; };
    const flat = (geo, m) => { const o = new THREE.Mesh(geo, m); o.rotation.x = -Math.PI / 2; o.renderOrder = 9; return o; };
    this.floor = new THREE.Group(); g.add(this.floor);
    this.floor.add(flat(new THREE.RingGeometry(1.72, 1.86, 48, 1), mat(0x9b5cff, 0.95)), flat(new THREE.RingGeometry(1.2, 1.26, 40, 1), mat(0x36e6ff, 0.55)), flat(new THREE.CircleGeometry(1.72, 40), mat(0x5a2ab0, 0.16)));
    this.dash = new THREE.Group(); const dm = mat(0x36e6ff, 0.85); for (let i = 0; i < 18; i++) this.dash.add(flat(new THREE.RingGeometry(1.96, 2.12, 3, 1, (i / 18) * TAU, (TAU / 18) * 0.5), dm)); this.floor.add(this.dash);
    this.ticks = new THREE.Group(); const tm = mat(0xffd23f, 0.9); for (let i = 0; i < 4; i++) { const t = flat(new THREE.PlaneGeometry(0.34, 0.08), tm); t.position.set(Math.cos((i / 4) * TAU) * 2.35, 0, Math.sin((i / 4) * TAU) * 2.35); t.rotation.z = (i / 4) * TAU; this.ticks.add(t); } this.floor.add(this.ticks);
    this.scan = flat(new THREE.RingGeometry(1.24, 1.34, 40, 1), mat(0x7af0ff, 0.9)); g.add(this.scan);
    // light pillars fade upward (additive vertex colours: bright at the floor, black = invisible at the top)
    const pg = new THREE.PlaneGeometry(0.03, 2.2, 1, 6), pc = [], pp = pg.attributes.position; for (let i = 0; i < pp.count; i++) { const k = Math.pow(clamp(0.5 - pp.getY(i) / 2.2, 0, 1), 2.2); /* clamped: a NaN here blooms the whole frame black */ pc.push(k, k, k); } pg.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
    const pm = mat(0x9b5cff, 0.55); pm.vertexColors = true; this.pillars = new THREE.Group(); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + 0.2, p = new THREE.Mesh(pg, pm); p.position.set(Math.cos(a) * 1.79, 1.1, Math.sin(a) * 1.79); p.rotation.y = -a; p.renderOrder = 9; this.pillars.add(p); } this.floor.add(this.pillars);
  }
  attach(P) { engine.scene.add(this.g); this.P = P; }
  detach() { this.g.parent?.remove(this.g); }
  update(t, k) {
    const P = this.P; if (!P) return; const R = P.R || 0.55; this.g.position.set(P.x, P.y - R * 1.3, 0); this.g.scale.setScalar(R);
    for (const m of this.mats) m.opacity = m.userData.op * k * (0.86 + 0.14 * (Math.floor(t * 12) % 2));
    this.dash.rotation.y = t * 0.6; this.ticks.rotation.y = -t * 0.25; const u = (t * 0.45) % 1; this.scan.position.y = 0.2 + u * 2.4; this.scan.material.opacity = 0.9 * k * Math.sin(u * Math.PI);
    this.g.visible = k > 0.01;
  }
}

// ================================================================ the screen
const _v = V3(), _w = V3(), _c = V3(), _r = V3(), _u = V3();
export class LoadoutScreen {
  constructor(ui) {
    this.ui = ui; this.phase = null; this.t = 0; this.sel = null; this.tab = 'body'; this.sub = 'mutate'; this.slotSel = 'primary'; this.wsel = null; this.pick = null; this.kb = -1;
    this.bench = new GunBench(); this.holo = null; this.cam = {}; this.vel = {}; this.orbit = { yaw: 0, pitch: 0, zoom: 1, ty: 0, tp: 0, tz: 1 };
  }
  get isOpen() { return !!this.phase; }
  toggle(o) { if (this.phase) this.close(); else this.open(o); }

  // ---------------------------------------------------------------- open / close
  open(opts = {}) {
    const g = this.ui.game, P = g?.player;
    if (this.phase || !g || !P || P.dead || g.cutscene || g.paused || g.transitioning || this.ui.open || engine.rig.override) return false;
    try { this.buildDom(); } catch (e) { console.error('[loadout] build failed', e); this.dom?.remove(); this.dom = null; return false; }
    this.g = g; this.P = P; this.m = P.model; this.phase = 'in'; this.pt = 0; this.t = 0; this.dimK = 0; this.lastSfx = 0;
    this.sel = null; this.pick = null; this.kb = -1; this.previewLook = null; this.tab = opts.tab === 'arsenal' ? 'arsenal' : 'body';
    this.wsel = loadoutIds()[S.loadout?.slot || 0] || WEAPON_ORDER[0]; this.slotSel = (S.loadout?.slot || 0) === 1 ? 'secondary' : 'primary';
    // freeze the world, hide the HUD
    this.prev = { timeScale: engine.timeScale, override: engine.rig.override, vig: { o: engine.vignette?.offset, d: engine.vignette?.darkness }, fogC: engine.scene.fog?.color?.clone(), fogD: engine.scene.fog?.density, bg: engine.scene.background?.isColor ? engine.scene.background.clone() : null, rimC: engine.rim?.color.clone(), rimI: engine.rim?.intensity, hemiI: engine.hemi?.intensity, gun: this.activeGun() };
    g.paused = true; g.loadoutOpen = true; engine.timeScale = 0; g.hud?.show?.(false); try { audio.setLowpass?.(0.75); } catch {}
    // camera starts exactly where the game camera is
    const R = engine.rig, cp = engine.camera.position, f = V3(R.x, R.y, 0), d = cp.distanceTo(f) || 17;
    this.cam = { fx: f.x, fy: f.y, fz: f.z, yaw: Math.atan2(cp.x - f.x, cp.z - f.z), pitch: Math.asin(clamp((cp.y - f.y) / d, -1, 1)), ld: Math.log(d), nx: 0, ny: 0 }; this.cam0 = { ...this.cam }; this.vel = {};
    this.orbit = { yaw: 0, pitch: 0, zoom: 1, ty: 0, tp: 0, tz: 1 };
    this.pixelate(); if (!this.holo) this.holo = new Holo(); this.holo.attach(P);
    this.m.face?.set?.('determined', 1.2); this.exprT = 1.4; this.puffT = 0.6;
    this.off = engine.on((dt, raw) => this.tick(raw)); this.offLate = engine.onLate((dt, raw) => this.late(raw)); this.wall = performance.now();
    // keyboard is event-driven (input.onKey fires on keydown): never depends on frame timing / input.hit edges. The key that opened us has already fired.
    this.offKey?.(); this.offKey = input.onKey((code, e) => this.onKey(code, e));
    const dirty = () => (this.dirty = true); this.unsub = ['stats', 'node', 'equip', 'mutation', 'arsenal', 'loadout', 'look', 'ammo', 'glucose', 'levelup'].map((e) => bus.on(e, dirty));
    this.unsub.push(bus.on('look', () => { this.bench.thumbs.clear(); this.benchDirty = true; }));
    this.onResize = () => { this.pixelate(); this.measure(); }; addEventListener('resize', this.onResize);
    this.renderAll(); this.measure(); requestAnimationFrame(() => this.dom?.classList.add('in'));
    sfx('ui_open'); sfx('flex_pose', { vol: 0.5, delay: 0.25 });
    if (this.tab === 'arsenal') this.setTab('arsenal', true);
    return true;
  }
  close() {
    if (!this.phase || this.phase === 'out') return; this.phase = 'out'; this.pt = 0; this.sel = null; this.pick = null;
    this.restorePreview(); this.dom.classList.remove('in'); this.dom.classList.add('out'); sfx('ui_close');
    this.m?.face?.set?.('happy', 0.6);
  }
  finish() {
    if (!this.phase) return; const g = this.g, p = this.prev || {}; this.phase = null;
    this.off?.(); this.offLate?.(); this.offKey?.(); this.offKey = null; this.unsub?.forEach((f) => f()); this.unsub = null; removeEventListener('resize', this.onResize); this.endDrag();
    engine.rig.override = p.override || null; engine.timeScale = p.timeScale ?? 1; this.applyDim(0); this.unpixelate(); this.holo?.detach();
    if (g) { g.paused = false; g.loadoutOpen = false; g.hud?.show?.(true); } try { audio.setLowpass?.(0); } catch {}
    const dom = this.dom; this.dom = null; dom?.classList.add('gone'); setTimeout(() => dom?.remove(), 60);
    bus.emit('loadout:close');
  }
  activeGun() { return this.P?.gun?.id || loadoutIds()[S.loadout?.slot || 0] || null; }
  restorePreview() { // drop hover / arsenal previews so the soldier leaves in his real kit
    if (this.previewLook) { this.previewLook = null; this.applyLook(S.look); }
    const want = this.activeGun(); if (this.heldPreview && this.heldPreview !== want) { try { this.m?.setGun?.(want); } catch {} } this.heldPreview = null;
  }
  applyLook(look) { try { this.m?.applyLook?.(look); } catch (e) { console.warn('[loadout] applyLook', e); } }
  pixelate() { // the close-up is rendered at least 'crisp' (≈540 rows) so the soldier reads in detail; restored on close
    this.pixPrev = null; if (engine.setPixelMode && engine.pixMode && engine.pixMode !== 'crisp') { try { this.pixPrev = engine.pixMode; engine.setPixelMode('crisp'); } catch { this.pixPrev = null; } }
    const pr = engine.renderer.getPixelRatio(), cur = Math.max(1, Math.round(1 / pr)), want = Math.max(1, Math.round(innerHeight / 540));
    if (want >= cur) { this.bumped = false; return; } this.bumped = true; engine.renderer.setPixelRatio(1 / want); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight);
  }
  unpixelate() { if (this.pixPrev) { const m = this.pixPrev; this.pixPrev = null; this.bumped = false; try { engine.setPixelMode(m); return; } catch {} } if (!this.bumped) return; this.bumped = false; try { engine.resize(); } catch { const pr = typeof engine.pixRatio === 'function' ? engine.pixRatio() : 0.5; engine.renderer.setPixelRatio(pr); engine.renderer.setSize(innerWidth, innerHeight); engine.composer.setSize(innerWidth, innerHeight); } }
  applyDim(k) {
    const p = this.prev; if (!p) return; const sc = engine.scene;
    if (engine.vignette && p.vig.o != null) { engine.vignette.offset = lerp(p.vig.o, 0.16, k); engine.vignette.darkness = lerp(p.vig.d, 0.82, k); }
    if (sc.fog && p.fogC) { sc.fog.color.copy(p.fogC).lerp(_fogC, k * 0.85); if (p.fogD != null) sc.fog.density = lerp(p.fogD, p.fogD * 2.4 + 0.03, k); }
    if (p.bg && sc.background?.isColor) sc.background.copy(p.bg).lerp(_fogC, k * 0.85);
    if (engine.rim && p.rimC) { engine.rim.color.copy(p.rimC).lerp(_rimC, k); engine.rim.intensity = lerp(p.rimI, 2.6, k); }
    if (engine.hemi && p.hemiI != null) engine.hemi.intensity = lerp(p.hemiI, p.hemiI * 0.82, k);
  }

  // ---------------------------------------------------------------- DOM
  buildDom() {
    const el = (this.dom = document.createElement('div')); el.className = 'loadout'; for (const [k, v] of Object.entries(frameVars())) el.style.setProperty(k, v);
    el.innerHTML = `
      <div class="lo-stage"></div>
      <div class="lo-dim"><i class="lo-cb tl"></i><i class="lo-cb tr"></i><i class="lo-cb bl"></i><i class="lo-cb br"></i></div>
      <div class="lo-dna"></div>
      <svg class="lo-lines" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges"></svg>
      <div class="lo-spots"></div>
      <header class="lo-top"><div class="lo-dossier lo-fr"></div><nav class="lo-tabs"></nav><div class="lo-res"></div></header>
      <aside class="lo-panel lo-fr"></aside>
      <section class="lo-ars lo-fr"></section>
      <footer class="lo-foot"></footer>
      <div class="lo-readout"></div>
      <div class="lo-scan"><i class="lo-scanbar"></i><div class="lo-scantxt"><b class="t3d cyan">SCANNING SPECIMEN</b><span class="lo-scanpct"></span></div></div>
      <div class="lo-fx"></div>`;
    (this.ui.root || document.getElementById('ui')).appendChild(el);
    const q = (s) => el.querySelector(s);
    Object.assign(this, { stage: q('.lo-stage'), svg: q('.lo-lines'), spots: q('.lo-spots'), dossier: q('.lo-dossier'), tabs: q('.lo-tabs'), res: q('.lo-res'), panel: q('.lo-panel'), ars: q('.lo-ars'), foot: q('.lo-foot'), readout: q('.lo-readout'), dimEl: q('.lo-dim'), scanPct: q('.lo-scanpct'), fx: q('.lo-fx') });
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('pointerover', (e) => this.onOver(e)); el.addEventListener('pointerout', (e) => this.onOut(e));
    this.stage.addEventListener('pointerdown', (e) => this.beginDrag(e));
    this.stage.addEventListener('wheel', (e) => { e.preventDefault(); const o = this.orbit; o.tz = clamp(o.tz * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 0.62, 1.55); }, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.spotEls = new Map(); this.lineEls = new Map(); this.labSize = new Map();
  }
  renderAll() { this.renderTop(); this.renderSpots(); this.renderPanel(); if (this.tab === 'arsenal') this.renderArsenal(); this.renderFoot(); this.syncMode(); }
  syncMode() {
    const d = this.dom; if (!d) return; d.classList.toggle('m-ars', this.tab === 'arsenal'); d.classList.toggle('m-part', this.tab === 'body' && !!this.sel); d.classList.toggle('m-over', this.tab === 'body' && !this.sel);
    this.tabs.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
  }
  measure() { // layout boxes (offsets ignore the slide-in transforms) → free area for the camera framing and the callout columns
    if (!this.dom) return; const pn = this.tab === 'arsenal' ? this.ars : this.panel, top = this.dossier.parentElement, ro = this.readout;
    const pl = pn.offsetLeft || innerWidth * 0.6, tb = top.offsetTop + Math.max(this.dossier.offsetHeight, this.tabs.offsetHeight), fb = Math.min(this.foot.offsetTop || innerHeight - 40, ro.offsetTop || innerHeight - 70);
    this.area = { l: (this.dom.querySelector('.lo-dna')?.offsetLeft || 12) + 36, r: Math.max(220, pl - 18), t: Math.max(tb + 14, 80), b: Math.min(innerHeight - 16, fb - 10) };
    this.labSize.clear();
  }
  // top bar: soldier dossier, tabs, resources
  renderTop() {
    const lv = S.level || 1, rk = rankOf(lv), need = expFor(lv), xp = clamp((S.exp || 0) / need), pt = Math.floor(S.playTime || 0), hh = Math.floor(pt / 3600), mm = Math.floor((pt % 3600) / 60);
    const muts = Object.keys(S.mutations || {}).filter((id) => lvOf(id) > 0).length, tro = Object.keys(S.trophies || {}).length;
    const serial = `WBC-NEU-${String(1000 + ((lv * 7919 + 451) % 9000)).padStart(4, '0')}-${'KXRTZ'[lv % 5]}${(S.deaths || 0) % 10}`;
    this.dossier.innerHTML = `
      <div class="lo-ins"><img src="${insigniaURL(rk[3])}" alt=""><small>${rk[2]}</small></div>
      <div class="lo-dt">
        <div class="lo-nm"><span class="t3d gold">PHAGOO</span><em class="lo-rank">${rk[1]}</em></div>
        <div class="lo-sn"><b>SN</b> ${serial} <i></i> 1ST NEUTROPHIL BN<span class="lo-bo"> <i></i> BIO-OPS</span></div>
        <div class="lo-xp"><b>LV ${lv}</b><span class="lo-bar"><i style="width:${Math.round(xp * 100)}%"></i></span><small>${nice(S.exp || 0)}/${nice(need)} EXP</small></div>
      </div>
      <div class="lo-rec">
        <div><small>KILLS</small><b>${nice(S.kills || 0)}</b></div><div><small>EATEN</small><b>${nice(S.eatCount || 0)}</b></div><div><small>GENES</small><b>${muts}</b></div>
        <div><small>K.I.A.</small><b>${nice(S.deaths || 0)}</b></div><div><small>MEDALS</small><b>${tro}</b></div><div><small>SERVICE</small><b>${hh}:${String(mm).padStart(2, '0')}</b></div>
      </div>`;
    this.tabs.innerHTML = `<button data-act="tab" data-tab="body"><kbd class="lo-k">1</kbd><span class="t3d violet">BODY</span><small>MUTATE · TWEAK</small></button><button data-act="tab" data-tab="arsenal"><kbd class="lo-k">2</kbd><span class="t3d cyan">ARSENAL</span><small>${ownsCount()}/${WEAPON_ORDER.length} WEAPONS</small></button>`;
    const old = this.resVals || {}; this.resVals = {};
    this.res.innerHTML = MATS.map((k) => { const v = have(k); this.resVals[k] = v; const ch = old[k] == null ? '' : v > old[k] ? ' up' : v < old[k] ? ' down' : ''; return `<div class="lo-pill${ch}" style="--c:${MAT_COL[k]}" data-res="${k}">${matImg(k)}<b>${nice(v)}</b><small>${k.toUpperCase()}</small></div>`; }).join('');
  }

  // hotspot markers + callout labels (positioned every frame in late())
  renderSpots() {
    this.spots.innerHTML = ''; this.spotEls.clear(); this.svg.innerHTML = ''; this.lineEls.clear(); this.labSize.clear();
    const NS = 'http://www.w3.org/2000/svg', mk = (cls) => { const p = document.createElementNS(NS, 'polyline'); p.setAttribute('class', cls); this.svg.appendChild(p); return p; };
    for (const k of ORDER) {
      const P = PART[k], cls = classified(k), dot = document.createElement('button'); dot.className = `lo-spot${cls ? ' cls' : ''}`; dot.dataset.act = 'part'; dot.dataset.k = k; dot.style.setProperty('--c', cls ? '#8a90a0' : P.col); dot.innerHTML = '<i class="lo-dot"></i><i class="lo-br"></i>';
      const lab = document.createElement('button'); lab.className = `lo-lab${cls ? ' cls' : ''}`; lab.dataset.act = 'part'; lab.dataset.k = k; lab.style.setProperty('--c', cls ? '#8a90a0' : P.col); lab.innerHTML = this.labelHTML(k);
      this.spots.append(dot, lab); const sh = mk('lo-ln-sh'), ln = mk('lo-ln'); ln.style.setProperty('--c', cls ? '#8a90a0' : P.col);
      this.spotEls.set(k, { dot, lab, sh, ln, side: P.side || 1, sx: 0, sy: 0 }); this.lineEls.set(k, ln);
    }
    this.focusSh = mk('lo-ln-sh focus'); this.focusLn = mk('lo-ln focus');
  }
  labelHTML(k) {
    const P = PART[k];
    if (classified(k)) return `<span class="lo-lic lo-frs"><img src="${spriteURL('lock', ['..kkkk..', '.k....k.', '.k....k.', 'kkkkkkkk', 'kggggggk', 'kgggkggk', 'kgggkggk', 'kkkkkkkk'], { k: '#d8dce8', g: '#4a5068' })}" alt=""></span><span class="lo-lt"><b class="t3d steel">CLASSIFIED</b><small><s>XXXXX</s> LVL II</small></span>`;
    let sub = P.sub;
    if (P.part) { const ns = PARTS[P.part]?.nodes || [], own = ns.filter((n) => S.nodes?.[n.id]).length, rd = ns.filter((n) => this.nodeState(P.part, n) === 'ready').length; sub = `${own}/${ns.length} GENES${rd ? ` <em>+${rd} READY</em>` : ''}`; }
    else if (P.tweak) sub = P.tweak.map((t) => gearOpt(t, S.look?.[t])?.name?.toUpperCase()).join(' · ');
    if (k === 'gun') { const id = this.activeGun(), w = WEAPONS[id], a = id ? this.ammo(id) : null; sub = w ? `${w.short} · ${a.mag}/${a.res}` : 'UNARMED'; }
    return `<span class="lo-lic lo-frs">${this.partIcon(k)}</span><span class="lo-lt"><b class="t3d ${P.t3d}">${esc(P.name)}</b><small>${sub}</small></span>`;
  }
  partIcon(k, big = false) {
    const P = PART[k]; let u = null, cls = 'ic', an = null; for (const n of [P.icon, ...(P.alt || [])]) if (n && (u = iconURL(n))) { an = n; break; }
    if (!u) { cls = 'spr'; if (k === 'helmet') u = gearURL('helmet', S.look?.helmet || 'helmet'); else if (k === 'face') u = gearURL('paint', S.look?.paint || 'none'); else if (k === 'vest') u = gearURL('vest', S.look?.vest || 'vest'); else if (k === 'gun') { u = this.bench.thumb(this.activeGun() || 'ab_rifle'); cls = 'gun'; } }
    return u ? `<img class="${cls}${big ? ' big' : ''}" src="${u}" ${big && an ? `data-anim="${an}"` : ''} alt="">` : '';
  }
  ammo(id) { const w = WEAPONS[id], G = this.P?.gun, live = G && G.id === id, a = ammoOf(id), inf = w.reserveMax === Infinity; return { mag: live ? G.mag : a.mag, res: inf ? '∞' : nice(live ? G.reserve : a.reserve), resN: inf ? Infinity : live ? G.reserve : a.reserve }; }
  nodeState(pk, n) { if (S.nodes?.[n.id]) return 'own'; if (n.req && !n.req.every((r) => S.nodes?.[r])) return 'lock'; return canAfford(n.cost) ? 'ready' : 'poor'; }

  // right panel: overview (specimen sheet) or a part dossier
  renderPanel() {
    const body = this.panel.querySelector('.lo-pbody'), scroll = body?.scrollTop || 0, same = this.panel.dataset.k === String(this.sel);
    this.panel.innerHTML = this.sel ? this.partHTML(this.sel) : this.overviewHTML(); this.panel.dataset.k = String(this.sel);
    const nb = this.panel.querySelector('.lo-pbody'); if (nb && same) nb.scrollTop = scroll;
    if (!same) { this.panel.classList.remove('swap'); void this.panel.offsetWidth; this.panel.classList.add('swap'); this.kb = -1; }
    this.anim = [...this.panel.querySelectorAll('img[data-anim]')]; this.markKb();
  }
  overviewHTML() {
    const st = stats(), sl = slots();
    const vit = [['HULL', Math.round(st.maxHp), '#ff6b9a'], ['POWER', `${Math.round(st.dmg * 100)}%`, '#ffa53a'], ['ARMOR', `${Math.round(st.armor * 100)}%`, '#41c8ff'], ['SPEED', `${Math.round(st.speed * 100)}%`, '#ffe14a'], ['SHIELD', Math.round(st.shieldMax), '#36e6ff'], ['DIGEST', `${Math.round(st.digest * 100)}%`, '#6fe36a']];
    const rows = BODY_ORDER.map((k) => {
      const P = PART[k], cls = classified(k);
      if (cls) return `<button class="lo-row cls" data-act="part" data-k="${k}"><span class="lo-ric">${this.partIcon(k)}</span><span class="lo-rt"><b class="lo-redact">${esc(P.name)}</b><small>${P.code} · CLEARANCE II</small></span><span class="lo-rs"><em class="lo-tagx">CLASSIFIED</em></span></button>`;
      let right = '', sub = `${P.code} · ${P.sub}`;
      if (P.part) { const ns = PARTS[P.part].nodes, own = ns.filter((n) => S.nodes?.[n.id]).length, rd = ns.filter((n) => this.nodeState(P.part, n) === 'ready').length; right = `<span class="lo-pips">${ns.map((n) => `<i class="${S.nodes?.[n.id] ? 'on' : this.nodeState(P.part, n) === 'ready' ? 'rd' : ''}"></i>`).join('')}</span>${rd ? `<em class="lo-ready">+${rd}</em>` : `<small>${own}/${ns.length}</small>`}`; }
      else right = `<em class="lo-tagk">KIT</em>`;
      return `<button class="lo-row" data-act="part" data-k="${k}" style="--c:${P.col}"><span class="lo-ric">${this.partIcon(k)}</span><span class="lo-rt"><b>${esc(P.name)}</b><small>${sub}</small></span><span class="lo-rs">${right}</span></button>`;
    }).join('');
    const slotRow = (kind) => [0, 1, 2].map((i) => { const id = S.equipped?.[kind]?.[i], d = MUTATIONS[id], lock = i >= sl[kind]; return `<span class="lo-ms ${kind}${lock ? ' lock' : ''}${d ? ' full' : ''}" title="${esc(d?.name || '')}">${lock ? '<i class="lo-lk"></i>' : d ? `<img src="${iconURL(d.icon) || ''}" alt="">` : ''}<b>${KEYS[kind][i]}</b></span>`; }).join('');
    return `
      <div class="lo-ph"><div class="lo-pico ov"><span class="lo-scope"></span></div><div class="lo-pht"><small>FIELD MANUAL · SPECIMEN 0451</small><h2><span class="t3d violet">CELL SCHEMATIC</span></h2><p class="lo-hint">Pick a part on PHAGOO to mutate or re-kit it.</p></div></div>
      <div class="lo-vit">${vit.map(([n, v, c]) => `<div style="--c:${c}"><small>${n}</small><b>${v}</b></div>`).join('')}</div>
      <div class="lo-sec"><span>ORGANELLES &amp; KIT</span></div>
      <div class="lo-pbody">${rows}
        <div class="lo-sec"><span>GENE SLOTS</span></div>
        <button class="lo-slotsum" data-act="part" data-k="nucleus"><span class="lo-sl">ACTIVE</span>${slotRow('active')}<span class="lo-sl">PASSIVE</span>${slotRow('passive')}</button>
      </div>`;
  }
  partHTML(k) {
    const P = PART[k], cls = classified(k), pd = P.part ? PARTS[P.part] : null;
    const tabs = []; if (pd || P.slots) tabs.push('mutate'); if (P.tweak) tabs.push('tweak'); if (!tabs.includes(this.sub)) this.sub = tabs[0];
    let prog = ''; if (pd && !cls) { const ns = pd.nodes, own = ns.filter((n) => S.nodes?.[n.id]).length; prog = `<div class="lo-prog" style="--c:${P.col}"><span class="lo-pips">${ns.map((n) => `<i class="${S.nodes?.[n.id] ? 'on' : ''}"></i>`).join('')}</span><b>${own}/${ns.length}</b><small>GENES EXPRESSED</small></div>`; }
    const head = `<div class="lo-ph" style="--c:${cls ? '#8a90a0' : P.col}"><div class="lo-pico">${cls ? this.partIcon(k, true).replace('<img', '<img style="filter:grayscale(1) brightness(.5)"') : this.partIcon(k, true)}</div>
      <div class="lo-pht"><small>${P.code} · ${cls ? 'RESTRICTED' : P.sub}</small><h2>${cls ? '<span class="t3d steel">CLASSIFIED</span>' : `<span class="t3d ${P.t3d}">${esc(P.name)}</span>`}</h2>${prog}</div>
      <button class="lo-x lo-frs" data-act="back" title="Back (Esc)"><img src="${ARROW()}" alt=""></button></div>`;
    if (cls) return `${head}<div class="lo-pbody"><div class="lo-classified"><b class="t3d blood">ACCESS DENIED</b><p>${esc(pd?.desc || '').replace(/\S+/g, (w, i) => (i % 3 === 1 ? `<s>${w}</s>` : w))}</p><p class="lo-cl2">CLEARANCE LEVEL II REQUIRED. Clear CHAPTER I (the Gum Breach) to declassify this organelle.</p><div class="lo-redbars"><i></i><i></i><i></i><i></i></div></div></div>`;
    const tabH = tabs.length > 1 ? `<nav class="lo-ptabs">${tabs.map((t, i) => `<button data-act="sub" data-sub="${t}" class="${t === this.sub ? 'on' : ''}"><kbd class="lo-k">${i ? 'E' : 'Q'}</kbd>${t === 'mutate' ? 'MUTATE' : 'TWEAK'}</button>`).join('')}</nav>` : '';
    const desc = pd?.desc || (P.tweak ? `Field kit. Purely cosmetic, purely awesome. Changes show on PHAGOO instantly — hover to preview.` : '');
    return `${head}<p class="lo-pdesc">${esc(desc)}</p>${tabH}<div class="lo-pbody">${this.sub === 'tweak' ? this.tweakHTML(P) : this.mutateHTML(k, P)}</div>`;
  }
  mutateHTML(k, P) {
    let h = ''; const pd = PARTS[P.part];
    if (pd) h += pd.nodes.map((n) => {
      const st = this.nodeState(P.part, n), ic = iconURL(nodeIcon(P.part, n)), req = (n.req || []).map((r) => pd.nodes.find((x) => x.id === r)).filter(Boolean);
      const reqH = req.length ? `<small class="lo-req">REQ ▸ ${req.map((r) => `<span class="${S.nodes?.[r.id] ? 'ok' : ''}">${esc(r.name)}</span>`).join(' + ')}</small>` : '';
      const act = st === 'own' ? `<span class="lo-stamp">EXPRESSED</span>` : `<button class="lo-buy ${st}" data-act="buy" data-part="${P.part}" data-id="${n.id}" ${st === 'lock' ? 'disabled' : ''}><span class="lo-costs">${costHTML(n.cost)}</span><em>${st === 'lock' ? 'LOCKED' : st === 'poor' ? 'NEED MATS' : 'SYNTHESIZE'}</em></button>`;
      return `<div class="lo-node ${st}" data-node="${n.id}" style="--c:${P.col}"><span class="lo-nic lo-frs">${ic ? `<img src="${ic}" alt="">` : ''}</span><span class="lo-nt"><b>${esc(n.name)}</b><p>${esc(n.desc)}</p>${reqH}</span><span class="lo-na">${act}</span></div>`;
    }).join('');
    if (P.slots) h += this.slotsHTML();
    const rel = (MUT_REL[P.part] || []).filter((id) => MUTATIONS[id]);
    if (rel.length) {
      const sl = slots(); h += `<div class="lo-sec"><span>LINKED GENES</span></div><div class="lo-rel">${rel.map((id) => {
        const d = MUTATIONS[id], lv = lvOf(id); if (!lv) return `<div class="lo-mut unk"><span class="lo-nic lo-frs"><img src="${iconURL(d.icon) || ''}" style="filter:brightness(0)" alt=""></span><span class="lo-nt"><b>???</b><p>Unknown gene. Eat the right germ to steal it.</p></span></div>`;
        const eq = S.equipped?.[d.type]?.includes(id), free = (S.equipped?.[d.type] || []).slice(0, sl[d.type]).some((x) => !x);
        return `<div class="lo-mut${eq ? ' eq' : ''}" style="--c:${TYPE_COL[d.type]}"><span class="lo-nic lo-frs"><img src="${iconURL(d.icon) || ''}" alt=""></span><span class="lo-nt"><b>${esc(d.name)} <i class="lo-lv">${'I'.repeat(lv)}</i></b><p>${esc(d.lv?.[lv - 1] || d.desc)}</p><small class="lo-type ${d.type}">${d.type.toUpperCase()}</small></span><span class="lo-na">${eq ? '<span class="lo-stamp eq">EQUIPPED</span>' : `<button class="lo-buy ${free ? 'ready' : 'poor'}" data-act="quickeq" data-id="${id}"><em>${free ? 'EQUIP' : 'SLOTS FULL'}</em></button>`}</span></div>`;
      }).join('')}</div>`;
    }
    return h;
  }
  slotsHTML() {
    const sl = slots(), pk = this.pick;
    const row = (kind) => [0, 1, 2].map((i) => { const id = S.equipped?.[kind]?.[i], d = MUTATIONS[id], lock = i >= sl[kind], on = pk && pk.kind === kind && pk.i === i;
      return `<button class="lo-gslot ${kind}${lock ? ' lock' : ''}${d ? ' full' : ''}${on ? ' on' : ''}" data-act="slotpick" data-kind="${kind}" data-i="${i}" ${lock ? 'disabled' : ''} style="--c:${TYPE_COL[kind]}">${lock ? '<i class="lo-lk"></i>' : d ? `<img src="${iconURL(d.icon) || ''}" alt=""><span class="lo-gpips">${[1, 2, 3].map((x) => `<i class="${x <= lvOf(id) ? 'on' : ''}"></i>`).join('')}</span>` : '<i class="lo-plus"></i>'}<b>${KEYS[kind][i]}</b></button>`; }).join('');
    let picker = '';
    if (pk) {
      const list = Object.keys(S.mutations || {}).filter((id) => MUTATIONS[id]?.type === pk.kind && lvOf(id) > 0), cur = S.equipped?.[pk.kind]?.[pk.i];
      picker = `<div class="lo-picker lo-frs" style="--c:${TYPE_COL[pk.kind]}"><small>${pk.kind.toUpperCase()} SLOT ${KEYS[pk.kind][pk.i]} ▸ CHOOSE A GENE</small><div class="lo-chips">${list.length ? list.map((id) => { const d = MUTATIONS[id]; return `<button class="lo-chip${id === cur ? ' on' : ''}" data-act="equipmut" data-kind="${pk.kind}" data-i="${pk.i}" data-id="${id}" title="${esc(d.name)}"><img src="${iconURL(d.icon) || ''}" alt=""><span>${esc(d.name)}</span></button>`; }).join('') : `<p class="lo-empty">No ${pk.kind} genes yet. Eat germs to steal their DNA.</p>`}${cur ? `<button class="lo-chip ej" data-act="eject" data-kind="${pk.kind}" data-i="${pk.i}"><i class="lo-xx"></i><span>EJECT</span></button>` : ''}</div></div>`;
    }
    return `<div class="lo-sec"><span>GENE SLOTS</span></div><div class="lo-gslots"><div class="lo-grow"><span class="lo-sl">ACTIVE</span>${row('active')}</div><div class="lo-grow"><span class="lo-sl">PASSIVE</span>${row('passive')}</div>${picker}</div>`;
  }
  tweakHTML(P) {
    return P.tweak.map((key) => `<div class="lo-sec"><span>${GEAR_NAME[key]}</span><em>${esc(gearOpt(key, S.look?.[key])?.name?.toUpperCase())}</em></div><div class="lo-opts ${key}">${GEAR[key].map((o) => {
      const on = S.look?.[key] === o.id; return `<button class="lo-opt${on ? ' on' : ''}" data-act="look" data-key="${key}" data-id="${o.id}" title="${esc(o.name)}"><img src="${gearURL(key, o.id)}" alt=""><span>${esc(o.name)}</span>${on ? '<i class="lo-tick"></i>' : ''}</button>`;
    }).join('')}</div>`).join('');
  }

  // arsenal: slots, bench, stats, magazine, rack
  renderArsenal() {
    const ids = loadoutIds(), act = S.loadout?.slot || 0, w = WEAPONS[this.wsel] || WEAPONS[ids[0]], own = ownsGun(w.id), col = hex(w.color);
    const cmpId = S.loadout?.[this.slotSel], cmp = cmpId && cmpId !== w.id ? WEAPONS[cmpId] : null, bars = weaponBars(w.id), cb = cmp ? weaponBars(cmp.id) : null;
    const slotCard = (slot, i) => { const id = S.loadout?.[slot], sw = WEAPONS[id], a = sw ? this.ammo(id) : null;
      return `<button class="lo-wslot${this.slotSel === slot ? ' on' : ''}" data-act="wslot" data-slot="${slot}" style="--c:${sw ? hex(sw.color) : '#8a90a0'}"><small>${slot === 'primary' ? 'PRIMARY' : 'SECONDARY'} <kbd class="lo-k">${i ? 'E' : 'Q'}</kbd></small>${act === i ? '<em class="lo-inhand">IN HANDS</em>' : ''}
        <span class="lo-wthumb">${sw ? this.thumbImg(id, true) : ''}</span><b class="lo-wn">${sw ? esc(sw.short) : 'EMPTY'}</b><span class="lo-wam">${a ? `<b>${a.mag}</b>/${a.res}` : ''}</span></button>`; };
    const ammo = own ? this.ammo(w.id) : { mag: w.mag, res: w.reserveMax === Infinity ? '∞' : nice(w.reserveMax) };
    const rounds = Array.from({ length: w.mag }, (_, i) => `<i class="${i < ammo.mag ? 'on' : ''}"></i>`).join('');
    const barH = Object.entries(bars).map(([n, v]) => { const seg = 12, a = Math.round(v * seg), b = cb ? Math.round(cb[n] * seg) : a;
      return `<div class="lo-stat"><small>${n}</small><span class="lo-segs">${Array.from({ length: seg }, (_, i) => `<i class="${i < Math.min(a, b) ? 'on' : i < a ? 'up' : i < b ? 'dn' : ''}"></i>`).join('')}</span><b>${STAT_FMT[n](w)}</b>${cb && a !== b ? `<em class="${a > b ? 'up' : 'dn'}">${a > b ? '▲' : '▼'}</em>` : '<em></em>'}</div>`; }).join('');
    let acts = '';
    if (!own) acts = w.cost ? `<button class="lo-big buy${canAfford(w.cost) ? '' : ' poor'}" data-act="wbuy" data-id="${w.id}"><span class="lo-costs">${costHTML(w.cost)}</span><em>${canAfford(w.cost) ? 'REQUISITION' : 'NEED MATS'}</em></button>` : `<span class="lo-stamp">ISSUED</span>`;
    else acts = ['primary', 'secondary'].map((s) => S.loadout?.[s] === w.id ? `<span class="lo-big eqd">${s.toUpperCase()} <i class="lo-tick"></i></span>` : `<button class="lo-big${this.slotSel === s ? ' hot' : ''}" data-act="wequip" data-slot="${s}" data-id="${w.id}"><em>EQUIP ${s === 'primary' ? 'PRIMARY' : 'SECONDARY'}</em></button>`).join('');
    const rack = WEAPON_ORDER.map((id) => { const x = WEAPONS[id], o = ownsGun(id), p = S.loadout?.primary === id, s = S.loadout?.secondary === id;
      return `<button class="lo-wcard${id === w.id ? ' on' : ''}${o ? '' : ' locked'}" data-act="wsel" data-id="${id}" style="--c:${hex(x.color)}"><span class="lo-wthumb">${this.thumbImg(id, true)}</span><b>${esc(x.short)}</b>${o ? `<small>${x.cls}</small>` : `<span class="lo-wcost">${x.cost ? costHTML(x.cost) : ''}</span>`}${p ? '<em class="lo-eqb">P</em>' : s ? '<em class="lo-eqb s">S</em>' : ''}</button>`; }).join('');
    const sub = w.name.replace(w.short, '').trim().toUpperCase();
    this.ars.style.setProperty('--wc', col);
    this.ars.innerHTML = `
      <div class="lo-ah"><span class="t3d cyan">QUARTERMASTER</span><small>ARMORY · SMALL ARMS · ${ownsCount()}/${WEAPON_ORDER.length} ISSUED</small><button class="lo-x lo-frs" data-act="tab" data-tab="body" title="Back to body (1)"><img src="${ARROW()}" alt=""></button></div>
      <div class="lo-wslots">${slotCard('primary', 0)}${slotCard('secondary', 1)}</div>
      <div class="lo-main"><div class="lo-rackw"><div class="lo-sec"><span>WEAPON RACK</span><em><kbd class="lo-k">A</kbd><kbd class="lo-k">D</kbd></em></div><div class="lo-rack">${rack}</div></div>
      <div class="lo-show" style="--c:${col}">
        <div class="lo-bench"><canvas class="lo-benchc"></canvas><div class="lo-floor"></div><span class="lo-btag mag">MAG<b>${w.mag}</b></span><span class="lo-btag muz">MUZZLE<b>${w.speed}M/S</b></span>${own ? '' : '<span class="lo-lockv">NOT ISSUED</span>'}<small class="lo-drag">DRAG TO INSPECT</small></div>
        <div class="lo-info">
          <div class="lo-wtitle"><span class="t3d ${w.cls === 'SIDEARM' ? 'gold' : w.cls === 'SMG' ? 'pink' : w.cls === 'MARKSMAN' ? 'violet' : w.cls === 'LAUNCHER' ? 'lime' : w.cls === 'SHOTGUN' ? 'blood' : 'cyan'}">${esc(w.short)}</span><small>${esc(sub)}</small></div>
          <div class="lo-tags"><b class="cls">${w.cls}</b><b>${FIRE[w.fire] || w.fire}</b><b class="rnd"><img src="${roundURL(w)}" alt="">${w.round}</b>${w.pierce ? '<b class="sp">PIERCING</b>' : ''}${w.splash ? '<b class="sp">SPLASH</b>' : ''}</div>
          <div class="lo-stats">${cmp ? `<small class="lo-cmp">▲▼ VS ${this.slotSel.toUpperCase()} · ${esc(cmp.short)}</small>` : ''}${barH}</div>
        </div>
        <p class="lo-wdesc">${esc(w.desc)}</p>
        <div class="lo-mag"><div class="lo-maghd"><small>MAGAZINE</small><b class="lo-magn">${ammo.mag}</b><span>/ ${w.mag}</span><small class="lo-resv">RESERVE <b>${ammo.res}</b></small></div><div class="lo-rounds${w.mag > 20 ? ' two' : ''}">${rounds}</div></div>
        <div class="lo-acts">${acts}</div>
      </div></div>`;
    this.benchC = this.ars.querySelector('.lo-benchc'); this.benchEl = this.ars.querySelector('.lo-bench'); this.tagMag = this.ars.querySelector('.lo-btag.mag'); this.tagMuz = this.ars.querySelector('.lo-btag.muz');
    this.benchEl.addEventListener('pointerdown', (e) => { e.preventDefault(); this.bench.drag = { x: e.clientX, y0: this.bench.yaw }; this.benchEl.setPointerCapture?.(e.pointerId); });
    this.benchEl.addEventListener('pointermove', (e) => { const d = this.bench.drag; if (!d) return; const ny = d.y0 + (e.clientX - d.x) * 0.012; this.bench.vyaw = (ny - this.bench.yaw) * 30; this.bench.yaw = ny; });
    const up = () => { this.bench.drag = null; }; this.benchEl.addEventListener('pointerup', up); this.benchEl.addEventListener('pointercancel', up);
    this.benchDirty = true; this.markKb();
  }
  thumbImg(id, fit) { const [w, h] = fit && innerHeight <= 800 ? [84, 38] : [112, 52], u = this.tab === 'arsenal' || this.bench.thumbs.size ? this.bench.thumb(id, w, h) : null; return u ? `<img src="${u}" alt="">` : `<i class="lo-gsil" style="--c:${hex(WEAPONS[id].color)}"></i>`; }
  renderFoot() {
    const K = (k, t) => `<span><kbd class="lo-k">${k}</kbd>${t}</span>`;
    const h = this.tab === 'arsenal' ? [K('A/D', 'WEAPON'), K('Q/E', 'SLOT'), K('ENTER', 'EQUIP / BUY'), K('DRAG', 'INSPECT'), K('1', 'BODY')]
      : this.sel ? [K('W/S', 'SELECT'), K('ENTER', 'APPLY'), K('Q/E', 'MUTATE / TWEAK'), K('A/D', 'NEXT PART'), K('ESC', 'BACK')]
        : [K('CLICK', 'PART'), K('DRAG', 'ORBIT'), K('WHEEL', 'ZOOM'), K('A/D', 'CYCLE'), K('2', 'ARSENAL')];
    this.foot.innerHTML = `${h.join('')}<button class="lo-close lo-frs" data-act="close"><kbd class="lo-k">L</kbd>RETURN TO FIELD</button>`;
  }

  // ---------------------------------------------------------------- interaction
  onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !this.dom?.contains(b) || this.phase !== 'on' && this.phase !== 'in' || b.disabled) return; const a = b.dataset.act, d = b.dataset;
    if (e.detail) b.blur?.(); // mouse clicks leave no focused button behind (Space/Enter belong to the loadout's own keys)
    if (a === 'part') { if (d.k === 'gun') this.setTab('arsenal'); else this.select(d.k === this.sel ? null : d.k); }
    else if (a === 'back') this.select(null);
    else if (a === 'close') this.close();
    else if (a === 'tab') this.setTab(d.tab);
    else if (a === 'sub') { if (this.sub !== d.sub) { this.sub = d.sub; this.pick = null; sfx('ui_click', { vol: 0.6 }); this.renderPanel(); this.panel.classList.remove('swap'); void this.panel.offsetWidth; this.panel.classList.add('swap'); } }
    else if (a === 'buy') this.buy(d.part, d.id, b);
    else if (a === 'look') { if (setLook(d.key, d.id)) { this.previewLook = null; this.applyLook(S.look); sfx('bubble', { pitch: 1.3 }); this.m?.squash?.(0.16); this.m?.face?.set?.(PART[this.sel]?.expr || 'smug', 1.2); this.exprT = 1.4; this.burstAt(b, PART[this.sel]?.col || '#fff', 8); } }
    else if (a === 'slotpick') { const p = { kind: d.kind, i: +d.i }; this.pick = this.pick && this.pick.kind === p.kind && this.pick.i === p.i ? null : p; sfx('ui_click', { vol: 0.6 }); this.renderPanel(); }
    else if (a === 'equipmut') { equip(d.kind, +d.i, d.id); this.pick = null; sfx('mutation', { vol: 0.6 }); this.m?.squash?.(0.2); this.flashPanel(); }
    else if (a === 'eject') { S.equipped[d.kind][+d.i] = null; bus.emit('equip'); this.pick = null; sfx('ui_back'); }
    else if (a === 'quickeq') this.quickEquip(d.id, b);
    else if (a === 'wsel') this.selectWeapon(d.id);
    else if (a === 'wslot') { this.slotSel = d.slot; const id = S.loadout?.[d.slot]; if (id) this.selectWeapon(id, true); else this.renderArsenal(); sfx('ui_click', { vol: 0.6 }); }
    else if (a === 'wequip') this.equipWeapon(d.slot, d.id, b);
    else if (a === 'wbuy') this.buyWeapon(d.id, b);
  }
  onOver(e) {
    const t = e.target.closest?.('[data-act]'); if (!t || !this.dom?.contains(t)) return;
    if (t !== this.hovEl) { this.hovEl = t; if (!t.disabled && this.t - this.lastSfx > 0.05) { this.lastSfx = this.t; sfx('ui_hover', { vol: 0.3 }); } }
    if (t.dataset.act === 'part') this.hov = t.dataset.k;
    if (t.dataset.act === 'look') { this.previewLook = { ...S.look, [t.dataset.key]: t.dataset.id }; this.applyLook(this.previewLook); }
  }
  onOut(e) {
    const t = e.target.closest?.('[data-act]'); if (!t || t.contains(e.relatedTarget)) return; if (this.hovEl === t) this.hovEl = null;
    if (t.dataset.act === 'part' && this.hov === t.dataset.k) this.hov = null;
    if (t.dataset.act === 'look' && this.previewLook) { this.previewLook = null; this.applyLook(S.look); }
  }
  beginDrag(e) {
    if (e.button !== 0 && e.button !== 2) return; e.preventDefault(); this.endDrag();
    const d = (this.press = { x: e.clientX, y: e.clientY, yaw: this.orbit.ty, pitch: this.orbit.tp, moved: false });
    const mv = (ev) => { const dx = ev.clientX - d.x, dy = ev.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) > 5) { d.moved = true; this.dom?.classList.add('grab'); } if (d.moved) { this.orbit.ty = clamp(d.yaw - dx * 0.006, -1.05, 1.05); this.orbit.tp = clamp(d.pitch + dy * 0.004, -0.32, 0.55); } };
    const upf = () => { const moved = d.moved; this.endDrag(); if (!moved && this.phase === 'on' && this.tab === 'body' && this.sel) this.select(null); };
    this.dragOff = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upf); removeEventListener('pointercancel', upf); };
    addEventListener('pointermove', mv); addEventListener('pointerup', upf); addEventListener('pointercancel', upf);
  }
  endDrag() { this.dragOff?.(); this.dragOff = null; this.press = null; this.dom?.classList.remove('grab'); }
  select(k) {
    if (!this.dom || k === this.sel) return; this.sel = k; this.pick = null; this.orbit.ty = this.orbit.tp = 0; this.orbit.tz = 1;
    const P = PART[k]; this.sub = P?.part || P?.slots ? 'mutate' : 'tweak';
    if (k) { sfx('ui_click'); sfx('sparkle', { vol: 0.25, pitch: 1.4 }); if (P.expr && !classified(k)) { this.m?.face?.set?.(P.expr, 1.4); this.exprT = 1.6; } } else sfx('ui_back', { vol: 0.6 });
    this.renderPanel(); this.renderFoot(); this.syncMode(); this.measure();
  }
  setTab(t, silent) {
    if (!this.dom || t !== 'body' && t !== 'arsenal') return; if (this.tab === t && !silent) return; this.tab = t; this.sel = null; this.pick = null; this.orbit.ty = this.orbit.tp = 0; this.orbit.tz = 1;
    if (t === 'arsenal') { this.bench.init(); this.renderArsenal(); this.previewGun(this.wsel); this.m?.face?.set?.('determined', 1.2); this.exprT = 1.5; } else this.restoreGun();
    if (!silent) sfx('ui_click'); this.renderTop(); this.renderPanel(); this.renderFoot(); this.syncMode(); this.measure(); this.renderSpots();
  }
  previewGun(id) { if (!this.m?.setGun || !id) return; try { this.m.setGun(id); this.heldPreview = id; } catch (e) { console.warn('[loadout] setGun', e); } }
  restoreGun() { const want = this.activeGun(); if (this.heldPreview && this.heldPreview !== want) { try { this.m?.setGun?.(want); } catch {} } this.heldPreview = null; }
  selectWeapon(id, keepSlot) { if (!WEAPONS[id]) return; this.wsel = id; if (!keepSlot) sfx('ui_click', { vol: 0.7 }); this.bench.vyaw = 8.5; this.renderArsenal(); this.previewGun(id); this.m?.squash?.(0.08); }
  equipWeapon(slot, id, b) {
    if (!setLoadout(slot, id)) { this.nope(b); return; } sfx('pickup_item'); sfx('ui_click', { delay: 0.06 }); this.slotSel = slot;
    const act = S.loadout?.slot || 0, activeId = loadoutIds()[act]; try { this.m?.setGun?.(activeId); } catch {} this.heldPreview = activeId === id ? null : this.heldPreview; if (activeId !== id) this.previewGun(id);
    this.m?.face?.set?.('smug', 1.2); this.exprT = 1.4; this.m?.squash?.(0.2); this.renderAll(); this.burstAt(this.ars.querySelector(`.lo-wslot[data-slot="${slot}"]`), hex(WEAPONS[id].color), 14);
  }
  buyWeapon(id, b) {
    const w = WEAPONS[id]; if (!w?.cost || !canAfford(w.cost) || !buyWeapon(id)) { this.nope(b, w?.cost); return; }
    sfx('levelup', { vol: 0.7 }); sfx('pickup_item', { delay: 0.1 }); this.m?.face?.set?.('joy', 1.5); this.exprT = 1.7; this.m?.squash?.(0.3); if (this.m) this.m.flash = 0.6;
    this.renderAll(); const card = this.ars.querySelector('.lo-show'); card?.classList.add('acquired'); this.burstAt(this.ars.querySelector('.lo-bench'), hex(w.color), 24); this.stamp(this.ars.querySelector('.lo-bench'), 'ACQUIRED');
  }
  buy(pk, id, b) {
    const n = PARTS[pk]?.nodes.find((x) => x.id === id); if (!n) return;
    if (!buyNode(pk, id)) { this.nope(b, n.cost); return; }
    sfx('ui_upgrade'); sfx('sparkle', { vol: 0.5, delay: 0.08 }); if (this.m) { this.m.flash = 0.7; this.m.squash?.(0.28); this.m.face?.set?.('happy', 1.4); } this.exprT = 1.6;
    this.renderAll(); const card = this.panel.querySelector(`[data-node="${id}"]`); card?.classList.add('just'); this.burstAt(card?.querySelector('.lo-nic') || card, PART[this.sel]?.col || '#fff', 18);
    const sp = this.spotEls.get(this.sel); if (sp) this.burstAt(sp.dot, PART[this.sel].col, 14);
  }
  quickEquip(id, b) {
    const d = MUTATIONS[id], sl = slots(), arr = S.equipped?.[d?.type]; if (!d || !arr) return; const i = arr.slice(0, sl[d.type]).findIndex((x) => !x);
    if (i < 0) { this.nope(b); this.select('nucleus'); this.pick = { kind: d.type, i: 0 }; this.renderPanel(); return; }
    equip(d.type, i, id); sfx('mutation', { vol: 0.6 }); this.m?.squash?.(0.2); this.flashPanel();
  }
  nope(b, cost) {
    sfx('ui_error'); const c = b?.closest('.lo-node, .lo-mut, .lo-show, .lo-wcard') || b; c?.classList.remove('nope'); void c?.offsetWidth; c?.classList.add('nope'); this.m?.face?.set?.('sad', 0.8); this.exprT = 1;
    if (cost) for (const k of MATS) if (cost[k] && have(k) < cost[k]) { const p = this.res.querySelector(`[data-res="${k}"]`); p?.classList.remove('short'); void p?.offsetWidth; p?.classList.add('short'); }
  }
  flashPanel() { this.panel.classList.remove('flash'); void this.panel.offsetWidth; this.panel.classList.add('flash'); }
  burstAt(el, col, n = 12) {
    if (!el || !this.fx) return; const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    for (let i = 0; i < n; i++) { const p = document.createElement('i'), a = (i / n) * TAU + Math.random() * 0.4, d = 36 + Math.random() * 60; p.style.cssText = `left:${Math.round(cx)}px;top:${Math.round(cy)}px;--dx:${Math.round(Math.cos(a) * d)}px;--dy:${Math.round(Math.sin(a) * d)}px;--c:${i % 3 ? col : '#fff7ec'};--s:${2 + (i % 3) * 2}px`; this.fx.appendChild(p); setTimeout(() => p.remove(), 720); }
  }
  stamp(el, txt) { if (!el) return; const s = document.createElement('b'); s.className = 'lo-bigstamp t3d gold'; s.textContent = txt; el.appendChild(s); setTimeout(() => s.remove(), 1500); }
  markKb() { const L = this.kbList(); L.forEach((b, i) => b.classList.toggle('kb', i === this.kb)); }
  kbList() { const root = this.tab === 'arsenal' ? this.ars : this.panel.querySelector('.lo-pbody'); return root ? [...root.querySelectorAll('[data-act]:not(:disabled)')].filter((b) => b.dataset.act !== 'tab') : []; }

  // ---------------------------------------------------------------- per-frame
  tick(raw) {
    if (!this.phase) return; const dt = Math.min(raw || 1 / 60, 1 / 20), now = performance.now(), wdt = clamp((now - (this.wall || now)) / 1000, 0, 0.25); this.wall = now;
    this.t += dt; this.pt += Math.max(dt, wdt); const g = this.g; // phase timers follow the wall clock so open/close never stall on slow frames
    if (!g || g !== this.ui.game || !this.P || this.P !== g.player) { this.finish(); return; }
    if (this.phase === 'in' && this.pt >= IN_T) { this.phase = 'on'; this.pt = 0; this.dom.classList.add('ready'); this.labSize.clear(); }
    if (this.dirty) { this.dirty = false; this.renderTop(); if (this.phase !== 'out') { this.renderPanel(); if (this.tab === 'arsenal') this.renderArsenal(); this.refreshLabels(); } }
    if (!this.phase) return;
    // dim the world in / out
    const tk = this.phase === 'out' ? 0 : 1; this.dimK = damp(this.dimK, tk, this.phase === 'out' ? 9 : 4, dt); this.applyDim(this.dimK);
    this.camTick(dt); this.poseTick(dt); this.holo?.update(this.t, this.dimK);
    if (this.tab === 'arsenal') this.benchTick(dt);
    if (this.phase === 'out' && this.pt >= OUT_T) this.finish();
  }
  onKey(code, e) {
    if (!this.phase || this.phase === 'out' || !this.dom || e?.ctrlKey || e?.metaKey || e?.altKey) return;
    if (['Tab', 'Escape', 'Enter', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) e?.preventDefault?.(); // no focus moves / native button presses
    try { this.keys(code); } catch (err) { console.error('[loadout] key', code, err); if (code === 'Tab' || code === 'KeyL' || code === 'Escape') this.close(); }
  }
  keys(code) {
    const hit = (c) => c === code;
    if (hit('Tab') || hit('KeyL')) return this.close();
    if (hit('Escape')) { if (this.pick) { this.pick = null; this.renderPanel(); } else if (this.sel) this.select(null); else this.close(); return; }
    if (hit('Digit1')) this.setTab('body'); if (hit('Digit2')) this.setTab('arsenal');
    const cyc = (hit('KeyD') || hit('ArrowRight')) - (hit('KeyA') || hit('ArrowLeft'));
    if (this.tab === 'arsenal') {
      if (cyc) { const i = WEAPON_ORDER.indexOf(this.wsel); this.selectWeapon(WEAPON_ORDER[(i + cyc + WEAPON_ORDER.length) % WEAPON_ORDER.length]); }
      if (hit('KeyQ') || hit('KeyE')) { this.slotSel = hit('KeyQ') ? 'primary' : 'secondary'; const id = S.loadout?.[this.slotSel]; if (id) this.selectWeapon(id, true); else this.renderArsenal(); sfx('ui_click', { vol: 0.6 }); }
      if (hit('Enter') || hit('Space')) { const w = WEAPONS[this.wsel]; if (!ownsGun(w.id)) this.buyWeapon(w.id, this.ars.querySelector('[data-act="wbuy"]')); else if (S.loadout?.[this.slotSel] !== w.id) this.equipWeapon(this.slotSel, w.id, null); }
      return;
    }
    if (cyc) { const L = BODY_ORDER, i = this.sel ? L.indexOf(this.sel) : cyc > 0 ? -1 : 0; this.select(L[(i + cyc + L.length) % L.length]); }
    if (this.sel && (hit('KeyQ') || hit('KeyE'))) { const want = hit('KeyQ') ? 'mutate' : 'tweak', P = PART[this.sel]; if ((want === 'tweak' ? P.tweak : P.part || P.slots) && this.sub !== want && !classified(this.sel)) { this.sub = want; this.pick = null; sfx('ui_click', { vol: 0.6 }); this.renderPanel(); } }
    const mv = (hit('KeyS') || hit('ArrowDown')) - (hit('KeyW') || hit('ArrowUp'));
    if (mv) { const L = this.kbList(); if (L.length) { this.kb = (this.kb + mv + L.length + (this.kb < 0 && mv < 0 ? 1 : 0)) % L.length; this.markKb(); L[this.kb].scrollIntoView({ block: 'nearest' }); sfx('ui_tick', { vol: 0.4 }); } }
    if ((hit('Enter') || hit('Space')) && this.kb >= 0) { const L = this.kbList(), b = L[this.kb]; if (b) { const idx = this.kb; b.click(); this.kb = Math.min(idx, this.kbList().length - 1); this.markKb(); } }
  }
  focusPoint(out) { // what the camera frames (soldier, a part, his gun hand) and how far away, sized to the free screen area
    const P = this.P, R = P.R || 0.55, A = this.area || { l: 0, r: innerWidth * 0.6, t: 0, b: innerHeight }, H = innerHeight, fw = Math.max(160, A.r - A.l), fh = Math.max(160, A.b - A.t);
    const th = Math.tan((engine.camera.fov * Math.PI) / 360), distFor = (rpx) => (R * H) / (2 * th * Math.max(30, rpx)); out.set(P.x, P.y + R * 0.08, 0);
    if (this.tab === 'arsenal') { if (this.anchor('gun', _w)) out.lerp(_w, 0.3); out.y += R * 0.1; return distFor(Math.min(fh * 0.2, fw * 0.21)); }
    if (this.sel && this.anchor(this.sel, _w)) { out.lerp(_w, 0.62); return distFor(Math.min(fh * 0.34, fw * 0.3) * (4.4 / (PART[this.sel].view?.d || 4.4))); }
    return distFor(clamp((fw - 2 * 250) / 3, fh * 0.12, fh * 0.21)); // room for a callout column on each side
  }
  camTick(dt) {
    const c = this.cam, o = this.orbit, out = this.phase === 'out';
    o.yaw = damp(o.yaw, o.ty, 7, dt); o.pitch = damp(o.pitch, o.tp, 7, dt); o.zoom = damp(o.zoom, o.tz, 8, dt);
    let T;
    if (out) T = this.cam0;
    else {
      const dist = this.focusPoint(_c), view = (this.tab === 'body' && this.sel && PART[this.sel].view) || (this.tab === 'arsenal' ? { yaw: 0.3, pitch: 0.07 } : { yaw: 0.44, pitch: 0.13 }), t = this.t, m = input.mouse;
      const sway = Math.sin(t * 0.31) * 0.05 + Math.sin(t * 0.13 + 1) * 0.03, swp = Math.sin(t * 0.23) * 0.025;
      const A = this.area || { l: 0, r: innerWidth, t: 0, b: innerHeight }, cx = (A.l + A.r) / 2, cy = (A.t + A.b) / 2;
      T = { fx: _c.x, fy: _c.y, fz: _c.z, yaw: view.yaw + o.yaw + sway + clamp(m.nx, -1, 1) * 0.035, pitch: view.pitch + o.pitch + swp + clamp(m.ny, -1, 1) * 0.02, ld: Math.log(dist * o.zoom), nx: (cx / innerWidth) * 2 - 1, ny: -((cy / innerHeight) * 2 - 1) };
    }
    const ST = out ? 0.18 : this.phase === 'in' ? 0.42 : 0.36;
    for (const k of ['fx', 'fy', 'fz', 'yaw', 'pitch', 'ld', 'nx', 'ny']) c[k] = smoothDamp(c[k], T[k], this.vel, k, k === 'nx' || k === 'ny' ? ST * 0.8 : ST, dt);
    // orbit → position, then shift the look target so the focus lands in the free area (not under the panel)
    const d = Math.exp(c.ld), cp = Math.cos(c.pitch), F = _c.set(c.fx, c.fy, c.fz), cam = engine.camera;
    const pos = _v.set(F.x + Math.sin(c.yaw) * cp * d, F.y + Math.sin(c.pitch) * d, F.z + Math.cos(c.yaw) * cp * d);
    const fwd = _w.copy(F).sub(pos).normalize(), right = _r.crossVectors(fwd, _u.set(0, 1, 0)).normalize(), up = _u.crossVectors(right, fwd);
    const th = Math.tan((cam.fov * Math.PI) / 360), sx = -c.nx * d * th * cam.aspect, sy = -c.ny * d * th;
    engine.rig.override = { x: pos.x, y: pos.y, z: pos.z, lx: F.x + right.x * sx + up.x * sy, ly: F.y + right.y * sx + up.y * sy, lz: F.z + right.z * sx + up.z * sy, focus: F.clone() };
    if (out && this.pt > 0.05) { let err = 0; for (const k of ['fx', 'fy', 'yaw', 'pitch', 'ld', 'nx', 'ny']) err = Math.max(err, Math.abs(c[k] - this.cam0[k])); if (err < 0.003) this.finish(); }
  }
  poseTick(dt) { // proud idle: chest puffs, eyes follow what you point at, gun presented in the arsenal
    const m = this.m; if (!m) return; const P = this.P, out = this.phase === 'out';
    let ax = 0.62, ay = 0.08;
    const look = this.hov || this.sel; if (look && !out && this.tab === 'body' && this.anchor(look, _w)) { const R = P.R || 0.55; ax = clamp((_w.x - P.x) / R, -1, 1); ay = clamp((_w.y - P.y) / R, -1, 1); }
    if (this.tab === 'arsenal' && !out) { ax = 0.95; ay = 0.22; }
    try { m.aim?.(this.tab === 'arsenal' ? 0.96 : 0.99, this.tab === 'arsenal' ? 0.28 : 0.12); } catch {}
    if ((this.exprT -= dt) <= 0 && !out) { this.exprT = 99; m.face?.set?.(this.sel && PART[this.sel]?.expr && !classified(this.sel) ? PART[this.sel].expr : 'smug'); }
    if ((this.puffT -= dt) <= 0) { this.puffT = 2.6 + Math.random() * 1.4; m.squash?.(0.07, Math.PI / 2); }
    try { m.update(dt, { vx: 0, vy: 0, aimX: ax, aimY: ay }); } catch (e) { if (!this.warned) { this.warned = true; console.warn('[loadout] model.update', e); } }
  }
  anchor(k, out) { // world position of a part hotspot (model.partAnchors when present, else body-local fallbacks)
    const m = this.m; if (!m) return null; const A = m.partAnchors?.[k];
    if (A?.isObject3D) return A.getWorldPosition(out);
    if (k === 'nucleus' && m.nucleus?.isObject3D) return m.nucleus.getWorldPosition(out);
    if (k === 'arms' && m.arms?.[0]?.handPivot?.isObject3D) return m.arms[0].handPivot.getWorldPosition(out);
    if (k === 'gun' && m.gun?.isObject3D) return m.gun.getWorldPosition(out);
    const f = FALLBACK[k], B = m.bodyScale || m.root; if (!f || !B) return null; return B.localToWorld(out.set(f[0], f[1], f[2]));
  }
  benchTick(dt) {
    const B = this.bench, c = this.benchC; if (!c || B.dead || !this.benchEl?.isConnected) return;
    if (!B.drag) { // fling momentum, then settle (shortest way round) into a slow 3/4 sway so the profile always reads
      if (Math.abs(B.vyaw) > 0.4) { B.yaw += B.vyaw * dt; B.vyaw = damp(B.vyaw, 0, 1.5, dt); }
      else { B.vyaw = 0; const tgt = -0.32 + Math.sin(this.t * 0.55) * 0.42, w = B.yaw - tgt; B.yaw = damp(tgt + w - TAU * Math.round(w / TAU), tgt, 2.4, dt); } }
    const r = this.benchEl.getBoundingClientRect(), px = Math.max(2, Math.round(innerHeight / 400)), W = Math.max(48, Math.round(r.width / px)), H = Math.max(24, Math.round(r.height / px));
    if (!B.load(this.wsel)) return; if (this.benchDirty) { this.benchDirty = false; this.renderLabelsLater = true; }
    B.render(c, W, H, B.yaw, B.pitch + Math.sin(this.t * 0.9) * 0.05);
    const ud = B.inner?.userData || {}, pm = B.project(ud.mag, _v), pz = B.project(ud.muzzle, _w);
    const place = (el, p) => { if (!el) return; el.style.visibility = p ? 'visible' : 'hidden'; if (!p) return; const fl = p.x > 52; el.classList.toggle('flip', fl); // right half: the callout hangs off to the left so it never clips
      el.style.transform = `translate(${Math.round((p.x / 100) * r.width)}px,${Math.round((p.y / 100) * r.height)}px)${fl ? ' translateX(-100%)' : ''}`; };
    place(this.tagMag, pm); place(this.tagMuz, pz);
  }
  refreshLabels() { for (const [k, s] of this.spotEls) { const cls = classified(k); s.lab.innerHTML = this.labelHTML(k); s.lab.classList.toggle('cls', cls); s.dot.classList.toggle('cls', cls); } this.labSize.clear(); }
  late() {
    if (!this.phase || !this.dom) return; const cam = engine.camera, P = this.P; cam.updateMatrixWorld(); this.m?.root?.updateMatrixWorld(true);
    const R = P.R || 0.55, W = innerWidth, H = innerHeight, proj = (v) => { const z = v.project(cam).z; return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, z }; };
    const ctr = proj(_c.set(P.x, P.y, 0)), right = _r.setFromMatrixColumn(cam.matrixWorld, 0), edge = proj(_v.set(P.x, P.y, 0).addScaledVector(right, R)), rpx = Math.max(24, Math.abs(edge.x - ctr.x));
    const camZ = _u.set(P.x, P.y, 0).applyMatrix4(cam.matrixWorldInverse).z;
    const spot = `${Math.round(ctr.x)}|${Math.round(ctr.y)}|${Math.round(rpx)}`; if (spot !== this.spotKey) { this.spotKey = spot; const ds = this.dimEl.style; ds.setProperty('--cx', Math.round(ctr.x) + 'px'); ds.setProperty('--cy', Math.round(ctr.y) + 'px'); ds.setProperty('--cr', Math.round(rpx * 1.6) + 'px'); } // spotlight on the soldier
    const over = this.tab === 'body' && !this.sel && this.phase !== 'out', A = this.area || { l: 16, r: W - 16, t: 90, b: H - 50 };
    const cols = { [-1]: [], 1: [] };
    for (const [k, s] of this.spotEls) {
      const show = this.tab === 'body' && this.phase !== 'out' && (k !== 'gun' || !!this.anchor('gun', _w)), p = show && this.anchor(k, _w) ? (() => { const vz = _v.copy(_w).applyMatrix4(cam.matrixWorldInverse).z; const q = proj(_w); q.rear = vz < camZ - R * 0.25; return q; })() : null;
      const vis = p && p.z < 1; s.dot.style.visibility = vis ? 'visible' : 'hidden'; s.p = vis ? p : null;
      if (vis) { s.dot.style.transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px)`; s.dot.classList.toggle('rear', !!p.rear); s.dot.classList.toggle('sel', this.sel === k); s.dot.classList.toggle('hov', this.hov === k); }
      const labOn = vis && over; s.lab.style.visibility = labOn ? 'visible' : 'hidden'; s.ln.style.visibility = s.sh.style.visibility = labOn ? 'visible' : 'hidden';
      if (labOn) { const dx = p.x - ctr.x; if (Math.abs(dx) > rpx * 0.45) s.side = dx < 0 ? -1 : 1; else s.side = PART[k].side || s.side; cols[s.side].push(s); s.k = k; }
    }
    if (over) { // balance the two columns: a column that can't fit hands its most inward labels to the other side
      const hOf = (s) => (this.labSize.get(s.k)?.h || 44) + 10, tot = (l) => l.reduce((a, s) => a + hOf(s), 0), cap = A.b - A.t + 10;
      for (let i = 0; i < 6; i++) { const big = tot(cols[-1]) > tot(cols[1]) ? -1 : 1, L = cols[big], O = cols[-big]; if (tot(L) <= cap || L.length < 2) break;
        let j = 0; for (let n = 1; n < L.length; n++) if ((L[n].p.x - ctr.x) * big < (L[j].p.x - ctr.x) * big) j = n;
        if (tot(O) + hOf(L[j]) > cap) break; const s = L.splice(j, 1)[0]; s.side = -big; O.push(s); }
      for (const side of [-1, 1]) this.layoutCol(cols[side], side, ctr, rpx, A);
    }
    // selected part: a leader from the part to the dossier panel
    const sp = this.sel && this.tab === 'body' ? this.spotEls.get(this.sel) : null;
    if (sp?.p && this.phase !== 'out') { const pr = this.panel.getBoundingClientRect(), ic = this.panel.querySelector('.lo-pico')?.getBoundingClientRect(), y2 = Math.round(ic ? ic.top + ic.height / 2 : pr.top + 60), x2 = Math.round(pr.left + 2), x1 = Math.round(sp.p.x), y1 = Math.round(sp.p.y), ex = Math.round(Math.max(x1 + 30, x2 - 48));
      const pts = `${x1},${y1} ${ex - Math.abs(y2 - y1) * 0.0},${y1} ${ex},${y1} ${x2 - 24},${y2} ${x2},${y2}`; this.focusLn.setAttribute('points', pts); this.focusSh.setAttribute('points', pts); this.focusLn.style.setProperty('--c', classified(this.sel) ? '#8a90a0' : PART[this.sel].col); this.focusLn.style.visibility = this.focusSh.style.visibility = 'visible'; }
    else this.focusLn.style.visibility = this.focusSh.style.visibility = 'hidden';
    // scan sweep counter + live telemetry readout (10 Hz)
    if (this.phase === 'in' && this.scanPct) this.scanPct.textContent = `${String(Math.min(100, Math.round((this.pt / IN_T) * 100))).padStart(3, '0')}%`;
    if ((this.roT = (this.roT || 0) - (engine.realDt || 0.016)) <= 0) { this.roT = 0.1; const c = this.cam; this.readout.innerHTML = `<i class="lo-recdot"></i>REC <b>SPECIMEN 0451</b> X ${P.x.toFixed(2)} Y ${P.y.toFixed(2)} <b>ZOOM</b> ${(1 / (this.orbit.zoom || 1)).toFixed(2)}X <b>YAW</b> ${Math.round((c.yaw * 180) / Math.PI)}° <b>T</b> ${new Date().toTimeString().slice(0, 8)}`; }
    for (const im of this.anim || []) { const f = Math.floor(this.t * 8) % 8; if (im.dataset.f !== String(f)) { im.dataset.f = f; const u = iconURL(im.dataset.anim, f); if (u) im.src = u; } }
  }
  layoutCol(list, side, ctr, rpx, A) {
    if (!list.length) return; const gap = 10;
    for (const s of list) { if (!this.labSize.has(s.k)) this.labSize.set(s.k, { w: s.lab.offsetWidth || 160, h: s.lab.offsetHeight || 44 }); s.sz = this.labSize.get(s.k); }
    list.sort((a, b) => a.p.y - b.p.y);
    const colX = side < 0 ? Math.max(A.l, ctr.x - rpx * 1.5 - 40) : Math.min(A.r, ctr.x + rpx * 1.5 + 40);
    let y = -Infinity; for (const s of list) { s.y = Math.max(s.p.y - s.sz.h / 2, y); y = s.y + s.sz.h + gap; }
    let over = y - gap - A.b; if (over > 0) { for (let i = list.length - 1; i >= 0; i--) { const s = list[i], lim = i === list.length - 1 ? A.b - s.sz.h : list[i + 1].y - gap - s.sz.h; s.y = Math.min(s.y, lim); } }
    for (let i = 0; i < list.length; i++) { const s = list[i]; s.y = Math.max(s.y, i ? list[i - 1].y + list[i - 1].sz.h + gap : A.t); }
    for (const s of list) {
      const w = s.sz.w, lx = side < 0 ? Math.max(A.l, colX - w) : Math.min(colX, A.r - w), ly = Math.round(s.y);
      s.lab.style.transform = `translate(${Math.round(lx)}px,${ly}px)`; s.lab.classList.toggle('l', side < 0); s.lab.classList.toggle('hov', this.hov === s.k);
      const ey = ly + Math.round(s.sz.h / 2), ex = side < 0 ? Math.round(lx + w) : Math.round(lx), kx = ex + (side < 0 ? 14 : -14), x1 = Math.round(s.p.x), y1 = Math.round(s.p.y);
      const pts = `${x1},${y1} ${kx},${ey} ${ex},${ey}`; s.ln.setAttribute('points', pts); s.sh.setAttribute('points', pts); s.ln.classList.toggle('hov', this.hov === s.k); s.ln.classList.toggle('rear', !!s.p.rear);
    }
  }
}
const _fogC = new THREE.Color(0x140a22), _rimC = new THREE.Color(0x9b5cff);
const ownsCount = () => WEAPON_ORDER.filter((id) => ownsGun(id)).length;
if (typeof window !== 'undefined') window.__LoadoutScreen = LoadoutScreen;
