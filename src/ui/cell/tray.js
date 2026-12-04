import { Pix, mix, shade, bayer } from "./pix.js";
import { moodleArt } from "../moodles";
const SLOT = 20, PLATE = 18, PAD = 4;
const INK = 658192;
const ORDER = ["attack", "bleeding", "pain", "panic", "fever", "sick", "hunger", "thirst", "fatigue", "cold", "hot", "wet", "stress", "unhappy", "lonely", "boredom", "drunk", "heavy", "corruption", "stuffed"];
const SKIP = /* @__PURE__ */ new Set(["injured", "endurance", "lucidity", "hunger", "thirst", "stuffed"]);
const TINT = [9079418, 13152320, 14715434, 14699046, 13638684];
const GOOD = 4892734;
const plates = /* @__PURE__ */ new Map();
function plate(key, level, good) {
  const ck = key + level + (good ? "g" : "");
  const hit = plates.get(ck);
  if (hit) return hit;
  const N = PLATE, a = new Uint8Array(N * N), c = new Uint32Array(N * N);
  const tint = good ? GOOD : TINT[Math.max(0, Math.min(4, level))];
  const put = (x, y, col) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    a[y * N + x] = 1;
    c[y * N + x] = col;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const cx = Math.min(x, N - 1 - x), cy = Math.min(y, N - 1 - y);
    if (cx + cy < 2) continue;
    const edge = Math.min(cx, cy) + (cx + cy === 2 ? 0 : 0);
    let col;
    if (edge === 0 || cx + cy === 2) col = y < N / 2 && x < N - 2 || x < N / 2 && y < N - 2 ? mix(tint, 16777215, 0.38) : shade(tint, 0.5);
    else if (edge === 1) col = y <= 1 || x <= 1 ? tint : shade(tint, 0.68);
    else {
      col = mix(tint, 0, 0.58 + 0.14 * y / N);
      if (bayer(x, y) < 0.18 && y > N / 2) col = shade(col, 0.82);
    }
    put(x, y, col);
  }
  const art = moodleArt(key);
  for (let j = 0; j < 12; j++) for (let i = 0; i < 12; i++) {
    const ch = art.rows[j]?.[i];
    if (!ch || ch === ".") continue;
    if (i + 4 < N - 2 && j + 4 < N - 2) {
      const k = (j + 4) * N + i + 4;
      if (a[k] && art.rows[j + 1]?.[i + 1] === ".") c[k] = shade(c[k], 0.6);
    }
    put(i + 3, j + 3, ch === "k" ? INK : art.pal[ch] ?? 16777215);
  }
  if (!good) for (let i = 0; i < 4; i++) {
    const x = 4 + i * 3, on = i < level;
    put(x, N - 2, on ? mix(tint, 16777215, 0.6) : shade(tint, 0.42));
    put(x + 1, N - 2, on ? mix(tint, 16777215, 0.35) : shade(tint, 0.42));
  }
  const out = { a, c };
  plates.set(ck, out);
  return out;
}
class MoodleTray {
  pix;
  items = [];
  cols = 6;
  rows = 1;
  W = 0;
  H = 0;
  time = 0;
  /** one-shot events for sounds ('in', 'up', 'down', 'out') */
  events = [];
  constructor(cols = 6) {
    this.cols = cols;
    this.pix = this.makePix();
  }
  makePix() {
    this.W = this.cols * SLOT + PAD * 2;
    this.H = 3 * SLOT + PAD * 2;
    return new Pix(this.W, this.H);
  }
  setCols(n) {
    if (n === this.cols) return;
    this.cols = n;
    this.pix = this.makePix();
    this.place();
  }
  /** bring the tray in line with the body's moodles (first = no pop, for a fresh body) */
  sync(list, first = false) {
    const want = /* @__PURE__ */ new Map();
    for (const m of list) if (!SKIP.has(m.key) && m.level > 0) want.set(m.key, m);
    for (const it of this.items) {
      const m = want.get(it.key);
      if (!m) {
        if (!it.out) {
          it.out = true;
          this.events.push("out");
        }
        continue;
      }
      if (it.out) {
        it.out = false;
        it.s = Math.max(it.s, 0.3);
      }
      if (m.level !== it.level) {
        const worse = it.good ? m.level < it.level : m.level > it.level;
        it.arrow = worse ? 1 : -1;
        it.arrowT = 2.6;
        it.wig = 1;
        it.flash = 1;
        it.level = m.level;
        it.name = m.name;
        it.desc = m.desc;
        this.events.push(worse ? "up" : "down");
      }
    }
    for (const [k, m] of want) if (!this.items.some((it) => it.key === k)) {
      this.items.push({ key: k, name: m.name, desc: m.desc, level: m.level, good: !!m.good, x: 0, y: 0, tx: 0, ty: 0, drop: first ? 0 : -9, dropV: 0, s: first ? 1 : 0.05, sv: first ? 0 : 9, out: false, wig: first ? 0 : 0.6, flash: first ? 0 : 1, arrow: 0, arrowT: 0 });
      if (!first) this.events.push("in");
    }
    this.items.sort((a, b) => ORDER.indexOf(a.key) + 99 * +(ORDER.indexOf(a.key) < 0) - (ORDER.indexOf(b.key) + 99 * +(ORDER.indexOf(b.key) < 0)));
    this.place(first);
  }
  place(snap = false) {
    let i = 0;
    for (const it of this.items) {
      if (it.out) continue;
      it.tx = i % this.cols * SLOT;
      it.ty = Math.floor(i / this.cols) * SLOT;
      if (snap || it.s < 0.1 && it.x === 0 && it.y === 0) {
        it.x = it.tx;
        it.y = it.ty;
      }
      i++;
    }
    this.rows = Math.max(1, Math.min(3, Math.ceil(i / this.cols)));
  }
  get count() {
    let n = 0;
    for (const it of this.items) if (!it.out) n++;
    return n;
  }
  update(dt) {
    dt = Math.min(dt, 1 / 20);
    this.time += dt;
    for (const it of this.items) {
      const target = it.out ? 0 : 1;
      it.sv += ((target - it.s) * (it.out ? 160 : 240) - it.sv * (it.out ? 18 : 11)) * dt;
      it.s = Math.max(0, it.s + it.sv * dt);
      it.dropV += (-it.drop * 260 - it.dropV * 13) * dt;
      it.drop += it.dropV * dt;
      it.x += (it.tx - it.x) * Math.min(1, dt * 12);
      it.y += (it.ty - it.y) * Math.min(1, dt * 12);
      it.wig = Math.max(0, it.wig - dt * 1.6);
      it.flash = Math.max(0, it.flash - dt * 3);
      it.arrowT = Math.max(0, it.arrowT - dt);
    }
    const before = this.items.length;
    this.items = this.items.filter((it) => !(it.out && it.s < 0.04));
    if (this.items.length !== before) this.place();
  }
  draw(hover) {
    const P = this.pix;
    P.clear();
    for (const it of this.items) {
      const pl = plate(it.key, it.level, it.good);
      const wig = it.wig > 0 ? Math.round(Math.sin(this.time * 38) * 1.4 * it.wig) : 0;
      const s = Math.max(0.01, it.s * (hover === it.key ? 1.08 : 1));
      const cx = PAD + it.x + PLATE / 2 + wig, cy = PAD + it.y + PLATE / 2 + Math.round(it.drop) - (hover === it.key ? 1 : 0);
      const half = PLATE / 2 * s;
      const pulse = !it.good && it.level >= 4 ? (Math.sin(this.time * 7) * 0.5 + 0.5) * 0.28 : 0;
      for (let y = Math.floor(cy - half); y < Math.ceil(cy + half); y++) for (let x = Math.floor(cx - half); x < Math.ceil(cx + half); x++) {
        const sx = Math.floor((x + 0.5 - cx) / s + PLATE / 2), sy = Math.floor((y + 0.5 - cy) / s + PLATE / 2);
        if (sx < 0 || sy < 0 || sx >= PLATE || sy >= PLATE) continue;
        const k = sy * PLATE + sx;
        if (!pl.a[k]) continue;
        let c = pl.c[k];
        if (pulse > 0 && c !== INK) c = mix(c, 16738896, pulse);
        if (it.flash > 0) c = mix(c, 16777215, it.flash * 0.75);
        if (it.out && bayer(x, y) > it.s * 1.4) continue;
        P.set(x, y, c);
      }
    }
    P.outline(INK, 0.35);
    for (const it of this.items) {
      if (it.arrowT <= 0 || it.out || it.arrowT < 0.8 && Math.floor(this.time * 8) % 2) continue;
      const x = PAD + Math.round(it.x) + PLATE - 3, y = PAD + Math.round(it.y) - 1;
      const col = it.arrow > 0 ? 16734778 : 9109370;
      const rows = it.arrow > 0 ? [[0], [-1, 0, 1], [-2, -1, 0, 1, 2], [0], [0]] : [[0], [0], [-2, -1, 0, 1, 2], [-1, 0, 1], [0]];
      rows.forEach((r, j) => r.forEach((i) => {
        P.set(x + i, y + j, col);
      }));
      rows.forEach((r, j) => r.forEach((i) => {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + i + dx, yy = y + j + dy;
          if (!rows[yy - y]?.includes(xx - x)) P.set(xx, yy, INK);
        }
      }));
    }
  }
  /** the moodle under a tray pixel */
  pick(x, y) {
    for (const it of this.items) {
      if (it.out) continue;
      const x0 = PAD + it.tx, y0 = PAD + it.ty;
      if (x >= x0 - 1 && x < x0 + SLOT - 1 && y >= y0 - 1 && y < y0 + SLOT - 1) return it;
    }
    return null;
  }
  /** a moodle's plate centre in tray pixels */
  centre(key) {
    const it = this.items.find((i) => i.key === key && !i.out);
    return it ? { x: PAD + it.tx + PLATE / 2, y: PAD + it.ty + PLATE / 2 } : null;
  }
  static tint(level, good) {
    return good ? GOOD : TINT[Math.max(0, Math.min(4, level))];
  }
}
export {
  MoodleTray,
  PAD,
  PLATE,
  SLOT
};
