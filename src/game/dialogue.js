// Floating in-world text (round 4b, after Limbo Phobia's cineText / floatChoices). No boxes, no panels, no bubbles: Alagard
// letters with a stepped dark extrusion float over the speaker, drop in one by one on the voice's letter clock and dissolve
// out; choices float beside the hero at different depths, the hot one comes forward with a thread of light to the speaker.
// Barks, float texts and damage numbers use the same outlined Alagard at smaller sizes. API: say, choose, float, bark,
// number, update, clear (unchanged).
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
// cineText tones (ui.css .ct-<voice>: --glow / --ctc)
const GLOW = { boss: 1, crab: 1, villain: 1, nurse: 1, mom: 1, dad: 1, firefighter: 1, npc: 1, phagoo: 1, player: 1, radio: 1 };

export class Dialogue {
  constructor(root, game) {
    this.game = game; this.el = document.createElement('div'); this.el.className = 'wt-layer'; root.appendChild(this.el);
    this.items = new Set(); this.audio = null; this.choosing = 0;
  }
  project(x, y, z = 0) { v.set(x, y, z).project(engine.camera); return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, v.z]; }
  anchorOf(sp) { return sp ? () => [sp.x, sp.y + (sp.headH ?? 1.2) + 0.25, 0.5] : () => [engine.rig.x, engine.rig.y + 2, 0]; }
  // speaker: entity (with x,y,headH,face|faceObj,voice,name). Limbo Phobia cineText: the line floats over the speaker in
  // Alagard; every letter drops and turns in from the lens on the voice's letter clock, trailing the voice's glow, settles
  // on a stepped dark extrusion, the whole line drifts in 3D, then dissolves letter by letter. One line per speaker.
  say(sp, text, o = {}) {
    return new Promise((resolve) => {
      const voice = o.voice ?? sp?.voice ?? 'npc';
      for (const it of this.items) if (it.say && it.sp === sp && sp) this.close(it, true);
      const el = document.createElement('div'); el.className = 'wt ct-line ct-' + (GLOW[voice] ? voice : 'npc') + (o.big ? ' big' : '') + (o.shake ? ' shake' : '') + (o.whisper ? ' whisper' : '');
      if (o.color) el.style.setProperty('--ctc', tone(o.color));
      if (sp?.name && !o.noName) { const n = document.createElement('b'); n.className = 'ct-name'; n.textContent = String(sp.name); el.appendChild(n); }
      const body = document.createElement('div'); body.className = 'ct-body'; el.appendChild(body);
      const chars = [...String(text)], cps = o.cps ?? 38, glyphs = []; let word = null, k = 0;
      const life = Math.max(2.6, chars.length * 0.06 + 1.6); body.style.setProperty('--life', life + 's');
      for (const c of chars) {
        if (c === '\n') { word = null; body.appendChild(document.createElement('br')); continue; }
        if (c === ' ') { word = null; const s = document.createElement('span'); s.className = 'ct-g sp'; s.textContent = ' '; s.style.setProperty('--d', Math.round((k++ * 1000) / cps) + 'ms'); body.appendChild(s); glyphs.push(s); continue; }
        if (!word) { word = document.createElement('span'); word.className = 'ct-w'; body.appendChild(word); }
        const g = document.createElement('span'); g.className = 'ct-g'; g.textContent = c;
        g.style.setProperty('--d', Math.round((k++ * 1000) / cps) + 'ms'); g.style.setProperty('--r', ((Math.random() - 0.5) * 24).toFixed(1) + 'deg');
        word.appendChild(g); glyphs.push(g);
      }
      this.el.appendChild(el);
      const face = sp?.face ?? sp?.faceObj ?? sp?.model?.face;
      if (o.expr && face) face.set(o.expr, o.hold ?? 0);
      const dur = this.game.voice?.(voice, text) ?? text.length * 0.04;
      if (face) face.talk = Math.min(dur, chars.length * 0.035 + 0.2);
      const item = { el, sp, anchor: o.at ? () => o.at : this.anchorOf(sp), t: 0, say: true, glyphs };
      this.items.add(item);
      const typeT = glyphs.length / cps + 0.5, minRead = o.dur ?? Math.max(1.4, chars.length * 0.055 + 0.8);
      let waited = 0, finished = false, rushed = false;
      const tick = (dt) => {
        item.t += dt;
        const skip = !o.noSkip && (input.pressed.has('KeyE') || input.pressed.has('Space') || input.pressed.has('Enter') || input.mouse.lp);
        if (item.t < typeT && !rushed) { if (skip && item.t > 0.15) { rushed = true; el.classList.add('ct-now'); } return; }
        waited += dt;
        if (!finished && (waited > minRead || (skip && waited > 0.12))) { finished = true; this.close(item); off(); resolve(); }
      };
      const off = engine.on((dt, raw) => tick(raw));
    });
  }
  close(item, fast) {
    if (item.closing) return; item.closing = true;
    const gs = item.glyphs || []; gs.forEach((g, i) => g.style.setProperty('--o', Math.round(i * (fast ? 4 : 14)) + 'ms'));
    item.el.classList.add(fast ? 'out-fast' : 'out');
    setTimeout(() => { item.el.remove(); this.items.delete(item); }, fast ? 300 : Math.min(1400, 520 + gs.length * 14));
  }
  // Limbo Phobia floatChoices: the options float beside the hero at different depths and slants, no panel; the one under
  // the pointer comes forward and brightens and a thread of light runs from it to the speaker; the picked one flies to
  // the speaker while the rest dissolve. Keys 1-n, W/S or arrows + E/Enter, mouse. A glowing fuse burns down for timed
  // choices. options: [{text, value}] → Promise(value)
  choose(sp, options, o = {}) {
    return new Promise((resolve) => {
      const el = document.createElement('div'); el.className = 'wt fc-list'; this.choosing++;
      let cur = o.def ?? 0;
      const btns = options.map((op, i) => {
        const b = document.createElement('button'); b.className = 'fc-c';
        b.style.setProperty('--z', [0, -40, 20, -60, 10][i % 5] + 'px'); b.style.setProperty('--ry', [-10, -16, -6, -13, -9][i % 5] + 'deg'); b.style.setProperty('--ph', (i * -1.3).toFixed(1) + 's');
        const t = document.createElement('span'); t.className = 'fc-t';
        [...String(op.text)].forEach((c, j) => { const g = document.createElement('span'); g.className = 'ct-g'; g.textContent = c; g.style.setProperty('--d', i * 120 + j * 18 + 'ms'); g.style.setProperty('--r', ((Math.random() - 0.5) * 20).toFixed(1) + 'deg'); t.appendChild(g); });
        b.innerHTML = `<i class="fc-n">${i + 1}</i>`; b.appendChild(t);
        b.onmouseenter = () => sel(i); b.onclick = () => pickI(i); el.appendChild(b); return b;
      });
      const fuse = document.createElement('i'); fuse.className = 'fc-fuse'; el.appendChild(fuse);
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'fc-thread'); const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); svg.appendChild(line); this.el.appendChild(svg);
      this.el.appendChild(el);
      const sel = (i) => { if (i === cur && btns[i].classList.contains('hot')) return; btns.forEach((b, j) => b.classList.toggle('hot', j === i)); if (cur !== i) this.game.sfx('ui_hover'); cur = i; };
      btns[clamp(cur, 0, btns.length - 1)].classList.add('hot');
      const item = { el, anchor: o.at ? () => o.at : () => { const p = this.game.player ?? sp; return [p.x + (o.side ?? 0) + (p.r ?? 0.6) + 0.7, p.y - 0.5, 0.5]; }, t: 0, left: true, mid: true };
      this.items.add(item);
      const T = o.timeout ?? 7; let t = 0, done = false;
      const spk = this.anchorOf(sp);
      const thread = () => {
        const b = btns[cur]; if (!b || done) { svg.classList.remove('on'); return; }
        const r = b.getBoundingClientRect(), [a0, a1, a2] = spk(), [sx, sy] = this.project(a0, a1, a2);
        const x0 = r.left - 6, y0 = r.top + r.height * 0.55, mx = (x0 + sx) / 2, my = Math.min(y0, sy) - 30;
        line.setAttribute('points', `${x0},${y0} ${(x0 + mx) / 2},${(y0 + my) / 2 + 6} ${mx},${my} ${(mx + sx) / 2},${(my + sy) / 2 - 4} ${sx},${sy + 10}`); svg.classList.add('on');
      };
      const pickI = (i) => {
        if (done) return; done = true; this.choosing = Math.max(0, this.choosing - 1); sel(i); this.game.sfx('ui_click'); svg.classList.remove('on');
        const r = btns[i].getBoundingClientRect(), [a0, a1, a2] = spk(), [sx, sy] = this.project(a0, a1, a2);
        btns[i].style.setProperty('--fx', Math.round(sx - r.left) + 'px'); btns[i].style.setProperty('--fy', Math.round(sy - r.top) + 'px'); btns[i].classList.add('fly');
        btns.forEach((b, j) => { if (j !== i) { b.querySelectorAll('.ct-g').forEach((g, k) => g.style.setProperty('--o', k * 12 + 'ms')); b.classList.add('out'); } });
        fuse.classList.add('gone'); setTimeout(() => { svg.remove(); this.close(item, true); }, 700); off(); resolve(options[i].value ?? i);
      };
      const off = engine.on((dt, raw) => {
        t += raw; fuse.style.setProperty('--k', clamp(1 - t / T).toFixed(3)); fuse.classList.toggle('hurry', t / T > 0.7);
        for (let i = 0; i < options.length; i++) if (input.pressed.has('Digit' + (i + 1))) pickI(i);
        if (input.hit?.('ArrowUp') || input.hit?.('KeyW')) sel((cur + btns.length - 1) % btns.length);
        if (input.hit?.('ArrowDown') || input.hit?.('KeyS')) sel((cur + 1) % btns.length);
        if (t > 0.25 && (input.hit?.('Enter') || input.hit?.('KeyE'))) pickI(cur);
        if (t >= T && !done) pickI(o.def ?? 0);
        if (!done) thread();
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
      let X = it.left ? sx : sx - it.w / 2, Y = it.mid ? sy - it.h / 2 : it.below ? sy : sy - it.h;
      X = Math.min(Math.max(X, pad), innerWidth - it.w - pad); Y = Math.min(Math.max(Y, pad), innerHeight - it.h - pad);
      it.el.style.transform = `translate(${Math.round(X / px) * px}px, ${Math.round(Y / px) * px}px)`; it.el.style.opacity = sz > 1 ? 0 : '';
    }
  }
  clear() { for (const it of this.items) it.el.remove(); this.items.clear(); this.choosing = 0; }
}
