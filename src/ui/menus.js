// Menus — lab console. Title = an equipment console bolted over the vista: cast nameplate, status CRT, push buttons with
// indicator lamps and label-maker tape. Panels = steel equipment housings (pix.js skin) with a recessed well; settings use
// mixing-desk faders, a bat-handle toggle and interlocked selector buttons; manual / credits on a phosphor CRT; medals as
// engraved plaques; pause = button bank + operator dossier (manila). Pixel arrow cursor.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIconArt, ICONS } from './icons3d.js';
import { S, bus, settings, saveSettings, hasSave, save, load, newGame, allTrophies } from '../game/state.js';
import { TROPHIES } from '../game/data.js';
import { WEAPONS, loadoutIds, ammoOf } from '../game/arsenal.js';
import { ROOMS } from '../world/rooms.js';
import { MenuScene } from './menuScene.js';
import { keyify, iconArt } from './hud.js';
import { gunSprite } from './hud3d.js';
import { C, cv, hex, artPx, skin, paintPlate, pxText, fontsReady } from './pix.js';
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
const PIXEL = [['crisp', 'CRISP', 'Fine pixels, sharpest detail'], ['retro', 'RETRO', 'Classic 16-bit chunk'], ['chunky', 'CHUNKY', 'Big bold pixels, fastest']];
// field manual. keys: kbd labels; '/' = alternative
const MANUAL = [
  ['MOVEMENT', [[['W', 'A', 'S', 'D'], 'Swim'], [['SHIFT'], 'Sprint'], [['SPACE'], 'Spin push', 'hold to dash']]],
  ['COMBAT', [[['LMB'], 'Fire', 'hold for full auto'], [['RMB'], 'Punch', 'hold to charge'], [['R'], 'Reload'], [['X', '/', 'WHEEL'], 'Swap weapon'], [['F'], 'Shield', 'hold'], [['E'], 'Engulf', 'mash on weakened germs'], [['Q', '2', '3'], 'Mutation abilities']]],
  ['OPERATIONS', [[['L'], 'Loadout', 'or click your own cell'], [['TAB'], 'Genome'], [['M'], 'Map'], [['E'], 'Talk'], [['ESC'], 'Pause']]],
];
const manualHTML = () => `<div class="keys">${MANUAL.map(([sec, rows]) => `<section><h4>${sec}</h4>${rows.map(([ks, a, b]) => `<div><span class="kk">${ks.map((k) => (k === '/' ? '<em>/</em>' : `<kbd>${k}</kbd>`)).join('')}</span><span class="kd">${a}${b ? `<small>${b}</small>` : ''}</span></div>`).join('')}</section>`).join('')}</div>`;
// console push button: square cap (number / key legend), indicator lamp, tape label
const pushBtn = (legend, label, sub, cls = '') => h('button', 'cbtn ' + cls, `<i class="cap"><b>${legend}</b></i><i class="lamp"></i><span class="tl"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span>`);
const canvasAt = (src, px = artPx(), k = 1) => { const c = h('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); c.style.width = src.width * px * k + 'px'; c.style.height = src.height * px * k + 'px'; return c; };

// ---------------------------------------------------------------- cast nameplate: raised enamel letters on a dark plate
function nameplate() {
  const word = pxText('PHAGOO', '#fff', 'Superwide', 10, { ls: 1 }), S2 = 2, lw = word.width * S2, lh = word.height * S2, W = lw + 22, H = lh + 14;
  const c = paintPlate(W, H, 'dark', 77, { screws: 'auto', inset: 3, wear: 0.6 }), g = c.getContext('2d');
  const m = cv(lw, lh), mg = m.getContext('2d', { willReadFrequently: true }); mg.imageSmoothingEnabled = false; mg.drawImage(word, 0, 0, lw, lh);
  const d = mg.getImageData(0, 0, lw, lh).data, on = (x, y) => x >= 0 && y >= 0 && x < lw && y < lh && d[(y * lw + x) * 4 + 3] > 128, ox = 11, oy = 7;
  const put = (x, y, col) => { g.fillStyle = col; g.fillRect(ox + x, oy + y, 1, 1); };
  for (let y = -1; y < lh + 2; y++) for (let x = -1; x < lw + 2; x++) {
    if (on(x, y)) { const top = !on(x, y - 1) || !on(x - 1, y), bot = !on(x, y + 1) || !on(x + 1, y), n = ((x * 7 + y * 13) % 11 === 0); put(x, y, top && !bot ? '#f2eee3' : bot && !top ? '#8c8676' : n ? '#cfc8b6' : '#d8d2c2'); }
    else if (on(x - 1, y - 1) || on(x - 1, y) || on(x, y - 1)) put(x, y, C.void);
    else if (on(x - 2, y - 2)) put(x, y, '#16181a');
  }
  return c;
}

export class UI {
  constructor(root) {
    this.root = root; this.game = null; this.layer = h('div', 'menus'); root.appendChild(this.layer); this.open = null; this.stack = []; this.fr = 0; this.escFr = -1;
    this.cursor = h('div', 'cursor'); root.appendChild(this.cursor);
    addEventListener('mousemove', (e) => { this.cursor.style.transform = `translate(${Math.round(e.clientX)}px,${Math.round(e.clientY)}px)`; });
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

  // ================= TITLE =================
  async mainMenu() {
    this.closeAll(); if (this.game) { this.game.teardown?.(); }
    this.menuScene = new MenuScene(); try { audio.music('menu', { fade: 3 }); audio.ambience('deep', { fade: 2 }); } catch {}
    const el = (this.titleEl = h('div', 'screen title')); this.layer.appendChild(el);
    const con = h('div', 'console'); el.appendChild(con);
    const badge = h('div', 'cbadge'); con.appendChild(badge);
    const putPlate = () => { badge.innerHTML = ''; badge.appendChild(canvasAt(nameplate())); }; putPlate(); fontsReady.then(putPlate);
    con.appendChild(h('div', 'csub', `<span class="tape">IMMUNE RESPONSE UNIT</span><em>MK.II</em>`));
    const scr = h('div', 'cscreen', '<div class="crtx"></div>'); con.appendChild(scr); const crt = scr.querySelector('.crtx');
    const list = h('nav', 'tmenu'); con.appendChild(list); const items = [];
    const add = (label, fn, sub) => { const b = pushBtn(String(items.length + 1).padStart(2, '0'), label, sub); b.onmouseenter = () => sel(items.indexOf(b)); b.onclick = () => { sfx('ui_click'); press(b); fn(); }; list.appendChild(b); items.push(b); };
    const d = hasSave() ? saveData() : null;
    if (d) add('CONTINUE', () => this.startGame(true), `${(ROOMS[d.room]?.name || 'Bloodstream').toUpperCase()} · LV ${d.level ?? 1}`);
    add(d ? 'NEW OPERATION' : 'DEPLOY', () => (d ? this.confirm('Start a new operation? Your current save will be overwritten.', () => this.startGame(false)) : this.startGame(false)));
    add('SETTINGS', () => this.settings()); add('FIELD MANUAL', () => this.manual()); add('MEDALS', () => this.trophies()); add('CREDITS', () => this.credits());
    con.appendChild(h('footer', 'cfoot', `<i class="hzs"></i><div><span><kbd>W</kbd><kbd>S</kbd>SELECT<kbd>ENTER</kbd>CONFIRM</span><em>REV 2.0</em></div>`));
    el.appendChild(h('div', 'tstamp', `<b>OP-FILE</b><span>PHG-${serial(Date.now() >> 20)}</span><span>CLEARANCE MACROPHAGE</span><small>BEST WITH HEADPHONES</small>`));
    skin(con, 'steel', { seed: 'console', inset: 4 }); skin(scr, 'crt', { seed: 'tcrt', bezel: 4 }); skin(el.querySelector('.tstamp'), 'manila', { seed: 'tag', hole: 'left', screws: false });
    const press = (b) => { b.classList.remove('press'); void b.offsetWidth; b.classList.add('press'); };
    // status CRT: typed boot lines
    const lines = [`UNIT PHG-${serial(S.look ? JSON.stringify(S.look) : 'u')} ONLINE`, d ? `SECTOR ${(ROOMS[d.room]?.name || 'BLOODSTREAM').toUpperCase()}`.slice(0, 20) : 'NO SAVE ON RECORD', d ? `LV ${String(d.level ?? 1).padStart(2, '0')}  T+${fmtTime(d.playTime)}` : 'HOST BODY STABLE', 'AWAITING ORDERS'];
    let ct = 0; const typeCRT = (dt) => { ct += dt; let left = Math.floor(ct * 46), out = ''; for (const L of lines) { if (left <= 0) break; out += '&gt; ' + esc(L.slice(0, left)) + '\n'; left -= L.length + 4; } crt.innerHTML = out.replace(/\n$/, '') + (Math.floor(ct * 2.5) % 2 ? '<i class="crs"></i>' : ''); };
    let cur = -1; const sel = (i) => { if (i === cur) return; items.forEach((b, j) => b.classList.toggle('on', j === i)); if (cur >= 0) sfx('ui_hover'); cur = i; };
    sel(0);
    const off = engine.on((dt, raw) => {
      typeCRT(raw); if (this.open || this.starting) return;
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
    p.innerHTML = `<header><span class="ptape">${title}</span><em class="pser"><span>FORM </span>${o.code || 'BX'}-${serial(title)}</em><button class="pclose"><kbd>ESC</kbd><span>BACK</span></button></header><div class="pbody"></div>`;
    this.layer.appendChild(back); skin(p, o.kind || 'steel', { seed: 'p' + title, inset: 4 }); requestAnimationFrame(() => back.classList.add('on')); sfx('ui_open');
    const ent = { back };
    const close = () => { if (ent.closed) return; ent.closed = true; back.classList.remove('on'); sfx('ui_close'); setTimeout(() => back.remove(), 250); const i = this.stack.indexOf(ent); if (i >= 0) this.stack.splice(i, 1); this.open = this.stack[this.stack.length - 1] || null; ent.onClose?.(); };
    ent.close = close; p.querySelector('.pclose').onclick = () => ent.close(); back.onclick = (e) => { if (e.target === back) ent.close(); };
    this.stack.push(ent); this.open = ent; return { body: p.querySelector('.pbody'), close: () => ent.close(), el: back, panel: p, ent };
  }
  closeAll() { while (this.stack.length) this.stack[this.stack.length - 1].close(); }
  confirm(text, yes) {
    const { body, close } = this.panel('CONFIRM', 'small confirm', { code: 'CF' });
    body.innerHTML = `<div class="hzband"></div><p class="ctext"><b>CAUTION</b>${esc(text)}</p><div class="brow"></div>`;
    const row = body.querySelector('.brow'), a = pushBtn('Y', 'CONFIRM', '', 'danger'), b = pushBtn('N', 'CANCEL', ''); row.append(a, b);
    a.onclick = () => { sfx('ui_click'); close(); yes(); }; b.onclick = () => { sfx('ui_click'); close(); };
  }
  manual() { const { body } = this.panel('FIELD MANUAL', 'manual', { code: 'FM' }); const s = h('div', 'crtwell', manualHTML()); body.appendChild(s); skin(s, 'crt', { seed: 'man', bezel: 4 }); }
  settings(tab = 'system') {
    const { body, panel } = this.panel('SETTINGS', 'settings', { code: 'SY' });
    const tabs = h('div', 'ptabs'); panel.insertBefore(tabs, body); const pages = {};
    const show = (k) => { for (const [n, b] of Object.entries(pages)) { b.page.style.display = n === k ? '' : 'none'; b.btn.classList.toggle('on', n === k); } };
    const page = (k, label) => { const btn = h('button', 'ptab', `<i class="lamp"></i><span>${label}</span>`), pg = h('div', 'ppage'); btn.onclick = () => { sfx('ui_click'); show(k); }; tabs.appendChild(btn); body.appendChild(pg); pages[k] = { btn, page: pg }; return pg; };
    // --- system: faders, selector, toggle
    const sys = page('system', 'SYSTEM'); sys.classList.add('cols');
    const fader = (key, label) => {
      const r = h('label', 'srow fader', `<span class="sl">${label}</span><span class="ftrack"><input type="range" min="0" max="1" step="0.05" value="${settings[key]}"><i class="ticks"></i></span><b class="lcd"></b>`); const inp = r.querySelector('input'), lcd = r.querySelector('.lcd');
      const paint = () => { const v = Math.round(settings[key] * 100); inp.style.setProperty('--v', v / 100); lcd.textContent = String(v).padStart(3, '0'); }; paint();
      inp.oninput = () => { settings[key] = +inp.value; paint(); this.applySettings(); saveSettings(); }; inp.onchange = () => sfx('ui_tick'); return r;
    };
    const selector = (label, opts, get, set, desc) => {
      const r = h('div', 'srow sel', `<span class="sl">${label}</span><div class="seg"></div>`), s = r.querySelector('.seg'), out = [r];
      const dEl = desc ? h('p', 'sdesc') : null; if (dEl) out.push(dEl);
      const upd = () => { s.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(get()))); if (dEl) dEl.textContent = desc(get()); };
      for (const [v, t] of opts) { const b = h('button', '', `<i class="lamp"></i><span>${t}</span>`); b.dataset.v = v; b.onclick = () => { set(v); upd(); this.applySettings(); saveSettings(); sfx('ui_click'); }; s.appendChild(b); }
      upd(); return out;
    };
    const toggle = (label, [a, b], get, set) => {
      const r = h('div', 'srow tsw', `<span class="sl">${label}</span><span class="tsl"><em>${a[1]}</em><i class="sw"></i><em>${b[1]}</em></span>`);
      const upd = () => { r.classList.toggle('down', get() === b[0]); r.querySelectorAll('em').forEach((e, i) => e.classList.toggle('on', (i ? b : a)[0] === get())); };
      r.onclick = () => { set(get() === a[0] ? b[0] : a[0]); upd(); this.applySettings(); saveSettings(); sfx('ui_tick'); }; upd(); return r;
    };
    const c1 = h('section', 'scol'), c2 = h('section', 'scol'); sys.append(c1, c2);
    c1.appendChild(h('h3', '', 'AUDIO MIX')); c1.append(fader('master', 'MASTER'), fader('music', 'MUSIC'), fader('sfx', 'EFFECTS'));
    c1.appendChild(h('h3', '', 'FEEL')); c1.append(fader('shake', 'SHAKE'));
    c2.appendChild(h('h3', '', 'VIDEO'));
    c2.append(...selector('PIXEL SIZE', PIXEL.map(([v, t]) => [v, t]), () => settings.pixel || 'crisp', (v) => this.setPixel(v), (v) => (PIXEL.find((p) => p[0] === v) || PIXEL[0])[2]));
    c2.append(toggle('QUALITY', [['high', 'HIGH'], ['low', 'LOW']], () => settings.quality, (v) => (settings.quality = v)));
    // --- field manual
    const mp = page('controls', 'FIELD MANUAL'), mw = h('div', 'crtwell', manualHTML()); mp.appendChild(mw); skin(mw, 'crt', { seed: 'man2', bezel: 4 });
    // --- save data
    const sv = page('save', 'SAVE DATA'); const slot = h('div', 'slotcard'); sv.appendChild(slot); const row = h('div', 'brow'); sv.appendChild(row);
    const drawSlot = () => {
      const d = saveData(); slot.innerHTML = ''; const win = h('div', 'swin'); win.appendChild(iconArt(d ? 'face_happy' : 'slot_empty', iconScale())); slot.appendChild(win);
      const nT = Object.keys(TROPHIES).length, pri = d?.loadout?.primary && WEAPONS[d.loadout.primary];
      slot.appendChild(h('div', 'sinfo', d ? `<em>SLOT 01 · OPERATOR PHAGOO</em><b>${esc(ROOMS[d.room]?.name || 'Unknown')}</b><span>LEVEL ${d.level ?? 1} · ${d.glucose ?? 0} GLUCOSE · ${Object.keys(d.trophies || {}).length}/${nT} MEDALS</span><span>${pri ? `PRIMARY ${pri.short} · ` : ''}TIME ${fmtTime(d.playTime)}</span>` : '<em>SLOT 01</em><b>EMPTY SLOT</b><span>No operation on record yet.</span>'));
      skin(slot, 'paper', { seed: 'slot', screws: false, hole: 'right' });
      row.innerHTML = '';
      if (this.game?.player) { const b = pushBtn('S', 'SAVE NOW'); b.onclick = () => { if (this.game.cutscene) return; S.hp = this.game.player.hp; save(); drawSlot(); sfx('save'); }; row.appendChild(b); }
      if (d) {
        const ld = pushBtn('L', 'LOAD'); ld.onclick = () => this.confirm('Load your saved operation? Unsaved progress will be lost.', () => { this.closeAll(); if (this.game?.player) this.reloadFromSave(); else this.startGame(true); }); row.appendChild(ld);
        const rs = pushBtn('X', 'ERASE', '', 'danger'); rs.onclick = () => this.confirm('Erase your save forever?', () => { try { localStorage.removeItem('phagoo_save_v1'); } catch {} drawSlot(); sfx('glucose_break'); }); row.appendChild(rs);
      }
    };
    drawSlot(); show(pages[tab] ? tab : 'system');
    panel.appendChild(h('div', 'pnote', `<span>CHANGES ARE SAVED AUTOMATICALLY</span><em>CFG-${serial(JSON.stringify(settings))}</em>`));
  }
  trophies() {
    const { body } = this.panel('MEDALS', 'medals', { code: 'MD' }); const got = allTrophies(); const ids = Object.keys(TROPHIES), n = ids.filter((k) => got[k]).length;
    body.appendChild(h('div', 'tcount', `<span>COMMENDATIONS</span><b class="lcd">${String(n).padStart(2, '0')}/${String(ids.length).padStart(2, '0')}</b><i class="tbar">${ids.map((k, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</i>`));
    const grid = h('div', 'tgrid'); body.appendChild(grid);
    for (const id of ids) {
      const T = TROPHIES[id], on = !!got[id], c = h('div', 'medal' + (on ? ' got' : '')); const win = h('div', 'mwin'); win.appendChild(iconArt('trophy_' + id, iconScale())); c.appendChild(win);
      c.appendChild(h('div', 'mtx', `<b>${on ? esc(T.name) : 'UNAWARDED'}</b><span>${on ? esc(T.desc) : id === 'secret' ? 'Classified.' : esc(T.desc)}</span>`)); grid.appendChild(c);
      skin(c, on ? 'light' : 'dark', { seed: 'md' + id, screws: 'rivets' });
    }
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (!grid.isConnected) return off(); grid.querySelectorAll('.got canvas').forEach((c) => { const nm = c.dataset.icon; if (!ICONS[nm]) return; const g = c.getContext('2d'); g.clearRect(0, 0, 40, 40); g.drawImage(getIconArt(nm, Math.floor(t * 8)), 0, 0); }); });
  }
  credits() {
    const { body } = this.panel('CREDITS', 'credits', { code: 'CR' }); const well = h('div', 'crtwell roller'); body.appendChild(well); skin(well, 'crt', { seed: 'cred', bezel: 4 }); const win = h('div', 'rwin'); well.appendChild(win); const roll = h('div', 'roll'); win.appendChild(roll);
    roll.innerHTML = `<div class="cl big">PHAGOO</div><div class="cl">IMMUNE RESPONSE UNIT MK.II</div><div class="cl dim">a tiny immune odyssey</div><div class="sp"></div>
      <div class="ch">STARRING</div><div class="cl">PHAGOO <em>the bravest little white blood cell</em></div><div class="cl">Papa Phago <em>and his majestic mustache</em></div><div class="cl">Mama Cyta <em>rule three keeper</em></div><div class="cl">Captain Myo <em>Bloodstream Fire Brigade</em></div><div class="cl">Nurse Mari <em>marrow medic · glucose connoisseur</em></div>
      <div class="ch">HOSTILES</div><div class="cl">Gingivore <em>the Plaque Titan</em></div><div class="cl">Malignus <em>the Tumor King</em></div><div class="cl">Carcino-Crabs <em>pinchy</em></div>
      <div class="ch">BUILT WITH</div><div class="cl">Three.js · postprocessing · Blender · Web Audio</div><div class="cl">Procedural tissue, guns, sound &amp; music</div>
      <div class="ch">SPECIAL THANKS</div><div class="cl">Every white blood cell working overtime inside you right now.</div><div class="sp"></div><div class="cl big">THANK YOU</div><div class="cl dim">for playing</div><div class="sp"></div><div class="cl dim">END OF TRANSMISSION</div>`;
    try { audio.music('family', { fade: 2 }); } catch {}
    const t0 = performance.now(); const off = engine.on(() => { if (!roll.isConnected) { off(); try { audio.music(this.game?.room?.def.music ?? 'menu', { fade: 2 }); } catch {} return; } const t = (performance.now() - t0) / 1000, px = artPx(), H = win.clientHeight, y = Math.round((H - t * 14 * px) / px) * px; roll.style.transform = `translateY(${Math.max(y, -roll.offsetHeight)}px)`; });
  }

  // ================= IN-GAME =================
  pause() {
    const g = this.game; if (!g || this.open || g.cutscene || this.escFr === this.fr) return; g.paused = true; engine.timeScale = 0; try { audio.setLowpass?.(0.6); } catch {}
    const { body, el, ent } = this.panel('PAUSED', 'pause', { code: 'PZ' }); body.classList.add('pcols');
    const list = h('nav', 'plist'); body.appendChild(list); const items = [];
    const add = (label, fn, key, cls) => { const b = pushBtn(key || '·', label, '', cls); b.onmouseenter = () => sel(items.indexOf(b)); b.onclick = () => { sfx('ui_click'); fn(); }; list.appendChild(b); items.push(b); };
    let cur = -1; const sel = (i) => { if (i === cur) return; items.forEach((b, j) => b.classList.toggle('on', j === i)); if (cur >= 0) sfx('ui_hover'); cur = i; };
    add('RESUME', () => ent.close(), 'ESC'); add('LOADOUT', () => { ent.close(); setTimeout(() => bus.emit('loadout:open'), 0); }, 'L'); add('GENOME', () => { ent.close(); setTimeout(() => bus.emit('loadout:open'), 0); }, 'TAB'); add('MAP', () => { ent.close(); this.openMap(); }, 'M');
    add('FIELD MANUAL', () => this.manual()); add('SETTINGS', () => this.settings()); add('MEDALS', () => this.trophies());
    add('QUIT TO TITLE', () => this.confirm('Return to the title screen? Progress since your last nurse visit will be lost.', () => { this.closeAll(); this.toTitle(); }), 'Q', 'danger');
    sel(0);
    const of = this.operatorFile(); body.appendChild(of); skin(of, 'manila', { seed: 'dossier', screws: false });
    ent.onClose = () => { g.paused = false; engine.timeScale = 1; try { audio.setLowpass?.(0); } catch {} };
    const off = engine.on(() => {
      if (!el.isConnected) return off(); if (this.stack[this.stack.length - 1] !== ent) return;
      if (input.hit('KeyW') || input.hit('ArrowUp')) sel((cur + items.length - 1) % items.length);
      if (input.hit('KeyS') || input.hit('ArrowDown')) sel((cur + 1) % items.length);
      if (input.hit('Enter')) items[cur].click();
    });
  }
  // dossier in the pause menu: typed fields, loadout with baked gun sprites in recessed windows
  operatorFile() {
    const P = this.game?.player, f = h('aside', 'opfile'), ids = (() => { try { return loadoutIds(); } catch { return []; } })();
    const room = ROOMS[S.room]?.name || '—', hp = P ? `${Math.ceil(P.hp)}/${Math.round(P.maxHp)}` : '—';
    f.innerHTML = `<div class="ofh"><b>OPERATOR FILE</b><em>PHG-${serial(S.room + S.level)}</em></div>
      <div class="ofid"><span class="tape">PHAGOO</span><i class="stamp">ACTIVE</i></div>
      <dl><dt>RANK</dt><dd>LEVEL ${S.level}</dd><dt>MEMBRANE</dt><dd>${hp}</dd><dt>GLUCOSE</dt><dd>${S.glucose ?? 0}</dd><dt>SECTOR</dt><dd>${esc(room)}</dd><dt>MISSION TIME</dt><dd>${fmtTime(S.playTime)}</dd></dl>
      <div class="ofh sub"><b>ISSUED WEAPONS</b><em>${ids.filter(Boolean).length}/2</em></div><div class="oflo"></div>`;
    const lo = f.querySelector('.oflo'), px = artPx();
    ids.forEach((id, i) => {
      const w = id && WEAPONS[id]; const row = h('div', 'ofw' + (w ? '' : ' none'));
      const win = h('div', 'ofwin'); row.appendChild(win);
      if (w) { const sp = gunSprite(id, S.look, { w: 52, h: 19, yaw: 0.36 }); win.appendChild(canvasAt(sp, px)); }
      let a = null; try { a = w ? (this.game?.player?.gun?.ammo?.[id] ?? ammoOf(id)) : null; } catch {}
      row.appendChild(h('div', 'ofwi', w ? `<small>${i ? 'SECONDARY' : 'PRIMARY'} · ${w.cls}</small><b>${esc(w.short)}</b><span>${a ? `${a.mag}/${w.mag}${w.reserveMax === Infinity ? ' · ∞' : ' · +' + a.reserve}` : ''}</span>` : `<small>${i ? 'SECONDARY' : 'PRIMARY'}</small><b>EMPTY</b>`));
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
