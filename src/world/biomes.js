// Chapter III–VII biomes: real anatomy, each with its own palette, histology texture (textures.js biomeTextures),
// fog / lighting key and low-poly set dressing (decor.js). Merged into level.js THEMES. Palettes stay light and
// tissue-true (no neon): sage lymph, bone-and-red marrow, liver brown with bile green, striated myocardium, pale cortex.
export const THEMES3 = {
  // hilar lymph node: pale sage-ivory capsule, yellow lymph, drifting lymphocytes
  lymphnode: { haze: 0x26302a, wall: [0.9, 0.92, 0.8], back: [0.36, 0.42, 0.32], top: [0.98, 1.0, 0.9], fog: 0x1c2620, fogD: 0.024, bg: 0x0c120e, vein: 0xe8de70, veinGlow: 0.3, sheen: 0xf4ffe0, hemiTop: 0xf2ffe8, hemiBot: 0x1e2a20, key: 0xfffff0, rim: 0xc8e0a0, mote: 0xf0ffd8, tex: 'lymph', decor: 'lymph' },
  // red marrow between ivory bone trabeculae
  marrowfoundry: { haze: 0x3a1410, wall: [1.0, 0.92, 0.8], back: [0.62, 0.16, 0.14], top: [1.0, 0.97, 0.9], fog: 0x2e0c08, fogD: 0.024, bg: 0x160604, vein: 0xff7048, veinGlow: 0.38, sheen: 0xffe8d0, hemiTop: 0xfff0e0, hemiBot: 0x3a1008, key: 0xfff2e0, rim: 0xff9a6a, mote: 0xffd8c0, tex: 'bone', decor: 'marrow' },
  // hepatic lobules: red-brown parenchyma, bile-green canaliculi
  liver: { haze: 0x2a140c, wall: [0.84, 0.52, 0.42], back: [0.36, 0.14, 0.1], top: [0.98, 0.76, 0.62], fog: 0x24100a, fogD: 0.026, bg: 0x120604, vein: 0x8a9a50, veinGlow: 0.12, sheen: 0xffc8a8, hemiTop: 0xffe4d0, hemiBot: 0x2a0e08, key: 0xfff0e0, rim: 0xc8d070, mote: 0xecf2b8, tex: 'liver', decor: 'liver' },
  // striated myocardium, pale chordae, the walls throb on the beat
  cardiac: { haze: 0x340a0a, wall: [0.9, 0.38, 0.34], back: [0.44, 0.08, 0.08], top: [1.0, 0.66, 0.56], fog: 0x2a0606, fogD: 0.026, bg: 0x160203, vein: 0xffb048, veinGlow: 0.5, sheen: 0xffb8a8, hemiTop: 0xffdcd0, hemiBot: 0x3a0608, key: 0xfff0e6, rim: 0xff7050, mote: 0xffd0c0, stripes: true, tex: 'cardiac', decor: 'heart' },
  // cerebral cortex: pale grey matter, ivory white matter, cool CSF fog
  brain: { haze: 0x1e2024, wall: [0.92, 0.88, 0.84], back: [0.42, 0.4, 0.37], top: [1.0, 0.98, 0.95], fog: 0x1a1d22, fogD: 0.024, bg: 0x0c0e10, vein: 0x9cc4e0, veinGlow: 0.18, sheen: 0xf4f4f0, hemiTop: 0xf4f2ec, hemiBot: 0x22221e, key: 0xffffff, rim: 0xb0cce8, mote: 0xe4f0ff, tex: 'neural', decor: 'brain' },
};
// Region metadata for the map / area titles (hud.js regionName reads ROOMS.__regions; UI may read REGIONS directly)
export const REGIONS = {
  intro: { name: 'The Warm Current', chapter: 0 },
  bloodstream: { name: 'The Bloodstream', chapter: 1 },
  crossroads: { name: 'The Crossroads', chapter: 2 },
  lymph: { name: 'Hilar Lymph Node', short: 'Lymph Node Barracks', chapter: 3, card: 'CHAPTER III', sub: 'The Lymph Node Barracks', color: 0xe8de70, bio: 'Bean-sized filter stations where lymphocytes muster and wait for orders.' },
  marrow: { name: 'Sternal Marrow', short: 'Marrow Foundry', chapter: 4, card: 'CHAPTER IV', sub: 'The Marrow Foundry', color: 0xff7048, bio: 'Spongy bone where stem cells forge ~500 billion new blood cells a day.' },
  liver: { name: 'Hepatic Lobule', short: 'Hepatic Filtration Works', chapter: 5, card: 'CHAPTER V', sub: 'The Hepatic Filtration Works', color: 0x9ad048, bio: 'Hexagonal lobules: hepatocytes scrub the blood while Kupffer cells eat what slips by.' },
  heart: { name: 'The Heart', short: 'Cardiac Pumpworks', chapter: 6, card: 'CHAPTER VI', sub: 'The Cardiac Pumpworks', color: 0xffb048, bio: 'Four chambers, four valves, ~100,000 beats a day.' },
  brain: { name: 'Blood-Brain Barrier', short: 'Cerebral Barrier', chapter: 7, card: 'CHAPTER VII', sub: 'The Blood-Brain Barrier', color: 0x9ccaf0, bio: 'Tight-junction walls that keep blood (and most cells) out of the brain.' },
};
