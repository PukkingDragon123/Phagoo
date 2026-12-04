// Low-poly toy guns, one per WEAPONS entry. Chunky readable silhouettes, toon-shaded gunmetal + pixel-camo furniture,
// glowing bio-ammo strips in the weapon colour, real moving parts.
// buildGun(id, look?) -> THREE.Group, local +X = barrel direction, origin = main-hand grip.
//   userData.muzzle = Object3D at the barrel tip     userData.mag = magazine Object3D (moves on reload; magDir = pull-out dir)
//   userData.grip2  = Object3D where the off-hand holds (child of the pump on the shotgun)
//   userData.pump / .bolt / .drum = extra moving parts (may be undefined)   userData.flash = muzzle-flash quad (hidden)
//   userData.glows = glow materials (pulse them)   userData.len = overall length (gun units * scale)
import * as THREE from 'three';
import { WEAPONS, gearOpt } from '../game/arsenal.js';
import { Kit, cbox, hull, prism, tubeX, xf, clean, decal } from './kit.js';
import { toonMat, glowMat } from './materials.js';
import { camoTex, grainTex, decalTex, pixTex } from './textures.js';

const PI = Math.PI;
let _shared = null;
function shared() {
  if (_shared) return _shared;
  return (_shared = {
    metal: toonMat({ color: 0x3c414c, map: grainTex('metal'), uvs: 1.6, rough: 0.42, metal: 0.35 }),
    steel: toonMat({ color: 0x8e96a4, map: grainTex('metal'), uvs: 1.6, rough: 0.32, metal: 0.55 }),
    dark: toonMat({ color: 0x25272e, map: grainTex('rubber'), uvs: 1.6, rough: 0.85 }),
    brass: toonMat({ color: 0xe0a848, rough: 0.3, metal: 0.65 }),
    red: toonMat({ color: 0xc8303c, map: grainTex('rubber'), uvs: 1.6, rough: 0.6 }),
  });
}
const furnCache = {}, glowCache = {}, lensCache = {};
function furn(camoId) { const c = gearOpt('camo', camoId); return (furnCache[c.id] ||= toonMat({ color: 0xffffff, map: camoTex(c.id, c.colors), uvs: 0.9, rough: 0.7 })); }
const glowOf = (col) => (glowCache[col] ||= glowMat(col, 2.4));
const lensOf = (col) => (lensCache[col] ||= toonMat({ color: col, emissive: col, ei: 0.75, rough: 0.15, metal: 0.4 }));

// pixel muzzle-flash star (white core, hot rim) tinted per weapon
function flashTex() {
  return pixTex('muzzleflash', 16, 16, (g) => {
    const P = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    P(7, 0, 2, 16, '#ffe9a0'); P(0, 7, 16, 2, '#ffe9a0'); P(3, 3, 2, 2, '#ffd060'); P(11, 3, 2, 2, '#ffd060'); P(3, 11, 2, 2, '#ffd060'); P(11, 11, 2, 2, '#ffd060');
    P(5, 5, 6, 6, '#fff3c8'); P(4, 6, 8, 4, '#fff3c8'); P(6, 4, 4, 8, '#fff3c8'); P(6, 6, 4, 4, '#ffffff');
  }, false);
}

// each builder: (A = add to body kit, sub(name, pivot) -> add fn for a moving part kit, M mats, w weapon) -> config
const BUILD = {
  RIFLE(A, sub, M) {
    A(M.metal, cbox(0.5, 0.12, 0.13, 0.025), [0.16, 0.1, 0]); A(M.metal, cbox(0.58, 0.11, 0.12, 0.025), [0.2, 0.21, 0]);
    A(M.dark, cbox(0.14, 0.045, 0.125, 0.01), [0.24, 0.215, 0]); A(M.metal, cbox(0.05, 0.03, 0.08, 0.008), [-0.06, 0.255, 0]);
    A(M.dark, cbox(0.52, 0.03, 0.07, 0.008), [0.22, 0.28, 0]); for (let i = 0; i < 7; i++) A(M.dark, cbox(0.035, 0.025, 0.08, 0.005), [0.0 + i * 0.075, 0.302, 0]);
    // holo sight
    A(M.metal, cbox(0.15, 0.04, 0.085, 0.01), [0.11, 0.33, 0]); A(M.metal, cbox(0.03, 0.11, 0.09, 0.008), [0.045, 0.39, 0]); A(M.metal, cbox(0.03, 0.11, 0.09, 0.008), [0.175, 0.39, 0]);
    A(M.metal, cbox(0.165, 0.025, 0.095, 0.008), [0.11, 0.45, 0]); A(M.lens, cbox(0.012, 0.075, 0.07, 0.003), [0.17, 0.39, 0]); A(M.glow, cbox(0.016, 0.018, 0.018, 0.002), [0.168, 0.392, 0]);
    // handguard + vents + bio strip
    A(M.furn, cbox(0.44, 0.17, 0.15, 0.045), [0.66, 0.18, 0]);
    for (let i = 0; i < 3; i++) A(M.dark, cbox(0.07, 0.035, 0.156, 0.01), [0.56 + i * 0.1, 0.215, 0]);
    A(M.glow, cbox(0.34, 0.024, 0.157, 0.004), [0.66, 0.14, 0]);
    A(M.metal, cbox(0.06, 0.075, 0.075, 0.012), [0.91, 0.2, 0]); A(M.metal, cbox(0.03, 0.1, 0.03, 0.006), [0.91, 0.28, 0]);
    A(M.metal, tubeX(6, 0.03, 0.3), [1.03, 0.2, 0]); A(M.dark, cbox(0.12, 0.08, 0.08, 0.016), [1.18, 0.2, 0]); A(M.glow, cbox(0.02, 0.083, 0.083, 0.006), [1.15, 0.2, 0]);
    // grip, trigger
    A(M.dark, cbox(0.11, 0.28, 0.1, 0.03), [-0.01, -0.03, 0], [0, 0, -0.28]);
    A(M.metal, cbox(0.17, 0.022, 0.03, 0.006), [0.12, 0.015, 0]); A(M.metal, cbox(0.022, 0.06, 0.03, 0.006), [0.2, 0.04, 0]); A(M.steel, cbox(0.02, 0.06, 0.02, 0.004), [0.09, 0.05, 0], [0, 0, 0.3]);
    A(M.metal, cbox(0.15, 0.06, 0.13, 0.02), [0.31, 0.02, 0]);
    // stock
    A(M.furn, hull([[-0.06, 0.255, 0.056], [-0.06, 0.255, -0.056], [-0.06, 0.07, 0.056], [-0.06, 0.07, -0.056], [-0.5, 0.25, 0.066], [-0.5, 0.25, -0.066], [-0.5, -0.08, 0.066], [-0.5, -0.08, -0.066], [-0.3, -0.03, 0.06], [-0.3, -0.03, -0.06]]));
    A(M.dark, cbox(0.045, 0.34, 0.14, 0.012), [-0.52, 0.085, 0]); A(M.glow, cbox(0.2, 0.016, 0.135, 0.004), [-0.3, 0.2, 0]);
    const mag = sub('mag', [0.31, 0.0, 0]);
    mag(M.metal, cbox(0.115, 0.17, 0.085, 0.02), [0.0, -0.075, 0], [0, 0, 0.1]); mag(M.metal, cbox(0.115, 0.16, 0.085, 0.02), [0.04, -0.215, 0], [0, 0, 0.3]);
    mag(M.dark, cbox(0.13, 0.03, 0.095, 0.008), [0.075, -0.295, 0], [0, 0, 0.3]); mag(M.glow, cbox(0.028, 0.2, 0.088, 0.004), [0.0, -0.14, 0], [0, 0, 0.2]);
    return { sc: 0.68, muzzle: [1.25, 0.2], grip2: [0.64, 0.05], magDir: [0.15, -1], decals: [['antibody', -0.31, 0.12, 0.068, 0.13]], flash: 0.55 };
  },
  SIDEARM(A, sub, M) {
    A(M.metal, cbox(0.46, 0.12, 0.1, 0.025), [0.13, 0.15, 0]); for (let i = 0; i < 4; i++) A(M.dark, cbox(0.012, 0.09, 0.104, 0.003), [-0.06 + i * 0.03, 0.15, 0]);
    A(M.dark, cbox(0.1, 0.035, 0.02, 0.005), [0.17, 0.185, 0.05]); A(M.dark, cbox(0.035, 0.035, 0.08, 0.006), [-0.07, 0.225, 0]); A(M.dark, cbox(0.025, 0.03, 0.025, 0.005), [0.33, 0.22, 0]);
    A(M.glow, cbox(0.012, 0.012, 0.03, 0.002), [0.33, 0.236, 0]); A(M.glow, cbox(0.012, 0.012, 0.084, 0.002), [-0.07, 0.244, 0]);
    A(M.dark, tubeX(6, 0.03, 0.05), [0.37, 0.155, 0]); A(M.glow, cbox(0.3, 0.018, 0.104, 0.004), [0.15, 0.115, 0]);
    A(M.furn, cbox(0.42, 0.07, 0.092, 0.02), [0.12, 0.06, 0]); A(M.dark, cbox(0.14, 0.025, 0.06, 0.006), [0.25, 0.02, 0]);
    A(M.furn, cbox(0.15, 0.022, 0.05, 0.006), [0.08, -0.005, 0]); A(M.furn, cbox(0.022, 0.07, 0.05, 0.006), [0.15, 0.025, 0]); A(M.steel, cbox(0.02, 0.05, 0.02, 0.004), [0.065, 0.03, 0], [0, 0, 0.25]);
    A(M.furn, cbox(0.12, 0.3, 0.1, 0.03), [-0.02, -0.06, 0], [0, 0, -0.22]); A(M.dark, cbox(0.08, 0.2, 0.104, 0.012), [-0.025, -0.07, 0], [0, 0, -0.22]);
    A(M.furn, cbox(0.08, 0.04, 0.09, 0.015), [-0.08, 0.1, 0], [0, 0, 0.4]);
    const mag = sub('mag', [-0.055, -0.2, 0]);
    mag(M.metal, cbox(0.085, 0.24, 0.07, 0.015), [0.028, 0.11, 0], [0, 0, -0.22]); mag(M.dark, cbox(0.13, 0.035, 0.108, 0.01), [0, -0.005, 0], [0, 0, -0.22]); mag(M.glow, cbox(0.05, 0.012, 0.11, 0.003), [0.0, -0.02, 0], [0, 0, -0.22]);
    return { sc: 0.8, muzzle: [0.41, 0.155], grip2: [0.08, -0.15], magDir: [-0.22, -1], flash: 0.4 };
  },
  SMG(A, sub, M) {
    A(M.metal, cbox(0.5, 0.2, 0.13, 0.03), [0.16, 0.16, 0]); A(M.dark, cbox(0.3, 0.04, 0.08, 0.01), [0.16, 0.28, 0]);
    A(M.lens, tubeX(8, 0.065, 0.24), [0.16, 0.345, 0]); A(M.metal, tubeX(8, 0.074, 0.035), [0.03, 0.345, 0]); A(M.metal, tubeX(8, 0.074, 0.035), [0.29, 0.345, 0]); A(M.glow, tubeX(8, 0.068, 0.04), [0.16, 0.345, 0]);
    A(M.dark, cbox(0.32, 0.14, 0.125, 0.03), [0.56, 0.17, 0]); for (let i = 0; i < 3; i++) for (let r = 0; r < 2; r++) A(M.glow, cbox(0.035, 0.03, 0.128, 0.004), [0.47 + i * 0.08, 0.145 + r * 0.05, 0]);
    A(M.metal, tubeX(6, 0.032, 0.1), [0.76, 0.17, 0]); A(M.dark, cbox(0.07, 0.07, 0.07, 0.014), [0.82, 0.17, 0]);
    A(M.metal, cbox(0.04, 0.05, 0.1, 0.01), [-0.06, 0.22, 0]); A(M.dark, cbox(0.12, 0.05, 0.02, 0.006), [0.3, 0.2, 0.068]);
    A(M.dark, cbox(0.11, 0.26, 0.1, 0.03), [0, -0.04, 0], [0, 0, -0.2]);
    A(M.metal, cbox(0.15, 0.022, 0.03, 0.006), [0.1, 0.035, 0]); A(M.steel, cbox(0.02, 0.05, 0.02, 0.004), [0.08, 0.06, 0], [0, 0, 0.3]);
    A(M.furn, cbox(0.09, 0.22, 0.095, 0.028), [0.53, -0.03, 0], [0, 0, -0.1]); A(M.furn, cbox(0.13, 0.04, 0.1, 0.012), [0.53, 0.085, 0]);
    for (const z of [0.045, -0.045]) { A(M.metal, cbox(0.4, 0.025, 0.025, 0.006), [-0.27, 0.22, z]); A(M.metal, cbox(0.4, 0.025, 0.025, 0.006), [-0.27, 0.09, z], [0, 0, 0.1]); }
    A(M.dark, cbox(0.045, 0.26, 0.13, 0.015), [-0.47, 0.14, 0]);
    const mag = sub('mag', [0.25, 0.06, 0]);
    mag(M.metal, cbox(0.1, 0.38, 0.075, 0.02), [0, -0.19, 0], [0, 0, 0.05]); mag(M.dark, cbox(0.115, 0.03, 0.09, 0.008), [0.02, -0.38, 0], [0, 0, 0.05]); mag(M.glow, cbox(0.024, 0.28, 0.078, 0.004), [0.0, -0.17, 0], [0, 0, 0.05]);
    return { sc: 0.72, muzzle: [0.87, 0.17], grip2: [0.53, -0.03], magDir: [0.05, -1], flash: 0.5 };
  },
  SHOTGUN(A, sub, M) {
    A(M.metal, cbox(0.42, 0.17, 0.12, 0.03), [0.14, 0.17, 0]); A(M.dark, cbox(0.26, 0.11, 0.02, 0.006), [0.13, 0.18, 0.068]);
    for (let i = 0; i < 4; i++) { const x = 0.04 + i * 0.062; A(M.red, cbox(0.046, 0.085, 0.03, 0.008), [x, 0.19, 0.086]); A(M.brass, cbox(0.05, 0.03, 0.032, 0.006), [x, 0.135, 0.086]); A(M.glow, cbox(0.04, 0.014, 0.033, 0.003), [x, 0.238, 0.086]); }
    A(M.metal, tubeX(8, 0.05, 0.82), [0.75, 0.225, 0]); A(M.dark, cbox(0.72, 0.02, 0.03, 0.005), [0.76, 0.282, 0]); A(M.glow, cbox(0.022, 0.022, 0.022, 0.004), [1.14, 0.298, 0]);
    A(M.metal, tubeX(8, 0.042, 0.62), [0.66, 0.12, 0]); A(M.dark, tubeX(8, 0.049, 0.05), [0.98, 0.12, 0]); A(M.dark, tubeX(8, 0.06, 0.06), [1.14, 0.225, 0]);
    A(M.dark, cbox(0.11, 0.27, 0.1, 0.03), [0.0, -0.03, 0], [0, 0, -0.25]);
    A(M.metal, cbox(0.16, 0.022, 0.03, 0.006), [0.11, 0.03, 0]); A(M.steel, cbox(0.02, 0.05, 0.02, 0.004), [0.09, 0.06, 0], [0, 0, 0.3]);
    A(M.furn, hull([[-0.06, 0.25, 0.058], [-0.06, 0.25, -0.058], [-0.06, 0.09, 0.058], [-0.06, 0.09, -0.058], [-0.52, 0.26, 0.068], [-0.52, 0.26, -0.068], [-0.52, -0.07, 0.068], [-0.52, -0.07, -0.068], [-0.25, 0.0, 0.06], [-0.25, 0.0, -0.06]]));
    A(M.red, cbox(0.05, 0.35, 0.145, 0.015), [-0.545, 0.095, 0]); A(M.glow, cbox(0.22, 0.016, 0.14, 0.004), [-0.3, 0.19, 0]);
    const pump = sub('pump', [0.6, 0.12, 0]);
    pump(M.furn, cbox(0.34, 0.12, 0.135, 0.035), [0, 0, 0]); for (let i = 0; i < 4; i++) pump(M.dark, cbox(0.022, 0.125, 0.14, 0.006), [-0.11 + i * 0.075, 0, 0]);
    const mag = sub('mag', [0.2, 0.06, 0]);
    mag(M.red, tubeX(8, 0.035, 0.12), [0.02, 0, 0]); mag(M.brass, tubeX(8, 0.038, 0.035), [-0.055, 0, 0]); mag(M.glow, tubeX(8, 0.03, 0.01), [0.085, 0, 0]);
    return { sc: 0.68, muzzle: [1.18, 0.225], grip2: [0, -0.05], grip2Parent: 'pump', magDir: [0, -1], magHidden: true, flash: 0.7 };
  },
  MARKSMAN(A, sub, M) {
    A(M.metal, cbox(0.56, 0.15, 0.11, 0.025), [0.16, 0.17, 0]); A(M.dark, cbox(0.1, 0.035, 0.115, 0.008), [0.1, 0.2, 0]);
    A(M.metal, tubeX(6, 0.033, 0.74, 0.026), [0.8, 0.18, 0]); A(M.dark, cbox(0.13, 0.075, 0.075, 0.016), [1.22, 0.18, 0]);
    A(M.glow, cbox(0.02, 0.078, 0.078, 0.005), [1.19, 0.18, 0]); A(M.glow, cbox(0.02, 0.078, 0.078, 0.005), [1.25, 0.18, 0]);
    A(M.furn, cbox(0.44, 0.13, 0.125, 0.04), [0.6, 0.12, 0]);
    // scope
    A(M.dark, tubeX(8, 0.046, 0.36), [0.2, 0.37, 0]); A(M.dark, tubeX(8, 0.05, 0.11, 0.072), [0.43, 0.37, 0]); A(M.dark, tubeX(8, 0.062, 0.09, 0.048), [-0.04, 0.37, 0]);
    A(M.metal, prism(6, 0.032, 0.07), [0.2, 0.43, 0]); A(M.metal, prism(6, 0.03, 0.06), [0.2, 0.37, 0.06], [PI / 2, 0, 0]);
    A(M.glow, tubeX(8, 0.064, 0.012), [0.49, 0.37, 0]); A(M.lens, tubeX(8, 0.052, 0.012), [-0.09, 0.37, 0]);
    A(M.metal, cbox(0.045, 0.09, 0.06, 0.01), [0.07, 0.29, 0]); A(M.metal, cbox(0.045, 0.09, 0.06, 0.01), [0.33, 0.29, 0]);
    // bipod (folded)
    for (const z of [0.04, -0.04]) A(M.metal, cbox(0.3, 0.018, 0.018, 0.004), [0.74, 0.05, z]); A(M.dark, cbox(0.05, 0.045, 0.1, 0.01), [0.88, 0.07, 0]);
    // grip + thumbhole stock + cheek riser
    A(M.furn, cbox(0.11, 0.27, 0.1, 0.03), [0, -0.03, 0], [0, 0, -0.3]);
    A(M.metal, cbox(0.15, 0.022, 0.03, 0.006), [0.11, 0.03, 0]); A(M.steel, cbox(0.02, 0.05, 0.02, 0.004), [0.09, 0.06, 0], [0, 0, 0.3]);
    A(M.furn, hull([[-0.06, 0.25, 0.058], [-0.06, 0.25, -0.058], [-0.06, 0.08, 0.058], [-0.06, 0.08, -0.058], [-0.55, 0.27, 0.066], [-0.55, 0.27, -0.066], [-0.55, -0.09, 0.066], [-0.55, -0.09, -0.066], [-0.3, -0.06, 0.06], [-0.3, -0.06, -0.06]]));
    A(M.furn, cbox(0.24, 0.05, 0.1, 0.015), [-0.3, 0.29, 0]); A(M.dark, cbox(0.045, 0.37, 0.14, 0.012), [-0.575, 0.09, 0]); A(M.glow, cbox(0.26, 0.016, 0.135, 0.004), [-0.3, 0.17, 0]);
    const bolt = sub('bolt', [-0.02, 0.21, 0.05]);
    bolt(M.steel, cbox(0.04, 0.03, 0.1, 0.008), [0, 0, 0.04]); bolt(M.dark, prism(6, 0.032, 0.05), [0, 0, 0.1], [PI / 2, 0, 0]);
    const mag = sub('mag', [0.32, 0.1, 0]);
    mag(M.metal, cbox(0.13, 0.13, 0.09, 0.02), [0, -0.065, 0]); mag(M.dark, cbox(0.14, 0.025, 0.1, 0.006), [0, -0.135, 0]); mag(M.glow, cbox(0.03, 0.1, 0.093, 0.004), [0.03, -0.06, 0]);
    return { sc: 0.66, muzzle: [1.3, 0.18], grip2: [0.6, 0.02], magDir: [0, -1], flash: 0.6 };
  },
  LAUNCHER(A, sub, M) {
    A(M.furn, tubeX(10, 0.14, 0.78), [0.4, 0.24, 0]); A(M.dark, tubeX(10, 0.168, 0.075), [0.8, 0.24, 0]); A(M.dark, tubeX(10, 0.156, 0.06), [0.02, 0.24, 0]);
    A(M.glow, tubeX(10, 0.146, 0.035), [0.25, 0.24, 0]); A(M.glow, tubeX(10, 0.146, 0.035), [0.58, 0.24, 0]);
    A(M.lens, tubeX(8, 0.11, 0.05, 0.07), [0.85, 0.24, 0]); A(M.glow, tubeX(8, 0.07, 0.02, 0.03), [0.885, 0.24, 0]);
    A(M.metal, cbox(0.18, 0.13, 0.095, 0.02), [0.04, 0.12, 0]); A(M.dark, cbox(0.11, 0.26, 0.1, 0.03), [0, -0.03, 0], [0, 0, -0.22]);
    A(M.metal, cbox(0.15, 0.022, 0.03, 0.006), [0.1, 0.03, 0]); A(M.steel, cbox(0.02, 0.05, 0.02, 0.004), [0.08, 0.06, 0], [0, 0, 0.3]);
    A(M.dark, cbox(0.095, 0.2, 0.095, 0.028), [0.56, 0.02, 0], [0, 0, -0.1]); A(M.metal, cbox(0.12, 0.05, 0.09, 0.012), [0.56, 0.12, 0]);
    A(M.metal, cbox(0.035, 0.15, 0.1, 0.008), [0.48, 0.44, 0]); A(M.metal, cbox(0.035, 0.06, 0.1, 0.008), [0.3, 0.41, 0]); A(M.glow, cbox(0.02, 0.02, 0.104, 0.004), [0.48, 0.5, 0]);
    A(M.dark, cbox(0.62, 0.06, 0.05, 0.012), [0.4, 0.385, 0]);
    A(M.metal, cbox(0.32, 0.035, 0.04, 0.008), [-0.2, 0.2, 0]); A(M.metal, cbox(0.32, 0.035, 0.04, 0.008), [-0.2, 0.07, 0], [0, 0, 0.12]); A(M.dark, cbox(0.05, 0.26, 0.13, 0.015), [-0.37, 0.13, 0]);
    // decal stripe (hazard) on the tube
    for (let i = 0; i < 4; i++) A(M.dark, cbox(0.03, 0.03, 0.29, 0.005), [0.08 + i * 0.05, 0.36, 0], [0, 0, 0.6]);
    const drum = sub('mag', [0.14, 0.05, 0]);
    drum(M.metal, tubeX(6, 0.125, 0.2), [0, 0, 0]); drum(M.dark, tubeX(6, 0.035, 0.26), [0, 0, 0]);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2 + 0.5; drum(M.glow, tubeX(8, 0.035, 0.012), [-0.104, Math.sin(a) * 0.065, Math.cos(a) * 0.065]); drum(M.glow, tubeX(8, 0.035, 0.012), [0.104, Math.sin(a) * 0.065, Math.cos(a) * 0.065]); }
    return { sc: 0.7, muzzle: [0.9, 0.24], grip2: [0.56, 0.0], magDir: [-0.4, -1], drum: true, flash: 0.85 };
  },
};

export function buildGun(id, look) {
  const w = WEAPONS[id] || WEAPONS.ab_rifle, S = shared();
  const M = { ...S, furn: furn(look?.camo ?? 'olive'), glow: glowOf(w.color), lens: lensOf(w.color) };
  const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner); g.name = 'gun_' + w.id;
  const body = new Kit(), subs = {};
  const A = (m, geo, p, r, s) => body.add(m, geo, p, r, s);
  const sub = (name, pivot) => { const k = new Kit(); subs[name] = { k, pivot }; return (m, geo, p, r, s) => k.add(m, geo, p, r, s); };
  const cfg = (BUILD[w.cls] || BUILD.RIFLE)(A, sub, M, w);
  inner.scale.setScalar(cfg.sc); inner.add(body.mesh());
  const parts = {};
  for (const [name, { k, pivot }] of Object.entries(subs)) { const o = new THREE.Group(); o.position.set(...pivot); o.add(k.mesh()); o.userData.rest = o.position.clone(); inner.add(o); parts[name] = o; }
  for (const [kind, x, y, z, s] of cfg.decals || []) for (const side of [1, -1]) { const d = decal(decalTex(kind), s); d.position.set(x, y, z * side); if (side < 0) d.rotation.y = PI; inner.add(d); }
  const muzzle = new THREE.Object3D(); muzzle.position.set(cfg.muzzle[0], cfg.muzzle[1], 0); inner.add(muzzle);
  const grip2 = new THREE.Object3D(); grip2.position.set(cfg.grip2[0], cfg.grip2[1], 0); (cfg.grip2Parent ? parts[cfg.grip2Parent] : inner).add(grip2);
  // (grip2 coords are relative to its parent part when grip2Parent is set)
  // muzzle flash: pixel star quad + cross quad (visible from the side and slightly off-axis)
  const fm = new THREE.MeshBasicMaterial({ map: flashTex(), color: new THREE.Color(w.color).lerp(new THREE.Color(0xffffff), 0.45).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const flash = new THREE.Group(); const q1 = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), fm); q1.position.x = 0.35; q1.scale.set(1.3, 0.8, 1); const q2 = q1.clone(); q2.rotation.x = PI / 2; flash.add(q1, q2);
  flash.scale.setScalar(cfg.flash ?? 0.5); flash.visible = false; flash.renderOrder = 9; muzzle.add(flash);
  const mag = parts.mag || new THREE.Object3D(); if (cfg.magHidden) mag.visible = false;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.renderOrder = 5; } });
  flash.traverse((o) => { o.castShadow = false; });
  g.userData = { id: w.id, cls: w.cls, muzzle, mag, grip2, pump: parts.pump, bolt: parts.bolt, drum: cfg.drum ? mag : null, flash, inner, glows: [M.glow], color: w.color, magDir: new THREE.Vector2(...cfg.magDir).normalize(), magHidden: !!cfg.magHidden, len: (cfg.muzzle[0] + 0.55) * cfg.sc, sc: cfg.sc };
  return g;
}
// re-skin an existing gun's furniture with a new camo (cheap; no rebuild)
export function restyleGun(gun, look) {
  const f = furn(look?.camo ?? 'olive');
  gun.traverse((o) => { if (o.isMesh && Array.isArray(o.material)) o.material = o.material.map((m) => (Object.values(furnCache).includes(m) ? f : m)); else if (o.isMesh && Object.values(furnCache).includes(o.material)) o.material = f; });
}
