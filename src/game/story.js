// Story & cinematics for Chapter 1.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { input } from '../core/input.js';
import { particles } from '../gfx/particles.js';
import { shockwave, glowBall } from '../gfx/fx.js';
import { part, partInPlace } from '../gfx/assets.js';
import { upgradeMaterial } from '../gfx/materials.js';
import { CellNPC, Firefighter } from '../entities/npc.js';
import { Entity } from '../entities/entity.js';
import { S, save, trophy, addMutation, autoEquip, bus } from './state.js';
import { grantWeapon, refillAmmo, WEAPONS } from './arsenal.js';
import { rand, TAU, ease, damp, clamp, pick } from '../core/math.js';
import { Boss } from '../entities/boss.js';
import { TrainingProp } from '../entities/training.js';

let G = null; // game
const cam = {
  async to(x, y, z, dur = 1.5, lx = x, ly = y, focus) {
    const R = engine.rig, c = engine.camera, from = R.override ? { ...R.override } : { x: c.position.x, y: c.position.y, z: c.position.z, lx: R.x, ly: R.y };
    const o = (R.override = { ...from }); let t = 0;
    await new Promise((res) => { const off = engine.on((dt, raw) => { t += raw; const u = ease.inOut(clamp(t / dur)); o.x = from.x + (x - from.x) * u; o.y = from.y + (y - from.y) * u; o.z = from.z + (z - from.z) * u; o.lx = from.lx + (lx - from.lx) * u; o.ly = from.ly + (ly - from.ly) * u; o.focus = focus; if (t >= dur) { off(); res(); } }); });
  },
  release(z = 17) { const R = engine.rig, c = engine.camera; R.override = null; R.x = c.position.x; R.y = c.position.y - 0.6; R.z = c.position.z; R.tz = z; },
};
async function cut(on) { G.cutscene = on; if (G.player) { G.player.control = !on; if (on) { G.player.punch = null; G.player.charging = false; G.player.spinning = false; } } G.hud?.letterbox(on); }
const say = (sp, t, o) => G.say(sp, t, o), wait = (s) => G.wait(s), choose = (sp, o, x) => G.choose(sp, o, x);
function phagoo() { const P = G.player; return { get x() { return P.x; }, get y() { return P.y; }, headH: P.R * 1.7, model: P.model, voice: 'phagoo', name: 'PHAGOO' }; }

// ================= HOME: family + explosion =================
export async function home(g, first, o) {
  G = g; const P = g.player; P.model.addHat('heli'); if (!P.model.acc.lolli) P.model.addLollipop();
  const dad = (g.dad = g.add(new CellNPC(g, 15, 9.5, { name: 'Papa Phago', voice: 'dad', R: 1.0, face: { mustache: true, brows: true, browThick: 1.3, eyeSize: 0.9, mouthY: 8 }, opacity: 0.93 })));
  const mom = (g.mom = g.add(new CellNPC(g, 24, 9.8, { name: 'Mama Cyta', voice: 'mom', R: 0.85, puffs: true, face: { lashes: true, eyeSize: 1.0 }, sheen: 0xffb8e8, color: 0xfff6fb })));
  dad.wander = [15, 9.5]; mom.wander = [24, 9.8];
  for (let i = 0; i < 10; i++) { const c = g.add(new CellNPC(g, rand(5, 55), rand(3, 15), { R: rand(0.45, 0.75), voice: 'npc', face: { eyeSize: rand(0.8, 1.1), lashes: Math.random() < 0.4 } })); c.wander = [c.x, c.y]; c.civ = true; c.model.face.set(pick(['happy', 'neutral', 'joy'])); }
  P.x = 19.5; P.y = 8.5; g.mood = 'happy';
  await cut(true); engine.rig.override = { x: 30, y: 9, z: 34, lx: 30, ly: 9 };
  g.hud?.fadeFrom(2.5);
  g.hud?.caption('Somewhere inside a human body...', 3.2);
  await cam.to(20, 9.2, 22, 4.5, 19.5, 8.5); await cam.to(19.5, 9.4, 13, 2.5, 19.5, 8.8);
  dad.lookAt = P; mom.lookAt = P;
  await say(dad, 'Who\'s the bravest little white blood cell in the whole bloodstream?', { expr: 'happy' });
  const c1 = await choose(phagoo(), [{ text: 'ME!! It\'s me!!', value: 0 }, { text: '...Dad, it\'s you.', value: 1 }, { text: '*licks lollipop loudly*', value: 2 }], { timeout: 7 });
  if (c1 === 0) { P.model.face.set('joy', 2); particles.burst('sparkle', P.x, P.y + 0.6, 10, { add: true, speed: [2, 4], life: 0.6, size: 0.35 }); await say(dad, 'THAT\'S MY BOY! *mustache wiggles with pride*', { expr: 'laugh' }); }
  else if (c1 === 1) { await say(dad, 'D\'awww... *sniff* ...no crying. Immune cells don\'t cry.', { expr: 'sob' }); await say(mom, 'He cries at every sunrise.', { expr: 'smug' }); }
  else { P.model.face.set('yum', 2); g.sfx('engulf_mash', { pitch: 1.6 }); await say(dad, '...He gets that from your side of the family.', { expr: 'smug' }); await say(mom, 'Excuse me?!', { expr: 'shock' }); }
  await say(mom, 'Okay, my little propeller. Go play! But stay close to us, alright?', { expr: 'happy' });
  cam.release(15); await cut(false);
  g.hud?.hint('WASD to float  ·  Mouse to look  ·  SHIFT to swim faster', 6);
  setTimeout(() => g.hud?.hint('Swim close and press E to talk', 5), 6500);
  g.homeTalk = { dad: 0, mom: 0 }; g.homeTimer = 0;
  dad.talkable = true; mom.talkable = true;
  dad.onTalk = () => homeTalk(g, 'dad'); mom.onTalk = () => homeTalk(g, 'mom');
  g.room.def.update = (gg, dt) => { if (!g.busy && !g.cutscene) g.homeTimer += dt; if (!g.exploded && ((g.homeTalk.dad >= 2 && g.homeTalk.mom >= 2) || g.homeTimer > 75)) explosion(g); };
}
async function homeTalk(g, who) {
  if (g.busy || g.exploded) return; g.busy = true; const P = g.player; P.control = false; const dad = g.dad, mom = g.mom, ph = phagoo();
  const n = g.homeTalk[who]++;
  if (who === 'dad') {
    if (n === 0) {
      await say(dad, 'Son. A white blood cell must always remember three rules.', { expr: 'determined' });
      await say(dad, 'One: protect the body. Two: never eat anything that WINKS at you.', { expr: 'determined' });
      const c = await choose(ph, [{ text: 'What\'s rule three?' }, { text: 'Why would food wink??' }]);
      if (c === 0) { await say(dad, 'Three is... um.', { expr: 'sweat' in {} ? 'neutral' : 'scared' }); await say(dad, 'Your mother knows three.', { expr: 'smug' }); }
      else { await say(dad, 'EXACTLY. Suspicious food. Very suspicious.', { expr: 'angry' }); }
    } else if (n === 1) {
      await say(dad, 'Want to see my mustache do the wave?', { expr: 'joy' });
      const c = await choose(ph, [{ text: 'YES!!!' }, { text: 'Please no.' }]);
      if (c === 0) { dad.model.squash(0.5); g.sfx('flex_pose', { pitch: 1.4 }); particles.burst('note', dad.x, dad.y + 1.4, 5, { speed: [1, 2], life: 1, size: 0.45 }); await say(dad, '*the mustache ripples majestically*', { expr: 'flex', noName: false }); P.model.face.set('laugh', 1.5); await say(dad, 'One day you\'ll grow one too.', { expr: 'happy' }); await say(ph, 'Dad. We\'re cells.', { expr: 'neutral' }); await say(dad, 'And I\'M a cell with a MUSTACHE.', { expr: 'smug' }); }
      else { await say(dad, '*the mustache droops sadly*', { expr: 'sad' }); }
    } else await say(dad, pick(['Proud of you, champ.', 'Rule two! Remember rule two!', 'Hmm... the current feels heavy today.']), { expr: 'happy' });
  } else {
    if (n === 0) {
      await say(mom, 'Sweetie! Don\'t lick the lollipop while swimming, you\'ll get sugar in your membrane!', { expr: 'shock' });
      const c = await choose(ph, [{ text: 'Okay mama~' }, { text: '*licks it LOUDER*' }]);
      if (c === 0) { mom.model.face.set('love', 1.5); await say(mom, 'That\'s my good boy!', { expr: 'love' }); }
      else { g.sfx('engulf_mash', { pitch: 1.8 }); P.model.face.set('yum', 1.5); await say(mom, 'PHAGOO!! ...Hehe. You\'re exactly like your father.', { expr: 'laugh' }); }
    } else if (n === 1) {
      await say(mom, 'Stay close to us today, okay? The current feels... strange.', { expr: 'sad' });
      const c = await choose(ph, [{ text: 'I\'ll stay close, promise!' }, { text: 'I\'m brave! I can go ANYWHERE!' }]);
      if (c === 0) { await say(mom, '*squishes you in a big membrane hug*', { expr: 'love' }); particles.burst('heart', P.x, P.y + 0.8, 6, { speed: [1, 3], life: 1, size: 0.4 }); g.sfx('heal', { pitch: 1.3 }); }
      else { await say(mom, 'Brave, yes. But brave cells still hold their mama\'s hand.', { expr: 'happy' }); }
      await say(mom, 'Oh! And rule three is: "Always find your way home."', { expr: 'happy' });
    } else await say(mom, pick(['Hmm? Need a hug?', 'Don\'t swim too far, sweetie!', 'Your hat is crooked~ there.']), { expr: 'happy' });
  }
  if (g.homeTalk.dad >= 2 && g.homeTalk.mom >= 2) trophy('family');
  P.control = true; g.busy = false;
}
async function explosion(g) {
  g.exploded = true; while (g.busy) await wait(0.1); const P = g.player, dad = g.dad, mom = g.mom; await cut(true);
  await wait(0.8); dad.model.face.set('neutral'); mom.model.face.set('neutral');
  g.music(null, { fade: 0.5 }); await say(mom, '...Did you hear that?', { expr: 'scared' });
  g.sfx('heartbeat', { pitch: 0.6 }); engine.shake(0.2); await wait(1.1); g.sfx('heartbeat', { pitch: 0.5 }); engine.shake(0.3); await wait(0.9);
  // BOOM
  g.sfx('explosion_big'); g.hud?.flash('#fff', 0.9); engine.shake(1); engine.freeze(0.25); engine.timeScale = 0.35;
  shockwave(g.scene, 4, 9, 1, 40, 1.4, 0xffd0c0, -2); glowBall(g.scene, 2, 9, -3, 3, 0xff8060, 1);
  for (const e of g.entities) if (e !== P && e.vx !== undefined) { e.push(rand(6, 14), rand(-4, 4)); e.model?.face?.set('scared'); }
  P.push(8, 2); particles.burst('smoke', 4, 9, 40, { speed: [4, 14], life: 2, size: 2, size1: 4, color: 0x401018, alpha: 0.8 });
  g.blastRBC(4, 9, 30, 120); await wait(0.6); engine.timeScale = 1;
  g.music('panic'); g.sfx('scream_crowd'); g.mood = 'scared'; P.model.face.set('scared', 3);
  // Malignus rises
  const M = spawnMalignus(g, -4, 9, -5); await cam.to(10, 9, 26, 1.6, 4, 9);
  g.hud?.bossTitle('MALIGNUS', 'The Tumor King', 3); g.sfx('roar'); engine.shake(0.6); await wait(2.4);
  for (const e of g.entities) if (e.civ) { e.wander = null; e.goal = [rand(70, 90), rand(3, 15)]; e.speed = rand(6, 10); e.model.face.set(pick(['cry', 'scared', 'shock'])); }
  g.bark(dad, 'Get behind me!!', { expr: 'angry' }); g.bark(mom, 'PHAGOO!!', { expr: 'scared' });
  // crabs swarm
  const crabs = []; for (let i = 0; i < 4; i++) { const c = g.spawnEnemy('crab', rand(1, 5), rand(4, 14), { noWeak: true }); c.cutsceneOnly = true; crabs.push(c); }
  await cam.to(17, 9.2, 18, 1.2, 17, 9);
  // a crab grabs PHAGOO
  const cr = crabs[0]; cr.x = P.x - 2.5; cr.y = P.y; cr.facing = 1; cr.state = 'snapwind'; g.sfx('crab_snap');
  await wait(0.5); cr.state = 'snap'; cr.snapEnd = 99; g.sfx('crab_snap'); P.model.face.set('cry', 3); g.say(phagoo(), 'WAAAH!! LET GO!!', { expr: 'cry', dur: 1.2 });
  let grabT = 0; const holdOff = engine.on((dt) => { grabT += dt; P.x = cr.x + 1.4 + Math.sin(grabT * 30) * 0.05; P.y = cr.y + 0.2; P.vx = P.vy = 0; }); await wait(1.2);
  // DAD HAMMER
  await say(dad, 'NOBODY TOUCHES MY SON!!', { expr: 'angry', shake: true, big: true, dur: 1 });
  g.hud?.cutIn('PAPA HAMMER!!', null); const ham = attachTool(dad, 'hammer', 2.2); g.sfx('bulk_up', { pitch: 0.7 }); await wait(0.5);
  dad.goal = [cr.x + 0.5, cr.y + 2]; await wait(0.35); ham.rotation.z = -2.4; await swingTo(ham, 0.9, 0.18);
  g.sfx('hammer_smash'); engine.freeze(0.2); engine.shake(1); particles.impact(cr.x, cr.y, 0, 3); shockwave(g.scene, cr.x, cr.y, 0.5, 6, 0.5, 0xfff0c0);
  holdOff(); cr.push(-30, -6); cr.stunT = 3; P.push(6, 3); P.model.face.set('shock', 1.5); g.floatText(cr.x, cr.y + 1, 'BONK!!', '#ffd36b', { big: true });
  await wait(1); dad.goal = null; detachTool(ham);
  await say(dad, 'Cyta! Take him and RUN!', { expr: 'angry' });
  await say(mom, 'Come here, baby!!', { expr: 'scared' });
  await g.loadRoom('panic', null, { wipe: 'R' });
}
function spawnMalignus(g, x, y, z) {
  const grp = new THREE.Group(); const m = part('cancer', 'cancer', () => new THREE.Mesh(new THREE.IcosahedronGeometry(4, 1)));
  m.traverse((c) => { if (c.isMesh) c.material = upgradeMaterial(c.material, { emissive: 0xff1a80, emissiveIntensity: 2.2, wobble: 0.08, sheen: 0x8a2060 }); }); grp.add(m);
  for (let i = 1; i <= 6; i++) { const t = partInPlace('cancer', 'tendril_' + i); if (t) { t.traverse((c) => { if (c.isMesh) c.material = upgradeMaterial(c.material, { emissive: 0xff1a80, emissiveIntensity: 1.4, wobble: 0.1 }); }); grp.add(t); } }
  const f = new (G.FaceClass)({ size: 256, ink: '#000', brows: true, eyeSize: 1.3 }); f.set('evil'); const fm = G.faceDecal(f, 4.05, 1.1); grp.add(fm);
  grp.scale.setScalar(1.6); grp.position.set(x, y, z); g.scene.add(grp);
  const light = new THREE.PointLight(0xff2080, 60, 30, 1.6); light.position.set(x + 4, y, z + 6); g.scene.add(light);
  const ent = { grp, light, face: f, t: 0 };
  const off = engine.on((dt) => { ent.t += dt; f.update(dt); grp.rotation.z = Math.sin(ent.t * 0.6) * 0.06; grp.children.forEach((c, i) => { if (i) { c.rotation.z = Math.sin(ent.t * 1.4 + i) * 0.25; } }); m.traverse((c) => c.material?.userData?.u && (c.material.userData.u.uTime.value += dt)); light.intensity = 50 + Math.sin(ent.t * 5) * 15; if (!grp.parent) off(); });
  G.malignus = ent; return ent;
}
function attachTool(npc, file, scale) {
  const t = part(file, file, () => new THREE.Mesh(new THREE.BoxGeometry(1, 0.4, 0.4))); t.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { cell: true, opacity: 0.95, core: 0.8, color: 0xffffff, sheen: 0xd0c0ff, wobble: 0.02 }); c.castShadow = true; } });
  const piv = new THREE.Group(); piv.add(t); t.scale.setScalar(scale * 0.5); piv.position.set(npc.model.R * 0.9, 0.2, 0.4); npc.model.root.add(piv);
  if (npc.model.arms[1]) npc.model.arms[1].setVisible(false);
  particles.burst('sparkle', npc.x + 1, npc.y, 16, { add: true, speed: [2, 6], life: 0.5, size: 0.4 }); G.sfx('mutation', { pitch: 0.8 });
  piv.userData.npc = npc; return piv;
}
function detachTool(piv) { piv.parent?.remove(piv); piv.userData.npc?.model.arms[1]?.setVisible(true); }
function swingTo(o, z, dur) { return new Promise((r) => { const z0 = o.rotation.z; let t = 0; const off = engine.on((dt, raw) => { t += raw; o.rotation.z = z0 + (z - z0) * ease.out(clamp(t / dur)); if (t >= dur) { off(); r(); } }); }); }

// ================= PANIC: playable escape =================
export async function panic(g, first) {
  G = g; const P = g.player; g.music('panic'); g.mood = 'scared';
  const mom = (g.mom = g.add(new CellNPC(g, 4, 6.5, { name: 'Mama Cyta', voice: 'mom', R: 0.85, puffs: true, face: { lashes: true }, sheen: 0xffb8e8, color: 0xfff6fb, speed: 7 })));
  P.x = 6; P.y = 6.5; mom.lookAt = P;
  spawnMalignus(g, -8, 6, -6); g.malignus.grp.scale.setScalar(1.2);
  for (let i = 0; i < 14; i++) { const c = g.add(new CellNPC(g, rand(8, 60), rand(2, 10), { R: rand(0.45, 0.7), speed: rand(5, 8), face: { lashes: Math.random() < 0.4 } })); c.civ = true; c.goal = [rand(120, 130), rand(2, 10)]; c.model.face.set(pick(['cry', 'scared', 'shock', 'sob'])); }
  await cut(true); engine.rig.override = null; engine.snapCamera();
  mom.arms = [{ x: 0.9, y: -0.1, z: 0.3 }, null]; // holding hand
  await say(mom, 'Hold on to me! Swim, sweetie, SWIM!', { expr: 'scared' });
  await cut(false); g.hud?.hint('WASD to swim · hold SHIFT to swim faster!', 4);
  g.panic = { stage: 0, t: 0, chase: -12, momFollow: true };
}
export async function panicUpdate(g, dt) {
  const st = g.panic; if (!st) return; const P = g.player, mom = g.mom; st.t += dt;
  // Malignus creeps right in the background
  st.chase += dt * (st.stage >= 2 ? 3.2 : 1.6); if (st.chase < P.x - 22) st.chase = P.x - 22;
  if (g.malignus) { g.malignus.grp.position.x = st.chase; g.malignus.light.position.x = st.chase + 4; }
  if (!g.cutscene && P.x < st.chase + 6 && !P.dead) P.takeHit({ dmg: 12, kx: 1, ky: 0.2, knock: 14, from: [st.chase, P.y] });
  if (st.momFollow && mom) { mom.goal = [P.x - 1.1, P.y + 0.1]; mom.speed = 9; }
  // stage 1: crab blocks the path → mom's needle
  if (st.stage === 0 && P.x > 30) {
    st.stage = 1; await cut(true); P.vx = 0; st.momFollow = false;
    const c = g.spawnEnemy('crab', 40, P.y, { noWeak: true, hpMul: 0.6 }); c.facing = -1; c.state = 'snapwind'; c.snapAt = 1e9; g.sfx('crab_snap'); particles.spawn('exclaim', { x: c.x, y: c.y + 1.6, life: 0.8, size: 0.8 });
    await cam.to(36, P.y + 0.8, 15, 0.6, 36, P.y);
    await say(mom, 'Stay away from my baby!!', { expr: 'angry', shake: true });
    g.hud?.cutIn('MAMA NEEDLE!!', null); const nd = attachTool(mom, 'needle', 2.6); mom.goal = [c.x - 2.6, c.y]; await wait(0.5);
    nd.position.x += 1.4; g.sfx('needle_pierce'); engine.freeze(0.2); engine.shake(0.7); particles.impact(c.x - 0.8, c.y, 0, 2.2, 0xffd0f0); c.hp -= 20; for (const u of c.us) u.uFlash.value = 1; c.push(8, 0);
    await wait(0.4); g.sfx('roar', { pitch: 1.8, vol: 0.6 }); c.face?.set('angry'); g.floatText(c.x, c.y + 1.4, '!!!', '#ff6a6a', { big: true }); c.state = 'chase'; c.aggro = true;
    await wait(0.4); detachTool(nd);
    await say(mom, 'It\'s only getting angrier... PHAGOO, RUN! Go AROUND it! I\'ll be right behind you!', { expr: 'scared', big: true });
    cam.release(16); await cut(false); g.hud?.hint('Dodge around the crab! Hold SPACE then release to SPIN-PUSH things away!', 5);
    st.crab = c; mom.goal = [c.x - 3, c.y + 2];
    g.momFight = engine.on((dt) => { if (!mom.alive || !c.alive) return; mom.goal = [c.x - 2.2 + Math.sin(engine.time * 3) * 0.6, c.y + 1.2]; if (Math.random() < dt * 1.5) { c.push(3, 0); g.sfx('needle_pierce', { vol: 0.4 }); particles.impact(c.x - 0.8, c.y + 0.4, 0, 0.6); } });
    // second wave of crabs
    for (let i = 0; i < 3; i++) g.spawnEnemy('crab', 60 + i * 14, rand(3, 9), { noWeak: true, hpMul: 0.5 });
  }
  if (st.stage === 1 && P.x > 70) { st.stage = 2; g.bark(mom, 'Keep going, sweetie! I\'m coming!!', { expr: 'scared' }); g.sfx('scream_crowd', { vol: 0.5 }); engine.shake(0.4); }
  if (st.stage === 2 && P.x > 108) {
    st.stage = 3; g.momFight?.(); await cut(true);
    // the separation: a violent current sweeps PHAGOO away
    g.sfx('current_whoosh'); g.sfx('explosion_big', { vol: 0.6, pitch: 1.3 }); engine.shake(0.8);
    const m2 = g.add(new CellNPC(g, P.x - 9, P.y + 2, { name: 'Mama Cyta', voice: 'mom', R: 0.85, puffs: true, face: { lashes: true }, sheen: 0xffb8e8, color: 0xfff6fb, speed: 9 }));
    const d2 = g.add(new CellNPC(g, P.x - 11, P.y - 1, { name: 'Papa Phago', voice: 'dad', R: 1.0, face: { mustache: true, brows: true, browThick: 1.3, eyeSize: 0.9, mouthY: 8 }, speed: 9 }));
    m2.goal = [P.x - 3, P.y + 1]; d2.goal = [P.x - 4, P.y - 0.5]; await cam.to(P.x - 3, P.y + 0.6, 14, 0.8, P.x - 3, P.y);
    await say(d2, 'PHAGOO!! Grab my hand!!', { expr: 'scared', big: true, dur: 1 });
    m2.arms = [null, { x: 2.4, y: 0.2, z: 0.3, thin: 0.5 }]; P.model.face.set('cry', 6);
    const sweep = engine.on((dt) => { P.vx = 16; P.vy = -2; P.model.spinA += dt * 9; });
    await say(m2, 'PHAGOOOOOO!!!', { expr: 'cry', big: true, shake: true, dur: 1.2 });
    await wait(0.6); g.hud?.flash('#000', 1.2); await wait(1); sweep();
    P.model.spinA = 0; P.model.propBroken = true; if (P.model.acc.lolli) { P.model.acc.lolli.parent?.remove(P.model.acc.lolli); P.model.acc.lolli = null; }
    if (P.model.acc.hat) { P.model.acc.hat.rotation.z = -0.5; P.model.acc.hat.position.x = 0.2; }
    S.flags.intro = true; g.panic = null;
    if (g.malignus) { g.malignus.grp.parent?.remove(g.malignus.grp); g.malignus.light.parent?.remove(g.malignus.light); g.malignus = null; }
    await g.loadRoom('lonely', null, { wipe: 'fade' });
  }
}

// ================= LONELY: crying, firefighter appears =================
export async function lonely(g, first) {
  G = g; const P = g.player; if (S.flags.metMyo) return;
  P.model.propBroken = true; g.mood = 'sob'; P.speedMul = 0.55; await cut(true);
  P.model.face.set('cry', 99);
  g.hud?.caption('...', 2);
  engine.rig.override = { x: P.x + 3, y: P.y + 0.5, z: 9, lx: P.x, ly: P.y }; await wait(1.2);
  g.sfx('cry'); const tears = engine.on((dt) => { if (Math.random() < dt * 14 && g.mood === 'sob') { const s = Math.random() < 0.5 ? -1 : 1; particles.spawn('tear', { x: P.x + s * P.R * 0.5, y: P.y + P.R * 0.2, z: 1, vx: s * rand(1, 2.5), vy: rand(0.5, 2), grav: -4, life: 1, size: 0.3, drag: 0.5 }); } });
  g.lonelyTears = tears;
  await say(phagoo(), 'Mama...? Papa...?', { expr: 'sob', whisper: true });
  await say(phagoo(), '*sniff* ...my lollipop is gone too...', { expr: 'cry', whisper: true });
  await cam.to(P.x + 2, P.y + 0.6, 14, 2, P.x + 2, P.y);
  cam.release(14); await cut(false); P.model.face.hold = 0; g.hud?.hint('Keep swimming...', 4);
  g.triggers.push({ x: 40, y: 0, w: 6, h: 9, fn: () => meetMyo(g) });
}
async function meetMyo(g) {
  const P = g.player; await cut(true); P.vx = 0; P.vy = 0;
  g.sfx('heartbeat', { pitch: 0.4 }); engine.shake(0.3); await wait(0.6); g.sfx('heartbeat', { pitch: 0.4 }); engine.shake(0.4); P.model.face.set('scared', 3);
  await say(phagoo(), 'W-who\'s there?!', { expr: 'scared' });
  const M = (g.myo = g.add(new Firefighter(g, P.x + 12, P.y + 1))); M.lookAt = P; M.face.set('determined');
  g.music('firefighter'); g.sfx('alarm', { vol: 0.4, pitch: 0.8 });
  await cam.to(P.x + 4, P.y + 1, 15, 0.6, P.x + 4, P.y + 0.5);
  await M.moveTo(P.x + 3.2, P.y + 0.5, 14); M.setPose('flex'); g.sfx('flex_pose'); engine.shake(0.4); particles.burst('sparkle', M.x, M.y + 1, 20, { add: true, speed: [3, 7], life: 0.6, size: 0.45, color: 0xffe0a0 }); g.hud?.cutIn('CAPTAIN MYO', null, 'Firefighter · Muscle Cell · Absolute Unit');
  await say(M, 'HEY THERE, LITTLE BUDDY! Captain Myo, Bloodstream Fire Brigade, at your service!', { expr: 'happy', big: true });
  M.setPose('idle'); await say(M, 'Whoa whoa, why the leaky membrane? Who hurt you?!', { expr: 'shock' });
  await say(phagoo(), 'A g-giant tumor... and crabs... and my mama and papa... *sniff* they\'re gone...', { expr: 'cry' });
  M.face.set('sad'); await wait(0.5);
  await say(M, '...Hey. Hey hey hey. Look at me, little guy.', { expr: 'sad' });
  const c = await choose(phagoo(), [{ text: '*sniff* ...okay' }, { text: 'Your helmet is really shiny.' }]);
  if (c === 1) { await say(M, 'THANK YOU. I polish it with pure plasma every morning.', { expr: 'smug' }); }
  await say(M, 'Your folks? I bet they\'re out there looking for you RIGHT NOW. And you know what you need to find them?', { expr: 'determined' });
  await say(phagoo(), '...what?', { expr: 'sob' });
  M.setPose('flex'); g.sfx('flex_pose'); engine.shake(0.3);
  await say(M, 'G A I N S.', { expr: 'flex', big: true, shake: true });
  g.lonelyTears?.(); g.mood = 'neutral'; P.model.face.set('shock', 1); await wait(0.6); P.model.face.set('happy', 2);
  await say(M, 'Come with me, rookie! To the GYM! I\'ll teach you how to survive out here!', { expr: 'happy' });
  M.setPose('idle'); S.flags.metMyo = true; P.speedMul = 1; cam.release(14); await cut(false);
  M.moveTo(66, 4.5, 6).then(() => { M.obj.visible = false; });
  g.hud?.hint('Follow Captain Myo →', 4);
}

// ================= GYM: training =================
export async function gym(g, first) {
  G = g; const P = g.player; g.mood = 'neutral'; P.speedMul = 1;
  const M = (g.myo = g.add(new Firefighter(g, 22, 6))); M.lookAt = P; g.room.def.myo = M;
  // decor: dumbbells, punching bags
  for (const [x, y, rz] of [[6, 2.2, 0.1], [38, 2.3, -0.1], [12, 10.4, 3.1]]) { const d = part('dumbbell', 'dumbbell', () => new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 2))); d.traverse((c) => { if (c.isMesh) { c.material = upgradeMaterial(c.material, { rough: 0.3 }); c.castShadow = true; } }); d.position.set(x, y, -0.5); d.rotation.z = rz; d.scale.setScalar(1.3); g.room.group.add(d); }
  if (S.flags.gymDone) { M.obj.visible = false; M.alive = false; return; }
  await cut(true); engine.snapCamera();
  M.setPose('flex'); await say(M, 'WELCOME... TO THE TEMPLE OF GAINS!', { expr: 'joy', big: true }); M.setPose('idle');
  await say(M, 'TEN-HUT! Lesson one: MOVEMENT. You\'re floating in blood, rookie. Go with the flow, but stay in control!', { expr: 'determined' });
  await cut(false);
  // 1: swim to rings
  await trainStep(g, 'Swim through the glowing rings!  WASD · SHIFT = faster', async () => { await ringCourse(g, [[10, 8], [16, 3], [30, 9], [38, 4]]); });
  M.setPose('flex'); await say(M, 'SMOOTH! Like a lipid on a hot plate!', { expr: 'happy' }); M.setPose('idle');
  // 2: punch bag
  const bag = g.add(new TrainingProp(g, 'bag', 30, 7.2, { hp: 50 }));
  await say(M, 'Lesson two: HAND-TO-HAND! Your fists float free, rookie. Throw \'em! Every soldier needs a backup plan!', { expr: 'determined' });
  await trainStep(g, 'Punch the bag!  RIGHT CLICK (aim with mouse)', () => g.waitUntil(() => bag.hp <= 0 || !bag.alive));
  await say(M, 'Nice combo! Now, for the BIG one...', { expr: 'smug' });
  // 3: charge punch
  const fat = g.add(new TrainingProp(g, 'fatbag', 34, 6, { hp: 1, needCharge: 0.55 }));
  await trainStep(g, 'Hold RIGHT CLICK to charge a STRETCH PUNCH, then release!', () => g.waitUntil(() => !fat.alive));
  M.setPose('flex'); await say(M, 'BOOOOM! That\'s what I\'m TALKING about!', { expr: 'joy', big: true }); M.setPose('idle');
  await firearms(g, M);
  // 4: shield
  await say(M, 'Lesson three: DEFENSE. Morph your arm into a shield! I\'m gonna throw some dumbbells. Gently. Mostly.', { expr: 'evil' });
  let blocks = 0; const unsub = bus.on('blocked', () => blocks++);
  const throwing = { on: true }; (async () => { while (throwing.on) { await wait(1.5); if (!throwing.on) break; M.setPose('punch'); g.sfx('punch_whoosh', { pitch: 0.6 }); const p = g.spawnProjectile(M, M.x - 1.5, M.y + 0.5, (P.x - M.x) * 1.4, (P.y - M.y) * 1.4, { dmg: 6, kind: 'dumbbell', r: 0.35 }); p.team = 'npc'; p.isTraining = true; } })();
  await trainStep(g, 'Hold F to raise your SHIELD toward the mouse. Block 3 dumbbells!  (It breaks if overused!)', () => g.waitUntil(() => blocks >= 3));
  throwing.on = false; unsub(); M.setPose('idle');
  await say(M, 'Solid wall! But careful — if your shield breaks, you\'ll get dizzy!', { expr: 'happy' });
  // 5: spin push
  await say(M, 'Lesson four: CROWD CONTROL! Hold SPACE to spin up, release to blast everything away!', { expr: 'determined' });
  const balls = []; for (let i = 0; i < 6; i++) balls.push(g.add(new TrainingProp(g, 'ball', 18 + (i % 3) * 1.3, 4 + Math.floor(i / 3) * 1.3, {})));
  await trainStep(g, 'Swim into the practice blobs, hold SPACE, then release to SPIN PUSH!', () => g.waitUntil(() => balls.filter((b) => b.launched).length >= 4));
  await say(M, 'Ha! Bowling with blood! Also — that spin doubles as a quick DASH. Very handy.', { expr: 'laugh' });
  for (const b of balls) if (b.alive) g.removeEntity(b);
  // 6: eat
  await say(M, 'Final lesson. The most important one. What makes YOU special, rookie?', { expr: 'neutral' });
  await say(M, 'You\'re a PHAGOCYTE. You EAT germs. Tag \'em with antibodies, gulp \'em down, digest \'em, and steal their power!', { expr: 'joy' });
  await say(M, 'Bullets never finish a germ off, they just make it DIZZY. That\'s dinner. And digesting it grows you fresh ammo. Efficient!', { expr: 'smug' });
  const dm = g.spawnEnemy('dummy', 30, 6, {}); g.say(dm, 'zzz... huh? oh no.', { voice: 'npc' });
  await trainStep(g, 'Shoot (LEFT CLICK) or punch the germ until it\'s dizzy, then press E and MASH E to engulf it!', () => g.waitUntil(() => !dm.alive && G.player.stomach.length > 0));
  await trainStep(g, 'Digesting... (it takes time — watch it dissolve inside you!)', () => g.waitUntil(() => G.player.stomach.length === 0));
  // graduation
  await cut(true); M.lookAt = P; await M.moveTo(P.x + 2.6, P.y + 0.4, 6);
  await say(M, 'Rookie... you did it. You ate a germ. I\'m not crying. Firefighters don\'t cry. It\'s just plasma.', { expr: 'sob' });
  await say(M, 'Here. This was MY first cape. The Rookie Cape. It\'s yours now.', { expr: 'happy' });
  P.model.addCape(); g.sfx('mutation'); engine.shake(0.3); particles.burst('sparkle', P.x, P.y, 30, { add: true, speed: [2, 6], life: 0.8, size: 0.45, color: 0xffd0a0 }); shockwave(g.scene, P.x, P.y, 0.4, 3.5, 0.5, 0xffd0a0);
  P.model.face.set('joy', 2.5); g.hud?.cutIn('ROOKIE CAPE', null, 'You look 200% braver.'); S.flags.cape = true;
  await wait(1.2);
  await say(phagoo(), 'I look... BRAVE!', { expr: 'flex' });
  M.setPose('flex'); await say(M, 'YOU LOOK MAGNIFICENT!', { expr: 'joy', big: true }); M.setPose('idle');
  await say(M, 'Now listen. Head right. Tag germs, eat them, get stronger. Press TAB to grow your body with glucose.', { expr: 'determined' });
  await say(M, 'And when the coast is clear, press L, or just click on yourself, to check your LOADOUT. A soldier keeps their kit tidy!', { expr: 'happy' });
  await say(M, 'And whatever you do... stay away from the SHADOW TUMOR. It can\'t be hurt. If it sees you, HIDE.', { expr: 'scared' });
  await say(M, 'Find Nurse Mari at the Marrow Clinic. I\'ll meet you there. Go get \'em, rookie!', { expr: 'happy' });
  trophy('gym'); S.flags.gymDone = true; save();
  M.setPose('wave'); await cut(false); M.moveTo(46, 6, 10).then(() => { M.obj.visible = false; });
  g.hud?.hint('Head right →   (TAB: Body & Mutations · L: Loadout · M: Map)', 6);
}
// gym lesson: Captain Myo (drill-sergeant mode) issues the AB-47 + P9 and runs a quick live-fire drill
async function firearms(g, M) {
  const P = g.player; S.flags.armed = true; P.gun?.applyModel?.(); refillAmmo(1);
  await say(M, 'Lesson... uh, two-and-a-half: FIREPOWER! The Bloodstream Brigade is at WAR, rookie. Time you got issued.', { expr: 'determined', big: true });
  g.sfx('gun_bolt'); g.sfx('mutation', { pitch: 1.2 }); engine.shake(0.25); P.model.face.set('shock', 1.2);
  particles.burst('sparkle', P.x, P.y, 24, { add: true, speed: [2, 6], life: 0.7, size: 0.4, color: 0x5ef2ff }); shockwave(g.scene, P.x, P.y, 0.4, 3, 0.45, 0x5ef2ff);
  g.hud?.cutIn('AB-47 ISSUED', null, 'Antibody Rifle · + P9 Enzyme Sidearm');
  await say(phagoo(), 'A REAL... antibody rifle?! For ME?!', { expr: 'joy' });
  await say(M, 'Point the shiny end at germs. Never at friends. Never at Nurse Mari. ESPECIALLY never at Nurse Mari.', { expr: 'smug' });
  const bag = g.add(new TrainingProp(g, 'bag', 30, 7.2, { hp: 90 }));
  await trainStep(g, 'Shoot the bag!  LEFT CLICK (hold for full-auto) · R to reload', () => g.waitUntil(() => bag.hp <= 0 || !bag.alive));
  await say(M, 'OUTSTANDING! Out of ammo? Switch to your sidearm. Faster than reloading. Never runs dry!', { expr: 'joy' });
  const s0 = P.gun?.slot ?? 0;
  await trainStep(g, 'Swap weapons!  Press X (or scroll the mouse wheel)', () => g.waitUntil(() => !P.gun || P.gun.slot !== s0));
  M.setPose('flex'); await say(M, 'Locked and loaded! Now THAT\'S a soldier cell!', { expr: 'joy', big: true }); M.setPose('idle');
}
// boss reward: a new gun drops into the arsenal (also restocks everything)
export function awardWeapon(g, id) {
  const w = WEAPONS[id]; if (!w) return; const fresh = grantWeapon(id); refillAmmo(1); if (!fresh) return;
  const icon = window.__icons?.ICONS?.['w_' + id] ? 'w_' + id : window.__icons?.ICONS?.['gun_' + id] ? 'gun_' + id : 'part_arms';
  // wait until the boss cutscene and any open unlock card are gone, then present the gun
  let t = 0; const off = engine.on((dt, raw) => { t += raw; if (t < 1.5 || ((g.cutscene || g.hud?.center?.classList.contains('on')) && t < 90)) return; off();
    g.hud?.unlockCard(icon, 'NEW WEAPON', w.name, w.desc + ' Equip it in your LOADOUT: press L, or click yourself.'); g.sfx('gun_bolt'); });
}
async function trainStep(g, text, fn) { g.hud?.objective(text); await fn(); g.hud?.objective(null); g.sfx('ui_upgrade'); await wait(0.4); }
async function ringCourse(g, pts) {
  for (const [x, y] of pts) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.12, 4, 12), new THREE.MeshBasicMaterial({ color: 0xffe08a, toneMapped: false })); ring.position.set(x, y, 0); g.scene.add(ring);
    const L = new THREE.PointLight(0xffd080, 8, 5); L.position.set(x, y, 1); g.scene.add(L);
    await g.waitUntil(() => { ring.rotation.y += 0.05; ring.scale.setScalar(1 + Math.sin(engine.time * 6) * 0.06); return Math.hypot(g.player.x - x, g.player.y - y) < 1.3; });
    g.sfx('glucose_pickup', { pitch: 1.2 }); particles.burst('sparkle', x, y, 16, { add: true, speed: [2, 6], life: 0.5, size: 0.4, color: 0xffe08a }); g.scene.remove(ring, L);
  }
}

// ================= RUNS & CLINIC =================
export async function run1(g, first) { G = g; if (first) { await wait(0.8); g.hud?.hint('SHOOT germs till DIZZY, then E + MASH E to eat!', 6); setTimeout(() => g.hud?.hint('Eating heals + grants EXP, AMMO & MUTATIONS', 5), 7000); } }
export async function run2(g, first) {
  G = g; if (!first) return; await wait(1);
  g.hud?.radio('Captain Myo', 'Rookie! That\'s the Shadow Tumor\'s turf. It\'s INVINCIBLE. Hide in the tissue folds — if it can\'t see you, it gives up!', 7);
  g.onShadowSpot = () => { if (!g._spotHint) { g._spotHint = true; g.hud?.hint('It SEES you! Break line of sight — hide behind walls!', 4); } };
}
export async function clinic(g, first) {
  G = g; const P = g.player, N = g.nurse; if (N) { N.talkable = true; }
  if (S.flags.clinicIntro) return;
  await cut(true); await wait(0.4);
  N.play('cheer'); await say(N, 'Oh my gosh, a PATIENT! Hiii! I\'m Nurse Mari, fresh from the bone marrow!', { expr: 'joy' });
  N.play('idle'); await say(N, 'Look at you, all scuffed up! Hold still~', { expr: 'happy' });
  N.play('heal'); g.sfx('heal'); P.hp = P.maxHp; particles.burst('heart', P.x, P.y + 0.6, 10, { speed: [1, 3], life: 1, size: 0.4 }); await wait(1.2);
  await say(N, 'I can heal you, restock your AMMO and SAVE your progress any time. Just swim up and press E!', { expr: 'happy' });
  await say(N, 'And if you ever pop... I\'ll put you back together! For a small fee. Of glucose. Which I eat.', { expr: 'smug' });
  const c = await choose(phagoo(), [{ text: 'You EAT it?!' }, { text: 'Deal!' }]);
  if (c === 0) await say(N, 'Healing is hungry work, sweetie! Hehe~', { expr: 'laugh' }); else await say(N, 'Yay! A sensible patient!', { expr: 'joy' });
  // Myo arrives, then emergency
  const M = (g.myo = g.add(new Firefighter(g, -3, 4.5))); M.lookAt = P; await M.moveTo(P.x - 3, P.y + 0.3, 9);
  await say(M, 'ROOKIE! You made it through the Shadow Hollow?! That\'s my GUY!', { expr: 'joy' });
  await say(N, 'Myo! You\'re tracking plasma on my clean marrow!', { expr: 'angry' }); await say(M, 'Sorry Mari.', { expr: 'sad' });
  g.sfx('alarm'); g.hud?.flash('#ff2030', 0.3); engine.shake(0.3); M.face.set('shock');
  await say(M, 'WHOA — EMERGENCY CALL! The WOUNDED AREA near the MOUTH! Bacteria are FLOODING into the body!', { expr: 'shock', big: true });
  M.setPose('flex'); await say(M, 'Duty calls! Rookie, get stronger and meet me at the wound! Head RIGHT through the Arterial Crossing!', { expr: 'determined' });
  await say(M, 'FIRE BRIGADE, AWAAAAY!', { expr: 'joy', big: true }); M.setPose('idle');
  M.moveTo(46, 5, 16).then(() => g.removeEntity(M)); g.sfx('dash', { pitch: 0.6 });
  await wait(0.8); await say(N, 'He always does that. Be careful out there, sweetie!', { expr: 'happy' });
  S.flags.clinicIntro = true; S.flags.explore = true; g.setCheckpoint(N); await cut(false);
  g.hud?.chapterCard('THE BLOODSTREAM', 'Exploration unlocked'); g.music('explore');
  g.hud?.objective('Reach the Wounded Area near the Mouth (head right) ', 8);
}
export async function junction(g, first) {
  G = g; const N = g.nurse; if (!N) return; N.talkable = true;
  if (first) { await wait(0.3); g.bark(N, 'Surprise! I take the marrow express~', { expr: 'joy' }); }
  if (first && !S.mutations.poison_spit) setTimeout(() => g.hud?.radio('Captain Myo', 'Rookie! A giant FAT deposit is blocking the way to the wound! Something toxic might dissolve it... try the Toxin Den up north!', 8), 2500);
}
export async function spiroNest(g, first) { G = g; if (first && !S.mutations.corkscrew_drill) { await wait(0.5); g.hud?.hint('A glowing Spirochete! Eat it to learn to DRILL through membranes.', 5); } }
export async function mouthGate(g, first) { G = g; if (first) { await wait(0.6); g.hud?.chapterCard('TO BE CONTINUED', 'The Mouth · The Lungs · The Liver · The Kidneys · The Intestines · The Heart'); } }

// ================= BOSS =================
export async function bossRoom(g, first) {
  G = g; const P = g.player; if (S.flags.boss1) { g.music('explore'); return; }
  const B = (g.boss = new Boss(g, 31, 7.5)); g.add(B); B.active = false; g.onBossDefeated = () => bossDefeated(g);
  const M = (g.myo = g.add(new Firefighter(g, 24, 7))); M.lookAt = B; M.ally = true;
  await cut(true); g.music(null);
  engine.rig.override = { x: 28, y: 8, z: 26, lx: 28, ly: 7.5 };
  await wait(0.5); M.setPose('punch'); g.sfx('punch_heavy'); engine.shake(0.4); particles.impact(B.x - 3, B.y, 0, 2); B.flash(); await wait(0.5);
  M.setPose('block'); B.roarAnim(); g.sfx('roar'); engine.shake(0.6); await wait(0.8);
  await cam.to(20, 8, 15, 1.2, 22, 7.5);
  await say(M, 'ROOKIE! Perfect timing! This big guy\'s been chewing up the gums for HOURS!', { expr: 'determined' });
  await cam.to(31, 9, 13, 1.4, 31, 8);
  B.roarAnim(); g.sfx('roar'); engine.shake(0.8); g.music('boss1');
  await g.hud?.bossIntro('GINGIVORE', 'THE PLAQUE TITAN');
  await cam.to(25, 8, 19, 1, 25, 7.5);
  await say(M, 'Its crusty armor is TOUGH! Shoot the plates off, then light up the glowing core! I\'ll cover you!', { expr: 'determined' });
  M.setPose('idle'); cam.release(19); await cut(false); B.active = true; g.hud?.bossBar(B);
  g.hud?.hint('Shoot off the armor plates · Blast the glowing core · Charged punches hit HUGE!', 6);
}
export async function bossUpdate(g, dt) {
  const B = g.boss, M = g.myo; if (!B || !M) return;
  if (B.phase === 1 && M.ally && B.active) {
    // Myo AI: tank & punch
    M.lookAt = B; const tx = B.x - B.r - 2.2, ty = B.y + Math.sin(engine.time * 0.8) * 2; M.goal = [tx, ty]; M.speed = 6; M.myoT = (M.myoT || 0) - dt;
    if (M.myoT <= 0) { M.myoT = rand(2, 3.5); M.setPose('punch'); g.sfx('punch_heavy', { pitch: 0.8 }); B.hurt(18, 'myo'); particles.impact(B.x - B.r * 0.8, B.y + rand(-1, 1), 0, 1.4); engine.shake(0.15); g.bark(M, pick(['HYAH!', 'TAKE THAT!', 'FEEL THE BURN!', 'Muscle POWER!']), { expr: 'determined' }); }
  }
  if (B.phase === 1 && B.hp <= B.maxHp * 0.5 && !B.transitioning) phase2(g);
}
async function phase2(g) {
  const B = g.boss, M = g.myo, P = g.player; B.transitioning = true; B.active = false; await cut(true);
  g.music(null, { fade: 0.3 }); B.roarAnim(); g.sfx('roar', { pitch: 0.8 }); engine.shake(0.9); g.hud?.flash('#ff3020', 0.4);
  await cam.to(B.x - 4, B.y + 1, 15, 0.8, B.x - 3, B.y);
  // grab and throw Myo
  M.goal = null; M.setPose('block'); await say(M, 'Uh oh.', { expr: 'scared' });
  B.tentacleGrab(M); g.sfx('membrane_tear'); await wait(0.9);
  g.sfx('punch_whoosh', { pitch: 0.5 }); const throwOff = engine.on((dt) => { M.x += -26 * dt; M.y += 6 * dt; });
  await wait(0.42); throwOff(); g.sfx('boss_slam'); engine.shake(1); engine.freeze(0.3); particles.impact(M.x, M.y, Math.PI, 3); shockwave(g.scene, M.x, M.y, 0.5, 5, 0.6);
  M.setPose('hurt'); M.face.set('hurt'); for (const u of M.us) u.uFlash.value = 1; M.x = Math.max(3, M.x); M.vx = M.vy = 0;
  B.release();
  await cam.to(M.x + 2, M.y, 11, 1, M.x + 1, M.y);
  P.x = M.x + 2.5; P.y = M.y; P.model.face.set('cry', 3);
  await say(phagoo(), 'CAPTAIN MYO!!', { expr: 'cry', big: true });
  await say(M, 'Heh... got a little... scratch...', { expr: 'hurt' });
  await say(M, 'Rookie... listen. I can\'t... fight right now. But you can.', { expr: 'sad' });
  await say(M, 'Take... my... GAINS!!', { expr: 'determined', big: true, shake: true });
  // power transfer
  g.sfx('bulk_up', { pitch: 0.8 }); const beam = engine.on((dt) => { for (let i = 0; i < 3; i++) particles.spawn('sparkle', { x: M.x + rand(-0.5, 0.5), y: M.y + rand(-0.5, 0.5), vx: (P.x - M.x) * 2.5 + rand(-1, 1), vy: (P.y - M.y) * 2.5 + rand(-1, 1), life: 0.4, size: 0.4, add: true, color: 0xffd080, drag: 0 }); });
  await wait(1.6); beam(); shockwave(g.scene, P.x, P.y, 0.4, 4, 0.5, 0xffd080);
  addMutation('bulk_up'); S.equipped.active[0] = 'bulk_up'; if (S.equipped.active[1] === 'bulk_up') S.equipped.active[1] = null; bus.emit('equip');
  g.hud?.unlockCard('bulk_up', 'NEW ACTIVE MUTATION', 'BULK UP', 'Press Q (or 1) to become hilariously jacked for 5s. +50% health & damage. No spinning while swole!');
  await wait(2.6);
  await say(M, 'Press Q, rookie... and show it... what a REAL white blood cell... can do...', { expr: 'happy' });
  cam.release(19); await cut(false); B.phase = 2; B.active = true; B.transitioning = false; g.music('boss2'); B.enrage();
  g.hud?.hint('Press Q to BULK UP!', 5);
}
export async function bossDefeated(g) {
  const B = g.boss, P = g.player; await cut(true); g.music(null, { fade: 1 });
  await cam.to(B.x - 4, B.y + 1, 16, 1, B.x - 2, B.y);
  await say(phagoo(), 'It\'s... weakened! Time to EAT!', { expr: 'determined' });
  await cut(false); g.hud?.objective('Press E near Gingivore and MASH E to engulf it!');
  await g.waitUntil(() => B.eaten);
  g.hud?.objective(null);
  // special cinematic engulf
  await cut(true); g.sfx('engulf_done', { pitch: 0.5 }); engine.shake(0.6);
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), P.model.mat.clone()); bubble.material.userData = P.model.mat.userData; bubble.position.set(B.x, B.y, 0); g.scene.add(bubble);
  let t = 0; await new Promise((r) => { const off = engine.on((dt) => { t += dt; const u = clamp(t / 2.4); bubble.scale.setScalar(B.r * 1.4 * (1 + Math.sin(t * 8) * 0.04 * (1 - u)) * (1 - u * 0.82) + 0.3); B.obj.scale.setScalar(Math.max(0.05, 1 - u * 0.92)); if (Math.random() < 0.7) particles.spawn('digest', { x: B.x + rand(-2, 2) * (1 - u), y: B.y + rand(-2, 2) * (1 - u), life: 0.8, size: 0.5, vy: 1 }); bubble.position.x = B.x + (P.x - B.x) * u; bubble.position.y = B.y + (P.y - B.y) * u; B.obj.position.copy(bubble.position); if (t > 2.4) { off(); r(); } }); });
  g.scene.remove(bubble); g.removeEntity(B); g.sfx('burp', { pitch: 0.7 }); g.sfx('digest_done'); P.model.squash(0.8); engine.shake(0.5);
  particles.burst('sparkle', P.x, P.y, 40, { add: true, speed: [3, 10], life: 1, size: 0.5, color: 0xffe080 });
  // rewards
  S.flags.boss1 = true; S.flags.bossSlot = true; S.size = Math.min(1.35, S.size + 0.06);
  for (const [k, v] of Object.entries({ protein: 10, lipid: 6, enzyme: 4 })) S.mats[k] += v; g.dropGlucose(P.x, P.y + 1, 220);
  bus.emit('stats'); P.refreshStats(); P.hp = P.maxHp; trophy('boss1'); awardWeapon(g, 'cyto_smg');
  g.hud?.unlockCard('part_nucleus', 'MAJOR UPGRADE', 'GENE SLOT II', 'Gingivore\'s DNA unlocked a second ACTIVE mutation slot! +Size, +Health, +260 glucose & rare enzymes.');
  await wait(3);
  const M = g.myo; M.setPose('idle'); M.face.set('joy'); await M.moveTo(P.x - 3, P.y, 4);
  M.setPose('flex'); await say(M, 'YOU... DID IT!!! ROOKIE, YOU ATE A TITAN!!!', { expr: 'joy', big: true, shake: true });
  await say(phagoo(), 'I did it! I did it!! ...I feel kinda full.', { expr: 'joy' });
  const N = g.add(new (await import('../entities/npc.js')).Nurse(g, 2, 7)); N.talkable = false; await N.moveTo?.(M.x - 2, M.y);
  N.x = M.x - 2.2; N.y = M.y + 0.4; N.play('panic'); g.sfx('door');
  await say(N, 'Myo! You big dummy! Look at your membrane! Hold STILL!', { expr: 'angry' });
  N.play('heal'); g.sfx('heal'); particles.burst('heart', M.x, M.y + 1, 14, { speed: [1, 3], life: 1, size: 0.45 }); M.setPose('idle'); M.face.set('love'); await wait(1.4);
  await say(M, 'Ow. Thank you Mari.', { expr: 'love' });
  await say(N, 'And YOU, little hero! Proud of you~', { expr: 'joy' });
  await say(M, 'Rookie... the wound is sealing. But that Tumor King, Malignus... I saw him heading deeper. Toward the HEART.', { expr: 'determined' });
  await say(M, 'If your folks are anywhere, they\'re chasing him. And so are we. The Mouth is just through there.', { expr: 'happy' });
  M.setPose('flex'); await say(M, 'CHAPTER ONE: COMPLETE! ...Is what I would say, if life had chapters.', { expr: 'smug' });
  save(); await cut(false); g.music('victory');
  g.hud?.chapterCard('CHAPTER I CLEARED', 'The Gum Breach is sealed'); N.talkable = true; g.nurse = N; g.setCheckpoint(N);
}
