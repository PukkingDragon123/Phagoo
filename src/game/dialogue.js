// Floating in-world text (round 4). No boxes, no panels: crisp pixel text with a 1-art-px ink outline, floating above the
// speaker in the world. Typewriter reveal, gentle stepped bob, long lines wrap (centred). Choices float near the player as
// a short list with a pointer; keys 1–n, W/S or arrows + E/Enter, mouse hover/click; a thin shrinking timer line.
// Barks, float texts and damage numbers use the same outlined text at smaller sizes.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { clamp } from '../core/math.js';
import { mute } from '../ui/pix.js';

const v = new THREE.Vector3();
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// any colour the game passes → a light, readable tone for outlined text (hex only; names / rgb pass through)
const tone = (col, k = 0.12) => { if (!col) return ''; let c = String(col); if (/^#[0-9a-f]{3}$/i.test(c)) c = '#' + [...c.slice(1)].map((x) => x + x).join(''); if (!/^#[0-9a-f]{6}$/i.test(c)) return c; const m = mute(c, k), n = parseInt(m.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, L = 0.3 * r + 0.59 * g + 0.11 * b; if (L >= 150) return m; const t = (150 - L) / (255 - L); return '#' + [r, g, b].map((x) => Math.round(x + (255 - x) * t).toString(16).padStart(2, '0')).join(''); };
// speaker name colours by voice (light accents that read on any background with the ink outline)
const VOICE = { boss: '#f6a38f', crab: '#f6a38f', villain: '#f6a38f', nurse: '#bfe2cf', mom: '#f8d58a', dad: '#f8d58a', firefighter: '#f8d58a', npc: '#f8d58a' };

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
      const inner = document.createElement('div'); inner.className = 'wt-in'; el.appendChild(inner);
      if (sp?.name && !o.noName) { const n = document.createElement('b'); n.className = 'wt-name'; n.textContent = String(sp.name).toUpperCase(); n.style.color = VOICE[voice] || VOICE.npc; inner.appendChild(n); el.classList.add('named'); }
      const body = document.createElement('div'); body.className = 'wt-text'; inner.appendChild(body);
      const pip = document.createElement('i'); pip.className = 'wt-pip'; inner.appendChild(pip);
      // words stay together while wrapping: one inline-block per word, letters revealed one by one
      const chars = [...String(text)]; const col = tone(o.color); const spans = []; let word = null;
      for (const c of chars) {
        if (c === ' ' || c === '\n') { word = null; const s = document.createElement('span'); s.textContent = ' '; s.className = 'sp'; body.appendChild(s); spans.push(s); if (c === '\n') body.appendChild(document.createElement('br')); continue; }
        if (!word) { word = document.createElement('span'); word.className = 'w'; body.appendChild(word); }
        const s = document.createElement('span'); s.textContent = c; if (col) s.style.color = col; word.appendChild(s); spans.push(s);
      }
      this.el.appendChild(el);
      const face = sp?.face ?? sp?.faceObj ?? sp?.model?.face;
      if (o.expr && face) face.set(o.expr, o.hold ?? 0);
      const dur = this.game.voice?.(voice, text) ?? text.length * 0.04;
      if (face) face.talk = Math.min(dur, chars.length * 0.035 + 0.2);
      const item = { el, anchor: o.at ? () => o.at : this.anchorOf(sp), t: 0, shown: 0, spans, cps: o.cps ?? 45, done: false, say: true };
      this.items.add(item);
      const minRead = o.dur ?? Math.max(1.4, chars.length * 0.055 + 0.8);
      let waited = 0, finished = false;
      const tick = (dt) => {
        item.t += dt; const n = Math.min(spans.length, Math.floor(item.t * item.cps));
        while (item.shown < n) { spans[item.shown].classList.add('on'); item.shown++; }
        const skip = !o.noSkip && (input.pressed.has('KeyE') || input.pressed.has('Space') || input.pressed.has('Enter') || input.mouse.lp);
        if (item.shown < spans.length) { if (skip && item.t > 0.15) { item.t = 99; } return; }
        if (!el.classList.contains('done')) el.classList.add('done');
        waited += dt;
        if (!finished && (waited > minRead || (skip && waited > 0.12))) { finished = true; this.close(item); off(); resolve(); }
      };
      const off = engine.on((dt, raw) => tick(raw));
    });
  }
  close(item, fast) { item.el.classList.add('out'); setTimeout(() => { item.el.remove(); this.items.delete(item); }, fast ? 50 : 260); }
  // Timed choices floating near the player. options: [{text, value}] → Promise(value)
  choose(sp, options, o = {}) {
    return new Promise((resolve) => {
      const el = document.createElement('div'); el.className = 'wt wt-choices'; this.choosing++;
      const inner = document.createElement('div'); inner.className = 'wt-in'; el.appendChild(inner);
      let cur = o.def ?? 0;
      const btns = options.map((op, i) => {
        const b = document.createElement('button'); b.className = 'wt-choice'; b.innerHTML = `<i class="wt-ptr"></i><kbd>${i + 1}</kbd><span>${esc(op.text)}</span>`; b.style.animationDelay = i * 0.06 + 's';
        b.onmouseenter = () => sel(i); b.onclick = () => pickI(i); inner.appendChild(b); return b;
      });
      const timer = document.createElement('i'); timer.className = 'wt-timer'; timer.innerHTML = '<i></i>'; inner.appendChild(timer); const bar = timer.firstChild;
      this.el.appendChild(el);
      const sel = (i) => { if (i === cur && btns[i].classList.contains('on')) return; btns.forEach((b, j) => b.classList.toggle('on', j === i)); if (cur !== i) this.game.sfx('ui_hover'); cur = i; };
      btns[clamp(cur, 0, btns.length - 1)].classList.add('on');
      const item = { el, anchor: o.at ? () => o.at : () => { const p = this.game.player ?? sp; return [p.x + (o.side ?? 0), p.y - (p.r ?? 0.6) - 0.5, 0.5]; }, t: 0, below: true };
      this.items.add(item);
      const T = o.timeout ?? 7; let t = 0, done = false, w = -1;
      const pickI = (i) => { if (done) return; done = true; this.choosing = Math.max(0, this.choosing - 1); sel(i); btns[i].classList.add('picked'); this.game.sfx('ui_click'); setTimeout(() => this.close(item), 260); off(); resolve(options[i].value ?? i); };
      const off = engine.on((dt, raw) => {
        t += raw; const k = clamp(1 - t / T), nw = Math.round(k * 60); if (nw !== w) { w = nw; bar.style.width = `calc(var(--px) * ${nw})`; }
        timer.classList.toggle('hurry', t / T > 0.7);
        for (let i = 0; i < options.length; i++) if (input.pressed.has('Digit' + (i + 1))) pickI(i);
        if (input.hit?.('ArrowUp') || input.hit?.('KeyW')) sel((cur + btns.length - 1) % btns.length);
        if (input.hit?.('ArrowDown') || input.hit?.('KeyS')) sel((cur + 1) % btns.length);
        if (t > 0.25 && (input.hit?.('Enter') || input.hit?.('KeyE'))) pickI(cur);
        if (t >= T && !done) pickI(o.def ?? 0);
      });
    });
  }
  // short floating line that drifts up and fades (outlined pixel text)
  float(x, y, text, color = '#fff', o = {}) {
    const el = document.createElement('div'); el.className = 'wt wt-float' + (o.big ? ' big' : ''); el.innerHTML = `<b style="color:${tone(color) || '#fbf8ef'}">${esc(text)}</b>`; this.el.appendChild(el);
    const item = { el, anchor: () => [x, y + item.t * 0.8, 0.8], t: 0 }; this.items.add(item);
    setTimeout(() => this.close(item), (o.life ?? 1.3) * 1000);
  }
  bark(sp, text, o = {}) {
    const el = document.createElement('div'); el.className = 'wt wt-bark'; el.innerHTML = `<div class="wt-in"><span>${esc(text)}</span></div>`; if (o.color) el.style.color = tone(o.color); this.el.appendChild(el);
    const item = { el, anchor: this.anchorOf(sp), t: 0 }; this.items.add(item); const face = sp?.face ?? sp?.model?.face; if (face && o.expr) face.set(o.expr, 1); if (face) face.talk = 0.4; this.game.voice?.(sp?.voice ?? 'npc', text); setTimeout(() => this.close(item), (o.life ?? 1.6) * 1000);
  }
  // damage numbers: plain → bone, heavy → saffron, crit → coral with '!', o.color overrides (lightened)
  number(x, y, n, heavy, o = {}) {
    const crit = !!(o.crit || heavy === 'crit'), cls = crit ? 'crit' : heavy ? 'heavy' : '', col = o.color ? tone(o.color) : '';
    const el = document.createElement('div'); el.className = 'wt wt-num ' + cls; el.innerHTML = `<b${col ? ` style="color:${col}"` : ''}>${Math.round(n)}${crit ? '!' : ''}</b>`; this.el.appendChild(el);
    const dx = (Math.random() - 0.5) * 0.8; const item = { el, anchor: () => [x + dx * item.t * 2, y + 0.4 + item.t * 1.6 - item.t * item.t * 1.5, 1], t: 0 }; this.items.add(item); setTimeout(() => this.close(item, true), crit ? 900 : 700);
  }
  update(dt) {
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px')) || 2, pad = px * 8;
    for (const it of this.items) {
      it.t += dt; const [x, y, z] = it.anchor(); const [sx, sy, sz] = this.project(x, y, z);
      if (!it.w || it.t < 0.12 || (it.say && it.t < 3)) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; } // whole-pixel anchoring keeps pixel text crisp
      // keep floating text on screen (speakers near the edges), snapped to the art-pixel grid
      let X = sx - it.w / 2, Y = it.below ? sy : sy - it.h;
      X = Math.min(Math.max(X, pad), innerWidth - it.w - pad); Y = Math.min(Math.max(Y, pad), innerHeight - it.h - pad);
      it.el.style.transform = `translate(${Math.round(X / px) * px}px, ${Math.round(Y / px) * px}px)`; it.el.style.opacity = sz > 1 ? 0 : '';
    }
  }
  clear() { for (const it of this.items) it.el.remove(); this.items.clear(); this.choosing = 0; }
}
