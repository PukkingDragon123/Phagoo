import { bevel, rivet, hazard, rect, GUN, AMB, RED, GRN, crispCanvas, dprK } from "./hiPixel.js";
import { mixHex } from "./pixel.js";
const sfx = () => {};
import { glyph5x7 } from "./font5x7.js";
const mxOk = () => false;
const mxFrame = null, mxButton = null, mxToggle = null, mxGauge = null, panelSpec = null;
const drawEmblem = () => {};
const mxTone = (t) => t === "red" ? "red" : t === "brass" ? "yellow" : "olive";
const OLIVE = [855816, 1711632, 2501656, 3423266, 4410668, 5595450, 7109196, 9082982, 11188360, 13621936, 15660248];
const OXBL = [918789, 1968649, 3018766, 4200468, 5513242, 6958114, 8667182, 10508866, 12614238, 14460042, 16045252];
const BRASS = [1182724, 2365448, 3679756, 5125650, 6703128, 8413214, 10254892, 12097088, 13939806, 15388810, 16444608];
const DARK = [328966, 723982, 1118998, 1514014, 1974823, 2567218, 3291200, 4278610, 5792107, 8029326, 11055288];
// PHAGOO: the sage steel of the body console and hotbar
const SAGE = [0x1c2620, 0x2c3a32, 0x3e5046, 0x52685a, 0x66806e, 0x7c9884, 0x92ae98, 0xa8c2ac, 0xbed4c0, 0xd2e4d2, 0xeaf4e8];
const RAMPS = { steel: GUN, olive: OLIVE, red: OXBL, brass: BRASS, dark: DARK, sage: SAGE };
function hsh(x, y, s) {
  let h = x * 374761393 + y * 668265263 + s * 974711 | 0;
  h = (h ^ h >>> 13) * 1274126177;
  h ^= h >>> 16;
  return (h >>> 0) % 1e4 / 1e4;
}
function pxPlate(c, x, y, w, h, o = {}) {
  const ramp = RAMPS[o.tone ?? "steel"], ch = o.chamfer ?? Math.max(3, Math.min(10, Math.round(Math.min(w, h) * 0.12)));
  const seed = o.seed ?? 7;
  rect(c, x + 3 + ch, y + h, w - ch * 2, 2, 0, 0.35);
  rect(c, x + w, y + 3 + ch, 2, h - ch * 2, 0, 0.3);
  bevel(c, x, y, w, h, ramp.slice(2, 9), { chamfer: ch, sunk: o.sunk });
  for (let i = 0; i < ch; i++) {
    const k = ch - i;
    rect(c, x + i, y + k - 1, 1, 1, ramp[8]);
    rect(c, x + w - 1 - i, y + k - 1, 1, 1, ramp[5]);
    rect(c, x + i, y + h - k, 1, 1, ramp[4]);
    rect(c, x + w - 1 - i, y + h - k, 1, 1, ramp[2]);
  }
  const gx0 = x + 2, gx1 = x + w - 2;
  for (let j = y + 2; j < y + h - 2; j += 2) {
    for (let i = gx0 + Math.floor(hsh(j, 1, seed) * 9); i < gx1 - 6; i += 7 + Math.floor(hsh(i, j, seed) * 11)) {
      const len = 3 + Math.floor(hsh(i, j, seed + 1) * 8);
      rect(c, i, j, Math.min(len, gx1 - i), 1, hsh(i, j, seed + 2) < 0.5 ? ramp[8] : ramp[3], 0.18);
    }
  }
  const wear = o.wear ?? 0.6;
  if (wear > 0 && w > 16 && h > 10) {
    const nChip = Math.round((w + h) / 26 * wear);
    for (let i = 0; i < nChip; i++) {
      const side = Math.floor(hsh(i, 3, seed) * 4), t = hsh(i, 5, seed), len = 2 + Math.floor(hsh(i, 7, seed) * 5);
      const cx = side < 2 ? x + ch + 2 + Math.floor(t * (w - ch * 2 - 6)) : side === 2 ? x + 1 : x + w - 3;
      const cy = side === 0 ? y + 1 : side === 1 ? y + h - 3 : y + ch + 2 + Math.floor(t * (h - ch * 2 - 6));
      const hz = side < 2;
      rect(c, cx, cy, hz ? len : 2, hz ? 2 : len, ramp[9], 0.55);
      rect(c, cx, cy + (hz ? 2 : 0), hz ? len : 1, 1, ramp[1], 0.6);
    }
    const nScr = Math.round(w * h / 2400 * wear) + 1;
    for (let i = 0; i < nScr; i++) {
      let sx = x + 4 + Math.floor(hsh(i, 11, seed) * (w - 8)), sy = y + 3 + Math.floor(hsh(i, 13, seed) * (h - 6));
      const n = 3 + Math.floor(hsh(i, 17, seed) * 9), dx = hsh(i, 19, seed) < 0.5 ? 1 : -1;
      for (let k = 0; k < n && sx > x + 2 && sx < x + w - 3 && sy < y + h - 3; k++) {
        rect(c, sx, sy, 1, 1, ramp[9], 0.35);
        rect(c, sx, sy + 1, 1, 1, ramp[1], 0.25);
        sx += dx;
        if (k % 2) sy++;
      }
    }
    const gh = Math.min(10, Math.floor(h * 0.3));
    for (let j = 0; j < gh; j++) for (let i = x + ch; i < x + w - ch; i += 2 + (i + j) % 3) if (hsh(i, j, seed + 21) < 0.28 * wear * (j / gh)) rect(c, i, y + h - gh - 2 + j, 1, 1, 1709064, 0.35);
    if (wear > 0.4 && w >= 40 && h >= 24 && o.screws !== false) {
      const rx = x + w - 9, ry = y + h - 6;
      for (let k = 0; k < 4; k++) rect(c, rx + k % 2, ry + k, 1, 1, k < 2 ? 6960146 : 4858380, 0.45 - k * 0.08);
    }
  }
  const well = o.well ?? 0;
  if (well > 0 && w > well * 2 + 4 && h > well * 2 + 4) {
    const wx = x + well, wy = y + well, ww = w - well * 2, wh = h - well * 2, wc = Math.max(2, ch - well + 2);
    const tint = o.wellTint ?? 855050;
    rect(c, wx - 1 + wc, wy - 1, ww + 2 - wc * 2, wh + 2, 328708);
    rect(c, wx - 1, wy - 1 + wc, ww + 2, wh + 2 - wc * 2, 328708);
    for (let i = 0; i < wc; i++) {
      rect(c, wx + i - 1 + 0, wy + wc - i - 1, 1, 1, 328708);
      rect(c, wx + ww - i, wy + wc - i - 1, 1, 1, 328708);
      rect(c, wx + i - 1, wy + wh - wc + i, 1, 1, 328708);
      rect(c, wx + ww - i, wy + wh - wc + i, 1, 1, 328708);
    }
    rect(c, wx + wc, wy, ww - wc * 2, wh, tint);
    rect(c, wx, wy + wc, ww, wh - wc * 2, tint);
    for (let i = 0; i < wc; i++) {
      rect(c, wx + wc - i, wy + i, ww - (wc - i) * 2, 1, tint);
      rect(c, wx + wc - i, wy + wh - 1 - i, ww - (wc - i) * 2, 1, tint);
    }
    rect(c, wx + wc, wy, ww - wc * 2, 2, 0, 0.5);
    rect(c, wx, wy + wc, 2, wh - wc * 2, 0, 0.4);
    rect(c, wx + wc, wy + wh, ww - wc * 2, 1, ramp[7], 0.8);
    rect(c, wx + ww, wy + wc, 1, wh - wc * 2, ramp[6], 0.7);
    for (let j = wy + 2; j < wy + wh - 2; j += 3) for (let i = wx + 3 + j % 5; i < wx + ww - 3; i += 9 + Math.floor(hsh(i, j, seed + 5) * 7)) rect(c, i, j, 1, 1, mixHex(tint, 16777215, 0.06));
    if (o.scan) for (let j = wy + 1; j < wy + wh - 1; j += 2) rect(c, wx + 1, j, ww - 2, 1, 0, 0.22);
  }
  if (well >= 14) {
    let tx = x + ch + 8;
    const by = y + Math.floor((well - 13) / 2);
    if (o.crest) {
      pxCrest(c, tx, by, 13);
      tx += 19;
    }
    if (o.serial) tx += pxSerial(c, tx, by - 1, o.serial).w + 8;
    let rx = x + w - ch - 10;
    if (o.vents) {
      const vw = Math.min(64, Math.floor(w * 0.16));
      rx -= vw;
      pxVent(c, rx, y + 3, vw, well - 6);
      rx -= 10;
    }
    if (o.lamps?.length) {
      rx -= (o.lamps.length - 1) * 9;
      pxLamps(c, rx, y + Math.floor(well / 2), o.lamps);
    }
    if (o.welds) {
      pxWeld(c, x + 3, y + Math.floor(h * 0.35), Math.floor(h * 0.3), false);
      pxWeld(c, x + w - 6, y + Math.floor(h * 0.35), Math.floor(h * 0.3), false);
    }
    if (o.gland) pxGland(c, x + w - ch - 14, y + h - Math.ceil(well / 2), 0, Math.ceil(well / 2) - 2);
  }
  if (o.screws !== false && w >= 40 && h >= 24) {
    const sx = Math.max(4, Math.min(well > 0 ? Math.floor(well / 2) + 1 : 6, 7)) + Math.floor(ch * 0.35);
    const r = w >= 120 && h >= 48 ? 2 : 1;
    rivet(c, x + sx, y + sx, r, true);
    rivet(c, x + w - 1 - sx, y + sx, r, true);
    rivet(c, x + sx, y + h - 1 - sx, r, true);
    rivet(c, x + w - 1 - sx, y + h - 1 - sx, r, true);
  }
  if (o.hazard && w > 60) hazard(c, x + ch + 10, y + h - Math.max(3, Math.floor((o.well ?? 4) * 0.7)) - 1, Math.min(64, w - ch * 2 - 20), Math.max(2, Math.floor((o.well ?? 4) * 0.5)), 15250730, 1512719, 6);
}
function pxLamp(c, x, y, on, ramp = AMB, r = 3) {
  rect(c, x - r - 1, y - r, r * 2 + 3, r * 2 + 1, GUN[1]);
  rect(c, x - r, y - r - 1, r * 2 + 1, r * 2 + 3, GUN[1]);
  rect(c, x - r, y - r, r * 2 + 1, r * 2 + 1, GUN[6]);
  rect(c, x - r + 1, y - r + 1, r * 2 - 1, r * 2 - 1, 328708);
  const n = ramp.length;
  const core = on ? ramp[n - 3] : mixHex(ramp[1], 0, 0.35), hi = on ? ramp[n - 1] : ramp[2], lo = on ? ramp[n - 5] : ramp[0];
  rect(c, x - r + 2, y - r + 2, r * 2 - 3, r * 2 - 3, core);
  rect(c, x - r + 2, y + r - 2, r * 2 - 3, 1, lo);
  rect(c, x + r - 2, y - r + 2, 1, r * 2 - 3, lo);
  rect(c, x - r + 2, y - r + 2, 2, 1, hi);
  rect(c, x - r + 2, y - r + 2, 1, 2, hi);
}
function pxFrame(el, o = {}) {
  if (mxOk()) {
    const well = o.well ?? 0;
    const f = mxFrame(el, (w, h) => {
      const s = panelSpec(w, h, { tone: mxTone(o.tone), seed: o.seed, hazard: !!o.hazard, title: well >= 14 ? o.serial : void 0, lamps: well >= 14 ? (o.lamps ?? []).map((l) => l === "r" ? "red" : l === "g" ? "green" : "amber") : [], vents: !!o.vents && well >= 14, glands: o.gland ? 2 : 0, guards: well >= 12, ...well > 0 ? { win: { l: well, t: well, r: well, b: well, cut: Math.max(3, (o.chamfer ?? 8) - 3), lip: 4 } } : {} });
      if (s.win) s.win.back = true;
      (o.lamps ?? []).forEach((l, i) => {
        if (s.lamps?.[i]) s.lamps[i].on = !!l;
      });
      if (o.welds && h > 60) s.welds = [[3, h * 0.35, 3, h * 0.65], [w - 3, h * 0.35, w - 3, h * 0.65]];
      return s;
    }, { pad: 10 });
    return { repaint: () => f.repaint(), dispose: () => f.dispose() };
  }
  el.classList.add("pxf");
  const cv = document.createElement("canvas");
  cv.className = "pxf-cv";
  el.prepend(cv);
  let lastW = 0, lastH = 0, lastS = 0;
  // PHAGOO: o.scale = CSS px per art pixel (chunkier plates that match the HUD's art pixel); o.extra(c, x, y, w, h) draws
  // the housing's own fittings (vents, lamps, hazard lip) over the plate in the same art pixels
  const repaint = () => {
    const W = Math.round(el.clientWidth), H = Math.round(el.clientHeight);
    if (W < 8 || H < 8) return;
    const s = Math.max(1, typeof o.scale === "function" ? o.scale() : o.scale ?? 1);
    if (W === lastW && H === lastH && s === lastS && cv.width) return;
    lastW = W;
    lastH = H;
    lastS = s;
    const w = Math.ceil(W / s), h = Math.ceil(H / s);
    const k = s === 1 ? dprK() : 1;
    cv.width = (w + 2) * k;
    cv.height = (h + 2) * k;
    cv.style.width = (w + 2) * s + "px";
    cv.style.height = (h + 2) * s + "px";
    cv.style.left = cv.style.top = -s + "px";
    const c = cv.getContext("2d");
    c.imageSmoothingEnabled = false;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w + 2, h + 2);
    pxPlate(c, 1, 1, w - 2, h - 2, o);
    o.extra?.(c, 1, 1, w - 2, h - 2);
  };
  let ro = null;
  try {
    ro = new ResizeObserver(() => repaint());
    ro.observe(el);
  } catch {
  }
  requestAnimationFrame(repaint);
  return { repaint: () => {
    lastW = 0;
    repaint();
  }, dispose: () => {
    ro?.disconnect();
    cv.remove();
    el.classList.remove("pxf");
  } };
}
function pxButton(label, fn, o = {}) {
  const W = o.w ?? 236, H = o.h ?? 34;
  if (mxOk()) {
    const tone = o.lamp === "green" ? "yellow" : o.tone === "red" || o.lamp === "red" ? "red" : mxTone(o.tone);
    return mxButton(label, fn, { w: W, h: H, tone, lamp: o.lamp ?? "amber", cls: "pxb" + (o.cls ? " " + o.cls : ""), sub: o.sub, sound: o.sound ?? "plate", iconKind: o.icon, iconSize: Math.max(24, Math.min(34, H)) });
  }
  const b = document.createElement("button");
  b.type = "button";
  b.className = "pxb" + (o.cls ? " " + o.cls : "");
  b.style.width = W + "px";
  b.style.height = H + "px";
  const { cv, c } = crispCanvas(W, H);
  cv.className = "pxb-cv";
  const t = document.createElement("span");
  t.className = "pxb-t";
  t.textContent = label;
  b.append(cv, t);
  if (o.sub) {
    const s = document.createElement("small");
    s.className = "pxb-s";
    s.textContent = o.sub;
    b.append(s);
  }
  let on = false, down = false;
  const ramp = o.lamp === "green" ? GRN : o.lamp === "red" ? RED : AMB;
  const draw = () => {
    const hot = on || down || b.matches(":hover") || b.matches(":focus-visible") || document.activeElement === b;
    c.clearRect(0, 0, W, H);
    const dy = down ? 1 : 0;
    c.save();
    c.translate(0, dy);
    pxPlate(c, 1, 1, W - 4, H - 4, { tone: o.tone ?? "steel", chamfer: 6, well: 0, screws: false, seed: label.length * 13, sunk: down });
    const lx = 26, ly = 5, lw = W - 4 - lx - 10, lh = H - 4 - 10;
    rect(c, lx - 1, ly - 1, lw + 2, lh + 2, 328708);
    rect(c, lx, ly, lw, lh, hot ? 1840138 : 855051);
    rect(c, lx, ly, lw, 1, 0, 0.6);
    rect(c, lx, ly + lh, lw, 1, GUN[7], 0.6);
    if (hot) {
      for (let i = 0; i < lw; i += 2) rect(c, lx + i, ly + lh - 1, 1, 1, ramp[4], 0.55);
    }
    pxLamp(c, 13, Math.floor((H - 4) / 2) + 1, hot, ramp, 4);
    rivet(c, W - 9, 6, 1);
    rivet(c, W - 9, H - 9, 1);
    c.restore();
    b.classList.toggle("hot", hot);
    b.classList.toggle("down", down);
  };
  b.addEventListener("pointerdown", () => {
    down = true;
    draw();
    sfx(o.sound ?? "plate", 0.55);
  });
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) b.addEventListener(ev, () => {
    if (down) {
      down = false;
      draw();
    }
  });
  b.setOn = (v) => {
    on = v;
    b.classList.toggle("on", v);
    draw();
  };
  for (const ev of ["pointerenter", "pointerleave", "focus", "blur"]) b.addEventListener(ev, () => requestAnimationFrame(draw));
  b.addEventListener("click", () => fn());
  draw();
  return b;
}
function tactile(el, sound = "key") {
  el.classList.add("px-tactile");
  el.dataset.pxSound = sound;
  installTactile();
}
const TACTILE = ".px-key, .px-tactile, [data-px-tactile], .hm-opt, .rs-key, .dz-key, .ptm-make, .ct-scr .t-tab, .ct-scr .t-seg-b, .ct-scr .t-toggle, .hb-slot, .mg-cal, .ft-item";
let tactileOn = false;
function installTactile() {
  if (tactileOn) return;
  tactileOn = true;
  let held = null;
  const up = () => {
    held?.classList.remove("px-down");
    held = null;
  };
  document.addEventListener("pointerdown", (e) => {
    const t = e.target?.closest?.(TACTILE);
    if (!t || t.disabled) return;
    held = t;
    t.classList.add("px-down");
    sfx(t.dataset.pxSound || t.dataset.pxTactile || "key", 0.5);
  }, true);
  document.addEventListener("pointerup", up, true);
  document.addEventListener("pointercancel", up, true);
}
installTactile();
function pxToggle(label, on0, onChange, o = {}) {
  if (mxOk()) return mxToggle(label, on0, onChange, o);
  const b = document.createElement("button");
  b.type = "button";
  b.className = "px-toggle";
  const W = 30, H = 40;
  const { cv, c } = crispCanvas(W, H);
  const lab = document.createElement("span");
  lab.className = "px-toggle-l";
  lab.innerHTML = label + (o.sub ? `<small>${o.sub}</small>` : "");
  b.append(cv, lab);
  let on = on0, anim = on0 ? 1 : 0;
  const draw = () => {
    c.clearRect(0, 0, W, H);
    pxPlate(c, 1, 1, W - 4, H - 4, { tone: "steel", chamfer: 4, screws: false, seed: 9, wear: 0.4 });
    rivet(c, Math.floor(W / 2) - 1, 5, 1, true);
    rivet(c, Math.floor(W / 2) - 1, H - 9, 1, true);
    const cx = Math.floor((W - 3) / 2), cy = Math.floor((H - 3) / 2);
    rect(c, cx - 4, cy - 4, 9, 9, GUN[1]);
    rect(c, cx - 3, cy - 3, 7, 7, GUN[6]);
    rect(c, cx - 3, cy - 3, 7, 1, GUN[9]);
    const k = anim * 2 - 1, len = 9;
    for (let i = 1; i <= len; i++) {
      const yy = cy - Math.round(k * i), ww = i > len - 3 ? 4 : 2;
      rect(c, cx - Math.floor(ww / 2), yy, ww, 1, i > len - 3 ? GUN[9] : GUN[8]);
      rect(c, cx - Math.floor(ww / 2) + ww, yy, 1, 1, GUN[3]);
    }
    pxLamp(c, W - 9, 6, on, GRN, 2);
    b.classList.toggle("on", on);
  };
  let raf = 0;
  const flip = () => {
    cancelAnimationFrame(raf);
    const t0 = performance.now(), from = anim, to = on ? 1 : 0;
    const step = (now) => {
      const u = Math.min(1, (now - t0) / 90);
      anim = from + (to - from) * u;
      draw();
      if (u < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };
  b.set = (v) => {
    if (v === on) return;
    on = v;
    flip();
  };
  Object.defineProperty(b, "on", { get: () => on });
  b.addEventListener("click", () => {
    on = !on;
    sfx("rocker", 0.7);
    flip();
    onChange(on);
  });
  draw();
  return b;
}
const CLEARANCE = "CLEARANCE: OPERATOR / LEVEL 2";
const hx = (n) => "#" + n.toString(16).padStart(6, "0");
let opSeed = 0;
try {
  opSeed = Number(sessionStorage.getItem("lp.node") || 0) || Math.floor(Math.random() * 900 + 100);
  sessionStorage.setItem("lp.node", String(opSeed));
} catch {
  opSeed = 417;
}
function nodeId(seed = 0) {
  return `MI-${String(seed * 7 % 37 + 1).padStart(2, "0")}-${String((opSeed + seed * 131) % 1e3).padStart(3, "0")}`;
}
function caseNo(seed = 0) {
  return `MI/C-${String((opSeed * 13 + seed * 977) % 1e4).padStart(4, "0")}-${15 + seed % 3}`;
}
const stamp4 = () => {
  const d = /* @__PURE__ */ new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
function pxText5(c, x, y, s, col, k = 1, emboss) {
  let cx = Math.round(x);
  for (const ch of s) {
    if (ch === " ") {
      cx += 4 * k;
      continue;
    }
    const g = glyph5x7(ch);
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) if (g[j * 5 + i]) {
      if (emboss !== void 0) rect(c, cx + i * k, Math.round(y) + j * k + k, k, k, emboss);
      rect(c, cx + i * k, Math.round(y) + j * k, k, k, col);
    }
    cx += 6 * k;
  }
  return cx - Math.round(x) - k;
}
function pxSerial(c, x, y, text, o = {}) {
  const k = o.k ?? 1, w = text.length * 6 * k + 12 + 2 * k, h = 7 * k + 8;
  const R = o.tone === "steel" ? GUN : [1182724, 2365448, 3679756, 5125650, 6703128, 8413214, 10254892, 12097088, 13939806, 15388810, 16444608];
  bevel(c, x, y, w, h, R.slice(4, 11), { chamfer: 2 });
  rivet(c, x + 3, y + Math.floor(h / 2), 1);
  rivet(c, x + w - 4, y + Math.floor(h / 2), 1);
  pxText5(c, x + 7, y + 4, text, R[2], k, R[9]);
  return { w, h };
}
function pxHazard(c, x, y, w, h, seed = 3) {
  hazard(c, x, y, w, h, 15250730, 1512719, Math.max(6, h + 2));
  for (let i = 0; i < Math.floor(w / 9); i++) {
    const px = x + Math.floor(hsh(i, 1, seed) * w), py = y + Math.floor(hsh(i, 2, seed) * h);
    rect(c, px, py, 1 + Math.floor(hsh(i, 3, seed) * 3), 1, 7236192, 0.7);
  }
  rect(c, x, y + h - 1, w, 1, 0, 0.35);
}
function pxVent(c, x, y, w, h) {
  rect(c, x - 1, y - 1, w + 2, h + 2, 328708);
  for (let j = 0; j < h; j += 3) {
    rect(c, x, y + j, w, 2, 658189);
    rect(c, x, y + j + 2, w, 1, GUN[6]);
  }
}
function pxWeld(c, x, y, len, horiz = true) {
  for (let i = 0; i < len; i += 2) {
    const px = horiz ? x + i : x, py = horiz ? y : y + i;
    rect(c, px, py, horiz ? 2 : 3, horiz ? 3 : 2, GUN[4]);
    rect(c, px, py, 1, 1, GUN[8]);
    rect(c, px + (horiz ? 1 : 2), py + (horiz ? 2 : 1), 1, 1, GUN[2]);
  }
}
function pxGland(c, x, y, dir = 0, len = 10) {
  if (dir === 0) rect(c, x - 1, y + 3, 3, len, 1315344);
  else rect(c, dir > 0 ? x + 3 : x - len - 2, y - 1, len, 3, 1315344);
  rect(c, x - 3, y - 2, 7, 5, GUN[1]);
  rect(c, x - 2, y - 3, 5, 7, GUN[1]);
  rect(c, x - 2, y - 2, 5, 5, GUN[6]);
  rect(c, x - 2, y - 2, 5, 1, GUN[9]);
  rect(c, x - 1, y - 1, 3, 3, GUN[3]);
}
function pxLamps(c, x, y, states, gap = 9) {
  states.forEach((s, i) => pxLamp(c, x + i * gap, y, !!s, s === "r" ? RED : s === "g" ? GRN : AMB, 3));
}
function pxKeySwitch(c, x, y, on) {
  rect(c, x - 5, y - 5, 11, 11, GUN[1]);
  rect(c, x - 4, y - 4, 9, 9, GUN[7]);
  rect(c, x - 3, y - 3, 7, 7, GUN[4]);
  rect(c, x - 4, y - 4, 9, 1, GUN[10]);
  if (on) {
    rect(c, x - 3, y - 1, 7, 2, GUN[9]);
    rect(c, x + 3, y - 2, 3, 4, 12097088);
  } else {
    rect(c, x - 1, y - 3, 2, 7, GUN[9]);
    rect(c, x - 2, y - 6, 4, 3, 12097088);
  }
  pxText5(c, x - 12, y + 7, "OFF", GUN[7]);
  pxText5(c, x + 4, y + 7, "ON", on ? 9895856 : GUN[7]);
}
function pxGauge(c, x, y, s, v, o = {}) {
  bevel(c, x, y, s, s, GUN.slice(2, 9), { chamfer: 3 });
  const fx = x + 3, fy = y + 3, fs = s - 6;
  rect(c, fx, fy, fs, fs, 15129792);
  rect(c, fx, fy, fs, 1, 9076840);
  rect(c, fx, fy, 1, fs, 9076840);
  const cx = fx + fs / 2, cy = fy + fs * 0.72, r = fs * 0.55, red = o.red ?? 0.8;
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, a2 = Math.PI * (1.15 + t * 0.7), big = i % 5 === 0, col = t >= red ? 13119518 : 2761752;
    const r0 = r - (big ? 4 : 2);
    for (let q = r0; q <= r; q += 0.5) rect(c, Math.round(cx + Math.cos(a2) * q), Math.round(cy + Math.sin(a2) * q), 1, 1, col);
  }
  const a = Math.PI * (1.15 + Math.max(0, Math.min(1, v)) * 0.7);
  for (let q = 0; q <= r - 2; q += 0.5) rect(c, Math.round(cx + Math.cos(a) * q), Math.round(cy + Math.sin(a) * q), 1, 1, 9312784);
  rect(c, Math.round(cx) - 1, Math.round(cy) - 1, 3, 3, 1842979);
  if (o.label) pxText5(c, fx + Math.round((fs - o.label.length * 6) / 2) + 1, fy + fs - 9, o.label, 2761752);
  rect(c, fx + 2, fy + 1, Math.floor(fs / 3), 1, 16777215, 0.35);
}
function pxPlacard(c, x, y, w, h, kind, text = "") {
  const bg = kind === "warn" ? 15250730 : kind === "danger" ? 12068892 : 15129792, ink = kind === "danger" ? 16773344 : 1512719;
  bevel(c, x, y, w, h, kind === "danger" ? [2754052, 5901320, 9312784, 12068892, 14174772, 15759962, 16761e3] : kind === "warn" ? [3811844, 8018440, 12092956, 15250730, 15910986, 16769162, 16774344] : [2761752, 6971464, 12102800, 15129792, 15788240, 16446692, 16777215], { chamfer: 2 });
  rect(c, x + 2, y + 2, w - 4, 1, ink, 0.8);
  rect(c, x + 2, y + h - 3, w - 4, 1, ink, 0.8);
  const tx = x + 5, ty = y + Math.floor((h - 9) / 2);
  for (let j = 0; j < 9; j++) rect(c, tx + 4 - Math.floor(j / 2), ty + j, Math.floor(j / 2) * 2 + 1, 1, ink);
  rect(c, tx + 4, ty + 3, 1, 3, bg);
  rect(c, tx + 4, ty + 7, 1, 1, bg);
  if (text) pxText5(c, x + 17, y + Math.floor((h - 7) / 2), text, ink);
  for (let i = 0; i < Math.floor(w / 14); i++) rect(c, x + 2 + Math.floor(hsh(i, 9, w) * (w - 4)), y + 2 + Math.floor(hsh(i, 8, h) * (h - 4)), 2, 1, 0, 0.18);
}
function pxBarcode(c, x, y, w, h, seed = 1) {
  let cx = x;
  rect(c, x - 2, y - 2, w + 4, h + 4, 15129792);
  while (cx < x + w - 2) {
    const bw = 1 + Math.floor(hsh(cx, 1, seed) * 3);
    rect(c, cx, y, bw, h, 1512719);
    cx += bw + 1 + Math.floor(hsh(cx, 2, seed) * 2);
  }
}
function pxCrest(c, x, y, s) {
  drawEmblem(c, x, y, Math.max(12, Math.round(s)), 1);
}
function pxRedact(c, x, y, w, h) {
  rect(c, x, y, w, h, 657672);
  for (let i = 0; i < w; i += 3) rect(c, x + i, y + i % 2, 2, 1, 1841687, 0.6);
}
const canvasEl = (w, h, draw, cls) => {
  const { cv, c } = crispCanvas(w, h);
  cv.className = cls;
  draw(c);
  return cv;
};
function pxStamp(text, o = {}) {
  const s = document.createElement("span");
  s.className = "px-stamp" + (o.tone && o.tone !== "red" ? " " + o.tone : "");
  s.style.setProperty("--tilt", (o.tilt ?? -7) + "deg");
  s.textContent = text;
  return s;
}
function pxRedactEl(n = 8) {
  const s = document.createElement("span");
  s.className = "px-redact";
  s.style.width = n * 0.62 + "em";
  s.setAttribute("aria-label", "redacted");
  return s;
}
function pxBanner(right = CLEARANCE, cls = "CLASSIFIED") {
  const d = document.createElement("div");
  d.className = "px-banner";
  d.append(pxCrestEl(14));
  const l = document.createElement("span");
  l.textContent = `MERIDIAN INSTITUTE OF LIMINALITY \xB7 ${cls}`;
  const r = document.createElement("span");
  r.textContent = right;
  d.append(l, r);
  return d;
}
function pxSerialEl(text, o = {}) {
  const w = text.length * 6 + 14, h = 15;
  return canvasEl(w, h, (c) => pxSerial(c, 0, 0, text, o), "px-serial");
}
function pxCrestEl(s = 16) {
  return canvasEl(s, s, (c) => pxCrest(c, 0, 0, s), "px-crest");
}
function pxPlacardEl(text, kind = "warn") {
  const w = text.length * 6 + 24, h = 15;
  return canvasEl(w, h, (c) => pxPlacard(c, 0, 0, w, h, kind, text), "px-placard");
}
function pxGaugeEl(s = 40, v = 0.3, label = "") {
  const mg = mxOk() ? mxGauge(s, v, label) : null;
  if (mg) {
    mg.classList.add("px-gauge");
    return mg;
  }
  const { cv, c } = crispCanvas(s, s);
  cv.className = "px-gauge";
  const g = cv;
  g.set = (q) => {
    c.clearRect(0, 0, s, s);
    pxGauge(c, 0, 0, s, q, { label });
  };
  g.set(v);
  return g;
}
function pxAccessLog(node = nodeId(1), who = "OPERATOR " + String(opSeed).padStart(4, "0")) {
  const d = document.createElement("div");
  d.className = "px-log";
  const t = document.createElement("span");
  t.textContent = `ACCESS LOGGED \xB7 NODE ${node} \xB7 ${stamp4()} \xB7 ${who}`;
  d.append(canvasEl(56, 9, (c) => pxBarcode(c, 2, 2, 52, 5, opSeed), "px-barcode"), t);
  return d;
}
export {
  CLEARANCE,
  caseNo,
  installTactile,
  nodeId,
  pxAccessLog,
  pxBanner,
  pxBarcode,
  pxButton,
  pxCrest,
  pxCrestEl,
  pxFrame,
  pxGauge,
  pxGaugeEl,
  pxGland,
  pxHazard,
  pxKeySwitch,
  pxLamp,
  pxLamps,
  pxPlacard,
  pxPlacardEl,
  pxPlate,
  pxRedact,
  pxRedactEl,
  pxSerial,
  pxSerialEl,
  pxStamp,
  pxText5,
  pxToggle,
  pxVent,
  pxWeld,
  tactile
};
