// ARSENAL: weapon + cosmetic gear DATA. There is only ONE gun now (the AB-47 antibody blaster), upgraded through the
// skill tree (PARTS.gun). The other WEAPONS entries stay as visual/legacy data only (gfx/guns.js, sprites, old saves);
// the loadout/economy API below is kept so older importers don't break, but it is inert (no buying, no swapping).
import { S, bus, nodeFx } from './state.js';

// cls: RIFLE | SIDEARM | SMG | SHOTGUN | MARKSMAN | LAUNCHER   fire: auto | semi | pump
// dmg per projectile, rpm = rounds/min, spread = radians (half-angle), speed = world u/s, range = world units,
// reload = seconds (pump weapons: per shell), reserveMax = Infinity for sidearms
export const WEAPONS = {
  // base stats: deliberately modest (punching fills the vessel faster and hits harder up close) — PARTS.gun upgrades it
  ab_rifle: { id: 'ab_rifle', name: 'AB-47 Antibody Blaster', short: 'AB-47', cls: 'RIFLE', fire: 'auto', mag: 14, reserveMax: Infinity, rpm: 330, dmg: 6.5, spread: 0.03, pellets: 1, speed: 36, range: 16, reload: 1.45, kick: 0.5, color: 0x5ef2ff, round: 'Y-ANTIBODY', desc: 'Your one and only gun. Fires Y-shaped antibodies that tag germs for eating. Upgrade it in your GENES; it never runs dry, but reloading leaves you open.', cost: null },
  enz_pistol: { id: 'enz_pistol', name: 'P9 Enzyme Sidearm', short: 'P9', cls: 'SIDEARM', fire: 'semi', mag: 12, reserveMax: Infinity, rpm: 400, dmg: 10, spread: 0.02, pellets: 1, speed: 34, range: 15, reload: 1.0, kick: 0.35, color: 0xffd23f, round: 'ENZYME', desc: 'Never runs dry. Your cell makes these enzyme pellets on the fly.', cost: null },
  cyto_smg: { id: 'cyto_smg', name: 'CYTO-9 Cytokine SMG', short: 'CYTO-9', cls: 'SMG', fire: 'auto', mag: 40, reserveMax: 240, rpm: 900, dmg: 4.5, spread: 0.09, pellets: 1, speed: 32, range: 12, reload: 1.3, kick: 0.3, color: 0xff5ad1, round: 'CYTOKINE', desc: 'Sprays inflammatory signals. Huge rate of fire, wide spread.', cost: { glucose: 140, protein: 4 } },
  lyso_shotgun: { id: 'lyso_shotgun', name: 'LYS-12 Lysozyme Scattergun', short: 'LYS-12', cls: 'SHOTGUN', fire: 'pump', mag: 6, reserveMax: 36, rpm: 75, dmg: 6, spread: 0.28, pellets: 7, speed: 30, range: 8, reload: 0.42, kick: 1.2, color: 0xff8a3a, round: 'LYSOZYME', desc: 'Close-range cell-wall shredder. Seven acid pellets per pump.', cost: { glucose: 180, enzyme: 3 } },
  mac_marksman: { id: 'mac_marksman', name: 'MAC-50 Macrophage Marksman', short: 'MAC-50', cls: 'MARKSMAN', fire: 'semi', mag: 5, reserveMax: 30, rpm: 55, dmg: 46, spread: 0.004, pellets: 1, speed: 70, range: 30, reload: 2.0, kick: 1.4, color: 0xb48cff, round: 'PIERCER', desc: 'Long-range piercing round. Passes through every germ in its path.', pierce: true, cost: { glucose: 220, protein: 6, lipid: 2 } },
  perox_launcher: { id: 'perox_launcher', name: 'H2O2 Peroxide Launcher', short: 'H2O2', cls: 'LAUNCHER', fire: 'semi', mag: 3, reserveMax: 12, rpm: 60, dmg: 38, spread: 0.01, pellets: 1, speed: 16, range: 14, reload: 2.3, kick: 1.8, color: 0x9dff5a, round: 'OXIDIZER', desc: 'Lobs fizzing peroxide grenades. Big splash damage, melts fat and biofilm.', splash: 2.6, cost: { glucose: 300, enzyme: 5, lipid: 3 } },
};
export const WEAPON_ORDER = ['ab_rifle']; // the only issued weapon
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

// ---- inert legacy API (fields on S: S.ammo, S.look; S.arsenal/S.loadout are fixed to the AB-47) ----
export const weaponDef = (id) => WEAPONS[id] || WEAPONS.ab_rifle;
export const owned = (id) => id === 'ab_rifle';
export const ownedWeapons = () => ['ab_rifle'];
export function ammoOf(id = 'ab_rifle') {
  const w = weaponDef(id); S.ammo ||= {};
  return (S.ammo[id] ||= { mag: w.mag + (id === 'ab_rifle' ? nodeFx('gunMag') : 0), reserve: 0 }); // reserve is infinite (ignored)
}
export function loadoutIds() { return ['ab_rifle', null]; }
export function setLoadout() { return false; } // no swapping
export function buyWeapon() { return false; } // no gun shop
export function grantWeapon() { return false; } // bosses no longer drop guns
export function setLook(key, id) { if (!GEAR[key]?.some((o) => o.id === id)) return false; S.look[key] = id; bus.emit('look', { ...S.look }); return true; }
// bench / checkpoint: top the magazine back up (reserve is infinite)
export function refillAmmo(frac = 1) { if (frac >= 1) { const a = ammoOf('ab_rifle'); a.mag = WEAPONS.ab_rifle.mag + nodeFx('gunMag'); } bus.emit('ammo'); }
