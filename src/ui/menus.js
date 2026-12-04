// Menus, after Limbo Phobia's: no logo, no boxes. The title is floating Alagard words over the eye-level 3D vista
// (menuScene.js) between letterbox bars; pause is the same column over the held, vignetted game. Panels (settings /
// manual / medals / credits / confirm) are riveted sage-steel housings drawn as hi-res pixel art (cell/pxkit.js pxFrame,
// chips, scratches, screws) round a dark recessed glass well; everything on them is Alagard words, phosphor on glass.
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
import { pxFrame, pxHazard, pxVent, pxLamps, pxWeld } from './cell/pxkit.js';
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
const PIXEL = [['crisp', 'Crisp', 'Fine pixels, sharpest detail'], ['retro', 'Retro', 'Classic 16-bit chunk'], ['chunky', 'Chunky', 'Big bold pixels, fastest']];
// field manual. keys: kbd labels; '/' = alternative
const MANUAL = [
  ['Movement', [[['W', 'A', 'S', 'D'], 'Swim'], [['Shift'], 'Sprint', 'tap to dash once learned'], [['Space'], 'Spin push', 'hold to drill']]],
  ['Combat', [[['LMB'], 'Fire AB-47', 'hold for full auto'], [['R'], 'Reload'], [['RMB'], 'Punch', 'hold to charge'], [['F'], 'Shield', 'hold'], [['E'], 'Engulf', 'mash on weakened germs'], [['C'], 'Focus', 'hold still: vessel → mask'], [['Q', '2', '3'], 'Mutations']]],
  ['Operations', [[['L'], 'Loadout', 'or click your own cell'], [['Tab'], 'Genome'], [['M'], 'Map'], [['E'], 'Talk · rest at a nurse'], [['Esc'], 'Pause']]],
];
const manualHTML = () => `<div class="keys">${MANUAL.map(([sec, rows]) => `<section><h4>${sec}</h4>${rows.map(([ks, a, b]) => `<div><span class="kk">${ks.map((k) => (k === '/' ? '<em>/</em>' : `<kbd>${k}</kbd>`)).join('')}</span><span class="kd">${a}${b ? `<small>${b}</small>` : ''}</span></div>`).join('')}</section>`).join('')}</div>`;
// panel push button: small key cap + label
const pushBtn = (legend, label, sub, cls = '') => h('button', 'cbtn ' + cls, `<i class="cap"><b>${legend}</b></i><span class="tl"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span>`);
const canvasAt = (src, px = artPx(), k = 1) => { const c = h('canvas'); c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0); c.style.width = src.width * px * k + 'px'; c.style.height = src.height * px * k + 'px'; return c; };
// list item (title + pause): pointer sprite, per-letter spans (hop), optional subtext
const listItem = (label, sub, cls = '') => h('button', 'titem ' + cls, `<i class="tptr"></i><b>${[...label].map((c, i) => `<span style="--i:${i}">${c === ' ' ? '&nbsp;' : esc(c)}</span>`).join('')}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`);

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
    // Limbo Phobia's title: no logo, no panel — floating Alagard words over the eye-level vista, between letterbox bars
    el.appendChild(h('i', 'tlb top')); el.appendChild(h('i', 'tlb bot'));
    const col = h('div', 'tcol'); el.appendChild(col);
    const nav = h('nav', 'tmenu'); col.appendChild(nav); const L = this.makeList(nav);
    const d = hasSave() ? saveData() : null;
    if (d) L.add('Continue', () => this.startGame(true), `${ROOMS[d.room]?.name || 'Bloodstream'} · Lv ${d.level ?? 1} · ${fmtTime(d.playTime)}`);
    L.add(d ? 'New Game' : 'Start', () => (d ? this.confirm('Start a new game? Your current save will be overwritten.', () => this.startGame(false)) : this.startGame(false)));
    L.add('Settings', () => this.settings()); L.add('Field Manual', () => this.manual()); L.add('Medals', () => this.trophies()); L.add('Credits', () => this.credits());
    L.sel(0, true);
    let t = 0;
    const off = engine.on((dt, raw) => {
      t += raw;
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
    const back = h('div', 'panelwrap fl ' + cls); const p = h('div', 'panel'); back.appendChild(p);
    const name = String(title).toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    p.innerHTML = `<header><b class="ptitle">${esc(name)}</b><em class="pser">${o.code || 'BX'}-${serial(title)}</em><button class="pclose"><kbd>Esc</kbd><span>Back</span></button></header><div class="pwell"><div class="pbody"></div></div>`;
    // the housing: chamfered sage steel (chips, scratches, grime, four screws); the well: a dark glass screen sunk in a bezel
    const seed = Number(serial(title)) % 97, well = p.querySelector('.pwell');
    const fit = (c, x, y, w, ht) => { // the bottom lip's fittings: a vent grille, the hazard strip, three lamps; welds down the sides
      const by = y + ht - 7; pxVent(c, x + 16, by, Math.min(36, Math.floor(w * 0.12)), 4);
      if (w > 160) pxHazard(c, x + Math.floor(w * 0.38), by + 1, Math.floor(w * 0.24), 3, seed);
      pxLamps(c, x + w - 34, by + 2, ['g', 'a', o.alarm ? 'r' : 0]);
      if (ht > 90) { pxWeld(c, x + 2, y + Math.floor(ht * 0.32), Math.floor(ht * 0.36), false); pxWeld(c, x + w - 5, y + Math.floor(ht * 0.32), Math.floor(ht * 0.36), false); }
    };
    const scale = () => Math.max(1, Math.min(3, Math.round(artPx())));
    const fr = [pxFrame(p, { tone: 'sage', seed, wear: 0.7, chamfer: 7, scale, extra: fit }), pxFrame(well, { tone: 'dark', seed: seed + 3, well: 3, wellTint: 0x0c1411, scan: true, screws: false, wear: 0.2, chamfer: 4, scale })];
    const ent = this.pushLayer(back, () => fr.forEach((f) => f.dispose())); p.querySelector('.pclose').onclick = () => ent.close(); back.onclick = (e) => { if (e.target === back) ent.close(); };
    return { body: p.querySelector('.pbody'), well, close: () => ent.close(), el: back, panel: p, ent };
  }
  closeAll() { while (this.stack.length) this.stack[this.stack.length - 1].close(); }
  confirm(text, yes) {
    const { body, close } = this.panel('CONFIRM', 'small confirm', { code: 'CF', alarm: true });
    body.innerHTML = `<p class="ctext"><b>Are you sure?</b>${esc(text)}</p><div class="brow"></div>`;
    const row = body.querySelector('.brow'), a = pushBtn('Y', 'Confirm', '', 'danger'), b = pushBtn('N', 'Cancel', ''); row.append(a, b);
    a.onclick = () => { sfx('ui_click'); close(); yes(); }; b.onclick = () => { sfx('ui_click'); close(); };
    const off = engine.on(() => { if (!row.isConnected) return off(); if (input.hit('KeyY')) a.click(); else if (input.hit('KeyN')) b.click(); });
  }
  manual() { const { body } = this.panel('FIELD MANUAL', 'manual', { code: 'FM' }); body.appendChild(h('div', 'crtwell', manualHTML())); }
  settings(tab = 'system') {
    const { body, panel, well } = this.panel('SETTINGS', 'settings', { code: 'SY' });
    const tabs = h('div', 'ptabs'); panel.insertBefore(tabs, well); const pages = {};
    const show = (k) => { for (const [n, b] of Object.entries(pages)) { b.page.style.display = n === k ? '' : 'none'; b.btn.classList.toggle('on', n === k); } };
    const page = (k, label) => { const btn = h('button', 'ptab', `<span>${label}</span>`), pg = h('div', 'ppage'); btn.onclick = () => { sfx('ui_click'); show(k); }; tabs.appendChild(btn); body.appendChild(pg); pages[k] = { btn, page: pg }; return pg; };
    // --- system: faders, selector, toggle
    const sys = page('system', 'System'); sys.classList.add('cols');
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
    c1.appendChild(h('h3', '', 'Audio')); c1.append(fader('master', 'Master'), fader('music', 'Music'), fader('sfx', 'Effects'));
    c1.appendChild(h('h3', '', 'Feel')); c1.append(fader('shake', 'Shake'));
    c2.appendChild(h('h3', '', 'Video'));
    c2.append(...selector('Pixel Size', PIXEL.map(([v, t]) => [v, t]), () => settings.pixel || 'crisp', (v) => this.setPixel(v), (v) => (PIXEL.find((p) => p[0] === v) || PIXEL[0])[2]));
    c2.append(toggle('Quality', [['high', 'High'], ['low', 'Low']], () => settings.quality, (v) => (settings.quality = v)));
    // --- field manual
    const mp = page('controls', 'Controls'); mp.appendChild(h('div', 'crtwell', manualHTML()));
    // --- save data
    const sv = page('save', 'Save Data'); const slot = h('div', 'slotcard'); sv.appendChild(slot); const row = h('div', 'brow'); sv.appendChild(row);
    const drawSlot = () => {
      const d = saveData(); slot.innerHTML = ''; const win = h('div', 'swin'); win.appendChild(iconArt(d ? 'face_happy' : 'slot_empty', iconScale())); slot.appendChild(win);
      const nT = Object.keys(TROPHIES).length;
      slot.appendChild(h('div', 'sinfo', d ? `<em>Slot 01</em><b>${esc(ROOMS[d.room]?.name || 'Unknown')}</b><span>Level ${d.level ?? 1} · ${d.glucose ?? 0} glucose · ${Object.keys(d.trophies || {}).length}/${nT} medals</span><span>Time ${fmtTime(d.playTime)}</span>` : '<em>Slot 01</em><b>Empty Slot</b><span>No save on record yet.</span>'));
      row.innerHTML = '';
      if (this.game?.player) { const b = pushBtn('S', 'Save Now'); b.onclick = () => { if (this.game.cutscene) return; save(); drawSlot(); sfx('save'); }; row.appendChild(b); }
      if (d) {
        const ld = pushBtn('L', 'Load'); ld.onclick = () => this.confirm('Load your save? Unsaved progress will be lost.', () => { this.closeAll(); if (this.game?.player) this.reloadFromSave(); else this.startGame(true); }); row.appendChild(ld);
        const rs = pushBtn('X', 'Erase', '', 'danger'); rs.onclick = () => this.confirm('Erase your save forever?', () => { try { localStorage.removeItem('phagoo_save_v1'); } catch {} drawSlot(); sfx('glucose_break'); }); row.appendChild(rs);
      }
    };
    drawSlot(); show(pages[tab] ? tab : 'system');
    panel.appendChild(h('div', 'pnote', `<span>Changes save automatically</span><em>CFG-${serial(JSON.stringify(settings))}</em>`));
  }
  trophies() {
    const { body } = this.panel('MEDALS', 'medals', { code: 'MD' }); const got = allTrophies(); const ids = Object.keys(TROPHIES), n = ids.filter((k) => got[k]).length;
    body.appendChild(h('div', 'tcount', `<span>Earned</span><b>${n} / ${ids.length}</b><i class="tbar" style="--p:${(n / Math.max(1, ids.length)).toFixed(3)}"><i></i></i>`));
    const grid = h('div', 'tgrid'); body.appendChild(grid);
    for (const id of ids) {
      const T = TROPHIES[id], on = !!got[id], c = h('div', 'medal' + (on ? ' got' : '')); const win = h('div', 'mwin'); win.appendChild(iconArt('trophy_' + id, iconScale())); c.appendChild(win);
      c.appendChild(h('div', 'mtx', `<b>${on ? esc(T.name) : 'Locked'}</b><span>${on ? esc(T.desc) : id === 'secret' ? 'Classified.' : esc(T.desc)}</span>`)); grid.appendChild(c);
    }
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (!grid.isConnected) return off(); grid.querySelectorAll('.got canvas').forEach((c) => { const nm = c.dataset.icon; if (!ICONS[nm]) return; const g = c.getContext('2d'); g.clearRect(0, 0, 40, 40); g.drawImage(getIconArt(nm, Math.floor(t * 8)), 0, 0); }); });
  }
  credits() {
    const { body } = this.panel('CREDITS', 'credits', { code: 'CR' }); const well = h('div', 'crtwell roller'); body.appendChild(well); const win = h('div', 'rwin'); well.appendChild(win); const roll = h('div', 'roll'); win.appendChild(roll);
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
    const back = h('div', 'panelwrap pause');
    const col = h('div', 'pcol'); back.appendChild(col);
    const room = ROOMS[S.room]; col.appendChild(h('div', 'phead', `<small>${esc(regionName(room?.region))}</small><span>${esc(room?.name || '')}</span>`));
    const nav = h('nav', 'tmenu'); col.appendChild(nav); const L = this.makeList(nav);
    const ent = this.pushLayer(back, () => { g.paused = false; engine.timeScale = 1; try { audio.setLowpass?.(0); } catch {} });
    L.add('Resume', () => ent.close()); L.add('Loadout', () => { ent.close(); setTimeout(() => bus.emit('loadout:open'), 0); }, 'L'); L.add('Map', () => { ent.close(); this.openMap(); }, 'M');
    L.add('Settings', () => this.settings()); L.add('Field Manual', () => this.manual()); L.add('Medals', () => this.trophies());
    L.add('Quit to Title', () => this.confirm('Return to the title screen? Progress since your last nurse rest will be lost.', () => { this.closeAll(); this.toTitle(); }), '', 'danger');
    L.sel(0, true);
    back.onclick = (e) => { if (e.target === back) ent.close(); };
    const off = engine.on((dt, raw) => { if (!back.isConnected) return off(); if (this.stack[this.stack.length - 1] !== ent) return; L.tick(); });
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
