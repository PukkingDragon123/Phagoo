// PHAGOO hotbar, after Limbo Phobia's (src/ui/hotbar): a chunky riveted sage plate along the bottom with six
// sockets, each a chamfered steel bezel round a recessed felt bed, a stamped brass key tag top-left and a screw
// bottom-right. 1 2 3 = the equipped actives (cooldown shutters down over the icon, the seconds in Alagard, a white
// flash when ready), F = shield (a glass charge strip; cracked red when broken), E = engulf, C = focus (lit while
// the vessel can pay). An amber strip lights under a socket while that action is held / running. Drawn crisp on a
// canvas at the HUD's art pixel (pix.js artPx), redrawn only when its state changes.
import { rect, bevel, rivet, GUN } from './hiPixel.js';
import { mixHex } from './pixel.js';
import { getIconSprite, ICONS } from '../icons3d.js';
import { SPRITES, artPx } from '../pix.js';
import { S } from '../../game/state.js';
import { MUTATIONS } from '../../game/data.js';

const SOCK = 26, GAP = 3, PAD = 6, SEP = 7;
const SAGE = [0x1c2620, 0x2c3a32, 0x3e5046, 0x52685a, 0x66806e, 0x7c9884, 0x92ae98, 0xa8c2ac, 0xbed4c0, 0xd2e4d2, 0xeaf4e8];
const BRASS = [0x3a2a0e, 0x6a4c16, 0x9a7024, 0xc89a3a, 0xe6c262, 0xf6e0a0];
const FELT = 0x26302b;
// 3x5 key glyphs for the brass tags
const GL = { 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['##.', '..#', '.#.', '#..', '###'], 3: ['##.', '..#', '.#.', '..#', '##.'], F: ['###', '#..', '##.', '#..', '#..'], E: ['###', '#..', '##.', '#..', '###'], C: ['.##', '#..', '#..', '#..', '.##'] };
const hsh = (x, y, s) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };

export class Hotbar {
  constructor(parent) {
    this.el = document.createElement('div'); this.el.className = 'hb'; parent.appendChild(this.el);
    this.cv = document.createElement('canvas'); this.el.appendChild(this.cv); this.g = this.cv.getContext('2d');
    this.slots = ['1', '2', '3', 'F', 'E', 'C'].map((k, i) => ({ k, i, x: PAD + i * (SOCK + GAP) + (i >= 3 ? SEP : 0), cdEl: null, flash: 0, wasCd: false }));
    this.W = PAD * 2 + 6 * SOCK + 5 * GAP + SEP; this.H = PAD * 2 + SOCK + 2;
    this.cv.width = this.W; this.cv.height = this.H;
    for (const s of this.slots) { const d = document.createElement('b'); d.className = 'hb-cd'; this.el.appendChild(d); s.cdEl = d; }
    this.sig = ''; this.t = 0; this.drawT = 0; this.layout();
  }
  layout() {
    const u = (this.u = Math.max(2, artPx()));
    Object.assign(this.cv.style, { width: this.W * u + 'px', height: this.H * u + 'px' });
    for (const s of this.slots) Object.assign(s.cdEl.style, { left: (s.x + SOCK / 2) * u + 'px', top: (PAD + SOCK / 2 + 1) * u + 'px' });
    this.sig = '';
  }
  read(P) {
    const act = S.equipped?.active || [], out = [];
    for (let i = 0; i < 3; i++) {
      const id = act[i], def = id && MUTATIONS[id], cd = id ? P.cds?.[id] || 0 : 0;
      out.push({ icon: def ? def.icon || id : null, cd, max: def?.cd || 1, on: id === 'bulk_up' ? P.bulkT > 0 : id === 'corkscrew_drill' ? P.drillT > 0 : id === 'toxic_cyclone' ? P.cycloneT > 0 : false });
    }
    const sh = P.shield || {}, smax = P.st?.shieldMax || 1;
    out.push({ icon: 'shield', on: !!sh.up, broken: !!sh.broken, bar: Math.max(0, Math.min(1, (sh.val ?? smax) / smax)) });
    out.push({ icon: 'engulf', on: !!P.engulf });
    const can = (P.vessel ?? 0) >= 1 / 3 - 1e-4 && (P.masks ?? 0) < (P.maxMasks ?? 5);
    out.push({ icon: 'vessel', on: !!P.focusing, dim: !can && !P.focusing });
    return out;
  }
  update(dt, P) {
    if (!P) return; this.t += dt; this.drawT -= dt;
    const st = this.read(P);
    for (let i = 0; i < 6; i++) { const s = this.slots[i], v = st[i], cdOn = (v.cd || 0) > 0.05; if (s.wasCd && !cdOn) s.flash = 1; s.wasCd = cdOn; s.flash = Math.max(0, s.flash - dt * 3.5); }
    const sig = st.map((v, i) => `${v.icon}|${v.cd > 0 ? Math.ceil(v.cd * 12) : 0}|${v.on ? 1 : 0}|${v.broken ? (Math.floor(this.t * 4) & 1) : 0}|${v.bar != null ? Math.round(v.bar * 20) : ''}|${v.dim ? 1 : 0}|${this.slots[i].flash > 0 ? Math.ceil(this.slots[i].flash * 6) : 0}`).join(',');
    if (sig !== this.sig && this.drawT <= 0) { this.sig = sig; this.drawT = 1 / 20; this.draw(st); }
    for (let i = 0; i < 6; i++) { const v = st[i], el = this.slots[i].cdEl, txt = v.cd > 0.9 ? String(Math.ceil(v.cd)) : ''; if (el.textContent !== txt) el.textContent = txt; }
  }
  draw(st) {
    const c = this.g, W = this.W, H = this.H; c.clearRect(0, 0, W, H); c.imageSmoothingEnabled = false;
    // the plate: chamfered sage steel, a drop shadow, brushed streaks, grime along the bottom, rivets, a hazard lip
    rect(c, 6, H - 2, W - 10, 2, 0, 0.3);
    bevel(c, 1, 1, W - 3, H - 4, SAGE.slice(2, 10), { chamfer: 4 });
    for (let j = 3; j < H - 5; j += 2) for (let i = 4 + Math.floor(hsh(j, 1, 3) * 9); i < W - 10; i += 7 + Math.floor(hsh(i, j, 3) * 11)) rect(c, i, j, 2 + Math.floor(hsh(i, j, 4) * 6), 1, hsh(i, j, 5) < 0.5 ? SAGE[9] : SAGE[3], 0.22);
    for (let i = 5; i < W - 6; i++) if (hsh(i, 7, 9) < 0.35) rect(c, i, H - 7 + Math.floor(hsh(i, 2, 9) * 3), 1, 1, 0x2a2418, 0.28);
    for (let i = 0; i < 12; i++) { const x = 4 + Math.floor(hsh(i, 3, 11) * (W - 8)), y = 3 + Math.floor(hsh(i, 5, 11) * (H - 8)); rect(c, x, y, 1 + (i % 2), 1, 0xa8584a, 0.45); }
    for (const [x, y] of [[4, 4], [W - 6, 4], [4, H - 7], [W - 6, H - 7]]) rivet(c, x, y, 1);
    // separator rib between the actives and the body keys
    const sx = PAD + 3 * (SOCK + GAP) + Math.floor((SEP - GAP) / 2) - 1;
    rect(c, sx, 4, 2, H - 10, SAGE[2]); rect(c, sx + 2, 4, 1, H - 10, SAGE[8]);
    for (let y = 6; y < H - 8; y += 4) rect(c, sx, y, 2, 2, (y >> 2) & 1 ? 0x1a1612 : 0xe8a42a);
    st.forEach((v, i) => this.socket(c, this.slots[i], v));
    // the cable stub under the plate (Limbo's hanging leads)
    rect(c, Math.floor(W * 0.62), H - 3, 2, 3, 0x2a3a30); rect(c, Math.floor(W * 0.71), H - 3, 2, 3, 0xa8362b);
  }
  socket(c, s, v) {
    const x = s.x, y = PAD, S2 = SOCK;
    rect(c, x + 2, y + S2, S2 - 2, 1, 0, 0.35);
    bevel(c, x, y, S2, S2, GUN.slice(3, 10), { chamfer: 3 });
    // felt bed (recessed): dark edge top-left, light lip bottom-right, a woven texture
    const bx = x + 3, by = y + 3, bw = S2 - 6, bh = S2 - 6;
    rect(c, bx, by, bw, bh, FELT);
    for (let j = 0; j < bh; j++) for (let i = 0; i < bw; i++) { const n = hsh(bx + i, by + j, 7); if (((i + j) & 1) && n < 0.35) rect(c, bx + i, by + j, 1, 1, 0x34403a); else if (n > 0.93) rect(c, bx + i, by + j, 1, 1, 0x1a201d); }
    rect(c, bx, by, bw, 1, 0x101411); rect(c, bx, by, 1, bh, 0x101411); rect(c, bx, by + bh - 1, bw, 1, GUN[6]); rect(c, bx + bw - 1, by, 1, bh, GUN[5]);
    // icon
    const name = v.icon, spr = name && (ICONS[name] ? getIconSprite(name, 0) : SPRITES[name]?.canvas || SPRITES[name]);
    if (spr && spr.width) {
      c.globalAlpha = v.dim ? 0.45 : 1; c.drawImage(spr, bx + Math.floor((bw - 20) / 2), by + Math.floor((bh - 20) / 2), 20, 20); c.globalAlpha = 1;
    }
    // cooldown shutter: slats down from the top, a lit amber edge
    if (v.cd > 0.02) {
      const k = Math.min(1, v.cd / (v.max || 1)), hh = Math.round(bh * k);
      for (let j = 0; j < hh; j++) rect(c, bx, by + j, bw, 1, j % 3 === 2 ? 0x0c100e : 0x1c2420, 0.82);
      rect(c, bx, by + hh, bw, 1, 0xf6c05a, 0.9);
    }
    // shield charge strip (glass) / broken
    if (v.bar != null) {
      rect(c, bx + 1, by + bh - 3, bw - 2, 2, 0x0e1416);
      rect(c, bx + 1, by + bh - 3, Math.round((bw - 2) * v.bar), 2, v.broken ? 0xe8604c : 0x7fd4ff);
      rect(c, bx + 1, by + bh - 3, Math.round((bw - 2) * v.bar), 1, v.broken ? 0xffa090 : 0xd8f4ff);
      if (v.broken && (Math.floor(this.t * 4) & 1)) { rect(c, bx + 3, by + 4, 1, bh - 8, 0xe8604c, 0.8); rect(c, bx + 4, by + 8, 3, 1, 0xe8604c, 0.8); }
    }
    // ready flash
    if (s.flash > 0) { rect(c, x + 1, y + 1, S2 - 2, S2 - 2, 0xffffff, s.flash * 0.55); }
    // brass key tag top-left with its stamped glyph
    const tx = x + 1, ty = y + 1;
    rect(c, tx, ty, 7, 8, BRASS[0]); rect(c, tx + 1, ty + 1, 5, 6, BRASS[3]); rect(c, tx + 1, ty + 1, 5, 1, BRASS[5]); rect(c, tx + 1, ty + 1, 1, 6, BRASS[4]); rect(c, tx + 1, ty + 6, 5, 1, BRASS[2]);
    const gl = GL[s.k]; for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (gl[j][i] === '#') rect(c, tx + 2 + i, ty + 1 + j + 0, 1, 1, 0x2a1c08);
    // screw bottom-right
    rivet(c, x + S2 - 4, y + S2 - 4, 1);
    // held / running: an amber lamp strip under the socket
    if (v.on) { rect(c, x + 4, y + S2 + 1, S2 - 8, 2, 0x6a4010); rect(c, x + 5, y + S2 + 1, S2 - 10, 1, mixHex(0xffd27a, 0xffffff, 0.3)); }
  }
  dispose() { this.el.remove(); }
}
