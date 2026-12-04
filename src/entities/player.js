// PHAGOO: buoyant swimming, elastic punches, charge punch, shield, spin push, engulf & digest, mutations.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { CellModel } from './cellModel.js';
import { input } from '../core/input.js';
import { engine } from '../core/engine.js';
import { particles } from '../gfx/particles.js';
import { shockwave, glowBall } from '../gfx/fx.js';
import { cellMaterial } from '../gfx/materials.js';
import { clamp, damp, ease, rand, TAU, angDiff, lerp } from '../core/math.js';
import { S, stats, bus, addExp, addGlucose, addMats, addMutation, trophy } from '../game/state.js';
import { ENEMIES, MUTATIONS } from '../game/data.js';
import { applyLook, updateLook } from './look.js';
import { Gun, gunArmed } from '../game/gun.js';
const DIGEST_TINT = new THREE.Color(0xd8ffb8);

const BASE_R = 0.55;
export class Player extends Entity {
  constructor(game, x, y) {
    super(game, x, y, BASE_R);
    this.team = 'player'; this.drag = 3.4; this.flowK = 0.55; this.bounce = 0.35; this.mass = 1;
    this.model = new CellModel({ R: BASE_R, face: { teeth: true, eyeSize: 1.05 }, scene: game.scene, opacity: 0.88, core: 0.45 });
    this.obj.add(this.model.root); game.scene.add(this.obj);
    this.st = stats(); this.hp = S.hp ?? 100; this.maxHp = this.st.maxHp;
    this.aim = [1, 0]; this.aimW = [x + 1, y]; this.control = true; this.moveDir = [0, 0];
    this.punch = null; this.combo = 0; this.comboT = 0; this.charge = 0; this.charging = false;
    this.shield = { val: this.st.shieldMax, up: false, upT: 0, broken: false, delay: 0 };
    this.spinC = 0; this.spinning = false; this.spinCd = 0; this.spinFx = 0; this.dashT = 0;
    this.engulf = null; this.stomach = []; this.stun = 0; this.poison = 0; this.bulkT = 0; this.drillT = 0; this.cycloneT = 0;
    this.cds = {}; this.hurtT = 0; this.dead = false; this.lastHitT = 99; this.speedMul = 1; this.talkTarget = null; this.forceMove = null;
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7, 0, TAU, 0, 0.75), cellMaterial({ color: 0xe8f6ff, sheen: 0x9fd8ff, opacity: 0.7, core: 0.35, wobble: 0.02 }));
    this.shieldMesh.material.side = THREE.DoubleSide; this.shieldMesh.renderOrder = 7; this.shieldMesh.visible = false; this.model.root.add(this.shieldMesh);
    this.shieldMesh.material.userData.u.uGlowC.value.set(0x7fd4ff);
    this.applySize();
    this.unsub = [bus.on('stats', () => this.refreshStats()), bus.on('node', () => { this.refreshStats(); applyLook(this.model); }), bus.on('equip', () => { this.refreshStats(); applyLook(this.model); })];
    applyLook(this.model); if (S.flags.cape) this.model.addCape(); if (S.flags.intro) { this.model.addHat('heli'); this.model.propBroken = true; }
    this.hoverSelf = false; this.loadoutMsgT = -9; this.gun = new Gun(this); // player.gun: see game/gun.js (contract fields + bus events)
  }
  refreshStats() { const pct = this.hp / this.maxHp; this.st = stats(); this.maxHp = this.st.maxHp; this.hp = clamp(pct * this.maxHp, 0, this.maxHp); this.applySize(); }
  applySize() {
    const R = BASE_R * this.st.size; this.r = R * 0.95; this.model.R = R; this.model.bodyScale.scale.setScalar(R);
    (this.model.arms || []).forEach((a) => { a.handScale = (R / 0.55) * this.st.fist; });
  }
  get R() { return this.model.R; }
  get hpPct() { return this.hp / this.maxHp; }
  // ---- main update ----
  update(dt) {
    if (this.dead) { this.model.update(dt, {}); this.sync(); return; }
    const st = this.st, m = this.model;
    this.lastHitT += dt; this.iframes = Math.max(0, this.iframes - dt); this.stun = Math.max(0, this.stun - dt); this.spinCd = Math.max(0, this.spinCd - dt);
    for (const k in this.cds) this.cds[k] = Math.max(0, this.cds[k] - dt);
    // aim
    const mw = this.game.mouseWorld();
    let ax = mw.x - this.x, ay = mw.y - this.y; const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
    if (this.control && !this.stun && !this.game.loadoutOpen) { this.aim[0] = ax; this.aim[1] = ay; this.aimW[0] = mw.x; this.aimW[1] = mw.y; }
    const ctrl = this.control && this.stun <= 0 && !this.dead && !this.game.loadoutOpen;
    // move
    let [mx, my] = ctrl ? input.axis() : [0, 0];
    if (this.forceMove) { mx = this.forceMove[0]; my = this.forceMove[1]; }
    this.moveDir = [mx, my];
    const fast = ctrl && input.key('ShiftLeft') || input.key('ShiftRight');
    let speed = 6.4 * st.speed * (fast && ctrl ? 1.6 * (1 + st.sprint) : 1) * this.speedMul * (this.boostT > 0 ? 1.35 : 1) * (this.slowT > 0 ? 0.65 : 1);
    if (this.shield.up) speed *= 0.55; if (this.charging) speed *= 0.6; if (this.engulf) speed *= 0.35; if (this.poison > 0) speed *= 0.85;
    const acc = 30;
    if (this.dashT <= 0 && this.drillT <= 0) {
      this.vx += (mx * speed - this.vx) * Math.min(1, acc * dt / Math.max(1, speed * 0.25)) * (mx || my ? 1 : 0.15);
      this.vy += (my * speed - this.vy) * Math.min(1, acc * dt / Math.max(1, speed * 0.25)) * (mx || my ? 1 : 0.15);
      this.vy += Math.sin(engine.time * 1.8) * 0.15 * dt; // buoyant bob
    }
    this.dashT = Math.max(0, this.dashT - dt);
    this.flowK = 0.55 * (1 - st.currentRes) * (this.shield.up ? 0.6 : 1);
    if (fast && (mx || my) && Math.random() < dt * 22) particles.spawn('bubble', { x: this.x - mx * this.R, y: this.y - my * this.R, z: rand(-0.3, 0.3), vx: -mx * 2, vy: -my * 2 + 0.5, life: 0.8, size: 0.25, size1: 0.12, alpha: 0.8 });
    if (this.game.swimLoop) this.game.swimLoop.setParam(clamp(Math.hypot(this.vx, this.vy) / 10));
    // combat inputs
    const selfClick = this.loadoutInput(ctrl, mw);
    if (ctrl && !this.engulf) this.combatInput(dt, selfClick); else { this.charging = false; this.spinning = false; }
    if (!ctrl) { this.shield.up = false; }
    this.gunInput(dt, ctrl, selfClick);
    this.updatePunch(dt);
    this.updateShield(dt);
    this.updateEngulf(dt);
    this.updateDigest(dt);
    this.updateStatus(dt);
    this.physics(dt);
    // model drive
    const arms = this.armTargets(dt);
    m.aim?.(this.aim[0], this.aim[1]);
    m.update(dt, { vx: this.vx, vy: this.vy, aimX: this.aim[0], aimY: this.aim[1], arms, lockAng: this.charging || this.spinning }); updateLook(m, dt, Math.hypot(this.vx, this.vy));
    this.updateFace();
    this.sync();
  }
  // ---- loadout: KeyL or clicking ON yourself (out of combat) opens the loadout screen; that click never fires ----
  enemyNear(d = 9) { for (const e of this.game.entities) if (e.alive && e.team === 'enemy' && !e.weakened && !e.cutsceneOnly && (e.dmg ?? 1) > 0 && Math.hypot(e.x - this.x, e.y - this.y) < d + (e.r || 0)) return true; return false; }
  loadoutInput(ctrl, mw) {
    const g = this.game, over = Math.hypot(mw.x - this.x, mw.y - this.y) < this.R * 1.3;
    const can = ctrl && !this.engulf && !g.cutscene && !g.busy && !g.transitioning && gunArmed(), calm = can && !this.enemyNear(9);
    this.hoverSelf = over && calm;
    const click = ctrl && input.lmbHit && over && !input.mouse.ui, key = ctrl && input.hit('KeyL');
    if ((click || key) && can) {
      if (calm) { bus.emit('loadout:open'); this.charging = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; }
      else if (engine.time - this.loadoutMsgT > 1) { this.loadoutMsgT = engine.time; g.floatText(this.x, this.y + this.R + 0.9, '...IN COMBAT', '#ff9a7a'); g.sfx('ui_error'); }
    }
    return click;
  }
  // ---- gun: LMB fire (hold = auto) · R reload · X / wheel swap. Not while shielding / spinning / engulfing / drilling / charging a punch ----
  gunInput(dt, ctrl, selfClick) {
    const G = this.gun; if (!G) return;
    const gctrl = ctrl && !this.engulf, busy = this.shield.up || this.spinning || this.charging || !!this.engulf || this.drillT > 0 || this.dashT > 0.12;
    if (selfClick) G.blockTrig = true;
    G.update(dt, { ctrl: gctrl, canFire: gctrl && !busy, press: gctrl && input.lmbHit && !input.mouse.ui && !selfClick, held: input.lmb, swap: gctrl && input.hit('KeyX'), wheel: gctrl && input.mouse.wheel !== 0, reload: gctrl && input.hit('KeyR'), pauseReload: !ctrl || !!this.engulf || this.spinning || this.drillT > 0 });
  }
  combatInput(dt, selfClick) {
    const st = this.st, bulk = this.bulkT > 0;
    // shield (hold F)
    const wantShield = input.key('KeyF') && !this.shield.broken && !this.punch;
    if (wantShield && !this.shield.up) { this.shield.upT = 0; this.game.sfx('shield_up'); }
    this.shield.up = wantShield; if (this.shield.up) this.shield.upT += dt;
    if (this.shield.up) return;
    // punches: RMB (tap = jab, hold = charge). Unarmed (kid PHAGOO, before the gym hands out guns) LMB still jabs too.
    if (!this.gun?.armed && input.lmb && !selfClick && !input.mouse.ui && !this.punch && !this.charging && !this.spinning) this.startPunch();
    // charge punch
    if (input.rmb && !this.punch && !this.spinning) {
      if (!this.charging) { this.charging = true; this.charge = 0; this.chargeLoop = this.game.loop('charge'); }
      this.charge = Math.min(1, this.charge + dt * st.charge / 0.85);
      this.chargeLoop?.setParam(this.charge);
      if (Math.random() < dt * 30 * this.charge) { const a = rand(0, TAU), d = rand(1, 1.8); const fx = this.x + this.aim[0] * this.R, fy = this.y + this.aim[1] * this.R; particles.spawn('sparkle', { x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, vx: -Math.cos(a) * d * 5, vy: -Math.sin(a) * d * 5, life: 0.2, size: 0.3, add: true, drag: 0 }); }
      if (this.charge >= 1 && Math.random() < dt * 8) engine.shake(0.05);
      this.model.squash(-dt * 2.5 * this.charge, Math.atan2(this.aim[1], this.aim[0]));
    } else if (this.charging) { this.charging = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; if (this.charge > 0.15) this.startPunch(this.charge); else this.startPunch(); }
    // spin push
    if (input.key('Space') && !bulk && this.spinCd <= 0 && !this.punch) {
      if (!this.spinning) { this.spinning = true; this.spinC = 0; }
      this.spinC = Math.min(1, this.spinC + dt * st.spin / 0.6);
      this.model.spinA += dt * (5 + this.spinC * 28);
      if (Math.random() < dt * 25) { const a = rand(0, TAU); particles.spawn('bubble', { x: this.x + Math.cos(a) * this.R * 1.4, y: this.y + Math.sin(a) * this.R * 1.4, vx: -Math.sin(a) * 6, vy: Math.cos(a) * 6, life: 0.4, size: 0.2 }); }
    } else if (this.spinning) { this.spinning = false; this.releaseSpin(); }
    else if (input.hit('Space') && bulk) { this.game.floatText(this.x, this.y + 1.2, 'Too swole to spin!', '#ffd36b'); this.game.sfx('ui_error'); }
    // engulf
    if (input.hit('KeyE')) this.tryEngulf();
    // abilities
    const keys = [['KeyQ', 0], ['Digit1', 0], ['Digit2', 1], ['Digit3', 2]];
    for (const [k, i] of keys) if (input.hit(k)) this.useAbility(i);
  }
  // ---- punches ----
  startPunch(charge = 0) {
    const st = this.st, heavy = charge > 0;
    this.combo = this.comboT > 0 ? (this.combo + 1) % 4 : 0; this.comboT = 0.5;
    const arm = heavy ? 1 : this.combo % 2;
    const bulkMul = this.bulkT > 0 ? 1.5 : 1;
    const reach = heavy ? (2.4 + 5.4 * charge) * st.reach : (1.55 + this.R * 1.1) * st.reach * (this.bulkT > 0 ? 1.2 : 1);
    const dur = heavy ? 0.3 + 0.22 * charge : 0.25 / st.punchRate;
    const dmg = (heavy ? 16 + 40 * charge : this.combo === 3 ? 15 : 10) * st.dmg * bulkMul;
    this.punch = { t: 0, dur, arm, reach, dir: [this.aim[0], this.aim[1]], dmg, heavy, charge, hitId: Symbol('p'), double: !heavy && st.chain > 0 && this.combo === 3, hit: false };
    this.vx += this.aim[0] * (heavy ? 5 + charge * 8 : 1.8); this.vy += this.aim[1] * (heavy ? 5 + charge * 8 : 1.8);
    this.game.sfx(heavy ? 'stretch' : 'punch_whoosh', { pitch: heavy ? 1 - charge * 0.3 : rand(0.9, 1.15) });
    if (heavy) { engine.rig.zoomPunch = 0.8 * charge; this.game.speedLines(0.6 * charge); this.model.squash(0.4 + charge * 0.3, Math.atan2(this.aim[1], this.aim[0])); }
    else this.model.squash(0.12, Math.atan2(this.aim[1], this.aim[0]));
  }
  updatePunch(dt) {
    this.comboT = Math.max(0, this.comboT - dt);
    const p = this.punch; if (!p) return;
    p.t += dt; const u = p.t / p.dur;
    if (u >= 1) { this.punch = null; return; }
    const ext = u < 0.34 ? ease.out(u / 0.34) : u < 0.55 ? 1 : 1 - ease.in((u - 0.55) / 0.45);
    p.ext = ext;
    if (u > 0.12 && u < 0.62) {
      const sx = this.x + p.dir[0] * this.R * 0.6, sy = this.y + p.dir[1] * this.R * 0.6;
      const fx = sx + p.dir[0] * p.reach * ext, fy = sy + p.dir[1] * p.reach * ext;
      const hits = this.game.attack(this, { x0: sx, y0: sy, x1: fx, y1: fy, r: 0.32 * this.st.fist * (this.bulkT > 0 ? 1.6 : 1) + (p.heavy ? 0.2 : 0) }, {
        id: p.hitId, dmg: p.dmg, kx: p.dir[0], ky: p.dir[1], knock: p.heavy ? 9 + 18 * p.charge : p.dmg > 12 ? 8 : 4.5, stun: p.heavy ? 0.4 + p.charge * 0.5 : 0.12,
        guardBreak: p.heavy && p.charge > 0.55 || this.st.armorBreak, type: 'punch', heavy: p.heavy, charge: p.heavy ? p.charge : 0, from: [this.x, this.y],
      });
      if (hits.length && !p.hit) {
        p.hit = true; const h = hits[0];
        const hs = p.heavy ? 0.07 + 0.1 * p.charge : p.dmg > 12 ? 0.075 : 0.05; engine.freeze(hs);
        engine.shake(p.heavy ? 0.25 + 0.35 * p.charge : 0.12);
        particles.impact(h.x, h.y, Math.atan2(p.dir[1], p.dir[0]), p.heavy ? 1.6 + p.charge : 1);
        this.game.sfx(p.heavy ? 'punch_heavy' : 'punch_hit', { pitch: rand(0.9, 1.1) });
        this.vx -= p.dir[0] * (p.heavy ? 6 : 2.5); this.vy -= p.dir[1] * (p.heavy ? 6 : 2.5);
        const arm = this.model.arms?.[p.arm]; if (arm) arm.grow = 1.45;
        if (p.heavy && this.st.shards) this.degranulate(h.x, h.y, p.dir);
        if (p.double) setTimeout(() => { for (const e of hits) if (e.alive) e.takeHit?.({ dmg: p.dmg * 0.6, kx: p.dir[0], ky: p.dir[1], knock: 3, stun: 0.1, type: 'punch', from: [this.x, this.y] }, this); particles.impact(h.x, h.y, 0, 0.7, 0xc8f0ff); this.game.sfx('punch_hit', { pitch: 1.3 }); }, 70);
      }
    }
  }
  // Degranulate node: enzyme shards spray out of a charged-punch impact
  degranulate(x, y, dir) {
    const n = this.st.shards, a0 = Math.atan2(dir[1], dir[0]); this.game.sfx('glucose_break', { pitch: 1.8, vol: 0.5 });
    for (let i = 0; i < n; i++) { const a = a0 + (i - (n - 1) / 2) * 0.55 + rand(-0.1, 0.1), sp = rand(10, 13); this.game.spawnProjectile(this, x - dir[0] * 0.3, y - dir[1] * 0.3, Math.cos(a) * sp, Math.sin(a) * sp, { dmg: 6 * this.st.dmg, kind: 'shard', r: 0.18, drag: 1.5, life: 0.7, poison: this.st.venom ? 2 : 0 }); }
  }
  releaseSpin() {
    const c = this.spinC, st = this.st; this.spinCd = 0.45;
    const r = 2 + 1.9 * c;
    this.game.attack(this, { x: this.x, y: this.y, r }, { id: Symbol('s'), dmg: (6 + 14 * c) * st.dmg, radial: true, knock: (9 + 15 * c) * (0.8 + st.spin * 0.2), stun: 0.3 + c * 0.4, type: 'spin', poison: st.spinPoison || 0, from: [this.x, this.y] });
    this.game.blastRBC(this.x, this.y, r * 1.3, 40 + 40 * c);
    shockwave(this.game.scene, this.x, this.y, 0.4, r * 1.15, 0.4, 0xe6f7ff); if (c > 0.5) shockwave(this.game.scene, this.x, this.y, 0.2, r * 0.8, 0.3, 0xffffff, 0.3);
    particles.burst('bubble', this.x, this.y, 14 + c * 14, { speed: [4, 10], life: 0.6, size: 0.3, drag: 3 });
    this.game.sfx('spin', { pitch: 1 - c * 0.2 }); this.game.sfx('shockwave', { vol: 0.5 + c * 0.5 });
    engine.shake(0.1 + c * 0.2);
    let [dx, dy] = this.moveDir; if (!dx && !dy) { dx = this.aim[0]; dy = this.aim[1]; }
    const ds = (11 + 11 * c) * st.dash; this.vx = dx * ds; this.vy = dy * ds; this.dashT = 0.18 + 0.1 * c; this.iframes = Math.max(this.iframes, 0.25 + c * 0.1);
    this.game.speedLines(0.3 + 0.4 * c); this.spinFx = 0.5;
  }
  // ---- shield ----
  updateShield(dt) {
    const s = this.shield, st = this.st, mesh = this.shieldMesh;
    if (!s.up) { s.delay -= dt; if (s.delay <= 0 && !s.broken) s.val = Math.min(st.shieldMax, s.val + st.shieldRegen * dt); if (s.broken) { s.val += st.shieldRegen * 0.6 * dt; if (s.val >= st.shieldMax * 0.5) s.broken = false; } }
    const vis = s.up; mesh.visible = vis || mesh.scale.x > 0.05;
    const k = damp(mesh.scale.x, vis ? this.R * 1.35 : 0.01, 18, dt); mesh.scale.set(k, k, k * 0.45);
    const a = Math.atan2(this.aim[1], this.aim[0]);
    mesh.position.set(this.aim[0] * this.R * 1.25, this.aim[1] * this.R * 1.25, 0.25);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(this.aim[0], this.aim[1], 0.15).normalize());
    const u = mesh.material.userData.u; const frac = s.val / st.shieldMax; u.uGlow.value = 0.25 + (1 - frac) * 0.5; u.uGlowC.value.setRGB(0.5 + (1 - frac) * 0.5, 0.83 * frac + 0.1, 1 * frac + 0.2); u.uTime.value += dt;
    const a1 = this.model.arms?.[1]; if (a1?.hand) a1.hand.visible = !vis;
    if (vis && !this.shieldLoop) this.shieldLoop = this.game.loop('shield'); if (!vis && this.shieldLoop) { this.shieldLoop.stop(0.1); this.shieldLoop = null; }
  }
  // ---- arms ----
  armTargets(dt) {
    const R = this.R, out = [null, null];
    for (const a of this.model.arms || []) a.grow = damp(a.grow ?? 1, 1, 10, dt);
    const p = this.punch;
    if (p) {
      const i = p.arm, s = i === 0 ? -1 : 1, perpX = -p.dir[1] * s * 0.25 * R, perpY = p.dir[0] * s * 0.25 * R;
      const d = R * 0.7 + p.reach * (p.ext || 0);
      out[i] = { x: p.dir[0] * d + perpX, y: p.dir[1] * d + perpY, z: 0.3, thin: (p.ext || 0) * (p.heavy ? 0.55 : 0.3), stiff: 1800, damp: 50, snap: p.heavy && p.ext > 0.9 };
    }
    if (this.charging) { const c = this.charge, j = Math.sin(engine.time * 60) * 0.04 * c; out[1] = { x: -this.aim[0] * R * (0.5 + 0.5 * c) + R * 0.6 * -this.aim[1] + j, y: -this.aim[1] * R * (0.5 + 0.5 * c) + R * 0.6 * this.aim[0] + j, z: 0.2, thin: -0.2 * c, stiff: 400 }; }
    if (this.shield.up || this.shieldMesh.scale.x > 0.2) out[1] = { x: this.aim[0] * R * 1.2, y: this.aim[1] * R * 1.2, z: 0.25, thin: -0.3, stiff: 900 };
    if (this.engulf) { const e = this.engulf.e, ex = e.x - this.x, ey = e.y - this.y, l = Math.hypot(ex, ey) || 1, px = -ey / l, py = ex / l, w = e.r * 1.1, k = 0.5 + this.engulf.meter * 0.5;
      out[0] = { x: ex + px * w * k + ex / l * e.r * 0.4, y: ey + py * w * k + ey / l * e.r * 0.4, z: 0.4, thin: 0.2, stiff: 600 }; out[1] = { x: ex - px * w * k + ex / l * e.r * 0.4, y: ey - py * w * k + ey / l * e.r * 0.4, z: 0.4, thin: 0.2, stiff: 600 }; }
    if (this.bulkT > 0 && this.flexT > 0) { out[0] = { x: -R * 1.6, y: R * 1.1, z: 0.2, thin: -0.5 }; out[1] = { x: R * 1.6, y: R * 1.1, z: 0.2, thin: -0.5 }; }
    if (this.armOverride) return this.armOverride;
    return out;
  }
  // ---- engulf & digest ----
  tryEngulf() {
    if (this.engulf) return;
    let best = null, bd = 2.6 + this.R;
    for (const e of this.game.entities) {
      if (!e.alive || e.team !== 'enemy' || !e.weakened) continue; const d = this.dist(e) - e.r; if (d < bd) { bd = d; best = e; }
    }
    if (!best) {
      const npc = this.game.nearestTalkable?.(this); if (npc) { npc.talk?.(); return; }
      const any = this.game.entities.find((e) => e.alive && e.team === 'enemy' && this.dist(e) < 3 + e.r);
      if (any) { this.game.floatText(any.x, any.y + any.r + 0.6, any.def?.inedible ? any.def.inedible : 'Weaken it first!', '#ffd36b'); this.game.sfx('ui_error'); }
      return;
    }
    if (best.def.inedible) { this.game.floatText(best.x, best.y + best.r + 0.6, best.def.inedible, '#ff8a8a'); this.game.sfx('ui_error'); return; }
    if (this.stomach.length >= this.st.stomach) { this.game.floatText(this.x, this.y + this.R + 0.8, 'Tummy full! Digesting...', '#ffd36b'); this.game.sfx('ui_error'); return; }
    this.engulf = { e: best, meter: 0.22, idle: 0 }; best.grabbed = true; best.vx = best.vy = 0;
    this.game.sfx('engulf_start'); this.model.face.set('eat'); this.game.prompt?.('mash', best);
  }
  updateEngulf(dt) {
    const g = this.engulf; if (!g) return; const e = g.e;
    if (!e.alive) { this.engulf = null; return; }
    g.idle += dt;
    if (input.hit('KeyE')) { g.meter += 0.12 * this.st.engulf * (e.variant === 'glow' ? 0.8 : 1) * (e.def.digest > 4 ? 0.8 : 1); g.idle = 0; this.game.sfx('engulf_mash', { pitch: 0.8 + g.meter * 0.6 }); this.model.squash(0.18, Math.atan2(e.y - this.y, e.x - this.x)); particles.burst('splat', e.x, e.y, 3, { speed: [1, 3], life: 0.3, size: 0.25 }); engine.shake(0.04); }
    g.meter -= dt * (0.2 + (e.def.hp > 60 ? 0.1 : 0)) * (e.struggle ?? 1);
    const ex = e.x - this.x, ey = e.y - this.y, l = Math.hypot(ex, ey) || 1, want = this.R * 0.9 + e.r * (1 - g.meter * 0.8);
    e.x = damp(e.x, this.x + (ex / l) * want, 10, dt); e.y = damp(e.y, this.y + (ey / l) * want, 10, dt);
    e.x += rand(-1, 1) * 0.03; e.y += rand(-1, 1) * 0.03; e.grabbed = true;
    if (g.meter >= 1) { this.engulf = null; if (e.onEaten) { this.game.prompt?.(null); e.grabbed = false; e.onEaten(this); return; } this.swallow(e); return; }
    if (g.meter <= 0 || g.idle > 1.3 || this.stun > 0) { e.grabbed = false; e.stunT = 0.6; e.push(ex / l * 8, ey / l * 8); this.engulf = null; this.game.floatText(e.x, e.y + e.r + 0.5, 'It got away!', '#ffb0b0'); this.model.face.set('angry', 1); this.game.prompt?.(null); }
  }
  swallow(e) {
    this.game.prompt?.(null);
    e.grabbed = false; this.game.sfx('engulf_done'); engine.freeze(0.08); engine.shake(0.2);
    particles.burst('splat', e.x, e.y, 10, { speed: [2, 6], life: 0.5, size: 0.4 });
    this.model.squash(0.5, Math.atan2(e.y - this.y, e.x - this.x));
    const mesh = e.model ?? e.obj; e.detachForStomach?.();
    this.game.removeEntity(e, true);
    if (mesh) { mesh.parent?.remove(mesh); const holder = new THREE.Group(); holder.add(mesh); mesh.position.set(0, 0, 0); const fit = 0.55 / Math.max(0.4, e.r); holder.userData.fit = fit; holder.scale.setScalar(fit / this.R * 0.55); this.model.stomach.add(holder); const ghost = (m) => { if (!m?.clone) return m; m = m.clone(); m.transparent = true; m.depthWrite = false; return m; }; mesh.traverse((o) => { if (o.material) { o.material = Array.isArray(o.material) ? o.material.map(ghost) : ghost(o.material); o.renderOrder = 2; } }); e.stomachMesh = holder; }
    const dur = (e.def.digest || 2) / this.st.digest * (e.variant === 'glow' ? 1.3 : 1);
    this.stomach.push({ e, t: 0, dur, mesh: e.stomachMesh });
    if (!this.digestLoop) this.digestLoop = this.game.loop('digest');
    this.model.face.set('yum', 0.8); S.eatCount++; trophy('first_bite'); if (S.eatCount >= 25) trophy('glutton');
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.04);
  }
  updateDigest(dt) {
    for (let i = this.stomach.length - 1; i >= 0; i--) {
      const s = this.stomach[i]; s.t += dt; const u = s.t / s.dur;
      if (s.mesh) { const f = s.mesh.userData.fit / this.R * 0.55 * (1 - u * 0.75); s.mesh.scale.setScalar(Math.max(0.01, f)); s.mesh.rotation.x += dt * 1.3; s.mesh.rotation.z += dt * 0.9; s.mesh.position.set(Math.sin(s.t * 2 + i) * 0.15, Math.cos(s.t * 1.7) * 0.12 + (i ? 0.2 : 0), -0.05); s.mesh.traverse((o) => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.opacity = 1 - u * 0.85; m.color?.lerp(DIGEST_TINT, dt * 0.5); } }); }
      if (Math.random() < dt * 9) particles.spawn('digest', { x: this.x + rand(-0.6, 0.6) * this.R, y: this.y + rand(-0.6, 0.4) * this.R, z: 0.7, vy: rand(0.3, 1), life: 0.9, size: 0.22, anim: 'life', color: s.e.variant === 'rotten' ? 0x9be070 : 0xffffff });
      if (s.e.variant === 'rotten') { this.poison = Math.max(this.poison, 0.5); }
      if (u >= 1) { this.stomach.splice(i, 1); s.mesh?.parent?.remove(s.mesh); this.finishDigest(s.e); }
    }
    if (!this.stomach.length && this.digestLoop) { this.digestLoop.stop(0.3); this.digestLoop = null; }
  }
  finishDigest(e) {
    const d = e.def, v = e.variant, mult = v === 'glow' ? 2 : v === 'rotten' ? 0.4 : 1, lines = [];
    const heal = v === 'rotten' ? -0.1 : (0.1 + (d.digest || 2) * 0.02) * this.st.eatHeal; this.hp = clamp(this.hp + this.maxHp * heal, 1, this.maxHp);
    lines.push(heal > 0 ? { icon: 'regen', text: `+${Math.round(heal * 100)}% health` } : { icon: 'poison_spit', text: `Rotten! ${Math.round(heal * 100)}% health`, bad: true });
    const exp = Math.round((d.exp || 5) * mult); addExp(exp); lines.push({ icon: 'part_nucleus', text: `+${exp} EXP` });
    const glu = addGlucose((d.glucose || 2) * mult * (1 + this.st.digestGlu)); lines.push({ icon: 'glucose', text: `+${glu} glucose` });
    const mats = {}; for (const k in d.mats || {}) mats[k] = Math.max(v === 'rotten' ? 0 : 1, Math.round(d.mats[k] * mult)); if (this.st.bonusMat && v !== 'rotten') mats.protein = (mats.protein || 0) + this.st.bonusMat; addMats(mats); for (const k in mats) if (mats[k]) lines.push({ icon: k, text: `+${mats[k]} ${k}` });
    S.size = Math.min(1.35, S.size + (d.digest || 2) * 0.003); this.refreshStats(); lines.push({ icon: 'part_membrane', text: 'Size +' });
    S.eaten[e.type] = (S.eaten[e.type] || 0) + 1;
    const ammo = this.gun?.armed ? this.gun.digestRefill(v, d.digest) : 0; if (ammo) { lines.push({ icon: 'ammo', text: `+${ammo} AMMO (antibodies)` }); this.game.floatText(this.x, this.y + this.R + 1.1, '+AMMO', '#ffd860'); this.game.sfx('ammo_pickup', { pitch: 1.15, vol: 0.6 }); }
    let mut = null; if (d.mutation && v !== 'rotten' && (v === 'glow' || Math.random() < d.mutChance || !S.mutations[d.mutation])) mut = addMutation(d.mutation);
    if (v === 'rotten') { this.poison = 3; this.game.sfx('hurt'); this.model.face.set('sick', 2); }
    else { this.model.face.set('yum', 1.2); this.game.sfx('burp', { pitch: rand(1.3, 1.6), vol: 0.5 }); }
    this.game.sfx('digest_done');
    particles.burst('sparkle', this.x, this.y, 12, { speed: [2, 5], life: 0.6, size: 0.4, add: true });
    bus.emit('digested', { e, type: e.type, def: d, variant: v, lines, mut });
  }
  // ---- abilities ----
  useAbility(i) {
    const id = S.equipped.active[i]; if (!id) { this.game.sfx('ui_error'); return; }
    if (this.cds[id] > 0) { this.game.sfx('ui_error'); return; }
    const lv = Math.max(1, S.mutations[id]?.lv ?? 1), def = MUTATIONS[id];
    const ok = this.game.abilities?.[id]?.(this, lv); if (ok === false) return;
    this.cds[id] = def.cd * (1 - this.st.cdr);
  }
  updateStatus(dt) {
    const st = this.st;
    if (this.poison > 0) { this.poison -= dt / (1 - st.poisonRes); this.hp = Math.max(1, this.hp - this.maxHp * 0.02 * dt * (1 - st.toxRes)); this.model.u.uTintC.value.set(0x8cff6a); this.model.u.uTintA.value = 0.5; if (Math.random() < dt * 6) particles.spawn('poison', { x: this.x + rand(-0.4, 0.4), y: this.y + this.R, vy: 1, life: 0.6, size: 0.3 }); }
    else this.model.u.uTintA.value = damp(this.model.u.uTintA.value, 0, 5, dt);
    if (st.regen && this.lastHitT > 3) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * st.regen * dt);
    if (st.lowRegen && this.hpPct < 0.3) { this.hp = Math.min(this.maxHp, this.hp + this.maxHp * st.lowRegen * dt); if (Math.random() < dt * 4) particles.spawn('heart', { x: this.x + rand(-0.5, 0.5), y: this.y + this.R, vy: 1, life: 0.6, size: 0.25 }); }
    this.slowT = Math.max(0, (this.slowT || 0) - dt); if (this.boostT > 0) { this.boostT -= dt; if (Math.random() < dt * 14) particles.spawn('bubble', { x: this.x + rand(-0.4, 0.4), y: this.y + rand(-0.4, 0.4), vx: -this.vx * 0.3, vy: -this.vy * 0.3 + 0.5, life: 0.5, size: 0.2 }); }
    if (this.stun > 0 && Math.random() < dt * 8) particles.spawn('dizzy', { x: this.x + Math.cos(engine.time * 6) * this.R, y: this.y + this.R * 1.4, life: 0.3, size: 0.35, add: true, anim: 'loop' });
    if (this.bulkT > 0) {
      this.bulkT -= dt; this.flexT = Math.max(0, (this.flexT || 0) - dt);
      const m = this.model; m.bulk = damp(m.bulk, 1, 6, dt);
      if (this.bulkT <= 0) this.endBulk();
    } else if (this.model.bulk > 0.001) this.model.bulk = damp(this.model.bulk, 0, 6, dt);
    const b = this.model.bulk; (this.model.arms || []).forEach((a) => { if (a.u?.uR0) { a.u.uR0.value = 0.071 * (this.R / 0.55) * (1 + b * 2.6); a.u.uR1.value = 0.061 * (this.R / 0.55) * (1 + b * 1.8); } a.handScale = (this.R / 0.55) * this.st.fist * (1 + b * 0.9); });
    this.model.bodyScale.scale.set(this.R * (1 + b * 0.22), this.R * (1 + b * 0.12), this.R * (1 + b * 0.18));
    if (this.pecs) this.pecs.visible = b > 0.05, this.pecs.scale.setScalar(Math.max(0.01, b));
  }
  endBulk() { this.game.sfx('stretch', { pitch: 1.6 }); particles.burst('smoke', this.x, this.y, 10, { speed: [1, 3], life: 0.6, size: 0.6 }); this.game.floatText(this.x, this.y + 1.2, '*deflates*', '#ffffff'); }
  updateFace() {
    const f = this.model.face; if (f.hold > 0) { f.hold -= engine.realDt; return; }
    if (this.dead) return f.set('dead');
    if (this.stun > 0) return f.set('dizzy');
    if (this.engulf) return f.set('eat');
    if (this.bulkT > 0) return f.set('flex');
    if (this.poison > 0) return f.set('sick');
    if (this.hurtT > 0) { this.hurtT -= engine.realDt; return f.set('hurt'); }
    if (this.charging) return f.set(this.charge > 0.8 ? 'angry' : 'determined');
    if (this.punch || this.spinning) return f.set('determined');
    if (this.hpPct < 0.25) return f.set('scared');
    if (this.stomach.length) return f.set('yum');
    f.set(this.game.mood || 'neutral');
  }
  // ---- damage ----
  takeHit(h, src) {
    if (this.dead || this.iframes > 0 || this.game.cutscene && !h.force) return false;
    const s = this.shield;
    if (s.up && !h.unblockable) {
      const dx = (h.from?.[0] ?? src?.x ?? this.x) - this.x, dy = (h.from?.[1] ?? src?.y ?? this.y) - this.y, l = Math.hypot(dx, dy) || 1;
      if ((dx / l) * this.aim[0] + (dy / l) * this.aim[1] > 0.3) {
        if (this.st.parry && s.upT < 0.2) { src && (src.stunT = 1.2); this.game.sfx('shield_block', { pitch: 1.5 }); particles.burst('sparkle', this.x + this.aim[0], this.y + this.aim[1], 12, { add: true, speed: [3, 8], life: 0.4 }); this.game.floatText(this.x, this.y + 1.2, 'PARRY!', '#9fe8ff'); engine.freeze(0.12); return true; }
        s.val -= h.dmg * 2.2; s.delay = 0.8; this.vx -= dx / l * 3; this.vy -= dy / l * 3;
        particles.impact(this.x + this.aim[0] * this.R * 1.3, this.y + this.aim[1] * this.R * 1.3, Math.atan2(this.aim[1], this.aim[0]), 0.8, 0x9fe8ff);
        this.game.sfx('shield_block'); engine.freeze(0.04); engine.shake(0.1); bus.emit('blocked');
        if (s.val <= 0) { s.val = 0; s.broken = true; s.up = false; this.stun = this.st.secondWind ? 0 : 1.4; if (this.st.secondWind) { this.hp = Math.min(this.maxHp, this.hp + 30); this.game.floatText(this.x, this.y + 1.8, 'SECOND WIND!', '#9fffb0'); } this.game.sfx('shield_break'); this.game.floatText(this.x, this.y + 1.3, 'SHIELD BROKEN!', '#ff6a6a'); particles.burst('shard', this.x, this.y, 16, { speed: [3, 9], life: 0.7, size: 0.35, color: 0xbfe8ff, spin: true }); engine.shake(0.4); }
        return true;
      }
    }
    let dmg = h.dmg * (1 - this.st.armor) * (this.bulkT > 0 ? 1 / 1.5 : 1);
    this.hp -= dmg; this.iframes = h.iframes ?? 0.7; this.lastHitT = 0; this.hurtT = 0.5; this.model.flash = 1;
    if (this.st.thorns && src && src !== this && src.team === 'enemy' && src.alive && src.takeHit) src.takeHit({ dmg: 5, poison: 3, type: 'poison', knock: 6, kx: src.x - this.x, ky: src.y - this.y, from: [this.x, this.y] }, this);
    const kx = h.kx ?? Math.sign(this.x - (src?.x ?? this.x)), ky = h.ky ?? 0.3, kl = Math.hypot(kx, ky) || 1;
    this.vx += (kx / kl) * (h.knock ?? 8); this.vy += (ky / kl) * (h.knock ?? 8);
    this.model.squash(-0.45, Math.atan2(ky, kx));
    if (h.poison) this.poison = Math.max(this.poison, h.poison);
    if (this.engulf && dmg > 6) { this.engulf.meter -= 0.35; }
    engine.freeze(0.07); engine.shake(0.35); this.game.sfx('hurt');
    particles.burst('splat', this.x, this.y, 8, { speed: [2, 6], life: 0.5, size: 0.4, color: 0xffd8e0 });
    this.game.damageFlash?.();
    if (this.hp <= 0) { this.hp = 0; this.die(); }
    return true;
  }
  die() {
    if (this.dead) return; this.dead = true; this.engulf = null; this.model.face.set('dead'); this.game.sfx('death'); engine.freeze(0.25); engine.shake(0.6);
    particles.burst('splat', this.x, this.y, 24, { speed: [3, 9], life: 0.8, size: 0.5 });
    this.game.onPlayerDeath?.();
  }
  revive(x, y) { this.dead = false; this.hp = this.maxHp; this.x = x; this.y = y; this.vx = this.vy = 0; this.poison = 0; this.stun = 0; this.shield.val = this.st.shieldMax; this.shield.broken = false; this.model.face.set('happy', 1.5); this.iframes = 1.5; for (const s of this.stomach) s.mesh?.parent?.remove(s.mesh); this.stomach = []; }
  dispose() { this.unsub.forEach((f) => f()); this.gun?.dispose(); this.model.dispose(); this.obj.parent?.remove(this.obj); this.digestLoop?.stop(0); this.shieldLoop?.stop(0); this.chargeLoop?.stop(0); }
}
