// Menus (round 4) — light lab, Hollow-Knight restraint. Title = a living cell membrane (bone cytoplasm, mint edge, ink
// line, drifting granules) on the left third, a hand-pixeled PHAGOO logotype whose two O's are little cells that watch the
// cursor and blink, and a plain ink list: a coral pointer slides in, a saffron underline draws, the letters hop once.
// The 3D vista (menuScene.js) fills the rest. Pause reuses the membrane column over a dimmed game + a paper dossier.
// Panels (settings / manual / medals / credits / confirm) are pale enamel housings (pix.js skin) with dark ink type.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, getIconSprite, ICONS } from './icons3d.js';
import { S, bus, settings, saveSettings, hasSave, save, load, newGame, allTrophies } from '../game/state.js';
import * as ST from '../game/state.js';
import { TROPHIES } from '../game/data.js';
import * as ARS from '../game/arsenal.js';
import { ROOMS } from '../world/rooms.js';
import { MenuScene } from './menuScene.js';
import { keyify, iconArt, regionName, SKILL_TEXT } from './hud.js';
import { gunSprite } from './hud3d.js';
import { cv, artPx, skin, bayer } from './pix.js';
import { particles } from '../gfx/particles.js';
import { rand, pick } from '../core/math.js';
import audio from '../audio/audio.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const fmtTime = (s) => { s = Math.floor(s || 0); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return hh ? `${hh}H ${String(mm).padStart(2, '0')}M` : `${mm}M ${String(s % 60).padStart(2, '0')}S`; };
const serial = (t) => { let n = 11; for (const ch of String(t)) n = (n * 31 + ch.charCodeAt(0)) % 9973; return String(n).padStart(4, '0'); };
const saveData = () => { try { return JSON.parse(localStorage.getItem('phagoo_save_v1')) || null; } catch { return null; } };
const iconScale = () => (artPx() >= 4 ? 2 : 1);
const weapon = (id) => { try { return ARS.weaponDef?.(id) || ARS.WEAPONS?.[id] || null; } catch { return null; } };
const PIXEL = [['crisp', 'CRISP', 'Fine pixels, sharpest detail'], ['retro', 'RETRO', 'Classic 16-bit chunk'], ['chunky', 'CHUNKY', 'Big bold pixels, fastest']];
// field manual. keys: kbd labels; '/' = alternative
const MANUAL = [
  ['MOVEMENT', [[['W', 'A', 'S', 'D'], 'Swim'], [['SHIFT'], 'Sprint', 'tap to dash once learned'], [['SPACE'], 'Spin push', 'hold to drill']]],
  ['COMBAT', [[['LMB'], 'Fire AB-47', 'hold for full auto'], [['R'], 'Reload'], [['RMB'], 'Punch', 'hold to charge'], [['F'], 'Shield', 'hold'], [['E'], 'Engulf', 'mash on weakened germs'], [['C'], 'Focus', 'hold still: vessel → mask'], [['Q', '2', '3'], 'Mutations']]],
  ['OPERATIONS', [[['L'], 'Loadout', 'or click your own cell'], [['TAB'], 'Genome'], [['M'], 'Map'], [['E'], 'Talk · rest at a nurse'], [['ESC'], 'Pause']]],
];
const manualHTML = () => `<div class="keys">${MANUAL.map(([sec, rows]) => `<section><h4>${sec}</h4>${rows.map(([ks, a, b]) => `<div><span class="kk">${ks.map((k) => (k === '/' ? '<em>/</em>' : `<kbd>${k}</kbd>`)).join('')}</span><span class="kd">${a}${b ? `<small>${b}</small>` : ''}</span></div>`).join('')}</section>`).join('')}</div>`;
// panel push button: small key cap + label
const pushBtn = (legend, label, sub, cls = '') => h('button', 'cbtn ' + cls, `<i class="cap"><b>${legend}</b></i><span class="tl"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span>`);
const canvasAt = (src, px = artPx(), k = 1) => { const c = h('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); c.style.width = src.width * px * k + 'px'; c.style.height = src.height * px * k + 'px'; return c; };
// list item (title + pause): pointer sprite, per-letter spans (hop), optional subtext
const listItem = (label, sub, cls = '') => h('button', 'titem ' + cls, `<i class="tptr"></i><b>${[...label].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('')}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`);

// ---------------------------------------------------------------- colour helpers for ImageData painting
const u32 = (hx, a = 255) => { const n = parseInt(hx.slice(1), 16); return ((a << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16)) >>> 0; };

// ---------------------------------------------------------------- PHAGOO logotype, hand-pixeled (1 cell = LK art px)
const LK = 3;
const GLY = {
  P: ['#######.', '########', '##....##', '##....##', '##....##', '########', '#######.', '##......', '##......', '##......'],
  H: ['##....##', '##....##', '##....##', '##....##', '########', '########', '##....##', '##....##', '##....##', '##....##'],
  A: ['..####..', '.######.', '##....##', '##....##', '##....##', '########', '########', '##....##', '##....##', '##....##'],
  G: ['.######.', '########', '##......', '##......', '##..####', '##..####', '##....##', '##....##', '########', '.######.'],
};
const LOGO = (() => { // static mask: letters (1) + O rings (1); eye centres
  const pad = 4, gap = 2 * LK, Hc = 10 * LK; let x = pad; const parts = [];
  for (const ch of 'PHAGOO') { if (GLY[ch]) { parts.push({ ch, x }); x += 8 * LK + gap; } else { parts.push({ ch: 'O', x }); x += Hc + gap; } }
  const W = x - gap + pad + 3, H = Hc + pad * 2 + 3, m = new Uint8Array(W * H), eyes = [];
  for (const p of parts) {
    if (p.ch !== 'O') { GLY[p.ch].forEach((row, r) => { for (let c = 0; c < 8; c++) if (row[c] === '#') for (let yy = 0; yy < LK; yy++) for (let xx = 0; xx < LK; xx++) m[(pad + r * LK + yy) * W + p.x + c * LK + xx] = 1; }); continue; }
    const cx = p.x + Hc / 2 - 0.5, cy = pad + Hc / 2 - 0.5, R = Hc / 2, Ri = R - 2 * LK + 0.6; eyes.push({ cx, cy, Ri });
    for (let y = 0; y < Hc; y++) for (let xx = 0; xx < Hc; xx++) { const d = Math.hypot(p.x + xx - cx, pad + y - cy); if (d < R - 0.1 && d >= Ri) m[(pad + y) * W + p.x + xx] = 1; }
  }
  return { W, H, m, eyes, pad };
})();
const LC = { ink: u32('#22282c'), hi: u32('#4b5357'), sh: u32('#dad5c6'), mint: u32('#dcefe4'), mint2: u32('#bfe2cf'), cor: u32('#e8604c'), corHi: u32('#f6a38f'), corLo: u32('#a8362b'), wh: u32('#ffffff') };
function drawLogo(c, lx, ly, blink) {
  const { W, H, m, eyes } = LOGO; if (c.width !== W) { c.width = W; c.height = H; }
  const g = c.getContext('2d'), id = g.createImageData(W, H), o = new Uint32Array(id.data.buffer), on = (x, y) => x >= 0 && y >= 0 && x < W && y < H && m[y * W + x];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (on(x - 2, y - 3) && !on(x, y)) o[y * W + x] = LC.sh; // hard drop shadow
  for (const e of eyes) for (let y = Math.floor(e.cy - e.Ri - 3); y <= e.cy + e.Ri + 6; y++) for (let x = Math.floor(e.cx - e.Ri - 3); x <= e.cx + e.Ri + 5; x++) { const d = Math.hypot(x - 2 - e.cx, y - 3 - e.cy); if (d < e.Ri && !on(x, y)) o[y * W + x] = LC.sh; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (on(x, y)) o[y * W + x] = on(x, y - 1) ? LC.ink : LC.hi;
  for (const e of eyes) {
    const nx = e.cx + lx * 3, ny = e.cy + ly * 3;
    for (let y = Math.floor(e.cy - e.Ri); y <= e.cy + e.Ri + 1; y++) for (let x = Math.floor(e.cx - e.Ri); x <= e.cx + e.Ri + 1; x++) {
      const d = Math.hypot(x - e.cx, y - e.cy); if (d >= e.Ri || on(x, y)) continue; let col = LC.mint;
      if (d > e.Ri - 2 && x - e.cx + (y - e.cy) > 0) col = LC.mint2; // inner shade, lower right
      if (blink) { if (Math.abs(y - e.cy) <= 1) col = LC.ink; }
      else { const dn = Math.hypot(x - nx, y - ny); if (dn < 4.6) col = dn > 3.4 && x - nx + (y - ny) > 1 ? LC.corLo : LC.cor; if (dn < 4.6 && x - nx < -1 && y - ny < -1 && dn > 1.6) col = LC.corHi; }
      o[y * W + x] = col;
    }
    if (!blink) { const gx = Math.round(nx - 2), gy = Math.round(ny - 2); for (const [a, b] of [[0, 0], [1, 0], [0, 1]]) o[(gy + b) * W + gx + a] = LC.wh; }
  }
  g.putImageData(id, 0, 0);
}

// ---------------------------------------------------------------- living membrane column (canvas at art-px resolution)
const MC = { bone: u32('#f4f1e8'), paper: u32('#fbf9f2'), ves: u32('#e9e5d9'), vesHi: u32('#ffffff'), m1: u32('#dcefe4'), m2: u32('#bfe2cf'), m3: u32('#86c4a3'), ink: u32('#1d2226'), shade: u32('#1d2226', 90), cor: u32('#e8604c'), corHi: u32('#f6a38f') };
class Membrane {
  constructor(parent, edgeArt = 250) {
    this.c = h('canvas', 'mwash'); parent.prepend(this.c); this.edge = edgeArt; this.t = Math.random() * 10; this.acc = 1;
    this.ves = Array.from({ length: 16 }, () => ({ x: rand(8, edgeArt - 30), y: rand(0, 600), r: rand(2, 6), v: rand(2, 5) }));
    this.gran = Array.from({ length: 7 }, (_, i) => ({ y: i * 70 + rand(0, 40), v: rand(3, 7), d: rand(6, 11) }));
  }
  update(dt) {
    this.t += dt; this.acc += dt; if (this.acc < 1 / 12) return; const step = this.acc; this.acc = 0; // stepped redraw: 12 fps, pixel-art cadence
    const px = artPx(), W = this.edge + 12, H = Math.ceil(innerHeight / px);
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; this.c.style.width = W * px + 'px'; this.c.style.height = H * px + 'px'; }
    const g = this.c.getContext('2d'), id = g.createImageData(W, H), o = new Uint32Array(id.data.buffer), t = this.t, E = new Int16Array(H);
    for (let y = 0; y < H; y++) E[y] = Math.round(this.edge - 6 + Math.sin(y * 0.031 + t * 0.7) * 3.2 + Math.sin(y * 0.083 - t * 1.1) * 1.6 + Math.sin(y * 0.17 + t * 0.4) * 0.7);
    for (let y = 0; y < H; y++) {
      const e = E[y], row = y * W;
      for (let x = 0; x < W; x++) {
        const d = e - x; let col = 0;
        if (d > 9) col = MC.bone; else if (d > 5) col = bayer(x, y) < (9 - d) / 5 ? MC.m1 : MC.bone; else if (d > 2) col = MC.m1; else if (d === 2) col = MC.m2; else if (d === 1) col = MC.m3; else if (d === 0) col = MC.ink;
        else if (d >= -3 && ((x + y) & 1) === 0) col = MC.shade; // dithered drop shadow outside the membrane
        if (col) o[row + x] = col;
      }
    }
    // vesicles drifting up through the cytoplasm (faint)
    for (const v of this.ves) {
      v.y -= v.v * step; if (v.y < -10) { v.y = H + 10; v.x = rand(8, this.edge - 30); }
      const r = v.r; for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) { const d = Math.hypot(xx, yy), X = Math.round(v.x + xx), Y = Math.round(v.y + yy); if (Y < 0 || Y >= H || X < 0 || X >= E[Y] - 10) continue; if (d < r && d >= r - 1) o[Y * W + X] = MC.ves; else if (d < r - 1 && xx < 0 && yy < 0 && d > r - 2.2) o[Y * W + X] = MC.vesHi; }
    }
    // coral granules riding the mint band
    for (const q of this.gran) {
      q.y -= q.v * step; if (q.y < -6) q.y = H + 6; const Y = Math.round(q.y); if (Y < 1 || Y >= H - 2) continue; const X = E[Y] - Math.round(q.d);
      for (const [a, b, cc] of [[0, 0, MC.corHi], [1, 0, MC.cor], [0, 1, MC.cor], [1, 1, MC.cor]]) o[(Y + b) * W + X + a] = cc;
    }
    g.putImageData(id, 0, 0);
  }
}

export class UI {
  constructor(root) {
    this.root = root; this.game = null; this.layer = h('div', 'menus'); root.appendChild(this.layer); this.open = null; this.stack = []; this.fr = 0; this.escFr = -1; this.mx = innerWidth * 0.7; this.my = innerHeight * 0.5;
    this.cursor = h('div', 'cursor'); root.appendChild(this.cursor);
    addEventListener('mousemove', (e) => { this.mx = e.clientX; this.my = e.clientY; this.cursor.style.transform = `translate(${Math.round(e.clientX)}px,${Math.round(e.clientY)}px)`; });
    addEventListener('pointerover', (e) => { const b = e.target?.closest?.('button:not(:disabled), input, label.srow, .tsw'); this.cursor.classList.toggle('hot', !!b); });
    // Esc closes the top panel (pause included); remembers the frame so the game does not instantly re-open pause
    engine.on(() => { this.fr++; if (input.hit('Escape') && this.stack.length) { this.escFr = this.fr; this.stack[this.stack.length - 1].close(); } });
    this.applySettings();
  }
  applySettings() {
    try { audio.setVolumes({ master: settings.master, music: settings.music, sfx: settings.sfx }); } catch {}
    engine.setQuality?.(settings.quality); if (engine.passMotion) engine.passMotion.enabled = false; // pixel art: no motion smear
    engine.shakeMul = settings.shake;
  }
  setPixel(v) { settings.pixel = v; try { engine.setPixelMode?.(v); } catch (e) { console.warn('pixel mode', e); } saveSettings(); }

  // vertical list with keyboard + mouse selection; returns { add, sel, tick }
  makeList(nav) {
    const items = []; let cur = -1;
    const sel = (i, quiet) => { if (i === cur) return; items.forEach((b, j) => b.classList.toggle('on', j === i)); if (cur >= 0 && !quiet) sfx('ui_hover'); cur = i; };
    const fire = (b, fn) => { if (b.dataset.busy) return; b.dataset.busy = 1; sfx('ui_click'); b.classList.remove('press'); void b.offsetWidth; b.classList.add('press'); setTimeout(() => { delete b.dataset.busy; b.classList.remove('press'); fn(); }, 110); };
    const add = (label, fn, sub, cls) => { const b = listItem(label, sub, cls); b.style.setProperty('--n', items.length); b.onmouseenter = () => sel(items.indexOf(b)); b.onclick = () => fire(b, fn); nav.appendChild(b); items.push(b); return b; };
    const tick = () => {
      if (input.hit('KeyW') || input.hit('ArrowUp')) sel((cur + items.length - 1) % items.length);
      if (input.hit('KeyS') || input.hit('ArrowDown')) sel((cur + 1) % items.length);
      if ((input.hit('Enter') || input.hit('Space')) && items[cur]) items[cur].click();
    };
    return { add, sel, tick, items };
  }

  // ================= TITLE =================
  async mainMenu() {
    this.closeAll(); if (this.game) { this.game.teardown?.(); }
    this.menuScene = new MenuScene(); try { audio.music('menu', { fade: 3 }); audio.ambience('deep', { fade: 2 }); } catch {}
    const el = (this.titleEl = h('div', 'screen title')); this.layer.appendChild(el);
    const mem = new Membrane(el, 250);
    const col = h('div', 'tcol'); el.appendChild(col);
    const logoWrap = h('div', 'tlogo'), logo = cv(LOGO.W, LOGO.H); logoWrap.appendChild(logo); col.appendChild(logoWrap);
    col.appendChild(h('div', 'tsub', '<i></i><span>A TINY IMMUNE ODYSSEY</span>'));
    const nav = h('nav', 'tmenu'); col.appendChild(nav); const L = this.makeList(nav);
    const d = hasSave() ? saveData() : null;
    if (d) L.add('CONTINUE', () => this.startGame(true), `${(ROOMS[d.room]?.name || 'Bloodstream').toUpperCase()} · LV ${d.level ?? 1} · ${fmtTime(d.playTime)}`);
    L.add(d ? 'NEW GAME' : 'START', () => (d ? this.confirm('Start a new game? Your current save will be overwritten.', () => this.startGame(false)) : this.startGame(false)));
    L.add('SETTINGS', () => this.settings()); L.add('FIELD MANUAL', () => this.manual()); L.add('MEDALS', () => this.trophies()); L.add('CREDITS', () => this.credits());
    el.appendChild(h('footer', 'tfoot', `<kbd>W</kbd><kbd>S</kbd><span>SELECT</span><kbd>ENTER</kbd><span>CONFIRM</span>`));
    el.appendChild(h('div', 'tcred', `<b>BEST WITH HEADPHONES</b><br>BUILD ${serial(Date.now() >> 26)}`));
    L.sel(0, true);
    // logo eyes follow the cursor, blink now and then
    let lk = '', blinkT = 2.5, t = 0;
    const eyes = () => {
      const r = logo.getBoundingClientRect(), ex = r.left + r.width * 0.8, ey = r.top + r.height * 0.5, dx = this.mx - ex, dy = this.my - ey, n = Math.hypot(dx, dy) || 1;
      const lx = Math.round((dx / n) * Math.min(1, n / 120)), ly = Math.round((dy / n) * Math.min(1, n / 120)), b = blinkT < 0.12;
      const k = `${lx},${ly},${b},${artPx()}`; if (k !== lk) { lk = k; drawLogo(logo, lx, ly, b); const px = artPx(); logo.style.width = LOGO.W * px + 'px'; logo.style.height = LOGO.H * px + 'px'; }
    };
    const off = engine.on((dt, raw) => {
      t += raw; mem.update(raw); blinkT -= raw; if (blinkT < -0.02) blinkT = rand(2.5, 6); eyes();
      if (this.open || this.starting) return; L.tick();
      if (Math.random() < raw * 2) particles.spawn('bubble', { x: rand(4, 20), y: rand(6, 20), z: rand(-2, 3), vy: rand(0.3, 1), vx: rand(-0.6, -0.1), life: 4, size: rand(0.1, 0.25), fade: true });
      particles.update(raw);
    });
    this.titleOff = off; requestAnimationFrame(() => el.classList.add('on'));
  }
  async startGame(cont) {
    if (this.starting) return; this.starting = true; sfx('ui_open'); sfx('current_whoosh'); try { audio.music(null, { fade: 1.5 }); } catch {}
    this.titleEl.classList.add('leave'); const ms = this.menuScene; let t = 0;
    await new Promise((r) => { const off = engine.on((dt, raw) => { t += raw; ms.push = Math.min(1, t / 1.6); if (t > 1.4) ms.dive = Math.min(1, (t - 1.4) / 1.1); if (t > 2.5) { off(); r(); } }); });
    const fade = h('div', 'whiteout'); this.root.appendChild(fade); requestAnimationFrame(() => fade.classList.add('on')); await sleep(700);
    this.titleOff?.(); this.titleEl.remove(); ms.dispose(); this.menuScene = null;
    if (cont) load(); else { newGame(); try { localStorage.removeItem('phagoo_save_v1'); } catch {} }
    await this.onStart(cont); this.starting = false;
    fade.classList.remove('on'); setTimeout(() => fade.remove(), 1200);
  }

  // ================= PANELS =================
  // a closable layer on the stack (Esc / click outside closes the top one)
  pushLayer(back, onClose) {
    this.layer.appendChild(back); requestAnimationFrame(() => back.classList.add('on')); sfx('ui_open');
    const ent = { back, onClose };
    ent.close = () => { if (ent.closed) return; ent.closed = true; back.classList.remove('on'); sfx('ui_close'); setTimeout(() => back.remove(), 250); const i = this.stack.indexOf(ent); if (i >= 0) this.stack.splice(i, 1); this.open = this.stack[this.stack.length - 1] || null; ent.onClose?.(); };
    this.stack.push(ent); this.open = ent; return ent;
  }
  panel(title, cls = '', o = {}) {
    const back = h('div', 'panelwrap ' + cls); const p = h('div', 'panel'); back.appendChild(p);
    p.innerHTML = `<header><b class="ptitle">${title}</b><em class="pser"><span>FORM </span>${o.code || 'BX'}-${serial(title)}</em><button class="pclose"><kbd>ESC</kbd><span>BACK</span></button></header><div class="pbody"></div>`;
    skin(p, o.kind || 'enamel', { seed: 'p' + title, inset: 4, wear: 0.15, grime: 0.1 });
    const ent = this.pushLayer(back); p.querySelector('.pclose').onclick = () => ent.close(); back.onclick = (e) => { if (e.target === back) ent.close(); };
    return { body: p.querySelector('.pbody'), close: () => ent.close(), el: back, panel: p, ent };
  }
  closeAll() { while (this.stack.length) this.stack[this.stack.length - 1].close(); }
  confirm(text, yes) {
    const { body, close } = this.panel('CONFIRM', 'small confirm', { code: 'CF' });
    body.innerHTML = `<div class="hzband"></div><p class="ctext"><b>ARE YOU SURE?</b>${esc(text)}</p><div class="brow"></div>`;
    const row = body.querySelector('.brow'), a = pushBtn('Y', 'CONFIRM', '', 'danger'), b = pushBtn('N', 'CANCEL', ''); row.append(a, b);
    a.onclick = () => { sfx('ui_click'); close(); yes(); }; b.onclick = () => { sfx('ui_click'); close(); };
    const off = engine.on(() => { if (!row.isConnected) return off(); if (input.hit('KeyY')) a.click(); else if (input.hit('KeyN')) b.click(); });
  }
  manual() { const { body } = this.panel('FIELD MANUAL', 'manual', { code: 'FM' }); const s = h('div', 'crtwell', manualHTML()); body.appendChild(s); skin(s, 'crt', { seed: 'man', bezel: 4 }); }
  settings(tab = 'system') {
    const { body, panel } = this.panel('SETTINGS', 'settings', { code: 'SY' });
    const tabs = h('div', 'ptabs'); panel.insertBefore(tabs, body); const pages = {};
    const show = (k) => { for (const [n, b] of Object.entries(pages)) { b.page.style.display = n === k ? '' : 'none'; b.btn.classList.toggle('on', n === k); } };
    const page = (k, label) => { const btn = h('button', 'ptab', `<span>${label}</span>`), pg = h('div', 'ppage'); btn.onclick = () => { sfx('ui_click'); show(k); }; tabs.appendChild(btn); body.appendChild(pg); pages[k] = { btn, page: pg }; return pg; };
    // --- system: faders, selector, toggle
    const sys = page('system', 'SYSTEM'); sys.classList.add('cols');
    const fader = (key, label) => {
      const r = h('label', 'srow fader', `<span class="sl">${label}</span><span class="ftrack"><input type="range" min="0" max="1" step="0.05" value="${settings[key]}"></span><b class="lcd"></b>`); const inp = r.querySelector('input'), lcd = r.querySelector('.lcd');
      const paint = () => { const v = Math.round(settings[key] * 100); inp.style.setProperty('--v', v / 100); lcd.textContent = String(v).padStart(3, '0'); }; paint();
      inp.oninput = () => { settings[key] = +inp.value; paint(); this.applySettings(); saveSettings(); }; inp.onchange = () => sfx('ui_tick'); return r;
    };
    const selector = (label, opts, get, set, desc) => {
      const r = h('div', 'srow sel', `<span class="sl">${label}</span><div class="seg"></div>`), s = r.querySelector('.seg'), out = [r];
      const dEl = desc ? h('p', 'sdesc') : null; if (dEl) out.push(dEl);
      const upd = () => { s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(get()))); if (dEl) dEl.textContent = desc(get()); };
      for (const [v, t] of opts) { const b = h('button', '', `<span>${t}</span>`); b.dataset.v = v; b.onclick = () => { set(v); upd(); this.applySettings(); saveSettings(); sfx('ui_click'); }; s.appendChild(b); }
      upd(); return out;
    };
    const toggle = (label, [a, b], get, set) => {
      const r = h('div', 'srow tsw', `<span class="sl">${label}</span><span class="tsl"><em>${a[1]}</em><i class="sw"></i><em>${b[1]}</em></span>`);
      const upd = () => { r.classList.toggle('down', get() === b[0]); r.querySelectorAll('em').forEach((e, i) => e.classList.toggle('on', (i ? b : a)[0] === get())); };
      r.onclick = () => { set(get() === a[0] ? b[0] : a[0]); upd(); this.applySettings(); saveSettings(); sfx('ui_tick'); }; upd(); return r;
    };
    const c1 = h('section', 'scol'), c2 = h('section', 'scol'); sys.append(c1, c2);
    c1.appendChild(h('h3', '', 'AUDIO')); c1.append(fader('master', 'MASTER'), fader('music', 'MUSIC'), fader('sfx', 'EFFECTS'));
    c1.appendChild(h('h3', '', 'FEEL')); c1.append(fader('shake', 'SHAKE'));
    c2.appendChild(h('h3', '', 'VIDEO'));
    c2.append(...selector('PIXEL SIZE', PIXEL.map(([v, t]) => [v, t]), () => settings.pixel || 'crisp', (v) => this.setPixel(v), (v) => (PIXEL.find((p) => p[0] === v) || PIXEL[0])[2]));
    c2.append(toggle('QUALITY', [['high', 'HIGH'], ['low', 'LOW']], () => settings.quality, (v) => (settings.quality = v)));
    // --- field manual
    const mp = page('controls', 'CONTROLS'), mw = h('div', 'crtwell', manualHTML()); mp.appendChild(mw); skin(mw, 'crt', { seed: 'man2', bezel: 4 });
    // --- save data
    const sv = page('save', 'SAVE DATA'); const slot = h('div', 'slotcard'); sv.appendChild(slot); const row = h('div', 'brow'); sv.appendChild(row);
    const drawSlot = () => {
      const d = saveData(); slot.innerHTML = ''; const win = h('div', 'swin'); win.appendChild(iconArt(d ? 'face_happy' : 'slot_empty', iconScale())); slot.appendChild(win);
      const nT = Object.keys(TROPHIES).length;
      slot.appendChild(h('div', 'sinfo', d ? `<em>SLOT 01</em><b>${esc(ROOMS[d.room]?.name || 'Unknown')}</b><span>LEVEL ${d.level ?? 1} · ${d.glucose ?? 0} GLUCOSE · ${Object.keys(d.trophies || {}).length}/${nT} MEDALS</span><span>TIME ${fmtTime(d.playTime)}</span>` : '<em>SLOT 01</em><b>EMPTY SLOT</b><span>No save on record yet.</span>'));
      skin(slot, 'paper', { seed: 'slot', screws: false, hole: 'right' });
      row.innerHTML = '';
      if (this.game?.player) { const b = pushBtn('S', 'SAVE NOW'); b.onclick = () => { if (this.game.cutscene) return; save(); drawSlot(); sfx('save'); }; row.appendChild(b); }
      if (d) {
        const ld = pushBtn('L', 'LOAD'); ld.onclick = () => this.confirm('Load your save? Unsaved progress will be lost.', () => { this.closeAll(); if (this.game?.player) this.reloadFromSave(); else this.startGame(true); }); row.appendChild(ld);
        const rs = pushBtn('X', 'ERASE', '', 'danger'); rs.onclick = () => this.confirm('Erase your save forever?', () => { try { localStorage.removeItem('phagoo_save_v1'); } catch {} drawSlot(); sfx('glucose_break'); }); row.appendChild(rs);
      }
    };
    drawSlot(); show(pages[tab] ? tab : 'system');
    panel.appendChild(h('div', 'pnote', `<span>CHANGES SAVE AUTOMATICALLY</span><em>CFG-${serial(JSON.stringify(settings))}</em>`));
  }
  trophies() {
    const { body } = this.panel('MEDALS', 'medals', { code: 'MD' }); const got = allTrophies(); const ids = Object.keys(TROPHIES), n = ids.filter((k) => got[k]).length;
    body.appendChild(h('div', 'tcount', `<span>EARNED</span><b class="lcd">${String(n).padStart(2, '0')}/${String(ids.length).padStart(2, '0')}</b><i class="tbar">${ids.map((k, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</i>`));
    const grid = h('div', 'tgrid'); body.appendChild(grid);
    for (const id of ids) {
      const T = TROPHIES[id], on = !!got[id], c = h('div', 'medal' + (on ? ' got' : '')); const win = h('div', 'mwin'); win.appendChild(iconArt('trophy_' + id, iconScale())); c.appendChild(win);
      c.appendChild(h('div', 'mtx', `<b>${on ? esc(T.name) : 'LOCKED'}</b><span>${on ? esc(T.desc) : id === 'secret' ? 'Classified.' : esc(T.desc)}</span>`)); grid.appendChild(c);
      skin(c, on ? 'paper' : 'light', { seed: 'md' + id, screws: false, wear: 0.1 });
    }
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (!grid.isConnected) return off(); grid.querySelectorAll('.got canvas').forEach((c) => { const nm = c.dataset.icon; if (!ICONS[nm]) return; const g = c.getContext('2d'); g.clearRect(0, 0, 40, 40); g.drawImage(getIconArt(nm, Math.floor(t * 8)), 0, 0); }); });
  }
  credits() {
    const { body } = this.panel('CREDITS', 'credits', { code: 'CR' }); const well = h('div', 'crtwell roller'); body.appendChild(well); skin(well, 'crt', { seed: 'cred', bezel: 4 }); const win = h('div', 'rwin'); well.appendChild(win); const roll = h('div', 'roll'); win.appendChild(roll);
    roll.innerHTML = `<div class="cl big">PHAGOO</div><div class="cl dim">a tiny immune odyssey</div><div class="sp"></div>
      <div class="ch">STARRING</div><div class="cl">PHAGOO <em>the bravest little white blood cell</em></div><div class="cl">Papa Phago <em>and his majestic mustache</em></div><div class="cl">Mama Cyta <em>rule three keeper</em></div><div class="cl">Captain Myo <em>Bloodstream Fire Brigade</em></div><div class="cl">Nurse Mari <em>marrow medic · glucose connoisseur</em></div>
      <div class="ch">HOSTILES</div><div class="cl">Gingivore <em>the Plaque Titan</em></div><div class="cl">Malignus <em>the Tumor King</em></div><div class="cl">Carcino-Crabs <em>pinchy</em></div>
      <div class="ch">BUILT WITH</div><div class="cl">Three.js · postprocessing · Blender · Web Audio</div><div class="cl">Procedural tissue, guns, sound &amp; music</div>
      <div class="ch">SPECIAL THANKS</div><div class="cl">Every white blood cell working overtime inside you right now.</div><div class="sp"></div><div class="cl big">THANK YOU</div><div class="cl dim">for playing</div><div class="sp"></div>`;
    try { audio.music('family', { fade: 2 }); } catch {}
    const t0 = performance.now(); const off = engine.on(() => { if (!roll.isConnected) { off(); try { audio.music(this.game?.room?.def.music ?? 'menu', { fade: 2 }); } catch {} return; } const t = (performance.now() - t0) / 1000, px = artPx(), H = win.clientHeight, y = Math.round((H - t * 14 * px) / px) * px; roll.style.transform = `translateY(${Math.max(y, -roll.offsetHeight)}px)`; });
  }

  // ================= IN-GAME =================
  pause() {
    const g = this.game; if (!g || this.open || g.cutscene || this.escFr === this.fr) return; g.paused = true; engine.timeScale = 0; try { audio.setLowpass?.(0.6); } catch {}
    const back = h('div', 'panelwrap pause'); const mem = new Membrane(back, 230);
    const col = h('div', 'pcol'); back.appendChild(col);
    const room = ROOMS[S.room]; col.appendChild(h('div', 'phead', 'PAUSED')); col.appendChild(h('div', 'tsub', `<i></i><span>${esc((regionName(room?.region) + ' · ' + (room?.name || '')).toUpperCase())}</span>`));
    const nav = h('nav', 'tmenu'); col.appendChild(nav); const L = this.makeList(nav);
    const ent = this.pushLayer(back, () => { g.paused = false; engine.timeScale = 1; try { audio.setLowpass?.(0); } catch {} });
    L.add('RESUME', () => ent.close()); L.add('LOADOUT', () => { ent.close(); setTimeout(() => bus.emit('loadout:open'), 0); }, 'L'); L.add('MAP', () => { ent.close(); this.openMap(); }, 'M');
    L.add('SETTINGS', () => this.settings()); L.add('FIELD MANUAL', () => this.manual()); L.add('MEDALS', () => this.trophies());
    L.add('QUIT TO TITLE', () => this.confirm('Return to the title screen? Progress since your last nurse rest will be lost.', () => { this.closeAll(); this.toTitle(); }), '', 'danger');
    L.sel(0, true);
    const of = this.operatorFile(); back.appendChild(of); skin(of, 'paper', { seed: 'dossier', screws: false, wear: 0.15 });
    back.onclick = (e) => { if (e.target === back) ent.close(); };
    const off = engine.on((dt, raw) => { if (!back.isConnected) return off(); mem.update(raw || 1 / 60); if (this.stack[this.stack.length - 1] !== ent) return; L.tick(); });
  }
  // dossier in the pause menu: vitals, the AB-47 sprite, learned skills
  operatorFile() {
    const P = this.game?.player, f = h('aside', 'opfile'), px = artPx();
    const room = ROOMS[S.room]?.name || '—', masks = P ? `${P.masks ?? Math.ceil(P.hp / (ST.HP_PER_MASK || 20))}/${P.maxMasks ?? 5}` : '—';
    const skills = ST.SKILLS || Object.keys(SKILL_TEXT), have = skills.filter((k) => S.skills?.[k]).length;
    const gid = (() => { try { return ARS.loadoutIds?.()[0]; } catch { return null; } })() || P?.gun?.id || 'ab_rifle', w = weapon(gid);
    f.innerHTML = `<div class="ofh"><b>OPERATOR FILE</b><em>PHG-${serial(S.room + S.level)}</em></div>
      <div class="ofid"><span class="tape">PHAGOO</span><i class="stamp">ACTIVE</i></div>
      <dl><dt>LEVEL</dt><dd>${S.level ?? 1}</dd><dt>MASKS</dt><dd>${masks}</dd><dt>GLUCOSE</dt><dd>${S.glucose ?? 0}</dd><dt>SECTOR</dt><dd>${esc(room)}</dd><dt>TIME</dt><dd>${fmtTime(S.playTime)}</dd></dl>
      <div class="ofh sub"><b>SIDEARM</b><em>${esc(w?.short || 'AB-47')}</em></div><div class="oflo"></div>
      <div class="ofh sub"><b>SKILLS</b><em>${have}/${skills.length}</em></div><div class="ofskills"></div>`;
    const lo = f.querySelector('.oflo'), row = h('div', 'ofw'), win = h('div', 'ofwin'); row.appendChild(win);
    try { win.appendChild(canvasAt(gunSprite(gid, S.look, { w: 52, h: 19, yaw: 0.36 }), px)); } catch {}
    const G = P?.gun; row.appendChild(h('div', 'ofwi', `<small>${esc(w?.cls || 'ANTIBODY RIFLE')}</small><b>${esc(w?.name || w?.short || 'AB-47')}</b><span>${G ? `MAG ${G.mag ?? '-'}/${G.magMax ?? w?.mag ?? '-'}` : ''}</span>`)); lo.appendChild(row);
    const sk = f.querySelector('.ofskills');
    for (const id of skills) { const on = !!S.skills?.[id], i = h('i', on ? '' : 'off'); i.title = SKILL_TEXT[id]?.name || id; i.appendChild(canvasAt(getIconSprite(SKILL_TEXT[id]?.icon || 'skill_' + id, 0), px)); sk.appendChild(i); }
    return f;
  }
  async toTitle() { const f = h('div', 'whiteout black'); this.root.appendChild(f); requestAnimationFrame(() => f.classList.add('on')); await sleep(700); this.game?.teardown(); this.mainMenu(true); f.classList.remove('on'); setTimeout(() => f.remove(), 1200); }
  async reloadFromSave() { const f = h('div', 'whiteout black'); this.root.appendChild(f); requestAnimationFrame(() => f.classList.add('on')); await sleep(700); load(); await this.onStart(true); f.classList.remove('on'); setTimeout(() => f.remove(), 1200); }
  openUpgrade() { this.upgrade?.(); }
  openMap() { this.map?.(); }
  // nurse = bench: rest (masks refilled, magazine topped up, germs regrow, saved) or chat
  async nurseMenu(N) {
    const g = this.game, P = g.player; if (g.busy || g.cutscene) return; g.busy = true; P.control = false; N.play('cheer');
    const c = await g.choose(N, [{ text: 'Rest here', value: 'heal' }, { text: 'Chat', value: 'chat' }, { text: 'Bye bye!', value: 'bye' }], { timeout: 15, def: 2 });
    if (c === 'heal') { N.play('heal'); g.sfx('heal'); P.poison = 0; if (P.shield && P.st) P.shield.val = P.st.shieldMax; particles.burst('heart', P.x, P.y + 0.6, 10, { speed: [1, 3], life: 1, size: 0.4 }); g.setCheckpoint(N); await g.say(N, pick(['All patched up and saved, sweetie~ The germs grow back while you nap, though.', 'Good as new! Fresh magazine too. I wrote your progress in my marrow diary.', 'Rested and saved! Now go eat some germs!']), { expr: 'joy' }); }
    else if (c === 'chat') { const lines = S.flags.boss1 ? ['You ate a TITAN. I\'m telling every cell in the marrow.', 'Myo won\'t stop flexing about you. It\'s exhausting. And cute.'] : S.mutations?.poison_spit ? ['Poison spit? Ooh, just don\'t spit in my clinic, okay?', 'Fat deposits melt with poison. Gross! But useful!'] : ['Rumor says a glowing Toxin Bacillus lurks up north in the Toxin Den.', 'If you pop, you leave a little husk with your glucose behind. Go back and hug it to get it all back!', 'Hold still and FOCUS to turn your vessel into a fresh mask. Doctor\'s orders!', 'Shoot them to weaken them, then engulf. Easy peasy!']; await g.say(N, pick(lines), { expr: 'happy' }); }
    else await g.say(N, 'Stay safe out there!', { expr: 'happy' });
    N.play('idle'); P.control = true; g.busy = false;
  }
}
export { keyify };
