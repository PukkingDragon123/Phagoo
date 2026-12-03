// Signed distance field for a room (positive = inside solid), from an ASCII grid.
import { noise2 } from '../core/math.js';

function edt1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}
function edt(grid, w, h) { // grid: 0 = feature, INF otherwise → squared distance
  const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = grid[y * w + x]; edt1d(f, h, d, v, z); for (let y = 0; y < h; y++) grid[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = grid[y * w + x]; edt1d(f, w, d, v, z); for (let x = 0; x < w; x++) grid[y * w + x] = d[x]; }
  return grid;
}

export class Field {
  // solid(cx, cy) for integer cells, cy=0 bottom row
  constructor(W, H, solidFn, { res = 4, pad = 4, rough = 1 } = {}) {
    this.W = W; this.H = H; this.res = res; this.pad = pad;
    const w = (this.w = (W + pad * 2) * res), h = (this.h = (H + pad * 2) * res);
    const INF = 1e20, inS = new Float64Array(w * h), outS = new Float64Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const cx = Math.floor(x / res) - pad, cy = Math.floor(y / res) - pad;
      const s = cx < 0 || cy < 0 || cx >= W || cy >= H ? solidFn(Math.max(0, Math.min(W - 1, cx)), Math.max(0, Math.min(H - 1, cy)), true) : solidFn(cx, cy, false);
      inS[y * w + x] = s ? 0 : INF; outS[y * w + x] = s ? INF : 0;
    }
    edt(inS, w, h); edt(outS, w, h);
    let sd = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) sd[i] = (inS[i] === 0 ? Math.sqrt(outS[i]) - 0.5 : 0.5 - Math.sqrt(inS[i])) / res; // positive inside solid
    // smooth (2 box blur passes) for rounded organic corners
    for (let pass = 0; pass < 2; pass++) {
      const t = new Float32Array(w * h), r = 3;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += sd[y * w + xx]; c++; } } t[y * w + x] = s / c; }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, c = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; c++; } } sd[y * w + x] = s / c; }
    }
    // organic edge noise
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const wx = x / res - pad, wy = y / res - pad;
      sd[y * w + x] += (noise2(wx * 0.28, wy * 0.28) * 0.32 + noise2(wx * 0.9 + 5, wy * 0.9) * 0.1) * rough;
    }
    this.sd = sd;
  }
  // world coords: x in [0,W], y in [0,H]
  sample(x, y) {
    const res = this.res, fx = (x + this.pad) * res - 0.5, fy = (y + this.pad) * res - 0.5, w = this.w, h = this.h;
    let x0 = Math.floor(fx), y0 = Math.floor(fy); const tx = fx - x0, ty = fy - y0;
    if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) return 3;
    const i = y0 * w + x0, s = this.sd;
    return (s[i] * (1 - tx) + s[i + 1] * tx) * (1 - ty) + (s[i + w] * (1 - tx) + s[i + w + 1] * tx) * ty;
  }
  grad(x, y, out) {
    const e = 0.12; let gx = this.sample(x + e, y) - this.sample(x - e, y), gy = this.sample(x, y + e) - this.sample(x, y - e);
    const l = Math.hypot(gx, gy) || 1; out[0] = gx / l; out[1] = gy / l; return out;
  }
  // raycast along segment; returns t of first hit (0..1) or -1
  ray(x0, y0, x1, y1, r = 0) {
    const L = Math.hypot(x1 - x0, y1 - y0); let t = 0;
    for (let i = 0; i < 64 && t < L; i++) { const x = x0 + (x1 - x0) * (t / L), y = y0 + (y1 - y0) * (t / L); const d = -this.sample(x, y) - r; if (d < 0.02) return t / L; t += Math.max(d, 0.05); }
    return -1;
  }
}
