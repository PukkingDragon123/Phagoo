// ARSENAL: weapon + gear data and loadout state API (shared contract — gun runtime lives in gun.js).
import { S, bus, canAfford, pay } from './state.js';

// cls: RIFLE | SIDEARM | SMG | SHOTGUN | MARKSMAN | LAUNCHER   fire: auto | semi | pump
// dmg per projectile, rpm = rounds/min, spread = radians (half-angle), speed = world u/s, range = world units,
// reload = seconds (pump weapons: per shell), reserveMax = Infinity for sidearms
export const WEAPONS = {
  ab_rifle: { id: 'ab_rifle', name: 'AB-47 Antibody Rifle', short: 'AB-47', cls: 'RIFLE', fire: 'auto', mag: 30, reserveMax: 180, rpm: 560, dmg: 7, spread: 0.035, pellets: 1, speed: 38, range: 18, reload: 1.6, kick: 0.5, color: 0x5ef2ff, round: 'Y-ANTIBODY', desc: 'Standard-issue immune rifle. Fires Y-shaped antibodies that tag germs for eating.', cost: null },
  enz_pistol: { id: 'enz_pistol', name: 'P9 Enzyme Sidearm', short: 'P9', cls: 'SIDEARM', fire: 'semi', mag: 12, reserveMax: Infinity, rpm: 400, dmg: 10, spread: 0.02, pellets: 1, speed: 34, range: 15, reload: 1.0, kick: 0.35, color: 0xffd23f, round: 'ENZYME', desc: 'Never runs dry. Your cell makes these enzyme pellets on the fly.', cost: null },
  cyto_smg: { id: 'cyto_smg', name: 'CYTO-9 Cytokine SMG', short: 'CYTO-9', cls: 'SMG', fire: 'auto', mag: 40, reserveMax: 240, rpm: 900, dmg: 4.5, spread: 0.09, pellets: 1, speed: 32, range: 12, reload: 1.3, kick: 0.3, color: 0xff5ad1, round: 'CYTOKINE', desc: 'Sprays inflammatory signals. Huge rate of fire, wide spread.', cost: { glucose: 140, protein: 4 } },
  lyso_shotgun: { id: 'lyso_shotgun', name: 'LYS-12 Lysozyme Scattergun', short: 'LYS-12', cls: 'SHOTGUN', fire: 'pump', mag: 6, reserveMax: 36, rpm: 75, dmg: 6, spread: 0.28, pellets: 7, speed: 30, range: 8, reload: 0.42, kick: 1.2, color: 0xff8a3a, round: 'LYSOZYME', desc: 'Close-range cell-wall shredder. Seven acid pellets per pump.', cost: { glucose: 180, enzyme: 3 } },
  mac_marksman: { id: 'mac_marksman', name: 'MAC-50 Macrophage Marksman', short: 'MAC-50', cls: 'MARKSMAN', fire: 'semi', mag: 5, reserveMax: 30, rpm: 55, dmg: 46, spread: 0.004, pellets: 1, speed: 70, range: 30, reload: 2.0, kick: 1.4, color: 0xb48cff, round: 'PIERCER', desc: 'Long-range piercing round. Passes through every germ in its path.', pierce: true, cost: { glucose: 220, protein: 6, lipid: 2 } },
  perox_launcher: { id: 'perox_launcher', name: 'H2O2 Peroxide Launcher', short: 'H2O2', cls: 'LAUNCHER', fire: 'semi', mag: 3, reserveMax: 12, rpm: 60, dmg: 38, spread: 0.01, pellets: 1, speed: 16, range: 14, reload: 2.3, kick: 1.8, color: 0x9dff5a, round: 'OXIDIZER', desc: 'Lobs fizzing peroxide grenades. Big splash damage, melts fat and biofilm.', splash: 2.6, cost: { glucose: 300, enzyme: 5, lipid: 3 } },
};
export const WEAPON_ORDER = ['ab_rifle', 'enz_pistol', 'cyto_smg', 'lyso_shotgun', 'mac_marksman', 'perox_launcher'];
// normalized 0..1 stat bars for UI
export function weaponBars(id) {
  const w = WEAPONS[id], dps = (w.dmg * w.pellets * w.rpm) / 60;
  return { DAMAGE: Math.min(1, (w.dmg * w.pellets) / 48), 'FIRE RATE': Math.min(1, w.rpm / 900), MAGAZINE: Math.min(1, w.mag / 40), RELOAD: Math.min(1, 0.5 / (w.fire === 'pump' ? w.reload * 2 : w.reload)), RANGE: Math.min(1, w.range / 30), DPS: Math.min(1, dps / 80) };
}

// Cosmetic gear (soldier theme). Each option: { id, name, ... }.
export const GEAR = {
  helmet: [
    { id: 'helmet', name: 'Steel Pot' }, { id: 'goggles', name: 'Pot + Goggles' }, { id: 'beret', name: 'Beret' },
    { id: 'cap', name: 'Patrol Cap' }, { id: 'bandana', name: 'Bandana' }, { id: 'none', name: 'Bare' },
  ],
  camo: [ // used on helmet, vest, gun furniture
    { id: 'olive', name: 'Olive Drab', colors: [0x5d6b2f, 0x46521f, 0x7a8a3e] },
    { id: 'woodland', name: 'Woodland', colors: [0x4f5d2a, 0x2f2a1c, 0x7d6a3a, 0x6f8a3a] },
    { id: 'desert', name: 'Desert', colors: [0xc8a870, 0xa8865a, 0xe0c890] },
    { id: 'urban', name: 'Urban', colors: [0x6a6e78, 0x3a3e48, 0xa8acb4] },
    { id: 'tiger', name: 'Tiger', colors: [0x6a7a34, 0x1e1e14, 0x9aa050] },
    { id: 'plasma', name: 'Plasma Pink', colors: [0xff5c9a, 0xb03070, 0xffb0cc] },
    { id: 'nucleus', name: 'Nucleus Violet', colors: [0x8a4cff, 0x4a1ea0, 0xc8a0ff] },
  ],
  vest: [{ id: 'vest', name: 'Plate Carrier' }, { id: 'bandolier', name: 'Bandolier' }, { id: 'harness', name: 'Light Harness' }, { id: 'none', name: 'None' }],
  gloves: [
    { id: 'tactical', name: 'Tactical Black', color: 0x24262c }, { id: 'olive', name: 'Olive', color: 0x55602c },
    { id: 'tan', name: 'Coyote Tan', color: 0xb08a58 }, { id: 'white', name: 'Parade White', color: 0xf2eee6 }, { id: 'red', name: 'Medic Red', color: 0xc8303c },
  ],
  paint: [{ id: 'none', name: 'Clean' }, { id: 'stripes', name: 'Eye Black' }, { id: 'tiger', name: 'Tiger Stripes' }, { id: 'skull', name: 'Skull Jaw' }],
  tint: [ // membrane body tint
    { id: 'white', name: 'Leukocyte White', color: 0xf6f2ff }, { id: 'pearl', name: 'Pearl', color: 0xfff2f6 },
    { id: 'mint', name: 'Mint', color: 0xe6fff2 }, { id: 'sky', name: 'Sky', color: 0xe8f4ff }, { id: 'lilac', name: 'Lilac', color: 0xf0e6ff }, { id: 'sun', name: 'Sunny', color: 0xfff8de },
  ],
};
export const DEFAULT_LOOK = { helmet: 'helmet', camo: 'olive', vest: 'vest', gloves: 'tactical', paint: 'stripes', tint: 'white' };
export const gearOpt = (key, id) => GEAR[key].find((o) => o.id === id) || GEAR[key][0];

// ---- state (fields live on S: S.arsenal, S.loadout, S.ammo, S.look — see freshState) ----
export const weaponDef = (id) => WEAPONS[id] || WEAPONS.enz_pistol;
export const owned = (id) => !!S.arsenal?.[id];
export const ownedWeapons = () => WEAPON_ORDER.filter(owned);
export function ammoOf(id) {
  const w = weaponDef(id);
  const a = (S.ammo[id] ||= { mag: w.mag, reserve: w.reserveMax === Infinity ? 0 : w.reserveMax });
  return a; // for Infinity-reserve weapons, reserve is ignored (treat as ∞)
}
export function loadoutIds() { return [S.loadout.primary, S.loadout.secondary]; }
export function setLoadout(slot, id) { // slot: 'primary' | 'secondary'
  if (!owned(id)) return false;
  const other = slot === 'primary' ? 'secondary' : 'primary';
  if (S.loadout[other] === id) S.loadout[other] = S.loadout[slot];
  S.loadout[slot] = id; bus.emit('loadout', { ...S.loadout }); return true;
}
export function buyWeapon(id) {
  const w = WEAPONS[id]; if (!w || owned(id) || !w.cost || !canAfford(w.cost)) return false;
  pay(w.cost); S.arsenal[id] = true; ammoOf(id); bus.emit('arsenal', id); return true;
}
export function grantWeapon(id) { if (!WEAPONS[id] || owned(id)) return false; S.arsenal[id] = true; ammoOf(id); bus.emit('arsenal', id); return true; }
export function setLook(key, id) { if (!GEAR[key]?.some((o) => o.id === id)) return false; S.look[key] = id; bus.emit('look', { ...S.look }); return true; }
export function refillAmmo(frac = 1) { // nurse / checkpoint / eat
  for (const id of ownedWeapons()) { const w = weaponDef(id), a = ammoOf(id); if (w.reserveMax !== Infinity) a.reserve = Math.min(w.reserveMax, a.reserve + Math.ceil(w.reserveMax * frac)); if (frac >= 1) a.mag = w.mag; }
  bus.emit('ammo');
}
