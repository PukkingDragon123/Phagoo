// CHAPTERS III–VII — Malignus's metastasis trail through real anatomy: Hilar Lymph Node (HIV) -> Sternal Marrow (MRSA)
// -> Hepatic Lobule (malaria liver stage) -> The Heart (infective endocarditis) -> Blood-Brain Barrier (the tumour itself).
// Every room of rooms3.js routes enter/update here. This module: spawns the new map chars (germs, skill gates, caches),
// runs the hub NPC scenes, the boss intros/defeats (skill rewards), strong currents (pressure) and the heart's beat.
import * as THREE from 'three';
import { engine } from '../core/engine.js';
import { particles } from '../gfx/particles.js';
import { shockwave } from '../gfx/fx.js';
import { CellNPC, Firefighter } from '../entities/npc.js';
import { Gate, SupplyCache } from '../entities/gates.js';
import { spawnBoss3 } from '../entities/bosses3.js';
import { S, save, trophy, bus, hasSkill, grantSkill, addMats } from './state.js';
import { BOSSES, ENEMIES } from './data.js';
import { MAPS3 } from '../world/maps3.js';
import { REGIONS } from '../world/biomes.js';
import { rand, clamp, ease, pick, TAU } from '../core/math.js';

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
const alive = (g, room) => g.room === room && g.player && !g.player.dead;

// ---------------- map chars -> entities ----------------
const ENEMY_CH = { q: 'measles', j: 'ebv', T: 'tcell_x', u: 'parvo', k: 'tb', w: 'sporozoite', y: 'hepb', E: 'ebola', n: 'trypano', X: 'coxsackie', r: 'rabies', a: 'naegleria' };
const GATE_CH = { V: 'valve', H: 'phase', B: 'clot', L: 'fat', W: 'false' };
const LOOT = { lymph: { protein: 5, enzyme: 3, glucose: 30 }, marrow: { protein: 6, lipid: 4, enzyme: 3, glucose: 40 }, liver: { lipid: 6, enzyme: 5, glucose: 50 }, heart: { protein: 8, lipid: 6, enzyme: 6, glucose: 60 }, brain: { protein: 10, lipid: 8, enzyme: 8, glucose: 80 } };
// every cache/secret in the five stages (same spawn indexing as Room: row-major, non-wall non-door chars)
const CACHES = [], SECRETS = ['ln_vault', 'mf_ossuary', 'lv_vault', 'ht_pericardium', 'bb_memory'];
for (const [id, map] of Object.entries(MAPS3)) { let i = 0; for (const row of map.replace(/^\n+|\n+$/g, '').split('\n')) for (const ch of row) { if (ch === '#' || ch === '.' || ch === ' ' || /[0-9]/.test(ch)) continue; if (ch === 'Y') CACHES.push([id, 'Y' + i]); i++; } }

function populate3(g, room) {
  const id = room.id, gone = g.gone[id] || {}, saved = S.flags['gone_' + id] || {}, reg = room.def.region, seen = new Set();
  room.spawns.forEach((sp, i) => {
    const key = sp.ch + i;
    if (ENEMY_CH[sp.ch]) { if (gone[key]) return; const e = g.spawnEnemy(ENEMY_CH[sp.ch], sp.x, sp.y, {}); e.spawnKey = key; return; }
    if (sp.ch === 'Y') { if (saved[key]) return; g.add(new SupplyCache(g, sp.x, sp.y, key, LOOT[reg] || LOOT.lymph)); return; }
    const kind = GATE_CH[sp.ch]; if (!kind || seen.has(i)) return;
    // flood the contiguous run of this char (4-neighbour) into one gate segment
    const run = [], st = [i]; seen.add(i);
    while (st.length) { const j = st.pop(), s = room.spawns[j]; run.push([s.x, s.y]); room.spawns.forEach((o, k) => { if (!seen.has(k) && o.ch === sp.ch && Math.abs(o.x - s.x) + Math.abs(o.y - s.y) < 1.01) { seen.add(k); st.push(k); } }); }
    const gk = id + key; if (S.flags['open_' + gk]) return;
    g.add(new Gate(g, kind, run, gk, room.theme));
  });
}

// ---------------- NPCs ----------------
function npc(g, x, y, who) {
  const D = {
    cd4: { name: 'Sgt. Cee-Dee Four', voice: 'dad', R: 0.85, color: 0xeef3ff, sheen: 0x8ab0ff, opacity: 0.94, face: { brows: true, browThick: 1.6, eyeSize: 0.8 }, kit: { kind: 'helmet', color: 0x4a5a3a, band: 0x2a3220, emblem: 'star' } },
    stema: { name: 'Matron Stema', voice: 'nurse', R: 0.9, color: 0xfff8f0, sheen: 0xffc8a8, opacity: 0.92, face: { lashes: true, eyeSize: 1.0 }, kit: { kind: 'officer', color: 0x8a3a30, emblem: 'star' } },
    kupffer: { name: 'Foreman Kupffer', voice: 'crab', R: 1.05, color: 0xf6efe4, sheen: 0xd8b890, opacity: 0.95, face: { brows: true, browThick: 1.4, eyeSize: 0.75, mustache: true }, kit: { kind: 'tank', color: 0x7a6a3a } },
    glia: { name: 'Major Glia', voice: 'mom', R: 0.8, color: 0xf2f4ff, sheen: 0xa8c0e8, opacity: 0.92, face: { lashes: true, brows: true, eyeSize: 0.9 }, kit: { kind: 'beret', color: 0x3a4a6a, emblem: 'star' } },
  }[who];
  const N = g.add(new CellNPC(g, x, y, D)); N.wander = [x, y]; N.talkable = true; N.model.face.set('neutral'); return N;
}
function myo(g, x, y) { const M = g.add(new Firefighter(g, x, y)); M.talkable = true; return M; }
// talk lines once the scene is done (per hub)
const TALK = {
  cd4: () => S.flags.boss_hiv ? ['My helpers are back on our side. Hoo-ah!', 'Phase through the membrane in the Medullary Cords. The Shadow went to the BONE.', 'HIV hides in our own DNA. Never let your guard down, soldier.'] : ['RETROVIRAX holds the Paracortex: upper RIGHT, past the Follicle Cortex.', 'Measles fuses cells into giant blobs. Break them up before they pop!', 'EBV sleeps in its shell. Hit it when it CRACKS open.', 'Those hijacked T-cells were MY boys. Knock \'em dizzy, don\'t kill \'em... oh, never mind.'],
  stema: () => S.flags.boss_mrsa ? ['Charge a punch ALL the way, then release: CLOT BREAKER! The canal clot is DOWN-RIGHT.', 'I\'ve made five hundred billion cells today. You\'re still my favourite.', 'There was a clot in the Lymph Node too. You can smash it now!'] : ['Aureus is in Brodie\'s Abscess: upper RIGHT, past the Trabecular Lattice.', 'Its Protein A shield bats bullets back. Flank it, or punch it HARD.', 'Parvovirus B19 kills baby red cells. Don\'t let the swarm dive you!', 'Tuberculosis hides in a waxy coat. Punch it bare first.'],
  kupffer: () => S.flags.boss_malaria ? ['Acid rounds! Melt the fat plug in the Hepatic Vein, DOWN-RIGHT.', 'Clean blood in, clean blood out. That\'s the liver way.', 'Strong currents in the vein pockets. You\'ll need a stronger grip for those.'] : ['Merosoma is in the Central Vein: upper RIGHT, through the Hepatocyte Plates.', 'When it counts down... find the GAP in the burst!', 'Hep B sheds empty decoys. Shoot the one with the CORE.', 'Ebola sweeps that crook wide. Get out of the red arc!'],
  glia: () => ['The Shadow King sits on the Thalamic Throne. RIGHT, past the Cortex and the Ventricle.', 'Rabies climbs nerves and CHARGES. Sidestep the lane.', 'Naegleria grabs. DASH or SPIN out of its grip!', 'Microglia are the brain\'s own guards. We\'re few. We\'re tired. We\'re glad you came.'],
};
// hub scenes wait for the area title to clear and for PHAGOO to swim near the speaker
async function meet(g, room, N) { const t0 = engine.time; await g.waitUntil(() => g.room !== room || (engine.time - t0 > 4.4 && !g.cutscene && g.player && !g.player.dead && Math.hypot(g.player.x - N.x, g.player.y - N.y) < 14)); return g.room === room; }
function talkable(g, N, key) { N.onTalk = () => g.bark(N, pick(TALK[key]()), { expr: 'determined', life: 3 }); N.talkable = true; }

// ---------------- room scenes ----------------
const SCENES = {
  async ln_afferent(g, first) {
    if (S.flags.boss2 && !hasSkill('dash')) { await wait(0.6); grantSkill('dash'); await wait(3.6); } // safety: older saves that beat Smoggorath before skills existed
    if (!first || S.flags.ch3) return; const r0 = g.room; await wait(4.2); if (!alive(g, r0)) return; S.flags.ch3 = true; save(); chapterCard(g, 'lymph'); /* after the area title clears */
    await wait(4.8); if (!alive(g, g.room)) return;
    g.hud?.radio('Warden Tee', 'Kid! That tar trail drains down the lymphatics to the hilar lymph node. Tumours spread that way: lymph first. Those flaps are one-way VALVES. Wait for them to part, then DASH (SHIFT)!', 8);
    g.hud?.objective('Follow the lymph to the node · DASH through open valves', 10);
  },
  async ln_sinus(g, first) {
    const room = g.room, N = npc(g, 36, 12.5, 'cd4'); g.cd4 = N;
    if (S.flags.cd4Met) return talkable(g, N, 'cd4');
    if (!(await meet(g, room, N))) return; await cut(true); await cam.to(N.x - 3, N.y + 0.6, 13, 1.2, N.x - 1.5, N.y);
    await say(N, 'Soldier! Hilar Lymph Node, CD4 Helper Command. Sergeant Cee-Dee Four. You\'re the neutrophil who ate a Tar Titan?', { expr: 'determined' });
    await say(phagoo(), 'Yes sir! Did a big dark shadow come through here? With two white cells?', { expr: 'determined' });
    await say(N, 'The Shadow King. Swam in with a pack of tumour cells, out the medullary cords to the BONE. Typical: cancer spreads to lymph nodes first, then everywhere.', { expr: 'sad' });
    await say(N, 'And he left a gift. Something wearing OUR uniform. RETROVIRAX. It\'s turning my helper T-cells against us.', { expr: 'angry' });
    const c = await choose(phagoo(), [{ text: 'I\'ll take it down!' }, { text: 'What IS it?' }]);
    if (c === 1) await say(N, 'HIV. It binds CD4 with gp120 spikes, writes itself into the cell\'s DNA, and mutates faster than antibodies can learn. Bullets slide off when it drifts. PUNCH it.', { expr: 'neutral' });
    else await say(N, 'Ha! That\'s the spirit. Bullets slide off it when it drifts. When they do, PUNCH.', { expr: 'happy' });
    await say(N, 'It holds the Paracortex: upper RIGHT. The membrane out the back only opens for a cell that can PHASE. Beat it and its trick is yours.', { expr: 'determined' });
    S.flags.cd4Met = true; save(); cam.release(19); await cut(false); if (g.room !== room) return; talkable(g, N, 'cd4');
    if (g.nurse) g.setCheckpoint(g.nurse);
    g.hud?.objective('Liberate the Paracortex (upper RIGHT)', 10);
  },
  async ln_medulla(g, first) {
    if (first && !hasSkill('phase')) { await wait(0.8); g.hud?.hint('A tight-junction membrane seals the way out. You need to PHASE through it.', 5); }
    if (first && hasSkill('phase')) { await wait(0.8); g.hud?.hint('PHASE-DASH (SHIFT) through the membrane on the RIGHT!', 5); }
  },
  async mf_sinusoid(g, first) {
    if (!first || S.flags.ch4) return; const r0 = g.room; await wait(4.2); if (!alive(g, r0)) return; S.flags.ch4 = true; save(); chapterCard(g, 'marrow'); /* after the area title clears */ await wait(4.8); if (!alive(g, g.room)) return;
    g.hud?.radio('Sgt. Cee-Dee Four', 'Bone marrow sinusoids. Every blood cell in the body is born here. Parvovirus B19 hunts the baby red cells: watch the swarms!', 7);
  },
  async mf_foundry(g, first) {
    const room = g.room, N = npc(g, 36, 13.5, 'stema'); g.stema = N;
    if (S.flags.stemaMet) return talkable(g, N, 'stema');
    if (!(await meet(g, room, N))) return; await cut(true); await cam.to(N.x - 3, N.y + 0.6, 13, 1.2, N.x - 1.5, N.y);
    await say(N, 'Oh! A neutrophil, all grown up! I\'m Matron Stema, hematopoietic stem cell. I made you, sweetie. Well, one of my great-granddaughters did.', { expr: 'joy' });
    await say(phagoo(), 'Hi Grandma Stema! Did the Shadow King come through the bone?', { expr: 'happy' });
    await say(N, 'He did. Seeded little tumours in the marrow on his way. Bone metastasis. They ache like nothing else.', { expr: 'sad' });
    await say(N, 'Worse: a golden staph dug into the bone behind him. AUREUS. MRSA. Methicillin bounces off it, and its Protein A grabs antibodies by the WRONG end.', { expr: 'angry' });
    await say(N, 'It walled itself in pus: Brodie\'s Abscess, upper RIGHT. And the Nutrient Canal down to the liver is plugged with a CLOT.', { expr: 'scared' });
    await say(phagoo(), 'Then I\'ll drain the abscess and smash the clot!', { expr: 'determined', big: true });
    await say(N, 'Beat Aureus and you\'ll learn to punch like a bone-crusher. Now rest a moment here, dear.', { expr: 'happy' });
    S.flags.stemaMet = true; save(); cam.release(19); await cut(false); if (g.room !== room) return; talkable(g, N, 'stema');
    if (g.nurse) g.setCheckpoint(g.nurse);
    g.hud?.objective('Drain Brodie\'s Abscess (upper RIGHT)', 10);
  },
  async mf_nutrient(g, first) { if (first) { await wait(0.8); g.hud?.hint(hasSkill('breaker') ? 'Charge a FULL punch (amber glow) and smash the clot on the RIGHT!' : 'A fibrin clot plugs the canal. You need a stronger punch.', 5); } },
  async lv_portal(g, first) {
    if (!first || S.flags.ch5) return; const r0 = g.room; await wait(4.2); if (!alive(g, r0)) return; S.flags.ch5 = true; save(); chapterCard(g, 'liver'); /* after the area title clears */ await wait(4.8); if (!alive(g, g.room)) return;
    g.hud?.radio('Matron Stema', 'Portal vein, dear: every drop from the gut passes the liver first. Mosquito-borne sporozoites glide in here and hide in liver cells. Watch the walls!', 7);
  },
  async lv_sinusoid(g, first) {
    const room = g.room, N = npc(g, 37, 14.5, 'kupffer'); g.kupffer = N;
    if (S.flags.kupfferMet) return talkable(g, N, 'kupffer');
    if (!(await meet(g, room, N))) return; await cut(true); await cam.to(N.x - 3, N.y + 0.6, 13, 1.2, N.x - 1.5, N.y);
    await say(N, 'Hold it! Foreman Kupffer, liver macrophage. Nothing gets past this sinusoid without me tasting it first.', { expr: 'angry' });
    await say(phagoo(), 'I\'m a neutrophil! We\'re on the same side!', { expr: 'scared' });
    await say(N, '*sniff* ...Tastes like tar and plaque. Fine, you\'re clean. Unlike HIM.', { expr: 'neutral' });
    await say(N, 'Malaria. A sporozoite crept into a hepatocyte and turned it into a factory: MEROSOMA. Thirty thousand merozoites per cell, and every 48 hours they burst out at once. That\'s the fever.', { expr: 'angry' });
    await say(N, 'And your Shadow King? Out the hepatic vein. Left it plugged with FAT on his way. Fatty liver, the slob.', { expr: 'sad' });
    const c = await choose(phagoo(), [{ text: 'How do I melt fat?' }, { text: 'Where\'s Merosoma?' }]);
    if (c === 0) await say(N, 'Bile acid. Beat Merosoma and I\'ll load your rounds with it myself.', { expr: 'happy' });
    else await say(N, 'Central Vein, upper RIGHT. When it counts down, find the GAP in the burst.', { expr: 'determined' });
    S.flags.kupfferMet = true; save(); cam.release(19); await cut(false); if (g.room !== room) return; talkable(g, N, 'kupffer');
    if (g.nurse) g.setCheckpoint(g.nurse);
    g.hud?.objective('Stop Merosoma in the Central Vein (upper RIGHT)', 10);
  },
  async lv_hepatic(g, first) { if (first) { await wait(0.8); g.hud?.hint(hasSkill('acid') ? 'SHOOT the fat plug on the RIGHT: acid rounds melt it!' : 'A fat plug seals the vein. Something corrosive would melt it.', 5); } },
  async ht_ivc(g, first) {
    if (!first || S.flags.ch6) return; const r0 = g.room; await wait(4.2); if (!alive(g, r0)) return; S.flags.ch6 = true; save(); chapterCard(g, 'heart'); /* after the area title clears */ await wait(4.8); if (!alive(g, g.room)) return;
    g.hud?.radio('Foreman Kupffer', 'Vena cava, straight into the right atrium. Everything in there moves on the BEAT. Feel it, kid.', 7);
  },
  async ht_atrium(g, first) {
    const room = g.room, M = myo(g, 34, 10); g.myo = M; M.onTalk = () => g.bark(M, pick(S.flags.boss_vegetor ? ['That backflow\'s still nasty. But you\'ve got the GRIP now. Up the aortic arch, rookie!', 'Lub-DUB! Lub-DUB! Best sound in the world!'] : ['Vegetor\'s on the aortic valve: upper RIGHT, through the Left Ventricle.', 'The valve to the arch opens on the BEAT. DASH through when it parts!', 'Coxsackie fires on the off-beat. Count it: lub... DUB!']), { expr: 'happy', life: 3 }); M.talk = M.onTalk;
    if (S.flags.myoHeart) return;
    if (!(await meet(g, room, M))) return; await cut(true); await cam.to(M.x - 3, M.y + 1, 14, 1.2, M.x - 1.5, M.y);
    M.setPose('wave'); await say(M, 'ROOKIE! Over here! Captain Myo, CARDIAC division now! A hundred thousand reps a day, never skip a beat!', { expr: 'joy', big: true });
    await say(phagoo(), 'Captain! You\'re a heart muscle cell?!', { expr: 'shock' });
    M.setPose('flex'); await say(M, 'Cardiomyocyte, born and bred! But we\'ve got a squatter. VEGETOR. Endocarditis: bacteria and fibrin crusted onto the aortic valve like cauliflower.', { expr: 'angry' });
    M.setPose('point'); await say(M, 'The valve can\'t close. Blood leaks BACK down the arch so hard nobody can swim up it. And it keeps spitting septic clots.', { expr: 'sad' });
    await say(phagoo(), 'Did my parents come through here? And the Shadow King?', { expr: 'scared' });
    await say(M, 'Through a little hole between the atria, the foramen ovale. Straight to the left heart and up the carotid. To the BRAIN, rookie.', { expr: 'shock' });
    M.setPose('idle'); await say(M, 'Knock that squatter off my valve. Then you\'ll have the grip to beat the backflow.', { expr: 'determined' });
    S.flags.myoHeart = true; save(); cam.release(19); await cut(false); if (g.room !== room) return;
    if (g.nurse) g.setCheckpoint(g.nurse);
    g.hud?.objective('Scrape Vegetor off the Aortic Valve (upper RIGHT)', 10);
  },
  async ht_aorta(g, first) { if (first) { await wait(0.8); g.hud?.hint(hasSkill('pressure') ? 'PRESSURE GRIP: swim RIGHT, up against the backflow!' : 'The leaking valve drives a brutal BACKFLOW here. You can\'t swim against it... yet.', 5); } },
  async bb_carotid(g, first) {
    if (!first || S.flags.ch7) return; const r0 = g.room; await wait(4.2); if (!alive(g, r0)) return; S.flags.ch7 = true; save(); chapterCard(g, 'brain'); /* after the area title clears */ await wait(4.8); if (!alive(g, g.room)) return;
    g.hud?.radio('Captain Myo', 'Internal carotid, straight to the brain! Rabies climbs the nerves to get up here, and some amoebas come in through the NOSE. Gross. Stay sharp!', 7);
  },
  async bb_barrier(g, first) {
    const room = g.room, N = npc(g, 16, 13.5, 'glia'); g.glia = N;
    if (S.flags.gliaMet) return talkable(g, N, 'glia');
    if (!(await meet(g, room, N))) return; await cut(true); await cam.to(N.x - 2, N.y + 0.6, 13, 1.2, N.x, N.y);
    await say(N, 'Halt. Blood-Brain Barrier. Tight junctions, end to end. Blood cells do NOT get in.', { expr: 'neutral' });
    await say(phagoo(), 'But I can phase! Like squeezing through... um...', { expr: 'determined' });
    await say(N, 'Diapedesis. Hm. A neutrophil who reads. Major Glia, microglia. We\'re the brain\'s own guard, and there are far too few of us.', { expr: 'happy' });
    await say(N, 'The Shadow King took the Thalamic Throne. He\'s holding two prisoners. White cells. One has a moustache, the other won\'t stop yelling at him.', { expr: 'sad' });
    await say(phagoo(), 'PAPA! MAMA!', { expr: 'cry', big: true });
    await say(N, 'Then go. PHASE through the membranes. Right, through the Cortex. And soldier: tumours lie. Don\'t let it in your head.', { expr: 'determined' });
    S.flags.gliaMet = true; save(); cam.release(19); await cut(false); if (g.room !== room) return; talkable(g, N, 'glia');
    if (g.nurse) g.setCheckpoint(g.nurse);
    g.hud?.objective('Reach the Thalamic Throne (RIGHT)', 10);
  },
  async bb_ventricle(g, first) {
    if (!first || S.flags.mamaRadio) return; S.flags.mamaRadio = true; save(); await wait(1.5); if (!alive(g, g.room)) return;
    g.hud?.radio('Mama Cyta', 'Phagoo...? Is that YOU on the line? Sweetie, don\'t come! He\'s too... Papa, stop biting the tendril! ...Okay, come. But REST at the bench first!', 9);
  },
};
function chapterCard(g, reg) { const R = REGIONS[reg]; g.hud?.chapterCard(R.card.replace(/^CHAPTER\s+/, ''), R.sub); } // the HUD card already prints the CHAPTER kicker

// ---------------- bosses ----------------
const INTRO = {
  boss_hiv: { bio: 'REAL: HIV hunts CD4 helper T-cells, writes itself into their DNA and mutates past every antibody.', lines: [['B', 'Every helper I touch becomes ME. Join the squad, little neutrophil.', 'evil'], ['P', 'You\'re wearing a T-cell helmet. That\'s not yours!', 'angry'], ['B', 'Everything I touch is mine. Including YOU.', 'smug']], tip: 'Dodge the red LANE, then punish. When it DRIFTS, bullets slide off: PUNCH it!', radio: ['Sgt. Cee-Dee Four', 'It\'ll turn my squad against you! Knock the turncoats dizzy and keep hitting the virus!'] },
  boss_mrsa: { bio: 'REAL: MRSA shrugs off methicillin, cloaks itself in clot (coagulase), grabs antibodies backwards (Protein A) and punches holes in white cells (leukocidin).', lines: [['B', 'Methicillin? Penicillin? Cute. I gargle antibiotics.', 'smug'], ['P', 'Then how about a PUNCH?', 'determined']], tip: 'Crack its CLOT PLATES · Protein A shield bats bullets back: flank it or punch · stand in the GAP of the pore ring!', radio: ['Matron Stema', 'Those clot plates soak bullets, dear! Break them with heavy punches!'] },
  boss_malaria: { bio: 'REAL: Plasmodium turns a liver cell into a merozoite factory; they bud off in merosome sacs and burst out together, causing the fever cycle.', lines: [['B', 'Shhh... I\'m just a liver cell. A very, very FULL liver cell.', 'smug'], ['P', 'You\'re full of MALARIA!', 'angry'], ['B', 'Ten thousand of me. Every forty-eight hours. Let\'s begin.', 'evil']], tip: 'Pop the red-cell ROSETTE shields · On the FEVER countdown, find the GAP (green marks)!', radio: ['Foreman Kupffer', 'The rosette cells block your shots! Pop them first, kid!'] },
  boss_vegetor: { bio: 'REAL: infective endocarditis: bacteria and fibrin crust onto a heart valve, wreck it, and shed septic emboli into the blood.', lines: [['B', 'Mmmh. Prime real estate. Warm, wet, and it THROBS.', 'smug'], ['P', 'Get OFF Captain Myo\'s valve!', 'angry']], tip: 'The leaflets SLAM on the beat: leave the red band · Emboli ride the marked lanes · Break the fibrin crust!', radio: ['Captain Myo', 'Count the beat, rookie! LUB... DUB! The leaflets close on the DUB!'] },
  boss_malignus: { bio: 'REAL: a metastatic tumour dodges cell death, grows its own blood vessels (angiogenesis) and flashes "don\'t eat me" signals (PD-L1, CD47) at immune cells.', lines: [], tip: 'Cut the FEEDER VESSELS or it heals · PHASE-DASH through the "don\'t eat me" cloak · dodge the marked roots!', radio: ['Papa Phago', 'Son! The vessels feed it! Cut them, then hit it with everything!'] },
};
const DEFEAT = {
  boss_hiv: ['You can\'t... cure... me...', 'Maybe not. But I can EAT you!'],
  boss_mrsa: ['Resistant... I was... RESISTANT...', 'Not to punches!'],
  boss_malaria: ['The fever... it was supposed to... come back...', 'Fever broken!'],
  boss_vegetor: ['My beautiful... cauliflower...', 'Valve job: done!'],
};
const AFTER = {
  boss_hiv: ['Sgt. Cee-Dee Four', 'My helpers are coming round! And you caught its trick: PHASE through tight-junction membranes. The Shadow went out the medullary cords. GO!', 'Phase through the membrane in the Medullary Cords (DOWN-RIGHT of the hub)'],
  boss_mrsa: ['Matron Stema', 'You drained it! Now charge a FULL punch, dear: CLOT BREAKER. That canal clot is waiting. Oh, and there was a clot in the lymph node too!', 'Smash the clot in the Nutrient Canal'],
  boss_malaria: ['Foreman Kupffer', 'Fever\'s broken! Rounds loaded with bile acid. Melt the fat plug in the Hepatic Vein!', 'Melt the fat plug in the Hepatic Vein'],
  boss_vegetor: ['Captain Myo', 'MY VALVE! Lub-DUB! That backflow will take a while to calm down, but you\'ve got the GRIP now. Up the aortic arch to the BRAIN!', 'Swim up the Aortic Arch against the backflow'],
};
async function bossRoom(g, first) {
  const room = g.room, def = room.def, id = def.boss, cfg = BOSSES[id], sp = room.spawns.find((s) => s.ch === 'S') || { x: room.W / 2, y: room.H / 2 };
  S.flags['arena_' + room.id] = true;
  if (S.flags[id]) { g.boss = null; g.music('explore'); if (id === 'boss_malignus') finalAftermath(g, room); return; }
  const B = (g.boss = spawnBoss3(g, id, sp.x + (id === 'boss_malignus' ? 6 : 4), sp.y)); B.active = false; B.home = [B.x, B.y];
  let cage = null; if (id === 'boss_malignus') cage = captives(g, room);
  g.onBossDefeated = (b) => bossDefeated(g, room, b, cage);
  g.onBossPhase = (b, n) => { if (g.room !== room) return; g.music('boss2'); g.hud?.cutIn(n === 2 ? 'SECOND PHASE' : 'FINAL PHASE', 'boss_' + id.slice(5), cfg.name); };
  const t0 = engine.time; // let the area-title card finish before the intro dialogue starts
  await g.waitUntil(() => g.room !== room || (g.player && g.player.x > 7.5 && !g.cutscene && engine.time - t0 > 3.4)); if (g.room !== room) return;
  const P = g.player, I = INTRO[id], spk = (k) => (k === 'B' ? B : phagoo());
  await cut(true); g.music(null, { fade: 0.5 }); S.flags['arena_' + room.id] = false;
  await cam.to(B.x - 4, B.y + 1, 15, 1.4, B.x - 1, B.y); B.roar(0.8); await wait(0.8);
  g.floatText(B.x, B.y + B.r + 1.6, I.bio, '#fff0d0'); await wait(0.4);
  if (id === 'boss_malignus') await malignusIntro(g, B, cage);
  else for (const [k, t, e] of I.lines) await say(spk(k), t, { expr: e });
  if (g.room !== room) return;
  g.music('boss1'); await g.hud?.bossIntro(cfg.name, cfg.title.toUpperCase());
  cam.release(def.camZ ?? 19); await cut(false); if (g.room !== room) return;
  B.active = true; B.atkCd = 1.4; g.hud?.bossBar(B); g.hud?.hint(I.tip, 7); setTimeout(() => { if (g.room === room && B.alive && !B.dead) g.hud?.radio(I.radio[0], I.radio[1], 6); }, 9000);
}
async function bossDefeated(g, room, B, cage) {
  const id = B.type, cfg = BOSSES[id], P = g.player; if (g.room !== room) return;
  await cut(true); g.music(null, { fade: 1 });
  await cam.to(B.x - 4, B.y + 1, 15, 1, B.x - 1.5, B.y);
  if (id === 'boss_malignus') return malignusDefeated(g, room, B, cage);
  const [bl, pl] = DEFEAT[id]; await say(B, bl, { expr: 'dizzy' }); await say(phagoo(), pl, { expr: 'determined', big: true });
  B.burst(); await wait(1);
  S.flags[id] = true; S.flags['arena_' + room.id] = true; addMats(ENEMIES[id].mats); trophy(cfg.trophy || id); save();
  cam.release(room.def.camZ ?? 19); await cut(false); g.music('victory');
  if (cfg.skill) { grantSkill(cfg.skill); save(); await wait(5.5); }
  if (g.room !== room) return; const [who, txt, obj] = AFTER[id]; g.hud?.radio(who, txt, 9); g.hud?.objective(obj, 12);
  g.hud?.hint('The way DOWN is open now: a shortcut back to the hub.', 6);
}

// ---------- final: Malignus + the captive parents ----------
function captives(g, room) {
  const x = room.W - 7, y = room.H / 2;
  const dad = g.add(new CellNPC(g, x, y + 1.6, { name: 'Papa Phago', voice: 'dad', R: 1.0, face: { mustache: true, brows: true, browThick: 1.3, eyeSize: 0.9, mouthY: 8 }, opacity: 0.93, flowK: 0 }));
  const mom = g.add(new CellNPC(g, x + 0.4, y - 1.6, { name: 'Mama Cyta', voice: 'mom', R: 0.85, puffs: true, face: { lashes: true, eyeSize: 1.0 }, sheen: 0xffb8e8, color: 0xfff6fb, flowK: 0 }));
  dad.model.face.set('angry'); mom.model.face.set('scared'); dad.wander = [dad.x, dad.y]; mom.wander = [mom.x, mom.y];
  // root cage: dark-red tumour roots wrapped around them (low-poly, no glow)
  const cg = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: 0x5a1a24, roughness: 0.6, flatShading: true });
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, m = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.26, 6.6, 5), mat); m.position.set(x + Math.cos(a) * 2.2, y, Math.sin(a) * 1.2); m.rotation.z = Math.sin(a * 3) * 0.2; cg.add(m); }
  for (const yy of [-3, 3]) { const r = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.3, 5, 9), mat); r.position.set(x, y + yy, 0); r.rotation.x = Math.PI / 2; r.scale.z = 0.55; cg.add(r); }
  cg.traverse((c) => c.isMesh && (c.castShadow = true)); g.scene.add(cg);
  return { dad, mom, cg, x, y };
}
async function malignusIntro(g, B, C) {
  await cam.to(C.x - 2, C.y, 13, 1, C.x, C.y);
  await say(C.dad, 'SON?! Turn around! Swim home! ...No, wait. Kick its butt first, THEN swim home!', { expr: 'shock', big: true });
  await say(C.mom, 'Phagoo, sweetie, your membrane looks so STRONG. Did you eat your vegetables? Watch out for the ROOTS!', { expr: 'cry' });
  await cam.to(B.x - 4, B.y + 1, 15, 1, B.x - 1, B.y);
  await say(B, 'Little Phagoo. Lymph, bone, liver, heart. Every organ you crossed, I seeded. That is what METASTASIS means.', { expr: 'evil' });
  await say(B, 'Your immune system looks right at me and sees "self". Why would you be any different?', { expr: 'smug' });
  const c = await choose(phagoo(), [{ text: 'Because I\'m a SOLDIER.' }, { text: 'Because those are MY PARENTS.' }]);
  await say(phagoo(), c === 0 ? 'Because I\'m a soldier. And soldiers don\'t fall for "don\'t eat me" signs!' : 'Because you took my family. And I came all this way to bring them HOME!', { expr: 'determined', big: true });
  B.roar(0.6); engine.shake(1);
}
async function malignusDefeated(g, room, B, C) {
  await say(B, 'Remission... is not... a cure... I will... come... ba—', { expr: 'dizzy' });
  await say(phagoo(), 'Then I\'ll be waiting. Memory cells never forget.', { expr: 'determined', big: true });
  B.burst(); await wait(1.2); if (g.room !== room) return;
  // the cage crumbles
  g.sfx('membrane_tear', { pitch: 0.6 }); g.sfx('glucose_break'); engine.shake(0.6);
  if (C?.cg) { C.cg.traverse((c) => c.isMesh && particles.burst('shard', c.getWorldPosition(new THREE.Vector3()).x, C.y, 4, { speed: [3, 8], life: 0.7, size: 0.4, color: 0x5a1a24, spin: true })); C.cg.parent?.remove(C.cg); }
  const P = g.player; await cam.to(P.x + 3, P.y + 0.6, 13, 1.2, P.x + 2, P.y);
  if (C) { C.dad.wander = null; C.mom.wander = null; await Promise.all([C.dad.moveTo(P.x + 2.4, P.y + 1, 8), C.mom.moveTo(P.x + 2, P.y - 1.2, 8)]); }
  g.music('family');
  if (C) {
    await say(C.mom, 'My BABY! Look at you! You crossed the WHOLE BODY! Are you eating? You look like you\'re eating!', { expr: 'cry', big: true });
    await say(C.dad, 'Son... *sniff* ...I\'m not crying. It\'s the cerebrospinal fluid. It gets in your eyes.', { expr: 'sob' });
    await say(phagoo(), 'Mama! Papa! I followed the trail the whole way! The lymph, the bone, the liver, the HEART!', { expr: 'joy', big: true });
    await say(C.dad, 'And now your body will remember. That\'s what makes a MEMORY cell, son. If it ever comes back, the whole army knows its face.', { expr: 'happy' });
    await say(C.mom, 'Now let\'s go HOME. I\'m making bile tea.', { expr: 'happy' });
    await say(phagoo(), '...Can I fight Malignus again instead?', { expr: 'sick' });
  }
  S.flags.boss_malignus = true; S.flags.memoryCell = true; S.flags.parentsSaved = true; S.flags['arena_' + room.id] = true; addMats(ENEMIES.boss_malignus.mats); trophy('boss_malignus'); save();
  cam.release(room.def.camZ ?? 20); await cut(false); g.music('victory');
  g.hud?.chapterCard('REMISSION', 'The body remembers. Phagoo brought the family home.');
  setTimeout(() => { if (g.room === room) g.hud?.chapterCard('THE END', 'Thanks for playing PHAGOO'); }, 7000);
  if (C) { C.dad.talkable = true; C.dad.onTalk = () => g.bark(C.dad, pick(['Proud of you, soldier.', 'Your mother wants to know if you brushed your flagella.', 'One day you\'ll make a fine Drill Sergeant.']), { expr: 'happy' }); C.mom.talkable = true; C.mom.onTalk = () => g.bark(C.mom, pick(['Bile tea at home, sweetie!', 'You look so GROWN.', 'Don\'t you ever scare me like that again!']), { expr: 'joy' }); }
}
function finalAftermath(g, room) { // revisit after the ending: the family waits on the empty throne
  const x = room.W / 2, y = room.H / 2;
  const dad = g.add(new CellNPC(g, x + 2, y + 1, { name: 'Papa Phago', voice: 'dad', R: 1.0, face: { mustache: true, brows: true, browThick: 1.3, eyeSize: 0.9, mouthY: 8 }, opacity: 0.93, flowK: 0 }));
  const mom = g.add(new CellNPC(g, x + 3.5, y - 1, { name: 'Mama Cyta', voice: 'mom', R: 0.85, puffs: true, face: { lashes: true, eyeSize: 1.0 }, sheen: 0xffb8e8, color: 0xfff6fb, flowK: 0 }));
  dad.wander = [dad.x, dad.y]; mom.wander = [mom.x, mom.y]; dad.model.face.set('happy'); mom.model.face.set('joy');
  dad.talkable = mom.talkable = true; dad.onTalk = () => g.bark(dad, 'Ready to go home, soldier?', { expr: 'happy' }); mom.onTalk = () => g.bark(mom, 'I packed snacks for the trip back!', { expr: 'joy' });
}

// ---------------- entry points (rooms3.js) ----------------
export function enter(g, first, o) {
  G = g; const room = g.room, def = room.def;
  g.bpm = def.bpm ?? null; g.boss = def.boss ? g.boss : null; if (!def.boss) { g.onBossPhase = null; }
  room.flow = [...room.flow]; g.rs = { inst: room, flow0: [...room.flow], hintT: 0, trT: 0 };
  populate3(g, room);
  checkTrophies();
  if (def.boss) { bossRoom(g, first); return; }
  SCENES[room.id]?.(g, first, o);
}
export function update(g, dt) {
  const room = g.room, R = g.rs?.inst === room ? g.rs : null, P = g.player; if (!R) return;
  // the heart: blood surges on every contraction (systole) and the decor ridges thump (decor uses shared.beat)
  if (g.bpm) { const bt = (engine.time * g.bpm / 60) % 1, k = 0.55 + Math.pow(1 - bt, 4) * 1.6; room.flow[0] = R.flow0[0] * k; room.flow[1] = R.flow0[1] * k; }
  // strong currents: without the Pressure Grip you get swept back
  if (P && !P.dead && !g.cutscene && room.currents?.length) {
    for (const z of room.currents) {
      if (!z.strong || !(P.x > z.x && P.x < z.x + z.w && P.y > z.y && P.y < z.y + z.h)) continue;
      const l = Math.hypot(z.vx, z.vy) || 1, ux = z.vx / l, uy = z.vy / l;
      if (Math.random() < dt * 20) particles.spawn('speed', { x: P.x + rand(-1.5, 1.5), y: P.y + rand(-1.5, 1.5), vx: ux * 14, vy: uy * 14, life: 0.25, size: 1, rot: Math.atan2(uy, ux), color: 0xfff4e8, alpha: 0.5, drag: 0 });
      if (hasSkill('pressure')) { if ((R.hintT -= dt) <= 0) { R.hintT = 30; g.floatText(P.x, P.y + 1.3, 'PRESSURE GRIP!', '#e8f6ff'); } break; }
      P.x += ux * 7.5 * dt; P.y += uy * 7.5 * dt; P.vx += ux * 18 * dt; P.vy += uy * 18 * dt;
      if ((R.hintT -= dt) <= 0) { R.hintT = 4; g.floatText(P.x, P.y + 1.3, 'The current is too strong! You need a firmer GRIP...', '#ffe0c0'); g.sfx('current_whoosh', { vol: 0.5 }); }
      break;
    }
  }
  if ((R.trT -= dt) <= 0) { R.trT = 1.5; checkTrophies(); }
}
function checkTrophies() {
  if (Object.keys(MAPS3).every((k) => S.visited[k])) trophy('metastasis');
  if (SECRETS.every((k) => S.visited[k])) trophy('secrets5');
  if (CACHES.every(([r, k]) => S.flags['gone_' + r]?.[k])) trophy('caches');
}
// debug/test hooks (eval): __ch3.CACHES, __ch3.win()
export const debug = { CACHES, SECRETS, win() { const B = G?.boss; if (!B || B.dead) return false; B.active = true; B.phase = 3; B.invT = 0; B.hp = 1; B.cloakOn = false; B.driftT = 0; B.shieldT = 0; B.invuln = false; B.cancelAct(); return B.takeHit({ dmg: 999, type: 'punch' }); } };
try { window.__ch3 = debug; } catch {}
