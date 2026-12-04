// Persistent game state, derived stats, progression, single-slot save.
import { MUTATIONS, PARTS, TROPHIES } from './data.js';

const KEY = 'phagoo_save_v1', SKEY = 'phagoo_settings_v1';
export const HP_PER_MASK = 20; // legacy hp scale: player.hp = masks * HP_PER_MASK - chip
const listeners = {};
export const bus = {
  on(e, f) { (listeners[e] ||= new Set()).add(f); return () => listeners[e].delete(f); },
  emit(e, d) { listeners[e]?.forEach((f) => f(d)); },
};
export function freshState() {
  return {
    room: 'home', door: null, checkpoint: null, chapter: 0,
    glucose: 0, mats: { protein: 0, lipid: 0, enzyme: 0 }, level: 1, exp: 0, size: 1,
    hp: 100, nodes: {}, mutations: {}, equipped: { active: [null, null, null], passive: [null, null, null] },
    flags: {}, visited: {}, eaten: {}, kills: 0, eatCount: 0, collect: {}, trophies: {}, deaths: 0, playTime: 0,
    // HK-style vitals (player.js): masks (null = full), digest vessel 0..1, shade = dropped glucose husk {room,x,y,glucose}
    masks: null, vessel: 0, shade: null,
    skills: {}, // permanent movement/utility skills (grantSkill): dash, breaker, acid, pressure, phase
    // ONE gun (AB-47), upgraded via PARTS.gun — arsenal/loadout kept only so old readers don't break
    arsenal: { ab_rifle: true }, loadout: { primary: 'ab_rifle', secondary: null, slot: 0 }, ammo: {},
    look: { helmet: 'helmet', camo: 'olive', vest: 'vest', gloves: 'tactical', paint: 'stripes', tint: 'white' },
  };
}
export let S = freshState();
export const settings = Object.assign({ master: 0.8, music: 0.7, sfx: 0.9, quality: 'high', shake: 1, motionBlur: true, pixel: 'hd' }, safeParse(lsGet(SKEY)));
if (!settings.pixV) { settings.pixel = 'hd'; settings.pixV = 2; } // round 5: HD (less pixelated) is the new default
function safeParse(s) { try { return s ? JSON.parse(s) : {}; } catch { return {}; } }
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function saveSettings() { try { localStorage.setItem(SKEY, JSON.stringify(settings)); } catch {} }
export function hasSave() { try { return !!localStorage.getItem(KEY); } catch { return false; } }
export function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); bus.emit('saved'); return true; } catch { return false; } }
export function load() { const d = safeParse(lsGet(KEY)); if (!d || !d.room) return false; const f = freshState(); S = Object.assign(freshState(), d); for (const k of ['look', 'skills']) S[k] = Object.assign(f[k], d[k]); S.arsenal = f.arsenal; S.loadout = f.loadout; bus.emit('loaded'); return true; }
export function resetSave() { try { localStorage.removeItem(KEY); } catch {} S = freshState(); bus.emit('reset'); }
export function newGame() { S = freshState(); }

export function nodeFx(key) { let v = 0; for (const p of Object.values(PARTS)) for (const n of p.nodes) if (S.nodes[n.id] && n.fx[key]) v += n.fx[key]; return v; }
export function mutLv(id) { return S.mutations[id]?.lv ?? 0; }
export function equippedPassive(id) { return S.equipped.passive.includes(id) ? mutLv(id) : 0; }
export function slots() { return { active: 1 + nodeFx('aslot') + (S.flags.bossSlot ? 1 : 0) > 3 ? 3 : 1 + nodeFx('aslot') + (S.flags.bossSlot ? 1 : 0), passive: Math.min(3, 1 + nodeFx('pslot') + (S.flags.boss2Slot ? 1 : 0)) }; }
export function stats() {
  const thick = equippedPassive('thick_membrane'), chain = equippedPassive('chain_combo'), flag = equippedPassive('flagella_boost'), crab = equippedPassive('crab_claw'), regen = equippedPassive('regen'), sticky = equippedPassive('sticky_membrane'), sense = equippedPassive('glucose_sense'), acid = equippedPassive('acid_blood');
  const lvl = S.level - 1;
  // MASKS (HK): base 5; every 20 of membrane 'hp' fx = +1 mask (mem1, mem2); Thick Membrane +1 / +1 / +2; cap 9. maxHp mirrors masks (HP_PER_MASK each)
  const maxMasks = Math.min(9, 5 + Math.floor(nodeFx('hp') / 20 + 1e-6) + nodeFx('mask') + [0, 1, 1, 2][thick]), maxHp = maxMasks * HP_PER_MASK;
  const regenRate = nodeFx('regen') + [0, 0.006, 0.01, 0.015][regen], armor = nodeFx('armor') + (thick >= 2 ? 0.1 : 0);
  return {
    maxMasks, maxHp, dmg: (1 + lvl * 0.04 + nodeFx('dmg') + [0, 0.2, 0.3, 0.4][crab]) , reach: 1 + nodeFx('reach'), fist: 1 + nodeFx('fist') + (crab ? 0.15 : 0),
    punchRate: 1 + [0, 0.12, 0.24, 0.36][chain] + nodeFx('punchRate'), chain, charge: 1 + nodeFx('charge'), armor,
    speed: 1 + nodeFx('speed') + [0, 0.15, 0.25, 0.35][flag], currentRes: Math.min(0.9, Math.max(flag >= 3 ? 0.6 : flag ? 0.2 : 0, hasSkill('pressure') ? 0.85 : 0) + nodeFx('currentRes')),
    shieldMax: 100 * (1 + nodeFx('shield')), shieldRegen: 9 * (1 + nodeFx('shieldRegen')), parry: nodeFx('parry') > 0,
    digest: 1 + nodeFx('digest'), stomach: 1 + nodeFx('stomach'), eatHeal: 1 + nodeFx('eatHeal'), exp: 1 + nodeFx('exp'),
    regen: regenRate, regenEvery: regenRate > 0 ? Math.min(30, Math.max(8, 0.12 / regenRate)) : 0, engulf: 1 + [0, 0.3, 0.6, 1][sticky] + nodeFx('engulf'), glucoseMult: 1 + [0, 0.3, 0.5, 0.7][sense],
    spin: 1 + nodeFx('spin'), dash: 1 + nodeFx('dash'), size: S.size, armorBreak: crab >= 3 || nodeFx('armorBreak') > 0,
    // chapter II parts (granules / lysosome / mitochondria) + acid blood
    venom: nodeFx('venom') * (1 + nodeFx('venomMul')), shards: nodeFx('shards'), spinPoison: nodeFx('spinPoison'), bonusMat: nodeFx('bonusMat'), weakT: nodeFx('weakT'),
    acidRes: acid ? 1 : nodeFx('acidRes'), toxRes: nodeFx('acidRes'), poisonRes: acid >= 2 ? 0.4 : 0, thorns: acid >= 3, digestGlu: nodeFx('digestGlu'), lowRegen: nodeFx('lowRegen'),
    cdr: Math.min(0.5, nodeFx('cdr')), sprint: nodeFx('sprint'), secondWind: nodeFx('secondWind') > 0,
    lowRegenEvery: nodeFx('lowRegen') > 0 ? 12 : 0,
    // AB-47 upgrades (PARTS.gun) — read by gun.js
    gunDmg: nodeFx('gunDmg'), gunMag: nodeFx('gunMag'), gunRate: nodeFx('gunRate'), gunReload: Math.min(0.6, nodeFx('gunReload')), gunSplit: nodeFx('gunSplit') > 0, gunPierce: nodeFx('gunPierce') > 0, gunBlast: nodeFx('gunBlast') > 0,
    gunCrit: nodeFx('gunCrit'), gunSteady: Math.min(0.7, nodeFx('gunSteady')), gunKnock: nodeFx('gunKnock'), gunLast: nodeFx('gunLast'), gunPoison: nodeFx('gunPoison'),
    // expanded skill tree (data.js PARTS) — read by player.js
    iframes: nodeFx('iframes'), thornDmg: nodeFx('thornDmg'), hazardRes: armor >= 0.1 ? 0.3 : 0, heavyDmg: nodeFx('heavyDmg'), punchWave: nodeFx('punchWave'),
    blockCost: Math.min(0.6, nodeFx('blockCost')), parryVessel: nodeFx('parryVessel'), parryWin: 0.2 + nodeFx('parryWin'), reflect: nodeFx('reflect') > 0,
    rotRes: nodeFx('rotRes') > 0, digestMask: nodeFx('digestMask'), mutChance: nodeFx('mutChance'), digestBurst: nodeFx('digestBurst'),
    dashCd: Math.min(0.6, nodeFx('dashCd')), dashLen: nodeFx('dashLen'), dashHit: nodeFx('dashHit'), spinCd: Math.min(0.6, nodeFx('spinCd')),
    lowDmg: nodeFx('lowDmg'), hurtHaste: nodeFx('hurtHaste'),
    focusSpeed: nodeFx('focusSpeed'), focusDouble: nodeFx('focusDouble') > 0, focusMove: nodeFx('focusMove'), vesselGain: nodeFx('vesselGain'), hurtVessel: nodeFx('hurtVessel'), fullDmg: nodeFx('fullDmg'), focusBurst: nodeFx('focusBurst'),
  };
}
export const expFor = (lv) => Math.round(40 * Math.pow(lv, 1.45));
export function addExp(n) {
  S.exp += Math.round(n * stats().exp); let ups = 0;
  while (S.exp >= expFor(S.level)) { S.exp -= expFor(S.level); S.level++; ups++; }
  if (ups) bus.emit('levelup', S.level);
  bus.emit('stats');
}
export function addGlucose(n) { const v = Math.max(1, Math.round(n * stats().glucoseMult)); S.glucose += v; bus.emit('glucose', v); if (S.glucose >= 500) trophy('rich'); return v; }
export function addMats(m) { for (const k in m) S.mats[k] = (S.mats[k] || 0) + m[k]; bus.emit('stats'); }
export function addMutation(id) {
  const def = MUTATIONS[id]; if (!def) return null;
  const m = (S.mutations[id] ||= { lv: 0, xp: 0 }); let res;
  if (m.lv === 0) { m.lv = 1; res = { id, lv: 1, isNew: true }; autoEquip(id); }
  else { m.xp += 1 + nodeFx('mutXp'); const need = m.lv; /* Gene Splicer (nu6): double progress */ if (m.lv < 3 && m.xp >= need) { m.lv++; m.xp = 0; res = { id, lv: m.lv, upgraded: true }; } else res = { id, lv: m.lv, progress: m.xp / need }; }
  bus.emit('mutation', res); return res;
}
export function autoEquip(id) {
  const def = MUTATIONS[id], kind = def.type, sl = slots()[kind], arr = S.equipped[kind];
  if (arr.includes(id)) return true;
  for (let i = 0; i < sl; i++) if (!arr[i]) { arr[i] = id; bus.emit('equip'); return true; }
  return false;
}
export function equip(kind, i, id) { const arr = S.equipped[kind]; const j = arr.indexOf(id); if (j >= 0) arr[j] = arr[i]; arr[i] = id; bus.emit('equip'); }
export function canAfford(cost) { for (const k in cost) if ((k === 'glucose' ? S.glucose : S.mats[k] || 0) < cost[k]) return false; return true; }
export function pay(cost) { for (const k in cost) { if (k === 'glucose') S.glucose -= cost[k]; else S.mats[k] -= cost[k]; } bus.emit('stats'); }
export function buyNode(part, id) {
  const n = PARTS[part].nodes.find((x) => x.id === id); if (!n || S.nodes[id]) return false;
  if (n.req && !n.req.every((r) => S.nodes[r])) return false; if (n.reqSkill && !hasSkill(n.reqSkill)) return false; if (!canAfford(n.cost)) return false;
  pay(n.cost); S.nodes[id] = true; bus.emit('node', n); bus.emit('stats'); return true;
}
export const SKILLS = ['dash', 'breaker', 'acid', 'pressure', 'phase'];
export { SKILL_INFO } from './data.js'; // name/icon/key/desc per skill (HUD reads ST.SKILL_INFO)
export function hasSkill(id) { return !!S.skills?.[id]; }
export function grantSkill(id) { if (!SKILLS.includes(id) || hasSkill(id)) return false; (S.skills ||= {})[id] = true; bus.emit('skill', id); return true; }
export function trophy(id) { if (S.trophies[id] || !TROPHIES[id]) return; S.trophies[id] = Date.now(); bus.emit('trophy', id); try { const t = safeParse(lsGet('phagoo_trophies')); t[id] = 1; localStorage.setItem('phagoo_trophies', JSON.stringify(t)); } catch {} }
export function allTrophies() { return Object.assign(safeParse(lsGet('phagoo_trophies')), S.trophies); }
