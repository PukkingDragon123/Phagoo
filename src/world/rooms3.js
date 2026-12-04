// Chapters III–VII: five real-anatomy stages chained after the Bronchial Throne, following Malignus's METASTASIS trail
// (lymph node -> bone marrow -> liver -> heart -> brain, the classic routes a spreading tumour takes).
// Each stage: entry -> hub (bench N + NPC) -> upper room -> boss; hub lower door -> exit corridor whose top door drops out
// of the boss arena (shortcut opens once the boss falls) -> next stage behind a skill gate; a false wall in the hub hides
// a secret room. Maps are generated (maps3.js) with exact door spans so the M map lays them out without overlaps.
import * as ch3 from '../game/chapter3.js';
import { MAPS3, ZONES3 } from './maps3.js';

const enter = (g, f, o) => ch3.enter(g, f, o), update = (g, dt) => ch3.update(g, dt);
const STAGE = {
  lymph: { region: 'lymph', regionName: 'CHAPTER III · LYMPH NODE BARRACKS', theme: 'lymphnode', music: 'explore', amb: 'deep', flow: [0.45, 0], rbc: { back: 70, mid: 16, front: 4, color: 0xf2eedc } },
  marrow: { region: 'marrow', regionName: 'CHAPTER IV · MARROW FOUNDRY', theme: 'marrowfoundry', music: 'explore', amb: 'wound', flow: [0.25, 0.1], rbc: { back: 90, mid: 26, front: 6, color: 0xd02a2a } },
  liver: { region: 'liver', regionName: 'CHAPTER V · HEPATIC FILTRATION WORKS', theme: 'liver', music: 'explore', amb: 'bloodstream', flow: [0.6, 0], rbc: { back: 80, mid: 22, front: 5, color: 0xb8202a } },
  heart: { region: 'heart', regionName: 'CHAPTER VI · CARDIAC PUMPWORKS', theme: 'cardiac', music: 'explore', amb: 'bloodstream', flow: [0.9, 0], bpm: 84, rbc: { back: 120, mid: 36, front: 9, color: 0xd0182c } },
  brain: { region: 'brain', regionName: 'CHAPTER VII · BLOOD-BRAIN BARRIER', theme: 'brain', music: 'explore', amb: 'deep', flow: [0.2, 0], rbc: { back: 30, mid: 6, front: 2, color: 0xd0182c } },
};
// [id, stage, name, exits, extra]
const LIST = [
  // ---- III · HILAR LYMPH NODE ----
  ['ln_afferent', 'lymph', 'Afferent Lymphatic', { 1: ['smog_throne', '2'], 2: ['ln_sinus', '1'] }, { bio: 'Lymph trickles in through one-way valves.' }],
  ['ln_sinus', 'lymph', 'Subcapsular Sinus', { 1: ['ln_afferent', '2'], 2: ['ln_cortex', '1'], 3: ['ln_medulla', '1'], 4: ['ln_vault', '1'] }, { camZ: 19 }],
  ['ln_cortex', 'lymph', 'Follicle Cortex', { 1: ['ln_sinus', '2'], 2: ['ln_hilum', '1'] }, {}],
  ['ln_hilum', 'lymph', 'Paracortex Parade Ground', { 1: ['ln_cortex', '2', 'arena_ln_hilum', 'The T-cell zone is sealed. Win the fight!'], 2: ['ln_medulla', '3', 'boss_hiv', 'A one-way lymph valve. It only opens from above... later.'] }, { boss: 'boss_hiv', music: null, camZ: 19, amb: 'wound' }],
  ['ln_medulla', 'lymph', 'Medullary Cords', { 1: ['ln_sinus', '3'], 3: ['ln_hilum', '2', 'boss_hiv', 'The valve above is clamped shut by something in the T-cell zone.'], 2: ['mf_sinusoid', '1'] }, {}],
  ['ln_vault', 'lymph', 'Germinal Center Vault', { 1: ['ln_sinus', '4'] }, { music: 'family', secret: true, memories: ['mom_medal'], memText: { title: 'Mama\'s Marksman Medal', text: 'Mama trained right here as a recruit. Her drill sergeant called her "Sharpshooter Cyta". She still keeps the medal in the sock drawer.' } }],
  // ---- IV · STERNAL MARROW ----
  ['mf_sinusoid', 'marrow', 'Marrow Sinusoids', { 1: ['ln_medulla', '2'], 2: ['mf_foundry', '1'] }, {}],
  ['mf_foundry', 'marrow', 'Hematopoietic Foundry', { 1: ['mf_sinusoid', '2'], 2: ['mf_trabecula', '1'], 3: ['mf_nutrient', '1'], 4: ['mf_ossuary', '1'] }, { camZ: 19, flow: [0.4, 0.15] }],
  ['mf_trabecula', 'marrow', 'Trabecular Lattice', { 1: ['mf_foundry', '2'], 2: ['mf_abscess', '1'] }, {}],
  ['mf_abscess', 'marrow', 'Brodie\'s Abscess', { 1: ['mf_trabecula', '2', 'arena_mf_abscess', 'Pus walls you in. Win the fight!'], 2: ['mf_nutrient', '3', 'boss_mrsa', 'Packed pus. The abscess has to be drained first.'] }, { boss: 'boss_mrsa', music: null, camZ: 19 }],
  ['mf_nutrient', 'marrow', 'Nutrient Canal', { 1: ['mf_foundry', '3'], 3: ['mf_abscess', '2', 'boss_mrsa', 'Bone pus plugs the shaft from above.'], 2: ['lv_portal', '1'] }, {}],
  ['mf_ossuary', 'marrow', 'Yellow Marrow Vault', { 1: ['mf_foundry', '4'] }, { music: 'family', secret: true, memories: ['dad_bones'], memText: { title: 'Papa\'s Funny Bone', text: 'Papa swore he was born "right next to the funny bone". He wasn\'t. He was born in the sternum. He told the joke anyway, every birthday.' } }],
  // ---- V · HEPATIC LOBULE ----
  ['lv_portal', 'liver', 'Portal Vein', { 1: ['mf_nutrient', '2'], 2: ['lv_sinusoid', '1'] }, {}],
  ['lv_sinusoid', 'liver', 'Hepatic Sinusoids', { 1: ['lv_portal', '2'], 2: ['lv_lobule', '1'], 3: ['lv_hepatic', '1'], 4: ['lv_vault', '1'] }, { camZ: 19 }],
  ['lv_lobule', 'liver', 'Hepatocyte Plates', { 1: ['lv_sinusoid', '2'], 2: ['lv_central', '1'] }, {}],
  ['lv_central', 'liver', 'Central Vein', { 1: ['lv_lobule', '2', 'arena_lv_central', 'The vein wall clamps shut. Win the fight!'], 2: ['lv_hepatic', '3', 'boss_malaria', 'Merosome sacs choke the drain.'] }, { boss: 'boss_malaria', music: null, camZ: 19 }],
  ['lv_hepatic', 'liver', 'Hepatic Vein', { 1: ['lv_sinusoid', '3'], 3: ['lv_central', '2', 'boss_malaria', 'Merosome sacs choke the shaft above.'], 2: ['ht_ivc', '1'] }, {}],
  ['lv_vault', 'liver', 'Gallbladder Nook', { 1: ['lv_sinusoid', '4'] }, { music: 'family', secret: true, memories: ['mom_bile'], memText: { title: 'Mama\'s Bitter Medicine', text: 'Mama brewed "bile tea" for every tummy ache. It tasted like a battery. It worked every single time, and she never once said "I told you so" (she said it twice).' } }],
  // ---- VI · THE HEART ----
  ['ht_ivc', 'heart', 'Inferior Vena Cava', { 1: ['lv_hepatic', '2'], 2: ['ht_atrium', '1'] }, {}],
  ['ht_atrium', 'heart', 'Right Atrium', { 1: ['ht_ivc', '2'], 2: ['ht_ventricle', '1'], 3: ['ht_aorta', '1'], 4: ['ht_pericardium', '1'] }, { camZ: 19, music: 'firefighter' }],
  ['ht_ventricle', 'heart', 'Left Ventricle', { 1: ['ht_atrium', '2'], 2: ['ht_valve', '1'] }, { flow: [1.3, 0] }],
  ['ht_valve', 'heart', 'Aortic Valve', { 1: ['ht_ventricle', '2', 'arena_ht_valve', 'The valve slams shut behind you. Win the fight!'], 2: ['ht_aorta', '3', 'boss_vegetor', 'Vegetation clogs the valve root.'] }, { boss: 'boss_vegetor', music: null, camZ: 19 }],
  ['ht_aorta', 'heart', 'Aortic Arch', { 1: ['ht_atrium', '3'], 3: ['ht_valve', '2', 'boss_vegetor', 'Vegetation clogs the valve above.'], 2: ['bb_carotid', '1'] }, { flow: [0.6, 0] }],
  ['ht_pericardium', 'heart', 'Pericardial Sac', { 1: ['ht_atrium', '4'] }, { music: 'family', secret: true, memories: ['dad_drum'], memText: { title: 'Papa\'s Heartbeat Drum', text: 'Papa taught you to count the heartbeat: "Lub-dub, that\'s the drum of home. As long as you hear it, we\'re all still dancing."' } }],
  // ---- VII · BLOOD-BRAIN BARRIER ----
  ['bb_carotid', 'brain', 'Internal Carotid', { 1: ['ht_aorta', '2'], 2: ['bb_barrier', '1'] }, { flow: [0.8, 0] }],
  ['bb_barrier', 'brain', 'Blood-Brain Barrier', { 1: ['bb_carotid', '2'], 2: ['bb_cortex', '1'], 4: ['bb_memory', '1'] }, { camZ: 19 }],
  ['bb_cortex', 'brain', 'Cerebral Cortex', { 1: ['bb_barrier', '2'], 2: ['bb_ventricle', '1'] }, { music: 'danger' }],
  ['bb_ventricle', 'brain', 'Lateral Ventricle', { 1: ['bb_cortex', '2'], 2: ['bb_throne', '1'] }, { music: 'nurse' }],
  ['bb_throne', 'brain', 'Thalamic Throne', { 1: ['bb_ventricle', '2', 'arena_bb_throne', 'The tumour\'s roots seal the way. End this!'] }, { boss: 'boss_malignus', music: null, camZ: 20 }],
  ['bb_memory', 'brain', 'Hippocampus', { 1: ['bb_barrier', '4'] }, { music: 'family', secret: true, memories: ['family_photo'], memText: { title: 'The Family Photo', text: 'The hippocampus keeps the memories. Here is yours: Papa mid-sneeze, Mama rolling her eyes, and you, tiny, waving an antibody like a flag.' } }],
];
export const ROOMS3 = {};
for (const [id, st, name, exits, x] of LIST) {
  const S = STAGE[st], zones = (ZONES3[id] || []).map((z) => ({ ...z }));
  ROOMS3[id] = {
    id, name, ...S, glowChance: 0.05, rotChance: 0.04, camZ: 17, ...x, exits, map: MAPS3[id],
    currents: [...zones, ...(x.currents || [])], enter, update,
  };
  if (x.secret) Object.assign(ROOMS3[id], { light: 1.25, glowChance: 0, rotChance: 0, rbc: { back: 20, mid: 0, front: 2, color: S.rbc.color } });
}
