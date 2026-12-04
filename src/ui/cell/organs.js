// PHAGOO's own parts for the cell console (cellHud.js), built with the Limbo Phobia body-rig kit:
//   CytoTube   — the CYTOPLASM health tube: Limbo's riveted glass pump cylinder with its console gauge, the bellows
//                swapped for a column of coral cytoplasm (level = masks / maxMasks with the chip), a pale ghost level
//                that drains after a hit, a chrome float riding the surface, organelle specks drifting inside, drips
//                out of the valve when hurt, a red pulse under 25 %, the nixie showing the mask count, the C key-cap
//                popping out of the side when a focus heal is possible.
//   VacJar     — the VACUOLE sim: Limbo's digester jar sim with its fill driven by player.vessel.
//   Cartridge3D— the GRANULE magazine: a brass-capped glass cartridge with the rounds stacked inside (double stack,
//                spring and follower); a shot pops the top round out, a reload lifts the cartridge out and back full.
import * as THREE from 'three';
import { Lung3D } from './lung3d.js';
import { Jar } from './jar.js';
import { Column } from './jar3d.js';
import { FONT, inkText } from './stage.js';
import { Mold, M, BRASS, GLASS, STEEL, CHROME, PLASTIC, RUBBER, R90, solidMesh, fcyl, fbox, fring, ball } from './models.js';
import { mix } from './pix.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// lung3d.js geometry (not exported there)
const CR = 8.4, BASE = 4.2, CAN_H = 29, FW = 20, FH = 9.6, SWEEP = 0.95;
const L0 = BASE + 0.5, LH = CAN_H - 1.6;

export class CytoTube extends Lung3D {
  constructor(st) {
    super(st);
    this.bellows.visible = false; this.topPlate.visible = false;
    this.cytoMat = st.surf('liquid', { alpha: 0.88, color: 0xffd8c4, deep: 0xf2866a, depthWrite: true, glint: 0.6, thick: 0.045 });
    this.cyto = new Column(CR - 0.8, this.cytoMat, 8, Math.PI / 8); this.cyto.mesh.renderOrder = 1; this.body.add(this.cyto.mesh);
    this.ghostMat = st.surf('liquid', { alpha: 0.5, color: 0xfff2ea, deep: 0xffc8b8, glint: 0.2, thick: 0.04 });
    this.ghost = new Column(CR - 0.9, this.ghostMat, 8, Math.PI / 8); this.ghost.mesh.renderOrder = 2; this.body.add(this.ghost.mesh);
    // the float: a chrome ball on a little brass collar, riding the surface
    this.float = solidMesh(st, new Mold().add(ball(1.9, 1), M(0, 0, 0), (_x, _y, _z, nx, ny) => (ny > 0.3 && nx < 0.2 ? 0xffffff : 0xc8d0d8), CHROME).add(fring(1.6, 0.35, 8, 4), M(0, -0.6, 0, R90, 0, 0), 0xe0b048, BRASS), { wear: 0.2 });
    this.float.position.set(2.6, L0 + LH, 2.5); this.body.add(this.float);
    // a brass level scale on the right rail
    const sc = new Mold().add(fbox(1.1, CAN_H - 3, 0.5, 0.2), M(CR + 1.3, BASE + CAN_H / 2, 2.6), 0xc89a3a, BRASS);
    for (let i = 0; i <= 8; i++) sc.add(fbox(i % 4 === 0 ? 1.9 : 1.1, 0.35, 0.4, 0.1), M(CR + 1.0, BASE + 2.2 + i * ((CAN_H - 4.4) / 8), 3), 0x2a2018, PLASTIC);
    this.body.add(solidMesh(st, sc, { wear: 0.5 }));
    this.lv = 1; this.gl = 1; this.slosh = 0; this.sloshV = 0; this.hurt = 0; this.tt = 0; this.masks = -1;
    this.specks = Array.from({ length: 14 }, (_, i) => ({ x: Math.sin(i * 2.3) * (CR - 3), z: Math.cos(i * 1.7) * 3 + 1, y: (i * 0.61) % 1, s: 0.5 + (i % 3) * 0.25, c: [0xb8a0f0, 0xffd27a, 0xfff4ec, 0x9fd8b8][i % 4], ph: i * 1.3 }));
    this.drips = Array.from({ length: 18 }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, t: 0 }));
    this.repaintType();
  }
  paintFace() {
    const t = this.face, P = t.pix, W = FW * 2, H = FH * 2;
    const cx = W / 2 - 0.5, cy = H - 1.8 - 0.5, R = H - 4;
    P.clear();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (Math.min(x, W - 1 - x) + Math.min(y, H - 1 - y) < 2) continue;
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      let c = (x * 7 + y * 13) % 17 === 0 ? 0xf2ead0 : 0xfbf6e4;
      if (e === 0) c = 0x8a7a5a; else if (e === 1) c = 0xd8cca8;
      if (y < 2 && x > 2 && x < W - 3) c = 0xfffcee;
      P.set(x, y, c);
    }
    const ang = (k) => -SWEEP + k * 2 * SWEEP;
    for (let k = 0; k <= 1.0001; k += 0.01) {
      const a = ang(k), sx = Math.sin(a), sy = -Math.cos(a);
      P.set(Math.round(cx + sx * R), Math.round(cy + sy * R), 0x2a2018);
      if (k < 0.25) P.set(Math.round(cx + sx * (R - 1)), Math.round(cy + sy * (R - 1)), 0xd8463a);
      if (k > 0.75) P.set(Math.round(cx + sx * (R - 1)), Math.round(cy + sy * (R - 1)), 0x3f9a5c);
    }
    for (let i = 0; i <= 10; i++) {
      const a = ang(i / 10), sx = Math.sin(a), sy = -Math.cos(a), l = i % 5 === 0 ? 2.6 : 1.3;
      P.line(cx + sx * (R + 0.4), cy + sy * (R + 0.4), cx + sx * (R - l), cy + sy * (R - l), i < 3 ? 0xa8362b : 0x2a2018);
    }
    t.commit((c) => {
      inkText(c, '0', 3, H - 2, 7, FONT.sign, '#8a1a12', 'left', '600');
      inkText(c, 'MAX', W - 2, H - 2, 7, FONT.sign, '#1e5a36', 'right', '600');
    });
  }
  paintKey() { this.keyTex.commit((c) => inkText(c, 'C', 5, 8, 9, FONT.sign, '#2a1a10', 'center', '700')); }
  repaintType() { this.paintFace(); this.paintKey(); this.lastDigit = '?'; }
  /** a blow: the column jumps and shakes, the valve spits */
  kick(k = 1) {
    this.sloshV += (Math.random() < 0.5 ? -1 : 1) * (3 + k * 5); this.hurt = Math.min(1, this.hurt + 0.6 * k);
    for (let i = 0; i < 3 + k * 4; i++) this.drip();
  }
  drip() {
    const d = this.drips.find((q) => !q.on); if (!d) return;
    Object.assign(d, { on: true, x: 8.2, y: BASE + CAN_H + 6, z: 1, vx: 4 + Math.random() * 10, vy: 6 + Math.random() * 10, t: 0.9 + Math.random() * 0.5 });
  }
  /** I: { hp01, chip01, masks, maxMasks, dead, canFocus, focusing, focusP } */
  upd(dt, I) {
    this.tt += dt; const t = this.tt;
    const want = clamp(I.hp01, 0, 1);
    if (want > this.lv + 0.02) this.sloshV += 2.5;
    this.lv += (want - this.lv) * Math.min(1, dt * 9);
    this.gl = Math.max(this.lv, this.gl - dt * (this.gl - this.lv > 0.25 ? 0.22 : 0.12)); // the ghost drains after
    if (I.focusing) this.gl = Math.max(this.gl, this.lv);
    this.sloshV += (-this.slosh * 70 - this.sloshV * 5) * dt; this.slosh += this.sloshV * dt;
    this.hurt = Math.max(0, this.hurt - dt * 1.4);
    if (this.hurt > 0.2 && Math.random() < dt * 8) this.drip();
    const low = !I.dead && I.hp01 <= 0.25;
    if (low && Math.random() < dt * 1.2) this.drip();
    const tilt = this.slosh * 0.06 + Math.sin(t * 1.3) * 0.004;
    const top = L0 + LH * this.lv, gtop = L0 + LH * this.gl;
    this.cyto.set(L0, top, tilt, 0); this.ghost.set(top, gtop, tilt, 0);
    this.cytoMat.uniforms.uSurf.value = top; this.ghostMat.uniforms.uSurf.value = gtop;
    const pulse = low ? 0.5 + 0.5 * Math.sin(t * 7) : 0, foc = I.focusing ? 0.5 + 0.5 * Math.sin(t * 16) : 0;
    this.cytoMat.uniforms.uMul.value.set(1.05 + pulse * 0.1 + foc * 0.05, 0.9 - pulse * 0.4 + foc * 0.12, 0.84 - pulse * 0.4 + foc * 0.14);
    this.cytoMat.uniforms.uGlint.value = 0.55 + foc * 0.6;
    this.float.position.y = top + 0.9 + Math.sin(t * 2.1) * 0.25; this.float.position.x = 2.6 + this.slosh * 0.4; this.float.rotation.z = -tilt * 4;
    this.body.position.x = this.hurt > 0.05 ? Math.sin(t * 61) * this.hurt * 0.7 : 0;
    // the console gauge reads the membrane; the nixie counts masks
    const target = SWEEP - want * 2 * SWEEP;
    this.needle.rotation.z += (target - this.needle.rotation.z) * Math.min(1, dt * 7) + (low ? Math.sin(t * 40) * 0.01 : 0);
    const gv = this.lampMat.uniforms.uGlow.value;
    if (I.dead) gv.set(0.05, 0.02, 0.02);
    else if (low) { const b = Math.sin(t * 9) > 0 ? 1.5 : 0.25; gv.set(1.0 * b, 0.18 * b, 0.12 * b); }
    else if (I.focusing) gv.set(0.5, 1.4, 1.0);
    else gv.set(0.35, 1.1, 0.45);
    const digit = I.dead ? '' : String(clamp(I.masks | 0, 0, 9));
    if (digit !== this.lastDigit) { this.lastDigit = digit; this.paintNixie(digit); }
    const kw = I.canFocus ? 1 : 0.01, ks = this.key.scale.x + (kw - this.key.scale.x) * Math.min(1, dt * 12);
    this.key.scale.setScalar(ks); this.key.position.y = BASE + CAN_H * 0.7 + (kw > 0.5 ? Math.abs(Math.sin(t * 5)) * 1.1 : 0);
    this.flap += ((this.hurt > 0.3 ? 1 : 0) - this.flap) * Math.min(1, dt * 12); this.valveFlap.rotation.z = -this.flap * 0.9;
    for (const s of this.specks) { s.y = (s.y + dt * 0.02 * s.s) % 1; }
    for (const d of this.drips) if (d.on) { d.t -= dt; d.vy -= 60 * dt; d.x += d.vx * dt; d.y += d.vy * dt; if (d.t <= 0) d.on = false; }
  }
  cubes(C) {
    const v = this.v;
    for (const s of this.specks) {
      const y = L0 + 1 + s.y * (LH * this.lv - 2); if (y > L0 + LH * this.lv - 0.8) continue;
      v.set(s.x + Math.sin(this.tt * 0.7 + s.ph) * 0.8, y, s.z); this.body.localToWorld(v); C.mesh.parent?.worldToLocal(v);
      C.put(v.x, v.y, v.z, s.s, s.s, s.s, this.tt + s.ph, s.c, 0.9);
    }
    for (const d of this.drips) if (d.on) {
      v.set(d.x, d.y, d.z); this.body.localToWorld(v); C.mesh.parent?.worldToLocal(v);
      C.put(v.x, v.y, v.z, 0.9, 1.2, 0.9, d.t * 3, 0xe8604c, Math.min(1, d.t * 2));
    }
  }
}

/** the vacuole: Limbo's digester sim; its acid level is the vessel (accessor), the germs drop in as chunks */
export class VacJar extends Jar {
  constructor() {
    super(); this.want = 0.2;
    Object.defineProperty(this, 'acid', { get: () => this.want, set() {}, configurable: true });
    this.body = { parts: {}, sickness: 0, drunk: 0, mind: {}, hunger: 62, stuffed: 0, thirst: 0 };
  }
  acidCol() { let c = mix(0x7fe8c8, 0xb8f0a0, this.inflam); if (this.swirl > 0) c = mix(c, this.swirlC, this.swirl * 0.5); return c; }
  step(dt, vessel, ready) {
    this.want = 0.04 + clamp(vessel, 0, 1) * 0.78;
    this.body.sickness = ready ? 30 : 0; // a full charge fizzes
    return this.update(dt, { body: this.body });
  }
}

/** the granule magazine */
const VIS = 14, RR = 1.32, STEP = 1.72, CW = 8.6, CH = 28;
export class Cartridge3D {
  constructor(st) {
    this.st = st; this.root = new THREE.Group(); this.mag = new THREE.Group(); this.root.add(this.mag);
    const base = new Mold()
      .add(fbox(12, 2.6, 10, 0.3), M(0, 1.3, 0), (_x, y) => (y > 2 ? 0x9aa4a8 : 0x5a6468), STEEL)
      .add(fbox(10.6, 1, 8.6, 0.3), M(0, 3, 0), 0xd8a848, BRASS)
      .add(fcyl(0.55, 0.6, 6, 0.6, 0.3), M(-4.6, 2, 5.1, R90), 0xe4ecf0, CHROME).add(fcyl(0.55, 0.6, 6, 0.6, 0.3), M(4.6, 2, 5.1, R90), 0xe4ecf0, CHROME)
      .add(fbox(3.4, 1.4, 1.2, 0.3), M(0, 1.6, 5.2), 0x2a2e30, RUBBER);
    this.root.add(solidMesh(st, base, { wear: 0.6 }));
    const fr = new Mold()
      .add(fbox(1.3, CH, 7.4, 0.25), M(-CW / 2 - 0.4, 3.6 + CH / 2, 0), (_x, _y, _z, nx) => (nx < -0.3 ? 0xd0d8dc : 0x7a8488), STEEL)
      .add(fbox(1.3, CH, 7.4, 0.25), M(CW / 2 + 0.4, 3.6 + CH / 2, 0), (_x, _y, _z, nx) => (nx > 0.3 ? 0x6a7478 : 0xb8c2c6), STEEL)
      .add(fbox(CW, CH, 0.8, 0.2), M(0, 3.6 + CH / 2, -3.4), (x, y) => ((Math.round(y * 0.7) & 1) ? 0x9aa8ac : 0xb4c0c2), STEEL)
      .add(fbox(CW + 2.4, 2.4, 8.4, 0.35), M(0, 3.6 + CH + 0.8, 0), (_x, _y, _z, _nx, ny) => (ny > 0.5 ? 0xf6d070 : 0xb08a3a), BRASS)
      .add(fbox(2.2, 1.2, 3, 0.3), M(-2, 3.6 + CH + 2.4, 0.6), 0xc89a3a, BRASS).add(fbox(2.2, 1.2, 3, 0.3), M(2, 3.6 + CH + 2.4, 0.6), 0xc89a3a, BRASS)
      .add(fbox(CW + 2.4, 1.6, 8.4, 0.35), M(0, 4.2, 0), (_x, _y, _z, _nx, ny) => (ny > 0.5 ? 0xf6d070 : 0xb08a3a), BRASS);
    for (const sx of [-1, 1]) for (const yy of [6, 3.6 + CH / 2, 3.6 + CH - 2]) fr.add(fcyl(0.45, 0.5, 6, 0.5, 0.3), M(sx * (CW / 2 + 0.4), yy, 3.9, R90), 0xf0f4f6, CHROME);
    for (let i = 0; i < 9; i++) fr.add(fbox(0.9, 0.3, 0.3, 0.1), M(CW / 2 + 1.25, 7 + i * 2.9, 2.6), i % 3 === 0 ? 0x1a1612 : 0x5a5248, PLASTIC);
    this.mag.add(solidMesh(st, fr, { wear: 0.5 }));
    const glass = new THREE.Mesh(new Mold().add(fbox(CW - 0.2, CH - 0.4, 6.6, 0.2), M(0, 3.6 + CH / 2, 0.1), 0xffffff, GLASS).build(), st.surf('glass', { alpha: 0.08, color: 0xe6f2f2 }));
    glass.renderOrder = 4; this.mag.add(glass);
    // the rounds: glossy granules in a double stack
    this.roundMat = st.solid({ wear: 0.15 });
    const rg = new Mold().add(ball(RR, 1), M(0, 0, 0), (_x, _y, _z, nx, ny) => (ny > 0.45 && nx < 0.1 ? 0xfff6d8 : ny < -0.4 ? 0xb87818 : 0xffc23a), PLASTIC)
      .add(fcyl(0.75, 0.5, 6, 0.75, 0.2), M(0, 0, RR - 0.1, R90), 0xd88a20, BRASS).build();
    this.rounds = [];
    for (let i = 0; i < VIS; i++) { const m = new THREE.Mesh(rg, this.roundMat); m.frustumCulled = false; m.position.set(i % 2 ? 1.25 : -1.25, 0, 0.4); this.mag.add(m); this.rounds.push(m); }
    // spring and follower
    this.spring = new THREE.Group(); this.mag.add(this.spring);
    const sp = new Mold(); for (let i = 0; i < 8; i++) sp.add(fring(2.6, 0.28, 8, 4), M(0, i / 7, 0.2, R90, 0, i * 0.4), 0xd0d8dc, CHROME);
    this.springM = solidMesh(st, sp, { wear: 0.2 }); this.spring.add(this.springM);
    this.follower = solidMesh(st, new Mold().add(fbox(CW - 1, 0.9, 5.8, 0.2), M(0, 0, 0.2), 0x2e3438, PLASTIC), { wear: 0.3 }); this.mag.add(this.follower);
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(14, CH + 8, 12), new THREE.MeshBasicMaterial()); this.hit.position.set(0, CH / 2 + 3, 0); this.hit.visible = false; this.root.add(this.hit);
    this.t = 0; this.shown = VIS; this.kickV = 0; this.kickY = 0; this.out = 0; this.pops = Array.from({ length: 8 }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, t: 0, r: 0 })); this.v = new THREE.Vector3();
  }
  /** a shot: the top round flies out of the feed lips */
  fire() {
    this.kickV -= 9; const p = this.pops.find((q) => !q.on); if (!p) return;
    Object.assign(p, { on: true, x: (Math.random() - 0.5) * 2, y: 3.6 + CH + 3, vx: 6 + Math.random() * 10, vy: 16 + Math.random() * 10, t: 0.6, r: Math.random() * 6 });
  }
  /** I: { mag, magMax, reloading, reloadP, color } */
  upd(dt, I) {
    this.t += dt;
    const max = Math.max(1, I.magMax | 0), vis = Math.min(VIS, max);
    let n = max <= VIS ? clamp(I.mag | 0, 0, vis) : Math.ceil(clamp(I.mag / max, 0, 1) * vis);
    // reload: the cartridge lifts out (tilting), comes back full
    let o = 0;
    if (I.reloading) { const a = clamp(I.reloadP, 0, 1); o = Math.sin(Math.min(1, a / 0.85) * Math.PI); if (a > 0.5) n = vis; }
    this.out += (o - this.out) * Math.min(1, dt * 14);
    this.kickV += (-this.kickY * 260 - this.kickV * 16) * dt; this.kickY += this.kickV * dt;
    this.mag.position.set(this.out * 3, this.out * 10 + this.kickY * 0.08, this.out * 2); this.mag.rotation.z = -this.out * 0.32;
    const bot = 5.6, stackTop = bot + RR + (vis - 1) * STEP;
    for (let i = 0; i < VIS; i++) {
      const r = this.rounds[i], on = i < vis && i >= vis - n; r.visible = on;
      r.position.y = stackTop - (vis - 1 - i) * STEP; r.rotation.y = Math.sin(this.t * 0.8 + i) * 0.2;
    }
    // the follower rides under the lowest round, the spring stretches under it
    const fy = n ? stackTop - (n - 1) * STEP - RR - 0.6 : bot + (vis - 1) * STEP * 0.98;
    this.follower.position.y = fy; this.spring.position.y = bot - 1.2; this.spring.scale.y = Math.max(0.3, fy - bot + 0.6);
    for (const p of this.pops) if (p.on) { p.t -= dt; p.vy -= 70 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += dt * 14; if (p.t <= 0) p.on = false; }
  }
  cubes(C) {
    const v = this.v;
    for (const p of this.pops) if (p.on) {
      v.set(p.x, p.y, 2); this.mag.localToWorld(v); C.mesh.parent?.worldToLocal(v);
      C.put(v.x, v.y, v.z, 1.5, 1.5, 1.5, p.r, 0xffc23a, Math.min(1, p.t * 3));
    }
  }
}
