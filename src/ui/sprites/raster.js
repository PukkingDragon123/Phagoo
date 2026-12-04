// Character-grid sprite → canvas frames. A sprite is authored as 20 strings of 20 chars (one char = one pixel),
// using the shared PAL (palette.js). Optional animation = sparse hand-drawn patches per frame, or a material glint.
import { PAL, UP } from './palette.js';

export const PX = 20; // native sprite size (art pixels)

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** patch helper for anim frames: [x, y, rows]; in rows '.'/' ' keep the pixel, '_' clears it, any other char paints */
function applyPatch(grid, [x0, y0, rows]) {
  rows.forEach((row, dy) => { for (let dx = 0; dx < row.length; dx++) { const ch = row[dx], y = y0 + dy, x = x0 + dx; if (ch === '.' || ch === ' ' || y < 0 || y >= PX || x < 0 || x >= PX) continue; grid[y][x] = ch === '_' ? '.' : ch; } });
}
/** diagonal glint "/" that sweeps across pixels made of `on` chars, over frames [start, start + steps) */
function applyGlint(grid, gl, f) {
  const { on, start = 0, steps = 4, w = 1 } = gl; const k = f - start; if (k < 0 || k >= steps) return;
  let lo = 99, hi = -1; for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) if (on.includes(grid[y][x])) { lo = Math.min(lo, x + y); hi = Math.max(hi, x + y); }
  if (hi < 0) return; const c = Math.round(lo + ((hi - lo) * (k + 0.5)) / steps);
  const src = grid.map((r) => r.slice());
  for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const ch = src[y][x]; if (!on.includes(ch)) continue; const d = Math.abs(x + y - c); if (d < w) grid[y][x] = UP[UP[ch]] || ch; else if (d === w) grid[y][x] = UP[ch] || ch; }
}

export function validate(name, def) {
  const errs = []; const rows = def.px;
  if (!Array.isArray(rows) || rows.length !== PX) errs.push(`${name}: ${rows?.length} rows`);
  rows?.forEach((r, i) => { if (r.length !== PX) errs.push(`${name}: row ${i} has ${r.length} chars`); for (const ch of r) if (ch !== '.' && ch !== ' ' && !(ch in PAL) && !(def.pal && ch in def.pal)) errs.push(`${name}: row ${i} unknown '${ch}'`); });
  return errs;
}

/** → array of PX×PX canvases (1 art px = 1 canvas px) */
export function rasterize(def) {
  const pal = def.pal ? { ...PAL, ...def.pal } : PAL;
  const n = def.anim?.n || (def.glint ? 8 : 1), out = [];
  for (let f = 0; f < n; f++) {
    const grid = def.px.map((r) => r.padEnd(PX, '.').slice(0, PX).split(''));
    if (def.anim?.f) for (const p of def.anim.f(f) || []) applyPatch(grid, p);
    if (def.glint) applyGlint(grid, def.glint, f);
    const c = canvas(PX, PX), g = c.getContext('2d');
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) { const ch = grid[y][x]; if (ch === '.' || ch === ' ') continue; g.fillStyle = pal[ch] || '#ff00ff'; g.fillRect(x, y, 1, 1); }
    out.push(c);
  }
  return out;
}

/** nearest-neighbour integer upscale */
export function upscale(src, k) { const c = canvas(src.width * k, src.height * k), g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(src, 0, 0, c.width, c.height); return c; }

// ---- small authoring helpers for animation timelines ----
/** frames on which a patch shows: e.g. at(16, [13], patches) → anim spec */
export const at = (n, on, patches) => ({ n, f: (f) => (on.includes(f) ? patches : []) });
/** combine several per-frame patch functions into one anim of n frames */
export const seq = (n, ...fs) => ({ n, f: (f) => fs.flatMap((fn) => fn(f) || []) });
