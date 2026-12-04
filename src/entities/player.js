// PHAGOO: buoyant swimming, elastic punches, charge punch, shield, spin push, engulf & digest, mutations
// + Hollow-Knight vitals: discrete MASKS, the DIGEST VESSEL (fills from punches > bullets, eating = big), FOCUS heal
// (hold C), tight i-frames / recoil / hit-stop on every hit, and the DASH skill (tap SHIFT, invulnerable burst).
//
// Runtime contract (UI / CONTENT read these): masks, maxMasks, vessel 0..1, focusing, focusP 0..1, dashCd (+ DASH_CD),
// dashing, phasing (dash + 'phase' skill), currentRes / pressure (current resistance), chip 0..HP_PER_MASK (crack on the
// next mask from DoT / hazards). hp / maxHp / hpPct mirror the masks (hp = masks * HP_PER_MASK - chip) for old code:
// assigning hp still works (lower = DoT cracks, >= maxHp = full heal, small raises only mend cracks).
// hurt(dmg, from, opts) and takeHit(h, src) both cost masks: 1 per hit, 2 for heavy (h.heavy or dmg >= 30), opts.masks overrides.
import * as THREE from 'three';
import { Entity } from './entity.js';
import { CellModel } from './cellModel.js';
import { input } from '../core/input.js';
import { engine } from '../core/engine.js';
import { particles } from '../gfx/particles.js';
import { shockwave, screenFlash } from '../gfx/fx.js';
import { cellMaterial } from '../gfx/materials.js';
import { clamp, damp, ease, rand, TAU, lerp } from '../core/math.js';
import { S, stats, bus, addExp, addGlucose, addMats, addMutation, trophy, hasSkill, HP_PER_MASK } from '../game/state.js';
import { MUTATIONS } from '../game/data.js';
import { applyLook, updateLook } from './look.js';
import { Gun, gunArmed } from '../game/gun.js';
const DIGEST_TINT = new THREE.Color(0xd8ffb8);

// ---- tuning ----
export const CONTROLS = { focus: 'KeyC', dash: 'ShiftLeft', focusLabel: 'C', dashLabel: 'SHIFT' };
const FOCUS_KEY = CONTROLS.focus;
export const FOCUS_COST = 1 / 3, FOCUS_T = 0.9; // vessel per mask, channel seconds
export const DASH_T = 0.18, DASH_CD = 0.55; const DASH_SPEED = 26, DASH_EXIT = 8.5;
const IFRAMES = 1.1, HITSTUN = 0.18, HEAVY_DMG = 30; // i-frames after losing a mask, recoil lock, dmg that counts as a 2-mask hit
const VESSEL = { jab: 0.07, heavy: 0.1, heavyCharge: 0.06, swallow: 0.1, digest: 0.24 };
const BASE_R = 0.55;
export class Player extends Entity {
  constructor(game, x, y) {
    super(game, x, y, BASE_R);
    this.team = 'player'; this.drag = 3.4; this.flowK = 0.55; this.bounce = 0.35; this.mass = 1;
    this.model = new CellModel({ R: BASE_R, face: { teeth: true, eyeSize: 1.05 }, scene: game.scene, opacity: 0.88, core: 0.45 });
    this.obj.add(this.model.root); game.scene.add(this.obj);
    this.st = stats(); this.maxMasks = this.st.maxMasks; this.chip = 0;
    this.masks = clamp(Math.round(S.masks ?? this.maxMasks), 1, this.maxMasks); this.vessel = clamp(S.vessel ?? 0, 0, 1);
    this.aim = [1, 0]; this.aimW = [x + 1, y]; this.control = true; this.moveDir = [0, 0];
    this.punch = null; this.combo = 0; this.comboT = 0; this.charge = 0; this.charging = false;
    this.shield = { val: this.st.shieldMax, up: false, upT: 0, broken: false, delay: 0 };
    this.spinC = 0; this.spinning = false; this.spinCd = 0; this.spinFx = 0; this.dashT = 0;
    this.engulf = null; this.stomach = []; this.stun = 0; this.poison = 0; this.bulkT = 0; this.drillT = 0; this.cycloneT = 0;
    this.cds = {}; this.hurtT = 0; this.dead = false; this.lastHitT = 99; this.speedMul = 1; this.talkTarget = null; this.forceMove = null;
    // HK vitals state
    this.focusing = false; this.focusP = 0; this.focusWant = false; this.focusHealed = 0; this.focusSpent = 0;
    this.dashing = 0; this.dashCd = 0; this.dashCdMax = DASH_CD + DASH_T; this.dashDir = [1, 0]; this.dashBuf = 0; this.phasing = false; this.ghostT = 0;
    this.hitstunT = 0; this.hurtFlick = 0; this.regenT = 0; this.lowMask = false; this.beatT = 0; this.beatK = 0; this._vis = true;
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7, 0, TAU, 0, 0.75), cellMaterial({ color: 0xe8f6ff, sheen: 0x9fd8ff, opacity: 0.7, core: 0.35, wobble: 0.02 }));
    this.shieldMesh.material.side = THREE.DoubleSide; this.shieldMesh.renderOrder = 7; this.shieldMesh.visible = false; this.model.root.add(this.shieldMesh);
    this.shieldMesh.material.userData.u.uGlowC.value.set(0x7fd4ff);
    this.ghosts = makeGhosts(game.scene);
    this.applySize();
    this.unsub = [bus.on('stats', () => this.refreshStats()), bus.on('node', () => { this.refreshStats(); applyLook(this.model); }), bus.on('equip', () => { this.refreshStats(); applyLook(this.model); }), bus.on('skill', () => this.refreshStats())];
    applyLook(this.model); if (S.flags.cape) this.model.addCape(); if (S.flags.intro) { this.model.addHat('heli'); this.model.propBroken = true; }
    this.hoverSelf = false; this.loadoutMsgT = -9; this.gun = new Gun(this); // player.gun: see game/gun.js (contract fields + bus events)
  }
  // ---- vitals: masks mirror the legacy hp scale ----
  get maxHp() { return (this.maxMasks ?? 5) * HP_PER_MASK; }
  set maxHp(v) {} // derived from masks
  get hp() { return this.masks == null ? 0 : this.masks * HP_PER_MASK - (this.chip || 0); }
  set hp(v) { if (this.masks != null) this.setHpLegacy(v); }
  get hpPct() { return this.hp / this.maxHp; }
  get currentRes() { return this.st?.currentRes ?? 0; }
  get pressure() { return hasSkill('pressure'); }
  // legacy writers (acid burn, virus drain, nurse heal, boss rewards): drops crack masks, >= max heals, small raises mend cracks only
  setHpLegacy(v, raw) {
    if (this.dead || !Number.isFinite(v)) return;
    const cur = this.hp; if (!raw && v < cur && this.st?.hazardRes) v = cur - (cur - v) * (1 - this.st.hazardRes); // Lipid Armor (mem3): hazards burn slower
    if (v >= this.maxHp - 1e-3) { if (this.masks < this.maxMasks || this.chip > 0) this.restoreMasks(); return; }
    if (v >= cur) { this.chip = Math.max(0, this.chip - (v - cur)); return; }
    const nm = Math.max(0, Math.ceil(Math.max(0, v) / HP_PER_MASK - 1e-6)); this.chip = clamp(nm * HP_PER_MASK - Math.max(0, v), 0, HP_PER_MASK - 1e-3);
    if (nm < this.masks) this.breakMasks(this.masks - nm, { chip: true });
  }
  // poison & co: creeping crack damage; non-lethal never takes the last mask
  chipDamage(amount, nonLethal = true) {
    if (this.dead || amount <= 0) return;
    if (nonLethal && this.masks <= 1) { this.chip = Math.min(HP_PER_MASK * 0.92, this.chip + amount); return; }
    this.setHpLegacy(this.hp - amount, true);
  }
  restoreMasks() { const was = this.masks; this.masks = this.maxMasks; this.chip = 0; S.masks = this.masks; if (was !== this.masks) bus.emit('mask:gain', { masks: this.masks, n: this.masks - was, full: true }); }
  gainMask(n = 1, src = 'focus') {
    if (this.dead || n <= 0) return 0; const was = this.masks; this.masks = Math.min(this.maxMasks, this.masks + n); this.chip = 0; S.masks = this.masks;
    const got = this.masks - was; if (got) bus.emit('mask:gain', { masks: this.masks, n: got, src }); return got;
  }
  gainVessel(v) {
    if (this.dead || !v) return; if (v > 0) v *= 1 + (this.st?.vesselGain || 0); // Soul Catcher (vs2)
    const was = this.vessel; this.vessel = clamp(this.vessel + v, 0, 1); S.vessel = this.vessel;
    if (v > 0 && was < 1 && this.vessel >= 1) this.game.sfx('vessel_full');
    if (v > 0 && was < FOCUS_COST && this.vessel >= FOCUS_COST && this.masks < this.maxMasks && !S.flags.hintFocus) { S.flags.hintFocus = true; this.game.hud?.hint(`Vessel charged · hold ${CONTROLS.focusLabel} to FOCUS it into a mask (stand still!)`, 6); }
  }
  // the one place masks break: feedback scales with the hit (chip cracks from DoT are quieter)
  breakMasks(n, o = {}) {
    if (n <= 0 || this.dead) return;
    const was = this.masks; this.masks = Math.max(0, this.masks - n); this.lastHitT = 0; this.regenT = 0; S.masks = this.masks;
    if (this.focusing) this.endFocus(true);
    const big = !o.chip, head = [this.x, this.y + this.R * 0.9];
    particles.burst('shard', head[0], head[1], big ? 10 + n * 6 : 6, { speed: big ? [4, 10] : [2, 6], life: 0.6, size: 0.36, color: 0xf6f4ff, spin: true, grav: -9, drag: 2 });
    particles.spawn('ring', { x: this.x, y: this.y, z: 1, life: 0.22, size: 0.5, size1: big ? 3.2 : 1.8, add: true, color: 0xffffff, alpha: 0.75 });
    this.game.sfx('mask_break', { pitch: big ? (n >= 2 ? 0.85 : 1) : 1.25, vol: big ? 1 : 0.6 });
    if (big) { engine.freeze(n >= 2 ? 0.22 : 0.14); engine.shake(n >= 2 ? 0.65 : 0.45); screenFlash(n >= 2 ? '#fff2ec' : '#ffffff', n >= 2 ? 0.42 : 0.3, 0.16); this.game.damageFlash?.(); }
    else { this.model.flash = Math.max(this.model.flash, 0.7); engine.shake(0.18); screenFlash('#ffffff', 0.12, 0.1); }
    bus.emit('mask:lost', { n: was - this.masks, masks: this.masks, chip: !!o.chip });
    if (this.masks <= 0) { this.chip = 0; this.die(); }
  }
  refreshStats() {
    const prev = this.maxMasks; this.st = stats(); this.maxMasks = this.st.maxMasks;
    if (prev != null && this.maxMasks > prev && !this.dead) this.gainMask(this.maxMasks - prev, 'grow'); // a new mask arrives whole
    this.masks = clamp(this.masks, this.dead ? 0 : 1, this.maxMasks); this.applySize();
  }
  applySize() {
    const R = BASE_R * this.st.size; this.r = R * 0.95; this.model.R = R; this.model.bodyScale.scale.setScalar(R);
    (this.model.arms || []).forEach((a) => { a.handScale = (R / 0.55) * this.st.fist; });
  }
  get R() { return this.model.R; }
  // ---- main update ----
  update(dt) {
    const raw = engine.realDt || dt;
    if (this.dead) { this.model.update(dt, {}); this.updateGhosts(dt); this.lowMaskFx(raw); this.sync(); return; }
    const st = this.st, m = this.model;
    this.lastHitT += dt; this.iframes = Math.max(0, this.iframes - dt); this.stun = Math.max(0, this.stun - dt); this.spinCd = Math.max(0, this.spinCd - dt);
    this.hitstunT = Math.max(0, this.hitstunT - dt); this.dashCd = Math.max(0, this.dashCd - dt); this.dashBuf = Math.max(0, this.dashBuf - dt);
    for (const k in this.cds) this.cds[k] = Math.max(0, this.cds[k] - dt);
    // aim
    const mw = this.game.mouseWorld();
    let ax = mw.x - this.x, ay = mw.y - this.y; const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al;
    if (this.control && !this.stun && !this.game.loadoutOpen) { this.aim[0] = ax; this.aim[1] = ay; this.aimW[0] = mw.x; this.aimW[1] = mw.y; }
    const ctrl = this.control && this.stun <= 0 && !this.dead && !this.game.loadoutOpen, act = ctrl && this.hitstunT <= 0;
    // dash (tap SHIFT, 'dash' skill) and focus (hold C) come first: both override steering
    if (ctrl) this.dashInput(act); // presses buffer even during hit-stun
    this.updateDash(dt);
    this.updateFocus(dt, act, ctrl);
    const locked = this.focusing;
    // move (SHIFT held = sprint; a SHIFT press with the dash skill dashes first, holding keeps sprinting)
    let [mx, my] = act && (!locked || st.focusMove) ? input.axis() : [0, 0]; // Drifting Focus (vs4): slow swim while focusing
    if (this.forceMove) { mx = this.forceMove[0]; my = this.forceMove[1]; }
    this.moveDir = [mx, my];
    const fast = act && !locked && (input.key('ShiftLeft') || input.key('ShiftRight'));
    let speed = 6.4 * st.speed * (fast ? 1.42 * (1 + st.sprint) : 1) * this.speedMul * (this.boostT > 0 ? 1.35 : 1) * (this.slowT > 0 ? 0.65 : 1);
    if (locked) speed *= st.focusMove || 0; if (this.shield.up) speed *= 0.55; if (this.charging) speed *= 0.6; if (this.engulf) speed *= 0.35; if (this.poison > 0) speed *= 0.85;
    const acc = 30;
    if (this.dashT <= 0 && this.drillT <= 0) {
      this.vx += (mx * speed - this.vx) * Math.min(1, acc * dt / Math.max(1, speed * 0.25)) * (mx || my ? 1 : 0.15);
      this.vy += (my * speed - this.vy) * Math.min(1, acc * dt / Math.max(1, speed * 0.25)) * (mx || my ? 1 : 0.15);
      this.vy += Math.sin(engine.time * 1.8) * 0.15 * dt; // buoyant bob
    }
    if (locked && !st.focusMove) { this.vx = damp(this.vx, 0, 9, dt); this.vy = damp(this.vy, 0, 9, dt); }
    this.dashT = Math.max(0, this.dashT - dt);
    this.flowK = 0.55 * (1 - st.currentRes) * (this.shield.up ? 0.6 : 1) * (this.dashing > 0 ? 0 : 1);
    if (fast && (mx || my) && Math.random() < dt * 22) particles.spawn('bubble', { x: this.x - mx * this.R, y: this.y - my * this.R, z: rand(-0.3, 0.3), vx: -mx * 2, vy: -my * 2 + 0.5, life: 0.8, size: 0.25, size1: 0.12, alpha: 0.8 });
    if (this.game.swimLoop) this.game.swimLoop.setParam(clamp(Math.hypot(this.vx, this.vy) / 10));
    // combat inputs
    const selfClick = this.loadoutInput(act && !locked, mw);
    if (act && !this.engulf && !locked) this.combatInput(dt, selfClick); else this.dropCombatHolds(ctrl);
    this.gunInput(dt, act, selfClick);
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
    this.updateGhosts(dt);
    this.updateFlicker(raw);
    this.lowMaskFx(raw);
    S.masks = this.masks; S.vessel = this.vessel;
    this.sync();
  }
  dropCombatHolds(ctrl) {
    if (this.charging) { this.charging = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; }
    this.spinning = false; if (!ctrl || this.focusing) this.shield.up = false;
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
  // ---- gun: LMB fire (hold = auto) · R reload. Not while shielding / spinning / engulfing / drilling / charging / focusing / dashing ----
  gunInput(dt, ctrl, selfClick) {
    const G = this.gun; if (!G) return;
    const gctrl = ctrl && !this.engulf && !this.focusing, busy = this.shield.up || this.spinning || this.charging || !!this.engulf || this.drillT > 0 || this.dashT > 0.12 || this.dashing > 0 || this.focusing;
    if (selfClick) G.blockTrig = true;
    G.update(dt, { ctrl: gctrl, canFire: gctrl && !busy, press: gctrl && input.lmbHit && !input.mouse.ui && !selfClick, held: input.lmb, reload: gctrl && input.hit('KeyR'), pauseReload: !ctrl || !!this.engulf || this.spinning || this.drillT > 0 || this.focusing });
  }
  combatInput(dt, selfClick) {
    const st = this.st, bulk = this.bulkT > 0;
    // shield (hold F)
    const wantShield = input.key('KeyF') && !this.shield.broken && !this.punch && this.dashing <= 0;
    if (wantShield && !this.shield.up) { this.shield.upT = 0; this.game.sfx('shield_up'); }
    this.shield.up = wantShield; if (this.shield.up) this.shield.upT += dt;
    if (this.shield.up) return;
    // punches: RMB (tap = jab, hold = charge). Unarmed (kid PHAGOO, before the gym hands out guns) LMB still jabs too.
    if (!this.gun?.armed && input.lmb && !selfClick && !input.mouse.ui && !this.punch && !this.charging && !this.spinning) this.startPunch();
    // charge punch (a FULL charge with the 'breaker' skill glows amber: it shatters clots & barriers)
    if (input.rmb && !this.punch && !this.spinning && this.dashing <= 0) {
      if (!this.charging) { this.charging = true; this.charge = 0; this.chargeLoop = this.game.loop('charge'); }
      this.charge = Math.min(1, this.charge + dt * st.charge / 0.85);
      this.chargeLoop?.setParam(this.charge);
      const brk = this.charge >= 1 && hasSkill('breaker');
      if (Math.random() < dt * 30 * this.charge) { const a = rand(0, TAU), d = rand(1, 1.8); const fx = this.x + this.aim[0] * this.R, fy = this.y + this.aim[1] * this.R; particles.spawn('sparkle', { x: fx + Math.cos(a) * d, y: fy + Math.sin(a) * d, vx: -Math.cos(a) * d * 5, vy: -Math.sin(a) * d * 5, life: 0.2, size: 0.3, add: true, drag: 0, color: brk ? 0xffc04a : 0xffffff }); }
      if (this.charge >= 1 && !this.fullChargeFx) { this.fullChargeFx = true; particles.spawn('ring', { x: this.x + this.aim[0] * this.R, y: this.y + this.aim[1] * this.R, z: 1, life: 0.2, size: 0.3, size1: 1.6, add: true, color: brk ? 0xffc04a : 0xffffff }); this.game.sfx('ui_tick', { pitch: brk ? 0.7 : 1.4, vol: 0.6 }); }
      if (this.charge >= 1 && Math.random() < dt * 8) engine.shake(0.05);
      this.model.squash(-dt * 2.5 * this.charge, Math.atan2(this.aim[1], this.aim[0]));
    } else if (this.charging) { this.charging = false; this.fullChargeFx = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; if (this.charge > 0.15) this.startPunch(this.charge); else this.startPunch(); }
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
  // ---- DASH (skill): tap SHIFT — 0.18s invulnerable burst, 0.55s cooldown, afterimage trail; with 'phase' you pass through germs & phase membranes ----
  dashInput(act = true) {
    if (!hasSkill('dash')) return;
    if (input.hit('ShiftLeft') || input.hit('ShiftRight')) this.dashBuf = 0.14; // small input buffer
    if (!act || this.dashBuf <= 0 || this.dashCd > 0 || this.dashing > 0) return;
    if (this.focusing || this.engulf || this.drillT > 0 || this.bulkT > 0 || this.stun > 0) return;
    this.dashBuf = 0; this.startDash();
  }
  startDash() {
    let [dx, dy] = input.axis(); if (!dx && !dy) { dx = this.aim[0]; dy = this.aim[1]; }
    const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const st = this.st, dur = DASH_T * (1 + st.dashLen); // Long Dash (fl7) / Dash Reflex (fl6)
    this.phasing = hasSkill('phase'); this.dashDir = [dx, dy]; this.dashing = dur; this.dashT = Math.max(this.dashT, dur); this.dashCdMax = DASH_CD * (1 - st.dashCd) + dur; this.dashCd = this.dashCdMax; this.dashHitId = Symbol('dh');
    this.iframes = Math.max(this.iframes, dur + (this.phasing ? 0.07 : 0.03));
    if (this.charging) { this.charging = false; this.fullChargeFx = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; }
    this.spinning = false; this.shield.up = false; this.vx = dx * DASH_SPEED; this.vy = dy * DASH_SPEED; this.ghostT = 0;
    const a = Math.atan2(dy, dx), col = this.phasing ? 0x3a3448 : 0xe8fff6;
    this.model.squash(0.55, a); this.game.sfx('dash', { pitch: this.phasing ? 0.78 : 1.22, vol: 0.9 }); if (this.phasing) this.game.sfx('membrane_tear', { pitch: 1.8, vol: 0.25 });
    particles.burst('puff', this.x - dx * this.R, this.y - dy * this.R, 5, { dir: a + Math.PI, spread: 0.7, speed: [2, 5], life: 0.4, size: 0.3, size1: 0.7, color: col, alpha: 0.7, drag: 4 });
    particles.spawn('ring', { x: this.x, y: this.y, z: 0.6, life: 0.18, size: 0.4, size1: 1.8, add: !this.phasing, color: col, alpha: 0.7 });
    this.game.speedLines(0.3); engine.shake(0.05); bus.emit('dash', { phase: this.phasing });
  }
  updateDash(dt) {
    if (this.dashing <= 0) return;
    this.dashing -= dt; const [dx, dy] = this.dashDir, a = Math.atan2(dy, dx);
    if (this.dashing > 0) {
      this.vx = dx * DASH_SPEED; this.vy = dy * DASH_SPEED; this.dashT = Math.max(this.dashT, 0.02);
      if (this.st.dashHit) { const hits = this.game.attack(this, { x: this.x, y: this.y, r: this.R + 0.25 }, { id: this.dashHitId, dmg: this.st.dashHit * this.st.dmg, kx: dx, ky: dy, knock: 7, stun: 0.3, type: 'dash', from: [this.x - dx, this.y - dy] }); if (hits.length) { engine.freeze(0.04); particles.spawn('slash', { x: hits[0].x, y: hits[0].y, z: 1.2, life: 0.16, size: 1, size1: 1.5, add: true, color: this.phasing ? 0xb8a8e8 : 0xffffff, rot: a }); this.game.sfx('punch_hit', { pitch: 1.4, vol: 0.6 }); } } // Sharp Membrane (fl8)
      this.ghostT -= dt; if (this.ghostT <= 0) { this.ghostT = 0.026; spawnGhost(this.ghosts, this.x, this.y, this.R, this.phasing); }
      if (Math.random() < dt * 40) particles.spawn('speed', { x: this.x - dx * this.R * 1.2, y: this.y - dy * this.R * 1.2 + rand(-0.3, 0.3), z: 0.3, life: 0.16, size: 0.9, size1: 0.4, rot: a, add: !this.phasing, color: this.phasing ? 0x403a52 : 0xffffff, alpha: 0.8, drag: 0 });
    } else { this.dashing = 0; this.vx = dx * DASH_EXIT; this.vy = dy * DASH_EXIT; this.phasing = false; this.model.squash(-0.2, a); }
  }
  updateGhosts(dt) { for (const g of this.ghosts) { if (!g.visible) continue; g.userData.t += dt; const u = g.userData.t / 0.22; if (u >= 1) { g.visible = false; continue; } g.material.opacity = g.userData.a * (1 - u) * (1 - u); g.scale.setScalar(g.userData.s * (1 - u * 0.25)); } }
  // ---- FOCUS: hold C — drains 1/3 vessel over ~0.9s, then restores a mask. Rooted in place; any hit or letting go wastes what was drained ----
  canFocus() { return !this.dead && !this.engulf && !this.punch && !this.charging && !this.spinning && this.dashing <= 0 && this.dashT <= 0 && this.drillT <= 0 && !this.shield.up && this.hitstunT <= 0 && this.vessel >= FOCUS_COST - 1e-4 && this.masks < this.maxMasks; }
  updateFocus(dt, act, ctrl = act) {
    const hold = ctrl && input.key(FOCUS_KEY); // a press during hit-stun is kept (focusWant) and starts once it ends
    if (!this.focusing) {
      if (ctrl && input.hit(FOCUS_KEY)) { if (this.vessel < FOCUS_COST - 1e-4 || this.masks >= this.maxMasks) this.focusDenied(); else this.focusWant = true; }
      if (!hold) this.focusWant = false;
      if (this.focusWant && act && this.canFocus()) { this.focusWant = false; this.startFocus(); }
      return;
    }
    if (!hold) { this.endFocus(false); return; }
    const T = this.focusDur(), use = Math.min(this.vessel, FOCUS_COST * dt / T, FOCUS_COST - this.focusSpent); this.vessel -= use; this.focusSpent += use; S.vessel = this.vessel;
    this.focusP = Math.min(1, this.focusP + dt / T); const p = this.focusP;
    this.focusLoop?.setParam(p);
    const u = this.model.u; if (u?.uGlow) { u.uGlow.value = 0.12 + p * 0.55; u.uGlowC.value.setHex(0xd2ffe8); }
    if (Math.random() < dt * (26 + p * 30)) { const a = rand(0, TAU), d = rand(1.5, 2.3); particles.spawn(Math.random() < 0.5 ? 'sparkle' : 'digest', { x: this.x + Math.cos(a) * d, y: this.y + Math.sin(a) * d, z: 0.9, vx: -Math.cos(a) * d * 3.4, vy: -Math.sin(a) * d * 3.4, life: 0.3, size: 0.26, add: true, drag: 0, color: 0xd8ffe8 }); }
    if (Math.random() < dt * 6) this.model.squash(0.05 + p * 0.06, Math.PI / 2);
    if (p >= 1) {
      if (this.focusSpent < FOCUS_COST - 1e-4) { this.vessel = Math.max(0, this.vessel - (FOCUS_COST - this.focusSpent)); S.vessel = this.vessel; }
      this.focusHealed += this.gainMask(this.st.focusDouble ? 2 : 1, 'focus'); this.focusP = 0; this.focusSpent = 0;
      if (this.st.focusBurst) { this.game.attack(this, { x: this.x, y: this.y, r: 2.8 }, { id: Symbol('sb'), dmg: this.st.focusBurst * this.st.dmg, radial: true, knock: 16, stun: 0.6, type: 'spin', from: [this.x, this.y] }); shockwave(this.game.scene, this.x, this.y, 0.4, 3.4, 0.45, 0xe8fff2); this.game.blastRBC(this.x, this.y, 4, 70); } // Spirit Burst (vs7)
      this.game.sfx('focus_heal'); engine.freeze(0.05); engine.shake(0.12); this.model.flash = 0.9; this.model.squash(-0.35, Math.PI / 2);
      shockwave(this.game.scene, this.x, this.y, 0.3, 2.6, 0.35, 0xd8ffe8); particles.burst('sparkle', this.x, this.y + this.R * 0.6, 14, { speed: [2, 6], life: 0.55, size: 0.4, add: true, color: 0xe8fff2 });
      particles.spawn('ring', { x: this.x, y: this.y, z: 1, life: 0.3, size: 0.6, size1: 2.6, add: true, color: 0xd8ffe8, alpha: 0.8 });
      if (!(this.vessel >= FOCUS_COST - 1e-4 && this.masks < this.maxMasks)) this.endFocus(false, true);
    }
  }
  focusDur() { const st = this.st; return FOCUS_T / (1 + (st.focusSpeed || 0)) * (st.focusDouble ? 1.6 : 1); } // Quick Focus (vs1) / Deep Focus (vs3)
  startFocus() {
    this.focusing = true; this.focusP = 0; this.focusHealed = 0; this.focusSpent = 0; this.vx *= 0.4; this.vy *= 0.4;
    this.focusLoop = this.game.loop('focus'); this.model.face.set('hurt', 0.2); bus.emit('focus:start');
  }
  endFocus(interrupted, done) {
    if (!this.focusing) return; this.focusing = false; this.focusP = 0; this.focusSpent = 0; this.focusLoop?.stop(0.12); this.focusLoop = null;
    const u = this.model.u; if (u?.uGlow) u.uGlow.value = 0;
    if (!this.focusHealed && !done) { this.game.sfx('ui_back', { pitch: 0.7, vol: 0.5 }); particles.burst('digest', this.x, this.y, 5, { speed: [1, 3], life: 0.4, size: 0.24, color: 0xd8ffe8 }); }
    bus.emit('focus:end', { healed: this.focusHealed, interrupted: !!interrupted });
  }
  focusDenied() { if (engine.time - (this._denyT ?? -9) < 0.4) return; this._denyT = engine.time; this.game.sfx('ui_error', { vol: 0.5 }); bus.emit('focus:fail', { reason: this.masks >= this.maxMasks ? 'full' : 'vessel' }); }
  // ---- punches ----
  startPunch(charge = 0) {
    const st = this.st, heavy = charge > 0;
    this.combo = this.comboT > 0 ? (this.combo + 1) % 4 : 0; this.comboT = 0.5;
    const arm = heavy ? 1 : this.combo % 2;
    const bulkMul = this.bulkT > 0 ? 1.5 : 1;
    const reach = heavy ? (2.4 + 5.4 * charge) * st.reach : (1.55 + this.R * 1.1) * st.reach * (this.bulkT > 0 ? 1.2 : 1);
    const dur = heavy ? 0.3 + 0.22 * charge : 0.25 / st.punchRate;
    const dmg = (heavy ? (16 + 40 * charge) * (1 + st.heavyDmg * charge) : this.combo === 3 ? 15 : 10) * st.dmg * bulkMul * this.rageMul();
    this.punch = { t: 0, dur, arm, reach, dir: [this.aim[0], this.aim[1]], dmg, heavy, charge, hitId: Symbol('p'), double: !heavy && st.chain > 0 && this.combo === 3, hit: false, breaker: heavy && charge >= 0.98 && hasSkill('breaker') };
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
        id: p.hitId, dmg: p.dmg, kx: p.dir[0], ky: p.dir[1], knock: p.heavy ? 9 + 18 * p.charge : p.dmg > 12 ? 8 : 4.5, stun: p.heavy ? (0.4 + p.charge * 0.5) * (1 + this.st.heavyDmg) : 0.12,
        guardBreak: p.heavy && p.charge > 0.55 || this.st.armorBreak, type: 'punch', heavy: p.heavy, charge: p.heavy ? p.charge : 0, from: [this.x, this.y], breaker: p.breaker || undefined,
      });
      if (hits.length && !p.hit) {
        p.hit = true; const h = hits[0];
        const hs = p.heavy ? 0.07 + 0.1 * p.charge : p.dmg > 12 ? 0.075 : 0.05; engine.freeze(hs);
        engine.shake(p.heavy ? 0.25 + 0.35 * p.charge : 0.12);
        particles.impact(h.x, h.y, Math.atan2(p.dir[1], p.dir[0]), p.heavy ? 1.6 + p.charge : 1, p.breaker ? 0xffc04a : 0xffffff);
        this.game.sfx(p.heavy ? 'punch_heavy' : 'punch_hit', { pitch: rand(0.9, 1.1) });
        this.vx -= p.dir[0] * (p.heavy ? 6 : 2.5); this.vy -= p.dir[1] * (p.heavy ? 6 : 2.5);
        const arm = this.model.arms?.[p.arm]; if (arm) arm.grow = 1.45;
        if (p.heavy && this.st.shards) this.degranulate(h.x, h.y, p.dir);
        if (p.heavy && p.charge >= 0.95 && this.st.punchWave) this.punchWave(h.x, h.y, p.dmg * this.st.punchWave);
        // the nail -> soul loop: landing punches on germs fills the digest vessel (much faster than shooting)
        if (hits.some((x) => x.e.team === 'enemy' && !x.e.invuln)) { this.gainVessel(p.heavy ? VESSEL.heavy + VESSEL.heavyCharge * p.charge : VESSEL.jab); particles.burst('digest', h.x, h.y, p.heavy ? 4 : 2, { speed: [1, 3], life: 0.35, size: 0.22, color: 0xd8ffe8 }); }
        if (p.double) setTimeout(() => { for (const e of hits) if (e.alive) e.takeHit?.({ dmg: p.dmg * 0.6, kx: p.dir[0], ky: p.dir[1], knock: 3, stun: 0.1, type: 'punch', from: [this.x, this.y] }, this); particles.impact(h.x, h.y, 0, 0.7, 0xc8f0ff); this.game.sfx('punch_hit', { pitch: 1.3 }); }, 70);
      }
    }
  }
  // Adrenaline (mi6: last mask) & Brimming (vs6: full vessel) damage multiplier — punches and AB-47 rounds
  rageMul() { const st = this.st; return (st.lowDmg && this.masks === 1 ? 1 + st.lowDmg : 1) * (st.fullDmg && this.vessel >= 0.999 ? 1 + st.fullDmg : 1); }
  // Shockwave Fist (arm7): a full-charge impact erupts into a ring that hits everything around the target
  punchWave(x, y, dmg) {
    this.game.attack(this, { x, y, r: 2.3 }, { id: Symbol('pw'), dmg, radial: true, knock: 14, stun: 0.5, type: 'spin', from: [x, y] });
    shockwave(this.game.scene, x, y, 0.3, 2.6, 0.35, 0xfff0d0); particles.burst('line', x, y, 10, { speed: [7, 13], life: 0.18, size: 0.4, add: true, drag: 6, color: 0xfff0d0 }); this.game.blastRBC(x, y, 3, 50); this.game.sfx('shockwave', { pitch: 1.3, vol: 0.6 });
  }
  // Degranulate node: enzyme shards spray out of a charged-punch impact
  degranulate(x, y, dir) {
    const n = this.st.shards, a0 = Math.atan2(dir[1], dir[0]); this.game.sfx('glucose_break', { pitch: 1.8, vol: 0.5 });
    for (let i = 0; i < n; i++) { const a = a0 + (i - (n - 1) / 2) * 0.55 + rand(-0.1, 0.1), sp = rand(10, 13); this.game.spawnProjectile(this, x - dir[0] * 0.3, y - dir[1] * 0.3, Math.cos(a) * sp, Math.sin(a) * sp, { dmg: 6 * this.st.dmg, kind: 'shard', r: 0.18, drag: 1.5, life: 0.7, poison: this.st.venom ? 2 : 0 }); }
  }
  // spin push: crowd control + a push. Only a FULL spin (held ~0.6s) grants brief i-frames now — the dash skill is the real evade.
  releaseSpin() {
    const c = this.spinC, st = this.st; this.spinCd = 0.8 * (1 - st.spinCd);
    const r = 2 + 1.9 * c;
    this.game.attack(this, { x: this.x, y: this.y, r }, { id: Symbol('s'), dmg: (6 + 14 * c) * st.dmg, radial: true, knock: (9 + 15 * c) * (0.8 + st.spin * 0.2), stun: 0.3 + c * 0.4, type: 'spin', poison: st.spinPoison || 0, from: [this.x, this.y] });
    this.game.blastRBC(this.x, this.y, r * 1.3, 40 + 40 * c);
    shockwave(this.game.scene, this.x, this.y, 0.4, r * 1.15, 0.4, 0xe6f7ff); if (c > 0.5) shockwave(this.game.scene, this.x, this.y, 0.2, r * 0.8, 0.3, 0xffffff, 0.3);
    particles.burst('bubble', this.x, this.y, 14 + c * 14, { speed: [4, 10], life: 0.6, size: 0.3, drag: 3 });
    this.game.sfx('spin', { pitch: 1 - c * 0.2 }); this.game.sfx('shockwave', { vol: 0.5 + c * 0.5 });
    engine.shake(0.1 + c * 0.2);
    let [dx, dy] = this.moveDir; if (!dx && !dy) { dx = this.aim[0]; dy = this.aim[1]; }
    const ds = (9 + 9 * c) * st.dash; this.vx = dx * ds; this.vy = dy * ds; this.dashT = 0.16 + 0.08 * c; if (c >= (st.spinCd ? 0.5 : 0.8)) this.iframes = Math.max(this.iframes, 0.22);
    this.game.speedLines(0.3 + 0.4 * c); this.spinFx = 0.5;
  }
  // ---- shield (hold F): blocks frontal hits but each block bites deep and it regrows slowly — 2-3 blocks, then it breaks and you're dizzy ----
  updateShield(dt) {
    const s = this.shield, st = this.st, mesh = this.shieldMesh;
    if (!s.up) { s.delay -= dt; if (s.delay <= 0 && !s.broken) s.val = Math.min(st.shieldMax, s.val + st.shieldRegen * dt); if (s.broken) { s.val += st.shieldRegen * 0.6 * dt; if (s.val >= st.shieldMax * 0.5) s.broken = false; } }
    const vis = s.up; mesh.visible = vis || mesh.scale.x > 0.05;
    const k = damp(mesh.scale.x, vis ? this.R * 1.35 : 0.01, 18, dt); mesh.scale.set(k, k, k * 0.45);
    mesh.position.set(this.aim[0] * this.R * 1.25, this.aim[1] * this.R * 1.25, 0.25);
    mesh.quaternion.setFromUnitVectors(_UP, _V.set(this.aim[0], this.aim[1], 0.15).normalize());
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
    if (this.focusing) { const p2 = this.focusP, w = Math.sin(engine.time * 9) * 0.04; out[0] = { x: -R * 0.55, y: R * (0.15 + p2 * 0.25) + w, z: 0.55, thin: -0.1, stiff: 500 }; out[1] = { x: R * 0.55, y: R * (0.15 + p2 * 0.25) - w, z: 0.55, thin: -0.1, stiff: 500 }; }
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
      const any = this.game.entities.find((e) => e.alive && e.team === 'enemy' && !e.isHusk && this.dist(e) < 3 + e.r);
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
    if (e.variant !== 'rotten') this.gainVessel(VESSEL.swallow * this.st.eatHeal); // the gulp itself: a first sip for the vessel
  }
  updateDigest(dt) {
    for (let i = this.stomach.length - 1; i >= 0; i--) {
      const s = this.stomach[i]; s.t += dt; const u = s.t / s.dur;
      if (s.mesh) { const f = s.mesh.userData.fit / this.R * 0.55 * (1 - u * 0.75); s.mesh.scale.setScalar(Math.max(0.01, f)); s.mesh.rotation.x += dt * 1.3; s.mesh.rotation.z += dt * 0.9; s.mesh.position.set(Math.sin(s.t * 2 + i) * 0.15, Math.cos(s.t * 1.7) * 0.12 + (i ? 0.2 : 0), -0.05); s.mesh.traverse((o) => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) { m.opacity = 1 - u * 0.85; m.color?.lerp(DIGEST_TINT, dt * 0.5); } }); }
      if (Math.random() < dt * 9) particles.spawn('digest', { x: this.x + rand(-0.6, 0.6) * this.R, y: this.y + rand(-0.6, 0.4) * this.R, z: 0.7, vy: rand(0.3, 1), life: 0.9, size: 0.22, anim: 'life', color: s.e.variant === 'rotten' ? 0x9be070 : 0xffffff });
      if (s.e.variant === 'rotten' && !this.st.rotRes) { this.poison = Math.max(this.poison, 0.5); } // Iron Stomach (st4)
      if (u >= 1) { this.stomach.splice(i, 1); s.mesh?.parent?.remove(s.mesh); this.finishDigest(s.e); }
    }
    if (!this.stomach.length && this.digestLoop) { this.digestLoop.stop(0.3); this.digestLoop = null; }
  }
  finishDigest(e) {
    const d = e.def, v = e.variant, mult = v === 'glow' ? 2 : v === 'rotten' ? 0.4 : 1, lines = [];
    // eating germs is the big vessel refill (glow germs overflow it, rotten ones sour it)
    const fill = v === 'rotten' ? (this.st.rotRes ? 0.05 : -0.15) : VESSEL.digest * this.st.eatHeal * (v === 'glow' ? 1.6 : 1) * (0.8 + Math.min(0.6, (d.digest || 2) * 0.08)); this.gainVessel(fill);
    lines.push(fill > 0 ? { icon: 'regen', text: `+${Math.round(fill * 300)}% FOCUS (vessel)` } : { icon: 'poison_spit', text: 'Rotten! vessel soured', bad: true });
    const exp = Math.round((d.exp || 5) * mult); addExp(exp); lines.push({ icon: 'part_nucleus', text: `+${exp} EXP` });
    const glu = addGlucose((d.glucose || 2) * mult * (1 + this.st.digestGlu)); lines.push({ icon: 'glucose', text: `+${glu} glucose` });
    const mats = {}; for (const k in d.mats || {}) mats[k] = Math.max(v === 'rotten' ? 0 : 1, Math.round(d.mats[k] * mult)); if (this.st.bonusMat && v !== 'rotten') mats.protein = (mats.protein || 0) + this.st.bonusMat; addMats(mats); for (const k in mats) if (mats[k]) lines.push({ icon: k, text: `+${mats[k]} ${k}` });
    S.size = Math.min(1.35, S.size + (d.digest || 2) * 0.003); this.refreshStats(); lines.push({ icon: 'part_membrane', text: 'Size +' });
    S.eaten[e.type] = (S.eaten[e.type] || 0) + 1;
    let mut = null; if (d.mutation && v !== 'rotten' && (v === 'glow' || Math.random() < d.mutChance + this.st.mutChance || !S.mutations[d.mutation])) mut = addMutation(d.mutation);
    // Comfort Food (st6): every Nth meal regrows a mask · Lytic Burst (ly6): an acid splash around you
    this.meals = (this.meals || 0) + 1; if (this.st.digestMask && v !== 'rotten' && this.meals % this.st.digestMask === 0 && this.gainMask(1, 'meal')) { lines.push({ icon: 'mask', text: '+1 MASK' }); this.game.floatText(this.x, this.y + this.R + 1, '+1 MASK', '#e8fff2'); }
    if (this.st.digestBurst) { this.game.attack(this, { x: this.x, y: this.y, r: 2.6 }, { id: Symbol('lb'), dmg: this.st.digestBurst * this.st.dmg, radial: true, knock: 9, stun: 0.3, type: 'poison', acid: true, from: [this.x, this.y] }); shockwave(this.game.scene, this.x, this.y, 0.3, 2.8, 0.4, 0xc8ff70); particles.burst('poison', this.x, this.y, 14, { speed: [3, 7], life: 0.5, size: 0.4, color: 0xc8ff70 }); this.game.sfx('splash', { pitch: 1.4, vol: 0.5 }); }
    if (v === 'rotten' && this.st.rotRes) { /* Iron Stomach: no sickness */ }
    else if (v === 'rotten') { this.poison = 3; this.game.sfx('hurt'); this.model.face.set('sick', 2); }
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
    // poison: slows you and cracks your masks (never the last one)
    if (this.poison > 0) { this.poison -= dt / (1 - st.poisonRes); this.chipDamage(2.2 * dt * (1 - st.toxRes), true); this.model.u.uTintC.value.set(0x8cff6a); this.model.u.uTintA.value = 0.5; if (Math.random() < dt * 6) particles.spawn('poison', { x: this.x + rand(-0.4, 0.4), y: this.y + this.R, vy: 1, life: 0.6, size: 0.3 }); }
    else this.model.u.uTintA.value = damp(this.model.u.uTintA.value, 0, 5, dt);
    // regrowth passives (Self-Repair / Regeneration / Autophagy): a whole mask every N seconds once you're out of harm's way
    const every = Math.min(st.regenEvery || 99, this.masks === 1 && st.lowRegenEvery ? st.lowRegenEvery : 99);
    if (every < 99 && this.masks < this.maxMasks && this.lastHitT > 4 && !this.focusing) {
      this.regenT += dt; if (Math.random() < dt * 2) particles.spawn('heart', { x: this.x + rand(-0.5, 0.5), y: this.y + this.R, vy: 0.8, life: 0.5, size: 0.2 });
      if (this.regenT >= every) { this.regenT = 0; if (this.gainMask(1, 'regen')) { this.game.sfx('heal', { vol: 0.5, pitch: 1.2 }); particles.burst('heart', this.x, this.y + this.R, 5, { speed: [1, 3], life: 0.7, size: 0.32 }); } }
    }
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
    if (this.focusing) return f.set('hurt');
    if (this.bulkT > 0) return f.set('flex');
    if (this.poison > 0) return f.set('sick');
    if (this.hurtT > 0) { this.hurtT -= engine.realDt; return f.set('hurt'); }
    if (this.charging) return f.set(this.charge > 0.8 ? 'angry' : 'determined');
    if (this.punch || this.spinning || this.dashing > 0) return f.set('determined');
    if (this.masks <= 1) return f.set('scared');
    if (this.stomach.length) return f.set('yum');
    f.set(this.game.mood || 'neutral');
  }
  // HK-style hurt flicker (real time, so it keeps blinking through hit-stop)
  updateFlicker() {
    const vis = this.hurtFlick <= 0 || Math.floor(performance.now() / 50) % 3 !== 0;
    this.hurtFlick = Math.max(0, this.hurtFlick - (engine.realDt || 0.016));
    if (vis !== this._vis) { this._vis = vis; this.model.setVisible?.(vis); }
  }
  // last mask: heartbeat + a pulsing vignette (engine post-fx); also bus 'mask:low' for the HUD
  lowMaskFx(raw) {
    const low = !this.dead && this.masks === 1 && !this.game.cutscene;
    if (low !== this.lowMask) { this.lowMask = low; bus.emit('mask:low', low); this.beatT = 0.25; }
    const V = engine.vignette; if (!V) return;
    if (this._vigBase == null) this._vigBase = V.darkness ?? 0.5;
    if (low && !this.game.paused) { this.beatT -= raw; if (this.beatT <= 0) { this.beatT = 0.95; this.game.sfx('heartbeat', { vol: 0.9 }); this.beatK = 1; } }
    this.beatK = Math.max(0, this.beatK - raw * 2.4);
    const want = low ? this._vigBase + 0.16 + 0.34 * this.beatK * this.beatK : this._vigBase;
    if (Math.abs(V.darkness - want) > 1e-3) V.darkness = low ? want : damp(V.darkness, want, 5, raw);
  }
  // ---- damage ----
  // generic entry for hazards / scripts: hurt(dmg, from = entity | [x, y] | null, opts = { masks, heavy, knock, poison, force, unblockable, ... })
  hurt(dmg = 1, from = null, opts = {}) {
    const fx = Array.isArray(from) ? from[0] : from?.x, fy = Array.isArray(from) ? from[1] : from?.y;
    const h = { dmg, ...opts }; if (fx != null && !h.from) h.from = [fx, fy];
    if (h.kx == null && fx != null) { const dx = this.x - fx, dy = this.y - fy, l = Math.hypot(dx, dy) || 1; h.kx = dx / l; h.ky = dy / l + 0.2; }
    return this.takeHit(h, from && !Array.isArray(from) ? from : null);
  }
  takeHit(h, src) {
    if (this.dead || this.iframes > 0 || this.dashing > 0 || (this.game.cutscene && !h.force)) return false;
    const s = this.shield, heavyHit = (h.masks ?? ((h.heavy || (h.dmg ?? 0) >= HEAVY_DMG) ? 2 : 1)) >= 2;
    if (s.up && !h.unblockable) {
      const dx = (h.from?.[0] ?? src?.x ?? this.x) - this.x, dy = (h.from?.[1] ?? src?.y ?? this.y) - this.y, l = Math.hypot(dx, dy) || 1;
      if ((dx / l) * this.aim[0] + (dy / l) * this.aim[1] > 0.3) {
        if (this.st.parry && s.upT < this.st.parryWin) { src && (src.stunT = 1.2); this.iframes = 0.3; this.game.sfx('shield_block', { pitch: 1.5 }); particles.burst('sparkle', this.x + this.aim[0], this.y + this.aim[1], 12, { add: true, speed: [3, 8], life: 0.4 }); this.game.floatText(this.x, this.y + 1.2, 'PARRY!', '#9fe8ff'); engine.freeze(0.12); this.gainVessel(VESSEL.jab + this.st.parryVessel); this.reflectShot(h, src, true); return true; }
        s.val -= (26 + (h.dmg ?? 8) * 1.6) * (heavyHit ? 1.6 : 1) * (1 - this.st.blockCost); s.delay = 1.4; this.reflectShot(h, src); this.iframes = 0.3; this.vx -= dx / l * 4; this.vy -= dy / l * 4;
        particles.impact(this.x + this.aim[0] * this.R * 1.3, this.y + this.aim[1] * this.R * 1.3, Math.atan2(this.aim[1], this.aim[0]), 0.8, 0x9fe8ff);
        this.game.sfx('shield_block'); engine.freeze(0.05); engine.shake(0.12); bus.emit('blocked');
        if (s.val <= 0) { s.val = 0; s.broken = true; s.up = false; this.stun = this.st.secondWind ? 0 : 1.4; if (this.st.secondWind && this.gainMask(1, 'secondWind')) this.game.floatText(this.x, this.y + 1.8, 'SECOND WIND!', '#9fffb0'); this.game.sfx('shield_break'); this.game.floatText(this.x, this.y + 1.3, 'SHIELD BROKEN!', '#ff6a6a'); particles.burst('shard', this.x, this.y, 16, { speed: [3, 9], life: 0.7, size: 0.35, color: 0xbfe8ff, spin: true }); engine.shake(0.4); }
        return true;
      }
    }
    // masks: 1 per hit, 2 for heavy hits (h.heavy or dmg >= 30), h.masks overrides; armor / bulk turn a 2 into a 1
    let n = h.masks ?? ((h.dmg ?? 1) <= 0 ? 0 : heavyHit ? 2 : 1);
    if (n >= 2 && (this.st.armor >= 0.1 || this.bulkT > 0)) n -= 1;
    // recoil: a short, consistent shove away from the hit + a brief loss of control
    let kx = h.kx, ky = h.ky; if (kx == null) { const sx = src?.x ?? h.from?.[0]; kx = sx != null ? Math.sign(this.x - sx) || 1 : 0; } if (ky == null) ky = 0.3;
    const kl = Math.hypot(kx, ky) || 1, kn = clamp(h.knock ?? 8, 6, 15) * (this.bulkT > 0 ? 0.6 : 1);
    this.vx = (kx / kl) * kn + this.vx * 0.15; this.vy = (ky / kl) * kn + this.vy * 0.15 + 1;
    this.model.squash(-0.45, Math.atan2(ky, kx));
    if (h.poison) this.poison = Math.max(this.poison, h.poison);
    if (n <= 0) return true;
    const thorn = Math.max(this.st.thornDmg || 0, this.st.thorns ? 5 : 0); // Acid Blood III / Barbed Membrane (mem6): contact hitters get hurt back
    if (thorn && src && src !== this && src.team === 'enemy' && src.alive && src.takeHit && !src.owner) { src.takeHit({ dmg: thorn * this.st.dmg, poison: this.st.thorns ? 3 : this.st.venom ? 2 : 0, type: 'poison', knock: 6, kx: src.x - this.x, ky: src.y - this.y, from: [this.x, this.y] }, this); particles.burst('shard', src.x, src.y, 4, { speed: [2, 5], life: 0.35, size: 0.28, color: 0xffe0c8, spin: true }); }
    if (this.engulf) { this.engulf.meter -= 0.35; }
    if (this.charging && n >= 2) { this.charging = false; this.fullChargeFx = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; }
    this.iframes = h.iframes ?? IFRAMES + (this.st.iframes || 0); this.hurtFlick = this.iframes;
    if (this.st.hurtHaste) this.boostT = Math.max(this.boostT || 0, this.st.hurtHaste); // Fight or Flight (mi5) this.hitstunT = HITSTUN; this.hurtT = 0.5; this.model.flash = 1;
    this.game.sfx('hurt', { vol: 0.7 });
    particles.burst('splat', this.x, this.y, 8, { speed: [2, 6], life: 0.5, size: 0.4, color: 0xffd8e0 });
    this.breakMasks(n, { h, src });
    if (this.st.hurtVessel) this.gainVessel(this.st.hurtVessel); // Stress Response (vs5)
    return true;
  }
  // Mirror Membrane (sh6): a blocked / parried germ glob is fired straight back at its owner
  reflectShot(h, src, parry) {
    if (!this.st.reflect || !src?.owner || src.team !== 'enemy' || !src.alive) return;
    const o = src.owner, dx = (o?.alive ? o.x : src.x - (src.vx || 0)) - src.x, dy = (o?.alive ? o.y : src.y - (src.vy || 0)) - src.y, l = Math.hypot(dx, dy) || 1, sp = Math.max(9, Math.hypot(src.vx || 0, src.vy || 0) * 1.3);
    this.game.spawnProjectile(this, src.x, src.y, dx / l * sp, dy / l * sp, { dmg: (h.dmg ?? 8) * (parry ? 2 : 1.5), kind: src.o?.kind || 'shard', r: src.r, life: 1.6, drag: 0.2, poison: src.o?.poison });
    src.alive && src.pop?.(); particles.spawn('ring', { x: src.x, y: src.y, z: 1, life: 0.2, size: 0.3, size1: 1.2, add: true, color: 0x9fe8ff, alpha: 0.8 }); this.game.sfx('shield_block', { pitch: 1.8, vol: 0.5 });
  }
  die() {
    if (this.dead) return; this.dead = true; this.masks = 0; this.chip = 0; S.masks = null;
    if (this.focusing) this.endFocus(true); this.dashing = 0; this.phasing = false; this.hurtFlick = 0; this.updateFlicker();
    if (this.engulf) { this.engulf.e.grabbed = false; this.engulf = null; this.game.prompt?.(null); }
    if (this.charging) { this.charging = false; this.chargeLoop?.stop(0.05); this.chargeLoop = null; }
    this.model.face.set('dead'); this.game.sfx('death'); engine.freeze(0.3); engine.shake(0.7); screenFlash('#ffffff', 0.55, 0.3);
    particles.burst('splat', this.x, this.y, 24, { speed: [3, 9], life: 0.8, size: 0.5 });
    particles.burst('shard', this.x, this.y + this.R, 18, { speed: [4, 11], life: 0.8, size: 0.4, color: 0xf6f4ff, spin: true, grav: -8 });
    this.game.onPlayerDeath?.();
  }
  revive(x, y) {
    this.dead = false; this.masks = this.maxMasks; this.chip = 0; this.vessel = 0; S.masks = this.masks; S.vessel = 0; bus.emit('mask:gain', { masks: this.masks, full: true });
    this.x = x; this.y = y; this.vx = this.vy = 0; this.poison = 0; this.stun = 0; this.hitstunT = 0; this.dashing = 0; this.dashCd = 0; this.shield.val = this.st.shieldMax; this.shield.broken = false;
    this.model.face.set('happy', 1.5); this.iframes = 1.5; this.hurtFlick = 0; this.updateFlicker(); for (const s of this.stomach) s.mesh?.parent?.remove(s.mesh); this.stomach = [];
  }
  dispose() {
    this.unsub.forEach((f) => f()); this.gun?.dispose(); this.model.dispose(); this.obj.parent?.remove(this.obj); this.digestLoop?.stop(0); this.shieldLoop?.stop(0); this.chargeLoop?.stop(0); this.focusLoop?.stop(0);
    for (const g of this.ghosts) g.parent?.remove(g); if (engine.vignette && this._vigBase != null) engine.vignette.darkness = this._vigBase;
  }
}
const _UP = new THREE.Vector3(0, 1, 0), _V = new THREE.Vector3();
// dash afterimages: a small pool of flat low-poly silhouettes that fade behind you
let _ghostGeo = null;
function makeGhosts(scene) {
  _ghostGeo ||= new THREE.IcosahedronGeometry(1, 1);
  const out = []; for (let i = 0; i < 8; i++) { const m = new THREE.Mesh(_ghostGeo, new THREE.MeshBasicMaterial({ color: 0xe8fff6, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); m.visible = false; m.renderOrder = 3; m.userData = { t: 0, a: 0.5, s: 0.5 }; scene.add(m); out.push(m); }
  return out;
}
function spawnGhost(pool, x, y, R, phase) {
  let g = pool.find((m) => !m.visible); if (!g) { g = pool[0]; for (const m of pool) if (m.userData.t > g.userData.t) g = m; }
  g.visible = true; g.userData.t = 0; g.userData.a = phase ? 0.62 : 0.42; g.userData.s = R * 0.98; g.position.set(x, y, -0.15); g.scale.setScalar(R); g.rotation.set(rand(0, TAU), rand(0, TAU), 0);
  g.material.color.setHex(phase ? 0x2e2a3c : 0xe2fff4); const bl = phase ? THREE.NormalBlending : THREE.AdditiveBlending; if (g.material.blending !== bl) { g.material.blending = bl; g.material.needsUpdate = true; }
}
