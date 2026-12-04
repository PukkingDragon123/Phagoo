// Floating in-world dialogue: letter-pop text anchored to characters in 3D, timed choice panels, barks, damage numbers.
// Lab-industrial look: speech on a small phosphor CRT (steel bezel) with the speaker's name on label-maker tape; choices are
// push buttons with keycaps and a draining lamp row; damage numbers / barks are crisp outlined pixel text, muted colours.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { clamp } from '../core/math.js';
import { mute } from '../ui/pix.js';

const v = new THREE.Vector3();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// any colour the game passes → a muted, readable tone (hex only; names / rgb pass through)
const tone = (col, k = 0.22) => { if (!col) return ''; let c = String(col); if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + [...c.slice(1)].map((x) => x + x).join(''); return /^#[0-9a-f]{6}$/i.test(c) ? mute(c, k) : c; };
const LAMPS = 12;

export class Dialogue {
  constructor(root, game) {
    this.game = game; this.el = document.createElement('div'); this.el.className = 'wt-layer'; root.appendChild(this.el);
    this.items = new Set(); this.audio = null; this.choosing = 0;
  }
  project(x, y, z = 0) { v.set(x, y, z).project(engine.camera); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, v.z]; }
  anchorOf(sp) { return sp ? () => [sp.x, sp.y + (sp.headH ?? 1.2) + 0.25, 0.5] : () => [engine.rig.x, engine.rig.y + 2, 0]; }
  // speaker: entity (with x,y,headH,face|faceObj,voice,name)
  say(sp, text, o = {}) {
    return new Promise((resolve) => {
      const el = document.createElement('div'); el.className = 'wt wt-say' + (o.big ? ' big' : '') + (o.shake ? ' shake' : '') + (o.whisper ? ' whisper' : '');
      const voice = o.voice ?? sp?.voice ?? 'npc'; el.dataset.voice = voice;
      if (sp?.name && !o.noName) { const n = document.createElement('div'); n.className = 'wt-name'; n.innerHTML = `<b>${esc(String(sp.name).toUpperCase())}</b>`; el.appendChild(n); el.classList.add('named'); }
      const body = document.createElement('div'); body.className = 'wt-text'; el.appendChild(body);
      const tail = document.createElement('i'); tail.className = 'wt-tail'; el.appendChild(tail);
      const chars = [...text]; const col = tone(o.color, 0.15); const spans = chars.map((c) => { const s = document.createElement('span'); s.textContent = c === ' ' ? ' ' : c; if (col) s.style.color = col; body.appendChild(s); return s; });
      const cur = document.createElement('i'); cur.className = 'wt-cur'; body.appendChild(cur);
      this.el.appendChild(el);
      const face = sp?.face ?? sp?.faceObj ?? sp?.model?.face;
      if (o.expr && face) face.set(o.expr, o.hold ?? 0);
      const dur = this.game.voice?.(voice, text) ?? text.length * 0.04;
      if (face) face.talk = Math.min(dur, chars.length * 0.035 + 0.2);
      const item = { el, anchor: o.at ? () => o.at : this.anchorOf(sp), t: 0, shown: 0, spans, cps: o.cps ?? 45, done: false };
      this.items.add(item);
      const minRead = o.dur ?? Math.max(1.4, chars.length * 0.055 + 0.8);
      let waited = 0, finished = false;
      const tick = (dt) => {
        item.t += dt; const n = Math.min(spans.length, Math.floor(item.t * item.cps));
        while (item.shown < n) { spans[item.shown].className = 'on'; item.shown++; }
        const skip = !o.noSkip && (input.pressed.has('KeyE') || input.pressed.has('Space') || input.pressed.has('Enter') || input.mouse.lp);
        if (item.shown < spans.length) { if (skip && item.t > 0.15) { item.t = 99; } return; }
        if (!el.classList.contains('done')) el.classList.add('done');
        waited += dt;
        if (!finished && (waited > minRead || (skip && waited > 0.12))) { finished = true; this.close(item); off(); resolve(); }
      };
      const off = engine.on((dt, raw) => tick(raw));
    });
  }
  close(item, fast) { item.el.classList.add('out'); setTimeout(() => { item.el.remove(); this.items.delete(item); }, fast ? 50 : 300); }
  // Timed choices near the speaker. options: [{text, value}] → Promise(value)
  choose(sp, options, o = {}) {
    return new Promise((resolve) => {
      const el = document.createElement('div'); el.className = 'wt wt-choices'; this.choosing++;
      const head = document.createElement('div'); head.className = 'wt-chead'; head.innerHTML = '<span>RESPOND</span>'; el.appendChild(head);
      const timer = document.createElement('div'); timer.className = 'wt-timer'; timer.innerHTML = '<i></i>'.repeat(LAMPS); const lamps = [...timer.children]; head.appendChild(timer);
      const btns = options.map((op, i) => { const b = document.createElement('button'); b.className = 'wt-choice'; b.innerHTML = `<kbd>${i + 1}</kbd><span>${esc(op.text)}</span>`; b.style.animationDelay = i * 0.05 + 's'; b.onmouseenter = () => this.game.sfx('ui_hover'); b.onclick = () => pickI(i); el.appendChild(b); return b; });
      this.el.appendChild(el);
      const item = { el, anchor: o.at ? () => o.at : () => { const p = sp ?? this.game.player; return [p.x + (o.side ?? 0), p.y + (p.headH ?? 1) + 1.2, 0.5]; }, t: 0 };
      this.items.add(item);
      const T = o.timeout ?? 7; let t = 0, done = false, lit = -1;
      const pickI = (i) => { if (done) return; done = true; this.choosing = Math.max(0, this.choosing - 1); btns[i].classList.add('picked'); this.game.sfx('ui_click'); setTimeout(() => this.close(item), 250); off(); resolve(options[i].value ?? i); };
      const off = engine.on((dt, raw) => {
        t += raw; const n = Math.ceil(clamp(1 - t / T) * LAMPS); if (n !== lit) { lit = n; lamps.forEach((l, k) => l.classList.toggle('on', k < n)); }
        if (t / T > 0.7) timer.classList.add('hurry');
        for (let i = 0; i < options.length; i++) if (input.pressed.has('Digit' + (i + 1))) pickI(i);
        if (t >= T && !done) pickI(o.def ?? 0);
      });
    });
  }
  // short floating bark that drifts up and fades (outlined pixel text)
  float(x, y, text, color = '#fff', o = {}) {
    const el = document.createElement('div'); el.className = 'wt wt-float' + (o.big ? ' big' : ''); el.innerHTML = `<b style="color:${tone(color)}">${esc(text)}</b>`; this.el.appendChild(el);
    const item = { el, anchor: () => [x, y + item.t * 0.8, 0.8], t: 0 }; this.items.add(item);
    setTimeout(() => this.close(item), (o.life ?? 1.3) * 1000);
  }
  bark(sp, text, o = {}) { const el = document.createElement('div'); el.className = 'wt wt-bark'; el.innerHTML = `<span>${esc(text)}</span><i class="wt-tail"></i>`; if (o.color) el.style.color = tone(o.color, 0.15); this.el.appendChild(el); const item = { el, anchor: this.anchorOf(sp), t: 0 }; this.items.add(item); const face = sp?.face ?? sp?.model?.face; if (face && o.expr) face.set(o.expr, 1); if (face) face.talk = 0.4; this.game.voice?.(sp?.voice ?? 'npc', text); setTimeout(() => this.close(item), (o.life ?? 1.6) * 1000); }
  // damage numbers: plain → ink, heavy → amber, crit → alarm red with '!', o.color overrides (muted)
  number(x, y, n, heavy, o = {}) {
    const crit = !!(o.crit || heavy === 'crit'), cls = crit ? 'crit' : heavy ? 'heavy' : '', col = o.color ? tone(o.color) : '';
    const el = document.createElement('div'); el.className = 'wt wt-num ' + cls; el.innerHTML = `<b${col ? ` style="color:${col}"` : ''}>${Math.round(n)}${crit ? '!' : ''}</b>`; this.el.appendChild(el);
    const dx = (Math.random() - 0.5) * 0.8; const item = { el, anchor: () => [x + dx * item.t * 2, y + 0.4 + item.t * 1.6 - item.t * item.t * 1.5, 1], t: 0 }; this.items.add(item); setTimeout(() => this.close(item, true), crit ? 900 : 700);
  }
  update(dt) {
    for (const it of this.items) {
      it.t += dt; const [x, y, z] = it.anchor(); const [sx, sy, sz] = this.project(x, y, z);
      if (!it.w || it.t < 0.1) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; } // whole-pixel anchoring keeps pixel text crisp
      it.el.style.transform = `translate(${Math.round(sx - it.w / 2)}px, ${Math.round(sy - it.h)}px)`; it.el.style.opacity = sz > 1 ? 0 : '';
    }
  }
  clear() { for (const it of this.items) it.el.remove(); this.items.clear(); this.choosing = 0; }
}
