import * as THREE from "three";
import { PrintTex } from "./stage.js";
import { Mold, M, STEEL, BRASS, PAINT, CLOTH, PLASTIC, CHROME, RUBBER, R90, solidMesh, fcyl, fbox, fring, jitter } from "./models.js";
import { face as polyFace, clipRect, frod, ftaper } from "./facet.js";
import { hash, mix } from "./pix.js";
import { CON_H, FRONT } from "./lung3d.js";
const SW = 198, SH = 92;
const CON_TOP = -70, CON_X0 = 4, CON_X1 = 194, CON_D = 16;
const BRAIN_AT = [22, CON_TOP];
const HEART_AT = [60, CON_TOP];
const PUMP_AT = [101, CON_TOP];
const JAR_AT = [139, CON_TOP];
const PACK_AT = [184, CON_TOP];
const CART_AT = [162.5, CON_TOP];
const TIE_AT = [PUMP_AT[0], CON_TOP + 36.5];
const LABEL_X = { glu: BRAIN_AT[0] - 1, atp: HEART_AT[0] + 7, vac: JAR_AT[0] - 1, ammo: CART_AT[0] };
const OLIVE = 0x86a68c, OLIVE_D = 0x5c7a64, OLIVE_L = 0xb4d0b6;
class Rig3D {
  constructor(st) {
    this.st = st;
    const cx = (CON_X0 + CON_X1) / 2, cy = -SH / 2;
    this.pivot.position.set(cx, cy, 0);
    this.inner.position.set(-cx, -cy, 0);
    this.pivot.add(this.inner);
    const g = this.inner;
    const W = CON_X1 - CON_X0, ccx = (CON_X0 + CON_X1) / 2, ccy = CON_TOP - CON_H / 2;
    const con = new Mold().add(fbox(W, CON_H, CON_D, 0.1), M(ccx, ccy, 0), (_x, y, _z, _nx, ny) => ny > 0.5 ? OLIVE_L : y < ccy - CON_H / 2 + 2 ? OLIVE_D : OLIVE, PAINT).add(fbox(W + 1.2, 1.2, CON_D + 1.2, 0.3), M(ccx, CON_TOP - 0.2, 0), 3027492, STEEL).add(fbox(W - 6, 2, CON_D - 3, 0.3), M(ccx, CON_TOP - CON_H - 1, 0), 2763810, STEEL);
    for (const sx of [-1, 1]) {
      const ex = sx < 0 ? CON_X0 : CON_X1;
      con.add(fbox(2.2, CON_H + 1.6, 3, 0.3), M(ex, ccy, FRONT - 0.6), 9080984, STEEL);
      con.add(fbox(2.2, CON_H + 1.6, 3, 0.3), M(ex, ccy, -FRONT + 0.6), 6975606, STEEL);
      for (const yy of [CON_TOP - 3, CON_TOP - CON_H + 3]) con.add(fcyl(0.5, 0.5, 6, 0.55, 0.3), M(ex, yy, FRONT + 1, R90), 14212836, CHROME);
    }
    con.add(fcyl(9, 1.6, 8, 9.6, 0.25), M(BRAIN_AT[0], CON_TOP + 0.8, 0), (_x, y) => y > CON_TOP + 1.2 ? 10134186 : 5922918, STEEL).add(fcyl(6.4, 1.6, 8, 5.4, 0.25), M(BRAIN_AT[0], CON_TOP + 2.4, 0), (_x, _y, _z, _nx, ny) => ny > 0.5 ? 15779936 : 11569722, BRASS);
    for (const a of [0.4, 2.5, 4.6]) con.add(fcyl(0.5, 0.6, 6, 0.55, 0.3), M(BRAIN_AT[0] + Math.sin(a) * 7.6, CON_TOP + 1.7, Math.cos(a) * 7.6), 14212836, CHROME);
    const pz = 2.5, py = CON_TOP + 1.3;
    const hp = HEART_AT[0] + 17.5;
    con.add(frod([hp, py, pz], [PUMP_AT[0] - 14, py, pz], 0.75, 6), null, 11569722, BRASS).add(frod([PUMP_AT[0] + 10.5, py, pz], [JAR_AT[0] - 16, py, pz], 0.75, 6), null, 11569722, BRASS);
    for (const vx of [(hp + PUMP_AT[0] - 14) / 2, (PUMP_AT[0] + 10.5 + JAR_AT[0] - 16) / 2]) {
      con.add(fcyl(1.4, 3.2, 8, 1.4, 0.25), M(vx, py, pz, 0, 0, R90), 10122280, BRASS).add(fcyl(0.45, 3, 6, 0.45, 0), M(vx, py + 1.6, pz), 9080984, STEEL).add(fring(2, 0.45, 8, 4), M(vx, py + 3.2, pz, R90, 0, Math.PI / 8), 13119518, PLASTIC);
      for (let i = 0; i < 4; i++) con.add(fbox(3.6, 0.4, 0.4, 0.2), M(vx, py + 3.2, pz, 0, i * Math.PI / 4, 0), 11018778, PLASTIC);
    }
    for (const fx of [hp, PUMP_AT[0] - 14.5, PUMP_AT[0] + 11, JAR_AT[0] - 16.5]) con.add(fcyl(1.2, 0.8, 8, 1.2, 0.3), M(fx, py, pz, 0, 0, R90), 13146682, BRASS);
    g.add(solidMesh(st, con, { wear: 0.7 }));
    this.front = new PrintTex(W * 2, CON_H * 2, 1);
    this.paintFront();
    const fm = new THREE.Mesh(new Mold().add(polyFace(clipRect(W - 0.4, CON_H - 0.4, 0.6)), null, 16777215, PAINT).build(), st.solid({ map: this.front.tex, wear: 0.5 }));
    fm.position.set(ccx, ccy, CON_D / 2 + 0.05);
    g.add(fm);
    const hang = new Mold();
    for (const hx of [30, 170]) hang.add(fbox(5, 2.6, 6, 0.3), M(hx, CON_TOP - CON_H - 2.2, 0), 3817008, STEEL).add(fcyl(0.9, 1, 6, 0.9, 0.3), M(hx, CON_TOP - CON_H - 3.6, 0), 9080984, STEEL);
    g.add(solidMesh(st, hang));
    const cabX = [[48, 1710616, 6], [56, 9050642, 4], [112, 1710616, 7], [118, 13148192, 4.5]];
    for (const [x0, col, len] of cabX) {
      const cg = new THREE.Group();
      cg.position.set(x0, CON_TOP - CON_H - 1.5, 1);
      const cm = new Mold().add(frod([0, 0, 0], [0.4, -len * 0.5, 0.3], 0.38, 4), null, col, RUBBER).add(frod([0.4, -len * 0.5, 0.3], [-0.2, -len, 0.5], 0.38, 4), null, col, RUBBER).add(fcyl(0.6, 1.2, 6, 0.6, 0.2), M(-0.2, -len - 0.5, 0.5), 12619822, BRASS);
      cg.add(solidMesh(st, cm));
      g.add(cg);
      this.cables.push(cg);
    }
    this.buildPack();
    this.pack.position.set(PACK_AT[0], PACK_AT[1], -1);
    g.add(this.pack);
    this.packHit = new THREE.Mesh(new THREE.BoxGeometry(14, 17, 10), new THREE.MeshBasicMaterial());
    this.packHit.position.set(0, 7.5, 0);
    this.packHit.visible = false;
    this.pack.add(this.packHit);
    this.conHit = new THREE.Mesh(new THREE.BoxGeometry(PACK_AT[0] - 8 - CON_X0, CON_H + 2, 4), new THREE.MeshBasicMaterial());
    this.conHit.position.set((CON_X0 + PACK_AT[0] - 8) / 2, CON_TOP - CON_H / 2, FRONT + 1);
    this.conHit.visible = false;
    g.add(this.conHit);
  }
  /** add to the HUD's world; everything else goes into `inner` */
  pivot = new THREE.Group();
  inner = new THREE.Group();
  packHit;
  /** the console's front (the readings): a click opens the health check (./health3d.ts) */
  conHit;
  pack = new THREE.Group();
  cables = [];
  front;
  // float spring state (offset x, y in units, roll z, yaw y)
  x = 0;
  y = 0;
  r = 0;
  yaw = 0;
  vx = 0;
  vy = 0;
  vr = 0;
  vyaw = 0;
  t = Math.random() * 50;
  /** 0..1 how lifted the pack is (hover) */
  packHover = 0;
  packLift = 0;
  /** where it floats now (units): for the shadow */
  lift = 0;
  /** a small corporate rucksack: charcoal ballistic nylon, olive panels, a top flap with two cam buckles,
   *  a zipped front pocket with a reflective bar and a stamped brass Meridian tab, side compression straps */
  buildPack() {
    const nylon = (x, y, z) => hash(Math.round(x * 3), Math.round(y * 3), Math.round(z * 3)) > 0.86 ? 0xcfc6aa : 0xe2dac2;
    const m = new Mold().add(jitter(ftaper(11, 6.4, 10, 5.4, 13, 0.18), 0.18, 4), M(0, 6.5, 0), nylon, CLOTH).add(jitter(fbox(1.2, 11, 5.4, 0.3), 0.1, 2), M(-5.6, 6, 0), 0xb4ab90, CLOTH).add(jitter(fbox(1.2, 11, 5.4, 0.3), 0.1, 3), M(5.6, 6, 0), 0xb4ab90, CLOTH).add(fbox(11.4, 1.4, 6.6, 0.4), M(0, 0.7, 0), 1974302, RUBBER).add(jitter(fbox(8.4, 6.4, 1.8, 0.4), 0.12, 5), M(0, 4.4, 3.4), 0xa8c2aa, CLOTH).add(fbox(7.8, 0.35, 0.3, 0.2), M(0, 7.3, 4.35), 10134186, STEEL).add(fbox(1, 1.4, 0.4, 0.3), M(2.6, 6.8, 4.5), 12107974, CHROME).add(fbox(6.4, 0.9, 0.3, 0.2), M(0, 3.2, 4.4), 13160632, PAINT).add(fbox(3.2, 1, 0.4, 0.2), M(0, 4.6, 4.5), 0xe8604c, PAINT).add(fbox(1, 3.2, 0.4, 0.2), M(0, 4.6, 4.5), 0xe8604c, PAINT).add(jitter(ftaper(11.6, 7, 10.6, 6.2, 2.4, 0.25), 0.15, 6), M(0, 12.6, 0.3, 0.12, 0, 0), 0x7e9e86, CLOTH).add(fbox(1.2, 6, 0.4, 0.2), M(-3, 10.6, 3.6, 0.2, 0, 0), 0x5a6a5e, CLOTH).add(fbox(1.2, 6, 0.4, 0.2), M(3, 10.6, 3.6, 0.2, 0, 0), 0x5a6a5e, CLOTH).add(fbox(1.8, 1.2, 0.6, 0.3), M(-3, 8.6, 4), 9080984, STEEL).add(fbox(1.8, 1.2, 0.6, 0.3), M(3, 8.6, 4), 9080984, STEEL).add(fbox(0.4, 0.9, 6, 0.2), M(-6.3, 5, 0), 0x5a6a5e, CLOTH).add(fbox(0.4, 0.9, 6, 0.2), M(6.3, 5, 0), 0x5a6a5e, CLOTH).add(fring(1.8, 0.4, 6, 4, Math.PI), M(0, 13.6, -1.4), 0x5a6a5e, CLOTH);
    const mesh = solidMesh(this.st, m, { wear: 0.8 });
    this.pack.add(mesh);
    this.pack.rotation.set(0, -0.35, 0.12);
    this.pack.scale.setScalar(0.94);
  }
  paintFront() {
    const T = this.front, P = T.pix, W = (CON_X1 - CON_X0) * 2, H = CON_H * 2;
    const X = (x) => Math.round((x - CON_X0) * 2);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const n = hash(x, y, 21);
      let c = n > 0.93 ? mix(OLIVE, 16777215, 0.08) : n < 0.05 ? OLIVE_D : OLIVE;
      if (y < 2) c = y === 0 ? 0xd8ecd8 : 0xa4c2a8;
      if (y >= H - 5) c = (x + y >> 2) % 2 ? 1709584 : 13672488;
      if (y === H - 6) c = 2303514;
      if (hash(x >> 1, y >> 1, 4) > 0.965) c = 9079418;
      if ((x < 3 || x > W - 4) && hash(x, y, 8) > 0.6) c = 6961694;
      P.set(x, y, c);
    }
    for (const sx of [X(41), X(80), X(120), X(152), X(173)]) {
      P.vline(sx, 2, H - 7, 2764318);
      P.vline(sx + 1, 2, H - 7, 0xc4dcc4);
      for (let y = 4; y < H - 7; y += 6) {
        P.set(sx - 2, y, 13159608);
        P.set(sx - 2, y + 1, 2764318);
      }
    }
    for (let i = 0; i < 5; i++) {
      const vx = X(173) + 6 + i * 4;
      P.rect(vx, 5, 2, 9, 1053192);
      P.vline(vx + 2, 5, 13, 0xc4dcc4);
    }
    for (let y = 2; y < H - 6; y++) if (hash(1, y, 3) > 0.3) P.blend(X(HEART_AT[0] + 12) + Math.round(Math.sin(y * 0.6) * 1.5), y, 2761744, 0.4);
    T.commit();
  }
  /** web fonts arrived */
  repaintType() {
    this.paintFront();
  }
  /** knock the rig: dx, dy units/s, dr rad/s */
  kick(dx, dy, dr) {
    this.vx += dx;
    this.vy += dy;
    this.vr += dr;
    this.vyaw += dr * 0.6;
  }
  /** a poke at a stage point: it swings away from where you touched */
  poke(x, y, k = 1) {
    const cx = this.pivot.position.x;
    this.kick((Math.random() - 0.5) * 4 * k, -6 * k, -((x - cx) / 60) * 1.2 * k + (y < -48 ? 0.2 : -0.2) * k);
  }
  update(dt, dead) {
    this.t += dt;
    const t = this.t;
    const dx = Math.sin(t * 0.31) * 0.35 + Math.sin(t * 0.13 + 1) * 0.2;
    const dy = Math.sin(t * 0.47) * 0.6 + Math.sin(t * 0.21 + 2) * 0.25 - (dead ? 3 : 0);
    const dr = Math.sin(t * 0.27) * 4e-3 + (dead ? 0.04 : 0);
    const dyaw = Math.sin(t * 0.19) * 0.05 + Math.sin(t * 0.07 + 3) * 0.02;
    const k = 60, c = 5.5;
    this.vx += ((dx - this.x) * k - this.vx * c) * dt;
    this.x += this.vx * dt;
    this.vy += ((dy - this.y) * k - this.vy * c) * dt;
    this.y += this.vy * dt;
    this.vr += ((dr - this.r) * 50 - this.vr * 5) * dt;
    this.r += this.vr * dt;
    this.vyaw += ((dyaw - this.yaw) * 30 - this.vyaw * 4) * dt;
    this.yaw += this.vyaw * dt;
    this.x = Math.max(-4, Math.min(4, this.x));
    this.y = Math.max(-4, Math.min(4, this.y));
    this.r = Math.max(-0.05, Math.min(0.05, this.r));
    this.yaw = Math.max(-0.25, Math.min(0.25, this.yaw));
    this.pivot.position.x = (CON_X0 + CON_X1) / 2 + this.x;
    this.pivot.position.y = -SH / 2 + this.y;
    this.pivot.rotation.set(Math.sin(t * 0.23) * 0.015, this.yaw, this.r);
    this.lift = this.y;
    for (let i = 0; i < this.cables.length; i++) this.cables[i].rotation.z = -this.vx * 0.06 + this.vr * 0.8 + Math.sin(t * 1.1 + i * 1.7) * 0.08;
    this.packLift += (this.packHover - this.packLift) * Math.min(1, dt * 10);
    this.pack.position.y = PACK_AT[1] + this.packLift * 1.6;
    this.pack.rotation.z = 0.12 - this.packLift * 0.1 + Math.sin(t * 2.3) * 0.01 * this.packLift;
  }
  /** the pack's middle in stage space */
  packWorld(out) {
    out.set(0, 7, 0);
    return this.pack.localToWorld(out);
  }
}
export {
  BRAIN_AT,
  CART_AT,
  CON_D,
  CON_TOP,
  CON_X0,
  CON_X1,
  HEART_AT,
  JAR_AT,
  LABEL_X,
  PACK_AT,
  PUMP_AT,
  Rig3D,
  SH,
  SW,
  TIE_AT
};
