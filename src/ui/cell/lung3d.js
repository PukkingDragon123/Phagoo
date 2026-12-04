import * as THREE from "three";
import { PrintTex, FONT, inkText } from "./stage.js";
import { Mold, M, BRASS, PLASTIC, STEEL, CHROME, GLASS, PAINT, RUBBER, R90, solidMesh, fcyl, fbox } from "./models.js";
import { plate, face as polyFace, clipRect, flathe, frod } from "./facet.js";
import { mix, shade } from "./pix.js";
const CR = 8.4, BASE = 4.2, CAN_H = 29;
const B_MIN = 5, B_MAX = 26.5;
const CON_H = 14, FRONT = 8;
const CW = 25, CH = 13, FW = 20, FH = 9.6, MY = -CON_H / 2;
const SWEEP = 0.95;
const LUNG_FLOOR = -74;
const PLEATS = 7;
class Lung3D {
  constructor(st) {
    this.st = st;
    const r = this.root;
    r.add(this.body);
    const b = this.body;
    const base = new Mold().add(fcyl(CR + 1.6, BASE, 8, CR + 2.2, 0.2), M(0, BASE / 2, 0), (_x, y) => y > BASE - 0.8 ? 4863012 : 2759698, PLASTIC).add(fcyl(CR + 1.9, 0.9, 8, CR + 1.9, 0.2), M(0, 1.4, 0), 12619822, BRASS).add(fcyl(1.3, 4, 6, 1.3, 0.15), M(-CR - 2.4, 1.8, 2, 0, 0, R90), 10134186, STEEL).add(fcyl(1.7, 1.2, 6, 1.7, 0.3), M(-CR - 4.2, 1.8, 2, 0, 0, R90), 12619822, BRASS);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, x = Math.cos(a) * (CR + 1.2), z = Math.sin(a) * (CR + 1.2);
      base.add(frod([x, BASE - 0.5, z], [x, BASE + CAN_H + 1.5, z], 0.42, 6), null, 12107974, CHROME);
      base.add(fcyl(0.8, 0.8, 6, 0.85, 0.3), M(x, BASE + CAN_H + 3.4, z), 9080984, STEEL);
      base.add(fcyl(0.8, 0.8, 6, 0.85, 0.3), M(x, BASE + 0.1, z), 9080984, STEEL);
    }
    const capY = BASE + CAN_H;
    base.add(fcyl(CR + 1.9, 2.2, 8, CR + 1.9, 0.25), M(0, capY + 1.1, 0), (_x, _y, _z, _nx, ny) => ny > 0.5 ? 14726224 : 11041322, BRASS).add(fcyl(CR - 2, 1.4, 8, CR - 1, 0.3), M(0, capY + 2.9, 0), 13146682, BRASS).add(fcyl(1.6, 2.4, 6, 1.8, 0.2), M(0, capY + 4.6, 0), 6975090, STEEL).add(fcyl(1.1, 3.8, 6, 1.1, 0.1), M(3.6, capY + 4.4, 0), 10134186, STEEL).add(fcyl(1.4, 3.6, 6, 1.4, 0.1), M(5.6, capY + 6, 0, 0, 0, R90), 10134186, STEEL).add(fcyl(1.8, 1, 6, 1.8, 0.3), M(7.6, capY + 6, 0, 0, 0, R90), 12619822, BRASS).add(fbox(0.6, 6, 0.6, 0.2), M(-4, capY + 4.6, 0, 0, 0, -0.35), 5922402, STEEL).add(fbox(2.4, 1.6, 1.8, 0.25), M(-5.1, capY + 7.4, 0), 3817026, STEEL);
    b.add(solidMesh(st, base, { wear: 0.6 }));
    this.valveFlap.position.set(8.2, capY + 6, 0);
    this.valveFlap.add(solidMesh(st, new Mold().add(fbox(0.5, 2.6, 2.6, 0.2), M(0.25, 0, 0), 6965786, BRASS)));
    b.add(this.valveFlap);
    const prof = [[0, 0], [CR - 2.6, 0]];
    for (let i = 0; i < PLEATS; i++) {
      const y0 = i / PLEATS;
      prof.push([CR - 0.7, y0 + 0.5 / PLEATS], [CR - 3.4, y0 + 1 / PLEATS]);
    }
    prof.push([0, 1]);
    const bm = new Mold().add(flathe(prof, 8), null, 13135994, RUBBER);
    this.bellowsGeo = bm.build();
    this.bBase = this.bellowsGeo.getAttribute("position").array.slice();
    this.bCol = this.bellowsGeo.getAttribute("aCol");
    this.bellows = new THREE.Mesh(this.bellowsGeo, st.surf("rubber"));
    this.bellows.frustumCulled = false;
    this.bellows.position.y = BASE;
    b.add(this.bellows);
    this.topPlate.add(solidMesh(st, new Mold().add(fcyl(CR - 1.2, 1.1, 8, CR - 1, 0.3), M(0, 0.55, 0), (_x, _y, _z, _nx, ny) => ny > 0.5 ? 14212836 : 9081496, CHROME).add(fcyl(1.8, 1.4, 6, 2.2, 0.3), M(0, 1.6, 0), 6975090, STEEL).add(fbox(5.6, 0.7, 1, 0.3), M(0, 1.3, 0), 4869714, STEEL), { wear: 0.4 }));
    b.add(this.topPlate);
    const glass = new THREE.Mesh(new Mold().add(fcyl(CR, CAN_H, 8, CR, 0, true), M(0, BASE + CAN_H / 2, 0), 16777215, GLASS).build(), st.surf("glass", { alpha: 0.06, color: 14478566 }));
    glass.renderOrder = 4;
    b.add(glass);
    const grad = new Mold();
    for (let i = 0; i <= 6; i++) grad.add(fbox(i % 3 === 0 ? 2.2 : 1.2, 0.35, 0.2, 0.2), M(CR * 0.6 - (i % 3 === 0 ? 0.5 : 0), BASE + 3 + i * 3.9, CR * 0.78), 15262932, PAINT);
    b.add(solidMesh(st, grad));
    const face = this.face = new PrintTex(FW * 2, FH * 2, 1);
    this.paintFace();
    const con = new Mold().add(fbox(CW, CH, 2.4, 0.22), M(0, MY, FRONT + 0.6), (_x, y) => y > MY + CH / 2 - 1 ? 4861984 : 2890770, PLASTIC).add(plate(clipRect(CW - 1.4, CH - 1.4, 1.8), 0.9, 0.3, [clipRect(FW + 0.3, FH + 0.3, 1.2)]), M(0, MY, FRONT + 1.6), (_x, y) => y > MY + 2 ? 15001834 : y > MY - 2.5 ? 11055286 : 6186088, CHROME);
    for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) con.add(fcyl(0.5, 0.5, 6, 0.55, 0.3), M(sx * (CW / 2 - 1.3), MY + sy * (CH / 2 - 1.3), FRONT + 2.6, R90), 12619822, BRASS);
    con.add(fcyl(1.9, 1.2, 6, 2.2, 0.25), M(-CW / 2 - 2.7, MY + 1.5, FRONT + 0.6, R90), 12107976, CHROME).add(fbox(5.4, 8.4, 2, 0.25), M(CW / 2 + 4, MY, FRONT + 0.4), 1709586, PLASTIC).add(fbox(5.6, 0.8, 2.4, 0.3), M(CW / 2 + 4, MY + 4.2, FRONT + 0.6), 12619822, BRASS).add(fbox(5.6, 0.8, 2.4, 0.3), M(CW / 2 + 4, MY - 4.2, FRONT + 0.6), 12619822, BRASS);
    for (const sx of [-1, 1]) con.add(frod([CW / 2 + 4 + sx * 2.3, MY - 4, FRONT + 1.6], [CW / 2 + 4 + sx * 2.3, MY + 4, FRONT + 1.6], 0.25, 4), null, 12619822, BRASS);
    r.add(solidMesh(st, con, { wear: 0.5 }));
    const faceMesh = new THREE.Mesh(new Mold().add(polyFace(clipRect(FW, FH, 1.1)), null, 16777215, PAINT).build(), st.solid({ map: face.tex, wear: 0.2 }));
    faceMesh.position.set(0, MY, FRONT + 1.85);
    r.add(faceMesh);
    const ng = new Mold().add(fcyl(0.1, FH - 1.6, 4, 0.36, 0), M(0, (FH - 1.6) / 2, 0, 0, 0, 0, 1, 1, 0.45), 12066842, PAINT).add(fcyl(0.8, 0.6, 6, 0.9, 0.3), M(0, 0, 0.2, R90), 12619822, BRASS);
    this.needle = solidMesh(st, ng);
    this.needle.position.set(0, MY - FH / 2 + 0.9, FRONT + 2.1);
    r.add(this.needle);
    const cover = new THREE.Mesh(new Mold().add(polyFace(clipRect(FW + 0.3, FH + 0.3, 1.2)), null, 16777215, GLASS).build(), st.surf("glass", { alpha: 0.04, color: 15266030 }));
    cover.position.set(0, MY, FRONT + 2.5);
    cover.renderOrder = 4;
    r.add(cover);
    this.lampMat = st.solid({ wear: 0.1 });
    const lamp = new THREE.Mesh(new Mold().add(flathe([[1.6, 0], [1.65, 0.5], [1.1, 1.3], [0.55, 1.7], [0, 1.75]], 6), M(0, 0, 0, R90), 9067040, GLASS, 1).build(), this.lampMat);
    lamp.position.set(-CW / 2 - 2.7, MY + 1.5, FRONT + 1.2);
    r.add(lamp);
    this.nixie = new PrintTex(8, 12, 2);
    this.paintNixie("");
    const nix = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 5.4), new THREE.MeshBasicMaterial({ map: this.nixie.tex, transparent: true, depthWrite: false }));
    nix.position.set(CW / 2 + 4, MY, FRONT + 1.5);
    r.add(nix);
    const tube = new THREE.Mesh(new Mold().add(fcyl(2, 7.6, 6, 2, 0, true), M(CW / 2 + 4, MY, FRONT + 1.6, R90 * 0, 0, 0), 15267060, GLASS).build(), st.surf("glass", { alpha: 0.06, color: 14741226 }));
    tube.renderOrder = 4;
    r.add(tube);
    const kt = this.keyTex = new PrintTex(10, 10, 1);
    this.paintKey();
    this.key.add(new THREE.Mesh(new Mold().add(fbox(5, 5, 2.6, 0.2), null, 15260864, PLASTIC).build(), st.solid({ map: kt.tex, wear: 0.2 })));
    this.key.position.set(CR + 6, BASE + CAN_H * 0.7, 2);
    this.key.scale.setScalar(0.01);
    b.add(this.key);
    this.hit = new THREE.Mesh(new THREE.BoxGeometry(2 * CR + 6, CAN_H + 12, 18), new THREE.MeshBasicMaterial());
    this.hit.position.set(0, BASE + CAN_H / 2 + 3, 0);
    this.hit.visible = false;
    b.add(this.hit);
    this.gaugeHit = new THREE.Mesh(new THREE.BoxGeometry(CW + 14, CH + 2, 6), new THREE.MeshBasicMaterial());
    this.gaugeHit.position.set(2, MY, FRONT + 2);
    this.gaugeHit.visible = false;
    r.add(this.gaugeHit);
  }
  root = new THREE.Group();
  hit;
  gaugeHit;
  /** the moving parts: the whole pump (jiggle), the bellows (scaled), its top plate */
  body = new THREE.Group();
  bellows;
  bellowsGeo;
  bBase;
  bCol;
  topPlate = new THREE.Group();
  valveFlap = new THREE.Group();
  needle;
  lampMat;
  nixie;
  face;
  keyTex;
  key = new THREE.Group();
  colT = 0;
  lastDigit = "";
  v = new THREE.Vector3();
  h = 14;
  hv = 0;
  jx = 0;
  jvx = 0;
  flap = 0;
  lastS = 0.9;
  stall = 0;
  floorY = -70;
  /** the meter's printed card: an arc scale OUT..IN over the needle's pivot, a red zone at IN */
  paintFace() {
    const t = this.face, P = t.pix, W = FW * 2, H = FH * 2;
    const cx = W / 2 - 0.5, cy = H - 1.8 - 0.5, R = H - 4;
    P.clear();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (Math.min(x, W - 1 - x) + Math.min(y, H - 1 - y) < 2) continue;
      const e = Math.min(x, y, W - 1 - x, H - 1 - y);
      let c = (x * 7 + y * 13) % 17 === 0 ? 14997684 : 15787720;
      if (e === 0) c = 9075290;
      else if (e === 1) c = 14208170;
      if (y < 2 && x > 2 && x < W - 3) c = 16774876;
      P.set(x, y, c);
    }
    const ang = (k) => -SWEEP + k * 2 * SWEEP;
    for (let k = 0; k <= 1.0001; k += 0.01) {
      const a = ang(k), sx = Math.sin(a), sy = -Math.cos(a);
      P.set(Math.round(cx + sx * R), Math.round(cy + sy * R), 2760728);
      if (k > 0.8) P.set(Math.round(cx + sx * (R - 1)), Math.round(cy + sy * (R - 1)), 12069410);
    }
    for (let i = 0; i <= 10; i++) {
      const a = ang(i / 10), sx = Math.sin(a), sy = -Math.cos(a);
      const l = i % 5 === 0 ? 2.6 : 1.3;
      P.line(cx + sx * (R + 0.4), cy + sy * (R + 0.4), cx + sx * (R - l), cy + sy * (R - l), i > 8 ? 9050642 : 2760728);
    }
    t.commit((c) => {
      inkText(c, "OUT", 2, H - 2, 7, FONT.sign, "#2a2018", "left", "600");
      inkText(c, "IN", W - 2, H - 2, 7, FONT.sign, "#8a1a12", "right", "600");
    });
  }
  paintNixie(digit) {
    const P = this.nixie.pix;
    P.clear();
    for (let y = 1; y < 11; y++) for (let x = 1; x < 7; x++) if ((x + y) % 2 === 0) P.set(x, y, 3814964);
    this.nixie.commit(digit ? (c) => {
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) inkText(c, digit, 8 + dx, 19 + dy, 16, FONT.nixie, "#8a2a08", "center", "600");
      inkText(c, digit, 8, 19, 16, FONT.nixie, "#ffb050", "center", "600");
    } : void 0);
  }
  paintKey() {
    this.keyTex.commit((c) => inkText(c, "H", 5, 8, 9, FONT.sign, "#2a1a10", "center", "700"));
  }
  /** web fonts arrived: print the type again */
  repaintType() {
    this.paintFace();
    this.paintKey();
    this.lastDigit = "?";
  }
  update(dt, L, p, panic) {
    const t = L.t;
    const b = p.body;
    const spent = Math.max(0, 0.18 - b.endurance) / 0.18;
    this.stall += ((spent > 0.4 && !L.pumping ? 1 : 0) - this.stall) * Math.min(1, dt * 2);
    let k = L.pumping ? 0.15 + L.pos * 0.85 : Math.max(0, Math.min(1.15, (L.s - 0.3) / 0.85));
    k *= 1 - L.squeeze * 0.55;
    if (this.stall > 0.05) k = k * (1 - this.stall * 0.8) + this.stall * 0.08 * (0.5 + 0.5 * Math.sin(t * 3.1));
    if (b.dead) k = 0;
    const goal = B_MIN + k * (B_MAX - B_MIN);
    this.hv += ((goal - this.h) * 140 - this.hv * 16) * dt;
    this.h += this.hv * dt;
    if (L.strain > 0.85) this.h += (Math.random() - 0.5) * 0.6;
    this.h = Math.max(2, Math.min(B_MAX + 0.6, this.h));
    this.bellows.scale.set(1 + (1 - this.h / B_MAX) * 0.06 + L.wob * 0.05 * Math.sin(t * 31), this.h, 1 + (1 - this.h / B_MAX) * 0.06);
    this.topPlate.position.y = BASE + this.h;
    this.topPlate.rotation.z = Math.sin(t * 1.7) * 0.015 + L.wob * 0.06 * Math.sin(t * 23);
    const ds = L.s - this.lastS;
    this.lastS = L.s;
    this.flap += ((ds < -2e-3 || L.flashT > 0 ? 1 : 0) - this.flap) * Math.min(1, dt * 12);
    this.valveFlap.rotation.z = -this.flap * 0.9;
    const shake = (L.strain > 0.8 ? (L.strain - 0.8) * 2.5 : 0) + panic * 0.25 + L.wob * 0.6;
    this.jvx += (-this.jx * 300 - this.jvx * 14) * dt + (Math.random() - 0.5) * shake * 40 * dt * 60 * 0.05;
    this.jx += this.jvx * dt;
    this.body.position.set(this.jx * 0.4, Math.abs(this.jx) * 0.15, 0);
    this.colT -= dt;
    if (this.colT <= 0) {
      this.colT = 0.1;
      const strainK = Math.max(0, L.strain - 0.4) / 0.6;
      const rub = mix(mix(13135994, 15768230, strainK * 0.6), 8018526, Math.max(0, 0.75 - L.cap) * 1.6);
      const B = this.bBase, C = this.bCol.array;
      const lvl = L.stain * 0.7 + Math.sin(t * 3) * 0.01 + L.slosh * 0.02;
      for (let i = 0; i < B.length / 3; i++) {
        const x = B[i * 3], y = B[i * 3 + 1], z = B[i * 3 + 2];
        const rr = Math.hypot(x, z);
        let c = rr < CR - 2.2 ? shade(rub, 0.5) : mix(rub, 16765140, 0.12);
        if (L.stain > 0.01 && y < lvl + x * L.slosh * 0.01) c = mix(c, y > lvl - 0.05 ? 13117486 : 6949908, 0.8);
        C[i * 3] = (c >> 16 & 255) / 255;
        C[i * 3 + 1] = (c >> 8 & 255) / 255;
        C[i * 3 + 2] = (c & 255) / 255;
      }
      this.bCol.needsUpdate = true;
    }
    const nk = L.pumping ? L.pos : Math.max(0, Math.min(1, b.endurance));
    const target = SWEEP - nk * 2 * SWEEP;
    this.needle.rotation.z += (target - this.needle.rotation.z) * Math.min(1, dt * (L.pumping ? 40 : 6));
    const lit = L.flashT > 0;
    const lc = !lit ? 0 : !L.flashGood ? 16726560 : L.lastQ === "perfect" ? 8060778 : 16756784;
    const gv = this.lampMat.uniforms.uGlow.value;
    if (lit) gv.set((lc >> 16 & 255) / 255 * 1.4, (lc >> 8 & 255) / 255 * 1.4, (lc & 255) / 255 * 1.4);
    else gv.set(0.12, 0.06, 0.02);
    const digit = L.pumping && L.combo > 0 ? String(Math.min(9, L.combo)) : "";
    if (digit !== this.lastDigit) {
      this.lastDigit = digit;
      this.paintNixie(digit);
    }
    const want = !L.pumping && L.hint > 0.05 ? 1 : 0.01;
    const ks = this.key.scale.x + (want - this.key.scale.x) * Math.min(1, dt * 12);
    this.key.scale.setScalar(ks);
    this.key.position.y = BASE + CAN_H * 0.7 + (want > 0.5 ? Math.abs(Math.sin(t * 6)) * 1.2 : 0);
  }
  /** puffs of air (or blood) out of the exhaust valve */
  cubes(C, L) {
    const ex = 9, ey = BASE + CAN_H + 6;
    for (const q of L.puffs) if (q.on) {
      this.v.set(ex + (q.x - 25) * 0.6 + (2 - q.y) * 0.5, ey + (2 - q.y) * 0.8, 1);
      this.body.localToWorld(this.v);
      C.mesh.parent?.worldToLocal(this.v);
      C.put(this.v.x, this.v.y, this.v.z, 1, 1, 1, q.life * 4, q.c, Math.min(0.9, q.life * 2));
    }
  }
  /** the pump's top (stage space): where a cough blows out */
  topWorld(out) {
    out.set(9, BASE + CAN_H + 6, 1);
    return this.body.localToWorld(out);
  }
}
export {
  CON_H,
  FRONT,
  LUNG_FLOOR,
  Lung3D
};
