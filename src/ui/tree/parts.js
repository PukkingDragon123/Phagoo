// GENOME / THE CELL IS THE TREE — the component catalogue. Every gene (data.js PARTS node) is a real machine part bolted into its
// organelle: valves, coils, cartridges, pistons, gauges, vials, turbines, magazines... built from the gfx/kit.js primitives and
// merged per material. Local frame: +Z faces the viewer, z = 0 is the top of the socket collar, the part fits ~1.4 x 1.4 x 1.2.
// A part = { group, anims[] (spin / pump / needle / level / swing / pulse, run while it is powered), lampMat (its own lamps) }.
// ART maps node id -> [kind, variant]; unknown nodes fall back by demo verb, then by branch. buildMount() is the socket.
import * as THREE from 'three';
import { Kit, cbox, hull, prism, tubeX, lathe } from '../../gfx/kit.js';
import { lamp, LAMP, hazard, PAL } from './mats.js';

const PI = Math.PI, TAU = PI * 2, RX = [PI / 2, 0, 0], RZ = [0, 0, PI / 2];
// geometry shorthands (all centred). C* = cylinder along Y unless rotated by the add() call
const BX = (w, h, d, b) => cbox(w, h, d, b ?? Math.min(w, h, d) * 0.16);
const CY = (r, h, n = 12, r2 = r) => prism(n, r, h, r2);
const SP = (r, w = 10, h = 7, p0 = 0, pl = TAU, t0 = 0, tl = PI) => new THREE.SphereGeometry(r, w, h, p0, pl, t0, tl);
const TO = (R, r, ts = 16, rs = 6, arc = TAU) => new THREE.TorusGeometry(R, r, rs, ts, arc);
const CO = (r, h, n = 8) => new THREE.ConeGeometry(r, h, n);
const HEX = (r = 0.035, h = 0.04) => prism(6, r, h);

// ---------------------------------------------------------------- part builder
class PB {
  constructor(M, lampCol) { this.M = M; this.k = new Kit(); this.subs = []; this.anims = []; this.lampMat = lamp(); this.lampCol = lampCol || LAMP.amber; this.fluid = []; }
  add(mat, geo, p, r, s) { this.k.add(mat, geo, p, r || undefined, s ?? undefined); return this; }
  // a moving sub-assembly pivoting at p (r = initial rotation); returns an adder with .o (the pivot group)
  sub(p = [0, 0, 0], r) { const kit = new Kit(), o = new THREE.Group(); o.position.set(...p); if (r) o.rotation.set(...r); this.subs.push({ kit, o }); const f = (mat, geo, pp, rr, ss) => { kit.add(mat, geo, pp, rr || undefined, ss ?? undefined); return f; }; f.o = o; return f; }
  lamp(geo, p, r, s) { this.k.add(this.lampMat, geo, p, r || undefined, s ?? undefined); return this; }
  anim(o, type, o2 = {}) { this.anims.push({ o, type, base: { p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone() }, ph: Math.random() * TAU, ...o2 }); return this; }
  bolts(mat, pts, z = 0, s = 1) { for (const [x, y] of pts) this.add(mat, HEX(0.034 * s, 0.045 * s), [x, y, z], RX); return this; }
  ring(mat, R, n, z, s = 1, a0 = 0) { const pts = []; for (let i = 0; i < n; i++) { const a = a0 + (i / n) * TAU; pts.push([Math.cos(a) * R, Math.sin(a) * R]); } return this.bolts(mat, pts, z, s); }
  build() {
    const g = new THREE.Group(); if (this.k.parts.length) g.add(this.k.mesh({ shadow: true, receive: true }));
    for (const { kit, o } of this.subs) { if (kit.parts.length) o.add(kit.mesh({ shadow: true, receive: true })); g.add(o); }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return { group: g, anims: this.anims, lampMat: this.lampMat, lampCol: this.lampCol };
  }
}

// ---------------------------------------------------------------- reusable bits
function gauge(B, p, r = 0.16, M = B.M) { // round gauge: bezel, face, needle (sub)
  B.add(M.brass, CY(r, 0.06, 14), [p[0], p[1], p[2]], RX); B.add(M.cream || M.trim, CY(r * 0.82, 0.065, 14), [p[0], p[1], p[2] + 0.005], RX);
  for (let i = 0; i < 5; i++) { const a = PI * 0.25 + (i / 4) * PI * 0.5 + PI / 2 - PI / 4 - PI / 4; B.add(M.dark, BX(0.012, 0.04, 0.01, 0.002), [p[0] + Math.cos(a + 0.3) * r * 0.62, p[1] + Math.sin(a + 0.3) * r * 0.62, p[2] + 0.035], [0, 0, a + 0.3 - PI / 2]); }
  const nd = B.sub([p[0], p[1], p[2] + 0.04]); nd(M.red || M.trim, BX(0.018, r * 0.7, 0.012, 0.003), [0, r * 0.3, 0]); nd(M.dark, CY(0.025, 0.02, 8), [0, 0, 0], RX);
  B.anim(nd.o, 'needle', { amp: 0.6, speed: 1.6 }); return nd;
}
function wheel(B, p, r = 0.22, M = B.M, mat = M.trim, axisRot = RX) { // valve handwheel (spins when powered)
  const w = B.sub(p, axisRot === RX ? null : axisRot); w(mat, TO(r, r * 0.12, 16, 5), [0, 0, 0]); for (let i = 0; i < 4; i++) w(mat, BX(r * 1.9, r * 0.12, r * 0.12, 0.01), [0, 0, 0], [0, 0, (i * PI) / 4]);
  w(M.steel, CY(r * 0.22, r * 0.4, 8), [0, 0, 0], RX); return w;
}
function tankBody(B, mat, r, h, p = [0, 0, 0.5], rot = null) { // vertical riveted tank with domed ends
  B.add(mat, CY(r, h, 14), p, rot); B.add(mat, SP(r, 14, 6, 0, TAU, 0, PI / 2), [p[0], p[1] + h / 2, p[2]], rot); B.add(mat, SP(r, 14, 6, 0, TAU, PI / 2, PI / 2), [p[0], p[1] - h / 2, p[2]], rot);
  for (const y of [-h / 2 + 0.04, h / 2 - 0.04]) B.add(B.M.steel, CY(r * 1.03, 0.05, 14), [p[0], p[1] + y, p[2]], rot);
}
function glassTube(B, r, h, p, fluidMat, level = 0.85, rot = null) { // sight glass with a fluid column (level animates)
  B.add(B.M.glass, CY(r, h, 12), p, rot); const f = B.sub([p[0], p[1] - h / 2 + 0.01, p[2]], rot ? [...rot] : null);
  f(fluidMat || B.M.fluid, CY(r * 0.8, h * level, 12), [0, (h * level) / 2, 0]); B.anim(f.o, 'level', { lo: 0.22 }); return f;
}
function feet(B, mat, w = 0.9, z = 0.03) { B.add(mat, BX(w, 0.14, 0.06, 0.02), [0, -0.5, z]); }

// ---------------------------------------------------------------- the catalogue: kind -> (B, M, v)
const K = {
  // ---------- MEMBRANE: armour layers on the shell
  cushion(B, M) { // plump membrane: a padded wet-tissue cushion strapped under a steel band
    B.add(M.tissue, hull([[-0.6, -0.45, 0], [0.6, -0.45, 0], [-0.6, 0.45, 0], [0.6, 0.45, 0], [-0.48, -0.36, 0.38], [0.48, -0.36, 0.38], [-0.48, 0.36, 0.38], [0.48, 0.36, 0.38], [0, 0, 0.46]]), [0, 0, 0.02]);
    for (const y of [-0.2, 0.2]) { B.add(M.body, BX(1.32, 0.12, 0.1, 0.03), [0, y, 0.34], [0.12 * Math.sign(y), 0, 0]); B.bolts(M.steel, [[-0.6, y], [0.6, y]], 0.4); }
    B.lamp(BX(0.08, 0.05, 0.03, 0.01), [0, 0, 0.47]);
  },
  layers(B, M, v = {}) { // double layer: membrane + steel slab on spacer bolts
    B.add(M.tissue, BX(1.2, 0.95, 0.16, 0.06), [0, 0, 0.08]); B.add(M.body, BX(1.26, 1.0, 0.12, 0.04), [0, 0, 0.42]);
    for (const x of [-0.5, 0.5]) for (const y of [-0.38, 0.38]) { B.add(M.steel, CY(0.035, 0.26, 6), [x, y, 0.25], RX); B.add(M.steel, HEX(0.06, 0.05), [x, y, 0.5], RX); }
    B.add(M.trim, BX(1.27, 0.12, 0.13, 0.02), [0, -0.44, 0.42]); B.lamp(BX(0.1, 0.04, 0.02, 0.01), [0.45, 0.32, 0.49]);
    if (v.n > 2) B.add(M.tissue, BX(1.1, 0.85, 0.08, 0.03), [0, 0, 0.6]);
  },
  armorPlate(B, M) { // lipid armor: angled faceted plate, heavy rivets, hazard edge
    B.add(M.body, hull([[-0.66, -0.5, 0], [0.66, -0.5, 0], [-0.66, 0.5, 0], [0.66, 0.5, 0], [-0.5, -0.38, 0.36], [0.5, -0.38, 0.36], [-0.5, 0.38, 0.36], [0.5, 0.38, 0.36]]), [0, 0, 0.05]);
    B.add(M.hz, BX(1.0, 0.1, 0.05, 0.01), [0, -0.41, 0.36], [-0.5, 0, 0]); B.ring(M.steel, 0.52, 8, 0.34, 1.4, PI / 8);
    B.add(M.tissue, BX(1.36, 1.05, 0.06, 0.02), [0, 0, 0.02]); B.lamp(CY(0.04, 0.03, 8), [0, 0.2, 0.42], RX);
  },
  injector(B, M, v = {}) { // self-repair / autophagy: plunger syringe pump with a sight glass of sealant
    tankBody(B, M.body, 0.16, 0.3, [-0.32, 0.18, 0.4]); glassTube(B, 0.14, 0.62, [0.1, 0.05, 0.42], v.fluid ? M[v.fluid] : M.fluid);
    B.add(M.brass, CY(0.17, 0.07, 12), [0.1, 0.39, 0.42]); B.add(M.brass, CY(0.17, 0.07, 12), [0.1, -0.29, 0.42]); B.add(M.steel, CO(0.05, 0.2, 6), [0.1, -0.42, 0.42], [PI, 0, 0]);
    const pl = B.sub([0.1, 0.5, 0.42]); pl(M.steel, CY(0.025, 0.3, 6), [0, 0.1, 0]); pl(M.trim, BX(0.24, 0.05, 0.08, 0.015), [0, 0.26, 0]); B.anim(pl.o, 'pump', { axis: 'y', amp: 0.07, speed: 3 });
    B.add(M.steel, CX(0.03, 0.3), [-0.12, 0.18, 0.4]); gauge(B, [-0.32, -0.2, 0.52], 0.12); B.lamp(SP(0.035, 6, 4), [-0.32, 0.42, 0.4]);
  },
  damper(B, M) { // shock absorber: twin coil-over dampers between two plates (pump)
    B.add(M.trim, BX(1.1, 0.16, 0.5, 0.04), [0, -0.42, 0.3]);
    const top = B.sub([0, 0.36, 0.3]); top(M.body, BX(1.1, 0.16, 0.5, 0.04), [0, 0, 0]);
    for (const x of [-0.3, 0.3]) { B.add(M.steel, CY(0.07, 0.5, 8), [x, -0.15, 0.3]); top(M.chrome, CY(0.04, 0.5, 8), [x, -0.25, 0]); for (let i = 0; i < 6; i++) top(M.orange || M.trim, TO(0.13, 0.025, 12, 4), [x, -0.5 + i * 0.075, 0], RX); }
    B.anim(top.o, 'pump', { axis: 'y', amp: 0.05, speed: 4.2 }); B.lamp(BX(0.12, 0.05, 0.03, 0.01), [0, -0.42, 0.56]);
  },
  barbs(B, M) { // barbed membrane: steel plate bristling with hooked spikes
    B.add(M.body, BX(1.2, 1.0, 0.14, 0.04), [0, 0, 0.07]);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const x = (i - 1) * 0.36, y = (j - 1) * 0.3; B.add(M.steel, CY(0.07, 0.06, 6), [x, y, 0.16], RX); B.add(M.chrome, CO(0.07, 0.42, 6), [x + 0.02, y + 0.02, 0.38], [PI / 2 - 0.25, 0.25, 0]); }
    B.ring(M.steel, 0.56, 4, 0.16, 1.2, PI / 4); B.lamp(BX(0.08, 0.08, 0.03, 0.01), [0.5, -0.4, 0.16]);
  },
  fortress(B, M) { // CAPSTONE living fortress: heavy kite shield of layered armour, brass emblem
    B.add(M.tissue, hull([[-0.62, 0.55, 0], [0.62, 0.55, 0], [-0.62, -0.1, 0], [0.62, -0.1, 0], [0, -0.66, 0], [0, 0, 0.12]]), [0, 0, 0.02]);
    B.add(M.body, hull([[-0.55, 0.5, 0.1], [0.55, 0.5, 0.1], [-0.55, -0.08, 0.1], [0.55, -0.08, 0.1], [0, -0.58, 0.1], [-0.42, 0.4, 0.4], [0.42, 0.4, 0.4], [0, -0.4, 0.36], [0, 0.1, 0.5]]));
    B.add(M.brass, BX(0.1, 0.46, 0.08, 0.02), [0, 0.02, 0.5]); B.add(M.brass, BX(0.1, 0.28, 0.08, 0.02), [-0.1, 0.28, 0.48], [0, 0, 0.75]); B.add(M.brass, BX(0.1, 0.28, 0.08, 0.02), [0.1, 0.28, 0.48], [0, 0, -0.75]);
    B.bolts(M.brass, [[-0.45, 0.42], [0.45, 0.42], [-0.45, -0.02], [0.45, -0.02], [0, -0.48]], 0.3, 1.5); B.lamp(SP(0.05, 8, 5), [0, 0.42, 0.42]); B.lamp(SP(0.05, 8, 5), [0, -0.3, 0.42]);
  },
  // ---------- PSEUDOPODS: hydraulics
  knuckles(B, M, v = {}) { // brass knuckle-duster on a stand (mega = oversized studded gauntlet)
    const s = v.big ? 1.25 : 1, mat = v.big ? M.steel : M.brass;
    B.add(M.trim, BX(0.7, 0.12, 0.4, 0.04), [0, -0.5, 0.25]); B.add(M.steel, CY(0.04, 0.36, 6), [0, -0.3, 0.25]);
    for (let i = 0; i < 4; i++) { B.add(mat, TO(0.11 * s, 0.045 * s, 12, 5), [(i - 1.5) * 0.24 * s, 0.12, 0.3], RX); if (v.big) B.add(M.chrome, CO(0.05, 0.14, 6), [(i - 1.5) * 0.24 * s, 0.32 * s, 0.3]); }
    B.add(mat, BX(0.98 * s, 0.12 * s, 0.14 * s, 0.04), [0, -0.06, 0.3]); B.add(mat, hull([[-0.4 * s, -0.08, 0.24], [0.4 * s, -0.08, 0.24], [-0.4 * s, -0.08, 0.36], [0.4 * s, -0.08, 0.36], [0, -0.22, 0.3]]));
    B.lamp(SP(0.035, 6, 4), [0.3, -0.5, 0.47]);
  },
  ram(B, M) { // long stretch: 3-stage telescoping hydraulic ram (extends) with a hose
    B.add(M.orange || M.body, CX(0.17, 0.6), [-0.32, 0.05, 0.4]); B.add(M.steel, CX(0.2, 0.08), [-0.64, 0.05, 0.4]); B.add(M.steel, CX(0.19, 0.06), [-0.02, 0.05, 0.4]);
    const r = B.sub([0, 0.05, 0.4]); r(M.chrome, CX(0.11, 0.42), [0.18, 0, 0]); r(M.steel, CX(0.13, 0.05), [0.38, 0, 0]); r(M.chrome, CX(0.07, 0.3), [0.5, 0, 0]); r(M.body, BX(0.12, 0.24, 0.24, 0.04), [0.66, 0, 0]);
    B.anim(r.o, 'pump', { axis: 'x', amp: 0.07, speed: 1.6 }); for (const x of [-0.5, -0.15]) B.add(M.dark, TO(0.1, 0.03, 10, 4, PI), [x, 0.22, 0.4], RX);
    B.add(M.trim, BX(0.9, 0.1, 0.36, 0.03), [-0.2, -0.24, 0.32]); B.lamp(BX(0.06, 0.04, 0.02, 0.01), [-0.32, 0.23, 0.4]);
  },
  accumulator(B, M) { // quick charge: spherical pressure accumulator, gauge, charge valve
    B.add(M.orange || M.body, SP(0.36, 14, 9), [0, 0.06, 0.42]); B.add(M.steel, CY(0.38, 0.06, 14), [0, 0.06, 0.42]); B.ring(M.steel, 0.37, 10, 0.42, 0.8);
    B.add(M.steel, CY(0.08, 0.3, 8), [0, -0.38, 0.42]); gauge(B, [0, 0.1, 0.8], 0.15); wheel(B, [0.34, -0.36, 0.42], 0.12, M, M.trim, [0, PI / 2, 0]);
    B.lamp(SP(0.035, 6, 4), [-0.32, -0.38, 0.42]);
  },
  cam(B, M) { // rapid jabs: flywheel with cam lobes and a crank rod
    B.add(M.trim, BX(0.24, 0.9, 0.3, 0.04), [-0.42, 0, 0.18]);
    const w = B.sub([0, 0.08, 0.42]); w(M.body, CY(0.4, 0.1, 18), [0, 0, 0], RX); w(M.steel, CY(0.33, 0.12, 18), [0, 0, 0], RX); for (let i = 0; i < 5; i++) w(M.dark, BX(0.07, 0.3, 0.13, 0.01), [Math.cos((i / 5) * TAU) * 0.16, Math.sin((i / 5) * TAU) * 0.16, 0], [0, 0, (i / 5) * TAU]);
    w(M.brass, CY(0.08, 0.16, 8), [0, 0, 0], RX); w(M.trim, SP(0.09, 8, 5), [0.36, 0, 0.06]); B.anim(w.o, 'spin', { axis: 'z', speed: 6 });
    B.add(M.steel, CX(0.04, 0.6), [-0.18, 0.08, 0.3]); B.lamp(SP(0.035, 6, 4), [-0.42, 0.38, 0.35]);
  },
  hammer(B, M) { // haymaker: drop-hammer piston block on a heavy spring
    B.add(M.trim, BX(1.0, 0.14, 0.5, 0.04), [0, -0.52, 0.3]); for (const x of [-0.4, 0.4]) B.add(M.steel, BX(0.08, 1.1, 0.08, 0.02), [x, 0, 0.3]); B.add(M.trim, BX(1.0, 0.12, 0.5, 0.04), [0, 0.52, 0.3]);
    const h = B.sub([0, 0.05, 0.3]); h(M.body, BX(0.66, 0.34, 0.4, 0.06), [0, 0.14, 0]); h(M.hz, BX(0.67, 0.08, 0.41, 0.01), [0, 0.0, 0]); for (let i = 0; i < 5; i++) h(M.orange || M.trim, TO(0.14, 0.03, 12, 4), [0, -0.12 - i * 0.07, 0], RX);
    B.anim(h.o, 'pump', { axis: 'y', amp: 0.08, speed: 2.2, sharp: true }); B.lamp(BX(0.08, 0.05, 0.03, 0.01), [0, 0.52, 0.56]);
  },
  shockcoil(B, M) { // CAPSTONE shockwave fist: copper coil stack, emitter ring and brass terminals
    B.add(M.trim, CY(0.42, 0.12, 12), [0, -0.46, 0.4]); B.add(M.steel, CY(0.1, 0.8, 8), [0, -0.02, 0.4]);
    for (let i = 0; i < 7; i++) B.add(M.copper || M.brass, TO(0.22 - Math.abs(i - 3) * 0.015, 0.045, 14, 5), [0, -0.32 + i * 0.07, 0.4], RX);
    const r = B.sub([0, 0.38, 0.4]); r(M.chrome, TO(0.32, 0.04, 18, 5), [0, 0, 0], RX); r(M.brass, SP(0.06, 6, 4), [0.32, 0, 0]); r(M.brass, SP(0.06, 6, 4), [-0.32, 0, 0]);
    B.anim(r.o, 'spin', { axis: 'y', speed: 3 }); for (const x of [-0.3, 0.3]) B.add(M.brass, CY(0.05, 0.2, 6), [x, -0.32, 0.62]);
    B.lamp(SP(0.07, 8, 5), [0, 0.38, 0.4]);
  },
  // ---------- SHIELD: generator gear
  emitter(B, M) { // tough shield: parabolic emitter dish with a feed horn
    B.add(M.trim, BX(0.36, 0.5, 0.2, 0.04), [0, -0.34, 0.12]); const d = B.sub([0, 0.08, 0.38], [-0.25, 0, 0]);
    d(M.body, lathe([[0.04, -0.02], [0.3, 0.04], [0.48, 0.16], [0.52, 0.2], [0.49, 0.2], [0.29, 0.08], [0.04, 0.03]], 16), [0, 0, 0], [-PI / 2, 0, 0]);
    d(M.steel, CY(0.03, 0.4, 6), [0, 0, 0.2], RX); d(M.brass, SP(0.07, 8, 5), [0, 0, 0.42]); for (let i = 0; i < 3; i++) d(M.steel, CY(0.012, 0.44, 4), [Math.cos(i * 2.1) * 0.22, Math.sin(i * 2.1) * 0.22, 0.24], [PI / 2 + Math.sin(i * 2.1) * 0.4, 0, -Math.cos(i * 2.1) * 0.4]);
    B.anim(d.o, 'swing', { axis: 'y', amp: 0.35, speed: 0.6 }); B.lamp(SP(0.04, 6, 4), [0, 0.08, 0.84]);
  },
  capacitors(B, M) { // fast recovery: bank of three banded capacitors with bus bars
    B.add(M.trim, BX(1.1, 0.12, 0.5, 0.04), [0, -0.46, 0.28]);
    for (let i = 0; i < 3; i++) { const x = (i - 1) * 0.34; B.add(M.body, CY(0.14, 0.62, 12), [x, -0.08, 0.32]); B.add(M.cream, CY(0.145, 0.1, 12), [x, 0.05, 0.32]); B.add(M.brass, CY(0.05, 0.1, 6), [x, 0.28, 0.32]); B.lamp(SP(0.04, 6, 4), [x, 0.36, 0.32]); }
    B.add(M.copper || M.brass, BX(0.8, 0.05, 0.05, 0.01), [0, 0.32, 0.32]); B.add(M.dark, TO(0.2, 0.03, 10, 4, PI), [0.5, -0.2, 0.32], [0, PI / 2, 0]);
  },
  relay(B, M) { // perfect parry: timing relay, a stopwatch dial with a sweeping hand and a crown button
    B.add(M.body, CY(0.42, 0.22, 18), [0, 0, 0.18], RX); B.add(M.brass, TO(0.42, 0.04, 18, 5), [0, 0, 0.3]); B.add(M.cream, CY(0.36, 0.02, 18), [0, 0, 0.3], RX);
    for (let i = 0; i < 12; i++) { const a = (i / 12) * TAU; B.add(M.dark, BX(0.015, i % 3 ? 0.04 : 0.08, 0.01, 0.002), [Math.sin(a) * 0.3, Math.cos(a) * 0.3, 0.315], [0, 0, -a]); }
    const h = B.sub([0, 0, 0.32]); h(M.red || M.trim, BX(0.022, 0.3, 0.012, 0.004), [0, 0.13, 0]); h(M.dark, CY(0.03, 0.02, 8), [0, 0, 0], RX); B.anim(h.o, 'spin', { axis: 'z', speed: -4 });
    B.add(M.brass, CY(0.06, 0.14, 8), [0, 0.5, 0.18]); B.add(M.red || M.trim, CY(0.08, 0.06, 8), [0, 0.59, 0.18]); B.lamp(SP(0.035, 6, 4), [0.3, 0.3, 0.32]);
  },
  brace(B, M) { // bulwark: trapezoid reinforcing brace with diagonal struts
    B.add(M.body, hull([[-0.6, -0.5, 0], [0.6, -0.5, 0], [-0.42, 0.5, 0], [0.42, 0.5, 0], [-0.6, -0.5, 0.14], [0.6, -0.5, 0.14], [-0.42, 0.5, 0.14], [0.42, 0.5, 0.14]]), [0, 0, 0.04]);
    for (const s of [-1, 1]) B.add(M.steel, BX(0.1, 1.1, 0.1, 0.02), [s * 0.22, 0, 0.3], [0, 0, s * 0.5]); B.add(M.steel, BX(1.0, 0.1, 0.1, 0.02), [0, -0.1, 0.32]);
    B.bolts(M.brass, [[-0.5, -0.42], [0.5, -0.42], [-0.35, 0.42], [0.35, 0.42], [0, -0.1]], 0.36, 1.3); B.lamp(BX(0.06, 0.06, 0.02, 0.01), [0, 0.32, 0.2]);
  },
  siphon(B, M) { // riposte: siphon valve, a handwheel and a glass bulb of vessel fluid
    B.add(M.steel, CX(0.08, 1.0), [0, -0.2, 0.3]); B.add(M.body, BX(0.3, 0.3, 0.3, 0.05), [0, -0.2, 0.3]); B.add(M.steel, CY(0.04, 0.3, 6), [0, 0.05, 0.3]);
    const w = wheel(B, [0, 0.22, 0.3], 0.2, M, M.red || M.trim, [PI / 2, 0, 0]); B.anim(w.o, 'spin', { axis: 'y', speed: 1.4 });
    B.add(M.glass, SP(0.18, 12, 8), [0.36, 0.2, 0.36]); const f = B.sub([0.36, 0.06, 0.36]); f(M.soul || M.fluid, SP(0.14, 10, 6), [0, 0.1, 0]); B.anim(f.o, 'level', { lo: 0.3 });
    B.add(M.brass, CY(0.06, 0.12, 8), [0.36, 0.0, 0.36]); B.lamp(SP(0.035, 6, 4), [-0.4, -0.2, 0.42]);
  },
  mirror(B, M) { // CAPSTONE mirror membrane: polished concave reflector in a yoke
    B.add(M.trim, BX(0.3, 0.2, 0.3, 0.04), [0, -0.52, 0.2]); B.add(M.body, TO(0.36, 0.06, 18, 5, PI), [0, -0.12, 0.3], [0, 0, PI]);
    const m = B.sub([0, 0.08, 0.36]); m(M.chrome, lathe([[0, 0.06], [0.2, 0.02], [0.4, -0.06], [0.44, -0.04], [0.44, 0.06], [0, 0.1]], 18), [0, 0, 0], [PI / 2, 0, 0]); m(M.brass, TO(0.44, 0.04, 20, 5), [0, 0, -0.02]);
    for (const s of [-1, 1]) m(M.steel, CY(0.04, 0.12, 6), [s * 0.47, 0, -0.02], RZ);
    B.anim(m.o, 'swing', { axis: 'x', amp: 0.25, speed: 0.8 }); B.lamp(SP(0.04, 6, 4), [0, -0.52, 0.36]);
  },
  // ---------- VACUOLE: digestion plant
  enzymeJar(B, M) { // strong enzymes: glass jar of amber enzyme, motor-driven stirrer
    B.add(M.body, CY(0.36, 0.1, 14), [0, -0.42, 0.42]); B.add(M.glass, CY(0.33, 0.66, 14), [0, -0.04, 0.42]); B.add(M.body, CY(0.36, 0.1, 14), [0, 0.32, 0.42]);
    const f = B.sub([0, -0.36, 0.42]); f(M.fluid, CY(0.3, 0.56, 14), [0, 0.28, 0]); B.anim(f.o, 'level', { lo: 0.15 });
    B.add(M.trim, BX(0.24, 0.18, 0.24, 0.04), [0, 0.47, 0.42]); const st = B.sub([0, -0.04, 0.42]); st(M.steel, CY(0.025, 0.66, 6), [0, 0.1, 0]); st(M.steel, BX(0.4, 0.08, 0.02, 0.005), [0, -0.18, 0]); st(M.steel, BX(0.02, 0.08, 0.4, 0.005), [0, -0.18, 0]);
    B.anim(st.o, 'spin', { axis: 'y', speed: 5 }); B.lamp(SP(0.035, 6, 4), [0.12, 0.47, 0.55]);
  },
  filter(B, M) { // nutrient sponge: ribbed filter canister with a yellow sponge core in a window
    B.add(M.body, CY(0.3, 0.86, 14), [0, 0, 0.4]); for (let i = 0; i < 5; i++) B.add(M.steel, CY(0.315, 0.04, 14), [0, -0.34 + i * 0.17, 0.4]);
    B.add(M.glass, BX(0.3, 0.5, 0.08, 0.02), [0, 0, 0.7]); B.add(M.yellow || M.brass, BX(0.22, 0.4, 0.06, 0.03), [0, 0, 0.66]); for (let i = 0; i < 6; i++) B.add(M.trim, SP(0.025, 4, 3), [((i % 3) - 1) * 0.07, (Math.floor(i / 3) - 0.5) * 0.2, 0.7]);
    for (const y of [0.5, -0.5]) B.add(M.steel, CY(0.08, 0.14, 8), [0, y, 0.4]); B.lamp(SP(0.035, 6, 4), [0.22, 0.38, 0.62]);
  },
  tank(B, M, v = {}) { // second vacuole: bulbous riveted tank with sight glass
    B.add(M.body, SP(0.42, 14, 10), [0, 0.04, 0.44]); B.add(M.steel, TO(0.42, 0.03, 18, 4), [0, 0.04, 0.44], RX); B.ring(M.steel, 0.42, 12, 0.44, 0.7);
    B.add(M.glass, CY(0.12, 0.08, 12), [0, 0.04, 0.84], RX); const f = B.sub([0, -0.06, 0.86]); f(M.fluid, CY(0.1, 0.02, 10), [0, 0, 0], RX); f(M.fluid, BX(0.18, 0.12, 0.02, 0.01), [0, 0.04, 0]); B.anim(f.o, 'level', { lo: 0.2 });
    B.add(M.steel, CY(0.08, 0.2, 8), [0, -0.46, 0.44]); B.add(M.steel, CY(0.06, 0.2, 8), [0, 0.52, 0.44]); B.lamp(SP(0.035, 6, 4), [0.3, 0.34, 0.6]);
  },
  grinder(B, M) { // iron stomach: iron-lined hopper over twin toothed rollers
    B.add(M.body, hull([[-0.55, 0.5, 0.1], [0.55, 0.5, 0.1], [-0.55, 0.5, 0.6], [0.55, 0.5, 0.6], [-0.3, 0.05, 0.2], [0.3, 0.05, 0.2], [-0.3, 0.05, 0.5], [0.3, 0.05, 0.5]]));
    for (const s of [-1, 1]) { const r = B.sub([s * 0.16, -0.12, 0.36]); r(M.steel, CY(0.15, 0.4, 10), [0, 0, 0], RX); for (let i = 0; i < 8; i++) r(M.steel, BX(0.06, 0.06, 0.38, 0.01), [Math.cos((i / 8) * TAU) * 0.15, Math.sin((i / 8) * TAU) * 0.15, 0], [0, 0, (i / 8) * TAU]); B.anim(r.o, 'spin', { axis: 'z', speed: s * 4 }); }
    B.add(M.trim, BX(0.9, 0.2, 0.5, 0.04), [0, -0.44, 0.34]); B.lamp(SP(0.035, 6, 4), [0.38, -0.44, 0.6]);
  },
  maw(B, M) { // wide maw: iris hatch with six shutter blades in a hazard ring
    B.add(M.hz, TO(0.46, 0.08, 24, 6), [0, 0, 0.2]); B.add(M.body, CY(0.5, 0.18, 24), [0, 0, 0.1], RX); B.add(M.dark, CY(0.38, 0.19, 20), [0, 0, 0.11], RX);
    const ir = B.sub([0, 0, 0.22]); for (let i = 0; i < 6; i++) ir(M.steel, hull([[0, 0, 0], [0.4, 0.05, 0], [0.24, 0.34, 0], [0, 0, 0.04], [0.4, 0.05, 0.04], [0.24, 0.34, 0.04]]), [0, 0, 0], [0, 0, (i / 6) * TAU]);
    B.anim(ir.o, 'spin', { axis: 'z', speed: 0.8 }); B.ring(M.steel, 0.53, 8, 0.2, 1.1); B.lamp(SP(0.04, 6, 4), [0.42, 0.42, 0.22]);
  },
  cooker(B, M) { // CAPSTONE comfort food: pressure cooker with clamped lid, whistle and gauge
    B.add(M.steel, CY(0.4, 0.5, 16), [0, -0.12, 0.42]); B.add(M.body, CY(0.43, 0.12, 16), [0, 0.18, 0.42]); B.add(M.body, SP(0.4, 16, 5, 0, TAU, 0, PI / 2.6), [0, 0.2, 0.42]);
    for (const s of [-1, 1]) B.add(M.dark, BX(0.22, 0.08, 0.1, 0.03), [s * 0.5, 0.02, 0.42]);
    const w = B.sub([0, 0.5, 0.42]); w(M.brass, CY(0.05, 0.14, 8), [0, 0, 0]); w(M.red || M.trim, SP(0.06, 8, 5), [0, 0.1, 0]); B.anim(w.o, 'pulse', { amp: 0.15, speed: 7 });
    gauge(B, [0.22, -0.1, 0.84], 0.12); B.lamp(SP(0.04, 6, 4), [-0.22, -0.1, 0.84]);
  },
  // ---------- NUCLEUS: command reactor / DNA vault
  slot(B, M, v = {}) { // gene slot: armoured cartridge receiver holding a glass gene cartridge (active amber / passive teal)
    B.add(M.body, BX(0.8, 1.0, 0.36, 0.06), [0, 0, 0.18]); B.add(M.dark, BX(0.36, 0.84, 0.38, 0.03), [0, 0, 0.19]);
    const c = B.sub([0, 0, 0.42]); c(M.glass, CY(0.14, 0.7, 12), [0, 0, 0]); c(M.brass, CY(0.155, 0.08, 12), [0, 0.37, 0]); c(M.brass, CY(0.155, 0.08, 12), [0, -0.37, 0]);
    c(v.passive ? M.soul || M.fluid : M.amberL || M.fluid, CY(0.11, 0.6, 10), [0, 0, 0]); B.anim(c.o, 'swing', { axis: 'y', amp: 0.4, speed: 0.9 });
    for (let i = 0; i < (v.tier || 2); i++) B.add(M.cream, BX(0.08, 0.04, 0.02, 0.005), [-0.3, 0.38 - i * 0.07, 0.37]);
    B.add(M.hz, BX(0.8, 0.1, 0.37, 0.01), [0, -0.48, 0.18]); B.lamp(BX(0.06, 0.12, 0.02, 0.01), [0.3, 0.3, 0.37]);
  },
  meter(B, M) { // fast learner: big brass-bezel EXP meter with a mechanical counter drum
    B.add(M.body, BX(0.9, 0.95, 0.26, 0.06), [0, 0, 0.13]); const n = gauge(B, [0, 0.1, 0.3], 0.34); n.o.scale.setScalar(1.2);
    B.add(M.dark, BX(0.44, 0.14, 0.06, 0.01), [0, -0.32, 0.28]); for (let i = 0; i < 4; i++) B.add(M.cream, BX(0.08, 0.1, 0.02, 0.005), [-0.15 + i * 0.1, -0.32, 0.31]);
    B.lamp(SP(0.035, 6, 4), [0.36, -0.36, 0.3]);
  },
  splicer(B, M) { // gene splicer: articulated arm with shears over a DNA tray
    B.add(M.trim, BX(1.0, 0.1, 0.5, 0.03), [0, -0.5, 0.28]); B.add(M.glass, BX(0.7, 0.06, 0.36, 0.02), [0.05, -0.42, 0.3]);
    for (let i = 0; i < 7; i++) { const x = -0.25 + i * 0.08; B.add(M.amberL || M.fluid, BX(0.05, 0.03, 0.03, 0.005), [x, -0.38, 0.22 + Math.sin(i * 1.2) * 0.04]); B.add(M.soul || M.fluid, BX(0.05, 0.03, 0.03, 0.005), [x, -0.38, 0.38 - Math.sin(i * 1.2) * 0.04]); }
    B.add(M.body, CY(0.1, 0.5, 8), [-0.42, -0.2, 0.3]); const a = B.sub([-0.42, 0.08, 0.3]); a(M.body, BX(0.6, 0.1, 0.1, 0.02), [0.3, 0, 0]); a(M.steel, CY(0.06, 0.12, 8), [0, 0, 0], RX);
    a(M.chrome, BX(0.04, 0.3, 0.03, 0.01), [0.6, -0.16, 0.03], [0, 0, 0.25]); a(M.chrome, BX(0.04, 0.3, 0.03, 0.01), [0.6, -0.16, -0.03], [0, 0, -0.25]); B.anim(a.o, 'swing', { axis: 'z', amp: 0.25, speed: 1.3 });
    B.lamp(SP(0.035, 6, 4), [-0.42, 0.12, 0.42]);
  },
  vials(B, M) { // mutagen: rack of bubbling test tubes
    B.add(M.body, BX(1.0, 0.12, 0.4, 0.03), [0, -0.44, 0.28]); B.add(M.body, BX(1.0, 0.08, 0.4, 0.02), [0, 0.06, 0.28]); for (const x of [-0.46, 0.46]) B.add(M.body, BX(0.06, 0.6, 0.4, 0.02), [x, -0.2, 0.28]);
    const cols = [M.acidL || M.fluid, M.venom || M.fluid, M.acidL || M.fluid, M.amberL || M.fluid];
    for (let i = 0; i < 4; i++) { const x = -0.3 + i * 0.2; B.add(M.glass, CY(0.07, 0.62, 10), [x, -0.04, 0.3]); const f = B.sub([x, -0.34, 0.3]); f(cols[i], CY(0.055, 0.4, 10), [0, 0.2, 0]); B.anim(f.o, 'level', { lo: 0.3 }); B.add(M.cork || M.brass, CY(0.075, 0.06, 8), [x, 0.29, 0.3]); }
    B.lamp(SP(0.035, 6, 4), [0.42, 0.1, 0.5]);
  },
  // ---------- LOCOMOTION: the drive
  fin(B, M) { // smooth glide: ribbed hydrofoil fin
    B.add(M.body, hull([[-0.6, -0.1, 0.1], [0.6, -0.1, 0.1], [-0.6, 0.06, 0.1], [0.5, 0.04, 0.1], [-0.6, -0.04, 0.5], [0.3, -0.02, 0.4], [-0.3, 0.3, 0.3], [0.1, 0.42, 0.26]]));
    for (let i = 0; i < 4; i++) B.add(M.steel, BX(0.04, 0.5, 0.04, 0.01), [-0.45 + i * 0.25, 0.06, 0.3 - i * 0.03], [0.2, 0, 0.3]);
    B.add(M.trim, BX(0.9, 0.14, 0.24, 0.04), [-0.05, -0.3, 0.14]); B.lamp(SP(0.035, 6, 4), [-0.5, -0.3, 0.27]);
  },
  gearbox(B, M) { // spin master: two meshing gears in an open housing
    B.add(M.trim, BX(1.1, 0.9, 0.12, 0.04), [0, 0, 0.06]);
    const mk = (x, y, r, n, sp) => { const g = B.sub([x, y, 0.3]); g(M.brass, CY(r, 0.12, 18), [0, 0, 0], RX); for (let i = 0; i < n; i++) { const a = (i / n) * TAU; g(M.brass, BX(0.07, 0.08, 0.12, 0.01), [Math.cos(a) * (r + 0.03), Math.sin(a) * (r + 0.03), 0], [0, 0, a]); } g(M.steel, CY(r * 0.3, 0.16, 8), [0, 0, 0], RX); B.anim(g.o, 'spin', { axis: 'z', speed: sp }); };
    mk(-0.2, -0.05, 0.28, 12, 2.4); mk(0.28, 0.2, 0.17, 8, -4); B.add(M.steel, CY(0.05, 0.34, 6), [-0.2, -0.05, 0.2], RX); B.lamp(SP(0.035, 6, 4), [0.45, -0.36, 0.16]);
  },
  rocket(B, M) { // rocket spin: booster with nose cone, fins, nozzle and hazard bands
    const r = [0, 0, -0.6]; B.add(M.cream || M.body, CY(0.18, 0.7, 12), [0, 0, 0.42], RZ); B.add(M.red || M.trim, CO(0.18, 0.3, 12), [0.5, 0, 0.42], [0, 0, -PI / 2]); B.add(M.hz, CY(0.185, 0.1, 12), [-0.12, 0, 0.42], RZ);
    B.add(M.steel, CY(0.13, 0.2, 12, 0.18), [-0.44, 0, 0.42], [0, 0, -PI / 2]); for (let i = 0; i < 3; i++) B.add(M.trim, hull([[-0.3, 0, 0], [-0.1, 0, 0], [-0.32, 0.22, 0], [-0.3, 0, 0.03], [-0.1, 0, 0.03], [-0.32, 0.22, 0.03]]), [0, 0, 0.42], [(i / 3) * TAU, 0, 0]);
    B.add(M.trim, BX(0.5, 0.1, 0.1, 0.02), [0, -0.3, 0.3]); B.lamp(CY(0.1, 0.02, 10), [-0.55, 0, 0.42], RZ); void r;
  },
  anchor(B, M) { // current rider: weighted keel with a rudder
    B.add(M.body, hull([[-0.1, 0.5, 0.2], [0.1, 0.5, 0.2], [-0.1, 0.5, 0.5], [0.1, 0.5, 0.5], [-0.06, -0.2, 0.3], [0.06, -0.2, 0.3]]));
    B.add(M.dark, SP(0.24, 12, 8), [0, -0.32, 0.36]); B.add(M.steel, TO(0.24, 0.03, 16, 4), [0, -0.32, 0.36], [0, PI / 2, 0]);
    const r = B.sub([0.1, 0.25, 0.36]); r(M.trim, BX(0.36, 0.4, 0.04, 0.01), [0.2, 0, 0]); B.anim(r.o, 'swing', { axis: 'y', amp: 0.4, speed: 1.1 }); B.lamp(SP(0.035, 6, 4), [0, 0.42, 0.52]);
  },
  gyro(B, M) { // whirl guard: gyroscope in three gimbals
    B.add(M.trim, CY(0.3, 0.1, 12), [0, -0.5, 0.4]); B.add(M.steel, CY(0.04, 0.2, 6), [0, -0.4, 0.4]);
    const a = B.sub([0, 0.04, 0.4]); a(M.brass, TO(0.42, 0.035, 20, 5), [0, 0, 0]); B.anim(a.o, 'spin', { axis: 'y', speed: 0.9 });
    const b = B.sub([0, 0.04, 0.4]); b(M.body, TO(0.33, 0.035, 20, 5), [0, 0, 0], [0, PI / 2, 0]); B.anim(b.o, 'spin', { axis: 'x', speed: 1.3 });
    const c = B.sub([0, 0.04, 0.4]); c(M.steel, CY(0.22, 0.05, 16), [0, 0, 0]); c(M.brass, CY(0.04, 0.4, 6), [0, 0, 0]); B.anim(c.o, 'spin', { axis: 'y', speed: 9 }); B.lamp(SP(0.035, 6, 4), [0.24, -0.5, 0.52]);
  },
  thruster(B, M, v = {}) { // dash reflex / long dash: jet nozzle(s) with intake ring and heat bands
    const xs = v.twin ? [-0.2, 0.2] : [0];
    for (const x of xs) { const s = v.twin ? 0.75 : 1; B.add(M.body, CY(0.2 * s, 0.42, 12), [x, 0.12, 0.42]); B.add(M.steel, CY(0.24 * s, 0.32, 12, 0.18 * s), [x, -0.24, 0.42]); B.add(M.dark, CY(0.18 * s, 0.33, 12, 0.13 * s), [x, -0.24, 0.42]);
      for (let i = 0; i < 3; i++) B.add(M.brass, CY(0.21 * s, 0.03, 12), [x, 0.0 + i * 0.1, 0.42]); B.add(M.steel, TO(0.2 * s, 0.03, 12, 4), [x, 0.33, 0.42], [PI / 2, 0, 0]); B.lamp(CY(0.15 * s, 0.02, 10), [x, -0.41, 0.42]); }
    B.add(M.trim, BX(0.8, 0.1, 0.3, 0.03), [0, 0.42, 0.3]);
  },
  saw(B, M) { // CAPSTONE sharp membrane: toothed blade ring in a guard
    B.add(M.body, TO(0.5, 0.07, 20, 5, PI * 1.1), [0, 0, 0.3], [0, 0, -0.05]); B.add(M.trim, BX(0.3, 0.3, 0.2, 0.04), [0, -0.5, 0.2]);
    const s = B.sub([0, 0, 0.36]); s(M.chrome, CY(0.4, 0.03, 24), [0, 0, 0], RX); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; s(M.chrome, hull([[0, 0, -0.015], [0, 0, 0.015], [0.1, 0.03, 0], [0.02, 0.09, 0]]), [Math.cos(a) * 0.38, Math.sin(a) * 0.38, 0], [0, 0, a]); }
    s(M.brass, CY(0.08, 0.06, 8), [0, 0, 0], RX); B.anim(s.o, 'spin', { axis: 'z', speed: 9 }); B.lamp(SP(0.04, 6, 4), [0.36, -0.36, 0.38]);
  },
  // ---------- GRANULES: munitions
  shells(B, M) { // enzyme granules: an ammo crate of four brass granule shells
    B.add(M.body, BX(0.9, 0.4, 0.5, 0.03), [0, -0.3, 0.26]); B.add(M.cream, BX(0.5, 0.12, 0.02, 0.005), [0, -0.3, 0.52]);
    for (let i = 0; i < 4; i++) { const x = -0.3 + i * 0.2; B.add(M.brass, CY(0.07, 0.42, 10), [x, 0.05, 0.3]); B.add(M.amberL || M.fluid, CO(0.07, 0.18, 10), [x, 0.35, 0.3]); B.add(M.brass, CY(0.075, 0.03, 10), [x, -0.12, 0.3]); }
    B.lamp(SP(0.035, 6, 4), [0.38, -0.12, 0.52]);
  },
  venomTank(B, M) { // venom granules: green canister with a skull plate and a valve
    B.add(M.body, CY(0.3, 0.1, 14), [0, -0.42, 0.42]); B.add(M.glass, CY(0.27, 0.62, 14), [0, -0.06, 0.42]); B.add(M.body, CY(0.3, 0.1, 14), [0, 0.3, 0.42]);
    const f = B.sub([0, -0.36, 0.42]); f(M.acidL || M.fluid, CY(0.24, 0.56, 14), [0, 0.28, 0]); B.anim(f.o, 'level', { lo: 0.2 });
    B.add(M.cream, BX(0.24, 0.22, 0.03, 0.01), [0, -0.05, 0.71]); B.add(M.dark, BX(0.05, 0.05, 0.02, 0.005), [-0.05, -0.02, 0.73]); B.add(M.dark, BX(0.05, 0.05, 0.02, 0.005), [0.05, -0.02, 0.73]);
    wheel(B, [0, 0.45, 0.42], 0.14, M, M.red || M.trim, [PI / 2, 0, 0]); B.lamp(SP(0.035, 6, 4), [0.26, 0.3, 0.6]);
  },
  revolver(B, M) { // degranulate: revolver drum of six shard darts
    B.add(M.trim, BX(0.3, 0.7, 0.3, 0.04), [-0.46, 0, 0.3]); const d = B.sub([0.06, 0, 0.36]); d(M.body, CY(0.36, 0.44, 12), [0, 0, 0], RZ);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; d(M.dark, CY(0.08, 0.46, 8), [0, Math.cos(a) * 0.22, Math.sin(a) * 0.22], RZ); d(M.chrome, CO(0.06, 0.2, 6), [0.32, Math.cos(a) * 0.22, Math.sin(a) * 0.22], [0, 0, -PI / 2]); }
    B.anim(d.o, 'spin', { axis: 'x', speed: 2.2, step: 6 }); B.add(M.steel, CX(0.06, 0.5), [-0.24, 0, 0.36]); B.lamp(SP(0.035, 6, 4), [-0.46, 0.3, 0.46]);
  },
  burner(B, M) { // oxidative burst: fuel bottle, regulator and a ring burner
    B.add(M.red || M.trim, CY(0.16, 0.6, 12), [-0.32, -0.12, 0.36]); B.add(M.red || M.trim, SP(0.16, 12, 5, 0, TAU, 0, PI / 2), [-0.32, 0.18, 0.36]); B.add(M.brass, CY(0.05, 0.14, 6), [-0.32, 0.32, 0.36]);
    B.add(M.steel, CX(0.03, 0.5), [-0.05, 0.36, 0.36]); B.add(M.steel, TO(0.24, 0.05, 16, 5), [0.24, 0.0, 0.36], RX); B.add(M.steel, CY(0.03, 0.36, 6), [0.2, 0.2, 0.36]);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; B.lamp(CO(0.035, 0.1, 5), [0.24 + Math.cos(a) * 0.24, Math.sin(a) * 0.24, 0.43], RX); }
    B.add(M.trim, BX(0.9, 0.1, 0.3, 0.03), [0, -0.48, 0.24]);
  },
  ammoCan(B, M) { // toxic rounds: olive ammo can, lid cracked open, green-tipped rounds
    B.add(M.body, BX(0.86, 0.56, 0.44, 0.03), [0, -0.18, 0.28]); B.add(M.cream, BX(0.44, 0.1, 0.02, 0.005), [0, -0.22, 0.51]);
    const l = B.sub([0, 0.1, 0.06], [-0.6, 0, 0]); l(M.body, BX(0.88, 0.04, 0.46, 0.02), [0, 0, 0.23]); l(M.steel, BX(0.3, 0.04, 0.06, 0.01), [0, 0.04, 0.4]);
    for (let i = 0; i < 6; i++) { const x = -0.3 + i * 0.12; B.add(M.brass, CY(0.045, 0.24, 8), [x, 0.16, 0.3]); B.add(M.acidL || M.fluid, CO(0.045, 0.1, 8), [x, 0.33, 0.3]); }
    B.lamp(SP(0.035, 6, 4), [0.38, -0.4, 0.5]);
  },
  still(B, M) { // necrotic venom: round flask, copper condenser coil, drip receiver
    B.add(M.glass, SP(0.26, 12, 8), [-0.24, -0.16, 0.4]); const f = B.sub([-0.24, -0.34, 0.4]); f(M.venom || M.fluid, SP(0.2, 10, 6, 0, TAU, PI / 2, PI / 2), [0, 0.2, 0]); B.anim(f.o, 'level', { lo: 0.4 });
    B.add(M.brass, CY(0.06, 0.3, 8), [-0.24, 0.22, 0.4]); B.add(M.copper || M.brass, CX(0.03, 0.4), [0, 0.38, 0.4]);
    for (let i = 0; i < 5; i++) B.add(M.copper || M.brass, TO(0.12, 0.025, 12, 4), [0.3, 0.3 - i * 0.1, 0.4], RX); B.add(M.glass, CY(0.1, 0.18, 10), [0.3, -0.36, 0.4]);
    B.add(M.trim, BX(1.0, 0.1, 0.4, 0.03), [0, -0.5, 0.3]); B.lamp(SP(0.035, 6, 4), [0.3, -0.5, 0.52]);
  },
  // ---------- LYSOSOME: acid works
  acidTank(B, M) { // acid lining: hazard-yellow acid tank, green sight glass, warning diamond
    tankBody(B, M.body, 0.3, 0.5, [0, 0, 0.42]); glassTube(B, 0.06, 0.6, [0.24, 0, 0.7], M.acidL || M.fluid);
    B.add(M.cream, BX(0.2, 0.2, 0.02, 0.005), [-0.08, 0.05, 0.72], [0, 0, PI / 4]); B.add(M.dark, BX(0.04, 0.1, 0.02, 0.005), [-0.08, 0.06, 0.735]); B.lamp(SP(0.035, 6, 4), [0, 0.5, 0.42]);
  },
  recycler(B, M) { // recycler: hopper feeding a grinder, glucose cubes out of the chute
    B.add(M.body, hull([[-0.4, 0.5, 0.15], [0.4, 0.5, 0.15], [-0.4, 0.5, 0.6], [0.4, 0.5, 0.6], [-0.2, 0.1, 0.25], [0.2, 0.1, 0.25], [-0.2, 0.1, 0.5], [0.2, 0.1, 0.5]]));
    const r = B.sub([0, -0.05, 0.38]); r(M.steel, CY(0.13, 0.36, 8), [0, 0, 0], RZ); B.anim(r.o, 'spin', { axis: 'x', speed: 5 });
    B.add(M.trim, hull([[-0.24, -0.2, 0.25], [0.24, -0.2, 0.25], [-0.24, -0.2, 0.5], [0.24, -0.2, 0.5], [0.5, -0.45, 0.3], [0.5, -0.45, 0.45]]));
    for (let i = 0; i < 3; i++) B.add(M.cream, BX(0.09, 0.09, 0.09, 0.01), [0.32 + i * 0.07, -0.4 - i * 0.03, 0.42], [0.3 * i, 0.5, 0.2]); B.lamp(SP(0.035, 6, 4), [-0.32, 0.4, 0.62]);
  },
  claw(B, M) { // lytic grip: three-finger grab claw on a wrist (opens / closes)
    B.add(M.body, CY(0.14, 0.4, 10), [0, 0.32, 0.4]); B.add(M.steel, CY(0.2, 0.1, 10), [0, 0.1, 0.4]);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU, f = B.sub([Math.cos(a) * 0.12, 0.05, 0.4 + Math.sin(a) * 0.12], [0, -a, 0]); f(M.steel, BX(0.06, 0.32, 0.06, 0.01), [0.04, -0.16, 0], [0, 0, 0.25]); f(M.chrome, CO(0.04, 0.16, 5), [0.02, -0.38, 0], [0, 0, -0.5 + PI]); B.anim(f.o, 'swing', { axis: 'z', amp: 0.22, speed: 1.6 }); }
    B.lamp(SP(0.035, 6, 4), [0.16, 0.42, 0.52]);
  },
  sprayer(B, M) { // corrosive touch: acid spray nozzle on a pump, green drips
    B.add(M.body, BX(0.4, 0.5, 0.36, 0.05), [-0.3, -0.18, 0.3]); B.add(M.steel, CX(0.05, 0.5), [0.1, 0.12, 0.36]); B.add(M.brass, CY(0.09, 0.2, 8, 0.05), [0.42, 0.12, 0.36], [0, 0, -PI / 2]);
    for (let i = 0; i < 3; i++) B.add(M.acidL || M.fluid, SP(0.035 + i * 0.008, 6, 4), [0.46 + i * 0.03, 0.0 - i * 0.12, 0.36]); glassTube(B, 0.08, 0.36, [-0.3, 0.32, 0.36], M.acidL || M.fluid);
    const p = B.sub([-0.3, -0.1, 0.52]); p(M.red || M.trim, BX(0.16, 0.08, 0.06, 0.02), [0, 0, 0]); B.anim(p.o, 'pump', { axis: 'y', amp: 0.05, speed: 3 }); B.lamp(SP(0.03, 6, 4), [-0.42, -0.36, 0.5]);
  },
  acidBomb(B, M) { // CAPSTONE lytic burst: finned acid bomb on a cradle, detonator cap
    B.add(M.body, SP(0.34, 14, 10), [0, 0.02, 0.42]); B.add(M.hz, CY(0.345, 0.12, 14), [0, 0.02, 0.42]); B.add(M.steel, CY(0.1, 0.16, 8), [0, 0.42, 0.42]); B.add(M.red || M.trim, SP(0.08, 8, 5), [0, 0.52, 0.42]);
    for (let i = 0; i < 4; i++) B.add(M.trim, BX(0.03, 0.26, 0.2, 0.01), [Math.cos((i / 4) * TAU) * 0.12, -0.4, 0.42 + Math.sin((i / 4) * TAU) * 0.12], [0, -(i / 4) * TAU, 0]);
    B.add(M.dark, TO(0.3, 0.04, 14, 4, PI), [0, -0.12, 0.42], [0, 0, PI]); B.add(M.glass, CY(0.08, 0.04, 10), [0, 0.1, 0.76], RX); B.lamp(SP(0.06, 8, 5), [0, 0.1, 0.74]);
  },
  // ---------- MITOCHONDRIA: engine room
  turbine(B, M) { // powerhouse: ducted turbine fan
    B.add(M.body, CY(0.48, 0.3, 20), [0, 0, 0.3], RX); B.add(M.dark, CY(0.42, 0.32, 20), [0, 0, 0.31], RX);
    const f = B.sub([0, 0, 0.42]); for (let i = 0; i < 9; i++) f(M.steel, BX(0.1, 0.38, 0.02, 0.005), [Math.cos((i / 9) * TAU) * 0.2, Math.sin((i / 9) * TAU) * 0.2, 0], [0.4, 0, (i / 9) * TAU - PI / 2]);
    f(M.brass, SP(0.1, 10, 6, 0, TAU, 0, PI / 2), [0, 0, 0], [PI / 2, 0, 0]); B.anim(f.o, 'spin', { axis: 'z', speed: 12 }); B.ring(M.steel, 0.47, 10, 0.45, 0.9); B.lamp(SP(0.035, 6, 4), [0.42, -0.42, 0.42]);
  },
  sugarPump(B, M) { // sugar rush: piston pump fed by a hopper of glucose cubes
    B.add(M.body, BX(0.4, 0.66, 0.4, 0.05), [-0.22, -0.1, 0.3]); B.add(M.glass, BX(0.38, 0.3, 0.36, 0.02), [0.24, 0.24, 0.32]);
    for (let i = 0; i < 6; i++) B.add(M.cream, BX(0.08, 0.08, 0.08, 0.01), [0.14 + (i % 3) * 0.1, 0.14 + Math.floor(i / 3) * 0.1, 0.32 + ((i * 7) % 3 - 1) * 0.08], [i, i * 2, 0]);
    const p = B.sub([-0.22, 0.24, 0.3]); p(M.chrome, CY(0.06, 0.3, 8), [0, 0.12, 0]); p(M.trim, BX(0.2, 0.06, 0.2, 0.02), [0, 0.28, 0]); B.anim(p.o, 'pump', { axis: 'y', amp: 0.09, speed: 5 });
    B.add(M.steel, CX(0.04, 0.4), [0.06, -0.3, 0.3]); B.lamp(SP(0.035, 6, 4), [-0.22, -0.3, 0.51]);
  },
  reactor(B, M) { // ATP overdrive: reactor column with coils and glowing ATP rods
    B.add(M.body, CY(0.36, 0.12, 14), [0, -0.44, 0.42]); B.add(M.body, CY(0.36, 0.12, 14), [0, 0.44, 0.42]); B.add(M.glass, CY(0.3, 0.76, 14), [0, 0, 0.42]);
    const rods = B.sub([0, 0, 0.42]); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; rods(M.amberL || M.fluid, CY(0.05, 0.7, 6), [Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15]); } B.anim(rods.o, 'spin', { axis: 'y', speed: 1.5 });
    for (let i = 0; i < 3; i++) B.add(M.copper || M.brass, TO(0.33, 0.03, 16, 4), [0, -0.2 + i * 0.2, 0.42], RX); B.lamp(CY(0.08, 0.03, 8), [0, 0.52, 0.42]);
  },
  bellows(B, M) { // second wind: accordion bellows pumping a nozzle
    B.add(M.trim, BX(0.8, 0.12, 0.5, 0.04), [0, -0.48, 0.3]); const b = B.sub([0, -0.42, 0.3]);
    for (let i = 0; i < 5; i++) b(i % 2 ? M.dark : M.body, BX(0.7 - (i % 2) * 0.06, 0.1, 0.44 - (i % 2) * 0.06, 0.02), [0, 0.06 + i * 0.1, 0]); b(M.trim, BX(0.8, 0.08, 0.5, 0.02), [0, 0.58, 0]);
    B.anim(b.o, 'squash', { amp: 0.18, speed: 2 }); B.add(M.brass, CY(0.06, 0.4, 8, 0.03), [0.46, 0.0, 0.3], [0, 0, -PI / 2]); B.lamp(SP(0.035, 6, 4), [-0.32, -0.48, 0.56]);
  },
  throttle(B, M) { // fight or flight: throttle quadrant with a red-knobbed lever and a gauge
    B.add(M.body, hull([[-0.4, -0.5, 0.1], [0.4, -0.5, 0.1], [-0.4, -0.5, 0.5], [0.4, -0.5, 0.5], [-0.3, 0.1, 0.1], [0.3, 0.1, 0.1], [-0.3, 0.1, 0.3], [0.3, 0.1, 0.3]]));
    B.add(M.dark, BX(0.06, 0.04, 0.5, 0.01), [0, 0.0, 0.42], [0.6, 0, 0]); const l = B.sub([0, -0.1, 0.3], [0.4, 0, 0]); l(M.chrome, CY(0.03, 0.6, 6), [0, 0.3, 0]); l(M.red || M.trim, SP(0.08, 8, 6), [0, 0.62, 0]);
    B.anim(l.o, 'swing', { axis: 'x', amp: 0.45, speed: 1.4 }); gauge(B, [0.3, 0.32, 0.26], 0.13); B.lamp(SP(0.035, 6, 4), [-0.3, -0.42, 0.52]);
  },
  syringe(B, M) { // CAPSTONE adrenaline: giant syringe on a cradle, red fluid
    B.add(M.glass, CY(0.16, 0.8, 12), [0, 0.06, 0.42], RZ); const f = B.sub([-0.38, 0.06, 0.42], [0, 0, -PI / 2]); f(M.red2 || M.fluid, CY(0.13, 0.7, 12), [0, 0.35, 0]); B.anim(f.o, 'level', { lo: 0.15 });
    B.add(M.brass, CY(0.2, 0.06, 12), [-0.42, 0.06, 0.42], RZ); B.add(M.steel, CY(0.04, 0.2, 6, 0.01), [0.52, 0.06, 0.42], [0, 0, -PI / 2]); B.add(M.steel, CY(0.012, 0.18, 4), [0.68, 0.06, 0.42], RZ);
    const p = B.sub([-0.5, 0.06, 0.42]); p(M.chrome, CX(0.03, 0.3), [-0.1, 0, 0]); p(M.red || M.trim, CY(0.12, 0.04, 10), [-0.26, 0, 0], RZ); B.anim(p.o, 'pump', { axis: 'x', amp: 0.06, speed: 1.5 });
    B.add(M.trim, BX(0.9, 0.12, 0.3, 0.03), [0, -0.3, 0.3]); for (const x of [-0.2, 0.2]) B.add(M.body, BX(0.06, 0.24, 0.2, 0.01), [x, -0.14, 0.42]); B.lamp(SP(0.035, 6, 4), [0.36, -0.3, 0.46]);
  },
  // ---------- AB-47 ARMOURY
  rounds(B, M, v = {}) { // hardened / hollow / heavy rounds: a stripper clip of Y-antibody rounds
    const n = v.n || 5, big = v.big ? 1.35 : 1; B.add(M.steel, BX(0.9, 0.06, 0.18, 0.01), [0, -0.38, 0.32]);
    for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * 0.17 * big; B.add(M.brass, CY(0.065 * big, 0.42, 10), [x, -0.12, 0.32]); B.add(M.brass, CY(0.072 * big, 0.03, 10), [x, -0.34, 0.32]);
      const tip = v.tip === 'hollow' ? CY(0.06 * big, 0.12, 10, 0.03) : v.tip === 'pierce' ? CO(0.06, 0.32, 8) : CO(0.065 * big, 0.2, 10); B.add(i >= n - (v.tracer || 0) ? M.red || M.trim : v.tip === 'pierce' ? M.chrome : M.cyanL || M.fluid, tip, [x, v.tip === 'pierce' ? 0.25 : 0.19, 0.32]); }
    B.add(M.trim, BX(0.96, 0.12, 0.3, 0.03), [0, -0.46, 0.24]); B.lamp(SP(0.035, 6, 4), [0.42, -0.46, 0.4]);
  },
  magazine(B, M) { // extended mag: long curved magazine with a fill window
    for (let i = 0; i < 4; i++) { B.add(M.body, BX(0.3, 0.28, 0.2, 0.03), [i * 0.05 - 0.08, 0.36 - i * 0.26, 0.34], [0, 0, 0.1 + i * 0.07]); }
    B.add(M.dark, BX(0.34, 0.08, 0.24, 0.02), [0.12, -0.6, 0.34], [0, 0, 0.32]); const f = B.sub([0.02, -0.4, 0.45], [0, 0, 0.2]); f(M.cyanL || M.fluid, BX(0.05, 0.72, 0.02, 0.005), [0, 0.36, 0]); B.anim(f.o, 'level', { lo: 0.25 });
    B.add(M.glass, BX(0.08, 0.78, 0.02, 0.005), [0.04, 0.0, 0.46], [0, 0, 0.2]); B.lamp(BX(0.06, 0.04, 0.02, 0.01), [-0.06, 0.5, 0.45]);
  },
  cycler(B, M) { // rapid cycler: bolt carrier on its recoil spring (cycles)
    B.add(M.trim, BX(1.1, 0.12, 0.36, 0.03), [0, -0.3, 0.24]); B.add(M.steel, CX(0.03, 1.0), [0, 0.02, 0.36]);
    for (let i = 0; i < 9; i++) B.add(M.chrome, TO(0.07, 0.015, 10, 4), [-0.48 + i * 0.05, 0.02, 0.36], [0, PI / 2, 0]);
    const b = B.sub([0.16, 0.02, 0.36]); b(M.body, BX(0.46, 0.22, 0.2, 0.04), [0, 0, 0]); b(M.steel, CY(0.06, 0.16, 8), [0.08, 0.15, 0]); b(M.brass, BX(0.1, 0.06, 0.21, 0.01), [-0.12, 0, 0]);
    B.anim(b.o, 'pump', { axis: 'x', amp: 0.12, speed: 7, sharp: true }); B.lamp(SP(0.035, 6, 4), [-0.48, -0.3, 0.44]);
  },
  speedloader(B, M) { // speed loader: six-round circular loader with a knurled knob
    const s = B.sub([0, 0.04, 0.36]); s(M.body, CY(0.36, 0.12, 12), [0, 0, 0], RX); s(M.brass, CY(0.1, 0.22, 10), [0, 0, 0.1], RX);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; s(M.brass, CY(0.07, 0.3, 8), [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.08], RX); s(M.cyanL || M.fluid, CO(0.07, 0.12, 8), [Math.cos(a) * 0.22, Math.sin(a) * 0.22, 0.28], RX); }
    B.anim(s.o, 'spin', { axis: 'z', speed: 1.2, step: 6 }); B.add(M.trim, BX(0.7, 0.1, 0.24, 0.03), [0, -0.46, 0.2]); B.lamp(SP(0.035, 6, 4), [0.3, -0.46, 0.34]);
  },
  splitter(B, M) { // split antibodies: three-way muzzle splitter
    B.add(M.body, CX(0.14, 0.4), [-0.3, 0, 0.36]); B.add(M.steel, CX(0.17, 0.08), [-0.5, 0, 0.36]); B.add(M.body, BX(0.2, 0.44, 0.24, 0.05), [-0.04, 0, 0.36]);
    for (const a of [-0.45, 0, 0.45]) { B.add(M.steel, CX(0.06, 0.5), [0.22 + Math.cos(a) * 0.04, Math.sin(a) * 0.22, 0.36], [0, 0, a]); B.add(M.cyanL || M.fluid, CX(0.065, 0.06), [0.46 * Math.cos(a) + 0.02, Math.sin(a) * 0.42 + Math.sin(a) * 0.04, 0.36], [0, 0, a]); }
    B.add(M.trim, BX(0.8, 0.1, 0.3, 0.03), [-0.1, -0.44, 0.24]); B.lamp(SP(0.035, 6, 4), [-0.3, 0.2, 0.42]);
  },
  oxidizer(B, M) { // CAPSTONE oxidizer core: under-barrel canister, orange glowing core behind a grille
    B.add(M.body, CY(0.22, 0.86, 14), [0, 0, 0.42], RZ); B.add(M.hz, CY(0.225, 0.1, 14), [0.32, 0, 0.42], RZ); B.add(M.hz, CY(0.225, 0.1, 14), [-0.32, 0, 0.42], RZ);
    B.lamp(CY(0.16, 0.4, 10), [0, 0, 0.5], RZ); for (let i = 0; i < 5; i++) B.add(M.dark, BX(0.03, 0.04, 0.36, 0.005), [-0.12 + i * 0.06, 0.2, 0.42]);
    B.add(M.steel, CY(0.24, 0.06, 14), [0.46, 0, 0.42], RZ); B.add(M.steel, CY(0.24, 0.06, 14), [-0.46, 0, 0.42], RZ); for (const x of [-0.25, 0.25]) B.add(M.trim, BX(0.1, 0.3, 0.1, 0.02), [x, -0.3, 0.38]);
    for (let i = 0; i < 6; i++) B.add(M.copper || M.brass, TO(0.23, 0.02, 14, 4), [-0.2 + i * 0.08, 0, 0.42], [0, PI / 2, 0]);
  },
  foregrip(B, M) { // steady grip: rubberised vertical foregrip on a rail clamp
    B.add(M.steel, BX(0.9, 0.12, 0.22, 0.02), [0, 0.38, 0.3]); for (let i = 0; i < 7; i++) B.add(M.steel, BX(0.05, 0.05, 0.24, 0.005), [-0.36 + i * 0.12, 0.46, 0.3]);
    B.add(M.body, BX(0.3, 0.16, 0.26, 0.04), [0, 0.24, 0.3]); B.add(M.dark, CY(0.13, 0.62, 10, 0.12), [0, -0.12, 0.3]); for (let i = 0; i < 5; i++) B.add(M.dark, TO(0.13, 0.02, 10, 4), [0, -0.36 + i * 0.1, 0.3], RX);
    B.add(M.body, CY(0.15, 0.08, 10), [0, -0.46, 0.3]); B.lamp(SP(0.03, 6, 4), [0.12, 0.24, 0.44]);
  },
  slugBelt(B, M) { // heavy rounds: a linked belt of fat slugs draped over a bar
    B.add(M.trim, BX(1.0, 0.1, 0.2, 0.03), [0, 0.42, 0.3]);
    for (let i = 0; i < 5; i++) { const x = -0.36 + i * 0.18, y = 0.18 - Math.sin((i / 4) * PI) * 0.36; B.add(M.brass, CY(0.08, 0.3, 10), [x, y, 0.36], [0, 0, (i - 2) * 0.25]); B.add(M.dark, CY(0.085, 0.12, 10), [x, y + 0.2, 0.36], [0, 0, (i - 2) * 0.25]); B.add(M.steel, BX(0.18, 0.05, 0.1, 0.01), [x, y - 0.06, 0.36], [0, 0, (i - 2) * 0.25]); }
    B.lamp(SP(0.035, 6, 4), [0.42, 0.42, 0.42]);
  },
  // ---------- SOUL VESSEL: the boiler
  gateValve(B, M) { // quick focus: big gate valve with a handwheel
    B.add(M.steel, CX(0.12, 1.1), [0, -0.24, 0.32]); B.add(M.body, BX(0.4, 0.36, 0.34, 0.06), [0, -0.24, 0.32]); B.add(M.body, BX(0.2, 0.34, 0.2, 0.04), [0, 0.06, 0.32]);
    for (const x of [-0.5, 0.5]) B.add(M.steel, CY(0.18, 0.06, 12), [x, -0.24, 0.32], RZ); const w = wheel(B, [0, 0.36, 0.32], 0.26, M, M.red || M.trim, [PI / 2, 0, 0]); B.anim(w.o, 'spin', { axis: 'y', speed: 1.1 });
    B.add(M.steel, CY(0.03, 0.3, 6), [0, 0.22, 0.32]); B.lamp(SP(0.035, 6, 4), [0.3, -0.05, 0.42]);
  },
  funnel(B, M) { // soul catcher: collector horn with a mesh mouth
    B.add(M.brass, lathe([[0.06, -0.3], [0.1, -0.1], [0.2, 0.1], [0.42, 0.3], [0.46, 0.32], [0.44, 0.34], [0.4, 0.32], [0.18, 0.12], [0.06, -0.06]], 16), [0, 0, 0.5], [PI / 2, 0, 0]);
    B.add(M.steel, TO(0.43, 0.02, 18, 4), [0, 0, 0.82]); for (let i = -2; i <= 2; i++) { B.add(M.steel, BX(0.84 - Math.abs(i) * 0.16, 0.012, 0.012, 0.003), [0, i * 0.15, 0.82]); B.add(M.steel, BX(0.012, 0.84 - Math.abs(i) * 0.16, 0.012, 0.003), [i * 0.15, 0, 0.82]); }
    B.add(M.body, CY(0.12, 0.3, 10), [0, 0, 0.12], RX); B.lamp(SP(0.035, 6, 4), [0.32, -0.36, 0.2]);
  },
  twinTank(B, M) { // deep focus: two linked soul tanks
    for (const x of [-0.26, 0.26]) { tankBody(B, M.body, 0.2, 0.5, [x, 0, 0.4]); glassTube(B, 0.05, 0.5, [x, 0, 0.62], M.soul || M.fluid); }
    B.add(M.brass, CX(0.05, 0.3), [0, 0.2, 0.4]); B.add(M.brass, CX(0.05, 0.3), [0, -0.2, 0.4]); B.lamp(SP(0.035, 6, 4), [0, 0.0, 0.48]);
  },
  drifter(B, M) { // drifting focus: gimballed tiny screw on a swivel
    B.add(M.trim, CY(0.3, 0.1, 12), [0, -0.48, 0.36]); const g = B.sub([0, 0, 0.36]); g(M.body, TO(0.32, 0.04, 18, 5), [0, 0, 0], [0, PI / 2, 0]); g(M.steel, CY(0.03, 0.7, 6), [0, 0, 0], RZ);
    const p = B.sub([0, 0, 0.36]); for (let i = 0; i < 3; i++) p(M.brass, BX(0.06, 0.26, 0.02, 0.005), [0, 0, 0], [(i / 3) * TAU, 0, 0.5]); B.anim(p.o, 'spin', { axis: 'x', speed: 6 }); B.anim(g.o, 'swing', { axis: 'y', amp: 0.5, speed: 0.7 });
    B.add(M.steel, CY(0.04, 0.4, 6), [0, -0.26, 0.36]); B.lamp(SP(0.035, 6, 4), [0.2, -0.48, 0.48]);
  },
  bell(B, M) { // stress response: alarm bell with a striker
    B.add(M.red || M.trim, lathe([[0, 0.3], [0.18, 0.28], [0.28, 0.12], [0.34, -0.1], [0.4, -0.16], [0.38, -0.18], [0, -0.1]], 16), [0, 0.06, 0.4], [PI / 2, 0, 0]);
    B.add(M.brass, CY(0.06, 0.1, 8), [0, 0.06, 0.74], RX); const s = B.sub([0.42, -0.36, 0.5]); s(M.steel, BX(0.04, 0.4, 0.04, 0.01), [0, 0.2, 0]); s(M.brass, SP(0.07, 8, 5), [0, 0.42, 0]); B.anim(s.o, 'swing', { axis: 'z', amp: 0.3, speed: 9 });
    B.add(M.trim, BX(0.5, 0.1, 0.2, 0.02), [0.3, -0.42, 0.4]); B.lamp(SP(0.04, 6, 4), [-0.3, -0.36, 0.5]);
  },
  overflow(B, M) { // brimming: overflow relief valve with a red cap and a pegged gauge
    B.add(M.steel, CY(0.12, 0.8, 10), [-0.22, -0.06, 0.34]); B.add(M.body, CY(0.2, 0.3, 12), [-0.22, 0.12, 0.34]); B.add(M.red || M.trim, SP(0.16, 12, 6, 0, TAU, 0, PI / 2), [-0.22, 0.28, 0.34]);
    const c = B.sub([-0.22, 0.28, 0.34]); c(M.brass, CY(0.04, 0.14, 6), [0, 0.18, 0]); B.anim(c.o, 'pulse', { amp: 0.12, speed: 5 });
    gauge(B, [0.28, 0.1, 0.36], 0.2); B.add(M.steel, CX(0.04, 0.3), [0.06, 0.1, 0.34]); B.lamp(SP(0.035, 6, 4), [0.28, -0.3, 0.38]);
  },
  burstRing(B, M) { // CAPSTONE spirit burst: pressure dome ringed with radial blast nozzles
    B.add(M.body, SP(0.32, 14, 8, 0, TAU, 0, PI / 2), [0, 0, 0.2], [PI / 2, 0, 0]); B.add(M.steel, TO(0.34, 0.05, 18, 5), [0, 0, 0.2]);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; B.add(M.brass, CY(0.05, 0.22, 8, 0.07), [Math.cos(a) * 0.46, Math.sin(a) * 0.46, 0.24], [0, 0, a - PI / 2]); }
    const c = B.sub([0, 0, 0.5]); c(M.glass, SP(0.14, 10, 6), [0, 0, 0]); B.anim(c.o, 'pulse', { amp: 0.1, speed: 3 }); B.lamp(SP(0.1, 10, 6), [0, 0, 0.5]);
  },
};
const CX = (r, len, n = 12) => tubeX(n, r, len); // horizontal cylinder (r, length)

// ---------------------------------------------------------------- node -> part (explicit art for every shipped gene; fallbacks keep new data working)
export const ART = {
  mem1: ['cushion'], mem2: ['layers'], mem3: ['armorPlate'], mem4: ['injector', { fluid: 'pinkL' }], mem5: ['damper'], mem6: ['barbs'], mem7: ['fortress'],
  arm1: ['knuckles'], arm2: ['ram'], arm3: ['accumulator'], arm4: ['knuckles', { big: true }], arm5: ['cam'], arm6: ['hammer'], arm7: ['shockcoil'],
  sh1: ['emitter'], sh2: ['capacitors'], sh3: ['relay'], sh4: ['brace'], sh5: ['siphon'], sh6: ['mirror'],
  st1: ['enzymeJar'], st2: ['filter'], st3: ['tank'], st4: ['grinder'], st5: ['maw'], st6: ['cooker'],
  nu1: ['slot', { tier: 2 }], nu2: ['slot', { tier: 2, passive: true }], nu3: ['slot', { tier: 3 }], nu4: ['slot', { tier: 3, passive: true }], nu5: ['meter'], nu6: ['splicer'], nu7: ['vials'],
  fl1: ['fin'], fl2: ['gearbox'], fl3: ['rocket'], fl4: ['anchor'], fl5: ['gyro'], fl6: ['thruster'], fl7: ['thruster', { twin: true }], fl8: ['saw'],
  gr1: ['shells'], gr2: ['venomTank'], gr3: ['revolver'], gr4: ['burner'], gr5: ['ammoCan'], gr6: ['still'],
  ly1: ['acidTank'], ly2: ['recycler'], ly3: ['injector', { fluid: 'acidL' }], ly4: ['claw'], ly5: ['sprayer'], ly6: ['acidBomb'],
  mi1: ['turbine'], mi2: ['sugarPump'], mi3: ['reactor'], mi4: ['bellows'], mi5: ['throttle'], mi6: ['syringe'],
  gn1: ['rounds'], gn2: ['magazine'], gn3: ['cycler'], gn4: ['speedloader'], gn5: ['splitter'], gn6: ['rounds', { tip: 'pierce', n: 4 }], gn7: ['oxidizer'],
  gn8: ['rounds', { tip: 'hollow', n: 6 }], gn9: ['foregrip'], gn10: ['slugBelt'], gn11: ['rounds', { tracer: 3, n: 6 }],
  vs1: ['gateValve'], vs2: ['funnel'], vs3: ['twinTank'], vs4: ['drifter'], vs5: ['bell'], vs6: ['overflow'], vs7: ['burstRing'],
};
const BY_DEMO = { shoot: 'rounds', burst: 'cycler', split: 'splitter', pierce: 'rounds', blast: 'oxidizer', reload: 'magazine', punch: 'knuckles', charge: 'hammer', shield: 'emitter', parry: 'relay',
  digest: 'enzymeJar', engulf: 'maw', mutate: 'vials', sprint: 'fin', spin: 'gearbox', dash: 'thruster', poison: 'venomTank', acid: 'acidTank', regen: 'injector', tank: 'armorPlate', focus: 'gateValve' };
const BY_BRANCH = { membrane: 'layers', arms: 'ram', shield: 'capacitors', stomach: 'tank', nucleus: 'slot', flagella: 'gearbox', granules: 'shells', lysosome: 'acidTank', mito: 'turbine', gun: 'rounds', vessel: 'twinTank' };
export function artFor(n, pk) { const a = ART[n?.id]; if (a && K[a[0]]) return a; const k = BY_DEMO[n?.demo] || BY_BRANCH[pk] || 'tank'; return [k, {}]; }
export function buildPart(n, pk, M, lampCol) {
  const [kind, v] = artFor(n, pk), B = new PB(M, lampCol);
  try { K[kind](B, M, v || {}); } catch (e) { console.warn('[genome] part', kind, e); B.k.parts.length = 0; B.subs.length = 0; B.anims.length = 0; K.tank(B, M, {}); }
  const r = B.build(); r.kind = kind; return r;
}

// ---------------------------------------------------------------- the socket every part plugs into
// One template, cloned per gene (shared geometry): flange + bolts + collar + status lamp in a brass bezel (base), three clamp jaws
// merged in one mesh (open = scaled out, they snap shut on install), a hazard sealing cap (locked) and a glow ring (buyable).
export function buildMount(M) {
  const lm = lamp(), k = new Kit();
  k.add(M.mount || M.trim, prism(8, 0.66, 0.08), [0, 0, 0.04], [PI / 2, PI / 8, 0]);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + PI / 8; k.add(M.steel, HEX(0.04, 0.05), [Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.09], RX); }
  k.add(M.steel, lathe([[0.4, 0], [0.5, 0], [0.5, 0.07], [0.46, 0.1], [0.4, 0.1]], 16), [0, 0, 0.06], RX);
  k.add(M.dark, CY(0.4, 0.02, 16), [0, 0, 0.08], RX);
  k.add(M.brass, TO(0.075, 0.022, 10, 4), [0.5, 0.5, 0.12]); k.add(M.steel, BX(0.14, 0.2, 0.06, 0.02), [0.5, 0.5, 0.08]); k.add(lm, SP(0.058, 8, 6, 0, TAU, 0, PI / 2), [0.5, 0.5, 0.12], [PI / 2, 0, 0]);
  const base = k.mesh({ shadow: false, receive: true });
  const jk = new Kit(); for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU + PI / 2, c = Math.cos(a), s = Math.sin(a);
    jk.add(M.steel, BX(0.1, 0.16, 0.16, 0.02), [c * 0.5, s * 0.5, 0.18], [0, 0, a]); jk.add(M.steel, BX(0.06, 0.14, 0.06, 0.01), [c * 0.44, s * 0.44, 0.26], [0, 0, a]); }
  const jaws = jk.mesh({ shadow: false, receive: true });
  const ck = new Kit(); ck.add(hazard(PAL.hazard, PAL.black), prism(16, 0.47, 0.05), [0, 0, 0.13], RX); for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + PI / 4; ck.add(M.steel, HEX(0.045, 0.05), [Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0.17], RX); }
  ck.add(M.oxide || M.trim, BX(0.28, 0.1, 0.03, 0.01), [0, 0, 0.17]); const cover = ck.mesh({ shadow: false, receive: true });
  const ring = new THREE.Mesh(TO(0.6, 0.035, 24, 4), new THREE.MeshBasicMaterial({ color: LAMP.amber, transparent: true, opacity: 0.9, depthWrite: false })); ring.position.z = 0.1;
  return { base, jaws, cover, ring, lampMat: lm };
}
export { K as KINDS };
