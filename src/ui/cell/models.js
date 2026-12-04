import * as THREE from "three";
import { fcyl, fbox, gem, fring, flat, flathe, jitter, segs } from "./facet.js";
import { Mold, M, STEEL, CHROME, BRASS, RUBBER, PLASTIC, PAPER, GLASS, CERAMIC, PAINT, CLOTH } from "./stage3d.js";
const R90 = Math.PI / 2;
const cyl = (r, h, seg = 10, open = false) => fcyl(r, h, segs(seg), r, open ? 0 : 0.18, open);
const box = (w, h, d) => fbox(w, h, d, 0.2);
const ball = (r, detail = 1) => gem(r, Math.min(1, detail), 0.06);
const ring = (r, tube, seg = 12, arc = Math.PI * 2) => fring(r, tube, Math.min(10, Math.max(5, Math.round(seg * 0.75))), 4, arc);
function pillow(w, h, depth, side, sx = 6, sy = 10) {
  const g = new THREE.PlaneGeometry(w, h, sx, sy);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2), y = p.getY(i) / (h / 2);
    p.setZ(i, side * depth * (1 - x ** 4) * (1 - y ** 4));
  }
  if (side < 0) {
    g.scale(-1, 1, 1);
  }
  return flat(g);
}
function solidMesh(st, m, o = {}) {
  const me = new THREE.Mesh(m.build(), st.solid({ map: o.map, wear: o.wear ?? 0.45 }));
  me.frustumCulled = false;
  return me;
}
function toolModel(k) {
  const m = new Mold();
  switch (k) {
    case "bandage":
    case "rebandage":
      m.add(cyl(2.8, 3.2, 10), M(0, 0, 0, R90, 0, 0), (x, y, z) => Math.abs(z) > 1.4 ? 15920864 : Math.round(y * 3) & 1 ? 15262412 : 16315624, CLOTH);
      m.add(cyl(1, 3.3, 8), M(0, 0, 0, R90, 0, 0), 9075290, PAPER);
      m.add(box(2.6, 5, 0.3), M(1.8, -3.6, 1.2, 0, 0, 0.3), 15920864, CLOTH);
      break;
    case "disinfect":
      m.add(cyl(2.2, 6, 8), M(0, -0.5, 0), 5909008, GLASS);
      m.add(cyl(1.1, 1.6, 8), M(0, 3.2, 0), 6965802, GLASS);
      m.add(cyl(1.3, 1.6, 8), M(0, 4.6, 0), 2761760, PLASTIC);
      m.add(cyl(2.25, 2.4, 8, true), M(0, -0.8, 0), 15261896, PAPER);
      break;
    case "stitch":
    case "close":
      m.add(ring(3, 0.35, 10, Math.PI * 1.2), M(0, 1, 0.6, 0, 0, -0.3), 14212836, CHROME);
      m.add(cyl(1.6, 2.4, 8), M(-1, -2.4, 0, R90, 0, 0), 2763306, CLOTH);
      m.add(cyl(0.7, 2.6, 6), M(-1, -2.4, 0, R90, 0, 0), 13154448, PAPER);
      m.add(box(0.3, 4, 0.3), M(1.3, -0.6, 0.5, 0, 0, 0.5), 1710618, CLOTH);
      break;
    case "splint":
      m.add(box(2.6, 9, 0.8), M(0, 0, 0), (x, y) => Math.round(y * 1.5) % 3 === 0 ? 12093002 : 13145690, PAINT);
      m.add(box(3, 1, 1.1), M(0, 2.4, 0), 15788760, CLOTH);
      m.add(box(3, 1, 1.1), M(0, -2.4, 0), 15788760, CLOTH);
      break;
    case "pull":
      m.add(box(0.7, 8, 0.5), M(-0.9, 0, 0, 0, 0, 0.14), 13159634, STEEL);
      m.add(box(0.7, 8, 0.5), M(0.9, 0, 0, 0, 0, -0.14), 13159634, STEEL);
      m.add(box(2, 1.2, 0.7), M(0, 3.6, 0), 10133672, STEEL);
      break;
    case "tq":
    case "untq":
      m.add(ring(2.6, 0.7, 10), M(0, -1, 0, 0, 0, 0, 1, 1.4, 1), 6957594, RUBBER);
      m.add(box(3, 1.6, 0.8), M(0, 3, 0.3), 12106946, CHROME);
      m.add(box(1.6, 0.6, 0.9), M(0, 3, 0.4), 2763306, STEEL);
      break;
    case "unbandage":
      m.add(ring(1.3, 0.4, 8), M(-1.4, -3, 0), 2763306, PLASTIC);
      m.add(ring(1.3, 0.4, 8), M(1.4, -3, 0), 2763306, PLASTIC);
      m.add(box(0.8, 6, 0.4), M(-0.5, 1.2, 0, 0, 0, -0.15), 14212836, CHROME);
      m.add(box(0.8, 6, 0.4), M(0.5, 1.2, 0.2, 0, 0, 0.15), 13159634, CHROME);
      break;
    case "caut":
      m.add(box(1.4, 3.6, 1), M(0, -2.6, 0), 3810328, PAINT);
      m.add(box(1.2, 5, 0.3), M(0, 1.6, 0), (x, y) => y > 0.5 ? 16742944 : 13159634, STEEL, 1);
      break;
  }
  return m;
}
export {
  BRASS,
  CERAMIC,
  CHROME,
  CLOTH,
  GLASS,
  M,
  Mold,
  PAINT,
  PAPER,
  PLASTIC,
  R90,
  RUBBER,
  STEEL,
  ball,
  box,
  cyl,
  fbox,
  fcyl,
  flat,
  flathe,
  fring,
  gem,
  jitter,
  pillow,
  ring,
  solidMesh,
  toolModel
};
