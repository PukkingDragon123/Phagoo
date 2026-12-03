// Active mutation abilities.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { particles } from '../gfx/particles.js';
import { shockwave, glowBall } from '../gfx/fx.js';
import { rand, TAU } from '../core/math.js';
import { cellMaterial } from '../gfx/materials.js';

export function installAbilities(game) {
  const A = game.abilities;
  A.bulk_up = (p, lv) => {
    if (p.bulkT > 0) return false;
    const dur = [5, 6, 7][lv - 1];
    p.bulkT = dur + 0.9; p.flexT = 0.9; p.spinning = false;
    if (!p.pecs) { // pecs + abs bulges
      const g = new THREE.Group(); const mat = cellMaterial({ color: 0xfbf6ff, sheen: 0xd0b8ff, opacity: 0.97, core: 0.9, wobble: 0.02 });
      for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 7), mat); m.scale.set(1, 0.7, 0.5); m.position.set(s * 0.36, -0.28, 0.82); m.castShadow = true; g.add(m); }
      for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 7), mat); m.scale.set(1, 0.8, 0.5); m.position.set(s * 0.15, -0.62 - i * 0.2, 0.78 - i * 0.06); g.add(m); }
      p.model.bodyScale.add(g); p.pecs = g; g.visible = false;
    }
    p.model.face.set('flex', 1);
    engine.freeze(0.35); engine.shake(0.5); engine.rig.zoomPunch = 2.2; game.sfx('bulk_up'); setTimeout(() => game.sfx('flex_pose'), 500);
    game.hud?.cutIn('BULK UP!!', 'bulk_up'); game.speedLines(1);
    shockwave(game.scene, p.x, p.y, 0.5, 4, 0.5, 0xffe9a0); shockwave(game.scene, p.x, p.y, 0.3, 3, 0.4, 0xffffff, 0.3);
    particles.burst('sparkle', p.x, p.y, 30, { add: true, speed: [3, 10], life: 0.8, size: 0.5, color: 0xfff0a0 });
    particles.burst('star', p.x, p.y, 6, { add: true, speed: [4, 8], life: 0.4, size: 0.8 });
    game.blastRBC(p.x, p.y, 4, 60);
    game.attack(p, { x: p.x, y: p.y, r: 2.6 }, { id: Symbol('b'), dmg: 12, radial: true, knock: 16, stun: 0.6, type: 'spin', from: [p.x, p.y] });
  };
  A.poison_spit = (p, lv) => {
    const n = [3, 5, 7][lv - 1], a0 = Math.atan2(p.aim[1], p.aim[0]);
    for (let i = 0; i < n; i++) setTimeout(() => {
      const a = a0 + rand(-0.18, 0.18), sp = rand(11, 14);
      game.spawnProjectile(p, p.x + Math.cos(a) * p.R, p.y + Math.sin(a) * p.R, Math.cos(a) * sp + p.vx * 0.3, Math.sin(a) * sp + p.vy * 0.3, { dmg: 6 * p.st.dmg, poison: lv >= 2 ? 3 : 2, kind: 'poison', r: 0.24, drag: 1.2, life: 1.4 });
    }, i * 45);
    p.model.face.set('angry', 0.4); p.model.squash(-0.2, a0); game.sfx('poison_spit');
    particles.burst('poison', p.x + Math.cos(a0) * p.R, p.y + Math.sin(a0) * p.R, 6, { dir: a0, spread: 0.4, speed: [4, 8], life: 0.3, size: 0.3 });
  };
  A.corkscrew_drill = (p, lv) => {
    const dur = [0.35, 0.5, 0.65][lv - 1], a = Math.atan2(p.aim[1], p.aim[0]); const sp = 22;
    p.drillT = dur; p.iframes = Math.max(p.iframes, dur + 0.1); p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; game.sfx('spin', { pitch: 1.6 }); game.sfx('dash');
    const id = Symbol('d'); let t = 0;
    const off = engine.on((dt) => {
      t += dt; p.drillT = Math.max(0, dur - t); p.model.spinA += dt * 50; p.vx = Math.cos(a) * sp; p.vy = Math.sin(a) * sp; p.model.squash(dt * 6, a);
      game.attack(p, { x: p.x, y: p.y, r: p.R + 0.4 }, { id, dmg: 14 * p.st.dmg, kx: Math.cos(a), ky: Math.sin(a), knock: 10, stun: 0.3, type: 'drill', from: [p.x - Math.cos(a), p.y - Math.sin(a)] });
      if (Math.random() < 0.8) particles.spawn('spark', { x: p.x - Math.cos(a) * p.R, y: p.y - Math.sin(a) * p.R, vx: -Math.cos(a) * 8 + rand(-3, 3), vy: -Math.sin(a) * 8 + rand(-3, 3), life: 0.2, size: 0.3, add: true });
      if (t >= dur) { off(); p.drillT = 0; p.vx *= 0.3; p.vy *= 0.3; if (lv >= 3) { shockwave(game.scene, p.x, p.y, 0.4, 3, 0.4); game.attack(p, { x: p.x, y: p.y, r: 2.5 }, { id: Symbol(), dmg: 10, radial: true, knock: 10, type: 'spin', from: [p.x, p.y] }); } }
    });
    game.speedLines(0.8);
  };
  A.toxic_cyclone = (p, lv) => {
    const dur = [3, 4, 5][lv - 1]; let t = 0, tick = 0; game.sfx('spin', { pitch: 0.7 }); game.sfx('toxin_cloud');
    const off = engine.on((dt) => {
      t += dt; tick -= dt; p.model.spinA += dt * 22;
      for (let i = 0; i < 3; i++) { const a = rand(0, TAU), r = rand(0.8, 2.6); particles.spawn('poison', { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r, vx: -Math.sin(a) * 10, vy: Math.cos(a) * 10, life: 0.4, size: 0.35, drag: 2 }); }
      if (tick <= 0) { tick = 0.25; game.attack(p, { x: p.x, y: p.y, r: 2.7 }, { id: Symbol(), dmg: 5 * p.st.dmg, radial: true, knock: lv >= 3 ? -4 : 3, poison: 2, type: 'poison', from: [p.x, p.y], stun: 0.05 }); game.blastRBC(p.x, p.y, 3, 20); }
      if (t >= dur) off();
    });
  };
  A.iron_fist = (p, lv) => {
    p.startPunch(1); p.punch.dmg = (70 + lv * 25) * p.st.dmg; p.punch.reach *= 1.1; p.punch.iron = true; const id = p.punch.hitId;
    game.hud?.cutIn('IRON FIST!', 'iron_fist'); engine.freeze(0.15);
    const orig = game.attack.bind(game);
    // tag hits as 'iron' so clots break
    const off = engine.on(() => { if (!p.punch || p.punch.hitId !== id) { off(); return; } const pp = p.punch; if (pp.ext > 0.3) { const sx = p.x, sy = p.y, fx = sx + pp.dir[0] * pp.reach * pp.ext, fy = sy + pp.dir[1] * pp.reach * pp.ext; orig(p, { x0: sx, y0: sy, x1: fx, y1: fy, r: 0.8 }, { id: Symbol.for('iron' + p.id + Math.floor(engine.time)), dmg: 1, type: 'iron', heavy: true, knock: 4, from: [p.x, p.y] }); } });
  };
  // ---- chapter II mutations ----
  A.spore_cloud = (p, lv) => {
    const dur = [3, 4, 5][lv - 1], R = lv >= 2 ? 3.4 : 2.6; let t = 0, tick = 0; const cx = p.x, cy = p.y, c = { x: cx, y: cy }, room = game.room; game.sfx('toxin_cloud', { pitch: 1.3 }); game.sfx('splash', { pitch: 1.5, vol: 0.5 }); p.model.face.set('smug', 0.6);
    particles.burst('smoke', cx, cy, 16, { speed: [2, 6], life: 1, size: 0.9, size1: 2.2, color: 0xe0cc90, alpha: 0.6 });
    const off = engine.on((dt) => {
      if (game.room !== room) return off(); t += dt; tick -= dt; if (lv >= 3) { c.x += (p.x - c.x) * Math.min(1, dt * 2.5); c.y += (p.y - c.y) * Math.min(1, dt * 2.5); }
      if (Math.random() < dt * 16) { const a = rand(0, TAU), r = rand(0, R); particles.spawn('smoke', { x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r, vy: 0.3, life: 1, size: 0.8, size1: 1.8, color: 0xe0cc90, alpha: 0.45 }); }
      if (tick <= 0) { tick = 0.3; for (const e of game.entities) if (e.alive && e.team === 'enemy' && !e.isBoss && Math.hypot(e.x - c.x, e.y - c.y) < R + e.r) { e.vx *= 0.5; e.vy *= 0.5; e.stunT = Math.max(e.stunT || 0, 0.35); } game.attack(p, { x: c.x, y: c.y, r: R }, { id: Symbol(), dmg: 2 * p.st.dmg, radial: true, knock: 0, poison: 2.5, type: 'poison', from: [c.x, c.y], stun: 0.05 }); }
      if (t >= dur) off();
    });
  };
  A.phage_swarm = (p, lv) => {
    const n = [3, 5, 7][lv - 1], a0 = Math.atan2(p.aim[1], p.aim[0]); game.sfx('bubble', { pitch: 1.6 }); p.model.face.set('determined', 0.4); p.model.squash(-0.15, a0);
    for (let i = 0; i < n; i++) setTimeout(() => { const a = a0 + (i - (n - 1) / 2) * 0.35, sp = rand(9, 11); game.spawnProjectile(p, p.x + Math.cos(a) * p.R, p.y + Math.sin(a) * p.R, Math.cos(a) * sp, Math.sin(a) * sp, { dmg: 7 * p.st.dmg, kind: 'phage', r: 0.22, drag: 0.3, life: 2.4, homing: true, poison: lv >= 3 ? 2 : 0 }); game.sfx('punch_whoosh', { pitch: 2, vol: 0.3 }); }, i * 60);
  };
  A.mite_pounce = (p, lv) => {
    const mw = game.mouseWorld(), dx = mw.x - p.x, dy = mw.y - p.y, d = Math.min([6, 7.5, 9][lv - 1], Math.hypot(dx, dy) || 1), a = Math.atan2(dy, dx), dur = 0.32;
    let t = 0; p.dashT = dur; p.iframes = Math.max(p.iframes, dur + 0.15); game.sfx('dash', { pitch: 0.7 }); game.sfx('stretch'); p.model.face.set('determined', 0.6);
    const off = engine.on((dt) => {
      t += dt; const u = Math.min(1, t / dur); p.vx = (Math.cos(a) * d) / dur; p.vy = (Math.sin(a) * d) / dur; p.model.squash(dt * 4, a); p.dashT = Math.max(p.dashT, 0.05);
      if (Math.random() < 0.6) particles.spawn('speed', { x: p.x, y: p.y, life: 0.2, size: 0.7, rot: a + Math.PI / 2, add: true });
      if (u >= 1 || (t > 0.08 && p.onWall)) { off(); p.vx *= 0.15; p.vy *= 0.15; const R = 2.6 + lv * 0.4; engine.shake(0.4 + lv * 0.1); game.sfx('boss_slam', { pitch: 1.5, vol: 0.6 }); shockwave(game.scene, p.x, p.y, 0.4, R, 0.4, 0xffe0b0); game.blastRBC(p.x, p.y, R, 50);
        particles.burst('smoke', p.x, p.y, 10, { speed: [3, 7], life: 0.6, size: 0.7, size1: 1.4, color: 0xd8c8a8, alpha: 0.5 });
        game.attack(p, { x: p.x, y: p.y, r: R }, { id: Symbol(), dmg: [18, 24, 28][lv - 1] * p.st.dmg, radial: true, knock: 12, stun: lv >= 3 ? 1.2 : 0.4, heavy: true, type: 'spin', from: [p.x, p.y] }); }
    });
  };
}
