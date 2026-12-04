// CHAPTER II — THE CROSSROADS. Throat checkpoint (Warden Tee), windpipe coughs, breathing alveoli, the tar-pocket
// mite ambush, gullet peristalsis, the acid tide, vagus nerve pulses and SMOGGORATH, the Tar Titan.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { particles } from '../gfx/particles.js';
import { shockwave } from '../gfx/fx.js';
import { cellMaterial, fleshMaterial } from '../gfx/materials.js';
import { CellNPC } from '../entities/npc.js';
import { Boss } from '../entities/boss.js';
import { S, save, trophy, bus, autoEquip, grantSkill, hasSkill } from './state.js';
import { awardWeapon } from './story.js';
import { MUTATIONS } from './data.js';
import { rand, TAU, ease, clamp, pick } from '../core/math.js';

let G = null;
const cam = {
  async to(x, y, z, dur = 1.5, lx = x, ly = y) {
    const R = engine.rig, c = engine.camera, from = R.override ? { ...R.override } : { x: c.position.x, y: c.position.y, z: c.position.z, lx: R.x, ly: R.y };
    const o = (R.override = { ...from }); let t = 0;
    await new Promise((res) => { const off = engine.on((dt, raw) => { t += raw; const u = ease.inOut(clamp(t / dur)); o.x = from.x + (x - from.x) * u; o.y = from.y + (y - from.y) * u; o.z = from.z + (z - from.z) * u; o.lx = from.lx + (lx - from.lx) * u; o.ly = from.ly + (ly - from.ly) * u; if (t >= dur) { off(); res(); } }); });
  },
  release(z = 17) { const R = engine.rig, c = engine.camera; R.override = null; R.x = c.position.x; R.y = c.position.y - 0.6; R.z = c.position.z; R.tz = z; },
};
async function cut(on) { G.cutscene = on; if (G.player) { G.player.control = !on; if (on) { G.player.punch = null; G.player.charging = false; G.player.spinning = false; } } G.hud?.letterbox(on); }
const say = (sp, t, o) => G.say(sp, t, o), wait = (s) => G.wait(s), choose = (sp, o, x) => G.choose(sp, o, x);
function phagoo() { const P = G.player; return { get x() { return P.x; }, get y() { return P.y; }, headH: P.R * 1.7, model: P.model, voice: 'phagoo', name: 'PHAGOO' }; }
// per-room-instance hazard state (reset automatically when a room is (re)loaded)
const rs = (g, init) => (g.rs?.inst === g.room ? g.rs : (g.rs = { inst: g.room, ...init() }));
function burn(g, dmg) { const P = g.player; if (!P || P.dead || dmg <= 0) return; if (P.chipDamage) P.chipDamage(dmg, false); else P.hp -= dmg; P.lastHitT = 0; P.model.flash = Math.max(P.model.flash || 0, 0.5); if (!P.dead && P.hp <= 0) P.die(); } // hazards crack masks (chip), never a hidden instant kill
let _grad = null; // soft horizontal glow strip used by pulses / squeeze bands
function gradTex() { if (_grad) return _grad; const c = document.createElement('canvas'); c.width = 64; c.height = 4; const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 64, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 4); return (_grad = new THREE.CanvasTexture(c)); }
const glowMat = (color, opacity = 1, map = gradTex()) => new THREE.MeshBasicMaterial({ color, map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

// ================= THE MOUTH GATE → chapter II hook =================
export async function mouthGate(g, first) {
  G = g; if (!first || S.flags.ch2) return; await wait(0.8);
  g.hud?.radio('Captain Myo', 'Rookie! Those CLOTS are plugging the throat! BULK UP (Q) and smash them with a CHARGED punch (hold RIGHT CLICK)! Bullets just bounce off clots, soldier!', 8);
}

// ================= TONSIL CHECKPOINT (hub) =================
function warden(g, x, y) {
  const W = new CellNPC(g, x, y, { name: 'Warden Tee', voice: 'dad', R: 0.95, color: 0xeef3ff, sheen: 0x8ab0ff, opacity: 0.94, face: { brows: true, browThick: 1.5, eyeSize: 0.85 } });
  const cap = new THREE.Group(), navy = new THREE.MeshStandardMaterial({ color: 0x2c3c6c, roughness: 0.55 }), gold = new THREE.MeshStandardMaterial({ color: 0xe8c060, roughness: 0.3, metalness: 0.6 });
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.58, 0.34, 8), navy); crown.position.y = 0.17; cap.add(crown);
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.66, 0.05, 8, 1, false, -Math.PI / 2, Math.PI), navy); brim.position.set(0, 0.02, 0.06); cap.add(brim);
  const badge = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), gold); badge.position.set(0, 0.2, 0.56); badge.scale.z = 0.4; cap.add(badge);
  cap.position.set(0, 0.84, 0.04); cap.rotation.x = -0.14; W.model.bodyScale.add(cap); W.model.face.set('neutral');
  W.onTalk = () => g.bark(W, S.flags.boss2 ? 'Clear airways, kid. Follow the tar RIGHT from the throne, into the lymph. I\'ll hold the throat.' : pick(['RIGHT: windpipe, lungs. Watch the COUGHS!', 'DOWN: gullet, stomach. Mind the ACID tide!', 'Both roads meet at the Vagus Nerve. Past it... the wheezing thing.', 'Spin off those phages before they suck you dry!']), { expr: 'determined', life: 2.6 });
  W.talkable = true; return W;
}
function scanBeam(g, W, P) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.16), glowMat(0x9fd8ff, 0.9, null)); m.renderOrder = 7; g.scene.add(m); let t = 0;
  const off = engine.on((dt) => { t += dt; const y = P.y + Math.sin(t * 5) * P.R * 0.9, dx = P.x - W.x, dy = y - W.y; m.position.set((W.x + P.x) / 2, (W.y + y) / 2, 0.6); m.scale.x = Math.hypot(dx, dy); m.rotation.z = Math.atan2(dy, dx); if (Math.random() < 0.5) particles.spawn('sparkle', { x: P.x + rand(-1, 1) * P.R, y, life: 0.3, size: 0.25, add: true, color: 0x9fd8ff }); });
  return () => { off(); g.scene.remove(m); m.geometry.dispose(); m.material.dispose(); };
}
export async function tonsilGate(g, first) {
  G = g; const P = g.player, N = g.nurse; if (N) N.talkable = true;
  const W = (g.warden = g.add(warden(g, 35, 9))); W.lookAt = P;
  if (S.flags.ch2) { if (first || !S.flags.boss2) g.bark(W, 'Carry on, rookie!', { expr: 'happy' }); return; }
  await cut(true); await wait(0.5); g.music(null, { fade: 0.5 });
  await cam.to(W.x - 4, W.y + 0.5, 13, 1.2, W.x - 2, W.y);
  g.sfx('alarm', { pitch: 1.4, vol: 0.5 }); engine.shake(0.2);
  await say(W, 'HALT! Tonsil Checkpoint! Nobody goes past the throat without a SCAN!', { expr: 'angry', big: true });
  await say(phagoo(), 'Um. Hi! I\'m Phagoo. I\'m... one of the good guys?', { expr: 'scared' });
  g.sfx('charge_release', { pitch: 1.4 }); const scan = scanBeam(g, W, P); await wait(1.6); scan();
  await say(W, 'Membrane: squishy. Nucleus: lobed. Breath: ...gingivitis?', { expr: 'neutral' });
  const c = await choose(phagoo(), [{ text: 'I ATE a Plaque Titan!' }, { text: 'Is that bad?' }]);
  if (c === 0) await say(W, 'You ATE Gingivore?! Kid, you\'re a NEUTROPHIL. One of ours! Sorry for the yelling.', { expr: 'shock' });
  else await say(W, 'Bad? It means you EAT germs. Which means you\'re one of ours! Sorry for the yelling.', { expr: 'happy' });
  await say(W, 'Warden Tee. T-cell, Throat Division. It\'s been rough since a big SHADOW slid through here.', { expr: 'sad' });
  await cam.to(W.x + 2, W.y, 18, 1.2, W.x + 4, W.y - 1);
  await say(W, 'The road splits. RIGHT climbs the windpipe to the lungs. DOWN slides the gullet to the stomach. Both meet at the Vagus Nerve.', { expr: 'determined' });
  await say(W, 'And past the nerve... something WHEEZING. Something huge. It\'s choking the bronchi with tar.', { expr: 'scared' });
  await say(phagoo(), 'A shadow... MALIGNUS! Mama and Papa must be chasing him!', { expr: 'determined' });
  await say(W, 'Then go get \'em. Nurse Mari set up shop here too. Talk to me if you need directions.', { expr: 'happy' });
  S.flags.ch2 = true; cam.release(17); await cut(false); if (N) g.setCheckpoint(N); save();
  g.hud?.chapterCard('CHAPTER II', 'The Crossroads'); g.music('explore');
  g.hud?.objective('Find the source of the smog: lungs (RIGHT) or stomach (DOWN)', 8);
}

// ================= WINDPIPE: periodic coughs blast you back toward the mouth =================
export async function windpipe(g, first) { G = g; if (first) { await wait(0.8); g.hud?.hint('The windpipe COUGHS! When you hear "ahem", hide in a side pocket or brace with your SHIELD (hold F)!', 6); } }
export function windpipeUpdate(g, dt) {
  const room = g.room, R = rs(g, () => ({ t: rand(3, 4.5), st: 'calm', cur: null }));
  if (!R.cur) { R.cur = { x: 3, y: 4.1, w: room.W - 6, h: 7.8, vx: 0, vy: 0 }; room.currents.push(R.cur); }
  if (g.cutscene) { R.cur.vx = 0; return; }
  const P = g.player; R.t -= dt;
  if (R.st === 'calm') { if (R.t <= 0) { R.st = 'warn'; R.t = 1.3; g.sfx('enemy_alert', { pitch: 0.45, vol: 0.6 }); g.floatText(P.x, P.y + 1.6, '*ahem...*', '#ffe0f0'); engine.shake(0.12); } }
  else if (R.st === 'warn') {
    if (Math.random() < dt * 25) particles.spawn('smoke', { x: room.W - rand(1, 6), y: rand(5, 11), vx: -rand(2, 5), life: 0.8, size: 0.6, size1: 1.4, color: 0xffd8e4, alpha: 0.4 });
    if (R.t <= 0) { R.st = 'gust'; R.t = 1.8; g.sfx('current_whoosh', { pitch: 0.55 }); g.sfx('roar', { pitch: 2.1, vol: 0.35 }); engine.shake(0.5); g.speedLines(0.8); g.floatText(P.x, P.y + 1.6, 'COUGH!', '#ffffff', { big: true }); g.blastRBC(P.x + 6, P.y, 10, 60); }
  } else {
    R.cur.vx = -17; for (let i = 0; i < 3; i++) particles.spawn('speed', { x: rand(P.x - 14, P.x + 14), y: rand(4.5, 11.5), vx: -22, life: 0.3, size: 0.9, rot: Math.PI / 2, add: true, color: 0xfff0f6 });
    if (R.t <= 0) { R.st = 'calm'; R.t = rand(5, 7); R.cur.vx = 0; }
  }
}

// ================= ALVEOLI: the whole room breathes (flow swings in/out), oxygen bubbles boost you =================
export async function alveoli(g, first) {
  G = g; g.room.flow = [0, 0];
  if (first) { await wait(0.8); g.hud?.hint('The lungs are BREATHING! Ride the inhale deeper. Pop O₂ bubbles for a speed boost + heal.', 6); }
}
export function alveoliUpdate(g, dt) {
  const R = rs(g, () => ({ t: 0, ph: 0 })); if (g.cutscene) return; R.t += dt;
  const s = Math.sin((R.t * TAU) / 8), f = g.room.flow; f[0] = s * 2.4; f[1] = Math.cos((R.t * TAU) / 8) * 0.35; engine.rig.tz = 18 + s * 0.7;
  const ph = s > 0.3 ? 1 : s < -0.3 ? -1 : 0, P = g.player;
  if (ph && ph !== R.ph) { R.ph = ph; g.floatText(P.x, P.y + 1.6, ph > 0 ? '...inhale...' : '...exhale...', '#ffe8f4'); g.sfx('current_whoosh', { pitch: ph > 0 ? 0.8 : 0.6, vol: 0.35 }); }
  if (Math.random() < dt * 8) particles.spawn('bubble', { x: P.x + rand(-12, 12), y: P.y + rand(-7, 7), vx: f[0] * 1.5, life: 1.2, size: 0.25, color: 0xfff0f6 });
}

// ================= TAR POCKET: locked-in ambush + Dust Mite Queen =================
function tarPlug(g, x, y) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1.9, 1), fleshMaterial({ color: 0x3a2a28, wobble: 0.12 })); m.scale.set(0.8, 1.3, 0.9); m.position.set(x, y, 0); g.room.group.add(m);
  const off = engine.on((dt) => { const u = m.material.userData?.u; if (u?.uTime) u.uTime.value += dt; if (!m.parent) off(); }); return m;
}
function popPlug(g, m) { if (!m.parent) return; particles.burst('smoke', m.position.x, m.position.y, 18, { speed: [2, 7], life: 1, size: 0.9, size1: 2, color: 0x3a3034, alpha: 0.7 }); shockwave(g.scene, m.position.x, m.position.y, 0.4, 3, 0.4, 0xffb080); m.parent.remove(m); }
export async function tarPocket(g, first) {
  G = g; const room = g.room; if (S.flags.tarCleared) { S.flags.tarOpen = true; return; }
  S.flags.tarOpen = false; const plugs = [tarPlug(g, 0.9, 8.5), tarPlug(g, 47.1, 8.5)]; const gone = () => g.room !== room;
  await wait(0.7); if (gone()) return;
  g.sfx('membrane_tear', { pitch: 0.5 }); engine.shake(0.4); g.music('danger'); g.hud?.hint('TAR seals the exits! Clear the swarm!', 4);
  const waves = [
    [['spore', 14, 9], ['spore', 34, 11], ['staph', 24, 13], ['staph', 28, 4]],
    [['virus', 12, 5], ['virus', 38, 11], ['strep', 24, 13], ['spore', 20, 4], ['spore', 30, 12]],
  ];
  for (let i = 0; i < waves.length; i++) {
    g.floatText(24, 14, `WAVE ${i + 1}`, '#ffb080', { big: true }); g.sfx('enemy_alert', { pitch: 0.7 });
    const es = waves[i].map(([t, x, y]) => { const e = g.spawnEnemy(t, x, y, { sight: 30 }); e.aggro = true; particles.burst('smoke', x, y, 10, { speed: [1, 4], life: 0.8, size: 0.7, size1: 1.6, color: 0x3a3034, alpha: 0.6 }); return e; });
    await g.waitUntil(() => gone() || es.every((e) => !e.alive || e.weakened)); if (gone()) return; await wait(1.2); if (gone()) return;
  }
  // the queen drops from the ceiling
  await cut(true); g.music(null, { fade: 0.3 }); engine.shake(0.6); g.sfx('roar', { pitch: 1.3 });
  const Q = g.spawnEnemy('mite', 36, 14, { hpMul: 4, sight: 40 }); Q.name = 'DUST MITE QUEEN'; Q.title = 'Squatter of the Bronchi'; Q.plates = []; Q.armor = 0; Q.aggro = true; Q.vy = -12;
  await cam.to(Q.x - 2, 9, 14, 0.9, Q.x - 1, 9); await wait(0.4); Q.face?.set('evil');
  await g.hud?.bossTitle('DUST MITE QUEEN', 'SQUATTER OF THE BRONCHI', 2.2);
  cam.release(19); await cut(false); g.music('boss1'); g.hud?.bossBar(Q);
  g.hud?.hint('She CHARGES and STOMPS! Dodge the wind-ups, then punish. Eat her to steal her POUNCE!', 6);
  await g.waitUntil(() => gone() || !Q.alive); if (gone()) return;
  g.hud?.bossBar(null); S.flags.tarCleared = true; S.flags.tarOpen = true; plugs.forEach((m) => popPlug(g, m)); g.sfx('membrane_tear', { pitch: 0.7 });
  g.music('explore'); g.hud?.chapterCard('BRONCHUS CLEARED', 'The tar gives way'); save();
  await wait(2); if (!gone()) g.hud?.radio('Warden Tee', 'Nice work! The Vagus Nerve is just past that tar. Careful: it ZAPS anything in its lanes!', 7);
}

// ================= GULLET: peristalsis squeeze-waves sweep down the tube =================
export async function gullet(g, first) { G = g; if (first) { await wait(0.8); g.hud?.hint('PERISTALSIS! Squeeze waves crush everything downward. Shelter in the side pockets!', 6); } }
function bandMesh(room, w, h) { const m = new THREE.Mesh(new THREE.PlaneGeometry(h, w + 5), glowMat(0xff9ab4, 0.55)); m.rotation.z = Math.PI / 2; m.position.z = -0.7; room.group.add(m); return m; }
export function gulletUpdate(g, dt) {
  const room = g.room, R = rs(g, () => ({ bands: [], tick: 0 }));
  if (!R.bands.length) for (let i = 0; i < 3; i++) { const c = { x: 5.5, y: room.H - 6 - i * 15.3, w: 15, h: 4, vx: 0, vy: -13 }; room.currents.push(c); R.bands.push({ c, m: bandMesh(room, 15, 4) }); }
  const P = g.player; R.tick -= dt;
  for (const B of R.bands) {
    const c = B.c; if (!g.cutscene) { c.y -= dt * 5; if (c.y < -5) c.y += room.H + 1; } B.m.position.set(c.x + c.w / 2, c.y + c.h / 2, -0.7); B.m.material.opacity = 0.45 + Math.sin(engine.time * 9) * 0.1;
    if (Math.random() < dt * 10) particles.spawn('speed', { x: rand(c.x, c.x + c.w), y: c.y + c.h, vy: -14, life: 0.25, size: 0.8, add: true, color: 0xffd0dc });
    if (!g.cutscene && R.tick <= 0 && P && !P.dead && P.x > c.x && P.x < c.x + c.w && P.y > c.y && P.y < c.y + c.h) { R.tick = 0.5; burn(g, 5 * (1 - P.st.armor)); P.vy -= 3; g.sfx('engulf_mash', { pitch: 0.6, vol: 0.5 }); g.floatText(P.x, P.y + 1.3, 'SQUEEZE!', '#ffc0d0'); P.model.squash?.(0.3, 0); }
  }
}

// ================= STOMACH ACID SEA: a rising/falling acid tide =================
function acidMesh(room) {
  const grp = new THREE.Group(), W = room.W + 8, geo = new THREE.PlaneGeometry(W, 1); geo.translate(W / 2 - 4, 0.5, 0);
  const body = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xb8b838, transparent: true, opacity: 0.3, depthWrite: false })); body.position.set(0, -3, 0.9); body.renderOrder = 4;
  const back = new THREE.Mesh(geo.clone(), new THREE.MeshBasicMaterial({ color: 0x8a8a20, transparent: true, opacity: 0.45, depthWrite: false })); back.position.set(0, -3, -2.5);
  const sgeo = new THREE.PlaneGeometry(W, 0.35); sgeo.translate(W / 2 - 4, 0, 0); const surf = new THREE.Mesh(sgeo, new THREE.MeshBasicMaterial({ color: 0xf0f080, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); surf.position.z = 0.95; surf.renderOrder = 5;
  grp.add(body, back, surf); room.group.add(grp);
  return { set(y) { body.scale.y = back.scale.y = Math.max(0.01, y + 3); surf.position.y = y + Math.sin(engine.time * 2) * 0.06; } };
}
export async function acidSea(g, first) {
  G = g; g.acidY = 1.6;
  if (first) { await wait(0.8); g.hud?.hint('The ACID TIDE rises and falls! Wait for low tide to cross the trench under the fold.', 6); }
}
export function acidUpdate(g, dt) {
  const room = g.room, R = rs(g, () => ({ t: 0, y: 1.6, mesh: acidMesh(room), tick: 0, etick: 0, ph: 0 })); R.mesh.set(R.y); g.acidY = R.y;
  if (g.cutscene) return; R.t = (R.t + dt) % 20; const t = R.t, P = g.player;
  const u = t < 6 ? 0 : t < 10 ? ease.inOut((t - 6) / 4) : t < 16 ? 1 : 1 - ease.inOut((t - 16) / 4); R.y = 1.6 + 10.4 * u;
  const ph = t < 4 ? 0 : t < 10 ? 1 : t < 16 ? 2 : 3;
  if (ph !== R.ph) { R.ph = ph; if (ph === 1) { g.floatText(P.x, P.y + 1.6, 'The acid is RISING!', '#e8f070', { big: true }); g.sfx('bubble', { pitch: 0.5 }); engine.shake(0.3); } else if (ph === 3) g.floatText(P.x, P.y + 1.6, 'The tide goes out...', '#e8f0a0'); }
  if (Math.random() < dt * 14) particles.spawn('bubble', { x: rand(2, room.W - 2), y: R.y - rand(0, 0.6), vy: 1.2, life: 0.6, size: rand(0.15, 0.35), color: 0xe0e870 });
  R.tick -= dt; R.etick -= dt;
  if (P && !P.dead && P.y - P.R * 0.4 < R.y) {
    P.slowT = Math.max(P.slowT || 0, 0.3);
    if (R.tick <= 0) { R.tick = 0.25; const d = 3.5 * (1 - (P.st.acidRes || 0)); if (d > 0.05) { burn(g, d); g.sfx('poison_hit', { pitch: 1.3, vol: 0.35 }); particles.burst('poison', P.x, P.y, 3, { speed: [1, 3], life: 0.4, size: 0.3, color: 0xe0e870 }); if (!R.told) { R.told = true; g.floatText(P.x, P.y + 1.4, 'IT BURNS!', '#f0f070', { big: true }); } } else if (Math.random() < 0.1) g.floatText(P.x, P.y + 1.4, 'Acid-proof!', '#c8f0a0'); }
  }
  if (R.etick <= 0) { R.etick = 0.5; for (const e of g.entities) if (e.alive && e.team === 'enemy' && !e.def?.acidproof && !e.weakened && !e.isBoss && e.y < R.y) e.takeHit({ dmg: 3, type: 'poison', knock: 0, stun: 0.05 }, null); }
}

// ================= VAGUS NERVE: three lanes, electric pulses sweep left → right =================
const LANES = [[14, 18], [9, 13], [4, 8]];
export async function vagus(g, first) {
  G = g; const N = g.nurse; if (N) N.talkable = true;
  if (first) { await wait(0.8); g.hud?.hint('NERVE PULSES race down each lane! Switch lanes through the gaps, hide in alcoves, or DASH through.', 6); }
}
export function vagusUpdate(g, dt) {
  const room = g.room, R = rs(g, () => ({ lanes: LANES.map(([y0, y1], i) => {
    const h = y1 - y0 + 0.6, pulse = new THREE.Mesh(new THREE.PlaneGeometry(3.2, h), glowMat(0xc8d0ff, 1)); pulse.visible = false; pulse.position.set(0, (y0 + y1) / 2, 0.3); room.group.add(pulse);
    const core = new THREE.Mesh(new THREE.PlaneGeometry(1, h), glowMat(0xffffff, 1)); pulse.add(core);
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(room.W, 0.14), new THREE.MeshBasicMaterial({ color: 0xa8b8ff, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); rail.position.set(room.W / 2, (y0 + y1) / 2, -0.8); room.group.add(rail);
    return { y0, y1, st: 'idle', t: 1.5 + i * 1.6, x: 0, pulse, rail, hit: new Set() };
  }) }));
  if (g.cutscene) return; const P = g.player;
  for (const L of R.lanes) {
    L.t -= dt;
    if (L.st === 'idle') { L.rail.material.opacity = 0.12; if (L.t <= 0) { L.st = 'charge'; L.t = 0.9; g.sfx('charge_release', { pitch: 1.8, vol: 0.35 }); } }
    else if (L.st === 'charge') { L.rail.material.opacity = 0.12 + (1 - L.t / 0.9) * 0.5 * (0.6 + Math.sin(engine.time * 40) * 0.4); if (Math.random() < dt * 30) particles.spawn('spark', { x: rand(0.5, 3), y: rand(L.y0, L.y1), vx: rand(2, 6), vy: rand(-3, 3), life: 0.25, size: 0.3, add: true, color: 0xc8d8ff }); if (L.t <= 0) { L.st = 'fire'; L.x = -1.5; L.hit.clear(); L.pulse.visible = true; g.sfx('shockwave', { pitch: 1.7, vol: 0.45 }); } }
    else {
      L.x += dt * 22; L.pulse.position.x = L.x; L.pulse.scale.x = 1 + Math.sin(engine.time * 50) * 0.15; L.rail.material.opacity = 0.3;
      if (Math.random() < dt * 40) particles.spawn('spark', { x: L.x - rand(0, 1.5), y: rand(L.y0, L.y1), vx: rand(-6, -1), vy: rand(-4, 4), life: 0.3, size: 0.35, add: true, color: 0xd8e0ff });
      if (P && !P.dead && !L.hit.has(P) && Math.abs(P.x - L.x) < 1.3 + P.R * 0.4 && P.y > L.y0 - 0.5 && P.y < L.y1 + 0.5) { L.hit.add(P); if (P.takeHit({ dmg: 16, kx: 1, ky: 0.15, knock: 12, from: [L.x - 3, P.y] }, null)) { P.stun = Math.max(P.stun, 0.5); g.floatText(P.x, P.y + 1.4, 'ZAP!', '#c8d8ff', { big: true }); particles.burst('spark', P.x, P.y, 14, { speed: [3, 9], life: 0.4, size: 0.4, add: true, color: 0xd8e0ff }); } }
      for (const e of g.entities) if (e.alive && e.team === 'enemy' && !L.hit.has(e) && Math.abs(e.x - L.x) < 1.4 && e.y > L.y0 - 0.4 && e.y < L.y1 + 0.4) { L.hit.add(e); e.takeHit?.({ dmg: 12, kx: 1, ky: 0, knock: 6, stun: 0.6, type: 'proj', from: [L.x - 2, e.y] }, null); }
      if (L.x > room.W + 2) { L.st = 'idle'; L.t = rand(2.6, 5); L.pulse.visible = false; }
    }
  }
}

// ================= BRONCHIAL THRONE: SMOGGORATH =================
export async function smogThrone(g, first) {
  G = g; const P = g.player, room = g.room; if (S.flags.boss2) { g.boss = null; g.music('explore'); return; }
  const B = (g.boss = new Boss(g, 33, 7.5, 'boss_tar')); g.add(B); B.active = false; B.voice = 'boss'; B.headH = B.r * 0.95; g.onBossDefeated = () => smogDefeated(g, room);
  await cut(true); g.music(null);
  engine.rig.override = { x: 24, y: 8, z: 26, lx: 24, ly: 7.5 };
  await wait(0.6); B.roarAnim(); g.sfx('roar', { pitch: 0.7 }); engine.shake(0.6);
  particles.burst('smoke', B.x, B.y, 30, { speed: [3, 10], life: 1.6, size: 1.2, size1: 2.8, color: 0x3a3034, alpha: 0.7 }); await wait(1);
  await cam.to(P.x + 3, P.y + 0.5, 12, 1.2, P.x + 2, P.y);
  await say(phagoo(), '*cough* *cough* ...it smells like Papa\'s burnt toast in here.', { expr: 'sick' });
  await cam.to(B.x - 1, B.y + 1, 15, 1.4, B.x, B.y);
  await say(B, 'Hhhhkk... a little... white... SNACK. The Shadow King promised me these lungs. ALL of them.', { expr: 'evil' });
  await say(phagoo(), 'The Shadow King? You mean MALIGNUS! Where did he go?!', { expr: 'angry' });
  B.face.set('smug'); await say(B, 'Down... to the drum that never stops... Hhhkk-hk-hk. You won\'t live to hear it.', { expr: 'smug' });
  B.roarAnim(); g.sfx('roar', { pitch: 0.8 }); engine.shake(0.8); g.music('boss1');
  await g.hud?.bossIntro('SMOGGORATH', 'THE TAR TITAN');
  await cam.to(24, 8, 19, 1, 24, 7.5);
  g.hud?.radio('Captain Myo', 'Rookie! Same drill as the gums: shoot the tar plates off, then unload on the glowing core! Stay OUT of the smog clouds!', 7);
  cam.release(19); await cut(false); if (g.room !== room) return; B.active = true; g.hud?.bossBar(B);
  g.hud?.hint('Shoot off the plates · Dodge the marked smog clouds (they poison & slow) · Charged punches!', 6);
}
export function smogUpdate(g, dt) {
  const B = g.boss; if (!B || B.type !== 'boss_tar' || !B.alive) return;
  if (Math.random() < dt * (B.phase === 2 ? 6 : 3)) particles.spawn('smoke', { x: rand(2, g.room.W - 2), y: rand(1, g.room.H - 1), vx: rand(-0.5, 0.5), vy: 0.3, life: 2.4, size: 1.6, size1: 3.2, color: 0x2e2628, alpha: 0.25 });
  if (B.phase === 1 && B.hp <= B.maxHp * 0.5 && !B.transitioning) smogPhase2(g);
}
async function smogPhase2(g) {
  const B = g.boss, P = g.player, room = g.room; B.transitioning = true; B.active = false; await cut(true);
  g.music(null, { fade: 0.3 }); B.roarAnim(); g.sfx('roar', { pitch: 0.6 }); engine.shake(0.9); g.hud?.flash('#ff7030', 0.4);
  await cam.to(B.x - 4, B.y + 1, 15, 0.8, B.x - 3, B.y);
  await say(B, 'HHHKK... you think you can BREATHE in MY lungs?!', { expr: 'angry', big: true });
  const fog0 = g.scene.fog.density; g.sfx('toxin_cloud', { pitch: 0.5 });
  for (let i = 0; i < 40; i++) particles.spawn('smoke', { x: rand(1, room.W - 1), y: rand(1, room.H - 1), vx: rand(-1, 1), life: 3, size: 2, size1: 4, color: 0x221c1e, alpha: 0.55 });
  let t = 0; const thick = engine.on((dt) => { t += dt; g.scene.fog.density = fog0 + Math.min(1, t) * 0.05; if (t > 1) thick(); });
  await cam.to(P.x + 1, P.y + 0.5, 11, 0.8, P.x, P.y);
  await say(phagoo(), '*cough* I can\'t... see a thing...', { expr: 'sick' });
  g.hud?.radio('Warden Tee', 'Hang on, rookie! T-CELL SQUAD... OPEN THE AIRWAYS!', 4); await wait(1);
  const squad = [0, 1, 2].map((i) => { const c = g.add(new CellNPC(g, -2 - i * 1.5, 4 + i * 3, { name: 'T-Cell', voice: 'npc', R: 0.6, color: 0xeef3ff, sheen: 0x8ab0ff, speed: 16, face: { brows: true } })); c.model.face.set('determined'); return c; });
  await cam.to(room.W / 2 - 6, 8, 20, 0.8, room.W / 2 - 6, 7.5);
  squad.forEach((c, i) => c.moveTo(room.W - 8, 3 + i * 4, 16).then(() => g.removeEntity(c)));
  const clear = engine.on((dt) => { for (const c of squad) if (c.alive && Math.random() < 0.6) particles.spawn('ring', { x: c.x, y: c.y, life: 0.4, size: 0.4, size1: 3, add: true, color: 0xd8e8ff }); g.scene.fog.density = Math.max(fog0 + 0.012, g.scene.fog.density - dt * 0.03); });
  g.sfx('current_whoosh', { pitch: 1.2 }); await wait(2.2); clear(); thick(); g.scene.fog.density = fog0 + 0.012;
  await cam.to(P.x + 2, P.y + 0.5, 13, 0.8, P.x + 1, P.y);
  await say(phagoo(), 'Thanks, Warden! ...Okay, smog-breath. ROUND TWO!', { expr: 'determined', big: true });
  cam.release(19); await cut(false); if (g.room !== room) return; B.phase = 2; B.active = true; B.transitioning = false; g.music('boss2'); B.enrage();
  g.hud?.hint('Smoggorath is ENRAGED: more smog, more spit. Keep moving!', 5);
}
async function smogDefeated(g, room) {
  const B = g.boss, P = g.player; await cut(true); g.music(null, { fade: 1 });
  await cam.to(B.x - 4, B.y + 1, 16, 1, B.x - 2, B.y);
  await say(phagoo(), 'It\'s wheezing... NOW! Time to EAT!', { expr: 'determined' });
  await cut(false); g.hud?.objective('Press E near Smoggorath and MASH E to engulf it!');
  await g.waitUntil(() => B.eaten || g.room !== room); if (g.room !== room) return;
  g.hud?.objective(null); await cut(true); g.sfx('engulf_done', { pitch: 0.45 }); engine.shake(0.6);
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), cellMaterial({ color: 0xf7f3ff, sheen: 0xc9b8ff, opacity: 0.75, core: 0.3, wobble: 0.06 })); bubble.position.set(B.x, B.y, 0); g.scene.add(bubble);
  let t = 0; await new Promise((r) => { const off = engine.on((dt) => { t += dt; const u = clamp(t / 2.4); bubble.material.userData.u && (bubble.material.userData.u.uTime.value += dt); bubble.scale.setScalar(B.r * 1.4 * (1 + Math.sin(t * 8) * 0.04 * (1 - u)) * (1 - u * 0.82) + 0.3); B.obj.scale.setScalar(Math.max(0.05, 1 - u * 0.92)); if (Math.random() < 0.7) particles.spawn('smoke', { x: B.x + rand(-2, 2) * (1 - u), y: B.y + rand(-2, 2) * (1 - u), life: 0.8, size: 0.6, vy: 1, color: 0x3a3034, alpha: 0.6 }); bubble.position.x = B.x + (P.x - B.x) * u; bubble.position.y = B.y + (P.y - B.y) * u; B.obj.position.copy(bubble.position); if (t > 2.4) { off(); r(); } }); });
  g.scene.remove(bubble); bubble.geometry.dispose(); g.removeEntity(B); g.sfx('burp', { pitch: 0.55 }); g.sfx('digest_done'); P.model.squash(0.8); engine.shake(0.5);
  particles.burst('smoke', P.x, P.y + 0.6, 14, { speed: [1, 3], life: 1.2, size: 0.6, size1: 1.4, color: 0x3a3034, alpha: 0.5 }); particles.burst('sparkle', P.x, P.y, 40, { add: true, speed: [3, 10], life: 1, size: 0.5, color: 0xffc080 });
  // rewards: third passive slot, size, mats, glucose
  S.flags.boss2 = true; S.flags.boss2Slot = true; S.size = Math.min(1.45, S.size + 0.05); for (const id of Object.keys(S.mutations)) if (MUTATIONS[id]?.type === 'passive') autoEquip(id);
  for (const [k, v] of Object.entries({ protein: 12, lipid: 8, enzyme: 6 })) S.mats[k] = (S.mats[k] || 0) + v; g.dropGlucose(P.x, P.y + 1, 340);
  bus.emit('stats'); bus.emit('equip'); P.refreshStats(); P.hp = P.maxHp; trophy('boss2'); awardWeapon(g, 'lyso_shotgun');
  g.hud?.unlockCard('part_lysosome', 'MAJOR UPGRADE', 'GENE SLOT III', 'Smoggorath\'s tarry DNA unlocked an extra PASSIVE mutation slot! +Size, +Health, +340 glucose & rare enzymes.');
  await wait(3); if (g.room !== room) return;
  const W = g.add(warden(g, 2, 8)); W.talkable = false; await W.moveTo(P.x - 3, P.y, 9);
  await say(W, 'Would you look at that. Clear skies! Er... clear bronchi. You did it, rookie!', { expr: 'joy' });
  await say(phagoo(), 'It said the Shadow King went down to "the drum that never stops"...', { expr: 'determined' });
  await say(W, 'The drum... that\'s the HEART. But a tumour never takes the straight road: it seeds the lymph first, then bone, then liver.', { expr: 'shock' });
  await say(W, 'See that tar trickling out the RIGHT side? Bronchial lymphatics. It drains to the hilar lymph node. Follow the tar, kid.', { expr: 'determined' });
  await say(W, 'And you swam through that smog so fast... you\'ve got a DASH in you now. Those lymph valves only part for a heartbeat.', { expr: 'happy' });
  await say(phagoo(), 'Hang on, Mama. Papa. I\'m coming!', { expr: 'determined', big: true });
  save(); await cut(false); W.talkable = true; g.music('victory');
  if (!hasSkill('dash')) { grantSkill('dash'); save(); }
  setTimeout(() => { if (g.room === room) { g.hud?.chapterCard('CHAPTER II CLEARED', 'The airways breathe again'); g.hud?.objective('Follow the tar trail RIGHT, into the lymphatics', 12); } }, 5200);
}
