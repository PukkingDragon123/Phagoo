// Loading screen, cinematic title menu, settings / save slot, trophies, credits, pause, nurse menu.
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIcon, drawIcon, ICONS } from './icons3d.js';
import { S, settings, saveSettings, hasSave, save, load, resetSave, newGame, allTrophies, bus } from '../game/state.js';
import { TROPHIES } from '../game/data.js';
import { ROOMS } from '../world/rooms.js';
import { MenuScene } from './menuScene.js';
import { keyify, LiquidBar } from './hud.js';
import { particles } from '../gfx/particles.js';
import { clamp, rand, pick, TAU } from '../core/math.js';
import audio from '../audio/audio.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sfx = (n, o) => { try { audio.play(n, o); } catch {} };
const icon = (name, px, cls = 'ico') => { const c = h('canvas', cls); const I = ICONS[name] || { w: 48, h: 48 }; c.width = I.w; c.height = I.h; c.style.width = px + 'px'; c.style.height = (px * I.h / I.w) + 'px'; c.dataset.icon = name; c.getContext('2d').drawImage(getIcon(name, 0), 0, 0); return c; };
const fmtTime = (s) => { s = Math.floor(s); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return hh ? `${hh}h ${mm}m` : `${mm}m ${s % 60}s`; };
const TIPS = ['Weakened germs wobble and see stars. That\'s dinner.', 'Hold RIGHT CLICK longer for a stretchier, stronger punch.', 'Glowing germs are rare and give double rewards.', 'Rotten germs make you sick. Choose your snacks wisely.', 'Nurse Mari heals you, saves your game, and eats 10% of your glucose if you pop.', 'Hit Carcino-Crabs from behind, or break their guard with a charged punch.', 'Your shield breaks if overused. Then you get dizzy!', 'Press TAB to evolve your body with glucose.', 'The Shadow Tumor cannot be hurt. Hide!'];

export class UI {
  constructor(root) {
    this.root = root; this.game = null; this.layer = h('div', 'menus'); root.appendChild(this.layer); this.open = null; this.stack = [];
    this.cursor = h('div', 'cursor', '<svg viewBox="0 0 12 17" shape-rendering="crispEdges"><rect x="0" y="0" width="1" height="1" fill="#000"/><rect x="0" y="1" width="1" height="1" fill="#000"/><rect x="1" y="1" width="1" height="1" fill="#000"/><rect x="0" y="2" width="1" height="1" fill="#000"/><rect x="1" y="2" width="1" height="1" fill="#fff"/><rect x="2" y="2" width="1" height="1" fill="#000"/><rect x="0" y="3" width="1" height="1" fill="#000"/><rect x="1" y="3" width="1" height="1" fill="#fff"/><rect x="2" y="3" width="1" height="1" fill="#fff"/><rect x="3" y="3" width="1" height="1" fill="#000"/><rect x="0" y="4" width="1" height="1" fill="#000"/><rect x="1" y="4" width="1" height="1" fill="#fff"/><rect x="2" y="4" width="1" height="1" fill="#fff"/><rect x="3" y="4" width="1" height="1" fill="#fff"/><rect x="4" y="4" width="1" height="1" fill="#000"/><rect x="0" y="5" width="1" height="1" fill="#000"/><rect x="1" y="5" width="1" height="1" fill="#fff"/><rect x="2" y="5" width="1" height="1" fill="#fff"/><rect x="3" y="5" width="1" height="1" fill="#fff"/><rect x="4" y="5" width="1" height="1" fill="#fff"/><rect x="5" y="5" width="1" height="1" fill="#000"/><rect x="0" y="6" width="1" height="1" fill="#000"/><rect x="1" y="6" width="1" height="1" fill="#fff"/><rect x="2" y="6" width="1" height="1" fill="#fff"/><rect x="3" y="6" width="1" height="1" fill="#fff"/><rect x="4" y="6" width="1" height="1" fill="#fff"/><rect x="5" y="6" width="1" height="1" fill="#fff"/><rect x="6" y="6" width="1" height="1" fill="#000"/><rect x="0" y="7" width="1" height="1" fill="#000"/><rect x="1" y="7" width="1" height="1" fill="#fff"/><rect x="2" y="7" width="1" height="1" fill="#fff"/><rect x="3" y="7" width="1" height="1" fill="#fff"/><rect x="4" y="7" width="1" height="1" fill="#fff"/><rect x="5" y="7" width="1" height="1" fill="#fff"/><rect x="6" y="7" width="1" height="1" fill="#fff"/><rect x="7" y="7" width="1" height="1" fill="#000"/><rect x="0" y="8" width="1" height="1" fill="#000"/><rect x="1" y="8" width="1" height="1" fill="#fff"/><rect x="2" y="8" width="1" height="1" fill="#fff"/><rect x="3" y="8" width="1" height="1" fill="#fff"/><rect x="4" y="8" width="1" height="1" fill="#fff"/><rect x="5" y="8" width="1" height="1" fill="#fff"/><rect x="6" y="8" width="1" height="1" fill="#fff"/><rect x="7" y="8" width="1" height="1" fill="#fff"/><rect x="8" y="8" width="1" height="1" fill="#000"/><rect x="0" y="9" width="1" height="1" fill="#000"/><rect x="1" y="9" width="1" height="1" fill="#fff"/><rect x="2" y="9" width="1" height="1" fill="#fff"/><rect x="3" y="9" width="1" height="1" fill="#fff"/><rect x="4" y="9" width="1" height="1" fill="#fff"/><rect x="5" y="9" width="1" height="1" fill="#fff"/><rect x="6" y="9" width="1" height="1" fill="#fff"/><rect x="7" y="9" width="1" height="1" fill="#fff"/><rect x="8" y="9" width="1" height="1" fill="#fff"/><rect x="9" y="9" width="1" height="1" fill="#000"/><rect x="0" y="10" width="1" height="1" fill="#000"/><rect x="1" y="10" width="1" height="1" fill="#fff"/><rect x="2" y="10" width="1" height="1" fill="#fff"/><rect x="3" y="10" width="1" height="1" fill="#fff"/><rect x="4" y="10" width="1" height="1" fill="#fff"/><rect x="5" y="10" width="1" height="1" fill="#fff"/><rect x="6" y="10" width="1" height="1" fill="#000"/><rect x="7" y="10" width="1" height="1" fill="#000"/><rect x="8" y="10" width="1" height="1" fill="#000"/><rect x="9" y="10" width="1" height="1" fill="#000"/><rect x="10" y="10" width="1" height="1" fill="#000"/><rect x="0" y="11" width="1" height="1" fill="#000"/><rect x="1" y="11" width="1" height="1" fill="#fff"/><rect x="2" y="11" width="1" height="1" fill="#fff"/><rect x="3" y="11" width="1" height="1" fill="#000"/><rect x="4" y="11" width="1" height="1" fill="#fff"/><rect x="5" y="11" width="1" height="1" fill="#fff"/><rect x="6" y="11" width="1" height="1" fill="#000"/><rect x="0" y="12" width="1" height="1" fill="#000"/><rect x="1" y="12" width="1" height="1" fill="#fff"/><rect x="2" y="12" width="1" height="1" fill="#000"/><rect x="4" y="12" width="1" height="1" fill="#000"/><rect x="5" y="12" width="1" height="1" fill="#fff"/><rect x="6" y="12" width="1" height="1" fill="#fff"/><rect x="7" y="12" width="1" height="1" fill="#000"/><rect x="0" y="13" width="1" height="1" fill="#000"/><rect x="1" y="13" width="1" height="1" fill="#000"/><rect x="4" y="13" width="1" height="1" fill="#000"/><rect x="5" y="13" width="1" height="1" fill="#fff"/><rect x="6" y="13" width="1" height="1" fill="#fff"/><rect x="7" y="13" width="1" height="1" fill="#000"/><rect x="0" y="14" width="1" height="1" fill="#000"/><rect x="5" y="14" width="1" height="1" fill="#000"/><rect x="6" y="14" width="1" height="1" fill="#fff"/><rect x="7" y="14" width="1" height="1" fill="#fff"/><rect x="8" y="14" width="1" height="1" fill="#000"/><rect x="5" y="15" width="1" height="1" fill="#000"/><rect x="6" y="15" width="1" height="1" fill="#fff"/><rect x="7" y="15" width="1" height="1" fill="#fff"/><rect x="8" y="15" width="1" height="1" fill="#000"/><rect x="6" y="16" width="1" height="1" fill="#000"/><rect x="7" y="16" width="1" height="1" fill="#000"/></svg>'); root.appendChild(this.cursor);
    addEventListener('mousemove', (e) => { this.cursor.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; });
    this.applySettings();
  }
  applySettings() {
    try { audio.setVolumes({ master: settings.master, music: settings.music, sfx: settings.sfx }); } catch {}
    engine.setQuality?.(settings.quality === 'high'); if (engine.passMotion) engine.passMotion.enabled = settings.motionBlur && settings.quality === 'high';
    engine.shakeMul = settings.shake;
  }
  // ================= LOADING =================
  loading() {
    const el = h('div', 'screen loading'); el.innerHTML = `<canvas class="blob" width="440" height="440"></canvas><div class="lbar"></div><div class="lpct">0%</div><div class="ltip"></div><div class="lgo">Click to begin</div>`;
    this.layer.appendChild(el); const blob = el.querySelector('.blob'), bg = blob.getContext('2d'), bar = new LiquidBar(480, 40, { bg: '#1a0812', hi: '#ffffff', mid: '#f1ecff', lo: '#c4b4ec', shine: '#ffffff', bubble: 'rgba(200,185,245,0.75)', edge: '#ffffff', trail: '#fff', bubbles: 9 }), pct = el.querySelector('.lpct'), tip = el.querySelector('.ltip'); el.querySelector('.lbar').appendChild(bar.c); bar.v = bar.trail = 0;
    let p = 0, shown = 0, t = 0, run = true, tipI = (Math.random() * TIPS.length) | 0; tip.innerHTML = keyify(TIPS[tipI]);
    const tipT = setInterval(() => { tip.classList.add('out'); setTimeout(() => { tipI = (tipI + 1) % TIPS.length; tip.innerHTML = keyify(TIPS[tipI]); tip.classList.remove('out'); }, 350); }, 3400);
    const loop = () => {
      if (!run) return; requestAnimationFrame(loop); t += 1 / 60; shown += (p - shown) * 0.08; pct.textContent = Math.floor(shown * 100) + '%';
      drawBlob(bg, t);
      bar.update(1 / 60, Math.max(0.02, shown));
    };
    loop();
    return {
      set: (v) => { p = clamp(v); },
      done: () => new Promise((res) => {
        p = 1; setTimeout(() => {
          el.classList.add('ready'); const go = () => { removeEventListener('pointerdown', go); removeEventListener('keydown', go); clearInterval(tipT); try { audio.init(); } catch {} sfx('ui_click'); el.classList.add('out'); setTimeout(() => { run = false; el.remove(); }, 900); res(); };
          addEventListener('pointerdown', go); addEventListener('keydown', go);
        }, 700);
      }),
    };
  }
  // ================= TITLE =================
  async mainMenu(fromGame) {
    this.closeAll(); if (this.game) { this.game.teardown?.(); }
    const ms = (this.menuScene = new MenuScene()); try { audio.music('menu', { fade: 3 }); audio.ambience('deep', { fade: 2 }); } catch {}
    const el = (this.titleEl = h('div', 'screen title')); this.layer.appendChild(el);
    const logo = h('div', 'logo'); logo.appendChild(h('h1', '', [...'PHAGOO'].map((c, i) => `<span style="--i:${i}">${c}</span>`).join(''))); logo.appendChild(h('small', '', 'A tiny immune odyssey')); logo.appendChild(h('i', 'crest')); el.appendChild(logo);
    const list = h('nav', 'tmenu'); el.appendChild(list); const items = [];
    const add = (label, fn, sub) => { const b = h('button', 'titem', `<i class="fl l"></i><span>${label}</span><i class="fl r"></i>${sub ? `<small>${sub}</small>` : ''}`); b.onmouseenter = () => sel(items.indexOf(b)); b.onclick = () => { sfx('ui_click'); fn(); }; list.appendChild(b); items.push(b); };
    if (hasSave()) { let d = {}; try { d = JSON.parse(localStorage.getItem('phagoo_save_v1')) || {}; } catch {} add('Continue', () => this.startGame(true), `${ROOMS[d.room]?.name || 'Bloodstream'} · Lv ${d.level}`); }
    add(hasSave() ? 'New Game' : 'Start Game', () => (hasSave() ? this.confirm('Start a new game? Your current save will be overwritten.', () => this.startGame(false)) : this.startGame(false)));
    add('Settings', () => this.settings()); add('Trophies', () => this.trophies()); add('Credits', () => this.credits());
    el.appendChild(h('footer', '', '<span>Best with headphones</span><span>v1.0 · Chapter I</span>'));
    let cur = 0; const sel = (i) => { if (i === cur && items[i].classList.contains('on')) return; items.forEach((b, j) => b.classList.toggle('on', j === i)); if (i !== cur) sfx('ui_hover'); cur = i; };
    sel(0); items[0].classList.add('on');
    let t = 0; const off = engine.on((dt, raw) => {
      t += raw;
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
  panel(title, cls = '') {
    const back = h('div', 'panelwrap ' + cls); const p = h('div', 'panel'); back.appendChild(p);
    p.innerHTML = `<i class="pc tl"></i><i class="pc tr"></i><i class="pc bl"></i><i class="pc br"></i><header><h2>${title}</h2><div class="div"></div></header><div class="pbody"></div><button class="pclose" title="Back">✕</button>`;
    this.layer.appendChild(back); requestAnimationFrame(() => back.classList.add('on')); sfx('ui_open');
    const close = () => { back.classList.remove('on'); sfx('ui_close'); setTimeout(() => back.remove(), 300); this.stack.pop(); this.open = this.stack[this.stack.length - 1] || null; };
    p.querySelector('.pclose').onclick = close; back.onclick = (e) => { if (e.target === back) close(); };
    const ent = { back, close }; this.stack.push(ent); this.open = ent; return { body: p.querySelector('.pbody'), close, el: back };
  }
  closeAll() { while (this.stack.length) this.stack[this.stack.length - 1].close(); }
  confirm(text, yes) {
    const { body, close } = this.panel('Are you sure?', 'small'); body.innerHTML = `<p class="ctext">${text}</p><div class="brow"><button class="btn danger">Yes</button><button class="btn">No</button></div>`;
    const [a, b] = body.querySelectorAll('button'); a.onclick = () => { close(); yes(); }; b.onclick = close;
  }
  settings() {
    const { body } = this.panel('Settings');
    const slider = (key, label) => { const r = h('label', 'srow', `<span>${label}</span><input type="range" min="0" max="1" step="0.05" value="${settings[key]}"><b>${Math.round(settings[key] * 100)}</b>`); const inp = r.querySelector('input'); inp.oninput = () => { settings[key] = +inp.value; r.querySelector('b').textContent = Math.round(settings[key] * 100); this.applySettings(); saveSettings(); }; inp.onchange = () => sfx('ui_tick'); return r; };
    const toggle = (label, get, set) => { const r = h('label', 'srow', `<span>${label}</span><button class="tog"></button>`); const b = r.querySelector('button'); const upd = () => { b.textContent = get(); b.classList.toggle('on', /On|High/.test(get())); }; b.onclick = () => { set(); upd(); this.applySettings(); saveSettings(); sfx('ui_click'); }; upd(); return r; };
    const col1 = h('section', 'scol'); col1.appendChild(h('h3', '', 'Audio')); col1.append(slider('master', 'Master'), slider('music', 'Music'), slider('sfx', 'Effects'));
    col1.appendChild(h('h3', '', 'Video')); col1.append(toggle('Quality', () => (settings.quality === 'high' ? 'High' : 'Low'), () => (settings.quality = settings.quality === 'high' ? 'low' : 'high')), toggle('Motion Blur', () => (settings.motionBlur ? 'On' : 'Off'), () => (settings.motionBlur = !settings.motionBlur)), slider('shake', 'Screen Shake'));
    const col2 = h('section', 'scol'); col2.appendChild(h('h3', '', 'Save Slot')); const slot = h('div', 'slotcard'); col2.appendChild(slot);
    const drawSlot = () => {
      let d = null; try { d = JSON.parse(localStorage.getItem('phagoo_save_v1')); } catch {}
      slot.innerHTML = ''; slot.appendChild(icon(d ? 'face_happy' : 'slot_empty', 64));
      const info = h('div', 'sinfo', d ? `<b>${ROOMS[d.room]?.name || 'Unknown'}</b><span>Level ${d.level} · ${d.glucose} glucose</span><span>${Object.keys(d.trophies || {}).length}/8 trophies · ${fmtTime(d.playTime || 0)}</span>` : '<b>Empty Slot</b><span>No adventure saved yet.</span>'); slot.appendChild(info);
      const row = h('div', 'brow'); col2.querySelector('.brow')?.remove(); col2.insertBefore(row, slot.nextSibling);
      if (this.game?.player) { const sv = h('button', 'btn', 'Save Now'); sv.onclick = () => { if (this.game.cutscene) return; S.hp = this.game.player.hp; save(); drawSlot(); sfx('save'); }; row.appendChild(sv); }
      if (d) { const ld = h('button', 'btn', 'Load'); ld.onclick = () => this.confirm('Load your saved game? Unsaved progress will be lost.', () => { this.closeAll(); if (this.game?.player) this.reloadFromSave(); else this.startGame(true); }); row.appendChild(ld);
        const rs = h('button', 'btn danger', 'Reset'); rs.onclick = () => this.confirm('Delete your save forever?', () => { try { localStorage.removeItem('phagoo_save_v1'); } catch {} drawSlot(); sfx('glucose_break'); }); row.appendChild(rs); }
    };
    drawSlot();
    col2.appendChild(h('h3', '', 'Controls'));
    col2.appendChild(h('div', 'keys', [['WASD', 'Swim'], ['MOUSE', 'Aim'], ['LMB', 'Stretch punch'], ['RMB', 'Charged punch (hold)'], ['R', 'Shield (hold)'], ['SPACE', 'Spin push / dash (hold)'], ['SHIFT', 'Swim faster'], ['E', 'Talk · Engulf (mash)'], ['Q 2 3', 'Mutations'], ['TAB', 'Body & Mutations'], ['M', 'Map'], ['ESC', 'Pause']].map(([k, v]) => `<div><kbd>${k}</kbd><span>${v}</span></div>`).join('')));
    body.append(col1, col2); body.classList.add('cols');
  }
  trophies() {
    const { body } = this.panel('Trophies'); const got = allTrophies(); const grid = h('div', 'tgrid'); body.appendChild(grid);
    const n = Object.keys(TROPHIES).filter((k) => got[k]).length; body.prepend(h('p', 'tcount', `${n} / ${Object.keys(TROPHIES).length} unlocked`));
    for (const [id, T] of Object.entries(TROPHIES)) { const c = h('div', 'trophy' + (got[id] ? ' got' : '')); c.appendChild(icon('trophy_' + id, 96)); c.appendChild(h('b', '', got[id] ? T.name : '???')); c.appendChild(h('span', '', got[id] ? T.desc : (id === 'secret' ? 'A secret...' : T.desc))); grid.appendChild(c); }
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (!grid.isConnected) return off(); if ((this._tt = (this._tt || 0) + raw) > 1 / 6) { this._tt = 0; grid.querySelectorAll('.got canvas').forEach((c) => { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); drawIcon(g, c.dataset.icon, 0, 0, 1, t); }); } });
  }
  credits() {
    const { body } = this.panel('Credits', 'credits'); const roll = h('div', 'roll');
    roll.innerHTML = `<div class="cl big">PHAGOO</div><div class="cl">A tiny immune odyssey</div><div class="sp"></div>
      <div class="ch">Starring</div><div class="cl">PHAGOO <em>the bravest little white blood cell</em></div><div class="cl">Papa Phago <em>and his majestic mustache</em></div><div class="cl">Mama Cyta <em>rule three keeper</em></div><div class="cl">Captain Myo <em>Bloodstream Fire Brigade</em></div><div class="cl">Nurse Mari <em>marrow medic · glucose connoisseur</em></div>
      <div class="ch">Villains</div><div class="cl">Gingivore <em>the Plaque Titan</em></div><div class="cl">Malignus <em>the Tumor King</em></div><div class="cl">Carcino-Crabs <em>pinchy</em></div>
      <div class="ch">Built with</div><div class="cl">Three.js · postprocessing · Blender · Web Audio</div><div class="cl">Procedural tissue, sound & music</div>
      <div class="ch">Special thanks</div><div class="cl">Every white blood cell working overtime inside you right now.</div><div class="sp"></div><div class="cl big">Thank you for playing!</div>`;
    body.appendChild(roll); try { audio.music('family', { fade: 2 }); } catch {}
    const prev = () => { try { audio.music(this.game?.room?.def.music ?? 'menu', { fade: 2 }); } catch {} };
    const mo = new MutationObserver(() => { if (!body.isConnected) { mo.disconnect(); prev(); } }); mo.observe(this.layer, { childList: true });
  }
  // ================= IN-GAME =================
  pause() {
    const g = this.game; if (!g || this.open || g.cutscene) return; g.paused = true; engine.timeScale = 0; try { audio.setLowpass?.(0.6); } catch {}
    const { body, close, el } = this.panel('Paused', 'pause'); el.classList.add('pausewrap');
    const list = h('nav', 'plist'); body.appendChild(list);
    const resume = () => { close(); };
    const add = (label, fn) => { const b = h('button', 'titem', `<i class="fl l"></i><span>${label}</span><i class="fl r"></i>`); b.onmouseenter = () => { list.querySelectorAll('.titem').forEach((x) => x.classList.remove('on')); b.classList.add('on'); sfx('ui_hover'); }; b.onclick = () => { sfx('ui_click'); fn(); }; list.appendChild(b); };
    add('Resume', resume); add('Body & Mutations', () => { close(); this.openUpgrade(); }); add('Map', () => { close(); this.openMap(); }); add('Settings', () => this.settings()); add('Trophies', () => this.trophies());
    add('Quit to Title', () => this.confirm('Return to the title screen? Unsaved progress since your last nurse visit will be lost.', () => { this.closeAll(); this.toTitle(); }));
    list.firstChild.classList.add('on');
    const info = h('div', 'pinfo', `<span>${ROOMS[S.room]?.name || ''}</span><span>Level ${S.level}</span><span>${fmtTime(S.playTime)}</span>`); body.appendChild(info);
    const ent = this.stack[this.stack.length - 1]; const oc = ent.close; ent.close = () => { oc(); g.paused = false; engine.timeScale = 1; try { audio.setLowpass?.(0); } catch {} };
    const off = engine.on(() => { if (!el.isConnected) return off(); if (input.hit('Escape') && this.stack[this.stack.length - 1] === ent) { this.stack[this.stack.length - 1].close(); } });
  }
  async toTitle() { const f = h('div', 'whiteout black'); this.root.appendChild(f); requestAnimationFrame(() => f.classList.add('on')); await sleep(700); this.game?.teardown(); this.mainMenu(true); f.classList.remove('on'); setTimeout(() => f.remove(), 1200); }
  async reloadFromSave() { const f = h('div', 'whiteout black'); this.root.appendChild(f); requestAnimationFrame(() => f.classList.add('on')); await sleep(700); load(); await this.onStart(true); f.classList.remove('on'); setTimeout(() => f.remove(), 1200); }
  openUpgrade() { this.upgrade?.(); }
  openMap() { this.map?.(); }
  // nurse: heal & save, chat
  async nurseMenu(N) {
    const g = this.game, P = g.player; if (g.busy || g.cutscene) return; g.busy = true; P.control = false; N.play('cheer');
    const c = await g.choose(N, [{ text: 'Heal & Save', value: 'heal' }, { text: 'Chat', value: 'chat' }, { text: 'Bye bye!', value: 'bye' }], { timeout: 15, def: 2 });
    if (c === 'heal') { N.play('heal'); g.sfx('heal'); P.hp = P.maxHp; P.poison = 0; P.shield.val = P.st.shieldMax; particles.burst('heart', P.x, P.y + 0.6, 10, { speed: [1, 3], life: 1, size: 0.4 }); g.setCheckpoint(N); await g.say(N, pick(['All patched up and saved, sweetie~', 'Good as new! I wrote your progress in my marrow diary.', 'Healed and saved! Now go eat some germs!']), { expr: 'joy' }); }
    else if (c === 'chat') { const lines = S.flags.boss1 ? ['You ate a TITAN. I\'m telling every cell in the marrow.', 'Myo won\'t stop flexing about you. It\'s exhausting. And cute.'] : S.mutations.poison_spit ? ['Poison spit? Ooh, just don\'t spit in my clinic, okay?', 'Fat deposits melt with poison. Gross! But useful!'] : ['Rumor says a glowing Toxin Bacillus lurks up north in the Toxin Den.', 'Glowing germs are extra tasty. Rotten ones... not so much.', 'Did you know I have 200 sisters? We\'re all called Mari.']; await g.say(N, pick(lines), { expr: 'happy' }); }
    else await g.say(N, 'Stay safe out there!', { expr: 'happy' });
    N.play('idle'); P.control = true; g.busy = false;
  }
}

// loading mascot: soft vector PHAGOO bobbing in the dark, propeller spinning, bubbles trailing
function drawBlob(g, t) {
  const S = 440; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, S, S); g.setTransform(S / 64, 0, 0, S / 64, 0, 0);
  const cx = 32 + Math.sin(t * 1.3) * 5, cy = 35 + Math.sin(t * 2.1) * 3.2, r = 11.5 + Math.sin(t * 4) * 0.35, sq = 1 + Math.sin(t * 4.2) * 0.05, tilt = Math.sin(t * 1.3 + 0.6) * 0.12;
  let gr = g.createRadialGradient(cx, cy, 2, cx, cy, 30); gr.addColorStop(0, 'rgba(225,215,255,0.22)'); gr.addColorStop(1, 'rgba(225,215,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  // trailing bubbles
  for (let i = 0; i < 6; i++) { const bt = (t * 0.55 + i / 6) % 1, bx = cx - 13 - bt * 12 + Math.sin(bt * 9 + i) * 2, by = cy + 7 - bt * 22, br = 0.5 + (1 - bt) * 1.1 * ((i % 3) / 3 + 0.5); g.globalAlpha = 1 - bt; g.beginPath(); g.arc(bx, by, br, 0, TAU); g.strokeStyle = 'rgba(230,220,255,0.9)'; g.lineWidth = 0.25; g.stroke(); g.fillStyle = 'rgba(200,190,255,0.18)'; g.fill(); g.beginPath(); g.arc(bx - br * 0.35, by - br * 0.35, br * 0.25, 0, TAU); g.fillStyle = '#fff'; g.fill(); } g.globalAlpha = 1;
  g.save(); g.translate(cx, cy); g.rotate(tilt); g.scale(sq, 1 / sq);
  // membrane: wobbly ruffled outline
  const pts = []; for (let i = 0; i < 48; i++) { const a = (i / 48) * TAU; pts.push([Math.cos(a) * (r + Math.sin(a * 9 + t * 5) * 0.45 + Math.sin(a * 4 - t * 3) * 0.35), Math.sin(a) * (r + Math.sin(a * 9 + t * 5) * 0.45 + Math.sin(a * 4 - t * 3) * 0.35)]); }
  const path = () => { g.beginPath(); for (let i = 0; i <= 48; i++) { const p = pts[i % 48], q = pts[(i + 1) % 48]; const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2; i ? g.quadraticCurveTo(p[0], p[1], mx, my) : g.moveTo(mx, my); } g.closePath(); };
  g.shadowColor = 'rgba(210,200,255,0.6)'; g.shadowBlur = 18; path(); gr = g.createRadialGradient(-r * 0.35, -r * 0.4, 1, 0, 0, r * 1.1); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.55, '#f4f0ff'); gr.addColorStop(1, '#bfb2e8'); g.fillStyle = gr; g.fill(); g.shadowBlur = 0;
  g.save(); path(); g.clip();
  // nucleus lobes glowing through
  g.globalAlpha = 0.28; for (let i = 0; i < 3; i++) { const a = i * 2.1 + t * 0.3; g.beginPath(); g.ellipse(Math.cos(a) * 3.5 + 1, Math.sin(a) * 2.5 + 3, 3.6, 2.6, a, 0, TAU); g.fillStyle = '#9a7ad8'; g.fill(); } g.globalAlpha = 1;
  gr = g.createLinearGradient(0, -r, 0, r); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(120,90,190,0.35)'); g.fillStyle = gr; g.fillRect(-r * 2, -r * 2, r * 4, r * 4);
  g.restore();
  path(); g.lineWidth = 0.35; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.stroke();
  g.beginPath(); g.ellipse(-r * 0.42, -r * 0.5, r * 0.32, r * 0.16, -0.5, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.95)'; g.fill();
  // face
  const look = Math.sin(t * 0.9) * 0.8, blink = (t % 3.4) < 0.13;
  for (const sx of [-1, 1]) { const ex = sx * 3.1 + look, ey = -0.6;
    if (blink) { g.beginPath(); g.moveTo(ex - 1.3, ey); g.quadraticCurveTo(ex, ey + 0.8, ex + 1.3, ey); g.lineWidth = 0.55; g.lineCap = 'round'; g.strokeStyle = '#1e0a16'; g.stroke(); }
    else { g.beginPath(); g.ellipse(ex, ey, 1.15, 1.3, 0, 0, TAU); g.fillStyle = '#1e0a16'; g.fill(); } }
  for (const sx of [-1, 1]) { g.beginPath(); g.ellipse(sx * 6.2 + look, 1.8, 1.5, 0.8, 0, 0, TAU); g.fillStyle = 'rgba(255,120,160,0.45)'; g.fill(); }
  g.beginPath(); g.moveTo(-2.6 + look, 2.6); g.quadraticCurveTo(look, 5.6, 2.6 + look, 2.6); g.closePath(); g.fillStyle = '#3a0c1e'; g.fill();
  g.fillStyle = '#fff'; g.beginPath(); g.roundRect(-1.2 + look, 2.55, 1.1, 1.3, 0.25); g.fill(); g.beginPath(); g.roundRect(0.15 + look, 2.55, 1.1, 1.3, 0.25); g.fill();
  // propeller beanie
  g.save(); g.translate(0, -r + 0.4);
  const cols = ['#ff4a5e', '#ffd23a', '#3a8aff', '#5ad06a']; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, 0.6); g.arc(0, 0.6, 5.2, Math.PI + (i * Math.PI) / 4, Math.PI + ((i + 1) * Math.PI) / 4); g.closePath(); g.fillStyle = cols[i]; g.fill(); }
  gr = g.createLinearGradient(-5, -4, 3, 1); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.beginPath(); g.arc(0, 0.6, 5.2, Math.PI, TAU); g.fillStyle = gr; g.fill();
  g.fillStyle = '#e8e0f0'; g.fillRect(-0.3, -6.2, 0.6, 1.8); const pw = Math.abs(Math.cos(t * 16)) * 5.5 + 0.6; g.beginPath(); g.ellipse(0, -6.3, pw, 0.55, 0, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.92)'; g.fill(); g.beginPath(); g.ellipse(0, -6.3, 6, 0.9, 0, 0, TAU); g.fillStyle = 'rgba(255,255,255,0.1)'; g.fill();
  g.beginPath(); g.arc(0, -6.3, 0.7, 0, TAU); g.fillStyle = '#ff4a5e'; g.fill();
  g.restore(); g.restore();
}
