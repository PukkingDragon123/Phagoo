function hashStr(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function hash3(x, y, z = 0) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263 + (z | 0) * 2147483647;
  h = (h ^ h >>> 13) * 1274126177;
  h = h ^ h >>> 16;
  return h >>> 0;
}
function hashf(x, y, z = 0) {
  return hash3(x, y, z) / 4294967296;
}
class Rng {
  a;
  b;
  c;
  d;
  constructor(seed = 1) {
    const s = typeof seed === "string" ? hashStr(seed) : seed >>> 0;
    this.a = s ^ 3735928559;
    this.b = s * 31 + 2654435769;
    this.c = s ^ 2246822507;
    this.d = s + 3266489909;
    for (let i = 0; i < 12; i++) this.next();
  }
  /** sfc32 */
  next() {
    let { a, b, c, d } = this;
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = a + b | 0;
    a = b ^ b >>> 9;
    b = c + (c << 3) | 0;
    c = c << 21 | c >>> 11;
    d = d + 1 | 0;
    t = t + d | 0;
    c = c + t | 0;
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    return (t >>> 0) / 4294967296;
  }
  float(min = 0, max = 1) {
    return min + (max - min) * this.next();
  }
  int(min, max) {
    return Math.floor(min + (max - min + 1) * this.next());
  }
  chance(p) {
    return this.next() < p;
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  weighted(items) {
    let total = 0;
    for (const [, w] of items) total += w;
    let r = this.next() * total;
    for (const [v, w] of items) {
      r -= w;
      if (r <= 0) return v;
    }
    return items[items.length - 1][0];
  }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }
  gauss(mean = 0, sd = 1) {
    const u = 1 - this.next(), v = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  fork(salt) {
    return new Rng(hash3(Math.floor(this.next() * 1e9), typeof salt === "string" ? hashStr(salt) : salt));
  }
}
function fade(t) {
  return t * t * (3 - 2 * t);
}
function valueNoise2(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const a = hashf(xi, yi, seed), b = hashf(xi + 1, yi, seed);
  const c = hashf(xi, yi + 1, seed), d = hashf(xi + 1, yi + 1, seed);
  const u = fade(xf), v = fade(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function tileNoise2(x, y, px, py, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const m = (v2, p) => (v2 % p + p) % p;
  const x0 = m(xi, px), x1 = m(xi + 1, px), y0 = m(yi, py), y1 = m(yi + 1, py);
  const a = hashf(x0, y0, seed), b = hashf(x1, y0, seed);
  const c = hashf(x0, y1, seed), d = hashf(x1, y1, seed);
  const u = fade(xf), v = fade(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y, octaves = 4, seed = 0) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * valueNoise2(x * f, y * f, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}
function tileFbm(x, y, w, h, cells, octaves = 4, seed = 0) {
  let amp = 0.5, sum = 0, norm = 0, c = cells;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise2(x / w * c, y / h * c, c, c, seed + i * 131);
    norm += amp;
    amp *= 0.5;
    c *= 2;
  }
  return sum / norm;
}
const RUNTIME_BASE = 2 ** 40;
const SLOTS = 64;
let slot = 0;
let counter = 0;
const genStack = [];
function uid() {
  const g = genStack[genStack.length - 1];
  if (g) return g.next++;
  return RUNTIME_BASE + counter++ * SLOTS + slot;
}
function setUidSlot(s) {
  slot = (s % SLOTS + SLOTS) % SLOTS;
}
function setUidBase(n) {
  const u = n - 1;
  if (u < RUNTIME_BASE) return;
  const k = u - RUNTIME_BASE;
  if (k % SLOTS !== slot) return;
  counter = Math.max(counter, Math.floor(k / SLOTS) + 1);
}
function beginGenUids(base) {
  genStack.push({ next: base });
}
function endGenUids() {
  genStack.pop();
}
const ZONE_UID_SPAN = 2 ** 24;
const SHIFT_UID_BASE = 2 ** 36;
function peekUid() {
  return counter;
}
function restoreUidCounter(n) {
  counter = Math.max(counter, n);
}
export {
  Rng,
  SHIFT_UID_BASE,
  ZONE_UID_SPAN,
  beginGenUids,
  endGenUids,
  fbm2,
  hash3,
  hashStr,
  hashf,
  peekUid,
  restoreUidCounter,
  setUidBase,
  setUidSlot,
  tileFbm,
  tileNoise2,
  uid,
  valueNoise2
};
