// In-game HUD: diegetic 3D layer (hud3d.js: face-blob health, floating ability cells) + papercraft text overlays:
// prompts, notifications, cut-ins, boss UI, transitions and cinematic overlays.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIcon, drawIcon, ICONS } from './icons3d.js';
import { Hud3D } from './hud3d.js';
import { Face } from '../gfx/face.js';
import { S, bus, stats, slots, expFor } from '../game/state.js';
import { MUTATIONS, ENEMIES, TROPHIES } from '../game/data.js';
import { clamp, damp, lerp, rand, ease, TAU } from '../core/math.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const KEYS = ['WASD', 'SHIFT', 'SPACE', 'TAB', 'ESC', 'LEFT CLICK', 'RIGHT CLICK', 'MASH E', 'E', 'R', 'Q', 'M', '1', '2', '3'];
export function keyify(t) { return t.replace(/\b(WASD|SHIFT|SPACE|TAB|ESC|LEFT CLICK|RIGHT CLICK|E|R|Q|M)\b/g, '<kbd>$1</kbd>'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MEMORIES = {
  mom_lullaby: { title: 'Mom\'s Lullaby', text: 'Mom hummed to the whole marrow every night. Even the platelets fell asleep.' },
  dad_soup: { title: 'Dad\'s Glucose Soup', text: 'Dad\'s soup was 90% sugar and 10% love. You always asked for seconds.' },
  mom_hug: { title: 'Mama\'s Hug', text: 'You remember Mama wrapping her whole membrane around you during your first thunderstorm heartbeat. "As long as you can hear the heart," she whispered, "you\'re home."' },
  dad_fish: { title: 'Papa\'s Fishing Trip', text: 'Papa once tried to "fish" a glucose crystal out of a capillary with his mustache. He got stuck for six hours. He called it "a strategic rest."' },
};
const iconCanvas = (name, px, cls = 'ico') => { const c = h('canvas', cls); const I = ICONS[name] || { w: 48, h: 48 }; c.width = I.w; c.height = I.h; c.style.width = px + 'px'; c.style.height = (px * I.h / I.w) + 'px'; c.dataset.icon = name; c.getContext('2d').drawImage(getIcon(name, 0), 0, 0); return c; };
function animIcon(c, t) { const n = c.dataset.icon; if (!n) return; const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); drawIcon(g, n, 0, 0, 1, t); }

// ---------------- liquid bar renderer (smooth glass tube, hi-dpi) ----------------
export class LiquidBar {
  constructor(w, hgt, o) { this.s = Math.min(3, Math.max(2, devicePixelRatio || 1)); this.c = h('canvas', 'liq'); this.c.width = w * this.s; this.c.height = hgt * this.s; this.c.style.width = w + 'px'; this.c.style.height = hgt + 'px'; this.g = this.c.getContext('2d'); this.w = w; this.h = hgt; this.o = o; this.v = 1; this.trail = 1; this.slosh = 0; this.t = 0; this.bub = []; }
  update(dt, pct) {
    this.t += dt; const prev = this.v; this.v = damp(this.v, pct, 10, dt); if (pct < prev - 0.002) { this.slosh = Math.min(1.4, this.slosh + (prev - pct) * 12); this.hold = 0.45; }
    this.hold = Math.max(0, (this.hold || 0) - dt); if (this.hold <= 0) this.trail = damp(this.trail, this.v, 4, dt); if (this.trail < this.v) this.trail = this.v;
    this.slosh = damp(this.slosh, 0, 2.2, dt); const H = this.h, fw = this.v * this.w;
    if (fw > 8 && Math.random() < dt * (this.o.bubbles ?? 6)) this.bub.push({ x: rand(4, fw - 4), y: H - 3, r: rand(0.6, 1.6) * H / 16, s: rand(0.25, 0.6) * H, ph: rand(0, 6) });
    for (const b of this.bub) { b.y -= b.s * dt; b.x += Math.sin(this.t * 4 + b.ph) * dt * 3; } this.bub = this.bub.filter((b) => b.y > H * 0.22 && b.x < fw - 2);
    this.draw();
  }
  draw() {
    const { g, w: W, h: H, o, t } = this, R = H / 2, fw = this.v * W, tw = this.trail * W, amp = (0.5 + this.slosh * 2.4) * H / 16;
    g.setTransform(this.s, 0, 0, this.s, 0, 0); g.clearRect(0, 0, W, H);
    const tube = () => { g.beginPath(); g.roundRect(0, 0, W, H, R); };
    g.save(); tube(); g.clip();
    let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.5, o.bg); gr.addColorStop(1, 'rgba(0,0,0,0.35)'); g.fillStyle = o.bg; g.fillRect(0, 0, W, H); g.fillStyle = gr; g.fillRect(0, 0, W, H);
    if (tw > fw + 0.5) { gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#fff'); gr.addColorStop(0.35, o.trail); gr.addColorStop(1, o.trail); g.globalAlpha = 0.85; g.fillStyle = gr; g.fillRect(fw - 2, 0, tw - fw + 2, H); g.globalAlpha = 1; }
    if (fw > 0.5) {
      const top = (x) => H * 0.14 + (Math.sin(x * 0.09 - t * 4.2) * 0.5 + Math.sin(x * 0.031 + t * 2.3) * 0.5) * amp * 0.55 + Math.sin(t * 9 + x * 0.05) * this.slosh * H * 0.06;
      const front = (y) => fw + Math.sin(y * 0.55 + t * 6.5) * amp * 1.1 + Math.sin(t * 13 + y * 0.2) * this.slosh * 2.2;
      g.beginPath(); g.moveTo(-2, H + 2); g.lineTo(-2, top(0)); const xe = Math.max(0, front(0) - 1);
      for (let x = 0; x <= xe; x += 3) g.lineTo(x, top(x)); for (let y = top(xe); y <= H + 2; y += 1.5) g.lineTo(front(y), y); g.closePath();
      gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, o.hi); gr.addColorStop(0.35, o.mid); gr.addColorStop(1, o.lo); g.fillStyle = gr; g.fill();
      g.save(); g.clip();
      // subsurface caustic shimmer
      g.globalCompositeOperation = 'lighter'; for (let i = 0; i < 5; i++) { const cx = ((t * (14 + i * 5) + i * 97) % (W + 60)) - 30; const cg = g.createRadialGradient(cx, H * 0.6, 0, cx, H * 0.6, H * 0.9); cg.addColorStop(0, 'rgba(255,255,255,0.10)'); cg.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = cg; g.fillRect(cx - H, 0, H * 2, H); }
      g.globalCompositeOperation = 'source-over';
      for (const b of this.bub) { g.beginPath(); g.arc(b.x, b.y, b.r, 0, TAU); g.fillStyle = o.bubble; g.fill(); g.lineWidth = Math.max(0.6, b.r * 0.35); g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke(); g.beginPath(); g.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.3, 0, TAU); g.fillStyle = '#fff'; g.fill(); }
      g.restore();
      // surface sheen + meniscus glow
      g.beginPath(); for (let x = 0; x <= xe; x += 3) g.lineTo(x, top(x) + 0.8); g.lineWidth = Math.max(1, H * 0.06); g.strokeStyle = o.shine; g.globalAlpha = 0.9; g.stroke(); g.globalAlpha = 1;
      g.beginPath(); for (let y = top(xe); y <= H; y += 1.5) g.lineTo(front(y) - 0.6, y); g.lineWidth = Math.max(1.2, H * 0.08); g.strokeStyle = o.edge; g.shadowColor = o.edge; g.shadowBlur = H * 0.5; g.stroke(); g.shadowBlur = 0;
    }
    // glass: inner shadow, top specular, bottom bounce
    gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,0.42)'); gr.addColorStop(0.28, 'rgba(255,255,255,0.08)'); gr.addColorStop(0.3, 'rgba(255,255,255,0)'); gr.addColorStop(0.85, 'rgba(255,255,255,0)'); gr.addColorStop(1, 'rgba(255,255,255,0.16)');
    g.fillStyle = gr; g.beginPath(); g.roundRect(H * 0.18, H * 0.08, W - H * 0.36, H * 0.84, R * 0.8); g.fill();
    g.beginPath(); g.roundRect(H * 0.35, H * 0.13, W * 0.55, H * 0.13, H * 0.07); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fill();
    g.restore(); g.save(); tube(); g.lineWidth = 1.5; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.shadowColor = 'rgba(0,0,0,0.9)'; g.shadowBlur = H * 0.35; g.stroke(); g.restore();
  }
}

export class HUD {
  constructor(game, root) {
    this.game = game; this.root = root; this.t = 0;
    const el = (this.el = h('div', 'hud')); root.appendChild(el);
    // --- overlays ---
    this.notes = h('div', 'notes'); el.appendChild(this.notes);
    this.hintEl = h('div', 'hint'); el.appendChild(this.hintEl);
    this.objEl = h('div', 'objective'); el.appendChild(this.objEl);
    this.areaEl = h('div', 'area'); root.appendChild(this.areaEl);
    this.capEl = h('div', 'caption'); root.appendChild(this.capEl);
    this.lbT = h('div', 'lb top'); this.lbB = h('div', 'lb bot'); root.append(this.lbT, this.lbB);
    this.vig = h('div', 'dmgvig'); root.appendChild(this.vig);
    this.flashEl = h('div', 'flash'); root.appendChild(this.flashEl);
    this.fadeEl = h('div', 'fade'); root.appendChild(this.fadeEl);
    this.slCan = h('canvas', 'speedlines'); root.appendChild(this.slCan); this.slA = 0;
    this.wipe = h('canvas', 'wipe'); root.appendChild(this.wipe); this.wipeG = this.wipe.getContext('2d'); this.wipeS = 0; this.wipeDir = 'R'; this.wipeMode = null;
    this.boss = h('div', 'bossbar'); this.boss.innerHTML = '<div class="bname"><b></b><small></small></div><div class="btrack"><i class="chip"></i><i class="fill"></i><span class="pips"></span></div>'; el.appendChild(this.boss);
    this.talkEl = h('div', 'talkp', '<kbd>E</kbd> Talk'); root.appendChild(this.talkEl);
    this.mashEl = h('div', 'mashp', '<div class="mring"><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="17"/><circle class="m" cx="20" cy="20" r="17"/></svg><kbd>E</kbd></div><b>MASH!</b>'); root.appendChild(this.mashEl);
    this.cut = h('div', 'cutin'); root.appendChild(this.cut);
    this.center = h('div', 'centercard'); root.appendChild(this.center);
    this.radioEl = h('div', 'radio'); root.appendChild(this.radioEl);
    this.h3 = new Hud3D(this); engine.portrait = this.h3;
    this.prompt = null; this.visible = true; this.hpPctShown = 1; this.lastHp = 1; this.objText = null;
    this.unsub = [
      bus.on('equip', () => this.h3.sync()), bus.on('node', () => this.h3.sync()), bus.on('stats', () => this.h3.sync()),
      bus.on('digested', (d) => this.noteDigest(d)), bus.on('mutation', (m) => this.noteMutation(m)), bus.on('levelup', (l) => this.levelUp(l)),
      bus.on('trophy', (id) => this.noteTrophy(id)), bus.on('saved', () => this.toast('part_nucleus', 'Progress saved', 'save')),
    ];
    addEventListener('resize', () => this.measure()); this.measure();
    this.offTick = engine.on((dt, raw) => this.drawWipe(raw));
  }
  measure() { this.wipe.width = Math.ceil(innerWidth / 6); this.wipe.height = Math.ceil(innerHeight / 6); this.slCan.width = Math.ceil(innerWidth / 3); this.slCan.height = Math.ceil(innerHeight / 3); }
  show(on) { this.visible = on; this.el.classList.toggle('hidden', !on); this.h3.enabled = on; }
  // ---------- per-frame ----------
  update(dt) {
    this.t += dt; const P = this.game.player; if (!P) return;
    this.h3.update(dt);
    // prompts
    this.updatePrompts(dt);
    // boss
    if (this.bossRef) { const b = this.bossRef, p = clamp(b.hp / b.maxHp); this.bossFill.style.transform = `scaleX(${p})`; this.bossChip = Math.max(p, damp(this.bossChip ?? p, p, 2.5, dt)); this.bossChipEl.style.transform = `scaleX(${this.bossChip})`; const a = b.armor ?? 0; if (a !== this._arm) { this._arm = a; this.bossPips.innerHTML = b.plates.map((pl) => `<i class="${pl.alive ? '' : 'gone'}"></i>`).join(''); } this.boss.classList.toggle('p2', b.phase === 2); }
    // speed lines
    this.slA = damp(this.slA, 0, 3, dt); this.drawSpeed();
  }
  project(x, y, z = 0) { const v = new THREE.Vector3(x, y, z).project(engine.camera); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]; }
  setTalk(npc) { if (npc && this.visible) { const [x, y] = this.project(npc.x, npc.y + (npc.headH ?? 1.2) + 0.7); this.talkEl.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; this.talkEl.classList.add('on'); } else this.talkEl.classList.remove('on'); }
  setPrompt(kind, target) { this.prompt = kind ? { kind, target } : null; this.mashEl.classList.toggle('on', kind === 'mash'); }
  updatePrompts() { const p = this.prompt; if (!p) return; const P = this.game.player, e = p.target; if (!e || !P.engulf) { this.setPrompt(null); return; } const [x, y] = this.project(e.x, e.y + e.r + 0.9); this.mashEl.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; this.mashEl.style.setProperty('--m', clamp(P.engulf.meter)); this.mashEl.classList.toggle('hot', P.engulf.meter > 0.75); }
  speedLines(a) { this.slA = Math.max(this.slA, a); }
  drawSpeed() {
    const c = this.slCan, g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); if (this.slA < 0.02) { c.style.opacity = 0; return; } c.style.opacity = 1;
    const cx = c.width / 2, cy = c.height / 2, R = Math.hypot(cx, cy); g.fillStyle = `rgba(255,255,255,${this.slA * 0.55})`;
    for (let i = 0; i < 70; i++) { const a = (i / 70) * Math.PI * 2 + rand(-0.03, 0.03), r0 = R * rand(0.45, 0.75), w = rand(0.004, 0.012); g.beginPath(); g.moveTo(cx + Math.cos(a - w) * R * 1.1, cy + Math.sin(a - w) * R * 1.1); g.lineTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a + w) * R * 1.1, cy + Math.sin(a + w) * R * 1.1); g.fill(); }
  }
  damageFlash() { this.vig.classList.remove('on'); void this.vig.offsetWidth; this.vig.classList.add('on'); }
  flash(color = '#fff', dur = 0.4) { const f = this.flashEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${dur}s ease-out`; f.style.opacity = 0; }
  fadeFrom(sec = 1.5, color = '#000') { const f = this.fadeEl; f.style.transition = 'none'; f.style.background = color; f.style.opacity = 1; void f.offsetWidth; f.style.transition = `opacity ${sec}s ease-in-out`; f.style.opacity = 0; }
  fadeTo(sec = 1, color = '#000') { const f = this.fadeEl; f.style.background = color; f.style.transition = `opacity ${sec}s ease-in-out`; f.style.opacity = 1; return sleep(sec * 1000); }
  letterbox(on) { this.lbT.classList.toggle('on', on); this.lbB.classList.toggle('on', on); this.show(!on); }
  // ---------- membrane wipe transitions ----------
  transition(on, dir = 'R') {
    this.wipeMode = dir === 'fade' ? 'fade' : 'wipe'; if (this.wipeMode === 'fade') return on ? this.fadeTo(0.6) : (this.fadeFrom(0.8), sleep(300));
    this.wipeDir = { L: 'L', R: 'R', U: 'U', D: 'D' }[dir] || 'R'; this.wipeTarget = on ? 1 : 2; if (on) this.wipeS = 0; this.game.sfx?.('transition_whoosh');
    return new Promise((r) => { this.wipeDone = r; });
  }
  drawWipe(dt) {
    const c = this.wipe, g = this.wipeG; if (this.wipeTarget == null && (this.wipeS === 0 || this.wipeS >= 2)) { if (c.style.opacity !== '0') { g.clearRect(0, 0, c.width, c.height); c.style.opacity = 0; } return; }
    c.style.opacity = 1; const tgt = this.wipeTarget ?? this.wipeS; this.wipeS = Math.min(tgt, this.wipeS + dt * 2.4);
    if (this.wipeS >= tgt && this.wipeDone) { const f = this.wipeDone; this.wipeDone = null; this.wipeTarget = this.wipeS >= 2 ? null : this.wipeTarget; setTimeout(f, tgt === 1 ? 60 : 0); if (this.wipeS >= 2) this.wipeS = 2; }
    const W = c.width, H = c.height, s = this.wipeS, d = this.wipeDir, horiz = d === 'L' || d === 'R', L = horiz ? W : H, M = horiz ? H : W;
    // front edge position along travel axis (0..L), covers from start side; at s>1 the tail edge follows
    const lead = ease.inOut(clamp(s)) * (L * 1.35), tail = ease.inOut(clamp(s - 1)) * (L * 1.35);
    g.clearRect(0, 0, W, H);
    for (let m = 0; m < M; m++) {
      const wob = Math.sin(m * 0.21 + this.t * 6) * 4 + Math.sin(m * 0.07 - this.t * 3) * 7;
      const a = tail - L * 0.18 + wob * 0.8, b = lead - L * 0.18 + wob;
      const p0 = Math.max(0, a), p1 = Math.min(L, b); if (p1 <= p0) continue;
      const draw = (q0, q1, col) => { if (q1 <= q0) return; g.fillStyle = col; const x0 = Math.floor(q0), x1 = Math.ceil(q1); if (d === 'R') g.fillRect(L - x1, m, x1 - x0, 1); else if (d === 'L') g.fillRect(x0, m, x1 - x0, 1); else if (d === 'U') g.fillRect(m, L - x1, 1, x1 - x0); else g.fillRect(m, x0, 1, x1 - x0); };
      draw(p0, p1, '#0b0207'); draw(Math.max(p0, p1 - 3), p1, '#5a1026'); draw(Math.max(p0, p1 - 1.4), p1, '#ff8fb1'); if (s > 1) { draw(p0, Math.min(p1, p0 + 3), '#5a1026'); draw(p0, Math.min(p1, p0 + 1.2), '#ff8fb1'); }
    }
    // inner bubbles
    g.fillStyle = 'rgba(255,143,177,0.18)'; for (let i = 0; i < 14; i++) { const x = (i * 97.3 + this.t * 9) % W, y = (i * 53.1 + Math.sin(this.t + i) * 8 + H) % H; g.fillRect(x | 0, y | 0, 2, 2); }
  }
  // ---------- text overlays ----------
  hint(text, dur = 4) { const e = this.hintEl; e.innerHTML = keyify(text); e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); clearTimeout(this._hintT); this._hintT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_hover', { pitch: 0.8 }); }
  objective(text, dur) {
    const e = this.objEl; clearTimeout(this._objT);
    if (text) { e.innerHTML = `<small>OBJECTIVE</small><span>${keyify(text)}</span>`; e.className = 'objective on'; this.objText = text; if (dur) this._objT = setTimeout(() => e.classList.remove('on'), dur * 1000); this.game.sfx?.('ui_click', { pitch: 0.7 }); }
    else if (this.objText) { e.classList.add('done'); e.innerHTML = `<small>COMPLETE</small><span>✦ ${keyify(this.objText)}</span>`; this.objText = null; this._objT = setTimeout(() => e.classList.remove('on', 'done'), 1400); }
  }
  caption(text, dur = 3) { const e = this.capEl; e.textContent = text; e.classList.add('on'); clearTimeout(this._capT); this._capT = setTimeout(() => e.classList.remove('on'), dur * 1000); }
  areaTitle(def) {
    if (!def?.name || def.noTitle) return; const big = !S.flags['seen_' + def.id] || def.id !== this._lastArea; if (def.id === this._lastArea) return; this._lastArea = def.id;
    const e = this.areaEl; e.className = 'area'; e.innerHTML = `<i class="orn l"></i><div><small>${def.regionName || (def.region === 'bloodstream' ? 'THE BLOODSTREAM' : 'CHAPTER I')}</small><b>${def.name}</b></div><i class="orn r"></i>`;
    clearTimeout(this._areaT); setTimeout(() => { e.classList.add('on'); if (big) this.game.sfx?.('area_title'); }, 700); this._areaT = setTimeout(() => e.classList.remove('on'), 4200);
  }
  chapterCard(title, sub) { const c = this.center; c.className = 'centercard chapter'; c.innerHTML = `<div class="ornline"></div><b>${title}</b><small>${sub || ''}</small><div class="ornline"></div>`; void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('chapter'); clearTimeout(this._cT); this._cT = setTimeout(() => c.classList.remove('on'), 4600); }
  radio(name, text, dur = 6) {
    const r = this.radioEl; r.innerHTML = ''; const f = new Face({ size: 128, brows: true, browThick: 1.4, eyeSize: 0.85, eyeGap: 1.1, ink: '#1a0606', cheeks: '#ff6a5a' }); f.set('determined'); f.talk = Math.min(dur, text.length * 0.035);
    const av = h('div', 'av'); av.appendChild(f.c); f.c.className = 'avf'; r.appendChild(av); const body = h('div', 'rb', `<small>📻 ${name}</small><p></p>`); r.appendChild(body); const p = body.querySelector('p');
    r.classList.add('on'); this.game.sfx?.('radio'); this.game.voice?.('firefighter', text);
    let i = 0, t = 0; const off = engine.on((dt, raw) => { t += raw; f.update(raw); const n = Math.min(text.length, Math.floor(t * 40)); if (n > i) { i = n; p.textContent = text.slice(0, i); } if (t > dur) { off(); r.classList.remove('on'); } });
  }
  cutIn(text, icon, sub) {
    const c = this.cut; c.innerHTML = ''; const band = h('div', 'band'); c.appendChild(band); band.appendChild(h('div', 'lines'));
    if (icon && ICONS[icon]) { const ic = iconCanvas(icon, 150, 'ico cico'); band.appendChild(ic); this._cutIcon = ic; } else this._cutIcon = null;
    band.appendChild(h('div', 'ctxt', `<b>${text}</b>${sub ? `<small>${sub}</small>` : ''}`)); c.classList.remove('on'); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('cutin');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; if (this._cutIcon) animIcon(this._cutIcon, t); if (t > 1.6) off(); });
    clearTimeout(this._cutT); this._cutT = setTimeout(() => c.classList.remove('on'), 1500);
  }
  bossTitle(name, sub, dur = 3) { return this.bossIntro(name, sub, dur, true); }
  async bossIntro(name, sub, dur = 3.4, quick) {
    const c = this.center; c.className = 'centercard boss'; c.innerHTML = `<div class="streak"></div><b>${[...name].map((ch, i) => `<span style="animation-delay:${0.15 + i * 0.07}s">${ch}</span>`).join('')}</b><small>${sub}</small>`; void c.offsetWidth; c.classList.add('on');
    this.game.sfx?.('boss_title'); [...name].forEach((_, i) => setTimeout(() => { engine.shake(0.15); this.game.sfx?.('punch_hit', { pitch: 0.5 + i * 0.05, vol: 0.4 }); }, 150 + i * 70));
    await sleep(dur * 1000); c.classList.remove('on'); await sleep(quick ? 0 : 300);
  }
  bossBar(B) {
    this.bossRef = B; this.boss.classList.toggle('on', !!B); if (!B) return;
    this.boss.querySelector('.bname b').textContent = B.name; this.boss.querySelector('.bname small').textContent = B.title; this.bossFill = this.boss.querySelector('.fill'); this.bossChipEl = this.boss.querySelector('.chip'); this.bossPips = this.boss.querySelector('.pips'); this._arm = -1; this.bossChip = 1;
  }
  unlockCard(icon, kicker, title, desc) {
    const c = this.center; c.className = 'centercard unlock'; c.innerHTML = `<div class="rays"></div><small>${kicker}</small>`; const ic = iconCanvas(icon, 144, 'ico uico'); c.appendChild(ic); c.appendChild(h('b', '', title)); c.appendChild(h('p', '', keyify(desc)));
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('unlock');
    let t = 0; const off = engine.on((dt, raw) => { t += raw; animIcon(ic, t); if ((t > 1 && (input.hit('KeyE') || input.mouse.lp)) || t > 5) { off(); c.classList.remove('on'); } });
  }
  // ---------- notifications ----------
  card(cls, html, life = 4.2) { const n = h('div', 'note ' + cls, html); this.notes.prepend(n); requestAnimationFrame(() => n.classList.add('on')); setTimeout(() => { n.classList.remove('on'); n.classList.add('out'); setTimeout(() => n.remove(), 500); }, life * 1000); while (this.notes.children.length > 4) this.notes.lastChild.remove(); return n; }
  noteDigest(d) {
    const name = ENEMIES[d.type]?.name || d.type, v = d.variant ? `<em class="${d.variant}">${d.variant === 'glow' ? 'GLOWING' : 'ROTTEN'}</em> ` : '';
    const n = this.card('digest' + (d.variant ? ' ' + d.variant : ''), `<header><span>DIGESTED</span><b>${v}${name}</b></header><ul></ul>`);
    const head = n.querySelector('header'); head.prepend(iconCanvas(ENEMIES[d.type]?.icon || 'enemy_staph', 40));
    const ul = n.querySelector('ul'); d.lines.forEach((l, i) => { const li = h('li', l.bad ? 'bad' : ''); li.style.animationDelay = 0.25 + i * 0.12 + 's'; if (ICONS[l.icon]) li.appendChild(iconCanvas(l.icon, 20)); li.appendChild(h('span', '', l.text)); ul.appendChild(li); });
    this.game.sfx?.('notify');
  }
  noteMutation(m) {
    if (!m) return; const def = MUTATIONS[m.id];
    if (m.isNew) { this.unlockCard(def.icon, `NEW ${def.type.toUpperCase()} MUTATION`, def.name, def.desc + (def.type === 'active' ? ' (Equip in TAB · use with Q/2/3)' : '')); }
    else if (m.upgraded) this.unlockCard(def.icon, 'MUTATION EVOLVED', `${def.name} Lv.${m.lv}`, def.lv[m.lv - 1]);
    else { const n = this.card('mut', `<header><span>MUTATION DNA</span><b>${def.name}</b></header><div class="prog"><i style="--p:${m.progress}"></i></div>`); n.querySelector('header').prepend(iconCanvas(def.icon, 40)); }
  }
  levelUp(l) { const n = this.card('lvl', `<header><span>LEVEL UP!</span><b>Level ${l}</b></header><p>+HP · +Damage</p>`, 3.5); n.querySelector('header').prepend(iconCanvas('part_nucleus', 40)); this.game.sfx?.('levelup'); }
  noteTrophy(id) { const T = TROPHIES[id]; if (!T) return; const n = this.card('trophy', `<header><span>TROPHY UNLOCKED</span><b>${T.name}</b></header><p>${T.desc}</p>`, 5); n.querySelector('header').prepend(iconCanvas('trophy_' + id, 44)); this.game.sfx?.('trophy'); }
  toast(icon, text) { const n = this.card('toast', `<span>${text}</span>`, 2); n.prepend(iconCanvas(icon, 22)); }
  memory(o) {
    const M = MEMORIES[o.n] || { title: 'A Warm Memory', text: 'Something about home...' }; const c = this.center; c.className = 'centercard memory'; c.innerHTML = `<small>MEMORY FRAGMENT</small><b>${M.title}</b><p>${M.text}</p>`;
    void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('memory'); let t = 0; const off = engine.on((dt, raw) => { t += raw; if ((t > 1.5 && (input.hit('KeyE') || input.mouse.lp)) || t > 8) { off(); c.classList.remove('on'); } });
  }
  async deathScreen() {
    const c = this.center; c.className = 'centercard death'; c.innerHTML = `<b>${[...'POPPED!'].map((ch, i) => `<span style="animation-delay:${i * 0.06}s">${ch}</span>`).join('')}</b><small>Nurse Mari is on her way...</small>`;
    this.show(false); void c.offsetWidth; c.classList.add('on'); this.game.sfx?.('death_sting');
    await sleep(2600); c.classList.remove('on'); await sleep(200); this.show(true);
  }
  dispose() { this.offTick?.(); this.unsub.forEach((f) => f()); this.el.remove(); engine.portrait = null; this.h3.dispose(); }
}
