// Naive Surface Nets over a sampled density grid (positive = solid). Produces smooth organic meshes.
import * as THREE from 'three';

export function sampleGrid(f, x0, y0, z0, nx, ny, nz, step) {
  const d = new Float32Array(nx * ny * nz);
  let i = 0;
  for (let k = 0; k < nz; k++) { const z = z0 + k * step; for (let j = 0; j < ny; j++) { const y = y0 + j * step; for (let ii = 0; ii < nx; ii++) d[i++] = f(x0 + ii * step, y, z); } }
  return { d, x0, y0, z0, nx, ny, nz, step };
}
export function gridAt(G, x, y, z) { // trilinear
  const fx = (x - G.x0) / G.step, fy = (y - G.y0) / G.step, fz = (z - G.z0) / G.step;
  const i = Math.max(0, Math.min(G.nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(G.ny - 2, Math.floor(fy))), k = Math.max(0, Math.min(G.nz - 2, Math.floor(fz)));
  const tx = Math.min(1, Math.max(0, fx - i)), ty = Math.min(1, Math.max(0, fy - j)), tz = Math.min(1, Math.max(0, fz - k));
  const { nx, ny, d } = G, a = (ii, jj, kk) => d[(kk * ny + jj) * nx + ii];
  const c00 = a(i, j, k) * (1 - tx) + a(i + 1, j, k) * tx, c10 = a(i, j + 1, k) * (1 - tx) + a(i + 1, j + 1, k) * tx;
  const c01 = a(i, j, k + 1) * (1 - tx) + a(i + 1, j, k + 1) * tx, c11 = a(i, j + 1, k + 1) * (1 - tx) + a(i + 1, j + 1, k + 1) * tx;
  return (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
}

// Build mesh for cells with i in [ci0, ci1) (chunking along x). colorFn(x,y,z,nx,ny,nz,ao) -> [r,g,b]
export function surfaceNets(G, ci0, ci1, colorFn) {
  const { d, nx, ny, nz, step, x0, y0, z0 } = G;
  const lo = Math.max(0, ci0 - 1), hi = Math.min(nx - 1, ci1 + 1);
  const cw = hi - lo; const vidx = new Int32Array(cw * (ny - 1) * (nz - 1)).fill(-1);
  const pos = [], tris = [];
  const V = (i, j, k) => d[(k * ny + j) * nx + i];
  const E = [[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]];
  const C = [[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = lo; i < hi; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { const v = V(i + C[c][0], j + C[c][1], k + C[c][2]); cv[c] = v; if (v > 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      const va = cv[a], vb = cv[b]; if ((va > 0) === (vb > 0)) continue;
      const t = va / (va - vb);
      sx += C[a][0] + (C[b][0] - C[a][0]) * t; sy += C[a][1] + (C[b][1] - C[a][1]) * t; sz += C[a][2] + (C[b][2] - C[a][2]) * t; n++;
    }
    vidx[((k * (ny - 1)) + j) * cw + (i - lo)] = pos.length / 3;
    pos.push(x0 + (i + sx / n) * step, y0 + (j + sy / n) * step, z0 + (k + sz / n) * step);
  }
  const VI = (i, j, k) => (i < lo || i >= hi || j < 0 || k < 0 || j >= ny - 1 || k >= nz - 1 ? -1 : vidx[((k * (ny - 1)) + j) * cw + (i - lo)]);
  const quad = (a, b, c, dd, flip) => { if (a < 0 || b < 0 || c < 0 || dd < 0) return; if (!flip) tris.push(a, c, b, a, dd, c); else tris.push(a, b, c, a, c, dd); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = Math.max(1, ci0); i < Math.min(nx - 1, ci1); i++) {
    const s0 = V(i, j, k) > 0;
    // x-edge (i,j,k)-(i+1,j,k): quads in y-z
    if (i + 1 < nx && s0 !== (V(i + 1, j, k) > 0)) quad(VI(i, j - 1, k - 1), VI(i, j, k - 1), VI(i, j, k), VI(i, j - 1, k), s0);
    if (j + 1 < ny && s0 !== (V(i, j + 1, k) > 0)) quad(VI(i - 1, j, k - 1), VI(i - 1, j, k), VI(i, j, k), VI(i, j, k - 1), s0);
    if (k + 1 < nz && s0 !== (V(i, j, k + 1) > 0)) quad(VI(i - 1, j - 1, k), VI(i, j - 1, k), VI(i, j, k), VI(i - 1, j, k), s0);
  }
  // normals from field gradient, AO, color
  const vn = pos.length / 3, nrm = new Float32Array(vn * 3), col = new Float32Array(vn * 3), e = step * 0.75;
  for (let v = 0; v < vn; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    let gx = gridAt(G, x + e, y, z) - gridAt(G, x - e, y, z), gy = gridAt(G, x, y + e, z) - gridAt(G, x, y - e, z), gz = gridAt(G, x, y, z + e) - gridAt(G, x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1; gx = -gx / l; gy = -gy / l; gz = -gz / l;
    nrm[v * 3] = gx; nrm[v * 3 + 1] = gy; nrm[v * 3 + 2] = gz;
    let occ = 0, w = 0.5; for (let s = 1; s <= 4; s++) { const dd = s * 0.45; occ += w * Math.max(0, dd + gridAt(G, x + gx * dd, y + gy * dd, z + gz * dd)) / dd; w *= 0.55; }
    const ao = Math.max(0.18, 1 - occ * 0.9);
    const c = colorFn(x, y, z, gx, gy, gz, ao); col[v * 3] = c[0]; col[v * 3 + 1] = c[1]; col[v * 3 + 2] = c[2];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(tris); g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
