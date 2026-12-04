// M: the body chart. Round 6, after Limbo Phobia's survey map: a dark plotter glass sunk in a riveted sage-steel housing
// (cell/pxkit.js pxFrame), what you have scouted drawn on it in amber phosphor, names floating over it in Alagard. Rooms auto-laid-out from their door
// connections (every region CONTENT adds is picked up automatically: BFS from 'lonely', disconnected rooms parked to
// the right); explored rooms drawn as cave silhouettes (paper open space, region-tinted tissue, ink edges), neighbours as
// dashed "unscouted" boxes. Markers: you (coral ping), benches (mint cross), bosses (skull), your husk (shade). Rendered at
// UI art-pixel resolution (1 canvas px = 1 art px); zoom is an integer number of art px per tile so edges stay sharp.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { ROOMS } from '../world/rooms.js';
import { S } from '../game/state.js';
import { clamp } from '../core/math.js';
import { cv, outline, artPx, sprite, skin, mix, hex, pxText as kitText } from './pix.js';
import { pxFrame, pxHazard, pxVent, pxLamps, pxWeld } from './cell/pxkit.js';
import { regionName } from './hud.js';
import { getIconSprite } from './icons3d.js';
import audio from '../audio/audio.js';

const sfx = (n) => { try { audio.play(n); } catch {} };
const INK = '#06090a', PAPER = '#fbf9f2', GLASS = '#0c1411', AMB = '#ffc85a', CREAM = '#fff4cf';
const REGION_COL = { intro: 0xe58a7c, bloodstream: 0xe8604c, crossroads: 0xd9a04a, lymph: 0xc9b84a, marrow: 0xe8704c, liver: 0x86b04a, heart: 0xe0704a, brain: 0x6ea6d8 };
const regions = () => ROOMS.__regions || {};
const tints = {};
function tint(r) {
  if (tints[r]) return tints[r]; let c = regions()[r]?.color ?? REGION_COL[r]; if (c == null) { let n = 7; for (const ch of String(r)) n = (n * 31 + ch.charCodeAt(0)) >>> 0; c = [0xe8604c, 0x6ea6d8, 0x86b04a, 0xd9a04a, 0x9a7fd4][n % 5]; }
  const h = hex(c); return (tints[r] = { light: mix(h, GLASS, 0.8), mid: mix(h, GLASS, 0.3), edge: mix(AMB, h, 0.3), label: mix(h, '#ffffff', 0.45) });
}
let LAYOUT = null, LAYOUT_N = 0;
function parse(def) {
  const rows = def.map.replace(/^\n+|\n+$/g, '').split('\n'), H = rows.length, W = Math.max(...rows.map((r) => r.length)); const doors = {}; const open = new Uint8Array(W * H);
  rows.forEach((r, ri) => { for (let c = 0; c < W; c++) { const ch = r[c] ?? '#'; const y = H - 1 - ri; if (ch !== '#') open[y * W + c] = 1; if (/[0-9]/.test(ch)) { const d = (doors[ch] ||= { xs: [], ys: [] }); d.xs.push(c); d.ys.push(y); } } });
  for (const d of Object.values(doors)) { d.cx = d.xs.reduce((a, b) => a + b) / d.xs.length; d.cy = d.ys.reduce((a, b) => a + b) / d.ys.length; d.edge = Math.min(...d.xs) === 0 ? 'L' : Math.max(...d.xs) === W - 1 ? 'R' : Math.min(...d.ys) === 0 ? 'D' : 'U'; }
  return { W, H, doors, open, isOpen: (x, y) => x >= 0 && y >= 0 && x < W && y < H && open[y * W + x] === 1 };
}
function layout() {
  const ids = Object.keys(ROOMS); if (LAYOUT && LAYOUT_N === ids.length) return LAYOUT; LAYOUT_N = ids.length;
  const P = {}, out = {}; for (const id of ids) { try { if (ROOMS[id]?.map) P[id] = parse(ROOMS[id]); } catch {} }
  const root = P.lonely ? 'lonely' : ids.find((k) => P[k]); const q = [root]; out[root] = { x: 0, y: 0 };
  while (q.length) {
    const a = q.shift(), A = P[a], pa = out[a];
    for (const [did, ex] of Object.entries(ROOMS[a].exits || {})) {
      const b = ex?.[0]; if (!b || out[b] || !P[b] || b === 'home' || b === 'panic') continue; const d = A.doors[did], B = P[b], e = B.doors[ex[1]]; if (!d || !e) continue; let x, y;
      if (d.edge === 'R') { x = pa.x + A.W + 1; y = pa.y + d.cy - e.cy; } else if (d.edge === 'L') { x = pa.x - B.W - 1; y = pa.y + d.cy - e.cy; } else if (d.edge === 'U') { y = pa.y + A.H + 1; x = pa.x + d.cx - e.cx; } else { y = pa.y - B.H - 1; x = pa.x + d.cx - e.cx; }
      out[b] = { x: Math.round(x), y: Math.round(y) }; q.push(b);
    }
  }
  // anything unreachable from the root (intro rooms, detached test rooms): parked in a column to the right
  let mx = -1e9; for (const [id, p] of Object.entries(out)) mx = Math.max(mx, p.x + P[id].W); let py = 0;
  for (const id of ids) if (P[id] && !out[id] && id !== 'home' && id !== 'panic' && ROOMS[id].region !== 'intro') { out[id] = { x: mx + 8, y: py }; py -= P[id].H + 3; }
  return (LAYOUT = { P, pos: out });
}
const label = (t, col, font = 'RuneMono', size = 12) => kitText(t, col, font, size, { outline: PAPER });
const SPR = {};
const CROSS = () => SPR.med || (SPR.med = outline(sprite(['.ppp.', 'pphpp', 'phhhp', 'pphpp', '.ppp.'], { p: '#3f9a5c', h: '#ffffff' }), INK));
const SKULL = () => SPR.sk || (SPR.sk = outline(sprite(['.rrrrr.', 'rrrrrrr', 'r##r##r', 'r##r##r', 'rrr#rrr', '.rrrrr.', '.r.r.r.'], { r: '#f6a38f', '#': '#9c2a22' }), INK));

export class MapView {
  constructor(ui) { this.ui = ui; this.el = null; }
  toggle() { if (this.el) this.close(); else this.open(); }
  open() {
    const g = this.ui.game; if (!g || g.cutscene || this.ui.open) return; g.paused = true; engine.timeScale = 0; sfx('ui_open'); g.hud?.show(false);
    const R0 = ROOMS[S.room], rg = R0?.region, RG = regions()[rg] || {};
    const el = (this.el = document.createElement('div')); el.className = 'mapview';
    el.innerHTML = `<div class="mhouse"><header><b class="ptitle">Map</b><em>${(RG.card ? RG.card + ' · ' : '') + regionName(rg)}</em><span class="where"></span></header>
      <div class="mwrap"><div class="mglass"><canvas></canvas><div class="mlabs"></div><span class="mzoom"></span></div></div>
      <footer><span data-lg="you">You</span><span data-lg="nurse">Nurse · Rest</span><span data-lg="boss">Boss</span>${S.shade ? '<span data-lg="shade">Your Husk</span>' : ''}<span data-lg="unk">Unscouted</span><span class="k"><kbd>M</kbd><kbd>Esc</kbd> Close · Drag · Wheel Zoom</span></footer></div>`;
    this.ui.layer.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    // the housing (sage steel, the bottom lip's vent, hazard strip and lamps) and the plotter glass in its bezel
    const scale = () => Math.max(1, Math.min(3, Math.round(artPx()))), house = el.querySelector('.mhouse');
    const fit = (c, x, y, w, ht) => { const by = y + ht - 7; pxVent(c, x + 16, by, Math.min(36, Math.floor(w * 0.1)), 4); pxHazard(c, x + Math.floor(w * 0.4), by + 1, Math.floor(w * 0.2), 3, 5); pxLamps(c, x + w - 34, by + 2, ['g', 'a', 0]); if (ht > 90) { pxWeld(c, x + 2, y + Math.floor(ht * 0.3), Math.floor(ht * 0.4), false); pxWeld(c, x + w - 5, y + Math.floor(ht * 0.3), Math.floor(ht * 0.4), false); } };
    this.frames = [pxFrame(house, { tone: 'sage', seed: 41, wear: 0.7, chamfer: 8, scale, extra: fit }), pxFrame(el.querySelector('.mwrap'), { tone: 'dark', seed: 44, well: 3, wellTint: 0x0c1411, screws: false, wear: 0.2, chamfer: 4, scale })];
    // the legend's marks: the same pixel sprites the glass uses
    const lg = { you: () => { const c = cv(9, 9), g = c.getContext('2d'); g.fillStyle = '#ff8a6c'; for (const [x, y] of [[0, 4], [8, 4], [4, 0], [4, 8], [1, 1], [7, 1], [1, 7], [7, 7]]) g.fillRect(x, y, 1, 1); g.fillStyle = CREAM; g.fillRect(2, 2, 5, 5); g.fillStyle = '#e8604c'; g.fillRect(3, 3, 3, 3); return c; },
      nurse: () => CROSS(), boss: () => SKULL(), shade: () => { const c = cv(10, 10); c.getContext('2d').drawImage(getIconSprite('shade', 0), 0, 0, 20, 20, 0, 0, 10, 10); return c; },
      unk: () => { const c = cv(9, 9), g = c.getContext('2d'); g.fillStyle = '#8a7240'; for (let i = 0; i < 9; i += 2) { g.fillRect(i, 0, 1, 1); g.fillRect(i, 8, 1, 1); g.fillRect(0, i, 1, 1); g.fillRect(8, i, 1, 1); } return c; } };
    for (const sp of el.querySelectorAll('footer [data-lg]')) { const src = lg[sp.dataset.lg]?.(); if (!src) continue; const c = cv(src.width, src.height); c.getContext('2d').drawImage(src, 0, 0); c.style.width = src.width * scale() + 'px'; c.style.height = src.height * scale() + 'px'; sp.prepend(c); }
    el.querySelector('.where').textContent = R0?.name || ''; this.cv = el.querySelector('.mglass canvas'); this.wrap = el.querySelector('.mglass'); this.labEl = el.querySelector('.mlabs'); this.labPool = []; this.zEl = el.querySelector('.mzoom'); this.t = 0;
    const L = layout(), cur = L.pos[S.room] || { x: 0, y: 0 }, cp = L.P[S.room];
    this.cam = { x: cur.x + (cp?.W || 0) / 2, y: cur.y + (cp?.H || 0) / 2, z: 3 }; let drag = null;
    this.cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY, this.cam.x, this.cam.y]; this.cv.setPointerCapture(e.pointerId); };
    this.cv.onpointermove = (e) => { if (drag) { const k = this.cam.z * artPx(); this.cam.x = drag[2] - (e.clientX - drag[0]) / k; this.cam.y = drag[3] + (e.clientY - drag[1]) / k; } };
    this.cv.onpointerup = () => (drag = null); this.cv.onwheel = (e) => { e.preventDefault(); this.cam.z = clamp(this.cam.z + (e.deltaY > 0 ? -1 : 1), 1, 8); sfx('ui_tick'); };
    let armed = false; // engine.on runs listeners added mid-frame in the same frame: ignore the key press that opened the map
    this.off = engine.on((dt, raw) => {
      this.t += raw; const sp = 40 * raw / this.cam.z;
      if (input.key?.('KeyA') || input.key?.('ArrowLeft')) this.cam.x -= sp; if (input.key?.('KeyD') || input.key?.('ArrowRight')) this.cam.x += sp;
      if (input.key?.('KeyW') || input.key?.('ArrowUp')) this.cam.y += sp; if (input.key?.('KeyS') || input.key?.('ArrowDown')) this.cam.y -= sp;
      this.draw(); if (armed && (input.hit('KeyM') || input.hit('Escape'))) this.close(); armed = true;
    });
  }
  close() { if (!this.el) return; const el = this.el; this.el = null; el.classList.remove('on'); setTimeout(() => { this.frames?.forEach((f) => f.dispose()); el.remove(); }, 250); this.off(); sfx('ui_close'); const g = this.ui.game; g.paused = false; engine.timeScale = 1; g.hud?.show(true); }
  // names float over the glass as Alagard words (a small pool of spans, moved each frame)
  labels(list, px) {
    const pool = this.labPool; while (pool.length < list.length) { const b = document.createElement('b'); this.labEl.appendChild(b); pool.push(b); }
    pool.forEach((b, i) => { const L = list[i]; if (!L) { if (b.style.display !== 'none') b.style.display = 'none'; return; } const [t, x, y, cls, col] = L; if (b.textContent !== t) b.textContent = t; if (b.className !== cls) b.className = cls; b.style.display = ''; b.style.color = col || ''; b.style.left = Math.round(x * px) + 'px'; b.style.top = Math.round(y * px) + 'px'; });
  }
  draw() {
    const px = artPx(), c = this.cv, W = Math.floor(this.wrap.clientWidth / px), H = Math.floor(this.wrap.clientHeight / px); if (W < 4 || H < 4) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = W * px + 'px'; c.style.height = H * px + 'px'; c.style.left = c.style.top = '0px'; }
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = GLASS; g.fillRect(0, 0, W, H); const LB = [];
    const L = layout(), z = this.cam.z, ox = Math.round(W / 2 - this.cam.x * z), oy = Math.round(H / 2 + this.cam.y * z), tx = (x) => ox + Math.round(x * z), ty = (y) => oy - Math.round(y * z), t = this.t, blink = Math.floor(t * 3) % 2 === 0;
    this.zEl.textContent = `×${z}`;
    // chart grid: faint dots every 4 tiles, small crosses every 16
    for (let gx = Math.floor(-ox / z / 4) * 4; tx(gx) < W; gx += 4) for (let gy = Math.floor((oy - H) / z / 4) * 4; ty(gy) > 0; gy += 4) { const X = tx(gx), Y = ty(gy), big = gx % 16 === 0 && gy % 16 === 0; g.fillStyle = big ? '#2e4238' : '#1a2822'; g.fillRect(X, Y, 1, 1); if (big) { g.fillRect(X - 2, Y, 5, 1); g.fillRect(X, Y - 2, 1, 5); } }
    const known = new Set(Object.keys(S.visited || {})); known.add(S.room); const adj = new Set(); for (const id of known) for (const ex of Object.values(ROOMS[id]?.exits || {})) if (ex?.[0] && !known.has(ex[0])) adj.add(ex[0]);
    const regBox = {};
    for (const [id, p] of Object.entries(L.pos)) {
      const R = L.P[id], def = ROOMS[id], vis = known.has(id), here = id === S.room; if (!vis && !adj.has(id)) continue;
      const x0 = tx(p.x), y0 = ty(p.y + R.H), w = R.W * z, h = R.H * z;
      if (vis) { const b = (regBox[def.region] ||= [1e9, 1e9, -1e9, -1e9]); b[0] = Math.min(b[0], x0); b[1] = Math.min(b[1], y0); b[2] = Math.max(b[2], x0 + w); b[3] = Math.max(b[3], y0 + h); }
      if (x0 > W || y0 > H || x0 + w < 0 || y0 + h < 0) continue;
      if (!vis) { // dashed box + "?"
        g.fillStyle = '#8a7240'; for (let i = 0; i < w; i += 3) { g.fillRect(x0 + i, y0, 1, 1); g.fillRect(x0 + i, y0 + h - 1, 1, 1); } for (let i = 0; i < h; i += 3) { g.fillRect(x0, y0 + i, 1, 1); g.fillRect(x0 + w - 1, y0 + i, 1, 1); }
        LB.push(['?', x0 + w / 2, y0 + h / 2, 'q']); continue;
      }
      const T = tint(def.region), edge = here ? CREAM : T.edge;
      g.fillStyle = here ? mix(AMB, GLASS, 0.72) : T.light; g.fillRect(x0, y0, w, h);
      g.fillStyle = here ? mix(AMB, GLASS, 0.5) : mix(AMB, GLASS, 0.8);
      for (let cy = 0; cy < R.H; cy++) for (let cx = 0; cx < R.W; cx++) if (R.isOpen(cx, cy)) g.fillRect(tx(p.x + cx), ty(p.y + cy + 1), z, z);
      g.fillStyle = edge; // ink the cave edges: open tile sides that face tissue
      for (let cy = 0; cy < R.H; cy++) for (let cx = 0; cx < R.W; cx++) {
        if (!R.isOpen(cx, cy)) continue; const X = tx(p.x + cx), Y = ty(p.y + cy + 1);
        if (cy + 1 < R.H && !R.isOpen(cx, cy + 1)) g.fillRect(X, Y, z, 1); if (cy > 0 && !R.isOpen(cx, cy - 1)) g.fillRect(X, Y + z - 1, z, 1);
        if (cx > 0 && !R.isOpen(cx - 1, cy)) g.fillRect(X, Y, 1, z); if (cx + 1 < R.W && !R.isOpen(cx + 1, cy)) g.fillRect(X + z - 1, Y, 1, z);
      }
      g.fillStyle = here ? (blink ? AMB : CREAM) : T.mid; g.fillRect(x0 - 1, y0 - 1, w + 2, 1); g.fillRect(x0 - 1, y0 + h, w + 2, 1); g.fillRect(x0 - 1, y0, 1, h); g.fillRect(x0 + w, y0, 1, h);
      if (def.map.includes('N')) { const s = CROSS(); g.drawImage(s, x0 + w - s.width - 2, y0 + 2); }
      if ((id === 'gum_breach' && !S.flags.boss1) || (def.boss && !S.flags[def.boss])) { const s = SKULL(); if (blink || !here) g.drawImage(s, Math.round(x0 + w / 2 - s.width / 2), Math.round(y0 + h / 2 - s.height / 2)); }
      if (here || z >= 4) LB.push([def.name, x0 + w / 2, y0 - 2, here ? 'here' : '']);
    }
    // region names over their explored rooms (DOM, Alagard, placed in art px)
    for (const [r, b] of Object.entries(regBox)) LB.push([regionName(r), (b[0] + b[2]) / 2, b[1] - 3 - Math.ceil(24 / px), 'reg', tint(r).label]);
    // your husk (shade): where your glucose waits
    const sh = S.shade, sp = sh && L.pos[sh.room];
    if (sp && known.has(sh.room)) { const ic = getIconSprite('shade', 0), X = tx(sp.x + sh.x), Y = ty(sp.y + sh.y); g.drawImage(ic, 0, 0, 20, 20, X - 5, Y - 5 - (blink ? 1 : 0), 10, 10); }
    // you: expanding ping + core
    const p = L.pos[S.room], PL = this.ui.game?.player;
    if (p && PL) { const X = tx(p.x + PL.x), Y = ty(p.y + PL.y), r = 3 + (Math.floor(t * 6) % 5); g.fillStyle = '#ff8a6c'; for (let k = -r; k <= r; k += 2) { g.fillRect(X + k, Y - r, 1, 1); g.fillRect(X + k, Y + r, 1, 1); g.fillRect(X - r, Y + k, 1, 1); g.fillRect(X + r, Y + k, 1, 1); } g.fillStyle = CREAM; g.fillRect(X - 2, Y - 2, 5, 5); g.fillStyle = '#e8604c'; g.fillRect(X - 1, Y - 1, 3, 3); }
    // the glass: scanlines and a faint bloom at the centre
    g.fillStyle = 'rgba(0, 0, 0, 0.22)'; for (let y = 1; y < H; y += 2) g.fillRect(0, y, W, 1);
    this.labels(LB, px);
  }
}
