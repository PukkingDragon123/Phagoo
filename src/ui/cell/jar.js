import { mix, shade } from "./pix.js";
const JAR_W = 44, JAR_H = 76;
const CX = 22, TOP = 13, BOT = 71, HW = 16;
const IH = BOT - TOP - 2;
class Jar {
  acid = 0.22;
  acidShown = 0.22;
  sed = 0.1;
  sedShown = 0.1;
  sedCol = 9071162;
  chunks = [];
  parts = [];
  cracks = [];
  lidY = 0;
  lidV = 0;
  t = 0;
  shake = 0;
  stream = 0;
  streamC = 10146032;
  swirl = 0;
  swirlC = 10146032;
  vomitT = -1;
  inflam = 0;
  gurgle = 6;
  /** recent eating fills the jar until it settles (0..1 of the jar) */
  recent = 0;
  constructor() {
    for (let i = 0; i < 40; i++) this.chunks.push({ x: 0, y: 0, vx: 0, vy: 0, r: 0, c: 0, wet: false, spin: 0, on: false });
    for (let i = 0; i < 90; i++) this.parts.push({ x: 0, y: 0, vx: 0, vy: 0, life: 0, c: 0, out: false, on: false });
  }
  /** how full the jar is (acid + murk + undissolved food), 0..1+ */
  get fill() {
    let v = 0;
    for (const c of this.chunks) if (c.on) v += c.r * c.r * 3.14 / (HW * 2 * IH);
    return this.acidShown + this.sedShown + v * 1.6 + this.recent * 0.4;
  }
  canEat() {
    return this.fill < 0.93 && this.vomitT < 0;
  }
  get poisoned() {
    return this.cracks.length > 0;
  }
  /** a bite goes in: a few chunks of its colour drop through the lid */
  bite(c, size, bad) {
    const n = 1 + Math.round(size * 2.5);
    for (let i = 0; i < n; i++) this.addChunk(CX + (Math.random() - 0.5) * 8, TOP - 4 - i * 2, (Math.random() - 0.5) * 12, 10 + Math.random() * 8, 1.4 + Math.random() * 1.4 * size + size, mix(c, 16777215, Math.random() * 0.15));
    this.lidV -= 30;
    this.recent = Math.min(0.5, this.recent + 0.035 * (0.6 + size));
    this.sedCol = mix(this.sedCol, shade(c, 0.6), 0.25);
    if (bad) this.crack();
  }
  gulp(c) {
    this.stream = 0.4;
    this.streamC = c;
    this.swirl = 1;
    this.swirlC = c;
    this.lidV -= 18;
    this.recent = Math.min(0.5, this.recent + 0.02);
  }
  pill(c) {
    this.addChunk(CX, TOP - 3, 0, 14, 1, c);
    this.lidV -= 12;
  }
  crack() {
    if (this.cracks.length >= 5) return;
    const side = Math.random() < 0.5 ? -1 : 1;
    let x = CX + side * (HW - 1), y = TOP + 8 + Math.random() * (IH - 16);
    const pts = [x, y];
    const n = 4 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      x -= side * (1 + Math.random() * 2.2);
      y += (Math.random() - 0.5) * 5;
      pts.push(x, y);
    }
    this.cracks.push({ pts, born: this.t });
    this.shake = 0.4;
  }
  poke() {
    this.shake = 0.3;
    this.lidV -= 14;
  }
  vomit() {
    if (this.vomitT < 0) {
      this.vomitT = 0;
      this.lidV -= 90;
      this.shake = 1.2;
    }
  }
  addChunk(x, y, vx, vy, r, c) {
    for (const k of this.chunks) if (!k.on) {
      k.on = true;
      k.x = x;
      k.y = y;
      k.vx = vx;
      k.vy = vy;
      k.r = r;
      k.c = c;
      k.wet = false;
      k.spin = Math.random() * 6;
      return;
    }
  }
  part(x, y, vx, vy, life, c, out = false) {
    for (const q of this.parts) if (!q.on) {
      q.on = true;
      q.x = x;
      q.y = y;
      q.vx = vx;
      q.vy = vy;
      q.life = life;
      q.c = c;
      q.out = out;
      return;
    }
  }
  surfaceY() {
    return BOT - 1 - (this.acidShown + this.sedShown) * IH;
  }
  /** returns 'gurgle' when an empty stomach complains (the HUD plays it) */
  update(dt, p) {
    const b = p.body;
    this.t += dt;
    let ev = null;
    let gut = 0;
    for (const inj of b.parts.torso_l?.injuries || []) if (inj.type !== "bruise") gut += 0.15 * (1 - inj.heal);
    this.inflam = Math.min(1, b.sickness / 85 + gut + (b.drunk > 40 ? (b.drunk - 40) / 150 : 0) + (b.mind?.hangover > 0 ? 0.12 : 0));
    this.acid = 0.2 + this.inflam * 0.5;
    this.sed = Math.max(0, Math.min(0.42, (1 - b.hunger / 100) * 0.3 + b.stuffed / 100 * 0.18));
    this.recent = Math.max(0, this.recent - dt * 6e-3);
    if (this.vomitT >= 0) {
      this.vomitT += dt;
      const k = Math.min(1, dt * 4);
      this.sedShown += (0 - this.sedShown) * k;
      this.recent = 0;
      if (this.vomitT < 0.9) for (let i = 0; i < 3; i++) this.part(CX + (Math.random() - 0.5) * 10, TOP - 2, (Math.random() - 0.5) * 50, -40 - Math.random() * 50, 0.9, mix(this.sedCol, 11055152, Math.random() * 0.5), true);
      for (const c of this.chunks) if (c.on && this.vomitT < 0.4) {
        c.vy = -60 - Math.random() * 40;
        c.vx = (Math.random() - 0.5) * 50;
      }
      if (this.vomitT > 1.6) this.vomitT = -1;
    } else {
      this.sedShown += (this.sed - this.sedShown) * Math.min(1, dt * 0.6);
    }
    this.acidShown += (this.acid - this.acidShown) * Math.min(1, dt * 0.8);
    if (this.cracks.length && b.sickness < 6 && this.t - this.cracks[0].born > 20) this.cracks.shift();
    const surf = this.surfaceY();
    const strength = 0.05 + this.acidShown * 0.12 + this.inflam * 0.05;
    for (const c of this.chunks) {
      if (!c.on) continue;
      c.spin += dt * 2;
      if (c.y < surf) {
        c.vy += 90 * dt;
      } else {
        if (!c.wet) {
          c.wet = true;
          c.vy *= 0.2;
          for (let i = 0; i < 4; i++) this.part(c.x, surf - 1, (Math.random() - 0.5) * 30, -20 - Math.random() * 25, 0.5, this.acidCol());
        }
        c.vy += (6 - c.vy * 2.5) * dt;
        c.vx += Math.sin(this.t * 2 + c.spin) * 4 * dt;
        c.r -= strength * dt;
        if (Math.random() < dt * (2 + c.r)) this.part(c.x + (Math.random() - 0.5) * c.r * 2, c.y, (Math.random() - 0.5) * 4, -8 - Math.random() * 8, 2, 15794096);
        if (c.r < 0.6) {
          c.on = false;
          continue;
        }
      }
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= 0.98;
      const floor = BOT - 1 - this.sedShown * IH * 0.85 - c.r;
      if (c.y > floor) {
        c.y = floor;
        c.vy = 0;
      }
      const lim = HW - 2 - c.r;
      if (c.x < CX - lim) {
        c.x = CX - lim;
        c.vx = Math.abs(c.vx) * 0.4;
      }
      if (c.x > CX + lim) {
        c.x = CX + lim;
        c.vx = -Math.abs(c.vx) * 0.4;
      }
      if (this.vomitT >= 0 && c.y < -10) c.on = false;
    }
    const starving = b.hunger > 70;
    const fizz = 1.2 + this.inflam * 5 + (starving ? 4 : 0);
    if (Math.random() < dt * fizz) this.part(CX + (Math.random() - 0.5) * (HW * 2 - 6), BOT - 2, 0, -6 - Math.random() * 10, 3, 15794096);
    if (starving) {
      this.gurgle -= dt;
      if (this.gurgle <= 0) {
        this.gurgle = 7 + Math.random() * 9;
        this.shake = 0.5;
        ev = "gurgle";
      }
    }
    for (const q of this.parts) {
      if (!q.on) continue;
      q.life -= dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      if (q.out) q.vy += 120 * dt;
      else if (q.y < surf && q.vy < 0 && q.c === 15794096) q.life = 0;
      else if (q.vy > -30 && q.c !== 15794096) q.vy += 90 * dt;
      if (q.life <= 0 || q.y > JAR_H + 2) q.on = false;
    }
    this.lidV += (-this.lidY * 220 - this.lidV * 12) * dt;
    this.lidY += this.lidV * dt;
    this.shake = Math.max(0, this.shake - dt);
    this.stream = Math.max(0, this.stream - dt);
    this.swirl = Math.max(0, this.swirl - dt * 0.4);
    return ev;
  }
  acidCol() {
    let c = mix(11852840, 14715434, this.inflam);
    if (this.swirl > 0) c = mix(c, this.swirlC, this.swirl * 0.5);
    return c;
  }
}
export {
  BOT,
  CX,
  HW,
  IH,
  JAR_H,
  JAR_W,
  Jar,
  TOP
};
