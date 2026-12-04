// M: tactical body map in crisp pixel art. Rooms auto-laid-out from their door connections; visited rooms revealed,
// neighbours shown as dashed "unscouted" sectors. Rendered at UI art-pixel resolution (1 canvas px = 1 art px) and scaled
// with image-rendering: pixelated; zoom is an integer number of art px per map tile so every edge stays sharp.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { ROOMS } from '../world/rooms.js';
import { S } from '../game/state.js';
import { clamp } from '../core/math.js';
import { C, cv, outline, artPx, SPRITES, sprite } from './pix.js';
import audio from '../audio/audio.js';

const sfx = (n) => { try { audio.play(n); } catch {} };
let LAYOUT = null;
function parse(def) {
  const rows = def.map.replace(/^\n+|\n+$/g, '').split('\n'), H = rows.length, W = Math.max(...rows.map((r) => r.length)); const doors = {}; const open = [];
  rows.forEach((r, ri) => { for (let c = 0; c < W; c++) { const ch = r[c] ?? '#'; const y = H - 1 - ri; if (ch !== '#') open.push([c, y, /[0-9]/.test(ch)]); if (/[0-9]/.test(ch)) { const d = (doors[ch] ||= { xs: [], ys: [] }); d.xs.push(c); d.ys.push(y); } } });
  for (const d of Object.values(doors)) { d.cx = d.xs.reduce((a, b) => a + b) / d.xs.length; d.cy = d.ys.reduce((a, b) => a + b) / d.ys.length; d.edge = Math.min(...d.xs) === 0 ? 'L' : Math.max(...d.xs) === W - 1 ? 'R' : Math.min(...d.ys) === 0 ? 'D' : 'U'; }
  return { W, H, doors, open };
}
function layout() {
  if (LAYOUT) return LAYOUT; const P = {}, out = {}; for (const [id, def] of Object.entries(ROOMS)) P[id] = parse(def);
  const q = ['lonely']; out.lonely = { x: 0, y: 0 };
  while (q.length) { const a = q.shift(), A = P[a], pa = out[a]; for (const [did, ex] of Object.entries(ROOMS[a].exits || {})) { const b = ex[0]; if (out[b] || !P[b] || b === 'home' || b === 'panic') continue; const d = A.doors[did], B = P[b], e = B.doors[ex[1]]; if (!d || !e) continue; let x, y;
    if (d.edge === 'R') { x = pa.x + A.W + 1; y = pa.y + d.cy - e.cy; } else if (d.edge === 'L') { x = pa.x - B.W - 1; y = pa.y + d.cy - e.cy; } else if (d.edge === 'U') { y = pa.y + A.H + 1; x = pa.x + d.cx - e.cx; } else { y = pa.y - B.H - 1; x = pa.x + d.cx - e.cx; }
    out[b] = { x: Math.round(x), y: Math.round(y) }; q.push(b); } }
  return (LAYOUT = { P, pos: out });
}
// crisp pixel text: render at the font's native size, threshold alpha, 1px outline (cached)
const TXT = new Map();
function pxText(text, col, font = 'Superwide', size = 10) {
  const key = text + col + font; let c = TXT.get(key); if (c) return c;
  const m = cv(1, 1).getContext('2d'); m.font = `${size}px "${font}"`; const w = Math.ceil(m.measureText(text).width) + 2, hgt = size + 4;
  const t = cv(w, hgt), g = t.getContext('2d', { willReadFrequently: true }); g.font = `${size}px "${font}"`; g.textBaseline = 'top'; g.fillStyle = col; g.fillText(text, 1, 1);
  const id = g.getImageData(0, 0, w, hgt), d = id.data; for (let i = 3; i < d.length; i += 4) d[i] = d[i] > 110 ? 255 : 0; g.putImageData(id, 0, 0);
  c = outline(t, C.void); TXT.set(key, c); if (TXT.size > 160) TXT.delete(TXT.keys().next().value); return c;
}
const MED = () => SPRITES._med || (SPRITES._med = outline(sprite(['..p..', '..p..', 'ppppp', '..p..', '..p..'], { p: '#ffffff' }), '#a01a68'));

export class MapView {
  constructor(ui) { this.ui = ui; this.el = null; }
  toggle() { if (this.el) this.close(); else this.open(); }
  open() {
    const g = this.ui.game; if (!g || g.cutscene || this.ui.open) return; g.paused = true; engine.timeScale = 0; sfx('ui_open'); g.hud?.show(false);
    const cross = ROOMS[S.room]?.region === 'crossroads', title = cross ? 'THE CROSSROADS' : 'THE BLOODSTREAM';
    const el = (this.el = document.createElement('div')); el.className = 'mapview';
    el.innerHTML = `<header><div class="mk"><i></i>TACTICAL MAP // ${cross ? 'CH.II' : 'CH.I'}</div><h2 class="t3d ${cross ? 'cyan' : 'pink'}">${title}</h2><span class="where"></span></header>
      <div class="mwrap"><canvas></canvas><span class="mzoom"></span></div>
      <footer><span><i class="lg you"></i>YOU</span><span><i class="lg nurse"></i>NURSE MARI</span><span><i class="lg boss"></i>HOSTILE</span><span><i class="lg unk"></i>UNSCOUTED</span><span class="k"><kbd>M</kbd><kbd>ESC</kbd> CLOSE · DRAG PAN · WHEEL ZOOM</span></footer>`;
    this.ui.layer.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    el.querySelector('.where').textContent = (ROOMS[S.room]?.name || '').toUpperCase(); this.cv = el.querySelector('canvas'); this.wrap = el.querySelector('.mwrap'); this.zEl = el.querySelector('.mzoom'); this.t = 0;
    const L = layout(), cur = L.pos[S.room] || L.pos.lonely, cp = L.P[S.room];
    this.cam = { x: cur.x + (cp?.W || 0) / 2, y: cur.y + (cp?.H || 0) / 2, z: 4 }; let drag = null;
    this.cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY, this.cam.x, this.cam.y]; this.cv.setPointerCapture(e.pointerId); };
    this.cv.onpointermove = (e) => { if (drag) { const k = this.cam.z * artPx(); this.cam.x = drag[2] - (e.clientX - drag[0]) / k; this.cam.y = drag[3] + (e.clientY - drag[1]) / k; } };
    this.cv.onpointerup = () => (drag = null); this.cv.onwheel = (e) => { e.preventDefault(); this.cam.z = clamp(this.cam.z + (e.deltaY > 0 ? -1 : 1), 1, 9); sfx('ui_tick'); };
    let armed = false; // engine.on runs listeners added mid-frame in the same frame: ignore the key press that opened the map
    this.off = engine.on((dt, raw) => { this.t += raw; this.draw(); if (armed && (input.hit('KeyM') || input.hit('Escape'))) this.close(); armed = true; });
  }
  close() { if (!this.el) return; const el = this.el; this.el = null; el.classList.remove('on'); setTimeout(() => el.remove(), 250); this.off(); sfx('ui_close'); const g = this.ui.game; g.paused = false; engine.timeScale = 1; g.hud?.show(true); }
  draw() {
    const px = artPx(), c = this.cv, W = Math.floor(this.wrap.clientWidth / px), H = Math.floor(this.wrap.clientHeight / px); if (W < 4 || H < 4) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; c.style.width = W * px + 'px'; c.style.height = H * px + 'px'; }
    const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.fillStyle = C.void; g.fillRect(0, 0, W, H);
    const L = layout(), z = this.cam.z, ox = Math.round(W / 2 - this.cam.x * z), oy = Math.round(H / 2 + this.cam.y * z), tx = (x) => ox + Math.round(x * z), ty = (y) => oy - Math.round(y * z), t = this.t, blink = Math.floor(t * 3) % 2 === 0;
    this.zEl.textContent = `ZOOM ×${z}`;
    // grid: granule dots every 4 tiles, brighter crosses every 16
    for (let gx = Math.floor((-ox) / z / 4) * 4; tx(gx) < W; gx += 4) for (let gy = Math.floor((oy - H) / z / 4) * 4; ty(gy) > 0; gy += 4) { const X = tx(gx), Y = ty(gy), big = gx % 16 === 0 && gy % 16 === 0; g.fillStyle = big ? '#3a2a5e' : '#1e1434'; g.fillRect(X, Y, 1, 1); if (big) { g.fillRect(X - 2, Y, 5, 1); g.fillRect(X, Y - 2, 1, 5); } }
    const known = new Set(Object.keys(S.visited || {})); known.add(S.room); const adj = new Set(); for (const id of known) for (const ex of Object.values(ROOMS[id]?.exits || {})) if (!known.has(ex[0])) adj.add(ex[0]);
    const labels = [];
    for (const [id, p] of Object.entries(L.pos)) {
      const R = L.P[id], vis = known.has(id), here = id === S.room; if (!vis && !adj.has(id)) continue;
      const x0 = tx(p.x), y0 = ty(p.y + R.H), w = R.W * z, h = R.H * z; if (x0 > W || y0 > H || x0 + w < 0 || y0 + h < 0) continue;
      if (!vis) { // dashed outline + "?"
        g.fillStyle = '#43306e'; for (let i = 0; i < w; i += 3) { g.fillRect(x0 + i, y0, 1, 1); g.fillRect(x0 + i, y0 + h - 1, 1, 1); } for (let i = 0; i < h; i += 3) { g.fillRect(x0, y0 + i, 1, 1); g.fillRect(x0 + w - 1, y0 + i, 1, 1); }
        const q = pxText('?', '#5e4c86', 'Blocky', 12); g.drawImage(q, Math.round(x0 + w / 2 - q.width / 2), Math.round(y0 + h / 2 - q.height / 2)); continue;
      }
      // room body: membrane frame, cytoplasm fill, tunnels
      g.fillStyle = C.void; g.fillRect(x0 - 2, y0 - 2, w + 4, h + 4);
      g.fillStyle = here ? (blink ? C.atp : '#a07a20') : '#3a1a7a'; g.fillRect(x0 - 1, y0 - 1, w + 2, h + 2);
      g.fillStyle = here ? '#2a1640' : '#170d29'; g.fillRect(x0, y0, w, h);
      const fill = here ? '#ff8fc8' : '#7a4ab0', top = here ? '#ffd0e4' : '#a07ad8';
      for (const [cx, cy] of R.open) { const X = tx(p.x + cx), Y = ty(p.y + cy + 1); g.fillStyle = fill; g.fillRect(X, Y, z, z); }
      if (z >= 3) for (const [cx, cy] of R.open) { if (R.open.some(([a, b]) => a === cx && b === cy + 1)) continue; const X = tx(p.x + cx), Y = ty(p.y + cy + 1); g.fillStyle = top; g.fillRect(X, Y, z, 1); }
      for (const d of Object.values(R.doors)) { const X = tx(p.x + d.cx + 0.5), Y = ty(p.y + d.cy + 0.5); g.fillStyle = C.void; g.fillRect(X - 2, Y - 2, 4, 4); g.fillStyle = C.cyto; g.fillRect(X - 1, Y - 1, 2, 2); }
      const def = ROOMS[id];
      if (def.map.includes('N')) { const s = MED(); g.drawImage(s, x0 + w - s.width - 2, y0 + 2); }
      if ((id === 'gum_breach' && !S.flags.boss1) || (def.boss && !S.flags[def.boss])) { const s = SPRITES.skull; if (s && (blink || !here)) g.drawImage(s, Math.round(x0 + w / 2 - s.width / 2), Math.round(y0 + h / 2 - s.height / 2)); }
      labels.push([def.name.toUpperCase(), x0 + w / 2, y0 - 3, here]);
    }
    for (const [txt, x, y, here] of labels) { const s = pxText(txt, here ? '#fff6a8' : '#d8c8f0'); g.drawImage(s, Math.round(x - s.width / 2), y - s.height); }
    // player blip: pulsing ring + core
    const p = L.pos[S.room], P = this.ui.game?.player;
    if (p && P) { const X = tx(p.x + P.x), Y = ty(p.y + P.y), r = 3 + (Math.floor(t * 6) % 4); g.fillStyle = 'rgba(255,247,236,0.5)'; for (let a = 0; a < 24; a++) { const q = (a / 24) * Math.PI * 2; g.fillRect(Math.round(X + Math.cos(q) * r), Math.round(Y + Math.sin(q) * r), 1, 1); } g.fillStyle = C.void; g.fillRect(X - 2, Y - 2, 5, 5); g.fillStyle = '#ffffff'; g.fillRect(X - 1, Y - 1, 3, 3); g.fillStyle = C.dna; g.fillRect(X, Y, 1, 1); }
  }
}
