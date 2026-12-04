// Chapter III–VII germs: REAL pathogens as low-poly soldier caricatures that keep the real thing's silhouette, each
// with a telegraphed attack that mirrors what the bug really does (see ENEMIES[type].bio in data.js).
// Plugged into Enemy (enemies.js): GERMS[type].build / dress / think / animate / hit / die.
//   measles     Morbillivirus: spiky envelope; FUSES with neighbours into a syncytium; spike volley
//   ebv         Epstein-Barr herpesvirus: hides LATENT inside a B-cell shell (immune), reactivates in a lytic burst
//   tcell_x     a CD4 T-cell hijacked by HIV: your own ally, turned
//   parvo       Parvovirus B19: tiny bare icosahedron; swarms and dives (kills red-cell precursors)
//   tb          Mycobacterium tuberculosis: waxy coat shrugs off bullets until punched; cord whip; walls into a granuloma
//   sporozoite  Plasmodium sporozoite: gliding crescent, wall-hugger, apical stab lunge
//   hepb        Hepatitis B Dane particle: sheds empty HBsAg DECOYS that soak up your rounds
//   ebola       Ebola filament: shepherd's-crook lash that leaves hemorrhage pools
//   coxsackie   Coxsackievirus B: heart-muscle virus that fires on the heartbeat
//   trypano     Trypanosoma cruzi: undulating-membrane lash dash; dies into a pseudocyst of amastigotes
//   rabies      Rabies lyssavirus: bullet-shaped; telegraphed straight-line CHARGE (2 masks), dazed on a wall hit
//   naegleria   Naegleria fowleri amoeba: pseudopod grab that nibbles you (trogocytosis) until you dash / spin free
import * as THREE from 'three';
import { particles } from '../gfx/particles.js';
import { shockwave } from '../gfx/fx.js';
import { engine } from '../core/engine.js';
import { rand, TAU, clamp, damp, pick } from '../core/math.js';
import { cachedGear, enemyHat, ammoBelt, eyepatch, medals } from '../gfx/gear.js';
import { warnRect, warnCircle } from './boss.js';

const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.5, transparent: !!o.opacity, opacity: o.opacity ?? 1, flatShading: true });
const hat = (kind, o = {}) => cachedGear('hat:' + kind + ':' + (o.color ?? '') + ':' + (o.emblem ?? ''), (M) => enemyHat(kind, M, o));
const put = (parent, g, s, x = 0, y = 0, z = 0) => { g.scale.setScalar(s); g.position.set(x, y, z); parent.add(g); return g; };
const lowPoly = (group) => group.traverse((c) => { if (c.isMesh && c.material && !c.material.map) { c.material.flatShading = true; c.material.needsUpdate = true; } });
// view-rect check: attacks only START when the germ is on screen (no off-screen sniping)
export function onScreen(x, y, m = 0.6) {
  const c = engine.camera, z = Math.max(4, c.position.z), hh = Math.tan(THREE.MathUtils.degToRad(c.fov / 2)) * z, hw = hh * c.aspect;
  return Math.abs(x - c.position.x) < hw - m && Math.abs(y - c.position.y) < hh - m;
}
// ground telegraph that fills over `dur`, then removes itself (or when the owner dies)
export function telegraph(e, mesh, dur, col) {
  if (col != null) mesh.material.uniforms.uCol.value.set(col); let t = 0; (e.warns ||= []).push(mesh);
  const off = engine.on((dt) => { t += dt; mesh.material.uniforms.uT.value = t; mesh.material.uniforms.uFill.value = clamp(t / dur); if (t >= dur || !e.alive) { off(); kill(); } });
  const kill = () => { mesh.parent?.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); const i = e.warns.indexOf(mesh); if (i >= 0) e.warns.splice(i, 1); };
  return mesh;
}
// wind-up: freeze, flash + "!" pop; returns true when started
function windup(e, state, dur, o = {}) {
  e.state = state; e.wEnd = e.t + dur; e.wDur = dur; e.vx *= 0.3; e.vy *= 0.3; e.face?.set(o.face || 'angry', dur + 0.3);
  e.game.sfx(o.sfx || 'enemy_alert', { pitch: o.pitch ?? 1, vol: 0.6 }); particles.spawn('exclaim', { x: e.x, y: e.y + e.r + 0.5, life: Math.min(0.6, dur), size: 0.6 });
}
const teleFx = (e) => { if (e.state && e.wEnd && e.t < e.wEnd && e.state.startsWith('w')) { const u = 1 - (e.wEnd - e.t) / e.wDur; for (const u2 of e.us) { u2.uFlash.value = Math.max(u2.uFlash.value, (0.25 + 0.35 * u) * (0.5 + 0.5 * Math.sin(e.t * 40))); } e.hitSq = -0.08 - u * 0.12; } };
const spit = (e, a, sp, o) => e.game.spawnProjectile(e, e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r, Math.cos(a) * sp, Math.sin(a) * sp, { dmg: e.dmg, r: 0.26, ...o });
function hitPlayerIn(e, shape, h) { const P = e.game.player; if (!P || P.dead) return false; const d = shape.x0 !== undefined ? segD(P.x, P.y, shape) : Math.hypot(P.x - shape.x, P.y - shape.y); if (d < shape.r + P.r * 0.85) { P.takeHit({ dmg: e.dmg, from: [e.x, e.y], kx: P.x - e.x, ky: P.y - e.y, knock: 10, ...h }, e); return true; } return false; }
function segD(px, py, s) { const dx = s.x1 - s.x0, dy = s.y1 - s.y0, l2 = dx * dx + dy * dy || 1e-6, t = clamp(((px - s.x0) * dx + (py - s.y0) * dy) / l2); return Math.hypot(px - s.x0 - dx * t, py - s.y0 - dy * t); }
const faceAng = (e, ang) => { const f = Math.cos(ang) >= 0 ? 1 : -1; e.model.rotation.z = f > 0 ? ang : ang - Math.PI; e.model.scale.x *= f; };
// spiky ball geometry (measles / coxsackie dimples)
function spikes(parent, R, n, len, mat, thick = 0.05) { const cone = new THREE.CylinderGeometry(thick * 0.6, thick, len, 5); cone.translate(0, R + len / 2, 0); for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996, m = new THREE.Mesh(cone, mat); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); parent.add(m); } }

export const GERMS = {
  // ---------------- III · LYMPH NODE ----------------
  measles: {
    build(e, H) {
      const g = new THREE.Group(), R = 0.5, body = new THREE.Mesh(new THREE.IcosahedronGeometry(R, 1), std(0xd8745a)); body.scale.set(1.05, 0.95, 1); g.add(body);
      spikes(g, R * 0.98, 30, 0.16, std(0xf4dcc4), 0.06); const knobs = new THREE.SphereGeometry(0.06, 5, 4); knobs.translate(0, R + 0.17, 0);
      for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(knobs, std(0xfff0dc)); m.rotation.set(rand(0, TAU), 0, rand(0, TAU)); g.add(m); }
      g.scale.setScalar(e.r / 0.62); e.us = H.prep(g, { wobble: 0.03, sheen: 0xffe0c8 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, e.r * 0.9, { eyeSize: 0.85, ink: '#2a0c06' }, 1.0); e.face.set('evil');
    },
    dress(e) { e.gear.push(put(e.model, hat('helmet', { color: 0x6a3a2a, emblem: 'redstar' }), e.r * 0.92, 0, e.r * 0.06)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'wvolley') { if (e.t > e.wEnd) { const n = e.fused ? 8 : 5, a0 = Math.atan2(c.dy, c.dx); for (let i = 0; i < n; i++) spit(e, a0 + (i - (n - 1) / 2) * (e.fused ? 0.2 : 0.26), 8.5, { kind: 'spike', r: 0.2, life: 1.6 }); e.game.sfx('needle_pierce', { pitch: 1.2, vol: 0.6 }); e.hitSq = 0.35; e.state = 'idle'; e.atkCd = e.fused ? 2.0 : 2.6; } return; }
      // syncytium: two measles that touch FUSE into one giant cell (real: F protein fuses infected cells)
      if (!e.fused && !e.fuseCd) for (const o of e.game.entities) if (o !== e && o.alive && o.type === 'measles' && !o.fused && !o.weakened && Math.hypot(o.x - e.x, o.y - e.y) < e.r + o.r + 0.3) { GERMS.measles.fuse(e, o); return; }
      if (!e.aggro) return wander();
      steer(nx * (d > 5 ? 1 : -0.4) + Math.sin(e.t * 1.3) * 0.4, ny * (d > 5 ? 1 : -0.4) + Math.cos(e.t * 1.1) * 0.4, sp);
      // squadmates drift together (fusion bait)
      for (const o of e.game.entities) if (o !== e && o.alive && o.type === 'measles' && !o.fused && Math.hypot(o.x - e.x, o.y - e.y) < 6) { e.vx += (o.x - e.x) * dt * 0.6; e.vy += (o.y - e.y) * dt * 0.6; }
      if (e.atkCd <= 0 && d < 10 && onScreen(e.x, e.y)) windup(e, 'wvolley', 0.6, { pitch: 1.3 });
    },
    fuse(e, o) {
      o.game.removeEntity(o); e.fused = true; e.maxHp += o.maxHp * 0.8; e.hp = Math.min(e.maxHp, e.hp + o.hp); e.r *= 1.32; e.model.scale.multiplyScalar(1.32); e.dmg *= 1.25;
      e.game.sfx('engulf_done', { pitch: 1.3, vol: 0.6 }); particles.burst('splat', e.x, e.y, 14, { speed: [2, 6], life: 0.6, size: 0.4, color: 0xf0b090 }); shockwave(e.game.scene, e.x, e.y, 0.4, 2.6, 0.4, 0xf4d0b0);
      e.game.floatText(e.x, e.y + e.r + 0.4, 'SYNCYTIUM!', '#ffb08a');
    },
    animate(e, dt) { teleFx(e); if (e.body) { e.body.rotation.y += dt * 0.6; e.body.rotation.z += dt * 0.3; } },
  },
  ebv: {
    build(e, H) {
      const g = new THREE.Group(), cap = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), std(0xe8d8a8)); g.add(cap);
      const env = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 1), std(0xf4ecd4, { opacity: 0.45 })); g.add(env); spikes(g, 0.5, 18, 0.1, std(0xd8c088), 0.04);
      g.scale.setScalar(e.r / 0.6); e.us = H.prep(g, { wobble: 0.02, sheen: 0xfff4d0 }); lowPoly(g); e.model.add(g); e.body = g;
      // latent shell: the B-cell it hides in (pale lymphocyte membrane)
      const sh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), std(0xeef2f4, { opacity: 0.6 })); sh.scale.setScalar(e.r * 1.45); e.model.add(sh); e.shell = sh; e.us.push(...H.prep(sh, { wobble: 0.05, sheen: 0xd8f0ff, opacity: 0.55 }));
      e.face = H.addFace(e.model, e.r * 0.8, { eyeSize: 0.8, ink: '#2a2206' }, 1.05); e.face.set('sleepy'); e.latent = true; e.invuln = true;
    },
    dress(e) { e.gear.push(put(e.body, hat('beret', { color: 0x3a4a2a, emblem: 'skull' }), 0.42, 0, 0.04)); },
    think(e, dt, c) {
      const { d, steer, wander, nx, ny, sp } = c;
      if (e.latent) {
        e.invuln = true; wander(); e.face.set('sleepy');
        if (e.aggro && e.atkCd <= 0 && d < 7 && onScreen(e.x, e.y)) windup(e, 'wlytic', 0.8, { sfx: 'heartbeat', pitch: 1.6, face: 'evil' });
        if (e.state === 'wlytic' && e.t > e.wEnd) {
          e.latent = false; e.invuln = false; e.state = 'lytic'; e.lyticEnd = e.t + 4; e.game.sfx('membrane_tear', { pitch: 1.4 }); particles.burst('shard', e.x, e.y, 14, { speed: [3, 7], life: 0.6, size: 0.3, color: 0xeef2f4, spin: true });
          for (let i = 0; i < 8; i++) spit(e, (i / 8) * TAU + rand(-0.1, 0.1), 6, { kind: 'virion', r: 0.22, life: 1.8 }); e.hitSq = 0.5;
        }
        return;
      }
      steer(-nx * 0.5 + Math.sin(e.t) * 0.5, -ny * 0.5 + Math.cos(e.t) * 0.5, sp); e.face.set('angry');
      if (e.t > e.lyticEnd) { e.latent = true; e.state = 'idle'; e.atkCd = 2.5; e.game.sfx('bubble', { pitch: 0.8 }); }
    },
    hit(e, h) { if (e.latent && h.type !== 'poison') { e.game.floatText(e.x, e.y + e.r + 0.3, 'LATENT', '#e8e0c0'); e.game.sfx('shield_block', { pitch: 1.3, vol: 0.5 }); e.aggro = true; return false; } },
    animate(e, dt) { teleFx(e); e.body.rotation.y += dt; const k = damp(e.shell.scale.x, e.latent ? e.r * 1.45 : 0.001, 10, dt); e.shell.scale.setScalar(k); e.shell.visible = k > 0.01; e.shell.rotation.z += dt * 0.3; },
  },
  tcell_x: {
    build(e, H) {
      const g = new THREE.Group(), body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.6, 2), std(0xd4dccc)); g.add(body);
      // HIV capsid cones (the hijackers) clinging to the membrane
      const cone = new THREE.ConeGeometry(0.1, 0.3, 6); for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(cone, std(0xe0c890)); const a = rand(0, TAU), el = rand(-0.6, 0.9); m.position.set(Math.cos(a) * Math.cos(el) * 0.6, Math.sin(el) * 0.6, Math.sin(a) * Math.cos(el) * 0.6 + 0.1); m.lookAt(m.position.clone().multiplyScalar(3)); m.rotateX(Math.PI / 2); g.add(m); }
      g.scale.setScalar(e.r / 0.62); e.us = H.prep(g, { wobble: 0.025, sheen: 0xc8d8b0 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, e.r * 0.95, { eyeSize: 0.9, ink: '#16200a', brows: true }, 1.0); e.face.set('evil');
    },
    dress(e) { e.gear.push(put(e.model, hat('helmet', { color: 0x3a4a6e, band: 0x1e2638, emblem: 'skull' }), e.r)); e.gear.push(put(e.model, cachedGear('belt:tx', (M) => ammoBelt(M)), e.r)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'rush') { if (e.t > e.rEnd) { e.state = 'idle'; e.atkCd = 1.6; } return; }
      if (e.state === 'wrush') { if (e.t > e.wEnd) { e.state = 'rush'; e.rEnd = e.t + 0.42; e.vx = e.rdir[0] * sp * 3.6; e.vy = e.rdir[1] * sp * 3.6; e.game.sfx('punch_whoosh', { pitch: 0.7 }); } return; }
      if (!e.aggro) return wander();
      const a = Math.atan2(c.dy, c.dx) + Math.sin(e.t * 2) * 0.7; steer(Math.cos(a) * (d > 3 ? 1 : -0.3), Math.sin(a) * (d > 3 ? 1 : -0.3), sp);
      if (e.atkCd <= 0 && d < 7 && onScreen(e.x, e.y)) { e.rdir = [nx, ny]; windup(e, 'wrush', 0.5, { pitch: 0.9 }); }
    },
    die(e) { e.game.floatText(e.x, e.y + e.r + 0.4, 'T-cell freed... too late.', '#c8d8ff'); },
    animate(e, dt) { teleFx(e); e.body.rotation.y = Math.sin(e.t * 2) * 0.3; },
  },
  // ---------------- IV · MARROW ----------------
  parvo: {
    build(e, H) {
      const g = new THREE.Group(), m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 0), std(0xf0d8c8)); g.add(m);
      const pore = new THREE.CylinderGeometry(0.08, 0.1, 0.12, 5); pore.translate(0, 0.46, 0); for (let i = 0; i < 12; i++) { const p = new THREE.Mesh(pore, std(0xc84848)); const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position; p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(ico.getX(i * 3), ico.getY(i * 3), ico.getZ(i * 3)).normalize()); g.add(p); }
      g.scale.setScalar(e.r / 0.5); e.us = H.prep(g, { wobble: 0.01, sheen: 0xfff0e0 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, e.r * 0.85, { eyeSize: 0.9, ink: '#2a0808' }, 1.05); e.face.set('evil');
    },
    dress(e) { e.gear.push(put(e.model, hat('helmet', { color: 0x7a2a2a }), e.r * 0.95)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'dive') { if (e.t > e.dEnd) { e.state = 'orbit'; e.atkCd = 1.4 + rand(0, 1); } return; }
      if (e.state === 'wdive') { if (e.t > e.wEnd) { e.state = 'dive'; e.dEnd = e.t + 0.4; e.vx = e.ddir[0] * sp * 3; e.vy = e.ddir[1] * sp * 3; e.game.sfx('dash', { pitch: 2, vol: 0.4 }); } return; }
      if (!e.aggro) return wander();
      const a = Math.atan2(-c.dy, -c.dx) + e.t * (e.id % 2 ? 1.2 : -1.2), R = 3.4; steer((c.dx + Math.cos(a) * R) / d * 0.9, (c.dy + Math.sin(a) * R) / d * 0.9, sp);
      // the swarm takes turns: only one parvo winds up at a time
      if (e.atkCd <= 0 && d < 6 && onScreen(e.x, e.y) && !e.game.entities.some((o) => o !== e && o.type === 'parvo' && o.state === 'wdive')) { e.ddir = [nx, ny]; windup(e, 'wdive', 0.4, { pitch: 1.8 }); }
    },
    animate(e, dt) { teleFx(e); e.body.rotation.x += dt * 2; e.body.rotation.y += dt * 1.4; },
  },
  tb: {
    build(e, H) {
      const g = new THREE.Group(), rod = new THREE.CapsuleGeometry(0.26, 0.9, 2, 6).rotateZ(Math.PI / 2); e.segs3 = [];
      for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(rod, std(i ? 0xd8c890 : 0xe8d8a0)); m.position.set(-i * 0.95, Math.sin(i) * 0.1, -i * 0.05); m.scale.setScalar(1 - i * 0.12); g.add(m); e.segs3.push(m); }
      const coat = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.0, 2, 8).rotateZ(Math.PI / 2), std(0xfff4c8, { opacity: 0.5, rough: 0.15 })); g.add(coat); e.coatM = coat;
      g.scale.setScalar(e.r / 0.7); e.us = H.prep(g, { wobble: 0.015, sheen: 0xfff8d8 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, 0.42 * e.r / 0.7, { eyeSize: 0.8, ink: '#2a2006', brows: true }, 1.08); e.face.set('smug'); e.coat = 2; e.coatT = 0;
    },
    dress(e) { const s = e.r / 0.7; e.gear.push(put(e.model, hat('tank'), 0.44 * s, 0, 0.04)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.coat <= 0 && (e.coatT -= dt) <= 0) { e.coat = 2; e.game.floatText(e.x, e.y + e.r + 0.3, 'Wax regrown', '#fff0b0'); }
      if (e.state === 'granuloma') { e.vx *= 0.8; e.vy *= 0.8; e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.07 * dt); if (e.t > e.gEnd || e.granHp <= 0) { e.state = 'idle'; e.invuln = false; e.gran.parent?.remove(e.gran); e.game.sfx('armor_break', { pitch: 1.2 }); particles.burst('shard', e.x, e.y, 12, { speed: [3, 7], life: 0.6, size: 0.35, color: 0xe8dcc0, spin: true }); } return; }
      if (e.state === 'whip') { e.hitSq = 0.3; const a = e.wa0 + (e.wa1 - e.wa0) * clamp((e.t - e.whipStart) / 0.25), L = 3.4; e.whipA = a; if (!e.whipHit) e.whipHit = hitPlayerIn(e, { x0: e.x, y0: e.y, x1: e.x + Math.cos(a) * L, y1: e.y + Math.sin(a) * L, r: 0.4 }, { knock: 13 }); if (e.t > e.whipStart + 0.3) { e.state = 'idle'; e.atkCd = 2.2; } return; }
      if (e.state === 'wwhip') { if (e.t > e.wEnd) { e.state = 'whip'; e.whipStart = e.t; e.whipHit = false; e.game.sfx('punch_whoosh', { pitch: 0.55 }); } return; }
      // walls itself into a granuloma once, at 40% (real: the body's own cells wall TB in... and it survives inside)
      if (!e.granDone && e.hp < e.maxHp * 0.4) { e.granDone = true; e.state = 'granuloma'; e.gEnd = e.t + 3.5; e.invuln = false; e.granHp = 40; const gm = new THREE.Mesh(new THREE.IcosahedronGeometry(e.r * 1.6, 1), std(0xe8dcc0, { rough: 0.8 })); gm.material.flatShading = true; e.model.add(gm); e.gran = gm; e.game.floatText(e.x, e.y + e.r + 0.6, 'GRANULOMA! Punch it open!', '#ffe0a0'); e.game.sfx('bulk_up', { pitch: 1.4 }); return; }
      if (!e.aggro) return wander();
      steer(nx * (d > 2.5 ? 1 : -0.5), ny * (d > 2.5 ? 1 : -0.5), sp);
      if (e.atkCd <= 0 && d < 3.8 && onScreen(e.x, e.y)) { const a = Math.atan2(c.dy, c.dx), s = Math.random() < 0.5 ? 1 : -1; e.wa0 = a - s * 1.2; e.wa1 = a + s * 1.2; windup(e, 'wwhip', 0.55, { pitch: 0.6, sfx: 'crab_skitter' }); e.whipA = e.wa0; telegraph(e, warnArcLite(e, 3.4, e.wa0, e.wa1), 0.55, 0xffc060); }
    },
    hit(e, h) {
      if (e.state === 'granuloma') { if (h.type === 'punch') { e.granHp -= h.dmg * (h.heavy ? 2 : 1); e.game.sfx('wall_bonk', { pitch: 0.8 }); if (e.granHp <= 0) e.gEnd = 0; } else e.game.floatText(e.x, e.y + e.r, 'Walled off!', '#e8dcc0'); return true; }
      // waxy mycolic-acid coat: bullets skid off until punches crack it
      if (e.coat > 0) { if (h.type === 'punch') { e.coat -= h.heavy ? 2 : 1; if (e.coat <= 0) { e.coatT = 7; e.game.floatText(e.x, e.y + e.r + 0.4, 'WAX CRACKED!', '#ffe08a', { big: true }); e.game.sfx('armor_break', { pitch: 1.3 }); particles.burst('shard', e.x, e.y, 10, { speed: [2, 6], life: 0.5, size: 0.3, color: 0xfff4c8, spin: true }); } }
        else if (h.type === 'bullet' && !h.acid) return { ...h, dmg: h.dmg * 0.25 }; }
    },
    animate(e, dt, c) {
      teleFx(e); e.coatM.visible = e.coat > 0; const sp = Math.hypot(e.vx, e.vy), ang = e.state === 'whip' || e.state === 'wwhip' ? e.whipA : sp > 0.4 ? Math.atan2(e.vy, e.vx) : (e.ang ?? 0); e.ang = ang; faceAng(e, ang);
      e.segs3.forEach((m, i) => { m.position.y = Math.sin(e.t * 4 - i * 1.4) * 0.14 * i; m.rotation.z = Math.sin(e.t * 4 - i * 1.4 + 0.6) * 0.25 * i; });
    },
  },
  // ---------------- V · LIVER ----------------
  sporozoite: {
    build(e, H) {
      const pts = []; for (let i = 0; i <= 16; i++) { const t = i / 16, a = (t - 0.5) * 1.6; pts.push(new THREE.Vector3(Math.sin(a) * 1.1, (Math.cos(a) - 0.85) * 1.1, 0)); }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.16, 6), pos = tube.attributes.position;
      for (let i = 0; i < pos.count; i++) { const u = Math.floor(i / 7) / 16, k = Math.sin(u * Math.PI) * 0.85 + 0.15, c = pts[Math.round(u * 16)]; pos.setXYZ(i, c.x + (pos.getX(i) - c.x) * k, c.y + (pos.getY(i) - c.y) * k, pos.getZ(i) * k); }
      tube.computeVertexNormals(); const g = new THREE.Group(), m = new THREE.Mesh(tube, std(0xe4e8c8)); g.add(m);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 5), std(0xc8d090)); tip.position.copy(pts[16]); tip.rotation.z = -0.9; g.add(tip); e.tip = tip;
      g.scale.setScalar(e.r / 0.55); e.us = H.prep(g, { wobble: 0.02, sheen: 0xf4ffd8 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, 0.32 * e.r / 0.55, { eyeSize: 0.75, ink: '#16200a' }, 1.0); e.face.set('smug');
    },
    dress(e) { e.gear.push(put(e.model, hat('beret', { color: 0x2a3a1e, emblem: 'skull' }), 0.3 * e.r / 0.55, 0, 0.06)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer } = c, F = e.game.room.field, gr = [0, 0];
      if (e.state === 'stab') { if (e.t > e.sEnd || e.onWall) { e.state = 'glide'; e.atkCd = 1.8 + rand(0, 0.6); } return; }
      if (e.state === 'wstab') { e.dir = Math.atan2(c.dy, c.dx); if (e.t > e.wEnd) { e.state = 'stab'; e.sEnd = e.t + 0.45; e.vx = Math.cos(e.dir) * sp * 3.4; e.vy = Math.sin(e.dir) * sp * 3.4; e.game.sfx('needle_pierce', { pitch: 0.9 }); } return; }
      // gliding motility: hug the tissue surface, sliding along it (real sporozoites glide on substrate, no flagella)
      F.grad(e.x, e.y, gr); const s = F.sample(e.x, e.y), tx = -gr[1] * (e.id % 2 ? 1 : -1), ty = gr[0] * (e.id % 2 ? 1 : -1);
      steer(tx + gr[0] * (s < -1.2 ? 0.8 : -0.3) + (e.aggro ? nx * 0.5 : 0), ty + gr[1] * (s < -1.2 ? 0.8 : -0.3) + (e.aggro ? ny * 0.5 : 0), sp * (e.aggro ? 1 : 0.5), 3);
      if (e.aggro && e.atkCd <= 0 && d < 7.5 && onScreen(e.x, e.y)) windup(e, 'wstab', 0.5, { pitch: 1.5 });
    },
    animate(e, dt) { teleFx(e); const sp = Math.hypot(e.vx, e.vy), ang = e.state === 'wstab' || e.state === 'stab' ? e.dir : sp > 0.4 ? Math.atan2(e.vy, e.vx) : (e.ang ?? 0); e.ang = ang; faceAng(e, ang); e.tip.material.emissive?.setHex(e.state === 'wstab' ? 0xffd060 : 0x000000); },
  },
  hepb: {
    build(e, H) {
      const g = new THREE.Group(), env = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58, 1), std(0xd8b448)); g.add(env);
      const bump = new THREE.BoxGeometry(0.12, 0.12, 0.12); bump.translate(0, 0.6, 0); for (let i = 0; i < 26; i++) { const m = new THREE.Mesh(bump, std(0xf0d070)); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-0.2, 1)).normalize()); g.add(m); }
      const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), std(0x9a6a28)); core.position.z = 0.4; g.add(core);
      g.scale.setScalar(e.r / 0.66); e.us = H.prep(g, { wobble: 0.02, sheen: 0xfff0b0 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, e.r * 0.92, { eyeSize: 0.85, ink: '#2a1c04', brows: true }, 1.0); e.face.set('smug'); e.decoys = [];
    },
    dress(e) { e.gear.push(put(e.model, hat('peaked', { color: 0x5a4a20, emblem: 'star' }), e.r * 0.8, 0, e.r * 0.1)); e.gear.push(put(e.model, cachedGear('medals2', (M) => medals(M, { n: 2, az: 0.5, el: -0.3 })), e.r * 0.95)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'wspit') { if (e.t > e.wEnd) { spit(e, Math.atan2(c.dy, c.dx), 7, { kind: 'core', r: 0.3, life: 2.2, poison: 1 }); e.game.sfx('poison_spit', { pitch: 0.7 }); e.state = 'idle'; e.atkCd = 2.2; } return; }
      if (e.state === 'wshed') { if (e.t > e.wEnd) { GERMS.hepb.shed(e); e.state = 'idle'; e.atkCd = 1.5; } return; }
      if (!e.aggro) return wander();
      steer(nx * (d > 6 ? 1 : -0.6) + Math.sin(e.t) * 0.4, ny * (d > 6 ? 1 : -0.6) + Math.cos(e.t * 0.8) * 0.4, sp);
      e.decoys = e.decoys.filter((o) => o.alive);
      if (e.atkCd <= 0 && onScreen(e.x, e.y)) { if (e.decoys.length < 4 && Math.random() < 0.55) windup(e, 'wshed', 0.5, { sfx: 'bubble', pitch: 0.8, face: 'smug' }); else if (d < 10) windup(e, 'wspit', 0.45, { pitch: 0.9 }); }
    },
    // real: HBV floods the blood with empty surface-antigen shells that soak up antibodies
    shed(e) { e.game.sfx('splash', { pitch: 1.4 }); e.game.floatText(e.x, e.y + e.r + 0.4, 'DECOYS!', '#f0d070'); for (let i = 0; i < 3; i++) { const a = rand(0, TAU), o = e.game.spawnEnemy('hbsag', e.x + Math.cos(a) * 1.2, e.y + Math.sin(a) * 1.2, { sight: 20 }); o.push(Math.cos(a) * 6, Math.sin(a) * 6); o.aggro = true; o.boss = e; e.decoys.push(o); } },
    animate(e, dt) { teleFx(e); e.body.rotation.y += dt * 0.5; },
  },
  hbsag: {
    build(e, H) { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 0), std(0xf0d478, { opacity: 0.85 })); g.add(m); if (e.id % 2) { const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.6, 2, 5).rotateZ(Math.PI / 2), std(0xf0d478)); g.add(f); } g.scale.setScalar(e.r / 0.4); e.us = H.prep(g, { wobble: 0.04 }); lowPoly(g); e.model.add(g); e.body = g; },
    think(e, dt, c) { const b = e.o.boss || e.boss, a = e.t * 1.7 + e.id; if (b?.alive) c.steer((b.x + Math.cos(a) * 2.4 + c.dx * 0.25 - e.x) * 0.5, (b.y + Math.sin(a) * 2.4 + c.dy * 0.25 - e.y) * 0.5, c.sp, 2); else c.wander(); },
    animate(e, dt) { e.body.rotation.z += dt * 2; },
  },
  ebola: {
    build(e, H) {
      const pts = [], N = 22; for (let i = 0; i <= N; i++) { const t = i / N; if (t < 0.6) pts.push(new THREE.Vector3(-1.4 + t / 0.6 * 1.8, 0, 0)); else { const a = (t - 0.6) / 0.4 * Math.PI * 1.15; pts.push(new THREE.Vector3(0.4 + Math.sin(a) * 0.5, 0.5 - Math.cos(a) * 0.5, 0)); } }
      const g = new THREE.Group(), m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.15, 6), std(0xe6dcc6)); g.add(m);
      const band = new THREE.TorusGeometry(0.16, 0.035, 4, 6); for (let i = 0; i < 9; i++) { const b = new THREE.Mesh(band, std(0xc8a890)); b.position.set(-1.3 + i * 0.2, 0, 0); b.rotation.y = Math.PI / 2; g.add(b); }
      g.scale.setScalar(e.r / 0.6); e.us = H.prep(g, { wobble: 0.03, sheen: 0xfff0e0 }); lowPoly(g); e.model.add(g); e.body = g; e.crook = pts[N];
      e.face = H.addFace(e.model, 0.3 * e.r / 0.6, { eyeSize: 0.75, ink: '#2a0806', brows: true }, 1.0); e.model.children[e.model.children.length - 1].position.set(0.75 * e.r / 0.6, 0.55 * e.r / 0.6, 0); e.face.set('evil'); e.faceAt = e.model.children[e.model.children.length - 1].position;
    },
    dress(e) { const f = e.faceAt; e.gear.push(put(e.model, hat('beret', { color: 0x8a1a22, emblem: 'skull' }), 0.3 * e.r / 0.6, f.x - 0.05, f.y)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'lash') { e.lashA = e.la0 + (e.la1 - e.la0) * clamp((e.t - e.lStart) / 0.22); const L = 3.6, x1 = e.x + Math.cos(e.lashA) * L, y1 = e.y + Math.sin(e.lashA) * L; if (!e.lHit) e.lHit = hitPlayerIn(e, { x0: e.x, y0: e.y, x1, y1, r: 0.45 }, { knock: 12 }); if (e.t > e.lStart + 0.28) { GERMS.ebola.pool(e, x1, y1); e.state = 'idle'; e.atkCd = 2.4; } return; }
      if (e.state === 'wlash') { if (e.t > e.wEnd) { e.state = 'lash'; e.lStart = e.t; e.lHit = false; e.game.sfx('punch_whoosh', { pitch: 0.6 }); } return; }
      if (!e.aggro) return wander();
      const a = Math.atan2(c.dy, c.dx) + Math.sin(e.t * 2.4) * 0.6; steer(Math.cos(a) * (d > 3 ? 1 : -0.4), Math.sin(a) * (d > 3 ? 1 : -0.4), sp);
      if (e.atkCd <= 0 && d < 4.2 && onScreen(e.x, e.y)) { const a0 = Math.atan2(c.dy, c.dx), s = e.id % 2 ? 1 : -1; e.la0 = a0 - s * 1.1; e.la1 = a0 + s * 1.1; e.lashA = e.la0; windup(e, 'wlash', 0.55, { pitch: 0.8 }); telegraph(e, warnArcLite(e, 3.6, e.la0, e.la1), 0.55, 0xff7050); }
    },
    // hemorrhagic fever: the lash leaves a bleeding pool that slows and nicks
    pool(e, x, y) {
      const g = e.game, m = new THREE.Mesh(new THREE.CircleGeometry(1.1, 7), new THREE.MeshBasicMaterial({ color: 0x9a1020, transparent: true, opacity: 0.55, depthWrite: false })); m.position.set(x, y, -0.4); g.scene.add(m);
      let t = 0, tick = 0; const off = engine.on((dt) => { t += dt; tick -= dt; m.material.opacity = 0.55 * clamp(4 - t); const P = g.player; if (P && !P.dead && Math.hypot(P.x - x, P.y - y) < 1.1 + P.r * 0.5) { P.slowT = Math.max(P.slowT || 0, 0.3); if (tick <= 0) { tick = 1.2; P.hp -= 4; } } if (Math.random() < dt * 6) particles.spawn('blood', { x: x + rand(-0.8, 0.8), y: y + rand(-0.8, 0.8), vy: 0.5, life: 0.6, size: 0.25, color: 0xb01828 }); if (t > 4 || g.room?.id !== room) { off(); m.parent?.remove(m); m.geometry.dispose(); m.material.dispose(); } }), room = g.room?.id;
    },
    animate(e, dt) { teleFx(e); const sp = Math.hypot(e.vx, e.vy), ang = e.state === 'lash' || e.state === 'wlash' ? e.lashA : sp > 0.4 ? Math.atan2(e.vy, e.vx) : (e.ang ?? 0); e.ang = ang; faceAng(e, ang); e.body.rotation.x = Math.sin(e.t * 5) * 0.3; },
  },
  // ---------------- VI · HEART ----------------
  coxsackie: {
    build(e, H) {
      const g = new THREE.Group(), m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5, 1), std(0xe8b4a0)); g.add(m);
      const pit = new THREE.CylinderGeometry(0.1, 0.06, 0.06, 5); pit.translate(0, 0.49, 0); const ico = new THREE.IcosahedronGeometry(1, 0); ico.computeVertexNormals(); const P = ico.attributes.position;
      for (let i = 0; i < P.count; i += 3) { const p = new THREE.Mesh(pit, std(0xb86a5a)); p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3((P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3).normalize()); g.add(p); }
      g.scale.setScalar(e.r / 0.52); e.us = H.prep(g, { wobble: 0.015, sheen: 0xffe0d0 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, e.r * 0.88, { eyeSize: 0.85, ink: '#2a0806' }, 1.04); e.face.set('evil'); e.lastBeat = 0;
    },
    dress(e) { e.gear.push(put(e.model, hat('spike', { color: 0x6a2a24 }), e.r * 0.92)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c, g = e.game, bpm = g.bpm || 80, ph = ((g.beatClock ?? engine.time) * bpm / 60) % 2;
      if (!e.aggro) return wander();
      steer(nx * (d > 6 ? 1 : -0.5) + Math.sin(e.t * 1.6) * 0.5, ny * (d > 6 ? 1 : -0.5) + Math.cos(e.t * 1.3) * 0.5, sp);
      // fires on the LUB of every other heartbeat (it lives in heart muscle and rides the rhythm); swells on the beat before
      e.swell = ph > 1.55 ? (ph - 1.55) / 0.45 : 0;
      if (ph < e.lastPh && e.atkCd <= 0 && d < 11 && onScreen(e.x, e.y)) { const a = Math.atan2(c.dy, c.dx); for (const k of [-0.18, 0, 0.18]) spit(e, a + k, 7.5, { kind: 'virion', r: 0.2, life: 1.8 }); g.sfx('boss_spit', { pitch: 1.8, vol: 0.35 }); e.hitSq = 0.4; e.atkCd = 0.5; }
      e.lastPh = ph;
    },
    animate(e, dt) { e.body.rotation.y += dt * 0.8; if (e.swell) { for (const u of e.us) u.uFlash.value = Math.max(u.uFlash.value, e.swell * 0.45); e.model.scale.multiplyScalar(1 + e.swell * 0.25); } },
  },
  trypano: {
    build(e, H) {
      const g = new THREE.Group(), pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector3((t - 0.5) * 2, Math.sin(t * Math.PI) * 0.35 - 0.15, 0)); }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.2, 6), pos = tube.attributes.position;
      for (let i = 0; i < pos.count; i++) { const u = Math.floor(i / 7) / 18, k = Math.sin(clamp(u, 0.02, 0.98) * Math.PI) * 0.9 + 0.1, cp = new THREE.CatmullRomCurve3(pts).getPoint(clamp(u, 0, 1)); pos.setXYZ(i, cp.x + (pos.getX(i) - cp.x) * k, cp.y + (pos.getY(i) - cp.y) * k, pos.getZ(i) * k); }
      tube.computeVertexNormals(); g.add(new THREE.Mesh(tube, std(0xdce4ec)));
      const fin = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.28, 12, 1), std(0xf0f4f8, { opacity: 0.7 })); fin.material.side = THREE.DoubleSide; fin.position.set(0, 0.32, 0); g.add(fin); e.fin = fin; e.finBase = Float32Array.from(fin.geometry.attributes.position.array);
      e.flag = []; for (let i = 0; i < 8; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 4, 3), std(0xf0f4f8)); g.add(b); e.flag.push(b); }
      const nuc = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), std(0x8a6a8a)); nuc.position.set(-0.6, -0.05, 0.12); g.add(nuc);
      g.scale.setScalar(e.r / 0.55); e.us = H.prep(g, { wobble: 0.02, sheen: 0xe8f4ff }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, 0.3 * e.r / 0.55, { eyeSize: 0.75, ink: '#0a1420' }, 1.05); e.face.set('evil');
    },
    dress(e) { e.gear.push(put(e.model, cachedGear('patch', (M) => eyepatch(M)), 0.3 * e.r / 0.55 * 1.05)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'lunge') { if (e.t > e.lEnd) { e.state = 'idle'; e.atkCd = 1.6 + rand(0, 0.6); } return; }
      if (e.state === 'wcoil') { e.dir = Math.atan2(c.dy, c.dx); if (e.t > e.wEnd) { e.state = 'lunge'; e.lEnd = e.t + 0.45; e.vx = Math.cos(e.dir) * sp * 3; e.vy = Math.sin(e.dir) * sp * 3; e.game.sfx('dash', { pitch: 1.1 }); } return; }
      if (!e.aggro) return wander();
      const a = Math.atan2(c.dy, c.dx) + Math.sin(e.t * 3) * 0.9; steer(Math.cos(a) * (d > 4 ? 1 : -0.2), Math.sin(a) * (d > 4 ? 1 : -0.2), sp);
      if (e.atkCd <= 0 && d < 8 && onScreen(e.x, e.y)) windup(e, 'wcoil', 0.5, { pitch: 1.2 });
    },
    // pseudocyst: a dead trypanosome's host cell bursts into amastigotes
    die(e) { const g = e.game; g.floatText(e.x, e.y + e.r + 0.4, 'PSEUDOCYST!', '#d8e4f0'); for (let i = 0; i < 2; i++) { const o = g.spawnEnemy('amastigote', e.x + rand(-0.4, 0.4), e.y + rand(-0.4, 0.4), { sight: 16 }); o.aggro = true; o.push(rand(-5, 5), rand(-5, 5)); } },
    animate(e, dt) {
      teleFx(e); const sp = Math.hypot(e.vx, e.vy), ang = e.state === 'wcoil' || e.state === 'lunge' ? e.dir : sp > 0.4 ? Math.atan2(e.vy, e.vx) : (e.ang ?? 0); e.ang = ang; faceAng(e, ang);
      const p = e.fin.geometry.attributes.position, w = e.state === 'lunge' ? 28 : 12; for (let i = 0; i < p.count; i++) { const x = e.finBase[i * 3]; p.setY(i, e.finBase[i * 3 + 1] + Math.sin(x * 4 - e.t * w) * 0.08); } p.needsUpdate = true;
      e.flag.forEach((b, i) => b.position.set(1.05 + i * 0.13, 0.05 + Math.sin(e.t * 16 - i) * 0.08 * (1 + i * 0.2), 0));
    },
  },
  amastigote: {
    build(e, H) { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.4, 1), std(0xe0e6ee)); g.add(m); const n = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), std(0x8a6a8a)); n.position.z = 0.3; g.add(n); g.scale.setScalar(e.r / 0.4); e.us = H.prep(g, { wobble: 0.04 }); lowPoly(g); e.model.add(g); e.body = g; e.face = H.addFace(e.model, e.r * 0.8, { eyeSize: 0.9, ink: '#0a1420' }, 1.05); e.face.set('angry'); },
    think(e, dt, c) { if (!e.aggro) return c.wander(); c.steer(c.nx + Math.sin(e.t * 4) * 0.4, c.ny + Math.cos(e.t * 4) * 0.4, c.sp); },
    animate(e, dt) { e.body.rotation.z += dt * 3; },
  },
  // ---------------- VII · BRAIN ----------------
  rabies: {
    build(e, H) {
      const g = new THREE.Group(), prof = [[0, -0.75], [0.36, -0.75], [0.38, 0.2], [0.34, 0.45], [0.22, 0.65], [0, 0.74]];
      const body = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 7), std(0xd4c094)); body.rotation.z = -Math.PI / 2; g.add(body);
      const sp = new THREE.CylinderGeometry(0.03, 0.05, 0.16, 4); for (let i = 0; i < 6; i++) for (let k = 0; k < 7; k++) { const m = new THREE.Mesh(sp, std(0xf0e0b8)); const a = (k / 7) * TAU; m.position.set(-0.6 + i * 0.22, Math.cos(a) * 0.43, Math.sin(a) * 0.43); m.rotation.x = a; g.add(m); }
      g.scale.setScalar(e.r / 0.6); e.us = H.prep(g, { wobble: 0.01, sheen: 0xfff4d8 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, 0.4 * e.r / 0.6, { eyeSize: 0.85, ink: '#2a1004', brows: true, browThick: 1.4 }, 1.06); e.model.children[e.model.children.length - 1].position.x = 0.35 * e.r / 0.6; e.face.set('angry');
    },
    dress(e) { e.gear.push(put(e.model, hat('spike', { color: 0x4a3a24 }), 0.42 * e.r / 0.6, 0.35 * e.r / 0.6, 0.05)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c;
      if (e.state === 'dazed') { e.vx *= 0.85; e.vy *= 0.85; e.face.set('dizzy'); if (e.t > e.dzEnd) { e.state = 'idle'; e.atkCd = 1.2; } return; }
      if (e.state === 'charge') {
        e.vx = e.cdir[0] * sp * 4.6; e.vy = e.cdir[1] * sp * 4.6; if (Math.random() < 0.6) particles.spawn('speed', { x: e.x - e.cdir[0] * e.r, y: e.y - e.cdir[1] * e.r, life: 0.2, size: 0.8, rot: Math.atan2(e.cdir[1], e.cdir[0]), color: 0xfff0d0, alpha: 0.7, drag: 0 });
        if (!e.cHit) e.cHit = hitPlayerIn(e, { x: e.x, y: e.y, r: e.r }, { dmg: e.dmg, masks: 2, heavy: true, knock: 15, kx: e.cdir[0], ky: e.cdir[1] });
        if (e.onWall && e.t > e.cStart + 0.1) { e.state = 'dazed'; e.dzEnd = e.t + 1.3; e.game.sfx('wall_bonk', { pitch: 0.6 }); engine.shake(0.25); particles.burst('star', e.x, e.y + e.r, 5, { speed: [2, 4], life: 0.6, size: 0.4 }); }
        else if (e.t > e.cEnd) { e.state = 'idle'; e.atkCd = 1.6; } return;
      }
      if (e.state === 'wcharge') { if (e.t > e.wEnd) { e.state = 'charge'; e.cStart = e.t; e.cEnd = e.t + 0.9; e.cHit = false; e.game.sfx('roar', { pitch: 1.8, vol: 0.5 }); } return; }
      if (!e.aggro) return wander();
      e.face.set('angry'); steer(nx * (d > 6 ? 1 : -0.3) + Math.sin(e.t * 2) * 0.4, ny * (d > 6 ? 1 : -0.3) + Math.cos(e.t * 2) * 0.4, sp);
      // real: rabies makes hosts aggressive — it CHARGES in a dead-straight line (telegraphed lane)
      if (e.atkCd <= 0 && d < 12 && onScreen(e.x, e.y)) { e.cdir = [nx, ny]; windup(e, 'wcharge', 0.7, { sfx: 'enemy_alert', pitch: 0.7, face: 'angry' }); telegraph(e, warnRect(e.game.scene, e.x, e.y, Math.atan2(ny, nx), 14, e.r * 2.1), 0.7, 0xff5a3a); }
    },
    animate(e, dt) { teleFx(e); const ang = e.state === 'wcharge' || e.state === 'charge' ? Math.atan2(e.cdir[1], e.cdir[0]) : Math.hypot(e.vx, e.vy) > 0.4 ? Math.atan2(e.vy, e.vx) : (e.ang ?? 0); e.ang = ang; faceAng(e, ang); if (e.state === 'wcharge') e.model.rotation.z += Math.sin(e.t * 50) * 0.05; },
  },
  naegleria: {
    build(e, H) {
      const g = new THREE.Group(), m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 2), std(0xe4dccc, { opacity: 0.88 })); m.scale.set(1.2, 0.85, 0.8); g.add(m); e.blob = m;
      const n = new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), std(0x9a8a7a)); n.position.set(-0.2, 0.05, 0.35); g.add(n);
      const vac = new THREE.IcosahedronGeometry(0.1, 0); for (let i = 0; i < 5; i++) { const v = new THREE.Mesh(vac, std(0xf4f0e8, { opacity: 0.7 })); v.position.set(rand(-0.6, 0.6), rand(-0.3, 0.3), 0.4); g.add(v); }
      e.pods = []; for (let i = 0; i < 3; i++) { const p = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 2, 6).rotateZ(Math.PI / 2), std(0xe4dccc, { opacity: 0.88 })); p.geometry.translate(0.45, 0, 0); g.add(p); e.pods.push({ m: p, a: (i / 3) * TAU, len: 1 }); }
      const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.6, 2, 6).rotateZ(Math.PI / 2), std(0xd8ccb8)); pod.geometry.translate(0.5, 0, 0); g.add(pod); e.grabPod = pod;
      const cup = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.07, 4, 7), std(0xb8a890)); cup.rotation.y = Math.PI / 2; cup.position.x = 1.15; pod.add(cup);
      g.scale.setScalar(e.r / 0.85); e.us = H.prep(g, { wobble: 0.08, sheen: 0xfff8e8 }); lowPoly(g); e.model.add(g); e.body = g;
      e.face = H.addFace(e.model, e.r * 0.75, { eyeSize: 0.85, ink: '#20180a', brows: true }, 1.0); e.face.set('evil');
    },
    dress(e) { e.gear.push(put(e.model, hat('officer', { color: 0x4a4238, emblem: 'skull' }), e.r * 0.6, -e.r * 0.1, e.r * 0.15)); },
    think(e, dt, c) {
      const { d, nx, ny, sp, steer, wander } = c, P = e.game.player;
      if (e.state === 'hold') {
        e.vx *= 0.8; e.vy *= 0.8; P.slowT = Math.max(P.slowT || 0, 0.25); P.vx += (e.x - P.x) * dt * 3; P.vy += (e.y - P.y) * dt * 3; e.podA = Math.atan2(P.y - e.y, P.x - e.x); e.podL = Math.hypot(P.x - e.x, P.y - e.y);
        if ((e.nibT -= dt) <= 0) { e.nibT = 1.3; P.takeHit({ dmg: e.dmg, masks: 1, kx: 0, ky: 0.1, knock: 0, from: [e.x, e.y], iframes: 0.6 }, e); e.game.sfx('engulf_mash', { pitch: 0.7 }); particles.burst('splat', P.x, P.y, 6, { speed: [1, 3], life: 0.4, size: 0.3, color: 0xffd8e0 }); }
        if (P.dashing > 0 || (P.spinning && P.spinC > 0.35) || e.t > e.hEnd || P.dead) { e.state = 'idle'; e.atkCd = 2.4; e.stunT = 0.8; e.game.floatText(P.x, P.y + 1.2, 'Broke free!', '#e8f0ff'); } return;
      }
      if (e.state === 'grab') { e.podL = Math.min(5.2, (e.t - e.gStart) * 22); const x1 = e.x + Math.cos(e.podA) * e.podL, y1 = e.y + Math.sin(e.podA) * e.podL; if (P && !P.dead && P.iframes <= 0 && P.dashing <= 0 && Math.hypot(P.x - x1, P.y - y1) < P.r + 0.45) { e.state = 'hold'; e.hEnd = e.t + 3.2; e.nibT = 0.5; e.game.floatText(P.x, P.y + 1.3, 'GRABBED! DASH or SPIN free!', '#ffd0a0'); e.game.sfx('membrane_tear', { pitch: 0.8 }); return; } if (e.t > e.gStart + 0.35) { e.state = 'idle'; e.atkCd = 1.8; } return; }
      if (e.state === 'wgrab') { if (e.t > e.wEnd) { e.state = 'grab'; e.gStart = e.t; e.game.sfx('stretch', { pitch: 1.3 }); } return; }
      e.podL = damp(e.podL ?? 1, 1, 6, dt); if (!e.aggro) return wander();
      steer(nx * (d > 3.5 ? 1 : -0.3), ny * (d > 3.5 ? 1 : -0.3), sp, 1.5); e.podA = Math.atan2(c.dy, c.dx);
      if (e.atkCd <= 0 && d < 5.5 && onScreen(e.x, e.y)) { windup(e, 'wgrab', 0.65, { pitch: 0.7, face: 'evil' }); telegraph(e, warnRect(e.game.scene, e.x, e.y, e.podA, 5.4, 1), 0.65, 0xffa050); }
    },
    animate(e, dt) {
      teleFx(e); e.blob.scale.set(1.2 + Math.sin(e.t * 2) * 0.08, 0.85 + Math.cos(e.t * 2.3) * 0.06, 0.8);
      e.pods.forEach((p, i) => { p.m.rotation.z = p.a + Math.sin(e.t * 0.8 + i) * 0.6; p.m.scale.x = 0.8 + Math.sin(e.t * 1.6 + i * 2) * 0.3; });
      const s = e.r / 0.85; e.grabPod.rotation.z = (e.podA ?? 0); e.grabPod.scale.x = Math.max(0.6, (e.podL ?? 1) / s / 1.1);
    },
  },
};
// small arc telegraph (sweep attacks) built on the boss warn shader
function warnArcLite(e, R, a0, a1) { const lo = Math.min(a0, a1), hi = Math.max(a0, a1), g = new THREE.RingGeometry(e.r * 0.8, R, 24, 1, lo, hi - lo), uv = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < uv.count; i++) { const a = Math.atan2(p.getY(i), p.getX(i)); let u = (a - lo) / (hi - lo); u = ((u % 1) + 1) % 1; uv.setXY(i, u, (Math.hypot(p.getX(i), p.getY(i)) - e.r * 0.8) / (R - e.r * 0.8)); } const m = warnCircle(e.game.scene, e.x, e.y, 1); m.geometry.dispose(); m.geometry = g; return m; }
