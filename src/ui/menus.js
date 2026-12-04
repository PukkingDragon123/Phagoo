// BIO-OPS menus: title (unit patch + 3D pixel logo), panels (organelle-membrane frames), settings (system / field manual /
// save data, incl. Pixel Size), medals, credits, pause (with operator file + loadout), confirm, nurse. Pixel arrow cursor.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, ICONS } from './icons3d.js';
import { S, settings, saveSettings, hasSave, save, load, newGame, allTrophies } from '../game/state.js';
import { TROPHIES } from '../game/data.js';
import { WEAPONS, loadoutIds, ammoOf } from '../game/arsenal.js';
import { ROOMS } from '../world/rooms.js';
import { MenuScene } from './menuScene.js';
import { keyify, iconArt } from './hud.js';
import { gunSprite } from './hud3d.js';
import { C, cv, t3dVars, hex, artPx } from './pix.js';
import { particles } from '../gfx/particles.js';
import { rand, pick } from '../core/math.js';
import audio from '../audio/audio.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const fmtTime = (s) => { s = Math.floor(s || 0); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return hh ? `${hh}H ${String(mm).padStart(2, '0')}M` : `${mm}M ${String(s % 60).padStart(2, '0')}S`; };
const serial = (t) => { let n = 11; for (const ch of String(t)) n = (n * 31 + ch.charCodeAt(0)) % 9973; return String(n).padStart(4, '0'); };
const saveData = () => { try { return JSON.parse(localStorage.getItem('phagoo_save_v1')) || null; } catch { return null; } };
const iconScale = () => (artPx() >= 4 ? 2 : 1);
const LOGO_COLS = ['#ff4fa3', '#ff7a2f', '#ffd23f', '#9dff5a', '#36e6ff', '#9b5cff'];
const PIXEL = [['crisp', 'CRISP', 'Fine pixels, sharpest detail'], ['retro', 'RETRO', 'Classic 16-bit chunk'], ['chunky', 'CHUNKY', 'Big bold pixels, fastest']];
// field manual (new control scheme). keys: kbd labels; '/' = alternative
const MANUAL = [
  ['MOVEMENT', [[['W', 'A', 'S', 'D'], 'Swim'], [['SHIFT'], 'Sprint'], [['SPACE'], 'Spin push', 'hold to dash']]],
  ['COMBAT', [[['LMB'], 'Fire', 'hold for full auto'], [['RMB'], 'Punch', 'hold to charge'], [['R'], 'Reload'], [['X', '/', 'WHEEL'], 'Swap weapon'], [['F'], 'Shield', 'hold'], [['E'], 'Engulf', 'mash on weakened germs'], [['Q', '2', '3'], 'Mutation abilities']]],
  ['OPERATIONS', [[['L'], 'Loadout', 'or click your own cell'], [['TAB'], 'Genome'], [['M'], 'Map'], [['E'], 'Talk'], [['ESC'], 'Pause']]],
];
const manualHTML = () => `<div class="keys">${MANUAL.map(([sec, rows]) => `<h4>${sec}</h4>${rows.map(([ks, a, b]) => `<div><span class="kk">${ks.map((k) => (k === '/' ? '<em>/</em>' : `<kbd>${k}</kbd>`)).join('')}</span><span>${a}${b ? `<small>${b}</small>` : ''}</span></div>`).join('')}`).join('')}</div>`;

// ---------------------------------------------------------------- unit patch (title emblem): olive shield, nucleus, chevrons
function unitPatch() {
  const W = 38, H = 44, c = cv(W, H), g = c.getContext('2d'), id = g.createImageData(W, H), d = id.data;
  const hw = (y) => (y < H * 0.6 ? W / 2 : (W / 2) * (1 - (y - H * 0.6) / (H * 0.4 + 0.5)));
  const inS = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return false; if (y < 3 && (x < 3 - y || x > W - 4 + y)) return false; return Math.abs(x + 0.5 - W / 2) <= hw(y + 0.5); };
  // ring index by BFS from outside (4-neighbour)
  const R = new Int16Array(W * H).fill(-1), q = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inS(x, y) && (!inS(x - 1, y) || !inS(x + 1, y) || !inS(x, y - 1) || !inS(x, y + 1))) { R[y * W + x] = 0; q.push([x, y]); }
  for (let i = 0; i < q.length; i++) { const [x, y] = q[i], r = R[y * W + x]; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (inS(X, Y) && R[Y * W + X] < 0) { R[Y * W + X] = r + 1; q.push([X, Y]); } } }
  const put = (x, y, col) => { const [r, gg, b] = [1, 3, 5].map((k) => parseInt(col.slice(k, k + 2), 16)), o = (y * W + x) * 4; d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = 255; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = R[y * W + x]; if (r < 0) continue; const lit = R[y * W + x - 1] < r || (y > 0 && R[(y - 1) * W + x] < r);
    put(x, y, r === 0 ? C.void : r === 1 ? (lit ? '#f0e2b0' : '#8a7a48') : r === 2 ? (lit ? '#c8b47a' : '#6a5a30') : r === 3 ? C.void : (x + y) % 2 && y > H * 0.55 ? '#2a3212' : y < 8 ? '#4a5620' : '#3a4418');
  }
  g.putImageData(id, 0, 0);
  // tri-lobed nucleus
  const lobes = [[12.5, 16, 5.6], [19, 12.5, 6], [25.5, 16.5, 5.2]], ins = (x, y, gr = 0) => lobes.some(([cx, cy, rr]) => (x - cx) ** 2 + (y - cy) ** 2 <= (rr + gr) ** 2);
  for (let y = 6; y < 26; y++) for (let x = 6; x < 32; x++) {
    const a = ins(x + 0.5, y + 0.5); if (!a) { if (ins(x + 0.5, y + 0.5, 1.1)) { g.fillStyle = C.void; g.fillRect(x, y, 1, 1); } continue; }
    const top = !ins(x + 0.5, y - 0.5), bot = !ins(x + 0.5, y + 1.5), n = (x * 7 + y * 13) % 17;
    g.fillStyle = top ? '#efe2ff' : bot ? '#3a1a7a' : n === 0 ? '#ff8fc8' : n === 5 ? '#5a2aa8' : y < 14 ? '#b88aff' : '#8a4af0'; g.fillRect(x, y, 1, 1);
  }
  // star + chevrons
  const star = ['..w..', '.www.', 'wwwww', '.www.', '.w.w.']; star.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'w') { g.fillStyle = C.void; g.fillRect(16 + x - 1, 2 + y, 3, 1); g.fillRect(16 + x, 1 + y, 1, 3); } }));
  star.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'w') { g.fillStyle = y < 2 ? '#fff6a8' : C.atp; g.fillRect(16 + x, 2 + y, 1, 1); } }));
  const chev = (base, col, lo) => { for (let i = 0; i < 7; i++) { const x = 12 + i * 2, y = base + (i <= 3 ? i : 6 - i); if (col === C.void) { g.fillStyle = C.void; g.fillRect(x - 1, y - 1, 4, 4); } else { g.fillStyle = col; g.fillRect(x, y, 2, 1); g.fillStyle = lo; g.fillRect(x, y + 1, 2, 1); } } };
  chev(25, C.void); chev(29, C.void); chev(25, '#f0e2b0', '#8a7a48'); chev(29, '#f0e2b0', '#8a7a48');
  return c;
}

export class UI {
  constructor(root) {
    this.root = root; this.game = null; this.layer = h('div', 'menus'); root.appendChild(this.layer); this.open = null; this.stack = []; this.fr = 0; this.escFr = -1;
    this.cursor = h('div', 'cursor'); root.appendChild(this.cursor);
    addEventListener('mousemove', (e) => { this.cursor.style.transform = `translate(${Math.round(e.clientX)}px,${Math.round(e.clientY)}px)`; });
    addEventListener('pointerover', (e) => { const b = e.target?.closest?.('button:not(:disabled), input, label.srow'); this.cursor.classList.toggle('hot', !!b); });
    // Esc closes the top panel (pause included); remembers the frame so the game does not instantly re-open pause
    engine.on(() => { this.fr++; if (input.hit('Escape') && this.stack.length) { this.escFr = this.fr; this.stack[this.stack.length - 1].close(); } });
    this.applySettings();
  }
  applySettings() {
    try { audio.setVolumes({ master: settings.master, music: settings.music, sfx: settings.sfx }); } catch {}
    engine.setQuality?.(settings.quality === 'high'); if (engine.passMotion) engine.passMotion.enabled = settings.motionBlur && settings.quality === 'high';
    engine.shakeMul = settings.shake;
  }
  setPixel(v) { settings.pixel = v; try { engine.setPixelMode?.(v); } catch (e) { console.warn('pixel mode', e); } saveSettings(); }

  // ================= TITLE =================
  async mainMenu() {
    this.closeAll(); if (this.game) { this.game.teardown?.(); }
    this.menuScene = new MenuScene(); try { audio.music('menu', { fade: 3 }); audio.ambience('deep', { fade: 2 }); } catch {}
    const el = (this.titleEl = h('div', 'screen title')); this.layer.appendChild(el);
    const col = h('div', 'tleft'); el.appendChild(col);
    const logo = h('div', 'logo'); col.appendChild(logo);
    logo.appendChild(h('div', 'lk', '<i></i><span>IMMUNE CORPS // 4TH PHAGOCYTE DIVISION</span>'));
    const row = h('div', 'lrow'); logo.appendChild(row); const pc = unitPatch(); pc.className = 'patch'; row.appendChild(pc);
    row.appendChild(h('h1', '', [...'PHAGOO'].map((c, i) => `<span class="t3d" style="${t3dVars(LOGO_COLS[i])}--i:${i}">${c}</span>`).join('')));
    logo.appendChild(h('div', 'lsub', '<b class="t3d cyan">BIO-OPS</b><i></i><em>MK.II</em>'));
    logo.appendChild(h('p', 'ltag', 'One cell. One rifle. Zero chill. Defend the body at all costs.'));
    const list = h('nav', 'tmenu'); col.appendChild(list); const items = [];
    const add = (label, fn, sub) => { const n = String(items.length + 1).padStart(2, '0'); const b = h('button', 'titem', `<i class="ti">${n}</i><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}`); b.onmouseenter = () => sel(items.indexOf(b)); b.onclick = () => { sfx('ui_click'); fn(); }; list.appendChild(b); items.push(b); };
    const d = hasSave() ? saveData() : null;
    if (d) add('CONTINUE', () => this.startGame(true), `${(ROOMS[d.room]?.name || 'Bloodstream').toUpperCase()} · LV ${d.level ?? 1} · ${fmtTime(d.playTime)}`);
    add(d ? 'NEW OPERATION' : 'DEPLOY', () => (d ? this.confirm('Start a new operation? Your current save will be overwritten.', () => this.startGame(false)) : this.startGame(false)));
    add('SETTINGS', () => this.settings()); add('FIELD MANUAL', () => this.manual()); add('MEDALS', () => this.trophies()); add('CREDITS', () => this.credits());
    el.appendChild(h('div', 'tstamp', `<b>CLASSIFIED</b><span>OP-FILE PHG-${serial(Date.now() >> 20)}</span><span>CLEARANCE: MACROPHAGE</span><i></i>`));
    el.appendChild(h('footer', '', `<span><b></b>BEST WITH HEADPHONES</span><span class="fk"><kbd>W</kbd><kbd>S</kbd> SELECT <kbd>ENTER</kbd> CONFIRM</span><span>BIO-OPS BUILD 2.0 · CH.I</span>`));
    let cur = -1; const sel = (i) => { if (i === cur) return; items.forEach((b, j) => b.classList.toggle('on', j === i)); if (cur >= 0) sfx('ui_hover'); cur = i; };
    sel(0);
    const off = engine.on((dt, raw) => {
      if (this.open || this.starting) return;
      if (input.hit('KeyW') || input.hit('ArrowUp')) sel((cur + items.length - 1) % items.length);
      if (input.hit('KeyS') || input.hit('ArrowDown')) sel((cur + 1) % items.length);
      if (input.hit('Enter') || input.hit('Space')) items[cur].click();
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
  panel(title, cls = '', o = {}) {
    const back = h('div', 'panelwrap ' + cls); const p = h('div', 'panel'); back.appendChild(p);
    p.innerHTML = `<header><h2 class="t3d ${o.color || 'violet'}">${title}</h2><span class="pser">FORM ${o.code || 'BX'}-${serial(title)}</span></header><div class="pbody"></div><button class="pclose"><kbd>ESC</kbd><span>BACK</span></button>`;
    this.layer.appendChild(back); requestAnimationFrame(() => back.classList.add('on')); sfx('ui_open');
    const ent = { back };
    const close = () => { if (ent.closed) return; ent.closed = true; back.classList.remove('on'); sfx('ui_close'); setTimeout(() => back.remove(), 250); const i = this.stack.indexOf(ent); if (i >= 0) this.stack.splice(i, 1); this.open = this.stack[this.stack.length - 1] || null; ent.onClose?.(); };
    ent.close = close; p.querySelector('.pclose').onclick = () => ent.close(); back.onclick = (e) => { if (e.target === back) ent.close(); };
    this.stack.push(ent); this.open = ent; return { body: p.querySelector('.pbody'), close: () => ent.close(), el: back, panel: p, ent };
  }
  closeAll() { while (this.stack.length) this.stack[this.stack.length - 1].close(); }
  confirm(text, yes) {
    const { body, close } = this.panel('CONFIRM', 'small', { color: 'blood', code: 'CF' });
    body.innerHTML = `<i class="cwarn"></i><p class="ctext">${text}</p><div class="brow"><button class="btn danger">CONFIRM</button><button class="btn">CANCEL</button></div>`;
    const [a, b] = body.querySelectorAll('button'); a.onclick = () => { close(); yes(); }; b.onclick = close;
  }
  manual() { const { body } = this.panel('FIELD MANUAL', 'manual', { color: 'cyan', code: 'FM' }); body.innerHTML = manualHTML(); }
  settings(tab = 'system') {
    const { body, panel } = this.panel('SETTINGS', 'settings', { code: 'SY' });
    const tabs = h('div', 'ptabs'); panel.insertBefore(tabs, body); const pages = {};
    const show = (k) => { for (const [n, b] of Object.entries(pages)) { b.page.style.display = n === k ? '' : 'none'; b.btn.classList.toggle('on', n === k); } };
    const page = (k, label) => { const btn = h('button', 'ptab', label), pg = h('div', 'ppage'); btn.onclick = () => { sfx('ui_click'); show(k); }; tabs.appendChild(btn); body.appendChild(pg); pages[k] = { btn, page: pg }; return pg; };
    // --- system
    const sys = page('system', 'SYSTEM'); sys.classList.add('cols');
    const slider = (key, label) => {
      const r = h('label', 'srow', `<span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${settings[key]}"><b>${Math.round(settings[key] * 100)}</b>`); const inp = r.querySelector('input');
      const paint = () => inp.style.setProperty('--v', Math.round(settings[key] * 100) + '%'); paint();
      inp.oninput = () => { settings[key] = +inp.value; r.querySelector('b').textContent = Math.round(settings[key] * 100); paint(); this.applySettings(); saveSettings(); }; inp.onchange = () => sfx('ui_tick'); return r;
    };
    const seg = (label, opts, get, set, desc) => {
      const r = h('div', 'srow wide', `<span>${label}</span><div class="seg"></div>`), s = r.querySelector('.seg'), out = [r];
      const dEl = desc ? h('p', 'sdesc') : null; if (dEl) out.push(dEl);
      const upd = () => { s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(get()))); if (dEl) dEl.textContent = desc(get()); };
      for (const [v, t] of opts) { const b = h('button', '', t); b.dataset.v = v; b.onclick = () => { set(v); upd(); this.applySettings(); saveSettings(); sfx('ui_click'); }; s.appendChild(b); }
      upd(); return out;
    };
    const c1 = h('section', 'scol'), c2 = h('section', 'scol'); sys.append(c1, c2);
    c1.appendChild(h('h3', '', 'AUDIO')); c1.append(slider('master', 'Master'), slider('music', 'Music'), slider('sfx', 'Effects'));
    c1.appendChild(h('h3', '', 'FEEL')); c1.append(slider('shake', 'Screen shake'));
    c2.appendChild(h('h3', '', 'VIDEO'));
    c2.append(...seg('Pixel size', PIXEL.map(([v, t]) => [v, t]), () => settings.pixel || 'crisp', (v) => this.setPixel(v), (v) => (PIXEL.find((p) => p[0] === v) || PIXEL[0])[2]));
    c2.append(...seg('Quality', [['high', 'HIGH'], ['low', 'LOW']], () => settings.quality, (v) => (settings.quality = v)));
    c2.append(...seg('Motion blur', [['true', 'ON'], ['false', 'OFF']], () => String(!!settings.motionBlur), (v) => (settings.motionBlur = v === 'true')));
    // --- field manual
    page('controls', 'FIELD MANUAL').innerHTML = manualHTML();
    // --- save data
    const sv = page('save', 'SAVE DATA'); const slot = h('div', 'slotcard'); sv.appendChild(slot); const row = h('div', 'brow'); sv.appendChild(row);
    const drawSlot = () => {
      const d = saveData(); slot.innerHTML = ''; slot.appendChild(iconArt(d ? 'face_happy' : 'slot_empty', 1 * iconScale()));
      const nT = Object.keys(TROPHIES).length, pri = d?.loadout?.primary && WEAPONS[d.loadout.primary];
      slot.appendChild(h('div', 'sinfo', d ? `<em>SLOT 01 · OPERATOR PHAGOO</em><b>${ROOMS[d.room]?.name || 'Unknown'}</b><span>LEVEL ${d.level ?? 1} · ${d.glucose ?? 0} GLUCOSE · ${Object.keys(d.trophies || {}).length}/${nT} MEDALS</span><span>${pri ? `PRIMARY ${pri.short} · ` : ''}TIME ${fmtTime(d.playTime)}</span>` : '<em>SLOT 01</em><b>EMPTY SLOT</b><span>No operation on record yet.</span>'));
      row.innerHTML = '';
      if (this.game?.player) { const b = h('button', 'btn', 'SAVE NOW'); b.onclick = () => { if (this.game.cutscene) return; S.hp = this.game.player.hp; save(); drawSlot(); sfx('save'); }; row.appendChild(b); }
      if (d) {
        const ld = h('button', 'btn', 'LOAD'); ld.onclick = () => this.confirm('Load your saved operation? Unsaved progress will be lost.', () => { this.closeAll(); if (this.game?.player) this.reloadFromSave(); else this.startGame(true); }); row.appendChild(ld);
        const rs = h('button', 'btn danger', 'ERASE'); rs.onclick = () => this.confirm('Erase your save forever?', () => { try { localStorage.removeItem('phagoo_save_v1'); } catch {} drawSlot(); sfx('glucose_break'); }); row.appendChild(rs);
      }
    };
    drawSlot(); show(pages[tab] ? tab : 'system');
    panel.insertBefore(h('div', 'pnote', `<i></i><span>CHANGES ARE SAVED AUTOMATICALLY · BIO-OPS SYS 2.0 · CFG-${serial(JSON.stringify(settings))}</span>`), body.nextSibling);
  }
  trophies() {
    const { body } = this.panel('MEDALS', 'medals', { color: 'gold', code: 'MD' }); const got = allTrophies(); const ids = Object.keys(TROPHIES), n = ids.filter((k) => got[k]).length;
    body.appendChild(h('p', 'tcount', `<span>${n} / ${ids.length} AWARDED</span><i class="tbar"><i style="width:${Math.round((n / ids.length) * 100)}%"></i></i>`));
    const grid = h('div', 'tgrid'); body.appendChild(grid); const sc = 2 * iconScale();
    for (const id of ids) { const T = TROPHIES[id], on = !!got[id], c = h('div', 'medal' + (on ? ' got' : '')); const ic = iconArt('trophy_' + id, sc); c.appendChild(ic); c.appendChild(h('b', '', on ? T.name : '???')); c.appendChild(h('span', '', on ? T.desc : id === 'secret' ? 'A secret...' : T.desc)); grid.appendChild(c); }
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (!grid.isConnected) return off(); grid.querySelectorAll('.got canvas').forEach((c) => { const nm = c.dataset.icon; if (!ICONS[nm]) return; const g = c.getContext('2d'); g.clearRect(0, 0, 40, 40); g.drawImage(getIconArt(nm, Math.floor(t * 8)), 0, 0); }); });
  }
  credits() {
    const { body } = this.panel('CREDITS', 'credits', { color: 'pink', code: 'CR' }); const roll = h('div', 'roll');
    roll.innerHTML = `<div class="cl big"><span class="t3d big gold">PHAGOO</span></div><div class="cl">BIO-OPS · A tiny immune odyssey</div><div class="sp"></div>
      <div class="ch">STARRING</div><div class="cl">PHAGOO <em>the bravest little white blood cell</em></div><div class="cl">Papa Phago <em>and his majestic mustache</em></div><div class="cl">Mama Cyta <em>rule three keeper</em></div><div class="cl">Captain Myo <em>Bloodstream Fire Brigade</em></div><div class="cl">Nurse Mari <em>marrow medic · glucose connoisseur</em></div>
      <div class="ch">HOSTILES</div><div class="cl">Gingivore <em>the Plaque Titan</em></div><div class="cl">Malignus <em>the Tumor King</em></div><div class="cl">Carcino-Crabs <em>pinchy</em></div>
      <div class="ch">BUILT WITH</div><div class="cl">Three.js · postprocessing · Blender · Web Audio</div><div class="cl">Procedural tissue, guns, sound & music</div>
      <div class="ch">SPECIAL THANKS</div><div class="cl">Every white blood cell working overtime inside you right now.</div><div class="sp"></div><div class="cl big"><span class="t3d big pink">THANK YOU</span></div><div class="cl">for playing</div>`;
    body.appendChild(roll); try { audio.music('family', { fade: 2 }); } catch {}
    const t0 = performance.now(); const off = engine.on(() => { if (!roll.isConnected) { off(); try { audio.music(this.game?.room?.def.music ?? 'menu', { fade: 2 }); } catch {} return; } const t = (performance.now() - t0) / 1000, H = body.clientHeight, y = Math.round(H - t * 22 * artPx()); roll.style.transform = `translateY(${Math.max(y, -roll.offsetHeight)}px)`; });
  }

  // ================= IN-GAME =================
  pause() {
    const g = this.game; if (!g || this.open || g.cutscene || this.escFr === this.fr) return; g.paused = true; engine.timeScale = 0; try { audio.setLowpass?.(0.6); } catch {}
    const { body, el, ent } = this.panel('PAUSED', 'pause', { code: 'PZ' }); body.classList.add('pcols');
    const list = h('nav', 'plist'); body.appendChild(list); const items = [];
    const add = (label, fn, key) => { const b = h('button', 'titem', `<i class="ti">${key ? `<kbd>${key}</kbd>` : ''}</i><span>${label}</span>`); b.onmouseenter = () => sel(items.indexOf(b)); b.onclick = () => { sfx('ui_click'); fn(); }; list.appendChild(b); items.push(b); };
    let cur = -1; const sel = (i) => { if (i === cur) return; items.forEach((b, j) => b.classList.toggle('on', j === i)); if (cur >= 0) sfx('ui_hover'); cur = i; };
    add('RESUME', () => ent.close(), 'ESC'); add('LOADOUT', () => { ent.close(); setTimeout(() => this.loadout?.(), 0); }, 'L'); add('GENOME', () => { ent.close(); this.openUpgrade(); }, 'TAB'); add('MAP', () => { ent.close(); this.openMap(); }, 'M');
    add('FIELD MANUAL', () => this.manual()); add('SETTINGS', () => this.settings()); add('MEDALS', () => this.trophies());
    add('QUIT TO TITLE', () => this.confirm('Return to the title screen? Progress since your last nurse visit will be lost.', () => { this.closeAll(); this.toTitle(); }));
    sel(0);
    body.appendChild(this.operatorFile());
    ent.onClose = () => { g.paused = false; engine.timeScale = 1; try { audio.setLowpass?.(0); } catch {} };
    const off = engine.on(() => {
      if (!el.isConnected) return off(); if (this.stack[this.stack.length - 1] !== ent) return;
      if (input.hit('KeyW') || input.hit('ArrowUp')) sel((cur + items.length - 1) % items.length);
      if (input.hit('KeyS') || input.hit('ArrowDown')) sel((cur + 1) % items.length);
      if (input.hit('Enter')) items[cur].click();
    });
  }
  // dossier card in the pause menu: rank, vitals, location, loadout with baked gun sprites
  operatorFile() {
    const P = this.game?.player, f = h('aside', 'opfile'), ids = (() => { try { return loadoutIds(); } catch { return []; } })();
    const room = ROOMS[S.room]?.name || '—', hp = P ? `${Math.ceil(P.hp)}/${Math.round(P.maxHp)}` : '—';
    f.innerHTML = `<div class="ofh"><span>OPERATOR FILE</span><em>PHG-${serial(S.room + S.level)}</em></div>
      <div class="ofid"><b class="t3d ink">PHAGOO</b><span class="rank"><i></i><i></i><i></i></span></div>
      <dl><dt>RANK</dt><dd>LEVEL ${S.level}</dd><dt>MEMBRANE</dt><dd>${hp}</dd><dt>GLUCOSE</dt><dd>${S.glucose ?? 0}</dd><dt>SECTOR</dt><dd>${room}</dd><dt>MISSION TIME</dt><dd>${fmtTime(S.playTime)}</dd></dl>
      <div class="ofh sub"><span>LOADOUT</span><em>${ids.filter(Boolean).length}/2</em></div><div class="oflo"></div>`;
    const lo = f.querySelector('.oflo'), px = artPx();
    ids.forEach((id, i) => {
      const w = id && WEAPONS[id]; const row = h('div', 'ofw' + (w ? '' : ' none')); row.style.setProperty('--wc', w ? hex(w.color) : C.ink3);
      if (w) { const sp = gunSprite(id, S.look, { w: 52, h: 19, yaw: 0.36 }), c = h('canvas'); c.width = sp.width; c.height = sp.height; c.style.width = sp.width * px + 'px'; c.style.height = sp.height * px + 'px'; c.getContext('2d').drawImage(sp, 0, 0); row.appendChild(c); }
      let a = null; try { a = w ? (this.game?.player?.gun?.ammo?.[id] ?? ammoOf(id)) : null; } catch {}
      row.appendChild(h('div', 'ofwi', w ? `<small>${i ? 'SECONDARY' : 'PRIMARY'} · ${w.cls}</small><b class="t3d" style="${t3dVars(hex(w.color))}">${w.short}</b><span>${a ? `${a.mag}/${w.mag}${w.reserveMax === Infinity ? '' : ' +' + a.reserve}` : ''}</span>` : `<small>${i ? 'SECONDARY' : 'PRIMARY'}</small><b>EMPTY</b>`));
      lo.appendChild(row);
    });
    return f;
  }
  async toTitle() { const f = h('div', 'whiteout black'); this.root.appendChild(f); requestAnimationFrame(() => f.classList.add('on')); await sleep(700); this.game?.teardown(); this.mainMenu(true); f.classList.remove('on'); setTimeout(() => f.remove(), 1200); }
  async reloadFromSave() { const f = h('div', 'whiteout black'); this.root.appendChild(f); requestAnimationFrame(() => f.classList.add('on')); await sleep(700); load(); await this.onStart(true); f.classList.remove('on'); setTimeout(() => f.remove(), 1200); }
  openUpgrade() { this.upgrade?.(); }
  openMap() { this.map?.(); }
  // nurse: heal + resupply (setCheckpoint refills ammo) & save, chat
  async nurseMenu(N) {
    const g = this.game, P = g.player; if (g.busy || g.cutscene) return; g.busy = true; P.control = false; N.play('cheer');
    const c = await g.choose(N, [{ text: 'Heal, resupply & save', value: 'heal' }, { text: 'Chat', value: 'chat' }, { text: 'Bye bye!', value: 'bye' }], { timeout: 15, def: 2 });
    if (c === 'heal') { N.play('heal'); g.sfx('heal'); P.hp = P.maxHp; P.poison = 0; P.shield.val = P.st.shieldMax; particles.burst('heart', P.x, P.y + 0.6, 10, { speed: [1, 3], life: 1, size: 0.4 }); g.setCheckpoint(N); await g.say(N, pick(['All patched up, restocked and saved, sweetie~', 'Good as new! Fresh magazines too. I wrote your progress in my marrow diary.', 'Healed, reloaded and saved! Now go eat some germs!']), { expr: 'joy' }); }
    else if (c === 'chat') { const lines = S.flags.boss1 ? ['You ate a TITAN. I\'m telling every cell in the marrow.', 'Myo won\'t stop flexing about you. It\'s exhausting. And cute.'] : S.mutations?.poison_spit ? ['Poison spit? Ooh, just don\'t spit in my clinic, okay?', 'Fat deposits melt with poison. Gross! But useful!'] : ['Rumor says a glowing Toxin Bacillus lurks up north in the Toxin Den.', 'Glowing germs are extra tasty. Rotten ones... not so much.', 'Did you know I have 200 sisters? We\'re all called Mari.', 'Shoot them to weaken them, then engulf. Doctor\'s orders!']; await g.say(N, pick(lines), { expr: 'happy' }); }
    else await g.say(N, 'Stay safe out there!', { expr: 'happy' });
    N.play('idle'); P.control = true; g.busy = false;
  }
}
export { keyify };
