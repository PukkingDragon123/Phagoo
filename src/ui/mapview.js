// M: hand-inked style body map. Rooms auto-laid-out from their door connections; visited rooms revealed.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { ROOMS } from '../world/rooms.js';
import { S } from '../game/state.js';
import { clamp } from '../core/math.js';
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
    out[b] = { x, y }; q.push(b); } }
  return (LAYOUT = { P, pos: out });
}
export class MapView {
  constructor(ui) { this.ui = ui; this.el = null; }
  toggle() { if (this.el) this.close(); else this.open(); }
  open() {
    const g = this.ui.game; if (!g || g.cutscene || this.ui.open) return; g.paused = true; engine.timeScale = 0; sfx('ui_open'); g.hud?.show(false);
    const el = (this.el = document.createElement('div')); el.className = 'mapview'; el.innerHTML = `<header><h2>${ROOMS[S.room]?.region === 'crossroads' ? 'The Crossroads' : 'The Bloodstream'}</h2><div class="div"></div><span class="where"></span></header><canvas></canvas><footer><span><i class="lg you"></i>You</span><span><i class="lg nurse"></i>Nurse Mari</span><span><i class="lg boss"></i>Danger</span><span><i class="lg unk"></i>Unexplored</span><span class="k"><kbd>M</kbd>/<kbd>ESC</kbd> close · drag to pan · scroll to zoom</span></footer>`;
    this.ui.layer.appendChild(el); requestAnimationFrame(() => el.classList.add('on'));
    el.querySelector('.where').textContent = ROOMS[S.room]?.name || ''; this.cv = el.querySelector('canvas'); this.t = 0;
    const L = layout(), cur = L.pos[S.room] || L.pos.lonely, cp = L.P[S.room];
    this.cam = { x: cur.x + (cp?.W || 0) / 2, y: cur.y + (cp?.H || 0) / 2, z: 5.5 }; let drag = null;
    this.cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY, this.cam.x, this.cam.y]; this.cv.setPointerCapture(e.pointerId); };
    this.cv.onpointermove = (e) => { if (drag) { this.cam.x = drag[2] - (e.clientX - drag[0]) / this.cam.z; this.cam.y = drag[3] + (e.clientY - drag[1]) / this.cam.z; } };
    this.cv.onpointerup = () => (drag = null); this.cv.onwheel = (e) => { e.preventDefault(); this.cam.z = clamp(this.cam.z * (e.deltaY > 0 ? 0.88 : 1.14), 2, 14); };
    this.off = engine.on((dt, raw) => { this.t += raw; this.draw(); if (input.hit('KeyM') || input.hit('Escape')) this.close(); });
  }
  close() { if (!this.el) return; const el = this.el; this.el = null; el.classList.remove('on'); setTimeout(() => el.remove(), 300); this.off(); sfx('ui_close'); const g = this.ui.game; g.paused = false; engine.timeScale = 1; g.hud?.show(true); }
  draw() {
    const c = this.cv, dpr = Math.min(2, devicePixelRatio), W = c.clientWidth, H = c.clientHeight; if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const L = layout(), z = this.cam.z, tx = (x) => W / 2 + (x - this.cam.x) * z, ty = (y) => H / 2 - (y - this.cam.y) * z;
    // parchment-membrane backdrop grid
    g.strokeStyle = 'rgba(255,170,200,0.05)'; g.lineWidth = 1; for (let x = Math.floor((this.cam.x - W / z) / 8) * 8; x < this.cam.x + W / z; x += 8) { g.beginPath(); g.moveTo(tx(x), 0); g.lineTo(tx(x), H); g.stroke(); } for (let y = Math.floor((this.cam.y - H / z) / 8) * 8; y < this.cam.y + H / z; y += 8) { g.beginPath(); g.moveTo(0, ty(y)); g.lineTo(W, ty(y)); g.stroke(); }
    const known = new Set(Object.keys(S.visited)); const adj = new Set(); for (const id of known) for (const ex of Object.values(ROOMS[id]?.exits || {})) if (!known.has(ex[0])) adj.add(ex[0]);
    for (const [id, p] of Object.entries(L.pos)) {
      const R = L.P[id], vis = known.has(id), here = id === S.room; if (!vis && !adj.has(id)) continue;
      const x0 = tx(p.x), y0 = ty(p.y + R.H), w = R.W * z, h = R.H * z;
      if (!vis) { g.setLineDash([4, 4]); g.strokeStyle = 'rgba(255,190,210,0.25)'; g.lineWidth = 1.5; g.strokeRect(x0, y0, w, h); g.setLineDash([]); g.fillStyle = 'rgba(255,190,210,0.35)'; g.font = `${Math.max(12, z * 3)}px "Nunito"`; g.textAlign = 'center'; g.fillText('?', x0 + w / 2, y0 + h / 2 + 5); continue; }
      // open cells as soft tissue cavity
      g.fillStyle = here ? 'rgba(255,214,228,0.92)' : 'rgba(240,160,185,0.62)'; for (const [cx, cy, isDoor] of R.open) { g.fillRect(tx(p.x + cx) - 0.2, ty(p.y + cy + 1) - 0.2, z + 0.4, z + 0.4); }
      g.fillStyle = 'rgba(255,255,255,0.9)'; for (const d of Object.values(R.doors)) { g.beginPath(); g.arc(tx(p.x + d.cx + 0.5), ty(p.y + d.cy + 0.5), z * 0.7, 0, 7); g.fill(); }
      if (here) { g.shadowColor = '#ff8fb1'; g.shadowBlur = 18; g.strokeStyle = '#ffd6e4'; g.lineWidth = 2; g.strokeRect(x0 - 3, y0 - 3, w + 6, h + 6); g.shadowBlur = 0; }
      // labels & markers
      g.fillStyle = here ? '#fff' : 'rgba(255,225,235,0.85)'; g.font = `800 ${clamp(z * 2.2, 11, 18)}px "Nunito"`; g.textAlign = 'center'; g.fillText(ROOMS[id].name, x0 + w / 2, y0 - 8);
      const def = ROOMS[id], N = def.map.includes('N'); if (N) this.marker(g, x0 + w - 12, y0 + 12, '#ff9ac8', '+');
      if ((id === 'gum_breach' && !S.flags.boss1) || (def.boss && !S.flags[def.boss])) this.marker(g, x0 + w / 2, y0 + h / 2, '#ff4a4a', '!');
    }
    // player dot
    const p = L.pos[S.room], P = this.ui.game.player; if (p && P) { const x = tx(p.x + P.x), y = ty(p.y + P.y), pulse = 1 + Math.sin(this.t * 6) * 0.25; g.fillStyle = 'rgba(255,255,255,0.25)'; g.beginPath(); g.arc(x, y, 10 * pulse, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 5, 0, 7); g.fill(); g.strokeStyle = '#ff5a8a'; g.lineWidth = 2; g.stroke(); }
  }
  marker(g, x, y, col, ch) { g.fillStyle = col; g.shadowColor = col; g.shadowBlur = 10; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); g.shadowBlur = 0; g.fillStyle = '#1a0610'; g.font = '900 12px "Nunito"'; g.textAlign = 'center'; g.fillText(ch, x, y + 4); }
}
