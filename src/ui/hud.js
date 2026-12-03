// In-game HUD: 3D face portrait, sloshing liquid health, shield/exp, glucose, ability & passive slots with
// pixel-art icons + cooldowns, stomach, prompts, notifications, cut-ins, boss UI, transitions & cinematic overlays.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { getIcon, drawIcon, ICONS } from './icons3d.js';
import { CellModel } from '../entities/cellModel.js';
import { Face } from '../gfx/face.js';
import { S, bus, stats, slots, expFor } from '../game/state.js';
import { MUTATIONS, ENEMIES, TROPHIES } from '../game/data.js';
import { clamp, damp, lerp, rand, ease, TAU } from '../core/math.js';

const h = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const KEYS = ['WASD', 'SHIFT', 'SPACE', 'TAB', 'ESC', 'LEFT CLICK', 'RIGHT CLICK', 'MASH E', 'E', 'R', 'Q', 'M', '1', '2', '3'];
export function keyify(t) { return t.replace(/\b(WASD|SHIFT|SPACE|TAB|ESC|LEFT CLICK|RIGHT CLICK|E|R|Q|M)\b/g, '<kbd>$1</kbd>'); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MEMORIES = {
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

// ---------------- 3D portrait (scissored render of a PHAGOO bust) ----------------
class Portrait {
  constructor(hud) {
    this.hud = hud; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(28, 1, 0.1, 50); this.cam.position.set(0.15, 0.25, 4.1); this.cam.lookAt(0, 0.12, 0);
    this.scene.add(new THREE.HemisphereLight(0xfff0f8, 0x401020, 1.6)); const k = new THREE.DirectionalLight(0xffffff, 2.6); k.position.set(2, 3, 4); this.scene.add(k); const r = new THREE.DirectionalLight(0xff8aa8, 3); r.position.set(-3, 1, -2); this.scene.add(r);
    this.model = null; this.t = 0; this.shake = 0; this.enabled = true; this.rect = null; this.bg = new THREE.Color();
  }
  ensure() {
    const P = this.hud.game.player; if (!P) return null;
    if (!this.model) { this.model = new CellModel({ R: 1, face: { teeth: true, eyeSize: 1.05 }, scene: this.scene, opacity: 0.92, core: 0.45, fur: { shells: 22 }, arms: false }); this.scene.add(this.model.root); this.scene.environment = engine.scene.environment; }
    const pm = P.model, m = this.model;
    if (pm.acc.hat && !m.acc.hat) m.addHat('heli'); if (!pm.acc.hat && m.acc.hat) { m.acc.hat.parent?.remove(m.acc.hat); m.acc.hat = null; }
    if (m.acc.hat && pm.acc.hat) { m.acc.hat.rotation.z = pm.acc.hat.rotation.z; m.acc.hat.position.x = pm.acc.hat.position.x; }
    m.propBroken = pm.propBroken; return P;
  }
  render(renderer) {
    if (!this.enabled || !this.rect) return; const P = this.ensure(); if (!P) return; const m = this.model, dt = engine.realDt;
    this.t += dt; this.shake = damp(this.shake, 0, 6, dt);
    const tgt = P.model.face.target; if (m.face.target !== tgt) m.face.set(tgt); m.face.talk = P.model.face.talk; m.face.lookX = Math.sin(this.t * 0.7) * 0.15 + P.aim[0] * 0.25; m.face.lookY = P.aim[1] * 0.15;
    m.bulk = P.model.bulk; m.u.uTintA.value = P.model.u.uTintA.value; m.u.uTintC.value.copy(P.model.u.uTintC.value); m.flash = Math.max(m.flash, P.model.flash);
    m.update(dt, { vx: Math.sin(this.t * 0.8) * 0.3, vy: Math.cos(this.t) * 0.2, aimX: 0.35, aimY: 0.1 });
    m.root.position.set(Math.sin(this.t * 50) * this.shake * 0.06, Math.sin(this.t * 1.6) * 0.04 - 0.05, 0); m.root.rotation.y = -0.35 + Math.sin(this.t * 0.6) * 0.08; m.root.rotation.z = Math.sin(this.t * 0.9) * 0.04;
    const R = this.rect, H = innerHeight, low = P.hpPct < 0.3 ? 0.5 + Math.sin(this.t * 8) * 0.5 : 0;
    this.bg.setRGB(0.09 + low * 0.25, 0.015, 0.035);
    renderer.setScissorTest(true); renderer.setScissor(R.x, H - R.y - R.h, R.w, R.h); renderer.setViewport(R.x, H - R.y - R.h, R.w, R.h);
    const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(); renderer.setClearColor(this.bg, 1); renderer.clear(true, true);
    this.cam.aspect = R.w / R.h; this.cam.updateProjectionMatrix(); renderer.render(this.scene, this.cam);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight); renderer.setClearColor(cc, ca);
  }
}

export class HUD {
  constructor(game, root) {
    this.game = game; this.root = root; this.t = 0;
    const el = (this.el = h('div', 'hud')); root.appendChild(el);
    // --- top-left vitals ---
    const v = h('div', 'vitals'); el.appendChild(v);
    this.pframe = h('div', 'portrait'); this.pframe.innerHTML = '<i class="pc tl"></i><i class="pc tr"></i><i class="pc bl"></i><i class="pc br"></i><b class="lv">1</b>'; v.appendChild(this.pframe); this.lvEl = this.pframe.querySelector('.lv');
    const bars = h('div', 'bars'); v.appendChild(bars);
    this.hpBar = new LiquidBar(300, 36, { bg: '#2a0a14', hi: '#ffffff', mid: '#f3ecff', lo: '#cfc0ee', shine: '#ffffff', bubble: 'rgba(205,190,240,0.9)', edge: '#ffffff', trail: '#ff4a6a', bubbles: 7 });
    const hpw = h('div', 'bar hp'); hpw.appendChild(this.hpBar.c); this.hpTxt = h('span', 'bartxt', '100%'); hpw.appendChild(this.hpTxt); bars.appendChild(hpw); this.hpw = hpw;
    this.shBar = new LiquidBar(200, 14, { bg: '#0a1a2a', hi: '#e8fbff', mid: '#9fe8ff', lo: '#5ab0e0', shine: '#ffffff', bubble: 'rgba(255,255,255,0.7)', edge: '#ffffff', trail: '#ff6a6a', bubbles: 2 });
    const shw = h('div', 'bar sh'); shw.appendChild(this.shBar.c); bars.appendChild(shw); this.shw = shw;
    const ex = h('div', 'bar ex'); this.exFill = h('i'); ex.appendChild(this.exFill); bars.appendChild(ex);
    const row = h('div', 'subrow'); bars.appendChild(row);
    const glu = h('div', 'glu'); glu.appendChild(iconCanvas('glucose', 26)); this.gluTxt = h('span', '', '0'); glu.appendChild(this.gluTxt); row.appendChild(glu); this.gluEl = glu; this.gluShown = 0;
    this.stomachEl = h('div', 'stomach'); row.appendChild(this.stomachEl);
    // --- ability bar (bottom-left) ---
    const ab = (this.abEl = h('div', 'abilities')); el.appendChild(ab);
    // --- base actions (bottom-right) ---
    const ba = (this.baseEl = h('div', 'baseacts')); el.appendChild(ba);
    this.baseSlots = [['punch', 'LMB'], ['stretch_punch', 'RMB'], ['shield', 'R'], ['spin_push', 'SPACE'], ['swim_boost', 'SHIFT'], ['engulf', 'E']].map(([n, k]) => { const s = h('div', 'bslot'); s.appendChild(iconCanvas(n, 50)); s.appendChild(h('kbd', '', k)); const ring = h('i', 'ring'); s.appendChild(ring); ba.appendChild(s); return { s, n, ring }; });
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
    this.portrait = new Portrait(this); engine.portrait = this.portrait;
    this.cdEls = []; this.buildSlots();
    this.prompt = null; this.visible = true; this.hpPctShown = 1; this.lastHp = 1; this.objText = null;
    this.unsub = [
      bus.on('equip', () => this.buildSlots()), bus.on('node', () => this.buildSlots()), bus.on('stats', () => this.buildSlots(true)),
      bus.on('digested', (d) => this.noteDigest(d)), bus.on('mutation', (m) => this.noteMutation(m)), bus.on('levelup', (l) => this.levelUp(l)),
      bus.on('trophy', (id) => this.noteTrophy(id)), bus.on('saved', () => this.toast('part_nucleus', 'Progress saved', 'save')), bus.on('glucose', () => { this.gluEl.classList.remove('pop'); void this.gluEl.offsetWidth; this.gluEl.classList.add('pop'); }),
    ];
    addEventListener('resize', () => this.measure()); this.measure();
    this.offTick = engine.on((dt, raw) => this.drawWipe(raw));
  }
  measure() { const r = this.pframe.getBoundingClientRect(); this.portrait.rect = { x: Math.round(r.left + 6), y: Math.round(r.top + 6), w: Math.round(r.width - 12), h: Math.round(r.height - 12) }; this.wipe.width = Math.ceil(innerWidth / 6); this.wipe.height = Math.ceil(innerHeight / 6); this.slCan.width = Math.ceil(innerWidth / 3); this.slCan.height = Math.ceil(innerHeight / 3); }
  show(on) { this.visible = on; this.el.classList.toggle('hidden', !on); this.portrait.enabled = on; }
  buildSlots(soft) {
    const sl = slots(), key = JSON.stringify([sl, S.equipped, Object.entries(S.mutations).map(([k, v]) => k + v.lv)]); if (soft && key === this._slotKey) return; this._slotKey = key;
    this.abEl.innerHTML = ''; this.cdEls = [];
    const act = h('div', 'srow act'); this.abEl.appendChild(act); const keys = ['Q', '2', '3'];
    for (let i = 0; i < 3; i++) {
      const id = S.equipped.active[i], locked = i >= sl.active; const s = h('div', 'slot big' + (locked ? ' locked' : id ? '' : ' empty'));
      if (locked) s.appendChild(iconCanvas('slot_locked', 56)); else if (id) { s.appendChild(iconCanvas(MUTATIONS[id].icon, 56)); const lv = S.mutations[id]?.lv ?? 1; s.appendChild(h('span', 'lvp', '◆'.repeat(lv))); } else s.appendChild(iconCanvas('slot_empty', 56));
      s.appendChild(h('kbd', '', keys[i])); const cd = h('i', 'cd'); s.appendChild(cd); const cdt = h('span', 'cdt'); s.appendChild(cdt);
      if (id) s.title = MUTATIONS[id].name; act.appendChild(s); this.cdEls.push({ id, cd, cdt, s });
    }
    const pas = h('div', 'srow pas'); this.abEl.appendChild(pas);
    for (let i = 0; i < 3; i++) { const id = S.equipped.passive[i], locked = i >= sl.passive; const s = h('div', 'slot small' + (locked ? ' locked' : id ? '' : ' empty')); s.appendChild(iconCanvas(locked ? 'slot_locked' : id ? MUTATIONS[id].icon : 'slot_empty', 36)); if (id) { s.title = MUTATIONS[id].name; s.appendChild(h('span', 'lvp', '◆'.repeat(S.mutations[id]?.lv ?? 1))); } pas.appendChild(s); }
  }
  // ---------- per-frame ----------
  update(dt) {
    this.t += dt; const P = this.game.player; if (!P) return;
    const pct = clamp(P.hp / P.maxHp); this.hpBar.update(dt, pct); this.hpTxt.textContent = Math.ceil(pct * 100) + '%';
    if (pct < this.lastHp - 0.001) { this.hpw.classList.remove('hit'); void this.hpw.offsetWidth; this.hpw.classList.add('hit'); this.portrait.shake = 1; } this.lastHp = pct;
    this.hpw.classList.toggle('low', pct < 0.3); this.hpw.classList.toggle('bulk', P.bulkT > 0);
    this.shBar.update(dt, clamp(P.shield.val / P.st.shieldMax)); this.shw.classList.toggle('broken', P.shield.broken); this.shw.classList.toggle('up', P.shield.up);
    this.exFill.style.transform = `scaleX(${clamp(S.exp / expFor(S.level))})`; this.lvEl.textContent = S.level;
    if (this.gluShown !== S.glucose) { this.gluShown += Math.sign(S.glucose - this.gluShown) * Math.max(1, Math.floor(Math.abs(S.glucose - this.gluShown) * 0.2)); this.gluTxt.textContent = this.gluShown; }
    // stomach
    const cap = P.st.stomach, sk = cap + ':' + P.stomach.map((s) => s.e.type).join(',');
    if (sk !== this._stomK) { this._stomK = sk; this.stomachEl.innerHTML = ''; for (let i = 0; i < cap; i++) { const s = P.stomach[i]; const d = h('div', 'st' + (s ? ' full' : '')); if (s) d.appendChild(iconCanvas(ENEMIES[s.e.type]?.icon || 'enemy_staph', 22)); d.appendChild(h('i')); this.stomachEl.appendChild(d); } }
    [...this.stomachEl.children].forEach((d, i) => { const s = P.stomach[i]; if (s) d.lastChild.style.setProperty('--p', clamp(s.t / s.dur)); });
    // cooldowns & icon animation
    for (const c of this.cdEls) { if (!c.id) continue; const left = P.cds[c.id] || 0, max = MUTATIONS[c.id].cd || 1; c.cd.style.setProperty('--p', clamp(left / max)); c.cdt.textContent = left > 0.05 ? (left < 1 ? left.toFixed(1) : Math.ceil(left)) : ''; c.s.classList.toggle('ready', left <= 0); if (left <= 0 && c.wasCd) { c.s.classList.remove('flashr'); void c.s.offsetWidth; c.s.classList.add('flashr'); } c.wasCd = left > 0; c.s.classList.toggle('active', (c.id === 'bulk_up' && P.bulkT > 0)); }
    if ((this._iconT = (this._iconT || 0) + dt) > 1 / 6) { this._iconT = 0; for (const c of this.el.querySelectorAll('.slot canvas.ico, .bslot canvas.ico, .glu canvas.ico, .stomach canvas.ico')) animIcon(c, this.t); }
    // base actions state
    const B = this.baseSlots; B[1].ring.style.setProperty('--p', P.charging ? clamp(P.charge) : 0); B[2].s.classList.toggle('on', P.shield.up); B[2].s.classList.toggle('off', P.shield.broken); B[2].ring.style.setProperty('--p', P.shield.broken ? 0 : clamp(P.shield.val / P.st.shieldMax));
    B[3].s.classList.toggle('off', P.bulkT > 0); B[3].ring.style.setProperty('--p', P.spinning ? clamp(P.spinC) : 0); B[4].s.classList.toggle('on', input.key('ShiftLeft') || input.key('ShiftRight')); B[5].s.classList.toggle('on', !!P.engulf);
    B[0].s.classList.toggle('on', !!P.punch && !P.punch.heavy);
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
    const e = this.areaEl; e.className = 'area'; e.innerHTML = `<i class="orn l"></i><div><small>${def.region === 'bloodstream' ? 'THE BLOODSTREAM' : 'CHAPTER I'}</small><b>${def.name}</b></div><i class="orn r"></i>`;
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
  levelUp(l) { const n = this.card('lvl', `<header><span>LEVEL UP!</span><b>Level ${l}</b></header><p>+HP · +Damage</p>`, 3.5); n.querySelector('header').prepend(iconCanvas('part_nucleus', 40)); this.game.sfx?.('levelup'); this.lvEl.classList.remove('pop'); void this.lvEl.offsetWidth; this.lvEl.classList.add('pop'); }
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
  dispose() { this.offTick?.(); this.unsub.forEach((f) => f()); this.el.remove(); engine.portrait = null; }
}
